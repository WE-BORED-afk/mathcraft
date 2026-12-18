import {
  ArrowLeft,
  ArrowRight,
  CornerDownLeft,
  Delete,
  History,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorSlotContext } from '../engine/slotContext';
import { AngleMode } from '../engine/types';

export type KeypadTab = 'basic' | 'func' | 'trig' | 'calculus';

interface KeyVariant {
  label: string;
  insert: string;
}

interface KeyDef {
  label: string;
  insert?: string;
  action?: 'deg_rad' | 'matrix_builder';
  kind?: 'digit' | 'op' | 'sym';
  allowInVariableSlot?: boolean;
  variants?: KeyVariant[];
}

interface MathKeypadProps {
  angleMode: AngleMode;
  slotContext: EditorSlotContext;
  onToggleAngleMode: () => void;
  onInsert: (latex: string) => void;
  onNewLine: () => void;
  onCommand: (cmd: string) => void;
  onOpenHistory: () => void;
  onOpenMatrixBuilder: () => void;
}

const BASIC_KEYS: KeyDef[] = [
  {
    label: '(□)',
    insert: '(#0)',
    kind: 'sym',
    variants: [
      { label: '(□)', insert: '(#0)' },
      { label: '(', insert: '(' },
      { label: ')', insert: ')' },
    ],
  },
  {
    label: '>',
    insert: '>',
    kind: 'sym',
    variants: [
      { label: '>', insert: '>' },
      { label: '≥', insert: '\\ge ' },
      { label: '<', insert: '<' },
      { label: '≤', insert: '\\le ' },
    ],
  },
  { label: '7', insert: '7', kind: 'digit' },
  { label: '8', insert: '8', kind: 'digit' },
  { label: '9', insert: '9', kind: 'digit' },
  { label: '÷', insert: '\\div ', kind: 'op' },

  {
    label: '□/□',
    insert: '\\frac{#@}{#?}',
    kind: 'sym',
    variants: [
      { label: '□/□', insert: '\\frac{#@}{#?}' },
      { label: '□ □/□', insert: '#?\\:\\frac{#?}{#?}' },
    ],
  },
  {
    label: '√□',
    insert: '\\sqrt{#0}',
    kind: 'sym',
    variants: [
      { label: '√□', insert: '\\sqrt{#0}' },
      { label: '³√□', insert: '\\sqrt[3]{#0}' },
      { label: 'ⁿ√□', insert: '\\sqrt[#?]{#0}' },
    ],
  },
  { label: '4', insert: '4', kind: 'digit' },
  { label: '5', insert: '5', kind: 'digit' },
  { label: '6', insert: '6', kind: 'digit' },
  { label: '×', insert: '\\times ', kind: 'op' },

  {
    label: '□²',
    insert: '#@^{2}',
    kind: 'sym',
    variants: [
      { label: '□²', insert: '#@^{2}' },
      { label: '□³', insert: '#@^{3}' },
      { label: '□ⁿ', insert: '#@^{#?}' },
    ],
  },
  {
    label: 'x',
    insert: 'x',
    kind: 'sym',
    allowInVariableSlot: true,
    variants: [
      { label: 'x', insert: 'x' },
      { label: 'y', insert: 'y' },
      { label: 'z', insert: 'z' },
    ],
  },
  { label: '1', insert: '1', kind: 'digit' },
  { label: '2', insert: '2', kind: 'digit' },
  { label: '3', insert: '3', kind: 'digit' },
  { label: '−', insert: '-', kind: 'op' },

  {
    label: 'π',
    insert: '\\pi ',
    kind: 'sym',
    variants: [
      { label: 'π', insert: '\\pi ' },
      { label: 'π/2', insert: '\\frac{\\pi}{2}' },
      { label: 'π/3', insert: '\\frac{\\pi}{3}' },
    ],
  },
  { label: '%', insert: '\\%', kind: 'sym' },
  { label: '0', insert: '0', kind: 'digit' },
  { label: '.', insert: '.', kind: 'digit' },
  { label: '=', insert: '=', kind: 'op' },
  { label: '+', insert: '+', kind: 'op' },
];

const FUNC_KEYS: KeyDef[] = [
  { label: '|□|', insert: '|#0|', kind: 'sym' },
  { label: 'f(x)', insert: 'f(x)', kind: 'sym' },
  { label: 'log₁₀', insert: '\\log(#0)', kind: 'sym' },
  { label: 'log₂', insert: '\\log_{2}(#0)', kind: 'sym' },
  { label: 'logₐ', insert: '\\log_{#?}(#0)', kind: 'sym' },
  { label: 'ln', insert: '\\ln(#0)', kind: 'sym' },

  { label: 'eˣ', insert: 'e^{#?}', kind: 'sym' },
  { label: '10ˣ', insert: '10^{#?}', kind: 'sym' },
  { label: 'exp', insert: '\\exp(#0)', kind: 'sym' },
  { label: 'n!', insert: '!', kind: 'sym' },
  { label: 'C(n,k)', insert: '\\binom{#?}{#?}', kind: 'sym' },
  { label: 'i', insert: 'i', kind: 'sym' },

  { label: '[2×2]', insert: '\\begin{pmatrix} #? & #? \\\\ #? & #? \\end{pmatrix}', kind: 'sym' },
  { label: '[3×3]', insert: '\\begin{pmatrix} #? & #? & #? \\\\ #? & #? & #? \\\\ #? & #? & #? \\end{pmatrix}', kind: 'sym' },
  { label: 'det', insert: '\\det\\begin{pmatrix} #? & #? \\\\ #? & #? \\end{pmatrix}', kind: 'sym' },
  { label: 'A⁻¹', insert: '^{-1}', kind: 'sym' },
  { label: 'Aᵀ', insert: '^{T}', kind: 'sym' },
  { label: 'N×M', action: 'matrix_builder', kind: 'op' },

  { label: 'u·v', insert: ' \\cdot ', kind: 'sym' },
  { label: 'u×v', insert: ' \\times ', kind: 'sym' },
  { label: '[ ]', insert: '[#0]', kind: 'sym' },
  { label: '≠', insert: '\\neq ', kind: 'sym' },
  { label: 'e', insert: 'e', kind: 'sym' },
  { label: ';', insert: '; ', kind: 'sym' },
];

// 7 columns × 4 rows (horizontally scrollable inside fixed height)
const TRIG_KEYS: KeyDef[] = [
  { label: 'DEG/RAD', action: 'deg_rad', kind: 'op' },
  { label: 'sin', insert: '\\sin(#0)', kind: 'sym' },
  { label: 'cos', insert: '\\cos(#0)', kind: 'sym' },
  { label: 'tan', insert: '\\tan(#0)', kind: 'sym' },
  { label: 'cot', insert: '\\cot(#0)', kind: 'sym' },
  { label: 'sec', insert: '\\sec(#0)', kind: 'sym' },
  { label: 'csc', insert: '\\csc(#0)', kind: 'sym' },

  { label: '□°', insert: '^{\\circ}', kind: 'sym' },
  { label: 'arcsin', insert: '\\arcsin(#0)', kind: 'sym' },
  { label: 'arccos', insert: '\\arccos(#0)', kind: 'sym' },
  { label: 'arctan', insert: '\\arctan(#0)', kind: 'sym' },
  { label: 'arccot', insert: '\\operatorname{arccot}(#0)', kind: 'sym' },
  { label: 'arcsec', insert: '\\operatorname{arcsec}(#0)', kind: 'sym' },
  { label: 'arccsc', insert: '\\operatorname{arccsc}(#0)', kind: 'sym' },

  { label: 'π/2', insert: '\\frac{\\pi}{2}', kind: 'sym' },
  { label: 'sinh', insert: '\\sinh(#0)', kind: 'sym' },
  { label: 'cosh', insert: '\\cosh(#0)', kind: 'sym' },
  { label: 'tanh', insert: '\\tanh(#0)', kind: 'sym' },
  { label: 'coth', insert: '\\operatorname{coth}(#0)', kind: 'sym' },
  { label: 'sech', insert: '\\operatorname{sech}(#0)', kind: 'sym' },
  { label: 'csch', insert: '\\operatorname{csch}(#0)', kind: 'sym' },

  { label: 'π/3', insert: '\\frac{\\pi}{3}', kind: 'sym' },
  { label: 'arsinh', insert: '\\operatorname{arsinh}(#0)', kind: 'sym' },
  { label: 'arcosh', insert: '\\operatorname{arcosh}(#0)', kind: 'sym' },
  { label: 'artanh', insert: '\\operatorname{artanh}(#0)', kind: 'sym' },
  { label: 'arcoth', insert: '\\operatorname{arcoth}(#0)', kind: 'sym' },
  { label: 'arsech', insert: '\\operatorname{arsech}(#0)', kind: 'sym' },
  { label: 'arcsch', insert: '\\operatorname{arcsch}(#0)', kind: 'sym' },
];

const CALCULUS_KEYS: KeyDef[] = [
  { label: 'lim', insert: '\\lim_{#? \\to #?}\\left(#0\\right)', kind: 'sym' },
  { label: 'lim⁺', insert: '\\lim_{x \\to 0^{+}}\\left(#0\\right)', kind: 'sym' },
  { label: 'lim⁻', insert: '\\lim_{x \\to 0^{-}}\\left(#0\\right)', kind: 'sym' },
  { label: 'lim ∞', insert: '\\lim_{x \\to \\infty}\\left(#0\\right)', kind: 'sym' },
  { label: '∞', insert: '\\infty ', kind: 'sym' },

  { label: 'd/dx', insert: '\\frac{d}{dx}\\left(#0\\right)', kind: 'sym' },
  { label: 'd/d□', insert: '\\frac{d}{d#?}\\left(#0\\right)', kind: 'sym' },
  { label: 'd²/dx²', insert: '\\frac{d^2}{dx^2}\\left(#0\\right)', kind: 'sym' },
  { label: '∫ dx', insert: '\\int #0 \\,dx', kind: 'sym' },
  { label: '∫ₐᵇ dx', insert: '\\int_{#?}^{#?} #0 \\,dx', kind: 'sym' },

  { label: '∑', insert: '\\sum_{#?=#?}^{#?} #0', kind: 'sym' },
  { label: 'dx', insert: '\\,dx', kind: 'sym' },
  { label: 'dt', insert: '\\,dt', kind: 'sym' },
  { label: 'x', insert: 'x', kind: 'sym' },
  { label: 't', insert: 't', kind: 'sym' },
];

const ABC_KEYS: string[] = [
  'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h',
  'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p',
  'q', 'r', 's', 't', 'u', 'v', 'w', 'x',
  'y', 'z', '\\alpha ', '\\beta ', '\\theta ', '\\rho ', '\\phi ', '\\lambda ',
];

const ABC_DISPLAY: Record<string, string> = {
  '\\alpha ': 'α',
  '\\beta ': 'β',
  '\\theta ': 'θ',
  '\\rho ': 'ρ',
  '\\phi ': 'Φ',
  '\\lambda ': 'λ',
};

interface ActivePopover {
  keyIdx: number;
  variants: KeyVariant[];
  anchorRect: DOMRect;
  hoveredIdx: number;
}

export function MathKeypad({
  angleMode,
  slotContext,
  onToggleAngleMode,
  onInsert,
  onNewLine,
  onCommand,
  onOpenHistory,
  onOpenMatrixBuilder,
}: MathKeypadProps) {
  const [activeTab, setActiveTab] = useState<KeypadTab>('basic');
  const [showAbc, setShowAbc] = useState(false);
  const [popover, setPopover] = useState<ActivePopover | null>(null);

  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerDownKeyRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
  const popoverRef = useRef<ActivePopover | null>(null);
  popoverRef.current = popover;

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!popover) return;

    const handleMove = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const item = el?.closest('[data-variant-idx]') as HTMLElement | null;
      if (item) {
        const idx = Number(item.dataset.variantIdx);
        if (Number.isFinite(idx)) {
          setPopover((prev) => (prev ? { ...prev, hoveredIdx: idx } : null));
        }
      }
    };

    const handleUp = () => {
      const current = popoverRef.current;
      if (current) {
        const chosen = current.variants[current.hoveredIdx] ?? current.variants[0];
        if (chosen) {
          onInsert(chosen.insert);
        }
      }
      setPopover(null);
      pointerDownKeyRef.current = null;
      longPressedRef.current = false;
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);

    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [popover !== null, onInsert]);

  useEffect(() => () => clearHoldTimer(), [clearHoldTimer]);

  const handleBasicPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    idx: number,
    key: KeyDef,
  ) => {
    if (slotContext === 'variable-only' && !key.allowInVariableSlot) return;
    e.preventDefault();
    clearHoldTimer();
    pointerDownKeyRef.current = idx;
    longPressedRef.current = false;

    if (key.variants && key.variants.length > 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      holdTimerRef.current = setTimeout(() => {
        longPressedRef.current = true;
        setPopover({
          keyIdx: idx,
          variants: key.variants!,
          anchorRect: rect,
          hoveredIdx: 0,
        });
      }, 250);
    }
  };

  const handleBasicPointerUp = (idx: number, key: KeyDef) => {
    clearHoldTimer();
    if (pointerDownKeyRef.current !== idx) return;
    pointerDownKeyRef.current = null;

    if (!longPressedRef.current && key.insert) {
      onInsert(key.insert);
    }
  };

  const handleBasicPointerCancel = () => {
    clearHoldTimer();
    if (!longPressedRef.current) {
      pointerDownKeyRef.current = null;
    }
  };

  const handleSecondaryKeyClick = (key: KeyDef) => {
    if (key.action === 'deg_rad') {
      onToggleAngleMode();
      return;
    }
    if (key.action === 'matrix_builder') {
      setActiveTab('basic');
      setShowAbc(false);
      onOpenMatrixBuilder();
      return;
    }
    if (key.insert) {
      onInsert(key.insert);
      setActiveTab('basic');
      setShowAbc(false);
    }
  };

  const handleAbcClick = (token: string) => {
    onInsert(token);
    setShowAbc(false);
    setActiveTab('basic');
  };

  const pillTabs: Array<{ id: KeypadTab; label: string }> = [
    { id: 'basic', label: '+ − × ÷' },
    { id: 'func', label: 'f(x) log [ ]' },
    { id: 'trig', label: 'sin cos tan' },
    { id: 'calculus', label: 'lim d/dx ∫ ∑' },
  ];

  const getKeyButtonStyle = (kind?: KeyDef['kind']) => {
    if (kind === 'digit') {
      return 'bg-white dark:bg-[#232834] hover:bg-slate-50 dark:hover:bg-[#2b3140] text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-700/80 text-xl font-medium';
    }
    if (kind === 'op') {
      return 'bg-[#f1f3f6] dark:bg-[#1e232e] hover:bg-slate-200/70 dark:hover:bg-[#282e3c] text-slate-800 dark:text-slate-100 border-slate-200/90 dark:border-slate-700/70 text-lg font-medium';
    }
    return 'bg-[#f6f7f9] dark:bg-[#1b202b] hover:bg-slate-200/60 dark:hover:bg-[#262c3a] text-slate-800 dark:text-slate-200 border-slate-200/90 dark:border-slate-700/70 text-sm sm:text-base font-medium';
  };

  const popoverStyle = (() => {
    if (!popover) return undefined;
    const estWidth = popover.variants.length * 56 + 12;
    const center = popover.anchorRect.left + popover.anchorRect.width / 2;
    const clampedLeft = Math.max(
      8,
      Math.min(window.innerWidth - estWidth - 8, center - estWidth / 2),
    );
    const top = Math.max(8, popover.anchorRect.top - 58);
    return { left: `${clampedLeft}px`, top: `${top}px` };
  })();

  const isVarSlot = slotContext === 'variable-only';

  return (
    <div className="space-y-2.5 select-none">
      {/* 1. Top 6-Icon Utility Bar */}
      <div className="grid grid-cols-6 gap-1 pb-1 border-b border-slate-200/80 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setShowAbc((prev) => !prev)}
          className={`h-10 rounded-xl text-sm font-semibold transition flex items-center justify-center ${
            showAbc
              ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          aria-label="แป้นตัวอักษร abc"
        >
          abc
        </button>
        <button
          type="button"
          onClick={onOpenHistory}
          disabled={isVarSlot}
          className="h-10 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition disabled:opacity-25 disabled:pointer-events-none"
          aria-label="ประวัติ"
        >
          <History className="w-[18px] h-[18px]" />
        </button>
        <button
          type="button"
          onClick={() => onCommand('moveToPreviousChar')}
          className="h-10 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition"
          aria-label="เลื่อนซ้าย"
        >
          <ArrowLeft className="w-[18px] h-[18px]" />
        </button>
        <button
          type="button"
          onClick={() => onCommand('moveToNextChar')}
          className="h-10 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition"
          aria-label="เลื่อนขวา"
        >
          <ArrowRight className="w-[18px] h-[18px]" />
        </button>
        <button
          type="button"
          onClick={onNewLine}
          disabled={isVarSlot}
          className="h-10 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition disabled:opacity-25 disabled:pointer-events-none"
          title="ระบบสมการหลายบรรทัด"
          aria-label="ระบบสมการหลายบรรทัด"
        >
          <CornerDownLeft className="w-[18px] h-[18px]" />
        </button>
        <button
          type="button"
          onClick={() => onCommand('deleteBackward')}
          className="h-10 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 flex items-center justify-center transition"
          aria-label="ลบ"
        >
          <Delete className="w-[18px] h-[18px]" />
        </button>
      </div>

      {/* 2. Pure-Symbol Category Pill Tabs */}
      <div className="grid grid-cols-4 gap-1.5">
        {pillTabs.map((tab) => {
          const isActive = !showAbc && activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setShowAbc(false);
                setActiveTab(tab.id);
              }}
              className={`py-2 px-1 rounded-full text-[11px] sm:text-xs font-semibold border transition truncate ${
                isActive
                  ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-100 shadow-xs'
                  : 'bg-white dark:bg-[#1c202a] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 3. Fixed-Height Keypad Grid (locked height across all tabs) */}
      <div className="h-[210px] sm:h-[226px] overflow-hidden">
        {showAbc ? (
          <div className="grid grid-cols-8 gap-1.5">
            {ABC_KEYS.map((token) => (
              <button
                key={token}
                type="button"
                onClick={() => handleAbcClick(token)}
                className="h-12 sm:h-[52px] rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2d3342] text-slate-900 dark:text-slate-100 text-base font-medium active:scale-95 transition flex items-center justify-center"
              >
                {ABC_DISPLAY[token] ?? token}
              </button>
            ))}
          </div>
        ) : activeTab === 'basic' ? (
          <div className="grid grid-cols-6 gap-1.5">
            {BASIC_KEYS.map((k, idx) => {
              const hasVariants = Boolean(k.variants && k.variants.length > 0);
              const dimmed = isVarSlot && !k.allowInVariableSlot;
              return (
                <button
                  key={`basic-${idx}-${k.label}`}
                  type="button"
                  disabled={dimmed}
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={(e) => handleBasicPointerDown(e, idx, k)}
                  onPointerUp={() => handleBasicPointerUp(idx, k)}
                  onPointerCancel={handleBasicPointerCancel}
                  className={`relative h-12 sm:h-[52px] rounded-xl border transition active:scale-95 flex items-center justify-center touch-none ${getKeyButtonStyle(
                    k.kind,
                  )} ${dimmed ? 'opacity-25 pointer-events-none' : ''} ${
                    isVarSlot && k.allowInVariableSlot
                      ? 'ring-2 ring-slate-800/30 dark:ring-slate-200/40'
                      : ''
                  }`}
                >
                  <span>{k.label}</span>
                  {hasVariants && (
                    <span
                      className="absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-rose-600/80 dark:bg-rose-400/80 pointer-events-none"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        ) : activeTab === 'trig' ? (
          <div className="overflow-x-auto overflow-y-hidden scrollbar-thin h-full">
            <div className="grid grid-cols-7 gap-1.5 min-w-[460px]">
              {TRIG_KEYS.map((k, idx) => (
                <button
                  key={`trig-${idx}-${k.label}`}
                  type="button"
                  onClick={() => handleSecondaryKeyClick(k)}
                  className={`h-12 sm:h-[52px] rounded-xl border transition active:scale-95 flex items-center justify-center px-1 ${
                    k.action === 'deg_rad'
                      ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200 text-xs font-bold'
                      : getKeyButtonStyle(k.kind)
                  }`}
                >
                  {k.action === 'deg_rad' ? angleMode : k.label}
                </button>
              ))}
            </div>
          </div>
        ) : activeTab === 'calculus' ? (
          <div className="grid grid-cols-5 gap-1.5">
            {CALCULUS_KEYS.map((k, idx) => (
              <button
                key={`calc-${idx}-${k.label}`}
                type="button"
                onClick={() => handleSecondaryKeyClick(k)}
                className={`h-12 sm:h-[52px] rounded-xl border transition active:scale-95 flex items-center justify-center ${getKeyButtonStyle(
                  k.kind,
                )}`}
              >
                {k.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-6 gap-1.5">
            {FUNC_KEYS.map((k, idx) => (
              <button
                key={`func-${idx}-${k.label}`}
                type="button"
                onClick={() => handleSecondaryKeyClick(k)}
                className={`h-12 sm:h-[52px] rounded-xl border transition active:scale-95 flex items-center justify-center px-1 ${getKeyButtonStyle(
                  k.kind,
                )}`}
              >
                {k.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 4. Floating Hold-Slide-Release Variant Popover */}
      {popover && popoverStyle && (
        <div
          style={popoverStyle}
          className="fixed z-50 flex items-center gap-1 p-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-xl"
        >
          {popover.variants.map((v, vIdx) => (
            <div
              key={v.label}
              data-variant-idx={vIdx}
              className={`min-w-[46px] h-11 px-2.5 rounded-xl flex items-center justify-center text-base font-semibold transition ${
                popover.hoveredIdx === vIdx
                  ? 'bg-rose-700 text-white shadow-xs scale-105'
                  : 'text-slate-800 dark:text-slate-100 bg-slate-100/80 dark:bg-slate-800'
              }`}
            >
              {v.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
