import { useCallback, useEffect, useState } from 'react';
import {
  ConflictAnnotationRecord,
  ConflictWorkflowStatus,
  WorkspaceId,
} from '../types';
import {
  durableListRecords,
  durableUpsertRecord,
} from '../storage/workspaceStorage';

const CONFLICT_ANNOTATIONS_KEY = 'noesis_conflict_annotations_v1';

export function useConflictAnnotations(workspaceId: WorkspaceId) {
  const [store, setStore] = useState<Record<string, Record<string, ConflictAnnotationRecord>>>(() => {
    try {
      const raw = window.localStorage.getItem(CONFLICT_ANNOTATIONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return {};
  });

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    durableListRecords(workspaceId, 'conflict_review')
      .then((rows) => {
        if (!active) return;
        const map: Record<string, ConflictAnnotationRecord> = {};
        rows.forEach((r) => {
          const rec = r.payload as ConflictAnnotationRecord;
          map[rec.conflictId || r.record_id] = rec;
        });
        setStore((prev) => ({ ...prev, [workspaceId]: map }));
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
      window.localStorage.setItem(CONFLICT_ANNOTATIONS_KEY, JSON.stringify(store));
    } catch {
      // Ignore storage quota errors
    }
  }, [store]);

  const workspaceMap = store[workspaceId] || {};

  const getAnnotation = useCallback(
    (conflictId: string): ConflictAnnotationRecord => {
      const found = workspaceMap[conflictId];
      if (!found) {
        return {
          conflictId,
          status: 'Unreviewed',
          notes: '',
          attachedDocumentIds: [],
          attachedExperimentIds: [],
          attachedInvestigationQuestions: [],
          attachedFindingIds: [],
          historyLog: [],
          updatedAt: '',
        };
      }
      return {
        ...found,
        attachedFindingIds: found.attachedFindingIds || [],
        historyLog: found.historyLog || [],
      };
    },
    [workspaceMap]
  );

  const updateAnnotation = useCallback(
    (
      conflictId: string,
      patch: Partial<{
        status: ConflictWorkflowStatus;
        notes: string;
        attachedDocumentIds: string[];
        attachedExperimentIds: string[];
        attachedInvestigationQuestions: string[];
        attachedFindingIds: string[];
      }>,
      historyEvent?: string
    ) => {
      const now = new Date().toISOString();
      setStore((prev) => {
        const ws = prev[workspaceId] || {};
        const current = ws[conflictId] || {
          conflictId,
          status: 'Unreviewed' as ConflictWorkflowStatus,
          notes: '',
          attachedDocumentIds: [],
          attachedExperimentIds: [],
          attachedInvestigationQuestions: [],
          attachedFindingIds: [],
          historyLog: [],
          updatedAt: now,
        };
        const nextHistory = historyEvent
          ? [{ timestamp: now, action: historyEvent }, ...(current.historyLog || [])].slice(0, 25)
          : current.historyLog || [];
        const nextRecord: ConflictAnnotationRecord = {
          ...current,
          ...patch,
          historyLog: nextHistory,
          updatedAt: now,
        };
        void durableUpsertRecord(
          workspaceId,
          'conflict_review',
          conflictId,
          `Conflict Review: ${conflictId}`,
          nextRecord
        );
        return {
          ...prev,
          [workspaceId]: {
            ...ws,
            [conflictId]: nextRecord,
          },
        };
      });
    },
    [workspaceId]
  );

  return { getAnnotation, updateAnnotation };
}
