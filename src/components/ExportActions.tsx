import { toPng } from 'html-to-image';
import { AlertCircle, Check, Copy, Download, FileText, Loader2 } from 'lucide-react';
import { RefObject, useEffect, useRef, useState } from 'react';
import { SolveResult } from '../engine/types';
import { ThemeMode } from '../store/useCalculatorStore';

interface ExportActionsProps {
  result: SolveResult;
  cardRef: RefObject<HTMLDivElement | null>;
  theme: ThemeMode;
  selectedMethodId?: string;
  detailedMode?: boolean;
}

async function copyTextWithFallback(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to legacy textarea copy
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } finally {
    document.body.removeChild(textarea);
  }
  if (!ok) {
    throw new Error('Copy command failed');
  }
}

export function buildPlainTextExport(
  result: SolveResult,
  selectedMethodId?: string,
  detailedMode = false,
): string {
  const method =
    result.methods.find((m) => m.id === selectedMethodId) ?? result.methods[0];
  const lines = [result.inputLatex, `= ${result.finalAnswerPlain}`];
  if (method) {
    if (result.methods.length > 1) {
      lines.push(`[${method.nameTh}]`);
    }
    method.steps.forEach((s, i) => {
      lines.push(`${i + 1}. ${s.titleTh}: ${s.summaryTh}`);
      if (detailedMode && s.detailRuleTh) {
        lines.push(`   • ${s.detailRuleTh}`);
      }
    });
  }
  return lines.join('\n');
}

export function ExportActions({
  result,
  cardRef,
  theme,
  selectedMethodId,
  detailedMode = false,
}: ExportActionsProps) {
  const [done, setDone] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    };
  }, []);

  const flash = (key: string) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setErrorMsg(null);
    setDone(key);
    flashTimerRef.current = setTimeout(() => {
      setDone(null);
      flashTimerRef.current = null;
    }, 1500);
  };

  const showError = (message: string) => {
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    setErrorMsg(message);
    errorTimerRef.current = setTimeout(() => {
      setErrorMsg(null);
      errorTimerRef.current = null;
    }, 3000);
  };

  const copyLatex = async () => {
    try {
      await copyTextWithFallback(result.finalAnswerLatex || result.inputLatex);
      flash('latex');
    } catch {
      showError('ไม่สามารถคัดลอก LaTeX ได้');
    }
  };

  const copyPlainText = async () => {
    const text = buildPlainTextExport(result, selectedMethodId, detailedMode);
    try {
      await copyTextWithFallback(text);
      flash('text');
    } catch {
      showError('ไม่สามารถคัดลอกข้อความได้');
    }
  };

  const savePng = async () => {
    if (isExporting) return;
    const el = cardRef.current;
    if (!el) return;
    setIsExporting(true);
    setErrorMsg(null);
    try {
      const dataUrl = await toPng(el, {
        pixelRatio: 2,
        backgroundColor: theme === 'dark' ? '#1c202a' : '#ffffff',
      });
      const link = document.createElement('a');
      link.download = `mathcraft-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
      flash('png');
    } catch {
      showError('ไม่สามารถบันทึกรูปภาพ PNG ได้');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={copyLatex}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-700 dark:text-slate-200 transition"
        >
          {done === 'latex' ? (
            <Check className="w-3.5 h-3.5 text-emerald-600" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span>LaTeX</span>
        </button>
        <button
          type="button"
          onClick={copyPlainText}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-700 dark:text-slate-200 transition"
        >
          {done === 'text' ? (
            <Check className="w-3.5 h-3.5 text-emerald-600" />
          ) : (
            <FileText className="w-3.5 h-3.5" />
          )}
          <span>Text</span>
        </button>
        <button
          type="button"
          onClick={savePng}
          disabled={isExporting}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-700 dark:text-slate-200 transition disabled:opacity-60 disabled:cursor-wait"
        >
          {isExporting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : done === 'png' ? (
            <Check className="w-3.5 h-3.5 text-emerald-600" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          <span>PNG</span>
        </button>
      </div>

      {errorMsg && (
        <span
          role="alert"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </span>
      )}
    </div>
  );
}
