import React, { useEffect, useState, useRef } from 'react';
import {
  FileText,
  Hash,
  Calendar,
  CheckCircle2,
  Search,
  ShieldCheck,
  Upload,
  Cpu,
  AlertCircle,
  Layers,
  Loader2,
} from 'lucide-react';
import { Document, IngestionJob, LLMStatus } from '../types';
import { api } from '../services/api';

interface SourceVaultProps {
  initialDocumentId?: string | null;
  llmStatus?: LLMStatus | null;
  onIngestionComplete?: (docId: string, result?: any) => void;
  onActiveJobChange?: (job: IngestionJob | null) => void;
}

export const SourceVault: React.FC<SourceVaultProps> = ({
  initialDocumentId,
  llmStatus,
  onIngestionComplete,
  onActiveJobChange,
}) => {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<Document | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [highlightOffsets, setHighlightOffsets] = useState<[number, number] | null>(null);
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Upload & Ingestion state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  // Active Job & Polling state
  const [activeJob, setActiveJob] = useState<IngestionJob | null>(null);
  const [ingesting, setIngesting] = useState<boolean>(false);
  const pollingTimer = useRef<any>(null);

  const stopPolling = () => {
    if (pollingTimer.current) {
      window.clearInterval(pollingTimer.current);
      pollingTimer.current = null;
    }
  };

  const startPolling = (jobId: string, docId: string) => {
    stopPolling();
    pollingTimer.current = window.setInterval(async () => {
      try {
        const job = await api.getJobStatus(jobId);
        setActiveJob(job);
        if (onActiveJobChange) onActiveJobChange(job);

        const statusUpper = job.status.toUpperCase();
        if (statusUpper === 'COMPLETED') {
          stopPolling();
          setIngesting(false);
          if (onActiveJobChange) onActiveJobChange(null);
          await fetchDocs();
          const doc = await api.getDocument(docId);
          setSelectedDoc(doc);
          if (onIngestionComplete) {
            onIngestionComplete(docId, job.result);
          }
        } else if (statusUpper === 'FAILED') {
          stopPolling();
          setIngesting(false);
          if (onActiveJobChange) onActiveJobChange(null);
        }
      } catch (err) {
        console.error('Error polling job status:', err);
      }
    }, 750);
  };

  const fetchDocs = () => {
    return api
      .getDocuments()
      .then((docs) => {
        setDocuments(docs);
        if (initialDocumentId) {
          const match = docs.find((d) => d.id === initialDocumentId);
          if (match) setSelectedDoc(match);
          else if (docs.length > 0 && !selectedDoc) setSelectedDoc(docs[0]);
        } else if (docs.length > 0 && !selectedDoc) {
          setSelectedDoc(docs[0]);
        }
      })
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchDocs();
  }, [initialDocumentId]);

  // Check document status and resume active polling on selection or page refresh
  useEffect(() => {
    if (!selectedDoc) {
      stopPolling();
      setActiveJob(null);
      setIngesting(false);
      return;
    }

    api
      .getDocumentStatus(selectedDoc.id)
      .then((statusResp) => {
        if (statusResp.job) {
          const job = statusResp.job;
          setActiveJob(job);
          const s = job.status.toUpperCase();
          if (s !== 'COMPLETED' && s !== 'FAILED') {
            setIngesting(true);
            startPolling(job.job_id, selectedDoc.id);
          }
        } else {
          if (!ingesting) {
            setActiveJob(null);
          }
        }
      })
      .catch((err) => console.debug('Status check failed:', err));

    return () => {
      stopPolling();
    };
  }, [selectedDoc?.id]);

  const processUpload = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    setUploadSuccess(null);

    try {
      const resp = await api.uploadDocument(file);
      setUploadSuccess(`Uploaded '${file.name}' (${resp.total_chars} chars, ${resp.total_pages} page(s)).`);
      await fetchDocs();
      const updatedDocs = await api.getDocuments();
      const match = updatedDocs.find((d) => d.id === resp.document_id);
      if (match) setSelectedDoc(match);
    } catch (err: any) {
      setUploadError(err.message || 'File upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processUpload(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processUpload(file);
  };

  const isJobActive = Boolean(
    activeJob && !['COMPLETED', 'FAILED'].includes(activeJob.status.toUpperCase())
  );

  const handleIngestDocument = async () => {
    if (!selectedDoc || isJobActive) return;
    setIngesting(true);
    setUploadError(null);

    try {
      const submitRes = await api.ingestDocument(selectedDoc.id);
      const initialJob: IngestionJob = {
        job_id: submitRes.job_id,
        document_id: selectedDoc.id,
        status: submitRes.status || 'QUEUED',
        progress_percent: submitRes.progress_percent || 0.0,
        total_chunks: 0,
        processed_chunks: 0,
        accepted_claims: 0,
        rejected_claims: 0,
        evidence_records: 0,
        elapsed_time_seconds: 0.0,
        created_at: new Date().toISOString(),
      };
      setActiveJob(initialJob);
      if (onActiveJobChange) onActiveJobChange(initialJob);
      startPolling(submitRes.job_id, selectedDoc.id);
    } catch (err: any) {
      setIngesting(false);
      const failedJob: IngestionJob = {
        job_id: 'error',
        document_id: selectedDoc.id,
        status: 'FAILED',
        progress_percent: 0.0,
        total_chunks: 0,
        processed_chunks: 0,
        accepted_claims: 0,
        rejected_claims: 0,
        error_message: err.message || 'Failed to submit ingestion job',
        created_at: new Date().toISOString(),
      };
      setActiveJob(failedJob);
      if (onActiveJobChange) onActiveJobChange(failedJob);
    }
  };

  const filteredDocs = documents.filter(
    (d) =>
      d.id.toLowerCase().includes(searchFilter.toLowerCase()) ||
      d.title.toLowerCase().includes(searchFilter.toLowerCase()) ||
      d.raw_text.toLowerCase().includes(searchFilter.toLowerCase())
  );

  const renderHighlightedText = (text: string, offsets: [number, number] | null) => {
    if (!offsets) return text;
    const [start, end] = offsets;
    if (start < 0 || end > text.length || start >= end) return text;

    const before = text.slice(0, start);
    const target = text.slice(start, end);
    const after = text.slice(end);

    return (
      <>
        {before}
        <mark className="bg-indigo-500/30 text-indigo-200 border-b-2 border-indigo-400 px-0.5 rounded font-medium">
          {target}
        </mark>
        {after}
      </>
    );
  };

  const isIngested =
    selectedDoc?.source_type === 'synthetic' ||
    selectedDoc?.metadata?.ingestion_status === 'ingested' ||
    activeJob?.status.toUpperCase() === 'COMPLETED';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-7xl mx-auto pb-12 font-sans">
      {/* Document Sidebar (4 cols) */}
      <div className="lg:col-span-4 space-y-4">
        {/* Drag & Drop Ingestion Upload Zone */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`bg-graphite-900 border rounded-xl p-4 space-y-3 transition-all ${
            isDragging
              ? 'border-indigo-400 bg-indigo-950/20 shadow-glow-indigo'
              : 'border-graphite-800'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-indigo-400 font-semibold font-mono flex items-center space-x-1.5">
              <Upload className="w-3.5 h-3.5" />
              <span>Ingest Source Document</span>
            </span>
            <span className="text-[10px] text-graphite-400 font-mono">PDF, TXT, MD</span>
          </div>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            accept=".pdf,.txt,.md,.markdown"
            className="hidden"
          />

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="w-full py-3 px-3 rounded-lg border border-dashed border-graphite-700 hover:border-indigo-500/60 bg-obsidian-950 text-slate-300 hover:text-white text-xs flex flex-col items-center justify-center space-y-1 transition-colors disabled:opacity-50"
          >
            <Upload className="w-4 h-4 text-indigo-400" />
            <span className="font-medium">
              {uploading ? 'Parsing & Hashing...' : 'Drag file or click to upload'}
            </span>
            <span className="text-[10px] text-graphite-500">Supports PyMuPDF & Markdown parsing</span>
          </button>

          {uploadSuccess && (
            <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono">
              {uploadSuccess}
            </div>
          )}

          {uploadError && (
            <div className="p-2.5 rounded-lg bg-coral-500/10 border border-coral-500/30 text-coral-300 text-xs font-mono flex items-start space-x-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-coral-400 shrink-0 mt-0.5" />
              <span>{uploadError}</span>
            </div>
          )}
        </div>

        {/* Document Vault List */}
        <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-4 shadow-xl space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-graphite-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Search vault documents..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="w-full bg-obsidian-950 border border-graphite-750 focus:border-indigo-500 rounded-lg pl-8 pr-3 py-1.5 text-slate-200 placeholder-graphite-500 focus:outline-none text-xs"
            />
          </div>

          <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
            {loading ? (
              <div className="p-6 text-center text-graphite-500 text-xs font-mono">Loading vault dossiers...</div>
            ) : filteredDocs.length === 0 ? (
              <div className="p-6 text-center text-graphite-500 text-xs">No documents found.</div>
            ) : (
              filteredDocs.map((doc) => {
                const isSelected = selectedDoc?.id === doc.id;
                const docIngested =
                  doc.source_type === 'synthetic' ||
                  doc.metadata?.ingestion_status === 'ingested';

                return (
                  <div
                    key={doc.id}
                    onClick={() => {
                      setSelectedDoc(doc);
                      setHighlightOffsets(null);
                    }}
                    className={`p-3 rounded-lg cursor-pointer transition-all border ${
                      isSelected
                        ? 'bg-indigo-600/15 border-indigo-500/40 text-white shadow-sm'
                        : 'bg-obsidian-950 hover:bg-graphite-850/60 border-graphite-800 text-graphite-300'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold font-mono text-indigo-400 text-xs">{doc.id}</span>
                      <div className="flex items-center space-x-1">
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.2 rounded bg-graphite-800 text-graphite-300 border border-graphite-700">
                          {doc.source_type}
                        </span>
                        {docIngested && (
                          <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-semibold">
                            Indexed
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="font-sans font-medium text-xs text-slate-200 line-clamp-2 leading-snug">
                      {doc.title}
                    </p>
                    <div className="flex items-center space-x-2 text-[10px] text-graphite-500 mt-2 font-mono">
                      <span>{doc.publication_date || '2023'}</span>
                      <span>•</span>
                      <span>{doc.raw_text.length} chars</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Document Reader (8 cols) */}
      <div className="lg:col-span-8 space-y-4">
        {selectedDoc ? (
          <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl space-y-5">
            {/* Header info */}
            <div>
              <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                <div className="flex items-center space-x-2 text-xs font-mono text-indigo-400">
                  <FileText className="w-4 h-4" />
                  <span>
                    {selectedDoc.source_type === 'synthetic'
                      ? 'SYNTHETIC BENCHMARK DOSSIER'
                      : 'RAW SOURCE ARTIFACT'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[10px] uppercase">
                    {selectedDoc.source_type}
                  </span>
                </div>

                {/* Extraction action button */}
                {!isIngested || isJobActive ? (
                  <button
                    onClick={handleIngestDocument}
                    disabled={isJobActive || !llmStatus?.available}
                    className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs transition-colors shadow-glow-indigo"
                  >
                    {isJobActive ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{activeJob?.status.toUpperCase()} ({Math.round(activeJob?.progress_percent || 0)}%)...</span>
                      </>
                    ) : (
                      <>
                        <Cpu className="w-3.5 h-3.5" />
                        <span>Extract & Ingest Claims</span>
                      </>
                    )}
                  </button>
                ) : (
                  <span className="flex items-center space-x-1.5 text-emerald-400 text-xs font-mono font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Claims Ingested into Graph</span>
                  </span>
                )}
              </div>

              <h2 className="text-lg font-bold text-white font-sans tracking-tight">
                {selectedDoc.title}
              </h2>

              <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-graphite-400 mt-2.5 pt-2.5 border-t border-graphite-800">
                <div className="flex items-center space-x-1">
                  <Hash className="w-3.5 h-3.5 text-graphite-500" />
                  <span>ID: <strong className="text-slate-200">{selectedDoc.id}</strong></span>
                </div>
                <div className="flex items-center space-x-1">
                  <Calendar className="w-3.5 h-3.5 text-graphite-500" />
                  <span>Date: {selectedDoc.publication_date || 'N/A'}</span>
                </div>
                <div className="flex items-center space-x-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Hash: {selectedDoc.content_hash.slice(0, 16)}...</span>
                </div>
                {selectedDoc.metadata?.total_pages && (
                  <div className="flex items-center space-x-1">
                    <Layers className="w-3.5 h-3.5 text-graphite-500" />
                    <span>Pages: {selectedDoc.metadata.total_pages}</span>
                  </div>
                )}
              </div>

              {/* Real-time Ingestion Processing Status Panel */}
              {activeJob && (
                <div className={`mt-4 p-4 rounded-xl border font-mono text-xs space-y-3 ${
                  activeJob.status.toUpperCase() === 'FAILED'
                    ? 'bg-coral-950/20 border-coral-500/40 text-coral-300'
                    : activeJob.status.toUpperCase() === 'COMPLETED'
                    ? 'bg-emerald-950/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-obsidian-950 border-indigo-500/30 text-slate-200'
                }`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      {activeJob.status.toUpperCase() === 'COMPLETED' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : activeJob.status.toUpperCase() === 'FAILED' ? (
                        <AlertCircle className="w-4 h-4 text-coral-400" />
                      ) : (
                        <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />
                      )}
                      <span className="font-bold uppercase tracking-wider text-xs">
                        {activeJob.status.toUpperCase()}
                      </span>
                      <span className="text-[11px] text-graphite-400">
                        ({Math.round(activeJob.progress_percent)}%)
                      </span>
                    </div>
                    <span className="text-[10px] text-graphite-400">
                      Job: {activeJob.job_id}
                    </span>
                  </div>

                  {/* Progress bar */}
                  <div className="w-full bg-graphite-800 h-1.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        activeJob.status.toUpperCase() === 'FAILED'
                          ? 'bg-coral-500'
                          : activeJob.status.toUpperCase() === 'COMPLETED'
                          ? 'bg-emerald-500'
                          : 'bg-indigo-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, activeJob.progress_percent))}%` }}
                    />
                  </div>

                  {/* Live Metrics Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 border-t border-graphite-800 text-[11px]">
                    <div>
                      <span className="text-graphite-400 block text-[10px]">Elapsed</span>
                      <span className="font-semibold text-slate-200">{activeJob.elapsed_time_seconds ?? 0}s</span>
                    </div>
                    <div>
                      <span className="text-graphite-400 block text-[10px]">Chunks</span>
                      <span className="font-semibold text-slate-200">{activeJob.processed_chunks} / {activeJob.total_chunks}</span>
                    </div>
                    <div>
                      <span className="text-graphite-400 block text-[10px]">Accepted</span>
                      <span className="font-semibold text-emerald-400">{activeJob.accepted_claims}</span>
                    </div>
                    <div>
                      <span className="text-graphite-400 block text-[10px]">Rejected</span>
                      <span className="font-semibold text-slate-300">{activeJob.rejected_claims}</span>
                    </div>
                    <div>
                      <span className="text-graphite-400 block text-[10px]">Evidence</span>
                      <span className="font-semibold text-slate-200">{activeJob.evidence_records ?? 0}</span>
                    </div>
                  </div>

                  {/* Terminal success summary */}
                  {activeJob.status.toUpperCase() === 'COMPLETED' && (
                    <div className="text-xs text-emerald-400 pt-1">
                      ✓ Ingested successfully: {activeJob.total_chunks} chunk(s) processed in {activeJob.elapsed_time_seconds ?? 0}s. {activeJob.accepted_claims} claims accepted, {activeJob.evidence_records ?? 0} evidence records created.
                    </div>
                  )}

                  {/* Terminal failure summary */}
                  {activeJob.status.toUpperCase() === 'FAILED' && (
                    <div className="text-xs text-coral-400 pt-1">
                      ✗ Ingestion failed: {activeJob.error_message || 'Pipeline execution failed'}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Document Text Viewer */}
            <div className="bg-obsidian-950 border border-graphite-800 rounded-xl p-5 font-mono text-xs text-slate-200 leading-relaxed whitespace-pre-wrap selection:bg-indigo-500/30 max-h-[500px] overflow-y-auto">
              {renderHighlightedText(selectedDoc.raw_text, highlightOffsets)}
            </div>

            {/* Quotation Verification Footnote */}
            <div className="p-3 bg-obsidian-950 rounded-xl border border-graphite-800 flex items-start space-x-2.5 text-xs text-graphite-400">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-slate-200 font-medium">Lexical Grounding & Text Provenance</p>
                <p className="mt-0.5 text-graphite-400 leading-relaxed">
                  Evidence quotations mapped to {selectedDoc.id} are verified at exact character offsets against this source text. Quotation matching verifies lexical presence in the document; it does not establish semantic entailment or factual truth.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-12 text-center text-graphite-500 text-xs">
            Select a document from the vault to inspect its source text and provenance records.
          </div>
        )}
      </div>
    </div>
  );
};
