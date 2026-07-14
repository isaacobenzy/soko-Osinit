import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { THEMES } from '../themes';
import { api } from '../utils/api';
import { Alert, Btn, Card, DataTable, EmptyState, Pill, ProgressBar, RiskBadge, SectionTitle, Spinner, StatusBadge, TabBar } from './UI';
import GraphView from './GraphView';
import SimpleGraph from './SimpleGraph';
import { siDiscord, siFacebook, siGithub, siInstagram, siMedium, siPinterest, siReddit, siSnapchat, siTelegram, siTiktok, siTumblr, siTwitch, siX, siYoutube } from 'simple-icons/icons';

const POLL_INTERVAL = 5000;

const LIGHT_TABS = [
  { key: 'usernames', icon: '◉', label: 'Profiles' },
  { key: 'graph', icon: '⬡', label: 'Graph' },
];

const DEEP_TABS = [
  { key: 'overview', icon: '◎', label: 'Overview' },
  { key: 'usernames', icon: '◉', label: 'Profiles' },
  { key: 'emails', icon: '✉', label: 'Emails' },
  { key: 'mentions', icon: '◇', label: 'Mentions' },
  { key: 'graph', icon: '⬡', label: 'Graph' },
  { key: 'risk', icon: '⚠', label: 'Risk' },
];

export default function CasePage({ theme }: { theme: string }) {
  const t = THEMES[theme];
  const { id: caseId } = useParams();
  const navigate = useNavigate();

  const [tab, setTab] = useState<string | null>(null);
  const [caseData, setCaseData] = useState<any | null>(null);
  const [result, setResult] = useState<any | null>(null);
  const [graphData, setGraphData] = useState<any | null>(null);
  const [graphStats, setGraphStats] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [polling, setPolling] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const res: any = await api.getStatus(caseId as string);
      const d = res.data || {};
      const normalizedStatus = d.status?.includes('complete') ? 'completed' : d.status;
      const displayData = { ...d, status: normalizedStatus };
      setCaseData(displayData);
      return normalizedStatus as string;
    } catch (e: any) {
      setError(`Failed to load case: ${e.message}`);
      return 'error';
    }
  }, [caseId]);

  const fetchResult = useCallback(async () => {
    try {
      const [resResult, resGraph, resStats] = await Promise.all([
        api.getResult(caseId as string),
        api.getGraph(caseId as string).catch(() => ({ graph: null })),
        api.getGraphStats(caseId as string).catch(() => ({ statistics: null })),
      ]);
      setResult(resResult as any);
      setGraphData((resGraph as any).graph || null);
      setGraphStats((resStats as any).statistics || null);
    } catch (e: any) {
      setError(`Failed to load results: ${e.message}`);
    }
  }, [caseId]);

  useEffect(() => {
    let pollTimer: any;
    let active = true;

    const isComplete = (status: string) => status === 'completed' || status === 'light_complete' || status === 'deep_complete';
    const isRunning = (status: string) => status === 'running' || status === 'pending' || status === 'created';

    const init = async () => {
      setLoading(true);
      const status = await fetchStatus();
      setLoading(false);

      if (isComplete(status)) {
        await fetchResult();
      } else if (isRunning(status)) {
        setPolling(true);
        const poll = async () => {
          if (!active) return;
          const s = await fetchStatus();
          if (isComplete(s)) {
            setPolling(false);
            await fetchResult();
          } else if (isRunning(s)) {
            pollTimer = setTimeout(poll, POLL_INTERVAL);
          } else {
            setPolling(false);
          }
        };
        pollTimer = setTimeout(poll, POLL_INTERVAL);
      }
    };

    init();
    return () => {
      active = false;
      clearTimeout(pollTimer);
    };
  }, [caseId, fetchStatus, fetchResult]);

  const scanType = caseData?.scan_type || 'light';
  const findings = result?.data?.findings || [];
  const platforms = findings.filter((f: any) => f.found);
  const emails = result?.data?.emails || [];
  const mentions = result?.data?.mentions || [];

  useEffect(() => {
    if (!tab && caseData) {
      setTab(scanType === 'deep' ? 'overview' : 'usernames');
    }
  }, [caseData, scanType, tab]);

  const baseTabs = scanType === 'deep' ? DEEP_TABS : LIGHT_TABS;
  const activeTabs = baseTabs.map((tb: any) => {
    const counts: any = { usernames: platforms.length, emails: emails.length, mentions: mentions.length };
    return counts[tb.key] !== undefined ? { ...tb, count: counts[tb.key] } : tb;
  });

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', gap: 20 }}>
        <Spinner size={48} color={t.accent} />
        <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 14, color: t.textMuted }}>Loading investigation…</div>
      </div>
    );
  }

  if (error && !caseData) {
    return (
      <div style={{ padding: 40 }}>
        <Alert type="danger" theme={theme}>
          {error}
        </Alert>
        <Btn theme={theme} variant="secondary" onClick={() => navigate('/')} style={{ marginTop: 16 }}>
          ← Back to Dashboard
        </Btn>
      </div>
    );
  }

  const currentTab = tab || (scanType === 'deep' ? 'overview' : 'usernames');

  return (
    <div className="animate-fadeIn" style={{ padding: '24px 20px', maxWidth: 1200, margin: '0 auto' }}>
      <div style={{ marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <button onClick={() => navigate('/')} style={{ background: 'none', border: 'none', color: t.textMuted, cursor: 'pointer', fontSize: 13, fontFamily: "'Sora',sans-serif", padding: 0 }}>
            ← Dashboard
          </button>
          <span style={{ color: t.borderLight }}>·</span>
          <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: t.textSub }}>{caseId}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <h1 style={{ fontFamily: "'Sora',sans-serif", fontWeight: 900, fontSize: 22, color: t.text, margin: 0 }}>@{caseData?.username || '—'}</h1>
            <StatusBadge status={caseData?.status} theme={theme} />
            {caseData?.risk_level && <RiskBadge level={caseData.risk_level} theme={theme} />}
            <ScanTypePill scanType={scanType} theme={theme} />
          </div>

          <div style={{ display: 'flex', gap: 12 }}>
            {caseData?.risk_score !== undefined && (
              <MetaChip
                label="RISK SCORE"
                value={caseData.risk_score}
                color={caseData.risk_score >= 67 ? t.riskHigh : caseData.risk_score >= 34 ? t.riskMed : t.riskLow}
                theme={theme}
              />
            )}
            <MetaChip label="PLATFORMS" value={platforms.length} theme={theme} />
            {scanType === 'deep' && emails.length > 0 && <MetaChip label="EMAILS" value={emails.length} theme={theme} />}
          </div>
        </div>
      </div>

      {polling && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', marginBottom: 16, background: `${t.riskMed}11`, border: `1px solid ${t.riskMed}33`, borderRadius: 8 }}>
          <Spinner size={14} color={t.riskMed} />
          <span style={{ fontFamily: "'Sora',sans-serif", fontSize: 13, color: t.riskMed }}>Scan in progress — polling for results…</span>
        </div>
      )}

      {error && (
        <Alert type="danger" theme={theme} style={{ marginBottom: 16 }}>
          {error}
        </Alert>
      )}

      <TabBar tabs={activeTabs} active={currentTab} onChange={setTab} theme={theme} />

      <div className="animate-fadeIn" key={currentTab}>
        {currentTab === 'overview' && scanType === 'deep' && <OverviewTab caseData={caseData} result={result} graphStats={graphStats} theme={theme} />}
        {currentTab === 'usernames' && <ProfilesTab findings={findings} targetUsername={caseData?.username} theme={theme} />}
        {currentTab === 'emails' && <EmailsTab emails={emails} theme={theme} />}
        {currentTab === 'mentions' && <MentionsTab mentions={mentions} theme={theme} />}
        {currentTab === 'graph' && (
          <GraphTab scanType={scanType} findings={findings} targetUsername={caseData?.username} graphData={graphData} graphStats={graphStats} theme={theme} />
        )}
        {currentTab === 'risk' && scanType === 'deep' && <RiskTab caseData={caseData} result={result} theme={theme} />}
      </div>
    </div>
  );
}

function ScanTypePill({ scanType, theme }: any) {
  const t = THEMES[theme];
  const isDeep = scanType === 'deep';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 20, background: isDeep ? `${t.riskMed}22` : `${t.accent}22`, border: `1px solid ${isDeep ? t.riskMed : t.accent}55`, fontFamily: "'JetBrains Mono',monospace", fontSize: 9, fontWeight: 700, color: isDeep ? t.riskMed : t.accent, letterSpacing: 1.5 }}>
      {isDeep ? '🔬 DEEP' : '⚡ LIGHT'}
    </span>
  );
}

function MetaChip({ label, value, color, theme }: any) {
  const t = THEMES[theme];
  return (
    <div style={{ padding: '8px 16px', background: t.surface, border: `1px solid ${t.border}`, borderRadius: 10, textAlign: 'center', minWidth: 80 }}>
      <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 8, color: t.textMuted, letterSpacing: 2, marginBottom: 2 }}>{label}</div>
      <div style={{ fontFamily: "'Sora',sans-serif", fontWeight: 800, fontSize: 22, color: color || t.text, lineHeight: 1 }}>{value ?? '—'}</div>
    </div>
  );
}

function GraphTab({ scanType, findings, targetUsername, graphData, graphStats, theme }: any) {
  const t = THEMES[theme];
  const found = findings.filter((f: any) => f.found);

  if (scanType === 'light') {
    return (
      <div>
        <SectionTitle icon="⬡" title="Username-Platform Graph" theme={theme} />
        <p style={{ fontFamily: "'Sora',sans-serif", fontSize: 12, color: t.textMuted, marginBottom: 16, marginTop: -8 }}>
          Showing {found.length} platform{found.length !== 1 ? 's' : ''} where @{targetUsername} was found.
        </p>
        <SimpleGraph findings={findings} targetUsername={targetUsername} theme={theme} />
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <SectionTitle
          icon="⬡"
          title="Network Graph"
          theme={theme}
          action={
            graphStats && (
              <div style={{ display: 'flex', gap: 16 }}>
                {[['Nodes', graphStats.total_nodes], ['Edges', graphStats.total_edges]].map(([k, v]) => (
                  <div key={String(k)} style={{ textAlign: 'center' }}>
                    <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 8, color: t.textMuted }}>{k}</div>
                    <div style={{ fontFamily: "'Sora',sans-serif", fontWeight: 700, fontSize: 14, color: t.text }}>{v}</div>
                  </div>
                ))}
              </div>
            )
          }
        />
      </div>
      <GraphView graphData={graphData} theme={theme} targetUsername={targetUsername} />
    </div>
  );
}

function ProfilesTab({ findings, targetUsername, theme }: any) {
  const t = THEMES[theme];
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const found = findings.filter((f: any) => f.found);
  const notFound = findings.filter((f: any) => !f.found);

  if (!findings.length) {
    return <EmptyState icon="◉" message="No profile data available." theme={theme} />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {found.length > 0 && (
        <Card theme={theme} style={{ padding: 24 }}>
          <SectionTitle icon="✓" title={`Active Profiles (${found.length})`} theme={theme} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {found.map((f: any, i: number) => (
              <ProfileCard
                finding={f}
                targetUsername={targetUsername}
                expanded={expandedId === i}
                onToggle={() => setExpandedId(expandedId === i ? null : i)}
                theme={theme}
                key={i}
              />
            ))}
          </div>
        </Card>
      )}

      {notFound.length > 0 && (
        <Card theme={theme} style={{ padding: 20 }}>
          <SectionTitle icon="✗" title={`Not Found (${notFound.length})`} theme={theme} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {notFound.map((f: any, i: number) => (
              <span key={i} style={{ padding: '4px 12px', background: t.surfaceAlt, border: `1px solid ${t.borderLight}`, borderRadius: 20, fontFamily: "'Sora',sans-serif", fontSize: 11, color: t.textMuted }}>
                {displayPlatformName(String(f.platform || '')) || '—'}
              </span>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

type BrandIcon = { title: string; hex: string; path: string };

const PLATFORM_BRAND: Record<string, BrandIcon> = {
  facebook: siFacebook,
  instagram: siInstagram,
  x: siX,
  twitter: siX,
  tiktok: siTiktok,
  youtube: siYoutube,
  github: siGithub,
  reddit: siReddit,
  pinterest: siPinterest,
  telegram: siTelegram,
  tumblr: siTumblr,
  snapchat: siSnapchat,
  discord: siDiscord,
  twitch: siTwitch,
  medium: siMedium,
};

const normalizePlatformKey = (platform: string): string => (platform || '').trim().toLowerCase();

const displayPlatformName = (platform: string): string => {
  const key = normalizePlatformKey(platform);
  if (key === 'twitter') return 'X';
  const brand = PLATFORM_BRAND[key];
  if (brand?.title) return brand.title;
  return platform || 'Unknown';
};

const hexToRgb = (hex: string): { r: number; g: number; b: number } | null => {
  const clean = (hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return { r, g, b };
};

const brandBg = (hex: string, alpha: number): string => {
  const rgb = hexToRgb(hex);
  if (!rgb) return 'transparent';
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
};

function PlatformIcon({ platform, size = 18 }: { platform: string; size?: number }) {
  const key = normalizePlatformKey(platform);
  const brand = PLATFORM_BRAND[key];
  if (!brand?.path) return <span style={{ fontSize: size }}>🌐</span>;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label={brand.title || platform} role="img" style={{ display: 'block' }}>
      <path d={brand.path} fill={`#${brand.hex}`} />
    </svg>
  );
}

function ProfileCard({ finding, targetUsername, expanded, onToggle, theme }: any) {
  const t = THEMES[theme];
  const username = String(finding.username || targetUsername || '').replace(/^@/, '') || '—';
  const platformRaw = String(finding.platform || 'Unknown');
  const platformName = displayPlatformName(platformRaw);
  const platformKey = normalizePlatformKey(platformRaw);
  const brand = PLATFORM_BRAND[platformKey];
  const url = typeof finding.url === 'string' ? finding.url : '';
  const statusCode = typeof finding.status_code === 'number' ? finding.status_code : typeof finding.statusCode === 'number' ? finding.statusCode : null;

  return (
    <div
      onClick={onToggle}
      style={{
        padding: '14px 16px',
        background: expanded ? t.surface : t.surfaceAlt,
        border: `1.5px solid ${expanded ? t.accent : t.borderLight}`,
        borderRadius: 12,
        cursor: 'pointer',
        transition: 'background 0.15s, border-color 0.15s, transform 0.15s',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = 'translateY(-1px)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = 'translateY(0px)';
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            background: brand?.hex ? brandBg(brand.hex, 0.14) : `${t.accent}14`,
            border: `1px solid ${brand?.hex ? brandBg(brand.hex, 0.33) : `${t.accent}33`}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <PlatformIcon platform={platformRaw} size={18} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ fontFamily: "'Sora',sans-serif", fontWeight: 800, fontSize: 13, color: t.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{platformName}</div>
            {statusCode !== null && (
              <span style={{ padding: '3px 8px', borderRadius: 999, background: `${t.textMuted}14`, border: `1px solid ${t.borderLight}`, fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textMuted }}>
                {statusCode}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 3 }}>
            <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: t.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>@{username}</div>
            <span style={{ fontSize: 11, color: t.textMuted }}>{expanded ? '▲' : '▼'}</span>
          </div>
        </div>
      </div>

      {expanded && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${t.borderLight}` }}>
          {url ? (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                style={{ flex: 1, minWidth: 0, fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: t.accent, textDecoration: 'none', wordBreak: 'break-all' }}
              >
                {url}
              </a>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                style={{ padding: '6px 10px', borderRadius: 10, background: `${t.accent}18`, border: `1px solid ${t.accent}33`, fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: t.accent, textDecoration: 'none', whiteSpace: 'nowrap' }}
              >
                Open ↗
              </a>
            </div>
          ) : (
            <span style={{ fontFamily: "'Sora',sans-serif", fontSize: 11, color: t.textMuted }}>No URL available</span>
          )}
          {finding.bio && <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 11, color: t.textMuted, lineHeight: 1.5, marginTop: 4 }}>{finding.bio.length > 120 ? finding.bio.slice(0, 120) + '…' : finding.bio}</div>}
          {finding.followers !== undefined && <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textSub, marginTop: 6 }}>{Number(finding.followers).toLocaleString()} followers</div>}
        </div>
      )}
    </div>
  );
}

function EmailsTab({ emails, theme }: any) {
  const t = THEMES[theme];
  if (!emails || !emails.length) return <EmptyState icon="✉" message="No emails discovered during this investigation." theme={theme} />;
  return (
    <Card theme={theme} style={{ padding: 24 }}>
      <SectionTitle icon="✉" title={`Emails Found (${emails.length})`} theme={theme} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {emails.map((email: any, i: number) => {
          const addr = typeof email === 'string' ? email : email.email || '';
          const confidence = email.confidence ? Math.round(email.confidence * 100) : null;
          const source = typeof email === 'object' ? email.source : null;
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 14px', borderBottom: `1px solid ${t.borderLight}` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 13, color: t.text }}>{addr}</span>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {confidence && <span style={{ padding: '2px 8px', borderRadius: 4, background: confidence >= 80 ? t.riskLow : confidence >= 60 ? t.riskMed : t.riskHigh, color: '#fff', fontFamily: "'JetBrains Mono',monospace", fontSize: 10, fontWeight: 700 }}>{confidence}%</span>}
                {source && <Pill label={source} theme={theme} />}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function MentionsTab({ mentions, theme }: any) {
  const t = THEMES[theme];
  if (!mentions || !mentions.length) return <EmptyState icon="◇" message="No mentions found for this target." theme={theme} />;
  return (
    <Card theme={theme} style={{ padding: 24 }}>
      <SectionTitle icon="◇" title={`Mentions (${mentions.length})`} theme={theme} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {mentions.map((m: any, i: number) => (
          <div key={i} style={{ padding: '12px 0', borderBottom: `1px solid ${t.borderLight}` }}>
            <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 13, color: t.text, lineHeight: 1.5 }}>{typeof m === 'string' ? m : m.text || m.content || JSON.stringify(m)}</div>
            {m.source && <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textMuted, marginTop: 4, letterSpacing: 0.5 }}>{m.source}</div>}
          </div>
        ))}
      </div>
    </Card>
  );
}

function OverviewTab({ caseData, result, graphStats, theme }: any) {
  const analysis = result?.data?.analysis || {};
  const summary = result?.data?.summary || {};

  const rows = [
    ['Case ID', caseData?.id],
    ['Target', `@${caseData?.username}`],
    ['Scan Type', caseData?.scan_type || 'light'],
    ['Status', caseData?.status],
    ['Risk Score', caseData?.risk_score !== undefined ? `${caseData.risk_score} / 100` : null],
    ['Created', caseData?.created_at ? new Date(caseData.created_at).toLocaleString() : null],
    ['Completed', caseData?.completed_at ? new Date(caseData.completed_at).toLocaleString() : null],
    ['Platforms Checked', analysis.platforms_checked || summary.total_profiles],
    ['Platforms Found', analysis.platforms_found || summary.total_profiles],
    ['Breaches Found', summary.total_breaches || analysis.breaches_found],
    ['Devices Found', summary.devices_found],
  ].filter((r) => r[1] != null);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
      <Card theme={theme} style={{ padding: 24 }}>
        <SectionTitle icon="◎" title="Case Details" theme={theme} />
        <DataTable rows={rows} theme={theme} />
      </Card>
      <Card theme={theme} style={{ padding: 24 }}>
        <SectionTitle icon="⬡" title="Scan Summary" theme={theme} />
        {result ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {(analysis.platforms_found !== undefined || summary.total_profiles) && <ProgressRow label="Platforms Found" value={analysis.platforms_found || summary.total_profiles || 0} max={analysis.platforms_checked || 50} theme={theme} />}
            {(summary.total_breaches !== undefined || graphStats) && <ProgressRow label="Breaches" value={summary.total_breaches || 0} max={10} theme={theme} />}
            {graphStats && (
              <>
                <ProgressRow label="Graph Nodes" value={graphStats.total_nodes || 0} max={50} theme={theme} />
                <ProgressRow label="Graph Edges" value={graphStats.total_edges || 0} max={100} theme={theme} />
              </>
            )}
          </div>
        ) : (
          <EmptyState icon="⏳" message="Scan results not yet available." theme={theme} />
        )}
      </Card>
    </div>
  );
}

function ProgressRow({ label, value, max, theme }: any) {
  const t = THEMES[theme];
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
        <span style={{ fontFamily: "'Sora',sans-serif", fontSize: 13, color: t.text }}>{label}</span>
        <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, color: t.accent, fontWeight: 700 }}>{value}</span>
      </div>
      <ProgressBar value={value} max={max} theme={theme} showPct={false} />
    </div>
  );
}

function RiskTab({ caseData, result, theme }: any) {
  const t = THEMES[theme];
  const analysis = result?.data?.analysis || {};
  const score = caseData?.risk_score || 0;

  const riskBands = [
    { range: '0–33', level: 'LOW', color: t.riskLow, desc: 'Limited public footprint. Low correlation risk.' },
    { range: '34–66', level: 'MEDIUM', color: t.riskMed, desc: 'Moderate exposure. Cross-platform presence detected.' },
    { range: '67–100', level: 'HIGH', color: t.riskHigh, desc: 'High exposure. Multiple platform matches, elevated risk.' },
  ];

  const scoreColor = score >= 67 ? t.riskHigh : score >= 34 ? t.riskMed : t.riskLow;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
      <Card theme={theme} style={{ padding: 24 }}>
        <SectionTitle icon="⚠" title="Risk Assessment" theme={theme} />
        <div style={{ textAlign: 'center', padding: '20px 0' }}>
          <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 56, fontWeight: 800, color: scoreColor, lineHeight: 1 }}>{score}</div>
          <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 12, color: t.textMuted, marginTop: 6 }}>Risk Score / 100</div>
          {caseData?.risk_level && (
            <div style={{ marginTop: 12 }}>
              <RiskBadge level={caseData.risk_level} theme={theme} />
            </div>
          )}
        </div>
        <div style={{ marginTop: 12 }}>
          <ProgressBar value={score} max={100} color={scoreColor} theme={theme} showPct />
        </div>
      </Card>

      <Card theme={theme} style={{ padding: 24 }}>
        <SectionTitle icon="◎" title="Risk Matrix" theme={theme} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {riskBands.map((r) => (
            <div key={r.range} style={{ padding: '12px 14px', background: `${r.color}11`, border: `1px solid ${r.color}33`, borderLeft: `3px solid ${r.color}`, borderRadius: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: r.color, fontWeight: 700 }}>{r.level}</span>
                <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textMuted }}>{r.range}</span>
              </div>
              <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 11, color: t.textMuted }}>{r.desc}</div>
            </div>
          ))}
        </div>
        {analysis.threat_indicators?.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textSub, letterSpacing: 2, marginBottom: 8 }}>THREAT INDICATORS</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {analysis.threat_indicators.map((ind: any, i: number) => (
                <Pill key={i} label={ind} color={t.riskMed} theme={theme} />
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
