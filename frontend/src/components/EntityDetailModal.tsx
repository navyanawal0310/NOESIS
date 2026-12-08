import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Calendar,
  Check,
  Compass,
  Copy,
  ExternalLink,
  FileSearch,
  GitCompare,
  GitFork,
  LayoutGrid,
  Loader2,
  Network,
  ShieldAlert,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { Entity, EntityProfileResponse } from '../types';
import { api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';
import { ENTITY_TYPE_STYLE } from './EntityChip';

interface EntityDetailModalProps {
  entity: Entity | null;
  onClose: () => void;
}

type ProfileTab = 'overview' | 'relationships' | 'evidence' | 'timeline' | 'discoveries';

export const EntityDetailModal: React.FC<EntityDetailModalProps> = ({ entity, onClose }) => {
  const {
    entities,
    claims,
    evidence,
    documents,
    exploreInAtlas,
    openTimelineForEntity,
    launchInvestigation,
    inspectClaimById,
    openDocumentInVault,
    savedEntityIds,
    toggleSaveEntity,
    setSelectedEntity,
    openAddToCanvasModal,
  } = useNoesis();

  const [tab, setTab] = useState<ProfileTab>('overview');
  const [profile, setProfile] = useState<EntityProfileResponse | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!entity) {
      setProfile(null);
      return;
    }
    let mounted = true;
    setTab('overview');
    setLoadingProfile(true);
    api
      .getAtlasEntityProfile(entity.id)
      .then((res) => {
        if (mounted) setProfile(res);
      })
      .catch(() => {
        if (mounted) setProfile(null);
      })
      .finally(() => {
        if (mounted) setLoadingProfile(false);
      });
    return () => {
      mounted = false;
    };
  }, [entity?.id]);

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  // Local fallback computation if backend offline
  const localFallback = useMemo(() => {
    if (!entity) return null;
    const relClaims = claims.filter((c) => c.subject_id === entity.id || c.object_id === entity.id);
    const relClaimIds = new Set(relClaims.map((c) => c.id));
    const evs = evidence.filter((ev) => relClaimIds.has(ev.claim_id));
    const docIds = Array.from(new Set(evs.map((ev) => ev.document_id)));
    return {
      relationships: relClaims.map((c) => {
        const out = c.subject_id === entity.id;
        const otherId = out ? c.object_id : c.subject_id;
        const other = entityMap.get(otherId);
        return {
          claim_id: c.id,
          predicate: c.predicate,
          direction: (out ? 'outgoing' : 'incoming') as 'outgoing' | 'incoming',
          polarity: c.polarity,
          temporal_scope: c.temporal_scope ?? null,
          modality: c.modality ?? null,
          is_eligible_positive: c.polarity === 'affirmed',
          is_disputed: (c.contradiction_ids?.length || 0) > 0 || c.polarity === 'negated',
          evidence_count: evs.filter((ev) => ev.claim_id === c.id).length,
          document_ids: Array.from(new Set(evs.filter((ev) => ev.claim_id === c.id).map((e) => e.document_id))),
          neighbor: other
            ? { id: other.id, canonical_name: other.canonical_name, type: other.type }
            : { id: otherId, canonical_name: otherId, type: 'CONCEPT' },
        };
      }),
      evidence: evs,
      docs: docIds
        .map((id) => documents.find((d) => d.id === id))
        .filter(Boolean)
        .map((d) => ({ id: d!.id, title: d!.title, source_type: d!.source_type, publication_date: d!.publication_date })),
    };
  }, [entity, claims, evidence, documents, entityMap]);

  if (!entity) return null;

  const style = ENTITY_TYPE_STYLE[entity.type] || ENTITY_TYPE_STYLE.DEFAULT;
  const isSaved = savedEntityIds.includes(entity.id);
  const relationships = profile?.relationships || localFallback?.relationships || [];
  const evRecords = profile?.evidence_records || localFallback?.evidence || [];
  const supDocs = profile?.supporting_documents || localFallback?.docs || [];
  const connectedGroups = profile?.connected_by_type || {};
  const coverage = profile?.coverage;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(entity.canonical_name);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Entity profile for ${entity.canonical_name}`}
      data-testid="entity-profile-modal"
      onClick={onClose}
    >
      <div
        className="bg-[#1B1B19] border border-[#343430] rounded-xl max-w-3xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-[#F0EEE6]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#343430] bg-[#141413] flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${style.dot}`} />
              <h3 className="text-[18px] font-serif font-medium text-[#F0EEE6]">
                {entity.canonical_name}
              </h3>
              <span className={`text-[10.5px] font-mono uppercase px-2 py-0.5 rounded border ${style.badge}`}>
                {entity.type}
              </span>
              {coverage && (
                <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[#A6A59F]">
                  {coverage.coverage_category}
                </span>
              )}
              {profile?.community && (
                <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-[#5E9E7C]/15 border border-[#5E9E7C]/40 text-[#74B091]">
                  {profile.community.label}
                </span>
              )}
            </div>
            <p className="text-[11.5px] font-mono text-[#7E7C75]">
              {entity.id} · {relationships.length} relationships · {supDocs.length} sources · {evRecords.length} evidence records
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={() =>
                openAddToCanvasModal({
                  nodeType: 'ENTITY',
                  title: entity.canonical_name,
                  subtitle: `${entity.type} · ${relationships.length} relationships`,
                  referenceId: entity.id,
                  entityIds: [entity.id],
                  documentIds: supDocs.map((d: any) => d.id),
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border bg-[#242422] border-[#343430] text-[#E6E4DC] hover:border-[#D97757] text-[11.5px] transition-colors"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Add to Investigation Canvas</span>
            </button>
            <button
              type="button"
              onClick={() => toggleSaveEntity(entity)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-[11.5px] transition-colors ${
                isSaved
                  ? 'bg-[#D97757]/15 border-[#D97757]/50 text-[#D97757]'
                  : 'bg-[#242422] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              {isSaved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
              <span>{isSaved ? 'Saved' : 'Save entity'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close entity details"
              className="p-1.5 rounded-md text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#242422]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Sub-Navigation Tabs */}
        <div className="px-5 py-2 border-b border-[#343430] bg-[#1B1B19] flex flex-wrap items-center gap-1.5 text-[12px]">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'relationships', label: `Relationships (${relationships.length})` },
              { id: 'evidence', label: `Evidence & Docs (${evRecords.length})` },
              { id: 'timeline', label: `Timeline (${profile?.temporal_history.length || 0})` },
              { id: 'discoveries', label: `Discoveries (${profile?.relevant_discoveries.length || 0})` },
            ] as Array<{ id: ProfileTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1 rounded-md font-medium transition-colors ${
                tab === item.id
                  ? 'bg-[#242422] text-[#F0EEE6] border border-[#D97757]/50'
                  : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              {item.label}
            </button>
          ))}
          {loadingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D97757] ml-auto" />}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-[12.5px]">
          {tab === 'overview' && (
            <>
              {entity.description && (
                <p className="text-[13px] text-[#B0AEA6] leading-relaxed">{entity.description}</p>
              )}

              {/* Aliases */}
              <div className="space-y-1.5">
                <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] block">
                  Known Aliases
                </span>
                {entity.aliases && entity.aliases.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {entity.aliases.map((alias) => (
                      <span
                        key={alias}
                        className="px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[11.5px] text-[#B0AEA6] flex items-center gap-1"
                      >
                        <Tag className="w-3 h-3 text-[#7E7C75]" />
                        {alias}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-[12px] text-[#7E7C75] italic">No aliases recorded in index.</span>
                )}
              </div>

              {/* Coverage Breakdown */}
              {coverage && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                  <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px] uppercase">Supporting Claims</span>
                    <span className="text-[#F0EEE6] text-[14px] font-semibold">{coverage.supporting_claim_count}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px] uppercase">Eligible Quotes</span>
                    <span className="text-[#5E9E7C] text-[14px] font-semibold">{coverage.eligible_evidence_count}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px] uppercase">Unique Docs</span>
                    <span className="text-[#F0EEE6] text-[14px] font-semibold">{coverage.unique_supporting_documents}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px] uppercase">Conflicts / Uncert.</span>
                    <span className="text-[#E58A78] text-[14px] font-semibold">
                      {coverage.conflicting_evidence_count} / {coverage.uncertain_claims_count}
                    </span>
                  </div>
                </div>
              )}

              {/* Associated Entities by Type */}
              {Object.keys(connectedGroups).length > 0 && (
                <div className="space-y-3">
                  <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] block">
                    Associated Entities by Category
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {Object.entries(connectedGroups).map(([cat, items]) => (
                      <div key={cat} className="p-3 rounded-lg bg-[#141413] border border-[#343430] space-y-1.5">
                        <span className="text-[10.5px] font-mono uppercase text-[#D97757] block">
                          {cat} ({items.length})
                        </span>
                        <div className="space-y-1">
                          {items.slice(0, 5).map((item) => (
                            <button
                              key={`${item.id}_${item.claim_id}`}
                              type="button"
                              onClick={() => {
                                const target = entityMap.get(item.id);
                                if (target) setSelectedEntity(target);
                              }}
                              className="w-full text-left px-2 py-1 rounded bg-[#1B1B19] hover:bg-[#242422] flex items-center justify-between gap-2 text-[11.5px]"
                            >
                              <span className="text-[#F0EEE6] truncate">{item.canonical_name}</span>
                              <span className="font-mono text-[10px] text-[#7E7C75] flex-shrink-0">
                                {item.direction === 'outgoing' ? '→ ' : '← '}
                                {item.predicate}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Conflicting Claims */}
              {profile && profile.conflicting_claims.length > 0 && (
                <div className="p-3 rounded-lg bg-[#D96B57]/10 border border-[#D96B57]/40 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-[#E58A78]">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Conflicting Claims ({profile.conflicting_claims.length})</span>
                  </div>
                  {profile.conflicting_claims.map((cc) => (
                    <div
                      key={cc.claim_id}
                      onClick={() => void inspectClaimById(cc.claim_id)}
                      className="p-2 rounded bg-[#141413] border border-[#343430] cursor-pointer hover:border-[#D97757] text-[11.5px]"
                    >
                      <span className="font-mono text-[#E58A78]">
                        {cc.predicate} ({cc.polarity})
                      </span>{' '}
                      → {cc.neighbor_name} {cc.temporal_scope ? `(${cc.temporal_scope})` : ''}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'relationships' && (
            <div className="space-y-2">
              {relationships.map((rel) => (
                <div
                  key={rel.claim_id}
                  onClick={() => void inspectClaimById(rel.claim_id)}
                  className="p-3 rounded-lg bg-[#141413] border border-[#343430] hover:border-[#D97757]/60 cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                      <span className="font-mono text-[10.5px] text-[#D97757]">
                        {rel.direction === 'outgoing' ? '→' : '←'} {rel.predicate}
                      </span>
                      <span className="font-medium text-[#F0EEE6]">{rel.neighbor.canonical_name}</span>
                      {rel.temporal_scope && (
                        <span className="font-mono text-[10.5px] text-[#62A4B5]">
                          ({rel.temporal_scope})
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] font-mono text-[#7E7C75]">
                      {rel.evidence_count} quote(s) · Docs: {rel.document_ids.join(', ') || 'None'}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] border flex-shrink-0 ${
                      rel.is_disputed
                        ? 'bg-[#D96B57]/15 border-[#D96B57]/40 text-[#E58A78]'
                        : rel.is_eligible_positive
                        ? 'bg-[#5E9E7C]/15 border-[#5E9E7C]/40 text-[#74B091]'
                        : 'bg-[#D99B43]/15 border-[#D99B43]/40 text-[#E3B065]'
                    }`}
                  >
                    {rel.is_disputed ? 'Disputed' : rel.is_eligible_positive ? 'Eligible' : 'Uncertain'}
                  </span>
                </div>
              ))}
            </div>
          )}

          {tab === 'evidence' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] block">
                  Supporting Documents ({supDocs.length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {supDocs.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => {
                        openDocumentInVault(doc.id);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#141413] hover:bg-[#242422] border border-[#343430] text-[11.5px] text-[#D97757]"
                    >
                      <span>{doc.id}</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] block">
                  Verbatim Quotations ({evRecords.length})
                </span>
                {evRecords.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-3 rounded-lg bg-[#141413] border-l-2 border-l-[#D97757] border border-[#343430] space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10.5px] font-mono text-[#7E7C75]">
                      <span className="text-[#D97757]">{ev.document_id}</span>
                      <span>
                        Offsets {ev.char_offset_start}–{ev.char_offset_end}
                      </span>
                    </div>
                    <blockquote className="text-[12px] italic text-[#F0EEE6]">"{ev.quote}"</blockquote>
                    <button
                      type="button"
                      onClick={() => void inspectClaimById(ev.claim_id)}
                      className="text-[10.5px] font-mono text-[#A6A59F] hover:text-[#D97757]"
                    >
                      Inspect claim evidence →
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'timeline' && (
            <div className="space-y-2">
              {!profile?.temporal_history || profile.temporal_history.length === 0 ? (
                <p className="text-[#7E7C75] italic">No explicit dated claims indexed for this entity.</p>
              ) : (
                profile.temporal_history.map((th) => (
                  <div
                    key={`${th.claim_id}_${th.raw_date}`}
                    onClick={() => void inspectClaimById(th.claim_id)}
                    className="p-3 rounded-lg bg-[#141413] border border-[#343430] hover:border-[#D97757]/50 cursor-pointer flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-medium text-[#F0EEE6]">
                        {th.predicate} · {th.neighbor_name}
                      </div>
                      <div className="text-[11px] font-mono text-[#7E7C75]">{th.direction}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-[#4B93A6]/15 border border-[#4B93A6]/35 font-mono text-[11px] text-[#62A4B5]">
                      {th.raw_date}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'discoveries' && (
            <div className="space-y-2">
              {!profile?.relevant_discoveries || profile.relevant_discoveries.length === 0 ? (
                <p className="text-[#7E7C75] italic">No proactive discoveries associated with this entity.</p>
              ) : (
                profile.relevant_discoveries.map((disc) => (
                  <div
                    key={disc.discovery_id}
                    className="p-3 rounded-lg bg-[#141413] border border-[#343430] space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10.5px] font-mono">
                      <span className="text-[#D97757] uppercase flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        {disc.discovery_type.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[#7E7C75]">{disc.source_document_ids.length} sources</span>
                    </div>
                    <div className="font-medium text-[#F0EEE6]">{disc.title}</div>
                    <p className="text-[11.5px] text-[#A6A59F]">{disc.description}</p>
                  </div>
                ))
              )}
            </div>
          )}

          <p className="text-[11px] text-[#7E7C75] italic border-t border-[#343430] pt-3">
            Profile reflects only records extracted from currently indexed corpus documents.
          </p>
        </div>

        {/* Cross-Module Action Footer */}
        <div className="px-5 py-3 border-t border-[#343430] bg-[#141413] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                launchInvestigation(`What is known about ${entity.canonical_name}?`, { autoExecute: true });
                onClose();
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] font-medium flex items-center gap-1"
            >
              <Compass className="w-3.5 h-3.5" />
              Investigate
            </button>
            <button
              type="button"
              onClick={() => {
                exploreInAtlas({ entityId: entity.id, mode: 'compare' });
                onClose();
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] flex items-center gap-1"
            >
              <GitCompare className="w-3.5 h-3.5 text-[#62A4B5]" />
              Compare
            </button>
            <button
              type="button"
              onClick={() => {
                exploreInAtlas({ entityId: entity.id, mode: 'find_path' });
                onClose();
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] flex items-center gap-1"
            >
              <GitFork className="w-3.5 h-3.5 text-[#D97757]" />
              Find connection
            </button>
            <button
              type="button"
              onClick={() => {
                exploreInAtlas({ entityId: entity.id, mode: 'explore' });
                onClose();
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] flex items-center gap-1"
            >
              <Network className="w-3.5 h-3.5 text-[#5E9E7C]" />
              Explore neighbourhood
            </button>
            <button
              type="button"
              onClick={() => {
                openTimelineForEntity(entity.id);
                onClose();
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] flex items-center gap-1"
            >
              <Calendar className="w-3.5 h-3.5 text-[#D99B43]" />
              View timeline
            </button>
            {relationships[0] && (
              <button
                type="button"
                onClick={() => {
                  void inspectClaimById(relationships[0].claim_id);
                  onClose();
                }}
                className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] flex items-center gap-1"
              >
                <FileSearch className="w-3.5 h-3.5" />
                Inspect evidence
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="px-2.5 py-1.5 rounded-md bg-[#1B1B19] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6] flex items-center gap-1"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#5E9E7C]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
