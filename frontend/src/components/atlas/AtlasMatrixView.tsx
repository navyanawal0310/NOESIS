import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Grid3X3,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../../services/api';
import {
  Claim,
  Document,
  Entity,
  Evidence,
  MatrixResponse,
} from '../../types';

interface AtlasMatrixViewProps {
  entities: Entity[];
  claims: Claim[];
  evidenceList: Evidence[];
  documents: Document[];
  onSelectEntityInGraph: (entity: Entity) => void;
  onSelectClaimInGraph: (claim: Claim) => void;
}

type MatrixCellEntry = {
  row_id: string;
  col_id: string;
  claim_ids: string[];
  predicates: string[];
  has_conflict: boolean;
  eligible_count: number;
  count: number;
};

export const AtlasMatrixView: React.FC<AtlasMatrixViewProps> = ({
  entities,
  claims,
  evidenceList,
  documents,
  onSelectEntityInGraph,
  onSelectClaimInGraph,
}) => {
  const [predicateFilter, setPredicateFilter] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<string>('');
  const [eligibleOnly, setEligibleOnly] = useState<boolean>(false);
  const [maxEntities, setMaxEntities] = useState<number>(16);
  const [matrixData, setMatrixData] = useState<MatrixResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [selectedCell, setSelectedCell] = useState<MatrixCellEntry | null>(null);

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const claimMap = useMemo(() => new Map(claims.map((c) => [c.id, c])), [claims]);
  const evidenceByClaim = useMemo(() => {
    const map = new Map<string, Evidence[]>();
    evidenceList.forEach((ev) => {
      const list = map.get(ev.claim_id) || [];
      list.push(ev);
      map.set(ev.claim_id, list);
    });
    return map;
  }, [evidenceList]);

  const predicates = useMemo(
    () => Array.from(new Set(claims.map((c) => c.predicate).filter(Boolean))).sort(),
    [claims]
  );

  // Local fallback aligned strictly with MatrixResponse schema
  const fallbackMatrix: MatrixResponse = useMemo(() => {
    const subset = entities.slice(0, maxEntities);
    const ids = new Set(subset.map((e) => e.id));
    const cells: MatrixResponse['cells'] = {};

    claims.forEach((c) => {
      if (!ids.has(c.subject_id) || !ids.has(c.object_id)) return;
      if (predicateFilter && c.predicate !== predicateFilter) return;
      const evs = evidenceByClaim.get(c.id) || [];
      if (sourceFilter && !evs.some((ev) => ev.document_id === sourceFilter)) return;
      if (eligibleOnly && evs.length === 0) return;

      const key = `${c.subject_id}::${c.object_id}`;
      if (!cells[key]) {
        cells[key] = {
          row_id: c.subject_id,
          col_id: c.object_id,
          claim_ids: [],
          predicates: [],
          has_conflict: false,
          eligible_count: 0,
          count: 0,
        };
      }
      const cell = cells[key];
      cell.claim_ids.push(c.id);
      if (!cell.predicates.includes(c.predicate)) cell.predicates.push(c.predicate);
      if ((c.contradiction_ids || []).length > 0 || c.polarity === 'negated') {
        cell.has_conflict = true;
      }
      if (evs.length > 0) cell.eligible_count += 1;
      cell.count += 1;
    });

    return {
      entities: subset.map((e) => ({
        id: e.id,
        canonical_name: e.canonical_name,
        type: e.type,
        degree: claims.filter((c) => c.subject_id === e.id || c.object_id === e.id).length,
      })),
      cells,
      truncated: entities.length > maxEntities,
      total_entity_count: entities.length,
      limitations: [
        'Blank cells represent no currently indexed relationship — not verified absence.',
      ],
      graph_revision: '',
    };
  }, [entities, claims, evidenceByClaim, maxEntities, predicateFilter, sourceFilter, eligibleOnly]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.getAtlasMatrix({
          predicate: predicateFilter || undefined,
          source_id: sourceFilter || undefined,
          eligible_only: eligibleOnly,
          max_entities: maxEntities,
        });
        if (mounted) {
          setMatrixData(res);
          setSelectedCell(null);
        }
      } catch {
        if (mounted) {
          setMatrixData(fallbackMatrix);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [predicateFilter, sourceFilter, eligibleOnly, maxEntities, fallbackMatrix]);

  const activeMatrix = matrixData || fallbackMatrix;
  const nonEmptyCount = Object.keys(activeMatrix.cells).length;

  return (
    <div className="flex-1 flex h-full overflow-hidden bg-[#141413]">
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Matrix Controls */}
        <div className="px-4 py-3 border-b border-[#343430] bg-[#181816] flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[#F0EEE6]">
            <Grid3X3 className="w-4 h-4 text-[#D97757]" />
            <span>Relationship Matrix</span>
          </div>

          <select
            value={predicateFilter}
            onChange={(e) => setPredicateFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6]"
          >
            <option value="">All predicates</option>
            {predicates.map((pred) => (
              <option key={pred} value={pred}>
                {pred}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6]"
          >
            <option value="">All sources</option>
            {documents.map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.title || doc.id}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#E6E4DC] cursor-pointer">
            <input
              type="checkbox"
              checked={eligibleOnly}
              onChange={(e) => setEligibleOnly(e.target.checked)}
              className="accent-[#D97757]"
            />
            <span>Eligible evidence only</span>
          </label>

          <select
            value={maxEntities}
            onChange={(e) => setMaxEntities(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#A6A59F]"
          >
            <option value={12}>Top 12 entities</option>
            <option value={16}>Top 16 entities</option>
            <option value={24}>Top 24 entities</option>
          </select>

          <div className="ml-auto flex items-center gap-3 text-[11px] text-[#8C8A82]">
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#34D399]/30 border border-[#34D399]" />
              <span>Supported</span>
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#F43F5E]/30 border border-[#F43F5E]" />
              <span>Conflicting</span>
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#1B1B19] border border-[#343430]" />
              <span>No indexed link</span>
            </span>
          </div>
        </div>

        {/* Epistemic Disclaimer */}
        <div className="px-4 py-1.5 border-b border-[#2C2C28] bg-[#161614] text-[11px] text-[#8C8A82] flex items-center justify-between">
          <span>
            Blank cells represent no currently indexed relationship between two entities — not verified negative absence.
          </span>
          <span className="font-mono">
            {loading
              ? 'Updating matrix...'
              : `${nonEmptyCount} active links across ${activeMatrix.entities.length} entities`}
          </span>
        </div>

        {/* Scrollable Matrix Grid */}
        <div className="flex-1 overflow-auto p-4">
          {activeMatrix.entities.length === 0 ? (
            <div className="h-full flex items-center justify-center text-[13px] text-[#8C8A82]">
              No entities match the current corpus or filter criteria.
            </div>
          ) : (
            <table className="border-collapse text-left">
              <thead>
                <tr>
                  <th className="sticky top-0 left-0 z-20 bg-[#1B1B19] border border-[#343430] px-3 py-2 text-[11px] font-semibold text-[#A6A59F] min-w-[160px]">
                    Subject \ Object
                  </th>
                  {activeMatrix.entities.map((colEnt) => (
                    <th
                      key={colEnt.id}
                      className="sticky top-0 z-10 bg-[#1B1B19] border border-[#343430] px-2 py-2 text-[11px] font-medium text-[#F0EEE6] min-w-[115px] max-w-[130px]"
                      title={colEnt.canonical_name}
                    >
                      <button
                        onClick={() => {
                          const full = entityMap.get(colEnt.id);
                          if (full) onSelectEntityInGraph(full);
                        }}
                        className="truncate block w-full text-left hover:text-[#D97757]"
                      >
                        {colEnt.canonical_name}
                      </button>
                      <div className="text-[9px] font-mono text-[#7E7C75]">{colEnt.type}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeMatrix.entities.map((rowEnt) => (
                  <tr key={rowEnt.id}>
                    <th className="sticky left-0 z-10 bg-[#1B1B19] border border-[#343430] px-3 py-2 text-[11px] font-medium text-[#F0EEE6] min-w-[160px] max-w-[200px]">
                      <button
                        onClick={() => {
                          const full = entityMap.get(rowEnt.id);
                          if (full) onSelectEntityInGraph(full);
                        }}
                        className="truncate block w-full text-left hover:text-[#D97757]"
                        title={rowEnt.canonical_name}
                      >
                        {rowEnt.canonical_name}
                      </button>
                      <div className="text-[9px] font-mono text-[#7E7C75]">{rowEnt.type}</div>
                    </th>
                    {activeMatrix.entities.map((colEnt) => {
                      if (rowEnt.id === colEnt.id) {
                        return (
                          <td
                            key={colEnt.id}
                            className="border border-[#2A2A27] bg-[#161614] px-2 py-2 text-center text-[10px] text-[#52524E]"
                          >
                            —
                          </td>
                        );
                      }

                      const cell = activeMatrix.cells[`${rowEnt.id}::${colEnt.id}`];
                      const isSelected =
                        selectedCell &&
                        selectedCell.row_id === rowEnt.id &&
                        selectedCell.col_id === colEnt.id;

                      if (!cell) {
                        return (
                          <td
                            key={colEnt.id}
                            className="border border-[#2A2A27] bg-[#141413] px-2 py-2 text-center text-[10px] text-[#454540]"
                            title="No indexed relationship"
                          >
                            ·
                          </td>
                        );
                      }

                      const status = cell.has_conflict
                        ? 'conflicting'
                        : cell.eligible_count > 0
                        ? 'supported'
                        : 'insufficient';

                      const toneClasses =
                        status === 'conflicting'
                          ? 'bg-[#F43F5E]/15 border-[#F43F5E]/40 text-[#FDA4AF] hover:bg-[#F43F5E]/25'
                          : status === 'supported'
                          ? 'bg-[#34D399]/15 border-[#34D399]/40 text-[#A7F3D0] hover:bg-[#34D399]/25'
                          : 'bg-[#E3B065]/15 border-[#E3B065]/40 text-[#FDE68A] hover:bg-[#E3B065]/25';

                      return (
                        <td key={colEnt.id} className="border border-[#2A2A27] p-1 bg-[#141413]">
                          <button
                            onClick={() => setSelectedCell(cell)}
                            className={`w-full rounded px-1.5 py-1.5 text-left border transition-colors ${toneClasses} ${
                              isSelected ? 'ring-2 ring-[#D97757]' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] font-mono">
                              <span>{cell.count} claim{cell.count === 1 ? '' : 's'}</span>
                              {cell.has_conflict ? (
                                <ShieldAlert className="w-3 h-3 text-[#F43F5E]" />
                              ) : status === 'supported' ? (
                                <CheckCircle2 className="w-3 h-3 text-[#34D399]" />
                              ) : (
                                <AlertTriangle className="w-3 h-3 text-[#E3B065]" />
                              )}
                            </div>
                            <div className="text-[10px] truncate opacity-90 mt-0.5">
                              {cell.predicates[0]}
                            </div>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Right Cell Detail Inspector */}
      {selectedCell && (
        <aside className="w-[340px] shrink-0 border-l border-[#343430] bg-[#181816] flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[#343430] bg-[#1B1B19]">
            <div className="text-[11px] uppercase tracking-wider text-[#8C8A82]">
              Cell Relationship Evidence
            </div>
            <div className="text-[13px] font-semibold text-[#F0EEE6] mt-1">
              {(entityMap.get(selectedCell.row_id)?.canonical_name || selectedCell.row_id)}{' '}
              <span className="text-[#D97757]">→</span>{' '}
              {(entityMap.get(selectedCell.col_id)?.canonical_name || selectedCell.col_id)}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {selectedCell.claim_ids.map((cid) => {
              const claim = claimMap.get(cid);
              const evs = evidenceByClaim.get(cid) || [];
              if (!claim) return null;
              return (
                <div
                  key={cid}
                  className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-[#D97757]">{claim.predicate}</span>
                    <span className="text-[10px] font-mono text-[#8C8A82]">{claim.polarity}</span>
                  </div>
                  {evs.length === 0 ? (
                    <p className="text-[11px] text-[#8C8A82]">
                      No attached evidence records in current workspace.
                    </p>
                  ) : (
                    evs.slice(0, 2).map((ev) => (
                      <div key={ev.id} className="text-[11px] text-[#D6D4CC] border-l-2 border-[#D97757]/50 pl-2">
                        &ldquo;{ev.quote}&rdquo;
                        <div className="text-[10px] font-mono text-[#7E7C75] mt-0.5 flex items-center gap-1">
                          <FileText className="w-3 h-3" />
                          <span>{ev.document_id}</span>
                        </div>
                      </div>
                    ))
                  )}
                  <button
                    onClick={() => onSelectClaimInGraph(claim)}
                    className="w-full py-1.5 rounded bg-[#242422] hover:bg-[#2F2F2B] text-[11px] text-[#F0EEE6] transition-colors"
                  >
                    Focus Claim in Graph
                  </button>
                </div>
              );
            })}
          </div>
        </aside>
      )}
    </div>
  );
};
