import React from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileCode2,
  FileText,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { Document, IngestionJob } from '../../types';
import {
  deriveDocumentStatus,
  formatFileExtension,
  isSyntheticDocument,
  VaultDocStatus,
} from './vaultUtils';

export type VaultSortField = 'title' | 'date' | 'claims';
export type VaultFileTypeFilter = 'all' | 'pdf' | 'txt' | 'md' | 'synthetic';
export type VaultOriginFilter = 'all' | 'synthetic' | 'real';

interface VaultLibraryProps {
  documents: Document[];
  selectedDocId: string | null;
  onSelectDocument: (doc: Document) => void;
  claimCountByDoc: Map<string, number>;
  activeJob: IngestionJob | null;
  loading: boolean;
  fileTypeFilter: VaultFileTypeFilter;
  onFileTypeFilterChange: (f: VaultFileTypeFilter) => void;
  originFilter: VaultOriginFilter;
  onOriginFilterChange: (o: VaultOriginFilter) => void;
  sortBy: VaultSortField;
  onSortByChange: (s: VaultSortField) => void;
}

const STATUS_BADGE: Record<
  VaultDocStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  indexed: {
    label: 'Indexed',
    dotClass: 'bg-[#5E9E7C]',
    textClass: 'text-[#5E9E7C]',
  },
  partial: {
    label: 'Partial',
    dotClass: 'bg-[#E3B065]',
    textClass: 'text-[#E3B065]',
  },
  processing: {
    label: 'Processing',
    dotClass: 'bg-[#D97757]',
    textClass: 'text-[#D97757]',
  },
  failed: {
    label: 'Failed',
    dotClass: 'bg-[#D46A5E]',
    textClass: 'text-[#D46A5E]',
  },
  uploaded: {
    label: 'Ready',
    dotClass: 'bg-[#A6A59F]',
    textClass: 'text-[#A6A59F]',
  },
};

export const VaultLibrary: React.FC<VaultLibraryProps> = ({
  documents,
  selectedDocId,
  onSelectDocument,
  claimCountByDoc,
  activeJob,
  loading,
  fileTypeFilter,
  onFileTypeFilterChange,
  originFilter,
  onOriginFilterChange,
  sortBy,
  onSortByChange,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (documents.length === 0) return;
    const currentIndex = documents.findIndex((d) => d.id === selectedDocId);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = documents[Math.min(documents.length - 1, currentIndex + 1)];
      if (next) onSelectDocument(next);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = documents[Math.max(0, currentIndex - 1)];
      if (prev) onSelectDocument(prev);
    }
  };

  const renderDocIcon = (doc: Document) => {
    const ext = formatFileExtension(doc);
    if (ext === 'MD' || ext === 'MARKDOWN') {
      return <FileCode2 className="w-4 h-4 text-[#A6A59F] shrink-0" />;
    }
    if (isSyntheticDocument(doc)) {
      return <BookOpen className="w-4 h-4 text-[#D97757]/85 shrink-0" />;
    }
    return <FileText className="w-4 h-4 text-[#A6A59F] shrink-0" />;
  };

  return (
    <aside
      aria-label="Document library"
      onKeyDown={handleKeyDown}
      tabIndex={0}
      className="w-[260px] flex-shrink-0 h-full border-r border-[#343430] bg-[#1B1B19] flex flex-col focus:outline-none select-none"
    >
      {/* Compact Library Filters & Sort */}
      <div className="p-2.5 border-b border-[#343430] space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <select
            aria-label="Filter by origin"
            value={originFilter}
            onChange={(e) => onOriginFilterChange(e.target.value as VaultOriginFilter)}
            className="flex-1 h-7 rounded border border-[#343430] bg-[#141413] px-2 text-[11px] text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
          >
            <option value="all">All origins</option>
            <option value="synthetic">Synthetic corpus</option>
            <option value="real">Uploaded sources</option>
          </select>

          <select
            aria-label="Filter by format"
            value={fileTypeFilter}
            onChange={(e) => onFileTypeFilterChange(e.target.value as VaultFileTypeFilter)}
            className="flex-1 h-7 rounded border border-[#343430] bg-[#141413] px-2 text-[11px] text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
          >
            <option value="all">All formats</option>
            <option value="pdf">PDF</option>
            <option value="txt">TXT</option>
            <option value="md">Markdown</option>
            <option value="synthetic">Synthetic</option>
          </select>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#A6A59F]">
          <span>{documents.length} source{documents.length === 1 ? '' : 's'}</span>
          <div className="flex items-center gap-1">
            <span className="text-[#787771]">Sort</span>
            <select
              aria-label="Sort documents"
              value={sortBy}
              onChange={(e) => onSortByChange(e.target.value as VaultSortField)}
              className="rounded border border-[#343430] bg-[#141413] px-1.5 py-0.5 text-[11px] text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
            >
              <option value="title">Title</option>
              <option value="date">Date</option>
              <option value="claims">Claims</option>
            </select>
          </div>
        </div>
      </div>

      {/* Document Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#343430]/50">
        {loading ? (
          <div className="p-6 text-center text-[12px] text-[#A6A59F] flex items-center justify-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D97757]" />
            <span>Loading sources...</span>
          </div>
        ) : documents.length === 0 ? (
          <div className="p-6 text-center text-[12px] text-[#A6A59F]">
            No sources match the active filters.
          </div>
        ) : (
          documents.map((doc) => {
            const isSelected = doc.id === selectedDocId;
            const status = deriveDocumentStatus(doc, activeJob);
            const badge = STATUS_BADGE[status];
            const synthetic = isSyntheticDocument(doc);
            const claimCount = claimCountByDoc.get(doc.id) ?? 0;

            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => onSelectDocument(doc)}
                aria-current={isSelected ? 'true' : undefined}
                className={`w-full text-left px-3 py-2.5 transition-colors border-l-2 focus:outline-none ${
                  isSelected
                    ? 'bg-[#242422] border-l-[#D97757]'
                    : 'bg-transparent border-l-transparent hover:bg-[#242422]/60'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5">{renderDocIcon(doc)}</div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div
                      className={`text-[12.5px] leading-snug line-clamp-2 ${
                        isSelected ? 'font-medium text-[#F0EEE6]' : 'text-[#F0EEE6]/90'
                      }`}
                    >
                      {doc.title}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className={`inline-flex items-center gap-1 ${badge.textClass}`}>
                        {status === 'processing' ? (
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        ) : status === 'failed' ? (
                          <AlertCircle className="w-2.5 h-2.5" />
                        ) : status === 'indexed' ? (
                          <CheckCircle2 className="w-2.5 h-2.5" />
                        ) : (
                          <span className={`w-1.5 h-1.5 rounded-full ${badge.dotClass}`} />
                        )}
                        <span>{badge.label}</span>
                      </span>

                      <div className="flex items-center gap-1.5 text-[#A6A59F]">
                        <span
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9.5px] border ${
                            synthetic
                              ? 'border-[#343430] bg-[#141413] text-[#A6A59F]'
                              : 'border-[#5E9E7C]/35 bg-[#5E9E7C]/10 text-[#5E9E7C]'
                          }`}
                        >
                          {synthetic ? (
                            <>
                              <Sparkles className="w-2.5 h-2.5 text-[#D97757]" />
                              <span>Synthetic</span>
                            </>
                          ) : (
                            <span>{formatFileExtension(doc)}</span>
                          )}
                        </span>

                        {claimCount > 0 && (
                          <span className="text-[10px] text-[#A6A59F]" title={`${claimCount} extracted claims`}>
                            {claimCount}c
                          </span>
                        )}
                      </div>
                    </div>

                    {doc.publication_date && (
                      <div className="text-[10px] text-[#787771]">{doc.publication_date}</div>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
