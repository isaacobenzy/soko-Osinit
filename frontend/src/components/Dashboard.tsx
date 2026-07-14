import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { THEMES } from '../themes';
import { api, type Investigation } from '../utils/api';
import { Card, SectionTitle, Spinner, Btn } from './UI';
import { NewsWidget } from './RssFeeds';

export default function Dashboard({ theme }: { theme: string }) {
  const t = THEMES[theme];
  const navigate = useNavigate();

  const investigationsQuery = useQuery({
    queryKey: ['investigations'],
    queryFn: () => api.listInvestigations(),
    staleTime: 10_000,
  });

  const aviationNewsQuery = useQuery({
    queryKey: ['aviationNews'],
    queryFn: () => api.aviationNews({ maxItems: 6, windowHours: 24 }),
    staleTime: 10_000,
  });

  const investigations: Investigation[] = investigationsQuery.data?.data ?? [];
  const aviationItems = (aviationNewsQuery.data as any)?.data?.items ?? [];

  const total = investigations.length;
  const completed = investigations.filter((i) => i.status === 'completed').length;
  const running = investigations.filter((i) => i.status === 'running').length;
  const failed = investigations.filter((i) => i.status === 'failed').length;

  const recentInvestigations = investigations.slice(0, 5);

  return (
    <div className="animate-fadeIn" style={{ padding: '24px 20px', maxWidth: 1200, margin: '0 auto' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16, marginBottom: 24 }}>
        {[
          { label: 'Total Cases', value: total, icon: '◎', color: t.text },
          { label: 'Completed', value: completed, icon: '✓', color: t.success },
          { label: 'Running', value: running, icon: '⚡', color: t.accent },
          { label: 'Failed', value: failed, icon: '⚠', color: t.riskHigh },
        ].map((s) => (
          <div
            key={s.label}
            style={{
              background: t.surface,
              border: `1px solid ${t.border}`,
              borderRadius: 12,
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div
                style={{
                  fontFamily: "'JetBrains Mono',monospace",
                  fontSize: 10,
                  color: t.textSub,
                  letterSpacing: 1,
                  textTransform: 'uppercase',
                }}
              >
                {s.label}
              </div>
              <div style={{ color: s.color, opacity: 0.7 }}>{s.icon}</div>
            </div>
            <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 32, fontWeight: 700, color: s.color, lineHeight: 1 }}>
              {s.value}
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card theme={theme} style={{ padding: 0, overflow: 'hidden' }}>
            <div
              style={{
                padding: '16px 20px',
                borderBottom: `1px solid ${t.borderLight}`,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <SectionTitle icon="Recent Activity" title="Recent Activity" theme={theme} />
              <Btn variant="secondary" size="sm" theme={theme} onClick={() => navigate('/investigations')}>
                View All
              </Btn>
            </div>

            {investigationsQuery.isLoading ? (
              <div style={{ padding: 40, display: 'flex', justifyContent: 'center' }}>
                <Spinner size={24} color={t.textMuted} />
              </div>
            ) : recentInvestigations.length === 0 ? (
              <div style={{ padding: 30, textAlign: 'center', color: t.textMuted, fontSize: 13 }}>No recent activity</div>
            ) : (
              <div>
                {recentInvestigations.map((inv) => (
                  <div
                    key={inv.id}
                    onClick={() => navigate(`/case/${inv.id}`)}
                    style={{
                      padding: '12px 20px',
                      borderBottom: `1px solid ${t.borderLight}`,
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      transition: 'background 0.1s',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = t.rowHover;
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14, color: t.text }}>@{inv.username}</div>
                      <div style={{ fontSize: 11, color: t.textMuted, fontFamily: "'JetBrains Mono',monospace" }}>
                        {inv.created_at ? new Date(inv.created_at).toLocaleDateString() : ''}
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: 10,
                        padding: '2px 8px',
                        borderRadius: 4,
                        background: inv.status === 'completed' ? `${t.success}22` : `${t.accent}22`,
                        color: inv.status === 'completed' ? t.success : t.accent,
                        border: `1px solid ${inv.status === 'completed' ? t.success : t.accent}44`,
                      }}
                    >
                      {inv.status}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card theme={theme} style={{ padding: 0, overflow: 'hidden' }}>
            <div
              style={{
                padding: '16px 20px',
                borderBottom: `1px solid ${t.borderLight}`,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <SectionTitle icon="📰" title="Live Intelligence Feed" theme={theme} />
              <Btn variant="secondary" size="sm" theme={theme} onClick={() => navigate('/rss')}>
                Full Feed
              </Btn>
            </div>
            <NewsWidget theme={theme} />
          </Card>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card theme={theme} style={{ padding: '20px' }}>
            <SectionTitle icon="⚡" title="Quick Actions" theme={theme} />
            <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
              <Btn variant="primary" theme={theme} onClick={() => navigate('/new')} style={{ justifyContent: 'center' }}>
                Start New Investigation
              </Btn>
              <Btn variant="secondary" theme={theme} onClick={() => navigate('/phone')} style={{ justifyContent: 'center' }}>
                Phone Lookup
              </Btn>
              <Btn variant="secondary" theme={theme} onClick={() => navigate('/ip')} style={{ justifyContent: 'center' }}>
                IP Intelligence
              </Btn>
            </div>
          </Card>

          <Card theme={theme} style={{ padding: '20px' }}>
            <SectionTitle icon="✈" title="Aviation Headlines" theme={theme} />
            {aviationNewsQuery.isLoading ? (
              <div style={{ padding: 12, display: 'flex', justifyContent: 'center' }}>
                <Spinner size={18} color={t.textMuted} />
              </div>
            ) : aviationItems.length === 0 ? (
              <div style={{ marginTop: 12, fontSize: 12, color: t.textMuted }}>No items available</div>
            ) : (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {aviationItems.slice(0, 6).map((it: any) => (
                  <a
                    key={it.id || it.url}
                    href={it.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ textDecoration: 'none', color: t.text }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.35 }}>{it.title}</div>
                    <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textMuted, marginTop: 3 }}>
                      {it.sourceName || 'Aviation'} {it.publishedAt ? `· ${new Date(it.publishedAt).toLocaleDateString()}` : ''}
                    </div>
                  </a>
                ))}
              </div>
            )}
          </Card>

          <Card theme={theme} style={{ padding: '20px' }}>
            <SectionTitle icon="📡" title="System Status" theme={theme} />
            <div style={{ marginTop: 16, fontSize: 13, color: t.textMid }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span>Backend API</span>
                <span style={{ color: t.success }}>● Online</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span>Database</span>
                <span style={{ color: t.success }}>● Connected</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Version</span>
                <span style={{ fontFamily: "'JetBrains Mono',monospace" }}>v1.0.0</span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
