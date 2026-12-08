/**
 * Unified versioned storage abstraction for NOESIS analyst workspace modules.
 * Designed so P-07 durable backend storage can swap the adapter cleanly without
 * rewriting hooks or component persistence logic.
 */

import { api, ApiHttpError } from '../services/api';
import type {
  AnalystRecordEnvelope,
  PersistentThreadPayload,
  SaveStatusMode,
  SaveStatusState,
} from '../types';

export const STORAGE_SCHEMA_VERSION = 1;

export const STORAGE_KEYS = {
  CANVAS_BOARDS: 'noesis_canvas_boards_v1',
  HYPOTHESES: 'noesis_hypotheses_v1',
  EVIDENCE_BOARD: 'noesis_evidence_board_v1',
  COLLECTIONS: 'noesis_collections_v1',
  RESEARCH_TASKS: 'noesis_research_tasks_v1',
  JOURNAL: 'noesis_journal_v1',
  SAVED_LIBRARY_META: 'noesis_saved_library_meta_v1',
} as const;

const LEGACY_MIGRATION_KEYS = {
  threads: 'noesis_inv_threads_v1',
  saved_findings: 'noesis_saved_findings_v1',
  saved_discoveries: 'noesis_saved_discoveries_v1',
  bookmarks: 'noesis_atlas_bookmarks_v1',
  canvas_boards: 'noesis_canvas_boards_v1',
  hypotheses: 'noesis_hypotheses_v1',
  evidence_assignments: 'noesis_evidence_board_v1',
  collections: 'noesis_collections_v1',
  tasks: 'noesis_research_tasks_v1',
  experiments: 'noesis_stress_experiments_v1',
  conflict_reviews: 'noesis_conflict_annotations_v1',
  journal_entries: 'noesis_journal_v1',
} as const;

let saveState: SaveStatusState = {
  status: 'saved',
  lastSavedAt: null,
  pendingWrites: 0,
  errorMessage: null,
};

const saveListeners = new Set<(state: SaveStatusState) => void>();
const recordVersionMap = new Map<string, number>();

function emitSaveState() {
  saveListeners.forEach((fn) => {
    try {
      fn({ ...saveState });
    } catch {
      // ignore subscriber errors
    }
  });
}

export function getSaveStatus(): SaveStatusState {
  return { ...saveState };
}

export function subscribeSaveStatus(listener: (state: SaveStatusState) => void): () => void {
  saveListeners.add(listener);
  listener({ ...saveState });
  return () => {
    saveListeners.delete(listener);
  };
}

export function markUnsaved(): void {
  if (saveState.status === 'failed' || saveState.status === 'retry_required') return;
  saveState = { ...saveState, status: 'unsaved' };
  emitSaveState();
}

export function beginDurableWrite(): void {
  saveState = {
    ...saveState,
    status: 'saving',
    pendingWrites: saveState.pendingWrites + 1,
    errorMessage: null,
  };
  emitSaveState();
}

export function finishDurableWrite(): void {
  const remaining = Math.max(0, saveState.pendingWrites - 1);
  saveState = {
    status: remaining > 0 ? 'saving' : 'saved',
    lastSavedAt: new Date().toISOString(),
    pendingWrites: remaining,
    errorMessage: null,
  };
  emitSaveState();
}

export function failDurableWrite(message: string, mode: SaveStatusMode = 'failed'): void {
  const remaining = Math.max(0, saveState.pendingWrites - 1);
  saveState = {
    status: mode,
    lastSavedAt: saveState.lastSavedAt,
    pendingWrites: remaining,
    errorMessage: message,
  };
  emitSaveState();
}

export function setTrackedRecordVersion(
  workspaceId: string,
  recordType: string,
  recordId: string,
  version: number
): void {
  recordVersionMap.set(`${workspaceId}::${recordType}::${recordId}`, version);
}

export function getTrackedRecordVersion(
  workspaceId: string,
  recordType: string,
  recordId: string
): number | undefined {
  return recordVersionMap.get(`${workspaceId}::${recordType}::${recordId}`);
}

export async function durableListRecords(
  workspaceId: string,
  recordType: string
): Promise<AnalystRecordEnvelope[]> {
  const rows = await api.listRecords(workspaceId, recordType);
  rows.forEach((r) => setTrackedRecordVersion(workspaceId, r.record_type, r.record_id, r.version));
  return rows;
}

export async function durableUpsertRecord(
  workspaceId: string,
  recordType: string,
  recordId: string,
  title: string,
  payload: Record<string, any>,
  graphRevision: string = ''
): Promise<AnalystRecordEnvelope | null> {
  if (!workspaceId) return null;
  beginDurableWrite();
  try {
    const saved = await api.upsertRecord(workspaceId, recordType, {
      record_id: recordId,
      title,
      payload,
      graph_revision: graphRevision,
      expected_version: getTrackedRecordVersion(workspaceId, recordType, recordId) ?? null,
    });
    setTrackedRecordVersion(workspaceId, recordType, recordId, saved.version);
    finishDurableWrite();
    return saved;
  } catch (err: any) {
    if (err instanceof ApiHttpError && err.status === 409) {
      failDurableWrite(
        'Concurrent save conflict detected on workspace record. Refresh or retry save.',
        'retry_required'
      );
    } else {
      failDurableWrite(err?.message || 'Unable to save record to durable database.', 'failed');
    }
    return null;
  }
}

export async function durableDeleteRecord(
  workspaceId: string,
  recordType: string,
  recordId: string
): Promise<boolean> {
  if (!workspaceId) return false;
  beginDurableWrite();
  try {
    await api.deleteRecord(workspaceId, recordType, recordId);
    recordVersionMap.delete(`${workspaceId}::${recordType}::${recordId}`);
    finishDurableWrite();
    return true;
  } catch (err: any) {
    failDurableWrite(err?.message || 'Unable to delete record from durable database.', 'failed');
    return false;
  }
}

export async function durableUpsertThread(
  workspaceId: string,
  payload: PersistentThreadPayload
): Promise<PersistentThreadPayload | null> {
  if (!workspaceId) return null;
  beginDurableWrite();
  try {
    const saved = await api.upsertThread(workspaceId, {
      ...payload,
      expected_version:
        getTrackedRecordVersion(workspaceId, '__thread__', payload.thread_id) ?? null,
    });
    setTrackedRecordVersion(workspaceId, '__thread__', payload.thread_id, saved.version);
    finishDurableWrite();
    return saved;
  } catch (err: any) {
    if (err instanceof ApiHttpError && err.status === 409) {
      failDurableWrite(
        'Concurrent edit conflict on conversation thread. Reload or retry.',
        'retry_required'
      );
    } else {
      failDurableWrite(err?.message || 'Unable to save investigation thread.', 'failed');
    }
    return null;
  }
}

export async function durableDeleteThread(
  workspaceId: string,
  threadId: string
): Promise<boolean> {
  if (!workspaceId) return false;
  beginDurableWrite();
  try {
    await api.deleteThread(workspaceId, threadId);
    recordVersionMap.delete(`${workspaceId}::__thread__::${threadId}`);
    finishDurableWrite();
    return true;
  } catch (err: any) {
    failDurableWrite(err?.message || 'Unable to delete investigation thread.', 'failed');
    return false;
  }
}

function readLegacyArray(rawText: string | null): any[] {
  if (!rawText) return [];
  try {
    const parsed = JSON.parse(rawText);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.data)) return parsed.data;
    if (parsed && typeof parsed === 'object') {
      const flattened: any[] = [];
      Object.entries(parsed).forEach(([wsKey, wsVal]) => {
        if (wsVal && typeof wsVal === 'object' && !Array.isArray(wsVal)) {
          Object.entries(wsVal as Record<string, any>).forEach(([recKey, recVal]) => {
            if (recVal && typeof recVal === 'object') {
              flattened.push({ ...recVal, _sourceWorkspaceId: wsKey, id: recVal.conflictId || recKey });
            }
          });
        }
      });
      return flattened;
    }
  } catch {
    // Ignore malformed legacy localStorage
  }
  return [];
}

export function collectBrowserMigrationPayload(
  workspaceFilter?: string,
  dryRun: boolean = true
): { payload: Record<string, any>; totalItems: number; byCategory: Record<string, number> } {
  if (typeof window === 'undefined') {
    return { payload: { dry_run: dryRun }, totalItems: 0, byCategory: {} };
  }
  const byCategory: Record<string, number> = {};
  const payload: Record<string, any> = { dry_run: dryRun };
  let totalItems = 0;

  (Object.entries(LEGACY_MIGRATION_KEYS) as Array<[string, string]>).forEach(([field, key]) => {
    const raw = readLegacyArray(window.localStorage.getItem(key));
    const filtered = workspaceFilter
      ? raw.filter((item) => {
          const itemWs = item?.workspaceId || item?.workspace_id || item?._sourceWorkspaceId;
          return !itemWs || itemWs === workspaceFilter;
        })
      : raw;
    payload[field] = filtered;
    byCategory[field] = filtered.length;
    totalItems += filtered.length;
  });

  return { payload, totalItems, byCategory };
}

export function clearMigratedBrowserLocalStorage(): void {
  if (typeof window === 'undefined') return;
  Object.values(LEGACY_MIGRATION_KEYS).forEach((key) => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
  });
}

export interface VersionedEnvelope<T> {
  schema_version: number;
  updated_at: string;
  data: T;
}

export interface StoragePersistenceResult {
  ok: boolean;
  error?: string;
}

export interface WorkspaceStorageAdapter<T> {
  load: (fallback: T) => T;
  save: (data: T) => StoragePersistenceResult;
}

export function createLocalStorageAdapter<T>(
  storageKey: string,
  migrate?: (raw: unknown, foundVersion: number) => T
): WorkspaceStorageAdapter<T> {
  return {
    load(fallback: T): T {
      if (typeof window === 'undefined') return fallback;
      try {
        const rawText = window.localStorage.getItem(storageKey);
        if (!rawText) return fallback;
        const parsed = JSON.parse(rawText);
        if (
          parsed &&
          typeof parsed === 'object' &&
          'schema_version' in parsed &&
          'data' in parsed
        ) {
          const env = parsed as VersionedEnvelope<T>;
          if (env.schema_version === STORAGE_SCHEMA_VERSION) {
            return env.data;
          }
          if (migrate) {
            return migrate(env.data, env.schema_version);
          }
          return env.data;
        }
        // Unwrapped legacy shape migration fallback
        if (migrate) {
          return migrate(parsed, 0);
        }
        return parsed as T;
      } catch {
        return fallback;
      }
    },

    save(data: T): StoragePersistenceResult {
      if (typeof window === 'undefined') {
        return { ok: true };
      }
      try {
        const envelope: VersionedEnvelope<T> = {
          schema_version: STORAGE_SCHEMA_VERSION,
          updated_at: new Date().toISOString(),
          data,
        };
        window.localStorage.setItem(storageKey, JSON.stringify(envelope));
        return { ok: true };
      } catch (err: any) {
        const message =
          err?.name === 'QuotaExceededError'
            ? 'Browser local storage limit reached. Export boards or clear old items before continuing so work is not lost.'
            : err?.message || 'Unable to persist workspace data to local storage.';
        return { ok: false, error: message };
      }
    },
  };
}
