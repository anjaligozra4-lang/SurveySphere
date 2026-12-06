import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, MapPin, Plus, RefreshCw, Sparkles, UserCheck, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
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

interface GeographyCatalogState {
  state: string;
  districts: Array<{ name: string; constituencies: string[] }>;
}

interface SurveyAreaOption {
  id: string;
  survey_id: string;
  name: string;
  area_name: string | null;
  state?: string;
  district: string | null;
  constituency: string | null;
  village?: string | null;
  ward?: string | null;
}

export default function TasksManagementPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const [parentCampaignId, setParentCampaignId] = useState('');
  const [surveyId, setSurveyId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [stateName, setStateName] = useState('');
  const [district, setDistrict] = useState('');
  const [constituency, setConstituency] = useState('');
  const [locationId, setLocationId] = useState('');
  const [assignedToIds, setAssignedToIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [startAt, setStartAt] = useState('');
  const [deadline, setDeadline] = useState('');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editParentCampaignId, setEditParentCampaignId] = useState('');
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data: permissions } = useQuery({
    queryKey: ['task-permissions', user?.role],
    enabled: Boolean(user),
    queryFn: () => apiFetch<TaskPermissions>('/tasks/permissions'),
  });

  const canAssignTasks = isAdmin || Boolean(permissions?.can_assign_tasks);

  const {
    data: tasks = [],
    isLoading,
    isError: isTasksError,
    error: tasksError,
    refetch: refetchTasks,
  } = useQuery({
    queryKey: ['tasks', statusFilter],
    queryFn: () => {
      const q = statusFilter ? `?status=${statusFilter}` : '';
      return apiFetch<TaskSummary[]>(`/tasks${q}`);
    },
  });

  const {
    data: surveys = [],
    isLoading: isSurveysLoading,
    isError: isSurveysError,
    error: surveysError,
    refetch: refetchSurveys,
  } = useQuery({
    queryKey: ['surveys-published'],
    queryFn: () => apiFetch<SurveySummary[]>('/surveys?status=published'),
  });

  const {
    data: teams = [],
    isLoading: isTeamsLoading,
    isError: isTeamsError,
    error: teamsError,
    refetch: refetchTeams,
  } = useQuery({
    queryKey: ['teams-options'],
    queryFn: () => apiFetch<TeamOption[]>('/teams'),
  });

  const { data: catalog = [] } = useQuery({
    queryKey: ['tasks-geo-catalog'],
    enabled: showCreate,
    queryFn: () => apiFetch<GeographyCatalogState[]>('/tracking/geography/catalog'),
  });

  const {
    data: areas = [],
    isError: isAreasError,
    error: areasError,
    refetch: refetchAreas,
  } = useQuery({
    queryKey: ['tasks-survey-areas'],
    enabled: showCreate,
    queryFn: () => apiFetch<SurveyAreaOption[]>('/tracking/areas'),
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
    queryKey: ['task-recommendations', teamId, locationId, priority],
    enabled: showCreate && canAssignTasks,
    queryFn: () => {
      const params = new URLSearchParams({ priority });
      if (teamId) params.set('team_id', teamId);
      if (locationId) params.set('location_id', locationId);
      return apiFetch<WorkerRecommendation[]>(`/tasks/recommendations?${params.toString()}`);
    },
  });

  const selectedStateCatalog = catalog.find((item) => item.state === stateName);
  const selectedDistrictObj = selectedStateCatalog?.districts.find((d) => d.name === district);
  const matchingAreas = areas.filter(
    (a) =>
      (!surveyId || a.survey_id === surveyId) &&
      (!stateName || a.state === stateName) &&
      (!district || a.district === district),
  );
  const mainCampaigns = surveys.filter((s) => !s.parent_survey_id);
  const selectedArea = matchingAreas.find((area) => area.id === locationId);
  const questionnairesForCampaign = parentCampaignId
    ? surveys.filter((s) => s.parent_survey_id === parentCampaignId || s.id === parentCampaignId)
    : surveys;

  const createTask = useMutation({
    mutationFn: () => {
      const areaNote = [district ? `District: ${district}` : '', constituency ? `Constituency: ${constituency}` : '']
        .filter(Boolean)
        .join(' · ');
      const mergedInstructions = [instructions.trim(), areaNote].filter(Boolean).join('\n');
      return apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          parent_campaign_id: parentCampaignId || null,
          survey_id: surveyId,
          team_id: teamId || null,
          location_id: locationId || null,
          assigned_to_ids: canAssignTasks ? assignedToIds : [],
          title: title.trim(),
          instructions: mergedInstructions || null,
          priority,
          start_at: startAt ? new Date(startAt).toISOString() : null,
          deadline: deadline ? new Date(deadline).toISOString() : null,
        }),
      });
    },
    onSuccess: () => {
      setShowCreate(false);
      setParentCampaignId('');
      setSurveyId('');
      setTitle('');
      setInstructions('');
      setAssignedToIds([]);
      setStartAt('');
      setDeadline('');
      setTeamId('');
      setStateName('');
      setDistrict('');
      setConstituency('');
      setLocationId('');
      setMsg(
        canAssignTasks && assignedToIds.length
          ? `Task created and assigned to ${assignedToIds.length} worker${assignedToIds.length === 1 ? '' : 's'}.`
          : 'Task created.',
      );
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['worker-tasks'] });
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Unable to create task'),
  });

  const assignTask = useMutation({
    mutationFn: ({
      taskId,
      workerIds,
      parentId,
    }: {
      taskId: string;
      workerIds: string[];
      parentId: string;
    }) =>
      apiFetch(`/tasks/${taskId}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          parent_campaign_id: parentId || null,
          assigned_to_ids: workerIds,
          note: 'Worker assigned from Task Management',
        }),
      }),
    onSuccess: () => {
      setEditingTaskId(null);
      setEditParentCampaignId('');
      setSelectedWorkerIds([]);
      setMsg('Task assignment updated successfully.');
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

  const setTaskPaused = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'paused' | 'in_progress' }) =>
      apiFetch(`/tasks/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, note: status === 'paused' ? 'Paused by manager' : 'Resumed by manager' }),
      }),
    onSuccess: () => {
      setMsg('Task status updated.');
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['tracking-live'] });
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Unable to update task status'),
  });

  const resendTaskNotification = useMutation({
    mutationFn: (id: string) =>
      apiFetch<TaskSummary>(`/tasks/${id}/resend-notification`, {
        method: 'POST',
      }),
    onSuccess: (updated) => {
      if (updated.notification_status === 'sent') {
        setMsg(`Assignment email delivered to ${updated.assigned_to_email ?? 'worker'}.`);
        setErrMsg(null);
      } else if (updated.notification_status === 'pending') {
        setMsg('Assignment email queued for delivery.');
        setErrMsg(null);
      } else {
        setMsg(null);
        setErrMsg(
          `Assignment email delivery failed: ${updated.notification_error ?? 'SMTP unavailable'}`
        );
      }
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err) =>
      setErrMsg(err instanceof ApiError ? err.message : 'Unable to resend task notification'),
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
            if (!surveyId) {
              setErrMsg('Please select a published survey.');
              return;
            }
            if (title.trim().length < 3) {
              setErrMsg('Task title must be at least 3 characters.');
              return;
            }
            setErrMsg(null);
            createTask.mutate();
          }}
          className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-6 space-y-4"
        >
          {(isSurveysError || isTeamsError || isAreasError) && (
            <div
              role="alert"
              className="rounded-xl border border-rose-400/50 bg-rose-500/15 px-4 py-3 text-xs text-rose-100 flex flex-wrap items-center justify-between gap-2"
            >
              <span>
                {[
                  isSurveysError
                    ? `Published surveys: ${surveysError instanceof ApiError ? surveysError.message : 'failed to load'}`
                    : null,
                  isTeamsError
                    ? `Teams: ${teamsError instanceof ApiError ? teamsError.message : 'failed to load'}`
                    : null,
                  isAreasError
                    ? `Tracking areas: ${areasError instanceof ApiError ? areasError.message : 'failed to load'}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (isSurveysError) void refetchSurveys();
                  if (isTeamsError) void refetchTeams();
                  if (isAreasError) void refetchAreas();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block text-xs font-semibold uppercase mb-1">
                Original Main Survey / Campaign
              </label>
              <select
                required
                value={parentCampaignId}
                onChange={(e) => {
                  const nextParentId = e.target.value;
                  setParentCampaignId(nextParentId);
                  if (!nextParentId) {
                    setSurveyId('');
                    return;
                  }
                  const validSurveys = surveys.filter(
                    (s) => s.parent_survey_id === nextParentId || s.id === nextParentId,
                  );
                  if (!validSurveys.some((s) => s.id === surveyId)) {
                    setSurveyId(validSurveys.length === 1 ? validSurveys[0].id : '');
                  }
                }}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
              >
                <option value="">Select original main campaign...</option>
                {mainCampaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase mb-1">
                Survey / Questionnaire
              </label>
              <select
                required
                value={surveyId}
                onChange={(e) => {
                  const nextSurveyId = e.target.value;
                  setSurveyId(nextSurveyId);
                  const picked = surveys.find((s) => s.id === nextSurveyId);
                  if (picked && !parentCampaignId) {
                    setParentCampaignId(picked.parent_survey_id || picked.id);
                  }
                }}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
              >
                <option value="">
                  {isSurveysLoading
                    ? 'Loading published surveys...'
                    : parentCampaignId
                      ? 'Select questionnaire in campaign...'
                      : surveys.length === 0
                        ? 'No published surveys available'
                        : 'Select published survey / questionnaire...'}
                </option>
                {questionnairesForCampaign.map((s) => (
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
                disabled={isTeamsLoading}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 disabled:opacity-60"
              >
                <option value="">{isTeamsLoading ? 'Loading teams...' : 'All Scoped Teams'}</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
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
                <label className="block text-xs font-semibold uppercase mb-1">Start Date</label>
                <input
                  type="datetime-local"
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                  className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-2 py-2 text-xs"
                />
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
            <div>
              <label className="block text-xs font-semibold uppercase mb-1">State</label>
              <select
                value={stateName}
                onChange={(e) => {
                  setStateName(e.target.value);
                  setDistrict('');
                  setConstituency('');
                  setLocationId('');
                }}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
              >
                <option value="">All States</option>
                {catalog.map((state) => (
                  <option key={state.state} value={state.state}>
                    {state.state}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase mb-1">District</label>
              <select
                value={district}
                onChange={(e) => {
                  setDistrict(e.target.value);
                  setConstituency('');
                  setLocationId('');
                }}
                disabled={!selectedStateCatalog}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
              >
                <option value="">Select district...</option>
                {(selectedStateCatalog?.districts ?? []).map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase mb-1">
                Constituency / Survey Area
              </label>
              {matchingAreas.length > 0 ? (
                <select
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
                >
                  <option value="">Select saved survey area...</option>
                  {matchingAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.area_name || a.name}
                      {a.constituency ? ` (${a.constituency})` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={constituency}
                  onChange={(e) => setConstituency(e.target.value)}
                  disabled={!selectedDistrictObj}
                  className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 disabled:opacity-60"
                >
                  <option value="">
                    {selectedDistrictObj ? 'Select constituency...' : 'Select district first...'}
                  </option>
                  {(selectedDistrictObj?.constituencies ?? []).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
              {selectedArea && (
                <div className="mt-2 rounded-lg border border-[#B9F12F]/40 bg-[#F2F0E9]/10 px-3 py-2 text-xs">
                  <p className="font-bold">{selectedArea.area_name || selectedArea.name}</p>
                  <p className="opacity-80">
                    {[selectedArea.state, selectedArea.district, selectedArea.constituency, selectedArea.village, selectedArea.ward]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className="mt-1 text-[10px] opacity-70">
                    This saved area and its configured boundary will be linked to the assignment.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Smart Worker Recommendations */}
          {canAssignTasks && (
            <div className="rounded-xl bg-[#F2F0E9]/10 p-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">
                  Assign Active Field Workers (Optional)
                </label>
                <select
                  multiple
                  size={Math.min(5, Math.max(assignableWorkers.length, 2))}
                  value={assignedToIds}
                  onChange={(e) =>
                    setAssignedToIds(
                      Array.from(e.currentTarget.selectedOptions, (option) => option.value),
                    )
                  }
                  className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm min-h-24"
                >
                  {assignableWorkers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.full_name} ({w.email})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] opacity-75">
                  Select one or more workers. Their active task counts appear below to help avoid
                  overlapping schedules.
                </p>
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
                      onClick={() =>
                        setAssignedToIds((current) =>
                          current.includes(rec.worker_id)
                            ? current.filter((id) => id !== rec.worker_id)
                            : [...current, rec.worker_id],
                        )
                      }
                      className={`text-left rounded-lg p-3 text-xs border transition-colors ${
                        assignedToIds.includes(rec.worker_id)
                          ? 'bg-[#B9F12F] text-[#0B3048] border-[#B9F12F]'
                          : 'border-[#F2F0E9]/20 hover:border-[#B9F12F]'
                      }`}
                    >
                      <div className="font-bold flex justify-between">
                        <span>{rec.full_name}</span>
                        <span>Score: {rec.score}</span>
                      </div>
                      <div className="opacity-80 mt-0.5">
                        Active assignments: {rec.active_task_count}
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
          'paused',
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
        ) : isTasksError ? (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span>
              {tasksError instanceof ApiError
                ? tasksError.message
                : 'Unable to load tasks from the server.'}
            </span>
            <button
              type="button"
              onClick={() => void refetchTasks()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-1.5 text-xs font-bold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : tasks.length === 0 ? (
          <div className="rounded-2xl border border-[#0B3048]/15 p-8 text-center text-sm opacity-75 space-y-2">
            <p>
              {statusFilter
                ? `No ${statusFilter.replace('_', ' ')} tasks found.`
                : 'No tasks found.'}
            </p>
            {statusFilter && (
              <button
                type="button"
                onClick={() => setStatusFilter('')}
                className="rounded-lg border border-[#0B3048]/25 px-3 py-1 text-xs font-semibold"
              >
                Show All Tasks
              </button>
            )}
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
                    {t.assigned_to_id && (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          t.notification_status === 'sent'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : t.notification_status === 'failed'
                              ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                              : 'bg-[#0B3048]/10 text-[#0B3048] dark:bg-white/10 dark:text-[#F2F0E9]'
                        }`}
                      >
                        {t.notification_status === 'sent'
                          ? 'Email sent'
                          : t.notification_status === 'failed'
                            ? 'Delivery failed'
                            : 'Email queued'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs opacity-75 mt-1">
                    Main Campaign: {t.parent_campaign_title || t.survey_title} · Survey: {t.survey_title} · Assignee: {t.assigned_to_name || 'Unassigned'}
                    {t.assigned_to_email ? ` (${t.assigned_to_email})` : ''}
                    {t.location_name ? ` · Area: ${t.location_name}` : ''}
                    {t.start_at ? ` · Starts: ${new Date(t.start_at).toLocaleString()}` : ''}
                    {t.deadline ? ` · Due: ${new Date(t.deadline).toLocaleString()}` : ''}
                  </p>
                </div>

                {!['completed', 'cancelled'].includes(t.status) && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canAssignTasks && ['assigned', 'accepted', 'in_progress', 'paused'].includes(t.status) && (
                      <button
                        type="button"
                        disabled={setTaskPaused.isPending}
                        onClick={() =>
                          setTaskPaused.mutate({
                            id: t.id,
                            status: t.status === 'paused' ? 'in_progress' : 'paused',
                          })
                        }
                        className="rounded-lg border border-[#0B3048]/25 dark:border-[#F2F0E9]/25 px-3 py-1.5 text-xs font-semibold"
                      >
                        {t.status === 'paused' ? 'Resume' : 'Pause'}
                      </button>
                    )}
                    {t.assigned_to_id && (
                      <Link
                        to={isAdmin ? '/admin/tracking' : '/supervisor/tracking'}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#0B3048]/25 dark:border-[#F2F0E9]/25 px-3 py-1.5 text-xs font-semibold hover:bg-[#0B3048] hover:text-[#F2F0E9]"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        Live Map
                      </Link>
                    )}
                    {t.assigned_to_id && t.notification_status === 'failed' && (
                      <button
                        type="button"
                        disabled={resendTaskNotification.isPending}
                        onClick={() => resendTaskNotification.mutate(t.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-3 py-1.5 text-xs font-semibold hover:bg-amber-500/15"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry Email
                      </button>
                    )}
                    {canAssignTasks && (
                      <button
                        type="button"
                        onClick={() => {
                          if (editingTaskId === t.id) {
                            setEditingTaskId(null);
                            setEditParentCampaignId('');
                            setSelectedWorkerIds([]);
                          } else {
                            setEditingTaskId(t.id);
                            setEditParentCampaignId(t.parent_campaign_id ?? t.survey_id);
                            setSelectedWorkerIds(
                              t.assignment_group_worker_ids?.length
                                ? t.assignment_group_worker_ids
                                : t.assigned_to_id
                                  ? [t.assigned_to_id]
                                  : [],
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-1.5 text-xs font-bold hover:opacity-90"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        {t.assigned_to_id ? 'Edit Workers' : 'Assign Workers'}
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
                    aria-label="Original Main Survey / Campaign"
                    value={editParentCampaignId}
                    onChange={(e) => setEditParentCampaignId(e.target.value)}
                    className="sm:w-64 rounded-lg border border-[#0B3048]/25 bg-white dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-1.5 text-xs font-medium"
                  >
                    <option value="">Original Main Campaign...</option>
                    {mainCampaigns
                      .filter((c) => {
                        const taskSurvey = surveys.find((s) => s.id === t.survey_id);
                        return (
                          c.id === t.survey_id ||
                          c.id === t.parent_campaign_id ||
                          (taskSurvey && taskSurvey.parent_survey_id === c.id)
                        );
                      })
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                  </select>
                  <select
                    multiple
                    size={Math.min(4, Math.max(assignableWorkers.length, 2))}
                    aria-label="Select Field Worker"
                    value={selectedWorkerIds}
                    onChange={(e) =>
                      setSelectedWorkerIds(
                        Array.from(e.currentTarget.selectedOptions, (option) => option.value),
                      )
                    }
                    className="flex-1 min-w-0 rounded-lg border border-[#0B3048]/25 bg-white dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-1.5 text-xs font-medium"
                  >
                    {assignableWorkers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.full_name} ({w.email})
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!editParentCampaignId || assignTask.isPending}
                      onClick={() =>
                        assignTask.mutate({
                          taskId: t.id,
                          workerIds: selectedWorkerIds,
                          parentId: editParentCampaignId,
                        })
                      }
                      className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                    >
                      {assignTask.isPending ? 'Saving...' : 'Save Assignment'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTaskId(null);
                        setEditParentCampaignId('');
                        setSelectedWorkerIds([]);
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
