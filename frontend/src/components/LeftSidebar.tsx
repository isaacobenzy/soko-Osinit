import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { THEMES } from '../themes';

export default function LeftSidebar({ theme }: { theme: string }) {
  const t = THEMES[theme];
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = [
    { id: 'dashboard', icon: '⬢', label: 'Dashboard', path: '/' },
    { id: 'investigations', icon: '◎', label: 'Investigations', path: '/investigations' },
    { id: 'new', icon: '⚡', label: 'New Scan', path: '/new' },
    { id: 'aviation', icon: '✈', label: 'Aviation', path: '/aviation' },
    { id: 'phone', icon: '◉', label: 'Phone Intel', path: '/phone' },
    { id: 'ip', icon: '◈', label: 'IP Intel', path: '/ip' },
    { id: 'rss', icon: '📡', label: 'RSS Feeds', path: '/rss' },
  ];

  const width = collapsed ? 64 : 260;
  const currentPath = location.pathname;
  const handleNavClick = (item: { id: string; path: string }) => {
    navigate(item.path);
  };
  const activeItem =
    navItems.find((item) => {
      if (item.path === '/') return currentPath === '/';
      return currentPath.startsWith(item.path);
    }) || ({} as any);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const update = () => setIsMobile(mq.matches);
    update();
    if (mq.addEventListener) {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  if (isMobile) {
    return (
      <aside
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 250,
          background: t.navBg,
          borderTop: `1px solid ${t.border}`,
          padding: '8px 8px calc(8px + env(safe-area-inset-bottom))',
          backdropFilter: 'blur(12px)',
        }}
      >
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
          {navItems.map((item) => {
            const isActive = item.id === activeItem.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item)}
                style={{
                  minWidth: 76,
                  flex: '0 0 auto',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  padding: '8px 10px',
                  borderRadius: 12,
                  background: isActive ? `${t.accent}18` : 'transparent',
                  border: `1px solid ${isActive ? `${t.accent}44` : 'transparent'}`,
                  color: isActive ? t.accent : t.textMid,
                  cursor: 'pointer',
                  fontFamily: "'Sora',sans-serif",
                }}
              >
                <span style={{ fontSize: 16, lineHeight: 1 }}>{item.icon}</span>
                <span style={{ fontSize: 10, fontWeight: isActive ? 700 : 600, opacity: isActive ? 1 : 0.85 }}>{item.label}</span>
              </button>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <aside
      style={{
        width,
        transition: 'width 0.2s ease',
        padding: collapsed ? '16px 10px' : '18px 16px',
        background: t.navBg,
        borderRight: `1px solid ${t.border}`,
        minHeight: 'calc(100vh - 58px)',
        position: 'sticky',
        top: 58,
        alignSelf: 'flex-start',
        overflowY: 'auto',
        maxHeight: 'calc(100vh - 58px)',
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'space-between', marginBottom: 24 }}>
        {!collapsed && (
          <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: t.textSub, letterSpacing: 2 }}>WORKSPACE</div>
        )}
        <button
          onClick={() => setCollapsed((v) => !v)}
          style={{
            background: 'transparent',
            border: `1px solid ${t.border}`,
            color: t.textMuted,
            borderRadius: 6,
            width: 24,
            height: 24,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            fontSize: 12,
          }}
        >
          {collapsed ? '→' : '←'}
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {navItems.map((item) => {
          const isActive = item.id === activeItem.id;
          return (
            <button
              key={item.id}
              onClick={() => handleNavClick(item)}
              title={collapsed ? item.label : ''}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: collapsed ? 'center' : 'flex-start',
                gap: 12,
                padding: collapsed ? '10px 0' : '10px 12px',
                borderRadius: 8,
                background: isActive ? `${t.accent}18` : 'transparent',
                border: `1px solid ${isActive ? `${t.accent}44` : 'transparent'}`,
                color: isActive ? t.accent : t.textMid,
                cursor: 'pointer',
                fontFamily: "'Sora',sans-serif",
                fontSize: 13,
                transition: 'all 0.1s',
                width: '100%',
              }}
              onMouseEnter={(e: any) => {
                if (!isActive) {
                  e.currentTarget.style.background = t.surfaceAlt;
                  e.currentTarget.style.color = t.text;
                }
              }}
              onMouseLeave={(e: any) => {
                if (!isActive) {
                  e.currentTarget.style.background = 'transparent';
                  e.currentTarget.style.color = t.textMid;
                }
              }}
            >
              <span style={{ fontSize: 16 }}>{item.icon}</span>
              {!collapsed && <span style={{ fontWeight: isActive ? 600 : 400 }}>{item.label}</span>}
            </button>
          );
        })}
      </div>

      {!collapsed && (
        <div style={{ marginTop: 'auto', paddingTop: 20, borderTop: `1px solid ${t.borderLight}` }}>
          <div style={{ fontSize: 11, color: t.textMuted, lineHeight: 1.5 }}>
            Conflict OSINT
            <br />
            <span style={{ fontFamily: "'JetBrains Mono',monospace", opacity: 0.7 }}>v1.0.0-stable</span>
          </div>
        </div>
      )}
    </aside>
  );
}
