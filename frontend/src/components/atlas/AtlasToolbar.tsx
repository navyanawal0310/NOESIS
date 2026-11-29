import React, { useState, useRef, useEffect } from 'react';
import {
  Network,
  Layers,
  Search,
  Filter,
  Maximize2,
  Minimize2,
  GitFork,
  X,
} from 'lucide-react';
import { Entity, Claim } from '../../types';

interface AtlasToolbarProps {
  graphRepresentation: 'semantic' | 'evidence';
  onGraphRepresentationChange: (mode: 'semantic' | 'evidence') => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  entities: Entity[];
  claims: Claim[];
  onSelectEntity: (entity: Entity) => void;
  selectedPredicate: string;
  onPredicateChange: (pred: string) => void;
  availablePredicates: string[];
  layoutMode: string;
  onLayoutModeChange: (layout: string) => void;
  onOpenAdvancedFilters: () => void;
  hasActiveFilters: boolean;
  onOpenPathDiscovery: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const AtlasToolbar: React.FC<AtlasToolbarProps> = ({
  graphRepresentation,
  onGraphRepresentationChange,
  searchQuery,
  onSearchChange,
  entities,
  claims,
  onSelectEntity,
  selectedPredicate,
  onPredicateChange,
  availablePredicates,
  layoutMode,
  onLayoutModeChange,
  onOpenAdvancedFilters,
  hasActiveFilters,
  onOpenPathDiscovery,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const [isSearchFocused, setIsSearchFocused] = useState<boolean>(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filter matched entities & claims
  const searchMatches = React.useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase();
    const matchedEnts = entities
      .filter((e) => e.canonical_name.toLowerCase().includes(q) || e.aliases.some((a) => a.toLowerCase().includes(q)))
      .slice(0, 6);
    return matchedEnts;
  }, [searchQuery, entities]);

  return (
    <div className="px-6 py-2.5 border-b border-[#343430] bg-[#1B1B19]/90 backdrop-blur-md flex flex-wrap items-center justify-between gap-3 text-xs z-10">
      {/* Left: Mode Capsule & Search Bar */}
      <div className="flex items-center space-x-3 flex-1 min-w-[320px]">
        {/* Representation Capsule */}
        <div className="flex items-center p-0.5 rounded-lg bg-[#141413] border border-[#343430] shadow-sm">
          <button
            onClick={() => onGraphRepresentationChange('semantic')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              graphRepresentation === 'semantic'
                ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            <Network className={`w-3.5 h-3.5 ${graphRepresentation === 'semantic' ? 'text-[#D97757]' : 'text-[#A6A59F]'}`} />
            <span>Semantic Graph</span>
          </button>
          <button
            onClick={() => onGraphRepresentationChange('evidence')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              graphRepresentation === 'evidence'
                ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            <Layers className={`w-3.5 h-3.5 ${graphRepresentation === 'evidence' ? 'text-[#D97757]' : 'text-[#A6A59F]'}`} />
            <span>Evidence Substrate</span>
          </button>
        </div>

        {/* Global Entity Search with Dropdown */}
        <div ref={searchContainerRef} className="relative flex-1 max-w-sm">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#A6A59F] absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onFocus={() => setIsSearchFocused(true)}
              placeholder="Find an entity, claim or relationship..."
              className="w-full pl-9 pr-8 py-1.5 bg-[#141413] border border-[#343430] focus:border-[#D97757] rounded-lg text-xs text-[#F0EEE6] placeholder-[#A6A59F]/60 focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange('')}
                className="absolute right-2.5 top-2.5 text-[#A6A59F] hover:text-[#F0EEE6]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Autocomplete Dropdown */}
          {isSearchFocused && searchMatches.length > 0 && (
            <div className="absolute left-0 right-0 top-10 rounded-xl bg-[#1B1B19] border border-[#343430] shadow-2xl p-1.5 z-50 text-xs text-[#F0EEE6] animate-in fade-in slide-in-from-top-1 duration-150">
              <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-[#A6A59F]">
                Matching Entities ({searchMatches.length})
              </div>
              {searchMatches.map((ent) => (
                <button
                  key={ent.id}
                  onClick={() => {
                    onSelectEntity(ent);
                    setIsSearchFocused(false);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[#242422] text-left transition-colors"
                >
                  <div className="flex items-center space-x-2">
                    <span className="w-2 h-2 rounded-full bg-[#D97757]"></span>
                    <span className="font-medium text-[#F0EEE6]">{ent.canonical_name}</span>
                  </div>
                  <span className="text-[10px] font-mono text-[#A6A59F] uppercase">{ent.type}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Predicate Filter, Layout Picker, Path Discovery, Advanced Filter, Fullscreen */}
      <div className="flex items-center space-x-2.5">
        {/* Predicate Selector Dropdown */}
        <div className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-[#141413] border border-[#343430] text-[#A6A59F]">
          <span className="text-[11px]">Predicate:</span>
          <select
            value={selectedPredicate}
            onChange={(e) => onPredicateChange(e.target.value)}
            className="bg-transparent text-xs text-[#F0EEE6] focus:outline-none cursor-pointer"
          >
            <option value="ALL" className="bg-[#1B1B19] text-[#F0EEE6]">
              All ({claims.length})
            </option>
            {availablePredicates.map((p) => (
              <option key={p} value={p} className="bg-[#1B1B19] text-[#F0EEE6]">
                {p}
              </option>
            ))}
          </select>
        </div>

        {/* Layout Selector Dropdown */}
        <div className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-[#141413] border border-[#343430] text-[#A6A59F]">
          <span className="text-[11px]">Layout:</span>
          <select
            value={layoutMode}
            onChange={(e) => onLayoutModeChange(e.target.value)}
            className="bg-transparent text-xs text-[#F0EEE6] focus:outline-none cursor-pointer"
          >
            <option value="cose" className="bg-[#1B1B19] text-[#F0EEE6]">
              Force-Directed
            </option>
            <option value="radial" className="bg-[#1B1B19] text-[#F0EEE6]">
              Concentric Radial
            </option>
            <option value="hierarchical" className="bg-[#1B1B19] text-[#F0EEE6]">
              Hierarchical Tree
            </option>
            <option value="circle" className="bg-[#1B1B19] text-[#F0EEE6]">
              Circular Ring
            </option>
          </select>
        </div>

        {/* Path Discovery Button */}
        <button
          onClick={onOpenPathDiscovery}
          className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg bg-[#141413] hover:bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
          title="Discover Multi-Hop Paths Between Entities"
        >
          <GitFork className="w-3.5 h-3.5 text-[#D97757]" />
          <span className="hidden sm:inline text-xs">Path</span>
        </button>

        {/* Advanced Filters Button */}
        <button
          onClick={onOpenAdvancedFilters}
          className={`relative p-1.5 rounded-lg border transition-colors ${
            hasActiveFilters
              ? 'bg-[#242422] border-[#D97757] text-[#D97757]'
              : 'bg-[#141413] hover:bg-[#242422] border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6]'
          }`}
          title="Advanced Exploration Filters"
        >
          <Filter className="w-4 h-4" />
          {hasActiveFilters && (
            <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#D97757]"></span>
          )}
        </button>

        {/* Fullscreen Button */}
        <button
          onClick={onToggleFullscreen}
          className="p-1.5 rounded-lg bg-[#141413] hover:bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
          title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Canvas'}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};
