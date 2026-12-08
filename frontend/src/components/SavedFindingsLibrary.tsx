import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckSquare,
  Download,
  ExternalLink,
  Folder,
  FolderPlus,
  History,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  InvestigationCollection,
  ResearchTaskPriority,
  ResearchTaskStatus,
  UnifiedSavedItem,
  UnifiedSavedItemType,
} from '../types';
import { useNoesis } from '../context/NoesisContext';
import { buildCollectionBriefingMarkdown, useCanvasBoards } from '../hooks/useCanvasBoards';
import { useHypotheses } from '../hooks/useHypotheses';
import { useCollectionsTasksJournal } from '../hooks/useCollectionsTasksJournal';
import { useSavedIntelligence } from '../hooks/useSavedIntelligence';

const ITEM_TYPE_TABS: Array<{ id: 'all' | UnifiedSavedItemType; label: string }> = [
  { id: 'all', label: 'All Saved' },
  { id: 'finding', label: 'Findings' },
  { id: 'discovery', label: 'Discoveries' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'experiment', label: 'Experiments' },
  { id: 'hypothesis', label: 'Hypotheses' },
  { id: 'bookmark', label: 'Bookmarks' },
  { id: 'conflict_review', label: 'Conflicts' },
  { id: 'canvas', label: 'Canvas Boards' },
];

export const SavedFindingsLibrary: React.FC = () => {
  const {
    activeWorkspaceId,
    health,
    entities,
    claims,
    documents,
    savedDiscoveries,
    setActiveTab,
    launchInvestigation,
    exploreInAtlas,
    challengeInStressLab,
    setSelectedBoardId,
    setSelectedHypothesisId,
    openAddToCanvasModal,
  } = useNoesis();

  const currentRev = health?.graph_revision || '';
  const { boards } = useCanvasBoards(activeWorkspaceId || 'demo-synthetic', currentRev);
  const { hypotheses, evaluateHypothesis } = useHypotheses(
    activeWorkspaceId || 'demo-synthetic',
    currentRev
  );
  const {
    collections,
    tasks,
    journalEntries,
    storageError: ctjStorageError,
    createCollection,
    updateCollection,
    deleteCollection,
    toggleItemInCollection,
    createTask,
    updateTask,
    deleteTask,
    addManualJournalNote,
  } = useCollectionsTasksJournal(activeWorkspaceId || 'demo-synthetic');

  const {
    items,
    storageError: libStorageError,
    checkItemStaleness,
    updateItemMeta,
    removeSavedItem,
  } = useSavedIntelligence({
    workspaceId: activeWorkspaceId || 'demo-synthetic',
    currentRevision: currentRev,
    savedDiscoveries,
    hypotheses,
    boards,
    entities,
    claims,
    documents,
  });

  const [section, setSection] = useState<'library' | 'collections' | 'tasks' | 'journal'>('library');
  const [typeFilter, setTypeFilter] = useState<'all' | UnifiedSavedItemType>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<'updated' | 'created' | 'title' | 'type'>('updated');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);

  // Create collection state
  const [newColTitle, setNewColTitle] = useState('');
  const [newColDesc, setNewColDesc] = useState('');
  const [newColTags, setNewColTags] = useState('');

  // Create task state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskPriority, setTaskPriority] = useState<ResearchTaskPriority>('Medium');
  const [taskDue, setTaskDue] = useState('');
  const [taskStatusFilter, setTaskStatusFilter] = useState<'ALL' | ResearchTaskStatus>('ALL');

  // Journal entry state
  const [journalText, setJournalText] = useState('');
  const [journalDetail, setJournalDetail] = useState('');

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((item) => {
        if (typeFilter !== 'all' && item.item_type !== typeFilter) return false;
        if (collectionFilter !== 'ALL') {
          const col = collections.find((c) => c.collection_id === collectionFilter);
          if (!col || !col.saved_item_ids.includes(item.item_id)) return false;
        }
        if (q) {
          const hit =
            item.title.toLowerCase().includes(q) ||
            item.description.toLowerCase().includes(q) ||
            item.analyst_notes.toLowerCase().includes(q) ||
            item.tags.some((t) => t.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'type') return a.item_type.localeCompare(b.item_type);
        if (sortBy === 'created') {
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        }
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      });
  }, [items, typeFilter, collectionFilter, collections, searchQuery, sortBy]);

  const selectedItem: UnifiedSavedItem | null = useMemo(
    () =>
      filteredItems.find((i) => i.item_id === selectedItemId) || filteredItems[0] || null,
    [filteredItems, selectedItemId]
  );

  const activeCollection: InvestigationCollection | null = useMemo(
    () =>
      collections.find((c) => c.collection_id === selectedCollectionId) || collections[0] || null,
    [collections, selectedCollectionId]
  );

  const handleOpenOriginalModule = (item: UnifiedSavedItem, recompute: boolean = false) => {
    if (item.item_type === 'finding') {
      launchInvestigation(item.original_result.question, { autoExecute: recompute });
    } else if (item.item_type === 'discovery') {
      setActiveTab('discoveries');
    } else if (item.item_type === 'bookmark') {
      exploreInAtlas({
        entityId: item.original_result.selectedEntityId || undefined,
        lens: item.original_result.lens,
        mode: item.original_result.mode,
      });
    } else if (item.item_type === 'experiment') {
      challengeInStressLab({
        id: item.original_result.experimentId,
        title: item.original_result.title,
        question: item.original_result.originalQuestion,
        plan: item.original_result.plan,
        targetEntityId: item.original_result.targetEntityId,
        targetName: item.original_result.targetName,
        sourceModule: 'saved_findings',
      });
    } else if (item.item_type === 'conflict_review') {
      setActiveTab('radar');
    } else if (item.item_type === 'hypothesis') {
      if (recompute) {
        void evaluateHypothesis(item.original_result);
      }
      setSelectedHypothesisId(item.item_id);
      setActiveTab('hypotheses');
    } else if (item.item_type === 'canvas') {
      setSelectedBoardId(item.item_id);
      setActiveTab('canvas');
    } else if (item.item_type === 'evidence') {
      setActiveTab('vault');
    }
  };

  const storageError = libStorageError || ctjStorageError;

  return (
    <div className="w-full h-full flex flex-col bg-[#141413] text-[#F0EEE6] overflow-hidden">
      {/* Header */}
      <header className="px-4 py-2.5 border-b border-[#343430] bg-[#181816] flex flex-wrap items-center gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#D97757]/15 border border-[#D97757]/35 flex items-center justify-center text-[#D97757]">
            <Bookmark className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-[13.5px] font-semibold">Saved Intelligence &amp; Research Operations</h2>
            <p className="text-[10.5px] text-[#8C8A82]">
              Unified findings library · Collections · Research tasks · Investigation journal
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-[#141413] p-0.5 rounded-lg border border-[#343430] ml-2">
          {[
            { id: 'library', label: `Saved Library (${items.length})`, icon: Bookmark },
            { id: 'collections', label: `Collections (${collections.length})`, icon: Folder },
            { id: 'tasks', label: `Research Tasks (${tasks.length})`, icon: CheckSquare },
            { id: 'journal', label: `Journal (${journalEntries.length})`, icon: History },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id as any)}
                className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium flex items-center gap-1.5 ${
                  section === tab.id ? 'bg-[#D97757] text-[#141413]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {storageError && (
        <div className="px-4 py-2 bg-[#F43F5E]/15 border-b border-[#F43F5E]/40 text-[12px] text-[#FDA4AF] flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4" />
          <span>{storageError}</span>
        </div>
      )}

      {/* SECTION 1: SAVED LIBRARY */}
      {section === 'library' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Filter Bar */}
          <div className="px-4 py-2.5 border-b border-[#343430] bg-[#161614] flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-[180px] max-w-[260px]">
              <Search className="w-3.5 h-3.5 text-[#7E7C75] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search saved items, tags, notes..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {ITEM_TYPE_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTypeFilter(t.id)}
                  className={`px-2 py-1 rounded text-[11px] border ${
                    typeFilter === t.id
                      ? 'bg-[#D97757]/15 border-[#D97757] text-[#F0EEE6]'
                      : 'bg-[#141413] border-[#343430] text-[#A6A59F]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by collection"
              value={collectionFilter}
              onChange={(e) => setCollectionFilter(e.target.value)}
              className="px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11.5px]"
            >
              <option value="ALL">All collections</option>
              {collections.map((c) => (
                <option key={c.collection_id} value={c.collection_id}>
                  {c.title}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort saved items"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11.5px]"
            >
              <option value="updated">Sort: Recently Updated</option>
              <option value="created">Sort: Created Date</option>
              <option value="title">Sort: Title A-Z</option>
              <option value="type">Sort: Item Type</option>
            </select>
          </div>

          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* List */}
            <div className="w-[380px] shrink-0 border-r border-[#343430] bg-[#181816] overflow-y-auto p-3 space-y-2">
              {filteredItems.length === 0 ? (
                <div className="p-4 text-[12px] text-[#8C8A82]">
                  No saved items match the active filter. Save findings from Investigation, Discoveries, Atlas, Conflict Radar, Stress Lab, or create Hypotheses and Canvas Boards.
                </div>
              ) : (
                filteredItems.map((item) => {
                  const staleness = checkItemStaleness(item);
                  const active = selectedItem?.item_id === item.item_id;
                  return (
                    <button
                      key={item.item_id}
                      type="button"
                      onClick={() => setSelectedItemId(item.item_id)}
                      className={`w-full text-left p-3 rounded-lg border space-y-1.5 ${
                        active
                          ? 'border-[#D97757] bg-[#D97757]/10'
                          : 'border-[#343430] bg-[#141413] hover:border-[#494842]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                        <span className="px-1.5 py-0.5 rounded bg-[#242422] text-[#D97757]">
                          {item.origin_module}
                        </span>
                        {staleness.isStale && (
                          <span className="px-1.5 py-0.5 rounded bg-[#E3B065]/15 text-[#FDE68A]">
                            Historical rev
                          </span>
                        )}
                      </div>
                      <div className="text-[12.5px] font-semibold text-[#F0EEE6] line-clamp-1">
                        {item.title}
                      </div>
                      <p className="text-[11px] text-[#A6A59F] line-clamp-2">{item.description}</p>
                    </button>
                  );
                })
              )}
            </div>

            {/* Detail Inspector */}
            <main className="flex-1 overflow-y-auto p-5 bg-[#141413]">
              {!selectedItem ? (
                <div className="h-full flex items-center justify-center text-[13px] text-[#8C8A82]">
                  Select a saved intelligence item to inspect details, organize collections, or reopen its module.
                </div>
              ) : (
                (() => {
                  const staleness = checkItemStaleness(selectedItem);
                  return (
                    <div className="max-w-3xl space-y-4">
                      <div className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1 flex-1 min-w-[200px]">
                            <div className="text-[10.5px] font-mono text-[#D97757] uppercase">
                              {selectedItem.origin_module} · v{selectedItem.schema_version}
                            </div>
                            <input
                              type="text"
                              aria-label="Rename saved item"
                              value={selectedItem.title}
                              onChange={(e) =>
                                updateItemMeta(selectedItem.item_id, { title: e.target.value })
                              }
                              className="w-full px-2.5 py-1 rounded bg-[#141413] border border-[#343430] text-[15px] font-semibold"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={!staleness.canReopen}
                              onClick={() => handleOpenOriginalModule(selectedItem, false)}
                              className="px-3 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#e18566] disabled:opacity-40 text-[#141413] text-[12px] font-semibold flex items-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open Module</span>
                            </button>
                            {(selectedItem.item_type === 'finding' ||
                              selectedItem.item_type === 'hypothesis' ||
                              selectedItem.item_type === 'experiment') && (
                              <button
                                type="button"
                                onClick={() => handleOpenOriginalModule(selectedItem, true)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#242422] hover:bg-[#30302C] border border-[#343430] text-[12px] flex items-center gap-1.5"
                              >
                                <RefreshCw className="w-3.5 h-3.5 text-[#5E9E7C]" />
                                <span>Recompute</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                openAddToCanvasModal({
                                  nodeType:
                                    selectedItem.item_type === 'hypothesis'
                                      ? 'HYPOTHESIS'
                                      : selectedItem.item_type === 'discovery'
                                      ? 'DISCOVERY'
                                      : selectedItem.item_type === 'experiment'
                                      ? 'EXPERIMENT'
                                      : 'FINDING',
                                  title: selectedItem.title,
                                  subtitle: selectedItem.description,
                                  referenceId: selectedItem.item_id,
                                  entityIds: selectedItem.referenced_entity_ids,
                                  claimIds: selectedItem.referenced_claim_ids,
                                  evidenceIds: selectedItem.referenced_evidence_ids,
                                  documentIds: selectedItem.referenced_document_ids,
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-[#242422] border border-[#343430] text-[12px] flex items-center gap-1.5"
                            >
                              <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
                              <span>Add to Canvas</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                removeSavedItem(selectedItem.item_id, selectedItem.item_type)
                              }
                              title="Remove from library"
                              className="p-1.5 rounded-lg border border-[#343430] text-[#8C8A82] hover:text-[#FDA4AF]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {staleness.isStale && (
                          <div className="p-2.5 rounded-lg border border-[#E3B065]/40 bg-[#E3B065]/10 text-[11.5px] text-[#FDE68A]">
                            <strong>Historical Result Indicator:</strong> {staleness.reason}
                          </div>
                        )}

                        <p className="text-[12.5px] text-[#D6D4CC] leading-relaxed">
                          {selectedItem.description}
                        </p>
                      </div>

                      <div className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-3">
                        <div>
                          <label className="text-[10.5px] uppercase text-[#8C8A82]">
                            Tags (comma-separated)
                          </label>
                          <input
                            type="text"
                            value={selectedItem.tags.join(', ')}
                            onChange={(e) =>
                              updateItemMeta(selectedItem.item_id, {
                                tags: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="w-full mt-1 px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                          />
                        </div>

                        <div>
                          <label className="text-[10.5px] uppercase text-[#8C8A82]">
                            Analyst Notes
                          </label>
                          <textarea
                            rows={3}
                            value={selectedItem.analyst_notes}
                            onChange={(e) =>
                              updateItemMeta(selectedItem.item_id, { analyst_notes: e.target.value })
                            }
                            placeholder="Record interpretation caveats or review notes..."
                            className="w-full mt-1 px-2.5 py-2 rounded bg-[#141413] border border-[#343430] text-[12px]"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-[10.5px] uppercase text-[#8C8A82]">
                            Collections
                          </label>
                          {collections.length === 0 ? (
                            <p className="text-[11.5px] text-[#7E7C75]">
                              Create a Collection in the Collections tab to group saved intelligence.
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {collections.map((c) => {
                                const member = c.saved_item_ids.includes(selectedItem.item_id);
                                return (
                                  <button
                                    key={c.collection_id}
                                    type="button"
                                    onClick={() =>
                                      toggleItemInCollection(c.collection_id, selectedItem.item_id)
                                    }
                                    className={`px-2.5 py-1 rounded-md border text-[11px] ${
                                      member
                                        ? 'bg-[#D97757]/15 border-[#D97757] text-[#F0EEE6]'
                                        : 'bg-[#141413] border-[#343430] text-[#8C8A82]'
                                    }`}
                                  >
                                    {member ? `✓ ${c.title}` : `+ ${c.title}`}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()
              )}
            </main>
          </div>
        </div>
      )}

      {/* SECTION 2: INVESTIGATION COLLECTIONS */}
      {section === 'collections' && (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <aside className="w-[320px] shrink-0 border-r border-[#343430] bg-[#181816] flex flex-col overflow-hidden">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newColTitle.trim()) return;
                const col = createCollection({
                  title: newColTitle,
                  description: newColDesc,
                  tags: newColTags
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
                });
                setSelectedCollectionId(col.collection_id);
                setNewColTitle('');
                setNewColDesc('');
                setNewColTags('');
              }}
              className="p-3 border-b border-[#343430] space-y-2"
            >
              <div className="text-[11px] font-semibold flex items-center gap-1.5 text-[#F0EEE6]">
                <FolderPlus className="w-3.5 h-3.5 text-[#D97757]" />
                <span>New Collection</span>
              </div>
              <input
                type="text"
                aria-label="New collection title"
                value={newColTitle}
                onChange={(e) => setNewColTitle(e.target.value)}
                placeholder="e.g., AI Technologies / Critical Sources"
                className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
              />
              <input
                type="text"
                value={newColDesc}
                onChange={(e) => setNewColDesc(e.target.value)}
                placeholder="Collection description..."
                className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[11.5px]"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newColTags}
                  onChange={(e) => setNewColTags(e.target.value)}
                  placeholder="Tags (comma-separated)"
                  className="flex-1 min-w-0 px-2.5 py-1 rounded bg-[#141413] border border-[#343430] text-[11px]"
                />
                <button
                  type="submit"
                  className="px-3 py-1 rounded bg-[#D97757] text-[#141413] text-[11.5px] font-semibold"
                >
                  Create
                </button>
              </div>
            </form>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {collections.length === 0 ? (
                <div className="text-[12px] text-[#8C8A82] p-3">
                  No investigation collections created yet.
                </div>
              ) : (
                collections.map((c) => (
                  <button
                    key={c.collection_id}
                    type="button"
                    onClick={() => setSelectedCollectionId(c.collection_id)}
                    className={`w-full text-left p-3 rounded-lg border space-y-1 ${
                      activeCollection?.collection_id === c.collection_id
                        ? 'border-[#D97757] bg-[#D97757]/10'
                        : 'border-[#343430] bg-[#141413]'
                    }`}
                  >
                    <div className="text-[12.5px] font-semibold text-[#F0EEE6]">{c.title}</div>
                    <div className="text-[11px] text-[#8C8A82]">
                      {c.saved_item_ids.length} item(s) · {c.associated_board_ids.length} board(s)
                    </div>
                  </button>
                ))
              )}
            </div>
          </aside>

          <main className="flex-1 overflow-y-auto p-5">
            {!activeCollection ? (
              <div className="h-full flex items-center justify-center text-[13px] text-[#8C8A82]">
                Create or select a collection to organize findings, hypotheses, and Canvas boards.
              </div>
            ) : (
              (() => {
                const colItems = items.filter((it) =>
                  activeCollection.saved_item_ids.includes(it.item_id)
                );
                const briefingMd = buildCollectionBriefingMarkdown({
                  title: activeCollection.title,
                  description: activeCollection.description,
                  items: colItems,
                  hypotheses: hypotheses.filter((h) =>
                    activeCollection.associated_hypothesis_ids.includes(h.hypothesis_id)
                  ),
                  tasks,
                });
                return (
                  <div className="max-w-3xl space-y-4">
                    <div className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 flex-1">
                          <input
                            type="text"
                            value={activeCollection.title}
                            onChange={(e) =>
                              updateCollection(activeCollection.collection_id, {
                                title: e.target.value,
                              })
                            }
                            className="w-full px-2.5 py-1 rounded bg-[#141413] border border-[#343430] text-[15px] font-semibold"
                          />
                          <textarea
                            rows={2}
                            value={activeCollection.description}
                            onChange={(e) =>
                              updateCollection(activeCollection.collection_id, {
                                description: e.target.value,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const blob = new Blob([briefingMd], { type: 'text/markdown' });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `${activeCollection.collection_id}-briefing.md`;
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                            className="px-2.5 py-1.5 rounded bg-[#242422] border border-[#343430] text-[11.5px] flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5 text-[#D97757]" />
                            <span>Export Briefing</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteCollection(activeCollection.collection_id)}
                            className="p-1.5 rounded border border-[#343430] text-[#8C8A82] hover:text-[#FDA4AF]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[10.5px] uppercase text-[#8C8A82]">
                          Collection Items ({colItems.length})
                        </div>
                        {colItems.length === 0 ? (
                          <p className="text-[12px] text-[#7E7C75]">
                            Add items from Saved Library without duplicating underlying records.
                          </p>
                        ) : (
                          colItems.map((it) => (
                            <div
                              key={it.item_id}
                              className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] flex items-center justify-between gap-2 text-[12px]"
                            >
                              <div className="min-w-0">
                                <span className="text-[10px] font-mono text-[#D97757] mr-2">
                                  [{it.origin_module}]
                                </span>
                                <span className="font-medium text-[#F0EEE6]">{it.title}</span>
                              </div>
                              <button
                                type="button"
                                title="Remove from collection (preserves original item)"
                                onClick={() =>
                                  toggleItemInCollection(activeCollection.collection_id, it.item_id)
                                }
                                className="text-[#8C8A82] hover:text-[#FDA4AF]"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-2">
                      <div className="text-[10.5px] uppercase text-[#8C8A82]">
                        Collection Briefing Preview
                      </div>
                      <pre className="p-3 rounded bg-[#141413] border border-[#2C2C28] text-[11px] font-mono text-[#D6D4CC] whitespace-pre-wrap max-h-72 overflow-y-auto">
                        {briefingMd}
                      </pre>
                    </div>
                  </div>
                );
              })()
            )}
          </main>
        </div>
      )}

      {/* SECTION 3: RESEARCH TASKS */}
      {section === 'tasks' && (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="max-w-4xl mx-auto space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!taskTitle.trim()) return;
                createTask({
                  title: taskTitle,
                  description: taskDesc,
                  priority: taskPriority,
                  due_date: taskDue || null,
                });
                setTaskTitle('');
                setTaskDesc('');
                setTaskDue('');
              }}
              className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-3"
            >
              <div className="text-[13px] font-semibold flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#D97757]" />
                <span>Create Research Task</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  type="text"
                  aria-label="Task title"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g., Verify disputed headquarters timeline"
                  className="md:col-span-2 px-3 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12.5px]"
                />
                <div className="flex gap-2">
                  <select
                    aria-label="Task priority"
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as ResearchTaskPriority)}
                    className="flex-1 px-2 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                  <input
                    type="date"
                    aria-label="Due date"
                    value={taskDue}
                    onChange={(e) => setTaskDue(e.target.value)}
                    className="px-2 py-1.5 rounded bg-[#141413] border border-[#343430] text-[11.5px]"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={taskDesc}
                  onChange={(e) => setTaskDesc(e.target.value)}
                  placeholder="Task notes, target entity, or missing source verification..."
                  className="flex-1 px-3 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                />
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded bg-[#D97757] text-[#141413] text-[12px] font-semibold"
                >
                  Create Task
                </button>
              </div>
            </form>

            <div className="flex items-center gap-1.5">
              {(['ALL', 'Open', 'In progress', 'Blocked', 'Completed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setTaskStatusFilter(st)}
                  className={`px-2.5 py-1 rounded text-[11px] border ${
                    taskStatusFilter === st
                      ? 'bg-[#D97757]/15 border-[#D97757] text-[#F0EEE6]'
                      : 'bg-[#181816] border-[#343430] text-[#8C8A82]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              {tasks
                .filter((t) => taskStatusFilter === 'ALL' || t.status === taskStatusFilter)
                .map((t) => (
                  <div
                    key={t.task_id}
                    className="p-3.5 rounded-xl border border-[#343430] bg-[#181816] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1 flex-1 min-w-[220px]">
                      <div className="flex items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-[#242422] font-mono text-[10px] text-[#D97757]">
                          {t.priority}
                        </span>
                        {t.associated_discovery_id && (
                          <span className="px-1.5 py-0.5 rounded bg-[#60A5FA]/15 font-mono text-[10px] text-[#BFDBFE]">
                            Discovery: {t.associated_discovery_id}
                          </span>
                        )}
                        {t.due_date && (
                          <span className="text-[10.5px] font-mono text-[#8C8A82]">
                            Due: {t.due_date}
                          </span>
                        )}
                      </div>
                      <div className="text-[13.5px] font-semibold text-[#F0EEE6]">{t.title}</div>
                      {t.description && (
                        <div className="text-[11.5px] text-[#A6A59F]">{t.description}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`Status for task ${t.title}`}
                        value={t.status}
                        onChange={(e) =>
                          updateTask(t.task_id, { status: e.target.value as ResearchTaskStatus })
                        }
                        className="px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                      >
                        <option value="Open">Open</option>
                        <option value="In progress">In progress</option>
                        <option value="Blocked">Blocked</option>
                        <option value="Completed">Completed</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => deleteTask(t.task_id)}
                        className="p-1.5 rounded border border-[#343430] text-[#8C8A82] hover:text-[#FDA4AF]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: INVESTIGATION JOURNAL */}
      {section === 'journal' && (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="max-w-3xl mx-auto space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!journalText.trim()) return;
                addManualJournalNote({ summary: journalText, detail: journalDetail });
                setJournalText('');
                setJournalDetail('');
              }}
              className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-2.5"
            >
              <div className="text-[13px] font-semibold">Add Manual Journal Entry</div>
              <input
                type="text"
                value={journalText}
                onChange={(e) => setJournalText(e.target.value)}
                placeholder="Summary of analyst observation or decision..."
                className="w-full px-3 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12.5px]"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={journalDetail}
                  onChange={(e) => setJournalDetail(e.target.value)}
                  placeholder="Optional supporting detail..."
                  className="flex-1 px-3 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                />
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded bg-[#D97757] text-[#141413] text-[12px] font-semibold"
                >
                  Record Entry
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {journalEntries.length === 0 ? (
                <div className="p-4 text-[12px] text-[#8C8A82]">
                  No activity recorded yet in this workspace.
                </div>
              ) : (
                journalEntries.map((entry) => (
                  <div
                    key={entry.entry_id}
                    className="p-3 rounded-lg border border-[#343430] bg-[#181816] space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10.5px] font-mono">
                      <span
                        className={
                          entry.kind === 'analyst_note' ? 'text-[#E3B065]' : 'text-[#60A5FA]'
                        }
                      >
                        {entry.kind === 'analyst_note' ? 'Analyst Note' : `System Event (${entry.event_type})`}
                      </span>
                      <span className="text-[#7E7C75]">
                        {new Date(entry.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[12.5px] text-[#F0EEE6]">{entry.summary}</div>
                    {entry.detail && <div className="text-[11px] text-[#A6A59F]">{entry.detail}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
