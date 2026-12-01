import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ClipboardCheck, Clock, ListChecks, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '@/api/client';
import { WorkerTrackingBanner } from '@/components/WorkerTrackingBanner';
import { useOfflineSync } from '@/context/OfflineSyncContext';
import type { SurveyResponseItem, TaskSummary } from '@/types/task';

export default function WorkerOverviewPage() {
  const {
    isOnline,
    pendingCount: pendingSyncCount,
    conflictCount,
    lastSyncedAt,
    syncing,
    syncNow,
  } = useOfflineSync();
  const { data: tasks = [] } = useQuery({
    queryKey: ['worker-tasks'],
    queryFn: () => apiFetch<TaskSummary[]>('/tasks'),
  });
  const { data: responses = [] } = useQuery({
    queryKey: ['worker-responses'],
    queryFn: () => apiFetch<SurveyResponseItem[]>('/responses'),
  });

  const pendingCount = tasks.filter((t) =>
    ['assigned', 'accepted', 'in_progress'].includes(t.status)
  ).length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const approvedCount = responses.filter((r) => r.status === 'approved').length;
  const correctionsCount = responses.filter((r) => r.status === 'correction_requested').length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Field Worker Overview</h1>
        <p className="text-sm opacity-75">
          Mobile-ready summary of your assigned tasks, submissions, and quality status.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Active Tasks', String(pendingCount), <Clock key="1" className="h-5 w-5" />],
          ['Completed Tasks', String(completedCount), <ListChecks key="2" className="h-5 w-5" />],
          ['Approved Forms', String(approvedCount), <CheckCircle2 key="3" className="h-5 w-5" />],
          ['Corrections', String(correctionsCount), <ClipboardCheck key="4" className="h-5 w-5" />],
        ].map(([label, val, icon]) => (
          <div key={String(label)} className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-4">
            <div className="flex items-center justify-between text-xs text-[#F2F0E9]/70">
              <span>{label}</span>
              <span className="text-[#B9F12F]">{icon}</span>
            </div>
            <p className="mt-2 text-2xl font-bold">{val}</p>
          </div>
        ))}
      </div>

      <WorkerTrackingBanner />

      <div className="rounded-2xl border border-[#0B3048]/15 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          {isOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
          <span>
            <strong>{isOnline ? 'Online' : 'Offline Mode'}</strong> · Pending sync:{' '}
            {pendingSyncCount} · Conflicts: {conflictCount}
            {lastSyncedAt ? ` · Last synced: ${new Date(lastSyncedAt).toLocaleString()}` : ''}
          </span>
        </div>
        <button
          type="button"
          disabled={!isOnline || syncing}
          onClick={() => void syncNow()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-1.5 font-bold disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          Sync Now
        </button>
      </div>

      <div className="rounded-2xl border border-[#0B3048]/15 p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-bold">Ready to collect data?</h2>
          <p className="text-xs opacity-75">Open your assigned tasks to accept and start surveys.</p>
        </div>
        <Link
          to="/worker/tasks"
          className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-4 py-2 text-sm font-bold shrink-0"
        >
          View Tasks
        </Link>
      </div>
    </div>
  );
}
