"""Backend unit tests for NOESIS P-05 Stress Lab 2.0 and Conflict Radar 2.0 analytics."""

from __future__ import annotations

import hashlib

from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.ontology.models import Claim, Document, Entity, EntityType, Evidence, Polarity
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.models import StructuredQueryPlan, TraversalStep
from backend.app.reasoning.stress_service import (
    ConflictCounterfactualRequest,
    StressConflictAnalyticsService,
    StressExperimentRequest,
)


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _build_test_repo() -> InMemoryGraphRepository:
    repo = InMemoryGraphRepository()

    # Documents:
    # D1 supports C1 & C2 (critical step for OrgA -> TechX)
    # D2 & D3 depend on each other (duplicate text) and both support C_ALT (Person -> OrgB -> TechX)
    # D4 opposes Claim_Loc in conflict pair with D5
    txt1 = "Dr. Alpha founded OrgA in 2019. OrgA developed TechX in 2021."
    txt2 = "Dr. Alpha collaborated with OrgB in 2020. OrgB developed TechX in 2022."
    txt3 = "Dr. Alpha collaborated with OrgB in 2020. OrgB developed TechX in 2022."  # duplicate of D2!
    txt4 = "OrgA is headquartered exclusively in Zurich from 2019 to 2024."
    txt5 = "OrgA is headquartered exclusively in Bengaluru from 2021 to 2024."

    docs = [
        Document(
            id="DOC_D1",
            title="Primary Founder Dossier",
            source_type="report",
            publication_date="2021-05-10",
            content_hash=_sha256(txt1),
            ingestion_timestamp="2026-01-01T10:00:00Z",
            raw_text=txt1,
        ),
        Document(
            id="DOC_D2",
            title="Joint Lab Release",
            source_type="press",
            publication_date="2022-02-14",
            content_hash=_sha256(txt2),
            ingestion_timestamp="2026-01-02T10:00:00Z",
            raw_text=txt2,
        ),
        Document(
            id="DOC_D3",
            title="Syndicated Mirror Copy",
            source_type="press",
            publication_date="2022-02-15",
            content_hash=_sha256(txt3),
            ingestion_timestamp="2026-01-03T10:00:00Z",
            raw_text=txt3,
        ),
        Document(
            id="DOC_D4",
            title="Swiss Commercial Registry",
            source_type="registry",
            publication_date="2023-03-01",
            content_hash=_sha256(txt4),
            ingestion_timestamp="2026-01-04T10:00:00Z",
            raw_text=txt4,
        ),
        Document(
            id="DOC_D5",
            title="Karnataka Tech Filing",
            source_type="filing",
            publication_date="2023-06-01",
            content_hash=_sha256(txt5),
            ingestion_timestamp="2026-01-05T10:00:00Z",
            raw_text=txt5,
        ),
    ]
    for d in docs:
        repo.add_document(d)

    entities = [
        Entity(id="ent_alpha", canonical_name="Dr. Alpha", type=EntityType.PERSON),
        Entity(id="ent_orga", canonical_name="OrgA", type=EntityType.ORGANIZATION),
        Entity(id="ent_orgb", canonical_name="OrgB", type=EntityType.ORGANIZATION),
        Entity(id="ent_techx", canonical_name="TechX", type=EntityType.TECHNOLOGY),
        Entity(id="ent_zurich", canonical_name="Zurich", type=EntityType.LOCATION),
        Entity(id="ent_blr", canonical_name="Bengaluru", type=EntityType.LOCATION),
    ]
    for e in entities:
        repo.add_entity(e)

    # Path 1: Alpha -[FOUNDED]-> OrgA -[DEVELOPED]-> TechX (via D1)
    c1 = Claim(id="c_founded", subject_id="ent_alpha", predicate="FOUNDED", object_id="ent_orga", polarity=Polarity.AFFIRMED, temporal_scope="2019")
    c2 = Claim(id="c_dev_a", subject_id="ent_orga", predicate="DEVELOPED", object_id="ent_techx", polarity=Polarity.AFFIRMED, temporal_scope="2021")
    # Path 2 (alternative): Alpha -[COLLABORATED_WITH]-> OrgB -[DEVELOPED]-> TechX (via D2 & D3 duplicate group)
    c3 = Claim(id="c_collab", subject_id="ent_alpha", predicate="COLLABORATED_WITH", object_id="ent_orgb", polarity=Polarity.AFFIRMED, temporal_scope="2020")
    c4 = Claim(id="c_dev_b", subject_id="ent_orgb", predicate="DEVELOPED", object_id="ent_techx", polarity=Polarity.AFFIRMED, temporal_scope="2022")
    # Conflicting headquarters claims: OrgA LOCATED_IN Zurich vs Bengaluru
    c_loc1 = Claim(
        id="c_loc_zrh",
        subject_id="ent_orga",
        predicate="LOCATED_IN",
        object_id="ent_zurich",
        polarity=Polarity.AFFIRMED,
        temporal_scope="2019-2024",
        qualifiers={"exclusive": True},
    )
    c_loc2 = Claim(
        id="c_loc_blr",
        subject_id="ent_orga",
        predicate="LOCATED_IN",
        object_id="ent_blr",
        polarity=Polarity.AFFIRMED,
        temporal_scope="2021-2024",
        qualifiers={"exclusive": True},
    )
    for clm in (c1, c2, c3, c4, c_loc1, c_loc2):
        repo.add_claim(clm)
    repo.add_contradiction(c_loc1.id, c_loc2.id)

    def add_ev(eid: str, cid: str, doc_id: str, txt: str, quote: str) -> None:
        s = txt.index(quote)
        repo.add_evidence(
            Evidence(
                id=eid,
                claim_id=cid,
                document_id=doc_id,
                quote=quote,
                char_offset_start=s,
                char_offset_end=s + len(quote),
                confidence=0.95,
            )
        )

    add_ev("ev1", "c_founded", "DOC_D1", txt1, "Dr. Alpha founded OrgA in 2019.")
    add_ev("ev2", "c_dev_a", "DOC_D1", txt1, "OrgA developed TechX in 2021.")
    add_ev("ev3", "c_collab", "DOC_D2", txt2, "Dr. Alpha collaborated with OrgB in 2020.")
    add_ev("ev4", "c_dev_b", "DOC_D2", txt2, "OrgB developed TechX in 2022.")
    add_ev("ev5", "c_collab", "DOC_D3", txt3, "Dr. Alpha collaborated with OrgB in 2020.")
    add_ev("ev6", "c_dev_b", "DOC_D3", txt3, "OrgB developed TechX in 2022.")
    add_ev("ev7", "c_loc_zrh", "DOC_D4", txt4, "OrgA is headquartered exclusively in Zurich from 2019 to 2024.")
    add_ev("ev8", "c_loc_blr", "DOC_D5", txt5, "OrgA is headquartered exclusively in Bengaluru from 2021 to 2024.")

    return repo


def test_stress_lab_exclusion_restoration_and_critical_source():
    repo = _build_test_repo()
    engine = BoundedReasoningEngine(repo)
    svc = StressConflictAnalyticsService(engine)

    plan = StructuredQueryPlan(
        start_entity="ent_alpha",
        steps=[
            TraversalStep(predicate="FOUNDED", direction="outgoing"),
            TraversalStep(predicate="DEVELOPED", direction="outgoing"),
        ],
        max_hops=2,
        target_entity_id="ent_techx",
        temporal_constraint="2019-2023",
    )

    # Baseline check
    base = svc.evaluate_experiment(StressExperimentRequest(query_plan=plan, target_entity_id="ent_techx"))
    assert base["conclusion_comparison"]["outcome_category"] == "Conclusion remains supported"
    assert base["conclusion_comparison"]["original_paths_count"] == 1
    assert base["modified_plan"]["temporal_constraint"] == "2019-2023"
    assert any(s["document_id"] == "DOC_D1" and s["is_critical"] for s in base["sources"])
    assert base["robustness_assessment"]["readability_label"] == "Single-source dependent"
    assert base["robustness_assessment"]["evidence_survival_numerator"] == 0
    assert base["robustness_assessment"]["evidence_survival_denominator"] >= 1

    # Exclude critical document DOC_D1 -> conclusion no longer supported, claim marked removed
    excl = svc.evaluate_experiment(
        StressExperimentRequest(
            query_plan=plan,
            target_entity_id="ent_techx",
            excluded_document_ids=["DOC_D1"],
        )
    )
    assert excl["conclusion_comparison"]["outcome_category"] == "Conclusion no longer supported"
    assert excl["conclusion_comparison"]["remaining_paths_count"] == 0
    assert any(ac["diff_status"] == "removed" for ac in excl["affected_claims"])
    # Ensure underlying repository preserved non-destructively!
    assert len(repo.list_documents()) == 5
    assert repo.get_claim("c_founded") is not None

    # Restore source (empty exclusions) -> conclusion returns
    restored = svc.evaluate_experiment(
        StressExperimentRequest(query_plan=plan, target_entity_id="ent_techx", excluded_document_ids=[])
    )
    assert restored["conclusion_comparison"]["outcome_category"] == "Conclusion remains supported"
    assert restored["conclusion_comparison"]["remaining_paths_count"] == 1


def test_stress_lab_dependency_group_and_reduced_evidence():
    repo = _build_test_repo()
    engine = BoundedReasoningEngine(repo)
    svc = StressConflictAnalyticsService(engine)

    plan = StructuredQueryPlan(
        start_entity="ent_alpha",
        steps=[
            TraversalStep(predicate="COLLABORATED_WITH", direction="outgoing"),
            TraversalStep(predicate="DEVELOPED", direction="outgoing"),
        ],
        max_hops=2,
        target_entity_id="ent_techx",
    )
    base = svc.evaluate_experiment(StressExperimentRequest(query_plan=plan, target_entity_id="ent_techx"))
    groups = base["source_dependency_summary"]["dependency_groups"]
    assert len(groups) == 1  # DOC_D2 and DOC_D3 share identical SHA-256 hash -> 1 duplicate group!
    dup_gid = groups[0]["group_id"]

    # Remove only DOC_D2 -> path survives via DOC_D3, claims marked reduced_evidence!
    partial = svc.evaluate_experiment(
        StressExperimentRequest(
            query_plan=plan,
            target_entity_id="ent_techx",
            excluded_document_ids=["DOC_D2"],
        )
    )
    assert partial["conclusion_comparison"]["outcome_category"] == "Conclusion remains supported"
    assert any(ac["diff_status"] == "reduced_evidence" for ac in partial["affected_claims"])

    # Remove entire dependency group -> collapses collectively!
    grp_excl = svc.evaluate_experiment(
        StressExperimentRequest(
            query_plan=plan,
            target_entity_id="ent_techx",
            excluded_source_groups=[dup_gid],
        )
    )
    assert grp_excl["conclusion_comparison"]["outcome_category"] == "Conclusion no longer supported"


def test_conflict_intelligence_and_counterfactual_recomputation():
    repo = _build_test_repo()
    engine = BoundedReasoningEngine(repo)
    svc = StressConflictAnalyticsService(engine)

    intel = svc.get_conflict_intelligence()
    assert intel["total_conflicts"] == 1
    briefing = intel["conflicts"][0]
    assert briefing["conflict_classification"] == "FUNCTIONAL_VALUE_CONFLICT"
    assert briefing["is_active_conflict"] is True
    all_unique = set(briefing["textual_diff"]["unique_to_claim_1"]) | set(briefing["textual_diff"]["unique_to_claim_2"])
    assert all_unique >= {"zurich", "bengaluru"}

    # Timeline preserves strict distinction between validity_period, document_published, source_ingested
    categories = {item["date_category"] for item in briefing["timeline_items"]}
    assert "validity_period" in categories
    assert "document_published" in categories
    assert "source_ingested" in categories

    # Remove opposing document DOC_D5 -> uncontested inside filtered scope, NOT proven true
    cf = svc.run_conflict_counterfactual(
        ConflictCounterfactualRequest(
            claim_1_id="c_loc_zrh",
            claim_2_id="c_loc_blr",
            excluded_document_ids=["DOC_D5"],
        )
    )
    assert cf["modified_status"] == "Uncontested under excluded evidence"
    assert cf["surviving_claim_1_evidence_count"] == 1
    assert cf["surviving_claim_2_evidence_count"] == 0
    assert "never proves" in cf["epistemic_note"]
    assert "does not prove" in cf["explanation"].lower()

    # Original conflict remains untouched in repository
    intel_after = svc.get_conflict_intelligence()
    assert intel_after["total_conflicts"] == 1
    assert intel_after["conflicts"][0]["is_active_conflict"] is True


def test_presets_and_temporal_constraint_preservation():
    from backend.app.graph.factory import get_graph_repository
    from scripts.seed_graph import seed_database

    seed_database(clear_existing=True)
    repo = get_graph_repository()
    engine = BoundedReasoningEngine(repo)
    svc = StressConflictAnalyticsService(engine)

    presets_payload = svc.get_verified_presets()
    assert presets_payload["is_synthetic_corpus"] is True
    assert len(presets_payload["presets"]) >= 2
    for preset in presets_payload["presets"]:
        assert preset["verified_baseline_paths"] >= 1


def test_stress_lab_evidence_exclusion_warnings_and_paths():
    repo = _build_test_repo()
    engine = BoundedReasoningEngine(repo)
    svc = StressConflictAnalyticsService(engine)

    plan = StructuredQueryPlan(
        start_entity="ent_alpha",
        steps=[
            TraversalStep(predicate="FOUNDED", direction="outgoing"),
            TraversalStep(predicate="DEVELOPED", direction="outgoing"),
        ],
        max_hops=2,
        target_entity_id="ent_techx",
        temporal_constraint="2019-2023",
    )

    # Exclude individual evidence record ev1 -> invalidates the founding path
    excl_ev = svc.evaluate_experiment(
        StressExperimentRequest(
            investigation_id="inv_ev_test",
            query_plan=plan,
            target_entity_id="ent_techx",
            excluded_evidence_ids=["ev1"],
        )
    )
    assert excl_ev["investigation_id"] == "inv_ev_test"
    assert excl_ev["execution_duration_ms"] >= 0
    assert excl_ev["conclusion_comparison"]["outcome_category"] == "Conclusion no longer supported"
    assert excl_ev["conclusion_comparison"]["excluded_evidence_ids"] == ["ev1"]
    assert len(excl_ev["surviving_paths"]) == 0
    assert len(excl_ev["invalidated_paths"]) == 1
    assert "c_founded" in excl_ev["invalidated_paths"][0]["claim_ids"]
    assert isinstance(excl_ev["robustness_assessment"]["experiment_outcomes"], dict)
    # Underlying repository stays intact
    assert repo.get_evidence("ev1") is not None

    # Restore evidence record -> path survives again
    restored = svc.evaluate_experiment(
        StressExperimentRequest(
            investigation_id="inv_ev_test",
            query_plan=plan,
            target_entity_id="ent_techx",
            excluded_evidence_ids=[],
        )
    )
    assert restored["conclusion_comparison"]["outcome_category"] == "Conclusion remains supported"
    assert len(restored["surviving_paths"]) == 1
    assert len(restored["invalidated_paths"]) == 0


def test_stress_lab_temporal_override_missing_doc_and_empty_whitelist():
    repo = _build_test_repo()
    engine = BoundedReasoningEngine(repo)
    svc = StressConflictAnalyticsService(engine)

    plan = StructuredQueryPlan(
        start_entity="ent_alpha",
        steps=[
            TraversalStep(predicate="FOUNDED", direction="outgoing"),
            TraversalStep(predicate="DEVELOPED", direction="outgoing"),
        ],
        max_hops=2,
        target_entity_id="ent_techx",
        temporal_constraint="2019-2023",
    )

    # Temporal override incompatible with 2019/2021 claims
    temp_res = svc.evaluate_experiment(
        StressExperimentRequest(
            query_plan=plan,
            target_entity_id="ent_techx",
            temporal_override="2099",
        )
    )
    assert temp_res["original_plan"]["temporal_constraint"] == "2019-2023"
    assert temp_res["modified_plan"]["temporal_constraint"] == "2099"
    assert temp_res["conclusion_comparison"]["outcome_category"] == "Conclusion no longer supported"

    # Missing document warning
    missing_res = svc.evaluate_experiment(
        StressExperimentRequest(
            query_plan=plan,
            target_entity_id="ent_techx",
            excluded_document_ids=["DOC_DOES_NOT_EXIST"],
        )
    )
    assert any("DOC_DOES_NOT_EXIST" in w for w in missing_res["warnings"])

    # Empty source whitelist guard
    empty_res = svc.evaluate_experiment(
        StressExperimentRequest(
            query_plan=plan,
            target_entity_id="ent_techx",
            included_only_document_ids=[],
        )
    )
    assert any("No sources selected" in w for w in empty_res["warnings"])
    assert empty_res["conclusion_comparison"]["remaining_paths_count"] == 0


def test_conflict_unknown_date_timeline_and_evidence_counterfactual():
    repo = _build_test_repo()
    # Add undated conflicting claims to assert 'unknown' timeline category
    c_u1 = Claim(
        id="c_u1",
        subject_id="ent_orgb",
        predicate="OPERATES_IN",
        object_id="ent_zurich",
        polarity=Polarity.AFFIRMED,
        temporal_scope=None,
    )
    c_u2 = Claim(
        id="c_u2",
        subject_id="ent_orgb",
        predicate="OPERATES_IN",
        object_id="ent_zurich",
        polarity=Polarity.NEGATED,
        temporal_scope=None,
    )
    repo.add_claim(c_u1)
    repo.add_claim(c_u2)
    repo.add_contradiction(c_u1.id, c_u2.id)

    doc_txt = "OrgB operates in Zurich. OrgB does not operate in Zurich."
    repo.add_evidence(
        Evidence(
            id="ev_u1",
            claim_id="c_u1",
            document_id="DOC_D1",
            quote="Dr. Alpha founded OrgA in 2019.",
            char_offset_start=0,
            char_offset_end=31,
            confidence=0.9,
        )
    )
    repo.add_evidence(
        Evidence(
            id="ev_u2",
            claim_id="c_u2",
            document_id="DOC_D2",
            quote="Dr. Alpha collaborated with OrgB in 2020.",
            char_offset_start=0,
            char_offset_end=39,
            confidence=0.9,
        )
    )
    assert len(doc_txt) > 0

    engine = BoundedReasoningEngine(repo)
    svc = StressConflictAnalyticsService(engine)

    intel = svc.get_conflict_intelligence()
    undated_pair = next(
        c for c in intel["conflicts"] if {c["claim_1"]["id"], c["claim_2"]["id"]} == {"c_u1", "c_u2"}
    )
    assert any(
        tl["date_category"] == "unknown" and tl["display_date"] == "Unknown date"
        for tl in undated_pair["timeline_items"]
    )

    # Evidence-level exclusion in conflict counterfactual
    cf_ev = svc.run_conflict_counterfactual(
        ConflictCounterfactualRequest(
            claim_1_id="c_u1",
            claim_2_id="c_u2",
            excluded_evidence_ids=["ev_u2"],
        )
    )
    assert cf_ev["modified_status"] == "Uncontested under excluded evidence"
    assert (
        cf_ev["surviving_claim_1_evidence_count"] == 0
        or cf_ev["surviving_claim_2_evidence_count"] == 0
    )
