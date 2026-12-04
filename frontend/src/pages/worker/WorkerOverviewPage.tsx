import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileEdit,
  HelpCircle,
  ListChecks,
  MapPin,
  Play,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { WorkerTrackingBanner } from '@/components/WorkerTrackingBanner';
import { MetricCard, MotionPage, StatusPill } from '@/components/ui/Primitives';
import { useAuth } from '@/context/AuthContext';
import { useOfflineSync } from '@/context/OfflineSyncContext';
import type { SurveyResponseItem, TaskSummary } from '@/types/task';

interface WorkerAnalytics {
  assigned_tasks: number;
  completed_tasks: number;
  pending_tasks: number;
  submitted_responses: number;
  approved_responses: number;
  correction_requests: number;
  personal_completion_rate: number;
}

export default function WorkerOverviewPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const {
    isOnline,
    pendingCount: pendingSyncCount,
    conflictCount,
    lastSyncedAt,
    syncing,
    syncNow,
  } = useOfflineSync();

  const [helpTaskId, setHelpTaskId] = useState<string | null>(null);
  const [helpMessage, setHelpMessage] = useState('');
  const [helpFeedback, setHelpFeedback] = useState<string | null>(null);
  const [gpsPerm, setGpsPerm] = useState<'granted' | 'prompt' | 'denied' | 'unknown'>('unknown');

  useEffect(() => {
    if (!navigator.permissions?.query) return;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((res) => {
        setGpsPerm(res.state as 'granted' | 'prompt' | 'denied');
        res.onchange = () => setGpsPerm(res.state as 'granted' | 'prompt' | 'denied');
      })
      .catch(() => setGpsPerm('unknown'));
  }, []);

  const { data: tasks = [] } = useQuery({
    queryKey: ['worker-tasks'],
    queryFn: () => apiFetch<TaskSummary[]>('/tasks'),
  });
  const { data: responses = [] } = useQuery({
    queryKey: ['worker-responses'],
    queryFn: () => apiFetch<SurveyResponseItem[]>('/responses'),
  });
  const { data: workerStats } = useQuery({
    queryKey: ['worker-analytics'],
    queryFn: () => apiFetch<WorkerAnalytics>('/analytics/worker').catch(() => null),
  });
  const { data: teamContext } = useQuery({
    queryKey: ['worker-team-context'],
    queryFn: () =>
      apiFetch<{ team_id: string | null; team_name: string | null; supervisor_name: string | null }>(
        '/auth/me/team-context'
      ).catch(() => ({ team_id: null, team_name: null, supervisor_name: null })),
  });

  const sendHelp = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>(`/tasks/${helpTaskId}/request-assistance`, {
        method: 'POST',
        body: JSON.stringify({ message: helpMessage.trim() }),
      }),
    onSuccess: (res) => {
      setHelpFeedback(res.message);
      setHelpTaskId(null);
      setHelpMessage('');
    },
    onError: (err) => setHelpFeedback(err instanceof ApiError ? err.message : 'Request failed'),
  });

  const activeTasks = tasks.filter((t) =>
    ['assigned', 'accepted', 'in_progress', 'rejected'].includes(t.status)
  );
  const primaryTask = activeTasks[0] ?? null;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const approvedCount = responses.filter((r) => r.status === 'approved').length;
  const draftCount = responses.filter((r) => r.status === 'draft').length;
  const correctionsCount = responses.filter((r) => r.status === 'correction_requested').length;
  const completionPct = workerStats?.personal_completion_rate ?? 0;

  return (
    <MotionPage className="space-y-5 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">
            Welcome{user?.full_name ? `, ${user.full_name}` : ''} — Field Companion
          </h1>
          <p className="text-sm text-[var(--ss-text-muted)]">
            {user?.email} · Account:{' '}
            <strong className="text-[var(--ss-accent)]">
              {user?.is_active ? 'Active' : 'Pending'}
            </strong>
            {' · '}Team: <strong>{teamContext?.team_name || primaryTask?.team_name || 'Unassigned'}</strong>
            {' · '}Supervisor: <strong>{teamContext?.supervisor_name || 'Not assigned'}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <Link
            to="/worker/notifications"
            className="rounded-xl border border-[var(--ss-border)] px-3 py-1.5 font-semibold hover:border-[var(--ss-accent)]"
          >
            Notifications
          </Link>
          <span className="font-mono text-[11px] text-[var(--ss-text-muted)]">GPS:</span>
          <StatusPill
            status={gpsPerm === 'denied' ? 'permission_denied' : gpsPerm === 'granted' ? 'live' : 'stale'}
            label={gpsPerm === 'unknown' ? 'Check on Start' : gpsPerm}
          />
        </div>
      </div>

      {/* Personal Progress & Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="Active Tasks"
          value={activeTasks.length}
          icon={<Clock className="h-4 w-4" />}
          tone="amber"
        />
        <MetricCard
          label="Completed"
          value={completedCount}
          icon={<ListChecks className="h-4 w-4" />}
          tone="teal"
        />
        <MetricCard
          label="Approved Forms"
          value={approvedCount}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="teal"
        />
        <MetricCard
          label="Drafts / Corrections"
          value={`${draftCount} / ${correctionsCount}`}
          icon={<ClipboardCheck className="h-4 w-4" />}
          tone={correctionsCount > 0 ? 'coral' : 'violet'}
        />
      </div>

      {/* Personal Progress Bar */}
      <div className="ss-glass rounded-2xl p-4 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold">Personal Task Completion</span>
          <span className="font-mono font-bold text-[var(--ss-accent)]">{completionPct}%</span>
        </div>
        <div className="h-2 w-full rounded-full bg-[var(--ss-border)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--ss-accent)] transition-all duration-300"
            style={{ width: `${Math.min(100, Math.max(0, completionPct))}%` }}
          />
        </div>
      </div>

      {/* Active Task Spotlight */}
      {primaryTask ? (
        <section className="ss-glass rounded-2xl p-5 space-y-3 border-l-4 border-l-[var(--ss-accent)]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="font-mono text-[10px] uppercase tracking-widest text-[var(--ss-accent)]">
                Active Survey Task
              </span>
              <h2 className="font-display text-lg font-bold mt-0.5">{primaryTask.title}</h2>
              <p className="text-xs text-[var(--ss-text-muted)]">
                Main Campaign: {primaryTask.parent_campaign_title || primaryTask.survey_title} ·
                Survey: {primaryTask.survey_title}
              </p>
            </div>
            <StatusPill status={primaryTask.status} />
          </div>

          {primaryTask.instructions && (
            <p className="text-xs bg-[var(--ss-bg-surface-solid)] border border-[var(--ss-border)] rounded-xl p-3">
              {primaryTask.instructions}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--ss-text-muted)]">
            {primaryTask.location_name && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-[var(--ss-accent)]" />
                {primaryTask.location_name}
              </span>
            )}
            {primaryTask.deadline && (
              <span className="inline-flex items-center gap-1.5 font-mono">
                <CalendarClock className="h-3.5 w-3.5 text-[#D98A3C]" />
                Due {new Date(primaryTask.deadline).toLocaleDateString()}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => navigate(`/worker/tasks/${primaryTask.id}/conduct`)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-5 py-2.5 text-sm font-bold shadow-sm"
            >
              <Play className="h-4 w-4" />
              Start Survey
            </button>
            <button
              type="button"
              onClick={() => setHelpTaskId(helpTaskId === primaryTask.id ? null : primaryTask.id)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--ss-border-strong)] px-4 py-2.5 text-xs font-semibold"
            >
              <HelpCircle className="h-4 w-4" />
              Request Assistance
            </button>
          </div>

          {helpTaskId === primaryTask.id && (
            <div className="pt-2 flex flex-col sm:flex-row gap-2">
              <input
                value={helpMessage}
                onChange={(e) => setHelpMessage(e.target.value)}
                placeholder="Describe issue for supervisor..."
                className="flex-1 min-h-[42px] rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface-solid)] px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={!helpMessage.trim() || sendHelp.isPending}
                onClick={() => sendHelp.mutate()}
                className="min-h-[42px] rounded-xl bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] px-4 py-2 text-xs font-bold disabled:opacity-50"
              >
                Send Request
              </button>
            </div>
          )}
          {helpFeedback && <p className="text-xs text-[var(--ss-accent)] font-semibold">{helpFeedback}</p>}
        </section>
      ) : (
        <div className="ss-glass rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-bold">No Assigned Survey or Task</h2>
            <p className="text-xs text-[var(--ss-text-muted)] mt-1">
              No survey or task assigned yet. Your administrator will notify you when work is
              assigned.
            </p>
          </div>
          <Link
            to="/worker/tasks"
            className="min-h-[44px] inline-flex items-center rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-2 text-sm font-bold"
          >
            View My Tasks
          </Link>
        </div>
      )}

      {/* Consent-based Tracking Controls */}
      <WorkerTrackingBanner taskId={primaryTask?.id} />

      {/* Offline Synchronization & Quick Links */}
      <div className="ss-glass rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          {isOnline ? (
            <Wifi className="h-4 w-4 text-emerald-500" />
          ) : (
            <WifiOff className="h-4 w-4 text-[#E59E52]" />
          )}
          <span>
            <strong>{isOnline ? 'Online' : 'Offline Mode'}</strong> · Pending sync:{' '}
            <span className="font-mono font-semibold">{pendingSyncCount}</span> · Conflicts:{' '}
            <span className="font-mono font-semibold">{conflictCount}</span>
            {lastSyncedAt ? ` · Last synced: ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''}
          </span>
        </div>
        <button
          type="button"
          disabled={!isOnline || syncing}
          onClick={() => void syncNow()}
          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] px-3.5 py-2 font-bold disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          Sync Now
        </button>
      </div>

      {/* Quick Shortcuts for Mobile Ergonomics */}
      <div className="grid grid-cols-2 gap-3">
        <Link
          to="/worker/drafts"
          className="ss-glass rounded-2xl p-4 flex items-center gap-3 hover:border-[var(--ss-accent)] transition-colors"
        >
          <FileEdit className="h-5 w-5 text-[var(--ss-accent)] shrink-0" />
          <div>
            <p className="font-display font-bold text-sm">Draft Responses</p>
            <p className="text-xs text-[var(--ss-text-muted)]">{draftCount} saved drafts</p>
          </div>
        </Link>
        <Link
          to="/worker/submissions"
          className="ss-glass rounded-2xl p-4 flex items-center gap-3 hover:border-[var(--ss-accent)] transition-colors"
        >
          <ListChecks className="h-5 w-5 text-[#D98A3C] shrink-0" />
          <div>
            <p className="font-display font-bold text-sm">Submissions</p>
            <p className="text-xs text-[var(--ss-text-muted)]">{responses.length} total forms</p>
          </div>
        </Link>
      </div>
    </MotionPage>
  );
}
