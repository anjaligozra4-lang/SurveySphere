import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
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
import { Loader2, Sparkles } from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';
import type { SurveySummary } from '@/types/survey';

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

interface SurveyInsights {
  survey_title: string;
  total_analyzed_responses: number;
  executive_summary: string;
  common_themes: string[];
  major_concerns: string[];
  recommended_follow_ups: string[];
}

export default function AnalyticsPage() {
  const [selectedSurveyId, setSelectedSurveyId] = useState('');
  const [insights, setInsights] = useState<SurveyInsights | null>(null);
  const [insightsErr, setInsightsErr] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-analytics'],
    queryFn: () => apiFetch<AdminAnalytics>('/analytics/admin'),
  });

  const { data: surveys = [] } = useQuery({
    queryKey: ['surveys-for-insights'],
    queryFn: () => apiFetch<SurveySummary[]>('/surveys'),
  });

  const insightsMut = useMutation({
    mutationFn: () =>
      apiFetch<SurveyInsights>(`/ai/surveys/${selectedSurveyId}/insights`, { method: 'POST' }),
    onSuccess: (res) => {
      setInsights(res);
      setInsightsErr(null);
    },
    onError: (err) => setInsightsErr(err instanceof ApiError ? err.message : 'Insights unavailable'),
  });

  if (isLoading || !data) {
    return <p className="text-sm opacity-70">Loading analytics...</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Organization Analytics</h1>
        <p className="text-sm opacity-75">
          Real-time completion rates, response trends, team delivery, and grounded AI insights.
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
          <div key={label} className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-5">
            <p className="text-xs uppercase opacity-70">{label}</p>
            <p className="mt-2 text-2xl font-bold">{val}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-[#0B3048]/15 p-5 space-y-3">
          <h2 className="font-bold text-sm">Response Collection Trend</h2>
          {data.response_trends.length === 0 ? (
            <p className="text-xs opacity-70 py-10 text-center">No submissions recorded yet.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.response_trends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#0B304820" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="count" stroke="#0B3048" strokeWidth={3} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#0B3048]/15 p-5 space-y-3">
          <h2 className="font-bold text-sm">Team Task Completion</h2>
          {data.team_performance.length === 0 ? (
            <p className="text-xs opacity-70 py-10 text-center">No team task data yet.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.team_performance}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#0B304820" />
                  <XAxis dataKey="team_name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="total_tasks" fill="#0B3048" name="Total Tasks" />
                  <Bar dataKey="completed_tasks" fill="#B9F12F" name="Completed" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Grounded AI Survey Insights */}
      <section className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold flex items-center gap-2 text-[#B9F12F]">
              <Sparkles className="h-4 w-4" />
              AI Survey Insights (Grounded in Verified Statistics)
            </h2>
            <p className="text-xs text-[#F2F0E9]/75">
              Generates draft executive summaries strictly from actual database counts and
              responses.
            </p>
          </div>
          <div className="flex gap-2">
            <select
              value={selectedSurveyId}
              onChange={(e) => setSelectedSurveyId(e.target.value)}
              className="rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-xs font-semibold"
            >
              <option value="">Select survey...</option>
              {surveys.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedSurveyId || insightsMut.isPending}
              onClick={() => insightsMut.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-xs font-bold disabled:opacity-50"
            >
              {insightsMut.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Analyze Survey
            </button>
          </div>
        </div>

        {insightsErr && <p className="text-xs text-[#B9F12F]">{insightsErr}</p>}

        {insights && (
          <div className="rounded-xl bg-[#F2F0E9] text-[#0B3048] p-5 space-y-3 text-sm">
            <div className="font-bold">
              {insights.survey_title} ({insights.total_analyzed_responses} responses analyzed)
            </div>
            <p className="text-xs leading-relaxed">{insights.executive_summary}</p>
            {insights.common_themes.length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase">Common Themes</p>
                <ul className="list-disc pl-5 text-xs mt-1 space-y-0.5">
                  {insights.common_themes.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            {insights.major_concerns.length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase">Major Concerns</p>
                <ul className="list-disc pl-5 text-xs mt-1 space-y-0.5">
                  {insights.major_concerns.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
