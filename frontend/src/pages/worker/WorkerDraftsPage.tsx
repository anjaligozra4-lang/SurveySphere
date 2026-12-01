import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '@/api/client';
import { useOfflineSync } from '@/context/OfflineSyncContext';
import type { SurveyResponseItem } from '@/types/task';
import {
  listLocalDrafts,
  listSyncQueue,
  type OfflineDraftRecord,
  type OfflineSyncQueueItem,
} from '@/utils/offlineStore';

export default function WorkerDraftsPage() {
  const { isOnline, syncing, syncNow, lastSyncedAt } = useOfflineSync();
  const [localDrafts, setLocalDrafts] = useState<OfflineDraftRecord[]>([]);
  const [syncQueue, setSyncQueue] = useState<OfflineSyncQueueItem[]>([]);

  const { data: serverDrafts = [], isLoading } = useQuery({
    queryKey: ['worker-drafts'],
    queryFn: () => apiFetch<SurveyResponseItem[]>('/responses?status=draft'),
    enabled: isOnline,
  });

  useEffect(() => {
    void (async () => {
      setLocalDrafts(await listLocalDrafts());
      setSyncQueue(await listSyncQueue());
    })();
  }, [syncing]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Drafts & Offline Sync Queue</h1>
          <p className="text-xs opacity-75">
            {lastSyncedAt
              ? `Last synchronized: ${new Date(lastSyncedAt).toLocaleString()}`
              : 'Local drafts and queued offline submissions sync automatically when online.'}
          </p>
        </div>
        <button
          type="button"
          disabled={!isOnline || syncing}
          onClick={() => void syncNow()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3.5 py-2 text-xs font-bold disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          Sync Pending ({syncQueue.length})
        </button>
      </div>

      {syncQueue.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase opacity-70">Pending / Conflict Sync Queue</h2>
          {syncQueue.map((item) => (
            <div
              key={item.idempotencyKey}
              className="rounded-xl border border-[#0B3048]/20 p-4 flex items-center justify-between text-xs"
            >
              <div>
                <p className="font-bold">Task {item.taskId.slice(0, 8)}…</p>
                <p className="opacity-70">
                  Queued: {new Date(item.submittedAt).toLocaleString()}
                  {item.conflictReason ? ` · Conflict: ${item.conflictReason}` : ''}
                </p>
              </div>
              <span className="rounded-full bg-[#0B3048] text-[#B9F12F] px-2.5 py-0.5 font-bold capitalize">
                {item.status}
              </span>
            </div>
          ))}
        </section>
      )}

      {localDrafts.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase opacity-70">On-Device Offline Drafts</h2>
          {localDrafts.map((d) => (
            <div
              key={d.taskId}
              className="rounded-xl border border-[#0B3048]/15 p-4 flex items-center justify-between"
            >
              <div>
                <p className="font-bold text-sm">Offline Draft (Task {d.taskId.slice(0, 8)}…)</p>
                <p className="text-xs opacity-70">
                  Updated: {new Date(d.updatedAt).toLocaleString()}
                </p>
              </div>
              <Link
                to={`/worker/tasks/${d.taskId}/conduct`}
                className="rounded-lg bg-[#0B3048] text-[#B9F12F] px-3 py-1.5 text-xs font-bold"
              >
                Resume
              </Link>
            </div>
          ))}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-xs font-bold uppercase opacity-70">Synced Server Drafts</h2>
        {isLoading ? (
          <p className="text-sm opacity-70">Loading drafts...</p>
        ) : serverDrafts.length === 0 ? (
          <div className="rounded-2xl border border-[#0B3048]/15 p-6 text-sm opacity-75">
            No server drafts saved yet.
          </div>
        ) : (
          serverDrafts.map((d) => (
            <div
              key={d.id}
              className="rounded-xl border border-[#0B3048]/15 p-4 flex items-center justify-between"
            >
              <div>
                <p className="font-bold text-sm">{d.task_title || 'Survey Draft'}</p>
                <p className="text-xs opacity-70">
                  Last saved: {new Date(d.updated_at).toLocaleString()}
                </p>
              </div>
              <Link
                to={`/worker/tasks/${d.task_id}/conduct`}
                className="rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-1.5 text-xs font-bold"
              >
                Resume
              </Link>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
