import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Compass,
  Gauge,
  MapPin,
  Navigation,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Square,
  WifiOff,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';
import { WorkerLiveMap } from '@/components/WorkerLiveMap';
import type { TaskSummary } from '@/types/task';

interface QueuedPing {
  latitude: number;
  longitude: number;
  accuracy_meters: number | null;
  speed_mps: number | null;
  heading_deg: number | null;
  recorded_at: string;
}

interface TelemetrySample extends QueuedPing {
  timestamp: string;
}

type GpsPermissionState = 'granted' | 'prompt' | 'denied' | 'unavailable';

const MIN_PING_INTERVAL_MS = 15_000;
const MAX_QUEUED_PINGS = 25;

export function WorkerTrackingBanner({ taskId }: { taskId?: string }) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string>(taskId ?? '');
  const [consentChecked, setConsentChecked] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [lastPing, setLastPing] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySample | null>(null);
  const [queuedCount, setQueuedCount] = useState(0);
  const [gpsPerm, setGpsPerm] = useState<GpsPermissionState>(() =>
    typeof navigator !== 'undefined' && navigator.geolocation ? 'prompt' : 'unavailable'
  );
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const lastSentAtRef = useRef<number>(0);
  const queueRef = useRef<QueuedPing[]>([]);

  const { data: workerTasks = [], isError: taskListError } = useQuery({
    queryKey: ['worker-tracking-tasks'],
    queryFn: () => apiFetch<TaskSummary[]>('/tasks'),
    enabled: !taskId,
  });

  const activeTasks = useMemo(
    () => workerTasks.filter((t) => t.status === 'in_progress'),
    [workerTasks]
  );

  useEffect(() => {
    if (taskId) {
      setSelectedTaskId(taskId);
    } else if (!selectedTaskId && activeTasks.length > 0) {
      setSelectedTaskId(activeTasks[0].id);
    }
  }, [taskId, activeTasks, selectedTaskId]);

  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsPerm('unavailable');
      return;
    }
    if (!navigator.permissions?.query) return;
    let active = true;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((res) => {
        if (!active) return;
        setGpsPerm(res.state as GpsPermissionState);
        res.onchange = () => {
          if (active) setGpsPerm(res.state as GpsPermissionState);
        };
      })
      .catch(() => {
        // Keep fallback state when Permissions API is unsupported
      });
    return () => {
      active = false;
    };
  }, []);

  const clearWatch = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const terminateLocalSession = useCallback(
    (notice?: string) => {
      clearWatch();
      sessionIdRef.current = null;
      setSessionId(null);
      setIsPaused(false);
      setConsentChecked(false);
      setTelemetry(null);
      setLastPing(null);
      queueRef.current = [];
      setQueuedCount(0);
      if (notice) setStatusNotice(notice);
    },
    [clearWatch]
  );

  const reportLocationStatus = useCallback(async (locationStatus: 'permission_denied' | 'unavailable') => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    try {
      await apiFetch(`/tracking/sessions/${sid}/location-status`, {
        method: 'POST',
        body: JSON.stringify({ location_status: locationStatus }),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? `Unable to report GPS status: ${err.message}`
          : 'Unable to report GPS status.',
      );
    }
  }, []);

  const { data: trackingTask } = useQuery({
    queryKey: ['tracking-session-task', taskId || selectedTaskId],
    enabled: Boolean(sessionId && (taskId || selectedTaskId)),
    queryFn: () =>
      apiFetch<TaskSummary>(`/tasks/${taskId || selectedTaskId}`),
    refetchInterval: 15_000,
    retry: false,
  });

  useEffect(() => {
    if (
      !sessionId ||
      !trackingTask ||
      !['paused', 'completed', 'cancelled', 'submitted', 'under_review'].includes(trackingTask.status)
    ) {
      return;
    }
    terminateLocalSession('Task is no longer active. Browser GPS tracking has stopped.');
  }, [sessionId, trackingTask, terminateLocalSession]);

  const sendPing = useCallback(
    async (sid: string, payload: QueuedPing, fromQueue = false): Promise<boolean> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!fromQueue) {
          queueRef.current = [...queueRef.current.slice(-(MAX_QUEUED_PINGS - 1)), payload];
          setQueuedCount(queueRef.current.length);
          setStatusNotice('Offline: GPS sample queued safely until connection returns.');
        }
        return false;
      }

      try {
        await apiFetch(`/tracking/sessions/${sid}/ping`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setLastPing(new Date().toLocaleTimeString());
        setErrorMsg(null);
        setStatusNotice(null);
        return true;
      } catch (err) {
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          terminateLocalSession(err.message);
          return false;
        }
        if (!fromQueue) {
          queueRef.current = [...queueRef.current.slice(-(MAX_QUEUED_PINGS - 1)), payload];
          setQueuedCount(queueRef.current.length);
          setStatusNotice('Connection interrupted: sample queued for retry.');
        }
        return false;
      }
    },
    [terminateLocalSession]
  );

  const flushQueue = useCallback(async () => {
    const sid = sessionIdRef.current;
    if (!sid || queueRef.current.length === 0) return;
    const pending = [...queueRef.current];
    queueRef.current = [];
    setQueuedCount(0);
    const fresh = pending.filter((sample) => {
      const age = Date.now() - Date.parse(sample.recorded_at);
      return Number.isFinite(age) && age >= -120_000 && age <= 120_000;
    });
    if (fresh.length < pending.length) {
      setStatusNotice('Older offline GPS samples were discarded; only fresh locations are transmitted.');
    }
    for (let i = 0; i < fresh.length; i += 1) {
      const ok = await sendPing(sid, fresh[i], true);
      if (!ok) {
        if (sessionIdRef.current) {
          queueRef.current = [...fresh.slice(i), ...queueRef.current].slice(
            -MAX_QUEUED_PINGS
          );
          setQueuedCount(queueRef.current.length);
        }
        break;
      }
    }
  }, [sendPing]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void flushQueue();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [flushQueue]);

  useEffect(() => {
    return () => {
      clearWatch();
    };
  }, [clearWatch]);

  const startWatch = useCallback(
    (sid: string) => {
      if (!navigator.geolocation) {
        setGpsPerm('unavailable');
        setErrorMsg('Browser geolocation is unavailable on this device.');
        void reportLocationStatus('unavailable');
        return;
      }
      clearWatch();
      lastSentAtRef.current = 0;

      const handlePosition = (pos: GeolocationPosition) => {
        setGpsPerm('granted');
        const sample: TelemetrySample = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy_meters:
            typeof pos.coords.accuracy === 'number' ? pos.coords.accuracy : null,
          speed_mps: typeof pos.coords.speed === 'number' ? pos.coords.speed : null,
          heading_deg:
            typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)
              ? pos.coords.heading
              : null,
          timestamp: new Date().toLocaleTimeString(),
          recorded_at: new Date().toISOString(),
        };
        setTelemetry(sample);
        setErrorMsg(null);

        const now = Date.now();
        if (now - lastSentAtRef.current >= MIN_PING_INTERVAL_MS) {
          lastSentAtRef.current = now;
          void sendPing(sid, {
            latitude: sample.latitude,
            longitude: sample.longitude,
            accuracy_meters: sample.accuracy_meters ?? 0,
            speed_mps: sample.speed_mps,
            heading_deg: sample.heading_deg,
            recorded_at: sample.recorded_at,
          });
        }
      };

      const handleGeoError = (geoErr: GeolocationPositionError) => {
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGpsPerm('denied');
          setErrorMsg(
            'Location permission denied. Enable browser GPS access to transmit live work coordinates.'
          );
        } else if (geoErr.code === geoErr.TIMEOUT) {
          setErrorMsg('GPS lock timed out. Waiting for next hardware position fix.');
        } else {
          setErrorMsg('Unable to acquire device GPS signal right now.');
          void reportLocationStatus('unavailable');
        }
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          void reportLocationStatus('permission_denied');
        }
      };

      if (typeof navigator.geolocation.getCurrentPosition === 'function') {
        navigator.geolocation.getCurrentPosition(
          handlePosition,
          (geoErr) => {
            if (geoErr.code === geoErr.TIMEOUT) {
              navigator.geolocation.getCurrentPosition(
                handlePosition,
                handleGeoError,
                {
                  enableHighAccuracy: false,
                  maximumAge: 30_000,
                  timeout: 10_000,
                }
              );
            } else {
              handleGeoError(geoErr);
            }
          },
          {
            enableHighAccuracy: true,
            maximumAge: 10_000,
            timeout: 8_000,
          }
        );
      }

      watchIdRef.current = navigator.geolocation.watchPosition(
        handlePosition,
        handleGeoError,
        {
          enableHighAccuracy: true,
          maximumAge: 10_000,
          timeout: 15_000,
        }
      );
    },
    [clearWatch, reportLocationStatus, sendPing]
  );

  const startTracking = async () => {
    if (!consentChecked) return;
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      const targetTaskId = (taskId || selectedTaskId).trim() || null;
      if (!targetTaskId) {
        setErrorMsg('Start an assigned task before enabling location tracking.');
        return;
      }
      const res = await apiFetch<{ id: string }>('/tracking/sessions/start', {
        method: 'POST',
        body: JSON.stringify({ task_id: targetTaskId, consent_given: true }),
      });
      sessionIdRef.current = res.id;
      setSessionId(res.id);
      setIsPaused(false);
      setShowConsent(false);
      startWatch(res.id);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to start tracking session.');
    }
  };

  const stopTracking = async () => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    clearWatch();
    try {
      await apiFetch(`/tracking/sessions/${sid}/stop`, { method: 'POST' });
      terminateLocalSession('Tracking session ended cleanly.');
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 400)) {
        terminateLocalSession('Tracking session was already closed on the server.');
      } else {
        setErrorMsg(
          err instanceof ApiError
            ? `Failed to stop tracking session: ${err.message}`
            : 'Failed to stop tracking session. Please retry.'
        );
      }
    }
  };

  const pauseTracking = async () => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    clearWatch();
    queueRef.current = [];
    setQueuedCount(0);
    setIsPaused(true);
    setStatusNotice('Tracking paused by field worker. No GPS updates are sent while paused.');
    try {
      await apiFetch(`/tracking/sessions/${sid}/pause`, { method: 'POST' });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? `Tracking stopped locally, but the server could not confirm the pause: ${err.message}`
          : 'Tracking stopped locally, but the server could not confirm the pause.',
      );
    }
  };

  const resumeTracking = async () => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    try {
      await apiFetch(`/tracking/sessions/${sid}/resume`, { method: 'POST' });
      setIsPaused(false);
      setStatusNotice(null);
      setErrorMsg(null);
      startWatch(sid);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Unable to resume tracking session.',
      );
    }
  };

  const permissionBadgeClass =
    gpsPerm === 'granted'
      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
      : gpsPerm === 'denied' || gpsPerm === 'unavailable'
        ? 'bg-[#E06E5B]/20 text-[#FAF7F2] border-[#E06E5B]/45'
        : 'bg-amber-500/20 text-amber-200 border-amber-400/30';

  return (
    <div className="rounded-2xl bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] p-4 sm:p-5 space-y-3 border border-[var(--ss-border-nav)] shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
              sessionId ? 'bg-[var(--ss-accent)] animate-pulse' : 'bg-white/40'
            }`}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold flex items-center gap-1.5">
                <Navigation className="h-4 w-4 text-[var(--ss-accent)] shrink-0" />
                <span>
                  {sessionId
                    ? isPaused
                      ? 'Work Location Tracking Paused'
                      : gpsPerm === 'denied' || gpsPerm === 'unavailable'
                        ? 'Work Session Active · Location Unavailable'
                        : 'Work Location Tracking Active'
                    : 'Location Tracking Paused'}
                </span>
              </p>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${permissionBadgeClass}`}
              >
                <Radio className="h-3 w-3" />
                GPS: {gpsPerm}
              </span>
              {!isOnline && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                  <WifiOff className="h-3 w-3" />
                  Offline Queue ({queuedCount})
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--ss-text-on-nav-muted)]">
              {sessionId
                ? `Last sync: ${lastPing ?? 'Acquiring initial GPS fix...'} · Browser foreground watch active (pauses when tab/browser closes).`
                : 'Explicit opt-in session tracking only. Never records location without active consent or after task completion.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {sessionId ? (
            <>
              {isPaused ? (
                <button
                  type="button"
                  onClick={() => void resumeTracking()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 px-3 py-2 text-xs font-bold hover:bg-white/10"
                >
                  <Play className="h-3.5 w-3.5" />
                  Resume
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void pauseTracking()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 px-3 py-2 text-xs font-bold hover:bg-white/10"
                >
                  <Pause className="h-3.5 w-3.5" />
                  Pause
                </button>
              )}
              <button
                type="button"
                onClick={() => void stopTracking()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-3.5 py-2 text-xs font-bold shadow-sm hover:opacity-95"
              >
                <Square className="h-3.5 w-3.5" />
                Stop Tracking
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowConsent((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-3.5 py-2 text-xs font-bold shadow-sm hover:opacity-95"
            >
              <MapPin className="h-3.5 w-3.5" />
              Start Work Tracking
            </button>
          )}
        </div>
      </div>

      {sessionId && (
        <div className="space-y-3" data-testid="worker-tracking-active-section">
          {telemetry ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-xl bg-white/5 border border-white/10 p-2.5 text-[11px] font-mono">
                <div className="truncate">
                  <span className="block text-[10px] font-sans uppercase tracking-wider text-white/60">
                    Latitude
                  </span>
                  <span>{telemetry.latitude.toFixed(5)}</span>
                </div>
                <div className="truncate">
                  <span className="block text-[10px] font-sans uppercase tracking-wider text-white/60">
                    Longitude
                  </span>
                  <span>{telemetry.longitude.toFixed(5)}</span>
                </div>
                <div>
                  <span className="block text-[10px] font-sans uppercase tracking-wider text-white/60">
                    Accuracy
                  </span>
                  <span>
                    {telemetry.accuracy_meters != null
                      ? `±${Math.round(telemetry.accuracy_meters)} m`
                      : 'N/A'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Gauge className="h-3.5 w-3.5 text-[var(--ss-accent)] shrink-0" />
                  <div>
                    <span className="block text-[10px] font-sans uppercase tracking-wider text-white/60">
                      Speed
                    </span>
                    <span>
                      {telemetry.speed_mps != null
                        ? `${(telemetry.speed_mps * 3.6).toFixed(1)} km/h`
                        : 'Stationary'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 col-span-2 sm:col-span-1">
                  <Compass className="h-3.5 w-3.5 text-[var(--ss-accent)] shrink-0" />
                  <div>
                    <span className="block text-[10px] font-sans uppercase tracking-wider text-white/60">
                      Last Sync
                    </span>
                    <span>{lastPing ?? telemetry.timestamp}</span>
                  </div>
                </div>
              </div>

              <WorkerLiveMap
                latitude={telemetry.latitude}
                longitude={telemetry.longitude}
                accuracyMeters={telemetry.accuracy_meters}
                speedMps={telemetry.speed_mps}
                lastSync={lastPing ?? telemetry.timestamp}
              />
            </>
          ) : (
            <div
              data-testid="worker-map-waiting"
              className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-3 text-xs text-white/80 flex items-center gap-2"
            >
              <MapPin className="h-4 w-4 text-[var(--ss-accent)] shrink-0" />
              <span>
                {gpsPerm === 'denied'
                  ? 'GPS permission denied. Grant browser location access to render your live position on the map.'
                  : 'Waiting for real device GPS fix before rendering your live position marker...'}
              </span>
            </div>
          )}
        </div>
      )}

      {showConsent && !sessionId && (
        <div className="rounded-xl bg-[var(--ss-bg-page)] text-[var(--ss-text-primary)] border border-[var(--ss-border)] p-4 space-y-3 text-xs">
          {!taskId && taskListError && (
            <p className="text-[11px] text-[#E06E5B]">
              Could not load your active tasks. Refresh the page before starting location tracking.
            </p>
          )}
          {!taskId && activeTasks.length > 0 && (
            <div>
              <label
                htmlFor="tracking-task-select"
                className="block font-semibold uppercase tracking-wide text-[11px] text-[var(--ss-text-muted)] mb-1"
              >
                Link Active Task
              </label>
              <select
                id="tracking-task-select"
                value={selectedTaskId}
                onChange={(e) => setSelectedTaskId(e.target.value)}
                className="w-full rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] px-3 py-2 text-xs text-[var(--ss-text-primary)]"
              >
                {activeTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.status})
                  </option>
                ))}
              </select>
            </div>
          )}
          {!taskId && !taskListError && activeTasks.length === 0 && (
            <p className="text-[11px] text-[var(--ss-text-muted)]">
              Start an assigned task before location tracking can begin.
            </p>
          )}

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-[var(--ss-accent)]"
            />
            <span className="leading-relaxed">
              <strong className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--ss-accent)]" />
                Explicit Tracking Consent:
              </strong>{' '}
              I consent to share my browser GPS coordinates, accuracy, speed, and heading while
              this session is active. Tracking updates every 15s while this tab remains open and
              automatically stops when I click Stop or when the linked task finishes.
            </span>
          </label>

          <p className="text-[11px] text-[var(--ss-text-muted)] flex items-start gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-500" />
            Browser limitation: web geolocation stops if you close this tab or lock the browser in
            background. Native OS background tracking is not active.
          </p>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowConsent(false)}
              className="rounded-lg border border-[var(--ss-border)] px-3.5 py-1.5 font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                !consentChecked ||
                (!taskId && (!selectedTaskId || activeTasks.length === 0))
              }
              onClick={() => void startTracking()}
              className="rounded-lg bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-3.5 py-1.5 font-bold disabled:opacity-50"
            >
              Confirm & Start Tracking
            </button>
          </div>
        </div>
      )}

      {statusNotice && (
        <p className="text-xs text-amber-200 flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {statusNotice}
        </p>
      )}
      {errorMsg && (
        <p className="text-xs text-[#E06E5B] flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {errorMsg}
        </p>
      )}
    </div>
  );
}
