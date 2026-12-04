export type FriendlyStatusKey =
  | 'supported'
  | 'conflicting'
  | 'insufficient'
  | 'ambiguous'
  | 'unsupported'
  | 'processing'
  | 'unavailable';

export interface StatusDisplayInfo {
  key: FriendlyStatusKey;
  label: string;
  machineCode: string;
  summary: string;
  toneClass: string;
  dotClass: string;
}

/**
 * Translates machine-readable NOESIS statuses and error codes into clear,
 * epistemic-honest interface labels without claiming absolute factual truth.
 */
export function getFriendlyStatus(opts: {
  status?: string | null;
  statusCode?: string | null;
  hasContradictions?: boolean;
  isProcessing?: boolean;
  serviceUnavailable?: boolean;
}): StatusDisplayInfo {
  const { status, statusCode, hasContradictions, isProcessing, serviceUnavailable } = opts;

  if (serviceUnavailable) {
    return {
      key: 'unavailable',
      label: 'Service unavailable',
      machineCode: statusCode || 'SERVICE_UNAVAILABLE',
      summary: 'Required service is offline. Deterministic graph tools remain usable when the backend is reachable.',
      toneClass: 'bg-[#D96B57]/12 text-[#E58A78] border-[#D96B57]/30',
      dotClass: 'bg-[#D96B57]',
    };
  }

  if (isProcessing) {
    return {
      key: 'processing',
      label: 'Processing',
      machineCode: statusCode || 'PROCESSING',
      summary: 'Constructing query plan and traversing verified knowledge graph paths.',
      toneClass: 'bg-[#D97757]/12 text-[#E08A6C] border-[#D97757]/30',
      dotClass: 'bg-[#D97757]',
    };
  }

  const codeUpper = (statusCode || '').toUpperCase();
  const statusLower = (status || '').toLowerCase();

  if (codeUpper.includes('AMBIGUOUS')) {
    return {
      key: 'ambiguous',
      label: 'Ambiguous question',
      machineCode: statusCode || 'AMBIGUOUS_ENTITY',
      summary: 'Multiple matching entities or interpretations were found. Please clarify the target entity.',
      toneClass: 'bg-[#D99B43]/12 text-[#E3B065] border-[#D99B43]/30',
      dotClass: 'bg-[#D99B43]',
    };
  }

  if (codeUpper.includes('UNSUPPORTED')) {
    return {
      key: 'unsupported',
      label: 'Unsupported operation',
      machineCode: statusCode || 'UNSUPPORTED_CONSTRAINT',
      summary: 'The question relies on a temporal constraint or relationship not represented in the current schema.',
      toneClass: 'bg-[#8C8B82]/15 text-[#C7C5BD] border-[#8C8B82]/35',
      dotClass: 'bg-[#8C8B82]',
    };
  }

  if (statusLower === 'contradiction_detected' || hasContradictions) {
    return {
      key: 'conflicting',
      label: 'Conflicting evidence detected',
      machineCode: status || 'contradiction_detected',
      summary: 'Relevant sources contain opposing assertions along this reasoning path. Inspect both sides carefully.',
      toneClass: 'bg-[#D96B57]/12 text-[#E58A78] border-[#D96B57]/30',
      dotClass: 'bg-[#D96B57]',
    };
  }

  if (statusLower === 'success') {
    return {
      key: 'supported',
      label: 'Supported by available evidence',
      machineCode: status || 'success',
      summary: 'Verified reasoning paths and exact source quotations support this conclusion in the current corpus.',
      toneClass: 'bg-[#5E9E7C]/12 text-[#7BC29A] border-[#5E9E7C]/30',
      dotClass: 'bg-[#5E9E7C]',
    };
  }

  return {
    key: 'insufficient',
    label: 'Insufficient evidence',
    machineCode: status || statusCode || 'insufficient_evidence',
    summary: 'No complete path grounded in available sources supports an affirmative answer.',
    toneClass: 'bg-[#D99B43]/12 text-[#E3B065] border-[#D99B43]/30',
    dotClass: 'bg-[#D99B43]',
  };
}
