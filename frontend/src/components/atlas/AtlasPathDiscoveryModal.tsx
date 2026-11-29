import React, { useState } from 'react';
import {
  X,
  GitFork,
  Play,
  Info,
} from 'lucide-react';
import { Entity, Claim } from '../../types';
import { findSimplePaths, DiscoveredPath } from '../graph/graphCommon';

interface AtlasPathDiscoveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  entities: Entity[];
  claims: Claim[];
  onPlayPathCinematic: (path: DiscoveredPath) => void;
  onHighlightPath: (path: DiscoveredPath) => void;
}

export const AtlasPathDiscoveryModal: React.FC<AtlasPathDiscoveryModalProps> = ({
  isOpen,
  onClose,
  entities,
  claims,
  onPlayPathCinematic,
  onHighlightPath,
}) => {
  const [startEntityId, setStartEntityId] = useState<string>(entities[0]?.id || '');
  const [endEntityId, setEndEntityId] = useState<string>(entities[1]?.id || '');
  const [maxHops, setMaxHops] = useState<number>(3);
  const [discoveredPaths, setDiscoveredPaths] = useState<DiscoveredPath[]>([]);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [selectedPathIndex, setSelectedPathIndex] = useState<number>(0);

  if (!isOpen) return null;

  const handleDiscover = () => {
    if (!startEntityId || !endEntityId) return;
    const paths = findSimplePaths(startEntityId, endEntityId, entities, claims, maxHops);
    setDiscoveredPaths(paths);
    setHasSearched(true);
    setSelectedPathIndex(0);
    if (paths.length > 0) {
      onHighlightPath(paths[0]);
    }
  };

  const handleSelectPath = (idx: number) => {
    setSelectedPathIndex(idx);
    if (discoveredPaths[idx]) {
      onHighlightPath(discoveredPaths[idx]);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-xl bg-[#1B1B19] border border-[#343430] rounded-2xl shadow-2xl overflow-hidden flex flex-col text-xs text-[#F0EEE6]">
        {/* Header */}
        <div className="p-4 border-b border-[#343430] flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-lg bg-[#242422] border border-[#343430]">
              <GitFork className="w-4 h-4 text-[#D97757]" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#F0EEE6]">Path Discovery</h3>
              <p className="text-[11px] text-[#A6A59F]">Find multi-hop connectivity between any two entities.</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Inputs */}
        <div className="p-4 space-y-3 bg-[#141413]">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono text-[#A6A59F] uppercase mb-1">
                Starting Entity
              </label>
              <select
                value={startEntityId}
                onChange={(e) => setStartEntityId(e.target.value)}
                className="w-full p-2 rounded-lg bg-[#1B1B19] border border-[#343430] text-xs text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
              >
                {entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.canonical_name} ({e.type})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-mono text-[#A6A59F] uppercase mb-1">
                Destination Entity
              </label>
              <select
                value={endEntityId}
                onChange={(e) => setEndEntityId(e.target.value)}
                className="w-full p-2 rounded-lg bg-[#1B1B19] border border-[#343430] text-xs text-[#F0EEE6] focus:outline-none focus:border-[#D97757]"
              >
                {entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.canonical_name} ({e.type})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center space-x-2">
              <span className="text-[11px] text-[#A6A59F]">Max Traversal Depth:</span>
              {[1, 2, 3, 4].map((d) => (
                <button
                  key={d}
                  onClick={() => setMaxHops(d)}
                  className={`px-2 py-0.5 rounded text-xs font-mono transition-colors ${
                    maxHops === d
                      ? 'bg-[#D97757] text-white font-semibold'
                      : 'bg-[#1B1B19] text-[#A6A59F] hover:text-[#F0EEE6] border border-[#343430]'
                  }`}
                >
                  {d} {d === 1 ? 'hop' : 'hops'}
                </button>
              ))}
            </div>

            <button
              onClick={handleDiscover}
              className="px-4 py-1.5 rounded-lg bg-[#D97757] hover:bg-[#E28F73] text-white font-medium transition-colors shadow-sm"
            >
              Discover Paths
            </button>
          </div>
        </div>

        {/* Results */}
        <div className="p-4 flex-1 overflow-y-auto max-h-80 space-y-3">
          {hasSearched && discoveredPaths.length === 0 && (
            <div className="text-center py-8 text-[#A6A59F] space-y-1">
              <p className="font-medium text-[#F0EEE6]">No connecting path found within {maxHops} hops.</p>
              <p className="text-[11px]">These entities reside in different topological components or require deeper traversal.</p>
            </div>
          )}

          {discoveredPaths.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono text-[#A6A59F] uppercase">
                  Found {discoveredPaths.length} Valid Path{discoveredPaths.length > 1 ? 's' : ''}
                </span>
                <button
                  onClick={() => onPlayPathCinematic(discoveredPaths[selectedPathIndex])}
                  className="flex items-center space-x-1.5 px-3 py-1 rounded-lg bg-[#242422] hover:bg-[#343430] border border-[#D97757]/60 text-[#D97757] font-medium transition-colors"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Cinematic Playback</span>
                </button>
              </div>

              {/* Path List */}
              <div className="space-y-2">
                {discoveredPaths.map((p, idx) => (
                  <div
                    key={idx}
                    onClick={() => handleSelectPath(idx)}
                    className={`p-3 rounded-xl border transition-all cursor-pointer space-y-2 ${
                      selectedPathIndex === idx
                        ? 'bg-[#242422] border-[#D97757] shadow-md'
                        : 'bg-[#141413] border-[#343430] hover:border-[#A6A59F]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-[#D97757] font-semibold">Path {idx + 1} ({p.pathLength} hops)</span>
                      <span className="text-[#A6A59F]">{p.nodes.length} entities</span>
                    </div>

                    {/* Step Chain */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {p.nodes.map((node, nIdx) => (
                        <React.Fragment key={node.id}>
                          <span className="px-2 py-0.5 rounded bg-[#1B1B19] border border-[#343430] text-[#F0EEE6] font-medium">
                            {node.canonical_name}
                          </span>
                          {nIdx < p.claims.length && (
                            <span className="flex items-center space-x-1 text-[10px] font-mono text-[#D97757]">
                              <span>—[{p.claims[nIdx].predicate}]→</span>
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-2.5 rounded-lg bg-[#141413] border border-[#343430]/60 flex items-start space-x-2 text-[11px] text-[#A6A59F]">
                <Info className="w-3.5 h-3.5 text-[#D97757] shrink-0 mt-0.5" />
                <p>
                  Discovered graph connectivity reflects ontological claims present in the corpus, not a formal causal proof.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
