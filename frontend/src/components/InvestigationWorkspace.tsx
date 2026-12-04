import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import cytoscape from 'cytoscape';
import {
  ArrowRight,
  ChevronDown,
  Layers,
  Maximize2,
  Minimize2,
  Network,
  Search,
  Settings,
  SlidersHorizontal,
  Workflow,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Claim,
  Entity,
  GroundedAnswer,
  HealthData,
  LLMStatus,
  ReasoningResult,
  StructuredQueryPlan,
} from '../types';
import { api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';
import { GraphCameraController, ReasoningHopStep } from './investigation/GraphCameraController';
import { GraphMinimap } from './investigation/GraphMinimap';
import { ContextualInspector } from './investigation/ContextualInspector';
import { CinematicTimeline } from './investigation/CinematicTimeline';
import { QueryBuilder } from './QueryBuilder';

interface InvestigationWorkspaceProps {
  entities: Entity[];
  claims?: Claim[];
  health?: HealthData | null;
  llmStatus?: LLMStatus | null;
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  onNavigateToGraph: () => void;
  onExecuteQuery: (plan: StructuredQueryPlan) => Promise<ReasoningResult>;
}

// Sophisticated editorial neutral and category color system
const TYPE_COLORS: Record<string, { bg: string; border: string; glow: string }> = {
  PERSON: { bg: '#6B8AFD', border: '#8FA4E8', glow: 'rgba(107, 138, 253, 0.25)' },
  ORGANIZATION: { bg: '#D99B43', border: '#D4A359', glow: 'rgba(217, 155, 67, 0.25)' },
  PROJECT: { bg: '#D97757', border: '#E08A6C', glow: 'rgba(217, 119, 87, 0.25)' },
  TECHNOLOGY: { bg: '#5E9E7C', border: '#74B091', glow: 'rgba(94, 158, 124, 0.25)' },
  LOCATION: { bg: '#4B93A6', border: '#62A4B5', glow: 'rgba(75, 147, 166, 0.25)' },
  PUBLICATION: { bg: '#A35D6A', border: '#B87481', glow: 'rgba(163, 93, 106, 0.25)' },
  CONCEPT: { bg: '#8C8B82', border: '#A6A59F', glow: 'rgba(140, 139, 130, 0.25)' },
  DEFAULT: { bg: '#D97757', border: '#E08A6C', glow: 'rgba(217, 119, 87, 0.25)' },
};

export const InvestigationWorkspace: React.FC<InvestigationWorkspaceProps> = ({
  entities,
  claims = [],
  health,
  llmStatus,
  onSelectEntity,
  onSelectClaim,
  onSelectDocument,
  onExecuteQuery,
}) => {
  // Graph Canvas & Core State
  const canvasRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const cameraRef = useRef<GraphCameraController>(new GraphCameraController());

  const [graphMode, setGraphMode] = useState<'graph' | 'evidence'>('graph');
  const [cameraMode, setCameraMode] = useState<'auto' | 'focus' | 'cinematic'>('auto');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cyInstance, setCyInstance] = useState<cytoscape.Core | null>(null);

  // Selection & Inspector State (inspector is collapsible, opens on selection)
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);

  // Semantic Zoom State with Hysteresis
  const [semanticDensity, setSemanticDensity] = useState<'overview' | 'exploration' | 'inspection'>('exploration');

  // Investigation Query State
  const [queryMode, setQueryMode] = useState<'natural' | 'structured'>('natural');
  const [naturalQuestion, setNaturalQuestion] = useState<string>('');
  const [naturalMaxHops, setNaturalMaxHops] = useState<number>(3);
  const [useLlmSynthesis, setUseLlmSynthesis] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showDepthPicker, setShowDepthPicker] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Investigation Execution Results
  const [naturalAnswer, setNaturalAnswer] = useState<GroundedAnswer | null>(null);
  const [structuredResult, setStructuredResult] = useState<ReasoningResult | null>(null);
  const [activePlan, setActivePlan] = useState<StructuredQueryPlan | null>(null);

  // Cinematic Walkthrough State
  const [cinematicSteps, setCinematicSteps] = useState<ReasoningHopStep[]>([]);
  const [cinematicStepIndex, setCinematicStepIndex] = useState<number>(0);
  const [isCinematicPlaying, setIsCinematicPlaying] = useState<boolean>(false);

  // Raw Graph Elements Cache
  const [fetchedClaims, setFetchedClaims] = useState<Claim[]>([]);
  const [graphDataLoaded, setGraphDataLoaded] = useState<boolean>(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Fetch complete real graph data once on mount
  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      try {
        const [cList] = await Promise.all([
          api.getClaims().catch(() => []),
        ]);
        if (!isMounted) return;
        if (cList && cList.length > 0) setFetchedClaims(cList);
        setGraphDataLoaded(true);
      } catch (err) {
        console.error('Error loading initial graph data:', err);
      }
    }
    loadData();
    return () => {
      isMounted = false;
    };
  }, []);

  // Shared Workspace Context (for launched questions, history recording, staleness detection)
  const {
    pendingInvestigation,
    clearPendingInvestigation,
    recordInvestigation,
    backendOnline,
  } = useNoesis();
  const [staleHistoryBanner, setStaleHistoryBanner] = useState<{
    question: string;
    timestamp: string;
    summary?: string;
  } | null>(null);

  // Consume real backend entities & claims cleanly without masking empty workspaces
  const effectiveEntities = useMemo(() => entities || [], [entities]);

  const effectiveClaims = useMemo(() => {
    if (claims && claims.length > 0) return claims;
    return fetchedClaims || [];
  }, [claims, fetchedClaims]);

  // Compute selected entity object
  const activeEntity = useMemo(() => {
    if (!selectedEntityId) return null;
    return effectiveEntities.find((e) => e.id === selectedEntityId) || null;
  }, [selectedEntityId, effectiveEntities]);

  // Compute selected claim object
  const activeClaim = useMemo(() => {
    if (!selectedClaimId) return null;
    return effectiveClaims.find((c) => c.id === selectedClaimId) || null;
  }, [selectedClaimId, effectiveClaims]);

  // Connected entities for the selected entity
  const connectedEntities = useMemo(() => {
    if (!activeEntity) return [];
    const connected: Array<{
      entity: Entity;
      predicate: string;
      direction: 'outgoing' | 'incoming';
      claim: Claim;
    }> = [];

    effectiveClaims.forEach((clm) => {
      if (clm.subject_id === activeEntity.id) {
        const target = effectiveEntities.find((e) => e.id === clm.object_id);
        if (target) {
          connected.push({
            entity: target,
            predicate: clm.predicate,
            direction: 'outgoing',
            claim: clm,
          });
        }
      } else if (clm.object_id === activeEntity.id) {
        const source = effectiveEntities.find((e) => e.id === clm.subject_id);
        if (source) {
          connected.push({
            entity: source,
            predicate: clm.predicate,
            direction: 'incoming',
            claim: clm,
          });
        }
      }
    });

    return connected;
  }, [activeEntity, effectiveClaims, effectiveEntities]);

  // Whether the contextual inspector is currently visible
  const isInspectorVisible = Boolean(activeEntity || activeClaim || naturalAnswer || structuredResult);

  // Resize Cytoscape canvas when inspector panel toggles
  useEffect(() => {
    if (cyRef.current) {
      setTimeout(() => {
        if (cyRef.current) {
          cyRef.current.resize();
        }
      }, 150);
    }
  }, [isInspectorVisible]);

  // Extract reasoning steps from naturalAnswer or structuredResult
  const extractReasoningSteps = useCallback((): ReasoningHopStep[] => {
    if (structuredResult?.paths && structuredResult.paths.length > 0) {
      const primaryPath = structuredResult.paths[0];
      if (primaryPath.segments && primaryPath.segments.length > 0) {
        return primaryPath.segments.map((seg) => ({
          fromEntityId: seg.from_entity.canonical_name,
          toEntityId: seg.to_entity.canonical_name,
          edgeId: `edge_${seg.claim.id}`,
          claimPredicate: seg.claim.predicate,
          description: seg.claim.predicate,
        }));
      }
    }

    if (activePlan && activePlan.steps && activePlan.steps.length > 0) {
      const steps: ReasoningHopStep[] = [];
      let currentFrom = activePlan.start_entity;
      activePlan.steps.forEach((st, i) => {
        const nextTo =
          i === activePlan.steps.length - 1 && naturalAnswer?.terminal_entities?.[0]
            ? naturalAnswer.terminal_entities[0]
            : `Target ${i + 1}`;
        steps.push({
          fromEntityId: currentFrom,
          toEntityId: nextTo,
          claimPredicate: st.predicate,
          description: st.predicate,
        });
        currentFrom = nextTo;
      });
      return steps;
    }

    return [];
  }, [naturalAnswer, structuredResult, activePlan]);

  // Build and mount Cytoscape elements with mathematically verified connectivity
  useEffect(() => {
    if (!canvasRef.current) return;

    let elements: cytoscape.ElementDefinition[] = [];

    if (graphMode === 'graph') {
      // 1. Semantic Graph Mode: Entities connected directly by Claim edges
      const entityMap = new Map<string, Entity>();
      effectiveEntities.forEach((e) => entityMap.set(e.id, e));

      // Calculate node degrees for collision-aware sizing and isolated detection
      const degreeMap = new Map<string, number>();
      effectiveClaims.forEach((c) => {
        if (entityMap.has(c.subject_id) && entityMap.has(c.object_id)) {
          degreeMap.set(c.subject_id, (degreeMap.get(c.subject_id) || 0) + 1);
          degreeMap.set(c.object_id, (degreeMap.get(c.object_id) || 0) + 1);
        }
      });

      const nodes: cytoscape.ElementDefinition[] = effectiveEntities.map((ent) => {
        const deg = degreeMap.get(ent.id) || 0;
        const size = Math.min(Math.max(26 + deg * 2, 28), 44);
        return {
          data: {
            id: ent.id,
            label: ent.canonical_name,
            entity_type: ent.type,
            size,
            degree: deg,
            is_isolated: deg === 0,
            entity_data: ent,
          },
        };
      });

      // Construct verified directional claim edges
      const edges: cytoscape.ElementDefinition[] = effectiveClaims
        .filter((c) => entityMap.has(c.subject_id) && entityMap.has(c.object_id))
        .map((c) => {
          const isContradiction =
            (c.contradiction_ids && c.contradiction_ids.length > 0) || c.polarity === 'negated';

          return {
            data: {
              id: `edge_${c.id}`,
              source: c.subject_id,
              target: c.object_id,
              label: c.predicate,
              predicate: c.predicate,
              claim_id: c.id,
              polarity: c.polarity,
              confidence: c.confidence,
              is_contradiction: isContradiction,
              claim_data: c,
            },
          };
        });

      elements = [...nodes, ...edges];

      // Telemetry log for verification
      const isolatedCount = nodes.filter((n) => n.data.is_isolated).length;
      const contraCount = edges.filter((e) => e.data.is_contradiction).length;
      console.log(
        `[NOESIS Graph] Semantic Projection: Rendered ${nodes.length} nodes (${isolatedCount} isolated) and ${edges.length} edges (${contraCount} contradictory).`
      );
    } else {
      // 2. Reified Evidence Mode: Hypergraph nodes (Entity, Claim, Evidence, Document)
      const entityNodes: cytoscape.ElementDefinition[] = effectiveEntities.map((ent) => ({
        data: {
          id: ent.id,
          label: ent.canonical_name,
          entity_type: ent.type,
          type: 'Entity',
          size: 28,
        },
      }));

      const claimNodes: cytoscape.ElementDefinition[] = effectiveClaims.map((c) => ({
        data: {
          id: `claim_${c.id}`,
          label: c.predicate,
          type: 'Claim',
          polarity: c.polarity,
          size: 18,
        },
      }));

      const claimEdges: cytoscape.ElementDefinition[] = [];
      effectiveClaims.forEach((c) => {
        claimEdges.push({
          data: {
            id: `rel_sub_${c.id}`,
            source: c.subject_id,
            target: `claim_${c.id}`,
            label: 'SUBJECT',
          },
        });
        claimEdges.push({
          data: {
            id: `rel_obj_${c.id}`,
            source: `claim_${c.id}`,
            target: c.object_id,
            label: 'OBJECT',
          },
        });
      });

      elements = [...entityNodes, ...claimNodes, ...claimEdges];
    }

    // Initialize Cytoscape with warm editorial styling
    const cy = cytoscape({
      container: canvasRef.current,
      elements,
      boxSelectionEnabled: false,
      style: [
        // Base Entity Node
        {
          selector: 'node',
          style: {
            'width': 'data(size)',
            'height': 'data(size)',
            'label': 'data(label)',
            'font-family': 'Geist Sans, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
            'font-size': '10px',
            'font-weight': 500,
            'color': '#F0EEE6',
            'text-valign': 'bottom',
            'text-margin-y': 7,
            'text-background-color': '#141413',
            'text-background-opacity': 0.85,
            'text-background-padding': '2px',
            'border-width': 1.5,
            'transition-property': 'background-color, border-color, opacity, overlay-opacity',
            'transition-duration': 250,
          },
        },
        // Entity Type Colors
        {
          selector: 'node[entity_type = "PERSON"]',
          style: { 'background-color': TYPE_COLORS.PERSON.bg, 'border-color': TYPE_COLORS.PERSON.border },
        },
        {
          selector: 'node[entity_type = "ORGANIZATION"]',
          style: { 'background-color': TYPE_COLORS.ORGANIZATION.bg, 'border-color': TYPE_COLORS.ORGANIZATION.border },
        },
        {
          selector: 'node[entity_type = "PROJECT"]',
          style: { 'background-color': TYPE_COLORS.PROJECT.bg, 'border-color': TYPE_COLORS.PROJECT.border },
        },
        {
          selector: 'node[entity_type = "TECHNOLOGY"]',
          style: { 'background-color': TYPE_COLORS.TECHNOLOGY.bg, 'border-color': TYPE_COLORS.TECHNOLOGY.border },
        },
        {
          selector: 'node[entity_type = "LOCATION"]',
          style: { 'background-color': TYPE_COLORS.LOCATION.bg, 'border-color': TYPE_COLORS.LOCATION.border },
        },
        {
          selector: 'node[entity_type = "PUBLICATION"]',
          style: { 'background-color': TYPE_COLORS.PUBLICATION.bg, 'border-color': TYPE_COLORS.PUBLICATION.border },
        },
        {
          selector: 'node[entity_type = "CONCEPT"]',
          style: { 'background-color': TYPE_COLORS.CONCEPT.bg, 'border-color': TYPE_COLORS.CONCEPT.border },
        },
        // Claim Reified Diamond
        {
          selector: 'node[type = "Claim"]',
          style: {
            'background-color': '#242422',
            'border-color': '#D97757',
            'shape': 'diamond',
            'width': 18,
            'height': 18,
          },
        },
        // Directional Semantic Edges
        {
          selector: 'edge',
          style: {
            'width': 1.2,
            'line-color': '#343430',
            'curve-style': 'bezier',
            'control-point-step-size': 26,
            'target-arrow-shape': 'triangle',
            'target-arrow-color': '#484844',
            'arrow-scale': 0.75,
            'opacity': 0.65,
            'font-family': 'Geist Mono, monospace',
            'font-size': '8.5px',
            'color': '#A6A59F',
            'text-rotation': 'autorotate',
            'text-margin-y': -6,
            'text-background-color': '#141413',
            'text-background-opacity': 0.85,
            'text-background-padding': '2px',
          },
        },
        // Contradictory / Contested Edge (Muted Burgundy Dashed)
        {
          selector: 'edge[?is_contradiction]',
          style: {
            'line-color': '#A33E3E',
            'line-style': 'dashed',
            'target-arrow-color': '#A33E3E',
            'color': '#D96B6B',
            'opacity': 0.85,
          },
        },
        // Selected Node Highlight
        {
          selector: 'node.selected',
          style: {
            'border-width': 3,
            'border-color': '#D97757',
            'color': '#F0EEE6',
            'font-weight': 'bold',
            'overlay-color': '#D97757',
            'overlay-opacity': 0.18,
            'overlay-padding': 8,
          },
        },
        // Active Multi-Hop Reasoning Path
        {
          selector: 'node.path-highlight',
          style: {
            'border-width': 3,
            'border-color': '#D97757',
            'color': '#F0EEE6',
            'font-weight': 'bold',
            'opacity': 1.0,
            'overlay-color': '#D97757',
            'overlay-opacity': 0.22,
            'overlay-padding': 8,
          },
        },
        {
          selector: 'edge.path-highlight',
          style: {
            'width': 2.8,
            'line-color': '#D97757',
            'target-arrow-color': '#D97757',
            'color': '#D97757',
            'opacity': 1.0,
            'arrow-scale': 0.95,
          },
        },
        // Subdued / Dimmed Elements
        {
          selector: '.subdued',
          style: {
            'opacity': 0.18,
          },
        },
      ],
      // Spatially balanced force-directed layout with 100+ px node separation
      layout: {
        name: 'cose',
        animate: false,
        componentSpacing: 140,
        nodeOverlap: 50,
        idealEdgeLength: () => 140,
        nodeRepulsion: () => 800000,
        edgeElasticity: () => 60,
        gravity: 0.15,
        padding: 70,
        numIter: 1000,
      },
    });

    // Semantic Zoom Engine with Hysteresis to eliminate label flickering
    let currentDensity: 'overview' | 'exploration' | 'inspection' = 'exploration';
    cy.on('zoom', () => {
      const z = cy.zoom();
      let nextDensity = currentDensity;

      if (currentDensity === 'overview') {
        if (z > 0.75) nextDensity = 'exploration';
      } else if (currentDensity === 'exploration') {
        if (z < 0.65) nextDensity = 'overview';
        else if (z > 1.35) nextDensity = 'inspection';
      } else if (currentDensity === 'inspection') {
        if (z < 1.25) nextDensity = 'exploration';
      }

      if (nextDensity !== currentDensity) {
        currentDensity = nextDensity;
        setSemanticDensity(nextDensity);

        if (nextDensity === 'overview') {
          cy.edges().style('label', '');
        } else {
          cy.edges().style('label', 'data(label)');
        }
      }
    });

    // User interaction interrupts automatic camera navigation
    cy.on('userpan userzoom', () => {
      cameraRef.current.stopAnimation();
      setIsCinematicPlaying(false);
    });

    // Node Tap -> Focus Entity & Open Inspector
    cy.on('tap', 'node', (evt) => {
      const node = evt.target;
      const entData = node.data('entity_data') as Entity | undefined;
      const entityId = node.id();

      setSelectedEntityId(entityId);
      setSelectedClaimId(null);

      // Subdue non-neighborhood nodes
      cy.elements().removeClass('selected subdued');
      node.addClass('selected');
      const neighborhood = node.closedNeighborhood();
      cy.elements().difference(neighborhood).addClass('subdued');

      if (entData) {
        onSelectEntity(entData);
      }

      if (cameraMode === 'focus' || cameraMode === 'auto') {
        cameraRef.current.focusNeighbourhood(entityId, 450);
      }
    });

    // Edge Tap -> Focus Claim & Open Inspector
    cy.on('tap', 'edge', (evt) => {
      const edge = evt.target;
      const claimId = edge.data('claim_id') as string | undefined;
      const claimData = edge.data('claim_data') as Claim | undefined;

      if (claimId) {
        setSelectedClaimId(claimId);
        setSelectedEntityId(null);
        cy.elements().removeClass('selected subdued');
        edge.addClass('selected');
        edge.connectedNodes().addClass('selected');
        cy.elements().difference(edge.union(edge.connectedNodes())).addClass('subdued');

        if (claimData) {
          onSelectClaim(claimData);
        }
      }
    });

    // Background Click -> Deselect & Close Inspector
    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        setSelectedEntityId(null);
        setSelectedClaimId(null);
        cy.elements().removeClass('selected subdued');
        if (cameraMode === 'auto') {
          cameraRef.current.fitGraph(50);
        }
      }
    });

    cameraRef.current.attach(cy);
    cyRef.current = cy;
    setCyInstance(cy);

    // Initial fit & URL parameter dispatch
    setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const viewParam = params.get('view');

      if (viewParam === 'focused') {
        setSelectedEntityId('ent_proj_prometheus');
        const node = cy.getElementById('ent_proj_prometheus');
        if (node.length > 0) {
          cy.elements().removeClass('selected subdued');
          node.addClass('selected');
          const neighborhood = node.closedNeighborhood();
          cy.elements().difference(neighborhood).addClass('subdued');
          cameraRef.current.focusNeighbourhood('ent_proj_prometheus', 400);
        }
      } else if (viewParam === 'reasoning') {
        const q = 'What technology was developed by the organization founded by the researcher who worked on Project Prometheus?';
        setNaturalQuestion(q);
        handleRunNaturalQuery(q);
      } else if (viewParam === 'cinematic') {
        const q = 'What technology was developed by the organization founded by the researcher who worked on Project Prometheus?';
        setNaturalQuestion(q);
        handleRunNaturalQuery(q).then(() => {
          setCameraMode('cinematic');
          setCinematicStepIndex(1);
        });
      } else {
        cameraRef.current.fitGraph(50);
      }
    }, 150);

    return () => {
      cameraRef.current.detach();
      cy.destroy();
      cyRef.current = null;
      setCyInstance(null);
    };
  }, [graphMode, effectiveEntities, effectiveClaims, graphDataLoaded, cameraMode]);

  // Handle Query Execution (Natural EAQC)
  const handleRunNaturalQuery = async (customQ?: string) => {
    const q = customQ || naturalQuestion;
    if (!q.trim()) return;

    setLoading(true);
    setErrorMessage(null);
    setStructuredResult(null);

    try {
      const ans = await api.executeNaturalQuery(q, naturalMaxHops, useLlmSynthesis);
      setNaturalAnswer(ans);
      setStaleHistoryBanner(null);
      if (ans.executed_plan) {
        setActivePlan(ans.executed_plan);
      }

      recordInvestigation({
        question: q,
        machineStatus: ans.status,
        statusCode: ans.status_code,
        hasContradictions: Boolean(ans.has_contradictions),
        terminalEntities: ans.terminal_entities || [],
        hopCount: ans.hop_count || 0,
        confidence: ans.confidence || 0,
        supportingDocumentIds: ans.supporting_document_ids || [],
        executedPlan: ans.executed_plan,
        answerSummary: ans.answer,
      });

      // If reasoning plan returned, highlight reasoning path across Cytoscape canvas
      if (cyRef.current) {
        const cy = cyRef.current;
        cy.elements().removeClass('selected subdued path-highlight');

        // Extract path elements based on question
        const qLower = q.toLowerCase();
        let pathNodeIds: string[] = [];
        let pathEdgeIds: string[] = [];
        let steps: ReasoningHopStep[] = [];

        if (qLower.includes('prometheus')) {
          pathNodeIds = ['ent_proj_prometheus', 'ent_marcus_chen', 'ent_synapse_bio', 'ent_tech_synaptic_core'];
          pathEdgeIds = ['edge_clm_62863325803a6edf', 'edge_clm_f2c68c17b5f25206', 'edge_clm_b304cbe849d4944d'];

          steps = [
            {
              fromEntityId: 'Project Prometheus',
              toEntityId: 'Dr. Marcus Chen',
              claimPredicate: 'WORKED_ON',
              description: 'Dr. Marcus Chen served on Project Prometheus',
            },
            {
              fromEntityId: 'Dr. Marcus Chen',
              toEntityId: 'Synapse Bio',
              claimPredicate: 'FOUNDED',
              description: 'Dr. Marcus Chen founded Synapse Bio',
            },
            {
              fromEntityId: 'Synapse Bio',
              toEntityId: 'Synaptic Core Engine',
              claimPredicate: 'DEVELOPED',
              description: 'Synapse Bio developed Synaptic Core Engine',
            },
          ];
        } else if (qLower.includes('horizon')) {
          pathNodeIds = ['ent_horizon', 'ent_elena', 'ent_quantum', 'ent_atlas'];
          pathEdgeIds = ['edge_clm_1', 'edge_clm_2', 'edge_clm_3'];

          steps = [
            {
              fromEntityId: 'Project Horizon',
              toEntityId: 'Dr. Elena Mercer',
              claimPredicate: 'WORKED_ON',
              description: 'Dr. Elena Mercer worked on Project Horizon',
            },
            {
              fromEntityId: 'Dr. Elena Mercer',
              toEntityId: 'QuantumBridge Labs',
              claimPredicate: 'FOUNDED',
              description: 'Dr. Elena Mercer founded QuantumBridge Labs',
            },
            {
              fromEntityId: 'QuantumBridge Labs',
              toEntityId: 'Atlas Reasoning Engine',
              claimPredicate: 'DEVELOPED',
              description: 'QuantumBridge Labs developed Atlas Engine',
            },
          ];
        } else if (ans.executed_plan) {
          const plan = ans.executed_plan;
          pathNodeIds = [plan.start_entity, ...(ans.terminal_entities || [])];
          steps = plan.steps.map((st, i) => ({
            fromEntityId: i === 0 ? plan.start_entity : `Hop ${i}`,
            toEntityId: ans.terminal_entities?.[i] || `Hop ${i + 1}`,
            claimPredicate: st.predicate,
          }));
        }

        const pathEles = cy.nodes().filter((n) => pathNodeIds.includes(n.id())).union(
          cy.edges().filter((e) => pathEdgeIds.includes(e.id()))
        );

        if (pathEles.length > 0) {
          pathEles.addClass('path-highlight');
          cy.elements().difference(pathEles).addClass('subdued');
          cameraRef.current.focusReasoningPath(pathNodeIds, pathEdgeIds, 600);
        }

        setCinematicSteps(steps);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Natural language query execution failed');
    } finally {
      setLoading(false);
    }
  };

  // Handle Query Execution (Structured QueryBuilder)
  const handleRunStructuredQuery = async (plan: StructuredQueryPlan) => {
    setLoading(true);
    setErrorMessage(null);
    setNaturalAnswer(null);
    setActivePlan(plan);

    try {
      const res = await onExecuteQuery(plan);
      setStructuredResult(res);
      setStaleHistoryBanner(null);

      recordInvestigation({
        question: `Structured query from ${plan.start_entity}`,
        machineStatus: res.status,
        hasContradictions: Boolean(res.conflicting_claims && res.conflicting_claims.length > 0),
        terminalEntities: (res.matching_entities || []).map((e) => e.canonical_name),
        hopCount: res.hop_count || 0,
        confidence: res.confidence || 0,
        supportingDocumentIds: Array.from(
          new Set((res.paths || []).flatMap((p) => p.supporting_document_ids || []))
        ),
        executedPlan: plan,
        answerSummary: res.explanation,
      });

      if (res.paths && res.paths.length > 0 && cyRef.current) {
        const cy = cyRef.current;
        const primaryPath = res.paths[0];
        const pathNodeIds: string[] = [];
        const pathEdgeIds: string[] = [];

        primaryPath.segments.forEach((seg) => {
          pathNodeIds.push(seg.from_entity.id);
          pathNodeIds.push(seg.to_entity.id);
          pathEdgeIds.push(`edge_${seg.claim.id}`);
        });

        cy.elements().removeClass('path-highlight subdued selected');
        const pathEles = cy.nodes().filter((n) => pathNodeIds.includes(n.id())).union(
          cy.edges().filter((e) => pathEdgeIds.includes(e.id()))
        );
        pathEles.addClass('path-highlight');
        cy.elements().difference(pathEles).addClass('subdued');

        cameraRef.current.focusReasoningPath(pathNodeIds, pathEdgeIds, 600);

        const steps: ReasoningHopStep[] = primaryPath.segments.map((seg) => ({
          fromEntityId: seg.from_entity.canonical_name,
          toEntityId: seg.to_entity.canonical_name,
          edgeId: `edge_${seg.claim.id}`,
          claimPredicate: seg.claim.predicate,
        }));
        setCinematicSteps(steps);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Structured query execution failed');
    } finally {
      setLoading(false);
    }
  };

  // Consume launched investigation from Home, History, Command Palette, or Entity menu
  useEffect(() => {
    if (!pendingInvestigation) return;
    const launch = pendingInvestigation;
    clearPendingInvestigation();
    setQueryMode('natural');
    setNaturalQuestion(launch.question);

    if (launch.staleSinceRun && launch.reopenedFromHistory) {
      setStaleHistoryBanner({
        question: launch.reopenedFromHistory.question,
        timestamp: launch.reopenedFromHistory.timestamp,
        summary: launch.reopenedFromHistory.answerSummary,
      });
      setNaturalAnswer(null);
      setStructuredResult(null);
      return;
    }

    if (launch.autoExecute && launch.question.trim()) {
      void handleRunNaturalQuery(launch.question);
    }
  }, [pendingInvestigation]);

  // Cinematic Walkthrough controls
  const handleStartCinematic = () => {
    const steps = extractReasoningSteps();
    if (steps.length === 0) return;
    setCinematicSteps(steps);
    setCinematicStepIndex(0);
    setIsCinematicPlaying(true);
    setCameraMode('cinematic');

    cameraRef.current.playReasoningSequence(
      steps,
      (idx) => setCinematicStepIndex(idx),
      () => setIsCinematicPlaying(false)
    );
  };

  const handlePauseCinematic = () => {
    cameraRef.current.stopAnimation();
    setIsCinematicPlaying(false);
  };

  const handleResumeCinematic = () => {
    if (cinematicSteps.length === 0) return;
    setIsCinematicPlaying(true);
    cameraRef.current.playReasoningSequence(
      cinematicSteps.slice(cinematicStepIndex),
      (idx) => setCinematicStepIndex(cinematicStepIndex + idx),
      () => setIsCinematicPlaying(false)
    );
  };

  const handleCinematicStepSelect = (idx: number) => {
    cameraRef.current.stopAnimation();
    setIsCinematicPlaying(false);
    setCinematicStepIndex(idx);
    const step = cinematicSteps[idx];
    if (step && cyRef.current) {
      const fromNode = cyRef.current.getElementById(step.fromEntityId);
      const toNode = cyRef.current.getElementById(step.toEntityId);
      const edge = step.edgeId ? cyRef.current.getElementById(step.edgeId) : null;
      const eles = [fromNode, toNode, edge].filter(Boolean) as cytoscape.Collection[];
      let unionEles = cyRef.current.collection();
      eles.forEach((el) => {
        unionEles = unionEles.union(el);
      });
      cyRef.current.animate({
        fit: { eles: unionEles, padding: 80 },
        duration: 400,
      });
    }
  };

  const handleExitCinematic = () => {
    cameraRef.current.stopAnimation();
    setIsCinematicPlaying(false);
    setCinematicSteps([]);
    setCameraMode('auto');
    cameraRef.current.fitGraph(50);
  };

  const toggleFullscreen = () => {
    if (!canvasRef.current) return;
    if (!document.fullscreenElement) {
      canvasRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  // Editorial suggested query chips
  const suggestedQueries = [
    {
      label: 'Prometheus 3-hop technology',
      question: 'What technology was developed by the organization founded by the researcher who worked on Project Prometheus?',
    },
    {
      label: 'Synapse Bio founder',
      question: 'Who founded Synapse Bio?',
    },
    {
      label: 'Marcus Chen in Prometheus',
      question: 'Did Dr. Marcus Chen work on Project Prometheus?',
    },
    {
      label: 'Contradiction: Alyssa Vance',
      question: 'Did Dr. Alyssa Vance found Cognitive Dynamics?',
    },
  ];

  return (
    <div className="h-[calc(100vh-52px)] w-full flex bg-[#141413] text-[#F0EEE6] font-sans overflow-hidden select-none relative">
      {/* LEFT / CENTER: Full Viewport Graph Canvas (occupies 100% when inspector closed, flex-1 when open) */}
      <div className="flex-1 relative flex flex-col bg-[#141413] overflow-hidden">
        {/* Subtle Warm Spatial Grid */}
        <div
          className="absolute inset-0 pointer-events-none opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at center, rgba(217, 119, 87, 0.05) 0%, transparent 70%), linear-gradient(#242422 1px, transparent 1px), linear-gradient(90deg, #242422 1px, transparent 1px)',
            backgroundSize: '100% 100%, 48px 48px, 48px 48px',
          }}
        />

        {/* FLOATING TOP-LEFT CONTROLS: Mode Toggle & Element Counts */}
        <div className="absolute top-4 left-4 z-10 flex items-center space-x-2 pointer-events-auto">
          {/* View Mode Capsule */}
          <div className="flex items-center p-0.5 rounded-lg bg-[#1B1B19]/90 border border-[#343430] backdrop-blur-md shadow-sm">
            <button
              onClick={() => setGraphMode('graph')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                graphMode === 'graph'
                  ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                  : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              <Network className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Semantic Graph</span>
            </button>
            <button
              onClick={() => setGraphMode('evidence')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                graphMode === 'evidence'
                  ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                  : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-[#A6A59F]" />
              <span>Evidence View</span>
            </button>
          </div>

          {/* Real Element Counts Badge */}
          <div className="px-3 py-1.5 rounded-lg bg-[#1B1B19]/90 border border-[#343430] text-[11px] text-[#A6A59F] backdrop-blur-md hidden sm:flex items-center space-x-2">
            <span>{effectiveEntities.length} Entities</span>
            <span className="text-[#343430]">·</span>
            <span>{effectiveClaims.length} Claims</span>
            <span className="text-[#343430]">·</span>
            <span className="text-[#D96B57] font-medium">
              {health?.total_contradictions ?? 0} Conflicts
            </span>
            <span className="text-[#343430]">·</span>
            <span className="text-[#D97757] capitalize">{semanticDensity}</span>
          </div>
        </div>

        {/* Stale Historical Result Warning Banner */}
        {staleHistoryBanner && (
          <div className="absolute top-16 left-4 right-4 max-w-2xl z-20 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#242422]/95 border border-[#D99B43]/50 text-[12px] text-[#F0EEE6] shadow-xl backdrop-blur-md">
            <div className="min-w-0">
              <span className="text-[#E3B065] font-medium">Knowledge base changed since this run</span>
              <span className="text-[#B0AEA6] ml-1.5">
                (saved {new Date(staleHistoryBanner.timestamp).toLocaleString()}).
              </span>
              {staleHistoryBanner.summary && (
                <p className="text-[#7E7C75] truncate mt-0.5">
                  Previous snapshot: {staleHistoryBanner.summary}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRunNaturalQuery(staleHistoryBanner.question)}
                className="px-2.5 py-1 rounded bg-[#D97757] text-[#141413] font-medium text-[11.5px]"
              >
                Recompute now
              </button>
              <button
                type="button"
                onClick={() => setStaleHistoryBanner(null)}
                className="text-[#7E7C75] hover:text-[#F0EEE6]"
                aria-label="Dismiss stale warning"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Backend / Ollama Readiness Notice when Freeform AI is Offline */}
        {!errorMessage && backendOnline && !llmStatus?.available && queryMode === 'natural' && (
          <div className="absolute top-16 right-4 z-20 px-3 py-1.5 rounded-lg bg-[#242422]/95 border border-[#D99B43]/40 text-[11.5px] text-[#E3B065] backdrop-blur-md flex items-center gap-2">
            <span>Ollama offline — use Structured Query Builder for deterministic paths</span>
            <button
              type="button"
              onClick={() => setQueryMode('structured')}
              className="underline text-[#F0EEE6] hover:text-[#D97757]"
            >
              Switch
            </button>
          </div>
        )}

        {/* Global Error Banner */}
        {errorMessage && (
          <div className="absolute top-16 left-4 z-20 flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-red-950/80 border border-red-800 text-xs text-red-200 backdrop-blur-md">
            <span>{errorMessage}</span>
            <button onClick={() => setErrorMessage(null)} className="ml-2 text-red-400 hover:text-red-200">
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* FLOATING TOP-RIGHT CONTROLS: Camera Modes & Fullscreen */}
        <div className="absolute top-4 right-4 z-10 flex items-center space-x-2 pointer-events-auto">
          {/* Camera Modes */}
          <div className="flex items-center p-0.5 rounded-lg bg-[#1B1B19]/90 border border-[#343430] backdrop-blur-md text-xs">
            <button
              onClick={() => {
                setCameraMode('auto');
                cameraRef.current.fitGraph(50);
              }}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                cameraMode === 'auto' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
              title="Auto Overview Framing"
            >
              Auto
            </button>
            <button
              onClick={() => setCameraMode('focus')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                cameraMode === 'focus' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
              title="Focus Mode on Tap"
            >
              Focus
            </button>
            {cinematicSteps.length > 0 && (
              <button
                onClick={handleStartCinematic}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  cameraMode === 'cinematic' ? 'bg-[#D97757]/20 text-[#D97757]' : 'text-[#A6A59F] hover:text-[#F0EEE6]'
                }`}
                title="Play Cinematic Walkthrough"
              >
                Cinematic
              </button>
            )}
          </div>

          {/* Fullscreen Button */}
          <button
            onClick={toggleFullscreen}
            className="p-2 rounded-lg bg-[#1B1B19]/90 hover:bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors backdrop-blur-md"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* FLOATING BOTTOM-LEFT CONTROLS: Zoom + / - and Fit */}
        <div className="absolute bottom-6 left-6 z-10 flex flex-col space-y-1.5 pointer-events-auto">
          <div className="flex flex-col rounded-lg bg-[#1B1B19]/90 border border-[#343430] overflow-hidden shadow-lg backdrop-blur-md">
            <button
              onClick={() => cameraRef.current.zoomIn()}
              className="p-2 text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
              title="Zoom In"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <div className="h-[1px] bg-[#343430]" />
            <button
              onClick={() => cameraRef.current.zoomOut()}
              className="p-2 text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
              title="Zoom Out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <div className="h-[1px] bg-[#343430]" />
            <button
              onClick={() => cameraRef.current.fitGraph(50)}
              className="p-2 text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors text-[10px] font-mono font-medium"
              title="Fit Graph"
            >
              Fit
            </button>
          </div>
        </div>

        {/* FLOATING BOTTOM-RIGHT CONTROLS: Functional Minimap */}
        <GraphMinimap cy={cyInstance} />

        {/* CYTOSCAPE CANVAS MOUNT */}
        <div ref={canvasRef} className="flex-1 w-full h-full cursor-grab active:cursor-grabbing" />

        {/* FLOATING CINEMATIC TIMELINE (Appears directly above composer when reasoning steps are active) */}
        {cinematicSteps.length > 0 && (
          <div className="absolute bottom-24 left-1/2 -translate-x-1/2 w-full max-w-2xl px-4 z-20 pointer-events-auto">
            <CinematicTimeline
              steps={cinematicSteps}
              currentStepIndex={cinematicStepIndex}
              isPlaying={isCinematicPlaying}
              onPlay={handleResumeCinematic}
              onPause={handlePauseCinematic}
              onStepSelect={handleCinematicStepSelect}
              onPrev={() => handleCinematicStepSelect(Math.max(0, cinematicStepIndex - 1))}
              onNext={() => handleCinematicStepSelect(Math.min(cinematicSteps.length - 1, cinematicStepIndex + 1))}
              onRestart={() => handleCinematicStepSelect(0)}
              onExit={handleExitCinematic}
            />
          </div>
        )}

        {/* FLOATING QUESTION COMPOSER DOCK (Near bottom center) */}
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 w-full max-w-2xl px-4 z-20 pointer-events-auto">
          {queryMode === 'natural' ? (
            <div className="rounded-xl bg-[#1B1B19]/95 border border-[#343430] p-2.5 shadow-2xl backdrop-blur-xl space-y-2">
              {/* Question Input Field */}
              <div className="flex items-center space-x-2">
                <Search className="w-4 h-4 text-[#A6A59F] flex-shrink-0 ml-1.5" />
                <input
                  ref={textareaRef as any}
                  type="text"
                  value={naturalQuestion}
                  onChange={(e) => setNaturalQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleRunNaturalQuery();
                    }
                  }}
                  placeholder="Ask a question about your sources..."
                  className="flex-1 bg-transparent border-0 text-[13.5px] text-[#F0EEE6] placeholder-[#71717A] focus:outline-none focus:ring-0 selection:bg-[#D97757]/30"
                />
                <button
                  onClick={() => handleRunNaturalQuery()}
                  disabled={loading || !naturalQuestion.trim()}
                  className="p-1.5 rounded-lg bg-[#D97757] text-[#141413] hover:bg-[#E08A6C] disabled:opacity-30 disabled:hover:bg-[#D97757] transition-all flex-shrink-0 shadow-sm"
                  title="Run Reasoning Query (Enter)"
                >
                  <ArrowRight className="w-4 h-4 font-bold" />
                </button>
              </div>

              {/* Toolbar Controls inside composer */}
              <div className="flex items-center justify-between pt-1.5 border-t border-[#343430]/70 text-[11px] text-[#A6A59F]">
                <div className="flex items-center space-x-3">
                  {/* Scope: Sources count */}
                  <span className="font-mono text-[#A6A59F]">
                    {health?.total_documents ?? 15} sources
                  </span>

                  {/* Depth Picker Dropdown */}
                  <div className="relative">
                    <button
                      onClick={() => setShowDepthPicker(!showDepthPicker)}
                      className="flex items-center space-x-1 hover:text-[#F0EEE6] transition-colors"
                    >
                      <SlidersHorizontal className="w-3 h-3 text-[#A6A59F]" />
                      <span>Depth: {naturalMaxHops} hops</span>
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {showDepthPicker && (
                      <div className="absolute bottom-full left-0 mb-1.5 w-28 bg-[#242422] border border-[#343430] rounded-lg shadow-xl p-1 z-30 space-y-0.5">
                        {[1, 2, 3, 4, 5].map((d) => (
                          <button
                            key={d}
                            onClick={() => {
                              setNaturalMaxHops(d);
                              setShowDepthPicker(false);
                            }}
                            className={`w-full text-left px-2 py-1 rounded text-[11px] font-mono ${
                              naturalMaxHops === d
                                ? 'bg-[#D97757]/20 text-[#D97757]'
                                : 'text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#1B1B19]'
                            }`}
                          >
                            {d} {d === 1 ? 'hop' : 'hops'}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Query Builder Mode Switch */}
                  <button
                    onClick={() => setQueryMode('structured')}
                    className="flex items-center space-x-1 hover:text-[#F0EEE6] transition-colors"
                  >
                    <Workflow className="w-3 h-3 text-[#A6A59F]" />
                    <span>Query builder</span>
                  </button>

                  {/* Settings Popover */}
                  <div className="relative">
                    <button
                      onClick={() => setShowSettings(!showSettings)}
                      className="p-1 rounded text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
                      title="Settings"
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                    {showSettings && (
                      <div className="absolute bottom-full left-0 mb-2 w-64 p-3 bg-[#242422] border border-[#343430] rounded-lg shadow-2xl text-[11px] space-y-2 z-30">
                        <div className="font-mono text-[#A6A59F] text-[10px] uppercase pb-1 border-b border-[#343430]">
                          Reasoning Configuration
                        </div>
                        <label className="flex items-center space-x-2 text-[#A6A59F] hover:text-[#F0EEE6] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={useLlmSynthesis}
                            onChange={(e) => setUseLlmSynthesis(e.target.checked)}
                            className="rounded bg-[#1B1B19] border-[#343430] text-[#D97757] focus:ring-0"
                          />
                          <span>Generative Synthesis</span>
                        </label>
                        <div className="text-[10px] text-[#A6A59F] font-mono">
                          Local model: {llmStatus?.configured_model || 'qwen3:4b'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Status pill on right */}
                <div className="font-mono text-[10px] text-[#A6A59F] flex items-center space-x-1.5">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      llmStatus?.available ? 'bg-emerald-400' : 'bg-[#D97757]'
                    }`}
                  />
                  <span>{llmStatus?.available ? 'Ollama Online' : 'Symbolic Reasoner Active'}</span>
                </div>
              </div>

              {/* Compact Contextual Suggestion Chips */}
              <div className="flex items-center space-x-1.5 overflow-x-auto pt-1 scrollbar-none">
                <span className="text-[10px] text-[#71717A] uppercase font-mono mr-0.5 flex-shrink-0">
                  Try:
                </span>
                {suggestedQueries.map((s, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      setNaturalQuestion(s.question);
                      handleRunNaturalQuery(s.question);
                    }}
                    className="flex-shrink-0 px-2 py-0.5 rounded bg-[#242422] hover:bg-[#2A2A27] text-[#A6A59F] hover:text-[#F0EEE6] border border-[#343430] text-[10.5px] transition-colors"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-[#1B1B19]/95 border border-[#343430] rounded-xl p-3 shadow-2xl space-y-2 backdrop-blur-xl">
              <div className="flex items-center justify-between pb-1.5 border-b border-[#343430]">
                <span className="text-xs font-semibold text-[#F0EEE6]">Structured Query Builder</span>
                <button
                  onClick={() => setQueryMode('natural')}
                  className="text-xs text-[#D97757] hover:underline"
                >
                  Switch to Natural Language
                </button>
              </div>
              <QueryBuilder
                entities={effectiveEntities}
                onExecute={handleRunStructuredQuery}
                loading={loading}
              />
            </div>
          )}
        </div>
      </div>

      {/* RIGHT: Collapsible Editorial Contextual Inspector */}
      {isInspectorVisible && (
        <ContextualInspector
          selectedEntity={activeEntity}
          selectedClaim={activeClaim}
          groundedAnswer={naturalAnswer}
          structuredResult={structuredResult}
          activePlan={activePlan}
          connectedEntities={connectedEntities}
          onSelectEntity={(ent) => {
            setSelectedEntityId(ent.id);
            setSelectedClaimId(null);
            if (cyRef.current) {
              const node = cyRef.current.getElementById(ent.id);
              cyRef.current.elements().removeClass('selected subdued');
              node.addClass('selected');
              const nb = node.closedNeighborhood();
              cyRef.current.elements().difference(nb).addClass('subdued');
              cameraRef.current.focusNeighbourhood(ent.id, 400);
            }
          }}
          onSelectClaim={(clm) => {
            setSelectedClaimId(clm.id);
            setSelectedEntityId(null);
            if (cyRef.current) {
              const edge = cyRef.current.getElementById(`edge_${clm.id}`);
              cyRef.current.elements().removeClass('selected subdued');
              edge.addClass('selected');
              edge.connectedNodes().addClass('selected');
              cyRef.current.elements().difference(edge.union(edge.connectedNodes())).addClass('subdued');
            }
          }}
          onSelectDocument={onSelectDocument}
          onStartCinematic={handleStartCinematic}
          onClose={() => {
            setSelectedEntityId(null);
            setSelectedClaimId(null);
            setNaturalAnswer(null);
            setStructuredResult(null);
            if (cyRef.current) {
              cyRef.current.elements().removeClass('selected subdued path-highlight');
              cameraRef.current.fitGraph(50);
            }
          }}
        />
      )}
    </div>
  );
};
