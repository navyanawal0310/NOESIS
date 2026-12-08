import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AtlasAdvancedFilterState,
  AtlasBookmark,
  AtlasGraphLens,
  AtlasWorkspaceMode,
  EntityType,
  WorkspaceId,
} from '../types';
import {
  durableDeleteRecord,
  durableListRecords,
  durableUpsertRecord,
} from '../storage/workspaceStorage';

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
    if (!workspaceId) return;
    let active = true;
    durableListRecords(workspaceId, 'atlas_bookmark')
      .then((rows) => {
        if (!active) return;
        const remote = rows.map((r) => ({ ...(r.payload as AtlasBookmark), workspaceId }));
        setAllBookmarks((prev) => {
          const otherWs = prev.filter((b) => b.workspaceId !== workspaceId);
          return [...remote, ...otherWs];
        });
      })
      .catch(() => {
        // Keep local draft when offline
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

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
      void durableUpsertRecord(workspaceId, 'atlas_bookmark', bm.id, bm.name, bm, currentRevision);
      return bm;
    },
    [workspaceId, currentRevision]
  );

  const renameBookmark = useCallback(
    (id: string, name: string) => {
      const clean = name.trim();
      if (!clean) return;
      setAllBookmarks((prev) =>
        prev.map((b) => {
          if (b.id !== id) return b;
          const updated = { ...b, name: clean };
          void durableUpsertRecord(
            workspaceId,
            'atlas_bookmark',
            id,
            clean,
            updated,
            currentRevision
          );
          return updated;
        })
      );
    },
    [workspaceId, currentRevision]
  );

  const deleteBookmark = useCallback(
    (id: string) => {
      setAllBookmarks((prev) => prev.filter((b) => b.id !== id));
      void durableDeleteRecord(workspaceId, 'atlas_bookmark', id);
    },
    [workspaceId]
  );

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
