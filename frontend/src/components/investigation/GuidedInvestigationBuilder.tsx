import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CornerDownRight,
  FileCheck2,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  Document as NoesisDocument,
  Entity,
  EntityType,
  StructuredQueryPlan,
  TemporalFilterKind,
  TraversalStep,
} from '../../types';
import { buildTemporalExpression } from './InvestigationComposer';

interface GuidedInvestigationBuilderProps {
  entities: Entity[];
  documents: NoesisDocument[];
  initialPlan?: StructuredQueryPlan | null;
  loading: boolean;
  onExecute: (plan: StructuredQueryPlan, readableQuestion: string) => void;
  onClose: () => void;
}

const ALLOWED_PREDICATES = [
  'WORKED_ON',
  'FOUNDED',
  'DEVELOPED',
  'EMPLOYED_BY',
  'COLLABORATED_WITH',
  'AUTHORED',
  'PUBLISHED',
  'ACQUIRED',
  'FUNDED',
  'LOCATED_IN',
  'USES',
  'DISPUTES',
];

const ENTITY_TYPES: EntityType[] = [
  'PERSON',
  'ORGANIZATION',
  'TECHNOLOGY',
  'PROJECT',
  'LOCATION',
  'PUBLICATION',
  'CONCEPT',
];

export const GuidedInvestigationBuilder: React.FC<GuidedInvestigationBuilderProps> = ({
  entities,
  documents,
  initialPlan,
  loading,
  onExecute,
  onClose,
}) => {
  const [entitySearch, setEntitySearch] = useState('');
  const [startEntity, setStartEntity] = useState<string>(
    initialPlan?.start_entity || entities[0]?.id || ''
  );
  const [returnType, setReturnType] = useState<EntityType | ''>(
    initialPlan?.return_type || ''
  );
  const [steps, setSteps] = useState<TraversalStep[]>(
    initialPlan?.steps && initialPlan.steps.length > 0
      ? initialPlan.steps
      : [{ predicate: 'WORKED_ON', direction: 'incoming', target_type: 'PERSON' }]
  );
  const [sourceDocIds, setSourceDocIds] = useState<string[]>(
    initialPlan?.source_document_ids || []
  );
  const [excludedDocIds, setExcludedDocIds] = useState<string[]>(
    initialPlan?.excluded_document_ids || []
  );
  const [tempKind, setTempKind] = useState<TemporalFilterKind>(
    initialPlan?.temporal_constraint ? 'year' : 'none'
  );
  const [tempYearA, setTempYearA] = useState(
    initialPlan?.temporal_constraint?.match(/\d{4}/)?.[0] || '2022'
  );
  const [tempYearB, setTempYearB] = useState('2024');

  const filteredEntities = useMemo(() => {
    const q = entitySearch.trim().toLowerCase();
    if (!q) return entities;
    return entities.filter(
      (e) =>
        e.canonical_name.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q) ||
        e.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [entities, entitySearch]);

  const startEntityObj = entities.find((e) => e.id === startEntity);

  const presets: Array<{ label: string; plan: StructuredQueryPlan }> = useMemo(() => {
    const list: Array<{ label: string; plan: StructuredQueryPlan }> = [];
    if (entities.some((e) => e.id === 'ent_proj_prometheus')) {
      list.push({
        label: '3-Hop Prometheus → Technology',
        plan: {
          start_entity: 'ent_proj_prometheus',
          steps: [
            { predicate: 'WORKED_ON', direction: 'incoming', target_type: 'PERSON' },
            { predicate: 'FOUNDED', direction: 'outgoing', target_type: 'ORGANIZATION' },
            { predicate: 'DEVELOPED', direction: 'outgoing', target_type: 'TECHNOLOGY' },
          ],
          return_type: 'TECHNOLOGY',
          max_hops: 3,
        },
      });
    }
    if (entities.some((e) => e.id === 'ent_synapse_bio')) {
      list.push({
        label: 'Who founded Synapse Bio?',
        plan: {
          start_entity: 'ent_synapse_bio',
          steps: [{ predicate: 'FOUNDED', direction: 'incoming', target_type: 'PERSON' }],
          return_type: 'PERSON',
          max_hops: 1,
        },
      });
    }
    return list;
  }, [entities]);

  const temporalExpr = useMemo(() => {
    if (tempKind === 'none') return undefined;
    return buildTemporalExpression(tempKind, tempYearA, tempYearB) || undefined;
  }, [tempKind, tempYearA, tempYearB]);

  const readableSummary = useMemo(() => {
    const origin = startEntityObj?.canonical_name || startEntity || 'Selected entity';
    const chain = steps
      .map(
        (s) =>
          `${s.direction} ${s.predicate}${s.target_type ? ` → ${s.target_type}` : ''}`
      )
      .join(' then ');
    const extras: string[] = [];
    if (returnType) extras.push(`returning ${returnType}`);
    if (sourceDocIds.length > 0) extras.push(`only sources [${sourceDocIds.join(', ')}]`);
    if (excludedDocIds.length > 0) extras.push(`excluding [${excludedDocIds.join(', ')}]`);
    if (temporalExpr) extras.push(`time scope "${temporalExpr}"`);
    return `Starting from ${origin}, traverse ${chain}${extras.length ? ` (${extras.join(', ')})` : ''}.`;
  }, [startEntityObj, startEntity, steps, returnType, sourceDocIds, excludedDocIds, temporalExpr]);

  const handleApplyPreset = (plan: StructuredQueryPlan) => {
    setStartEntity(plan.start_entity);
    setSteps(plan.steps);
    setReturnType(plan.return_type || '');
    setSourceDocIds(plan.source_document_ids || []);
    setExcludedDocIds(plan.excluded_document_ids || []);
  };

  const handleReset = () => {
    setStartEntity(entities[0]?.id || '');
    setReturnType('');
    setSteps([{ predicate: 'WORKED_ON', direction: 'incoming', target_type: 'PERSON' }]);
    setSourceDocIds([]);
    setExcludedDocIds([]);
    setTempKind('none');
  };

  const handleExecute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!startEntity || steps.length === 0) return;
    const plan: StructuredQueryPlan = {
      start_entity: startEntity,
      steps,
      return_type: returnType || undefined,
      max_hops: steps.length,
      source_document_ids: sourceDocIds.length > 0 ? sourceDocIds : undefined,
      excluded_document_ids: excludedDocIds.length > 0 ? excludedDocIds : undefined,
      temporal_constraint: temporalExpr,
    };
    onExecute(plan, readableSummary);
  };

  return (
    <form
      onSubmit={handleExecute}
      data-testid="guided-investigation-builder"
      className="border-t border-[#343430] bg-[#1B1B19] p-4 space-y-3.5 max-h-[65vh] overflow-y-auto text-[12px]"
    >
      <div className="flex items-center justify-between border-b border-[#343430] pb-2">
        <div>
          <h3 className="text-[13.5px] font-medium text-[#F0EEE6]">
            Guided Multi-Hop Investigation Builder
          </h3>
          <p className="text-[11px] text-[#7E7C75]">
            Construct deterministic traversals with verified predicate, source, and temporal constraints.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded text-[#7E7C75] hover:text-[#F0EEE6] hover:bg-[#242422]"
          title="Back to natural language composer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Presets */}
      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] mr-1">Presets:</span>
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => handleApplyPreset(p.plan)}
              className="px-2 py-0.5 rounded bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] text-[11px] text-[#A6A59F] hover:text-[#D97757]"
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {/* Start Entity + Target Type */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="md:col-span-2 space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-[10.5px] font-mono uppercase text-[#7E7C75]">
              Starting Entity
            </label>
            <input
              type="text"
              value={entitySearch}
              onChange={(e) => setEntitySearch(e.target.value)}
              placeholder="Filter entities…"
              className="px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[11px] text-[#F0EEE6] placeholder-[#7E7C75] w-40 focus:outline-none"
            />
          </div>
          <select
            value={startEntity}
            onChange={(e) => setStartEntity(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
          >
            {filteredEntities.map((ent) => (
              <option key={ent.id} value={ent.id}>
                {ent.canonical_name} ({ent.type})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[10.5px] font-mono uppercase text-[#7E7C75] block">
            Target Return Type
          </label>
          <select
            value={returnType}
            onChange={(e) => setReturnType(e.target.value as EntityType | '')}
            className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
          >
            <option value="">Any Entity Type</option>
            {ENTITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Traversal Steps */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-mono uppercase text-[#7E7C75] flex items-center gap-1.5">
            <CornerDownRight className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Reasoning Hops ({steps.length}/5)</span>
          </span>
          <button
            type="button"
            onClick={() =>
              steps.length < 5 &&
              setSteps([...steps, { predicate: 'DEVELOPED', direction: 'outgoing' }])
            }
            disabled={steps.length >= 5}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[11px] text-[#D97757] disabled:opacity-40"
          >
            <Plus className="w-3 h-3" />
            <span>Add step</span>
          </button>
        </div>

        <div className="space-y-1.5">
          {steps.map((step, idx) => (
            <div
              key={idx}
              className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-[#141413] border border-[#343430]"
            >
              <span className="font-mono text-[10.5px] text-[#7E7C75] w-10">Step {idx + 1}</span>
              <select
                value={step.direction}
                onChange={(e) =>
                  setSteps(
                    steps.map((s, i) =>
                      i === idx ? { ...s, direction: e.target.value as TraversalStep['direction'] } : s
                    )
                  )
                }
                className="px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[#F0EEE6]"
              >
                <option value="outgoing">Outgoing (→)</option>
                <option value="incoming">Incoming (←)</option>
                <option value="both">Both (↔)</option>
              </select>

              <select
                value={step.predicate}
                onChange={(e) =>
                  setSteps(
                    steps.map((s, i) => (i === idx ? { ...s, predicate: e.target.value } : s))
                  )
                }
                className="flex-1 min-w-[140px] px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] font-mono text-[#D97757]"
              >
                {ALLOWED_PREDICATES.map((pred) => (
                  <option key={pred} value={pred}>
                    {pred}
                  </option>
                ))}
              </select>

              <select
                value={step.target_type || ''}
                onChange={(e) =>
                  setSteps(
                    steps.map((s, i) =>
                      i === idx
                        ? {
                            ...s,
                            target_type: (e.target.value || undefined) as EntityType | undefined,
                          }
                        : s
                    )
                  )
                }
                className="px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[#A6A59F]"
              >
                <option value="">Any type</option>
                {ENTITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              {steps.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSteps(steps.filter((_, i) => i !== idx))}
                  className="p-1 text-[#7E7C75] hover:text-[#D96B57]"
                  title="Remove step"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Temporal & Source Scope Constraints */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
        <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430] space-y-2">
          <div className="flex items-center gap-1.5 text-[10.5px] font-mono uppercase text-[#7E7C75]">
            <Calendar className="w-3.5 h-3.5 text-[#62A4B5]" />
            <span>Temporal Filter</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={tempKind}
              onChange={(e) => setTempKind(e.target.value as TemporalFilterKind)}
              className="px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] text-[#F0EEE6] text-[11px]"
            >
              <option value="none">Any time</option>
              <option value="year">Specific year</option>
              <option value="range">Year range</option>
              <option value="since">Since / after year</option>
              <option value="before">Before / until year</option>
            </select>
            {tempKind !== 'none' && (
              <input
                type="text"
                maxLength={4}
                value={tempYearA}
                onChange={(e) => setTempYearA(e.target.value.replace(/\D/g, ''))}
                placeholder="YYYY"
                className="w-20 px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] font-mono text-[#F0EEE6] text-[11px]"
              />
            )}
            {tempKind === 'range' && (
              <input
                type="text"
                maxLength={4}
                value={tempYearB}
                onChange={(e) => setTempYearB(e.target.value.replace(/\D/g, ''))}
                placeholder="YYYY"
                className="w-20 px-2 py-1 rounded bg-[#1B1B19] border border-[#343430] font-mono text-[#F0EEE6] text-[11px]"
              />
            )}
          </div>
        </div>

        <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430] space-y-1.5">
          <div className="flex items-center justify-between text-[10.5px] font-mono uppercase text-[#7E7C75]">
            <span className="flex items-center gap-1.5">
              <FileCheck2 className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Source Restrictions</span>
            </span>
            <span className="text-[10px]">
              {excludedDocIds.length > 0 ? `-${excludedDocIds.length} excluded` : 'All allowed'}
            </span>
          </div>
          <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
            {documents.map((d) => {
              const excl = excludedDocIds.includes(d.id);
              const incl = sourceDocIds.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    // Cycle: Normal -> Exclude -> Include only -> Normal
                    if (!excl && !incl) {
                      setExcludedDocIds([...excludedDocIds, d.id]);
                    } else if (excl) {
                      setExcludedDocIds(excludedDocIds.filter((x) => x !== d.id));
                      setSourceDocIds([...sourceDocIds, d.id]);
                    } else {
                      setSourceDocIds(sourceDocIds.filter((x) => x !== d.id));
                    }
                  }}
                  className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                    excl
                      ? 'bg-[#D96B57]/20 border-[#D96B57] text-[#D96B57] line-through'
                      : incl
                      ? 'bg-[#5E9E7C]/20 border-[#5E9E7C] text-[#74B091]'
                      : 'bg-[#1B1B19] border-[#343430] text-[#A6A59F]'
                  }`}
                  title="Click to cycle: Allow -> Exclude -> Restrict only"
                >
                  {d.id}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Readable Summary */}
      <div className="p-2.5 rounded-lg bg-[#242422] border border-[#343430] text-[12px] text-[#F0EEE6]">
        <span className="text-[10px] font-mono uppercase text-[#D97757] block mb-0.5">
          Query Preview
        </span>
        {readableSummary}
      </div>

      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]"
          >
            Back to Ask
          </button>
          <button
            type="submit"
            disabled={loading || !startEntity}
            data-testid="execute-guided-plan-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D97757] text-[#141413] font-medium hover:bg-[#E08A6C] disabled:opacity-40"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{loading ? 'Executing…' : 'Run Guided Plan'}</span>
          </button>
        </div>
      </div>
    </form>
  );
};
