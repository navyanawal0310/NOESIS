import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AtlasGraphLens,
  AtlasWorkspaceMode,
  CanvasAddPayload,
  Claim,
  DiscoveryRecord,
  Document,
  Entity,
  Evidence,
  HealthData,
  IngestionJob,
  LLMStatus,
  NavigationTab,
  ReasoningPathDetail,
  SavedDiscoverySnapshot,
  StructuredQueryPlan,
  UserPreferences,
  WorkspaceId,
  WorkspaceNotification,
} from '../types';
import type { InvestigationHistoryEntry, NotificationTone } from '../types';
import { api } from '../services/api';
import { getFriendlyStatus } from '../utils/statusLabels';
import {
  buildSuggestedInvestigations,
  DemoPresetQuestion,
  SuggestedInvestigation,
} from '../utils/suggestedInvestigations';
import { appendWorkspaceJournalEvent } from '../hooks/useCollectionsTasksJournal';

const PREFS_STORAGE_KEY = 'noesis_prefs_v1';
const HISTORY_STORAGE_KEY = 'noesis_history_v1';
const NOTIFICATIONS_STORAGE_KEY = 'noesis_notifications_v1';
const SAVED_DISCOVERIES_KEY = 'noesis_saved_discoveries_v1';
const DISMISSED_DISCOVERIES_KEY = 'noesis_dismissed_discoveries_v1';
const SAVED_ENTITIES_KEY = 'noesis_saved_entities_v1';

const DEFAULT_PREFS: UserPreferences = {
  sidebarCollapsed: false,
  reducedMotion: 'system',
  onboardingCompleted: false,
  onboardingDismissed: false,
  enableDevFeatureFlags: false,
};

export interface PendingDiscoveryLaunchContext {
  discoveryId: string;
  discoveryTitle: string;
  structuredPlan?: StructuredQueryPlan | null;
  claimIds?: string[];
  sourceDocumentIds?: string[];
  targetEntityId?: string;
  targetEntityName?: string;
  pathsDetail?: ReasoningPathDetail[];
}

export interface PendingInvestigationLaunch {
  id: string;
  question: string;
  autoExecute: boolean;
  reopenedFromHistory?: InvestigationHistoryEntry | null;
  staleSinceRun?: boolean;
  discoveryContext?: PendingDiscoveryLaunchContext | null;
}

export interface PendingStressScenario {
  id: string;
  title: string;
  question: string;
  plan: StructuredQueryPlan;
  targetEntityId: string;
  targetName: string;
  claimIds?: string[];
  evidenceIds?: string[];
  graphRevision?: string;
  sourceModule?: string;
  sourceDocumentIds?: string[];
  excludedDocumentIds?: string[];
  temporalConstraint?: string | null;
  pathsSummary?: string[];
  supportingQuotes?: string[];
}

export type SystemIntelligenceSubTab = 'overview' | 'bench' | 'validation';

interface NoesisContextValue {
  // Navigation & cross-module state
  activeTab: NavigationTab;
  setActiveTab: (tab: NavigationTab) => void;
  systemSubTab: SystemIntelligenceSubTab;
  setSystemSubTab: (sub: SystemIntelligenceSubTab) => void;
  vaultDocId: string | null;
  setVaultDocId: (id: string | null) => void;
  pendingInvestigation: PendingInvestigationLaunch | null;
  clearPendingInvestigation: () => void;
  pendingStressScenario: PendingStressScenario | null;
  clearPendingStressScenario: () => void;
  pendingCanvasItem: CanvasAddPayload | null;
  openAddToCanvasModal: (item: CanvasAddPayload) => void;
  closeAddToCanvasModal: () => void;
  selectedBoardId: string | null;
  setSelectedBoardId: (boardId: string | null) => void;
  selectedHypothesisId: string | null;
  setSelectedHypothesisId: (hypothesisId: string | null) => void;

  // Live service & repository telemetry
  backendOnline: boolean;
  backendError: string | null;
  health: HealthData | null;
  llmStatus: LLMStatus | null;
  entities: Entity[];
  claims: Claim[];
  documents: Document[];
  evidence: Evidence[];
  contradictionsCount: number;
  activeJob: IngestionJob | null;
  setActiveJob: (job: IngestionJob | null) => void;
  isRefreshing: boolean;
  lastRefreshTimestamp: number;
  refreshAll: () => Promise<void>;

  // Workspace switching
  activeWorkspaceId: WorkspaceId;
  switchToCleanWorkspace: () => Promise<void>;
  loadSyntheticDemoWorkspace: () => Promise<void>;
  isSwitchingWorkspace: boolean;

  // Global overlays & modals
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  onboardingOpen: boolean;
  setOnboardingOpen: (open: boolean) => void;
  demoModalOpen: boolean;
  setDemoModalOpen: (open: boolean) => void;
  selectedEntity: Entity | null;
  setSelectedEntity: (entity: Entity | null) => void;
  selectedClaim: Claim | null;
  setSelectedClaim: (claim: Claim | null) => void;
  inspectClaimById: (claimId: string) => Promise<void>;

  // Cross-module actions
  launchInvestigation: (
    question: string,
    opts?: { autoExecute?: boolean; discoveryContext?: PendingDiscoveryLaunchContext | null }
  ) => void;
  reopenHistoryEntry: (entry: InvestigationHistoryEntry) => void;
  openDocumentInVault: (docId: string) => void;
  exploreInAtlas: (opts: {
    entityId?: string;
    compareEntityId?: string;
    claimId?: string;
    view?: 'graph' | 'table' | 'timeline';
    mode?: AtlasWorkspaceMode;
    lens?: AtlasGraphLens;
  }) => void;
  openTimelineForEntity: (entityId?: string) => void;
  challengeInStressLab: (scenario: PendingStressScenario) => void;
  runDemoPreset: (preset: DemoPresetQuestion) => Promise<void>;

  // Saved & dismissed discoveries & entities (local preferences)
  savedDiscoveries: SavedDiscoverySnapshot[];
  dismissedDiscoveryIds: string[];
  saveDiscovery: (discovery: DiscoveryRecord) => void;
  removeSavedDiscovery: (discoveryId: string) => void;
  dismissDiscovery: (discoveryId: string) => void;
  restoreAllDismissedDiscoveries: () => void;
  savedEntityIds: string[];
  toggleSaveEntity: (entity: Entity) => void;

  // History, Suggestions, Notifications & Preferences
  history: InvestigationHistoryEntry[];
  recordInvestigation: (params: {
    question: string;
    machineStatus: string;
    statusCode?: string;
    hasContradictions: boolean;
    terminalEntities: string[];
    hopCount: number;
    confidence: number;
    supportingDocumentIds: string[];
    executedPlan?: StructuredQueryPlan | null;
    answerSummary?: string;
  }) => void;
  clearHistory: () => void;
  suggestedInvestigations: SuggestedInvestigation[];

  notifications: WorkspaceNotification[];
  unreadNotificationsCount: number;
  pushNotification: (n: {
    title: string;
    message: string;
    tone: NotificationTone;
    persistent?: boolean;
    actionTab?: NavigationTab;
    actionLabel?: string;
  }) => void;
  acknowledgeNotification: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;

  preferences: UserPreferences;
  updatePreferences: (patch: Partial<UserPreferences>) => void;
}

const NoesisContext = createContext<NoesisContextValue | null>(null);

function normalizeInitialTab(): { tab: NavigationTab; subTab: SystemIntelligenceSubTab } {
  if (typeof window === 'undefined') {
    return { tab: 'home', subTab: 'overview' };
  }
  const p = new URLSearchParams(window.location.search).get('tab');
  if (p === 'bench') return { tab: 'system-intelligence', subTab: 'bench' };
  if (p === 'validation') return { tab: 'system-intelligence', subTab: 'validation' };
  if (
    p &&
    [
      'home',
      'inside',
      'investigation',
      'canvas',
      'hypotheses',
      'findings',
      'discoveries',
      'atlas',
      'timeline',
      'vault',
      'radar',
      'stress',
      'system-intelligence',
      'settings',
    ].includes(p)
  ) {
    return { tab: p as NavigationTab, subTab: 'overview' };
  }
  return { tab: 'home', subTab: 'overview' };
}

function loadJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const NoesisProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialRoute = useMemo(() => normalizeInitialTab(), []);
  const [activeTab, setActiveTabState] = useState<NavigationTab>(initialRoute.tab);
  const [systemSubTab, setSystemSubTab] = useState<SystemIntelligenceSubTab>(initialRoute.subTab);
  const [vaultDocId, setVaultDocId] = useState<string | null>(null);
  const [pendingInvestigation, setPendingInvestigation] = useState<PendingInvestigationLaunch | null>(null);
  const [pendingStressScenario, setPendingStressScenario] = useState<PendingStressScenario | null>(null);
  const [pendingCanvasItem, setPendingCanvasItem] = useState<CanvasAddPayload | null>(null);
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [selectedHypothesisId, setSelectedHypothesisId] = useState<string | null>(null);

  const [backendOnline, setBackendOnline] = useState<boolean>(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [llmStatus, setLlmStatus] = useState<LLMStatus | null>(null);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [activeJob, setActiveJob] = useState<IngestionJob | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isSwitchingWorkspace, setIsSwitchingWorkspace] = useState<boolean>(false);
  const [lastRefreshTimestamp, setLastRefreshTimestamp] = useState<number>(Date.now());

  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);
  const [demoModalOpen, setDemoModalOpen] = useState<boolean>(false);
  const [selectedEntity, setSelectedEntity] = useState<Entity | null>(null);
  const [selectedClaim, setSelectedClaim] = useState<Claim | null>(null);

  const [preferences, setPreferences] = useState<UserPreferences>(() => ({
    ...DEFAULT_PREFS,
    ...loadJsonStorage<Partial<UserPreferences>>(PREFS_STORAGE_KEY, {}),
  }));
  const [history, setHistory] = useState<InvestigationHistoryEntry[]>(() =>
    loadJsonStorage<InvestigationHistoryEntry[]>(HISTORY_STORAGE_KEY, [])
  );
  const [notifications, setNotifications] = useState<WorkspaceNotification[]>(() =>
    loadJsonStorage<WorkspaceNotification[]>(NOTIFICATIONS_STORAGE_KEY, [])
  );
  const [savedDiscoveriesAll, setSavedDiscoveriesAll] = useState<SavedDiscoverySnapshot[]>(() =>
    loadJsonStorage<SavedDiscoverySnapshot[]>(SAVED_DISCOVERIES_KEY, [])
  );
  const [dismissedByWs, setDismissedByWs] = useState<Record<string, string[]>>(() =>
    loadJsonStorage<Record<string, string[]>>(DISMISSED_DISCOVERIES_KEY, {})
  );
  const [savedEntitiesByWs, setSavedEntitiesByWs] = useState<Record<string, string[]>>(() =>
    loadJsonStorage<Record<string, string[]>>(SAVED_ENTITIES_KEY, {})
  );

  const prevBackendRef = useRef<boolean | null>(null);
  const prevLlmRef = useRef<boolean | null>(null);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);

  const pushNotification = useCallback(
    (n: {
      title: string;
      message: string;
      tone: NotificationTone;
      persistent?: boolean;
      actionTab?: NavigationTab;
      actionLabel?: string;
    }) => {
      const entry: WorkspaceNotification = {
        id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: n.title,
        message: n.message,
        tone: n.tone,
        timestamp: new Date().toISOString(),
        read: false,
        persistent: n.persistent ?? (n.tone === 'error' || n.tone === 'warning'),
        actionTab: n.actionTab,
        actionLabel: n.actionLabel,
      };
      setNotifications((prev) => [entry, ...prev].slice(0, 30));
    },
    []
  );

  const acknowledgeNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const updatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  // Persist prefs, history, and notifications cleanly
  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore quota errors
    }
    const rootEl = document.documentElement;
    if (preferences.reducedMotion === 'reduce') {
      rootEl.classList.add('reduce-motion');
    } else {
      rootEl.classList.remove('reduce-motion');
    }
  }, [preferences]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // Ignore quota errors
    }
  }, [history]);

  useEffect(() => {
    try {
      window.localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(notifications));
    } catch {
      // Ignore quota errors
    }
  }, [notifications]);

  // First-time progressive onboarding prompt
  useEffect(() => {
    if (!preferences.onboardingCompleted && !preferences.onboardingDismissed) {
      const timer = window.setTimeout(() => setOnboardingOpen(true), 350);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [preferences.onboardingCompleted, preferences.onboardingDismissed]);

  const setActiveTab = useCallback((tab: NavigationTab) => {
    if (tab === 'bench') {
      setActiveTabState('system-intelligence');
      setSystemSubTab('bench');
      return;
    }
    if (tab === 'validation') {
      setActiveTabState('system-intelligence');
      setSystemSubTab('validation');
      return;
    }
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.set('tab', tab);
      window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }
    const run = (async () => {
      setIsRefreshing(true);
      try {
        const strict = await api.getHealthStrict();
        if (!strict.online || !strict.data) {
          setBackendOnline(false);
          setBackendError(strict.error || 'Backend service offline');
          setHealth({
            status: 'offline',
            app_name: 'NOESIS',
            version: '1.0.0',
            storage_mode: 'unavailable',
            is_database_healthy: false,
            total_entities: 0,
            total_claims: 0,
            total_documents: 0,
            total_evidence: 0,
            total_contradictions: 0,
            is_seeded_demo: false,
          });
          setLlmStatus(null);
          setEntities([]);
          setClaims([]);
          setDocuments([]);
          setEvidence([]);
          if (prevBackendRef.current === true) {
            pushNotification({
              title: 'Backend disconnected',
              message: strict.error || 'Unable to reach NOESIS API on port 8000.',
              tone: 'error',
              persistent: true,
              actionTab: 'settings',
              actionLabel: 'Check connection',
            });
          }
          prevBackendRef.current = false;
          return;
        }

        if (prevBackendRef.current === false) {
          pushNotification({
            title: 'Backend reconnected',
            message: 'Connected to the NOESIS reasoning engine and graph store.',
            tone: 'success',
          });
        }
        prevBackendRef.current = true;
        setBackendOnline(true);
        setBackendError(null);
        setHealth(strict.data);

        const [llm, ents, clms, docs, evs] = await Promise.all([
          api.getLLMStatus().catch(() => null),
          api.getEntities(),
          api.getClaims(),
          api.getDocuments(),
          api.getAllEvidence(),
        ]);

        if (llm) {
          if (prevLlmRef.current === true && !llm.available) {
            pushNotification({
              title: 'Local AI offline',
              message: 'Ollama is disconnected. Deterministic graph queries, Atlas, Source Vault, and Stress Lab remain available.',
              tone: 'warning',
              persistent: true,
              actionTab: 'settings',
              actionLabel: 'Review status',
            });
          } else if (prevLlmRef.current === false && llm.available) {
            pushNotification({
              title: 'Local AI ready',
              message: `Connected to ${llm.configured_model} via Ollama.`,
              tone: 'success',
            });
          }
          prevLlmRef.current = llm.available;
          setLlmStatus(llm);
        }

        setEntities(ents);
        setClaims(clms);
        setDocuments(docs);
        setEvidence(evs);
        setLastRefreshTimestamp(Date.now());
      } finally {
        setIsRefreshing(false);
        inFlightRefreshRef.current = null;
      }
    })();

    inFlightRefreshRef.current = run;
    return run;
  }, [pushNotification]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Global keyboard shortcuts: Ctrl/Cmd+K, Escape, numeric navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }
        if (demoModalOpen) {
          setDemoModalOpen(false);
          return;
        }
        if (onboardingOpen) {
          setOnboardingOpen(false);
          return;
        }
        if (selectedEntity) {
          setSelectedEntity(null);
          return;
        }
        if (selectedClaim) {
          setSelectedClaim(null);
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const keyMap: Record<string, NavigationTab> = {
        '0': 'home',
        '1': 'investigation',
        '2': 'atlas',
        '3': 'vault',
        '4': 'radar',
        '5': 'stress',
        '6': 'system-intelligence',
        '7': 'settings',
        '9': 'inside',
      };
      if (keyMap[e.key]) {
        setActiveTab(keyMap[e.key]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [commandPaletteOpen, demoModalOpen, onboardingOpen, selectedEntity, selectedClaim, setActiveTab]);

  const activeWorkspaceId: WorkspaceId = health?.is_seeded_demo
    ? 'demo-synthetic'
    : 'research-workspace';

  const switchToCleanWorkspace = useCallback(async () => {
    setIsSwitchingWorkspace(true);
    try {
      await api.clearWorkspace();
      await refreshAll();
      pushNotification({
        title: 'Clean research workspace active',
        message: 'Preloaded synthetic corpus cleared. Upload your own documents in Source Vault to build a fresh graph.',
        tone: 'info',
        actionTab: 'vault',
        actionLabel: 'Open Source Vault',
      });
    } catch (err: any) {
      pushNotification({
        title: 'Workspace switch failed',
        message: err?.message || 'Unable to clear workspace repository.',
        tone: 'error',
      });
    } finally {
      setIsSwitchingWorkspace(false);
    }
  }, [pushNotification, refreshAll]);

  const loadSyntheticDemoWorkspace = useCallback(async () => {
    setIsSwitchingWorkspace(true);
    try {
      await api.loadDemoWorkspace();
      await refreshAll();
      pushNotification({
        title: 'Synthetic demonstration loaded',
        message: 'Preloaded benchmark sources (DOC_001–DOC_015) are active for exploration.',
        tone: 'success',
      });
    } catch (err: any) {
      pushNotification({
        title: 'Failed to load demo',
        message: err?.message || 'Backend API must be online to load the demonstration environment.',
        tone: 'error',
      });
    } finally {
      setIsSwitchingWorkspace(false);
    }
  }, [pushNotification, refreshAll]);

  const launchInvestigation = useCallback(
    (question: string, opts?: { autoExecute?: boolean; discoveryContext?: PendingDiscoveryLaunchContext | null }) => {
      setPendingInvestigation({
        id: `inv_${Date.now()}`,
        question,
        autoExecute: opts?.autoExecute ?? true,
        reopenedFromHistory: null,
        staleSinceRun: false,
        discoveryContext: opts?.discoveryContext ?? null,
      });
      setActiveTab('investigation');
    },
    [setActiveTab]
  );

  const openAddToCanvasModal = useCallback((item: CanvasAddPayload) => {
    setPendingCanvasItem(item);
  }, []);

  const closeAddToCanvasModal = useCallback(() => {
    setPendingCanvasItem(null);
  }, []);

  const reopenHistoryEntry = useCallback(
    (entry: InvestigationHistoryEntry) => {
      const currentRev = health?.graph_revision || '';
      const stale = Boolean(currentRev && entry.graphRevisionAtRun && entry.graphRevisionAtRun !== currentRev);
      setPendingInvestigation({
        id: `reopen_${entry.id}_${Date.now()}`,
        question: entry.question,
        autoExecute: !stale,
        reopenedFromHistory: entry,
        staleSinceRun: stale,
      });
      setActiveTab('investigation');
    },
    [health?.graph_revision, setActiveTab]
  );

  const openDocumentInVault = useCallback(
    (docId: string) => {
      setVaultDocId(docId);
      setActiveTab('vault');
    },
    [setActiveTab]
  );

  const exploreInAtlas = useCallback(
    (opts: {
      entityId?: string;
      compareEntityId?: string;
      claimId?: string;
      view?: 'graph' | 'table' | 'timeline';
      mode?: AtlasWorkspaceMode;
      lens?: AtlasGraphLens;
    }) => {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams();
        params.set('tab', 'atlas');
        if (opts.entityId) params.set('entity', opts.entityId);
        if (opts.compareEntityId) params.set('compare', opts.compareEntityId);
        if (opts.claimId) params.set('claim', opts.claimId);
        if (opts.mode) params.set('mode', opts.mode);
        else if (opts.view === 'timeline') params.set('mode', 'timeline');
        else if (opts.view === 'table') params.set('mode', 'matrix');
        if (opts.lens) params.set('lens', opts.lens);
        window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
      }
      setActiveTabState('atlas');
    },
    []
  );

  const openTimelineForEntity = useCallback((entityId?: string) => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams();
      params.set('tab', 'timeline');
      if (entityId) params.set('entity', entityId);
      window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
    }
    setActiveTabState('timeline');
  }, []);

  const challengeInStressLab = useCallback(
    (scenario: PendingStressScenario) => {
      appendWorkspaceJournalEvent({
        workspaceId: activeWorkspaceId,
        eventType: 'stress_challenge_launched',
        summary: `Challenged in Stress Lab: ${scenario.title}`,
        referencedIds: [scenario.id],
      });
      setPendingStressScenario(scenario);
      setActiveTab('stress');
    },
    [activeWorkspaceId, setActiveTab]
  );

  const runDemoPreset = useCallback(
    async (preset: DemoPresetQuestion) => {
      if (!health?.is_seeded_demo && backendOnline) {
        await loadSyntheticDemoWorkspace();
      }
      setDemoModalOpen(false);
      if (preset.actionTab === 'investigation' && preset.question) {
        launchInvestigation(preset.question, { autoExecute: true });
        return;
      }
      setActiveTab(preset.actionTab);
    },
    [backendOnline, health?.is_seeded_demo, launchInvestigation, loadSyntheticDemoWorkspace, setActiveTab]
  );

  const inspectClaimById = useCallback(
    async (claimId: string) => {
      const local = claims.find((c) => c.id === claimId);
      if (local) {
        setSelectedClaim(local);
        return;
      }
      try {
        const fetched = await api.getClaim(claimId);
        setSelectedClaim(fetched);
      } catch {
        pushNotification({
          title: 'Claim unavailable',
          message: `Could not load claim '${claimId}' from the active workspace.`,
          tone: 'warning',
        });
      }
    },
    [claims, pushNotification]
  );

  const recordInvestigation = useCallback(
    (params: {
      question: string;
      machineStatus: string;
      statusCode?: string;
      hasContradictions: boolean;
      terminalEntities: string[];
      hopCount: number;
      confidence: number;
      supportingDocumentIds: string[];
      executedPlan?: StructuredQueryPlan | null;
      answerSummary?: string;
    }) => {
      const friendly = getFriendlyStatus({
        status: params.machineStatus,
        statusCode: params.statusCode,
        hasContradictions: params.hasContradictions,
      });
      const entry: InvestigationHistoryEntry = {
        id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        question: params.question,
        timestamp: new Date().toISOString(),
        machineStatus: params.machineStatus,
        statusCode: params.statusCode,
        statusLabel: friendly.label,
        hasContradictions: params.hasContradictions,
        workspaceId: activeWorkspaceId,
        graphRevisionAtRun: health?.graph_revision || '',
        terminalEntities: params.terminalEntities,
        hopCount: params.hopCount,
        confidence: params.confidence,
        supportingDocumentIds: params.supportingDocumentIds,
        executedPlan: params.executedPlan,
        answerSummary: params.answerSummary,
      };
      setHistory((prev) => {
        const deduped = prev.filter(
          (item) => !(item.question === entry.question && item.graphRevisionAtRun === entry.graphRevisionAtRun)
        );
        return [entry, ...deduped].slice(0, 50);
      });
      appendWorkspaceJournalEvent({
        workspaceId: activeWorkspaceId,
        eventType: 'question_executed',
        summary: `Executed question: ${params.question}`,
        detail: friendly.label,
        referencedIds: [entry.id],
      });
    },
    [activeWorkspaceId, health?.graph_revision]
  );

  const clearHistory = useCallback(() => {
    setHistory([]);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_DISCOVERIES_KEY, JSON.stringify(savedDiscoveriesAll.slice(0, 80)));
    } catch {
      // Ignore
    }
  }, [savedDiscoveriesAll]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DISMISSED_DISCOVERIES_KEY, JSON.stringify(dismissedByWs));
    } catch {
      // Ignore
    }
  }, [dismissedByWs]);

  const savedDiscoveries = useMemo(
    () => savedDiscoveriesAll.filter((s) => s.workspaceId === activeWorkspaceId),
    [savedDiscoveriesAll, activeWorkspaceId]
  );

  const dismissedDiscoveryIds = useMemo(
    () => dismissedByWs[activeWorkspaceId] || [],
    [dismissedByWs, activeWorkspaceId]
  );

  const saveDiscovery = useCallback(
    (discovery: DiscoveryRecord) => {
      setSavedDiscoveriesAll((prev) => {
        const filtered = prev.filter((item) => item.discovery.discovery_id !== discovery.discovery_id);
        return [
          {
            discovery,
            savedAt: new Date().toISOString(),
            workspaceId: activeWorkspaceId,
            graphRevisionAtSave: discovery.graph_revision || health?.graph_revision || '',
          },
          ...filtered,
        ];
      });
    },
    [activeWorkspaceId, health?.graph_revision]
  );

  const removeSavedDiscovery = useCallback((discoveryId: string) => {
    setSavedDiscoveriesAll((prev) =>
      prev.filter((item) => item.discovery.discovery_id !== discoveryId)
    );
  }, []);

  const dismissDiscovery = useCallback(
    (discoveryId: string) => {
      setDismissedByWs((prev) => {
        const current = prev[activeWorkspaceId] || [];
        if (current.includes(discoveryId)) return prev;
        return { ...prev, [activeWorkspaceId]: [...current, discoveryId] };
      });
    },
    [activeWorkspaceId]
  );

  const restoreAllDismissedDiscoveries = useCallback(() => {
    setDismissedByWs((prev) => ({ ...prev, [activeWorkspaceId]: [] }));
  }, [activeWorkspaceId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_ENTITIES_KEY, JSON.stringify(savedEntitiesByWs));
    } catch {
      // Ignore
    }
  }, [savedEntitiesByWs]);

  const savedEntityIds = useMemo(
    () => savedEntitiesByWs[activeWorkspaceId] || [],
    [savedEntitiesByWs, activeWorkspaceId]
  );

  const toggleSaveEntity = useCallback(
    (entity: Entity) => {
      setSavedEntitiesByWs((prev) => {
        const current = prev[activeWorkspaceId] || [];
        const exists = current.includes(entity.id);
        return {
          ...prev,
          [activeWorkspaceId]: exists
            ? current.filter((id) => id !== entity.id)
            : [entity.id, ...current],
        };
      });
    },
    [activeWorkspaceId]
  );

  const contradictionsCount = useMemo(() => {
    if (typeof health?.total_contradictions === 'number') {
      return health.total_contradictions;
    }
    const ids = new Set<string>();
    for (const c of claims) {
      for (const cid of c.contradiction_ids || []) {
        ids.add([c.id, cid].sort().join('::'));
      }
    }
    return ids.size;
  }, [claims, health?.total_contradictions]);

  const suggestedInvestigations = useMemo(
    () => buildSuggestedInvestigations(entities, claims, evidence, contradictionsCount),
    [entities, claims, evidence, contradictionsCount]
  );

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value: NoesisContextValue = {
    activeTab,
    setActiveTab,
    systemSubTab,
    setSystemSubTab,
    vaultDocId,
    setVaultDocId,
    pendingInvestigation,
    clearPendingInvestigation: () => setPendingInvestigation(null),
    pendingStressScenario,
    clearPendingStressScenario: () => setPendingStressScenario(null),
    pendingCanvasItem,
    openAddToCanvasModal,
    closeAddToCanvasModal,
    selectedBoardId,
    setSelectedBoardId,
    selectedHypothesisId,
    setSelectedHypothesisId,
    backendOnline,
    backendError,
    health,
    llmStatus,
    entities,
    claims,
    documents,
    evidence,
    contradictionsCount,
    activeJob,
    setActiveJob,
    isRefreshing,
    lastRefreshTimestamp,
    refreshAll,
    activeWorkspaceId,
    switchToCleanWorkspace,
    loadSyntheticDemoWorkspace,
    isSwitchingWorkspace,
    commandPaletteOpen,
    setCommandPaletteOpen,
    onboardingOpen,
    setOnboardingOpen,
    demoModalOpen,
    setDemoModalOpen,
    selectedEntity,
    setSelectedEntity,
    selectedClaim,
    setSelectedClaim,
    inspectClaimById,
    launchInvestigation,
    reopenHistoryEntry,
    openDocumentInVault,
    exploreInAtlas,
    openTimelineForEntity,
    challengeInStressLab,
    runDemoPreset,
    savedDiscoveries,
    dismissedDiscoveryIds,
    saveDiscovery,
    removeSavedDiscovery,
    dismissDiscovery,
    restoreAllDismissedDiscoveries,
    savedEntityIds,
    toggleSaveEntity,
    history,
    recordInvestigation,
    clearHistory,
    suggestedInvestigations,
    notifications,
    unreadNotificationsCount,
    pushNotification,
    acknowledgeNotification,
    markAllNotificationsRead,
    clearNotifications,
    preferences,
    updatePreferences,
  };

  return <NoesisContext.Provider value={value}>{children}</NoesisContext.Provider>;
};

export function useNoesis(): NoesisContextValue {
  const ctx = useContext(NoesisContext);
  if (!ctx) throw new Error('useNoesis must be used inside NoesisProvider');
  return ctx;
}
