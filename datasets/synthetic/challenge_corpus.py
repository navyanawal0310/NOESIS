"""Independent Challenge Corpus (CHALLENGE-Q01) using completely unseen entities and documents."""

from typing import Any, Dict, List

from backend.app.extraction.fingerprint import compute_claim_fingerprint
from backend.app.extraction.validator import validate_evidence_quotation
from backend.app.ontology.models import Claim, Document, Entity, EntityType, Evidence, Polarity
from backend.app.ontology.predicates import is_functional_predicate, is_symmetric_predicate
from backend.app.ontology.temporal import temporal_scopes_overlap

CHALLENGE_DOCUMENTS: List[Dict[str, Any]] = [
    {
        "id": "CH_DOC_01",
        "title": "Helios Quantum Incorporation & Founding Dossier",
        "source_type": "synthetic",
        "publication_date": "2024-02-14",
        "content_hash": "ch_hash_01",
        "raw_text": (
            "Corporate registry records confirm Dr. Nadia Okafor founded Helios Quantum Lab in 2020. "
            "Dr. Nadia Okafor worked on Project Meridian from 2020 to 2023. "
            "Helios Quantum Lab founded Project Meridian in 2020. "
            "Helios Quantum Lab funded Project Meridian from 2020 to 2024. "
            "Helios Quantum Lab developed StrataLink Protocol in 2022. "
            "Registry address filings list Helios Quantum Lab is located in Munich Photonics Hub."
        ),
    },
    {
        "id": "CH_DOC_02",
        "title": "Nordic Collaborations & Photonics Consortium Audit",
        "source_type": "synthetic",
        "publication_date": "2024-04-02",
        "content_hash": "ch_hash_02",
        "raw_text": (
            "Cross-border consortium logs record Dr. Henrik Solberg collaborated with Dr. Nadia Okafor. "
            "Dr. Henrik Solberg was employed by NordWave Computing from 2018 to 2023. "
            "Project Meridian uses StrataLink Protocol for optical interconnects. "
            "NordWave Computing developed CryoBus Runtime in 2023."
        ),
    },
    {
        "id": "CH_DOC_03",
        "title": "Kestrel Foundry Funding and Inter-Lab Exchange",
        "source_type": "synthetic",
        "publication_date": "2024-05-19",
        "content_hash": "ch_hash_03",
        "raw_text": (
            "Institutional grant ledgers show Asterisk Ventures funded Kestrel Foundry in 2021. "
            "Kestrel Foundry collaborated with NordWave Computing on Cryogenic Wafer Testing. "
            "Dr. Sofia Silva was employed by Kestrel Foundry from 2019 to 2024. "
            "Kestrel Foundry developed FluxGate Router. "
            "Dr. Henrik Solberg collaborated with Dr. Sofia Silva."
        ),
    },
    {
        "id": "CH_DOC_04",
        "title": "Helios Location Relocation vs Concurrent Facility Conflict",
        "source_type": "synthetic",
        "publication_date": "2024-06-11",
        "content_hash": "ch_hash_04",
        "raw_text": (
            "CONFLICT DOSSIER: Operational licensing claims Helios Quantum Lab is located in Osaka Bay Cluster in 2024. "
            "Meanwhile, an independent residency audit asserts Dr. Nadia Okafor did not found Helios Quantum Lab."
        ),
    },
    {
        "id": "CH_DOC_05",
        "title": "Project Vesper & Multi-Branch Funding Tree",
        "source_type": "synthetic",
        "publication_date": "2024-07-08",
        "content_hash": "ch_hash_05",
        "raw_text": (
            "Grant expansion records show Helios Quantum Lab funded Project Vesper from 2022 to 2024. "
            "Dr. Mateo Alvarez worked on Project Vesper in 2023. "
            "Dr. Mateo Alvarez was employed by IonGrid Labs from 2021 to 2024. "
            "IonGrid Labs is located in Osaka Bay Cluster."
        ),
    },
    {
        "id": "CH_DOC_06",
        "title": "Negative Employment Audit & Historic Prior Tenure",
        "source_type": "synthetic",
        "publication_date": "2024-08-22",
        "content_hash": "ch_hash_06",
        "raw_text": (
            "Personnel archives state Dr. Mateo Alvarez was never employed by Kestrel Foundry. "
            "Additionally, Dr. Sofia Silva was employed by IonGrid Labs from 2014 to 2016 prior to joining Kestrel Foundry."
        ),
    },
    {
        "id": "CH_DOC_07",
        "title": "Redundant Corroboration of Helios Quantum Technologies",
        "source_type": "synthetic",
        "publication_date": "2024-09-30",
        "content_hash": "ch_hash_07",
        "raw_text": (
            "Independent patent benchmarks confirm Dr. Nadia Okafor founded Helios Quantum Lab in 2020. "
            "Technical annex confirms Helios Quantum Lab developed StrataLink Protocol in 2022."
        ),
    },
    {
        "id": "CH_DOC_08",
        "title": "Disconnected Lab Note — Solaris Bio",
        "source_type": "synthetic",
        "publication_date": "2024-10-15",
        "content_hash": "ch_hash_08",
        "raw_text": (
            "Solaris Microelectronics is located in Munich Photonics Hub. "
            "Solaris Microelectronics funded Project Vesper in 2024."
        ),
    },
]

CHALLENGE_ENTITIES: List[Dict[str, Any]] = [
    {"id": "ent_ch_okafor", "canonical_name": "Dr. Nadia Okafor", "type": "PERSON", "aliases": ["Nadia Okafor"]},
    {"id": "ent_ch_solberg", "canonical_name": "Dr. Henrik Solberg", "type": "PERSON", "aliases": ["Henrik Solberg"]},
    {"id": "ent_ch_silva", "canonical_name": "Dr. Sofia Silva", "type": "PERSON", "aliases": ["Sofia Silva"]},
    {"id": "ent_ch_alvarez", "canonical_name": "Dr. Mateo Alvarez", "type": "PERSON", "aliases": ["Mateo Alvarez"]},
    {"id": "ent_ch_helios", "canonical_name": "Helios Quantum Lab", "type": "ORGANIZATION", "aliases": ["Helios Quantum"]},
    {"id": "ent_ch_nordwave", "canonical_name": "NordWave Computing", "type": "ORGANIZATION", "aliases": ["NordWave"]},
    {"id": "ent_ch_kestrel", "canonical_name": "Kestrel Foundry", "type": "ORGANIZATION", "aliases": ["Kestrel"]},
    {"id": "ent_ch_asterisk", "canonical_name": "Asterisk Ventures", "type": "ORGANIZATION", "aliases": ["Asterisk"]},
    {"id": "ent_ch_iongrid", "canonical_name": "IonGrid Labs", "type": "ORGANIZATION", "aliases": ["IonGrid"]},
    {"id": "ent_ch_solaris", "canonical_name": "Solaris Microelectronics", "type": "ORGANIZATION", "aliases": ["Solaris"]},
    {"id": "ent_ch_meridian", "canonical_name": "Project Meridian", "type": "PROJECT", "aliases": ["Meridian"]},
    {"id": "ent_ch_vesper", "canonical_name": "Project Vesper", "type": "PROJECT", "aliases": ["Vesper"]},
    {"id": "ent_ch_stratalink", "canonical_name": "StrataLink Protocol", "type": "TECHNOLOGY", "aliases": ["StrataLink"]},
    {"id": "ent_ch_cryobus", "canonical_name": "CryoBus Runtime", "type": "TECHNOLOGY", "aliases": ["CryoBus"]},
    {"id": "ent_ch_fluxgate", "canonical_name": "FluxGate Router", "type": "TECHNOLOGY", "aliases": ["FluxGate"]},
    {"id": "ent_ch_munich", "canonical_name": "Munich Photonics Hub", "type": "LOCATION", "aliases": ["Munich"]},
    {"id": "ent_ch_osaka", "canonical_name": "Osaka Bay Cluster", "type": "LOCATION", "aliases": ["Osaka"]},
]

CHALLENGE_RAW_CLAIMS: List[Dict[str, Any]] = [
    # CH_DOC_01
    {"doc_id": "CH_DOC_01", "subject_id": "ent_ch_okafor", "predicate": "FOUNDED", "object_id": "ent_ch_helios", "polarity": "affirmed", "temporal_scope": "2020", "quote": "Dr. Nadia Okafor founded Helios Quantum Lab in 2020."},
    {"doc_id": "CH_DOC_01", "subject_id": "ent_ch_okafor", "predicate": "WORKED_ON", "object_id": "ent_ch_meridian", "polarity": "affirmed", "temporal_scope": "2020-2023", "quote": "Dr. Nadia Okafor worked on Project Meridian from 2020 to 2023."},
    {"doc_id": "CH_DOC_01", "subject_id": "ent_ch_helios", "predicate": "FOUNDED", "object_id": "ent_ch_meridian", "polarity": "affirmed", "temporal_scope": "2020", "quote": "Helios Quantum Lab founded Project Meridian in 2020."},
    {"doc_id": "CH_DOC_01", "subject_id": "ent_ch_helios", "predicate": "FUNDED", "object_id": "ent_ch_meridian", "polarity": "affirmed", "temporal_scope": "2020-2024", "quote": "Helios Quantum Lab funded Project Meridian from 2020 to 2024."},
    {"doc_id": "CH_DOC_01", "subject_id": "ent_ch_helios", "predicate": "DEVELOPED", "object_id": "ent_ch_stratalink", "polarity": "affirmed", "temporal_scope": "2022", "quote": "Helios Quantum Lab developed StrataLink Protocol in 2022."},
    {"doc_id": "CH_DOC_01", "subject_id": "ent_ch_helios", "predicate": "LOCATED_IN", "object_id": "ent_ch_munich", "polarity": "affirmed", "temporal_scope": "2020-2024", "quote": "Helios Quantum Lab is located in Munich Photonics Hub."},
    # CH_DOC_02
    {"doc_id": "CH_DOC_02", "subject_id": "ent_ch_solberg", "predicate": "COLLABORATED_WITH", "object_id": "ent_ch_okafor", "polarity": "affirmed", "temporal_scope": None, "quote": "Dr. Henrik Solberg collaborated with Dr. Nadia Okafor."},
    {"doc_id": "CH_DOC_02", "subject_id": "ent_ch_solberg", "predicate": "EMPLOYED_BY", "object_id": "ent_ch_nordwave", "polarity": "affirmed", "temporal_scope": "2018-2023", "quote": "Dr. Henrik Solberg was employed by NordWave Computing from 2018 to 2023."},
    {"doc_id": "CH_DOC_02", "subject_id": "ent_ch_meridian", "predicate": "USES", "object_id": "ent_ch_stratalink", "polarity": "affirmed", "temporal_scope": None, "quote": "Project Meridian uses StrataLink Protocol for optical interconnects."},
    {"doc_id": "CH_DOC_02", "subject_id": "ent_ch_nordwave", "predicate": "DEVELOPED", "object_id": "ent_ch_cryobus", "polarity": "affirmed", "temporal_scope": "2023", "quote": "NordWave Computing developed CryoBus Runtime in 2023."},
    # CH_DOC_03
    {"doc_id": "CH_DOC_03", "subject_id": "ent_ch_asterisk", "predicate": "FUNDED", "object_id": "ent_ch_kestrel", "polarity": "affirmed", "temporal_scope": "2021", "quote": "Asterisk Ventures funded Kestrel Foundry in 2021."},
    {"doc_id": "CH_DOC_03", "subject_id": "ent_ch_kestrel", "predicate": "COLLABORATED_WITH", "object_id": "ent_ch_nordwave", "polarity": "affirmed", "temporal_scope": None, "quote": "Kestrel Foundry collaborated with NordWave Computing on Cryogenic Wafer Testing."},
    {"doc_id": "CH_DOC_03", "subject_id": "ent_ch_silva", "predicate": "EMPLOYED_BY", "object_id": "ent_ch_kestrel", "polarity": "affirmed", "temporal_scope": "2019-2024", "quote": "Dr. Sofia Silva was employed by Kestrel Foundry from 2019 to 2024."},
    {"doc_id": "CH_DOC_03", "subject_id": "ent_ch_kestrel", "predicate": "DEVELOPED", "object_id": "ent_ch_fluxgate", "polarity": "affirmed", "temporal_scope": None, "quote": "Kestrel Foundry developed FluxGate Router."},
    {"doc_id": "CH_DOC_03", "subject_id": "ent_ch_solberg", "predicate": "COLLABORATED_WITH", "object_id": "ent_ch_silva", "polarity": "affirmed", "temporal_scope": None, "quote": "Dr. Henrik Solberg collaborated with Dr. Sofia Silva."},
    # CH_DOC_04
    {"doc_id": "CH_DOC_04", "subject_id": "ent_ch_helios", "predicate": "LOCATED_IN", "object_id": "ent_ch_osaka", "polarity": "affirmed", "temporal_scope": "2024", "quote": "Helios Quantum Lab is located in Osaka Bay Cluster in 2024."},
    {"doc_id": "CH_DOC_04", "subject_id": "ent_ch_okafor", "predicate": "FOUNDED", "object_id": "ent_ch_helios", "polarity": "negated", "temporal_scope": None, "quote": "Dr. Nadia Okafor did not found Helios Quantum Lab."},
    # CH_DOC_05
    {"doc_id": "CH_DOC_05", "subject_id": "ent_ch_helios", "predicate": "FUNDED", "object_id": "ent_ch_vesper", "polarity": "affirmed", "temporal_scope": "2022-2024", "quote": "Helios Quantum Lab funded Project Vesper from 2022 to 2024."},
    {"doc_id": "CH_DOC_05", "subject_id": "ent_ch_alvarez", "predicate": "WORKED_ON", "object_id": "ent_ch_vesper", "polarity": "affirmed", "temporal_scope": "2023", "quote": "Dr. Mateo Alvarez worked on Project Vesper in 2023."},
    {"doc_id": "CH_DOC_05", "subject_id": "ent_ch_alvarez", "predicate": "EMPLOYED_BY", "object_id": "ent_ch_iongrid", "polarity": "affirmed", "temporal_scope": "2021-2024", "quote": "Dr. Mateo Alvarez was employed by IonGrid Labs from 2021 to 2024."},
    {"doc_id": "CH_DOC_05", "subject_id": "ent_ch_iongrid", "predicate": "LOCATED_IN", "object_id": "ent_ch_osaka", "polarity": "affirmed", "temporal_scope": None, "quote": "IonGrid Labs is located in Osaka Bay Cluster."},
    # CH_DOC_06
    {"doc_id": "CH_DOC_06", "subject_id": "ent_ch_alvarez", "predicate": "EMPLOYED_BY", "object_id": "ent_ch_kestrel", "polarity": "negated", "temporal_scope": None, "quote": "Dr. Mateo Alvarez was never employed by Kestrel Foundry."},
    {"doc_id": "CH_DOC_06", "subject_id": "ent_ch_silva", "predicate": "EMPLOYED_BY", "object_id": "ent_ch_iongrid", "polarity": "affirmed", "temporal_scope": "2014-2016", "quote": "Dr. Sofia Silva was employed by IonGrid Labs from 2014 to 2016"},
    # CH_DOC_07
    {"doc_id": "CH_DOC_07", "subject_id": "ent_ch_okafor", "predicate": "FOUNDED", "object_id": "ent_ch_helios", "polarity": "affirmed", "temporal_scope": "2020", "quote": "Dr. Nadia Okafor founded Helios Quantum Lab in 2020."},
    {"doc_id": "CH_DOC_07", "subject_id": "ent_ch_helios", "predicate": "DEVELOPED", "object_id": "ent_ch_stratalink", "polarity": "affirmed", "temporal_scope": "2022", "quote": "Helios Quantum Lab developed StrataLink Protocol in 2022."},
    # CH_DOC_08
    {"doc_id": "CH_DOC_08", "subject_id": "ent_ch_solaris", "predicate": "LOCATED_IN", "object_id": "ent_ch_munich", "polarity": "affirmed", "temporal_scope": None, "quote": "Solaris Microelectronics is located in Munich Photonics Hub."},
    {"doc_id": "CH_DOC_08", "subject_id": "ent_ch_solaris", "predicate": "FUNDED", "object_id": "ent_ch_vesper", "polarity": "affirmed", "temporal_scope": "2024", "quote": "Solaris Microelectronics funded Project Vesper in 2024."},
]


def build_challenge_corpus() -> Dict[str, Any]:
    """Validates and compiles the independent CHALLENGE-Q01 corpus."""
    doc_map = {d["id"]: d for d in CHALLENGE_DOCUMENTS}
    compiled_claims: Dict[str, Dict[str, Any]] = {}
    compiled_evidence: List[Dict[str, Any]] = []
    contradiction_pairs = []

    for idx, item in enumerate(CHALLENGE_RAW_CLAIMS):
        doc = doc_map[item["doc_id"]]
        raw_text = doc["raw_text"]
        quote = item["quote"]
        start_offset = raw_text.find(quote)
        if start_offset == -1:
            raise ValueError(f"Challenge quotation not found in {item['doc_id']}: {quote}")
        end_offset = start_offset + len(quote)
        v_res = validate_evidence_quotation(raw_text, quote, start_offset, end_offset)
        if not v_res.is_valid:
            raise ValueError(f"Challenge quotation validation failed: {v_res.reason}")

        claim_id = compute_claim_fingerprint(
            subject_id=item["subject_id"],
            predicate=item["predicate"],
            object_id=item["object_id"],
            polarity=item["polarity"],
            temporal_scope=item["temporal_scope"],
        )
        ev_id = f"ev_{item['doc_id'].lower()}_{idx + 1:02d}"

        if claim_id not in compiled_claims:
            compiled_claims[claim_id] = {
                "id": claim_id,
                "subject_id": item["subject_id"],
                "predicate": item["predicate"],
                "object_id": item["object_id"],
                "polarity": item["polarity"],
                "temporal_scope": item["temporal_scope"],
                "confidence": 1.0,
                "evidence_ids": [ev_id],
                "contradiction_ids": [],
            }
        else:
            compiled_claims[claim_id]["evidence_ids"].append(ev_id)

        compiled_evidence.append(
            {
                "id": ev_id,
                "claim_id": claim_id,
                "document_id": item["doc_id"],
                "quote": quote,
                "page": 1,
                "chunk_id": f"chk_{item['doc_id']}_01",
                "char_offset_start": start_offset,
                "char_offset_end": end_offset,
                "confidence": 1.0,
            }
        )

    claim_list = list(compiled_claims.values())
    for i, c1 in enumerate(claim_list):
        for c2 in claim_list[i + 1 :]:
            if c1["predicate"] != c2["predicate"]:
                continue
            same_pair = (
                (c1["subject_id"] == c2["subject_id"] and c1["object_id"] == c2["object_id"])
                or (
                    is_symmetric_predicate(c1["predicate"])
                    and {c1["subject_id"], c1["object_id"]} == {c2["subject_id"], c2["object_id"]}
                )
            )
            opp_pol = same_pair and c1["polarity"] != c2["polarity"]
            func_conflict = (
                is_functional_predicate(c1["predicate"])
                and c1["subject_id"] == c2["subject_id"]
                and c1["object_id"] != c2["object_id"]
                and c1["polarity"] == "affirmed"
                and c2["polarity"] == "affirmed"
            )
            if (opp_pol or func_conflict) and temporal_scopes_overlap(c1["temporal_scope"], c2["temporal_scope"]):
                contradiction_pairs.append((c1["id"], c2["id"]))
                c1["contradiction_ids"].append(c2["id"])
                c2["contradiction_ids"].append(c1["id"])

    return {
        "documents": CHALLENGE_DOCUMENTS,
        "entities": CHALLENGE_ENTITIES,
        "claims": claim_list,
        "evidence": compiled_evidence,
        "contradictions": contradiction_pairs,
    }


def populate_challenge_repository(repo: Any) -> None:
    """Populates a graph repository cleanly with the CHALLENGE-Q01 corpus."""
    repo.clear()
    data = build_challenge_corpus()
    for d in data["documents"]:
        repo.add_document(
            Document(
                id=d["id"],
                title=d["title"],
                source_type=d["source_type"],
                publication_date=d.get("publication_date"),
                content_hash=d["content_hash"],
                ingestion_timestamp="2026-11-29T00:00:00Z",
                raw_text=d["raw_text"],
            )
        )
    for e in data["entities"]:
        repo.add_entity(
            Entity(
                id=e["id"],
                canonical_name=e["canonical_name"],
                type=EntityType(e["type"]),
                aliases=e.get("aliases", []),
            )
        )
    for c in data["claims"]:
        repo.add_claim(
            Claim(
                id=c["id"],
                subject_id=c["subject_id"],
                predicate=c["predicate"],
                object_id=c["object_id"],
                polarity=Polarity(c["polarity"]),
                temporal_scope=c.get("temporal_scope"),
                confidence=c.get("confidence", 1.0),
                evidence_ids=c.get("evidence_ids", []),
                contradiction_ids=c.get("contradiction_ids", []),
            )
        )
    for ev in data["evidence"]:
        repo.add_evidence(
            Evidence(
                id=ev["id"],
                claim_id=ev["claim_id"],
                document_id=ev["document_id"],
                quote=ev["quote"],
                page=ev.get("page", 1),
                chunk_id=ev.get("chunk_id"),
                char_offset_start=ev["char_offset_start"],
                char_offset_end=ev["char_offset_end"],
                confidence=ev.get("confidence", 1.0),
            )
        )
    for c1, c2 in data["contradictions"]:
        repo.add_contradiction(c1, c2)
