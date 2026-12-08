import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Cpu,
  Database,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { api } from '../services/api';
import type { AutomatedValidationReport, StorageStatusResponse } from '../types';
import { ResearchBench } from './ResearchBench';
import { ValidationCenter } from './ValidationCenter';

export const SystemIntelligence: React.FC = () => {
  const {
    systemSubTab,
    setSystemSubTab,
    backendOnline,
    health,
    llmStatus,
    refreshAll,
    isRefreshing,
    activeWorkspace,
    activeWorkspaceId,
    contradictionsCount,
  } = useNoesis();

  const [autoValidation, setAutoValidation] = useState<AutomatedValidationReport | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageStatusResponse | null>(null);

  useEffect(() => {
    if (!backendOnline) return;
    api.getAutomatedProductValidation().then(setAutoValidation).catch(() => {});
    api.getStorageStatus().then(setStorageStatus).catch(() => {});
  }, [backendOnline, health?.graph_revision]);

  const llmOnline = Boolean(backendOnline && llmStatus?.available);

  return (
    <div className="min-h-full bg-[#141413] text-[#F0EEE6]">
      <div className="max-w-7xl mx-auto px-5 lg:px-8 py-6 space-y-6">
        {/* Sub-navigation consolidating Telemetry, Research Bench & Validation */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#343430] pb-4">
          <div className="flex items-center gap-1.5 bg-[#1B1B19] p-1 rounded-lg border border-[#343430]">
            <button
              type="button"
              onClick={() => setSystemSubTab('overview')}
              className={`px-3 py-1.5 rounded-md text-[12.5px] font-medium flex items-center gap-1.5 transition-colors ${
                systemSubTab === 'overview'
                  ? 'bg-[#242422] text-[#F0EEE6] border border-[#343430]'
                  : 'text-[#B0AEA6] hover:text-[#F0EEE6]'
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-[#D97757]" />
              Telemetry & Runtime
            </button>

            <button
              type="button"
              onClick={() => setSystemSubTab('bench')}
              className={`px-3 py-1.5 rounded-md text-[12.5px] font-medium flex items-center gap-1.5 transition-colors ${
                systemSubTab === 'bench'
                  ? 'bg-[#242422] text-[#F0EEE6] border border-[#343430]'
                  : 'text-[#B0AEA6] hover:text-[#F0EEE6]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#D97757]" />
              Research Bench
            </button>

            <button
              type="button"
              onClick={() => setSystemSubTab('validation')}
              className={`px-3 py-1.5 rounded-md text-[12.5px] font-medium flex items-center gap-1.5 transition-colors ${
                systemSubTab === 'validation'
                  ? 'bg-[#242422] text-[#F0EEE6] border border-[#343430]'
                  : 'text-[#B0AEA6] hover:text-[#F0EEE6]'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5 text-[#5E9E7C]" />
              Validation Center
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              void refreshAll();
            }}
            disabled={isRefreshing}
            className="px-3 py-1.5 rounded-md border border-[#343430] bg-[#242422] hover:border-[#D97757] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#D97757]' : ''}`} />
            Refresh Telemetry
          </button>
        </div>

        {systemSubTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-5 rounded-xl border border-[#343430] bg-[#1B1B19] space-y-2">
                <div className="flex items-center gap-2 text-[#B0AEA6] text-[12px]">
                  <Activity className="w-4 h-4 text-[#D97757]" />
                  <span>Backend API Status</span>
                </div>
                <div className={`text-[18px] font-semibold ${backendOnline ? 'text-[#5E9E7C]' : 'text-[#E58A78]'}`}>
                  {backendOnline ? 'Operational' : 'Unreachable'}
                </div>
                <p className="text-[12px] text-[#7E7C75]">
                  {backendOnline
                    ? `Version ${health?.version || '1.0.0'} · Active graph revision ${health?.graph_revision || 'n/a'}`
                    : 'FastAPI server is offline. Deterministic and extraction endpoints unavailable.'}
                </p>
              </div>

              <div className="p-5 rounded-xl border border-[#343430] bg-[#1B1B19] space-y-2">
                <div className="flex items-center gap-2 text-[#B0AEA6] text-[12px]">
                  <Cpu className="w-4 h-4 text-[#D99B43]" />
                  <span>Local AI Provider (Ollama)</span>
                </div>
                <div className={`text-[18px] font-semibold ${llmOnline ? 'text-[#5E9E7C]' : 'text-[#E3B065]'}`}>
                  {llmOnline ? 'Connected' : 'Offline'}
                </div>
                <p className="text-[12px] text-[#7E7C75]">
                  Configured model: <span className="text-[#F0EEE6]">{llmStatus?.configured_model || 'qwen3:4b'}</span>.{' '}
                  {llmOnline
                    ? 'Freeform query planning and claim extraction ready.'
                    : 'Deterministic graph traversal and evidence verification remain active.'}
                </p>
              </div>

              <div className="p-5 rounded-xl border border-[#343430] bg-[#1B1B19] space-y-2">
                <div className="flex items-center gap-2 text-[#B0AEA6] text-[12px]">
                  <Database className="w-4 h-4 text-[#4B93A6]" />
                  <span>Knowledge Repository</span>
                </div>
                <div className="text-[18px] font-semibold text-[#F0EEE6]">
                  {!backendOnline
                    ? 'Unavailable'
                    : health?.storage_mode === 'sqlite'
                    ? 'SQLite Persistent (WAL)'
                    : health?.storage_mode === 'neo4j'
                    ? 'Neo4j Persistent'
                    : 'In-Memory Native Graph'}
                </div>
                <p className="text-[12px] text-[#7E7C75]">
                  Workspace: {activeWorkspace?.name || activeWorkspaceId} ·{' '}
                  {health?.total_claims ?? 0} claims / {contradictionsCount} conflicts
                </p>
              </div>
            </div>

            <div className="p-5 rounded-xl border border-[#343430] bg-[#1B1B19] space-y-3">
              <h2 className="text-[15px] font-medium text-[#F0EEE6]">
                Repository Breakdown
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-[13px]">
                <div className="p-3 rounded-lg bg-[#242422] border border-[#343430]">
                  <div className="text-[11px] text-[#7E7C75]">Documents</div>
                  <div className="text-[20px] font-semibold text-[#F0EEE6] mt-0.5">{health?.total_documents ?? 0}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#242422] border border-[#343430]">
                  <div className="text-[11px] text-[#7E7C75]">Entities</div>
                  <div className="text-[20px] font-semibold text-[#F0EEE6] mt-0.5">{health?.total_entities ?? 0}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#242422] border border-[#343430]">
                  <div className="text-[11px] text-[#7E7C75]">Claims</div>
                  <div className="text-[20px] font-semibold text-[#F0EEE6] mt-0.5">{health?.total_claims ?? 0}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#242422] border border-[#343430]">
                  <div className="text-[11px] text-[#7E7C75]">Evidence Records</div>
                  <div className="text-[20px] font-semibold text-[#F0EEE6] mt-0.5">{health?.total_evidence ?? 0}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#242422] border border-[#343430]">
                  <div className="text-[11px] text-[#7E7C75]">Conflicts</div>
                  <div className="text-[20px] font-semibold text-[#F0EEE6] mt-0.5">{contradictionsCount}</div>
                </div>
              </div>
            </div>

            {/* Consolidated Verification & Known Limitations */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-5 rounded-xl border border-[#343430] bg-[#1B1B19] space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-medium text-[#F0EEE6] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#5E9E7C]" />
                    Measured System Verification
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSystemSubTab('validation')}
                    className="text-[12px] text-[#D97757] hover:underline"
                  >
                    Inspect details →
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-[12px]">
                  <div className="p-3 rounded-lg bg-[#141413] border border-[#343430]">
                    <div className="text-[#7E7C75] text-[11px]">Playwright Automated Journeys</div>
                    <div className="text-[15px] font-semibold text-[#F0EEE6] mt-0.5">
                      {autoValidation
                        ? `${autoValidation.passed_journeys} / ${autoValidation.executed_journeys} passed`
                        : 'Pending'}
                    </div>
                    <div className="text-[10.5px] text-[#7E7C75]">Automated software simulation only</div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#141413] border border-[#343430]">
                    <div className="text-[#7E7C75] text-[11px]">Durable Workspace Store</div>
                    <div className="text-[15px] font-semibold text-[#F0EEE6] mt-0.5">
                      {storageStatus
                        ? `${storageStatus.workspace_count} workspaces (v${storageStatus.schema_version})`
                        : health?.storage_mode || 'Unavailable'}
                    </div>
                    <div className="text-[10.5px] text-[#7E7C75]">Isolated per-workspace WAL SQLite</div>
                  </div>
                </div>
                <p className="text-[12px] text-[#B0AEA6] leading-relaxed">
                  All claims ingested into NOESIS pass deterministic exact-quotation and character-offset checks (lexically verified against source text). Use Research Bench and Validation Center sub-tabs for measured evaluation outputs and pending NIC-50 human protocol.
                </p>
              </div>

              <div className="p-5 rounded-xl border border-[#343430] bg-[#1B1B19] space-y-2.5">
                <h2 className="text-[15px] font-medium text-[#F0EEE6]">
                  Transparent Known Limitations
                </h2>
                <ul className="space-y-1.5 text-[12.5px] text-[#B0AEA6] list-disc pl-4 leading-relaxed">
                  <li>
                    <strong className="text-[#F0EEE6]">Local AI Availability:</strong> Freeform claim extraction and open-ended NL planning require local Ollama ({llmStatus?.configured_model || 'qwen3:4b'}); deterministic traversal, Atlas, Source Vault, Conflict Radar, and Stress Lab stay functional offline.
                  </li>
                  <li>
                    <strong className="text-[#F0EEE6]">Evidence Gate Scope:</strong> Offset checks confirm exact textual presence of quotes in a document; they do not establish real-world truth without human scrutiny.
                  </li>
                  <li>
                    <strong className="text-[#F0EEE6]">Scanned PDFs:</strong> Image-only documents lacking extractable text require external OCR before ingestion.
                  </li>
                  <li>
                    <strong className="text-[#F0EEE6]">Validation Distinction:</strong> Automated Playwright scenarios verify end-to-end UI workflows across personas and are strictly separated from pending human participant studies.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {systemSubTab === 'bench' && <ResearchBench />}

        {systemSubTab === 'validation' && <ValidationCenter />}
      </div>
    </div>
  );
};
