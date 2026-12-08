"""Tests for P-01 Workspace Switching and Evidence/Claims API Endpoints."""

from fastapi.testclient import TestClient

from backend.app.graph.factory import set_graph_repository
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.main import app


def test_workspace_clear_load_demo_and_claims_evidence_endpoints() -> None:
    repo = InMemoryGraphRepository()
    set_graph_repository(repo)
    client = TestClient(app)

    # Clear workspace first
    clear_resp = client.post("/api/v1/workspace/clear")
    assert clear_resp.status_code == 200
    clear_data = clear_resp.json()
    assert clear_data["workspace_mode"] == "clean"
    assert clear_data["is_seeded_demo"] is False
    assert clear_data["stats"]["documents"] == 0

    h_empty = client.get("/api/v1/health").json()
    assert h_empty["total_documents"] == 0
    assert h_empty["total_evidence"] == 0
    assert h_empty["is_seeded_demo"] is False

    # Load synthetic demonstration corpus
    demo_resp = client.post("/api/v1/workspace/load-demo")
    assert demo_resp.status_code == 200
    demo_data = demo_resp.json()
    assert demo_data["workspace_mode"] == "demo_synthetic"
    assert demo_data["is_seeded_demo"] is True
    assert demo_data["stats"]["documents"] > 0
    assert demo_data["stats"]["evidence"] > 0

    # Verify health reflects real stats
    h_demo = client.get("/api/v1/health").json()
    assert h_demo["total_documents"] == demo_data["stats"]["documents"]
    assert h_demo["total_entities"] == demo_data["stats"]["entities"]
    assert h_demo["total_claims"] == demo_data["stats"]["claims"]
    assert h_demo["total_evidence"] == demo_data["stats"]["evidence"]
    assert h_demo["total_contradictions"] == demo_data["stats"]["contradictions"]
    assert h_demo["is_seeded_demo"] is True

    # Verify /claims and /evidence return real non-empty lists
    claims_resp = client.get("/api/v1/claims")
    assert claims_resp.status_code == 200
    claims_list = claims_resp.json()
    assert len(claims_list) == h_demo["total_claims"]

    ev_resp = client.get("/api/v1/evidence")
    assert ev_resp.status_code == 200
    ev_list = ev_resp.json()
    assert len(ev_list) == h_demo["total_evidence"]
