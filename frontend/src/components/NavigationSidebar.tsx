import React, { useState } from 'react';
import {
  Aperture,
  Compass,
  Network,
  Archive,
  ShieldAlert,
  FlaskConical,
  BarChart3,
  UserCheck,
  PanelLeftClose,
  PanelLeft,
  Info,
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

interface NavItem {
  id: NavigationTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

export const NavigationSidebar: React.FC<NavigationSidebarProps> = ({
  activeTab,
  setActiveTab,
  collapsed,
  setCollapsed,
  health,
  llmStatus,
}) => {
  const [showTelemetryPopover, setShowTelemetryPopover] = useState<boolean>(false);

  const navGroups: NavGroup[] = [
    {
      heading: 'WORKSPACE',
      items: [
        { id: 'investigation', label: 'Investigation', icon: Compass },
        { id: 'atlas', label: 'Knowledge Atlas', icon: Network },
        { id: 'vault', label: 'Source Vault', icon: Archive },
      ],
    },
    {
      heading: 'ANALYSIS',
      items: [
        { id: 'radar', label: 'Conflict Radar', icon: ShieldAlert },
        { id: 'stress', label: 'Stress Lab', icon: FlaskConical },
      ],
    },
    {
      heading: 'RESEARCH',
      items: [
        { id: 'bench', label: 'Research Bench', icon: BarChart3 },
        { id: 'validation', label: 'Validation', icon: UserCheck },
      ],
    },
  ];

  return (
    <aside
      className={`relative flex flex-col bg-[#0C0C0E] border-r border-[#27272A] transition-all duration-200 ease-in-out z-30 select-none flex-shrink-0 ${
        collapsed ? 'w-[64px]' : 'w-[220px]'
      }`}
    >
      {/* Header & Clean Wordmark */}
      <div className="h-[52px] flex items-center justify-between px-3 border-b border-[#27272A]">
        {!collapsed ? (
          <div className="flex items-center space-x-2.5 overflow-hidden">
            {/* Minimalist glyph */}
            <div className="w-5 h-5 rounded bg-[#18181B] border border-[#27272A] flex items-center justify-center flex-shrink-0">
              <span className="font-mono text-[11px] font-semibold text-[#FAFAFA]">N</span>
            </div>
            <span className="font-sans font-semibold text-[13px] tracking-tight text-[#FAFAFA]">
              NOESIS
            </span>
          </div>
        ) : (
          <div className="w-5 h-5 mx-auto rounded bg-[#18181B] border border-[#27272A] flex items-center justify-center">
            <span className="font-mono text-[11px] font-semibold text-[#FAFAFA]">N</span>
          </div>
        )}

        <button
          onClick={() => setCollapsed(!collapsed)}
          className={`p-1.5 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2DD4BF] ${
            collapsed ? 'hidden' : 'block'
          }`}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* When collapsed, toggle button at top */}
      {collapsed && (
        <div className="pt-2 px-3 flex justify-center">
          <button
            onClick={() => setCollapsed(false)}
            className="p-1.5 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2DD4BF]"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Grouped Navigation */}
      <nav className="flex-1 py-2 px-2 overflow-y-auto space-y-3">
        {/* Inside NOESIS entry above WORKSPACE */}
        <div className="space-y-0.5 pb-1 border-b border-[#27272A]/80">
          <div className="relative group">
            <button
              onClick={() => setActiveTab('inside')}
              className={`w-full h-9 flex items-center rounded text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2DD4BF] ${
                collapsed ? 'justify-center px-0' : 'px-2.5 space-x-2.5'
              } ${
                activeTab === 'inside'
                  ? 'bg-[#18181B] text-[#FAFAFA]'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-[#18181B]/60'
              }`}
            >
              <Aperture
                className={`w-4 h-4 flex-shrink-0 transition-colors ${
                  activeTab === 'inside'
                    ? 'text-[#FAFAFA]'
                    : 'text-[#71717A] group-hover:text-[#A1A1AA]'
                }`}
              />
              {!collapsed && (
                <span className="text-[13px] font-normal truncate">Inside NOESIS</span>
              )}
            </button>

            {collapsed && (
              <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 px-2 py-1 bg-[#18181B] text-[#FAFAFA] text-[12px] font-normal rounded border border-[#27272A] whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity z-50 shadow-lg">
                Inside NOESIS
              </div>
            )}
          </div>
        </div>

        {navGroups.map((group, groupIdx) => (
          <div key={group.heading} className="space-y-0.5">
            {!collapsed ? (
              <div className="text-[11px] font-medium text-[#71717A] tracking-wider uppercase px-2 pt-1 pb-1">
                {group.heading}
              </div>
            ) : (
              groupIdx > 0 && <div className="my-1.5 border-t border-[#27272A]" />
            )}

            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;

              return (
                <div key={item.id} className="relative group">
                  <button
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full h-9 flex items-center rounded text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2DD4BF] ${
                      collapsed ? 'justify-center px-0' : 'px-2.5 space-x-2.5'
                    } ${
                      isActive
                        ? 'bg-[#18181B] text-[#FAFAFA]'
                        : 'text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-[#18181B]/60'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 flex-shrink-0 transition-colors ${
                        isActive ? 'text-[#FAFAFA]' : 'text-[#71717A] group-hover:text-[#A1A1AA]'
                      }`}
                    />

                    {!collapsed && (
                      <span className="text-[13px] font-normal truncate">{item.label}</span>
                    )}
                  </button>

                  {/* Tooltip on collapsed state */}
                  {collapsed && (
                    <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 px-2 py-1 bg-[#18181B] text-[#FAFAFA] text-[12px] font-normal rounded border border-[#27272A] whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity z-50 shadow-lg">
                      {item.label}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Expandable Telemetry Popover */}
      {showTelemetryPopover && !collapsed && (
        <div className="absolute bottom-16 left-3 right-3 p-3 bg-[#18181B] border border-[#27272A] rounded-lg shadow-2xl text-[12px] space-y-2 z-50">
          <div className="flex justify-between items-center text-[#71717A] text-[11px] font-medium pb-1.5 border-b border-[#27272A]">
            <span>SYSTEM METRICS</span>
            <button
              onClick={() => setShowTelemetryPopover(false)}
              className="text-[#71717A] hover:text-[#FAFAFA] transition-colors"
              aria-label="Close popover"
            >
              ✕
            </button>
          </div>
          <div className="space-y-1 font-mono text-[12px]">
            <div className="flex justify-between text-[#A1A1AA]">
              <span>Entities</span>
              <span className="text-[#FAFAFA]">{health?.total_entities ?? 0}</span>
            </div>
            <div className="flex justify-between text-[#A1A1AA]">
              <span>Claims</span>
              <span className="text-[#FAFAFA]">{health?.total_claims ?? 0}</span>
            </div>
            <div className="flex justify-between text-[#A1A1AA]">
              <span>Documents</span>
              <span className="text-[#FAFAFA]">{health?.total_documents ?? 0}</span>
            </div>
            <div className="flex justify-between text-[#A1A1AA] pt-1.5 border-t border-[#27272A]">
              <span>Model</span>
              <span className="text-[#2DD4BF] text-[11px] truncate max-w-[110px]">
                {llmStatus?.configured_model ?? 'qwen3:4b'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Compact System Status Section */}
      <div className="border-t border-[#27272A] bg-[#0C0C0E] p-2.5">
        {!collapsed ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[#71717A]">Local AI</span>
              <span className="flex items-center space-x-1.5 text-[12px] font-mono">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    llmStatus?.available ? 'bg-[#10B981]' : 'bg-[#EF4444]'
                  }`}
                />
                <span className={llmStatus?.available ? 'text-[#FAFAFA]' : 'text-[#71717A]'}>
                  {llmStatus?.available ? 'Online' : 'Offline'}
                </span>
              </span>
            </div>

            <div className="flex items-center justify-between text-[12px]">
              <div className="flex items-center space-x-1">
                <span className="text-[#71717A]">Storage</span>
                <button
                  onClick={() => setShowTelemetryPopover(!showTelemetryPopover)}
                  className="text-[#71717A] hover:text-[#FAFAFA] p-0.5 rounded transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2DD4BF]"
                  title="View detailed graph statistics"
                  aria-label="View detailed graph statistics"
                >
                  <Info className="w-3 h-3" />
                </button>
              </div>
              <span className="font-mono text-[12px] text-[#FAFAFA]">
                {health?.storage_mode === 'neo4j' ? 'Neo4j' : 'In-memory'}
              </span>
            </div>
          </div>
        ) : (
          <div className="relative group flex justify-center py-1">
            <span
              className={`w-2 h-2 rounded-full ${
                llmStatus?.available ? 'bg-[#10B981]' : 'bg-[#EF4444]'
              }`}
            />
            <div className="absolute left-full ml-2 bottom-0 px-2 py-1 bg-[#18181B] text-[#FAFAFA] text-[11px] font-mono rounded border border-[#27272A] whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity z-50 shadow-lg">
              AI: {llmStatus?.available ? 'Online' : 'Offline'} | Storage:{' '}
              {health?.storage_mode === 'neo4j' ? 'Neo4j' : 'In-memory'}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
