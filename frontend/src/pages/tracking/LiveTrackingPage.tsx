import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import L from 'leaflet';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Compass,
  Crosshair,
  Flame,
  Gauge,
  History,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiFetch, ApiError, getAccessToken, getTrackingWsUrl } from '@/api/client';
import {
  EmptyState,
  ErrorBanner,
  MetricCard,
  MotionPage,
  StatusPill,
} from '@/components/ui/Primitives';
import { useTheme } from '@/context/ThemeContext';
import type { SurveySummary } from '@/types/survey';
import type { UserSummary } from '@/types/auth';

type LocationStatus =
  | 'live'
  | 'stale'
  | 'last_known'
  | 'unavailable'
  | 'permission_denied'
  | 'task_completed';
type BaseLayerKey = 'osm' | 'carto_light' | 'carto_dark';

interface LiveWorkerSession {
  id: string;
  worker_id: string;
  worker_name: string;
  worker_email: string | null;
  team_name: string | null;
  task_id: string | null;
  task_title: string | null;
  task_status: string | null;
  survey_id?: string | null;
  survey_title?: string | null;
  parent_campaign_id?: string | null;
  parent_campaign_title?: string | null;
  area_name: string | null;
  district: string | null;
  constituency?: string | null;
  state: string | null;
  status: string;
  location_status: LocationStatus;
  consent_given: boolean;
  consent_timestamp: string | null;
  started_at: string;
  ended_at: string | null;
  latest_latitude: number | null;
  latest_longitude: number | null;
  latest_accuracy_meters: number | null;
  latest_speed_mps: number | null;
  latest_heading_deg: number | null;
  last_updated_at: string | null;
  outside_geofence: boolean;
  completed_surveys_count: number;
  active_tasks_count: number;
}

interface LocationHistoryPoint {
  latitude: number;
  longitude: number;
  accuracy_meters: number;
  speed_mps?: number | null;
  heading_deg?: number | null;
  recorded_at: string;
}

interface GeofenceEventOut {
  id: string;
  worker_id: string;
  location_id: string;
  event_type: string;
  distance_meters: number;
  recorded_at: string;
}

interface HeatmapPointOut {
  latitude: number;
  longitude: number;
  status: string;
  risk_level: string | null;
}

interface DistrictGeoInfo {
  name: string;
  latitude: number;
  longitude: number;
  constituencies: string[];
}

interface StateGeographyCatalog {
  state: string;
  center_latitude: number;
  center_longitude: number;
  districts: DistrictGeoInfo[];
}

interface SurveyAreaOut {
  id: string;
  survey_id: string;
  survey_title: string;
  name: string;
  area_name: string | null;
  state: string;
  district: string | null;
  constituency: string | null;
  village: string | null;
  ward: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  radius_meters: number;
  boundary_geojson: Record<string, unknown> | null;
  accuracy_threshold_meters: number;
  assigned_team_id: string | null;
  assigned_team_name: string | null;
  assigned_worker_id: string | null;
  assigned_worker_name: string | null;
  is_active: boolean;
  total_tasks: number;
  completed_tasks: number;
  submitted_responses: number;
}

interface AnimEntry {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  startedAt: number;
}

const LOCATION_STATUS_LABELS: Record<LocationStatus, string> = {
  live: 'Live GPS',
  stale: 'Location Stale (>90s)',
  last_known: 'Last Known',
  unavailable: 'Location Unavailable',
  permission_denied: 'GPS Permission Denied',
  task_completed: 'Task Completed',
};

const TILE_CONFIG: Record<BaseLayerKey, { label: string; url: string; attribution: string }> = {
  osm: {
    label: 'OSM Standard',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  carto_light: {
    label: 'Positron Light',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
  },
  carto_dark: {
    label: 'Dark Matter',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
  },
};

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export default function LiveTrackingPage() {
  const { theme } = useTheme();
  const queryClient = useQueryClient();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const zonesLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const heatmapLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const drawingLayerRef = useRef<L.LayerGroup | null>(null);
  const workerMarkersRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const animStateRef = useRef<Map<string, AnimEntry>>(new Map());
  const rafRef = useRef<number | null>(null);
  const initialFitDoneRef = useRef(false);

  const [tab, setTab] = useState<'map' | 'areas' | 'events'>('map');
  const [searchQuery, setSearchQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [campaignFilter, setCampaignFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [taskFilter, setTaskFilter] = useState('');
  const [sessionDateFrom, setSessionDateFrom] = useState('');
  const [sessionDateTo, setSessionDateTo] = useState('');
  const [selectedSession, setSelectedSession] = useState<LiveWorkerSession | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsAttempt, setWsAttempt] = useState(0);
  const [mapZoom, setMapZoom] = useState(8);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [clusterEnabled, setClusterEnabled] = useState(true);
  const [manualLayer, setManualLayer] = useState<BaseLayerKey | null>(null);

  const activeLayerKey: BaseLayerKey =
    manualLayer ?? (theme === 'dark' ? 'carto_dark' : 'osm');

  // Area & Zone creation form state
  const [showAreaForm, setShowAreaForm] = useState(false);
  const [isDrawingBoundary, setIsDrawingBoundary] = useState(false);
  const [boundaryPoints, setBoundaryPoints] = useState<Array<[number, number]>>([]);
  const [areaSurveyId, setAreaSurveyId] = useState('');
  const [areaTitle, setAreaTitle] = useState('');
  const [areaState, setAreaState] = useState('Punjab');
  const [areaDistrict, setAreaDistrict] = useState('Ludhiana');
  const [areaConstituency, setAreaConstituency] = useState('');
  const [areaVillage, setAreaVillage] = useState('');
  const [areaWard, setAreaWard] = useState('');
  const [areaLat, setAreaLat] = useState('30.9010');
  const [areaLng, setAreaLng] = useState('75.8573');
  const [areaRadius, setAreaRadius] = useState('1000');
  const [areaAccuracyThreshold, setAreaAccuracyThreshold] = useState('100');
  const [areaBoundaryJson, setAreaBoundaryJson] = useState('');
  const [areaTeamId, setAreaTeamId] = useState('');
  const [areaWorkerId, setAreaWorkerId] = useState('');
  const [areaMsg, setAreaMsg] = useState<string | null>(null);
  const [areaErr, setAreaErr] = useState<string | null>(null);

  const { data: catalog = [] } = useQuery({
    queryKey: ['geo-catalog'],
    queryFn: () => apiFetch<StateGeographyCatalog[]>('/tracking/geography/catalog'),
  });

  const { data: teams = [] } = useQuery({
    queryKey: ['teams-map-filter'],
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/teams'),
  });

  const { data: surveys = [] } = useQuery({
    queryKey: ['surveys-for-areas'],
    queryFn: () => apiFetch<SurveySummary[]>('/surveys'),
  });

  const { data: workersList } = useQuery({
    queryKey: ['workers-for-areas'],
    queryFn: () =>
      apiFetch<{ items: UserSummary[] }>('/users?role=field_worker&is_active=true&limit=200').catch(
        () => ({ items: [] })
      ),
  });

  const { data: areas = [] } = useQuery({
    queryKey: ['tracking-areas', districtFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (districtFilter) params.set('district', districtFilter);
      return apiFetch<SurveyAreaOut[]>(`/tracking/areas?${params.toString()}`);
    },
  });

  const {
    data: sessions = [],
    refetch,
    isLoading,
    error: sessionsError,
  } = useQuery({
    queryKey: ['tracking-live', teamFilter, districtFilter, areaFilter, campaignFilter, searchQuery],
    queryFn: () => {
      const params = new URLSearchParams();
      if (teamFilter) params.set('team_id', teamFilter);
      if (districtFilter) params.set('district', districtFilter);
      if (areaFilter) params.set('area_id', areaFilter);
      if (campaignFilter) params.set('survey_id', campaignFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      return apiFetch<LiveWorkerSession[]>(`/tracking/live?${params.toString()}`);
    },
    refetchInterval: wsConnected ? 30_000 : 15_000,
  });

  const { data: geofenceEvents = [] } = useQuery({
    queryKey: ['tracking-geofence-events'],
    queryFn: () => apiFetch<GeofenceEventOut[]>('/tracking/geofence-events').catch(() => []),
  });

  const { data: heatmapPoints = [] } = useQuery({
    queryKey: ['tracking-heatmap'],
    enabled: showHeatmap,
    queryFn: () => apiFetch<HeatmapPointOut[]>('/tracking/heatmap').catch(() => []),
  });

  const filteredSessions = useMemo(() => {
    const from = sessionDateFrom ? Date.parse(`${sessionDateFrom}T00:00:00`) : null;
    const to = sessionDateTo ? Date.parse(`${sessionDateTo}T23:59:59.999`) : null;
    return sessions.filter((session) => {
      if (!session.consent_given) return false;
      if (statusFilter && session.location_status !== statusFilter) return false;
      if (taskFilter && session.task_id !== taskFilter) return false;
      const started = Date.parse(session.started_at);
      if (from !== null && started < from) return false;
      if (to !== null && started > to) return false;
      return true;
    });
  }, [sessions, statusFilter, taskFilter, sessionDateFrom, sessionDateTo]);

  const sessionTaskOptions = Array.from(
    new Map(
      sessions
        .filter((session) => session.task_id && session.task_title)
        .map((session) => [session.task_id as string, session.task_title as string]),
    ),
    ([id, title]) => ({ id, title }),
  );

  useEffect(() => {
    if (!selectedSession) return;
    const latest = sessions.find((s) => s.id === selectedSession.id);
    if (latest) setSelectedSession(latest);
  }, [sessions, selectedSession]);

  const { data: history = [] } = useQuery({
    queryKey: ['worker-location-history', selectedSession?.worker_id],
    enabled: Boolean(selectedSession?.worker_id),
    queryFn: () =>
      apiFetch<LocationHistoryPoint[]>(`/tracking/workers/${selectedSession?.worker_id}/history`),
  });

  const selectedStateCatalog = useMemo(
    () => catalog.find((s) => s.state === areaState) ?? catalog[0],
    [catalog, areaState]
  );

  const selectedDistrictInfo = useMemo(
    () => selectedStateCatalog?.districts.find((d) => d.name === areaDistrict),
    [selectedStateCatalog, areaDistrict]
  );

  // WebSocket live stream with exponential backoff reconnect & instant cache patch
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;
    let backoffMs = 2000;

    const connect = () => {
      const token = getAccessToken();
      if (!token || unmounted) return;
      ws = new WebSocket(getTrackingWsUrl(), ['surveysphere', `bearer.${token}`]);
      ws.onopen = () => {
        backoffMs = 2000;
        setWsConnected(true);
        setWsAttempt(0);
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as {
            type?: string;
            session_id?: string;
            latitude?: number;
            longitude?: number;
            accuracy_meters?: number | null;
            speed_mps?: number | null;
            heading_deg?: number | null;
            location_status?: LocationStatus;
            outside_geofence?: boolean;
            recorded_at?: string;
          };
          if (msg.type === 'location_update' && msg.session_id && msg.latitude != null && msg.longitude != null) {
            let foundInCache = false;
            queryClient.setQueryData<LiveWorkerSession[]>(
              ['tracking-live', teamFilter, districtFilter, areaFilter, campaignFilter, searchQuery],
              (prev) => {
                if (!prev) return prev;
                foundInCache = prev.some((item) => item.id === msg.session_id);
                if (!foundInCache) return prev;
                return prev.map((item) =>
                  item.id === msg.session_id
                    ? {
                        ...item,
                        latest_latitude: msg.latitude ?? item.latest_latitude,
                        latest_longitude: msg.longitude ?? item.latest_longitude,
                        latest_accuracy_meters:
                          msg.accuracy_meters ?? item.latest_accuracy_meters,
                        latest_speed_mps: msg.speed_mps ?? item.latest_speed_mps,
                        latest_heading_deg: msg.heading_deg ?? item.latest_heading_deg,
                        location_status: msg.location_status ?? 'live',
                        outside_geofence:
                          msg.outside_geofence ?? item.outside_geofence,
                        last_updated_at: msg.recorded_at ?? new Date().toISOString(),
                      }
                    : item
                );
              }
            );
            if (!foundInCache) {
              void refetch();
            }
          } else {
            void refetch();
          }
        } catch {
          void refetch();
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!unmounted) {
          setWsAttempt((n) => n + 1);
          const delay = backoffMs;
          backoffMs = Math.min(backoffMs * 2, 30_000);
          reconnectTimer = window.setTimeout(connect, delay);
        }
      };
    };

    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [areaFilter, campaignFilter, districtFilter, queryClient, refetch, searchQuery, teamFilter]);

  // Initialize Leaflet Map cleanly once per map tab mount
  useEffect(() => {
    if (tab !== 'map' || !mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, { zoomControl: true }).setView(
      [31.1471, 75.3412],
      8
    );
    const tileCfg = TILE_CONFIG[activeLayerKey];
    tileLayerRef.current = L.tileLayer(tileCfg.url, {
      attribution: tileCfg.attribution,
    }).addTo(map);
    zonesLayerRef.current = L.layerGroup().addTo(map);
    heatmapLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    drawingLayerRef.current = L.layerGroup().addTo(map);

    map.on('zoomend', () => setMapZoom(map.getZoom()));
    mapRef.current = map;
    initialFitDoneRef.current = false;

    const currentWorkerMarkers = workerMarkersRef.current;
    const currentAnimState = animStateRef.current;

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      currentWorkerMarkers.clear();
      currentAnimState.clear();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      zonesLayerRef.current = null;
      heatmapLayerRef.current = null;
      routeLayerRef.current = null;
      markersLayerRef.current = null;
      drawingLayerRef.current = null;
    };
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map || tab !== 'map' || !isDrawingBoundary) return;
    map.getContainer().style.cursor = 'crosshair';
    const addBoundaryPoint = (event: L.LeafletMouseEvent) => {
      setBoundaryPoints((points) => [...points, [event.latlng.lat, event.latlng.lng]]);
    };
    map.on('click', addBoundaryPoint);
    return () => {
      map.off('click', addBoundaryPoint);
      map.getContainer().style.cursor = '';
    };
  }, [isDrawingBoundary, tab]);

  useEffect(() => {
    const layer = drawingLayerRef.current;
    if (!layer || tab !== 'map') return;
    layer.clearLayers();
    if (boundaryPoints.length === 0) return;
    boundaryPoints.forEach(([lat, lng], index) => {
      L.circleMarker([lat, lng], { radius: 5, color: '#0B3048', fillColor: '#B9F12F', fillOpacity: 1 })
        .bindTooltip(`Boundary point ${index + 1}`)
        .addTo(layer);
    });
    if (boundaryPoints.length >= 2) {
      const positions = boundaryPoints.map(([lat, lng]) => [lat, lng] as [number, number]);
      if (boundaryPoints.length >= 3) positions.push(positions[0]);
      L.polyline(positions, { color: '#F59E0B', weight: 3, dashArray: '5 4' }).addTo(layer);
    }
  }, [boundaryPoints, tab]);

  // Swap tile layer cleanly when base layer or theme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || tab !== 'map') return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = TILE_CONFIG[activeLayerKey];
    tileLayerRef.current = L.tileLayer(cfg.url, { attribution: cfg.attribution }).addTo(map);
  }, [activeLayerKey, tab]);

  // Invalidate size on fullscreen toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const id = window.setTimeout(() => map.invalidateSize(), 180);
    return () => window.clearTimeout(id);
  }, [isFullscreen]);

  // Render Survey Zones (Circle + GeoJSON Polygon)
  useEffect(() => {
    const map = mapRef.current;
    const zonesLayer = zonesLayerRef.current;
    if (!map || !zonesLayer || tab !== 'map') return;
    zonesLayer.clearLayers();

    const zoneStroke = theme === 'dark' ? '#14B8A6' : '#0F766E';
    const zoneFill = theme === 'dark' ? '#2DD4BF' : '#14B8A6';
    const bounds: [number, number][] = [];

    for (const area of areas) {
      if (!area.is_active) continue;
      bounds.push([area.latitude, area.longitude]);
      const popupHtml =
        `<strong>${area.area_name || area.name}</strong><br/>` +
        `${area.district ? `${area.district}, ` : ''}${area.state}<br/>` +
        `Survey: ${area.survey_title}<br/>` +
        `Progress: ${area.completed_tasks}/${area.total_tasks} tasks (${area.submitted_responses} responses)<br/>` +
        `Geofence: ${area.boundary_geojson ? 'Polygon boundary' : `${area.radius_meters}m radius`} · Max GPS accuracy ≤${area.accuracy_threshold_meters}m`;

      if (area.boundary_geojson) {
        const poly = L.geoJSON(area.boundary_geojson as unknown as GeoJSON.GeoJsonObject, {
          style: {
            color: zoneStroke,
            weight: 2,
            dashArray: '6 4',
            fillColor: zoneFill,
            fillOpacity: 0.14,
          },
        });
        poly.bindPopup(popupHtml);
        poly.addTo(zonesLayer);
      } else {
        const circle = L.circle([area.latitude, area.longitude], {
          radius: area.radius_meters,
          color: zoneStroke,
          weight: 2,
          dashArray: '5 5',
          fillColor: zoneFill,
          fillOpacity: 0.12,
        });
        circle.bindPopup(popupHtml);
        circle.addTo(zonesLayer);
      }
    }

    if (!initialFitDoneRef.current && bounds.length > 0) {
      map.fitBounds(bounds, { padding: [45, 45], maxZoom: 12 });
      initialFitDoneRef.current = true;
    }
  }, [areas, theme, tab]);

  // Render Geographic Response Heatmap Overlay
  useEffect(() => {
    const heatLayer = heatmapLayerRef.current;
    if (!heatLayer || tab !== 'map') return;
    heatLayer.clearLayers();
    if (!showHeatmap) return;

    for (const pt of heatmapPoints) {
      const isRisk = pt.risk_level === 'high' || pt.status === 'flagged';
      const isApproved = pt.status === 'approved';
      L.circleMarker([pt.latitude, pt.longitude], {
        radius: isRisk ? 16 : 12,
        stroke: false,
        fillColor: isRisk ? '#F43F5E' : isApproved ? '#10B981' : '#F59E0B',
        fillOpacity: 0.38,
      })
        .bindTooltip(`Response (${pt.status})${pt.risk_level ? ` · Risk: ${pt.risk_level}` : ''}`)
        .addTo(heatLayer);
    }
  }, [heatmapPoints, showHeatmap, tab]);

  // Render Selected Worker Route History Polyline
  useEffect(() => {
    const routeLayer = routeLayerRef.current;
    if (!routeLayer || tab !== 'map') return;
    routeLayer.clearLayers();
    if (!selectedSession || history.length < 2) return;

    const coords = history
      .slice()
      .reverse()
      .map((pt) => [pt.latitude, pt.longitude] as [number, number]);
    L.polyline(coords, {
      color: theme === 'dark' ? '#38BDF8' : '#0284C7',
      weight: 3,
      opacity: 0.8,
      dashArray: '4 6',
    }).addTo(routeLayer);
  }, [history, selectedSession, tab, theme]);

  // Render Worker Markers with Clustering & Smooth Coordinate Interpolation between real updates
  useEffect(() => {
    const map = mapRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer || tab !== 'map') return;

    const sessionsWithCoords = filteredSessions.filter(
      (s): s is LiveWorkerSession & { latest_latitude: number; latest_longitude: number } =>
        s.consent_given && s.latest_latitude != null && s.latest_longitude != null
    );

    const statusFill = (s: LiveWorkerSession) => {
      if (s.outside_geofence) return '#F43F5E';
      if (s.location_status === 'live') return '#14B8A6';
      if (s.location_status === 'stale') return '#F59E0B';
      if (s.location_status === 'task_completed') return '#10B981';
      return '#94A3B8';
    };

    const borderStroke = theme === 'dark' ? '#0B1117' : '#FFFFFF';

    // Cluster nearby workers when zoomed out & clustering enabled
    if (clusterEnabled && mapZoom < 11 && sessionsWithCoords.length > 1) {
      markersLayer.clearLayers();
      workerMarkersRef.current.clear();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      const cellSize = mapZoom < 8 ? 0.5 : 0.15;
      const buckets = new Map<string, typeof sessionsWithCoords>();
      for (const s of sessionsWithCoords) {
        const key = `${Math.round(s.latest_latitude / cellSize)}:${Math.round(
          s.latest_longitude / cellSize
        )}`;
        const arr = buckets.get(key) ?? [];
        arr.push(s);
        buckets.set(key, arr);
      }

      for (const group of buckets.values()) {
        if (group.length === 1) {
          const s = group[0];
          const m = L.circleMarker([s.latest_latitude, s.latest_longitude], {
            radius: 10,
            color: borderStroke,
            weight: 3,
            fillColor: statusFill(s),
            fillOpacity: 0.95,
          });
          m.on('click', () => handleSelectSession(s));
          m.bindTooltip(`${s.worker_name} · ${LOCATION_STATUS_LABELS[s.location_status]}`);
          m.addTo(markersLayer);
        } else {
          const avgLat =
            group.reduce((acc, g) => acc + g.latest_latitude, 0) / group.length;
          const avgLng =
            group.reduce((acc, g) => acc + g.latest_longitude, 0) / group.length;
          const icon = L.divIcon({
            className: 'ss-cluster-pin',
            html: `<div style="width:36px;height:36px;border-radius:9999px;background:#14B8A6;color:#081217;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;border:3px solid ${borderStroke};box-shadow:0 4px 12px rgba(0,0,0,0.35);">${group.length}</div>`,
            iconSize: [36, 36],
            iconAnchor: [18, 18],
          });
          const clusterMarker = L.marker([avgLat, avgLng], { icon });
          clusterMarker.on('click', () => map.flyTo([avgLat, avgLng], Math.min(mapZoom + 3, 14)));
          clusterMarker.bindTooltip(`${group.length} field workers in cluster — click to zoom`);
          clusterMarker.addTo(markersLayer);
        }
      }
      return;
    }

    // Individual markers with smooth rAF interpolation ONLY toward newly updated server coordinates
    const activeIds = new Set(sessionsWithCoords.map((s) => s.id));
    for (const [id, marker] of workerMarkersRef.current.entries()) {
      if (!activeIds.has(id)) {
        markersLayer.removeLayer(marker);
        workerMarkersRef.current.delete(id);
        animStateRef.current.delete(id);
      }
    }

    let needsAnimation = false;
    const now = performance.now();

    for (const s of sessionsWithCoords) {
      const existing = workerMarkersRef.current.get(s.id);
      const fill = statusFill(s);
      if (!existing) {
        const marker = L.circleMarker([s.latest_latitude, s.latest_longitude], {
          radius: selectedSession?.id === s.id ? 12 : 9.5,
          color: borderStroke,
          weight: 3,
          fillColor: fill,
          fillOpacity: 0.96,
        });
        marker.on('click', () => handleSelectSession(s));
        marker.bindTooltip(`${s.worker_name} · ${LOCATION_STATUS_LABELS[s.location_status]}`);
        marker.addTo(markersLayer);
        workerMarkersRef.current.set(s.id, marker);
      } else {
        const currentPos = existing.getLatLng();
        existing.setStyle({
          color: borderStroke,
          fillColor: fill,
          radius: selectedSession?.id === s.id ? 12 : 9.5,
        });
        existing.setTooltipContent(
          `${s.worker_name} · ${LOCATION_STATUS_LABELS[s.location_status]}`
        );
        if (
          Math.abs(currentPos.lat - s.latest_latitude) > 1e-6 ||
          Math.abs(currentPos.lng - s.latest_longitude) > 1e-6
        ) {
          animStateRef.current.set(s.id, {
            fromLat: currentPos.lat,
            fromLng: currentPos.lng,
            toLat: s.latest_latitude,
            toLng: s.latest_longitude,
            startedAt: now,
          });
          needsAnimation = true;
        }
      }
    }

    if (needsAnimation) {
      const DURATION = 900;
      const tick = (frameNow: number) => {
        let stillRunning = false;
        for (const [id, anim] of animStateRef.current.entries()) {
          const marker = workerMarkersRef.current.get(id);
          if (!marker) {
            animStateRef.current.delete(id);
            continue;
          }
          const progress = Math.min((frameNow - anim.startedAt) / DURATION, 1);
          const eased = easeOutCubic(progress);
          const lat = anim.fromLat + (anim.toLat - anim.fromLat) * eased;
          const lng = anim.fromLng + (anim.toLng - anim.fromLng) * eased;
          marker.setLatLng([lat, lng]);
          if (progress < 1) {
            stillRunning = true;
          } else {
            animStateRef.current.delete(id);
          }
        }
        if (stillRunning) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          rafRef.current = null;
        }
      };
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(tick);
    }
  }, [clusterEnabled, filteredSessions, mapZoom, selectedSession?.id, tab, theme]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectSession = useCallback((s: LiveWorkerSession) => {
    setSelectedSession(s);
    if (mapRef.current && s.latest_latitude != null && s.latest_longitude != null) {
      mapRef.current.flyTo(
        [s.latest_latitude, s.latest_longitude],
        Math.max(mapRef.current.getZoom(), 14),
        { duration: 0.7 }
      );
    }
  }, []);

  const populateRectanglePolygon = () => {
    const lat = Number(areaLat);
    const lng = Number(areaLng);
    if (Number.isNaN(lat) || Number.isNaN(lng)) return;
    const d = 0.008;
    const geo = {
      type: 'Polygon',
      coordinates: [
        [
          [Number((lng - d).toFixed(6)), Number((lat - d).toFixed(6))],
          [Number((lng + d).toFixed(6)), Number((lat - d).toFixed(6))],
          [Number((lng + d).toFixed(6)), Number((lat + d).toFixed(6))],
          [Number((lng - d).toFixed(6)), Number((lat + d).toFixed(6))],
          [Number((lng - d).toFixed(6)), Number((lat - d).toFixed(6))],
        ],
      ],
    };
    setAreaBoundaryJson(JSON.stringify(geo, null, 2));
  };

  const finishBoundaryDrawing = () => {
    if (boundaryPoints.length < 3) {
      setAreaErr('Select at least three boundary points on the map.');
      return;
    }
    const ring = boundaryPoints.map(([lat, lng]) => [lng, lat]);
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first);
    setAreaBoundaryJson(
      JSON.stringify({ type: 'Polygon', coordinates: [ring] }, null, 2),
    );
    setAreaLat(
      (
        boundaryPoints.reduce((sum, point) => sum + point[0], 0) /
        boundaryPoints.length
      ).toFixed(6),
    );
    setAreaLng(
      (
        boundaryPoints.reduce((sum, point) => sum + point[1], 0) /
        boundaryPoints.length
      ).toFixed(6),
    );
    setBoundaryPoints([]);
    setIsDrawingBoundary(false);
    setAreaErr(null);
    setTab('areas');
  };

  const createAreaMut = useMutation({
    mutationFn: () => {
      let parsedBoundary: Record<string, unknown> | null = null;
      if (areaBoundaryJson.trim()) {
        try {
          parsedBoundary = JSON.parse(areaBoundaryJson) as Record<string, unknown>;
        } catch {
          throw new Error('Polygon GeoJSON is invalid JSON.');
        }
      }
      return apiFetch<SurveyAreaOut>('/tracking/areas', {
        method: 'POST',
        body: JSON.stringify({
          survey_id: areaSurveyId,
          name: areaTitle.trim(),
          area_name: areaTitle.trim(),
          state: areaState.trim(),
          district: areaDistrict.trim() || null,
          constituency: areaConstituency.trim() || null,
          village: areaVillage.trim() || null,
          ward: areaWard.trim() || null,
          latitude: Number(areaLat),
          longitude: Number(areaLng),
          radius_meters: Number(areaRadius) || 500,
          accuracy_threshold_meters: Number(areaAccuracyThreshold) || 100,
          boundary_geojson: parsedBoundary,
          assigned_team_id: areaTeamId || null,
          assigned_worker_id: areaWorkerId || null,
        }),
      });
    },
    onSuccess: () => {
      setAreaMsg('Survey area & geofence boundary saved.');
      setAreaErr(null);
      setShowAreaForm(false);
      setAreaTitle('');
      setAreaVillage('');
      setAreaWard('');
      setAreaBoundaryJson('');
      queryClient.invalidateQueries({ queryKey: ['tracking-areas'] });
    },
    onError: (err) =>
      setAreaErr(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to save area'
      ),
  });

  const toggleAreaActive = useMutation({
    mutationFn: (area: SurveyAreaOut) =>
      apiFetch(`/tracking/areas/${area.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !area.is_active }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tracking-areas'] }),
  });

  const liveCount = sessions.filter((s) => s.location_status === 'live').length;
  const staleOrLastCount = sessions.filter((s) => s.location_status !== 'live').length;
  const geofenceAlertCount = sessions.filter((s) => s.outside_geofence).length;

  return (
    <MotionPage className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold font-display">
            Live Workforce &amp; Geospatial Tracking
          </h1>
          <p className="text-sm text-[var(--ss-text-muted)]">
            Consent-scoped field telemetry, accuracy-gated geofencing, and response density mapping.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] px-3 py-1.5 text-xs font-semibold flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                wsConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
              }`}
            />
            {wsConnected
              ? 'Live Stream Connected'
              : `Polling Fallback${wsAttempt > 0 ? ` (retry #${wsAttempt})` : ''}`}
          </span>

          <div className="inline-flex flex-wrap rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-1 gap-1">
            <button
              type="button"
              onClick={() => setTab('map')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'map'
                  ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
                  : 'text-[var(--ss-text-primary)] hover:bg-[var(--ss-bg-page)]'
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              Live Map
            </button>
            <button
              type="button"
              onClick={() => setTab('areas')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'areas'
                  ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
                  : 'text-[var(--ss-text-primary)] hover:bg-[var(--ss-bg-page)]'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Areas &amp; Geofences ({areas.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('events')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === 'events'
                  ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
                  : 'text-[var(--ss-text-primary)] hover:bg-[var(--ss-bg-page)]'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Boundary Log ({geofenceEvents.length})
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="Live Field Workers"
          value={liveCount}
          icon={<Users className="h-4 w-4" />}
          tone="teal"
        />
        <MetricCard
          label="Stale / Last Known"
          value={staleOrLastCount}
          icon={<History className="h-4 w-4" />}
        />
        <MetricCard
          label="Geofence Alerts"
          value={geofenceAlertCount}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
        <MetricCard
          label="Active Survey Zones"
          value={areas.filter((a) => a.is_active).length}
          icon={<MapPin className="h-4 w-4" />}
        />
      </div>

      {sessionsError && (
        <ErrorBanner
          message={
            sessionsError instanceof ApiError
              ? sessionsError.message
              : 'Unable to load authorized tracking sessions.'
          }
        />
      )}

      {tab === 'map' ? (
        <>
          {/* Filter + Map Layer Toolbar */}
          <div className="rounded-2xl bg-[var(--ss-bg-surface)] border border-[var(--ss-border)] p-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="h-4 w-4 absolute left-3 top-2.5 text-[var(--ss-text-muted)]" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search worker name..."
                className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] pl-9 pr-3 py-1.5 text-xs"
              />
            </div>

            <select
              aria-label="Filter by district"
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-1.5 text-xs"
            >
              <option value="">All Districts</option>
              {catalog.flatMap((st) =>
                st.districts.map((d) => (
                  <option key={`${st.state}-${d.name}`} value={d.name}>
                    {d.name} ({st.state})
                  </option>
                ))
              )}
            </select>

            <select
              aria-label="Filter by area"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-1.5 text-xs"
            >
              <option value="">All Survey Areas</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.area_name || a.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by campaign"
              value={campaignFilter}
              onChange={(e) => setCampaignFilter(e.target.value)}
              className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-1.5 text-xs"
            >
              <option value="">All Campaigns</option>
              {surveys.map((sv) => (
                <option key={sv.id} value={sv.id}>
                  {sv.title}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by team"
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-1.5 text-xs"
            >
              <option value="">All Teams</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by location state"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-1.5 text-xs"
            >
              <option value="">All Location States</option>
              <option value="live">Live GPS</option>
              <option value="stale">Location Stale</option>
              <option value="last_known">Last Known</option>
              <option value="task_completed">Task Completed</option>
              <option value="permission_denied">GPS Permission Denied</option>
              <option value="unavailable">Unavailable</option>
            </select>

            <select
              aria-label="Filter by task"
              value={taskFilter}
              onChange={(e) => setTaskFilter(e.target.value)}
              className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-1.5 text-xs"
            >
              <option value="">All Tasks</option>
              {sessionTaskOptions.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1 text-[10px] text-[var(--ss-text-muted)]">
              From
              <input
                type="date"
                aria-label="Filter sessions from date"
                value={sessionDateFrom}
                onChange={(e) => setSessionDateFrom(e.target.value)}
                className="rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2 py-1 text-xs text-[var(--ss-text-primary)]"
              />
            </label>
            <label className="flex items-center gap-1 text-[10px] text-[var(--ss-text-muted)]">
              To
              <input
                type="date"
                aria-label="Filter sessions to date"
                value={sessionDateTo}
                onChange={(e) => setSessionDateTo(e.target.value)}
                className="rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2 py-1 text-xs text-[var(--ss-text-primary)]"
              />
            </label>

            <select
              aria-label="Base map layer"
              value={activeLayerKey}
              onChange={(e) => setManualLayer(e.target.value as BaseLayerKey)}
              className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-1.5 text-xs"
            >
              {Object.entries(TILE_CONFIG).map(([key, cfg]) => (
                <option key={key} value={key}>
                  Layer: {cfg.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setClusterEnabled((p) => !p)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                clusterEnabled
                  ? 'border-[var(--ss-accent)] bg-[var(--ss-accent-soft)] text-[var(--ss-text-primary)]'
                  : 'border-[var(--ss-border)]'
              }`}
            >
              Cluster {clusterEnabled ? 'On' : 'Off'}
            </button>

            <button
              type="button"
              onClick={() => setShowHeatmap((p) => !p)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                showHeatmap
                  ? 'border-amber-500/60 bg-amber-500/15 text-[var(--ss-text-primary)]'
                  : 'border-[var(--ss-border)]'
              }`}
            >
              <Flame className="h-3.5 w-3.5 text-amber-500" />
              Heatmap
            </button>

            <button
              type="button"
              data-testid="admin-map-recenter"
              onClick={() => {
                const map = mapRef.current;
                if (!map) return;
                if (
                  selectedSession?.latest_latitude != null &&
                  selectedSession?.latest_longitude != null
                ) {
                  map.flyTo(
                    [selectedSession.latest_latitude, selectedSession.latest_longitude],
                    14,
                    { duration: 0.5 }
                  );
                  return;
                }
                const pts = filteredSessions
                  .filter(
                    (s): s is LiveWorkerSession & {
                      latest_latitude: number;
                      latest_longitude: number;
                    } => s.consent_given && s.latest_latitude != null && s.latest_longitude != null
                  )
                  .map((s) => [s.latest_latitude, s.latest_longitude] as [number, number]);
                if (pts.length > 0) {
                  map.fitBounds(L.latLngBounds(pts), { padding: [48, 48], maxZoom: 14 });
                } else {
                  map.setView([31.1471, 75.3412], 8);
                }
              }}
              aria-label="Recenter tracking map"
              title="Recenter map"
              className="p-2 rounded-xl border border-[var(--ss-border)] hover:border-[var(--ss-accent)]"
            >
              <Crosshair className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen((p) => !p)}
              aria-label={isFullscreen ? 'Exit full screen map' : 'Full screen map'}
              className="p-2 rounded-xl border border-[var(--ss-border)] hover:border-[var(--ss-accent)]"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void refetch()}
              aria-label="Refresh tracking map"
              className="p-2 rounded-xl border border-[var(--ss-border)] hover:border-[var(--ss-accent)]"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>

          <div className={isFullscreen ? 'fixed inset-3 z-50 flex flex-col gap-3 rounded-2xl bg-[var(--ss-bg-page)] p-3 border border-[var(--ss-border)] shadow-2xl' : 'grid lg:grid-cols-12 gap-5'}>
            {isFullscreen && (
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold">
                  Full-Screen Live Operations Map · Zoom {mapZoom}
                </span>
                <button
                  type="button"
                  onClick={() => setIsFullscreen(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--ss-border)] px-3 py-1 text-xs font-semibold"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  Exit Fullscreen
                </button>
              </div>
            )}

            <div
              className={
                isFullscreen
                  ? 'relative flex-1 rounded-2xl overflow-hidden border border-[var(--ss-border)] bg-[var(--ss-bg-surface)]'
                  : 'relative lg:col-span-8 rounded-2xl overflow-hidden border border-[var(--ss-border)] h-[460px] bg-[var(--ss-bg-surface)]'
              }
            >
              <div ref={mapContainerRef} className="w-full h-full" />
              {isDrawingBoundary && (
                <div className="absolute top-3 left-1/2 z-[500] -translate-x-1/2 rounded-xl bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] p-3 shadow-lg space-y-2">
                  <p className="text-xs font-semibold">
                    Click the map to add boundary points ({boundaryPoints.length}; at least 3).
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={boundaryPoints.length === 0}
                      onClick={() => setBoundaryPoints((points) => points.slice(0, -1))}
                      className="rounded-lg border border-white/25 px-2.5 py-1 text-xs disabled:opacity-50"
                    >
                      Undo point
                    </button>
                    <button
                      type="button"
                      disabled={boundaryPoints.length < 3}
                      onClick={finishBoundaryDrawing}
                      className="rounded-lg bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-2.5 py-1 text-xs font-bold disabled:opacity-50"
                    >
                      Finish boundary
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsDrawingBoundary(false);
                        setBoundaryPoints([]);
                      }}
                      className="rounded-lg border border-white/25 px-2.5 py-1 text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {/* Legend Pill */}
              <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-2 rounded-xl bg-[var(--ss-bg-nav)]/90 px-3 py-1.5 text-[11px] text-[var(--ss-text-on-nav)] backdrop-blur-md">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-teal-400" />
                  Live
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  Stale
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-slate-400" />
                  Last Known
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-rose-500" />
                  Outside Zone
                </span>
                {showHeatmap && (
                  <span className="inline-flex items-center gap-1 border-l border-white/20 pl-2">
                    <Flame className="h-3 w-3 text-amber-400" />
                    Response Heatmap ({heatmapPoints.length})
                  </span>
                )}
              </div>
            </div>

            {!isFullscreen && (
              <div className="lg:col-span-4 space-y-2.5 max-h-[460px] overflow-y-auto pr-0.5">
                {isLoading ? (
                  <div className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-5 text-sm text-[var(--ss-text-muted)]">
                    Loading authorized tracking sessions...
                  </div>
                ) : filteredSessions.length === 0 ? (
                  <EmptyState
                    icon={<Radio className="h-5 w-5" />}
                    title="No active field sessions"
                    description="Workers only appear here once they explicitly start consent-based tracking on an active shift."
                  />
                ) : (
                  filteredSessions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleSelectSession(s)}
                      className={`w-full text-left rounded-2xl border p-3.5 space-y-2 text-xs transition-all ${
                        selectedSession?.id === s.id
                          ? 'bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] border-[var(--ss-accent)] shadow-md'
                          : 'bg-[var(--ss-bg-surface)] border-[var(--ss-border)] hover:border-[var(--ss-accent)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm truncate">{s.worker_name}</span>
                        <StatusPill
                          status={s.location_status}
                          label={LOCATION_STATUS_LABELS[s.location_status]}
                        />
                      </div>
                      <p className="opacity-80 truncate">
                        {s.parent_campaign_title
                          ? `${s.parent_campaign_title}${s.survey_title && s.survey_title !== s.parent_campaign_title ? ` (${s.survey_title})` : ''} · `
                          : s.survey_title
                            ? `${s.survey_title} · `
                            : ''}
                        {s.area_name || 'Unassigned Area'}
                        {s.district ? ` (${s.district})` : ''}
                      </p>
                      {s.task_title && (
                        <p className="text-[11px] opacity-85 truncate capitalize">
                          Task: {s.task_title}
                          {s.task_status ? ` (${s.task_status.replace('_', ' ')})` : ''}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-80">
                        <span>
                          {s.status === 'active' && s.location_status === 'live' ? 'Online' : 'Offline'}
                          {' · '}
                          {s.last_updated_at
                            ? `Last seen ${new Date(s.last_updated_at).toLocaleTimeString()}`
                            : 'No ping yet'}
                        </span>
                        <span className="font-semibold">
                          {s.completed_surveys_count} completed
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono opacity-80">
                        <span>
                          {s.latest_latitude != null
                            ? `${s.latest_latitude.toFixed(4)}, ${s.latest_longitude?.toFixed(4)}`
                            : 'GPS unavailable'}
                        </span>
                        {s.latest_accuracy_meters != null && (
                          <span>±{Math.round(s.latest_accuracy_meters)}m</span>
                        )}
                      </div>
                      {s.outside_geofence && (
                        <div className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-400">
                          <AlertTriangle className="h-3 w-3" />
                          Outside Assigned Zone
                        </div>
                      )}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Worker Detail Telemetry & Route History */}
          {selectedSession && (
            <section className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-lg flex items-center gap-2 font-display">
                    <ShieldCheck className="h-5 w-5 text-[var(--ss-accent)]" />
                    {selectedSession.worker_name} — Field Telemetry
                  </h2>
                  <p className="text-xs text-[var(--ss-text-muted)]">
                    {selectedSession.worker_email}
                    {selectedSession.parent_campaign_title
                      ? ` · Main Campaign: ${selectedSession.parent_campaign_title}`
                      : ''}
                    {selectedSession.survey_title &&
                    selectedSession.survey_title !== selectedSession.parent_campaign_title
                      ? ` · Survey: ${selectedSession.survey_title}`
                      : !selectedSession.parent_campaign_title && selectedSession.survey_title
                        ? ` · Campaign: ${selectedSession.survey_title}`
                        : ''}
                    {' · '}Consent recorded:{' '}
                    {selectedSession.consent_timestamp
                      ? new Date(selectedSession.consent_timestamp).toLocaleString()
                      : 'Verified'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSession(null)}
                  className="text-xs underline font-semibold text-[var(--ss-text-muted)] hover:text-[var(--ss-text-primary)]"
                >
                  Close Panel
                </button>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
                <div className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] p-3">
                  <span className="text-[var(--ss-text-muted)]">Assigned Task</span>
                  <p className="font-bold mt-1 truncate">
                    {selectedSession.task_title || 'General Shift'}
                  </p>
                  <p className="text-[11px] text-[var(--ss-text-muted)] truncate mt-0.5">
                    Main Campaign:{' '}
                    {selectedSession.parent_campaign_title ||
                      selectedSession.survey_title ||
                      'Unassigned'}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] p-3">
                  <span className="text-[var(--ss-text-muted)]">District / Constituency</span>
                  <p className="font-bold mt-1 truncate">
                    {selectedSession.district || 'Unassigned'}
                    {selectedSession.constituency ? ` · ${selectedSession.constituency}` : ''}
                  </p>
                  <p className="text-[11px] text-[var(--ss-text-muted)] truncate mt-0.5">
                    {selectedSession.area_name || 'No area'} ({selectedSession.completed_surveys_count} done)
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] p-3">
                  <span className="text-[var(--ss-text-muted)] flex items-center gap-1">
                    <Activity className="h-3.5 w-3.5" /> GPS Accuracy
                  </span>
                  <p className="font-bold font-mono mt-1">
                    {selectedSession.latest_accuracy_meters != null
                      ? `±${Math.round(selectedSession.latest_accuracy_meters)} m`
                      : 'N/A'}
                  </p>
                  <p className="text-[11px] text-[var(--ss-text-muted)] mt-0.5">
                    {LOCATION_STATUS_LABELS[selectedSession.location_status]}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] p-3">
                  <span className="text-[var(--ss-text-muted)] flex items-center gap-1">
                    <Gauge className="h-3.5 w-3.5" /> Speed
                  </span>
                  <p className="font-bold font-mono mt-1">
                    {selectedSession.latest_speed_mps != null
                      ? `${(selectedSession.latest_speed_mps * 3.6).toFixed(1)} km/h`
                      : 'N/A'}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] p-3">
                  <span className="text-[var(--ss-text-muted)] flex items-center gap-1">
                    <Navigation className="h-3.5 w-3.5" /> Heading
                  </span>
                  <p className="font-bold font-mono mt-1">
                    {selectedSession.latest_heading_deg != null
                      ? `${Math.round(selectedSession.latest_heading_deg)}°`
                      : 'N/A'}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] p-3">
                  <span className="text-[var(--ss-text-muted)]">Last Seen</span>
                  <p className="font-bold mt-1">
                    {selectedSession.last_updated_at
                      ? new Date(selectedSession.last_updated_at).toLocaleTimeString()
                      : 'Pending ping'}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ss-text-muted)] mb-2">
                  Authorized Location Trail ({history.length} points)
                </h3>
                {history.length === 0 ? (
                  <p className="text-xs text-[var(--ss-text-muted)]">
                    No GPS coordinates recorded for this worker yet.
                  </p>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                    {history.slice(0, 8).map((pt, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] p-2.5 font-mono"
                      >
                        <div className="font-semibold">
                          {pt.latitude.toFixed(5)}, {pt.longitude.toFixed(5)}
                        </div>
                        <div className="text-[var(--ss-text-muted)]">
                          ±{Math.round(pt.accuracy_meters)}m
                          {pt.heading_deg != null ? ` · ${Math.round(pt.heading_deg)}°` : ''} ·{' '}
                          {new Date(pt.recorded_at).toLocaleTimeString()}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}
        </>
      ) : tab === 'areas' ? (
        /* Areas & Geofences Tab */
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--ss-text-muted)]">
              Configure hierarchical survey zones (circle radius or GeoJSON polygon boundary) and minimum GPS accuracy gates.
            </p>
            <button
              type="button"
              onClick={() => setShowAreaForm((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-2 text-xs font-bold"
            >
              <Plus className="h-4 w-4" />
              Add Survey Area / Zone
            </button>
          </div>

          {areaMsg && (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-4 py-3 text-sm font-semibold flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              {areaMsg}
            </div>
          )}
          {areaErr && <ErrorBanner message={areaErr} />}

          {showAreaForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createAreaMut.mutate();
              }}
              className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-6 grid sm:grid-cols-3 gap-4 text-xs"
            >
              <div>
                <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                  Survey
                </label>
                <select
                  required
                  value={areaSurveyId}
                  onChange={(e) => setAreaSurveyId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2"
                >
                  <option value="">Select survey...</option>
                  {surveys.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                  Assigned Area Name
                </label>
                <input
                  required
                  value={areaTitle}
                  onChange={(e) => setAreaTitle(e.target.value)}
                  placeholder="e.g. Model Town Sector 2"
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                  State
                </label>
                <input
                  required
                  list="state-options"
                  value={areaState}
                  onChange={(e) => setAreaState(e.target.value)}
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2"
                />
                <datalist id="state-options">
                  {catalog.map((c) => (
                    <option key={c.state} value={c.state} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                  District
                </label>
                <select
                  value={areaDistrict}
                  onChange={(e) => {
                    const nextDist = e.target.value;
                    setAreaDistrict(nextDist);
                    const found = selectedStateCatalog?.districts.find((d) => d.name === nextDist);
                    if (found) {
                      setAreaLat(String(found.latitude));
                      setAreaLng(String(found.longitude));
                    }
                  }}
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2"
                >
                  <option value="">Select district...</option>
                  {selectedStateCatalog?.districts.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                  Constituency
                </label>
                <input
                  list="constituency-options"
                  value={areaConstituency}
                  onChange={(e) => setAreaConstituency(e.target.value)}
                  placeholder="e.g. Ludhiana West"
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2"
                />
                <datalist id="constituency-options">
                  {(selectedDistrictInfo?.constituencies ?? []).map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                    Village
                  </label>
                  <input
                    value={areaVillage}
                    onChange={(e) => setAreaVillage(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                    Ward
                  </label>
                  <input
                    value={areaWard}
                    onChange={(e) => setAreaWard(e.target.value)}
                    placeholder="Ward 14"
                    className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2 py-2"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                  Center Latitude
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={areaLat}
                  onChange={(e) => setAreaLat(e.target.value)}
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                  Center Longitude
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={areaLng}
                  onChange={(e) => setAreaLng(e.target.value)}
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                    Radius (m)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={100000}
                    required
                    value={areaRadius}
                    onChange={(e) => setAreaRadius(e.target.value)}
                    className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                    Max Accuracy (m)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={1000}
                    required
                    value={areaAccuracyThreshold}
                    onChange={(e) => setAreaAccuracyThreshold(e.target.value)}
                    className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-2 py-2 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                  Assigned Team
                </label>
                <select
                  value={areaTeamId}
                  onChange={(e) => setAreaTeamId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2"
                >
                  <option value="">Optional team...</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold uppercase mb-1 text-[var(--ss-text-muted)]">
                  Assigned Field Worker
                </label>
                <select
                  value={areaWorkerId}
                  onChange={(e) => setAreaWorkerId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2"
                >
                  <option value="">Optional worker...</option>
                  {(workersList?.items ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold uppercase text-[var(--ss-text-muted)]">
                    Optional GeoJSON Polygon Boundary (Overrides Circular Geofence)
                  </label>
                  <div className="flex flex-wrap gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setAreaErr(null);
                        setBoundaryPoints([]);
                        setIsDrawingBoundary(true);
                        setTab('map');
                      }}
                      className="rounded-lg bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-2.5 py-1 font-semibold"
                    >
                      Draw on Map
                    </button>
                    <button
                      type="button"
                      onClick={populateRectanglePolygon}
                      className="rounded-lg border border-[var(--ss-border)] px-2.5 py-1 font-semibold hover:border-[var(--ss-accent)]"
                    >
                      Generate Box Around Center
                    </button>
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={areaBoundaryJson}
                  onChange={(e) => setAreaBoundaryJson(e.target.value)}
                  placeholder='{"type":"Polygon","coordinates":[[[75.84,30.89],[75.87,30.89],[75.87,30.91],[75.84,30.91],[75.84,30.89]]]}'
                  className="w-full rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-2 font-mono text-[11px]"
                />
              </div>
              <div className="sm:col-span-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAreaForm(false)}
                  className="rounded-xl border border-[var(--ss-border)] px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-4 py-2 font-bold"
                >
                  Save Zone
                </button>
              </div>
            </form>
          )}

          {areas.length === 0 ? (
            <EmptyState
              icon={<MapPin className="h-5 w-5" />}
              title="No survey areas configured"
              description="Click Add Survey Area / Zone to define regional circles or polygon geofences."
            />
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {areas.map((a) => {
                const pct =
                  a.total_tasks > 0 ? Math.round((a.completed_tasks / a.total_tasks) * 100) : 0;
                return (
                  <div
                    key={a.id}
                    className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-base truncate">{a.area_name || a.name}</h3>
                        <p className="text-xs text-[var(--ss-text-muted)]">
                          {a.state}
                          {a.district ? ` → ${a.district}` : ''}
                          {a.constituency ? ` → ${a.constituency}` : ''}
                          {a.village ? ` → ${a.village}` : ''}
                          {a.ward ? ` → ${a.ward}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleAreaActive.mutate(a)}
                        className="shrink-0 rounded-full bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-2.5 py-0.5 text-[11px] font-bold"
                      >
                        {a.is_active ? 'Active' : 'Inactive'}
                      </button>
                    </div>
                    <div className="text-xs space-y-1 text-[var(--ss-text-muted)]">
                      <div>Survey: {a.survey_title}</div>
                      <div className="font-mono">
                        {a.latitude.toFixed(4)}, {a.longitude.toFixed(4)} ·{' '}
                        {a.boundary_geojson ? 'Polygon Geofence' : `${a.radius_meters}m circle`} ·
                        GPS gate ≤{a.accuracy_threshold_meters}m
                      </div>
                      <div>
                        Team: {a.assigned_team_name || 'Unassigned'} · Worker:{' '}
                        {a.assigned_worker_name || 'Unassigned'}
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] font-semibold mb-1">
                        <span>
                          Tasks: {a.completed_tasks}/{a.total_tasks} · Responses:{' '}
                          {a.submitted_responses}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-black/10 overflow-hidden">
                        <div
                          className="h-full bg-[var(--ss-accent)] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Geofence Boundary Events Log */
        <div className="rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-5 space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--ss-text-muted)]">
            Geofence Entry / Boundary Violation Audit Log
          </h2>
          {geofenceEvents.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-5 w-5" />}
              title="No geofence boundary events"
              description="Entry and outside-area alerts appear here when workers transmit coordinates inside or beyond active survey zones."
            />
          ) : (
            <div className="space-y-2">
              {geofenceEvents.slice(0, 30).map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-4 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <StatusPill
                      status={ev.event_type === 'outside_area' ? 'rejected' : 'approved'}
                      label={ev.event_type === 'outside_area' ? 'Outside Zone' : 'Inside Zone'}
                    />
                    <span className="font-mono text-[var(--ss-text-muted)]">
                      Distance: {Math.round(ev.distance_meters)}m
                    </span>
                  </div>
                  <span className="font-mono text-[var(--ss-text-muted)]">
                    {new Date(ev.recorded_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </MotionPage>
  );
}
