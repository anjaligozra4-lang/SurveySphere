import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Copy, Edit3, Globe, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import type { SurveySummary } from '@/types/survey';

export default function SurveysListPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [objective, setObjective] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [responseTarget, setResponseTarget] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin';
  const canDraft = isAdmin || Boolean(user?.can_create_survey_drafts);
  const basePath = isAdmin ? '/admin/surveys' : '/supervisor/surveys';

  const {
    data: surveys = [],
    isLoading,
    isError: isSurveysError,
    error: surveysError,
    refetch: refetchSurveys,
  } = useQuery({
    queryKey: ['surveys', statusFilter],
    queryFn: () => {
      const q = statusFilter ? `?status=${statusFilter}` : '';
      return apiFetch<SurveySummary[]>(`/surveys${q}`);
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<SurveySummary>('/surveys', {
        method: 'POST',
        body: JSON.stringify({
          title,
          objective: objective || null,
          target_audience: targetAudience || null,
          response_target: responseTarget ? Number(responseTarget) : null,
        }),
      }),
    onSuccess: (created) => {
      setShowCreate(false);
      setTitle('');
      setObjective('');
      setTargetAudience('');
      setResponseTarget('');
      queryClient.invalidateQueries({ queryKey: ['surveys'] });
      navigate(`${basePath}/${created.id}/studio`);
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Unable to create survey'),
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action, method = 'POST' }: { id: string; action: string; method?: string }) =>
      apiFetch(`/surveys/${id}${action ? `/${action}` : ''}`, { method }),
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['surveys'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Action failed'),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{isAdmin ? 'Survey Studio' : 'Assigned Surveys'}</h1>
          <p className="text-sm opacity-75">
            Create dynamic surveys, manage immutable versions, and configure collection targets.
          </p>
        </div>
        {canDraft && (
          <button
            type="button"
            onClick={() => setShowCreate((p) => !p)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2.5 text-sm font-bold"
          >
            <Plus className="h-4 w-4" />
            Create Survey
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-[#0B3048] text-[#F2F0E9] px-4 py-3 text-sm">{errorMsg}</div>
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
            <label className="block text-xs font-semibold uppercase mb-1">Survey Title</label>
            <input
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Rural Drinking Water Quality Audit"
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Target Audience</label>
            <input
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              placeholder="e.g. Village Households"
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Survey Objective</label>
            <input
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="Key insights to capture"
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase mb-1">Response Target</label>
            <input
              type="number"
              min={1}
              value={responseTarget}
              onChange={(e) => setResponseTarget(e.target.value)}
              placeholder="e.g. 500"
              className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-[#F2F0E9]/30 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-5 py-2 text-sm font-bold"
            >
              Create & Open Studio
            </button>
          </div>
        </form>
      )}

      <div className="flex gap-2">
        {['', 'draft', 'published', 'archived'].map((st) => (
          <button
            key={st || 'all'}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize border ${
              statusFilter === st
                ? 'bg-[#0B3048] text-[#B9F12F] border-[#0B3048]'
                : 'border-[#0B3048]/20'
            }`}
          >
            {st || 'All'}
          </button>
        ))}
      </div>

      {isLoading ? (
        <p className="text-sm opacity-70">Loading surveys...</p>
      ) : isSurveysError ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 flex flex-wrap items-center justify-between gap-3 text-sm"
        >
          <span>
            {surveysError instanceof ApiError
              ? surveysError.message
              : 'Unable to load surveys from the server.'}
          </span>
          <button
            type="button"
            onClick={() => void refetchSurveys()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-1.5 text-xs font-bold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      ) : surveys.length === 0 ? (
        <div className="rounded-2xl border border-[#0B3048]/15 p-8 text-center text-sm opacity-75">
          {statusFilter ? `No ${statusFilter} surveys found.` : 'No surveys found.'}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {surveys.map((s) => (
            <div
              key={s.id}
              className="rounded-2xl border border-[#0B3048]/15 dark:border-[#F2F0E9]/15 p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-bold">{s.title}</h2>
                  <span className="rounded-full bg-[#B9F12F] text-[#0B3048] px-2.5 py-0.5 text-xs font-bold capitalize">
                    {s.status} · v{s.latest_version_number}
                  </span>
                </div>
                {s.objective && <p className="mt-1.5 text-xs opacity-75">{s.objective}</p>}
                <div className="mt-3 text-xs opacity-70 space-y-0.5">
                  <div>Target Audience: {s.target_audience || 'General'}</div>
                  <div>Response Target: {s.response_target ?? 'Unbounded'}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#0B3048]/10 dark:border-[#F2F0E9]/10">
                {canDraft && (
                  <button
                    type="button"
                    onClick={() => navigate(`${basePath}/${s.id}/studio`)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3048] text-[#F2F0E9] px-3 py-1.5 text-xs font-bold"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[#B9F12F]" />
                    Open Studio
                  </button>
                )}
                {canDraft && (
                  <button
                    type="button"
                    onClick={() => actionMutation.mutate({ id: s.id, action: 'duplicate' })}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0B3048]/20 px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Duplicate
                  </button>
                )}
                {isAdmin && s.status !== 'published' && (
                  <button
                    type="button"
                    onClick={() => actionMutation.mutate({ id: s.id, action: 'publish' })}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#B9F12F] text-[#0B3048] px-2.5 py-1.5 text-xs font-bold"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Publish
                  </button>
                )}
                {isAdmin && s.status !== 'archived' && (
                  <button
                    type="button"
                    onClick={() => actionMutation.mutate({ id: s.id, action: 'archive' })}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0B3048]/20 px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Archive
                  </button>
                )}
                {isAdmin && !s.published_version_id && (
                  <button
                    type="button"
                    onClick={() => actionMutation.mutate({ id: s.id, action: '', method: 'DELETE' })}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0B3048]/20 px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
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
