import React, { useEffect, useState } from 'react';
import {
  FlaskConical,
  RotateCcw,
  Activity,
  Layers,
  FileText,
  CheckCircle2,
  XCircle,
  ExternalLink,
} from 'lucide-react';
import {
  AblationReport,
  Claim,
  Entity,
  ReasoningResult,
  StructuredQueryPlan,
} from '../types';
import { api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';

interface StressLabProps {
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
}

export const StressLab: React.FC<StressLabProps> = ({
  onSelectEntity,
  onSelectClaim,
  onSelectDocument,
}) => {
  // Preset investigative scenarios with verifiable multi-hop lineages
  const testScenarios: Array<{
    id: string;
    title: string;
    question: string;
    plan: StructuredQueryPlan;
    targetId: string;
    targetName: string;
  }> = [
    {
      id: 'SCENARIO-01',
      title: 'Synaptic Core Engine (3-Hop Prometheus)',
      question: 'What technology was developed by the organization founded by the researcher on Project Prometheus?',
      plan: {
        start_entity: 'ent_proj_prometheus',
        steps: [
          { predicate: 'WORKED_ON', direction: 'incoming', target_type: 'PERSON' },
          { predicate: 'FOUNDED', direction: 'outgoing', target_type: 'ORGANIZATION' },
          { predicate: 'DEVELOPED', direction: 'outgoing', target_type: 'TECHNOLOGY' },
        ],
        max_hops: 3,
      },
      targetId: 'ent_tech_synaptic_core',
      targetName: 'Synaptic Core Engine',
    },
    {
      id: 'SCENARIO-02',
      title: 'Synaptic Core Engine Lineage',
      question: 'What technology was developed by Synapse Bio?',
      plan: {
        start_entity: 'ent_synapse_bio',
        steps: [
          { predicate: 'DEVELOPED', direction: 'outgoing', target_type: 'TECHNOLOGY' },
        ],
        max_hops: 1,
      },
      targetId: 'ent_tech_synaptic_core',
      targetName: 'Synaptic Core Engine',
    },
    {
      id: 'SCENARIO-03',
      title: 'Zurich Innovation Center Location',
      question: 'Where is the employer of the collaborator of Dr. Elena Rostova located?',
      plan: {
        start_entity: 'ent_tariq_al_mansoor',
        steps: [
          { predicate: 'EMPLOYED_BY', direction: 'outgoing', target_type: 'ORGANIZATION' },
          { predicate: 'LOCATED_IN', direction: 'outgoing', target_type: 'LOCATION' },
        ],
        max_hops: 2,
      },
      targetId: 'ent_loc_zurich',
      targetName: 'Zurich Innovation Center',
    },
  ];

  const { pendingStressScenario, clearPendingStressScenario } = useNoesis();
  const [customScenario, setCustomScenario] = useState<
    ((typeof testScenarios)[0] & {
      initialExcludedDocs?: string[];
      sourceDocumentIds?: string[];
      temporalConstraint?: string | null;
      pathsSummary?: string[];
    }) | null
  >(null);
  const [selectedScenario, setSelectedScenario] = useState<
    (typeof testScenarios)[0] & {
      initialExcludedDocs?: string[];
      sourceDocumentIds?: string[];
      temporalConstraint?: string | null;
      pathsSummary?: string[];
    }
  >(testScenarios[0]);
  const [baselineResult, setBaselineResult] = useState<ReasoningResult | null>(null);
  const [ablatedResult, setAblatedResult] = useState<ReasoningResult | null>(null);
  const [ablationReport, setAblationReport] = useState<AblationReport | null>(null);
  const [excludedDocs, setExcludedDocs] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const availableScenarios = customScenario ? [customScenario, ...testScenarios] : testScenarios;

  // Initialize scenario
  const initScenario = async (
    sc: (typeof testScenarios)[0] & {
      initialExcludedDocs?: string[];
      sourceDocumentIds?: string[];
      temporalConstraint?: string | null;
      pathsSummary?: string[];
    }
  ) => {
    setSelectedScenario(sc);
    const initialExcluded = sc.initialExcludedDocs || sc.plan.excluded_document_ids || [];
    setExcludedDocs(initialExcluded);
    setLoading(true);
    try {
      const [baseRes, report] = await Promise.all([
        api.executeQuery(sc.plan),
        api.runCounterfactual(sc.plan, sc.targetId).catch(() => null),
      ]);
      setBaselineResult(baseRes);
      setAblatedResult(baseRes);
      setAblationReport(report);
    } catch (err) {
      console.error('Error initializing stress lab scenario:', err);
      setBaselineResult(null);
      setAblatedResult(null);
      setAblationReport(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (pendingStressScenario) {
      const custom = {
        id: pendingStressScenario.id,
        title: pendingStressScenario.title,
        question: pendingStressScenario.question,
        plan: pendingStressScenario.plan,
        targetId: pendingStressScenario.targetEntityId,
        targetName: pendingStressScenario.targetName,
        initialExcludedDocs: pendingStressScenario.excludedDocumentIds,
        sourceDocumentIds: pendingStressScenario.sourceDocumentIds,
        temporalConstraint: pendingStressScenario.temporalConstraint,
        pathsSummary: pendingStressScenario.pathsSummary,
      };
      setCustomScenario(custom);
      clearPendingStressScenario();
      void initScenario(custom);
    }
  }, [pendingStressScenario]);

  useEffect(() => {
    if (!pendingStressScenario) {
      void initScenario(testScenarios[0]);
    }
  }, []);

  // Handle document toggle exclusion
  const handleToggleDoc = async (docId: string) => {
    const nextExcluded = excludedDocs.includes(docId)
      ? excludedDocs.filter((d) => d !== docId)
      : [...excludedDocs, docId];

    setExcludedDocs(nextExcluded);
    setLoading(true);
    try {
      const modifiedPlan: StructuredQueryPlan = {
        ...selectedScenario.plan,
        excluded_document_ids: nextExcluded,
      };
      const newRes = await api.executeQuery(modifiedPlan);
      setAblatedResult(newRes);
    } catch (err) {
      console.error('Error recomputing ablated query:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleResetAblation = async () => {
    setExcludedDocs([]);
    setLoading(true);
    try {
      const newRes = await api.executeQuery(selectedScenario.plan);
      setAblatedResult(newRes);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const allSupportingDocs = Array.from(
    new Set([
      ...(baselineResult?.critical_documents || []),
      ...(baselineResult?.paths?.flatMap((p) => p.supporting_document_ids) || []),
      ...(ablationReport?.critical_sources || []),
      ...(ablationReport?.redundant_sources || []),
    ])
  );

  const conclusionSurvived =
    ablatedResult &&
    ablatedResult.status === 'success' &&
    ablatedResult.matching_entities.some((e) => e.id === selectedScenario.targetId || e.canonical_name === selectedScenario.targetName);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 font-sans">
      {/* Header Banner */}
      <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5 mb-1.5">
            <FlaskConical className="w-5 h-5 text-amber-400" />
            <h2 className="text-base font-semibold text-white tracking-tight">Evidence Stress Lab (Counterfactual Ablation)</h2>
          </div>
          <p className="text-xs text-graphite-400 leading-relaxed max-w-2xl">
            Non-destructive falsification testing. Exclude supporting source documents to evaluate whether a conclusion relies on a fragile single point of failure or redundant corroborating evidence.
          </p>
        </div>

        {/* Scenario Switcher */}
        <div className="flex items-center space-x-2 w-full md:w-auto">
          <select
            value={selectedScenario.id}
            onChange={(e) => {
              const sc = availableScenarios.find((s) => s.id === e.target.value);
              if (sc) void initScenario(sc);
            }}
            className="bg-obsidian-950 border border-graphite-750 text-slate-200 rounded-lg px-3 py-2 text-xs font-mono focus:outline-none w-full md:w-64"
          >
            {availableScenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Grid: Control Panel (Left) & Recomputed Conclusion State (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Source Exclusion Controls & Robustness Analysis */}
        <div className="lg:col-span-5 space-y-6">
          {/* Document Exclusion Switchboard */}
          <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-graphite-800">
              <div className="flex items-center space-x-2">
                <FileText className="w-4 h-4 text-indigo-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-graphite-300 font-mono">
                  Supporting Documents ({allSupportingDocs.length})
                </h3>
              </div>
              {excludedDocs.length > 0 && (
                <button
                  onClick={handleResetAblation}
                  className="text-xs text-amber-400 hover:text-amber-300 flex items-center space-x-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restore All</span>
                </button>
              )}
            </div>

            <p className="text-xs text-graphite-400">
              Toggle checkboxes to ablate source documents from the reasoning graph:
            </p>

            <div className="space-y-2">
              {allSupportingDocs.map((docId) => {
                const isExcluded = excludedDocs.includes(docId);
                const isCritical = ablationReport?.critical_sources.includes(docId);
                return (
                  <div
                    key={docId}
                    className={`flex items-center justify-between p-3 rounded-lg border transition-all ${
                      isExcluded
                        ? 'bg-coral-950/20 border-coral-500/40 text-coral-300 line-through'
                        : 'bg-obsidian-950 border-graphite-800 hover:border-graphite-700 text-slate-200'
                    }`}
                  >
                    <label className="flex items-center space-x-3 cursor-pointer flex-1 select-none">
                      <input
                        type="checkbox"
                        checked={!isExcluded}
                        onChange={() => handleToggleDoc(docId)}
                        className="rounded bg-graphite-800 border-graphite-700 text-indigo-500 focus:ring-0"
                      />
                      <div className="flex flex-col">
                        <span className="font-mono text-xs font-semibold">{docId}</span>
                        {isCritical && (
                          <span className="text-[10px] font-mono text-coral-400 not-italic no-underline">
                            Critical Point of Failure
                          </span>
                        )}
                      </div>
                    </label>

                    <button
                      onClick={() => onSelectDocument(docId)}
                      className="text-graphite-400 hover:text-cyan-400 p-1"
                      title="Inspect in Vault"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mathematical Robustness Score Card */}
          {ablationReport && (
            <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-graphite-800">
                <span className="text-xs font-bold uppercase tracking-wider text-graphite-300 font-mono">
                  Robustness Metric R(C)
                </span>
                <span
                  className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${
                    ablationReport.robustness_score < 0.5
                      ? 'bg-coral-500/10 text-coral-400 border-coral-500/20'
                      : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  }`}
                >
                  {(ablationReport.robustness_score * 100).toFixed(0)}% Survival
                </span>
              </div>

              {/* Progress bar */}
              <div className="w-full bg-graphite-800 rounded-full h-2 overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    ablationReport.robustness_score < 0.5 ? 'bg-coral-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${ablationReport.robustness_score * 100}%` }}
                />
              </div>

              <div className="text-xs text-graphite-300 space-y-2">
                {ablationReport.critical_sources.length > 0 ? (
                  <div className="p-3 rounded-lg bg-coral-950/20 border border-coral-500/30 text-coral-200 space-y-1">
                    <strong className="block text-coral-300 font-mono text-xs">
                      Fragility Warning:
                    </strong>
                    <p className="text-[11px] leading-relaxed">
                      Conclusion collapses if{' '}
                      <strong className="text-white">{ablationReport.critical_sources.join(', ')}</strong> is removed. No corroborating paths exist.
                    </p>
                  </div>
                ) : (
                  <div className="p-3 rounded-lg bg-emerald-950/20 border border-emerald-500/30 text-emerald-200">
                    <strong className="block text-emerald-300 font-mono text-xs">
                      High Redundancy:
                    </strong>
                    <p className="text-[11px] leading-relaxed">
                      Conclusion survives removal of any individual source due to multi-document triangulation.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Recomputed Conclusion & Surviving Paths */}
        <div className="lg:col-span-7 space-y-6">
          {/* Conclusion Status Box */}
          <div
            className={`rounded-xl p-6 border shadow-xl transition-all ${
              conclusionSurvived
                ? 'bg-emerald-950/10 border-emerald-500/30'
                : 'bg-coral-950/10 border-coral-500/30'
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-graphite-800">
              <div className="flex items-center space-x-2.5">
                {conclusionSurvived ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                ) : (
                  <XCircle className="w-5 h-5 text-coral-400" />
                )}
                <h3 className="text-sm font-semibold text-white">
                  Conclusion State:{' '}
                  <span className={conclusionSurvived ? 'text-emerald-400' : 'text-coral-400'}>
                    {conclusionSurvived ? 'SURVIVED' : 'COLLAPSED'}
                  </span>
                </h3>
              </div>

              <span className="text-xs font-mono text-graphite-400">
                Ablated Sources: {excludedDocs.length}
              </span>
            </div>

            <div className="mt-4 space-y-2">
              <span className="text-[11px] font-mono uppercase text-graphite-400 tracking-wider block">
                Target Hypothesis:
              </span>
              <p className="text-sm text-slate-200 font-sans font-medium">
                {selectedScenario.question}
              </p>
              <div className="text-xs text-graphite-400 pt-2 font-mono space-y-1">
                <div>
                  Candidate Entity: <strong className="text-white">{selectedScenario.targetName}</strong>
                </div>
                {(selectedScenario.temporalConstraint ||
                  (selectedScenario.sourceDocumentIds && selectedScenario.sourceDocumentIds.length > 0)) && (
                  <div className="flex flex-wrap gap-2 text-[11px] pt-1">
                    {selectedScenario.temporalConstraint && (
                      <span className="px-2 py-0.5 rounded bg-graphite-850 border border-graphite-700 text-cyan-300">
                        Temporal scope: {selectedScenario.temporalConstraint}
                      </span>
                    )}
                    {selectedScenario.sourceDocumentIds && selectedScenario.sourceDocumentIds.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-graphite-850 border border-graphite-700 text-emerald-300">
                        Restricted sources: {selectedScenario.sourceDocumentIds.join(', ')}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Reasoning Paths Visualizer (Surviving vs Faded) */}
          <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-graphite-800">
              <div className="flex items-center space-x-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-graphite-300 font-mono">
                  Path Lineage State ({ablatedResult?.paths.length || 0} Active Paths)
                </h3>
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs text-graphite-400 font-mono">
                <Activity className="w-4 h-4 animate-spin mx-auto mb-2 text-indigo-400" />
                Recomputing traversal on ablated graph...
              </div>
            ) : ablatedResult?.paths && ablatedResult.paths.length > 0 ? (
              <div className="space-y-3">
                {ablatedResult.paths.map((p, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl bg-obsidian-950 border border-emerald-500/30 space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs font-mono text-emerald-400">
                      <span>Path #{idx + 1} (Intact)</span>
                      <span>Confidence: {(p.path_confidence * 100).toFixed(0)}%</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {p.segments.map((seg, sIdx) => (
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
                          >
                            --[{seg.claim.predicate}]--&gt;
                          </button>
                          {sIdx === p.segments.length - 1 && (
                            <button
                              onClick={() => onSelectEntity(seg.to_entity)}
                              className="px-2.5 py-1 rounded bg-emerald-950 text-emerald-200 border border-emerald-700 text-xs font-bold"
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
            ) : (
              <div className="p-8 rounded-xl bg-coral-950/20 border border-coral-500/30 text-center space-y-2">
                <XCircle className="w-8 h-8 text-coral-400 mx-auto" />
                <h4 className="text-sm font-semibold text-coral-200">All Reasoning Paths Severed</h4>
                <p className="text-xs text-coral-300/80 max-w-md mx-auto">
                  Removing the selected source document(s) eliminated all evidentiary bridges connecting the start entity to the target conclusion.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
