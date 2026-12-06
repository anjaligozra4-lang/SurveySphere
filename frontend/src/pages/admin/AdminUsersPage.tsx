import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Loader2, Plus, Search, Trash2, UserCheck, UserX } from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';
import type { UserRole, UserSummary } from '@/types/auth';

interface UserListResponse {
  items: UserSummary[];
  total: number;
}

export default function AdminUsersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('field_worker');
  const [canDraft, setCanDraft] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    data,
    isLoading,
    isError: isUsersError,
    error: usersError,
    refetch: refetchUsers,
  } = useQuery({
    queryKey: ['admin-users', search, roleFilter, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (roleFilter) params.set('role', roleFilter);
      if (statusFilter) params.set('is_active', statusFilter);
      return apiFetch<UserListResponse>(`/users?${params.toString()}`);
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<UserSummary>('/users', {
        method: 'POST',
        body: JSON.stringify({
          email,
          full_name: fullName,
          phone: phone || null,
          password,
          role,
          can_create_survey_drafts: role === 'supervisor' ? canDraft : false,
        }),
      }),
    onSuccess: () => {
      setFeedback('User created successfully.');
      setErrorMsg(null);
      setShowCreate(false);
      setEmail('');
      setFullName('');
      setPhone('');
      setPassword('');
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create user');
    },
  });

  const toggleActive = useMutation({
    mutationFn: (u: UserSummary) =>
      apiFetch(`/users/${u.id}/${u.is_active ? 'deactivate' : 'activate'}`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('User account status updated.');
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to update status');
    },
  });

  const toggleDraftPerm = useMutation({
    mutationFn: (u: UserSummary) =>
      apiFetch(`/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ can_create_survey_drafts: !u.can_create_survey_drafts }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-users'] }),
  });

  const resetAccess = useMutation({
    mutationFn: (userId: string) =>
      apiFetch<{ message: string }>(`/users/${userId}/reset-access`, {
        method: 'POST',
        body: JSON.stringify({ send_reset_email: true }),
      }),
    onSuccess: (res) => setFeedback(res.message),
  });

  const deleteUser = useMutation({
    mutationFn: (userId: string) => apiFetch(`/users/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setFeedback('User deleted safely.');
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Delete failed'),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">User Management</h1>
          <p className="text-sm opacity-75">
            Provision Admins, Supervisors, and Field Workers with strict role boundaries.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((prev) => !prev)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2.5 text-sm font-bold"
        >
          <Plus className="h-4 w-4" />
          New User
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl bg-[#B9F12F] text-[#0B3048] px-4 py-3 text-sm font-semibold">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-[#0B3048]/30 bg-[#0B3048] text-[#F2F0E9] px-4 py-3 text-sm">
          {errorMsg}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-6 grid sm:grid-cols-2 gap-4"
        >
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Full Name</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Initial Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Phone</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            >
              <option value="field_worker">Field Worker</option>
              <option value="supervisor">Supervisor</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          {role === 'supervisor' && (
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={canDraft}
                  onChange={(e) => setCanDraft(e.target.checked)}
                  className="h-4 w-4 accent-[#B9F12F]"
                />
                Allow creating survey drafts
              </label>
            </div>
          )}
          <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-[#F2F0E9]/30 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-5 py-2 text-sm font-bold inline-flex items-center gap-2"
            >
              {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Create User
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 absolute left-3 top-3 opacity-60" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or email..."
            className="w-full rounded-lg border border-[#0B3048]/20 bg-white/70 dark:bg-[#F2F0E9] text-[#0B3048] pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-lg border border-[#0B3048]/20 bg-white/70 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
        >
          <option value="">All Roles</option>
          <option value="admin">Admin</option>
          <option value="supervisor">Supervisor</option>
          <option value="field_worker">Field Worker</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-[#0B3048]/20 bg-white/70 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#0B3048] text-[#F2F0E9] text-xs uppercase">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Draft Access</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0B3048]/10 dark:divide-[#F2F0E9]/10">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center opacity-70">
                  Loading users...
                </td>
              </tr>
            ) : isUsersError ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-rose-500">
                  <div className="inline-flex items-center gap-3">
                    <span>
                      {usersError instanceof ApiError
                        ? usersError.message
                        : 'Unable to load users from the server.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void refetchUsers()}
                      className="rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-1 text-xs font-bold"
                    >
                      Retry
                    </button>
                  </div>
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center opacity-70">
                  No users match your filters.
                </td>
              </tr>
            ) : (
              data.items.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{u.full_name}</div>
                    <div className="text-xs opacity-70">{u.email}</div>
                  </td>
                  <td className="px-4 py-3 capitalize">{u.role.replace('_', ' ')}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        u.is_active
                          ? 'bg-[#B9F12F] text-[#0B3048]'
                          : 'bg-[#0B3048]/15 dark:bg-[#F2F0E9]/15'
                      }`}
                    >
                      {u.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {u.role === 'supervisor' ? (
                      <button
                        type="button"
                        onClick={() => toggleDraftPerm.mutate(u)}
                        className="text-xs underline font-medium"
                      >
                        {u.can_create_survey_drafts ? 'Enabled' : 'Disabled'}
                      </button>
                    ) : (
                      <span className="text-xs opacity-60">
                        {u.role === 'admin' ? 'Full' : 'N/A'}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        title={u.is_active ? 'Deactivate' : 'Activate'}
                        onClick={() => toggleActive.mutate(u)}
                        className="p-1.5 rounded-lg border border-[#0B3048]/20 dark:border-[#F2F0E9]/20 hover:bg-[#B9F12F] hover:text-[#0B3048]"
                      >
                        {u.is_active ? (
                          <UserX className="h-4 w-4" />
                        ) : (
                          <UserCheck className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        title="Reset Access"
                        onClick={() => resetAccess.mutate(u.id)}
                        className="p-1.5 rounded-lg border border-[#0B3048]/20 dark:border-[#F2F0E9]/20 hover:bg-[#B9F12F] hover:text-[#0B3048]"
                      >
                        <KeyRound className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        title="Delete User"
                        onClick={() => deleteUser.mutate(u.id)}
                        className="p-1.5 rounded-lg border border-[#0B3048]/20 dark:border-[#F2F0E9]/20 hover:bg-[#B9F12F] hover:text-[#0B3048]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
