import React, { useEffect, useState } from 'react';
import {
  Clock,
  ExternalLink,
  FileText,
  HelpCircle,
  Layers,
  LayoutGrid,
  Network,
  ShieldAlert,
  X,
} from 'lucide-react';
import { Claim, Document, Entity, Evidence } from '../types';
import { api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';
import { EntityChip } from './EntityChip';

interface EvidenceInspectorDrawerProps {
  claim: Claim | null;
  onClose: () => void;
  onSelectDocument: (docId: string) => void;
  onSelectEntity?: (entity: Entity) => void;
}

export const EvidenceInspectorDrawer: React.FC<EvidenceInspectorDrawerProps> = ({
  claim,
  onClose,
  onSelectDocument,
  onSelectEntity,
}) => {
  const { entities, claims, documents, exploreInAtlas, openAddToCanvasModal } = useNoesis();

  const [evidenceList, setEvidenceList] = useState<Evidence[]>([]);
  const [subjectEntity, setSubjectEntity] = useState<Entity | null>(null);
  const [objectEntity, setObjectEntity] = useState<Entity | null>(null);
  const [contradictions, setContradictions] = useState<Claim[]>([]);
  const [docsById, setDocsById] = useState<Record<string, Document>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!claim) {
      setEvidenceList([]);
      setSubjectEntity(null);
      setObjectEntity(null);
      setContradictions([]);
      setDocsById({});
      return;
    }

    let cancelled = false;
    setLoading(true);

    const localSub = entities.find((e) => e.id === claim.subject_id) || null;
    const localObj = entities.find((e) => e.id === claim.object_id) || null;
    const localDocs: Record<string, Document> = {};
    for (const d of documents) localDocs[d.id] = d;

    Promise.all([
      api.getClaimEvidence(claim.id).catch(() => []),
      localSub ? Promise.resolve(localSub) : api.getEntity(claim.subject_id).catch(() => null),
      localObj ? Promise.resolve(localObj) : api.getEntity(claim.object_id).catch(() => null),
    ])
      .then(async ([evs, sub, obj]) => {
        if (cancelled) return;
        setEvidenceList(evs);
        setSubjectEntity(sub);
        setObjectEntity(obj);

        if (claim.contradiction_ids && claim.contradiction_ids.length > 0) {
          setContradictions(claims.filter((c) => claim.contradiction_ids.includes(c.id)));
        } else {
          setContradictions([]);
        }

        const missingDocIds = Array.from(
          new Set(evs.map((e) => e.document_id).filter((id) => !localDocs[id]))
        );
        for (const docId of missingDocIds) {
          try {
            const d = await api.getDocument(docId);
            localDocs[docId] = d;
          } catch {
            // Document unavailable
          }
        }
        if (!cancelled) setDocsById(localDocs);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [claim, claims, documents, entities]);

  if (!claim) return null;

  const isNegated = claim.polarity === 'negated';
  const hasContradictions = contradictions.length > 0;

  return (
    <div
      className="fixed inset-y-0 right-0 w-full max-w-xl bg-[#1B1B19] border-l border-[#343430] shadow-2xl z-50 flex flex-col font-sans"
      role="dialog"
      aria-modal="true"
      aria-label="Global Evidence Inspector"
    >
      {/* Header */}
      <div className="h-16 px-5 border-b border-[#343430] flex items-center justify-between bg-[#242422] flex-shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#D97757]/12 border border-[#D97757]/30 flex items-center justify-center text-[#D97757] flex-shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[14.5px] font-semibold text-[#F0EEE6] truncate">
              Evidence Inspector
            </h2>
            <p className="text-[11.5px] text-[#7E7C75] truncate">
              Claim {claim.id} · {claim.predicate}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close evidence inspector"
          className="p-1.5 rounded-md text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#2C2C29] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* Associated Claim Summary */}
        <div className="p-4 rounded-xl bg-[#242422] border border-[#343430] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] uppercase tracking-wider text-[#7E7C75]">
              Associated Claim
            </span>
            <div className="flex items-center gap-2">
              <span
                className={`text-[11px] px-2 py-0.5 rounded border font-medium ${
                  isNegated
                    ? 'bg-[#D96B57]/12 text-[#E58A78] border-[#D96B57]/30'
                    : 'bg-[#5E9E7C]/12 text-[#7BC29A] border-[#5E9E7C]/30'
                }`}
              >
                {isNegated ? 'Opposing / Negated' : 'Supporting / Affirmed'}
              </span>
              <span className="text-[11px] bg-[#141413] text-[#B0AEA6] px-2 py-0.5 rounded border border-[#343430]">
                Confidence {(claim.confidence * 100).toFixed(0)}%
              </span>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 text-[13px]">
            {subjectEntity ? (
              <EntityChip entity={subjectEntity} compact />
            ) : (
              <button
                type="button"
                onClick={() => subjectEntity && onSelectEntity?.(subjectEntity)}
                className="px-2.5 py-1 rounded bg-[#141413] border border-[#343430] text-[#F0EEE6]"
              >
                {claim.subject_id}
              </button>
            )}

            <span className="px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[#D97757] text-[11.5px] font-medium">
              {claim.predicate}
            </span>

            {objectEntity ? (
              <EntityChip entity={objectEntity} compact />
            ) : (
              <button
                type="button"
                onClick={() => objectEntity && onSelectEntity?.(objectEntity)}
                className="px-2.5 py-1 rounded bg-[#141413] border border-[#343430] text-[#F0EEE6]"
              >
                {claim.object_id}
              </button>
            )}
          </div>

          {/* Temporal, Modality & Attribution Metadata */}
          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#B0AEA6] pt-2 border-t border-[#343430]/80">
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#D99B43]" />
              Temporal scope:{' '}
              <strong className="text-[#F0EEE6] font-medium">
                {claim.temporal_scope || 'Unspecified'}
              </strong>
            </span>
            <span>
              Modality:{' '}
              <strong className="text-[#F0EEE6] font-medium">
                {claim.modality || 'certain'}
              </strong>
            </span>
            {claim.attribution && (
              <span>
                Attribution: <strong className="text-[#F0EEE6] font-medium">{claim.attribution}</strong>
              </span>
            )}
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-2 border-t border-[#343430]/80">
            <button
              type="button"
              onClick={() => {
                onClose();
                exploreInAtlas({ claimId: claim.id, entityId: claim.subject_id });
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#141413] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5 transition-colors"
            >
              <Network className="w-3.5 h-3.5 text-[#5E9E7C]" />
              Explore relationship in Atlas
            </button>
            <button
              type="button"
              onClick={() => {
                openAddToCanvasModal({
                  nodeType: 'CLAIM',
                  title: `${subjectEntity?.canonical_name || claim.subject_id} ${claim.predicate} ${objectEntity?.canonical_name || claim.object_id}`,
                  subtitle: `${claim.polarity} · ${(claim.confidence * 100).toFixed(0)}% conf`,
                  referenceId: claim.id,
                  entityIds: [claim.subject_id, claim.object_id],
                  claimIds: [claim.id],
                  evidenceIds: evidenceList.map((e) => e.id),
                  documentIds: Array.from(new Set(evidenceList.map((e) => e.document_id))),
                });
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#141413] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5 transition-colors"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
              Add to Investigation Canvas
            </button>
          </div>
        </div>

        {/* Epistemic Grounding Notice */}
        <div className="p-3 rounded-lg bg-[#242422] border border-[#343430] text-[12px] text-[#B0AEA6] flex items-start gap-2.5">
          <HelpCircle className="w-4 h-4 text-[#D97757] mt-0.5 flex-shrink-0" />
          <p className="leading-relaxed">
            Exact character offsets confirm verbatim quotation presence in the stored source document. Quotation presence establishes attribution to a document, not absolute factual truth.
          </p>
        </div>

        {/* Contradictions Section */}
        {hasContradictions && (
          <div className="p-4 rounded-xl bg-[#D96B57]/10 border border-[#D96B57]/30 space-y-2.5">
            <div className="flex items-center gap-2 text-[#E58A78]">
              <ShieldAlert className="w-4 h-4" />
              <h3 className="text-[12.5px] font-medium uppercase tracking-wider">
                Conflicting Claims Detected ({contradictions.length})
              </h3>
            </div>
            <div className="space-y-2">
              {contradictions.map((conflict) => {
                const cObj = entities.find((e) => e.id === conflict.object_id);
                return (
                  <div
                    key={conflict.id}
                    className="p-2.5 rounded-lg bg-[#141413] border border-[#D96B57]/25 text-[12px] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <span className="text-[#F0EEE6] font-medium">
                        {conflict.predicate} {cObj?.canonical_name || conflict.object_id}
                      </span>
                      <span className="text-[#7E7C75] ml-2">
                        ({conflict.polarity}
                        {conflict.temporal_scope ? ` · ${conflict.temporal_scope}` : ''})
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Evidence Records */}
        <div className="space-y-3">
          <h3 className="text-[12px] font-medium text-[#B0AEA6] uppercase tracking-wider flex items-center gap-2">
            <Layers className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Source Evidence Records ({evidenceList.length})</span>
          </h3>

          {loading ? (
            <div className="p-6 text-center text-[12.5px] text-[#7E7C75]">
              Loading verbatim quotations...
            </div>
          ) : evidenceList.length === 0 ? (
            <div className="p-4 rounded-lg bg-[#242422] border border-[#343430] text-[12.5px] text-[#7E7C75]">
              No source quotations linked to this claim.
            </div>
          ) : (
            <div className="space-y-4">
              {evidenceList.map((ev, index) => {
                const doc = docsById[ev.document_id];
                const sourceTitle = doc?.title || ev.document_id;
                const evOpposing =
                  ev.classification === 'OPPOSING' || isNegated;
                const exactOffsetVerified =
                  Boolean(doc?.raw_text) &&
                  doc.raw_text.slice(ev.char_offset_start, ev.char_offset_end) === ev.quote;

                return (
                  <div
                    key={ev.id || index}
                    className="p-4 rounded-xl bg-[#242422] border border-[#343430] space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[#F0EEE6] truncate">
                          {sourceTitle}
                        </div>
                        <div className="text-[11px] text-[#7E7C75]">
                          {ev.document_id}
                          {doc?.source_type === 'synthetic' ? ' · Synthetic Demo Source' : ''}
                          {ev.page ? ` · Page ${ev.page}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectDocument(ev.document_id);
                        }}
                        className="text-[12px] text-[#D97757] hover:text-[#E08A6C] flex items-center gap-1 flex-shrink-0"
                      >
                        <span>Open source</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Exact Quotation */}
                    <blockquote className="pl-3 border-l-2 border-[#D97757] text-[13px] text-[#F0EEE6] bg-[#141413]/70 py-2 pr-3 rounded-r">
                      "{ev.quote}"
                    </blockquote>

                    {/* Offset, Classification, Modality */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded border ${
                          evOpposing
                            ? 'bg-[#D96B57]/12 text-[#E58A78] border-[#D96B57]/30'
                            : 'bg-[#5E9E7C]/12 text-[#7BC29A] border-[#5E9E7C]/30'
                        }`}
                      >
                        {ev.classification || (evOpposing ? 'Opposing' : 'Supporting')}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[#B0AEA6]">
                        Offsets [{ev.char_offset_start} : {ev.char_offset_end}]
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[#B0AEA6]">
                        Modality: {ev.modality || claim.modality || 'certain'}
                      </span>
                      {doc?.raw_text && (
                        <span
                          className={`px-2 py-0.5 rounded border ${
                            exactOffsetVerified
                              ? 'bg-[#5E9E7C]/10 text-[#7BC29A] border-[#5E9E7C]/25'
                              : 'bg-[#D99B43]/10 text-[#E3B065] border-[#D99B43]/25'
                          }`}
                        >
                          {exactOffsetVerified ? 'Offset match confirmed' : 'Offset mismatch'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          openAddToCanvasModal({
                            nodeType: 'EVIDENCE',
                            title: ev.quote.slice(0, 110),
                            subtitle: `${sourceTitle} [${ev.char_offset_start}:${ev.char_offset_end}]`,
                            referenceId: ev.id,
                            claimIds: [ev.claim_id],
                            evidenceIds: [ev.id],
                            documentIds: [ev.document_id],
                          })
                        }
                        className="text-[11px] text-[#D97757] hover:underline flex items-center gap-1"
                      >
                        <LayoutGrid className="w-3 h-3" />
                        <span>Add Evidence to Canvas</span>
                      </button>
                    </div>

                    {/* Surrounding Source Context */}
                    {doc?.raw_text && (
                      <div className="pt-2 border-t border-[#343430]/70">
                        <span className="text-[11px] text-[#7E7C75] block mb-1">
                          Surrounding excerpt
                        </span>
                        <p className="text-[12px] text-[#B0AEA6] bg-[#141413] p-2.5 rounded-md border border-[#343430] leading-relaxed whitespace-pre-wrap">
                          {doc.raw_text.substring(
                            Math.max(0, ev.char_offset_start - 70),
                            ev.char_offset_start
                          )}
                          <mark className="bg-[#D97757]/25 text-[#F0EEE6] px-1 rounded">
                            {ev.quote}
                          </mark>
                          {doc.raw_text.substring(
                            ev.char_offset_end,
                            Math.min(doc.raw_text.length, ev.char_offset_end + 70)
                          )}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
