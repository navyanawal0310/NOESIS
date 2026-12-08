"""Backend unit & API tests for NOESIS P-06 Analyst Workspace (Hypotheses & Canvas Validation)."""

from __future__ import annotations

import hashlib
import json

from fastapi.testclient import TestClient

from backend.app.discovery.engine import DeterministicDiscoveryEngine
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.main import app
from backend.app.ontology.models import Claim, Document, Entity, EntityType, Evidence, Polarity
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.workspace.models import HypothesisEvaluateRequest
from backend.app.workspace.service import MAX_IMPORT_BYTES, AnalystWorkspaceService


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _build_repo() -> InMemoryGraphRepository:
    repo = InMemoryGraphRepository()

    txt_a = "OrgAlpha founded Project Orion in 2020 and developed EngineX."
    txt_b = "Independent audit confirms OrgAlpha developed EngineX in 2021."
    txt_c = "Report claims LabBeta did not develop EngineZ in 2022."
    txt_d = "OrgAlpha collaborated with LabBeta in 2021."

    docs = [
        Document(
            id="DOC_A",
            title="Primary Record A",
            source_type="filing",
            publication_date="2020-04-01",
            content_hash=_sha(txt_a),
            ingestion_timestamp="2026-01-01T00:00:00Z",
            raw_text=txt_a,
        ),
        Document(
            id="DOC_B",
            title="Independent Audit B",
            source_type="audit",
            publication_date="2021-07-01",
            content_hash=_sha(txt_b),
            ingestion_timestamp="2026-01-02T00:00:00Z",
            raw_text=txt_b,
        ),
        Document(
            id="DOC_C",
            title="Audit Report C",
            source_type="report",
            publication_date="2022-09-01",
            content_hash=_sha(txt_c),
            ingestion_timestamp="2026-01-03T00:00:00Z",
            raw_text=txt_c,
        ),
        Document(
            id="DOC_D",
            title="Partner Brief D",
            source_type="press",
            publication_date="2021-10-01",
            content_hash=_sha(txt_d),
            ingestion_timestamp="2026-01-04T00:00:00Z",
            raw_text=txt_d,
        ),
    ]
    for d in docs:
        repo.add_document(d)

    for ent in [
        Entity(id="ent_org_a", canonical_name="OrgAlpha", type=EntityType.ORGANIZATION),
        Entity(id="ent_lab_b", canonical_name="LabBeta", type=EntityType.ORGANIZATION),
        Entity(id="ent_eng_x", canonical_name="EngineX", type=EntityType.TECHNOLOGY),
        Entity(id="ent_eng_z", canonical_name="EngineZ", type=EntityType.TECHNOLOGY),
        Entity(id="ent_proj_o", canonical_name="Project Orion", type=EntityType.PROJECT),
    ]:
        repo.add_entity(ent)

    claims = [
        Claim(id="c_dev_x", subject_id="ent_org_a", predicate="DEVELOPED", object_id="ent_eng_x", polarity=Polarity.AFFIRMED, temporal_scope="2020-2021"),
        Claim(id="c_neg_z", subject_id="ent_lab_b", predicate="DEVELOPED", object_id="ent_eng_z", polarity=Polarity.NEGATED, temporal_scope="2022"),
        Claim(id="c_collab", subject_id="ent_org_a", predicate="COLLABORATED_WITH", object_id="ent_lab_b", polarity=Polarity.AFFIRMED, temporal_scope="2021"),
        Claim(id="c_founded_o", subject_id="ent_org_a", predicate="FOUNDED", object_id="ent_proj_o", polarity=Polarity.AFFIRMED, temporal_scope="2020"),
    ]
    for c in claims:
        repo.add_claim(c)

    def add_ev(eid: str, cid: str, did: str, raw: str, quote: str) -> None:
        s = raw.index(quote)
        repo.add_evidence(
            Evidence(
                id=eid,
                claim_id=cid,
                document_id=did,
                quote=quote,
                char_offset_start=s,
                char_offset_end=s + len(quote),
                confidence=0.95,
            )
        )

    add_ev("ev_1", "c_dev_x", "DOC_A", txt_a, "OrgAlpha founded Project Orion in 2020 and developed EngineX.")
    add_ev("ev_2", "c_dev_x", "DOC_B", txt_b, "Independent audit confirms OrgAlpha developed EngineX in 2021.")
    add_ev("ev_3", "c_neg_z", "DOC_C", txt_c, "Report claims LabBeta did not develop EngineZ in 2022.")
    add_ev("ev_4", "c_collab", "DOC_D", txt_d, "OrgAlpha collaborated with LabBeta in 2021.")
    add_ev("ev_5", "c_founded_o", "DOC_A", txt_a, "OrgAlpha founded Project Orion in 2020 and developed EngineX.")

    return repo


def test_hypothesis_evaluation_isolation_and_evidence_gathering():
    repo = _build_repo()
    engine = BoundedReasoningEngine(repo)
    disc = DeterministicDiscoveryEngine(repo, engine)
    svc = AnalystWorkspaceService(engine, disc)
    initial_claims_count = len(repo.list_claims())

    # 1. Corroborated hypothesis across 2 independent docs -> Supported by available evidence
    res_sup = svc.evaluate_hypothesis(
        HypothesisEvaluateRequest(
            hypothesis_id="h1",
            title="OrgAlpha developed EngineX",
            proposed_subject="ent_org_a",
            proposed_predicate="DEVELOPED",
            proposed_object="ent_eng_x",
        )
    )
    assert res_sup.machine_status == "Supported by available evidence"
    assert len(res_sup.supporting_evidence) == 2
    assert res_sup.source_dependency_summary["estimated_independent_source_groups"] >= 2
    assert len(res_sup.knowledge_gaps) == 0

    # 2. Exclude 1 supporting document -> downgrades cleanly without altering repo
    res_single = svc.evaluate_hypothesis(
        HypothesisEvaluateRequest(
            hypothesis_id="h1",
            title="OrgAlpha developed EngineX",
            proposed_subject="ent_org_a",
            proposed_predicate="DEVELOPED",
            proposed_object="ent_eng_x",
            excluded_document_ids=["DOC_B"],
        )
    )
    assert res_single.machine_status == "Requires additional sources"
    assert len(res_single.supporting_evidence) == 1

    # 3. Opposing negated claim -> Not supported by available evidence
    res_opp = svc.evaluate_hypothesis(
        HypothesisEvaluateRequest(
            hypothesis_id="h2",
            title="LabBeta developed EngineZ",
            proposed_subject="ent_lab_b",
            proposed_predicate="DEVELOPED",
            proposed_object="ent_eng_z",
        )
    )
    assert res_opp.machine_status == "Not supported by available evidence"
    assert len(res_opp.opposing_evidence) == 1

    # 4. Graph proximity alone (LabBeta -> COLLABORATED_WITH -> OrgAlpha -> DEVELOPED -> EngineX) must NOT fake support!
    res_prox = svc.evaluate_hypothesis(
        HypothesisEvaluateRequest(
            hypothesis_id="h3",
            title="LabBeta founded EngineX",
            proposed_subject="ent_lab_b",
            proposed_predicate="FOUNDED",
            proposed_object="ent_eng_x",
        )
    )
    assert res_prox.machine_status == "Insufficient evidence"
    assert len(res_prox.knowledge_gaps) >= 1
    assert any(p["path_kind"] == "indirect_path" for p in res_prox.alternative_paths)

    # Ensure no synthetic hypothesis claims leaked into repository
    assert len(repo.list_claims()) == initial_claims_count


def test_canvas_import_validation_reference_integrity_and_isolation():
    repo = _build_repo()
    engine = BoundedReasoningEngine(repo)
    disc = DeterministicDiscoveryEngine(repo, engine)
    svc = AnalystWorkspaceService(engine, disc)
    orig_entities = len(repo.list_entities())

    valid_board = {
        "schema_version": 1,
        "board_id": "board_01",
        "workspace_id": "demo-synthetic",
        "title": "OrgAlpha Analysis",
        "description": "Test export board",
        "nodes": [
            {
                "node_id": "n1",
                "node_type": "ENTITY",
                "title": "OrgAlpha",
                "reference_id": "ent_org_a",
                "entity_ids": ["ent_org_a"],
                "claim_ids": [],
                "evidence_ids": [],
                "document_ids": [],
                "x": 100,
                "y": 100,
                "width": 240,
                "height": 130,
                "is_user_created": False,
                "is_expanded": False,
                "notes": "",
            },
            {
                "node_id": "n2",
                "node_type": "ANALYST_NOTE",
                "title": "Check missing entity",
                "entity_ids": ["ent_removed_999"],
                "claim_ids": [],
                "evidence_ids": [],
                "document_ids": ["DOC_MISSING"],
                "x": 380,
                "y": 100,
                "width": 240,
                "height": 130,
                "is_user_created": True,
                "is_expanded": False,
                "notes": "",
            },
        ],
        "edges": [
            {
                "edge_id": "e1",
                "source_node_id": "n1",
                "target_node_id": "n2",
                "edge_type": "user_proposed_connection",
                "label": "Hypothesized link",
                "is_user_created": True,
                "notes": "",
            }
        ],
        "groups": [],
        "viewport_state": {"pan_x": 0, "pan_y": 0, "zoom": 1.0},
        "created_at": "2026-12-08T00:00:00Z",
        "updated_at": "2026-12-08T00:00:00Z",
        "graph_revision": "rev_old_000",
    }

    res = svc.validate_canvas_import(valid_board, payload_bytes=len(json.dumps(valid_board)))
    assert res.valid is True
    assert res.schema_version == 1
    assert res.is_stale_revision is True
    assert "ent_removed_999" in res.unresolved_references["missing_entities"]
    assert "DOC_MISSING" in res.unresolved_references["missing_documents"]
    assert res.board.edges[0].is_user_created is True
    assert len(repo.list_entities()) == orig_entities

    # Unsupported schema_version rejected
    bad_ver = {**valid_board, "schema_version": 99}
    assert svc.validate_canvas_import(bad_ver, payload_bytes=200).valid is False

    # Missing edge endpoint rejected
    bad_edge = {
        **valid_board,
        "edges": [{**valid_board["edges"][0], "target_node_id": "n_nonexistent"}],
    }
    assert svc.validate_canvas_import(bad_edge, payload_bytes=200).valid is False

    # Oversized payload rejected
    assert svc.validate_canvas_import(valid_board, payload_bytes=MAX_IMPORT_BYTES + 1).valid is False


def test_api_v1_workspace_endpoints():
    client = TestClient(app)

    resp = client.post(
        "/api/v1/hypotheses/evaluate",
        json={
            "hypothesis_id": "api_h1",
            "title": "Free-text hypothesis",
            "description": "No linked entity",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["machine_status"] == "Insufficient evidence"
    assert len(body["knowledge_gaps"]) >= 1

    bad_json_resp = client.post(
        "/api/v1/canvas/validate-import",
        content="{broken json",
        headers={"Content-Type": "application/json"},
    )
    assert bad_json_resp.status_code == 200
    assert bad_json_resp.json()["valid"] is False
