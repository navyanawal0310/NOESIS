import React, { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  FileSearch,
  Network,
  Tag,
  X,
} from 'lucide-react';
import { Entity } from '../types';
import { useNoesis } from '../context/NoesisContext';
import { ENTITY_TYPE_STYLE } from './EntityChip';

interface EntityDetailModalProps {
  entity: Entity | null;
  onClose: () => void;
}

export const EntityDetailModal: React.FC<EntityDetailModalProps> = ({ entity, onClose }) => {
  const {
    entities,
    claims,
    exploreInAtlas,
    launchInvestigation,
    setSelectedClaim,
  } = useNoesis();
  const [copied, setCopied] = useState(false);

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  const connections = useMemo(() => {
    if (!entity) return [];
    return claims
      .filter((c) => c.subject_id === entity.id || c.object_id === entity.id)
      .map((c) => {
        const outgoing = c.subject_id === entity.id;
        const neighborId = outgoing ? c.object_id : c.subject_id;
        const neighbor = entityMap.get(neighborId);
        return {
          claim: c,
          direction: outgoing ? 'outgoing' : 'incoming',
          neighborName: neighbor?.canonical_name || neighborId,
        };
      });
  }, [claims, entity, entityMap]);

  if (!entity) return null;

  const style = ENTITY_TYPE_STYLE[entity.type] || ENTITY_TYPE_STYLE.DEFAULT;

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
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Entity details for ${entity.canonical_name}`}
      onClick={onClose}
    >
      <div
        className="bg-[#1B1B19] border border-[#343430] rounded-xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#343430] bg-[#242422] flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${style.dot}`} />
              <h3 className="text-[16px] font-semibold text-[#F0EEE6]">
                {entity.canonical_name}
              </h3>
              <span className={`text-[10.5px] uppercase px-2 py-0.5 rounded border ${style.badge}`}>
                {entity.type}
              </span>
            </div>
            <p className="text-[11.5px] text-[#7E7C75] mt-1">
              {entity.id} · {connections.length} connected relationship{connections.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close entity details"
            className="p-1.5 rounded-md text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#2C2C29]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-[13px]">
          {entity.description && (
            <div className="p-3 rounded-lg bg-[#242422] border border-[#343430] text-[#B0AEA6] leading-relaxed">
              {entity.description}
            </div>
          )}

          {entity.aliases && entity.aliases.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-[#7E7C75]">
                Known Aliases
              </div>
              <div className="flex flex-wrap gap-1.5">
                {entity.aliases.map((alias, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[#B0AEA6] text-[12px]"
                  >
                    <Tag className="w-3 h-3 text-[#7E7C75]" />
                    <span>{alias}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Contextual Entity Actions */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                exploreInAtlas({ entityId: entity.id });
              }}
              className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] text-[12px] flex items-center gap-1.5 transition-colors"
            >
              <Network className="w-3.5 h-3.5 text-[#5E9E7C]" />
              Explore in Atlas
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                launchInvestigation(`What is known about ${entity.canonical_name}?`, { autoExecute: true });
              }}
              className="px-3 py-1.5 rounded-md bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] font-medium text-[12px] flex items-center gap-1.5 transition-colors"
            >
              <Compass className="w-3.5 h-3.5" />
              Start Investigation
            </button>
            <button
              type="button"
              onClick={() => {
                void handleCopy();
              }}
              className="px-3 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#494842] text-[#B0AEA6] hover:text-[#F0EEE6] text-[12px] flex items-center gap-1.5 transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#5E9E7C]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy name'}
            </button>
          </div>

          {/* Connected Relationships */}
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-[#7E7C75]">
              Connected Relationships ({connections.length})
            </div>
            {connections.length === 0 ? (
              <div className="p-3 rounded-lg bg-[#242422] border border-[#343430] text-[#7E7C75] text-[12.5px]">
                No relationships connected to this entity yet.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {connections.map(({ claim, direction, neighborName }) => (
                  <button
                    key={claim.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      setSelectedClaim(claim);
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#242422] border border-[#343430] hover:border-[#D97757]/55 flex items-center justify-between gap-2 text-left transition-colors"
                  >
                    <div className="min-w-0 text-[12.5px]">
                      <span className="text-[#7E7C75] mr-1.5">
                        {direction === 'outgoing' ? '->' : '<-'}
                      </span>
                      <span className="text-[#D97757] font-medium mr-1.5">
                        {claim.predicate}
                      </span>
                      <span className="text-[#F0EEE6]">{neighborName}</span>
                    </div>
                    <span className="text-[11px] text-[#B0AEA6] flex items-center gap-1 flex-shrink-0">
                      <FileSearch className="w-3.5 h-3.5 text-[#D97757]" />
                      Evidence
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
