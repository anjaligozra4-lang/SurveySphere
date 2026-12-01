import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '@/api/client';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link_url: string | null;
  is_read: boolean;
  created_at: string;
}

interface NotificationPrefs {
  in_app_enabled: boolean;
  email_enabled: boolean;
  muted_types: string[];
}

export default function NotificationsPage() {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{ items: NotificationItem[]; unread_count: number }>('/notifications'),
  });

  const { data: prefs } = useQuery({
    queryKey: ['notification-prefs'],
    queryFn: () => apiFetch<NotificationPrefs>('/notifications/preferences'),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllRead = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const updatePrefs = useMutation({
    mutationFn: (next: NotificationPrefs) =>
      apiFetch('/notifications/preferences', { method: 'PATCH', body: JSON.stringify(next) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notification-prefs'] }),
  });

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Bell className="h-5 w-5" />
            Notifications ({data?.unread_count ?? 0} unread)
          </h1>
          <p className="text-sm opacity-75">
            Task assignments, response reviews, deadlines, and operational alerts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => markAllRead.mutate()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3.5 py-2 text-xs font-bold"
        >
          <CheckCheck className="h-4 w-4" />
          Mark All Read
        </button>
      </div>

      {prefs && (
        <div className="rounded-2xl border border-[#0B3048]/15 p-4 flex flex-wrap gap-6 text-xs font-semibold">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={prefs.in_app_enabled}
              onChange={(e) =>
                updatePrefs.mutate({ ...prefs, in_app_enabled: e.target.checked })
              }
            />
            In-App Notifications Enabled
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={prefs.email_enabled}
              onChange={(e) =>
                updatePrefs.mutate({ ...prefs, email_enabled: e.target.checked })
              }
            />
            Email Notifications (when SMTP configured)
          </label>
        </div>
      )}

      {isLoading ? (
        <p className="text-sm opacity-70">Loading notifications...</p>
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-2xl border border-[#0B3048]/15 p-6 text-sm opacity-75">
          You have no notifications yet.
        </div>
      ) : (
        <div className="space-y-3">
          {data.items.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                n.is_read
                  ? 'border-[#0B3048]/10 opacity-75'
                  : 'border-[#0B3048] bg-[#0B3048] text-[#F2F0E9]'
              }`}
            >
              <div>
                <div className="font-bold text-sm">{n.title}</div>
                <p className="text-xs opacity-85 mt-0.5">{n.body}</p>
                <p className="text-[11px] opacity-60 mt-1">
                  {new Date(n.created_at).toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {n.link_url && (
                  <Link
                    to={n.link_url}
                    className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-1.5 text-xs font-bold"
                  >
                    Open
                  </Link>
                )}
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => markRead.mutate(n.id)}
                    className="rounded-lg border border-[#F2F0E9]/30 px-3 py-1.5 text-xs font-semibold"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
