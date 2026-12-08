import React, { useState } from 'react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  Compass,
  FileSearch,
  FlaskConical,
  Network,
  X,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';

const STEPS = [
  {
    id: 'upload',
    title: 'Upload sources',
    icon: Archive,
    summary: 'Bring PDF, Markdown, or plain-text files into Source Vault. Every extracted claim remains tied to its exact character offsets.',
    actionLabel: 'Open Source Vault',
    tab: 'vault' as const,
  },
  {
    id: 'explore',
    title: 'Explore knowledge',
    icon: Network,
    summary: 'Browse extracted entities, relationships, and timelines in Knowledge Atlas to inspect how facts connect across documents.',
    actionLabel: 'Open Knowledge Atlas',
    tab: 'atlas' as const,
  },
  {
    id: 'ask',
    title: 'Ask questions',
    icon: Compass,
    summary: 'Submit natural-language questions or structured traversal plans in Investigation to trace multi-hop evidence chains.',
    actionLabel: 'Start Investigation',
    tab: 'investigation' as const,
  },
  {
    id: 'inspect',
    title: 'Inspect evidence',
    icon: FileSearch,
    summary: 'Open the Evidence Inspector from any entity or relationship to verify exact source quotations and conflicting positions.',
    actionLabel: 'Inspect Conflict Radar',
    tab: 'radar' as const,
  },
  {
    id: 'challenge',
    title: 'Challenge conclusions',
    icon: FlaskConical,
    summary: 'Run Stress Lab source-removal experiments to see which conclusions collapse when individual documents are excluded.',
    actionLabel: 'Open Stress Lab',
    tab: 'stress' as const,
  },
];

export const OnboardingModal: React.FC = () => {
  const { onboardingOpen, setOnboardingOpen, updatePreferences, setActiveTab } = useNoesis();
  const [stepIdx, setStepIdx] = useState<number>(0);

  if (!onboardingOpen) return null;

  const step = STEPS[stepIdx];
  const Icon = step.icon;

  const finishOnboarding = () => {
    updatePreferences({ onboardingCompleted: true, onboardingDismissed: true });
    setOnboardingOpen(false);
  };

  const skipOnboarding = () => {
    updatePreferences({ onboardingDismissed: true });
    setOnboardingOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="NOESIS Workflow Guide"
    >
      <div className="w-full max-w-xl rounded-xl border border-[#343430] bg-[#1B1B19] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#343430] flex items-center justify-between bg-[#242422]">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-[#D97757] font-medium">
              Getting Started · Step {stepIdx + 1} of {STEPS.length}
            </span>
            <h2 className="text-[16px] font-semibold text-[#F0EEE6] mt-0.5">
              How NOESIS investigates evidence
            </h2>
          </div>
          <button
            type="button"
            onClick={skipOnboarding}
            aria-label="Skip guide"
            className="p-1.5 rounded-md text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#2C2C29] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Pills */}
        <div className="px-5 pt-4 flex flex-wrap items-center gap-1.5">
          {STEPS.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStepIdx(idx)}
              className={`px-2.5 py-1 rounded-md text-[12px] border whitespace-nowrap transition-colors ${
                idx === stepIdx
                  ? 'border-[#D97757]/60 bg-[#D97757]/12 text-[#F0EEE6]'
                  : idx < stepIdx
                  ? 'border-[#343430] bg-[#242422] text-[#5E9E7C]'
                  : 'border-[#343430] bg-[#141413] text-[#7E7C75] hover:text-[#B0AEA6]'
              }`}
            >
              {idx + 1}. {s.title}
            </button>
          ))}
        </div>

        {/* Active Step Content */}
        <div className="p-5 space-y-4">
          <div className="p-4 rounded-lg border border-[#343430] bg-[#242422] flex items-start gap-3.5">
            <div className="w-9 h-9 rounded-lg bg-[#D97757]/12 border border-[#D97757]/30 flex items-center justify-center flex-shrink-0 text-[#D97757]">
              <Icon className="w-4 h-4" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-[15px] font-medium text-[#F0EEE6]">{step.title}</h3>
              <p className="text-[13px] text-[#B0AEA6] leading-relaxed">{step.summary}</p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => {
                skipOnboarding();
                setActiveTab(step.tab);
              }}
              className="text-[12.5px] text-[#D97757] hover:text-[#E08A6C] flex items-center gap-1"
            >
              <span>{step.actionLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={skipOnboarding}
                className="px-3 py-1.5 rounded-md text-[12.5px] text-[#7E7C75] hover:text-[#F0EEE6] transition-colors"
              >
                Skip for now
              </button>
              {stepIdx < STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setStepIdx((i) => i + 1)}
                  className="px-3.5 py-1.5 rounded-md bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] font-medium text-[12.5px] transition-colors"
                >
                  Next
                </button>
              ) : (
                <button
                  type="button"
                  onClick={finishOnboarding}
                  className="px-3.5 py-1.5 rounded-md bg-[#5E9E7C] hover:bg-[#6DB28D] text-[#141413] font-medium text-[12.5px] flex items-center gap-1.5 transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Finish guide
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
