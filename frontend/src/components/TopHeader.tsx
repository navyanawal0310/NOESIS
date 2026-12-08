import React, { useState } from 'react';
import {
  Bell,
  Check,
  ChevronDown,
  Database,
  FolderPlus,
  HelpCircle,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { NavigationTab } from '../types';

const PAGE_META: Record<NavigationTab, { title: string; subtitle: string }> = {
  home: {
    title: 'Home',
    subtitle: 'Central investigation workspace and knowledge readiness',
  },
  inside: {
    title: 'Inside NOESIS',
    subtitle: 'Interactive tour of evidence-constrained reasoning',
  },
  investigation: {
    title: 'Investigation',
    subtitle: 'Multi-hop inquiry grounded in verified source quotations',
  },
  canvas: {
    title: 'Investigation Canvas',
    subtitle: 'Organize entities, evidence quotations, hypotheses, notes, and user-proposed links',
  },
  hypotheses: {
    title: 'Hypothesis Manager',
    subtitle: 'Formulate hypotheses, gather evidence, categorize quotes, and compare alternatives',
  },
  findings: {
    title: 'Saved Findings Library',
    subtitle: 'Unified intelligence items, collections, research tasks, and investigation journal',
  },
  reports: {
    title: 'Intelligence Reports',
    subtitle: 'Compile evidence-linked briefings and export to Markdown, JSON, or print-ready PDF',
  },
  discoveries: {
    title: 'Discoveries',
    subtitle: 'Proactive connections, structural bridges, conflicts, and evidence fragility',
  },
  atlas: {
    title: 'Knowledge Atlas',
    subtitle: 'Explore entities, paths, communities, comparisons, and evidence coverage',
  },
  timeline: {
    title: 'Intelligence Timeline',
    subtitle: 'Chronological events, intervals, document dates, and undated claims',
  },
  vault: {
    title: 'Source Vault',
    subtitle: 'Manage source documents, ingestion lifecycles, and exact spans',
  },
  radar: {
    title: 'Conflict Radar',
    subtitle: 'Compare contradicting claims and competing source evidence',
  },
  stress: {
    title: 'Stress Lab',
    subtitle: 'Challenge conclusions via counterfactual source removal',
  },
  'system-intelligence': {
    title: 'System Intelligence',
    subtitle: 'Service telemetry, benchmark suite, and validation center',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Workspace controls, service diagnostics, and preferences',
  },
  bench: {
    title: 'System Intelligence',
    subtitle: 'Research benchmarks and experimental telemetry',
  },
  validation: {
    title: 'System Intelligence',
    subtitle: 'Human validation protocol and review tasks',
  },
};

export const TopHeader: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    activeJob,
    refreshAll,
    isRefreshing,
    backendOnline,
    backendError,
    health,
    llmStatus,
    workspaces,
    activeWorkspace,
    activeWorkspaceId,
    saveStatus,
    selectWorkspace,
    createNewWorkspace,
    switchToCleanWorkspace,
    loadSyntheticDemoWorkspace,
    isSwitchingWorkspace,
    setCommandPaletteOpen,
    setOnboardingOpen,
    notifications,
    unreadNotificationsCount,
    acknowledgeNotification,
    markAllNotificationsRead,
    clearNotifications,
  } = useNoesis();

  const [showWorkspaceMenu, setShowWorkspaceMenu] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [showHealthMenu, setShowHealthMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);

  const meta = PAGE_META[activeTab] || PAGE_META.home;
  const isJobActive =
    activeJob && activeJob.status !== 'COMPLETED' && activeJob.status !== 'FAILED';
  const llmOnline = Boolean(backendOnline && llmStatus?.available);

  return (
    <header className="h-[52px] bg-[#1B1B19] border-b border-[#343430] flex items-center justify-between px-4 lg:px-6 z-20 flex-shrink-0 select-none">
      {/* Left: Contextual Page Title & Workspace Indicator */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-[16px] lg:text-[18px] font-semibold text-[#F0EEE6] tracking-tight leading-none truncate">
              {meta.title}
            </h1>
            <span className="hidden xl:inline-block text-[12px] text-[#7E7C75] truncate">
              {meta.subtitle}
            </span>
          </div>
        </div>
      </div>

      {/* Right: Workspace Switcher, Search (Ctrl+K), Service Health, Notifications, Guide, Refresh */}
      <div className="flex items-center gap-2">
        {isJobActive && (
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#242422] border border-[#343430] text-[12px] text-[#B0AEA6]">
            <Loader2 className="w-3.5 h-3.5 text-[#D97757] animate-spin" />
            <span>Ingesting {activeJob.progress_percent}%</span>
          </div>
        )}

        {/* Live Durable Save Status Indicator */}
        <div
          className={`hidden md:flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] ${
            saveStatus.status === 'failed' || saveStatus.status === 'retry_required'
              ? 'border-[#D96B57]/50 bg-[#D96B57]/10 text-[#E58A78]'
              : saveStatus.status === 'saving' || saveStatus.status === 'unsaved'
              ? 'border-[#D99B43]/40 bg-[#D99B43]/10 text-[#E3B065]'
              : 'border-[#343430] bg-[#141413] text-[#7E7C75]'
          }`}
          title={
            saveStatus.errorMessage ||
            (saveStatus.lastSavedAt
              ? `Last durable write: ${new Date(saveStatus.lastSavedAt).toLocaleTimeString()}`
              : 'Workspace persisted in local SQLite')
          }
          data-testid="durable-save-status"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              saveStatus.status === 'failed' || saveStatus.status === 'retry_required'
                ? 'bg-[#D96B57]'
                : saveStatus.status === 'saving' || saveStatus.status === 'unsaved'
                ? 'bg-[#D99B43] animate-pulse'
                : 'bg-[#5E9E7C]'
            }`}
          />
          <span>
            {saveStatus.status === 'saving'
              ? 'Saving...'
              : saveStatus.status === 'unsaved'
              ? 'Unsaved'
              : saveStatus.status === 'retry_required'
              ? 'Conflict'
              : saveStatus.status === 'failed'
              ? 'Save Failed'
              : 'Saved'}
          </span>
        </div>

        {/* Workspace Switcher */}
        <div className="relative">
          <button
            type="button"
            data-testid="workspace-switcher-btn"
            onClick={() => {
              setShowWorkspaceMenu((p) => !p);
              setShowHealthMenu(false);
              setShowNotifications(false);
            }}
            className="h-8 px-2.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#494842] text-[12px] text-[#F0EEE6] flex items-center gap-2 transition-colors"
            title="Switch active knowledge workspace"
          >
            <Database className="w-3.5 h-3.5 text-[#D97757]" />
            <span className="hidden md:inline truncate max-w-[160px]">
              {activeWorkspace?.name ||
                health?.workspace_name ||
                (activeWorkspaceId === 'demo-synthetic' ? 'Synthetic Demo' : activeWorkspaceId)}
            </span>
            {(activeWorkspace?.is_demo || activeWorkspaceId === 'demo-synthetic') && (
              <span className="hidden lg:inline text-[10px] px-1.5 py-0.5 rounded bg-[#D97757]/15 text-[#E08A6C] border border-[#D97757]/30">
                Demo
              </span>
            )}
            <ChevronDown className="w-3 h-3 text-[#7E7C75]" />
          </button>

          {showWorkspaceMenu && (
            <div className="absolute right-0 mt-1.5 w-80 rounded-lg border border-[#343430] bg-[#242422] shadow-2xl p-2 z-50 space-y-1.5">
              <div className="px-2 py-1 flex items-center justify-between text-[11px] uppercase tracking-wider text-[#7E7C75]">
                <span>Workspaces ({workspaces.filter((w) => !w.archived_at).length})</span>
                <button
                  type="button"
                  onClick={() => {
                    setShowWorkspaceMenu(false);
                    setActiveTab('settings');
                  }}
                  className="text-[10.5px] normal-case text-[#D97757] hover:underline"
                >
                  Manage all
                </button>
              </div>

              <div className="max-h-60 overflow-y-auto space-y-1 pr-0.5">
                {workspaces
                  .filter((w) => !w.archived_at)
                  .map((ws) => {
                    const isActive = ws.workspace_id === activeWorkspaceId;
                    return (
                      <button
                        key={ws.workspace_id}
                        type="button"
                        disabled={isSwitchingWorkspace || !backendOnline}
                        onClick={async () => {
                          setShowWorkspaceMenu(false);
                          await selectWorkspace(ws.workspace_id);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-md border transition-colors ${
                          isActive
                            ? 'bg-[#2C2C29] border-[#D97757]/50 text-[#F0EEE6]'
                            : 'bg-transparent border-transparent hover:bg-[#2C2C29] text-[#B0AEA6]'
                        } disabled:opacity-50`}
                      >
                        <div className="flex items-center justify-between text-[12.5px] font-medium text-[#F0EEE6]">
                          <span className="flex items-center gap-1.5 truncate">
                            {ws.is_demo && <Sparkles className="w-3.5 h-3.5 text-[#D97757] flex-shrink-0" />}
                            <span className="truncate">{ws.name}</span>
                            {ws.is_demo && (
                              <span className="text-[9.5px] px-1 py-0.2 rounded bg-[#D97757]/15 text-[#E08A6C] border border-[#D97757]/30">
                                Demo
                              </span>
                            )}
                          </span>
                          {isActive && <Check className="w-3.5 h-3.5 text-[#5E9E7C] flex-shrink-0" />}
                        </div>
                        <div className="text-[11px] text-[#7E7C75] mt-0.5 flex items-center justify-between">
                          <span>
                            {ws.document_count} docs · {ws.entity_count} entities · {ws.thread_count} threads
                          </span>
                          <span>{new Date(ws.last_opened_at).toLocaleDateString()}</span>
                        </div>
                      </button>
                    );
                  })}

                {workspaces.length === 0 && (
                  <>
                    <button
                      type="button"
                      disabled={isSwitchingWorkspace || !backendOnline}
                      onClick={async () => {
                        setShowWorkspaceMenu(false);
                        await loadSyntheticDemoWorkspace();
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-md hover:bg-[#2C2C29] text-[12px] text-[#F0EEE6]"
                    >
                      Synthetic Demo Corpus
                    </button>
                    <button
                      type="button"
                      disabled={isSwitchingWorkspace || !backendOnline}
                      onClick={async () => {
                        setShowWorkspaceMenu(false);
                        await switchToCleanWorkspace();
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-md hover:bg-[#2C2C29] text-[12px] text-[#F0EEE6]"
                    >
                      Clean Research Workspace
                    </button>
                  </>
                )}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const clean = newWsName.trim();
                  if (!clean || isSwitchingWorkspace) return;
                  setNewWsName('');
                  setShowWorkspaceMenu(false);
                  await createNewWorkspace({ name: clean, workspace_type: 'personal_investigation' });
                }}
                className="pt-1.5 border-t border-[#343430] flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  placeholder="New clean workspace..."
                  aria-label="New workspace name"
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6] placeholder:text-[#7E7C75]"
                />
                <button
                  type="submit"
                  disabled={!newWsName.trim() || !backendOnline || isSwitchingWorkspace}
                  className="px-2 py-1 rounded bg-[#D97757] text-[#141413] font-medium text-[11px] flex items-center gap-1 disabled:opacity-45"
                >
                  <FolderPlus className="w-3 h-3" />
                  Create
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Global Command Palette Button */}
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="h-8 px-2.5 rounded-md border border-[#343430] bg-[#141413] hover:border-[#494842] text-[12px] text-[#B0AEA6] hover:text-[#F0EEE6] flex items-center gap-2 transition-colors whitespace-nowrap"
          title="Open global command palette (Ctrl+K)"
          aria-label="Open global command palette"
        >
          <Search className="w-3.5 h-3.5 text-[#7E7C75]" />
          <span className="hidden sm:inline">Search</span>
          <kbd className="hidden md:inline-block px-1.5 py-0.5 text-[10px] rounded bg-[#242422] border border-[#343430] text-[#7E7C75]">
            Ctrl K
          </kbd>
        </button>

        {/* Service Health Indicator Pill */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowHealthMenu((p) => !p);
              setShowWorkspaceMenu(false);
              setShowNotifications(false);
            }}
            className={`h-8 px-2.5 rounded-md border text-[12px] flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              !backendOnline
                ? 'border-[#D96B57]/50 bg-[#D96B57]/10 text-[#E58A78]'
                : llmOnline
                ? 'border-[#343430] bg-[#242422] text-[#F0EEE6] hover:border-[#494842]'
                : 'border-[#D99B43]/40 bg-[#D99B43]/10 text-[#E3B065]'
            }`}
            title="Inspect backend, local AI, and storage health"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                !backendOnline ? 'bg-[#D96B57]' : llmOnline ? 'bg-[#5E9E7C]' : 'bg-[#D99B43]'
              }`}
            />
            <span className="hidden lg:inline">
              {!backendOnline ? 'Backend Offline' : llmOnline ? 'Ready' : 'AI Offline'}
            </span>
          </button>

          {showHealthMenu && (
            <div className="absolute right-0 mt-1.5 w-80 rounded-lg border border-[#343430] bg-[#242422] shadow-2xl p-3.5 z-50 space-y-3 text-[12px]">
              <div className="flex items-center justify-between border-b border-[#343430] pb-2">
                <span className="font-medium text-[#F0EEE6]">Application Health</span>
                <button
                  type="button"
                  onClick={() => {
                    void refreshAll();
                  }}
                  className="text-[11px] text-[#D97757] hover:text-[#E08A6C] flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                  Reconnect
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[#B0AEA6]">Backend API</span>
                  <span className={backendOnline ? 'text-[#5E9E7C]' : 'text-[#E58A78]'}>
                    {backendOnline ? 'Operational' : 'Unreachable'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#B0AEA6]">Local AI (Ollama)</span>
                  <span className={llmOnline ? 'text-[#5E9E7C]' : 'text-[#E3B065]'}>
                    {llmOnline ? `Online (${llmStatus?.configured_model})` : 'Offline'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#B0AEA6]">Storage Mode</span>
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
                <div className="flex items-center justify-between">
                  <span className="text-[#B0AEA6]">Knowledge Graph</span>
                  <span className="text-[#F0EEE6]">
                    {health?.total_claims ?? 0} claims / {health?.total_documents ?? 0} docs
                  </span>
                </div>
              </div>

              {!backendOnline && backendError && (
                <div className="p-2 rounded bg-[#D96B57]/10 border border-[#D96B57]/30 text-[11px] text-[#E58A78]">
                  {backendError}. Start FastAPI on port 8000 and click Reconnect.
                </div>
              )}

              {backendOnline && !llmOnline && (
                <div className="p-2 rounded bg-[#D99B43]/10 border border-[#D99B43]/30 text-[11px] text-[#E3B065]">
                  Deterministic graph traversal, Knowledge Atlas, Source Vault reading, Conflict Radar, and Stress Lab remain active.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Notifications Center */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowNotifications((p) => !p);
              setShowWorkspaceMenu(false);
              setShowHealthMenu(false);
            }}
            className="relative p-1.5 rounded-md text-[#B0AEA6] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
            title="Notifications & activity"
            aria-label="Notifications and activity"
          >
            <Bell className="w-4 h-4" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#D97757] text-[#141413] text-[10px] font-semibold flex items-center justify-center">
                {unreadNotificationsCount}
              </span>
            )}
          </button>

          {showNotifications && (
            <div className="absolute right-0 mt-1.5 w-80 sm:w-96 rounded-lg border border-[#343430] bg-[#242422] shadow-2xl z-50 overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#343430] flex items-center justify-between bg-[#1B1B19]">
                <span className="text-[12.5px] font-medium text-[#F0EEE6]">Activity & Alerts</span>
                <div className="flex items-center gap-2 text-[11px]">
                  {unreadNotificationsCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-[#D97757] hover:underline"
                    >
                      Mark all read
                    </button>
                  )}
                  {notifications.length > 0 && (
                    <button
                      type="button"
                      onClick={clearNotifications}
                      className="text-[#7E7C75] hover:text-[#F0EEE6]"
                      title="Clear notifications"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-[#343430]/70">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-[12px] text-[#7E7C75]">
                    No recent activity notifications. Upload documents, switch workspaces, or run stress tests to track updates here.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-3 text-[12px] space-y-1 ${n.read ? 'opacity-65' : 'bg-[#2C2C29]/45'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium text-[#F0EEE6]">{n.title}</span>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => acknowledgeNotification(n.id)}
                            className="text-[11px] text-[#D97757] hover:underline flex-shrink-0"
                          >
                            Acknowledge
                          </button>
                        )}
                      </div>
                      <p className="text-[#B0AEA6] leading-snug">{n.message}</p>
                      <div className="flex items-center justify-between text-[11px] text-[#7E7C75] pt-0.5">
                        <span>{new Date(n.timestamp).toLocaleTimeString()}</span>
                        {n.actionTab && n.actionLabel && (
                          <button
                            type="button"
                            onClick={() => {
                              acknowledgeNotification(n.id);
                              setShowNotifications(false);
                              setActiveTab(n.actionTab!);
                            }}
                            className="text-[#D97757] hover:underline"
                          >
                            {n.actionLabel} →
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Onboarding / Help */}
        <button
          type="button"
          onClick={() => setOnboardingOpen(true)}
          className="p-1.5 rounded-md text-[#B0AEA6] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
          title="Workflow guide & onboarding"
          aria-label="Open workflow guide"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        {/* Refresh */}
        <button
          type="button"
          onClick={() => {
            void refreshAll();
          }}
          disabled={isRefreshing}
          className="p-1.5 rounded-md text-[#B0AEA6] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors disabled:opacity-50"
          title="Refresh telemetry and graph state"
          aria-label="Refresh workspace telemetry"
        >
          <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#D97757]' : ''}`} />
        </button>
      </div>
    </header>
  );
};
