import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  AtSign,
  Calendar,
  ChevronDown,
  FileCheck2,
  Filter,
  Settings,
  SlidersHorizontal,
  Square,
  Workflow,
} from 'lucide-react';
import {
  Document as NoesisDocument,
  Entity,
  LLMStatus,
  TemporalFilterKind,
  ThreadContextState,
} from '../../types';

interface InvestigationComposerProps {
  question: string;
  onChangeQuestion: (value: string) => void;
  onSubmit: () => void;
  onAbort: () => void;
  loading: boolean;
  maxHops: number;
  onChangeMaxHops: (hops: number) => void;
  useLlmSynthesis: boolean;
  onToggleLlmSynthesis: (val: boolean) => void;
  llmStatus: LLMStatus | null;
  entities: Entity[];
  documents: NoesisDocument[];
  totalSourcesCount?: number;
  threadContext: ThreadContextState;
  onUpdateThreadContext: (patch: Partial<ThreadContextState>) => void;
  onOpenGuidedBuilder: () => void;
}

export function buildTemporalExpression(
  kind: TemporalFilterKind,
  yearA: string,
  yearB: string
): string | null {
  const a = yearA.trim();
  const b = yearB.trim();
  if (kind === 'none' || !/^\d{4}$/.test(a)) return null;
  if (kind === 'year') return a;
  if (kind === 'since') return `since ${a}`;
  if (kind === 'before') return `before ${a}`;
  if (kind === 'range') {
    if (/^\d{4}$/.test(b)) {
      const lo = Math.min(Number(a), Number(b));
      const hi = Math.max(Number(a), Number(b));
      return `${lo}-${hi}`;
    }
    return a;
  }
  return null;
}

export const InvestigationComposer: React.FC<InvestigationComposerProps> = ({
  question,
  onChangeQuestion,
  onSubmit,
  onAbort,
  loading,
  maxHops,
  onChangeMaxHops,
  useLlmSynthesis,
  onToggleLlmSynthesis,
  llmStatus,
  entities,
  documents,
  totalSourcesCount,
  threadContext,
  onUpdateThreadContext,
  onOpenGuidedBuilder,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [showDepthMenu, setShowDepthMenu] = useState(false);
  const [showSourcePopover, setShowSourcePopover] = useState(false);
  const [showTemporalPopover, setShowTemporalPopover] = useState(false);
  const [showFocusPopover, setShowFocusPopover] = useState(false);
  const [showSettingsPopover, setShowSettingsPopover] = useState(false);

  // Temporal builder controls synced carefully with supported ontology/temporal.py expressions
  const [tempKind, setTempKind] = useState<TemporalFilterKind>('year');
  const [tempYearA, setTempYearA] = useState('2022');
  const [tempYearB, setTempYearB] = useState('2024');
  const [focusSearch, setFocusSearch] = useState('');

  // Auto-size textarea up to 4 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [question]);

  // Local @mention entity autocomplete (zero LLM calls)
  const mentionQuery = useMemo(() => {
    const m = question.match(/(?:^|\s)@([A-Za-z0-9_.\-\s]{0,28})$/);
    return m ? m[1].toLowerCase() : null;
  }, [question]);

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    return entities
      .filter(
        (e) =>
          e.canonical_name.toLowerCase().includes(mentionQuery) ||
          e.aliases.some((a) => a.toLowerCase().includes(mentionQuery))
      )
      .slice(0, 6);
  }, [entities, mentionQuery]);

  const insertMentionEntity = (ent: Entity) => {
    const replaced = question.replace(/(^|\s)@([A-Za-z0-9_.\-\s]{0,28})$/, `$1${ent.canonical_name} `);
    onChangeQuestion(replaced);
    onUpdateThreadContext({
      focusedEntityId: ent.id,
      focusedEntityName: ent.canonical_name,
    });
    textareaRef.current?.focus();
  };

  const focusCandidates = useMemo(() => {
    const q = focusSearch.trim().toLowerCase();
    const list = q
      ? entities.filter(
          (e) =>
            e.canonical_name.toLowerCase().includes(q) ||
            e.aliases.some((a) => a.toLowerCase().includes(q))
        )
      : entities;
    return list.slice(0, 10);
  }, [entities, focusSearch]);

  const toggleIncludeDoc = (docId: string) => {
    const cur = threadContext.sourceDocumentIds || [];
    const next = cur.includes(docId) ? cur.filter((d) => d !== docId) : [...cur, docId];
    // Never leave included & excluded contradictory
    const nextExcluded = (threadContext.excludedDocumentIds || []).filter((d) => !next.includes(d));
    onUpdateThreadContext({
      sourceDocumentIds: next,
      excludedDocumentIds: nextExcluded,
    });
  };

  const toggleExcludeDoc = (docId: string) => {
    const cur = threadContext.excludedDocumentIds || [];
    const next = cur.includes(docId) ? cur.filter((d) => d !== docId) : [...cur, docId];
    const nextSources = (threadContext.sourceDocumentIds || []).filter((d) => !next.includes(d));
    onUpdateThreadContext({
      excludedDocumentIds: next,
      sourceDocumentIds: nextSources,
    });
  };

  const hasActiveFilter =
    threadContext.sourceDocumentIds.length > 0 ||
    threadContext.excludedDocumentIds.length > 0 ||
    Boolean(threadContext.temporalConstraint);

  return (
    <div className="border-t border-[#343430] bg-[#1B1B19] px-4 py-3 space-y-2.5 select-none">
      {/* Active Context & Constraint Chips */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {/* Focused Entity Selector */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowFocusPopover((v) => !v);
              setShowSourcePopover(false);
              setShowTemporalPopover(false);
            }}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono transition-colors ${
              threadContext.focusedEntityName
                ? 'bg-[#D97757]/15 border-[#D97757]/40 text-[#E08A6C]'
                : 'bg-[#242422] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
            title="Active entity context for pronoun and follow-up resolution"
          >
            <AtSign className="w-3 h-3" />
            <span>
              {threadContext.focusedEntityName
                ? `Focus: ${threadContext.focusedEntityName}`
                : 'Focus entity'}
            </span>
          </button>
          {threadContext.focusedEntityName && (
            <button
              type="button"
              onClick={() =>
                onUpdateThreadContext({ focusedEntityId: null, focusedEntityName: null })
              }
              className="ml-1 text-[#7E7C75] hover:text-[#F0EEE6]"
              title="Clear focused entity"
            >
              ×
            </button>
          )}
          {showFocusPopover && (
            <div className="absolute bottom-full left-0 mb-2 w-64 rounded-lg bg-[#242422] border border-[#343430] shadow-2xl p-2 z-40 space-y-1.5">
              <input
                type="text"
                value={focusSearch}
                onChange={(e) => setFocusSearch(e.target.value)}
                placeholder="Search entities…"
                className="w-full px-2 py-1 rounded bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6] placeholder-[#7E7C75] focus:outline-none"
              />
              <div className="max-h-44 overflow-y-auto space-y-0.5">
                {focusCandidates.map((ent) => (
                  <button
                    key={ent.id}
                    type="button"
                    onClick={() => {
                      onUpdateThreadContext({
                        focusedEntityId: ent.id,
                        focusedEntityName: ent.canonical_name,
                      });
                      setShowFocusPopover(false);
                    }}
                    className="w-full text-left px-2 py-1 rounded hover:bg-[#1B1B19] text-[11.5px] flex items-center justify-between gap-2"
                  >
                    <span className="text-[#F0EEE6] truncate">{ent.canonical_name}</span>
                    <span className="text-[9.5px] font-mono text-[#7E7C75]">{ent.type}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Source Scope Control */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowSourcePopover((v) => !v);
              setShowTemporalPopover(false);
              setShowFocusPopover(false);
            }}
            data-testid="source-scope-btn"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono transition-colors ${
              threadContext.excludedDocumentIds.length > 0
                ? 'bg-[#D96B57]/15 border-[#D96B57]/40 text-[#D96B57]'
                : threadContext.sourceDocumentIds.length > 0
                ? 'bg-[#5E9E7C]/15 border-[#5E9E7C]/40 text-[#74B091]'
                : 'bg-[#242422] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            <FileCheck2 className="w-3 h-3" />
            <span>
              {threadContext.excludedDocumentIds.length > 0
                ? `Excluded ${threadContext.excludedDocumentIds.length} doc${
                    threadContext.excludedDocumentIds.length > 1 ? 's' : ''
                  }`
                : threadContext.sourceDocumentIds.length > 0
                ? `${threadContext.sourceDocumentIds.length} selected source${
                    threadContext.sourceDocumentIds.length > 1 ? 's' : ''
                  }`
                : `All ${documents.length || totalSourcesCount || 0} sources`}
            </span>
          </button>

          {showSourcePopover && (
            <div className="absolute bottom-full left-0 mb-2 w-80 rounded-lg bg-[#242422] border border-[#343430] shadow-2xl p-3 z-40 space-y-2.5">
              <div className="flex items-center justify-between border-b border-[#343430] pb-1.5">
                <span className="text-[11px] font-mono uppercase text-[#D97757]">
                  Thread Source Controls
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateThreadContext({ sourceDocumentIds: [], excludedDocumentIds: [] })
                  }
                  className="text-[10.5px] text-[#A6A59F] hover:text-[#F0EEE6]"
                >
                  Restore all
                </button>
              </div>
              {documents.length === 0 ? (
                <p className="text-[11px] text-[#7E7C75] italic">No documents loaded in workspace.</p>
              ) : (
                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                  {documents.map((doc) => {
                    const isIncluded = threadContext.sourceDocumentIds.includes(doc.id);
                    const isExcluded = threadContext.excludedDocumentIds.includes(doc.id);
                    return (
                      <div
                        key={doc.id}
                        className="p-2 rounded bg-[#141413] border border-[#343430] flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[#F0EEE6] truncate">{doc.id}</div>
                          <div className="text-[10px] text-[#7E7C75] truncate">{doc.title}</div>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0 font-mono text-[10px]">
                          <button
                            type="button"
                            onClick={() => toggleIncludeDoc(doc.id)}
                            className={`px-1.5 py-0.5 rounded border ${
                              isIncluded
                                ? 'bg-[#5E9E7C]/20 border-[#5E9E7C] text-[#74B091]'
                                : 'bg-[#1B1B19] border-[#343430] text-[#7E7C75] hover:text-[#F0EEE6]'
                            }`}
                          >
                            Only
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleExcludeDoc(doc.id)}
                            className={`px-1.5 py-0.5 rounded border ${
                              isExcluded
                                ? 'bg-[#D96B57]/20 border-[#D96B57] text-[#D96B57]'
                                : 'bg-[#1B1B19] border-[#343430] text-[#7E7C75] hover:text-[#F0EEE6]'
                            }`}
                          >
                            Exclude
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setShowSourcePopover(false)}
                  className="px-2.5 py-1 rounded bg-[#D97757] text-[#141413] text-[11px] font-medium"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Temporal Scope Control */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowTemporalPopover((v) => !v);
              setShowSourcePopover(false);
              setShowFocusPopover(false);
            }}
            data-testid="temporal-filter-btn"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono transition-colors ${
              threadContext.temporalConstraint
                ? 'bg-[#4B93A6]/15 border-[#4B93A6]/40 text-[#62A4B5]'
                : 'bg-[#242422] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            <Calendar className="w-3 h-3" />
            <span>
              {threadContext.temporalConstraint
                ? `Time: ${threadContext.temporalConstraint}`
                : 'Any time'}
            </span>
          </button>

          {threadContext.temporalConstraint && (
            <button
              type="button"
              onClick={() => onUpdateThreadContext({ temporalConstraint: null })}
              className="ml-1 text-[#7E7C75] hover:text-[#F0EEE6]"
              title="Clear temporal filter"
            >
              ×
            </button>
          )}

          {showTemporalPopover && (
            <div className="absolute bottom-full left-0 mb-2 w-72 rounded-lg bg-[#242422] border border-[#343430] shadow-2xl p-3 z-40 space-y-2.5 text-[11.5px]">
              <div className="flex items-center justify-between border-b border-[#343430] pb-1.5">
                <span className="text-[11px] font-mono uppercase text-[#D97757]">
                  Temporal Scope Filter
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateThreadContext({ temporalConstraint: null });
                    setShowTemporalPopover(false);
                  }}
                  className="text-[10.5px] text-[#A6A59F] hover:text-[#F0EEE6]"
                >
                  Clear
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 font-mono text-[10.5px]">
                {(
                  [
                    { id: 'year', label: 'Specific year' },
                    { id: 'range', label: 'Year range' },
                    { id: 'since', label: 'Since / after' },
                    { id: 'before', label: 'Before / until' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTempKind(opt.id)}
                    className={`px-2 py-1 rounded border text-left ${
                      tempKind === opt.id
                        ? 'bg-[#D97757]/15 border-[#D97757] text-[#F0EEE6]'
                        : 'bg-[#141413] border-[#343430] text-[#A6A59F]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={4}
                  value={tempYearA}
                  onChange={(e) => setTempYearA(e.target.value.replace(/\D/g, ''))}
                  placeholder="YYYY"
                  className="w-24 px-2 py-1 rounded bg-[#141413] border border-[#343430] font-mono text-[#F0EEE6] focus:outline-none"
                />
                {tempKind === 'range' && (
                  <>
                    <span className="text-[#7E7C75]">to</span>
                    <input
                      type="text"
                      maxLength={4}
                      value={tempYearB}
                      onChange={(e) => setTempYearB(e.target.value.replace(/\D/g, ''))}
                      placeholder="YYYY"
                      className="w-24 px-2 py-1 rounded bg-[#141413] border border-[#343430] font-mono text-[#F0EEE6] focus:outline-none"
                    />
                  </>
                )}
              </div>

              <div className="flex justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowTemporalPopover(false)}
                  className="px-2.5 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[#A6A59F]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const expr = buildTemporalExpression(tempKind, tempYearA, tempYearB);
                    onUpdateThreadContext({ temporalConstraint: expr });
                    setShowTemporalPopover(false);
                  }}
                  className="px-2.5 py-1 rounded bg-[#D97757] text-[#141413] font-medium"
                >
                  Apply
                </button>
              </div>
            </div>
          )}
        </div>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={() =>
              onUpdateThreadContext({
                sourceDocumentIds: [],
                excludedDocumentIds: [],
                temporalConstraint: null,
              })
            }
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[10.5px] font-mono text-[#A6A59F] hover:text-[#F0EEE6]"
          >
            <Filter className="w-2.5 h-2.5 text-[#D97757]" />
            <span>Reset filters</span>
          </button>
        )}
      </div>

      {/* @Entity Autocomplete Dropdown */}
      <div className="relative">
        {mentionSuggestions.length > 0 && (
          <div className="absolute bottom-full left-0 mb-2 w-80 rounded-lg bg-[#242422] border border-[#D97757]/50 shadow-2xl p-1.5 z-40 space-y-0.5">
            <div className="px-2 py-1 text-[10px] font-mono uppercase text-[#D97757]">
              Anchor Entity (@)
            </div>
            {mentionSuggestions.map((ent) => (
              <button
                key={ent.id}
                type="button"
                onClick={() => insertMentionEntity(ent)}
                className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1B1B19] flex items-center justify-between text-[12px]"
              >
                <span className="text-[#F0EEE6]">{ent.canonical_name}</span>
                <span className="font-mono text-[10px] text-[#7E7C75]">{ent.type}</span>
              </button>
            ))}
          </div>
        )}

        {/* Multiline Input Box */}
        <div className="rounded-xl bg-[#141413] border border-[#343430] focus-within:border-[#D97757]/70 p-2.5 space-y-2 transition-colors">
          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={1}
              value={question}
              onChange={(e) => onChangeQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (!loading && question.trim()) onSubmit();
                }
              }}
              data-testid="investigation-composer-input"
              placeholder={
                threadContext.focusedEntityName
                  ? `Ask a question or follow-up about ${threadContext.focusedEntityName}… (type @ for entities, Shift+Enter for newline)`
                  : 'Ask a multi-hop question across your documents… (type @ for entities, Shift+Enter for newline)'
              }
              className="flex-1 bg-transparent border-0 resize-none text-[13.5px] text-[#F0EEE6] placeholder-[#7E7C75] focus:outline-none focus:ring-0 leading-relaxed max-h-28"
            />
            {loading ? (
              <button
                type="button"
                onClick={onAbort}
                className="p-2 rounded-lg bg-[#D96B57]/20 text-[#D96B57] border border-[#D96B57]/40 hover:bg-[#D96B57]/30 flex-shrink-0"
                title="Stop investigation"
              >
                <Square className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubmit}
                disabled={!question.trim()}
                data-testid="investigation-submit-btn"
                className="p-2 rounded-lg bg-[#D97757] text-[#141413] hover:bg-[#E08A6C] disabled:opacity-30 transition-colors flex-shrink-0 shadow-sm"
                title="Run Investigation (Enter)"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Bottom Composer Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#343430]/60 text-[11px] text-[#A6A59F]">
            <div className="flex flex-wrap items-center gap-3">
              {/* Depth Picker */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowDepthMenu((v) => !v)}
                  className="inline-flex items-center gap-1 hover:text-[#F0EEE6]"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Depth: {maxHops} hops</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
                {showDepthMenu && (
                  <div className="absolute bottom-full left-0 mb-1.5 w-28 rounded-lg bg-[#242422] border border-[#343430] shadow-xl p-1 z-40">
                    {[1, 2, 3, 4, 5].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          onChangeMaxHops(d);
                          setShowDepthMenu(false);
                        }}
                        className={`w-full text-left px-2 py-1 rounded text-[11px] font-mono ${
                          maxHops === d
                            ? 'bg-[#D97757]/20 text-[#D97757]'
                            : 'text-[#A6A59F] hover:text-[#F0EEE6]'
                        }`}
                      >
                        {d} {d === 1 ? 'hop' : 'hops'}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Guided Builder Toggle */}
              <button
                type="button"
                onClick={onOpenGuidedBuilder}
                data-testid="open-guided-builder-btn"
                className="inline-flex items-center gap-1 hover:text-[#F0EEE6]"
              >
                <Workflow className="w-3 h-3 text-[#D97757]" />
                <span>Guided builder</span>
              </button>

              {/* Settings Popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowSettingsPopover((v) => !v)}
                  className="p-1 rounded hover:text-[#F0EEE6]"
                  title="Reasoning settings"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
                {showSettingsPopover && (
                  <div className="absolute bottom-full left-0 mb-2 w-60 rounded-lg bg-[#242422] border border-[#343430] shadow-2xl p-3 z-40 space-y-2 text-[11px]">
                    <div className="font-mono text-[10px] uppercase text-[#D97757] pb-1 border-b border-[#343430]">
                      Reasoning Options
                    </div>
                    <label className="flex items-center gap-2 text-[#F0EEE6] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useLlmSynthesis}
                        onChange={(e) => onToggleLlmSynthesis(e.target.checked)}
                        className="rounded bg-[#141413] border-[#343430] text-[#D97757] focus:ring-0"
                      />
                      <span>LLM Answer Synthesis</span>
                    </label>
                    <div className="font-mono text-[10px] text-[#7E7C75]">
                      Model: {llmStatus?.configured_model || 'qwen3:4b'} (
                      {llmStatus?.available ? 'Online' : 'Offline'})
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 font-mono text-[10px]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  llmStatus?.available ? 'bg-[#5E9E7C]' : 'bg-[#D97757]'
                }`}
              />
              <span>{llmStatus?.available ? 'ASQC + Ollama Online' : 'Deterministic Engine Ready'}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
