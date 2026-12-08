import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bookmark,
  CalendarClock,
  Compass,
  ExternalLink,
  FileText,
  FlaskConical,
  GitBranch,
  Layers,
  LayoutGrid,
  Maximize2,
  Network,
  Play,
  Route,
  ShieldAlert,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { useNoesis } from '../../context/NoesisContext';
import {
  AtlasGraphLens,
  AtlasPathResponse,
  AtlasPathResult,
  AtlasWorkspaceMode,
  Claim,
  Document,
  Entity,
  EntityComparisonResponse,
  EntityProfileResponse,
  Evidence,
  EvidenceCoverageResponse,
  KnowledgeCommunityRecord,
} from '../../types';

interface AtlasRightInspectorProps {
  mode: AtlasWorkspaceMode;
  activeLens: AtlasGraphLens;
  entities: Entity[];
  claims: Claim[];
  evidenceList: Evidence[];
  documents: Document[];
  selectedEntity: Entity | null;
  selectedClaim: Claim | null;
  coverage: EvidenceCoverageResponse | null;
  communities: KnowledgeCommunityRecord[];
  // Path Finder controlled state
  pathStartId: string;
  pathEndId: string;
  onChangePathEndpoints: (startId: string, endId: string) => void;
  pathResults: AtlasPathResponse | null;
  pathLoading: boolean;
  pathMaxHops: number;
  pathRequireEligible: boolean;
  onChangePathOptions: (opts: { maxHops?: number; requireEligible?: boolean }) => void;
  onRunPathFinder: () => void;
  onHighlightPath: (path: AtlasPathResult) => void;
  onPlayPathWalkthrough: (path: AtlasPathResult) => void;
  // Comparison controlled state
  compareEntityAId: string;
  compareEntityBId: string;
  onChangeCompareEntities: (aId: string, bId: string) => void;
  comparisonResult: EntityComparisonResponse | null;
  comparisonLoading: boolean;
  onRunComparison: () => void;
  onHighlightComparisonInGraph: (cmp: EntityComparisonResponse) => void;
  // Callbacks
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onOpenFullProfile: (entity: Entity) => void;
  onExploreNeighbourhood: (entityId: string) => void;
  onStartPathFromEntity: (entityId: string) => void;
  onStartCompareFromEntity: (entityId: string) => void;
  onOpenTimelineForEntity: (entityId: string) => void;
  onNavigateToInvestigation: (query: string) => void;
  onFocusCommunity: (comm: KnowledgeCommunityRecord) => void;
  onCloseSelection: () => void;
  savedEntityIds: string[];
  onToggleSaveEntity: (entityId: string) => void;
}

const COVERAGE_BADGE_MAP: Record<string, { className: string; desc: string }> = {
  'Multiple supporting sources': {
    className: 'bg-[#34D399]/15 border-[#34D399]/35 text-[#A7F3D0]',
    desc: 'Corroborated across two or more distinct source documents.',
  },
  'Single-source support': {
    className: 'bg-[#60A5FA]/15 border-[#60A5FA]/35 text-[#BFDBFE]',
    desc: 'Verified claims currently trace back to one source document.',
  },
  'Conflicting evidence': {
    className: 'bg-[#F43F5E]/15 border-[#F43F5E]/35 text-[#FDA4AF]',
    desc: 'Contradictory claims exist for this entity in indexed sources.',
  },
  'Insufficient evidence': {
    className: 'bg-[#E3B065]/15 border-[#E3B065]/35 text-[#FDE68A]',
    desc: 'Claims exist without sufficient verified evidence quotes.',
  },
};

export const AtlasRightInspector: React.FC<AtlasRightInspectorProps> = ({
  mode,
  activeLens,
  entities,
  claims,
  evidenceList,
  documents,
  selectedEntity,
  selectedClaim,
  coverage,
  communities,
  pathStartId,
  pathEndId,
  onChangePathEndpoints,
  pathResults,
  pathLoading,
  pathMaxHops,
  pathRequireEligible,
  onChangePathOptions,
  onRunPathFinder,
  onHighlightPath,
  onPlayPathWalkthrough,
  compareEntityAId,
  compareEntityBId,
  onChangeCompareEntities,
  comparisonResult,
  comparisonLoading,
  onRunComparison,
  onHighlightComparisonInGraph,
  onSelectEntity,
  onSelectClaim,
  onOpenFullProfile,
  onExploreNeighbourhood,
  onStartPathFromEntity,
  onStartCompareFromEntity,
  onOpenTimelineForEntity,
  onNavigateToInvestigation,
  onFocusCommunity,
  onCloseSelection,
  savedEntityIds,
  onToggleSaveEntity,
}) => {
  const { challengeInStressLab, openAddToCanvasModal } = useNoesis();
  const [entityProfile, setEntityProfile] = useState<EntityProfileResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);

  const entityMap = React.useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const docMap = React.useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);

  useEffect(() => {
    if (!selectedEntity) {
      setEntityProfile(null);
      return;
    }
    let mounted = true;
    setProfileLoading(true);
    api
      .getAtlasEntityProfile(selectedEntity.id)
      .then((res) => {
        if (mounted) setEntityProfile(res);
      })
      .catch(() => {
        if (mounted) setEntityProfile(null);
      })
      .finally(() => {
        if (mounted) setProfileLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedEntity]);

  // 1. PATH FINDER PANEL
  if (mode === 'find_path') {
    const supportedPaths = (pathResults?.paths || []).filter((p) => p.is_supported_conclusion);
    const exploratoryPaths = (pathResults?.paths || []).filter((p) => !p.is_supported_conclusion);

    const renderPathCard = (path: AtlasPathResult, idx: number, isExploratory: boolean) => {
      const hasConflict = (path.conflict_claim_ids || []).length > 0;
      return (
        <div
          key={`path_${path.path_index}_${idx}`}
          className={`p-3 rounded-lg border space-y-2.5 ${
            isExploratory
              ? 'border-[#E3B065]/35 bg-[#E3B065]/5'
              : hasConflict
              ? 'border-[#F43F5E]/35 bg-[#141413]'
              : 'border-[#343430] bg-[#141413]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="px-1.5 py-0.5 rounded bg-[#242422] text-[10px] font-mono text-[#F0EEE6]">
                {path.hop_count} hop{path.hop_count === 1 ? '' : 's'}
              </span>
              <span className="text-[11px] font-medium text-[#D6D4CC]">
                {isExploratory
                  ? 'Exploratory Link'
                  : idx === 0
                  ? 'Shortest Evidence-Supported'
                  : `Alternative #${idx}`}
              </span>
            </div>
            {hasConflict ? (
              <span className="text-[10px] text-[#F43F5E] font-mono flex items-center gap-1">
                <ShieldAlert className="w-3 h-3" />
                Conflict
              </span>
            ) : (
              <span className="text-[10px] text-[#34D399] font-mono">
                {(path.supporting_document_ids || []).length} src
              </span>
            )}
          </div>

          {/* Entity sequence */}
          <div className="flex flex-wrap items-center gap-1 text-[11px] text-[#F0EEE6]">
            {path.entity_sequence.map((ent, sIdx) => (
              <React.Fragment key={`${ent.id}_${sIdx}`}>
                <button
                  onClick={() => {
                    const full = entityMap.get(ent.id);
                    if (full) onSelectEntity(full);
                  }}
                  className="px-1.5 py-0.5 rounded bg-[#1E1E1C] border border-[#343430] hover:border-[#D97757] text-[11px]"
                >
                  {ent.canonical_name}
                </button>
                {sIdx < path.entity_sequence.length - 1 && (
                  <span className="text-[#D97757] font-mono text-[10px]">→</span>
                )}
              </React.Fragment>
            ))}
          </div>

          {/* Per-hop claim & evidence quote */}
          <div className="space-y-1.5">
            {path.segments.map((seg, hIdx) => (
              <div
                key={`${seg.claim_id}_${hIdx}`}
                className="p-2 rounded bg-[#1B1B19] border border-[#2A2A27] text-[11px] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[#D97757] text-[10px]">{seg.predicate}</span>
                  <span
                    className={`text-[9px] font-mono px-1.5 py-0.5 rounded ${
                      seg.is_eligible_positive
                        ? 'bg-[#34D399]/10 text-[#34D399]'
                        : 'bg-[#E3B065]/15 text-[#E3B065]'
                    }`}
                  >
                    {seg.is_eligible_positive ? 'verified' : 'insufficient'}
                  </span>
                </div>
                {seg.evidence_records.length > 0 ? (
                  <p className="text-[10.5px] text-[#B0AEA6] line-clamp-2 italic">
                    &ldquo;{seg.evidence_records[0].quote}&rdquo;
                  </p>
                ) : (
                  <p className="text-[10.5px] text-[#7E7C75]">
                    No exact quote attached to this hop.
                  </p>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5 pt-1">
            <button
              onClick={() => onHighlightPath(path)}
              className="flex-1 py-1.5 px-2 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#F0EEE6] transition-colors"
            >
              Highlight
            </button>
            <button
              onClick={() => onPlayPathWalkthrough(path)}
              className="flex-1 py-1.5 px-2 rounded bg-[#D97757] hover:bg-[#e18566] text-[11px] font-semibold text-[#141413] flex items-center justify-center gap-1 transition-colors"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Play Path</span>
            </button>
            <button
              onClick={() => {
                const startEnt = path.entity_sequence[0];
                const endEnt = path.entity_sequence[path.entity_sequence.length - 1];
                const startName = startEnt?.canonical_name || pathStartId;
                const endName = endEnt?.canonical_name || pathEndId;
                const plan =
                  path.structured_plan ||
                  (startEnt && path.segments.length > 0
                    ? {
                        start_entity: startEnt.id,
                        steps: path.segments.map((s) => ({
                          predicate: s.predicate,
                          direction: s.direction || 'outgoing',
                        })),
                        max_hops: Math.max(1, path.segments.length),
                        target_entity_id: endEnt?.id,
                      }
                    : null);
                if (plan && endEnt) {
                  challengeInStressLab({
                    id: `atlas_path_${Date.now()}`,
                    title: `Atlas Path: ${startName} → ${endName}`,
                    question: `How robust is the reasoning path between ${startName} and ${endName}?`,
                    plan,
                    targetEntityId: endEnt.id,
                    targetName: endName,
                    claimIds: path.segments.map((s) => s.claim_id),
                    sourceDocumentIds: path.supporting_document_ids,
                    sourceModule: 'atlas',
                  });
                } else {
                  onNavigateToInvestigation(
                    `Verify and challenge the connection between ${startName} and ${endName}`
                  );
                }
              }}
              className="py-1.5 px-2 rounded border border-[#343430] hover:border-[#D97757]/50 text-[11px] text-[#B0AEA6] hover:text-[#F0EEE6] flex items-center gap-1"
              title="Test this path in Stress Lab 2.0"
            >
              <FlaskConical className="w-3 h-3 text-[#D97757]" />
              <span>Stress Test</span>
            </button>
          </div>
        </div>
      );
    };

    return (
      <aside className="w-[360px] shrink-0 border-l border-[#343430] bg-[#181816] flex flex-col h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-[#343430] bg-[#1B1B19] flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#F0EEE6]">
            <Route className="w-4 h-4 text-[#D97757]" />
            <span>Evidence Path Finder</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2.5">
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-[#8C8A82]">
                Start Entity
              </label>
              <select
                data-testid="atlas-path-start"
                value={pathStartId}
                onChange={(e) => onChangePathEndpoints(e.target.value, pathEndId)}
                className="w-full px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[12px] text-[#F0EEE6]"
              >
                <option value="">Select starting entity...</option>
                {entities.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.canonical_name} ({ent.type})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-center">
              <button
                onClick={() => onChangePathEndpoints(pathEndId, pathStartId)}
                className="p-1 rounded-full border border-[#343430] text-[#8C8A82] hover:text-[#F0EEE6]"
                title="Swap start and destination"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-[#8C8A82]">
                Target Entity
              </label>
              <select
                data-testid="atlas-path-end"
                value={pathEndId}
                onChange={(e) => onChangePathEndpoints(pathStartId, e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[12px] text-[#F0EEE6]"
              >
                <option value="">Select target entity...</option>
                {entities.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.canonical_name} ({ent.type})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <select
                value={pathMaxHops}
                onChange={(e) => onChangePathOptions({ maxHops: Number(e.target.value) })}
                className="px-2 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[11px] text-[#F0EEE6]"
              >
                <option value={2}>Up to 2 hops</option>
                <option value={3}>Up to 3 hops</option>
                <option value={4}>Up to 4 hops</option>
              </select>
              <label className="flex items-center gap-1.5 text-[11px] text-[#B0AEA6] cursor-pointer">
                <input
                  type="checkbox"
                  checked={pathRequireEligible}
                  onChange={(e) => onChangePathOptions({ requireEligible: e.target.checked })}
                  className="accent-[#D97757]"
                />
                <span>Verified hops only</span>
              </label>
            </div>

            <button
              onClick={onRunPathFinder}
              disabled={!pathStartId || !pathEndId || pathStartId === pathEndId || pathLoading}
              className="w-full py-2 rounded-lg bg-[#D97757] hover:bg-[#e18566] disabled:opacity-40 text-[#141413] text-[12px] font-semibold transition-colors"
            >
              {pathLoading ? 'Tracing Verified Paths...' : 'Find Evidence Paths'}
            </button>
          </div>

          {pathResults && (
            <div className="space-y-3">
              {supportedPaths.length === 0 && exploratoryPaths.length === 0 ? (
                <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] text-[12px] text-[#A6A59F]">
                  {pathResults.limitations[0] || 'No connected path exists within the selected hop depth.'}
                </div>
              ) : (
                <>
                  {supportedPaths.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                        Evidence-Supported Paths ({supportedPaths.length})
                      </div>
                      {supportedPaths.map((p, idx) => renderPathCard(p, idx, false))}
                    </div>
                  )}

                  {exploratoryPaths.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[10px] uppercase tracking-wider font-semibold text-[#E3B065]">
                        Exploratory Links — Insufficient/Excluded ({exploratoryPaths.length})
                      </div>
                      {exploratoryPaths.map((p, idx) => renderPathCard(p, idx, true))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </aside>
    );
  }

  // 2. ENTITY COMPARISON PANEL
  if (mode === 'compare') {
    return (
      <aside className="w-[370px] shrink-0 border-l border-[#343430] bg-[#181816] flex flex-col h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-[#343430] bg-[#1B1B19] flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#F0EEE6]">
            <GitBranch className="w-4 h-4 text-[#D97757]" />
            <span>Compare Entities</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2.5">
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-[#D97757]">
                Entity A
              </label>
              <select
                data-testid="atlas-compare-a"
                value={compareEntityAId}
                onChange={(e) => onChangeCompareEntities(e.target.value, compareEntityBId)}
                className="w-full px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[12px] text-[#F0EEE6]"
              >
                <option value="">Select Entity A...</option>
                {entities.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.canonical_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-[#60A5FA]">
                Entity B
              </label>
              <select
                data-testid="atlas-compare-b"
                value={compareEntityBId}
                onChange={(e) => onChangeCompareEntities(compareEntityAId, e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-[#1B1B19] border border-[#343430] text-[12px] text-[#F0EEE6]"
              >
                <option value="">Select Entity B...</option>
                {entities.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.canonical_name}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={onRunComparison}
              disabled={
                !compareEntityAId ||
                !compareEntityBId ||
                compareEntityAId === compareEntityBId ||
                comparisonLoading
              }
              className="w-full py-2 rounded-lg bg-[#D97757] hover:bg-[#e18566] disabled:opacity-40 text-[#141413] text-[12px] font-semibold transition-colors"
            >
              {comparisonLoading ? 'Comparing Knowledge...' : 'Run Entity Comparison'}
            </button>
          </div>

          {comparisonResult && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-lg border border-[#D97757]/40 bg-[#141413]">
                  <div className="text-[11px] font-semibold text-[#F0EEE6] truncate">
                    {comparisonResult.entity_a.canonical_name}
                  </div>
                  <div className="text-[10px] text-[#A6A59F] mt-1 font-mono">
                    {comparisonResult.coverage_a.eligible_evidence_count} verified ·{' '}
                    {comparisonResult.coverage_a.unique_supporting_documents} src
                  </div>
                </div>
                <div className="p-2.5 rounded-lg border border-[#60A5FA]/40 bg-[#141413]">
                  <div className="text-[11px] font-semibold text-[#F0EEE6] truncate">
                    {comparisonResult.entity_b.canonical_name}
                  </div>
                  <div className="text-[10px] text-[#A6A59F] mt-1 font-mono">
                    {comparisonResult.coverage_b.eligible_evidence_count} verified ·{' '}
                    {comparisonResult.coverage_b.unique_supporting_documents} src
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#F0EEE6]">Shared Neighbourhood</span>
                  <button
                    onClick={() => onHighlightComparisonInGraph(comparisonResult)}
                    className="text-[#D97757] hover:underline"
                  >
                    Highlight in Graph
                  </button>
                </div>
                <svg viewBox="0 0 300 110" className="w-full h-24 rounded bg-[#181816] border border-[#2A2A27]">
                  <line x1="55" y1="55" x2="150" y2="55" stroke="#34D399" strokeWidth="1.5" strokeDasharray="3 2" />
                  <line x1="245" y1="55" x2="150" y2="55" stroke="#34D399" strokeWidth="1.5" strokeDasharray="3 2" />
                  <circle cx="55" cy="55" r="16" fill="#D97757" fillOpacity="0.2" stroke="#D97757" strokeWidth="2" />
                  <text x="55" y="92" textAnchor="middle" fill="#F0EEE6" fontSize="9">
                    {comparisonResult.entity_a.canonical_name.slice(0, 14)}
                  </text>
                  <circle cx="150" cy="55" r="18" fill="#34D399" fillOpacity="0.18" stroke="#34D399" strokeWidth="2" />
                  <text x="150" y="58" textAnchor="middle" fill="#A7F3D0" fontSize="10" fontWeight="bold">
                    {comparisonResult.shared_neighbors.length}
                  </text>
                  <text x="150" y="92" textAnchor="middle" fill="#A6A59F" fontSize="8">
                    Shared nodes
                  </text>
                  <circle cx="245" cy="55" r="16" fill="#60A5FA" fillOpacity="0.2" stroke="#60A5FA" strokeWidth="2" />
                  <text x="245" y="92" textAnchor="middle" fill="#F0EEE6" fontSize="9">
                    {comparisonResult.entity_b.canonical_name.slice(0, 14)}
                  </text>
                </svg>
                {comparisonResult.shared_neighbors.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {comparisonResult.shared_neighbors.slice(0, 8).map((n) => (
                      <button
                        key={n.id}
                        onClick={() => {
                          const full = entityMap.get(n.id);
                          if (full) onSelectEntity(full);
                        }}
                        className="px-1.5 py-0.5 rounded bg-[#34D399]/10 border border-[#34D399]/30 text-[10px] text-[#A7F3D0]"
                      >
                        {n.canonical_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2 text-[11px]">
                <div>
                  <span className="text-[#8C8A82]">Common Sources ({comparisonResult.common_sources.length}): </span>
                  <span className="text-[#E6E4DC]">
                    {comparisonResult.common_sources.length > 0
                      ? comparisonResult.common_sources.map((d) => d.title).join(', ')
                      : 'None'}
                  </span>
                </div>
                <div>
                  <span className="text-[#8C8A82]">Shared Temporal Scopes: </span>
                  <span className="text-[#E6E4DC]">
                    {comparisonResult.temporal_comparison.shared_scopes.length > 0
                      ? comparisonResult.temporal_comparison.shared_scopes.join(', ')
                      : 'No overlapping explicit dates'}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                  Unique to {comparisonResult.entity_a.canonical_name} ({comparisonResult.unique_to_a.length})
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1">
                  {comparisonResult.unique_to_a.slice(0, 6).map((item, i) => (
                    <div key={`ua_${i}`} className="px-2 py-1 rounded bg-[#141413] border border-[#2C2C28] text-[11px] text-[#D6D4CC]">
                      <span className="font-mono text-[#D97757] text-[10px]">{item.predicate}</span> ·{' '}
                      {item.canonical_name}
                    </div>
                  ))}
                </div>

                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82] pt-1">
                  Unique to {comparisonResult.entity_b.canonical_name} ({comparisonResult.unique_to_b.length})
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1">
                  {comparisonResult.unique_to_b.slice(0, 6).map((item, i) => (
                    <div key={`ub_${i}`} className="px-2 py-1 rounded bg-[#141413] border border-[#2C2C28] text-[11px] text-[#D6D4CC]">
                      <span className="font-mono text-[#60A5FA] text-[10px]">{item.predicate}</span> ·{' '}
                      {item.canonical_name}
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-2.5 rounded-lg border border-[#343430] bg-[#1B1B19] text-[10.5px] text-[#8C8A82]">
                {comparisonResult.limitations[0] ||
                  'Higher indexed coverage reflects current documents and does not prove real-world superiority.'}
              </div>

              <button
                onClick={() =>
                  onNavigateToInvestigation(
                    `Compare evidence and relationships between ${comparisonResult.entity_a.canonical_name} and ${comparisonResult.entity_b.canonical_name}`
                  )
                }
                className="w-full py-2 rounded-lg bg-[#242422] hover:bg-[#30302C] text-[12px] text-[#F0EEE6]"
              >
                Investigate Comparison
              </button>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // 3. COMMUNITIES MODE PANEL
  if (mode === 'communities') {
    return (
      <aside className="w-[350px] shrink-0 border-l border-[#343430] bg-[#181816] flex flex-col h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-[#343430] bg-[#1B1B19] flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#F0EEE6]">
            <Network className="w-4 h-4 text-[#D97757]" />
            <span>Knowledge Communities ({communities.length})</span>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {communities.length === 0 ? (
            <p className="text-[12px] text-[#8C8A82]">
              No graph communities detected yet. Ingest connected documents to surface structural clusters.
            </p>
          ) : (
            communities.map((comm) => (
              <div
                key={comm.community_id}
                className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#F0EEE6]">
                    {comm.label || comm.community_id}
                  </span>
                  <span className="text-[10px] font-mono text-[#A6A59F]">
                    {comm.member_entities.length} entities · {comm.internal_claims_count} internal
                  </span>
                </div>
                {comm.connecting_entities.length > 0 && (
                  <div className="text-[11px] text-[#D6D4CC]">
                    <span className="text-[#8C8A82]">Bridges: </span>
                    {comm.connecting_entities.map((c) => c.canonical_name).join(', ')}
                  </div>
                )}
                <div className="flex flex-wrap gap-1">
                  {comm.member_entities.slice(0, 6).map((me) => (
                    <button
                      key={me.id}
                      onClick={() => {
                        const full = entityMap.get(me.id);
                        if (full) onSelectEntity(full);
                      }}
                      className="px-1.5 py-0.5 rounded bg-[#1E1E1C] border border-[#2E2E2A] text-[10px] text-[#E6E4DC] hover:border-[#D97757]"
                    >
                      {me.canonical_name}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => onFocusCommunity(comm)}
                  className="w-full py-1.5 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#F0EEE6]"
                >
                  Focus Cluster on Canvas
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
    );
  }

  // 4. SELECTED ENTITY SUMMARY INSPECTOR
  if (selectedEntity) {
    const covMetrics =
      entityProfile?.coverage || coverage?.entity_coverage[selectedEntity.id];
    const covCategory = covMetrics?.coverage_category || 'Single-source support';
    const covBadge =
      COVERAGE_BADGE_MAP[covCategory] || COVERAGE_BADGE_MAP['Single-source support'];
    const isSaved = savedEntityIds.includes(selectedEntity.id);
    const localClaims = claims.filter(
      (c) => c.subject_id === selectedEntity.id || c.object_id === selectedEntity.id
    );

    return (
      <aside className="w-[360px] shrink-0 border-l border-[#343430] bg-[#181816] flex flex-col h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-[#343430] bg-[#1B1B19] flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#D97757]">
              {selectedEntity.type}
            </span>
            <h3 className="text-[15px] font-semibold text-[#F0EEE6] truncate">
              {selectedEntity.canonical_name}
            </h3>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => onToggleSaveEntity(selectedEntity.id)}
              className={`p-1.5 rounded hover:bg-[#242422] ${
                isSaved ? 'text-[#D97757]' : 'text-[#8C8A82] hover:text-[#F0EEE6]'
              }`}
              title={isSaved ? 'Saved entity' : 'Save entity'}
            >
              <Bookmark className="w-4 h-4" />
            </button>
            <button
              onClick={onCloseSelection}
              className="p-1.5 rounded text-[#8C8A82] hover:text-[#F0EEE6] hover:bg-[#242422]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="space-y-1.5">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium ${covBadge.className}`}
            >
              <span>{covCategory}</span>
            </div>
            <p className="text-[11px] text-[#8C8A82] leading-snug">{covBadge.desc}</p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2 rounded bg-[#141413] border border-[#343430]">
              <div className="text-[10px] text-[#8C8A82]">Verified</div>
              <div className="text-[15px] font-semibold text-[#F0EEE6]">
                {covMetrics?.eligible_evidence_count ?? localClaims.length}
              </div>
            </div>
            <div className="p-2 rounded bg-[#141413] border border-[#343430]">
              <div className="text-[10px] text-[#8C8A82]">Sources</div>
              <div className="text-[15px] font-semibold text-[#F0EEE6]">
                {covMetrics?.unique_supporting_documents ?? '—'}
              </div>
            </div>
            <div className="p-2 rounded bg-[#141413] border border-[#343430]">
              <div className="text-[10px] text-[#8C8A82]">Conflicts</div>
              <div className="text-[15px] font-semibold text-[#F43F5E]">
                {covMetrics?.conflicting_evidence_count ?? 0}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => onOpenFullProfile(selectedEntity)}
              className="col-span-2 py-2 px-3 rounded-lg bg-[#D97757] hover:bg-[#e18566] text-[#141413] text-[12px] font-semibold flex items-center justify-center gap-1.5"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Open Full Intelligence Profile</span>
            </button>
            <button
              onClick={() => onExploreNeighbourhood(selectedEntity.id)}
              className="py-1.5 px-2 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#F0EEE6]"
            >
              2-Hop Neighbourhood
            </button>
            <button
              onClick={() => onStartPathFromEntity(selectedEntity.id)}
              className="py-1.5 px-2 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#F0EEE6]"
            >
              Find Connection
            </button>
            <button
              onClick={() => onStartCompareFromEntity(selectedEntity.id)}
              className="py-1.5 px-2 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#F0EEE6]"
            >
              Compare Entity
            </button>
            <button
              onClick={() => onOpenTimelineForEntity(selectedEntity.id)}
              className="py-1.5 px-2 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#F0EEE6] flex items-center justify-center gap-1"
            >
              <CalendarClock className="w-3 h-3" />
              <span>Timeline</span>
            </button>
            <button
              onClick={() =>
                onNavigateToInvestigation(
                  `What verified claims, conflicts, and evidence exist for ${selectedEntity.canonical_name}?`
                )
              }
              className="col-span-2 py-1.5 px-2 rounded border border-[#343430] hover:border-[#D97757]/50 text-[11px] text-[#D97757] flex items-center justify-center gap-1"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Investigate Entity</span>
            </button>
            <button
              onClick={() =>
                openAddToCanvasModal({
                  nodeType: 'ENTITY',
                  title: selectedEntity.canonical_name,
                  subtitle: `${selectedEntity.type} · ${covCategory}`,
                  referenceId: selectedEntity.id,
                  entityIds: [selectedEntity.id],
                })
              }
              className="col-span-2 py-1.5 px-2 rounded border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[11px] text-[#F0EEE6] flex items-center justify-center gap-1"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Add to Investigation Canvas</span>
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
              Indexed Relationships ({localClaims.length})
            </div>
            {profileLoading ? (
              <div className="text-[11px] text-[#8C8A82]">Loading profile telemetry...</div>
            ) : (
              localClaims.slice(0, 8).map((clm) => {
                const isSubj = clm.subject_id === selectedEntity.id;
                const peerId = isSubj ? clm.object_id : clm.subject_id;
                const peer = entityMap.get(peerId);
                return (
                  <button
                    key={clm.id}
                    onClick={() => onSelectClaim(clm)}
                    className="w-full text-left p-2.5 rounded-lg border border-[#343430] bg-[#141413] hover:border-[#D97757]/50 space-y-1 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-mono text-[#D97757]">
                        {isSubj ? `→ ${clm.predicate}` : `← ${clm.predicate}`}
                      </span>
                      {(clm.contradiction_ids || []).length > 0 && (
                        <ShieldAlert className="w-3.5 h-3.5 text-[#F43F5E]" />
                      )}
                    </div>
                    <div className="text-[12px] text-[#F0EEE6]">
                      {peer?.canonical_name || peerId}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </aside>
    );
  }

  // 5. SELECTED CLAIM / RELATIONSHIP INSPECTOR
  if (selectedClaim) {
    const subj = entityMap.get(selectedClaim.subject_id);
    const obj = entityMap.get(selectedClaim.object_id);
    const relEvidence = evidenceList.filter((ev) => ev.claim_id === selectedClaim.id);

    return (
      <aside className="w-[360px] shrink-0 border-l border-[#343430] bg-[#181816] flex flex-col h-full overflow-hidden">
        <div className="px-4 py-3 border-b border-[#343430] bg-[#1B1B19] flex items-center justify-between">
          <div className="min-w-0">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#D97757]">
              Relationship Claim
            </span>
            <h3 className="text-[14px] font-semibold text-[#F0EEE6] truncate">
              {selectedClaim.predicate}
            </h3>
          </div>
          <button
            onClick={onCloseSelection}
            className="p-1.5 rounded text-[#8C8A82] hover:text-[#F0EEE6] hover:bg-[#242422]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
              <button
                onClick={() => subj && onSelectEntity(subj)}
                className="px-2 py-0.5 rounded bg-[#242422] text-[#F0EEE6] hover:text-[#D97757]"
              >
                {subj?.canonical_name || selectedClaim.subject_id}
              </button>
              <span className="text-[#D97757] font-mono text-[11px]">{selectedClaim.predicate}</span>
              <button
                onClick={() => obj && onSelectEntity(obj)}
                className="px-2 py-0.5 rounded bg-[#242422] text-[#F0EEE6] hover:text-[#D97757]"
              >
                {obj?.canonical_name || selectedClaim.object_id}
              </button>
            </div>
            <div className="flex flex-wrap gap-2 text-[10px] font-mono text-[#8C8A82]">
              <span>Polarity: {selectedClaim.polarity}</span>
              <span>· Modality: {selectedClaim.modality}</span>
              {selectedClaim.temporal_scope && <span>· Scope: {selectedClaim.temporal_scope}</span>}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
              Evidence Quotes ({relEvidence.length})
            </div>
            {relEvidence.length === 0 ? (
              <div className="p-3 rounded-lg border border-[#E3B065]/30 bg-[#E3B065]/10 text-[11px] text-[#FDE68A] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>No verified quotation spans linked to this claim.</span>
              </div>
            ) : (
              relEvidence.map((ev) => {
                const doc = docMap.get(ev.document_id);
                return (
                  <div
                    key={ev.id}
                    className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5"
                  >
                    <p className="text-[12px] text-[#E6E4DC] italic border-l-2 border-[#D97757] pl-2">
                      &ldquo;{ev.quote}&rdquo;
                    </p>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#7E7C75]">
                      <span className="flex items-center gap-1 truncate">
                        <FileText className="w-3 h-3" />
                        <span>{doc?.title || ev.document_id}</span>
                      </span>
                      <span>
                        [{ev.char_offset_start}..{ev.char_offset_end}]
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <button
            onClick={() =>
              onNavigateToInvestigation(
                `Verify evidence for: ${subj?.canonical_name || selectedClaim.subject_id} ${selectedClaim.predicate} ${obj?.canonical_name || selectedClaim.object_id}`
              )
            }
            className="w-full py-2 rounded-lg bg-[#D97757] hover:bg-[#e18566] text-[#141413] text-[12px] font-semibold flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Investigate Claim</span>
          </button>
          <button
            onClick={() =>
              openAddToCanvasModal({
                nodeType: 'CLAIM',
                title: `${subj?.canonical_name || selectedClaim.subject_id} ${selectedClaim.predicate} ${obj?.canonical_name || selectedClaim.object_id}`,
                subtitle: `${selectedClaim.polarity}${selectedClaim.temporal_scope ? ` · ${selectedClaim.temporal_scope}` : ''}`,
                referenceId: selectedClaim.id,
                entityIds: [selectedClaim.subject_id, selectedClaim.object_id],
                claimIds: [selectedClaim.id],
                evidenceIds: relEvidence.map((e) => e.id),
                documentIds: Array.from(new Set(relEvidence.map((e) => e.document_id))),
              })
            }
            className="w-full py-2 rounded-lg bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[#F0EEE6] text-[12px] flex items-center justify-center gap-1.5"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Add to Investigation Canvas</span>
          </button>
        </div>
      </aside>
    );
  }

  // 6. DEFAULT EXPLORE OVERVIEW
  return (
    <aside className="w-[310px] shrink-0 border-l border-[#343430] bg-[#181816] hidden xl:flex flex-col h-full overflow-hidden">
      <div className="px-4 py-3 border-b border-[#343430] bg-[#1B1B19] flex items-center gap-2 text-[13px] font-semibold text-[#F0EEE6]">
        <Layers className="w-4 h-4 text-[#D97757]" />
        <span>Atlas Lens Overview</span>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5">
          <div className="text-[11px] font-mono uppercase text-[#D97757]">
            Active Lens: {activeLens}
          </div>
          <p className="text-[12px] text-[#B0AEA6] leading-relaxed">
            Click any entity node or relationship edge on the canvas to inspect grounded source quotes, coverage tier, and reasoning actions.
          </p>
        </div>

        {coverage && (
          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8C8A82]">
              Corpus Evidence Coverage
            </div>
            <div className="space-y-1.5 text-[11px]">
              {Object.entries(coverage.category_counts || {}).map(([cat, count]) => (
                <div
                  key={cat}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#141413] border border-[#2C2C28]"
                >
                  <span className="text-[#D6D4CC]">{cat}</span>
                  <span className="font-mono text-[#F0EEE6]">{count}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
