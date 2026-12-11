import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitFork,
  Layers,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  StressExperimentResponse,
  StressScenarioRecord,
} from '../../types';

interface StressImpactViewProps {
  experiment: StressExperimentResponse;
  selectedDocumentId: string | null;
  onSelectDocumentId: (docId: string | null) => void;
  showTechnicalIds?: boolean;
}

export const StressImpactView: React.FC<StressImpactViewProps> = ({
  experiment,
  selectedDocumentId,
  onSelectDocumentId,
  showTechnicalIds = false,
}) => {
  const activeSource = experiment.sources.find((s) => s.document_id === selectedDocumentId) || experiment.sources[0];

  return (
    <div className="p-6 bg-[#141413] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-[#F0EEE6] flex items-center gap-2">
            <GitFork className="w-4 h-4 text-[#D97757]" />
            <span>Evidence Impact Map (Documents → Quotes → Claims → Conclusion)</span>
          </h3>
          <p className="text-[12.5px] text-[#8C8A82] mt-0.5">
            Select any source document to trace which verbatim quotations, indexed claims, and reasoning paths depend on it.
          </p>
        </div>
      </div>

      {/* 4-Column Traceability Flow without nested scrollboxes */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start">
        {/* Column 1: Source Documents */}
        <div className="p-3.5 rounded-xl border border-[#343430] bg-[#181816] space-y-2.5">
          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#8C8A82]">
            1. Source Documents ({experiment.sources.length})
          </div>
          <div className="space-y-2">
            {experiment.sources.map((src) => {
              const selected = activeSource?.document_id === src.document_id;
              return (
                <button
                  key={src.document_id}
                  onClick={() => onSelectDocumentId(src.document_id)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                    selected
                      ? 'border-[#D97757] bg-[#D97757]/12'
                      : src.is_excluded
                      ? 'border-[#F43F5E]/35 bg-[#141413] opacity-65'
                      : 'border-[#343430] bg-[#141413] hover:border-[#494842]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[12px] font-medium text-[#F0EEE6] leading-snug">
                      {src.title}
                    </span>
                    {src.is_critical && (
                      <span className="px-1.5 py-0.5 rounded bg-[#D97757]/20 text-[#D97757] text-[10px] font-medium shrink-0">
                        Essential
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#8C8A82] mt-1">
                    {src.supporting_evidence_count} supporting · {src.opposing_evidence_count} opposing
                    {showTechnicalIds && <span className="ml-1.5 font-mono text-[10px]">({src.document_id})</span>}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Column 2: Quotes from Selected Document */}
        <div className="p-3.5 rounded-xl border border-[#343430] bg-[#181816] space-y-2.5">
          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#8C8A82]">
            2. Source Quotations
          </div>
          {!activeSource ? (
            <p className="text-[12px] text-[#7E7C75]">Select a source document.</p>
          ) : (
            <div className="space-y-2">
              {activeSource.supporting_quotes.map((q, idx) => (
                <div
                  key={`sup_${q.evidence_id}_${q.claim_id}_${idx}`}
                  className="p-2.5 rounded-lg border border-[#34D399]/30 bg-[#141413] space-y-1"
                >
                  <span className="text-[10.5px] font-mono text-[#7BC29A]">Supporting · {q.predicate}</span>
                  <p className="text-[11.5px] text-[#E6E4DC] italic leading-relaxed">&ldquo;{q.quote}&rdquo;</p>
                </div>
              ))}
              {activeSource.opposing_quotes.map((q, idx) => (
                <div
                  key={`opp_${q.evidence_id}_${q.claim_id}_${idx}`}
                  className="p-2.5 rounded-lg border border-[#F43F5E]/30 bg-[#141413] space-y-1"
                >
                  <span className="text-[10.5px] font-mono text-[#FDA4AF]">Opposing · {q.predicate}</span>
                  <p className="text-[11.5px] text-[#E6E4DC] italic leading-relaxed">&ldquo;{q.quote}&rdquo;</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Column 3: Dependent Claims */}
        <div className="p-3.5 rounded-xl border border-[#343430] bg-[#181816] space-y-2.5">
          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#8C8A82]">
            3. Dependent Relationships
          </div>
          <div className="space-y-2">
            {experiment.original_graph.edges.map((edge) => {
              const linked = activeSource
                ? activeSource.affected_claim_ids.includes(edge.id) ||
                  activeSource.opposing_quotes.some((q) => q.claim_id === edge.id)
                : false;
              return (
                <div
                  key={edge.id}
                  className={`p-2.5 rounded-lg border text-[11.5px] space-y-1 ${
                    linked
                      ? 'border-[#D97757] bg-[#D97757]/10'
                      : 'border-[#2C2C28] bg-[#141413] opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[#D97757]">{edge.predicate}</span>
                    <span className="text-[10px] font-mono text-[#A6A59F]">{edge.diff_status}</span>
                  </div>
                  <div className="text-[#E6E4DC]">
                    Supporting records: {edge.evidence_count}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Column 4: Reasoning Paths & Conclusion */}
        <div className="p-3 rounded-xl border border-[#343430] bg-[#181816] space-y-3">
          <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#8C8A82]">
            4. Reasoning Paths → Answer
          </div>
          <div className="space-y-1.5">
            {experiment.impact_map.paths.map((p) => {
              const usesDoc = activeSource
                ? p.supporting_document_ids.includes(activeSource.document_id)
                : false;
              return (
                <div
                  key={p.path_index}
                  className={`p-2.5 rounded-lg border text-[11px] flex items-center justify-between ${
                    usesDoc
                      ? 'border-[#D97757] bg-[#D97757]/10'
                      : 'border-[#2C2C28] bg-[#141413]'
                  }`}
                >
                  <span className="text-[#F0EEE6]">
                    Path #{p.path_index + 1} ({p.claim_ids.length} hops)
                  </span>
                  {p.survives_modified ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-[#F43F5E]" />
                  )}
                </div>
              );
            })}
          </div>

          <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-[#8C8A82]">
              Conclusion Target
            </div>
            <div className="text-[13px] font-semibold text-[#F0EEE6]">
              {experiment.impact_map.conclusion_target}
            </div>
            <div className="text-[11px] text-[#D97757]">
              {experiment.conclusion_comparison.outcome_category}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface StressScenarioComparisonProps {
  scenarios: StressScenarioRecord[];
  currentRevision: string;
  onSelectScenario: (scenario: StressScenarioRecord) => void;
}

export const StressScenarioComparison: React.FC<StressScenarioComparisonProps> = ({
  scenarios,
  currentRevision,
  onSelectScenario,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    scenarios.slice(0, 4).map((s) => s.scenarioId)
  );

  const visibleScenarios = scenarios.filter(
    (s) => selectedIds.length === 0 || selectedIds.includes(s.scenarioId)
  );
  const revisionsSet = new Set(visibleScenarios.map((s) => s.graphRevision));
  const plansSet = new Set(
    visibleScenarios.map((s) => `${s.plan.start_entity}::${s.plan.steps.map((st) => st.predicate).join('>')}`)
  );

  return (
    <div className="p-6 bg-[#141413] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-[#F0EEE6] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#D97757]" />
            <span>What-If Scenario Comparison ({scenarios.length} saved)</span>
          </h3>
          <p className="text-[12px] text-[#8C8A82]">
            Compare computed conclusions, surviving paths, affected claims, and conflict status across scenario subsets.
          </p>
        </div>
      </div>

      {(revisionsSet.size > 1 || plansSet.size > 1) && (
        <div className="p-3 rounded-lg border border-[#E3B065]/40 bg-[#E3B065]/10 text-[12px] text-[#FDE68A] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Notice: selected scenarios span different graph revisions or distinct source queries — direct comparison should account for those differences.
          </span>
        </div>
      )}

      {/* Scenario Selector Chips */}
      <div className="flex flex-wrap gap-1.5">
        {scenarios.map((sc) => {
          const checked = selectedIds.includes(sc.scenarioId);
          return (
            <button
              key={sc.scenarioId}
              onClick={() =>
                setSelectedIds((prev) =>
                  checked ? prev.filter((id) => id !== sc.scenarioId) : [...prev, sc.scenarioId]
                )
              }
              className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors ${
                checked
                  ? 'bg-[#D97757]/15 border-[#D97757] text-[#F0EEE6]'
                  : 'bg-[#1B1B19] border-[#343430] text-[#8C8A82]'
              }`}
            >
              {sc.title}
            </button>
          );
        })}
      </div>

      {visibleScenarios.length === 0 ? (
        <div className="p-8 text-center rounded-xl border border-[#343430] bg-[#181816] text-[12.5px] text-[#8C8A82]">
          Create two or more counterfactual scenarios in the left Scenarios tab to compare them side by side.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#343430] bg-[#181816]">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[#343430] bg-[#1B1B19] text-[10.5px] uppercase tracking-wider text-[#8C8A82]">
                <th className="px-3.5 py-2.5">Scenario</th>
                <th className="px-3.5 py-2.5">Outcome</th>
                <th className="px-3.5 py-2.5">Modified Answer</th>
                <th className="px-3.5 py-2.5">Excluded Scope</th>
                <th className="px-3.5 py-2.5">Surviving Paths</th>
                <th className="px-3.5 py-2.5">Affected Claims</th>
                <th className="px-3.5 py-2.5">Evidence Left</th>
                <th className="px-3.5 py-2.5">Conflicts</th>
                <th className="px-3.5 py-2.5">Revision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2A2A27]">
              {visibleScenarios.map((sc) => {
                const cmp = sc.result.conclusion_comparison;
                const stale = Boolean(currentRevision && sc.graphRevision !== currentRevision);
                return (
                  <tr
                    key={sc.scenarioId}
                    onClick={() => onSelectScenario(sc)}
                    className="hover:bg-[#22221F] cursor-pointer transition-colors"
                  >
                    <td className="px-3.5 py-2.5 font-medium text-[#F0EEE6]" title={sc.scenarioId}>
                      <div>{sc.title}</div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10.5px] font-medium ${
                          cmp.outcome_category === 'Conclusion remains supported'
                            ? 'bg-[#34D399]/15 text-[#A7F3D0]'
                            : cmp.outcome_category === 'Conclusion no longer supported'
                            ? 'bg-[#F43F5E]/15 text-[#FDA4AF]'
                            : 'bg-[#E3B065]/15 text-[#FDE68A]'
                        }`}
                      >
                        {cmp.outcome_category}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-[#E6E4DC]">
                      {cmp.modified_answers.join(', ') || 'None supported'}
                    </td>
                    <td className="px-3.5 py-2.5 text-[11px] font-mono text-[#A6A59F]">
                      {[...cmp.excluded_document_ids, ...cmp.excluded_source_groups].join(', ') ||
                        (sc.includedOnlyDocumentIds ? `Only: ${sc.includedOnlyDocumentIds.join(', ')}` : 'None')}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[#F0EEE6]">
                      {cmp.remaining_paths_count} / {cmp.original_paths_count}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[#A6A59F]">
                      {sc.result.affected_claims.length}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[#A6A59F]">
                      {cmp.remaining_eligible_evidence_count} / {cmp.original_eligible_evidence_count}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono">
                      {cmp.remaining_conflicts_count > 0 ? (
                        <span className="text-[#F43F5E] inline-flex items-center gap-1">
                          <ShieldAlert className="w-3 h-3" />
                          {cmp.remaining_conflicts_count}
                        </span>
                      ) : (
                        <span className="text-[#8C8A82]">0</span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[10.5px]">
                      {stale ? (
                        <span className="text-[#E3B065]">Stale</span>
                      ) : (
                        <span className="text-[#34D399]">Current</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
