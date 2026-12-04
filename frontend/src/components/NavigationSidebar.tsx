import React, { useState } from 'react';
import {
  Activity,
  Aperture,
  Archive,
  Bookmark,
  CalendarClock,
  Compass,
  FileSpreadsheet,
  FlaskConical,
  Home,
  Info,
  LayoutGrid,
  Network,
  PanelLeft,
  PanelLeftClose,
  Settings,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { NavigationTab } from '../types';

interface NavItem {
  id: NavigationTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  futureOnly?: boolean;
  disabledNote?: string;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

export const NavigationSidebar: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    preferences,
    updatePreferences,
    backendOnline,
    health,
    llmStatus,
  } = useNoesis();

  const [showTelemetryPopover, setShowTelemetryPopover] = useState<boolean>(false);
  const collapsed = preferences.sidebarCollapsed;
  const setCollapsed = (next: boolean) => updatePreferences({ sidebarCollapsed: next });

  const baseGroups: NavGroup[] = [
    {
      heading: 'OVERVIEW',
      items: [
        { id: 'home', label: 'Home', icon: Home },
        { id: 'inside', label: 'Inside NOESIS', icon: Aperture },
      ],
    },
    {
      heading: 'WORKSPACE',
      items: [
        { id: 'investigation', label: 'Investigation', icon: Compass },
        ...(preferences.enableDevFeatureFlags
          ? [{ id: 'investigation' as NavigationTab, label: 'Investigation Canvas', icon: LayoutGrid, futureOnly: true, disabledNote: 'P-02' }]
          : []),
        { id: 'atlas', label: 'Knowledge Atlas', icon: Network },
        { id: 'vault', label: 'Source Vault', icon: Archive },
      ],
    },
    {
      heading: 'INTELLIGENCE',
      items: [
        ...(preferences.enableDevFeatureFlags
          ? [
              { id: 'atlas' as NavigationTab, label: 'Discoveries', icon: Sparkles, futureOnly: true, disabledNote: 'P-03' },
              { id: 'atlas' as NavigationTab, label: 'Timeline', icon: CalendarClock, futureOnly: true, disabledNote: 'P-03' },
            ]
          : []),
        { id: 'radar', label: 'Conflict Radar', icon: ShieldAlert },
        { id: 'stress', label: 'Stress Lab', icon: FlaskConical },
      ],
    },
    ...(preferences.enableDevFeatureFlags
      ? [
          {
            heading: 'OUTPUT',
            items: [
              { id: 'settings' as NavigationTab, label: 'Saved Findings', icon: Bookmark, futureOnly: true, disabledNote: 'P-04' },
              { id: 'settings' as NavigationTab, label: 'Reports', icon: FileSpreadsheet, futureOnly: true, disabledNote: 'P-04' },
            ],
          },
        ]
      : []),
    {
      heading: 'SYSTEM',
      items: [
        { id: 'system-intelligence', label: 'System Intelligence', icon: Activity },
        { id: 'settings', label: 'Settings', icon: Settings },
      ],
    },
  ];

  const llmOnline = Boolean(backendOnline && llmStatus?.available);

  return (
    <aside
      aria-label="Primary navigation"
      className={`relative flex flex-col bg-[#1B1B19] border-r border-[#343430] transition-all duration-200 ease-in-out z-30 select-none flex-shrink-0 ${
        collapsed ? 'w-[64px]' : 'w-[228px]'
      }`}
    >
      {/* Wordmark & Collapse Control */}
      <div className="h-[52px] flex items-center justify-between px-3 border-b border-[#343430]">
        {!collapsed ? (
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center space-x-2.5 overflow-hidden text-left group"
          >
            <div className="w-6 h-6 rounded-md bg-[#242422] border border-[#343430] flex items-center justify-center flex-shrink-0 group-hover:border-[#D97757]/60 transition-colors">
              <span className="text-[12px] font-semibold text-[#D97757]">N</span>
            </div>
            <span className="font-sans font-semibold text-[13.5px] tracking-tight text-[#F0EEE6]">
              NOESIS
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            title="NOESIS Home"
            className="w-6 h-6 mx-auto rounded-md bg-[#242422] border border-[#343430] flex items-center justify-center hover:border-[#D97757]/60 transition-colors"
          >
            <span className="text-[12px] font-semibold text-[#D97757]">N</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className={`p-1.5 rounded-md text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors ${
            collapsed ? 'hidden' : 'block'
          }`}
          title="Collapse sidebar"
          aria-label="Collapse sidebar"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {collapsed && (
        <div className="pt-2 px-3 flex justify-center">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="p-1.5 rounded-md text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Sections */}
      <nav className="flex-1 py-3 px-2 overflow-y-auto space-y-4">
        {baseGroups.map((group, groupIdx) => (
          <div key={group.heading} className="space-y-0.5">
            {!collapsed ? (
              <div className="text-[10.5px] font-medium text-[#7E7C75] tracking-wider uppercase px-2.5 pb-1">
                {group.heading}
              </div>
            ) : (
              groupIdx > 0 && <div className="my-1.5 border-t border-[#343430]" />
            )}

            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive =
                !item.futureOnly &&
                (activeTab === item.id ||
                  (item.id === 'system-intelligence' && (activeTab === 'bench' || activeTab === 'validation')));

              return (
                <div key={`${group.heading}-${item.label}`} className="relative group">
                  <button
                    type="button"
                    disabled={item.futureOnly}
                    onClick={() => !item.futureOnly && setActiveTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full h-9 flex items-center justify-between rounded-md text-left transition-colors ${
                      collapsed ? 'justify-center px-0' : 'px-2.5'
                    } ${
                      item.futureOnly
                        ? 'opacity-45 cursor-not-allowed text-[#7E7C75]'
                        : isActive
                        ? 'bg-[#242422] text-[#F0EEE6] border border-[#343430]'
                        : 'text-[#B0AEA6] hover:text-[#F0EEE6] hover:bg-[#242422]/60 border border-transparent'
                    }`}
                  >
                    <div className={`flex items-center min-w-0 ${collapsed ? '' : 'space-x-2.5'}`}>
                      <Icon
                        className={`w-4 h-4 flex-shrink-0 transition-colors ${
                          isActive ? 'text-[#D97757]' : 'text-[#7E7C75] group-hover:text-[#B0AEA6]'
                        }`}
                      />
                      {!collapsed && (
                        <span className="text-[13px] font-normal truncate">{item.label}</span>
                      )}
                    </div>
                    {!collapsed && item.futureOnly && item.disabledNote && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#141413] border border-[#343430] text-[#7E7C75]">
                        {item.disabledNote}
                      </span>
                    )}
                  </button>

                  {collapsed && (
                    <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 px-2.5 py-1 bg-[#242422] text-[#F0EEE6] text-[12px] rounded-md border border-[#343430] whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50 shadow-xl">
                      {item.label}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Compact Telemetry Popover */}
      {showTelemetryPopover && !collapsed && (
        <div className="absolute bottom-20 left-3 right-3 p-3 bg-[#242422] border border-[#343430] rounded-lg shadow-2xl text-[12px] space-y-2 z-50">
          <div className="flex justify-between items-center text-[#7E7C75] text-[11px] font-medium pb-1.5 border-b border-[#343430]">
            <span>KNOWLEDGE COUNTS</span>
            <button
              type="button"
              onClick={() => setShowTelemetryPopover(false)}
              className="text-[#7E7C75] hover:text-[#F0EEE6]"
              aria-label="Close telemetry details"
            >
              ✕
            </button>
          </div>
          <div className="space-y-1.5 text-[12px]">
            <div className="flex justify-between text-[#B0AEA6]">
              <span>Documents</span>
              <span className="text-[#F0EEE6] font-medium">{health?.total_documents ?? 0}</span>
            </div>
            <div className="flex justify-between text-[#B0AEA6]">
              <span>Entities</span>
              <span className="text-[#F0EEE6] font-medium">{health?.total_entities ?? 0}</span>
            </div>
            <div className="flex justify-between text-[#B0AEA6]">
              <span>Claims</span>
              <span className="text-[#F0EEE6] font-medium">{health?.total_claims ?? 0}</span>
            </div>
            <div className="flex justify-between text-[#B0AEA6]">
              <span>Evidence</span>
              <span className="text-[#F0EEE6] font-medium">{health?.total_evidence ?? 0}</span>
            </div>
            <div className="flex justify-between text-[#B0AEA6] pt-1.5 border-t border-[#343430]">
              <span>Model</span>
              <span className="text-[#D97757] text-[11px] truncate max-w-[110px]">
                {llmStatus?.configured_model ?? 'qwen3:4b'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Separated Service Readiness Footer */}
      <div className="border-t border-[#343430] bg-[#1B1B19] p-3">
        {!collapsed ? (
          <div className="space-y-1.5 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="text-[#7E7C75]">Backend</span>
              <span className="flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    backendOnline ? 'bg-[#5E9E7C]' : 'bg-[#D96B57]'
                  }`}
                />
                <span className={backendOnline ? 'text-[#F0EEE6]' : 'text-[#E58A78]'}>
                  {backendOnline ? 'Online' : 'Offline'}
                </span>
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[#7E7C75]">Local AI</span>
              <span className="flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    llmOnline ? 'bg-[#5E9E7C]' : 'bg-[#D99B43]'
                  }`}
                />
                <span className={llmOnline ? 'text-[#F0EEE6]' : 'text-[#B0AEA6]'}>
                  {llmOnline ? 'Online' : 'Offline'}
                </span>
              </span>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <span className="text-[#7E7C75]">Storage</span>
                <button
                  type="button"
                  onClick={() => setShowTelemetryPopover((prev) => !prev)}
                  className="text-[#7E7C75] hover:text-[#F0EEE6] p-0.5 rounded transition-colors"
                  title="Inspect knowledge counts"
                  aria-label="Inspect knowledge counts"
                >
                  <Info className="w-3 h-3" />
                </button>
              </div>
              <span className="text-[#B0AEA6]">
                {!backendOnline
                  ? 'Unavailable'
                  : health?.storage_mode === 'neo4j'
                  ? 'Neo4j'
                  : 'In-memory'}
              </span>
            </div>
          </div>
        ) : (
          <div className="relative group flex flex-col items-center gap-1.5 py-1">
            <span
              className={`w-2 h-2 rounded-full ${
                backendOnline ? 'bg-[#5E9E7C]' : 'bg-[#D96B57]'
              }`}
              title={`Backend: ${backendOnline ? 'Online' : 'Offline'}`}
            />
            <span
              className={`w-2 h-2 rounded-full ${
                llmOnline ? 'bg-[#5E9E7C]' : 'bg-[#D99B43]'
              }`}
              title={`Local AI: ${llmOnline ? 'Online' : 'Offline'}`}
            />
          </div>
        )}
      </div>
    </aside>
  );
};
