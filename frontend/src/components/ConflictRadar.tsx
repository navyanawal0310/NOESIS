import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Compass,
  ExternalLink,
  FileText,
  FlaskConical,
  LayoutGrid,
  Network,
  Plus,
  Scale,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  Claim,
  ConflictBriefingItem,
  ConflictCounterfactualResponse,
  ConflictWorkflowStatus,
  Entity,
  SavedFinding,
} from '../types';
import { api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';
import { useConflictAnnotations } from '../hooks/useConflictAnnotations';
import { useStressExperiments } from '../hooks/useStressExperiments';
import { ConflictRelationshipGraph } from './conflicts/ConflictRelationshipGraph';

interface ConflictRadarProps {
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  onSelectEntity?: (entity: Entity) => void;
  onNavigateToAtlas?: () => void;
}

const CATEGORY_LABELS: Record<string, { label: string; tone: string }> = {
  EXPLICIT_NEGATION: {
    label: 'Explicit Negation',
    tone: 'bg-[#F43F5E]/15 border-[#F43F5E]/35 text-[#FDA4AF]',
  },
  FUNCTIONAL_VALUE_CONFLICT: {
    label: 'Exclusive Value Conflict',
    tone: 'bg-[#D97757]/15 border-[#D97757]/35 text-[#FDBA74]',
  },
  TEMPORAL_CONFLICT: {
    label: 'Temporal Conflict',
    tone: 'bg-[#E3B065]/15 border-[#E3B065]/35 text-[#FDE68A]',
  },
  ATTRIBUTION_CONFLICT: {
    label: 'Uncertain / Attributed Allegation',
    tone: 'bg-[#60A5FA]/15 border-[#60A5FA]/35 text-[#BFDBFE]',
  },
  POTENTIAL_CONFLICT: {
    label: 'Potential Conflict (Unknown Dates)',
    tone: 'bg-[#A78BFA]/15 border-[#A78BFA]/35 text-[#DDD6FE]',
  },
  COMPATIBLE_CLAIMS: {
    label: 'Disjoint / Non-Active',
    tone: 'bg-[#34D399]/15 border-[#34D399]/35 text-[#A7F3D0]',
  },
};

const WORKFLOW_STATUSES: ConflictWorkflowStatus[] = [
  'Unreviewed',
  'Under investigation',
  'Additional evidence required',
  'Reviewed',
];

const DATE_CATEGORY_LABEL: Record<string, string> = {
  event_date: 'Event Date',
  validity_period: 'Validity Period',
  document_published: 'Document Published',
  source_ingested: 'Source Ingested',
  unknown: 'Unknown Date',
};

function highlightTokens(quote: string, uniqueTokens: string[]): React.ReactNode {
  if (!uniqueTokens.length) return quote;
  const set = new Set(uniqueTokens.map((t) => t.toLowerCase()));
  const parts = quote.split(/(\b[A-Za-z][A-Za-z0-9_-]{2,}\b)/g);
  return parts.map((part, idx) =>
    set.has(part.toLowerCase()) ? (
      <mark key={idx} className="bg-[#D97757]/25 text-[#F0EEE6] px-0.5 rounded">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const ConflictRadar: React.FC<ConflictRadarProps> = ({
  onSelectClaim,
  onSelectDocument,
  onSelectEntity,
  onNavigateToAtlas,
}) => {
  const {
    activeWorkspaceId,
    health,
    entities,
    claims,
    documents,
    history: investigationHistory,
    launchInvestigation,
    challengeInStressLab,
    exploreInAtlas,
    openTimelineForEntity,
    inspectClaimById,
    openAddToCanvasModal,
  } = useNoesis();

  const [briefings, setBriefings] = useState<ConflictBriefingItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedConflictId, setSelectedConflictId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const [predicateFilter, setPredicateFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [temporalFilter, setTemporalFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [eligibilityFilter, setEligibilityFilter] = useState<'ALL' | 'eligible_only'>('ALL');

  // Center Workspace Sub-Tab
  const [detailTab, setDetailTab] = useState<'comparison' | 'graph' | 'timeline' | 'counterfactual'>('comparison');

  // In-place counterfactual test controls
  const [cfExcludedDocs, setCfExcludedDocs] = useState<string[]>([]);
  const [cfExcludedEvidence, setCfExcludedEvidence] = useState<string[]>([]);
  const [cfExcludedGroups, setCfExcludedGroups] = useState<string[]>([]);
  const [cfTemporalScope, setCfTemporalScope] = useState<string>('');
  const [cfResult, setCfResult] = useState<ConflictCounterfactualResponse | null>(null);
  const [cfLoading, setCfLoading] = useState<boolean>(false);

  // Resolution workspace attachment inputs
  const [attachDocPick, setAttachDocPick] = useState<string>('');
  const [attachFindingPick, setAttachFindingPick] = useState<string>('');
  const [attachExpPick, setAttachExpPick] = useState<string>('');
  const [attachInvPick, setAttachInvPick] = useState<string>('');

  const { getAnnotation, updateAnnotation } = useConflictAnnotations(activeWorkspaceId || 'default');
  const { experiments: stressExperiments } = useStressExperiments(
    activeWorkspaceId || 'default',
    health?.graph_revision || ''
  );

  const savedFindings = useMemo<SavedFinding[]>(() => {
    try {
      const raw = window.localStorage.getItem('noesis_saved_findings_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((f) => !f.workspaceId || f.workspaceId === (activeWorkspaceId || 'default'));
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return [];
  }, [activeWorkspaceId, selectedConflictId]);

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    api
      .getConflictIntelligence()
      .then((res) => {
        setBriefings(res.conflicts || []);
        if (res.conflicts && res.conflicts.length > 0) {
          setSelectedConflictId((prev) =>
            prev && res.conflicts.some((c) => c.conflict_id === prev)
              ? prev
              : res.conflicts[0].conflict_id
          );
        } else {
          setSelectedConflictId(null);
        }
      })
      .catch((err: any) => {
        setErrorMsg(err?.message || 'Unable to load conflict briefings from backend.');
      })
      .finally(() => setLoading(false));
  }, [activeWorkspaceId, health?.graph_revision]);

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const claimMap = useMemo(() => new Map(claims.map((c) => [c.id, c])), [claims]);

  const conflictEntities = useMemo(() => {
    const map = new Map<string, string>();
    briefings.forEach((b) => {
      map.set(b.subject_id, b.subject_name);
      map.set(b.claim_1.object_id, b.claim_1_target_name);
      map.set(b.claim_2.object_id, b.claim_2_target_name);
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [briefings]);

  const predicates = useMemo(
    () => Array.from(new Set(briefings.map((b) => b.predicate))).sort(),
    [briefings]
  );
  const categories = useMemo(
    () => Array.from(new Set(briefings.map((b) => b.conflict_classification))).sort(),
    [briefings]
  );
  const temporalModes = useMemo(
    () => Array.from(new Set(briefings.map((b) => b.temporal_compatibility))).sort(),
    [briefings]
  );
  const allSources = useMemo(
    () => Array.from(new Set(briefings.flatMap((b) => b.source_document_ids))).sort(),
    [briefings]
  );

  const filteredBriefings = useMemo(() => {
    return briefings.filter((b) => {
      if (
        entityFilter !== 'ALL' &&
        b.subject_id !== entityFilter &&
        b.claim_1.object_id !== entityFilter &&
        b.claim_2.object_id !== entityFilter
      ) {
        return false;
      }
      if (predicateFilter !== 'ALL' && b.predicate !== predicateFilter) return false;
      if (categoryFilter !== 'ALL' && b.conflict_classification !== categoryFilter) return false;
      if (temporalFilter !== 'ALL' && b.temporal_compatibility !== temporalFilter) return false;
      if (sourceFilter !== 'ALL' && !b.source_document_ids.includes(sourceFilter)) return false;
      const ann = getAnnotation(b.conflict_id);
      if (statusFilter !== 'ALL' && ann.status !== statusFilter) return false;
      if (eligibilityFilter === 'eligible_only') {
        const hasElig1 = b.claim_1_evidence.some((e) => e.eligible_for_positive_reasoning);
        const hasElig2 = b.claim_2_evidence.some((e) => e.eligible_for_positive_reasoning);
        if (!hasElig1 && !hasElig2) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          b.subject_name.toLowerCase().includes(q) ||
          b.claim_1_target_name.toLowerCase().includes(q) ||
          b.claim_2_target_name.toLowerCase().includes(q) ||
          b.predicate.toLowerCase().includes(q) ||
          b.summary.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [
    briefings,
    entityFilter,
    predicateFilter,
    categoryFilter,
    temporalFilter,
    sourceFilter,
    statusFilter,
    eligibilityFilter,
    searchQuery,
    getAnnotation,
  ]);

  const activeConflict = useMemo(
    () =>
      filteredBriefings.find((b) => b.conflict_id === selectedConflictId) ||
      filteredBriefings[0] ||
      null,
    [filteredBriefings, selectedConflictId]
  );

  useEffect(() => {
    setCfExcludedDocs([]);
    setCfExcludedEvidence([]);
    setCfExcludedGroups([]);
    setCfTemporalScope('');
    setCfResult(null);
  }, [activeConflict?.conflict_id]);

  const handleRunConflictCounterfactual = async (
    exclDocs: string[],
    exclGroups: string[],
    temporalOverride: string,
    exclEvs: string[] = cfExcludedEvidence
  ) => {
    if (!activeConflict) return;
    setCfLoading(true);
    try {
      const res = await api.runConflictCounterfactual({
        claim_1_id: activeConflict.claim_1.id,
        claim_2_id: activeConflict.claim_2.id,
        excluded_document_ids: exclDocs,
        excluded_evidence_ids: exclEvs,
        excluded_source_groups: exclGroups,
        temporal_constraint: temporalOverride.trim() || null,
      });
      setCfResult(res);
      updateAnnotation(
        activeConflict.conflict_id,
        {},
        `Tested counterfactual subset (${exclDocs.length} docs, ${exclEvs.length} quotes, ${exclGroups.length} groups excluded)`
      );
    } catch {
      setCfResult(null);
    } finally {
      setCfLoading(false);
    }
  };

  const activeAnnotation = activeConflict ? getAnnotation(activeConflict.conflict_id) : null;

  return (
    <div className="w-full h-full flex flex-col bg-[#141413] text-[#F0EEE6] overflow-hidden">
      {/* Header & Filter Strip */}
      <header className="px-4 py-2.5 border-b border-[#343430] bg-[#181816] flex flex-wrap items-center gap-2.5 shrink-0">
        <div className="flex items-center gap-2 mr-2">
          <div className="w-8 h-8 rounded-lg bg-[#F43F5E]/15 border border-[#F43F5E]/35 flex items-center justify-center">
            <ShieldAlert className="w-4 h-4 text-[#F43F5E]" />
          </div>
          <div>
            <h2 className="text-[13.5px] font-semibold text-[#F0EEE6]">Conflict Radar</h2>
            <p className="text-[10.5px] text-[#8C8A82]">
              Competing assertions, quotations &amp; counterfactual sensitivity
            </p>
          </div>
        </div>

        <div className="relative flex-1 min-w-[170px] max-w-[240px]">
          <Search className="w-3.5 h-3.5 text-[#7E7C75] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter entity, predicate..."
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6] placeholder-[#6E6C65]"
          />
        </div>

        <select
          aria-label="Filter by entity"
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6] max-w-[160px]"
        >
          <option value="ALL">All entities</option>
          {conflictEntities.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by predicate"
          value={predicateFilter}
          onChange={(e) => setPredicateFilter(e.target.value)}
          className="px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6]"
        >
          <option value="ALL">All predicates</option>
          {predicates.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by conflict category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6]"
        >
          <option value="ALL">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]?.label || c}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by temporal scope"
          value={temporalFilter}
          onChange={(e) => setTemporalFilter(e.target.value)}
          className="px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6]"
        >
          <option value="ALL">All temporal</option>
          {temporalModes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by source document"
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6]"
        >
          <option value="ALL">All sources</option>
          {allSources.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by resolution status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-2 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[11.5px] text-[#F0EEE6]"
        >
          <option value="ALL">All workflow statuses</option>
          {WORKFLOW_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <label className="flex items-center gap-1.5 text-[11px] text-[#A6A59F] cursor-pointer px-2">
          <input
            type="checkbox"
            checked={eligibilityFilter === 'eligible_only'}
            onChange={(e) =>
              setEligibilityFilter(e.target.checked ? 'eligible_only' : 'ALL')
            }
            className="accent-[#D97757]"
          />
          <span>Eligible evidence only</span>
        </label>
      </header>

      {/* Main 3-Pane Conflict Intelligence Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left: Conflict Briefing List */}
        <aside className="w-[300px] shrink-0 border-r border-[#343430] bg-[#181816] flex flex-col overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[#343430] bg-[#1B1B19] flex items-center justify-between text-[11px] text-[#8C8A82]">
            <span className="uppercase tracking-wider font-semibold">
              Detected Conflicts ({filteredBriefings.length})
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {loading ? (
              <div className="p-4 text-[12px] text-[#8C8A82] flex items-center gap-2">
                <Activity className="w-4 h-4 animate-spin text-[#D97757]" />
                <span>Evaluating conflict pairs...</span>
              </div>
            ) : errorMsg ? (
              <div className="p-3 rounded-lg border border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[12px] text-[#FDA4AF]">
                {errorMsg}
              </div>
            ) : filteredBriefings.length === 0 ? (
              <div className="p-4 text-[12px] text-[#8C8A82] leading-relaxed">
                No conflicts detected for the current corpus or filter combination.
              </div>
            ) : (
              filteredBriefings.map((item) => {
                const selected = activeConflict?.conflict_id === item.conflict_id;
                const catMeta = CATEGORY_LABELS[item.conflict_classification];
                const ann = getAnnotation(item.conflict_id);
                return (
                  <button
                    key={item.conflict_id}
                    onClick={() => setSelectedConflictId(item.conflict_id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors space-y-1.5 ${
                      selected
                        ? 'border-[#D97757] bg-[#D97757]/10'
                        : 'border-[#343430] bg-[#141413] hover:border-[#494842]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[9.5px] font-medium ${
                          catMeta?.tone || 'bg-[#242422] border-[#343430] text-[#E6E4DC]'
                        }`}
                      >
                        {catMeta?.label || item.conflict_classification}
                      </span>
                      <span className="text-[10px] font-mono text-[#8C8A82]">{ann.status}</span>
                    </div>
                    <div className="text-[12.5px] font-medium text-[#F0EEE6]">
                      {item.subject_name}{' '}
                      <span className="text-[#D97757] font-mono text-[11px]">{item.predicate}</span>
                    </div>
                    <p className="text-[11px] text-[#A6A59F] line-clamp-2">{item.summary}</p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center: Active Conflict Briefing & Subviews */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#141413]">
          {!activeConflict ? (
            <div className="flex-1 flex items-center justify-center p-6 text-center text-[13px] text-[#8C8A82]">
              Select a detected conflict from the left panel to inspect competing quotations, temporal scopes, and counterfactual tests.
            </div>
          ) : (
            <>
              {/* Briefing Action Banner */}
              <div className="px-5 py-3.5 border-b border-[#343430] bg-[#181816] space-y-3 shrink-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => {
                          const ent = entityMap.get(activeConflict.subject_id);
                          if (ent && onSelectEntity) onSelectEntity(ent);
                        }}
                        className="text-[15px] font-semibold text-[#F0EEE6] hover:text-[#D97757]"
                      >
                        {activeConflict.subject_name}
                      </button>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[#D97757]">
                        {activeConflict.predicate}
                      </span>
                      <span className="text-[11px] font-mono text-[#A6A59F]">
                        Temporal: {activeConflict.temporal_compatibility}
                      </span>
                    </div>
                    <p className="text-[12.5px] text-[#D6D4CC]">{activeConflict.summary}</p>
                    <p className="text-[11px] text-[#8C8A82]">{activeConflict.reason}</p>
                  </div>

                  {/* Cross-module actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => {
                        const h = activeConflict.stress_lab_handoff;
                        updateAnnotation(
                          activeConflict.conflict_id,
                          {},
                          `Launched Stress Lab challenge (${h.title})`
                        );
                        challengeInStressLab({
                          id: h.id,
                          title: h.title,
                          question: h.question,
                          plan: h.plan,
                          targetEntityId: h.target_entity_id,
                          targetName: h.target_name,
                          sourceDocumentIds: [],
                          excludedDocumentIds: [],
                          temporalConstraint: activeConflict.claim_1.temporal_scope || null,
                          claimIds: [activeConflict.claim_1.id, activeConflict.claim_2.id],
                          sourceModule: 'conflict_radar',
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#e18566] text-[#141413] text-[12px] font-semibold flex items-center gap-1.5"
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span>Test in Stress Lab</span>
                    </button>
                    <button
                      onClick={() => {
                        const q = `Investigate conflicting claims about ${activeConflict.subject_name} (${activeConflict.predicate})`;
                        updateAnnotation(
                          activeConflict.conflict_id,
                          {
                            attachedInvestigationQuestions: Array.from(
                              new Set([...(activeAnnotation?.attachedInvestigationQuestions || []), q])
                            ),
                          },
                          `Started Investigation: ${q}`
                        );
                        launchInvestigation(q, { autoExecute: true });
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#242422] hover:bg-[#30302C] border border-[#343430] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
                    >
                      <Compass className="w-3.5 h-3.5 text-[#D97757]" />
                      <span>Start Investigation</span>
                    </button>
                    <button
                      onClick={() =>
                        onNavigateToAtlas
                          ? onNavigateToAtlas()
                          : exploreInAtlas({ entityId: activeConflict.subject_id, lens: 'conflicts' })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#242422] hover:bg-[#30302C] border border-[#343430] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
                    >
                      <Network className="w-3.5 h-3.5 text-[#5E9E7C]" />
                      <span>Explore in Atlas</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openAddToCanvasModal({
                          nodeType: 'CONFLICT',
                          title: `${activeConflict.subject_name} (${activeConflict.predicate})`,
                          subtitle: activeConflict.summary,
                          referenceId: activeConflict.conflict_id,
                          entityIds: [activeConflict.subject_id],
                          claimIds: [activeConflict.claim_1.id, activeConflict.claim_2.id],
                          documentIds: activeConflict.source_document_ids,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#242422] hover:bg-[#30302C] border border-[#343430] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
                      <span>Add to Canvas</span>
                    </button>
                  </div>
                </div>

                {/* Sub-tabs inside active briefing */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-1 bg-[#141413] p-0.5 rounded-lg border border-[#343430]">
                    {[
                      { id: 'comparison', label: 'Side-by-Side Comparison' },
                      { id: 'graph', label: 'Conflict Graph' },
                      { id: 'timeline', label: 'Conflict Timeline' },
                      { id: 'counterfactual', label: 'Counterfactual Test' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setDetailTab(tab.id as any)}
                        className={`px-3 py-1 rounded-md text-[11.5px] font-medium transition-colors ${
                          detailTab === tab.id
                            ? 'bg-[#242422] text-[#F0EEE6]'
                            : 'text-[#8C8A82] hover:text-[#F0EEE6]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] text-[#8C8A82]">
                    <Scale className="w-3.5 h-3.5 text-[#D97757]" />
                    <span>Source frequency alone never determines truth.</span>
                  </div>
                </div>
              </div>

              {/* Tab Content */}
              {detailTab === 'comparison' && (
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  {/* Source Dependency Summary Strip */}
                  <div className="p-3 rounded-lg border border-[#343430] bg-[#181816] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <div>
                      <span className="text-[#8C8A82]">Estimated Independent Source Groups: </span>
                      <strong className="text-[#F0EEE6]">
                        {activeConflict.dependency_summary.estimated_independent_source_groups}
                      </strong>{' '}
                      <span className="text-[#8C8A82]">
                        across {activeConflict.dependency_summary.total_supporting_documents} document(s)
                      </span>
                    </div>
                    {activeConflict.dependency_summary.dependency_groups.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {activeConflict.dependency_summary.dependency_groups.map((grp) => (
                          <span
                            key={grp.group_id}
                            title={grp.notes}
                            className="px-2 py-0.5 rounded bg-[#60A5FA]/15 border border-[#60A5FA]/30 text-[#BFDBFE] font-mono text-[10px]"
                          >
                            {grp.group_id} ({grp.dependency_type}: {grp.document_ids.join(', ')})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Side A */}
                    <div className="p-4 rounded-xl border border-[#34D399]/30 bg-[#181816] space-y-3">
                      <div className="flex items-center justify-between border-b border-[#2C2C28] pb-2">
                        <span className="text-[11px] font-mono uppercase text-[#34D399] font-semibold">
                          Claim A (Thesis)
                        </span>
                        <span className="text-[10.5px] font-mono text-[#A6A59F]">
                          {activeConflict.claim_1.polarity} · {activeConflict.claim_1_modality}
                        </span>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-[#8C8A82]">Asserted Value</div>
                        <div className="text-[14px] font-semibold text-[#F0EEE6]">
                          {activeConflict.claim_1_target_name}
                        </div>
                        {activeConflict.claim_1.temporal_scope && (
                          <div className="text-[11px] font-mono text-[#E3B065] mt-1">
                            Scope: {activeConflict.claim_1.temporal_scope}
                          </div>
                        )}
                      </div>
                      <div className="space-y-2">
                        {activeConflict.claim_1_evidence.map((ev) => (
                          <div
                            key={ev.evidence_id}
                            className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <button
                                onClick={() => onSelectDocument(ev.document_id)}
                                className="text-[#D97757] hover:underline font-medium flex items-center gap-1"
                              >
                                <FileText className="w-3 h-3" />
                                <span>{ev.document_title}</span>
                              </button>
                              <span className="font-mono text-[#7E7C75]">
                                [{ev.char_offset_start}:{ev.char_offset_end}]
                              </span>
                            </div>
                            <p className="text-[12px] text-[#E6E4DC] leading-relaxed">
                              &ldquo;{highlightTokens(ev.quote, activeConflict.textual_diff.unique_to_claim_1)}&rdquo;
                            </p>
                          </div>
                        ))}
                      </div>
                      <button
                        onClick={() => {
                          const full = claimMap.get(activeConflict.claim_1.id);
                          onSelectClaim(full || activeConflict.claim_1);
                        }}
                        className="w-full py-1.5 rounded bg-[#242422] hover:bg-[#30302C] text-[11.5px] text-[#F0EEE6]"
                      >
                        Inspect Evidence in Global Drawer
                      </button>
                    </div>

                    {/* Side B */}
                    <div className="p-4 rounded-xl border border-[#F43F5E]/30 bg-[#181816] space-y-3">
                      <div className="flex items-center justify-between border-b border-[#2C2C28] pb-2">
                        <span className="text-[11px] font-mono uppercase text-[#F43F5E] font-semibold">
                          Claim B (Opposing)
                        </span>
                        <span className="text-[10.5px] font-mono text-[#A6A59F]">
                          {activeConflict.claim_2.polarity} · {activeConflict.claim_2_modality}
                        </span>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-[#8C8A82]">Asserted Value</div>
                        <div className="text-[14px] font-semibold text-[#F0EEE6]">
                          {activeConflict.claim_2_target_name}
                        </div>
                        {activeConflict.claim_2.temporal_scope && (
                          <div className="text-[11px] font-mono text-[#E3B065] mt-1">
                            Scope: {activeConflict.claim_2.temporal_scope}
                          </div>
                        )}
                      </div>
                      <div className="space-y-2">
                        {activeConflict.claim_2_evidence.map((ev) => (
                          <div
                            key={ev.evidence_id}
                            className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <button
                                onClick={() => onSelectDocument(ev.document_id)}
                                className="text-[#D97757] hover:underline font-medium flex items-center gap-1"
                              >
                                <FileText className="w-3 h-3" />
                                <span>{ev.document_title}</span>
                              </button>
                              <span className="font-mono text-[#7E7C75]">
                                [{ev.char_offset_start}:{ev.char_offset_end}]
                              </span>
                            </div>
                            <p className="text-[12px] text-[#E6E4DC] leading-relaxed">
                              &ldquo;{highlightTokens(ev.quote, activeConflict.textual_diff.unique_to_claim_2)}&rdquo;
                            </p>
                          </div>
                        ))}
                      </div>
                      <button
                        onClick={() => {
                          const full = claimMap.get(activeConflict.claim_2.id);
                          onSelectClaim(full || activeConflict.claim_2);
                        }}
                        className="w-full py-1.5 rounded bg-[#242422] hover:bg-[#30302C] text-[11.5px] text-[#F0EEE6]"
                      >
                        Inspect Evidence in Global Drawer
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {detailTab === 'graph' && (
                <ConflictRelationshipGraph
                  conflict={activeConflict}
                  onSelectClaimId={(cid) => void inspectClaimById(cid)}
                  onSelectDocumentId={onSelectDocument}
                />
              )}

              {detailTab === 'timeline' && (
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[12px] text-[#A6A59F]">
                      Chronological sequence keeping Event Dates, Validity Periods, Document Publication Dates, and Ingestion Timestamps strictly distinct.
                    </p>
                    <button
                      onClick={() => openTimelineForEntity(activeConflict.subject_id)}
                      className="text-[12px] text-[#D97757] hover:underline flex items-center gap-1"
                    >
                      <CalendarClock className="w-3.5 h-3.5" />
                      <span>Open Full Entity Timeline</span>
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {activeConflict.timeline_items.map((tl) => (
                      <div
                        key={tl.item_id}
                        className="p-3 rounded-lg border border-[#343430] bg-[#181816] flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-[#D97757]/15 border border-[#D97757]/30 text-[#D97757] font-mono text-[10px]">
                              {DATE_CATEGORY_LABEL[tl.date_category] || tl.date_category}
                            </span>
                            <span className="font-mono text-[12px] text-[#F0EEE6]">
                              {tl.display_date}
                            </span>
                          </div>
                          <div className="text-[12.5px] font-medium text-[#E6E4DC]">{tl.label}</div>
                          <div className="text-[11px] text-[#8C8A82]">{tl.detail}</div>
                        </div>
                        {tl.document_id && (
                          <button
                            onClick={() => onSelectDocument(tl.document_id!)}
                            className="text-[11px] text-[#D97757] hover:underline flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Source</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {detailTab === 'counterfactual' && (
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  <div className="p-3 rounded-lg border border-[#E3B065]/35 bg-[#E3B065]/10 text-[12px] text-[#FDE68A] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Excluding opposing documents tests how conflict status behaves inside a filtered subset — absence of opposing evidence never proves a claim factually true.
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[12px] font-semibold text-[#F0EEE6]">
                          Exclude Conflict Sources &amp; Temporal Scope
                        </div>
                        {(cfExcludedDocs.length > 0 || cfExcludedEvidence.length > 0 || cfExcludedGroups.length > 0 || cfTemporalScope) && (
                          <button
                            onClick={() => {
                              setCfExcludedDocs([]);
                              setCfExcludedEvidence([]);
                              setCfExcludedGroups([]);
                              setCfTemporalScope('');
                              setCfResult(null);
                            }}
                            className="text-[11px] text-[#D97757] hover:underline"
                          >
                            Reset
                          </button>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        {activeConflict.source_document_ids.map((did) => {
                          const checked = cfExcludedDocs.includes(did);
                          const isA = activeConflict.claim_1_evidence.some((e) => e.document_id === did);
                          return (
                            <div
                              key={did}
                              className="flex items-center justify-between p-2 rounded bg-[#141413] border border-[#2C2C28] text-[12px] gap-2"
                            >
                              <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    const next = checked
                                      ? cfExcludedDocs.filter((x) => x !== did)
                                      : [...cfExcludedDocs, did];
                                    setCfExcludedDocs(next);
                                    void handleRunConflictCounterfactual(
                                      next,
                                      cfExcludedGroups,
                                      cfTemporalScope,
                                      cfExcludedEvidence
                                    );
                                  }}
                                  className="accent-[#D97757]"
                                />
                                <span className="font-mono">{did}</span>
                              </label>
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-mono text-[#8C8A82]">
                                  {isA ? 'Claim A' : 'Claim B'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextExcl = activeConflict.source_document_ids.filter((id) => id !== did);
                                    setCfExcludedDocs(nextExcl);
                                    void handleRunConflictCounterfactual(
                                      nextExcl,
                                      cfExcludedGroups,
                                      cfTemporalScope,
                                      cfExcludedEvidence
                                    );
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-[#242422] hover:bg-[#30302C] text-[10px] text-[#BFDBFE]"
                                >
                                  Only This
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Dependency Group Removals */}
                      {activeConflict.dependency_summary.dependency_groups.length > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-[#2C2C28]">
                          <div className="text-[10.5px] uppercase tracking-wider text-[#8C8A82]">
                            Exclude Dependency Groups
                          </div>
                          {activeConflict.dependency_summary.dependency_groups.map((grp) => {
                            const gChecked = cfExcludedGroups.includes(grp.group_id);
                            return (
                              <label
                                key={grp.group_id}
                                className="flex items-center justify-between p-2 rounded bg-[#141413] border border-[#2C2C28] text-[11.5px] cursor-pointer"
                              >
                                <span className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={gChecked}
                                    onChange={() => {
                                      const next = gChecked
                                        ? cfExcludedGroups.filter((g) => g !== grp.group_id)
                                        : [...cfExcludedGroups, grp.group_id];
                                      setCfExcludedGroups(next);
                                      void handleRunConflictCounterfactual(
                                        cfExcludedDocs,
                                        next,
                                        cfTemporalScope,
                                        cfExcludedEvidence
                                      );
                                    }}
                                    className="accent-[#D97757]"
                                  />
                                  <span className="font-mono text-[#BFDBFE]">{grp.group_id}</span>
                                </span>
                                <span className="text-[10px] text-[#8C8A82]">
                                  {grp.document_ids.length} docs
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}

                      {/* Specific Evidence Record Exclusion */}
                      <div className="space-y-1.5 pt-1 border-t border-[#2C2C28]">
                        <div className="text-[10.5px] uppercase tracking-wider text-[#8C8A82]">
                          Exclude Individual Evidence Quotes
                        </div>
                        <div className="max-h-32 overflow-y-auto space-y-1">
                          {[...activeConflict.claim_1_evidence, ...activeConflict.claim_2_evidence].map((ev) => {
                            const evChecked = cfExcludedEvidence.includes(ev.evidence_id);
                            return (
                              <label
                                key={ev.evidence_id}
                                className="flex items-start gap-2 p-1.5 rounded bg-[#141413] border border-[#2C2C28] text-[11px] cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={evChecked}
                                  onChange={() => {
                                    const nextEv = evChecked
                                      ? cfExcludedEvidence.filter((x) => x !== ev.evidence_id)
                                      : [...cfExcludedEvidence, ev.evidence_id];
                                    setCfExcludedEvidence(nextEv);
                                    void handleRunConflictCounterfactual(
                                      cfExcludedDocs,
                                      cfExcludedGroups,
                                      cfTemporalScope,
                                      nextEv
                                    );
                                  }}
                                  className="mt-0.5 accent-[#D97757]"
                                />
                                <span className="text-[#D6D4CC] line-clamp-2">
                                  <span className="font-mono text-[9.5px] text-[#8C8A82] mr-1">
                                    [{ev.document_id}]
                                  </span>
                                  &ldquo;{ev.quote}&rdquo;
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10.5px] uppercase tracking-wider text-[#8C8A82]">
                          Restrict Temporal Scope (optional, e.g. 2020)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={cfTemporalScope}
                            onChange={(e) => setCfTemporalScope(e.target.value)}
                            placeholder="e.g., 2020 or 2021-2023"
                            className="flex-1 px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                          />
                          <button
                            onClick={() =>
                              void handleRunConflictCounterfactual(
                                cfExcludedDocs,
                                cfExcludedGroups,
                                cfTemporalScope,
                                cfExcludedEvidence
                              )
                            }
                            className="px-3 py-1.5 rounded bg-[#D97757] text-[#141413] text-[12px] font-semibold"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-3">
                      <div className="text-[12px] font-semibold text-[#F0EEE6]">
                        Recomputed Conflict Outcome
                      </div>
                      {cfLoading ? (
                        <div className="text-[12px] text-[#8C8A82] flex items-center gap-2">
                          <Activity className="w-4 h-4 animate-spin text-[#D97757]" />
                          <span>Recomputing conflict semantics...</span>
                        </div>
                      ) : !cfResult ? (
                        <p className="text-[12px] text-[#8C8A82]">
                          Toggle a supporting or opposing document on the left to observe real backend conflict recomputation.
                        </p>
                      ) : (
                        <div className="space-y-2.5 text-[12px]">
                          <div className="px-2.5 py-1.5 rounded bg-[#D97757]/15 border border-[#D97757]/40 text-[#F0EEE6] font-semibold">
                            {cfResult.modified_status}
                          </div>
                          <p className="text-[#D6D4CC]">{cfResult.explanation}</p>
                          <div className="text-[11px] font-mono text-[#8C8A82]">
                            Remaining Claim A evidence: {cfResult.surviving_claim_1_evidence_count} ·
                            Claim B: {cfResult.surviving_claim_2_evidence_count}
                          </div>
                          <p className="text-[11px] text-[#E3B065] border-t border-[#2C2C28] pt-2">
                            {cfResult.epistemic_note}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>

        {/* Right: Resolution & Workflow Organization Panel */}
        {activeConflict && activeAnnotation && (
          <aside className="w-[290px] shrink-0 border-l border-[#343430] bg-[#181816] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[#343430] bg-[#1B1B19] text-[12.5px] font-semibold text-[#F0EEE6]">
              Resolution Workspace
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="space-y-1.5">
                <label className="text-[10.5px] uppercase tracking-wider text-[#8C8A82]">
                  Review Workflow Status
                </label>
                <select
                  aria-label="Conflict review status"
                  value={activeAnnotation.status}
                  onChange={(e) => {
                    const nextStatus = e.target.value as ConflictWorkflowStatus;
                    updateAnnotation(
                      activeConflict.conflict_id,
                      { status: nextStatus },
                      `Status changed to ${nextStatus}`
                    );
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6]"
                >
                  {WORKFLOW_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <p className="text-[10.5px] text-[#7E7C75]">
                  Local analyst organization only — never overwrites extracted corpus claims or asserts unverified ground truth.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10.5px] uppercase tracking-wider text-[#8C8A82]">
                  Analyst Notes
                </label>
                <textarea
                  value={activeAnnotation.notes}
                  onChange={(e) =>
                    updateAnnotation(activeConflict.conflict_id, { notes: e.target.value })
                  }
                  onBlur={() => {
                    if (activeAnnotation.notes.trim()) {
                      updateAnnotation(activeConflict.conflict_id, {}, 'Updated analyst notes');
                    }
                  }}
                  rows={4}
                  placeholder="Record verification leads, missing evidence questions, or temporal caveats..."
                  className="w-full px-2.5 py-2 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6] placeholder-[#6E6C65]"
                />
              </div>

              {/* Linked Documents, Saved Findings, Stress Lab Experiments & Investigations */}
              <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-3">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                  Linked Workspace Artifacts
                </div>

                {/* Attach Supporting/Contextual Document */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <select
                      aria-label="Attach document to conflict"
                      value={attachDocPick}
                      onChange={(e) => setAttachDocPick(e.target.value)}
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[11px] text-[#F0EEE6]"
                    >
                      <option value="">Attach document...</option>
                      {documents.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title || d.id}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!attachDocPick}
                      onClick={() => {
                        if (!attachDocPick) return;
                        updateAnnotation(
                          activeConflict.conflict_id,
                          {
                            attachedDocumentIds: Array.from(
                              new Set([...activeAnnotation.attachedDocumentIds, attachDocPick])
                            ),
                          },
                          `Attached document ${attachDocPick}`
                        );
                        setAttachDocPick('');
                      }}
                      className="p-1 rounded bg-[#242422] disabled:opacity-40 text-[#D97757]"
                      title="Attach Document"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {activeAnnotation.attachedDocumentIds.map((docId) => (
                      <span
                        key={docId}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B1B19] border border-[#343430] text-[10px] font-mono text-[#E6E4DC]"
                      >
                        <button onClick={() => onSelectDocument(docId)} className="hover:text-[#D97757]">
                          {docId}
                        </button>
                        <button
                          onClick={() =>
                            updateAnnotation(
                              activeConflict.conflict_id,
                              {
                                attachedDocumentIds: activeAnnotation.attachedDocumentIds.filter(
                                  (x) => x !== docId
                                ),
                              },
                              `Removed document ${docId}`
                            )
                          }
                          className="text-[#8C8A82] hover:text-[#F43F5E]"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Attach Saved Finding */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <select
                      aria-label="Attach saved finding"
                      value={attachFindingPick}
                      onChange={(e) => setAttachFindingPick(e.target.value)}
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[11px] text-[#F0EEE6]"
                    >
                      <option value="">Attach saved finding...</option>
                      {savedFindings.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.title || f.question}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!attachFindingPick}
                      onClick={() => {
                        if (!attachFindingPick) return;
                        updateAnnotation(
                          activeConflict.conflict_id,
                          {
                            attachedFindingIds: Array.from(
                              new Set([...activeAnnotation.attachedFindingIds, attachFindingPick])
                            ),
                          },
                          `Attached finding ${attachFindingPick}`
                        );
                        setAttachFindingPick('');
                      }}
                      className="p-1 rounded bg-[#242422] disabled:opacity-40 text-[#D97757]"
                      title="Attach Finding"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {activeAnnotation.attachedFindingIds.map((fid) => (
                      <span
                        key={fid}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B1B19] border border-[#343430] text-[10px] text-[#E6E4DC]"
                      >
                        <span className="truncate max-w-[160px]">
                          {savedFindings.find((f) => f.id === fid)?.title || fid}
                        </span>
                        <button
                          onClick={() =>
                            updateAnnotation(
                              activeConflict.conflict_id,
                              {
                                attachedFindingIds: activeAnnotation.attachedFindingIds.filter((x) => x !== fid),
                              },
                              `Removed finding ${fid}`
                            )
                          }
                          className="text-[#8C8A82] hover:text-[#F43F5E]"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Attach Stress Lab Experiment */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <select
                      aria-label="Attach stress experiment"
                      value={attachExpPick}
                      onChange={(e) => setAttachExpPick(e.target.value)}
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[11px] text-[#F0EEE6]"
                    >
                      <option value="">Attach Stress Lab experiment...</option>
                      {stressExperiments.map((exp) => (
                        <option key={exp.experimentId} value={exp.experimentId}>
                          {exp.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!attachExpPick}
                      onClick={() => {
                        if (!attachExpPick) return;
                        updateAnnotation(
                          activeConflict.conflict_id,
                          {
                            attachedExperimentIds: Array.from(
                              new Set([...activeAnnotation.attachedExperimentIds, attachExpPick])
                            ),
                          },
                          `Attached Stress Lab experiment ${attachExpPick}`
                        );
                        setAttachExpPick('');
                      }}
                      className="p-1 rounded bg-[#242422] disabled:opacity-40 text-[#D97757]"
                      title="Attach Experiment"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {activeAnnotation.attachedExperimentIds.map((eid) => (
                      <span
                        key={eid}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B1B19] border border-[#343430] text-[10px] text-[#E6E4DC]"
                      >
                        <span className="truncate max-w-[160px]">
                          {stressExperiments.find((e) => e.experimentId === eid)?.title || eid}
                        </span>
                        <button
                          onClick={() =>
                            updateAnnotation(
                              activeConflict.conflict_id,
                              {
                                attachedExperimentIds: activeAnnotation.attachedExperimentIds.filter((x) => x !== eid),
                              },
                              `Removed experiment ${eid}`
                            )
                          }
                          className="text-[#8C8A82] hover:text-[#F43F5E]"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Attach Investigation Question */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <select
                      aria-label="Attach investigation"
                      value={attachInvPick}
                      onChange={(e) => setAttachInvPick(e.target.value)}
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[11px] text-[#F0EEE6]"
                    >
                      <option value="">Attach investigation...</option>
                      {investigationHistory.map((inv) => (
                        <option key={inv.id} value={inv.question}>
                          {inv.question}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!attachInvPick}
                      onClick={() => {
                        if (!attachInvPick) return;
                        updateAnnotation(
                          activeConflict.conflict_id,
                          {
                            attachedInvestigationQuestions: Array.from(
                              new Set([...activeAnnotation.attachedInvestigationQuestions, attachInvPick])
                            ),
                          },
                          `Attached investigation`
                        );
                        setAttachInvPick('');
                      }}
                      className="p-1 rounded bg-[#242422] disabled:opacity-40 text-[#D97757]"
                      title="Attach Investigation"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {activeAnnotation.attachedInvestigationQuestions.map((q) => (
                      <span
                        key={q}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B1B19] border border-[#343430] text-[10px] text-[#E6E4DC]"
                      >
                        <span className="truncate max-w-[160px]" title={q}>
                          {q}
                        </span>
                        <button
                          onClick={() =>
                            updateAnnotation(
                              activeConflict.conflict_id,
                              {
                                attachedInvestigationQuestions: activeAnnotation.attachedInvestigationQuestions.filter(
                                  (x) => x !== q
                                ),
                              },
                              'Removed linked investigation'
                            )
                          }
                          className="text-[#8C8A82] hover:text-[#F43F5E]"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Conflict Investigation History */}
              <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                  Conflict Investigation History ({activeAnnotation.historyLog.length})
                </div>
                {activeAnnotation.historyLog.length === 0 ? (
                  <p className="text-[11px] text-[#7E7C75]">No workflow actions recorded yet.</p>
                ) : (
                  <div className="max-h-36 overflow-y-auto space-y-1.5">
                    {activeAnnotation.historyLog.map((entry, idx) => (
                      <div key={idx} className="text-[10.5px] border-l-2 border-[#D97757]/50 pl-2">
                        <div className="text-[#D6D4CC]">{entry.action}</div>
                        <div className="font-mono text-[9.5px] text-[#7E7C75]">
                          {new Date(entry.timestamp).toLocaleString()}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                  Temporal &amp; Scope Limitations
                </div>
                {activeConflict.limitations.map((lim, idx) => (
                  <p key={idx} className="text-[11px] text-[#A6A59F] leading-snug">
                    • {lim}
                  </p>
                ))}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
