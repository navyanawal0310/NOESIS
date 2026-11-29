import React from 'react';
import {
  X,
  FileText,
  Target,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react';
import { Claim, Entity, Evidence, Document } from '../../types';

interface AtlasRelationshipInspectorProps {
  claim: Claim;
  entities: Entity[];
  evidenceList: Evidence[];
  documents: Document[];
  onClose: () => void;
  onFocusRelationship: (claim: Claim) => void;
  onSelectEntity: (entity: Entity) => void;
  onNavigateToInvestigation?: (q: string) => void;
}

export const AtlasRelationshipInspector: React.FC<AtlasRelationshipInspectorProps> = ({
  claim,
  entities,
  evidenceList,
  documents,
  onClose,
  onFocusRelationship,
  onSelectEntity,
  onNavigateToInvestigation,
}) => {
  const entityMap = React.useMemo(() => new Map<string, Entity>(entities.map((e) => [e.id, e])), [entities]);
  const docMap = React.useMemo(() => new Map<string, Document>(documents.map((d) => [d.id, d])), [documents]);

  const subject = entityMap.get(claim.subject_id);
  const object = entityMap.get(claim.object_id);

  // Evidence supporting this claim
  const claimEvidence = React.useMemo(() => {
    return evidenceList.filter((ev) => ev.claim_id === claim.id);
  }, [evidenceList, claim.id]);

  const isContradiction = claim.contradiction_ids && claim.contradiction_ids.length > 0;

  return (
    <div className="w-[360px] h-full bg-[#1B1B19] border-l border-[#343430] flex flex-col z-20 shadow-2xl animate-in slide-in-from-right duration-200">
      {/* Header */}
      <div className="p-4 border-b border-[#343430] bg-[#1B1B19]">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-[#242422] text-[#D97757] border border-[#343430]">
                Claim Edge
              </span>
              {isContradiction && (
                <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-red-950/80 text-red-400 border border-red-800">
                  Contradicted
                </span>
              )}
            </div>
            <h2 className="text-base font-serif font-semibold text-[#F0EEE6] mt-1.5">
              Relationship Inspector
            </h2>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded-lg text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Triple Summary Card */}
        <div className="mt-3 p-3 rounded-lg bg-[#141413] border border-[#343430] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <button
              onClick={() => subject && onSelectEntity(subject)}
              className="font-medium text-[#6B8AFD] hover:underline truncate max-w-[120px] text-left"
            >
              {subject?.canonical_name || claim.subject_id}
            </button>
            <span className="px-2 py-0.5 rounded bg-[#1B1B19] text-[10px] font-mono text-[#D97757] border border-[#343430]">
              {claim.predicate}
            </span>
            <button
              onClick={() => object && onSelectEntity(object)}
              className="font-medium text-[#5E9E7C] hover:underline truncate max-w-[120px] text-right"
            >
              {object?.canonical_name || claim.object_id}
            </button>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-[#343430]/60 text-[10px] font-mono text-[#A6A59F]">
            <span>Polarity: <span className="text-[#F0EEE6]">{claim.polarity}</span></span>
            <span>Support: <span className="text-[#D97757]">{(claim.confidence * 100).toFixed(0)}%</span></span>
          </div>
        </div>
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {/* Contradiction Alert */}
        {isContradiction && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/80 space-y-1.5 text-red-200">
            <div className="flex items-center space-x-1.5 font-semibold text-red-300">
              <ShieldAlert className="w-4 h-4 text-red-400" />
              <span>Contested Proposition</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              This assertion is contested by opposing evidence in the corpus. Related claims:{' '}
              {claim.contradiction_ids.join(', ')}.
            </p>
          </div>
        )}

        {/* Supporting Evidence Provenance */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase text-[#A6A59F]">
            <span>Supporting Quotations ({claimEvidence.length})</span>
          </div>

          {claimEvidence.length === 0 ? (
            <div className="p-3 rounded-lg bg-[#141413] border border-[#343430] text-[#A6A59F] text-center">
              No direct quotation offset linked to this claim record.
            </div>
          ) : (
            claimEvidence.map((ev) => {
              const doc = docMap.get(ev.document_id);
              return (
                <div
                  key={ev.id}
                  className="p-3 rounded-lg bg-[#141413] border border-[#343430] space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#A6A59F]">
                    <div className="flex items-center space-x-1 text-[#F0EEE6]">
                      <FileText className="w-3.5 h-3.5 text-[#5E9E7C]" />
                      <span className="truncate max-w-[180px]">{doc?.title || ev.document_id}</span>
                    </div>
                    {ev.page !== undefined && <span>p. {ev.page}</span>}
                  </div>

                  <div className="p-2.5 rounded bg-[#1B1B19] border border-[#343430]/60 text-xs italic text-[#F0EEE6] leading-relaxed">
                    "{ev.quote}"
                  </div>

                  <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A59F]">
                    <span>Offsets: [{ev.char_offset_start}:{ev.char_offset_end}]</span>
                    <span>Confidence: {(ev.confidence * 100).toFixed(0)}%</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Claim Telemetry */}
        <div className="p-3 rounded-lg bg-[#141413] border border-[#343430] space-y-1.5 text-[11px] font-mono text-[#A6A59F]">
          <div className="flex justify-between">
            <span>Claim ID:</span>
            <span className="text-[#F0EEE6] truncate max-w-[200px]">{claim.id}</span>
          </div>
          {claim.temporal_scope && (
            <div className="flex justify-between">
              <span>Temporal Scope:</span>
              <span className="text-[#F0EEE6]">{claim.temporal_scope}</span>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="space-y-2 pt-2">
          <button
            onClick={() => onFocusRelationship(claim)}
            className="w-full flex items-center justify-center space-x-2 py-2 px-3 rounded-lg bg-[#242422] hover:bg-[#343430] border border-[#343430] text-[#F0EEE6] font-medium transition-colors"
          >
            <Target className="w-4 h-4 text-[#D97757]" />
            <span>Focus Relationship</span>
          </button>

          {onNavigateToInvestigation && (
            <button
              onClick={() =>
                onNavigateToInvestigation(
                  `What is the evidence supporting ${subject?.canonical_name || claim.subject_id} ${claim.predicate} ${object?.canonical_name || claim.object_id}?`
                )
              }
              className="w-full flex items-center justify-center space-x-2 py-2 px-3 rounded-lg bg-[#141413] hover:bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6] font-medium transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Investigate in Investigation Workspace</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
