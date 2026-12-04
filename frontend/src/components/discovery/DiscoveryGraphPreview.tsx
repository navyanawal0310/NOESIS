import React, { useMemo, useState } from 'react';
import { ExternalLink, Network } from 'lucide-react';
import { DiscoveryPreviewGraph } from '../../types';

interface DiscoveryGraphPreviewProps {
  graph: DiscoveryPreviewGraph;
  height?: number;
  selectedNodeId?: string | null;
  selectedClaimId?: string | null;
  onSelectEntity?: (entityId: string) => void;
  onSelectClaim?: (claimId: string) => void;
  onOpenInAtlas?: (entityId?: string) => void;
}

const NODE_COLORS: Record<string, { fill: string; stroke: string }> = {
  PERSON: { fill: '#6B8AFD', stroke: '#8FA4E8' },
  ORGANIZATION: { fill: '#D99B43', stroke: '#E3B065' },
  PROJECT: { fill: '#D97757', stroke: '#E08A6C' },
  TECHNOLOGY: { fill: '#5E9E7C', stroke: '#74B091' },
  LOCATION: { fill: '#4B93A6', stroke: '#62A4B5' },
  PUBLICATION: { fill: '#A35D6A', stroke: '#B87481' },
  CONCEPT: { fill: '#8C8B82', stroke: '#A6A59F' },
  DEFAULT: { fill: '#D97757', stroke: '#E08A6C' },
};

export const DiscoveryGraphPreview: React.FC<DiscoveryGraphPreviewProps> = ({
  graph,
  height = 220,
  selectedNodeId,
  selectedClaimId,
  onSelectEntity,
  onSelectClaim,
  onOpenInAtlas,
}) => {
  const [hoveredInfo, setHoveredInfo] = useState<string | null>(null);
  const width = 520;

  const layout = useMemo(() => {
    const nodes = graph.nodes || [];
    const n = nodes.length;
    if (n === 0) return { positions: new Map<string, { x: number; y: number }>() };

    const positions = new Map<string, { x: number; y: number }>();
    const padX = 68;
    const usableW = width - padX * 2;
    const midY = height / 2;

    if (n === 1) {
      positions.set(nodes[0].id, { x: width / 2, y: midY });
    } else if (n <= 4 && graph.edges.length <= 4) {
      // Crisp horizontal / zigzag storyline for 2-4 hop reasoning chains
      nodes.forEach((node, idx) => {
        const x = padX + (usableW * idx) / (n - 1);
        const yOffset = n >= 3 ? (idx % 2 === 0 ? -18 : 22) : 0;
        positions.set(node.id, { x, y: midY + yOffset });
      });
    } else {
      // Bridge/center-aware radial or elliptic arrangement
      const bridgeNode = nodes.find((nd) => nd.role === 'bridge' || nd.role === 'source');
      const others = bridgeNode ? nodes.filter((nd) => nd.id !== bridgeNode.id) : nodes;
      if (bridgeNode) {
        positions.set(bridgeNode.id, { x: width / 2, y: midY });
      }
      const rx = Math.min(185, width / 2 - 64);
      const ry = Math.min(72, height / 2 - 36);
      others.forEach((node, idx) => {
        const angle = (2 * Math.PI * idx) / Math.max(1, others.length) - Math.PI / 2;
        positions.set(node.id, {
          x: width / 2 + rx * Math.cos(angle),
          y: midY + ry * Math.sin(angle),
        });
      });
    }

    return { positions };
  }, [graph.nodes, graph.edges.length, height]);

  // Compute pair multiplicity so parallel/opposing edges curve cleanly instead of overlapping
  const edgeGeometry = useMemo(() => {
    const pairCounts = new Map<string, number>();
    const pairSeen = new Map<string, number>();
    graph.edges.forEach((e) => {
      const k = [e.source, e.target].sort().join('::');
      pairCounts.set(k, (pairCounts.get(k) || 0) + 1);
    });

    return graph.edges.map((e) => {
      const k = [e.source, e.target].sort().join('::');
      const total = pairCounts.get(k) || 1;
      const idx = pairSeen.get(k) || 0;
      pairSeen.set(k, idx + 1);
      const p1 = layout.positions.get(e.source);
      const p2 = layout.positions.get(e.target);
      if (!p1 || !p2) return null;

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      // Trim endpoints to stop cleanly at node circle boundary (r=16)
      const rStart = 18;
      const rEnd = 20;
      const sx = p1.x + ux * rStart;
      const sy = p1.y + uy * rStart;
      const ex = p2.x - ux * rEnd;
      const ey = p2.y - uy * rEnd;

      const nx = -uy;
      const ny = ux;
      const offset = total > 1 ? (idx - (total - 1) / 2) * 34 : 0;
      const cx = (sx + ex) / 2 + nx * offset;
      const cy = (sy + ey) / 2 + ny * offset;

      const d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
      const labelX = 0.25 * sx + 0.5 * cx + 0.25 * ex;
      const labelY = 0.25 * sy + 0.5 * cy + 0.25 * ey;

      return { edge: e, d, labelX, labelY };
    });
  }, [graph.edges, layout.positions]);

  if (!graph.nodes || graph.nodes.length === 0) {
    return (
      <div
        style={{ height }}
        className="rounded-lg bg-[#141413] border border-[#343430] flex items-center justify-center text-[11.5px] text-[#7E7C75] font-mono"
      >
        No graph edges available for preview
      </div>
    );
  }

  return (
    <div
      className="relative rounded-lg bg-[#141413] border border-[#343430] overflow-hidden select-none"
      data-testid="discovery-graph-preview"
    >
      {/* Subtle Top Overlay */}
      <div className="absolute top-2 left-2.5 right-2.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#1B1B19]/90 border border-[#343430] text-[10px] font-mono text-[#A6A59F] pointer-events-auto">
          <Network className="w-3 h-3 text-[#D97757]" />
          <span>{graph.nodes.length} nodes · {graph.edges.length} edges</span>
        </div>

        {onOpenInAtlas && (
          <button
            type="button"
            onClick={() => onOpenInAtlas(selectedNodeId || graph.nodes[0]?.id)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1B1B19]/90 hover:bg-[#242422] border border-[#343430] hover:border-[#D97757]/50 text-[10.5px] font-mono text-[#D97757] pointer-events-auto transition-colors"
          >
            <span>Open in Atlas</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </button>
        )}
      </div>

      {/* Hover Tooltip Bar */}
      {hoveredInfo && (
        <div className="absolute bottom-2 left-2.5 z-10 px-2 py-0.5 rounded bg-[#1B1B19]/95 border border-[#343430] text-[10.5px] text-[#F0EEE6] font-mono pointer-events-none max-w-[90%] truncate">
          {hoveredInfo}
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full block"
        style={{ height }}
        role="img"
        aria-label="Interactive subgraph preview of discovery relationships"
      >
        <defs>
          <marker
            id="disc-arrow-normal"
            markerWidth="8"
            markerHeight="8"
            refX="6"
            refY="3"
            orient="auto"
          >
            <path d="M0,0 L0,6 L6,3 z" fill="#7E7C75" />
          </marker>
          <marker
            id="disc-arrow-disputed"
            markerWidth="8"
            markerHeight="8"
            refX="6"
            refY="3"
            orient="auto"
          >
            <path d="M0,0 L0,6 L6,3 z" fill="#D96B57" />
          </marker>
          <marker
            id="disc-arrow-selected"
            markerWidth="8"
            markerHeight="8"
            refX="6"
            refY="3"
            orient="auto"
          >
            <path d="M0,0 L0,6 L6,3 z" fill="#D97757" />
          </marker>
        </defs>

        {/* Directed Edges */}
        {edgeGeometry.map((item) => {
          if (!item) return null;
          const { edge, d, labelX, labelY } = item;
          const isSel = selectedClaimId === edge.claim_id;
          const stroke = edge.is_disputed ? '#D96B57' : isSel ? '#D97757' : '#52514A';
          const markerId = edge.is_disputed
            ? 'url(#disc-arrow-disputed)'
            : isSel
            ? 'url(#disc-arrow-selected)'
            : 'url(#disc-arrow-normal)';

          return (
            <g
              key={edge.id}
              className="cursor-pointer"
              onClick={() => onSelectClaim?.(edge.claim_id)}
              onMouseEnter={() =>
                setHoveredInfo(
                  `Claim ${edge.label}${edge.temporal_scope ? ` (${edge.temporal_scope})` : ''} — click to inspect evidence`
                )
              }
              onMouseLeave={() => setHoveredInfo(null)}
            >
              <path
                d={d}
                fill="none"
                stroke="transparent"
                strokeWidth={14}
              />
              <path
                d={d}
                fill="none"
                stroke={stroke}
                strokeWidth={isSel ? 2.6 : 1.7}
                strokeDasharray={edge.is_disputed ? '4,3' : undefined}
                markerEnd={markerId}
              />
              <rect
                x={labelX - Math.min(54, edge.label.length * 3.1 + 6)}
                y={labelY - 8}
                width={Math.min(108, edge.label.length * 6.2 + 12)}
                height={16}
                rx={3}
                fill="#141413"
                fillOpacity={0.92}
                stroke={edge.is_disputed ? '#D96B57' : '#343430'}
                strokeWidth={0.8}
              />
              <text
                x={labelX}
                y={labelY + 3}
                textAnchor="middle"
                fill={edge.is_disputed ? '#E58A78' : isSel ? '#D97757' : '#A6A59F'}
                fontSize={8.5}
                fontFamily="JetBrains Mono, monospace"
              >
                {edge.label.length > 15 ? `${edge.label.slice(0, 14)}…` : edge.label}
              </text>
            </g>
          );
        })}

        {/* Entity Nodes */}
        {graph.nodes.map((node) => {
          const pos = layout.positions.get(node.id);
          if (!pos) return null;
          const col = NODE_COLORS[node.type] || NODE_COLORS.DEFAULT;
          const isSel = selectedNodeId === node.id;
          const isBridge = node.role === 'bridge';

          return (
            <g
              key={node.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              className="cursor-pointer"
              onClick={() => onSelectEntity?.(node.id)}
              onMouseEnter={() =>
                setHoveredInfo(`${node.label} (${node.type}) — click to inspect or focus`)
              }
              onMouseLeave={() => setHoveredInfo(null)}
            >
              {(isSel || isBridge) && (
                <circle
                  r={19}
                  fill="none"
                  stroke="#D97757"
                  strokeWidth={isSel ? 2 : 1.3}
                  strokeDasharray={isBridge && !isSel ? '3,2' : undefined}
                />
              )}
              <circle
                r={14}
                fill={col.fill}
                stroke={isSel ? '#F0EEE6' : col.stroke}
                strokeWidth={isSel ? 2 : 1.4}
              />
              <text
                y={26}
                textAnchor="middle"
                fill="#F0EEE6"
                fontSize={10.5}
                fontWeight={500}
                fontFamily="Inter, sans-serif"
              >
                {node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
