import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  CheckSquare,
  ClipboardList,
  Clock,
  MapPin,
  ShieldAlert,
  UsersRound,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '@/api/client';
import {
  MetricCard,
  MotionPage,
  SkeletonBlock,
  StatusPill,
} from '@/components/ui/Primitives';
import { useTheme } from '@/context/ThemeContext';
import type { SurveySummary } from '@/types/survey';
import type { SurveyResponseItem, TaskSummary } from '@/types/task';

interface TeamSummary {
  id: string;
  name: string;
  member_count: number;
}

interface LiveSession {
  id: string;
  worker_name: string;
  location_status: string;
  team_name: string | null;
  last_updated_at: string | null;
}

interface NotificationItem {
  id: string;
  type?: string;
  notif_type?: string;
  title: string;
  body: string;
  is_read?: boolean;
  link_url?: string | null;
  created_at: string;
}

interface NotificationListResponse {
  items: NotificationItem[];
  unread_count: number;
}

export default function SupervisorOverviewPage() {
  const { theme } = useTheme();
  const primaryBar = theme === 'dark' ? '#2CB8B3' : '#0D1B2A';
  const secondaryBar = theme === 'dark' ? '#E59E52' : '#0F8B8D';

  const { data: tasks = [], isLoading: loadingTasks } = useQuery({
    queryKey: ['supervisor-tasks'],
    queryFn: () => apiFetch<TaskSummary[]>('/tasks'),
  });
  const { data: surveys = [] } = useQuery({
    queryKey: ['supervisor-surveys'],
    queryFn: () => apiFetch<SurveySummary[]>('/surveys'),
  });
  const { data: teams = [] } = useQuery({
    queryKey: ['supervisor-teams'],
    queryFn: () => apiFetch<TeamSummary[]>('/teams'),
  });
  const { data: responses = [] } = useQuery({
    queryKey: ['supervisor-responses-overview'],
    queryFn: () => apiFetch<SurveyResponseItem[]>('/responses'),
  });
  const { data: liveSessions = [] } = useQuery({
    queryKey: ['supervisor-live-overview'],
    queryFn: () => apiFetch<LiveSession[]>('/tracking/live').catch(() => []),
  });
  const { data: notifPayload } = useQuery({
    queryKey: ['supervisor-notifs-overview'],
    queryFn: () =>
      apiFetch<NotificationListResponse | NotificationItem[]>('/notifications').catch(() => ({
        items: [],
        unread_count: 0,
      })),
  });
  const notifications = Array.isArray(notifPayload)
    ? notifPayload
    : Array.isArray(notifPayload?.items)
      ? notifPayload.items
      : [];

  if (loadingTasks) {
    return (
      <div className="space-y-6">
        <SkeletonBlock className="h-12 w-60" />
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <SkeletonBlock className="h-28" />
          <SkeletonBlock className="h-28" />
          <SkeletonBlock className="h-28" />
          <SkeletonBlock className="h-28" />
        </div>
      </div>
    );
  }

  const activeTasks = tasks.filter((t) =>
    ['assigned', 'accepted', 'in_progress'].includes(t.status)
  ).length;
  const completedTasks = tasks.filter((t) => t.status === 'completed').length;
  const overdueTasks = tasks.filter((t) => t.is_overdue).length;
  const totalMembers = teams.reduce((acc, t) => acc + t.member_count, 0);

  const pendingSubmissions = responses.filter((r) =>
    ['submitted', 'under_review'].includes(r.status)
  ).length;
  const flaggedResponses = responses.filter((r) =>
    ['medium', 'high'].includes(r.risk_level ?? '')
  ).length;
  const assistanceAlerts = notifications.filter((n) => {
    const kind = n.type ?? n.notif_type ?? '';
    return (
      kind === 'assistance_requested' ||
      kind === 'assistance_request' ||
      n.title.toLowerCase().includes('help') ||
      n.title.toLowerCase().includes('assistance')
    );
  });

  const teamChartData = teams.map((t) => {
    const tTasks = tasks.filter((tk) => tk.team_id === t.id);
    return {
      name: t.name,
      total: tTasks.length,
      completed: tTasks.filter((tk) => tk.status === 'completed').length,
    };
  });

  return (
    <MotionPage className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Supervisor Overview</h1>
          <p className="text-sm text-[var(--ss-text-muted)]">
            Team-scoped coordination across surveys, task progress, worker availability, and review
            alerts.
          </p>
        </div>
        <Link
          to="/supervisor/tracking"
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-2.5 text-xs font-bold shadow-sm"
        >
          <MapPin className="h-4 w-4" />
          Open Live Tracking Map
        </Link>
      </div>

      {/* Primary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Assigned Teams"
          value={teams.length}
          sub={`${totalMembers} active field workers`}
          icon={<UsersRound className="h-4 w-4" />}
          tone="teal"
        />
        <MetricCard
          label="Assigned Surveys"
          value={surveys.length}
          sub="Authorized survey operations"
          icon={<ClipboardList className="h-4 w-4" />}
          tone="violet"
        />
        <MetricCard
          label="Task Progress"
          value={`${activeTasks} / ${completedTasks}`}
          sub={`Active / Completed · ${overdueTasks} overdue`}
          icon={<CheckSquare className="h-4 w-4" />}
          tone="amber"
        />
        <MetricCard
          label="Review & Quality Flags"
          value={pendingSubmissions}
          sub={`Pending review · ${flaggedResponses} medium/high risk`}
          icon={<ShieldAlert className="h-4 w-4" />}
          tone={flaggedResponses > 0 || overdueTasks > 0 ? 'coral' : 'teal'}
        />
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Team Performance Chart */}
        <section className="lg:col-span-7 ss-glass rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Team Task Delivery</h2>
            <Link
              to="/supervisor/tasks"
              className="text-xs font-semibold text-[var(--ss-accent)] hover:underline"
            >
              Manage Tasks →
            </Link>
          </div>
          {teamChartData.length === 0 ? (
            <p className="text-xs text-[var(--ss-text-muted)] py-10 text-center">
              No assigned teams found yet.
            </p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={teamChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--ss-border)" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="total" name="Total Tasks" fill={primaryBar} radius={[4, 4, 0, 0]} />
                  <Bar
                    dataKey="completed"
                    name="Completed"
                    fill={secondaryBar}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Worker Availability & Assistance Requests */}
        <section className="lg:col-span-5 ss-glass rounded-2xl p-5 space-y-4 min-w-0">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Worker Availability &amp; Alerts</h2>
            <span className="font-mono text-xs text-[var(--ss-text-muted)]">
              {liveSessions.filter((s) => s.location_status === 'live').length} Live
            </span>
          </div>

          {liveSessions.length === 0 ? (
            <p className="text-xs text-[var(--ss-text-muted)]">
              No active or recent worker location sessions in your teams.
            </p>
          ) : (
            <div className="space-y-2 max-h-36 overflow-y-auto">
              {liveSessions.slice(0, 5).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface-solid)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{s.worker_name}</p>
                    <p className="text-[11px] text-[var(--ss-text-muted)] truncate">
                      {s.team_name || 'Assigned Team'}
                    </p>
                  </div>
                  <StatusPill status={s.location_status} />
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-[var(--ss-border)] space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ss-text-muted)] flex items-center gap-1.5">
              <Bell className="h-3.5 w-3.5 text-[#E59E52]" />
              Assistance Requests &amp; Team Activity
            </h3>
            {assistanceAlerts.length === 0 && responses.length === 0 ? (
              <p className="text-xs text-[var(--ss-text-muted)]">No alerts or recent submissions.</p>
            ) : (
              <div className="space-y-1.5 max-h-32 overflow-y-auto text-xs">
                {assistanceAlerts.slice(0, 3).map((a) => (
                  <div
                    key={a.id}
                    className="rounded-lg border border-[#E59E52]/35 bg-[#E59E52]/10 p-2"
                  >
                    <span className="font-bold flex items-center gap-1">
                      <AlertTriangle className="h-3 w-3 text-[#E59E52]" />
                      {a.title}
                    </span>
                    <p className="text-[11px] text-[var(--ss-text-muted)] mt-0.5">{a.body}</p>
                  </div>
                ))}
                {responses.slice(0, 4).map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 py-1 border-b border-[var(--ss-border)] last:border-b-0"
                  >
                    <span className="truncate">
                      <Clock className="inline h-3 w-3 mr-1 opacity-60" />
                      {r.task_title || 'Survey submission'}
                    </span>
                    <StatusPill status={r.status} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </MotionPage>
  );
}
