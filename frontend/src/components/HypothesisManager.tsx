import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Compass,
  FileText,
  FlaskConical,
  Layers,
  LayoutGrid,
  Lightbulb,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  EvidenceBoardCategory,
  HypothesisMachineStatus,
  HypothesisRecord,
  HypothesisWorkflowStatus,
} from '../types';
import { useNoesis } from '../context/NoesisContext';
import { useHypotheses } from '../hooks/useHypotheses';
import { useCollectionsTasksJournal } from '../hooks/useCollectionsTasksJournal';

const PREDICATE_OPTIONS = [
  'FOUNDED',
  'DEVELOPED',
  'WORKED_ON',
  'EMPLOYED_BY',
  'COLLABORATED_WITH',
  'AUTHORED',
  'PUBLISHED',
  'ACQUIRED',
  'FUNDED',
  'LOCATED_IN',
  'USES',
  'DISPUTES',
];

const WORKFLOW_STATES: HypothesisWorkflowStatus[] = [
  'Draft',
  'Not yet investigated',
  'Under investigation',
  'Requires additional sources',
];

const EVIDENCE_CATEGORIES: EvidenceBoardCategory[] = [
  'Supporting',
  'Opposing',
  'Contextual',
  'Uncertain',
  'Requires review',
];

function machineStatusTone(status: HypothesisMachineStatus): string {
  switch (status) {
    case 'Supported by available evidence':
      return 'bg-[#34D399]/15 border-[#34D399]/40 text-[#A7F3D0]';
    case 'Conflicting evidence':
      return 'bg-[#F43F5E]/15 border-[#F43F5E]/40 text-[#FDA4AF]';
    case 'Not supported by available evidence':
      return 'bg-[#F43F5E]/15 border-[#F43F5E]/40 text-[#FDA4AF]';
    case 'Requires additional sources':
      return 'bg-[#E3B065]/15 border-[#E3B065]/40 text-[#FDE68A]';
    default:
      return 'bg-[#242422] border-[#343430] text-[#D6D4CC]';
  }
}

export const HypothesisManager: React.FC = () => {
  const {
    activeWorkspaceId,
    health,
    entities,
    selectedHypothesisId,
    setSelectedHypothesisId,
    openDocumentInVault,
    launchInvestigation,
    challengeInStressLab,
    openAddToCanvasModal,
  } = useNoesis();

  const currentRev = health?.graph_revision || '';
  const {
    hypotheses,
    evidenceAssignments,
    evaluatingId,
    storageError,
    createHypothesis,
    updateHypothesis,
    deleteHypothesis,
    evaluateHypothesis,
    setEvidenceCategory,
  } = useHypotheses(activeWorkspaceId || 'demo-synthetic', currentRev);

  const { recordJournalEvent, createTask } = useCollectionsTasksJournal(
    activeWorkspaceId || 'demo-synthetic'
  );

  const [viewMode, setViewMode] = useState<'evaluate' | 'evidence_board' | 'compare'>('evaluate');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [evalError, setEvalError] = useState<string | null>(null);

  // Create form state
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formSubj, setFormSubj] = useState('');
  const [formPred, setFormPred] = useState('DEVELOPED');
  const [formObj, setFormObj] = useState('');
  const [formStructured, setFormStructured] = useState(true);

  const filteredHypotheses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return hypotheses;
    return hypotheses.filter(
      (h) =>
        h.title.toLowerCase().includes(q) ||
        h.description.toLowerCase().includes(q) ||
        h.machine_status.toLowerCase().includes(q)
    );
  }, [hypotheses, searchQuery]);

  const activeHypothesis: HypothesisRecord | null = useMemo(() => {
    if (selectedHypothesisId) {
      const f = hypotheses.find((h) => h.hypothesis_id === selectedHypothesisId);
      if (f) return f;
    }
    return filteredHypotheses[0] || hypotheses[0] || null;
  }, [hypotheses, filteredHypotheses, selectedHypothesisId]);

  useEffect(() => {
    if (activeHypothesis && activeHypothesis.hypothesis_id !== selectedHypothesisId) {
      setSelectedHypothesisId(activeHypothesis.hypothesis_id);
    }
  }, [activeHypothesis?.hypothesis_id, selectedHypothesisId, setSelectedHypothesisId]);

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  const handleCreateSubmit = async (e: React.FormEvent, autoEvaluate: boolean) => {
    e.preventDefault();
    const subjName = formSubj ? entityMap.get(formSubj)?.canonical_name || formSubj : '';
    const objName = formObj ? entityMap.get(formObj)?.canonical_name || formObj : '';
    const derivedTitle =
      formTitle.trim() ||
      (formStructured && subjName
        ? `${subjName} ${formPred} ${objName || '(target)'}`
        : 'Untitled Hypothesis');

    const created = createHypothesis({
      title: derivedTitle,
      description: formDesc.trim(),
      proposed_subject: formStructured ? formSubj || null : null,
      proposed_predicate: formStructured ? formPred || null : null,
      proposed_object: formStructured ? formObj || null : null,
      status: autoEvaluate ? 'Under investigation' : 'Draft',
    });

    recordJournalEvent({
      eventType: 'hypothesis_created',
      summary: `Created hypothesis: ${created.title}`,
      referencedIds: [created.hypothesis_id],
    });

    setSelectedHypothesisId(created.hypothesis_id);
    setCreateOpen(false);
    setFormTitle('');
    setFormDesc('');

    if (autoEvaluate) {
      await handleRunEvaluation(created);
    }
  };

  const handleRunEvaluation = async (h: HypothesisRecord) => {
    setEvalError(null);
    try {
      const res = await evaluateHypothesis(h);
      if (res) {
        recordJournalEvent({
          eventType: 'hypothesis_evaluated',
          summary: `Evaluated hypothesis "${h.title}": ${res.machine_status}`,
          referencedIds: [h.hypothesis_id],
        });
      }
    } catch (err: any) {
      setEvalError(err?.message || 'Unable to reach backend hypothesis evaluator.');
    }
  };

  // Evidence items visible on the active Evidence Board
  const activeBoardEvidence = useMemo(() => {
    if (!activeHypothesis) return [];
    const gathered = [
      ...(activeHypothesis.evaluation_result?.supporting_evidence || []),
      ...(activeHypothesis.evaluation_result?.opposing_evidence || []),
    ];
    const dedup = new Map<string, (typeof gathered)[number]>();
    gathered.forEach((row) => {
      if (!dedup.has(row.evidence_id)) dedup.set(row.evidence_id, row);
    });
    return Array.from(dedup.values());
  }, [activeHypothesis]);

  const scopeAssignments = useMemo(() => {
    if (!activeHypothesis) return new Map<string, { category: EvidenceBoardCategory; note: string }>();
    const map = new Map<string, { category: EvidenceBoardCategory; note: string }>();
    evidenceAssignments
      .filter((a) => a.scope_key === activeHypothesis.hypothesis_id)
      .forEach((a) => {
        map.set(a.evidence_id, { category: a.user_category, note: a.analyst_note });
      });
    return map;
  }, [evidenceAssignments, activeHypothesis?.hypothesis_id]);

  return (
    <div className="w-full h-full flex flex-col bg-[#141413] text-[#F0EEE6] overflow-hidden">
      {/* Header */}
      <header className="px-4 py-2.5 border-b border-[#343430] bg-[#181816] flex flex-wrap items-center gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#D97757]/15 border border-[#D97757]/35 flex items-center justify-center text-[#D97757]">
            <Lightbulb className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-[13.5px] font-semibold">Hypothesis Manager &amp; Evidence Board</h2>
            <p className="text-[10.5px] text-[#8C8A82]">
              Formulate hypotheses · Gather indexed quotations &amp; gaps · Compare alternatives without claiming factual certainty
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-[#141413] p-0.5 rounded-lg border border-[#343430] ml-2">
          {[
            { id: 'evaluate', label: 'Hypothesis & Evidence' },
            { id: 'evidence_board', label: 'Evidence Board' },
            { id: 'compare', label: `Compare Alternatives (${compareIds.length || hypotheses.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setViewMode(t.id as any)}
              className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium ${
                viewMode === t.id ? 'bg-[#D97757] text-[#141413]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="ml-auto px-3 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#e18566] text-[#141413] text-[12px] font-semibold flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Hypothesis</span>
        </button>
      </header>

      {storageError && (
        <div className="px-4 py-2 bg-[#F43F5E]/15 border-b border-[#F43F5E]/40 text-[12px] text-[#FDA4AF] flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4" />
          <span>{storageError}</span>
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left List */}
        <aside className="w-[300px] shrink-0 border-r border-[#343430] bg-[#181816] flex flex-col overflow-hidden">
          <div className="p-3 border-b border-[#343430]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7E7C75] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter hypotheses..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {filteredHypotheses.length === 0 ? (
              <div className="p-4 text-[12px] text-[#8C8A82] leading-relaxed">
                No hypotheses formulated yet. Click &ldquo;New Hypothesis&rdquo; to propose and investigate a structured claim or free-text lead.
              </div>
            ) : (
              filteredHypotheses.map((h) => {
                const selected = activeHypothesis?.hypothesis_id === h.hypothesis_id;
                const inCompare = compareIds.includes(h.hypothesis_id);
                return (
                  <div
                    key={h.hypothesis_id}
                    onClick={() => setSelectedHypothesisId(h.hypothesis_id)}
                    className={`p-3 rounded-lg border cursor-pointer space-y-1.5 ${
                      selected
                        ? 'border-[#D97757] bg-[#D97757]/10'
                        : 'border-[#343430] bg-[#141413] hover:border-[#494842]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono ${machineStatusTone(
                          h.machine_status
                        )}`}
                      >
                        {h.machine_status}
                      </span>
                      <label
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1 text-[10px] text-[#8C8A82] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={inCompare}
                          onChange={() =>
                            setCompareIds((prev) =>
                              inCompare
                                ? prev.filter((id) => id !== h.hypothesis_id)
                                : [...prev, h.hypothesis_id]
                            )
                          }
                          className="accent-[#D97757]"
                        />
                        Compare
                      </label>
                    </div>
                    <div className="text-[12.5px] font-medium text-[#F0EEE6]">{h.title}</div>
                    <div className="text-[10.5px] text-[#8C8A82] flex items-center justify-between">
                      <span>Workflow: {h.status}</span>
                      <span>
                        {(h.supporting_evidence_ids || []).length} sup · {(h.opposing_evidence_ids || []).length} opp
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 overflow-y-auto p-5 bg-[#141413]">
          {viewMode === 'compare' ? (
            <div className="space-y-4">
              <div className="p-3 rounded-lg border border-[#343430] bg-[#181816] text-[12px] text-[#A6A59F]">
                Side-by-side hypothesis comparison summarizes available supporting/opposing records, dependency groups, paths, and unresolved gaps — NOESIS never declares a winner by document frequency alone.
              </div>
              {(() => {
                const list = compareIds.length > 0
                  ? hypotheses.filter((h) => compareIds.includes(h.hypothesis_id))
                  : hypotheses;
                if (list.length === 0) {
                  return <div className="text-[13px] text-[#8C8A82]">Create two or more hypotheses to compare.</div>;
                }
                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {list.map((h) => {
                      const evRes = h.evaluation_result;
                      return (
                        <div
                          key={h.hypothesis_id}
                          className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-3"
                        >
                          <div className="space-y-1">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[10px] font-mono ${machineStatusTone(
                                h.machine_status
                              )}`}
                            >
                              {h.machine_status}
                            </span>
                            <h3 className="text-[14px] font-semibold text-[#F0EEE6]">{h.title}</h3>
                            <div className="text-[11px] text-[#8C8A82]">Workflow: {h.status}</div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                            <div className="p-2 rounded bg-[#141413] border border-[#2E2E2A]">
                              <div className="text-[#8C8A82]">Supporting Ev</div>
                              <div className="text-[#34D399] font-semibold">
                                {(h.supporting_evidence_ids || []).length}
                              </div>
                            </div>
                            <div className="p-2 rounded bg-[#141413] border border-[#2E2E2A]">
                              <div className="text-[#8C8A82]">Opposing Ev</div>
                              <div className="text-[#FDA4AF] font-semibold">
                                {(h.opposing_evidence_ids || []).length}
                              </div>
                            </div>
                            <div className="p-2 rounded bg-[#141413] border border-[#2E2E2A]">
                              <div className="text-[#8C8A82]">Dep Groups</div>
                              <div className="text-[#F0EEE6]">
                                {evRes?.source_dependency_summary?.estimated_independent_source_groups ?? 0}
                              </div>
                            </div>
                            <div className="p-2 rounded bg-[#141413] border border-[#2E2E2A]">
                              <div className="text-[#8C8A82]">Alt Paths / Conflicts</div>
                              <div className="text-[#F0EEE6]">
                                {evRes?.alternative_paths.length ?? 0} / {evRes?.related_conflicts.length ?? 0}
                              </div>
                            </div>
                          </div>

                          {evRes?.knowledge_gaps && evRes.knowledge_gaps.length > 0 && (
                            <div className="text-[11px] text-[#FDE68A] space-y-1">
                              <div className="font-semibold">Open Gaps:</div>
                              {evRes.knowledge_gaps.map((g, i) => (
                                <div key={i}>• {g}</div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          ) : !activeHypothesis ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-3">
              <Lightbulb className="w-10 h-10 text-[#D97757]/60" />
              <div className="text-[14px] font-medium">Select or Create a Hypothesis</div>
              <p className="text-[12px] text-[#8C8A82] max-w-md">
                Formulate structured claims or free-text analytical propositions to gather evidence, check alternative paths, and surface gaps.
              </p>
            </div>
          ) : viewMode === 'evidence_board' ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl border border-[#343430] bg-[#181816] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold">Evidence Board: {activeHypothesis.title}</h3>
                  <p className="text-[11.5px] text-[#8C8A82]">
                    Organize quotations into analyst review buckets while preserving original backend evidence classifications separately.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-[#D97757]">
                  {activeBoardEvidence.length} gathered item(s)
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3">
                {EVIDENCE_CATEGORIES.map((cat) => {
                  const rows = activeBoardEvidence.filter((ev) => {
                    const assigned = scopeAssignments.get(ev.evidence_id)?.category;
                    if (assigned) return assigned === cat;
                    const isOpp = (activeHypothesis.opposing_evidence_ids || []).includes(ev.evidence_id);
                    return isOpp ? cat === 'Opposing' : cat === 'Supporting';
                  });
                  return (
                    <div
                      key={cat}
                      className="rounded-xl border border-[#343430] bg-[#181816] p-3 space-y-2.5 flex flex-col"
                    >
                      <div className="text-[11.5px] font-semibold text-[#F0EEE6] flex items-center justify-between border-b border-[#2C2C28] pb-1.5">
                        <span>{cat}</span>
                        <span className="font-mono text-[10px] text-[#8C8A82]">{rows.length}</span>
                      </div>
                      {rows.length === 0 ? (
                        <div className="text-[11px] text-[#7E7C75] py-4 text-center">
                          No evidence items in &ldquo;{cat}&rdquo;.
                        </div>
                      ) : (
                        rows.map((ev) => {
                          const assigned = scopeAssignments.get(ev.evidence_id);
                          return (
                            <div
                              key={ev.evidence_id}
                              className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5 text-[11px]"
                            >
                              <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono">
                                <button
                                  type="button"
                                  onClick={() => openDocumentInVault(ev.document_id)}
                                  className="text-[#D97757] hover:underline truncate"
                                >
                                  {ev.document_title}
                                </button>
                                <span className="text-[#7E7C75]">{ev.classification}</span>
                              </div>
                              <p className="text-[#E6E4DC] leading-snug">&ldquo;{ev.quote}&rdquo;</p>
                              <select
                                aria-label={`Category for evidence ${ev.evidence_id}`}
                                value={assigned?.category || cat}
                                onChange={(e) =>
                                  setEvidenceCategory({
                                    scope_key: activeHypothesis.hypothesis_id,
                                    evidence_id: ev.evidence_id,
                                    claim_id: ev.claim_id,
                                    document_id: ev.document_id,
                                    user_category: e.target.value as EvidenceBoardCategory,
                                    backend_classification: ev.classification,
                                    analyst_note: assigned?.note || '',
                                  })
                                }
                                className="w-full px-1.5 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[10.5px]"
                              >
                                {EVIDENCE_CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={assigned?.note || ''}
                                onChange={(e) =>
                                  setEvidenceCategory({
                                    scope_key: activeHypothesis.hypothesis_id,
                                    evidence_id: ev.evidence_id,
                                    claim_id: ev.claim_id,
                                    document_id: ev.document_id,
                                    user_category: assigned?.category || cat,
                                    backend_classification: ev.classification,
                                    analyst_note: e.target.value,
                                  })
                                }
                                placeholder="Analyst note..."
                                className="w-full px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[10.5px]"
                              />
                            </div>
                          );
                        })
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-5 max-w-5xl">
              {/* Active Hypothesis Header */}
              <div className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-mono ${machineStatusTone(
                          activeHypothesis.machine_status
                        )}`}
                      >
                        Machine Evidence: {activeHypothesis.machine_status}
                      </span>
                      <select
                        aria-label="Hypothesis workflow status"
                        value={activeHypothesis.status}
                        onChange={(e) =>
                          updateHypothesis(activeHypothesis.hypothesis_id, {
                            status: e.target.value as HypothesisWorkflowStatus,
                          })
                        }
                        className="px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[11px]"
                      >
                        {WORKFLOW_STATES.map((st) => (
                          <option key={st} value={st}>
                            Workflow: {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    <h3 className="text-[16px] font-semibold text-[#F0EEE6]">{activeHypothesis.title}</h3>
                    {activeHypothesis.description && (
                      <p className="text-[12.5px] text-[#A6A59F]">{activeHypothesis.description}</p>
                    )}
                    {activeHypothesis.proposed_subject && (
                      <div className="text-[11.5px] font-mono text-[#D97757]">
                        Proposed Triple:{' '}
                        {entityMap.get(activeHypothesis.proposed_subject)?.canonical_name ||
                          activeHypothesis.proposed_subject}{' '}
                        —[{activeHypothesis.proposed_predicate || 'ANY'}]→{' '}
                        {activeHypothesis.proposed_object
                          ? entityMap.get(activeHypothesis.proposed_object)?.canonical_name ||
                            activeHypothesis.proposed_object
                          : '(open target)'}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={evaluatingId === activeHypothesis.hypothesis_id}
                      onClick={() => void handleRunEvaluation(activeHypothesis)}
                      className="px-3 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#e18566] text-[#141413] text-[12px] font-semibold flex items-center gap-1.5"
                    >
                      {evaluatingId === activeHypothesis.hypothesis_id ? (
                        <Activity className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Layers className="w-3.5 h-3.5" />
                      )}
                      <span>Evaluate Evidence</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openAddToCanvasModal({
                          nodeType: 'HYPOTHESIS',
                          title: activeHypothesis.title,
                          subtitle: `${activeHypothesis.machine_status} · Workflow: ${activeHypothesis.status}`,
                          referenceId: activeHypothesis.hypothesis_id,
                          entityIds: [
                            activeHypothesis.proposed_subject,
                            activeHypothesis.proposed_object,
                          ].filter((x): x is string => Boolean(x)),
                          evidenceIds: activeHypothesis.supporting_evidence_ids || [],
                          notes: activeHypothesis.analyst_notes,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#242422] hover:bg-[#30302C] border border-[#343430] text-[12px] flex items-center gap-1.5"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
                      <span>Add to Investigation Canvas</span>
                    </button>

                    {activeHypothesis.structured_query_plan && (
                      <button
                        type="button"
                        onClick={() =>
                          challengeInStressLab({
                            id: activeHypothesis.hypothesis_id,
                            title: `Stress Test: ${activeHypothesis.title}`,
                            question: activeHypothesis.title,
                            plan: activeHypothesis.structured_query_plan!,
                            targetEntityId: activeHypothesis.proposed_object || '',
                            targetName:
                              (activeHypothesis.proposed_object &&
                                entityMap.get(activeHypothesis.proposed_object)?.canonical_name) ||
                              '',
                            sourceModule: 'hypothesis_manager',
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[#242422] hover:bg-[#30302C] border border-[#343430] text-[12px] flex items-center gap-1.5"
                      >
                        <FlaskConical className="w-3.5 h-3.5 text-[#E3B065]" />
                        <span>Stress Lab</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        launchInvestigation(activeHypothesis.title, { autoExecute: true })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#242422] hover:bg-[#30302C] border border-[#343430] text-[12px] flex items-center gap-1.5"
                    >
                      <Compass className="w-3.5 h-3.5 text-[#5E9E7C]" />
                      <span>Investigate</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteHypothesis(activeHypothesis.hypothesis_id)}
                      title="Delete hypothesis"
                      className="p-1.5 rounded-lg border border-[#343430] text-[#8C8A82] hover:text-[#FDA4AF]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {evalError && (
                  <div className="p-2.5 rounded border border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[12px] text-[#FDA4AF]">
                    {evalError}
                  </div>
                )}

                <textarea
                  rows={2}
                  value={activeHypothesis.analyst_notes}
                  onChange={(e) =>
                    updateHypothesis(activeHypothesis.hypothesis_id, { analyst_notes: e.target.value })
                  }
                  placeholder="Record analyst caveats, source reliability notes, or follow-up questions..."
                  className="w-full px-3 py-2 rounded-lg bg-[#141413] border border-[#343430] text-[12px]"
                />
              </div>

              {/* Evaluation Results */}
              {activeHypothesis.evaluation_result && (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-2">
                    <div className="text-[12.5px] text-[#F0EEE6]">
                      {activeHypothesis.evaluation_result.explanation}
                    </div>
                    <div className="text-[11px] text-[#E3B065]">
                      {activeHypothesis.evaluation_result.epistemic_note}
                    </div>
                  </div>

                  {/* Knowledge Gaps */}
                  {(activeHypothesis.evaluation_result.knowledge_gaps || []).length > 0 && (
                    <div className="p-4 rounded-xl border border-[#E3B065]/35 bg-[#E3B065]/10 space-y-2">
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-[#FDE68A] flex items-center justify-between">
                        <span>Identified Knowledge Gaps</span>
                        <button
                          type="button"
                          onClick={() =>
                            createTask({
                              title: `Gather sources for: ${activeHypothesis.title}`,
                              description: activeHypothesis.evaluation_result?.knowledge_gaps.join(' '),
                              associated_hypothesis_id: activeHypothesis.hypothesis_id,
                            })
                          }
                          className="px-2 py-0.5 rounded bg-[#E3B065]/20 hover:bg-[#E3B065]/30 text-[10.5px]"
                        >
                          + Turn Gap into Research Task
                        </button>
                      </div>
                      {activeHypothesis.evaluation_result.knowledge_gaps.map((g, i) => (
                        <div key={i} className="text-[12px] text-[#FDE68A]">
                          • {g}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Supporting & Opposing Evidence Grids */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-[#34D399]/30 bg-[#181816] space-y-2.5">
                      <div className="text-[11px] uppercase font-mono text-[#34D399] font-semibold">
                        Supporting Quotations ({(activeHypothesis.evaluation_result.supporting_evidence || []).length})
                      </div>
                      {(activeHypothesis.evaluation_result.supporting_evidence || []).length === 0 ? (
                        <p className="text-[12px] text-[#8C8A82]">No direct supporting quotations found.</p>
                      ) : (
                        activeHypothesis.evaluation_result.supporting_evidence.map((ev) => (
                          <div
                            key={ev.evidence_id}
                            className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] space-y-1 text-[11.5px]"
                          >
                            <div className="flex items-center justify-between text-[10px] font-mono">
                              <button
                                type="button"
                                onClick={() => openDocumentInVault(ev.document_id)}
                                className="text-[#D97757] hover:underline flex items-center gap-1"
                              >
                                <FileText className="w-3 h-3" />
                                <span>{ev.document_title}</span>
                              </button>
                              <span className="text-[#8C8A82]">{ev.classification}</span>
                            </div>
                            <p className="text-[#E6E4DC]">&ldquo;{ev.quote}&rdquo;</p>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="p-4 rounded-xl border border-[#F43F5E]/30 bg-[#181816] space-y-2.5">
                      <div className="text-[11px] uppercase font-mono text-[#FDA4AF] font-semibold flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>
                          Opposing &amp; Competing Records ({(activeHypothesis.evaluation_result.opposing_evidence || []).length})
                        </span>
                      </div>
                      {(activeHypothesis.evaluation_result.opposing_evidence || []).length === 0 ? (
                        <p className="text-[12px] text-[#8C8A82]">No opposing quotations detected.</p>
                      ) : (
                        activeHypothesis.evaluation_result.opposing_evidence.map((ev) => (
                          <div
                            key={ev.evidence_id}
                            className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] space-y-1 text-[11.5px]"
                          >
                            <div className="flex items-center justify-between text-[10px] font-mono">
                              <button
                                type="button"
                                onClick={() => openDocumentInVault(ev.document_id)}
                                className="text-[#D97757] hover:underline flex items-center gap-1"
                              >
                                <FileText className="w-3 h-3" />
                                <span>{ev.document_title}</span>
                              </button>
                              <span className="text-[#FDA4AF]">{ev.predicate}</span>
                            </div>
                            <p className="text-[#E6E4DC]">&ldquo;{ev.quote}&rdquo;</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Alternative Paths */}
                  {(activeHypothesis.evaluation_result.alternative_paths || []).length > 0 && (
                    <div className="p-4 rounded-xl border border-[#343430] bg-[#181816] space-y-2">
                      <div className="text-[11px] uppercase font-semibold text-[#8C8A82]">
                        Alternative &amp; Indirect Reasoning Paths ({(activeHypothesis.evaluation_result.alternative_paths || []).length})
                      </div>
                      {activeHypothesis.evaluation_result.alternative_paths.map((p, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded border border-[#2C2C28] bg-[#141413] text-[11.5px] space-y-1"
                        >
                          <div className="text-[#F0EEE6] font-medium">
                            {p.entity_names.join(' → ')} ({p.predicates.join(' / ')})
                          </div>
                          {p.epistemic_warning && (
                            <div className="text-[10.5px] text-[#E3B065]">{p.epistemic_warning}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Create Hypothesis Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Formulate Hypothesis"
        >
          <form
            onSubmit={(e) => void handleCreateSubmit(e, true)}
            className="w-full max-w-lg rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold">Formulate New Hypothesis</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-[12px] text-[#8C8A82]"
              >
                Close
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] uppercase text-[#8C8A82]">Hypothesis Statement</label>
              <input
                type="text"
                aria-label="Hypothesis statement"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g., Cognitive Dynamics developed Axiom Semantic Reasoner"
                className="w-full px-3 py-2 rounded-lg bg-[#141413] border border-[#343430] text-[12.5px]"
              />
            </div>

            <label className="flex items-center gap-2 text-[12px] text-[#E6E4DC] cursor-pointer">
              <input
                type="checkbox"
                checked={formStructured}
                onChange={(e) => setFormStructured(e.target.checked)}
                className="accent-[#D97757]"
              />
              <span>Link to indexed ontology entities &amp; predicate (uncheck for free-text)</span>
            </label>

            {formStructured && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  aria-label="Proposed subject entity"
                  value={formSubj}
                  onChange={(e) => setFormSubj(e.target.value)}
                  className="px-2 py-1.5 rounded bg-[#141413] border border-[#343430] text-[11.5px]"
                >
                  <option value="">Subject entity...</option>
                  {entities.map((ent) => (
                    <option key={ent.id} value={ent.id}>
                      {ent.canonical_name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Proposed relationship predicate"
                  value={formPred}
                  onChange={(e) => setFormPred(e.target.value)}
                  className="px-2 py-1.5 rounded bg-[#141413] border border-[#343430] text-[11.5px]"
                >
                  {PREDICATE_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Proposed target entity"
                  value={formObj}
                  onChange={(e) => setFormObj(e.target.value)}
                  className="px-2 py-1.5 rounded bg-[#141413] border border-[#343430] text-[11.5px]"
                >
                  <option value="">Target entity (optional)...</option>
                  {entities.map((ent) => (
                    <option key={ent.id} value={ent.id}>
                      {ent.canonical_name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <textarea
              rows={2}
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="Rationale, temporal conditions, or falsification criteria..."
              className="w-full px-3 py-2 rounded-lg bg-[#141413] border border-[#343430] text-[12px]"
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-[#2E2E2A]">
              <button
                type="button"
                onClick={(e) => void handleCreateSubmit(e as any, false)}
                className="px-3 py-1.5 rounded-lg border border-[#343430] text-[12px]"
              >
                Save as Draft
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-[#D97757] text-[#141413] text-[12px] font-semibold"
              >
                Create &amp; Evaluate Evidence
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
