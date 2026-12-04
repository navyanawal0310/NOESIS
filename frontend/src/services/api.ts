import {
  AblationReport,
  BenchmarkOverview,
  Claim,
  ContradictionPair,
  ConversationContextInput,
  DiscoveriesResponse,
  DiscoveryRecord,
  Document,
  DocumentStatusResponse,
  DocumentUploadResponse,
  Entity,
  EvaluationSummaryData,
  Evidence,
  ExperimentDetails,
  ExperimentSummaryItem,
  GroundedAnswer,
  GraphPayload,
  HealthData,
  IngestionJob,
  IngestSubmitResponse,
  KnowledgeCommunityRecord,
  LLMStatus,
  ReasoningResult,
  StructuredQueryPlan,
} from '../types';

const API_BASE = '/api/v1';

export class ApiOfflineError extends Error {
  constructor(message: string = 'NOESIS backend service is unreachable.') {
    super(message);
    this.name = 'ApiOfflineError';
  }
}

export class ApiHttpError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiHttpError';
    this.status = status;
    this.detail = detail;
  }
}

async function parseErrorDetail(res: Response, fallbackMsg: string): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === 'string') return data.detail;
    if (typeof data?.message === 'string') return data.message;
  } catch {
    // Ignore JSON parse failures
  }
  return res.statusText ? `${fallbackMsg}: ${res.statusText}` : fallbackMsg;
}

export const api = {
  async getHealthStrict(): Promise<{ online: boolean; data: HealthData | null; error?: string }> {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${API_BASE}/health`, { signal: controller.signal });
      window.clearTimeout(timeout);
      if (res.ok) {
        const data: HealthData = await res.json();
        return { online: true, data };
      }
      return {
        online: false,
        data: null,
        error: `Backend responded with HTTP ${res.status}`,
      };
    } catch (err: any) {
      return {
        online: false,
        data: null,
        error: err?.name === 'AbortError' ? 'Health check timed out' : 'Unable to reach backend API',
      };
    }
  },

  async getHealth(): Promise<HealthData> {
    const strict = await this.getHealthStrict();
    if (strict.online && strict.data) {
      return strict.data;
    }
    return {
      status: 'offline',
      app_name: 'NOESIS',
      version: '1.0.0',
      storage_mode: 'unavailable',
      is_database_healthy: false,
      total_entities: 0,
      total_claims: 0,
      total_documents: 0,
      total_evidence: 0,
      total_contradictions: 0,
      is_seeded_demo: false,
    };
  },

  async getLLMStatus(): Promise<LLMStatus> {
    try {
      const res = await fetch(`${API_BASE}/llm/status`);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline or unreachable
    }
    return {
      available: false,
      provider_name: 'ollama',
      base_url: 'http://127.0.0.1:11434',
      configured_model: 'qwen3:4b',
      installed_models: [],
      model_available: false,
      details: 'Unable to probe local AI status while backend or Ollama is unreachable.',
    };
  },

  async getGraph(): Promise<GraphPayload> {
    const res = await fetch(`${API_BASE}/graph`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Failed to fetch knowledge graph'));
    }
    return res.json();
  },

  async getDocuments(): Promise<Document[]> {
    try {
      const res = await fetch(`${API_BASE}/documents`);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return [];
  },

  async getDocument(id: string): Promise<Document> {
    const res = await fetch(`${API_BASE}/documents/${encodeURIComponent(id)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, `Document ${id} not found`));
    }
    return res.json();
  },

  async uploadDocument(file: File): Promise<DocumentUploadResponse> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${API_BASE}/documents/upload`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Document upload failed'));
    }
    return res.json();
  },

  async ingestDocument(docId: string, sync: boolean = false): Promise<IngestSubmitResponse> {
    const url = sync
      ? `${API_BASE}/documents/${encodeURIComponent(docId)}/ingest?sync=true`
      : `${API_BASE}/documents/${encodeURIComponent(docId)}/ingest`;
    const res = await fetch(url, { method: 'POST' });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Document ingestion failed'));
    }
    return res.json();
  },

  async getJobStatus(jobId: string): Promise<IngestionJob> {
    const res = await fetch(`${API_BASE}/jobs/${encodeURIComponent(jobId)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, `Fetch job ${jobId} failed`));
    }
    return res.json();
  },

  async getDocumentStatus(docId: string): Promise<DocumentStatusResponse> {
    const res = await fetch(`${API_BASE}/documents/${encodeURIComponent(docId)}/status`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, `Fetch document status ${docId} failed`));
    }
    return res.json();
  },

  async getEntities(type?: string): Promise<Entity[]> {
    try {
      const url = type
        ? `${API_BASE}/entities?type=${encodeURIComponent(type)}`
        : `${API_BASE}/entities`;
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return [];
  },

  async getEntity(id: string): Promise<Entity> {
    const res = await fetch(`${API_BASE}/entities/${encodeURIComponent(id)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, `Entity ${id} not found`));
    }
    return res.json();
  },

  async getClaims(): Promise<Claim[]> {
    try {
      const res = await fetch(`${API_BASE}/claims`);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return [];
  },

  async getClaim(id: string): Promise<Claim> {
    const res = await fetch(`${API_BASE}/claims/${encodeURIComponent(id)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, `Claim ${id} not found`));
    }
    return res.json();
  },

  async getAllEvidence(): Promise<Evidence[]> {
    try {
      const res = await fetch(`${API_BASE}/evidence`);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return [];
  },

  async getClaimEvidence(claimId: string): Promise<Evidence[]> {
    try {
      const res = await fetch(`${API_BASE}/claims/${encodeURIComponent(claimId)}/evidence`);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return [];
  },

  async executeQuery(
    plan: StructuredQueryPlan,
    options?: { signal?: AbortSignal }
  ): Promise<ReasoningResult> {
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/query/structured`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plan),
        signal: options?.signal,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      throw new ApiOfflineError(
        'Cannot execute structured reasoning query because the NOESIS backend API is unreachable.'
      );
    }
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Structured query execution failed'));
    }
    return res.json();
  },

  async executeNaturalQuery(
    question: string,
    maxHops: number = 3,
    useLlmSynthesis: boolean = false,
    options?: {
      context?: ConversationContextInput | null;
      signal?: AbortSignal;
      allowDeterministicWhenOffline?: boolean;
    }
  ): Promise<GroundedAnswer> {
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/query/natural`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          max_hops: maxHops,
          use_llm_synthesis: useLlmSynthesis,
          context: options?.context ?? undefined,
          allow_deterministic_when_offline: options?.allowDeterministicWhenOffline ?? true,
        }),
        signal: options?.signal,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      throw new ApiOfflineError(
        'Cannot execute natural-language investigation because the NOESIS backend API is unreachable.'
      );
    }

    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Natural language investigation failed'));
    }
    return res.json();
  },

  async runCounterfactual(plan: StructuredQueryPlan, targetEntityId: string): Promise<AblationReport> {
    const res = await fetch(`${API_BASE}/counterfactual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query_plan: plan, target_entity_id: targetEntityId }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Counterfactual ablation failed'));
    }
    return res.json();
  },

  async getContradictions(): Promise<{ total_contradictions: number; contradictions: ContradictionPair[] }> {
    try {
      const res = await fetch(`${API_BASE}/contradictions`);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return { total_contradictions: 0, contradictions: [] };
  },

  async loadDemoWorkspace(): Promise<{
    status: string;
    workspace_mode: string;
    is_seeded_demo: boolean;
    graph_revision: string;
    stats: Record<string, number>;
  }> {
    const res = await fetch(`${API_BASE}/workspace/load-demo`, { method: 'POST' });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Failed to load synthetic demonstration corpus'));
    }
    return res.json();
  },

  async clearWorkspace(): Promise<{
    status: string;
    workspace_mode: string;
    is_seeded_demo: boolean;
    graph_revision: string;
    stats: Record<string, number>;
  }> {
    const res = await fetch(`${API_BASE}/workspace/clear`, { method: 'POST' });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Failed to clear workspace repository'));
    }
    return res.json();
  },

  async getBenchmarkOverview(): Promise<BenchmarkOverview> {
    const res = await fetch(`${API_BASE}/evaluation/benchmark`);
    if (!res.ok) throw new Error(`Fetch benchmark overview failed: ${res.statusText}`);
    return res.json();
  },

  async getExperiments(): Promise<{ experiments: ExperimentSummaryItem[] }> {
    const res = await fetch(`${API_BASE}/evaluation/experiments`);
    if (!res.ok) throw new Error(`Fetch experiments failed: ${res.statusText}`);
    return res.json();
  },

  async getExperimentDetails(experimentId: string): Promise<ExperimentDetails> {
    const res = await fetch(`${API_BASE}/evaluation/experiments/${encodeURIComponent(experimentId)}`);
    if (!res.ok) throw new Error(`Fetch experiment ${experimentId} failed: ${res.statusText}`);
    return res.json();
  },

  async getEvaluationSummary(): Promise<EvaluationSummaryData> {
    const res = await fetch(`${API_BASE}/evaluation/summary`);
    if (!res.ok) throw new Error(`Fetch evaluation summary failed: ${res.statusText}`);
    return res.json();
  },

  async getDiscoveries(params?: {
    category?: string;
    entity_id?: string;
    sort_by?: 'relevance' | 'type' | 'recency';
    limit?: number;
    offset?: number;
  }): Promise<DiscoveriesResponse> {
    const sp = new URLSearchParams();
    if (params?.category && params.category !== 'all') sp.set('category', params.category);
    if (params?.entity_id) sp.set('entity_id', params.entity_id);
    if (params?.sort_by) sp.set('sort_by', params.sort_by);
    if (params?.limit !== undefined) sp.set('limit', String(params.limit));
    if (params?.offset !== undefined) sp.set('offset', String(params.offset));
    const qs = sp.toString();
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/discoveries${qs ? `?${qs}` : ''}`);
    } catch {
      throw new ApiOfflineError('Unable to reach NOESIS backend API to compute discoveries.');
    }
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to fetch discoveries'));
    }
    return res.json();
  },

  async refreshDiscoveries(params?: {
    entity_id?: string;
    sort_by?: 'relevance' | 'type' | 'recency';
  }): Promise<DiscoveriesResponse> {
    const sp = new URLSearchParams();
    if (params?.entity_id) sp.set('entity_id', params.entity_id);
    if (params?.sort_by) sp.set('sort_by', params.sort_by);
    const qs = sp.toString();
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/discoveries/refresh${qs ? `?${qs}` : ''}`, {
        method: 'POST',
      });
    } catch {
      throw new ApiOfflineError('Unable to refresh discoveries because the backend is offline.');
    }
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to refresh discoveries'));
    }
    return res.json();
  },

  async getDiscoveryDetail(discoveryId: string): Promise<{
    discovery: DiscoveryRecord;
    claims: Claim[];
    evidence: Evidence[];
    graph_revision: string;
  }> {
    const res = await fetch(`${API_BASE}/discoveries/${encodeURIComponent(discoveryId)}`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Discovery detail unavailable'));
    }
    return res.json();
  },

  async getDiscoveryEvidence(discoveryId: string): Promise<{
    discovery_id: string;
    supporting_evidence: Evidence[];
    opposing_evidence: Evidence[];
    documents: Array<{ id: string; title: string; source_type: string; publication_date?: string }>;
    graph_revision: string;
  }> {
    const res = await fetch(`${API_BASE}/discoveries/${encodeURIComponent(discoveryId)}/evidence`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Discovery evidence unavailable'));
    }
    return res.json();
  },

  async getDiscoveryCommunities(): Promise<{
    communities: KnowledgeCommunityRecord[];
    total_communities: number;
    graph_revision: string;
    is_demo_data: boolean;
  }> {
    const res = await fetch(`${API_BASE}/discoveries/communities`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Communities unavailable'));
    }
    return res.json();
  },
};
