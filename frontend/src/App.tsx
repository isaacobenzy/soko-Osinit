import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './index.css';

import { THEMES } from './themes';
import { api } from './utils/api';

import { CaseProvider } from './contexts/CaseContext';
import Header, { type BackendStatus } from './components/Header';
import LeftSidebar from './components/LeftSidebar';
import Dashboard from './components/Dashboard';
import InvestigationList from './components/InvestigationList';
import NewInvestigation from './components/NewInvestigation';
// import LiveTV from './components/LiveTV';
import Aviation from './components/Aviation';
import PhoneIntel from './components/PhoneIntel';
import IpIntel from './components/IpIntel';

import RssFeeds from './components/RssFeeds';
import CasePage from './components/CasePage';
import ThemeButton from './components/ThemeButton';
// import AssistantWidget from './components/AssistantWidget';

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('soko-theme') || 'dark');

  const backendHealth = useQuery({
    queryKey: ['backend-health'],
    queryFn: async () => {
      const response = await api.health();
      if (response.status !== 'healthy') {
        throw new Error(`Backend health check returned status "${response.status ?? 'unknown'}"`);
      }
      return response;
    },
    retry: 1,
    retryDelay: 1000,
    refetchInterval: 10000,
    refetchIntervalInBackground: true,
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
  });

  const backendStatus: BackendStatus = backendHealth.isPending
    ? 'checking'
    : backendHealth.isError
      ? 'offline'
      : 'online';
  const backendError = backendHealth.error instanceof Error ? backendHealth.error.message : undefined;

  useEffect(() => {
    localStorage.setItem('soko-theme', theme);
  }, [theme]);

  const t = THEMES[theme];
  const liveTvComingSoon = (
    <div style={{ padding: '40px 24px' }}>
      <div
        style={{
          maxWidth: 760,
          margin: '0 auto',
          border: `1px solid ${t.border}`,
          borderRadius: 14,
          background: t.surface,
          padding: '28px 24px',
        }}
      >
        <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 10 }}>📺 Live TV</div>
        <div style={{ fontSize: 14, color: t.textMuted, lineHeight: 1.6 }}>
          This section is currently in development mode and will be rebuilt soon.
        </div>
      </div>
    </div>
  );

  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <CaseProvider>
        <div
          className="appRoot"
          style={{
            minHeight: '100vh',
            background: t.bgGrad,
            color: t.text,
            fontFamily: "'Sora', sans-serif",
          }}
        >
          <Header theme={theme} backendStatus={backendStatus} backendError={backendError} />

          <div className="appLayout" style={{ display: 'flex', alignItems: 'stretch' }}>
            <LeftSidebar theme={theme} />
            <main className="appMain" style={{ flex: 1, minWidth: 0 }}>
              <Routes>
                <Route path="/" element={<Dashboard theme={theme} />} />
                <Route path="/investigations" element={<InvestigationList theme={theme} />} />
                <Route path="/new" element={<NewInvestigation theme={theme} />} />
                {/* <Route path="/live-tv" element={<LiveTV theme={theme} />} /> */}
                <Route path="/live-tv" element={liveTvComingSoon} />
                <Route path="/aviation" element={<Aviation theme={theme} />} />
                <Route path="/phone" element={<PhoneIntel theme={theme} />} />
                <Route path="/ip" element={<IpIntel theme={theme} />} />
                <Route path="/rss" element={<RssFeeds theme={theme} />} />
                <Route path="/case/:id" element={<CasePage theme={theme} />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </main>
          </div>

          <ThemeButton currentTheme={theme} onTheme={setTheme} />
      
        </div>
      </CaseProvider>
    </BrowserRouter>
  );
}
