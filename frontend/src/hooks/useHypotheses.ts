import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  EvidenceBoardAssignment,
  EvidenceBoardCategory,
  HypothesisEvaluationResult,
  HypothesisRecord,
  HypothesisWorkflowStatus,
  StructuredQueryPlan,
  WorkspaceId,
} from '../types';
import { api } from '../services/api';
import {
  createLocalStorageAdapter,
  STORAGE_KEYS,
} from '../storage/workspaceStorage';

const hypothesesStorage = createLocalStorageAdapter<HypothesisRecord[]>(STORAGE_KEYS.HYPOTHESES);
const evidenceBoardStorage = createLocalStorageAdapter<EvidenceBoardAssignment[]>(
  STORAGE_KEYS.EVIDENCE_BOARD
);

function makeHypId(): string {
  return `hyp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function useHypotheses(workspaceId: WorkspaceId, currentRevision: string) {
  const [allHypotheses, setAllHypotheses] = useState<HypothesisRecord[]>(() =>
    hypothesesStorage.load([])
  );
  const [evidenceAssignments, setEvidenceAssignments] = useState<EvidenceBoardAssignment[]>(() =>
    evidenceBoardStorage.load([])
  );
  const [storageError, setStorageError] = useState<string | null>(null);
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);

  useEffect(() => {
    const res = hypothesesStorage.save(allHypotheses.slice(0, 80));
    if (!res.ok) setStorageError(res.error || 'Failed to persist hypotheses.');
  }, [allHypotheses]);

  useEffect(() => {
    const res = evidenceBoardStorage.save(evidenceAssignments.slice(0, 400));
    if (!res.ok) setStorageError(res.error || 'Failed to persist evidence board categorizations.');
  }, [evidenceAssignments]);

  const hypotheses = useMemo(
    () =>
      allHypotheses
        .filter((h) => h.workspace_id === workspaceId)
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()),
    [allHypotheses, workspaceId]
  );

  const createHypothesis = useCallback(
    (params: {
      title: string;
      description?: string;
      proposed_subject?: string | null;
      proposed_predicate?: string | null;
      proposed_object?: string | null;
      structured_query_plan?: StructuredQueryPlan | null;
      status?: HypothesisWorkflowStatus;
      analyst_notes?: string;
    }): HypothesisRecord => {
      const now = new Date().toISOString();
      const rec: HypothesisRecord = {
        hypothesis_id: makeHypId(),
        workspace_id: workspaceId,
        title: params.title.trim() || 'Untitled Hypothesis',
        description: params.description?.trim() || '',
        proposed_subject: params.proposed_subject || null,
        proposed_predicate: params.proposed_predicate || null,
        proposed_object: params.proposed_object || null,
        structured_query_plan: params.structured_query_plan || null,
        supporting_evidence_ids: [],
        opposing_evidence_ids: [],
        related_findings: [],
        related_discoveries: [],
        related_experiments: [],
        status: params.status || 'Draft',
        machine_status: 'Not yet investigated',
        evaluation_result: null,
        analyst_notes: params.analyst_notes || '',
        created_at: now,
        updated_at: now,
        graph_revision: currentRevision,
      };
      setAllHypotheses((prev) => [rec, ...prev]);
      return rec;
    },
    [workspaceId, currentRevision]
  );

  const updateHypothesis = useCallback(
    (hypothesisId: string, patch: Partial<HypothesisRecord>) => {
      const now = new Date().toISOString();
      setAllHypotheses((prev) =>
        prev.map((h) =>
          h.hypothesis_id === hypothesisId
            ? { ...h, ...patch, updated_at: now }
            : h
        )
      );
    },
    []
  );

  const deleteHypothesis = useCallback((hypothesisId: string) => {
    setAllHypotheses((prev) => prev.filter((h) => h.hypothesis_id !== hypothesisId));
  }, []);

  const evaluateHypothesis = useCallback(
    async (
      hypothesis: HypothesisRecord,
      opts?: { excludedDocumentIds?: string[]; temporalConstraint?: string | null }
    ): Promise<HypothesisEvaluationResult | null> => {
      setEvaluatingId(hypothesis.hypothesis_id);
      try {
        const res = await api.evaluateHypothesis({
          hypothesis_id: hypothesis.hypothesis_id,
          title: hypothesis.title,
          description: hypothesis.description,
          proposed_subject: hypothesis.proposed_subject,
          proposed_predicate: hypothesis.proposed_predicate,
          proposed_object: hypothesis.proposed_object,
          structured_query_plan: hypothesis.structured_query_plan,
          excluded_document_ids: opts?.excludedDocumentIds || [],
          temporal_constraint: opts?.temporalConstraint || null,
        });
        setAllHypotheses((prev) =>
          prev.map((h) =>
            h.hypothesis_id === hypothesis.hypothesis_id
              ? {
                  ...h,
                  machine_status: res.machine_status,
                  evaluation_result: res,
                  supporting_evidence_ids: res.supporting_evidence.map((e) => e.evidence_id),
                  opposing_evidence_ids: res.opposing_evidence.map((e) => e.evidence_id),
                  related_discoveries: res.related_discoveries.map((d) => String(d.discovery_id)),
                  structured_query_plan: res.structured_query_plan_used || h.structured_query_plan,
                  graph_revision: res.graph_revision || currentRevision,
                  updated_at: new Date().toISOString(),
                }
              : h
          )
        );
        return res;
      } finally {
        setEvaluatingId(null);
      }
    },
    [currentRevision]
  );

  const setEvidenceCategory = useCallback(
    (params: {
      scope_key: string;
      evidence_id: string;
      claim_id?: string | null;
      document_id?: string | null;
      user_category: EvidenceBoardCategory;
      backend_classification?: string | null;
      analyst_note?: string;
    }) => {
      const now = new Date().toISOString();
      setEvidenceAssignments((prev) => {
        const idx = prev.findIndex(
          (item) => item.scope_key === params.scope_key && item.evidence_id === params.evidence_id
        );
        const updated: EvidenceBoardAssignment = {
          scope_key: params.scope_key,
          evidence_id: params.evidence_id,
          claim_id: params.claim_id ?? (idx >= 0 ? prev[idx].claim_id : null),
          document_id: params.document_id ?? (idx >= 0 ? prev[idx].document_id : null),
          user_category: params.user_category,
          backend_classification:
            params.backend_classification ?? (idx >= 0 ? prev[idx].backend_classification : null),
          analyst_note:
            params.analyst_note !== undefined
              ? params.analyst_note
              : idx >= 0
              ? prev[idx].analyst_note
              : '',
          updated_at: now,
        };
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = updated;
          return copy;
        }
        return [updated, ...prev];
      });
    },
    []
  );

  return {
    hypotheses,
    allHypotheses,
    evidenceAssignments,
    evaluatingId,
    storageError,
    createHypothesis,
    updateHypothesis,
    deleteHypothesis,
    evaluateHypothesis,
    setEvidenceCategory,
  };
}
