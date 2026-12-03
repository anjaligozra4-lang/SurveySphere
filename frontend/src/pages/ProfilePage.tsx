import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Laptop, Loader2, Palette, Trash2, UserCheck } from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';
import { ThemeSelectorCards } from '@/components/ThemeSwitcher';
import { useAuth } from '@/context/AuthContext';
import type { SessionInfo } from '@/types/auth';

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState(user?.full_name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  const { data: sessions = [], isLoading: loadingSessions } = useQuery({
    queryKey: ['auth-sessions'],
    queryFn: () => apiFetch<SessionInfo[]>('/auth/sessions'),
  });

  const updateProfile = useMutation({
    mutationFn: () =>
      apiFetch('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ full_name: fullName, phone }),
      }),
    onSuccess: async () => {
      await refreshUser();
      setProfileMsg('Profile updated.');
    },
  });

  const revokeSession = useMutation({
    mutationFn: (sessionId: string) =>
      apiFetch(`/auth/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['auth-sessions'] }),
  });

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    setPwErr(null);
    try {
      const res = await apiFetch<{ message: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setPwMsg(res.message);
      setCurrentPassword('');
      setNewPassword('');
      queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
    } catch (err) {
      setPwErr(err instanceof ApiError ? err.message : 'Unable to change password');
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Profile & Security</h1>
        <p className="text-sm text-[var(--ss-text-muted)]">
          Manage your personal details, password, and active login sessions.
        </p>
      </div>

      {/* Appearance & Theme */}
      <section className="rounded-2xl bg-[var(--ss-bg-surface)] border border-[var(--ss-border)] p-6 space-y-4">
        <div className="flex items-center gap-2 font-bold">
          <Palette className="h-5 w-5" />
          <h2>Appearance & Theme</h2>
        </div>
        <p className="text-xs text-[var(--ss-text-muted)]">
          Switch between Warm Mineral Light and Mineral Charcoal Dark across your entire workspace without refreshing.
        </p>
        <ThemeSelectorCards />
      </section>

      {/* Personal Info */}
      <section className="rounded-2xl bg-[#F2F0E9] dark:bg-[#0B3048] border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-6 space-y-4">
        <div className="flex items-center gap-2 font-bold">
          <UserCheck className="h-5 w-5" />
          <h2>Personal Details</h2>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Full Name</label>
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Phone</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => updateProfile.mutate()}
            disabled={updateProfile.isPending}
            className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-sm font-bold inline-flex items-center gap-2"
          >
            {updateProfile.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Save Profile
          </button>
          {profileMsg && <span className="text-xs font-medium">{profileMsg}</span>}
        </div>
      </section>

      {/* Change Password */}
      <section className="rounded-2xl bg-[#F2F0E9] dark:bg-[#0B3048] border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-6 space-y-4">
        <div className="flex items-center gap-2 font-bold">
          <KeyRound className="h-5 w-5" />
          <h2>Change Password</h2>
        </div>
        <form onSubmit={handlePasswordChange} className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Current Password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              className="w-full rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">New Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
              className="w-full rounded-lg border border-[#0B3048]/20 bg-white/80 dark:bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2 flex items-center gap-3">
            <button
              type="submit"
              className="rounded-lg bg-[#0B3048] dark:bg-[#B9F12F] text-[#F2F0E9] dark:text-[#0B3048] px-4 py-2 text-sm font-bold"
            >
              Update Password
            </button>
            {pwMsg && <span className="text-xs font-semibold">{pwMsg}</span>}
            {pwErr && <span className="text-xs font-semibold">{pwErr}</span>}
          </div>
        </form>
      </section>

      {/* Active Sessions */}
      <section className="rounded-2xl bg-[#F2F0E9] dark:bg-[#0B3048] border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-6 space-y-4">
        <div className="flex items-center gap-2 font-bold">
          <Laptop className="h-5 w-5" />
          <h2>Active Sessions</h2>
        </div>
        {loadingSessions ? (
          <p className="text-sm opacity-70">Loading active sessions...</p>
        ) : sessions.length === 0 ? (
          <p className="text-sm opacity-70">No active sessions found.</p>
        ) : (
          <div className="space-y-2">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-3.5 text-sm"
              >
                <div>
                  <div className="font-semibold flex items-center gap-2">
                    <span>{s.ip_address || 'Unknown IP'}</span>
                    {s.is_current && (
                      <span className="rounded-full bg-[#B9F12F] text-[#0B3048] px-2 py-0.5 text-[11px] font-bold">
                        Current
                      </span>
                    )}
                  </div>
                  <div className="text-xs opacity-70 truncate max-w-md">{s.user_agent || 'Web Client'}</div>
                </div>
                {!s.is_current && (
                  <button
                    type="button"
                    onClick={() => revokeSession.mutate(s.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3048]/25 dark:border-[#F2F0E9]/25 px-3 py-1.5 text-xs font-semibold hover:bg-[#B9F12F] hover:text-[#0B3048]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
