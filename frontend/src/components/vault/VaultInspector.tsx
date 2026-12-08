import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  Building2,
  Compass,
  Cpu,
  ExternalLink,
  FileText,
  FlaskConical,
  HelpCircle,
  Layers,
  LayoutGrid,
  MapPin,
  Network,
  ShieldAlert,
  User,
} from 'lucide-react';
import { Claim, Document, Entity, EntityType } from '../../types';
import { useNoesis } from '../../context/NoesisContext';
import { TYPE_COLORS } from '../graph/graphCommon';
import {
  DocumentIntelligenceSummary,
  ValidatedEvidenceSpan,
} from './vaultUtils';

interface VaultInspectorProps {
  document: Document | null;
  intelligence: DocumentIntelligenceSummary | null;
  entityMap: Map<string, Entity>;
  selectedEntity: Entity | null;
  selectedClaim: Claim | null;
  onSelectEntity: (entity: Entity | null) => void;
  onSelectClaim: (claim: Claim | null) => void;
  onSelectEvidenceSpan: (span: ValidatedEvidenceSpan) => void;
  onSelectRelatedDocument: (doc: Document) => void;
  onViewInAtlas: (opts: { entityId?: string; claimId?: string }) => void;
  onInvestigate: (opts: { entity?: Entity; claim?: Claim }) => void;
  onInspectEvidenceDrawer: (claim: Claim) => void;
  onTestSourceInStressLab: () => void;
  onViewConflictsInRadar: () => void;
}

function renderEntityIcon(type: EntityType) {
  switch (type) {
    case 'PERSON':
      return <User className="w-3.5 h-3.5 text-[#6B8AFD]" />;
    case 'ORGANIZATION':
      return <Building2 className="w-3.5 h-3.5 text-[#8B5CF6]" />;
    case 'PROJECT':
      return <Layers className="w-3.5 h-3.5 text-[#D97757]" />;
    case 'TECHNOLOGY':
      return <Cpu className="w-3.5 h-3.5 text-[#5E9E7C]" />;
    case 'LOCATION':
      return <MapPin className="w-3.5 h-3.5 text-[#4B93A6]" />;
    case 'PUBLICATION':
      return <BookOpen className="w-3.5 h-3.5 text-[#A35D6A]" />;
    default:
      return <HelpCircle className="w-3.5 h-3.5 text-[#8C8B82]" />;
  }
}

export const VaultInspector: React.FC<VaultInspectorProps> = ({
  document,
  intelligence,
  entityMap,
  selectedEntity,
  selectedClaim,
  onSelectEntity,
  onSelectClaim,
  onSelectEvidenceSpan,
  onSelectRelatedDocument,
  onViewInAtlas,
  onInvestigate,
  onInspectEvidenceDrawer,
  onTestSourceInStressLab,
  onViewConflictsInRadar,
}) => {
  const { openAddToCanvasModal } = useNoesis();
  if (!document || !intelligence) {
    return (
      <aside className="w-[320px] flex-shrink-0 h-full border-l border-[#343430] bg-[#1B1B19] p-6 flex items-center justify-center text-center text-[12px] text-[#A6A59F]">
        Select a document to inspect extracted entities, relationships, and provenance.
      </aside>
    );
  }

  // Contextual Entity View
  if (selectedEntity) {
    const colors = TYPE_COLORS[selectedEntity.type] || TYPE_COLORS.DEFAULT;
    const entityClaims = intelligence.claims.filter(
      (c) => c.subject_id === selectedEntity.id || c.object_id === selectedEntity.id
    );

    return (
      <aside
        aria-label="Extracted knowledge inspector"
        className="w-[332px] flex-shrink-0 h-full border-l border-[#343430] bg-[#1B1B19] flex flex-col overflow-hidden"
      >
        <div className="p-3.5 border-b border-[#343430] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectEntity(null)}
            className="inline-flex items-center gap-1.5 text-[11.5px] text-[#A6A59F] hover:text-[#F0EEE6]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Document overview</span>
          </button>
          <span
            className="text-[10px] font-medium uppercase px-2 py-0.5 rounded border"
            style={{
              backgroundColor: colors.glow,
              borderColor: colors.border,
              color: colors.text,
            }}
          >
            {selectedEntity.type}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg border border-[#343430] bg-[#242422] flex items-center justify-center shrink-0">
              {renderEntityIcon(selectedEntity.type)}
            </div>
            <div>
              <h3 className="text-[15px] font-semibold text-[#F0EEE6] leading-snug">
                {selectedEntity.canonical_name}
              </h3>
              {selectedEntity.description && (
                <p className="mt-1 text-[12px] leading-relaxed text-[#A6A59F]">
                  {selectedEntity.description}
                </p>
              )}
            </div>
          </div>

          {selectedEntity.aliases && selectedEntity.aliases.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selectedEntity.aliases.map((alias) => (
                <span
                  key={alias}
                  className="px-2 py-0.5 rounded border border-[#343430] bg-[#141413] text-[10.5px] text-[#A6A59F]"
                >
                  {alias}
                </span>
              ))}
            </div>
          )}

          {/* Compact Actions */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onViewInAtlas({ entityId: selectedEntity.id })}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[11.5px] font-medium text-[#F0EEE6] transition-colors"
            >
              <Network className="w-3.5 h-3.5 text-[#D97757]" />
              <span>View in Atlas</span>
            </button>
            <button
              type="button"
              onClick={() => onInvestigate({ entity: selectedEntity })}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[11.5px] font-medium text-[#F0EEE6] transition-colors"
            >
              <Compass className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Investigate</span>
            </button>
          </div>

          {/* Associated Claims in Document */}
          <div className="space-y-2 pt-2 border-t border-[#343430]">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#A6A59F]">
              Claims in this source ({entityClaims.length})
            </div>
            {entityClaims.map((clm) => {
              const sub = entityMap.get(clm.subject_id);
              const obj = entityMap.get(clm.object_id);
              return (
                <button
                  key={clm.id}
                  type="button"
                  onClick={() => onSelectClaim(clm)}
                  className="w-full text-left rounded-lg border border-[#343430] bg-[#141413] hover:border-[#D97757]/60 p-2.5 space-y-1 transition-colors"
                >
                  <div className="text-[11px] font-mono text-[#D97757]">
                    {clm.polarity === 'negated' ? `¬ ${clm.predicate}` : clm.predicate}
                  </div>
                  <div className="text-[12px] text-[#F0EEE6]">
                    {sub?.canonical_name || clm.subject_id} → {obj?.canonical_name || clm.object_id}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    );
  }

  // Contextual Claim / Relationship View
  if (selectedClaim) {
    const sub = entityMap.get(selectedClaim.subject_id);
    const obj = entityMap.get(selectedClaim.object_id);
    const matchingSpan = intelligence.validatedSpans.find(
      (s) => s.claim?.id === selectedClaim.id
    );
    const claimEv = intelligence.evidence.filter((e) => e.claim_id === selectedClaim.id);
    const isContradicted =
      (selectedClaim.contradiction_ids && selectedClaim.contradiction_ids.length > 0) ||
      selectedClaim.polarity === 'negated';

    return (
      <aside
        aria-label="Extracted knowledge inspector"
        className="w-[332px] flex-shrink-0 h-full border-l border-[#343430] bg-[#1B1B19] flex flex-col overflow-hidden"
      >
        <div className="p-3.5 border-b border-[#343430] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectClaim(null)}
            className="inline-flex items-center gap-1.5 text-[11.5px] text-[#A6A59F] hover:text-[#F0EEE6]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Document overview</span>
          </button>
          <span className="font-mono text-[10.5px] text-[#5E9E7C]">
            {(selectedClaim.confidence * 100).toFixed(0)}% conf
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="rounded-xl border border-[#343430] bg-[#141413] p-3.5 space-y-2">
            <div className="text-[10.5px] uppercase tracking-wider text-[#A6A59F]">
              Relationship Claim
            </div>
            <div className="space-y-1 text-[12.5px]">
              <button
                type="button"
                onClick={() => sub && onSelectEntity(sub)}
                className="block font-medium text-[#F0EEE6] hover:text-[#D97757]"
              >
                {sub?.canonical_name || selectedClaim.subject_id}
              </button>
              <div className="inline-block font-mono text-[11px] px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[#D97757]">
                {selectedClaim.polarity === 'negated'
                  ? `¬ ${selectedClaim.predicate}`
                  : selectedClaim.predicate}
              </div>
              <button
                type="button"
                onClick={() => obj && onSelectEntity(obj)}
                className="block font-medium text-[#F0EEE6] hover:text-[#D97757]"
              >
                {obj?.canonical_name || selectedClaim.object_id}
              </button>
            </div>
          </div>

          {isContradicted && (
            <div className="rounded-lg border border-[#D46A5E]/45 bg-[#D46A5E]/10 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#E07A7A]">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Contradicting evidence detected</span>
              </div>
              <button
                type="button"
                onClick={onViewConflictsInRadar}
                className="text-[11px] text-[#F0EEE6] underline hover:text-[#D97757]"
              >
                Open in Conflict Radar
              </button>
            </div>
          )}

          {/* Supporting Quotations */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#A6A59F]">
              Supporting quotation ({claimEv.length})
            </div>
            {claimEv.map((ev) => (
              <div
                key={ev.id}
                className="rounded-lg border border-[#343430] bg-[#141413] p-3 space-y-2"
              >
                <p className="text-[12px] leading-relaxed text-[#F0EEE6] border-l-2 border-[#5E9E7C] pl-2.5">
                  &ldquo;{ev.quote}&rdquo;
                </p>
                <div className="flex items-center justify-between text-[10.5px] text-[#A6A59F]">
                  <span className="font-mono">
                    [{ev.char_offset_start}:{ev.char_offset_end}]
                  </span>
                  {matchingSpan && (
                    <button
                      type="button"
                      onClick={() => onSelectEvidenceSpan(matchingSpan)}
                      className="text-[#D97757] hover:underline"
                    >
                      Highlight in reader
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Functional Cross-Module Actions */}
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#343430]">
            <button
              type="button"
              onClick={() => onViewInAtlas({ claimId: selectedClaim.id })}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[11px] font-medium text-[#F0EEE6] whitespace-nowrap transition-colors"
            >
              <Network className="w-3.5 h-3.5 text-[#D97757] shrink-0" />
              <span>View in Atlas</span>
            </button>
            <button
              type="button"
              onClick={() => onInvestigate({ claim: selectedClaim })}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[11px] font-medium text-[#F0EEE6] whitespace-nowrap transition-colors"
            >
              <Compass className="w-3.5 h-3.5 text-[#D97757] shrink-0" />
              <span>Investigate</span>
            </button>
            <button
              type="button"
              onClick={() => onInspectEvidenceDrawer(selectedClaim)}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2 rounded-md border border-[#343430] bg-[#242422] hover:border-[#5E9E7C] text-[11px] font-medium text-[#F0EEE6] whitespace-nowrap transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#5E9E7C] shrink-0" />
              <span>Inspect evidence</span>
            </button>
            <button
              type="button"
              onClick={onTestSourceInStressLab}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[11px] font-medium text-[#F0EEE6] whitespace-nowrap transition-colors"
            >
              <FlaskConical className="w-3.5 h-3.5 text-[#D97757] shrink-0" />
              <span>Test source</span>
            </button>
          </div>
        </div>
      </aside>
    );
  }

  // Default Document Intelligence Overview
  return (
    <aside
      aria-label="Extracted knowledge inspector"
      className="w-[332px] flex-shrink-0 h-full border-l border-[#343430] bg-[#1B1B19] flex flex-col overflow-hidden"
    >
      <div className="p-3.5 border-b border-[#343430]">
        <div className="text-[11px] font-medium uppercase tracking-wider text-[#D97757]">
          Source Intelligence
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1.5 text-center">
          <div className="rounded-lg border border-[#343430] bg-[#141413] py-1.5">
            <div className="text-[14px] font-semibold text-[#F0EEE6]">
              {intelligence.entities.length}
            </div>
            <div className="text-[10px] text-[#A6A59F]">Entities</div>
          </div>
          <div className="rounded-lg border border-[#343430] bg-[#141413] py-1.5">
            <div className="text-[14px] font-semibold text-[#F0EEE6]">
              {intelligence.claims.length}
            </div>
            <div className="text-[10px] text-[#A6A59F]">Claims</div>
          </div>
          <div className="rounded-lg border border-[#343430] bg-[#141413] py-1.5">
            <div className="text-[14px] font-semibold text-[#5E9E7C]">
              {intelligence.evidence.length}
            </div>
            <div className="text-[10px] text-[#A6A59F]">Evidence</div>
          </div>
          <div className="rounded-lg border border-[#343430] bg-[#141413] py-1.5">
            <div
              className={`text-[14px] font-semibold ${
                intelligence.contradictions.length > 0 ? 'text-[#E07A7A]' : 'text-[#A6A59F]'
              }`}
            >
              {intelligence.contradictions.length}
            </div>
            <div className="text-[10px] text-[#A6A59F]">Conflicts</div>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Extracted Entities */}
        <section className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-[#A6A59F]">
            <span>Extracted entities</span>
            <span>{intelligence.entities.length}</span>
          </div>
          {intelligence.entities.length === 0 ? (
            <p className="text-[12px] text-[#787771]">No entities indexed from this source.</p>
          ) : (
            <div className="space-y-1">
              {intelligence.entities.map((ent) => (
                <button
                  key={ent.id}
                  type="button"
                  onClick={() => onSelectEntity(ent)}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-transparent hover:border-[#343430] hover:bg-[#242422] text-left transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {renderEntityIcon(ent.type)}
                    <span className="text-[12.5px] text-[#F0EEE6] truncate">
                      {ent.canonical_name}
                    </span>
                  </span>
                  <span className="text-[10px] text-[#A6A59F] shrink-0">{ent.type}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Relationships */}
        <section className="space-y-2 pt-3 border-t border-[#343430]">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-[#A6A59F]">
            <span>Relationships</span>
            <span>{intelligence.claims.length}</span>
          </div>
          {intelligence.claims.length === 0 ? (
            <p className="text-[12px] text-[#787771]">No relationships extracted yet.</p>
          ) : (
            <div className="space-y-1.5">
              {intelligence.claims.map((clm) => {
                const sub = entityMap.get(clm.subject_id);
                const obj = entityMap.get(clm.object_id);
                const span = intelligence.validatedSpans.find((s) => s.claim?.id === clm.id);
                return (
                  <button
                    key={clm.id}
                    type="button"
                    onClick={() => {
                      if (span) onSelectEvidenceSpan(span);
                      else onSelectClaim(clm);
                    }}
                    className="w-full text-left rounded-lg border border-[#343430]/80 bg-[#141413] hover:border-[#D97757]/60 p-2.5 space-y-1 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-mono text-[#D97757]">
                        {clm.polarity === 'negated' ? `¬ ${clm.predicate}` : clm.predicate}
                      </span>
                      <span className="font-mono text-[#5E9E7C]">
                        {(clm.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="text-[12px] text-[#F0EEE6] truncate">
                      {sub?.canonical_name || clm.subject_id} →{' '}
                      {obj?.canonical_name || clm.object_id}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Supporting Evidence Snippets */}
        <section className="space-y-2 pt-3 border-t border-[#343430]">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-[#A6A59F]">
            <span>Supporting evidence</span>
            <span>{intelligence.validatedSpans.length}</span>
          </div>
          {intelligence.validatedSpans.length === 0 ? (
            <p className="text-[12px] text-[#787771]">No anchored quotations available.</p>
          ) : (
            <div className="space-y-1.5">
              {intelligence.validatedSpans.map((sp) => (
                <button
                  key={sp.evidence.id}
                  type="button"
                  onClick={() => onSelectEvidenceSpan(sp)}
                  className="w-full text-left rounded-lg border border-[#343430]/80 bg-[#141413] hover:border-[#5E9E7C] p-2.5 space-y-1 transition-colors"
                >
                  <p className="text-[11.5px] leading-snug text-[#F0EEE6] line-clamp-2">
                    &ldquo;{sp.evidence.quote}&rdquo;
                  </p>
                  <div className="flex items-center justify-between text-[10px] text-[#A6A59F] font-mono">
                    <span>[{sp.start}:{sp.end}]</span>
                    <span className="text-[#5E9E7C]">Scroll to span</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Related Documents (strictly via shared entities or claims) */}
        {intelligence.relatedDocuments.length > 0 && (
          <section className="space-y-2 pt-3 border-t border-[#343430]">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#A6A59F]">
              Related sources
            </div>
            <div className="space-y-1.5">
              {intelligence.relatedDocuments.map((rel) => (
                <button
                  key={rel.document.id}
                  type="button"
                  onClick={() => onSelectRelatedDocument(rel.document)}
                  className="w-full text-left rounded-lg border border-[#343430]/80 bg-[#141413] hover:border-[#D97757]/60 p-2.5 space-y-1 transition-colors"
                >
                  <div className="flex items-start gap-2">
                    <FileText className="w-3.5 h-3.5 text-[#D97757] shrink-0 mt-0.5" />
                    <span className="text-[12px] font-medium text-[#F0EEE6] line-clamp-1">
                      {rel.document.title}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-[#A6A59F] pl-5">
                    {rel.sharedEntities.length > 0 && (
                      <span>
                        Shares {rel.sharedEntities.slice(0, 2).map((e) => e.canonical_name).join(', ')}
                        {rel.sharedEntities.length > 2 ? ` +${rel.sharedEntities.length - 2}` : ''}
                      </span>
                    )}
                    {rel.sharedClaimCount > 0 && (
                      <span> · {rel.sharedClaimCount} shared claim{rel.sharedClaimCount === 1 ? '' : 's'}</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Quick Actions Footer */}
        <section className="pt-3 border-t border-[#343430] grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              onViewInAtlas({
                entityId: intelligence.entities[0]?.id,
              })
            }
            disabled={intelligence.entities.length === 0}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] disabled:opacity-40 text-[11.5px] font-medium text-[#F0EEE6]"
          >
            <Network className="w-3.5 h-3.5 text-[#D97757]" />
            <span>View in Atlas</span>
          </button>

          <button
            type="button"
            onClick={onTestSourceInStressLab}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[11.5px] font-medium text-[#F0EEE6]"
          >
            <FlaskConical className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Test source</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openAddToCanvasModal({
                nodeType: 'DOCUMENT',
                title: document.title,
                subtitle: `${document.source_type} · ${document.publication_date || 'Undated'}`,
                referenceId: document.id,
                documentIds: [document.id],
                entityIds: intelligence.entities.map((e) => e.id),
                claimIds: intelligence.claims.map((c) => c.id),
              })
            }
            className="col-span-2 inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[11.5px] font-medium text-[#F0EEE6]"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Add to Investigation Canvas</span>
          </button>
        </section>
      </div>
    </aside>
  );
};
