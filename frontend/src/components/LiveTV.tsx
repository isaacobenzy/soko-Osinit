import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { THEMES } from '../themes';
import { api } from '../utils/api';
import { Card, SectionTitle, Spinner, Pill } from './UI';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

type LiveChannel = {
  id: string;
  name: string;
  country?: string;
  region?: string;
  category?: string;
  url: string;
  handle?: string;
  fallbackVideoId?: string;
  hlsUrl?: string;
  useFallbackOnly?: boolean;
  _custom?: boolean;
};

const formatRegionLabel = (region: string | undefined): string => {
  const r = (region || '').toLowerCase();
  if (r === 'ghana') return 'Ghana';
  if (r === 'africa') return 'Africa';
  if (r === 'world') return 'World';
  if (r === 'na') return 'North America';
  if (r === 'eu') return 'Europe';
  if (r === 'latam') return 'Latin America';
  if (r === 'asia') return 'Asia';
  if (r === 'me') return 'Middle East';
  if (r === 'oc') return 'Oceania';
  if (!r) return 'World';
  return r.slice(0, 1).toUpperCase() + r.slice(1);
};

const isLocal = (ch: LiveChannel): boolean => (ch.region || '').toLowerCase() === 'ghana';

const FALLBACK_CHANNELS: LiveChannel[] = [
  { id: 'aljazeera', name: 'Al Jazeera English', region: 'world', country: 'World', category: 'News', url: 'https://www.youtube.com/@AlJazeeraEnglish/live', handle: '@AlJazeeraEnglish' },
 ];

const extractYouTubeVideoId = (src: string): string | null => {
  if (!src) return null;
  try {
    const u = new URL(src);
    if (u.hostname.includes('youtu.be')) {
      const vid = u.pathname.replace(/^\//, '');
      return /^[A-Za-z0-9_-]{11}$/.test(vid) ? vid : null;
    }
    if (u.hostname.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      return v && /^[A-Za-z0-9_-]{11}$/.test(v) ? v : null;
    }
    return null;
  } catch {
    return null;
  }
};

const isHlsSource = (src: string): boolean => {
  const s = (src || '').toLowerCase();
  return s.includes('.m3u8');
};

function HlsVideo({
  src,
  muted,
  onReady,
  onError,
}: {
  src: string;
  muted: boolean;
  onReady: () => void;
  onError: (message: string) => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = muted;
  }, [muted]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let destroyed = false;
    let hls: Hls | null = null;

    const cleanup = () => {
      if (hls) {
        try {
          hls.destroy();
        } catch {
        } finally {
          hls = null;
        }
      }
      try {
        el.pause();
      } catch {
      }
      try {
        el.removeAttribute('src');
        el.load();
      } catch {
      }
    };

    const handleError = () => {
      if (destroyed) return;
      onError('NotSupportedError');
    };

    el.addEventListener('error', handleError);

    try {
      if (el.canPlayType('application/vnd.apple.mpegurl')) {
        el.src = src;
        const play = el.play();
        if (play && typeof (play as Promise<unknown>).catch === 'function') {
          (play as Promise<unknown>).catch(() => {});
        }
        onReady();
      } else if (Hls.isSupported()) {
        hls = new Hls({ enableWorker: true, lowLatencyMode: true });
        hls.attachMedia(el);
        hls.on(Hls.Events.MEDIA_ATTACHED, () => {
          if (destroyed || !hls) return;
          try {
            hls.loadSource(src);
          } catch {
            onError('NotSupportedError');
          }
        });
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (destroyed) return;
          const play = el.play();
          if (play && typeof (play as Promise<unknown>).catch === 'function') {
            (play as Promise<unknown>).catch(() => {});
          }
          onReady();
        });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (destroyed) return;
          if (data?.fatal) onError('NotSupportedError');
        });
      } else {
        onError('NotSupportedError');
      }
    } catch {
      onError('NotSupportedError');
    }

    return () => {
      destroyed = true;
      el.removeEventListener('error', handleError);
      cleanup();
    };
  }, [src, onReady, onError]);

  return (
    <video
      ref={ref}
      muted={muted}
      controls
      playsInline
      style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }}
    />
  );
}

let ytApiLoader: Promise<void> | null = null;
const loadYouTubeIframeApi = (): Promise<void> => {
  if (ytApiLoader) return ytApiLoader;
  ytApiLoader = new Promise<void>((resolve) => {
    if (window.YT?.Player) {
      resolve();
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>('script[data-youtube-iframe-api="1"]');
    if (existing) {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof prev === 'function') prev();
        resolve();
      };
      return;
    }
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.async = true;
    tag.dataset.youtubeIframeApi = '1';
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') prev();
      resolve();
    };
    document.head.appendChild(tag);
  });
  return ytApiLoader;
};

function YouTubeVideo({
  videoId,
  muted,
  onReady,
  onError,
}: {
  videoId: string;
  muted: boolean;
  onReady: () => void;
  onError: (message: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<any>(null);
  const readyRef = useRef(false);
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onReadyRef.current = onReady;
    onErrorRef.current = onError;
  }, [onReady, onError]);

  useEffect(() => {
    let destroyed = false;

    const init = async () => {
      try {
        await loadYouTubeIframeApi();
        if (destroyed) return;

        if (!hostRef.current) return;

        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        playerRef.current = new window.YT.Player(hostRef.current, {
          videoId,
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            origin,
          },
          events: {
            onReady: () => {
              if (destroyed) return;
              readyRef.current = true;
              try {
                if (muted) playerRef.current?.mute?.();
                else playerRef.current?.unMute?.();
                playerRef.current?.playVideo?.();
              } catch {
              }
              onReadyRef.current();
            },
            onError: (evt: any) => {
              if (destroyed) return;
              const code = typeof evt?.data === 'number' ? evt.data : null;
              if (code === 101 || code === 150) onErrorRef.current('EMBED_DISABLED');
              else if (code === 2) onErrorRef.current('INVALID_PARAMETER');
              else if (code === 5) onErrorRef.current('HTML5_ERROR');
              else if (code === 100) onErrorRef.current('VIDEO_NOT_FOUND');
              else onErrorRef.current('Playback error');
            },
          },
        });
      } catch {
        if (!destroyed) onErrorRef.current('Playback error');
      }
    };

    void init();

    return () => {
      destroyed = true;
      try {
        playerRef.current?.destroy?.();
      } catch {
      }
      playerRef.current = null;
      readyRef.current = false;
    };
  }, []);

  useEffect(() => {
    const p = playerRef.current;
    if (!p || !videoId) return;
    try {
      if (readyRef.current && typeof p.loadVideoById === 'function') p.loadVideoById(videoId);
      else if (typeof p.cueVideoById === 'function') p.cueVideoById(videoId);
    } catch {
    }
  }, [videoId]);

  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    try {
      if (muted) p.mute?.();
      else p.unMute?.();
    } catch {
    }
  }, [muted]);

  return <div ref={hostRef} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }} />;
}

const parseCustomChannelInput = (raw: string): { handle?: string; videoId?: string } | null => {
  const v = raw.trim();
  if (!v) return null;
  if (v.startsWith('@')) return { handle: v };
  try {
    const u = new URL(v);
    if (u.hostname.includes('youtu.be')) {
      const vid = u.pathname.replace(/^\//, '');
      return /^[A-Za-z0-9_-]{11}$/.test(vid) ? { videoId: vid } : null;
    }
    if (u.hostname.includes('youtube.com')) {
      const vid = u.searchParams.get('v');
      if (vid && /^[A-Za-z0-9_-]{11}$/.test(vid)) return { videoId: vid };
      const hm = u.pathname.match(/^\/@([\w.-]{3,30})/);
      if (hm) return { handle: `@${hm[1]}` };
    }
  } catch {
    return null;
  }
  return null;
};

const customIdFromInput = (handle?: string, videoId?: string): string => {
  const base = (handle || videoId || '').replace(/^@/, '').toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return `custom-${base || Date.now()}`;
};

export default function LiveTV({ theme }: { theme: string }) {
  const t = THEMES[theme];
  const [channels, setChannels] = useState<LiveChannel[]>(FALLBACK_CHANNELS);
  const [activeChannel, setActiveChannel] = useState<LiveChannel>(FALLBACK_CHANNELS[0]);
  const [playerSrc, setPlayerSrc] = useState<string>(FALLBACK_CHANNELS[0].url);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [hlsSrc, setHlsSrc] = useState<string | null>(null);
  const [channelLiveId, setChannelLiveId] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [errorDetails, setErrorDetails] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [muted, setMuted] = useState(true);
  const [isNarrow, setIsNarrow] = useState(false);
  const [region, setRegion] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [customInput, setCustomInput] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        const res: any = await api.worldmonitorSidebar();
        const liveChannels = (res?.data?.liveChannels || []) as any[];
        const mapped: LiveChannel[] = liveChannels
          .map((c) => {
            const region = typeof c.region === 'string' ? c.region : typeof c.country === 'string' ? c.country : 'world';
            return {
              id: String(c.id ?? ''),
              name: String(c.name ?? ''),
              region: String(region).toLowerCase(),
              country: formatRegionLabel(String(region)),
              category: 'News',
              url: String(c.url ?? c.hlsUrl ?? ''),
              handle: typeof c.handle === 'string' ? c.handle : undefined,
              fallbackVideoId: typeof c.fallbackVideoId === 'string' ? c.fallbackVideoId : undefined,
              hlsUrl: typeof c.hlsUrl === 'string' ? c.hlsUrl : undefined,
              useFallbackOnly: Boolean(c.useFallbackOnly),
            };
          })
          .filter((c) => c.id && c.name && c.url);
        const customRaw = localStorage.getItem('soko-live-channels-custom');
        const customParsed = customRaw ? (JSON.parse(customRaw) as LiveChannel[]) : [];
        const customList = Array.isArray(customParsed)
          ? customParsed
              .map((c) => ({
                id: String((c as any).id ?? ''),
                name: String((c as any).name ?? ''),
                url: String((c as any).url ?? ''),
                handle: typeof (c as any).handle === 'string' ? (c as any).handle : undefined,
                fallbackVideoId: typeof (c as any).fallbackVideoId === 'string' ? (c as any).fallbackVideoId : undefined,
                region: typeof (c as any).region === 'string' ? (c as any).region : 'custom',
                country: formatRegionLabel(typeof (c as any).region === 'string' ? (c as any).region : 'custom'),
                category: 'Custom',
                _custom: true,
              }))
              .filter((c) => c.id && c.name && c.url)
          : [];

        const merged = [...customList, ...(mapped.length > 0 ? mapped : FALLBACK_CHANNELS)];
        setChannels(merged);
        setActiveChannel(merged[0]);
      } catch {
        const merged = [...FALLBACK_CHANNELS];
        setChannels(merged);
        setActiveChannel(merged[0]);
      }
    };
    load();
  }, []);

  useEffect(() => {
    const resolve = async () => {
      setReady(false);
      setError(false);
      setErrorDetails(null);
      setVideoId(null);
      setHlsSrc(null);
      setChannelLiveId(null);

      let src = activeChannel.url;
      let nextChannelLiveId: string | null = null;
      if (activeChannel.hlsUrl) {
        src = activeChannel.hlsUrl;
      } else if (activeChannel.handle && !activeChannel.useFallbackOnly) {
        try {
          const res: any = await api.youtubeLive({ channel: activeChannel.handle });
          const data = (res?.data ?? {}) as any;
          const liveHls = typeof data.hlsUrl === 'string' ? data.hlsUrl : null;
          const liveVid = typeof data.videoId === 'string' ? data.videoId : null;
          const liveChannelId = typeof data.channelId === 'string' ? data.channelId : null;
          if (liveHls && isHlsSource(liveHls)) {
            src = liveHls;
          } else if (liveVid) {
            src = `https://www.youtube.com/watch?v=${liveVid}`;
          } else if (liveChannelId) {
            nextChannelLiveId = liveChannelId;
            src = `https://www.youtube.com/embed/live_stream?channel=${encodeURIComponent(liveChannelId)}`;
          } else if (activeChannel.fallbackVideoId) {
            src = `https://www.youtube.com/watch?v=${activeChannel.fallbackVideoId}`;
          }
        } catch {
          if (activeChannel.fallbackVideoId) {
            src = `https://www.youtube.com/watch?v=${activeChannel.fallbackVideoId}`;
          }
        }
      } else if (activeChannel.handle && activeChannel.fallbackVideoId) {
        src = `https://www.youtube.com/watch?v=${activeChannel.fallbackVideoId}`;
      }

      setPlayerSrc(src);
      setChannelLiveId(nextChannelLiveId);

      if (isHlsSource(src)) {
        setHlsSrc(src);
        return;
      }

      if (nextChannelLiveId) {
        return;
      }

      const vid = extractYouTubeVideoId(src);
      if (!vid) {
        setError(true);
        setErrorDetails('UNSUPPORTED_URL');
        return;
      }
      setVideoId(vid);
    };

    resolve();
  }, [activeChannel.id]);

  const regionOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of channels) {
      const r = String(c.region || '').toLowerCase();
      if (r) set.add(r);
    }
    const list = Array.from(set);
    list.sort();
    return ['all', ...list];
  }, [channels]);

  const visibleChannels = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rf = region.toLowerCase();
    return channels.filter((c) => {
      if (rf !== 'all' && String(c.region || '').toLowerCase() !== rf) return false;
      if (!q) return true;
      const hay = `${c.name} ${c.country || ''} ${c.category || ''} ${c.handle || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [channels, query, region]);

  const safeVisibleChannels = visibleChannels.length > 0 ? visibleChannels : channels;

  useEffect(() => {
    if (safeVisibleChannels.length === 0) return;
    if (safeVisibleChannels.some((c) => c.id === activeChannel.id)) return;
    setActiveChannel(safeVisibleChannels[0]);
    setReady(false);
  }, [region, query, channels]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const update = () => setIsNarrow(mq.matches);
    update();
    if (mq.addEventListener) {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  const addCustomChannel = useCallback(() => {
    setCustomError(null);
    const parsed = parseCustomChannelInput(customInput);
    if (!parsed) {
      setCustomError('Paste a YouTube handle (@Channel) or YouTube URL.');
      return;
    }
    const handle = parsed.handle;
    const videoId = parsed.videoId;
    const id = customIdFromInput(handle, videoId);
    const url = videoId ? `https://www.youtube.com/watch?v=${videoId}` : handle ? `https://www.youtube.com/${handle}/live` : '';
    if (!url) {
      setCustomError('Invalid input.');
      return;
    }

    const name = handle ? handle : `YouTube ${videoId}`;
    const next = [
      { id, name, url, handle: handle || undefined, fallbackVideoId: videoId || undefined, region: 'custom', country: 'Custom', category: 'Custom', _custom: true },
      ...channels,
    ].filter((c, idx, arr) => arr.findIndex((x) => x.id === c.id) === idx);

    const customList = next.filter((c) => c._custom).map((c) => ({
      id: c.id,
      name: c.name,
      url: c.url,
      handle: c.handle,
      fallbackVideoId: c.fallbackVideoId,
      region: c.region,
    }));
    localStorage.setItem('soko-live-channels-custom', JSON.stringify(customList));
    setChannels(next);
    setActiveChannel(next[0]);
    setCustomInput('');
  }, [customInput, channels]);

  const removeCustomChannel = useCallback(
    (id: string) => {
      const next = channels.filter((c) => c.id !== id);
      const customList = next.filter((c) => c._custom).map((c) => ({
        id: c.id,
        name: c.name,
        url: c.url,
        handle: c.handle,
        fallbackVideoId: c.fallbackVideoId,
        region: c.region,
      }));
      localStorage.setItem('soko-live-channels-custom', JSON.stringify(customList));
      setChannels(next);
      if (activeChannel.id === id && next.length > 0) setActiveChannel(next[0]);
    },
    [channels, activeChannel.id],
  );

  if (!mounted) return null;

  return (
    <div
      className="animate-fadeIn"
      style={{
        height: 'calc(100vh - 58px)',
        overflow: 'hidden',
        padding: '24px 20px',
        maxWidth: 1200,
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: 20,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <SectionTitle icon="📺" title="Live TV Monitoring" theme={theme} />
          <div style={{ fontSize: 12, color: t.textMuted, marginTop: 4 }}>Real-time broadcast monitoring for open source intelligence.</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search channels..."
            style={{
              padding: '8px 12px',
              borderRadius: 999,
              border: `1px solid ${t.border}`,
              background: t.surfaceAlt,
              color: t.text,
              fontFamily: "'Sora',sans-serif",
              fontSize: 12,
              outline: 'none',
              width: 220,
              maxWidth: '50vw',
            }}
          />
          <select
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            style={{
              padding: '8px 12px',
              borderRadius: 999,
              border: `1px solid ${t.border}`,
              background: t.surfaceAlt,
              color: t.text,
              fontFamily: "'JetBrains Mono',monospace",
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: 0.4,
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            {regionOptions.map((r) => (
              <option key={r} value={r}>
                {r === 'all' ? 'ALL REGIONS' : formatRegionLabel(r)}
              </option>
            ))}
          </select>
          <Pill label="LIVE" color={t.riskHigh} theme={theme} />
          <button
            onClick={() => setMuted((m) => !m)}
            style={{
              padding: '6px 12px',
              borderRadius: 20,
              border: 'none',
              background: muted ? t.surfaceAlt : t.accent,
              color: muted ? t.textMuted : '#fff',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              transition: 'all 0.2s',
            }}
          >
            {muted ? '🔇 MUTED' : '🔊 UNMUTED'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 20, flex: 1, minHeight: 0, flexDirection: isNarrow ? 'column' : 'row' }}>
        <Card
          theme={theme}
          style={{
            width: isNarrow ? '100%' : 280,
            maxHeight: isNarrow ? 260 : undefined,
            display: 'flex',
            flexDirection: 'column',
            padding: 0,
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: '12px 16px', borderBottom: `1px solid ${t.border}`, background: t.surfaceAlt, fontSize: 12, fontWeight: 700, color: t.textSub, letterSpacing: 1 }}>
            CHANNELS
          </div>
          <div style={{ padding: '10px 12px', borderBottom: `1px solid ${t.border}`, display: 'flex', flexDirection: 'column', gap: 8, background: t.surface }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                placeholder="Add YouTube @handle or URL"
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: `1px solid ${t.border}`,
                  background: t.bg,
                  color: t.text,
                  fontFamily: "'Sora',sans-serif",
                  fontSize: 12,
                  outline: 'none',
                }}
              />
              <button
                onClick={addCustomChannel}
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: `1px solid ${t.border}`,
                  background: t.accentGrad,
                  color: '#fff',
                  cursor: 'pointer',
                  fontFamily: "'Sora',sans-serif",
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                Add
              </button>
            </div>
            {customError && <div style={{ color: t.riskHigh, fontSize: 11 }}>{customError}</div>}
          </div>
          <div className="scrollInvisible" style={{ flex: 1, overflowY: 'auto', padding: '8px 0' }}>
            {safeVisibleChannels.map((ch) => {
              const isActive = activeChannel.id === ch.id;
              return (
                <div
                  key={ch.id}
                  onClick={() => {
                    setActiveChannel(ch);
                    setReady(false);
                  }}
                  style={{
                    padding: '10px 16px',
                    cursor: 'pointer',
                    background: isActive ? `${t.accent}18` : 'transparent',
                    borderLeft: `3px solid ${isActive ? t.accent : 'transparent'}`,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    transition: 'all 0.1s',
                  }}
                  onMouseEnter={(e: any) => !isActive && (e.currentTarget.style.background = t.surfaceAlt)}
                  onMouseLeave={(e: any) => !isActive && (e.currentTarget.style.background = 'transparent')}
                >
                  <div
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 6,
                      background: t.surface,
                      border: `1px solid ${t.border}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 10,
                      fontWeight: 700,
                      color: t.textMuted,
                    }}
                  >
                    {isLocal(ch) ? '🇬🇭' : '🌐'}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: isActive ? 700 : 400, color: isActive ? t.accent : t.text }}>{ch.name}</div>
                    <div style={{ fontSize: 10, color: t.textMuted }}>
                      {ch.category} · {ch.country}
                    </div>
                  </div>

                  {ch._custom && (
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        removeCustomChannel(ch.id);
                      }}
                      style={{
                        background: 'transparent',
                        border: `1px solid ${t.border}`,
                        color: t.textSub,
                        borderRadius: 10,
                        padding: '3px 7px',
                        cursor: 'pointer',
                        fontFamily: "'JetBrains Mono',monospace",
                        fontSize: 10,
                      }}
                    >
                      remove
                    </button>
                  )}
                  {isActive && <div style={{ width: 6, height: 6, borderRadius: '50%', background: t.riskHigh, boxShadow: `0 0 8px ${t.riskHigh}` }} />}
                </div>
              );
            })}
          </div>
        </Card>

        <Card theme={theme} style={{ flex: 1, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', background: '#000', minHeight: isNarrow ? 320 : undefined }}>
          <div style={{ flex: 1, position: 'relative' }}>
            {mounted && !error && hlsSrc && (
              <HlsVideo
                src={hlsSrc}
                muted={muted}
                onReady={() => setReady(true)}
                onError={(msg) => {
                  setError(true);
                  setErrorDetails(msg);
                }}
              />
            )}

            {mounted && !error && !hlsSrc && channelLiveId && (
              <iframe
                key={`${channelLiveId}-${muted ? 'm' : 'u'}`}
                src={`https://www.youtube.com/embed/live_stream?channel=${encodeURIComponent(channelLiveId)}&autoplay=1&mute=${muted ? 1 : 0}&playsinline=1&rel=0&modestbranding=1`}
                style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 0 }}
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
                onLoad={() => setReady(true)}
              />
            )}

            {mounted && !error && !hlsSrc && videoId && (
              <YouTubeVideo
                videoId={videoId}
                muted={muted}
                onReady={() => setReady(true)}
                onError={(msg) => {
                  setError(true);
                  setErrorDetails(msg);
                }}
              />
            )}

            {!ready && !error && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#000', zIndex: 10 }}>
                <Spinner size={40} color={t.accent} />
                <div style={{ marginTop: 16, color: t.textMuted, fontSize: 12 }}>Connecting to {activeChannel.name}...</div>
              </div>
            )}

            {error && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#111', zIndex: 10 }}>
                <div style={{ fontSize: 40, marginBottom: 16 }}>⚠</div>
                <div style={{ color: t.text, fontWeight: 600 }}>Stream Unavailable</div>
                <div style={{ color: t.textMuted, fontSize: 13, marginTop: 8, maxWidth: 300, textAlign: 'center' }}>
                  {errorDetails === 'UNSUPPORTED_URL'
                    ? 'This stream cannot be embedded. Open it directly.'
                    : errorDetails === 'EMBED_DISABLED'
                      ? 'This stream is blocked from being embedded by the publisher (YouTube error 101/150). Open it directly.'
                      : errorDetails?.includes('NotSupportedError')
                      ? 'This stream URL is not playable in the browser (unsupported source/format).'
                      : 'The broadcast may be offline or restricted in your region.'}
                </div>
                <a
                  href={playerSrc || activeChannel.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ marginTop: 20, padding: '8px 16px', borderRadius: 6, background: t.surfaceAlt, color: t.accent, textDecoration: 'none', fontSize: 12 }}
                >
                  Open on YouTube ↗
                </a>
              </div>
            )}
          </div>

          <div style={{ padding: '12px 20px', background: t.surface, borderTop: `1px solid ${t.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: t.text }}>{activeChannel.name}</div>
              <div style={{ fontSize: 11, color: t.textMuted }}>Source: {hlsSrc ? 'HLS' : channelLiveId ? 'YouTube Channel Live' : 'YouTube Live'}</div>
            </div>
            <div style={{ display: 'flex', gap: 12 }} />
          </div>
        </Card>
      </div>
    </div>
  );
}
