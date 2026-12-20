import { ArrowLeftRight, ArrowRight, LineChart } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AngleMode, SolveResult } from '../engine/types';
import { KatexMath } from './KatexMath';

interface AnswerBarProps {
  result: (SolveResult & { angleMode?: AngleMode }) | null;
  isSolving: boolean;
  hasInput: boolean;
  onShowSteps: () => void;
  onShowGraph?: () => void;
}

export function AnswerBar({
  result,
  isSolving,
  hasInput,
  onShowSteps,
  onShowGraph,
}: AnswerBarProps) {
  const [altIdx, setAltIdx] = useState<number>(-1);

  useEffect(() => {
    setAltIdx(-1);
  }, [result?.inputLatex, result?.finalAnswerLatex, result?.angleMode]);

  const forms = result?.ok ? (result.alternativeForms ?? []) : [];
  const activeIdx = altIdx >= 0 && altIdx < forms.length ? altIdx : -1;
  const displayedLatex =
    result?.ok ? (activeIdx === -1 ? result.finalAnswerLatex : forms[activeIdx].latex) : '';

  const inlineAlts = activeIdx === -1 ? forms.slice(0, 2) : [];

  const cycleForm = () => {
    if (forms.length === 0) return;
    setAltIdx(activeIdx + 1 >= forms.length ? -1 : activeIdx + 1);
  };

  return (
    <div className="min-h-[84px] py-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1c202a] px-3.5 shadow-xs flex items-center justify-between gap-3">
      {/* Left: Flexible-height answer + inline alternative forms slot */}
      <div className="min-w-0 flex-1 pl-3 border-l-[3px] border-rose-700/80 dark:border-rose-500/80 flex items-center min-h-[64px] max-h-[168px] overflow-y-auto scrollbar-thin">
        {!hasInput ? (
          <span className="text-lg font-medium text-slate-300 dark:text-slate-600 select-none">
            =
          </span>
        ) : result && !result.ok ? (
          <span className="text-xs sm:text-sm text-rose-700 dark:text-rose-300 line-clamp-3">
            {result.errorTh || 'ตรวจสอบรูปแบบโจทย์'}
          </span>
        ) : result && displayedLatex ? (
          <div className="w-full min-w-0 flex flex-col justify-center gap-1 py-0.5">
            <div className="mc-answer-katex text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-50 overflow-x-auto whitespace-nowrap leading-snug py-0.5 flex items-center gap-2 scrollbar-thin">
              <KatexMath latex={displayedLatex} />
              {isSolving && (
                <span className="inline-flex gap-1 shrink-0" aria-label="กำลังวิเคราะห์เพิ่มเติม">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-pulse" />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-pulse [animation-delay:150ms]" />
                </span>
              )}
            </div>
            {inlineAlts.length > 0 ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 overflow-x-auto whitespace-nowrap py-0.5 scrollbar-thin">
                {inlineAlts.map((alt, i) => (
                  <span
                    key={`${alt.labelTh}-${i}`}
                    className="inline-flex items-center gap-1 shrink-0"
                  >
                    {i > 0 && <span className="text-slate-300 dark:text-slate-600">·</span>}
                    <KatexMath latex={alt.latex} />
                  </span>
                ))}
              </div>
            ) : activeIdx >= 0 ? (
              <span className="text-[10px] leading-tight text-slate-500 dark:text-slate-400 truncate">
                {forms[activeIdx].labelTh}
              </span>
            ) : null}
          </div>
        ) : isSolving ? (
          <div className="flex items-center gap-1.5 text-slate-400" aria-label="กำลังคำนวณ">
            <span className="w-2 h-2 rounded-full bg-slate-400 animate-pulse" />
            <span className="w-2 h-2 rounded-full bg-slate-400 animate-pulse [animation-delay:150ms]" />
            <span className="w-2 h-2 rounded-full bg-slate-400 animate-pulse [animation-delay:300ms]" />
          </div>
        ) : (
          <span className="text-lg font-medium text-slate-300 dark:text-slate-600 select-none">
            ⋯
          </span>
        )}
      </div>

      {/* Right: Action controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {result?.ok && forms.length > 0 && (
          <button
            type="button"
            onClick={cycleForm}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
            title="สลับรูปคำตอบ"
            aria-label="สลับรูปคำตอบ"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
        )}

        {result?.ok && result.graph && onShowGraph && (
          <button
            type="button"
            onClick={onShowGraph}
            className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
            aria-label="ดูกราฟ"
          >
            <LineChart className="w-4 h-4" />
          </button>
        )}

        {result?.ok && (
          <button
            type="button"
            onClick={onShowSteps}
            className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold bg-rose-700 hover:bg-rose-800 text-white shadow-xs active:scale-95 transition"
          >
            <span>วิธีทำ</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
