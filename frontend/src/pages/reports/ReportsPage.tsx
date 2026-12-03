import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { API_BASE, apiFetch, getAccessToken } from '@/api/client';
import type { SurveySummary } from '@/types/survey';

export default function ReportsPage() {
  const [surveyId, setSurveyId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const { data: surveys = [] } = useQuery({
    queryKey: ['reports-surveys'],
    queryFn: () => apiFetch<SurveySummary[]>('/surveys'),
  });

  const { data: teams = [] } = useQuery({
    queryKey: ['reports-teams'],
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/teams'),
  });

  const downloadReport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    setStatusMsg(null);
    const params = new URLSearchParams({ format });
    if (surveyId) params.set('survey_id', surveyId);
    if (teamId) params.set('team_id', teamId);
    if (startDate) params.set('start_date', new Date(`${startDate}T00:00:00`).toISOString());
    if (endDate) params.set('end_date', new Date(`${endDate}T23:59:59.999`).toISOString());

    const token = getAccessToken();
    const res = await fetch(`${API_BASE}/reports/export?${params.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      setStatusMsg(`Unable to generate export (${res.status}).`);
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `surveysphere_report.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`Downloaded ${format.toUpperCase()} report.`);
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Operational Reports & Exports</h1>
        <p className="text-sm opacity-75">
          Filter authorized submissions by survey, team, and date range, then export to CSV,
          Excel, or PDF.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-xl bg-[#B9F12F] text-[#0B3048] px-4 py-3 text-sm font-semibold">
          {statusMsg}
        </div>
      )}

      <div className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-6 space-y-5">
        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Survey</label>
            <select
              value={surveyId}
              onChange={(e) => setSurveyId(e.target.value)}
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
            >
              <option value="">All Authorized Surveys</option>
              {surveys.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Team</label>
            <select
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
            >
              <option value="">All Authorized Teams</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">From Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">To Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={() => void downloadReport('csv')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2.5 text-xs font-bold"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void downloadReport('xlsx')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#F2F0E9] text-[#0B3048] px-4 py-2.5 text-xs font-bold"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => void downloadReport('pdf')}
            className="inline-flex items-center gap-2 rounded-lg border border-[#F2F0E9]/35 px-4 py-2.5 text-xs font-bold"
          >
            <FileText className="h-4 w-4 text-[#B9F12F]" />
            Export PDF Report
          </button>
        </div>
      </div>
    </div>
  );
}
