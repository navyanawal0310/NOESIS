import React, { useEffect, useState } from 'react';
import {
  X,
  FileText,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  Hash,
  Clock,
  Layers,
  HelpCircle,
} from 'lucide-react';
import { Claim, Document, Entity, Evidence } from '../types';
import { api } from '../services/api';

interface EvidenceInspectorDrawerProps {
  claim: Claim | null;
  onClose: () => void;
  onSelectDocument: (docId: string) => void;
  onSelectEntity?: (entity: Entity) => void;
}

export const EvidenceInspectorDrawer: React.FC<EvidenceInspectorDrawerProps> = ({
  claim,
  onClose,
  onSelectDocument,
  onSelectEntity,
}) => {
  const [evidenceList, setEvidenceList] = useState<Evidence[]>([]);
  const [subjectEntity, setSubjectEntity] = useState<Entity | null>(null);
  const [objectEntity, setObjectEntity] = useState<Entity | null>(null);
  const [contradictions, setContradictions] = useState<Claim[]>([]);
  const [documentSnippet, setDocumentSnippet] = useState<{ [docId: string]: Document }>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!claim) {
      setEvidenceList([]);
      setSubjectEntity(null);
      setObjectEntity(null);
      setContradictions([]);
      setDocumentSnippet({});
      return;
    }

    setLoading(true);
    Promise.all([
      api.getClaimEvidence(claim.id).catch(() => []),
      api.getEntity(claim.subject_id).catch(() => null),
      api.getEntity(claim.object_id).catch(() => null),
      api.getClaims().catch(() => []),
    ])
      .then(async ([evs, sub, obj, allClaims]) => {
        setEvidenceList(evs);
        setSubjectEntity(sub);
        setObjectEntity(obj);

        // Fetch conflicting claims if flagged
        if (claim.contradiction_ids && claim.contradiction_ids.length > 0) {
          const conflicting = allClaims.filter((c: Claim) =>
            claim.contradiction_ids.includes(c.id)
          );
          setContradictions(conflicting);
        } else {
          setContradictions([]);
        }

        // Preload supporting documents for snippet context
        const docIds = Array.from(new Set(evs.map((e) => e.document_id)));
        const docsMap: { [id: string]: Document } = {};
        for (const docId of docIds) {
          try {
            const d = await api.getDocument(docId);
            docsMap[docId] = d;
          } catch (e) {
            // Document might be synthetic or unavailable
          }
        }
        setDocumentSnippet(docsMap);
      })
      .finally(() => setLoading(false));
  }, [claim]);

  if (!claim) return null;

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-xl bg-obsidian-900 border-l border-graphite-800 shadow-2xl z-50 flex flex-col font-sans animate-in slide-in-from-right duration-200">
      {/* Header */}
      <div className="h-16 px-6 border-b border-graphite-800 flex items-center justify-between bg-obsidian-950/80">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <FileText className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Evidence Inspector</h2>
            <p className="text-[11px] text-graphite-400 font-mono">Claim ID: {claim.id}</p>
          </div>
        </div>

        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-graphite-400 hover:text-white hover:bg-graphite-800 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Core Claim Relational Statement */}
        <div className="p-4 rounded-xl bg-graphite-900 border border-graphite-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono text-graphite-400 uppercase tracking-wider">
              Relational Triplet
            </span>
            <div className="flex items-center space-x-2">
              <span
                className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border font-semibold ${
                  claim.polarity === 'affirmed'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                    : 'bg-coral-500/10 text-coral-400 border-coral-500/20'
                }`}
              >
                {claim.polarity}
              </span>
              <span className="text-[10px] font-mono bg-graphite-800 text-graphite-300 px-2 py-0.5 rounded border border-graphite-700">
                Score: {(claim.confidence * 100).toFixed(0)}%
              </span>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 text-sm">
            <button
              onClick={() => subjectEntity && onSelectEntity && onSelectEntity(subjectEntity)}
              className="px-2.5 py-1 rounded bg-indigo-950/60 text-indigo-200 border border-indigo-800/60 font-medium hover:border-indigo-500 transition-colors"
            >
              {subjectEntity?.canonical_name || claim.subject_id}
            </button>
            <span className="px-2 py-0.5 rounded bg-graphite-800 text-cyan-300 font-mono text-xs font-semibold">
              --[{claim.predicate}]--&gt;
            </span>
            <button
              onClick={() => objectEntity && onSelectEntity && onSelectEntity(objectEntity)}
              className="px-2.5 py-1 rounded bg-indigo-950/60 text-indigo-200 border border-indigo-800/60 font-medium hover:border-indigo-500 transition-colors"
            >
              {objectEntity?.canonical_name || claim.object_id}
            </button>
          </div>

          {claim.temporal_scope && (
            <div className="flex items-center space-x-2 text-xs text-graphite-400 pt-1 border-t border-graphite-800/80">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Temporal Scope: <strong className="text-slate-300 font-mono">{claim.temporal_scope}</strong></span>
            </div>
          )}
        </div>

        {/* Verification Disclaimer */}
        <div className="p-3 rounded-lg bg-indigo-950/30 border border-indigo-500/20 text-xs text-indigo-300/90 flex items-start space-x-2.5">
          <HelpCircle className="w-4 h-4 text-indigo-400 mt-0.5 flex-shrink-0" />
          <p className="leading-relaxed">
            <strong>Lexical Provenance Guarantee:</strong> Exact string offsets confirm authentic quotation presence in the source text. Quotation presence verifies document attribution, not factual ground truth.
          </p>
        </div>

        {/* Conflicting Claims Section if Disputed */}
        {contradictions.length > 0 && (
          <div className="p-4 rounded-xl bg-coral-950/20 border border-coral-500/30 space-y-3">
            <div className="flex items-center space-x-2 text-coral-400">
              <ShieldAlert className="w-4 h-4" />
              <h3 className="text-xs font-bold uppercase tracking-wider font-mono">
                Contradiction Flagged ({contradictions.length})
              </h3>
            </div>
            <p className="text-xs text-coral-200/80">
              This assertion is contested by opposing dialectical claims in the knowledge base:
            </p>
            <div className="space-y-2">
              {contradictions.map((conflict) => (
                <div
                  key={conflict.id}
                  className="p-3 rounded-lg bg-obsidian-950/80 border border-coral-500/20 text-xs font-mono space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-coral-300">Conflict ID: {conflict.id}</span>
                    <span className="uppercase text-coral-400 font-bold">{conflict.polarity}</span>
                  </div>
                  <div className="text-slate-300">
                    Predicate: <span className="text-amber-300">{conflict.predicate}</span> | Object: {conflict.object_id}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Supporting Evidence Records */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-graphite-300 uppercase tracking-wider font-mono flex items-center space-x-2">
              <Layers className="w-3.5 h-3.5 text-emerald-400" />
              <span>Supporting Evidence ({evidenceList.length})</span>
            </h3>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-graphite-400 font-mono">
              Loading source quotation provenance...
            </div>
          ) : evidenceList.length === 0 ? (
            <div className="p-4 rounded-lg bg-graphite-900 border border-graphite-800 text-xs text-graphite-400">
              No evidence records directly linked to this claim.
            </div>
          ) : (
            <div className="space-y-4">
              {evidenceList.map((ev, index) => {
                const doc = documentSnippet[ev.document_id];
                return (
                  <div
                    key={ev.id || index}
                    className="p-4 rounded-xl bg-graphite-900 border border-graphite-800 hover:border-graphite-700 transition-colors space-y-3"
                  >
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="text-indigo-400 font-semibold flex items-center space-x-1.5">
                        <FileText className="w-3.5 h-3.5 text-indigo-400" />
                        <span>{ev.document_id}</span>
                      </span>
                      <button
                        onClick={() => {
                          onClose();
                          onSelectDocument(ev.document_id);
                        }}
                        className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center space-x-1 hover:underline"
                      >
                        <span>Open Vault</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Exact Quotation Block */}
                    <div className="relative pl-3 border-l-2 border-emerald-500 text-xs text-slate-200 italic bg-emerald-950/10 py-1.5 pr-2 rounded-r">
                      "{ev.quote}"
                    </div>

                    {/* Quotation Metadata Badges */}
                    <div className="grid grid-cols-2 gap-2 text-[10px] font-mono text-graphite-400 pt-1">
                      <div className="flex items-center space-x-1">
                        <Hash className="w-3 h-3 text-graphite-500" />
                        <span>
                          Offsets: [{ev.char_offset_start} : {ev.char_offset_end}]
                        </span>
                      </div>
                      <div className="flex items-center space-x-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        <span>Weight: {(ev.confidence * 100).toFixed(0)}%</span>
                      </div>
                    </div>

                    {/* Original Source Context Snippet if document text is loaded */}
                    {doc?.raw_text && (
                      <div className="mt-2 pt-2 border-t border-graphite-800/80">
                        <span className="text-[10px] text-graphite-400 font-mono block mb-1">
                          Document Context ({doc.title}):
                        </span>
                        <p className="text-[11px] font-mono text-graphite-300 bg-obsidian-950 p-2.5 rounded border border-graphite-800 leading-relaxed overflow-x-auto whitespace-pre-wrap">
                          {doc.raw_text.substring(
                            Math.max(0, ev.char_offset_start - 60),
                            ev.char_offset_start
                          )}
                          <mark className="bg-indigo-500/30 text-indigo-200 px-1 py-0.5 rounded border border-indigo-500/40 font-bold">
                            {ev.quote}
                          </mark>
                          {doc.raw_text.substring(
                            ev.char_offset_end,
                            Math.min(doc.raw_text.length, ev.char_offset_end + 60)
                          )}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
