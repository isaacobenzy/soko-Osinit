import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

delete (L.Icon.Default.prototype as any)._getIconUrl;
(L.Icon.Default as any).mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

export default function IpMap({
  latitude,
  longitude,
  city,
  country,
  org,
}: {
  latitude?: number | null;
  longitude?: number | null;
  city?: string;
  country?: string;
  org?: string;
  theme?: string;
}) {
  const mapContainer = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!mapContainer.current || !latitude || !longitude) return;

    if (!map.current) {
      map.current = L.map(mapContainer.current).setView([latitude, longitude], 10);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map.current);
    } else {
      map.current.setView([latitude, longitude], 10);
    }

    map.current.eachLayer((layer: any) => {
      if (layer instanceof L.Marker) {
        map.current?.removeLayer(layer);
      }
    });

    const popupText = [city, country].filter(Boolean).join(', ');
    L.marker([latitude, longitude])
      .bindPopup(
        `<div style="font-family:'Sora',sans-serif; font-size:12px;">
          <div style="font-weight:700; margin-bottom:4px;">${popupText}</div>
          <div style="font-size:11px; color:#666;">${org || 'ISP information'}</div>
          <div style="font-size:10px; color:#999; margin-top:4px;">
            ${latitude.toFixed(4)}, ${longitude.toFixed(4)}
          </div>
        </div>`,
        { maxWidth: 250 },
      )
      .addTo(map.current)
      .openPopup();
  }, [latitude, longitude, city, country, org]);

  return (
    <div
      ref={mapContainer}
      style={{ width: '100%', height: 400, borderRadius: 10, border: 'none', overflow: 'hidden', marginBottom: 0 }}
    />
  );
}

