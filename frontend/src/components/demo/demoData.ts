import { EntityType } from '../../types';

/** Entity category color tokens matching InvestigationWorkspace.tsx */
export const DEMO_ENTITY_COLORS: Record<
  EntityType | 'DEFAULT',
  { bg: string; border: string; glow: string; label: string }
> = {
  PERSON: { bg: '#6B8AFD', border: '#8FA4E8', glow: 'rgba(107, 138, 253, 0.25)', label: 'Person' },
  ORGANIZATION: { bg: '#D99B43', border: '#D4A359', glow: 'rgba(217, 155, 67, 0.25)', label: 'Organization' },
  PROJECT: { bg: '#D97757', border: '#E08A6C', glow: 'rgba(217, 119, 87, 0.25)', label: 'Project' },
  TECHNOLOGY: { bg: '#5E9E7C', border: '#74B091', glow: 'rgba(94, 158, 124, 0.25)', label: 'Technology' },
  LOCATION: { bg: '#4B93A6', border: '#62A4B5', glow: 'rgba(75, 147, 166, 0.25)', label: 'Location' },
  PUBLICATION: { bg: '#A35D6A', border: '#B87481', glow: 'rgba(163, 93, 106, 0.25)', label: 'Publication' },
  CONCEPT: { bg: '#8C8B82', border: '#A6A59F', glow: 'rgba(140, 139, 130, 0.25)', label: 'Concept' },
  DEFAULT: { bg: '#D97757', border: '#E08A6C', glow: 'rgba(217, 119, 87, 0.25)', label: 'Entity' },
};

export interface DemoChapterMeta {
  id: string;
  navCode?: string;
  navLabel?: string;
  headline: string;
  subtitle: string;
  /** Normalized start and end in [0, 1] along the master timeline */
  startProgress: number;
  endProgress: number;
  /** Scroll multiplier relative to viewport height */
  scrollHeightVh: number;
}

export const DEMO_CHAPTERS: DemoChapterMeta[] = [
  {
    id: 'opening',
    headline: 'From information to intelligence.',
    subtitle: 'Documents hold fragments. NOESIS connects them into inspectable knowledge.',
    startProgress: 0.0,
    endProgress: 0.09,
    scrollHeightVh: 110,
  },
  {
    id: 'sources',
    navCode: '01',
    navLabel: 'Sources',
    headline: 'Start with your sources.',
    subtitle: 'Files enter a traceable ingestion pipeline and split into verifiable spans.',
    startProgress: 0.09,
    endProgress: 0.18,
    scrollHeightVh: 110,
  },
  {
    id: 'extraction',
    navCode: '02',
    navLabel: 'Extraction',
    headline: 'Knowledge has structure.',
    subtitle: 'Each verified statement separates into typed entities, a claim, and its exact quote.',
    startProgress: 0.18,
    endProgress: 0.28,
    scrollHeightVh: 120,
  },
  {
    id: 'knowledge',
    navCode: '03',
    navLabel: 'Knowledge',
    headline: 'Everything is connected.',
    subtitle: 'Extracted claims assemble into an explicit, directional knowledge graph.',
    startProgress: 0.28,
    endProgress: 0.38,
    scrollHeightVh: 120,
  },
  {
    id: 'reasoning',
    navCode: '04',
    navLabel: 'Reasoning',
    headline: 'Follow the reasoning.',
    subtitle: 'Multi-hop queries traverse verified relationships rather than guessing from text.',
    startProgress: 0.38,
    endProgress: 0.51,
    scrollHeightVh: 150,
  },
  {
    id: 'evidence',
    navCode: '05',
    navLabel: 'Evidence',
    headline: 'Every conclusion has a source.',
    subtitle: 'Trace any edge through its fingerprinted claim back to the exact character span.',
    startProgress: 0.51,
    endProgress: 0.61,
    scrollHeightVh: 120,
  },
  {
    id: 'conflicts',
    navCode: '06',
    navLabel: 'Conflicts',
    headline: 'Evidence can disagree.',
    subtitle: 'Contradictory claims branch openly inside the graph for investigator review.',
    startProgress: 0.61,
    endProgress: 0.71,
    scrollHeightVh: 120,
  },
  {
    id: 'stress',
    navCode: '07',
    navLabel: 'Stress testing',
    headline: 'What if a source disappears?',
    subtitle: 'Exclude documents non-destructively to test whether a conclusion still holds.',
    startProgress: 0.71,
    endProgress: 0.81,
    scrollHeightVh: 125,
  },
  {
    id: 'reuse',
    navCode: '08',
    navLabel: 'Reuse',
    headline: 'Extract once. Reason repeatedly.',
    subtitle: 'Structured graph traversal reuses verified claims without re-running generation.',
    startProgress: 0.81,
    endProgress: 0.89,
    scrollHeightVh: 110,
  },
  {
    id: 'explore',
    navCode: '09',
    navLabel: 'Explore',
    headline: "Don't just ask. Investigate.",
    subtitle: 'A dedicated evidence-centric architecture for verifiable inquiry.',
    startProgress: 0.89,
    endProgress: 0.95,
    scrollHeightVh: 100,
  },
  {
    id: 'closing',
    headline: 'Intelligence you can inspect.',
    subtitle: 'Sources. Relationships. Reasoning. Evidence.',
    startProgress: 0.95,
    endProgress: 1.0,
    scrollHeightVh: 100,
  },
];

export interface DemoNode {
  id: string;
  label: string;
  shortLabel: string;
  type: EntityType;
  /** Coordinates in persistent 1200x760 SVG stage space */
  x: number;
  y: number;
  r: number;
  aliases: string[];
  description: string;
}

export interface DemoEdge {
  id: string;
  source: string;
  target: string;
  predicate: string;
  claimId: string;
  claimFingerprint: string;
  quote: string;
  docId: string;
  docTitle: string;
  charStart: number;
  charEnd: number;
  confidence: number;
  inPrimaryReasoningPath: boolean;
}

export const SYNTHETIC_CORPUS_RAW_TEXT =
  'Dr. Elena Mercer worked on Project Horizon. ' +
  'Dr. Elena Mercer founded QuantumBridge Labs. ' +
  'QuantumBridge Labs developed the Atlas Reasoning Engine. ' +
  'QuantumBridge Labs collaborated with Vertex Research. ' +
  'Vertex Research developed the Nova Intelligence Platform.';

export const DEMO_NODES: DemoNode[] = [
  {
    id: 'ent_project_horizon',
    label: 'Project Horizon',
    shortLabel: 'Project Horizon',
    type: 'PROJECT',
    x: 230,
    y: 390,
    r: 22,
    aliases: ['Horizon Project', 'Horizon'],
    description: 'Foundational research initiative in structured inference.',
  },
  {
    id: 'ent_mercer',
    label: 'Dr. Elena Mercer',
    shortLabel: 'Dr. Elena Mercer',
    type: 'PERSON',
    x: 425,
    y: 255,
    r: 23,
    aliases: ['Elena Mercer', 'Dr. Mercer', 'E. Mercer'],
    description: 'Principal researcher and founder of QuantumBridge Labs.',
  },
  {
    id: 'ent_quantumbridge_labs',
    label: 'QuantumBridge Labs',
    shortLabel: 'QuantumBridge Labs',
    type: 'ORGANIZATION',
    x: 615,
    y: 375,
    r: 26,
    aliases: ['QuantumBridge', 'QBL'],
    description: 'Applied reasoning laboratory building formal verification engines.',
  },
  {
    id: 'ent_atlas_reasoning_engine',
    label: 'Atlas Reasoning Engine',
    shortLabel: 'Atlas Reasoning Engine',
    type: 'TECHNOLOGY',
    x: 860,
    y: 235,
    r: 24,
    aliases: ['Atlas Engine', 'Atlas'],
    description: 'Bounded multi-hop symbolic reasoning technology.',
  },
  {
    id: 'ent_vertex_research',
    label: 'Vertex Research',
    shortLabel: 'Vertex Research',
    type: 'ORGANIZATION',
    x: 785,
    y: 530,
    r: 22,
    aliases: ['Vertex'],
    description: 'Partner laboratory specializing in distributed inference platforms.',
  },
  {
    id: 'ent_nova_intelligence_platform',
    label: 'Nova Intelligence Platform',
    shortLabel: 'Nova Intelligence Platform',
    type: 'TECHNOLOGY',
    x: 1005,
    y: 470,
    r: 22,
    aliases: ['Nova Platform', 'Nova'],
    description: 'Collaborative analytics platform built by Vertex Research.',
  },
];

export const DEMO_EDGES: DemoEdge[] = [
  {
    id: 'edge_worked_on',
    source: 'ent_mercer',
    target: 'ent_project_horizon',
    predicate: 'WORKED_ON',
    claimId: 'clm_demo_01',
    claimFingerprint: '8c4f1a92d07e4b2a',
    quote: 'Dr. Elena Mercer worked on Project Horizon.',
    docId: 'DOC_DEMO_01',
    docTitle: 'Horizon Personnel Roster (TXT)',
    charStart: 0,
    charEnd: 43,
    confidence: 0.94,
    inPrimaryReasoningPath: true,
  },
  {
    id: 'edge_founded',
    source: 'ent_mercer',
    target: 'ent_quantumbridge_labs',
    predicate: 'FOUNDED',
    claimId: 'clm_demo_02',
    claimFingerprint: '4e91c307b82f9d14',
    quote: 'Dr. Elena Mercer founded QuantumBridge Labs.',
    docId: 'DOC_DEMO_02',
    docTitle: 'QuantumBridge Incorporation Charter (PDF)',
    charStart: 44,
    charEnd: 88,
    confidence: 0.96,
    inPrimaryReasoningPath: true,
  },
  {
    id: 'edge_developed_atlas',
    source: 'ent_quantumbridge_labs',
    target: 'ent_atlas_reasoning_engine',
    predicate: 'DEVELOPED',
    claimId: 'clm_demo_03',
    claimFingerprint: 'a72b5e18c44d30fa',
    quote: 'QuantumBridge Labs developed the Atlas Reasoning Engine.',
    docId: 'DOC_DEMO_03',
    docTitle: 'Atlas Architecture Technical Brief (MD)',
    charStart: 89,
    charEnd: 145,
    confidence: 0.95,
    inPrimaryReasoningPath: true,
  },
  {
    id: 'edge_collaborated',
    source: 'ent_quantumbridge_labs',
    target: 'ent_vertex_research',
    predicate: 'COLLABORATED_WITH',
    claimId: 'clm_demo_04',
    claimFingerprint: '2d08f64b91e7a11c',
    quote: 'QuantumBridge Labs collaborated with Vertex Research.',
    docId: 'DOC_DEMO_03',
    docTitle: 'Atlas Architecture Technical Brief (MD)',
    charStart: 146,
    charEnd: 199,
    confidence: 0.89,
    inPrimaryReasoningPath: false,
  },
  {
    id: 'edge_developed_nova',
    source: 'ent_vertex_research',
    target: 'ent_nova_intelligence_platform',
    predicate: 'DEVELOPED',
    claimId: 'clm_demo_05',
    claimFingerprint: '6f39a12d55c8e04b',
    quote: 'Vertex Research developed the Nova Intelligence Platform.',
    docId: 'DOC_DEMO_04',
    docTitle: 'Vertex Platform Release Note (TXT)',
    charStart: 200,
    charEnd: 257,
    confidence: 0.92,
    inPrimaryReasoningPath: false,
  },
];

export const FLOATING_DOCS = [
  {
    id: 'DOC_DEMO_01',
    format: 'TXT',
    title: 'horizon_personnel_roster.txt',
    excerpt: 'Dr. Elena Mercer worked on Project Horizon during the initial architecture phase.',
    highlight: 'Dr. Elena Mercer worked on Project Horizon',
    depth: 1.0,
    x: 11,
    y: 24,
  },
  {
    id: 'DOC_DEMO_02',
    format: 'PDF',
    title: 'quantumbridge_charter.pdf',
    excerpt: 'Corporate filings confirm Dr. Elena Mercer founded QuantumBridge Labs in 2022.',
    highlight: 'Dr. Elena Mercer founded QuantumBridge Labs.',
    depth: 0.65,
    x: 61,
    y: 19,
  },
  {
    id: 'DOC_DEMO_03',
    format: 'MD',
    title: 'atlas_architecture_brief.md',
    excerpt: 'QuantumBridge Labs developed the Atlas Reasoning Engine and collaborated with Vertex Research.',
    highlight: 'Atlas Reasoning Engine',
    depth: 1.25,
    x: 18,
    y: 62,
  },
  {
    id: 'DOC_DEMO_04',
    format: 'TXT',
    title: 'vertex_platform_note.txt',
    excerpt: 'Vertex Research developed the Nova Intelligence Platform for distributed telemetry.',
    highlight: 'Nova Intelligence Platform',
    depth: 0.82,
    x: 64,
    y: 60,
  },
];

export const REASONING_QUESTION =
  'What technology was developed by the organization founded by the researcher who worked on Project Horizon?';

export interface ReasoningHopDetail {
  hop: number;
  fromLabel: string;
  predicate: string;
  directionLabel: string;
  toLabel: string;
  quote: string;
  docId: string;
  focusX: number;
  focusY: number;
}

export const REASONING_HOPS: ReasoningHopDetail[] = [
  {
    hop: 1,
    fromLabel: 'Project Horizon',
    predicate: 'WORKED_ON',
    directionLabel: '← WORKED_ON —',
    toLabel: 'Dr. Elena Mercer',
    quote: 'Dr. Elena Mercer worked on Project Horizon.',
    docId: 'DOC_DEMO_01',
    focusX: 328,
    focusY: 322,
  },
  {
    hop: 2,
    fromLabel: 'Dr. Elena Mercer',
    predicate: 'FOUNDED',
    directionLabel: '— FOUNDED →',
    toLabel: 'QuantumBridge Labs',
    quote: 'Dr. Elena Mercer founded QuantumBridge Labs.',
    docId: 'DOC_DEMO_02',
    focusX: 520,
    focusY: 315,
  },
  {
    hop: 3,
    fromLabel: 'QuantumBridge Labs',
    predicate: 'DEVELOPED',
    directionLabel: '— DEVELOPED →',
    toLabel: 'Atlas Reasoning Engine',
    quote: 'QuantumBridge Labs developed the Atlas Reasoning Engine.',
    docId: 'DOC_DEMO_03',
    focusX: 738,
    focusY: 305,
  },
];

export const SYNTHETIC_CONFLICT = {
  label: 'SYNTHETIC CONFLICT EXAMPLE',
  subject: 'Dr. Elena Mercer',
  predicate: 'FOUNDED',
  object: 'QuantumBridge Labs',
  affirmed: {
    polarity: 'AFFIRMED' as const,
    docId: 'DOC_DEMO_02',
    docTitle: 'QuantumBridge Charter (PDF)',
    quote: 'Dr. Elena Mercer founded QuantumBridge Labs.',
  },
  negated: {
    polarity: 'NEGATED' as const,
    docId: 'DOC_DEMO_05',
    docTitle: 'Governance Audit Memo (TXT)',
    quote: 'Dr. Elena Mercer did not found QuantumBridge Labs; she served as an external scientific advisor.',
  },
};

export interface StressSourceItem {
  id: string;
  title: string;
  format: 'TXT' | 'PDF' | 'MD';
  role: string;
  supportsEdgeId: string;
  isAlternativeBackup?: boolean;
}

export const STRESS_SOURCES: StressSourceItem[] = [
  {
    id: 'DOC_DEMO_01',
    title: 'Horizon Roster',
    format: 'TXT',
    role: 'WORKED_ON (single source)',
    supportsEdgeId: 'edge_worked_on',
  },
  {
    id: 'DOC_DEMO_02',
    title: 'Incorporation Charter',
    format: 'PDF',
    role: 'FOUNDED (single source)',
    supportsEdgeId: 'edge_founded',
  },
  {
    id: 'DOC_DEMO_03',
    title: 'Atlas Tech Brief',
    format: 'MD',
    role: 'DEVELOPED (primary)',
    supportsEdgeId: 'edge_developed_atlas',
  },
  {
    id: 'DOC_DEMO_03B',
    title: 'Atlas Patent Filing',
    format: 'PDF',
    role: 'DEVELOPED (independent backup)',
    supportsEdgeId: 'edge_developed_atlas',
    isAlternativeBackup: true,
  },
];

/**
 * Verified empirical measurements read directly from evaluation/results/:
 * - evaluation/results/nvs100-noesis-structured/summary.json
 * - evaluation/results/llm_performance.json
 */
export const EVALUATION_FACTS = {
  benchmarkId: 'NVS-100',
  structuredCaseCount: 100,
  graphTraversalMeanMs: 0.33, // 0.3301 ms across 100 structured queries
  endToEndStructuredMeanMs: 0.56, // 0.5631 ms across 100 structured queries
  llmCallsStructured: 0,
  warmLlmLatencySec: 7.27, // 7.2723 s for qwen3:4b warm inference
  coldLlmLatencySec: 28.38, // 28.3803 s optimized cold request
  baselineEndToEndNlMs: 408.82, // cached / pattern-routed NL baseline
  exactMatchStructuredPct: 74,
  entitySetF1Pct: 85.1,
  contradictionRecallPct: 85.7,
};
