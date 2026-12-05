import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, Minus, Plus } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';

interface WorkerLiveMapProps {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  speedMps: number | null;
  lastSync: string | null;
}

const TILE_LAYERS = {
  light: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  dark: {
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
  },
};

export function WorkerLiveMap({
  latitude,
  longitude,
  accuracyMeters,
  speedMps,
  lastSync,
}: WorkerLiveMapProps) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);
  const autoFollowRef = useRef(true);

  useEffect(() => {
    autoFollowRef.current = autoFollow;
  }, [autoFollow]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { zoomControl: false }).setView(
      [latitude, longitude],
      16
    );

    const cfg = theme === 'dark' ? TILE_LAYERS.dark : TILE_LAYERS.light;
    tileRef.current = L.tileLayer(cfg.url, { attribution: cfg.attribution }).addTo(map);

    const accuracyCircle = L.circle([latitude, longitude], {
      radius: accuracyMeters && accuracyMeters > 0 ? accuracyMeters : 0,
      color: '#B9F12F',
      weight: 1.5,
      fillColor: '#B9F12F',
      fillOpacity: 0.16,
    }).addTo(map);

    const marker = L.circleMarker([latitude, longitude], {
      radius: 9,
      color: '#FFFFFF',
      weight: 3,
      fillColor: '#10B981',
      fillOpacity: 1,
    }).addTo(map);

    marker.bindTooltip('Your Current GPS Position');
    map.on('dragstart', () => setAutoFollow(false));

    mapRef.current = map;
    markerRef.current = marker;
    accuracyCircleRef.current = accuracyCircle;

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      markerRef.current = null;
      accuracyCircleRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    const cfg = theme === 'dark' ? TILE_LAYERS.dark : TILE_LAYERS.light;
    tileRef.current = L.tileLayer(cfg.url, { attribution: cfg.attribution }).addTo(map);
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    const circle = accuracyCircleRef.current;
    if (!map || !marker || !circle) return;

    marker.setLatLng([latitude, longitude]);
    const speedText = speedMps != null ? `${(speedMps * 3.6).toFixed(1)} km/h` : 'Stationary';
    const accText = accuracyMeters != null ? `±${Math.round(accuracyMeters)} m` : 'N/A';
    marker.setTooltipContent(
      `GPS: ${latitude.toFixed(5)}, ${longitude.toFixed(5)} · ${accText} · ${speedText}`
    );

    circle.setLatLng([latitude, longitude]);
    circle.setRadius(accuracyMeters && accuracyMeters > 0 ? accuracyMeters : 0);

    if (autoFollowRef.current) {
      map.panTo([latitude, longitude], { animate: true });
    }
  }, [latitude, longitude, accuracyMeters, speedMps]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    setAutoFollow(true);
    map.flyTo([latitude, longitude], Math.max(map.getZoom(), 16), { duration: 0.45 });
  };

  return (
    <div
      data-testid="worker-live-map-wrapper"
      className="relative rounded-xl overflow-hidden border border-white/15 bg-black/20"
    >
      <div
        ref={containerRef}
        data-testid="worker-live-map"
        className="w-full h-52 sm:h-64"
      />

      <div className="pointer-events-none absolute top-2.5 left-2.5 z-[400] rounded-lg bg-[#0B3048]/85 px-2.5 py-1 text-[10px] font-medium text-[#F2F0E9] backdrop-blur-sm">
        Live GPS Marker · {lastSync ? `Synced ${lastSync}` : 'Awaiting server sync'}
      </div>

      <div className="absolute top-2.5 right-2.5 z-[400] flex flex-col gap-1.5">
        <button
          type="button"
          data-testid="worker-map-recenter"
          onClick={handleRecenter}
          title="Recenter on my location"
          aria-label="Recenter on my location"
          className="inline-flex items-center gap-1 rounded-lg bg-[#0B3048]/90 text-[#B9F12F] border border-white/20 px-2.5 py-1.5 text-[11px] font-bold shadow hover:bg-[#0B3048]"
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Recenter</span>
        </button>
        <div className="flex flex-col rounded-lg overflow-hidden border border-white/20 bg-[#0B3048]/90 text-[#F2F0E9] shadow">
          <button
            type="button"
            data-testid="worker-map-zoom-in"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="Zoom in map"
            className="p-1.5 hover:bg-white/10 border-b border-white/15 flex items-center justify-center"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="worker-map-zoom-out"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="Zoom out map"
            className="p-1.5 hover:bg-white/10 flex items-center justify-center"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
