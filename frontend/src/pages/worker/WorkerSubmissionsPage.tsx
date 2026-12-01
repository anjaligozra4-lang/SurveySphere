import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiFetch } from '@/api/client';
import type { SurveyResponseItem } from '@/types/task';

export default function WorkerSubmissionsPage() {
  const { data: responses = [], isLoading } = useQuery({
    queryKey: ['worker-submissions'],
    queryFn: () => apiFetch<SurveyResponseItem[]>('/responses'),
  });

  const submitted = responses.filter((r) => r.status !== 'draft');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Submission History</h1>
        <p className="text-sm opacity-75">
          Track submitted responses, approvals, and correction requests.
        </p>
      </div>

      {isLoading ? (
        <p className="text-sm opacity-70">Loading submissions...</p>
      ) : submitted.length === 0 ? (
        <div className="rounded-2xl border border-[#0B3048]/15 p-6 text-sm opacity-75">
          No submissions recorded yet.
        </div>
      ) : (
        <div className="space-y-3">
          {submitted.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-[#0B3048]/15 p-4 flex items-center justify-between gap-3"
            >
              <div>
                <p className="font-bold text-sm">{r.task_title || 'Survey Response'}</p>
                <p className="text-xs opacity-70">
                  {r.submitted_at ? new Date(r.submitted_at).toLocaleString() : ''} ·{' '}
                  {r.is_offline_sync ? 'Offline Sync' : 'Direct'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[#B9F12F] text-[#0B3048] px-2.5 py-0.5 text-xs font-bold capitalize">
                  {r.status.replace('_', ' ')}
                </span>
                {r.status === 'correction_requested' && (
                  <Link
                    to={`/worker/tasks/${r.task_id}/conduct`}
                    className="rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-1.5 text-xs font-bold"
                  >
                    Fix & Resubmit
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
