import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '@/api/client';
import { useTheme } from '@/context/ThemeContext';

interface AdminAnalytics {
  total_surveys: number;
  active_surveys: number;
  total_supervisors: number;
  total_field_workers: number;
  total_responses: number;
  survey_completion_rates: Array<{
    survey_id: string;
    title: string;
    responses: number;
    target: number;
    completion_rate: number | null;
  }>;
  response_trends: Array<{ date: string; count: number }>;
  team_performance: Array<{
    team_name: string;
    total_tasks: number;
    completed_tasks: number;
  }>;
  flagged_response_statistics: { low: number; medium: number; high: number };
}

export default function AnalyticsPage() {
  const { theme } = useTheme();
  const primaryChartColor = theme === 'dark' ? '#14B8A6' : '#0F766E';
  const secondaryChartColor = theme === 'dark' ? '#F59E0B' : '#E06E5B';

  const { data, isLoading } = useQuery({
    queryKey: ['admin-analytics'],
    queryFn: () => apiFetch<AdminAnalytics>('/analytics/admin'),
  });

  if (isLoading || !data) {
    return <p className="text-sm opacity-70">Loading analytics...</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Organization Analytics</h1>
        <p className="text-sm opacity-75">
          Real-time completion rates, response trends, and team delivery.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          ['Total Surveys', `${data.active_surveys} active / ${data.total_surveys}`],
          ['Field Workforce', `${data.total_field_workers} workers · ${data.total_supervisors} sups`],
          ['Total Responses', String(data.total_responses)],
          [
            'Risk Distribution',
            `L:${data.flagged_response_statistics.low} · M:${data.flagged_response_statistics.medium} · H:${data.flagged_response_statistics.high}`,
          ],
        ].map(([label, val]) => (
          <div key={label} className="ss-glass rounded-2xl p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ss-text-muted)]">
              {label}
            </p>
            <p className="mt-2 text-2xl font-bold font-mono">{val}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-5 space-y-3">
          <h2 className="font-bold text-sm font-display">Response Collection Trend</h2>
          {data.response_trends.length === 0 ? (
            <p className="text-xs text-[var(--ss-text-muted)] py-10 text-center">No submissions recorded yet.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.response_trends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--ss-text-muted)' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--ss-text-muted)' }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="count" stroke={primaryChartColor} strokeWidth={3} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-5 space-y-3">
          <h2 className="font-bold text-sm font-display">Team Task Completion</h2>
          {data.team_performance.length === 0 ? (
            <p className="text-xs text-[var(--ss-text-muted)] py-10 text-center">No team task data yet.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.team_performance}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="team_name" tick={{ fontSize: 11, fill: 'var(--ss-text-muted)' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--ss-text-muted)' }} />
                  <Tooltip />
                  <Bar dataKey="total_tasks" fill={primaryChartColor} name="Total Tasks" />
                  <Bar dataKey="completed_tasks" fill={secondaryChartColor} name="Completed" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
