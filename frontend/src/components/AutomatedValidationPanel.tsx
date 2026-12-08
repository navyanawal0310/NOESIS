import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Clock,
  RefreshCw,
  Terminal,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { AutomatedValidationReport } from '../types';

export const AutomatedValidationPanel: React.FC = () => {
  const [report, setReport] = useState<AutomatedValidationReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [personaFilter, setPersonaFilter] = useState<string>('ALL');

  const fetchReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getAutomatedProductValidation();
      setReport(data);
    } catch {
      setError('Unable to reach automated product validation endpoint.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchReport();
  }, []);

  const personas = report
    ? Array.from(new Set(report.scenarios.map((s) => s.persona))).sort()
    : [];

  const filteredScenarios = report
    ? report.scenarios.filter((s) => personaFilter === 'ALL' || s.persona === personaFilter)
    : [];

  const meanDurationMs =
    report && report.scenarios.length > 0
      ? report.scenarios.reduce((acc, s) => acc + s.duration_ms, 0) / report.scenarios.length
      : 0;

  return (
    <div className="space-y-4">
      <div className="p-5 rounded-xl border border-[#343430] bg-[#1B1B19] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#D97757]" />
              <h2 className="text-[16px] font-semibold text-[#F0EEE6]">
                Automated Product Experience Validation (Playwright Simulated Personas)
              </h2>
            </div>
            <p className="text-[12px] text-[#A6A59F] max-w-3xl leading-relaxed">
              Reusable Playwright end-to-end journey suite simulating real product workflows across personas.
              <span className="text-[#E3B065] font-medium">
                {' '}
                Explicit distinction: these are automated simulated software checks, not human participant studies.
              </span>
            </p>
          </div>
          <button
            onClick={() => void fetchReport()}
            className="px-3 py-1.5 rounded-lg border border-[#343430] bg-[#242422] hover:bg-[#30302C] text-[12px] text-[#F0EEE6] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Results</span>
          </button>
        </div>

        {error ? (
          <div className="p-3 rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 text-[12px] text-[#FDA4AF] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : !report || report.status === 'pending_execution' || report.executed_journeys === 0 ? (
          <div className="p-4 rounded-lg border border-[#343430] bg-[#141413] space-y-2">
            <div className="text-[13px] font-medium text-[#F0EEE6]">
              Validation suite ready — no persisted Playwright run recorded yet (0 / {report?.target_journeys || 50} target journeys)
            </div>
            <p className="text-[12px] text-[#8C8A82]">
              {report?.methodology ||
                'Run scripts/run_product_validation.py against live Vite + FastAPI servers to measure simulated journeys toward the 50-journey target.'}
            </p>
            <div className="flex items-center gap-2 px-3 py-2 rounded bg-[#181816] border border-[#2A2A27] text-[11px] font-mono text-[#D97757]">
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              <span>python scripts/run_product_validation.py</span>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-[#141413] border border-[#343430]">
                <div className="text-[11px] text-[#8C8A82]">Journeys Executed</div>
                <div className="text-[20px] font-semibold text-[#F0EEE6] mt-0.5">
                  {report.executed_journeys}
                  <span className="text-[12px] font-normal text-[#7E7C75]">
                    {' '}
                    / {report.target_journeys} target
                  </span>
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#141413] border border-[#343430]">
                <div className="text-[11px] text-[#8C8A82]">Passed Journeys</div>
                <div className="text-[20px] font-semibold text-[#34D399] mt-0.5">
                  {report.passed_journeys}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#141413] border border-[#343430]">
                <div className="text-[11px] text-[#8C8A82]">Failed Journeys</div>
                <div className="text-[20px] font-semibold text-[#F43F5E] mt-0.5">
                  {report.failed_journeys}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#141413] border border-[#343430]">
                <div className="text-[11px] text-[#8C8A82]">Simulated Mean Time</div>
                <div className="text-[20px] font-semibold text-[#F0EEE6] mt-0.5">
                  {Math.round(meanDurationMs)} ms
                </div>
              </div>
            </div>

            <div className="p-3 rounded-lg border border-[#343430] bg-[#141413] text-[11.5px] text-[#B0AEA6]">
              {report.disclaimer}
              {report.executed_at && (
                <span className="ml-2 font-mono text-[10px] text-[#7E7C75]">
                  (Run: {new Date(report.executed_at).toLocaleString()})
                </span>
              )}
            </div>

            {personas.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setPersonaFilter('ALL')}
                  className={`px-2.5 py-1 rounded-md text-[11px] border ${
                    personaFilter === 'ALL'
                      ? 'bg-[#D97757]/15 border-[#D97757] text-[#F0EEE6]'
                      : 'bg-[#141413] border-[#343430] text-[#8C8A82] hover:text-[#F0EEE6]'
                  }`}
                >
                  All Personas ({report.scenarios.length})
                </button>
                {personas.map((persona) => (
                  <button
                    key={persona}
                    onClick={() => setPersonaFilter(persona)}
                    className={`px-2.5 py-1 rounded-md text-[11px] border ${
                      personaFilter === persona
                        ? 'bg-[#D97757]/15 border-[#D97757] text-[#F0EEE6]'
                        : 'bg-[#141413] border-[#343430] text-[#8C8A82] hover:text-[#F0EEE6]'
                    }`}
                  >
                    {persona}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {filteredScenarios.map((sc) => (
                <div
                  key={sc.scenario_id}
                  className="p-3 rounded-lg border border-[#343430] bg-[#141413] flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {sc.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#F43F5E] shrink-0" />
                      )}
                      <span className="text-[11px] font-mono text-[#D97757]">{sc.scenario_id}</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#242422] text-[10px] text-[#E6E4DC]">
                        {sc.persona}
                      </span>
                      <span className="text-[12.5px] font-medium text-[#F0EEE6] truncate">
                        {sc.task_objective}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[#A6A59F] pl-6">{sc.observed_outcome}</p>
                    <p className="text-[10.5px] text-[#7E7C75] pl-6">
                      Expected: {sc.expected_outcome}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#8C8A82] shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{Math.round(sc.duration_ms)} ms</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
