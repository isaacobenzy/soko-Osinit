import { useState } from 'react';
import type { CSSProperties } from 'react';
import { THEMES } from '../themes';
import { Card, SectionTitle, Alert, Spinner, EmptyState, Pill } from './UI';
import IpMap from './IpMap';

const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[\da-f:]+$/i;

function validateIp(ip: string) {
  if (!ip || !ip.trim()) return 'IP address is required.';
  const v = ip.trim();
  if (!IPV4_RE.test(v) && !IPV6_RE.test(v)) return 'Please enter a valid IPv4 or IPv6 address.';
  if (IPV4_RE.test(v)) {
    const parts = v.split('.').map(Number);
    if (parts.some((p) => p > 255)) return 'IPv4 octets must be 0–255.';
  }
  return null;
}

async function fetchIpData(ip: string | null) {
  const url = ip ? `https://ipapi.co/${encodeURIComponent(ip.trim())}/json/` : 'https://ipapi.co/json/';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data: any = await res.json();
  if (data.error) throw new Error(data.reason || 'IP lookup failed.');
  return data;
}

export default function IpIntel({ theme }: { theme: string }) {
  const t = THEMES[theme || 'dark'];

  const [ipInput, setIpInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<any | null>(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<any[]>([]);

  const runLookup = async (ip: string | null) => {
    setIsLoading(true);
    setError('');
    setResult(null);
    setProgress(0);

    const interval = setInterval(() => {
      setProgress((p) => (p < 85 ? p + Math.random() * 20 : p));
    }, 300);

    try {
      const data = await fetchIpData(ip || null);
      clearInterval(interval);
      setProgress(100);
      const enriched = { ...data, scannedAt: new Date().toLocaleString() };
      setResult(enriched);
      setHistory((prev) => [enriched, ...prev.filter((h) => h.ip !== enriched.ip)].slice(0, 20));
    } catch (err: any) {
      clearInterval(interval);
      setError(`Lookup failed: ${err.message}`);
    } finally {
      setIsLoading(false);
      setTimeout(() => setProgress(0), 600);
    }
  };

  const handleLookup = async () => {
    const validationError = validateIp(ipInput);
    if (validationError) {
      setError(validationError);
      return;
    }
    await runLookup(ipInput.trim());
  };

  const handleMyIp = async () => {
    setIpInput('');
    setError('');
    await runLookup(null);
  };

  const handleClear = () => {
    setIpInput('');
    setResult(null);
    setError('');
    setProgress(0);
  };

  const handleExport = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ip-intel-${result.ip || Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="animate-fadeIn" style={{ padding: '24px 20px', maxWidth: 900, margin: '0 auto' }}>
      <div style={{ marginBottom: 24, paddingBottom: 20, borderBottom: `1px solid ${t.border}` }}>
        <h2 style={{ fontFamily: "'Sora',sans-serif", fontWeight: 800, fontSize: 20, color: t.text, margin: '0 0 6px 0' }}>IP Intelligence</h2>
        <p style={{ fontFamily: "'Sora',sans-serif", fontSize: 13, color: t.textMuted, margin: 0 }}>
          Geolocate, ISP, ASN, and timezone for any IP address. Supports IPv4 and IPv6.
        </p>
      </div>

      <Card theme={theme} style={{ padding: 24, marginBottom: 20 }}>
        <SectionTitle icon="◈" title="IP Lookup" theme={theme} />

        <div style={{ marginBottom: 16 }}>
          <label style={labelStyle(t)}>IP Address *</label>
          <input
            type="text"
            value={ipInput}
            onChange={(e: any) => {
              setIpInput(e.target.value);
              setError('');
            }}
            onKeyDown={(e: any) => e.key === 'Enter' && !isLoading && handleLookup()}
            placeholder="e.g. 8.8.8.8 or 2001:4860:4860::8888"
            disabled={isLoading}
            style={inputStyle(t, isLoading)}
            onFocus={(e: any) => {
              e.target.style.borderColor = t.accent;
              e.target.style.boxShadow = `0 0 0 3px ${t.accent}22`;
            }}
            onBlur={(e: any) => {
              e.target.style.borderColor = t.border;
              e.target.style.boxShadow = 'none';
            }}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
          <button
            onClick={handleLookup}
            disabled={isLoading || !ipInput.trim()}
            style={{
              padding: '12px',
              background: isLoading || !ipInput.trim() ? t.border : t.accentGrad,
              color: '#fff',
              border: 'none',
              borderRadius: 8,
              fontFamily: "'Sora',sans-serif",
              fontWeight: 700,
              fontSize: 14,
              cursor: isLoading || !ipInput.trim() ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxShadow: isLoading || !ipInput.trim() ? 'none' : `0 4px 16px ${t.accent}44`,
              transition: 'all 0.2s',
            }}
          >
            {isLoading ? (
              <>
                <Spinner size={16} /> Scanning…
              </>
            ) : (
              '◈ Lookup'
            )}
          </button>

          <button
            onClick={handleMyIp}
            disabled={isLoading}
            style={{
              ...secondaryBtnStyle(t, isLoading),
              color: isLoading ? t.textMuted : t.textSub,
              border: `1px solid ${t.border}`,
            }}
          >
            My IP
          </button>

          <button onClick={handleClear} disabled={isLoading} style={secondaryBtnStyle(t, isLoading)}>
            Clear
          </button>

          <button onClick={handleExport} disabled={!result || isLoading} style={secondaryBtnStyle(t, !result || isLoading)}>
            Export
          </button>
        </div>

        {isLoading && progress > 0 && (
          <div style={{ marginTop: 14, height: 4, background: t.borderLight, borderRadius: 2, overflow: 'hidden' }}>
            <div style={{ height: '100%', background: t.accentGrad, width: `${progress}%`, transition: 'width 0.3s', borderRadius: 2 }} />
          </div>
        )}

        <div style={{ marginTop: 12, fontFamily: "'Sora',sans-serif", fontSize: 11, color: t.textMuted }}>
          Public intelligence only — supports IPv4 and IPv6. Use "My IP" to look up your own address.
        </div>

        {error && (
          <div style={{ marginTop: 14 }}>
            <Alert type="danger" theme={theme}>
              {error}
            </Alert>
          </div>
        )}
      </Card>

      {isLoading && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 48, gap: 16 }}>
          <Spinner size={32} color={t.accent} />
          <div>
            <div style={{ fontFamily: "'Sora',sans-serif", fontWeight: 700, fontSize: 14, color: t.text }}>Querying Geolocation Sources…</div>
            <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: t.textMuted, marginTop: 4 }}>
              IP resolution · ASN lookup · Geo-intelligence
            </div>
          </div>
        </div>
      )}

      {result && !isLoading && <IpResult data={result} theme={theme} />}

      {history.length > 0 && !isLoading && (
        <Card theme={theme} style={{ padding: 24, marginTop: 20 }}>
          <SectionTitle icon="🕐" title="IP Lookup History" theme={theme} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {history.map((h, i) => (
              <IpHistoryRow key={i} data={h} theme={theme} onSelect={() => setResult(h)} />
            ))}
          </div>
        </Card>
      )}

      {!result && !isLoading && history.length === 0 && (
        <EmptyState icon="◈" message="Enter an IP address above to begin geolocation intelligence." theme={theme} />
      )}

      <ResourcesSection theme={theme} />
    </div>
  );
}

function ResourcesSection({ theme }: { theme: string }) {
  const t = THEMES[theme];
  return (
    <div style={{ marginTop: 40, borderTop: `1px solid ${t.border}`, paddingTop: 24 }}>
      <SectionTitle icon="📚" title="Open Source Intelligence Resources" theme={theme} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginTop: 16 }}>
        <ResourceCard theme={theme} title="IPWhois" description="Python library for retrieving IP WHOIS information." link="https://pypi.org/project/ipwhois/" />
        <ResourceCard theme={theme} title="Shodan" description="Search engine for Internet-connected devices." link="https://www.shodan.io/" />
        <ResourceCard theme={theme} title="MaxMind GeoLite2" description="Free IP geolocation databases." link="https://dev.maxmind.com/geoip/geolite2-free-geolocation-data" />
        <ResourceCard theme={theme} title="GreyNoise" description="Analyze internet background noise." link="https://www.greynoise.io/" />
      </div>
    </div>
  );
}

function ResourceCard({ theme, title, description, link }: any) {
  const t = THEMES[theme];
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      style={{ display: 'block', padding: 16, borderRadius: 8, background: t.surfaceAlt, border: `1px solid ${t.border}`, textDecoration: 'none', transition: 'transform 0.1s' }}
    >
      <div style={{ color: t.accent, fontWeight: 700, marginBottom: 4, fontFamily: "'Sora',sans-serif", fontSize: 14 }}>{title} ↗</div>
      <div style={{ fontSize: 11, color: t.textMuted, fontFamily: "'Sora',sans-serif", lineHeight: 1.4 }}>{description}</div>
    </a>
  );
}

function IpResult({ data, theme }: any) {
  const t = THEMES[theme];
  const isProxy = !!(data.proxy || data.hosting);
  const flagEmoji = data.country_code ? countryFlag(data.country_code) : '🌐';

  const infoFields = [
    { label: 'IP ADDRESS', value: data.ip },
    { label: 'COUNTRY', value: data.country_name ? `${flagEmoji} ${data.country_name}` : null },
    { label: 'REGION', value: data.region },
    { label: 'CITY', value: data.city },
    { label: 'POSTAL', value: data.postal },
    { label: 'TIMEZONE', value: data.timezone },
    { label: 'LATITUDE', value: data.latitude != null ? String(data.latitude) : null },
    { label: 'LONGITUDE', value: data.longitude != null ? String(data.longitude) : null },
    { label: 'ISP / ORG', value: data.org },
    { label: 'ASN', value: data.asn },
    { label: 'CURRENCY', value: data.currency },
    { label: 'CALLING CODE', value: data.country_calling_code },
  ].filter((f) => f.value);

  return (
    <div className="animate-slideDown">
      <Card theme={theme} style={{ padding: 24 }}>
        <SectionTitle icon="◎" title="Intelligence Report" theme={theme} />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            marginBottom: 20,
            padding: '14px 16px',
            background: t.surfaceAlt,
            border: `1px solid ${t.border}`,
            borderRadius: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: 28 }}>{flagEmoji}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 18, fontWeight: 800, color: t.text, letterSpacing: 2 }}>{data.ip}</div>
            <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 12, color: t.textMuted, marginTop: 2 }}>
              {[data.city, data.region, data.country_name].filter(Boolean).join(' · ')}
            </div>
          </div>

          <span
            style={{
              padding: '4px 12px',
              borderRadius: 20,
              background: isProxy ? `${t.riskHigh}22` : `${t.riskLow}22`,
              color: isProxy ? t.riskHigh : t.riskLow,
              border: `1px solid ${isProxy ? t.riskHigh : t.riskLow}55`,
              fontFamily: "'JetBrains Mono',monospace",
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: 1,
              whiteSpace: 'nowrap',
            }}
          >
            {isProxy ? '⚠ PROXY/VPN' : '✓ CLEAN'}
          </span>
        </div>

        {data.latitude != null && data.longitude != null && (
          <div style={{ marginBottom: 20, borderRadius: 10, overflow: 'hidden', border: `1px solid ${t.border}` }}>
            <IpMap latitude={data.latitude} longitude={data.longitude} city={data.city} country={data.country_name} org={data.org} theme={theme} />
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 10, marginBottom: data.languages ? 20 : 8 }}>
          {infoFields.map((f: any) => (
            <div key={f.label} style={{ padding: '10px 12px', background: t.surfaceAlt, border: `1px solid ${t.border}`, borderRadius: 8 }}>
              <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 8, color: t.textMuted, fontWeight: 700, letterSpacing: 1.5, marginBottom: 4 }}>{f.label}</div>
              <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 13, fontWeight: 600, color: t.text, wordBreak: 'break-word' }}>{f.value}</div>
            </div>
          ))}
        </div>

        {data.languages && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textSub, letterSpacing: 2, marginBottom: 8, fontWeight: 700 }}>
              LANGUAGES
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {String(data.languages)
                .split(',')
                .map((lang: string) => (
                  <Pill key={lang.trim()} label={lang.trim()} theme={theme} />
                ))}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {data.proxy && <Pill label="PROXY" color={t.riskHigh} theme={theme} />}
          {data.hosting && <Pill label="HOSTING" color={t.riskMed} theme={theme} />}
        </div>

        <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textMuted, letterSpacing: 1, marginTop: 4 }}>
          Scanned {data.scannedAt} · Data via ipapi.co
        </div>
      </Card>
    </div>
  );
}

function IpHistoryRow({ data, theme, onSelect }: any) {
  const t = THEMES[theme];
  return (
    <div
      onClick={onSelect}
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr auto',
        gap: 16,
        alignItems: 'center',
        padding: '12px 0',
        borderBottom: `1px solid ${t.borderLight}`,
        cursor: 'pointer',
        transition: 'background 0.15s',
      }}
      onMouseEnter={(e: any) => {
        e.currentTarget.style.background = t.rowHover;
      }}
      onMouseLeave={(e: any) => {
        e.currentTarget.style.background = 'transparent';
      }}
    >
      <div>
        <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 13, color: t.text }}>{data.ip}</div>
        <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 11, color: t.textMuted, marginTop: 2 }}>
          {[data.city, data.country_name].filter(Boolean).join(' · ')} {data.org ? `· ${data.org}` : ''}
        </div>
      </div>
      <span style={{ fontFamily: "'Sora',sans-serif", fontSize: 12, color: t.textMuted }}>→</span>
    </div>
  );
}

function countryFlag(code: string) {
  if (!code || code.length !== 2) return '🌐';
  const offset = 127397;
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => c.charCodeAt(0) + offset));
}

function labelStyle(t: any) {
  return {
    display: 'block',
    fontFamily: "'JetBrains Mono',monospace",
    fontSize: 10,
    fontWeight: 700,
    color: t.textSub,
    letterSpacing: 1.5,
    marginBottom: 7,
    textTransform: 'uppercase',
  };
}

function inputStyle(t: any, disabled: boolean) {
  const style: CSSProperties = {
    width: '100%',
    padding: '11px 14px',
    background: t.inputBg,
    border: `1px solid ${t.border}`,
    borderRadius: 8,
    color: t.text,
    fontFamily: "'JetBrains Mono',monospace",
    fontSize: 14,
    outline: 'none',
    boxSizing: 'border-box',
    transition: 'border-color 0.2s, box-shadow 0.2s',
    opacity: disabled ? 0.6 : 1,
    cursor: disabled ? 'not-allowed' : 'text',
    letterSpacing: 1,
  };
  return style;
}

function secondaryBtnStyle(t: any, disabled: boolean) {
  const style: CSSProperties = {
    padding: '12px',
    background: t.surfaceAlt,
    color: disabled ? t.textMuted : t.text,
    border: `1px solid ${t.border}`,
    borderRadius: 8,
    fontFamily: "'Sora',sans-serif",
    fontWeight: 700,
    fontSize: 13,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
    transition: 'all 0.15s',
  };
  return style;
}
