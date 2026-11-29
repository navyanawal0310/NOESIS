import React, { useState, useMemo } from 'react';
import {
  X,
  User,
  Building2,
  Layers,
  Cpu,
  MapPin,
  BookOpen,
  HelpCircle,
  FileText,
  ChevronRight,
  Network,
} from 'lucide-react';
import { Entity, Claim, Evidence, Document, EntityType } from '../../types';
import { TYPE_COLORS } from '../graph/graphCommon';

interface AtlasEntityInspectorProps {
  entity: Entity;
  claims: Claim[];
  entities: Entity[];
  evidenceList: Evidence[];
  documents: Document[];
  onClose: () => void;
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onExploreNeighbourhood: (entityId: string) => void;
}

export const AtlasEntityInspector: React.FC<AtlasEntityInspectorProps> = ({
  entity,
  claims,
  entities,
  evidenceList,
  documents,
  onClose,
  onSelectEntity,
  onSelectClaim,
  onExploreNeighbourhood,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'claims' | 'evidence' | 'network'>('overview');

  const entityMap = useMemo(() => new Map<string, Entity>(entities.map((e) => [e.id, e])), [entities]);
  const docMap = useMemo(() => new Map<string, Document>(documents.map((d) => [d.id, d])), [documents]);

  // Find all claims involving this entity
  const relatedClaims = useMemo(() => {
    return claims.filter((c) => c.subject_id === entity.id || c.object_id === entity.id);
  }, [claims, entity.id]);

  // Connected entities
  const connectedEntities = useMemo(() => {
    const list: Array<{
      entity: Entity;
      predicate: string;
      direction: 'outgoing' | 'incoming';
      claim: Claim;
    }> = [];
    const seen = new Set<string>();

    for (const c of relatedClaims) {
      const isOutgoing = c.subject_id === entity.id;
      const otherId = isOutgoing ? c.object_id : c.subject_id;
      const otherEnt = entityMap.get(otherId);

      if (otherEnt && !seen.has(`${otherId}-${c.predicate}`)) {
        seen.add(`${otherId}-${c.predicate}`);
        list.push({
          entity: otherEnt,
          predicate: c.predicate,
          direction: isOutgoing ? 'outgoing' : 'incoming',
          claim: c,
        });
      }
    }
    return list;
  }, [relatedClaims, entity.id, entityMap]);

  // Evidence records supporting this entity's claims
  const supportingEvidence = useMemo(() => {
    const claimIds = new Set(relatedClaims.map((c) => c.id));
    return evidenceList.filter((ev) => claimIds.has(ev.claim_id));
  }, [evidenceList, relatedClaims]);

  // Distinct sources
  const supportingDocIds = useMemo(() => {
    return Array.from(new Set(supportingEvidence.map((ev) => ev.document_id)));
  }, [supportingEvidence]);

  // Network metrics
  const inDegree = relatedClaims.filter((c) => c.object_id === entity.id).length;
  const outDegree = relatedClaims.filter((c) => c.subject_id === entity.id).length;
  const totalDegree = inDegree + outDegree;

  // Icon selector
  const getEntityIcon = (type: EntityType) => {
    switch (type) {
      case 'PERSON':
        return <User className="w-5 h-5 text-[#6B8AFD]" />;
      case 'ORGANIZATION':
        return <Building2 className="w-5 h-5 text-[#8B5CF6]" />;
      case 'PROJECT':
        return <Layers className="w-5 h-5 text-[#D97757]" />;
      case 'TECHNOLOGY':
        return <Cpu className="w-5 h-5 text-[#5E9E7C]" />;
      case 'LOCATION':
        return <MapPin className="w-5 h-5 text-[#4B93A6]" />;
      case 'PUBLICATION':
        return <BookOpen className="w-5 h-5 text-[#A35D6A]" />;
      default:
        return <HelpCircle className="w-5 h-5 text-[#8C8B82]" />;
    }
  };

  const colors = TYPE_COLORS[entity.type] || TYPE_COLORS.DEFAULT;

  return (
    <div className="w-[360px] h-full bg-[#1B1B19] border-l border-[#343430] flex flex-col z-20 shadow-2xl animate-in slide-in-from-right duration-200">
      {/* Entity Header */}
      <div className="p-4 border-b border-[#343430] bg-[#1B1B19]">
        <div className="flex items-start justify-between">
          <div className="flex items-center space-x-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center border shadow-inner"
              style={{
                backgroundColor: colors.bg + '20',
                borderColor: colors.border + '60',
              }}
            >
              {getEntityIcon(entity.type)}
            </div>
            <div>
              <h2 className="text-base font-serif font-semibold text-[#F0EEE6] leading-tight">
                {entity.canonical_name}
              </h2>
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#A6A59F]">
                {entity.type}
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded-lg text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4 Inspector Navigation Tabs */}
        <div className="flex items-center space-x-1 mt-4 p-0.5 rounded-lg bg-[#141413] border border-[#343430] text-xs">
          <button
            onClick={() => setActiveTab('overview')}
            className={`flex-1 py-1 rounded-md text-center font-medium transition-all ${
              activeTab === 'overview'
                ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Overview
          </button>
          <button
            onClick={() => setActiveTab('claims')}
            className={`flex-1 py-1 rounded-md text-center font-medium transition-all ${
              activeTab === 'claims'
                ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Claims ({relatedClaims.length})
          </button>
          <button
            onClick={() => setActiveTab('evidence')}
            className={`flex-1 py-1 rounded-md text-center font-medium transition-all ${
              activeTab === 'evidence'
                ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Evidence ({supportingDocIds.length})
          </button>
          <button
            onClick={() => setActiveTab('network')}
            className={`flex-1 py-1 rounded-md text-center font-medium transition-all ${
              activeTab === 'network'
                ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Network
          </button>
        </div>
      </div>

      {/* Tab Content Container */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="space-y-4">
            {/* Description (if present) */}
            {entity.description && (
              <div className="p-3 rounded-lg bg-[#242422] border border-[#343430] text-[#F0EEE6] leading-relaxed">
                {entity.description}
              </div>
            )}

            {/* Quick Metrics Strip */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430] text-center">
                <span className="block text-sm font-semibold text-[#F0EEE6]">{connectedEntities.length}</span>
                <span className="text-[10px] text-[#A6A59F]">Connected</span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430] text-center">
                <span className="block text-sm font-semibold text-[#F0EEE6]">{relatedClaims.length}</span>
                <span className="text-[10px] text-[#A6A59F]">Claims</span>
              </div>
              <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430] text-center">
                <span className="block text-sm font-semibold text-[#F0EEE6]">{supportingDocIds.length}</span>
                <span className="text-[10px] text-[#A6A59F]">Sources</span>
              </div>
            </div>

            {/* Key Relationships List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono uppercase text-[#A6A59F]">
                <span>Key Relationships ({connectedEntities.length})</span>
                <button
                  onClick={() => onExploreNeighbourhood(entity.id)}
                  className="text-[#D97757] hover:underline"
                >
                  Expand All
                </button>
              </div>

              <div className="space-y-1.5">
                {connectedEntities.map((item, idx) => {
                  const targetColors = TYPE_COLORS[item.entity.type] || TYPE_COLORS.DEFAULT;
                  return (
                    <button
                      key={idx}
                      onClick={() => onSelectEntity(item.entity)}
                      className="w-full flex items-center justify-between p-2 rounded-lg bg-[#141413] hover:bg-[#242422] border border-[#343430] transition-colors group text-left"
                    >
                      <div className="flex items-center space-x-2 min-w-0 pr-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: targetColors.border }}
                        />
                        <span className="font-medium text-[#F0EEE6] truncate group-hover:text-[#D97757] transition-colors">
                          {item.entity.canonical_name}
                        </span>
                      </div>
                      <div className="flex items-center space-x-1 shrink-0">
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1B1B19] text-[#A6A59F] border border-[#343430]">
                          {item.predicate}
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-[#A6A59F] group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Metadata Identifiers */}
            <div className="p-3 rounded-lg bg-[#141413] border border-[#343430] space-y-1 text-[11px] font-mono">
              <div className="flex justify-between text-[#A6A59F]">
                <span>System ID:</span>
                <span className="text-[#F0EEE6]">{entity.id}</span>
              </div>
              {entity.aliases && entity.aliases.length > 0 && (
                <div className="flex justify-between text-[#A6A59F]">
                  <span>Aliases:</span>
                  <span className="text-[#F0EEE6]">{entity.aliases.join(', ')}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* CLAIMS TAB */}
        {activeTab === 'claims' && (
          <div className="space-y-2">
            {relatedClaims.map((claim) => {
              const isSubject = claim.subject_id === entity.id;
              const otherEntity = entityMap.get(isSubject ? claim.object_id : claim.subject_id);
              const isContradiction = claim.contradiction_ids && claim.contradiction_ids.length > 0;

              return (
                <div
                  key={claim.id}
                  onClick={() => onSelectClaim(claim)}
                  className="p-3 rounded-lg bg-[#141413] hover:bg-[#242422] border border-[#343430] transition-colors cursor-pointer space-y-1.5 group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#1B1B19] text-[#D97757] border border-[#343430]">
                      {claim.predicate}
                    </span>
                    <div className="flex items-center space-x-1">
                      {isContradiction && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-red-950/80 text-red-400 border border-red-800">
                          Contradicted
                        </span>
                      )}
                      <span className="text-[10px] font-mono text-[#A6A59F]">
                        {claim.polarity}
                      </span>
                    </div>
                  </div>

                  <div className="text-xs text-[#F0EEE6] group-hover:text-[#D97757] transition-colors">
                    {isSubject ? (
                      <span>→ {otherEntity?.canonical_name || claim.object_id}</span>
                    ) : (
                      <span>← {otherEntity?.canonical_name || claim.subject_id}</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[#A6A59F]">
                    <span>Evidence: {claim.evidence_ids?.length || 0} quotes</span>
                    <span className="font-mono">Conf: {(claim.confidence * 100).toFixed(0)}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* EVIDENCE TAB */}
        {activeTab === 'evidence' && (
          <div className="space-y-3">
            {supportingEvidence.length === 0 ? (
              <div className="text-center py-6 text-[#A6A59F]">
                No direct evidence records linked to this entity.
              </div>
            ) : (
              supportingEvidence.map((ev) => {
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

                    <div className="p-2 rounded bg-[#1B1B19] border border-[#343430]/60 text-xs italic text-[#F0EEE6] leading-relaxed">
                      "{ev.quote}"
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A59F]">
                      <span>Offsets: [{ev.char_offset_start}:{ev.char_offset_end}]</span>
                      <span>Conf: {(ev.confidence * 100).toFixed(0)}%</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* NETWORK TAB */}
        {activeTab === 'network' && (
          <div className="space-y-4">
            {/* Degree Statistics */}
            <div className="p-3 rounded-lg bg-[#141413] border border-[#343430] space-y-2">
              <span className="text-[11px] font-mono uppercase text-[#A6A59F]">Graph Centrality</span>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="text-center p-2 rounded bg-[#1B1B19] border border-[#343430]">
                  <span className="block text-sm font-semibold text-[#F0EEE6]">{totalDegree}</span>
                  <span className="text-[10px] text-[#A6A59F]">Total Degree</span>
                </div>
                <div className="text-center p-2 rounded bg-[#1B1B19] border border-[#343430]">
                  <span className="block text-sm font-semibold text-[#6B8AFD]">{inDegree}</span>
                  <span className="text-[10px] text-[#A6A59F]">In-Degree</span>
                </div>
                <div className="text-center p-2 rounded bg-[#1B1B19] border border-[#343430]">
                  <span className="block text-sm font-semibold text-[#D97757]">{outDegree}</span>
                  <span className="text-[10px] text-[#A6A59F]">Out-Degree</span>
                </div>
              </div>
            </div>

            {/* Direct Neighborhood Action */}
            <button
              onClick={() => onExploreNeighbourhood(entity.id)}
              className="w-full flex items-center justify-center space-x-2 py-2 px-3 rounded-lg bg-[#242422] hover:bg-[#343430] border border-[#343430] text-[#F0EEE6] font-medium transition-colors"
            >
              <Network className="w-4 h-4 text-[#D97757]" />
              <span>Explore 2-Hop Neighbourhood</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
