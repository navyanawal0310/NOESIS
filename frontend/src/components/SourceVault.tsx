import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Claim,
  Document,
  Entity,
  Evidence,
  IngestionJob,
  LLMStatus,
} from '../types';
import { api } from '../services/api';
import {
  SEEDED_CLAIMS,
  SEEDED_DOCUMENTS,
  SEEDED_ENTITIES,
  SEEDED_EVIDENCE,
} from '../services/seededData';
import { VaultHeader, VaultStatusFilter } from './vault/VaultHeader';
import {
  VaultFileTypeFilter,
  VaultLibrary,
  VaultOriginFilter,
  VaultSortField,
} from './vault/VaultLibrary';
import { ReaderModeTab, VaultDocumentReader } from './vault/VaultDocumentReader';
import { VaultInspector } from './vault/VaultInspector';
import { VaultUploadDrawer } from './vault/VaultUploadDrawer';
import {
  computeDocumentIntelligence,
  deriveDocumentStatus,
  formatFileExtension,
  isSyntheticDocument,
  ValidatedEvidenceSpan,
} from './vault/vaultUtils';

interface SourceVaultProps {
  initialDocumentId?: string | null;
  llmStatus?: LLMStatus | null;
  onIngestionComplete?: (docId: string, result?: any) => void;
  onActiveJobChange?: (job: IngestionJob | null) => void;
  onSelectedDocumentChange?: (docId: string) => void;
  onSelectClaim?: (claim: Claim) => void;
  onNavigateToAtlas?: (opts: { entityId?: string; claimId?: string }) => void;
  onNavigateToInvestigation?: (opts: { entity?: Entity; claim?: Claim }) => void;
  onNavigateToStressLab?: () => void;
  onNavigateToRadar?: () => void;
}

const SESSION_DOC_STORAGE_KEY = 'noesis_vault_selected_doc_id';

export const SourceVault: React.FC<SourceVaultProps> = ({
  initialDocumentId,
  llmStatus,
  onIngestionComplete,
  onActiveJobChange,
  onSelectedDocumentChange,
  onSelectClaim: onOpenEvidenceDrawer,
  onNavigateToAtlas,
  onNavigateToInvestigation,
  onNavigateToStressLab,
  onNavigateToRadar,
}) => {
  // Core corpus state
  const [documents, setDocuments] = useState<Document[]>([]);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [evidenceList, setEvidenceList] = useState<Evidence[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Selected document & contextual inspection state
  const [selectedDocId, setSelectedDocId] = useState<string | null>(() => {
    if (initialDocumentId) return initialDocumentId;
    if (typeof window !== 'undefined') {
      return window.sessionStorage.getItem(SESSION_DOC_STORAGE_KEY);
    }
    return null;
  });
  const [readerTab, setReaderTab] = useState<ReaderModeTab>('document');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(null);
  const [selectedClaim, setSelectedClaim] = useState<Claim | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<Entity | null>(null);

  // Workspace panel layout state (auto-adjusts gracefully on narrow screens)
  const [showLibrary, setShowLibrary] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [showInspector, setShowInspector] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1100 : true
  );
  const [showUploadDrawer, setShowUploadDrawer] = useState<boolean>(false);

  // Search, Filter & Sort state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<VaultStatusFilter>('all');
  const [fileTypeFilter, setFileTypeFilter] = useState<VaultFileTypeFilter>('all');
  const [originFilter, setOriginFilter] = useState<VaultOriginFilter>('all');
  const [sortBy, setSortBy] = useState<VaultSortField>('title');

  // Asynchronous ingestion & polling state
  const [activeJob, setActiveJob] = useState<IngestionJob | null>(null);
  const pollingTimer = useRef<number | null>(null);

  // Keep latest parent callbacks in refs so polling effects do not tear down on parent re-renders
  const onIngestionCompleteRef = useRef(onIngestionComplete);
  const onActiveJobChangeRef = useRef(onActiveJobChange);
  const onSelectedDocumentChangeRef = useRef(onSelectedDocumentChange);
  useEffect(() => {
    onIngestionCompleteRef.current = onIngestionComplete;
    onActiveJobChangeRef.current = onActiveJobChange;
    onSelectedDocumentChangeRef.current = onSelectedDocumentChange;
  }, [onIngestionComplete, onActiveJobChange, onSelectedDocumentChange]);

  const stopPolling = useCallback(() => {
    if (pollingTimer.current !== null) {
      window.clearInterval(pollingTimer.current);
      pollingTimer.current = null;
    }
  }, []);

  const loadCorpus = useCallback(async () => {
    try {
      const [docs, ents, clms, evs] = await Promise.all([
        api.getDocuments().catch(() => SEEDED_DOCUMENTS as Document[]),
        api.getEntities().catch(() => SEEDED_ENTITIES as Entity[]),
        api.getClaims().catch(() => SEEDED_CLAIMS as Claim[]),
        api.getAllEvidence().catch(() => SEEDED_EVIDENCE as Evidence[]),
      ]);

      // Also fetch evidence records for any live claims missing from seeded evidence
      const knownClaimEvIds = new Set(evs.map((e) => e.claim_id));
      const missingClaimIds = clms
        .filter((c) => !knownClaimEvIds.has(c.id))
        .map((c) => c.id)
        .slice(0, 40);

      let mergedEvidence = evs;
      if (missingClaimIds.length > 0) {
        const fetchedArrays = await Promise.all(
          missingClaimIds.map((cid) => api.getClaimEvidence(cid).catch(() => []))
        );
        const extraEv = fetchedArrays.flat();
        if (extraEv.length > 0) {
          const evMap = new Map<string, Evidence>(evs.map((e) => [e.id, e]));
          extraEv.forEach((e) => evMap.set(e.id, e));
          mergedEvidence = Array.from(evMap.values());
        }
      }

      setDocuments(docs);
      setEntities(ents);
      setClaims(clms);
      setEvidenceList(mergedEvidence);

      setSelectedDocId((prevId) => {
        if (initialDocumentId && docs.some((d) => d.id === initialDocumentId)) {
          return initialDocumentId;
        }
        if (prevId && docs.some((d) => d.id === prevId)) {
          return prevId;
        }
        return docs[0]?.id ?? null;
      });
    } catch (err) {
      console.error('Error loading Source Vault corpus:', err);
    } finally {
      setLoading(false);
    }
  }, [initialDocumentId]);

  useEffect(() => {
    void loadCorpus();
  }, [loadCorpus]);

  useEffect(() => {
    if (initialDocumentId) {
      setSelectedDocId(initialDocumentId);
    }
  }, [initialDocumentId]);

  useEffect(() => {
    if (!selectedDocId) return;
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(SESSION_DOC_STORAGE_KEY, selectedDocId);
    }
    onSelectedDocumentChangeRef.current?.(selectedDocId);
  }, [selectedDocId]);

  const startPolling = useCallback(
    (jobId: string, docId: string) => {
      stopPolling();
      pollingTimer.current = window.setInterval(async () => {
        try {
          const job = await api.getJobStatus(jobId);
          setActiveJob(job);
          onActiveJobChangeRef.current?.(job);

          const statusUpper = job.status.toUpperCase();
          if (statusUpper === 'COMPLETED') {
            stopPolling();
            onActiveJobChangeRef.current?.(null);
            await loadCorpus();
            onIngestionCompleteRef.current?.(docId, job.result);
          } else if (statusUpper === 'FAILED') {
            stopPolling();
            onActiveJobChangeRef.current?.(null);
            await loadCorpus();
          }
        } catch (err) {
          console.error('Error polling ingestion job:', err);
        }
      }, 800);
    },
    [loadCorpus, stopPolling]
  );

  // Resume active polling or inspect stored job status when switching documents or refreshing
  useEffect(() => {
    if (!selectedDocId) {
      stopPolling();
      setActiveJob(null);
      return;
    }

    let cancelled = false;
    api
      .getDocumentStatus(selectedDocId)
      .then((statusResp) => {
        if (cancelled) return;
        if (statusResp.job) {
          const job = statusResp.job;
          setActiveJob(job);
          const s = job.status.toUpperCase();
          if (!['COMPLETED', 'FAILED'].includes(s)) {
            onActiveJobChangeRef.current?.(job);
            startPolling(job.job_id, selectedDocId);
          }
        } else {
          setActiveJob((prev) => (prev?.document_id === selectedDocId ? prev : null));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setActiveJob((prev) => (prev?.document_id === selectedDocId ? prev : null));
        }
      });

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [selectedDocId, startPolling, stopPolling]);

  // Cleanup polling on unmount
  useEffect(() => {
    return () => stopPolling();
  }, [stopPolling]);

  const selectedDoc = useMemo(
    () => documents.find((d) => d.id === selectedDocId) || null,
    [documents, selectedDocId]
  );

  const entityMap = useMemo(
    () => new Map<string, Entity>(entities.map((e) => [e.id, e])),
    [entities]
  );

  // Claim counts per document
  const claimCountByDoc = useMemo(() => {
    const docClaimsMap = new Map<string, Set<string>>();
    for (const ev of evidenceList) {
      if (!docClaimsMap.has(ev.document_id)) {
        docClaimsMap.set(ev.document_id, new Set());
      }
      docClaimsMap.get(ev.document_id)!.add(ev.claim_id);
    }
    const counts = new Map<string, number>();
    docClaimsMap.forEach((set, docId) => counts.set(docId, set.size));
    return counts;
  }, [evidenceList]);

  // Status counts for header filter pills
  const statusCounts = useMemo(() => {
    let indexed = 0;
    let processing = 0;
    let failed = 0;
    for (const d of documents) {
      const st = deriveDocumentStatus(d, activeJob);
      if (st === 'indexed') indexed++;
      else if (st === 'processing') processing++;
      else if (st === 'failed') failed++;
    }
    return {
      all: documents.length,
      indexed,
      processing,
      failed,
    };
  }, [documents, activeJob]);

  // Filtered and sorted library documents
  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = documents.filter((doc) => {
      if (q && !doc.title.toLowerCase().includes(q) && !doc.id.toLowerCase().includes(q)) {
        return false;
      }

      const st = deriveDocumentStatus(doc, activeJob);
      if (statusFilter !== 'all' && st !== statusFilter) return false;

      const synthetic = isSyntheticDocument(doc);
      if (originFilter === 'synthetic' && !synthetic) return false;
      if (originFilter === 'real' && synthetic) return false;

      if (fileTypeFilter !== 'all') {
        const ext = formatFileExtension(doc).toLowerCase();
        if (fileTypeFilter === 'synthetic' && !synthetic) return false;
        if (fileTypeFilter !== 'synthetic' && ext !== fileTypeFilter) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'claims') {
        return (claimCountByDoc.get(b.id) ?? 0) - (claimCountByDoc.get(a.id) ?? 0);
      }
      if (sortBy === 'date') {
        return (b.publication_date || '').localeCompare(a.publication_date || '');
      }
      return a.title.localeCompare(b.title);
    });
  }, [
    documents,
    searchQuery,
    statusFilter,
    originFilter,
    fileTypeFilter,
    sortBy,
    activeJob,
    claimCountByDoc,
  ]);

  // Computed intelligence summary for selected document
  const selectedIntelligence = useMemo(() => {
    if (!selectedDoc) return null;
    return computeDocumentIntelligence(
      selectedDoc,
      documents,
      entities,
      claims,
      evidenceList
    );
  }, [selectedDoc, documents, entities, claims, evidenceList]);

  const handleSelectDocument = useCallback((doc: Document) => {
    setSelectedDocId(doc.id);
    setSelectedEvidenceId(null);
    setSelectedClaim(null);
    setSelectedEntity(null);
  }, []);

  const handleTriggerExtract = useCallback(
    async (targetDocId?: string) => {
      const docId = targetDocId || selectedDoc?.id;
      if (!docId) return;

      try {
        const submitRes = await api.ingestDocument(docId);
        const initialJob: IngestionJob = {
          job_id: submitRes.job_id,
          document_id: docId,
          status: submitRes.status || 'QUEUED',
          progress_percent: submitRes.progress_percent || 0,
          total_chunks: 0,
          processed_chunks: 0,
          accepted_claims: 0,
          rejected_claims: 0,
          evidence_records: 0,
          elapsed_time_seconds: 0,
          created_at: new Date().toISOString(),
        };
        setActiveJob(initialJob);
        onActiveJobChangeRef.current?.(initialJob);
        startPolling(submitRes.job_id, docId);
      } catch (err: any) {
        const failedJob: IngestionJob = {
          job_id: 'submission_error',
          document_id: docId,
          status: 'FAILED',
          progress_percent: 0,
          total_chunks: 0,
          processed_chunks: 0,
          accepted_claims: 0,
          rejected_claims: 0,
          error_message: err?.message || 'Failed to submit extraction job',
          created_at: new Date().toISOString(),
        };
        setActiveJob(failedJob);
        onActiveJobChangeRef.current?.(failedJob);
      }
    },
    [selectedDoc?.id, startPolling]
  );

  const handleSelectEvidenceSpan = useCallback((span: ValidatedEvidenceSpan) => {
    setSelectedEvidenceId(span.evidence.id);
    setSelectedEntity(null);
    setSelectedClaim(span.claim);
    setShowInspector(true);
  }, []);

  const handleSelectClaim = useCallback((claim: Claim | null) => {
    setSelectedClaim(claim);
    setSelectedEntity(null);
    if (claim && selectedIntelligence) {
      const match = selectedIntelligence.validatedSpans.find(
        (s) => s.claim?.id === claim.id
      );
      setSelectedEvidenceId(match ? match.evidence.id : null);
      setShowInspector(true);
    }
  }, [selectedIntelligence]);

  const handleSelectEntity = useCallback((entity: Entity | null) => {
    setSelectedEntity(entity);
    setSelectedClaim(null);
    if (entity) {
      setShowInspector(true);
    }
  }, []);

  const isExpandedReading = !showLibrary && !showInspector;
  const handleToggleExpandedReading = useCallback(() => {
    if (isExpandedReading) {
      setShowLibrary(true);
      setShowInspector(true);
    } else {
      setShowLibrary(false);
      setShowInspector(false);
    }
  }, [isExpandedReading]);

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-[#141413] text-[#F0EEE6] font-sans">
      {/* Compact Workspace Header & Filters */}
      <VaultHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        statusCounts={statusCounts}
        showLibrary={showLibrary}
        onToggleLibrary={() => setShowLibrary((v) => !v)}
        showInspector={showInspector}
        onToggleInspector={() => setShowInspector((v) => !v)}
        showUploadDrawer={showUploadDrawer}
        onToggleUploadDrawer={() => setShowUploadDrawer((v) => !v)}
      />

      {/* Expandable Upload Area (disappears when closed) */}
      <VaultUploadDrawer
        isOpen={showUploadDrawer}
        onClose={() => setShowUploadDrawer(false)}
        llmAvailable={Boolean(llmStatus?.available)}
        onDocumentsUploaded={async (lastDocId) => {
          await loadCorpus();
          setSelectedDocId(lastDocId);
          setReaderTab('document');
        }}
        onSelectUploadedAndIngest={(docId) => {
          setSelectedDocId(docId);
          setShowUploadDrawer(false);
          void handleTriggerExtract(docId);
        }}
      />

      {/* Three-Panel Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {showLibrary && (
          <VaultLibrary
            documents={filteredDocuments}
            selectedDocId={selectedDocId}
            onSelectDocument={handleSelectDocument}
            claimCountByDoc={claimCountByDoc}
            activeJob={activeJob}
            loading={loading}
            fileTypeFilter={fileTypeFilter}
            onFileTypeFilterChange={setFileTypeFilter}
            originFilter={originFilter}
            onOriginFilterChange={setOriginFilter}
            sortBy={sortBy}
            onSortByChange={setSortBy}
          />
        )}

        <VaultDocumentReader
          document={selectedDoc}
          intelligence={selectedIntelligence}
          entityMap={entityMap}
          activeJob={activeJob}
          llmStatus={llmStatus}
          activeTab={readerTab}
          onTabChange={setReaderTab}
          selectedEvidenceId={selectedEvidenceId}
          selectedClaimId={selectedClaim?.id || null}
          selectedEntityId={selectedEntity?.id || null}
          onSelectEvidenceSpan={handleSelectEvidenceSpan}
          onSelectClaim={handleSelectClaim}
          onSelectEntity={handleSelectEntity}
          onTriggerExtract={() => void handleTriggerExtract()}
          isExpandedReading={isExpandedReading}
          onToggleExpandedReading={handleToggleExpandedReading}
          onOpenEvidenceDrawer={(clm) => onOpenEvidenceDrawer?.(clm)}
          onOpenInAtlas={(opts) => onNavigateToAtlas?.(opts)}
        />

        {showInspector && (
          <VaultInspector
            document={selectedDoc}
            intelligence={selectedIntelligence}
            entityMap={entityMap}
            selectedEntity={selectedEntity}
            selectedClaim={selectedClaim}
            onSelectEntity={handleSelectEntity}
            onSelectClaim={handleSelectClaim}
            onSelectEvidenceSpan={(sp) => {
              handleSelectEvidenceSpan(sp);
              setReaderTab('document');
            }}
            onSelectRelatedDocument={(doc) => {
              handleSelectDocument(doc);
              setReaderTab('document');
            }}
            onViewInAtlas={(opts) => onNavigateToAtlas?.(opts)}
            onInvestigate={(opts) => onNavigateToInvestigation?.(opts)}
            onInspectEvidenceDrawer={(clm) => onOpenEvidenceDrawer?.(clm)}
            onTestSourceInStressLab={() => onNavigateToStressLab?.()}
            onViewConflictsInRadar={() => onNavigateToRadar?.()}
          />
        )}
      </div>
    </div>
  );
};

export default SourceVault;
