import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CanvasAddPayload,
  CanvasBoard,
  CanvasGroup,
  CanvasImportValidationResponse,
  CanvasNode,
  CanvasTemplateId,
  ResearchTask,
  HypothesisRecord,
  UnifiedSavedItem,
  WorkspaceId,
} from '../types';
import { api } from '../services/api';
import {
  createLocalStorageAdapter,
  durableDeleteRecord,
  durableListRecords,
  durableUpsertRecord,
  markUnsaved,
  STORAGE_KEYS,
  STORAGE_SCHEMA_VERSION,
} from '../storage/workspaceStorage';

const boardsStorage = createLocalStorageAdapter<CanvasBoard[]>(STORAGE_KEYS.CANVAS_BOARDS);

export interface CanvasTemplateSpec {
  id: CanvasTemplateId;
  label: string;
  description: string;
  groups: Array<{ title: string; category: string; color: string; x: number; y: number; width: number; height: number }>;
  guideNote: string;
}

export const CANVAS_TEMPLATES: CanvasTemplateSpec[] = [
  {
    id: 'OPEN_INVESTIGATION',
    label: 'Open Investigation',
    description: 'General investigation workspace with evidence, entities, and unresolved questions.',
    groups: [
      { title: 'Key Entities & Organizations', category: 'Organizations', color: '#D99B43', x: 40, y: 40, width: 380, height: 280 },
      { title: 'Supporting Evidence', category: 'Supporting evidence', color: '#5E9E7C', x: 450, y: 40, width: 380, height: 280 },
      { title: 'Unresolved Questions', category: 'Unresolved questions', color: '#D97757', x: 40, y: 350, width: 790, height: 220 },
    ],
    guideNote: 'Organizational template: add entities, verified claims, documents, or questions from NOESIS modules.',
  },
  {
    id: 'CORPORATE_ANALYSIS',
    label: 'Corporate Analysis',
    description: 'Track corporate entities, founders, acquisitions, funding links, and source documentation.',
    groups: [
      { title: 'Organizations & Founders', category: 'Organizations', color: '#D99B43', x: 40, y: 40, width: 420, height: 300 },
      { title: 'Key Individuals', category: 'Key individuals', color: '#6B8AFD', x: 490, y: 40, width: 360, height: 300 },
      { title: 'Primary Filings & Sources', category: 'Documents', color: '#4B93A6', x: 40, y: 370, width: 810, height: 220 },
    ],
    guideNote: 'Corporate analysis structure — no fabricated company claims included.',
  },
  {
    id: 'TECHNOLOGY_RESEARCH',
    label: 'Technology Research',
    description: 'Map systems, technologies, developers, research projects, and technical documentation.',
    groups: [
      { title: 'Technologies & Systems', category: 'Technologies', color: '#5E9E7C', x: 40, y: 40, width: 400, height: 280 },
      { title: 'Developing Organizations & Labs', category: 'Organizations', color: '#D99B43', x: 470, y: 40, width: 400, height: 280 },
      { title: 'Research Timeline & Benchmarks', category: 'Research timeline', color: '#62A4B5', x: 40, y: 350, width: 830, height: 220 },
    ],
    guideNote: 'Technology lineage board structure ready for indexed NOESIS items.',
  },
  {
    id: 'EVIDENCE_COMPARISON',
    label: 'Evidence Comparison',
    description: 'Weigh supporting vs opposing quotations, caveats, and alternative explanations side-by-side.',
    groups: [
      { title: 'Supporting Evidence', category: 'Supporting evidence', color: '#5E9E7C', x: 40, y: 40, width: 400, height: 340 },
      { title: 'Opposing Evidence', category: 'Opposing evidence', color: '#F43F5E', x: 470, y: 40, width: 400, height: 340 },
      { title: 'Alternative Explanations', category: 'Alternative explanations', color: '#A78BFA', x: 40, y: 410, width: 830, height: 200 },
    ],
    guideNote: 'Evidence comparison board — place supporting and opposing quotations into separate containers.',
  },
  {
    id: 'HYPOTHESIS_EVALUATION',
    label: 'Hypothesis Evaluation',
    description: 'Frame proposed conclusions, counterfactual Stress Lab runs, and open research tasks.',
    groups: [
      { title: 'Proposed Hypotheses', category: 'Hypotheses', color: '#D97757', x: 40, y: 40, width: 420, height: 280 },
      { title: 'Counterfactual Experiments', category: 'Experiments', color: '#E3B065', x: 490, y: 40, width: 380, height: 280 },
      { title: 'Evidence & Tasks', category: 'Supporting evidence', color: '#5E9E7C', x: 40, y: 350, width: 830, height: 240 },
    ],
    guideNote: 'Organize proposed hypotheses alongside tested Stress Lab scenarios and follow-up tasks.',
  },
  {
    id: 'CONFLICT_INVESTIGATION',
    label: 'Conflict Investigation',
    description: 'Examine conflicting claims, publication dates, source dependencies, and resolution leads.',
    groups: [
      { title: 'Active Conflicts', category: 'Conflicts', color: '#F43F5E', x: 40, y: 40, width: 400, height: 300 },
      { title: 'Opposing Evidence & Caveats', category: 'Opposing evidence', color: '#E3B065', x: 470, y: 40, width: 400, height: 300 },
      { title: 'Research Timeline & Tasks', category: 'Research timeline', color: '#60A5FA', x: 40, y: 370, width: 830, height: 220 },
    ],
    guideNote: 'Conflict investigation template keeping claims and source timelines separate.',
  },
];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function buildBoardBriefingMarkdown(params: {
  board: CanvasBoard;
  hypotheses?: HypothesisRecord[];
  tasks?: ResearchTask[];
  notes?: string;
}): string {
  const { board, hypotheses = [], tasks = [], notes } = params;
  const userEdges = board.edges.filter((e) => e.is_user_created);
  const indexedEdges = board.edges.filter((e) => !e.is_user_created);

  const lines: string[] = [
    `# Investigation Briefing: ${board.title}`,
    '',
    `- **Board ID:** \`${board.board_id}\``,
    `- **Schema Version:** v${board.schema_version}`,
    `- **Graph Revision:** \`${board.graph_revision || 'unknown'}\``,
    `- **Updated At:** ${board.updated_at}`,
    '',
    '## 1. Investigation Objective',
    board.description || 'No description recorded.',
    '',
    '## 2. Entities & Indexed Claims on Board',
  ];

  const entityNodes = board.nodes.filter((n) => n.node_type === 'ENTITY');
  const claimNodes = board.nodes.filter((n) => n.node_type === 'CLAIM');
  const docNodes = board.nodes.filter((n) => n.node_type === 'DOCUMENT');
  const evNodes = board.nodes.filter((n) => n.node_type === 'EVIDENCE');
  const findingNodes = board.nodes.filter((n) => n.node_type === 'FINDING' || n.node_type === 'DISCOVERY');
  const conflictNodes = board.nodes.filter((n) => n.node_type === 'CONFLICT');
  const expNodes = board.nodes.filter((n) => n.node_type === 'EXPERIMENT');
  const noteNodes = board.nodes.filter((n) => n.node_type === 'ANALYST_NOTE');

  if (entityNodes.length === 0) lines.push('- No entity items placed on board.');
  else entityNodes.forEach((n) => lines.push(`- **${n.title}** (\`${n.reference_id || n.node_id}\`) ${n.subtitle ? `— ${n.subtitle}` : ''}`));

  if (claimNodes.length > 0) {
    lines.push('', '### Indexed Relationships');
    claimNodes.forEach((n) => lines.push(`- ${n.title} (\`${n.reference_id || n.node_id}\`)`));
  }

  lines.push('', '## 3. Key Findings & Discoveries');
  if (findingNodes.length === 0) lines.push('- No findings or discoveries recorded.');
  else findingNodes.forEach((n) => lines.push(`- **${n.title}**: ${n.subtitle || n.notes || 'Referenced item'}`));

  lines.push('', '## 4. Supporting & Contextual Evidence');
  if (evNodes.length === 0 && docNodes.length === 0) {
    lines.push('- No evidence quotations or source documents attached.');
  } else {
    docNodes.forEach((d) => lines.push(`- Document: **${d.title}** (\`${d.reference_id || d.node_id}\`)`));
    evNodes.forEach((ev) => lines.push(`- Quotation: "${ev.title}" ${ev.subtitle ? `(${ev.subtitle})` : ''}`));
  }

  lines.push('', '## 5. Opposing Evidence & Conflicts');
  if (conflictNodes.length === 0) lines.push('- No conflict nodes linked.');
  else conflictNodes.forEach((c) => lines.push(`- Conflict: **${c.title}** — ${c.subtitle || ''}`));

  lines.push('', '## 6. Hypotheses & Completed Experiments');
  if (hypotheses.length === 0) lines.push('- No associated hypotheses.');
  else {
    hypotheses.forEach((h) => {
      lines.push(`- **${h.title}** — Workflow: ${h.status} | Machine Evidence: ${h.machine_status}`);
    });
  }
  if (expNodes.length > 0) {
    expNodes.forEach((ex) => lines.push(`- Stress Lab Experiment: **${ex.title}** — ${ex.subtitle || ''}`));
  }

  lines.push('', '## 7. Connections (Indexed vs Analyst-Proposed)');
  if (indexedEdges.length > 0) {
    lines.push('### Indexed Connections');
    indexedEdges.forEach((e) => lines.push(`- \`[${e.edge_type}]\` ${e.source_node_id} → ${e.target_node_id} (${e.label || e.edge_type})`));
  }
  if (userEdges.length > 0) {
    lines.push('### User-Proposed Connections & Annotations (Not Indexed Facts)');
    userEdges.forEach((e) => lines.push(`- \`[${e.edge_type}]\` ${e.source_node_id} → ${e.target_node_id} (${e.label || e.edge_type})`));
  }
  if (board.edges.length === 0) lines.push('- No connections drawn.');

  lines.push('', '## 8. Research Tasks & Unresolved Questions');
  if (tasks.length === 0) lines.push('- No tasks recorded.');
  else tasks.forEach((t) => lines.push(`- [${t.status}] (${t.priority}) **${t.title}** — ${t.description || ''}`));

  lines.push('', '## 9. Analyst Notes & Limitations');
  noteNodes.forEach((n) => lines.push(`- ${n.title}: ${n.notes || n.subtitle || ''}`));
  if (notes?.trim()) lines.push('', notes.trim());
  lines.push(
    '',
    '- *Epistemic Notice:* User-created canvas nodes, connections, and analyst notes are organizational artifacts and are strictly separate from indexed knowledge graph claims.'
  );

  return lines.join('\n');
}

export function buildCollectionBriefingMarkdown(params: {
  title: string;
  description: string;
  items: UnifiedSavedItem[];
  hypotheses?: HypothesisRecord[];
  tasks?: ResearchTask[];
}): string {
  const { title, description, items, hypotheses = [], tasks = [] } = params;
  const lines: string[] = [
    `# Collection Briefing: ${title}`,
    '',
    description || 'No description provided.',
    '',
    `## Saved Intelligence Items (${items.length})`,
  ];
  if (items.length === 0) lines.push('- No saved items in collection.');
  else {
    items.forEach((item) => {
      lines.push(`- \`[${item.item_type}]\` **${item.title}** (rev \`${item.graph_revision || 'unknown'}\`): ${item.description}`);
      if (item.analyst_notes) lines.push(`  - Note: ${item.analyst_notes}`);
    });
  }
  if (hypotheses.length > 0) {
    lines.push('', `## Associated Hypotheses (${hypotheses.length})`);
    hypotheses.forEach((h) => lines.push(`- **${h.title}**: ${h.machine_status} (Workflow: ${h.status})`));
  }
  if (tasks.length > 0) {
    lines.push('', `## Associated Research Tasks (${tasks.length})`);
    tasks.forEach((t) => lines.push(`- [${t.status}] **${t.title}**`));
  }
  lines.push(
    '',
    '## Limitations',
    '- Generated strictly from locally saved workspace records and indexed references.'
  );
  return lines.join('\n');
}

export function useCanvasBoards(workspaceId: WorkspaceId, currentRevision: string) {
  const [allBoards, setAllBoards] = useState<CanvasBoard[]>(() => boardsStorage.load([]));
  const [storageError, setStorageError] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const dirtyBoardRef = useRef<Map<string, CanvasBoard>>(new Map());

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    durableListRecords(workspaceId, 'canvas_board')
      .then((rows) => {
        if (!active) return;
        const remote = rows.map((r) => ({ ...(r.payload as CanvasBoard), workspace_id: workspaceId }));
        setAllBoards((prev) => {
          const otherWs = prev.filter((b) => b.workspace_id !== workspaceId);
          return [...remote, ...otherWs];
        });
      })
      .catch(() => {
        // Keep local draft fallback if backend offline
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

  const flushDirtyBoard = useCallback(
    (board: CanvasBoard) => {
      markUnsaved();
      dirtyBoardRef.current.set(board.board_id, board);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        const entries = Array.from(dirtyBoardRef.current.values());
        dirtyBoardRef.current.clear();
        entries.forEach((b) => {
          void durableUpsertRecord(
            b.workspace_id,
            'canvas_board',
            b.board_id,
            b.title,
            b,
            b.graph_revision || currentRevision
          );
        });
      }, 280);
    },
    [currentRevision]
  );

  const persistBoards = useCallback((boardsToSave: CanvasBoard[]) => {
    const res = boardsStorage.save(boardsToSave.slice(0, 40));
    setStorageError(res.ok ? null : res.error || 'Failed to persist investigation boards.');
  }, []);

  useEffect(() => {
    persistBoards(allBoards);
  }, [allBoards, persistBoards]);

  const boards = useMemo(
    () =>
      allBoards
        .filter((b) => b.workspace_id === workspaceId)
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()),
    [allBoards, workspaceId]
  );

  const createBoard = useCallback(
    (params: {
      title: string;
      description?: string;
      templateId?: CanvasTemplateId | null;
    }): CanvasBoard => {
      const now = new Date().toISOString();
      const tpl = params.templateId
        ? CANVAS_TEMPLATES.find((t) => t.id === params.templateId)
        : undefined;

      const groups: CanvasGroup[] = (tpl?.groups || []).map((g) => ({
        group_id: makeId('grp'),
        title: g.title,
        category: g.category,
        color: g.color,
        x: g.x,
        y: g.y,
        width: g.width,
        height: g.height,
        collapsed: false,
      }));

      const nodes: CanvasNode[] = tpl
        ? [
            {
              node_id: makeId('node'),
              node_type: 'ANALYST_NOTE',
              title: `${tpl.label} Guide`,
              subtitle: tpl.description,
              entity_ids: [],
              claim_ids: [],
              evidence_ids: [],
              document_ids: [],
              x: 40,
              y: 620,
              width: 320,
              height: 118,
              group_id: null,
              is_user_created: true,
              is_expanded: false,
              notes: tpl.guideNote,
            },
          ]
        : [];

      const board: CanvasBoard = {
        schema_version: STORAGE_SCHEMA_VERSION,
        board_id: makeId('board'),
        workspace_id: workspaceId,
        title: params.title.trim() || 'Untitled Investigation Board',
        description: params.description?.trim() || '',
        template_id: params.templateId ?? null,
        nodes,
        edges: [],
        groups,
        viewport_state: { pan_x: 0, pan_y: 0, zoom: 1 },
        created_at: now,
        updated_at: now,
        graph_revision: currentRevision,
      };

      setAllBoards((prev) => {
        const next = [board, ...prev];
        persistBoards(next);
        return next;
      });
      void durableUpsertRecord(workspaceId, 'canvas_board', board.board_id, board.title, board, currentRevision);
      return board;
    },
    [workspaceId, currentRevision, persistBoards]
  );

  const updateBoard = useCallback(
    (boardId: string, updater: (prev: CanvasBoard) => CanvasBoard) => {
      setAllBoards((prev) =>
        prev.map((b) => {
          if (b.board_id !== boardId) return b;
          const nextBoard = { ...updater(b), updated_at: new Date().toISOString() };
          flushDirtyBoard(nextBoard);
          return nextBoard;
        })
      );
    },
    [flushDirtyBoard]
  );

  const deleteBoard = useCallback(
    (boardId: string) => {
      dirtyBoardRef.current.delete(boardId);
      setAllBoards((prev) => prev.filter((b) => b.board_id !== boardId));
      void durableDeleteRecord(workspaceId, 'canvas_board', boardId);
    },
    [workspaceId]
  );

  const addItemToBoard = useCallback(
    (
      boardId: string,
      payload: CanvasAddPayload,
      position?: { x: number; y: number }
    ): { added: boolean; node: CanvasNode | null; duplicate: boolean } => {
      let result: { added: boolean; node: CanvasNode | null; duplicate: boolean } = {
        added: false,
        node: null,
        duplicate: false,
      };
      setAllBoards((prev) =>
        prev.map((b) => {
          if (b.board_id !== boardId) return b;
          if (
            payload.referenceId &&
            b.nodes.some(
              (n) => n.node_type === payload.nodeType && n.reference_id === payload.referenceId
            )
          ) {
            const existing = b.nodes.find(
              (n) => n.node_type === payload.nodeType && n.reference_id === payload.referenceId
            )!;
            result = { added: false, node: existing, duplicate: true };
            return b;
          }

          const idx = b.nodes.length;
          const col = idx % 3;
          const row = Math.floor(idx / 3);
          const newNode: CanvasNode = {
            node_id: makeId('node'),
            node_type: payload.nodeType,
            title: payload.title,
            subtitle: payload.subtitle ?? null,
            reference_id: payload.referenceId ?? null,
            entity_ids: payload.entityIds || [],
            claim_ids: payload.claimIds || [],
            evidence_ids: payload.evidenceIds || [],
            document_ids: payload.documentIds || [],
            x: position?.x ?? 64 + col * 280,
            y: position?.y ?? 64 + row * 168,
            width: 248,
            height: 136,
            group_id: null,
            is_user_created:
              payload.nodeType === 'ANALYST_NOTE' ||
              payload.nodeType === 'HYPOTHESIS' ||
              payload.nodeType === 'RESEARCH_TASK',
            is_expanded: false,
            notes: payload.notes || '',
            metadata: payload.metadata || {},
          };

          result = { added: true, node: newNode, duplicate: false };
          const updatedBoard = {
            ...b,
            nodes: [...b.nodes, newNode],
            updated_at: new Date().toISOString(),
          };
          flushDirtyBoard(updatedBoard);
          return updatedBoard;
        })
      );
      return result;
    },
    [flushDirtyBoard]
  );

  const importBoardFromJson = useCallback(
    async (rawJsonText: string): Promise<CanvasImportValidationResponse> => {
      if (rawJsonText.length > 5 * 1024 * 1024) {
        return {
          valid: false,
          errors: ['Selected JSON file exceeds the 5 MB safety limit.'],
          warnings: [],
          is_stale_revision: false,
          current_graph_revision: currentRevision,
          unresolved_references: {},
        };
      }
      let validation: CanvasImportValidationResponse;
      try {
        validation = await api.validateCanvasImport(rawJsonText);
      } catch {
        // Local structural fallback validation if backend offline
        try {
          const parsed = JSON.parse(rawJsonText);
          if (!parsed || typeof parsed !== 'object' || parsed.schema_version !== 1 || !parsed.title || !Array.isArray(parsed.nodes)) {
            return {
              valid: false,
              errors: ['Invalid schema_version or required board structure (offline validator).'],
              warnings: [],
              is_stale_revision: false,
              current_graph_revision: currentRevision,
              unresolved_references: {},
            };
          }
          validation = {
            valid: true,
            schema_version: 1,
            board: parsed as CanvasBoard,
            errors: [],
            warnings: ['Validated offline: graph reference integrity checks skipped while backend offline.'],
            is_stale_revision: Boolean(currentRevision && parsed.graph_revision && parsed.graph_revision !== currentRevision),
            current_graph_revision: currentRevision,
            unresolved_references: {},
          };
        } catch (exc: any) {
          return {
            valid: false,
            errors: [`Malformed JSON file: ${exc?.message || 'Parse failed'}`],
            warnings: [],
            is_stale_revision: false,
            current_graph_revision: currentRevision,
            unresolved_references: {},
          };
        }
      }

      if (validation.valid && validation.board) {
        const imported: CanvasBoard = {
          ...validation.board,
          board_id: makeId('board'),
          workspace_id: workspaceId,
          title: `${validation.board.title} (Imported)`,
          updated_at: new Date().toISOString(),
        };
        setAllBoards((prev) => {
          const next = [imported, ...prev];
          persistBoards(next);
          return next;
        });
        void durableUpsertRecord(
          workspaceId,
          'canvas_board',
          imported.board_id,
          imported.title,
          imported,
          currentRevision
        );
        validation.board = imported;
      }
      return validation;
    },
    [workspaceId, currentRevision, persistBoards]
  );

  return {
    boards,
    allBoards,
    storageError,
    createBoard,
    updateBoard,
    deleteBoard,
    addItemToBoard,
    importBoardFromJson,
  };
}
