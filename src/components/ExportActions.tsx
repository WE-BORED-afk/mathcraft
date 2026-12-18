import { toPng } from 'html-to-image';
import { Check, Copy, Download, FileText } from 'lucide-react';
import { RefObject, useState } from 'react';
import { SolveResult } from '../engine/types';
import { ThemeMode } from '../store/useCalculatorStore';

interface ExportActionsProps {
  result: SolveResult;
  cardRef: RefObject<HTMLDivElement | null>;
  theme: ThemeMode;
}

export function ExportActions({ result, cardRef, theme }: ExportActionsProps) {
  const [done, setDone] = useState<string | null>(null);

  const flash = (key: string) => {
    setDone(key);
    setTimeout(() => setDone(null), 1500);
  };

  const copyLatex = async () => {
    try {
      await navigator.clipboard.writeText(result.finalAnswerLatex || result.inputLatex);
      flash('latex');
    } catch {
      // ignore
    }
  };

  const copyPlainText = async () => {
    const method = result.methods[0];
    const lines = [
      result.inputLatex,
      `= ${result.finalAnswerPlain}`,
      ...(method ? method.steps.map((s, i) => `${i + 1}. ${s.titleTh}: ${s.summaryTh}`) : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      flash('text');
    } catch {
      // ignore
    }
  };

  const savePng = async () => {
    const el = cardRef.current;
    if (!el) return;
    try {
      const dataUrl = await toPng(el, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: theme === 'dark' ? '#1c202a' : '#ffffff',
      });
      const link = document.createElement('a');
      link.download = `mathcraft-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
      flash('png');
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={copyLatex}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-700 dark:text-slate-200 transition"
      >
        {done === 'latex' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
        <span>LaTeX</span>
      </button>
      <button
        type="button"
        onClick={copyPlainText}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-700 dark:text-slate-200 transition"
      >
        {done === 'text' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <FileText className="w-3.5 h-3.5" />}
        <span>Text</span>
      </button>
      <button
        type="button"
        onClick={savePng}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-700 dark:text-slate-200 transition"
      >
        {done === 'png' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Download className="w-3.5 h-3.5" />}
        <span>PNG</span>
      </button>
    </div>
  );
}
