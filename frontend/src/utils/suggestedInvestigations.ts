import { Claim, Entity, Evidence } from '../types';

export interface SuggestedInvestigation {
  id: string;
  kind: 'direct' | 'multi_hop' | 'evidence' | 'ablation' | 'conflict';
  badge: string;
  question: string;
  rationale: string;
  sourceDocIds: string[];
  targetEntityId?: string;
  claimId?: string;
}

export interface DemoPresetQuestion {
  id: string;
  capability: 'Direct reasoning' | 'Multi-hop reasoning' | 'Original evidence' | 'Conflicting claims' | 'Source ablation';
  title: string;
  question?: string;
  actionTab: 'investigation' | 'radar' | 'stress' | 'vault';
  description: string;
  claimId?: string;
}

/**
 * Verified questions strictly for the explicitly labeled Synthetic Demonstration Corpus.
 * Never rendered as organically discovered real-world intelligence.
 */
export const SYNTHETIC_DEMO_QUESTIONS: DemoPresetQuestion[] = [
  {
    id: 'demo-direct',
    capability: 'Direct reasoning',
    title: 'Direct relationship lookup',
    question: 'Who founded Synapse Bio?',
    actionTab: 'investigation',
    description: 'Traces a single verified claim directly to Dr. Marcus Chen and DOC_002.',
  },
  {
    id: 'demo-multihop',
    capability: 'Multi-hop reasoning',
    title: 'Three-hop cross-document chain',
    question: 'What technology was developed by the organization founded by the researcher who worked on Project Horizon?',
    actionTab: 'investigation',
    description: 'Traverses Project Horizon -> Dr. Elena Mercer -> QuantumBridge Labs -> Atlas Reasoning Engine.',
  },
  {
    id: 'demo-evidence',
    capability: 'Original evidence',
    title: 'Exact quotation provenance audit',
    question: 'What technology was developed by the organization founded by the researcher on Project Prometheus?',
    actionTab: 'investigation',
    description: 'Inspects character-offset quotations linking Synapse Bio and Cognitive Dynamics to primary documents.',
  },
  {
    id: 'demo-conflict',
    capability: 'Conflicting claims',
    title: 'Contradictory source assertions',
    actionTab: 'radar',
    description: 'Opens Conflict Radar to compare opposing evidence records on disputed headquarters and founding claims.',
  },
  {
    id: 'demo-ablation',
    capability: 'Source ablation',
    title: 'Counterfactual document removal',
    actionTab: 'stress',
    description: 'Removes individual documents non-destructively in Stress Lab to test which conclusions collapse or survive.',
  },
];

function formatPredicateQuestion(subjName: string, predicate: string, objType?: string): string {
  const pred = predicate.toUpperCase();
  if (pred === 'FOUNDED') return `Which organization did ${subjName} found?`;
  if (pred === 'DEVELOPED') return `What technology was developed by ${subjName}?`;
  if (pred === 'WORKED_ON') return `Which project did ${subjName} work on?`;
  if (pred === 'EMPLOYED_BY') return `Which organization employs ${subjName}?`;
  if (pred === 'LOCATED_IN') return `Where is ${subjName} located?`;
  if (pred === 'ACQUIRED') return `Which organization was acquired by ${subjName}?`;
  if (pred === 'FUNDED') return `What did ${subjName} fund?`;
  if (pred === 'USES') return `What technology does ${subjName} use?`;
  if (pred === 'COLLABORATED_WITH') return `Who collaborated with ${subjName}?`;
  if (pred === 'AUTHORED') return `What publication did ${subjName} author?`;
  if (objType === 'PERSON') return `Who is connected to ${subjName} via ${pred.toLowerCase().replace(/_/g, ' ')}?`;
  return `How does ${subjName} relate to other entities via ${pred.toLowerCase().replace(/_/g, ' ')}?`;
}

/**
 * Generates validated investigation prompts dynamically from actual indexed entities, claims,
 * and evidence in the active repository. Returns empty when no verified claims exist.
 */
export function buildSuggestedInvestigations(
  entities: Entity[],
  claims: Claim[],
  evidence: Evidence[],
  conflictsCount: number
): SuggestedInvestigation[] {
  if (!entities.length || !claims.length) return [];

  const entById = new Map<string, Entity>(entities.map((e) => [e.id, e]));
  const evByClaim = new Map<string, Evidence[]>();
  for (const ev of evidence) {
    const arr = evByClaim.get(ev.claim_id) || [];
    arr.push(ev);
    evByClaim.set(ev.claim_id, arr);
  }

  const affirmedClaims = claims.filter((c) => c.polarity === 'affirmed');
  const suggestions: SuggestedInvestigation[] = [];

  // 1. Direct relationship anchored in verified claim + evidence
  const directCandidate = affirmedClaims.find((c) => {
    const s = entById.get(c.subject_id);
    const o = entById.get(c.object_id);
    return s && o && (evByClaim.get(c.id)?.length || c.evidence_ids.length) > 0;
  });
  if (directCandidate) {
    const s = entById.get(directCandidate.subject_id)!;
    const o = entById.get(directCandidate.object_id)!;
    const docIds = Array.from(
      new Set((evByClaim.get(directCandidate.id) || []).map((e) => e.document_id))
    );
    suggestions.push({
      id: `sug-direct-${directCandidate.id}`,
      kind: 'direct',
      badge: 'Direct link',
      question: formatPredicateQuestion(s.canonical_name, directCandidate.predicate, o.type),
      rationale: `Grounded by ${directCandidate.predicate} edge connecting ${s.canonical_name} and ${o.canonical_name}.`,
      sourceDocIds: docIds,
      targetEntityId: s.id,
      claimId: directCandidate.id,
    });
  }

  // 2. Two-hop path discovered strictly from current edges
  let foundMultiHop = false;
  for (const c1 of affirmedClaims) {
    if (foundMultiHop) break;
    const s1 = entById.get(c1.subject_id);
    const mid = entById.get(c1.object_id);
    if (!s1 || !mid) continue;
    const c2 = affirmedClaims.find(
      (cand) => cand.subject_id === mid.id && cand.object_id !== s1.id && entById.has(cand.object_id)
    );
    if (c2) {
      const end = entById.get(c2.object_id)!;
      if (c1.predicate === 'FOUNDED' && c2.predicate === 'DEVELOPED') {
        suggestions.push({
          id: `sug-2hop-${c1.id}-${c2.id}`,
          kind: 'multi_hop',
          badge: 'Multi-hop path',
          question: `What technology was developed by the organization founded by ${s1.canonical_name}?`,
          rationale: `2-hop verified chain: ${s1.canonical_name} -> ${mid.canonical_name} -> ${end.canonical_name}.`,
          sourceDocIds: [],
          targetEntityId: s1.id,
        });
        foundMultiHop = true;
      } else if (c1.predicate === 'WORKED_ON' && c2.predicate === 'LOCATED_IN') {
        suggestions.push({
          id: `sug-2hop-${c1.id}-${c2.id}`,
          kind: 'multi_hop',
          badge: 'Multi-hop path',
          question: `Where is ${mid.canonical_name} located?`,
          rationale: `Connected from ${s1.canonical_name} through ${mid.canonical_name} to ${end.canonical_name}.`,
          sourceDocIds: [],
          targetEntityId: mid.id,
        });
        foundMultiHop = true;
      }
    }
  }

  // Fallback multi-hop if specific predicates weren't paired
  if (!foundMultiHop) {
    for (const c1 of affirmedClaims) {
      const s1 = entById.get(c1.subject_id);
      const mid = entById.get(c1.object_id);
      if (!s1 || !mid) continue;
      const c2 = affirmedClaims.find(
        (cand) => cand.subject_id === mid.id && cand.object_id !== s1.id && entById.has(cand.object_id)
      );
      if (c2) {
        const end = entById.get(c2.object_id)!;
        suggestions.push({
          id: `sug-2hop-${c1.id}-${c2.id}`,
          kind: 'multi_hop',
          badge: 'Multi-hop path',
          question: `What is the connection between ${s1.canonical_name} and ${end.canonical_name}?`,
          rationale: `Bridges through ${mid.canonical_name} (${c1.predicate} -> ${c2.predicate}).`,
          sourceDocIds: [],
          targetEntityId: s1.id,
        });
        break;
      }
    }
  }

  // 3. Evidence inspection suggestion from a high-confidence claim with verbatim span
  const evRichClaim = affirmedClaims.find(
    (c) =>
      c.id !== directCandidate?.id &&
      (evByClaim.get(c.id)?.length || 0) > 0 &&
      entById.has(c.subject_id) &&
      entById.has(c.object_id)
  );
  if (evRichClaim) {
    const s = entById.get(evRichClaim.subject_id)!;
    const o = entById.get(evRichClaim.object_id)!;
    const evs = evByClaim.get(evRichClaim.id) || [];
    suggestions.push({
      id: `sug-ev-${evRichClaim.id}`,
      kind: 'evidence',
      badge: 'Evidence audit',
      question: `Did ${s.canonical_name} ${evRichClaim.predicate.toLowerCase().replace(/_/g, ' ')} ${o.canonical_name}?`,
      rationale: `Verify ${evs.length} supporting quotation${evs.length === 1 ? '' : 's'} with exact character offsets.`,
      sourceDocIds: Array.from(new Set(evs.map((e) => e.document_id))),
      claimId: evRichClaim.id,
      targetEntityId: s.id,
    });
  }

  // 4. Source ablation candidate (multi-doc or single-doc fragility)
  const docBackedClaim = affirmedClaims.find((c) => {
    const evs = evByClaim.get(c.id) || [];
    return evs.length > 0 && entById.has(c.subject_id) && entById.has(c.object_id);
  });
  if (docBackedClaim) {
    const s = entById.get(docBackedClaim.subject_id)!;
    const o = entById.get(docBackedClaim.object_id)!;
    const docIds = Array.from(new Set((evByClaim.get(docBackedClaim.id) || []).map((e) => e.document_id)));
    suggestions.push({
      id: `sug-ablate-${docBackedClaim.id}`,
      kind: 'ablation',
      badge: 'Source sensitivity',
      question: `Test whether ${s.canonical_name} -> ${o.canonical_name} survives source removal`,
      rationale: `Supported across ${docIds.length} source document${docIds.length === 1 ? '' : 's'} (${docIds.slice(0, 2).join(', ')}).`,
      sourceDocIds: docIds,
      claimId: docBackedClaim.id,
      targetEntityId: o.id,
    });
  }

  // 5. Conflict check (ONLY if real contradictions exist in repository)
  if (conflictsCount > 0) {
    const disputed = claims.find((c) => (c.contradiction_ids && c.contradiction_ids.length > 0) && entById.has(c.subject_id));
    if (disputed) {
      const s = entById.get(disputed.subject_id)!;
      suggestions.push({
        id: `sug-conflict-${disputed.id}`,
        kind: 'conflict',
        badge: 'Conflicting evidence',
        question: `Examine conflicting claims involving ${s.canonical_name}`,
        rationale: `${conflictsCount} flagged contradiction pair${conflictsCount === 1 ? '' : 's'} detected in the active graph.`,
        sourceDocIds: [],
        claimId: disputed.id,
        targetEntityId: s.id,
      });
    }
  }

  return suggestions;
}
