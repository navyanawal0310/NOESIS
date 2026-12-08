import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  FileText,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { formatBytes } from './vaultUtils';

export interface UploadQueueItem {
  localId: string;
  fileName: string;
  fileSize: number;
  status: 'uploading' | 'uploaded' | 'error';
  documentId?: string;
  totalChars?: number;
  totalPages?: number;
  errorMessage?: string;
}

interface VaultUploadDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onDocumentsUploaded: (lastDocId: string) => Promise<void> | void;
  onSelectUploadedAndIngest?: (docId: string) => void;
  llmAvailable?: boolean;
}

export const VaultUploadDrawer: React.FC<VaultUploadDrawerProps> = ({
  isOpen,
  onClose,
  onDocumentsUploaded,
  onSelectUploadedAndIngest,
  llmAvailable = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);

  if (!isOpen) return null;

  const processFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    const initialItems: UploadQueueItem[] = fileArray.map((f, idx) => ({
      localId: `${Date.now()}_${idx}_${f.name}`,
      fileName: f.name,
      fileSize: f.size,
      status: 'uploading',
    }));

    setQueue((prev) => [...initialItems, ...prev]);

    let lastUploadedDocId: string | null = null;
    for (let i = 0; i < fileArray.length; i++) {
      const file = fileArray[i];
      const itemId = initialItems[i].localId;

      try {
        const resp = await api.uploadDocument(file);
        lastUploadedDocId = resp.document_id;
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === itemId
              ? {
                  ...q,
                  status: 'uploaded',
                  documentId: resp.document_id,
                  totalChars: resp.total_chars,
                  totalPages: resp.total_pages,
                }
              : q
          )
        );
      } catch (err: any) {
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === itemId
              ? {
                  ...q,
                  status: 'error',
                  errorMessage: err?.message || 'Upload failed',
                }
              : q
          )
        );
      }
    }

    if (lastUploadedDocId) {
      await onDocumentsUploaded(lastUploadedDocId);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="border-b border-[#343430] bg-[#1B1B19] px-5 py-4 animate-in slide-in-from-top duration-150">
      <div className="max-w-4xl mx-auto space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[13.5px] font-medium text-[#F0EEE6]">Add research sources</h2>
            <p className="text-[12px] text-[#A6A59F]">
              Upload PDF, TXT, or Markdown documents. Files are parsed, hashed, and stored before claim extraction.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upload panel"
            className="p-1.5 rounded-md text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drag & Drop Surface */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border border-dashed px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 transition-colors ${
            isDragging
              ? 'border-[#D97757] bg-[#D97757]/10'
              : 'border-[#343430] bg-[#141413] hover:border-[#A6A59F]/50'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg border border-[#343430] bg-[#242422] flex items-center justify-center text-[#D97757]">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[12.5px] font-medium text-[#F0EEE6]">
                Drop files here or browse from disk
              </div>
              <div className="text-[11px] text-[#A6A59F]">
                Supported formats: .pdf, .txt, .md, .markdown · Multiple selection supported
              </div>
            </div>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.txt,.md,.markdown"
              onChange={(e) => {
                if (e.target.files) void processFiles(e.target.files);
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-1.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[12px] font-medium text-[#F0EEE6] transition-colors"
            >
              Choose files
            </button>
          </div>
        </div>

        {/* Real Upload Queue */}
        {queue.length > 0 && (
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {queue.map((item) => (
              <div
                key={item.localId}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#343430] bg-[#242422]/75 px-3 py-2 text-[12px]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-3.5 h-3.5 text-[#A6A59F] shrink-0" />
                  <span className="text-[#F0EEE6] font-medium truncate">{item.fileName}</span>
                  <span className="text-[11px] text-[#A6A59F] shrink-0">
                    {formatBytes(item.fileSize)}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {item.status === 'uploading' && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-[#D97757]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Uploading...</span>
                    </span>
                  )}
                  {item.status === 'uploaded' && (
                    <>
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#5E9E7C]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          Uploaded ({item.totalPages ?? 1}p · {item.totalChars ?? 0} chars)
                        </span>
                      </span>
                      {item.documentId && onSelectUploadedAndIngest && (
                        <button
                          type="button"
                          disabled={!llmAvailable}
                          onClick={() => onSelectUploadedAndIngest(item.documentId!)}
                          title={
                            llmAvailable
                              ? 'Open and extract claims from this document'
                              : 'Local AI (Ollama) is offline'
                          }
                          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium bg-[#D97757] text-[#141413] hover:bg-[#E28F73] disabled:opacity-40"
                        >
                          <Cpu className="w-3 h-3" />
                          <span>Extract</span>
                        </button>
                      )}
                    </>
                  )}
                  {item.status === 'error' && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#E07A7A] max-w-md truncate">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span title={item.errorMessage}>{item.errorMessage}</span>
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
