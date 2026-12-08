import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Network,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';

export interface GuidedDemoStepSpec {
  stepNumber: number;
  title: string;
  subtitle: string;
  ctaLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const GUIDED_DEMO_STEPS: GuidedDemoStepSpec[] = [
  {
    stepNumber: 1,
    title: 'Discover a Hidden Connection',
    subtitle: 'Proactively surface cross-document chains, structural bridges, and conflicts.',
    ctaLabel: 'Open Discoveries',
    icon: Sparkles,
  },
  {
    stepNumber: 2,
    title: 'Execute Multi-Hop Investigation',
    subtitle: 'Trace 3 verified hops from Project Prometheus through Dr. Alyssa Vance.',
    ctaLabel: 'Run Investigation',
    icon: Compass,
  },
  {
    stepNumber: 3,
    title: 'Inspect Original Evidence',
    subtitle: 'Verify verbatim quotations and exact character offsets inside DOC_001.',
    ctaLabel: 'Inspect DOC_001',
    icon: FileText,
  },
  {
    stepNumber: 4,
    title: 'Explore Reasoning Graph',
    subtitle: 'Examine entities, evidence coverage, and neighborhoods in Knowledge Atlas.',
    ctaLabel: 'Explore Atlas',
    icon: Network,
  },
  {
    stepNumber: 5,
    title: 'Remove a Critical Source',
    subtitle: 'Exclude DOC_001 non-destructively in Stress Lab to test dependency fragility.',
    ctaLabel: 'Exclude DOC_001',
    icon: FlaskConical,
  },
  {
    stepNumber: 6,
    title: 'Observe Recomputed Conclusion',
    subtitle: 'Review surviving paths, disappeared evidence, and conclusion stability.',
    ctaLabel: 'Inspect Delta',
    icon: CheckCircle2,
  },
  {
    stepNumber: 7,
    title: 'Generate Intelligence Report',
    subtitle: 'Compile verified findings, quotes, conflicts, and limitations into a briefing.',
    ctaLabel: 'Open Reports',
    icon: FileSpreadsheet,
  },
];

export const GuidedDemoBar: React.FC = () => {
  const {
    guidedDemoStep,
    runGuidedDemoStep,
    stopGuidedDemo,
    resetDemoWorkspace,
    isSwitchingWorkspace,
  } = useNoesis();

  if (guidedDemoStep === null) return null;

  const current = GUIDED_DEMO_STEPS[guidedDemoStep] || GUIDED_DEMO_STEPS[0];
  const Icon = current.icon;
  const isFirst = guidedDemoStep === 0;
  const isLast = guidedDemoStep === GUIDED_DEMO_STEPS.length - 1;

  return (
    <div
      role="region"
      aria-label="Guided Expo Demonstration"
      data-testid="guided-demo-bar"
      className="noesis-no-print fixed bottom-4 right-4 z-50 w-[min(430px,calc(100vw-2rem))] rounded-xl border border-[#D97757]/55 bg-[#1B1B19]/95 backdrop-blur-md shadow-2xl p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#D97757]/15 border border-[#D97757]/35 flex items-center justify-center text-[#D97757] flex-shrink-0">
            <Icon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10.5px] font-mono uppercase tracking-wider text-[#D97757]">
                Guided Demo · Step {current.stepNumber} / {GUIDED_DEMO_STEPS.length}
              </span>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#242422] border border-[#343430] text-[#B0AEA6]">
                Synthetic Corpus
              </span>
            </div>
            <div className="text-[13.5px] font-semibold text-[#F0EEE6] truncate">
              {current.title}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={stopGuidedDemo}
          aria-label="Exit guided demo"
          className="p-1 rounded text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#242422]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Progress dots */}
      <div className="flex items-center gap-1">
        {GUIDED_DEMO_STEPS.map((st, idx) => (
          <button
            key={st.stepNumber}
            type="button"
            onClick={() => void runGuidedDemoStep(idx)}
            title={`Step ${st.stepNumber}: ${st.title}`}
            className={`h-1.5 flex-1 rounded-full transition-colors ${
              idx === guidedDemoStep
                ? 'bg-[#D97757]'
                : idx < guidedDemoStep
                ? 'bg-[#5E9E7C]'
                : 'bg-[#343430] hover:bg-[#494842]'
            }`}
          />
        ))}
      </div>

      <p className="text-[12px] text-[#B0AEA6] leading-relaxed">{current.subtitle}</p>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isFirst || isSwitchingWorkspace}
            onClick={() => void runGuidedDemoStep(guidedDemoStep - 1)}
            className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#494842] text-[11.5px] text-[#F0EEE6] flex items-center gap-1 disabled:opacity-40"
          >
            <ArrowLeft className="w-3 h-3" />
            Prev
          </button>
          <button
            type="button"
            disabled={isSwitchingWorkspace}
            onClick={() => void resetDemoWorkspace()}
            title="Reset synthetic demo corpus without affecting personal workspaces"
            className="px-2 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[11.5px] text-[#B0AEA6] hover:text-[#F0EEE6] flex items-center gap-1 disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isSwitchingWorkspace}
            onClick={() => void runGuidedDemoStep(guidedDemoStep)}
            className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#D97757]/50 text-[11.5px] text-[#F0EEE6] hover:bg-[#2C2C29]"
          >
            {current.ctaLabel}
          </button>
          {!isLast ? (
            <button
              type="button"
              disabled={isSwitchingWorkspace}
              onClick={() => void runGuidedDemoStep(guidedDemoStep + 1)}
              className="px-3 py-1.5 rounded-md bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] font-medium text-[11.5px] flex items-center gap-1"
            >
              Next Step
              <ArrowRight className="w-3 h-3" />
            </button>
          ) : (
            <button
              type="button"
              onClick={stopGuidedDemo}
              className="px-3 py-1.5 rounded-md bg-[#5E9E7C] hover:bg-[#6eb18d] text-[#141413] font-medium text-[11.5px]"
            >
              Finish Tour
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
