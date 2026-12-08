import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  InvestigationLayoutMode,
  InvestigationMessage,
  InvestigationThread,
  PersistentThreadPayload,
  SavedFinding,
  ThreadContextState,
  WorkspaceId,
} from '../types';
import { api } from '../services/api';
import {
  durableDeleteRecord,
  durableDeleteThread,
  durableListRecords,
  durableUpsertRecord,
  durableUpsertThread,
  setTrackedRecordVersion,
} from '../storage/workspaceStorage';

const THREADS_STORAGE_KEY = 'noesis_inv_threads_v1';
const ACTIVE_THREAD_STORAGE_KEY = 'noesis_inv_active_thread_v1';
const SAVED_FINDINGS_STORAGE_KEY = 'noesis_saved_findings_v1';
const LAYOUT_STORAGE_KEY = 'noesis_inv_layout_v1';

export interface InvestigationLayoutConfig {
  mode: InvestigationLayoutMode;
  leftSidebarOpen: boolean;
  inspectorOpen: boolean;
  leftWidthPx: number;
  inspectorWidthPx: number;
}

const DEFAULT_LAYOUT: InvestigationLayoutConfig = {
  mode: 'split',
  leftSidebarOpen: true,
  inspectorOpen: false,
  leftWidthPx: 272,
  inspectorWidthPx: 368,
};

export function createEmptyThreadContext(): ThreadContextState {
  return {
    focusedEntityId: null,
    focusedEntityName: null,
    previousEntityIds: [],
    previousAnswerEntityIds: [],
    previousQuestion: null,
    sourceDocumentIds: [],
    excludedDocumentIds: [],
    temporalConstraint: null,
  };
}

function makeThreadId(): string {
  return `thr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createThreadRecord(
  workspaceId: WorkspaceId,
  graphRevision: string,
  opts?: {
    title?: string;
    parentThreadId?: string | null;
    parentMessageId?: string | null;
    branchedFromEntityName?: string | null;
    initialContext?: Partial<ThreadContextState>;
  }
): InvestigationThread {
  const now = new Date().toISOString();
  return {
    id: makeThreadId(),
    title: opts?.title?.trim() || 'Untitled Investigation',
    createdAt: now,
    updatedAt: now,
    workspaceId,
    graphRevisionAtLastRun: graphRevision,
    parentThreadId: opts?.parentThreadId ?? null,
    parentMessageId: opts?.parentMessageId ?? null,
    branchedFromEntityName: opts?.branchedFromEntityName ?? null,
    context: {
      ...createEmptyThreadContext(),
      ...(opts?.initialContext || {}),
    },
    messages: [],
  };
}

function loadJsonFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    // Ignore storage read errors
  }
  return fallback;
}

function toPersistentThreadPayload(t: InvestigationThread): PersistentThreadPayload {
  return {
    thread_id: t.id,
    title: t.title,
    parent_thread_id: t.parentThreadId ?? null,
    parent_message_id: t.parentMessageId ?? null,
    branched_from_entity_name: t.branchedFromEntityName ?? null,
    graph_revision_at_last_run: t.graphRevisionAtLastRun || '',
    context: t.context as unknown as Record<string, any>,
    messages: t.messages as any[],
    created_at: t.createdAt,
    updated_at: t.updatedAt,
    version: 1,
  };
}

function fromPersistentThreadPayload(
  p: PersistentThreadPayload,
  workspaceId: WorkspaceId
): InvestigationThread {
  return {
    id: p.thread_id,
    title: p.title,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    workspaceId,
    graphRevisionAtLastRun: p.graph_revision_at_last_run || '',
    parentThreadId: p.parent_thread_id ?? null,
    parentMessageId: p.parent_message_id ?? null,
    branchedFromEntityName: p.branched_from_entity_name ?? null,
    context: {
      ...createEmptyThreadContext(),
      ...(p.context || {}),
    },
    messages: Array.isArray(p.messages) ? p.messages : [],
  };
}

export function useInvestigationThreads(workspaceId: WorkspaceId, graphRevision: string) {
  const [allThreads, setAllThreads] = useState<InvestigationThread[]>(() => {
    const loaded = loadJsonFromStorage<InvestigationThread[]>(THREADS_STORAGE_KEY, []);
    return Array.isArray(loaded) ? loaded : [];
  });

  const [activeThreadByWorkspace, setActiveThreadByWorkspace] = useState<Record<string, string>>(() =>
    loadJsonFromStorage<Record<string, string>>(ACTIVE_THREAD_STORAGE_KEY, {})
  );

  const [savedFindings, setSavedFindings] = useState<SavedFinding[]>(() => {
    const loaded = loadJsonFromStorage<SavedFinding[]>(SAVED_FINDINGS_STORAGE_KEY, []);
    return Array.isArray(loaded) ? loaded : [];
  });

  const [layoutConfig, setLayoutConfig] = useState<InvestigationLayoutConfig>(() => {
    const loaded = loadJsonFromStorage<Partial<InvestigationLayoutConfig>>(LAYOUT_STORAGE_KEY, {});
    return { ...DEFAULT_LAYOUT, ...loaded };
  });

  const threadTimersRef = useRef<Map<string, number>>(new Map());

  const scheduleThreadSave = useCallback(
    (thread: InvestigationThread) => {
      const existingTimer = threadTimersRef.current.get(thread.id);
      if (existingTimer) window.clearTimeout(existingTimer);
      const timerId = window.setTimeout(() => {
        threadTimersRef.current.delete(thread.id);
        void durableUpsertThread(thread.workspaceId, toPersistentThreadPayload(thread));
      }, 220);
      threadTimersRef.current.set(thread.id, timerId);
    },
    []
  );

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    Promise.all([
      api.listThreads(workspaceId),
      durableListRecords(workspaceId, 'saved_finding'),
    ])
      .then(([remoteThreads, remoteFindings]) => {
        if (!active) return;
        const mappedThreads = remoteThreads.map((p) => {
          setTrackedRecordVersion(workspaceId, '__thread__', p.thread_id, p.version);
          return fromPersistentThreadPayload(p, workspaceId);
        });
        setAllThreads((prev) => [
          ...mappedThreads,
          ...prev.filter((t) => t.workspaceId !== workspaceId),
        ]);
        const mappedFindings = remoteFindings.map((r) => ({
          ...(r.payload as SavedFinding),
          workspaceId,
        }));
        setSavedFindings((prev) => [
          ...mappedFindings,
          ...prev.filter((f) => f.workspaceId !== workspaceId),
        ]);
      })
      .catch(() => {
        // Keep local draft when offline
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

  // Persist locally in browser storage
  useEffect(() => {
    try {
      window.localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(allThreads.slice(0, 60)));
    } catch {
      // Ignore quota errors
    }
  }, [allThreads]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVE_THREAD_STORAGE_KEY, JSON.stringify(activeThreadByWorkspace));
    } catch {
      // Ignore
    }
  }, [activeThreadByWorkspace]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_FINDINGS_STORAGE_KEY, JSON.stringify(savedFindings.slice(0, 100)));
    } catch {
      // Ignore
    }
  }, [savedFindings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layoutConfig));
    } catch {
      // Ignore
    }
  }, [layoutConfig]);

  // Threads filtered strictly to active workspace
  const workspaceThreads = useMemo(
    () =>
      allThreads
        .filter((t) => t.workspaceId === workspaceId)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [allThreads, workspaceId]
  );

  const workspaceSavedFindings = useMemo(
    () =>
      savedFindings
        .filter((f) => f.workspaceId === workspaceId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [savedFindings, workspaceId]
  );

  // Ensure active workspace always has at least one selected thread
  const activeThreadId = activeThreadByWorkspace[workspaceId] || workspaceThreads[0]?.id || null;

  useEffect(() => {
    if (workspaceThreads.length === 0) {
      const fresh = createThreadRecord(workspaceId, graphRevision);
      setAllThreads((prev) => [fresh, ...prev]);
      setActiveThreadByWorkspace((prev) => ({ ...prev, [workspaceId]: fresh.id }));
    } else if (!activeThreadId || !workspaceThreads.some((t) => t.id === activeThreadId)) {
      setActiveThreadByWorkspace((prev) => ({
        ...prev,
        [workspaceId]: workspaceThreads[0].id,
      }));
    }
  }, [workspaceThreads, workspaceId, graphRevision, activeThreadId]);

  const activeThread = useMemo(
    () => workspaceThreads.find((t) => t.id === activeThreadId) || workspaceThreads[0] || null,
    [workspaceThreads, activeThreadId]
  );

  const selectThread = useCallback(
    (threadId: string) => {
      setActiveThreadByWorkspace((prev) => ({ ...prev, [workspaceId]: threadId }));
    },
    [workspaceId]
  );

  const createThread = useCallback(
    (opts?: {
      title?: string;
      parentThreadId?: string | null;
      parentMessageId?: string | null;
      branchedFromEntityName?: string | null;
      initialContext?: Partial<ThreadContextState>;
    }): InvestigationThread => {
      const fresh = createThreadRecord(workspaceId, graphRevision, opts);
      setAllThreads((prev) => [fresh, ...prev]);
      setActiveThreadByWorkspace((prev) => ({ ...prev, [workspaceId]: fresh.id }));
      void durableUpsertThread(workspaceId, toPersistentThreadPayload(fresh));
      return fresh;
    },
    [workspaceId, graphRevision]
  );

  const renameThread = useCallback(
    (threadId: string, newTitle: string) => {
      const clean = newTitle.trim();
      if (!clean) return;
      setAllThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          const updated = { ...t, title: clean, updatedAt: new Date().toISOString() };
          scheduleThreadSave(updated);
          return updated;
        })
      );
    },
    [scheduleThreadSave]
  );

  const duplicateThread = useCallback(
    (threadId: string) => {
      const src = allThreads.find((t) => t.id === threadId);
      if (!src) return null;
      const now = new Date().toISOString();
      const copy: InvestigationThread = {
        ...src,
        id: makeThreadId(),
        title: `${src.title} (Copy)`,
        createdAt: now,
        updatedAt: now,
        context: { ...src.context },
        messages: src.messages.map((m) => ({ ...m })),
      };
      setAllThreads((prev) => [copy, ...prev]);
      setActiveThreadByWorkspace((prev) => ({ ...prev, [workspaceId]: copy.id }));
      void durableUpsertThread(workspaceId, toPersistentThreadPayload(copy));
      return copy;
    },
    [allThreads, workspaceId]
  );

  const deleteThread = useCallback(
    (threadId: string) => {
      setAllThreads((prev) => prev.filter((t) => t.id !== threadId));
      void durableDeleteThread(workspaceId, threadId);
    },
    [workspaceId]
  );

  const updateThreadContext = useCallback(
    (threadId: string, patch: Partial<ThreadContextState>) => {
      setAllThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          const updated = {
            ...t,
            updatedAt: new Date().toISOString(),
            context: { ...t.context, ...patch },
          };
          scheduleThreadSave(updated);
          return updated;
        })
      );
    },
    [scheduleThreadSave]
  );

  const appendMessages = useCallback(
    (
      threadId: string,
      newMessages: InvestigationMessage[],
      opts?: {
        autoTitleFromQuestion?: string;
        nextContext?: Partial<ThreadContextState>;
        revision?: string;
      }
    ) => {
      setAllThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          const isDefaultTitle =
            t.title === 'Untitled Investigation' || t.title.startsWith('Investigation ');
          const derivedTitle =
            isDefaultTitle && opts?.autoTitleFromQuestion
              ? opts.autoTitleFromQuestion.trim().slice(0, 56) +
                (opts.autoTitleFromQuestion.trim().length > 56 ? '…' : '')
              : t.title;
          const updated = {
            ...t,
            title: derivedTitle,
            updatedAt: new Date().toISOString(),
            graphRevisionAtLastRun: opts?.revision || t.graphRevisionAtLastRun,
            context: opts?.nextContext ? { ...t.context, ...opts.nextContext } : t.context,
            messages: [...t.messages, ...newMessages],
          };
          scheduleThreadSave(updated);
          return updated;
        })
      );
    },
    [scheduleThreadSave]
  );

  const updateMessage = useCallback(
    (
      threadId: string,
      messageId: string,
      patch: Partial<InvestigationMessage>,
      nextContext?: Partial<ThreadContextState>,
      revision?: string
    ) => {
      setAllThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          const updated = {
            ...t,
            updatedAt: new Date().toISOString(),
            graphRevisionAtLastRun: revision || t.graphRevisionAtLastRun,
            context: nextContext ? { ...t.context, ...nextContext } : t.context,
            messages: t.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m)),
          };
          scheduleThreadSave(updated);
          return updated;
        })
      );
    },
    [scheduleThreadSave]
  );

  const saveFinding = useCallback(
    (thread: InvestigationThread, message: InvestigationMessage, customTitle?: string): SavedFinding => {
      const ans = message.groundedAnswer;
      const res = message.structuredResult;
      const pathDetails =
        ans?.paths_detail && ans.paths_detail.length > 0
          ? ans.paths_detail
          : (res?.paths || []).map((p, idx) => ({
              path_index: idx,
              terminal_entity_id: p.terminal_entity.id,
              terminal_entity_name: p.terminal_entity.canonical_name,
              hop_count: p.hop_count,
              path_confidence: p.path_confidence,
              supporting_document_ids: p.supporting_document_ids,
              segments: p.segments.map((s) => ({
                from_entity_id: s.from_entity.id,
                from_entity_name: s.from_entity.canonical_name,
                from_entity_type: s.from_entity.type,
                claim_id: s.claim.id,
                predicate: s.claim.predicate,
                polarity: s.claim.polarity,
                temporal_scope: s.claim.temporal_scope ?? null,
                to_entity_id: s.to_entity.id,
                to_entity_name: s.to_entity.canonical_name,
                to_entity_type: s.to_entity.type,
                direction: s.direction,
                segment_confidence: s.segment_confidence,
                is_disputed: s.is_disputed,
                evidence_ids: s.evidence.map((e) => e.id),
                evidence_quotes: s.evidence.map((e) => e.quote),
                document_ids: Array.from(new Set(s.evidence.map((e) => e.document_id))),
              })),
            }));

      const supportingDocs = Array.from(
        new Set(
          ans?.supporting_document_ids ||
            res?.paths?.flatMap((p) => p.supporting_document_ids) ||
            []
        )
      );
      const opposingDocs = Array.from(
        new Set((ans?.opposing_evidence_records || res?.evidence_records || []).map((e) => e.document_id))
      ).filter((doc) => !supportingDocs.includes(doc));

      const finding: SavedFinding = {
        id: `find_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title:
          customTitle?.trim() ||
          message.question.slice(0, 64) + (message.question.length > 64 ? '…' : ''),
        threadId: thread.id,
        messageId: message.id,
        createdAt: new Date().toISOString(),
        workspaceId: thread.workspaceId,
        graphRevisionAtSave: message.graphRevisionAtRun || graphRevision,
        question: message.question,
        resolvedQuestion: message.resolvedQuestion ?? ans?.resolved_question ?? null,
        answerSummary: ans?.answer || res?.explanation || message.answerText || '',
        status: ans?.status || res?.status || 'success',
        statusCode: ans?.status_code,
        confidence: ans?.confidence ?? res?.confidence ?? 0,
        hopCount: ans?.hop_count ?? res?.hop_count ?? 0,
        hasContradictions: Boolean(
          ans?.has_contradictions || (res?.conflicting_claims && res.conflicting_claims.length > 0)
        ),
        terminalEntities:
          ans?.terminal_entities || res?.matching_entities?.map((e) => e.canonical_name) || [],
        supportingDocumentIds: supportingDocs,
        opposingDocumentIds: opposingDocs,
        excludedDocumentIds:
          message.executedPlan?.excluded_document_ids || thread.context.excludedDocumentIds || [],
        temporalConstraint:
          message.executedPlan?.temporal_constraint ?? thread.context.temporalConstraint ?? null,
        executedPlan: message.executedPlan ?? null,
        pathsDetail: pathDetails,
        evidenceIds: Array.from(
          new Set(
            (ans?.evidence_records || res?.evidence_records || []).map((e) => e.id)
          )
        ),
      };

      setSavedFindings((prev) => {
        const filtered = prev.filter((f) => f.messageId !== message.id);
        return [finding, ...filtered];
      });
      void durableUpsertRecord(
        thread.workspaceId,
        'saved_finding',
        finding.id,
        finding.title,
        finding,
        finding.graphRevisionAtSave
      );
      return finding;
    },
    [graphRevision]
  );

  const removeSavedFinding = useCallback(
    (findingId: string) => {
      setSavedFindings((prev) => prev.filter((f) => f.id !== findingId));
      void durableDeleteRecord(workspaceId, 'saved_finding', findingId);
    },
    [workspaceId]
  );

  const isRevisionStale = useCallback(
    (recordedRevision?: string | null): boolean => {
      if (!graphRevision || !recordedRevision) return false;
      return graphRevision !== recordedRevision;
    },
    [graphRevision]
  );

  const updateLayout = useCallback((patch: Partial<InvestigationLayoutConfig>) => {
    setLayoutConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  return {
    threads: workspaceThreads,
    activeThread,
    activeThreadId: activeThread?.id ?? null,
    selectThread,
    createThread,
    renameThread,
    duplicateThread,
    deleteThread,
    updateThreadContext,
    appendMessages,
    updateMessage,
    savedFindings: workspaceSavedFindings,
    saveFinding,
    removeSavedFinding,
    isRevisionStale,
    layoutConfig,
    updateLayout,
  };
}
