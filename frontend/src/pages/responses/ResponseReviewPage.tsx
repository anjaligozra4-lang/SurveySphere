import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, RotateCcw, ShieldCheck, XCircle } from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';

interface QualityFlag {
  id: string;
  rule_code: string;
  detector_type: string;
  severity: string;
  score_impact: number;
  explanation: string;
}

interface ReviewItem {
  id: string;
  reviewer_name: string | null;
  decision: string;
  reason: string;
  correction_notes: string | null;
  created_at: string;
}

interface ResponseFull {
  id: string;
  task_title: string | null;
  worker_name: string | null;
  status: string;
  submitted_at: string | null;
  duration_seconds: number | null;
  gps_latitude: number | null;
  gps_longitude: number | null;
  gps_accuracy_meters: number | null;
  location_verification_status: string | null;
  location_verification_details: Record<string, unknown> | null;
  is_offline_sync: boolean;
  quality_score: number | null;
  risk_level: string | null;
  answers: Array<{
    id: string;
    question_id: string;
    answer_text: string | null;
    answer_numeric: number | null;
    answer_json: unknown;
  }>;
  quality_flags: QualityFlag[];
  reviews: ReviewItem[];
}

export default function ResponseReviewPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [selected, setSelected] = useState<ResponseFull | null>(null);
  const [reason, setReason] = useState('');
  const [correctionNotes, setCorrectionNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const {
    data: responses = [],
    isLoading,
    isError: isResponsesError,
    error: responsesError,
    refetch: refetchResponses,
  } = useQuery({
    queryKey: ['responses-review', statusFilter],
    queryFn: () => {
      const q = statusFilter ? `?status=${statusFilter}` : '';
      return apiFetch<ResponseFull[]>(`/responses${q}`);
    },
  });

  const filtered = responses.filter((r) => {
    if (r.status === 'draft' && !statusFilter) return false;
    if (riskFilter && r.risk_level !== riskFilter) return false;
    return true;
  });

  const reviewMutation = useMutation({
    mutationFn: (decision: 'approved' | 'rejected' | 'correction_requested') =>
      apiFetch<ResponseFull>(`/responses/${selected?.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason: reason.trim() || `Marked as ${decision}`,
          correction_notes: correctionNotes.trim() || null,
        }),
      }),
    onSuccess: (updated) => {
      setSelected(updated);
      setReason('');
      setCorrectionNotes('');
      setFeedback(`Response updated to '${updated.status}'.`);
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ['responses-review'] });
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Review failed'),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Response Verification & Quality Review</h1>
          <p className="text-sm opacity-75">
            Inspect explainable quality scores, review flagged entries, and approve or request
            corrections.
          </p>
        </div>
        <div className="flex gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-xs text-[#0B3048]"
          >
            <option value="">Submitted & Reviewed</option>
            <option value="submitted">Submitted</option>
            <option value="approved">Approved</option>
            <option value="correction_requested">Correction Requested</option>
            <option value="rejected">Rejected</option>
          </select>
          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-xs text-[#0B3048]"
          >
            <option value="">All Risk Levels</option>
            <option value="high">High Risk</option>
            <option value="medium">Medium Risk</option>
            <option value="low">Low Risk</option>
          </select>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl bg-[#B9F12F] text-[#0B3048] px-4 py-3 text-sm font-semibold">
          {feedback}
        </div>
      )}
      {errMsg && (
        <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-3 text-sm">{errMsg}</div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-3">
          {isLoading ? (
            <p className="text-sm opacity-70">Loading responses...</p>
          ) : isResponsesError ? (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 text-sm space-y-2"
            >
              <p>
                {responsesError instanceof ApiError
                  ? responsesError.message
                  : 'Unable to load responses from the server.'}
              </p>
              <button
                type="button"
                onClick={() => void refetchResponses()}
                className="rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-1.5 text-xs font-bold"
              >
                Retry
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-[#0B3048]/15 p-6 text-sm opacity-75">
              No responses match the selected filters.
            </div>
          ) : (
            filtered.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelected(r)}
                className={`w-full text-left rounded-xl p-4 border transition-colors ${
                  selected?.id === r.id
                    ? 'bg-[#0B3048] text-[#F2F0E9] border-[#0B3048]'
                    : 'border-[#0B3048]/15 hover:border-[#B9F12F]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm">{r.task_title || 'Response'}</span>
                  <span className="rounded-full bg-[#B9F12F] text-[#0B3048] px-2.5 py-0.5 text-[11px] font-bold">
                    Score: {r.quality_score ?? '--'}
                  </span>
                </div>
                <p className="text-xs opacity-75 mt-1">
                  Worker: {r.worker_name || 'Field Worker'} · Status: {r.status} · Risk:{' '}
                  <strong className="uppercase">{r.risk_level ?? 'n/a'}</strong>
                </p>
                {r.location_verification_status &&
                  !['inside_area', 'not_configured'].includes(r.location_verification_status) && (
                    <p className="mt-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      Location review: {r.location_verification_status.replace('_', ' ')}
                    </p>
                  )}
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-7">
          {selected ? (
            <div className="rounded-2xl border border-[#0B3048]/15 p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5" />
                    {selected.task_title || 'Submission Details'}
                  </h2>
                  <p className="text-xs opacity-75">
                    By {selected.worker_name} · Duration: {selected.duration_seconds ?? '-'}s ·{' '}
                    {selected.is_offline_sync ? 'Offline Sync' : 'Online'}
                  </p>
                </div>
                <span className="rounded-full bg-[#0B3048] text-[#B9F12F] px-3 py-1 text-xs font-bold uppercase">
                  {selected.risk_level ?? 'unscored'} risk ({selected.quality_score ?? '--'}/100)
                </span>
              </div>

              <div className="rounded-xl border border-[#0B3048]/15 p-3 space-y-1 text-xs">
                <h3 className="font-bold uppercase opacity-70">Area Verification</h3>
                <p>
                  Status:{' '}
                  <strong className="capitalize">
                    {(selected.location_verification_status ?? 'not verified').replace('_', ' ')}
                  </strong>
                </p>
                <p>
                  GPS:{' '}
                  {selected.gps_latitude != null && selected.gps_longitude != null
                    ? `${selected.gps_latitude.toFixed(5)}, ${selected.gps_longitude.toFixed(5)}`
                    : 'Unavailable'}
                  {selected.gps_accuracy_meters != null
                    ? ` · Accuracy ±${Math.round(selected.gps_accuracy_meters)} m`
                    : ''}
                </p>
                {selected.location_verification_details?.reason != null && (
                  <p className="opacity-75">
                    {String(selected.location_verification_details.reason)}
                  </p>
                )}
                {['outside_area', 'inaccurate', 'uncertain', 'unavailable'].includes(
                  selected.location_verification_status ?? '',
                ) && (
                  <p className="font-semibold text-amber-700 dark:text-amber-300">
                    Flagged for manual review; this status does not automatically reject the response.
                  </p>
                )}
              </div>

              {/* Quality Flags */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase opacity-70">Quality Verification Flags</h3>
                {selected.quality_flags.length === 0 ? (
                  <p className="text-xs rounded-xl bg-[#B9F12F]/30 px-3 py-2 font-medium">
                    No quality anomalies detected.
                  </p>
                ) : (
                  selected.quality_flags.map((f) => (
                    <div
                      key={f.id}
                      className="rounded-xl bg-[#0B3048] text-[#F2F0E9] p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-bold text-[#B9F12F]">
                        <span className="flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {f.rule_code} ({f.detector_type.toUpperCase()})
                        </span>
                        <span>-{f.score_impact} pts</span>
                      </div>
                      <p className="opacity-90">{f.explanation}</p>
                    </div>
                  ))
                )}
              </div>

              {/* Answers */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase opacity-70">Recorded Answers</h3>
                <div className="max-h-52 overflow-y-auto space-y-1.5 text-xs">
                  {selected.answers.map((a, idx) => (
                    <div key={a.id} className="rounded-lg border border-[#0B3048]/10 p-2.5">
                      <span className="font-semibold">Item {idx + 1}: </span>
                      <span>
                        {a.answer_text ??
                          (a.answer_numeric !== null
                            ? String(a.answer_numeric)
                            : JSON.stringify(a.answer_json))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Review Decision */}
              <div className="pt-3 border-t border-[#0B3048]/15 space-y-3">
                <h3 className="text-xs font-bold uppercase opacity-70">Reviewer Decision</h3>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Review reason (required)..."
                  className="w-full rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-sm text-[#0B3048]"
                />
                <textarea
                  rows={2}
                  value={correctionNotes}
                  onChange={(e) => setCorrectionNotes(e.target.value)}
                  placeholder="Optional correction instructions for field worker..."
                  className="w-full rounded-lg border border-[#0B3048]/20 bg-white px-3 py-2 text-sm text-[#0B3048]"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!reason.trim() || reviewMutation.isPending}
                    onClick={() => reviewMutation.mutate('approved')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={!reason.trim() || reviewMutation.isPending}
                    onClick={() => reviewMutation.mutate('correction_requested')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3048] text-[#B9F12F] px-4 py-2 text-xs font-bold disabled:opacity-50"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Request Correction
                  </button>
                  <button
                    type="button"
                    disabled={!reason.trim() || reviewMutation.isPending}
                    onClick={() => reviewMutation.mutate('rejected')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3048]/30 px-4 py-2 text-xs font-bold disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" />
                    Reject
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#0B3048]/15 p-6 text-sm opacity-75">
              Select a submitted response to inspect quality flags and review details.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
