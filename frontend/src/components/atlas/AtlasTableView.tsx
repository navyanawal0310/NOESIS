import React, { useState, useMemo } from 'react';
import {
  Search,
  ExternalLink,
} from 'lucide-react';
import { Entity, Claim, Evidence, Document } from '../../types';

interface AtlasTableViewProps {
  entities: Entity[];
  claims: Claim[];
  evidenceList: Evidence[];
  documents: Document[];
  onSelectEntityInGraph: (entity: Entity) => void;
  onSelectClaimInGraph: (claim: Claim) => void;
}

export const AtlasTableView: React.FC<AtlasTableViewProps> = ({
  entities,
  claims,
  evidenceList,
  documents,
  onSelectEntityInGraph,
  onSelectClaimInGraph,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'entities' | 'claims' | 'evidence' | 'documents'>('entities');
  const [tableSearch, setTableSearch] = useState<string>('');

  const entityMap = useMemo(() => new Map<string, Entity>(entities.map((e) => [e.id, e])), [entities]);

  // Filtered Entities
  const filteredEntities = useMemo(() => {
    let list = entities;
    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase();
      list = list.filter(
        (e) =>
          e.canonical_name.toLowerCase().includes(q) ||
          e.id.toLowerCase().includes(q) ||
          e.type.toLowerCase().includes(q)
      );
    }
    return list;
  }, [entities, tableSearch]);

  // Filtered Claims
  const filteredClaims = useMemo(() => {
    let list = claims;
    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase();
      list = list.filter((c) => {
        const sub = entityMap.get(c.subject_id)?.canonical_name.toLowerCase() || '';
        const obj = entityMap.get(c.object_id)?.canonical_name.toLowerCase() || '';
        return sub.includes(q) || obj.includes(q) || c.predicate.toLowerCase().includes(q);
      });
    }
    return list;
  }, [claims, tableSearch, entityMap]);

  // Filtered Evidence
  const filteredEvidence = useMemo(() => {
    let list = evidenceList;
    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase();
      list = list.filter(
        (ev) => ev.quote.toLowerCase().includes(q) || ev.document_id.toLowerCase().includes(q)
      );
    }
    return list;
  }, [evidenceList, tableSearch]);

  // Filtered Documents
  const filteredDocuments = useMemo(() => {
    let list = documents;
    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase();
      list = list.filter(
        (d) => d.title.toLowerCase().includes(q) || d.id.toLowerCase().includes(q)
      );
    }
    return list;
  }, [documents, tableSearch]);

  return (
    <div className="flex-1 flex flex-col h-full bg-[#141413] text-xs text-[#F0EEE6] overflow-hidden">
      {/* Table Subheader: Search & Sub-tabs */}
      <div className="p-4 border-b border-[#343430] bg-[#1B1B19]/80 flex flex-wrap items-center justify-between gap-3">
        {/* Sub-tabs */}
        <div className="flex items-center space-x-1 p-0.5 rounded-lg bg-[#141413] border border-[#343430]">
          <button
            onClick={() => setActiveSubTab('entities')}
            className={`px-3 py-1.5 rounded-md font-medium transition-all ${
              activeSubTab === 'entities' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Entities ({filteredEntities.length})
          </button>
          <button
            onClick={() => setActiveSubTab('claims')}
            className={`px-3 py-1.5 rounded-md font-medium transition-all ${
              activeSubTab === 'claims' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Claims ({filteredClaims.length})
          </button>
          <button
            onClick={() => setActiveSubTab('evidence')}
            className={`px-3 py-1.5 rounded-md font-medium transition-all ${
              activeSubTab === 'evidence' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Evidence ({filteredEvidence.length})
          </button>
          <button
            onClick={() => setActiveSubTab('documents')}
            className={`px-3 py-1.5 rounded-md font-medium transition-all ${
              activeSubTab === 'documents' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            Documents ({filteredDocuments.length})
          </button>
        </div>

        {/* Search */}
        <div className="relative w-64">
          <Search className="w-3.5 h-3.5 text-[#A6A59F] absolute left-3 top-2.5" />
          <input
            type="text"
            value={tableSearch}
            onChange={(e) => setTableSearch(e.target.value)}
            placeholder={`Filter ${activeSubTab}...`}
            className="w-full pl-9 pr-3 py-1.5 bg-[#141413] border border-[#343430] focus:border-[#D97757] rounded-lg text-xs text-[#F0EEE6] placeholder-[#A6A59F]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Table Content */}
      <div className="flex-1 overflow-auto">
        {/* ENTITIES TABLE */}
        {activeSubTab === 'entities' && (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#1B1B19] border-b border-[#343430] text-[11px] font-mono uppercase text-[#A6A59F]">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Entity Name</th>
                <th className="py-2.5 px-4 font-semibold">Type</th>
                <th className="py-2.5 px-4 font-semibold">System ID</th>
                <th className="py-2.5 px-4 font-semibold">Aliases</th>
                <th className="py-2.5 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#343430]/60">
              {filteredEntities.map((ent) => (
                <tr key={ent.id} className="hover:bg-[#1B1B19]/60 transition-colors">
                  <td className="py-2.5 px-4 font-medium text-[#F0EEE6]">{ent.canonical_name}</td>
                  <td className="py-2.5 px-4">
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#242422] text-[#A6A59F] border border-[#343430]">
                      {ent.type}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#A6A59F]">{ent.id}</td>
                  <td className="py-2.5 px-4 text-[#A6A59F]">{ent.aliases?.join(', ') || '—'}</td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      onClick={() => onSelectEntityInGraph(ent)}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-[#242422] hover:bg-[#343430] text-[#D97757] font-medium transition-colors"
                    >
                      <span>View in Graph</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* CLAIMS TABLE */}
        {activeSubTab === 'claims' && (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#1B1B19] border-b border-[#343430] text-[11px] font-mono uppercase text-[#A6A59F]">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Subject</th>
                <th className="py-2.5 px-4 font-semibold">Predicate</th>
                <th className="py-2.5 px-4 font-semibold">Object</th>
                <th className="py-2.5 px-4 font-semibold">Polarity</th>
                <th className="py-2.5 px-4 font-semibold">Confidence</th>
                <th className="py-2.5 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#343430]/60">
              {filteredClaims.map((clm) => {
                const sub = entityMap.get(clm.subject_id);
                const obj = entityMap.get(clm.object_id);
                const isContradiction = clm.contradiction_ids && clm.contradiction_ids.length > 0;

                return (
                  <tr key={clm.id} className="hover:bg-[#1B1B19]/60 transition-colors">
                    <td className="py-2.5 px-4 font-medium text-[#6B8AFD]">
                      {sub?.canonical_name || clm.subject_id}
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-[#242422] text-[#D97757] border border-[#343430]">
                        {clm.predicate}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#5E9E7C]">
                      {obj?.canonical_name || clm.object_id}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center space-x-1.5">
                        <span className="font-mono text-[11px] text-[#A6A59F]">{clm.polarity}</span>
                        {isContradiction && (
                          <span className="px-1.5 py-0.2 rounded text-[9px] font-mono bg-red-950/80 text-red-400 border border-red-800">
                            Contradicted
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#A6A59F]">
                      {(clm.confidence * 100).toFixed(0)}%
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => onSelectClaimInGraph(clm)}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-[#242422] hover:bg-[#343430] text-[#D97757] font-medium transition-colors"
                      >
                        <span>Focus</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {/* EVIDENCE TABLE */}
        {activeSubTab === 'evidence' && (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#1B1B19] border-b border-[#343430] text-[11px] font-mono uppercase text-[#A6A59F]">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Quotation</th>
                <th className="py-2.5 px-4 font-semibold">Document</th>
                <th className="py-2.5 px-4 font-semibold">Page</th>
                <th className="py-2.5 px-4 font-semibold">Offsets</th>
                <th className="py-2.5 px-4 font-semibold">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#343430]/60">
              {filteredEvidence.map((ev) => (
                <tr key={ev.id} className="hover:bg-[#1B1B19]/60 transition-colors">
                  <td className="py-2.5 px-4 italic text-[#F0EEE6] max-w-md">"{ev.quote}"</td>
                  <td className="py-2.5 px-4 font-mono text-[#5E9E7C]">{ev.document_id}</td>
                  <td className="py-2.5 px-4 font-mono text-[#A6A59F]">{ev.page ?? '—'}</td>
                  <td className="py-2.5 px-4 font-mono text-[10px] text-[#A6A59F]">
                    [{ev.char_offset_start}:{ev.char_offset_end}]
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[#A6A59F]">
                    {(ev.confidence * 100).toFixed(0)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* DOCUMENTS TABLE */}
        {activeSubTab === 'documents' && (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#1B1B19] border-b border-[#343430] text-[11px] font-mono uppercase text-[#A6A59F]">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Document Title</th>
                <th className="py-2.5 px-4 font-semibold">Document ID</th>
                <th className="py-2.5 px-4 font-semibold">Source Type</th>
                <th className="py-2.5 px-4 font-semibold">Publication Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#343430]/60">
              {filteredDocuments.map((doc) => (
                <tr key={doc.id} className="hover:bg-[#1B1B19]/60 transition-colors">
                  <td className="py-2.5 px-4 font-medium text-[#F0EEE6]">{doc.title}</td>
                  <td className="py-2.5 px-4 font-mono text-[#A6A59F]">{doc.id}</td>
                  <td className="py-2.5 px-4">
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#242422] text-[#A6A59F] border border-[#343430]">
                      {doc.source_type}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[#A6A59F]">
                    {doc.publication_date || 'Undated'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
