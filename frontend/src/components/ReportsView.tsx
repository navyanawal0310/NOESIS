import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Compass,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  LayoutGrid,
  Lightbulb,
  Printer,
  Quote,
  ShieldAlert,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { useInvestigationThreads } from '../hooks/useInvestigationThreads';
import { useHypotheses } from '../hooks/useHypotheses';
import { useStressExperiments } from '../hooks/useStressExperiments';
import { useCanvasBoards } from '../hooks/useCanvasBoards';
import { useSavedIntelligence } from '../hooks/useSavedIntelligence';

type ReportSourceKind =
  | 'portfolio'
  | 'finding'
  | 'hypothesis'
  | 'experiment'
  | 'canvas'
  | 'saved_item';

interface ReportCandidate {
  id: string;
  kind: ReportSourceKind;
  title: string;
  subtitle: string;
  updatedAt: string;
  graphRevision: string;
  raw: any;
}

interface CompiledBriefing {
  title: string;
  kindLabel: string;
  generatedAt: string;
  workspaceName: string;
  isDemo: boolean;
  graphRevision: string;
  executiveSummary: string[];
  conclusions: Array<{ label: string; value: string; tone?: 'positive' | 'warning' | 'negative' | 'neutral' }>;
  reasoningPaths: Array<{ pathLabel: string; confidence: number; hops: number; steps: string[] }>;
  evidenceQuotes: Array<{
    stance: 'supporting' | 'opposing' | 'contextual';
    quote: string;
    documentId: string;
    offsets?: string;
    predicate?: string;
  }>;
  contradictions: Array<{ summary: string; detail: string }>;
  limitations: string[];
  sources: Array<{ id: string; title: string; sourceType: string; publicationDate?: string | null }>;
}

export const ReportsView: React.FC = () => {
  const {
    activeWorkspaceId,
    activeWorkspace,
    health,
    entities,
    claims,
    documents,
    evidence,
    savedDiscoveries,
    setActiveTab,
    openDocumentInVault,
  } = useNoesis();

  const currentRev = health?.graph_revision || '';
  const { savedFindings } = useInvestigationThreads(activeWorkspaceId, currentRev);
  const { hypotheses } = useHypotheses(activeWorkspaceId, currentRev);
  const { experiments } = useStressExperiments(activeWorkspaceId, currentRev);
  const { boards } = useCanvasBoards(activeWorkspaceId, currentRev);
  const { items: savedItems } = useSavedIntelligence({
    workspaceId: activeWorkspaceId,
    currentRevision: currentRev,
    savedDiscoveries,
    hypotheses,
    boards,
    entities,
    claims,
    documents,
  });

  const [kindFilter, setKindFilter] = useState<'ALL' | ReportSourceKind>('ALL');
  const [selectedId, setSelectedId] = useState<string>('portfolio');
  const [copied, setCopied] = useState(false);

  const candidates = useMemo<ReportCandidate[]>(() => {
    const out: ReportCandidate[] = [
      {
        id: 'portfolio',
        kind: 'portfolio',
        title: `Workspace Briefing: ${activeWorkspace?.name || activeWorkspaceId}`,
        subtitle: `${documents.length} sources · ${savedFindings.length + hypotheses.length + experiments.length + boards.length} saved artifacts`,
        updatedAt: activeWorkspace?.updated_at || new Date().toISOString(),
        graphRevision: currentRev,
        raw: null,
      },
    ];

    savedFindings.forEach((f) => {
      out.push({
        id: `finding:${f.id}`,
        kind: 'finding',
        title: f.title,
        subtitle: `Investigation Finding · ${f.hopCount} hop(s)`,
        updatedAt: f.createdAt,
        graphRevision: f.graphRevisionAtSave || '',
        raw: f,
      });
    });

    hypotheses.forEach((h) => {
      out.push({
        id: `hypothesis:${h.hypothesis_id}`,
        kind: 'hypothesis',
        title: h.title,
        subtitle: `Hypothesis · ${h.machine_status}`,
        updatedAt: h.updated_at,
        graphRevision: h.graph_revision || '',
        raw: h,
      });
    });

    experiments.forEach((exp) => {
      const scenList = exp.scenarios || [];
      const latest: any = scenList[scenList.length - 1];
      const outCat =
        latest?.result?.conclusion_comparison?.outcome_category ||
        latest?.response?.conclusion_comparison?.outcome_category;
      out.push({
        id: `experiment:${exp.experimentId}`,
        kind: 'experiment',
        title: exp.title || 'Untitled Experiment',
        subtitle: `Stress Lab · ${outCat || `${scenList.length} scenario(s)`}`,
        updatedAt: exp.lastModifiedAt || exp.createdAt || new Date().toISOString(),
        graphRevision: exp.graphRevision || '',
        raw: exp,
      });
    });

    boards.forEach((b) => {
      const nodesLen = (b.nodes || []).length;
      out.push({
        id: `canvas:${b.board_id}`,
        kind: 'canvas',
        title: b.title || 'Untitled Board',
        subtitle: `Investigation Canvas · ${nodesLen} nodes`,
        updatedAt: b.updated_at || b.created_at || new Date().toISOString(),
        graphRevision: b.graph_revision || '',
        raw: b,
      });
    });

    savedItems
      .filter((s) => !['finding', 'hypothesis', 'experiment', 'canvas'].includes(s.item_type))
      .forEach((s) => {
        out.push({
          id: `saved:${s.item_id}`,
          kind: 'saved_item',
          title: s.title,
          subtitle: `Saved ${s.origin_module}`,
          updatedAt: s.updated_at,
          graphRevision: s.graph_revision || '',
          raw: s,
        });
      });

    return out;
  }, [
    activeWorkspace,
    activeWorkspaceId,
    documents.length,
    savedFindings,
    hypotheses,
    experiments,
    boards,
    savedItems,
    currentRev,
  ]);

  const filteredCandidates = useMemo(
    () =>
      candidates.filter((c) => kindFilter === 'ALL' || c.kind === kindFilter || c.id === 'portfolio'),
    [candidates, kindFilter]
  );

  const selectedCandidate =
    candidates.find((c) => c.id === selectedId) || candidates[0];

  const docById = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);
  const evById = useMemo(() => new Map(evidence.map((e) => [e.id, e])), [evidence]);
  const entById = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  const compiled = useMemo<CompiledBriefing>(() => {
    const isDemo = Boolean(activeWorkspace?.is_demo || health?.is_seeded_demo);
    const wsName = activeWorkspace?.name || activeWorkspaceId;
    const baseLimitations = [
      isDemo
        ? 'Demonstration Notice: This report is generated from the isolated curated synthetic benchmark corpus (DOC_001–DOC_015), not real-world uploaded sources.'
        : 'Workspace Provenance: Findings reflect only documents indexed inside this user workspace.',
      'Epistemic Boundary: Quotations confirm lexical presence in source text and paths depend on indexed claims; unindexed relationships indicate absence in the graph, not proof of absence in reality.',
    ];

    const addDocRef = (
      set: Map<string, { id: string; title: string; sourceType: string; publicationDate?: string | null }>,
      docId: string
    ) => {
      if (!docId || set.has(docId)) return;
      const found = docById.get(docId);
      set.set(docId, {
        id: docId,
        title: found?.title || docId,
        sourceType: found?.source_type || 'unknown',
        publicationDate: found?.publication_date,
      });
    };

    const docRefs = new Map<string, { id: string; title: string; sourceType: string; publicationDate?: string | null }>();

    if (selectedCandidate.kind === 'finding' && selectedCandidate.raw) {
      const f = selectedCandidate.raw;
      (f.supportingDocumentIds || []).forEach((id: string) => addDocRef(docRefs, id));
      (f.opposingDocumentIds || []).forEach((id: string) => addDocRef(docRefs, id));

      const evQuotes: CompiledBriefing['evidenceQuotes'] = [];
      (f.evidenceIds || []).forEach((eid: string) => {
        const ev = evById.get(eid);
        if (!ev) return;
        addDocRef(docRefs, ev.document_id);
        evQuotes.push({
          stance: (f.opposingDocumentIds || []).includes(ev.document_id) ? 'opposing' : 'supporting',
          quote: ev.quote,
          documentId: ev.document_id,
          offsets: `${ev.char_offset_start}–${ev.char_offset_end}`,
        });
      });
      if (evQuotes.length === 0) {
        (f.pathsDetail || []).forEach((p: any) =>
          (p.segments || []).forEach((s: any) =>
            (s.evidence_quotes || []).forEach((q: string, idx: number) =>
              evQuotes.push({
                stance: 'supporting',
                quote: q,
                documentId: s.document_ids?.[idx] || s.document_ids?.[0] || 'unknown',
                predicate: s.predicate,
              })
            )
          )
        );
      }

      return {
        title: f.title,
        kindLabel: 'Investigation Finding Report',
        generatedAt: new Date().toISOString(),
        workspaceName: wsName,
        isDemo,
        graphRevision: f.graphRevisionAtSave || currentRev,
        executiveSummary: [
          `Question investigated: "${f.question}"`,
          f.answerSummary || 'No summary text recorded.',
        ],
        conclusions: [
          { label: 'Machine Status', value: f.status, tone: f.status === 'success' ? 'positive' : 'warning' },
          { label: 'Confidence', value: `${Math.round((f.confidence || 0) * 100)}%`, tone: 'neutral' },
          { label: 'Traversal Depth', value: `${f.hopCount} hop(s)`, tone: 'neutral' },
          {
            label: 'Terminal Entities',
            value: (f.terminalEntities || []).join(', ') || 'None recorded',
            tone: 'neutral',
          },
        ],
        reasoningPaths: (f.pathsDetail || []).map((p: any, idx: number) => ({
          pathLabel: `Path ${idx + 1} → ${p.terminal_entity_name}`,
          confidence: p.path_confidence,
          hops: p.hop_count,
          steps: (p.segments || []).map(
            (s: any) =>
              `${s.from_entity_name} —[${s.predicate}${s.temporal_scope ? ` @ ${s.temporal_scope}` : ''}]→ ${s.to_entity_name}`
          ),
        })),
        evidenceQuotes: evQuotes,
        contradictions: f.hasContradictions
          ? [
              {
                summary: 'Conflicting evidence present along reasoning path',
                detail: 'At least one traversed claim participates in a detected contradiction pair in the active graph.',
              },
            ]
          : [],
        limitations: baseLimitations,
        sources: Array.from(docRefs.values()),
      };
    }

    if (selectedCandidate.kind === 'hypothesis' && selectedCandidate.raw) {
      const h = selectedCandidate.raw;
      const evRes = h.evaluation_result;
      const evQuotes: CompiledBriefing['evidenceQuotes'] = [];
      (evRes?.supporting_evidence || []).forEach((e: any) => {
        addDocRef(docRefs, e.document_id);
        evQuotes.push({ stance: 'supporting', quote: e.quote, documentId: e.document_id });
      });
      (evRes?.opposing_evidence || []).forEach((e: any) => {
        addDocRef(docRefs, e.document_id);
        evQuotes.push({ stance: 'opposing', quote: e.quote, documentId: e.document_id });
      });

      return {
        title: h.title,
        kindLabel: 'Hypothesis Evaluation Report',
        generatedAt: new Date().toISOString(),
        workspaceName: wsName,
        isDemo,
        graphRevision: h.graph_revision || currentRev,
        executiveSummary: [
          h.description || 'Structured analyst hypothesis evaluated deterministically against indexed knowledge.',
          `Workflow state (${h.status}) is strictly separated from machine evidence status (${h.machine_status}).`,
          ...(h.analyst_notes ? [`Analyst Notes: ${h.analyst_notes}`] : []),
        ],
        conclusions: [
          { label: 'Machine Evidence Status', value: h.machine_status, tone: 'neutral' },
          { label: 'Analyst Workflow Status', value: h.status, tone: 'neutral' },
          { label: 'Supporting Quotations', value: `${evRes?.supporting_evidence?.length ?? (h.supporting_evidence_ids || []).length}`, tone: 'positive' },
          { label: 'Opposing Quotations', value: `${evRes?.opposing_evidence?.length ?? (h.opposing_evidence_ids || []).length}`, tone: (h.opposing_evidence_ids || []).length > 0 ? 'warning' : 'neutral' },
        ],
        reasoningPaths: (evRes?.reasoning_paths || []).map((p: any, idx: number) => ({
          pathLabel: `Path ${idx + 1} → ${p.terminal_entity_name || ''}`,
          confidence: p.path_confidence ?? 0,
          hops: p.hop_count ?? (p.segments?.length || 1),
          steps: (p.segments || []).map(
            (s: any) => `${s.from_entity_name} —[${s.predicate}]→ ${s.to_entity_name}`
          ),
        })),
        evidenceQuotes: evQuotes,
        contradictions: (evRes?.conflicting_evidence || []).map((c: any) => ({
          summary: 'Contradictory Evidence Detected',
          detail: JSON.stringify(c),
        })),
        limitations: [
          ...(evRes?.knowledge_gaps || []),
          ...baseLimitations,
        ],
        sources: Array.from(docRefs.values()),
      };
    }

    if (selectedCandidate.kind === 'experiment' && selectedCandidate.raw) {
      const exp = selectedCandidate.raw;
      const scenList = exp.scenarios || [];
      const latestScenario: any = scenList[scenList.length - 1];
      const res = latestScenario?.result || latestScenario?.response;
      const cmp = res?.conclusion_comparison;
      const rob = res?.robustness_assessment;

      const evQuotes: CompiledBriefing['evidenceQuotes'] = [];
      (res?.sources || []).forEach((src: any) => {
        addDocRef(docRefs, src.document_id);
        (src.supporting_quotes || []).forEach((q: any) => {
          evQuotes.push({
            stance: src.is_excluded ? 'opposing' : 'supporting',
            quote: `${src.is_excluded ? '[EXCLUDED SOURCE] ' : ''}${q.quote}`,
            documentId: src.document_id,
            offsets: `${q.char_offset_start}–${q.char_offset_end}`,
            predicate: q.predicate,
          });
        });
      });

      return {
        title: exp.title,
        kindLabel: 'Counterfactual Stress Lab Report',
        generatedAt: new Date().toISOString(),
        workspaceName: wsName,
        isDemo,
        graphRevision: res?.graph_revision || exp.graphRevision || currentRev,
        executiveSummary: [
          `Base Question: "${exp.originalQuestion}"`,
          cmp?.epistemic_note || 'Counterfactual ablation evaluates surviving paths when selected sources are hidden without deleting stored knowledge.',
          ...(exp.notes ? [`Analyst Notes: ${exp.notes}`] : []),
        ],
        conclusions: cmp
          ? [
              { label: 'Outcome Classification', value: cmp.outcome_category || 'unknown', tone: (cmp.outcome_category || '').includes('collapsed') ? 'negative' : 'positive' },
              { label: 'Baseline Answer(s)', value: (cmp.original_answers || []).join(', ') || 'None', tone: 'neutral' },
              { label: 'Modified Answer(s)', value: (cmp.modified_answers || []).join(', ') || 'None supported', tone: 'neutral' },
              { label: 'Surviving Paths', value: `${cmp.remaining_paths_count} / ${cmp.original_paths_count}`, tone: 'neutral' },
              ...(rob ? [{ label: 'Robustness', value: `${rob.readability_label} (${rob.evidence_survival_numerator}/${rob.evidence_survival_denominator} survived)`, tone: 'neutral' as const }] : []),
            ]
          : [],
        reasoningPaths: (res?.surviving_paths || []).map((p: any, idx: number) => ({
          pathLabel: `Surviving Path ${idx + 1} → ${p.terminal_entity_name || ''}`,
          confidence: p.path_confidence ?? 0,
          hops: p.hop_count ?? 1,
          steps: (p.segments || []).map(
            (s: any) => `${s.from_entity_name} —[${s.predicate}]→ ${s.to_entity_name}`
          ),
        })),
        evidenceQuotes: evQuotes,
        contradictions: (res?.critical_sources_detail || []).map((cs: any) => ({
          summary: `Critical Dependency: ${cs.title} (${cs.document_id})`,
          detail: cs.explanation,
        })),
        limitations: [
          ...(res?.source_dependency_summary?.heuristic_disclaimer ? [res.source_dependency_summary.heuristic_disclaimer] : []),
          ...baseLimitations,
        ],
        sources: Array.from(docRefs.values()),
      };
    }

    if (selectedCandidate.kind === 'canvas' && selectedCandidate.raw) {
      const b = selectedCandidate.raw;
      (b.nodes || []).forEach((n: any) => {
        (n.document_ids || []).forEach((did: string) => addDocRef(docRefs, did));
      });
      const evQuotes: CompiledBriefing['evidenceQuotes'] = [];
      (b.nodes || []).forEach((n: any) => {
        (n.evidence_ids || []).forEach((eid: string) => {
          const ev = evById.get(eid);
          if (ev) {
            addDocRef(docRefs, ev.document_id);
            evQuotes.push({
              stance: 'supporting',
              quote: ev.quote,
              documentId: ev.document_id,
              offsets: `${ev.char_offset_start}–${ev.char_offset_end}`,
            });
          }
        });
      });

      const bNodes = b.nodes || [];
      const bGroups = b.groups || [];
      const bEdges = b.edges || [];
      return {
        title: b.title || 'Untitled Canvas',
        kindLabel: 'Investigation Canvas Briefing',
        generatedAt: new Date().toISOString(),
        workspaceName: wsName,
        isDemo,
        graphRevision: b.graph_revision || currentRev,
        executiveSummary: [
          b.description || 'Structured investigation canvas briefing.',
          `Contains ${bNodes.length} placed card(s), ${bGroups.length} thematic group(s), and ${bEdges.filter((e: any) => e.is_user_created).length} analyst-proposed link(s).`,
        ],
        conclusions: [
          { label: 'Indexed Reference Cards', value: `${bNodes.filter((n: any) => !n.is_user_created).length}`, tone: 'neutral' },
          { label: 'Analyst Note / Hypothesis Cards', value: `${bNodes.filter((n: any) => n.is_user_created).length}`, tone: 'neutral' },
          { label: 'User-Proposed Connections', value: `${bEdges.filter((e: any) => e.is_user_created).length}`, tone: 'warning' },
        ],
        reasoningPaths: [],
        evidenceQuotes: evQuotes,
        contradictions: [],
        limitations: [
          'Analyst Canvas Separation: User-created cards, freeform connections, and organizational notes do not enter the verified knowledge graph.',
          ...baseLimitations,
        ],
        sources: Array.from(docRefs.values()),
      };
    }

    if (selectedCandidate.kind === 'saved_item' && selectedCandidate.raw) {
      const item = selectedCandidate.raw;
      (item.referenced_document_ids || []).forEach((id: string) => addDocRef(docRefs, id));
      const evQuotes: CompiledBriefing['evidenceQuotes'] = (item.referenced_evidence_ids || [])
        .map((eid: string) => evById.get(eid))
        .filter(Boolean)
        .map((ev: any) => {
          addDocRef(docRefs, ev.document_id);
          return {
            stance: 'supporting' as const,
            quote: ev.quote,
            documentId: ev.document_id,
            offsets: `${ev.char_offset_start}–${ev.char_offset_end}`,
          };
        });

      return {
        title: item.title,
        kindLabel: `Saved ${item.origin_module} Briefing`,
        generatedAt: new Date().toISOString(),
        workspaceName: wsName,
        isDemo,
        graphRevision: item.graph_revision || currentRev,
        executiveSummary: [
          item.description || 'Saved intelligence artifact.',
          ...(item.analyst_notes ? [`Analyst Notes: ${item.analyst_notes}`] : []),
        ],
        conclusions: [
          { label: 'Origin Module', value: item.origin_module, tone: 'neutral' },
          { label: 'Tags', value: (item.tags || []).join(', ') || 'None', tone: 'neutral' },
        ],
        reasoningPaths: [],
        evidenceQuotes: evQuotes,
        contradictions: [],
        limitations: baseLimitations,
        sources: Array.from(docRefs.values()),
      };
    }

    // Default: Full Workspace Portfolio Report compiled strictly from actual workspace state
    documents.forEach((d) => addDocRef(docRefs, d.id));
    const portfolioContras = claims
      .filter((c) => (c.contradiction_ids || []).length > 0)
      .slice(0, 6)
      .map((c) => {
        const sName = entById.get(c.subject_id)?.canonical_name || c.subject_id;
        const oName = entById.get(c.object_id)?.canonical_name || c.object_id;
        return {
          summary: `${sName} —[${c.predicate}]→ ${oName} (${c.polarity})`,
          detail: `Temporal scope: ${c.temporal_scope || 'unspecified'} · Linked to ${c.contradiction_ids.length} conflicting assertion(s).`,
        };
      });

    const sampleEvidence: CompiledBriefing['evidenceQuotes'] = evidence.slice(0, 8).map((ev) => ({
      stance: 'supporting',
      quote: ev.quote,
      documentId: ev.document_id,
      offsets: `${ev.char_offset_start}–${ev.char_offset_end}`,
    }));

    return {
      title: `Intelligence Briefing: ${wsName}`,
      kindLabel: 'Consolidated Workspace Portfolio Report',
      generatedAt: new Date().toISOString(),
      workspaceName: wsName,
      isDemo,
      graphRevision: currentRev,
      executiveSummary: [
        `Workspace "${wsName}" contains ${documents.length} source document(s), ${entities.length} canonical entities, ${claims.length} verified claim(s), and ${evidence.length} exact verbatim quotation record(s).`,
        `Analyst workspace artifacts stored: ${savedFindings.length} saved investigation finding(s), ${hypotheses.length} structured hypothesis/hypotheses, ${experiments.length} Stress Lab experiment(s), and ${boards.length} Investigation Canvas board(s).`,
      ],
      conclusions: [
        { label: 'Indexed Entities', value: String(entities.length), tone: 'neutral' },
        { label: 'Verified Claims', value: String(claims.length), tone: 'positive' },
        { label: 'Verbatim Evidence Quotes', value: String(evidence.length), tone: 'neutral' },
        {
          label: 'Active Contradictions',
          value: String(health?.total_contradictions ?? Math.floor(portfolioContras.length / 2)),
          tone: portfolioContras.length > 0 ? 'warning' : 'neutral',
        },
      ],
      reasoningPaths: savedFindings.slice(0, 3).flatMap((f) =>
        (f.pathsDetail || []).slice(0, 1).map((p: any) => ({
          pathLabel: `${f.title} → ${p.terminal_entity_name}`,
          confidence: p.path_confidence,
          hops: p.hop_count,
          steps: (p.segments || []).map(
            (s: any) => `${s.from_entity_name} —[${s.predicate}]→ ${s.to_entity_name}`
          ),
        }))
      ),
      evidenceQuotes: sampleEvidence,
      contradictions: portfolioContras,
      limitations: baseLimitations,
      sources: Array.from(docRefs.values()),
    };
  }, [
    selectedCandidate,
    activeWorkspace,
    activeWorkspaceId,
    health,
    currentRev,
    documents,
    entities,
    claims,
    evidence,
    savedFindings,
    hypotheses,
    experiments,
    boards,
    docById,
    evById,
    entById,
  ]);

  const markdownReport = useMemo(() => {
    const lines: string[] = [
      `# ${compiled.title}`,
      '',
      `- **Report Type:** ${compiled.kindLabel}`,
      `- **Workspace:** ${compiled.workspaceName} (${compiled.isDemo ? 'Synthetic Demonstration Corpus' : 'User Workspace'})`,
      `- **Graph Revision:** \`${compiled.graphRevision || 'unindexed'}\``,
      `- **Generated At:** ${compiled.generatedAt}`,
      '',
      '## Executive Summary',
      ...compiled.executiveSummary.map((p) => `- ${p}`),
      '',
      '## Conclusions & Metrics',
      ...compiled.conclusions.map((c) => `- **${c.label}:** ${c.value}`),
    ];

    if (compiled.reasoningPaths.length > 0) {
      lines.push('', '## Reasoning Paths');
      compiled.reasoningPaths.forEach((rp) => {
        lines.push(`### ${rp.pathLabel} (${rp.hops} hop(s), confidence ${Math.round(rp.confidence * 100)}%)`);
        rp.steps.forEach((s) => lines.push(`- ${s}`));
      });
    }

    lines.push('', '## Supporting & Opposing Evidence');
    if (compiled.evidenceQuotes.length === 0) {
      lines.push('- No verbatim quotations attached.');
    } else {
      compiled.evidenceQuotes.forEach((ev) => {
        lines.push(
          `- [${ev.stance.toUpperCase()}] "${ev.quote}" — Source \`${ev.documentId}\`${ev.offsets ? ` (chars ${ev.offsets})` : ''}`
        );
      });
    }

    if (compiled.contradictions.length > 0) {
      lines.push('', '## Detected Contradictions & Dependencies');
      compiled.contradictions.forEach((c) => lines.push(`- **${c.summary}:** ${c.detail}`));
    }

    lines.push('', '## Source References');
    if (compiled.sources.length === 0) {
      lines.push('- No source documents linked.');
    } else {
      compiled.sources.forEach((s) =>
        lines.push(`- **${s.title}** (\`${s.id}\`, ${s.sourceType}${s.publicationDate ? `, ${s.publicationDate}` : ''})`)
      );
    }

    lines.push('', '## Limitations & Epistemic Notice', ...compiled.limitations.map((l) => `- ${l}`));
    return lines.join('\n');
  }, [compiled]);

  const downloadFile = (content: string, ext: 'md' | 'json', mime: string) => {
    const slug = compiled.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'noesis-report';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full flex flex-col lg:flex-row bg-[#141413] text-[#F0EEE6] overflow-hidden">
      {/* Left Rail: Stored Report Sources (Hidden on Print) */}
      <aside className="noesis-no-print w-full lg:w-[320px] xl:w-[350px] border-b lg:border-b-0 lg:border-r border-[#343430] bg-[#1B1B19] flex flex-col flex-shrink-0 max-h-[42vh] lg:max-h-full">
        <div className="p-4 border-b border-[#343430] space-y-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F0EEE6] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#D97757]" />
              Report Sources
            </h2>
            <p className="text-[11.5px] text-[#7E7C75] mt-0.5">
              Compile verifiable briefings strictly from persisted workspace findings.
            </p>
          </div>

          <div className="flex flex-wrap gap-1">
            {(
              [
                ['ALL', 'All'],
                ['finding', 'Findings'],
                ['hypothesis', 'Hypotheses'],
                ['experiment', 'Stress'],
                ['canvas', 'Canvas'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                  kindFilter === k
                    ? 'bg-[#D97757]/15 border-[#D97757]/50 text-[#F0EEE6]'
                    : 'bg-[#141413] border-[#343430] text-[#B0AEA6] hover:text-[#F0EEE6]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {filteredCandidates.map((c) => {
            const active = c.id === selectedCandidate.id;
            const icon =
              c.kind === 'finding' ? (
                <Compass className="w-3.5 h-3.5 text-[#D97757]" />
              ) : c.kind === 'hypothesis' ? (
                <Lightbulb className="w-3.5 h-3.5 text-[#E3B065]" />
              ) : c.kind === 'experiment' ? (
                <FlaskConical className="w-3.5 h-3.5 text-[#4B93A6]" />
              ) : c.kind === 'canvas' ? (
                <LayoutGrid className="w-3.5 h-3.5 text-[#5E9E7C]" />
              ) : (
                <BookOpen className="w-3.5 h-3.5 text-[#D97757]" />
              );
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                  active
                    ? 'bg-[#242422] border-[#D97757]/60 text-[#F0EEE6]'
                    : 'bg-[#141413] border-[#343430] hover:border-[#494842] text-[#B0AEA6]'
                }`}
              >
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 flex-shrink-0">{icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-[#F0EEE6] truncate">
                      {c.title}
                    </div>
                    <div className="text-[11px] text-[#7E7C75] truncate mt-0.5">{c.subtitle}</div>
                  </div>
                </div>
              </button>
            );
          })}

          {candidates.length <= 1 && documents.length === 0 && (
            <div className="p-3 rounded-lg border border-dashed border-[#343430] text-[11.5px] text-[#7E7C75] space-y-2 mt-2">
              <p>No saved findings, hypotheses, experiments, or documents in this workspace yet.</p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('investigation')}
                  className="px-2 py-1 rounded bg-[#242422] border border-[#343430] text-[#F0EEE6] text-[11px]"
                >
                  Open Investigation
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('stress')}
                  className="px-2 py-1 rounded bg-[#242422] border border-[#343430] text-[#F0EEE6] text-[11px]"
                >
                  Open Stress Lab
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Document Pane */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Export Action Header */}
        <div className="noesis-no-print px-5 py-3 border-b border-[#343430] bg-[#1B1B19] flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-2 text-[12px] text-[#B0AEA6]">
            <span>{compiled.kindLabel}</span>
            <span className="text-[#343430]">·</span>
            <span
              className={`px-2 py-0.5 rounded text-[10.5px] border ${
                compiled.isDemo
                  ? 'border-[#D97757]/40 bg-[#D97757]/12 text-[#E08A6C]'
                  : 'border-[#5E9E7C]/40 bg-[#5E9E7C]/12 text-[#7BC29A]'
              }`}
            >
              {compiled.isDemo ? 'Synthetic Demo Data' : 'Verified Workspace Data'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(markdownReport);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#494842] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#5E9E7C]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Markdown'}</span>
            </button>
            <button
              type="button"
              onClick={() => downloadFile(markdownReport, 'md', 'text/markdown;charset=utf-8')}
              className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#D97757]" />
              <span>Export Markdown</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadFile(
                  JSON.stringify({ compiled, raw: selectedCandidate.raw }, null, 2),
                  'json',
                  'application/json'
                )
              }
              className="px-2.5 py-1.5 rounded-md bg-[#242422] border border-[#343430] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-md bg-[#D97757] hover:bg-[#E08A6C] text-[#141413] font-medium text-[12px] flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / PDF</span>
            </button>
          </div>
        </div>

        {/* Report Body */}
        <div className="flex-1 overflow-y-auto p-6 lg:p-10">
          <article className="noesis-printable-report max-w-4xl mx-auto rounded-xl border border-[#343430] bg-[#1B1B19] p-6 lg:p-8 space-y-7">
            <header className="border-b border-[#343430] pb-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#7E7C75]">
                <span>{compiled.kindLabel.toUpperCase()}</span>
                <span>REV: {compiled.graphRevision || 'UNINDEXED'}</span>
              </div>
              <h1 className="text-[22px] lg:text-[26px] font-semibold text-[#F0EEE6] tracking-tight">
                {compiled.title}
              </h1>
              <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#B0AEA6]">
                <span>Workspace: {compiled.workspaceName}</span>
                <span>·</span>
                <span>Generated {new Date(compiled.generatedAt).toLocaleString()}</span>
              </div>
            </header>

            <section className="space-y-2.5">
              <h2 className="text-[14px] font-semibold uppercase tracking-wider text-[#B0AEA6]">
                1. Executive Summary
              </h2>
              <div className="space-y-2 text-[13.5px] text-[#F0EEE6] leading-relaxed">
                {compiled.executiveSummary.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-[14px] font-semibold uppercase tracking-wider text-[#B0AEA6]">
                2. Conclusions &amp; Verified Metrics
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {compiled.conclusions.map((c) => (
                  <div
                    key={c.label}
                    className="p-3 rounded-lg border border-[#343430] bg-[#141413] space-y-1"
                  >
                    <div className="text-[11px] text-[#7E7C75]">{c.label}</div>
                    <div
                      className={`text-[13.5px] font-medium ${
                        c.tone === 'positive'
                          ? 'text-[#7BC29A]'
                          : c.tone === 'warning'
                          ? 'text-[#E3B065]'
                          : c.tone === 'negative'
                          ? 'text-[#E58A78]'
                          : 'text-[#F0EEE6]'
                      }`}
                    >
                      {c.value}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {compiled.reasoningPaths.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-[14px] font-semibold uppercase tracking-wider text-[#B0AEA6]">
                  3. Verified Reasoning Paths
                </h2>
                <div className="space-y-2.5">
                  {compiled.reasoningPaths.map((rp, i) => (
                    <div key={i} className="p-3.5 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5">
                      <div className="flex items-center justify-between text-[12.5px] font-medium text-[#F0EEE6]">
                        <span>{rp.pathLabel}</span>
                        <span className="font-mono text-[11px] text-[#D97757]">
                          {rp.hops} hop(s) · {Math.round(rp.confidence * 100)}%
                        </span>
                      </div>
                      <ul className="space-y-1 text-[12.5px] font-mono text-[#B0AEA6]">
                        {rp.steps.map((s, si) => (
                          <li key={si}>• {s}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-3">
              <h2 className="text-[14px] font-semibold uppercase tracking-wider text-[#B0AEA6] flex items-center gap-2">
                <Quote className="w-3.5 h-3.5 text-[#D97757]" />
                Original Verbatim Evidence ({compiled.evidenceQuotes.length})
              </h2>
              {compiled.evidenceQuotes.length === 0 ? (
                <p className="text-[12.5px] text-[#7E7C75]">No verbatim quotations linked to this artifact.</p>
              ) : (
                <div className="space-y-2">
                  {compiled.evidenceQuotes.map((ev, i) => (
                    <blockquote
                      key={i}
                      className={`p-3 rounded-lg border bg-[#141413] space-y-1 ${
                        ev.stance === 'opposing'
                          ? 'border-[#D96B57]/40'
                          : 'border-[#5E9E7C]/35'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                        <span className={ev.stance === 'opposing' ? 'text-[#E58A78]' : 'text-[#7BC29A]'}>
                          {ev.stance.toUpperCase()} {ev.predicate ? `· ${ev.predicate}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => openDocumentInVault(ev.documentId)}
                          className="text-[#D97757] hover:underline noesis-no-print"
                        >
                          {ev.documentId}
                          {ev.offsets ? ` (chars ${ev.offsets})` : ''}
                        </button>
                      </div>
                      <p className="text-[12.5px] text-[#F0EEE6] italic">&ldquo;{ev.quote}&rdquo;</p>
                    </blockquote>
                  ))}
                </div>
              )}
            </section>

            {compiled.contradictions.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-[14px] font-semibold uppercase tracking-wider text-[#B0AEA6] flex items-center gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#D96B57]" />
                  Contradictions &amp; Critical Dependencies
                </h2>
                <div className="space-y-2">
                  {compiled.contradictions.map((c, i) => (
                    <div key={i} className="p-3 rounded-lg border border-[#D96B57]/40 bg-[#D96B57]/8 text-[12.5px]">
                      <div className="font-medium text-[#F0EEE6]">{c.summary}</div>
                      <div className="text-[#B0AEA6] mt-0.5">{c.detail}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-2.5">
              <h2 className="text-[14px] font-semibold uppercase tracking-wider text-[#B0AEA6] flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-[#D97757]" />
                Source References ({compiled.sources.length})
              </h2>
              {compiled.sources.length === 0 ? (
                <p className="text-[12.5px] text-[#7E7C75]">No documents referenced.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {compiled.sources.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => openDocumentInVault(s.id)}
                      className="p-2.5 rounded-lg border border-[#343430] bg-[#141413] hover:border-[#D97757]/50 text-left"
                    >
                      <div className="text-[12.5px] font-medium text-[#F0EEE6] truncate">{s.title}</div>
                      <div className="text-[11px] font-mono text-[#7E7C75]">
                        {s.id} · {s.sourceType}
                        {s.publicationDate ? ` · ${s.publicationDate}` : ''}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <footer className="p-4 rounded-lg border border-[#343430] bg-[#141413] space-y-1.5 text-[12px] text-[#B0AEA6]">
              <div className="font-medium text-[#E3B065] flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Limitations &amp; Epistemic Boundaries
              </div>
              <ul className="space-y-1 list-disc pl-4">
                {compiled.limitations.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </footer>
          </article>
        </div>
      </div>
    </div>
  );
};
