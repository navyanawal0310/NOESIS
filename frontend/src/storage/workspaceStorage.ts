/**
 * Unified versioned storage abstraction for NOESIS analyst workspace modules.
 * Designed so P-07 durable backend storage can swap the adapter cleanly without
 * rewriting hooks or component persistence logic.
 */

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
