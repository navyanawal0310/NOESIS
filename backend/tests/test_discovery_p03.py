"""Tests for P-03 Deterministic Proactive Discovery Engine & API Endpoints."""

import hashlib
from datetime import datetime, timezone

from backend.app.api.v1.router import (
    get_discovery_detail,
    get_discovery_evidence,
    list_discoveries,
    list_knowledge_communities,
    refresh_discoveries,
)
from backend.app.discovery.engine import DeterministicDiscoveryEngine
from backend.app.discovery.models import DiscoveryBudgetConfig, DiscoveryType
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
from backend.app.reasoning.engine import BoundedReasoningEngine


def _add_doc(repo: InMemoryGraphRepository, doc_id: str, text: str) -> Document:
    doc = Document(
        id=doc_id,
        title=f"Document {doc_id}",
        source_type="text",
        content_hash=hashlib.sha256(text.encode("utf-8")).hexdigest(),
        ingestion_timestamp=datetime.now(timezone.utc).isoformat(),
        raw_text=text,
    )
    return repo.add_document(doc)


def _add_entity(repo: InMemoryGraphRepository, eid: str, name: str, etype: EntityType) -> Entity:
    return repo.add_entity(Entity(id=eid, canonical_name=name, type=etype, aliases=[]))


def _add_claim_with_quote(
    repo: InMemoryGraphRepository,
    cid: str,
    subj: str,
    pred: str,
    obj: str,
    doc: Document,
    quote: str,
    polarity: Polarity = Polarity.AFFIRMED,
    modality: str | None = None,
    ev_class: EvidenceClassification | None = None,
) -> Claim:
    start = doc.raw_text.index(quote)
    end = start + len(quote)
    ev_id = f"ev_{cid}_{doc.id}"
    ev = Evidence(
        id=ev_id,
        claim_id=cid,
        document_id=doc.id,
        quote=quote,
        char_offset_start=start,
        char_offset_end=end,
        confidence=0.9,
        classification=ev_class,
        modality=modality,
    )
    clm = Claim(
        id=cid,
        subject_id=subj,
        predicate=pred,
        object_id=obj,
        polarity=polarity,
        confidence=0.9,
        modality=modality,
        evidence_ids=[ev_id],
    )
    repo.add_claim(clm)
    repo.add_evidence(ev)
    return clm


def test_discovery_hidden_connections_dedup_and_uncertain_isolation():
    """Indirect multi-hop chains are discovered, deduplicated across directions, and exclude uncertain claims."""
    repo = InMemoryGraphRepository()
    doc1 = _add_doc(
        repo,
        "DOC_A",
        "Dr. Ada Lovelace worked on Engine Alpha. Engine Alpha was funded by Analytical Group. "
        "It is rumored that Analytical Group acquired VaporCorp.",
    )
    _add_entity(repo, "ent_ada", "Dr. Ada Lovelace", EntityType.PERSON)
    _add_entity(repo, "ent_alpha", "Engine Alpha", EntityType.PROJECT)
    _add_entity(repo, "ent_group", "Analytical Group", EntityType.ORGANIZATION)
    _add_entity(repo, "ent_vapor", "VaporCorp", EntityType.ORGANIZATION)

    _add_claim_with_quote(
        repo,
        "clm_1",
        "ent_ada",
        "WORKED_ON",
        "ent_alpha",
        doc1,
        "Dr. Ada Lovelace worked on Engine Alpha.",
    )
    _add_claim_with_quote(
        repo,
        "clm_2",
        "ent_group",
        "FUNDED",
        "ent_alpha",
        doc1,
        "Engine Alpha was funded by Analytical Group.",
    )
    _add_claim_with_quote(
        repo,
        "clm_uncert",
        "ent_group",
        "ACQUIRED",
        "ent_vapor",
        doc1,
        "It is rumored that Analytical Group acquired VaporCorp.",
        modality="uncertain",
        ev_class=EvidenceClassification.UNCERTAIN,
    )

    eng = DeterministicDiscoveryEngine(repo)
    res = eng.discover()

    hidden = [d for d in res.discoveries if d.discovery_type == DiscoveryType.HIDDEN_CONNECTION]
    # Only Ada <-> Analytical Group is a valid 2-hop indirect connection (single deduplicated record)
    assert len(hidden) == 1
    assert set([hidden[0].entity_ids[0], hidden[0].entity_ids[-1]]) == {"ent_ada", "ent_group"}
    assert "does not prove causation" in hidden[0].limitations[0]

    # VaporCorp claim must be isolated into uncertain_intelligence and excluded from positive paths
    uncert = [d for d in res.discoveries if d.discovery_type == DiscoveryType.UNCERTAIN_INTELLIGENCE]
    assert len(uncert) == 1
    assert "ent_vapor" in uncert[0].entity_ids
    assert all("ent_vapor" not in hc.entity_ids for hc in hidden)


def test_discovery_excludes_direct_links_from_hidden_connections():
    """If A and C already share a direct 1-hop claim, A->B->C is not reported as a hidden indirect link."""
    repo = InMemoryGraphRepository()
    doc = _add_doc(
        repo,
        "DOC_DIR",
        "Alice worked on ProjX. ProjX is funded by OrgY. Alice is employed by OrgY.",
    )
    _add_entity(repo, "e_a", "Alice", EntityType.PERSON)
    _add_entity(repo, "e_p", "ProjX", EntityType.PROJECT)
    _add_entity(repo, "e_o", "OrgY", EntityType.ORGANIZATION)

    _add_claim_with_quote(repo, "c1", "e_a", "WORKED_ON", "e_p", doc, "Alice worked on ProjX.")
    _add_claim_with_quote(repo, "c2", "e_o", "FUNDED", "e_p", doc, "ProjX is funded by OrgY.")
    _add_claim_with_quote(repo, "c3", "e_a", "EMPLOYED_BY", "e_o", doc, "Alice is employed by OrgY.")

    res = DeterministicDiscoveryEngine(repo).discover()
    hidden = [d for d in res.discoveries if d.discovery_type == DiscoveryType.HIDDEN_CONNECTION]
    assert hidden == []


def test_discovery_bridge_entities_and_communities():
    """Barbell graph detects articulation bridge entity and splits clusters into communities."""
    repo = InMemoryGraphRepository()
    doc = _add_doc(
        repo,
        "DOC_BARBELL",
        "A1 collaborated with A2. A2 worked on BridgeHub. A1 worked on BridgeHub. "
        "BridgeHub developed B1. B1 collaborated with B2. BridgeHub uses B2.",
    )
    for eid, name in [
        ("a1", "A1"),
        ("a2", "A2"),
        ("br", "BridgeHub"),
        ("b1", "B1"),
        ("b2", "B2"),
    ]:
        _add_entity(repo, eid, name, EntityType.ORGANIZATION)

    _add_claim_with_quote(repo, "c_a12", "a1", "COLLABORATED_WITH", "a2", doc, "A1 collaborated with A2.")
    _add_claim_with_quote(repo, "c_a2b", "a2", "WORKED_ON", "br", doc, "A2 worked on BridgeHub.")
    _add_claim_with_quote(repo, "c_a1b", "a1", "WORKED_ON", "br", doc, "A1 worked on BridgeHub.")
    _add_claim_with_quote(repo, "c_bb1", "br", "DEVELOPED", "b1", doc, "BridgeHub developed B1.")
    _add_claim_with_quote(repo, "c_b12", "b1", "COLLABORATED_WITH", "b2", doc, "B1 collaborated with B2.")
    _add_claim_with_quote(repo, "c_bb2", "br", "USES", "b2", doc, "BridgeHub uses B2.")

    res = DeterministicDiscoveryEngine(repo).discover()
    bridges = [d for d in res.discoveries if d.discovery_type == DiscoveryType.BRIDGE_ENTITY]
    assert bridges
    assert bridges[0].entity_ids[0] == "br"
    assert bridges[0].metadata["is_articulation_point"] is True
    assert "indexed corpus" in bridges[0].limitations[0]
    assert len(res.communities) >= 1


def test_discovery_critical_evidence_and_source_dependency_redundancy():
    """Single-source critical conclusions and duplicate-document redundancy are accurately distinguished."""
    repo = InMemoryGraphRepository()
    txt = "Dr. Lin founded BioNova Lab. BioNova Lab developed GeneCore."
    doc1 = _add_doc(repo, "DOC_ORIG", txt)
    doc_dup = _add_doc(repo, "DOC_REPRINT", txt)  # Identical content hash -> 1 independent group!

    _add_entity(repo, "e_lin", "Dr. Lin", EntityType.PERSON)
    _add_entity(repo, "e_bio", "BioNova Lab", EntityType.ORGANIZATION)
    _add_entity(repo, "e_gen", "GeneCore", EntityType.TECHNOLOGY)

    c_founded = _add_claim_with_quote(repo, "c_fnd", "e_lin", "FOUNDED", "e_bio", doc1, "Dr. Lin founded BioNova Lab.")
    # Attach second evidence from exact duplicate document to c_fnd
    ev_dup = Evidence(
        id="ev_dup",
        claim_id="c_fnd",
        document_id=doc_dup.id,
        quote="Dr. Lin founded BioNova Lab.",
        char_offset_start=0,
        char_offset_end=len("Dr. Lin founded BioNova Lab."),
        confidence=0.85,
    )
    repo.add_evidence(ev_dup)
    c_founded.evidence_ids.append("ev_dup")

    _add_claim_with_quote(repo, "c_dev", "e_bio", "DEVELOPED", "e_gen", doc1, "BioNova Lab developed GeneCore.")

    res = DeterministicDiscoveryEngine(repo).discover()

    redundancies = [d for d in res.discoveries if d.discovery_type == DiscoveryType.EVIDENCE_REDUNDANCY]
    assert len(redundancies) == 1
    assert redundancies[0].metadata["supporting_document_count"] == 2
    assert redundancies[0].metadata["estimated_independent_source_groups"] == 1

    crit = [d for d in res.discoveries if d.discovery_type == DiscoveryType.CRITICAL_EVIDENCE]
    assert len(crit) >= 1
    assert "DOC_ORIG" in crit[0].metadata["critical_sources"]
    assert any(a.action_id == "challenge_conclusion" for a in crit[0].supported_actions)


def test_discovery_empty_graph_no_fabricated_conflicts_and_gaps():
    """Empty repos return cleanly; populated repos without contradictions never invent conflicts; gaps use careful wording."""
    empty_repo = InMemoryGraphRepository()
    empty_res = DeterministicDiscoveryEngine(empty_repo).discover()
    assert empty_res.total_count == 0
    assert empty_res.discoveries == []
    assert empty_res.featured_discovery is None

    repo = InMemoryGraphRepository()
    doc = _add_doc(repo, "DOC_G", "Acme Corp developed HyperTensor.")
    _add_entity(repo, "e_acme", "Acme Corp", EntityType.ORGANIZATION)
    _add_entity(repo, "e_ht", "HyperTensor", EntityType.TECHNOLOGY)
    _add_claim_with_quote(repo, "c_ht", "e_acme", "DEVELOPED", "e_ht", doc, "Acme Corp developed HyperTensor.")

    res = DeterministicDiscoveryEngine(repo).discover()
    conflicts = [d for d in res.discoveries if d.discovery_type == DiscoveryType.CONFLICT]
    assert conflicts == []

    gaps = [d for d in res.discoveries if d.discovery_type == DiscoveryType.KNOWLEDGE_GAP]
    assert len(gaps) == 1
    assert "FOUNDED" in gaps[0].metadata["missing_predicate"]
    assert "not established" in gaps[0].title.lower()


def test_discovery_revision_invalidation_emerging_changes_and_budget_limits():
    """Graph revisions invalidate discovery caches, emit emerging connection deltas, and honor budgets."""
    repo = InMemoryGraphRepository()
    doc1 = _add_doc(repo, "DOC_1", "Dr. Park founded DeltaAI.")
    _add_entity(repo, "e_park", "Dr. Park", EntityType.PERSON)
    _add_entity(repo, "e_delta", "DeltaAI", EntityType.ORGANIZATION)
    _add_claim_with_quote(repo, "c_1", "e_park", "FOUNDED", "e_delta", doc1, "Dr. Park founded DeltaAI.")

    eng = DeterministicDiscoveryEngine(repo)
    first = eng.discover()
    assert first.diagnostics["cache_hit"] is False
    cached = eng.discover()
    assert cached.diagnostics["cache_hit"] is True

    # Mutate repository -> revision increments -> cache invalidated -> emerging delta recorded
    doc2 = _add_doc(repo, "DOC_2", "DeltaAI developed SynthCore.")
    _add_entity(repo, "e_synth", "SynthCore", EntityType.TECHNOLOGY)
    _add_claim_with_quote(repo, "c_2", "e_delta", "DEVELOPED", "e_synth", doc2, "DeltaAI developed SynthCore.")

    after = eng.discover()
    assert after.graph_revision != first.graph_revision
    assert after.diagnostics["cache_hit"] is False
    emerging = [d for d in after.discoveries if d.discovery_type == DiscoveryType.EMERGING_CONNECTION]
    assert len(emerging) == 1
    assert emerging[0].metadata["new_entities_count"] >= 1
    assert emerging[0].metadata["new_claims_count"] >= 1

    # Strict budget cap reports partial analysis accurately
    capped = eng.discover(budget=DiscoveryBudgetConfig(max_entities_analyzed=10, max_per_category=1, max_candidate_pairs=5))
    assert len([d for d in capped.discoveries if d.discovery_type == DiscoveryType.KNOWLEDGE_GAP]) <= 1


def test_discovery_api_endpoints_on_seeded_corpus(seeded_repository):
    """FastAPI discovery endpoints return valid discoveries, communities, details, and evidence without LLM calls."""
    eng = DeterministicDiscoveryEngine(
        repository=seeded_repository,
        reasoning_engine=BoundedReasoningEngine(seeded_repository),
    )

    resp = list_discoveries(category=None, discovery_type=None, entity_id=None, sort_by="relevance", limit=50, offset=0, engine=eng)
    assert resp.total_count >= 10
    assert resp.featured_discovery is not None
    assert resp.is_demo_data is True

    conflicts = [d for d in resp.discoveries if d.discovery_type == DiscoveryType.CONFLICT]
    assert len(conflicts) >= 1

    comms = list_knowledge_communities(engine=eng)
    assert comms["total_communities"] >= 1

    target_id = resp.featured_discovery.discovery_id
    detail = get_discovery_detail(discovery_id=target_id, engine=eng)
    assert detail["discovery"].discovery_id == target_id

    ev_res = get_discovery_evidence(discovery_id=target_id, engine=eng)
    assert ev_res["discovery_id"] == target_id

    refreshed = refresh_discoveries(entity_id=None, sort_by="relevance", engine=eng)
    assert refreshed.diagnostics["cache_hit"] is False
