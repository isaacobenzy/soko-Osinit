import { createContext, useCallback, useContext, useMemo, useState } from 'react';

type InvestigationFilters = {
  platforms: string[];
  location: string;
  accountType: string;
  verified: boolean | null;
};

type GraphFilters = {
  nodeTypes: string[];
  edgeTypes: string[];
  minConfidence: number;
};

type ScanProgress = {
  active: boolean;
  scanType: 'light' | 'deep' | string;
  percentage: number;
  phase: string;
  message: string;
};

type CaseContextValue = {
  phoneHistory: Array<Record<string, unknown>>;
  addPhoneLookup: (result: Record<string, unknown>) => void;

  activeTab: string;
  setActiveTab: React.Dispatch<React.SetStateAction<string>>;

  investigationFilters: InvestigationFilters;
  setInvestigationFilters: React.Dispatch<React.SetStateAction<InvestigationFilters>>;

  selectedNode: Record<string, unknown> | null;
  setSelectedNode: React.Dispatch<React.SetStateAction<Record<string, unknown> | null>>;

  graphFilters: GraphFilters;
  setGraphFilters: React.Dispatch<React.SetStateAction<GraphFilters>>;

  scanProgress: ScanProgress;
  startScan: (scanType?: ScanProgress['scanType']) => void;
  updateProgress: (phase: string, percentage: number, message: string) => void;
  completeScan: () => void;
};

const CaseContext = createContext<CaseContextValue | null>(null);

export function CaseProvider({ children }: { children: React.ReactNode }) {
  const [phoneHistory, setPhoneHistory] = useState<Array<Record<string, unknown>>>([]);

  const [activeTab, setActiveTab] = useState('dashboard');

  const [investigationFilters, setInvestigationFilters] = useState<InvestigationFilters>({
    platforms: [],
    location: '',
    accountType: '',
    verified: null,
  });

  const [selectedNode, setSelectedNode] = useState<Record<string, unknown> | null>(null);
  const [graphFilters, setGraphFilters] = useState<GraphFilters>({
    nodeTypes: ['profile', 'platform', 'email', 'phone', 'keyword', 'mention'],
    edgeTypes: [
      'MENTIONS',
      'CONNECTED_TO',
      'USES_EMAIL',
      'USES_PHONE',
      'POSTED_KEYWORD',
      'REPORTED_AS',
      'SIMILAR_USERNAME',
    ],
    minConfidence: 0.0,
  });

  const [scanProgress, setScanProgress] = useState<ScanProgress>({
    active: false,
    scanType: 'light',
    percentage: 0,
    phase: 'initializing',
    message: '',
  });

  const addPhoneLookup = useCallback((result: Record<string, unknown>) => {
    setPhoneHistory((prev) => [{ ...result, _ts: Date.now() }, ...prev].slice(0, 50));
  }, []);

  const startScan = useCallback((scanType: ScanProgress['scanType'] = 'light') => {
    setScanProgress({
      active: true,
      scanType,
      percentage: 0,
      phase: 'initializing',
      message: `Starting ${scanType} scan...`,
    });
  }, []);

  const updateProgress = useCallback((phase: string, percentage: number, message: string) => {
    setScanProgress((prev) => ({
      ...prev,
      phase,
      percentage: Math.min(Math.max(percentage, 0), 100),
      message,
    }));
  }, []);

  const completeScan = useCallback(() => {
    setScanProgress({
      active: false,
      scanType: 'light',
      percentage: 100,
      phase: 'completed',
      message: 'Scan completed',
    });
  }, []);

  const value = useMemo<CaseContextValue>(
    () => ({
      phoneHistory,
      addPhoneLookup,
      activeTab,
      setActiveTab,
      investigationFilters,
      setInvestigationFilters,
      selectedNode,
      setSelectedNode,
      graphFilters,
      setGraphFilters,
      scanProgress,
      startScan,
      updateProgress,
      completeScan,
    }),
    [
      phoneHistory,
      addPhoneLookup,
      activeTab,
      investigationFilters,
      selectedNode,
      graphFilters,
      scanProgress,
      startScan,
      updateProgress,
      completeScan,
    ],
  );

  return <CaseContext.Provider value={value}>{children}</CaseContext.Provider>;
}

export function useCaseContext() {
  const ctx = useContext(CaseContext);
  if (!ctx) throw new Error('useCaseContext must be used within CaseProvider');
  return ctx;
}

