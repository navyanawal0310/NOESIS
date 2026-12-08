import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Camera,
  Check,
  Copy,
  Database,
  Download,
  FolderPlus,
  HardDrive,
  HelpCircle,
  History,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { ROADMAP_FEATURES } from '../config/featureFlags';
import { api } from '../services/api';
import {
  clearMigratedBrowserLocalStorage,
  collectBrowserMigrationPayload,
} from '../storage/workspaceStorage';
import type {
  BrowserMigrationResponse,
  SnapshotMetadata,
  StorageStatusResponse,
  WorkspaceType,
} from '../types';

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsView: React.FC = () => {
  const {
    preferences,
    updatePreferences,
    backendOnline,
    health,
    llmStatus,
    refreshAll,
    isRefreshing,
    workspaces,
    activeWorkspace,
    activeWorkspaceId,
    selectWorkspace,
    createNewWorkspace,
    renameWorkspace,
    duplicateWorkspaceById,
    archiveWorkspaceById,
    restoreWorkspaceById,
    deleteWorkspaceById,
    resetDemoWorkspace,
    duplicateDemoWorkspace,
    loadSyntheticDemoWorkspace,
    isSwitchingWorkspace,
    history,
    clearHistory,
    clearNotifications,
    setOnboardingOpen,
    pushNotification,
  } = useNoesis();

  const llmOnline = Boolean(backendOnline && llmStatus?.available);

  // Create workspace form
  const [newWsName, setNewWsName] = useState('');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [newWsType, setNewWsType] = useState<WorkspaceType>('personal_investigation');
  const [showArchived, setShowArchived] = useState(false);

  // Storage status & snapshots
  const [storageStatus, setStorageStatus] = useState<StorageStatusResponse | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotMetadata[]>([]);
  const [snapDesc, setSnapDesc] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Browser migration wizard
  const [migrationPreview, setMigrationPreview] = useState<BrowserMigrationResponse | null>(null);
  const [localCandidateSummary, setLocalCandidateSummary] = useState<{
    totalItems: number;
    byCategory: Record<string, number>;
  }>(() => {
    const c = collectBrowserMigrationPayload(undefined, true);
    return { totalItems: c.totalItems, byCategory: c.byCategory };
  });

  const loadDiagnosticsAndSnapshots = useCallback(async () => {
    if (!backendOnline) return;
    try {
      const [st, snaps] = await Promise.all([
        api.getStorageStatus(),
        activeWorkspaceId ? api.listSnapshots(activeWorkspaceId) : Promise.resolve([]),
      ]);
      setStorageStatus(st);
      setSnapshots(snaps);
    } catch {
      // Ignore transient errors
    }
  }, [backendOnline, activeWorkspaceId]);

  useEffect(() => {
    void loadDiagnosticsAndSnapshots();
  }, [loadDiagnosticsAndSnapshots, workspaces.length]);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    await createNewWorkspace({
      name: newWsName.trim(),
      description: newWsDesc.trim(),
      workspace_type: newWsType,
    });
    setNewWsName('');
    setNewWsDesc('');
    await loadDiagnosticsAndSnapshots();
  };

  const handlePreviewMigration = async () => {
    if (!activeWorkspaceId) return;
    setBusyAction('migrate_preview');
    setActionMsg(null);
    try {
      const { payload } = collectBrowserMigrationPayload(activeWorkspaceId, true);
      const res = await api.migrateBrowserData(activeWorkspaceId, payload);
      setMigrationPreview(res);
      setActionMsg(
        `Preview complete: ${res.migrated_count} ready to migrate, ${res.duplicate_count} already stored, ${res.unresolved_reference_count} reference warnings.`
      );
    } catch (err: any) {
      setActionMsg(err?.message || 'Migration preview failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunMigration = async () => {
    if (!activeWorkspaceId) return;
    setBusyAction('migrate_run');
    setActionMsg(null);
    try {
      const { payload } = collectBrowserMigrationPayload(activeWorkspaceId, false);
      const res = await api.migrateBrowserData(activeWorkspaceId, payload);
      setMigrationPreview(res);
      setActionMsg(
        `Migrated ${res.migrated_count} browser record(s) safely into "${activeWorkspace?.name || activeWorkspaceId}". Local copies preserved until you choose to clear them.`
      );
      await refreshAll();
      await loadDiagnosticsAndSnapshots();
    } catch (err: any) {
      setActionMsg(err?.message || 'Browser migration failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadLocalBackupJson = () => {
    const { payload } = collectBrowserMigrationPayload(undefined, true);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `noesis-browser-local-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateSnapshot = async () => {
    if (!activeWorkspaceId) return;
    setBusyAction('create_snap');
    try {
      await api.createSnapshot(activeWorkspaceId, snapDesc.trim());
      setSnapDesc('');
      await loadDiagnosticsAndSnapshots();
      pushNotification({
        title: 'Snapshot created',
        message: 'Saved immutable workspace checkpoint to local SQLite.',
        tone: 'success',
      });
    } catch (err: any) {
      setActionMsg(err?.message || 'Snapshot creation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadBackupZip = async () => {
    setBusyAction('backup_zip');
    try {
      const blob = await api.createStorageBackup(true);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `noesis_backup_${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      await loadDiagnosticsAndSnapshots();
    } catch (err: any) {
      setActionMsg(err?.message || 'Database backup failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const visibleWorkspaces = workspaces.filter((w) => showArchived || !w.archived_at);

  return (
    <div className="min-h-full bg-[#141413] text-[#F0EEE6]">
      <div className="max-w-4xl mx-auto px-5 lg:px-8 py-8 space-y-6">
        {/* Durable Multi-Workspace Manager */}
        <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#D97757]" />
              <h2 className="text-[15px] font-semibold text-[#F0EEE6]">
                Durable Workspaces ({workspaces.filter((w) => !w.archived_at).length})
              </h2>
            </div>
            <label className="flex items-center gap-1.5 text-[12px] text-[#B0AEA6] cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="accent-[#D97757]"
              />
              Show archived
            </label>
          </div>

          {actionMsg && (
            <div className="p-3 rounded-lg bg-[#242422] border border-[#D97757]/40 text-[12px] text-[#F0EEE6]">
              {actionMsg}
            </div>
          )}

          {/* Create Clean Workspace */}
          <form
            onSubmit={handleCreateWorkspace}
            className="p-3.5 rounded-lg border border-[#343430] bg-[#141413] space-y-3"
          >
            <div className="text-[12.5px] font-medium text-[#F0EEE6] flex items-center gap-1.5">
              <FolderPlus className="w-3.5 h-3.5 text-[#D97757]" />
              Create New Isolated Workspace
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="text"
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="Workspace name (e.g. Semiconductor Supply Chain)"
                className="px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[12.5px] text-[#F0EEE6]"
              />
              <select
                value={newWsType}
                onChange={(e) => setNewWsType(e.target.value as WorkspaceType)}
                className="px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[12.5px] text-[#F0EEE6]"
              >
                <option value="personal_investigation">Personal Investigation</option>
                <option value="technology_analysis">Technology Analysis</option>
                <option value="corporate_intelligence">Corporate Intelligence</option>
                <option value="scientific_research">Scientific Research</option>
                <option value="document_analysis">Document Analysis</option>
              </select>
              <button
                type="submit"
                disabled={!newWsName.trim() || !backendOnline || isSwitchingWorkspace}
                className="px-3 py-1.5 rounded bg-[#D97757] hover:bg-[#e18464] text-[#141413] font-medium text-[12.5px] disabled:opacity-45"
              >
                Create Empty Workspace
              </button>
            </div>
            <input
              type="text"
              value={newWsDesc}
              onChange={(e) => setNewWsDesc(e.target.value)}
              placeholder="Optional description or investigation scope..."
              className="w-full px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[12px] text-[#B0AEA6]"
            />
          </form>

          {/* Workspaces List */}
          <div className="space-y-2">
            {visibleWorkspaces.map((ws) => {
              const isActive = ws.workspace_id === activeWorkspaceId;
              return (
                <div
                  key={ws.workspace_id}
                  className={`p-3.5 rounded-lg border flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                    isActive
                      ? 'border-[#D97757]/60 bg-[#242422]'
                      : 'border-[#343430] bg-[#141413]'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-medium text-[#F0EEE6] truncate">
                        {ws.name}
                      </span>
                      {ws.is_demo && (
                        <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[#D97757]/15 text-[#E08A6C] border border-[#D97757]/30 flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> Demo
                        </span>
                      )}
                      {ws.archived_at && (
                        <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[#343430] text-[#B0AEA6]">
                          Archived
                        </span>
                      )}
                      {isActive && (
                        <span className="text-[11px] text-[#5E9E7C] flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] text-[#7E7C75]">
                      {ws.workspace_type.replace(/_/g, ' ')} · {ws.document_count} docs ·{' '}
                      {ws.entity_count} entities · {ws.claim_count} claims · {ws.thread_count} threads ·{' '}
                      {ws.analyst_record_count} analyst records
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0">
                    {!isActive && !ws.archived_at && (
                      <button
                        type="button"
                        disabled={!backendOnline || isSwitchingWorkspace}
                        onClick={() => void selectWorkspace(ws.workspace_id)}
                        className="px-2.5 py-1 rounded bg-[#D97757] text-[#141413] font-medium text-[11.5px]"
                      >
                        Open
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const next = window.prompt('Rename workspace:', ws.name);
                        if (next && next.trim()) {
                          void renameWorkspace(ws.workspace_id, { name: next.trim() });
                        }
                      }}
                      className="px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] hover:border-[#D97757] text-[11.5px] text-[#B0AEA6] hover:text-[#F0EEE6]"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void duplicateWorkspaceById(ws.workspace_id, `${ws.name} (Copy)`)
                      }
                      className="px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] hover:border-[#D97757] text-[11.5px] text-[#B0AEA6] hover:text-[#F0EEE6] flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" /> Duplicate
                    </button>
                    {!ws.archived_at ? (
                      <button
                        type="button"
                        onClick={() => void archiveWorkspaceById(ws.workspace_id)}
                        className="px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] hover:border-[#D99B43] text-[11.5px] text-[#B0AEA6] flex items-center gap-1"
                      >
                        <Archive className="w-3 h-3" /> Archive
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void restoreWorkspaceById(ws.workspace_id)}
                        className="px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] hover:border-[#5E9E7C] text-[11.5px] text-[#5E9E7C] flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" /> Restore
                      </button>
                    )}
                    {!ws.is_demo && workspaces.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Delete workspace "${ws.name}" and all its documents/records? This cannot be undone.`
                            )
                          ) {
                            void deleteWorkspaceById(ws.workspace_id);
                          }
                        }}
                        className="px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] hover:border-[#D96B57] text-[11.5px] text-[#E58A78]"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Explicit Synthetic Demo Controls */}
          <div className="p-3.5 rounded-lg border border-[#343430] bg-[#141413] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-medium text-[#F0EEE6] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#D97757]" />
                Isolated Synthetic Demo Corpus
              </div>
              <div className="text-[11.5px] text-[#7E7C75]">
                Demo fixtures stay strictly isolated in <code>demo-synthetic</code> and never mix into personal workspaces.
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!backendOnline || isSwitchingWorkspace}
                onClick={() => void loadSyntheticDemoWorkspace()}
                className="px-2.5 py-1.5 rounded bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6]"
              >
                Open Demo
              </button>
              <button
                type="button"
                disabled={!backendOnline || isSwitchingWorkspace}
                onClick={() => void resetDemoWorkspace()}
                className="px-2.5 py-1.5 rounded bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6]"
              >
                Reset Demo
              </button>
              <button
                type="button"
                disabled={!backendOnline || isSwitchingWorkspace}
                onClick={() => void duplicateDemoWorkspace('Demo Sandbox Copy')}
                className="px-2.5 py-1.5 rounded bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6]"
              >
                Copy Demo to New Workspace
              </button>
            </div>
          </div>
        </section>

        {/* Browser LocalStorage Migration Wizard */}
        <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F0EEE6] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#5E9E7C]" />
                Browser LocalStorage Migration
              </h2>
              <p className="text-[12px] text-[#7E7C75]">
                Safely import legacy browser-local threads, canvas boards, hypotheses, findings, and bookmarks into durable SQLite storage without overwriting existing records.
              </p>
            </div>
            <span className="text-[11.5px] px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[#B0AEA6]">
              {localCandidateSummary.totalItems} browser items detected
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!backendOnline || busyAction !== null}
              onClick={() => void handlePreviewMigration()}
              className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6]"
            >
              Preview Migration (Dry Run)
            </button>
            <button
              type="button"
              disabled={!backendOnline || busyAction !== null}
              onClick={() => void handleRunMigration()}
              className="px-3 py-1.5 rounded-md bg-[#D97757] text-[#141413] font-medium text-[12px]"
            >
              Migrate into &ldquo;{activeWorkspace?.name || activeWorkspaceId}&rdquo;
            </button>
            <button
              type="button"
              onClick={handleDownloadLocalBackupJson}
              className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#494842] text-[12px] text-[#B0AEA6] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export Browser JSON Backup
            </button>
            {migrationPreview && !migrationPreview.dry_run && (
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      'Verified durable migration is stored in SQLite. Clear legacy browser localStorage keys now?'
                    )
                  ) {
                    clearMigratedBrowserLocalStorage();
                    const c = collectBrowserMigrationPayload(undefined, true);
                    setLocalCandidateSummary({ totalItems: c.totalItems, byCategory: c.byCategory });
                    setActionMsg('Cleared migrated legacy browser localStorage keys.');
                  }
                }}
                className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#D96B57]/50 text-[12px] text-[#E58A78]"
              >
                Clear Verified Browser Data
              </button>
            )}
          </div>
        </section>

        {/* Workspace Snapshots & .noesis Portability */}
        <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-[#F0EEE6] flex items-center gap-2">
              <Package className="w-4 h-4 text-[#D97757]" />
              Snapshots &amp; Portable .noesis Packages
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={api.getWorkspaceExportUrl(activeWorkspaceId)}
                className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export .noesis
              </a>
              <label className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Import .noesis
                <input
                  type="file"
                  accept=".noesis,.zip"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const imported = await api.importWorkspacePackage(f);
                      await selectWorkspace(imported.workspace_id);
                      setActionMsg(`Imported package into new workspace "${imported.name}".`);
                    } catch (err: any) {
                      setActionMsg(err?.message || 'Package import failed.');
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={snapDesc}
              onChange={(e) => setSnapDesc(e.target.value)}
              placeholder="Snapshot milestone label (e.g. Before ablation review)"
              className="flex-1 px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6]"
            />
            <button
              type="button"
              disabled={!backendOnline || busyAction !== null}
              onClick={() => void handleCreateSnapshot()}
              className="px-3 py-1.5 rounded bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
            >
              <Camera className="w-3.5 h-3.5 text-[#D97757]" /> Create Snapshot
            </button>
          </div>

          {snapshots.length > 0 && (
            <div className="space-y-1.5">
              {snapshots.map((snap) => (
                <div
                  key={snap.snapshot_id}
                  className="p-2.5 rounded bg-[#141413] border border-[#343430] flex flex-wrap items-center justify-between gap-2 text-[12px]"
                >
                  <div>
                    <div className="text-[#F0EEE6] font-medium">{snap.description}</div>
                    <div className="text-[11px] text-[#7E7C75]">
                      {new Date(snap.created_at).toLocaleString()} · {snap.counts.documents ?? 0} docs ·{' '}
                      {snap.counts.claims ?? 0} claims · {snap.counts.records ?? 0} records
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const restored = await api.restoreSnapshot(
                          activeWorkspaceId,
                          snap.snapshot_id
                        );
                        await selectWorkspace(restored.workspace_id);
                        setActionMsg(`Restored snapshot into new isolated workspace "${restored.name}".`);
                      }}
                      className="px-2 py-1 rounded bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[11px] text-[#F0EEE6]"
                    >
                      Restore as New Workspace
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteSnapshot(activeWorkspaceId, snap.snapshot_id);
                        await loadDiagnosticsAndSnapshots();
                      }}
                      className="px-2 py-1 rounded bg-[#242422] border border-[#343430] hover:border-[#D96B57] text-[11px] text-[#E58A78]"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Durable SQLite Storage Diagnostics & Backups */}
        <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-[#F0EEE6] flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[#D97757]" />
              Database Telemetry, Backups &amp; Recovery
            </h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!backendOnline || busyAction !== null}
                onClick={() => void handleDownloadBackupZip()}
                className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Backup Database (.zip)
              </button>
              <label className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Restore Backup Archive
                <input
                  type="file"
                  accept=".zip"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const res = await api.restoreStorageBackup(f, 'isolated');
                      await refreshAll();
                      await loadDiagnosticsAndSnapshots();
                      setActionMsg(
                        `Verified & restored ${res.restored_workspaces.length} isolated recovery workspace(s).`
                      );
                    } catch (err: any) {
                      setActionMsg(err?.message || 'Backup archive validation failed.');
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          {storageStatus && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[12px]">
              <div className="p-2.5 rounded bg-[#141413] border border-[#343430]">
                <div className="text-[#7E7C75] text-[11px]">Schema Version</div>
                <div className="text-[#F0EEE6] font-medium">v{storageStatus.schema_version}</div>
              </div>
              <div className="p-2.5 rounded bg-[#141413] border border-[#343430]">
                <div className="text-[#7E7C75] text-[11px]">DB / WAL Size</div>
                <div className="text-[#F0EEE6] font-medium">
                  {formatBytes(storageStatus.db_size_bytes)} / {formatBytes(storageStatus.wal_size_bytes)}
                </div>
              </div>
              <div className="p-2.5 rounded bg-[#141413] border border-[#343430]">
                <div className="text-[#7E7C75] text-[11px]">Stored Records</div>
                <div className="text-[#F0EEE6] font-medium">
                  {storageStatus.total_analyst_records} records · {storageStatus.total_threads} threads
                </div>
              </div>
              <div className="p-2.5 rounded bg-[#141413] border border-[#343430]">
                <div className="text-[#7E7C75] text-[11px]">Last Verified Backup</div>
                <div className="text-[#F0EEE6] font-medium truncate">
                  {storageStatus.last_backup_at
                    ? new Date(storageStatus.last_backup_at).toLocaleDateString()
                    : 'None yet'}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Service Diagnostics & Connection Controls */}
        <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#F0EEE6]">Service Connections</h2>
            <button
              type="button"
              onClick={() => {
                void refreshAll();
              }}
              disabled={isRefreshing}
              className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#D97757]' : ''}`} />
              Test Connections
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
            <div className="p-3 rounded-lg bg-[#242422] border border-[#343430] flex justify-between">
              <span className="text-[#B0AEA6]">Backend API</span>
              <span className={backendOnline ? 'text-[#5E9E7C]' : 'text-[#E58A78]'}>
                {backendOnline ? 'Online' : 'Offline'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-[#242422] border border-[#343430] flex justify-between">
              <span className="text-[#B0AEA6]">Local AI (Ollama)</span>
              <span className={llmOnline ? 'text-[#5E9E7C]' : 'text-[#E3B065]'}>
                {llmOnline ? `Online (${llmStatus?.configured_model})` : 'Offline'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-[#242422] border border-[#343430] flex justify-between">
              <span className="text-[#B0AEA6]">Storage Engine</span>
              <span className="text-[#F0EEE6]">
                {!backendOnline
                  ? 'Unavailable'
                  : health?.storage_mode === 'sqlite'
                  ? 'SQLite (Durable WAL)'
                  : health?.storage_mode === 'neo4j'
                  ? 'Neo4j'
                  : 'In-memory'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-[#242422] border border-[#343430] flex justify-between">
              <span className="text-[#B0AEA6]">Configured Model</span>
              <span className="text-[#F0EEE6]">{llmStatus?.configured_model || 'qwen3:4b'}</span>
            </div>
          </div>
        </section>

        {/* Interface Preferences & Feature Flags */}
        <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#D97757]" />
            <h2 className="text-[15px] font-semibold text-[#F0EEE6]">Interface Preferences</h2>
          </div>

          <div className="space-y-3 text-[13px]">
            <label className="flex items-center justify-between p-3 rounded-lg bg-[#242422] border border-[#343430] cursor-pointer">
              <div>
                <div className="text-[#F0EEE6] font-medium">Collapsed Navigation Sidebar</div>
                <div className="text-[12px] text-[#7E7C75]">Keep left sidebar compact by default across sessions.</div>
              </div>
              <input
                type="checkbox"
                checked={preferences.sidebarCollapsed}
                onChange={(e) => updatePreferences({ sidebarCollapsed: e.target.checked })}
                className="w-4 h-4 accent-[#D97757]"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-[#242422] border border-[#343430]">
              <div>
                <div className="text-[#F0EEE6] font-medium">Reduced Motion</div>
                <div className="text-[12px] text-[#7E7C75]">Minimize UI transitions and scroll animations.</div>
              </div>
              <select
                value={preferences.reducedMotion}
                onChange={(e) =>
                  updatePreferences({
                    reducedMotion: e.target.value as 'system' | 'reduce' | 'no-preference',
                  })
                }
                aria-label="Reduced motion preference"
                className="px-2.5 py-1.5 rounded-md bg-[#141413] border border-[#343430] text-[12.5px] text-[#F0EEE6]"
              >
                <option value="system">Follow system preference</option>
                <option value="reduce">Always reduce motion</option>
                <option value="no-preference">Full motion</option>
              </select>
            </div>

            <label className="flex items-center justify-between p-3 rounded-lg bg-[#242422] border border-[#343430] cursor-pointer">
              <div>
                <div className="text-[#F0EEE6] font-medium">Show Planned Roadmap Feature Placeholders</div>
                <div className="text-[12px] text-[#7E7C75]">
                  Reveals upcoming P-02–P-04 navigation entries as disabled previews ({ROADMAP_FEATURES.map((f) => f.label).join(', ')}).
                </div>
              </div>
              <input
                type="checkbox"
                checked={preferences.enableDevFeatureFlags}
                onChange={(e) => updatePreferences({ enableDevFeatureFlags: e.target.checked })}
                className="w-4 h-4 accent-[#D97757]"
              />
            </label>
          </div>
        </section>

        {/* Local History & Guide Reset */}
        <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-3">
          <h2 className="text-[15px] font-semibold text-[#F0EEE6]">Local Session & Onboarding</h2>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12.5px] text-[#F0EEE6] flex items-center gap-1.5"
            >
              <HelpCircle className="w-3.5 h-3.5 text-[#D97757]" />
              Reopen Onboarding Guide
            </button>
            <button
              type="button"
              disabled={history.length === 0}
              onClick={clearHistory}
              className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D96B57] text-[12.5px] text-[#B0AEA6] hover:text-[#F0EEE6] flex items-center gap-1.5 disabled:opacity-45"
            >
              <History className="w-3.5 h-3.5" />
              Clear Investigation History ({history.length})
            </button>
            <button
              type="button"
              onClick={clearNotifications}
              className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D96B57] text-[12.5px] text-[#B0AEA6] hover:text-[#F0EEE6] flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Notifications
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
