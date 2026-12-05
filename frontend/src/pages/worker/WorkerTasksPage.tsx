import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HelpCircle, MapPin, Pause, Play, RotateCcw } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { AssignedAreaMap } from '@/components/AssignedAreaMap';
import { WorkerTrackingBanner } from '@/components/WorkerTrackingBanner';
import type { TaskSummary } from '@/types/task';

export default function WorkerTasksPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [helpTaskId, setHelpTaskId] = useState<string | null>(null);
  const [helpText, setHelpText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const {
    data: tasks = [],
    isLoading,
    isError: isTasksError,
    error: tasksError,
    refetch: refetchTasks,
  } = useQuery({
    queryKey: ['worker-tasks'],
    queryFn: () => apiFetch<TaskSummary[]>('/tasks'),
  });

  const transition = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/tasks/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['worker-tasks'] }),
    onError: (err) => setMsg(err instanceof ApiError ? err.message : 'Status update failed'),
  });

  const sendHelp = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>(`/tasks/${helpTaskId}/request-assistance`, {
        method: 'POST',
        body: JSON.stringify({ message: helpText }),
      }),
    onSuccess: (res) => {
      setMsg(res.message);
      setHelpTaskId(null);
      setHelpText('');
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">My Field Tasks</h1>
        <p className="text-sm opacity-75">Accept tasks, review survey zones, and start collection.</p>
      </div>

      <WorkerTrackingBanner />

      {msg && (
        <div className="rounded-xl bg-[#B9F12F] text-[#0B3048] px-4 py-3 text-sm font-semibold">
          {msg}
        </div>
      )}

      {isLoading ? (
        <p className="text-sm opacity-70">Loading your tasks...</p>
      ) : isTasksError ? (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 flex items-center justify-between gap-3 text-sm">
          <span>
            {tasksError instanceof ApiError ? tasksError.message : 'Unable to load your tasks.'}
          </span>
          <button
            type="button"
            onClick={() => void refetchTasks()}
            className="rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-1.5 text-xs font-bold"
          >
            Retry
          </button>
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-2xl border border-[#0B3048]/15 p-8 text-center text-sm opacity-75">
          No tasks assigned to you yet.
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((t) => (
            <div
              key={t.id}
              className="rounded-2xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold">{t.title}</h2>
                  <p className="text-xs opacity-75">
                    {t.parent_campaign_title ? `Campaign: ${t.parent_campaign_title} · ` : ''}
                    {t.survey_title}
                  </p>
                </div>
                <span className="rounded-full bg-[#B9F12F] text-[#0B3048] px-2.5 py-0.5 text-xs font-bold capitalize">
                  {t.status.replace('_', ' ')}
                </span>
              </div>

              {t.instructions && <p className="text-xs opacity-80">{t.instructions}</p>}

              {(t.location_name || t.location_district || t.location_constituency || t.deadline || t.start_at) && (
                <div className="text-xs flex flex-wrap items-center gap-x-3 gap-y-1 opacity-75">
                  {(t.location_name || t.location_district || t.location_constituency) && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" />
                      {[t.location_name, t.location_constituency, t.location_district, t.location_state]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                  <span className="capitalize">Priority: {t.priority}</span>
                  {t.assigned_at && <span>Assigned: {new Date(t.assigned_at).toLocaleString()}</span>}
                  {t.start_at && <span>Starts: {new Date(t.start_at).toLocaleString()}</span>}
                  {t.deadline && <span>Due: {new Date(t.deadline).toLocaleString()}</span>}
                </div>
              )}
              {t.location_latitude != null &&
                t.location_longitude != null &&
                t.location_id && (
                  <AssignedAreaMap
                    latitude={t.location_latitude}
                    longitude={t.location_longitude}
                    radiusMeters={t.location_radius_meters}
                    boundary={t.location_boundary_geojson ?? null}
                    label={t.location_name || t.title}
                  />
                )}

              <div className="flex flex-wrap gap-2 pt-1">
                {t.status === 'assigned' && (
                  <button
                    type="button"
                    onClick={() => transition.mutate({ id: t.id, status: 'accepted' })}
                    className="rounded-lg bg-[#0B3048] text-[#F2F0E9] px-3.5 py-2 text-xs font-bold"
                  >
                    Accept Task
                  </button>
                )}
                {['assigned', 'accepted', 'in_progress', 'rejected'].includes(t.status) && (
                  <button
                    type="button"
                    disabled={Boolean(t.start_at && Date.parse(t.start_at) > Date.now())}
                    onClick={async () => {
                      if (t.status === 'assigned') {
                        await transition.mutateAsync({ id: t.id, status: 'accepted' });
                      }
                      if (t.status !== 'in_progress') {
                        await transition.mutateAsync({ id: t.id, status: 'in_progress' });
                      }
                      navigate(`/worker/tasks/${t.id}/conduct`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {t.start_at && Date.parse(t.start_at) > Date.now() ? 'Not Started Yet' : 'Conduct Survey'}
                  </button>
                )}
                {t.status === 'in_progress' && (
                  <button
                    type="button"
                    onClick={() => transition.mutate({ id: t.id, status: 'paused' })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3048]/25 px-3.5 py-2 text-xs font-semibold"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    Pause Work
                  </button>
                )}
                {t.status === 'paused' && (
                  <button
                    type="button"
                    onClick={() => transition.mutate({ id: t.id, status: 'in_progress' })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3048]/25 px-3.5 py-2 text-xs font-semibold"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Resume Work
                  </button>
                )}
                {['submitted', 'under_review', 'completed', 'rejected'].includes(t.status) && (
                  <Link
                    to="/worker/submissions"
                    className="rounded-lg border border-[#0B3048]/25 px-3.5 py-2 text-xs font-semibold"
                  >
                    View Submission History
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setHelpTaskId(t.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#0B3048]/25 px-3 py-2 text-xs font-semibold"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  Need Help
                </button>
              </div>

              {helpTaskId === t.id && (
                <div className="pt-2 flex gap-2">
                  <input
                    value={helpText}
                    onChange={(e) => setHelpText(e.target.value)}
                    placeholder="Describe the issue for your supervisor..."
                    className="flex-1 rounded-lg border border-[#0B3048]/20 bg-white px-3 py-1.5 text-xs text-[#0B3048]"
                  />
                  <button
                    type="button"
                    disabled={!helpText.trim()}
                    onClick={() => sendHelp.mutate()}
                    className="rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-1.5 text-xs font-bold"
                  >
                    Send
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
