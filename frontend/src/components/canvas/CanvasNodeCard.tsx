import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileText,
  FlaskConical,
  GitBranch,
  Lightbulb,
  Link2,
  Quote,
  ShieldAlert,
  Sparkles,
  StickyNote,
} from 'lucide-react';
import { CanvasNode, CanvasNodeType } from '../../types';

export const NODE_STYLE_MAP: Record<
  CanvasNodeType,
  {
    label: string;
    accent: string;
    badgeBg: string;
    borderClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  ENTITY: {
    label: 'Entity',
    accent: '#6B8AFD',
    badgeBg: 'bg-[#6B8AFD]/15 text-[#BFDBFE]',
    borderClass: 'border-[#6B8AFD]/45',
    icon: Cpu,
  },
  CLAIM: {
    label: 'Claim',
    accent: '#D97757',
    badgeBg: 'bg-[#D97757]/15 text-[#FDBA74]',
    borderClass: 'border-[#D97757]/45',
    icon: GitBranch,
  },
  DOCUMENT: {
    label: 'Document',
    accent: '#4B93A6',
    badgeBg: 'bg-[#4B93A6]/15 text-[#A5F3FC]',
    borderClass: 'border-[#4B93A6]/45',
    icon: FileText,
  },
  EVIDENCE: {
    label: 'Evidence',
    accent: '#5E9E7C',
    badgeBg: 'bg-[#5E9E7C]/15 text-[#A7F3D0]',
    borderClass: 'border-[#5E9E7C]/45',
    icon: Quote,
  },
  FINDING: {
    label: 'Finding',
    accent: '#34D399',
    badgeBg: 'bg-[#34D399]/15 text-[#A7F3D0]',
    borderClass: 'border-[#34D399]/45',
    icon: Bookmark,
  },
  DISCOVERY: {
    label: 'Discovery',
    accent: '#A78BFA',
    badgeBg: 'bg-[#A78BFA]/15 text-[#DDD6FE]',
    borderClass: 'border-[#A78BFA]/45',
    icon: Sparkles,
  },
  HYPOTHESIS: {
    label: 'Hypothesis',
    accent: '#D97757',
    badgeBg: 'bg-[#D97757]/20 text-[#FDE68A]',
    borderClass: 'border-dashed border-[#D97757]/60',
    icon: Lightbulb,
  },
  ANALYST_NOTE: {
    label: 'Analyst Note',
    accent: '#E3B065',
    badgeBg: 'bg-[#E3B065]/15 text-[#FDE68A]',
    borderClass: 'border-dashed border-[#E3B065]/50',
    icon: StickyNote,
  },
  RESEARCH_TASK: {
    label: 'Research Task',
    accent: '#60A5FA',
    badgeBg: 'bg-[#60A5FA]/15 text-[#BFDBFE]',
    borderClass: 'border-dashed border-[#60A5FA]/50',
    icon: CheckSquare,
  },
  CONFLICT: {
    label: 'Conflict',
    accent: '#F43F5E',
    badgeBg: 'bg-[#F43F5E]/15 text-[#FDA4AF]',
    borderClass: 'border-[#F43F5E]/50',
    icon: ShieldAlert,
  },
  EXPERIMENT: {
    label: 'Experiment',
    accent: '#D99B43',
    badgeBg: 'bg-[#D99B43]/15 text-[#FDE68A]',
    borderClass: 'border-[#D99B43]/45',
    icon: FlaskConical,
  },
};

interface CanvasNodeCardProps {
  node: CanvasNode;
  selected: boolean;
  isConnectSource: boolean;
  hasUnresolvedRef: boolean;
  onPointerDownDrag: (e: React.PointerEvent, node: CanvasNode) => void;
  onPointerDownResize: (e: React.PointerEvent, node: CanvasNode) => void;
  onToggleExpand: (nodeId: string) => void;
  onStartConnect: (nodeId: string) => void;
}

export const CanvasNodeCard: React.FC<CanvasNodeCardProps> = ({
  node,
  selected,
  isConnectSource,
  hasUnresolvedRef,
  onPointerDownDrag,
  onPointerDownResize,
  onToggleExpand,
  onStartConnect,
}) => {
  const meta = NODE_STYLE_MAP[node.node_type] || NODE_STYLE_MAP.ANALYST_NOTE;
  const Icon = meta.icon;

  return (
    <div
      data-canvas-node={node.node_id}
      style={{
        left: `${node.x}px`,
        top: `${node.y}px`,
        width: `${node.width}px`,
        minHeight: `${node.height}px`,
        borderColor: selected ? '#F0EEE6' : node.color || undefined,
      }}
      onPointerDown={(e) => onPointerDownDrag(e, node)}
      className={`absolute rounded-xl border bg-[#1B1B19]/95 shadow-lg select-none flex flex-col justify-between transition-shadow cursor-grab active:cursor-grabbing ${
        meta.borderClass
      } ${selected ? 'ring-2 ring-[#D97757] z-20' : 'z-10'} ${
        isConnectSource ? 'ring-2 ring-[#34D399]' : ''
      }`}
    >
      {/* Header strip */}
      <div className="px-3 pt-2.5 pb-1.5 flex items-center justify-between gap-1.5 border-b border-[#2C2C28]">
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono ${meta.badgeBg}`}>
          <Icon className="w-3 h-3" />
          <span>{meta.label}</span>
        </span>
        <div className="flex items-center gap-1">
          {node.is_user_created && (
            <span className="px-1 py-0.5 rounded bg-[#242422] text-[9px] font-mono text-[#A6A59F]">
              Note/User
            </span>
          )}
          {hasUnresolvedRef && (
            <span
              title="Referenced knowledge missing from active graph"
              className="text-[#E3B065]"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </span>
          )}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onStartConnect(node.node_id);
            }}
            title="Connect to another node"
            className={`p-1 rounded hover:bg-[#2A2A26] ${
              isConnectSource ? 'text-[#34D399]' : 'text-[#8C8A82] hover:text-[#F0EEE6]'
            }`}
          >
            <Link2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(node.node_id);
            }}
            aria-label={node.is_expanded ? 'Collapse node details' : 'Expand node details'}
            className="p-1 rounded text-[#8C8A82] hover:text-[#F0EEE6] hover:bg-[#2A2A26]"
          >
            {node.is_expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="px-3 py-2 space-y-1 flex-1">
        <div className="text-[12.5px] font-semibold text-[#F0EEE6] leading-snug line-clamp-2">
          {node.title}
        </div>
        {node.subtitle && (
          <div className="text-[11px] text-[#A6A59F] leading-snug line-clamp-2">
            {node.subtitle}
          </div>
        )}

        {node.is_expanded && (
          <div className="pt-1.5 mt-1.5 border-t border-[#262623] space-y-1 text-[10.5px] text-[#B0AEA6]">
            {node.reference_id && (
              <div className="font-mono text-[9.5px] text-[#7E7C75] truncate">
                Ref: {node.reference_id}
              </div>
            )}
            {node.notes && <p className="text-[#E6E4DC] leading-snug">{node.notes}</p>}
            {node.document_ids.length > 0 && (
              <div className="font-mono text-[9.5px] text-[#62A4B5]">
                Docs: {node.document_ids.join(', ')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer / Resize Handle */}
      <div className="px-3 pb-1.5 flex items-center justify-between text-[9.5px] font-mono text-[#7E7C75]">
        <span className="truncate">
          {node.reference_id ? node.reference_id : 'User artifact'}
        </span>
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            onPointerDownResize(e, node);
          }}
          title="Drag to resize node"
          className="w-3 h-3 cursor-nwse-resize flex items-end justify-end opacity-60 hover:opacity-100"
        >
          <span className="w-2 h-2 border-r-2 border-b-2 border-[#8C8A82]" />
        </div>
      </div>
    </div>
  );
};
