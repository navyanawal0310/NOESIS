import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bookmark,
  BookmarkCheck,
  CheckSquare,
  Compass,
  EyeOff,
  FlaskConical,
  HelpCircle,
  Layers,
  LayoutGrid,
  Loader2,
  Network,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Waypoints,
} from 'lucide-react';
import {
  DiscoveriesResponse,
  DiscoveryActionPayload,
  DiscoveryCategory,
  DiscoveryRecord,
} from '../types';
import { ApiOfflineError, api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';
import { EntityChip } from './EntityChip';
import { DiscoveryGraphPreview } from './discovery/DiscoveryGraphPreview';
import { DiscoveryDetailInspector } from './discovery/DiscoveryDetailInspector';
import { useCollectionsTasksJournal } from '../hooks/useCollectionsTasksJournal';

const CATEGORY_TABS: Array<{ id: DiscoveryCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'connections', label: 'Connections' },
  { id: 'important_entities', label: 'Important entities' },
  { id: 'conflicts', label: 'Conflicts' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'knowledge_gaps', label: 'Knowledge gaps' },
  { id: 'recent_changes', label: 'Recent changes' },
  { id: 'uncertain_intelligence', label: 'Uncertain intelligence' },
  { id: 'saved', label: 'Saved' },
];

const TYPE_STYLE: Record<string, { label: string; tone: string }> = {
  hidden_connection: { label: 'Hidden Connection', tone: 'text-[#62A4B5] border-[#4B93A6]/40 bg-[#4B93A6]/12' },
  bridge_entity: { label: 'Bridge Entity', tone: 'text-[#8FA4E8] border-[#6B8AFD]/40 bg-[#6B8AFD]/12' },
  knowledge_community: { label: 'Knowledge Community', tone: 'text-[#74B091] border-[#5E9E7C]/40 bg-[#5E9E7C]/12' },
  conflict: { label: 'Conflict', tone: 'text-[#E58A78] border-[#D96B57]/40 bg-[#D96B57]/12' },
  critical_evidence: { label: 'Critical Evidence', tone: 'text-[#E3B065] border-[#D99B43]/40 bg-[#D99B43]/12' },
  evidence_redundancy: { label: 'Evidence Redundancy', tone: 'text-[#D97757] border-[#D97757]/40 bg-[#D97757]/12' },
  knowledge_gap: { label: 'Knowledge Gap', tone: 'text-[#B0AEA6] border-[#8C8B82]/40 bg-[#8C8B82]/12' },
  emerging_connection: { label: 'Recent Change', tone: 'text-[#74B091] border-[#5E9E7C]/40 bg-[#5E9E7C]/12' },
  uncertain_intelligence: { label: 'Uncertain Intelligence', tone: 'text-[#E3B065] border-[#D99B43]/40 bg-[#D99B43]/12' },
};

export const DiscoveriesPage: React.FC = () => {
  const {
    entities,
    documents,
    health,
    llmStatus,
    backendOnline,
    activeWorkspaceId,
    lastRefreshTimestamp,
    setActiveTab,
    launchInvestigation,
    exploreInAtlas,
    inspectClaimById,
    openDocumentInVault,
    challengeInStressLab,
    loadSyntheticDemoWorkspace,
    isSwitchingWorkspace,
    savedDiscoveries,
    dismissedDiscoveryIds,
    saveDiscovery,
    removeSavedDiscovery,
    dismissDiscovery,
    restoreAllDismissedDiscoveries,
    setSelectedEntity,
    pushNotification,
    openAddToCanvasModal,
  } = useNoesis();

  const { createTaskFromDiscoveryGap } = useCollectionsTasksJournal(
    activeWorkspaceId || 'demo-synthetic'
  );

  const [data, setData] = useState<DiscoveriesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<DiscoveryCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'relevance' | 'type' | 'recency'>('relevance');
  const [showDismissed, setShowDismissed] = useState(false);
  const [selectedDiscovery, setSelectedDiscovery] = useState<DiscoveryRecord | null>(null);

  const fetchDiscoveries = useCallback(
    async (isManualRefresh: boolean = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);
      try {
        const res = isManualRefresh
          ? await api.refreshDiscoveries({ sort_by: sortBy })
          : await api.getDiscoveries({ sort_by: sortBy, limit: 80 });
        setData(res);
      } catch (err: any) {
        if (err instanceof ApiOfflineError || !backendOnline) {
          setErrorMsg('NOESIS backend API is unreachable. Start the backend server to compute live discoveries.');
        } else {
          setErrorMsg(err?.message || 'Unable to retrieve discoveries.');
        }
        setData(null);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [sortBy, backendOnline]
  );

  useEffect(() => {
    void fetchDiscoveries(false);
  }, [fetchDiscoveries, health?.graph_revision, lastRefreshTimestamp, activeWorkspaceId]);

  const savedIdSet = useMemo(
    () => new Set(savedDiscoveries.map((s) => s.discovery.discovery_id)),
    [savedDiscoveries]
  );
  const dismissedIdSet = useMemo(() => new Set(dismissedDiscoveryIds), [dismissedDiscoveryIds]);

  const handleToggleSave = (disc: DiscoveryRecord) => {
    if (savedIdSet.has(disc.discovery_id)) {
      removeSavedDiscovery(disc.discovery_id);
      pushNotification({
        title: 'Removed saved discovery',
        message: `"${disc.title}" removed from local saved briefings.`,
        tone: 'info',
      });
    } else {
      saveDiscovery(disc);
      pushNotification({
        title: 'Discovery saved locally',
        message: `"${disc.title}" bookmarked at revision ${disc.graph_revision}.`,
        tone: 'success',
      });
    }
  };

  const handleDismiss = (disc: DiscoveryRecord) => {
    dismissDiscovery(disc.discovery_id);
    if (selectedDiscovery?.discovery_id === disc.discovery_id) {
      setSelectedDiscovery(null);
    }
    pushNotification({
      title: 'Discovery dismissed',
      message: 'Hidden locally without modifying the indexed knowledge graph.',
      tone: 'info',
    });
  };

  const handleDiscoveryAction = (act: DiscoveryActionPayload, disc: DiscoveryRecord) => {
    if (act.action_id === 'investigate') {
      const q = act.question || `What is known about ${disc.entities_summary[0]?.canonical_name || disc.title}?`;
      launchInvestigation(q, {
        autoExecute: true,
        discoveryContext: {
          discoveryId: disc.discovery_id,
          discoveryTitle: disc.title,
          structuredPlan: act.structured_plan || null,
          claimIds: disc.claim_ids,
          sourceDocumentIds: disc.source_document_ids,
          targetEntityId: act.target_entity_id || disc.entity_ids[disc.entity_ids.length - 1],
          targetEntityName: act.target_entity_name || undefined,
          pathsDetail: disc.reasoning_paths,
        },
      });
      return;
    }

    if (act.action_id === 'challenge_conclusion') {
      const plan = act.structured_plan || disc.metadata?.structured_plan;
      const targetId = act.target_entity_id || disc.entity_ids[disc.entity_ids.length - 1] || '';
      const targetEnt = entities.find((e) => e.id === targetId);
      if (plan && targetId) {
        challengeInStressLab({
          id: `disc_stress_${disc.discovery_id}`,
          title: `Challenge: ${disc.title}`,
          question: act.question || disc.title,
          plan,
          targetEntityId: targetId,
          targetName: act.target_entity_name || targetEnt?.canonical_name || targetId,
          sourceDocumentIds: plan.source_document_ids || [],
          excludedDocumentIds: plan.excluded_document_ids || [],
          temporalConstraint: plan.temporal_constraint || null,
        });
      } else {
        setActiveTab('stress');
      }
      return;
    }

    if (act.action_id === 'open_atlas') {
      exploreInAtlas({
        entityId: act.entity_id || disc.entity_ids[0],
        claimId: act.claim_id || undefined,
      });
      return;
    }

    if (act.action_id === 'review_conflict') {
      setActiveTab('radar');
      return;
    }

    if (act.action_id === 'inspect_evidence') {
      const cid = act.claim_id || disc.claim_ids[0];
      if (cid) {
        void inspectClaimById(cid);
      }
      return;
    }

    if (act.action_id === 'open_source') {
      if (act.document_id) openDocumentInVault(act.document_id);
      else setActiveTab('vault');
    }
  };

  // Build visible source list (either live discoveries or local saved tab)
  const visibleDiscoveries = useMemo(() => {
    const base: DiscoveryRecord[] =
      selectedCategory === 'saved'
        ? savedDiscoveries.map((s) => s.discovery)
        : data?.discoveries || [];

    const q = searchQuery.trim().toLowerCase();

    return base.filter((d) => {
      if (selectedCategory !== 'saved' && !showDismissed && dismissedIdSet.has(d.discovery_id)) {
        return false;
      }
      if (
        selectedCategory !== 'all' &&
        selectedCategory !== 'saved' &&
        d.category !== selectedCategory
      ) {
        return false;
      }
      if (q) {
        const matches =
          d.title.toLowerCase().includes(q) ||
          d.description.toLowerCase().includes(q) ||
          d.entities_summary.some((e) => e.canonical_name.toLowerCase().includes(q)) ||
          d.source_document_ids.some((id) => id.toLowerCase().includes(q));
        if (!matches) return false;
      }
      return true;
    });
  }, [data, selectedCategory, savedDiscoveries, searchQuery, showDismissed, dismissedIdSet]);

  const featured = useMemo(() => {
    if (selectedCategory !== 'all' || searchQuery.trim()) return null;
    const candidate = data?.featured_discovery;
    if (!candidate) return null;
    if (!showDismissed && dismissedIdSet.has(candidate.discovery_id)) {
      return visibleDiscoveries[0] || null;
    }
    return candidate;
  }, [data?.featured_discovery, selectedCategory, searchQuery, showDismissed, dismissedIdSet, visibleDiscoveries]);

  const feedItems = useMemo(() => {
    if (!featured) return visibleDiscoveries;
    return visibleDiscoveries.filter((d) => d.discovery_id !== featured.discovery_id);
  }, [visibleDiscoveries, featured]);

  const currentRev = health?.graph_revision || data?.graph_revision || '';
  const isEmptyGraph = !loading && !errorMsg && (entities.length === 0 || (data && data.total_count === 0));

  return (
    <div className="h-[calc(100vh-52px)] w-full flex bg-[#141413] text-[#F0EEE6] font-sans overflow-hidden">
      {/* Main Briefing Column */}
      <div className="flex-1 min-w-0 h-full overflow-y-auto px-5 md:px-7 py-6 space-y-6">
        {/* Header & Scope Controls */}
        <header className="space-y-4 border-b border-[#343430] pb-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#D97757]" />
                <h1 className="text-[22px] font-serif font-medium text-[#F0EEE6] tracking-tight">
                  Discoveries
                </h1>
                {data?.is_demo_data && (
                  <span className="px-2 py-0.5 rounded bg-[#D99B43]/15 border border-[#D99B43]/30 text-[10.5px] font-mono text-[#E3B065]">
                    Synthetic Demo Corpus
                  </span>
                )}
                {!llmStatus?.available && backendOnline && (
                  <span className="px-2 py-0.5 rounded bg-[#242422] border border-[#343430] text-[10.5px] font-mono text-[#A6A59F]">
                    Ollama offline — deterministic engine active
                  </span>
                )}
              </div>
              <p className="text-[13px] text-[#A6A59F] leading-relaxed">
                Proactive, deterministic structural findings across indexed entities, claims,
                contradictions, source dependencies, and epistemic gaps.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {currentRev && (
                <span className="px-2.5 py-1 rounded-md bg-[#1B1B19] border border-[#343430] text-[11px] font-mono text-[#A6A59F]">
                  Rev {currentRev} · {data?.total_count ?? 0} total
                </span>
              )}
              <button
                type="button"
                onClick={() => void fetchDiscoveries(true)}
                disabled={refreshing || !backendOnline}
                data-testid="refresh-discoveries-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] text-[12px] text-[#F0EEE6] disabled:opacity-40"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#D97757] ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Search, Sort & Category Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-[#7E7C75] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                data-testid="discoveries-search-input"
                placeholder="Filter discoveries by entity, relationship, or document ID…"
                className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#1B1B19] border border-[#343430] text-[12.5px] text-[#F0EEE6] placeholder-[#7E7C75] focus:outline-none focus:border-[#D97757]/60"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              {dismissedDiscoveryIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDismissed((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#1B1B19] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>{showDismissed ? 'Hide dismissed' : `Show dismissed (${dismissedDiscoveryIds.length})`}</span>
                </button>
              )}
              {showDismissed && dismissedDiscoveryIds.length > 0 && (
                <button
                  type="button"
                  onClick={restoreAllDismissedDiscoveries}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#1B1B19] border border-[#D97757]/40 text-[#D97757]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore all</span>
                </button>
              )}

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'relevance' | 'type' | 'recency')}
                data-testid="discoveries-sort-select"
                className="px-2.5 py-1.5 rounded-md bg-[#1B1B19] border border-[#343430] text-[12px] text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
              >
                <option value="relevance">Sort: Priority Relevance</option>
                <option value="type">Sort: Discovery Type</option>
                <option value="recency">Sort: Recency</option>
              </select>
            </div>
          </div>

          {/* Category Filter Chips (only showing meaningful categories or Saved/All) */}
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Discovery categories">
            {CATEGORY_TABS.map((tab) => {
              const count =
                tab.id === 'all'
                  ? data?.total_count ?? 0
                  : tab.id === 'saved'
                  ? savedDiscoveries.length
                  : data?.category_counts?.[tab.id] ?? 0;

              if (tab.id !== 'all' && tab.id !== 'saved' && count === 0 && selectedCategory !== tab.id) {
                return null;
              }

              const active = selectedCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedCategory(tab.id)}
                  data-testid={`discovery-cat-${tab.id}`}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11.5px] font-medium transition-colors ${
                    active
                      ? 'bg-[#D97757] text-[#141413] border-[#D97757]'
                      : 'bg-[#1B1B19] text-[#A6A59F] border-[#343430] hover:text-[#F0EEE6] hover:border-[#494842]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[10px] ${
                      active ? 'text-[#141413]/80' : 'text-[#7E7C75]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </header>

        {/* Partial / Truncation Notice */}
        {data && !data.analysis_complete && data.truncated_sections.length > 0 && (
          <div className="rounded-lg bg-[#242422] border border-[#D99B43]/40 px-4 py-2.5 text-[12px] text-[#E3B065] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>
              Partial analysis under bounded graph budget (capped sections:{' '}
              {data.truncated_sections.join(', ')}).
            </span>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="p-10 rounded-xl bg-[#1B1B19] border border-[#343430] flex flex-col items-center justify-center gap-2 text-[#A6A59F]">
            <Loader2 className="w-5 h-5 animate-spin text-[#D97757]" />
            <span className="text-[12.5px]">Computing deterministic discoveries across graph indexes…</span>
          </div>
        )}

        {/* Backend Offline Error */}
        {!loading && errorMsg && (
          <div
            data-testid="discoveries-offline-banner"
            className="p-6 rounded-xl bg-[#1B1B19] border border-[#D96B57]/40 space-y-3"
          >
            <div className="flex items-center gap-2 text-[#E58A78] font-medium">
              <ShieldAlert className="w-4 h-4" />
              <span>Discovery Engine Unavailable</span>
            </div>
            <p className="text-[13px] text-[#A6A59F]">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void fetchDiscoveries(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#D97757] text-[#141413] text-[12px] font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry connection</span>
            </button>
          </div>
        )}

        {/* Empty Workspace State */}
        {isEmptyGraph && (
          <div
            data-testid="discoveries-empty-state"
            className="p-8 rounded-xl bg-[#1B1B19] border border-dashed border-[#343430] text-center space-y-3"
          >
            <Waypoints className="w-7 h-7 text-[#7E7C75] mx-auto" />
            <h2 className="text-[16px] font-medium text-[#F0EEE6]">
              No discoveries yet — the knowledge graph is empty
            </h2>
            <p className="text-[13px] text-[#A6A59F] max-w-lg mx-auto">
              {documents.length > 0
                ? 'Documents are stored in Source Vault awaiting completed extraction. Ingest a source to generate structural discoveries.'
                : 'Upload and ingest documents in Source Vault or load the Synthetic Demo corpus to uncover indirect links, conflicts, bridge entities, and source dependencies.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setActiveTab('vault')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12.5px] text-[#F0EEE6]"
              >
                <Archive className="w-3.5 h-3.5 text-[#D97757]" />
                <span>Open Source Vault</span>
              </button>
              <button
                type="button"
                disabled={isSwitchingWorkspace}
                onClick={() => void loadSyntheticDemoWorkspace()}
                className="px-3.5 py-2 rounded-lg bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] text-[12.5px] font-medium disabled:opacity-50"
              >
                {isSwitchingWorkspace ? 'Loading Demo…' : 'Load Synthetic Demo'}
              </button>
            </div>
          </div>
        )}

        {/* Featured Discovery Spotlight */}
        {!loading && !errorMsg && featured && (
          <section
            aria-label="Featured Discovery"
            data-testid="featured-discovery-card"
            className="rounded-xl bg-[#1B1B19] border border-[#D97757]/45 p-5 space-y-4 shadow-lg"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-[#D97757]/20 text-[#D97757] border border-[#D97757]/40 text-[10.5px] font-mono uppercase">
                  Featured Discovery
                </span>
                <span
                  className={`px-2 py-0.5 rounded border text-[10.5px] font-mono ${
                    (TYPE_STYLE[featured.discovery_type] || TYPE_STYLE.hidden_connection).tone
                  }`}
                >
                  {(TYPE_STYLE[featured.discovery_type] || TYPE_STYLE.hidden_connection).label}
                </span>
              </div>
              <span className="text-[11px] font-mono text-[#7E7C75]">
                {featured.source_document_ids.length} source(s) · {featured.claim_ids.length} claim(s)
              </span>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <div className="xl:col-span-6 space-y-3">
                <h2
                  onClick={() => setSelectedDiscovery(featured)}
                  className="text-[19px] font-serif font-medium text-[#F0EEE6] leading-snug cursor-pointer hover:text-[#D97757] transition-colors"
                >
                  {featured.title}
                </h2>
                <p className="text-[13px] text-[#B0AEA6] leading-relaxed">{featured.description}</p>

                <div className="flex flex-wrap gap-1.5">
                  {featured.importance_factors.map((f) => (
                    <span
                      key={f}
                      className="px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[10.5px] font-mono text-[#A6A59F]"
                    >
                      {f}
                    </span>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {featured.entities_summary.slice(0, 5).map((es) => {
                    const ent = entities.find((e) => e.id === es.id) || {
                      id: es.id,
                      canonical_name: es.canonical_name,
                      type: es.type as any,
                      aliases: [],
                    };
                    return <EntityChip key={es.id} entity={ent} compact />;
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {featured.supported_actions[0] && (
                    <button
                      type="button"
                      onClick={() => handleDiscoveryAction(featured.supported_actions[0], featured)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] font-medium text-[12px]"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>{featured.supported_actions[0].label}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedDiscovery(featured)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] text-[12px] text-[#F0EEE6]"
                  >
                    <Layers className="w-3.5 h-3.5 text-[#D97757]" />
                    <span>Inspect details & evidence</span>
                  </button>
                </div>
              </div>

              <div className="xl:col-span-6">
                <DiscoveryGraphPreview
                  graph={featured.preview_graph}
                  height={230}
                  onSelectEntity={(eid) => {
                    const ent = entities.find((e) => e.id === eid);
                    if (ent) setSelectedEntity(ent);
                  }}
                  onSelectClaim={(cid) => void inspectClaimById(cid)}
                  onOpenInAtlas={(eid) =>
                    exploreInAtlas({ entityId: eid || featured.entity_ids[0] })
                  }
                />
              </div>
            </div>
          </section>
        )}

        {/* Knowledge Communities Row (when viewing All or Important Entities) */}
        {!loading &&
          !errorMsg &&
          (selectedCategory === 'all' || selectedCategory === 'important_entities') &&
          data?.communities &&
          data.communities.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Network className="w-4 h-4 text-[#5E9E7C]" />
                  <h2 className="text-[14.5px] font-medium text-[#F0EEE6]">
                    Detected Knowledge Communities ({data.communities.length})
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-[#7E7C75]">
                  Deterministic label propagation clusters
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.communities.map((comm) => (
                  <div
                    key={comm.community_id}
                    className="rounded-xl bg-[#1B1B19] border border-[#343430] p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-[14px] font-medium text-[#F0EEE6]">{comm.label}</h3>
                        <span className="text-[11px] font-mono text-[#7E7C75]">
                          {comm.member_entities.length} entities · {comm.internal_claims_count}{' '}
                          internal claims · {comm.associated_documents.length} docs
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          exploreInAtlas({
                            entityId: comm.representative_entities[0]?.id || comm.member_entities[0]?.id,
                          })
                        }
                        className="px-2.5 py-1 rounded bg-[#242422] hover:border-[#D97757] border border-[#343430] text-[11px] text-[#D97757] flex-shrink-0"
                      >
                        Explore in Atlas →
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {comm.relationship_categories.map((rel) => (
                        <span
                          key={rel}
                          className="px-1.5 py-0.5 rounded bg-[#141413] border border-[#343430] font-mono text-[10px] text-[#A6A59F]"
                        >
                          {rel}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

        {/* Discovery Feed */}
        {!loading && !errorMsg && !isEmptyGraph && (
          <section className="space-y-3" aria-label="Discoveries feed" data-testid="discoveries-feed">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-mono uppercase tracking-wider text-[#7E7C75]">
                {selectedCategory === 'saved'
                  ? `Saved Discoveries (${feedItems.length})`
                  : `Intelligence Feed (${feedItems.length})`}
              </span>
            </div>

            {feedItems.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#1B1B19] border border-[#343430] text-center text-[13px] text-[#7E7C75]">
                No discoveries match your active filters.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {feedItems.map((disc) => {
                  const st = TYPE_STYLE[disc.discovery_type] || TYPE_STYLE.hidden_connection;
                  const isSel = selectedDiscovery?.discovery_id === disc.discovery_id;
                  const isSaved = savedIdSet.has(disc.discovery_id);
                  const savedMeta =
                    selectedCategory === 'saved'
                      ? savedDiscoveries.find((s) => s.discovery.discovery_id === disc.discovery_id)
                      : null;
                  const isStale = Boolean(
                    savedMeta && currentRev && savedMeta.graphRevisionAtSave !== currentRev
                  );

                  return (
                    <article
                      key={disc.discovery_id}
                      onClick={() => setSelectedDiscovery(disc)}
                      data-testid={`discovery-card-${disc.discovery_id}`}
                      className={`rounded-xl bg-[#1B1B19] border p-4 transition-colors cursor-pointer space-y-2.5 ${
                        isSel
                          ? 'border-[#D97757]/75 ring-1 ring-[#D97757]/25'
                          : 'border-[#343430] hover:border-[#494842]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 rounded border text-[10.5px] font-mono ${st.tone}`}>
                            {st.label}
                          </span>
                          {isStale && (
                            <span className="px-2 py-0.5 rounded bg-[#D99B43]/15 border border-[#D99B43]/40 text-[10.5px] font-mono text-[#E3B065]">
                              Historical (saved at {savedMeta?.graphRevisionAtSave})
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-[#7E7C75]">
                          {disc.source_document_ids.length} source(s) ·{' '}
                          {disc.evidence_ids.length > 0 ? 'Evidence grounded' : 'Structural gap'}
                        </span>
                      </div>

                      <h3 className="text-[15px] font-medium text-[#F0EEE6] leading-snug">
                        {disc.title}
                      </h3>
                      <p className="text-[12.5px] text-[#A6A59F] leading-relaxed">
                        {disc.description}
                      </p>

                      {disc.limitations[0] && (
                        <p className="text-[11px] text-[#7E7C75] italic flex items-center gap-1.5">
                          <HelpCircle className="w-3 h-3 flex-shrink-0 text-[#E3B065]" />
                          <span>{disc.limitations[0]}</span>
                        </p>
                      )}

                      <div
                        className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#343430]/60"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          {disc.entities_summary.slice(0, 4).map((es) => (
                            <button
                              key={es.id}
                              type="button"
                              onClick={() => exploreInAtlas({ entityId: es.id })}
                              className="px-2 py-0.5 rounded bg-[#141413] hover:bg-[#242422] border border-[#343430] text-[11px] text-[#F0EEE6]"
                            >
                              {es.canonical_name}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                          {disc.supported_actions[0] && (
                            <button
                              type="button"
                              onClick={() => handleDiscoveryAction(disc.supported_actions[0], disc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#242422] hover:border-[#D97757] border border-[#343430] text-[#D97757] font-medium"
                            >
                              {disc.supported_actions[0].action_id === 'challenge_conclusion' ? (
                                <FlaskConical className="w-3 h-3" />
                              ) : (
                                <TrendingUp className="w-3 h-3" />
                              )}
                              <span>{disc.supported_actions[0].label}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedDiscovery(disc)}
                            className="px-2.5 py-1 rounded bg-[#141413] hover:bg-[#242422] border border-[#343430] text-[#F0EEE6]"
                          >
                            Inspect
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openAddToCanvasModal({
                                nodeType: 'DISCOVERY',
                                title: disc.title,
                                subtitle: disc.description,
                                referenceId: disc.discovery_id,
                                entityIds: disc.entity_ids,
                                claimIds: disc.claim_ids,
                                evidenceIds: disc.evidence_ids,
                                documentIds: disc.source_document_ids,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#141413] hover:bg-[#242422] border border-[#343430] text-[#E6E4DC]"
                            title="Add to Investigation Canvas"
                          >
                            <LayoutGrid className="w-3 h-3 text-[#D97757]" />
                            <span>Canvas</span>
                          </button>
                          {disc.discovery_type === 'knowledge_gap' && (
                            <button
                              type="button"
                              onClick={() => {
                                const task = createTaskFromDiscoveryGap(disc);
                                pushNotification({
                                  title: 'Research Task Created',
                                  message: `Converted knowledge gap into task: "${task.title}"`,
                                  tone: 'success',
                                  actionTab: 'findings',
                                  actionLabel: 'View Tasks',
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#60A5FA]/15 hover:bg-[#60A5FA]/25 border border-[#60A5FA]/35 text-[#BFDBFE]"
                            >
                              <CheckSquare className="w-3 h-3" />
                              <span>Create Task</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleSave(disc)}
                            className={`p-1.5 rounded border ${
                              isSaved
                                ? 'bg-[#D97757]/15 border-[#D97757]/40 text-[#D97757]'
                                : 'bg-[#141413] border-[#343430] text-[#7E7C75] hover:text-[#F0EEE6]'
                            }`}
                            title={isSaved ? 'Remove bookmark' : 'Save discovery'}
                          >
                            {isSaved ? (
                              <BookmarkCheck className="w-3.5 h-3.5" />
                            ) : (
                              <Bookmark className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDismiss(disc)}
                            className="p-1.5 rounded bg-[#141413] border border-[#343430] text-[#7E7C75] hover:text-[#F0EEE6]"
                            title="Dismiss discovery"
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Right Discovery Detail Inspector */}
      {selectedDiscovery && (
        <div className="w-[380px] xl:w-[430px] flex-shrink-0 h-full">
          <DiscoveryDetailInspector
            discovery={selectedDiscovery}
            entities={entities}
            isSaved={savedIdSet.has(selectedDiscovery.discovery_id)}
            onClose={() => setSelectedDiscovery(null)}
            onAction={handleDiscoveryAction}
            onInspectClaimId={(cid) => void inspectClaimById(cid)}
            onSelectEntityId={(eid) => {
              const ent = entities.find((e) => e.id === eid);
              if (ent) setSelectedEntity(ent);
            }}
            onOpenDocument={openDocumentInVault}
            onSaveToggle={handleToggleSave}
            onDismiss={handleDismiss}
          />
        </div>
      )}
    </div>
  );
};
