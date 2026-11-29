import React, { useState } from 'react';
import {
  Network,
  FileText,
  AlertTriangle,
  BookOpen,
  Sparkles,
  Info,
} from 'lucide-react';
import { GraphAnalyticsMetrics } from '../graph/graphCommon';

interface AtlasAnalyticsFooterProps {
  metrics: GraphAnalyticsMetrics;
  onSelectContradictions: () => void;
  onFocusCentralEntity: (entityId: string) => void;
}

export const AtlasAnalyticsFooter: React.FC<AtlasAnalyticsFooterProps> = ({
  metrics,
  onSelectContradictions,
  onFocusCentralEntity,
}) => {
  const [showCoverageTooltip, setShowCoverageTooltip] = useState<boolean>(false);

  return (
    <div className="px-6 py-2.5 border-t border-[#343430] bg-[#141413] flex flex-wrap items-center justify-between gap-4 text-xs z-20">
      {/* Left: Core Graph Metrics Strip */}
      <div className="flex items-center space-x-6">
        <div className="flex items-center space-x-2 text-[#F0EEE6]">
          <Network className="w-4 h-4 text-[#D97757]" />
          <div>
            <span className="font-semibold">{metrics.visibleEntities}</span>
            <span className="text-[#A6A59F] ml-1">
              {metrics.visibleEntities === metrics.totalEntities ? 'Entities' : `/ ${metrics.totalEntities} Entities`}
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-2 text-[#F0EEE6]">
          <FileText className="w-4 h-4 text-[#6B8AFD]" />
          <div>
            <span className="font-semibold">{metrics.visibleClaims}</span>
            <span className="text-[#A6A59F] ml-1">
              {metrics.visibleClaims === metrics.totalClaims ? 'Claims' : `/ ${metrics.totalClaims} Claims`}
            </span>
          </div>
        </div>

        <button
          onClick={onSelectContradictions}
          className="flex items-center space-x-2 text-[#F0EEE6] hover:text-red-300 transition-colors group cursor-pointer"
          title="Highlight Contradictory Claims"
        >
          <AlertTriangle className="w-4 h-4 text-red-400 group-hover:scale-110 transition-transform" />
          <div>
            <span className="font-semibold text-red-400">{metrics.contradictionsCount}</span>
            <span className="text-[#A6A59F] ml-1">Contradictions</span>
          </div>
        </button>

        <div className="flex items-center space-x-2 text-[#F0EEE6]">
          <BookOpen className="w-4 h-4 text-[#5E9E7C]" />
          <div>
            <span className="font-semibold">{metrics.sourcesCount}</span>
            <span className="text-[#A6A59F] ml-1">Sources</span>
          </div>
        </div>
      </div>

      {/* Center: Corpus Coverage Bar */}
      <div className="hidden lg:flex items-center space-x-3 px-4 py-1.5 rounded-lg bg-[#1B1B19] border border-[#343430] relative">
        <div className="flex items-center space-x-1.5 text-[#A6A59F] text-xs">
          <span>Corpus Coverage</span>
          <button
            onMouseEnter={() => setShowCoverageTooltip(true)}
            onMouseLeave={() => setShowCoverageTooltip(false)}
            className="text-[#A6A59F] hover:text-[#F0EEE6]"
          >
            <Info className="w-3 h-3" />
          </button>
        </div>

        <div className="w-32 h-2 rounded-full bg-[#242422] overflow-hidden border border-[#343430]">
          <div
            className="h-full bg-[#D97757] rounded-full transition-all duration-500"
            style={{ width: `${metrics.corpusCoveragePercent}%` }}
          />
        </div>

        <span className="font-mono text-xs font-semibold text-[#F0EEE6]">
          {metrics.corpusCoveragePercent}%
        </span>

        {/* Coverage Formula Tooltip */}
        {showCoverageTooltip && (
          <div className="absolute bottom-10 left-0 w-64 p-2 rounded-lg bg-[#242422] border border-[#343430] shadow-xl text-[11px] text-[#A6A59F] z-50 animate-in fade-in">
            <span className="font-semibold text-[#F0EEE6]">Corpus Provenance Ratio:</span>
            <p className="mt-0.5">
              Numerator: Evidence-backed claims ({Math.round(metrics.totalClaims * metrics.evidenceBackedRatio)})
              <br />
              Denominator: Total claims ({metrics.totalClaims})
            </p>
          </div>
        )}
      </div>

      {/* Right: Key Insights Card */}
      <div className="flex items-center space-x-3 px-3.5 py-1.5 rounded-lg bg-[#1B1B19] border border-[#343430] text-xs">
        <div className="flex items-center space-x-1.5 text-[#D97757] font-medium">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Key Insights</span>
        </div>

        <div className="h-3 w-px bg-[#343430]" />

        <div className="flex items-center space-x-4 text-[#A6A59F] text-[11px]">
          <button
            onClick={onSelectContradictions}
            className="hover:text-red-300 transition-colors text-left flex items-center space-x-1"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-red-400"></span>
            <span>{metrics.contradictionsCount} contradictory claims detected</span>
          </button>

          {metrics.mostConnectedEntity && (
            <button
              onClick={() => onFocusCentralEntity(metrics.mostConnectedEntity!.entity.id)}
              className="hover:text-[#F0EEE6] transition-colors text-left flex items-center space-x-1"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#D97757]"></span>
              <span>
                {metrics.mostConnectedEntity.entity.canonical_name} is central ({metrics.mostConnectedEntity.degree} links)
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
