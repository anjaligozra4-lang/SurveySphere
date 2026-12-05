import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { GeoJsonObject } from 'geojson';

interface AssignedAreaMapProps {
  latitude: number;
  longitude: number;
  radiusMeters: number | null;
  boundary: GeoJsonObject | null;
  label: string;
}

export function AssignedAreaMap({
  latitude,
  longitude,
  radiusMeters,
  boundary,
  label,
}: AssignedAreaMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const map = L.map(containerRef.current, { zoomControl: true }).setView(
      [latitude, longitude],
      13,
    );
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    L.circleMarker([latitude, longitude], {
      radius: 6,
      color: '#0B3048',
      weight: 2,
      fillColor: '#B9F12F',
      fillOpacity: 1,
    })
      .bindTooltip(label)
      .addTo(map);

    if (boundary) {
      const polygon = L.geoJSON(boundary, {
        style: { color: '#0F766E', weight: 2, fillColor: '#14B8A6', fillOpacity: 0.15 },
      }).addTo(map);
      if (polygon.getBounds().isValid()) {
        map.fitBounds(polygon.getBounds(), { padding: [20, 20], maxZoom: 15 });
      }
    } else if (radiusMeters) {
      L.circle([latitude, longitude], {
        radius: radiusMeters,
        color: '#0F766E',
        weight: 2,
        fillColor: '#14B8A6',
        fillOpacity: 0.12,
      }).addTo(map);
      map.fitBounds(L.circle([latitude, longitude], { radius: radiusMeters }).getBounds(), {
        padding: [20, 20],
        maxZoom: 15,
      });
    }

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 100);
    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
    };
  }, [boundary, label, latitude, longitude, radiusMeters]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={`Assigned area map for ${label}`}
      className="h-52 w-full rounded-xl border border-[#0B3048]/15"
    />
  );
}
