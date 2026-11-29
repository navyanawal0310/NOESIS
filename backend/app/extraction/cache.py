"""Persistent Versioned Extraction Cache for Document Chunks."""

import hashlib
import json
import logging
from pathlib import Path
from typing import Any, Dict, Optional

from backend.app.config import settings
from backend.app.ontology.predicates import PREDICATE_REGISTRY

logger = logging.getLogger("noesis.extraction.cache")

PROMPT_VERSION = "v2.0_adaptive_evidence_constrained"
SCHEMA_VERSION = "v2.0_modality_unsupported"
STRATEGY_VERSION = "v2.0_staged_gate"


def compute_ontology_version() -> str:
    """Computes a stable digest representing the active predicate registry semantics."""
    entries = [
        {
            "p": p.value,
            "sym": sem.is_symmetric,
            "func": sem.is_functional,
            "dom": [d.value for d in sem.domain_types],
            "rng": [r.value for r in sem.range_types],
        }
        for p, sem in sorted(PREDICATE_REGISTRY.items(), key=lambda kv: kv[0].value)
    ]
    raw = json.dumps(entries, sort_keys=True)
    return "ont_" + hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12]


ONTOLOGY_VERSION = compute_ontology_version()


class ExtractionCache:
    """Caches LLM extraction payloads on disk with full configuration and ontology versioning."""

    def __init__(self, cache_dir: Optional[str] = None):
        self.cache_dir = Path(cache_dir or settings.EXTRACTION_CACHE_DIR)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.hits = 0
        self.misses = 0

    def _compute_key(
        self,
        chunk_text: str,
        model_id: str,
        model_digest: str = "",
        context_signature: str = "",
        content_hash: str = "",
        settings_signature: Optional[Dict[str, Any]] = None,
        mode: str = STRATEGY_VERSION,
    ) -> str:
        """Constructs a deterministic cache key sensitive to prompt, schema, ontology, model, and settings."""
        cfg_dict = settings_signature or {
            "temperature": settings.OLLAMA_TEMPERATURE,
            "context_length": settings.OLLAMA_CONTEXT_LENGTH,
            "max_tokens": settings.OLLAMA_MAX_GENERATED_TOKENS,
            "think": settings.OLLAMA_THINK,
        }
        cfg_str = json.dumps(cfg_dict, sort_keys=True)
        payload = (
            f"{chunk_text}|{model_id}|{model_digest}|{PROMPT_VERSION}|{SCHEMA_VERSION}|"
            f"{ONTOLOGY_VERSION}|{mode}|{context_signature}|{content_hash}|{cfg_str}"
        )
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

    def get(
        self,
        chunk_text: str,
        model_id: str,
        model_digest: str = "",
        context_signature: str = "",
        content_hash: str = "",
        settings_signature: Optional[Dict[str, Any]] = None,
        mode: str = STRATEGY_VERSION,
    ) -> Optional[Dict[str, Any]]:
        """Retrieves cached extraction output if all versioned configuration factors match."""
        key = self._compute_key(
            chunk_text=chunk_text,
            model_id=model_id,
            model_digest=model_digest,
            context_signature=context_signature,
            content_hash=content_hash,
            settings_signature=settings_signature,
            mode=mode,
        )
        path = self.cache_dir / f"{key}.json"

        if path.exists():
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                self.hits += 1
                logger.debug("Extraction cache hit for key %s", key[:12])
                return data
            except Exception as e:
                logger.warning("Failed to read cache file %s: %s", path, str(e))
        self.misses += 1
        return None

    def set(
        self,
        chunk_text: str,
        model_id: str,
        extraction_data: Dict[str, Any],
        model_digest: str = "",
        context_signature: str = "",
        content_hash: str = "",
        settings_signature: Optional[Dict[str, Any]] = None,
        mode: str = STRATEGY_VERSION,
    ) -> None:
        """Stores extraction output under full versioned cache key."""
        key = self._compute_key(
            chunk_text=chunk_text,
            model_id=model_id,
            model_digest=model_digest,
            context_signature=context_signature,
            content_hash=content_hash,
            settings_signature=settings_signature,
            mode=mode,
        )
        path = self.cache_dir / f"{key}.json"
        try:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(extraction_data, f, indent=2)
            logger.debug("Saved extraction cache for key %s", key[:12])
        except Exception as e:
            logger.warning("Failed to write extraction cache to %s: %s", path, str(e))

    def clear(self) -> int:
        """Removes all cached extraction entries."""
        count = 0
        for p in self.cache_dir.glob("*.json"):
            try:
                p.unlink()
                count += 1
            except Exception:
                pass
        self.hits = 0
        self.misses = 0
        return count
