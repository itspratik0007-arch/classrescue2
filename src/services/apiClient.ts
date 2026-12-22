import type {
  AnalyzeDisruptionRequest,
  AnalyzeDisruptionResponse,
  ChangeProposal,
  NoticeTone,
  RejectedOption,
  UnresolvableClass,
} from '../../shared/types.ts';

export async function analyzeDisruptionApi(
  payload: AnalyzeDisruptionRequest & { noticeTone?: NoticeTone }
): Promise<AnalyzeDisruptionResponse> {
  const response = await fetch('/api/disruption/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Server responded with status ${response.status}`);
  }
  return data as AnalyzeDisruptionResponse;
}

export async function draftNoticeApi(payload: {
  message: string;
  tone: NoticeTone;
  changes: ChangeProposal[];
  rejectedOptions: RejectedOption[];
  unresolvableClasses: UnresolvableClass[];
}): Promise<{ studentNotice: string; summary: string }> {
  const response = await fetch('/api/notice/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Server responded with status ${response.status}`);
  }
  return data as { studentNotice: string; summary: string };
}
