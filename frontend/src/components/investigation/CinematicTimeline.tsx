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
    <div className="w-full bg-[#1B1B19]/95 border-t border-[#343430] p-2.5 flex items-center justify-between text-xs select-none backdrop-blur-sm z-20">
      {/* Left: Playback Controls */}
      <div className="flex items-center space-x-1.5 flex-shrink-0">
        <span className="text-[10px] font-mono font-semibold text-[#D97757] uppercase mr-1.5 flex items-center space-x-1">
          <Sparkles className="w-3 h-3" />
          <span className="hidden sm:inline">CINEMATIC REASONING</span>
        </span>

        {/* Prev Hop */}
        <button
          onClick={onPrev}
          disabled={currentStepIndex <= 0}
          className="p-1 rounded text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] disabled:opacity-30 transition-colors"
          title="Previous reasoning hop"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {/* Play / Pause Toggle */}
        <button
          onClick={isPlaying ? onPause : onPlay}
          className="p-1.5 rounded bg-[#D97757] text-[#141413] hover:bg-[#E08A6C] font-bold transition-colors shadow-sm"
          title={isPlaying ? 'Pause animation' : 'Play animation'}
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
        </button>

        {/* Next Hop */}
        <button
          onClick={onNext}
          disabled={currentStepIndex >= steps.length - 1}
          className="p-1 rounded text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] disabled:opacity-30 transition-colors"
          title="Next reasoning hop"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        {/* Restart Walkthrough */}
        <button
          onClick={onRestart}
          className="p-1 rounded text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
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
                  ? 'bg-[#D97757]/15 text-[#D97757] border border-[#D97757]/40 font-semibold'
                  : 'bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6] border border-[#343430]'
              }`}
            >
              <span className="text-[10px] opacity-70">Hop {idx + 1}:</span>
              <span className="truncate max-w-[130px] font-medium text-[#F0EEE6]">{hop.fromEntityId}</span>
              <span className="text-[10px] text-[#D97757] font-semibold">→ {hop.claimPredicate} →</span>
              <span className="truncate max-w-[130px] font-medium text-[#F0EEE6]">{hop.toEntityId}</span>
            </button>
          );
        })}
      </div>

      {/* Right: Exit Mode */}
      <button
        onClick={onExit}
        className="p-1 rounded text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors ml-2 flex-shrink-0"
        title="Exit cinematic mode"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
