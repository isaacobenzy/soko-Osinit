import { useEffect, useState } from 'react';
import { THEMES } from '../themes';
import { api, apiFetch, getApiBaseUrl } from '../utils/api';
import { Card, SectionTitle, Spinner } from './UI';

type FeedSource = { id: string; label: string; icon: string; category: string; url: string };

const PRESET_FEEDS: FeedSource[] = [
  { id: 'bbc', label: 'BBC World News', icon: '🌍', category: 'News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { id: 'aljazeera', label: 'Al Jazeera', icon: '📡', category: 'Conflict', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
  { id: 'joynews', label: 'Joy News Ghana', icon: '🇬🇭', category: 'News', url: 'https://www.myjoyonline.com/feed' },
  { id: 'secweek', label: 'Security Week', icon: '🛡️', category: 'Security', url: 'https://feeds.feedburner.com/securityweek' },
  { id: 'bellingcat', label: 'Bellingcat', icon: '🔍', category: 'OSINT', url: 'https://www.bellingcat.com/feed/' },
];

const feedIcon = (category: string): string => {
  const c = (category || '').toLowerCase();
  if (c.includes('ghana')) return '🇬🇭';
  if (c.includes('conflict')) return '📡';
  if (c.includes('security') || c.includes('cyber')) return '🛡️';
  if (c.includes('osint')) return '🔍';
  if (c.includes('africa')) return '🌍';
  return '📰';
};

const isLocalFeed = (f: FeedSource): boolean => {
  const c = (f.category || '').toLowerCase();
  const l = (f.label || '').toLowerCase();
  return c.includes('ghana') || l.includes('ghana');
};

export async function fetchRssFeed(url: string, count = 10) {
  const normalizeEntries = (items: any[]) =>
    (items || []).slice(0, count).map((item: any) => ({
      ...item,
      published: item.published || item.pubDate || item.updated || '',
      summary: item.summary || item.description || '',
      description: item.description || item.summary || '',
    }));

  try {
    getApiBaseUrl();
    const data: any = await apiFetch(`/api/rss/fetch?url=${encodeURIComponent(url)}&count=${count}`);
    if (data?.status !== 'ok') throw new Error(data?.error || 'Fetch failed');
    return { status: 'ok', feed: data.feed, entries: normalizeEntries(data.items || data.entries || []) };
  } catch {
    return { status: 'ok', feed: { title: '', link: '', description: '' }, entries: [] };
  }
}

export function NewsWidget({ theme }: { theme: string }) {
  const t = THEMES[theme];
  const [news, setNews] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        let sources: FeedSource[] = [PRESET_FEEDS[0], PRESET_FEEDS[1], PRESET_FEEDS[2], PRESET_FEEDS[4]];
        try {
          const res: any = await api.worldmonitorSidebar();
          const rssFeeds = (res?.data?.rssFeeds || []) as any[];
          const mapped: FeedSource[] = rssFeeds
            .map((f) => ({
              id: String(f.id ?? ''),
              label: String(f.name ?? ''),
              icon: feedIcon(String(f.category ?? '')),
              category: String(f.category ?? 'News'),
              url: String(f.url ?? ''),
            }))
            .filter((f) => f.id && f.label && f.url);
          if (mapped.length > 0) sources = mapped.slice(0, 4);
        } catch {
          sources = sources;
        }
        const results = await Promise.all(sources.map((s) => fetchRssFeed(s.url, 2).catch(() => ({ entries: [] }))));

        const allItems = results
          .flatMap((r: any, i: number) =>
            (r.entries || []).map((e: any) => ({
              ...e,
              source: sources[i].label,
              icon: sources[i].icon,
              color: getCategoryColor(sources[i].category),
            })),
          )
          .sort((a: any, b: any) => new Date(b.published).getTime() - new Date(a.published).getTime());

        setNews(allItems);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading) {
    return (
      <div style={{ padding: 30, display: 'flex', justifyContent: 'center' }}>
        <Spinner size={20} color={t.textMuted} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {news.map((item: any, i: number) => (
        <a
          key={i}
          href={item.link}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            padding: '12px 16px',
            borderBottom: `1px solid ${t.borderLight}`,
            textDecoration: 'none',
            display: 'block',
            transition: 'background 0.1s',
          }}
          onMouseEnter={(e: any) => {
            e.currentTarget.style.background = t.rowHover;
          }}
          onMouseLeave={(e: any) => {
            e.currentTarget.style.background = 'transparent';
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span style={{ fontSize: 14 }}>{item.icon}</span>
            <span style={{ fontSize: 10, fontWeight: 700, color: item.color, fontFamily: "'JetBrains Mono',monospace", textTransform: 'uppercase' }}>
              {item.source}
            </span>
            <span style={{ fontSize: 10, color: t.textMuted }}>• {formatDate(item.published)}</span>
          </div>
          <div style={{ fontSize: 13, color: t.text, fontWeight: 600, lineHeight: 1.4 }}>{item.title}</div>
        </a>
      ))}
    </div>
  );
}

export default function RssFeeds({ theme }: { theme: string }) {
  const t = THEMES[theme];
  const [feeds, setFeeds] = useState<FeedSource[]>(PRESET_FEEDS);
  const [activeFeed, setActiveFeed] = useState<FeedSource>(PRESET_FEEDS[0]);
  const [articles, setArticles] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [scope, setScope] = useState<'all' | 'local' | 'international'>('all');
  const [query, setQuery] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customName, setCustomName] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    const loadSources = async () => {
      try {
        const res: any = await api.worldmonitorSidebar();
        const rssFeeds = (res?.data?.rssFeeds || []) as any[];
        const mapped: FeedSource[] = rssFeeds
          .map((f) => ({
            id: String(f.id ?? ''),
            label: String(f.name ?? ''),
            icon: feedIcon(String(f.category ?? '')),
            category: String(f.category ?? 'News'),
            url: String(f.url ?? ''),
          }))
          .filter((f) => f.id && f.label && f.url);

        if (mapped.length === 0) return;
        const customRaw = localStorage.getItem('soko-custom-rss-feeds');
        const customParsed = customRaw ? (JSON.parse(customRaw) as any[]) : [];
        const customFeeds: FeedSource[] = Array.isArray(customParsed)
          ? customParsed
              .map((x) => ({
                id: String(x?.id ?? ''),
                label: String(x?.label ?? ''),
                icon: '⭐',
                category: String(x?.category ?? 'Custom'),
                url: String(x?.url ?? ''),
                _custom: true,
              }))
              .filter((f) => f.id && f.label && f.url)
          : [];

        const merged = [
          ...customFeeds,
          ...mapped,
          ...PRESET_FEEDS.filter((p) => !mapped.some((m) => m.url === p.url)),
        ];
        setFeeds(merged);
        setActiveFeed((prev) => (merged.some((f) => f.id === prev.id) ? prev : merged[0]));
      } catch {
        setFeeds(PRESET_FEEDS);
      }
    };
    loadSources();
  }, []);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const data: any = await fetchRssFeed(activeFeed.url, 20);
        setArticles(data.entries || []);
      } catch {
        setArticles([]);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [activeFeed]);

  const visibleFeeds = (() => {
    let list = feeds;
    if (scope === 'local') list = list.filter(isLocalFeed);
    if (scope === 'international') list = list.filter((f) => !isLocalFeed(f));
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((f) => `${f.label} ${f.category} ${f.url}`.toLowerCase().includes(q));
    }
    return list;
  })();

  const safeVisibleFeeds = visibleFeeds.length > 0 ? visibleFeeds : feeds;

  useEffect(() => {
    if (safeVisibleFeeds.length === 0) return;
    if (safeVisibleFeeds.some((f) => f.id === activeFeed.id)) return;
    setActiveFeed(safeVisibleFeeds[0]);
  }, [scope, feeds, query]);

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
          <SectionTitle icon="📡" title="Intelligence Feeds" theme={theme} />
          <div style={{ fontSize: 12, color: t.textMuted, marginTop: 4 }}>Aggregated news from open sources.</div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center' }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search feeds..."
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
              maxWidth: '55vw',
            }}
          />
          <div style={{ display: 'flex', gap: 6, padding: 4, borderRadius: 999, background: t.surfaceAlt, border: `1px solid ${t.border}` }}>
            {[
              { key: 'all' as const, label: 'All' },
              { key: 'local' as const, label: 'Local' },
              { key: 'international' as const, label: 'International' },
            ].map((x) => {
              const active = scope === x.key;
              return (
                <button
                  key={x.key}
                  onClick={() => setScope(x.key)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 999,
                    border: 'none',
                    background: active ? t.accent : 'transparent',
                    color: active ? '#fff' : t.textMuted,
                    fontFamily: "'JetBrains Mono',monospace",
                    fontSize: 10,
                    fontWeight: 800,
                    letterSpacing: 0.6,
                    cursor: 'pointer',
                    transition: 'all 0.15s',
                  }}
                >
                  {x.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 20, flex: 1, minHeight: 0, flexDirection: isNarrow ? 'column' : 'row' }}>
        <Card theme={theme} style={{ width: isNarrow ? '100%' : 260, maxHeight: isNarrow ? 260 : undefined, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '12px 16px', borderBottom: `1px solid ${t.border}`, background: t.surfaceAlt, fontSize: 11, fontWeight: 700, color: t.textSub }}>
            SOURCES
          </div>
          <div style={{ padding: '10px 12px', borderBottom: `1px solid ${t.border}`, display: 'flex', flexDirection: 'column', gap: 8, background: t.surface }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="Add RSS URL (https://...)"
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
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Optional name"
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
                onClick={() => {
                  setCustomError(null);
                  const url = customUrl.trim();
                  if (!url.startsWith('http')) {
                    setCustomError('Enter a valid URL starting with http(s).');
                    return;
                  }
                  const idBase = url.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || String(Date.now());
                  const id = `custom-${idBase}`;
                  const label = customName.trim() || url.replace(/^https?:\/\//, '').slice(0, 42);
                  const next = [{ id, label, icon: '⭐', category: 'Custom', url, _custom: true }, ...feeds].filter(
                    (f, idx, arr) => arr.findIndex((x) => x.url === f.url) === idx,
                  );
                  const stored = next
                    .filter((f) => (f as any)._custom)
                    .map((f) => ({ id: f.id, label: f.label, url: f.url, category: f.category }));
                  localStorage.setItem('soko-custom-rss-feeds', JSON.stringify(stored));
                  setFeeds(next);
                  setActiveFeed(next[0]);
                  setCustomUrl('');
                  setCustomName('');
                }}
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
            {safeVisibleFeeds.map((feed) => {
              const isActive = activeFeed.id === feed.id;
              return (
                <div
                  key={feed.id}
                  onClick={() => setActiveFeed(feed)}
                  style={{
                    padding: '10px 16px',
                    cursor: 'pointer',
                    background: isActive ? `${t.accent}18` : 'transparent',
                    borderLeft: `3px solid ${isActive ? t.accent : 'transparent'}`,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <div style={{ fontSize: 16 }}>{feed.icon}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: isActive ? 600 : 400, color: isActive ? t.accent : t.text }}>{feed.label}</div>
                    <div style={{ fontSize: 10, color: t.textMuted }}>{feed.category}</div>
                  </div>
                  {(feed as any)._custom && (
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const next = feeds.filter((f) => f.id !== feed.id);
                        const stored = next
                          .filter((f) => (f as any)._custom)
                          .map((f) => ({ id: f.id, label: f.label, url: f.url, category: f.category }));
                        localStorage.setItem('soko-custom-rss-feeds', JSON.stringify(stored));
                        setFeeds(next);
                        if (activeFeed.id === feed.id && next.length > 0) setActiveFeed(next[0]);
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
                </div>
              );
            })}
          </div>
        </Card>

        <Card theme={theme} style={{ flex: 1, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: isNarrow ? 420 : undefined }}>
          <div style={{ padding: '12px 20px', borderBottom: `1px solid ${t.border}`, background: t.surfaceAlt, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: t.text }}>{activeFeed.label}</div>
            {loading && <Spinner size={14} color={t.textMuted} />}
          </div>

          <div className="scrollInvisible" style={{ flex: 1, overflowY: 'auto' }}>
            {articles.map((item: any, i: number) => (
              <a
                key={i}
                href={item.link}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  padding: '16px 20px',
                  borderBottom: `1px solid ${t.borderLight}`,
                  textDecoration: 'none',
                  display: 'block',
                  transition: 'background 0.1s',
                }}
                onMouseEnter={(e: any) => {
                  e.currentTarget.style.background = t.rowHover;
                }}
                onMouseLeave={(e: any) => {
                  e.currentTarget.style.background = 'transparent';
                }}
              >
                <div style={{ fontSize: 15, fontWeight: 600, color: t.text, marginBottom: 6, lineHeight: 1.4 }}>{item.title}</div>
                <div
                  style={
                    {
                      fontSize: 13,
                      color: t.textMid,
                      lineHeight: 1.5,
                      marginBottom: 8,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    } as any
                  }
                >
                  {stripHtml(item.summary || item.description)}
                </div>
                <div style={{ fontSize: 11, color: t.textMuted }}>{formatDate(item.published)}</div>
              </a>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

function getCategoryColor(cat: string) {
  const map: Record<string, string> = { News: '#3b82f6', Conflict: '#ef4444', Security: '#10b981', OSINT: '#8b5cf6' };
  return map[cat] || '#6b7280';
}

function stripHtml(html = '') {
  return html.replace(/<[^>]*>/g, '').replace(/&[a-z]+;/gi, ' ').trim();
}

function formatDate(dateStr: string) {
  if (!dateStr) return '';
  try {
    return new Date(dateStr).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return dateStr;
  }
}
