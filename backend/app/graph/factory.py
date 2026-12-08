"""Graph Repository Factory and Lifecycle Management."""

import logging
from typing import Optional

from backend.app.config import settings
from backend.app.graph.base import BaseGraphRepository
from backend.app.graph.in_memory import InMemoryGraphRepository
from backend.app.graph.neo4j import Neo4jGraphRepository

logger = logging.getLogger("noesis.graph.factory")

_repository_instance: Optional[BaseGraphRepository] = None
_explicit_override_repo: Optional[BaseGraphRepository] = None
_workspace_manager_instance = None


def get_workspace_manager():
    """Returns or initializes the durable SQLite WorkspaceManager when sqlite mode is active."""
    global _workspace_manager_instance
    if _workspace_manager_instance is not None:
        return _workspace_manager_instance

    from backend.app.storage.sqlite_db import SQLiteStorageEngine
    from backend.app.storage.workspace_manager import WorkspaceManager

    engine = SQLiteStorageEngine(settings.SQLITE_DB_PATH)
    _workspace_manager_instance = WorkspaceManager(engine)
    return _workspace_manager_instance


def set_workspace_manager(manager) -> None:
    """Explicitly sets or resets the WorkspaceManager instance (primarily for tests)."""
    global _workspace_manager_instance
    _workspace_manager_instance = manager


def get_graph_repository(workspace_id: Optional[str] = None) -> BaseGraphRepository:
    """Returns a graph repository for the requested workspace or singleton fallback.

    Respects explicit test overrides (via set_graph_repository) when workspace_id is None,
    otherwise uses durable per-workspace SQLite repositories when GRAPH_STORAGE_MODE='sqlite'.
    """
    global _repository_instance

    if workspace_id is None and _explicit_override_repo is not None:
        return _explicit_override_repo

    mode = settings.GRAPH_STORAGE_MODE.lower()
    if mode == "sqlite":
        return get_workspace_manager().get_repository(workspace_id)

    if _repository_instance is not None:
        return _repository_instance

    if mode == "neo4j":
        try:
            neo4j_repo = Neo4jGraphRepository()
            if neo4j_repo.is_healthy():
                logger.info("Active storage mode: Neo4jGraphRepository (persistent database).")
                _repository_instance = neo4j_repo
                return _repository_instance
            logger.warning("Neo4j configured but unhealthy. Falling back to InMemoryGraphRepository.")
        except Exception as e:
            logger.warning("Failed to initialize Neo4j (%s). Falling back to InMemoryGraphRepository.", str(e))

    logger.info("Active storage mode: InMemoryGraphRepository (native traversal engine).")
    _repository_instance = InMemoryGraphRepository()
    return _repository_instance


def set_graph_repository(repo: Optional[BaseGraphRepository]) -> None:
    """Explicitly sets the graph repository instance (primarily for tests)."""
    global _repository_instance, _explicit_override_repo
    _explicit_override_repo = repo
    _repository_instance = repo
