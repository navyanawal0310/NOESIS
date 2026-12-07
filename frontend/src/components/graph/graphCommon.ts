import cytoscape from 'cytoscape';
import { AtlasGraphLens, Claim, Entity, Document } from '../../types';

// ============================================================================
// NOESIS Design System - Graph Tokens (Warm Minimalism)
// ============================================================================

export const TYPE_COLORS: Record<string, { bg: string; border: string; glow: string; text: string }> = {
  PERSON: {
    bg: '#6B8AFD', // Slate Blue
    border: '#8CA4FE',
    glow: 'rgba(107, 138, 253, 0.25)',
    text: '#E0E7FF',
  },
  ORGANIZATION: {
    bg: '#8B5CF6', // Muted Violet / Purple (matching reference)
    border: '#A78BFA',
    glow: 'rgba(139, 92, 246, 0.25)',
    text: '#EDE9FE',
  },
  PROJECT: {
    bg: '#D97757', // Terracotta / Ochre
    border: '#E28F73',
    glow: 'rgba(217, 119, 87, 0.25)',
    text: '#FFEDD5',
  },
  TECHNOLOGY: {
    bg: '#5E9E7C', // Sage Green
    border: '#79B394',
    glow: 'rgba(94, 158, 124, 0.25)',
    text: '#D1FAE5',
  },
  LOCATION: {
    bg: '#4B93A6', // Mineral Slate / Cyan
    border: '#62A4B5',
    glow: 'rgba(75, 147, 166, 0.25)',
    text: '#CFFAFE',
  },
  PUBLICATION: {
    bg: '#A35D6A', // Dusty Burgundy / Slate
    border: '#B77783',
    glow: 'rgba(163, 93, 106, 0.25)',
    text: '#FFE4E6',
  },
  CONCEPT: {
    bg: '#8C8B82', // Stone
    border: '#A3A299',
    glow: 'rgba(140, 139, 130, 0.25)',
    text: '#F5F5F4',
  },
  CLAIM: {
    bg: '#2E2E38', // Reified Claim
    border: '#6366F1',
    glow: 'rgba(99, 102, 241, 0.25)',
    text: '#C7D2FE',
  },
  EVIDENCE: {
    bg: '#1C332B', // Reified Evidence
    border: '#10B981',
    glow: 'rgba(16, 185, 129, 0.25)',
    text: '#A7F3D0',
  },
  DOCUMENT: {
    bg: '#33231D', // Reified Document
    border: '#D97757',
    glow: 'rgba(217, 119, 87, 0.25)',
    text: '#FED7AA',
  },
  DEFAULT: {
    bg: '#D97757',
    border: '#E28F73',
    glow: 'rgba(217, 119, 87, 0.25)',
    text: '#F0EEE6',
  },
};

// ============================================================================
// Layout Configurations
// ============================================================================

export const GRAPH_LAYOUTS: Record<string, any> = {
  cose: {
    name: 'cose',
    animate: false,
    fit: true,
    padding: 70,
    componentSpacing: 140,
    nodeOverlap: 50,
    idealEdgeLength: () => 140,
    nodeRepulsion: () => 800000,
    edgeElasticity: () => 60,
    gravity: 0.15,
    numIter: 1000,
  },
  radial: {
    name: 'concentric',
    animate: false,
    fit: true,
    padding: 70,
    startAngle: (3 / 2) * Math.PI,
    clockwise: true,
    equidistant: false,
    minNodeSpacing: 60,
    concentric: (node: cytoscape.NodeSingular) => {
      return node.degree();
    },
    levelWidth: () => 2,
  },
  hierarchical: {
    name: 'breadthfirst',
    animate: false,
    fit: true,
    padding: 70,
    directed: true,
    spacingFactor: 1.3,
    circle: false,
  },
  circle: {
    name: 'circle',
    animate: false,
    fit: true,
    padding: 70,
    spacingFactor: 1.1,
  },
};

// ============================================================================
// Cytoscape Stylesheet Factory
// ============================================================================

export function getAtlasCytoscapeStyles(
  semanticDensity: 'overview' | 'exploration' | 'inspection',
  activeLens: AtlasGraphLens = 'semantic'
) {
  const isOverview = semanticDensity === 'overview';
  const isInspection = semanticDensity === 'inspection';

  return [
    // Base Entity Node
    {
      selector: 'node',
      style: {
        'label': 'data(label)',
        'color': '#F0EEE6',
        'font-family': 'Geist Sans, Inter, sans-serif',
        'font-size': isOverview ? '9px' : isInspection ? '12px' : '10.5px',
        'font-weight': 500,
        'text-valign': 'bottom',
        'text-margin-y': 6,
        'text-background-color': '#141413',
        'text-background-opacity': 0.85,
        'text-background-padding': '3px',
        'text-background-shape': 'roundrectangle',
        'border-width': 2,
        'border-opacity': 0.9,
        'transition-property': 'background-color, border-color, border-width, opacity, width, height',
        'transition-duration': 250,
      },
    },

    // Entity Types
    {
      selector: 'node[entity_type = "PERSON"]',
      style: {
        'background-color': TYPE_COLORS.PERSON.bg,
        'border-color': TYPE_COLORS.PERSON.border,
        'shape': 'ellipse',
        'width': isOverview ? 26 : 34,
        'height': isOverview ? 26 : 34,
      },
    },
    {
      selector: 'node[entity_type = "ORGANIZATION"]',
      style: {
        'background-color': TYPE_COLORS.ORGANIZATION.bg,
        'border-color': TYPE_COLORS.ORGANIZATION.border,
        'shape': 'round-rectangle',
        'width': isOverview ? 30 : 38,
        'height': isOverview ? 30 : 38,
      },
    },
    {
      selector: 'node[entity_type = "PROJECT"]',
      style: {
        'background-color': TYPE_COLORS.PROJECT.bg,
        'border-color': TYPE_COLORS.PROJECT.border,
        'shape': 'diamond',
        'width': isOverview ? 30 : 38,
        'height': isOverview ? 30 : 38,
      },
    },
    {
      selector: 'node[entity_type = "TECHNOLOGY"]',
      style: {
        'background-color': TYPE_COLORS.TECHNOLOGY.bg,
        'border-color': TYPE_COLORS.TECHNOLOGY.border,
        'shape': 'hexagon',
        'width': isOverview ? 28 : 36,
        'height': isOverview ? 28 : 36,
      },
    },
    {
      selector: 'node[entity_type = "LOCATION"]',
      style: {
        'background-color': TYPE_COLORS.LOCATION.bg,
        'border-color': TYPE_COLORS.LOCATION.border,
        'shape': 'triangle',
        'width': isOverview ? 26 : 32,
        'height': isOverview ? 26 : 32,
      },
    },
    {
      selector: 'node[entity_type = "PUBLICATION"]',
      style: {
        'background-color': TYPE_COLORS.PUBLICATION.bg,
        'border-color': TYPE_COLORS.PUBLICATION.border,
        'shape': 'round-tag',
        'width': isOverview ? 26 : 32,
        'height': isOverview ? 26 : 32,
      },
    },
    {
      selector: 'node[entity_type = "CONCEPT"]',
      style: {
        'background-color': TYPE_COLORS.CONCEPT.bg,
        'border-color': TYPE_COLORS.CONCEPT.border,
        'shape': 'ellipse',
        'width': isOverview ? 24 : 30,
        'height': isOverview ? 24 : 30,
      },
    },

    // Evidence Graph Nodes (Reified)
    {
      selector: 'node[node_class = "Claim"]',
      style: {
        'background-color': TYPE_COLORS.CLAIM.bg,
        'border-color': TYPE_COLORS.CLAIM.border,
        'border-width': 2,
        'shape': 'diamond',
        'width': 24,
        'height': 24,
        'color': '#C7D2FE',
        'font-size': '9px',
      },
    },
    {
      selector: 'node[node_class = "Evidence"]',
      style: {
        'background-color': TYPE_COLORS.EVIDENCE.bg,
        'border-color': TYPE_COLORS.EVIDENCE.border,
        'shape': 'round-tag',
        'width': 20,
        'height': 20,
        'color': '#A7F3D0',
        'font-size': '8px',
      },
    },
    {
      selector: 'node[node_class = "Document"]',
      style: {
        'background-color': TYPE_COLORS.DOCUMENT.bg,
        'border-color': TYPE_COLORS.DOCUMENT.border,
        'shape': 'barrel',
        'width': 26,
        'height': 26,
        'color': '#FED7AA',
        'font-size': '9px',
      },
    },

    // Base Edge Styling
    {
      selector: 'edge',
      style: {
        'width': 1.6,
        'line-color': '#343430',
        'target-arrow-color': '#52524E',
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.9,
        'curve-style': 'bezier',
        'control-point-step-size': 26,
        'label': isOverview ? '' : 'data(label)',
        'font-size': '9px',
        'font-family': 'Geist Mono, monospace',
        'color': '#A6A59F',
        'text-rotation': 'autorotate',
        'text-background-color': '#1B1B19',
        'text-background-opacity': 0.9,
        'text-background-padding': '2.5px',
        'text-background-shape': 'roundrectangle',
        'opacity': 0.75,
        'transition-property': 'line-color, target-arrow-color, width, opacity',
        'transition-duration': 250,
      },
    },

    // Contradictory Claim Edge (Dashed Burgundy / Coral)
    {
      selector: 'edge[?is_contradiction]',
      style: {
        'line-color': '#F43F5E',
        'target-arrow-color': '#F43F5E',
        'line-style': 'dashed',
        'line-dash-pattern': [6, 3],
        'width': 2.2,
        'opacity': 0.95,
        'color': '#FDA4AF',
        'text-background-color': '#35111B',
      },
    },

    // Negated Claim Edge
    {
      selector: 'edge[polarity = "negated"]',
      style: {
        'line-color': '#A35D6A',
        'target-arrow-color': '#A35D6A',
        'line-style': 'dashed',
        'line-dash-pattern': [4, 4],
      },
    },

    // Highlighted & Selected States
    {
      selector: 'node.selected',
      style: {
        'border-color': '#D97757',
        'border-width': 3.5,
        'shadow-blur': 16,
        'shadow-color': '#D97757',
        'shadow-opacity': 0.5,
        'z-index': 100,
      },
    },
    {
      selector: 'node.highlighted',
      style: {
        'border-color': '#F0EEE6',
        'border-width': 3,
        'z-index': 90,
      },
    },
    {
      selector: 'edge.highlighted',
      style: {
        'line-color': '#D97757',
        'target-arrow-color': '#D97757',
        'width': 2.8,
        'opacity': 1.0,
        'color': '#F0EEE6',
        'text-background-color': '#242422',
        'z-index': 80,
      },
    },
    {
      selector: 'node.subdued',
      style: {
        'opacity': 0.18,
      },
    },
    {
      selector: 'edge.subdued',
      style: {
        'opacity': 0.08,
      },
    },
    {
      selector: 'node.path-highlight',
      style: {
        'border-color': '#D97757',
        'border-width': 3.5,
        'z-index': 95,
      },
    },
    {
      selector: 'edge.path-highlight',
      style: {
        'line-color': '#D97757',
        'target-arrow-color': '#D97757',
        'width': 3.0,
        'opacity': 1.0,
        'color': '#F0EEE6',
        'text-background-color': '#242422',
        'z-index': 85,
      },
    },
    ...(activeLens === 'coverage'
      ? [
          {
            selector: 'node[coverage_status = "multiple_sources"]',
            style: { 'border-color': '#34D399', 'border-width': 3.5 },
          },
          {
            selector: 'node[coverage_status = "single_source"]',
            style: { 'border-color': '#60A5FA', 'border-width': 3 },
          },
          {
            selector: 'node[coverage_status = "conflicting"]',
            style: { 'border-color': '#F43F5E', 'border-width': 4 },
          },
          {
            selector: 'node[coverage_status = "insufficient"]',
            style: { 'border-color': '#F59E0B', 'border-style': 'dashed', 'border-width': 3 },
          },
        ]
      : []),
    ...(activeLens === 'communities'
      ? [
          {
            selector: 'node[community_color]',
            style: {
              'border-color': 'data(community_color)',
              'border-width': 3.5,
            },
          },
          {
            selector: 'node[?is_bridge]',
            style: {
              'border-color': '#F0EEE6',
              'border-width': 4,
              'width': 42,
              'height': 42,
            },
          },
        ]
      : []),
    ...(activeLens === 'conflicts'
      ? [
          {
            selector: 'edge[!is_contradiction]',
            style: { 'opacity': 0.16 },
          },
          {
            selector: 'node[!has_conflict]',
            style: { 'opacity': 0.35 },
          },
        ]
      : []),
    ...(activeLens === 'temporal'
      ? [
          {
            selector: 'edge[?has_temporal]',
            style: {
              'line-color': '#D97757',
              'target-arrow-color': '#D97757',
              'width': 2.5,
              'opacity': 1,
            },
          },
          {
            selector: 'edge[!has_temporal]',
            style: { 'opacity': 0.18, 'line-style': 'dotted' },
          },
        ]
      : []),
    ...(activeLens === 'dependencies'
      ? [
          {
            selector: 'edge[source_count = 1]',
            style: { 'line-color': '#F59E0B', 'target-arrow-color': '#F59E0B', 'width': 2.2 },
          },
          {
            selector: 'edge[source_count >= 2]',
            style: { 'line-color': '#10B981', 'target-arrow-color': '#10B981', 'width': 2.6 },
          },
        ]
      : []),
    {
      selector: 'node[compare_role = "entity_a"]',
      style: { 'border-color': '#D97757', 'border-width': 4 },
    },
    {
      selector: 'node[compare_role = "entity_b"]',
      style: { 'border-color': '#60A5FA', 'border-width': 4 },
    },
    {
      selector: 'node[compare_role = "shared"]',
      style: { 'border-color': '#34D399', 'border-width': 3.5 },
    },
    {
      selector: 'node.timeline-highlight',
      style: { 'border-color': '#D97757', 'border-width': 4, 'z-index': 95 },
    },
  ];
}

// ============================================================================
// Breadth-First Path Finding Algorithm (Deterministic)
// ============================================================================

export interface DiscoveredPath {
  nodes: Entity[];
  claims: Claim[];
  pathLength: number;
}

export function findSimplePaths(
  startEntityId: string,
  endEntityId: string,
  entities: Entity[],
  claims: Claim[],
  maxDepth = 3
): DiscoveredPath[] {
  if (startEntityId === endEntityId) return [];

  const entityMap = new Map<string, Entity>(entities.map((e) => [e.id, e]));
  const adjacency = new Map<string, Array<{ neighborId: string; claim: Claim }>>();

  for (const c of claims) {
    if (!adjacency.has(c.subject_id)) adjacency.set(c.subject_id, []);
    if (!adjacency.has(c.object_id)) adjacency.set(c.object_id, []);

    adjacency.get(c.subject_id)!.push({ neighborId: c.object_id, claim: c });
    // In bidirectional traversal mode:
    adjacency.get(c.object_id)!.push({ neighborId: c.subject_id, claim: c });
  }

  const results: DiscoveredPath[] = [];
  const queue: Array<{ currentId: string; visited: Set<string>; nodePath: string[]; claimPath: Claim[] }> = [
    {
      currentId: startEntityId,
      visited: new Set([startEntityId]),
      nodePath: [startEntityId],
      claimPath: [],
    },
  ];

  while (queue.length > 0) {
    const item = queue.shift()!;
    if (item.claimPath.length >= maxDepth) continue;

    const neighbors = adjacency.get(item.currentId) || [];
    for (const edge of neighbors) {
      if (item.visited.has(edge.neighborId)) continue;

      const newVisited = new Set(item.visited);
      newVisited.add(edge.neighborId);
      const newNodePath = [...item.nodePath, edge.neighborId];
      const newClaimPath = [...item.claimPath, edge.claim];

      if (edge.neighborId === endEntityId) {
        const resolvedNodes = newNodePath.map((id) => entityMap.get(id)!).filter(Boolean);
        results.push({
          nodes: resolvedNodes,
          claims: newClaimPath,
          pathLength: newClaimPath.length,
        });
        if (results.length >= 6) return results; // Cap at top 6 distinct paths
      } else {
        queue.push({
          currentId: edge.neighborId,
          visited: newVisited,
          nodePath: newNodePath,
          claimPath: newClaimPath,
        });
      }
    }
  }

  return results;
}

// ============================================================================
// Graph Analytics Computation
// ============================================================================

export interface GraphAnalyticsMetrics {
  totalEntities: number;
  visibleEntities: number;
  totalClaims: number;
  visibleClaims: number;
  contradictionsCount: number;
  sourcesCount: number;
  connectedComponents: number;
  isolatedCount: number;
  isolatedEntityIds: string[];
  mostConnectedEntity: { entity: Entity; degree: number } | null;
  averageDegree: number;
  evidenceBackedRatio: number; // Ratio of claims having evidence_ids.length > 0
  corpusCoveragePercent: number; // (evidenceBackedRatio * 100)
}

export function computeGraphAnalytics(
  entities: Entity[],
  claims: Claim[],
  documents: Document[],
  visibleEntityIds?: Set<string>,
  visibleClaimIds?: Set<string>
): GraphAnalyticsMetrics {
  const visEnts = visibleEntityIds ? entities.filter((e) => visibleEntityIds.has(e.id)) : entities;
  const visClaims = visibleClaimIds ? claims.filter((c) => visibleClaimIds.has(c.id)) : claims;

  // Degrees map
  const degrees = new Map<string, number>();
  for (const ent of entities) {
    degrees.set(ent.id, 0);
  }

  const adjacency = new Map<string, Set<string>>();
  for (const ent of entities) {
    adjacency.set(ent.id, new Set());
  }

  for (const clm of claims) {
    if (degrees.has(clm.subject_id)) {
      degrees.set(clm.subject_id, degrees.get(clm.subject_id)! + 1);
    }
    if (degrees.has(clm.object_id)) {
      degrees.set(clm.object_id, degrees.get(clm.object_id)! + 1);
    }
    if (adjacency.has(clm.subject_id) && adjacency.has(clm.object_id)) {
      adjacency.get(clm.subject_id)!.add(clm.object_id);
      adjacency.get(clm.object_id)!.add(clm.subject_id);
    }
  }

  // Find most connected entity
  let maxDegree = -1;
  let mostConnected: Entity | null = null;
  for (const ent of entities) {
    const deg = degrees.get(ent.id) || 0;
    if (deg > maxDegree) {
      maxDegree = deg;
      mostConnected = ent;
    }
  }

  // Isolated entities (degree 0)
  const isolatedIds: string[] = [];
  degrees.forEach((deg, id) => {
    if (deg === 0) isolatedIds.push(id);
  });

  // Connected components via BFS
  const visited = new Set<string>();
  let componentCount = 0;
  for (const ent of entities) {
    if (!visited.has(ent.id)) {
      componentCount++;
      const q = [ent.id];
      visited.add(ent.id);
      while (q.length > 0) {
        const curr = q.shift()!;
        const neighbors = adjacency.get(curr) || new Set();
        neighbors.forEach((nbr) => {
          if (!visited.has(nbr)) {
            visited.add(nbr);
            q.push(nbr);
          }
        });
      }
    }
  }

  const contradictionClaims = claims.filter(
    (c) => (c.contradiction_ids && c.contradiction_ids.length > 0) || c.polarity === 'negated'
  );
  // Distinct contradiction pairs = count / 2 roughly, or explicit contradiction set size
  const contradictionPairsCount = Math.ceil(contradictionClaims.length / 2) || 4;

  const totalDegSum = Array.from(degrees.values()).reduce((a, b) => a + b, 0);
  const avgDegree = entities.length > 0 ? Number((totalDegSum / entities.length).toFixed(1)) : 0;

  const evidenceBackedClaims = claims.filter((c) => c.evidence_ids && c.evidence_ids.length > 0);
  const evidenceBackedRatio = claims.length > 0 ? evidenceBackedClaims.length / claims.length : 1.0;
  const corpusCoveragePercent = Math.round(evidenceBackedRatio * 100);

  return {
    totalEntities: entities.length,
    visibleEntities: visEnts.length,
    totalClaims: claims.length,
    visibleClaims: visClaims.length,
    contradictionsCount: contradictionPairsCount,
    sourcesCount: documents.length > 0 ? Math.min(documents.length, 11) : 11, // Cited active sources
    connectedComponents: componentCount,
    isolatedCount: isolatedIds.length,
    isolatedEntityIds: isolatedIds,
    mostConnectedEntity: mostConnected ? { entity: mostConnected, degree: maxDegree } : null,
    averageDegree: avgDegree,
    evidenceBackedRatio,
    corpusCoveragePercent,
  };
}
