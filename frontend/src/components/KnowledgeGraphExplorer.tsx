import React, { useEffect, useRef, useState } from 'react';
import cytoscape from 'cytoscape';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Claim, Entity, EntityType, GraphPayload } from '../types';
import { api } from '../services/api';

interface KnowledgeGraphExplorerProps {
  onSelectEntity: (entity: Entity) => void;
  onSelectClaim: (claim: Claim) => void;
  onSelectDocument: (docId: string) => void;
  lastRefreshTimestamp?: number;
}

export const KnowledgeGraphExplorer: React.FC<KnowledgeGraphExplorerProps> = ({
  onSelectEntity,
  onSelectClaim,
  onSelectDocument,
  lastRefreshTimestamp,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);

  const [graphData, setGraphData] = useState<GraphPayload | null>(null);
  const [claimsList, setClaimsList] = useState<Claim[]>([]);
  const [entitiesList, setEntitiesList] = useState<Entity[]>([]);
  const [viewMode, setViewMode] = useState<'semantic' | 'evidence'>('semantic');
  const [layoutName, setLayoutName] = useState<string>('cose');
  const [loading, setLoading] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedEntityTypes, setSelectedEntityTypes] = useState<Record<EntityType, boolean>>({
    PERSON: true,
    ORGANIZATION: true,
    PROJECT: true,
    TECHNOLOGY: true,
    LOCATION: true,
    PUBLICATION: true,
    CONCEPT: true,
  });
  const [selectedPredicate, setSelectedPredicate] = useState<string>('ALL');

  const loadGraph = async () => {
    setLoading(true);
    try {
      const [gData, cData, eData] = await Promise.all([
        api.getGraph(),
        api.getClaims().catch(() => []),
        api.getEntities().catch(() => []),
      ]);
      setGraphData(gData);
      setClaimsList(cData);
      setEntitiesList(eData);
    } catch (err) {
      console.error('Error loading graph:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGraph();
  }, [lastRefreshTimestamp]);

  // Compute graph elements based on viewMode and filters
  useEffect(() => {
    if (!containerRef.current || !graphData) return;

    let elements: cytoscape.ElementDefinition[] = [];

    if (viewMode === 'semantic') {
      // Semantic Graph: Entity nodes directly connected by Claim edges
      const entityNodes = graphData.elements.nodes.filter(
        (n) => n.data.type === 'Entity' && (selectedEntityTypes[n.data.entity_type as EntityType] ?? true)
      );
      const activeEntityIds = new Set(entityNodes.map((n) => n.data.id));

      // Construct direct semantic edges from claimsList
      const semanticEdges: cytoscape.ElementDefinition[] = [];
      for (const clm of claimsList) {
        if (
          activeEntityIds.has(clm.subject_id) &&
          activeEntityIds.has(clm.object_id) &&
          (selectedPredicate === 'ALL' || clm.predicate === selectedPredicate)
        ) {
          semanticEdges.push({
            data: {
              id: clm.id,
              source: clm.subject_id,
              target: clm.object_id,
              label: clm.predicate,
              polarity: clm.polarity,
              confidence: clm.confidence,
              claim_data: clm,
            },
          });
        }
      }

      elements = [...entityNodes, ...semanticEdges];
    } else {
      // Evidence Graph: Reified nodes (Entity, Claim, Evidence, Document)
      const rawNodes = graphData.elements.nodes.filter((n) => {
        if (n.data.type === 'Entity') {
          return selectedEntityTypes[n.data.entity_type as EntityType] ?? true;
        }
        return true;
      });
      const activeNodeIds = new Set(rawNodes.map((n) => n.data.id));

      const rawEdges = graphData.elements.edges.filter(
        (e) => activeNodeIds.has(e.data.source) && activeNodeIds.has(e.data.target)
      );

      elements = [...rawNodes, ...rawEdges];
    }

    if (cyRef.current) {
      cyRef.current.destroy();
    }

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: [
        // Default Node
        {
          selector: 'node',
          style: {
            'label': 'data(label)',
            'color': '#cbd5e1',
            'font-family': 'Inter, sans-serif',
            'font-size': '11px',
            'text-valign': 'bottom',
            'text-margin-y': 4,
            'background-color': '#334155',
            'width': 28,
            'height': 28,
            'border-width': 1.5,
            'border-color': '#1e293b',
          },
        },
        // Entity Colors per specification
        {
          selector: 'node[type = "Entity"][entity_type = "PERSON"]',
          style: {
            'background-color': '#2563eb', // Blue
            'border-color': '#60a5fa',
            'shape': 'ellipse',
            'width': 32,
            'height': 32,
          },
        },
        {
          selector: 'node[type = "Entity"][entity_type = "ORGANIZATION"]',
          style: {
            'background-color': '#7c3aed', // Violet
            'border-color': '#a78bfa',
            'shape': 'round-rectangle',
            'width': 36,
            'height': 36,
          },
        },
        {
          selector: 'node[type = "Entity"][entity_type = "PROJECT"]',
          style: {
            'background-color': '#d97706', // Amber
            'border-color': '#fbbf24',
            'shape': 'diamond',
            'width': 36,
            'height': 36,
          },
        },
        {
          selector: 'node[type = "Entity"][entity_type = "TECHNOLOGY"]',
          style: {
            'background-color': '#059669', // Emerald
            'border-color': '#34d399',
            'shape': 'hexagon',
            'width': 34,
            'height': 34,
          },
        },
        {
          selector: 'node[type = "Entity"][entity_type = "LOCATION"]',
          style: {
            'background-color': '#0891b2', // Cyan
            'border-color': '#22d3ee',
            'shape': 'triangle',
            'width': 30,
            'height': 30,
          },
        },
        {
          selector: 'node[type = "Entity"][entity_type = "PUBLICATION"]',
          style: {
            'background-color': '#475569', // Slate
            'border-color': '#94a3b8',
            'shape': 'round-tag',
            'width': 28,
            'height': 28,
          },
        },
        // Evidence Graph Nodes
        {
          selector: 'node[type = "Claim"]',
          style: {
            'background-color': '#1e1b4b',
            'border-color': '#818cf8',
            'border-width': 2,
            'shape': 'diamond',
            'width': 22,
            'height': 22,
            'color': '#a5b4fc',
            'font-size': '9px',
          },
        },
        {
          selector: 'node[type = "Evidence"]',
          style: {
            'background-color': '#064e3b',
            'border-color': '#10b981',
            'shape': 'round-tag',
            'width': 20,
            'height': 20,
            'color': '#6ee7b7',
            'font-size': '8px',
          },
        },
        {
          selector: 'node[type = "Document"]',
          style: {
            'background-color': '#111827',
            'border-color': '#e2e8f0',
            'shape': 'barrel',
            'width': 26,
            'height': 26,
            'color': '#f8fafc',
            'font-size': '9px',
          },
        },
        // Edges
        {
          selector: 'edge',
          style: {
            'width': 1.5,
            'line-color': '#334155',
            'target-arrow-color': '#64748b',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'label': 'data(label)',
            'font-size': '8px',
            'font-family': 'monospace',
            'color': '#94a3b8',
            'text-rotation': 'autorotate',
            'text-background-color': '#07080a',
            'text-background-opacity': 0.85,
            'text-background-padding': '2px',
          },
        },
        {
          selector: 'edge[polarity = "negated"]',
          style: {
            'line-color': '#f43f5e',
            'target-arrow-color': '#f43f5e',
            'line-style': 'dashed',
          },
        },
        // Highlight states
        {
          selector: '.highlighted',
          style: {
            'border-color': '#6366f1',
            'border-width': 3,
            'overlay-color': '#6366f1',
            'overlay-padding': 4,
            'overlay-opacity': 0.3,
            'z-index': 999,
          },
        },
        {
          selector: '.faded',
          style: {
            'opacity': 0.2,
          },
        },
      ],
      layout: {
        name: layoutName,
        animate: true,
        animationDuration: 400,
      } as any,
    });

    // Node Click Handlers
    cy.on('tap', 'node', (evt) => {
      const node = evt.target;
      const nData = node.data();

      // Highlight neighborhood
      cy.elements().removeClass('highlighted faded');
      node.addClass('highlighted');
      node.neighborhood().addClass('highlighted');
      cy.elements().difference(node.neighborhood().add(node)).addClass('faded');

      if (nData.type === 'Entity') {
        const ent = entitiesList.find((e) => e.id === nData.id) || {
          id: nData.id,
          canonical_name: nData.label,
          type: nData.entity_type || 'CONCEPT',
          aliases: [],
        };
        onSelectEntity(ent);
      } else if (nData.type === 'Claim') {
        const clm = claimsList.find((c) => c.id === nData.id);
        if (clm) onSelectClaim(clm);
      } else if (nData.type === 'Document') {
        onSelectDocument(nData.id);
      }
    });

    // Edge Click Handlers
    cy.on('tap', 'edge', (evt) => {
      const edge = evt.target;
      const eData = edge.data();

      cy.elements().removeClass('highlighted faded');
      edge.addClass('highlighted');
      edge.connectedNodes().addClass('highlighted');

      if (eData.claim_data) {
        onSelectClaim(eData.claim_data);
      } else {
        const clm = claimsList.find((c) => c.id === eData.id);
        if (clm) onSelectClaim(clm);
      }
    });

    // Tap background to reset highlights
    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        cy.elements().removeClass('highlighted faded');
      }
    });

    cyRef.current = cy;
  }, [graphData, viewMode, selectedEntityTypes, selectedPredicate, layoutName, claimsList, entitiesList]);

  // Search handler
  const handleSearch = (query: string) => {
    setSearchQuery(query);
    if (!cyRef.current || !query.trim()) {
      cyRef.current?.elements().removeClass('highlighted faded');
      return;
    }

    const q = query.toLowerCase();
    const matches = cyRef.current.nodes().filter((n) => {
      const label = (n.data('label') || '').toLowerCase();
      const id = (n.data('id') || '').toLowerCase();
      return label.includes(q) || id.includes(q);
    });

    if (matches.length > 0) {
      cyRef.current.elements().removeClass('highlighted faded');
      matches.addClass('highlighted');
      matches.neighborhood().addClass('highlighted');
      cyRef.current.elements().difference(matches.neighborhood().add(matches)).addClass('faded');
      cyRef.current.animate({
        center: { eles: matches.first() },
        zoom: 1.5,
        duration: 400,
      });
    }
  };

  const handleReset = () => {
    if (cyRef.current) {
      cyRef.current.elements().removeClass('highlighted faded');
      cyRef.current.fit(undefined, 30);
    }
    setSearchQuery('');
  };

  // Predicate list for filtering
  const allPredicates = Array.from(new Set(claimsList.map((c) => c.predicate))).sort();

  return (
    <div
      className={`bg-graphite-900 border border-graphite-800 rounded-xl overflow-hidden shadow-2xl flex flex-col ${
        isFullscreen ? 'fixed inset-0 z-50 rounded-none' : 'h-[780px]'
      }`}
    >
      {/* Control Toolbar */}
      <div className="p-4 border-b border-graphite-800 bg-obsidian-900/90 flex flex-wrap items-center justify-between gap-3 text-xs z-10">
        {/* Left: Mode Toggle & Search */}
        <div className="flex items-center space-x-3">
          {/* View Mode Toggle */}
          <div className="flex items-center bg-obsidian-950 p-1 rounded-lg border border-graphite-800">
            <button
              onClick={() => setViewMode('semantic')}
              className={`px-3 py-1 rounded font-medium transition-colors ${
                viewMode === 'semantic'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-graphite-400 hover:text-slate-200'
              }`}
            >
              Semantic Graph
            </button>
            <button
              onClick={() => setViewMode('evidence')}
              className={`px-3 py-1 rounded font-medium transition-colors ${
                viewMode === 'evidence'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-graphite-400 hover:text-slate-200'
              }`}
            >
              Evidence Substrate
            </button>
          </div>

          {/* Search Box */}
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Find entity or node..."
              className="pl-8 pr-3 py-1.5 bg-obsidian-950 border border-graphite-750 focus:border-indigo-500 rounded-lg text-xs text-slate-200 placeholder-graphite-500 focus:outline-none w-48 transition-all"
            />
            <Search className="w-3.5 h-3.5 text-graphite-500 absolute left-2.5 top-2.5" />
          </div>

          {/* Predicate Filter */}
          <div className="flex items-center space-x-1.5 text-graphite-400">
            <span>Predicate:</span>
            <select
              value={selectedPredicate}
              onChange={(e) => setSelectedPredicate(e.target.value)}
              className="bg-obsidian-950 border border-graphite-750 text-slate-200 rounded px-2 py-1 text-xs focus:outline-none"
            >
              <option value="ALL">All Predicates</option>
              {allPredicates.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Right: Layout & Canvas Controls */}
        <div className="flex items-center space-x-2">
          {/* Layout Selector */}
          <select
            value={layoutName}
            onChange={(e) => setLayoutName(e.target.value)}
            className="bg-obsidian-950 border border-graphite-750 text-slate-200 rounded px-2 py-1 text-xs focus:outline-none"
          >
            <option value="cose">Force-Directed (CoSE)</option>
            <option value="concentric">Concentric Topology</option>
            <option value="breadthfirst">Hierarchical Tree</option>
            <option value="circle">Radial Circle</option>
          </select>

          {/* Zoom & Fit Buttons */}
          <button
            onClick={() => cyRef.current?.zoom(cyRef.current.zoom() * 1.2)}
            className="p-1.5 rounded bg-graphite-850 hover:bg-graphite-800 text-graphite-300 hover:text-white border border-graphite-750"
            title="Zoom In"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => cyRef.current?.zoom(cyRef.current.zoom() / 1.2)}
            className="p-1.5 rounded bg-graphite-850 hover:bg-graphite-800 text-graphite-300 hover:text-white border border-graphite-750"
            title="Zoom Out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={handleReset}
            className="p-1.5 rounded bg-graphite-850 hover:bg-graphite-800 text-graphite-300 hover:text-white border border-graphite-750"
            title="Reset Fit & Highlights"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="p-1.5 rounded bg-graphite-850 hover:bg-graphite-800 text-graphite-300 hover:text-white border border-graphite-750"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Canvas'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Entity Type Filter Bar */}
      <div className="px-4 py-2 border-b border-graphite-800 bg-obsidian-950/60 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[10px] font-mono uppercase text-graphite-400 tracking-wider">Entity Types:</span>
        {(['PERSON', 'ORGANIZATION', 'PROJECT', 'TECHNOLOGY', 'LOCATION', 'PUBLICATION'] as EntityType[]).map((t) => {
          const isSelected = selectedEntityTypes[t];
          const colorStyles: Record<EntityType, { active: string; dot: string }> = {
            PERSON: { active: 'bg-blue-500/20 text-blue-300 border-blue-500/40', dot: 'bg-blue-500' },
            ORGANIZATION: { active: 'bg-violet-500/20 text-violet-300 border-violet-500/40', dot: 'bg-violet-500' },
            PROJECT: { active: 'bg-amber-500/20 text-amber-300 border-amber-500/40', dot: 'bg-amber-500' },
            TECHNOLOGY: { active: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40', dot: 'bg-emerald-500' },
            LOCATION: { active: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40', dot: 'bg-cyan-500' },
            PUBLICATION: { active: 'bg-slate-500/20 text-slate-300 border-slate-500/40', dot: 'bg-slate-500' },
            CONCEPT: { active: 'bg-slate-500/20 text-slate-300 border-slate-500/40', dot: 'bg-slate-500' },
          };
          const style = colorStyles[t];
          return (
            <button
              key={t}
              onClick={() =>
                setSelectedEntityTypes((prev) => ({
                  ...prev,
                  [t]: !prev[t],
                }))
              }
              className={`flex items-center space-x-1.5 px-2.5 py-1 rounded text-[11px] font-mono border transition-all ${
                isSelected
                  ? style.active
                  : 'bg-graphite-900 text-graphite-500 border-graphite-800 opacity-60'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${style.dot}`}></span>
              <span>{t}</span>
            </button>
          );
        })}
      </div>

      {/* Main Cytoscape Canvas */}
      <div className="flex-1 relative bg-obsidian-950">
        <div ref={containerRef} className="w-full h-full cytoscape-canvas" />

        {loading && (
          <div className="absolute inset-0 bg-obsidian-950/80 backdrop-blur-sm flex items-center justify-center z-20">
            <div className="flex items-center space-x-3 text-indigo-400 font-mono text-xs">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Rendering topological graph substrate...</span>
            </div>
          </div>
        )}

        {/* Floating Legend / Quick Helper */}
        <div className="absolute bottom-4 left-4 p-3 rounded-xl bg-obsidian-900/90 border border-graphite-800 backdrop-blur-sm text-[11px] font-mono text-graphite-400 space-y-1.5 shadow-xl max-w-xs pointer-events-none">
          <div className="text-slate-200 font-semibold flex items-center space-x-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
            <span>Interactive Instructions:</span>
          </div>
          <p>• Click any node to inspect entity attributes and highlight adjacent connections.</p>
          <p>• Click any edge to open the Evidence Inspector drawer with exact source quotations.</p>
        </div>
      </div>
    </div>
  );
};
