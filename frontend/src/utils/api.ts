export type ScanType = 'light' | 'deep' | (string & {});

export type InvestigationStatus =
  | 'created'
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | (string & {});

export type Investigation = {
  id: string;
  case_id?: string;
  username: string;
  status: InvestigationStatus;
  created_at: string;
  completed_at?: string | null;
  scan_type?: ScanType;
  risk_score?: number;
  risk_level?: string;
  [key: string]: unknown;
};

export type GraphNode = {
  id: string | number;
  label?: string;
  type?: string;
  [key: string]: unknown;
};

export type GraphEdge = {
  id?: string | number;
  from: string | number;
  to: string | number;
  type?: string;
  confidence?: number;
  weight?: number;
  label?: string;
  [key: string]: unknown;
};

export type GraphData = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  statistics?: Record<string, unknown>;
};

export type WorldMonitorSidebar = {
  liveChannels: Array<Record<string, unknown>>;
  liveCams: Array<Record<string, unknown>>;
  rssFeeds: Array<Record<string, unknown>>;
};

export type AssistantAction = {
  type: 'navigate' | (string & {});
  path?: string;
  label?: string;
  [key: string]: unknown;
};

export type AssistantChatResponse = {
  answer: string;
  actions?: AssistantAction[];
  [key: string]: unknown;
};

type ApiListResponse<T> = {
  status?: string;
  data?: T;
  pagination?: unknown;
  graph?: GraphData;
  statistics?: Record<string, unknown> | null;
  error?: string;
  message?: string;
  [key: string]: unknown;
};

export const getApiBaseUrl = (): string => {
  const configured = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (configured) return configured;
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    return `http://${window.location.hostname}:5000`;
  }
  return '';
};

const buildApiUrl = (base: string, path: string): string => {
  const baseClean = base.replace(/\/+$/, '');
  const pathClean = path.startsWith('/') ? path : `/${path}`;
  if (baseClean.endsWith('/api') && pathClean.startsWith('/api/')) {
    return `${baseClean}${pathClean.slice(4)}`;
  }
  return `${baseClean}${pathClean}`;
};

export async function apiFetch<T = unknown>(path: string, options: RequestInit & { timeout?: number } = {}): Promise<T> {
  const { timeout = 60000, ...rest } = options;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const res = await fetch(buildApiUrl(getApiBaseUrl(), path), {
      headers: { 'Content-Type': 'application/json' },
      ...rest,
      signal: controller.signal,
    });

    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new Error(`HTTP ${res.status} — non-JSON response`);
    }

    if (!res.ok) {
      const anyJson = json as { error?: string; message?: string };
      throw new Error(anyJson?.error || anyJson?.message || `HTTP ${res.status}`);
    }

    return json as T;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Request timeout after ${timeout}ms — server may still be processing`);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

const normalizeInvestigation = (inv: Record<string, unknown>): Investigation => {
  const rawStatus = (inv.status as string | undefined) || 'unknown';
  const status = rawStatus.includes('complete') ? 'completed' : (rawStatus as InvestigationStatus);
  const id = String((inv.case_id as string | number | undefined) ?? (inv.id as string | number | undefined) ?? '');

  return {
    ...inv,
    id,
    status,
    username: String(inv.username ?? ''),
    created_at: String(inv.created_at ?? ''),
  } as Investigation;
};

export const api = {
  // Keep above typical RSS/proxy latency so a busy event loop does not flip the UI to "offline"
  health: () => apiFetch<ApiListResponse<{ ok?: boolean }>>('/api/health', { timeout: 15000 }),
  worldmonitorSidebar: () => apiFetch<ApiListResponse<WorldMonitorSidebar>>('/api/worldmonitor/sidebar'),
  assistantChat: (payload: { messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>; current_path?: string; case_id?: string }) =>
    apiFetch<ApiListResponse<AssistantChatResponse>>('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  youtubeLive: (params: { channel?: string; videoId?: string }) => {
    const qs = new URLSearchParams(
      Object.entries(params).flatMap(([k, v]) => (v ? [[k, v]] : [])),
    ).toString();
    return apiFetch<ApiListResponse<Record<string, unknown>>>(`/api/youtube/live${qs ? `?${qs}` : ''}`);
  },
  aviationNews: (params: { entities?: string; windowHours?: number; maxItems?: number } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).flatMap(([k, v]) => (v === undefined || v === null || v === '' ? [] : [[k, String(v)]])),
    ).toString();
    return apiFetch<ApiListResponse<{ items: Array<Record<string, unknown>>; source?: string; updatedAt?: number }>>(
      `/api/worldmonitor/aviation/news${qs ? `?${qs}` : ''}`,
    );
  },
  aviationAircraft: (params: { lamin: number; lomin: number; lamax: number; lomax: number }) => {
    const qs = new URLSearchParams(
      Object.entries(params).flatMap(([k, v]) => [[k, String(v)]]),
    ).toString();
    return apiFetch<ApiListResponse<{ updatedAt?: number; aircraft?: Array<Record<string, unknown>> }>>(
      `/api/worldmonitor/aviation/aircraft?${qs}`,
      { timeout: 15000 },
    );
  },

  usernameSuggestions: (query: string) => {
    if (!query || query.length < 2) return Promise.resolve({ suggestions: [] as string[] });
    return apiFetch<ApiListResponse<{ suggestions: string[] }>>(`/api/username_suggestions?q=${encodeURIComponent(query)}`);
  },

  listInvestigations: async (params: Record<string, string | number | boolean | undefined> = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
    ).toString();

    const res = await apiFetch<ApiListResponse<unknown[]>>(`/api/investigation/list${qs ? `?${qs}` : ''}`);
    const list = Array.isArray(res.data) ? res.data : [];
    return { ...res, data: list.map((x) => normalizeInvestigation(x as Record<string, unknown>)) };
  },

  createInvestigation: (username: string, email = '', phone = '', filters: Record<string, unknown> = {}) =>
    apiFetch('/api/investigation/create', {
      method: 'POST',
      body: JSON.stringify({ username, email: email || undefined, phone: phone || undefined, filters: filters || {} }),
    }),

  startScan: (caseId: string, scanType: ScanType = 'light') =>
    apiFetch(`/api/investigation/scan/${caseId}/${scanType}`, {
      method: 'POST',
      timeout: scanType === 'deep' ? 180000 : 120000,
    }),

  getStatus: (caseId: string) => apiFetch(`/api/investigation/status/${caseId}`),
  getResult: (caseId: string) => apiFetch(`/api/investigation/result/${caseId}`),

  deleteInvestigation: (caseId: string) => apiFetch(`/api/investigation/delete/${caseId}`, { method: 'DELETE' }),

  phoneLookup: (phone: string, countryCode: string | null = null, scanType: ScanType = 'light') =>
    apiFetch('/api/phone/lookup', {
      method: 'POST',
      body: JSON.stringify({
        phone_number: phone,
        country_code: countryCode,
        scan_type: scanType,
      }),
    }),

  phoneScan: (phone: string) =>
    apiFetch('/api/phone/scan', {
      method: 'POST',
      body: JSON.stringify({ phone_number: phone }),
    }),

  phoneBatch: (phones: string[]) =>
    apiFetch('/api/phone/batch', {
      method: 'POST',
      body: JSON.stringify({ phones }),
    }),

  phoneHistory: (params: Record<string, string | number | boolean | undefined> = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
    ).toString();
    return apiFetch(`/api/phone/history${qs ? `?${qs}` : ''}`);
  },

  ipLookup: (ip: string) =>
    fetch(`https://ipapi.co/${encodeURIComponent(ip.trim())}/json/`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (data.error) throw new Error(data.reason || 'IP lookup failed.');
        return data;
      }),

  myIpLookup: () =>
    fetch('https://ipapi.co/json/')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (data.error) throw new Error(data.reason || 'IP lookup failed.');
        return data;
      }),

  getGraph: (caseId: string) => apiFetch<ApiListResponse<never>>(`/api/graph/${caseId}`),
  getGraphStats: (caseId: string) => apiFetch<ApiListResponse<never>>(`/api/graph/${caseId}/statistics`),

  getEntities: (caseId: string, type = '') => {
    const qs = type ? `?type=${type}` : '';
    return apiFetch(`/api/graph/${caseId}/entities${qs}`);
  },

  generateReport: (caseId: string, opts: Record<string, unknown> = {}) =>
    apiFetch(`/api/report/${caseId}/generate`, {
      method: 'POST',
      body: JSON.stringify({ include_graph: true, include_evidence: true, include_timeline: true, ...opts }),
    }),

  getTextReport: (caseId: string) => apiFetch(`/api/report/${caseId}/text`),
  getJsonReport: (caseId: string) => apiFetch(`/api/report/${caseId}/json`),
  listReports: (caseId: string) => apiFetch(`/api/report/${caseId}/list`),
};
