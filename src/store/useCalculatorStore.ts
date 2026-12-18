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

  const [fastResult, setFastResult] = useState<SolveResult | null>(null);
  const [sympyResult, setSympyResult] = useState<SolveResult | null>(null);
  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory());

  const solveVersionRef = useRef(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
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
    sympyClient.init();
    return sympyClient.subscribeStatus((status, err) => {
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
        setFastResult(null);
        setSympyResult(null);
        setIsSolving(false);
        return;
      }

      const instant = evaluateFast(norm, targetAngle);
      setFastResult(instant);

      const reqVersion = ++solveVersionRef.current;
      setIsSolving(true);

      const res = await sympyClient.solve(norm, targetAngle);
      if (reqVersion !== solveVersionRef.current) return;

      setIsSolving(false);
      setSympyResult(res);
      if (res.ok && res.methods.length > 0) {
        setSelectedMethodId(res.methods[0].id);
        if (saveToHistory) {
          addHistoryItem(res, targetAngle);
        }
      }
    },
    [addHistoryItem],
  );

  // Auto-solve debounce (~450ms) when user types & SymPy worker is ready
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    const norm = normalizeLatex(latex);
    if (!norm) {
      setFastResult(null);
      setSympyResult(null);
      setIsSolving(false);
      return;
    }
    if (workerStatus !== 'ready') return;

    debounceTimerRef.current = setTimeout(() => {
      void solveExpression(norm, angleMode, false);
    }, 450);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [latex, angleMode, workerStatus, solveExpression]);

  const setLatex = useCallback(
    (nextLatex: string) => {
      setLatexState(nextLatex);
      const instant = evaluateFast(nextLatex, angleMode);
      setFastResult(instant);
      if (!normalizeLatex(nextLatex)) {
        setSympyResult(null);
      }
    },
    [angleMode],
  );

  const solveCurrent = useCallback(
    (overrideLatex?: string) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      const target = overrideLatex !== undefined ? overrideLatex : latex;
      if (overrideLatex !== undefined) {
        setLatexState(overrideLatex);
      }
      void solveExpression(target, angleMode, true);
    },
    [latex, angleMode, solveExpression],
  );

  const saveCurrentToHistory = useCallback(() => {
    if (sympyResult && sympyResult.ok) {
      addHistoryItem(sympyResult, angleMode);
    } else if (fastResult && fastResult.ok) {
      addHistoryItem(fastResult, angleMode);
    }
  }, [sympyResult, fastResult, angleMode, addHistoryItem]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const toggleAngleMode = useCallback(() => {
    setAngleMode((prev) => {
      const next: AngleMode = prev === 'DEG' ? 'RAD' : 'DEG';
      setFastResult(evaluateFast(latex, next));
      if (normalizeLatex(latex) && workerStatus === 'ready') {
        void solveExpression(latex, next, false);
      }
      return next;
    });
  }, [latex, workerStatus, solveExpression]);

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
      setAngleMode(item.angleMode);
      setLatexState(item.latex);
      void solveExpression(item.latex, item.angleMode, false);
    },
    [solveExpression],
  );

  const activeResult =
    sympyResult && sympyResult.inputLatex === normalizeLatex(latex)
      ? sympyResult
      : fastResult;

  const detectedDomain = classifyLatexInput(latex);
  const detectedDomainLabelTh = DOMAIN_LABELS_TH[detectedDomain];

  return {
    latex,
    setLatex,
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
