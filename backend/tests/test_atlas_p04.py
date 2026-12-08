"""Tests for P-04 Knowledge Atlas 2.0 Analytics, Path Finding, Timeline, Matrix, and Evolution."""

import hashlib
from datetime import datetime, timezone

from backend.app.api.v1.router import (
    compare_atlas_entities,
    find_atlas_paths,
    get_atlas_entity_profile,
    get_atlas_evidence_coverage,
    get_atlas_evolution,
    get_atlas_matrix,
    get_atlas_timeline,
    get_automated_product_validation,
)
from backend.app.atlas.service import AtlasAnalyticsService
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.ontology.models import (
    Claim,
    Document,
    Entity,
    EntityType,
    Evidence,
    EvidenceClassification,
    Polarity,
)


def _doc(repo: InMemoryGraphRepository, doc_id: str, text: str, pub_date: str | None = None) -> Document:
    d = Document(
        id=doc_id,
        title=f"Doc {doc_id}",
        source_type="text",
        publication_date=pub_date,
        content_hash=hashlib.sha256(text.encode("utf-8")).hexdigest(),
        ingestion_timestamp=datetime.now(timezone.utc).isoformat(),
        raw_text=text,
    )
    return repo.add_document(d)


def _ent(repo: InMemoryGraphRepository, eid: str, name: str, etype: EntityType, aliases: list[str] | None = None) -> Entity:
    return repo.add_entity(Entity(id=eid, canonical_name=name, type=etype, aliases=aliases or []))


def _claim(
    repo: InMemoryGraphRepository,
    cid: str,
    s: str,
    p: str,
    o: str,
    doc: Document,
    quote: str,
    temporal_scope: str | None = None,
    ev_class: EvidenceClassification | None = None,
    polarity: Polarity = Polarity.AFFIRMED,
) -> Claim:
    st = doc.raw_text.index(quote)
    ev = Evidence(
        id=f"ev_{cid}_{doc.id}",
        claim_id=cid,
        document_id=doc.id,
        quote=quote,
        char_offset_start=st,
        char_offset_end=st + len(quote),
        confidence=0.9,
        classification=ev_class,
    )
    clm = Claim(
        id=cid,
        subject_id=s,
        predicate=p,
        object_id=o,
        polarity=polarity,
        temporal_scope=temporal_scope,
        confidence=0.9,
        evidence_ids=[ev.id],
    )
    repo.add_claim(clm)
    repo.add_evidence(ev)
    return clm


def test_atlas_path_finder_distinguishes_supported_vs_exploratory_and_direction():
    """Path finder verifies eligibility, preserves direction, and separates exploratory links from supported paths."""
    repo = InMemoryGraphRepository()
    doc = _doc(
        repo,
        "DOC_P1",
        "Dr. Ada worked on Project Alpha in 2021. Project Alpha uses Core Engine. "
        "It is rumored that Core Engine collaborated with Vapor Lab.",
        pub_date="2023-05-01",
    )
    _ent(repo, "e_ada", "Dr. Ada", EntityType.PERSON)
    _ent(repo, "e_alpha", "Project Alpha", EntityType.PROJECT)
    _ent(repo, "e_core", "Core Engine", EntityType.TECHNOLOGY)
    _ent(repo, "e_vapor", "Vapor Lab", EntityType.ORGANIZATION)

    _claim(repo, "c1", "e_ada", "WORKED_ON", "e_alpha", doc, "Dr. Ada worked on Project Alpha in 2021.", temporal_scope="2021")
    _claim(repo, "c2", "e_alpha", "USES", "e_core", doc, "Project Alpha uses Core Engine.")
    _claim(
        repo,
        "c3",
        "e_core",
        "COLLABORATED_WITH",
        "e_vapor",
        doc,
        "It is rumored that Core Engine collaborated with Vapor Lab.",
        ev_class=EvidenceClassification.UNCERTAIN,
    )

    svc = AtlasAnalyticsService(repo)

    # Supported directed path from Ada -> Core Engine
    res_supported = svc.find_paths("e_ada", "e_core", max_hops=3, require_eligible=True)
    assert res_supported is not None
    assert res_supported.shortest_supported_path is not None
    assert res_supported.shortest_supported_path.is_supported_conclusion is True
    assert res_supported.shortest_supported_path.is_directed_valid is True
    assert [s.direction for s in res_supported.shortest_supported_path.segments] == ["outgoing", "outgoing"]

    # Reverse search Core Engine -> Ada should find bidirectional path (not directed outgoing)
    res_rev = svc.find_paths("e_core", "e_ada", max_hops=3, require_eligible=True)
    assert res_rev is not None and res_rev.shortest_supported_path is not None
    assert res_rev.shortest_supported_path.is_directed_valid is False
    assert [s.direction for s in res_rev.shortest_supported_path.segments] == ["incoming", "incoming"]

    # Eligible-only path to Vapor Lab is empty; exploratory search marks it clearly non-supported
    res_strict = svc.find_paths("e_ada", "e_vapor", max_hops=4, require_eligible=True)
    assert res_strict is not None and len(res_strict.paths) == 0

    res_exp = svc.find_paths("e_ada", "e_vapor", max_hops=4, require_eligible=False)
    assert res_exp is not None and len(res_exp.paths) == 1
    assert res_exp.paths[0].is_supported_conclusion is False
    assert "Exploratory" in res_exp.paths[0].epistemic_label


def test_atlas_entity_profile_and_comparison():
    """Profile and comparison aggregate real shared/unique relationships, sources, and coverage categories."""
    repo = InMemoryGraphRepository()
    d1 = _doc(repo, "DOC_C1", "Alice founded SharedLab in 2020. Bob worked on SharedLab.", pub_date="2022-01-10")
    d2 = _doc(repo, "DOC_C2", "Alice developed ToolX. Bob collaborated with PartnerY.")

    _ent(repo, "e_alice", "Alice", EntityType.PERSON, aliases=["A. Researcher"])
    _ent(repo, "e_bob", "Bob", EntityType.PERSON)
    _ent(repo, "e_lab", "SharedLab", EntityType.ORGANIZATION)
    _ent(repo, "e_tx", "ToolX", EntityType.TECHNOLOGY)
    _ent(repo, "e_py", "PartnerY", EntityType.ORGANIZATION)

    _claim(repo, "c1", "e_alice", "FOUNDED", "e_lab", d1, "Alice founded SharedLab in 2020.", temporal_scope="2020")
    _claim(repo, "c2", "e_bob", "WORKED_ON", "e_lab", d1, "Bob worked on SharedLab.")
    _claim(repo, "c3", "e_alice", "DEVELOPED", "e_tx", d2, "Alice developed ToolX.")
    _claim(repo, "c4", "e_bob", "COLLABORATED_WITH", "e_py", d2, "Bob collaborated with PartnerY.")

    svc = AtlasAnalyticsService(repo)
    prof = svc.get_entity_profile("e_alice")
    assert prof is not None
    assert "A. Researcher" in prof.aliases
    assert prof.coverage.coverage_category == "Multiple supporting sources"
    assert len(prof.temporal_history) == 1

    cmp_res = svc.compare_entities("e_alice", "e_bob")
    assert cmp_res is not None
    assert any(n["id"] == "e_lab" for n in cmp_res.shared_neighbors)
    assert any(u["id"] == "e_tx" for u in cmp_res.unique_to_a)
    assert any(u["id"] == "e_py" for u in cmp_res.unique_to_b)
    assert any(src["id"] == "DOC_C1" for src in cmp_res.common_sources)
    assert "superiority" in cmp_res.limitations[0]


def test_atlas_timeline_matrix_coverage_and_evolution_invalidation():
    """Timeline separates dated vs undated; matrix respects filters; evolution records revision deltas cleanly."""
    repo = InMemoryGraphRepository()
    d1 = _doc(repo, "DOC_T1", "FounderA founded OrgA in 2019.", pub_date="2021-06-01")
    _ent(repo, "e_p", "FounderA", EntityType.PERSON)
    _ent(repo, "e_org", "OrgA", EntityType.ORGANIZATION)
    _claim(repo, "c_2019", "e_p", "FOUNDED", "e_org", d1, "FounderA founded OrgA in 2019.", temporal_scope="2019")

    svc = AtlasAnalyticsService(repo)
    evo1 = svc.get_evolution()
    assert evo1.is_initial_baseline is True

    # Add an undated claim -> cache invalidates automatically, timeline separates undated vs dated, evolution records delta
    d2 = _doc(repo, "DOC_T2", "OrgA uses UndatedTech.")
    _ent(repo, "e_tech", "UndatedTech", EntityType.TECHNOLOGY)
    _claim(repo, "c_undated", "e_org", "USES", "e_tech", d2, "OrgA uses UndatedTech.", temporal_scope=None)

    tl_all = svc.get_timeline_events(include_undated=True)
    assert len(tl_all.events) == 2  # 1 dated claim (2019) + 1 doc pub date (2021)
    assert len(tl_all.undated_events) == 1
    assert tl_all.undated_events[0].claim_id == "c_undated"

    tl_filtered = svc.get_timeline_events(year_from=2018, year_to=2020, include_undated=False)
    assert len(tl_filtered.events) == 1
    assert tl_filtered.events[0].start_year == 2019
    assert len(tl_filtered.undated_events) == 0

    mat = svc.get_relationship_matrix(predicate="FOUNDED", eligible_only=True)
    assert "e_p::e_org" in mat.cells
    assert mat.cells["e_p::e_org"]["predicates"] == ["FOUNDED"]
    assert "empty matrix cell" in mat.limitations[0].lower()

    evo2 = svc.get_evolution()
    assert evo2.is_initial_baseline is False
    assert evo2.latest_delta["new_claims"] and len(evo2.latest_delta["new_claims"]) == 1
    assert evo2.latest_delta["new_entities"][0]["id"] == "e_tech"


def test_atlas_router_endpoints_on_seeded_repository(seeded_repository):
    """FastAPI Atlas & automated product validation endpoints execute cleanly against seeded corpus."""
    svc = AtlasAnalyticsService(seeded_repository)

    prof = get_atlas_entity_profile("ent_marcus_chen", svc=svc)
    assert prof.entity["id"] == "ent_marcus_chen"

    paths = find_atlas_paths(
        start_id="ent_proj_prometheus",
        end_id="ent_tech_synaptic_core",
        max_hops=3,
        require_eligible=True,
        excluded_document_ids=None,
        temporal_constraint=None,
        svc=svc,
    )
    assert len(paths.paths) >= 1

    cmp_res = compare_atlas_entities("ent_marcus_chen", "ent_alyssa_vance", svc=svc)
    assert any(n["id"] == "ent_proj_prometheus" for n in cmp_res.shared_neighbors)

    cov = get_atlas_evidence_coverage(svc=svc)
    assert len(cov.entity_coverage) == 34

    tl = get_atlas_timeline(
        year_from=None,
        year_to=None,
        include_undated=True,
        predicate=None,
        document_id=None,
        entity_id=None,
        svc=svc,
    )
    assert len(tl.events) >= 1

    mat = get_atlas_matrix(predicate=None, source_id=None, eligible_only=False, max_entities=12, svc=svc)
    assert len(mat.entities) == 12
    assert len(mat.cells) >= 1

    evo = get_atlas_evolution(svc=svc)
    assert evo.current_revision != ""

    val = get_automated_product_validation()
    assert val["kind"] == "automated_simulated_user_journeys"
