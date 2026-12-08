import React from 'react';
import {
  Archive,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { VaultDocStatus } from './vaultUtils';

export type VaultStatusFilter = 'all' | VaultDocStatus;

interface VaultHeaderProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter: VaultStatusFilter;
  onStatusFilterChange: (status: VaultStatusFilter) => void;
  statusCounts: {
    all: number;
    indexed: number;
    processing: number;
    failed: number;
  };
  showLibrary: boolean;
  onToggleLibrary: () => void;
  showInspector: boolean;
  onToggleInspector: () => void;
  showUploadDrawer: boolean;
  onToggleUploadDrawer: () => void;
}

export const VaultHeader: React.FC<VaultHeaderProps> = ({
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  statusCounts,
  showLibrary,
  onToggleLibrary,
  showInspector,
  onToggleInspector,
  showUploadDrawer,
  onToggleUploadDrawer,
}) => {
  const filters: Array<{ id: VaultStatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'All sources', count: statusCounts.all },
    { id: 'indexed', label: 'Indexed', count: statusCounts.indexed },
    { id: 'processing', label: 'Processing', count: statusCounts.processing },
    { id: 'failed', label: 'Failed', count: statusCounts.failed },
  ];

  return (
    <div className="h-12 flex-shrink-0 border-b border-[#343430] bg-[#1B1B19] px-4 flex items-center justify-between gap-3 select-none">
      {/* Left: Library Toggle, Title & Search */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onToggleLibrary}
          aria-pressed={showLibrary}
          title={showLibrary ? 'Collapse document library' : 'Expand document library'}
          className={`p-1.5 rounded-md border transition-colors ${
            showLibrary
              ? 'border-[#343430] bg-[#242422] text-[#F0EEE6]'
              : 'border-transparent text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422]'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="hidden xl:flex items-center gap-2 pr-2 border-r border-[#343430]">
          <Archive className="w-4 h-4 text-[#D97757]" />
          <span className="text-[13px] font-medium text-[#F0EEE6] tracking-tight whitespace-nowrap">
            Source Vault
          </span>
        </div>

        <div className="relative w-44 sm:w-56 lg:w-64">
          <Search className="w-3.5 h-3.5 text-[#A6A59F] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search sources by title..."
            aria-label="Search sources by title"
            className="w-full h-8 rounded-md border border-[#343430] bg-[#141413] pl-8 pr-7 text-[12px] text-[#F0EEE6] placeholder-[#787771] focus:outline-none focus:border-[#D97757] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#A6A59F] hover:text-[#F0EEE6]"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Center: Status Filter Pills with actual counts */}
      <div className="hidden md:flex items-center gap-1 rounded-lg border border-[#343430] bg-[#141413] p-0.5">
        {filters.map((f) => {
          const active = statusFilter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onStatusFilterChange(f.id)}
              className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                active
                  ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                  : 'text-[#A6A59F] hover:text-[#F0EEE6]'
              }`}
            >
              <span>{f.label}</span>
              <span
                className={`text-[10.5px] px-1.5 py-0.2 rounded-full ${
                  active ? 'bg-[#343430] text-[#F0EEE6]' : 'text-[#787771]'
                }`}
              >
                {f.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Right: Add Sources CTA & Inspector Toggle */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <button
          type="button"
          onClick={onToggleUploadDrawer}
          aria-expanded={showUploadDrawer}
          className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-[12px] font-medium transition-colors ${
            showUploadDrawer
              ? 'bg-[#242422] border border-[#D97757] text-[#F0EEE6]'
              : 'bg-[#D97757] hover:bg-[#E28F73] text-[#141413]'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add sources</span>
        </button>

        <button
          type="button"
          onClick={onToggleInspector}
          aria-pressed={showInspector}
          title={showInspector ? 'Collapse knowledge inspector' : 'Expand knowledge inspector'}
          className={`p-1.5 rounded-md border transition-colors ${
            showInspector
              ? 'border-[#343430] bg-[#242422] text-[#F0EEE6]'
              : 'border-transparent text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422]'
          }`}
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
