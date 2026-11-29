import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { DEMO_CHAPTERS } from './demoData';
import { LiveDemoTelemetry } from './useNoesisLiveDemo';

interface PresentationControlsProps {
  activeChapterIndex: number;
  scrollProgress: number;
  isAutoplaying: boolean;
  isFullscreen: boolean;
  reducedMotion: boolean;
  liveTelemetry: LiveDemoTelemetry;
  onSelectChapter: (index: number) => void;
  onToggleAutoplay: () => void;
  onReplay: () => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onToggleFullscreen: () => void;
  onToggleReducedMotion: () => void;
  onTriggerLive: () => void;
  onSwitchIllustrated: () => void;
}

export const PresentationControls: React.FC<PresentationControlsProps> = ({
  activeChapterIndex,
  scrollProgress,
  isAutoplaying,
  isFullscreen,
  reducedMotion,
  liveTelemetry,
  onSelectChapter,
  onToggleAutoplay,
  onReplay,
  onPrevChapter,
  onNextChapter,
  onToggleFullscreen,
  onToggleReducedMotion,
  onTriggerLive,
  onSwitchIllustrated,
}) => {
  const navChapters = DEMO_CHAPTERS.map((ch, idx) => ({ ch, idx })).filter(
    ({ ch }) => Boolean(ch.navCode && ch.navLabel)
  );

  const activeChapter = DEMO_CHAPTERS[activeChapterIndex] || DEMO_CHAPTERS[0];
  const progressPct = Math.round(Math.min(1, Math.max(0, scrollProgress)) * 100);
  const isLive = liveTelemetry.mode === 'live';

  return (
    <>
      {/* Top Status & Live Demonstration Switcher */}
      <div className="pointer-events-none absolute top-4 right-5 left-5 z-40 flex items-center justify-between gap-3">
        {/* Left: Subtle Scene Mode Badge */}
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-[#343430] bg-[#1B1B19]/85 px-3 py-1.5 backdrop-blur-md">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isLive ? 'bg-[#5E9E7C]' : 'bg-[#D97757]'
            }`}
          />
          <span className="text-[11px] font-medium tracking-wide text-[#F0EEE6]">
            {isLive ? 'Live execution' : 'Illustrated demonstration'}
          </span>
          {liveTelemetry.status === 'offline' && (
            <span className="text-[11px] text-[#A6A59F]">· Backend offline</span>
          )}
          {isLive && typeof liveTelemetry.executionTimeMs === 'number' && (
            <span className="font-mono text-[11px] text-[#5E9E7C]">
              · {liveTelemetry.executionTimeMs.toFixed(2)} ms
            </span>
          )}
        </div>

        {/* Right: Run Live / Illustrated Toggle + Reduced Motion */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleReducedMotion}
            aria-pressed={reducedMotion}
            className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97757] ${
              reducedMotion
                ? 'border-[#D97757]/60 bg-[#D97757]/15 text-[#F0EEE6]'
                : 'border-[#343430] bg-[#1B1B19]/85 text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
            title="Toggle reduced motion"
          >
            {reducedMotion ? 'Reduced motion: On' : 'Reduced motion'}
          </button>

          {!isLive ? (
            <button
              type="button"
              onClick={onTriggerLive}
              disabled={liveTelemetry.status === 'checking' || liveTelemetry.status === 'running'}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#343430] bg-[#1B1B19]/90 px-3 py-1 text-[11px] font-medium text-[#F0EEE6] transition-colors hover:border-[#5E9E7C]/70 hover:bg-[#242422] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5E9E7C]"
              title="Verify backend and run actual structured query & counterfactual ablation"
            >
              <Radio className="h-3 w-3 text-[#5E9E7C]" />
              <span>
                {liveTelemetry.status === 'checking' || liveTelemetry.status === 'running'
                  ? 'Running...'
                  : 'Run live'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSwitchIllustrated}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#5E9E7C]/50 bg-[#5E9E7C]/15 px-3 py-1 text-[11px] font-medium text-[#F0EEE6] transition-colors hover:bg-[#5E9E7C]/25 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5E9E7C]"
              title="Return to illustrated demonstration"
            >
              <Sparkles className="h-3 w-3 text-[#5E9E7C]" />
              <span>Illustrated mode</span>
            </button>
          )}
        </div>
      </div>

      {/* Right-Edge Slim Chapter Progress Markers (01 — Sources .. 09 — Explore) */}
      <nav
        aria-label="Chapter navigation"
        className="pointer-events-auto absolute right-4 top-1/2 z-40 hidden -translate-y-1/2 rounded-2xl border border-[#343430]/60 bg-[#141413]/75 px-2.5 py-2 backdrop-blur-md lg:flex flex-col items-end gap-1.5"
      >
        <button
          type="button"
          onClick={() => onSelectChapter(0)}
          className={`group flex items-center gap-2 rounded-full px-2 py-0.5 text-[11px] transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97757] ${
            activeChapterIndex === 0
              ? 'text-[#F0EEE6]'
              : 'text-[#787771] hover:text-[#A6A59F]'
          }`}
          title="Opening scene"
        >
          <span className="opacity-0 transition-opacity group-hover:opacity-100">Intro</span>
          <span
            className={`h-1.5 rounded-full transition-all ${
              activeChapterIndex === 0 ? 'w-4 bg-[#D97757]' : 'w-1.5 bg-[#343430] group-hover:bg-[#A6A59F]'
            }`}
          />
        </button>

        {navChapters.map(({ ch, idx }) => {
          const isActive = activeChapterIndex === idx;
          const isPast = activeChapterIndex > idx;
          return (
            <button
              key={ch.id}
              type="button"
              onClick={() => onSelectChapter(idx)}
              aria-current={isActive ? 'step' : undefined}
              className={`group flex items-center gap-2 rounded-full px-2 py-0.5 text-[11px] transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97757] ${
                isActive
                  ? 'text-[#F0EEE6] font-medium'
                  : isPast
                  ? 'text-[#A6A59F]/80 hover:text-[#F0EEE6]'
                  : 'text-[#787771] hover:text-[#A6A59F]'
              }`}
            >
              <span
                className={`transition-opacity ${
                  isActive ? 'opacity-100' : 'opacity-65 group-hover:opacity-100'
                }`}
              >
                {ch.navCode} — {ch.navLabel}
              </span>
              <span
                className={`h-1.5 rounded-full transition-all ${
                  isActive
                    ? 'w-5 bg-[#D97757]'
                    : isPast
                    ? 'w-2 bg-[#5E9E7C]/70'
                    : 'w-1.5 bg-[#343430] group-hover:bg-[#A6A59F]'
                }`}
              />
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onSelectChapter(DEMO_CHAPTERS.length - 1)}
          className={`group flex items-center gap-2 rounded-full px-2 py-0.5 text-[11px] transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97757] ${
            activeChapterIndex === DEMO_CHAPTERS.length - 1
              ? 'text-[#F0EEE6]'
              : 'text-[#787771] hover:text-[#A6A59F]'
          }`}
          title="Closing scene"
        >
          <span className="opacity-0 transition-opacity group-hover:opacity-100">Summary</span>
          <span
            className={`h-1.5 rounded-full transition-all ${
              activeChapterIndex === DEMO_CHAPTERS.length - 1
                ? 'w-4 bg-[#D97757]'
                : 'w-1.5 bg-[#343430] group-hover:bg-[#A6A59F]'
            }`}
          />
        </button>
      </nav>

      {/* Bottom Floating Presentation HUD */}
      <div className="pointer-events-none absolute bottom-4 left-1/2 z-40 w-[min(94vw,660px)] -translate-x-1/2">
        <div className="pointer-events-auto flex flex-col gap-1.5 rounded-2xl border border-[#343430] bg-[#1B1B19]/92 px-3.5 py-2 shadow-2xl backdrop-blur-md">
          {/* Hairline Scroll Progress Bar */}
          <div className="h-[2px] w-full overflow-hidden rounded-full bg-[#343430]/70">
            <div
              className="h-full bg-[#D97757] transition-[width] duration-150 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            {/* Transport Buttons */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onPrevChapter}
                disabled={activeChapterIndex <= 0}
                className="rounded-lg p-1.5 text-[#A6A59F] transition-colors hover:bg-[#242422] hover:text-[#F0EEE6] disabled:opacity-30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97757]"
                title="Previous chapter (Left Arrow)"
                aria-label="Previous chapter"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onToggleAutoplay}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D97757] px-2.5 py-1 text-[11px] font-medium text-[#141413] transition-colors hover:bg-[#E08A6C] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#F0EEE6]"
                title={isAutoplaying ? 'Pause cinematic mode (Space)' : 'Play cinematic mode (Space)'}
                aria-label={isAutoplaying ? 'Pause cinematic mode' : 'Play cinematic mode'}
              >
                {isAutoplaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Play</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onNextChapter}
                disabled={activeChapterIndex >= DEMO_CHAPTERS.length - 1}
                className="rounded-lg p-1.5 text-[#A6A59F] transition-colors hover:bg-[#242422] hover:text-[#F0EEE6] disabled:opacity-30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97757]"
                title="Next chapter (Right Arrow)"
                aria-label="Next chapter"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onReplay}
                className="rounded-lg p-1.5 text-[#A6A59F] transition-colors hover:bg-[#242422] hover:text-[#F0EEE6] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97757]"
                title="Replay from beginning (R)"
                aria-label="Replay"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Active Chapter Pill */}
            <div className="flex min-w-0 items-center gap-2 text-center">
              <span className="truncate text-[12px] font-medium text-[#F0EEE6]">
                {activeChapter.navCode
                  ? `${activeChapter.navCode} — ${activeChapter.navLabel}`
                  : activeChapter.headline}
              </span>
              <span className="hidden sm:inline font-mono text-[11px] text-[#A6A59F]">
                {progressPct}%
              </span>
            </div>

            {/* Fullscreen Button */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleFullscreen}
                className="rounded-lg p-1.5 text-[#A6A59F] transition-colors hover:bg-[#242422] hover:text-[#F0EEE6] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97757]"
                title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen presentation (F)'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen presentation'}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
