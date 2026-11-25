import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  FileText,
  HelpCircle,
  Play,
  Quote,
  ShieldAlert,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import {
  Claim,
  Entity,
  GroundedAnswer,
  ReasoningResult,
  StructuredQueryPlan,
} from '../../types';

interface ContextualInspectorProps {
  selectedEntity: Entity | null;
  selectedClaim: Claim | null;
  groundedAnswer: GroundedAnswer | null;
  structuredResult: ReasoningResult | null;
  activePlan: StructuredQueryPlan | null;
  connectedEntities: Array<{
    entity: Entity;
    predicate: string;
    direction: 'outgoing' | 'incoming';
    claim: Claim;
  }>;
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  onStartCinematic?: () => void;
  onClose: () => void;
}

export const ContextualInspector: React.FC<ContextualInspectorProps> = ({
  selectedEntity,
  selectedClaim,
  groundedAnswer,
  structuredResult,
  activePlan,
  connectedEntities,
  onSelectEntity,
  onSelectClaim,
  onSelectDocument,
  onStartCinematic,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'claims' | 'sources'>('overview');
  const [showPlanJson, setShowPlanJson] = useState<boolean>(false);

  // If a specific claim is selected directly
  if (selectedClaim && !selectedEntity) {
    return (
      <div className="h-full flex flex-col bg-[#111113] border-l border-[#27272A] text-slate-200 select-none overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-[#27272A] flex items-start justify-between">
          <div className="space-y-1 pr-2">
            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#18181B] text-[#2DD4BF] border border-[#27272A]">
              RELATIONSHIP CLAIM
            </span>
            <h2 className="text-[15px] font-semibold text-[#FAFAFA] tracking-tight">
              {selectedClaim.predicate}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors"
            title="Close inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Claim Details Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 font-sans text-xs">
          {/* Relational Triplet */}
          <div className="p-3 rounded-lg bg-[#09090B] border border-[#27272A] space-y-2">
            <div className="text-[10px] font-mono text-[#71717A] uppercase">Relational Triplet</div>
            <div className="flex flex-col space-y-1 font-mono text-xs">
              <span className="text-[#A1A1AA] truncate">
                Subject: <strong className="text-[#FAFAFA]">{selectedClaim.subject_id}</strong>
              </span>
              <span className="text-[#2DD4BF] truncate">
                Predicate: <strong>{selectedClaim.predicate}</strong>
              </span>
              <span className="text-[#A1A1AA] truncate">
                Object: <strong className="text-[#FAFAFA]">{selectedClaim.object_id}</strong>
              </span>
            </div>
            <div className="flex items-center space-x-2 pt-1 border-t border-[#27272A]">
              <span className={`px-2 py-0.5 rounded text-[10px] font-mono ${selectedClaim.polarity === 'negated' ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}`}>
                {selectedClaim.polarity.toUpperCase()}
              </span>
              <span className="text-[11px] font-mono text-[#71717A]">
                Confidence: {(selectedClaim.confidence * 100).toFixed(0)}%
              </span>
            </div>
          </div>

          {/* Evidence Identifiers */}
          {selectedClaim.evidence_ids && selectedClaim.evidence_ids.length > 0 && (
            <div className="space-y-2">
              <span className="text-[11px] font-mono text-[#71717A] uppercase block">
                Evidence Identifiers ({selectedClaim.evidence_ids.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {selectedClaim.evidence_ids.map((evId, i) => (
                  <span
                    key={i}
                    className="px-2 py-1 rounded bg-[#09090B] border border-[#27272A] text-[#2DD4BF] font-mono text-[11px] flex items-center space-x-1"
                  >
                    <FileText className="w-3 h-3 text-[#71717A]" />
                    <span>{evId}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Temporal Scope */}
          {selectedClaim.temporal_scope && (
            <div className="p-2.5 rounded-lg bg-[#09090B] border border-[#27272A] flex justify-between text-xs font-mono">
              <span className="text-[#71717A]">Temporal Scope:</span>
              <span className="text-[#FAFAFA]">{selectedClaim.temporal_scope}</span>
            </div>
          )}

          {/* Disputed Contradiction status */}
          {selectedClaim.contradiction_ids && selectedClaim.contradiction_ids.length > 0 && (
            <div className="p-3 rounded-lg bg-red-950/20 border border-red-500/30 text-xs space-y-1">
              <div className="flex items-center space-x-1.5 text-red-400 font-bold font-mono">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>DIRECT CONTRADICTION FLAGGED</span>
              </div>
              <p className="text-red-200/80 text-[11px]">
                Contested by {selectedClaim.contradiction_ids.length} opposing claim(s).
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  // If an entity is selected
  if (selectedEntity) {
    const isOrganization = selectedEntity.type === 'ORGANIZATION';
    const isPerson = selectedEntity.type === 'PERSON';
    const isTech = selectedEntity.type === 'TECHNOLOGY';
    const isProject = selectedEntity.type === 'PROJECT';

    return (
      <div className="h-full flex flex-col bg-[#111113] border-l border-[#27272A] text-slate-200 select-none overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-[#27272A] flex items-start justify-between">
          <div className="space-y-1 pr-2">
            <span
              className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${
                isPerson
                  ? 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                  : isOrganization
                  ? 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                  : isProject
                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                  : isTech
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20'
              }`}
            >
              {selectedEntity.type}
            </span>
            <h2 className="text-[16px] font-semibold text-[#FAFAFA] tracking-tight">
              {selectedEntity.canonical_name}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors"
            title="Close inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-[#27272A] text-xs font-medium">
          <button
            onClick={() => setActiveTab('overview')}
            className={`flex-1 py-2 text-center transition-colors border-b-2 ${
              activeTab === 'overview'
                ? 'border-[#2DD4BF] text-[#FAFAFA]'
                : 'border-transparent text-[#71717A] hover:text-[#A1A1AA]'
            }`}
          >
            Overview
          </button>
          <button
            onClick={() => setActiveTab('claims')}
            className={`flex-1 py-2 text-center transition-colors border-b-2 ${
              activeTab === 'claims'
                ? 'border-[#2DD4BF] text-[#FAFAFA]'
                : 'border-transparent text-[#71717A] hover:text-[#A1A1AA]'
            }`}
          >
            Claims ({connectedEntities.length})
          </button>
          <button
            onClick={() => setActiveTab('sources')}
            className={`flex-1 py-2 text-center transition-colors border-b-2 ${
              activeTab === 'sources'
                ? 'border-[#2DD4BF] text-[#FAFAFA]'
                : 'border-transparent text-[#71717A] hover:text-[#A1A1AA]'
            }`}
          >
            Sources
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 font-sans text-xs">
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* Entity Telemetry Metadata */}
              <div className="p-3 rounded-lg bg-[#09090B] border border-[#27272A] space-y-1.5 font-mono text-[11px]">
                <div className="flex justify-between text-[#A1A1AA]">
                  <span>System ID:</span>
                  <span className="text-[#FAFAFA]">{selectedEntity.id}</span>
                </div>
                <div className="flex justify-between text-[#A1A1AA]">
                  <span>Entity Type:</span>
                  <span className="text-[#2DD4BF]">{selectedEntity.type}</span>
                </div>
                {selectedEntity.aliases && selectedEntity.aliases.length > 0 && (
                  <div className="pt-1.5 border-t border-[#27272A] text-[#A1A1AA]">
                    <span className="block mb-1">Aliases:</span>
                    <div className="flex flex-wrap gap-1">
                      {selectedEntity.aliases.map((al, idx) => (
                        <span
                          key={idx}
                          className="px-1.5 py-0.5 rounded bg-[#18181B] border border-[#27272A] text-[#FAFAFA]"
                        >
                          {al}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Connected Entities List */}
              <div className="space-y-2">
                <span className="text-[11px] font-mono text-[#71717A] uppercase block">
                  Connected Entities ({connectedEntities.length})
                </span>
                <div className="space-y-1.5">
                  {connectedEntities.map((conn, idx) => (
                    <button
                      key={idx}
                      onClick={() => onSelectEntity(conn.entity)}
                      className="w-full flex items-center justify-between p-2.5 rounded-lg bg-[#09090B] hover:bg-[#18181B] border border-[#27272A] hover:border-[#3F3F46] transition-colors text-left group"
                    >
                      <div className="flex items-center space-x-2 truncate">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#2DD4BF] flex-shrink-0" />
                        <span className="text-xs text-[#FAFAFA] group-hover:text-[#2DD4BF] truncate">
                          {conn.entity.canonical_name}
                        </span>
                      </div>
                      <div className="flex items-center space-x-1 text-[10px] font-mono text-[#71717A] flex-shrink-0">
                        <span>{conn.predicate}</span>
                        <ChevronRight className="w-3 h-3 group-hover:text-[#FAFAFA]" />
                      </div>
                    </button>
                  ))}
                  {connectedEntities.length === 0 && (
                    <div className="p-3 text-center text-xs text-[#71717A] italic">
                      Zero direct relationship edges linked.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'claims' && (
            <div className="space-y-2">
              <span className="text-[11px] font-mono text-[#71717A] uppercase block">
                Relational Claims ({connectedEntities.length})
              </span>
              <div className="space-y-2">
                {connectedEntities.map((conn, idx) => (
                  <button
                    key={idx}
                    onClick={() => onSelectClaim(conn.claim)}
                    className="w-full text-left p-3 rounded-lg bg-[#09090B] hover:bg-[#18181B] border border-[#27272A] hover:border-[#3F3F46] transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="text-[#2DD4BF] font-semibold">{conn.claim.predicate}</span>
                      <span className="text-[#71717A]">
                        {(conn.claim.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="text-xs text-[#FAFAFA] truncate">
                      {conn.direction === 'outgoing' ? '→ ' : '← '}
                      {conn.entity.canonical_name}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'sources' && (
            <div className="space-y-2">
              <span className="text-[11px] font-mono text-[#71717A] uppercase block">
                Evidence References
              </span>
              <div className="space-y-1.5">
                {Array.from(
                  new Set(
                    connectedEntities.flatMap((c) => c.claim.evidence_ids || [])
                  )
                ).map((evId) => (
                  <div
                    key={evId}
                    className="w-full flex items-center justify-between p-2.5 rounded-lg bg-[#09090B] border border-[#27272A] text-xs font-mono text-[#2DD4BF]"
                  >
                    <div className="flex items-center space-x-2">
                      <FileText className="w-3.5 h-3.5 text-[#71717A]" />
                      <span>{evId}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // If Investigation Query Result is available
  if (groundedAnswer || structuredResult) {
    const isSuccess =
      groundedAnswer?.status_code === 'SUCCESS' ||
      groundedAnswer?.status === 'success' ||
      structuredResult?.status === 'success';

    return (
      <div className="h-full flex flex-col bg-[#111113] border-l border-[#27272A] text-slate-200 select-none overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-[#27272A] flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Sparkles className="w-4 h-4 text-[#2DD4BF]" />
            <h2 className="text-[14px] font-semibold text-[#FAFAFA] tracking-tight">
              Investigation Result
            </h2>
          </div>
          <div className="flex items-center space-x-1.5">
            {onStartCinematic && isSuccess && (
              <button
                onClick={onStartCinematic}
                className="flex items-center space-x-1 px-2.5 py-1 rounded bg-[#2DD4BF]/10 text-[#2DD4BF] border border-[#2DD4BF]/30 hover:bg-[#2DD4BF]/20 text-xs font-mono font-medium transition-colors"
                title="Play cinematic walkthrough"
              >
                <Play className="w-3 h-3" />
                <span>Cinematic</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors"
              title="Close inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Result Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 font-sans text-xs">
          {/* Status Badge & Score */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-[#09090B] border border-[#27272A]">
            <span
              className={`flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-mono font-medium ${
                isSuccess
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
              }`}
            >
              {isSuccess ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
              <span>{groundedAnswer?.status_code || structuredResult?.status?.toUpperCase()}</span>
            </span>
            <span className="font-mono text-xs text-[#A1A1AA]">
              Support: {(((groundedAnswer?.confidence ?? structuredResult?.confidence) || 0) * 100).toFixed(0)}%
            </span>
          </div>

          {/* Synthesized Conclusion */}
          <div className="p-3.5 rounded-lg bg-[#09090B] border border-[#27272A] space-y-2">
            <span className="text-[10px] font-mono text-[#71717A] uppercase block">
              Grounded Conclusion
            </span>
            <p className="text-xs text-[#FAFAFA] leading-relaxed">
              {groundedAnswer?.answer || structuredResult?.explanation || 'No synthesized answer.'}
            </p>
          </div>

          {/* Support Indicator Clarification */}
          <div className="text-[11px] text-[#71717A] flex items-start space-x-1.5 italic">
            <HelpCircle className="w-3.5 h-3.5 text-[#71717A] flex-shrink-0 mt-0.5" />
            <span>
              Support score indicates structural path corroboration across verifiable citations, not calibrated real-world truth probability.
            </span>
          </div>

          {/* Supporting Evidence Citations */}
          {((groundedAnswer?.supporting_document_ids && groundedAnswer.supporting_document_ids.length > 0) ||
            (structuredResult?.critical_documents && structuredResult.critical_documents.length > 0)) && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-mono text-[#71717A] uppercase block">
                Evidence Citations
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(groundedAnswer?.supporting_document_ids || structuredResult?.critical_documents || []).map(
                  (docId) => (
                    <button
                      key={docId}
                      onClick={() => onSelectDocument(docId)}
                      className="px-2 py-1 rounded bg-[#18181B] hover:bg-[#27272A] border border-[#27272A] text-[#2DD4BF] text-[11px] font-mono flex items-center space-x-1"
                    >
                      <Quote className="w-2.5 h-2.5" />
                      <span>{docId}</span>
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          {/* Latency & Telemetry */}
          {groundedAnswer && (
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="p-2 rounded bg-[#09090B] border border-[#27272A]">
                <span className="text-[#71717A] block text-[9px] uppercase">Route</span>
                <span className="text-[#2DD4BF] truncate block">{groundedAnswer.planning_route || 'eaqc'}</span>
              </div>
              <div className="p-2 rounded bg-[#09090B] border border-[#27272A]">
                <span className="text-[#71717A] block text-[9px] uppercase">Latency</span>
                <span className="text-[#FAFAFA] block">{groundedAnswer.execution_time_ms.toFixed(1)} ms</span>
              </div>
            </div>
          )}

          {/* Knowledge Gap Diagnostic if present */}
          {groundedAnswer?.gap_diagnostics && (
            <div className="p-3 rounded-lg bg-amber-950/20 border border-amber-500/30 text-xs space-y-1.5">
              <div className="flex items-center space-x-1.5 text-amber-400 font-bold font-mono">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>KNOWLEDGE GAP DIAGNOSTIC</span>
              </div>
              <p className="text-amber-200/90 text-[11px] leading-relaxed">
                {groundedAnswer.gap_diagnostics.diagnostic_message}
              </p>
            </div>
          )}

          {/* Query Plan Inspector */}
          {activePlan && (
            <div className="space-y-1">
              <button
                onClick={() => setShowPlanJson(!showPlanJson)}
                className="w-full flex items-center justify-between p-2 rounded bg-[#18181B] hover:bg-[#27272A] text-[11px] font-mono text-[#A1A1AA] transition-colors"
              >
                <div className="flex items-center space-x-1.5">
                  <Terminal className="w-3 h-3 text-[#2DD4BF]" />
                  <span>Structured Query Plan</span>
                </div>
                <span>{showPlanJson ? '−' : '+'}</span>
              </button>
              {showPlanJson && (
                <pre className="text-[10px] font-mono p-2.5 rounded bg-[#09090B] border border-[#27272A] text-slate-300 overflow-x-auto">
                  {JSON.stringify(activePlan, null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Default empty state
  return (
    <div className="h-full flex flex-col items-center justify-center p-6 text-center bg-[#111113] border-l border-[#27272A] text-slate-400 select-none">
      <div className="w-10 h-10 rounded-full bg-[#18181B] border border-[#27272A] flex items-center justify-center mb-3 text-[#71717A]">
        <Quote className="w-4 h-4" />
      </div>
      <h3 className="text-xs font-semibold text-[#FAFAFA] mb-1">Contextual Inspector</h3>
      <p className="text-[11px] text-[#71717A] max-w-xs leading-relaxed">
        Select any node or relationship on the canvas, or execute a question below to inspect synthesized evidence, properties, and provenance lineage.
      </p>
    </div>
  );
};
