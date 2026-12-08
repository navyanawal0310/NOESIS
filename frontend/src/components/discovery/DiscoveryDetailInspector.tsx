import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Compass,
  ExternalLink,
  EyeOff,
  FileText,
  FlaskConical,
  Info,
  Layers,
  Loader2,
  Network,
  Quote,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  DiscoveryActionPayload,
  DiscoveryRecord,
  Entity,
  Evidence,
} from '../../types';
import { api } from '../../services/api';
import { EntityChip } from '../EntityChip';
import { DiscoveryGraphPreview } from './DiscoveryGraphPreview';

interface DiscoveryDetailInspectorProps {
  discovery: DiscoveryRecord;
  entities: Entity[];
  isSaved: boolean;
  onClose: () => void;
  onAction: (action: DiscoveryActionPayload, discovery: DiscoveryRecord) => void;
  onInspectClaimId: (claimId: string) => void;
  onSelectEntityId: (entityId: string) => void;
  onOpenDocument: (docId: string) => void;
  onSaveToggle: (discovery: DiscoveryRecord) => void;
  onDismiss: (discovery: DiscoveryRecord) => void;
}

export const DiscoveryDetailInspector: React.FC<DiscoveryDetailInspectorProps> = ({
  discovery,
  entities,
  isSaved,
  onClose,
  onAction,
  onInspectClaimId,
  onSelectEntityId,
  onOpenDocument,
  onSaveToggle,
  onDismiss,
}) => {
  const [loadingEv, setLoadingEv] = useState(false);
  const [supportingEv, setSupportingEv] = useState<Evidence[]>([]);
  const [opposingEv, setOpposingEv] = useState<Evidence[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingEv(true);
    setSupportingEv([]);
    setOpposingEv([]);
    setSelectedNodeId(null);
    setSelectedClaimId(null);

    api
      .getDiscoveryEvidence(discovery.discovery_id)
      .then((res) => {
        if (!active) return;
        setSupportingEv(res.supporting_evidence || []);
        setOpposingEv(res.opposing_evidence || []);
      })
      .catch(() => {
        // Gracefully tolerate stale or offline detail fetch
      })
      .finally(() => {
        if (active) setLoadingEv(false);
      });

    return () => {
      active = false;
    };
  }, [discovery.discovery_id]);

  const entityObjects = discovery.entity_ids
    .map((id) => {
      const found = entities.find((e) => e.id === id);
      if (found) return found;
      const summary = discovery.entities_summary.find((s) => s.id === id);
      return summary
        ? ({
            id: summary.id,
            canonical_name: summary.canonical_name,
            type: summary.type as Entity['type'],
            aliases: [],
          } as Entity)
        : null;
    })
    .filter(Boolean) as Entity[];

  const meta = discovery.metadata || {};

  return (
    <aside
      aria-label="Discovery detail inspector"
      data-testid="discovery-detail-inspector"
      className="h-full flex flex-col bg-[#1B1B19] border-l border-[#343430] text-[#F0EEE6] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#343430] bg-[#141413] flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono uppercase">
            <span className="px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[#D97757]">
              {discovery.discovery_type.replace(/_/g, ' ')}
            </span>
            {discovery.is_demo_data && (
              <span className="px-1.5 py-0.5 rounded bg-[#D99B43]/15 border border-[#D99B43]/30 text-[#E3B065]">
                Demo Corpus
              </span>
            )}
          </div>
          <h2 className="text-[15.5px] font-serif font-medium text-[#F0EEE6] leading-snug">
            {discovery.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#242422]"
          title="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-[12.5px]">
        {/* Interactive Lightweight Preview Graph */}
        <DiscoveryGraphPreview
          graph={discovery.preview_graph}
          height={210}
          selectedNodeId={selectedNodeId}
          selectedClaimId={selectedClaimId}
          onSelectEntity={(eid) => {
            setSelectedNodeId(eid);
            onSelectEntityId(eid);
          }}
          onSelectClaim={(cid) => {
            setSelectedClaimId(cid);
            onInspectClaimId(cid);
          }}
          onOpenInAtlas={(eid) => {
            const openAtlas = discovery.supported_actions.find((a) => a.action_id === 'open_atlas');
            if (openAtlas) {
              onAction({ ...openAtlas, entity_id: eid || openAtlas.entity_id }, discovery);
            } else {
              onAction(
                {
                  action_id: 'open_atlas',
                  label: 'Explore in Atlas',
                  target_tab: 'atlas',
                  discovery_id: discovery.discovery_id,
                  entity_id: eid || discovery.entity_ids[0],
                },
                discovery
              );
            }
          }}
        />

        {/* What Was Discovered */}
        <div className="p-3 rounded-lg bg-[#141413] border border-[#343430] space-y-1.5">
          <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] block">
            What Was Discovered
          </span>
          <p className="text-[13px] text-[#F0EEE6] leading-relaxed">{discovery.description}</p>
        </div>

        {/* Why It Matters */}
        <div className="p-3 rounded-lg bg-[#242422] border border-[#343430] space-y-1">
          <span className="text-[10.5px] font-mono uppercase text-[#D97757] block">
            Why It Matters
          </span>
          <p className="text-[12px] text-[#B0AEA6] leading-relaxed">{discovery.why_it_matters}</p>
        </div>

        {/* Ranking / Importance Factors */}
        {discovery.importance_factors.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {discovery.importance_factors.map((factor) => (
              <span
                key={factor}
                className="px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[10.5px] font-mono text-[#A6A59F]"
              >
                {factor}
              </span>
            ))}
          </div>
        )}

        {/* Entities Involved */}
        {entityObjects.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] block">
              Entities ({entityObjects.length})
            </span>
            <div className="flex flex-wrap gap-1.5">
              {entityObjects.map((ent) => (
                <EntityChip key={ent.id} entity={ent} compact />
              ))}
            </div>
          </div>
        )}

        {/* Category-Specific Structured Insights */}
        {discovery.discovery_type === 'conflict' && (
          <div className="p-3 rounded-lg bg-[#D96B57]/10 border border-[#D96B57]/35 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-[#D96B57]">
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Conflicting Statements</span>
            </div>
            <div className="space-y-1.5 text-[12px]">
              <div className="p-2 rounded bg-[#141413] border border-[#343430]">
                <span className="text-[10px] font-mono text-[#5E9E7C] uppercase block">
                  Supporting Claim Quote
                </span>
                <p className="italic text-[#F0EEE6] mt-0.5">"{meta.supporting_statement}"</p>
              </div>
              <div className="p-2 rounded bg-[#141413] border border-[#D96B57]/40">
                <span className="text-[10px] font-mono text-[#D96B57] uppercase block">
                  Opposing Claim Quote
                </span>
                <p className="italic text-[#F0EEE6] mt-0.5">"{meta.opposing_statement}"</p>
              </div>
              {meta.temporal_compatibility && (
                <p className="text-[11px] text-[#A6A59F] font-mono">
                  Temporal check ({meta.temporal_compatibility.status}):{' '}
                  {meta.temporal_compatibility.explanation}
                </p>
              )}
            </div>
          </div>
        )}

        {discovery.discovery_type === 'evidence_redundancy' && (
          <div className="p-3 rounded-lg bg-[#141413] border border-[#343430] space-y-2">
            <span className="text-[10.5px] font-mono uppercase text-[#D97757] block">
              Source Dependency & Independence Analysis
            </span>
            <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
              <div className="p-2 rounded bg-[#1B1B19] border border-[#343430]">
                <span className="text-[#7E7C75] text-[9.5px] block">Documents</span>
                <span className="text-[#F0EEE6]">{meta.supporting_document_count}</span>
              </div>
              <div className="p-2 rounded bg-[#1B1B19] border border-[#343430]">
                <span className="text-[#7E7C75] text-[9.5px] block">Passages</span>
                <span className="text-[#F0EEE6]">{meta.unique_supporting_passages}</span>
              </div>
              <div className="p-2 rounded bg-[#1B1B19] border border-[#343430]">
                <span className="text-[#7E7C75] text-[9.5px] block">Indep. Groups</span>
                <span className="text-[#5E9E7C]">{meta.estimated_independent_source_groups}</span>
              </div>
            </div>
            <p className="text-[11px] text-[#A6A59F]">
              Multiple documents may share reprints, syndication, or mutual citation and therefore do
              not automatically establish independent corroboration.
            </p>
          </div>
        )}

        {discovery.discovery_type === 'critical_evidence' && (
          <div className="p-3 rounded-lg bg-[#141413] border border-[#D99B43]/40 space-y-2">
            <span className="text-[10.5px] font-mono uppercase text-[#E3B065] block">
              Counterfactual Source Sensitivity
            </span>
            <div className="text-[12px] space-y-1 text-[#F0EEE6]">
              <div>
                <span className="text-[#7E7C75]">Affected conclusion:</span>{' '}
                {meta.affected_conclusion}
              </div>
              <div>
                <span className="text-[#7E7C75]">Critical source(s):</span>{' '}
                <span className="font-mono text-[#D97757]">
                  {(meta.critical_sources || []).join(', ') ||
                    (meta.critical_source_groups || []).join(', ')}
                </span>
              </div>
              <div className="font-mono text-[11px] text-[#A6A59F]">
                Alternative surviving paths: {meta.alternative_paths_count ?? 0} · Analysis:{' '}
                {meta.analysis_completeness || 'complete'}
              </div>
            </div>
          </div>
        )}

        {discovery.discovery_type === 'bridge_entity' && (
          <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
            <div className="p-2 rounded bg-[#141413] border border-[#343430]">
              <span className="text-[#7E7C75] text-[9.5px] block">Degree</span>
              <span className="text-[#F0EEE6]">{meta.degree_centrality}</span>
            </div>
            <div className="p-2 rounded bg-[#141413] border border-[#343430]">
              <span className="text-[#7E7C75] text-[9.5px] block">Betweenness</span>
              <span className="text-[#D97757]">{meta.betweenness_centrality}</span>
            </div>
            <div className="p-2 rounded bg-[#141413] border border-[#343430]">
              <span className="text-[#7E7C75] text-[9.5px] block">Articulation</span>
              <span className="text-[#F0EEE6]">{meta.is_articulation_point ? 'Yes' : 'No'}</span>
            </div>
          </div>
        )}

        {/* Supporting Reasoning Path */}
        {discovery.reasoning_paths.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Supporting Reasoning Path</span>
            </span>
            <div className="space-y-1.5">
              {discovery.reasoning_paths[0].segments.map((seg, idx) => (
                <div
                  key={`${seg.claim_id}_${idx}`}
                  onClick={() => onInspectClaimId(seg.claim_id)}
                  className="p-2.5 rounded-lg bg-[#141413] border border-[#343430] hover:border-[#D97757]/50 cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="text-[#F0EEE6]">
                      {seg.from_entity_name}{' '}
                      <span className="font-mono text-[#D97757]">—{seg.predicate}→</span>{' '}
                      {seg.to_entity_name}
                    </span>
                  </div>
                  {seg.evidence_quotes?.[0] && (
                    <p className="text-[11px] italic text-[#A6A59F] line-clamp-2">
                      "{seg.evidence_quotes[0]}"
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Hydrated Supporting & Opposing Evidence */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-mono uppercase text-[#7E7C75]">
              Indexed Evidence Quotations
            </span>
            {loadingEv && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D97757]" />}
          </div>
          {supportingEv.length === 0 && opposingEv.length === 0 && !loadingEv ? (
            <div className="p-2.5 rounded bg-[#141413] border border-[#343430] text-[11.5px] text-[#7E7C75] italic">
              No direct quotations indexed for this structural item.
            </div>
          ) : (
            <div className="space-y-2">
              {supportingEv.map((ev) => (
                <div
                  key={ev.id}
                  className="p-2.5 rounded-lg bg-[#141413] border-l-2 border-l-[#D97757] border border-[#343430] space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-[#A6A59F]">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(ev.document_id)}
                      className="text-[#D97757] hover:underline inline-flex items-center gap-1"
                    >
                      <FileText className="w-3 h-3" />
                      <span>{ev.document_id}</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </button>
                    <span>
                      Offsets {ev.char_offset_start}–{ev.char_offset_end}
                    </span>
                  </div>
                  <blockquote className="text-[12px] italic text-[#F0EEE6] flex items-start gap-1.5">
                    <Quote className="w-3 h-3 text-[#D97757] flex-shrink-0 mt-0.5" />
                    <span>"{ev.quote}"</span>
                  </blockquote>
                  <button
                    type="button"
                    onClick={() => onInspectClaimId(ev.claim_id)}
                    className="text-[10.5px] font-mono text-[#A6A59F] hover:text-[#D97757]"
                  >
                    Open in Evidence Inspector →
                  </button>
                </div>
              ))}
              {opposingEv.map((ev) => (
                <div
                  key={ev.id}
                  className="p-2.5 rounded-lg bg-[#141413] border-l-2 border-l-[#D96B57] border border-[#D96B57]/40 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-[#D96B57]">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(ev.document_id)}
                      className="hover:underline inline-flex items-center gap-1"
                    >
                      <span>Opposing source: {ev.document_id}</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </button>
                  </div>
                  <blockquote className="text-[12px] italic text-[#F0EEE6]">"{ev.quote}"</blockquote>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Limitations */}
        {discovery.limitations.length > 0 && (
          <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430] text-[11px] text-[#A6A59F] flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-[#E3B065] flex-shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="text-[10px] font-mono uppercase text-[#E3B065] block">
                Epistemic Scope & Limitations
              </span>
              {discovery.limitations.map((lim, i) => (
                <p key={i}>{lim}</p>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Cross-Module Action Footer */}
      <div className="p-3 border-t border-[#343430] bg-[#141413] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {discovery.supported_actions.map((act) => (
            <button
              key={`${act.action_id}_${act.label}`}
              type="button"
              onClick={() => onAction(act, discovery)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border font-medium transition-colors ${
                act.action_id === 'investigate'
                  ? 'bg-[#D97757] text-[#141413] border-[#D97757] hover:bg-[#E08A6C]'
                  : 'bg-[#242422] text-[#F0EEE6] border-[#343430] hover:border-[#D97757]'
              }`}
            >
              {act.action_id === 'investigate' && <Compass className="w-3.5 h-3.5" />}
              {act.action_id === 'challenge_conclusion' && (
                <FlaskConical className="w-3.5 h-3.5 text-[#4B93A6]" />
              )}
              {act.action_id === 'open_atlas' && (
                <Network className="w-3.5 h-3.5 text-[#5E9E7C]" />
              )}
              {act.action_id === 'review_conflict' && (
                <AlertTriangle className="w-3.5 h-3.5 text-[#D96B57]" />
              )}
              <span>{act.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSaveToggle(discovery)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border ${
              isSaved
                ? 'bg-[#D97757]/15 border-[#D97757]/40 text-[#D97757]'
                : 'bg-[#242422] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
            title={isSaved ? 'Saved' : 'Save discovery'}
          >
            {isSaved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
            <span>{isSaved ? 'Saved' : 'Save'}</span>
          </button>
          <button
            type="button"
            onClick={() => onDismiss(discovery)}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md bg-[#242422] border border-[#343430] text-[#7E7C75] hover:text-[#F0EEE6]"
            title="Dismiss locally without modifying graph"
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
