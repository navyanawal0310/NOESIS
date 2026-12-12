import React, { useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';
import { ConflictBriefingItem } from '../../types';
import { TYPE_COLORS } from '../graph/graphCommon';

interface ConflictRelationshipGraphProps {
  conflict: ConflictBriefingItem;
  onSelectClaimId?: (claimId: string) => void;
  onSelectDocumentId?: (docId: string) => void;
}

export const ConflictRelationshipGraph: React.FC<ConflictRelationshipGraphProps> = ({
  conflict,
  onSelectClaimId,
  onSelectDocumentId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    if (cyRef.current) cyRef.current.destroy();

    const elements: cytoscape.ElementDefinition[] = [
      ...conflict.conflict_graph.nodes.map((n) => {
        const palette = TYPE_COLORS[n.entity_type] || TYPE_COLORS.PUBLICATION;
        return {
          data: {
            id: n.id,
            label: n.label,
            kind: n.kind,
            document_id: n.document_id,
            bgColor: n.kind === 'document' ? '#D99B43' : palette.bg,
            borderColor: n.kind === 'document' ? '#FDE68A' : palette.border,
          },
        };
      }),
      ...conflict.conflict_graph.edges.map((e) => ({
        data: {
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.label,
          side: e.side,
        },
      })),
    ];

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: [
        {
          selector: 'node',
          style: {
            label: 'data(label)',
            color: '#F0EEE6',
            'font-size': '10.5px',
            'font-family': 'Geist Sans, Inter, sans-serif',
            'text-valign': 'bottom',
            'text-margin-y': 5,
            'text-background-color': '#141413',
            'text-background-opacity': 0.9,
            'text-background-padding': '3px',
            'text-background-shape': 'roundrectangle',
            'background-color': 'data(bgColor)',
            'border-color': 'data(borderColor)',
            'border-width': 2.5,
            width: 34,
            height: 34,
          },
        },
        {
          selector: 'node[kind = "document"]',
          style: {
            shape: 'round-rectangle',
            width: 28,
            height: 28,
            'font-size': '9.5px',
          },
        },
        {
          selector: 'edge',
          style: {
            width: 2.2,
            'line-color': '#6E6C65',
            'target-arrow-color': '#8C8A82',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'control-point-step-size': 36,
            label: 'data(label)',
            'font-size': '9px',
            'font-family': 'Geist Mono, monospace',
            color: '#E6E4DC',
            'text-rotation': 'autorotate',
            'text-background-color': '#181816',
            'text-background-opacity': 0.9,
            'text-background-padding': '2.5px',
          },
        },
        {
          selector: 'edge[side = "claim_1"]',
          style: {
            'line-color': '#34D399',
            'target-arrow-color': '#34D399',
            width: 3,
          },
        },
        {
          selector: 'edge[side = "claim_2"]',
          style: {
            'line-color': '#F43F5E',
            'target-arrow-color': '#F43F5E',
            'line-style': 'dashed',
            'line-dash-pattern': [6, 3],
            width: 3,
          },
        },
        {
          selector: 'edge[side = "evidence_1"], edge[side = "evidence_2"]',
          style: {
            'line-style': 'dotted',
            width: 1.5,
            opacity: 0.7,
          },
        },
      ] as any,
      layout: { name: 'cose', animate: false, padding: 50, nodeRepulsion: 9000 } as any,
      wheelSensitivity: 0.25,
    });

    cy.on('tap', 'node[kind = "document"]', (evt) => {
      const did = evt.target.data('document_id') as string | undefined;
      if (did) onSelectDocumentId?.(did);
    });
    cy.on('tap', 'edge[side = "claim_1"], edge[side = "claim_2"]', (evt) => {
      onSelectClaimId?.(evt.target.id());
    });

    cy.fit(undefined, 40);
    cyRef.current = cy;

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [conflict]);

  return (
    <div className="flex flex-col h-full bg-[#141413]">
      <div className="px-4 py-2.5 border-b border-[#2C2C28] bg-[#161614] flex flex-wrap items-center justify-between gap-4 text-[11.5px] text-[#A6A59F]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-[#34D399] inline-block" />
            <span>Claim A (Solid)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-[#F43F5E] inline-block" />
            <span>Claim B (Dashed)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#D99B43] inline-block" />
            <span>Source Document</span>
          </span>
        </div>
        <span className="text-[11px] text-[#7E7C75]">Click any document or arrow to inspect</span>
      </div>
      <div ref={containerRef} className="flex-1 min-h-[300px] w-full" />
    </div>
  );
};
