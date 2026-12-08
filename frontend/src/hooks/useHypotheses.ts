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
  durableDeleteRecord,
  durableListRecords,
  durableUpsertRecord,
  STORAGE_KEYS,
} from '../storage/workspaceStorage';

const hypothesesStorage = createLocalStorageAdapter<HypothesisRecord[]>(STORAGE_KEYS.HYPOTHESES);
const evidenceBoardStorage = createLocalStorageAdapter<EvidenceBoardAssignment[]>(
  STORAGE_KEYS.EVIDENCE_BOARD
);

function makeHypId(): string {
  return `hyp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeHypothesisRecord(raw: Partial<HypothesisRecord>, fallbackWorkspaceId: WorkspaceId): HypothesisRecord {
  return {
    hypothesis_id: String(raw.hypothesis_id || makeHypId()),
    workspace_id: raw.workspace_id || fallbackWorkspaceId,
    title: String(raw.title || 'Untitled Hypothesis'),
    description: String(raw.description || ''),
    proposed_subject: raw.proposed_subject ?? null,
    proposed_predicate: raw.proposed_predicate ?? null,
    proposed_object: raw.proposed_object ?? null,
    structured_query_plan: raw.structured_query_plan ?? null,
    status: (raw.status as HypothesisWorkflowStatus) || 'Draft',
    machine_status: raw.machine_status || 'Not yet investigated',
    evaluation_result: raw.evaluation_result ?? null,
    supporting_evidence_ids: Array.isArray(raw.supporting_evidence_ids) ? raw.supporting_evidence_ids : [],
    opposing_evidence_ids: Array.isArray(raw.opposing_evidence_ids) ? raw.opposing_evidence_ids : [],
    related_findings: Array.isArray(raw.related_findings) ? raw.related_findings : [],
    related_discoveries: Array.isArray(raw.related_discoveries) ? raw.related_discoveries : [],
    related_experiments: Array.isArray(raw.related_experiments) ? raw.related_experiments : [],
    analyst_notes: String(raw.analyst_notes || ''),
    graph_revision: String(raw.graph_revision || ''),
    created_at: raw.created_at || new Date().toISOString(),
    updated_at: raw.updated_at || raw.created_at || new Date().toISOString(),
  };
}

export function useHypotheses(workspaceId: WorkspaceId, currentRevision: string) {
  const [allHypotheses, setAllHypotheses] = useState<HypothesisRecord[]>(() =>
    hypothesesStorage.load([]).map((h) => normalizeHypothesisRecord(h, workspaceId))
  );
  const [evidenceAssignments, setEvidenceAssignments] = useState<EvidenceBoardAssignment[]>(() =>
    evidenceBoardStorage.load([])
  );
  const [storageError, setStorageError] = useState<string | null>(null);
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    Promise.all([
      durableListRecords(workspaceId, 'hypothesis'),
      durableListRecords(workspaceId, 'evidence_assignment'),
    ])
      .then(([hypRows, evRows]) => {
        if (!active) return;
        const remoteHyps = hypRows.map((r) =>
          normalizeHypothesisRecord(r.payload as Partial<HypothesisRecord>, workspaceId)
        );
        setAllHypotheses((prev) => {
          const otherWs = prev.filter((h) => h.workspace_id !== workspaceId);
          return [...remoteHyps, ...otherWs];
        });
        const remoteEvs = evRows.map((r) => ({
          ...(r.payload as EvidenceBoardAssignment),
          workspace_id: workspaceId,
        }));
        setEvidenceAssignments((prev: any[]) => {
          const otherWs = prev.filter((e) => e.workspace_id && e.workspace_id !== workspaceId);
          return [...remoteEvs, ...otherWs];
        });
      })
      .catch(() => {
        // Keep local fallback when backend offline
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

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
      void durableUpsertRecord(workspaceId, 'hypothesis', rec.hypothesis_id, rec.title, rec, currentRevision);
      return rec;
    },
    [workspaceId, currentRevision]
  );

  const updateHypothesis = useCallback(
    (hypothesisId: string, patch: Partial<HypothesisRecord>) => {
      const now = new Date().toISOString();
      setAllHypotheses((prev) =>
        prev.map((h) => {
          if (h.hypothesis_id !== hypothesisId) return h;
          const updated = { ...h, ...patch, updated_at: now };
          void durableUpsertRecord(
            workspaceId,
            'hypothesis',
            hypothesisId,
            updated.title,
            updated,
            currentRevision
          );
          return updated;
        })
      );
    },
    [workspaceId, currentRevision]
  );

  const deleteHypothesis = useCallback(
    (hypothesisId: string) => {
      setAllHypotheses((prev) => prev.filter((h) => h.hypothesis_id !== hypothesisId));
      void durableDeleteRecord(workspaceId, 'hypothesis', hypothesisId);
    },
    [workspaceId]
  );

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
          prev.map((h) => {
            if (h.hypothesis_id !== hypothesis.hypothesis_id) return h;
            const updated: HypothesisRecord = {
              ...h,
              machine_status: res.machine_status,
              evaluation_result: res,
              supporting_evidence_ids: res.supporting_evidence.map((e) => e.evidence_id),
              opposing_evidence_ids: res.opposing_evidence.map((e) => e.evidence_id),
              related_discoveries: res.related_discoveries.map((d) => String(d.discovery_id)),
              structured_query_plan: res.structured_query_plan_used || h.structured_query_plan,
              graph_revision: res.graph_revision || currentRevision,
              updated_at: new Date().toISOString(),
            };
            void durableUpsertRecord(
              workspaceId,
              'hypothesis',
              updated.hypothesis_id,
              updated.title,
              updated,
              updated.graph_revision
            );
            return updated;
          })
        );
        return res;
      } finally {
        setEvaluatingId(null);
      }
    },
    [currentRevision, workspaceId]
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
        const recordId = `${params.scope_key}::${params.evidence_id}`;
        void durableUpsertRecord(
          workspaceId,
          'evidence_assignment',
          recordId,
          `Evidence ${params.evidence_id} -> ${params.user_category}`,
          { ...updated, workspace_id: workspaceId },
          currentRevision
        );
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = updated;
          return copy;
        }
        return [updated, ...prev];
      });
    },
    [workspaceId, currentRevision]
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
