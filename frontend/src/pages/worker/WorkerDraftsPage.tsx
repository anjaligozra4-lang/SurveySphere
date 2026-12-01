import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiFetch } from '@/api/client';
import type { SurveyResponseItem } from '@/types/task';

export default function WorkerDraftsPage() {
  const { data: drafts = [], isLoading } = useQuery({
    queryKey: ['worker-drafts'],
    queryFn: () => apiFetch<SurveyResponseItem[]>('/responses?status=draft'),
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Draft Responses</h1>
        <p className="text-sm opacity-75">Resume incomplete surveys saved to your account.</p>
      </div>
      {isLoading ? (
        <p className="text-sm opacity-70">Loading drafts...</p>
      ) : drafts.length === 0 ? (
        <div className="rounded-2xl border border-[#0B3048]/15 p-6 text-sm opacity-75">
          No saved drafts yet.
        </div>
      ) : (
        <div className="space-y-3">
          {drafts.map((d) => (
            <div
              key={d.id}
              className="rounded-xl border border-[#0B3048]/15 p-4 flex items-center justify-between"
            >
              <div>
                <p className="font-bold text-sm">{d.task_title || 'Survey Draft'}</p>
                <p className="text-xs opacity-70">
                  Last saved: {new Date(d.updated_at).toLocaleString()}
                </p>
              </div>
              <Link
                to={`/worker/tasks/${d.task_id}/conduct`}
                className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-1.5 text-xs font-bold"
              >
                Resume
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
