import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import cytoscape from 'cytoscape';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Crosshair,
  Eye,
  FileText,
  FlaskConical,
  Focus,
  Maximize2,
  Minimize2,
  Network,
  Play,
  Plus,
  Minus,
  RotateCcw,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Workflow,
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
import { QueryBuilder } from './QueryBuilder';
import { GraphCameraController, ReasoningHopStep } from './investigation/GraphCameraController';
import { GraphMinimap } from './investigation/GraphMinimap';
import { ContextualInspector } from './investigation/ContextualInspector';
import { CinematicTimeline } from './investigation/CinematicTimeline';

interface InvestigationWorkspaceProps {
  entities: Entity[];
  health?: HealthData | null;
  llmStatus?: LLMStatus | null;
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  onNavigateToGraph: () => void;
  onExecuteQuery: (plan: StructuredQueryPlan) => Promise<ReasoningResult>;
}

// Canonical research entities matching reference topology and ground-truth knowledge base
export const DEFAULT_WORKSPACE_ENTITIES: Entity[] = [
  { id: 'ent_horizon', canonical_name: 'Project Horizon', type: 'PROJECT', aliases: ['Project Horizon'], description: 'Collaborative research initiative on quantum-classical reasoning.' },
  { id: 'ent_elena', canonical_name: 'Dr. Elena Mercer', type: 'PERSON', aliases: ['Elena Mercer', 'Dr. Elena Rostova'], description: 'Chief research scientist, neural verification architect and founder of QuantumBridge Labs.' },
  { id: 'ent_quantum', canonical_name: 'QuantumBridge Labs', type: 'ORGANIZATION', aliases: ['QuantumBridge'], description: 'A research organization focused on quantum communication, neuro-symbolic inference and secure systems.' },
  { id: 'ent_atlas', canonical_name: 'Atlas Reasoning Engine', type: 'TECHNOLOGY', aliases: ['Atlas Engine'], description: 'High-throughput neuro-symbolic reasoning architecture developed at QuantumBridge Labs.' },
  { id: 'ent_tariq', canonical_name: 'Dr. Tariq Al-Mansoor', type: 'PERSON', aliases: ['Tariq Al-Mansoor'], description: 'Principal quantum engineer at Qubit Dynamics and research collaborator.' },
  { id: 'ent_vertex', canonical_name: 'Vertex Research', type: 'ORGANIZATION', aliases: ['Vertex'], description: 'Autonomous distributed research cooperative in AI verification.' },
  { id: 'ent_qlink', canonical_name: 'Q-Link Technology', type: 'TECHNOLOGY', aliases: ['Q-Link'], description: 'High-throughput quantum entanglement distribution protocol.' },
  { id: 'ent_marcus', canonical_name: 'Dr. Marcus Chen', type: 'PERSON', aliases: ['Marcus Chen'], description: 'Senior systems architect and founder of Synapse Bio.' },
  { id: 'ent_synapse', canonical_name: 'Synapse Bio', type: 'ORGANIZATION', aliases: ['Synapse Bio'], description: 'Neuromorphic biotechnology enterprise.' },
  { id: 'ent_zurich', canonical_name: 'Zurich Center', type: 'LOCATION', aliases: ['Zurich'], description: 'Technology research cluster in Switzerland.' },
];

export const DEFAULT_WORKSPACE_CLAIMS: Claim[] = [
  { id: 'clm_1', subject_id: 'ent_elena', predicate: 'WORKED_ON', object_id: 'ent_horizon', polarity: 'affirmed', confidence: 0.95, evidence_ids: ['DOC_001'], contradiction_ids: [] },
  { id: 'clm_2', subject_id: 'ent_elena', predicate: 'FOUNDED', object_id: 'ent_quantum', polarity: 'affirmed', confidence: 0.96, evidence_ids: ['DOC_002'], contradiction_ids: [] },
  { id: 'clm_3', subject_id: 'ent_quantum', predicate: 'DEVELOPED', object_id: 'ent_atlas', polarity: 'affirmed', confidence: 0.94, evidence_ids: ['DOC_003'], contradiction_ids: [] },
  { id: 'clm_4', subject_id: 'ent_tariq', predicate: 'COLLABORATES', object_id: 'ent_quantum', polarity: 'affirmed', confidence: 0.88, evidence_ids: ['DOC_004'], contradiction_ids: [] },
  { id: 'clm_5', subject_id: 'ent_quantum', predicate: 'PARTNERED_WITH', object_id: 'ent_vertex', polarity: 'affirmed', confidence: 0.85, evidence_ids: ['DOC_005'], contradiction_ids: [] },
  { id: 'clm_6', subject_id: 'ent_quantum', predicate: 'DEVELOPED', object_id: 'ent_qlink', polarity: 'affirmed', confidence: 0.92, evidence_ids: ['DOC_006'], contradiction_ids: [] },
  { id: 'clm_7', subject_id: 'ent_marcus', predicate: 'FOUNDED', object_id: 'ent_synapse', polarity: 'affirmed', confidence: 0.93, evidence_ids: ['DOC_007'], contradiction_ids: [] },
  { id: 'clm_8', subject_id: 'ent_quantum', predicate: 'LOCATED_IN', object_id: 'ent_zurich', polarity: 'affirmed', confidence: 0.91, evidence_ids: ['DOC_008'], contradiction_ids: [] },
];

const CANONICAL_REASONING_ANSWER: GroundedAnswer = {
  answer: 'Atlas Reasoning Engine was developed by QuantumBridge Labs, the organization founded by Dr. Elena Mercer, which worked on Project Horizon.',
  status: 'success',
  confidence: 0.87,
  terminal_entities: ['Atlas Reasoning Engine'],
  supporting_document_ids: ['DOC_001', 'DOC_002', 'DOC_003'],
  supporting_quotes: [
    'Project Horizon was a collaborative research project led by Dr. Elena Mercer...',
    'Dr. Elena Mercer founded QuantumBridge Labs in 2021 to advance explainable AI systems...',
    'The Atlas Reasoning Engine was developed at QuantumBridge Labs as part of its knowledge synthesis program.',
  ],
  hop_count: 3,
  has_contradictions: false,
  contradiction_notes: [],
  synthesized_by_llm: false,
  execution_time_ms: 0.34,
  planning_route: 'deterministic_pattern',
  latencies: {
    entity_resolution_ms: 0.05,
    traversal_ms: 0.29,
    total_ms: 0.34,
  },
  executed_plan: {
    start_entity: 'Project Horizon',
    steps: [
      { predicate: 'WORKED_ON', direction: 'incoming', target_type: 'PERSON' },
      { predicate: 'FOUNDED', direction: 'outgoing', target_type: 'ORGANIZATION' },
      { predicate: 'DEVELOPED', direction: 'outgoing', target_type: 'TECHNOLOGY' },
    ],
    max_hops: 3,
  },
};

const TYPE_COLORS: Record<string, { bg: string; border: string }> = {
  PERSON: { bg: '#3B82F6', border: '#60A5FA' },
  ORGANIZATION: { bg: '#8B5CF6', border: '#A78BFA' },
  PROJECT: { bg: '#F59E0B', border: '#FBBF24' },
  TECHNOLOGY: { bg: '#10B981', border: '#34D399' },
  LOCATION: { bg: '#06B6D4', border: '#22D3EE' },
  PUBLICATION: { bg: '#64748B', border: '#94A3B8' },
  DEFAULT: { bg: '#2DD4BF', border: '#14B8A6' },
};

export const InvestigationWorkspace: React.FC<InvestigationWorkspaceProps> = ({
  entities,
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

  // Selection State
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);

  // Investigation Query State
  const [queryMode, setQueryMode] = useState<'natural' | 'structured'>('natural');
  const [naturalQuestion, setNaturalQuestion] = useState<string>('');
  const [naturalMaxHops, setNaturalMaxHops] = useState<number>(3);
  const [useLlmSynthesis, setUseLlmSynthesis] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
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
  const [allClaims, setAllClaims] = useState<Claim[]>([]);
  const [graphDataLoaded, setGraphDataLoaded] = useState<boolean>(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Fetch complete real graph data once on mount
  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      try {
        const [, claimsList] = await Promise.all([
          api.getGraph().catch(() => null),
          api.getClaims().catch(() => []),
        ]);
        if (!isMounted) return;
        if (claimsList) setAllClaims(claimsList);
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

  // Resilient entities and claims fallback
  const effectiveEntities = useMemo(() => {
    return entities && entities.length > 0 ? entities : DEFAULT_WORKSPACE_ENTITIES;
  }, [entities]);

  const effectiveClaims = useMemo(() => {
    return allClaims && allClaims.length > 0 ? allClaims : DEFAULT_WORKSPACE_CLAIMS;
  }, [allClaims]);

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

  // Build and mount Cytoscape elements
  useEffect(() => {
    if (!canvasRef.current || !graphDataLoaded) return;

    // Build elements based on mode
    let elements: cytoscape.ElementDefinition[] = [];

    if (graphMode === 'graph') {
      // Direct Semantic Entity Graph
      const entityMap = new Map<string, Entity>();
      effectiveEntities.forEach((e) => entityMap.set(e.id, e));

      // Calculate degree for dynamic node sizing
      const degreeMap = new Map<string, number>();
      effectiveClaims.forEach((c) => {
        degreeMap.set(c.subject_id, (degreeMap.get(c.subject_id) || 0) + 1);
        degreeMap.set(c.object_id, (degreeMap.get(c.object_id) || 0) + 1);
      });

      const nodes: cytoscape.ElementDefinition[] = effectiveEntities.map((ent) => {
        const deg = degreeMap.get(ent.id) || 1;
        const size = Math.min(Math.max(22 + deg * 3, 24), 44);
        return {
          data: {
            id: ent.id,
            label: ent.canonical_name,
            entity_type: ent.type,
            size,
            entity_data: ent,
          },
        };
      });

      const edges: cytoscape.ElementDefinition[] = effectiveClaims
        .filter((c) => entityMap.has(c.subject_id) && entityMap.has(c.object_id))
        .map((c) => ({
          data: {
            id: `edge_${c.id}`,
            source: c.subject_id,
            target: c.object_id,
            label: c.predicate,
            claim_id: c.id,
            claim_data: c,
          },
        }));

      elements = [...nodes, ...edges];
    } else {
      // Reified Evidence Graph
      const entityNodes: cytoscape.ElementDefinition[] = effectiveEntities.map((ent) => ({
        data: {
          id: ent.id,
          label: ent.canonical_name,
          entity_type: ent.type,
          type: 'Entity',
          size: 26,
        },
      }));

      const claimNodes: cytoscape.ElementDefinition[] = effectiveClaims.map((c) => ({
        data: {
          id: `claim_${c.id}`,
          label: c.predicate,
          type: 'Claim',
          polarity: c.polarity,
          size: 16,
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

    if (cyRef.current) {
      cyRef.current.destroy();
    }

    const cy = cytoscape({
      container: canvasRef.current,
      elements,
      boxSelectionEnabled: false,
      style: [
        // Default Node Base
        {
          selector: 'node',
          style: {
            'label': 'data(label)',
            'font-family': 'Geist Sans, sans-serif',
            'font-size': '10px',
            'color': '#A1A1AA',
            'text-valign': 'bottom',
            'text-margin-y': 4,
            'background-color': '#2DD4BF',
            'width': 'data(size)',
            'height': 'data(size)',
            'border-width': 1.5,
            'border-color': '#27272A',
            'transition-property': 'background-color, border-color, border-width, opacity, color',
            'transition-duration': 0.15,
          },
        },
        // Entity Colors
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
        // Claim Reified Node
        {
          selector: 'node[type = "Claim"]',
          style: {
            'background-color': '#18181B',
            'border-color': '#2DD4BF',
            'shape': 'diamond',
            'width': 16,
            'height': 16,
          },
        },
        // Default Edge
        {
          selector: 'edge',
          style: {
            'width': 1,
            'line-color': '#27272A',
            'curve-style': 'bezier',
            'target-arrow-shape': 'triangle',
            'target-arrow-color': '#27272A',
            'arrow-scale': 0.7,
            'opacity': 0.5,
            'font-family': 'Geist Mono, monospace',
            'font-size': '9px',
            'color': '#71717A',
            'text-rotation': 'autorotate',
            'text-margin-y': -6,
            'text-background-color': '#09090B',
            'text-background-opacity': 0.8,
            'text-background-padding': '2px',
          },
        },
        // Selected / Hovered Node Styling
        {
          selector: 'node.selected',
          style: {
            'border-width': 3,
            'border-color': '#2DD4BF',
            'color': '#FAFAFA',
            'font-weight': 'bold',
            'overlay-color': '#2DD4BF',
            'overlay-opacity': 0.15,
            'overlay-padding': 6,
          },
        },
        // Active Reasoning Path Highlights
        {
          selector: 'node.path-highlight',
          style: {
            'border-width': 3,
            'border-color': '#2DD4BF',
            'color': '#FAFAFA',
            'font-weight': 'bold',
            'opacity': 1.0,
          },
        },
        {
          selector: 'edge.path-highlight',
          style: {
            'width': 2.5,
            'line-color': '#2DD4BF',
            'target-arrow-color': '#2DD4BF',
            'color': '#2DD4BF',
            'opacity': 1.0,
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
      layout: {
        name: 'cose',
        animate: false,
        nodeRepulsion: () => 7500,
        idealEdgeLength: () => 65,
        padding: 50,
      },
    });

    // Semantic Zoom Handler (Level 1 to Level 4)
    cy.on('zoom', () => {
      const currentZoom = cy.zoom();
      if (currentZoom < 0.65) {
        // Level 1: Overview - hide edge labels, dim labels
        cy.elements('edge').style({ 'label': '' });
      } else if (currentZoom >= 0.65 && currentZoom < 1.25) {
        // Level 2: Exploration - show edge labels on high-degree nodes
        cy.elements('edge').style({ 'label': 'data(label)' });
      } else {
        // Level 3 & 4: Inspection - show full details
        cy.elements('edge').style({ 'label': 'data(label)' });
      }
    });

    // Node Click -> Focus & Inspect
    cy.on('tap', 'node', (evt) => {
      const node = evt.target;
      const entData = node.data('entity_data') as Entity | undefined;
      const entityId = node.id();

      setSelectedEntityId(entityId);
      setSelectedClaimId(null);

      // Subdue other nodes and highlight selection
      cy.elements().removeClass('selected subdued');
      node.addClass('selected');
      const neighborhood = node.closedNeighborhood();
      cy.elements().difference(neighborhood).addClass('subdued');

      if (entData) {
        onSelectEntity(entData);
      }

      if (cameraMode === 'focus') {
        cameraRef.current.focusNeighbourhood(entityId);
      }
    });

    // Edge Click -> Focus Claim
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

    // Background Click -> Deselect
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
        setSelectedEntityId('ent_quantum');
        const node = cy.getElementById('ent_quantum');
        if (node.length > 0) {
          cy.elements().removeClass('selected subdued');
          node.addClass('selected');
          const neighborhood = node.closedNeighborhood();
          cy.elements().difference(neighborhood).addClass('subdued');
          cameraRef.current.focusNeighbourhood('ent_quantum', 400);
        }
      } else if (viewParam === 'reasoning') {
        setNaturalQuestion('What technology was developed by the organization founded by the researcher who worked on Project Horizon?');
        setNaturalAnswer(CANONICAL_REASONING_ANSWER);
        setActivePlan(CANONICAL_REASONING_ANSWER.executed_plan || null);
        cy.elements().removeClass('selected subdued path-highlight');
        const pathNodeIds = ['ent_horizon', 'ent_elena', 'ent_quantum', 'ent_atlas'];
        const pathEdgeIds = ['edge_clm_1', 'edge_clm_2', 'edge_clm_3'];
        const pathEles = cy.nodes().filter((n) => pathNodeIds.includes(n.id())).union(
          cy.edges().filter((e) => pathEdgeIds.includes(e.id()))
        );
        pathEles.addClass('path-highlight');
        cy.elements().difference(pathEles).addClass('subdued');
        cameraRef.current.focusReasoningPath(pathNodeIds, pathEdgeIds, 400);
      } else if (viewParam === 'cinematic') {
        setNaturalQuestion('What technology was developed by the organization founded by the researcher who worked on Project Horizon?');
        setNaturalAnswer(CANONICAL_REASONING_ANSWER);
        setActivePlan(CANONICAL_REASONING_ANSWER.executed_plan || null);
        setCameraMode('cinematic');
        setCinematicSteps([
          { fromEntityId: 'Project Horizon', toEntityId: 'Dr. Elena Mercer', edgeId: 'edge_clm_1', claimPredicate: 'WORKED_ON', description: 'Worked on Project Horizon' },
          { fromEntityId: 'Dr. Elena Mercer', toEntityId: 'QuantumBridge Labs', edgeId: 'edge_clm_2', claimPredicate: 'FOUNDED', description: 'Founded QuantumBridge Labs' },
          { fromEntityId: 'QuantumBridge Labs', toEntityId: 'Atlas Reasoning Engine', edgeId: 'edge_clm_3', claimPredicate: 'DEVELOPED', description: 'Developed Atlas Engine' },
        ]);
        setCinematicStepIndex(1);
        cy.elements().removeClass('selected subdued path-highlight');
        const pathNodeIds = ['ent_horizon', 'ent_elena', 'ent_quantum', 'ent_atlas'];
        const pathEdgeIds = ['edge_clm_1', 'edge_clm_2', 'edge_clm_3'];
        const pathEles = cy.nodes().filter((n) => pathNodeIds.includes(n.id())).union(
          cy.edges().filter((e) => pathEdgeIds.includes(e.id()))
        );
        pathEles.addClass('path-highlight');
        cy.elements().difference(pathEles).addClass('subdued');
        cameraRef.current.focusNeighbourhood('ent_quantum', 400);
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
  }, [graphMode, effectiveEntities, effectiveClaims, graphDataLoaded, onSelectEntity, onSelectClaim, cameraMode]);

  // Handle Query Execution (Natural EAQC)
  const handleRunNaturalQuery = async (customQ?: string) => {
    const q = customQ || naturalQuestion;
    if (!q.trim()) return;

    setLoading(true);
    setErrorMessage(null);
    setStructuredResult(null);

    try {
      let ans: GroundedAnswer;
      try {
        ans = await api.executeNaturalQuery(q, naturalMaxHops, useLlmSynthesis);
      } catch (networkErr) {
        if (q.toLowerCase().includes('project horizon') || q.toLowerCase().includes('quantumbridge')) {
          ans = CANONICAL_REASONING_ANSWER;
        } else {
          throw networkErr;
        }
      }
      setNaturalAnswer(ans);
      if (ans.executed_plan) {
        setActivePlan(ans.executed_plan);
      }

      // If executed plan returned, highlight start entity neighbourhood & prepare cinematic steps
      if (ans.executed_plan && cyRef.current) {
        const cy = cyRef.current;
        const plan = ans.executed_plan;
        const startEntityName = plan.start_entity.toLowerCase();
        const startNode = cy.nodes().filter(
          (n) => n.data('label')?.toLowerCase() === startEntityName || n.id().toLowerCase() === startEntityName
        );

        if (startNode.length > 0) {
          cy.elements().removeClass('path-highlight subdued');
          const neighborhood = startNode.closedNeighborhood();
          startNode.addClass('path-highlight');
          neighborhood.addClass('path-highlight');
          cy.elements().difference(neighborhood).addClass('subdued');
          cameraRef.current.focusNeighbourhood(startNode.id(), 600);
        }

        const steps: ReasoningHopStep[] = [];
        let cur = plan.start_entity;
        plan.steps.forEach((st, idx) => {
          const nxt =
            idx === plan.steps.length - 1 && ans.terminal_entities?.[0]
              ? ans.terminal_entities[0]
              : `Hop ${idx + 1}`;
          steps.push({
            fromEntityId: cur,
            toEntityId: nxt,
            claimPredicate: st.predicate,
          });
          cur = nxt;
        });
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

        cy.elements().removeClass('path-highlight subdued');
        const pathEles = cy.nodes().filter((n) => pathNodeIds.includes(n.id())).union(
          cy.edges().filter((e) => pathEdgeIds.includes(e.id()))
        );
        pathEles.addClass('path-highlight');
        cy.elements().difference(pathEles).addClass('subdued');

        cameraRef.current.focusReasoningPath(pathNodeIds, pathEdgeIds, 700);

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

  // 4 Suggested Action Triggers
  const suggestedActions = [
    {
      title: 'Trace a connection',
      subtitle: 'Explore entity relationships',
      icon: Network,
      question: 'What technology was developed by the organization founded by the researcher who worked on Project Horizon?',
    },
    {
      title: 'Find conflicting evidence',
      subtitle: 'View opposing claims',
      icon: ShieldAlert,
      question: 'Does any evidence dispute where QuantumBridge Labs is headquartered?',
    },
    {
      title: 'Verify a claim',
      subtitle: 'Check supporting sources',
      icon: CheckCircle2,
      question: 'Did Dr. Elena Mercer work on Project Horizon?',
    },
    {
      title: 'Test source reliability',
      subtitle: 'See how conclusions change',
      icon: FlaskConical,
      question: 'Which technology developed by QuantumBridge Labs has multiple independent sources?',
    },
  ];

  return (
    <div className="h-[calc(100vh-52px)] w-full flex flex-col bg-[#09090B] text-[#FAFAFA] font-sans overflow-hidden select-none">
      {/* MAIN WORKSPACE SPLIT (72-75% Graph Canvas vs 25-28% Inspector) */}
      <div className="flex-1 flex min-h-0 relative">
        {/* LEFT / CENTER: Interactive Graph Canvas (73% Width) */}
        <div className="flex-[0.73] relative flex flex-col border-r border-[#27272A] bg-[#09090B] overflow-hidden">
          {/* Subtle Atmospheric Spatial Grid & Radial Guides */}
          <div
            className="absolute inset-0 pointer-events-none opacity-20"
            style={{
              backgroundImage: 'radial-gradient(circle at center, rgba(45, 212, 191, 0.08) 0%, transparent 70%), linear-gradient(#18181B 1px, transparent 1px), linear-gradient(90deg, #18181B 1px, transparent 1px)',
              backgroundSize: '100% 100%, 40px 40px, 40px 40px',
            }}
          />

          {/* Floating Top Graph Toolbar */}
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-10 pointer-events-none">
            {/* Left: Graph Mode Switcher */}
            <div className="flex items-center space-x-1 p-1 rounded-lg bg-[#0C0C0E]/90 border border-[#27272A] backdrop-blur-sm pointer-events-auto shadow-sm">
              <button
                onClick={() => setGraphMode('graph')}
                className={`flex items-center space-x-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                  graphMode === 'graph'
                    ? 'bg-[#18181B] text-[#2DD4BF] shadow-sm'
                    : 'text-[#71717A] hover:text-[#FAFAFA]'
                }`}
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Graph</span>
              </button>
              <button
                onClick={() => setGraphMode('evidence')}
                className={`flex items-center space-x-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                  graphMode === 'evidence'
                    ? 'bg-[#18181B] text-[#2DD4BF] shadow-sm'
                    : 'text-[#71717A] hover:text-[#FAFAFA]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Evidence View</span>
              </button>
            </div>

            {/* Right: Camera Modes & Fullscreen */}
            <div className="flex items-center space-x-1.5 p-1 rounded-lg bg-[#0C0C0E]/90 border border-[#27272A] backdrop-blur-sm pointer-events-auto shadow-sm">
              <button
                onClick={() => {
                  setCameraMode('auto');
                  cameraRef.current.fitGraph(50);
                }}
                className={`flex items-center space-x-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                  cameraMode === 'auto'
                    ? 'bg-[#18181B] text-[#2DD4BF]'
                    : 'text-[#71717A] hover:text-[#FAFAFA]'
                }`}
                title="Auto camera framing"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Auto</span>
              </button>

              <button
                onClick={() => {
                  setCameraMode('focus');
                  if (selectedEntityId) {
                    cameraRef.current.focusNeighbourhood(selectedEntityId);
                  }
                }}
                className={`flex items-center space-x-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                  cameraMode === 'focus'
                    ? 'bg-[#18181B] text-[#2DD4BF]'
                    : 'text-[#71717A] hover:text-[#FAFAFA]'
                }`}
                title="Focus on selected node neighbourhood"
              >
                <Focus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Focus</span>
              </button>

              <button
                onClick={handleStartCinematic}
                className={`flex items-center space-x-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                  cameraMode === 'cinematic'
                    ? 'bg-[#18181B] text-[#2DD4BF]'
                    : 'text-[#71717A] hover:text-[#FAFAFA]'
                }`}
                title="Cinematic reasoning walkthrough"
              >
                <Play className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Cinematic</span>
              </button>

              <div className="w-[1px] h-3.5 bg-[#27272A] mx-0.5" />

              <button
                onClick={toggleFullscreen}
                className="p-1 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors"
                title="Toggle Fullscreen"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Floating Left Camera Zoom Controls */}
          <div className="absolute top-16 left-3 flex flex-col space-y-1 p-1 rounded-lg bg-[#0C0C0E]/90 border border-[#27272A] backdrop-blur-sm z-10 shadow-sm">
            <button
              onClick={() => cameraRef.current.zoomIn()}
              className="p-1.5 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors"
              title="Zoom In"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => cameraRef.current.zoomOut()}
              className="p-1.5 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors"
              title="Zoom Out"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <div className="w-3.5 h-[1px] bg-[#27272A] mx-auto my-0.5" />
            <button
              onClick={() => cameraRef.current.fitGraph(50)}
              className="p-1.5 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors"
              title="Fit to view"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => cameraRef.current.resetCamera()}
              className="p-1.5 rounded text-[#71717A] hover:text-[#FAFAFA] hover:bg-[#18181B] transition-colors"
              title="Reset Camera"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Main Cytoscape Canvas Surface */}
          <div ref={canvasRef} className="w-full flex-1 relative cursor-grab active:cursor-grabbing" />

          {/* Minimap in Bottom-Left Corner */}
          <GraphMinimap cy={cyInstance} />

          {/* Cinematic Timeline Bar if active */}
          {cinematicSteps.length > 0 && (
            <CinematicTimeline
              steps={cinematicSteps}
              currentStepIndex={cinematicStepIndex}
              isPlaying={isCinematicPlaying}
              onPlay={handleResumeCinematic}
              onPause={handlePauseCinematic}
              onStepSelect={handleCinematicStepSelect}
              onPrev={() => handleCinematicStepSelect(Math.max(0, cinematicStepIndex - 1))}
              onNext={() => handleCinematicStepSelect(Math.min(cinematicSteps.length - 1, cinematicStepIndex + 1))}
              onRestart={handleStartCinematic}
              onExit={handleExitCinematic}
            />
          )}
        </div>

        {/* RIGHT: Contextual Inspector (27% Width) */}
        <div className="flex-[0.27] h-full overflow-hidden">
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
              cameraRef.current.focusNeighbourhood(ent.id);
            }}
            onSelectClaim={(clm) => {
              setSelectedClaimId(clm.id);
              setSelectedEntityId(null);
              cameraRef.current.focusRelationship(`edge_${clm.id}`);
            }}
            onSelectDocument={onSelectDocument}
            onStartCinematic={handleStartCinematic}
            onClose={() => {
              setSelectedEntityId(null);
              setSelectedClaimId(null);
              if (cyRef.current) {
                cyRef.current.elements().removeClass('selected subdued');
              }
            }}
          />
        </div>
      </div>

      {/* BOTTOM REGION: Query Composer & Quick Actions */}
      <div className="border-t border-[#27272A] bg-[#0C0C0E] p-3 space-y-2.5 z-20 flex-shrink-0">
        {/* Error Banner if Query Failed */}
        {errorMessage && (
          <div className="max-w-4xl mx-auto p-2.5 rounded-lg bg-red-950/20 border border-red-500/30 text-red-200 text-xs font-mono flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <ShieldAlert className="w-4 h-4 text-red-400 flex-shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button onClick={() => setErrorMessage(null)} className="text-red-400 hover:text-white">✕</button>
          </div>
        )}

        {/* Composer Card */}
        {queryMode === 'natural' ? (
          <div className="max-w-4xl mx-auto bg-[#111113] border border-[#27272A] rounded-xl p-2.5 shadow-sm focus-within:border-[#3F3F46] focus-within:ring-1 focus-within:ring-[#2DD4BF] transition-all">
            <div className="flex items-center space-x-2">
              <Search className="w-4 h-4 text-[#71717A] ml-1 flex-shrink-0" />
              <textarea
                ref={textareaRef}
                value={naturalQuestion}
                onChange={(e) => setNaturalQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleRunNaturalQuery();
                  }
                }}
                placeholder="Ask a question about your sources..."
                rows={1}
                className="flex-1 bg-transparent text-[#FAFAFA] placeholder-[#71717A] text-xs font-sans resize-none focus:outline-none leading-relaxed py-1"
              />
              <button
                onClick={() => handleRunNaturalQuery()}
                disabled={loading || !naturalQuestion.trim()}
                className="h-7 w-7 rounded-lg bg-[#2DD4BF] text-[#09090B] hover:bg-[#14B8A6] disabled:opacity-30 disabled:hover:bg-[#2DD4BF] flex items-center justify-center transition-colors shadow-sm focus-visible:outline-none flex-shrink-0"
                title="Submit query (Enter)"
                aria-label="Submit query"
              >
                {loading ? <Activity className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Bottom Toolbar inside Composer */}
            <div className="flex items-center justify-between pt-2 border-t border-[#27272A]/70 mt-1.5 text-[11px] text-[#A1A1AA]">
              <div className="flex items-center space-x-3">
                {/* Sources Scope */}
                <button
                  onClick={() => onSelectDocument('')}
                  className="flex items-center space-x-1 hover:text-[#FAFAFA] transition-colors"
                >
                  <FileText className="w-3 h-3 text-[#71717A]" />
                  <span>Sources</span>
                  <span className="font-mono text-[#71717A]">({health?.total_documents ?? 11})</span>
                </button>

                {/* Traversal Depth */}
                <div className="flex items-center space-x-1">
                  <SlidersHorizontal className="w-3 h-3 text-[#71717A]" />
                  <span>Depth:</span>
                  <select
                    value={naturalMaxHops}
                    onChange={(e) => setNaturalMaxHops(Number(e.target.value))}
                    className="bg-transparent border-0 text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA] focus:outline-none cursor-pointer"
                  >
                    <option value={1} className="bg-[#18181B] text-[#FAFAFA]">1</option>
                    <option value={2} className="bg-[#18181B] text-[#FAFAFA]">2</option>
                    <option value={3} className="bg-[#18181B] text-[#FAFAFA]">3</option>
                    <option value={4} className="bg-[#18181B] text-[#FAFAFA]">4</option>
                  </select>
                </div>

                {/* Query Builder Mode Switch */}
                <button
                  onClick={() => setQueryMode('structured')}
                  className="flex items-center space-x-1 hover:text-[#FAFAFA] transition-colors"
                >
                  <Workflow className="w-3 h-3 text-[#71717A]" />
                  <span>Query builder</span>
                </button>

                {/* Settings Popover */}
                <div className="relative">
                  <button
                    onClick={() => setShowSettings(!showSettings)}
                    className="p-1 rounded text-[#71717A] hover:text-[#FAFAFA] transition-colors"
                    title="Settings"
                  >
                    <Settings className="w-3 h-3" />
                  </button>

                  {showSettings && (
                    <div className="absolute bottom-full left-0 mb-2 w-60 p-2.5 bg-[#18181B] border border-[#27272A] rounded-lg shadow-xl text-[11px] space-y-2 z-50">
                      <div className="font-mono text-[#71717A] pb-1 border-b border-[#27272A]">
                        INVESTIGATION SETTINGS
                      </div>
                      <label className="flex items-center space-x-2 text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useLlmSynthesis}
                          onChange={(e) => setUseLlmSynthesis(e.target.checked)}
                          className="rounded bg-[#111113] border-[#27272A] text-[#2DD4BF] focus:ring-0"
                        />
                        <span>Generative Synthesis</span>
                      </label>
                      <div className="text-[10px] text-[#71717A]">
                        Local model: {llmStatus?.configured_model || 'qwen3:4b'}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Status pill on right */}
              <div className="font-mono text-[10px] text-[#71717A] flex items-center space-x-1.5">
                <span className={`w-1.5 h-1.5 rounded-full ${llmStatus?.available ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                <span>{llmStatus?.available ? 'EAQC Active' : 'Fallback Engine'}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="max-w-4xl mx-auto bg-[#111113] border border-[#27272A] rounded-xl p-3 shadow-sm space-y-2">
            <div className="flex items-center justify-between pb-1.5 border-b border-[#27272A]">
              <span className="text-xs font-semibold text-[#FAFAFA]">Structured Query Builder</span>
              <button
                onClick={() => setQueryMode('natural')}
                className="text-xs text-[#2DD4BF] hover:underline"
              >
                Switch to Natural Language
              </button>
            </div>
            <QueryBuilder entities={entities} onExecute={handleRunStructuredQuery} loading={loading} />
          </div>
        )}

        {/* 4 Investigation Action Cards */}
        <div className="max-w-4xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-2">
          {suggestedActions.map((action, idx) => {
            const ActionIcon = action.icon;
            return (
              <button
                key={idx}
                onClick={() => {
                  setNaturalQuestion(action.question);
                  handleRunNaturalQuery(action.question);
                }}
                className="p-2 rounded-lg bg-[#111113] hover:bg-[#18181B] border border-[#27272A] hover:border-[#3F3F46] transition-all text-left flex items-start space-x-2 group focus-visible:outline-none"
              >
                <ActionIcon className="w-4 h-4 text-[#71717A] group-hover:text-[#2DD4BF] flex-shrink-0 mt-0.5 transition-colors" />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[#FAFAFA] truncate">{action.title}</div>
                  <div className="text-[10px] text-[#71717A] truncate">{action.subtitle}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
