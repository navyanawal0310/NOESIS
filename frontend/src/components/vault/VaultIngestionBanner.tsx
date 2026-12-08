import React from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  FileText,
  Layers,
  Loader2,
  Network,
  ShieldCheck,
} from 'lucide-react';
import { IngestionJob } from '../../types';

interface VaultIngestionBannerProps {
  job: IngestionJob;
  onOpenGraph?: () => void;
  onOpenClaims?: () => void;
}

type StageId = 'document' | 'extraction' | 'validation' | 'graph';

function resolveStageState(
  statusUpper: string,
  stage: StageId
): 'done' | 'active' | 'pending' | 'failed' {
  if (statusUpper === 'FAILED') {
    return stage === 'document' ? 'done' : 'failed';
  }
  if (statusUpper === 'COMPLETED') {
    return 'done';
  }

  // Map actual backend states strictly without fabricating intermediate sub-states
  if (statusUpper === 'QUEUED' || statusUpper === 'PARSING' || statusUpper === 'CHUNKING') {
    return stage === 'document' ? 'active' : 'pending';
  }
  if (statusUpper === 'EXTRACTING' || statusUpper === 'PROCESSING' || statusUpper === 'RUNNING') {
    if (stage === 'document') return 'done';
    if (stage === 'extraction') return 'active';
    return 'pending';
  }
  if (statusUpper === 'VALIDATING') {
    if (stage === 'document' || stage === 'extraction') return 'done';
    if (stage === 'validation') return 'active';
    return 'pending';
  }
  if (statusUpper === 'INDEXING') {
    if (stage === 'graph') return 'active';
    return 'done';
  }

  return stage === 'document' ? 'active' : 'pending';
}

export const VaultIngestionBanner: React.FC<VaultIngestionBannerProps> = ({
  job,
  onOpenGraph,
  onOpenClaims,
}) => {
  const statusUpper = (job.status || 'QUEUED').toUpperCase();
  const isCompleted = statusUpper === 'COMPLETED';
  const isFailed = statusUpper === 'FAILED';
  const isRunning = !isCompleted && !isFailed;

  const stages: Array<{ id: StageId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'document', label: 'Document', icon: FileText },
    { id: 'extraction', label: 'Extraction', icon: Cpu },
    { id: 'validation', label: 'Validation', icon: ShieldCheck },
    { id: 'graph', label: 'Graph', icon: Network },
  ];

  // Distinguish fresh LLM inference vs cache hits only when reported by backend result
  const cacheInfo =
    job.result && typeof (job.result as any).cache_hits === 'number'
      ? `${(job.result as any).cache_hits} cached · ${(job.result as any).llm_calls ?? 0} model calls`
      : null;

  return (
    <div
      className={`border-b px-5 py-3.5 transition-colors ${
        isFailed
          ? 'border-[#D46A5E]/40 bg-[#261A19]'
          : isCompleted
          ? 'border-[#5E9E7C]/35 bg-[#18221D]'
          : 'border-[#D97757]/35 bg-[#1B1B19]'
      }`}
    >
      <div className="max-w-4xl mx-auto space-y-3">
        {/* Top Row: Real Stage Narrative + Status */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {isCompleted ? (
              <CheckCircle2 className="w-4 h-4 text-[#5E9E7C]" />
            ) : isFailed ? (
              <AlertCircle className="w-4 h-4 text-[#D46A5E]" />
            ) : (
              <Loader2 className="w-4 h-4 text-[#D97757] animate-spin" />
            )}
            <span className="text-[12.5px] font-medium text-[#F0EEE6]">
              {isCompleted
                ? 'Extraction & graph indexing completed'
                : isFailed
                ? 'Extraction failed'
                : `Ingestion in progress · ${job.status}`}
            </span>
            {typeof job.progress_percent === 'number' && job.progress_percent > 0 && !isFailed && (
              <span className="font-mono text-[11px] text-[#A6A59F]">
                ({Math.round(job.progress_percent)}%)
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-[#A6A59F]">
            {cacheInfo && (
              <span className="rounded border border-[#343430] bg-[#141413] px-2 py-0.5 text-[10.5px]">
                {cacheInfo}
              </span>
            )}
            <span className="font-mono text-[10.5px]">Job {job.job_id}</span>
          </div>
        </div>

        {/* 4-Stage Visual Pipeline: Document -> Extraction -> Validation -> Graph */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
          {stages.map((st, idx) => {
            const state = resolveStageState(statusUpper, st.id);
            const Icon = st.icon;
            return (
              <React.Fragment key={st.id}>
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
                    state === 'done'
                      ? 'border-[#5E9E7C]/60 bg-[#5E9E7C]/12 text-[#F0EEE6]'
                      : state === 'active'
                      ? 'border-[#D97757] bg-[#D97757]/15 text-[#F0EEE6]'
                      : state === 'failed'
                      ? 'border-[#D46A5E]/50 bg-[#D46A5E]/10 text-[#E07A7A]'
                      : 'border-[#343430] bg-[#141413] text-[#787771]'
                  }`}
                >
                  {state === 'active' ? (
                    <Loader2 className="w-3 h-3 text-[#D97757] animate-spin" />
                  ) : state === 'done' ? (
                    <CheckCircle2 className="w-3 h-3 text-[#5E9E7C]" />
                  ) : (
                    <Icon className="w-3 h-3" />
                  )}
                  <span>{st.label}</span>
                </div>
                {idx < stages.length - 1 && (
                  <ArrowRight className="w-3 h-3 text-[#787771]" />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Progress Bar (reflects actual backend progress_percent only) */}
        {isRunning && (
          <div className="w-full h-1 rounded-full bg-[#343430] overflow-hidden">
            <div
              className="h-full bg-[#D97757] transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(4, job.progress_percent || 0))}%` }}
            />
          </div>
        )}

        {/* Actual Telemetry Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11.5px]">
          <div className="flex flex-wrap items-center gap-4 text-[#A6A59F]">
            <span>
              Elapsed:{' '}
              <strong className="font-mono text-[#F0EEE6]">
                {(job.elapsed_time_seconds ?? 0).toFixed(1)}s
              </strong>
            </span>
            <span>
              Chunks:{' '}
              <strong className="font-mono text-[#F0EEE6]">
                {job.processed_chunks} / {job.total_chunks}
              </strong>
            </span>
            <span>
              Accepted:{' '}
              <strong className="font-mono text-[#5E9E7C]">{job.accepted_claims}</strong>
            </span>
            <span>
              Rejected:{' '}
              <strong className="font-mono text-[#A6A59F]">{job.rejected_claims}</strong>
            </span>
            <span>
              Evidence:{' '}
              <strong className="font-mono text-[#F0EEE6]">{job.evidence_records ?? 0}</strong>
            </span>
          </div>

          {isCompleted && (onOpenClaims || onOpenGraph) && (
            <div className="flex items-center gap-2">
              {onOpenClaims && (
                <button
                  type="button"
                  onClick={onOpenClaims}
                  className="inline-flex items-center gap-1 rounded-md border border-[#343430] bg-[#242422] px-2.5 py-1 text-[11px] text-[#F0EEE6] hover:border-[#D97757] transition-colors"
                >
                  <Layers className="w-3 h-3 text-[#D97757]" />
                  <span>View claims</span>
                </button>
              )}
              {onOpenGraph && (
                <button
                  type="button"
                  onClick={onOpenGraph}
                  className="inline-flex items-center gap-1 rounded-md bg-[#D97757] px-2.5 py-1 text-[11px] font-medium text-[#141413] hover:bg-[#E28F73] transition-colors"
                >
                  <Network className="w-3 h-3" />
                  <span>Open document graph</span>
                </button>
              )}
            </div>
          )}
        </div>

        {isFailed && job.error_message && (
          <div className="rounded-lg border border-[#D46A5E]/40 bg-[#141413]/80 px-3 py-2 text-[11.5px] text-[#E07A7A]">
            {job.error_message}
          </div>
        )}
      </div>
    </div>
  );
};
