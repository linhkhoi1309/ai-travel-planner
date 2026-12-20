// A Leaflet map of places (the map of visits, part 3), on OpenStreetMap tiles
// with their credit. Circle markers, so no marker images need bundling; each
// opens the place page.
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { navigate } from '../router';

export interface MapPoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** A line under the name in the popup. */
  detail?: string;
}

/** The centre of Ho Chi Minh City, for an empty map. */
const HCMC: L.LatLngTuple = [10.7769, 106.7009];

export function PlacesMap({ points, label }: { points: MapPoint[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const m = L.map(box.current, { scrollWheelZoom: false }).setView(HCMC, 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    map.current = m;
    layer.current = L.layerGroup().addTo(m);
    return () => {
      m.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const group = layer.current;
    if (!m || !group) return;
    group.clearLayers();
    for (const p of points) {
      const marker = L.circleMarker([p.lat, p.lon], {
        radius: 9,
        weight: 2,
        color: '#ffffff',
        fillColor: '#0d9488',
        fillOpacity: 0.9,
      });
      const popup = document.createElement('div');
      const title = document.createElement('button');
      title.type = 'button';
      title.textContent = p.name;
      title.style.cssText = 'font-weight:600;cursor:pointer;text-align:left';
      title.onclick = () => navigate(`/places/${encodeURIComponent(p.id)}`);
      popup.append(title);
      if (p.detail) {
        const line = document.createElement('div');
        line.textContent = p.detail;
        popup.append(line);
      }
      marker.bindPopup(popup).bindTooltip(p.name);
      group.addLayer(marker);
    }
    if (points.length === 1) m.setView([points[0]!.lat, points[0]!.lon], 15);
    else if (points.length > 1) {
      m.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lon] as L.LatLngTuple)), {
        padding: [32, 32],
        maxZoom: 15,
      });
    }
  }, [points]);

  return (
    <div
      ref={box}
      role="region"
      aria-label={label}
      className="z-0 aspect-[4/3] w-full overflow-hidden rounded-xl border sm:aspect-[16/9]"
    />
  );
}
