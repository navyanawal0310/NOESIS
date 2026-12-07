import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AtlasAdvancedFilterState,
  AtlasBookmark,
  AtlasGraphLens,
  AtlasWorkspaceMode,
  EntityType,
  WorkspaceId,
} from '../types';

const ATLAS_BOOKMARKS_STORAGE_KEY = 'noesis_atlas_bookmarks_v1';

export function createDefaultAtlasFilters(): AtlasAdvancedFilterState {
  return {
    entityTypes: {
      PERSON: true,
      ORGANIZATION: true,
      PROJECT: true,
      TECHNOLOGY: true,
      LOCATION: true,
      PUBLICATION: true,
      CONCEPT: true,
    } as Record<EntityType, boolean>,
    selectedPredicates: [],
    selectedDocumentIds: [],
    dateFromYear: null,
    dateToYear: null,
    includeUndated: true,
    eligibility: 'ALL',
    polarity: 'ALL',
    modality: 'ALL',
    conflictOnly: false,
    communityId: null,
  };
}

export function useAtlasBookmarks(workspaceId: WorkspaceId, currentRevision: string) {
  const [allBookmarks, setAllBookmarks] = useState<AtlasBookmark[]>(() => {
    try {
      const raw = window.localStorage.getItem(ATLAS_BOOKMARKS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage read errors
    }
    return [];
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        ATLAS_BOOKMARKS_STORAGE_KEY,
        JSON.stringify(allBookmarks.slice(0, 60))
      );
    } catch {
      // Ignore storage write errors
    }
  }, [allBookmarks]);

  const bookmarks = useMemo(
    () =>
      allBookmarks
        .filter((b) => b.workspaceId === workspaceId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [allBookmarks, workspaceId]
  );

  const saveBookmark = useCallback(
    (params: {
      name: string;
      notes?: string;
      mode: AtlasWorkspaceMode;
      lens: AtlasGraphLens;
      selectedEntityId?: string | null;
      compareEntityId?: string | null;
      pathStartId?: string | null;
      pathEndId?: string | null;
      selectedPathIndex?: number;
      filters: AtlasAdvancedFilterState;
      cameraZoom?: number;
      cameraPan?: { x: number; y: number };
    }): AtlasBookmark => {
      const bm: AtlasBookmark = {
        id: `atlas_bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: params.name.trim() || `Atlas Snapshot (${params.lens})`,
        notes: params.notes?.trim() || undefined,
        createdAt: new Date().toISOString(),
        workspaceId,
        graphRevision: currentRevision,
        mode: params.mode,
        lens: params.lens,
        selectedEntityId: params.selectedEntityId ?? null,
        compareEntityId: params.compareEntityId ?? null,
        pathStartId: params.pathStartId ?? null,
        pathEndId: params.pathEndId ?? null,
        selectedPathIndex: params.selectedPathIndex,
        filters: params.filters,
        cameraZoom: params.cameraZoom,
        cameraPan: params.cameraPan,
      };
      setAllBookmarks((prev) => [bm, ...prev]);
      return bm;
    },
    [workspaceId, currentRevision]
  );

  const renameBookmark = useCallback((id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setAllBookmarks((prev) => prev.map((b) => (b.id === id ? { ...b, name: clean } : b)));
  }, []);

  const deleteBookmark = useCallback((id: string) => {
    setAllBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const isBookmarkStale = useCallback(
    (bm: AtlasBookmark) => Boolean(currentRevision && bm.graphRevision && bm.graphRevision !== currentRevision),
    [currentRevision]
  );

  return {
    bookmarks,
    saveBookmark,
    renameBookmark,
    deleteBookmark,
    isBookmarkStale,
  };
}
