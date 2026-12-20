import { BookOpen, GraduationCap, Loader2 } from 'lucide-react';
import { useRef } from 'react';
import { SolveResult } from '../engine/types';
import { ThemeMode } from '../store/useCalculatorStore';
import { ExportActions } from './ExportActions';
import { KatexMath, shouldPrefixEquals } from './KatexMath';

interface StepByStepViewProps {
  result: SolveResult | null;
  isSolving: boolean;
  detailedMode: boolean;
  onToggleDetailedMode: () => void;
  selectedMethodId: string;
  onSelectMethod: (id: string) => void;
  theme: ThemeMode;
}

export function StepByStepView({
  result,
  isSolving,
  detailedMode,
  onToggleDetailedMode,
  selectedMethodId,
  onSelectMethod,
  theme,
}: StepByStepViewProps) {
  const exportRef = useRef<HTMLDivElement>(null);

  if (!result && !isSolving) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1c202a] p-8 flex flex-col items-center justify-center text-slate-400 dark:text-slate-500">
        <BookOpen className="w-7 h-7 mb-2 opacity-50" />
        <span className="text-xs">วิธีทำจะแสดงที่นี่</span>
      </div>
    );
  }

  if (result && !result.ok) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300">
        {result.errorTh || 'ไม่สามารถประมวลผลโจทย์นี้ได้ กรุณาตรวจสอบรูปแบบสมการ'}
      </div>
    );
  }

  const methods = result?.methods ?? [];
  const activeMethod =
    methods.find((m) => m.id === selectedMethodId) ?? methods[0] ?? null;
  const prefixEquals = result ? shouldPrefixEquals(result.finalAnswerLatex) : false;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1c202a] shadow-xs overflow-hidden">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161922]">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            วิธีทำ
          </h2>
          {isSolving && result && (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
              <span>กำลังวิเคราะห์...</span>
            </span>
          )}
        </div>

        {/* Toggle Switch: ละเอียด */}
        <button
          type="button"
          role="switch"
          aria-checked={detailedMode}
          onClick={onToggleDetailedMode}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition shrink-0 ${
            detailedMode
              ? 'bg-amber-500/15 border-amber-500/50 text-amber-800 dark:text-amber-300'
              : 'bg-white dark:bg-[#232834] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#2b3140]'
          }`}
        >
          <GraduationCap className="w-3.5 h-3.5" />
          <span>ละเอียด</span>
          <span
            className={`inline-flex items-center w-7 h-3.5 rounded-full p-0.5 transition ${
              detailedMode ? 'bg-amber-500 justify-end' : 'bg-slate-300 dark:bg-slate-600 justify-start'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-full bg-white" />
          </span>
        </button>
      </div>

      {/* Solution Content */}
      <div ref={exportRef} className="p-4 space-y-3.5">
        {isSolving && !result ? (
          <div
            role="status"
            aria-live="polite"
            className="py-6 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400"
          >
            <Loader2 className="w-6 h-6 animate-spin text-rose-600 dark:text-rose-400" />
            <span className="text-xs font-medium">กำลังคำนวณวิธีทำทีละขั้น...</span>
            <div className="w-full max-w-md space-y-2 pt-1">
              <div className="h-3.5 rounded-md bg-slate-200/70 dark:bg-slate-800 animate-pulse w-3/4 mx-auto" />
              <div className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse w-5/6 mx-auto" />
            </div>
          </div>
        ) : result ? (
          <>
            {/* Compact Problem -> Answer header */}
            <div className="rounded-xl bg-slate-50 dark:bg-[#151821] border border-slate-200/80 dark:border-slate-800 p-3 space-y-1.5">
              <div className="text-base text-slate-800 dark:text-slate-200 overflow-x-auto">
                <KatexMath latex={result.inputLatex} />
              </div>
              <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800 text-lg sm:text-xl font-bold text-rose-700 dark:text-rose-400 overflow-x-auto">
                {prefixEquals ? '= ' : ''}
                <KatexMath latex={result.finalAnswerLatex} />
              </div>
              {result.alternativeForms.length > 0 && (
                <div className="pt-1 flex flex-wrap gap-1.5">
                  {result.alternativeForms.map((alt, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs bg-white dark:bg-[#1c202a] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                    >
                      <span className="text-slate-400">{alt.labelTh}:</span>
                      <KatexMath latex={alt.latex} />
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Method Selector Pills */}
            {methods.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {methods.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMethod(m.id)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border transition ${
                      activeMethod?.id === m.id
                        ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-100'
                        : 'bg-slate-50 dark:bg-[#232834] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-[#2b3140]'
                    }`}
                  >
                    {m.nameTh}
                  </button>
                ))}
              </div>
            )}

            {/* Steps */}
            {activeMethod && (
              <div className="space-y-2.5">
                {activeMethod.steps.map((step, index) => (
                  <div
                    key={step.id}
                    className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#171b24] p-3 space-y-2"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {step.titleTh}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                          {step.summaryTh}
                        </p>
                      </div>
                    </div>

                    <div className="ml-7 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#1c202a] border border-slate-200/70 dark:border-slate-800 overflow-x-auto text-slate-900 dark:text-slate-100">
                      <KatexMath latex={step.expressionLatex} displayMode />
                    </div>

                    {detailedMode && (
                      <div className="ml-7 rounded-lg border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 space-y-1">
                        <p className="text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                          {step.detailRuleTh}
                        </p>
                        {step.formulaLatex && (
                          <div className="overflow-x-auto text-amber-950 dark:text-amber-100">
                            <KatexMath latex={step.formulaLatex} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : null}
      </div>

      {/* Compact Export Footer */}
      {result && (
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#161922]">
          <ExportActions
            result={result}
            cardRef={exportRef}
            theme={theme}
            selectedMethodId={activeMethod?.id}
            detailedMode={detailedMode}
          />
        </div>
      )}
    </div>
  );
}
