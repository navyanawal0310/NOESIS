import React from 'react';
import { RotateCw, Loader2 } from 'lucide-react';
import { IngestionJob, NavigationTab } from '../types';

interface TopHeaderProps {
  activeTab: NavigationTab;
  activeJob: IngestionJob | null;
  onRefresh: () => void;
  isRefreshing?: boolean;
}

const TAB_TITLES: Record<NavigationTab, string> = {
  inside: 'Inside NOESIS',
  investigation: 'Investigation',
  atlas: 'Knowledge Atlas',
  vault: 'Source Vault',
  radar: 'Conflict Radar',
  stress: 'Evidence Stress Lab',
  bench: 'Research Bench',
  validation: 'Validation Center',
};

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeTab,
  activeJob,
  onRefresh,
  isRefreshing = false,
}) => {
  const pageTitle = TAB_TITLES[activeTab] || 'Investigation';

  const isJobActive =
    activeJob &&
    activeJob.status !== 'COMPLETED' &&
    activeJob.status !== 'FAILED';

  return (
    <header className="h-[52px] bg-[#09090B] border-b border-[#27272A] flex items-center justify-between px-6 z-20 flex-shrink-0">
      {/* Left: Current Page Name */}
      <div className="flex items-center">
        <h1 className="text-[20px] lg:text-[24px] font-semibold text-[#FAFAFA] tracking-tight leading-none">
          {pageTitle}
        </h1>
      </div>

      {/* Right: Status Indicator & Refresh */}
      <div className="flex items-center space-x-3">
        {isJobActive && (
          <div className="flex items-center space-x-2 px-2.5 py-1 rounded bg-[#18181B] border border-[#27272A] text-[12px] font-mono text-[#A1A1AA]">
            <Loader2 className="w-3.5 h-3.5 text-[#2DD4BF] animate-spin" />
            <span>Ingesting: {activeJob.progress_percent}%</span>
          </div>
        )}

        <button
          onClick={onRefresh}
          disabled={isRefreshing}
          className="p-1.5 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2DD4BF] disabled:opacity-50"
          title="Refresh data"
          aria-label="Refresh data"
        >
          <RotateCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#2DD4BF]' : ''}`} />
        </button>
      </div>
    </header>
  );
};
