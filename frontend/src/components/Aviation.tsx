import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useQuery } from '@tanstack/react-query';
import { THEMES } from '../themes';
import { api } from '../utils/api';
import { Card, SectionTitle, Spinner } from './UI';

delete (L.Icon.Default.prototype as any)._getIconUrl;
(L.Icon.Default as any).mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

export default function Aviation({ theme }: { theme: string }) {
  const t = THEMES[theme];
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const mapElRef = useRef<HTMLDivElement | null>(null);

  const [bounds, setBounds] = useState<{ lamin: number; lomin: number; lamax: number; lomax: number } | null>(null);

  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const map = L.map(mapElRef.current, { zoomControl: true }).setView([10, 0], 2);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const updateBounds = () => {
      const b = map.getBounds();
      setBounds({
        lamin: b.getSouth(),
        lomin: b.getWest(),
        lamax: b.getNorth(),
        lomax: b.getEast(),
      });
    };

    updateBounds();
    map.on('moveend zoomend', updateBounds);

    return () => {
      map.off('moveend zoomend', updateBounds);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  const aircraftQuery = useQuery({
    queryKey: ['aviationAircraft', bounds],
    queryFn: async () => {
      if (!bounds) return { data: { aircraft: [], updatedAt: Date.now() } };
      return api.aviationAircraft(bounds);
    },
    staleTime: 10_000,
    refetchInterval: 30_000,
  });

  const aviationNewsQuery = useQuery({
    queryKey: ['aviationNewsFull'],
    queryFn: () => api.aviationNews({ maxItems: 25, windowHours: 24 }),
    staleTime: 10_000,
    refetchInterval: 60_000,
  });

  const aircraft = useMemo(() => {
    const list = (aircraftQuery.data as any)?.data?.aircraft;
    return Array.isArray(list) ? list : [];
  }, [aircraftQuery.data]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const a of aircraft.slice(0, 2000)) {
      const lat = Number(a.lat);
      const lon = Number(a.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      const callsign = String(a.callsign || '').trim();
      const country = String(a.originCountry || '').trim();
      const velocity = a.velocity != null ? `${Math.round(Number(a.velocity) * 3.6)} km/h` : '';
      const track = a.trueTrack != null ? `${Math.round(Number(a.trueTrack))}°` : '';

      const m = L.circleMarker([lat, lon], {
        radius: 4,
        weight: 1,
        color: t.accent,
        fillColor: t.accent,
        fillOpacity: 0.6,
      });
      m.bindPopup(
        `<div style="font-family:'Sora',sans-serif; font-size:12px;">
          <div style="font-weight:800; margin-bottom:4px;">${callsign || 'Aircraft'}</div>
          <div style="font-size:11px; opacity:0.85;">${country || ''}</div>
          <div style="font-family:'JetBrains Mono',monospace; font-size:10px; margin-top:6px; opacity:0.8;">
            ${[velocity, track].filter(Boolean).join(' · ')}
          </div>
        </div>`,
        { maxWidth: 260 },
      );
      m.addTo(layer);
    }
  }, [aircraft, t.accent]);

  const newsItems = ((aviationNewsQuery.data as any)?.data?.items ?? []) as any[];

  return (
    <div className="animate-fadeIn" style={{ padding: '24px 20px', maxWidth: 1200, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <SectionTitle icon="✈" title="Aviation Monitor" theme={theme} />
          <div style={{ fontSize: 12, color: t.textMuted, marginTop: 4 }}>Live aircraft positions (OpenSky) + aviation headlines.</div>
        </div>
        <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: t.textMuted }}>
          {bounds ? 'Move/zoom map to filter aircraft' : 'Loading map…'}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
        <Card theme={theme} style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: `1px solid ${t.border}`, background: t.surfaceAlt, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: t.textSub, letterSpacing: 1 }}>LIVE AIRCRAFT</div>
            {aircraftQuery.isFetching && <Spinner size={14} color={t.textMuted} />}
          </div>
          <div ref={mapElRef} style={{ height: 520, width: '100%' }} />
          <div style={{ padding: '10px 16px', borderTop: `1px solid ${t.border}`, fontSize: 11, color: t.textMuted }}>
            Showing {Math.min(aircraft.length, 2000)} aircraft in view
          </div>
        </Card>

        <Card theme={theme} style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '12px 16px', borderBottom: `1px solid ${t.border}`, background: t.surfaceAlt, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: t.textSub, letterSpacing: 1 }}>HEADLINES</div>
            {aviationNewsQuery.isFetching && <Spinner size={14} color={t.textMuted} />}
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>
            {aviationNewsQuery.isLoading ? (
              <div style={{ padding: 30, display: 'flex', justifyContent: 'center' }}>
                <Spinner size={22} color={t.textMuted} />
              </div>
            ) : newsItems.length === 0 ? (
              <div style={{ padding: 18, fontSize: 12, color: t.textMuted }}>No items available</div>
            ) : (
              newsItems.map((it: any) => (
                <a
                  key={it.id || it.url}
                  href={it.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'block',
                    padding: '14px 16px',
                    borderBottom: `1px solid ${t.borderLight}`,
                    textDecoration: 'none',
                    color: t.text,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 800, lineHeight: 1.35 }}>{it.title}</div>
                  <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textMuted, marginTop: 5 }}>
                    {it.sourceName || 'Aviation'} {it.publishedAt ? `· ${new Date(it.publishedAt).toLocaleString()}` : ''}
                  </div>
                  {it.snippet && <div style={{ fontSize: 12, color: t.textMid, marginTop: 8, lineHeight: 1.5 }}>{String(it.snippet)}</div>}
                </a>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

