import type { MathfieldElement } from 'mathlive';

const NAMED_FUNCS = [
  'arcsin',
  'arccos',
  'arctan',
  'arccot',
  'arcsec',
  'arccsc',
  'arsinh',
  'arcosh',
  'artanh',
  'sinh',
  'cosh',
  'tanh',
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'ln',
  'log',
  'exp',
  'det',
];

const FUNC_NAME_GROUP = NAMED_FUNCS.join('|');
const OPERATOR_NAME_PATTERN = new RegExp(
  `^(?:\\\\(?:${FUNC_NAME_GROUP})|\\\\operatorname\\{(?:${FUNC_NAME_GROUP})\\})(?:_\\{(?:2|10|□)?\\})?$`,
);

/**
 * Normalize MathLive spacing/placeholder tokens into a compact canonical form for matching.
 */
function normalizeForAtomicMatch(raw: string): string {
  return raw
    .replace(/\\placeholder\{[^}]*\}/g, '□')
    .replace(/\\differentialD/g, 'd')
    .replace(/\\mathrm\{d\}/g, 'd')
    .replace(/\\[,;:!]/g, ' ')
    .replace(/\\thinspace\b/g, ' ')
    .replace(/\\left\s*/g, '')
    .replace(/\\right\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isBalancedLatex(s: string): boolean {
  let braceDepth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && (s[i + 1] === '{' || s[i + 1] === '}')) {
      i++;
      continue;
    }
    if (s[i] === '{') braceDepth++;
    else if (s[i] === '}') {
      braceDepth--;
      if (braceDepth < 0) return false;
    }
  }
  if (braceDepth !== 0) return false;

  const leftCount = (s.match(/\\left(?![a-zA-Z])/g) ?? []).length;
  const rightCount = (s.match(/\\right(?![a-zA-Z])/g) ?? []).length;
  return leftCount === rightCount;
}

function isEmptyParenSlot(inner: string): boolean {
  const t = inner.trim();
  return t === '' || t === '□';
}

function isEmptyMatrixBody(rawLatex: string): boolean {
  const m = /^\\(?:det\s*)?\\begin\{(?:pmatrix|bmatrix|vmatrix|matrix)\}([\s\S]*)\\end\{(?:pmatrix|bmatrix|vmatrix|matrix)\}$/.exec(
    rawLatex.trim(),
  );
  if (!m) return false;
  const body = m[1]
    .replace(/\\placeholder\{[^}]*\}/g, '')
    .replace(/[&\s\\]/g, '');
  return body.length === 0;
}

function isEmptyCasesBlock(rawLatex: string): boolean {
  const m = /^(?:\\left\s*\\\{\s*)?\\begin\{cases\}([\s\S]*)\\end\{cases\}(?:\s*\\right\s*\.)?$/.exec(
    rawLatex.trim(),
  );
  if (!m) return false;
  const body = m[1]
    .replace(/\\placeholder\{[^}]*\}/g, '')
    .replace(/[&\s\\]/g, '');
  return body.length === 0;
}

function isEmptyBound(inner: string): boolean {
  const t = inner.trim();
  return t === '' || t === '□';
}

function matchLimitPrefix(norm: string): boolean {
  // \lim_{...} optionally followed by empty □ or empty (□)
  const m = /^\\lim_\{([\s\S]+)\}(?:\s*(?:\(\s*□?\s*\)|□))?$/.exec(norm);
  if (!m) return false;
  return isBalancedLatex(`{${m[1]}}`);
}

function matchEmptyLimitTemplate(norm: string): boolean {
  // Empty or preset limit targets: \lim_{□ \to □}(□), \lim_{x \to 0^{+}}(□), \lim_{x \to \infty}(□), etc.
  return /^\\lim_\{(?:[a-zA-Z]|□)?\s*\\to\s*(?:□|\infty|\\infty|0\^\{\+\}|0\^\{\-\}|0\^\+|0\^-)?\}(?:\s*(?:\(\s*□?\s*\)|□))?$/.test(
    norm,
  );
}

function matchDerivativeOperator(norm: string, allowEmptyParens: boolean): boolean {
  const bareDeriv = /^\\frac\s*\{\s*d(?:\^\{?2\}?)?\s*\}\s*\{\s*d\s*(?:[a-zA-Z]|□)(?:\^\{?2\}?)?\s*\}$/;
  if (bareDeriv.test(norm)) return true;
  if (!allowEmptyParens) return false;
  const withEmptyParens =
    /^\\frac\s*\{\s*d(?:\^\{?2\}?)?\s*\}\s*\{\s*d\s*(?:[a-zA-Z]|□)(?:\^\{?2\}?)?\s*\}\s*\(\s*□?\s*\)$/;
  return withEmptyParens.test(norm);
}

function matchEmptyIntegralTemplate(norm: string): boolean {
  // \int □ dx, \int dx, \int_{□}^{□} □ dx, \int_{}^{} dx, or bare \int_{□}^{□}
  if (/^\\int(?:\s*□)?(?:\s*d[xtuy])?$/.test(norm)) return true;
  const m = /^\\int_\{([^}]*)\}\^\{([^}]*)\}(?:\s*□)?(?:\s*d[xtuy])?$/.exec(norm);
  if (m) {
    return isEmptyBound(m[1]) && isEmptyBound(m[2]);
  }
  const mRev = /^\\int\^\{([^}]*)\}_\{([^}]*)\}(?:\s*□)?(?:\s*d[xtuy])?$/.exec(norm);
  if (mRev) {
    return isEmptyBound(mRev[1]) && isEmptyBound(mRev[2]);
  }
  return false;
}

function matchSummationOperator(norm: string, emptyOnly: boolean): boolean {
  const m = /^\\sum_\{([^}]*)\}\^\{([^}]*)\}(?:\s*□)?$/.exec(norm);
  if (!m) return false;
  if (!emptyOnly) return true;
  const low = m[1].replace(/\s+/g, '');
  const high = m[2].replace(/\s+/g, '');
  return (/^(?:[a-zA-Z]|□)?=(?:□)?$/.test(low) || isEmptyBound(low)) && isEmptyBound(high);
}

function matchFunctionWithOptionalEmptyParens(norm: string): boolean {
  // f(x) or f(□)
  if (/^f\(\s*(?:x|□)?\s*\)$/.test(norm)) return true;
  if (/^f\(\s*x\s*,\s*y\s*\)$/.test(norm)) return true;

  // Bare operator like \sin, \operatorname{arsinh}, \log_{2}, \log_{□}
  if (OPERATOR_NAME_PATTERN.test(norm)) return true;

  // Operator followed by empty parens: \sin(), \sin(□), \log_{2}(□), \operatorname{arsinh}(□)
  const fnMatch = /^(.+?)\(([^()]*)\)$/.exec(norm);
  if (fnMatch) {
    const head = fnMatch[1].trim();
    const inner = fnMatch[2];
    if (OPERATOR_NAME_PATTERN.test(head) && isEmptyParenSlot(inner)) {
      return true;
    }
  }
  return false;
}

function isDifferentialRaw(raw: string): boolean {
  const trimmed = raw.trim();
  // Match explicit spacing/math-d differentials from keypad or clean dx/dt
  if (
    /^(?:\\,|\\:|\\;|\\thinspace\s*|\\mathrm\{d\}|\\differentialD\s*)d?\s*[xtuy]$/.test(
      trimmed,
    )
  ) {
    return true;
  }
  return /^d\s*[xtuy]$/.test(trimmed);
}

/**
 * Pure check deciding whether a LaTeX slice represents an atomic multi-character math block.
 * - `'after'`: caret is immediately to the right of the slice.
 * - `'enclosing'`: caret is inside an empty/boilerplate template slice.
 */
export function isAtomicUnitLatex(
  rawLatex: string,
  mode: 'after' | 'enclosing',
  prevCharRaw = '',
): boolean {
  if (!rawLatex || !isBalancedLatex(rawLatex)) return false;
  const norm = normalizeForAtomicMatch(rawLatex);
  if (!norm) return false;

  if (mode === 'after') {
    // 1. Differentials: \,dx, \,dt, \mathrm{d}x, or standalone dx/dt (not mid-identifier like adx)
    if (isDifferentialRaw(rawLatex)) {
      const startsWithSpacingOrCmd = /^\\/.test(rawLatex.trim());
      if (startsWithSpacingOrCmd) return true;
      if (!prevCharRaw || !/[a-zA-Z]/.test(prevCharRaw)) return true;
    }

    // 2. Limit operator: \lim_{...}
    if (matchLimitPrefix(norm)) return true;

    // 3. Derivative operator: \frac{d}{dx} or \frac{d^2}{dx^2} (with optional empty parens)
    if (matchDerivativeOperator(norm, true)) return true;

    // 4. Integral operator (bare \int, \int_{a}^{b}, or empty \int \,dx)
    if (/^\\int(?:_\{[^}]*\}\^\{[^}]*\}|\^\{[^}]*\}_\{[^}]*\})?$/.test(norm)) {
      return true;
    }
    if (matchEmptyIntegralTemplate(norm)) return true;

    // 5. Summation operator: \sum_{...}^{...}
    if (matchSummationOperator(norm, false)) return true;

    // 6. Named multi-letter functions & f(x)
    if (matchFunctionWithOptionalEmptyParens(norm)) return true;

    // 7. Empty matrix / empty det(matrix) / empty cases
    if (isEmptyMatrixBody(rawLatex) || isEmptyCasesBlock(rawLatex)) return true;

    return false;
  }

  // mode === 'enclosing': strictly empty/boilerplate templates
  if (matchEmptyLimitTemplate(norm)) return true;
  if (matchDerivativeOperator(norm, true)) return true;
  if (matchEmptyIntegralTemplate(norm)) return true;
  if (matchSummationOperator(norm, true)) return true;
  if (matchFunctionWithOptionalEmptyParens(norm)) return true;
  if (isEmptyMatrixBody(rawLatex) || isEmptyCasesBlock(rawLatex)) return true;

  return false;
}

/**
 * Scan around `pos` inside a MathLive-like offset range to locate an atomic block to delete.
 * Returns `[start, end]` offsets if an atomic unit should be deleted, or `null` for normal backspace.
 */
export function findAtomicDeleteSpan(
  getSlice: (start: number, end: number) => string,
  pos: number,
  lastOffset: number,
): [number, number] | null {
  if (pos <= 0 || lastOffset <= 0) return null;

  const minStart = Math.max(0, pos - 42);
  const maxEnd = Math.min(lastOffset, pos + 36);

  // Guard: if the user is inside a differential or typed custom content right before pos, check enclosing templates first
  // Rule B: enclosing empty/boilerplate template [start, end] with start < pos < end (widest match first)
  for (let start = minStart; start < pos; start++) {
    for (let end = maxEnd; end > pos; end--) {
      const slice = getSlice(start, end);
      if (!slice || !isBalancedLatex(slice)) continue;
      const prefix = start > 0 ? getSlice(0, start) : '';
      const suffix = end < lastOffset ? getSlice(end, lastOffset) : '';
      if (!isBalancedLatex(prefix + suffix)) continue;

      if (isAtomicUnitLatex(slice, 'enclosing')) {
        return [start, end];
      }
    }
  }

  // Rule A: caret immediately after an atomic operator/differential [start, pos] (widest match first)
  for (let start = minStart; start < pos; start++) {
    const slice = getSlice(start, pos);
    if (!slice || !isBalancedLatex(slice)) continue;
    const prefix = start > 0 ? getSlice(0, start) : '';
    const suffix = pos < lastOffset ? getSlice(pos, lastOffset) : '';
    if (!isBalancedLatex(prefix + suffix)) continue;

    const prevChar = start > 0 ? getSlice(start - 1, start) : '';
    if (isAtomicUnitLatex(slice, 'after', prevChar)) {
      return [start, pos];
    }
  }

  return null;
}

/**
 * Execute atomic backspace on a MathLive MathfieldElement.
 * Returns true if an atomic block was removed, or false to fall back to standard single-char delete.
 */
export function smartDeleteBackward(mf: MathfieldElement): boolean {
  if (!mf.selectionIsCollapsed || mf.position <= 0) {
    return false;
  }

  const getSlice = (a: number, b: number) => mf.getValue(a, b, 'latex');
  const span = findAtomicDeleteSpan(getSlice, mf.position, mf.lastOffset);
  if (!span) {
    return false;
  }

  const [start, end] = span;
  const prevPos = mf.position;
  const expectedSlice = mf.getValue(start, end, 'latex');

  mf.selection = { ranges: [[start, end]] };
  const actualSelected = mf.getValue(mf.selection, 'latex');

  if (actualSelected === expectedSlice) {
    mf.insert('', {
      insertionMode: 'replaceSelection',
      silenceNotifications: true,
    });
  } else {
    // Fallback when MathLive normalizes selection across branch boundaries
    mf.position = prevPos;
    const prefix = start > 0 ? mf.getValue(0, start, 'latex') : '';
    const suffix = end < mf.lastOffset ? mf.getValue(end, mf.lastOffset, 'latex') : '';
    const nextLatex = `${prefix}${suffix}`.trim();
    mf.setValue(nextLatex, { silenceNotifications: true });
    mf.position = Math.min(start, mf.lastOffset);
  }

  const remaining = mf
    .getValue('latex')
    .replace(/\\placeholder\{[^}]*\}/g, '')
    .trim();
  if (!remaining) {
    mf.setValue('', { silenceNotifications: true });
  }

  return true;
}
