import { useEffect } from 'react';
import { MapContainer, TileLayer, CircleMarker, Polyline, Tooltip, useMap } from 'react-leaflet';
import type { LatLngBoundsExpression, LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  group?: string; // points with the same group are joined by a route line, in order
  muted?: boolean;
  meta?: string; // free-form data handed back to onPointClick
}

interface Props {
  points: MapPoint[];
  className?: string;
  showRoute?: boolean;
  onPointClick?: (point: MapPoint) => void;
}

const FitBounds = ({ points }: { points: MapPoint[] }) => {
  const map = useMap();
  const signature = points.map((p) => `${p.lat},${p.lng}`).join('|');
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], 13);
      return;
    }
    const bounds: LatLngBoundsExpression = points.map((p) => [p.lat, p.lng] as LatLngTuple);
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, signature]);
  return null;
};

const AdventureMap = ({ points, className = 'h-64', showRoute = true, onPointClick }: Props): JSX.Element => {
  const routes = new Map<string, LatLngTuple[]>();
  if (showRoute) {
    points.forEach((p) => {
      if (!p.group) return;
      if (!routes.has(p.group)) routes.set(p.group, []);
      routes.get(p.group)?.push([p.lat, p.lng]);
    });
  }

  return (
    <div className={`${className} w-full rounded-xl overflow-hidden shadow-xl shadow-gray-400 dark:shadow-gray-700 relative z-0`}>
      <MapContainer center={[46.68, 7.86]} zoom={8} scrollWheelZoom={false} className='h-full w-full'>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
        />
        {Array.from(routes.entries()).map(([group, line]) =>
          line.length > 1 ? (
            <Polyline key={group} positions={line} pathOptions={{ color: '#0071C5', weight: 2, opacity: 0.6, dashArray: '4 6' }} />
          ) : null)}
        {points.map((p) => (
          <CircleMarker
            key={p.id}
            center={[p.lat, p.lng]}
            radius={7}
            pathOptions={{
              color: '#ffffff',
              weight: 2,
              fillColor: p.muted ? '#9ca3af' : '#0071C5',
              fillOpacity: 1,
            }}
            eventHandlers={onPointClick ? { click: () => onPointClick(p) } : undefined}
          >
            <Tooltip direction='top' offset={[0, -6]}>{p.label}</Tooltip>
          </CircleMarker>
        ))}
        <FitBounds points={points} />
      </MapContainer>
    </div>
  );
};

export default AdventureMap;
