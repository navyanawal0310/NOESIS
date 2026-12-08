import React from 'react';
import {
  ArrowRight,
  FlaskConical,
  Network,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { SYNTHETIC_DEMO_QUESTIONS } from '../utils/suggestedInvestigations';

export const DemoExplorerModal: React.FC = () => {
  const {
    demoModalOpen,
    setDemoModalOpen,
    backendOnline,
    activeWorkspaceId,
    loadSyntheticDemoWorkspace,
    startGuidedDemo,
    isSwitchingWorkspace,
    runDemoPreset,
  } = useNoesis();

  if (!demoModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Explore Synthetic Demonstration Workspace"
      onClick={() => setDemoModalOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-[#343430] bg-[#1B1B19] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#343430] flex items-center justify-between bg-[#242422]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#D97757]/15 border border-[#D97757]/30 flex items-center justify-center text-[#D97757]">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[16px] font-semibold text-[#F0EEE6]">
                  Explore Synthetic Demonstration
                </h2>
                <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-[#D97757]/15 text-[#E08A6C] border border-[#D97757]/30">
                  Synthetic Data
                </span>
              </div>
              <p className="text-[12px] text-[#7E7C75]">
                Preloaded benchmark knowledge base (DOC_001–DOC_015) built to demonstrate reasoning, conflicts, and ablation.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDemoModalOpen(false)}
            aria-label="Close demonstration launcher"
            className="p-1.5 rounded-md text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#2C2C29]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
            <div className="text-[#B0AEA6]">
              Notice: Demonstration records are curated synthetic scenarios, separate from user-uploaded real documents.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!backendOnline || isSwitchingWorkspace}
                onClick={() => {
                  void startGuidedDemo();
                }}
                className="px-3 py-1.5 rounded-md bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] font-semibold text-[12px] disabled:opacity-50"
              >
                Start 7-Step Guided Demo
              </button>
              {activeWorkspaceId !== 'demo-synthetic' ? (
                <button
                  type="button"
                  disabled={!backendOnline || isSwitchingWorkspace}
                  onClick={() => {
                    void loadSyntheticDemoWorkspace();
                  }}
                  className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] font-medium text-[12px] disabled:opacity-50"
                >
                  {isSwitchingWorkspace ? 'Loading corpus...' : 'Load Synthetic Demo'}
                </button>
              ) : (
                <span className="text-[11.5px] px-2.5 py-1 rounded bg-[#5E9E7C]/15 text-[#7BC29A] border border-[#5E9E7C]/30">
                  Synthetic demo active
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-[#7E7C75]">
              Verified Demonstration Scenarios
            </div>
            <div className="grid grid-cols-1 gap-2">
              {SYNTHETIC_DEMO_QUESTIONS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={!backendOnline || isSwitchingWorkspace}
                  onClick={() => {
                    void runDemoPreset(preset);
                  }}
                  className="p-3 rounded-lg border border-[#343430] bg-[#242422] hover:border-[#D97757]/60 hover:bg-[#2C2C29] text-left transition-colors flex items-center justify-between gap-3 disabled:opacity-50"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10.5px] px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[#D97757]">
                        {preset.capability}
                      </span>
                      <span className="text-[13px] font-medium text-[#F0EEE6]">
                        {preset.title}
                      </span>
                    </div>
                    {preset.question && (
                      <div className="text-[12.5px] text-[#F0EEE6]/90 truncate">
                        "{preset.question}"
                      </div>
                    )}
                    <div className="text-[12px] text-[#7E7C75]">{preset.description}</div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[#D97757] flex-shrink-0 text-[12px]">
                    {preset.actionTab === 'radar' ? (
                      <ShieldAlert className="w-4 h-4" />
                    ) : preset.actionTab === 'stress' ? (
                      <FlaskConical className="w-4 h-4" />
                    ) : (
                      <Network className="w-4 h-4" />
                    )}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
