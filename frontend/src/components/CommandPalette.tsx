import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Aperture,
  Archive,
  ArrowRight,
  Compass,
  CornerDownLeft,
  FileText,
  FlaskConical,
  HelpCircle,
  History,
  Home,
  Network,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';

interface PaletteItem {
  id: string;
  group: 'Destinations' | 'Commands' | 'Entities' | 'Documents' | 'Recent Investigations';
  title: string;
  subtitle: string;
  badge?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveTab,
    setOnboardingOpen,
    setDemoModalOpen,
    switchToCleanWorkspace,
    refreshAll,
    entities,
    documents,
    history,
    exploreInAtlas,
    launchInvestigation,
    openDocumentInVault,
    reopenHistoryEntry,
  } = useNoesis();

  const [query, setQuery] = useState<string>('');
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();

    const destinations: PaletteItem[] = [
      {
        id: 'nav-home',
        group: 'Destinations',
        title: 'Home',
        subtitle: 'Investigation composer, knowledge overview, and workspace readiness',
        badge: 'Overview',
        icon: <Home className="w-4 h-4 text-[#D97757]" />,
        onSelect: () => setActiveTab('home'),
      },
      {
        id: 'nav-inside',
        group: 'Destinations',
        title: 'Inside NOESIS',
        subtitle: 'Guided architectural walkthrough of grounded reasoning',
        badge: 'Overview',
        icon: <Aperture className="w-4 h-4 text-[#B0AEA6]" />,
        onSelect: () => setActiveTab('inside'),
      },
      {
        id: 'nav-investigation',
        group: 'Destinations',
        title: 'Start Investigation',
        subtitle: 'Ask questions and trace reasoning paths over verified claims',
        badge: 'Workspace',
        icon: <Compass className="w-4 h-4 text-[#D97757]" />,
        onSelect: () => setActiveTab('investigation'),
      },
      {
        id: 'nav-atlas',
        group: 'Destinations',
        title: 'Knowledge Atlas',
        subtitle: 'Interactive graph explorer, relationship table, and timeline',
        badge: 'Workspace',
        icon: <Network className="w-4 h-4 text-[#5E9E7C]" />,
        onSelect: () => setActiveTab('atlas'),
      },
      {
        id: 'nav-vault',
        group: 'Destinations',
        title: 'Open Source Vault',
        subtitle: 'Browse source documents, inspect quotations, and upload files',
        badge: 'Workspace',
        icon: <Archive className="w-4 h-4 text-[#D99B43]" />,
        onSelect: () => setActiveTab('vault'),
      },
      {
        id: 'nav-radar',
        group: 'Destinations',
        title: 'Open Conflict Radar',
        subtitle: 'Examine contradictory claims and opposing source evidence',
        badge: 'Intelligence',
        icon: <ShieldAlert className="w-4 h-4 text-[#D96B57]" />,
        onSelect: () => setActiveTab('radar'),
      },
      {
        id: 'nav-stress',
        group: 'Destinations',
        title: 'Stress Lab',
        subtitle: 'Test conclusion robustness by removing supporting sources',
        badge: 'Intelligence',
        icon: <FlaskConical className="w-4 h-4 text-[#4B93A6]" />,
        onSelect: () => setActiveTab('stress'),
      },
      {
        id: 'nav-reports',
        group: 'Destinations',
        title: 'Intelligence Reports',
        subtitle: 'Compile evidence-backed Markdown, JSON, and print-ready PDF briefings',
        badge: 'Output',
        icon: <FileText className="w-4 h-4 text-[#D97757]" />,
        onSelect: () => setActiveTab('reports'),
      },
      {
        id: 'nav-system',
        group: 'Destinations',
        title: 'System Intelligence',
        subtitle: 'Service telemetry, Research Bench, and Validation Center',
        badge: 'System',
        icon: <Activity className="w-4 h-4 text-[#B0AEA6]" />,
        onSelect: () => setActiveTab('system-intelligence'),
      },
      {
        id: 'nav-settings',
        group: 'Destinations',
        title: 'Settings',
        subtitle: 'Workspace management, interface preferences, and feature flags',
        badge: 'System',
        icon: <Settings className="w-4 h-4 text-[#B0AEA6]" />,
        onSelect: () => setActiveTab('settings'),
      },
    ];

    const commands: PaletteItem[] = [
      {
        id: 'cmd-demo',
        group: 'Commands',
        title: 'Explore Synthetic Demo',
        subtitle: 'Open curated synthetic demonstration environment and verified presets',
        badge: 'Demo',
        icon: <Sparkles className="w-4 h-4 text-[#D97757]" />,
        onSelect: () => setDemoModalOpen(true),
      },
      {
        id: 'cmd-onboarding',
        group: 'Commands',
        title: 'Open Workflow Guide',
        subtitle: 'View step-by-step introduction to NOESIS',
        badge: 'Guide',
        icon: <HelpCircle className="w-4 h-4 text-[#B0AEA6]" />,
        onSelect: () => setOnboardingOpen(true),
      },
      {
        id: 'cmd-clean-ws',
        group: 'Commands',
        title: 'Switch to Clean Research Workspace',
        subtitle: 'Clear current knowledge store to upload independent sources',
        badge: 'Workspace',
        icon: <Archive className="w-4 h-4 text-[#B0AEA6]" />,
        onSelect: () => {
          void switchToCleanWorkspace();
        },
      },
      {
        id: 'cmd-refresh',
        group: 'Commands',
        title: 'Refresh Service Health & Knowledge Counts',
        subtitle: 'Re-check backend API, Ollama model readiness, and repository statistics',
        icon: <Activity className="w-4 h-4 text-[#5E9E7C]" />,
        onSelect: () => {
          void refreshAll();
        },
      },
    ];

    if (q.length >= 4 && (q.includes('?') || q.split(' ').length >= 2)) {
      commands.unshift({
        id: 'cmd-ask-live',
        group: 'Commands',
        title: `Investigate "${query.trim()}"`,
        subtitle: 'Submit this question directly to NOESIS Investigation',
        badge: 'Ask',
        icon: <ArrowRight className="w-4 h-4 text-[#D97757]" />,
        onSelect: () => launchInvestigation(query.trim(), { autoExecute: true }),
      });
    }

    const entityItems: PaletteItem[] = entities
      .filter((e) => {
        if (!q) return true;
        return (
          e.canonical_name.toLowerCase().includes(q) ||
          e.type.toLowerCase().includes(q) ||
          e.aliases.some((a) => a.toLowerCase().includes(q))
        );
      })
      .slice(0, q ? 12 : 5)
      .map((ent) => ({
        id: `ent-${ent.id}`,
        group: 'Entities',
        title: `Explore ${ent.canonical_name} in Atlas`,
        subtitle: `${ent.type}${ent.description ? ` · ${ent.description}` : ''}`,
        badge: ent.type,
        icon: <Tag className="w-4 h-4 text-[#6B8AFD]" />,
        onSelect: () => exploreInAtlas({ entityId: ent.id }),
      }));

    const docItems: PaletteItem[] = documents
      .filter((d) => {
        if (!q) return true;
        return d.title.toLowerCase().includes(q) || d.id.toLowerCase().includes(q);
      })
      .slice(0, q ? 10 : 4)
      .map((doc) => ({
        id: `doc-${doc.id}`,
        group: 'Documents',
        title: doc.title,
        subtitle: `Open ${doc.id} in Source Vault (${doc.source_type})`,
        badge: doc.source_type === 'synthetic' ? 'Demo Source' : doc.source_type.toUpperCase(),
        icon: <FileText className="w-4 h-4 text-[#D99B43]" />,
        onSelect: () => openDocumentInVault(doc.id),
      }));

    const historyItems: PaletteItem[] = history
      .filter((h) => (!q ? true : h.question.toLowerCase().includes(q)))
      .slice(0, q ? 8 : 3)
      .map((h) => ({
        id: `hist-${h.id}`,
        group: 'Recent Investigations',
        title: h.question,
        subtitle: `${h.statusLabel} · ${new Date(h.timestamp).toLocaleDateString()}`,
        badge: 'History',
        icon: <History className="w-4 h-4 text-[#B0AEA6]" />,
        onSelect: () => reopenHistoryEntry(h),
      }));

    const filteredStatic = [...destinations, ...commands].filter((item) => {
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        (item.badge && item.badge.toLowerCase().includes(q))
      );
    });

    return [...filteredStatic, ...entityItems, ...docItems, ...historyItems];
  }, [
    documents,
    entities,
    exploreInAtlas,
    history,
    launchInvestigation,
    openDocumentInVault,
    query,
    refreshAll,
    reopenHistoryEntry,
    setActiveTab,
    setDemoModalOpen,
    setOnboardingOpen,
    switchToCleanWorkspace,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!commandPaletteOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[selectedIndex]) {
      e.preventDefault();
      items[selectedIndex].onSelect();
      setCommandPaletteOpen(false);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setCommandPaletteOpen(false);
    }
  };

  const groupedOrder: PaletteItem['group'][] = [
    'Commands',
    'Destinations',
    'Entities',
    'Documents',
    'Recent Investigations',
  ];

  let flatCursor = -1;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-[#343430] bg-[#1B1B19] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#343430] bg-[#242422]">
          <Search className="w-4 h-4 text-[#D97757] flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search destinations, entities, source documents, investigations, or commands..."
            aria-label="Command palette search"
            className="flex-1 bg-transparent text-[14px] text-[#F0EEE6] placeholder-[#7E7C75] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(false)}
            aria-label="Close command palette"
            className="p-1 rounded text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#2C2C29] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto py-2">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-[#7E7C75]">
              No matching entities, sources, or destinations found for "{query}".
            </div>
          ) : (
            groupedOrder.map((groupName) => {
              const groupItems = items.filter((it) => it.group === groupName);
              if (groupItems.length === 0) return null;
              return (
                <div key={groupName} className="mb-2">
                  <div className="px-4 py-1 text-[11px] font-medium uppercase tracking-wider text-[#7E7C75]">
                    {groupName}
                  </div>
                  {groupItems.map((item) => {
                    flatCursor += 1;
                    const idx = flatCursor;
                    const isSelected = idx === selectedIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => {
                          item.onSelect();
                          setCommandPaletteOpen(false);
                        }}
                        className={`w-full px-4 py-2.5 flex items-center justify-between text-left transition-colors ${
                          isSelected ? 'bg-[#2C2C29] text-[#F0EEE6]' : 'text-[#B0AEA6] hover:bg-[#242422]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-7 h-7 rounded-md bg-[#242422] border border-[#343430] flex items-center justify-center flex-shrink-0">
                            {item.icon}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium text-[#F0EEE6] truncate">
                              {item.title}
                            </div>
                            <div className="text-[12px] text-[#7E7C75] truncate">{item.subtitle}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 ml-3 flex-shrink-0">
                          {item.badge && (
                            <span className="text-[11px] px-2 py-0.5 rounded border border-[#343430] bg-[#141413] text-[#B0AEA6]">
                              {item.badge}
                            </span>
                          )}
                          {isSelected && <CornerDownLeft className="w-3.5 h-3.5 text-[#D97757]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-[#343430] bg-[#141413] flex items-center justify-between text-[11px] text-[#7E7C75]">
          <div className="flex items-center gap-4">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
            <span>Esc Dismiss</span>
          </div>
          <span>Instant local index search</span>
        </div>
      </div>
    </div>
  );
};
