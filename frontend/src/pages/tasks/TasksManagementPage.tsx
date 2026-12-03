import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Plus, Sparkles, UserCheck, XCircle } from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import type { UserSummary } from '@/types/auth';
import type { SurveySummary } from '@/types/survey';
import type { TaskPriority, TaskSummary, WorkerRecommendation } from '@/types/task';

interface TeamOption {
  id: string;
  name: string;
}

interface WorkerOption {
  id: string;
  full_name: string;
  email: string;
}

interface TaskPermissions {
  can_assign_tasks: boolean;
}

export default function TasksManagementPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const [surveyId, setSurveyId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [assignedToId, setAssignedToId] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [deadline, setDeadline] = useState('');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data: permissions } = useQuery({
    queryKey: ['task-permissions', user?.role],
    enabled: Boolean(user),
    queryFn: () => apiFetch<TaskPermissions>('/tasks/permissions'),
  });

  const canAssignTasks = isAdmin || Boolean(permissions?.can_assign_tasks);

  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ['tasks', statusFilter],
    queryFn: () => {
      const q = statusFilter ? `?status=${statusFilter}` : '';
      return apiFetch<TaskSummary[]>(`/tasks${q}`);
    },
  });

  const { data: surveys = [] } = useQuery({
    queryKey: ['surveys-published'],
    queryFn: () => apiFetch<SurveySummary[]>('/surveys?status=published'),
  });

  const { data: teams = [] } = useQuery({
    queryKey: ['teams-options'],
    queryFn: () => apiFetch<TeamOption[]>('/teams'),
  });

  const { data: assignableWorkers = [] } = useQuery<WorkerOption[]>({
    queryKey: ['assignable-field-workers', user?.role, canAssignTasks],
    enabled: canAssignTasks,
    queryFn: async () => {
      if (isAdmin) {
        const res = await apiFetch<{ items: UserSummary[] }>(
          '/users?role=field_worker&is_active=true&limit=200',
        );
        return res.items.map((w) => ({
          id: w.id,
          full_name: w.full_name,
          email: w.email,
        }));
      }
      const recs = await apiFetch<WorkerRecommendation[]>('/tasks/recommendations');
      return recs.map((r) => ({
        id: r.worker_id,
        full_name: r.full_name,
        email: r.email,
      }));
    },
  });

  const { data: recommendations = [] } = useQuery({
    queryKey: ['task-recommendations', teamId, priority],
    enabled: showCreate && canAssignTasks,
    queryFn: () => {
      const params = new URLSearchParams({ priority });
      if (teamId) params.set('team_id', teamId);
      return apiFetch<WorkerRecommendation[]>(`/tasks/recommendations?${params.toString()}`);
    },
  });

  const createTask = useMutation({
    mutationFn: () =>
      apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          survey_id: surveyId,
          team_id: teamId || null,
          assigned_to_id: canAssignTasks && assignedToId ? assignedToId : null,
          title,
          instructions: instructions || null,
          priority,
          deadline: deadline ? new Date(deadline).toISOString() : null,
        }),
      }),
    onSuccess: () => {
      setShowCreate(false);
      setTitle('');
      setInstructions('');
      setAssignedToId('');
      setMsg(canAssignTasks && assignedToId ? 'Task created and assigned.' : 'Task created.');
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['worker-tasks'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Unable to create task'),
  });

  const assignTask = useMutation({
    mutationFn: ({ taskId, workerId }: { taskId: string; workerId: string }) =>
      apiFetch(`/tasks/${taskId}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          assigned_to_id: workerId,
          note: 'Worker assigned from Task Management',
        }),
      }),
    onSuccess: () => {
      setEditingTaskId(null);
      setSelectedWorkerId('');
      setMsg('Task assigned to field worker successfully.');
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['worker-tasks'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      queryClient.invalidateQueries({ queryKey: ['supervisor-overview'] });
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Unable to assign worker'),
  });

  const cancelTask = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/tasks/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: 'cancelled', note: 'Cancelled by manager' }),
      }),
    onSuccess: () => {
      setMsg('Task cancelled.');
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Unable to cancel task'),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Task Management</h1>
          <p className="text-sm opacity-75">
            Create survey tasks, review smart worker recommendations, and monitor deadlines.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((p) => !p)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2.5 text-sm font-bold"
        >
          <Plus className="h-4 w-4" />
          New Task
        </button>
      </div>

      {msg && (
        <div className="rounded-xl bg-[#B9F12F] text-[#0B3048] px-4 py-3 text-sm font-semibold">
          {msg}
        </div>
      )}
      {errMsg && (
        <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-3 text-sm">{errMsg}</div>
      )}

      {showCreate && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTask.mutate();
          }}
          className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-6 space-y-4"
        >
          <div className="grid sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block text-xs font-semibold uppercase mb-1">Published Survey</label>
              <select
                required
                value={surveyId}
                onChange={(e) => setSurveyId(e.target.value)}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
              >
                <option value="">Select published survey...</option>
                {surveys.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase mb-1">Task Title</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Ward 14 Household Interviews"
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase mb-1">Team</label>
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
              >
                <option value="">All Scoped Teams</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">Deadline</label>
                <input
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-2 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Smart Worker Recommendations */}
          {canAssignTasks && (
            <div className="rounded-xl bg-[#F2F0E9]/10 p-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">
                  Assign Active Field Worker (Optional)
                </label>
                <select
                  value={assignedToId}
                  onChange={(e) => setAssignedToId(e.target.value)}
                  className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
                >
                  <option value="">Leave Unassigned (Pending)</option>
                  {assignableWorkers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.full_name} ({w.email})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 text-xs font-bold text-[#B9F12F]">
                <Sparkles className="h-4 w-4" />
                Smart Worker Recommendations (Select to Approve)
              </div>
              {recommendations.length === 0 ? (
                <p className="text-xs opacity-75">No active field workers found in scope.</p>
              ) : (
                <div className="grid sm:grid-cols-2 gap-2">
                  {recommendations.map((rec) => (
                    <button
                      key={rec.worker_id}
                      type="button"
                      onClick={() => setAssignedToId(rec.worker_id)}
                      className={`text-left rounded-lg p-3 text-xs border transition-colors ${
                        assignedToId === rec.worker_id
                          ? 'bg-[#B9F12F] text-[#0B3048] border-[#B9F12F]'
                          : 'border-[#F2F0E9]/20 hover:border-[#B9F12F]'
                      }`}
                    >
                      <div className="font-bold flex justify-between">
                        <span>{rec.full_name}</span>
                        <span>Score: {rec.score}</span>
                      </div>
                      <div className="opacity-80 mt-0.5">{rec.reasons.join(' · ')}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <textarea
            rows={2}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Instructions for field worker..."
            className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
          />

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-[#F2F0E9]/30 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-5 py-2 text-sm font-bold"
            >
              Confirm & Create Task
            </button>
          </div>
        </form>
      )}

      {/* Status Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          '',
          'pending',
          'assigned',
          'accepted',
          'in_progress',
          'submitted',
          'completed',
          'rejected',
        ].map((st) => (
          <button
            key={st || 'all'}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize border ${
              statusFilter === st
                ? 'bg-[#0B3048] text-[#B9F12F] border-[#0B3048]'
                : 'border-[#0B3048]/20'
            }`}
          >
            {st ? st.replace('_', ' ') : 'All'}
          </button>
        ))}
      </div>

      {/* Task List */}
      <div className="space-y-3">
        {isLoading ? (
          <p className="text-sm opacity-70">Loading tasks...</p>
        ) : tasks.length === 0 ? (
          <div className="rounded-2xl border border-[#0B3048]/15 p-8 text-center text-sm opacity-75">
            No tasks found.
          </div>
        ) : (
          tasks.map((t) => (
            <div
              key={t.id}
              className="rounded-xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-4 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">{t.title}</span>
                    <span className="rounded-full bg-[#B9F12F] text-[#0B3048] px-2.5 py-0.5 text-xs font-bold capitalize">
                      {t.status.replace('_', ' ')}
                    </span>
                    <span className="rounded-full border border-[#0B3048]/20 dark:border-[#F2F0E9]/25 px-2 py-0.5 text-xs capitalize">
                      {t.priority}
                    </span>
                    {t.is_overdue && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#0B3048] text-[#B9F12F] px-2.5 py-0.5 text-xs font-bold">
                        <AlertTriangle className="h-3 w-3" />
                        Overdue
                      </span>
                    )}
                  </div>
                  <p className="text-xs opacity-75 mt-1">
                    Survey: {t.survey_title} · Assignee: {t.assigned_to_name || 'Unassigned'}
                    {t.deadline ? ` · Due: ${new Date(t.deadline).toLocaleString()}` : ''}
                  </p>
                </div>

                {!['completed', 'cancelled'].includes(t.status) && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canAssignTasks && (
                      <button
                        type="button"
                        onClick={() => {
                          if (editingTaskId === t.id) {
                            setEditingTaskId(null);
                            setSelectedWorkerId('');
                          } else {
                            setEditingTaskId(t.id);
                            setSelectedWorkerId(t.assigned_to_id ?? '');
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-1.5 text-xs font-bold hover:opacity-90"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        {t.assigned_to_id ? 'Edit Worker' : 'Assign Worker'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => cancelTask.mutate(t.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#0B3048]/25 dark:border-[#F2F0E9]/25 px-3 py-1.5 text-xs font-semibold hover:bg-[#0B3048] hover:text-[#F2F0E9]"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {canAssignTasks && editingTaskId === t.id && (
                <div className="rounded-lg bg-[#0B3048]/5 dark:bg-[#F2F0E9]/10 p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                  <select
                    aria-label="Select Field Worker"
                    value={selectedWorkerId}
                    onChange={(e) => setSelectedWorkerId(e.target.value)}
                    className="flex-1 min-w-0 rounded-lg border border-[#0B3048]/25 bg-white dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-1.5 text-xs font-medium"
                  >
                    <option value="">Select active field worker...</option>
                    {assignableWorkers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.full_name} ({w.email})
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!selectedWorkerId || assignTask.isPending}
                      onClick={() =>
                        assignTask.mutate({ taskId: t.id, workerId: selectedWorkerId })
                      }
                      className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                    >
                      {assignTask.isPending ? 'Saving...' : 'Save Assignment'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTaskId(null);
                        setSelectedWorkerId('');
                      }}
                      className="rounded-lg border border-[#0B3048]/25 dark:border-[#F2F0E9]/25 px-3 py-1.5 text-xs font-semibold"
                    >
                      Close
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
