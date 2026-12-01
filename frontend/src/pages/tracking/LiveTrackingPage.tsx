import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import L from 'leaflet';
import { AlertTriangle, History, MapPin, RefreshCw } from 'lucide-react';
import { apiFetch, getAccessToken } from '@/api/client';

interface LiveWorkerSession {
  id: string;
  worker_id: string;
  worker_name: string;
  task_id: string | null;
  task_title: string | null;
  status: string;
  started_at: string;
  latest_latitude: number | null;
  latest_longitude: number | null;
  latest_accuracy_meters: number | null;
  last_updated_at: string | null;
  outside_geofence: boolean;
}

interface LocationHistoryPoint {
  latitude: number;
  longitude: number;
  accuracy_meters: number;
  recorded_at: string;
}

export default function LiveTrackingPage() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);

  const [teamFilter, setTeamFilter] = useState('');
  const [activeOnly, setActiveOnly] = useState(false);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const { data: teams = [] } = useQuery({
    queryKey: ['teams-map-filter'],
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/teams'),
  });

  const {
    data: sessions = [],
    refetch,
    isLoading,
  } = useQuery({
    queryKey: ['tracking-live', teamFilter, activeOnly],
    queryFn: () => {
      const params = new URLSearchParams();
      if (teamFilter) params.set('team_id', teamFilter);
      if (activeOnly) params.set('active_only', 'true');
      return apiFetch<LiveWorkerSession[]>(`/tracking/live?${params.toString()}`);
    },
    refetchInterval: 20_000,
  });

  const { data: history = [] } = useQuery({
    queryKey: ['worker-location-history', selectedWorkerId],
    enabled: Boolean(selectedWorkerId),
    queryFn: () =>
      apiFetch<LocationHistoryPoint[]>(`/tracking/workers/${selectedWorkerId}/history`),
  });

  // WebSocket live updates with automatic reconnection
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;

    const connect = () => {
      const token = getAccessToken();
      if (!token || unmounted) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws/tracking?token=${encodeURIComponent(token)}`);
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = () => {
        void refetch();
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!unmounted) {
          reconnectTimer = window.setTimeout(connect, 4000);
        }
      };
    };

    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [refetch]);

  // Initialize Leaflet Map
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current).setView([20.5937, 78.9629], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    markersRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current = null;
    };
  }, []);

  // Update markers on sessions change
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    const coords: [number, number][] = [];
    for (const s of sessions) {
      if (s.latest_latitude == null || s.latest_longitude == null) continue;
      coords.push([s.latest_latitude, s.latest_longitude]);
      const marker = L.circleMarker([s.latest_latitude, s.latest_longitude], {
        radius: 9,
        color: '#0B3048',
        weight: 3,
        fillColor: s.status === 'active' ? '#B9F12F' : '#F2F0E9',
        fillOpacity: 0.95,
      });
      marker.bindPopup(
        `<strong>${s.worker_name}</strong><br/>Status: ${s.status}<br/>Task: ${
          s.task_title || 'Unlinked'
        }${s.outside_geofence ? '<br/><b>Outside Survey Zone</b>' : ''}`
      );
      marker.addTo(layer);
    }

    if (coords.length > 0) {
      map.fitBounds(coords, { padding: [40, 40], maxZoom: 14 });
    }
  }, [sessions]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Live Workforce Tracking</h1>
          <p className="text-sm opacity-75">
            Consent-based field work tracking with geofence monitoring.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[#0B3048] text-[#F2F0E9] px-3 py-1 text-xs font-semibold flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${wsConnected ? 'bg-[#B9F12F]' : 'bg-[#F2F0E9]/40'}`}
            />
            {wsConnected ? 'Live Stream Connected' : 'Reconnecting...'}
          </span>
          <select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="rounded-lg border border-[#0B3048]/20 bg-white px-3 py-1.5 text-xs text-[#0B3048]"
          >
            <option value="">All Authorized Teams</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <input
              type="checkbox"
              checked={activeOnly}
              onChange={(e) => setActiveOnly(e.target.checked)}
            />
            Active only
          </label>
          <button
            type="button"
            onClick={() => void refetch()}
            className="p-2 rounded-lg border border-[#0B3048]/20"
            aria-label="Refresh map"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 rounded-2xl overflow-hidden border border-[#0B3048]/20 h-[460px] bg-[#F2F0E9]">
          <div ref={mapContainerRef} className="w-full h-full" />
        </div>

        <div className="lg:col-span-4 space-y-3 max-h-[460px] overflow-y-auto">
          {isLoading ? (
            <p className="text-sm opacity-70">Loading tracking sessions...</p>
          ) : sessions.length === 0 ? (
            <div className="rounded-2xl border border-[#0B3048]/15 p-5 text-sm opacity-75">
              No tracking sessions recorded yet.
            </div>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-[#0B3048]/15 p-3.5 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">{s.worker_name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-bold capitalize ${
                      s.status === 'active'
                        ? 'bg-[#B9F12F] text-[#0B3048]'
                        : 'bg-[#0B3048]/15'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
                <p className="opacity-75">Task: {s.task_title || 'General Field Session'}</p>
                {s.latest_latitude != null && (
                  <p className="opacity-75 flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {s.latest_latitude.toFixed(4)}, {s.latest_longitude?.toFixed(4)}
                  </p>
                )}
                {s.outside_geofence && (
                  <p className="inline-flex items-center gap-1 rounded bg-[#0B3048] text-[#B9F12F] px-2 py-0.5 font-bold">
                    <AlertTriangle className="h-3 w-3" />
                    Outside Assigned Area
                  </p>
                )}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedWorkerId(s.worker_id)}
                    className="inline-flex items-center gap-1 underline font-semibold"
                  >
                    <History className="h-3.5 w-3.5" />
                    View Location History
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {selectedWorkerId && (
        <section className="rounded-2xl border border-[#0B3048]/15 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-sm">Authorized Location History</h2>
            <button
              type="button"
              onClick={() => setSelectedWorkerId(null)}
              className="text-xs underline"
            >
              Close
            </button>
          </div>
          {history.length === 0 ? (
            <p className="text-xs opacity-70">No GPS points recorded for this worker.</p>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
              {history.slice(0, 12).map((pt, idx) => (
                <div key={idx} className="rounded-lg border border-[#0B3048]/10 p-2.5">
                  <div className="font-semibold">
                    {pt.latitude.toFixed(5)}, {pt.longitude.toFixed(5)}
                  </div>
                  <div className="opacity-70">
                    ±{Math.round(pt.accuracy_meters)}m · {new Date(pt.recorded_at).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
