import React, { useState, useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  FlaskConical,
  HelpCircle,
  Layers,
  Network,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Workflow,
} from 'lucide-react';
import {
  Claim,
  Entity,
  GroundedAnswer,
  HealthData,
  LLMStatus,
  ReasoningResult,
  StructuredQueryPlan,
} from '../types';
import { api } from '../services/api';
import { QueryBuilder } from './QueryBuilder';

interface InvestigationWorkspaceProps {
  entities: Entity[];
  health?: HealthData | null;
  llmStatus?: LLMStatus | null;
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  onNavigateToGraph: () => void;
  onExecuteQuery: (plan: StructuredQueryPlan) => Promise<ReasoningResult>;
}

// Default ground-truth preview topology for initial render and offline resilience
const FALLBACK_PREVIEW_ENTITIES = [
  { id: 'ent_elena', label: 'Dr. Elena Mercer', entity_type: 'PERSON' as const },
  { id: 'ent_horizon', label: 'Project Horizon', entity_type: 'PROJECT' as const },
  { id: 'ent_quantum', label: 'QuantumBridge Labs', entity_type: 'ORGANIZATION' as const },
  { id: 'ent_atlas', label: 'Atlas Reasoning Engine', entity_type: 'TECHNOLOGY' as const },
  { id: 'ent_cognitive', label: 'Cognitive Dynamics', entity_type: 'ORGANIZATION' as const },
  { id: 'ent_prometheus', label: 'Project Prometheus', entity_type: 'PROJECT' as const },
  { id: 'ent_synapse', label: 'Synapse Bio', entity_type: 'ORGANIZATION' as const },
  { id: 'ent_zurich', label: 'Zurich Center', entity_type: 'LOCATION' as const },
  { id: 'ent_tensor', label: 'TensorStream Runtime', entity_type: 'TECHNOLOGY' as const },
  { id: 'ent_turing', label: 'Turing Institute', entity_type: 'ORGANIZATION' as const },
];

const FALLBACK_PREVIEW_EDGES = [
  { data: { id: 'e1', source: 'ent_elena', target: 'ent_horizon', label: 'WORKED_ON' } },
  { data: { id: 'e2', source: 'ent_elena', target: 'ent_quantum', label: 'FOUNDED' } },
  { data: { id: 'e3', source: 'ent_quantum', target: 'ent_atlas', label: 'DEVELOPED' } },
  { data: { id: 'e4', source: 'ent_elena', target: 'ent_cognitive', label: 'AFFILIATED_WITH' } },
  { data: { id: 'e5', source: 'ent_cognitive', target: 'ent_prometheus', label: 'SPONSORED' } },
  { data: { id: 'e6', source: 'ent_quantum', target: 'ent_synapse', label: 'COLLABORATED_WITH' } },
  { data: { id: 'e7', source: 'ent_quantum', target: 'ent_zurich', label: 'LOCATED_IN' } },
  { data: { id: 'e8', source: 'ent_synapse', target: 'ent_tensor', label: 'ENGINEERED' } },
  { data: { id: 'e9', source: 'ent_cognitive', target: 'ent_turing', label: 'PARTNERED_WITH' } },
];

// Interactive mini knowledge graph preview component
const MiniGraphPreview: React.FC<{
  entities: Entity[];
  onSelectEntity: (entity: Entity) => void;
  onNavigateToGraph: () => void;
}> = ({ entities, onSelectEntity, onNavigateToGraph }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function loadPreviewGraph() {
      if (!containerRef.current) return;
      try {
        let cyElements: any[] = [];
        try {
          const graphData = await api.getGraph();
          const entityNodes = graphData?.elements?.nodes?.filter((n) => n.data.type === 'Entity') || [];
          if (entityNodes.length > 0) {
            const targetNodes = entityNodes.slice(0, 12);
            const targetNodeIds = new Set(targetNodes.map((n) => n.data.id));
            const connectingEdges = (graphData.elements.edges || []).filter(
              (e) => targetNodeIds.has(e.data.source) && targetNodeIds.has(e.data.target)
            );
            cyElements = [
              ...targetNodes.map((n) => ({
                data: {
                  ...n.data,
                  entity_data: entities.find((ent) => ent.id === n.data.id) || {
                    id: n.data.id,
                    canonical_name: n.data.label,
                    entity_type: n.data.entity_type,
                    aliases: [],
                    mention_count: 1,
                  },
                },
              })),
              ...connectingEdges,
            ];
          }
        } catch {
          // If network fetch fails, use fallback ground truth
        }

        // If cyElements is still empty, populate from fallback
        if (cyElements.length === 0) {
          cyElements = [
            ...FALLBACK_PREVIEW_ENTITIES.map((ent) => ({
              data: {
                id: ent.id,
                label: ent.label,
                entity_type: ent.entity_type,
                type: 'Entity',
                entity_data: entities.find((e) => e.canonical_name === ent.label) || {
                  id: ent.id,
                  canonical_name: ent.label,
                  entity_type: ent.entity_type,
                  aliases: [],
                  mention_count: 1,
                },
              },
            })),
            ...FALLBACK_PREVIEW_EDGES,
          ];
        }

        if (!isMounted || !containerRef.current) return;

        if (cyRef.current) {
          cyRef.current.destroy();
        }

        const cy = cytoscape({
          container: containerRef.current,
          elements: cyElements,
          boxSelectionEnabled: false,
          autounselectify: true,
          style: [
            {
              selector: 'node',
              style: {
                'label': 'data(label)',
                'font-family': 'Geist Sans, sans-serif',
                'font-size': '10px',
                'color': '#A1A1AA',
                'text-valign': 'bottom',
                'text-margin-y': 3,
                'width': 14,
                'height': 14,
                'background-color': '#2DD4BF',
                'border-width': 1,
                'border-color': '#27272A',
              },
            },
            {
              selector: 'node[entity_type = "PERSON"]',
              style: { 'background-color': '#3B82F6', 'border-color': '#60A5FA' },
            },
            {
              selector: 'node[entity_type = "ORGANIZATION"]',
              style: { 'background-color': '#8B5CF6', 'border-color': '#A78BFA' },
            },
            {
              selector: 'node[entity_type = "PROJECT"]',
              style: { 'background-color': '#F59E0B', 'border-color': '#FBBF24' },
            },
            {
              selector: 'node[entity_type = "TECHNOLOGY"]',
              style: { 'background-color': '#10B981', 'border-color': '#34D399' },
            },
            {
              selector: 'node[entity_type = "LOCATION"]',
              style: { 'background-color': '#06B6D4', 'border-color': '#22D3EE' },
            },
            {
              selector: 'node:hover',
              style: {
                'color': '#FAFAFA',
                'font-weight': 'bold',
                'border-width': 2,
                'border-color': '#FAFAFA',
              },
            },
            {
              selector: 'edge',
              style: {
                'width': 1,
                'line-color': '#27272A',
                'curve-style': 'bezier',
                'target-arrow-shape': 'triangle',
                'target-arrow-color': '#27272A',
                'arrow-scale': 0.6,
                'opacity': 0.7,
              },
            },
          ],
          layout: {
            name: 'cose',
            animate: false,
            nodeRepulsion: () => 7000,
            idealEdgeLength: () => 50,
            padding: 24,
          },
        });

        cy.on('tap', 'node', (evt) => {
          const node = evt.target;
          const entity = node.data('entity_data');
          if (entity) {
            onSelectEntity(entity);
          }
        });

        cyRef.current = cy;
      } catch (err) {
        console.error('Failed to initialize graph preview:', err);
      }
    }

    loadPreviewGraph();

    return () => {
      isMounted = false;
      if (cyRef.current) {
        cyRef.current.destroy();
        cyRef.current = null;
      }
    };
  }, [entities, onSelectEntity]);

  return (
    <div className="relative w-full h-[180px] rounded-xl bg-[#09090B] border border-[#27272A] overflow-hidden group">
      <div ref={containerRef} className="w-full h-full" />
      <div className="absolute top-2.5 left-3 flex items-center space-x-1.5 text-[10px] font-mono text-[#71717A] tracking-wider uppercase pointer-events-none">
        <span className="w-1.5 h-1.5 rounded-full bg-[#2DD4BF] animate-pulse" />
        <span>KNOWLEDGE SUBSTRATE PREVIEW</span>
      </div>
      <button
        onClick={onNavigateToGraph}
        className="absolute top-2.5 right-3 text-[11px] font-mono text-[#71717A] hover:text-[#FAFAFA] flex items-center space-x-1 px-2 py-0.5 rounded bg-[#111113] border border-[#27272A] hover:border-[#3F3F46] transition-colors"
        title="Open full interactive Knowledge Atlas"
      >
        <ExternalLink className="w-3 h-3" />
        <span>Full Atlas</span>
      </button>
    </div>
  );
};

export const InvestigationWorkspace: React.FC<InvestigationWorkspaceProps> = ({
  entities,
  health,
  llmStatus,
  onSelectEntity,
  onSelectClaim,
  onSelectDocument,
  onNavigateToGraph,
  onExecuteQuery,
}) => {
  const [queryMode, setQueryMode] = useState<'natural' | 'structured'>('natural');
  const [naturalQuestion, setNaturalQuestion] = useState<string>('');
  const [naturalMaxHops, setNaturalMaxHops] = useState<number>(3);
  const [useLlmSynthesis, setUseLlmSynthesis] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [naturalAnswer, setNaturalAnswer] = useState<GroundedAnswer | null>(null);
  const [structuredResult, setStructuredResult] = useState<ReasoningResult | null>(null);
  const [activePlan, setActivePlan] = useState<StructuredQueryPlan | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showExecutedPlan, setShowExecutedPlan] = useState<boolean>(true);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Suggested Actions definitions
  const suggestedActions = [
    {
      title: 'Trace a connection',
      question: 'What technology was developed by the organization founded by the researcher who worked on Project Horizon?',
      icon: Network,
    },
    {
      title: 'Find conflicting evidence',
      question: 'Does any evidence dispute where QuantumBridge Labs is headquartered?',
      icon: ShieldAlert,
    },
    {
      title: 'Verify a claim',
      question: 'Did Dr. Elena Mercer work on Project Horizon?',
      icon: CheckCircle2,
    },
    {
      title: 'Test source reliability',
      question: 'Which technology developed by QuantumBridge Labs has multiple independent sources?',
      icon: FlaskConical,
    },
  ];

  const handleSelectSuggestedAction = (question: string) => {
    setNaturalQuestion(question);
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  const handleRunNaturalQuery = async (customQ?: string) => {
    const q = customQ || naturalQuestion;
    if (!q.trim()) return;
    setLoading(true);
    setErrorMessage(null);
    setStructuredResult(null);
    try {
      const ans = await api.executeNaturalQuery(q, naturalMaxHops, useLlmSynthesis);
      setNaturalAnswer(ans);
      if (ans.executed_plan) {
        setActivePlan(ans.executed_plan);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Natural language query execution failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRunStructuredQuery = async (plan: StructuredQueryPlan) => {
    setLoading(true);
    setErrorMessage(null);
    setNaturalAnswer(null);
    setActivePlan(plan);
    try {
      const res = await onExecuteQuery(plan);
      setStructuredResult(res);
    } catch (err: any) {
      setErrorMessage(err.message || 'Structured query execution failed');
    } finally {
      setLoading(false);
    }
  };

  const handleResetQuery = () => {
    setNaturalAnswer(null);
    setStructuredResult(null);
    setErrorMessage(null);
  };

  // Render status badge with exact distinction
  const renderStatusBadge = (statusCode?: string, status?: string) => {
    const code = statusCode || status || 'UNKNOWN';
    switch (code) {
      case 'SUCCESS':
      case 'success':
        return (
          <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-mono font-medium">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>SUCCESS</span>
          </span>
        );
      case 'CONTRADICTION_DETECTED':
      case 'contradiction_detected':
        return (
          <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-coral-500/10 text-coral-400 border border-coral-500/20 text-xs font-mono font-medium">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>CONTRADICTION DETECTED</span>
          </span>
        );
      case 'ENTITY_NOT_FOUND':
        return (
          <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-mono font-medium">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>ENTITY NOT FOUND</span>
          </span>
        );
      case 'AMBIGUOUS_ENTITY':
        return (
          <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-mono font-medium">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>AMBIGUOUS ENTITY</span>
          </span>
        );
      case 'QUERY_PLANNING_FAILED':
        return (
          <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-coral-500/10 text-coral-400 border border-coral-500/20 text-xs font-mono font-medium">
            <Terminal className="w-3.5 h-3.5" />
            <span>PLANNING FAILED</span>
          </span>
        );
      case 'UNSUPPORTED_CONSTRAINT':
        return (
          <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 text-xs font-mono font-medium">
            <Clock className="w-3.5 h-3.5" />
            <span>UNSUPPORTED CONSTRAINT</span>
          </span>
        );
      case 'INSUFFICIENT_EVIDENCE':
      case 'insufficient_evidence':
      default:
        return (
          <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-mono font-medium">
            <HelpCircle className="w-3.5 h-3.5" />
            <span>INSUFFICIENT EVIDENCE</span>
          </span>
        );
    }
  };

  const hasResults = Boolean(naturalAnswer || structuredResult);

  return (
    <div className="w-full">
      {/* LANDING STATE (Centered & Balanced Graph-First Layout) */}
      {!hasResults && !loading ? (
        <div className="max-w-[760px] mx-auto flex flex-col justify-center min-h-[calc(100vh-140px)] py-4 space-y-5">
          {/* 1. Small Interactive Knowledge Graph Preview */}
          <MiniGraphPreview
            entities={entities}
            onSelectEntity={onSelectEntity}
            onNavigateToGraph={onNavigateToGraph}
          />

          {/* 2. Headline & Subtitle */}
          <div className="text-center space-y-1">
            <h1 className="text-[26px] font-semibold tracking-tight text-[#FAFAFA]">
              Explore your knowledge.
            </h1>
            <p className="text-[13px] text-[#71717A]">
              Ask questions. Trace connections. Verify evidence.
            </p>
          </div>

          {/* 3. Question Composer (or Structured Fallback) */}
          {queryMode === 'natural' ? (
            <div className="relative bg-[#111113] border border-[#27272A] rounded-xl p-3 shadow-sm focus-within:border-[#3F3F46] focus-within:ring-1 focus-within:ring-[#2DD4BF] transition-all">
              {/* Multiline Textarea Input */}
              <textarea
                ref={textareaRef}
                value={naturalQuestion}
                onChange={(e) => setNaturalQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleRunNaturalQuery();
                  }
                }}
                placeholder="Ask a question about your sources..."
                rows={2}
                className="w-full bg-transparent text-[#FAFAFA] placeholder-[#71717A] text-[14px] font-sans resize-none focus:outline-none leading-relaxed"
              />

              {/* 4. Composer Integrated Toolbar */}
              <div className="flex items-center justify-between pt-2 border-t border-[#27272A]/80 mt-1">
                {/* Left Controls */}
                <div className="flex items-center space-x-2 text-[12px] text-[#A1A1AA]">
                  {/* Sources button */}
                  <button
                    onClick={() => onSelectDocument('')}
                    className="flex items-center space-x-1.5 px-2 py-1 rounded hover:bg-[#18181B] hover:text-[#FAFAFA] transition-colors"
                    title="View ingested sources"
                  >
                    <Layers className="w-3.5 h-3.5 text-[#71717A]" />
                    <span>Sources</span>
                    <span className="text-[10px] font-mono text-[#71717A]">
                      ({health?.total_documents ?? 11})
                    </span>
                  </button>

                  {/* Search Depth Selector */}
                  <div className="flex items-center space-x-1 px-2 py-1 rounded hover:bg-[#18181B] transition-colors">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#71717A]" />
                    <select
                      value={naturalMaxHops}
                      onChange={(e) => setNaturalMaxHops(Number(e.target.value))}
                      className="bg-transparent border-0 text-[12px] text-[#A1A1AA] hover:text-[#FAFAFA] focus:outline-none cursor-pointer"
                    >
                      <option value={1} className="bg-[#18181B] text-[#FAFAFA]">1 hop</option>
                      <option value={2} className="bg-[#18181B] text-[#FAFAFA]">2 hops</option>
                      <option value={3} className="bg-[#18181B] text-[#FAFAFA]">3 hops</option>
                      <option value={4} className="bg-[#18181B] text-[#FAFAFA]">4 hops</option>
                    </select>
                  </div>

                  {/* Query Builder Mode Switcher */}
                  <button
                    onClick={() => setQueryMode('structured')}
                    className="flex items-center space-x-1 px-2 py-1 rounded hover:bg-[#18181B] hover:text-[#FAFAFA] transition-colors"
                    title="Switch to visual structured query builder"
                  >
                    <Workflow className="w-3.5 h-3.5 text-[#71717A]" />
                    <span>Query builder</span>
                  </button>

                  {/* Settings Popover Trigger */}
                  <div className="relative">
                    <button
                      onClick={() => setShowSettings(!showSettings)}
                      className={`p-1.5 rounded transition-colors ${
                        showSettings ? 'bg-[#18181B] text-[#FAFAFA]' : 'hover:bg-[#18181B] hover:text-[#FAFAFA]'
                      }`}
                      title="Investigation Settings"
                    >
                      <Settings className="w-3.5 h-3.5 text-[#71717A]" />
                    </button>

                    {/* Settings Popover */}
                    {showSettings && (
                      <div className="absolute bottom-full left-0 mb-2 w-64 p-3 bg-[#18181B] border border-[#27272A] rounded-lg shadow-xl text-[12px] space-y-2 z-50">
                        <div className="text-[11px] font-medium text-[#71717A] pb-1 border-b border-[#27272A]">
                          INVESTIGATION SETTINGS
                        </div>
                        <label className="flex items-center space-x-2 text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer pt-1">
                          <input
                            type="checkbox"
                            checked={useLlmSynthesis}
                            onChange={(e) => setUseLlmSynthesis(e.target.checked)}
                            className="rounded bg-[#111113] border-[#27272A] text-[#2DD4BF] focus:ring-0"
                          />
                          <span>Generative Synthesis</span>
                        </label>
                        <div className="text-[10px] text-[#71717A] leading-tight">
                          Enables local LLM prose generation over grounded reasoning paths.
                        </div>
                        <div className="pt-1.5 border-t border-[#27272A] flex justify-between items-center font-mono text-[11px]">
                          <span className="text-[#71717A]">Inference Model</span>
                          <span className="text-[#2DD4BF]">{llmStatus?.configured_model || 'qwen3:4b'}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Submit Button (Teal Primary Action) */}
                <button
                  onClick={() => handleRunNaturalQuery()}
                  disabled={loading || !naturalQuestion.trim()}
                  className="h-8 w-8 rounded-lg bg-[#2DD4BF] text-[#09090B] hover:bg-[#14B8A6] disabled:opacity-30 disabled:hover:bg-[#2DD4BF] flex items-center justify-center transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2DD4BF]"
                  title="Submit query (Enter)"
                  aria-label="Submit query"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-[#111113] border border-[#27272A] rounded-xl p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#27272A]">
                <span className="text-xs font-semibold text-[#FAFAFA]">Structured Query Builder</span>
                <button
                  onClick={() => setQueryMode('natural')}
                  className="text-xs text-[#2DD4BF] hover:underline"
                >
                  Switch to Natural Language
                </button>
              </div>
              <QueryBuilder entities={entities} onExecute={handleRunStructuredQuery} loading={loading} />
            </div>
          )}

          {/* 5. Suggested Actions (4 Compact Action Buttons) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {suggestedActions.map((action, idx) => {
              const ActionIcon = action.icon;
              return (
                <button
                  key={idx}
                  onClick={() => handleSelectSuggestedAction(action.question)}
                  className="flex items-center space-x-2.5 px-3 py-2.5 rounded-lg bg-[#111113] hover:bg-[#18181B] border border-[#27272A] hover:border-[#3F3F46] text-left transition-all group focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2DD4BF]"
                >
                  <ActionIcon className="w-4 h-4 text-[#71717A] group-hover:text-[#2DD4BF] flex-shrink-0 transition-colors" />
                  <span className="text-[13px] text-[#A1A1AA] group-hover:text-[#FAFAFA] truncate">
                    {action.title}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 6. Knowledge Summary (Subtle & Clickable) */}
          <div className="text-center text-[12px] font-mono text-[#71717A] flex items-center justify-center space-x-1.5 pt-1">
            <button
              onClick={onNavigateToGraph}
              className="hover:text-[#2DD4BF] transition-colors focus-visible:outline-none"
            >
              {health?.total_entities || (entities.length > 0 ? entities.length : 34)} entities
            </button>
            <span>·</span>
            <button
              onClick={onNavigateToGraph}
              className="hover:text-[#2DD4BF] transition-colors focus-visible:outline-none"
            >
              {health?.total_claims || 48} claims
            </button>
            <span>·</span>
            <button
              onClick={() => onSelectDocument('')}
              className="hover:text-[#2DD4BF] transition-colors focus-visible:outline-none"
            >
              {health?.total_documents || 11} sources
            </button>
          </div>
        </div>
      ) : (
        /* RESULTS & REASONING TRACE VIEW (Preserved from UI-01, deferred to UI-03) */
        <div className="max-w-7xl mx-auto space-y-6 pb-12">
          {/* Top Return / Navigation Bar */}
          <div className="flex items-center justify-between pb-3 border-b border-[#27272A]">
            <button
              onClick={handleResetQuery}
              className="flex items-center space-x-1.5 text-xs text-[#A1A1AA] hover:text-[#FAFAFA] px-2.5 py-1 rounded bg-[#18181B] border border-[#27272A] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2DD4BF]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>New Investigation</span>
            </button>

            {naturalQuestion && (
              <span className="text-[13px] text-[#FAFAFA] font-medium truncate max-w-xl">
                "{naturalQuestion}"
              </span>
            )}
          </div>

          {/* Loading Indicator */}
          {loading && (
            <div className="p-8 rounded-xl bg-[#111113] border border-[#27272A] flex flex-col items-center justify-center space-y-3">
              <Activity className="w-6 h-6 text-[#2DD4BF] animate-spin" />
              <span className="text-xs font-mono text-[#A1A1AA]">
                Compiling multi-hop query plan & traversing knowledge substrate...
              </span>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div className="p-4 rounded-xl bg-red-950/20 border border-red-500/30 text-red-200 text-xs font-mono flex items-center space-x-3">
              <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0" />
              <div className="flex-1">
                <strong className="block text-red-300">Query Execution Failure:</strong>
                {errorMessage}
              </div>
            </div>
          )}

          {/* Main Grounded Answer Card */}
          {(naturalAnswer || structuredResult) && !loading && (
            <div className="bg-[#111113] border border-[#27272A] rounded-xl p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#27272A]">
                <div className="flex items-center space-x-2.5">
                  <Sparkles className="w-4 h-4 text-[#2DD4BF]" />
                  <h3 className="text-sm font-semibold text-[#FAFAFA]">Synthesized Grounded Conclusion</h3>
                </div>
                <div className="flex items-center space-x-2">
                  {renderStatusBadge(
                    naturalAnswer?.status_code,
                    naturalAnswer?.status || structuredResult?.status
                  )}
                  <div className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#18181B] text-[#A1A1AA] border border-[#27272A]">
                    Support Score: {(((naturalAnswer?.confidence ?? structuredResult?.confidence) || 0) * 100).toFixed(0)}%
                  </div>
                </div>
              </div>

              {/* Answer Text */}
              <div className="text-sm text-[#FAFAFA] leading-relaxed font-sans bg-[#09090B] p-4 rounded-xl border border-[#27272A]">
                {naturalAnswer?.answer || structuredResult?.explanation || 'No textual explanation provided.'}
              </div>

              {/* Support Indicator Clarification */}
              <div className="text-[11px] text-[#71717A] flex items-center space-x-1.5 italic">
                <HelpCircle className="w-3.5 h-3.5 text-[#71717A]" />
                <span>
                  Support score indicates structural path confidence and quotation evidence density, not statistical probability of real-world ground truth.
                </span>
              </div>

              {/* Telemetry & Routing Row */}
              {naturalAnswer && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-2 text-xs font-mono">
                  <div className="p-2.5 rounded-lg bg-[#09090B] border border-[#27272A]">
                    <span className="text-[10px] text-[#71717A] uppercase block">Planning Route</span>
                    <span className="text-[#2DD4BF] font-semibold truncate block">
                      {naturalAnswer.planning_route || 'llm_generated'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#09090B] border border-[#27272A]">
                    <span className="text-[10px] text-[#71717A] uppercase block">Cache Status</span>
                    <span className={naturalAnswer.cache_hit ? 'text-emerald-400 font-semibold' : 'text-[#A1A1AA]'}>
                      {naturalAnswer.cache_hit ? 'CACHE HIT' : 'COLD COMPILATION'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#09090B] border border-[#27272A]">
                    <span className="text-[10px] text-[#71717A] uppercase block">Traversal Latency</span>
                    <span className="text-cyan-400 font-semibold">
                      {(naturalAnswer.latencies?.traversal_ms || 0).toFixed(2)} ms
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#09090B] border border-[#27272A]">
                    <span className="text-[10px] text-[#71717A] uppercase block">Total Execution</span>
                    <span className="text-[#FAFAFA] font-semibold">
                      {naturalAnswer.execution_time_ms.toFixed(1)} ms
                    </span>
                  </div>
                </div>
              )}

              {/* Knowledge Gap Diagnostic Banner if Insufficient Evidence */}
              {(naturalAnswer?.gap_diagnostics || structuredResult?.status === 'insufficient_evidence') && (
                <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-500/30 text-xs space-y-2">
                  <div className="flex items-center space-x-2 text-amber-400 font-bold uppercase font-mono">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Knowledge Gap Detected</span>
                  </div>
                  <p className="text-amber-200/90">
                    {naturalAnswer?.gap_diagnostics?.diagnostic_message ||
                      'Multi-hop path could not be completed with verifiable evidence. Traversal halted before reaching target criteria.'}
                  </p>
                  {naturalAnswer?.gap_diagnostics?.missing_predicate && (
                    <div className="text-[11px] font-mono text-amber-300">
                      Missing Edge: <strong className="text-white">{naturalAnswer.gap_diagnostics.missing_predicate}</strong> from entity{' '}
                      <strong className="text-white">{naturalAnswer.gap_diagnostics.terminal_entity?.canonical_name || 'Terminal Node'}</strong>
                    </div>
                  )}
                </div>
              )}

              {/* Dialectical Contradiction Alert if Flagged */}
              {((naturalAnswer?.has_contradictions) || (structuredResult?.conflicting_claims && structuredResult.conflicting_claims.length > 0)) && (
                <div className="p-4 rounded-xl bg-red-950/20 border border-red-500/30 text-xs space-y-2">
                  <div className="flex items-center space-x-2 text-red-400 font-bold uppercase font-mono">
                    <ShieldAlert className="w-4 h-4" />
                    <span>Contradiction Flagged Along Reasoning Lineage</span>
                  </div>
                  <p className="text-red-200/90">
                    One or more evidence assertions encountered during graph traversal are directly contested by opposing claims. Inspect the Conflict Radar for dialectical resolution.
                  </p>
                </div>
              )}

              {/* Source Document Citations */}
              {((naturalAnswer?.supporting_document_ids && naturalAnswer.supporting_document_ids.length > 0) ||
                (structuredResult?.critical_documents && structuredResult.critical_documents.length > 0)) && (
                <div className="pt-2 border-t border-[#27272A]">
                  <span className="text-[11px] font-mono uppercase text-[#71717A] tracking-wider block mb-2">
                    Verifiable Source Provenance Documents:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(naturalAnswer?.supporting_document_ids || structuredResult?.critical_documents || []).map(
                      (docId) => (
                        <button
                          key={docId}
                          onClick={() => onSelectDocument(docId)}
                          className="px-2.5 py-1 rounded bg-[#18181B] hover:bg-[#27272A] border border-[#27272A] text-[#2DD4BF] text-xs font-mono flex items-center space-x-1.5 transition-colors"
                        >
                          <ExternalLink className="w-3 h-3 text-[#2DD4BF]" />
                          <span>{docId}</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Reasoning Path Steps (Step-by-Step Provenance Cards) */}
          {structuredResult && structuredResult.paths && structuredResult.paths.length > 0 && !loading && (
            <div className="bg-[#111113] border border-[#27272A] rounded-xl p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#27272A]">
                <div className="flex items-center space-x-2">
                  <Layers className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-[#FAFAFA]">
                    Reasoning Paths ({structuredResult.paths.length})
                  </h3>
                </div>
                <button
                  onClick={onNavigateToGraph}
                  className="text-xs text-[#2DD4BF] hover:underline flex items-center space-x-1"
                >
                  <span>Explore in Atlas</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-3">
                {structuredResult.paths.map((path, pIdx) => (
                  <div
                    key={pIdx}
                    className="p-4 rounded-xl bg-[#09090B] border border-[#27272A] space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs font-mono text-[#71717A]">
                      <span>Path #{pIdx + 1} ({path.hop_count} hops)</span>
                      <span className="text-emerald-400 font-semibold">
                        Confidence: {(path.path_confidence * 100).toFixed(0)}%
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {path.segments.map((seg, sIdx) => (
                        <React.Fragment key={sIdx}>
                          <button
                            onClick={() => onSelectEntity(seg.from_entity)}
                            className="px-2.5 py-1 rounded bg-[#18181B] hover:bg-[#27272A] text-slate-200 border border-[#27272A] text-xs font-medium"
                          >
                            {seg.from_entity.canonical_name}
                          </button>

                          <button
                            onClick={() => onSelectClaim(seg.claim)}
                            className="px-2 py-0.5 rounded bg-[#18181B] text-[#2DD4BF] border border-[#27272A] font-mono text-xs hover:border-[#2DD4BF]"
                            title="Inspect claim evidence in drawer"
                          >
                            {seg.direction === 'incoming' ? '<--' : '--'}[{seg.claim.predicate}]--&gt;
                          </button>

                          {sIdx === path.segments.length - 1 && (
                            <button
                              onClick={() => onSelectEntity(seg.to_entity)}
                              className="px-2.5 py-1 rounded bg-emerald-950/80 hover:bg-emerald-900 text-emerald-200 border border-emerald-700 text-xs font-bold"
                            >
                              {seg.to_entity.canonical_name}
                            </button>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Executed Query Plan Inspector (Collapsible) */}
          {activePlan && !loading && (
            <div className="bg-[#111113] border border-[#27272A] rounded-xl overflow-hidden">
              <button
                onClick={() => setShowExecutedPlan(!showExecutedPlan)}
                className="w-full px-6 py-3.5 flex items-center justify-between text-left text-xs font-mono text-[#A1A1AA] bg-[#18181B] hover:bg-[#27272A] transition-colors"
              >
                <div className="flex items-center space-x-2">
                  <Terminal className="w-4 h-4 text-[#2DD4BF]" />
                  <span className="font-semibold text-[#FAFAFA]">Executed Structured Query Plan (Transparent)</span>
                </div>
                {showExecutedPlan ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>

              {showExecutedPlan && (
                <div className="p-4 bg-[#09090B] border-t border-[#27272A]">
                  <pre className="text-xs font-mono text-slate-300 overflow-x-auto p-3 rounded-lg bg-[#111113] border border-[#27272A]">
                    {JSON.stringify(activePlan, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
