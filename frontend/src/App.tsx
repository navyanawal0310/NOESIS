import React, { useRef } from 'react';
import { api } from './services/api';
import { NoesisProvider, useNoesis } from './context/NoesisContext';
import { NavigationSidebar } from './components/NavigationSidebar';
import { TopHeader } from './components/TopHeader';
import { HomePage } from './components/HomePage';
import { InvestigationWorkspace } from './components/InvestigationWorkspace';
import { InvestigationCanvas } from './components/InvestigationCanvas';
import { HypothesisManager } from './components/HypothesisManager';
import { SavedFindingsLibrary } from './components/SavedFindingsLibrary';
import { AddToCanvasModal } from './components/AddToCanvasModal';
import { DiscoveriesPage } from './components/DiscoveriesPage';
import { KnowledgeGraphExplorer } from './components/KnowledgeGraphExplorer';
import { TimelinePage } from './components/TimelinePage';
import { SourceVault } from './components/SourceVault';
import { ConflictRadar } from './components/ConflictRadar';
import { StressLab } from './components/StressLab';
import { SystemIntelligence } from './components/SystemIntelligence';
import { SettingsView } from './components/SettingsView';
import { InsideNoesis } from './components/demo/InsideNoesis';
import { EvidenceInspectorDrawer } from './components/EvidenceInspectorDrawer';
import { EntityDetailModal } from './components/EntityDetailModal';
import { CommandPalette } from './components/CommandPalette';
import { OnboardingModal } from './components/OnboardingModal';
import { DemoExplorerModal } from './components/DemoExplorerModal';
import { IngestionJob, StructuredQueryPlan } from './types';

const NoesisShell: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    vaultDocId,
    setVaultDocId,
    health,
    llmStatus,
    entities,
    claims,
    evidence,
    documents,
    selectedEntity,
    setSelectedEntity,
    selectedClaim,
    setSelectedClaim,
    setActiveJob,
    refreshAll,
    lastRefreshTimestamp,
    openDocumentInVault,
    exploreInAtlas,
    launchInvestigation,
    pushNotification,
  } = useNoesis();

  const lastJobRef = useRef<IngestionJob | null>(null);

  const handleExecuteQuery = async (plan: StructuredQueryPlan) => {
    return await api.executeQuery(plan);
  };

  const handleActiveJobChange = (job: IngestionJob | null) => {
    setActiveJob(job);
    const prev = lastJobRef.current;
    if (prev && prev.job_id && job === null && prev.status.toUpperCase() === 'FAILED') {
      pushNotification({
        title: 'Document ingestion failed',
        message: prev.error_message || `Extraction failed for ${prev.document_id}.`,
        tone: 'error',
        persistent: true,
        actionTab: 'vault',
        actionLabel: 'Inspect Source Vault',
      });
    }
    lastJobRef.current = job;
  };

  const handleIngestionComplete = (docId?: string, result?: any) => {
    const accepted = Number(result?.claims_accepted ?? 0);
    const rejected = Number(result?.claims_rejected ?? 0);
    const isPartial = rejected > 0 && accepted > 0;
    pushNotification({
      title: isPartial ? 'Document partially ingested' : 'Document ingestion complete',
      message: `${docId || 'Source'} indexed ${accepted} accepted claim${accepted === 1 ? '' : 's'}${
        rejected > 0 ? ` (${rejected} unverified candidate${rejected === 1 ? '' : 's'} rejected)` : ''
      }.`,
      tone: isPartial ? 'warning' : 'success',
      actionTab: 'vault',
      actionLabel: 'View in Source Vault',
    });
    void refreshAll();
  };

  const fullBleedCanvas =
    activeTab === 'inside' ||
    activeTab === 'investigation' ||
    activeTab === 'canvas' ||
    activeTab === 'hypotheses' ||
    activeTab === 'findings' ||
    activeTab === 'discoveries' ||
    activeTab === 'atlas' ||
    activeTab === 'timeline' ||
    activeTab === 'radar' ||
    activeTab === 'stress' ||
    activeTab === 'vault';

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#141413] text-[#F0EEE6] font-sans antialiased">
      {/* Collapsible Editorial Sidebar */}
      <NavigationSidebar />

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[#141413]">
        <TopHeader />

        <main
          className={`flex-1 min-w-0 bg-[#141413] ${
            fullBleedCanvas
              ? 'p-0 overflow-hidden h-[calc(100vh-52px)]'
              : 'overflow-y-auto'
          }`}
        >
          {activeTab === 'home' && <HomePage />}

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
              onSelectDocument={openDocumentInVault}
              onNavigateToGraph={() => setActiveTab('atlas')}
              onExecuteQuery={handleExecuteQuery}
            />
          )}

          {activeTab === 'canvas' && <InvestigationCanvas />}

          {activeTab === 'hypotheses' && <HypothesisManager />}

          {activeTab === 'findings' && <SavedFindingsLibrary />}

          {activeTab === 'discoveries' && <DiscoveriesPage />}

          {activeTab === 'atlas' && (
            <KnowledgeGraphExplorer
              entities={entities}
              claims={claims}
              evidence={evidence}
              documents={documents}
              onSelectEntity={(ent) => setSelectedEntity(ent)}
              onSelectClaim={(clm) => setSelectedClaim(clm)}
              onSelectDocument={openDocumentInVault}
              onNavigateToInvestigation={(q) =>
                q ? launchInvestigation(q, { autoExecute: true }) : setActiveTab('investigation')
              }
              lastRefreshTimestamp={lastRefreshTimestamp}
            />
          )}

          {activeTab === 'timeline' && <TimelinePage />}

          {activeTab === 'vault' && (
            <SourceVault
              initialDocumentId={vaultDocId}
              llmStatus={llmStatus}
              onIngestionComplete={handleIngestionComplete}
              onActiveJobChange={handleActiveJobChange}
              onSelectedDocumentChange={(docId) => setVaultDocId(docId)}
              onSelectClaim={(clm) => setSelectedClaim(clm)}
              onNavigateToAtlas={exploreInAtlas}
              onNavigateToInvestigation={(opts) => {
                if (opts?.entity) {
                  launchInvestigation(`What is known about ${opts.entity.canonical_name}?`, {
                    autoExecute: true,
                  });
                } else {
                  setActiveTab('investigation');
                }
              }}
              onNavigateToStressLab={() => setActiveTab('stress')}
              onNavigateToRadar={() => setActiveTab('radar')}
            />
          )}

          {activeTab === 'radar' && (
            <ConflictRadar
              onSelectClaim={(clm) => setSelectedClaim(clm)}
              onSelectDocument={openDocumentInVault}
              onSelectEntity={(ent) => setSelectedEntity(ent)}
              onNavigateToAtlas={() => setActiveTab('atlas')}
            />
          )}

          {activeTab === 'stress' && (
            <StressLab
              onSelectEntity={(ent) => setSelectedEntity(ent)}
              onSelectClaim={(clm) => setSelectedClaim(clm)}
              onSelectDocument={openDocumentInVault}
            />
          )}

          {(activeTab === 'system-intelligence' ||
            activeTab === 'bench' ||
            activeTab === 'validation') && <SystemIntelligence />}

          {activeTab === 'settings' && <SettingsView />}
        </main>
      </div>

      {/* Global Overlays */}
      <CommandPalette />
      <OnboardingModal />
      <DemoExplorerModal />

      <EvidenceInspectorDrawer
        claim={selectedClaim}
        onClose={() => setSelectedClaim(null)}
        onSelectDocument={openDocumentInVault}
        onSelectEntity={(ent) => setSelectedEntity(ent)}
      />

      <EntityDetailModal
        entity={selectedEntity}
        onClose={() => setSelectedEntity(null)}
      />

      <AddToCanvasModal />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <NoesisProvider>
      <NoesisShell />
    </NoesisProvider>
  );
};

export default App;
