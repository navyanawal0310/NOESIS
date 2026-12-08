import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  StressExperimentHistoryEntry,
  StressExperimentResponse,
  StressScenarioRecord,
  StructuredQueryPlan,
  WorkspaceId,
} from '../types';
import {
  durableDeleteRecord,
  durableListRecords,
  durableUpsertRecord,
} from '../storage/workspaceStorage';

const STRESS_HISTORY_KEY = 'noesis_stress_experiments_v1';

export function buildExperimentMarkdownReport(params: {
  title: string;
  question: string;
  experiment: StressExperimentResponse;
  notes?: string;
}): string {
  const { title, question, experiment, notes } = params;
  const cmp = experiment.conclusion_comparison;
  const rob = experiment.robustness_assessment;

  const lines: string[] = [
    `# NOESIS Stress Lab Report: ${title}`,
    '',
    `- **Investigation ID:** \`${experiment.investigation_id}\``,
    `- **Generated At:** ${experiment.executed_at}`,
    `- **Execution Duration:** ${experiment.execution_duration_ms} ms`,
    `- **Graph Revision:** \`${experiment.graph_revision || 'unknown'}\``,
    `- **Outcome Category:** ${cmp.outcome_category}`,
    `- **Original Question:** ${question}`,
    '',
    '## 1. Conclusion Comparison',
    `- **Original Answer(s):** ${cmp.original_answers.join(', ') || 'None'} (${cmp.original_status})`,
    `- **Modified Answer(s):** ${cmp.modified_answers.join(', ') || 'None supported'} (${cmp.modified_status})`,
    `- **Reasoning Paths:** ${cmp.remaining_paths_count} surviving / ${cmp.original_paths_count} original (${cmp.invalidated_paths_count ?? experiment.invalidated_paths.length} invalidated)`,
    `- **Eligible Evidence Records:** ${cmp.remaining_eligible_evidence_count} surviving / ${cmp.original_eligible_evidence_count} original`,
    `- **Excluded Sources:** ${cmp.excluded_document_ids.join(', ') || 'None'}`,
    `- **Excluded Evidence Records:** ${(cmp.excluded_evidence_ids || []).join(', ') || 'None'}`,
    `- **Excluded Source Dependency Groups:** ${cmp.excluded_source_groups.join(', ') || 'None'}`,
    `- **Conflict Counts:** ${cmp.remaining_conflicts_count} remaining / ${cmp.original_conflicts_count} original`,
    '',
    `> ${cmp.epistemic_note}`,
    '',
    '## 2. Robustness Assessment',
    `- **Classification:** ${rob.readability_label}`,
    `- **Evidence Survival Ratio:** ${rob.evidence_survival_numerator} / ${rob.evidence_survival_denominator} tested removals (${rob.evidence_survival_definition})`,
    `- **Tested Single-Source Removals:** ${rob.tested_single_source_removals} (${rob.invalidating_single_removals} invalidated conclusion)`,
    `- **Tested Dependency Group Removals:** ${rob.tested_group_removals}`,
    ...(rob.opposing_removal_outcome ? [`- **Opposing Evidence Removal Outcome:** ${rob.opposing_removal_outcome}`] : []),
    `- **Analysis Completeness:** ${rob.analysis_completeness}`,
    '',
    '## 3. Critical Sources & Affected Claims',
  ];

  if (experiment.critical_sources_detail.length === 0) {
    lines.push('- No single source caused complete conclusion collapse in tested runs.');
  } else {
    experiment.critical_sources_detail.forEach((cs) => {
      lines.push(`- **${cs.title}** (\`${cs.document_id}\`): ${cs.explanation}`);
    });
  }

  lines.push('', '### Affected Claims Diff');
  if (experiment.affected_claims.length === 0) {
    lines.push('- All traversed claims remained unchanged under this experiment.');
  } else {
    experiment.affected_claims.forEach((ac) => {
      lines.push(
        `- \`[${ac.diff_status.toUpperCase()}]\` ${ac.subject_name} —[${ac.predicate}]→ ${ac.object_name} (evidence: ${ac.remaining_evidence_count}/${ac.original_evidence_count})`
      );
    });
  }

  lines.push('', '## 4. Supporting Evidence & Quotations');
  experiment.sources.forEach((src) => {
    lines.push(`### ${src.title} (\`${src.document_id}\`)${src.is_excluded ? ' [EXCLUDED]' : ''}`);
    src.supporting_quotes.slice(0, 4).forEach((q) => {
      lines.push(`- [${q.predicate}] "${q.quote}" (offsets ${q.char_offset_start}:${q.char_offset_end})`);
    });
  });

  if (notes?.trim()) {
    lines.push('', '## 5. Analyst Notes', notes.trim());
  }

  lines.push(
    '',
    '## Limitations',
    `- ${experiment.source_dependency_summary.heuristic_disclaimer}`,
    `- ${cmp.epistemic_note}`
  );

  return lines.join('\n');
}

export function buildExperimentJsonExport(params: {
  title: string;
  question: string;
  experiment: StressExperimentResponse;
  notes?: string;
}): Record<string, any> {
  return {
    export_format: 'noesis_stress_lab_experiment_v2',
    exported_at: new Date().toISOString(),
    investigation_id: params.experiment.investigation_id,
    title: params.title,
    original_question: params.question,
    graph_revision: params.experiment.graph_revision,
    executed_at: params.experiment.executed_at,
    execution_duration_ms: params.experiment.execution_duration_ms,
    warnings: params.experiment.warnings,
    original_plan: params.experiment.original_plan,
    modified_plan: params.experiment.modified_plan,
    conclusion_comparison: params.experiment.conclusion_comparison,
    surviving_paths: params.experiment.surviving_paths,
    invalidated_paths: params.experiment.invalidated_paths,
    robustness_assessment: params.experiment.robustness_assessment,
    affected_claims: params.experiment.affected_claims,
    sources: params.experiment.sources,
    critical_sources_detail: params.experiment.critical_sources_detail,
    limitations: [
      params.experiment.conclusion_comparison.epistemic_note,
      params.experiment.source_dependency_summary.heuristic_disclaimer,
    ],
    analyst_notes: params.notes || '',
  };
}

export function useStressExperiments(workspaceId: WorkspaceId, currentRevision: string) {
  const [entries, setEntries] = useState<StressExperimentHistoryEntry[]>(() => {
    try {
      const raw = window.localStorage.getItem(STRESS_HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage read errors
    }
    return [];
  });

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    durableListRecords(workspaceId, 'stress_experiment')
      .then((rows) => {
        if (!active) return;
        const remote = rows.map((r) => ({
          ...(r.payload as StressExperimentHistoryEntry),
          workspaceId,
        }));
        setEntries((prev) => {
          const otherWs = prev.filter((e) => e.workspaceId !== workspaceId);
          return [...remote, ...otherWs];
        });
      })
      .catch(() => {
        // Keep local draft when offline
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STRESS_HISTORY_KEY, JSON.stringify(entries.slice(0, 40)));
    } catch {
      // Ignore storage quota errors
    }
  }, [entries]);

  const workspaceEntries = useMemo(
    () =>
      entries
        .filter((e) => e.workspaceId === workspaceId)
        .sort((a, b) => new Date(b.lastModifiedAt).getTime() - new Date(a.lastModifiedAt).getTime()),
    [entries, workspaceId]
  );

  const saveExperiment = useCallback(
    (params: {
      experimentId?: string;
      title: string;
      originalQuestion: string;
      plan: StructuredQueryPlan;
      targetEntityId: string;
      targetName: string;
      scenarios: StressScenarioRecord[];
      notes?: string;
    }): StressExperimentHistoryEntry => {
      const now = new Date().toISOString();
      const targetId = params.experimentId || `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      let savedEntry: StressExperimentHistoryEntry | null = null;

      setEntries((prev) => {
        const existing = prev.find((e) => e.experimentId === targetId);
        const nextEntry: StressExperimentHistoryEntry = {
          experimentId: targetId,
          title: params.title.trim() || params.originalQuestion,
          originalQuestion: params.originalQuestion,
          plan: params.plan,
          targetEntityId: params.targetEntityId,
          targetName: params.targetName,
          workspaceId,
          graphRevision: currentRevision,
          createdAt: existing?.createdAt || now,
          lastModifiedAt: now,
          notes: params.notes !== undefined ? params.notes : existing?.notes || '',
          scenarios: params.scenarios,
        };
        savedEntry = nextEntry;
        void durableUpsertRecord(
          workspaceId,
          'stress_experiment',
          nextEntry.experimentId,
          nextEntry.title,
          nextEntry,
          currentRevision
        );
        const others = prev.filter((e) => e.experimentId !== targetId);
        return [nextEntry, ...others];
      });

      return (
        savedEntry || {
          experimentId: targetId,
          title: params.title,
          originalQuestion: params.originalQuestion,
          plan: params.plan,
          targetEntityId: params.targetEntityId,
          targetName: params.targetName,
          workspaceId,
          graphRevision: currentRevision,
          createdAt: now,
          lastModifiedAt: now,
          notes: params.notes || '',
          scenarios: params.scenarios,
        }
      );
    },
    [workspaceId, currentRevision]
  );

  const deleteExperiment = useCallback(
    (experimentId: string) => {
      setEntries((prev) => prev.filter((e) => e.experimentId !== experimentId));
      void durableDeleteRecord(workspaceId, 'stress_experiment', experimentId);
    },
    [workspaceId]
  );

  const isExperimentStale = useCallback(
    (entry: StressExperimentHistoryEntry) =>
      Boolean(currentRevision && entry.graphRevision && entry.graphRevision !== currentRevision),
    [currentRevision]
  );

  return {
    experiments: workspaceEntries,
    saveExperiment,
    deleteExperiment,
    isExperimentStale,
  };
}
