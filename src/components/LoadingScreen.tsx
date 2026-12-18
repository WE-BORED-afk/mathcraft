import { useEffect, useState } from 'react';

interface LoadingScreenProps {
  loading: boolean;
}

export function LoadingScreen({ loading }: LoadingScreenProps) {
  const [visible, setVisible] = useState(loading);
  const [fading, setFading] = useState(false);

  useEffect(() => {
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
  }, [loading]);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="กำลังโหลด"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#f5f6f8] dark:bg-[#13161d] transition-opacity duration-250 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <img
        src="/icons/icon.svg"
        alt="MathCraft"
        className="w-12 h-12 rounded-2xl shadow-sm"
      />
      <div className="w-8 h-8 rounded-full border-[3px] border-slate-200 dark:border-slate-700 border-t-rose-700 dark:border-t-rose-400 animate-spin" />
      <span className="text-sm font-semibold tracking-tight text-slate-700 dark:text-slate-200">
        MathCraft
      </span>
    </div>
  );
}
