import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Loader2,
  Plus,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
  UsersRound,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';
import type { UserSummary } from '@/types/auth';

interface TeamSummary {
  id: string;
  name: string;
  description: string | null;
  supervisor_id: string | null;
  supervisor_name: string | null;
  is_active: boolean;
  member_count: number;
}

interface TeamMember {
  user_id: string;
  full_name: string;
  email: string;
  is_active: boolean;
}

interface TeamDetail extends TeamSummary {
  members: TeamMember[];
}

export default function AdminTeamsPage() {
  const queryClient = useQueryClient();
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [supervisorId, setSupervisorId] = useState('');
  const [editSupervisorId, setEditSupervisorId] = useState('');
  const [addWorkerId, setAddWorkerId] = useState('');
  const [transferWorkerId, setTransferWorkerId] = useState('');
  const [transferTargetId, setTransferTargetId] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data: teams = [], isLoading } = useQuery({
    queryKey: ['teams'],
    queryFn: () => apiFetch<TeamSummary[]>('/teams'),
  });

  const { data: usersData } = useQuery({
    queryKey: ['admin-users-all'],
    queryFn: () => apiFetch<{ items: UserSummary[] }>('/users?limit=200'),
  });

  const supervisors = (usersData?.items ?? []).filter(
    (u) => u.role === 'supervisor' && u.is_active
  );
  const workers = (usersData?.items ?? []).filter(
    (u) => u.role === 'field_worker' && u.is_active
  );

  const activeTeamId = selectedTeamId ?? teams[0]?.id ?? null;

  const { data: teamDetail } = useQuery({
    queryKey: ['team-detail', activeTeamId],
    enabled: Boolean(activeTeamId),
    queryFn: () => apiFetch<TeamDetail>(`/teams/${activeTeamId}`),
  });

  useEffect(() => {
    setEditSupervisorId(teamDetail?.supervisor_id ?? '');
  }, [teamDetail?.id, teamDetail?.supervisor_id]);

  const createTeam = useMutation({
    mutationFn: () =>
      apiFetch<TeamDetail>('/teams', {
        method: 'POST',
        body: JSON.stringify({
          name: teamName,
          description: teamDesc || null,
          supervisor_id: supervisorId || null,
        }),
      }),
    onSuccess: (created) => {
      setTeamName('');
      setTeamDesc('');
      setSupervisorId('');
      setSelectedTeamId(created.id);
      setMsg('Team created.');
      setErrMsg(null);
      queryClient.setQueryData(['team-detail', created.id], created);
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => {
      setMsg(null);
      setErrMsg(err instanceof ApiError ? err.message : 'Unable to create team');
    },
  });

  const updateSupervisor = useMutation({
    mutationFn: (nextSupervisorId: string | null) =>
      apiFetch<TeamDetail>(`/teams/${activeTeamId}`, {
        method: 'PATCH',
        body: JSON.stringify({ supervisor_id: nextSupervisorId }),
      }),
    onSuccess: (updated) => {
      setEditSupervisorId(updated.supervisor_id ?? '');
      setMsg(
        updated.supervisor_name
          ? `Supervisor updated to ${updated.supervisor_name}.`
          : 'Supervisor unassigned from team.'
      );
      setErrMsg(null);
      queryClient.setQueryData(['team-detail', updated.id], updated);
      queryClient.invalidateQueries({ queryKey: ['team-detail', updated.id] });
      queryClient.invalidateQueries({ queryKey: ['teams'] });
      queryClient.invalidateQueries({ queryKey: ['teams-map-filter'] });
    },
    onError: (err) => {
      setMsg(null);
      setErrMsg(err instanceof ApiError ? err.message : 'Failed to update supervisor');
    },
  });

  const addMember = useMutation({
    mutationFn: () =>
      apiFetch<TeamDetail>(`/teams/${activeTeamId}/members`, {
        method: 'POST',
        body: JSON.stringify({ user_id: addWorkerId }),
      }),
    onSuccess: (updated) => {
      setAddWorkerId('');
      setMsg('Worker added to team.');
      setErrMsg(null);
      queryClient.setQueryData(['team-detail', updated.id], updated);
      queryClient.invalidateQueries({ queryKey: ['team-detail', activeTeamId] });
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => {
      setMsg(null);
      setErrMsg(err instanceof ApiError ? err.message : 'Failed to add worker');
    },
  });

  const removeMember = useMutation({
    mutationFn: (userId: string) =>
      apiFetch<TeamDetail>(`/teams/${activeTeamId}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: (updated) => {
      setMsg('Worker removed from team.');
      setErrMsg(null);
      queryClient.setQueryData(['team-detail', updated.id], updated);
      queryClient.invalidateQueries({ queryKey: ['team-detail', activeTeamId] });
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => {
      setMsg(null);
      setErrMsg(err instanceof ApiError ? err.message : 'Failed to remove worker');
    },
  });

  const transferMember = useMutation({
    mutationFn: () =>
      apiFetch<TeamDetail>(`/teams/${activeTeamId}/transfer`, {
        method: 'POST',
        body: JSON.stringify({ user_id: transferWorkerId, target_team_id: transferTargetId }),
      }),
    onSuccess: () => {
      setTransferWorkerId('');
      setTransferTargetId('');
      setMsg('Worker transferred between teams.');
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ['team-detail', activeTeamId] });
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => {
      setMsg(null);
      setErrMsg(err instanceof ApiError ? err.message : 'Transfer failed');
    },
  });

  const toggleTeamActive = useMutation({
    mutationFn: (team: TeamDetail) =>
      apiFetch<TeamDetail>(`/teams/${team.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !team.is_active }),
      }),
    onSuccess: (updated) => {
      setMsg(updated.is_active ? 'Team activated.' : 'Team deactivated.');
      setErrMsg(null);
      queryClient.setQueryData(['team-detail', updated.id], updated);
      queryClient.invalidateQueries({ queryKey: ['team-detail', activeTeamId] });
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => {
      setMsg(null);
      setErrMsg(err instanceof ApiError ? err.message : 'Unable to update team status');
    },
  });

  const supervisorHasChanged = editSupervisorId !== (teamDetail?.supervisor_id ?? '');

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      <div>
        <h1 className="text-2xl font-bold">Team Management</h1>
        <p className="text-sm text-[var(--ss-text-muted)]">
          Create regional teams, assign or update team supervisors, and manage field workers safely.
        </p>
      </div>

      {msg && (
        <div
          role="status"
          className="rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-3 text-sm font-semibold"
        >
          {msg}
        </div>
      )}
      {errMsg && (
        <div
          role="alert"
          className="rounded-xl bg-red-950 text-red-100 border border-red-400/40 px-4 py-3 text-sm font-medium"
        >
          {errMsg}
        </div>
      )}

      {/* Create New Team */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          createTeam.mutate();
        }}
        className="w-full max-w-full min-w-0 box-border rounded-2xl bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--ss-chart-secondary)]">
            Create New Team
          </h2>
          <span className="text-xs text-[var(--ss-text-on-nav-muted)]">
            Select an existing team below to edit its supervisor or members
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-end">
          <div className="min-w-0">
            <label className="block text-xs font-semibold uppercase mb-1">Team Name</label>
            <input
              required
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="e.g. North Zone Alpha"
              className="w-full min-w-0 max-w-full box-border rounded-lg bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] px-3 py-2 text-sm"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-semibold uppercase mb-1">Description</label>
            <input
              value={teamDesc}
              onChange={(e) => setTeamDesc(e.target.value)}
              placeholder="Optional coverage notes"
              className="w-full min-w-0 max-w-full box-border rounded-lg bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] px-3 py-2 text-sm"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-semibold uppercase mb-1">Initial Supervisor</label>
            <select
              aria-label="New team supervisor"
              value={supervisorId}
              onChange={(e) => setSupervisorId(e.target.value)}
              className="w-full min-w-0 max-w-full box-border rounded-lg bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] px-3 py-2 text-sm"
            >
              <option value="">Unassigned</option>
              {supervisors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={createTeam.isPending}
            className="w-full whitespace-nowrap inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-2 text-sm font-bold disabled:opacity-60"
          >
            {createTeam.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Create Team
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start min-w-0">
        {/* Team List */}
        <div className="lg:col-span-5 min-w-0 space-y-3">
          {isLoading ? (
            <p className="text-sm text-[var(--ss-text-muted)]">Loading teams...</p>
          ) : teams.length === 0 ? (
            <p className="text-sm text-[var(--ss-text-muted)]">No teams created yet.</p>
          ) : (
            teams.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTeamId(t.id)}
                className={`w-full max-w-full min-w-0 box-border text-left rounded-xl p-4 border transition-colors ${
                  activeTeamId === t.id
                    ? 'bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] border-[var(--ss-bg-nav)]'
                    : 'bg-[var(--ss-bg-surface)] border-[var(--ss-border)] hover:border-[var(--ss-accent)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="font-bold flex items-center gap-2 min-w-0 truncate">
                    <UsersRound
                      className={`h-4 w-4 shrink-0 ${
                        activeTeamId === t.id ? 'text-[var(--ss-chart-secondary)]' : ''
                      }`}
                    />
                    <span className="truncate">{t.name}</span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-xs font-semibold px-2 py-0.5 rounded-full bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]">
                    {t.member_count} members
                  </span>
                </div>
                <p
                  className={`mt-1 text-xs truncate ${
                    activeTeamId === t.id
                      ? 'text-[var(--ss-text-on-nav-muted)]'
                      : 'text-[var(--ss-text-muted)]'
                  }`}
                >
                  Supervisor: {t.supervisor_name || 'Unassigned'} ·{' '}
                  {t.is_active ? 'Active' : 'Inactive'}
                </p>
              </button>
            ))
          )}
        </div>

        {/* Team Detail */}
        <div className="lg:col-span-7 min-w-0">
          {teamDetail ? (
            <div
              data-testid="team-detail-card"
              className="w-full max-w-full min-w-0 box-border rounded-2xl bg-[var(--ss-bg-surface)] border border-[var(--ss-border)] p-4 sm:p-6 space-y-5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-bold break-words">{teamDetail.name}</h2>
                  {teamDetail.description && (
                    <p className="text-xs text-[var(--ss-text-muted)] mt-0.5 break-words">
                      {teamDetail.description}
                    </p>
                  )}
                  <p className="text-xs font-medium mt-1">
                    Supervisor:{' '}
                    <span className="font-bold">
                      {teamDetail.supervisor_name || 'Unassigned'}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={toggleTeamActive.isPending}
                  onClick={() => toggleTeamActive.mutate(teamDetail)}
                  className="shrink-0 whitespace-nowrap rounded-lg border border-[var(--ss-border)] px-3 py-1.5 text-xs font-semibold hover:opacity-80 disabled:opacity-50"
                >
                  {teamDetail.is_active ? 'Deactivate Team' : 'Activate Team'}
                </button>
              </div>

              {/* Assign / Update Supervisor */}
              <div
                data-testid="supervisor-assignment-panel"
                className="w-full max-w-full min-w-0 box-border rounded-xl bg-[var(--ss-bg-page)] border border-[var(--ss-border)] p-3.5 sm:p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <label
                    htmlFor="edit-team-supervisor"
                    className="text-xs font-bold uppercase tracking-wider text-[var(--ss-text-primary)]"
                  >
                    Assign / Update Team Supervisor
                  </label>
                  {teamDetail.supervisor_id && (
                    <button
                      type="button"
                      disabled={updateSupervisor.isPending}
                      onClick={() => updateSupervisor.mutate(null)}
                      className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-md border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] px-2.5 py-1 text-[11px] font-semibold hover:opacity-80 disabled:opacity-50"
                    >
                      <UserX className="h-3.5 w-3.5" />
                      Unassign
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2.5 items-stretch min-w-0">
                  <select
                    id="edit-team-supervisor"
                    aria-label="Edit team supervisor"
                    value={editSupervisorId}
                    onChange={(e) => setEditSupervisorId(e.target.value)}
                    className="w-full min-w-0 max-w-full box-border rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] px-3 py-2 text-sm truncate"
                  >
                    <option value="">Unassigned</option>
                    {supervisors.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.email})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!supervisorHasChanged || updateSupervisor.isPending}
                    onClick={() => updateSupervisor.mutate(editSupervisorId || null)}
                    className="w-full sm:w-auto shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-2 text-sm font-bold disabled:opacity-50"
                  >
                    {updateSupervisor.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <UserCheck className="h-4 w-4" />
                    )}
                    Save Supervisor
                  </button>
                </div>
                {supervisors.length === 0 && (
                  <p className="text-[11px] text-[var(--ss-text-muted)]">
                    No active Supervisor users found. Create or activate a Supervisor user first.
                  </p>
                )}
              </div>

              {/* Add Worker */}
              <div
                data-testid="add-worker-row"
                className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2.5 items-stretch min-w-0"
              >
                <select
                  aria-label="Select worker to add"
                  value={addWorkerId}
                  onChange={(e) => setAddWorkerId(e.target.value)}
                  className="w-full min-w-0 max-w-full box-border rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] px-3 py-2 text-sm truncate"
                >
                  <option value="">Select worker to add...</option>
                  {workers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.full_name} ({w.email})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!addWorkerId || addMember.isPending}
                  onClick={() => addMember.mutate()}
                  className="w-full sm:w-auto shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-2 text-sm font-bold disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  Add
                </button>
              </div>

              {/* Members */}
              <div className="space-y-2 min-w-0">
                <h3 className="text-xs font-bold uppercase text-[var(--ss-text-muted)]">
                  Active Members
                </h3>
                {teamDetail.members.length === 0 ? (
                  <p className="text-sm text-[var(--ss-text-muted)]">
                    No workers assigned to this team.
                  </p>
                ) : (
                  teamDetail.members.map((m) => (
                    <div
                      key={m.user_id}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-xl border border-[var(--ss-border)] p-3 text-sm min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold truncate">{m.full_name}</div>
                        <div className="text-xs text-[var(--ss-text-muted)] truncate">
                          {m.email}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={removeMember.isPending}
                        onClick={() => removeMember.mutate(m.user_id)}
                        className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-lg border border-[var(--ss-border)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--ss-accent)] hover:text-[var(--ss-text-on-accent)] disabled:opacity-50"
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Transfer Worker */}
              {teamDetail.members.length > 0 && teams.length > 1 && (
                <div className="pt-3 border-t border-[var(--ss-border)] space-y-2 min-w-0">
                  <h3 className="text-xs font-bold uppercase text-[var(--ss-text-muted)]">
                    Transfer Worker
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0">
                    <select
                      aria-label="Select member to transfer"
                      value={transferWorkerId}
                      onChange={(e) => setTransferWorkerId(e.target.value)}
                      className="w-full min-w-0 max-w-full box-border rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] px-3 py-2 text-sm truncate"
                    >
                      <option value="">Select member...</option>
                      {teamDetail.members.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.full_name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Select target team"
                      value={transferTargetId}
                      onChange={(e) => setTransferTargetId(e.target.value)}
                      className="w-full min-w-0 max-w-full box-border rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] px-3 py-2 text-sm truncate"
                    >
                      <option value="">Target team...</option>
                      {teams
                        .filter((t) => t.id !== teamDetail.id)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!transferWorkerId || !transferTargetId || transferMember.isPending}
                      onClick={() => transferMember.mutate()}
                      className="w-full whitespace-nowrap inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] px-3 py-2 text-sm font-bold disabled:opacity-50"
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                      Transfer
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-6 text-sm text-[var(--ss-text-muted)]">
              Select a team to view and manage members.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
