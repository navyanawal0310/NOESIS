import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { ReasoningHopStep } from './GraphCameraController';

interface CinematicTimelineProps {
  steps: ReasoningHopStep[];
  currentStepIndex: number;
  isPlaying: boolean;
  onPlay: () => void;
  onPause: () => void;
  onStepSelect: (index: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onRestart: () => void;
  onExit: () => void;
}

export const CinematicTimeline: React.FC<CinematicTimelineProps> = ({
  steps,
  currentStepIndex,
  isPlaying,
  onPlay,
  onPause,
  onStepSelect,
  onPrev,
  onNext,
  onRestart,
  onExit,
}) => {
  if (steps.length === 0) return null;

  return (
    <div className="w-full bg-[#0C0C0E]/95 border-t border-[#27272A] p-2.5 flex items-center justify-between text-xs select-none backdrop-blur-sm z-20">
      {/* Left: Playback Controls */}
      <div className="flex items-center space-x-1.5 flex-shrink-0">
        <span className="text-[10px] font-mono font-semibold text-[#2DD4BF] uppercase mr-1.5 flex items-center space-x-1">
          <Sparkles className="w-3 h-3" />
          <span className="hidden sm:inline">CINEMATIC REASONING</span>
        </span>

        {/* Prev Hop */}
        <button
          onClick={onPrev}
          disabled={currentStepIndex <= 0}
          className="p-1 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] disabled:opacity-30 transition-colors"
          title="Previous reasoning hop"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {/* Play / Pause Toggle */}
        <button
          onClick={isPlaying ? onPause : onPlay}
          className="p-1.5 rounded bg-[#2DD4BF] text-[#09090B] hover:bg-[#14B8A6] font-bold transition-colors shadow-sm"
          title={isPlaying ? 'Pause animation' : 'Play animation'}
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
        </button>

        {/* Next Hop */}
        <button
          onClick={onNext}
          disabled={currentStepIndex >= steps.length - 1}
          className="p-1 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] disabled:opacity-30 transition-colors"
          title="Next reasoning hop"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        {/* Restart Walkthrough */}
        <button
          onClick={onRestart}
          className="p-1 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors"
          title="Restart from beginning"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Center: Interactive Reasoning Hop Pills Timeline */}
      <div className="flex-1 overflow-x-auto px-4 flex items-center space-x-2 scrollbar-none">
        {steps.map((hop, idx) => {
          const isActive = idx === currentStepIndex;
          return (
            <button
              key={idx}
              onClick={() => onStepSelect(idx)}
              className={`flex-shrink-0 flex items-center space-x-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono transition-all ${
                isActive
                  ? 'bg-[#2DD4BF]/15 text-[#2DD4BF] border border-[#2DD4BF]/40 font-semibold'
                  : 'bg-[#18181B] text-[#A1A1AA] hover:text-[#FAFAFA] border border-[#27272A]'
              }`}
            >
              <span className="text-[10px] opacity-70">Hop {idx + 1}:</span>
              <span className="truncate max-w-[130px]">{hop.fromEntityId}</span>
              <span className="text-[10px] text-[#2DD4BF] font-bold">→ {hop.claimPredicate} →</span>
              <span className="truncate max-w-[130px] font-medium text-[#FAFAFA]">{hop.toEntityId}</span>
            </button>
          );
        })}
      </div>

      {/* Right: Exit Mode */}
      <button
        onClick={onExit}
        className="p-1 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors ml-2 flex-shrink-0"
        title="Exit cinematic mode"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
