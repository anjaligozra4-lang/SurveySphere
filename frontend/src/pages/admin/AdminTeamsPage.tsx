import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Plus, UserMinus, UserPlus, UsersRound } from 'lucide-react';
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

  const supervisors = (usersData?.items ?? []).filter((u) => u.role === 'supervisor' && u.is_active);
  const workers = (usersData?.items ?? []).filter((u) => u.role === 'field_worker' && u.is_active);

  const activeTeamId = selectedTeamId ?? teams[0]?.id ?? null;

  const { data: teamDetail } = useQuery({
    queryKey: ['team-detail', activeTeamId],
    enabled: Boolean(activeTeamId),
    queryFn: () => apiFetch<TeamDetail>(`/teams/${activeTeamId}`),
  });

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
      setSelectedTeamId(created.id);
      setMsg('Team created.');
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Unable to create team'),
  });

  const addMember = useMutation({
    mutationFn: () =>
      apiFetch(`/teams/${activeTeamId}/members`, {
        method: 'POST',
        body: JSON.stringify({ user_id: addWorkerId }),
      }),
    onSuccess: () => {
      setAddWorkerId('');
      setMsg('Worker added to team.');
      setErrMsg(null);
      queryClient.invalidateQueries({ queryKey: ['team-detail', activeTeamId] });
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Failed to add worker'),
  });

  const removeMember = useMutation({
    mutationFn: (userId: string) =>
      apiFetch(`/teams/${activeTeamId}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setMsg('Worker removed from team.');
      queryClient.invalidateQueries({ queryKey: ['team-detail', activeTeamId] });
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
  });

  const transferMember = useMutation({
    mutationFn: () =>
      apiFetch(`/teams/${activeTeamId}/transfer`, {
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
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : 'Transfer failed'),
  });

  const toggleTeamActive = useMutation({
    mutationFn: (team: TeamDetail) =>
      apiFetch(`/teams/${team.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !team.is_active }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['team-detail', activeTeamId] });
      queryClient.invalidateQueries({ queryKey: ['teams'] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Team Management</h1>
        <p className="text-sm opacity-75">
          Create regional teams, assign supervisors, and transfer field workers safely.
        </p>
      </div>

      {msg && (
        <div className="rounded-xl bg-[#B9F12F] text-[#0B3048] px-4 py-3 text-sm font-semibold">
          {msg}
        </div>
      )}
      {errMsg && (
        <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-3 text-sm">{errMsg}</div>
      )}

      {/* Create Team */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          createTeam.mutate();
        }}
        className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-5 grid md:grid-cols-4 gap-3 items-end"
      >
        <div>
          <label className="block text-xs font-semibold uppercase mb-1">Team Name</label>
          <input
            required
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            placeholder="e.g. North Zone Alpha"
            className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase mb-1">Description</label>
          <input
            value={teamDesc}
            onChange={(e) => setTeamDesc(e.target.value)}
            placeholder="Optional coverage notes"
            className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase mb-1">Supervisor</label>
          <select
            value={supervisorId}
            onChange={(e) => setSupervisorId(e.target.value)}
            className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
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
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-sm font-bold"
        >
          <Plus className="h-4 w-4" />
          Create Team
        </button>
      </form>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Team List */}
        <div className="lg:col-span-5 space-y-3">
          {isLoading ? (
            <p className="text-sm opacity-70">Loading teams...</p>
          ) : teams.length === 0 ? (
            <p className="text-sm opacity-70">No teams created yet.</p>
          ) : (
            teams.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTeamId(t.id)}
                className={`w-full text-left rounded-xl p-4 border transition-colors ${
                  activeTeamId === t.id
                    ? 'bg-[#0B3048] text-[#F2F0E9] border-[#0B3048]'
                    : 'border-[#0B3048]/15 dark:border-[#F2F0E9]/15 hover:border-[#B9F12F]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-2">
                    <UsersRound className="h-4 w-4 text-[#B9F12F]" />
                    {t.name}
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#B9F12F] text-[#0B3048]">
                    {t.member_count} members
                  </span>
                </div>
                <p className="mt-1 text-xs opacity-75">
                  Supervisor: {t.supervisor_name || 'Unassigned'} ·{' '}
                  {t.is_active ? 'Active' : 'Inactive'}
                </p>
              </button>
            ))
          )}
        </div>

        {/* Team Detail */}
        <div className="lg:col-span-7">
          {teamDetail ? (
            <div className="rounded-2xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold">{teamDetail.name}</h2>
                  <p className="text-xs opacity-75">
                    Supervisor: {teamDetail.supervisor_name || 'Unassigned'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleTeamActive.mutate(teamDetail)}
                  className="rounded-lg border border-[#0B3048]/25 dark:border-[#F2F0E9]/25 px-3 py-1.5 text-xs font-semibold"
                >
                  {teamDetail.is_active ? 'Deactivate Team' : 'Activate Team'}
                </button>
              </div>

              {/* Add Worker */}
              <div className="flex gap-2">
                <select
                  value={addWorkerId}
                  onChange={(e) => setAddWorkerId(e.target.value)}
                  className="flex-1 rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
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
                  disabled={!addWorkerId}
                  onClick={() => addMember.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3.5 py-2 text-sm font-bold disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  Add
                </button>
              </div>

              {/* Members */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase opacity-70">Active Members</h3>
                {teamDetail.members.length === 0 ? (
                  <p className="text-sm opacity-70">No workers assigned to this team.</p>
                ) : (
                  teamDetail.members.map((m) => (
                    <div
                      key={m.user_id}
                      className="flex items-center justify-between rounded-xl border border-[#0B3048]/10 dark:border-[#F2F0E9]/10 p-3 text-sm"
                    >
                      <div>
                        <div className="font-semibold">{m.full_name}</div>
                        <div className="text-xs opacity-70">{m.email}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeMember.mutate(m.user_id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#0B3048]/20 px-2.5 py-1 text-xs font-semibold hover:bg-[#B9F12F] hover:text-[#0B3048]"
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
                <div className="pt-3 border-t border-[#0B3048]/10 dark:border-[#F2F0E9]/10 space-y-2">
                  <h3 className="text-xs font-bold uppercase opacity-70">Transfer Worker</h3>
                  <div className="grid sm:grid-cols-3 gap-2">
                    <select
                      value={transferWorkerId}
                      onChange={(e) => setTransferWorkerId(e.target.value)}
                      className="rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
                    >
                      <option value="">Select member...</option>
                      {teamDetail.members.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.full_name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={transferTargetId}
                      onChange={(e) => setTransferTargetId(e.target.value)}
                      className="rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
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
                      disabled={!transferWorkerId || !transferTargetId}
                      onClick={() => transferMember.mutate()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B3048] dark:bg-[#B9F12F] text-[#F2F0E9] dark:text-[#0B3048] px-3 py-2 text-sm font-bold disabled:opacity-50"
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                      Transfer
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#0B3048]/15 p-6 text-sm opacity-75">
              Select a team to view and manage members.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
