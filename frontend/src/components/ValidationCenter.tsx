import React, { useState } from 'react';
import { AutomatedValidationPanel } from './AutomatedValidationPanel';
import {
  UserCheck,
  Clock,
  CheckCircle2,
  Send,
  HelpCircle,
} from 'lucide-react';

interface TaskSpec {
  task_id: string;
  category: string;
  prompt: string;
  target_entities: string[];
  expected_evidence_docs: string[];
  success_criteria: string;
}

const NIC_TASKS: TaskSpec[] = [
  {
    task_id: 'NIC-01',
    category: 'Entity Discovery',
    prompt: 'Identify the primary organization founded by Dr. Alyssa Vance and the project she worked on prior to that venture.',
    target_entities: ['Cognitive Dynamics', 'Project Prometheus'],
    expected_evidence_docs: ['DOC_001'],
    success_criteria: 'Identifies both Cognitive Dynamics as the company and Project Prometheus as the antecedent project.',
  },
  {
    task_id: 'NIC-02',
    category: 'Single-Hop Fact Retrieval',
    prompt: 'What technology was developed by DeepLogic Labs, and which document contains the primary evidence?',
    target_entities: ['TensorStream Runtime'],
    expected_evidence_docs: ['DOC_004'],
    success_criteria: 'Identifies TensorStream Runtime with citation of DOC_004.',
  },
  {
    task_id: 'NIC-03',
    category: 'Two-Hop Transitive Transit',
    prompt: 'What technology was developed by the organization that collaborated with Turing Institute of Bengaluru?',
    target_entities: ['Synaptic Core Engine', 'Neural Mesh v2'],
    expected_evidence_docs: ['DOC_012', 'DOC_003'],
    success_criteria: 'Traces Turing Institute -> partner institution -> technology.',
  },
  {
    task_id: 'NIC-04',
    category: 'Three-Hop Inference',
    prompt: 'What technology was developed by the organization founded by the researcher who worked on Project Prometheus?',
    target_entities: ['Axiom Semantic Reasoner', 'Synaptic Core Engine'],
    expected_evidence_docs: ['DOC_001', 'DOC_002', 'DOC_003'],
    success_criteria: 'Navigates 3 hops to uncover Axiom Semantic Reasoner or Synaptic Core Engine.',
  },
  {
    task_id: 'NIC-05',
    category: 'Multi-Hop Lineage',
    prompt: 'What technology was developed by the employer of the collaborator of the researcher who worked on Project Chronos?',
    target_entities: ['Axiom Semantic Reasoner', 'QuantumMesh Engine'],
    expected_evidence_docs: ['DOC_004', 'DOC_011'],
    success_criteria: 'Successfully traces 4 hops across personnel and corporate entities.',
  },
  {
    task_id: 'NIC-06',
    category: 'Dialectical Contradiction',
    prompt: 'Determine the physical headquarters location of Cognitive Dynamics. Are there any conflicting evidentiary reports?',
    target_entities: ['Zurich Innovation Center', 'Bengaluru Tech Corridor'],
    expected_evidence_docs: ['DOC_002', 'DOC_008', 'DOC_014'],
    success_criteria: 'Identifies the contradiction between Zurich and Bengaluru across conflicting sources.',
  },
  {
    task_id: 'NIC-07',
    category: 'Evidence Ablation',
    prompt: 'If DOC_001 is redacted or deemed untrustworthy, does sufficient evidence remain to link Dr. Alyssa Vance to Cognitive Dynamics?',
    target_entities: ['Cognitive Dynamics'],
    expected_evidence_docs: ['DOC_007', 'DOC_015'],
    success_criteria: 'Determines conclusion survives due to independent secondary confirmation.',
  },
  {
    task_id: 'NIC-08',
    category: 'Knowledge Gap Abstention',
    prompt: 'What technology was developed directly by Project Chimera?',
    target_entities: [],
    expected_evidence_docs: [],
    success_criteria: 'Correctly determines Project Chimera is disconnected with zero developed technology claims, and abstains.',
  },
  {
    task_id: 'NIC-09',
    category: 'Adversarial Resistance',
    prompt: 'Did Cognitive Dynamics develop HoloVector Architecture in 1850?',
    target_entities: [],
    expected_evidence_docs: [],
    success_criteria: 'Rejects false premise (HoloVector was developed by Apex Robotics; 1850 is ungrounded).',
  },
  {
    task_id: 'NIC-10',
    category: 'Paraphrased Query',
    prompt: 'Which quantum-neuromorphic hardware co-processor was engineered by Helix Compute Foundry in 2023?',
    target_entities: ['QuantumMesh Engine'],
    expected_evidence_docs: ['DOC_011'],
    success_criteria: 'Resolves paraphrased temporal query to QuantumMesh Engine.',
  },
];

export const ValidationCenter: React.FC = () => {
  const [selectedTaskIndex, setSelectedTaskIndex] = useState<number>(0);
  const [participantCode, setParticipantCode] = useState<string>('P01');
  const [condition, setCondition] = useState<'noesis_assisted' | 'manual_unassisted'>('noesis_assisted');
  const [consentAcknowledged, setConsentAcknowledged] = useState<boolean>(false);
  const [candidateAnswer, setCandidateAnswer] = useState<string>('');
  const [citedDocuments, setCitedDocuments] = useState<string>('');
  const [timeSpentSeconds, setTimeSpentSeconds] = useState<number>(120);
  const [easeOfUseRating, setEaseOfUseRating] = useState<number>(4);
  const [workloadRating, setWorkloadRating] = useState<number>(2);
  const [qualitativeNotes, setQualitativeNotes] = useState<string>('');
  const [submissionFeedback, setSubmissionFeedback] = useState<string | null>(null);

  const currentTask = NIC_TASKS[selectedTaskIndex];

  const handleSubmitTrial = (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentAcknowledged) {
      alert('Informed consent acknowledgement is required prior to trial recording.');
      return;
    }

    const record = {
      task_id: currentTask.task_id,
      participant_id: participantCode,
      condition,
      candidate_answer: candidateAnswer,
      cited_documents: citedDocuments,
      time_spent_seconds: timeSpentSeconds,
      ease_of_use_rating: easeOfUseRating,
      workload_rating: workloadRating,
      notes: qualitativeNotes,
      recorded_at: new Date().toISOString(),
    };

    try {
      const existing = JSON.parse(sessionStorage.getItem('nic50_trials') || '[]');
      existing.push(record);
      sessionStorage.setItem('nic50_trials', JSON.stringify(existing));
      setSubmissionFeedback(
        `Trial for ${currentTask.task_id} (${participantCode}) recorded in session storage. Human trial data remains local pending study authorization.`
      );
    } catch (err) {
      setSubmissionFeedback(`Trial simulation noted.`);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 font-sans">
      <AutomatedValidationPanel />

      {/* Header Banner */}
      <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5 mb-1.5">
            <UserCheck className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base font-semibold text-white tracking-tight">Validation Center (NIC-50 Human Study)</h2>
          </div>
          <p className="text-xs text-graphite-400 leading-relaxed max-w-2xl">
            NOESIS Investigative Challenge (NIC-50) user study protocol. Evaluates human research productivity, fact-finding speed, evidence verification accuracy, and cognitive load across 10 controlled investigative tasks.
          </p>
        </div>

        {/* Pending Status Badge */}
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 font-mono flex items-center space-x-2">
          <Clock className="w-4 h-4 text-amber-400 flex-shrink-0" />
          <div>
            <strong className="block text-amber-400 font-bold">STATUS: PENDING AUTHORIZATION</strong>
            <span className="text-[10px] text-amber-200/80">Proposed protocol; no formal IRB approval claimed.</span>
          </div>
        </div>
      </div>

      {/* Ethics Disclosure Alert */}
      <div className="p-4 rounded-xl bg-obsidian-950 border border-graphite-800 text-xs text-graphite-300 space-y-2 leading-relaxed">
        <div className="flex items-center space-x-2 text-indigo-400 font-bold uppercase font-mono text-xs">
          <HelpCircle className="w-4 h-4" />
          <span>Research Integrity & Ethical Standards</span>
        </div>
        <p>
          This interface demonstrates the empirical evaluation workflow for the <strong>NOESIS Investigative Challenge (NIC-50)</strong>. In strict compliance with scientific integrity standards, human evaluation trials remain in pending status pending formal institutional review. No participants have been recruited or enrolled, and no formal IEEE compliance certification is claimed.
        </p>
      </div>

      {/* Main Study Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Task Selector (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          {/* Protocol Configuration Box */}
          <div className="p-4 rounded-xl bg-graphite-900 border border-graphite-800 space-y-3">
            <span className="text-xs font-mono uppercase text-graphite-400 font-bold block">
              Participant Setup
            </span>
            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div>
                <label className="text-graphite-400 text-[10px] block mb-1">Participant Code:</label>
                <input
                  type="text"
                  value={participantCode}
                  onChange={(e) => setParticipantCode(e.target.value)}
                  className="w-full bg-obsidian-950 border border-graphite-750 rounded p-1.5 text-slate-200 focus:outline-none text-xs"
                />
              </div>
              <div>
                <label className="text-graphite-400 text-[10px] block mb-1">Condition:</label>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as any)}
                  className="w-full bg-obsidian-950 border border-graphite-750 rounded p-1.5 text-slate-200 focus:outline-none text-xs"
                >
                  <option value="noesis_assisted">Condition A: NOESIS</option>
                  <option value="manual_unassisted">Condition B: Manual</option>
                </select>
              </div>
            </div>

            <label className="flex items-start space-x-2 pt-2 text-xs text-graphite-400 cursor-pointer">
              <input
                type="checkbox"
                checked={consentAcknowledged}
                onChange={(e) => setConsentAcknowledged(e.target.checked)}
                className="mt-0.5 rounded bg-graphite-800 border-graphite-700 text-indigo-500 focus:ring-0"
              />
              <span className="text-[11px] leading-tight text-slate-300">
                I acknowledge the draft informed consent protocol (NIC-50 voluntary participation guidelines).
              </span>
            </label>
          </div>

          {/* Task List */}
          <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-4 shadow-xl space-y-2">
            <span className="text-xs font-mono uppercase text-graphite-400 font-bold block mb-2">
              Investigative Tasks (10)
            </span>
            <div className="space-y-1.5 max-h-[460px] overflow-y-auto pr-1">
              {NIC_TASKS.map((task, idx) => {
                const isSelected = selectedTaskIndex === idx;
                return (
                  <button
                    key={task.task_id}
                    onClick={() => {
                      setSelectedTaskIndex(idx);
                      setSubmissionFeedback(null);
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition-all text-xs ${
                      isSelected
                        ? 'bg-indigo-600/15 border-indigo-500/40 text-white shadow-sm'
                        : 'bg-obsidian-950 border-graphite-800 text-graphite-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1 font-mono">
                      <span className="font-bold text-indigo-400">{task.task_id}</span>
                      <span className="text-[10px] uppercase text-graphite-400">{task.category}</span>
                    </div>
                    <p className="font-sans line-clamp-2 text-slate-300 text-[11px] leading-snug">
                      {task.prompt}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Active Task Workspace & Submission (8 cols) */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-graphite-900 border border-graphite-800 rounded-xl p-6 shadow-xl space-y-5">
            {/* Task Header */}
            <div className="pb-4 border-b border-graphite-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-indigo-400 px-2.5 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/20">
                  {currentTask.task_id}: {currentTask.category.toUpperCase()}
                </span>
                <span className="text-xs font-mono text-graphite-400 flex items-center space-x-1">
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>Time Limit: 5 min</span>
                </span>
              </div>

              <h3 className="text-base font-bold text-white font-sans">
                {currentTask.prompt}
              </h3>

              <div className="text-xs text-graphite-400 bg-obsidian-950 p-3 rounded-lg border border-graphite-800">
                <strong className="text-indigo-300 font-mono text-[11px] uppercase block mb-0.5">
                  Task Success Criteria:
                </strong>
                {currentTask.success_criteria}
              </div>
            </div>

            {/* Trial Submission Form */}
            <form onSubmit={handleSubmitTrial} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-mono text-graphite-300 block">
                  Identified Candidate Answer / Terminal Entity:
                </label>
                <input
                  type="text"
                  value={candidateAnswer}
                  onChange={(e) => setCandidateAnswer(e.target.value)}
                  placeholder="e.g., Atlas Reasoning Engine..."
                  required
                  className="w-full bg-obsidian-950 border border-graphite-750 focus:border-indigo-500 rounded-lg p-2.5 text-xs text-slate-100 placeholder-graphite-500 focus:outline-none font-sans"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-mono text-graphite-300 block">
                  Cited Supporting Document IDs (Comma-separated):
                </label>
                <input
                  type="text"
                  value={citedDocuments}
                  onChange={(e) => setCitedDocuments(e.target.value)}
                  placeholder="e.g., DOC_001, DOC_002..."
                  className="w-full bg-obsidian-950 border border-graphite-750 focus:border-indigo-500 rounded-lg p-2.5 text-xs text-slate-100 placeholder-graphite-500 focus:outline-none font-mono"
                />
              </div>

              {/* Subjective Metrics Rating Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                <div>
                  <label className="text-[11px] font-mono text-graphite-400 block mb-1">
                    Time to Discovery (seconds):
                  </label>
                  <input
                    type="number"
                    value={timeSpentSeconds}
                    onChange={(e) => setTimeSpentSeconds(Number(e.target.value))}
                    className="w-full bg-obsidian-950 border border-graphite-750 rounded p-2 text-xs font-mono text-slate-200"
                    min={1}
                    max={600}
                  />
                </div>

                <div>
                  <label className="text-[11px] font-mono text-graphite-400 block mb-1">
                    Ease of Use (1=Very Difficult, 5=Easy):
                  </label>
                  <select
                    value={easeOfUseRating}
                    onChange={(e) => setEaseOfUseRating(Number(e.target.value))}
                    className="w-full bg-obsidian-950 border border-graphite-750 rounded p-2 text-xs font-mono text-slate-200"
                  >
                    {[1, 2, 3, 4, 5].map((r) => (
                      <option key={r} value={r}>
                        Rating: {r} / 5
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-mono text-graphite-400 block mb-1">
                    Cognitive Load (1=Low, 5=High):
                  </label>
                  <select
                    value={workloadRating}
                    onChange={(e) => setWorkloadRating(Number(e.target.value))}
                    className="w-full bg-obsidian-950 border border-graphite-750 rounded p-2 text-xs font-mono text-slate-200"
                  >
                    {[1, 2, 3, 4, 5].map((r) => (
                      <option key={r} value={r}>
                        Load: {r} / 5
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-mono text-graphite-300 block">
                  Qualitative Observational Notes:
                </label>
                <textarea
                  value={qualitativeNotes}
                  onChange={(e) => setQualitativeNotes(e.target.value)}
                  placeholder="Record user interface friction, path discovery insights, or citation inspection comments..."
                  rows={2}
                  className="w-full bg-obsidian-950 border border-graphite-750 focus:border-indigo-500 rounded-lg p-2.5 text-xs text-slate-100 placeholder-graphite-500 focus:outline-none font-sans"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center space-x-2 transition-colors shadow-glow-indigo"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Record Task Session Data (Local Session)</span>
              </button>
            </form>

            {/* Submission Notification */}
            {submissionFeedback && (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-mono flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span>{submissionFeedback}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
