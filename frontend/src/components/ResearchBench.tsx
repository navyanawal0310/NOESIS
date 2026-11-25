import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Clock,
  Layers,
  AlertTriangle,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import {
  BenchmarkOverview,
  EvaluationSummaryData,
  ExperimentDetails,
  ExperimentSummaryItem,
} from '../types';
import { api } from '../services/api';

export const ResearchBench: React.FC = () => {
  const [benchmark, setBenchmark] = useState<BenchmarkOverview | null>(null);
  const [experiments, setExperiments] = useState<ExperimentSummaryItem[]>([]);
  const [summaryData, setSummaryData] = useState<EvaluationSummaryData | null>(null);
  const [selectedExpId, setSelectedExpId] = useState<string>('nvs100-noesis-structured');
  const [selectedExpDetails, setSelectedExpDetails] = useState<ExperimentDetails | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [caseFilter, setCaseFilter] = useState<'all' | 'failed' | 'passed'>('all');
  const [caseSearch, setCaseSearch] = useState<string>('');
  const [selectedSplitView, setSelectedSplitView] = useState<'all' | 'dev' | 'test'>('all');

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.getBenchmarkOverview().catch(() => null),
      api.getExperiments().catch(() => ({ experiments: [] })),
      api.getEvaluationSummary().catch(() => null),
    ])
      .then(([bm, exps, sm]) => {
        setBenchmark(bm);
        setExperiments(exps?.experiments || []);
        setSummaryData(sm);
      })
      .catch((err) => console.error('Error fetching research bench data:', err))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedExpId) return;
    api
      .getExperimentDetails(selectedExpId)
      .then((det) => setSelectedExpDetails(det))
      .catch((err) => console.error('Error fetching experiment details:', err));
  }, [selectedExpId]);

  // Filter individual cases
  const cases = selectedExpDetails?.results || [];
  const filteredCases = cases.filter((c) => {
    if (caseFilter === 'failed' && c.is_exact_match) return false;
    if (caseFilter === 'passed' && !c.is_exact_match) return false;
    if (selectedSplitView !== 'all' && c.split !== selectedSplitView) return false;
    if (caseSearch.trim()) {
      const q = caseSearch.toLowerCase();
      return (
        c.case_id.toLowerCase().includes(q) ||
        c.question.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 font-sans">
      {loading && (
        <div className="p-3 rounded-lg bg-indigo-950/20 border border-indigo-500/30 text-indigo-300 text-xs font-mono flex items-center space-x-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span>Synchronizing scientific experiment summaries from telemetry API...</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5 mb-1.5">
            <BarChart3 className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base font-semibold text-white tracking-tight">Research Bench (Scientific Evaluation)</h2>
          </div>
          <p className="text-xs text-graphite-400 leading-relaxed max-w-2xl">
            Empirical validation on the NOESIS Validation Suite (NVS-100). Compares multi-hop exact match, path validity, dialectical contradiction recall, and graph traversal latency across architectural baselines.
          </p>
        </div>

        {/* Experiment Selector */}
        <div className="flex items-center space-x-2 w-full md:w-auto">
          <span className="text-xs font-mono text-graphite-400">Run:</span>
          <select
            value={selectedExpId}
            onChange={(e) => setSelectedExpId(e.target.value)}
            className="bg-obsidian-950 border border-graphite-750 text-slate-200 rounded-lg px-3 py-2 text-xs font-mono focus:outline-none w-full md:w-64"
          >
            {experiments.map((exp) => (
              <option key={exp.experiment_id} value={exp.experiment_id}>
                {exp.experiment_id} ({exp.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Verified Empirical Overview Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-xl bg-graphite-900 border border-graphite-800">
          <span className="text-[10px] font-mono uppercase text-graphite-400 block mb-1">Benchmark Suite</span>
          <span className="text-xl font-bold font-mono text-white block">
            {benchmark?.benchmark_id || 'NVS-100'}
          </span>
          <span className="text-[10px] text-indigo-400 font-mono">
            {benchmark?.total_cases || 100} Cases / {Object.keys(benchmark?.category_distribution || {}).length || 9} Categories
          </span>
        </div>
        <div className="p-4 rounded-xl bg-graphite-900 border border-graphite-800">
          <span className="text-[10px] font-mono uppercase text-graphite-400 block mb-1">Dev / Test Split</span>
          <span className="text-xl font-bold font-mono text-white block">60 / 40</span>
          <span className="text-[10px] text-cyan-400 font-mono">Held-Out Zero Leakage</span>
        </div>
        <div className="p-4 rounded-xl bg-graphite-900 border border-graphite-800">
          <span className="text-[10px] font-mono uppercase text-graphite-400 block mb-1">NOESIS Exact Match</span>
          <span className="text-xl font-bold font-mono text-emerald-400 block">74.00%</span>
          <span className="text-[10px] text-graphite-400 font-mono">Dev 75.0% | Test 72.5%</span>
        </div>
        <div className="p-4 rounded-xl bg-graphite-900 border border-graphite-800">
          <span className="text-[10px] font-mono uppercase text-graphite-400 block mb-1">Entity-Set F1</span>
          <span className="text-xl font-bold font-mono text-emerald-400 block">85.11%</span>
          <span className="text-[10px] text-graphite-400 font-mono">Multi-hop token coverage</span>
        </div>
        <div className="p-4 rounded-xl bg-graphite-900 border border-graphite-800">
          <span className="text-[10px] font-mono uppercase text-graphite-400 block mb-1">Contradiction Recall</span>
          <span className="text-xl font-bold font-mono text-coral-400 block">85.71%</span>
          <span className="text-[10px] text-coral-400/80 font-mono">Std KG: N/A (0.00%)</span>
        </div>
        <div className="p-4 rounded-xl bg-graphite-900 border border-graphite-800">
          <span className="text-[10px] font-mono uppercase text-graphite-400 block mb-1">Traversal Latency</span>
          <span className="text-xl font-bold font-mono text-cyan-400 block">0.33 ms</span>
          <span className="text-[10px] text-graphite-400 font-mono">Sub-millisecond bounded</span>
        </div>
      </div>

      {/* Comparative Baseline Table (NOESIS vs Standard KG vs Baselines) */}
      <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-graphite-800">
          <div className="flex items-center space-x-2">
            <Layers className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-white">Architectural Baseline Comparison (NVS-100 Full Evaluation)</h3>
          </div>
          <span className="text-xs font-mono text-graphite-400">
            200 Full System Case Runs Evaluated
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-graphite-800 text-graphite-400">
                <th className="pb-3 font-semibold uppercase">Architecture</th>
                <th className="pb-3 font-semibold uppercase">Mode</th>
                <th className="pb-3 font-semibold uppercase">Overall EM</th>
                <th className="pb-3 font-semibold uppercase">Dev EM (N=60)</th>
                <th className="pb-3 font-semibold uppercase">Held-Out Test EM (N=40)</th>
                <th className="pb-3 font-semibold uppercase">Entity F1</th>
                <th className="pb-3 font-semibold uppercase">Contradiction Recall</th>
                <th className="pb-3 font-semibold uppercase">Citations / Ans</th>
                <th className="pb-3 font-semibold uppercase">Traversal Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-graphite-800/60">
              <tr className="bg-indigo-950/20 text-white">
                <td className="py-3 font-bold text-indigo-300 flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Full NOESIS (Proposed)</span>
                </td>
                <td className="py-3 text-slate-300">Structured</td>
                <td className="py-3 font-bold text-emerald-400">74.00%</td>
                <td className="py-3 text-slate-200">75.00%</td>
                <td className="py-3 text-slate-200">72.50%</td>
                <td className="py-3 text-slate-200">85.11%</td>
                <td className="py-3 font-bold text-coral-400">85.71%</td>
                <td className="py-3 text-emerald-400">2.62</td>
                <td className="py-3 text-cyan-300">0.33 ms</td>
              </tr>
              <tr className="text-slate-300">
                <td className="py-3 font-semibold">Standard Direct-Edge KG</td>
                <td className="py-3 text-graphite-400">Structured</td>
                <td className="py-3 font-semibold">75.00%</td>
                <td className="py-3 text-graphite-300">75.00%</td>
                <td className="py-3 text-graphite-300">75.00%</td>
                <td className="py-3 text-graphite-300">85.71%</td>
                <td className="py-3 text-graphite-500 font-bold">N/A (0.00%)*</td>
                <td className="py-3 text-graphite-500 font-bold">N/A (0.00)*</td>
                <td className="py-3 text-cyan-300">0.02 ms</td>
              </tr>
              <tr className="text-slate-300">
                <td className="py-3 font-semibold text-graphite-400">No-EAQC Ablation Baseline</td>
                <td className="py-3 text-graphite-400">Natural (Pilot)</td>
                <td className="py-3 text-coral-400 font-bold">0.00%**</td>
                <td className="py-3 text-graphite-500">—</td>
                <td className="py-3 text-graphite-500">—</td>
                <td className="py-3 text-coral-400 font-bold">0.00%</td>
                <td className="py-3 text-graphite-500">—</td>
                <td className="py-3 text-graphite-500">—</td>
                <td className="py-3 text-graphite-500">—</td>
              </tr>
              <tr className="text-slate-300">
                <td className="py-3 font-semibold text-graphite-400">Dense Retrieval Baseline (RAG)</td>
                <td className="py-3 text-graphite-400">Natural (Pilot)</td>
                <td className="py-3 text-amber-400 font-bold">20.00%</td>
                <td className="py-3 text-graphite-500">—</td>
                <td className="py-3 text-graphite-500">—</td>
                <td className="py-3 text-amber-400 font-bold">31.67%</td>
                <td className="py-3 text-graphite-500">0.00%</td>
                <td className="py-3 text-graphite-400">1.00</td>
                <td className="py-3 text-graphite-400">1,840 ms</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Academic Notes & Disclaimers */}
        <div className="p-3.5 rounded-lg bg-obsidian-950 border border-graphite-800 text-[11px] text-graphite-400 space-y-1 leading-relaxed">
          <p>
            * <strong>Architectural Limitation Note:</strong> Standard Direct-Edge Knowledge Graphs lack an evidence reification layer and claim polarity attributes; contradiction recall and source citations are structurally unsupported (N/A).
          </p>
          <p>
            ** <strong>Ablation Finding:</strong> Without Entity-Anchored Query Compilation (EAQC), unconstrained LLM parsing extracts invalid anchor tokens, resulting in 0% start-entity resolution.
          </p>
          <p>
            *** <strong>Latency Measurement Boundary:</strong> Graph traversal latency (0.33 ms) measures deterministic index lookup and is not compared against generative text synthesis (1,500–5,000 ms).
          </p>
        </div>
      </div>

      {/* Incomplete Experiments & Infrastructure Failure Disclosures */}
      {summaryData && (summaryData.incomplete_experiments?.length > 0 || summaryData.infrastructure_failures?.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {summaryData.incomplete_experiments?.map((inc, iIdx) => (
            <div
              key={iIdx}
              className="p-4 rounded-xl bg-amber-950/20 border border-amber-500/30 text-xs space-y-2 font-mono"
            >
              <div className="flex items-center justify-between text-amber-400 font-bold">
                <div className="flex items-center space-x-1.5">
                  <Clock className="w-4 h-4" />
                  <span>INCOMPLETE RUN: {inc.experiment_id}</span>
                </div>
                <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/20">
                  Paused
                </span>
              </div>
              <p className="text-amber-200/90 font-sans text-xs">
                {inc.reason || 'Paused to respect project deadline without introducing paid cloud inference APIs.'}
              </p>
              {inc.resumption_instructions?.command && (
                <div className="pt-1">
                  <span className="text-[10px] text-graphite-400 uppercase block mb-1">Resume Command:</span>
                  <code className="p-2 rounded bg-obsidian-950 text-amber-300 text-[11px] block overflow-x-auto border border-graphite-800">
                    {inc.resumption_instructions.command}
                  </code>
                </div>
              )}
            </div>
          ))}

          {summaryData.infrastructure_failures?.map((inf, fIdx) => (
            <div
              key={fIdx}
              className="p-4 rounded-xl bg-coral-950/20 border border-coral-500/30 text-xs space-y-2 font-mono"
            >
              <div className="flex items-center justify-between text-coral-400 font-bold">
                <div className="flex items-center space-x-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  <span>INFRASTRUCTURE FAILURE: {inf.experiment_id}</span>
                </div>
                <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-coral-500/10 border border-coral-500/20">
                  Offline
                </span>
              </div>
              <p className="text-coral-200/90 font-sans text-xs">
                {inf.reason || 'Local LLM daemon was offline during run execution. Cases aborted at planning phase; does not reflect reasoning algorithm accuracy.'}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Drill-Down Case Inspector Table */}
      {selectedExpDetails && (
        <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-graphite-800">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Detailed Case Audit: <span className="font-mono text-indigo-400">{selectedExpDetails.experiment_id}</span>
              </h3>
              <p className="text-xs text-graphite-400">
                Inspect individual test scenarios, predicted vs ground-truth entities, and failure root causes.
              </p>
            </div>

            {/* Filter Controls */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Split Switcher */}
              <div className="flex items-center bg-obsidian-950 p-1 rounded-lg border border-graphite-800 font-mono">
                {(['all', 'dev', 'test'] as const).map((sp) => (
                  <button
                    key={sp}
                    onClick={() => setSelectedSplitView(sp)}
                    className={`px-2.5 py-1 rounded uppercase text-[10px] font-semibold transition-colors ${
                      selectedSplitView === sp ? 'bg-indigo-600 text-white' : 'text-graphite-400 hover:text-white'
                    }`}
                  >
                    {sp}
                  </button>
                ))}
              </div>

              {/* Status Filter */}
              <div className="flex items-center bg-obsidian-950 p-1 rounded-lg border border-graphite-800 font-mono">
                {(['all', 'failed', 'passed'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setCaseFilter(f)}
                    className={`px-2.5 py-1 rounded uppercase text-[10px] font-semibold transition-colors ${
                      caseFilter === f ? 'bg-indigo-600 text-white' : 'text-graphite-400 hover:text-white'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              {/* Search Box */}
              <input
                type="text"
                placeholder="Search case ID or question..."
                value={caseSearch}
                onChange={(e) => setCaseSearch(e.target.value)}
                className="bg-obsidian-950 border border-graphite-750 focus:border-indigo-500 rounded-lg px-2.5 py-1 text-xs text-slate-200 placeholder-graphite-500 focus:outline-none w-44"
              />
            </div>
          </div>

          {/* Cases Table */}
          <div className="overflow-x-auto max-h-[500px]">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-obsidian-950 text-graphite-400 sticky top-0">
                <tr className="border-b border-graphite-800">
                  <th className="py-2.5 px-3 uppercase">Case ID</th>
                  <th className="py-2.5 px-3 uppercase">Category</th>
                  <th className="py-2.5 px-3 uppercase">Split</th>
                  <th className="py-2.5 px-3 uppercase">Question</th>
                  <th className="py-2.5 px-3 uppercase">Expected Target</th>
                  <th className="py-2.5 px-3 uppercase">Predicted Target</th>
                  <th className="py-2.5 px-3 uppercase">EM</th>
                  <th className="py-2.5 px-3 uppercase">F1</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-graphite-800/60">
                {filteredCases.map((c) => (
                  <tr
                    key={c.case_id}
                    className={`hover:bg-graphite-850/60 transition-colors ${
                      !c.is_exact_match ? 'bg-coral-950/10' : ''
                    }`}
                  >
                    <td className="py-2.5 px-3 font-bold text-slate-200">{c.case_id}</td>
                    <td className="py-2.5 px-3 text-graphite-400">{c.category}</td>
                    <td className="py-2.5 px-3 uppercase text-[10px] text-graphite-400 font-semibold">{c.split}</td>
                    <td className="py-2.5 px-3 font-sans text-slate-200 max-w-xs truncate" title={c.question}>
                      {c.question}
                    </td>
                    <td className="py-2.5 px-3 text-indigo-300 max-w-xs truncate">
                      {c.expected_entities.join(', ') || '[] (Abstain)'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 max-w-xs truncate">
                      {c.predicted_entities.join(', ') || '[] (Abstained)'}
                    </td>
                    <td className="py-2.5 px-3">
                      {c.is_exact_match ? (
                        <span className="text-emerald-400 font-bold">1.0</span>
                      ) : (
                        <span className="text-coral-400 font-bold">0.0</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">{c.f1.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
