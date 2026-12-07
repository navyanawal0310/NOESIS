import { useCallback, useEffect, useState } from 'react';
import {
  ConflictAnnotationRecord,
  ConflictWorkflowStatus,
  WorkspaceId,
} from '../types';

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
        return {
          ...prev,
          [workspaceId]: {
            ...ws,
            [conflictId]: {
              ...current,
              ...patch,
              historyLog: nextHistory,
              updatedAt: now,
            },
          },
        };
      });
    },
    [workspaceId]
  );

  return { getAnnotation, updateAnnotation };
}
