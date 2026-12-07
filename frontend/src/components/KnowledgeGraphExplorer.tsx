import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cytoscape from 'cytoscape';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CalendarClock,
  ChevronDown,
  Crosshair,
  Download,
  GitBranch,
  Grid3X3,
  Layers,
  Maximize2,
  MousePointer,
  Network,
  Pause,
  Play,
  Route,
  Search,
  SkipBack,
  SkipForward,
  Table2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AtlasAdvancedFilterState,
  AtlasBookmark,
  AtlasGraphLens,
  AtlasPathResponse,
  AtlasPathResult,
  AtlasWorkspaceMode,
  Claim,
  Document,
  Entity,
  EntityComparisonResponse,
  Evidence,
  EvidenceCoverageResponse,
  KnowledgeCommunityRecord,
} from '../types';
import { api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';
import {
  createDefaultAtlasFilters,
  useAtlasBookmarks,
} from '../hooks/useAtlasBookmarks';
import { AtlasLeftFilterPanel } from './atlas/AtlasLeftFilterPanel';
import { AtlasRightInspector } from './atlas/AtlasRightInspector';
import { AtlasMatrixView } from './atlas/AtlasMatrixView';
import { AtlasTableView } from './atlas/AtlasTableView';
import { AtlasTimelineView } from './atlas/AtlasTimelineView';
import { GraphMinimap } from './investigation/GraphMinimap';
import { GraphCameraController } from './investigation/GraphCameraController';
import {
  GRAPH_LAYOUTS,
  TYPE_COLORS,
  getAtlasCytoscapeStyles,
} from './graph/graphCommon';

interface KnowledgeGraphExplorerProps {
  entities?: Entity[];
  claims?: Claim[];
  evidence?: Evidence[];
  documents?: Document[];
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  onNavigateToInvestigation?: (q?: string) => void;
  lastRefreshTimestamp?: number;
}

const MODE_OPTIONS: Array<{
  id: AtlasWorkspaceMode;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'explore', label: 'Explore', icon: Network },
  { id: 'find_path', label: 'Find Path', icon: Route },
  { id: 'compare', label: 'Compare', icon: GitBranch },
  { id: 'communities', label: 'Communities', icon: Layers },
  { id: 'timeline', label: 'Timeline', icon: CalendarClock },
  { id: 'matrix', label: 'Matrix', icon: Grid3X3 },
];

const LENS_OPTIONS: Array<{
  id: AtlasGraphLens;
  label: string;
  description: string;
}> = [
  { id: 'semantic', label: 'Semantic', description: 'Entity types and grounded relationships' },
  { id: 'evidence', label: 'Evidence', description: 'Reified Claim and Quotation verification structure' },
  { id: 'communities', label: 'Communities', description: 'Detected structural clusters and bridge nodes' },
  { id: 'conflicts', label: 'Conflicts', description: 'Contradictory claim edges highlighted' },
  { id: 'temporal', label: 'Temporal', description: 'Dated claims and chronological structure emphasized' },
  { id: 'dependencies', label: 'Dependencies', description: 'Single-source vs multi-source claim support' },
  { id: 'coverage', label: 'Coverage', description: 'Measured evidence availability per entity' },
];

const COMMUNITY_PALETTE = ['#D97757', '#60A5FA', '#34D399', '#A78BFA', '#F59E0B', '#F472B6'];

const CATEGORY_TO_STATUS: Record<string, string> = {
  'Multiple supporting sources': 'multiple_sources',
  'Single-source support': 'single_source',
  'Conflicting evidence': 'conflicting',
  'Insufficient evidence': 'insufficient',
};

export const KnowledgeGraphExplorer: React.FC<KnowledgeGraphExplorerProps> = ({
  entities: propEntities,
  claims: propClaims,
  evidence: propEvidence,
  documents: propDocuments,
  onSelectEntity,
  onSelectClaim,
  onSelectDocument,
  onNavigateToInvestigation,
  lastRefreshTimestamp,
}) => {
  const {
    activeWorkspaceId,
    health,
    preferences,
    savedEntityIds,
    toggleSaveEntity,
    openTimelineForEntity,
  } = useNoesis();

  const reducedMotion = useMemo(() => {
    if (preferences.reducedMotion === 'reduce') return true;
    if (preferences.reducedMotion === 'no-preference') return false;
    return (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }, [preferences.reducedMotion]);

  // Core data
  const [entitiesList, setEntitiesList] = useState<Entity[]>(propEntities || []);
  const [claimsList, setClaimsList] = useState<Claim[]>(propClaims || []);
  const [evidenceList, setEvidenceList] = useState<Evidence[]>(propEvidence || []);
  const [documentsList, setDocumentsList] = useState<Document[]>(propDocuments || []);
  const [coverage, setCoverage] = useState<EvidenceCoverageResponse | null>(null);
  const [communities, setCommunities] = useState<KnowledgeCommunityRecord[]>([]);

  // Workspace Mode, Lens, Table Overlay & Layout
  const [mode, setMode] = useState<AtlasWorkspaceMode>('explore');
  const [activeLens, setActiveLens] = useState<AtlasGraphLens>('semantic');
  const [showTableOverlay, setShowTableOverlay] = useState<boolean>(false);
  const [layoutMode, setLayoutMode] = useState<keyof typeof GRAPH_LAYOUTS>('cose');
  const [semanticDensity, setSemanticDensity] = useState<'overview' | 'exploration' | 'inspection'>('exploration');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Left Filter / Bookmarks panel
  const [leftPanelOpen, setLeftPanelOpen] = useState<boolean>(false);
  const [leftPanelTab, setLeftPanelTab] = useState<'filters' | 'bookmarks'>('filters');
  const [filters, setFilters] = useState<AtlasAdvancedFilterState>(() => createDefaultAtlasFilters());
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);

  // Bookmarks
  const { bookmarks, saveBookmark, renameBookmark, deleteBookmark, isBookmarkStale } =
    useAtlasBookmarks(activeWorkspaceId || 'default', health?.graph_revision || '');

  // Cytoscape Refs
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const cameraRef = useRef<GraphCameraController>(new GraphCameraController());
  const [cyInstance, setCyInstance] = useState<cytoscape.Core | null>(null);

  // Selection & Exploration History
  const [inspectorEntity, setInspectorEntity] = useState<Entity | null>(null);
  const [inspectorClaim, setInspectorClaim] = useState<Claim | null>(null);
  const [entityHistory, setEntityHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);

  // Path Finder & Walkthrough
  const [pathStartId, setPathStartId] = useState<string>('');
  const [pathEndId, setPathEndId] = useState<string>('');
  const [pathMaxHops, setPathMaxHops] = useState<number>(3);
  const [pathRequireEligible, setPathRequireEligible] = useState<boolean>(true);
  const [pathResults, setPathResults] = useState<AtlasPathResponse | null>(null);
  const [pathLoading, setPathLoading] = useState<boolean>(false);
  const [activeWalkthroughPath, setActiveWalkthroughPath] = useState<AtlasPathResult | null>(null);
  const [walkthroughStep, setWalkthroughStep] = useState<number>(0);
  const [walkthroughPlaying, setWalkthroughPlaying] = useState<boolean>(false);

  // Entity Comparison
  const [compareEntityAId, setCompareEntityAId] = useState<string>('');
  const [compareEntityBId, setCompareEntityBId] = useState<string>('');
  const [comparisonResult, setComparisonResult] = useState<EntityComparisonResponse | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState<boolean>(false);

  // Sync Data
  useEffect(() => {
    if (propEntities && propClaims && propEvidence && propDocuments) {
      setEntitiesList(propEntities);
      setClaimsList(propClaims);
      setEvidenceList(propEvidence);
      setDocumentsList(propDocuments);
    } else {
      let active = true;
      Promise.all([
        api.getEntities(),
        api.getClaims(),
        api.getAllEvidence(),
        api.getDocuments(),
      ])
        .then(([e, c, ev, d]) => {
          if (active) {
            setEntitiesList(e);
            setClaimsList(c);
            setEvidenceList(ev);
            setDocumentsList(d);
          }
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }
  }, [propEntities, propClaims, propEvidence, propDocuments, lastRefreshTimestamp]);

  // Fetch Backend Coverage & Communities
  useEffect(() => {
    let active = true;
    Promise.allSettled([api.getAtlasCoverage(), api.getDiscoveryCommunities()]).then(([covRes, commRes]) => {
      if (!active) return;
      if (covRes.status === 'fulfilled') setCoverage(covRes.value);
      else setCoverage(null);
      if (commRes.status === 'fulfilled') setCommunities(commRes.value.communities || []);
      else setCommunities([]);
    });
    return () => {
      active = false;
    };
  }, [lastRefreshTimestamp, activeWorkspaceId, claimsList.length]);

  const entityMap = useMemo(() => new Map(entitiesList.map((e) => [e.id, e])), [entitiesList]);
  const evidenceByClaim = useMemo(() => {
    const map = new Map<string, Evidence[]>();
    evidenceList.forEach((ev) => {
      const arr = map.get(ev.claim_id) || [];
      arr.push(ev);
      map.set(ev.claim_id, arr);
    });
    return map;
  }, [evidenceList]);

  const entityCommunityMap = useMemo(() => {
    const map = new Map<string, { color: string; isBridge: boolean }>();
    communities.forEach((comm, idx) => {
      const color = COMMUNITY_PALETTE[idx % COMMUNITY_PALETTE.length];
      const bridgeSet = new Set(comm.connecting_entities.map((c) => c.id));
      comm.member_entities.forEach((me) => {
        map.set(me.id, { color, isBridge: bridgeSet.has(me.id) });
      });
    });
    return map;
  }, [communities]);

  const availablePredicates = useMemo(
    () => Array.from(new Set(claimsList.map((c) => c.predicate).filter(Boolean))).sort(),
    [claimsList]
  );

  const yearBounds = useMemo(() => {
    const years: number[] = [];
    claimsList.forEach((c) => {
      const m = c.temporal_scope?.match(/\b(19|20)\d{2}\b/);
      if (m) years.push(Number(m[0]));
    });
    documentsList.forEach((d) => {
      const m = d.publication_date?.match(/\b(19|20)\d{2}\b/);
      if (m) years.push(Number(m[0]));
    });
    if (years.length === 0) return { min: 2015, max: 2026 };
    return { min: Math.min(...years), max: Math.max(...years) };
  }, [claimsList, documentsList]);

  // URL Parameter Deep Linking & Cross-Module Handoffs
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const modeParam = params.get('mode') as AtlasWorkspaceMode | null;
    const atlasView = params.get('atlas_view');
    if (modeParam && MODE_OPTIONS.some((m) => m.id === modeParam)) {
      setMode(modeParam);
    } else if (atlasView === 'timeline') {
      setMode('timeline');
    } else if (atlasView === 'table') {
      setMode('explore');
      setShowTableOverlay(true);
    }
    const lensParam = params.get('lens') as AtlasGraphLens | null;
    if (lensParam && LENS_OPTIONS.some((l) => l.id === lensParam)) {
      setActiveLens(lensParam);
    }
    const filterParam = params.get('filter');
    if (filterParam === 'contradiction' || filterParam === 'contradictions') {
      setFilters((prev) => ({ ...prev, conflictOnly: true }));
    }
    const entParam = params.get('entity');
    const compareParam = params.get('compare');
    if (entParam) {
      if (modeParam === 'compare') {
        setCompareEntityAId(entParam);
        if (compareParam) setCompareEntityBId(compareParam);
      } else if (modeParam === 'find_path') {
        setPathStartId(entParam);
      }
      const match = entityMap.get(entParam);
      if (match) setInspectorEntity(match);
    }
    if (params.get('path') === 'true') {
      setMode('find_path');
    }
  }, [entityMap]);

  // Build Cytoscape Elements cleanly
  const { elements, visibleEntityCount, visibleClaimCount } = useMemo(() => {
    const visEntIds = new Set<string>();
    const selectedComm = filters.communityId
      ? communities.find((c) => c.community_id === filters.communityId)
      : undefined;
    const communityMembers = selectedComm
      ? new Set(selectedComm.member_entities.map((m) => m.id))
      : null;

    const filteredEntities = entitiesList.filter((e) => {
      if (!filters.entityTypes[e.type]) return false;
      if (communityMembers && !communityMembers.has(e.id)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const nameHit = e.canonical_name.toLowerCase().includes(q);
        const aliasHit = e.aliases?.some((a) => a.toLowerCase().includes(q));
        if (!nameHit && !aliasHit) return false;
      }
      return true;
    });

    filteredEntities.forEach((e) => visEntIds.add(e.id));

    const conflictNodeIds = new Set<string>();
    claimsList.forEach((c) => {
      if ((c.contradiction_ids || []).length > 0) {
        conflictNodeIds.add(c.subject_id);
        conflictNodeIds.add(c.object_id);
      }
    });

    const filteredClaims = claimsList.filter((c) => {
      if (!visEntIds.has(c.subject_id) || !visEntIds.has(c.object_id)) return false;
      if (filters.selectedPredicates.length > 0 && !filters.selectedPredicates.includes(c.predicate)) {
        return false;
      }
      if (filters.polarity !== 'ALL' && c.polarity !== filters.polarity) return false;
      if (filters.modality !== 'ALL' && c.modality !== filters.modality) return false;
      if (filters.conflictOnly && (c.contradiction_ids || []).length === 0) return false;

      const evs = evidenceByClaim.get(c.id) || [];
      if (filters.selectedDocumentIds.length > 0) {
        const hasMatchingDoc = evs.some((ev) => filters.selectedDocumentIds.includes(ev.document_id));
        if (!hasMatchingDoc) return false;
      }
      if (filters.eligibility === 'eligible_only') {
        const verified = evs.some((ev) => ev.confidence >= 0.45 && ev.quote.length > 8);
        if (!verified) return false;
      } else if (filters.eligibility === 'uncertain_or_ineligible') {
        if (evs.length > 0 && evs.some((ev) => ev.confidence >= 0.45)) return false;
      }

      const yearMatch = c.temporal_scope?.match(/\b(19|20)\d{2}\b/);
      if (!yearMatch && !filters.includeUndated) return false;
      if (yearMatch) {
        const yr = Number(yearMatch[0]);
        if (filters.dateFromYear !== null && filters.dateFromYear !== undefined && yr < filters.dateFromYear) {
          return false;
        }
        if (filters.dateToYear !== null && filters.dateToYear !== undefined && yr > filters.dateToYear) {
          return false;
        }
      }
      return true;
    });

    if (activeLens === 'evidence') {
      const nodes: cytoscape.ElementDefinition[] = filteredEntities.map((e) => ({
        data: {
          id: e.id,
          label: e.canonical_name,
          entity_type: e.type,
          entity_data: e,
        },
      }));
      const edges: cytoscape.ElementDefinition[] = [];
      const visClaimSet = new Set<string>();

      filteredClaims.forEach((c) => {
        visClaimSet.add(c.id);
        nodes.push({
          data: {
            id: `claim_${c.id}`,
            label: c.predicate,
            node_class: 'Claim',
            claim_data: c,
          },
        });
        edges.push({
          data: { id: `edge_s_${c.id}`, source: c.subject_id, target: `claim_${c.id}`, label: 'asserts' },
        });
        edges.push({
          data: { id: `edge_o_${c.id}`, source: `claim_${c.id}`, target: c.object_id, label: 'targets' },
        });
      });

      evidenceList.slice(0, 60).forEach((ev) => {
        if (!visClaimSet.has(ev.claim_id)) return;
        const evId = `ev_${ev.id}`;
        nodes.push({
          data: { id: evId, label: 'Quote', node_class: 'Evidence' },
        });
        edges.push({
          data: { id: `edge_ev_${ev.id}`, source: evId, target: `claim_${ev.claim_id}`, label: 'supports' },
        });
      });

      return {
        elements: [...nodes, ...edges],
        visibleEntityCount: filteredEntities.length,
        visibleClaimCount: filteredClaims.length,
      };
    }

    const compareSharedSet = new Set(comparisonResult?.shared_neighbors.map((n) => n.id) || []);
    const nodes: cytoscape.ElementDefinition[] = filteredEntities.map((e) => {
      const covMetrics = coverage?.entity_coverage[e.id];
      const commInfo = entityCommunityMap.get(e.id);
      let compareRole = '';
      if (mode === 'compare') {
        if (e.id === compareEntityAId) compareRole = 'entity_a';
        else if (e.id === compareEntityBId) compareRole = 'entity_b';
        else if (compareSharedSet.has(e.id)) compareRole = 'shared';
      }
      const statusSlug = covMetrics
        ? CATEGORY_TO_STATUS[covMetrics.coverage_category] || 'single_source'
        : conflictNodeIds.has(e.id)
        ? 'conflicting'
        : 'single_source';
      return {
        data: {
          id: e.id,
          label: e.canonical_name,
          entity_type: e.type,
          entity_data: e,
          coverage_status: statusSlug,
          community_color: commInfo?.color,
          is_bridge: commInfo?.isBridge || false,
          has_conflict: conflictNodeIds.has(e.id),
          compare_role: compareRole,
        },
      };
    });

    const edges: cytoscape.ElementDefinition[] = filteredClaims.map((c) => {
      const evs = evidenceByClaim.get(c.id) || [];
      const sourceCount = new Set(evs.map((ev) => ev.document_id)).size;
      return {
        data: {
          id: c.id,
          source: c.subject_id,
          target: c.object_id,
          label: c.predicate,
          polarity: c.polarity,
          is_contradiction: (c.contradiction_ids || []).length > 0,
          has_temporal: Boolean(c.temporal_scope),
          source_count: sourceCount,
          claim_data: c,
        },
      };
    });

    return {
      elements: [...nodes, ...edges],
      visibleEntityCount: filteredEntities.length,
      visibleClaimCount: filteredClaims.length,
    };
  }, [
    entitiesList,
    claimsList,
    evidenceList,
    filters,
    searchQuery,
    communities,
    coverage,
    entityCommunityMap,
    evidenceByClaim,
    activeLens,
    mode,
    compareEntityAId,
    compareEntityBId,
    comparisonResult,
  ]);

  // Mount & update Cytoscape cleanly without recreating on simple lens change
  useEffect(() => {
    const isCanvasMode =
      mode !== 'timeline' && mode !== 'matrix' && !showTableOverlay && Boolean(containerRef.current);
    if (!isCanvasMode || !containerRef.current) return;

    if (cyRef.current) {
      cyRef.current.destroy();
      cyRef.current = null;
    }

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: getAtlasCytoscapeStyles(semanticDensity, activeLens) as any,
      layout: GRAPH_LAYOUTS[layoutMode] || GRAPH_LAYOUTS.cose,
      wheelSensitivity: 0.25,
      minZoom: 0.2,
      maxZoom: 3.5,
      boxSelectionEnabled: false,
    });

    cameraRef.current.attach(cy);
    cyRef.current = cy;
    setCyInstance(cy);

    cy.on('zoom', () => {
      const z = cy.zoom();
      setSemanticDensity((prev) => {
        if (prev === 'overview') return z > 0.75 ? 'exploration' : 'overview';
        if (prev === 'exploration') return z < 0.65 ? 'overview' : z > 1.35 ? 'inspection' : 'exploration';
        return z < 1.25 ? 'exploration' : 'inspection';
      });
    });

    cy.on('userpan userzoom', () => {
      cameraRef.current.stopAnimation();
      setWalkthroughPlaying(false);
    });

    cy.on('tap', 'node', (evt) => {
      const node = evt.target;
      const entData = node.data('entity_data') as Entity | undefined;
      const clmData = node.data('claim_data') as Claim | undefined;

      cy.elements().removeClass('selected subdued highlighted');
      node.addClass('selected');
      const nh = node.closedNeighborhood();
      cy.elements().difference(nh).addClass('subdued');

      if (entData) {
        setInspectorEntity(entData);
        setInspectorClaim(null);
        setEntityHistory((prev) => {
          const next = prev.slice(0, historyCursor + 1);
          if (next[next.length - 1] !== entData.id) next.push(entData.id);
          setHistoryCursor(next.length - 1);
          return next;
        });
      } else if (clmData) {
        setInspectorClaim(clmData);
        setInspectorEntity(null);
      } else if (node.data('node_class') === 'Document') {
        onSelectDocument(node.id().replace('doc_', ''));
      }
    });

    cy.on('tap', 'edge', (evt) => {
      const edge = evt.target;
      const clmData = edge.data('claim_data') as Claim | undefined;
      cy.elements().removeClass('selected subdued highlighted');
      edge.addClass('highlighted');
      edge.connectedNodes().addClass('highlighted');
      cy.elements().difference(edge.connectedNodes().add(edge)).addClass('subdued');
      if (clmData) {
        setInspectorClaim(clmData);
        setInspectorEntity(null);
      }
    });

    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        cy.elements().removeClass('selected subdued highlighted path-highlight');
        setInspectorEntity(null);
        setInspectorClaim(null);
      }
    });

    setTimeout(() => {
      if (inspectorEntity) {
        const node = cy.getElementById(inspectorEntity.id);
        if (node.length > 0) {
          node.addClass('selected');
          cy.elements().difference(node.closedNeighborhood()).addClass('subdued');
          cameraRef.current.focusNeighbourhood(inspectorEntity.id, reducedMotion ? 0 : 350);
          return;
        }
      }
      cameraRef.current.fitGraph(50);
    }, 100);

    return () => {
      cameraRef.current.detach();
      cy.destroy();
      cyRef.current = null;
      setCyInstance(null);
    };
  }, [mode, showTableOverlay, layoutMode, elements]);

  // Update Cytoscape stylesheet dynamically WITHOUT resetting zoom/position/selection
  useEffect(() => {
    if (cyRef.current) {
      cyRef.current.style(getAtlasCytoscapeStyles(semanticDensity, activeLens) as any);
    }
  }, [semanticDensity, activeLens]);

  const focusEntityNode = useCallback(
    (ent: Entity, pushHist = true) => {
      setInspectorEntity(ent);
      setInspectorClaim(null);
      if (pushHist) {
        setEntityHistory((prev) => {
          const next = prev.slice(0, historyCursor + 1);
          if (next[next.length - 1] !== ent.id) next.push(ent.id);
          setHistoryCursor(next.length - 1);
          return next;
        });
      }
      if (cyRef.current) {
        const node = cyRef.current.getElementById(ent.id);
        if (node.length > 0) {
          cyRef.current.elements().removeClass('selected subdued highlighted path-highlight');
          node.addClass('selected');
          cyRef.current.elements().difference(node.closedNeighborhood()).addClass('subdued');
          cameraRef.current.focusNeighbourhood(ent.id, reducedMotion ? 0 : 350);
        }
      }
    },
    [historyCursor, reducedMotion]
  );

  const focusClaimEdge = useCallback(
    (clm: Claim) => {
      setInspectorClaim(clm);
      setInspectorEntity(null);
      onSelectClaim(clm);
      if (cyRef.current) {
        const edge = cyRef.current.getElementById(clm.id);
        if (edge.length > 0) {
          cyRef.current.elements().removeClass('selected subdued highlighted path-highlight');
          edge.addClass('highlighted');
          edge.connectedNodes().addClass('highlighted');
          cyRef.current.elements().difference(edge.connectedNodes().add(edge)).addClass('subdued');
          cyRef.current.animate({
            fit: { eles: edge.connectedNodes().add(edge), padding: 80 },
            duration: reducedMotion ? 0 : 380,
          });
        }
      }
    },
    [onSelectClaim, reducedMotion]
  );

  const handleExploreNeighbourhood = useCallback(
    (entityId: string) => {
      if (!cyRef.current) return;
      const node = cyRef.current.getElementById(entityId);
      if (node.length === 0) return;
      const hop1 = node.closedNeighborhood();
      const hop2 = hop1.neighborhood().union(hop1);
      cyRef.current.elements().removeClass('selected subdued highlighted');
      node.addClass('selected');
      hop2.addClass('highlighted');
      cyRef.current.elements().difference(hop2).addClass('subdued');
      cyRef.current.animate({ fit: { eles: hop2, padding: 60 }, duration: reducedMotion ? 0 : 400 });
    },
    [reducedMotion]
  );

  // Path Finder Execution
  const handleRunPathFinder = useCallback(async () => {
    if (!pathStartId || !pathEndId || pathStartId === pathEndId) return;
    setPathLoading(true);
    try {
      const res = await api.findAtlasPaths({
        start_id: pathStartId,
        end_id: pathEndId,
        max_hops: pathMaxHops,
        require_eligible: pathRequireEligible,
      });
      setPathResults(res);
    } catch {
      setPathResults(null);
    } finally {
      setPathLoading(false);
    }
  }, [pathStartId, pathEndId, pathMaxHops, pathRequireEligible]);

  const handleHighlightPathResult = useCallback(
    (path: AtlasPathResult) => {
      if (!cyRef.current) return;
      const nodeIds = path.entity_sequence.map((e) => e.id);
      const claimIds = path.segments.map((s) => s.claim_id);
      cameraRef.current.focusReasoningPath(nodeIds, claimIds, reducedMotion ? 0 : 450);
    },
    [reducedMotion]
  );

  const focusWalkthroughStep = useCallback(
    (path: AtlasPathResult, stepIdx: number) => {
      if (!cyRef.current) return;
      const seg = path.segments[stepIdx];
      if (!seg) return;
      const edge = cyRef.current.getElementById(seg.claim_id);
      const subj = cyRef.current.getElementById(seg.from_entity_id);
      const obj = cyRef.current.getElementById(seg.to_entity_id);
      const stepEles = subj.union(obj).union(edge);
      cyRef.current.elements().removeClass('highlighted selected subdued');
      cyRef.current.elements().addClass('subdued');
      stepEles.removeClass('subdued').addClass('path-highlight');
      cyRef.current.animate({
        fit: { eles: stepEles, padding: 100 },
        duration: reducedMotion ? 0 : 450,
      });
    },
    [reducedMotion]
  );

  const handlePlayPathWalkthrough = useCallback(
    (path: AtlasPathResult) => {
      setActiveWalkthroughPath(path);
      setWalkthroughStep(0);
      setWalkthroughPlaying(true);
      focusWalkthroughStep(path, 0);
    },
    [focusWalkthroughStep]
  );

  useEffect(() => {
    if (!walkthroughPlaying || !activeWalkthroughPath) return;
    const total = activeWalkthroughPath.segments.length;
    if (total === 0) {
      setWalkthroughPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const next = walkthroughStep + 1;
      if (next >= total) {
        setWalkthroughPlaying(false);
        handleHighlightPathResult(activeWalkthroughPath);
      } else {
        setWalkthroughStep(next);
        focusWalkthroughStep(activeWalkthroughPath, next);
      }
    }, reducedMotion ? 1400 : 2200);
    return () => window.clearTimeout(timer);
  }, [
    walkthroughPlaying,
    activeWalkthroughPath,
    walkthroughStep,
    reducedMotion,
    focusWalkthroughStep,
    handleHighlightPathResult,
  ]);

  // Entity Comparison Execution
  const handleRunComparison = useCallback(async () => {
    if (!compareEntityAId || !compareEntityBId || compareEntityAId === compareEntityBId) return;
    setComparisonLoading(true);
    try {
      const res = await api.compareAtlasEntities(compareEntityAId, compareEntityBId);
      setComparisonResult(res);
    } catch {
      setComparisonResult(null);
    } finally {
      setComparisonLoading(false);
    }
  }, [compareEntityAId, compareEntityBId]);

  const handleHighlightComparison = useCallback(
    (cmp: EntityComparisonResponse) => {
      if (!cyRef.current) return;
      const keep = new Set([
        cmp.entity_a.id,
        cmp.entity_b.id,
        ...cmp.shared_neighbors.map((n) => n.id),
      ]);
      const matchingNodes = cyRef.current.nodes().filter((n) => keep.has(n.id()));
      const matchingEdges = matchingNodes
        .connectedEdges()
        .filter((e) => keep.has(e.source().id()) && keep.has(e.target().id()));
      const bundle = matchingNodes.union(matchingEdges);
      cyRef.current.elements().removeClass('selected highlighted subdued');
      cyRef.current.elements().difference(bundle).addClass('subdued');
      bundle.addClass('highlighted');
      cyRef.current.animate({ fit: { eles: bundle, padding: 80 }, duration: reducedMotion ? 0 : 400 });
    },
    [reducedMotion]
  );

  const handleFocusCommunity = useCallback(
    (comm: KnowledgeCommunityRecord) => {
      if (!cyRef.current) return;
      const memberSet = new Set(comm.member_entities.map((m) => m.id));
      const nodes = cyRef.current.nodes().filter((n) => memberSet.has(n.id()));
      const edges = nodes.connectedEdges();
      const bundle = nodes.union(edges);
      cyRef.current.elements().removeClass('selected highlighted subdued');
      cyRef.current.elements().difference(bundle).addClass('subdued');
      bundle.addClass('highlighted');
      cyRef.current.animate({ fit: { eles: bundle, padding: 80 }, duration: reducedMotion ? 0 : 400 });
    },
    [reducedMotion]
  );

  // Bookmark save & apply
  const handleSaveCurrentBookmark = (name: string, notes: string) => {
    saveBookmark({
      name,
      notes,
      mode,
      lens: activeLens,
      selectedEntityId: inspectorEntity?.id || null,
      compareEntityId: compareEntityAId || null,
      pathStartId: pathStartId || null,
      pathEndId: pathEndId || null,
      filters,
    });
  };

  const handleApplyBookmark = (bm: AtlasBookmark) => {
    setMode(bm.mode);
    setActiveLens(bm.lens);
    setFilters(bm.filters);
    if (bm.compareEntityId) setCompareEntityAId(bm.compareEntityId);
    if (bm.pathStartId) setPathStartId(bm.pathStartId);
    if (bm.pathEndId) setPathEndId(bm.pathEndId);
    if (bm.selectedEntityId) {
      const ent = entityMap.get(bm.selectedEntityId);
      if (ent) focusEntityNode(ent, true);
    }
  };

  // Exports (PNG, SVG, JSON)
  const handleExportPNG = () => {
    setExportMenuOpen(false);
    if (!cyRef.current) return;
    const png = cyRef.current.png({ bg: '#141413', full: true, scale: 2 });
    const a = document.createElement('a');
    a.href = png;
    a.download = `noesis-atlas-${activeLens}-${Date.now()}.png`;
    a.click();
  };

  const handleExportSVG = () => {
    setExportMenuOpen(false);
    if (!cyRef.current) return;
    const nodes = cyRef.current.nodes();
    const edges = cyRef.current.edges();
    const bb = cyRef.current.elements().boundingBox({});
    const pad = 60;
    const width = Math.max(800, Math.round(bb.w + pad * 2));
    const height = Math.max(500, Math.round(bb.h + pad * 2));
    const offsetX = pad - bb.x1;
    const offsetY = pad - bb.y1;

    const edgeSvg = edges
      .map((edge) => {
        const s = edge.source().position();
        const t = edge.target().position();
        const color = edge.data('is_contradiction') ? '#F43F5E' : '#52524E';
        const dash = edge.data('is_contradiction') ? ' stroke-dasharray="6,3"' : '';
        return `<line x1="${(s.x + offsetX).toFixed(1)}" y1="${(s.y + offsetY).toFixed(1)}" x2="${(t.x + offsetX).toFixed(1)}" y2="${(t.y + offsetY).toFixed(1)}" stroke="${color}" stroke-width="1.8"${dash} />`;
      })
      .join('\n');

    const nodeSvg = nodes
      .map((node) => {
        const p = node.position();
        const x = (p.x + offsetX).toFixed(1);
        const y = (p.y + offsetY).toFixed(1);
        const entType = String(node.data('entity_type') || 'CONCEPT');
        const fill = TYPE_COLORS[entType]?.bg || '#6B7280';
        const label = String(node.data('label') || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
        return `<g><circle cx="${x}" cy="${y}" r="14" fill="${fill}" stroke="#F0EEE6" stroke-width="1.5" /><text x="${x}" y="${Number(y) + 26}" text-anchor="middle" fill="#F0EEE6" font-family="sans-serif" font-size="11">${label}</text></g>`;
      })
      .join('\n');

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#141413" />
  <text x="20" y="28" fill="#D97757" font-family="sans-serif" font-size="13" font-weight="bold">NOESIS Knowledge Atlas (${activeLens} lens)</text>
  ${edgeSvg}
  ${nodeSvg}
</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `noesis-atlas-${activeLens}-${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJSON = () => {
    setExportMenuOpen(false);
    const payload = {
      exported_at: new Date().toISOString(),
      workspace_id: activeWorkspaceId,
      graph_revision: health?.graph_revision || null,
      mode,
      active_lens: activeLens,
      filters,
      entities: entitiesList,
      claims: claimsList,
      evidence: evidenceList,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `noesis-atlas-subgraph-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeLensMeta = LENS_OPTIONS.find((l) => l.id === activeLens) || LENS_OPTIONS[0];
  const isCanvasMode = mode !== 'timeline' && mode !== 'matrix' && !showTableOverlay;

  return (
    <div
      className={`w-full h-full flex flex-col bg-[#141413] text-[#F0EEE6] overflow-hidden select-none ${
        isFullscreen ? 'fixed inset-0 z-50' : ''
      }`}
    >
      {/* Unified Atlas Header Bar */}
      <header className="px-4 py-2.5 border-b border-[#343430] bg-[#181816] flex flex-wrap items-center gap-3 shrink-0">
        <nav className="flex items-center gap-1 bg-[#141413] p-1 rounded-lg border border-[#343430]">
          {MODE_OPTIONS.map((item) => {
            const Icon = item.icon;
            const active = mode === item.id && !showTableOverlay;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setShowTableOverlay(false);
                  setMode(item.id);
                }}
                className={`px-2.5 py-1 rounded-md text-[12px] font-medium flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-[#D97757] text-[#141413]'
                    : 'text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1 border border-[#343430] rounded-lg bg-[#141413] p-0.5">
          <button
            disabled={historyCursor <= 0}
            onClick={() => {
              const prevId = entityHistory[historyCursor - 1];
              const ent = prevId ? entityMap.get(prevId) : undefined;
              if (ent) {
                setHistoryCursor((c) => c - 1);
                focusEntityNode(ent, false);
              }
            }}
            className="p-1.5 rounded text-[#A6A59F] hover:text-[#F0EEE6] disabled:opacity-30"
            title="Previous visited entity"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            disabled={historyCursor < 0 || historyCursor >= entityHistory.length - 1}
            onClick={() => {
              const nextId = entityHistory[historyCursor + 1];
              const ent = nextId ? entityMap.get(nextId) : undefined;
              if (ent) {
                setHistoryCursor((c) => c + 1);
                focusEntityNode(ent, false);
              }
            }}
            className="p-1.5 rounded text-[#A6A59F] hover:text-[#F0EEE6] disabled:opacity-30"
            title="Next visited entity"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="relative flex-1 min-w-[180px] max-w-[280px]">
          <Search className="w-3.5 h-3.5 text-[#7E7C75] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter or find entity..."
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6] placeholder-[#6E6C65] focus:outline-none focus:border-[#D97757]"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7E7C75] hover:text-[#F0EEE6]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setShowTableOverlay((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-[12px] flex items-center gap-1.5 transition-colors ${
              showTableOverlay
                ? 'bg-[#242422] border-[#D97757] text-[#F0EEE6]'
                : 'bg-[#141413] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>Table</span>
          </button>

          <button
            onClick={() => {
              setLeftPanelTab('bookmarks');
              setLeftPanelOpen(true);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#A6A59F] hover:text-[#F0EEE6] flex items-center gap-1.5"
          >
            <Bookmark className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Save View</span>
          </button>

          {isCanvasMode && (
            <select
              value={layoutMode}
              onChange={(e) => setLayoutMode(e.target.value as keyof typeof GRAPH_LAYOUTS)}
              className="px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#E6E4DC]"
              title="Graph layout"
            >
              <option value="cose">Force Layout</option>
              <option value="radial">Radial Hub</option>
              <option value="hierarchical">Hierarchical</option>
              <option value="circle">Circular</option>
            </select>
          )}

          <div className="relative">
            <button
              onClick={() => setExportMenuOpen((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#E6E4DC] hover:border-[#D97757]/50 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Export</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {exportMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-48 rounded-lg border border-[#343430] bg-[#1B1B19] shadow-xl py-1 z-40 text-[12px]">
                <button
                  onClick={handleExportPNG}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#242422] text-[#F0EEE6]"
                >
                  Export PNG Image
                </button>
                <button
                  onClick={handleExportSVG}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#242422] text-[#F0EEE6]"
                >
                  Export SVG Vector
                </button>
                <button
                  onClick={handleExportJSON}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#242422] text-[#F0EEE6]"
                >
                  Export Subgraph JSON (IDs)
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Graph Lenses Ribbon */}
      {isCanvasMode && (
        <div className="px-4 py-1.5 border-b border-[#2C2C28] bg-[#161614] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-[#7E7C75] mr-1">
              Lens:
            </span>
            {LENS_OPTIONS.map((lens) => (
              <button
                key={lens.id}
                onClick={() => setActiveLens(lens.id)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                  activeLens === lens.id
                    ? 'bg-[#D97757]/20 text-[#D97757] border border-[#D97757]/40'
                    : 'text-[#8C8A82] hover:text-[#F0EEE6] hover:bg-[#22221F] border border-transparent'
                }`}
                title={lens.description}
              >
                {lens.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-[#8C8A82] font-mono">
            <span>
              {visibleEntityCount} entities · {visibleClaimCount} claims
            </span>
          </div>
        </div>
      )}

      {/* Main Split Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {isCanvasMode && (
          <AtlasLeftFilterPanel
            isOpen={leftPanelOpen}
            onToggleOpen={() => setLeftPanelOpen((o) => !o)}
            filters={filters}
            onChangeFilters={setFilters}
            onResetFilters={() => setFilters(createDefaultAtlasFilters())}
            availablePredicates={availablePredicates}
            documents={documentsList}
            availableCommunities={communities}
            yearBounds={yearBounds}
            bookmarks={bookmarks}
            isBookmarkStale={isBookmarkStale}
            onSaveBookmark={handleSaveCurrentBookmark}
            onApplyBookmark={handleApplyBookmark}
            onRenameBookmark={renameBookmark}
            onDeleteBookmark={deleteBookmark}
            activeTab={leftPanelTab}
            onTabChange={setLeftPanelTab}
          />
        )}

        {showTableOverlay ? (
          <AtlasTableView
            entities={entitiesList}
            claims={claimsList}
            evidenceList={evidenceList}
            documents={documentsList}
            onSelectEntityInGraph={(ent) => {
              setShowTableOverlay(false);
              setMode('explore');
              focusEntityNode(ent);
            }}
            onSelectClaimInGraph={(clm) => {
              setShowTableOverlay(false);
              setMode('explore');
              focusClaimEdge(clm);
            }}
          />
        ) : mode === 'matrix' ? (
          <AtlasMatrixView
            entities={entitiesList}
            claims={claimsList}
            evidenceList={evidenceList}
            documents={documentsList}
            onSelectEntityInGraph={(ent) => {
              setMode('explore');
              focusEntityNode(ent);
            }}
            onSelectClaimInGraph={(clm) => {
              setMode('explore');
              focusClaimEdge(clm);
            }}
          />
        ) : mode === 'timeline' ? (
          <AtlasTimelineView
            documents={documentsList}
            claims={claimsList}
            entities={entitiesList}
            onSelectEntityInGraph={(ent) => {
              setMode('explore');
              focusEntityNode(ent);
            }}
            onSelectClaimInGraph={(clm) => {
              setMode('explore');
              focusClaimEdge(clm);
            }}
          />
        ) : (
          <div className="flex-1 relative min-w-0 h-full bg-[#141413]">
            <div ref={containerRef} className="w-full h-full" />

            <div className="absolute top-3 left-3 right-44 z-10 max-w-lg pointer-events-none">
              <div className="inline-flex px-3 py-1.5 rounded-lg bg-[#1B1B19]/90 border border-[#343430] backdrop-blur text-[11px] text-[#B0AEA6] flex-wrap items-center gap-2.5">
                <span className="font-semibold text-[#F0EEE6]">{activeLensMeta.label} Lens:</span>
                <span>{activeLensMeta.description}</span>
                {activeLens === 'coverage' && (
                  <span className="flex items-center gap-2 text-[10px]">
                    <span className="text-[#34D399]">● Multi-source</span>
                    <span className="text-[#60A5FA]">● Single-source</span>
                    <span className="text-[#F43F5E]">● Conflict</span>
                    <span className="text-[#F59E0B]">◌ Insufficient</span>
                  </span>
                )}
              </div>
            </div>

            {entitiesList.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="max-w-sm text-center p-6 rounded-xl border border-[#343430] bg-[#1B1B19]/95 space-y-2 pointer-events-auto">
                  <Network className="w-8 h-8 text-[#D97757] mx-auto" />
                  <h3 className="text-[15px] font-semibold text-[#F0EEE6]">
                    No entities in Knowledge Atlas yet
                  </h3>
                  <p className="text-[12px] text-[#A6A59F]">
                    Upload documents in Source Vault or switch to the Synthetic Demo Workspace to explore interactive reasoning graphs.
                  </p>
                </div>
              </div>
            )}

            {/* Camera Controls Top-Right */}
            <div className="absolute top-3 right-3 z-10 flex items-center gap-1 p-1 rounded-xl bg-[#1B1B19]/95 border border-[#343430] shadow-lg">
              <button
                onClick={() => cameraRef.current.fitGraph(50)}
                className="p-1.5 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6]"
                title="Fit full graph"
              >
                <MousePointer className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  if (inspectorEntity) cameraRef.current.focusNeighbourhood(inspectorEntity.id, 350);
                  else cameraRef.current.fitGraph(50);
                }}
                className="p-1.5 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6]"
                title="Center on selection"
              >
                <Crosshair className="w-4 h-4" />
              </button>
              <button
                onClick={() => cameraRef.current.zoomIn()}
                className="p-1.5 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6]"
                title="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={() => cameraRef.current.zoomOut()}
                className="p-1.5 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6]"
                title="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                onClick={() => setIsFullscreen((f) => !f)}
                className="p-1.5 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6]"
                title="Toggle Fullscreen"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>

            {entitiesList.length > 0 && <GraphMinimap cy={cyInstance} />}

            {activeWalkthroughPath && activeWalkthroughPath.segments.length > 0 && (
              <div className="absolute bottom-4 left-3 z-20 w-[min(480px,calc(100%-176px))] rounded-xl border border-[#D97757]/50 bg-[#1B1B19]/95 backdrop-blur px-4 py-3 shadow-2xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#D97757]">
                    Path Walkthrough · Hop {walkthroughStep + 1} /{' '}
                    {activeWalkthroughPath.segments.length}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      disabled={walkthroughStep <= 0}
                      onClick={() => {
                        setWalkthroughPlaying(false);
                        const prev = Math.max(0, walkthroughStep - 1);
                        setWalkthroughStep(prev);
                        focusWalkthroughStep(activeWalkthroughPath, prev);
                      }}
                      className="p-1 rounded hover:bg-[#242422] text-[#E6E4DC] disabled:opacity-30"
                      title="Previous hop"
                    >
                      <SkipBack className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setWalkthroughPlaying((p) => !p)}
                      className="px-2.5 py-1 rounded bg-[#D97757] text-[#141413] text-[11px] font-semibold flex items-center gap-1"
                    >
                      {walkthroughPlaying ? (
                        <>
                          <Pause className="w-3 h-3" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current" />
                          <span>Play</span>
                        </>
                      )}
                    </button>
                    <button
                      disabled={walkthroughStep >= activeWalkthroughPath.segments.length - 1}
                      onClick={() => {
                        setWalkthroughPlaying(false);
                        const next = Math.min(
                          activeWalkthroughPath.segments.length - 1,
                          walkthroughStep + 1
                        );
                        setWalkthroughStep(next);
                        focusWalkthroughStep(activeWalkthroughPath, next);
                      }}
                      className="p-1 rounded hover:bg-[#242422] text-[#E6E4DC] disabled:opacity-30"
                      title="Next hop"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        setWalkthroughPlaying(false);
                        setActiveWalkthroughPath(null);
                        cyRef.current?.elements().removeClass('path-highlight subdued');
                      }}
                      className="ml-1 px-2 py-1 rounded border border-[#343430] text-[11px] text-[#A6A59F] hover:text-[#F0EEE6]"
                    >
                      Exit
                    </button>
                  </div>
                </div>
                {(() => {
                  const seg = activeWalkthroughPath.segments[walkthroughStep];
                  if (!seg) return null;
                  return (
                    <div className="text-[12px] text-[#E6E4DC] space-y-1">
                      <div className="font-mono text-[11px] text-[#D97757]">
                        {seg.from_entity_name} → {seg.predicate} → {seg.to_entity_name}
                      </div>
                      {seg.evidence_records[0] && (
                        <p className="text-[11px] text-[#B0AEA6] italic line-clamp-2">
                          &ldquo;{seg.evidence_records[0].quote}&rdquo;
                        </p>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        {isCanvasMode && (
          <AtlasRightInspector
            mode={mode}
            activeLens={activeLens}
            entities={entitiesList}
            claims={claimsList}
            evidenceList={evidenceList}
            documents={documentsList}
            selectedEntity={inspectorEntity}
            selectedClaim={inspectorClaim}
            coverage={coverage}
            communities={communities}
            pathStartId={pathStartId}
            pathEndId={pathEndId}
            onChangePathEndpoints={(s, e) => {
              setPathStartId(s);
              setPathEndId(e);
            }}
            pathResults={pathResults}
            pathLoading={pathLoading}
            pathMaxHops={pathMaxHops}
            pathRequireEligible={pathRequireEligible}
            onChangePathOptions={(opts) => {
              if (opts.maxHops !== undefined) setPathMaxHops(opts.maxHops);
              if (opts.requireEligible !== undefined) setPathRequireEligible(opts.requireEligible);
            }}
            onRunPathFinder={handleRunPathFinder}
            onHighlightPath={handleHighlightPathResult}
            onPlayPathWalkthrough={handlePlayPathWalkthrough}
            compareEntityAId={compareEntityAId}
            compareEntityBId={compareEntityBId}
            onChangeCompareEntities={(a, b) => {
              setCompareEntityAId(a);
              setCompareEntityBId(b);
            }}
            comparisonResult={comparisonResult}
            comparisonLoading={comparisonLoading}
            onRunComparison={handleRunComparison}
            onHighlightComparisonInGraph={handleHighlightComparison}
            onSelectEntity={(ent) => focusEntityNode(ent)}
            onSelectClaim={(clm) => focusClaimEdge(clm)}
            onOpenFullProfile={(ent) => onSelectEntity(ent)}
            onExploreNeighbourhood={handleExploreNeighbourhood}
            onStartPathFromEntity={(eid) => {
              setPathStartId(eid);
              setMode('find_path');
            }}
            onStartCompareFromEntity={(eid) => {
              setCompareEntityAId(eid);
              setMode('compare');
            }}
            onOpenTimelineForEntity={(eid) => openTimelineForEntity(eid)}
            onNavigateToInvestigation={(q) => onNavigateToInvestigation?.(q)}
            onFocusCommunity={handleFocusCommunity}
            onCloseSelection={() => {
              setInspectorEntity(null);
              setInspectorClaim(null);
              cyRef.current?.elements().removeClass('selected subdued highlighted path-highlight');
            }}
            savedEntityIds={savedEntityIds}
            onToggleSaveEntity={(eid) => {
              const ent = entityMap.get(eid);
              if (ent) toggleSaveEntity(ent);
            }}
          />
        )}
      </div>
    </div>
  );
};
