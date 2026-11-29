import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  FileCode2,
  FileText,
  FlaskConical,
  GitBranch,
  Layers,
  Network,
  RotateCcw,
  SearchCheck,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DEMO_EDGES,
  DEMO_ENTITY_COLORS,
  DEMO_NODES,
  DemoEdge,
  DemoNode,
  EVALUATION_FACTS,
  FLOATING_DOCS,
  REASONING_HOPS,
  REASONING_QUESTION,
  STRESS_SOURCES,
  SYNTHETIC_CONFLICT,
  SYNTHETIC_CORPUS_RAW_TEXT,
} from './demoData';
import { LiveDemoTelemetry } from './useNoesisLiveDemo';

export interface StageRefs {
  openingLayer: React.RefObject<HTMLDivElement>;
  openingHeadline: React.RefObject<HTMLDivElement>;
  openingScrollCue: React.RefObject<HTMLDivElement>;
  docCards: React.MutableRefObject<Array<HTMLDivElement | null>>;
  docHighlights: React.MutableRefObject<Array<HTMLSpanElement | null>>;
  emergentChips: React.MutableRefObject<Array<HTMLDivElement | null>>;
  ingestionLayer: React.RefObject<HTMLDivElement>;
  ingestionFiles: React.MutableRefObject<Array<HTMLDivElement | null>>;
  ingestionStages: React.MutableRefObject<Array<HTMLDivElement | null>>;
  ingestionSpans: React.MutableRefObject<Array<HTMLDivElement | null>>;
  extractionLayer: React.RefObject<HTMLDivElement>;
  extractSentenceBox: React.RefObject<HTMLDivElement>;
  extractSubjectChip: React.RefObject<HTMLDivElement>;
  extractPredicateChip: React.RefObject<HTMLDivElement>;
  extractObjectChip: React.RefObject<HTMLDivElement>;
  extractQuoteCard: React.RefObject<HTMLDivElement>;
  graphLayer: React.RefObject<HTMLDivElement>;
  graphCameraGroup: React.RefObject<SVGGElement>;
  edgePaths: React.MutableRefObject<Record<string, SVGPathElement | null>>;
  edgeLabels: React.MutableRefObject<Record<string, SVGGElement | null>>;
  nodeGroups: React.MutableRefObject<Record<string, SVGGElement | null>>;
  reasoningQuestionBox: React.RefObject<HTMLDivElement>;
  reasoningHopCard: React.RefObject<HTMLDivElement>;
  reasoningConclusionPill: React.RefObject<HTMLDivElement>;
  evidenceLayer: React.RefObject<HTMLDivElement>;
  conflictLayer: React.RefObject<HTMLDivElement>;
  stressLayer: React.RefObject<HTMLDivElement>;
  amortizationLayer: React.RefObject<HTMLDivElement>;
  differentiationLayer: React.RefObject<HTMLDivElement>;
  closingLayer: React.RefObject<HTMLDivElement>;
}

interface PersistentStageProps {
  stageRefs: StageRefs;
  activeChapterId: string;
  activeHopIndex: number;
  isAutoplaying: boolean;
  liveTelemetry: LiveDemoTelemetry;
  excludedDocs: string[];
  onToggleExcludedDoc: (docId: string) => void;
  onResetStressLab: () => void;
  onReplay: () => void;
  onPlay: () => void;
  onNavigateToInvestigation?: () => void;
  onNavigateToAtlas?: () => void;
}

const NODE_BY_ID: Record<string, DemoNode> = Object.fromEntries(
  DEMO_NODES.map((n) => [n.id, n])
);

function buildEdgePath(edge: DemoEdge): { d: string; midX: number; midY: number } {
  const src = NODE_BY_ID[edge.source];
  const tgt = NODE_BY_ID[edge.target];
  if (!src || !tgt) return { d: '', midX: 0, midY: 0 };

  const dx = tgt.x - src.x;
  const dy = tgt.y - src.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;

  const startX = src.x + ux * (src.r + 5);
  const startY = src.y + uy * (src.r + 5);
  const endX = tgt.x - ux * (tgt.r + 9);
  const endY = tgt.y - uy * (tgt.r + 9);

  // Subtle organic curve perpendicular to edge vector
  const curveOffset = edge.id === 'edge_collaborated' ? 28 : -16;
  const ctrlX = (startX + endX) / 2 - uy * curveOffset;
  const ctrlY = (startY + endY) / 2 + ux * curveOffset;

  const midX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
  const midY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY;

  return {
    d: `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`,
    midX,
    midY,
  };
}

export const PersistentStage: React.FC<PersistentStageProps> = ({
  stageRefs,
  activeChapterId,
  activeHopIndex,
  isAutoplaying,
  liveTelemetry,
  excludedDocs,
  onToggleExcludedDoc,
  onResetStressLab,
  onReplay,
  onPlay,
  onNavigateToInvestigation,
  onNavigateToAtlas,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [quoteContextExpanded, setQuoteContextExpanded] = useState<boolean>(false);

  const edgeGeometries = useMemo(
    () =>
      Object.fromEntries(
        DEMO_EDGES.map((edge) => [edge.id, buildEdgePath(edge)])
      ),
    []
  );

  // Stress Lab computed survivability
  const stressState = useMemo(() => {
    const workedOnAlive = !excludedDocs.includes('DOC_DEMO_01');
    const foundedAlive = !excludedDocs.includes('DOC_DEMO_02');
    const developedPrimaryAlive = !excludedDocs.includes('DOC_DEMO_03');
    const developedBackupAlive = !excludedDocs.includes('DOC_DEMO_03B');
    const developedAlive = developedPrimaryAlive || developedBackupAlive;
    const usingAlternativePath = !developedPrimaryAlive && developedBackupAlive;
    const conclusionSurvives = workedOnAlive && foundedAlive && developedAlive;

    return {
      workedOnAlive,
      foundedAlive,
      developedPrimaryAlive,
      developedBackupAlive,
      developedAlive,
      usingAlternativePath,
      conclusionSurvives,
    };
  }, [excludedDocs]);

  const selectedNode = selectedNodeId ? NODE_BY_ID[selectedNodeId] : null;
  const selectedEdge = selectedEdgeId
    ? DEMO_EDGES.find((e) => e.id === selectedEdgeId) || null
    : null;

  const isGraphInteractive =
    activeChapterId === 'knowledge' && !isAutoplaying;

  const currentHop =
    REASONING_HOPS[Math.min(REASONING_HOPS.length - 1, Math.max(0, activeHopIndex))];

  const showConflictBranches = activeChapterId === 'conflicts';
  const showStressMode = activeChapterId === 'stress';
  const showEvidenceMode = activeChapterId === 'evidence';
  const showReasoningMode = activeChapterId === 'reasoning';

  return (
    <div className="inside-noesis-grid relative h-full w-full overflow-hidden bg-[#141413] select-none">
      {/* Subtle ambient radial vignette */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 65% at 50% 48%, rgba(217, 119, 87, 0.045) 0%, rgba(20, 20, 19, 0) 70%)',
        }}
      />

      {/* ===================================================================
          LAYER 1: OPENING SCENE (Documents at depths + emergent entities)
         =================================================================== */}
      <div
        ref={stageRefs.openingLayer}
        className="noesis-gpu pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
      >
        {/* Floating Research Documents */}
        {FLOATING_DOCS.map((doc, idx) => (
          <div
            key={doc.id}
            ref={(el) => {
              stageRefs.docCards.current[idx] = el;
            }}
            className="noesis-gpu absolute w-[260px] sm:w-[300px] rounded-xl border border-[#343430] bg-[#1B1B19]/92 p-4 shadow-2xl backdrop-blur-sm"
            style={{
              left: `${doc.x}%`,
              top: `${doc.y}%`,
              transform: `scale(${0.86 + doc.depth * 0.14})`,
              opacity: 0.72 + doc.depth * 0.22,
            }}
          >
            <div className="mb-2 flex items-center justify-between text-[11px] text-[#A6A59F]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#F0EEE6]">
                <FileText className="h-3.5 w-3.5 text-[#D97757]" />
                {doc.title}
              </span>
              <span className="rounded border border-[#343430] bg-[#242422] px-1.5 py-0.5 text-[10px] font-medium text-[#A6A59F]">
                {doc.format}
              </span>
            </div>

            <p className="text-[12px] leading-relaxed text-[#A6A59F]">
              {doc.excerpt.split(doc.highlight)[0]}
              <span
                ref={(el) => {
                  stageRefs.docHighlights.current[idx] = el;
                }}
                className="rounded-[3px] transition-colors"
              >
                {doc.highlight}
              </span>
              {doc.excerpt.split(doc.highlight)[1]}
            </p>

            {/* Emergent Entity Chip */}
            <div
              ref={(el) => {
                stageRefs.emergentChips.current[idx] = el;
              }}
              className="noesis-gpu mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#D97757]/50 bg-[#242422] px-2.5 py-1 text-[11px] font-medium text-[#F0EEE6] opacity-0 shadow-lg"
            >
              <span className="h-2 w-2 rounded-full bg-[#D97757]" />
              <span>
                {idx === 0
                  ? 'Project Horizon'
                  : idx === 1
                  ? 'Dr. Elena Mercer'
                  : idx === 2
                  ? 'Atlas Reasoning Engine'
                  : 'Nova Intelligence Platform'}
              </span>
            </div>
          </div>
        ))}

        {/* Opening Editorial Title */}
        <div
          ref={stageRefs.openingHeadline}
          className="noesis-gpu relative z-10 max-w-2xl px-6 text-center"
        >
          <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.24em] text-[#D97757]">
            Inside NOESIS
          </p>
          <h1 className="font-editorial text-[42px] sm:text-[56px] lg:text-[66px] leading-[1.05] text-[#F0EEE6]">
            From information to intelligence.
          </h1>
          <p className="mx-auto mt-4 max-w-md text-[14px] sm:text-[15px] leading-relaxed text-[#A6A59F]">
            See how raw documents become verifiable, multi-hop reasoning.
          </p>
        </div>

        {/* Scroll to explore + optional Replay / Play */}
        <div
          ref={stageRefs.openingScrollCue}
          className={`noesis-gpu absolute bottom-20 left-1/2 flex -translate-x-1/2 items-center gap-4 ${
            activeChapterId === 'opening' ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <span className="text-[12px] tracking-wide text-[#A6A59F]">
            Scroll to explore
          </span>
          <span className="h-3 w-[1px] bg-[#343430]" />
          <button
            type="button"
            onClick={onPlay}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#343430] bg-[#1B1B19]/90 px-3 py-1 text-[12px] text-[#F0EEE6] transition-colors hover:border-[#D97757] hover:bg-[#242422]"
          >
            <Sparkles className="h-3 w-3 text-[#D97757]" />
            <span>Play film</span>
          </button>
        </div>
      </div>

      {/* ===================================================================
          LAYER 2: CHAPTER 01 — INGESTION (Upload -> Parse -> Extract)
         =================================================================== */}
      <div
        ref={stageRefs.ingestionLayer}
        className="noesis-gpu pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-6 opacity-0"
      >
        <div className="w-full max-w-4xl">
          {/* Incoming file badges */}
          <div className="mb-6 flex flex-wrap items-center justify-center gap-3">
            {[
              { ext: 'PDF', name: 'incorporation_charter.pdf', icon: FileText },
              { ext: 'TXT', name: 'horizon_personnel_roster.txt', icon: FileText },
              { ext: 'MD', name: 'atlas_architecture_brief.md', icon: FileCode2 },
            ].map((file, idx) => {
              const Icon = file.icon;
              return (
                <div
                  key={file.name}
                  ref={(el) => {
                    stageRefs.ingestionFiles.current[idx] = el;
                  }}
                  className="noesis-gpu flex items-center gap-2.5 rounded-xl border border-[#343430] bg-[#1B1B19] px-3.5 py-2.5 shadow-lg"
                >
                  <span className="rounded bg-[#242422] px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#D97757] border border-[#343430]">
                    {file.ext}
                  </span>
                  <Icon className="h-3.5 w-3.5 text-[#A6A59F]" />
                  <span className="text-[12px] text-[#F0EEE6]">{file.name}</span>
                </div>
              );
            })}
          </div>

          {/* Pipeline Sequence: Upload -> Parse -> Extract */}
          <div className="mb-6 flex items-center justify-center gap-2 sm:gap-4">
            {['Upload', 'Parse', 'Extract'].map((step, idx) => (
              <React.Fragment key={step}>
                <div
                  ref={(el) => {
                    stageRefs.ingestionStages.current[idx] = el;
                  }}
                  className="noesis-gpu flex items-center gap-2 rounded-full border border-[#343430] bg-[#1B1B19] px-4 py-1.5 text-[12px] font-medium text-[#F0EEE6]"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D97757]" />
                  <span>{step}</span>
                </div>
                {idx < 2 && <ArrowRight className="h-3.5 w-3.5 text-[#A6A59F]" />}
              </React.Fragment>
            ))}
          </div>

          {/* Parsed Synthetic Corpus Spans */}
          <div className="mx-auto max-w-2xl rounded-2xl border border-[#343430] bg-[#1B1B19]/95 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-[#343430] pb-2.5">
              <span className="text-[12px] font-medium text-[#F0EEE6]">
                doc_val_001.txt
              </span>
              <span className="rounded-full border border-[#D97757]/40 bg-[#D97757]/10 px-2.5 py-0.5 text-[10px] font-medium tracking-wider text-[#D97757]">
                SYNTHETIC DEMONSTRATION CORPUS
              </span>
            </div>

            <div className="space-y-2">
              {DEMO_EDGES.map((edge, idx) => (
                <div
                  key={edge.id}
                  ref={(el) => {
                    stageRefs.ingestionSpans.current[idx] = el;
                  }}
                  className="noesis-gpu flex items-center justify-between gap-3 rounded-lg border border-[#343430]/80 bg-[#242422]/85 px-3 py-2 text-[12px]"
                >
                  <span className="text-[#F0EEE6]">"{edge.quote}"</span>
                  <span className="shrink-0 font-mono text-[10px] text-[#A6A59F]">
                    [{edge.charStart}:{edge.charEnd}]
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ===================================================================
          LAYER 3: CHAPTER 02 — KNOWLEDGE EXTRACTION (Sentence -> S / P / O)
         =================================================================== */}
      <div
        ref={stageRefs.extractionLayer}
        className="noesis-gpu pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center px-6 opacity-0"
      >
        {/* Source Sentence Spotlight */}
        <div
          ref={stageRefs.extractSentenceBox}
          className="noesis-gpu mb-7 rounded-2xl border border-[#D97757]/50 bg-[#1B1B19]/95 px-6 py-4 text-center shadow-2xl"
        >
          <div className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-[#A6A59F]">
            Highlighted Evidence Span · Offsets 44–88
          </div>
          <p className="font-editorial text-[22px] sm:text-[28px] text-[#F0EEE6]">
            "Dr. Elena Mercer founded QuantumBridge Labs."
          </p>
        </div>

        {/* Separated Subject / Predicate / Object Triplet */}
        <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-6">
          <div
            ref={stageRefs.extractSubjectChip}
            className="noesis-gpu flex items-center gap-2.5 rounded-full border border-[#8FA4E8] bg-[#1B1B19] px-4 py-2.5 shadow-xl"
          >
            <span className="h-3 w-3 rounded-full bg-[#6B8AFD]" />
            <div className="text-left">
              <div className="text-[10px] uppercase tracking-wider text-[#8FA4E8]">Person</div>
              <div className="text-[13px] font-medium text-[#F0EEE6]">Dr. Elena Mercer</div>
            </div>
          </div>

          <div
            ref={stageRefs.extractPredicateChip}
            className="noesis-gpu flex items-center gap-2 rounded-lg border border-[#D97757]/70 bg-[#242422] px-3.5 py-2 shadow-lg"
          >
            <span className="h-2 w-2 rotate-45 bg-[#D97757]" />
            <span className="font-mono text-[11px] font-semibold tracking-wider text-[#D97757]">
              FOUNDED
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-[#D97757]" />
          </div>

          <div
            ref={stageRefs.extractObjectChip}
            className="noesis-gpu flex items-center gap-2.5 rounded-full border border-[#D4A359] bg-[#1B1B19] px-4 py-2.5 shadow-xl"
          >
            <span className="h-3 w-3 rounded-full bg-[#D99B43]" />
            <div className="text-left">
              <div className="text-[10px] uppercase tracking-wider text-[#D4A359]">Organization</div>
              <div className="text-[13px] font-medium text-[#F0EEE6]">QuantumBridge Labs</div>
            </div>
          </div>
        </div>

        {/* Preserved Quotation Provenance Tether */}
        <div
          ref={stageRefs.extractQuoteCard}
          className="noesis-gpu mt-6 flex flex-col items-center"
        >
          <div className="h-6 w-[1px] border-l border-dashed border-[#5E9E7C]" />
          <div className="rounded-xl border border-[#5E9E7C]/45 bg-[#1B1B19]/95 px-4 py-2.5 text-center shadow-lg">
            <div className="text-[10px] uppercase tracking-wider text-[#5E9E7C]">
              Preserved Claim Provenance · clm_demo_02
            </div>
            <div className="mt-0.5 text-[12px] text-[#F0EEE6]">
              "Dr. Elena Mercer founded QuantumBridge Labs."
            </div>
          </div>
        </div>
      </div>

      {/* ===================================================================
          LAYER 4: PERSISTENT SVG KNOWLEDGE GRAPH (Ch 02->07 + Closing)
         =================================================================== */}
      <div
        ref={stageRefs.graphLayer}
        className="noesis-gpu absolute inset-0 z-10 flex items-center justify-center opacity-0"
      >
        <svg
          viewBox="0 0 1200 760"
          className="h-full w-full max-h-screen"
          preserveAspectRatio="xMidYMid meet"
          aria-label="NOESIS Knowledge Graph Visualization"
        >
          <defs>
            <marker
              id="noesis-arrow-default"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#787771" />
            </marker>
            <marker
              id="noesis-arrow-accent"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#D97757" />
            </marker>
            <marker
              id="noesis-arrow-sage"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#5E9E7C" />
            </marker>
            <marker
              id="noesis-arrow-coral"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#D46A5E" />
            </marker>
          </defs>

          {/* Camera-transformed SVG Group */}
          <g ref={stageRefs.graphCameraGroup} style={{ transformOrigin: '0px 0px' }}>
            {/* Base Graph Edges */}
            {DEMO_EDGES.map((edge) => {
              const geom = edgeGeometries[edge.id];
              const isSelected = selectedEdgeId === edge.id;
              const isInStressDim =
                showStressMode &&
                ((edge.id === 'edge_worked_on' && !stressState.workedOnAlive) ||
                  (edge.id === 'edge_founded' && !stressState.foundedAlive) ||
                  (edge.id === 'edge_developed_atlas' && !stressState.developedAlive));

              const isReasoningHopActive =
                showReasoningMode &&
                edge.inPrimaryReasoningPath &&
                ((edge.id === 'edge_worked_on' && activeHopIndex >= 0) ||
                  (edge.id === 'edge_founded' && activeHopIndex >= 1) ||
                  (edge.id === 'edge_developed_atlas' && activeHopIndex >= 2));

              const isDimmedInReasoning =
                showReasoningMode && !edge.inPrimaryReasoningPath;

              const isDimmedInConflict =
                showConflictBranches && edge.id !== 'edge_founded';

              const isHiddenForConflictSplit =
                showConflictBranches && edge.id === 'edge_founded';

              const isDimmedInEvidence =
                showEvidenceMode && edge.id !== 'edge_developed_atlas';

              const strokeColor =
                showStressMode && edge.id === 'edge_developed_atlas' && stressState.usingAlternativePath
                  ? '#5E9E7C'
                  : isReasoningHopActive || isSelected || (showEvidenceMode && edge.id === 'edge_developed_atlas')
                  ? '#D97757'
                  : edge.inPrimaryReasoningPath && showStressMode && !isInStressDim
                  ? '#5E9E7C'
                  : '#5A5954';

              const markerId =
                strokeColor === '#D97757'
                  ? 'url(#noesis-arrow-accent)'
                  : strokeColor === '#5E9E7C'
                  ? 'url(#noesis-arrow-sage)'
                  : 'url(#noesis-arrow-default)';

              const computedOpacity = isHiddenForConflictSplit
                ? 0
                : isInStressDim
                ? 0.2
                : isDimmedInReasoning || isDimmedInConflict || isDimmedInEvidence
                ? 0.14
                : 1;

              return (
                <g
                  key={edge.id}
                  ref={(el) => {
                    stageRefs.edgeLabels.current[`group_${edge.id}`] = el;
                  }}
                  style={{
                    opacity: computedOpacity,
                    transition: 'opacity 280ms ease',
                  }}
                >
                  <path
                    ref={(el) => {
                      stageRefs.edgePaths.current[edge.id] = el;
                    }}
                    d={geom.d}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={isReasoningHopActive || isSelected ? 2.8 : 1.9}
                    strokeDasharray={isInStressDim ? '5 5' : undefined}
                    markerEnd={markerId}
                    className={`noesis-edge-path ${isGraphInteractive ? 'cursor-pointer' : ''}`}
                    onClick={() => {
                      if (!isGraphInteractive) return;
                      setSelectedNodeId(null);
                      setSelectedEdgeId((prev) => (prev === edge.id ? null : edge.id));
                    }}
                  />

                  {/* Edge Predicate Label & Reified Claim Diamond */}
                  <g
                    ref={(el) => {
                      stageRefs.edgeLabels.current[edge.id] = el;
                    }}
                    transform={`translate(${geom.midX.toFixed(1)}, ${geom.midY.toFixed(1)})`}
                    className={isGraphInteractive ? 'cursor-pointer' : ''}
                    onClick={() => {
                      if (!isGraphInteractive) return;
                      setSelectedNodeId(null);
                      setSelectedEdgeId((prev) => (prev === edge.id ? null : edge.id));
                    }}
                  >
                    <rect
                      x={-54}
                      y={-11}
                      width={108}
                      height={22}
                      rx={6}
                      fill="#1B1B19"
                      stroke={
                        isReasoningHopActive || isSelected
                          ? '#D97757'
                          : showEvidenceMode && edge.id === 'edge_developed_atlas'
                          ? '#5E9E7C'
                          : '#343430'
                      }
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={3.5}
                      textAnchor="middle"
                      fill={isReasoningHopActive || isSelected ? '#F0EEE6' : '#A6A59F'}
                      fontSize="9.5"
                      fontFamily="Geist Mono, monospace"
                      fontWeight={500}
                    >
                      {edge.predicate}
                    </text>

                    {/* Claim Diamond visible in Evidence mode */}
                    {showEvidenceMode && edge.id === 'edge_developed_atlas' && (
                      <g transform="translate(0, -24)">
                        <polygon
                          points="0,-9 9,0 0,9 -9,0"
                          fill="#242422"
                          stroke="#D97757"
                          strokeWidth={1.6}
                        />
                        <text
                          x={0}
                          y={-14}
                          textAnchor="middle"
                          fill="#D97757"
                          fontSize="9"
                          fontFamily="Geist Mono, monospace"
                        >
                          Claim · {edge.claimId}
                        </text>
                      </g>
                    )}
                  </g>
                </g>
              );
            })}

            {/* Chapter 06: Diverging Conflict Branches directly in the graph */}
            {showConflictBranches && (
              <g>
                {/* Sage Green Affirmed Branch */}
                <path
                  d="M 446 244 Q 535 205 602 350"
                  fill="none"
                  stroke="#5E9E7C"
                  strokeWidth={2.5}
                  markerEnd="url(#noesis-arrow-sage)"
                />
                <g transform="translate(528, 232)">
                  <rect
                    x={-68}
                    y={-12}
                    width={136}
                    height={24}
                    rx={6}
                    fill="#1B1B19"
                    stroke="#5E9E7C"
                    strokeWidth={1.2}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fill="#5E9E7C"
                    fontSize="9.5"
                    fontFamily="Geist Mono, monospace"
                  >
                    AFFIRMED · FOUNDED
                  </text>
                </g>

                {/* Muted Coral Contested / Negated Branch */}
                <path
                  d="M 434 277 Q 486 410 592 385"
                  fill="none"
                  stroke="#D46A5E"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  markerEnd="url(#noesis-arrow-coral)"
                />
                <g transform="translate(492, 390)">
                  <rect
                    x={-72}
                    y={-12}
                    width={144}
                    height={24}
                    rx={6}
                    fill="#1B1B19"
                    stroke="#D46A5E"
                    strokeWidth={1.2}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fill="#D46A5E"
                    fontSize="9.5"
                    fontFamily="Geist Mono, monospace"
                  >
                    NEGATED · ¬ FOUNDED
                  </text>
                </g>
              </g>
            )}

            {/* Chapter 07: Alternative Corroborating Edge when primary DOC_DEMO_03 excluded */}
            {showStressMode && stressState.usingAlternativePath && (
              <g>
                <path
                  d="M 632 353 Q 715 268 836 245"
                  fill="none"
                  stroke="#5E9E7C"
                  strokeWidth={2.4}
                  markerEnd="url(#noesis-arrow-sage)"
                />
                <g transform="translate(722, 268)">
                  <rect
                    x={-66}
                    y={-11}
                    width={132}
                    height={22}
                    rx={6}
                    fill="#1B1B19"
                    stroke="#5E9E7C"
                    strokeWidth={1.2}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fill="#5E9E7C"
                    fontSize="9"
                    fontFamily="Geist Mono, monospace"
                  >
                    BACKUP · PATENT
                  </text>
                </g>
              </g>
            )}

            {/* Persistent Graph Nodes */}
            {DEMO_NODES.map((node) => {
              const colors = DEMO_ENTITY_COLORS[node.type] || DEMO_ENTITY_COLORS.DEFAULT;
              const isSelected = selectedNodeId === node.id;

              const isReasoningTarget =
                showReasoningMode &&
                ((activeHopIndex === 0 &&
                  (node.id === 'ent_project_horizon' || node.id === 'ent_mercer')) ||
                  (activeHopIndex === 1 &&
                    (node.id === 'ent_mercer' || node.id === 'ent_quantumbridge_labs')) ||
                  (activeHopIndex >= 2 &&
                    (node.id === 'ent_quantumbridge_labs' ||
                      node.id === 'ent_atlas_reasoning_engine')));

              const isPrimaryReasoningNode =
                node.id === 'ent_project_horizon' ||
                node.id === 'ent_mercer' ||
                node.id === 'ent_quantumbridge_labs' ||
                node.id === 'ent_atlas_reasoning_engine';

              const isDimmedReasoning = showReasoningMode && !isPrimaryReasoningNode;
              const isDimmedConflict =
                showConflictBranches &&
                node.id !== 'ent_mercer' &&
                node.id !== 'ent_quantumbridge_labs';
              const isDimmedEvidence =
                showEvidenceMode &&
                node.id !== 'ent_quantumbridge_labs' &&
                node.id !== 'ent_atlas_reasoning_engine';
              const isDimmedStress =
                showStressMode &&
                (!isPrimaryReasoningNode ||
                  (node.id === 'ent_atlas_reasoning_engine' && !stressState.conclusionSurvives));

              const nodeOpacity =
                isDimmedReasoning || isDimmedConflict || isDimmedEvidence
                  ? 0.16
                  : isDimmedStress
                  ? 0.25
                  : 1;

              return (
                <g
                  key={node.id}
                  data-node-id={node.id}
                  ref={(el) => {
                    stageRefs.nodeGroups.current[node.id] = el;
                  }}
                  transform={`translate(${node.x}, ${node.y})`}
                  className={isGraphInteractive ? 'cursor-pointer' : ''}
                  style={{
                    opacity: nodeOpacity,
                    transition: 'opacity 280ms ease',
                  }}
                  onClick={() => {
                    if (!isGraphInteractive) return;
                    setSelectedEdgeId(null);
                    setSelectedNodeId((prev) => (prev === node.id ? null : node.id));
                  }}
                >
                  {/* Active anchor / selection halo */}
                  {(isSelected || isReasoningTarget) && (
                    <circle
                      r={node.r + 11}
                      fill="none"
                      stroke={colors.border}
                      strokeWidth={1.6}
                      className="noesis-anchor-ring"
                    />
                  )}

                  {/* Subtle outer glow */}
                  <circle r={node.r + 4} fill={colors.glow} opacity={isSelected ? 0.9 : 0.45} />

                  {/* Node body */}
                  <circle
                    r={node.r}
                    fill="#1B1B19"
                    stroke={colors.bg}
                    strokeWidth={isSelected || isReasoningTarget ? 3 : 2.2}
                  />

                  {/* Inner category core */}
                  <circle r={6.5} fill={colors.bg} />

                  {/* Label Pill */}
                  <g transform={`translate(0, ${node.r + 17})`}>
                    <rect
                      x={-(node.label.length * 3.3 + 12)}
                      y={-10}
                      width={node.label.length * 6.6 + 24}
                      height={20}
                      rx={5}
                      fill="#141413"
                      fillOpacity={0.9}
                      stroke={isSelected ? colors.border : '#343430'}
                      strokeWidth={0.8}
                    />
                    <text
                      x={0}
                      y={3.5}
                      textAnchor="middle"
                      fill="#F0EEE6"
                      fontSize="11.5"
                      fontFamily="Geist Sans, sans-serif"
                      fontWeight={500}
                    >
                      {node.label}
                    </text>
                  </g>

                  {/* Category micro-tag */}
                  <text
                    x={0}
                    y={-(node.r + 9)}
                    textAnchor="middle"
                    fill={colors.border}
                    fontSize="8.5"
                    fontFamily="Geist Sans, sans-serif"
                    fontWeight={600}
                    letterSpacing="0.08em"
                  >
                    {node.type}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {/* Interactive Node / Edge Inspector (Chapter 03 when paused) */}
        {isGraphInteractive && (selectedNode || selectedEdge) && (
          <div className="pointer-events-auto absolute bottom-24 left-6 z-30 w-[min(90vw,340px)] rounded-xl border border-[#343430] bg-[#1B1B19]/95 p-4 shadow-2xl backdrop-blur-md">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div>
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#D97757]">
                  {selectedNode ? selectedNode.type : `CLAIM · ${selectedEdge?.predicate}`}
                </span>
                <h3 className="text-[14px] font-semibold text-[#F0EEE6]">
                  {selectedNode ? selectedNode.label : selectedEdge?.docTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedNodeId(null);
                  setSelectedEdgeId(null);
                }}
                className="rounded p-1 text-[#A6A59F] hover:bg-[#242422] hover:text-[#F0EEE6]"
                aria-label="Close inspector"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {selectedNode ? (
              <>
                <p className="text-[12px] leading-relaxed text-[#A6A59F]">
                  {selectedNode.description}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {selectedNode.aliases.map((alias) => (
                    <span
                      key={alias}
                      className="rounded border border-[#343430] bg-[#242422] px-2 py-0.5 text-[10px] text-[#A6A59F]"
                    >
                      {alias}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              selectedEdge && (
                <div className="space-y-2 text-[12px]">
                  <p className="rounded-lg border border-[#343430] bg-[#242422] p-2.5 text-[#F0EEE6]">
                    "{selectedEdge.quote}"
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-[#A6A59F]">
                    <span>Source: {selectedEdge.docId}</span>
                    <span className="font-mono text-[#5E9E7C]">
                      Conf {selectedEdge.confidence.toFixed(2)}
                    </span>
                  </div>
                </div>
              )
            )}
          </div>
        )}

        {/* Chapter 03 subtle explore hint */}
        {activeChapterId === 'knowledge' && !selectedNode && !selectedEdge && (
          <div className="pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2 rounded-full border border-[#343430] bg-[#1B1B19]/85 px-3.5 py-1 text-[11px] text-[#A6A59F] backdrop-blur-sm">
            {isAutoplaying
              ? 'Pause playback to click and inspect entities or relationships'
              : 'Click any node or relationship to inspect its record'}
          </div>
        )}
      </div>

      {/* ===================================================================
          CHAPTER 04 OVERLAY: QUESTION COMPOSER, HOP STEP, CONCLUSION
         =================================================================== */}
      <div
        ref={stageRefs.reasoningQuestionBox}
        className="noesis-gpu pointer-events-none absolute top-14 left-1/2 z-30 w-[min(92vw,520px)] -translate-x-1/2 opacity-0"
      >
        <div className="rounded-2xl border border-[#343430] bg-[#1B1B19]/92 px-4 py-3 shadow-2xl backdrop-blur-md">
          <div className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-[#D97757]">
            <span>Structured Multi-Hop Inquiry</span>
            <span className="text-[#A6A59F]">Hop {Math.min(3, activeHopIndex + 1)} / 3</span>
          </div>
          <p className="text-[13px] sm:text-[14px] font-medium text-[#F0EEE6]">
            {REASONING_QUESTION}
          </p>
        </div>
      </div>

      <div
        ref={stageRefs.reasoningHopCard}
        className="noesis-gpu pointer-events-none absolute bottom-24 left-6 z-30 w-[min(90vw,410px)] opacity-0"
      >
        <div className="rounded-xl border border-[#343430] bg-[#1B1B19]/95 p-3.5 shadow-2xl backdrop-blur-md">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="font-mono text-[#D97757]">
              {currentHop.fromLabel} {currentHop.directionLabel} {currentHop.toLabel}
            </span>
          </div>
          <p className="text-[12px] text-[#A6A59F]">"{currentHop.quote}"</p>
        </div>
      </div>

      <div
        ref={stageRefs.reasoningConclusionPill}
        className="noesis-gpu pointer-events-none absolute bottom-24 right-6 z-30 opacity-0"
      >
        <div className="rounded-xl border border-[#5E9E7C]/60 bg-[#1B1B19]/95 px-4 py-3 shadow-2xl backdrop-blur-md">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E9E7C]">
            {liveTelemetry.mode === 'live' ? 'Live Conclusion' : 'Verified Conclusion'}
          </div>
          <div className="mt-0.5 font-editorial text-[22px] text-[#F0EEE6]">
            {liveTelemetry.mode === 'live' && liveTelemetry.reasoningResult?.matching_entities?.[0]
              ? liveTelemetry.reasoningResult.matching_entities[0].canonical_name
              : 'Atlas Reasoning Engine'}
          </div>
        </div>
      </div>

      {/* ===================================================================
          CHAPTER 05 OVERLAY: REIFIED EVIDENCE CHAIN & CLICKABLE QUOTE
         =================================================================== */}
      <div
        ref={stageRefs.evidenceLayer}
        className="noesis-gpu pointer-events-none absolute inset-x-0 bottom-20 z-30 mx-auto flex w-[min(94vw,860px)] flex-col items-center gap-3 px-4 opacity-0"
      >
        <div
          className={`w-full rounded-2xl border border-[#343430] bg-[#1B1B19]/96 p-4 shadow-2xl backdrop-blur-md ${
            activeChapterId === 'evidence' ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {/* Chain Diagram: Entity -> Claim -> Evidence -> Document */}
          <div className="mb-3 flex flex-wrap items-center justify-center gap-1.5 text-[10px]">
            <span className="rounded-full border border-[#D4A359]/60 bg-[#242422] px-2 py-0.5 text-[#F0EEE6]">
              Entity · QuantumBridge Labs
            </span>
            <ArrowRight className="h-3 w-3 text-[#A6A59F]" />
            <span className="rounded border border-[#D97757]/60 bg-[#242422] px-2 py-0.5 font-mono text-[#D97757]">
              Claim · DEVELOPED (a72b5e...)
            </span>
            <ArrowRight className="h-3 w-3 text-[#A6A59F]" />
            <span className="rounded border border-[#5E9E7C]/60 bg-[#242422] px-2 py-0.5 text-[#5E9E7C]">
              Evidence · [89:145]
            </span>
            <ArrowRight className="h-3 w-3 text-[#A6A59F]" />
            <span className="rounded border border-[#343430] bg-[#242422] px-2 py-0.5 text-[#F0EEE6]">
              Document · DOC_DEMO_03
            </span>
          </div>

          {/* Clickable Quotation Inspection */}
          <button
            type="button"
            onClick={() => setQuoteContextExpanded((v) => !v)}
            className="w-full rounded-xl border border-[#5E9E7C]/45 bg-[#242422]/90 px-4 py-3 text-left transition-colors hover:border-[#5E9E7C] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5E9E7C]"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#5E9E7C]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <SearchCheck className="h-3.5 w-3.5" />
                Exact verified span · Click to {quoteContextExpanded ? 'collapse' : 'inspect'} source context
              </span>
              <span className="font-mono text-[10px] text-[#A6A59F]">
                raw_text[89:145] == quote
              </span>
            </div>
            <p className="mt-1.5 text-[14px] font-medium text-[#F0EEE6]">
              "QuantumBridge Labs developed the Atlas Reasoning Engine."
            </p>
            {quoteContextExpanded && (
              <div className="mt-3 border-t border-[#343430] pt-2.5 text-[12px] leading-relaxed text-[#A6A59F]">
                <span>{SYNTHETIC_CORPUS_RAW_TEXT.slice(0, 89)}</span>
                <mark className="rounded bg-[#5E9E7C]/25 px-1 text-[#F0EEE6]">
                  {SYNTHETIC_CORPUS_RAW_TEXT.slice(89, 145)}
                </mark>
                <span>{SYNTHETIC_CORPUS_RAW_TEXT.slice(145)}</span>
              </div>
            )}
          </button>

          <p className="mt-2.5 text-center text-[11px] text-[#A6A59F]">
            Lexical quotation verification confirms exact source-text presence — not absolute factual truth.
          </p>
        </div>
      </div>

      {/* ===================================================================
          CHAPTER 06 OVERLAY: GRAPH-EMERGENT CONTRADICTION QUOTATIONS
         =================================================================== */}
      <div
        ref={stageRefs.conflictLayer}
        className="noesis-gpu pointer-events-none absolute inset-x-0 bottom-24 z-30 mx-auto w-[min(94vw,860px)] px-4 opacity-0"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#D46A5E]/50 bg-[#1B1B19]/95 px-3 py-1 text-[11px] text-[#F0EEE6]">
            <ShieldAlert className="h-3.5 w-3.5 text-[#D46A5E]" />
            <span>{SYNTHETIC_CONFLICT.label} · Conflicting evidence exposed for investigation</span>
          </div>

          <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Affirmed Branch Quote */}
            <div className="rounded-xl border border-[#5E9E7C]/50 bg-[#1B1B19]/95 p-3.5 shadow-xl backdrop-blur-md">
              <div className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-[#5E9E7C]">
                <span>Affirmed Claim</span>
                <span>{SYNTHETIC_CONFLICT.affirmed.docId}</span>
              </div>
              <p className="text-[12.5px] text-[#F0EEE6]">
                "{SYNTHETIC_CONFLICT.affirmed.quote}"
              </p>
            </div>

            {/* Negated / Contested Branch Quote */}
            <div className="rounded-xl border border-[#D46A5E]/50 bg-[#1B1B19]/95 p-3.5 shadow-xl backdrop-blur-md">
              <div className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-[#D46A5E]">
                <span>Opposing Claim</span>
                <span>{SYNTHETIC_CONFLICT.negated.docId}</span>
              </div>
              <p className="text-[12.5px] text-[#F0EEE6]">
                "{SYNTHETIC_CONFLICT.negated.quote}"
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ===================================================================
          CHAPTER 07 OVERLAY: INTERACTIVE EVIDENCE STRESS LAB
         =================================================================== */}
      <div
        ref={stageRefs.stressLayer}
        className="noesis-gpu pointer-events-none absolute inset-x-0 bottom-20 z-30 mx-auto w-[min(94vw,880px)] px-4 opacity-0"
      >
        <div
          className={`rounded-2xl border border-[#343430] bg-[#1B1B19]/96 p-4 shadow-2xl backdrop-blur-md ${
            activeChapterId === 'stress' ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-[#D97757]" />
              <span className="text-[12px] font-medium text-[#F0EEE6]">
                Source Removal Testing
              </span>
              <span className="rounded-full border border-[#343430] bg-[#242422] px-2 py-0.5 text-[10px] text-[#A6A59F]">
                {liveTelemetry.mode === 'live' ? 'Live ablation API' : 'Synthetic demonstration'}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  stressState.conclusionSurvives
                    ? 'border-[#5E9E7C]/60 bg-[#5E9E7C]/15 text-[#5E9E7C]'
                    : 'border-[#D46A5E]/60 bg-[#D46A5E]/15 text-[#D46A5E]'
                }`}
              >
                {stressState.conclusionSurvives ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {stressState.usingAlternativePath
                        ? 'Alternative path supports conclusion'
                        : 'Atlas Reasoning Engine supported'}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Insufficient evidence.</span>
                  </>
                )}
              </span>

              <button
                type="button"
                onClick={onResetStressLab}
                className="inline-flex items-center gap-1 rounded-lg border border-[#343430] bg-[#242422] px-2.5 py-1 text-[11px] text-[#F0EEE6] transition-colors hover:border-[#D97757]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {/* Toggle Pills for Supporting Sources */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {STRESS_SOURCES.map((src) => {
              const isExcluded = excludedDocs.includes(src.id);
              return (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => onToggleExcludedDoc(src.id)}
                  className={`flex flex-col rounded-xl border px-3 py-2 text-left transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D97757] ${
                    isExcluded
                      ? 'border-[#D46A5E]/40 bg-[#141413]/70 opacity-60'
                      : src.isAlternativeBackup && stressState.usingAlternativePath
                      ? 'border-[#5E9E7C] bg-[#5E9E7C]/10'
                      : 'border-[#343430] bg-[#242422] hover:border-[#A6A59F]/60'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1 text-[11px]">
                    <span className="font-medium text-[#F0EEE6] truncate">{src.title}</span>
                    <span
                      className={`shrink-0 text-[10px] font-mono ${
                        isExcluded ? 'text-[#D46A5E]' : 'text-[#5E9E7C]'
                      }`}
                    >
                      {isExcluded ? 'EXCLUDED' : 'ACTIVE'}
                    </span>
                  </div>
                  <span className="mt-0.5 text-[10px] text-[#A6A59F]">{src.role}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ===================================================================
          LAYER 5: CHAPTER 08 — INTELLIGENCE AMORTIZATION
         =================================================================== */}
      <div
        ref={stageRefs.amortizationLayer}
        className="noesis-gpu pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-6 opacity-0"
      >
        <div className="w-full max-w-5xl space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Left: Repeated Neural Answering */}
            <div className="rounded-2xl border border-[#343430] bg-[#1B1B19]/92 p-5">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#F0EEE6]">
                  Repeated Neural Answering
                </span>
                <span className="text-[11px] text-[#A6A59F]">Per uncached NL request</span>
              </div>

              <div className="space-y-2.5">
                {['Query A · Researcher', 'Query B · Organization', 'Query C · 3-Hop Target'].map(
                  (q) => (
                    <div
                      key={q}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#343430] bg-[#242422] px-3 py-2 text-[11px]"
                    >
                      <span className="text-[#F0EEE6]">{q}</span>
                      <span className="text-[#A6A59F]">Retrieve → Model inference</span>
                    </div>
                  )
                )}
              </div>

              <div className="mt-4 flex items-baseline justify-between border-t border-[#343430] pt-3">
                <span className="text-[11px] text-[#A6A59F]">
                  Measured warm local LLM (qwen3:4b)
                </span>
                <span className="font-mono text-[15px] font-semibold text-[#D97757]">
                  {EVALUATION_FACTS.warmLlmLatencySec} s / query
                </span>
              </div>
            </div>

            {/* Right: Reusable Symbolic Knowledge */}
            <div className="rounded-2xl border border-[#5E9E7C]/50 bg-[#1B1B19]/95 p-5 shadow-2xl">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#F0EEE6]">
                  Reusable Symbolic Knowledge
                </span>
                <span className="rounded-full bg-[#5E9E7C]/15 px-2 py-0.5 text-[10px] font-medium text-[#5E9E7C]">
                  Extract once · Reuse claims
                </span>
              </div>

              {/* Animated Symbolic Pulse SVG */}
              <svg viewBox="0 0 420 148" className="w-full">
                <line
                  x1="36"
                  y1="38"
                  x2="205"
                  y2="74"
                  stroke="#5E9E7C"
                  strokeWidth="2"
                  strokeDasharray="6 6"
                  className="noesis-flow-dash"
                />
                <line
                  x1="36"
                  y1="74"
                  x2="205"
                  y2="74"
                  stroke="#D97757"
                  strokeWidth="2"
                  strokeDasharray="6 6"
                  className="noesis-flow-dash"
                />
                <line
                  x1="36"
                  y1="110"
                  x2="205"
                  y2="74"
                  stroke="#6B8AFD"
                  strokeWidth="2"
                  strokeDasharray="6 6"
                  className="noesis-flow-dash"
                />
                <line
                  x1="205"
                  y1="74"
                  x2="375"
                  y2="74"
                  stroke="#5E9E7C"
                  strokeWidth="2.4"
                  strokeDasharray="6 6"
                  className="noesis-flow-dash"
                />

                {[
                  { y: 38, label: 'Q1' },
                  { y: 74, label: 'Q2' },
                  { y: 110, label: 'Q3' },
                ].map((q) => (
                  <g key={q.label} transform={`translate(30, ${q.y})`}>
                    <circle r="13" fill="#242422" stroke="#343430" />
                    <text
                      x="0"
                      y="4"
                      textAnchor="middle"
                      fill="#F0EEE6"
                      fontSize="10"
                      fontFamily="Geist Mono, monospace"
                    >
                      {q.label}
                    </text>
                  </g>
                ))}

                <g transform="translate(205, 74)">
                  <rect
                    x="-62"
                    y="-22"
                    width="124"
                    height="44"
                    rx="10"
                    fill="#242422"
                    stroke="#5E9E7C"
                    strokeWidth="1.5"
                  />
                  <text
                    x="0"
                    y="-2"
                    textAnchor="middle"
                    fill="#F0EEE6"
                    fontSize="11"
                    fontWeight="500"
                  >
                    Verified Claims
                  </text>
                  <text
                    x="0"
                    y="12"
                    textAnchor="middle"
                    fill="#5E9E7C"
                    fontSize="9.5"
                    fontFamily="Geist Mono, monospace"
                  >
                    &amp; Evidence Spans
                  </text>
                </g>

                <g transform="translate(375, 74)">
                  <circle r="20" fill="#242422" stroke="#5E9E7C" strokeWidth="1.6" />
                  <text
                    x="0"
                    y="4"
                    textAnchor="middle"
                    fill="#F0EEE6"
                    fontSize="9.5"
                    fontWeight="500"
                  >
                    Answer
                  </text>
                </g>
              </svg>

              <div className="mt-2 grid grid-cols-2 gap-3 border-t border-[#343430] pt-3 text-[11px]">
                <div>
                  <div className="text-[#A6A59F]">Graph traversal (NVS-100, n=100)</div>
                  <div className="font-mono text-[14px] font-semibold text-[#5E9E7C]">
                    {EVALUATION_FACTS.graphTraversalMeanMs} ms mean
                  </div>
                </div>
                <div>
                  <div className="text-[#A6A59F]">End-to-end structured query</div>
                  <div className="font-mono text-[14px] font-semibold text-[#F0EEE6]">
                    {EVALUATION_FACTS.endToEndStructuredMeanMs} ms mean
                  </div>
                </div>
              </div>
            </div>
          </div>

          <p className="text-center text-[11px] text-[#A6A59F]">
            Measured on NVS-100 (100 structured cases, 0 LLM calls/query) &amp; local qwen3:4b baseline. Novel natural-language phrasing still invokes model planning.
          </p>
        </div>
      </div>

      {/* ===================================================================
          LAYER 6: CHAPTER 09 — DIFFERENTIATION
         =================================================================== */}
      <div
        ref={stageRefs.differentiationLayer}
        className="noesis-gpu pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-6 opacity-0"
      >
        <div className="w-full max-w-5xl space-y-5">
          {/* Architecture Flow Comparison */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-[#343430] bg-[#1B1B19]/90 p-4">
              <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-[#A6A59F]">
                Conventional answer-oriented flow
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#A6A59F]">
                <span className="rounded border border-[#343430] bg-[#242422] px-2.5 py-1 text-[#F0EEE6]">
                  Question
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
                <span className="rounded border border-[#343430] bg-[#242422] px-2.5 py-1">
                  Retrieval / Model
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
                <span className="rounded border border-[#343430] bg-[#242422] px-2.5 py-1 text-[#F0EEE6]">
                  Answer
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-[#D97757]/55 bg-[#1B1B19]/95 p-4 shadow-xl">
              <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-[#D97757]">
                NOESIS investigation architecture
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[#F0EEE6]">
                {['Question', 'Entity anchor', 'Knowledge graph', 'Reasoning path', 'Evidence'].map(
                  (node, i, arr) => (
                    <React.Fragment key={node}>
                      <span className="rounded border border-[#D97757]/40 bg-[#242422] px-2 py-1">
                        {node}
                      </span>
                      {i < arr.length - 1 && (
                        <ArrowRight className="h-3 w-3 text-[#D97757]" />
                      )}
                    </React.Fragment>
                  )
                )}
              </div>
            </div>
          </div>

          {/* Six Core Capabilities */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              { label: 'Explicit relationship traversal', icon: GitBranch },
              { label: 'Inspectable reasoning paths', icon: Compass },
              { label: 'Claim-level provenance', icon: Layers },
              { label: 'Contradiction analysis', icon: ShieldAlert },
              { label: 'Source-removal testing', icon: FlaskConical },
              { label: 'Local inference', icon: Network },
            ].map(({ label, icon: Icon }) => (
              <div
                key={label}
                className="flex items-center gap-3 rounded-xl border border-[#343430] bg-[#1B1B19]/92 px-3.5 py-3"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#343430] bg-[#242422]">
                  <Icon className="h-4 w-4 text-[#D97757]" />
                </div>
                <span className="text-[12.5px] font-medium text-[#F0EEE6]">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ===================================================================
          LAYER 7: CLOSING SCENE
         =================================================================== */}
      <div
        ref={stageRefs.closingLayer}
        className="noesis-gpu pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-6 opacity-0"
      >
        <div
          className={`max-w-lg rounded-2xl border border-[#343430] bg-[#1B1B19] px-7 py-7 text-center shadow-2xl ${
            activeChapterId === 'closing' ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-md border border-[#343430] bg-[#242422] px-2.5 py-1">
            <span className="font-mono text-[11px] font-semibold text-[#D97757]">N</span>
            <span className="text-[11px] font-semibold tracking-wider text-[#F0EEE6]">NOESIS</span>
          </div>

          <h2 className="font-editorial text-[36px] sm:text-[46px] leading-tight text-[#F0EEE6]">
            Intelligence you can inspect.
          </h2>
          <p className="mt-2 text-[13px] tracking-wide text-[#A6A59F]">
            Sources. Relationships. Reasoning. Evidence.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onNavigateToInvestigation}
              className="inline-flex items-center gap-2 rounded-xl bg-[#D97757] px-5 py-2.5 text-[13px] font-medium text-[#141413] transition-colors hover:bg-[#E08A6C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0EEE6]"
            >
              <span>Start investigating</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onNavigateToAtlas}
              className="inline-flex items-center gap-2 rounded-xl border border-[#343430] bg-[#242422] px-5 py-2.5 text-[13px] font-medium text-[#F0EEE6] transition-colors hover:border-[#A6A59F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97757]"
            >
              <Network className="h-4 w-4 text-[#D97757]" />
              <span>Explore the Knowledge Atlas</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onReplay}
            className="mt-4 inline-flex items-center gap-1.5 text-[11.5px] text-[#A6A59F] transition-colors hover:text-[#F0EEE6]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Replay demonstration</span>
          </button>
        </div>
      </div>
    </div>
  );
};
