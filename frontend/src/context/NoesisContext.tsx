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
  SaveStatusState,
  StructuredQueryPlan,
  UserPreferences,
  WorkspaceId,
  WorkspaceMetadata,
  WorkspaceNotification,
  WorkspaceType,
} from '../types';
import type { InvestigationHistoryEntry, NotificationTone } from '../types';
import { api, setActiveApiWorkspaceId } from '../services/api';
import {
  durableDeleteRecord,
  durableListRecords,
  durableUpsertRecord,
  getSaveStatus,
  subscribeSaveStatus,
} from '../storage/workspaceStorage';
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

  // Workspace switching & durable lifecycle
  workspaces: WorkspaceMetadata[];
  activeWorkspace: WorkspaceMetadata | null;
  activeWorkspaceId: WorkspaceId;
  saveStatus: SaveStatusState;
  selectWorkspace: (workspaceId: string) => Promise<void>;
  createNewWorkspace: (params: {
    name: string;
    description?: string;
    workspace_type?: WorkspaceType;
  }) => Promise<WorkspaceMetadata | null>;
  renameWorkspace: (
    workspaceId: string,
    patch: { name?: string; description?: string; workspace_type?: WorkspaceType }
  ) => Promise<WorkspaceMetadata | null>;
  duplicateWorkspaceById: (
    workspaceId: string,
    newName: string
  ) => Promise<WorkspaceMetadata | null>;
  archiveWorkspaceById: (workspaceId: string) => Promise<void>;
  restoreWorkspaceById: (workspaceId: string) => Promise<void>;
  deleteWorkspaceById: (workspaceId: string) => Promise<void>;
  resetDemoWorkspace: () => Promise<void>;
  duplicateDemoWorkspace: (newName?: string) => Promise<WorkspaceMetadata | null>;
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
  guidedDemoStep: number | null;
  startGuidedDemo: () => Promise<void>;
  runGuidedDemoStep: (stepIndex: number) => Promise<void>;
  stopGuidedDemo: () => void;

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
      'reports',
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
  const [guidedDemoStep, setGuidedDemoStep] = useState<number | null>(null);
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

  const [workspaces, setWorkspaces] = useState<WorkspaceMetadata[]>([]);
  const [activeWorkspaceIdState, setActiveWorkspaceIdState] = useState<WorkspaceId>('');
  const [saveStatus, setSaveStatus] = useState<SaveStatusState>(() => getSaveStatus());
  const activeWorkspaceIdRef = useRef<string>('');
  const prevBackendRef = useRef<boolean | null>(null);
  const prevLlmRef = useRef<boolean | null>(null);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);

  useEffect(() => subscribeSaveStatus(setSaveStatus), []);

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
        try {
          const wsResp = await api.listWorkspaces(true);
          setWorkspaces(wsResp.workspaces || []);
          const targetWs =
            activeWorkspaceIdRef.current &&
            wsResp.workspaces.some((w) => w.workspace_id === activeWorkspaceIdRef.current)
              ? activeWorkspaceIdRef.current
              : wsResp.active_workspace_id;
          if (targetWs) {
            activeWorkspaceIdRef.current = targetWs;
            setActiveApiWorkspaceId(targetWs);
            setActiveWorkspaceIdState(targetWs);
          }
        } catch {
          // Proceed to health check which catches offline status
        }

        const requestWsId = activeWorkspaceIdRef.current;
        const strict = await api.getHealthStrict();
        if (requestWsId && activeWorkspaceIdRef.current && activeWorkspaceIdRef.current !== requestWsId) {
          return;
        }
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
        if (!activeWorkspaceIdRef.current && strict.data.workspace_id) {
          activeWorkspaceIdRef.current = strict.data.workspace_id;
          setActiveApiWorkspaceId(strict.data.workspace_id);
          setActiveWorkspaceIdState(strict.data.workspace_id);
        }

        const effectiveWsId = activeWorkspaceIdRef.current || strict.data.workspace_id || '';
        const [llm, ents, clms, docs, evs, remoteDiscs] = await Promise.all([
          api.getLLMStatus().catch(() => null),
          api.getEntities(),
          api.getClaims(),
          api.getDocuments(),
          api.getAllEvidence(),
          effectiveWsId
            ? durableListRecords(effectiveWsId, 'saved_discovery').catch(() => [])
            : Promise.resolve([]),
        ]);
        if (
          effectiveWsId &&
          activeWorkspaceIdRef.current &&
          activeWorkspaceIdRef.current !== effectiveWsId
        ) {
          return;
        }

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
        if (effectiveWsId && Array.isArray(remoteDiscs) && remoteDiscs.length > 0) {
          const mappedDiscs = remoteDiscs.map((r) => ({
            ...(r.payload as SavedDiscoverySnapshot),
            workspaceId: effectiveWsId,
          }));
          setSavedDiscoveriesAll((prev) => [
            ...mappedDiscs,
            ...prev.filter((d) => d.workspaceId !== effectiveWsId),
          ]);
        }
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

  // Automatically recover disconnected services.
  useEffect(() => {
    const reconnect = () => {
      if (!document.hidden &&
          (!backendOnline || !llmStatus?.available || !llmStatus?.model_available)) {
        void refreshAll().catch(() => {});
      }
    };

    const timer = window.setInterval(reconnect, 15000);
    window.addEventListener('online', reconnect);
    document.addEventListener('visibilitychange', reconnect);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', reconnect);
      document.removeEventListener('visibilitychange', reconnect);
    };
  }, [backendOnline, llmStatus?.available, llmStatus?.model_available, refreshAll]);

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

  const activeWorkspaceId: WorkspaceId =
    activeWorkspaceIdState ||
    health?.workspace_id ||
    (health?.is_seeded_demo ? 'demo-synthetic' : 'research-workspace');

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.workspace_id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  );

  const selectWorkspace = useCallback(
    async (workspaceId: string) => {
      setIsSwitchingWorkspace(true);
      try {
        await api.activateWorkspace(workspaceId);
        activeWorkspaceIdRef.current = workspaceId;
        setActiveApiWorkspaceId(workspaceId);
        setActiveWorkspaceIdState(workspaceId);
        inFlightRefreshRef.current = null;
        await refreshAll();
      } catch (err: any) {
        pushNotification({
          title: 'Workspace switch failed',
          message: err?.message || 'Unable to switch active workspace.',
          tone: 'error',
        });
      } finally {
        setIsSwitchingWorkspace(false);
      }
    },
    [pushNotification, refreshAll]
  );

  const createNewWorkspace = useCallback(
    async (params: {
      name: string;
      description?: string;
      workspace_type?: WorkspaceType;
    }): Promise<WorkspaceMetadata | null> => {
      setIsSwitchingWorkspace(true);
      try {
        const created = await api.createWorkspace({ ...params, activate: true });
        activeWorkspaceIdRef.current = created.workspace_id;
        setActiveApiWorkspaceId(created.workspace_id);
        setActiveWorkspaceIdState(created.workspace_id);
        inFlightRefreshRef.current = null;
        await refreshAll();
        pushNotification({
          title: `Created "${created.name}"`,
          message: 'Isolated workspace created cleanly with zero synthetic fixtures.',
          tone: 'success',
          actionTab: 'vault',
          actionLabel: 'Upload sources',
        });
        return created;
      } catch (err: any) {
        pushNotification({
          title: 'Failed to create workspace',
          message: err?.message || 'Unable to create workspace.',
          tone: 'error',
        });
        return null;
      } finally {
        setIsSwitchingWorkspace(false);
      }
    },
    [pushNotification, refreshAll]
  );

  const renameWorkspace = useCallback(
    async (
      workspaceId: string,
      patch: { name?: string; description?: string; workspace_type?: WorkspaceType }
    ): Promise<WorkspaceMetadata | null> => {
      try {
        const updated = await api.updateWorkspace(workspaceId, patch);
        await refreshAll();
        return updated;
      } catch (err: any) {
        pushNotification({
          title: 'Workspace update failed',
          message: err?.message || 'Unable to update workspace.',
          tone: 'error',
        });
        return null;
      }
    },
    [pushNotification, refreshAll]
  );

  const duplicateWorkspaceById = useCallback(
    async (workspaceId: string, newName: string): Promise<WorkspaceMetadata | null> => {
      setIsSwitchingWorkspace(true);
      try {
        const cloned = await api.duplicateWorkspace(workspaceId, {
          name: newName,
          include_analyst_state: true,
        });
        await selectWorkspace(cloned.workspace_id);
        pushNotification({
          title: `Duplicated workspace "${cloned.name}"`,
          message: 'Cloned all indexed documents, claims, threads, and analyst work.',
          tone: 'success',
        });
        return cloned;
      } catch (err: any) {
        pushNotification({
          title: 'Duplicate workspace failed',
          message: err?.message || 'Unable to duplicate workspace.',
          tone: 'error',
        });
        return null;
      } finally {
        setIsSwitchingWorkspace(false);
      }
    },
    [pushNotification, selectWorkspace]
  );

  const archiveWorkspaceById = useCallback(
    async (workspaceId: string) => {
      try {
        await api.archiveWorkspace(workspaceId);
        await refreshAll();
      } catch (err: any) {
        pushNotification({
          title: 'Archive failed',
          message: err?.message || 'Unable to archive workspace.',
          tone: 'error',
        });
      }
    },
    [pushNotification, refreshAll]
  );

  const restoreWorkspaceById = useCallback(
    async (workspaceId: string) => {
      try {
        await api.restoreWorkspace(workspaceId);
        await refreshAll();
      } catch (err: any) {
        pushNotification({
          title: 'Restore failed',
          message: err?.message || 'Unable to restore archived workspace.',
          tone: 'error',
        });
      }
    },
    [pushNotification, refreshAll]
  );

  const deleteWorkspaceById = useCallback(
    async (workspaceId: string) => {
      setIsSwitchingWorkspace(true);
      try {
        await api.deleteWorkspace(workspaceId);
        if (activeWorkspaceIdRef.current === workspaceId) {
          activeWorkspaceIdRef.current = '';
          setActiveApiWorkspaceId(null);
        }
        inFlightRefreshRef.current = null;
        await refreshAll();
        pushNotification({
          title: 'Workspace deleted',
          message: 'Workspace and its isolated graph data were permanently removed.',
          tone: 'info',
        });
      } catch (err: any) {
        pushNotification({
          title: 'Delete blocked',
          message: err?.message || 'Unable to delete workspace.',
          tone: 'error',
        });
      } finally {
        setIsSwitchingWorkspace(false);
      }
    },
    [pushNotification, refreshAll]
  );

  const resetDemoWorkspace = useCallback(async () => {
    setIsSwitchingWorkspace(true);
    try {
      const demo = await api.resetDemoExplicit();
      activeWorkspaceIdRef.current = demo.workspace_id;
      setActiveApiWorkspaceId(demo.workspace_id);
      setActiveWorkspaceIdState(demo.workspace_id);
      inFlightRefreshRef.current = null;
      await refreshAll();
      pushNotification({
        title: 'Synthetic demonstration reset',
        message: 'Restored canonical DOC_001–DOC_015 benchmark corpus without touching user workspaces.',
        tone: 'success',
      });
    } catch (err: any) {
      pushNotification({
        title: 'Failed to reset demo',
        message: err?.message || 'Backend API must be online.',
        tone: 'error',
      });
    } finally {
      setIsSwitchingWorkspace(false);
    }
  }, [pushNotification, refreshAll]);

  const duplicateDemoWorkspace = useCallback(
    async (newName: string = 'Demo Sandbox Copy'): Promise<WorkspaceMetadata | null> => {
      setIsSwitchingWorkspace(true);
      try {
        const cloned = await api.duplicateDemoExplicit(newName);
        activeWorkspaceIdRef.current = cloned.workspace_id;
        setActiveApiWorkspaceId(cloned.workspace_id);
        setActiveWorkspaceIdState(cloned.workspace_id);
        inFlightRefreshRef.current = null;
        await refreshAll();
        return cloned;
      } catch (err: any) {
        pushNotification({
          title: 'Demo copy failed',
          message: err?.message || 'Unable to duplicate demo workspace.',
          tone: 'error',
        });
        return null;
      } finally {
        setIsSwitchingWorkspace(false);
      }
    },
    [pushNotification, refreshAll]
  );

  const switchToCleanWorkspace = useCallback(async () => {
    const cleanTarget = workspaces.find((w) => !w.is_demo && w.workspace_id === 'research-workspace');
    if (cleanTarget) {
      await selectWorkspace(cleanTarget.workspace_id);
      pushNotification({
        title: 'Clean research workspace active',
        message: 'Switched to isolated personal research workspace.',
        tone: 'info',
        actionTab: 'vault',
        actionLabel: 'Open Source Vault',
      });
      return;
    }
    await createNewWorkspace({
      name: 'Research Workspace',
      description: 'Clean personal workspace ready for uploaded documents.',
      workspace_type: 'personal_investigation',
    });
  }, [workspaces, selectWorkspace, createNewWorkspace, pushNotification]);

  const loadSyntheticDemoWorkspace = useCallback(async () => {
    setIsSwitchingWorkspace(true);
    try {
      const demo = await api.loadDemoExplicit();
      activeWorkspaceIdRef.current = demo.workspace_id;
      setActiveApiWorkspaceId(demo.workspace_id);
      setActiveWorkspaceIdState(demo.workspace_id);
      inFlightRefreshRef.current = null;
      await refreshAll();
      pushNotification({
        title: 'Synthetic demonstration active',
        message: 'Preloaded benchmark sources (DOC_001–DOC_015) are active in the isolated demo workspace.',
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

  const stopGuidedDemo = useCallback(() => {
    setGuidedDemoStep(null);
  }, []);

  const runGuidedDemoStep = useCallback(
    async (stepIndex: number) => {
      const clamped = Math.max(0, Math.min(6, stepIndex));
      setGuidedDemoStep(clamped);
      setDemoModalOpen(false);
      if (backendOnline && activeWorkspaceIdRef.current !== 'demo-synthetic') {
        await loadSyntheticDemoWorkspace();
      }
      if (clamped === 0) {
        setActiveTab('discoveries');
      } else if (clamped === 1) {
        launchInvestigation(
          'What technology was developed by the organization founded by the researcher who worked on Project Prometheus?',
          { autoExecute: true }
        );
      } else if (clamped === 2) {
        openDocumentInVault('DOC_001');
      } else if (clamped === 3) {
        exploreInAtlas({ entityId: 'ent_alyssa_vance', mode: 'explore', lens: 'evidence' });
      } else if (clamped === 4) {
        challengeInStressLab({
          id: `guided_stress_${Date.now()}`,
          title: 'Exclude Critical Primary Paper (DOC_001)',
          question:
            'What technology was developed by the organization founded by the researcher who worked on Project Prometheus?',
          plan: {
            start_entity: 'ent_proj_prometheus',
            steps: [
              { predicate: 'WORKED_ON', direction: 'incoming' },
              { predicate: 'FOUNDED', direction: 'outgoing' },
              { predicate: 'DEVELOPED', direction: 'outgoing' },
            ],
            max_hops: 3,
            target_entity_id: 'ent_tech_synaptic_core',
          },
          targetEntityId: 'ent_tech_synaptic_core',
          targetName: 'Synaptic Core Engine',
          excludedDocumentIds: ['DOC_001'],
          sourceModule: 'Guided Demo',
        });
      } else if (clamped === 5) {
        setActiveTab('stress');
      } else if (clamped === 6) {
        setActiveTab('reports');
      }
    },
    [
      backendOnline,
      challengeInStressLab,
      exploreInAtlas,
      launchInvestigation,
      loadSyntheticDemoWorkspace,
      openDocumentInVault,
      setActiveTab,
    ]
  );

  const startGuidedDemo = useCallback(async () => {
    await runGuidedDemoStep(0);
  }, [runGuidedDemoStep]);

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
      const snap: SavedDiscoverySnapshot = {
        discovery,
        savedAt: new Date().toISOString(),
        workspaceId: activeWorkspaceId,
        graphRevisionAtSave: discovery.graph_revision || health?.graph_revision || '',
      };
      setSavedDiscoveriesAll((prev) => {
        const filtered = prev.filter((item) => item.discovery.discovery_id !== discovery.discovery_id);
        return [snap, ...filtered];
      });
      void durableUpsertRecord(
        activeWorkspaceId,
        'saved_discovery',
        discovery.discovery_id,
        discovery.title,
        snap,
        snap.graphRevisionAtSave
      );
    },
    [activeWorkspaceId, health?.graph_revision]
  );

  const removeSavedDiscovery = useCallback(
    (discoveryId: string) => {
      setSavedDiscoveriesAll((prev) =>
        prev.filter((item) => item.discovery.discovery_id !== discoveryId)
      );
      void durableDeleteRecord(activeWorkspaceId, 'saved_discovery', discoveryId);
    },
    [activeWorkspaceId]
  );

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
    workspaces,
    activeWorkspace,
    activeWorkspaceId,
    saveStatus,
    selectWorkspace,
    createNewWorkspace,
    renameWorkspace,
    duplicateWorkspaceById,
    archiveWorkspaceById,
    restoreWorkspaceById,
    deleteWorkspaceById,
    resetDemoWorkspace,
    duplicateDemoWorkspace,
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
    guidedDemoStep,
    startGuidedDemo,
    runGuidedDemoStep,
    stopGuidedDemo,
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
