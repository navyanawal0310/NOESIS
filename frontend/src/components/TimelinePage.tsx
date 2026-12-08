import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  Clock,
  Compass,
  FileText,
  Filter,
  GitBranch,
  Layers,
  LayoutGrid,
  Loader2,
  Network,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { EvolutionResponse, TimelineEventItem, TimelineResponse } from '../types';
import { api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';

type TimelineDisplayMode = 'feed' | 'horizontal' | 'swimlanes' | 'evolution';

const EVENT_CAT_STYLE: Record<string, string> = {
  founding: 'border-[#D97757]/50 text-[#D97757] bg-[#D97757]/12',
  development: 'border-[#5E9E7C]/50 text-[#74B091] bg-[#5E9E7C]/12',
  employment: 'border-[#6B8AFD]/50 text-[#8FA4E8] bg-[#6B8AFD]/12',
  acquisition: 'border-[#D99B43]/50 text-[#E3B065] bg-[#D99B43]/12',
  publication: 'border-[#A35D6A]/50 text-[#B87481] bg-[#A35D6A]/12',
  funding: 'border-[#4B93A6]/50 text-[#62A4B5] bg-[#4B93A6]/12',
  collaboration: 'border-[#6B8AFD]/50 text-[#8FA4E8] bg-[#6B8AFD]/12',
  general: 'border-[#343430] text-[#A6A59F] bg-[#242422]',
};

interface TimelinePageProps {
  embeddedEntityId?: string;
}

export const TimelinePage: React.FC<TimelinePageProps> = ({ embeddedEntityId }) => {
  const {
    entities,
    documents,
    health,
    backendOnline,
    activeWorkspaceId,
    lastRefreshTimestamp,
    inspectClaimById,
    exploreInAtlas,
    openDocumentInVault,
    launchInvestigation,
    loadSyntheticDemoWorkspace,
    isSwitchingWorkspace,
    setActiveTab,
    openAddToCanvasModal,
  } = useNoesis();

  const initialEntityFilter = useMemo(() => {
    if (embeddedEntityId) return embeddedEntityId;
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('entity') || '';
    }
    return '';
  }, [embeddedEntityId]);

  const [displayMode, setDisplayMode] = useState<TimelineDisplayMode>('feed');
  const [data, setData] = useState<TimelineResponse | null>(null);
  const [evolution, setEvolution] = useState<EvolutionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [yearFrom, setYearFrom] = useState<string>('');
  const [yearTo, setYearTo] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('');
  const [entityFilter, setEntityFilter] = useState<string>(initialEntityFilter);
  const [showUndated, setShowUndated] = useState<boolean>(true);
  const [selectedEvent, setSelectedEvent] = useState<TimelineEventItem | null>(null);

  const fetchTimeline = useCallback(async () => {
    if (!backendOnline) {
      setErrorMsg('Backend service is unavailable.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const [tlRes, evoRes] = await Promise.all([
        api.getAtlasTimeline({
          year_from: /^\d{4}$/.test(yearFrom) ? Number(yearFrom) : undefined,
          year_to: /^\d{4}$/.test(yearTo) ? Number(yearTo) : undefined,
          include_undated: showUndated,
          document_id: sourceFilter || undefined,
          entity_id: entityFilter || undefined,
        }),
        api.getAtlasEvolution().catch(() => null),
      ]);
      setData(tlRes);
      setEvolution(evoRes);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load timeline events.');
    } finally {
      setLoading(false);
    }
  }, [backendOnline, yearFrom, yearTo, showUndated, sourceFilter, entityFilter]);

  useEffect(() => {
    void fetchTimeline();
  }, [fetchTimeline, health?.graph_revision, lastRefreshTimestamp, activeWorkspaceId]);

  const filteredDatedEvents = useMemo(() => {
    const list = data?.events || [];
    if (categoryFilter === 'ALL') return list;
    return list.filter((e) => e.category === categoryFilter);
  }, [data?.events, categoryFilter]);

  const filteredUndatedEvents = useMemo(() => {
    const list = data?.undated_events || [];
    if (categoryFilter === 'ALL') return list;
    return list.filter((e) => e.category === categoryFilter);
  }, [data?.undated_events, categoryFilter]);

  // Group events into entity swimlanes cleanly
  const entitySwimlanes = useMemo(() => {
    const map = new Map<string, { id: string; name: string; type: string; events: TimelineEventItem[] }>();
    filteredDatedEvents.forEach((ev) => {
      ev.entities.forEach((ent) => {
        const lane = map.get(ent.id) || { id: ent.id, name: ent.canonical_name, type: ent.type, events: [] };
        lane.events.push(ev);
        map.set(ent.id, lane);
      });
    });
    return Array.from(map.values()).sort((a, b) => b.events.length - a.events.length);
  }, [filteredDatedEvents]);

  const yearsColumns = useMemo(() => {
    const set = new Set<number>();
    filteredDatedEvents.forEach((e) => {
      if (e.start_year) set.add(e.start_year);
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [filteredDatedEvents]);

  return (
    <div className="h-[calc(100vh-52px)] w-full flex bg-[#141413] text-[#F0EEE6] font-sans overflow-hidden" data-testid="timeline-page">
      <div className="flex-1 min-w-0 h-full overflow-y-auto px-5 md:px-7 py-5 space-y-5">
        {/* Header & Mode Tabs */}
        <header className="space-y-3 border-b border-[#343430] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#D97757]" />
                <h1 className="text-[20px] font-serif font-medium text-[#F0EEE6]">
                  Intelligence Timeline
                </h1>
                {data && (
                  <span className="px-2 py-0.5 rounded bg-[#1B1B19] border border-[#343430] font-mono text-[10.5px] text-[#A6A59F]">
                    {filteredDatedEvents.length} dated · {filteredUndatedEvents.length} undated
                  </span>
                )}
              </div>
              <p className="text-[12.5px] text-[#A6A59F] mt-0.5">
                Distinguishes verified claim event dates, date intervals, ongoing states, source publication dates, and undated assertions.
              </p>
            </div>

            <div className="flex items-center p-0.5 rounded-lg bg-[#1B1B19] border border-[#343430] text-[11.5px]">
              {(
                [
                  { id: 'feed', label: 'Chronological' },
                  { id: 'horizontal', label: 'Horizontal' },
                  { id: 'swimlanes', label: 'Entity Swimlanes' },
                  { id: 'evolution', label: 'Knowledge Evolution' },
                ] as Array<{ id: TimelineDisplayMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDisplayMode(m.id)}
                  data-testid={`timeline-mode-${m.id}`}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                    displayMode === m.id
                      ? 'bg-[#242422] text-[#F0EEE6] shadow-sm border border-[#D97757]/40'
                      : 'text-[#A6A59F] hover:text-[#F0EEE6]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Filter Strip */}
          <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
            <div className="flex items-center gap-1.5 bg-[#1B1B19] border border-[#343430] rounded-lg px-2.5 py-1">
              <Filter className="w-3.5 h-3.5 text-[#D97757]" />
              <input
                type="text"
                maxLength={4}
                value={yearFrom}
                onChange={(e) => setYearFrom(e.target.value.replace(/\D/g, ''))}
                placeholder="From Yr"
                className="w-16 bg-transparent font-mono text-[#F0EEE6] placeholder-[#7E7C75] focus:outline-none"
              />
              <span className="text-[#7E7C75]">–</span>
              <input
                type="text"
                maxLength={4}
                value={yearTo}
                onChange={(e) => setYearTo(e.target.value.replace(/\D/g, ''))}
                placeholder="To Yr"
                className="w-14 bg-transparent font-mono text-[#F0EEE6] placeholder-[#7E7C75] focus:outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[#1B1B19] border border-[#343430] text-[#F0EEE6]"
            >
              <option value="ALL">All Event Categories</option>
              <option value="founding">Founding events</option>
              <option value="development">Technology development</option>
              <option value="employment">Employment periods</option>
              <option value="acquisition">Acquisitions</option>
              <option value="publication">Publications</option>
              <option value="funding">Funding events</option>
              <option value="collaboration">Collaborations</option>
            </select>

            <select
              value={entityFilter}
              onChange={(e) => setEntityFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[#1B1B19] border border-[#343430] text-[#F0EEE6] max-w-[200px]"
            >
              <option value="">All Entities</option>
              {entities.map((ent) => (
                <option key={ent.id} value={ent.id}>
                  {ent.canonical_name}
                </option>
              ))}
            </select>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[#1B1B19] border border-[#343430] text-[#F0EEE6] max-w-[180px]"
            >
              <option value="">All Sources</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.id} · {d.title}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1B1B19] border border-[#343430] cursor-pointer text-[#A6A59F]">
              <input
                type="checkbox"
                checked={showUndated}
                onChange={(e) => setShowUndated(e.target.checked)}
                className="rounded bg-[#141413] border-[#343430] text-[#D97757] focus:ring-0"
              />
              <span>Show undated claims</span>
            </label>

            <button
              type="button"
              onClick={() => {
                setYearFrom('');
                setYearTo('');
                setCategoryFilter('ALL');
                setSourceFilter('');
                setEntityFilter('');
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]"
            >
              Reset
            </button>
          </div>
        </header>

        {loading && (
          <div className="p-8 rounded-xl bg-[#1B1B19] border border-[#343430] flex items-center justify-center gap-2 text-[#A6A59F]">
            <Loader2 className="w-4 h-4 animate-spin text-[#D97757]" />
            <span>Building chronological graph horizon…</span>
          </div>
        )}

        {!loading && errorMsg && (
          <div className="p-6 rounded-xl bg-[#1B1B19] border border-[#D96B57]/40 space-y-2">
            <div className="flex items-center gap-2 text-[#E58A78] font-medium">
              <ShieldAlert className="w-4 h-4" />
              <span>Timeline Unavailable</span>
            </div>
            <p className="text-[12.5px] text-[#A6A59F]">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void fetchTimeline()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#D97757] text-[#141413] text-[12px] font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {!loading && !errorMsg && entities.length === 0 && (
          <div className="p-8 rounded-xl bg-[#1B1B19] border border-dashed border-[#343430] text-center space-y-3">
            <Clock className="w-7 h-7 text-[#7E7C75] mx-auto" />
            <h2 className="text-[15.5px] font-medium text-[#F0EEE6]">No indexed timeline events yet</h2>
            <p className="text-[12.5px] text-[#A6A59F]">
              Ingest documents in Source Vault or load the Synthetic Demo corpus to explore dated and undated claims.
            </p>
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('vault')}
                className="px-3.5 py-1.5 rounded-lg bg-[#242422] border border-[#343430] text-[12px]"
              >
                <Archive className="w-3.5 h-3.5 inline mr-1.5 text-[#D97757]" />
                Source Vault
              </button>
              <button
                type="button"
                disabled={isSwitchingWorkspace}
                onClick={() => void loadSyntheticDemoWorkspace()}
                className="px-3.5 py-1.5 rounded-lg bg-[#D97757] text-[#141413] text-[12px] font-medium"
              >
                Load Synthetic Demo
              </button>
            </div>
          </div>
        )}

        {/* Mode 1: Chronological Feed */}
        {!loading && !errorMsg && displayMode === 'feed' && (
          <div className="space-y-6">
            <div className="relative pl-6 border-l-2 border-[#343430] space-y-4">
              {filteredDatedEvents.length === 0 ? (
                <p className="text-[12.5px] text-[#7E7C75] italic">
                  No dated claims or publication dates match your current filters.
                </p>
              ) : (
                filteredDatedEvents.map((ev) => (
                  <div
                    key={ev.event_id}
                    onClick={() => setSelectedEvent(ev)}
                    className={`relative p-4 rounded-xl bg-[#1B1B19] border transition-colors cursor-pointer space-y-2 ${
                      selectedEvent?.event_id === ev.event_id
                        ? 'border-[#D97757]/75'
                        : 'border-[#343430] hover:border-[#494842]'
                    }`}
                  >
                    <div className="absolute -left-[31px] top-5 w-3 h-3 rounded-full bg-[#1B1B19] border-2 border-[#D97757]" />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-[#4B93A6]/15 border border-[#4B93A6]/40 text-[#62A4B5]">
                          {ev.raw_date || ev.start_year}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#141413] border border-[#343430] text-[#A6A59F] uppercase">
                          {ev.date_kind.replace(/_/g, ' ')}
                        </span>
                        <span className={`px-2 py-0.5 rounded border uppercase ${EVENT_CAT_STYLE[ev.category] || EVENT_CAT_STYLE.general}`}>
                          {ev.category}
                        </span>
                        {ev.is_disputed && (
                          <span className="px-2 py-0.5 rounded bg-[#D96B57]/15 border border-[#D96B57]/40 text-[#E58A78]">
                            Disputed
                          </span>
                        )}
                      </div>
                      <span className="text-[#7E7C75]">
                        {ev.event_source === 'document_publication' ? 'Document date' : 'Claim event'}
                      </span>
                    </div>
                    <h3 className="text-[14px] font-medium text-[#F0EEE6]">{ev.title}</h3>
                    {ev.quotes[0] && (
                      <p className="text-[12px] italic text-[#A6A59F] line-clamp-2">"{ev.quotes[0]}"</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]" onClick={(e) => e.stopPropagation()}>
                      {ev.claim_id && (
                        <button
                          type="button"
                          onClick={() => void inspectClaimById(ev.claim_id!)}
                          className="text-[#D97757] hover:underline font-mono"
                        >
                          Inspect evidence →
                        </button>
                      )}
                      {ev.entities[0] && (
                        <button
                          type="button"
                          onClick={() => exploreInAtlas({ entityId: ev.entities[0].id })}
                          className="text-[#A6A59F] hover:text-[#F0EEE6] font-mono"
                        >
                          Open in Atlas
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {showUndated && filteredUndatedEvents.length > 0 && (
              <section className="space-y-3 pt-2 border-t border-[#343430]">
                <div className="flex items-center gap-2 text-[#E3B065] text-[12px] font-mono uppercase">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Undated Claims ({filteredUndatedEvents.length} without explicit date metadata)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {filteredUndatedEvents.slice(0, 18).map((ev) => (
                    <div
                      key={ev.event_id}
                      onClick={() => setSelectedEvent(ev)}
                      className="p-3 rounded-lg bg-[#1B1B19] border border-[#343430] hover:border-[#D97757]/50 cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#7E7C75]">
                        <span>UNDATED · {ev.category.toUpperCase()}</span>
                        <span>{ev.document_ids.join(', ')}</span>
                      </div>
                      <div className="text-[12.5px] font-medium text-[#F0EEE6]">{ev.title}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* Mode 2: Horizontal Timeline Strip */}
        {!loading && !errorMsg && displayMode === 'horizontal' && (
          <div className="space-y-4">
            <div className="overflow-x-auto pb-4">
              <div className="flex gap-4 min-w-max">
                {yearsColumns.map((yr) => {
                  const items = filteredDatedEvents.filter((e) => e.start_year === yr);
                  return (
                    <div
                      key={yr}
                      className="w-72 flex-shrink-0 rounded-xl bg-[#1B1B19] border border-[#343430] p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-[#343430] pb-2">
                        <span className="font-mono text-[14px] font-semibold text-[#D97757]">
                          {yr}
                        </span>
                        <span className="font-mono text-[10.5px] text-[#7E7C75]">
                          {items.length} event(s)
                        </span>
                      </div>
                      <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
                        {items.map((ev) => (
                          <div
                            key={ev.event_id}
                            onClick={() => setSelectedEvent(ev)}
                            className="p-2.5 rounded-lg bg-[#141413] border border-[#343430] hover:border-[#D97757] cursor-pointer space-y-1"
                          >
                            <div className="text-[10px] font-mono text-[#62A4B5]">
                              {ev.raw_date || yr} · {ev.date_kind}
                            </div>
                            <div className="text-[12px] font-medium text-[#F0EEE6]">{ev.title}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Mode 3: Entity Swimlanes */}
        {!loading && !errorMsg && displayMode === 'swimlanes' && (
          <div className="space-y-3">
            {entitySwimlanes.map((lane) => (
              <div
                key={lane.id}
                className="rounded-xl bg-[#1B1B19] border border-[#343430] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[13.5px] font-medium text-[#F0EEE6]">{lane.name}</span>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[#A6A59F]">
                      {lane.type}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => exploreInAtlas({ entityId: lane.id })}
                    className="text-[11px] font-mono text-[#D97757] hover:underline"
                  >
                    Focus in Atlas →
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {lane.events.map((ev) => (
                    <button
                      key={`${lane.id}_${ev.event_id}`}
                      type="button"
                      onClick={() => setSelectedEvent(ev)}
                      className="px-3 py-1.5 rounded-lg bg-[#141413] hover:bg-[#242422] border border-[#343430] hover:border-[#D97757]/50 text-left space-y-0.5"
                    >
                      <div className="font-mono text-[10px] text-[#62A4B5]">
                        {ev.raw_date || ev.start_year}
                      </div>
                      <div className="text-[11.5px] text-[#F0EEE6]">{ev.title}</div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Mode 4: Knowledge Evolution (In-Session Revision History) */}
        {!loading && !errorMsg && displayMode === 'evolution' && evolution && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#1B1B19] border border-[#343430] space-y-2">
              <div className="flex items-center gap-2 text-[#D97757] text-[12px] font-mono uppercase">
                <GitBranch className="w-4 h-4" />
                <span>In-Session Graph Revision Tracker</span>
              </div>
              <p className="text-[12.5px] text-[#A6A59F]">
                Current revision: <span className="font-mono text-[#F0EEE6]">{evolution.current_revision}</span> · Baseline:{' '}
                <span className="font-mono text-[#F0EEE6]">{evolution.baseline_revision}</span>
              </p>
              <p className="text-[11px] text-[#7E7C75] italic">{evolution.limitations[0]}</p>
            </div>

            {evolution.is_initial_baseline ? (
              <div className="p-6 rounded-xl bg-[#1B1B19] border border-dashed border-[#343430] text-[12.5px] text-[#A6A59F]">
                Baseline snapshot recorded. Subsequent document uploads, claim additions, or contradiction detections in this session will display measured structural diffs here without fabricating prior history.
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-[#1B1B19] border border-[#5E9E7C]/40 space-y-3">
                <div className="font-mono text-[12px] text-[#74B091]">
                  Latest Delta ({evolution.latest_delta.from_revision} → {evolution.latest_delta.to_revision})
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                  <div className="p-2 rounded bg-[#141413] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px]">New Entities</span>
                    <span className="text-[#F0EEE6]">{evolution.latest_delta.new_entities?.length || 0}</span>
                  </div>
                  <div className="p-2 rounded bg-[#141413] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px]">New Claims</span>
                    <span className="text-[#F0EEE6]">{evolution.latest_delta.new_claims?.length || 0}</span>
                  </div>
                  <div className="p-2 rounded bg-[#141413] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px]">New Evidence</span>
                    <span className="text-[#F0EEE6]">{evolution.latest_delta.new_evidence_count || 0}</span>
                  </div>
                  <div className="p-2 rounded bg-[#141413] border border-[#343430]">
                    <span className="text-[#7E7C75] block text-[9.5px]">Conflict Delta</span>
                    <span className="text-[#E58A78]">{evolution.latest_delta.conflict_delta || 0}</span>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase text-[#7E7C75] block">
                Recorded Session Snapshots ({evolution.history_snapshots.length})
              </span>
              {evolution.history_snapshots.map((snap, idx) => (
                <div
                  key={`${snap.revision}_${idx}`}
                  className="p-3 rounded-lg bg-[#1B1B19] border border-[#343430] flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-mono"
                >
                  <span className="text-[#D97757]">{snap.revision}</span>
                  <span className="text-[#A6A59F]">
                    {snap.counts.entities} entities · {snap.counts.claims} claims · {snap.counts.evidence} quotes · {snap.counts.documents} docs
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {data?.limitations[0] && (
          <p className="text-[11px] text-[#7E7C75] italic pt-2 border-t border-[#343430]">
            {data.limitations[0]}
          </p>
        )}
      </div>

      {/* Selected Event Inspector Sidebar */}
      {selectedEvent && (
        <aside className="w-[340px] flex-shrink-0 border-l border-[#343430] bg-[#1B1B19] p-4 flex flex-col justify-between overflow-y-auto space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-[#343430] pb-2">
              <span className="text-[10.5px] font-mono uppercase text-[#D97757]">Event Details</span>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="text-[11px] text-[#7E7C75] hover:text-[#F0EEE6]"
              >
                Close
              </button>
            </div>
            <h3 className="text-[14.5px] font-medium text-[#F0EEE6]">{selectedEvent.title}</h3>
            <div className="text-[11px] font-mono text-[#62A4B5]">
              Date: {selectedEvent.raw_date || 'Undated'} ({selectedEvent.date_kind})
            </div>
            {selectedEvent.quotes.map((q, i) => (
              <blockquote
                key={i}
                className="p-2.5 rounded-lg bg-[#141413] border-l-2 border-l-[#D97757] text-[12px] italic text-[#F0EEE6]"
              >
                "{q}"
              </blockquote>
            ))}
            {selectedEvent.document_ids.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedEvent.document_ids.map((did) => (
                  <button
                    key={did}
                    type="button"
                    onClick={() => openDocumentInVault(did)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#141413] border border-[#343430] text-[11px] font-mono text-[#D97757]"
                  >
                    <FileText className="w-3 h-3" />
                    {did}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5 pt-3 border-t border-[#343430] text-[12px]">
            {selectedEvent.claim_id && (
              <button
                type="button"
                onClick={() => void inspectClaimById(selectedEvent.claim_id!)}
                className="w-full py-1.5 rounded bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] flex items-center justify-center gap-1.5"
              >
                <Layers className="w-3.5 h-3.5 text-[#D97757]" />
                Inspect Evidence
              </button>
            )}
            {selectedEvent.entities[0] && (
              <button
                type="button"
                onClick={() => exploreInAtlas({ entityId: selectedEvent.entities[0].id })}
                className="w-full py-1.5 rounded bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] flex items-center justify-center gap-1.5"
              >
                <Network className="w-3.5 h-3.5 text-[#5E9E7C]" />
                Explore in Atlas
              </button>
            )}
            <button
              type="button"
              onClick={() => launchInvestigation(selectedEvent.title, { autoExecute: true })}
              className="w-full py-1.5 rounded bg-[#D97757] text-[#141413] font-medium flex items-center justify-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5" />
              Investigate Event
            </button>
            <button
              type="button"
              onClick={() =>
                openAddToCanvasModal({
                  nodeType: selectedEvent.claim_id ? 'CLAIM' : 'FINDING',
                  title: selectedEvent.title,
                  subtitle: `${selectedEvent.raw_date || 'Undated'} · ${selectedEvent.date_kind}`,
                  referenceId: selectedEvent.claim_id || selectedEvent.event_id,
                  entityIds: selectedEvent.entities.map((e) => e.id),
                  claimIds: selectedEvent.claim_id ? [selectedEvent.claim_id] : [],
                  documentIds: selectedEvent.document_ids,
                })
              }
              className="w-full py-1.5 rounded bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] flex items-center justify-center gap-1.5"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
              Add to Investigation Canvas
            </button>
          </div>
        </aside>
      )}
    </div>
  );
};
