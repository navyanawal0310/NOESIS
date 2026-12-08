import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cytoscape from 'cytoscape';
import {
  Columns2,
  GitCompare,
  Layers,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Network,
  PanelLeftOpen,
  PanelRightOpen,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Claim,
  Entity,
  Evidence,
  GroundedAnswer,
  HealthData,
  InvestigationFailureInfo,
  InvestigationLayoutMode,
  InvestigationMessage,
  LLMStatus,
  ReasoningResult,
  SavedFinding,
  StructuredQueryPlan,
  ThreadContextState,
} from '../types';
import { ApiHttpError, ApiOfflineError, api } from '../services/api';
import { useNoesis } from '../context/NoesisContext';
import { useInvestigationThreads } from '../hooks/useInvestigationThreads';
import { GraphCameraController, ReasoningHopStep } from './investigation/GraphCameraController';
import { GraphMinimap } from './investigation/GraphMinimap';
import { ContextualInspector } from './investigation/ContextualInspector';
import { CinematicTimeline } from './investigation/CinematicTimeline';
import { ThreadSidebar } from './investigation/ThreadSidebar';
import { ConversationTimeline } from './investigation/ConversationTimeline';
import { InvestigationComposer } from './investigation/InvestigationComposer';
import { GuidedInvestigationBuilder } from './investigation/GuidedInvestigationBuilder';
import { FindingComparisonModal } from './investigation/FindingComparisonModal';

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

function classifyGroundedFailure(ans: GroundedAnswer): InvestigationFailureInfo | null {
  const code = ans.status_code || '';
  if (code === 'AMBIGUOUS_ENTITY') {
    return {
      code: 'AMBIGUOUS_ENTITY',
      title: 'Clarification Required',
      description: ans.answer,
      candidates: ans.clarification_candidates || [],
    };
  }
  if (code === 'ENTITY_NOT_FOUND') {
    return {
      code: 'UNKNOWN_ENTITY',
      title: 'Entity Not Found',
      description: ans.answer,
    };
  }
  if (code === 'UNSUPPORTED_CONSTRAINT' || code === 'QUERY_PLANNING_FAILED') {
    return {
      code: 'UNSUPPORTED_CONSTRAINT',
      title: 'Constraint Not Supported',
      description: ans.answer,
    };
  }
  if (ans.status === 'insufficient_evidence' || code === 'INSUFFICIENT_EVIDENCE') {
    return {
      code: 'INSUFFICIENT_EVIDENCE',
      title: 'Insufficient Graph Evidence',
      description: ans.gap_diagnostics?.diagnostic_message || ans.answer,
      missingPredicate: ans.gap_diagnostics?.missing_predicate,
      expectedTargetType: ans.gap_diagnostics?.expected_target_type,
      terminalEntityName: ans.gap_diagnostics?.terminal_entity?.canonical_name,
    };
  }
  if (ans.has_contradictions || code === 'CONTRADICTION_DETECTED' || ans.status === 'contradiction_detected') {
    return {
      code: 'CONTRADICTION_DETECTED',
      title: 'Conflicting Evidence Detected',
      description: ans.contradiction_notes?.[0] || ans.answer,
    };
  }
  return null;
}

export const InvestigationWorkspace: React.FC<InvestigationWorkspaceProps> = ({
  entities,
  claims = [],
  health,
  llmStatus,
  onSelectDocument,
  onExecuteQuery,
}) => {
  const {
    activeWorkspaceId,
    documents,
    pendingInvestigation,
    clearPendingInvestigation,
    recordInvestigation,
    inspectClaimById,
    challengeInStressLab,
    suggestedInvestigations,
    preferences,
    pushNotification,
  } = useNoesis();

  const graphRevision = health?.graph_revision || '';
  const reducedMotion =
    preferences.reducedMotion === 'reduce' ||
    (preferences.reducedMotion === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const animDuration = reducedMotion ? 0 : 480;

  const {
    threads,
    activeThread,
    activeThreadId,
    selectThread,
    createThread,
    renameThread,
    duplicateThread,
    deleteThread,
    updateThreadContext,
    appendMessages,
    updateMessage,
    savedFindings,
    saveFinding,
    removeSavedFinding,
    isRevisionStale,
    layoutConfig,
    updateLayout,
  } = useInvestigationThreads(activeWorkspaceId, graphRevision);

  // Cytoscape Refs & State
  const canvasRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const cameraRef = useRef<GraphCameraController>(new GraphCameraController());
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [cyInstance, setCyInstance] = useState<cytoscape.Core | null>(null);
  const [graphMode, setGraphMode] = useState<'graph' | 'evidence'>('graph');
  const [cameraMode, setCameraMode] = useState<'auto' | 'focus' | 'cinematic'>('auto');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [semanticDensity, setSemanticDensity] = useState<'overview' | 'exploration' | 'inspection'>('exploration');
  const [splitRatio, setSplitRatio] = useState<number>(0.54);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  // Graph Fallback Fetch
  const [fetchedEntities, setFetchedEntities] = useState<Entity[]>([]);
  const [fetchedClaims, setFetchedClaims] = useState<Claim[]>([]);
  const [graphDataLoaded, setGraphDataLoaded] = useState(false);

  // Active Investigation Interaction State
  const [composerQuestion, setComposerQuestion] = useState('');
  const [maxHops, setMaxHops] = useState(3);
  const [useLlmSynthesis, setUseLlmSynthesis] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderSeedPlan, setBuilderSeedPlan] = useState<StructuredQueryPlan | null>(null);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [compareSelectedIds, setCompareSelectedIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  // Cinematic Walkthrough
  const [cinematicSteps, setCinematicSteps] = useState<ReasoningHopStep[]>([]);
  const [cinematicStepIndex, setCinematicStepIndex] = useState(0);
  const [isCinematicPlaying, setIsCinematicPlaying] = useState(false);

  const isRunningQuery = useMemo(
    () => Boolean(activeThread?.messages.some((m) => m.isLoading)),
    [activeThread]
  );

  // Hydrate entities & claims if empty on mount
  useEffect(() => {
    let mounted = true;
    const ensureData = async () => {
      if (entities.length === 0 || claims.length === 0) {
        try {
          const [ents, clms] = await Promise.all([api.getEntities(), api.getClaims()]);
          if (!mounted) return;
          setFetchedEntities(ents || []);
          setFetchedClaims(clms || []);
        } catch {
          // Offline handled gracefully
        }
      }
      if (mounted) setGraphDataLoaded(true);
    };
    void ensureData();
    return () => {
      mounted = false;
    };
  }, [entities.length, claims.length]);

  const effectiveEntities = useMemo(
    () => (entities && entities.length > 0 ? entities : fetchedEntities),
    [entities, fetchedEntities]
  );
  const effectiveClaims = useMemo(
    () => (claims && claims.length > 0 ? claims : fetchedClaims),
    [claims, fetchedClaims]
  );

  // Select latest assistant message when switching threads
  useEffect(() => {
    if (!activeThread) {
      setActiveMessageId(null);
      return;
    }
    const lastAssistant = [...activeThread.messages]
      .reverse()
      .find((m) => m.role === 'assistant' && !m.isLoading);
    setActiveMessageId(lastAssistant?.id || null);
  }, [activeThread?.id]);

  const activeMessage = useMemo(
    () => activeThread?.messages.find((m) => m.id === activeMessageId) || null,
    [activeThread, activeMessageId]
  );

  const activeEntity = useMemo(
    () => (selectedEntityId ? effectiveEntities.find((e) => e.id === selectedEntityId) || null : null),
    [selectedEntityId, effectiveEntities]
  );
  const activeClaim = useMemo(
    () => (selectedClaimId ? effectiveClaims.find((c) => c.id === selectedClaimId) || null : null),
    [selectedClaimId, effectiveClaims]
  );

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
        if (target) connected.push({ entity: target, predicate: clm.predicate, direction: 'outgoing', claim: clm });
      } else if (clm.object_id === activeEntity.id) {
        const source = effectiveEntities.find((e) => e.id === clm.subject_id);
        if (source) connected.push({ entity: source, predicate: clm.predicate, direction: 'incoming', claim: clm });
      }
    });
    return connected;
  }, [activeEntity, effectiveClaims, effectiveEntities]);

  // Synchronize Cytoscape canvas highlight with an InvestigationMessage & path index
  const syncCanvasToMessage = useCallback(
    (msg: InvestigationMessage | null, overridePathIdx?: number) => {
      const cy = cyRef.current;
      if (!cy) return;
      cy.elements().removeClass('selected subdued path-highlight');
      setSelectedEntityId(null);
      setSelectedClaimId(null);

      if (!msg || msg.isLoading) {
        cameraRef.current.fitGraph(45);
        return;
      }

      const pathsDetail = msg.groundedAnswer?.paths_detail;
      const structPaths = msg.structuredResult?.paths;
      const idx = overridePathIdx ?? msg.selectedPathIndex ?? 0;

      let nodeIds: string[] = [];
      let edgeIds: string[] = [];
      let steps: ReasoningHopStep[] = [];

      if (pathsDetail && pathsDetail.length > 0) {
        const chosen = pathsDetail[Math.min(idx, pathsDetail.length - 1)];
        chosen.segments.forEach((seg) => {
          nodeIds.push(seg.from_entity_id, seg.to_entity_id);
          edgeIds.push(`edge_${seg.claim_id}`);
          steps.push({
            fromEntityId: seg.from_entity_id,
            toEntityId: seg.to_entity_id,
            edgeId: `edge_${seg.claim_id}`,
            claimPredicate: seg.predicate,
            description: `${seg.from_entity_name} —${seg.predicate}→ ${seg.to_entity_name}`,
          });
        });
      } else if (structPaths && structPaths.length > 0) {
        const chosen = structPaths[Math.min(idx, structPaths.length - 1)];
        chosen.segments.forEach((seg) => {
          nodeIds.push(seg.from_entity.id, seg.to_entity.id);
          edgeIds.push(`edge_${seg.claim.id}`);
          steps.push({
            fromEntityId: seg.from_entity.id,
            toEntityId: seg.to_entity.id,
            edgeId: `edge_${seg.claim.id}`,
            claimPredicate: seg.claim.predicate,
            description: `${seg.from_entity.canonical_name} —${seg.claim.predicate}→ ${seg.to_entity.canonical_name}`,
          });
        });
      }

      nodeIds = Array.from(new Set(nodeIds));
      edgeIds = Array.from(new Set(edgeIds));

      if (nodeIds.length > 0) {
        const pathEles = cy
          .nodes()
          .filter((n) => nodeIds.includes(n.id()))
          .union(cy.edges().filter((e) => edgeIds.includes(e.id())));
        if (pathEles.length > 0) {
          pathEles.addClass('path-highlight');
          cy.elements().difference(pathEles).addClass('subdued');
          cameraRef.current.focusReasoningPath(nodeIds, edgeIds, animDuration);
        }
      }
      setCinematicSteps(steps);
    },
    [animDuration]
  );

  // Re-sync canvas whenever active message or graph mode changes
  useEffect(() => {
    if (activeMessage && cyInstance) {
      syncCanvasToMessage(activeMessage);
    }
  }, [activeMessage?.id, activeMessage?.selectedPathIndex, cyInstance, graphMode]);

  // Mount & Configure Cytoscape when canvas is visible
  useEffect(() => {
    if (layoutConfig.mode === 'conversation' || !canvasRef.current) {
      if (cyRef.current) {
        cyRef.current.destroy();
        cyRef.current = null;
        setCyInstance(null);
      }
      return;
    }

    let elements: cytoscape.ElementDefinition[] = [];
    if (graphMode === 'graph') {
      const entityMap = new Map<string, Entity>();
      effectiveEntities.forEach((e) => entityMap.set(e.id, e));
      const degreeMap = new Map<string, number>();
      effectiveClaims.forEach((c) => {
        if (entityMap.has(c.subject_id) && entityMap.has(c.object_id)) {
          degreeMap.set(c.subject_id, (degreeMap.get(c.subject_id) || 0) + 1);
          degreeMap.set(c.object_id, (degreeMap.get(c.object_id) || 0) + 1);
        }
      });

      const nodes: cytoscape.ElementDefinition[] = effectiveEntities.map((ent) => {
        const deg = degreeMap.get(ent.id) || 0;
        const size = Math.min(Math.max(26 + deg * 2, 28), 42);
        return {
          data: {
            id: ent.id,
            label: ent.canonical_name,
            entity_type: ent.type,
            size,
            degree: deg,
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
            predicate: c.predicate,
            claim_id: c.id,
            polarity: c.polarity,
            is_contradiction: (c.contradiction_ids && c.contradiction_ids.length > 0) || c.polarity === 'negated',
            claim_data: c,
          },
        }));

      elements = [...nodes, ...edges];
    } else {
      const entityNodes: cytoscape.ElementDefinition[] = effectiveEntities.map((ent) => ({
        data: { id: ent.id, label: ent.canonical_name, entity_type: ent.type, type: 'Entity', size: 28 },
      }));
      const claimNodes: cytoscape.ElementDefinition[] = effectiveClaims.map((c) => ({
        data: { id: `claim_${c.id}`, label: c.predicate, type: 'Claim', polarity: c.polarity, size: 18 },
      }));
      const claimEdges: cytoscape.ElementDefinition[] = [];
      effectiveClaims.forEach((c) => {
        claimEdges.push(
          { data: { id: `rel_sub_${c.id}`, source: c.subject_id, target: `claim_${c.id}`, label: 'SUBJECT' } },
          { data: { id: `rel_obj_${c.id}`, source: `claim_${c.id}`, target: c.object_id, label: 'OBJECT' } }
        );
      });
      elements = [...entityNodes, ...claimNodes, ...claimEdges];
    }

    if (cyRef.current) {
      cyRef.current.destroy();
      cyRef.current = null;
    }

    const cy = cytoscape({
      container: canvasRef.current,
      elements,
      style: [
        {
          selector: 'node',
          style: {
            'background-color': (ele) => {
              const eType = ele.data('entity_type') || 'DEFAULT';
              const nType = ele.data('type');
              if (nType === 'Claim') return '#D97757';
              return (TYPE_COLORS[eType] || TYPE_COLORS.DEFAULT).bg;
            },
            label: 'data(label)',
            color: '#F0EEE6',
            'font-family': 'Inter, sans-serif',
            'font-size': '10.5px',
            'font-weight': 500,
            'text-valign': 'bottom',
            'text-margin-y': 5,
            'text-background-color': '#141413',
            'text-background-opacity': 0.85,
            'text-background-padding': '3px',
            'text-max-width': '125px',
            'text-wrap': 'ellipsis',
            width: 'data(size)',
            height: 'data(size)',
            'border-width': 1.5,
            'border-color': (ele) => (TYPE_COLORS[ele.data('entity_type') || 'DEFAULT'] || TYPE_COLORS.DEFAULT).border,
            'transition-property': 'background-color, border-color, opacity',
            'transition-duration': reducedMotion ? 0 : 180,
          },
        },
        {
          selector: 'edge',
          style: {
            width: 1.5,
            'line-color': (ele) => (ele.data('is_contradiction') ? '#D96B57' : '#3E3E39'),
            'target-arrow-color': (ele) => (ele.data('is_contradiction') ? '#D96B57' : '#3E3E39'),
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'arrow-scale': 0.85,
            label: 'data(label)',
            color: '#9C9A92',
            'font-family': 'JetBrains Mono, monospace',
            'font-size': '8.5px',
            'text-rotation': 'autorotate',
            'text-background-color': '#141413',
            'text-background-opacity': 0.85,
            'text-background-padding': '2px',
          },
        },
        {
          selector: 'node.selected, node.path-highlight',
          style: {
            'border-width': 3,
            'border-color': '#D97757',
            'text-background-opacity': 1,
            'z-index': 999,
          },
        },
        {
          selector: 'edge.path-highlight, edge.selected',
          style: {
            width: 3,
            'line-color': '#D97757',
            'target-arrow-color': '#D97757',
            color: '#F0EEE6',
            'z-index': 998,
          },
        },
        {
          selector: '.subdued',
          style: {
            opacity: 0.22,
          },
        },
      ],
      layout: {
        name: 'cose',
        animate: false,
        fit: true,
        padding: 45,
        nodeRepulsion: () => 5200,
        idealEdgeLength: () => 115,
        gravity: 0.25,
      },
      minZoom: 0.25,
      maxZoom: 3,
      wheelSensitivity: 0.22,
    });

    cyRef.current = cy;
    setCyInstance(cy);
    cameraRef.current.attach(cy);

    let lastZoomLevel = cy.zoom();
    cy.on('zoom', () => {
      const z = cy.zoom();
      if (Math.abs(z - lastZoomLevel) > 0.08) {
        lastZoomLevel = z;
        setSemanticDensity((prev) => {
          if (z < 0.6) return 'overview';
          if (z > 1.3) return 'inspection';
          return prev === 'overview' && z < 0.68
            ? 'overview'
            : prev === 'inspection' && z > 1.15
            ? 'inspection'
            : 'exploration';
        });
      }
    });

    cy.on('tap', 'node', (evt) => {
      const node = evt.target;
      const ent = node.data('entity_data') as Entity | undefined;
      if (ent) {
        setSelectedEntityId(ent.id);
        setSelectedClaimId(null);
        updateLayout({ inspectorOpen: true });
        cy.elements().removeClass('selected subdued');
        node.addClass('selected');
        const nb = node.closedNeighborhood();
        cy.elements().difference(nb).addClass('subdued');
        if (cameraMode === 'focus') {
          cameraRef.current.focusNeighbourhood(ent.id, animDuration);
        } else {
          cameraRef.current.focusEntity(ent.id, animDuration);
        }
      }
    });

    cy.on('tap', 'edge', (evt) => {
      const edge = evt.target;
      const clm = edge.data('claim_data') as Claim | undefined;
      if (clm) {
        setSelectedClaimId(clm.id);
        setSelectedEntityId(null);
        updateLayout({ inspectorOpen: true });
        cy.elements().removeClass('selected subdued');
        edge.addClass('selected');
        edge.connectedNodes().addClass('selected');
        cy.elements().difference(edge.union(edge.connectedNodes())).addClass('subdued');
      }
    });

    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        setSelectedEntityId(null);
        setSelectedClaimId(null);
        cy.elements().removeClass('selected subdued');
      }
    });

    return () => {
      cy.destroy();
      cyRef.current = null;
      setCyInstance(null);
    };
  }, [layoutConfig.mode, graphMode, effectiveEntities, effectiveClaims, graphDataLoaded, reducedMotion]);

  // Keep Cytoscape sized cleanly across sidebar/inspector/split drags
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      cyRef.current?.resize();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [layoutConfig.mode]);

  // Split pane drag handler
  useEffect(() => {
    if (!isDraggingSplit) return;
    const handleMove = (e: MouseEvent) => {
      if (!splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rel = (e.clientX - rect.left) / rect.width;
      setSplitRatio(Math.min(0.72, Math.max(0.32, rel)));
    };
    const handleUp = () => setIsDraggingSplit(false);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [isDraggingSplit]);

  // Execute natural-language query inside the active thread with full context preservation
  const executeNaturalInThread = useCallback(
    async (
      rawQuestion: string,
      opts?: {
        targetThreadId?: string;
        overrideContext?: Partial<ThreadContextState>;
        skipUserAppend?: boolean;
      }
    ) => {
      const q = rawQuestion.trim();
      if (!q || !activeThread) return;

      const targetThreadId = opts?.targetThreadId || activeThread.id;
      const targetThread =
        threads.find((t) => t.id === targetThreadId) || activeThread;
      const mergedCtx: ThreadContextState = {
        ...targetThread.context,
        ...(opts?.overrideContext || {}),
      };

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const userMsgId = `msg_u_${Date.now()}`;
      const assistantMsgId = `msg_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const now = new Date().toISOString();

      const userMsg: InvestigationMessage = {
        id: userMsgId,
        role: 'user',
        timestamp: now,
        question: q,
        queryType: 'natural',
        graphRevisionAtRun: graphRevision,
        workspaceId: activeWorkspaceId,
        contextApplied: mergedCtx,
      };

      const pendingMsg: InvestigationMessage = {
        id: assistantMsgId,
        role: 'assistant',
        timestamp: now,
        question: q,
        queryType: 'natural',
        graphRevisionAtRun: graphRevision,
        workspaceId: activeWorkspaceId,
        isLoading: true,
        loadingStage: 'Resolving thread context and compiling query…',
        contextApplied: mergedCtx,
      };

      appendMessages(
        targetThreadId,
        opts?.skipUserAppend ? [pendingMsg] : [userMsg, pendingMsg],
        { autoTitleFromQuestion: q, revision: graphRevision }
      );
      setActiveMessageId(assistantMsgId);
      setComposerQuestion('');

      try {
        const ans = await api.executeNaturalQuery(q, maxHops, useLlmSynthesis, {
          context: {
            focused_entity_id: mergedCtx.focusedEntityId,
            focused_entity_name: mergedCtx.focusedEntityName,
            previous_entity_ids: mergedCtx.previousEntityIds,
            previous_answer_entity_ids: mergedCtx.previousAnswerEntityIds,
            previous_question: mergedCtx.previousQuestion,
            source_document_ids: mergedCtx.sourceDocumentIds,
            excluded_document_ids: mergedCtx.excludedDocumentIds,
            temporal_constraint: mergedCtx.temporalConstraint,
          },
          signal: controller.signal,
          allowDeterministicWhenOffline: true,
        });

        const failure = classifyGroundedFailure(ans);
        // Derive updated context entities cleanly
        const pathEntityIds = Array.from(
          new Set(
            (ans.paths_detail || []).flatMap((p) =>
              p.segments.flatMap((s) => [s.from_entity_id, s.to_entity_id])
            )
          )
        );
        const answerEntityIds = Array.from(
          new Set((ans.paths_detail || []).map((p) => p.terminal_entity_id))
        );
        const singleFocus =
          answerEntityIds.length === 1
            ? effectiveEntities.find((e) => e.id === answerEntityIds[0])
            : null;

        const nextCtxPatch: Partial<ThreadContextState> = {
          previousQuestion: ans.resolved_question || q,
          previousEntityIds: pathEntityIds.length > 0 ? pathEntityIds : mergedCtx.previousEntityIds,
          previousAnswerEntityIds:
            answerEntityIds.length > 0 ? answerEntityIds : mergedCtx.previousAnswerEntityIds,
          ...(singleFocus
            ? { focusedEntityId: singleFocus.id, focusedEntityName: singleFocus.canonical_name }
            : {}),
        };

        const finalizedMsg: Partial<InvestigationMessage> = {
          isLoading: false,
          loadingStage: undefined,
          resolvedQuestion: ans.resolved_question || q,
          answerText: ans.answer,
          groundedAnswer: ans,
          executedPlan: ans.executed_plan || null,
          failureState: failure,
          selectedPathIndex: 0,
        };

        updateMessage(targetThreadId, assistantMsgId, finalizedMsg, nextCtxPatch, graphRevision);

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

        if (ans.paths_detail && ans.paths_detail.length > 0) {
          syncCanvasToMessage(
            {
              ...pendingMsg,
              ...finalizedMsg,
              id: assistantMsgId,
            },
            0
          );
        }
      } catch (err: any) {
        let failureState: InvestigationFailureInfo;
        if (err?.name === 'AbortError') {
          failureState = {
            code: 'ABORTED',
            title: 'Investigation Stopped',
            description: 'You stopped execution before completion.',
          };
        } else if (err instanceof ApiOfflineError) {
          failureState = {
            code: 'BACKEND_OFFLINE',
            title: 'Backend Unreachable',
            description: err.message,
          };
        } else if (err instanceof ApiHttpError && err.status === 503) {
          failureState = {
            code: 'OLLAMA_OFFLINE',
            title: 'Local LLM Unavailable for Freeform Query',
            description:
              'Deterministic compilation did not match this wording and local Ollama inference is offline. Switch to the Guided Builder or rephrase with an explicit relation.',
          };
        } else {
          failureState = {
            code: 'EXECUTION_FAILED',
            title: 'Query Execution Failed',
            description: err?.message || 'Unexpected error during investigation.',
          };
        }
        updateMessage(targetThreadId, assistantMsgId, {
          isLoading: false,
          loadingStage: undefined,
          failureState,
        });
      }
    },
    [
      activeThread,
      threads,
      graphRevision,
      activeWorkspaceId,
      maxHops,
      useLlmSynthesis,
      appendMessages,
      effectiveEntities,
      updateMessage,
      recordInvestigation,
      syncCanvasToMessage,
    ]
  );

  // Execute Guided Builder Structured Plan inside active thread
  const executeGuidedPlanInThread = useCallback(
    async (plan: StructuredQueryPlan, readableQuestion: string, overrideThreadId?: string) => {
      if (!activeThread && !overrideThreadId) return;
      const targetThreadId = overrideThreadId || activeThread!.id;

      // Sync source/temporal choices into active thread context so future turns remain consistent
      const nextCtxPatch: Partial<ThreadContextState> = {
        sourceDocumentIds: plan.source_document_ids || [],
        excludedDocumentIds: plan.excluded_document_ids || [],
        temporalConstraint: plan.temporal_constraint || null,
      };
      updateThreadContext(targetThreadId, nextCtxPatch);

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const userMsgId = `msg_u_${Date.now()}`;
      const assistantMsgId = `msg_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const now = new Date().toISOString();

      const pendingMsg: InvestigationMessage = {
        id: assistantMsgId,
        role: 'assistant',
        timestamp: now,
        question: readableQuestion,
        queryType: 'structured',
        graphRevisionAtRun: graphRevision,
        workspaceId: activeWorkspaceId,
        isLoading: true,
        loadingStage: 'Running deterministic graph traversal…',
      };

      appendMessages(
        targetThreadId,
        [
          {
            id: userMsgId,
            role: 'user',
            timestamp: now,
            question: readableQuestion,
            queryType: 'structured',
            graphRevisionAtRun: graphRevision,
            workspaceId: activeWorkspaceId,
            contextApplied: { ...(activeThread?.context || { previousEntityIds: [], previousAnswerEntityIds: [], sourceDocumentIds: [], excludedDocumentIds: [] }), ...nextCtxPatch },
          },
          pendingMsg,
        ],
        { autoTitleFromQuestion: readableQuestion, revision: graphRevision }
      );
      setActiveMessageId(assistantMsgId);
      setBuilderOpen(false);

      try {
        const res = await api.executeQuery(plan, { signal: controller.signal });
        const hasContradictions = Boolean(res.conflicting_claims && res.conflicting_claims.length > 0);
        const failure: InvestigationFailureInfo | null =
          res.status === 'insufficient_evidence'
            ? {
                code: 'INSUFFICIENT_EVIDENCE',
                title: 'Insufficient Graph Evidence',
                description: res.explanation,
              }
            : hasContradictions || res.status === 'contradiction_detected'
            ? {
                code: 'CONTRADICTION_DETECTED',
                title: 'Conflicting Evidence Detected',
                description: res.explanation,
              }
            : null;

        const pathEntityIds = Array.from(
          new Set(res.paths.flatMap((p) => p.segments.flatMap((s) => [s.from_entity.id, s.to_entity.id])))
        );
        const answerEntityIds = res.matching_entities.map((e) => e.id);

        const finalized: Partial<InvestigationMessage> = {
          isLoading: false,
          loadingStage: undefined,
          answerText: res.explanation,
          structuredResult: res,
          executedPlan: plan,
          failureState: failure,
          selectedPathIndex: 0,
        };

        updateMessage(
          targetThreadId,
          assistantMsgId,
          finalized,
          {
            previousQuestion: readableQuestion,
            previousEntityIds: pathEntityIds,
            previousAnswerEntityIds: answerEntityIds,
          },
          graphRevision
        );

        recordInvestigation({
          question: readableQuestion,
          machineStatus: res.status,
          hasContradictions,
          terminalEntities: res.matching_entities.map((e) => e.canonical_name),
          hopCount: res.hop_count || 0,
          confidence: res.confidence || 0,
          supportingDocumentIds: Array.from(
            new Set(res.paths.flatMap((p) => p.supporting_document_ids || []))
          ),
          executedPlan: plan,
          answerSummary: res.explanation,
        });

        syncCanvasToMessage({ ...pendingMsg, ...finalized, id: assistantMsgId }, 0);
      } catch (err: any) {
        updateMessage(targetThreadId, assistantMsgId, {
          isLoading: false,
          failureState: {
            code: err?.name === 'AbortError' ? 'ABORTED' : 'EXECUTION_FAILED',
            title: err?.name === 'AbortError' ? 'Stopped' : 'Guided Query Failed',
            description: err?.message || 'Unable to execute guided plan.',
          },
        });
      }
    },
    [
      activeThread,
      graphRevision,
      activeWorkspaceId,
      updateThreadContext,
      appendMessages,
      onExecuteQuery,
      updateMessage,
      recordInvestigation,
      syncCanvasToMessage,
    ]
  );

  // Consume external launch (Home, History, Command Palette, Entity Menu)
  useEffect(() => {
    if (!pendingInvestigation || !activeThread) return;
    const launch = pendingInvestigation;
    clearPendingInvestigation();

    if (launch.staleSinceRun && launch.reopenedFromHistory) {
      const fresh = createThread({
        title: launch.question.slice(0, 48),
      });
      const now = new Date().toISOString();
      appendMessages(fresh.id, [
        {
          id: `msg_u_${Date.now()}`,
          role: 'user',
          timestamp: now,
          question: launch.question,
          queryType: 'natural',
          graphRevisionAtRun: launch.reopenedFromHistory.graphRevisionAtRun,
          workspaceId: activeWorkspaceId,
        },
        {
          id: `msg_a_${Date.now()}`,
          role: 'assistant',
          timestamp: now,
          question: launch.question,
          queryType: 'natural',
          answerText: launch.reopenedFromHistory.answerSummary || 'Saved snapshot from an earlier graph revision.',
          executedPlan: launch.reopenedFromHistory.executedPlan || null,
          graphRevisionAtRun: launch.reopenedFromHistory.graphRevisionAtRun,
          workspaceId: activeWorkspaceId,
        },
      ]);
      return;
    }

    if (launch.discoveryContext) {
      const dc = launch.discoveryContext;
      const targetEnt = dc.targetEntityId
        ? effectiveEntities.find((e) => e.id === dc.targetEntityId)
        : undefined;
      const fresh = createThread({
        title: `Discovery: ${dc.discoveryTitle.slice(0, 44)}`,
        branchedFromEntityName: dc.targetEntityName || targetEnt?.canonical_name || null,
        initialContext: {
          focusedEntityId: targetEnt?.id || dc.targetEntityId || null,
          focusedEntityName: dc.targetEntityName || targetEnt?.canonical_name || null,
          previousQuestion: launch.question,
          sourceDocumentIds: dc.sourceDocumentIds || [],
        },
      });
      if (dc.structuredPlan) {
        void executeGuidedPlanInThread(dc.structuredPlan, launch.question, fresh.id);
      } else if (launch.autoExecute && launch.question.trim()) {
        void executeNaturalInThread(launch.question, {
          targetThreadId: fresh.id,
          overrideContext: {
            focusedEntityId: targetEnt?.id || dc.targetEntityId || null,
            focusedEntityName: dc.targetEntityName || targetEnt?.canonical_name || null,
            sourceDocumentIds: dc.sourceDocumentIds || [],
          },
        });
      } else {
        setComposerQuestion(launch.question);
      }
      return;
    }

    if (launch.autoExecute && launch.question.trim()) {
      void executeNaturalInThread(launch.question);
    } else {
      setComposerQuestion(launch.question);
    }
  }, [pendingInvestigation, activeThread?.id]);

  // Handlers
  const handleChallengeMessage = (msg: InvestigationMessage) => {
    const plan = msg.executedPlan || msg.groundedAnswer?.executed_plan;
    if (!plan) return;
    const targetName =
      msg.groundedAnswer?.terminal_entities?.[0] ||
      msg.structuredResult?.matching_entities?.[0]?.canonical_name ||
      plan.start_entity;
    const targetEnt = effectiveEntities.find(
      (e) => e.canonical_name === targetName || e.id === targetName
    );
    challengeInStressLab({
      id: `stress_${Date.now()}`,
      title: `Challenge: ${targetEnt?.canonical_name || targetName}`,
      question: msg.resolvedQuestion || msg.question,
      plan,
      targetEntityId: targetEnt?.id || msg.groundedAnswer?.paths_detail?.[0]?.terminal_entity_id || plan.start_entity,
      targetName: targetEnt?.canonical_name || targetName,
      sourceDocumentIds: plan.source_document_ids || [],
      excludedDocumentIds: plan.excluded_document_ids || [],
      temporalConstraint: plan.temporal_constraint || null,
      supportingQuotes: msg.groundedAnswer?.supporting_quotes || [],
      pathsSummary: (msg.groundedAnswer?.paths_detail || []).map((p) =>
        p.segments.map((s) => `${s.from_entity_name} —${s.predicate}→ ${s.to_entity_name}`).join(' | ')
      ),
    });
  };

  const handleSaveFinding = (msg: InvestigationMessage) => {
    if (!activeThread) return;
    const finding = saveFinding(activeThread, msg);
    pushNotification({
      title: 'Finding bookmarked',
      message: `"${finding.title}" saved locally for revisit or comparison.`,
      tone: 'success',
    });
  };

  const handleCompareFromMessage = (msg: InvestigationMessage) => {
    if (!activeThread) return;
    const saved = savedFindings.find((f) => f.messageId === msg.id) || saveFinding(activeThread, msg);
    const next = compareSelectedIds.includes(saved.id)
      ? compareSelectedIds
      : [...compareSelectedIds, saved.id].slice(-2);
    setCompareSelectedIds(next);
    if (next.length === 2) {
      setCompareModalOpen(true);
    } else {
      pushNotification({
        title: 'Select a second finding to compare',
        message: 'Bookmark or click Compare on another message or choose from the Saved tab.',
        tone: 'info',
      });
    }
  };

  const handleBranchFromMessage = (msg: InvestigationMessage, entityName?: string) => {
    if (!activeThread) return;
    const ent = entityName
      ? effectiveEntities.find((e) => e.canonical_name === entityName || e.id === entityName)
      : null;
    createThread({
      title: ent ? `Branch: ${ent.canonical_name}` : `Branch: ${msg.question.slice(0, 36)}`,
      parentThreadId: activeThread.id,
      parentMessageId: msg.id,
      branchedFromEntityName: ent?.canonical_name || entityName || null,
      initialContext: {
        focusedEntityId: ent?.id || null,
        focusedEntityName: ent?.canonical_name || entityName || null,
        previousQuestion: msg.resolvedQuestion || msg.question,
        previousAnswerEntityIds: ent ? [ent.id] : [],
        sourceDocumentIds: activeThread.context.sourceDocumentIds,
        excludedDocumentIds: activeThread.context.excludedDocumentIds,
        temporalConstraint: activeThread.context.temporalConstraint,
      },
    });
    pushNotification({
      title: 'Branched new thread',
      message: ent
        ? `Focused on ${ent.canonical_name} with active constraints carried forward.`
        : 'Started independent branch conversation.',
      tone: 'info',
    });
  };

  const handleFocusStepOnGraph = (fromId: string, toId: string, claimId: string) => {
    if (layoutConfig.mode === 'conversation') {
      updateLayout({ mode: 'split' });
    }
    if (cyRef.current) {
      cameraRef.current.focusReasoningPath([fromId, toId], [`edge_${claimId}`], animDuration);
    }
  };

  const handleStartWalkthrough = (msg: InvestigationMessage, pathIndex: number) => {
    syncCanvasToMessage(msg, pathIndex);
    if (layoutConfig.mode === 'conversation') {
      updateLayout({ mode: 'split' });
    }
    const detail = msg.groundedAnswer?.paths_detail?.[pathIndex];
    const structP = msg.structuredResult?.paths?.[pathIndex];
    const steps: ReasoningHopStep[] = detail
      ? detail.segments.map((s) => ({
          fromEntityId: s.from_entity_id,
          toEntityId: s.to_entity_id,
          edgeId: `edge_${s.claim_id}`,
          claimPredicate: s.predicate,
        }))
      : structP
      ? structP.segments.map((s) => ({
          fromEntityId: s.from_entity.id,
          toEntityId: s.to_entity.id,
          edgeId: `edge_${s.claim.id}`,
          claimPredicate: s.claim.predicate,
        }))
      : [];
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

  const suggestedPrompts = useMemo(() => {
    if (suggestedInvestigations.length > 0) {
      return suggestedInvestigations.slice(0, 4).map((s) => ({
        label: s.badge,
        question: s.question,
      }));
    }
    return [
      {
        label: '3-hop Prometheus Technology',
        question:
          'What technology was developed by the organization founded by the researcher who worked on Project Prometheus?',
      },
      {
        label: 'Synapse Bio Founder',
        question: 'Who founded Synapse Bio?',
      },
      {
        label: 'Contradiction Check: Alyssa Vance',
        question: 'Did Dr. Alyssa Vance found Cognitive Dynamics?',
      },
    ];
  }, [suggestedInvestigations]);

  const isInspectorVisible =
    layoutConfig.mode !== 'conversation' &&
    Boolean(layoutConfig.inspectorOpen && (activeEntity || activeClaim || activeMessage?.groundedAnswer || activeMessage?.structuredResult));

  const compareFindingsPair = useMemo(
    () => savedFindings.filter((f) => compareSelectedIds.includes(f.id)).slice(0, 2),
    [savedFindings, compareSelectedIds]
  );

  return (
    <div className="h-[calc(100vh-52px)] w-full flex flex-col bg-[#141413] text-[#F0EEE6] font-sans overflow-hidden">
      {/* Slim Workspace Utility Bar */}
      <div className="h-11 px-3 border-b border-[#343430] bg-[#1B1B19] flex items-center justify-between gap-3 flex-shrink-0">
        {/* Left: Sidebar Toggle & Thread Name */}
        <div className="flex items-center gap-2 min-w-0">
          {!layoutConfig.leftSidebarOpen && (
            <button
              type="button"
              onClick={() => updateLayout({ leftSidebarOpen: true })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#242422] hover:bg-[#2A2A27] border border-[#343430] text-[11.5px] text-[#F0EEE6]"
              title="Open threads sidebar"
            >
              <PanelLeftOpen className="w-3.5 h-3.5 text-[#D97757]" />
              <span className="hidden sm:inline">Threads</span>
            </button>
          )}
          <div className="min-w-0 flex items-center gap-2">
            <span className="text-[13px] font-medium text-[#F0EEE6] truncate max-w-[220px] md:max-w-xs">
              {activeThread?.title || 'Untitled Investigation'}
            </span>
            {activeThread?.branchedFromEntityName && (
              <span className="hidden md:inline-flex px-2 py-0.5 rounded bg-[#4B93A6]/15 border border-[#4B93A6]/30 text-[10.5px] font-mono text-[#62A4B5]">
                Branched from {activeThread.branchedFromEntityName}
              </span>
            )}
          </div>
        </div>

        {/* Center: Persistable Workspace Layout Modes */}
        <div
          className="flex items-center p-0.5 rounded-lg bg-[#141413] border border-[#343430] text-[11.5px]"
          role="group"
          aria-label="Workspace layout mode"
        >
          {(
            [
              { id: 'conversation', label: 'Conversation', icon: MessageSquareText },
              { id: 'split', label: 'Split workspace', icon: Columns2 },
              { id: 'graph', label: 'Graph focus', icon: Network },
            ] as Array<{ id: InvestigationLayoutMode; label: string; icon: any }>
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => updateLayout({ mode: id })}
              data-testid={`layout-mode-${id}`}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors ${
                layoutConfig.mode === id
                  ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                  : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${layoutConfig.mode === id ? 'text-[#D97757]' : ''}`} />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>

        {/* Right: Compare & Inspector Toggle */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {compareFindingsPair.length === 2 && (
            <button
              type="button"
              onClick={() => setCompareModalOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#D97757]/15 border border-[#D97757]/40 text-[11px] font-medium text-[#D97757]"
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>Compare (2)</span>
            </button>
          )}
          <div className="hidden lg:flex items-center gap-1.5 text-[11px] font-mono text-[#7E7C75] px-2">
            <span>{effectiveEntities.length} entities</span>
            <span>·</span>
            <span>{effectiveClaims.length} claims</span>
          </div>
          {layoutConfig.mode !== 'conversation' && (
            <button
              type="button"
              onClick={() => updateLayout({ inspectorOpen: !layoutConfig.inspectorOpen })}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11.5px] transition-colors ${
                layoutConfig.inspectorOpen
                  ? 'bg-[#242422] border-[#D97757]/50 text-[#F0EEE6]'
                  : 'bg-[#141413] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
              title="Toggle contextual inspector"
            >
              <PanelRightOpen className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Inspector</span>
            </button>
          )}
        </div>
      </div>

      {/* Main 3-Region Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Region 1: Collapsible Thread & Saved Findings Sidebar */}
        {layoutConfig.leftSidebarOpen && (
          <div className="w-64 xl:w-[272px] flex-shrink-0 h-full">
            <ThreadSidebar
              threads={threads}
              activeThreadId={activeThreadId}
              savedFindings={savedFindings}
              compareSelectedIds={compareSelectedIds}
              isRevisionStale={isRevisionStale}
              onSelectThread={(tid) => selectThread(tid)}
              onCreateThread={() => createThread()}
              onRenameThread={renameThread}
              onDuplicateThread={duplicateThread}
              onDeleteThread={deleteThread}
              onSelectSavedFinding={(finding: SavedFinding) => {
                selectThread(finding.threadId);
                setActiveMessageId(finding.messageId);
              }}
              onRemoveSavedFinding={removeSavedFinding}
              onToggleCompareFinding={(fid) =>
                setCompareSelectedIds((prev) =>
                  prev.includes(fid) ? prev.filter((x) => x !== fid) : [...prev, fid].slice(-2)
                )
              }
              onOpenCompareModal={() => setCompareModalOpen(true)}
              onCollapse={() => updateLayout({ leftSidebarOpen: false })}
            />
          </div>
        )}

        {/* Regions 2 & 3 Container (Conversation + Synchronized Canvas) */}
        <div ref={splitContainerRef} className="flex-1 min-w-0 flex h-full overflow-hidden relative">
          {/* Region 2: Conversation Stream & Composer / Guided Builder */}
          {layoutConfig.mode !== 'graph' && (
            <section
              aria-label="Conversation workspace"
              style={
                layoutConfig.mode === 'split'
                  ? { width: `${splitRatio * 100}%` }
                  : { width: '100%' }
              }
              className="flex flex-col min-w-[340px] h-full bg-[#141413] border-r border-[#343430] overflow-hidden"
            >
              <ConversationTimeline
                messages={activeThread?.messages || []}
                activeMessageId={activeMessageId}
                entities={effectiveEntities}
                savedFindings={savedFindings}
                suggestedPrompts={suggestedPrompts}
                isStaleThread={Boolean(
                  activeThread &&
                    activeThread.messages.length > 0 &&
                    isRevisionStale(activeThread.graphRevisionAtLastRun)
                )}
                onSelectMessage={(msg) => {
                  setActiveMessageId(msg.id);
                  syncCanvasToMessage(msg);
                }}
                onSelectPathIndex={(msgId, pathIndex) => {
                  if (!activeThread) return;
                  updateMessage(activeThread.id, msgId, { selectedPathIndex: pathIndex });
                  const msg = activeThread.messages.find((m) => m.id === msgId);
                  if (msg) syncCanvasToMessage(msg, pathIndex);
                }}
                onInspectEvidence={(ev: Evidence) => {
                  void inspectClaimById(ev.claim_id);
                  const found = effectiveClaims.find((c) => c.id === ev.claim_id);
                  if (found && cyRef.current) {
                    setSelectedClaimId(found.id);
                    const edge = cyRef.current.getElementById(`edge_${found.id}`);
                    if (edge.length > 0) {
                      cyRef.current.elements().removeClass('selected subdued');
                      edge.addClass('selected');
                      edge.connectedNodes().addClass('selected');
                    }
                  }
                }}
                onOpenDocumentInVault={onSelectDocument}
                onExcludeDocumentFromThread={(docId) => {
                  if (!activeThread) return;
                  const existing = activeThread.context.excludedDocumentIds || [];
                  if (!existing.includes(docId)) {
                    updateThreadContext(activeThread.id, {
                      excludedDocumentIds: [...existing, docId],
                      sourceDocumentIds: activeThread.context.sourceDocumentIds.filter(
                        (d) => d !== docId
                      ),
                    });
                    pushNotification({
                      title: `Excluded ${docId}`,
                      message: `Excluded ${docId} from subsequent queries in this thread.`,
                      tone: 'info',
                    });
                  }
                }}
                onFocusEntityFromMessage={(nameOrId) => {
                  if (!activeThread) return;
                  const ent = effectiveEntities.find(
                    (e) => e.canonical_name === nameOrId || e.id === nameOrId
                  );
                  if (!ent) return;
                  updateThreadContext(activeThread.id, {
                    focusedEntityId: ent.id,
                    focusedEntityName: ent.canonical_name,
                  });
                  setSelectedEntityId(ent.id);
                  updateLayout({ inspectorOpen: true });
                  if (cyRef.current) {
                    cameraRef.current.focusNeighbourhood(ent.id, animDuration);
                  }
                }}
                onRunFollowUp={(q) => void executeNaturalInThread(q)}
                onResolveAmbiguity={(candName, origQ) => {
                  const ent = effectiveEntities.find((e) => e.canonical_name === candName);
                  if (!activeThread) return;
                  void executeNaturalInThread(origQ, {
                    overrideContext: {
                      focusedEntityId: ent?.id || null,
                      focusedEntityName: candName,
                    },
                  });
                }}
                onChallengeMessage={handleChallengeMessage}
                onSaveFinding={handleSaveFinding}
                onCompareFinding={handleCompareFromMessage}
                onBranchFromMessage={handleBranchFromMessage}
                onOpenGuidedBuilder={(seedPlan) => {
                  setBuilderSeedPlan(seedPlan || null);
                  setBuilderOpen(true);
                }}
                onStartWalkthrough={handleStartWalkthrough}
                onAbortQuery={() => abortControllerRef.current?.abort()}
                onRetryMessage={(msg) => void executeNaturalInThread(msg.question)}
                onClearConstraintsAndRetry={(msg) => {
                  if (!activeThread) return;
                  updateThreadContext(activeThread.id, {
                    sourceDocumentIds: [],
                    excludedDocumentIds: [],
                    temporalConstraint: null,
                  });
                  void executeNaturalInThread(msg.question, {
                    overrideContext: {
                      sourceDocumentIds: [],
                      excludedDocumentIds: [],
                      temporalConstraint: null,
                    },
                  });
                }}
                onFocusStepOnGraph={handleFocusStepOnGraph}
              />

              {builderOpen ? (
                <GuidedInvestigationBuilder
                  entities={effectiveEntities}
                  documents={documents}
                  initialPlan={builderSeedPlan}
                  loading={isRunningQuery}
                  onExecute={executeGuidedPlanInThread}
                  onClose={() => setBuilderOpen(false)}
                />
              ) : (
                <InvestigationComposer
                  question={composerQuestion}
                  onChangeQuestion={setComposerQuestion}
                  onSubmit={() => void executeNaturalInThread(composerQuestion)}
                  onAbort={() => abortControllerRef.current?.abort()}
                  loading={isRunningQuery}
                  maxHops={maxHops}
                  onChangeMaxHops={setMaxHops}
                  useLlmSynthesis={useLlmSynthesis}
                  onToggleLlmSynthesis={setUseLlmSynthesis}
                  llmStatus={llmStatus || null}
                  entities={effectiveEntities}
                  documents={documents}
                  totalSourcesCount={health?.total_documents}
                  threadContext={
                    activeThread?.context || {
                      previousEntityIds: [],
                      previousAnswerEntityIds: [],
                      sourceDocumentIds: [],
                      excludedDocumentIds: [],
                    }
                  }
                  onUpdateThreadContext={(patch) =>
                    activeThread && updateThreadContext(activeThread.id, patch)
                  }
                  onOpenGuidedBuilder={() => {
                    setBuilderSeedPlan(null);
                    setBuilderOpen(true);
                  }}
                />
              )}
            </section>
          )}

          {/* Resizable Split Handle */}
          {layoutConfig.mode === 'split' && (
            <div
              role="separator"
              aria-orientation="vertical"
              onMouseDown={() => setIsDraggingSplit(true)}
              onDoubleClick={() => setSplitRatio(0.54)}
              title="Drag to resize conversation & graph canvas (double-click to reset)"
              className="w-1.5 bg-[#1B1B19] hover:bg-[#D97757]/60 cursor-col-resize transition-colors flex-shrink-0"
            />
          )}

          {/* Region 3: Synchronized Interactive Reasoning Canvas */}
          {layoutConfig.mode !== 'conversation' && (
            <div className="flex-1 min-w-[280px] relative flex flex-col bg-[#141413] overflow-hidden">
              <div
                className="absolute inset-0 pointer-events-none opacity-20"
                style={{
                  backgroundImage:
                    'radial-gradient(circle at center, rgba(217, 119, 87, 0.05) 0%, transparent 70%), linear-gradient(#242422 1px, transparent 1px), linear-gradient(90deg, #242422 1px, transparent 1px)',
                  backgroundSize: '100% 100%, 48px 48px, 48px 48px',
                }}
              />

              {/* Canvas Top Controls (single collision-free flex header) */}
              <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
                <div className="flex items-center gap-2 pointer-events-auto min-w-0">
                  <div className="flex items-center p-0.5 rounded-lg bg-[#1B1B19]/90 border border-[#343430] backdrop-blur-md">
                    <button
                      type="button"
                      onClick={() => setGraphMode('graph')}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium ${
                        graphMode === 'graph' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F]'
                      }`}
                    >
                      <Network className="w-3 h-3 text-[#D97757]" />
                      <span>Semantic</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setGraphMode('evidence')}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium ${
                        graphMode === 'evidence' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F]'
                      }`}
                    >
                      <Layers className="w-3 h-3" />
                      <span>Evidence</span>
                    </button>
                  </div>

                  <div className="hidden 2xl:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1B1B19]/90 border border-[#343430] text-[10.5px] font-mono text-[#A6A59F]">
                    <span className="text-[#D97757] capitalize">{semanticDensity}</span>
                  </div>
                </div>

                {/* Camera & Fullscreen Controls */}
                <div className="flex items-center gap-1.5 pointer-events-auto flex-shrink-0">
                  <div className="flex items-center p-0.5 rounded-lg bg-[#1B1B19]/90 border border-[#343430] backdrop-blur-md text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setCameraMode('auto');
                        cameraRef.current.fitGraph(45);
                      }}
                      className={`px-2 py-1 rounded-md ${
                        cameraMode === 'auto' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F]'
                      }`}
                    >
                      Fit
                    </button>
                    <button
                      type="button"
                      onClick={() => setCameraMode('focus')}
                      className={`px-2 py-1 rounded-md ${
                        cameraMode === 'focus' ? 'bg-[#242422] text-[#F0EEE6]' : 'text-[#A6A59F]'
                      }`}
                    >
                      Focus
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!canvasRef.current) return;
                      if (!document.fullscreenElement) {
                        canvasRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
                      } else {
                        document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
                      }
                    }}
                    className="p-1.5 rounded-lg bg-[#1B1B19]/90 border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]"
                    title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  >
                    {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Bottom-Left Zoom */}
              <div className="absolute bottom-4 left-4 z-10 flex flex-col rounded-lg bg-[#1B1B19]/90 border border-[#343430] overflow-hidden backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => cameraRef.current.zoomIn()}
                  className="p-1.5 text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422]"
                  title="Zoom In"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <div className="h-[1px] bg-[#343430]" />
                <button
                  type="button"
                  onClick={() => cameraRef.current.zoomOut()}
                  className="p-1.5 text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422]"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
              </div>

              <GraphMinimap cy={cyInstance} />

              {/* Cytoscape Canvas */}
              <div ref={canvasRef} className="flex-1 w-full h-full cursor-grab active:cursor-grabbing" />

              {/* Cinematic Timeline Overlay when active */}
              {cinematicSteps.length > 0 && isCinematicPlaying && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-[90%] max-w-lg z-20">
                  <CinematicTimeline
                    steps={cinematicSteps}
                    currentStepIndex={cinematicStepIndex}
                    isPlaying={isCinematicPlaying}
                    onPlay={() => setIsCinematicPlaying(true)}
                    onPause={() => {
                      cameraRef.current.stopAnimation();
                      setIsCinematicPlaying(false);
                    }}
                    onStepSelect={(idx) => {
                      setCinematicStepIndex(idx);
                      const st = cinematicSteps[idx];
                      if (st) {
                        cameraRef.current.focusReasoningPath(
                          [st.fromEntityId, st.toEntityId],
                          st.edgeId ? [st.edgeId] : [],
                          animDuration
                        );
                      }
                    }}
                    onPrev={() => setCinematicStepIndex(Math.max(0, cinematicStepIndex - 1))}
                    onNext={() =>
                      setCinematicStepIndex(Math.min(cinematicSteps.length - 1, cinematicStepIndex + 1))
                    }
                    onRestart={() => setCinematicStepIndex(0)}
                    onExit={() => {
                      cameraRef.current.stopAnimation();
                      setIsCinematicPlaying(false);
                      setCameraMode('auto');
                      cameraRef.current.fitGraph(45);
                    }}
                  />
                </div>
              )}

              {/* Graph Focus Quick Question Pill when Conversation hidden */}
              {layoutConfig.mode === 'graph' && (
                <div className="absolute bottom-4 left-16 right-40 max-w-xl mx-auto z-20 flex items-center gap-2 p-2 rounded-xl bg-[#1B1B19]/95 border border-[#343430] shadow-xl backdrop-blur-md">
                  <input
                    type="text"
                    value={composerQuestion}
                    onChange={(e) => setComposerQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && composerQuestion.trim() && !isRunningQuery) {
                        void executeNaturalInThread(composerQuestion);
                      }
                    }}
                    placeholder="Quick graph query… (switch to Split workspace for full thread)"
                    className="flex-1 bg-transparent text-[12.5px] text-[#F0EEE6] placeholder-[#7E7C75] focus:outline-none px-2"
                  />
                  <button
                    type="button"
                    onClick={() => updateLayout({ mode: 'split' })}
                    className="px-2.5 py-1 rounded bg-[#242422] border border-[#343430] text-[11px] text-[#D97757]"
                  >
                    Open Thread
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Contextual Evidence & Node Inspector */}
          {isInspectorVisible && (
            <ContextualInspector
              selectedEntity={activeEntity}
              selectedClaim={activeClaim}
              groundedAnswer={activeMessage?.groundedAnswer || null}
              structuredResult={activeMessage?.structuredResult || null}
              activePlan={activeMessage?.executedPlan || activeMessage?.groundedAnswer?.executed_plan || null}
              questionText={activeMessage?.resolvedQuestion || activeMessage?.question}
              connectedEntities={connectedEntities}
              onSelectEntity={(ent) => {
                setSelectedEntityId(ent.id);
                setSelectedClaimId(null);
                if (cyRef.current) {
                  cameraRef.current.focusNeighbourhood(ent.id, animDuration);
                }
              }}
              onSelectClaim={(clm) => {
                setSelectedClaimId(clm.id);
                setSelectedEntityId(null);
                void inspectClaimById(clm.id);
              }}
              onSelectDocument={onSelectDocument}
              onStartCinematic={() =>
                activeMessage && handleStartWalkthrough(activeMessage, activeMessage.selectedPathIndex ?? 0)
              }
              onClose={() => {
                setSelectedEntityId(null);
                setSelectedClaimId(null);
                updateLayout({ inspectorOpen: false });
                if (cyRef.current) {
                  cyRef.current.elements().removeClass('selected subdued path-highlight');
                  cameraRef.current.fitGraph(45);
                }
              }}
            />
          )}
        </div>
      </div>

      {/* Saved Findings Comparison Modal */}
      <FindingComparisonModal
        findings={compareFindingsPair}
        isOpen={compareModalOpen && compareFindingsPair.length === 2}
        onClose={() => setCompareModalOpen(false)}
      />
    </div>
  );
};
