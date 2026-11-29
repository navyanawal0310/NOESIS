import React, { useEffect, useState } from 'react';
import {
  Claim,
  Entity,
  HealthData,
  IngestionJob,
  LLMStatus,
  NavigationTab,
  ReasoningResult,
  StructuredQueryPlan,
} from './types';
import { api } from './services/api';
import { NavigationSidebar } from './components/NavigationSidebar';
import { TopHeader } from './components/TopHeader';
import { InvestigationWorkspace } from './components/InvestigationWorkspace';
import { KnowledgeGraphExplorer } from './components/KnowledgeGraphExplorer';
import { SourceVault } from './components/SourceVault';
import { ConflictRadar } from './components/ConflictRadar';
import { StressLab } from './components/StressLab';
import { ResearchBench } from './components/ResearchBench';
import { ValidationCenter } from './components/ValidationCenter';
import { InsideNoesis } from './components/demo/InsideNoesis';
import { EvidenceInspectorDrawer } from './components/EvidenceInspectorDrawer';
import { EntityDetailModal } from './components/EntityDetailModal';

export const App: React.FC = () => {
  const getInitialTab = (): NavigationTab => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('tab');
      if (p && ['inside', 'investigation', 'atlas', 'vault', 'radar', 'stress', 'bench', 'validation'].includes(p)) {
        return p as NavigationTab;
      }
    }
    return 'investigation';
  };

  const [activeTab, setActiveTab] = useState<NavigationTab>(getInitialTab);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [llmStatus, setLlmStatus] = useState<LLMStatus | null>(null);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [selectedEntity, setSelectedEntity] = useState<Entity | null>(null);
  const [selectedClaim, setSelectedClaim] = useState<Claim | null>(null);
  const [vaultDocId, setVaultDocId] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<IngestionJob | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [lastRefreshTimestamp, setLastRefreshTimestamp] = useState<number>(Date.now());

  const refreshAll = async () => {
    setIsRefreshing(true);
    try {
      const [h, ents, llm, clms] = await Promise.all([
        api.getHealth(),
        api.getEntities(),
        api.getLLMStatus().catch(() => null),
        api.getClaims().catch(() => []),
      ]);
      setHealth(h);
      setEntities(ents);
      if (llm) setLlmStatus(llm);
      if (clms) setClaims(clms);
      setLastRefreshTimestamp(Date.now());
    } catch (err) {
      console.error('Error refreshing telemetry:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    refreshAll();
  }, []);

  // Keyboard shortcut navigation (1-7) when not typing in an input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      ) {
        return;
      }

      const keyMap: Record<string, NavigationTab> = {
        '0': 'inside',
        '1': 'investigation',
        '2': 'atlas',
        '3': 'vault',
        '4': 'radar',
        '5': 'stress',
        '6': 'bench',
        '7': 'validation',
      };

      if (keyMap[e.key]) {
        setActiveTab(keyMap[e.key]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSelectDocument = (docId: string) => {
    setVaultDocId(docId);
    setActiveTab('vault');
  };

  const handleNavigateToAtlasFromVault = (opts: { entityId?: string; claimId?: string }) => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams();
      params.set('tab', 'atlas');
      if (opts.entityId) params.set('entity', opts.entityId);
      if (opts.claimId) params.set('claim', opts.claimId);
      window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
    }
    setActiveTab('atlas');
  };

  const handleExecuteQuery = async (plan: StructuredQueryPlan): Promise<ReasoningResult> => {
    return await api.executeQuery(plan);
  };

  const handleIngestionComplete = (_docId?: string, _result?: any) => {
    refreshAll();
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#09090B] text-[#FAFAFA] font-sans antialiased">
      {/* Collapsible Left Navigation Sidebar */}
      <NavigationSidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        health={health}
        llmStatus={llmStatus}
        activeJob={activeJob}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[#09090B]">
        {/* Top Header */}
        <TopHeader
          activeTab={activeTab}
          activeJob={activeJob}
          onRefresh={refreshAll}
          isRefreshing={isRefreshing}
        />

        {/* View Content */}
        <main className={`flex-1 ${activeTab === 'inside' || activeTab === 'investigation' || activeTab === 'atlas' || activeTab === 'vault' ? 'p-0 overflow-hidden h-[calc(100vh-52px)]' : 'overflow-y-auto p-6'} bg-[#141413]`}>
          {activeTab === 'inside' && (
            <InsideNoesis
              onNavigateToInvestigation={() => setActiveTab('investigation')}
              onNavigateToAtlas={() => setActiveTab('atlas')}
            />
          )}

          {activeTab === 'investigation' && (
            <InvestigationWorkspace
              entities={entities}
              claims={claims}
              health={health}
              llmStatus={llmStatus}
              onSelectEntity={(ent) => setSelectedEntity(ent)}
              onSelectClaim={(clm) => setSelectedClaim(clm)}
              onSelectDocument={handleSelectDocument}
              onNavigateToGraph={() => setActiveTab('atlas')}
              onExecuteQuery={handleExecuteQuery}
            />
          )}

          {activeTab === 'atlas' && (
            <KnowledgeGraphExplorer
              entities={entities}
              claims={claims}
              onSelectEntity={(ent) => setSelectedEntity(ent)}
              onSelectClaim={(clm) => setSelectedClaim(clm)}
              onSelectDocument={handleSelectDocument}
              onNavigateToInvestigation={() => setActiveTab('investigation')}
              lastRefreshTimestamp={lastRefreshTimestamp}
            />
          )}

          {activeTab === 'vault' && (
            <SourceVault
              initialDocumentId={vaultDocId}
              llmStatus={llmStatus}
              onIngestionComplete={handleIngestionComplete}
              onActiveJobChange={setActiveJob}
              onSelectedDocumentChange={(docId) => setVaultDocId(docId)}
              onSelectClaim={(clm) => setSelectedClaim(clm)}
              onNavigateToAtlas={handleNavigateToAtlasFromVault}
              onNavigateToInvestigation={() => setActiveTab('investigation')}
              onNavigateToStressLab={() => setActiveTab('stress')}
              onNavigateToRadar={() => setActiveTab('radar')}
            />
          )}

          {activeTab === 'radar' && (
            <ConflictRadar
              onSelectClaim={(clm) => setSelectedClaim(clm)}
              onSelectDocument={handleSelectDocument}
              onSelectEntity={(ent) => setSelectedEntity(ent)}
              onNavigateToAtlas={() => setActiveTab('atlas')}
            />
          )}

          {activeTab === 'stress' && (
            <StressLab
              onSelectEntity={(ent) => setSelectedEntity(ent)}
              onSelectClaim={(clm) => setSelectedClaim(clm)}
              onSelectDocument={handleSelectDocument}
            />
          )}

          {activeTab === 'bench' && <ResearchBench />}

          {activeTab === 'validation' && <ValidationCenter />}
        </main>
      </div>

      {/* Reusable Evidence Inspector Drawer */}
      <EvidenceInspectorDrawer
        claim={selectedClaim}
        onClose={() => setSelectedClaim(null)}
        onSelectDocument={handleSelectDocument}
        onSelectEntity={(ent) => setSelectedEntity(ent)}
      />

      {/* Entity Detail Modal */}
      <EntityDetailModal
        entity={selectedEntity}
        onClose={() => setSelectedEntity(null)}
      />
    </div>
  );
};

export default App;
