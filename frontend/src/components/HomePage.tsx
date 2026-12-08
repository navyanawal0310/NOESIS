import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Aperture,
  Archive,
  ArrowRight,
  Clock,
  Compass,
  FileText,
  FlaskConical,
  HelpCircle,
  History,
  Network,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import { DiscoveryRecord } from '../types';
import { api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';
import { EntityChip } from './EntityChip';
import { getFriendlyStatus } from '../utils/statusLabels';

export const HomePage: React.FC = () => {
  const {
    setActiveTab,
    launchInvestigation,
    reopenHistoryEntry,
    openDocumentInVault,
    inspectClaimById,
    setDemoModalOpen,
    startGuidedDemo,
    setOnboardingOpen,
    switchToCleanWorkspace,
    loadSyntheticDemoWorkspace,
    isSwitchingWorkspace,
    refreshAll,
    isRefreshing,
    backendOnline,
    backendError,
    health,
    llmStatus,
    entities,
    claims,
    documents,
    evidence,
    contradictionsCount,
    activeWorkspaceId,
    history,
    suggestedInvestigations,
  } = useNoesis();

  const [questionDraft, setQuestionDraft] = useState<string>('');
  const [recentDiscoveries, setRecentDiscoveries] = useState<DiscoveryRecord[]>([]);
  const llmOnline = Boolean(backendOnline && llmStatus?.available);
  const currentRevision = health?.graph_revision || '';

  useEffect(() => {
    if (!backendOnline || (entities.length === 0 && claims.length === 0)) {
      setRecentDiscoveries([]);
      return;
    }
    let mounted = true;
    api
      .getDiscoveries({ limit: 4 })
      .then((res) => {
        if (mounted) setRecentDiscoveries(res.discoveries || []);
      })
      .catch(() => {
        if (mounted) setRecentDiscoveries([]);
      });
    return () => {
      mounted = false;
    };
  }, [backendOnline, entities.length, claims.length, currentRevision]);

  const docCount = health?.total_documents ?? documents.length;
  const entCount = health?.total_entities ?? entities.length;
  const claimCount = health?.total_claims ?? claims.length;
  const evidenceCount = health?.total_evidence ?? evidence.length;
  const conflictCount = contradictionsCount;

  const isEmptyWorkspace = backendOnline && docCount === 0 && claimCount === 0;

  const disputedClaims = useMemo(
    () => claims.filter((c) => (c.contradiction_ids && c.contradiction_ids.length > 0)).slice(0, 4),
    [claims]
  );

  const entityMap = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = questionDraft.trim();
    if (!q) {
      setActiveTab('investigation');
      return;
    }
    launchInvestigation(q, { autoExecute: true });
  };

  const overviewStats = [
    {
      label: 'Documents',
      value: docCount,
      tooltip: 'Source files registered in Source Vault (raw files preserved intact).',
      onClick: () => setActiveTab('vault'),
    },
    {
      label: 'Entities',
      value: entCount,
      tooltip: 'Canonical people, organizations, technologies, projects, and locations in the graph.',
      onClick: () => setActiveTab('atlas'),
    },
    {
      label: 'Relationships',
      value: claimCount,
      tooltip: 'Structured subject-predicate-object claims verified across sources.',
      onClick: () => setActiveTab('atlas'),
    },
    {
      label: 'Evidence Records',
      value: evidenceCount,
      tooltip: 'Exact verbatim source quotations with character offsets backing individual claims.',
      onClick: () => setActiveTab('vault'),
    },
    {
      label: 'Conflicts',
      value: conflictCount,
      tooltip: 'Detected pairs of claims that disagree in polarity, dates, or attributes.',
      onClick: () => setActiveTab('radar'),
    },
  ];

  return (
    <div className="min-h-full bg-[#141413] text-[#F0EEE6]">
      <div className="max-w-6xl mx-auto px-5 lg:px-8 py-8 lg:py-10 pb-20 space-y-8">
        {/* Top Context / Offline Alert Strip */}
        {!backendOnline && (
          <div className="p-4 rounded-xl border border-[#D96B57]/40 bg-[#D96B57]/10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#E58A78] flex-shrink-0 mt-0.5" />
              <div>
                <div className="text-[13.5px] font-medium text-[#F0EEE6]">
                  Backend API offline
                </div>
                <p className="text-[12.5px] text-[#B0AEA6]">
                  {backendError
                    ? backendError.endsWith('.')
                      ? backendError
                      : `${backendError}.`
                    : 'Cannot reach NOESIS backend service.'}{' '}
                  Start FastAPI on port 8000 to inspect live documents and execute investigations.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                void refreshAll();
              }}
              className="px-3.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12.5px] text-[#F0EEE6] flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#D97757]' : ''}`} />
              Reconnect
            </button>
          </div>
        )}

        {/* Central Investigation Composer Hero */}
        <section className="rounded-2xl border border-[#343430] bg-[#1B1B19] p-6 lg:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[12px]">
              <span
                className={`px-2.5 py-0.5 rounded-md border ${
                  activeWorkspaceId === 'demo-synthetic'
                    ? 'border-[#D97757]/40 bg-[#D97757]/12 text-[#E08A6C]'
                    : 'border-[#343430] bg-[#242422] text-[#B0AEA6]'
                }`}
              >
                {activeWorkspaceId === 'demo-synthetic' ? 'Synthetic Demo Corpus' : 'Clean Research Workspace'}
              </span>
              {activeWorkspaceId === 'demo-synthetic' && (
                <button
                  type="button"
                  disabled={isSwitchingWorkspace || !backendOnline}
                  onClick={() => {
                    void switchToCleanWorkspace();
                  }}
                  className="text-[12px] text-[#7E7C75] hover:text-[#F0EEE6] underline disabled:opacity-50"
                >
                  Start empty workspace
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSwitchingWorkspace}
                onClick={() => {
                  void startGuidedDemo();
                }}
                className="px-3.5 py-1.5 rounded-md bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] text-[12.5px] font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Start Guided Demo
              </button>
              <button
                type="button"
                onClick={() => setDemoModalOpen(true)}
                className="px-3 py-1.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757]/50 text-[#F0EEE6] text-[12.5px] font-medium flex items-center gap-1.5 transition-colors"
              >
                Explore Demo
              </button>
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                className="px-2.5 py-1.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#494842] text-[#B0AEA6] hover:text-[#F0EEE6] text-[12.5px] flex items-center gap-1.5 transition-colors"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Guide
              </button>
            </div>
          </div>

          <div className="space-y-2 max-w-3xl">
            <h2 className="text-[24px] lg:text-[28px] font-semibold text-[#F0EEE6] tracking-tight leading-tight">
              NOESIS — Intelligence you can investigate, verify and challenge.
            </h2>
            <p className="text-[13.5px] lg:text-[14px] text-[#B0AEA6] leading-relaxed">
              NOESIS constructs reusable, evidence-linked knowledge from your sources — trace multi-hop paths, inspect verbatim quotations, surface contradictions, and challenge conclusions non-destructively.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="rounded-xl border border-[#343430] bg-[#141413] focus-within:border-[#D97757] transition-colors p-2 flex flex-col sm:flex-row sm:items-end gap-2">
              <textarea
                rows={2}
                value={questionDraft}
                onChange={(e) => setQuestionDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
                placeholder={
                  isEmptyWorkspace
                    ? 'Upload a source in Source Vault or load the Synthetic Demo to investigate...'
                    : 'Ask a question across connected sources (e.g., Who founded the company behind Atlas Reasoning Engine?)'
                }
                aria-label="Investigation question input"
                className="flex-1 bg-transparent px-3 py-2 text-[14px] text-[#F0EEE6] placeholder-[#7E7C75] resize-none focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2 px-1 pb-1">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] font-medium text-[13px] flex items-center gap-1.5 transition-colors"
                >
                  <span>Investigate</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {backendOnline && !llmOnline && (
              <div className="text-[12px] text-[#E3B065] flex flex-wrap items-center justify-between gap-2 px-1">
                <span>
                  Local AI (Ollama) is offline — freeform LLM query planning is paused, while Structured Query Builder and all graph inspection modules remain active.
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('investigation')}
                  className="underline text-[#F0EEE6] hover:text-[#D97757]"
                >
                  Open Structured Builder →
                </button>
              </div>
            )}
          </form>

          {/* Quick Actions */}
          <div className="pt-1 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('vault')}
              className="px-3 py-1.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#494842] text-[12.5px] text-[#F0EEE6] flex items-center gap-1.5 transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-[#D97757]" />
              Upload Source
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('atlas')}
              className="px-3 py-1.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#494842] text-[12.5px] text-[#F0EEE6] flex items-center gap-1.5 transition-colors"
            >
              <Network className="w-3.5 h-3.5 text-[#5E9E7C]" />
              Open Knowledge Atlas
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stress')}
              className="px-3 py-1.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#494842] text-[12.5px] text-[#F0EEE6] flex items-center gap-1.5 transition-colors"
            >
              <FlaskConical className="w-3.5 h-3.5 text-[#4B93A6]" />
              Run Stress Test
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('inside')}
              className="px-3 py-1.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#494842] text-[12.5px] text-[#B0AEA6] hover:text-[#F0EEE6] flex items-center gap-1.5 transition-colors"
            >
              <Aperture className="w-3.5 h-3.5" />
              Inside NOESIS
            </button>
          </div>
        </section>

        {/* Knowledge Overview Strip (Real Counts + Tooltips + Direct Links) */}
        <section aria-label="Knowledge Overview">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {overviewStats.map((stat) => (
              <button
                key={stat.label}
                type="button"
                onClick={stat.onClick}
                title={stat.tooltip}
                className="p-4 rounded-xl border border-[#343430] bg-[#1B1B19] hover:border-[#D97757]/55 hover:bg-[#242422] text-left transition-colors group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-[#7E7C75] group-hover:text-[#B0AEA6]">
                    {stat.label}
                  </span>
                  <span className="text-[11px] text-[#7E7C75] opacity-0 group-hover:opacity-100 transition-opacity">
                    Open →
                  </span>
                </div>
                <div className="text-[24px] font-semibold text-[#F0EEE6] mt-1 tracking-tight">
                  {stat.value}
                </div>
                <div className="text-[11px] text-[#7E7C75] mt-1 line-clamp-1">{stat.tooltip}</div>
              </button>
            ))}
          </div>
        </section>

        {/* Empty Workspace Onboarding Card */}
        {isEmptyWorkspace && (
          <section className="rounded-xl border border-dashed border-[#343430] bg-[#1B1B19] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-[15px] font-medium text-[#F0EEE6]">
                This research workspace has no ingested sources yet
              </h3>
              <p className="text-[13px] text-[#B0AEA6]">
                Upload a PDF, Markdown, or text file in Source Vault to construct your own verified graph, or load the curated Synthetic Demo to explore existing multi-hop reasoning and conflict detection.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('vault')}
                className="px-3.5 py-2 rounded-lg bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12.5px] font-medium text-[#F0EEE6]"
              >
                Upload Documents
              </button>
              <button
                type="button"
                disabled={isSwitchingWorkspace}
                onClick={() => {
                  void loadSyntheticDemoWorkspace();
                }}
                className="px-3.5 py-2 rounded-lg bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] text-[12.5px] font-medium disabled:opacity-50"
              >
                {isSwitchingWorkspace ? 'Loading Demo...' : 'Load Synthetic Demo'}
              </button>
            </div>
          </section>
        )}

        {/* Primary Intelligence & Activity Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 Cols: Proactive Discoveries + Suggested Investigations + Recent Investigations */}
          <div className="lg:col-span-7 space-y-6">
            {/* Compact Proactive Discoveries Preview */}
            <section
              aria-label="Proactive Discoveries"
              data-testid="home-proactive-discoveries"
              className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#D97757]" />
                  <h3 className="text-[14.5px] font-medium text-[#F0EEE6]">
                    Proactive Discoveries
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('discoveries')}
                  className="text-[12px] text-[#D97757] hover:underline"
                >
                  Open Discoveries →
                </button>
              </div>

              {recentDiscoveries.length === 0 ? (
                <p className="text-[12.5px] text-[#7E7C75]">
                  {backendOnline
                    ? 'Ingest documents to surface indirect relationships, conflicts, bridge entities, and single-source dependencies.'
                    : 'Connect to the backend API to compute deterministic graph discoveries.'}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {recentDiscoveries.slice(0, 3).map((disc) => (
                    <div
                      key={disc.discovery_id}
                      className="p-3.5 rounded-lg border border-[#343430] bg-[#242422] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                        <span className="px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[#D97757] uppercase">
                          {disc.discovery_type.replace(/_/g, ' ')}
                        </span>
                        <span className="text-[#7E7C75]">
                          {disc.source_document_ids.length} source(s)
                        </span>
                      </div>
                      <div className="text-[13.5px] font-medium text-[#F0EEE6]">{disc.title}</div>
                      <p className="text-[12px] text-[#A6A59F] line-clamp-2">{disc.description}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11.5px]">
                        <button
                          type="button"
                          onClick={() => {
                            const invAct = disc.supported_actions.find((a) => a.action_id === 'investigate');
                            launchInvestigation(
                              invAct?.question || `What is known about ${disc.entities_summary[0]?.canonical_name || disc.title}?`,
                              {
                                autoExecute: true,
                                discoveryContext: {
                                  discoveryId: disc.discovery_id,
                                  discoveryTitle: disc.title,
                                  structuredPlan: invAct?.structured_plan || null,
                                  claimIds: disc.claim_ids,
                                  sourceDocumentIds: disc.source_document_ids,
                                  targetEntityId: invAct?.target_entity_id || disc.entity_ids[disc.entity_ids.length - 1],
                                  targetEntityName: invAct?.target_entity_name || undefined,
                                  pathsDetail: disc.reasoning_paths,
                                },
                              }
                            );
                          }}
                          className="px-2.5 py-1 rounded bg-[#D97757]/15 border border-[#D97757]/40 text-[#D97757] hover:bg-[#D97757]/25 font-medium"
                        >
                          Investigate
                        </button>
                        {disc.claim_ids[0] && (
                          <button
                            type="button"
                            onClick={() => void inspectClaimById(disc.claim_ids[0])}
                            className="px-2.5 py-1 rounded bg-[#141413] border border-[#343430] text-[#F0EEE6] hover:border-[#D97757]/50"
                          >
                            Inspect evidence
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Suggested Investigations (from real graph edges only) */}
            <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Compass className="w-4 h-4 text-[#D97757]" />
                  <h3 className="text-[14.5px] font-medium text-[#F0EEE6]">
                    Suggested Investigations
                  </h3>
                </div>
                <span className="text-[11px] text-[#7E7C75]">
                  Generated from indexed graph paths
                </span>
              </div>

              {suggestedInvestigations.length === 0 ? (
                <div className="p-4 rounded-lg border border-[#343430] bg-[#141413] text-[12.5px] text-[#7E7C75]">
                  No indexed relationships available to synthesize validated investigation prompts yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {suggestedInvestigations.map((sug) => (
                    <button
                      key={sug.id}
                      type="button"
                      onClick={() => {
                        if (sug.kind === 'conflict') {
                          setActiveTab('radar');
                        } else if (sug.kind === 'ablation') {
                          setActiveTab('stress');
                        } else if (sug.kind === 'evidence' && sug.claimId) {
                          void inspectClaimById(sug.claimId);
                        } else {
                          launchInvestigation(sug.question, { autoExecute: true });
                        }
                      }}
                      className="w-full p-3.5 rounded-lg border border-[#343430] bg-[#242422] hover:border-[#D97757]/60 hover:bg-[#2C2C29] text-left transition-colors flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10.5px] px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[#D97757]">
                            {sug.badge}
                          </span>
                          {sug.sourceDocIds.length > 0 && (
                            <span className="text-[11px] text-[#7E7C75]">
                              {sug.sourceDocIds.slice(0, 3).join(', ')}
                            </span>
                          )}
                        </div>
                        <div className="text-[13.5px] font-medium text-[#F0EEE6]">
                          {sug.question}
                        </div>
                        <div className="text-[12px] text-[#7E7C75]">{sug.rationale}</div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#7E7C75] flex-shrink-0 mt-1" />
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Recent Investigations History */}
            <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-[#B0AEA6]" />
                  <h3 className="text-[14.5px] font-medium text-[#F0EEE6]">
                    Recent Investigations
                  </h3>
                </div>
                <span className="text-[11px] text-[#7E7C75]">{history.length} saved locally</span>
              </div>

              {history.length === 0 ? (
                <div className="p-4 rounded-lg border border-[#343430] bg-[#141413] text-[12.5px] text-[#7E7C75]">
                  No recorded investigations yet. Run a question above or in Investigation to build local session history.
                </div>
              ) : (
                <div className="space-y-2">
                  {history.slice(0, 6).map((item) => {
                    const friendly = getFriendlyStatus({
                      status: item.machineStatus,
                      statusCode: item.statusCode,
                      hasContradictions: item.hasContradictions,
                    });
                    const isStale =
                      Boolean(currentRevision && item.graphRevisionAtRun && item.graphRevisionAtRun !== currentRevision);

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => reopenHistoryEntry(item)}
                        className="w-full p-3 rounded-lg border border-[#343430] bg-[#242422] hover:border-[#D97757]/55 text-left transition-colors space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[13px] font-medium text-[#F0EEE6] line-clamp-1">
                            {item.question}
                          </span>
                          <span className={`text-[10.5px] px-2 py-0.5 rounded border flex-shrink-0 ${friendly.toneClass}`}>
                            {friendly.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-[#7E7C75]">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(item.timestamp).toLocaleString()}
                          </span>
                          {item.terminalEntities.length > 0 && (
                            <span className="truncate max-w-[240px]">
                              Targets: {item.terminalEntities.join(', ')}
                            </span>
                          )}
                          {isStale && (
                            <span className="text-[#E3B065]">
                              Knowledge changed since run (recompute available)
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right 5 Cols: Entities, Recent Sources, Conflicts, System Readiness */}
          <div className="lg:col-span-5 space-y-6">
            {/* Available Knowledge / Universal Entity Chips */}
            <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[14.5px] font-medium text-[#F0EEE6]">Available Knowledge</h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('atlas')}
                  className="text-[12px] text-[#D97757] hover:underline"
                >
                  Open Atlas →
                </button>
              </div>
              {entities.length === 0 ? (
                <p className="text-[12.5px] text-[#7E7C75]">
                  No entities indexed in this workspace.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {entities.slice(0, 12).map((ent) => (
                    <EntityChip key={ent.id} entity={ent} compact />
                  ))}
                </div>
              )}
            </section>

            {/* Recent Sources */}
            <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Archive className="w-4 h-4 text-[#D99B43]" />
                  <h3 className="text-[14.5px] font-medium text-[#F0EEE6]">Recent Sources</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('vault')}
                  className="text-[12px] text-[#D97757] hover:underline"
                >
                  Open Vault →
                </button>
              </div>

              {documents.length === 0 ? (
                <p className="text-[12.5px] text-[#7E7C75]">
                  No documents stored yet. Upload PDF, Markdown, or text documents in Source Vault.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {documents.slice(0, 4).map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => openDocumentInVault(doc.id)}
                      className="w-full px-3 py-2 rounded-lg border border-[#343430] bg-[#242422] hover:border-[#D97757]/55 flex items-center justify-between text-left transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-3.5 h-3.5 text-[#D99B43] flex-shrink-0" />
                        <div className="min-w-0">
                          <div className="text-[12.5px] text-[#F0EEE6] truncate">{doc.title}</div>
                          <div className="text-[11px] text-[#7E7C75]">
                            {doc.id} · {doc.source_type === 'synthetic' ? 'Synthetic Demo' : doc.source_type}
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-[#7E7C75] flex-shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Detected Conflicts */}
            <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[#D96B57]" />
                  <h3 className="text-[14.5px] font-medium text-[#F0EEE6]">Detected Conflicts</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('radar')}
                  className="text-[12px] text-[#D97757] hover:underline"
                >
                  Conflict Radar →
                </button>
              </div>

              {conflictCount === 0 ? (
                <p className="text-[12.5px] text-[#7E7C75]">
                  No conflicting claims detected in the active repository.
                </p>
              ) : (
                <div className="space-y-2">
                  {disputedClaims.map((clm) => {
                    const subj = entityMap.get(clm.subject_id)?.canonical_name || clm.subject_id;
                    const obj = entityMap.get(clm.object_id)?.canonical_name || clm.object_id;
                    return (
                      <button
                        key={clm.id}
                        type="button"
                        onClick={() => {
                          void inspectClaimById(clm.id);
                        }}
                        className="w-full p-2.5 rounded-lg border border-[#D96B57]/30 bg-[#D96B57]/8 hover:bg-[#D96B57]/14 text-left transition-colors"
                      >
                        <div className="text-[12.5px] text-[#F0EEE6] font-medium">
                          {subj} · {clm.predicate} · {obj}
                        </div>
                        <div className="text-[11px] text-[#E58A78] mt-0.5">
                          Contested by {clm.contradiction_ids.length} opposing claim(s) — inspect quotation
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* System Readiness */}
            <section className="rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[14.5px] font-medium text-[#F0EEE6]">System Readiness</h3>
                <button
                  type="button"
                  onClick={() => {
                    void refreshAll();
                  }}
                  className="text-[12px] text-[#D97757] hover:underline flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                  Check now
                </button>
              </div>

              <div className="space-y-2 text-[12.5px]">
                <div className="flex justify-between">
                  <span className="text-[#7E7C75]">Backend API</span>
                  <span className={backendOnline ? 'text-[#5E9E7C]' : 'text-[#E58A78]'}>
                    {backendOnline ? 'Online' : 'Offline'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7E7C75]">Local AI (Ollama)</span>
                  <span className={llmOnline ? 'text-[#5E9E7C]' : 'text-[#E3B065]'}>
                    {llmOnline ? 'Online' : 'Offline (deterministic tools active)'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7E7C75]">Current Model</span>
                  <span className="text-[#F0EEE6]">
                    {llmStatus?.configured_model || 'qwen3:4b'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7E7C75]">Storage Mode</span>
                  <span className="text-[#F0EEE6]">
                    {!backendOnline
                      ? 'Unavailable'
                      : health?.storage_mode === 'neo4j'
                      ? 'Neo4j'
                      : 'In-memory Graph'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#7E7C75]">Knowledge Availability</span>
                  <span className="text-[#F0EEE6]">
                    {claimCount > 0
                      ? `${claimCount} verified claims across ${docCount} docs`
                      : docCount > 0
                      ? `${docCount} document(s) awaiting extraction`
                      : 'Empty workspace'}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
