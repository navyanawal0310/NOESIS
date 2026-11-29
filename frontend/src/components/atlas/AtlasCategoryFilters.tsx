import React from 'react';
import {
  User,
  Building2,
  Layers,
  Cpu,
  MapPin,
  BookOpen,
  RotateCcw,
} from 'lucide-react';
import { Entity, EntityType } from '../../types';
import { TYPE_COLORS } from '../graph/graphCommon';

interface AtlasCategoryFiltersProps {
  entities: Entity[];
  selectedTypes: Record<EntityType, boolean>;
  onToggleType: (type: EntityType) => void;
  onSelectAll: () => void;
}

export const AtlasCategoryFilters: React.FC<AtlasCategoryFiltersProps> = ({
  entities,
  selectedTypes,
  onToggleType,
  onSelectAll,
}) => {
  // Compute entity counts per category
  const typeCounts = React.useMemo(() => {
    const counts: Record<string, number> = {
      ALL: entities.length,
      PERSON: 0,
      ORGANIZATION: 0,
      PROJECT: 0,
      TECHNOLOGY: 0,
      LOCATION: 0,
      PUBLICATION: 0,
      CONCEPT: 0,
    };
    entities.forEach((e) => {
      if (counts[e.type] !== undefined) {
        counts[e.type]++;
      }
    });
    return counts;
  }, [entities]);

  const categories: Array<{
    type: EntityType;
    label: string;
    icon: React.ReactNode;
    color: string;
    dotColor: string;
  }> = [
    {
      type: 'PERSON',
      label: 'Person',
      icon: <User className="w-3 h-3 text-[#6B8AFD]" />,
      color: TYPE_COLORS.PERSON.border,
      dotColor: '#6B8AFD',
    },
    {
      type: 'ORGANIZATION',
      label: 'Organization',
      icon: <Building2 className="w-3 h-3 text-[#8B5CF6]" />,
      color: TYPE_COLORS.ORGANIZATION.border,
      dotColor: '#8B5CF6',
    },
    {
      type: 'PROJECT',
      label: 'Project',
      icon: <Layers className="w-3 h-3 text-[#D97757]" />,
      color: TYPE_COLORS.PROJECT.border,
      dotColor: '#D97757',
    },
    {
      type: 'TECHNOLOGY',
      label: 'Technology',
      icon: <Cpu className="w-3 h-3 text-[#5E9E7C]" />,
      color: TYPE_COLORS.TECHNOLOGY.border,
      dotColor: '#5E9E7C',
    },
    {
      type: 'LOCATION',
      label: 'Location',
      icon: <MapPin className="w-3 h-3 text-[#4B93A6]" />,
      color: TYPE_COLORS.LOCATION.border,
      dotColor: '#4B93A6',
    },
    {
      type: 'PUBLICATION',
      label: 'Publication',
      icon: <BookOpen className="w-3 h-3 text-[#A35D6A]" />,
      color: TYPE_COLORS.PUBLICATION.border,
      dotColor: '#A35D6A',
    },
  ];

  const allActive = categories.every((c) => selectedTypes[c.type]);
  const someInactive = !allActive;

  return (
    <div className="px-6 py-2 border-b border-[#343430] bg-[#141413] flex items-center justify-between overflow-x-auto text-xs z-10">
      <div className="flex items-center space-x-2">
        {/* All Button */}
        <button
          onClick={onSelectAll}
          className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all ${
            allActive
              ? 'bg-[#242422] text-[#F0EEE6] border border-[#D97757]/60 shadow-sm'
              : 'bg-[#1B1B19] text-[#A6A59F] border border-[#343430] hover:text-[#F0EEE6]'
          }`}
        >
          <span>All ({typeCounts.ALL})</span>
        </button>

        {/* Category Pills */}
        {categories.map((cat) => {
          const isSelected = selectedTypes[cat.type];
          const count = typeCounts[cat.type] || 0;

          return (
            <button
              key={cat.type}
              onClick={() => onToggleType(cat.type)}
              className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-all border ${
                isSelected
                  ? 'bg-[#242422] text-[#F0EEE6] border-[#343430] shadow-sm'
                  : 'bg-[#1B1B19]/50 text-[#A6A59F]/50 border-transparent hover:text-[#A6A59F]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full transition-opacity"
                style={{
                  backgroundColor: cat.dotColor,
                  opacity: isSelected ? 1 : 0.35,
                }}
              />
              <span>{cat.label} ({count})</span>
            </button>
          );
        })}
      </div>

      {/* Reset Filter Button if not all selected */}
      {someInactive && (
        <button
          onClick={onSelectAll}
          className="flex items-center space-x-1 px-2 py-0.5 rounded text-[11px] text-[#A6A59F] hover:text-[#F0EEE6] hover:bg-[#242422] transition-colors ml-2"
          title="Reset All Category Filters"
        >
          <RotateCcw className="w-3 h-3 text-[#D97757]" />
          <span>Reset Filters</span>
        </button>
      )}
    </div>
  );
};
