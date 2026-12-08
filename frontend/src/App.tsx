import React, { Component, ErrorInfo, ReactNode, useRef } from 'react';
import { api } from './services/api';
import { NoesisProvider, useNoesis } from './context/NoesisContext';
import { NavigationSidebar } from './components/NavigationSidebar';
import { TopHeader } from './components/TopHeader';
import { HomePage } from './components/HomePage';
import { InvestigationWorkspace } from './components/InvestigationWorkspace';
import { InvestigationCanvas } from './components/InvestigationCanvas';
import { HypothesisManager } from './components/HypothesisManager';
import { SavedFindingsLibrary } from './components/SavedFindingsLibrary';
import { ReportsView } from './components/ReportsView';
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
import { GuidedDemoBar } from './components/GuidedDemoBar';
import { IngestionJob, StructuredQueryPlan } from './types';

class ViewErrorBoundary extends Component<
  { activeTab: string; onResetTab: () => void; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[NOESIS ViewErrorBoundary]', this.props.activeTab, error, info);
  }

  componentDidUpdate(prevProps: { activeTab: string }) {
    if (prevProps.activeTab !== this.props.activeTab && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="p-8 max-w-2xl mx-auto">
          <div className="rounded-xl border border-[#D96B57]/40 bg-[#242422] p-6 space-y-3">
            <h2 className="text-[16px] font-semibold text-[#F0EEE6]">View encountered an unexpected error</h2>
            <p className="text-[13px] text-[#B0AEA6]">
              The rest of NOESIS remains operational. Error in <code className="text-[#E58A78]">{this.props.activeTab}</code>:{' '}
              {this.state.error.message}
            </p>
            {this.state.error.stack && (
              <pre className="text-[11px] font-mono text-[#7E7C75] bg-[#141413] p-2.5 rounded border border-[#343430] overflow-x-auto whitespace-pre-wrap">
                {this.state.error.stack.split('\n').slice(0, 5).join('\n')}
              </pre>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="px-3 py-1.5 rounded-md bg-[#D97757] text-[#141413] text-[12px] font-medium"
              >
                Retry View
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ error: null });
                  this.props.onResetTab();
                }}
                className="px-3 py-1.5 rounded-md bg-[#1B1B19] border border-[#343430] text-[#F0EEE6] text-[12px]"
              >
                Return Home
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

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
    activeTab === 'reports' ||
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
          <ViewErrorBoundary activeTab={activeTab} onResetTab={() => setActiveTab('home')}>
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

          {activeTab === 'reports' && <ReportsView />}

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
          </ViewErrorBoundary>
        </main>
      </div>

      {/* Global Overlays */}
      <CommandPalette />
      <OnboardingModal />
      <DemoExplorerModal />
      <GuidedDemoBar />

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
