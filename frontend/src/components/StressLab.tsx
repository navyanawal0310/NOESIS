import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FlaskConical,
  GitCompare,
  GitFork,
  History,
  LayoutGrid,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  Claim,
  Entity,
  StressExperimentHistoryEntry,
  StressExperimentResponse,
  StressGraphEdge,
  StressLayoutMode,
  StressPresetItem,
  StressScenarioRecord,
  StructuredQueryPlan,
} from '../types';
import { api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';
import {
  buildExperimentJsonExport,
  buildExperimentMarkdownReport,
  useStressExperiments,
} from '../hooks/useStressExperiments';
import { StressReasoningGraphs } from './stress/StressReasoningGraphs';
import {
  StressImpactView,
  StressScenarioComparison,
} from './stress/StressImpactAndCompare';

interface StressLabProps {
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
}

const FALLBACK_PLAN: StructuredQueryPlan = {
  start_entity: 'ent_proj_prometheus',
  steps: [
    { predicate: 'WORKED_ON', direction: 'incoming' },
    { predicate: 'FOUNDED', direction: 'outgoing' },
    { predicate: 'DEVELOPED', direction: 'outgoing' },
  ],
  max_hops: 3,
  target_entity_id: 'ent_tech_synaptic_core',
};

export const StressLab: React.FC<StressLabProps> = ({
  onSelectEntity,
  onSelectClaim,
  onSelectDocument,
}) => {
  const {
    setActiveTab,
    activeWorkspaceId,
    health,
    preferences,
    entities,
    claims,
    pendingStressScenario,
    clearPendingStressScenario,
    openAddToCanvasModal,
  } = useNoesis();

  const reducedMotion = useMemo(() => {
    if (preferences.reducedMotion === 'reduce') return true;
    if (preferences.reducedMotion === 'no-preference') return false;
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, [preferences.reducedMotion]);

  // Verified presets + active base investigation
  const [presets, setPresets] = useState<StressPresetItem[]>([]);
  const [isSyntheticCorpus, setIsSyntheticCorpus] = useState<boolean>(false);
  const [activeBase, setActiveBase] = useState<{
    id: string;
    title: string;
    question: string;
    plan: StructuredQueryPlan;
    targetEntityId: string;
    targetName: string;
    graphRevision?: string;
    sourceModule?: string;
  }>({
    id: 'PRESET-CRITICAL-COLLAPSE',
    title: 'Conclusion fails when primary founder record is removed',
    question:
      'What technology was developed by the organization founded by the researcher on Project Prometheus?',
    plan: FALLBACK_PLAN,
    targetEntityId: 'ent_tech_synaptic_core',
    targetName: 'Synaptic Core Engine',
  });

  // Experiment filter controls
  const [excludedDocs, setExcludedDocs] = useState<string[]>([]);
  const [excludedEvidenceIds, setExcludedEvidenceIds] = useState<string[]>([]);
  const [excludedGroups, setExcludedGroups] = useState<string[]>([]);
  const [includedOnlyDocs, setIncludedOnlyDocs] = useState<string[] | null>(null);
  const [excludeOpposing, setExcludeOpposing] = useState<boolean>(false);
  const [temporalOverrideInput, setTemporalOverrideInput] = useState<string>('');
  const [temporalOverrideApplied, setTemporalOverrideApplied] = useState<string | null>(null);
  const [expandedSourceQuotes, setExpandedSourceQuotes] = useState<Record<string, boolean>>({});
  const [selectedDocsForBulk, setSelectedDocsForBulk] = useState<string[]>([]);

  // Experiment data
  const [experiment, setExperiment] = useState<StressExperimentResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Views & layout
  const [centerMode, setCenterMode] = useState<'graphs' | 'impact' | 'compare'>('graphs');
  const [layoutMode, setLayoutMode] = useState<StressLayoutMode>('side_by_side');
  const [leftTab, setLeftTab] = useState<'sources' | 'scenarios' | 'history'>('sources');
  const [rightTab, setRightTab] = useState<'inspector' | 'criticality' | 'robustness'>('inspector');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState<boolean>(false);
  const [showTechnicalIds, setShowTechnicalIds] = useState<boolean>(false);
  const [advancedScopeOpen, setAdvancedScopeOpen] = useState<boolean>(false);
  const [exportOpen, setExportOpen] = useState<boolean>(false);

  // Inspector selection
  const [inspectedDocId, setInspectedDocId] = useState<string | null>(null);
  const [inspectedEdge, setInspectedEdge] = useState<StressGraphEdge | null>(null);

  // Scenarios & persistent local history
  const [scenarios, setScenarios] = useState<StressScenarioRecord[]>([]);
  const [scenarioTitleInput, setScenarioTitleInput] = useState<string>('');
  const [editingScenarioId, setEditingScenarioId] = useState<string | null>(null);
  const [editingScenarioName, setEditingScenarioName] = useState<string>('');
  const [activeExperimentId, setActiveExperimentId] = useState<string | undefined>(undefined);
  const [analystNotes, setAnalystNotes] = useState<string>('');

  const pngExportRef = useRef<(() => void) | null>(null);

  const { experiments, saveExperiment, deleteExperiment, isExperimentStale } =
    useStressExperiments(activeWorkspaceId || 'default', health?.graph_revision || '');

  const runEvaluation = useCallback(
    async (opts: {
      base: typeof activeBase;
      exclDocs: string[];
      exclEvs?: string[];
      exclGroups: string[];
      onlyDocs: string[] | null;
      exclOpp: boolean;
      temporalOverride?: string | null;
      includeAblation?: boolean;
    }) => {
      if (!opts.base?.plan || !opts.base.plan.start_entity) {
        setErrorMsg('No structured query plan is loaded for this counterfactual experiment.');
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await api.evaluateStressLabExperiment({
          investigation_id: opts.base.id,
          query_plan: opts.base.plan,
          target_entity_id: opts.base.targetEntityId || undefined,
          excluded_document_ids: opts.exclDocs,
          excluded_evidence_ids: opts.exclEvs ?? [],
          excluded_source_groups: opts.exclGroups,
          included_only_document_ids: opts.onlyDocs,
          exclude_opposing_evidence: opts.exclOpp,
          temporal_override: opts.temporalOverride ?? null,
          include_ablation_matrix: opts.includeAblation ?? true,
        });
        setExperiment(res);
      } catch (err: any) {
        setErrorMsg(err?.message || 'Unable to execute counterfactual stress test against backend.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Fetch verified presets cleanly on mount / refresh
  useEffect(() => {
    api
      .getStressLabPresets()
      .then((res) => {
        setPresets(res.presets || []);
        setIsSyntheticCorpus(res.is_synthetic_corpus);
        if (!pendingStressScenario && res.presets.length > 0 && activeBase.id === 'PRESET-CRITICAL-COLLAPSE') {
          const first = res.presets[0];
          const initBase = {
            id: first.id,
            title: first.title,
            question: first.question,
            plan: first.plan,
            targetEntityId: first.target_entity_id,
            targetName: first.target_name,
            graphRevision: res.graph_revision,
            sourceModule: 'preset',
          };
          setActiveBase(initBase);
          void runEvaluation({
            base: initBase,
            exclDocs: first.plan.excluded_document_ids || [],
            exclGroups: [],
            onlyDocs: null,
            exclOpp: false,
          });
        }
      })
      .catch(() => {
        if (!pendingStressScenario) {
          void runEvaluation({
            base: activeBase,
            exclDocs: [],
            exclGroups: [],
            onlyDocs: null,
            exclOpp: false,
          });
        }
      });
  }, [activeWorkspaceId, health?.graph_revision]);

  // Consume investigation handoff preserving exact query plan & constraints
  useEffect(() => {
    if (!pendingStressScenario) return;
    const nextBase = {
      id: pendingStressScenario.id,
      title: pendingStressScenario.title,
      question: pendingStressScenario.question,
      plan: pendingStressScenario.plan,
      targetEntityId: pendingStressScenario.targetEntityId,
      targetName: pendingStressScenario.targetName,
      graphRevision: pendingStressScenario.graphRevision,
      sourceModule: pendingStressScenario.sourceModule || 'investigation',
    };
    const initExcl = pendingStressScenario.excludedDocumentIds || pendingStressScenario.plan.excluded_document_ids || [];
    const initExclEv = pendingStressScenario.plan.excluded_evidence_ids || [];
    setActiveBase(nextBase);
    setExcludedDocs(initExcl);
    setExcludedEvidenceIds(initExclEv);
    setExcludedGroups([]);
    setIncludedOnlyDocs(null);
    setExcludeOpposing(false);
    setTemporalOverrideApplied(null);
    setTemporalOverrideInput(pendingStressScenario.plan.temporal_constraint || '');
    setScenarios([]);
    setActiveExperimentId(undefined);
    setInspectedEdge(null);
    setInspectedDocId(null);
    clearPendingStressScenario();
    void runEvaluation({
      base: nextBase,
      exclDocs: initExcl,
      exclEvs: initExclEv,
      exclGroups: [],
      onlyDocs: null,
      exclOpp: false,
      temporalOverride: null,
      includeAblation: true,
    });
  }, [pendingStressScenario]);

  // Debounced live recomputation helper when toggles change
  const recomputeWith = (patch: {
    exclDocs?: string[];
    exclEvs?: string[];
    exclGroups?: string[];
    onlyDocs?: string[] | null;
    exclOpp?: boolean;
    temporalOverride?: string | null;
  }) => {
    const nextExclDocs = patch.exclDocs !== undefined ? patch.exclDocs : excludedDocs;
    const nextExclEvs = patch.exclEvs !== undefined ? patch.exclEvs : excludedEvidenceIds;
    const nextExclGroups = patch.exclGroups !== undefined ? patch.exclGroups : excludedGroups;
    const nextOnlyDocs = patch.onlyDocs !== undefined ? patch.onlyDocs : includedOnlyDocs;
    const nextExclOpp = patch.exclOpp !== undefined ? patch.exclOpp : excludeOpposing;
    const nextTemporal = patch.temporalOverride !== undefined ? patch.temporalOverride : temporalOverrideApplied;

    setExcludedDocs(nextExclDocs);
    setExcludedEvidenceIds(nextExclEvs);
    setExcludedGroups(nextExclGroups);
    setIncludedOnlyDocs(nextOnlyDocs);
    setExcludeOpposing(nextExclOpp);
    setTemporalOverrideApplied(nextTemporal);
    void runEvaluation({
      base: activeBase,
      exclDocs: nextExclDocs,
      exclEvs: nextExclEvs,
      exclGroups: nextExclGroups,
      onlyDocs: nextOnlyDocs,
      exclOpp: nextExclOpp,
      temporalOverride: nextTemporal,
      includeAblation: true,
    });
  };

  const handleToggleSingleDoc = (docId: string) => {
    const next = excludedDocs.includes(docId)
      ? excludedDocs.filter((d) => d !== docId)
      : [...excludedDocs, docId];
    recomputeWith({ exclDocs: next, onlyDocs: null });
  };

  const handleToggleEvidence = (evidenceId: string) => {
    const next = excludedEvidenceIds.includes(evidenceId)
      ? excludedEvidenceIds.filter((id) => id !== evidenceId)
      : [...excludedEvidenceIds, evidenceId];
    recomputeWith({ exclEvs: next, onlyDocs: null });
  };

  const handleToggleGroupExclusion = (groupId: string) => {
    const next = excludedGroups.includes(groupId)
      ? excludedGroups.filter((g) => g !== groupId)
      : [...excludedGroups, groupId];
    recomputeWith({ exclGroups: next, onlyDocs: null });
  };

  const handleRestoreAll = () => {
    setSelectedDocsForBulk([]);
    setTemporalOverrideInput('');
    recomputeWith({
      exclDocs: [],
      exclEvs: [],
      exclGroups: [],
      onlyDocs: null,
      exclOpp: false,
      temporalOverride: null,
    });
  };

  // Scenario creation / management
  const handleSaveScenario = (customTitle?: string) => {
    if (!experiment) return;
    const sc: StressScenarioRecord = {
      scenarioId: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title:
        customTitle?.trim() ||
        scenarioTitleInput.trim() ||
        (excludedDocs.length > 0
          ? `Exclude ${excludedDocs.join(', ')}`
          : excludedEvidenceIds.length > 0
          ? `Exclude ${excludedEvidenceIds.length} evidence item(s)`
          : excludedGroups.length > 0
          ? `Exclude Group ${excludedGroups.join(', ')}`
          : temporalOverrideApplied
          ? `Temporal: ${temporalOverrideApplied}`
          : excludeOpposing
          ? 'Exclude Opposing Evidence'
          : `Baseline Snapshot #${scenarios.length + 1}`),
      originalQuestion: activeBase.question,
      plan: activeBase.plan,
      targetEntityId: activeBase.targetEntityId,
      targetName: activeBase.targetName,
      includedOnlyDocumentIds: includedOnlyDocs,
      excludedDocumentIds: excludedDocs,
      excludedEvidenceIds,
      excludedSourceGroups: excludedGroups,
      excludeOpposingEvidence: excludeOpposing,
      temporalConstraint: temporalOverrideApplied || activeBase.plan.temporal_constraint || null,
      graphRevision: experiment.graph_revision,
      executedAt: experiment.executed_at,
      result: experiment,
    };
    setScenarios((prev) => [...prev, sc]);
    setScenarioTitleInput('');
    setLeftTab('scenarios');
  };

  const handleLoadScenario = (sc: StressScenarioRecord) => {
    setExcludedDocs(sc.excludedDocumentIds);
    setExcludedEvidenceIds(sc.excludedEvidenceIds || []);
    setExcludedGroups(sc.excludedSourceGroups);
    setIncludedOnlyDocs(sc.includedOnlyDocumentIds);
    setExcludeOpposing(sc.excludeOpposingEvidence);
    const scTemp =
      sc.temporalConstraint && sc.temporalConstraint !== activeBase.plan.temporal_constraint
        ? sc.temporalConstraint
        : null;
    setTemporalOverrideApplied(scTemp);
    setTemporalOverrideInput(sc.temporalConstraint || '');
    setExperiment(sc.result);
    setCenterMode('graphs');
  };

  const handleSaveExperimentHistory = () => {
    if (!experiment) return;
    const saved = saveExperiment({
      experimentId: activeExperimentId,
      title: activeBase.title,
      originalQuestion: activeBase.question,
      plan: activeBase.plan,
      targetEntityId: activeBase.targetEntityId,
      targetName: activeBase.targetName,
      scenarios:
        scenarios.length > 0
          ? scenarios
          : [
              {
                scenarioId: `sc_base_${Date.now()}`,
                title: 'Latest Snapshot',
                originalQuestion: activeBase.question,
                plan: activeBase.plan,
                targetEntityId: activeBase.targetEntityId,
                targetName: activeBase.targetName,
                includedOnlyDocumentIds: includedOnlyDocs,
                excludedDocumentIds: excludedDocs,
                excludedEvidenceIds,
                excludedSourceGroups: excludedGroups,
                excludeOpposingEvidence: excludeOpposing,
                temporalConstraint: temporalOverrideApplied || activeBase.plan.temporal_constraint || null,
                graphRevision: experiment.graph_revision,
                executedAt: experiment.executed_at,
                result: experiment,
              },
            ],
      notes: analystNotes,
    });
    setActiveExperimentId(saved.experimentId);
    setLeftTab('history');
  };

  const handleReopenHistory = (entry: StressExperimentHistoryEntry) => {
    const nextBase = {
      id: entry.experimentId,
      title: entry.title,
      question: entry.originalQuestion,
      plan: entry.plan,
      targetEntityId: entry.targetEntityId,
      targetName: entry.targetName,
      graphRevision: entry.graphRevision,
    };
    setActiveBase(nextBase);
    setActiveExperimentId(entry.experimentId);
    setAnalystNotes(entry.notes || '');
    setScenarios(entry.scenarios);
    if (entry.scenarios[0]) {
      handleLoadScenario(entry.scenarios[0]);
    } else {
      void runEvaluation({
        base: nextBase,
        exclDocs: [],
        exclGroups: [],
        onlyDocs: null,
        exclOpp: false,
      });
    }
  };

  // Exports
  const handleExportMarkdown = () => {
    setExportOpen(false);
    if (!experiment) return;
    const md = buildExperimentMarkdownReport({
      title: activeBase.title,
      question: activeBase.question,
      experiment,
      notes: analystNotes,
    });
    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `noesis-stress-report-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    setExportOpen(false);
    if (!experiment) return;
    const payload = buildExperimentJsonExport({
      title: activeBase.title,
      question: activeBase.question,
      experiment,
      notes: analystNotes,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `noesis-stress-experiment-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const highlightedClaimIds = useMemo(() => {
    if (!inspectedDocId || !experiment) return [];
    const src = experiment.sources.find((s) => s.document_id === inspectedDocId);
    return src ? src.affected_claim_ids : [];
  }, [inspectedDocId, experiment]);

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const claimMap = useMemo(() => new Map(claims.map((c) => [c.id, c])), [claims]);

  const cmp = experiment?.conclusion_comparison;
  const hasActiveExclusions =
    excludedDocs.length > 0 ||
    excludedEvidenceIds.length > 0 ||
    excludedGroups.length > 0 ||
    Boolean(includedOnlyDocs) ||
    excludeOpposing ||
    Boolean(temporalOverrideApplied);

  const outcomeTone =
    cmp?.outcome_category === 'Conclusion remains supported'
      ? 'bg-[#34D399]/15 border-[#34D399]/40 text-[#A7F3D0]'
      : cmp?.outcome_category === 'Conclusion no longer supported'
      ? 'bg-[#F43F5E]/15 border-[#F43F5E]/40 text-[#FDA4AF]'
      : 'bg-[#E3B065]/15 border-[#E3B065]/40 text-[#FDE68A]';

  return (
    <div className="w-full h-full flex flex-col bg-[#141413] text-[#F0EEE6] overflow-hidden select-none">
      {/* 1. Compact Consolidated Header */}
      <header className="px-5 py-3 border-b border-[#343430] bg-[#181816] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-start gap-3 min-w-0 flex-1 basis-[340px]">
          <div className="w-8 h-8 rounded-lg bg-[#D97757]/15 border border-[#D97757]/35 flex items-center justify-center shrink-0 mt-0.5">
            <FlaskConical className="w-4 h-4 text-[#D97757]" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[14px] font-semibold text-[#F0EEE6] leading-snug">
                {activeBase.title}
              </h2>
              {isSyntheticCorpus && (
                <span className="px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[10.5px] text-[#D97757]">
                  Synthetic Demo
                </span>
              )}
              {temporalOverrideApplied && (
                <span className="px-2 py-0.5 rounded bg-[#60A5FA]/10 border border-[#60A5FA]/30 text-[10.5px] text-[#BFDBFE]">
                  Period: {temporalOverrideApplied}
                </span>
              )}
            </div>
            <p className="text-[12px] text-[#A6A59F] leading-snug">
              {activeBase.question}
            </p>
          </div>
        </div>

        {/* Consolidated Toolbar Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {presets.length > 0 && (
            <select
              aria-label="Verified Stress Test Presets"
              value={presets.some((p) => p.id === activeBase.id) ? activeBase.id : ''}
              onChange={(e) => {
                const found = presets.find((p) => p.id === e.target.value);
                if (!found) return;
                const nextBase = {
                  id: found.id,
                  title: found.title,
                  question: found.question,
                  plan: found.plan,
                  targetEntityId: found.target_entity_id,
                  targetName: found.target_name,
                  sourceModule: 'preset',
                };
                setActiveBase(nextBase);
                setExcludedDocs([]);
                setExcludedEvidenceIds([]);
                setExcludedGroups([]);
                setIncludedOnlyDocs(null);
                setExcludeOpposing(false);
                setTemporalOverrideApplied(null);
                setTemporalOverrideInput(found.plan.temporal_constraint || '');
                setScenarios([]);
                setCenterMode('graphs');
                void runEvaluation({
                  base: nextBase,
                  exclDocs: [],
                  exclEvs: [],
                  exclGroups: [],
                  onlyDocs: null,
                  exclOpp: false,
                  temporalOverride: null,
                  includeAblation: true,
                });
              }}
              className="h-8 px-2.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6] max-w-[230px]"
            >
              <option value="">Custom Investigation</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.category}: {p.target_name}
                </option>
              ))}
            </select>
          )}

          {/* Secondary View Switcher */}
          <div className="flex items-center gap-0.5 bg-[#141413] p-0.5 rounded-lg border border-[#343430]">
            <button
              type="button"
              onClick={() => setCenterMode('graphs')}
              className={`px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors ${
                centerMode === 'graphs' ? 'bg-[#D97757] text-[#141413]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              Before &amp; After
            </button>
            <button
              type="button"
              onClick={() => setCenterMode('impact')}
              className={`px-2.5 py-1 rounded-md text-[12px] font-medium flex items-center gap-1 transition-colors ${
                centerMode === 'impact' ? 'bg-[#D97757] text-[#141413]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              <GitFork className="w-3.5 h-3.5" />
              <span>Impact Map</span>
            </button>
            <button
              type="button"
              onClick={() => setCenterMode('compare')}
              className={`px-2.5 py-1 rounded-md text-[12px] font-medium flex items-center gap-1 transition-colors ${
                centerMode === 'compare' ? 'bg-[#D97757] text-[#141413]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>Compare ({scenarios.length})</span>
            </button>
          </div>

          {centerMode === 'graphs' && (
            <select
              aria-label="Graph layout mode"
              value={layoutMode}
              onChange={(e) => setLayoutMode(e.target.value as StressLayoutMode)}
              className="h-8 px-2.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#E6E4DC]"
            >
              <option value="side_by_side">Side-by-Side</option>
              <option value="overlay">Overlay Diff</option>
              <option value="modified_focus">Modified Focus</option>
              <option value="compact">Compact Path View</option>
            </select>
          )}

          <button
            type="button"
            onClick={() => setDiagnosticsOpen((v) => !v)}
            className={`h-8 px-2.5 rounded-lg border text-[12px] font-medium flex items-center gap-1.5 transition-colors ${
              diagnosticsOpen
                ? 'bg-[#D97757]/15 border-[#D97757] text-[#F0EEE6]'
                : 'bg-[#141413] border-[#343430] hover:border-[#494842] text-[#B0AEA6] hover:text-[#F0EEE6]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Diagnostics</span>
          </button>

          <button
            type="button"
            onClick={handleSaveExperimentHistory}
            disabled={!experiment}
            className="h-8 px-2.5 rounded-lg bg-[#141413] border border-[#343430] hover:border-[#D97757]/60 text-[12px] text-[#E6E4DC] flex items-center gap-1.5 disabled:opacity-40"
          >
            <Bookmark className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Save Experiment</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setExportOpen((v) => !v)}
              className="h-8 px-2.5 rounded-lg bg-[#141413] border border-[#343430] hover:border-[#D97757]/60 text-[12px] text-[#E6E4DC] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Export</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {exportOpen && (
              <div className="absolute right-0 mt-1.5 w-52 rounded-lg border border-[#343430] bg-[#1B1B19] shadow-2xl py-1 z-40 text-[12px]">
                <button
                  onClick={handleExportMarkdown}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#242422] text-[#F0EEE6]"
                >
                  Export Report (.md)
                </button>
                <button
                  onClick={handleExportJson}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#242422] text-[#F0EEE6]"
                >
                  Export Data (.json)
                </button>
                {centerMode === 'graphs' && layoutMode !== 'compact' && (
                  <button
                    onClick={() => {
                      setExportOpen(false);
                      pngExportRef.current?.();
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#242422] text-[#F0EEE6]"
                  >
                    Export Graph Snapshot (.png)
                  </button>
                )}
                <div className="my-1 border-t border-[#2E2E2A]" />
                <button
                  type="button"
                  disabled={!experiment}
                  onClick={() => {
                    setExportOpen(false);
                    if (!experiment) return;
                    openAddToCanvasModal({
                      nodeType: 'EXPERIMENT',
                      title: activeBase.title,
                      subtitle: `${experiment.conclusion_comparison.outcome_category} · ${experiment.conclusion_comparison.remaining_paths_count}/${experiment.conclusion_comparison.original_paths_count} paths`,
                      referenceId: experiment.investigation_id,
                      entityIds: [activeBase.plan.start_entity, activeBase.targetEntityId].filter(Boolean),
                      documentIds: experiment.sources.map((s) => s.document_id),
                    });
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#242422] text-[#F0EEE6] flex items-center gap-2 disabled:opacity-40"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
                  <span>Add to Canvas</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    setActiveTab('reports');
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#242422] text-[#F0EEE6]"
                >
                  Open in Reports
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Clean 2-Pane Workspace (+ Collapsible Diagnostics Drawer) */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT PANE: Clean Source Controls, Scenarios & History */}
        <aside className="w-[300px] shrink-0 border-r border-[#343430] bg-[#181816] flex flex-col overflow-hidden">
          <div className="px-3 py-2 border-b border-[#343430] bg-[#1B1B19] flex items-center gap-1">
            {(['sources', 'scenarios', 'history'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setLeftTab(tab)}
                className={`flex-1 py-1 px-2 rounded-md text-[11.5px] font-medium capitalize transition-colors ${
                  leftTab === tab
                    ? 'bg-[#242422] text-[#F0EEE6]'
                    : 'text-[#8C8A82] hover:text-[#F0EEE6]'
                }`}
              >
                {tab === 'scenarios'
                  ? `Scenarios (${scenarios.length})`
                  : tab === 'history'
                  ? `History (${experiments.length})`
                  : `Sources (${experiment?.sources.length || 0})`}
              </button>
            ))}
          </div>

          {leftTab === 'sources' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
              {/* Plain-English Controls */}
              <div className="space-y-2.5">
                <p className="text-[11.5px] text-[#A6A59F] leading-relaxed">
                  Remove any source below to test whether the conclusion holds or breaks. Your original repository stays untouched.
                </p>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={handleRestoreAll}
                    disabled={!hasActiveExclusions}
                    className={`px-2.5 py-1.5 rounded-md text-[11.5px] font-medium flex items-center gap-1.5 transition-colors ${
                      hasActiveExclusions
                        ? 'bg-[#D97757] hover:bg-[#e18566] text-[#141413]'
                        : 'bg-[#242422] text-[#7E7C75] opacity-45 cursor-not-allowed'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore All</span>
                  </button>
                  <button
                    onClick={() => recomputeWith({ exclOpp: !excludeOpposing })}
                    className={`px-2.5 py-1.5 rounded-md text-[11.5px] border transition-colors ${
                      excludeOpposing
                        ? 'bg-[#D97757]/15 border-[#D97757] text-[#F0EEE6]'
                        : 'bg-[#141413] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
                    }`}
                  >
                    {excludeOpposing ? 'Opposing Excluded' : 'Exclude Opposing'}
                  </button>
                </div>

                {selectedDocsForBulk.length > 0 && (
                  <div className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] flex flex-wrap gap-1.5 text-[11px]">
                    <button
                      onClick={() =>
                        recomputeWith({
                          exclDocs: Array.from(new Set([...excludedDocs, ...selectedDocsForBulk])),
                          onlyDocs: null,
                        })
                      }
                      className="px-2 py-1 rounded bg-[#F43F5E]/20 text-[#FDA4AF]"
                    >
                      Exclude Selected ({selectedDocsForBulk.length})
                    </button>
                    <button
                      onClick={() =>
                        recomputeWith({
                          exclDocs: excludedDocs.filter((d) => !selectedDocsForBulk.includes(d)),
                        })
                      }
                      className="px-2 py-1 rounded bg-[#34D399]/20 text-[#A7F3D0]"
                    >
                      Restore Selected
                    </button>
                    <button
                      onClick={() =>
                        recomputeWith({
                          exclDocs: [],
                          onlyDocs: [...selectedDocsForBulk],
                        })
                      }
                      className="px-2 py-1 rounded bg-[#60A5FA]/20 text-[#BFDBFE]"
                    >
                      Use Only Selected
                    </button>
                  </div>
                )}
              </div>

              {/* Simplified Source Cards: Title + Support Status + Exclusion Toggle */}
              <div className="space-y-2">
                {(experiment?.sources || []).map((src) => {
                  const checkedBulk = selectedDocsForBulk.includes(src.document_id);
                  const detailsExpanded = Boolean(expandedSourceQuotes[src.document_id]);
                  const uniqueQuotes = Array.from(
                    new Map(
                      [...src.supporting_quotes, ...src.opposing_quotes].map((q) => [q.evidence_id, q])
                    ).values()
                  );
                  const supportLabel =
                    src.supporting_evidence_count > 0 && src.opposing_evidence_count > 0
                      ? `Supports (${src.supporting_evidence_count}) · Disputes (${src.opposing_evidence_count})`
                      : src.opposing_evidence_count > 0
                      ? `Opposes (${src.opposing_evidence_count} quote${src.opposing_evidence_count === 1 ? '' : 's'})`
                      : `Supports ${src.eligible_supporting_claims} claim${src.eligible_supporting_claims === 1 ? '' : 's'}`;

                  return (
                    <div
                      key={src.document_id}
                      onMouseEnter={() => setInspectedDocId(src.document_id)}
                      onMouseLeave={() => setInspectedDocId(null)}
                      className={`p-3 rounded-lg border transition-colors space-y-2.5 ${
                        src.is_excluded
                          ? 'border-[#F43F5E]/45 bg-[#F43F5E]/8'
                          : 'border-[#343430] bg-[#141413] hover:border-[#494842]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          aria-label={`Select ${src.title} for batch action`}
                          checked={checkedBulk}
                          onChange={() =>
                            setSelectedDocsForBulk((prev) =>
                              checkedBulk
                                ? prev.filter((id) => id !== src.document_id)
                                : [...prev, src.document_id]
                            )
                          }
                          className="mt-1 accent-[#D97757] shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div
                            className={`text-[12.5px] font-medium leading-snug ${
                              src.is_excluded ? 'line-through text-[#8C8A82]' : 'text-[#F0EEE6]'
                            }`}
                          >
                            {src.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span
                              className={
                                src.opposing_evidence_count > 0 && src.supporting_evidence_count === 0
                                  ? 'text-[#FDA4AF]'
                                  : 'text-[#8C8A82]'
                              }
                            >
                              {supportLabel}
                            </span>
                            {src.is_critical && (
                              <span className="px-1.5 py-0.5 rounded bg-[#D97757]/18 text-[#D97757] font-medium text-[10px]">
                                Critical source
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleToggleSingleDoc(src.document_id)}
                          className={`flex-1 py-1.5 px-2.5 rounded-md text-[11.5px] font-medium transition-colors ${
                            src.is_excluded
                              ? 'bg-[#34D399]/18 hover:bg-[#34D399]/28 text-[#A7F3D0]'
                              : 'bg-[#242422] hover:bg-[#F43F5E]/20 hover:text-[#FDA4AF] text-[#E6E4DC]'
                          }`}
                        >
                          {src.is_excluded ? 'Restore Source' : 'Exclude Source'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSourceQuotes((prev) => ({
                              ...prev,
                              [src.document_id]: !prev[src.document_id],
                            }))
                          }
                          className="px-2 py-1.5 rounded-md bg-[#1B1B19] border border-[#343430] hover:border-[#494842] text-[11px] text-[#A6A59F] hover:text-[#F0EEE6]"
                        >
                          {detailsExpanded ? 'Hide' : uniqueQuotes.length > 0 ? `Quotes (${uniqueQuotes.length})` : 'Details'}
                        </button>
                      </div>

                      {detailsExpanded && (
                        <div className="pt-2 border-t border-[#262623] space-y-2">
                          <div className="flex items-center justify-between text-[10.5px] text-[#8C8A82]">
                            <span className="font-mono">{src.document_id}</span>
                            <button
                              type="button"
                              onClick={() => onSelectDocument(src.document_id)}
                              className="text-[#D97757] hover:underline flex items-center gap-1"
                            >
                              <span>Open in Vault</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </div>
                          {uniqueQuotes.map((q) => {
                            const evExcl = excludedEvidenceIds.includes(q.evidence_id);
                            return (
                              <div
                                key={q.evidence_id}
                                className={`p-2 rounded border text-[11px] space-y-1.5 ${
                                  evExcl
                                    ? 'border-[#F43F5E]/40 bg-[#F43F5E]/10'
                                    : 'border-[#2E2E2A] bg-[#191917]'
                                }`}
                              >
                                <p className={`leading-relaxed ${evExcl ? 'line-through text-[#8C8A82]' : 'text-[#D6D4CC]'}`}>
                                  &ldquo;{q.quote}&rdquo;
                                </p>
                                <button
                                  onClick={() => handleToggleEvidence(q.evidence_id)}
                                  className={`px-2 py-0.5 rounded text-[10.5px] font-medium ${
                                    evExcl
                                      ? 'bg-[#34D399]/20 text-[#A7F3D0]'
                                      : 'bg-[#242422] hover:bg-[#F43F5E]/20 text-[#FDA4AF]'
                                  }`}
                                >
                                  {evExcl ? 'Restore Quote' : 'Exclude Quote'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Collapsible Advanced Scope & Dependency Groups */}
              <div className="pt-2 border-t border-[#2E2E2A]">
                <button
                  type="button"
                  onClick={() => setAdvancedScopeOpen((v) => !v)}
                  className="w-full py-1.5 flex items-center justify-between text-[11px] font-medium text-[#A6A59F] hover:text-[#F0EEE6]"
                >
                  <span>Time range &amp; source groups</span>
                  <ChevronRight
                    className={`w-3.5 h-3.5 transition-transform ${advancedScopeOpen ? 'rotate-90' : ''}`}
                  />
                </button>

                {advancedScopeOpen && (
                  <div className="mt-2 space-y-3">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = temporalOverrideInput.trim();
                        recomputeWith({ temporalOverride: trimmed || null });
                      }}
                      className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#8C8A82]">
                        <span>Temporal Override</span>
                        {temporalOverrideApplied && (
                          <span className="font-mono text-[#60A5FA]">{temporalOverrideApplied}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label="Temporal constraint override"
                          value={temporalOverrideInput}
                          onChange={(e) => setTemporalOverrideInput(e.target.value)}
                          placeholder={activeBase.plan.temporal_constraint || 'e.g. 2024 or 2020-2023'}
                          className="flex-1 min-w-0 px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[11.5px] text-[#F0EEE6]"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-1 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#F0EEE6]"
                        >
                          Apply
                        </button>
                      </div>
                    </form>

                    {experiment && experiment.source_dependency_summary.dependency_groups.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[10.5px] font-medium text-[#8C8A82]">
                          Estimated Source Groups ({experiment.source_dependency_summary.dependency_groups.length})
                        </div>
                        <p className="text-[11px] text-[#7E7C75] leading-snug">
                          {experiment.source_dependency_summary.heuristic_disclaimer}
                        </p>
                        {experiment.source_dependency_summary.dependency_groups.map((grp) => {
                          const grpExcluded = excludedGroups.includes(grp.group_id);
                          return (
                            <div
                              key={grp.group_id}
                              className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-[#F0EEE6]">{grp.document_ids.length} related source(s)</span>
                                <span className="text-[10.5px] text-[#8C8A82]">{grp.dependency_type}</span>
                              </div>
                              <button
                                onClick={() => handleToggleGroupExclusion(grp.group_id)}
                                className={`w-full py-1 rounded text-[11px] font-medium ${
                                  grpExcluded
                                    ? 'bg-[#34D399]/15 text-[#A7F3D0]'
                                    : 'bg-[#242422] hover:bg-[#F43F5E]/20 hover:text-[#FDA4AF] text-[#E6E4DC]'
                                }`}
                              >
                                {grpExcluded ? 'Restore Source Group' : 'Exclude Entire Group'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {leftTab === 'scenarios' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSaveScenario();
                }}
                className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2"
              >
                <div className="text-[11.5px] font-medium text-[#F0EEE6] flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-[#D97757]" />
                  <span>Capture Current Scenario</span>
                </div>
                <input
                  type="text"
                  value={scenarioTitleInput}
                  onChange={(e) => setScenarioTitleInput(e.target.value)}
                  placeholder="Scenario name (e.g., Without DOC_001)"
                  className="w-full px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[12px] text-[#F0EEE6] placeholder-[#6E6C65]"
                />
                <button
                  type="submit"
                  disabled={!experiment}
                  className="w-full py-1.5 rounded bg-[#D97757] hover:bg-[#e18566] text-[#141413] text-[11.5px] font-semibold"
                >
                  Save What-If Scenario
                </button>
              </form>

              {scenarios.length === 0 ? (
                <p className="text-[12px] text-[#7E7C75] leading-relaxed">
                  Exclude or focus sources, then save named snapshots here to compare outcomes side by side.
                </p>
              ) : (
                scenarios.map((sc) => (
                  <div
                    key={sc.scenarioId}
                    className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2"
                  >
                    {editingScenarioId === sc.scenarioId ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={editingScenarioName}
                          onChange={(e) => setEditingScenarioName(e.target.value)}
                          className="flex-1 px-2 py-1 rounded bg-[#1B1B19] border border-[#D97757] text-[11.5px]"
                        />
                        <button
                          onClick={() => {
                            if (editingScenarioName.trim()) {
                              setScenarios((prev) =>
                                prev.map((x) =>
                                  x.scenarioId === sc.scenarioId
                                    ? { ...x, title: editingScenarioName.trim() }
                                    : x
                                )
                              );
                            }
                            setEditingScenarioId(null);
                          }}
                          className="px-2 py-1 rounded bg-[#D97757] text-[#141413] text-[10.5px] font-semibold"
                        >
                          OK
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[12px] font-medium text-[#F0EEE6]">{sc.title}</div>
                          <div className="text-[11px] text-[#D97757] mt-0.5">
                            {sc.result.conclusion_comparison.outcome_category}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditingScenarioId(sc.scenarioId);
                              setEditingScenarioName(sc.title);
                            }}
                            className="p-1 text-[#8C8A82] hover:text-[#F0EEE6]"
                            title="Rename scenario"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() =>
                              setScenarios((prev) => [
                                ...prev,
                                {
                                  ...sc,
                                  scenarioId: `sc_dup_${Date.now()}`,
                                  title: `${sc.title} (Copy)`,
                                },
                              ])
                            }
                            className="p-1 text-[#8C8A82] hover:text-[#F0EEE6]"
                            title="Duplicate scenario"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() =>
                              setScenarios((prev) =>
                                prev.filter((x) => x.scenarioId !== sc.scenarioId)
                              )
                            }
                            className="p-1 text-[#8C8A82] hover:text-[#F43F5E]"
                            title="Delete scenario"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-3 pt-1 text-[11px]">
                      <button
                        onClick={() => handleLoadScenario(sc)}
                        className="text-[#D97757] hover:underline"
                      >
                        Load &amp; Recompute
                      </button>
                      <button
                        onClick={() => setCenterMode('compare')}
                        className="text-[#A6A59F] hover:text-[#F0EEE6]"
                      >
                        Compare Table
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {leftTab === 'history' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-[#A6A59F]">
                  Experiment Notes
                </label>
                <textarea
                  value={analystNotes}
                  onChange={(e) => setAnalystNotes(e.target.value)}
                  rows={2}
                  placeholder="Optional note on fragile or surviving paths..."
                  className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6]"
                />
              </div>

              {experiments.length === 0 ? (
                <p className="text-[12px] text-[#7E7C75] leading-relaxed">
                  No saved experiments in this workspace yet. Use &ldquo;Save Experiment&rdquo; in the top bar to store snapshots.
                </p>
              ) : (
                experiments.map((entry) => {
                  const stale = isExperimentStale(entry);
                  return (
                    <div
                      key={entry.experimentId}
                      className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium text-[#F0EEE6]">
                            {entry.title}
                          </div>
                          <div className="text-[11px] text-[#8C8A82]">
                            {entry.scenarios.length} scenario(s)
                          </div>
                        </div>
                        {stale && (
                          <span className="px-1.5 py-0.5 rounded bg-[#E3B065]/15 text-[#E3B065] text-[10px] shrink-0">
                            Updated graph
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <button
                          onClick={() => handleReopenHistory(entry)}
                          className="text-[11.5px] text-[#D97757] hover:underline flex items-center gap-1"
                        >
                          <History className="w-3 h-3" />
                          <span>Reopen</span>
                        </button>
                        <button
                          onClick={() => deleteExperiment(entry.experimentId)}
                          className="p-1 text-[#8C8A82] hover:text-[#F43F5E]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </aside>

        {/* CENTER PRIMARY WORKSPACE: Conclusion Hero + Before/After Graphs (or Impact / Compare) */}
        <main
          className={`flex-1 flex flex-col min-w-0 bg-[#141413] ${
            centerMode === 'graphs' && layoutMode !== 'compact' ? 'overflow-hidden' : 'overflow-y-auto'
          }`}
        >
          {/* PRIMARY VISUAL FOCUS: Original vs. Modified Conclusion Comparison */}
          {cmp && (
            <section className="px-5 py-3.5 border-b border-[#343430] bg-[#181816] shrink-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className={`px-2.5 py-1 rounded-md border text-[12px] font-semibold ${outcomeTone}`}>
                    {cmp.outcome_category}
                  </span>
                  <span className="text-[12px] text-[#A6A59F]">
                    <strong className="text-[#F0EEE6]">{cmp.remaining_paths_count}</strong> of {cmp.original_paths_count} paths survive ·{' '}
                    <strong className="text-[#F0EEE6]">{cmp.remaining_eligible_evidence_count}</strong> of {cmp.original_eligible_evidence_count} quotes active
                  </span>
                </div>

                <div className="flex items-center gap-2.5 text-[11.5px]">
                  {loading && (
                    <span className="text-[#D97757] flex items-center gap-1">
                      <Activity className="w-3.5 h-3.5 animate-spin" />
                      Recomputing...
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRightTab('criticality');
                      setDiagnosticsOpen(true);
                    }}
                    className="text-[#B0AEA6] hover:text-[#D97757] transition-colors"
                  >
                    Criticality &amp; Robustness →
                  </button>
                </div>
              </div>

              {/* Clean Side-by-Side Original vs Modified Conclusion Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1">
                  <div className="text-[10.5px] uppercase tracking-wider font-medium text-[#8C8A82]">
                    Original Conclusion (Full Evidence)
                  </div>
                  <div className="text-[14px] font-medium text-[#F0EEE6] leading-snug">
                    {cmp.original_answers.join(', ') || 'None'}
                  </div>
                </div>

                <div
                  className={`p-3 rounded-lg border space-y-1 ${
                    hasActiveExclusions
                      ? cmp.outcome_category === 'Conclusion no longer supported'
                        ? 'border-[#F43F5E]/45 bg-[#F43F5E]/8'
                        : cmp.outcome_category === 'Conclusion changed'
                        ? 'border-[#E3B065]/45 bg-[#E3B065]/8'
                        : 'border-[#34D399]/35 bg-[#34D399]/5'
                      : 'border-[#343430] bg-[#141413]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10.5px] uppercase tracking-wider font-medium text-[#8C8A82]">
                    <span>
                      {hasActiveExclusions
                        ? `Modified Conclusion (${cmp.excluded_document_ids.length} excluded)`
                        : 'Modified Conclusion'}
                    </span>
                    {hasActiveExclusions && (
                      <span className="normal-case text-[#E58A78]">
                        {Math.max(0, cmp.original_eligible_evidence_count - cmp.remaining_eligible_evidence_count)} quote(s) removed
                      </span>
                    )}
                  </div>
                  <div className="text-[14px] font-semibold text-[#F0EEE6] leading-snug">
                    {cmp.modified_answers.join(', ') || 'No supported answer remains under tested sources'}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Warnings & Stale Revision Guardrail Banner */}
          {(experiment?.warnings?.length ||
            (activeBase.graphRevision && health?.graph_revision && activeBase.graphRevision !== health.graph_revision)) && (
            <div className="px-5 py-2 border-b border-[#E3B065]/30 bg-[#E3B065]/10 text-[12px] text-[#FDE68A] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-[#E3B065] shrink-0" />
                {experiment?.warnings?.map((w, idx) => (
                  <span key={idx}>{w}</span>
                ))}
                {activeBase.graphRevision && health?.graph_revision && activeBase.graphRevision !== health.graph_revision && (
                  <span>
                    Knowledge graph changed since this base scenario was captured.
                  </span>
                )}
              </div>
              {activeBase.graphRevision && health?.graph_revision && activeBase.graphRevision !== health.graph_revision && (
                <button
                  onClick={() => {
                    const updatedBase = { ...activeBase, graphRevision: health.graph_revision };
                    setActiveBase(updatedBase);
                    void runEvaluation({
                      base: updatedBase,
                      exclDocs: excludedDocs,
                      exclEvs: excludedEvidenceIds,
                      exclGroups: excludedGroups,
                      onlyDocs: includedOnlyDocs,
                      exclOpp: excludeOpposing,
                      temporalOverride: temporalOverrideApplied,
                    });
                  }}
                  className="px-2.5 py-1 rounded bg-[#E3B065]/20 hover:bg-[#E3B065]/30 text-[11px] font-medium"
                >
                  Re-run on Current Graph
                </button>
              )}
            </div>
          )}

          {errorMsg ? (
            <div className="p-6 flex items-center justify-center flex-1">
              <div className="max-w-md p-4 rounded-xl border border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[12.5px] text-[#FDA4AF] space-y-2">
                <div className="font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Counterfactual Recomputation Unavailable</span>
                </div>
                <p>{errorMsg}</p>
              </div>
            </div>
          ) : !experiment ? (
            <div className="flex-1 flex items-center justify-center text-[12.5px] text-[#8C8A82]">
              <Activity className="w-4 h-4 animate-spin mr-2 text-[#D97757]" />
              Running counterfactual experiment...
            </div>
          ) : centerMode === 'impact' ? (
            <StressImpactView
              experiment={experiment}
              selectedDocumentId={inspectedDocId}
              onSelectDocumentId={setInspectedDocId}
              showTechnicalIds={showTechnicalIds}
            />
          ) : centerMode === 'compare' ? (
            <StressScenarioComparison
              scenarios={scenarios}
              currentRevision={health?.graph_revision || ''}
              onSelectScenario={handleLoadScenario}
            />
          ) : (
            <StressReasoningGraphs
              experiment={experiment}
              layoutMode={layoutMode}
              reducedMotion={reducedMotion}
              highlightedClaimIds={highlightedClaimIds}
              onSelectNodeId={(eid) => {
                const ent = entityMap.get(eid);
                if (ent) onSelectEntity(ent);
              }}
              onSelectEdge={(edge) => {
                setInspectedEdge(edge);
                setRightTab('inspector');
                setDiagnosticsOpen(true);
              }}
              onReadyExportPng={(fn) => {
                pngExportRef.current = fn;
              }}
            />
          )}
        </main>

        {/* SECONDARY COLLAPSIBLE DRAWER: Diagnostics, Criticality & Robustness */}
        {diagnosticsOpen && (
          <aside className="w-[320px] shrink-0 border-l border-[#343430] bg-[#181816] flex flex-col overflow-hidden">
            <div className="px-3 py-2 border-b border-[#343430] bg-[#1B1B19] flex items-center justify-between gap-1">
              <div className="flex items-center gap-1 flex-1">
                {(['inspector', 'criticality', 'robustness'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setRightTab(tab)}
                    className={`flex-1 py-1 px-2 rounded-md text-[11px] font-medium capitalize transition-colors ${
                      rightTab === tab
                        ? 'bg-[#242422] text-[#F0EEE6]'
                        : 'text-[#8C8A82] hover:text-[#F0EEE6]'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setDiagnosticsOpen(false)}
                aria-label="Close diagnostics panel"
                className="p-1 rounded text-[#7E7C75] hover:text-[#F0EEE6]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {rightTab === 'inspector' && (
                <>
                  {cmp && (
                    <div className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] text-[11.5px] text-[#A6A59F] leading-relaxed">
                      {cmp.epistemic_note}
                    </div>
                  )}

                  {inspectedEdge ? (
                    <div className="p-3 rounded-lg border border-[#D97757]/40 bg-[#141413] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] font-mono text-[#D97757]">
                          {inspectedEdge.predicate}
                        </span>
                        <span className="text-[10.5px] text-[#A6A59F]">
                          {inspectedEdge.diff_status}
                        </span>
                      </div>
                      <div className="text-[11.5px] text-[#D6D4CC]">
                        {inspectedEdge.document_ids.length > 0
                          ? `Supported by ${inspectedEdge.document_ids.length} source(s)`
                          : 'No active supporting sources'}
                        {showTechnicalIds && inspectedEdge.document_ids.length > 0 && (
                          <div className="font-mono text-[10px] text-[#7E7C75] mt-1">
                            {inspectedEdge.document_ids.join(', ')}
                          </div>
                        )}
                      </div>
                      {claimMap.get(inspectedEdge.id) && (
                        <button
                          onClick={() => {
                            const c = claimMap.get(inspectedEdge.id);
                            if (c) onSelectClaim(c);
                          }}
                          className="w-full py-1.5 rounded bg-[#242422] hover:bg-[#30302C] text-[11.5px] text-[#F0EEE6]"
                        >
                          Inspect Supporting Evidence
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="text-[12px] text-[#8C8A82]">
                      Click any relationship arrow on the graph to inspect its supporting sources and quotes.
                    </div>
                  )}

                  {experiment && (
                    <div className="space-y-3">
                      <div className="space-y-2">
                        <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                          Invalidated Paths ({experiment.invalidated_paths.length}) · Surviving ({experiment.surviving_paths.length})
                        </div>
                        {experiment.invalidated_paths.length === 0 ? (
                          <div className="p-2.5 rounded-lg border border-[#2C2C28] bg-[#141413] text-[11.5px] text-[#8C8A82]">
                            All baseline reasoning paths survive under current source scope.
                          </div>
                        ) : (
                          experiment.invalidated_paths.map((ip) => (
                            <div
                              key={ip.path_index}
                              className="p-2.5 rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/5 text-[11px] space-y-1"
                            >
                              <div className="font-medium text-[#FDA4AF]">Path #{ip.path_index + 1} Broken</div>
                              <div className="text-[#E6E4DC]">{ip.entity_names.join(' → ')}</div>
                              <div className="text-[#8C8A82]">{ip.reason}</div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                          Affected Relationships ({experiment.affected_claims.length})
                        </div>
                        {experiment.affected_claims.length === 0 ? (
                          <div className="p-2.5 rounded-lg border border-[#2C2C28] bg-[#141413] text-[11.5px] text-[#8C8A82]">
                            No relationships changed under current source scope.
                          </div>
                        ) : (
                          experiment.affected_claims.map((ac) => (
                            <div
                              key={ac.claim_id}
                              className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] space-y-1 text-[11.5px]"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[#D97757]">{ac.predicate}</span>
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded ${
                                    ac.diff_status === 'removed'
                                      ? 'bg-[#F43F5E]/15 text-[#FDA4AF]'
                                      : ac.diff_status === 'reduced_evidence'
                                      ? 'bg-[#E3B065]/15 text-[#FDE68A]'
                                      : 'bg-[#06B6D4]/15 text-[#A5F3FC]'
                                  }`}
                                >
                                  {ac.diff_status}
                                </span>
                              </div>
                              <div className="text-[#E6E4DC]">
                                {ac.subject_name} → {ac.object_name}
                              </div>
                              <div className="text-[10.5px] text-[#8C8A82]">
                                Remaining quotes: {ac.remaining_evidence_count} / {ac.original_evidence_count}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}

              {rightTab === 'criticality' && experiment && (
                <div className="space-y-3">
                  <div className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] text-[11.5px] text-[#A6A59F]">
                    <strong className="text-[#F0EEE6]">Tested Criticality:</strong> Highlights sources whose single removal collapses every supporting path to the target answer.
                  </div>

                  {experiment.critical_sources_detail.length === 0 ? (
                    <div className="p-3 rounded-lg border border-[#34D399]/30 bg-[#34D399]/10 text-[12px] text-[#A7F3D0] flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>No single source removal caused complete collapse in tested runs.</span>
                    </div>
                  ) : (
                    experiment.critical_sources_detail.map((cs) => (
                      <div
                        key={cs.document_id}
                        className="p-3 rounded-lg border border-[#F43F5E]/35 bg-[#141413] space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[12.5px] font-semibold text-[#F0EEE6] leading-snug">
                            {cs.title}
                          </span>
                          <span className="text-[10.5px] text-[#FDA4AF] shrink-0">
                            {cs.surviving_alternatives_count} alt paths
                          </span>
                        </div>
                        <p className="text-[11.5px] text-[#B0AEA6] leading-relaxed">{cs.explanation}</p>
                        {cs.associated_evidence[0] && (
                          <p className="text-[11px] text-[#D6D4CC] italic border-l-2 border-[#F43F5E]/50 pl-2">
                            &ldquo;{cs.associated_evidence[0].quote}&rdquo;
                          </p>
                        )}
                        <button
                          onClick={() => recomputeWith({ exclDocs: [cs.document_id], onlyDocs: null })}
                          className="w-full py-1.5 rounded bg-[#F43F5E]/15 hover:bg-[#F43F5E]/25 text-[11.5px] text-[#FDA4AF]"
                        >
                          Test Removing This Source
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {rightTab === 'robustness' && experiment && (
                <div className="space-y-3">
                  <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2">
                    <div className="text-[10.5px] uppercase tracking-wider text-[#8C8A82]">
                      Structural Resilience Summary
                    </div>
                    <div className="text-[14px] font-semibold text-[#F0EEE6] flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#D97757]" />
                      <span>{experiment.robustness_assessment.readability_label}</span>
                    </div>
                    <div className="text-[12px] font-mono text-[#D97757]">
                      {experiment.robustness_assessment.evidence_survival_numerator} /{' '}
                      {experiment.robustness_assessment.evidence_survival_denominator} conclusion-preserving runs
                    </div>
                    <p className="text-[11.5px] text-[#8C8A82] leading-snug">
                      {experiment.robustness_assessment.evidence_survival_definition}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                    <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430]">
                      <div className="text-[#8C8A82]">Eligible Paths</div>
                      <div className="text-[15px] font-semibold text-[#F0EEE6] mt-0.5">
                        {experiment.robustness_assessment.eligible_supporting_paths}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430]">
                      <div className="text-[#8C8A82]">Surviving Alt Paths</div>
                      <div className="text-[15px] font-semibold text-[#F0EEE6] mt-0.5">
                        {experiment.robustness_assessment.surviving_alternative_paths}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430]">
                      <div className="text-[#8C8A82]">Single-Doc Tests</div>
                      <div className="text-[15px] font-semibold text-[#F0EEE6] mt-0.5">
                        {experiment.robustness_assessment.tested_single_source_removals} ({experiment.robustness_assessment.invalidating_single_removals} broke)
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430]">
                      <div className="text-[#8C8A82]">Group Removals</div>
                      <div className="text-[15px] font-semibold text-[#F0EEE6] mt-0.5">
                        {experiment.robustness_assessment.tested_group_removals}
                      </div>
                    </div>
                  </div>

                  {experiment.robustness_assessment.opposing_removal_outcome && (
                    <div className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] text-[11.5px] text-[#D6D4CC]">
                      <span className="text-[#8C8A82]">Opposing removal check: </span>
                      <strong className="text-[#F0EEE6]">
                        {experiment.robustness_assessment.opposing_removal_outcome}
                      </strong>
                    </div>
                  )}

                  {experiment.robustness_assessment.experiment_outcomes &&
                    Object.keys(experiment.robustness_assessment.experiment_outcomes).length > 0 && (
                      <div className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5 text-[11.5px]">
                        <div className="text-[10.5px] uppercase tracking-wider text-[#8C8A82]">
                          Tested Outcome Distribution
                        </div>
                        {Object.entries(experiment.robustness_assessment.experiment_outcomes).map(([k, count]) => (
                          <div key={k} className="flex items-center justify-between text-[#D6D4CC]">
                            <span>{k}</span>
                            <span className="font-mono text-[#F0EEE6]">{count}</span>
                          </div>
                        ))}
                      </div>
                    )}

                  <div className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] text-[11.5px] text-[#8C8A82]">
                    Analysis completeness:{' '}
                    <strong className="text-[#F0EEE6]">
                      {experiment.robustness_assessment.analysis_completeness}
                    </strong>
                  </div>
                </div>
              )}

              {/* Technical Identifiers Opt-In Toggle */}
              <div className="pt-3 border-t border-[#2E2E2A] space-y-2 text-[11px] text-[#8C8A82]">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Show technical identifiers &amp; timing</span>
                  <input
                    type="checkbox"
                    checked={showTechnicalIds}
                    onChange={(e) => setShowTechnicalIds(e.target.checked)}
                    className="accent-[#D97757]"
                  />
                </label>
                {showTechnicalIds && experiment && (
                  <div className="p-2 rounded bg-[#141413] border border-[#343430] font-mono text-[10.5px] space-y-1 text-[#A6A59F]">
                    <div>Eval latency: {experiment.execution_duration_ms} ms</div>
                    <div className="break-all">Rev: {experiment.graph_revision}</div>
                    <div className="break-all">Base ID: {activeBase.id}</div>
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
