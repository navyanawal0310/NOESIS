import { Claim, Document, Entity, EntityType, Evidence, IngestionJob } from '../../types';

export type VaultDocStatus = 'indexed' | 'partial' | 'processing' | 'failed' | 'uploaded';

export interface ValidatedEvidenceSpan {
  evidence: Evidence;
  claim: Claim | null;
  start: number;
  end: number;
  isValidOffset: boolean;
  validationNote: string;
}

export interface EntityMatchSpan {
  entity: Entity;
  matchedText: string;
  start: number;
  end: number;
}

export interface ReaderTextSegment {
  text: string;
  start: number;
  end: number;
  evidenceSpans: ValidatedEvidenceSpan[];
  entityMatch: EntityMatchSpan | null;
  searchMatch: boolean;
  isActiveSearchMatch: boolean;
}

export interface PageSpanMarker {
  page_number: number;
  char_start: number;
  char_end: number;
}

export interface RelatedDocumentLink {
  document: Document;
  sharedEntities: Entity[];
  sharedClaimCount: number;
}

export interface DocumentIntelligenceSummary {
  claims: Claim[];
  evidence: Evidence[];
  validatedSpans: ValidatedEvidenceSpan[];
  unanchoredEvidence: Evidence[];
  entities: Entity[];
  contradictions: Claim[];
  relatedDocuments: RelatedDocumentLink[];
}

export function deriveDocumentStatus(
  doc: Document,
  activeJob?: IngestionJob | null
): VaultDocStatus {
  if (activeJob && activeJob.document_id === doc.id) {
    const s = activeJob.status.toUpperCase();
    if (s === 'COMPLETED') return 'indexed';
    if (s === 'FAILED') return 'failed';
    if (['QUEUED', 'PARSING', 'CHUNKING', 'EXTRACTING', 'VALIDATING', 'INDEXING'].includes(s)) {
      return 'processing';
    }
  }

  const metaStatus = String(doc.metadata?.ingestion_status || '').toLowerCase();
  if (metaStatus === 'failed') return 'failed';
  if (metaStatus === 'partial') return 'partial';
  if (['queued', 'parsing', 'chunking', 'extracting', 'validating', 'indexing'].includes(metaStatus)) {
    return 'processing';
  }
  if (doc.source_type === 'synthetic' || metaStatus === 'ingested') {
    return 'indexed';
  }
  return 'uploaded';
}

export function isSyntheticDocument(doc: Document): boolean {
  return (
    doc.source_type === 'synthetic' ||
    Boolean(doc.metadata?.benchmark) ||
    doc.source_uri?.startsWith('synthetic://') === true
  );
}

export function isPlaceholderHash(hash?: string | null): boolean {
  if (!hash) return true;
  const trimmed = hash.trim().toLowerCase();
  return trimmed === 'hash_placeholder' || trimmed.length < 32;
}

export function formatFileExtension(doc: Document): string {
  if (doc.source_type && doc.source_type !== 'synthetic') {
    return doc.source_type.toUpperCase();
  }
  const uri = doc.source_uri || doc.title || '';
  const match = uri.match(/\.([a-zA-Z0-9]+)$/);
  if (match) return match[1].toUpperCase();
  return doc.source_type === 'synthetic' ? 'SYNTHETIC' : 'TXT';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractPageMarkers(doc: Document): PageSpanMarker[] {
  const rawSpans = doc.metadata?.page_spans;
  if (!Array.isArray(rawSpans)) return [];
  return rawSpans
    .filter(
      (s: any) =>
        typeof s?.page_number === 'number' &&
        typeof s?.char_start === 'number' &&
        typeof s?.char_end === 'number' &&
        s.char_end > s.char_start
    )
    .sort((a: PageSpanMarker, b: PageSpanMarker) => a.char_start - b.char_start);
}

export function validateEvidenceSpans(
  rawText: string,
  evidenceList: Evidence[],
  claimMap: Map<string, Claim>
): {
  validatedSpans: ValidatedEvidenceSpan[];
  unanchoredEvidence: Evidence[];
} {
  const validatedSpans: ValidatedEvidenceSpan[] = [];
  const unanchoredEvidence: Evidence[] = [];

  for (const ev of evidenceList) {
    const start = ev.char_offset_start;
    const end = ev.char_offset_end;
    const claim = claimMap.get(ev.claim_id) || null;

    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      start < 0 ||
      end > rawText.length ||
      start >= end
    ) {
      unanchoredEvidence.push(ev);
      continue;
    }

    const slice = rawText.slice(start, end);
    const exactMatch = slice === ev.quote;
    const trimmedMatch = slice.trim() === ev.quote.trim();

    if (!exactMatch && !trimmedMatch) {
      unanchoredEvidence.push(ev);
      continue;
    }

    validatedSpans.push({
      evidence: ev,
      claim,
      start,
      end,
      isValidOffset: exactMatch,
      validationNote: exactMatch
        ? 'Exact character-offset match verified'
        : 'Whitespace-trimmed offset match',
    });
  }

  validatedSpans.sort((a, b) => a.start - b.start || b.end - a.end);
  return { validatedSpans, unanchoredEvidence };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findEntityMatchesInText(
  rawText: string,
  entities: Entity[],
  enabledTypes: Record<EntityType, boolean>
): EntityMatchSpan[] {
  const activeEntities = entities.filter((e) => enabledTypes[e.type]);
  if (activeEntities.length === 0 || !rawText) return [];

  // Map surface strings (longest first) to entities
  const surfaceCandidates: Array<{ surface: string; entity: Entity }> = [];
  for (const ent of activeEntities) {
    const names = [ent.canonical_name, ...(ent.aliases || [])]
      .map((s) => s.trim())
      .filter((s) => s.length >= 3);
    const seenLocal = new Set<string>();
    for (const s of names) {
      const key = s.toLowerCase();
      if (!seenLocal.has(key)) {
        seenLocal.add(key);
        surfaceCandidates.push({ surface: s, entity: ent });
      }
    }
  }

  if (surfaceCandidates.length === 0) return [];
  surfaceCandidates.sort((a, b) => b.surface.length - a.surface.length);

  // Build batched regex for fast single-pass scanning
  const pattern = surfaceCandidates.map((c) => escapeRegex(c.surface)).join('|');
  const surfaceMap = new Map<string, Entity>();
  for (const c of surfaceCandidates) {
    const lower = c.surface.toLowerCase();
    if (!surfaceMap.has(lower)) surfaceMap.set(lower, c.entity);
  }

  const regex = new RegExp(`(?<![A-Za-z0-9_])(${pattern})(?![A-Za-z0-9_])`, 'g');
  const matches: EntityMatchSpan[] = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(rawText)) !== null) {
    const matchedText = m[0];
    const entity = surfaceMap.get(matchedText.toLowerCase());
    if (entity) {
      matches.push({
        entity,
        matchedText,
        start: m.index,
        end: m.index + matchedText.length,
      });
    }
    if (matches.length >= 400) break; // safety guard on massive documents
  }

  return matches;
}

export function findSearchMatches(
  rawText: string,
  query: string
): Array<{ start: number; end: number }> {
  const trimmed = query.trim();
  if (!trimmed || !rawText) return [];
  const regex = new RegExp(escapeRegex(trimmed), 'gi');
  const results: Array<{ start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(rawText)) !== null) {
    results.push({ start: m.index, end: m.index + m[0].length });
    if (results.length >= 250) break;
  }
  return results;
}

/**
 * Overlap-safe sweep-line text segmentation combining verified evidence spans,
 * optional entity lens matches, and in-document search highlights without corrupting characters.
 */
export function buildReaderSegments(
  rawText: string,
  validatedSpans: ValidatedEvidenceSpan[],
  entityMatches: EntityMatchSpan[],
  searchMatches: Array<{ start: number; end: number }>,
  activeSearchIndex: number
): ReaderTextSegment[] {
  if (!rawText) return [];

  const boundaries = new Set<number>([0, rawText.length]);
  for (const sp of validatedSpans) {
    boundaries.add(sp.start);
    boundaries.add(sp.end);
  }
  for (const em of entityMatches) {
    boundaries.add(em.start);
    boundaries.add(em.end);
  }
  for (const sm of searchMatches) {
    boundaries.add(sm.start);
    boundaries.add(sm.end);
  }

  const sortedPoints = Array.from(boundaries).sort((a, b) => a - b);
  const segments: ReaderTextSegment[] = [];

  for (let i = 0; i < sortedPoints.length - 1; i++) {
    const start = sortedPoints[i];
    const end = sortedPoints[i + 1];
    if (end <= start) continue;

    const coveringEvidence = validatedSpans.filter(
      (sp) => sp.start <= start && sp.end >= end
    );
    const coveringEntity =
      entityMatches.find((em) => em.start <= start && em.end >= end) || null;
    const searchIdx = searchMatches.findIndex(
      (sm) => sm.start <= start && sm.end >= end
    );

    segments.push({
      text: rawText.slice(start, end),
      start,
      end,
      evidenceSpans: coveringEvidence,
      entityMatch: coveringEntity,
      searchMatch: searchIdx !== -1,
      isActiveSearchMatch: searchIdx !== -1 && searchIdx === activeSearchIndex,
    });
  }

  return segments;
}

export function computeDocumentIntelligence(
  doc: Document,
  allDocuments: Document[],
  allEntities: Entity[],
  allClaims: Claim[],
  allEvidence: Evidence[]
): DocumentIntelligenceSummary {
  const claimMap = new Map<string, Claim>(allClaims.map((c) => [c.id, c]));
  const entityMap = new Map<string, Entity>(allEntities.map((e) => [e.id, e]));

  const docEvidence = allEvidence.filter((ev) => ev.document_id === doc.id);
  const docClaimIds = new Set<string>(docEvidence.map((ev) => ev.claim_id));
  const docClaims = allClaims.filter((c) => docClaimIds.has(c.id));

  const docEntityIds = new Set<string>();
  for (const clm of docClaims) {
    docEntityIds.add(clm.subject_id);
    docEntityIds.add(clm.object_id);
  }

  const docEntities = Array.from(docEntityIds)
    .map((id) => entityMap.get(id))
    .filter((e): e is Entity => Boolean(e));

  const contradictions = docClaims.filter(
    (c) => (c.contradiction_ids && c.contradiction_ids.length > 0) || c.polarity === 'negated'
  );

  const { validatedSpans, unanchoredEvidence } = validateEvidenceSpans(
    doc.raw_text,
    docEvidence,
    claimMap
  );

  // Compute related documents strictly via shared entities or shared claims
  const docById = new Map<string, Document>(allDocuments.map((d) => [d.id, d]));
  const otherDocSharedEntities = new Map<string, Set<string>>();
  const otherDocSharedClaims = new Map<string, Set<string>>();

  for (const ev of allEvidence) {
    if (ev.document_id === doc.id || !docById.has(ev.document_id)) continue;
    const clm = claimMap.get(ev.claim_id);
    if (!clm) continue;

    if (docClaimIds.has(clm.id)) {
      if (!otherDocSharedClaims.has(ev.document_id)) {
        otherDocSharedClaims.set(ev.document_id, new Set());
      }
      otherDocSharedClaims.get(ev.document_id)!.add(clm.id);
    }

    if (docEntityIds.has(clm.subject_id)) {
      if (!otherDocSharedEntities.has(ev.document_id)) {
        otherDocSharedEntities.set(ev.document_id, new Set());
      }
      otherDocSharedEntities.get(ev.document_id)!.add(clm.subject_id);
    }
    if (docEntityIds.has(clm.object_id)) {
      if (!otherDocSharedEntities.has(ev.document_id)) {
        otherDocSharedEntities.set(ev.document_id, new Set());
      }
      otherDocSharedEntities.get(ev.document_id)!.add(clm.object_id);
    }
  }

  const relatedDocIds = new Set<string>([
    ...Array.from(otherDocSharedEntities.keys()),
    ...Array.from(otherDocSharedClaims.keys()),
  ]);

  const relatedDocuments: RelatedDocumentLink[] = Array.from(relatedDocIds)
    .map((otherId) => {
      const otherDoc = docById.get(otherId)!;
      const sharedEnts = Array.from(otherDocSharedEntities.get(otherId) || [])
        .map((eid) => entityMap.get(eid))
        .filter((e): e is Entity => Boolean(e));
      const sharedClaimCount = (otherDocSharedClaims.get(otherId) || new Set()).size;
      return {
        document: otherDoc,
        sharedEntities: sharedEnts,
        sharedClaimCount,
      };
    })
    .filter((r) => r.sharedEntities.length > 0 || r.sharedClaimCount > 0)
    .sort(
      (a, b) =>
        b.sharedEntities.length + b.sharedClaimCount - (a.sharedEntities.length + a.sharedClaimCount)
    )
    .slice(0, 6);

  return {
    claims: docClaims,
    evidence: docEvidence,
    validatedSpans,
    unanchoredEvidence,
    entities: docEntities,
    contradictions,
    relatedDocuments,
  };
}
