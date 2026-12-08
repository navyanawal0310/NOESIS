import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DiscoveryRecord,
  InvestigationCollection,
  InvestigationJournalEntry,
  JournalEntryKind,
  ResearchTask,
  ResearchTaskPriority,
  ResearchTaskStatus,
  WorkspaceId,
} from '../types';
import {
  createLocalStorageAdapter,
  durableDeleteRecord,
  durableListRecords,
  durableUpsertRecord,
  STORAGE_KEYS,
} from '../storage/workspaceStorage';

const collectionsStorage = createLocalStorageAdapter<InvestigationCollection[]>(
  STORAGE_KEYS.COLLECTIONS
);
const tasksStorage = createLocalStorageAdapter<ResearchTask[]>(STORAGE_KEYS.RESEARCH_TASKS);
const journalStorage = createLocalStorageAdapter<InvestigationJournalEntry[]>(STORAGE_KEYS.JOURNAL);

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function appendWorkspaceJournalEvent(params: {
  workspaceId: WorkspaceId;
  scopeId?: string;
  eventType: string;
  summary: string;
  detail?: string;
  kind?: JournalEntryKind;
  referencedIds?: string[];
}) {
  const existing = journalStorage.load([]);
  const entry: InvestigationJournalEntry = {
    entry_id: makeId('jrn'),
    workspace_id: params.workspaceId,
    scope_id: params.scopeId || 'workspace',
    kind: params.kind || 'system_event',
    event_type: params.eventType,
    summary: params.summary,
    detail: params.detail,
    timestamp: new Date().toISOString(),
    referenced_ids: params.referencedIds || [],
  };
  journalStorage.save([entry, ...existing].slice(0, 300));
  if (params.workspaceId) {
    void durableUpsertRecord(
      params.workspaceId,
      'journal_entry',
      entry.entry_id,
      entry.summary,
      entry
    );
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('noesis-journal-updated'));
  }
  return entry;
}

export function useCollectionsTasksJournal(workspaceId: WorkspaceId) {
  const [allCollections, setAllCollections] = useState<InvestigationCollection[]>(() =>
    collectionsStorage.load([])
  );
  const [allTasks, setAllTasks] = useState<ResearchTask[]>(() => tasksStorage.load([]));
  const [allJournal, setAllJournal] = useState<InvestigationJournalEntry[]>(() =>
    journalStorage.load([])
  );
  const [storageError, setStorageError] = useState<string | null>(null);

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    Promise.all([
      durableListRecords(workspaceId, 'collection'),
      durableListRecords(workspaceId, 'research_task'),
      durableListRecords(workspaceId, 'journal_entry'),
    ])
      .then(([colRows, taskRows, jrnRows]) => {
        if (!active) return;
        const remoteCols = colRows.map((r) => ({
          ...(r.payload as InvestigationCollection),
          workspace_id: workspaceId,
        }));
        const remoteTasks = taskRows.map((r) => ({
          ...(r.payload as ResearchTask),
          workspace_id: workspaceId,
        }));
        const remoteJrns = jrnRows.map((r) => ({
          ...(r.payload as InvestigationJournalEntry),
          workspace_id: workspaceId,
        }));
        setAllCollections((prev) => [...remoteCols, ...prev.filter((c) => c.workspace_id !== workspaceId)]);
        setAllTasks((prev) => [...remoteTasks, ...prev.filter((t) => t.workspace_id !== workspaceId)]);
        setAllJournal((prev) => [...remoteJrns, ...prev.filter((j) => j.workspace_id !== workspaceId)]);
      })
      .catch(() => {
        // Keep local fallback when offline
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

  useEffect(() => {
    const res = collectionsStorage.save(allCollections.slice(0, 60));
    if (!res.ok) setStorageError(res.error || 'Failed to save collections.');
  }, [allCollections]);

  useEffect(() => {
    const res = tasksStorage.save(allTasks.slice(0, 200));
    if (!res.ok) setStorageError(res.error || 'Failed to save research tasks.');
  }, [allTasks]);

  useEffect(() => {
    const res = journalStorage.save(allJournal.slice(0, 300));
    if (!res.ok) setStorageError(res.error || 'Failed to save journal entries.');
  }, [allJournal]);

  useEffect(() => {
    const handler = () => {
      setAllJournal(journalStorage.load([]));
    };
    window.addEventListener('noesis-journal-updated', handler);
    return () => window.removeEventListener('noesis-journal-updated', handler);
  }, []);

  const collections = useMemo(
    () =>
      allCollections
        .filter((c) => c.workspace_id === workspaceId)
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()),
    [allCollections, workspaceId]
  );

  const tasks = useMemo(
    () =>
      allTasks
        .filter((t) => t.workspace_id === workspaceId)
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()),
    [allTasks, workspaceId]
  );

  const journalEntries = useMemo(
    () =>
      allJournal
        .filter((j) => j.workspace_id === workspaceId)
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    [allJournal, workspaceId]
  );

  // Collection actions
  const createCollection = useCallback(
    (params: { title: string; description?: string; tags?: string[] }): InvestigationCollection => {
      const now = new Date().toISOString();
      const col: InvestigationCollection = {
        collection_id: makeId('col'),
        workspace_id: workspaceId,
        title: params.title.trim() || 'Untitled Collection',
        description: params.description?.trim() || '',
        saved_item_ids: [],
        tags: params.tags || [],
        associated_hypothesis_ids: [],
        associated_board_ids: [],
        created_at: now,
        updated_at: now,
      };
      setAllCollections((prev) => [col, ...prev]);
      void durableUpsertRecord(workspaceId, 'collection', col.collection_id, col.title, col);
      return col;
    },
    [workspaceId]
  );

  const updateCollection = useCallback(
    (collectionId: string, patch: Partial<InvestigationCollection>) => {
      setAllCollections((prev) =>
        prev.map((c) => {
          if (c.collection_id !== collectionId) return c;
          const updated = { ...c, ...patch, updated_at: new Date().toISOString() };
          void durableUpsertRecord(workspaceId, 'collection', collectionId, updated.title, updated);
          return updated;
        })
      );
    },
    [workspaceId]
  );

  const deleteCollection = useCallback(
    (collectionId: string) => {
      setAllCollections((prev) => prev.filter((c) => c.collection_id !== collectionId));
      void durableDeleteRecord(workspaceId, 'collection', collectionId);
    },
    [workspaceId]
  );

  const toggleItemInCollection = useCallback(
    (collectionId: string, itemId: string) => {
      setAllCollections((prev) =>
        prev.map((c) => {
          if (c.collection_id !== collectionId) return c;
          const exists = c.saved_item_ids.includes(itemId);
          const updated = {
            ...c,
            saved_item_ids: exists
              ? c.saved_item_ids.filter((id) => id !== itemId)
              : [...c.saved_item_ids, itemId],
            updated_at: new Date().toISOString(),
          };
          void durableUpsertRecord(workspaceId, 'collection', collectionId, updated.title, updated);
          return updated;
        })
      );
    },
    [workspaceId]
  );

  // Research Task actions
  const createTask = useCallback(
    (params: {
      title: string;
      description?: string;
      priority?: ResearchTaskPriority;
      status?: ResearchTaskStatus;
      associated_investigation_id?: string | null;
      associated_hypothesis_id?: string | null;
      associated_board_id?: string | null;
      associated_discovery_id?: string | null;
      associated_entity_ids?: string[];
      associated_document_ids?: string[];
      due_date?: string | null;
    }): ResearchTask => {
      const now = new Date().toISOString();
      const task: ResearchTask = {
        task_id: makeId('task'),
        workspace_id: workspaceId,
        title: params.title.trim() || 'Untitled Research Task',
        description: params.description?.trim() || '',
        status: params.status || 'Open',
        priority: params.priority || 'Medium',
        associated_investigation_id: params.associated_investigation_id ?? null,
        associated_hypothesis_id: params.associated_hypothesis_id ?? null,
        associated_board_id: params.associated_board_id ?? null,
        associated_discovery_id: params.associated_discovery_id ?? null,
        associated_entity_ids: params.associated_entity_ids || [],
        associated_document_ids: params.associated_document_ids || [],
        due_date: params.due_date ?? null,
        created_at: now,
        updated_at: now,
      };
      setAllTasks((prev) => [task, ...prev]);
      void durableUpsertRecord(workspaceId, 'research_task', task.task_id, task.title, task);
      appendWorkspaceJournalEvent({
        workspaceId,
        scopeId: params.associated_board_id || 'workspace',
        eventType: 'task_created',
        summary: `Research task created: ${task.title}`,
        referencedIds: [task.task_id],
      });
      return task;
    },
    [workspaceId]
  );

  const createTaskFromDiscoveryGap = useCallback(
    (discovery: DiscoveryRecord): ResearchTask => {
      const taskTitle =
        discovery.discovery_type === 'knowledge_gap'
          ? `Investigate gap: ${discovery.title}`
          : `Follow up discovery: ${discovery.title}`;
      return createTask({
        title: taskTitle,
        description: `${discovery.description} (Origin discovery: ${discovery.discovery_id}. Gaps indicate missing indexed links, not confirmed absence in reality.)`,
        priority: discovery.discovery_type === 'conflict' ? 'High' : 'Medium',
        associated_discovery_id: discovery.discovery_id,
        associated_entity_ids: discovery.entity_ids,
        associated_document_ids: discovery.source_document_ids,
      });
    },
    [createTask]
  );

  const updateTask = useCallback(
    (taskId: string, patch: Partial<ResearchTask>) => {
      setAllTasks((prev) =>
        prev.map((t) => {
          if (t.task_id !== taskId) return t;
          const updated = { ...t, ...patch, updated_at: new Date().toISOString() };
          void durableUpsertRecord(workspaceId, 'research_task', taskId, updated.title, updated);
          return updated;
        })
      );
    },
    [workspaceId]
  );

  const deleteTask = useCallback(
    (taskId: string) => {
      setAllTasks((prev) => prev.filter((t) => t.task_id !== taskId));
      void durableDeleteRecord(workspaceId, 'research_task', taskId);
    },
    [workspaceId]
  );

  // Journal actions
  const addManualJournalNote = useCallback(
    (params: { scopeId?: string; summary: string; detail?: string }) => {
      const entry: InvestigationJournalEntry = {
        entry_id: makeId('jrn'),
        workspace_id: workspaceId,
        scope_id: params.scopeId || 'workspace',
        kind: 'analyst_note',
        event_type: 'manual_note',
        summary: params.summary.trim() || 'Analyst observation',
        detail: params.detail?.trim() || '',
        timestamp: new Date().toISOString(),
        referenced_ids: [],
      };
      setAllJournal((prev) => [entry, ...prev]);
      void durableUpsertRecord(workspaceId, 'journal_entry', entry.entry_id, entry.summary, entry);
      return entry;
    },
    [workspaceId]
  );

  const recordJournalEvent = useCallback(
    (params: {
      scopeId?: string;
      eventType: string;
      summary: string;
      detail?: string;
      referencedIds?: string[];
    }) => {
      return appendWorkspaceJournalEvent({
        workspaceId,
        ...params,
      });
    },
    [workspaceId]
  );

  return {
    collections,
    tasks,
    journalEntries,
    storageError,
    createCollection,
    updateCollection,
    deleteCollection,
    toggleItemInCollection,
    createTask,
    createTaskFromDiscoveryGap,
    updateTask,
    deleteTask,
    addManualJournalNote,
    recordJournalEvent,
  };
}
