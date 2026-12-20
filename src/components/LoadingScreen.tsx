import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';

interface LoadingScreenProps {
  loading: boolean;
  error?: string;
  onRetry?: () => void;
}

/**
 * Non-blocking status banner for SymPy Pyodide engine initialization and error recovery.
 * Allows immediate interaction with the instant local fastEngine and History while WASM loads.
 */
export function LoadingScreen({ loading, error, onRetry }: LoadingScreenProps) {
  const [visible, setVisible] = useState(loading);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (error) {
      setVisible(false);
      setFading(false);
      return;
    }
    if (loading) {
      setVisible(true);
      setFading(false);
      return;
    }
    setFading(true);
    const timer = setTimeout(() => {
      setVisible(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [loading, error]);

  if (error) {
    return (
      <div
        role="alert"
        className="border-b border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/50"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span className="truncate">
              เอนจิน SymPy ขัดข้อง: {error} (ยังคำนวณเลขคณิตพื้นฐานได้)
            </span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold bg-rose-700 hover:bg-rose-800 text-white transition shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>ลองใหม่</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="กำลังเตรียมเอนจิน SymPy"
      className={`border-b border-amber-200/80 dark:border-amber-900/50 bg-amber-50/90 dark:bg-amber-950/35 transition-opacity duration-250 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-5 py-1.5 flex items-center justify-center gap-2 text-xs font-medium text-amber-900 dark:text-amber-200">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600 dark:text-amber-400 shrink-0" />
        <span>กำลังเตรียมเอนจิน SymPy ออฟไลน์... (ใช้งานคำนวณเลขคณิตและประวัติได้ทันที)</span>
      </div>
    </div>
  );
}
