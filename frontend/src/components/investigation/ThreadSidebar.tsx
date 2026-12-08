import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  FlaskConical,
  GitBranch,
  GitCompare,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { InvestigationThread, SavedFinding } from '../../types';
import { useNoesis } from '../../context/NoesisContext';

interface ThreadSidebarProps {
  threads: InvestigationThread[];
  activeThreadId: string | null;
  savedFindings: SavedFinding[];
  compareSelectedIds: string[];
  isRevisionStale: (rev?: string | null) => boolean;
  onSelectThread: (threadId: string) => void;
  onCreateThread: () => void;
  onRenameThread: (threadId: string, title: string) => void;
  onDuplicateThread: (threadId: string) => void;
  onDeleteThread: (threadId: string) => void;
  onSelectSavedFinding: (finding: SavedFinding) => void;
  onRemoveSavedFinding: (findingId: string) => void;
  onToggleCompareFinding: (findingId: string) => void;
  onOpenCompareModal: () => void;
  onCollapse?: () => void;
}

export const ThreadSidebar: React.FC<ThreadSidebarProps> = ({
  threads,
  activeThreadId,
  savedFindings,
  compareSelectedIds,
  isRevisionStale,
  onSelectThread,
  onCreateThread,
  onRenameThread,
  onDuplicateThread,
  onDeleteThread,
  onSelectSavedFinding,
  onRemoveSavedFinding,
  onToggleCompareFinding,
  onOpenCompareModal,
  onCollapse,
}) => {
  const { challengeInStressLab } = useNoesis();
  const [sidebarTab, setSidebarTab] = useState<'threads' | 'saved'>('threads');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.context.focusedEntityName?.toLowerCase().includes(q) ||
        t.messages.some((m) => m.question.toLowerCase().includes(q))
    );
  }, [threads, searchQuery]);

  const filteredFindings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedFindings;
    return savedFindings.filter(
      (f) =>
        f.title.toLowerCase().includes(q) ||
        f.question.toLowerCase().includes(q) ||
        f.terminalEntities.some((e) => e.toLowerCase().includes(q))
    );
  }, [savedFindings, searchQuery]);

  const beginRename = (t: InvestigationThread, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingThreadId(t.id);
    setEditingTitle(t.title);
  };

  const commitRename = (threadId: string) => {
    if (editingTitle.trim()) {
      onRenameThread(threadId, editingTitle);
    }
    setEditingThreadId(null);
    setEditingTitle('');
  };

  return (
    <aside
      aria-label="Investigation threads and saved findings"
      className="h-full flex flex-col bg-[#1B1B19] border-r border-[#343430] text-[#F0EEE6] select-none overflow-hidden"
    >
      {/* Header + New Thread CTA */}
      <div className="p-3 border-b border-[#343430] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center p-0.5 rounded-lg bg-[#141413] border border-[#343430] text-[11px]">
            <button
              type="button"
              onClick={() => setSidebarTab('threads')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors ${
                sidebarTab === 'threads'
                  ? 'bg-[#242422] text-[#F0EEE6]'
                  : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              <MessageSquare className="w-3 h-3 text-[#D97757]" />
              <span>Threads</span>
              <span className="text-[10px] font-mono text-[#7E7C75]">{threads.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('saved')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors ${
                sidebarTab === 'saved'
                  ? 'bg-[#242422] text-[#F0EEE6]'
                  : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              <Bookmark className="w-3 h-3 text-[#D97757]" />
              <span>Saved</span>
              <span className="text-[10px] font-mono text-[#7E7C75]">{savedFindings.length}</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onCreateThread}
              className="p-1.5 rounded-md bg-[#D97757] text-[#141413] hover:bg-[#E08A6C] transition-colors shadow-sm"
              title="New investigation thread"
              data-testid="new-thread-btn"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            {onCollapse && (
              <button
                type="button"
                onClick={onCollapse}
                className="p-1.5 rounded-md text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
                title="Collapse sidebar"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Search Threads / Findings */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#7E7C75] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={sidebarTab === 'threads' ? 'Search threads…' : 'Search saved findings…'}
            className="w-full pl-8 pr-7 py-1.5 rounded-md bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6] placeholder-[#7E7C75] focus:outline-none focus:border-[#D97757]/60"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7E7C75] hover:text-[#F0EEE6]"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between text-[10px] text-[#7E7C75]">
          <span>Threads stored locally in browser</span>
          {sidebarTab === 'saved' && compareSelectedIds.length >= 2 && (
            <button
              type="button"
              onClick={onOpenCompareModal}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#D97757]/20 text-[#D97757] border border-[#D97757]/40 hover:bg-[#D97757]/30 font-medium"
            >
              <GitCompare className="w-3 h-3" />
              <span>Compare ({compareSelectedIds.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Scrollable List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {sidebarTab === 'threads' ? (
          filteredThreads.length === 0 ? (
            <div className="p-4 text-center text-[11.5px] text-[#7E7C75] italic">
              No matching threads. Click + to start a new investigation.
            </div>
          ) : (
            filteredThreads.map((t) => {
              const isActive = t.id === activeThreadId;
              const stale = t.messages.length > 0 && isRevisionStale(t.graphRevisionAtLastRun);
              const msgCount = t.messages.filter((m) => m.role === 'user').length;
              const isEditing = editingThreadId === t.id;
              const hasConstraints = Boolean(
                t.context.focusedEntityName ||
                  t.context.sourceDocumentIds.length ||
                  t.context.excludedDocumentIds.length ||
                  t.context.temporalConstraint
              );

              return (
                <div
                  key={t.id}
                  onClick={() => !isEditing && onSelectThread(t.id)}
                  className={`group rounded-lg p-2.5 border transition-colors cursor-pointer space-y-1 ${
                    isActive
                      ? 'bg-[#242422] border-[#D97757]/60'
                      : 'bg-[#141413]/70 border-[#343430]/60 hover:border-[#343430] hover:bg-[#242422]/60'
                  }`}
                  data-testid={`thread-item-${t.id}`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    {isEditing ? (
                      <div className="flex-1 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={editingTitle}
                          autoFocus
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(t.id);
                            if (e.key === 'Escape') setEditingThreadId(null);
                          }}
                          className="flex-1 px-1.5 py-0.5 rounded bg-[#141413] border border-[#D97757] text-[12px] text-[#F0EEE6] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(t.id)}
                          className="p-1 text-[#5E9E7C] hover:text-[#74B091]"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[12.5px] font-medium text-[#F0EEE6] leading-snug line-clamp-2 flex-1">
                        {t.title}
                      </span>
                    )}

                    {!isEditing && (
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                        <button
                          type="button"
                          onClick={(e) => beginRename(t, e)}
                          className="p-1 rounded text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#1B1B19]"
                          title="Rename thread"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDuplicateThread(t.id);
                          }}
                          className="p-1 rounded text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#1B1B19]"
                          title="Duplicate thread"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        {threads.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteThread(t.id);
                            }}
                            className="p-1 rounded text-[#7E7C75] hover:text-[#D96B57] hover:bg-[#D96B57]/10"
                            title="Delete thread"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#7E7C75] font-mono">
                    <span>{msgCount} {msgCount === 1 ? 'query' : 'queries'}</span>
                    <span>·</span>
                    <span>{new Date(t.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    {t.parentThreadId && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-[#4B93A6]/15 text-[#62A4B5]">
                        <GitBranch className="w-2.5 h-2.5" />
                        Branch
                      </span>
                    )}
                    {stale && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-[#D99B43]/15 text-[#E3B065]">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        Stale
                      </span>
                    )}
                  </div>

                  {hasConstraints && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {t.context.focusedEntityName && (
                        <span className="px-1.5 py-0.5 rounded bg-[#D97757]/12 border border-[#D97757]/25 text-[9.5px] text-[#E08A6C] truncate max-w-[160px]">
                          Focus: {t.context.focusedEntityName}
                        </span>
                      )}
                      {t.context.temporalConstraint && (
                        <span className="px-1.5 py-0.5 rounded bg-[#4B93A6]/12 border border-[#4B93A6]/25 text-[9.5px] text-[#62A4B5]">
                          {t.context.temporalConstraint}
                        </span>
                      )}
                      {t.context.excludedDocumentIds.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#D96B57]/12 border border-[#D96B57]/25 text-[9.5px] text-[#D96B57]">
                          -{t.context.excludedDocumentIds.length} doc
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : filteredFindings.length === 0 ? (
          <div className="p-4 text-center text-[11.5px] text-[#7E7C75] space-y-1">
            <Bookmark className="w-5 h-5 mx-auto text-[#7E7C75]/50" />
            <p>No saved findings yet.</p>
            <p className="text-[10.5px]">Bookmark verified findings from any investigation response.</p>
          </div>
        ) : (
          filteredFindings.map((f) => {
            const stale = isRevisionStale(f.graphRevisionAtSave);
            const selectedForCompare = compareSelectedIds.includes(f.id);
            return (
              <div
                key={f.id}
                onClick={() => onSelectSavedFinding(f)}
                className={`rounded-lg p-2.5 border transition-colors cursor-pointer space-y-1.5 ${
                  selectedForCompare
                    ? 'bg-[#242422] border-[#D97757]/60'
                    : 'bg-[#141413]/70 border-[#343430]/70 hover:border-[#343430] hover:bg-[#242422]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-[12px] font-medium text-[#F0EEE6] leading-snug line-clamp-2 flex-1">
                    {f.title}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveSavedFinding(f.id);
                    }}
                    className="p-1 text-[#7E7C75] hover:text-[#D96B57]"
                    title="Remove bookmark"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <p className="text-[11px] text-[#A6A59F] line-clamp-2 leading-snug">{f.answerSummary}</p>
                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[#343430]/50">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#7E7C75]">
                    <span className="text-[#5E9E7C]">{(f.confidence * 100).toFixed(0)}%</span>
                    <span>·</span>
                    <span>{f.supportingDocumentIds.length} docs</span>
                    {stale && (
                      <span className="text-[#E3B065] inline-flex items-center gap-0.5">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        Stale
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {f.executedPlan && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          challengeInStressLab({
                            id: `saved_${f.id}`,
                            title: `Challenge: ${f.title}`,
                            question: f.resolvedQuestion || f.question,
                            plan: f.executedPlan!,
                            targetEntityId: f.executedPlan!.target_entity_id || f.executedPlan!.start_entity,
                            targetName: f.terminalEntities[0] || f.title,
                            sourceDocumentIds: f.supportingDocumentIds,
                            excludedDocumentIds: f.excludedDocumentIds,
                            temporalConstraint: f.temporalConstraint || null,
                            evidenceIds: f.evidenceIds,
                            graphRevision: f.graphRevisionAtSave,
                            sourceModule: 'saved_finding',
                          });
                        }}
                        className="px-2 py-0.5 rounded text-[10px] border bg-[#1B1B19] text-[#D97757] border-[#343430] hover:border-[#D97757] flex items-center gap-1"
                        title="Test saved finding in Stress Lab"
                      >
                        <FlaskConical className="w-2.5 h-2.5" />
                        <span>Stress Test</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCompareFinding(f.id);
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] border transition-colors ${
                        selectedForCompare
                          ? 'bg-[#D97757] text-[#141413] border-[#D97757] font-medium'
                          : 'bg-[#1B1B19] text-[#A6A59F] border-[#343430] hover:text-[#F0EEE6]'
                      }`}
                    >
                      {selectedForCompare ? 'Selected' : 'Compare'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
