import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, GitCompare, ShieldAlert, X } from 'lucide-react';
import { SavedFinding } from '../../types';

interface FindingComparisonModalProps {
  findings: SavedFinding[];
  isOpen: boolean;
  onClose: () => void;
}

export const FindingComparisonModal: React.FC<FindingComparisonModalProps> = ({
  findings,
  isOpen,
  onClose,
}) => {
  const [left, right] = findings;

  const diffAnalysis = useMemo(() => {
    if (!left || !right) return null;
    const entitiesLeft = new Set([
      ...left.terminalEntities,
      ...left.pathsDetail.flatMap((p) =>
        p.segments.flatMap((s) => [s.from_entity_name, s.to_entity_name])
      ),
    ]);
    const entitiesRight = new Set([
      ...right.terminalEntities,
      ...right.pathsDetail.flatMap((p) =>
        p.segments.flatMap((s) => [s.from_entity_name, s.to_entity_name])
      ),
    ]);

    const sharedEntities = Array.from(entitiesLeft).filter((e) => entitiesRight.has(e));
    const uniqueLeft = Array.from(entitiesLeft).filter((e) => !entitiesRight.has(e));
    const uniqueRight = Array.from(entitiesRight).filter((e) => !entitiesLeft.has(e));

    const docsLeft = new Set(left.supportingDocumentIds);
    const docsRight = new Set(right.supportingDocumentIds);
    const sharedDocs = Array.from(docsLeft).filter((d) => docsRight.has(d));

    const sameTarget = sharedEntities.length > 0 || left.terminalEntities.some((t) => right.terminalEntities.includes(t));

    return {
      sharedEntities,
      uniqueLeft,
      uniqueRight,
      sharedDocs,
      compatible: sameTarget,
    };
  }, [left, right]);

  if (!isOpen || !left || !right || !diffAnalysis) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      data-testid="finding-comparison-modal"
    >
      <div className="w-full max-w-5xl max-h-[88vh] bg-[#1B1B19] border border-[#343430] rounded-xl shadow-2xl flex flex-col overflow-hidden text-[#F0EEE6]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#343430] flex items-center justify-between bg-[#141413]">
          <div className="flex items-center gap-2">
            <GitCompare className="w-4 h-4 text-[#D97757]" />
            <h2 className="text-[15px] font-medium">Compare Saved Findings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#242422]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Compatibility & Entity Overlap Summary */}
          <div
            className={`p-3 rounded-lg border text-[12px] flex flex-wrap items-center justify-between gap-2 ${
              diffAnalysis.compatible
                ? 'bg-[#242422] border-[#343430]'
                : 'bg-[#D99B43]/10 border-[#D99B43]/40 text-[#E3B065]'
            }`}
          >
            <div className="flex items-center gap-2">
              {diffAnalysis.compatible ? (
                <CheckCircle2 className="w-4 h-4 text-[#5E9E7C]" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#E3B065]" />
              )}
              <span>
                {diffAnalysis.compatible
                  ? `Shared entities detected (${diffAnalysis.sharedEntities.join(', ')}). Side-by-side comparison reflects overlapping graph lineage.`
                  : 'These two findings share no intermediate or terminal entities. Treat as distinct questions rather than a direct contradiction.'}
              </span>
            </div>
            <span className="font-mono text-[11px] text-[#A6A59F]">
              Shared sources: {diffAnalysis.sharedDocs.length}
            </span>
          </div>

          {/* Side-by-Side Columns */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { item: left, unique: diffAnalysis.uniqueLeft, label: 'Finding A' },
              { item: right, unique: diffAnalysis.uniqueRight, label: 'Finding B' },
            ].map(({ item, unique, label }) => (
              <div
                key={item.id}
                className="rounded-xl bg-[#141413] border border-[#343430] p-4 space-y-3"
              >
                <div className="flex items-center justify-between text-[11px] font-mono text-[#7E7C75]">
                  <span className="text-[#D97757] uppercase">{label}</span>
                  <span>
                    {(item.confidence * 100).toFixed(0)}% conf · {item.hopCount}h
                  </span>
                </div>
                <h3 className="text-[14px] font-medium text-[#F0EEE6]">{item.question}</h3>
                <p className="text-[12.5px] text-[#A6A59F] leading-relaxed">{item.answerSummary}</p>

                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono pt-1">
                  <div className="p-2 rounded bg-[#1B1B19] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px] uppercase">Temporal Scope</span>
                    <span className="text-[#F0EEE6]">{item.temporalConstraint || 'Unrestricted'}</span>
                  </div>
                  <div className="p-2 rounded bg-[#1B1B19] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px] uppercase">Exclusions</span>
                    <span className="text-[#F0EEE6]">
                      {item.excludedDocumentIds.length > 0
                        ? item.excludedDocumentIds.join(', ')
                        : 'None'}
                    </span>
                  </div>
                </div>

                {/* Reasoning Paths */}
                <div className="space-y-1">
                  <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] block">
                    Reasoning Paths ({item.pathsDetail.length})
                  </span>
                  {item.pathsDetail.slice(0, 3).map((p) => (
                    <div
                      key={p.path_index}
                      className="p-2 rounded bg-[#1B1B19] border border-[#343430] text-[11px] font-mono text-[#F0EEE6]"
                    >
                      {p.segments
                        .map((s) => `${s.from_entity_name} —${s.predicate}→ ${s.to_entity_name}`)
                        .join(' | ')}
                    </div>
                  ))}
                </div>

                {/* Unique Entities */}
                <div className="space-y-1">
                  <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] block">
                    Unique Entities ({unique.length})
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {unique.length === 0 ? (
                      <span className="text-[11px] text-[#7E7C75] italic">None</span>
                    ) : (
                      unique.map((u) => (
                        <span
                          key={u}
                          className="px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[11px]"
                        >
                          {u}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* Supporting vs Opposing Sources */}
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono">
                  <span className="text-[#5E9E7C]">
                    Supporting: {item.supportingDocumentIds.join(', ') || 'None'}
                  </span>
                  {item.opposingDocumentIds.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#D96B57]">
                      <ShieldAlert className="w-3 h-3" />
                      Opposing: {item.opposingDocumentIds.join(', ')}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Shared Entities Banner */}
          {diffAnalysis.sharedEntities.length > 0 && (
            <div className="rounded-lg bg-[#141413] border border-[#343430] p-3 space-y-1.5">
              <span className="text-[10.5px] font-mono uppercase text-[#D97757] block">
                Shared Entities Across Both Findings ({diffAnalysis.sharedEntities.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {diffAnalysis.sharedEntities.map((e) => (
                  <span
                    key={e}
                    className="px-2 py-0.5 rounded bg-[#D97757]/15 border border-[#D97757]/35 text-[11.5px] text-[#F0EEE6]"
                  >
                    {e}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
