import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  FolderPlus,
  Grid,
  LayoutGrid,
  Link2,
  Maximize2,
  Plus,
  Redo2,
  StickyNote,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CanvasBoard,
  CanvasEdge,
  CanvasEdgeType,
  CanvasGroup,
  CanvasImportValidationResponse,
  CanvasNode,
  CanvasTemplateId,
} from '../types';
import { useNoesis } from '../context/NoesisContext';
import {
  buildBoardBriefingMarkdown,
  CANVAS_TEMPLATES,
  useCanvasBoards,
} from '../hooks/useCanvasBoards';
import { useHypotheses } from '../hooks/useHypotheses';
import { useCollectionsTasksJournal } from '../hooks/useCollectionsTasksJournal';
import { CanvasNodeCard } from './canvas/CanvasNodeCard';

const EDGE_META: Record<
  CanvasEdgeType,
  { label: string; color: string; dashed: boolean; userCreated: boolean }
> = {
  indexed_relationship: {
    label: 'Indexed relationship',
    color: '#D97757',
    dashed: false,
    userCreated: false,
  },
  evidence_supports: {
    label: 'Evidence supports',
    color: '#34D399',
    dashed: false,
    userCreated: false,
  },
  evidence_opposes: {
    label: 'Evidence opposes',
    color: '#F43F5E',
    dashed: false,
    userCreated: false,
  },
  user_proposed_connection: {
    label: 'User-proposed connection',
    color: '#E3B065',
    dashed: true,
    userCreated: true,
  },
  related_finding: {
    label: 'Related finding',
    color: '#60A5FA',
    dashed: true,
    userCreated: true,
  },
  depends_on: {
    label: 'Depends on',
    color: '#A78BFA',
    dashed: true,
    userCreated: true,
  },
  requires_investigation: {
    label: 'Requires investigation',
    color: '#FBBF24',
    dashed: true,
    userCreated: true,
  },
  analyst_annotation: {
    label: 'Analyst annotation',
    color: '#9CA3AF',
    dashed: true,
    userCreated: true,
  },
};

const GROUP_CATEGORIES = [
  'Supporting evidence',
  'Opposing evidence',
  'Organizations',
  'Key individuals',
  'Unresolved questions',
  'Research timeline',
  'Alternative explanations',
];

const GROUP_COLORS = ['#D97757', '#5E9E7C', '#F43F5E', '#6B8AFD', '#E3B065', '#A78BFA'];

function snapVal(val: number, enabled: boolean, grid: number = 20): number {
  return enabled ? Math.round(val / grid) * grid : Math.round(val);
}

function downloadFile(filename: string, content: string | Blob, mimeType?: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType || 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const InvestigationCanvas: React.FC = () => {
  const {
    activeWorkspaceId,
    health,
    entities,
    claims,
    documents,
    evidence,
    selectedBoardId,
    setSelectedBoardId,
    setSelectedEntity,
    setSelectedClaim,
    openDocumentInVault,
    pushNotification,
  } = useNoesis();

  const currentRev = health?.graph_revision || '';
  const {
    boards,
    storageError,
    createBoard,
    updateBoard,
    deleteBoard,
    addItemToBoard,
    importBoardFromJson,
  } = useCanvasBoards(activeWorkspaceId || 'demo-synthetic', currentRev);

  const { hypotheses } = useHypotheses(activeWorkspaceId || 'demo-synthetic', currentRev);
  const {
    tasks,
    journalEntries,
    createTask,
    updateTask,
    addManualJournalNote,
    recordJournalEvent,
  } = useCollectionsTasksJournal(activeWorkspaceId || 'demo-synthetic');

  const activeBoard: CanvasBoard | null = useMemo(() => {
    if (boards.length === 0) return null;
    if (selectedBoardId) {
      const found = boards.find((b) => b.board_id === selectedBoardId);
      if (found) return found;
    }
    return boards[0];
  }, [boards, selectedBoardId]);

  useEffect(() => {
    if (activeBoard && activeBoard.board_id !== selectedBoardId) {
      setSelectedBoardId(activeBoard.board_id);
    }
  }, [activeBoard?.board_id, selectedBoardId, setSelectedBoardId]);

  // Selection, Undo/Redo, Tools
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(true);
  const [connectEdgeType, setConnectEdgeType] = useState<CanvasEdgeType>('user_proposed_connection');
  const [connectSourceId, setConnectSourceId] = useState<string | null>(null);

  // Undo / Redo snapshot stacks keyed per board session
  const [undoStack, setUndoStack] = useState<CanvasBoard[]>([]);
  const [redoStack, setRedoStack] = useState<CanvasBoard[]>([]);

  useEffect(() => {
    setSelectedNodeIds([]);
    setSelectedEdgeId(null);
    setSelectedGroupId(null);
    setConnectSourceId(null);
    setUndoStack([]);
    setRedoStack([]);
  }, [activeBoard?.board_id]);

  // Right sidebar tabs + Modals
  const [rightTab, setRightTab] = useState<'inspector' | 'tasks_journal' | 'briefing'>('inspector');
  const [newBoardModalOpen, setNewBoardModalOpen] = useState<boolean>(false);
  const [newBoardTitle, setNewBoardTitle] = useState<string>('');
  const [newBoardDesc, setNewBoardDesc] = useState<string>('');
  const [newBoardTemplate, setNewBoardTemplate] = useState<CanvasTemplateId>('OPEN_INVESTIGATION');

  const [addKnowledgeOpen, setAddKnowledgeOpen] = useState<boolean>(false);
  const [knowledgeKind, setKnowledgeKind] = useState<'ENTITY' | 'CLAIM' | 'DOCUMENT' | 'EVIDENCE'>('ENTITY');
  const [knowledgeQuery, setKnowledgeQuery] = useState<string>('');

  const [importModalOpen, setImportModalOpen] = useState<boolean>(false);
  const [importResult, setImportResult] = useState<CanvasImportValidationResponse | null>(null);
  const [importJsonText, setImportJsonText] = useState<string>('');

  // Quick Task / Journal Inputs
  const [quickTaskTitle, setQuickTaskTitle] = useState<string>('');
  const [quickJournalNote, setQuickJournalNote] = useState<string>('');

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragSessionRef = useRef<{
    kind: 'node' | 'resize' | 'group' | 'pan';
    targetId?: string;
    startClientX: number;
    startClientY: number;
    origPositions: Record<string, { x: number; y: number; w?: number; h?: number }>;
    origPan?: { x: number; y: number };
    snapshotBefore?: CanvasBoard;
  } | null>(null);

  const entitySet = useMemo(() => new Set(entities.map((e) => e.id)), [entities]);
  const claimSet = useMemo(() => new Set(claims.map((c) => c.id)), [claims]);
  const docSet = useMemo(() => new Set(documents.map((d) => d.id)), [documents]);

  const mutateBoardWithHistory = useCallback(
    (updater: (prev: CanvasBoard) => CanvasBoard, recordSnapshot: boolean = true) => {
      if (!activeBoard) return;
      if (recordSnapshot) {
        setUndoStack((prev) => [...prev.slice(-29), activeBoard]);
        setRedoStack([]);
      }
      updateBoard(activeBoard.board_id, updater);
    },
    [activeBoard, updateBoard]
  );

  const handleUndo = useCallback(() => {
    if (!activeBoard || undoStack.length === 0) return;
    const prevSnapshot = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, activeBoard]);
    updateBoard(activeBoard.board_id, () => prevSnapshot);
  }, [activeBoard, undoStack, updateBoard]);

  const handleRedo = useCallback(() => {
    if (!activeBoard || redoStack.length === 0) return;
    const nextSnapshot = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, activeBoard]);
    updateBoard(activeBoard.board_id, () => nextSnapshot);
  }, [activeBoard, redoStack, updateBoard]);

  const handleDeleteSelected = useCallback(() => {
    if (!activeBoard) return;
    if (selectedNodeIds.length > 0) {
      const selSet = new Set(selectedNodeIds);
      mutateBoardWithHistory((b) => ({
        ...b,
        nodes: b.nodes.filter((n) => !selSet.has(n.node_id)),
        edges: b.edges.filter(
          (e) => !selSet.has(e.source_node_id) && !selSet.has(e.target_node_id)
        ),
      }));
      recordJournalEvent({
        scopeId: activeBoard.board_id,
        eventType: 'canvas_updated',
        summary: `Removed ${selectedNodeIds.length} node(s) from board "${activeBoard.title}" (underlying KG untouched)`,
      });
      setSelectedNodeIds([]);
      return;
    }
    if (selectedEdgeId) {
      mutateBoardWithHistory((b) => ({
        ...b,
        edges: b.edges.filter((e) => e.edge_id !== selectedEdgeId),
      }));
      setSelectedEdgeId(null);
      return;
    }
    if (selectedGroupId) {
      mutateBoardWithHistory((b) => ({
        ...b,
        groups: b.groups.filter((g) => g.group_id !== selectedGroupId),
        nodes: b.nodes.map((n) => (n.group_id === selectedGroupId ? { ...n, group_id: null } : n)),
      }));
      setSelectedGroupId(null);
    }
  }, [activeBoard, selectedNodeIds, selectedEdgeId, selectedGroupId, mutateBoardWithHistory, recordJournalEvent]);

  const handleDuplicateSelected = useCallback(() => {
    if (!activeBoard || selectedNodeIds.length === 0) return;
    const selSet = new Set(selectedNodeIds);
    const clones: CanvasNode[] = activeBoard.nodes
      .filter((n) => selSet.has(n.node_id))
      .map((n) => ({
        ...n,
        node_id: `node_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        x: snapVal(n.x + 28, snapToGrid),
        y: snapVal(n.y + 28, snapToGrid),
        title: `${n.title} (Copy)`,
      }));
    if (clones.length === 0) return;
    mutateBoardWithHistory((b) => ({
      ...b,
      nodes: [...b.nodes, ...clones],
    }));
    setSelectedNodeIds(clones.map((c) => c.node_id));
  }, [activeBoard, selectedNodeIds, snapToGrid, mutateBoardWithHistory]);

  const handleFitToContent = useCallback(() => {
    if (!activeBoard || !viewportRef.current) return;
    const items = [
      ...activeBoard.nodes.map((n) => ({ x: n.x, y: n.y, w: n.width, h: n.height })),
      ...activeBoard.groups.map((g) => ({ x: g.x, y: g.y, w: g.width, h: g.height })),
    ];
    if (items.length === 0) {
      updateBoard(activeBoard.board_id, (b) => ({
        ...b,
        viewport_state: { pan_x: 0, pan_y: 0, zoom: 1 },
      }));
      return;
    }
    const minX = Math.min(...items.map((i) => i.x));
    const minY = Math.min(...items.map((i) => i.y));
    const maxX = Math.max(...items.map((i) => i.x + i.w));
    const maxY = Math.max(...items.map((i) => i.y + i.h));
    const rect = viewportRef.current.getBoundingClientRect();
    const contentW = Math.max(200, maxX - minX + 80);
    const contentH = Math.max(200, maxY - minY + 80);
    const nextZoom = Math.min(1.15, Math.max(0.35, Math.min(rect.width / contentW, rect.height / contentH)));
    const nextPanX = Math.round(rect.width / 2 - ((minX + maxX) / 2) * nextZoom);
    const nextPanY = Math.round(rect.height / 2 - ((minY + maxY) / 2) * nextZoom);
    updateBoard(activeBoard.board_id, (b) => ({
      ...b,
      viewport_state: { pan_x: nextPanX, pan_y: nextPanY, zoom: Number(nextZoom.toFixed(2)) },
    }));
  }, [activeBoard, updateBoard]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        handleFitToContent();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedNodeIds.length > 0 || selectedEdgeId || selectedGroupId) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (e.key === 'Escape') {
        setConnectSourceId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleDuplicateSelected,
    handleFitToContent,
    handleDeleteSelected,
    selectedNodeIds.length,
    selectedEdgeId,
    selectedGroupId,
  ]);

  // Pointer drag / resize / pan handlers
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const sess = dragSessionRef.current;
      if (!sess || !activeBoard) return;
      const zoom = activeBoard.viewport_state.zoom || 1;
      const dx = (e.clientX - sess.startClientX) / zoom;
      const dy = (e.clientY - sess.startClientY) / zoom;

      if (sess.kind === 'pan' && sess.origPan) {
        updateBoard(activeBoard.board_id, (b) => ({
          ...b,
          viewport_state: {
            ...b.viewport_state,
            pan_x: Math.round(sess.origPan!.x + (e.clientX - sess.startClientX)),
            pan_y: Math.round(sess.origPan!.y + (e.clientY - sess.startClientY)),
          },
        }));
      } else if (sess.kind === 'node') {
        updateBoard(activeBoard.board_id, (b) => ({
          ...b,
          nodes: b.nodes.map((n) => {
            const orig = sess.origPositions[n.node_id];
            if (!orig) return n;
            return {
              ...n,
              x: snapVal(orig.x + dx, snapToGrid),
              y: snapVal(orig.y + dy, snapToGrid),
            };
          }),
        }));
      } else if (sess.kind === 'resize' && sess.targetId) {
        const orig = sess.origPositions[sess.targetId];
        if (!orig) return;
        updateBoard(activeBoard.board_id, (b) => ({
          ...b,
          nodes: b.nodes.map((n) =>
            n.node_id === sess.targetId
              ? {
                  ...n,
                  width: Math.max(180, Math.min(640, snapVal((orig.w || 240) + dx, snapToGrid))),
                  height: Math.max(100, Math.min(520, snapVal((orig.h || 132) + dy, snapToGrid))),
                }
              : n
          ),
        }));
      } else if (sess.kind === 'group' && sess.targetId) {
        const gid = sess.targetId;
        const gOrig = sess.origPositions[gid];
        if (!gOrig) return;
        const gNextX = snapVal(gOrig.x + dx, snapToGrid);
        const gNextY = snapVal(gOrig.y + dy, snapToGrid);
        const effDx = gNextX - gOrig.x;
        const effDy = gNextY - gOrig.y;
        updateBoard(activeBoard.board_id, (b) => ({
          ...b,
          groups: b.groups.map((g) =>
            g.group_id === gid ? { ...g, x: gNextX, y: gNextY } : g
          ),
          nodes: b.nodes.map((n) => {
            const no = sess.origPositions[n.node_id];
            if (!no || n.group_id !== gid) return n;
            return { ...n, x: no.x + effDx, y: no.y + effDy };
          }),
        }));
      }
    };

    const onPointerUp = () => {
      const sess = dragSessionRef.current;
      if (sess && sess.kind !== 'pan' && sess.snapshotBefore) {
        setUndoStack((prev) => [...prev.slice(-29), sess.snapshotBefore!]);
        setRedoStack([]);
      }
      dragSessionRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [activeBoard, snapToGrid, updateBoard]);

  const handleStartConnect = (nodeId: string) => {
    if (!activeBoard) return;
    if (!connectSourceId) {
      setConnectSourceId(nodeId);
      return;
    }
    if (connectSourceId === nodeId) {
      setConnectSourceId(null);
      return;
    }
    const meta = EDGE_META[connectEdgeType];
    const newEdge: CanvasEdge = {
      edge_id: `edge_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      source_node_id: connectSourceId,
      target_node_id: nodeId,
      edge_type: connectEdgeType,
      label: meta.label,
      is_user_created: meta.userCreated,
      claim_id: null,
      notes: '',
    };
    mutateBoardWithHistory((b) => ({
      ...b,
      edges: [...b.edges, newEdge],
    }));
    recordJournalEvent({
      scopeId: activeBoard.board_id,
      eventType: 'canvas_updated',
      summary: `Connected nodes with "${meta.label}" (${meta.userCreated ? 'user annotation' : 'evidence link'})`,
    });
    setConnectSourceId(null);
    setSelectedEdgeId(newEdge.edge_id);
  };

  const handleCreateBoardSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const created = createBoard({
      title: newBoardTitle.trim() || `Investigation Board ${boards.length + 1}`,
      description: newBoardDesc.trim(),
      templateId: newBoardTemplate,
    });
    setSelectedBoardId(created.board_id);
    recordJournalEvent({
      scopeId: created.board_id,
      eventType: 'canvas_created',
      summary: `Created board "${created.title}" (${created.template_id || 'Blank'})`,
      referencedIds: [created.board_id],
    });
    setNewBoardTitle('');
    setNewBoardDesc('');
    setNewBoardModalOpen(false);
  };

  const handleAddBlankNoteOrTask = (kind: 'ANALYST_NOTE' | 'RESEARCH_TASK') => {
    if (!activeBoard) return;
    const z = activeBoard.viewport_state.zoom || 1;
    const px = snapVal((120 - activeBoard.viewport_state.pan_x) / z, snapToGrid);
    const py = snapVal((120 - activeBoard.viewport_state.pan_y) / z, snapToGrid);
    const count = activeBoard.nodes.length;
    const node: CanvasNode = {
      node_id: `node_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      node_type: kind,
      title: kind === 'ANALYST_NOTE' ? `Analyst Note #${count + 1}` : `Research Task #${count + 1}`,
      subtitle: kind === 'ANALYST_NOTE' ? 'Working observation (not an indexed claim)' : 'Follow-up verification step',
      entity_ids: [],
      claim_ids: [],
      evidence_ids: [],
      document_ids: [],
      x: px + (count % 4) * 30,
      y: py + (count % 4) * 30,
      width: 248,
      height: 132,
      group_id: null,
      is_user_created: true,
      is_expanded: true,
      notes: '',
    };
    mutateBoardWithHistory((b) => ({ ...b, nodes: [...b.nodes, node] }));
    setSelectedNodeIds([node.node_id]);
  };

  const handleAddGroup = () => {
    if (!activeBoard) return;
    const grp: CanvasGroup = {
      group_id: `grp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: `Group ${activeBoard.groups.length + 1}`,
      category: GROUP_CATEGORIES[activeBoard.groups.length % GROUP_CATEGORIES.length],
      color: GROUP_COLORS[activeBoard.groups.length % GROUP_COLORS.length],
      x: 60 + activeBoard.groups.length * 40,
      y: 60 + activeBoard.groups.length * 30,
      width: 380,
      height: 260,
      collapsed: false,
    };
    mutateBoardWithHistory((b) => ({ ...b, groups: [...b.groups, grp] }));
    setSelectedGroupId(grp.group_id);
  };

  // Export SVG & PNG
  const buildBoardSvgString = (board: CanvasBoard): string => {
    const items = [
      ...board.nodes.map((n) => ({ x: n.x, y: n.y, w: n.width, h: n.height })),
      ...board.groups.map((g) => ({ x: g.x, y: g.y, w: g.width, h: g.height })),
    ];
    const minX = items.length ? Math.min(...items.map((i) => i.x)) - 40 : 0;
    const minY = items.length ? Math.min(...items.map((i) => i.y)) - 40 : 0;
    const maxX = items.length ? Math.max(...items.map((i) => i.x + i.w)) + 40 : 900;
    const maxY = items.length ? Math.max(...items.map((i) => i.y + i.h)) + 40 : 600;
    const w = Math.max(400, maxX - minX);
    const h = Math.max(300, maxY - minY);
    const esc = (s: string) =>
      (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const parts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${minX} ${minY} ${w} ${h}" style="background:#141413;font-family:sans-serif">`,
    ];
    board.groups.forEach((g) => {
      parts.push(
        `<rect x="${g.x}" y="${g.y}" width="${g.width}" height="${g.collapsed ? 36 : g.height}" rx="10" fill="${esc(g.color)}18" stroke="${esc(g.color)}" stroke-dasharray="6 4"/>`,
        `<text x="${g.x + 12}" y="${g.y + 22}" fill="#F0EEE6" font-size="12" font-weight="600">${esc(g.title)}</text>`
      );
    });
    const nodeMap = new Map(board.nodes.map((n) => [n.node_id, n]));
    board.edges.forEach((e) => {
      const s = nodeMap.get(e.source_node_id);
      const t = nodeMap.get(e.target_node_id);
      if (!s || !t) return;
      const sx = s.x + s.width / 2;
      const sy = s.y + s.height / 2;
      const tx = t.x + t.width / 2;
      const ty = t.y + t.height / 2;
      const meta = EDGE_META[e.edge_type] || EDGE_META.user_proposed_connection;
      parts.push(
        `<line x1="${sx}" y1="${sy}" x2="${tx}" y2="${ty}" stroke="${meta.color}" stroke-width="2" ${meta.dashed ? 'stroke-dasharray="6 4"' : ''}/>`,
        `<text x="${(sx + tx) / 2}" y="${(sy + ty) / 2 - 4}" fill="${meta.color}" font-size="10" text-anchor="middle">${esc(e.label || meta.label)}</text>`
      );
    });
    board.nodes.forEach((n) => {
      parts.push(
        `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="10" fill="#1B1B19" stroke="#343430"/>`,
        `<text x="${n.x + 12}" y="${n.y + 22}" fill="#D97757" font-size="10">${esc(n.node_type)}</text>`,
        `<text x="${n.x + 12}" y="${n.y + 44}" fill="#F0EEE6" font-size="12" font-weight="600">${esc(n.title.slice(0, 34))}</text>`,
        n.subtitle
          ? `<text x="${n.x + 12}" y="${n.y + 64}" fill="#A6A59F" font-size="10">${esc(n.subtitle.slice(0, 42))}</text>`
          : ''
      );
    });
    parts.push('</svg>');
    return parts.join('');
  };

  const handleExportPng = () => {
    if (!activeBoard) return;
    const svgText = buildBoardSvgString(activeBoard);
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#141413';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((pngBlob) => {
          if (pngBlob) downloadFile(`${activeBoard.board_id}.png`, pngBlob);
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleRunImport = async (text: string) => {
    const res = await importBoardFromJson(text);
    setImportResult(res);
    if (res.valid && res.board) {
      setSelectedBoardId(res.board.board_id);
      recordJournalEvent({
        scopeId: res.board.board_id,
        eventType: 'canvas_imported',
        summary: `Imported board "${res.board.title}"`,
        referencedIds: [res.board.board_id],
      });
      pushNotification({
        title: 'Investigation Board Imported',
        message: `"${res.board.title}" loaded with ${res.board.nodes.length} nodes.`,
        tone: res.warnings.length > 0 ? 'warning' : 'success',
      });
    }
  };

  const selectedSingleNode =
    activeBoard && selectedNodeIds.length === 1
      ? activeBoard.nodes.find((n) => n.node_id === selectedNodeIds[0]) || null
      : null;
  const selectedEdge =
    activeBoard && selectedEdgeId
      ? activeBoard.edges.find((e) => e.edge_id === selectedEdgeId) || null
      : null;
  const selectedGroup =
    activeBoard && selectedGroupId
      ? activeBoard.groups.find((g) => g.group_id === selectedGroupId) || null
      : null;

  const boardTasks = useMemo(
    () =>
      activeBoard
        ? tasks.filter((t) => !t.associated_board_id || t.associated_board_id === activeBoard.board_id)
        : tasks,
    [tasks, activeBoard]
  );

  const boardJournal = useMemo(
    () =>
      activeBoard
        ? journalEntries.filter((j) => j.scope_id === activeBoard.board_id || j.scope_id === 'workspace')
        : journalEntries,
    [journalEntries, activeBoard]
  );

  const boardBriefingText = useMemo(() => {
    if (!activeBoard) return '';
    return buildBoardBriefingMarkdown({
      board: activeBoard,
      hypotheses,
      tasks: boardTasks,
    });
  }, [activeBoard, hypotheses, boardTasks]);

  const knowledgeCandidates = useMemo(() => {
    const q = knowledgeQuery.trim().toLowerCase();
    if (knowledgeKind === 'ENTITY') {
      return entities
        .filter((e) => !q || e.canonical_name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q))
        .slice(0, 30);
    }
    if (knowledgeKind === 'DOCUMENT') {
      return documents
        .filter((d) => !q || d.title.toLowerCase().includes(q) || d.id.toLowerCase().includes(q))
        .slice(0, 30);
    }
    if (knowledgeKind === 'CLAIM') {
      return claims
        .filter((c) => !q || c.predicate.toLowerCase().includes(q) || c.id.toLowerCase().includes(q))
        .slice(0, 30);
    }
    return evidence
      .filter((ev) => !q || ev.quote.toLowerCase().includes(q) || ev.document_id.toLowerCase().includes(q))
      .slice(0, 30);
  }, [knowledgeKind, knowledgeQuery, entities, documents, claims, evidence]);

  const nodeMap = useMemo(
    () => new Map((activeBoard?.nodes || []).map((n) => [n.node_id, n])),
    [activeBoard?.nodes]
  );

  return (
    <div className="w-full h-full flex flex-col bg-[#141413] text-[#F0EEE6] overflow-hidden">
      {/* Top Toolbar */}
      <header className="px-4 py-2.5 border-b border-[#343430] bg-[#181816] flex flex-wrap items-center gap-2 shrink-0">
        <div className="flex items-center gap-2 mr-1">
          <div className="w-8 h-8 rounded-lg bg-[#D97757]/15 border border-[#D97757]/35 flex items-center justify-center text-[#D97757]">
            <LayoutGrid className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-[13.5px] font-semibold text-[#F0EEE6]">Investigation Canvas</h2>
            <p className="text-[10px] text-[#8C8A82]">
              Analyst organization board · Indexed facts &amp; user annotations kept separate
            </p>
          </div>
        </div>

        {/* Board Selector */}
        {boards.length > 0 && (
          <select
            aria-label="Select investigation board"
            value={activeBoard?.board_id || ''}
            onChange={(e) => setSelectedBoardId(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[#141413] border border-[#343430] text-[12px] text-[#F0EEE6] max-w-[220px]"
          >
            {boards.map((b) => (
              <option key={b.board_id} value={b.board_id}>
                {b.title} ({b.nodes.length})
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={() => setNewBoardModalOpen(true)}
          className="px-2.5 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#e18566] text-[#141413] text-[12px] font-semibold flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Board</span>
        </button>

        {activeBoard && (
          <>
            <button
              type="button"
              onClick={() => setAddKnowledgeOpen(true)}
              className="px-2.5 py-1.5 rounded-lg bg-[#242422] hover:bg-[#30302C] border border-[#343430] text-[11.5px] text-[#F0EEE6] flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5 text-[#5E9E7C]" />
              <span>Add Knowledge</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddBlankNoteOrTask('ANALYST_NOTE')}
              className="px-2 py-1.5 rounded-lg bg-[#141413] hover:bg-[#242422] border border-[#343430] text-[11.5px] text-[#E3B065] flex items-center gap-1"
            >
              <StickyNote className="w-3.5 h-3.5" />
              <span>Note</span>
            </button>
            <button
              type="button"
              onClick={handleAddGroup}
              className="px-2 py-1.5 rounded-lg bg-[#141413] hover:bg-[#242422] border border-[#343430] text-[11.5px] text-[#A6A59F] flex items-center gap-1"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Group</span>
            </button>

            <div className="flex items-center gap-1 bg-[#141413] px-1.5 py-1 rounded-lg border border-[#343430]">
              <Link2 className="w-3.5 h-3.5 text-[#D97757]" />
              <select
                aria-label="Connection semantic type"
                value={connectEdgeType}
                onChange={(e) => setConnectEdgeType(e.target.value as CanvasEdgeType)}
                className="bg-transparent text-[11px] text-[#E6E4DC] focus:outline-none"
              >
                {Object.entries(EDGE_META).map(([k, m]) => (
                  <option key={k} value={k} className="bg-[#1B1B19]">
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 ml-auto">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo (Ctrl+Z)"
                className="p-1.5 rounded-lg border border-[#343430] bg-[#141413] disabled:opacity-35 hover:text-[#F0EEE6]"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo (Ctrl+Y)"
                className="p-1.5 rounded-lg border border-[#343430] bg-[#141413] disabled:opacity-35 hover:text-[#F0EEE6]"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSnapToGrid((s) => !s)}
                title="Toggle snap to grid"
                className={`p-1.5 rounded-lg border text-[11px] ${
                  snapToGrid
                    ? 'border-[#D97757] bg-[#D97757]/15 text-[#D97757]'
                    : 'border-[#343430] bg-[#141413] text-[#8C8A82]'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  updateBoard(activeBoard.board_id, (b) => ({
                    ...b,
                    viewport_state: {
                      ...b.viewport_state,
                      zoom: Math.max(0.3, Number((b.viewport_state.zoom - 0.1).toFixed(2))),
                    },
                  }))
                }
                aria-label="Zoom out"
                className="p-1.5 rounded-lg border border-[#343430] bg-[#141413]"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono text-[#A6A59F] w-10 text-center">
                {Math.round((activeBoard.viewport_state.zoom || 1) * 100)}%
              </span>
              <button
                type="button"
                onClick={() =>
                  updateBoard(activeBoard.board_id, (b) => ({
                    ...b,
                    viewport_state: {
                      ...b.viewport_state,
                      zoom: Math.min(2.5, Number((b.viewport_state.zoom + 0.1).toFixed(2))),
                    },
                  }))
                }
                aria-label="Zoom in"
                className="p-1.5 rounded-lg border border-[#343430] bg-[#141413]"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleFitToContent}
                aria-label="Fit board to content"
                title="Fit to content (Ctrl+0)"
                className="p-1.5 rounded-lg border border-[#343430] bg-[#141413]"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="px-2 py-1.5 rounded-lg border border-[#343430] bg-[#141413] hover:border-[#D97757]/50 text-[11px] flex items-center gap-1"
              >
                <Upload className="w-3.5 h-3.5 text-[#D97757]" />
                <span>Import</span>
              </button>
            </div>
          </>
        )}

        {!activeBoard && (
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="ml-auto px-2.5 py-1.5 rounded-lg border border-[#343430] bg-[#141413] text-[12px] flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Import Board JSON</span>
          </button>
        )}
      </header>

      {storageError && (
        <div className="px-4 py-2 bg-[#F43F5E]/15 border-b border-[#F43F5E]/40 text-[12px] text-[#FDA4AF] flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{storageError}</span>
        </div>
      )}

      {connectSourceId && (
        <div className="px-4 py-1.5 bg-[#34D399]/10 border-b border-[#34D399]/30 text-[11.5px] text-[#A7F3D0] flex items-center justify-between shrink-0">
          <span>
            Connection mode active ({EDGE_META[connectEdgeType].label}): click target node to connect from{' '}
            <strong>{nodeMap.get(connectSourceId)?.title || connectSourceId}</strong>.
          </span>
          <button
            type="button"
            onClick={() => setConnectSourceId(null)}
            className="text-[11px] underline"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Main Split Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Interactive Spatial Canvas Viewport */}
        <div
          ref={viewportRef}
          onPointerDown={(e) => {
            if (!activeBoard) return;
            if (e.target === viewportRef.current || (e.target as HTMLElement).dataset.canvasBg === 'true') {
              setSelectedNodeIds([]);
              setSelectedEdgeId(null);
              setSelectedGroupId(null);
              dragSessionRef.current = {
                kind: 'pan',
                startClientX: e.clientX,
                startClientY: e.clientY,
                origPositions: {},
                origPan: {
                  x: activeBoard.viewport_state.pan_x,
                  y: activeBoard.viewport_state.pan_y,
                },
              };
            }
          }}
          onWheel={(e) => {
            if (!activeBoard) return;
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.08 : -0.08;
              updateBoard(activeBoard.board_id, (b) => ({
                ...b,
                viewport_state: {
                  ...b.viewport_state,
                  zoom: Math.min(2.5, Math.max(0.3, Number((b.viewport_state.zoom + delta).toFixed(2)))),
                },
              }));
            }
          }}
          style={{
            backgroundImage: snapToGrid
              ? 'radial-gradient(circle, #2E2E2A 1px, transparent 1px)'
              : undefined,
            backgroundSize: snapToGrid ? '20px 20px' : undefined,
          }}
          className="flex-1 relative overflow-hidden bg-[#141413]"
        >
          {!activeBoard ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#D97757]/15 border border-[#D97757]/35 flex items-center justify-center text-[#D97757]">
                <LayoutGrid className="w-6 h-6" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h3 className="text-[16px] font-semibold text-[#F0EEE6]">
                  Create Your First Investigation Board
                </h3>
                <p className="text-[12.5px] text-[#A6A59F]">
                  Organize indexed entities, verbatim evidence quotations, conflicts, hypotheses, Stress Lab experiments, and analyst notes on independent boards without altering factual graph claims.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {CANVAS_TEMPLATES.slice(0, 3).map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      const b = createBoard({
                        title: tpl.label,
                        description: tpl.description,
                        templateId: tpl.id,
                      });
                      setSelectedBoardId(b.board_id);
                    }}
                    className="px-3 py-2 rounded-lg border border-[#343430] bg-[#1B1B19] hover:border-[#D97757]/60 text-[12px] text-[#F0EEE6]"
                  >
                    Start from {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div
              data-canvas-bg="true"
              style={{
                transform: `translate(${activeBoard.viewport_state.pan_x}px, ${activeBoard.viewport_state.pan_y}px) scale(${activeBoard.viewport_state.zoom})`,
                transformOrigin: '0 0',
              }}
              className="absolute inset-0 w-[3200px] h-[2200px]"
            >
              {/* Group Containers */}
              {activeBoard.groups.map((grp) => {
                const selectedG = selectedGroupId === grp.group_id;
                return (
                  <div
                    key={grp.group_id}
                    style={{
                      left: `${grp.x}px`,
                      top: `${grp.y}px`,
                      width: `${grp.width}px`,
                      height: grp.collapsed ? '40px' : `${grp.height}px`,
                      borderColor: selectedG ? '#F0EEE6' : grp.color,
                      backgroundColor: `${grp.color}12`,
                    }}
                    className="absolute rounded-xl border border-dashed select-none"
                  >
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedGroupId(grp.group_id);
                        setSelectedNodeIds([]);
                        setSelectedEdgeId(null);
                        const origPositions: Record<string, { x: number; y: number }> = {
                          [grp.group_id]: { x: grp.x, y: grp.y },
                        };
                        activeBoard.nodes
                          .filter((n) => n.group_id === grp.group_id)
                          .forEach((n) => {
                            origPositions[n.node_id] = { x: n.x, y: n.y };
                          });
                        dragSessionRef.current = {
                          kind: 'group',
                          targetId: grp.group_id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origPositions,
                          snapshotBefore: activeBoard,
                        };
                      }}
                      className="px-3 py-2 flex items-center justify-between cursor-grab active:cursor-grabbing border-b border-white/5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() =>
                            mutateBoardWithHistory((b) => ({
                              ...b,
                              groups: b.groups.map((g) =>
                                g.group_id === grp.group_id ? { ...g, collapsed: !g.collapsed } : g
                              ),
                            }))
                          }
                          className="text-[#E6E4DC]"
                        >
                          {grp.collapsed ? (
                            <ChevronRight className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <span className="text-[12px] font-semibold text-[#F0EEE6] truncate">
                          {grp.title}
                        </span>
                        {grp.category && (
                          <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-[#141413]/70 text-[#A6A59F]">
                            {grp.category}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Interactive SVG Edge Layer */}
              <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
                {activeBoard.edges.map((edge) => {
                  const s = nodeMap.get(edge.source_node_id);
                  const t = nodeMap.get(edge.target_node_id);
                  if (!s || !t) return null;
                  const sx = s.x + s.width / 2;
                  const sy = s.y + s.height / 2;
                  const tx = t.x + t.width / 2;
                  const ty = t.y + t.height / 2;
                  const meta = EDGE_META[edge.edge_type] || EDGE_META.user_proposed_connection;
                  const isSel = selectedEdgeId === edge.edge_id;
                  return (
                    <g
                      key={edge.edge_id}
                      className="pointer-events-auto cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.edge_id);
                        setSelectedNodeIds([]);
                        setSelectedGroupId(null);
                      }}
                    >
                      <line
                        x1={sx}
                        y1={sy}
                        x2={tx}
                        y2={ty}
                        stroke="transparent"
                        strokeWidth={14}
                      />
                      <line
                        x1={sx}
                        y1={sy}
                        x2={tx}
                        y2={ty}
                        stroke={isSel ? '#F0EEE6' : meta.color}
                        strokeWidth={isSel ? 3 : 2}
                        strokeDasharray={meta.dashed ? '6 4' : undefined}
                      />
                      <rect
                        x={(sx + tx) / 2 - 58}
                        y={(sy + ty) / 2 - 11}
                        width={116}
                        height={18}
                        rx={4}
                        fill="#141413"
                        stroke={isSel ? '#F0EEE6' : meta.color}
                        strokeWidth={0.8}
                      />
                      <text
                        x={(sx + tx) / 2}
                        y={(sy + ty) / 2 + 1}
                        textAnchor="middle"
                        fill={meta.color}
                        fontSize={9.5}
                        fontFamily="monospace"
                      >
                        {(edge.label || meta.label).slice(0, 18)}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Node Cards */}
              {activeBoard.nodes.map((node) => {
                const inCollapsedGroup = Boolean(
                  node.group_id &&
                    activeBoard.groups.find((g) => g.group_id === node.group_id)?.collapsed
                );
                if (inCollapsedGroup) return null;

                const hasUnresolved =
                  node.entity_ids.some((id) => entitySet.size > 0 && !entitySet.has(id)) ||
                  node.claim_ids.some((id) => claimSet.size > 0 && !claimSet.has(id)) ||
                  node.document_ids.some((id) => docSet.size > 0 && !docSet.has(id));

                return (
                  <CanvasNodeCard
                    key={node.node_id}
                    node={node}
                    selected={selectedNodeIds.includes(node.node_id)}
                    isConnectSource={connectSourceId === node.node_id}
                    hasUnresolvedRef={hasUnresolved}
                    onPointerDownDrag={(e, n) => {
                      e.stopPropagation();
                      if (connectSourceId) {
                        handleStartConnect(n.node_id);
                        return;
                      }
                      const nextSel = e.shiftKey
                        ? selectedNodeIds.includes(n.node_id)
                          ? selectedNodeIds.filter((id) => id !== n.node_id)
                          : [...selectedNodeIds, n.node_id]
                        : selectedNodeIds.includes(n.node_id)
                        ? selectedNodeIds
                        : [n.node_id];
                      setSelectedNodeIds(nextSel);
                      setSelectedEdgeId(null);
                      setSelectedGroupId(null);

                      const origPositions: Record<string, { x: number; y: number }> = {};
                      activeBoard.nodes.forEach((bn) => {
                        if (nextSel.includes(bn.node_id)) {
                          origPositions[bn.node_id] = { x: bn.x, y: bn.y };
                        }
                      });
                      dragSessionRef.current = {
                        kind: 'node',
                        targetId: n.node_id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origPositions,
                        snapshotBefore: activeBoard,
                      };
                    }}
                    onPointerDownResize={(e, n) => {
                      dragSessionRef.current = {
                        kind: 'resize',
                        targetId: n.node_id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origPositions: {
                          [n.node_id]: { x: n.x, y: n.y, w: n.width, h: n.height },
                        },
                        snapshotBefore: activeBoard,
                      };
                    }}
                    onToggleExpand={(nid) =>
                      updateBoard(activeBoard.board_id, (b) => ({
                        ...b,
                        nodes: b.nodes.map((n) =>
                          n.node_id === nid ? { ...n, is_expanded: !n.is_expanded } : n
                        ),
                      }))
                    }
                    onStartConnect={handleStartConnect}
                  />
                );
              })}
            </div>
          )}

          {/* Legend */}
          {activeBoard && (
            <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-lg bg-[#1B1B19]/90 border border-[#343430] text-[10px] text-[#A6A59F] flex flex-wrap items-center gap-3 pointer-events-none">
              <span className="flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#D97757]" /> Indexed / Solid
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 border-t border-dashed border-[#E3B065]" /> User-Proposed / Annotation
              </span>
              <span>Shortcuts: Ctrl+Z Undo · Ctrl+D Duplicate · Del Remove from Board</span>
            </div>
          )}
        </div>

        {/* Right Workspace Panel */}
        {activeBoard && (
          <aside className="w-[330px] shrink-0 border-l border-[#343430] bg-[#181816] flex flex-col overflow-hidden">
            <div className="px-3 py-2 border-b border-[#343430] bg-[#1B1B19] flex items-center gap-1">
              {[
                { id: 'inspector', label: 'Inspector' },
                { id: 'tasks_journal', label: 'Tasks & Journal' },
                { id: 'briefing', label: 'Briefing & I/O' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRightTab(t.id as any)}
                  className={`flex-1 py-1 px-2 rounded-md text-[11px] font-medium ${
                    rightTab === t.id
                      ? 'bg-[#242422] text-[#F0EEE6]'
                      : 'text-[#8C8A82] hover:text-[#F0EEE6]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {rightTab === 'inspector' && (
                <>
                  {/* Selected Node Inspector */}
                  {selectedSingleNode ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-mono uppercase text-[#D97757]">
                          {selectedSingleNode.node_type}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={handleDuplicateSelected}
                            title="Duplicate item"
                            className="p-1 rounded hover:bg-[#242422] text-[#A6A59F]"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={handleDeleteSelected}
                            title="Remove from board (preserves KG)"
                            className="p-1 rounded hover:bg-[#F43F5E]/20 text-[#FDA4AF]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase text-[#8C8A82]">Label</label>
                        <input
                          type="text"
                          value={selectedSingleNode.title}
                          onChange={(e) =>
                            updateBoard(activeBoard.board_id, (b) => ({
                              ...b,
                              nodes: b.nodes.map((n) =>
                                n.node_id === selectedSingleNode.node_id
                                  ? { ...n, title: e.target.value }
                                  : n
                              ),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase text-[#8C8A82]">Group</label>
                        <select
                          aria-label="Assign node group"
                          value={selectedSingleNode.group_id || ''}
                          onChange={(e) =>
                            mutateBoardWithHistory((b) => ({
                              ...b,
                              nodes: b.nodes.map((n) =>
                                n.node_id === selectedSingleNode.node_id
                                  ? { ...n, group_id: e.target.value || null }
                                  : n
                              ),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                        >
                          <option value="">Ungrouped</option>
                          {activeBoard.groups.map((g) => (
                            <option key={g.group_id} value={g.group_id}>
                              {g.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] uppercase text-[#8C8A82]">Analyst Notes</label>
                        <textarea
                          rows={4}
                          value={selectedSingleNode.notes}
                          onChange={(e) =>
                            updateBoard(activeBoard.board_id, (b) => ({
                              ...b,
                              nodes: b.nodes.map((n) =>
                                n.node_id === selectedSingleNode.node_id
                                  ? { ...n, notes: e.target.value }
                                  : n
                              ),
                            }))
                          }
                          placeholder="Add working observations..."
                          className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                        />
                      </div>

                      {/* Open Underlying Knowledge Links */}
                      <div className="space-y-1.5 pt-2 border-t border-[#2E2E2A]">
                        {selectedSingleNode.entity_ids.map((eid) => {
                          const ent = entities.find((x) => x.id === eid);
                          return (
                            <button
                              key={eid}
                              type="button"
                              onClick={() => ent && setSelectedEntity(ent)}
                              className="w-full py-1 px-2.5 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#BFDBFE] text-left truncate"
                            >
                              {ent ? `Inspect Entity: ${ent.canonical_name}` : `Missing entity ref: ${eid}`}
                            </button>
                          );
                        })}
                        {selectedSingleNode.claim_ids.map((cid) => {
                          const clm = claims.find((x) => x.id === cid);
                          return (
                            <button
                              key={cid}
                              type="button"
                              onClick={() => clm && setSelectedClaim(clm)}
                              className="w-full py-1 px-2.5 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#FDBA74] text-left truncate"
                            >
                              {clm ? `Inspect Claim Evidence: ${clm.predicate}` : `Missing claim ref: ${cid}`}
                            </button>
                          );
                        })}
                        {selectedSingleNode.document_ids.map((did) => (
                          <button
                            key={did}
                            type="button"
                            onClick={() => openDocumentInVault(did)}
                            className="w-full py-1 px-2.5 rounded bg-[#242422] hover:bg-[#30302C] text-[11px] text-[#A5F3FC] text-left truncate"
                          >
                            Open Document: {did}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : selectedEdge ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-mono uppercase text-[#D97757]">
                          Connection
                        </span>
                        <button
                          type="button"
                          onClick={handleDeleteSelected}
                          className="px-2 py-1 rounded bg-[#F43F5E]/15 text-[#FDA4AF] text-[11px]"
                        >
                          Disconnect
                        </button>
                      </div>
                      <div className="p-2.5 rounded border border-[#343430] bg-[#141413] text-[11px] text-[#A6A59F]">
                        {selectedEdge.is_user_created
                          ? 'User-created connection — never automatically inserted into the factual knowledge graph.'
                          : 'Indexed relationship reference.'}
                      </div>
                      <select
                        aria-label="Edit connection type"
                        value={selectedEdge.edge_type}
                        onChange={(e) => {
                          const nextType = e.target.value as CanvasEdgeType;
                          mutateBoardWithHistory((b) => ({
                            ...b,
                            edges: b.edges.map((ed) =>
                              ed.edge_id === selectedEdge.edge_id
                                ? {
                                    ...ed,
                                    edge_type: nextType,
                                    label: EDGE_META[nextType].label,
                                    is_user_created: EDGE_META[nextType].userCreated,
                                  }
                                : ed
                            ),
                          }));
                        }}
                        className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                      >
                        {Object.entries(EDGE_META).map(([k, m]) => (
                          <option key={k} value={k}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={selectedEdge.label}
                        onChange={(e) =>
                          updateBoard(activeBoard.board_id, (b) => ({
                            ...b,
                            edges: b.edges.map((ed) =>
                              ed.edge_id === selectedEdge.edge_id
                                ? { ...ed, label: e.target.value }
                                : ed
                            ),
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                      />
                    </div>
                  ) : selectedGroup ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-mono uppercase text-[#D97757]">
                          Group Settings
                        </span>
                        <button
                          type="button"
                          onClick={handleDeleteSelected}
                          className="px-2 py-1 rounded bg-[#F43F5E]/15 text-[#FDA4AF] text-[11px]"
                        >
                          Remove Group
                        </button>
                      </div>
                      <input
                        type="text"
                        value={selectedGroup.title}
                        onChange={(e) =>
                          updateBoard(activeBoard.board_id, (b) => ({
                            ...b,
                            groups: b.groups.map((g) =>
                              g.group_id === selectedGroup.group_id ? { ...g, title: e.target.value } : g
                            ),
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                      />
                      <select
                        value={selectedGroup.category || ''}
                        onChange={(e) =>
                          updateBoard(activeBoard.board_id, (b) => ({
                            ...b,
                            groups: b.groups.map((g) =>
                              g.group_id === selectedGroup.group_id
                                ? { ...g, category: e.target.value }
                                : g
                            ),
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
                      >
                        <option value="">Custom Category</option>
                        {GROUP_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-2">
                        {GROUP_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() =>
                              updateBoard(activeBoard.board_id, (b) => ({
                                ...b,
                                groups: b.groups.map((g) =>
                                  g.group_id === selectedGroup.group_id ? { ...g, color: c } : g
                                ),
                              }))
                            }
                            style={{ backgroundColor: c }}
                            className={`w-5 h-5 rounded-full border ${
                              selectedGroup.color === c ? 'border-white scale-110' : 'border-transparent'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="text-[11px] uppercase tracking-wider text-[#8C8A82]">
                        Board Settings
                      </div>
                      <input
                        type="text"
                        aria-label="Board title"
                        value={activeBoard.title}
                        onChange={(e) =>
                          updateBoard(activeBoard.board_id, (b) => ({ ...b, title: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12.5px] font-medium"
                      />
                      <textarea
                        rows={3}
                        value={activeBoard.description}
                        onChange={(e) =>
                          updateBoard(activeBoard.board_id, (b) => ({
                            ...b,
                            description: e.target.value,
                          }))
                        }
                        placeholder="Board objective & scope..."
                        className="w-full px-2.5 py-1.5 rounded bg-[#141413] border border-[#343430] text-[11.5px]"
                      />
                      <div className="text-[11px] font-mono text-[#8C8A82] space-y-1 p-2.5 rounded border border-[#343430] bg-[#141413]">
                        <div>Nodes: {activeBoard.nodes.length} · Groups: {activeBoard.groups.length}</div>
                        <div>Edges: {activeBoard.edges.length}</div>
                        <div>Graph rev: {activeBoard.graph_revision || 'local'}</div>
                      </div>
                      {boards.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteBoard(activeBoard.board_id)}
                          className="w-full py-1.5 rounded bg-[#F43F5E]/15 hover:bg-[#F43F5E]/25 text-[#FDA4AF] text-[11.5px]"
                        >
                          Delete This Board (KG Intact)
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}

              {rightTab === 'tasks_journal' && (
                <div className="space-y-4">
                  {/* Board Research Tasks */}
                  <div className="space-y-2">
                    <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                      Board Research Tasks ({boardTasks.length})
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!quickTaskTitle.trim()) return;
                        createTask({
                          title: quickTaskTitle.trim(),
                          associated_board_id: activeBoard.board_id,
                        });
                        setQuickTaskTitle('');
                      }}
                      className="flex gap-1.5"
                    >
                      <input
                        type="text"
                        value={quickTaskTitle}
                        onChange={(e) => setQuickTaskTitle(e.target.value)}
                        placeholder="Add verification task..."
                        className="flex-1 min-w-0 px-2.5 py-1 rounded bg-[#141413] border border-[#343430] text-[11.5px]"
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1 rounded bg-[#D97757] text-[#141413] text-[11px] font-semibold"
                      >
                        Add
                      </button>
                    </form>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {boardTasks.map((t) => (
                        <div
                          key={t.task_id}
                          className="p-2 rounded border border-[#343430] bg-[#141413] flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className={t.status === 'Completed' ? 'line-through text-[#8C8A82]' : 'text-[#E6E4DC]'}>
                            {t.title}
                          </span>
                          <select
                            value={t.status}
                            onChange={(e) => updateTask(t.task_id, { status: e.target.value as any })}
                            className="bg-[#1B1B19] border border-[#343430] rounded px-1 py-0.5 text-[10px]"
                          >
                            <option value="Open">Open</option>
                            <option value="In progress">In progress</option>
                            <option value="Blocked">Blocked</option>
                            <option value="Completed">Completed</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Investigation Journal */}
                  <div className="space-y-2 pt-2 border-t border-[#2E2E2A]">
                    <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                      Investigation Journal ({boardJournal.length})
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!quickJournalNote.trim()) return;
                        addManualJournalNote({
                          scopeId: activeBoard.board_id,
                          summary: quickJournalNote.trim(),
                        });
                        setQuickJournalNote('');
                      }}
                      className="flex gap-1.5"
                    >
                      <input
                        type="text"
                        value={quickJournalNote}
                        onChange={(e) => setQuickJournalNote(e.target.value)}
                        placeholder="Record manual analyst note..."
                        className="flex-1 min-w-0 px-2.5 py-1 rounded bg-[#141413] border border-[#343430] text-[11.5px]"
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1 rounded bg-[#242422] border border-[#343430] text-[11px]"
                      >
                        Log
                      </button>
                    </form>
                    <div className="space-y-1.5 max-h-60 overflow-y-auto">
                      {boardJournal.slice(0, 20).map((j) => (
                        <div
                          key={j.entry_id}
                          className="p-2 rounded border border-[#2C2C28] bg-[#141413] space-y-0.5 text-[10.5px]"
                        >
                          <div className="flex items-center justify-between font-mono text-[9.5px]">
                            <span
                              className={
                                j.kind === 'analyst_note' ? 'text-[#E3B065]' : 'text-[#60A5FA]'
                              }
                            >
                              {j.kind === 'analyst_note' ? 'Analyst Note' : 'System Event'}
                            </span>
                            <span className="text-[#7E7C75]">
                              {new Date(j.timestamp).toLocaleTimeString()}
                            </span>
                          </div>
                          <div className="text-[#E6E4DC]">{j.summary}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {rightTab === 'briefing' && (
                <div className="space-y-3">
                  <div className="text-[10.5px] uppercase tracking-wider font-semibold text-[#8C8A82]">
                    Board Exports &amp; Briefing
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11.5px]">
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `${activeBoard.board_id}.json`,
                          JSON.stringify(activeBoard, null, 2),
                          'application/json'
                        )
                      }
                      className="px-2.5 py-1.5 rounded bg-[#242422] hover:bg-[#30302C] border border-[#343430] flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-[#D97757]" />
                      <span>Export JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(`${activeBoard.board_id}.md`, boardBriefingText, 'text/markdown')
                      }
                      className="px-2.5 py-1.5 rounded bg-[#242422] hover:bg-[#30302C] border border-[#343430] flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#5E9E7C]" />
                      <span>Markdown</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `${activeBoard.board_id}.svg`,
                          buildBoardSvgString(activeBoard),
                          'image/svg+xml'
                        )
                      }
                      className="px-2.5 py-1.5 rounded bg-[#242422] hover:bg-[#30302C] border border-[#343430] flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-[#60A5FA]" />
                      <span>Export SVG</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportPng}
                      className="px-2.5 py-1.5 rounded bg-[#242422] hover:bg-[#30302C] border border-[#343430] flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-[#E3B065]" />
                      <span>Export PNG</span>
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10.5px] uppercase tracking-wider text-[#8C8A82]">
                      Deterministic Briefing Preview
                    </div>
                    <pre className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] text-[10.5px] text-[#D6D4CC] whitespace-pre-wrap max-h-96 overflow-y-auto font-mono leading-relaxed">
                      {boardBriefingText}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Create Board Modal */}
      {newBoardModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Create Investigation Board">
          <form
            onSubmit={handleCreateBoardSubmit}
            className="w-full max-w-lg rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold">Create Investigation Board</h3>
              <button type="button" onClick={() => setNewBoardModalOpen(false)}>
                <X className="w-4 h-4 text-[#8C8A82]" />
              </button>
            </div>
            <div className="space-y-2">
              <label className="text-[11px] uppercase text-[#8C8A82]">Board Title</label>
              <input
                type="text"
                aria-label="Board title input"
                value={newBoardTitle}
                onChange={(e) => setNewBoardTitle(e.target.value)}
                placeholder="e.g., Acquisition & Founder Lineage Analysis"
                className="w-full px-3 py-2 rounded-lg bg-[#141413] border border-[#343430] text-[13px]"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[11px] uppercase text-[#8C8A82]">Description</label>
              <textarea
                rows={2}
                value={newBoardDesc}
                onChange={(e) => setNewBoardDesc(e.target.value)}
                placeholder="Investigation scope and key questions..."
                className="w-full px-3 py-2 rounded-lg bg-[#141413] border border-[#343430] text-[12px]"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[11px] uppercase text-[#8C8A82]">
                Organizational Template (Structure Only)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {CANVAS_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setNewBoardTemplate(tpl.id)}
                    className={`p-2.5 rounded-lg border text-left space-y-0.5 ${
                      newBoardTemplate === tpl.id
                        ? 'border-[#D97757] bg-[#D97757]/12'
                        : 'border-[#343430] bg-[#141413]'
                    }`}
                  >
                    <div className="text-[12px] font-medium text-[#F0EEE6] flex items-center justify-between">
                      <span>{tpl.label}</span>
                      {newBoardTemplate === tpl.id && <Check className="w-3.5 h-3.5 text-[#D97757]" />}
                    </div>
                    <div className="text-[10.5px] text-[#8C8A82] line-clamp-2">{tpl.description}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#2E2E2A]">
              <button
                type="button"
                onClick={() => setNewBoardModalOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-[#343430] text-[12px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-[#D97757] text-[#141413] text-[12px] font-semibold"
              >
                Create Board
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Indexed Knowledge Modal */}
      {addKnowledgeOpen && activeBoard && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Add Knowledge to Canvas">
          <div className="w-full max-w-lg rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-[14.5px] font-semibold">Add Indexed Knowledge to Board</h3>
              <button
                type="button"
                aria-label="Close knowledge modal"
                onClick={() => setAddKnowledgeOpen(false)}
              >
                <X className="w-4 h-4 text-[#8C8A82]" />
              </button>
            </div>
            <div className="flex gap-1.5">
              {(['ENTITY', 'CLAIM', 'DOCUMENT', 'EVIDENCE'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKnowledgeKind(k)}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono ${
                    knowledgeKind === k
                      ? 'bg-[#D97757] text-[#141413] font-semibold'
                      : 'bg-[#141413] border border-[#343430] text-[#A6A59F]'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={knowledgeQuery}
              onChange={(e) => setKnowledgeQuery(e.target.value)}
              placeholder={`Search ${knowledgeKind.toLowerCase()}s...`}
              className="w-full px-3 py-1.5 rounded bg-[#141413] border border-[#343430] text-[12px]"
            />
            <div className="max-h-64 overflow-y-auto space-y-1.5">
              {knowledgeCandidates.map((item: any) => {
                const label =
                  knowledgeKind === 'ENTITY'
                    ? item.canonical_name
                    : knowledgeKind === 'DOCUMENT'
                    ? item.title
                    : knowledgeKind === 'CLAIM'
                    ? `${item.predicate} (${item.subject_id} → ${item.object_id})`
                    : item.quote;
                const refId = item.id;
                return (
                  <button
                    key={refId}
                    type="button"
                    onClick={() => {
                      addItemToBoard(activeBoard.board_id, {
                        nodeType: knowledgeKind,
                        title: String(label).slice(0, 110),
                        subtitle:
                          knowledgeKind === 'ENTITY'
                            ? item.type
                            : knowledgeKind === 'DOCUMENT'
                            ? item.source_type
                            : knowledgeKind === 'EVIDENCE'
                            ? `Doc: ${item.document_id}`
                            : item.temporal_scope || item.polarity,
                        referenceId: refId,
                        entityIds:
                          knowledgeKind === 'ENTITY'
                            ? [refId]
                            : knowledgeKind === 'CLAIM'
                            ? [item.subject_id, item.object_id]
                            : [],
                        claimIds:
                          knowledgeKind === 'CLAIM'
                            ? [refId]
                            : knowledgeKind === 'EVIDENCE'
                            ? [item.claim_id]
                            : [],
                        documentIds:
                          knowledgeKind === 'DOCUMENT'
                            ? [refId]
                            : knowledgeKind === 'EVIDENCE'
                            ? [item.document_id]
                            : [],
                        evidenceIds: knowledgeKind === 'EVIDENCE' ? [refId] : [],
                      });
                      recordJournalEvent({
                        scopeId: activeBoard.board_id,
                        eventType: 'canvas_updated',
                        summary: `Added ${knowledgeKind} "${String(label).slice(0, 48)}" to board`,
                        referencedIds: [refId],
                      });
                    }}
                    className="w-full text-left p-2 rounded border border-[#343430] bg-[#141413] hover:border-[#D97757]/60 text-[12px] flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{label}</span>
                    <span className="text-[10px] font-mono text-[#D97757] shrink-0">+ Add</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Import Canvas JSON Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Import Investigation Board">
          <div className="w-full max-w-lg rounded-xl border border-[#343430] bg-[#1B1B19] p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-[14.5px] font-semibold">Import NOESIS Canvas JSON</h3>
              <button
                type="button"
                onClick={() => {
                  setImportModalOpen(false);
                  setImportResult(null);
                }}
              >
                <X className="w-4 h-4 text-[#8C8A82]" />
              </button>
            </div>
            <p className="text-[11.5px] text-[#A6A59F]">
              Strictly validates schema version, node types, and active graph references without importing unverified items into the knowledge graph.
            </p>
            <input
              type="file"
              aria-label="Upload Canvas JSON file"
              accept=".json,application/json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const txt = await f.text();
                setImportJsonText(txt);
                void handleRunImport(txt);
              }}
              className="text-[11.5px] text-[#E6E4DC]"
            />
            <textarea
              rows={5}
              aria-label="Paste Canvas JSON"
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              placeholder="Or paste exported NOESIS board JSON here..."
              className="w-full px-3 py-2 rounded bg-[#141413] border border-[#343430] text-[11px] font-mono"
            />
            {importResult && (
              <div
                className={`p-3 rounded-lg border text-[11.5px] space-y-1 ${
                  importResult.valid
                    ? 'border-[#34D399]/40 bg-[#34D399]/10 text-[#A7F3D0]'
                    : 'border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[#FDA4AF]'
                }`}
              >
                <div className="font-semibold">
                  {importResult.valid ? 'Board Validated & Imported' : 'Import Validation Rejected'}
                </div>
                {importResult.errors.map((err, i) => (
                  <div key={i}>• {err}</div>
                ))}
                {importResult.warnings.map((w, i) => (
                  <div key={i} className="text-[#FDE68A]">
                    ⚠ {w}
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportModalOpen(false);
                  setImportResult(null);
                }}
                className="px-3 py-1.5 rounded border border-[#343430] text-[12px]"
              >
                Close
              </button>
              <button
                type="button"
                disabled={!importJsonText.trim()}
                onClick={() => void handleRunImport(importJsonText)}
                className="px-3 py-1.5 rounded bg-[#D97757] text-[#141413] text-[12px] font-semibold disabled:opacity-40"
              >
                Validate &amp; Import
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
