import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AtlasBookmark,
  CanvasBoard,
  Claim,
  ConflictAnnotationRecord,
  Document as NoesisDocument,
  Entity,
  Evidence,
  HypothesisRecord,
  SavedDiscoverySnapshot,
  SavedFinding,
  StressExperimentHistoryEntry,
  UnifiedSavedItem,
  UnifiedSavedItemType,
  WorkspaceId,
} from '../types';
import { api } from '../services/api';
import {
  createLocalStorageAdapter,
  durableDeleteRecord,
  durableUpsertRecord,
  setTrackedRecordVersion,
  STORAGE_KEYS,
  STORAGE_SCHEMA_VERSION,
} from '../storage/workspaceStorage';

interface SavedLibraryMetaRecord {
  title?: string;
  tags?: string[];
  analyst_notes?: string;
  collection_ids?: string[];
  removed?: boolean;
  pinned_evidence?: boolean;
  evidence_snapshot?: Evidence;
  updated_at?: string;
}

const libraryMetaStorage = createLocalStorageAdapter<Record<string, SavedLibraryMetaRecord>>(
  STORAGE_KEYS.SAVED_LIBRARY_META
);

function readArray<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.data)) return parsed.data;
  } catch {
    // Ignore storage read errors
  }
  return [];
}

function readConflictStore(workspaceId: WorkspaceId): Record<string, ConflictAnnotationRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem('noesis_conflict_annotations_v1');
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed?.[workspaceId] || {};
  } catch {
    return {};
  }
}

export function useSavedIntelligence(params: {
  workspaceId: WorkspaceId;
  currentRevision: string;
  savedDiscoveries: SavedDiscoverySnapshot[];
  hypotheses: HypothesisRecord[];
  boards: CanvasBoard[];
  entities: Entity[];
  claims: Claim[];
  documents: NoesisDocument[];
}) {
  const {
    workspaceId,
    currentRevision,
    savedDiscoveries,
    hypotheses,
    boards,
    entities,
    claims,
    documents,
  } = params;

  const [metaMap, setMetaMap] = useState<Record<string, SavedLibraryMetaRecord>>(() =>
    libraryMetaStorage.load({})
  );
  const [remoteBuckets, setRemoteBuckets] = useState<{
    loaded: boolean;
    findings: SavedFinding[];
    bookmarks: AtlasBookmark[];
    experiments: StressExperimentHistoryEntry[];
    conflicts: ConflictAnnotationRecord[];
  }>({
    loaded: false,
    findings: [],
    bookmarks: [],
    experiments: [],
    conflicts: [],
  });
  const [storageError, setStorageError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    api
      .listRecords(workspaceId)
      .then((rows) => {
        if (!active) return;
        const nextMeta: Record<string, SavedLibraryMetaRecord> = {};
        const findings: SavedFinding[] = [];
        const bookmarks: AtlasBookmark[] = [];
        const experiments: StressExperimentHistoryEntry[] = [];
        const conflicts: ConflictAnnotationRecord[] = [];
        rows.forEach((r) => {
          setTrackedRecordVersion(workspaceId, r.record_type, r.record_id, r.version);
          if (r.record_type === 'user_annotation') {
            nextMeta[r.record_id] = r.payload as SavedLibraryMetaRecord;
          } else if (r.record_type === 'saved_finding') {
            findings.push({ ...(r.payload as SavedFinding), workspaceId });
          } else if (r.record_type === 'atlas_bookmark') {
            bookmarks.push({ ...(r.payload as AtlasBookmark), workspaceId });
          } else if (r.record_type === 'stress_experiment') {
            experiments.push({ ...(r.payload as StressExperimentHistoryEntry), workspaceId });
          } else if (r.record_type === 'conflict_review') {
            conflicts.push(r.payload as ConflictAnnotationRecord);
          }
        });
        setMetaMap((prev) => ({ ...prev, ...nextMeta }));
        setRemoteBuckets({
          loaded: true,
          findings,
          bookmarks,
          experiments,
          conflicts,
        });
      })
      .catch(() => {
        // Offline fallback uses localStorage arrays
      });
    return () => {
      active = false;
    };
  }, [workspaceId, refreshTick]);

  useEffect(() => {
    const res = libraryMetaStorage.save(metaMap);
    if (!res.ok) setStorageError(res.error || 'Failed to persist saved intelligence metadata.');
  }, [metaMap]);

  const reloadExternalStores = useCallback(() => setRefreshTick((n) => n + 1), []);

  // Recompute unified saved library across all existing modules cleanly without data duplication
  const items = useMemo<UnifiedSavedItem[]>(() => {
    void refreshTick;
    const out: UnifiedSavedItem[] = [];

    const entitySet = new Set(entities.map((e) => e.id));
    const claimSet = new Set(claims.map((c) => c.id));
    const docSet = new Set(documents.map((d) => d.id));
    void entitySet;
    void claimSet;
    void docSet;

    // 1. Investigation findings (P-02)
    const findings = remoteBuckets.loaded
      ? remoteBuckets.findings
      : readArray<SavedFinding>('noesis_saved_findings_v1').filter(
          (f) => !f.workspaceId || f.workspaceId === workspaceId
        );
    for (const f of findings) {
      const m = metaMap[f.id] || {};
      if (m.removed) continue;
      out.push({
        item_id: f.id,
        item_type: 'finding',
        workspace_id: workspaceId,
        title: m.title || f.title,
        description: f.answerSummary || f.question,
        origin_module: 'Investigation',
        referenced_entity_ids: [],
        referenced_claim_ids: (f.pathsDetail || []).flatMap((p) =>
          p.segments.map((s) => s.claim_id)
        ),
        referenced_evidence_ids: f.evidenceIds || [],
        referenced_document_ids: f.supportingDocumentIds || [],
        original_result: f,
        graph_revision: f.graphRevisionAtSave || '',
        created_at: f.createdAt,
        updated_at: m.updated_at || f.createdAt,
        tags: m.tags || ['finding'],
        collection_ids: m.collection_ids || [],
        analyst_notes: m.analyst_notes || '',
        schema_version: STORAGE_SCHEMA_VERSION,
      });
    }

    // 2. Saved Discoveries (P-03)
    for (const snap of savedDiscoveries) {
      const d = snap.discovery;
      const itemId = `disc_${d.discovery_id}`;
      const m = metaMap[itemId] || {};
      if (m.removed) continue;
      out.push({
        item_id: itemId,
        item_type: 'discovery',
        workspace_id: workspaceId,
        title: m.title || d.title,
        description: d.description,
        origin_module: 'Discoveries',
        referenced_entity_ids: d.entity_ids || [],
        referenced_claim_ids: d.claim_ids || [],
        referenced_evidence_ids: d.evidence_ids || [],
        referenced_document_ids: d.source_document_ids || [],
        original_result: snap,
        graph_revision: snap.graphRevisionAtSave || d.graph_revision || '',
        created_at: snap.savedAt,
        updated_at: m.updated_at || snap.savedAt,
        tags: m.tags || [d.discovery_type],
        collection_ids: m.collection_ids || [],
        analyst_notes: m.analyst_notes || '',
        schema_version: STORAGE_SCHEMA_VERSION,
      });
    }

    // 3. Atlas Bookmarks (P-04)
    const bookmarks = remoteBuckets.loaded
      ? remoteBuckets.bookmarks
      : readArray<AtlasBookmark>('noesis_atlas_bookmarks_v1').filter(
          (b) => b.workspaceId === workspaceId
        );
    for (const b of bookmarks) {
      const m = metaMap[b.id] || {};
      if (m.removed) continue;
      out.push({
        item_id: b.id,
        item_type: 'bookmark',
        workspace_id: workspaceId,
        title: m.title || b.name,
        description: b.notes || `Atlas ${b.mode} view (${b.lens} lens)`,
        origin_module: 'Knowledge Atlas',
        referenced_entity_ids: [b.selectedEntityId, b.compareEntityId, b.pathStartId, b.pathEndId].filter(
          (x): x is string => Boolean(x)
        ),
        referenced_claim_ids: [],
        referenced_evidence_ids: [],
        referenced_document_ids: b.filters?.selectedDocumentIds || [],
        original_result: b,
        graph_revision: b.graphRevision || '',
        created_at: b.createdAt,
        updated_at: m.updated_at || b.createdAt,
        tags: m.tags || ['atlas', b.lens],
        collection_ids: m.collection_ids || [],
        analyst_notes: m.analyst_notes ?? b.notes ?? '',
        schema_version: STORAGE_SCHEMA_VERSION,
      });
    }

    // 4. Stress Lab Experiments (P-05)
    const experiments = remoteBuckets.loaded
      ? remoteBuckets.experiments
      : readArray<StressExperimentHistoryEntry>('noesis_stress_experiments_v1').filter(
          (e) => e.workspaceId === workspaceId
        );
    for (const exp of experiments) {
      const m = metaMap[exp.experimentId] || {};
      if (m.removed) continue;
      out.push({
        item_id: exp.experimentId,
        item_type: 'experiment',
        workspace_id: workspaceId,
        title: m.title || exp.title,
        description: exp.originalQuestion,
        origin_module: 'Stress Lab',
        referenced_entity_ids: [exp.plan?.start_entity, exp.targetEntityId].filter(Boolean),
        referenced_claim_ids: [],
        referenced_evidence_ids: [],
        referenced_document_ids: exp.plan?.source_document_ids || [],
        original_result: exp,
        graph_revision: exp.graphRevision || '',
        created_at: exp.createdAt,
        updated_at: m.updated_at || exp.lastModifiedAt,
        tags: m.tags || ['stress-lab'],
        collection_ids: m.collection_ids || [],
        analyst_notes: m.analyst_notes ?? exp.notes ?? '',
        schema_version: STORAGE_SCHEMA_VERSION,
      });
    }

    // 5. Conflict Reviews (P-05)
    const conflictSource = remoteBuckets.loaded
      ? remoteBuckets.conflicts
      : Object.values(readConflictStore(workspaceId));
    const conflictReviews = conflictSource.filter(
      (cr) =>
        cr.status !== 'Unreviewed' ||
        (cr.notes || '').trim().length > 0 ||
        (cr.attachedDocumentIds || []).length > 0 ||
        (cr.attachedFindingIds || []).length > 0
    );
    for (const cr of conflictReviews) {
      const itemId = `conf_${cr.conflictId}`;
      const m = metaMap[itemId] || {};
      if (m.removed) continue;
      out.push({
        item_id: itemId,
        item_type: 'conflict_review',
        workspace_id: workspaceId,
        title: m.title || `Conflict Review (${cr.status})`,
        description: cr.notes || `Workflow status: ${cr.status}`,
        origin_module: 'Conflict Radar',
        referenced_entity_ids: [],
        referenced_claim_ids: [],
        referenced_evidence_ids: [],
        referenced_document_ids: cr.attachedDocumentIds || [],
        original_result: cr,
        graph_revision: '',
        created_at: cr.updatedAt || new Date().toISOString(),
        updated_at: m.updated_at || cr.updatedAt || new Date().toISOString(),
        tags: m.tags || ['conflict', cr.status.toLowerCase()],
        collection_ids: m.collection_ids || [],
        analyst_notes: m.analyst_notes ?? cr.notes ?? '',
        schema_version: STORAGE_SCHEMA_VERSION,
      });
    }

    // 6. Hypotheses (P-06)
    for (const h of hypotheses) {
      const m = metaMap[h.hypothesis_id] || {};
      if (m.removed) continue;
      out.push({
        item_id: h.hypothesis_id,
        item_type: 'hypothesis',
        workspace_id: workspaceId,
        title: m.title || h.title,
        description: `${h.machine_status} · ${h.description || 'Structured investigation hypothesis'}`,
        origin_module: 'Hypothesis Manager',
        referenced_entity_ids: [h.proposed_subject, h.proposed_object].filter(
          (x): x is string => Boolean(x)
        ),
        referenced_claim_ids: (h.evaluation_result?.direct_claims || []).map((c) =>
          String(c.claim_id)
        ),
        referenced_evidence_ids: [
          ...(Array.isArray(h.supporting_evidence_ids) ? h.supporting_evidence_ids : []),
          ...(Array.isArray(h.opposing_evidence_ids) ? h.opposing_evidence_ids : []),
        ],
        referenced_document_ids: [],
        original_result: h,
        graph_revision: h.graph_revision || '',
        created_at: h.created_at,
        updated_at: m.updated_at || h.updated_at,
        tags: m.tags || ['hypothesis'],
        collection_ids: m.collection_ids || [],
        analyst_notes: m.analyst_notes ?? h.analyst_notes ?? '',
        schema_version: STORAGE_SCHEMA_VERSION,
      });
    }

    // 7. Canvas Boards (P-06)
    for (const b of boards) {
      const m = metaMap[b.board_id] || {};
      if (m.removed) continue;
      const bNodes = Array.isArray(b.nodes) ? b.nodes : [];
      const bEdges = Array.isArray(b.edges) ? b.edges : [];
      out.push({
        item_id: b.board_id,
        item_type: 'canvas',
        workspace_id: workspaceId,
        title: m.title || b.title,
        description: b.description || `${bNodes.length} nodes · ${bEdges.length} connections`,
        origin_module: 'Investigation Canvas',
        referenced_entity_ids: Array.from(new Set(bNodes.flatMap((n) => n.entity_ids || []))),
        referenced_claim_ids: Array.from(new Set(bNodes.flatMap((n) => n.claim_ids || []))),
        referenced_evidence_ids: Array.from(new Set(bNodes.flatMap((n) => n.evidence_ids || []))),
        referenced_document_ids: Array.from(new Set(bNodes.flatMap((n) => n.document_ids || []))),
        original_result: b,
        graph_revision: b.graph_revision || '',
        created_at: b.created_at,
        updated_at: m.updated_at || b.updated_at,
        tags: m.tags || ['canvas'],
        collection_ids: m.collection_ids || [],
        analyst_notes: m.analyst_notes || '',
        schema_version: STORAGE_SCHEMA_VERSION,
      });
    }

    // 8. Pinned Evidence items
    for (const [id, m] of Object.entries(metaMap)) {
      if (m.pinned_evidence && !m.removed && m.evidence_snapshot) {
        const ev = m.evidence_snapshot;
        out.push({
          item_id: id,
          item_type: 'evidence',
          workspace_id: workspaceId,
          title: m.title || `Evidence: "${ev.quote.slice(0, 64)}..."`,
          description: ev.quote,
          origin_module: 'Evidence Inspector',
          referenced_entity_ids: [],
          referenced_claim_ids: [ev.claim_id],
          referenced_evidence_ids: [ev.id],
          referenced_document_ids: [ev.document_id],
          original_result: ev,
          graph_revision: currentRevision,
          created_at: m.updated_at || new Date().toISOString(),
          updated_at: m.updated_at || new Date().toISOString(),
          tags: m.tags || ['evidence'],
          collection_ids: m.collection_ids || [],
          analyst_notes: m.analyst_notes || '',
          schema_version: STORAGE_SCHEMA_VERSION,
        });
      }
    }

    return out;
  }, [workspaceId, savedDiscoveries, hypotheses, boards, entities, claims, documents, metaMap, remoteBuckets, refreshTick, currentRevision]);

  const checkItemStaleness = useCallback(
    (item: UnifiedSavedItem): {
      isStale: boolean;
      missingEntities: string[];
      missingClaims: string[];
      missingDocuments: string[];
      canReopen: boolean;
      reason: string;
    } => {
      const entIds = new Set(entities.map((e) => e.id));
      const clmIds = new Set(claims.map((c) => c.id));
      const docIds = new Set(documents.map((d) => d.id));

      const missingEntities = item.referenced_entity_ids.filter((id) => !entIds.has(id));
      const missingClaims = item.referenced_claim_ids.filter((id) => !clmIds.has(id));
      const missingDocuments = item.referenced_document_ids.filter((id) => !docIds.has(id));

      const revisionChanged = Boolean(
        currentRevision && item.graph_revision && item.graph_revision !== currentRevision
      );
      const anyMissing =
        missingEntities.length > 0 || missingClaims.length > 0 || missingDocuments.length > 0;
      const isStale = revisionChanged || anyMissing;
      const canReopen = !(missingEntities.length > 0 && item.referenced_entity_ids.length === missingEntities.length);

      let reason = 'Up to date with active graph.';
      if (anyMissing) {
        reason = `Referenced knowledge unavailable (${missingEntities.length} entities, ${missingClaims.length} claims, ${missingDocuments.length} docs missing from active graph).`;
      } else if (revisionChanged) {
        reason = `Captured under historical graph revision ${item.graph_revision} (active: ${currentRevision}). Original snapshot preserved.`;
      }

      return { isStale, missingEntities, missingClaims, missingDocuments, canReopen, reason };
    },
    [entities, claims, documents, currentRevision]
  );

  const updateItemMeta = useCallback(
    (itemId: string, patch: Partial<SavedLibraryMetaRecord>) => {
      setMetaMap((prev) => {
        const nextEntry: SavedLibraryMetaRecord = {
          ...(prev[itemId] || {}),
          ...patch,
          updated_at: new Date().toISOString(),
        };
        void durableUpsertRecord(
          workspaceId,
          'user_annotation',
          itemId,
          nextEntry.title || itemId,
          nextEntry,
          currentRevision
        );
        return {
          ...prev,
          [itemId]: nextEntry,
        };
      });
    },
    [workspaceId, currentRevision]
  );

  const pinEvidenceItem = useCallback(
    (ev: Evidence, note?: string) => {
      const key = `evpin_${ev.id}`;
      setMetaMap((prev) => {
        const nextEntry: SavedLibraryMetaRecord = {
          ...(prev[key] || {}),
          pinned_evidence: true,
          evidence_snapshot: ev,
          analyst_notes: note ?? prev[key]?.analyst_notes ?? '',
          removed: false,
          updated_at: new Date().toISOString(),
        };
        void durableUpsertRecord(
          workspaceId,
          'user_annotation',
          key,
          `Pinned Evidence ${ev.id}`,
          nextEntry,
          currentRevision
        );
        return {
          ...prev,
          [key]: nextEntry,
        };
      });
    },
    [workspaceId, currentRevision]
  );

  const removeSavedItem = useCallback(
    (itemId: string, itemType: UnifiedSavedItemType) => {
      // Mark removed in meta AND delete underlying finding if applicable
      updateItemMeta(itemId, { removed: true });
      if (itemType === 'finding') {
        void durableDeleteRecord(workspaceId, 'saved_finding', itemId);
        try {
          const existing = readArray<SavedFinding>('noesis_saved_findings_v1');
          window.localStorage.setItem(
            'noesis_saved_findings_v1',
            JSON.stringify(existing.filter((f) => f.id !== itemId))
          );
          reloadExternalStores();
        } catch {
          // Ignore storage error
        }
      }
    },
    [updateItemMeta, reloadExternalStores, workspaceId]
  );

  return {
    items,
    storageError,
    checkItemStaleness,
    updateItemMeta,
    pinEvidenceItem,
    removeSavedItem,
    reloadExternalStores,
  };
}
