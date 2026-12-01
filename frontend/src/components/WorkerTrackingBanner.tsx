import { useEffect, useRef, useState } from 'react';
import { MapPin, Navigation, Square } from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';

export function WorkerTrackingBanner({ taskId }: { taskId?: string }) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [lastPing, setLastPing] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const intervalRef = useRef<number | null>(null);

  const sendCurrentPosition = async (sid: string) => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await apiFetch(`/tracking/sessions/${sid}/ping`, {
            method: 'POST',
            body: JSON.stringify({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy_meters: pos.coords.accuracy,
              speed_mps: pos.coords.speed ?? null,
            }),
          });
          setLastPing(new Date().toLocaleTimeString());
        } catch {
          // ignore transient offline ping failure
        }
      },
      () => setErrorMsg('GPS permission denied or unavailable.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  useEffect(() => {
    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
    };
  }, []);

  const startTracking = async () => {
    if (!consentChecked) return;
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ id: string }>('/tracking/sessions/start', {
        method: 'POST',
        body: JSON.stringify({ task_id: taskId ?? null, consent_given: true }),
      });
      setSessionId(res.id);
      setShowConsent(false);
      void sendCurrentPosition(res.id);
      intervalRef.current = window.setInterval(() => {
        void sendCurrentPosition(res.id);
      }, 20_000);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to start tracking');
    }
  };

  const stopTracking = async () => {
    if (!sessionId) return;
    if (intervalRef.current) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    try {
      await apiFetch(`/tracking/sessions/${sessionId}/stop`, { method: 'POST' });
    } finally {
      setSessionId(null);
      setConsentChecked(false);
    }
  };

  return (
    <div className="rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-4 space-y-3 border border-[#F2F0E9]/15">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              sessionId ? 'bg-[#B9F12F] animate-pulse' : 'bg-[#F2F0E9]/40'
            }`}
          />
          <div>
            <p className="text-sm font-bold flex items-center gap-1.5">
              <Navigation className="h-4 w-4 text-[#B9F12F]" />
              {sessionId ? 'Work Location Tracking Active' : 'Location Tracking Paused'}
            </p>
            <p className="text-[11px] text-[#F2F0E9]/70">
              {sessionId
                ? `Last update: ${lastPing ?? 'Acquiring GPS...'}. Tracking pauses if browser is closed.`
                : 'Consent-based work tracking only. Never tracks outside active sessions.'}
            </p>
          </div>
        </div>

        {sessionId ? (
          <button
            type="button"
            onClick={() => void stopTracking()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3.5 py-2 text-xs font-bold"
          >
            <Square className="h-3.5 w-3.5" />
            Stop Tracking
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowConsent((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3.5 py-2 text-xs font-bold"
          >
            <MapPin className="h-3.5 w-3.5" />
            Start Work Tracking
          </button>
        )}
      </div>

      {showConsent && !sessionId && (
        <div className="rounded-xl bg-[#F2F0E9] text-[#0B3048] p-3.5 space-y-2.5 text-xs">
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#0B3048]"
            />
            <span>
              I consent to share my work GPS location during this active field session (updated
              every 20 seconds while this app remains open).
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowConsent(false)}
              className="rounded border border-[#0B3048]/25 px-3 py-1 font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!consentChecked}
              onClick={() => void startTracking()}
              className="rounded bg-[#B9F12F] text-[#0B3048] px-3 py-1 font-bold disabled:opacity-50"
            >
              Confirm & Start
            </button>
          </div>
        </div>
      )}

      {errorMsg && <p className="text-xs text-[#B9F12F]">{errorMsg}</p>}
    </div>
  );
}
