import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import cytoscape from 'cytoscape';
import {
  MousePointer,
  Network,
  Crosshair,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Claim, Entity, EntityType, Evidence, Document } from '../types';
import { api } from '../services/api';
import {
  SEEDED_ENTITIES,
  SEEDED_CLAIMS,
  SEEDED_EVIDENCE,
  SEEDED_DOCUMENTS,
} from '../services/seededData';
import {
  AtlasHeader,
  AtlasViewMode,
} from './atlas/AtlasHeader';
import { AtlasToolbar } from './atlas/AtlasToolbar';
import { AtlasCategoryFilters } from './atlas/AtlasCategoryFilters';
import { AtlasAnalyticsFooter } from './atlas/AtlasAnalyticsFooter';
import { AtlasEntityInspector } from './atlas/AtlasEntityInspector';
import { AtlasRelationshipInspector } from './atlas/AtlasRelationshipInspector';
import { AtlasPathDiscoveryModal } from './atlas/AtlasPathDiscoveryModal';
import {
  AtlasAdvancedFilterModal,
  AdvancedFilterState,
} from './atlas/AtlasAdvancedFilterModal';
import { AtlasTableView } from './atlas/AtlasTableView';
import { AtlasTimelineView } from './atlas/AtlasTimelineView';
import { GraphMinimap } from './investigation/GraphMinimap';
import { GraphCameraController } from './investigation/GraphCameraController';
import {
  GRAPH_LAYOUTS,
  getAtlasCytoscapeStyles,
  computeGraphAnalytics,
  DiscoveredPath,
} from './graph/graphCommon';

interface KnowledgeGraphExplorerProps {
  entities?: Entity[];
  claims?: Claim[];
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  onNavigateToInvestigation?: (q?: string) => void;
  lastRefreshTimestamp?: number;
}

export const KnowledgeGraphExplorer: React.FC<KnowledgeGraphExplorerProps> = ({
  entities: propEntities,
  claims: propClaims,
  onSelectEntity,
  onSelectClaim,
  onSelectDocument,
  onNavigateToInvestigation,
  lastRefreshTimestamp,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const cameraRef = useRef<GraphCameraController>(new GraphCameraController());

  // Data State
  const [entitiesList, setEntitiesList] = useState<Entity[]>(propEntities || (SEEDED_ENTITIES as Entity[]));
  const [claimsList, setClaimsList] = useState<Claim[]>(propClaims || (SEEDED_CLAIMS as Claim[]));
  const [evidenceList, setEvidenceList] = useState<Evidence[]>(SEEDED_EVIDENCE as Evidence[]);
  const [documentsList, setDocumentsList] = useState<Document[]>(SEEDED_DOCUMENTS as Document[]);
  const [cyInstance, setCyInstance] = useState<cytoscape.Core | null>(null);

  // View & Representation
  const [viewMode, setViewMode] = useState<AtlasViewMode>(() => {
    if (typeof window !== 'undefined') {
      const v = new URLSearchParams(window.location.search).get('view');
      if (v === 'table' || v === 'timeline') return v;
    }
    return 'graph';
  });
  const [graphRepresentation, setGraphRepresentation] = useState<'semantic' | 'evidence'>(() => {
    if (typeof window !== 'undefined') {
      const r = new URLSearchParams(window.location.search).get('rep');
      if (r === 'evidence') return 'evidence';
    }
    return 'semantic';
  });
  const [layoutMode, setLayoutMode] = useState<string>('cose');
  const [semanticDensity, setSemanticDensity] = useState<'overview' | 'exploration' | 'inspection'>('exploration');

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPredicate, setSelectedPredicate] = useState<string>('ALL');
  const [selectedEntityTypes, setSelectedEntityTypes] = useState<Record<EntityType, boolean>>({
    PERSON: true,
    ORGANIZATION: true,
    PROJECT: true,
    TECHNOLOGY: true,
    LOCATION: true,
    PUBLICATION: true,
    CONCEPT: true,
  });

  const [advancedFilters, setAdvancedFilters] = useState<AdvancedFilterState>({
    entityTypes: {
      PERSON: true,
      ORGANIZATION: true,
      PROJECT: true,
      TECHNOLOGY: true,
      LOCATION: true,
      PUBLICATION: true,
      CONCEPT: true,
    },
    selectedPredicates: new Set<string>(),
    polarity: 'ALL',
    contradictionOnly: false,
    minConfidence: 0,
    hasEvidenceOnly: false,
  });

  // Modal States
  const [isPathDiscoveryOpen, setIsPathDiscoveryOpen] = useState<boolean>(false);
  const [isAdvancedFilterOpen, setIsAdvancedFilterOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Inspector Selection State
  const [selectedEntity, setSelectedEntity] = useState<Entity | null>(null);
  const [selectedClaim, setSelectedClaim] = useState<Claim | null>(null);

  // Initial URL Parameter Dispatch
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const vParam = params.get('atlas_view');
    if (vParam === 'table' || vParam === 'timeline' || vParam === 'graph') {
      setViewMode(vParam as AtlasViewMode);
    }
    const repParam = params.get('representation');
    if (repParam === 'evidence' || repParam === 'semantic') {
      setGraphRepresentation(repParam as 'semantic' | 'evidence');
    }
    const pathParam = params.get('path');
    if (pathParam === 'true') {
      setIsPathDiscoveryOpen(true);
    }
    const filterParam = params.get('filter');
    if (filterParam === 'contradiction') {
      setAdvancedFilters((prev) => ({ ...prev, contradictionOnly: true }));
    }
  }, []);

  // Fetch / Sync Backend Data
  useEffect(() => {
    let isMounted = true;
    const loadAtlasData = async () => {
      try {
        const [ents, clms, evs, docs] = await Promise.all([
          api.getEntities().catch(() => SEEDED_ENTITIES as Entity[]),
          api.getClaims().catch(() => SEEDED_CLAIMS as Claim[]),
          api.getAllEvidence().catch(() => SEEDED_EVIDENCE as Evidence[]),
          api.getDocuments().catch(() => SEEDED_DOCUMENTS as Document[]),
        ]);
        if (isMounted) {
          setEntitiesList(ents.length > 0 ? ents : (SEEDED_ENTITIES as Entity[]));
          setClaimsList(clms.length > 0 ? clms : (SEEDED_CLAIMS as Claim[]));
          setEvidenceList(evs.length > 0 ? evs : (SEEDED_EVIDENCE as Evidence[]));
          setDocumentsList(docs.length > 0 ? docs : (SEEDED_DOCUMENTS as Document[]));
        }
      } catch (err) {
        console.error('Failed to load atlas data:', err);
      }
    };
    loadAtlasData();
    return () => {
      isMounted = false;
    };
  }, [lastRefreshTimestamp]);

  // Available unique predicates
  const availablePredicates = useMemo(() => {
    const preds = new Set<string>();
    claimsList.forEach((c) => {
      if (c.predicate) preds.add(c.predicate);
    });
    return Array.from(preds).sort();
  }, [claimsList]);

  // Has active advanced filters
  const hasActiveAdvancedFilters = useMemo(() => {
    return (
      advancedFilters.selectedPredicates.size > 0 ||
      advancedFilters.polarity !== 'ALL' ||
      advancedFilters.contradictionOnly ||
      advancedFilters.hasEvidenceOnly
    );
  }, [advancedFilters]);

  // Compute graph elements based on representation & filters
  const { elements, visibleEntityIds, visibleClaimIds } = useMemo(() => {
    const visEntIds = new Set<string>();
    const visClmIds = new Set<string>();

    if (graphRepresentation === 'semantic') {
      // 1. Filter Entities
      const filteredEnts = entitiesList.filter((e) => {
        if (!selectedEntityTypes[e.type]) return false;
        if (!advancedFilters.entityTypes[e.type]) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchName = e.canonical_name.toLowerCase().includes(q);
          const matchAlias = e.aliases?.some((a) => a.toLowerCase().includes(q));
          if (!matchName && !matchAlias) return false;
        }
        return true;
      });

      filteredEnts.forEach((e) => visEntIds.add(e.id));

      const nodes: cytoscape.ElementDefinition[] = filteredEnts.map((e) => ({
        data: {
          id: e.id,
          label: e.canonical_name,
          entity_type: e.type,
          entity_data: e,
        },
      }));

      // 2. Filter Claims
      const edges: cytoscape.ElementDefinition[] = [];
      claimsList.forEach((c) => {
        if (!visEntIds.has(c.subject_id) || !visEntIds.has(c.object_id)) return;
        if (selectedPredicate !== 'ALL' && c.predicate !== selectedPredicate) return;
        if (
          advancedFilters.selectedPredicates.size > 0 &&
          !advancedFilters.selectedPredicates.has(c.predicate)
        ) {
          return;
        }
        if (advancedFilters.polarity !== 'ALL' && c.polarity !== advancedFilters.polarity) return;
        if (
          advancedFilters.contradictionOnly &&
          (!c.contradiction_ids || c.contradiction_ids.length === 0)
        ) {
          return;
        }
        if (
          advancedFilters.hasEvidenceOnly &&
          (!c.evidence_ids || c.evidence_ids.length === 0)
        ) {
          return;
        }

        visClmIds.add(c.id);
        const isContradiction = c.contradiction_ids && c.contradiction_ids.length > 0;

        edges.push({
          data: {
            id: c.id,
            source: c.subject_id,
            target: c.object_id,
            label: c.predicate,
            polarity: c.polarity,
            confidence: c.confidence,
            is_contradiction: isContradiction,
            claim_data: c,
          },
        });
      });

      return {
        elements: [...nodes, ...edges],
        visibleEntityIds: visEntIds,
        visibleClaimIds: visClmIds,
      };
    } else {
      // Reified Evidence Graph: Entity -> Claim -> Evidence -> Document
      const rawNodes: cytoscape.ElementDefinition[] = [];
      const rawEdges: cytoscape.ElementDefinition[] = [];

      // Add entities
      entitiesList.forEach((e) => {
        if (!selectedEntityTypes[e.type]) return;
        visEntIds.add(e.id);
        rawNodes.push({
          data: {
            id: e.id,
            label: e.canonical_name,
            entity_type: e.type,
            node_class: 'Entity',
            entity_data: e,
          },
        });
      });

      // Add claims
      claimsList.forEach((c) => {
        if (!visEntIds.has(c.subject_id) || !visEntIds.has(c.object_id)) return;
        visClmIds.add(c.id);

        rawNodes.push({
          data: {
            id: `claim_${c.id}`,
            label: c.predicate,
            node_class: 'Claim',
            claim_data: c,
          },
        });

        // Subject -> Claim
        rawEdges.push({
          data: {
            id: `edge_s_${c.id}`,
            source: c.subject_id,
            target: `claim_${c.id}`,
            label: 'asserts',
          },
        });

        // Claim -> Object
        rawEdges.push({
          data: {
            id: `edge_o_${c.id}`,
            source: `claim_${c.id}`,
            target: c.object_id,
            label: 'targets',
          },
        });
      });

      // Add evidence nodes
      evidenceList.slice(0, 40).forEach((ev) => {
        if (!visClmIds.has(ev.claim_id)) return;
        const evNodeId = `ev_${ev.id}`;
        rawNodes.push({
          data: {
            id: evNodeId,
            label: `Quote (${(ev.confidence * 100).toFixed(0)}%)`,
            node_class: 'Evidence',
          },
        });

        rawEdges.push({
          data: {
            id: `edge_ev_${ev.id}`,
            source: evNodeId,
            target: `claim_${ev.claim_id}`,
            label: 'supports',
          },
        });
      });

      return {
        elements: [...rawNodes, ...rawEdges],
        visibleEntityIds: visEntIds,
        visibleClaimIds: visClmIds,
      };
    }
  }, [
    graphRepresentation,
    entitiesList,
    claimsList,
    evidenceList,
    selectedEntityTypes,
    selectedPredicate,
    searchQuery,
    advancedFilters,
  ]);

  // Compute corpus analytics metrics
  const analyticsMetrics = useMemo(() => {
    return computeGraphAnalytics(
      entitiesList,
      claimsList,
      documentsList,
      visibleEntityIds,
      visibleClaimIds
    );
  }, [entitiesList, claimsList, documentsList, visibleEntityIds, visibleClaimIds]);

  // Initialize and Update Cytoscape Graph
  useEffect(() => {
    if (viewMode !== 'graph' || !containerRef.current) return;

    if (cyRef.current) {
      cyRef.current.destroy();
      cyRef.current = null;
    }

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: getAtlasCytoscapeStyles(semanticDensity) as any,
      layout: GRAPH_LAYOUTS[layoutMode] || GRAPH_LAYOUTS.cose,
      wheelSensitivity: 0.25,
      minZoom: 0.2,
      maxZoom: 3.5,
      boxSelectionEnabled: false,
    });

    cameraRef.current.attach(cy);
    cyRef.current = cy;
    setCyInstance(cy);

    // Semantic zoom listener with hysteresis deadbands
    cy.on('zoom', () => {
      const z = cy.zoom();
      setSemanticDensity((prev) => {
        if (prev === 'overview') {
          if (z > 0.75) return 'exploration';
          return 'overview';
        } else if (prev === 'exploration') {
          if (z < 0.65) return 'overview';
          if (z > 1.35) return 'inspection';
          return 'exploration';
        } else {
          if (z < 1.25) return 'exploration';
          return 'inspection';
        }
      });
    });

    // User interaction interrupts animations
    cy.on('userpan userzoom', () => {
      cameraRef.current.stopAnimation();
    });

    // Node Tap Handler
    cy.on('tap', 'node', (evt) => {
      const node = evt.target;
      const entData = node.data('entity_data') as Entity | undefined;
      const clmData = node.data('claim_data') as Claim | undefined;

      cy.elements().removeClass('selected subdued highlighted');
      node.addClass('selected');
      const neighborhood = node.closedNeighborhood();
      cy.elements().difference(neighborhood).addClass('subdued');

      if (entData) {
        setSelectedEntity(entData);
        setSelectedClaim(null);
        onSelectEntity(entData);
      } else if (clmData) {
        setSelectedClaim(clmData);
        setSelectedEntity(null);
        onSelectClaim(clmData);
      } else if (node.data('node_class') === 'Document') {
        onSelectDocument(node.id().replace('doc_', ''));
      }
    });

    // Edge Tap Handler
    cy.on('tap', 'edge', (evt) => {
      const edge = evt.target;
      const clmData = edge.data('claim_data') as Claim | undefined;

      cy.elements().removeClass('selected subdued highlighted');
      edge.addClass('highlighted');
      edge.connectedNodes().addClass('highlighted');
      cy.elements().difference(edge.connectedNodes().add(edge)).addClass('subdued');

      if (clmData) {
        setSelectedClaim(clmData);
        setSelectedEntity(null);
        onSelectClaim(clmData);
      }
    });

    // Tap Canvas Background Handler
    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        cy.elements().removeClass('selected subdued highlighted path-highlight');
        setSelectedEntity(null);
        setSelectedClaim(null);
      }
    });

    // Auto-fit after mount or deep link dispatch
    setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const entParam = params.get('entity');
      const claimParam = params.get('claim');
      const filterParam = params.get('filter');

      if (entParam) {
        const targetNode = cy.getElementById(entParam);
        if (targetNode.length > 0) {
          targetNode.addClass('selected');
          const nh = targetNode.closedNeighborhood();
          cy.elements().difference(nh).addClass('subdued');
          const ent = entitiesList.find((e) => e.id === entParam);
          if (ent) setSelectedEntity(ent);
          cameraRef.current.focusNeighbourhood(entParam, 400);
          return;
        }
      } else if (claimParam) {
        const edge = cy.getElementById(claimParam);
        if (edge.length > 0) {
          cy.elements().removeClass('selected subdued highlighted');
          edge.addClass('highlighted');
          edge.connectedNodes().addClass('highlighted');
          cy.elements().difference(edge.connectedNodes().add(edge)).addClass('subdued');
          const clm = claimsList.find((c) => c.id === claimParam);
          if (clm) setSelectedClaim(clm);
          cy.animate({ fit: { eles: edge.connectedNodes().add(edge), padding: 80 }, duration: 400 });
          return;
        }
      } else if (filterParam === 'contradictions') {
        const contradictionEdges = cy.edges('[?is_contradiction]');
        if (contradictionEdges.length > 0) {
          cy.elements().removeClass('selected subdued highlighted path-highlight');
          contradictionEdges.addClass('highlighted');
          contradictionEdges.connectedNodes().addClass('highlighted');
          cy.elements().difference(contradictionEdges.connectedNodes().union(contradictionEdges)).addClass('subdued');
          cy.animate({ fit: { eles: contradictionEdges.connectedNodes().union(contradictionEdges), padding: 80 }, duration: 400 });
          return;
        }
      }

      cameraRef.current.fitGraph(50);
    }, 120);

    return () => {
      cameraRef.current.detach();
      cy.destroy();
      cyRef.current = null;
      setCyInstance(null);
    };
  }, [viewMode, graphRepresentation, layoutMode, elements]);

  // Update Cytoscape styles when semantic zoom density changes
  useEffect(() => {
    if (cyRef.current) {
      cyRef.current.style(getAtlasCytoscapeStyles(semanticDensity) as any);
    }
  }, [semanticDensity]);

  // Focus specific entity
  const handleFocusEntity = useCallback((ent: Entity) => {
    setSelectedEntity(ent);
    setSelectedClaim(null);
    onSelectEntity(ent);

    if (cyRef.current) {
      const node = cyRef.current.getElementById(ent.id);
      if (node.length > 0) {
        cyRef.current.elements().removeClass('selected subdued highlighted');
        node.addClass('selected');
        const nh = node.closedNeighborhood();
        cyRef.current.elements().difference(nh).addClass('subdued');
        cameraRef.current.focusNeighbourhood(ent.id, 400);
      }
    }
  }, [onSelectEntity]);

  // Focus specific relationship/claim
  const handleFocusRelationship = useCallback((clm: Claim) => {
    setSelectedClaim(clm);
    setSelectedEntity(null);
    onSelectClaim(clm);

    if (cyRef.current) {
      const edge = cyRef.current.getElementById(clm.id);
      if (edge.length > 0) {
        cyRef.current.elements().removeClass('selected subdued highlighted');
        edge.addClass('highlighted');
        edge.connectedNodes().addClass('highlighted');
        cyRef.current.elements().difference(edge.connectedNodes().add(edge)).addClass('subdued');
        cyRef.current.animate({
          fit: { eles: edge.connectedNodes().add(edge), padding: 80 },
          duration: 400,
        });
      }
    }
  }, [onSelectClaim]);

  // Explore 2-hop neighbourhood
  const handleExploreNeighbourhood = useCallback((entityId: string) => {
    if (!cyRef.current) return;
    const node = cyRef.current.getElementById(entityId);
    if (node.length === 0) return;

    // 2-hop neighbourhood
    const hop1 = node.closedNeighborhood();
    const hop2 = hop1.neighborhood().union(hop1);

    cyRef.current.elements().removeClass('selected subdued highlighted');
    node.addClass('selected');
    hop2.addClass('highlighted');
    cyRef.current.elements().difference(hop2).addClass('subdued');

    cyRef.current.animate({
      fit: { eles: hop2, padding: 60 },
      duration: 450,
    });
  }, []);

  // Highlight Discovered Path
  const handleHighlightPath = useCallback((path: DiscoveredPath) => {
    if (!cyRef.current) return;
    const cy = cyRef.current;
    cy.elements().removeClass('selected subdued highlighted path-highlight');

    let pathEles = cy.collection();
    path.nodes.forEach((node) => {
      const n = cy.getElementById(node.id);
      if (n.length > 0) pathEles = pathEles.union(n);
    });

    path.claims.forEach((claim) => {
      const e = cy.getElementById(claim.id);
      if (e.length > 0) pathEles = pathEles.union(e);
    });

    pathEles.addClass('path-highlight');
    cy.elements().difference(pathEles).addClass('subdued');

    cy.animate({
      fit: { eles: pathEles, padding: 80 },
      duration: 450,
    });
  }, []);

  // Play Discovered Path in Cinematic Mode
  const handlePlayPathCinematic = useCallback((path: DiscoveredPath) => {
    setIsPathDiscoveryOpen(false);
    if (!cyRef.current || path.nodes.length < 2) return;

    const steps = path.claims.map((claim, idx) => ({
      fromEntityId: path.nodes[idx].id,
      toEntityId: path.nodes[idx + 1].id,
      edgeId: claim.id,
      claimPredicate: claim.predicate,
      description: `${path.nodes[idx].canonical_name} ${claim.predicate} ${path.nodes[idx + 1].canonical_name}`,
    }));

    cameraRef.current.playReasoningSequence(
      steps,
      (stepIdx) => {
        if (path.nodes[stepIdx]) {
          setSelectedEntity(path.nodes[stepIdx]);
        }
      },
      () => {
        cameraRef.current.fitGraph(50);
      }
    );
  }, []);

  // Highlight all contradictory claims
  const handleSelectContradictions = useCallback(() => {
    if (!cyRef.current) return;
    const contradictionEdges = cyRef.current.edges('[?is_contradiction]');
    if (contradictionEdges.length > 0) {
      cyRef.current.elements().removeClass('selected subdued highlighted path-highlight');
      contradictionEdges.addClass('highlighted');
      contradictionEdges.connectedNodes().addClass('highlighted');
      cyRef.current.elements().difference(contradictionEdges.connectedNodes().union(contradictionEdges)).addClass('subdued');
      cyRef.current.animate({
        fit: { eles: contradictionEdges.connectedNodes().union(contradictionEdges), padding: 80 },
        duration: 450,
      });
    }
  }, []);

  // Export handlers
  const handleExportPNG = () => {
    if (!cyRef.current) return;
    const png64 = cyRef.current.png({ full: true, bg: '#141413', scale: 2 });
    const link = document.createElement('a');
    link.download = `noesis-atlas-${Date.now()}.png`;
    link.href = png64;
    link.click();
  };

  const handleExportJSON = () => {
    const data = {
      timestamp: new Date().toISOString(),
      entities: entitiesList,
      claims: claimsList,
      evidence: evidenceList,
      documents: documentsList,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `noesis-topology-${Date.now()}.json`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportEntitiesCSV = () => {
    const headers = ['id', 'canonical_name', 'type', 'aliases'];
    const rows = entitiesList.map((e) => [
      `"${e.id}"`,
      `"${e.canonical_name}"`,
      `"${e.type}"`,
      `"${(e.aliases || []).join(';')}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `noesis-entities-${Date.now()}.csv`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportClaimsCSV = () => {
    const headers = ['id', 'subject_id', 'predicate', 'object_id', 'polarity', 'confidence'];
    const rows = claimsList.map((c) => [
      `"${c.id}"`,
      `"${c.subject_id}"`,
      `"${c.predicate}"`,
      `"${c.object_id}"`,
      `"${c.polarity}"`,
      c.confidence,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `noesis-claims-${Date.now()}.csv`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className={`w-full h-full flex flex-col bg-[#141413] text-[#F0EEE6] overflow-hidden select-none ${
        isFullscreen ? 'fixed inset-0 z-50' : ''
      }`}
    >
      {/* 1. COMPACT ATLAS HEADER */}
      <AtlasHeader
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onExportPNG={handleExportPNG}
        onExportJSON={handleExportJSON}
        onExportEntitiesCSV={handleExportEntitiesCSV}
        onExportClaimsCSV={handleExportClaimsCSV}
      />

      {/* 2. SEARCH & FILTERING TOOLBAR */}
      <AtlasToolbar
        graphRepresentation={graphRepresentation}
        onGraphRepresentationChange={setGraphRepresentation}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        entities={entitiesList}
        claims={claimsList}
        onSelectEntity={handleFocusEntity}
        selectedPredicate={selectedPredicate}
        onPredicateChange={setSelectedPredicate}
        availablePredicates={availablePredicates}
        layoutMode={layoutMode}
        onLayoutModeChange={setLayoutMode}
        onOpenAdvancedFilters={() => setIsAdvancedFilterOpen(true)}
        hasActiveFilters={hasActiveAdvancedFilters}
        onOpenPathDiscovery={() => setIsPathDiscoveryOpen(true)}
        isFullscreen={isFullscreen}
        onToggleFullscreen={() => setIsFullscreen(!isFullscreen)}
      />

      {/* 3. ENTITY TYPE FILTERS ROW */}
      <AtlasCategoryFilters
        entities={entitiesList}
        selectedTypes={selectedEntityTypes}
        onToggleType={(t) =>
          setSelectedEntityTypes((prev) => ({
            ...prev,
            [t]: !prev[t],
          }))
        }
        onSelectAll={() =>
          setSelectedEntityTypes({
            PERSON: true,
            ORGANIZATION: true,
            PROJECT: true,
            TECHNOLOGY: true,
            LOCATION: true,
            PUBLICATION: true,
            CONCEPT: true,
          })
        }
      />

      {/* 4. PRIMARY CONTENT AREA (GRAPH / TABLE / TIMELINE) */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden bg-[#141413]">
        {/* GRAPH VIEW MODE */}
        {viewMode === 'graph' && (
          <>
            {/* Cytoscape Canvas Container */}
            <div className="flex-1 h-full relative overflow-hidden">
              <div ref={containerRef} className="w-full h-full" />

              {/* FLOATING LEFT TOOL PALETTE (TOP-LEFT) */}
              <div className="absolute top-4 left-4 z-10 flex flex-col space-y-1 p-1 rounded-xl bg-[#1B1B19]/90 border border-[#343430] backdrop-blur-md shadow-lg pointer-events-auto">
                <button
                  onClick={() => {
                    if (cyRef.current) {
                      cyRef.current.elements().removeClass('selected subdued highlighted path-highlight');
                      setSelectedEntity(null);
                      setSelectedClaim(null);
                    }
                  }}
                  className="p-2 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                  title="Pointer / Reset Selection"
                >
                  <MousePointer className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    if (selectedEntity) {
                      handleExploreNeighbourhood(selectedEntity.id);
                    } else if (entitiesList[0]) {
                      handleExploreNeighbourhood(entitiesList[0].id);
                    }
                  }}
                  className="p-2 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                  title="Explore Neighbourhood"
                >
                  <Network className="w-4 h-4 text-[#D97757]" />
                </button>
                <button
                  onClick={() => {
                    if (selectedEntity) {
                      handleFocusEntity(selectedEntity);
                    } else if (entitiesList[0]) {
                      handleFocusEntity(entitiesList[0]);
                    }
                  }}
                  className="p-2 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                  title="Focus Selected Entity"
                >
                  <Crosshair className="w-4 h-4 text-[#6B8AFD]" />
                </button>
                <button
                  onClick={() => cameraRef.current.fitGraph(50)}
                  className="p-2 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                  title="Fit Graph to Viewport"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>

              {/* FLOATING ZOOM CONTROLS (BOTTOM-LEFT) */}
              <div className="absolute bottom-4 left-4 z-10 flex flex-col space-y-1 p-1 rounded-xl bg-[#1B1B19]/90 border border-[#343430] backdrop-blur-md shadow-lg pointer-events-auto">
                <button
                  onClick={() => cameraRef.current.zoomIn()}
                  className="p-1.5 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                  title="Zoom In"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  onClick={() => cameraRef.current.zoomOut()}
                  className="p-1.5 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setIsFullscreen(!isFullscreen)}
                  className="p-1.5 rounded-lg hover:bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                  title="Toggle Fullscreen"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>

              {/* INTERACTIVE MINIMAP (LOWER LEFT, NEXT TO CONTROLS) */}
              <div className="absolute bottom-4 left-16 z-10 pointer-events-auto">
                <GraphMinimap cy={cyInstance} />
              </div>
            </div>

            {/* COLLAPSIBLE CONTEXTUAL INSPECTOR (DESKTOP RIGHT) */}
            {selectedEntity && (
              <AtlasEntityInspector
                entity={selectedEntity}
                claims={claimsList}
                entities={entitiesList}
                evidenceList={evidenceList}
                documents={documentsList}
                onClose={() => {
                  setSelectedEntity(null);
                  if (cyRef.current) {
                    cyRef.current.elements().removeClass('selected subdued highlighted');
                  }
                }}
                onSelectEntity={handleFocusEntity}
                onSelectClaim={handleFocusRelationship}
                onExploreNeighbourhood={handleExploreNeighbourhood}
              />
            )}

            {selectedClaim && (
              <AtlasRelationshipInspector
                claim={selectedClaim}
                entities={entitiesList}
                evidenceList={evidenceList}
                documents={documentsList}
                onClose={() => {
                  setSelectedClaim(null);
                  if (cyRef.current) {
                    cyRef.current.elements().removeClass('selected subdued highlighted');
                  }
                }}
                onFocusRelationship={handleFocusRelationship}
                onSelectEntity={handleFocusEntity}
                onNavigateToInvestigation={onNavigateToInvestigation}
              />
            )}
          </>
        )}

        {/* TABLE VIEW MODE */}
        {viewMode === 'table' && (
          <AtlasTableView
            entities={entitiesList}
            claims={claimsList}
            evidenceList={evidenceList}
            documents={documentsList}
            onSelectEntityInGraph={(ent: Entity) => {
              setViewMode('graph');
              handleFocusEntity(ent);
            }}
            onSelectClaimInGraph={(clm) => {
              setViewMode('graph');
              handleFocusRelationship(clm);
            }}
          />
        )}

        {/* TIMELINE VIEW MODE */}
        {viewMode === 'timeline' && (
          <AtlasTimelineView
            documents={documentsList}
            claims={claimsList}
            entities={entitiesList}
            onSelectEntityInGraph={(ent: Entity) => {
              setViewMode('graph');
              handleFocusEntity(ent);
            }}
            onSelectClaimInGraph={(clm) => {
              setViewMode('graph');
              handleFocusRelationship(clm);
            }}
          />
        )}
      </div>

      {/* 5. CORPUS ANALYTICS FOOTER */}
      <AtlasAnalyticsFooter
        metrics={analyticsMetrics}
        onSelectContradictions={handleSelectContradictions}
        onFocusCentralEntity={(id) => {
          const ent = entitiesList.find((e) => e.id === id);
          if (ent) handleFocusEntity(ent);
        }}
      />

      {/* PATH DISCOVERY MODAL */}
      <AtlasPathDiscoveryModal
        isOpen={isPathDiscoveryOpen}
        onClose={() => setIsPathDiscoveryOpen(false)}
        entities={entitiesList}
        claims={claimsList}
        onPlayPathCinematic={handlePlayPathCinematic}
        onHighlightPath={handleHighlightPath}
      />

      {/* ADVANCED FILTER MODAL */}
      <AtlasAdvancedFilterModal
        isOpen={isAdvancedFilterOpen}
        onClose={() => setIsAdvancedFilterOpen(false)}
        filters={advancedFilters}
        onFiltersChange={setAdvancedFilters}
        onResetFilters={() =>
          setAdvancedFilters({
            entityTypes: {
              PERSON: true,
              ORGANIZATION: true,
              PROJECT: true,
              TECHNOLOGY: true,
              LOCATION: true,
              PUBLICATION: true,
              CONCEPT: true,
            },
            selectedPredicates: new Set<string>(),
            polarity: 'ALL',
            contradictionOnly: false,
            minConfidence: 0,
            hasEvidenceOnly: false,
          })
        }
        availablePredicates={availablePredicates}
      />
    </div>
  );
};
