export type EntityType =
  | 'PERSON'
  | 'ORGANIZATION'
  | 'TECHNOLOGY'
  | 'PROJECT'
  | 'PUBLICATION'
  | 'LOCATION'
  | 'CONCEPT';

export type Polarity = 'affirmed' | 'negated';

export interface Entity {
  id: string;
  canonical_name: string;
  type: EntityType;
  aliases: string[];
  description?: string;
  metadata?: Record<string, any>;
}

export interface Evidence {
  id: string;
  claim_id: string;
  document_id: string;
  quote: string;
  page?: number;
  chunk_id?: string;
  char_offset_start: number;
  char_offset_end: number;
  confidence: number;
  classification?: string | null;
  modality?: string | null;
  attribution?: string | null;
}

export interface Claim {
  id: string;
  subject_id: string;
  predicate: string;
  object_id: string;
  polarity: Polarity;
  temporal_scope?: string | null;
  confidence: number;
  evidence_ids: string[];
  contradiction_ids: string[];
  modality?: string | null;
  attribution?: string | null;
}

export interface Document {
  id: string;
  title: string;
  source_type: string;
  publication_date?: string;
  source_uri?: string;
  content_hash: string;
  ingestion_timestamp: string;
  raw_text: string;
  metadata?: Record<string, any>;
}

export interface TraversalStep {
  predicate: string;
  direction: 'outgoing' | 'incoming' | 'both';
  target_type?: EntityType;
}

export interface StructuredQueryPlan {
  start_entity: string;
  steps: TraversalStep[];
  return_type?: EntityType;
  target_entity_id?: string | null;
  predicate_filter?: string;
  max_hops: number;
  source_document_ids?: string[];
  excluded_document_ids?: string[];
  temporal_constraint?: string;
  unsupported_constraints?: string[];
  intent?: string;
}

export interface PathSegment {
  from_entity: Entity;
  claim: Claim;
  to_entity: Entity;
  direction: string;
  evidence: Evidence[];
  segment_confidence: number;
  is_disputed: boolean;
  contradictions: Claim[];
}

export interface ReasoningPath {
  segments: PathSegment[];
  terminal_entity: Entity;
  hop_count: number;
  path_confidence: number;
  supporting_document_ids: string[];
}

export interface ReasoningResult {
  query_id: string;
  status: 'success' | 'insufficient_evidence' | 'contradiction_detected';
  start_entity?: Entity;
  matching_entities: Entity[];
  paths: ReasoningPath[];
  hop_count: number;
  conflicting_claims: Claim[];
  evidence_records: Evidence[];
  execution_time_ms: number;
  confidence: number;
  robustness_score?: number;
  critical_documents: string[];
  paths_truncated_count?: number;
  explanation: string;
}

export interface HealthData {
  status: string;
  app_name: string;
  version: string;
  storage_mode: string;
  is_database_healthy: boolean;
  total_entities: number;
  total_claims: number;
  total_documents: number;
  total_evidence?: number;
  total_contradictions?: number;
  graph_revision?: string;
  is_seeded_demo?: boolean;
}

export interface GraphPayload {
  storage_mode: string;
  elements: {
    nodes: Array<{
      data: {
        id: string;
        label: string;
        type: 'Entity' | 'Claim' | 'Evidence' | 'Document';
        entity_type?: EntityType;
        predicate?: string;
        polarity?: string;
        [key: string]: any;
      };
    }>;
    edges: Array<{
      data: {
        id: string;
        source: string;
        target: string;
        label: string;
        rel_type: string;
      };
    }>;
  };
  stats?: {
    entities: number;
    claims: number;
    evidence: number;
    documents: number;
    contradictions: number;
  };
}

export interface AblationReport {
  target_entity_id: string;
  baseline_supported: boolean;
  total_supporting_documents: number;
  robustness_score: number;
  critical_sources: string[];
  redundant_sources: string[];
  ablation_results: Array<{
    excluded_document_id: string;
    conclusion_survived: boolean;
    active_paths_count: number;
  }>;
  summary: string;
}

export interface LLMStatus {
  available: boolean;
  provider_name: string;
  base_url: string;
  configured_model: string;
  installed_models: string[];
  model_available: boolean;
  details?: string;
}

export interface KnowledgeGap {
  query_id: string;
  completed_hops: number;
  terminal_entity?: Entity;
  missing_predicate?: string;
  expected_target_type?: EntityType;
  diagnostic_message: string;
}

export interface ReasoningPathSegmentDetail {
  from_entity_id: string;
  from_entity_name: string;
  from_entity_type: EntityType | string;
  claim_id: string;
  predicate: string;
  polarity: Polarity | string;
  temporal_scope?: string | null;
  to_entity_id: string;
  to_entity_name: string;
  to_entity_type: EntityType | string;
  direction: string;
  segment_confidence: number;
  is_disputed: boolean;
  evidence_ids: string[];
  evidence_quotes: string[];
  document_ids: string[];
}

export interface ReasoningPathDetail {
  path_index: number;
  terminal_entity_id: string;
  terminal_entity_name: string;
  hop_count: number;
  path_confidence: number;
  supporting_document_ids: string[];
  segments: ReasoningPathSegmentDetail[];
}

export interface ConversationContextInput {
  focused_entity_id?: string | null;
  focused_entity_name?: string | null;
  previous_entity_ids?: string[];
  previous_answer_entity_ids?: string[];
  previous_question?: string | null;
  source_document_ids?: string[];
  excluded_document_ids?: string[];
  temporal_constraint?: string | null;
}

export interface ConversationResolutionMeta {
  original_question: string;
  resolved_question: string;
  used_context: boolean;
  resolved_references: Array<{
    phrase: string;
    entity_id: string;
    entity_name: string;
  }>;
  applied_source_document_ids: string[];
  applied_excluded_document_ids: string[];
  applied_temporal_constraint?: string | null;
  needs_clarification: boolean;
  clarification_candidates: string[];
  clarification_reason?: string | null;
  is_source_verification_followup?: boolean;
}

export interface GroundedAnswer {
  answer: string;
  status: 'success' | 'insufficient_evidence' | 'contradiction_detected';
  status_code?: string;
  executed_plan?: StructuredQueryPlan | null;
  latencies?: {
    entity_resolution_ms?: number;
    llm_planning_ms?: number;
    traversal_ms?: number;
    serialization_ms?: number;
    total_ms?: number;
    [key: string]: number | undefined;
  };
  confidence: number;
  hop_count: number;
  terminal_entities: string[];
  supporting_document_ids: string[];
  supporting_quotes: string[];
  has_contradictions: boolean;
  contradiction_notes: string[];
  gap_diagnostics?: KnowledgeGap;
  synthesized_by_llm: boolean;
  execution_time_ms: number;
  planning_route?: 'deterministic_pattern' | 'cached_plan' | 'llm_generated' | 'unresolved' | string;
  cache_hit?: boolean;
  llm_calls?: number;
  model_id?: string | null;
  intent?: string | null;
  compilation_route?: string | null;
  cache_status?: string | null;
  repair_attempted?: boolean;
  repair_successful?: boolean;
  plan_validation_status?: string | null;
  claim_ids?: string[];
  reasoning_paths?: string[][];
  inference_mode?: string | null;
  search_limit_reached?: boolean;
  clarification_candidates?: string[];
  claim_support_profiles?: Record<string, any>;
  path_evidence_profiles?: Array<Record<string, any>>;
  conflict_propagation?: Record<string, any> | null;
  source_dependency_summary?: Record<string, any> | null;
  opposing_quotes?: string[];
  explanation_limitations?: string[];
  evidence_analysis_complete?: boolean;
  template_reuse?: boolean;
  request_telemetry?: Record<string, any> | null;
  resolved_question?: string | null;
  context_resolution?: ConversationResolutionMeta | null;
  paths_detail?: ReasoningPathDetail[];
  evidence_records?: Evidence[];
  opposing_evidence_records?: Evidence[];
  paths_truncated_count?: number;
}

export interface DocumentUploadResponse {
  document_id: string;
  title: string;
  source_type: string;
  content_hash: string;
  total_pages: number;
  total_chars: number;
  status: string;
  message: string;
}

export interface DocumentStatusResponse {
  document_id: string;
  title: string;
  source_type: string;
  content_hash: string;
  status: string;
  total_pages: number;
  total_chars: number;
  chunks_count: number;
  accepted_claims: number;
  rejected_claims: number;
  evidence_records: number;
  job?: IngestionJob | null;
}

export type IngestionJobStatus =
  | 'QUEUED'
  | 'PARSING'
  | 'CHUNKING'
  | 'EXTRACTING'
  | 'VALIDATING'
  | 'INDEXING'
  | 'COMPLETED'
  | 'FAILED';

export interface IngestionJob {
  job_id: string;
  document_id: string;
  status: IngestionJobStatus | string;
  progress_percent: number;
  total_chunks: number;
  processed_chunks: number;
  accepted_claims: number;
  rejected_claims: number;
  evidence_records?: number;
  elapsed_time_seconds?: number;
  error_message?: string | null;
  created_at: string;
  completed_at?: string | null;
  result?: {
    document_id?: string;
    filename?: string;
    total_chunks?: number;
    new_entities?: number;
    claims_accepted?: number;
    claims_rejected?: number;
    evidence_records?: number;
    contradictions_flagged?: number;
    rejected_details?: any[];
  } | null;
}

export interface IngestSubmitResponse {
  job_id: string;
  document_id: string;
  status: string;
  progress_percent: number;
  message: string;
}

export interface ContradictionPair {
  claim_id_a: string;
  claim_id_b: string;
  subject_id: string;
  subject_name?: string;
  predicate: string;
  object_id_a: string;
  object_name_a?: string;
  object_id_b: string;
  object_name_b?: string;
  polarity_a: Polarity;
  polarity_b: Polarity;
  temporal_scope_a?: string;
  temporal_scope_b?: string;
  evidence_quotes_a?: string[];
  evidence_quotes_b?: string[];
  documents_a?: string[];
  documents_b?: string[];
  contradiction_type: string;
  explanation: string;
}

export interface BenchmarkOverview {
  benchmark_id: string;
  total_cases: number;
  split_distribution: Record<string, number>;
  category_distribution: Record<string, number>;
}

export interface MetricDetail {
  name: string;
  value: number;
  numerator?: number;
  denominator?: number;
  sample_size?: number;
  details?: Record<string, any>;
}

export interface ExperimentSummaryItem {
  experiment_id: string;
  status: string;
  system_name?: string;
  mode?: string;
  split?: string;
  total_cases: number;
  completed_cases: number;
  failed_cases: number;
  duration_seconds: number;
  reason?: string | null;
  completed_at?: string | null;
  resumption_instructions?: any;
}

export interface ExperimentDetails {
  experiment_id: string;
  status: string;
  reason?: string | null;
  resumption_instructions?: any;
  summary: {
    total_cases?: number;
    completed_cases?: number;
    duration_seconds?: number;
    metrics?: Record<string, MetricDetail>;
    split_breakdown?: {
      dev?: { metrics?: Record<string, MetricDetail> };
      test?: { metrics?: Record<string, MetricDetail> };
    };
    architectural_limitations?: Record<string, string>;
    [key: string]: any;
  };
  metadata: Record<string, any>;
  cases_evaluated: number;
  results: Array<{
    case_id: string;
    question: string;
    category: string;
    difficulty: string;
    split: string;
    is_exact_match: boolean;
    precision: number;
    recall: number;
    f1: number;
    predicted_entities: string[];
    expected_entities: string[];
    latency_ms: number;
    contradiction_detected: boolean;
    abstained: boolean;
    citations?: string[];
    raw_response?: string;
    metadata?: Record<string, any>;
  }>;
}

export interface EvaluationSummaryData {
  status: string;
  human_study_status: string;
  systems_evaluated: string[];
  summaries: Record<string, any>;
  incomplete_experiments: Array<{
    experiment_id: string;
    system_name: string;
    reason?: string;
    resumption_instructions?: any;
  }>;
  infrastructure_failures: Array<{
    experiment_id: string;
    system_name: string;
    reason?: string;
  }>;
}

export type NavigationTab =
  | 'home'
  | 'inside'
  | 'investigation'
  | 'discoveries'
  | 'atlas'
  | 'timeline'
  | 'vault'
  | 'radar'
  | 'stress'
  | 'system-intelligence'
  | 'settings'
  | 'bench'
  | 'validation';

export type WorkspaceId = 'demo-synthetic' | 'research-workspace';

export interface InvestigationHistoryEntry {
  id: string;
  question: string;
  timestamp: string;
  machineStatus: string;
  statusCode?: string;
  statusLabel: string;
  hasContradictions: boolean;
  workspaceId: WorkspaceId;
  graphRevisionAtRun: string;
  terminalEntities: string[];
  hopCount: number;
  confidence: number;
  supportingDocumentIds: string[];
  executedPlan?: StructuredQueryPlan | null;
  answerSummary?: string;
}

export type NotificationTone = 'success' | 'warning' | 'error' | 'info';

export interface WorkspaceNotification {
  id: string;
  title: string;
  message: string;
  tone: NotificationTone;
  timestamp: string;
  read: boolean;
  persistent?: boolean;
  actionTab?: NavigationTab;
  actionLabel?: string;
}

export interface UserPreferences {
  sidebarCollapsed: boolean;
  reducedMotion: 'system' | 'reduce' | 'no-preference';
  onboardingCompleted: boolean;
  onboardingDismissed: boolean;
  enableDevFeatureFlags: boolean;
}

export type InvestigationLayoutMode = 'conversation' | 'split' | 'graph';

export type TemporalFilterKind = 'none' | 'year' | 'range' | 'since' | 'before';

export interface ThreadContextState {
  focusedEntityId?: string | null;
  focusedEntityName?: string | null;
  previousEntityIds: string[];
  previousAnswerEntityIds: string[];
  previousQuestion?: string | null;
  sourceDocumentIds: string[];
  excludedDocumentIds: string[];
  temporalConstraint?: string | null;
}

export type InvestigationFailureCode =
  | 'OLLAMA_OFFLINE'
  | 'BACKEND_OFFLINE'
  | 'UNKNOWN_ENTITY'
  | 'AMBIGUOUS_ENTITY'
  | 'UNSUPPORTED_CONSTRAINT'
  | 'INSUFFICIENT_EVIDENCE'
  | 'CONTRADICTION_DETECTED'
  | 'EXECUTION_FAILED'
  | 'ABORTED';

export interface InvestigationFailureInfo {
  code: InvestigationFailureCode;
  title: string;
  description: string;
  candidates?: string[];
  missingPredicate?: string;
  expectedTargetType?: string;
  terminalEntityName?: string;
}

export interface InvestigationMessage {
  id: string;
  role: 'user' | 'assistant';
  timestamp: string;
  question: string;
  resolvedQuestion?: string | null;
  queryType: 'natural' | 'structured';
  answerText?: string;
  groundedAnswer?: GroundedAnswer | null;
  structuredResult?: ReasoningResult | null;
  executedPlan?: StructuredQueryPlan | null;
  selectedPathIndex?: number;
  failureState?: InvestigationFailureInfo | null;
  graphRevisionAtRun: string;
  workspaceId: WorkspaceId;
  contextApplied?: ThreadContextState;
  isLoading?: boolean;
  loadingStage?: string;
}

export interface InvestigationThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  workspaceId: WorkspaceId;
  graphRevisionAtLastRun: string;
  parentThreadId?: string | null;
  parentMessageId?: string | null;
  branchedFromEntityName?: string | null;
  context: ThreadContextState;
  messages: InvestigationMessage[];
}

export interface SavedFinding {
  id: string;
  title: string;
  threadId: string;
  messageId: string;
  createdAt: string;
  workspaceId: WorkspaceId;
  graphRevisionAtSave: string;
  question: string;
  resolvedQuestion?: string | null;
  answerSummary: string;
  status: string;
  statusCode?: string;
  confidence: number;
  hopCount: number;
  hasContradictions: boolean;
  terminalEntities: string[];
  supportingDocumentIds: string[];
  opposingDocumentIds: string[];
  excludedDocumentIds: string[];
  temporalConstraint?: string | null;
  executedPlan?: StructuredQueryPlan | null;
  pathsDetail: ReasoningPathDetail[];
  evidenceIds: string[];
}

export type DiscoveryType =
  | 'hidden_connection'
  | 'bridge_entity'
  | 'knowledge_community'
  | 'conflict'
  | 'critical_evidence'
  | 'evidence_redundancy'
  | 'knowledge_gap'
  | 'emerging_connection'
  | 'uncertain_intelligence';

export type DiscoveryCategory =
  | 'all'
  | 'connections'
  | 'important_entities'
  | 'conflicts'
  | 'evidence'
  | 'knowledge_gaps'
  | 'recent_changes'
  | 'uncertain_intelligence'
  | 'saved';

export interface DiscoveryActionPayload {
  action_id: string;
  label: string;
  target_tab: string;
  discovery_id: string;
  entity_id?: string | null;
  claim_id?: string | null;
  evidence_id?: string | null;
  document_id?: string | null;
  question?: string | null;
  structured_plan?: StructuredQueryPlan | null;
  target_entity_id?: string | null;
  target_entity_name?: string | null;
}

export interface DiscoveryPreviewNode {
  id: string;
  label: string;
  type: EntityType | string;
  role?: 'source' | 'bridge' | 'target' | 'member' | string;
}

export interface DiscoveryPreviewEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  claim_id: string;
  polarity?: string;
  temporal_scope?: string | null;
  is_disputed?: boolean;
  evidence_ids?: string[];
}

export interface DiscoveryPreviewGraph {
  nodes: DiscoveryPreviewNode[];
  edges: DiscoveryPreviewEdge[];
}

export interface DiscoveryRecord {
  discovery_id: string;
  discovery_type: DiscoveryType;
  category: Exclude<DiscoveryCategory, 'all' | 'saved'> | string;
  title: string;
  description: string;
  why_it_matters: string;
  entity_ids: string[];
  entities_summary: Array<{ id: string; canonical_name: string; type: EntityType | string }>;
  claim_ids: string[];
  evidence_ids: string[];
  source_document_ids: string[];
  opposing_document_ids: string[];
  reasoning_paths: ReasoningPathDetail[];
  preview_graph: DiscoveryPreviewGraph;
  importance_factors: string[];
  priority_score: number;
  limitations: string[];
  graph_revision: string;
  created_at: string;
  is_demo_data: boolean;
  supported_actions: DiscoveryActionPayload[];
  metadata: Record<string, any>;
}

export interface KnowledgeCommunityRecord {
  community_id: string;
  label: string;
  member_entities: Array<{ id: string; canonical_name: string; type: string }>;
  internal_claims_count: number;
  connecting_entities: Array<{
    id: string;
    canonical_name: string;
    type: string;
    external_links: string;
  }>;
  associated_documents: string[];
  relationship_categories: string[];
  representative_entities: Array<{ id: string; canonical_name: string; type: string }>;
  is_truncated: boolean;
}

export interface DiscoveriesResponse {
  discoveries: DiscoveryRecord[];
  featured_discovery?: DiscoveryRecord | null;
  communities: KnowledgeCommunityRecord[];
  total_count: number;
  returned_count: number;
  category_counts: Record<string, number>;
  graph_revision: string;
  generated_at: string;
  analysis_complete: boolean;
  truncated_sections: string[];
  is_demo_data: boolean;
  limitations: string[];
  diagnostics: Record<string, any>;
}

export interface SavedDiscoverySnapshot {
  discovery: DiscoveryRecord;
  savedAt: string;
  workspaceId: WorkspaceId;
  graphRevisionAtSave: string;
}

export type AtlasWorkspaceMode =
  | 'explore'
  | 'find_path'
  | 'compare'
  | 'communities'
  | 'timeline'
  | 'matrix';

export type AtlasGraphLens =
  | 'semantic'
  | 'evidence'
  | 'communities'
  | 'conflicts'
  | 'temporal'
  | 'dependencies'
  | 'coverage';

export interface AtlasAdvancedFilterState {
  entityTypes: Record<EntityType, boolean>;
  selectedPredicates: string[];
  selectedDocumentIds: string[];
  dateFromYear?: number | null;
  dateToYear?: number | null;
  includeUndated: boolean;
  eligibility: 'ALL' | 'eligible_only' | 'uncertain_or_ineligible';
  polarity: 'ALL' | 'affirmed' | 'negated';
  modality: 'ALL' | 'certain' | 'uncertain' | 'attributed';
  conflictOnly: boolean;
  communityId?: string | null;
}

export interface AtlasBookmark {
  id: string;
  name: string;
  notes?: string;
  createdAt: string;
  workspaceId: WorkspaceId;
  graphRevision: string;
  mode: AtlasWorkspaceMode;
  lens: AtlasGraphLens;
  selectedEntityId?: string | null;
  compareEntityId?: string | null;
  pathStartId?: string | null;
  pathEndId?: string | null;
  selectedPathIndex?: number;
  filters: AtlasAdvancedFilterState;
  cameraZoom?: number;
  cameraPan?: { x: number; y: number };
}

export interface EntityCoverageMetrics {
  entity_id: string;
  supporting_claim_count: number;
  eligible_evidence_count: number;
  unique_supporting_documents: number;
  estimated_independent_source_groups: number;
  conflicting_evidence_count: number;
  uncertain_claims_count: number;
  coverage_category:
    | 'Multiple supporting sources'
    | 'Single-source support'
    | 'Conflicting evidence'
    | 'Insufficient evidence'
    | string;
}

export interface EntityProfileResponse {
  entity: Entity;
  aliases: string[];
  connected_by_type: Record<
    string,
    Array<{
      id: string;
      canonical_name: string;
      type: string;
      predicate: string;
      direction: 'outgoing' | 'incoming';
      claim_id: string;
      is_disputed: boolean;
    }>
  >;
  relationships: Array<{
    claim_id: string;
    predicate: string;
    direction: 'outgoing' | 'incoming';
    polarity: string;
    temporal_scope?: string | null;
    modality?: string | null;
    is_eligible_positive: boolean;
    is_disputed: boolean;
    evidence_count: number;
    document_ids: string[];
    neighbor: { id: string; canonical_name: string; type: string };
  }>;
  supporting_documents: Array<{
    id: string;
    title: string;
    source_type: string;
    publication_date?: string;
  }>;
  evidence_records: Evidence[];
  temporal_history: Array<{
    claim_id: string;
    predicate: string;
    raw_date: string;
    start_year?: number | null;
    end_year?: number | null;
    neighbor_name: string;
    direction: string;
  }>;
  conflicting_claims: Array<{
    claim_id: string;
    predicate: string;
    polarity: string;
    temporal_scope?: string | null;
    neighbor_name: string;
    contradiction_ids: string[];
    quotes: string[];
  }>;
  relevant_discoveries: DiscoveryRecord[];
  community?: KnowledgeCommunityRecord | null;
  coverage: EntityCoverageMetrics;
  limitations: string[];
  graph_revision: string;
}

export interface AtlasPathSegment {
  from_entity_id: string;
  from_entity_name: string;
  from_entity_type: string;
  to_entity_id: string;
  to_entity_name: string;
  to_entity_type: string;
  claim_id: string;
  predicate: string;
  direction: 'outgoing' | 'incoming';
  polarity: string;
  temporal_scope?: string | null;
  is_eligible_positive: boolean;
  is_disputed: boolean;
  evidence_records: Evidence[];
  document_ids: string[];
}

export interface AtlasPathResult {
  path_index: number;
  hop_count: number;
  is_supported_conclusion: boolean;
  is_directed_valid: boolean;
  epistemic_label: string;
  entity_sequence: Array<{ id: string; canonical_name: string; type: string }>;
  segments: AtlasPathSegment[];
  supporting_document_ids: string[];
  conflict_claim_ids: string[];
  source_dependency_summary: Record<string, any>;
  structured_plan?: StructuredQueryPlan | null;
}

export interface AtlasPathResponse {
  start_entity: Entity;
  end_entity: Entity;
  shortest_supported_path?: AtlasPathResult | null;
  paths: AtlasPathResult[];
  analysis_completeness: string;
  limitations: string[];
  graph_revision: string;
}

export interface EntityComparisonResponse {
  entity_a: Entity;
  entity_b: Entity;
  shared_neighbors: Array<{
    id: string;
    canonical_name: string;
    type: string;
    links_from_a: any[];
    links_from_b: any[];
  }>;
  unique_to_a: any[];
  unique_to_b: any[];
  direct_links_between: any[];
  common_sources: Array<{ id: string; title: string; publication_date?: string }>;
  distinct_sources_a: Array<{ id: string; title: string; publication_date?: string }>;
  distinct_sources_b: Array<{ id: string; title: string; publication_date?: string }>;
  shared_predicates: string[];
  temporal_comparison: {
    scopes_a: string[];
    scopes_b: string[];
    shared_scopes: string[];
  };
  conflicts_a: any[];
  conflicts_b: any[];
  coverage_a: EntityCoverageMetrics;
  coverage_b: EntityCoverageMetrics;
  shared_neighbourhood_graph: {
    nodes: Array<{ id: string; label: string; type: string; group: string }>;
    edges: Array<{ id: string; source: string; target: string; label: string; group: string; is_disputed: boolean }>;
  };
  limitations: string[];
  graph_revision: string;
}

export interface EvidenceCoverageResponse {
  entity_coverage: Record<string, EntityCoverageMetrics>;
  claim_coverage: Record<string, Record<string, any>>;
  category_counts: Record<string, number>;
  limitations: string[];
  graph_revision: string;
}

export interface TimelineEventItem {
  event_id: string;
  event_source: 'claim' | 'document_publication' | string;
  category: string;
  date_kind: string;
  raw_date?: string | null;
  start_year?: number | null;
  end_year?: number | null;
  is_ongoing: boolean;
  is_disputed: boolean;
  is_eligible_positive: boolean;
  title: string;
  predicate?: string | null;
  entity_ids: string[];
  entities: Array<{ id: string; canonical_name: string; type: string }>;
  claim_id?: string | null;
  document_ids: string[];
  quotes: string[];
}

export interface TimelineResponse {
  events: TimelineEventItem[];
  undated_events: TimelineEventItem[];
  min_year?: number | null;
  max_year?: number | null;
  available_years: number[];
  limitations: string[];
  graph_revision: string;
}

export interface MatrixResponse {
  entities: Array<{ id: string; canonical_name: string; type: string; degree: number }>;
  cells: Record<
    string,
    {
      row_id: string;
      col_id: string;
      claim_ids: string[];
      predicates: string[];
      has_conflict: boolean;
      eligible_count: number;
      count: number;
    }
  >;
  truncated: boolean;
  total_entity_count: number;
  limitations: string[];
  graph_revision: string;
}

export interface EvolutionResponse {
  current_revision: string;
  baseline_revision?: string | null;
  is_initial_baseline: boolean;
  history_snapshots: Array<{ revision: string; counts: Record<string, number> }>;
  latest_delta: Record<string, any>;
  limitations: string[];
}

export interface ProductValidationScenario {
  scenario_id: string;
  persona: 'Student' | 'Researcher' | 'Business Analyst' | 'Journalist' | 'Technology Analyst' | 'First-Time User' | string;
  task_objective: string;
  expected_outcome: string;
  observed_outcome: string;
  duration_ms: number;
  passed: boolean;
  screenshot_path?: string;
}

export interface AutomatedValidationReport {
  status: string;
  kind: string;
  disclaimer: string;
  methodology: string;
  executed_at?: string;
  target_journeys: number;
  executed_journeys: number;
  passed_journeys: number;
  failed_journeys: number;
  scenarios: ProductValidationScenario[];
}
