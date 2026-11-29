import React, { useState, useMemo } from 'react';
import { Clock, Calendar, AlertCircle } from 'lucide-react';
import { Entity, Claim, Document } from '../../types';

interface AtlasTimelineViewProps {
  documents: Document[];
  claims: Claim[];
  entities: Entity[];
  onSelectEntityInGraph?: (entity: Entity) => void;
  onSelectClaimInGraph: (claim: Claim) => void;
}

export const AtlasTimelineView: React.FC<AtlasTimelineViewProps> = ({
  documents,
  claims,
  entities,
  onSelectEntityInGraph: _onSelectEntityInGraph,
  onSelectClaimInGraph,
}) => {
  const [filterYear, setFilterYear] = useState<string>('ALL');

  const entityMap = useMemo(() => new Map<string, Entity>(entities.map((e) => [e.id, e])), [entities]);

  // Extract dated documents
  const datedDocuments = useMemo(() => {
    return documents
      .filter((d) => Boolean(d.publication_date))
      .sort((a, b) => (a.publication_date! > b.publication_date! ? 1 : -1));
  }, [documents]);

  // Extract dated claims
  const datedClaims = useMemo(() => {
    return claims.filter((c) => Boolean(c.temporal_scope));
  }, [claims]);

  // Undated claims
  const undatedClaims = useMemo(() => {
    return claims.filter((c) => !c.temporal_scope);
  }, [claims]);

  // Unique years for filtering
  const availableYears = useMemo(() => {
    const years = new Set<string>();
    datedDocuments.forEach((d) => {
      if (d.publication_date) {
        const yr = d.publication_date.substring(0, 4);
        if (yr) years.add(yr);
      }
    });
    datedClaims.forEach((c) => {
      if (c.temporal_scope) {
        const match = c.temporal_scope.match(/\d{4}/);
        if (match) years.add(match[0]);
      }
    });
    return Array.from(years).sort();
  }, [datedDocuments, datedClaims]);

  return (
    <div className="flex-1 flex flex-col h-full bg-[#141413] text-xs text-[#F0EEE6] overflow-hidden">
      {/* Timeline Controls Header */}
      <div className="p-4 border-b border-[#343430] bg-[#1B1B19]/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-2">
          <Calendar className="w-4 h-4 text-[#D97757]" />
          <h3 className="font-serif font-medium text-sm text-[#F0EEE6]">Chronological Horizon</h3>
          <span className="text-[11px] text-[#A6A59F]">
            ({datedDocuments.length} dated documents · {datedClaims.length} dated claims)
          </span>
        </div>

        {/* Year Filter */}
        <div className="flex items-center space-x-2">
          <span className="text-[#A6A59F] text-xs">Filter Epoch:</span>
          <select
            value={filterYear}
            onChange={(e) => setFilterYear(e.target.value)}
            className="p-1 rounded-md bg-[#141413] border border-[#343430] text-xs text-[#F0EEE6] focus:outline-none"
          >
            <option value="ALL">All Epochs</option>
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                Year {yr}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Timeline Stream */}
      <div className="flex-1 overflow-y-auto p-6 space-y-8">
        {/* Dated Events Sequence */}
        <div className="relative pl-6 border-l-2 border-[#343430] space-y-6">
          {datedDocuments.map((doc) => {
            if (filterYear !== 'ALL' && !doc.publication_date?.startsWith(filterYear)) {
              return null;
            }
            return (
              <div key={doc.id} className="relative group">
                {/* Timeline node pip */}
                <div className="absolute -left-[31px] top-1.5 w-3 h-3 rounded-full bg-[#1B1B19] border-2 border-[#D97757] group-hover:scale-125 transition-transform" />

                <div className="p-3.5 rounded-xl bg-[#1B1B19] border border-[#343430] hover:border-[#D97757]/60 transition-colors space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#A6A59F]">
                    <span className="text-[#D97757] font-semibold flex items-center space-x-1">
                      <Clock className="w-3 h-3" />
                      <span>{doc.publication_date}</span>
                    </span>
                    <span className="uppercase px-1.5 py-0.5 rounded bg-[#242422] border border-[#343430]">
                      {doc.source_type}
                    </span>
                  </div>

                  <h4 className="text-sm font-serif font-medium text-[#F0EEE6]">{doc.title}</h4>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#A6A59F]">
                    <span>Source ID: {doc.id}</span>
                    {doc.source_uri && (
                      <span className="truncate max-w-[200px]">{doc.source_uri}</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Explicit Undated Claims Section */}
        <div className="pt-6 border-t border-[#343430] space-y-3">
          <div className="flex items-center space-x-2 text-xs text-[#A6A59F]">
            <AlertCircle className="w-4 h-4 text-amber-400" />
            <span className="font-semibold text-[#F0EEE6]">
              Undated Ontological Propositions ({undatedClaims.length})
            </span>
            <span>— Chronological anchor not declared in source text</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {undatedClaims.slice(0, 12).map((clm) => {
              const sub = entityMap.get(clm.subject_id);
              const obj = entityMap.get(clm.object_id);
              return (
                <div
                  key={clm.id}
                  onClick={() => onSelectClaimInGraph(clm)}
                  className="p-2.5 rounded-lg bg-[#1B1B19] hover:bg-[#242422] border border-[#343430] transition-colors cursor-pointer text-xs space-y-1 group"
                >
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-[#D97757] uppercase">{clm.predicate}</span>
                    <span className="text-[#A6A59F]">{clm.polarity}</span>
                  </div>
                  <div className="text-[#F0EEE6] group-hover:text-[#D97757] transition-colors truncate">
                    {sub?.canonical_name || clm.subject_id} → {obj?.canonical_name || clm.object_id}
                  </div>
                </div>
              );
            })}
          </div>
          {undatedClaims.length > 12 && (
            <p className="text-[11px] text-[#A6A59F] text-center pt-2">
              + {undatedClaims.length - 12} additional undated claims stored in corpus substrate.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
