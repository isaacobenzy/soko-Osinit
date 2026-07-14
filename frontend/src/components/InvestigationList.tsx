import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { THEMES } from '../themes';
import { api, type Investigation } from '../utils/api';
import { Card, SectionTitle, StatusBadge, RiskBadge, EmptyState, Alert, Spinner, Btn } from './UI';

export default function InvestigationList({ theme }: { theme: string }) {
  const t = THEMES[theme];
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [deleting, setDeleting] = useState<string | null>(null);
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const update = () => setIsNarrow(mq.matches);
    update();
    if (mq.addEventListener) {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  const investigationsQuery = useQuery({
    queryKey: ['investigations'],
    queryFn: () => api.listInvestigations(),
    staleTime: 10_000,
  });

  const investigations = investigationsQuery.data?.data ?? [];

  const deleteMutation = useMutation({
    mutationFn: (caseId: string) => api.deleteInvestigation(caseId),
    onSuccess: (_data, caseId) => {
      queryClient.setQueryData(['investigations'], (prev: any) => {
        if (!prev || !Array.isArray(prev.data)) return prev;
        return { ...prev, data: prev.data.filter((inv: Investigation) => inv.id !== caseId) };
      });
    },
  });

  const handleDelete = async (caseId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Delete this investigation permanently?')) return;
    setDeleting(caseId);
    try {
      await deleteMutation.mutateAsync(caseId);
    } finally {
      setDeleting(null);
    }
  };

  const errorMessage =
    investigationsQuery.error instanceof Error ? investigationsQuery.error.message : deleteMutation.error instanceof Error ? deleteMutation.error.message : '';

  return (
    <div className="animate-fadeIn" style={{ padding: '24px 20px', maxWidth: 1200, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <SectionTitle icon="◎" title="All Investigations" theme={theme} />
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Btn
            variant="secondary"
            size="sm"
            theme={theme}
            onClick={() => investigationsQuery.refetch()}
            disabled={investigationsQuery.isLoading || investigationsQuery.isFetching}
          >
            {investigationsQuery.isFetching ? (
              <>
                <Spinner size={12} color={t.textMuted} /> Refreshing
              </>
            ) : (
              '↻ Refresh'
            )}
          </Btn>
          <Btn variant="primary" size="sm" theme={theme} onClick={() => navigate('/new')}>
            + New Scan
          </Btn>
        </div>
      </div>

      {errorMessage && (
        <div style={{ marginBottom: 16 }}>
          <Alert type="danger" theme={theme}>{`Request failed: ${errorMessage}`}</Alert>
        </div>
      )}

      {investigationsQuery.isLoading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 60 }}>
          <Spinner size={36} color={t.accent} />
        </div>
      ) : investigations.length === 0 ? (
        <EmptyState icon="◎" message="No investigations yet. Launch your first scan." theme={theme} />
      ) : (
        <Card theme={theme} style={{ overflow: 'hidden' }}>
          {!isNarrow && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '2fr 1fr 1fr 1fr 100px',
                gap: 12,
                padding: '10px 20px',
                background: t.tableHeaderBg,
                borderBottom: `1px solid ${t.border}`,
                alignItems: 'center',
              }}
            >
              {['USERNAME', 'STATUS', 'RISK', 'CREATED', ''].map((h) => (
                <div
                  key={h}
                  style={{
                    fontFamily: "'JetBrains Mono',monospace",
                    fontSize: 9,
                    fontWeight: 700,
                    color: t.textMuted,
                    letterSpacing: 2,
                  }}
                >
                  {h}
                </div>
              ))}
            </div>
          )}

          {investigations.map((inv: Investigation, idx: number) => (
            isNarrow ? (
              <CompactInvestigationRow
                key={inv.id}
                inv={inv}
                theme={theme}
                deleting={deleting === inv.id}
                onOpen={() => navigate(`/case/${inv.id}`)}
                onDelete={(e) => handleDelete(inv.id, e)}
                idx={idx}
              />
            ) : (
              <InvestigationRow
                key={inv.id}
                inv={inv}
                theme={theme}
                deleting={deleting === inv.id}
                onOpen={() => navigate(`/case/${inv.id}`)}
                onDelete={(e) => handleDelete(inv.id, e)}
                idx={idx}
              />
            )
          ))}
        </Card>
      )}
    </div>
  );
}

function CompactInvestigationRow({
  inv,
  theme,
  deleting,
  onOpen,
  onDelete,
  idx,
}: {
  inv: Investigation;
  theme: string;
  deleting: boolean;
  onOpen: () => void;
  onDelete: (e: React.MouseEvent) => void;
  idx: number;
}) {
  const t = THEMES[theme];
  const [hovered, setHovered] = useState(false);

  return (
    <div
      className="animate-rowIn"
      onClick={onOpen}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        padding: '14px 16px',
        borderBottom: `1px solid ${t.borderLight}`,
        cursor: 'pointer',
        background: hovered ? t.rowHover : 'transparent',
        transition: 'background 0.15s',
        animationDelay: `${idx * 35}ms`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: `${t.accent}22`,
              border: `1.5px solid ${t.accent}44`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: "'Sora',sans-serif",
              fontSize: 12,
              fontWeight: 700,
              color: t.accent,
              flexShrink: 0,
            }}
          >
            {(inv.username || '?')[0].toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: "'Sora',sans-serif", fontWeight: 800, fontSize: 13, color: t.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              @{inv.username}
            </div>
            <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textMuted, marginTop: 1 }}>
              {inv.scan_type ? (inv.scan_type === 'deep' ? '🔬 deep' : '⚡ light') : ''}
              {inv.id ? `  ${inv.id.slice(0, 12)}…` : ''}
            </div>
          </div>
        </div>
        <StatusBadge status={inv.status} theme={theme} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10 }}>
        <RiskBadge level={inv.risk_level} theme={theme} />
        <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: t.textMuted }}>
          {inv.created_at ? new Date(inv.created_at).toLocaleDateString() : '—'}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          style={{
            flex: 1,
            padding: '9px 12px',
            background: `${t.accent}22`,
            border: `1px solid ${t.accent}44`,
            borderRadius: 10,
            color: t.accent,
            cursor: 'pointer',
            fontFamily: "'Sora',sans-serif",
            fontSize: 12,
            fontWeight: 800,
          }}
        >
          Open →
        </button>
        <button
          onClick={onDelete}
          disabled={deleting}
          style={{
            padding: '9px 12px',
            background: `${t.riskHigh}11`,
            border: `1px solid ${t.riskHigh}33`,
            borderRadius: 10,
            color: t.riskHigh,
            cursor: deleting ? 'not-allowed' : 'pointer',
            fontFamily: "'Sora',sans-serif",
            fontSize: 12,
            fontWeight: 800,
          }}
        >
          {deleting ? '…' : '🗑'}
        </button>
      </div>
    </div>
  );
}

function InvestigationRow({
  inv,
  theme,
  deleting,
  onOpen,
  onDelete,
  idx,
}: {
  inv: Investigation;
  theme: string;
  deleting: boolean;
  onOpen: () => void;
  onDelete: (e: React.MouseEvent) => void;
  idx: number;
}) {
  const t = THEMES[theme];
  const [hovered, setHovered] = useState(false);

  return (
    <div
      className="animate-rowIn"
      onClick={onOpen}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'grid',
        gridTemplateColumns: '2fr 1fr 1fr 1fr 100px',
        gap: 12,
        alignItems: 'center',
        padding: '13px 20px',
        borderBottom: `1px solid ${t.borderLight}`,
        cursor: 'pointer',
        background: hovered ? t.rowHover : 'transparent',
        transition: 'background 0.15s',
        animationDelay: `${idx * 35}ms`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          style={{
            width: 30,
            height: 30,
            borderRadius: '50%',
            background: `${t.accent}22`,
            border: `1.5px solid ${t.accent}44`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: "'Sora',sans-serif",
            fontSize: 12,
            fontWeight: 700,
            color: t.accent,
            flexShrink: 0,
          }}
        >
          {(inv.username || '?')[0].toUpperCase()}
        </div>
        <div>
          <div style={{ fontFamily: "'Sora',sans-serif", fontWeight: 700, fontSize: 13, color: t.text }}>@{inv.username}</div>
          <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 9, color: t.textMuted, marginTop: 1 }}>
            {inv.scan_type ? (inv.scan_type === 'deep' ? '🔬 deep' : '⚡ light') : ''}
            {inv.id ? `  ${inv.id.slice(0, 12)}…` : ''}
          </div>
        </div>
      </div>

      <StatusBadge status={inv.status} theme={theme} />

      <RiskBadge level={inv.risk_level} theme={theme} />

      <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 10, color: t.textMuted }}>
        {inv.created_at ? new Date(inv.created_at).toLocaleDateString() : '—'}
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          style={{
            padding: '5px 12px',
            background: `${t.accent}22`,
            border: `1px solid ${t.accent}44`,
            borderRadius: 6,
            color: t.accent,
            cursor: 'pointer',
            fontFamily: "'Sora',sans-serif",
            fontSize: 11,
            fontWeight: 700,
          }}
        >
          Open →
        </button>
        <button
          onClick={onDelete}
          disabled={deleting}
          style={{
            padding: '5px 9px',
            background: `${t.riskHigh}11`,
            border: `1px solid ${t.riskHigh}33`,
            borderRadius: 6,
            color: t.riskHigh,
            cursor: deleting ? 'not-allowed' : 'pointer',
            fontFamily: "'Sora',sans-serif",
            fontSize: 12,
          }}
        >
          {deleting ? '…' : '🗑'}
        </button>
      </div>
    </div>
  );
}
