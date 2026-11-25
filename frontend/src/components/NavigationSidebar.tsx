import React from 'react';
import {
  Compass,
  Network,
  Archive,
  ShieldAlert,
  FlaskConical,
  BarChart3,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  Sparkles,
} from 'lucide-react';
import { HealthData, IngestionJob, LLMStatus, NavigationTab } from '../types';

interface NavigationSidebarProps {
  activeTab: NavigationTab;
  setActiveTab: (tab: NavigationTab) => void;
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  health: HealthData | null;
  llmStatus: LLMStatus | null;
  activeJob: IngestionJob | null;
}

export const NavigationSidebar: React.FC<NavigationSidebarProps> = ({
  activeTab,
  setActiveTab,
  collapsed,
  setCollapsed,
  health,
  llmStatus,
  activeJob,
}) => {
  const navItems: Array<{
    id: NavigationTab;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string | number;
    badgeColor?: string;
  }> = [
    {
      id: 'investigation',
      label: 'Investigation',
      description: 'Hypothesis testing & reasoning',
      icon: Compass,
    },
    {
      id: 'atlas',
      label: 'Knowledge Atlas',
      description: 'Interactive Cytoscape graph',
      icon: Network,
      badge: health?.total_entities ? `${health.total_entities}e` : undefined,
    },
    {
      id: 'vault',
      label: 'Source Vault',
      description: 'Document ingestion & hashes',
      icon: Archive,
      badge: activeJob && activeJob.status !== 'COMPLETED' && activeJob.status !== 'FAILED' ? 'Processing' : (health?.total_documents ? `${health.total_documents}d` : undefined),
      badgeColor: activeJob && activeJob.status !== 'COMPLETED' ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' : undefined,
    },
    {
      id: 'radar',
      label: 'Conflict Radar',
      description: 'Dialectical contradictions',
      icon: ShieldAlert,
    },
    {
      id: 'stress',
      label: 'Stress Lab',
      description: 'Counterfactual ablation',
      icon: FlaskConical,
    },
    {
      id: 'bench',
      label: 'Research Bench',
      description: 'NVS-100 evaluation metrics',
      icon: BarChart3,
      badge: 'NVS-100',
    },
    {
      id: 'validation',
      label: 'Validation Center',
      description: 'NIC-50 human study protocol',
      icon: UserCheck,
      badge: 'NIC-50',
    },
  ];

  return (
    <aside
      className={`relative flex flex-col bg-obsidian-900 border-r border-graphite-800 transition-all duration-300 z-30 select-none ${
        collapsed ? 'w-16' : 'w-64'
      }`}
    >
      {/* Brand Header */}
      <div className="h-16 flex items-center justify-between px-4 border-b border-graphite-800">
        {!collapsed ? (
          <div className="flex items-center space-x-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-glow-indigo flex-shrink-0">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center space-x-1.5">
                <span className="font-bold tracking-wider text-white text-base font-mono">NOESIS</span>
                <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  v1.0
                </span>
              </div>
              <span className="text-[10px] text-graphite-400 font-mono tracking-tight uppercase">Evidence Synthesis</span>
            </div>
          </div>
        ) : (
          <div className="mx-auto w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-glow-indigo">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
        )}

        <button
          onClick={() => setCollapsed(!collapsed)}
          className={`text-graphite-400 hover:text-white p-1 rounded hover:bg-graphite-800 transition-colors ${
            collapsed ? 'mx-auto mt-2 hidden' : ''
          }`}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Navigation List */}
      <nav className="flex-1 py-4 px-2 space-y-1 overflow-y-auto">
        {navItems.map((item, idx) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-lg text-left transition-all ${
                isActive
                  ? 'bg-indigo-600/15 text-indigo-200 border border-indigo-500/30 shadow-sm'
                  : 'text-graphite-400 hover:text-slate-200 hover:bg-graphite-850/60'
              }`}
              title={collapsed ? `${item.label} (${idx + 1})` : undefined}
            >
              <div className={`flex-shrink-0 ${isActive ? 'text-indigo-400' : 'text-graphite-400'}`}>
                <Icon className="w-5 h-5" />
              </div>

              {!collapsed && (
                <div className="flex-1 min-w-0 flex items-center justify-between">
                  <div className="truncate">
                    <div className="text-xs font-medium text-slate-200 truncate">{item.label}</div>
                    <div className="text-[10px] text-graphite-400 truncate">{item.description}</div>
                  </div>
                  {item.badge && (
                    <span
                      className={`text-[9px] font-mono font-medium px-1.5 py-0.5 rounded border ml-1 flex-shrink-0 ${
                        item.badgeColor || 'bg-graphite-800 text-graphite-300 border-graphite-700'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </nav>

      {/* Collapse Toggle when collapsed */}
      {collapsed && (
        <button
          onClick={() => setCollapsed(false)}
          className="p-3 text-graphite-400 hover:text-white hover:bg-graphite-800 text-center border-t border-graphite-800 transition-colors"
          title="Expand sidebar"
        >
          <ChevronRight className="w-4 h-4 mx-auto" />
        </button>
      )}

      {/* Telemetry Footer */}
      {!collapsed && (
        <div className="p-3 border-t border-graphite-800 bg-obsidian-950/60 space-y-2 text-[11px] font-mono">
          {/* Storage Mode */}
          <div className="flex items-center justify-between px-2 py-1.5 rounded bg-graphite-900 border border-graphite-800">
            <div className="flex items-center space-x-2">
              <Database className="w-3.5 h-3.5 text-cyan-400" />
              <span className="text-graphite-300 text-[10px]">Storage</span>
            </div>
            <div className="flex items-center space-x-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse"></span>
              <span className="text-[10px] uppercase font-semibold text-cyan-300">
                {health?.storage_mode === 'neo4j' ? 'Neo4j' : 'In-Memory'}
              </span>
            </div>
          </div>

          {/* Local LLM */}
          <div className="flex items-center justify-between px-2 py-1.5 rounded bg-graphite-900 border border-graphite-800">
            <div className="flex items-center space-x-2">
              <Cpu className="w-3.5 h-3.5 text-indigo-400" />
              <span className="text-graphite-300 text-[10px]">Local LLM</span>
            </div>
            <div className="flex items-center space-x-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  llmStatus?.available ? 'bg-emerald-400' : 'bg-coral-500'
                }`}
              ></span>
              <span
                className={`text-[10px] font-semibold ${
                  llmStatus?.available ? 'text-emerald-300' : 'text-coral-400'
                }`}
              >
                {llmStatus?.available ? llmStatus.configured_model || 'qwen3:4b' : 'Offline'}
              </span>
            </div>
          </div>

          {/* Active Graph Metrics */}
          {health && (
            <div className="grid grid-cols-3 gap-1 pt-1 text-center text-[10px] text-graphite-400">
              <div className="bg-graphite-900/80 rounded py-1 border border-graphite-800/80">
                <span className="block font-bold text-slate-300">{health.total_entities}</span>
                <span className="text-[8px] uppercase">Entities</span>
              </div>
              <div className="bg-graphite-900/80 rounded py-1 border border-graphite-800/80">
                <span className="block font-bold text-slate-300">{health.total_claims}</span>
                <span className="text-[8px] uppercase">Claims</span>
              </div>
              <div className="bg-graphite-900/80 rounded py-1 border border-graphite-800/80">
                <span className="block font-bold text-slate-300">{health.total_documents}</span>
                <span className="text-[8px] uppercase">Docs</span>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
