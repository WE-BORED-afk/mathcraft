import { useCallback, useEffect, useRef, useState } from 'react';
import { evaluateFast } from '../engine/fastEngine';
import { classifyLatexInput, normalizeLatex } from '../engine/latexParser';
import { sympyClient } from '../engine/sympyClient';
import {
  AngleMode,
  DOMAIN_LABELS_TH,
  HistoryItem,
  SolveResult,
  WorkerStatus,
} from '../engine/types';

const STORAGE_KEY_SETTINGS = 'mathcraft_settings_v2';
const STORAGE_KEY_HISTORY = 'mathcraft_history_v1';
const MAX_HISTORY_ITEMS = 200;

export type ThemeMode = 'dark' | 'light';

type SolveResultWithAngle = SolveResult & { angleMode?: AngleMode };

interface SympyStateEntry {
  result: SolveResultWithAngle;
  requestLatex: string;
  angleMode: AngleMode;
}

type SympyClientCompat = typeof sympyClient & {
  retry?: () => Promise<void> | void;
  onStatus?: (listener: (status: WorkerStatus, error?: string) => void) => () => void;
};

interface SavedSettings {
  theme: ThemeMode;
  angleMode: AngleMode;
  detailedMode: boolean;
}

function loadSettings(): SavedSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SETTINGS);
    if (!raw) return { theme: 'light', angleMode: 'DEG', detailedMode: false };
    const parsed = JSON.parse(raw) as Partial<SavedSettings>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      angleMode: parsed.angleMode === 'RAD' ? 'RAD' : 'DEG',
      detailedMode: Boolean(parsed.detailedMode),
    };
  } catch {
    return { theme: 'light', angleMode: 'DEG', detailedMode: false };
  }
}

function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryItem[]) : [];
  } catch {
    return [];
  }
}

export function useCalculatorStore() {
  const initialSettings = useRef(loadSettings()).current;

  const [latex, setLatexState] = useState<string>('');
  const [theme, setTheme] = useState<ThemeMode>(initialSettings.theme);
  const [angleMode, setAngleMode] = useState<AngleMode>(initialSettings.angleMode);
  const [detailedMode, setDetailedMode] = useState<boolean>(initialSettings.detailedMode);
  const [workerStatus, setWorkerStatus] = useState<WorkerStatus>('loading');
  const [workerError, setWorkerError] = useState<string | undefined>(undefined);

  const [fastResult, setFastResult] = useState<SolveResultWithAngle | null>(null);
  const [sympyState, setSympyState] = useState<SympyStateEntry | null>(null);
  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory());

  const solveVersionRef = useRef(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDispatchedRef = useRef<{ latex: string; angleMode: AngleMode } | null>(null);
  const workerStatusRef = useRef<WorkerStatus>(workerStatus);
  workerStatusRef.current = workerStatus;

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', theme === 'dark' ? '#13161d' : '#f5f6f8');
    }
    try {
      localStorage.setItem(
        STORAGE_KEY_SETTINGS,
        JSON.stringify({ theme, angleMode, detailedMode }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [theme, angleMode, detailedMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(history));
    } catch {
      // Ignore quota errors
    }
  }, [history]);

  useEffect(() => {
    const client = sympyClient as SympyClientCompat;
    client.init();
    const subscribe = client.subscribeStatus
      ? client.subscribeStatus.bind(client)
      : client.onStatus?.bind(client);
    if (!subscribe) return;
    return subscribe((status, err) => {
      workerStatusRef.current = status;
      setWorkerStatus(status);
      setWorkerError(err);
    });
  }, []);

  const addHistoryItem = useCallback((res: SolveResult, usedAngle: AngleMode) => {
    if (!res.ok || !res.inputLatex) return;
    setHistory((prev) => {
      const existing = prev.find(
        (item) => item.latex === res.inputLatex && item.angleMode === usedAngle,
      );
      if (existing) {
        const updated: HistoryItem = {
          ...existing,
          answerLatex: res.finalAnswerLatex,
          answerPlain: res.finalAnswerPlain,
          domain: res.domain,
          domainLabelTh: res.domainLabelTh,
          timestamp: Date.now(),
        };
        return [updated, ...prev.filter((i) => i.id !== existing.id)];
      }
      const nextItem: HistoryItem = {
        id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        latex: res.inputLatex,
        answerLatex: res.finalAnswerLatex,
        answerPlain: res.finalAnswerPlain,
        domain: res.domain,
        domainLabelTh: res.domainLabelTh,
        angleMode: usedAngle,
        timestamp: Date.now(),
        bookmarked: false,
      };
      const combined = [nextItem, ...prev];
      if (combined.length <= MAX_HISTORY_ITEMS) return combined;
      const bookmarked = combined.filter((i) => i.bookmarked);
      const unbookmarked = combined
        .filter((i) => !i.bookmarked)
        .slice(0, Math.max(0, MAX_HISTORY_ITEMS - bookmarked.length));
      return [...bookmarked, ...unbookmarked].sort((a, b) => b.timestamp - a.timestamp);
    });
  }, []);

  const solveExpression = useCallback(
    async (targetLatex: string, targetAngle: AngleMode, saveToHistory = false) => {
      const norm = normalizeLatex(targetLatex);
      if (!norm) {
        solveVersionRef.current += 1;
        lastDispatchedRef.current = null;
        setFastResult(null);
        setSympyState(null);
        setIsSolving(false);
        return;
      }

      const rawInstant = evaluateFast(norm, targetAngle);
      const instant: SolveResultWithAngle | null = rawInstant
        ? { ...rawInstant, angleMode: targetAngle }
        : null;
      setFastResult(instant);

      // Guard: never send to SymPy when worker is not ready (preserves fastResult on error/loading)
      if (workerStatusRef.current !== 'ready') {
        setIsSolving(false);
        if (saveToHistory && instant && instant.ok) {
          addHistoryItem(instant, targetAngle);
        }
        return;
      }

      lastDispatchedRef.current = { latex: norm, angleMode: targetAngle };
      const reqVersion = ++solveVersionRef.current;
      setIsSolving(true);

      const rawRes = (await sympyClient.solve(norm, targetAngle)) as SolveResultWithAngle;
      if (reqVersion !== solveVersionRef.current) return;

      const res: SolveResultWithAngle = {
        ...rawRes,
        angleMode: rawRes.angleMode ?? targetAngle,
      };

      setIsSolving(false);
      // Ignore superseded/cancelled worker responses (empty errorTh)
      if (!res.ok && !res.errorTh) return;
      // If worker errored out mid-request while fastResult is valid, don't clobber fastResult
      if (!res.ok && workerStatusRef.current !== 'ready' && instant && instant.ok) {
        if (saveToHistory) {
          addHistoryItem(instant, targetAngle);
        }
        return;
      }

      setSympyState({ result: res, requestLatex: norm, angleMode: targetAngle });
      if (res.ok) {
        if (res.methods.length > 0) {
          setSelectedMethodId(res.methods[0].id);
        }
        if (saveToHistory) {
          addHistoryItem(res, targetAngle);
        }
      }
    },
    [addHistoryItem],
  );

  // Auto-solve debounce (~450ms) when user types & SymPy worker is ready
  useEffect(() => {
    clearDebounce();
    const norm = normalizeLatex(latex);
    if (!norm) {
      solveVersionRef.current += 1;
      lastDispatchedRef.current = null;
      setFastResult(null);
      setSympyState(null);
      setIsSolving(false);
      return;
    }
    if (workerStatus !== 'ready') return;

    // Skip duplicate solve if an explicit action already dispatched this exact (latex, angleMode)
    if (
      lastDispatchedRef.current &&
      lastDispatchedRef.current.latex === norm &&
      lastDispatchedRef.current.angleMode === angleMode
    ) {
      return;
    }

    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      void solveExpression(norm, angleMode, false);
    }, 450);

    return () => {
      clearDebounce();
    };
  }, [latex, angleMode, workerStatus, solveExpression, clearDebounce]);

  const setLatex = useCallback(
    (nextLatex: string) => {
      clearDebounce();
      const norm = normalizeLatex(nextLatex);
      solveVersionRef.current += 1;
      lastDispatchedRef.current = null;
      setIsSolving(false);
      setLatexState(nextLatex);

      const rawInstant = evaluateFast(nextLatex, angleMode);
      setFastResult(rawInstant ? { ...rawInstant, angleMode } : null);
      setSympyState((prev) =>
        prev && norm && prev.requestLatex === norm && prev.angleMode === angleMode ? prev : null,
      );
    },
    [angleMode, clearDebounce],
  );

  const clearAll = useCallback(() => {
    clearDebounce();
    solveVersionRef.current += 1;
    lastDispatchedRef.current = null;
    setLatexState('');
    setFastResult(null);
    setSympyState(null);
    setIsSolving(false);
    setSelectedMethodId('');
  }, [clearDebounce]);

  const solveCurrent = useCallback(
    (overrideLatex?: string) => {
      clearDebounce();
      const target = overrideLatex !== undefined ? overrideLatex : latex;
      if (overrideLatex !== undefined) {
        setLatexState(overrideLatex);
        setSympyState(null);
      }
      void solveExpression(target, angleMode, true);
    },
    [latex, angleMode, solveExpression, clearDebounce],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const toggleAngleMode = useCallback(() => {
    clearDebounce();
    const next: AngleMode = angleMode === 'DEG' ? 'RAD' : 'DEG';
    solveVersionRef.current += 1;
    lastDispatchedRef.current = null;
    setAngleMode(next);
    setSympyState(null);
    setIsSolving(false);

    const rawInstant = evaluateFast(latex, next);
    setFastResult(rawInstant ? { ...rawInstant, angleMode: next } : null);

    if (normalizeLatex(latex) && workerStatusRef.current === 'ready') {
      void solveExpression(latex, next, false);
    }
  }, [angleMode, latex, solveExpression, clearDebounce]);

  const toggleDetailedMode = useCallback(() => {
    setDetailedMode((prev) => !prev);
  }, []);

  const toggleBookmark = useCallback((id: string) => {
    setHistory((prev) =>
      prev.map((item) => (item.id === id ? { ...item, bookmarked: !item.bookmarked } : item)),
    );
  }, []);

  const deleteHistoryItem = useCallback((id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearHistory = useCallback((keepBookmarks = true) => {
    setHistory((prev) => (keepBookmarks ? prev.filter((i) => i.bookmarked) : []));
  }, []);

  const loadFromHistory = useCallback(
    (item: HistoryItem) => {
      clearDebounce();
      solveVersionRef.current += 1;
      lastDispatchedRef.current = null;
      setAngleMode(item.angleMode);
      setLatexState(item.latex);
      setSympyState(null);
      void solveExpression(item.latex, item.angleMode, false);
    },
    [solveExpression, clearDebounce],
  );

  const retryWorker = useCallback(() => {
    lastDispatchedRef.current = null;
    setWorkerError(undefined);
    const client = sympyClient as SympyClientCompat;
    if (typeof client.retry === 'function') {
      void client.retry();
    } else {
      client.init();
    }
  }, []);

  const normalizedLatex = normalizeLatex(latex);
  const sympyResult = sympyState?.result ?? null;

  const matchedSympyResult =
    sympyState &&
    normalizedLatex.length > 0 &&
    sympyState.requestLatex === normalizedLatex &&
    sympyState.angleMode === angleMode &&
    (!sympyState.result.angleMode || sympyState.result.angleMode === angleMode)
      ? sympyState.result
      : null;

  const matchedFastResult =
    fastResult &&
    normalizedLatex.length > 0 &&
    fastResult.inputLatex === normalizedLatex &&
    (!fastResult.angleMode || fastResult.angleMode === angleMode)
      ? fastResult
      : null;

  const activeResult: SolveResult | null = matchedSympyResult ?? matchedFastResult;

  const saveCurrentToHistory = useCallback(() => {
    if (activeResult && activeResult.ok) {
      addHistoryItem(activeResult, angleMode);
    }
  }, [activeResult, angleMode, addHistoryItem]);

  const detectedDomain = classifyLatexInput(latex);
  const detectedDomainLabelTh = DOMAIN_LABELS_TH[detectedDomain];

  return {
    latex,
    setLatex,
    clearAll,
    solveCurrent,
    saveCurrentToHistory,
    theme,
    toggleTheme,
    angleMode,
    toggleAngleMode,
    detailedMode,
    toggleDetailedMode,
    workerStatus,
    workerError,
    retryWorker,
    isSolving,
    fastResult,
    sympyResult,
    activeResult,
    selectedMethodId,
    setSelectedMethodId,
    detectedDomain,
    detectedDomainLabelTh,
    history,
    toggleBookmark,
    deleteHistoryItem,
    clearHistory,
    loadFromHistory,
  };
}
