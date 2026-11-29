import React, { useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';

interface GraphMinimapProps {
  cy: cytoscape.Core | null;
}

const TYPE_COLORS: Record<string, string> = {
  PERSON: '#6B8AFD', // slate blue
  ORGANIZATION: '#D99B43', // muted ochre
  PROJECT: '#D97757', // terracotta
  TECHNOLOGY: '#5E9E7C', // muted sage
  LOCATION: '#4B93A6', // mineral slate
  PUBLICATION: '#A35D6A', // dusty burgundy
  CONCEPT: '#8C8B82', // stone
  DEFAULT: '#D97757',
};

export const GraphMinimap: React.FC<GraphMinimapProps> = ({ cy }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!cy || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderMinimap = () => {
      if (!cy || cy.destroyed()) return;

      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const nodes = cy.nodes(':visible');
      if (nodes.length === 0) return;

      const bb = cy.elements().boundingBox();
      const padding = 20;
      const graphW = Math.max(bb.w + padding * 2, 200);
      const graphH = Math.max(bb.h + padding * 2, 140);

      const scaleX = width / graphW;
      const scaleY = height / graphH;
      const scale = Math.min(scaleX, scaleY);

      const offsetX = (width - graphW * scale) / 2 - (bb.x1 - padding) * scale;
      const offsetY = (height - graphH * scale) / 2 - (bb.y1 - padding) * scale;

      // Draw faint connections
      ctx.strokeStyle = 'rgba(52, 52, 48, 0.6)';
      ctx.lineWidth = 0.5;
      cy.edges(':visible').forEach((edge) => {
        const srcPos = edge.source().position();
        const tgtPos = edge.target().position();
        if (srcPos && tgtPos) {
          ctx.beginPath();
          ctx.moveTo(srcPos.x * scale + offsetX, srcPos.y * scale + offsetY);
          ctx.lineTo(tgtPos.x * scale + offsetX, tgtPos.y * scale + offsetY);
          ctx.stroke();
        }
      });

      // Draw node dots
      nodes.forEach((node) => {
        const pos = node.position();
        const entType = (node.data('entity_type') || 'DEFAULT') as string;
        const color = TYPE_COLORS[entType] || TYPE_COLORS.DEFAULT;

        const mx = pos.x * scale + offsetX;
        const my = pos.y * scale + offsetY;

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(mx, my, 2.2, 0, Math.PI * 2);
        ctx.fill();
      });

      // Compute and draw viewport rectangle
      const pan = cy.pan();
      const zoom = cy.zoom();
      const vpLeft = -pan.x / zoom;
      const vpTop = -pan.y / zoom;
      const vpW = cy.width() / zoom;
      const vpH = cy.height() / zoom;

      const rx = vpLeft * scale + offsetX;
      const ry = vpTop * scale + offsetY;
      const rw = vpW * scale;
      const rh = vpH * scale;

      // Fill viewport area
      ctx.fillStyle = 'rgba(217, 119, 87, 0.12)';
      ctx.fillRect(rx, ry, rw, rh);

      // Stroke viewport border
      ctx.strokeStyle = '#D97757';
      ctx.lineWidth = 1;
      ctx.strokeRect(rx, ry, rw, rh);
    };

    const scheduleRender = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(renderMinimap);
    };

    cy.on('render pan zoom add remove position', scheduleRender);
    scheduleRender();

    const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!cy || cy.destroyed()) return;
      const rect = canvas.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;

      const bb = cy.elements().boundingBox();
      const padding = 20;
      const graphW = Math.max(bb.w + padding * 2, 200);
      const graphH = Math.max(bb.h + padding * 2, 140);
      const scale = Math.min(canvas.width / graphW, canvas.height / graphH);
      const offsetX = (canvas.width - graphW * scale) / 2 - (bb.x1 - padding) * scale;
      const offsetY = (canvas.height - graphH * scale) / 2 - (bb.y1 - padding) * scale;

      const targetGraphX = (clickX - offsetX) / scale;
      const targetGraphY = (clickY - offsetY) / scale;

      const currentZoom = cy.zoom();
      const panX = cy.width() / 2 - targetGraphX * currentZoom;
      const panY = cy.height() / 2 - targetGraphY * currentZoom;

      cy.animate({
        pan: { x: panX, y: panY },
        duration: 300,
        easing: 'ease-in-out-cubic',
      });
    };

    canvas.addEventListener('click', handleCanvasClick as any);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      cy.off('render pan zoom add remove position', scheduleRender);
      canvas.removeEventListener('click', handleCanvasClick as any);
    };
  }, [cy]);

  return (
    <div
      className="absolute bottom-4 right-4 z-10 w-[140px] h-[90px] rounded-lg bg-[#1B1B19]/90 border border-[#343430] overflow-hidden shadow-lg backdrop-blur-sm group select-none pointer-events-auto"
      title="Graph Topology Minimap (Click to navigate)"
    >
      <div className="absolute top-1 left-2 text-[9px] font-mono text-[#A6A59F] tracking-wider uppercase pointer-events-none">
        MAP
      </div>
      <canvas
        ref={canvasRef}
        width={140}
        height={90}
        className="w-full h-full cursor-crosshair"
      />
    </div>
  );
};
