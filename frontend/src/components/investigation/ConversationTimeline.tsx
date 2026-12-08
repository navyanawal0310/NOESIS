import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  ExternalLink,
  FlaskConical,
  GitBranch,
  GitCompare,
  Layers,
  LayoutGrid,
  Loader2,
  Play,
  Quote,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
  Workflow,
} from 'lucide-react';
import {
  Entity,
  Evidence,
  InvestigationMessage,
  ReasoningPathDetail,
  SavedFinding,
  StructuredQueryPlan,
} from '../../types';
import { getFriendlyStatus } from '../../utils/statusLabels';
import { useNoesis } from '../../context/NoesisContext';

interface ConversationTimelineProps {
  messages: InvestigationMessage[];
  activeMessageId: string | null;
  entities: Entity[];
  savedFindings: SavedFinding[];
  suggestedPrompts: Array<{ label: string; question: string }>;
  isStaleThread: boolean;
  onSelectMessage: (message: InvestigationMessage) => void;
  onSelectPathIndex: (messageId: string, pathIndex: number) => void;
  onInspectEvidence: (ev: Evidence) => void;
  onOpenDocumentInVault: (docId: string) => void;
  onExcludeDocumentFromThread: (docId: string) => void;
  onFocusEntityFromMessage: (entityNameOrId: string) => void;
  onRunFollowUp: (question: string) => void;
  onResolveAmbiguity: (candidateName: string, originalQuestion: string) => void;
  onChallengeMessage: (message: InvestigationMessage) => void;
  onSaveFinding: (message: InvestigationMessage) => void;
  onCompareFinding: (message: InvestigationMessage) => void;
  onBranchFromMessage: (message: InvestigationMessage, entityName?: string) => void;
  onOpenGuidedBuilder: (initialPlan?: StructuredQueryPlan | null) => void;
  onStartWalkthrough: (message: InvestigationMessage, pathIndex: number) => void;
  onAbortQuery: () => void;
  onRetryMessage: (message: InvestigationMessage) => void;
  onClearConstraintsAndRetry: (message: InvestigationMessage) => void;
  onFocusStepOnGraph: (fromEntityId: string, toEntityId: string, claimId: string) => void;
}

function getPathsFromMessage(msg: InvestigationMessage): ReasoningPathDetail[] {
  if (msg.groundedAnswer?.paths_detail && msg.groundedAnswer.paths_detail.length > 0) {
    return msg.groundedAnswer.paths_detail;
  }
  if (msg.structuredResult?.paths && msg.structuredResult.paths.length > 0) {
    return msg.structuredResult.paths.map((p, idx) => ({
      path_index: idx,
      terminal_entity_id: p.terminal_entity.id,
      terminal_entity_name: p.terminal_entity.canonical_name,
      hop_count: p.hop_count,
      path_confidence: p.path_confidence,
      supporting_document_ids: p.supporting_document_ids,
      segments: p.segments.map((s) => ({
        from_entity_id: s.from_entity.id,
        from_entity_name: s.from_entity.canonical_name,
        from_entity_type: s.from_entity.type,
        claim_id: s.claim.id,
        predicate: s.claim.predicate,
        polarity: s.claim.polarity,
        temporal_scope: s.claim.temporal_scope ?? null,
        to_entity_id: s.to_entity.id,
        to_entity_name: s.to_entity.canonical_name,
        to_entity_type: s.to_entity.type,
        direction: s.direction,
        segment_confidence: s.segment_confidence,
        is_disputed: s.is_disputed,
        evidence_ids: s.evidence.map((e) => e.id),
        evidence_quotes: s.evidence.map((e) => e.quote),
        document_ids: Array.from(new Set(s.evidence.map((e) => e.document_id))),
      })),
    }));
  }
  return [];
}

function getEvidenceFromMessage(msg: InvestigationMessage): Evidence[] {
  if (msg.groundedAnswer?.evidence_records && msg.groundedAnswer.evidence_records.length > 0) {
    return msg.groundedAnswer.evidence_records;
  }
  if (msg.structuredResult?.evidence_records && msg.structuredResult.evidence_records.length > 0) {
    return msg.structuredResult.evidence_records;
  }
  return [];
}

function getOpposingEvidenceFromMessage(msg: InvestigationMessage): Evidence[] {
  if (
    msg.groundedAnswer?.opposing_evidence_records &&
    msg.groundedAnswer.opposing_evidence_records.length > 0
  ) {
    return msg.groundedAnswer.opposing_evidence_records;
  }
  return [];
}

export const ConversationTimeline: React.FC<ConversationTimelineProps> = ({
  messages,
  activeMessageId,
  entities,
  savedFindings,
  suggestedPrompts,
  isStaleThread,
  onSelectMessage,
  onSelectPathIndex,
  onInspectEvidence,
  onOpenDocumentInVault,
  onExcludeDocumentFromThread,
  onFocusEntityFromMessage,
  onRunFollowUp,
  onResolveAmbiguity,
  onChallengeMessage,
  onSaveFinding,
  onCompareFinding,
  onBranchFromMessage,
  onOpenGuidedBuilder,
  onStartWalkthrough,
  onAbortQuery,
  onRetryMessage,
  onClearConstraintsAndRetry,
  onFocusStepOnGraph,
}) => {
  const { openAddToCanvasModal } = useNoesis();
  const [expandedDiagnostics, setExpandedDiagnostics] = useState<Record<string, boolean>>({});
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [activeCitationId, setActiveCitationId] = useState<string | null>(null);

  const savedByMsgId = useMemo(() => {
    const map = new Map<string, SavedFinding>();
    savedFindings.forEach((f) => map.set(f.messageId, f));
    return map;
  }, [savedFindings]);

  const toggleDiag = (msgId: string) =>
    setExpandedDiagnostics((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  const toggleSteps = (msgId: string) =>
    setExpandedSteps((prev) => ({ ...prev, [msgId]: !(prev[msgId] ?? true) }));

  if (messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto px-5 py-8 flex flex-col items-center justify-center text-center">
        <div className="max-w-xl w-full space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#242422] border border-[#343430] text-[11px] font-mono text-[#D97757]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Evidence-Grounded Investigation</span>
            </div>
            <h1 className="text-[22px] font-serif font-medium text-[#F0EEE6] tracking-tight">
              Ask multi-hop questions across verified documents
            </h1>
            <p className="text-[13px] text-[#A6A59F] leading-relaxed">
              Every conclusion binds directly to verifiable reasoning paths and exact source quotations.
              Ask follow-ups naturally, switch between candidate paths, constrain sources or dates,
              or build bounded traversals deterministically.
            </p>
          </div>

          {suggestedPrompts.length > 0 && (
            <div className="space-y-2 text-left">
              <span className="text-[10.5px] font-mono uppercase tracking-wider text-[#7E7C75] block">
                Suggested Starting Investigations
              </span>
              <div className="grid grid-cols-1 gap-2">
                {suggestedPrompts.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onRunFollowUp(item.question)}
                    className="w-full text-left p-3 rounded-lg bg-[#1B1B19] hover:bg-[#242422] border border-[#343430] hover:border-[#D97757]/50 transition-colors flex items-center justify-between gap-3 group"
                  >
                    <div className="min-w-0">
                      <span className="text-[11px] font-mono text-[#D97757] block">
                        {item.label}
                      </span>
                      <span className="text-[12.5px] text-[#F0EEE6] line-clamp-1">
                        {item.question}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#7E7C75] group-hover:text-[#D97757] flex-shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 space-y-5 select-text" data-testid="conversation-timeline">
      {isStaleThread && (
        <div className="rounded-lg bg-[#242422] border border-[#D99B43]/50 px-3.5 py-2 text-[12px] text-[#E3B065] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>
              Knowledge graph revision changed since earlier turns in this thread. Re-run queries to verify against current documents.
            </span>
          </div>
        </div>
      )}

      {messages.map((msg) => {
        if (msg.role === 'user') {
          const appliedExcluded = msg.contextApplied?.excludedDocumentIds || [];
          const appliedSources = msg.contextApplied?.sourceDocumentIds || [];
          const appliedTemporal = msg.contextApplied?.temporalConstraint;
          return (
            <div key={msg.id} className="pt-2 border-t border-[#343430]/50 first:border-t-0 first:pt-0">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-[10.5px] font-mono text-[#7E7C75]">
                    <span className="uppercase text-[#D97757]">
                      {msg.queryType === 'structured' ? 'Guided Plan' : 'Investigator'}
                    </span>
                    <span>·</span>
                    <span>{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <h2 className="text-[15px] font-medium text-[#F0EEE6] leading-snug">
                    {msg.question}
                  </h2>
                  {(msg.contextApplied?.focusedEntityName ||
                    appliedTemporal ||
                    appliedSources.length > 0 ||
                    appliedExcluded.length > 0) && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10.5px] font-mono">
                      {msg.contextApplied?.focusedEntityName && (
                        <span className="px-1.5 py-0.5 rounded bg-[#1B1B19] border border-[#343430] text-[#A6A59F]">
                          Context: {msg.contextApplied.focusedEntityName}
                        </span>
                      )}
                      {appliedTemporal && (
                        <span className="px-1.5 py-0.5 rounded bg-[#1B1B19] border border-[#343430] text-[#62A4B5]">
                          Time: {appliedTemporal}
                        </span>
                      )}
                      {appliedSources.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#1B1B19] border border-[#343430] text-[#5E9E7C]">
                          Sources: {appliedSources.length} selected
                        </span>
                      )}
                      {appliedExcluded.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#1B1B19] border border-[#D96B57]/40 text-[#D96B57]">
                          Excluded: {appliedExcluded.join(', ')}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        }

        // ASSISTANT FINDING BLOCK
        const isSelected = msg.id === activeMessageId;
        if (msg.isLoading) {
          return (
            <div
              key={msg.id}
              className="rounded-xl bg-[#1B1B19] border border-[#D97757]/50 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-[13px] text-[#F0EEE6]">
                  <Loader2 className="w-4 h-4 text-[#D97757] animate-spin" />
                  <span>{msg.loadingStage || 'Executing bounded reasoning…'}</span>
                </div>
                <button
                  type="button"
                  onClick={onAbortQuery}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#242422] hover:bg-[#343430] border border-[#343430] text-[11px] text-[#F0EEE6]"
                >
                  <Square className="w-3 h-3 text-[#D96B57]" />
                  <span>Stop</span>
                </button>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono text-[#7E7C75]">
                <span>Checking context</span>
                <span>→</span>
                <span>Compiling structured IR</span>
                <span>→</span>
                <span>Graph traversal</span>
              </div>
            </div>
          );
        }

        const ans = msg.groundedAnswer;
        const sres = msg.structuredResult;
        const failure = msg.failureState;
        const paths = getPathsFromMessage(msg);
        const selectedPathIdx = Math.min(msg.selectedPathIndex ?? 0, Math.max(0, paths.length - 1));
        const activePath = paths[selectedPathIdx] || null;
        const evidenceList = getEvidenceFromMessage(msg);
        const opposingEvidence = getOpposingEvidenceFromMessage(msg);

        const friendly = getFriendlyStatus({
          status: ans?.status || sres?.status || (failure ? 'insufficient_evidence' : 'success'),
          statusCode: ans?.status_code,
          hasContradictions: Boolean(
            ans?.has_contradictions || (sres?.conflicting_claims && sres.conflicting_claims.length > 0)
          ),
        });

        const isSuccess =
          !failure ||
          failure.code === 'CONTRADICTION_DETECTED'
            ? friendly.key === 'supported' || friendly.key === 'conflicting'
            : false;

        const confidence = ans?.confidence ?? sres?.confidence ?? 0;
        const docIds = Array.from(
          new Set(
            ans?.supporting_document_ids ||
              sres?.paths?.flatMap((p) => p.supporting_document_ids) ||
              []
          )
        );
        const terminalNames =
          ans?.terminal_entities || sres?.matching_entities?.map((e) => e.canonical_name) || [];
        const resolvedQuestion = msg.resolvedQuestion || ans?.resolved_question;
        const showResolvedBanner =
          resolvedQuestion &&
          resolvedQuestion.trim().toLowerCase() !== msg.question.trim().toLowerCase();

        const stepsOpen = expandedSteps[msg.id] ?? true;
        const diagOpen = Boolean(expandedDiagnostics[msg.id]);
        const isSaved = savedByMsgId.has(msg.id);

        // Compute graph-backed follow-ups from entities present in active path
        const followUpCandidates: string[] = [];
        const focusTargetName = activePath?.terminal_entity_name || terminalNames[0];
        if (focusTargetName && isSuccess) {
          followUpCandidates.push(`Which sources support ${focusTargetName}?`);
          const targetEnt = entities.find(
            (e) => e.canonical_name === focusTargetName || e.id === focusTargetName
          );
          if (targetEnt?.type === 'PERSON') {
            followUpCandidates.push(`What organization did ${targetEnt.canonical_name} found?`);
          } else if (targetEnt?.type === 'ORGANIZATION') {
            followUpCandidates.push(`What technology did ${targetEnt.canonical_name} develop?`);
          }
        }

        const primaryEntitiesInPath = new Set(
          (paths[0]?.segments || []).flatMap((s) => [s.from_entity_name, s.to_entity_name])
        );

        return (
          <article
            key={msg.id}
            onClick={() => onSelectMessage(msg)}
            data-testid={`finding-block-${msg.id}`}
            className={`rounded-xl bg-[#1B1B19] border transition-colors p-4 space-y-3.5 cursor-pointer ${
              isSelected
                ? 'border-[#D97757]/70 shadow-lg ring-1 ring-[#D97757]/20'
                : 'border-[#343430] hover:border-[#343430]/90'
            }`}
          >
            {/* Resolved context banner when pronouns/references were expanded */}
            {showResolvedBanner && (
              <div className="px-3 py-1.5 rounded-lg bg-[#242422] border border-[#343430] text-[11.5px] flex flex-wrap items-center gap-1.5 text-[#A6A59F]">
                <span className="text-[#D97757] font-mono text-[10px] uppercase">Context Applied</span>
                <span>Interpreted as:</span>
                <span className="text-[#F0EEE6] italic">"{resolvedQuestion}"</span>
              </div>
            )}

            {/* Status & Metrics Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[11px] font-medium ${
                    failure && failure.code !== 'CONTRADICTION_DETECTED'
                      ? 'bg-[#D99B43]/12 border-[#D99B43]/40 text-[#E3B065]'
                      : friendly.toneClass
                  }`}
                >
                  {failure && failure.code !== 'CONTRADICTION_DETECTED' ? (
                    <AlertTriangle className="w-3 h-3" />
                  ) : friendly.key === 'supported' ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : (
                    <ShieldAlert className="w-3 h-3" />
                  )}
                  <span>
                    {failure && failure.code !== 'CONTRADICTION_DETECTED'
                      ? failure.title
                      : friendly.label}
                  </span>
                </span>

                {isSuccess && (
                  <span className="text-[11px] font-mono text-[#A6A59F]">
                    Confidence {(confidence * 100).toFixed(0)}% · {ans?.hop_count ?? sres?.hop_count ?? 0} hop
                    {(ans?.hop_count ?? sres?.hop_count ?? 0) === 1 ? '' : 's'} · {docIds.length}{' '}
                    {docIds.length === 1 ? 'source' : 'sources'}
                  </span>
                )}
              </div>

              {paths.length > 0 && (ans?.paths_truncated_count ?? sres?.paths_truncated_count ?? 0) > 0 && (
                <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-[#D99B43]/15 border border-[#D99B43]/30 text-[#E3B065]">
                  +{ans?.paths_truncated_count ?? sres?.paths_truncated_count} truncated by depth cap
                </span>
              )}
            </div>

            {/* Failure Recovery State OR Grounded Answer */}
            {failure && failure.code !== 'CONTRADICTION_DETECTED' ? (
              <div className="rounded-lg bg-[#242422] border border-[#343430] p-3.5 space-y-2.5" onClick={(e) => e.stopPropagation()}>
                <p className="text-[13px] text-[#F0EEE6] leading-relaxed">{failure.description}</p>

                {/* Ambiguous Entity Candidate Pills */}
                {failure.code === 'AMBIGUOUS_ENTITY' &&
                  failure.candidates &&
                  failure.candidates.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[10.5px] font-mono text-[#7E7C75] uppercase block">
                        Select intended entity to continue
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {failure.candidates.map((cand) => (
                          <button
                            key={cand}
                            type="button"
                            onClick={() => onResolveAmbiguity(cand, msg.question)}
                            className="px-2.5 py-1 rounded-md bg-[#1B1B19] hover:bg-[#D97757]/15 border border-[#D97757]/40 text-[12px] text-[#F0EEE6] transition-colors"
                          >
                            Use {cand}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                {/* Gap Diagnostics Details */}
                {ans?.gap_diagnostics && (
                  <div className="text-[11.5px] font-mono text-[#A6A59F] bg-[#141413] p-2.5 rounded border border-[#343430] space-y-1">
                    <div>Completed hops: {ans.gap_diagnostics.completed_hops}</div>
                    {ans.gap_diagnostics.missing_predicate && (
                      <div>Missing relation: {ans.gap_diagnostics.missing_predicate}</div>
                    )}
                    {ans.gap_diagnostics.expected_target_type && (
                      <div>Expected target type: {ans.gap_diagnostics.expected_target_type}</div>
                    )}
                  </div>
                )}

                {/* Contextual Recovery Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(failure.code === 'OLLAMA_OFFLINE' ||
                    failure.code === 'UNSUPPORTED_CONSTRAINT' ||
                    failure.code === 'UNKNOWN_ENTITY') && (
                    <button
                      type="button"
                      onClick={() => onOpenGuidedBuilder(msg.executedPlan)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#D97757] text-[#141413] font-medium text-[11.5px] hover:bg-[#E08A6C]"
                    >
                      <Workflow className="w-3.5 h-3.5" />
                      <span>Open Guided Builder</span>
                    </button>
                  )}
                  {(failure.code === 'INSUFFICIENT_EVIDENCE' ||
                    failure.code === 'UNSUPPORTED_CONSTRAINT') && (
                    <button
                      type="button"
                      onClick={() => onClearConstraintsAndRetry(msg)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1B1B19] hover:bg-[#2A2A27] border border-[#343430] text-[11.5px] text-[#F0EEE6]"
                    >
                      <Ban className="w-3.5 h-3.5 text-[#E3B065]" />
                      <span>Clear active source/date filters & retry</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRetryMessage(msg)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1B1B19] hover:bg-[#2A2A27] border border-[#343430] text-[11.5px] text-[#A6A59F] hover:text-[#F0EEE6]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Main Answer + Clickable Inline Citations [1], [2]... */}
                <div className="space-y-2.5">
                  <p className="text-[13.5px] text-[#F0EEE6] leading-relaxed">
                    {ans?.answer || sres?.explanation || msg.answerText || 'No summary returned.'}{' '}
                    {evidenceList.length > 0 && (
                      <span className="inline-flex flex-wrap items-center gap-1 ml-1 align-baseline">
                        {evidenceList.slice(0, 6).map((ev, idx) => {
                          const isOpen = activeCitationId === ev.id;
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveCitationId(isOpen ? null : ev.id);
                                onInspectEvidence(ev);
                              }}
                              className={`px-1.5 py-0.2 rounded text-[11px] font-mono border transition-colors ${
                                isOpen
                                  ? 'bg-[#D97757] text-[#141413] border-[#D97757] font-semibold'
                                  : 'bg-[#242422] text-[#D97757] border-[#D97757]/40 hover:bg-[#D97757]/15'
                              }`}
                              title={`${ev.document_id}: "${ev.quote.slice(0, 90)}"`}
                            >
                              [{idx + 1}]
                            </button>
                          );
                        })}
                      </span>
                    )}
                  </p>

                  {/* Terminal Entity Chips */}
                  {terminalNames.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <span className="text-[10.5px] font-mono text-[#7E7C75] mr-1">Entities:</span>
                      {terminalNames.map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => onFocusEntityFromMessage(name)}
                          className="px-2 py-0.5 rounded bg-[#242422] hover:bg-[#D97757]/15 border border-[#343430] hover:border-[#D97757]/40 text-[11.5px] text-[#F0EEE6] transition-colors"
                          title="Focus entity context and highlight on canvas"
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Inline Expanded Citation Quote Popover */}
                {activeCitationId && evidenceList.some((e) => e.id === activeCitationId) && (
                  (() => {
                    const ev = evidenceList.find((e) => e.id === activeCitationId)!;
                    return (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="rounded-lg bg-[#242422] border-l-2 border-l-[#D97757] border border-[#343430] p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#A6A59F]">
                          <span className="text-[#D97757] font-semibold">
                            Source {ev.document_id} {ev.page ? `· Page ${ev.page}` : ''} · Offsets{' '}
                            {ev.char_offset_start}–{ev.char_offset_end}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenDocumentInVault(ev.document_id)}
                              className="inline-flex items-center gap-1 text-[#D97757] hover:underline"
                            >
                              <span>Open in Source Vault</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onExcludeDocumentFromThread(ev.document_id)}
                              className="text-[#D96B57] hover:underline"
                            >
                              Exclude source
                            </button>
                          </div>
                        </div>
                        <blockquote className="text-[12.5px] text-[#F0EEE6] italic leading-relaxed">
                          "{ev.quote}"
                        </blockquote>
                      </div>
                    );
                  })()
                )}

                {/* Contradiction Notes & Opposing Evidence */}
                {(ans?.has_contradictions || opposingEvidence.length > 0) && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="rounded-lg bg-[#D96B57]/10 border border-[#D96B57]/35 p-3 space-y-2"
                  >
                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#D96B57]">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Conflicting Evidence Detected</span>
                    </div>
                    {ans?.contradiction_notes?.map((note, nIdx) => (
                      <p key={nIdx} className="text-[12px] text-[#F0EEE6]">
                        {note}
                      </p>
                    ))}
                    {opposingEvidence.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {opposingEvidence.map((oev) => (
                          <div
                            key={oev.id}
                            className="p-2 rounded bg-[#141413]/80 border border-[#D96B57]/30 text-[11.5px] space-y-1"
                          >
                            <div className="flex items-center justify-between font-mono text-[10px] text-[#D96B57]">
                              <span>Opposing source: {oev.document_id}</span>
                              <button
                                type="button"
                                onClick={() => onOpenDocumentInVault(oev.document_id)}
                                className="hover:underline"
                              >
                                View source
                              </button>
                            </div>
                            <p className="italic text-[#F0EEE6]">"{oev.quote}"</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Alternative Reasoning Path Switcher */}
                {paths.length > 1 && (
                  <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                    <span className="text-[10.5px] font-mono uppercase tracking-wider text-[#7E7C75] block">
                      Alternative Reasoning Paths ({paths.length})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {paths.map((p, idx) => {
                        const uniqueCount = p.segments.filter(
                          (s) => !primaryEntitiesInPath.has(s.to_entity_name)
                        ).length;
                        return (
                          <button
                            key={p.path_index}
                            type="button"
                            onClick={() => onSelectPathIndex(msg.id, idx)}
                            className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition-colors ${
                              idx === selectedPathIdx
                                ? 'bg-[#D97757]/18 border-[#D97757] text-[#F0EEE6]'
                                : 'bg-[#242422] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
                            }`}
                          >
                            Path {idx + 1} · {(p.path_confidence * 100).toFixed(0)}% · {p.hop_count}h
                            {idx > 0 && uniqueCount > 0 ? ` · ${uniqueCount} distinct` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Step-by-Step Reasoning Sequence */}
                {activePath && activePath.segments.length > 0 && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="rounded-lg bg-[#141413]/80 border border-[#343430] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSteps(msg.id)}
                      className="w-full px-3 py-2 flex items-center justify-between text-[11.5px] font-medium text-[#A6A59F] hover:text-[#F0EEE6] bg-[#242422]/40"
                    >
                      <span className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-[#D97757]" />
                        <span>
                          Reasoning Sequence ({activePath.segments.length} step
                          {activePath.segments.length === 1 ? '' : 's'})
                        </span>
                      </span>
                      {stepsOpen ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {stepsOpen && (
                      <div className="p-3 space-y-2">
                        {activePath.segments.map((seg, sIdx) => (
                          <div
                            key={`${seg.claim_id}_${sIdx}`}
                            onClick={() =>
                              onFocusStepOnGraph(seg.from_entity_id, seg.to_entity_id, seg.claim_id)
                            }
                            className="p-2.5 rounded-md bg-[#1B1B19] hover:bg-[#242422] border border-[#343430] hover:border-[#D97757]/50 transition-colors cursor-pointer space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[10px] text-[#7E7C75]">
                                  Step {sIdx + 1}
                                </span>
                                <span className="font-medium text-[#F0EEE6]">{seg.from_entity_name}</span>
                                <span className="px-1.5 py-0.2 rounded bg-[#242422] border border-[#343430] font-mono text-[10px] text-[#D97757]">
                                  {seg.predicate}
                                  {seg.temporal_scope ? ` (${seg.temporal_scope})` : ''}
                                </span>
                                <span className="font-medium text-[#F0EEE6]">{seg.to_entity_name}</span>
                              </div>
                              <span className="font-mono text-[10.5px] text-[#5E9E7C]">
                                {(seg.segment_confidence * 100).toFixed(0)}%
                              </span>
                            </div>
                            {seg.evidence_quotes[0] && (
                              <div className="flex items-start gap-1.5 text-[11px] text-[#A6A59F]">
                                <Quote className="w-3 h-3 text-[#D97757] flex-shrink-0 mt-0.5" />
                                <span className="line-clamp-2 italic">"{seg.evidence_quotes[0]}"</span>
                                {seg.document_ids[0] && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenDocumentInVault(seg.document_ids[0]);
                                    }}
                                    className="font-mono text-[10px] text-[#D97757] hover:underline flex-shrink-0"
                                  >
                                    {seg.document_ids[0]}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Source Chips Row */}
                {docIds.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <span className="text-[10.5px] font-mono text-[#7E7C75] mr-1">Sources:</span>
                    {docIds.map((docId) => (
                      <div
                        key={docId}
                        className="inline-flex items-center rounded bg-[#242422] border border-[#343430] text-[10.5px] font-mono overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenDocumentInVault(docId)}
                          className="px-2 py-0.5 text-[#D97757] hover:bg-[#2A2A27]"
                          title="Inspect source document in Source Vault"
                        >
                          {docId}
                        </button>
                        <button
                          type="button"
                          onClick={() => onExcludeDocumentFromThread(docId)}
                          className="px-1.5 py-0.5 border-l border-[#343430] text-[#7E7C75] hover:text-[#D96B57] hover:bg-[#D96B57]/10"
                          title={`Exclude ${docId} from thread context`}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Action Bar: Challenge, Save, Compare, Branch, Walkthrough, Diagnostics */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#343430]/60 text-[11.5px]"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(msg.executedPlan || ans?.executed_plan) && isSuccess && (
                      <button
                        type="button"
                        onClick={() => onChallengeMessage(msg)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] hover:border-[#4B93A6] text-[#F0EEE6] transition-colors"
                      >
                        <FlaskConical className="w-3.5 h-3.5 text-[#4B93A6]" />
                        <span>Challenge this answer</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onSaveFinding(msg)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border transition-colors ${
                        isSaved
                          ? 'bg-[#D97757]/15 border-[#D97757]/40 text-[#D97757]'
                          : 'bg-[#242422] hover:bg-[#2A2A27] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
                      }`}
                    >
                      {isSaved ? (
                        <BookmarkCheck className="w-3.5 h-3.5" />
                      ) : (
                        <Bookmark className="w-3.5 h-3.5" />
                      )}
                      <span>{isSaved ? 'Saved' : 'Save finding'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onCompareFinding(msg)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]"
                      title="Bookmark and select for comparison"
                    >
                      <GitCompare className="w-3.5 h-3.5" />
                      <span>Compare</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openAddToCanvasModal({
                          nodeType: 'FINDING',
                          title: msg.question,
                          subtitle: (msg.groundedAnswer?.answer || msg.answerText || '').slice(0, 120),
                          referenceId: msg.id,
                          documentIds: msg.groundedAnswer?.supporting_document_ids || [],
                          evidenceIds: getPathsFromMessage(msg).flatMap((p) =>
                            p.segments.flatMap((s) => s.evidence_ids || [])
                          ),
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] text-[#E6E4DC] hover:border-[#D97757]"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
                      <span>Add to Canvas</span>
                    </button>

                    {terminalNames[0] && (
                      <button
                        type="button"
                        onClick={() => onBranchFromMessage(msg, terminalNames[0])}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]"
                      >
                        <GitBranch className="w-3.5 h-3.5 text-[#62A4B5]" />
                        <span>Branch on {terminalNames[0]}</span>
                      </button>
                    )}

                    {activePath && activePath.segments.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onStartWalkthrough(msg, selectedPathIdx)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] text-[#D97757]"
                      >
                        <Play className="w-3 h-3" />
                        <span>Walkthrough</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleDiag(msg.id)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[#7E7C75] hover:text-[#F0EEE6] font-mono text-[10.5px]"
                  >
                    <Activity className="w-3 h-3" />
                    <span>Diagnostics</span>
                    {diagOpen ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                  </button>
                </div>

                {/* Suggested Follow-Ups Row */}
                {followUpCandidates.length > 0 && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex flex-wrap items-center gap-1.5 pt-1"
                  >
                    <span className="text-[10px] font-mono uppercase text-[#7E7C75]">Follow up:</span>
                    {followUpCandidates.map((fq) => (
                      <button
                        key={fq}
                        type="button"
                        onClick={() => onRunFollowUp(fq)}
                        className="px-2 py-0.5 rounded bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] text-[11px] text-[#A6A59F] hover:text-[#F0EEE6]"
                      >
                        {fq}
                      </button>
                    ))}
                  </div>
                )}

                {/* Optional Advanced Diagnostics Drawer */}
                {diagOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="rounded-lg bg-[#141413] border border-[#343430] p-3 space-y-2 text-[11px] font-mono text-[#A6A59F]"
                  >
                    <div className="flex items-center gap-1.5 text-[#D97757] text-[10.5px] uppercase">
                      <Cpu className="w-3.5 h-3.5" />
                      <span>Execution Telemetry & Query Compilation</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div>
                        <span className="text-[#7E7C75] block text-[9.5px]">Compilation Route</span>
                        <span className="text-[#F0EEE6]">{ans?.compilation_route || ans?.planning_route || 'structured_direct'}</span>
                      </div>
                      <div>
                        <span className="text-[#7E7C75] block text-[9.5px]">Cache / Template</span>
                        <span className="text-[#F0EEE6]">
                          {ans?.cache_hit ? 'Cache hit' : ans?.template_reuse ? 'Template reused' : ans?.cache_status || 'Fresh execution'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#7E7C75] block text-[9.5px]">LLM Calls</span>
                        <span className="text-[#F0EEE6]">{ans?.llm_calls ?? 0} {ans?.model_id ? `(${ans.model_id})` : ''}</span>
                      </div>
                      <div>
                        <span className="text-[#7E7C75] block text-[9.5px]">Traversal Latency</span>
                        <span className="text-[#F0EEE6]">
                          {(ans?.latencies?.traversal_ms ?? sres?.execution_time_ms ?? 0).toFixed(2)} ms
                        </span>
                      </div>
                      <div>
                        <span className="text-[#7E7C75] block text-[9.5px]">Total Latency</span>
                        <span className="text-[#F0EEE6]">
                          {(ans?.latencies?.total_ms ?? ans?.execution_time_ms ?? sres?.execution_time_ms ?? 0).toFixed(2)} ms
                        </span>
                      </div>
                      <div>
                        <span className="text-[#7E7C75] block text-[9.5px]">Repair Status</span>
                        <span className="text-[#F0EEE6]">
                          {ans?.repair_attempted ? (ans.repair_successful ? 'Repaired' : 'Repair attempted') : 'Not needed'}
                        </span>
                      </div>
                    </div>
                    {(msg.executedPlan || ans?.executed_plan) && (
                      <pre className="p-2 rounded bg-[#1B1B19] border border-[#343430] text-[10px] overflow-x-auto max-h-36">
                        {JSON.stringify(msg.executedPlan || ans?.executed_plan, null, 2)}
                      </pre>
                    )}
                  </div>
                )}
              </>
            )}
          </article>
        );
      })}
    </div>
  );
};
