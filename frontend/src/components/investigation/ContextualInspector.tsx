import React, { useState, useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FlaskConical,
  Network,
  Play,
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
import { useNoesis } from '../../context/NoesisContext';
import { getFriendlyStatus } from '../../utils/statusLabels';
import { EntityChip } from '../EntityChip';

interface ContextualInspectorProps {
  selectedEntity: Entity | null;
  selectedClaim: Claim | null;
  groundedAnswer: GroundedAnswer | null;
  structuredResult: ReasoningResult | null;
  activePlan: StructuredQueryPlan | null;
  questionText?: string;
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

const TYPE_BADGES: Record<string, { bg: string; text: string; border: string }> = {
  PERSON: { bg: 'bg-[#6B8AFD]/10', text: 'text-[#8FA4E8]', border: 'border-[#6B8AFD]/30' },
  ORGANIZATION: { bg: 'bg-[#D99B43]/10', text: 'text-[#D4A359]', border: 'border-[#D99B43]/30' },
  PROJECT: { bg: 'bg-[#D97757]/10', text: 'text-[#E08A6C]', border: 'border-[#D97757]/30' },
  TECHNOLOGY: { bg: 'bg-[#5E9E7C]/10', text: 'text-[#74B091]', border: 'border-[#5E9E7C]/30' },
  LOCATION: { bg: 'bg-[#4B93A6]/10', text: 'text-[#62A4B5]', border: 'border-[#4B93A6]/30' },
  PUBLICATION: { bg: 'bg-[#A35D6A]/10', text: 'text-[#B87481]', border: 'border-[#A35D6A]/30' },
  CONCEPT: { bg: 'bg-[#8C8B82]/10', text: 'text-[#A6A59F]', border: 'border-[#8C8B82]/30' },
  DEFAULT: { bg: 'bg-[#D97757]/10', text: 'text-[#D97757]', border: 'border-[#D97757]/30' },
};

export const ContextualInspector: React.FC<ContextualInspectorProps> = ({
  selectedEntity,
  selectedClaim,
  groundedAnswer,
  structuredResult,
  activePlan,
  questionText,
  connectedEntities,
  onSelectEntity,
  onSelectClaim,
  onSelectDocument,
  onStartCinematic,
  onClose,
}) => {
  const { evidence: workspaceEvidence, challengeInStressLab, exploreInAtlas, entities } = useNoesis();
  const [activeTab, setActiveTab] = useState<'overview' | 'claims' | 'evidence'>('overview');
  const [showPlanJson, setShowPlanJson] = useState<boolean>(false);

  // Evidence records for the selected claim from real workspace evidence
  const claimEvidenceList = useMemo(() => {
    if (!selectedClaim) return [];
    return workspaceEvidence.filter((ev) => ev.claim_id === selectedClaim.id);
  }, [selectedClaim, workspaceEvidence]);

  // Evidence records for the active entity from real workspace evidence
  const entityEvidenceList = useMemo(() => {
    if (!selectedEntity) return [];
    const claimIds = new Set(connectedEntities.map((c) => c.claim.id));
    return workspaceEvidence.filter((ev) => claimIds.has(ev.claim_id));
  }, [selectedEntity, connectedEntities, workspaceEvidence]);

  // If a specific relationship claim is selected directly
  if (selectedClaim && !selectedEntity) {
    const isContradiction =
      (selectedClaim.contradiction_ids && selectedClaim.contradiction_ids.length > 0) ||
      selectedClaim.polarity === 'negated';

    return (
      <div className="h-full w-[380px] flex flex-col bg-[#242422] border-l border-[#343430] text-[#F0EEE6] select-none overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="p-4 border-b border-[#343430] flex items-start justify-between bg-[#1B1B19]">
          <div className="space-y-1 pr-2">
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#242422] text-[#D97757] border border-[#343430]">
              RELATIONSHIP CLAIM
            </span>
            <h2 className="text-[17px] font-serif font-medium text-[#F0EEE6] tracking-tight">
              {selectedClaim.predicate}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
            title="Close inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Claim Details Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 font-sans text-xs">
          {/* Relational Triplet */}
          <div className="p-3.5 rounded-lg bg-[#1B1B19] border border-[#343430] space-y-2">
            <div className="text-[10px] font-mono text-[#A6A59F] uppercase tracking-wider">
              Relational Triplet
            </div>
            <div className="flex flex-col space-y-1.5 font-mono text-xs">
              <span className="text-[#A6A59F] truncate">
                Subject: <strong className="text-[#F0EEE6]">{selectedClaim.subject_id}</strong>
              </span>
              <span className="text-[#D97757] truncate font-semibold">
                Predicate: {selectedClaim.predicate}
              </span>
              <span className="text-[#A6A59F] truncate">
                Object: <strong className="text-[#F0EEE6]">{selectedClaim.object_id}</strong>
              </span>
            </div>
            <div className="flex items-center space-x-2 pt-2 border-t border-[#343430]">
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                  selectedClaim.polarity === 'negated'
                    ? 'bg-red-950/40 text-red-400 border border-red-500/30'
                    : 'bg-emerald-950/40 text-emerald-400 border border-emerald-500/30'
                }`}
              >
                {selectedClaim.polarity}
              </span>
              <span className="text-[11px] font-mono text-[#A6A59F]">
                Confidence: {(selectedClaim.confidence * 100).toFixed(0)}%
              </span>
            </div>
          </div>

          {/* Direct Contradiction Flag */}
          {isContradiction && (
            <div className="p-3.5 rounded-lg bg-[#2A1B1B] border border-red-500/30 text-xs space-y-1.5">
              <div className="flex items-center space-x-1.5 text-red-400 font-semibold font-mono">
                <ShieldAlert className="w-4 h-4" />
                <span>DIRECT FACTUAL CONTRADICTION</span>
              </div>
              <p className="text-red-200/90 text-[11px] leading-relaxed">
                This claim is contested by {selectedClaim.contradiction_ids?.length || 1} opposing source claim(s) in the corpus.
              </p>
            </div>
          )}

          {/* Supporting Evidence Quotations */}
          <div className="space-y-2.5">
            <div className="text-[10px] font-mono text-[#A6A59F] uppercase tracking-wider">
              Ground-Truth Quotation Provenance ({claimEvidenceList.length})
            </div>
            {claimEvidenceList.map((ev, i) => (
              <div
                key={i}
                className="p-3 rounded-lg bg-[#1B1B19] border-l-2 border-l-[#D97757] border border-[#343430] space-y-2"
              >
                <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A59F]">
                  <span className="text-[#D97757] font-semibold">{ev.document_id}</span>
                  <span>Page {ev.page} · Offset [{ev.char_offset_start}:{ev.char_offset_end}]</span>
                </div>
                <blockquote className="text-[12px] text-[#F0EEE6] italic font-serif leading-relaxed">
                  "{ev.quote}"
                </blockquote>
                <div className="flex items-center justify-between pt-1 text-[10px] text-[#A6A59F]">
                  <span>Evidence ID: <code className="text-[#F0EEE6]">{ev.id}</code></span>
                  <button
                    onClick={() => onSelectDocument(ev.document_id)}
                    className="text-[#D97757] hover:underline flex items-center space-x-1"
                  >
                    <span>Inspect Document</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
            {claimEvidenceList.length === 0 && (
              <div className="p-3 rounded bg-[#1B1B19] border border-[#343430] text-[#A6A59F] italic text-xs">
                Evidence IDs: {selectedClaim.evidence_ids.join(', ') || 'Synthesized relationship'}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // If an entity is selected
  if (selectedEntity) {
    const badge = TYPE_BADGES[selectedEntity.type] || TYPE_BADGES.DEFAULT;

    return (
      <div className="h-full w-[380px] flex flex-col bg-[#242422] border-l border-[#343430] text-[#F0EEE6] select-none overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="p-4 border-b border-[#343430] flex items-start justify-between bg-[#1B1B19]">
          <div className="space-y-1.5 pr-2">
            <span
              className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${badge.bg} ${badge.text} ${badge.border}`}
            >
              {selectedEntity.type}
            </span>
            <h2 className="text-[18px] font-serif font-medium text-[#F0EEE6] tracking-tight">
              {selectedEntity.canonical_name}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
            title="Close inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-[#343430] text-xs font-medium bg-[#1B1B19]">
          <button
            onClick={() => setActiveTab('overview')}
            className={`flex-1 py-2.5 text-center transition-colors border-b-2 ${
              activeTab === 'overview'
                ? 'border-[#D97757] text-[#F0EEE6]'
                : 'border-transparent text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Overview
          </button>
          <button
            onClick={() => setActiveTab('claims')}
            className={`flex-1 py-2.5 text-center transition-colors border-b-2 ${
              activeTab === 'claims'
                ? 'border-[#D97757] text-[#F0EEE6]'
                : 'border-transparent text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Claims ({connectedEntities.length})
          </button>
          <button
            onClick={() => setActiveTab('evidence')}
            className={`flex-1 py-2.5 text-center transition-colors border-b-2 ${
              activeTab === 'evidence'
                ? 'border-[#D97757] text-[#F0EEE6]'
                : 'border-transparent text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Evidence ({entityEvidenceList.length})
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 font-sans text-xs">
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* Entity Description */}
              {selectedEntity.description && (
                <div className="p-3 rounded-lg bg-[#1B1B19] border border-[#343430] text-[13px] text-[#F0EEE6] leading-relaxed">
                  {selectedEntity.description}
                </div>
              )}

              {/* Entity Telemetry Metadata */}
              <div className="p-3 rounded-lg bg-[#1B1B19] border border-[#343430] space-y-1.5 font-mono text-[11px]">
                <div className="flex justify-between text-[#A6A59F]">
                  <span>System ID:</span>
                  <span className="text-[#F0EEE6]">{selectedEntity.id}</span>
                </div>
                <div className="flex justify-between text-[#A6A59F]">
                  <span>Entity Type:</span>
                  <span className={badge.text}>{selectedEntity.type}</span>
                </div>
                {selectedEntity.aliases && selectedEntity.aliases.length > 0 && (
                  <div className="pt-2 border-t border-[#343430] text-[#A6A59F]">
                    <span className="block mb-1 text-[10px] uppercase">Aliases:</span>
                    <div className="flex flex-wrap gap-1">
                      {selectedEntity.aliases.map((al, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[#F0EEE6]"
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
                <span className="text-[10px] font-mono text-[#A6A59F] uppercase tracking-wider block">
                  Connected Entities ({connectedEntities.length})
                </span>
                <div className="space-y-1.5">
                  {connectedEntities.map((conn, idx) => (
                    <button
                      key={idx}
                      onClick={() => onSelectEntity(conn.entity)}
                      className="w-full flex items-center justify-between p-2.5 rounded-lg bg-[#1B1B19] hover:bg-[#2A2A27] border border-[#343430] hover:border-[#484844] transition-colors text-left group"
                    >
                      <div className="flex items-center space-x-2 truncate">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#D97757] flex-shrink-0" />
                        <span className="text-xs text-[#F0EEE6] group-hover:text-[#D97757] truncate font-medium">
                          {conn.entity.canonical_name}
                        </span>
                      </div>
                      <div className="flex items-center space-x-1 text-[10px] font-mono text-[#A6A59F] flex-shrink-0">
                        <span>{conn.predicate}</span>
                        <ChevronRight className="w-3 h-3 group-hover:text-[#F0EEE6]" />
                      </div>
                    </button>
                  ))}
                  {connectedEntities.length === 0 && (
                    <div className="p-3 text-center text-xs text-[#A6A59F] italic bg-[#1B1B19] rounded-lg border border-[#343430]">
                      Zero direct relationship edges linked.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'claims' && (
            <div className="space-y-2">
              <span className="text-[10px] font-mono text-[#A6A59F] uppercase tracking-wider block">
                Relational Claims ({connectedEntities.length})
              </span>
              <div className="space-y-2">
                {connectedEntities.map((conn, idx) => {
                  const hasContra =
                    (conn.claim.contradiction_ids && conn.claim.contradiction_ids.length > 0) ||
                    conn.claim.polarity === 'negated';

                  return (
                    <button
                      key={idx}
                      onClick={() => onSelectClaim(conn.claim)}
                      className={`w-full text-left p-3 rounded-lg bg-[#1B1B19] hover:bg-[#2A2A27] border ${
                        hasContra ? 'border-red-500/40' : 'border-[#343430]'
                      } hover:border-[#484844] transition-colors space-y-1.5`}
                    >
                      <div className="flex items-center justify-between font-mono text-[10px]">
                        <span className={hasContra ? 'text-red-400 font-semibold' : 'text-[#D97757] font-semibold'}>
                          {conn.claim.predicate}
                        </span>
                        <span className="text-[#A6A59F]">
                          {(conn.claim.confidence * 100).toFixed(0)}%
                        </span>
                      </div>
                      <div className="text-xs text-[#F0EEE6] truncate">
                        {conn.direction === 'outgoing' ? '→ ' : '← '}
                        {conn.entity.canonical_name}
                      </div>
                      {hasContra && (
                        <div className="text-[10px] text-red-400 font-mono flex items-center space-x-1">
                          <AlertTriangle className="w-3 h-3" />
                          <span>Contested claim</span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'evidence' && (
            <div className="space-y-2.5">
              <span className="text-[10px] font-mono text-[#A6A59F] uppercase tracking-wider block">
                Evidence Quotations ({entityEvidenceList.length})
              </span>
              <div className="space-y-2.5">
                {entityEvidenceList.map((ev, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-[#1B1B19] border-l-2 border-l-[#D97757] border border-[#343430] space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A59F]">
                      <span className="text-[#D97757]">{ev.document_id}</span>
                      <span>Page {ev.page}</span>
                    </div>
                    <blockquote className="text-[11px] text-[#F0EEE6] italic font-serif leading-relaxed">
                      "{ev.quote}"
                    </blockquote>
                  </div>
                ))}
                {entityEvidenceList.length === 0 && (
                  <div className="p-3 text-center text-xs text-[#A6A59F] italic bg-[#1B1B19] rounded border border-[#343430]">
                    No direct quotes extracted for this entity.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // If Investigation Query Result is available
  if (groundedAnswer || structuredResult) {
    const friendly = getFriendlyStatus({
      status: groundedAnswer?.status || structuredResult?.status,
      statusCode: groundedAnswer?.status_code,
      hasContradictions:
        groundedAnswer?.has_contradictions ||
        Boolean(structuredResult?.conflicting_claims?.length),
    });
    const isSuccess = friendly.key === 'supported' || friendly.key === 'conflicting';
    const terminalNames =
      groundedAnswer?.terminal_entities ||
      structuredResult?.matching_entities?.map((e) => e.canonical_name) ||
      [];
    const firstTargetEntity =
      structuredResult?.matching_entities?.[0] ||
      entities.find((e) => e.canonical_name === terminalNames[0] || e.id === terminalNames[0]);
    const docIds =
      groundedAnswer?.supporting_document_ids ||
      structuredResult?.paths?.flatMap((p) => p.supporting_document_ids) ||
      [];

    return (
      <div className="h-full w-[380px] flex flex-col bg-[#242422] border-l border-[#343430] text-[#F0EEE6] select-none overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="p-4 border-b border-[#343430] flex items-center justify-between bg-[#1B1B19]">
          <div className="flex items-center space-x-2">
            <Sparkles className="w-4 h-4 text-[#D97757]" />
            <h2 className="text-[15px] font-medium text-[#F0EEE6] tracking-tight">
              Investigation Result
            </h2>
          </div>
          <div className="flex items-center space-x-1.5">
            {onStartCinematic && isSuccess && (
              <button
                onClick={onStartCinematic}
                className="flex items-center space-x-1 px-2.5 py-1 rounded bg-[#D97757]/15 text-[#D97757] border border-[#D97757]/30 hover:bg-[#D97757]/25 text-xs font-medium transition-colors"
                title="Play reasoning walkthrough"
              >
                <Play className="w-3 h-3" />
                <span>Walkthrough</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1 rounded text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
              title="Close inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Result Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 font-sans text-xs">
          {/* Status Badge & Support Score */}
          <div className="p-3 rounded-lg bg-[#1B1B19] border border-[#343430] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`flex items-center space-x-1.5 px-2.5 py-0.5 rounded border text-[11px] font-medium ${friendly.toneClass}`}
                title={`Machine status: ${friendly.machineCode}`}
              >
                {friendly.key === 'supported' ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertTriangle className="w-3 h-3" />
                )}
                <span>{friendly.label}</span>
              </span>
              <span className="text-xs text-[#A6A59F]">
                Support: {(((groundedAnswer?.confidence ?? structuredResult?.confidence) || 0) * 100).toFixed(0)}%
              </span>
            </div>
            <p className="text-[11px] text-[#7E7C75] leading-snug">{friendly.summary}</p>
          </div>

          {/* Synthesized Conclusion */}
          <div className="p-4 rounded-lg bg-[#1B1B19] border border-[#343430] space-y-2">
            <span className="text-[10.5px] text-[#7E7C75] uppercase tracking-wider block">
              Conclusion
            </span>
            <p className="text-[13.5px] text-[#F0EEE6] leading-relaxed">
              {groundedAnswer?.answer || structuredResult?.explanation || 'No synthesized answer.'}
            </p>
            {firstTargetEntity && (
              <div className="pt-2 border-t border-[#343430]/70 flex flex-wrap items-center gap-1.5">
                <EntityChip entity={firstTargetEntity} compact />
              </div>
            )}
          </div>

          {/* Cross-Module Handoff Actions */}
          {(activePlan || firstTargetEntity) && (
            <div className="flex flex-wrap gap-2">
              {activePlan && firstTargetEntity && isSuccess && (
                <button
                  type="button"
                  onClick={() =>
                    challengeInStressLab({
                      id: `stress_${Date.now()}`,
                      title: `Challenge: ${firstTargetEntity.canonical_name}`,
                      question: questionText || groundedAnswer?.resolved_question || groundedAnswer?.answer || firstTargetEntity.canonical_name,
                      plan: activePlan,
                      targetEntityId: firstTargetEntity.id,
                      targetName: firstTargetEntity.canonical_name,
                      sourceDocumentIds: activePlan.source_document_ids || [],
                      excludedDocumentIds: activePlan.excluded_document_ids || [],
                      temporalConstraint: activePlan.temporal_constraint || null,
                      supportingQuotes: groundedAnswer?.supporting_quotes || [],
                      pathsSummary: (groundedAnswer?.paths_detail || []).map((p) =>
                        p.segments
                          .map((s) => `${s.from_entity_name} —${s.predicate}→ ${s.to_entity_name}`)
                          .join(' | ')
                      ),
                    })
                  }
                  className="px-2.5 py-1.5 rounded-md bg-[#1B1B19] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5 transition-colors"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-[#4B93A6]" />
                  <span>Challenge in Stress Lab</span>
                </button>
              )}
              {firstTargetEntity && (
                <button
                  type="button"
                  onClick={() => exploreInAtlas({ entityId: firstTargetEntity.id })}
                  className="px-2.5 py-1.5 rounded-md bg-[#1B1B19] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5 transition-colors"
                >
                  <Network className="w-3.5 h-3.5 text-[#5E9E7C]" />
                  <span>Explore in Atlas</span>
                </button>
              )}
            </div>
          )}

          {/* Supporting Evidence Citations */}
          {((groundedAnswer?.supporting_quotes && groundedAnswer.supporting_quotes.length > 0) ||
            docIds.length > 0) && (
            <div className="space-y-2.5">
              <span className="text-[10.5px] text-[#7E7C75] uppercase tracking-wider block">
                Supporting Evidence Quotations
              </span>
              <div className="space-y-2">
                {groundedAnswer?.supporting_quotes?.map((quote, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-[#1B1B19] border-l-2 border-l-[#D97757] border border-[#343430] space-y-1.5"
                  >
                    <blockquote className="text-[12px] text-[#F0EEE6] leading-relaxed">
                      "{quote}"
                    </blockquote>
                    {docIds[idx] && (
                      <button
                        type="button"
                        onClick={() => onSelectDocument(docIds[idx])}
                        className="text-[11px] text-[#D97757] hover:underline inline-flex items-center gap-1"
                      >
                        <span>Open {docIds[idx]} in Source Vault</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Latency & Telemetry */}
          {groundedAnswer && (
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="p-2 rounded bg-[#1B1B19] border border-[#343430]">
                <span className="text-[#A6A59F] block text-[9px] uppercase">Route</span>
                <span className="text-[#D97757] truncate block">{groundedAnswer.planning_route || 'deterministic_pattern'}</span>
              </div>
              <div className="p-2 rounded bg-[#1B1B19] border border-[#343430]">
                <span className="text-[#A6A59F] block text-[9px] uppercase">Traversal Latency</span>
                <span className="text-[#F0EEE6] block">{groundedAnswer.execution_time_ms.toFixed(2)} ms</span>
              </div>
            </div>
          )}

          {/* Factual Contradictions Notice */}
          {groundedAnswer?.has_contradictions && groundedAnswer.contradiction_notes.length > 0 && (
            <div className="p-3 rounded-lg bg-[#2A1B1B] border border-red-500/30 text-xs space-y-1.5">
              <div className="flex items-center space-x-1.5 text-red-400 font-semibold font-mono">
                <ShieldAlert className="w-4 h-4" />
                <span>CONTRADICTION DETECTED IN INFERENCE PATH</span>
              </div>
              {groundedAnswer.contradiction_notes.map((note, i) => (
                <p key={i} className="text-red-200/90 text-[11px] leading-relaxed">
                  {note}
                </p>
              ))}
            </div>
          )}

          {/* Query Plan Inspector (Collapsed by default) */}
          {activePlan && (
            <div className="space-y-1">
              <button
                onClick={() => setShowPlanJson(!showPlanJson)}
                className="w-full flex items-center justify-between p-2 rounded bg-[#1B1B19] hover:bg-[#2A2A27] text-[11px] font-mono text-[#A6A59F] transition-colors border border-[#343430]"
              >
                <div className="flex items-center space-x-1.5">
                  <Terminal className="w-3.5 h-3.5 text-[#D97757]" />
                  <span>Structured Query Plan</span>
                </div>
                <span>{showPlanJson ? '−' : '+'}</span>
              </button>
              {showPlanJson && (
                <pre className="text-[10px] font-mono p-2.5 rounded bg-[#1B1B19] border border-[#343430] text-[#A6A59F] overflow-x-auto">
                  {JSON.stringify(activePlan, null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return null;
};
