import React, { useEffect, useMemo, useRef, useState } from 'react';
import cytoscape from 'cytoscape';
import {
  Maximize2,
  Network,
  Play,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Claim, Document, Entity, Evidence } from '../../types';
import { GRAPH_LAYOUTS, getAtlasCytoscapeStyles } from '../graph/graphCommon';
import { GraphCameraController } from '../investigation/GraphCameraController';

interface VaultDocumentGraphProps {
  document: Document;
  entities: Entity[];
  claims: Claim[];
  evidence: Evidence[];
  selectedClaimId: string | null;
  selectedEntityId: string | null;
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
}

export const VaultDocumentGraph: React.FC<VaultDocumentGraphProps> = ({
  document,
  entities,
  claims,
  evidence,
  selectedClaimId,
  selectedEntityId,
  onSelectEntity,
  onSelectClaim,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const cameraRef = useRef<GraphCameraController>(new GraphCameraController());

  const [graphMode, setGraphMode] = useState<'semantic' | 'evidence'>('semantic');
  const [layoutMode, setLayoutMode] = useState<string>('cose');
  const [semanticDensity, setSemanticDensity] = useState<'overview' | 'exploration' | 'inspection'>('exploration');
  const [isCinematicPlaying, setIsCinematicPlaying] = useState(false);
  const [cinematicIndex, setCinematicIndex] = useState(0);

  // Build Cytoscape elements strictly scoped to this document
  const elements = useMemo(() => {
    if (graphMode === 'semantic') {
      const nodes: cytoscape.ElementDefinition[] = entities.map((e) => ({
        data: {
          id: e.id,
          label: e.canonical_name,
          entity_type: e.type,
          entity_data: e,
        },
      }));

      const entityIdSet = new Set(entities.map((e) => e.id));
      const edges: cytoscape.ElementDefinition[] = claims
        .filter((c) => entityIdSet.has(c.subject_id) && entityIdSet.has(c.object_id))
        .map((c) => ({
          data: {
            id: c.id,
            source: c.subject_id,
            target: c.object_id,
            label: c.predicate,
            polarity: c.polarity,
            confidence: c.confidence,
            is_contradiction: Boolean(c.contradiction_ids && c.contradiction_ids.length > 0),
            claim_data: c,
          },
        }));

      return [...nodes, ...edges];
    }

    // Reified Evidence Graph: Entity -> Claim -> Evidence -> Document
    const rawNodes: cytoscape.ElementDefinition[] = [];
    const rawEdges: cytoscape.ElementDefinition[] = [];

    rawNodes.push({
      data: {
        id: `doc_${document.id}`,
        label: document.title.length > 26 ? `${document.title.slice(0, 26)}...` : document.title,
        node_class: 'Document',
      },
    });

    entities.forEach((e) => {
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

    const entityIdSet = new Set(entities.map((e) => e.id));
    claims.forEach((c) => {
      if (!entityIdSet.has(c.subject_id) || !entityIdSet.has(c.object_id)) return;
      const claimNodeId = `claim_${c.id}`;
      rawNodes.push({
        data: {
          id: claimNodeId,
          label: c.predicate,
          node_class: 'Claim',
          claim_data: c,
        },
      });
      rawEdges.push({
        data: {
          id: `edge_s_${c.id}`,
          source: c.subject_id,
          target: claimNodeId,
          label: 'subject',
        },
      });
      rawEdges.push({
        data: {
          id: `edge_o_${c.id}`,
          source: claimNodeId,
          target: c.object_id,
          label: 'object',
        },
      });
    });

    const claimIdSet = new Set(claims.map((c) => c.id));
    evidence.forEach((ev, idx) => {
      if (!claimIdSet.has(ev.claim_id)) return;
      const evNodeId = `ev_${ev.id}`;
      rawNodes.push({
        data: {
          id: evNodeId,
          label: `Span #${idx + 1}`,
          node_class: 'Evidence',
          claim_id: ev.claim_id,
        },
      });
      rawEdges.push({
        data: {
          id: `edge_ev_clm_${ev.id}`,
          source: evNodeId,
          target: `claim_${ev.claim_id}`,
          label: 'supports',
        },
      });
      rawEdges.push({
        data: {
          id: `edge_ev_doc_${ev.id}`,
          source: `doc_${document.id}`,
          target: evNodeId,
          label: 'contains',
        },
      });
    });

    return [...rawNodes, ...rawEdges];
  }, [graphMode, document.id, document.title, entities, claims, evidence]);

  // Mount & configure Cytoscape
  useEffect(() => {
    if (!containerRef.current || entities.length === 0) return;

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
      minZoom: 0.25,
      maxZoom: 3.5,
      boxSelectionEnabled: false,
    });

    cameraRef.current.attach(cy);
    cyRef.current = cy;

    cy.on('zoom', () => {
      const z = cy.zoom();
      setSemanticDensity((prev) => {
        if (prev === 'overview') return z > 0.75 ? 'exploration' : 'overview';
        if (prev === 'exploration') {
          if (z < 0.65) return 'overview';
          if (z > 1.35) return 'inspection';
          return 'exploration';
        }
        return z < 1.25 ? 'exploration' : 'inspection';
      });
    });

    cy.on('userpan userzoom', () => {
      cameraRef.current.stopAnimation();
      setIsCinematicPlaying(false);
    });

    cy.on('tap', 'node', (evt) => {
      const node = evt.target;
      const entData = node.data('entity_data') as Entity | undefined;
      const clmData = node.data('claim_data') as Claim | undefined;

      cy.elements().removeClass('selected subdued highlighted');
      node.addClass('selected');
      const neighborhood = node.closedNeighborhood();
      cy.elements().difference(neighborhood).addClass('subdued');

      if (entData) {
        onSelectEntity(entData);
      } else if (clmData) {
        onSelectClaim(clmData);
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
        onSelectClaim(clmData);
      }
    });

    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        cy.elements().removeClass('selected subdued highlighted path-highlight');
      }
    });

    const fitTimer = window.setTimeout(() => {
      cameraRef.current.fitGraph(52);
    }, 80);

    return () => {
      window.clearTimeout(fitTimer);
      cameraRef.current.detach();
      cy.destroy();
      cyRef.current = null;
    };
  }, [elements, layoutMode, entities.length]);

  useEffect(() => {
    if (cyRef.current) {
      cyRef.current.style(getAtlasCytoscapeStyles(semanticDensity) as any);
    }
  }, [semanticDensity]);

  // Synchronize external claim or entity selection into graph focus
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    cy.elements().removeClass('selected subdued highlighted');
    if (selectedClaimId) {
      const target =
        graphMode === 'semantic'
          ? cy.getElementById(selectedClaimId)
          : cy.getElementById(`claim_${selectedClaimId}`);
      if (target.length > 0) {
        const group = target.connectedNodes().add(target);
        target.addClass('highlighted');
        target.connectedNodes().addClass('highlighted');
        cy.elements().difference(group).addClass('subdued');
        cy.animate({ fit: { eles: group, padding: 80 }, duration: 360 });
      }
    } else if (selectedEntityId) {
      const node = cy.getElementById(selectedEntityId);
      if (node.length > 0) {
        node.addClass('selected');
        const nh = node.closedNeighborhood();
        cy.elements().difference(nh).addClass('subdued');
        cameraRef.current.focusNeighbourhood(selectedEntityId, 360);
      }
    }
  }, [selectedClaimId, selectedEntityId, graphMode]);

  // Cinematic claim-by-claim exploration
  useEffect(() => {
    if (!isCinematicPlaying || claims.length === 0) return;
    const clm = claims[cinematicIndex % claims.length];
    if (clm) {
      onSelectClaim(clm);
    }
    const timer = window.setTimeout(() => {
      if (cinematicIndex + 1 >= claims.length) {
        setIsCinematicPlaying(false);
        setCinematicIndex(0);
      } else {
        setCinematicIndex((i) => i + 1);
      }
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [isCinematicPlaying, cinematicIndex, claims]);

  if (entities.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-10 text-center text-[#A6A59F]">
        <Network className="w-8 h-8 text-[#787771] mb-3" />
        <p className="text-[13.5px] font-medium text-[#F0EEE6]">
          No graph entities extracted from this source yet
        </p>
        <p className="mt-1 text-[12px] max-w-sm">
          Run claim extraction to build this document&apos;s semantic and provenance network.
        </p>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full flex flex-col bg-[#141413]">
      {/* Graph Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#343430] bg-[#1B1B19]">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-[#343430] bg-[#141413] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setGraphMode('semantic')}
              className={`px-2.5 py-1 rounded transition-colors ${
                graphMode === 'semantic'
                  ? 'bg-[#242422] text-[#F0EEE6] font-medium'
                  : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              Semantic
            </button>
            <button
              type="button"
              onClick={() => setGraphMode('evidence')}
              className={`px-2.5 py-1 rounded transition-colors ${
                graphMode === 'evidence'
                  ? 'bg-[#242422] text-[#F0EEE6] font-medium'
                  : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              Evidence
            </button>
          </div>

          <select
            aria-label="Graph layout"
            value={layoutMode}
            onChange={(e) => setLayoutMode(e.target.value)}
            className="h-7 rounded border border-[#343430] bg-[#141413] px-2 text-[11px] text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
          >
            <option value="cose">Force-Directed</option>
            <option value="radial">Radial</option>
            <option value="hierarchical">Hierarchical</option>
            <option value="circle">Circular</option>
          </select>

          <span className="hidden sm:inline text-[11px] text-[#A6A59F]">
            {entities.length} entities · {claims.length} claims
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {claims.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (isCinematicPlaying) {
                  setIsCinematicPlaying(false);
                } else {
                  setCinematicIndex(0);
                  setIsCinematicPlaying(true);
                }
              }}
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded border text-[11px] font-medium transition-colors ${
                isCinematicPlaying
                  ? 'border-[#D97757] bg-[#D97757]/15 text-[#F0EEE6]'
                  : 'border-[#343430] bg-[#242422] text-[#F0EEE6] hover:border-[#D97757]'
              }`}
            >
              {isCinematicPlaying ? (
                <>
                  <Square className="w-3 h-3 fill-current text-[#D97757]" />
                  <span>Stop tour</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current text-[#D97757]" />
                  <span>Walk claims</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => cyRef.current && cyRef.current.zoom(cyRef.current.zoom() * 1.25)}
            title="Zoom in"
            aria-label="Zoom in"
            className="p-1.5 rounded border border-[#343430] bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6]"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => cyRef.current && cyRef.current.zoom(cyRef.current.zoom() * 0.8)}
            title="Zoom out"
            aria-label="Zoom out"
            className="p-1.5 rounded border border-[#343430] bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6]"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => cameraRef.current.fitGraph(52)}
            title="Fit to view"
            aria-label="Fit to view"
            className="p-1.5 rounded border border-[#343430] bg-[#242422] text-[#A6A59F] hover:text-[#F0EEE6]"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Cytoscape Canvas */}
      <div className="relative flex-1 min-h-[360px]">
        <div ref={containerRef} className="cytoscape-canvas absolute inset-0" />
      </div>
    </div>
  );
};
