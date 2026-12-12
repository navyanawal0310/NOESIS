import React, { useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';
import {
  StressExperimentResponse,
  StressGraphEdge,
  StressGraphNode,
  StressLayoutMode,
} from '../../types';
import { TYPE_COLORS } from '../graph/graphCommon';

interface StressReasoningGraphsProps {
  experiment: StressExperimentResponse;
  layoutMode: StressLayoutMode;
  reducedMotion: boolean;
  highlightedClaimIds?: string[];
  onSelectNodeId?: (entityId: string) => void;
  onSelectEdge?: (edge: StressGraphEdge) => void;
  onReadyExportPng?: (exportFn: () => void) => void;
}

function buildCytoscapeStyle(reducedMotion: boolean): any[] {
  return [
    {
      selector: 'node',
      style: {
        label: 'data(label)',
        color: '#F0EEE6',
        'font-family': 'Geist Sans, Inter, sans-serif',
        'font-size': '10.5px',
        'font-weight': 500,
        'text-valign': 'bottom',
        'text-margin-y': 5,
        'text-background-color': '#141413',
        'text-background-opacity': 0.85,
        'text-background-padding': '3px',
        'text-background-shape': 'roundrectangle',
        'background-color': 'data(bgColor)',
        'border-color': 'data(borderColor)',
        'border-width': 2.5,
        width: 34,
        height: 34,
        'transition-property': reducedMotion ? 'none' : 'opacity, border-color, border-width',
        'transition-duration': reducedMotion ? 0 : 280,
      },
    },
    {
      selector: 'node[role = "start"]',
      style: {
        'border-color': '#F0EEE6',
        'border-width': 3.5,
        width: 38,
        height: 38,
      },
    },
    {
      selector: 'node[role = "target"]',
      style: {
        'border-color': '#34D399',
        'border-width': 4,
        width: 40,
        height: 40,
      },
    },
    {
      selector: 'node[?ghost]',
      style: {
        opacity: 0.35,
        'border-style': 'dashed',
      },
    },
    {
      selector: 'edge',
      style: {
        width: 2.2,
        'line-color': '#52524E',
        'target-arrow-color': '#7E7C75',
        'target-arrow-shape': 'triangle',
        'curve-style': 'bezier',
        'control-point-step-size': 28,
        label: 'data(label)',
        'font-size': '9px',
        'font-family': 'Geist Mono, monospace',
        color: '#D6D4CC',
        'text-rotation': 'autorotate',
        'text-background-color': '#181816',
        'text-background-opacity': 0.9,
        'text-background-padding': '2.5px',
        'text-background-shape': 'roundrectangle',
        'transition-property': reducedMotion ? 'none' : 'opacity, line-color, width',
        'transition-duration': reducedMotion ? 0 : 300,
      },
    },
    {
      selector: 'edge[diff_status = "unchanged"]',
      style: {
        'line-color': '#34D399',
        'target-arrow-color': '#34D399',
        width: 2.6,
        opacity: 0.95,
      },
    },
    {
      selector: 'edge[diff_status = "reduced_evidence"]',
      style: {
        'line-color': '#F59E0B',
        'target-arrow-color': '#F59E0B',
        'line-style': 'dashed',
        'line-dash-pattern': [8, 4],
        width: 2.4,
      },
    },
    {
      selector: 'edge[diff_status = "removed"]',
      style: {
        'line-color': '#F43F5E',
        'target-arrow-color': '#F43F5E',
        'line-style': 'dotted',
        'line-dash-pattern': [4, 4],
        width: 2.0,
        opacity: 0.45,
        color: '#FDA4AF',
      },
    },
    {
      selector: 'edge[diff_status = "alternative_revealed"]',
      style: {
        'line-color': '#06B6D4',
        'target-arrow-color': '#06B6D4',
        width: 3.0,
      },
    },
    {
      selector: 'edge[diff_status = "conflicting"], edge[?is_disputed]',
      style: {
        'line-color': '#D97757',
        'target-arrow-color': '#D97757',
        'line-style': 'dashed',
        'line-dash-pattern': [6, 3],
        width: 2.5,
      },
    },
    {
      selector: 'edge.doc-focus',
      style: {
        'line-color': '#F0EEE6',
        'target-arrow-color': '#F0EEE6',
        width: 4.0,
        opacity: 1,
        'z-index': 100,
      },
    },
  ];
}

function toCyElements(
  nodes: StressGraphNode[],
  edges: StressGraphEdge[],
  positions?: Record<string, { x: number; y: number }>
): cytoscape.ElementDefinition[] {
  const cyNodes: cytoscape.ElementDefinition[] = nodes.map((n) => {
    const palette = TYPE_COLORS[n.entity_type] || TYPE_COLORS.CONCEPT;
    return {
      data: {
        id: n.id,
        label: n.label,
        entity_type: n.entity_type,
        role: n.role,
        ghost: Boolean(n.ghost),
        bgColor: palette.bg,
        borderColor: palette.border,
      },
      ...(positions && positions[n.id] ? { position: positions[n.id] } : {}),
    };
  });

  const cyEdges: cytoscape.ElementDefinition[] = edges.map((e) => ({
    data: {
      id: e.id,
      source: e.source,
      target: e.target,
      label:
        e.diff_status === 'removed'
          ? `${e.predicate} (severed)`
          : e.diff_status === 'reduced_evidence'
          ? `${e.predicate} (${e.evidence_count} quotes)`
          : e.predicate,
      diff_status: e.diff_status,
      is_disputed: e.is_disputed,
      ghost: Boolean(e.ghost),
      edge_payload: e,
    },
  }));

  return [...cyNodes, ...cyEdges];
}

export const StressReasoningGraphs: React.FC<StressReasoningGraphsProps> = ({
  experiment,
  layoutMode,
  reducedMotion,
  highlightedClaimIds = [],
  onSelectNodeId,
  onSelectEdge,
  onReadyExportPng,
}) => {
  const origContainerRef = useRef<HTMLDivElement>(null);
  const modContainerRef = useRef<HTMLDivElement>(null);
  const origCyRef = useRef<cytoscape.Core | null>(null);
  const modCyRef = useRef<cytoscape.Core | null>(null);
  const positionsCacheRef = useRef<Record<string, { x: number; y: number }>>({});

  useEffect(() => {
    if (layoutMode === 'compact') return;

    // 1. Mount / update Original (or Overlay single canvas)
    if (origContainerRef.current && (layoutMode === 'side_by_side' || layoutMode === 'overlay')) {
      if (origCyRef.current) origCyRef.current.destroy();

      const graphPayload =
        layoutMode === 'overlay' ? experiment.modified_graph : experiment.original_graph;

      // For overlay mode combine any original nodes not in modified graph with fixed coordinates
      const cy = cytoscape({
        container: origContainerRef.current,
        elements: toCyElements(graphPayload.nodes, graphPayload.edges, positionsCacheRef.current),
        style: buildCytoscapeStyle(reducedMotion),
        layout: {
          name: Object.keys(positionsCacheRef.current).length > 0 ? 'preset' : 'breadthfirst',
          directed: true,
          padding: 48,
          spacingFactor: 1.45,
          animate: false,
        } as any,
        wheelSensitivity: 0.25,
        minZoom: 0.3,
        maxZoom: 2.5,
      });

      // Persist deterministic node positions by entity ID for stable Modified graph comparison
      const nextPositions: Record<string, { x: number; y: number }> = { ...positionsCacheRef.current };
      cy.nodes().forEach((n) => {
        nextPositions[n.id()] = { ...n.position() };
      });
      positionsCacheRef.current = nextPositions;

      cy.on('tap', 'node', (evt) => {
        onSelectNodeId?.(evt.target.id());
      });
      cy.on('tap', 'edge', (evt) => {
        const payload = evt.target.data('edge_payload') as StressGraphEdge | undefined;
        if (payload) onSelectEdge?.(payload);
      });

      cy.fit(undefined, 40);
      origCyRef.current = cy;
    }

    // 2. Mount / update Modified graph using consistent preset coordinates
    if (modContainerRef.current && (layoutMode === 'side_by_side' || layoutMode === 'modified_focus')) {
      if (modCyRef.current) modCyRef.current.destroy();

      const hasCached = Object.keys(positionsCacheRef.current).length > 0;
      const cyMod = cytoscape({
        container: modContainerRef.current,
        elements: toCyElements(
          experiment.modified_graph.nodes,
          experiment.modified_graph.edges,
          hasCached ? positionsCacheRef.current : undefined
        ),
        style: buildCytoscapeStyle(reducedMotion),
        layout: (hasCached
          ? { name: 'preset', fit: true, padding: 48 }
          : { name: 'breadthfirst', directed: true, padding: 48, spacingFactor: 1.45, animate: false }) as any,
        wheelSensitivity: 0.25,
        minZoom: 0.3,
        maxZoom: 2.5,
      });

      cyMod.on('tap', 'node', (evt) => {
        onSelectNodeId?.(evt.target.id());
      });
      cyMod.on('tap', 'edge', (evt) => {
        const payload = evt.target.data('edge_payload') as StressGraphEdge | undefined;
        if (payload) onSelectEdge?.(payload);
      });

      cyMod.fit(undefined, 40);
      modCyRef.current = cyMod;
    }

    if (onReadyExportPng) {
      onReadyExportPng(() => {
        const targetCy = modCyRef.current || origCyRef.current;
        if (!targetCy) return;
        const dataUrl = targetCy.png({ bg: '#141413', full: true, scale: 2 });
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `noesis-stress-graph-${Date.now()}.png`;
        link.click();
      });
    }

    return () => {
      origCyRef.current?.destroy();
      origCyRef.current = null;
      modCyRef.current?.destroy();
      modCyRef.current = null;
    };
  }, [experiment, layoutMode, reducedMotion]);

  // Highlight claim edges belonging to a hovered/selected source document
  useEffect(() => {
    const highlightSet = new Set(highlightedClaimIds);
    [origCyRef.current, modCyRef.current].forEach((cy) => {
      if (!cy) return;
      cy.edges().removeClass('doc-focus');
      if (highlightSet.size > 0) {
        cy.edges()
          .filter((e) => highlightSet.has(e.id()))
          .addClass('doc-focus');
      }
    });
  }, [highlightedClaimIds]);

  if (layoutMode === 'compact') {
    const paths = experiment.modified_result.paths || [];
    const origPaths = experiment.original_result.paths || [];
    return (
      <div className="p-5 space-y-3 bg-[#141413]">
        <div className="text-[12.5px] text-[#B0AEA6]">
          Path Comparison: <strong className="text-[#F0EEE6]">{paths.length}</strong> surviving of{' '}
          <strong className="text-[#F0EEE6]">{origPaths.length}</strong> baseline path(s).
        </div>
        {origPaths.map((path, idx) => {
          const claimIds = path.segments.map((s) => s.claim.id);
          const survives = paths.some(
            (mp) => mp.segments.map((s) => s.claim.id).join('|') === claimIds.join('|')
          );
          return (
            <div
              key={idx}
              className={`p-3.5 rounded-xl border space-y-2 transition-colors ${
                survives
                  ? 'border-[#34D399]/35 bg-[#1B1B19]'
                  : 'border-[#F43F5E]/35 bg-[#F43F5E]/5 opacity-80'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <span className={`font-medium ${survives ? 'text-[#7BC29A]' : 'text-[#E58A78]'}`}>
                  Path {idx + 1} — {survives ? 'Survives under tested sources' : 'Broken by exclusion'}
                </span>
                <span className="text-[11px] text-[#7E7C75]">
                  Supported by {path.supporting_document_ids.length} source(s)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                {path.segments.map((seg, sIdx) => (
                  <React.Fragment key={seg.claim.id + sIdx}>
                    <button
                      type="button"
                      onClick={() => onSelectNodeId?.(seg.from_entity.id)}
                      className="px-2.5 py-1 rounded-md bg-[#242422] border border-[#343430] text-[#F0EEE6] hover:border-[#D97757]"
                    >
                      {seg.from_entity.canonical_name}
                    </button>
                    <span className="font-mono text-[10.5px] text-[#D97757]">
                      —{seg.claim.predicate}→
                    </span>
                    {sIdx === path.segments.length - 1 && (
                      <button
                        type="button"
                        onClick={() => onSelectNodeId?.(seg.to_entity.id)}
                        className="px-2.5 py-1 rounded-md bg-[#242422] border border-[#34D399]/40 text-[#F0EEE6] font-semibold"
                      >
                        {seg.to_entity.canonical_name}
                      </button>
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-[420px] bg-[#141413]">
      {/* Accessible Legend Bar */}
      <div className="px-4 py-2 border-b border-[#2C2C28] bg-[#161614] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#A6A59F] shrink-0">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-[#34D399] inline-block" />
            <span>Unchanged</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dotted border-[#F43F5E] inline-block" />
            <span>Removed / Severed</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-[#F59E0B] inline-block" />
            <span>Reduced Evidence</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-[#06B6D4] inline-block" />
            <span>Surviving Alternative</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-[#D97757] inline-block" />
            <span>Disputed Claim</span>
          </span>
        </div>
        <span className="text-[11px] text-[#7E7C75]">Click any node or relationship line to inspect supporting quotes</span>
      </div>

      {/* Dual or Single Canvas */}
      <div
        className={`flex-1 min-h-[360px] grid ${
          layoutMode === 'side_by_side' ? 'grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-[#343430]' : 'grid-cols-1'
        }`}
      >
        {(layoutMode === 'side_by_side' || layoutMode === 'overlay') && (
          <div className="relative min-h-[360px] h-full bg-[#141413]">
            <div className="absolute top-3 left-3 z-10 px-2.5 py-1 rounded-md bg-[#1B1B19]/92 border border-[#343430] text-[11.5px] font-medium text-[#F0EEE6]">
              {layoutMode === 'overlay'
                ? 'Overlay Diff Graph (Before vs After)'
                : `Original Reasoning Graph (${experiment.conclusion_comparison.original_paths_count} path${
                    experiment.conclusion_comparison.original_paths_count === 1 ? '' : 's'
                  })`}
            </div>
            <div ref={origContainerRef} className="w-full h-full min-h-[360px]" />
          </div>
        )}

        {(layoutMode === 'side_by_side' || layoutMode === 'modified_focus') && (
          <div className="relative min-h-[360px] h-full bg-[#141413]">
            <div className="absolute top-3 left-3 z-10 px-2.5 py-1 rounded-md bg-[#1B1B19]/92 border border-[#343430] text-[11.5px] font-medium text-[#F0EEE6]">
              Modified Reasoning Graph ({experiment.conclusion_comparison.remaining_paths_count} surviving path
              {experiment.conclusion_comparison.remaining_paths_count === 1 ? '' : 's'})
            </div>
            <div ref={modContainerRef} className="w-full h-full min-h-[360px]" />
          </div>
        )}
      </div>
    </div>
  );
};
