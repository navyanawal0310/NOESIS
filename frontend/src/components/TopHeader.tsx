import React from 'react';
import { RefreshCw, Activity } from 'lucide-react';
import { IngestionJob, NavigationTab } from '../types';

interface TopHeaderProps {
  activeTab: NavigationTab;
  activeJob: IngestionJob | null;
  onRefresh: () => void;
  isRefreshing?: boolean;
}

const TAB_TITLES: Record<NavigationTab, { title: string; subtitle: string }> = {
  investigation: {
    title: 'Investigation Workspace',
    subtitle: 'Evidence-constrained multi-hop reasoning, gap diagnostics & dialectical proof',
  },
  atlas: {
    title: 'Knowledge Atlas',
    subtitle: 'Interactive Cytoscape topology — semantic entity graph & provenance substrate',
  },
  vault: {
    title: 'Source Vault',
    subtitle: 'Document repository, content fingerprinting, asynchronous extraction & chunking',
  },
  radar: {
    title: 'Conflict Radar',
    subtitle: 'Dialectical contradiction resolution & opposing evidence side-by-side comparison',
  },
  stress: {
    title: 'Evidence Stress Lab',
    subtitle: 'Non-destructive counterfactual source ablation & conclusion robustness analysis',
  },
  bench: {
    title: 'Research Bench',
    subtitle: 'Scientific evaluation suite — NVS-100 benchmarks, baseline comparisons & latency telemetry',
  },
  validation: {
    title: 'Validation Center',
    subtitle: 'NIC-50 human investigative challenge protocol & empirical evaluation interface',
  },
};

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeTab,
  activeJob,
  onRefresh,
  isRefreshing = false,
}) => {
  const meta = TAB_TITLES[activeTab] || {
    title: 'Investigation System',
    subtitle: 'Neural-Ontological Evidence Synthesis and Inference System',
  };

  const isJobActive =
    activeJob &&
    activeJob.status !== 'COMPLETED' &&
    activeJob.status !== 'FAILED';

  return (
    <header className="h-16 bg-obsidian-900/90 backdrop-blur-sm border-b border-graphite-800 flex items-center justify-between px-6 z-20 flex-shrink-0">
      {/* Title & Subtitle */}
      <div className="flex flex-col">
        <div className="flex items-center space-x-3">
          <h1 className="text-base font-semibold text-white tracking-tight">{meta.title}</h1>
          <span className="text-[11px] font-mono text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
            {activeTab.toUpperCase()}
          </span>
        </div>
        <p className="text-xs text-graphite-400 truncate max-w-xl">{meta.subtitle}</p>
      </div>

      {/* Right Controls: Ingestion Status Pill & Actions */}
      <div className="flex items-center space-x-3">
        {/* Active Ingestion Pill */}
        {isJobActive && (
          <div className="flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-mono animate-pulse">
            <Activity className="w-3.5 h-3.5 animate-spin" />
            <span>
              Ingestion: {activeJob.status} ({activeJob.progress_percent}%)
            </span>
          </div>
        )}

        {/* Refresh Action */}
        <button
          onClick={onRefresh}
          disabled={isRefreshing}
          className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-graphite-300 bg-graphite-850 hover:bg-graphite-800 hover:text-white border border-graphite-750 transition-colors disabled:opacity-50"
          title="Refresh telemetry and graph state"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-indigo-400' : ''}`} />
          <span className="hidden sm:inline">Sync</span>
        </button>
      </div>
    </header>
  );
};
