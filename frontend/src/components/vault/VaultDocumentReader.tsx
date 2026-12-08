import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Eye,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  Claim,
  Document,
  Entity,
  EntityType,
  Evidence,
  IngestionJob,
  LLMStatus,
} from '../../types';
import { TYPE_COLORS } from '../graph/graphCommon';
import { VaultDocumentGraph } from './VaultDocumentGraph';
import { VaultIngestionBanner } from './VaultIngestionBanner';
import {
  buildReaderSegments,
  deriveDocumentStatus,
  DocumentIntelligenceSummary,
  extractPageMarkers,
  findEntityMatchesInText,
  findSearchMatches,
  formatFileExtension,
  isPlaceholderHash,
  isSyntheticDocument,
  PageSpanMarker,
  ValidatedEvidenceSpan,
} from './vaultUtils';

export type ReaderModeTab = 'document' | 'claims' | 'evidence' | 'graph' | 'metadata';

interface VaultDocumentReaderProps {
  document: Document | null;
  intelligence: DocumentIntelligenceSummary | null;
  entityMap: Map<string, Entity>;
  activeJob: IngestionJob | null;
  llmStatus?: LLMStatus | null;
  activeTab: ReaderModeTab;
  onTabChange: (tab: ReaderModeTab) => void;
  selectedEvidenceId: string | null;
  selectedClaimId: string | null;
  selectedEntityId: string | null;
  onSelectEvidenceSpan: (span: ValidatedEvidenceSpan) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectEntity: (entity: Entity) => void;
  onTriggerExtract: () => void;
  isExpandedReading: boolean;
  onToggleExpandedReading: () => void;
  onOpenEvidenceDrawer: (claim: Claim) => void;
  onOpenInAtlas: (opts: { entityId?: string; claimId?: string }) => void;
}

const ENTITY_LENS_CATEGORIES: Array<{ type: EntityType; label: string }> = [
  { type: 'PERSON', label: 'People' },
  { type: 'ORGANIZATION', label: 'Organizations' },
  { type: 'PROJECT', label: 'Projects' },
  { type: 'TECHNOLOGY', label: 'Technologies' },
  { type: 'LOCATION', label: 'Locations' },
  { type: 'PUBLICATION', label: 'Publications' },
];

export const VaultDocumentReader: React.FC<VaultDocumentReaderProps> = ({
  document,
  intelligence,
  entityMap,
  activeJob,
  llmStatus,
  activeTab,
  onTabChange,
  selectedEvidenceId,
  selectedClaimId,
  selectedEntityId,
  onSelectEvidenceSpan,
  onSelectClaim,
  onSelectEntity,
  onTriggerExtract,
  isExpandedReading,
  onToggleExpandedReading,
  onOpenEvidenceDrawer,
  onOpenInAtlas,
}) => {
  const readerScrollRef = useRef<HTMLDivElement>(null);
  const spanRefs = useRef<Record<string, HTMLElement | null>>({});

  const [docSearch, setDocSearch] = useState('');
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [fitToWidth, setFitToWidth] = useState(false);
  const [showEntityLensMenu, setShowEntityLensMenu] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [enabledEntityTypes, setEnabledEntityTypes] = useState<Record<EntityType, boolean>>({
    PERSON: false,
    ORGANIZATION: false,
    PROJECT: false,
    TECHNOLOGY: false,
    LOCATION: false,
    PUBLICATION: false,
    CONCEPT: false,
  });

  // Reset search index when query or document changes
  useEffect(() => {
    setActiveSearchIndex(0);
  }, [docSearch, document?.id]);

  // Clear span ref map when document changes
  useEffect(() => {
    spanRefs.current = {};
  }, [document?.id]);

  // Smoothly scroll to selected evidence span
  useEffect(() => {
    if (!selectedEvidenceId || activeTab !== 'document') return;
    const targetEl = spanRefs.current[`ev_${selectedEvidenceId}`];
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [selectedEvidenceId, activeTab]);

  // Smoothly scroll to active in-document search match
  useEffect(() => {
    if (!docSearch.trim() || activeTab !== 'document') return;
    const targetEl = spanRefs.current[`search_${activeSearchIndex}`];
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeSearchIndex, docSearch, activeTab]);

  const anyEntityLensEnabled = useMemo(
    () => Object.values(enabledEntityTypes).some(Boolean),
    [enabledEntityTypes]
  );

  const entityMatches = useMemo(() => {
    if (!document || !intelligence || !anyEntityLensEnabled) return [];
    return findEntityMatchesInText(
      document.raw_text,
      intelligence.entities,
      enabledEntityTypes
    );
  }, [document, intelligence, anyEntityLensEnabled, enabledEntityTypes]);

  const searchMatches = useMemo(() => {
    if (!document || !docSearch.trim()) return [];
    return findSearchMatches(document.raw_text, docSearch);
  }, [document, docSearch]);

  const segments = useMemo(() => {
    if (!document) return [];
    return buildReaderSegments(
      document.raw_text,
      intelligence?.validatedSpans || [],
      entityMatches,
      searchMatches,
      activeSearchIndex
    );
  }, [document, intelligence?.validatedSpans, entityMatches, searchMatches, activeSearchIndex]);

  const pageMarkers: PageSpanMarker[] = useMemo(() => {
    if (!document) return [];
    return extractPageMarkers(document);
  }, [document]);

  if (!document || !intelligence) {
    return (
      <section className="flex-1 h-full bg-[#141413] flex items-center justify-center p-10 text-center">
        <div className="max-w-sm space-y-2">
          <BookOpen className="w-8 h-8 text-[#787771] mx-auto" />
          <h2 className="text-[15px] font-medium text-[#F0EEE6]">Select a research source</h2>
          <p className="text-[12.5px] text-[#A6A59F]">
            Choose a document from the library or upload a PDF, TXT, or Markdown file to inspect extracted claims and verified quotations.
          </p>
        </div>
      </section>
    );
  }

  const docStatus = deriveDocumentStatus(document, activeJob);
  const isSynthetic = isSyntheticDocument(document);
  const placeholderHash = isPlaceholderHash(document.content_hash);
  const isJobActive =
    activeJob &&
    activeJob.document_id === document.id &&
    !['COMPLETED', 'FAILED'].includes(activeJob.status.toUpperCase());

  const validatedSpans = intelligence.validatedSpans;
  const activeSpanIdx = selectedEvidenceId
    ? validatedSpans.findIndex((s) => s.evidence.id === selectedEvidenceId)
    : -1;

  const handleStepEvidence = (delta: number) => {
    if (validatedSpans.length === 0) return;
    const nextIdx =
      activeSpanIdx === -1
        ? 0
        : (activeSpanIdx + delta + validatedSpans.length) % validatedSpans.length;
    onSelectEvidenceSpan(validatedSpans[nextIdx]);
    if (activeTab !== 'document') onTabChange('document');
  };

  const handleCopy = (label: string, val: string) => {
    navigator.clipboard?.writeText(val);
    setCopiedField(label);
    window.setTimeout(() => setCopiedField(null), 1500);
  };

  const fontSizeClass =
    fontSize === 'sm'
      ? 'text-[13.5px] leading-[1.72]'
      : fontSize === 'lg'
      ? 'text-[16.5px] leading-[1.82]'
      : 'text-[15px] leading-[1.78]';

  // Render document segments grouped with actual page markers when page_spans exist
  const renderAnnotatedText = () => {
    let activeSearchCounter = 0;
    const pageBreakAtStart = new Map<number, number>();
    if (pageMarkers.length > 1) {
      for (const pm of pageMarkers) {
        pageBreakAtStart.set(pm.char_start, pm.page_number);
      }
    }

    const renderedNodes: React.ReactNode[] = [];
    let currentPageShown = new Set<number>();

    segments.forEach((seg, idx) => {
      // Insert actual page divider if a page span begins within or at this segment
      if (pageMarkers.length > 1) {
        for (const pm of pageMarkers) {
          if (
            !currentPageShown.has(pm.page_number) &&
            pm.char_start >= seg.start &&
            pm.char_start < seg.end
          ) {
            currentPageShown.add(pm.page_number);
            renderedNodes.push(
              <div
                key={`page_marker_${pm.page_number}`}
                className="my-5 flex items-center gap-3 select-none"
              >
                <span className="text-[10.5px] font-medium uppercase tracking-wider text-[#A6A59F] bg-[#1B1B19] border border-[#343430] rounded px-2 py-0.5">
                  Page {pm.page_number}
                </span>
                <div className="flex-1 h-px bg-[#343430]/70" />
              </div>
            );
          }
        }
      }

      const primaryEv = seg.evidenceSpans[0] || null;
      const isSelectedEv = seg.evidenceSpans.some(
        (s) => s.evidence.id === selectedEvidenceId
      );
      const isFirstChunkOfSelectedEv =
        isSelectedEv &&
        seg.evidenceSpans.some(
          (s) => s.evidence.id === selectedEvidenceId && s.start === seg.start
        );
      const isFirstChunkOfPrimaryEv =
        primaryEv && primaryEv.start === seg.start;

      const assignRef = (el: HTMLElement | null) => {
        if (isFirstChunkOfSelectedEv && selectedEvidenceId) {
          spanRefs.current[`ev_${selectedEvidenceId}`] = el;
        } else if (isFirstChunkOfPrimaryEv && primaryEv && !spanRefs.current[`ev_${primaryEv.evidence.id}`]) {
          spanRefs.current[`ev_${primaryEv.evidence.id}`] = el;
        }
        if (seg.searchMatch) {
          const matchIdx = searchMatches.findIndex(
            (m) => m.start <= seg.start && m.end >= seg.end
          );
          if (matchIdx !== -1 && !spanRefs.current[`search_${matchIdx}`]) {
            spanRefs.current[`search_${matchIdx}`] = el;
          }
        }
      };

      if (seg.searchMatch) {
        activeSearchCounter++;
      }

      if (primaryEv) {
        renderedNodes.push(
          <mark
            key={`seg_${seg.start}_${idx}`}
            ref={assignRef as React.Ref<HTMLElement>}
            onClick={() => onSelectEvidenceSpan(primaryEv)}
            title={
              primaryEv.claim
                ? `Evidence for ${primaryEv.claim.predicate} (${seg.evidenceSpans.length} span${seg.evidenceSpans.length > 1 ? 's' : ''})`
                : 'Verified evidence quotation'
            }
            style={{
              backgroundColor: isSelectedEv
                ? 'rgba(94, 158, 124, 0.24)'
                : 'rgba(217, 119, 87, 0.14)',
              color: '#F0EEE6',
              borderBottom: isSelectedEv
                ? '2px solid #5E9E7C'
                : '1px solid rgba(217, 119, 87, 0.65)',
            }}
            className={`cursor-pointer rounded-[3px] px-0.5 transition-colors ${
              isSelectedEv ? 'ring-1 ring-[#5E9E7C]/40' : 'hover:brightness-110'
            }${seg.isActiveSearchMatch ? ' outline outline-2 outline-[#F0EEE6]' : ''}`}
          >
            {seg.text}
          </mark>
        );
      } else if (seg.entityMatch) {
        const em = seg.entityMatch;
        const colors = TYPE_COLORS[em.entity.type] || TYPE_COLORS.DEFAULT;
        renderedNodes.push(
          <span
            key={`seg_${seg.start}_${idx}`}
            ref={assignRef as React.Ref<HTMLSpanElement>}
            onClick={() => onSelectEntity(em.entity)}
            title={`${em.entity.type}: ${em.entity.canonical_name}`}
            style={{
              backgroundColor: colors.glow,
              borderBottom: `1.5px dotted ${colors.border}`,
            }}
            className={`cursor-pointer rounded-[3px] px-0.5 text-[#F0EEE6] transition-opacity hover:opacity-90${
              seg.isActiveSearchMatch ? ' outline outline-2 outline-[#F0EEE6]' : ''
            }`}
          >
            {seg.text}
          </span>
        );
      } else if (seg.searchMatch) {
        renderedNodes.push(
          <mark
            key={`seg_${seg.start}_${idx}`}
            ref={assignRef as React.Ref<HTMLElement>}
            style={{
              backgroundColor: seg.isActiveSearchMatch
                ? '#D97757'
                : 'rgba(217, 119, 87, 0.26)',
              color: seg.isActiveSearchMatch ? '#141413' : '#F0EEE6',
            }}
            className={`rounded-[3px] px-0.5 ${
              seg.isActiveSearchMatch ? 'font-medium' : ''
            }`}
          >
            {seg.text}
          </mark>
        );
      } else {
        renderedNodes.push(<React.Fragment key={`seg_${seg.start}_${idx}`}>{seg.text}</React.Fragment>);
      }
    });

    if (activeSearchCounter < 0) return null;
    return renderedNodes;
  };

  return (
    <section className="flex-1 min-w-0 h-full bg-[#141413] flex flex-col overflow-hidden">
      {/* Document Header & Mode Tabs */}
      <div className="flex-shrink-0 border-b border-[#343430] bg-[#1B1B19]/75 px-6 pt-4 pb-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${
                  isSynthetic
                    ? 'border-[#343430] bg-[#242422] text-[#A6A59F]'
                    : 'border-[#5E9E7C]/40 bg-[#5E9E7C]/10 text-[#5E9E7C]'
                }`}
              >
                {isSynthetic ? (
                  <>
                    <Sparkles className="w-3 h-3 text-[#D97757]" />
                    <span>Synthetic benchmark source</span>
                  </>
                ) : (
                  <>
                    <FileText className="w-3 h-3" />
                    <span>{formatFileExtension(document)} source</span>
                  </>
                )}
              </span>

              {document.publication_date && (
                <span className="text-[#A6A59F]">{document.publication_date}</span>
              )}

              {pageMarkers.length > 0 && (
                <span className="text-[#A6A59F]">
                  · {pageMarkers.length} page{pageMarkers.length === 1 ? '' : 's'}
                </span>
              )}
            </div>

            <h2 className="text-[19px] sm:text-[21px] font-semibold text-[#F0EEE6] tracking-tight leading-snug">
              {document.title}
            </h2>
          </div>

          {/* Extraction Action / Indexed Indicator */}
          <div className="flex items-center gap-2 shrink-0">
            {docStatus !== 'indexed' || isJobActive ? (
              <button
                type="button"
                onClick={onTriggerExtract}
                disabled={Boolean(isJobActive) || !llmStatus?.available}
                title={
                  !llmStatus?.available
                    ? 'Local AI (Ollama) is offline — start Ollama to extract claims'
                    : isJobActive
                    ? 'Extraction in progress'
                    : 'Run evidence-constrained claim extraction'
                }
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#D97757] hover:bg-[#E28F73] disabled:opacity-45 text-[#141413] text-[12px] font-medium transition-colors"
              >
                {isJobActive ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{activeJob?.status}</span>
                  </>
                ) : (
                  <>
                    <Cpu className="w-3.5 h-3.5" />
                    <span>{llmStatus?.available ? 'Extract claims' : 'Local AI offline'}</span>
                  </>
                )}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#5E9E7C]/35 bg-[#5E9E7C]/10 text-[11.5px] text-[#5E9E7C]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Indexed</span>
              </span>
            )}
          </div>
        </div>

        {/* Compact Mode Tabs */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 -mb-px overflow-x-auto" role="tablist">
            {(
              [
                { id: 'document', label: 'Document' },
                { id: 'claims', label: `Claims (${intelligence.claims.length})` },
                { id: 'evidence', label: `Evidence (${intelligence.evidence.length})` },
                { id: 'graph', label: 'Graph' },
                { id: 'metadata', label: 'Metadata' },
              ] as Array<{ id: ReaderModeTab; label: string }>
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onTabChange(tab.id)}
                  className={`px-3 py-2 text-[12.5px] font-medium border-b-2 transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#D97757] text-[#F0EEE6]'
                      : 'border-transparent text-[#A6A59F] hover:text-[#F0EEE6]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live / Recent Ingestion Lifecycle Banner */}
      {activeJob && activeJob.document_id === document.id && (
        <VaultIngestionBanner
          job={activeJob}
          onOpenClaims={() => onTabChange('claims')}
          onOpenGraph={() => onTabChange('graph')}
        />
      )}

      {/* Document Mode Sub-toolbar (Search, Evidence Nav, Entity Lens, Reading Controls) */}
      {activeTab === 'document' && (
        <div className="flex-shrink-0 border-b border-[#343430]/80 bg-[#141413] px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          {/* Left: In-document Search + Evidence Highlight Stepper */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-44 sm:w-52">
              <Search className="w-3 h-3 text-[#A6A59F] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="Find in document..."
                aria-label="Find in document"
                className="w-full h-7 rounded border border-[#343430] bg-[#1B1B19] pl-7 pr-6 text-[11.5px] text-[#F0EEE6] placeholder-[#787771] focus:outline-none focus:border-[#D97757]"
              />
              {docSearch && (
                <button
                  type="button"
                  onClick={() => setDocSearch('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#A6A59F] hover:text-[#F0EEE6]"
                  aria-label="Clear document search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {searchMatches.length > 0 && (
              <div className="inline-flex items-center gap-1 rounded border border-[#343430] bg-[#1B1B19] px-1.5 py-0.5 text-[11px] text-[#A6A59F]">
                <span>
                  {activeSearchIndex + 1}/{searchMatches.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setActiveSearchIndex(
                      (i) => (i - 1 + searchMatches.length) % searchMatches.length
                    )
                  }
                  aria-label="Previous search match"
                  className="p-0.5 hover:text-[#F0EEE6]"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveSearchIndex((i) => (i + 1) % searchMatches.length)
                  }
                  aria-label="Next search match"
                  className="p-0.5 hover:text-[#F0EEE6]"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            )}

            {validatedSpans.length > 0 && (
              <div className="inline-flex items-center gap-1 rounded border border-[#343430] bg-[#1B1B19] px-2 py-0.5 text-[11px] text-[#A6A59F]">
                <span className="text-[#5E9E7C] font-medium">
                  Evidence {activeSpanIdx >= 0 ? activeSpanIdx + 1 : 0}/{validatedSpans.length}
                </span>
                <button
                  type="button"
                  onClick={() => handleStepEvidence(-1)}
                  aria-label="Previous evidence span"
                  className="p-0.5 hover:text-[#F0EEE6]"
                >
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStepEvidence(1)}
                  aria-label="Next evidence span"
                  className="p-0.5 hover:text-[#F0EEE6]"
                >
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          {/* Right: Entity Lens + Typography & Width Controls */}
          <div className="flex items-center gap-2 relative">
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowEntityLensMenu((v) => !v)}
                aria-expanded={showEntityLensMenu}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded border text-[11.5px] transition-colors ${
                  anyEntityLensEnabled
                    ? 'border-[#D97757]/60 bg-[#D97757]/12 text-[#F0EEE6]'
                    : 'border-[#343430] bg-[#1B1B19] text-[#A6A59F] hover:text-[#F0EEE6]'
                }`}
              >
                <Eye className="w-3.5 h-3.5 text-[#D97757]" />
                <span>Entity lens</span>
              </button>

              {showEntityLensMenu && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-xl border border-[#343430] bg-[#1B1B19] p-2.5 shadow-2xl z-30 space-y-1.5">
                  <div className="flex items-center justify-between pb-1 border-b border-[#343430] text-[10.5px] uppercase tracking-wider text-[#A6A59F]">
                    <span>Highlight entities</span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextState = !anyEntityLensEnabled;
                        setEnabledEntityTypes({
                          PERSON: nextState,
                          ORGANIZATION: nextState,
                          PROJECT: nextState,
                          TECHNOLOGY: nextState,
                          LOCATION: nextState,
                          PUBLICATION: nextState,
                          CONCEPT: nextState,
                        });
                      }}
                      className="text-[#D97757] hover:underline normal-case"
                    >
                      {anyEntityLensEnabled ? 'Clear' : 'All'}
                    </button>
                  </div>

                  {ENTITY_LENS_CATEGORIES.map(({ type, label }) => {
                    const colors = TYPE_COLORS[type];
                    const checked = enabledEntityTypes[type];
                    return (
                      <label
                        key={type}
                        className="flex items-center justify-between px-1.5 py-1 rounded hover:bg-[#242422] cursor-pointer text-[12px] text-[#F0EEE6]"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: colors.bg }}
                          />
                          <span>{label}</span>
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEnabledEntityTypes((prev) => ({
                              ...prev,
                              [type]: !prev[type],
                            }))
                          }
                          className="accent-[#D97757]"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Font size */}
            <div className="inline-flex rounded border border-[#343430] bg-[#1B1B19] p-0.5 text-[10.5px]">
              {(['sm', 'md', 'lg'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setFontSize(sz)}
                  className={`px-1.5 py-0.5 rounded uppercase transition-colors ${
                    fontSize === sz
                      ? 'bg-[#242422] text-[#F0EEE6] font-medium'
                      : 'text-[#A6A59F] hover:text-[#F0EEE6]'
                  }`}
                  title={`Font size ${sz.toUpperCase()}`}
                >
                  {sz === 'sm' ? 'A-' : sz === 'md' ? 'A' : 'A+'}
                </button>
              ))}
            </div>

            {/* Fit-to-width */}
            <button
              type="button"
              onClick={() => setFitToWidth((v) => !v)}
              aria-pressed={fitToWidth}
              className={`px-2 h-7 rounded border text-[11px] transition-colors ${
                fitToWidth
                  ? 'border-[#D97757]/60 bg-[#242422] text-[#F0EEE6]'
                  : 'border-[#343430] bg-[#1B1B19] text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
              title="Toggle fit-to-width reading mode"
            >
              {fitToWidth ? 'Comfortable' : 'Fit width'}
            </button>

            {/* Expanded reading mode */}
            <button
              type="button"
              onClick={onToggleExpandedReading}
              aria-pressed={isExpandedReading}
              title={isExpandedReading ? 'Exit expanded reading mode' : 'Expand reading mode'}
              className="p-1.5 rounded border border-[#343430] bg-[#1B1B19] text-[#A6A59F] hover:text-[#F0EEE6]"
            >
              {isExpandedReading ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Main Tab Body */}
      <div ref={readerScrollRef} className="flex-1 overflow-y-auto">
        {activeTab === 'document' && (
          <div className={`mx-auto px-6 py-7 space-y-6 ${fitToWidth ? 'max-w-full' : 'max-w-[74ch]'}`}>
            {/* Offset Limitation Notice if unanchored evidence exists */}
            {intelligence.unanchoredEvidence.length > 0 && (
              <div className="rounded-lg border border-[#D97757]/35 bg-[#1B1B19] px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] text-[#A6A59F]">
                <AlertTriangle className="w-4 h-4 text-[#D97757] shrink-0 mt-0.5" />
                <span>
                  {intelligence.unanchoredEvidence.length} evidence record(s) have unavailable or offset-mismatched character positions and appear in the Evidence tab rather than inline highlights.
                </span>
              </div>
            )}

            {/* Editorial Reading Surface */}
            <article
              className={`font-sans text-[#F0EEE6] whitespace-pre-wrap selection:bg-[#D97757]/25 ${fontSizeClass}`}
            >
              {renderAnnotatedText()}
            </article>

            {/* Lexical Grounding Clarification */}
            <footer className="pt-4 border-t border-[#343430] flex items-start gap-2.5 text-[11.5px] text-[#A6A59F]">
              <CheckCircle2 className="w-4 h-4 text-[#5E9E7C] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Inline evidence spans verify exact lexical presence at stored character offsets in{' '}
                <span className="font-mono text-[#F0EEE6]">{document.id}</span>. Quotation presence confirms source-text attribution and does not establish factual truth or semantic entailment.
              </p>
            </footer>
          </div>
        )}

        {activeTab === 'claims' && (
          <div className="max-w-4xl mx-auto p-6 space-y-2.5">
            {intelligence.claims.length === 0 ? (
              <div className="p-10 text-center text-[13px] text-[#A6A59F] border border-[#343430] rounded-xl bg-[#1B1B19]">
                No structured claims have been extracted from this document yet.
              </div>
            ) : (
              intelligence.claims.map((clm) => {
                const sub = entityMap.get(clm.subject_id);
                const obj = entityMap.get(clm.object_id);
                const isContradiction =
                  (clm.contradiction_ids && clm.contradiction_ids.length > 0) ||
                  clm.polarity === 'negated';
                const matchingSpan = validatedSpans.find((s) => s.claim?.id === clm.id);

                return (
                  <div
                    key={clm.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      selectedClaimId === clm.id
                        ? 'border-[#D97757] bg-[#242422]'
                        : 'border-[#343430] bg-[#1B1B19] hover:border-[#A6A59F]/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-[13px]">
                        <button
                          type="button"
                          onClick={() => sub && onSelectEntity(sub)}
                          className="font-medium text-[#F0EEE6] hover:text-[#D97757] transition-colors"
                        >
                          {sub?.canonical_name || clm.subject_id}
                        </button>
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded border border-[#343430] bg-[#141413] text-[#D97757]">
                          {clm.polarity === 'negated' ? `¬ ${clm.predicate}` : clm.predicate}
                        </span>
                        <button
                          type="button"
                          onClick={() => obj && onSelectEntity(obj)}
                          className="font-medium text-[#F0EEE6] hover:text-[#D97757] transition-colors"
                        >
                          {obj?.canonical_name || clm.object_id}
                        </button>
                      </div>

                      <div className="flex items-center gap-2 text-[11px]">
                        {isContradiction && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#D46A5E]/15 border border-[#D46A5E]/40 text-[#E07A7A]">
                            <ShieldAlert className="w-3 h-3" />
                            <span>Contradiction</span>
                          </span>
                        )}
                        <span className="font-mono text-[#5E9E7C]">
                          {(clm.confidence * 100).toFixed(0)}%
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px]">
                      {matchingSpan && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectEvidenceSpan(matchingSpan);
                            onTabChange('document');
                          }}
                          className="px-2.5 py-1 rounded border border-[#343430] bg-[#141413] text-[#F0EEE6] hover:border-[#D97757] transition-colors"
                        >
                          Locate quotation
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenEvidenceDrawer(clm)}
                        className="px-2.5 py-1 rounded border border-[#343430] bg-[#141413] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                      >
                        Inspect evidence
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInAtlas({ claimId: clm.id })}
                        className="px-2.5 py-1 rounded border border-[#343430] bg-[#141413] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                      >
                        Open in Atlas
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'evidence' && (
          <div className="max-w-4xl mx-auto p-6 space-y-3">
            {intelligence.evidence.length === 0 ? (
              <div className="p-10 text-center text-[13px] text-[#A6A59F] border border-[#343430] rounded-xl bg-[#1B1B19]">
                No evidence quotations are linked to this document yet.
              </div>
            ) : (
              intelligence.evidence.map((ev: Evidence) => {
                const validated = validatedSpans.find((s) => s.evidence.id === ev.id);
                const claim = intelligence.claims.find((c) => c.id === ev.claim_id);

                return (
                  <div
                    key={ev.id}
                    className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                      selectedEvidenceId === ev.id
                        ? 'border-[#5E9E7C] bg-[#242422]'
                        : 'border-[#343430] bg-[#1B1B19]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2">
                        {validated ? (
                          <span className="inline-flex items-center gap-1 text-[#5E9E7C]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{validated.validationNote}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#D97757]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Offsets unavailable or mismatched</span>
                          </span>
                        )}
                      </div>

                      <span className="font-mono text-[#A6A59F]">
                        [{ev.char_offset_start}:{ev.char_offset_end}]
                        {ev.page ? ` · p.${ev.page}` : ''}
                      </span>
                    </div>

                    <blockquote className="text-[13.5px] leading-relaxed text-[#F0EEE6] border-l-2 border-[#D97757] pl-3">
                      &ldquo;{ev.quote}&rdquo;
                    </blockquote>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {claim ? (
                        <span className="text-[11.5px] text-[#A6A59F]">
                          Claim:{' '}
                          <strong className="font-mono text-[#F0EEE6]">{claim.predicate}</strong>
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#787771]">Claim ID: {ev.claim_id}</span>
                      )}

                      <div className="flex items-center gap-2 text-[11.5px]">
                        {validated && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectEvidenceSpan(validated);
                              onTabChange('document');
                            }}
                            className="px-2.5 py-1 rounded border border-[#343430] bg-[#141413] text-[#F0EEE6] hover:border-[#5E9E7C] transition-colors"
                          >
                            Locate in document
                          </button>
                        )}
                        {claim && (
                          <button
                            type="button"
                            onClick={() => onSelectClaim(claim)}
                            className="px-2.5 py-1 rounded border border-[#343430] bg-[#141413] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                          >
                            Select claim
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'graph' && (
          <div className="h-full min-h-[420px]">
            <VaultDocumentGraph
              document={document}
              entities={intelligence.entities}
              claims={intelligence.claims}
              evidence={intelligence.evidence}
              selectedClaimId={selectedClaimId}
              selectedEntityId={selectedEntityId}
              onSelectEntity={onSelectEntity}
              onSelectClaim={onSelectClaim}
            />
          </div>
        )}

        {activeTab === 'metadata' && (
          <div className="max-w-3xl mx-auto p-6 space-y-4">
            <div className="rounded-xl border border-[#343430] bg-[#1B1B19] divide-y divide-[#343430]">
              {(
                [
                  { label: 'Document ID', value: document.id, copyable: true, mono: true },
                  {
                    label: 'Source URI',
                    value: document.source_uri || 'Unavailable',
                    copyable: Boolean(document.source_uri),
                    mono: true,
                  },
                  {
                    label: 'Publication Date',
                    value: document.publication_date || 'Not recorded',
                    copyable: false,
                    mono: false,
                  },
                  {
                    label: 'Content Hash',
                    value: placeholderHash
                      ? `${document.content_hash} (synthetic placeholder — not a cryptographic digest)`
                      : document.content_hash,
                    copyable: !placeholderHash,
                    mono: true,
                  },
                  {
                    label: 'Source Type',
                    value: document.source_type,
                    copyable: false,
                    mono: false,
                  },
                  {
                    label: 'Character Count',
                    value: `${document.raw_text.length.toLocaleString()} characters`,
                    copyable: false,
                    mono: false,
                  },
                  {
                    label: 'Page Count',
                    value: document.metadata?.total_pages
                      ? `${document.metadata.total_pages}`
                      : pageMarkers.length > 0
                      ? `${pageMarkers.length}`
                      : 'Not recorded',
                    copyable: false,
                    mono: false,
                  },
                  {
                    label: 'Ingestion Status',
                    value: docStatus,
                    copyable: false,
                    mono: false,
                  },
                  {
                    label: 'Ingestion Timestamp',
                    value: document.ingestion_timestamp || 'Unavailable',
                    copyable: false,
                    mono: true,
                  },
                  {
                    label: 'Last Processed',
                    value: document.metadata?.last_ingested_at || 'Not recorded',
                    copyable: false,
                    mono: true,
                  },
                  {
                    label: 'Extraction Cache',
                    value:
                      document.metadata?.cache_status ||
                      (document.source_type === 'synthetic'
                        ? 'Pre-seeded synthetic fixture'
                        : 'Not recorded'),
                    copyable: false,
                    mono: false,
                  },
                ] as Array<{ label: string; value: string; copyable: boolean; mono: boolean }>
              ).map((row) => (
                <div
                  key={row.label}
                  className="px-4 py-3 flex items-center justify-between gap-4 text-[12.5px]"
                >
                  <span className="text-[#A6A59F] shrink-0">{row.label}</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`text-[#F0EEE6] truncate ${row.mono ? 'font-mono text-[11.5px]' : ''}`}
                      title={row.value}
                    >
                      {row.value}
                    </span>
                    {row.copyable && (
                      <button
                        type="button"
                        onClick={() => handleCopy(row.label, row.value)}
                        aria-label={`Copy ${row.label}`}
                        className="p-1 rounded border border-[#343430] bg-[#141413] text-[#A6A59F] hover:text-[#F0EEE6] shrink-0"
                      >
                        {copiedField === row.label ? (
                          <Check className="w-3 h-3 text-[#5E9E7C]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
