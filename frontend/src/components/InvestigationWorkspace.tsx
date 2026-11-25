import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  ExternalLink,
  HelpCircle,
  Layers,
  Search,
  ShieldAlert,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  Claim,
  Entity,
  GroundedAnswer,
  LLMStatus,
  ReasoningResult,
  StructuredQueryPlan,
} from '../types';
import { api } from '../services/api';
import { QueryBuilder } from './QueryBuilder';

interface InvestigationWorkspaceProps {
  entities: Entity[];
  llmStatus?: LLMStatus | null;
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  onNavigateToGraph: () => void;
  onExecuteQuery: (plan: StructuredQueryPlan) => Promise<ReasoningResult>;
}

export const InvestigationWorkspace: React.FC<InvestigationWorkspaceProps> = ({
  entities,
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
  const [loading, setLoading] = useState<boolean>(false);
  const [naturalAnswer, setNaturalAnswer] = useState<GroundedAnswer | null>(null);
  const [structuredResult, setStructuredResult] = useState<ReasoningResult | null>(null);
  const [activePlan, setActivePlan] = useState<StructuredQueryPlan | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showExecutedPlan, setShowExecutedPlan] = useState<boolean>(true);

  const suggestedQuestions = [
    {
      q: 'What technology was developed by the organization founded by the researcher who worked on Project Horizon?',
      label: '3-Hop Transitive Reasoning',
      badge: 'Atlas Engine',
    },
    {
      q: 'Where is the employer of the collaborator of Dr. Elena Rostova located?',
      label: 'Multi-Hop Geography',
      badge: 'Zurich Center',
    },
    {
      q: 'What technology was developed by Vertex Research?',
      label: 'Decoy Rejection & Gap Detection',
      badge: 'Gap Analysis',
    },
    {
      q: 'Does any evidence dispute where QuantumBridge Labs is headquartered?',
      label: 'Dialectical Contradiction',
      badge: 'Conflict Radar',
    },
    {
      q: 'What technology was developed by Synapse Bio?',
      label: 'Direct Lineage',
      badge: 'Synaptic Core',
    },
  ];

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

  // Render status badge with exact distinction
  const renderStatusBadge = (statusCode?: string, status?: string) => {
    const code = statusCode || status || 'UNKNOWN';
    switch (code) {
      case 'SUCCESS':
      case 'success':
        return (
          <span className="flex items-center space-x-1 px-2.5 py-1 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-mono font-bold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>SUCCESS</span>
          </span>
        );
      case 'CONTRADICTION_DETECTED':
      case 'contradiction_detected':
        return (
          <span className="flex items-center space-x-1 px-2.5 py-1 rounded bg-coral-500/10 text-coral-400 border border-coral-500/20 text-xs font-mono font-bold">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>CONTRADICTION DETECTED</span>
          </span>
        );
      case 'ENTITY_NOT_FOUND':
        return (
          <span className="flex items-center space-x-1 px-2.5 py-1 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-mono font-bold">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>ENTITY NOT FOUND</span>
          </span>
        );
      case 'AMBIGUOUS_ENTITY':
        return (
          <span className="flex items-center space-x-1 px-2.5 py-1 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-mono font-bold">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>AMBIGUOUS ENTITY</span>
          </span>
        );
      case 'QUERY_PLANNING_FAILED':
        return (
          <span className="flex items-center space-x-1 px-2.5 py-1 rounded bg-coral-500/10 text-coral-400 border border-coral-500/20 text-xs font-mono font-bold">
            <Terminal className="w-3.5 h-3.5" />
            <span>PLANNING FAILED</span>
          </span>
        );
      case 'UNSUPPORTED_CONSTRAINT':
        return (
          <span className="flex items-center space-x-1 px-2.5 py-1 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 text-xs font-mono font-bold">
            <Clock className="w-3.5 h-3.5" />
            <span>UNSUPPORTED CONSTRAINT</span>
          </span>
        );
      case 'INSUFFICIENT_EVIDENCE':
      case 'insufficient_evidence':
      default:
        return (
          <span className="flex items-center space-x-1 px-2.5 py-1 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-mono font-bold">
            <HelpCircle className="w-3.5 h-3.5" />
            <span>INSUFFICIENT EVIDENCE</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Search & Mode Selector Card */}
      <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-graphite-800">
          <div className="flex items-center space-x-2">
            <Compass className="w-5 h-5 text-indigo-400" />
            <h2 className="text-sm font-semibold text-white tracking-tight">Investigative Hypothesis Query</h2>
          </div>

          <div className="flex items-center space-x-1 bg-obsidian-950 p-1 rounded-lg border border-graphite-800">
            <button
              onClick={() => setQueryMode('natural')}
              className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                queryMode === 'natural'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-graphite-400 hover:text-slate-200'
              }`}
            >
              Natural Language (EAQC)
            </button>
            <button
              onClick={() => setQueryMode('structured')}
              className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                queryMode === 'structured'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-graphite-400 hover:text-slate-200'
              }`}
            >
              Structured Query Fallback
            </button>
          </div>
        </div>

        {queryMode === 'natural' ? (
          <div className="space-y-4">
            <div className="relative">
              <input
                type="text"
                value={naturalQuestion}
                onChange={(e) => setNaturalQuestion(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleRunNaturalQuery()}
                placeholder="Ask a scientific research question (e.g., What technology was developed by the organization founded by the researcher who worked on Project Horizon?)..."
                className="w-full pl-11 pr-28 py-3.5 bg-obsidian-950 border border-graphite-750 focus:border-indigo-500 rounded-xl text-sm text-slate-100 placeholder-graphite-500 focus:outline-none transition-all shadow-inner"
              />
              <Search className="w-5 h-5 text-graphite-500 absolute left-3.5 top-3.5" />
              <button
                onClick={() => handleRunNaturalQuery()}
                disabled={loading || !naturalQuestion.trim()}
                className="absolute right-2 top-2 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center space-x-1.5 transition-colors shadow-glow-indigo"
              >
                {loading ? <Activity className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>Infer</span>
              </button>
            </div>

            {/* Query Options */}
            <div className="flex flex-wrap items-center justify-between text-xs text-graphite-400 pt-1">
              <div className="flex items-center space-x-4">
                <div className="flex items-center space-x-2">
                  <span>Max Traversal Hops:</span>
                  <select
                    value={naturalMaxHops}
                    onChange={(e) => setNaturalMaxHops(Number(e.target.value))}
                    className="bg-graphite-850 border border-graphite-750 rounded px-2 py-0.5 text-slate-200 text-xs focus:outline-none"
                  >
                    <option value={1}>1-hop (Direct)</option>
                    <option value={2}>2-hops</option>
                    <option value={3}>3-hops (Standard)</option>
                    <option value={4}>4-hops (Deep)</option>
                  </select>
                </div>

                <label className="flex items-center space-x-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useLlmSynthesis}
                    onChange={(e) => setUseLlmSynthesis(e.target.checked)}
                    className="rounded bg-graphite-800 border-graphite-700 text-indigo-500 focus:ring-0"
                  />
                  <span>Generative Synthesis</span>
                </label>
              </div>

              {/* Status Indicator */}
              <div className="flex items-center space-x-2 font-mono text-[11px]">
                <span
                  className={`w-2 h-2 rounded-full ${
                    llmStatus?.available === false ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                ></span>
                <span className="text-graphite-300">
                  {llmStatus?.available === false
                    ? 'Local LLM Offline (Pattern Fallback)'
                    : 'EAQC Deterministic Anchor Active'}
                </span>
              </div>
            </div>

            {/* Contextual Suggested Questions */}
            <div className="pt-2">
              <span className="text-[11px] font-mono uppercase text-graphite-500 tracking-wider block mb-2">
                Curated Investigation Scenarios:
              </span>
              <div className="flex flex-wrap gap-2">
                {suggestedQuestions.map((item, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      setNaturalQuestion(item.q);
                      handleRunNaturalQuery(item.q);
                    }}
                    className="text-left px-3 py-1.5 rounded-lg bg-graphite-850 hover:bg-graphite-800 border border-graphite-750/80 hover:border-indigo-500/40 text-xs text-slate-300 transition-all flex items-center space-x-2 group"
                  >
                    <span className="text-graphite-400 font-mono text-[10px]">{item.badge}:</span>
                    <span className="group-hover:text-white truncate max-w-sm">{item.q}</span>
                    <ArrowRight className="w-3 h-3 text-graphite-500 group-hover:text-indigo-400 ml-1 flex-shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="pt-2">
            <QueryBuilder entities={entities} onExecute={handleRunStructuredQuery} loading={loading} />
          </div>
        )}
      </div>

      {/* Error Banner */}
      {errorMessage && (
        <div className="p-4 rounded-xl bg-coral-950/30 border border-coral-500/40 text-coral-200 text-xs font-mono flex items-center space-x-3">
          <AlertTriangle className="w-5 h-5 text-coral-400 flex-shrink-0" />
          <div className="flex-1">
            <strong className="block text-coral-300">Query Execution Failure:</strong>
            {errorMessage}
          </div>
        </div>
      )}

      {/* Results Section */}
      {(naturalAnswer || structuredResult) && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Main Grounded Answer Card */}
          <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-graphite-800">
              <div className="flex items-center space-x-2.5">
                <Sparkles className="w-4 h-4 text-indigo-400" />
                <h3 className="text-sm font-semibold text-white">Synthesized Grounded Conclusion</h3>
              </div>
              <div className="flex items-center space-x-2">
                {renderStatusBadge(
                  naturalAnswer?.status_code,
                  naturalAnswer?.status || structuredResult?.status
                )}
                <div className="text-[11px] font-mono px-2 py-0.5 rounded bg-graphite-800 text-graphite-300 border border-graphite-700">
                  Support Score: {(((naturalAnswer?.confidence ?? structuredResult?.confidence) || 0) * 100).toFixed(0)}%
                </div>
              </div>
            </div>

            {/* Answer Text */}
            <div className="text-sm text-slate-100 leading-relaxed font-sans bg-obsidian-950 p-4 rounded-xl border border-graphite-800">
              {naturalAnswer?.answer || structuredResult?.explanation || 'No textual explanation provided.'}
            </div>

            {/* Support Indicator Clarification */}
            <div className="text-[11px] text-graphite-400 flex items-center space-x-1.5 italic">
              <HelpCircle className="w-3.5 h-3.5 text-graphite-500" />
              <span>
                Support score indicates structural path confidence and quotation evidence density, not statistical probability of real-world ground truth.
              </span>
            </div>

            {/* Telemetry & Routing Row */}
            {naturalAnswer && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-2 text-xs font-mono">
                <div className="p-2.5 rounded-lg bg-obsidian-950 border border-graphite-800">
                  <span className="text-[10px] text-graphite-400 uppercase block">Planning Route</span>
                  <span className="text-indigo-300 font-semibold truncate block">
                    {naturalAnswer.planning_route || 'llm_generated'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-obsidian-950 border border-graphite-800">
                  <span className="text-[10px] text-graphite-400 uppercase block">Cache Status</span>
                  <span className={naturalAnswer.cache_hit ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                    {naturalAnswer.cache_hit ? 'CACHE HIT' : 'COLD COMPILATION'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-obsidian-950 border border-graphite-800">
                  <span className="text-[10px] text-graphite-400 uppercase block">Traversal Latency</span>
                  <span className="text-cyan-400 font-semibold">
                    {(naturalAnswer.latencies?.traversal_ms || 0).toFixed(2)} ms
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-obsidian-950 border border-graphite-800">
                  <span className="text-[10px] text-graphite-400 uppercase block">Total Execution</span>
                  <span className="text-slate-200 font-semibold">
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
              <div className="p-4 rounded-xl bg-coral-950/20 border border-coral-500/30 text-xs space-y-2">
                <div className="flex items-center space-x-2 text-coral-400 font-bold uppercase font-mono">
                  <ShieldAlert className="w-4 h-4" />
                  <span>Contradiction Flagged Along Reasoning Lineage</span>
                </div>
                <p className="text-coral-200/90">
                  One or more evidence assertions encountered during graph traversal are directly contested by opposing claims. Inspect the Conflict Radar for dialectical resolution.
                </p>
              </div>
            )}

            {/* Source Document Citations */}
            {((naturalAnswer?.supporting_document_ids && naturalAnswer.supporting_document_ids.length > 0) ||
              (structuredResult?.critical_documents && structuredResult.critical_documents.length > 0)) && (
              <div className="pt-2 border-t border-graphite-800">
                <span className="text-[11px] font-mono uppercase text-graphite-400 tracking-wider block mb-2">
                  Verifiable Source Provenance Documents:
                </span>
                <div className="flex flex-wrap gap-2">
                  {(naturalAnswer?.supporting_document_ids || structuredResult?.critical_documents || []).map(
                    (docId) => (
                      <button
                        key={docId}
                        onClick={() => onSelectDocument(docId)}
                        className="px-2.5 py-1 rounded bg-indigo-950/50 hover:bg-indigo-900/60 border border-indigo-700/50 text-indigo-300 text-xs font-mono flex items-center space-x-1.5 transition-colors"
                      >
                        <ExternalLink className="w-3 h-3 text-indigo-400" />
                        <span>{docId}</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Reasoning Path Steps (Step-by-Step Provenance Cards) */}
          {structuredResult && structuredResult.paths && structuredResult.paths.length > 0 && (
            <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-graphite-800">
                <div className="flex items-center space-x-2">
                  <Layers className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Reasoning Paths ({structuredResult.paths.length})
                  </h3>
                </div>
                <button
                  onClick={onNavigateToGraph}
                  className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center space-x-1"
                >
                  <span>Explore in Atlas</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-3">
                {structuredResult.paths.map((path, pIdx) => (
                  <div
                    key={pIdx}
                    className="p-4 rounded-xl bg-obsidian-950 border border-graphite-800 space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs font-mono text-graphite-400">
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
                            className="px-2.5 py-1 rounded bg-graphite-800 hover:bg-graphite-750 text-slate-200 border border-graphite-700 text-xs font-medium"
                          >
                            {seg.from_entity.canonical_name}
                          </button>

                          <button
                            onClick={() => onSelectClaim(seg.claim)}
                            className="px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/60 font-mono text-xs hover:border-indigo-400"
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
          {activePlan && (
            <div className="bg-graphite-900 border border-graphite-800 rounded-xl overflow-hidden">
              <button
                onClick={() => setShowExecutedPlan(!showExecutedPlan)}
                className="w-full px-6 py-3.5 flex items-center justify-between text-left text-xs font-mono text-graphite-300 bg-graphite-850 hover:bg-graphite-800 transition-colors"
              >
                <div className="flex items-center space-x-2">
                  <Terminal className="w-4 h-4 text-indigo-400" />
                  <span className="font-semibold text-slate-200">Executed Structured Query Plan (Transparent)</span>
                </div>
                {showExecutedPlan ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>

              {showExecutedPlan && (
                <div className="p-4 bg-obsidian-950 border-t border-graphite-800">
                  <pre className="text-xs font-mono text-slate-300 overflow-x-auto p-3 rounded-lg bg-graphite-950 border border-graphite-800">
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
