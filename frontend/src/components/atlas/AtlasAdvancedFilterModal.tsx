import React from 'react';
import { X, Filter, RotateCcw } from 'lucide-react';
import { EntityType } from '../../types';

export interface AdvancedFilterState {
  entityTypes: Record<EntityType, boolean>;
  selectedPredicates: Set<string>;
  polarity: 'ALL' | 'affirmed' | 'negated';
  contradictionOnly: boolean;
  minConfidence: number;
  hasEvidenceOnly: boolean;
}

interface AtlasAdvancedFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  filters: AdvancedFilterState;
  onFiltersChange: (newFilters: AdvancedFilterState) => void;
  onResetFilters: () => void;
  availablePredicates: string[];
}

export const AtlasAdvancedFilterModal: React.FC<AtlasAdvancedFilterModalProps> = ({
  isOpen,
  onClose,
  filters,
  onFiltersChange,
  onResetFilters,
  availablePredicates,
}) => {
  if (!isOpen) return null;

  const handlePredicateToggle = (p: string) => {
    const next = new Set(filters.selectedPredicates);
    if (next.has(p)) {
      next.delete(p);
    } else {
      next.add(p);
    }
    onFiltersChange({
      ...filters,
      selectedPredicates: next,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-lg bg-[#1B1B19] border border-[#343430] rounded-2xl shadow-2xl overflow-hidden flex flex-col text-xs text-[#F0EEE6]">
        {/* Header */}
        <div className="p-4 border-b border-[#343430] flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Filter className="w-4 h-4 text-[#D97757]" />
            <h3 className="text-sm font-semibold text-[#F0EEE6]">Advanced Graph Filters</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Controls */}
        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* Polarity Filter */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-mono uppercase text-[#A6A59F]">Claim Polarity</label>
            <div className="flex items-center space-x-2">
              {(['ALL', 'affirmed', 'negated'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => onFiltersChange({ ...filters, polarity: p })}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    filters.polarity === p
                      ? 'bg-[#242422] border-[#D97757] text-[#F0EEE6]'
                      : 'bg-[#141413] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
                  }`}
                >
                  {p === 'ALL' ? 'All Polarities' : p.charAt(0).toUpperCase() + p.slice(1)}
                </button>
              ))}
            </div>
          </div>

          {/* Contradiction & Evidence Flags */}
          <div className="space-y-2 pt-2 border-t border-[#343430]">
            <label className="text-[11px] font-mono uppercase text-[#A6A59F]">Evidence & Consistency</label>
            <div className="space-y-2">
              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.contradictionOnly}
                  onChange={(e) => onFiltersChange({ ...filters, contradictionOnly: e.target.checked })}
                  className="rounded border-[#343430] bg-[#141413] text-[#D97757] focus:ring-0"
                />
                <span className="text-xs text-[#F0EEE6]">Show contested / contradictory claims only</span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.hasEvidenceOnly}
                  onChange={(e) => onFiltersChange({ ...filters, hasEvidenceOnly: e.target.checked })}
                  className="rounded border-[#343430] bg-[#141413] text-[#D97757] focus:ring-0"
                />
                <span className="text-xs text-[#F0EEE6]">Show claims with supporting quotation evidence only</span>
              </label>
            </div>
          </div>

          {/* Predicates Selection */}
          <div className="space-y-1.5 pt-2 border-t border-[#343430]">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-mono uppercase text-[#A6A59F]">
                Predicates ({filters.selectedPredicates.size > 0 ? filters.selectedPredicates.size : 'All'} active)
              </label>
              {filters.selectedPredicates.size > 0 && (
                <button
                  onClick={() => onFiltersChange({ ...filters, selectedPredicates: new Set() })}
                  className="text-[10px] text-[#D97757] hover:underline"
                >
                  Clear Predicates
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1 rounded-lg bg-[#141413] border border-[#343430]">
              {availablePredicates.map((p) => {
                const isActive = filters.selectedPredicates.has(p);
                return (
                  <button
                    key={p}
                    onClick={() => handlePredicateToggle(p)}
                    className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                      isActive
                        ? 'bg-[#242422] border-[#D97757] text-[#D97757]'
                        : 'bg-[#1B1B19] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#343430] bg-[#141413] flex items-center justify-between">
          <button
            onClick={onResetFilters}
            className="flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#D97757]" />
            <span>Reset All</span>
          </button>

          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#E28F73] text-white font-medium transition-colors"
          >
            Apply Filters
          </button>
        </div>
      </div>
    </div>
  );
};
