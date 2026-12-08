import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  CalendarClock,
  ChevronLeft,
  Edit3,
  Filter,
  FolderOpen,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  AtlasAdvancedFilterState,
  AtlasBookmark,
  Document,
  EntityType,
  KnowledgeCommunityRecord,
} from '../../types';

interface AtlasLeftFilterPanelProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  filters: AtlasAdvancedFilterState;
  onChangeFilters: React.Dispatch<React.SetStateAction<AtlasAdvancedFilterState>>;
  onResetFilters: () => void;
  availablePredicates: string[];
  documents: Document[];
  availableCommunities: KnowledgeCommunityRecord[];
  yearBounds: { min: number; max: number };
  bookmarks: AtlasBookmark[];
  isBookmarkStale: (bm: AtlasBookmark) => boolean;
  onSaveBookmark: (name: string, notes: string) => void;
  onApplyBookmark: (bookmark: AtlasBookmark) => void;
  onRenameBookmark: (id: string, name: string) => void;
  onDeleteBookmark: (id: string) => void;
  activeTab: 'filters' | 'bookmarks';
  onTabChange: (tab: 'filters' | 'bookmarks') => void;
}

const ENTITY_TYPE_LABELS: Array<{ type: EntityType; label: string; dotColor: string }> = [
  { type: 'PERSON', label: 'People', dotColor: '#3B82F6' },
  { type: 'ORGANIZATION', label: 'Organizations', dotColor: '#10B981' },
  { type: 'PROJECT', label: 'Projects', dotColor: '#8B5CF6' },
  { type: 'TECHNOLOGY', label: 'Technologies', dotColor: '#06B6D4' },
  { type: 'LOCATION', label: 'Locations', dotColor: '#F59E0B' },
  { type: 'PUBLICATION', label: 'Publications', dotColor: '#D97757' },
  { type: 'CONCEPT', label: 'Concepts', dotColor: '#94A3B8' },
];

export const AtlasLeftFilterPanel: React.FC<AtlasLeftFilterPanelProps> = ({
  isOpen,
  onToggleOpen,
  filters,
  onChangeFilters,
  onResetFilters,
  availablePredicates,
  documents,
  availableCommunities,
  yearBounds,
  bookmarks,
  isBookmarkStale,
  onSaveBookmark,
  onApplyBookmark,
  onRenameBookmark,
  onDeleteBookmark,
  activeTab,
  onTabChange,
}) => {
  const [bookmarkName, setBookmarkName] = useState('');
  const [bookmarkNotes, setBookmarkNotes] = useState('');
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [editingBookmarkName, setEditingBookmarkName] = useState('');

  const activeChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onClear: () => void }> = [];

    const disabledTypes = ENTITY_TYPE_LABELS.filter((item) => !filters.entityTypes[item.type]);
    if (disabledTypes.length > 0) {
      chips.push({
        id: 'types',
        label: `Hiding ${disabledTypes.length} type${disabledTypes.length === 1 ? '' : 's'}`,
        onClear: () =>
          onChangeFilters((prev) => ({
            ...prev,
            entityTypes: {
              PERSON: true,
              ORGANIZATION: true,
              PROJECT: true,
              TECHNOLOGY: true,
              LOCATION: true,
              PUBLICATION: true,
              CONCEPT: true,
            },
          })),
      });
    }

    filters.selectedPredicates.forEach((pred) => {
      chips.push({
        id: `pred_${pred}`,
        label: `Predicate: ${pred}`,
        onClear: () =>
          onChangeFilters((prev) => ({
            ...prev,
            selectedPredicates: prev.selectedPredicates.filter((p) => p !== pred),
          })),
      });
    });

    filters.selectedDocumentIds.forEach((docId) => {
      const doc = documents.find((d) => d.id === docId);
      chips.push({
        id: `doc_${docId}`,
        label: `Source: ${doc?.title || docId}`,
        onClear: () =>
          onChangeFilters((prev) => ({
            ...prev,
            selectedDocumentIds: prev.selectedDocumentIds.filter((id) => id !== docId),
          })),
      });
    });

    if (filters.dateFromYear !== null && filters.dateFromYear !== undefined || filters.dateToYear !== null && filters.dateToYear !== undefined) {
      chips.push({
        id: 'years',
        label: `Years: ${filters.dateFromYear ?? yearBounds.min}-${filters.dateToYear ?? yearBounds.max}`,
        onClear: () =>
          onChangeFilters((prev) => ({
            ...prev,
            dateFromYear: null,
            dateToYear: null,
          })),
      });
    }

    if (filters.eligibility !== 'ALL') {
      chips.push({
        id: 'eligibility',
        label: `Eligibility: ${filters.eligibility}`,
        onClear: () => onChangeFilters((prev) => ({ ...prev, eligibility: 'ALL' })),
      });
    }

    if (filters.polarity !== 'ALL') {
      chips.push({
        id: 'polarity',
        label: `Polarity: ${filters.polarity}`,
        onClear: () => onChangeFilters((prev) => ({ ...prev, polarity: 'ALL' })),
      });
    }

    if (filters.modality !== 'ALL') {
      chips.push({
        id: 'modality',
        label: `Modality: ${filters.modality}`,
        onClear: () => onChangeFilters((prev) => ({ ...prev, modality: 'ALL' })),
      });
    }

    if (filters.conflictOnly) {
      chips.push({
        id: 'conflict',
        label: 'Conflicts only',
        onClear: () => onChangeFilters((prev) => ({ ...prev, conflictOnly: false })),
      });
    }

    if (filters.communityId) {
      chips.push({
        id: 'community',
        label: `Cluster: ${filters.communityId}`,
        onClear: () => onChangeFilters((prev) => ({ ...prev, communityId: null })),
      });
    }

    if (!filters.includeUndated) {
      chips.push({
        id: 'undated',
        label: 'Dated claims only',
        onClear: () => onChangeFilters((prev) => ({ ...prev, includeUndated: true })),
      });
    }

    return chips;
  }, [filters, documents, onChangeFilters, yearBounds.min, yearBounds.max]);

  if (!isOpen) {
    return (
      <div className="w-11 shrink-0 border-r border-[#343430] bg-[#181816] flex flex-col items-center py-3 gap-2">
        <button
          onClick={() => {
            onTabChange('filters');
            onToggleOpen();
          }}
          className={`p-2 rounded-lg transition-colors relative ${
            activeChips.length > 0
              ? 'bg-[#D97757]/15 text-[#D97757] border border-[#D97757]/30'
              : 'text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422]'
          }`}
          title="Open Filters"
        >
          <Filter className="w-4 h-4" />
          {activeChips.length > 0 && (
            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#D97757] text-[#141413] text-[9px] font-bold flex items-center justify-center">
              {activeChips.length}
            </span>
          )}
        </button>
        <button
          onClick={() => {
            onTabChange('bookmarks');
            onToggleOpen();
          }}
          className="p-2 rounded-lg text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors relative"
          title="Open Saved Views & Bookmarks"
        >
          <Bookmark className="w-4 h-4" />
          {bookmarks.length > 0 && (
            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#2A2A27] border border-[#343430] text-[#F0EEE6] text-[9px] font-mono flex items-center justify-center">
              {bookmarks.length}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <aside className="w-[290px] shrink-0 border-r border-[#343430] bg-[#181816] flex flex-col h-full overflow-hidden">
      {/* Header & Tabs */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#343430] bg-[#1B1B19]">
        <div className="flex items-center gap-1 bg-[#141413] p-0.5 rounded-lg border border-[#343430]">
          <button
            onClick={() => onTabChange('filters')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
              activeTab === 'filters'
                ? 'bg-[#242422] text-[#F0EEE6]'
                : 'text-[#8C8A82] hover:text-[#F0EEE6]'
            }`}
          >
            <Filter className="w-3 h-3" />
            <span>Filters</span>
            {activeChips.length > 0 && (
              <span className="px-1 py-0.2 rounded bg-[#D97757]/20 text-[#D97757] text-[10px] font-mono">
                {activeChips.length}
              </span>
            )}
          </button>
          <button
            onClick={() => onTabChange('bookmarks')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
              activeTab === 'bookmarks'
                ? 'bg-[#242422] text-[#F0EEE6]'
                : 'text-[#8C8A82] hover:text-[#F0EEE6]'
            }`}
          >
            <Bookmark className="w-3 h-3" />
            <span>Bookmarks</span>
            {bookmarks.length > 0 && (
              <span className="text-[10px] font-mono text-[#A6A59F]">({bookmarks.length})</span>
            )}
          </button>
        </div>
        <button
          onClick={onToggleOpen}
          className="p-1 rounded-md text-[#8C8A82] hover:text-[#F0EEE6] hover:bg-[#242422]"
          title="Collapse sidebar"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {activeTab === 'filters' ? (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {/* Visual-vs-Counterfactual boundary notice */}
          <div className="p-2.5 rounded-lg border border-[#343430] bg-[#1E1E1C] text-[11px] text-[#A6A59F] leading-relaxed">
            <span className="text-[#F0EEE6] font-medium">Canvas Display Filters:</span> Visually hide elements here without altering underlying repository evidence or counterfactual exclusion tests.
          </div>

          {/* Active Filter Chips */}
          {activeChips.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                  Active Filters
                </span>
                <button
                  onClick={onResetFilters}
                  className="text-[11px] text-[#D97757] hover:underline flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeChips.map((chip) => (
                  <button
                    key={chip.id}
                    onClick={chip.onClear}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#D97757]/15 border border-[#D97757]/30 text-[10px] text-[#F0EEE6] hover:bg-[#D97757]/25 transition-colors"
                  >
                    <span className="truncate max-w-[180px]">{chip.label}</span>
                    <X className="w-2.5 h-2.5 text-[#D97757]" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Entity Types */}
          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
              Entity Types
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ENTITY_TYPE_LABELS.map(({ type, label, dotColor }) => {
                const enabled = filters.entityTypes[type];
                return (
                  <button
                    key={type}
                    onClick={() =>
                      onChangeFilters((prev) => ({
                        ...prev,
                        entityTypes: {
                          ...prev.entityTypes,
                          [type]: !prev.entityTypes[type],
                        },
                      }))
                    }
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] border transition-colors ${
                      enabled
                        ? 'bg-[#242422] border-[#454540] text-[#F0EEE6]'
                        : 'bg-[#141413] border-[#2A2A27] text-[#6E6C65] opacity-70'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: enabled ? dotColor : '#52524E' }}
                    />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Evidence Eligibility & Conflict */}
          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
              Evidence &amp; Conflict Status
            </div>
            <select
              value={filters.eligibility}
              onChange={(e) =>
                onChangeFilters((prev) => ({
                  ...prev,
                  eligibility: e.target.value as AtlasAdvancedFilterState['eligibility'],
                }))
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
            >
              <option value="ALL">All eligibility tiers</option>
              <option value="eligible_only">Verified &amp; Eligible only</option>
              <option value="uncertain_or_ineligible">Uncertain / Insufficient only</option>
            </select>

            <label className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-[#141413] border border-[#343430] cursor-pointer">
              <span className="flex items-center gap-1.5 text-[12px] text-[#E6E4DC]">
                <ShieldAlert className="w-3.5 h-3.5 text-[#F43F5E]" />
                <span>Conflicting claims only</span>
              </span>
              <input
                type="checkbox"
                checked={filters.conflictOnly}
                onChange={(e) =>
                  onChangeFilters((prev) => ({ ...prev, conflictOnly: e.target.checked }))
                }
                className="accent-[#D97757]"
              />
            </label>
          </div>

          {/* Polarity & Modality */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-[#8C8A82]">Polarity</span>
              <select
                value={filters.polarity}
                onChange={(e) =>
                  onChangeFilters((prev) => ({
                    ...prev,
                    polarity: e.target.value as AtlasAdvancedFilterState['polarity'],
                  }))
                }
                className="w-full px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11px] text-[#F0EEE6]"
              >
                <option value="ALL">Any</option>
                <option value="affirmed">Affirmed</option>
                <option value="negated">Negated</option>
              </select>
            </div>
            <div className="space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-[#8C8A82]">Modality</span>
              <select
                value={filters.modality}
                onChange={(e) =>
                  onChangeFilters((prev) => ({
                    ...prev,
                    modality: e.target.value as AtlasAdvancedFilterState['modality'],
                  }))
                }
                className="w-full px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11px] text-[#F0EEE6]"
              >
                <option value="ALL">Any</option>
                <option value="certain">Certain</option>
                <option value="uncertain">Uncertain</option>
                <option value="attributed">Attributed</option>
              </select>
            </div>
          </div>

          {/* Temporal Window Slider */}
          <div className="space-y-2 p-2.5 rounded-lg bg-[#141413] border border-[#343430]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 font-medium text-[#E6E4DC]">
                <CalendarClock className="w-3.5 h-3.5 text-[#D97757]" />
                <span>Temporal Window</span>
              </span>
              <span className="font-mono text-[#A6A59F]">
                {filters.dateFromYear ?? yearBounds.min}–{filters.dateToYear ?? yearBounds.max}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-[#8C8A82] space-y-1">
                <span>From Year</span>
                <input
                  type="range"
                  min={yearBounds.min}
                  max={yearBounds.max}
                  value={filters.dateFromYear ?? yearBounds.min}
                  onChange={(e) => {
                    const yr = Number(e.target.value);
                    onChangeFilters((prev) => ({
                      ...prev,
                      dateFromYear: yr <= yearBounds.min ? null : yr,
                    }));
                  }}
                  className="w-full accent-[#D97757]"
                />
              </label>
              <label className="text-[10px] text-[#8C8A82] space-y-1">
                <span>To Year</span>
                <input
                  type="range"
                  min={yearBounds.min}
                  max={yearBounds.max}
                  value={filters.dateToYear ?? yearBounds.max}
                  onChange={(e) => {
                    const yr = Number(e.target.value);
                    onChangeFilters((prev) => ({
                      ...prev,
                      dateToYear: yr >= yearBounds.max ? null : yr,
                    }));
                  }}
                  className="w-full accent-[#D97757]"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-[#B0AEA6] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={filters.includeUndated}
                onChange={(e) =>
                  onChangeFilters((prev) => ({ ...prev, includeUndated: e.target.checked }))
                }
                className="accent-[#D97757]"
              />
              <span>Include claims without explicit dates</span>
            </label>
          </div>

          {/* Community Cluster Filter */}
          {availableCommunities.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                Knowledge Community
              </span>
              <select
                value={filters.communityId || ''}
                onChange={(e) =>
                  onChangeFilters((prev) => ({
                    ...prev,
                    communityId: e.target.value || null,
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6]"
              >
                <option value="">All communities ({availableCommunities.length})</option>
                {availableCommunities.map((comm) => (
                  <option key={comm.community_id} value={comm.community_id}>
                    {comm.label || comm.community_id} ({comm.member_entities.length} entities)
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Predicate Filter */}
          {availablePredicates.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                Predicates ({availablePredicates.length})
              </span>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {availablePredicates.map((pred) => {
                  const selected = filters.selectedPredicates.includes(pred);
                  return (
                    <button
                      key={pred}
                      onClick={() =>
                        onChangeFilters((prev) => ({
                          ...prev,
                          selectedPredicates: selected
                            ? prev.selectedPredicates.filter((p) => p !== pred)
                            : [...prev.selectedPredicates, pred],
                        }))
                      }
                      className={`w-full text-left px-2 py-1 rounded text-[11px] font-mono truncate border transition-colors ${
                        selected
                          ? 'bg-[#D97757]/15 border-[#D97757]/40 text-[#F0EEE6]'
                          : 'bg-[#141413] border-[#2C2C28] text-[#A6A59F] hover:text-[#F0EEE6]'
                      }`}
                    >
                      {pred}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Source Documents */}
          {documents.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                Source Documents ({documents.length})
              </span>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {documents.map((doc) => {
                  const selected = filters.selectedDocumentIds.includes(doc.id);
                  return (
                    <button
                      key={doc.id}
                      onClick={() =>
                        onChangeFilters((prev) => ({
                          ...prev,
                          selectedDocumentIds: selected
                            ? prev.selectedDocumentIds.filter((id) => id !== doc.id)
                            : [...prev.selectedDocumentIds, doc.id],
                        }))
                      }
                      className={`w-full text-left px-2 py-1 rounded text-[11px] truncate border transition-colors ${
                        selected
                          ? 'bg-[#D97757]/15 border-[#D97757]/40 text-[#F0EEE6]'
                          : 'bg-[#141413] border-[#2C2C28] text-[#A6A59F] hover:text-[#F0EEE6]'
                      }`}
                      title={doc.title || doc.id}
                    >
                      {doc.title || doc.id}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!bookmarkName.trim()) return;
              onSaveBookmark(bookmarkName.trim(), bookmarkNotes.trim());
              setBookmarkName('');
              setBookmarkNotes('');
            }}
            className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2"
          >
            <div className="text-[11px] font-medium text-[#F0EEE6] flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Save Current Atlas View</span>
            </div>
            <input
              type="text"
              value={bookmarkName}
              onChange={(e) => setBookmarkName(e.target.value)}
              placeholder="View title (e.g., Founder conflict)"
              className="w-full px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[12px] text-[#F0EEE6] placeholder-[#6E6C65] focus:outline-none focus:border-[#D97757]"
            />
            <textarea
              value={bookmarkNotes}
              onChange={(e) => setBookmarkNotes(e.target.value)}
              placeholder="Optional analyst note..."
              rows={2}
              className="w-full px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[11px] text-[#F0EEE6] placeholder-[#6E6C65] focus:outline-none focus:border-[#D97757]"
            />
            <button
              type="submit"
              disabled={!bookmarkName.trim()}
              className="w-full py-1.5 rounded-md bg-[#D97757] hover:bg-[#e18566] disabled:opacity-40 text-[#141413] text-[11px] font-semibold transition-colors"
            >
              Bookmark View
            </button>
          </form>

          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
              Saved Views ({bookmarks.length})
            </div>
            {bookmarks.length === 0 ? (
              <p className="text-[11px] text-[#7E7C75] leading-relaxed">
                No bookmarked Atlas views in this workspace yet. Capture a lens, filter set, or comparison above.
              </p>
            ) : (
              bookmarks.map((bm) => {
                const isStale = isBookmarkStale(bm);
                const isEditing = editingBookmarkId === bm.id;

                return (
                  <div
                    key={bm.id}
                    className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] space-y-2"
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingBookmarkName}
                          onChange={(e) => setEditingBookmarkName(e.target.value)}
                          className="flex-1 px-2 py-1 rounded bg-[#1B1B19] border border-[#D97757] text-[11px] text-[#F0EEE6]"
                        />
                        <button
                          onClick={() => {
                            if (editingBookmarkName.trim()) {
                              onRenameBookmark(bm.id, editingBookmarkName.trim());
                            }
                            setEditingBookmarkId(null);
                          }}
                          className="px-2 py-1 rounded bg-[#D97757] text-[#141413] text-[10px] font-semibold"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium text-[#F0EEE6] truncate">
                            {bm.name}
                          </div>
                          <div className="text-[10px] font-mono text-[#8C8A82] mt-0.5">
                            {bm.mode} · {bm.lens}
                          </div>
                        </div>
                        {isStale && (
                          <span
                            className="px-1.5 py-0.5 rounded bg-[#E3B065]/15 border border-[#E3B065]/30 text-[#E3B065] text-[9px] shrink-0"
                            title="Knowledge graph revision changed since this view was saved"
                          >
                            Revision changed
                          </span>
                        )}
                      </div>
                    )}

                    {bm.notes && (
                      <p className="text-[11px] text-[#A6A59F] leading-snug">{bm.notes}</p>
                    )}

                    <div className="flex items-center justify-between pt-1 border-t border-[#2A2A27]">
                      <button
                        onClick={() => onApplyBookmark(bm)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#D97757] hover:underline"
                      >
                        <FolderOpen className="w-3 h-3" />
                        <span>Reopen</span>
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            setEditingBookmarkId(bm.id);
                            setEditingBookmarkName(bm.name);
                          }}
                          className="p-1 rounded text-[#8C8A82] hover:text-[#F0EEE6]"
                          title="Rename bookmark"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => onDeleteBookmark(bm.id)}
                          className="p-1 rounded text-[#8C8A82] hover:text-[#F43F5E]"
                          title="Delete bookmark"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
