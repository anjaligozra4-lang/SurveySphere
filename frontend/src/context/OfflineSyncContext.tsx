import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { apiFetch } from '@/api/client';
import {
  deleteLocalDraft,
  getLastSyncedAt,
  listSyncQueue,
  removeQueueItem,
  setLastSyncedAt,
  updateQueueItem,
  type OfflineSyncQueueItem,
} from '@/utils/offlineStore';

interface OfflineSyncContextValue {
  isOnline: boolean;
  pendingCount: number;
  conflictCount: number;
  lastSyncedAt: string | null;
  syncing: boolean;
  syncNow: () => Promise<void>;
  refreshQueueCounts: () => Promise<void>;
}

const OfflineSyncContext = createContext<OfflineSyncContextValue | undefined>(undefined);

export function OfflineSyncProvider({ children }: { children: ReactNode }) {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [conflictCount, setConflictCount] = useState(0);
  const [lastSyncedAt, setLastSynced] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const refreshQueueCounts = useCallback(async () => {
    const queue = await listSyncQueue();
    setPendingCount(queue.filter((q) => q.status === 'pending').length);
    setConflictCount(queue.filter((q) => q.status === 'conflict').length);
    setLastSynced(await getLastSyncedAt());
  }, []);

  const syncNow = useCallback(async () => {
    if (!navigator.onLine) return;
    const queue = await listSyncQueue();
    const pending = queue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (pending.length === 0) {
      await refreshQueueCounts();
      return;
    }

    setSyncing(true);
    try {
      const payload = {
        items: pending.map((item) => ({
          idempotency_key: item.idempotencyKey,
          task_id: item.taskId,
          survey_version_id: item.surveyVersionId,
          started_at: item.startedAt,
          submitted_at: item.submittedAt,
          duration_seconds: item.durationSeconds,
          gps_latitude: item.gpsLatitude,
          gps_longitude: item.gpsLongitude,
          gps_accuracy_meters: item.gpsAccuracyMeters,
          answers: item.answers,
        })),
      };
      const res = await apiFetch<{
        results: Array<{ idempotency_key: string; status: string; detail?: string }>;
      }>('/responses/sync-batch', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const byKey = new Map<string, OfflineSyncQueueItem>(
        pending.map((p) => [p.idempotencyKey, p])
      );
      for (const r of res.results) {
        const orig = byKey.get(r.idempotency_key);
        if (!orig) continue;
        if (r.status === 'synced' || r.status === 'already_synced') {
          await removeQueueItem(r.idempotency_key);
          await deleteLocalDraft(orig.taskId);
        } else if (r.status === 'conflict') {
          await updateQueueItem({
            ...orig,
            status: 'conflict',
            conflictReason: r.detail ?? 'Synchronization conflict',
          });
        }
      }

      const nowIso = new Date().toISOString();
      await setLastSyncedAt(nowIso);
    } catch {
      // retry on next interval or online event
    } finally {
      setSyncing(false);
      await refreshQueueCounts();
    }
  }, [refreshQueueCounts]);

  useEffect(() => {
    void refreshQueueCounts();
    const handleOnline = () => {
      setIsOnline(true);
      void syncNow();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const timer = window.setInterval(() => {
      if (navigator.onLine) void syncNow();
    }, 30_000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(timer);
    };
  }, [refreshQueueCounts, syncNow]);

  return (
    <OfflineSyncContext.Provider
      value={{
        isOnline,
        pendingCount,
        conflictCount,
        lastSyncedAt,
        syncing,
        syncNow,
        refreshQueueCounts,
      }}
    >
      {children}
    </OfflineSyncContext.Provider>
  );
}

export function useOfflineSync(): OfflineSyncContextValue {
  const ctx = useContext(OfflineSyncContext);
  if (!ctx) throw new Error('useOfflineSync must be used within OfflineSyncProvider');
  return ctx;
}
