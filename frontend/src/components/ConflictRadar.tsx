import React, { useEffect, useState } from 'react';
import {
  ShieldAlert,
  Scale,
  FileText,
  Clock,
  ArrowRight,
  Search,
  Network,
} from 'lucide-react';
import { Claim, Entity, Evidence } from '../types';
import { api } from '../services/api';

interface ConflictRadarProps {
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  onSelectEntity?: (entity: Entity) => void;
  onNavigateToAtlas?: () => void;
}

interface ContradictionEntry {
  claim_1: Claim;
  claim_2: Claim;
  subject_id: string;
  predicate: string;
  conflict_type: string;
}

export const ConflictRadar: React.FC<ConflictRadarProps> = ({
  onSelectClaim,
  onSelectDocument,
  onSelectEntity,
  onNavigateToAtlas,
}) => {
  const [pairs, setPairs] = useState<ContradictionEntry[]>([]);
  const [entitiesMap, setEntitiesMap] = useState<Record<string, Entity>>({});
  const [evidenceMap, setEvidenceMap] = useState<Record<string, Evidence[]>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPredicate, setSelectedPredicate] = useState<string>('ALL');

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.getContradictions(),
      api.getEntities(),
    ])
      .then(async ([contraData, ents]) => {
        const rawPairs: ContradictionEntry[] = (contraData as any).contradictions || [];
        setPairs(rawPairs);

        const entMap: Record<string, Entity> = {};
        for (const e of ents) {
          entMap[e.id] = e;
        }
        setEntitiesMap(entMap);

        // Fetch evidence for all involved claims
        const evMap: Record<string, Evidence[]> = {};
        for (const pair of rawPairs) {
          const c1 = pair.claim_1;
          const c2 = pair.claim_2;
          if (c1 && !evMap[c1.id]) {
            evMap[c1.id] = await api.getClaimEvidence(c1.id).catch(() => []);
          }
          if (c2 && !evMap[c2.id]) {
            evMap[c2.id] = await api.getClaimEvidence(c2.id).catch(() => []);
          }
        }
        setEvidenceMap(evMap);
      })
      .catch((err) => console.error('Error fetching contradictions:', err))
      .finally(() => setLoading(false));
  }, []);

  const predicates = Array.from(new Set(pairs.map((p) => p.predicate))).sort();

  const filteredPairs = pairs.filter((p) => {
    if (selectedPredicate !== 'ALL' && p.predicate !== selectedPredicate) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const subName = (entitiesMap[p.subject_id]?.canonical_name || p.subject_id).toLowerCase();
      const c1Obj = p.claim_1?.object_id.toLowerCase() || '';
      const c2Obj = p.claim_2?.object_id.toLowerCase() || '';
      return subName.includes(q) || c1Obj.includes(q) || c2Obj.includes(q) || p.predicate.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 font-sans">
      {/* Header Banner */}
      <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5 mb-1.5">
            <ShieldAlert className="w-5 h-5 text-coral-400" />
            <h2 className="text-base font-semibold text-white tracking-tight">Conflict Radar (Dialectical Contradictions)</h2>
          </div>
          <p className="text-xs text-graphite-400 leading-relaxed max-w-2xl">
            Detects contradictory assertions across disparate corpus documents. Opposing claims are compared side-by-side with exact source quotations and temporal scoping.
          </p>
        </div>

        {/* Epistemic Notice & Atlas Navigation */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
          {onNavigateToAtlas && (
            <button
              onClick={onNavigateToAtlas}
              className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-mono flex items-center space-x-1.5 transition-colors"
            >
              <Network className="w-3.5 h-3.5" />
              <span>Inspect in Atlas</span>
            </button>
          )}

          <div className="p-3 rounded-lg bg-coral-950/20 border border-coral-500/30 text-xs text-coral-300/90 max-w-md">
            <div className="flex items-center space-x-1.5 font-semibold text-coral-400 mb-0.5 font-mono">
              <Scale className="w-3.5 h-3.5" />
              <span>Epistemic Dialectic Standard</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              Majority source frequency does not establish ground truth. Opposing evidence is held in tension for empirical falsification.
            </p>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-graphite-900 border border-graphite-800 rounded-xl shadow-md text-xs">
        <div className="flex items-center space-x-3">
          {/* Search Box */}
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by subject or object..."
              className="pl-8 pr-3 py-1.5 bg-obsidian-950 border border-graphite-750 focus:border-indigo-500 rounded-lg text-xs text-slate-200 placeholder-graphite-500 focus:outline-none w-56"
            />
            <Search className="w-3.5 h-3.5 text-graphite-500 absolute left-2.5 top-2.5" />
          </div>

          {/* Predicate Selector */}
          <div className="flex items-center space-x-1.5 text-graphite-400 font-mono">
            <span>Predicate:</span>
            <select
              value={selectedPredicate}
              onChange={(e) => setSelectedPredicate(e.target.value)}
              className="bg-obsidian-950 border border-graphite-750 text-slate-200 rounded px-2.5 py-1 text-xs focus:outline-none"
            >
              <option value="ALL">All Predicates ({pairs.length})</option>
              {predicates.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="text-xs text-graphite-400 font-mono">
          Showing <span className="text-white font-bold">{filteredPairs.length}</span> contested assertions
        </div>
      </div>

      {/* Pairs List */}
      {loading ? (
        <div className="p-12 text-center text-xs text-graphite-400 font-mono">
          Scanning knowledge substrate for dialectical contradictions...
        </div>
      ) : filteredPairs.length === 0 ? (
        <div className="p-12 text-center rounded-xl bg-graphite-900 border border-graphite-800 text-graphite-400 text-xs">
          No dialectical contradictions match the active search criteria.
        </div>
      ) : (
        <div className="space-y-6">
          {filteredPairs.map((pair, idx) => {
            const c1 = pair.claim_1;
            const c2 = pair.claim_2;
            const subName = entitiesMap[pair.subject_id]?.canonical_name || pair.subject_id;
            const ev1 = c1 ? evidenceMap[c1.id] || [] : [];
            const ev2 = c2 ? evidenceMap[c2.id] || [] : [];

            return (
              <div
                key={idx}
                className="bg-graphite-900 border border-coral-500/30 rounded-xl overflow-hidden shadow-xl"
              >
                {/* Contradiction Header */}
                <div className="px-6 py-3.5 bg-obsidian-950 border-b border-graphite-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-3">
                    <span className="text-xs font-mono font-bold text-coral-400 px-2.5 py-0.5 rounded bg-coral-500/10 border border-coral-500/20">
                      DISPUTE #{idx + 1}
                    </span>
                    <span className="text-sm font-semibold text-white">
                      Subject:{' '}
                      <button
                        onClick={() => {
                          const ent = entitiesMap[pair.subject_id];
                          if (ent && onSelectEntity) onSelectEntity(ent);
                        }}
                        className="text-indigo-300 hover:text-indigo-200 underline font-bold"
                      >
                        {subName}
                      </button>
                    </span>
                    <span className="text-xs font-mono text-cyan-300 bg-cyan-950/60 px-2 py-0.5 rounded border border-cyan-800">
                      --[{pair.predicate}]--&gt;
                    </span>
                  </div>

                  <span className="text-[11px] font-mono uppercase text-graphite-400">
                    Type: <strong className="text-slate-300">{pair.conflict_type.replace('_', ' ')}</strong>
                  </span>
                </div>

                {/* Side-by-Side Contested Claims */}
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-graphite-800">
                  {/* Thesis / Claim A */}
                  <div className="p-6 space-y-4 bg-obsidian-900/40">
                    <div className="flex items-center justify-between pb-2 border-b border-graphite-800">
                      <div className="flex items-center space-x-2">
                        <span className="text-xs font-bold text-emerald-400 font-mono uppercase">
                          Claim A (Thesis)
                        </span>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold uppercase ${
                            c1.polarity === 'affirmed'
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : 'bg-coral-500/10 text-coral-400 border border-coral-500/20'
                          }`}
                        >
                          {c1.polarity}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-graphite-400">
                        ID: {c1.id.substring(0, 12)}...
                      </span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-graphite-400 font-mono uppercase">Asserted Target:</span>
                      <p className="text-sm font-bold text-slate-100">
                        {entitiesMap[c1.object_id]?.canonical_name || c1.object_id}
                      </p>
                    </div>

                    {c1.temporal_scope && (
                      <div className="flex items-center space-x-1.5 text-xs text-graphite-300 font-mono">
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Temporal: {c1.temporal_scope}</span>
                      </div>
                    )}

                    {/* Quotation Provenance */}
                    <div className="space-y-2 pt-2 border-t border-graphite-800/80">
                      <span className="text-[10px] text-graphite-400 font-mono uppercase block">
                        Source Evidence ({ev1.length}):
                      </span>
                      {ev1.map((ev, eIdx) => (
                        <div
                          key={eIdx}
                          className="p-3 rounded-lg bg-obsidian-950 border border-graphite-800 text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <button
                              onClick={() => onSelectDocument(ev.document_id)}
                              className="text-indigo-400 hover:text-indigo-300 flex items-center space-x-1 font-semibold"
                            >
                              <FileText className="w-3 h-3" />
                              <span>{ev.document_id}</span>
                            </button>
                            <span className="text-graphite-400">Offsets: [{ev.char_offset_start}:{ev.char_offset_end}]</span>
                          </div>
                          <p className="text-slate-300 italic text-[11px] bg-graphite-900/60 p-2 rounded border border-graphite-800">
                            "{ev.quote}"
                          </p>
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={() => onSelectClaim(c1)}
                      className="w-full py-1.5 rounded-lg bg-graphite-850 hover:bg-graphite-800 text-graphite-300 hover:text-white border border-graphite-750 text-xs font-mono transition-colors flex items-center justify-center space-x-1.5"
                    >
                      <span>Inspect Claim in Evidence Drawer</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Antithesis / Claim B */}
                  <div className="p-6 space-y-4 bg-obsidian-900/40">
                    <div className="flex items-center justify-between pb-2 border-b border-graphite-800">
                      <div className="flex items-center space-x-2">
                        <span className="text-xs font-bold text-coral-400 font-mono uppercase">
                          Claim B (Antithesis)
                        </span>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold uppercase ${
                            c2.polarity === 'affirmed'
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : 'bg-coral-500/10 text-coral-400 border border-coral-500/20'
                          }`}
                        >
                          {c2.polarity}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-graphite-400">
                        ID: {c2.id.substring(0, 12)}...
                      </span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-graphite-400 font-mono uppercase">Asserted Target:</span>
                      <p className="text-sm font-bold text-slate-100">
                        {entitiesMap[c2.object_id]?.canonical_name || c2.object_id}
                      </p>
                    </div>

                    {c2.temporal_scope && (
                      <div className="flex items-center space-x-1.5 text-xs text-graphite-300 font-mono">
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Temporal: {c2.temporal_scope}</span>
                      </div>
                    )}

                    {/* Quotation Provenance */}
                    <div className="space-y-2 pt-2 border-t border-graphite-800/80">
                      <span className="text-[10px] text-graphite-400 font-mono uppercase block">
                        Source Evidence ({ev2.length}):
                      </span>
                      {ev2.map((ev, eIdx) => (
                        <div
                          key={eIdx}
                          className="p-3 rounded-lg bg-obsidian-950 border border-graphite-800 text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <button
                              onClick={() => onSelectDocument(ev.document_id)}
                              className="text-indigo-400 hover:text-indigo-300 flex items-center space-x-1 font-semibold"
                            >
                              <FileText className="w-3 h-3" />
                              <span>{ev.document_id}</span>
                            </button>
                            <span className="text-graphite-400">Offsets: [{ev.char_offset_start}:{ev.char_offset_end}]</span>
                          </div>
                          <p className="text-slate-300 italic text-[11px] bg-graphite-900/60 p-2 rounded border border-graphite-800">
                            "{ev.quote}"
                          </p>
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={() => onSelectClaim(c2)}
                      className="w-full py-1.5 rounded-lg bg-graphite-850 hover:bg-graphite-800 text-graphite-300 hover:text-white border border-graphite-750 text-xs font-mono transition-colors flex items-center justify-center space-x-1.5"
                    >
                      <span>Inspect Claim in Evidence Drawer</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
