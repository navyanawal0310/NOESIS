"""Dependency Injection Providers for NOESIS FastAPI Backend."""

from typing import Dict

from fastapi import Depends, HTTPException, Request, status

from backend.app.atlas.service import AtlasAnalyticsService
from backend.app.discovery.engine import DeterministicDiscoveryEngine
from backend.app.extraction.pipeline import EvidenceConstrainedExtractor
from backend.app.graph.base import BaseGraphRepository
from backend.app.graph.factory import get_graph_repository, get_workspace_manager
from backend.app.llm.base import BaseLLMProvider
from backend.app.llm.factory import get_llm_provider
from backend.app.reasoning.answer_generator import GroundedAnswerGenerator
from backend.app.reasoning.engine import BoundedReasoningEngine
from backend.app.reasoning.gap_detector import KnowledgeGapDetector
from backend.app.reasoning.nl_planner import NLQueryPlanner
from backend.app.reasoning.stress_service import StressConflictAnalyticsService
from backend.app.storage.workspace_manager import WorkspaceManager, WorkspaceNotFoundError
from backend.app.workspace.service import AnalystWorkspaceService


def get_workspace_manager_dep() -> WorkspaceManager:
    """Provides the durable SQLite WorkspaceManager."""
    return get_workspace_manager()


def get_repository(request: Request) -> BaseGraphRepository:
    """Provides the graph repository scoped to the request workspace or default active workspace."""
    requested_ws = request.headers.get("X-Noesis-Workspace") or request.query_params.get("workspace_id")
    ws_id = requested_ws.strip() if requested_ws and requested_ws.strip() else None
    try:
        return get_graph_repository(workspace_id=ws_id)
    except WorkspaceNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


def get_reasoning_engine(
    repo: BaseGraphRepository = Depends(get_repository),
) -> BoundedReasoningEngine:
    """Provides a BoundedReasoningEngine instance configured with the active repository."""
    return BoundedReasoningEngine(repository=repo)


def get_llm() -> BaseLLMProvider:
    """Provides the active local LLM provider singleton."""
    return get_llm_provider()


def get_gap_detector(
    repo: BaseGraphRepository = Depends(get_repository),
) -> KnowledgeGapDetector:
    """Provides a KnowledgeGapDetector instance."""
    return KnowledgeGapDetector(repository=repo)


def get_query_planner(
    repo: BaseGraphRepository = Depends(get_repository),
    llm: BaseLLMProvider = Depends(get_llm),
) -> NLQueryPlanner:
    """Provides an NLQueryPlanner configured with the graph repo and local LLM."""
    return NLQueryPlanner(repository=repo, llm_provider=llm)


def get_answer_generator(
    llm: BaseLLMProvider = Depends(get_llm),
) -> GroundedAnswerGenerator:
    """Provides a GroundedAnswerGenerator instance."""
    return GroundedAnswerGenerator(llm_provider=llm)


def get_extractor(
    repo: BaseGraphRepository = Depends(get_repository),
    llm: BaseLLMProvider = Depends(get_llm),
) -> EvidenceConstrainedExtractor:
    """Provides an EvidenceConstrainedExtractor configured with repo and local LLM."""
    return EvidenceConstrainedExtractor(llm_provider=llm, repository=repo)


_DISCOVERY_ENGINES_BY_REPO: Dict[int, DeterministicDiscoveryEngine] = {}
_ATLAS_SERVICES_BY_REPO: Dict[int, AtlasAnalyticsService] = {}


def get_discovery_engine(
    repo: BaseGraphRepository = Depends(get_repository),
) -> DeterministicDiscoveryEngine:
    """Provides a revision-cached DeterministicDiscoveryEngine bound to the active repository."""
    key = id(repo)
    engine = _DISCOVERY_ENGINES_BY_REPO.get(key)
    if engine is None:
        engine = DeterministicDiscoveryEngine(
            repository=repo,
            reasoning_engine=BoundedReasoningEngine(repository=repo),
        )
        _DISCOVERY_ENGINES_BY_REPO[key] = engine
    return engine


def get_atlas_service(
    repo: BaseGraphRepository = Depends(get_repository),
) -> AtlasAnalyticsService:
    """Provides a revision-cached AtlasAnalyticsService bound to the active repository."""
    key = id(repo)
    svc = _ATLAS_SERVICES_BY_REPO.get(key)
    if svc is None:
        svc = AtlasAnalyticsService(
            repository=repo,
            discovery_engine=get_discovery_engine(repo),
        )
        _ATLAS_SERVICES_BY_REPO[key] = svc
    return svc


_STRESS_SERVICES_BY_REPO: Dict[int, StressConflictAnalyticsService] = {}
_WORKSPACE_SERVICES_BY_REPO: Dict[int, AnalystWorkspaceService] = {}


def get_stress_conflict_service(
    repo: BaseGraphRepository = Depends(get_repository),
) -> StressConflictAnalyticsService:
    """Provides a StressConflictAnalyticsService bound to the active repository."""
    key = id(repo)
    svc = _STRESS_SERVICES_BY_REPO.get(key)
    if svc is None:
        svc = StressConflictAnalyticsService(engine=BoundedReasoningEngine(repository=repo))
        _STRESS_SERVICES_BY_REPO[key] = svc
    return svc


def get_analyst_workspace_service(
    repo: BaseGraphRepository = Depends(get_repository),
) -> AnalystWorkspaceService:
    """Provides an AnalystWorkspaceService bound to the active repository."""
    key = id(repo)
    svc = _WORKSPACE_SERVICES_BY_REPO.get(key)
    if svc is None:
        svc = AnalystWorkspaceService(
            engine=BoundedReasoningEngine(repository=repo),
            discovery_engine=get_discovery_engine(repo),
        )
        _WORKSPACE_SERVICES_BY_REPO[key] = svc
    return svc
