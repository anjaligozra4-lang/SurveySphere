import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  MapPin,
  Plus,
  Radio,
  ShieldAlert,
  UserPlus,
  Users,
  UsersRound,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '@/api/client';
import {
  ErrorBanner,
  MetricCard,
  MotionPage,
  SkeletonBlock,
} from '@/components/ui/Primitives';
import { useTheme } from '@/context/ThemeContext';

interface AuditItem {
  id: number;
  actor_email: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  created_at: string;
}

interface AdminOverviewData {
  total_users: number;
  active_users: number;
  admins_count: number;
  supervisors_count: number;
  field_workers_count: number;
  active_teams_count: number;
  live_workers_count: number;
  total_surveys: number;
  active_surveys: number;
  total_tasks: number;
  pending_tasks: number;
  completed_tasks: number;
  overdue_tasks: number;
  total_responses: number;
  flagged_responses: number;
  recent_audit_events: AuditItem[];
}

interface AdminAnalytics {
  response_trends: Array<{ date: string; count: number }>;
  geographic_distribution: Array<{ lat: number; lng: number; status: string }>;
  flagged_response_statistics: { low: number; medium: number; high: number };
}

export default function AdminOverviewPage() {
  const { theme } = useTheme();
  const chartColor = theme === 'dark' ? '#2CB8B3' : '#0F8B8D';

  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiFetch<AdminOverviewData>('/admin/overview'),
  });

  const { data: analytics } = useQuery({
    queryKey: ['admin-overview-analytics'],
    queryFn: () => apiFetch<AdminAnalytics>('/analytics/admin'),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <SkeletonBlock className="h-12 w-64" />
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <SkeletonBlock className="h-28" />
          <SkeletonBlock className="h-28" />
          <SkeletonBlock className="h-28" />
          <SkeletonBlock className="h-28" />
        </div>
        <SkeletonBlock className="h-64" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorBanner message="Unable to load organization overview data right now." />;
  }

  const quickActions = [
    { label: 'Create Survey', to: '/admin/surveys', icon: <Plus className="h-3.5 w-3.5" /> },
    { label: 'Add User', to: '/admin/users', icon: <UserPlus className="h-3.5 w-3.5" /> },
    { label: 'Create Team', to: '/admin/teams', icon: <UsersRound className="h-3.5 w-3.5" /> },
    { label: 'Assign Task', to: '/admin/tasks', icon: <Clock className="h-3.5 w-3.5" /> },
    { label: 'Open Live Tracking', to: '/admin/tracking', icon: <MapPin className="h-3.5 w-3.5" /> },
    { label: 'Generate Report', to: '/admin/reports', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
  ];

  return (
    <MotionPage className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Organization Overview</h1>
          <p className="text-sm text-[var(--ss-text-muted)]">
            Live control center across surveys, workforce readiness, task progress, and quality
            governance.
          </p>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="ss-glass rounded-2xl p-3.5 flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--ss-text-muted)] px-2">
          Quick Actions
        </span>
        {quickActions.map((act) => (
          <Link
            key={act.label}
            to={act.to}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface-solid)] hover:border-[var(--ss-accent)] hover:text-[var(--ss-accent)] px-3 py-1.5 text-xs font-semibold transition-colors"
          >
            {act.icon}
            <span>{act.label}</span>
          </Link>
        ))}
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Active / Total Surveys"
          value={`${data.active_surveys} / ${data.total_surveys}`}
          sub={`${data.total_responses} total responses`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone="teal"
        />
        <MetricCard
          label="Field Workforce"
          value={`${data.field_workers_count} · ${data.supervisors_count}`}
          sub={`Workers · Supervisors (${data.active_teams_count} active teams)`}
          icon={<Users className="h-4 w-4" />}
          tone="violet"
        />
        <MetricCard
          label="Live Tracked Workers"
          value={data.live_workers_count}
          sub={`${data.active_users} / ${data.total_users} active accounts`}
          icon={<Radio className="h-4 w-4" />}
          tone="teal"
        />
        <MetricCard
          label="Quality & Overdue Alerts"
          value={data.flagged_responses + data.overdue_tasks}
          sub={`${data.flagged_responses} quality alerts · ${data.overdue_tasks} overdue`}
          icon={<ShieldAlert className="h-4 w-4" />}
          tone={data.flagged_responses + data.overdue_tasks > 0 ? 'coral' : 'amber'}
        />
      </div>

      {/* Task Delivery Breakdown */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Pending Tasks"
          value={data.pending_tasks}
          icon={<Clock className="h-4 w-4" />}
          tone="amber"
        />
        <MetricCard
          label="Completed Tasks"
          value={data.completed_tasks}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="teal"
        />
        <MetricCard
          label="Overdue Tasks"
          value={data.overdue_tasks}
          icon={<ShieldAlert className="h-4 w-4" />}
          tone="coral"
        />
        <MetricCard
          label="Geo-Tagged Responses"
          value={analytics?.geographic_distribution.length ?? 0}
          sub="Authorized GPS coordinates"
          icon={<MapPin className="h-4 w-4" />}
          tone="violet"
        />
      </div>

      {/* Trend & Geo Summary + Recent Activity */}
      <div className="grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 ss-glass rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold">Survey Completion Trend</h2>
              <p className="text-xs text-[var(--ss-text-muted)]">
                Daily verified and submitted responses across published surveys.
              </p>
            </div>
            <Link
              to="/admin/analytics"
              className="text-xs font-semibold text-[var(--ss-accent)] hover:underline"
            >
              Full Analytics →
            </Link>
          </div>
          {!analytics || analytics.response_trends.length === 0 ? (
            <p className="text-xs text-[var(--ss-text-muted)] py-12 text-center">
              No response submissions recorded yet.
            </p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={analytics.response_trends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--ss-border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="count"
                    stroke={chartColor}
                    strokeWidth={3}
                    dot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 ss-glass rounded-2xl p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Activity className="h-4 w-4 text-[var(--ss-accent)]" />
              Recent Administrative Activity
            </h2>
            <Link
              to="/admin/audit-logs"
              className="text-xs font-semibold text-[var(--ss-accent)] hover:underline"
            >
              Audit Logs →
            </Link>
          </div>
          {data.recent_audit_events.length === 0 ? (
            <p className="text-xs text-[var(--ss-text-muted)] py-8 text-center">
              No recent audit events recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--ss-border)] max-h-60 overflow-y-auto">
              {data.recent_audit_events.map((ev) => (
                <div key={ev.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-[var(--ss-text-primary)]">
                      {ev.action}
                    </span>
                    <div className="text-[var(--ss-text-muted)] truncate">
                      {ev.actor_email || 'System'}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-[var(--ss-text-muted)] shrink-0">
                    {new Date(ev.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </MotionPage>
  );
}
