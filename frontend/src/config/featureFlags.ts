export interface FeatureFlagConfig {
  investigationCanvas: boolean;
  discoveries: boolean;
  timeline: boolean;
  savedFindings: boolean;
  reports: boolean;
}

export interface RoadmapFeatureMeta {
  key: keyof FeatureFlagConfig;
  label: string;
  section: 'WORKSPACE' | 'INTELLIGENCE' | 'OUTPUT';
  description: string;
  targetRelease: string;
}

/**
 * Unimplemented future roadmap destinations remain hidden behind development feature flags
 * so the navigation only exposes genuinely functional modules by default.
 */
export const DEFAULT_FEATURE_FLAGS: FeatureFlagConfig = {
  investigationCanvas: false,
  discoveries: false,
  timeline: false,
  savedFindings: false,
  reports: false,
};

export const ROADMAP_FEATURES: RoadmapFeatureMeta[] = [
  {
    key: 'investigationCanvas',
    label: 'Investigation Canvas',
    section: 'WORKSPACE',
    description: 'Spatial freeform pinboard for arranging claims, excerpts, and hypotheses.',
    targetRelease: 'P-02',
  },
  {
    key: 'discoveries',
    label: 'Discoveries',
    section: 'INTELLIGENCE',
    description: 'Automated cross-document bridge and anomaly surfacing across recent uploads.',
    targetRelease: 'P-03',
  },
  {
    key: 'timeline',
    label: 'Timeline',
    section: 'INTELLIGENCE',
    description: 'Dedicated workspace chronological track (chronological view is currently built into Knowledge Atlas).',
    targetRelease: 'P-03',
  },
  {
    key: 'savedFindings',
    label: 'Saved Findings',
    section: 'OUTPUT',
    description: 'Curated dossier collections combining verified reasoning paths and citations.',
    targetRelease: 'P-04',
  },
  {
    key: 'reports',
    label: 'Reports',
    section: 'OUTPUT',
    description: 'Structured intelligence briefings compiled from grounded investigation chains.',
    targetRelease: 'P-04',
  },
];
