import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  FileSearch,
  MoreHorizontal,
  Network,
  Share2,
} from 'lucide-react';
import { Entity } from '../types';
import { useNoesis } from '../context/NoesisContext';

export const ENTITY_TYPE_STYLE: Record<string, { dot: string; badge: string }> = {
  PERSON: {
    dot: 'bg-[#6B8AFD]',
    badge: 'text-[#8FA4E8] bg-[#6B8AFD]/10 border-[#6B8AFD]/30',
  },
  ORGANIZATION: {
    dot: 'bg-[#D99B43]',
    badge: 'text-[#D4A359] bg-[#D99B43]/10 border-[#D99B43]/30',
  },
  PROJECT: {
    dot: 'bg-[#D97757]',
    badge: 'text-[#E08A6C] bg-[#D97757]/10 border-[#D97757]/30',
  },
  TECHNOLOGY: {
    dot: 'bg-[#5E9E7C]',
    badge: 'text-[#74B091] bg-[#5E9E7C]/10 border-[#5E9E7C]/30',
  },
  LOCATION: {
    dot: 'bg-[#4B93A6]',
    badge: 'text-[#62A4B5] bg-[#4B93A6]/10 border-[#4B93A6]/30',
  },
  PUBLICATION: {
    dot: 'bg-[#A35D6A]',
    badge: 'text-[#B87481] bg-[#A35D6A]/10 border-[#A35D6A]/30',
  },
  CONCEPT: {
    dot: 'bg-[#8C8B82]',
    badge: 'text-[#A6A59F] bg-[#8C8B82]/10 border-[#8C8B82]/30',
  },
  DEFAULT: {
    dot: 'bg-[#D97757]',
    badge: 'text-[#E08A6C] bg-[#D97757]/10 border-[#D97757]/30',
  },
};

interface EntityChipProps {
  entity: Entity;
  compact?: boolean;
  showType?: boolean;
}

export const EntityChip: React.FC<EntityChipProps> = ({
  entity,
  compact = false,
  showType = false,
}) => {
  const {
    claims,
    exploreInAtlas,
    launchInvestigation,
    setSelectedEntity,
    setSelectedClaim,
  } = useNoesis();

  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const style = ENTITY_TYPE_STYLE[entity.type] || ENTITY_TYPE_STYLE.DEFAULT;
  const relatedClaims = claims.filter(
    (c) => c.subject_id === entity.id || c.object_id === entity.id
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(entity.canonical_name);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // Ignore clipboard failure in constrained context
    }
    setMenuOpen(false);
  };

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757]/55 hover:bg-[#2C2C29] text-[#F0EEE6] transition-colors ${
          compact ? 'px-2 py-0.5 text-[12px]' : 'px-2.5 py-1 text-[12.5px]'
        }`}
        title={`${entity.canonical_name} (${entity.type}) — open entity actions`}
      >
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${style.dot}`} />
        <span className="truncate max-w-[180px]">{entity.canonical_name}</span>
        {showType && (
          <span className="text-[10px] text-[#7E7C75] uppercase">{entity.type}</span>
        )}
        <MoreHorizontal className="w-3 h-3 text-[#7E7C75] flex-shrink-0" />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 lg:left-0 lg:right-auto top-full mt-1.5 w-60 rounded-lg border border-[#343430] bg-[#1B1B19] shadow-2xl py-1 z-50 text-[12.5px]"
        >
          <div className="px-3 py-1.5 border-b border-[#343430] mb-1">
            <div className="font-medium text-[#F0EEE6] truncate">{entity.canonical_name}</div>
            <div className="text-[11px] text-[#7E7C75] flex items-center justify-between mt-0.5">
              <span>{entity.type}</span>
              <span>{relatedClaims.length} linked claims</span>
            </div>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              exploreInAtlas({ entityId: entity.id });
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#B0AEA6] hover:text-[#F0EEE6] hover:bg-[#242422]"
          >
            <Network className="w-3.5 h-3.5 text-[#5E9E7C]" />
            <span>Explore in Knowledge Atlas</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              if (relatedClaims[0]) {
                setSelectedClaim(relatedClaims[0]);
              } else {
                setSelectedEntity(entity);
              }
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#B0AEA6] hover:text-[#F0EEE6] hover:bg-[#242422]"
          >
            <FileSearch className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Inspect supporting evidence</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              launchInvestigation(`What is known about ${entity.canonical_name}?`, { autoExecute: true });
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#B0AEA6] hover:text-[#F0EEE6] hover:bg-[#242422]"
          >
            <Compass className="w-3.5 h-3.5 text-[#D99B43]" />
            <span>Start investigation</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              setSelectedEntity(entity);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#B0AEA6] hover:text-[#F0EEE6] hover:bg-[#242422]"
          >
            <Share2 className="w-3.5 h-3.5 text-[#4B93A6]" />
            <span>View connected relationships</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              void handleCopy();
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#B0AEA6] hover:text-[#F0EEE6] hover:bg-[#242422] border-t border-[#343430]/70 mt-1 pt-1.5"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#5E9E7C]" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#7E7C75]" />
            )}
            <span>{copied ? 'Copied name' : 'Copy entity name'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
