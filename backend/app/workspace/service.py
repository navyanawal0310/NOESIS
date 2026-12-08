"""Deterministic workspace intelligence services for Hypothesis Evaluation & Canvas Validation."""

from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from pydantic import ValidationError

from backend.app.discovery.engine import DeterministicDiscoveryEngine
from backend.app.evidence.classification import classify_evidence_record
from backend.app.evidence.contradictions import evaluate_claim_pair_conflict
from backend.app.evidence.dependency import SourceDependencyAnalyzer
from backend.app.ontology.models import Claim, Document, Entity, Evidence, Polarity
from backend.app.ontology.predicates import get_predicate_semantics
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import StructuredQueryPlan, TraversalStep
from backend.app.workspace.models import (
    CanvasBoardSchema,
    CanvasImportValidationResponse,
    HypothesisEvaluateRequest,
    HypothesisEvaluationResponse,
    HypothesisEvidenceRow,
)

MAX_IMPORT_BYTES = 5 * 1024 * 1024  # 5 MB strict ceiling


class AnalystWorkspaceService:
    """Provides evidence-grounded hypothesis evaluation and non-destructive Canvas import validation."""

    def __init__(
        self,
        engine: BoundedReasoningEngine,
        discovery_engine: DeterministicDiscoveryEngine,
    ) -> None:
        self.engine = engine
        self.discovery_engine = discovery_engine
        self.dep_analyzer = SourceDependencyAnalyzer()

    def _find_indirect_paths(
        self,
        subject_id: str,
        object_id: str,
        all_claims: List[Claim],
        entities_by_id: Dict[str, Entity],
        excluded_docs: Set[str],
        ev_by_claim: Dict[str, List[Evidence]],
        max_hops: int = 3,
        max_paths: int = 4,
    ) -> List[Dict[str, Any]]:
        """Bounded BFS over undirected claim topology purely to report alternative paths without equating proximity to truth."""
        if not subject_id or not object_id or subject_id == object_id:
            return []

        adj: Dict[str, List[Tuple[Claim, str]]] = {}
        for clm in all_claims:
            if clm.polarity != Polarity.AFFIRMED:
                continue
            evs = [e for e in ev_by_claim.get(clm.id, []) if e.document_id not in excluded_docs]
            if not evs:
                continue
            adj.setdefault(clm.subject_id, []).append((clm, clm.object_id))
            adj.setdefault(clm.object_id, []).append((clm, clm.subject_id))

        results: List[Dict[str, Any]] = []
        queue: deque = deque([(subject_id, [], [subject_id], {subject_id})])

        while queue and len(results) < max_paths:
            curr, path_claims, path_nodes, visited = queue.popleft()
            if len(path_claims) >= max_hops:
                continue
            for clm, nxt in adj.get(curr, []):
                if nxt in visited:
                    continue
                next_claims = path_claims + [clm]
                next_nodes = path_nodes + [nxt]
                if nxt == object_id:
                    # Skip 1-hop direct claims already captured in direct_claims
                    if len(next_claims) >= 2:
                        results.append(
                            {
                                "path_kind": "indirect_path",
                                "hop_count": len(next_claims),
                                "claim_ids": [c.id for c in next_claims],
                                "predicates": [c.predicate for c in next_claims],
                                "entity_names": [
                                    entities_by_id[eid].canonical_name
                                    if eid in entities_by_id
                                    else eid
                                    for eid in next_nodes
                                ],
                                "epistemic_warning": (
                                    "Indirect topological connection in the graph; topological proximity alone does not establish the proposed predicate."
                                ),
                            }
                        )
                        if len(results) >= max_paths:
                            break
                elif len(next_claims) < max_hops:
                    queue.append((nxt, next_claims, next_nodes, visited | {nxt}))

        return results

    def evaluate_hypothesis(self, req: HypothesisEvaluateRequest) -> HypothesisEvaluationResponse:
        """Evaluates structured or semi-structured hypotheses strictly against indexed graph evidence."""
        repo = self.engine.repo
        now_iso = datetime.now(timezone.utc).isoformat()
        revision = repo.get_revisions().global_revision

        entities = repo.list_entities()
        entities_by_id = {e.id: e for e in entities}
        docs = repo.list_documents()
        docs_by_id = {d.id: d for d in docs}
        all_claims = repo.list_claims()
        excluded_docs = set(req.excluded_document_ids or [])

        ev_by_claim: Dict[str, List[Evidence]] = {
            clm.id: repo.get_evidence_for_claim(clm.id) for clm in all_claims
        }

        knowledge_gaps: List[str] = []
        subj_id = req.proposed_subject.strip() if req.proposed_subject else ""
        pred = req.proposed_predicate.strip().upper() if req.proposed_predicate else ""
        obj_id = req.proposed_object.strip() if req.proposed_object else ""

        if subj_id and subj_id not in entities_by_id:
            knowledge_gaps.append(f"Proposed subject entity '{subj_id}' was not found in the indexed graph.")
            subj_id = ""
        if obj_id and obj_id not in entities_by_id:
            knowledge_gaps.append(f"Proposed target entity '{obj_id}' was not found in the indexed graph.")
            obj_id = ""

        # Execute structured query plan if supplied or construct canonical 1-hop plan
        plan_to_run: Optional[StructuredQueryPlan] = req.structured_query_plan
        if plan_to_run is None and subj_id and pred:
            plan_to_run = StructuredQueryPlan(
                start_entity=subj_id,
                steps=[TraversalStep(predicate=pred, direction="outgoing")],
                target_entity_id=obj_id or None,
                max_hops=1,
                excluded_document_ids=sorted(excluded_docs),
                temporal_constraint=req.temporal_constraint or None,
            )
        elif plan_to_run is not None and excluded_docs:
            plan_to_run = plan_to_run.model_copy(
                update={
                    "excluded_document_ids": sorted(
                        set(plan_to_run.excluded_document_ids or []) | excluded_docs
                    ),
                    "temporal_constraint": req.temporal_constraint or plan_to_run.temporal_constraint,
                }
            )

        plan_dict = plan_to_run.model_dump() if plan_to_run else None
        reasoning_res = None
        if plan_to_run is not None:
            try:
                reasoning_res = self.engine.execute_query(plan_to_run)
            except Exception as exc:
                knowledge_gaps.append(f"Structured query evaluation returned a gap: {exc}")

        # Collect direct claims matching (subject, predicate, object) & opposing/conflicting claims
        sem = get_predicate_semantics(pred) if pred else None
        is_symmetric = bool(sem and sem.is_symmetric)

        direct_affirming: List[Claim] = []
        direct_opposing: List[Claim] = []
        seen_cids: Set[str] = set()

        def matches_hypothesis_pair(clm: Claim) -> bool:
            if pred and clm.predicate != pred:
                return False
            if subj_id and obj_id:
                direct_hit = clm.subject_id == subj_id and clm.object_id == obj_id
                sym_hit = is_symmetric and clm.subject_id == obj_id and clm.object_id == subj_id
                return direct_hit or sym_hit
            if subj_id:
                return clm.subject_id == subj_id or (is_symmetric and clm.object_id == subj_id)
            if obj_id:
                return clm.object_id == obj_id
            return False

        for clm in all_claims:
            if matches_hypothesis_pair(clm):
                if clm.polarity == Polarity.AFFIRMED:
                    direct_affirming.append(clm)
                else:
                    direct_opposing.append(clm)
                seen_cids.add(clm.id)

        # Also inspect claims traversed by multi-hop plan
        if reasoning_res is not None:
            for path in reasoning_res.paths:
                for seg in path.segments:
                    if seg.claim.id not in seen_cids:
                        if seg.claim.polarity == Polarity.AFFIRMED:
                            direct_affirming.append(seg.claim)
                        else:
                            direct_opposing.append(seg.claim)
                        seen_cids.add(seg.claim.id)
                    for opp_c in seg.contradictions:
                        if opp_c.id not in seen_cids:
                            direct_opposing.append(opp_c)
                            seen_cids.add(opp_c.id)

        # Check explicit contradiction links + functional/exclusive conflicts on (subj_id, pred)
        for clm in list(direct_affirming):
            for other in all_claims:
                if other.id == clm.id or other.id in seen_cids:
                    continue
                if other.id in clm.contradiction_ids or clm.id in other.contradiction_ids:
                    direct_opposing.append(other)
                    seen_cids.add(other.id)
                elif (
                    subj_id
                    and pred
                    and other.subject_id == subj_id
                    and other.predicate == pred
                    and other.object_id != clm.object_id
                ):
                    conflict_check = evaluate_claim_pair_conflict(clm, other, docs_by_id)
                    if conflict_check.is_active_conflict:
                        direct_opposing.append(other)
                        seen_cids.add(other.id)

        # If we have no direct affirming claim yet, also check competing exclusive claims when user proposed an alternative object
        if not direct_affirming and subj_id and pred and obj_id and sem and (sem.is_functional or sem.exclusive_when_qualified):
            for other in all_claims:
                if (
                    other.id not in seen_cids
                    and other.subject_id == subj_id
                    and other.predicate == pred
                    and other.object_id != obj_id
                    and other.polarity == Polarity.AFFIRMED
                ):
                    direct_opposing.append(other)
                    seen_cids.add(other.id)

        # Gather verbatim supporting & opposing evidence rows (excluding user-excluded docs)
        supporting_rows: List[HypothesisEvidenceRow] = []
        opposing_rows: List[HypothesisEvidenceRow] = []
        involved_docs: List[Document] = []
        seen_doc_ids: Set[str] = set()
        supporting_ev_objs: List[Evidence] = []

        def build_rows(claims_list: List[Claim], target_rows: List[HypothesisEvidenceRow], is_supporting: bool) -> None:
            for clm in claims_list:
                for ev in ev_by_claim.get(clm.id, []):
                    if ev.document_id in excluded_docs:
                        continue
                    doc = docs_by_id.get(ev.document_id)
                    assessment = classify_evidence_record(ev, clm, doc)
                    if doc and doc.id not in seen_doc_ids:
                        involved_docs.append(doc)
                        seen_doc_ids.add(doc.id)
                    if is_supporting and assessment.eligible_for_positive_reasoning:
                        supporting_ev_objs.append(ev)
                    target_rows.append(
                        HypothesisEvidenceRow(
                            evidence_id=ev.id,
                            claim_id=clm.id,
                            predicate=clm.predicate,
                            document_id=ev.document_id,
                            document_title=doc.title if doc else ev.document_id,
                            publication_date=doc.publication_date if doc else None,
                            quote=ev.quote,
                            char_offset_start=ev.char_offset_start,
                            char_offset_end=ev.char_offset_end,
                            classification=assessment.classification,
                            eligible_for_positive_reasoning=assessment.eligible_for_positive_reasoning,
                        )
                    )

        build_rows(direct_affirming, supporting_rows, True)
        build_rows(direct_opposing, opposing_rows, False)

        sup_docs = [docs_by_id[e.document_id] for e in supporting_ev_objs if e.document_id in docs_by_id]
        dep_summary = self.dep_analyzer.analyze_documents(sup_docs, supporting_ev_objs)
        for row in supporting_rows:
            row.dependency_group_id = dep_summary.document_to_group.get(row.document_id)
        for row in opposing_rows:
            row.dependency_group_id = dep_summary.document_to_group.get(row.document_id)

        direct_claims_payload = [
            {
                "claim_id": c.id,
                "subject_id": c.subject_id,
                "subject_name": entities_by_id[c.subject_id].canonical_name if c.subject_id in entities_by_id else c.subject_id,
                "predicate": c.predicate,
                "object_id": c.object_id,
                "object_name": entities_by_id[c.object_id].canonical_name if c.object_id in entities_by_id else c.object_id,
                "polarity": c.polarity.value,
                "temporal_scope": c.temporal_scope,
                "role": "direct_match",
            }
            for c in direct_affirming
        ] + [
            {
                "claim_id": c.id,
                "subject_id": c.subject_id,
                "subject_name": entities_by_id[c.subject_id].canonical_name if c.subject_id in entities_by_id else c.subject_id,
                "predicate": c.predicate,
                "object_id": c.object_id,
                "object_name": entities_by_id[c.object_id].canonical_name if c.object_id in entities_by_id else c.object_id,
                "polarity": c.polarity.value,
                "temporal_scope": c.temporal_scope,
                "role": "opposing_or_alternative",
            }
            for c in direct_opposing
        ]

        # Multi-hop reasoning paths from engine OR indirect topological paths for context
        alt_paths: List[Dict[str, Any]] = []
        if reasoning_res and len(reasoning_res.paths) > 0:
            for idx, rp in enumerate(reasoning_res.paths):
                alt_paths.append(
                    {
                        "path_kind": "structured_plan_path",
                        "hop_count": rp.hop_count,
                        "claim_ids": [seg.claim.id for seg in rp.segments],
                        "predicates": [seg.claim.predicate for seg in rp.segments],
                        "entity_names": [rp.segments[0].from_entity.canonical_name]
                        + [seg.to_entity.canonical_name for seg in rp.segments]
                        if rp.segments
                        else [],
                        "supporting_document_ids": rp.supporting_document_ids,
                    }
                )
        elif subj_id and obj_id:
            alt_paths = self._find_indirect_paths(
                subj_id, obj_id, all_claims, entities_by_id, excluded_docs, ev_by_claim
            )

        temporal_records: List[Dict[str, Any]] = []
        for clm in direct_affirming + direct_opposing:
            temporal_records.append(
                {
                    "source": f"claim:{clm.id}",
                    "predicate": clm.predicate,
                    "temporal_scope": clm.temporal_scope or "Unspecified",
                }
            )
        for doc in involved_docs:
            temporal_records.append(
                {
                    "source": f"document:{doc.id}",
                    "title": doc.title,
                    "publication_date": doc.publication_date or "Unspecified",
                    "ingestion_timestamp": doc.ingestion_timestamp,
                }
            )

        # Related discoveries & active conflicts
        related_discoveries: List[Dict[str, Any]] = []
        related_conflicts: List[Dict[str, Any]] = []
        focus_entities = {eid for eid in (subj_id, obj_id) if eid}
        if focus_entities:
            try:
                disc_resp = self.discovery_engine.discover(force_refresh=False)
                for d in disc_resp.discoveries:
                    if focus_entities & set(d.entity_ids):
                        related_discoveries.append(
                            {
                                "discovery_id": d.discovery_id,
                                "discovery_type": d.discovery_type.value,
                                "title": d.title,
                                "description": d.description,
                            }
                        )
            except Exception:
                pass

            for pair in repo.get_contradictions():
                c1 = repo.get_claim(pair[0]) if isinstance(pair[0], str) else pair[0]
                c2 = repo.get_claim(pair[1]) if isinstance(pair[1], str) else pair[1]
                if not c1 or not c2:
                    continue
                if {c1.subject_id, c1.object_id, c2.subject_id, c2.object_id} & focus_entities:
                    if not pred or c1.predicate == pred or c2.predicate == pred:
                        related_conflicts.append(
                            {
                                "claim_1_id": c1.id,
                                "claim_2_id": c2.id,
                                "predicate": c1.predicate,
                                "subject_name": entities_by_id[c1.subject_id].canonical_name
                                if c1.subject_id in entities_by_id
                                else c1.subject_id,
                            }
                        )

        # Machine status determination (strictly separated from user-managed workflow states)
        eligible_sup = [r for r in supporting_rows if r.eligible_for_positive_reasoning]
        if not subj_id and not plan_to_run:
            machine_status = "Insufficient evidence"
            knowledge_gaps.append(
                "Hypothesis is currently free-text without indexed entities/predicates; select entities or attach a structured query plan to evaluate evidence."
            )
            explanation = "No structured entities or query plan linked yet to gather graph evidence."
        elif eligible_sup and opposing_rows:
            machine_status = "Conflicting evidence"
            explanation = (
                f"Found {len(eligible_sup)} supporting evidence quotation(s) alongside {len(opposing_rows)} opposing or conflicting record(s)."
            )
        elif not eligible_sup and opposing_rows:
            machine_status = "Not supported by available evidence"
            knowledge_gaps.append("No eligible supporting quotation matches the proposed relationship; opposing records exist.")
            explanation = (
                f"No eligible supporting quotations found; {len(opposing_rows)} opposing or alternative claim record(s) contradict the hypothesis."
            )
        elif eligible_sup:
            if dep_summary.estimated_independent_source_groups >= 2:
                machine_status = "Supported by available evidence"
                explanation = (
                    f"Supported by {len(eligible_sup)} quotation(s) across an estimated {dep_summary.estimated_independent_source_groups} independent source groups."
                )
            else:
                machine_status = "Requires additional sources"
                knowledge_gaps.append(
                    f"Current supporting evidence ({len(eligible_sup)} quotation(s)) traces to only {dep_summary.estimated_independent_source_groups} estimated dependency group; corroborating independent sources recommended."
                )
                explanation = (
                    f"Found {len(eligible_sup)} supporting quotation(s) in {dep_summary.total_supporting_documents} document(s), representing {dep_summary.estimated_independent_source_groups} estimated independent source group."
                )
        else:
            machine_status = "Insufficient evidence"
            subj_label = entities_by_id[subj_id].canonical_name if subj_id in entities_by_id else subj_id
            obj_label = entities_by_id[obj_id].canonical_name if obj_id in entities_by_id else obj_id
            if pred and subj_id and obj_id:
                knowledge_gaps.append(
                    f"No verified {pred} relationship currently links {subj_label} and {obj_label} under the active evidence filter."
                )
            elif pred and subj_id:
                knowledge_gaps.append(
                    f"No verified {pred} claims currently exist for {subj_label} under the active evidence filter."
                )
            explanation = (
                "No direct supporting quotations were found in indexed sources."
                + (
                    f" Found {len(alt_paths)} indirect topological path(s) for analyst context only."
                    if alt_paths
                    else ""
                )
            )

        return HypothesisEvaluationResponse(
            hypothesis_id=req.hypothesis_id,
            executed_at=now_iso,
            graph_revision=revision,
            machine_status=machine_status,
            explanation=explanation,
            epistemic_note=(
                "Evidence status summarizes indexed document support and conflicts only; it does not assert real-world factual certainty."
            ),
            structured_query_plan_used=plan_dict,
            direct_claims=direct_claims_payload,
            alternative_paths=alt_paths,
            supporting_evidence=supporting_rows,
            opposing_evidence=opposing_rows,
            temporal_records=temporal_records,
            source_dependency_summary=dep_summary.model_dump(),
            related_discoveries=related_discoveries,
            related_conflicts=related_conflicts,
            knowledge_gaps=knowledge_gaps,
        )

    def validate_canvas_import(
        self, payload: Any, payload_bytes: int = 0
    ) -> CanvasImportValidationResponse:
        """Validates exported Canvas JSON strictly without writing arbitrary records into the knowledge graph."""
        repo = self.engine.repo
        current_rev = repo.get_revisions().global_revision

        if payload_bytes > MAX_IMPORT_BYTES:
            return CanvasImportValidationResponse(
                valid=False,
                errors=[f"Import payload exceeds maximum allowed limit of {MAX_IMPORT_BYTES // (1024 * 1024)} MB."],
                current_graph_revision=current_rev,
            )

        if not isinstance(payload, dict):
            return CanvasImportValidationResponse(
                valid=False,
                errors=["Canvas import root must be a JSON object."],
                current_graph_revision=current_rev,
            )

        schema_ver = payload.get("schema_version")
        if schema_ver != 1:
            return CanvasImportValidationResponse(
                valid=False,
                schema_version=schema_ver if isinstance(schema_ver, int) else None,
                errors=[f"Unsupported or missing schema_version: {schema_ver!r}. Expected 1."],
                current_graph_revision=current_rev,
            )

        try:
            board = CanvasBoardSchema.model_validate(payload)
        except ValidationError as exc:
            errs = [f"{'.'.join(str(x) for x in err['loc'])}: {err['msg']}" for err in exc.errors()]
            return CanvasImportValidationResponse(
                valid=False,
                schema_version=1,
                errors=errs[:15],
                current_graph_revision=current_rev,
            )

        errors: List[str] = []
        warnings: List[str] = []

        node_ids = {n.node_id for n in board.nodes}
        group_ids = {g.group_id for g in board.groups}

        if len(node_ids) != len(board.nodes):
            errors.append("Duplicate node_id detected inside imported board.")

        for edge in board.edges:
            if edge.source_node_id not in node_ids or edge.target_node_id not in node_ids:
                errors.append(
                    f"Edge '{edge.edge_id}' references missing board node endpoint ({edge.source_node_id} -> {edge.target_node_id})."
                )

        for node in board.nodes:
            if node.group_id and node.group_id not in group_ids:
                warnings.append(f"Node '{node.node_id}' references missing group '{node.group_id}'.")

        missing_entities: List[str] = []
        missing_claims: List[str] = []
        missing_documents: List[str] = []
        missing_evidence: List[str] = []

        for node in board.nodes:
            for eid in node.entity_ids:
                if repo.get_entity(eid) is None and eid not in missing_entities:
                    missing_entities.append(eid)
            for cid in node.claim_ids:
                if repo.get_claim(cid) is None and cid not in missing_claims:
                    missing_claims.append(cid)
            for did in node.document_ids:
                if repo.get_document(did) is None and did not in missing_documents:
                    missing_documents.append(did)
            for evid in node.evidence_ids:
                if repo.get_evidence(evid) is None and evid not in missing_evidence:
                    missing_evidence.append(evid)

        unresolved = {
            "missing_entities": missing_entities,
            "missing_claims": missing_claims,
            "missing_documents": missing_documents,
            "missing_evidence": missing_evidence,
        }
        total_missing = sum(len(v) for v in unresolved.values())
        if total_missing > 0:
            warnings.append(
                f"{total_missing} referenced knowledge item(s) are missing from the active graph and will display unresolved-reference indicators."
            )

        is_stale = bool(board.graph_revision and current_rev and board.graph_revision != current_rev)
        if is_stale:
            warnings.append(
                f"Imported board was saved against graph revision {board.graph_revision} (active: {current_rev})."
            )

        return CanvasImportValidationResponse(
            valid=len(errors) == 0,
            schema_version=board.schema_version,
            board=board if len(errors) == 0 else None,
            errors=errors,
            warnings=warnings,
            is_stale_revision=is_stale,
            current_graph_revision=current_rev,
            unresolved_references=unresolved,
        )
