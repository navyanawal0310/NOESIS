import React, { useState } from 'react';
import {
  Network,
  Table2,
  Clock,
  Share2,
  Download,
  MoreHorizontal,
  Check,
  FileJson,
  FileSpreadsheet,
  Image as ImageIcon,
} from 'lucide-react';

export type AtlasViewMode = 'graph' | 'table' | 'timeline';

interface AtlasHeaderProps {
  viewMode: AtlasViewMode;
  onViewModeChange: (mode: AtlasViewMode) => void;
  onExportPNG: () => void;
  onExportJSON: () => void;
  onExportEntitiesCSV: () => void;
  onExportClaimsCSV: () => void;
}

export const AtlasHeader: React.FC<AtlasHeaderProps> = ({
  viewMode,
  onViewModeChange,
  onExportPNG,
  onExportJSON,
  onExportEntitiesCSV,
  onExportClaimsCSV,
}) => {
  const [showExportMenu, setShowExportMenu] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  return (
    <div className="px-6 pt-5 pb-3 border-b border-[#343430] bg-[#141413] flex flex-wrap items-center justify-between gap-4 z-20">
      {/* Title & Editorial Subtitle */}
      <div>
        <div className="flex items-center space-x-3">
          <h1 className="text-2xl font-serif font-medium tracking-tight text-[#F0EEE6]">
            Knowledge Atlas
          </h1>
          <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-[#242422] text-[#A6A59F] border border-[#343430]">
            Topology Substrate
          </span>
        </div>
        <p className="text-xs text-[#A6A59F] mt-1 font-sans">
          A comprehensive map of entities, claims and evidence across your corpus.
        </p>
      </div>

      {/* Right Controls: View Switcher & Action Buttons */}
      <div className="flex items-center space-x-3">
        {/* View Mode Switcher Pill */}
        <div className="flex items-center p-0.5 rounded-lg bg-[#1B1B19] border border-[#343430] shadow-sm">
          <button
            onClick={() => onViewModeChange('graph')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              viewMode === 'graph'
                ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            <Network className={`w-3.5 h-3.5 ${viewMode === 'graph' ? 'text-[#D97757]' : 'text-[#A6A59F]'}`} />
            <span>Graph</span>
          </button>
          <button
            onClick={() => onViewModeChange('table')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              viewMode === 'table'
                ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            <Table2 className={`w-3.5 h-3.5 ${viewMode === 'table' ? 'text-[#D97757]' : 'text-[#A6A59F]'}`} />
            <span>Table</span>
          </button>
          <button
            onClick={() => onViewModeChange('timeline')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              viewMode === 'timeline'
                ? 'bg-[#242422] text-[#F0EEE6] shadow-sm'
                : 'text-[#A6A59F] hover:text-[#F0EEE6]'
            }`}
          >
            <Clock className={`w-3.5 h-3.5 ${viewMode === 'timeline' ? 'text-[#D97757]' : 'text-[#A6A59F]'}`} />
            <span>Timeline</span>
          </button>
        </div>

        {/* Action Buttons: Share, Export, More */}
        <div className="flex items-center space-x-1.5 relative">
          <button
            onClick={handleShare}
            className="p-1.5 rounded-lg bg-[#1B1B19] hover:bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
            title={copiedLink ? 'Link Copied!' : 'Share Workspace View'}
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setShowExportMenu(!showExportMenu)}
            className="p-1.5 rounded-lg bg-[#1B1B19] hover:bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
            title="Export Graph or Tabular Data"
          >
            <Download className="w-4 h-4" />
          </button>

          {/* Export Dropdown Menu */}
          {showExportMenu && (
            <div className="absolute right-0 top-10 w-52 rounded-xl bg-[#1B1B19] border border-[#343430] shadow-2xl p-1.5 z-50 text-xs text-[#F0EEE6] animate-in fade-in slide-in-from-top-1 duration-150">
              <div className="px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wider text-[#A6A59F] border-b border-[#343430]/60 mb-1">
                Export Options
              </div>
              <button
                onClick={() => {
                  onExportPNG();
                  setShowExportMenu(false);
                }}
                className="w-full flex items-center space-x-2 px-2.5 py-1.5 rounded-lg hover:bg-[#242422] text-left transition-colors"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#D97757]" />
                <span>Export Graph as PNG</span>
              </button>
              <button
                onClick={() => {
                  onExportJSON();
                  setShowExportMenu(false);
                }}
                className="w-full flex items-center space-x-2 px-2.5 py-1.5 rounded-lg hover:bg-[#242422] text-left transition-colors"
              >
                <FileJson className="w-3.5 h-3.5 text-[#6B8AFD]" />
                <span>Export Topology as JSON</span>
              </button>
              <button
                onClick={() => {
                  onExportEntitiesCSV();
                  setShowExportMenu(false);
                }}
                className="w-full flex items-center space-x-2 px-2.5 py-1.5 rounded-lg hover:bg-[#242422] text-left transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#5E9E7C]" />
                <span>Export Entities as CSV</span>
              </button>
              <button
                onClick={() => {
                  onExportClaimsCSV();
                  setShowExportMenu(false);
                }}
                className="w-full flex items-center space-x-2 px-2.5 py-1.5 rounded-lg hover:bg-[#242422] text-left transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#D99B43]" />
                <span>Export Claims as CSV</span>
              </button>
            </div>
          )}

          <button
            className="p-1.5 rounded-lg bg-[#1B1B19] hover:bg-[#242422] border border-[#343430] text-[#A6A59F] hover:text-[#F0EEE6] transition-colors"
            title="More Options"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
