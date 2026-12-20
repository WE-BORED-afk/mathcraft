// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MathfieldElement as MathfieldElementType } from 'mathlive';
import {
  findAtomicDeleteSpan,
  isAtomicUnitLatex,
  smartDeleteBackward,
} from '../src/engine/atomicDelete';

// ---------------------------------------------------------------------------
// Minimal jsdom shims required for MathLive 0.111.4 MathfieldElement
// ---------------------------------------------------------------------------
const origShadowQuerySelector = ShadowRoot.prototype.querySelector;
const origShadowQuerySelectorAll = ShadowRoot.prototype.querySelectorAll;
const origAttachInternals = HTMLElement.prototype.attachInternals;
let MathfieldElementCtor: typeof MathfieldElementType;

beforeAll(async () => {
  if (typeof window.AbortController !== 'undefined') {
    globalThis.AbortController = window.AbortController;
    globalThis.AbortSignal = window.AbortSignal;
  }
  if (typeof window.Event !== 'undefined') {
    globalThis.Event = window.Event;
  }
  if (typeof window.CustomEvent !== 'undefined') {
    globalThis.CustomEvent = window.CustomEvent;
  }
  if (typeof globalThis.ResizeObserver === 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const RO = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).ResizeObserver = RO;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).ResizeObserver = RO;
  }
  if (typeof globalThis.DOMRect === 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).DOMRect = class DOMRect {
      x: number;
      y: number;
      width: number;
      height: number;
      top: number;
      left: number;
      right: number;
      bottom: number;
      constructor(x = 0, y = 0, width = 0, height = 0) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
        this.top = y;
        this.left = x;
        this.right = x + width;
        this.bottom = y + height;
      }
    };
  }
  if (!('adoptedStyleSheets' in document)) {
    Object.defineProperty(document, 'adoptedStyleSheets', {
      value: [],
      writable: true,
      configurable: true,
    });
  }
  if (!('fonts' in document) || !document.fonts) {
    Object.defineProperty(document, 'fonts', {
      value: {
        ready: Promise.resolve(),
        add() {},
        delete() {},
        has: () => false,
        check: () => true,
        load: () => Promise.resolve([]),
        [Symbol.iterator]: function* () {},
      },
      configurable: true,
    });
  }
  HTMLElement.prototype.scrollIntoView = () => {};
  HTMLElement.prototype.scroll = () => {};
  HTMLElement.prototype.scrollTo = () => {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLElement.prototype.attachInternals = function (): any {
    return {
      setFormValue() {},
      setValidity() {},
      checkValidity: () => true,
      reportValidity: () => true,
      states: new Set(),
      role: '',
      ariaLabel: '',
    };
  };
  ShadowRoot.prototype.querySelector = function (sel: string) {
    if (typeof sel === 'string' && sel.includes(':host')) {
      const rest = sel.replace(/:host\s*>\s*/g, '').replace(/:host\s*/g, '').trim();
      if (!rest || rest === '*') return this.firstElementChild;
      return origShadowQuerySelector.call(this, rest);
    }
    return origShadowQuerySelector.call(this, sel);
  };
  ShadowRoot.prototype.querySelectorAll = function (sel: string) {
    if (typeof sel === 'string' && sel.includes(':host')) {
      const rest = sel.replace(/:host\s*>\s*/g, '').replace(/:host\s*/g, '').trim();
      return origShadowQuerySelectorAll.call(this, rest || '*');
    }
    return origShadowQuerySelectorAll.call(this, sel);
  };

  // Define window.mathVirtualKeyboard before MathLive loads (Vitest jsdom's ResizeObserver/top-window check)
  if (!('mathVirtualKeyboard' in window)) {
    Object.defineProperty(window, 'mathVirtualKeyboard', {
      value: {
        addEventListener() {},
        removeEventListener() {},
        hide() {},
        show() {},
        executeCommand() {},
        boundingRect: { height: 0, width: 0, top: 0, left: 0, right: 0, bottom: 0 },
      },
      configurable: true,
    });
  }

  // Load real browser MathLive 0.111.4 bundle (bypassing the "node" SSR export)
  const modPath = '../node_modules/mathlive/mathlive.min.mjs';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ml: any = await import(/* @vite-ignore */ modPath);
  MathfieldElementCtor = ml.MathfieldElement;
  MathfieldElementCtor.soundsDirectory = null;
  MathfieldElementCtor.fontsDirectory = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (MathfieldElementCtor as any).playSound = () => {};
});

afterAll(() => {
  ShadowRoot.prototype.querySelector = origShadowQuerySelector;
  ShadowRoot.prototype.querySelectorAll = origShadowQuerySelectorAll;
  HTMLElement.prototype.attachInternals = origAttachInternals;
});

function createMathfield(latex: string, mode: 'setValue' | 'insertSnippet' = 'setValue') {
  const mf = new MathfieldElementCtor();
  mf.mathVirtualKeyboardPolicy = 'manual';
  mf.smartMode = false;
  mf.smartFence = true;
  mf.smartSuperscript = true;
  mf.removeExtraneousParentheses = true;
  document.body.appendChild(mf);
  if (mode === 'insertSnippet') {
    mf.insert(latex, {
      insertionMode: 'replaceSelection',
      selectionMode: 'placeholder',
      mode: 'math',
    });
  } else {
    mf.setValue(latex, { silenceNotifications: true, mode: 'math' });
    mf.position = mf.lastOffset;
  }
  return mf;
}

/** Simulates a single Backspace press (identical to both physical Backspace and keypad Delete). */
function pressBackspace(mf: MathfieldElementType): boolean {
  if (mf.lastOffset === 0 && mf.getValue('latex') === '') return false;
  if (!smartDeleteBackward(mf)) {
    mf.executeCommand('deleteBackward');
  }
  return true;
}

/** Repeatedly presses Backspace until empty or stuck (maxSteps guard). */
function backspaceToEmpty(mf: MathfieldElementType, maxSteps = 80) {
  const trace: Array<{ pos: number; latex: string }> = [
    { pos: mf.position, latex: mf.getValue('latex') },
  ];
  for (let step = 0; step < maxSteps; step++) {
    const beforeVal = mf.getValue('latex');
    if (beforeVal === '') break;
    const beforePos = mf.position;
    const beforeSel = JSON.stringify(mf.selection.ranges);

    pressBackspace(mf);

    const afterVal = mf.getValue('latex');
    const afterPos = mf.position;
    const afterSel = JSON.stringify(mf.selection.ranges);
    trace.push({ pos: afterPos, latex: afterVal });

    if (afterVal === beforeVal && afterPos === beforePos && afterSel === beforeSel) {
      return { reachedEmpty: false, stuckAt: trace[trace.length - 1], trace };
    }
  }
  return {
    reachedEmpty: mf.getValue('latex') === '',
    stuckAt: mf.getValue('latex') === '' ? null : trace[trace.length - 1],
    trace,
  };
}

function makeMockField(tokens: string[], caretIndex: number) {
  const getSlice = (start: number, end: number) => tokens.slice(start, end).join('');
  return { getSlice, pos: caretIndex, lastOffset: tokens.length };
}

// ---------------------------------------------------------------------------
// 1. Pure unit tests
// ---------------------------------------------------------------------------
describe('atomicDelete (pure logic)', () => {
  it('recognizes differentials, bare/empty operators, and empty templates in after mode', () => {
    expect(isAtomicUnitLatex('\\,dx', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\,dt', 'after')).toBe(true);
    expect(isAtomicUnitLatex('dx', 'after', ' ')).toBe(true);
    expect(isAtomicUnitLatex('dx', 'after', 'a')).toBe(false);

    // Empty / bare calculus operators delete cleanly
    expect(isAtomicUnitLatex('\\int', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\int_{}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\int^{}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\int_{}^{}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\int_{\\placeholder{}}^{\\placeholder{}}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\int \\placeholder{} \\,dx', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\int_{}^{} \\placeholder{} \\,dx', 'after')).toBe(true);

    expect(isAtomicUnitLatex('\\lim', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\lim_{}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\lim_{\\to}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\lim_{\\placeholder{} \\to \\placeholder{}}', 'after')).toBe(true);

    expect(isAtomicUnitLatex('\\sum', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\sum_{}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\sum_{\\placeholder{}=\\placeholder{}}^{\\placeholder{}}', 'after')).toBe(true);

    expect(isAtomicUnitLatex('\\frac{d}{d}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\frac{d}{d\\placeholder{}}', 'after')).toBe(true);
  });

  it('NEVER wipes filled limits, integrals, sums, derivatives, or logs in after mode', () => {
    // Limits with filled variable/target (including 0, 0^+, 0^-, \infty)
    expect(isAtomicUnitLatex('\\lim_{x \\to 0}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\lim_{x \\to 0^{+}}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\lim_{x \\to 0^{-}}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\lim_{x \\to \\infty}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\lim_{x \\to}', 'after')).toBe(false);

    // Integrals with braced OR unbraced bounds
    expect(isAtomicUnitLatex('\\int_{0}^{2}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\int_0^2', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\int_0^{}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\int_{}^2', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\int_0', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\int^2', 'after')).toBe(false);

    // Summations with filled bounds (braced or unbraced)
    expect(isAtomicUnitLatex('\\sum_{i=1}^{5}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\sum_{i=1}^5', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\sum_{i=}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\sum_{i}', 'after')).toBe(false);

    // Filled derivatives & filled log bases
    expect(isAtomicUnitLatex('\\frac{d}{dx}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\frac{d^2}{dx^2}', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\log_2', 'after')).toBe(false);
    expect(isAtomicUnitLatex('\\log_{10}', 'after')).toBe(false);
  });

  it('does NOT treat 0^+, 0^-, \\infty, or filled variables as empty in enclosing mode', () => {
    expect(isAtomicUnitLatex('\\lim_{x \\to 0^{+}}', 'enclosing')).toBe(false);
    expect(isAtomicUnitLatex('\\lim_{x \\to 0^{+}}(\\placeholder{})', 'enclosing')).toBe(false);
    expect(isAtomicUnitLatex('\\lim_{x \\to 0^{-}}(\\placeholder{})', 'enclosing')).toBe(false);
    expect(isAtomicUnitLatex('\\lim_{x \\to \\infty}(\\placeholder{})', 'enclosing')).toBe(false);
    expect(isAtomicUnitLatex('\\lim_{x \\to 0}', 'enclosing')).toBe(false);
    expect(isAtomicUnitLatex('\\lim_{x \\to}', 'enclosing')).toBe(false);
    expect(isAtomicUnitLatex('\\sum_{i=1}^{5}', 'enclosing')).toBe(false);
    expect(isAtomicUnitLatex('\\int_0^2', 'enclosing')).toBe(false);
    expect(isAtomicUnitLatex('\\frac{d}{dx}', 'enclosing')).toBe(false);
  });

  it('recognizes genuinely empty templates in enclosing mode', () => {
    expect(isAtomicUnitLatex('\\sin', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\sin(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\operatorname{arsinh}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\operatorname{coth}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\operatorname{sech}()', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\operatorname{csch}()', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\operatorname{arcoth}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\operatorname{arsech}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\operatorname{arcsch}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\operatorname{\\mathrm{coth}}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\log_{2}(\\placeholder{})', 'enclosing', '', '', true)).toBe(true);
    expect(isAtomicUnitLatex('\\log_2(\\placeholder{})', 'enclosing', '', '', true)).toBe(true);
    expect(isAtomicUnitLatex('\\log_{\\placeholder{}}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\ln()', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\exp()', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('f(x)', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\lim_{\\placeholder{}\\to\\placeholder{}}\\left(\\placeholder{}\\right)', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\lim_{}', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\int_{}', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\int^{}', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\sum_{}', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\frac{d}{d\\placeholder{}}\\left(\\placeholder{}\\right)', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\begin{cases}\\placeholder{}\\\\\\placeholder{}\\end{cases}', 'enclosing')).toBe(true);
    expect(
      isAtomicUnitLatex(
        '\\begin{pmatrix} \\placeholder{} & \\placeholder{} \\\\ \\placeholder{} & \\placeholder{} \\end{pmatrix}',
        'enclosing',
      ),
    ).toBe(true);
    expect(
      isAtomicUnitLatex(
        '\\det\\begin{pmatrix} \\placeholder{} & \\placeholder{} \\\\ \\placeholder{} & \\placeholder{} \\end{pmatrix}',
        'enclosing',
      ),
    ).toBe(true);
  });

  it('preserves prefix when deleting enclosing empty template', () => {
    const tokens = ['2', '+', '\\frac{d}{d\\placeholder{}}', '\\left(', '\\placeholder{}', '\\right)'];
    const { getSlice, pos, lastOffset } = makeMockField(tokens, 5);
    const span = findAtomicDeleteSpan(getSlice, pos, lastOffset);
    expect(span).toEqual([2, 6]);
    expect(getSlice(0, span![0]) + getSlice(span![1], lastOffset)).toBe('2+');
  });

  it('does NOT atomically delete custom user operands or operators with non-empty slots', () => {
    const sinField = makeMockField(['2', '+', '\\sin', '(', '3', '0', ')'], 6);
    expect(findAtomicDeleteSpan(sinField.getSlice, sinField.pos, sinField.lastOffset)).toBeNull();

    const derivVarEdit = makeMockField(['\\frac{d}{', 'd', 'x', '}', '\\left(', 'x', '\\right)'], 2);
    expect(findAtomicDeleteSpan(derivVarEdit.getSlice, derivVarEdit.pos, derivVarEdit.lastOffset)).toBeNull();

    const limTyped = makeMockField(['\\lim_', '{', 'x', '\\to', '5', '}'], 5);
    expect(findAtomicDeleteSpan(limTyped.getSlice, limTyped.pos, limTyped.lastOffset)).toBeNull();

    const limStillHasVar = makeMockField(['\\lim_', '{', 'x', '\\to', '}'], 4);
    expect(findAtomicDeleteSpan(limStillHasVar.getSlice, limStillHasVar.pos, limStillHasVar.lastOffset)).toBeNull();

    // Only when BOTH variable and target are empty: \lim_{\to}
    const limEmpty = makeMockField(['\\lim_', '{', '\\to', '}'], 3);
    expect(findAtomicDeleteSpan(limEmpty.getSlice, limEmpty.pos, limEmpty.lastOffset)).toEqual([0, 4]);
  });
});

// ---------------------------------------------------------------------------
// 2. Real MathLive 0.111.4 Integration Tests
// ---------------------------------------------------------------------------
describe('MathfieldElement 0.111.4 Backspace/Delete integration', () => {
  const QUICK_PRESETS = [
    '\\frac{3}{4} + \\frac{5}{6} \\times \\sqrt{16}',
    'x^2 - 5x + 6 = 0',
    '\\begin{cases} 2x + y = 7 \\\\ x - y = 2 \\end{cases}',
    '\\sin(30) + \\log_{2}(8)',
    '\\frac{d}{dx}(x^3 - 3x^2 + 2)',
    '\\int_{0}^{2} (3x^2 + 1)\\,dx',
    '\\lim_{x \\to 0} \\frac{\\sin(x)}{x}',
    '\\det\\begin{pmatrix} 2 & 3 \\\\ 1 & 4 \\end{pmatrix}',
    '\\sum_{i=1}^{5} i^2',
    '\\frac{d^2}{dx^2}(x^2)',
    '\\sqrt[3]{8}',
    '\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}',
    '\\lim_{x \\to \\infty}(x)',
    '\\lim_{x \\to 0^{+}}(1/x)',
    '\\lim_{x \\to 0^{-}}(1/x)',
  ];

  const KEYPAD_TEMPLATES: Array<[string, string]> = [
    ['(#0)', '(#0)'],
    ['frac', '\\frac{#@}{#?}'],
    ['mixed frac', '#?\\:\\frac{#?}{#?}'],
    ['sqrt', '\\sqrt{#0}'],
    ['cbrt', '\\sqrt[3]{#0}'],
    ['nrt', '\\sqrt[#?]{#0}'],
    ['sq', '#@^{2}'],
    ['cube', '#@^{3}'],
    ['pow', '#@^{#?}'],
    ['deg', '#@^{\\circ}'],
    ['abs', '|#0|'],
    ['f(x)', 'f(x)'],
    ['log10', '\\log(#0)'],
    ['log2', '\\log_{2}(#0)'],
    ['loga', '\\log_{#?}(#0)'],
    ['ln', '\\ln(#0)'],
    ['e^x', 'e^{#?}'],
    ['10^x', '10^{#?}'],
    ['exp', '\\exp(#0)'],
    ['binom', '\\binom{#?}{#?}'],
    ['mat2x2', '\\begin{pmatrix} #? & #? \\\\ #? & #? \\end{pmatrix}'],
    ['mat3x3', '\\begin{pmatrix} #? & #? & #? \\\\ #? & #? & #? \\\\ #? & #? & #? \\end{pmatrix}'],
    ['det', '\\det\\begin{pmatrix} #? & #? \\\\ #? & #? \\end{pmatrix}'],
    ['brackets', '[#0]'],
    ['sin', '\\sin(#0)'],
    ['arccot', '\\operatorname{arccot}(#0)'],
    ['coth', '\\operatorname{coth}(#0)'],
    ['arsinh', '\\operatorname{arsinh}(#0)'],
    ['lim', '\\lim_{#? \\to #?}\\left(#0\\right)'],
    ['lim+', '\\lim_{x \\to 0^{+}}\\left(#0\\right)'],
    ['lim-', '\\lim_{x \\to 0^{-}}\\left(#0\\right)'],
    ['lim inf', '\\lim_{x \\to \\infty}\\left(#0\\right)'],
    ['d/dx', '\\frac{d}{dx}\\left(#0\\right)'],
    ['d/d?', '\\frac{d}{d#?}\\left(#0\\right)'],
    ['d2/dx2', '\\frac{d^2}{dx^2}\\left(#0\\right)'],
    ['int dx', '\\int #0 \\,dx'],
    ['int_a^b dx', '\\int_{#?}^{#?} #0 \\,dx'],
    ['sum', '\\sum_{#?=#?}^{#?} #0'],
    ['cases', '\\begin{cases} #? \\\\ #? \\end{cases}'],
  ];

  it('(A1) repeatedly pressing Backspace from end of EVERY preset reaches "" without getting stuck', () => {
    for (const preset of QUICK_PRESETS) {
      const mf = createMathfield(preset, 'setValue');
      const res = backspaceToEmpty(mf);
      mf.remove();
      expect(res.reachedEmpty, `Preset stuck: ${preset} -> ${JSON.stringify(res.stuckAt)}`).toBe(true);
    }
  });

  it('(A2) repeatedly pressing Backspace on EVERY freshly inserted keypad template reaches "" (both initial caret and from end)', () => {
    for (const [label, snippet] of KEYPAD_TEMPLATES) {
      // From initial placeholder selection
      const mfInit = createMathfield(snippet, 'insertSnippet');
      const resInit = backspaceToEmpty(mfInit);
      mfInit.remove();
      expect(
        resInit.reachedEmpty,
        `Template [${label}] stuck from initial caret -> ${JSON.stringify(resInit.stuckAt)}`,
      ).toBe(true);

      // From end of template
      const mfEnd = createMathfield(snippet, 'insertSnippet');
      mfEnd.position = mfEnd.lastOffset;
      const resEnd = backspaceToEmpty(mfEnd);
      mfEnd.remove();
      expect(
        resEnd.reachedEmpty,
        `Template [${label}] stuck from end -> ${JSON.stringify(resEnd.stuckAt)}`,
      ).toBe(true);
    }
  });

  it('(A3) deletes integral preset step-by-step through bounds to "" without EVER getting stuck at |\\int', () => {
    const mf = createMathfield('\\int_{0}^{2} (3x^2 + 1)\\,dx', 'setValue');
    const res = backspaceToEmpty(mf);
    mf.remove();

    expect(res.reachedEmpty).toBe(true);
    const states = res.trace.map((t) => t.latex);
    // Must step through upper bound 2 and lower bound 0 rather than wiping \int_0^2 in 1 keypress
    expect(states).toContain('\\int_0^2');
    expect(states).toContain('\\int_0^{}');
    expect(states).toContain('\\int_0');
    expect(states).toContain('\\int_{}');
    expect(states[states.length - 1]).toBe('');
    // Must never leave caret stuck at offset 0 with \int remaining
    expect(res.trace.some((t) => t.pos === 0 && t.latex.includes('\\int'))).toBe(false);
  });

  it('(A4) deletes limit preset slot-by-slot through subscript to "" without wiping \\lim in 1 keypress', () => {
    const mf = createMathfield('\\lim_{x \\to 0} \\frac{\\sin(x)}{x}', 'setValue');
    const res = backspaceToEmpty(mf);
    mf.remove();

    expect(res.reachedEmpty).toBe(true);
    const states = res.trace.map((t) => t.latex);
    // Must NOT wipe \lim_{x \to 0} in 1 step; must step into 0 -> \to -> x -> empty
    expect(states).toContain('\\lim_{x\\to0}');
    expect(states).toContain('\\lim_{x\\to}');
    expect(states).toContain('\\lim_{x}');
    expect(states).toContain('\\lim_{}');
    expect(states[states.length - 1]).toBe('');
    expect(res.trace.some((t) => t.pos === 0 && t.latex.includes('\\lim'))).toBe(false);
  });

  it('(A5) preserves prefix 2+ when deleting \\int, \\lim, or \\sum', () => {
    for (const [expr, opCmd] of [
      ['2+\\int_{0}^{2}x\\,dx', '\\int'],
      ['2+\\lim_{x\\to 0}x', '\\lim'],
      ['2+\\sum_{i=1}^{5}i', '\\sum'],
    ] as const) {
      const mf = createMathfield(expr, 'setValue');
      const res = backspaceToEmpty(mf);
      mf.remove();

      expect(res.reachedEmpty, `${expr} failed to reach empty`).toBe(true);
      const states = res.trace.map((t) => t.latex);
      // Must cleanly reach "2+" after operator is removed, never "2\int" or "\int"
      expect(states, `${expr} trace: ${states.join(' -> ')}`).toContain('2+');
      expect(states.some((s) => s === `2${opCmd}` || s === opCmd)).toBe(false);
    }
  });

  it('(B1) slot-editing \\lim_{x \\to 0}\\frac{\\sin(x)}{x}: edit target 0 -> 5 and variable x -> t', () => {
    // Edit target 0 -> 5
    const mf1 = createMathfield('\\lim_{x \\to 0}\\frac{\\sin(x)}{x}', 'setValue');
    // Offset 5 is right after \lim_{x\to0}, offset 4 is right after '0' inside subscript
    mf1.position = 5;
    pressBackspace(mf1); // Steps INTO subscript after '0' (must NOT wipe \lim!)
    expect(mf1.getValue('latex')).toMatch(/\\lim_\{x\s*\\to\s*0\}/);
    expect(mf1.position).toBe(4);

    pressBackspace(mf1); // Deletes ONLY '0'
    expect(mf1.getValue('latex')).toContain('\\lim_{x\\to}');
    mf1.insert('5', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf1.getValue('latex')).toContain('\\lim_{x\\to5}');
    expect(mf1.getValue('latex')).toContain('\\frac{\\sin(x)}{x}');
    mf1.remove();

    // Edit variable x -> t
    const mf2 = createMathfield('\\lim_{x \\to 0}\\frac{\\sin(x)}{x}', 'setValue');
    mf2.position = 2; // Right after 'x' inside subscript
    pressBackspace(mf2); // Deletes ONLY 'x'
    expect(mf2.getValue('latex')).toContain('\\lim_{\\to0}');
    mf2.insert('t', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf2.getValue('latex')).toContain('\\lim_{t\\to0}');
    mf2.remove();
  });

  it('(B2) slot-editing \\lim_{x \\to \\infty}(x) and \\lim_{x \\to 0^{+}}(1/x)', () => {
    // \lim_{x \to \infty}(x): delete \infty and replace with 0
    const mfInf = createMathfield('\\lim_{x \\to \\infty}(x)', 'setValue');
    mfInf.position = 4; // Right after \infty
    pressBackspace(mfInf);
    expect(mfInf.getValue('latex')).toContain('\\lim_{x\\to}');
    mfInf.insert('0', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mfInf.getValue('latex')).toContain('\\lim_{x\\to0}');
    mfInf.remove();

    // \lim_{x \to 0^{+}}(1/x): delete + and replace with -
    const mfPlus = createMathfield('\\lim_{x \\to 0^{+}}(1/x)', 'setValue');
    mfPlus.position = 6; // Right after '+' inside superscript of 0^+
    pressBackspace(mfPlus);
    expect(mfPlus.getValue('latex')).toContain('\\lim_{x\\to0^{}}');
    mfPlus.insert('-', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mfPlus.getValue('latex')).toContain('\\lim_{x\\to0^{-}}');
    mfPlus.remove();
  });

  it('(B3) slot-editing \\int_{0}^{2}(3x^2+1)\\,dx: edit upper bound 2 -> 5 and lower bound 0 -> 1', () => {
    const mf = createMathfield('\\int_{0}^{2}(3x^2+1)\\,dx', 'setValue');
    // Offset 5 is right after \int_0^2; pressing Backspace steps into upper bound '2'
    mf.position = 5;
    pressBackspace(mf);
    expect(mf.position).toBe(4);
    expect(mf.getValue('latex')).toMatch(/\\int_\{?0\}?\^\{?2\}?/);

    // Delete '2' and type '5'
    pressBackspace(mf);
    expect(mf.getValue('latex')).toContain('\\int_0^{}');
    mf.insert('5', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf.getValue('latex')).toContain('\\int_0^5');

    // Move to lower bound after '0' (offset 2), delete '0', type '1'
    mf.position = 2;
    pressBackspace(mf);
    expect(mf.getValue('latex')).toContain('\\int_{}^5');
    mf.insert('1', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf.getValue('latex')).toContain('\\int_1^5');
    mf.remove();
  });

  it('(B4) slot-editing \\sum_{i=1}^{5} i^2: edit upper bound 5 -> 10, lower bound 1 -> 0, variable i -> k', () => {
    const mf = createMathfield('\\sum_{i=1}^{5} i^2', 'setValue');
    // Offset 7 is right after \sum_{i=1}^5
    mf.position = 7;
    pressBackspace(mf); // Steps into upper bound '5'
    expect(mf.position).toBe(6);
    pressBackspace(mf); // Deletes '5'
    mf.insert('10', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf.getValue('latex')).toContain('\\sum_{i=1}^{10}');

    // Lower bound '1' is at offset 4
    mf.position = 4;
    pressBackspace(mf);
    mf.insert('0', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf.getValue('latex')).toContain('\\sum_{i=0}^{10}');

    // Variable 'i' is at offset 2
    mf.position = 2;
    pressBackspace(mf);
    mf.insert('k', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf.getValue('latex')).toContain('\\sum_{k=0}^{10}');
    mf.remove();
  });

  it('(B5) slot-editing \\frac{d}{dx}(x^2) and \\frac{d^2}{dx^2}(x^2): edit variable x -> t', () => {
    const mf1 = createMathfield('\\frac{d}{dx}(x^2)', 'setValue');
    // Offset 6 is after \frac{d}{dx}, offset 5 is after 'x' in denom
    mf1.position = 6;
    pressBackspace(mf1); // Steps into denominator after 'x'
    expect(mf1.position).toBe(5);
    pressBackspace(mf1); // Deletes ONLY 'x'
    expect(mf1.getValue('latex')).toBe('\\frac{d}{d}(x^2)');
    mf1.insert('t', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf1.getValue('latex')).toBe('\\frac{d}{dt}(x^2)');
    mf1.remove();

    const mf2 = createMathfield('\\frac{d^2}{dx^2}(x^2)', 'setValue');
    mf2.position = 8; // Right after 'x' in dx^2 denominator
    pressBackspace(mf2);
    expect(mf2.getValue('latex')).toContain('\\frac{d^2}{d^2}');
    mf2.insert('t', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf2.getValue('latex')).toContain('\\frac{d^2}{dt^2}');
    mf2.remove();
  });

  it('(B6) slot-editing \\log_2(8) and \\log_{10}(8): edit base WITHOUT wiping \\log', () => {
    const mf1 = createMathfield('\\log_{2}(8)', 'setValue');
    // Offset 3 is right after \log_2
    mf1.position = 3;
    pressBackspace(mf1); // Steps into subscript after '2'
    expect(mf1.position).toBe(2);
    expect(mf1.getValue('latex')).toMatch(/^\\log_\{?2\}?\(8\)$/);

    pressBackspace(mf1); // Deletes ONLY '2' (overrides MathLive's native wipe!)
    expect(mf1.getValue('latex')).toBe('\\log_{}(8)');
    mf1.insert('5', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf1.getValue('latex')).toBe('\\log_5(8)');
    mf1.remove();

    const mf2 = createMathfield('\\log_{10}(8)', 'setValue');
    mf2.position = 3; // After '0' in subscript '10'
    pressBackspace(mf2);
    expect(mf2.getValue('latex')).toBe('\\log_1(8)');
    pressBackspace(mf2);
    expect(mf2.getValue('latex')).toBe('\\log_{}(8)');
    mf2.insert('3', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    expect(mf2.getValue('latex')).toBe('\\log_3(8)');
    mf2.remove();
  });

  it('(C) Undo restores cleanly after atomic deletions and slot deletions', () => {
    // 1. Insert empty integral template, atomic-delete it, then Undo
    const mf1 = createMathfield('', 'setValue');
    mf1.insert('\\int_{#?}^{#?} #0 \\,dx', {
      insertionMode: 'replaceSelection',
      selectionMode: 'placeholder',
      mode: 'math',
    });
    const insertedVal = mf1.getValue('latex');
    expect(insertedVal).toContain('\\int');
    pressBackspace(mf1);
    expect(mf1.getValue('latex')).toBe('');
    mf1.executeCommand('undo');
    expect(mf1.getValue('latex')).toBe(insertedVal);
    mf1.remove();

    // 2. Delete \log_2 base '2' via smartDeleteBackward, then Undo
    const mf2 = createMathfield('', 'setValue');
    mf2.insert('\\log_{2}(8)', {
      insertionMode: 'replaceSelection',
      selectionMode: 'after',
      mode: 'math',
    });
    mf2.position = 2; // Inside subscript after '2'
    pressBackspace(mf2);
    expect(mf2.getValue('latex')).toBe('\\log_{}(8)');
    mf2.executeCommand('undo');
    expect(mf2.getValue('latex')).toMatch(/^\\log_\{?2\}?\(8\)$/);
    mf2.remove();

    // 3. Delete empty \int_{} at end of clearing \int_0^2, then Undo restores \int_{} (or \int)
    const mf3 = createMathfield('', 'setValue');
    mf3.insert('\\int_{0}^{2}', {
      insertionMode: 'replaceSelection',
      selectionMode: 'after',
      mode: 'math',
    });
    mf3.position = mf3.lastOffset;
    const res = backspaceToEmpty(mf3);
    expect(res.reachedEmpty).toBe(true);
    mf3.executeCommand('undo');
    expect(mf3.getValue('latex')).toContain('\\int');
    mf3.remove();
  });

  it('(E1) \\frac{4}{5}: 5 -> 4 -> empty shell \\frac{}{} -> "" (Undo restores each step)', () => {
    const mf = createMathfield('', 'setValue');
    mf.insert('\\frac{4}{5}', { insertionMode: 'replaceSelection', selectionMode: 'after', mode: 'math' });
    mf.position = mf.lastOffset;
    const seen: string[] = [mf.getValue('latex')];
    for (let i = 0; i < 10 && mf.getValue('latex') !== ''; i++) {
      pressBackspace(mf);
      const v = mf.getValue('latex');
      if (v !== seen[seen.length - 1]) seen.push(v);
    }
    expect(seen).toEqual(['\\frac{4}{5}', '\\frac{4}{}', '\\frac{}{}', '']);

    // Undo walks back through every step
    mf.executeCommand('undo');
    expect(mf.getValue('latex')).toBe('\\frac{}{}');
    mf.executeCommand('undo');
    expect(mf.getValue('latex')).toBe('\\frac{4}{}');
    mf.executeCommand('undo');
    expect(mf.getValue('latex')).toBe('\\frac{4}{5}');
    mf.remove();
  });

  it('(E2) \\frac{12}{34}: deletes digit by digit, keeps the empty shell, then removes it', () => {
    const mf = createMathfield('\\frac{12}{34}', 'setValue');
    const seen: string[] = [mf.getValue('latex')];
    for (let i = 0; i < 14 && mf.getValue('latex') !== ''; i++) {
      pressBackspace(mf);
      const v = mf.getValue('latex');
      if (v !== seen[seen.length - 1]) seen.push(v);
    }
    expect(seen).toEqual([
      '\\frac{12}{34}',
      '\\frac{12}{3}',
      '\\frac{12}{}',
      '\\frac{1}{}',
      '\\frac{}{}',
      '',
    ]);
    mf.remove();
  });

  it('(E3) 2+\\frac{4}{5} ends at 2+ (never deletes 2 together with the fraction)', () => {
    const mf = createMathfield('2+\\frac{4}{5}', 'setValue');
    const seen: string[] = [mf.getValue('latex')];
    for (let i = 0; i < 10 && mf.getValue('latex') !== '2+'; i++) {
      pressBackspace(mf);
      const v = mf.getValue('latex');
      if (v !== seen[seen.length - 1]) seen.push(v);
    }
    expect(seen).toEqual(['2+\\frac{4}{5}', '2+\\frac{4}{}', '2+\\frac{}{}', '2+']);
    expect(mf.position).toBe(2);
    mf.executeCommand('undo');
    expect(mf.getValue('latex')).toBe('2+\\frac{}{}');
    mf.remove();
  });

  it('(E4) fraction nested in \\sqrt, exponent, and matrix cell keeps the caret in its branch', () => {
    const traceTo = (src: string, startPos: number | null, stop: string) => {
      const mf = createMathfield(src, 'setValue');
      if (startPos !== null) mf.position = startPos;
      const seen: string[] = [mf.getValue('latex')];
      for (let i = 0; i < 12 && mf.getValue('latex') !== stop; i++) {
        pressBackspace(mf);
        const v = mf.getValue('latex');
        if (v !== seen[seen.length - 1]) seen.push(v);
      }
      mf.remove();
      return seen;
    };
    expect(traceTo('\\sqrt{\\frac{4}{5}}', null, '\\sqrt{}')).toEqual([
      '\\sqrt{\\frac{4}{5}}',
      '\\sqrt{\\frac{4}{}}',
      '\\sqrt{\\frac{}{}}',
      '\\sqrt{}',
    ]);
    expect(traceTo('x^{\\frac{4}{5}}', null, 'x^{}')).toEqual([
      'x^{\\frac{4}{5}}',
      'x^{\\frac{4}{}}',
      'x^{\\frac{}{}}',
      'x^{}',
    ]);
    expect(
      traceTo('\\begin{pmatrix}\\frac{4}{5} & 1\\end{pmatrix}', 5, '\\begin{pmatrix} & 1\\end{pmatrix}'),
    ).toEqual([
      '\\begin{pmatrix}\\frac{4}{5} & 1\\end{pmatrix}',
      '\\begin{pmatrix}\\frac{4}{} & 1\\end{pmatrix}',
      '\\begin{pmatrix}\\frac{}{} & 1\\end{pmatrix}',
      '\\begin{pmatrix} & 1\\end{pmatrix}',
    ]);
  });

  it('(E5) structured numerator (\\sqrt{3}) is stepped into, derivative \\frac{d}{dx} unchanged', () => {
    const mf = createMathfield('\\frac{\\sqrt{3}}{5}', 'setValue');
    pressBackspace(mf); // into denominator
    pressBackspace(mf); // delete 5
    expect(mf.getValue('latex')).toBe('\\frac{\\sqrt{3}}{}');
    pressBackspace(mf); // step into numerator end (no dissolve)
    expect(mf.getValue('latex')).toBe('\\frac{\\sqrt{3}}{}');
    const res = backspaceToEmpty(mf);
    expect(res.reachedEmpty).toBe(true);
    expect(res.trace.map((t) => t.latex)).toContain('\\frac{}{}');
    mf.remove();

    const mf2 = createMathfield('\\frac{d}{dx}', 'setValue');
    pressBackspace(mf2);
    pressBackspace(mf2);
    expect(mf2.getValue('latex')).toBe('\\frac{d}{d}');
    pressBackspace(mf2);
    expect(mf2.getValue('latex')).toBe('');
    mf2.remove();
  });

  it('(D) Performance: smartDeleteBackward stays fast (< 10ms per Backspace)', () => {
    const mf = createMathfield(
      '\\int_{0}^{2} (3x^2 + 1)\\,dx + \\lim_{x \\to 0} \\frac{\\sin(x)}{x} + \\sum_{i=1}^{5} i^2',
      'setValue',
    );
    const durations: number[] = [];
    let guard = 0;
    while (mf.getValue('latex') !== '' && guard < 100) {
      const t0 = performance.now();
      pressBackspace(mf);
      durations.push(performance.now() - t0);
      guard++;
    }
    mf.remove();

    expect(mf.getValue('latex')).toBe('');
    const avg = durations.reduce((a, b) => a + b, 0) / durations.length;
    expect(avg).toBeLessThan(10);
  });
});
