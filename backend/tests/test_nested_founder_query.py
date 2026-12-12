from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.reasoning.nl_planner import NLQueryPlanner
from backend.app.reasoning.engine import BoundedReasoningEngine
from scripts.seed_graph import seed_database


def test_nested_founder_developer_query():
    repo = InMemoryGraphRepository()
    seed_database(repo=repo)

    plan = NLQueryPlanner(repo).plan_query(
        "Who founded the company that developed Synaptic Core Engine?"
    )

    assert len(plan.steps) == 2
    assert [s.predicate for s in plan.steps] == ["DEVELOPED", "FOUNDED"]

    result = BoundedReasoningEngine(repo).execute_query(plan)

    assert result.status == "success"
    assert result.hop_count == 2
    assert any(e.id == "ent_marcus_chen" for e in result.matching_entities)
