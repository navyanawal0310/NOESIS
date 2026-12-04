import React from 'react';
import {
  Check,
  Database,
  HelpCircle,
  History,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { ROADMAP_FEATURES } from '../config/featureFlags';

export const SettingsView: React.FC = () => {
  const {
    preferences,
    updatePreferences,
    backendOnline,
    health,
    llmStatus,
    refreshAll,
    isRefreshing,
    activeWorkspaceId,
    switchToCleanWorkspace,
    loadSyntheticDemoWorkspace,
    isSwitchingWorkspace,
    history,
    clearHistory,
    clearNotifications,
    setOnboardingOpen,
  } = useNoesis();

  const llmOnline = Boolean(backendOnline && llmStatus?.available);

  return (
    <div className="min-h-full bg-[#141413] text-[#F0EEE6]">
      <div className="max-w-4xl mx-auto px-5 lg:px-8 py-8 space-y-6">
        {/* Workspace Management */}
        <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#D97757]" />
            <h2 className="text-[15px] font-semibold text-[#F0EEE6]">Knowledge Workspace</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div
              className={`p-4 rounded-lg border ${
                activeWorkspaceId === 'demo-synthetic'
                  ? 'border-[#D97757]/55 bg-[#242422]'
                  : 'border-[#343430] bg-[#141413]'
              } space-y-2`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[13.5px] font-medium text-[#F0EEE6] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#D97757]" />
                  Synthetic Demo Corpus
                </span>
                {activeWorkspaceId === 'demo-synthetic' && (
                  <span className="text-[11px] text-[#5E9E7C] flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Active
                  </span>
                )}
              </div>
              <p className="text-[12px] text-[#7E7C75]">
                Loads the pre-built synthetic research corpus (DOC_001–DOC_015) with sample multi-hop chains and contradictions.
              </p>
              <button
                type="button"
                disabled={!backendOnline || isSwitchingWorkspace}
                onClick={() => {
                  void loadSyntheticDemoWorkspace();
                }}
                className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] disabled:opacity-50"
              >
                {activeWorkspaceId === 'demo-synthetic' ? 'Reset Synthetic Demo' : 'Switch to Synthetic Demo'}
              </button>
            </div>

            <div
              className={`p-4 rounded-lg border ${
                activeWorkspaceId === 'research-workspace'
                  ? 'border-[#D97757]/55 bg-[#242422]'
                  : 'border-[#343430] bg-[#141413]'
              } space-y-2`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[13.5px] font-medium text-[#F0EEE6]">
                  Clean Research Workspace
                </span>
                {activeWorkspaceId === 'research-workspace' && (
                  <span className="text-[11px] text-[#5E9E7C] flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Active
                  </span>
                )}
              </div>
              <p className="text-[12px] text-[#7E7C75]">
                Starts from an empty graph repository so uploaded documents remain unmixed with synthetic demo fixtures.
              </p>
              <button
                type="button"
                disabled={!backendOnline || isSwitchingWorkspace}
                onClick={() => {
                  void switchToCleanWorkspace();
                }}
                className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] disabled:opacity-50"
              >
                Clear to Empty Workspace
              </button>
            </div>
          </div>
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
                {!backendOnline ? 'Unavailable' : health?.storage_mode === 'neo4j' ? 'Neo4j' : 'In-memory'}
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
