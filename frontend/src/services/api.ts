import {
  AblationReport,
  AnalystRecordEnvelope,
  AtlasPathResponse,
  AutomatedValidationReport,
  BenchmarkOverview,
  BrowserMigrationResponse,
  CanvasImportValidationResponse,
  Claim,
  ConflictCounterfactualResponse,
  ConflictIntelligenceResponse,
  ContradictionPair,
  ConversationContextInput,
  DiscoveriesResponse,
  DiscoveryRecord,
  Document,
  DocumentStatusResponse,
  DocumentUploadResponse,
  DocumentVersionRecord,
  Entity,
  EntityComparisonResponse,
  EntityProfileResponse,
  EvaluationSummaryData,
  Evidence,
  EvidenceCoverageResponse,
  EvolutionResponse,
  ExperimentDetails,
  ExperimentSummaryItem,
  GroundedAnswer,
  GraphPayload,
  HealthData,
  HypothesisEvaluationResult,
  IngestionJob,
  IngestSubmitResponse,
  KnowledgeCommunityRecord,
  LLMStatus,
  MatrixResponse,
  PersistentThreadPayload,
  ReasoningResult,
  SnapshotMetadata,
  StorageStatusResponse,
  StructuredQueryPlan,
  TimelineResponse,
  StressExperimentResponse,
  StressPresetItem,
  WorkspaceActivityEvent,
  WorkspaceMetadata,
  WorkspaceType,
} from '../types';

const API_BASE = '/api/v1';

let activeApiWorkspaceId: string | null = null;

export function setActiveApiWorkspaceId(wsId: string | null): void {
  activeApiWorkspaceId = wsId && wsId.trim() ? wsId.trim() : null;
}

export function getActiveApiWorkspaceId(): string | null {
  return activeApiWorkspaceId;
}

async function apiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  workspaceOverride?: string | null
): Promise<Response> {
  const ws = workspaceOverride !== undefined ? workspaceOverride : activeApiWorkspaceId;
  const headers = new Headers(init.headers || {});
  if (ws && !headers.has('X-Noesis-Workspace')) {
    headers.set('X-Noesis-Workspace', ws);
  }
  return fetch(input, { ...init, headers });
}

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
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 12000);
        const res = await apiFetch(`${API_BASE}/health`, { signal: controller.signal });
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
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        return {
          online: false,
          data: null,
          error: err?.name === 'AbortError' ? 'Health check timed out' : 'Unable to reach backend API',
        };
      }
    }
    return { online: false, data: null, error: 'Unable to reach backend API' };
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
      const res = await apiFetch(`${API_BASE}/llm/status`);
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
    const res = await apiFetch(`${API_BASE}/graph`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Failed to fetch knowledge graph'));
    }
    return res.json();
  },

  async getDocuments(): Promise<Document[]> {
    try {
      const res = await apiFetch(`${API_BASE}/documents`);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return [];
  },

  async getDocument(id: string): Promise<Document> {
    const res = await apiFetch(`${API_BASE}/documents/${encodeURIComponent(id)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, `Document ${id} not found`));
    }
    return res.json();
  },

  async uploadDocument(file: File): Promise<DocumentUploadResponse> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiFetch(`${API_BASE}/documents/upload`, {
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
    const res = await apiFetch(url, { method: 'POST' });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Document ingestion failed'));
    }
    return res.json();
  },

  async getJobStatus(jobId: string): Promise<IngestionJob> {
    const res = await apiFetch(`${API_BASE}/jobs/${encodeURIComponent(jobId)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, `Fetch job ${jobId} failed`));
    }
    return res.json();
  },

  async getDocumentStatus(docId: string): Promise<DocumentStatusResponse> {
    const res = await apiFetch(`${API_BASE}/documents/${encodeURIComponent(docId)}/status`);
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
      const res = await apiFetch(url);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return [];
  },

  async getEntity(id: string): Promise<Entity> {
    const res = await apiFetch(`${API_BASE}/entities/${encodeURIComponent(id)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, `Entity ${id} not found`));
    }
    return res.json();
  },

  async getClaims(): Promise<Claim[]> {
    try {
      const res = await apiFetch(`${API_BASE}/claims`);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return [];
  },

  async getClaim(id: string): Promise<Claim> {
    const res = await apiFetch(`${API_BASE}/claims/${encodeURIComponent(id)}`);
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, `Claim ${id} not found`));
    }
    return res.json();
  },

  async getAllEvidence(): Promise<Evidence[]> {
    try {
      const res = await apiFetch(`${API_BASE}/evidence`);
      if (res.ok) return await res.json();
    } catch {
      // Backend offline
    }
    return [];
  },

  async getClaimEvidence(claimId: string): Promise<Evidence[]> {
    try {
      const res = await apiFetch(`${API_BASE}/claims/${encodeURIComponent(claimId)}/evidence`);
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
      res = await apiFetch(`${API_BASE}/query/structured`, {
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
      res = await apiFetch(`${API_BASE}/query/natural`, {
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
    const res = await apiFetch(`${API_BASE}/counterfactual`, {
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
      const res = await apiFetch(`${API_BASE}/contradictions`);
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
    const res = await apiFetch(`${API_BASE}/workspace/load-demo`, { method: 'POST' });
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
    const res = await apiFetch(`${API_BASE}/workspace/clear`, { method: 'POST' });
    if (!res.ok) {
      throw new Error(await parseErrorDetail(res, 'Failed to clear workspace repository'));
    }
    return res.json();
  },

  async getBenchmarkOverview(): Promise<BenchmarkOverview> {
    const res = await apiFetch(`${API_BASE}/evaluation/benchmark`);
    if (!res.ok) throw new Error(`Fetch benchmark overview failed: ${res.statusText}`);
    return res.json();
  },

  async getExperiments(): Promise<{ experiments: ExperimentSummaryItem[] }> {
    const res = await apiFetch(`${API_BASE}/evaluation/experiments`);
    if (!res.ok) throw new Error(`Fetch experiments failed: ${res.statusText}`);
    return res.json();
  },

  async getExperimentDetails(experimentId: string): Promise<ExperimentDetails> {
    const res = await apiFetch(`${API_BASE}/evaluation/experiments/${encodeURIComponent(experimentId)}`);
    if (!res.ok) throw new Error(`Fetch experiment ${experimentId} failed: ${res.statusText}`);
    return res.json();
  },

  async getEvaluationSummary(): Promise<EvaluationSummaryData> {
    const res = await apiFetch(`${API_BASE}/evaluation/summary`);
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
      res = await apiFetch(`${API_BASE}/discoveries${qs ? `?${qs}` : ''}`);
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
      res = await apiFetch(`${API_BASE}/discoveries/refresh${qs ? `?${qs}` : ''}`, {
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
    const res = await apiFetch(`${API_BASE}/discoveries/${encodeURIComponent(discoveryId)}`);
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
    const res = await apiFetch(`${API_BASE}/discoveries/${encodeURIComponent(discoveryId)}/evidence`);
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
    const res = await apiFetch(`${API_BASE}/discoveries/communities`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Communities unavailable'));
    }
    return res.json();
  },

  async getAtlasEntityProfile(entityId: string): Promise<EntityProfileResponse> {
    const res = await apiFetch(`${API_BASE}/atlas/entities/${encodeURIComponent(entityId)}/profile`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Entity profile unavailable'));
    }
    return res.json();
  },

  async findAtlasPaths(params: {
    start_id: string;
    end_id: string;
    max_hops?: number;
    require_eligible?: boolean;
    excluded_document_ids?: string[];
    temporal_constraint?: string;
  }): Promise<AtlasPathResponse> {
    const sp = new URLSearchParams();
    sp.set('start_id', params.start_id);
    sp.set('end_id', params.end_id);
    if (params.max_hops !== undefined) sp.set('max_hops', String(params.max_hops));
    if (params.require_eligible !== undefined) sp.set('require_eligible', String(params.require_eligible));
    if (params.excluded_document_ids && params.excluded_document_ids.length > 0) {
      sp.set('excluded_document_ids', params.excluded_document_ids.join(','));
    }
    if (params.temporal_constraint) sp.set('temporal_constraint', params.temporal_constraint);
    const res = await apiFetch(`${API_BASE}/atlas/paths?${sp.toString()}`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Path discovery failed'));
    }
    return res.json();
  },

  async compareAtlasEntities(entityAId: string, entityBId: string): Promise<EntityComparisonResponse> {
    const sp = new URLSearchParams({ entity_a_id: entityAId, entity_b_id: entityBId });
    const res = await apiFetch(`${API_BASE}/atlas/compare?${sp.toString()}`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Entity comparison failed'));
    }
    return res.json();
  },

  async getAtlasCoverage(): Promise<EvidenceCoverageResponse> {
    const res = await apiFetch(`${API_BASE}/atlas/coverage`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Coverage overlay unavailable'));
    }
    return res.json();
  },

  async getAtlasTimeline(params?: {
    year_from?: number;
    year_to?: number;
    include_undated?: boolean;
    predicate?: string;
    document_id?: string;
    entity_id?: string;
  }): Promise<TimelineResponse> {
    const sp = new URLSearchParams();
    if (params?.year_from !== undefined) sp.set('year_from', String(params.year_from));
    if (params?.year_to !== undefined) sp.set('year_to', String(params.year_to));
    if (params?.include_undated !== undefined) sp.set('include_undated', String(params.include_undated));
    if (params?.predicate) sp.set('predicate', params.predicate);
    if (params?.document_id) sp.set('document_id', params.document_id);
    if (params?.entity_id) sp.set('entity_id', params.entity_id);
    const qs = sp.toString();
    const res = await apiFetch(`${API_BASE}/atlas/timeline${qs ? `?${qs}` : ''}`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Timeline unavailable'));
    }
    return res.json();
  },

  async getAtlasMatrix(params?: {
    predicate?: string;
    source_id?: string;
    eligible_only?: boolean;
    max_entities?: number;
  }): Promise<MatrixResponse> {
    const sp = new URLSearchParams();
    if (params?.predicate) sp.set('predicate', params.predicate);
    if (params?.source_id) sp.set('source_id', params.source_id);
    if (params?.eligible_only !== undefined) sp.set('eligible_only', String(params.eligible_only));
    if (params?.max_entities !== undefined) sp.set('max_entities', String(params.max_entities));
    const qs = sp.toString();
    const res = await apiFetch(`${API_BASE}/atlas/matrix${qs ? `?${qs}` : ''}`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Relationship matrix unavailable'));
    }
    return res.json();
  },

  async getAtlasEvolution(): Promise<EvolutionResponse> {
    const res = await apiFetch(`${API_BASE}/atlas/evolution`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Evolution history unavailable'));
    }
    return res.json();
  },

  async getAutomatedProductValidation(): Promise<AutomatedValidationReport> {
    const res = await apiFetch(`${API_BASE}/validation/automated`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Automated validation report unavailable'));
    }
    return res.json();
  },

  async evaluateStressLabExperiment(payload: {
    query_plan: StructuredQueryPlan;
    investigation_id?: string | null;
    target_entity_id?: string | null;
    excluded_document_ids?: string[];
    excluded_evidence_ids?: string[];
    excluded_source_groups?: string[];
    included_only_document_ids?: string[] | null;
    exclude_opposing_evidence?: boolean;
    temporal_override?: string | null;
    include_ablation_matrix?: boolean;
  }): Promise<StressExperimentResponse> {
    const res = await apiFetch(`${API_BASE}/stress-lab/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Stress Lab counterfactual evaluation failed'));
    }
    return res.json();
  },

  async getStressLabPresets(): Promise<{
    presets: StressPresetItem[];
    is_synthetic_corpus: boolean;
    graph_revision: string;
  }> {
    const res = await apiFetch(`${API_BASE}/stress-lab/presets`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Stress Lab presets unavailable'));
    }
    return res.json();
  },

  async getConflictIntelligence(): Promise<ConflictIntelligenceResponse> {
    const res = await apiFetch(`${API_BASE}/conflicts/intelligence`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Conflict intelligence unavailable'));
    }
    return res.json();
  },

  async runConflictCounterfactual(payload: {
    claim_1_id: string;
    claim_2_id: string;
    excluded_document_ids?: string[];
    excluded_evidence_ids?: string[];
    excluded_source_groups?: string[];
    temporal_constraint?: string | null;
  }): Promise<ConflictCounterfactualResponse> {
    const res = await apiFetch(`${API_BASE}/conflicts/counterfactual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Conflict counterfactual evaluation failed'));
    }
    return res.json();
  },

  async evaluateHypothesis(payload: {
    hypothesis_id: string;
    title: string;
    description?: string;
    proposed_subject?: string | null;
    proposed_predicate?: string | null;
    proposed_object?: string | null;
    structured_query_plan?: StructuredQueryPlan | null;
    temporal_constraint?: string | null;
    excluded_document_ids?: string[];
  }): Promise<HypothesisEvaluationResult> {
    const res = await apiFetch(`${API_BASE}/hypotheses/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Hypothesis evidence evaluation failed'));
    }
    return res.json();
  },

  async validateCanvasImport(rawJsonText: string): Promise<CanvasImportValidationResponse> {
    const res = await apiFetch(`${API_BASE}/canvas/validate-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: rawJsonText,
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Canvas import validation failed'));
    }
    return res.json();
  },

  // -------------------------------------------------------------------------
  // P-07: Durable Workspaces, Analyst Persistence, Snapshots & Portability
  // -------------------------------------------------------------------------

  async listWorkspaces(includeArchived: boolean = true): Promise<{
    active_workspace_id: string;
    workspaces: WorkspaceMetadata[];
  }> {
    const res = await apiFetch(`${API_BASE}/workspaces?include_archived=${includeArchived}`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to list workspaces'));
    }
    return res.json();
  },

  async createWorkspace(payload: {
    name: string;
    description?: string;
    workspace_type?: WorkspaceType;
    activate?: boolean;
  }): Promise<WorkspaceMetadata> {
    const { activate = true, ...body } = payload;
    const res = await apiFetch(`${API_BASE}/workspaces?activate=${activate}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to create workspace'));
    }
    return res.json();
  },

  async activateWorkspace(workspaceId: string): Promise<WorkspaceMetadata> {
    const res = await apiFetch(`${API_BASE}/workspaces/active`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace_id: workspaceId }),
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to activate workspace'));
    }
    return res.json();
  },

  async updateWorkspace(
    workspaceId: string,
    payload: { name?: string; description?: string; workspace_type?: WorkspaceType }
  ): Promise<WorkspaceMetadata> {
    const res = await apiFetch(`${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to update workspace'));
    }
    return res.json();
  },

  async duplicateWorkspace(
    workspaceId: string,
    payload: { name: string; description?: string; include_analyst_state?: boolean }
  ): Promise<WorkspaceMetadata> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/duplicate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to duplicate workspace'));
    }
    return res.json();
  },

  async archiveWorkspace(workspaceId: string): Promise<WorkspaceMetadata> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/archive`,
      { method: 'POST' }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to archive workspace'));
    }
    return res.json();
  },

  async restoreWorkspace(workspaceId: string): Promise<WorkspaceMetadata> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/restore`,
      { method: 'POST' }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to restore workspace'));
    }
    return res.json();
  },

  async deleteWorkspace(workspaceId: string): Promise<{ deleted: boolean; workspace_id: string }> {
    const res = await apiFetch(`${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to delete workspace'));
    }
    return res.json();
  },

  async loadDemoExplicit(): Promise<WorkspaceMetadata> {
    const res = await apiFetch(`${API_BASE}/workspaces/demo/load`, { method: 'POST' });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to load demo workspace'));
    }
    return res.json();
  },

  async resetDemoExplicit(): Promise<WorkspaceMetadata> {
    const res = await apiFetch(`${API_BASE}/workspaces/demo/reset`, { method: 'POST' });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to reset demo workspace'));
    }
    return res.json();
  },

  async duplicateDemoExplicit(name: string = 'Demo Sandbox Copy'): Promise<WorkspaceMetadata> {
    const res = await apiFetch(`${API_BASE}/workspaces/demo/duplicate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to duplicate demo workspace'));
    }
    return res.json();
  },

  async listThreads(workspaceId: string): Promise<PersistentThreadPayload[]> {
    const res = await apiFetch(`${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/threads`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to load threads'));
    }
    return res.json();
  },

  async upsertThread(
    workspaceId: string,
    payload: PersistentThreadPayload
  ): Promise<PersistentThreadPayload> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(
        payload.thread_id
      )}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to save thread'));
    }
    return res.json();
  },

  async deleteThread(workspaceId: string, threadId: string): Promise<void> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(
        threadId
      )}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to delete thread'));
    }
  },

  async listRecords(workspaceId: string, recordType?: string): Promise<AnalystRecordEnvelope[]> {
    const qs = recordType ? `?record_type=${encodeURIComponent(recordType)}` : '';
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/records${qs}`
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to load workspace records'));
    }
    return res.json();
  },

  async upsertRecord(
    workspaceId: string,
    recordType: string,
    payload: {
      record_id: string;
      title?: string;
      payload: Record<string, any>;
      graph_revision?: string;
      expected_version?: number | null;
    }
  ): Promise<AnalystRecordEnvelope> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/records/${encodeURIComponent(
        recordType
      )}/${encodeURIComponent(payload.record_id)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          record_id: payload.record_id,
          record_type: recordType,
          title: payload.title || '',
          payload: payload.payload,
          graph_revision: payload.graph_revision || '',
          expected_version: payload.expected_version ?? null,
        }),
      }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to save workspace record'));
    }
    return res.json();
  },

  async bulkUpsertRecords(
    workspaceId: string,
    recordType: string,
    items: Array<{
      record_id: string;
      title?: string;
      payload: Record<string, any>;
      graph_revision?: string;
    }>
  ): Promise<AnalystRecordEnvelope[]> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/records/${encodeURIComponent(
        recordType
      )}/bulk`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          items.map((item) => ({
            record_id: item.record_id,
            record_type: recordType,
            title: item.title || '',
            payload: item.payload,
            graph_revision: item.graph_revision || '',
          }))
        ),
      }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to bulk save records'));
    }
    return res.json();
  },

  async deleteRecord(workspaceId: string, recordType: string, recordId: string): Promise<void> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/records/${encodeURIComponent(
        recordType
      )}/${encodeURIComponent(recordId)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to delete record'));
    }
  },

  async migrateBrowserData(
    workspaceId: string,
    payload: Record<string, any>
  ): Promise<BrowserMigrationResponse> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/migrate-browser`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Browser migration failed'));
    }
    return res.json();
  },

  async listDocumentVersions(workspaceId: string): Promise<{
    workspace_id: string;
    versions: DocumentVersionRecord[];
  }> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/documents/versions`
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to fetch document versions'));
    }
    return res.json();
  },

  async listSnapshots(workspaceId: string): Promise<SnapshotMetadata[]> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/snapshots`
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to fetch snapshots'));
    }
    return res.json();
  },

  async createSnapshot(workspaceId: string, description: string = ''): Promise<SnapshotMetadata> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/snapshots`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description }),
      }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to create snapshot'));
    }
    return res.json();
  },

  async restoreSnapshot(
    workspaceId: string,
    snapshotId: string,
    opts?: { target_workspace_name?: string; overwrite_existing_workspace?: boolean }
  ): Promise<WorkspaceMetadata> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/snapshots/${encodeURIComponent(
        snapshotId
      )}/restore`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts || {}),
      }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to restore snapshot'));
    }
    return res.json();
  },

  async deleteSnapshot(workspaceId: string, snapshotId: string): Promise<void> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/snapshots/${encodeURIComponent(
        snapshotId
      )}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to delete snapshot'));
    }
  },

  getWorkspaceExportUrl(workspaceId: string, collectionId?: string): string {
    const qs = collectionId ? `?collection_id=${encodeURIComponent(collectionId)}` : '';
    return `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/export${qs}`;
  },

  async importWorkspacePackage(file: File, name?: string): Promise<WorkspaceMetadata> {
    const form = new FormData();
    form.append('file', file);
    if (name && name.trim()) form.append('name', name.trim());
    const res = await apiFetch(`${API_BASE}/workspaces/import`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to import .noesis package'));
    }
    return res.json();
  },

  async getWorkspaceActivity(workspaceId: string, limit: number = 60): Promise<{
    workspace_id: string;
    events: WorkspaceActivityEvent[];
  }> {
    const res = await apiFetch(
      `${API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/activity?limit=${limit}`
    );
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to load workspace activity'));
    }
    return res.json();
  },

  async getStorageStatus(): Promise<StorageStatusResponse> {
    const res = await apiFetch(`${API_BASE}/storage/status`);
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to fetch storage status'));
    }
    return res.json();
  },

  async createStorageBackup(download: boolean = false): Promise<any> {
    const res = await apiFetch(`${API_BASE}/storage/backup?download=${download}`, { method: 'POST' });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to create database backup'));
    }
    if (download) return res.blob();
    return res.json();
  },

  async restoreStorageBackup(
    file: File,
    restoreMode: 'isolated' | 'replace_all' = 'isolated'
  ): Promise<{
    restore_mode: string;
    restored_workspaces: string[];
    active_workspace_id: string;
    schema_version: number;
  }> {
    const form = new FormData();
    form.append('file', file);
    const res = await apiFetch(`${API_BASE}/storage/restore?restore_mode=${restoreMode}`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, await parseErrorDetail(res, 'Failed to restore backup archive'));
    }
    return res.json();
  },
};
