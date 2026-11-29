import { useCallback, useState } from 'react';
import {
  AblationReport,
  HealthData,
  ReasoningResult,
  StructuredQueryPlan,
} from '../../types';

export type DemoExecutionMode = 'illustrated' | 'live';

export interface LiveDemoTelemetry {
  mode: DemoExecutionMode;
  status: 'idle' | 'checking' | 'running' | 'ready' | 'offline';
  statusMessage: string;
  storageMode?: string;
  queryTargetLabel?: string;
  executionTimeMs?: number;
  confidence?: number;
  hopCount?: number;
  quotes: string[];
  ablationReport?: AblationReport | null;
  reasoningResult?: ReasoningResult | null;
  lastRunAt?: string;
}

const PROMETHEUS_PLAN: StructuredQueryPlan = {
  start_entity: 'ent_proj_prometheus',
  steps: [
    { predicate: 'WORKED_ON', direction: 'incoming', target_type: 'PERSON' },
    { predicate: 'FOUNDED', direction: 'outgoing', target_type: 'ORGANIZATION' },
    { predicate: 'DEVELOPED', direction: 'outgoing', target_type: 'TECHNOLOGY' },
  ],
  max_hops: 3,
};

const HORIZON_PLAN: StructuredQueryPlan = {
  start_entity: 'ent_project_horizon',
  steps: [
    { predicate: 'WORKED_ON', direction: 'incoming', target_type: 'PERSON' },
    { predicate: 'FOUNDED', direction: 'outgoing', target_type: 'ORGANIZATION' },
    { predicate: 'DEVELOPED', direction: 'outgoing', target_type: 'TECHNOLOGY' },
  ],
  max_hops: 3,
};

export function useNoesisLiveDemo() {
  const [telemetry, setTelemetry] = useState<LiveDemoTelemetry>({
    mode: 'illustrated',
    status: 'idle',
    statusMessage: 'Illustrated demonstration (synthetic storyboard)',
    quotes: [],
  });

  const switchToIllustrated = useCallback(() => {
    setTelemetry({
      mode: 'illustrated',
      status: 'idle',
      statusMessage: 'Illustrated demonstration (synthetic storyboard)',
      quotes: [],
    });
  }, []);

  const runLiveWalkthrough = useCallback(async () => {
    setTelemetry((prev) => ({
      ...prev,
      status: 'checking',
      statusMessage: 'Checking NOESIS backend availability...',
    }));

    try {
      const healthRes = await fetch('/api/v1/health');
      if (!healthRes.ok) {
        throw new Error(`Backend responded with HTTP ${healthRes.status}`);
      }
      const health: HealthData = await healthRes.json();

      setTelemetry((prev) => ({
        ...prev,
        status: 'running',
        statusMessage: 'Executing live multi-hop query & counterfactual ablation...',
      }));

      // Check which synthetic graph entities are loaded in backend
      const entRes = await fetch('/api/v1/entities');
      const entities: Array<{ id: string; canonical_name: string }> = entRes.ok
        ? await entRes.json()
        : [];
      const hasHorizon = entities.some((e) => e.id === 'ent_project_horizon');
      const plan = hasHorizon ? HORIZON_PLAN : PROMETHEUS_PLAN;
      const targetEntityId = hasHorizon ? 'ent_atlas_reasoning_engine' : 'ent_tech_synaptic_core';
      const targetLabel = hasHorizon
        ? 'Project Horizon → Atlas Reasoning Engine'
        : 'Project Prometheus → Synaptic Core Engine';

      const queryRes = await fetch('/api/v1/query/structured', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plan),
      });
      if (!queryRes.ok) {
        throw new Error(`Structured query failed (${queryRes.status})`);
      }
      const reasoningResult: ReasoningResult = await queryRes.json();

      const ablationRes = await fetch('/api/v1/counterfactual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query_plan: plan,
          target_entity_id: targetEntityId,
        }),
      });
      const ablationReport: AblationReport | null = ablationRes.ok
        ? await ablationRes.json()
        : null;

      const quotes = (reasoningResult.evidence_records || []).map((ev) => ev.quote).slice(0, 4);

      setTelemetry({
        mode: 'live',
        status: 'ready',
        statusMessage: `Live execution verified (${health.storage_mode}, ${health.total_entities} entities)`,
        storageMode: health.storage_mode,
        queryTargetLabel: targetLabel,
        executionTimeMs: reasoningResult.execution_time_ms,
        confidence: reasoningResult.confidence,
        hopCount: reasoningResult.hop_count,
        quotes,
        ablationReport,
        reasoningResult,
        lastRunAt: new Date().toLocaleTimeString(),
      });
    } catch {
      setTelemetry({
        mode: 'illustrated',
        status: 'offline',
        statusMessage: 'Backend offline — running illustrated demonstration',
        quotes: [],
      });
    }
  }, []);

  const runLiveAblationExclude = useCallback(
    async (excludedDocIds: string[]): Promise<ReasoningResult | null> => {
      if (telemetry.mode !== 'live') return null;
      try {
        const basePlan =
          telemetry.queryTargetLabel?.includes('Horizon') ? HORIZON_PLAN : PROMETHEUS_PLAN;
        const res = await fetch('/api/v1/query/structured', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...basePlan,
            excluded_document_ids: excludedDocIds,
          }),
        });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      }
    },
    [telemetry.mode, telemetry.queryTargetLabel]
  );

  return {
    telemetry,
    runLiveWalkthrough,
    switchToIllustrated,
    runLiveAblationExclude,
  };
}
