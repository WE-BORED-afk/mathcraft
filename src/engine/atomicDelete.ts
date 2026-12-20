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
  'arcoth',
  'arsech',
  'arcsch',
  'sinh',
  'cosh',
  'tanh',
  'coth',
  'sech',
  'csch',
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

// Bare named functions (without a filled subscript): e.g. \sin, \ln, \log, \log_{}, \log_{□}, \operatorname{coth}
const BARE_OPERATOR_NAME_PATTERN = new RegExp(
  `^(?:\\\\(?:${FUNC_NAME_GROUP})|\\\\operatorname\\{(?:${FUNC_NAME_GROUP})\\})(?:_(?:\\{\\s*□?\\s*\\}|□))?$`,
);

// Named functions including preset log_2 / log_{10} (used ONLY for freshly-inserted empty templates like \log_2(□))
const PRESET_LOG_OPERATOR_PATTERN = new RegExp(
  `^(?:\\\\(?:${FUNC_NAME_GROUP})|\\\\operatorname\\{(?:${FUNC_NAME_GROUP})\\})(?:_(?:\\{(?:2|10|□)?\\}|2|□))?$`,
);

/**
 * Normalize MathLive spacing/placeholder tokens into a compact canonical form for matching.
 */
function normalizeForAtomicMatch(raw: string): string {
  return raw
    .replace(/\\placeholder\{[^}]*\}/g, '□')
    .replace(/\\operatorname\{\\mathrm\{([^}]+)\}\}/g, '\\operatorname{$1}')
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

function isEmptyBound(inner: string): boolean {
  const t = inner.trim();
  return t === '' || t === '□';
}

interface ParsedOperatorScripts {
  hasSub: boolean;
  sub: string;
  hasSup: boolean;
  sup: string;
  rest: string;
}

/**
 * Parse a single LaTeX script argument starting at `idx`, supporting BOTH braced (`{...}`)
 * and unbraced single-token (`0`, `2`, `□`, `\infty`) MathLive serialization.
 */
function parseScriptArg(s: string, idx: number): { content: string; nextIdx: number } | null {
  let i = idx;
  while (i < s.length && s[i] === ' ') i++;
  if (i >= s.length) return null;

  if (s[i] === '{') {
    let depth = 0;
    const start = i + 1;
    for (; i < s.length; i++) {
      if (s[i] === '\\' && (s[i + 1] === '{' || s[i + 1] === '}')) {
        i++;
        continue;
      }
      if (s[i] === '{') depth++;
      else if (s[i] === '}') {
        depth--;
        if (depth === 0) {
          return { content: s.slice(start, i), nextIdx: i + 1 };
        }
      }
    }
    return null;
  }

  if (s[i] === '\\') {
    const m = /^\\(?:[a-zA-Z]+|.)/.exec(s.slice(i));
    if (!m) return null;
    return { content: m[0], nextIdx: i + m[0].length };
  }

  return { content: s[i], nextIdx: i + 1 };
}

/**
 * Parse a leading LaTeX operator (e.g. `\int`, `\sum`, `\lim`) with optional subscript/superscript
 * in either order (braced or unbraced) and return any remaining trailing text.
 */
function parseOperatorScripts(norm: string, cmdRegex: RegExp): ParsedOperatorScripts | null {
  const m = cmdRegex.exec(norm);
  if (!m) return null;

  let idx = m[0].length;
  let hasSub = false;
  let sub = '';
  let hasSup = false;
  let sup = '';

  for (let k = 0; k < 2; k++) {
    while (idx < norm.length && norm[idx] === ' ') idx++;
    if (idx >= norm.length) break;
    const ch = norm[idx];
    if (ch === '_' && !hasSub) {
      const arg = parseScriptArg(norm, idx + 1);
      if (!arg) return null;
      hasSub = true;
      sub = arg.content;
      idx = arg.nextIdx;
    } else if (ch === '^' && !hasSup) {
      const arg = parseScriptArg(norm, idx + 1);
      if (!arg) return null;
      hasSup = true;
      sup = arg.content;
      idx = arg.nextIdx;
    } else {
      break;
    }
  }

  return {
    hasSub,
    sub,
    hasSup,
    sup,
    rest: norm.slice(idx).trim(),
  };
}

function isEmptyMatrixBody(rawLatex: string): boolean {
  const m =
    /^(?:\\det\s*)?\\begin\{(?:pmatrix|bmatrix|vmatrix|matrix)\}([\s\S]*)\\end\{(?:pmatrix|bmatrix|vmatrix|matrix)\}$/.exec(
      rawLatex.trim(),
    );
  if (!m) return false;
  const body = m[1]
    .replace(/\\placeholder\{[^}]*\}/g, '')
    .replace(/[&\s\\]/g, '');
  return body.length === 0;
}

function isEmptyCasesBlock(rawLatex: string): boolean {
  const m =
    /^(?:\\left\s*\\\{\s*)?\\begin\{cases\}([\s\S]*)\\end\{cases\}(?:\s*\\right\s*\.)?$/.exec(
      rawLatex.trim(),
    );
  if (!m) return false;
  const body = m[1]
    .replace(/\\placeholder\{[^}]*\}/g, '')
    .replace(/[&\s\\]/g, '');
  return body.length === 0;
}

/**
 * Matches ONLY genuinely empty limit blocks (no variable, no target value, empty or no body).
 * NEVER treats filled targets like `0`, `0^{+}`, `0^{-}`, `\infty`, or variable `x` as empty.
 */
function matchEmptyLimit(norm: string, allowEmptyBody: boolean): boolean {
  const parsed = parseOperatorScripts(norm, /^\\lim(?![a-zA-Z])/);
  if (!parsed || parsed.hasSup) return false;

  const sub = parsed.sub.trim();
  const subIsEmpty =
    !parsed.hasSub ||
    isEmptyBound(sub) ||
    /^(?:□\s*)?\\to(?:\s*□)?$/.test(sub);
  if (!subIsEmpty) return false;

  if (parsed.rest === '') return true;
  if (!allowEmptyBody) return false;
  return parsed.rest === '□' || /^\(\s*□?\s*\)$/.test(parsed.rest);
}

/**
 * Matches ONLY genuinely empty integral blocks (bare `\int` or all bounds empty,
 * optionally followed by an empty integrand/differential template).
 * Supports both braced (`\int_{0}^{2}`) and unbraced (`\int_0^2`, `\int_{}`, `\int^{}`) forms.
 */
function matchEmptyIntegral(norm: string, allowEmptyBody: boolean): boolean {
  const parsed = parseOperatorScripts(norm, /^\\(?:int|iint|iiint|oint)(?![a-zA-Z])/);
  if (!parsed) return false;

  const boundsEmpty =
    (!parsed.hasSub || isEmptyBound(parsed.sub)) &&
    (!parsed.hasSup || isEmptyBound(parsed.sup));
  if (!boundsEmpty) return false;

  if (parsed.rest === '') return true;
  if (!allowEmptyBody) return false;
  return /^(?:□\s*)?(?:d[xtuy])?$/.test(parsed.rest);
}

/**
 * Matches ONLY genuinely empty summation/product blocks (bare `\sum`, empty bounds,
 * or freshly inserted `\sum_{□=□}^{□} □`).
 * NEVER treats filled bounds like `i=1`, `i=`, `i`, `5` as empty.
 */
function matchEmptySummation(norm: string, allowEmptyBody: boolean): boolean {
  const parsed = parseOperatorScripts(norm, /^\\(?:sum|prod)(?![a-zA-Z])/);
  if (!parsed) return false;

  const subTrim = parsed.sub.trim();
  const subEmpty =
    !parsed.hasSub ||
    isEmptyBound(subTrim) ||
    /^(?:□\s*)?=(?:\s*□)?$/.test(subTrim);
  const supEmpty = !parsed.hasSup || isEmptyBound(parsed.sup);
  if (!subEmpty || !supEmpty) return false;

  if (parsed.rest === '') return true;
  if (!allowEmptyBody) return false;
  return parsed.rest === '□';
}

/**
 * Matches derivative operators whose variable slot is genuinely empty (`\frac{d}{d}`, `\frac{d}{d□}`,
 * `\frac{d^2}{d□^2}`), optionally followed by empty parens.
 */
function matchEmptyVarDerivative(norm: string, allowEmptyParens: boolean): boolean {
  const bare = /^\\frac\s*\{\s*d(?:\^\{?2\}?)?\s*\}\s*\{\s*d\s*□?(?:\^\{?2\}?)?\s*\}$/;
  if (bare.test(norm)) return true;
  if (!allowEmptyParens) return false;
  const withEmptyParens =
    /^\\frac\s*\{\s*d(?:\^\{?2\}?)?\s*\}\s*\{\s*d\s*□?(?:\^\{?2\}?)?\s*\}\s*\(\s*□?\s*\)$/;
  return withEmptyParens.test(norm);
}

/**
 * Matches freshly inserted preset derivative templates `\frac{d}{dx}(\placeholder{})` /
 * `\frac{d^2}{dx^2}(\placeholder{})` (ONLY when the body placeholder is selected).
 */
function matchFreshPresetDerivative(norm: string): boolean {
  return /^\\frac\s*\{\s*d(?:\^\{?2\}?)?\s*\}\s*\{\s*d\s*[a-zA-Z](?:\^\{?2\}?)?\s*\}\s*\(\s*□\s*\)$/.test(
    norm,
  );
}

function matchEmptyRootTemplate(norm: string): boolean {
  return /^\\sqrt\s*\[\s*□?\s*\]\s*\{\s*□?\s*\}$/.test(norm);
}

function matchEmptyMixedFractionTemplate(norm: string): boolean {
  return /^□\s*\\frac\s*\{\s*□?\s*\}\s*\{\s*□?\s*\}$/.test(norm);
}

function matchEmptyDelimiterPair(norm: string): boolean {
  return /^(?:\(\s*□?\s*\)|\[\s*□?\s*\]|\|\s*□?\s*\|)$/.test(norm);
}

function matchEmptyBasePowerTemplate(norm: string): boolean {
  return /^□\s*\^(?:\{(?:2|3|□|\\circ)\}|2|3|□|\\circ)$/.test(norm);
}

function matchFunctionAtomic(
  norm: string,
  mode: 'after' | 'enclosing',
  isPlaceholderSelection: boolean,
): boolean {
  // f(x) or f(□) or f()
  if (mode === 'after' && (/^f\(\s*(?:x|□)?\s*\)$/.test(norm) || /^f\(\s*x\s*,\s*y\s*\)$/.test(norm))) {
    return true;
  }
  if (mode === 'enclosing' && /^f\(\s*□?\s*\)$/.test(norm)) {
    return true;
  }

  // Bare operator without filled subscript (e.g. \sin, \ln, \log, \log_{}, \log_{□}, \operatorname{arsinh})
  if (BARE_OPERATOR_NAME_PATTERN.test(norm)) return true;

  // Operator followed by empty parens: \sin(), \sin(□), \ln(□), \log_{□}(□), \operatorname{coth}(□)
  // For preset \log_2(□), match ONLY when freshly inserted with placeholder (so editing \log_2(8) never wipes \log_2!)
  const fnMatch = /^(.+?)\(([^()]*)\)$/.exec(norm);
  if (fnMatch) {
    const head = fnMatch[1].trim();
    const inner = fnMatch[2];
    if (BARE_OPERATOR_NAME_PATTERN.test(head) && isEmptyParenSlot(inner)) {
      return true;
    }
    if (
      mode === 'enclosing' &&
      PRESET_LOG_OPERATOR_PATTERN.test(head) &&
      (inner.trim() === '□' || (isPlaceholderSelection && isEmptyParenSlot(inner)))
    ) {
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
 * Returns true if `trailingLatex` (immediately following a bare prefix operator like
 * `\frac{d}{d}` or `\log_{}` inside the same branch) starts with an operand/body
 * rather than a separator, binary operator, closing delimiter, or end-of-branch.
 */
function hasFollowingOperand(trailingLatex: string): boolean {
  const t = trailingLatex.trimStart();
  if (!t) return false;
  if (/^(?:[+\-=<>!,;)}\]&]|\\\\|\\(?:times|div|cdot|le|ge|neq|pm|mp|to)(?![a-zA-Z]))/.test(t)) {
    return false;
  }
  return true;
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
  trailingLatex = '',
  isPlaceholderSelection = false,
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

    // 2. Empty limit operator ONLY (never wipe filled \lim_{x \to 0})
    if (matchEmptyLimit(norm, true)) return true;

    // 3. Empty-variable derivative operator ONLY (never wipe filled \frac{d}{dx})
    if (matchEmptyVarDerivative(norm, true)) return true;

    // 4. Empty/bare integral operator ONLY (never wipe filled \int_0^2)
    if (matchEmptyIntegral(norm, true)) return true;

    // 5. Empty summation/product operator ONLY (never wipe filled \sum_{i=1}^5)
    if (matchEmptySummation(norm, true)) return true;

    // 6. Named multi-letter functions (without filled subscript) & f(x)
    if (matchFunctionAtomic(norm, 'after', isPlaceholderSelection)) return true;

    // 7. Empty matrix / empty det(matrix) / empty cases
    if (isEmptyMatrixBody(rawLatex) || isEmptyCasesBlock(rawLatex)) return true;

    return false;
  }

  // mode === 'enclosing': strictly genuinely empty/boilerplate templates.
  if (matchEmptyLimit(norm, true)) {
    return true;
  }
  if (matchEmptyIntegral(norm, true)) {
    return true;
  }
  if (matchEmptySummation(norm, true)) {
    return true;
  }
  if (matchEmptyVarDerivative(norm, true)) {
    // Do NOT wipe bare \frac{d}{d} while editing variable if a following operand/body exists
    if (matchEmptyVarDerivative(norm, false) && hasFollowingOperand(trailingLatex)) {
      return false;
    }
    return true;
  }
  if (isPlaceholderSelection && matchFreshPresetDerivative(norm)) {
    return true;
  }
  if (matchFunctionAtomic(norm, 'enclosing', isPlaceholderSelection)) {
    if (BARE_OPERATOR_NAME_PATTERN.test(norm) && hasFollowingOperand(trailingLatex)) {
      return false;
    }
    return true;
  }
  if (isEmptyMatrixBody(rawLatex) || isEmptyCasesBlock(rawLatex)) return true;
  if (matchEmptyRootTemplate(norm)) return true;
  if (matchEmptyMixedFractionTemplate(norm)) return true;
  if (matchEmptyDelimiterPair(norm)) return true;
  if (isPlaceholderSelection && matchEmptyBasePowerTemplate(norm)) return true;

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

  const minStart = Math.max(0, pos - 24);
  const maxEnd = Math.min(lastOffset, pos + 20);

  // Rule B: enclosing empty/boilerplate template [start, end] with start < pos < end (widest match first)
  for (let start = minStart; start < pos; start++) {
    for (let end = maxEnd; end > pos; end--) {
      const slice = getSlice(start, end);
      if (!slice || !isBalancedLatex(slice)) continue;
      const prefix = start > 0 ? getSlice(0, start) : '';
      const suffix = end < lastOffset ? getSlice(end, lastOffset) : '';
      if (!isBalancedLatex(prefix + suffix)) continue;

      if (isAtomicUnitLatex(slice, 'enclosing', '', suffix)) {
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
    if (isAtomicUnitLatex(slice, 'after', prevChar, suffix)) {
      return [start, pos];
    }
  }

  return null;
}

interface AtomMeta {
  depth: number;
  latex: string;
}

interface BranchContext {
  depth: number;
  branchFirst: number;
  branchEnd: number;
  /** Direct sibling boundary offsets in this branch: [branchFirst, sib1, sib2, ..., branchEnd] */
  boundaries: number[];
  /** Immediate enclosing parent atom offset (at depth - 1), or -1 if depth === 0 */
  parentOffset: number;
}

/**
 * Fast, branch-safe atomic span finder for a real MathLive MathfieldElement using `getElementInfo`.
 * Only inspects direct sibling boundaries within the current branch and up to 3 ancestor levels,
 * eliminating O(W^2) lag and preventing cross-branch cursor ejection.
 */
function findMathfieldAtomicDeleteSpan(
  mf: MathfieldElement,
  selStart: number,
  selEnd: number,
  isPlaceholderSelection: boolean,
): [number, number] | null {
  const lastOffset = mf.lastOffset;
  if (lastOffset <= 0 || selEnd <= 0) return null;

  const infoCache = new Map<number, AtomMeta | null>();
  const getMeta = (offset: number): AtomMeta | null => {
    if (offset < 0 || offset > lastOffset) return null;
    if (infoCache.has(offset)) return infoCache.get(offset)!;
    try {
      const info = mf.getElementInfo(offset);
      const meta =
        info && typeof info.depth === 'number'
          ? { depth: info.depth, latex: info.latex ?? '' }
          : null;
      infoCache.set(offset, meta);
      return meta;
    } catch {
      infoCache.set(offset, null);
      return null;
    }
  };

  const getBranch = (anchorOffset: number): BranchContext | null => {
    const cur = getMeta(anchorOffset);
    if (!cur) return null;
    const d = cur.depth;

    let branchFirst = anchorOffset;
    if (cur.latex !== '') {
      for (let i = anchorOffset - 1; i >= 0; i--) {
        const m = getMeta(i);
        if (!m || m.depth < d) break;
        if (m.depth === d && m.latex === '') {
          branchFirst = i;
          break;
        }
      }
    }

    const boundaries: number[] = [branchFirst];
    let branchEnd = branchFirst;
    let nextIdx = branchFirst + 1;
    for (; nextIdx <= lastOffset; nextIdx++) {
      const m = getMeta(nextIdx);
      if (!m || m.depth < d) break;
      if (m.depth === d && m.latex === '') break;
      if (m.depth === d) {
        boundaries.push(nextIdx);
      }
      branchEnd = nextIdx;
    }

    let parentOffset = -1;
    if (d > 0) {
      for (let i = nextIdx; i <= lastOffset; i++) {
        const m = getMeta(i);
        if (!m) break;
        if (m.depth === d - 1) {
          parentOffset = i;
          break;
        }
        if (m.depth < d - 1) break;
      }
    }

    return { depth: d, branchFirst, branchEnd, boundaries, parentOffset };
  };

  const curBranch = getBranch(selEnd);
  if (!curBranch) return null;

  // 0. Guard for MathLive 0.111.4 quirk: pressing native deleteBackward inside `\log`'s subscript
  //    (e.g. `\log_{2|}(8)` or `\log_{10|}(8)`) wipes the entire `\log` atom!
  //    Intercept and delete ONLY the single token before the caret inside the subscript so the user
  //    can freely edit the log base (e.g. `2` -> `5`).
  if (!isPlaceholderSelection && curBranch.parentOffset !== -1) {
    const parentLatex = getMeta(curBranch.parentOffset)?.latex ?? '';
    if (/^(?:\\log|\\operatorname\{log\})_/.test(parentLatex)) {
      const posIdx = curBranch.boundaries.indexOf(selEnd);
      if (posIdx > 0) {
        const prevStart = curBranch.boundaries[posIdx - 1];
        const prevLatex = mf.getValue(prevStart, selEnd, 'latex').trim();
        if (prevLatex && prevLatex !== '\\placeholder{}') {
          return [prevStart, selEnd];
        }
      }
    }
  }

  // Evaluate enclosing candidates within a branch around [focusLeftIdx, focusRightIdx]
  // (where focusLeftIdx/focusRightIdx are indices in `branch.boundaries`).
  const matchEnclosingInBranch = (
    branch: BranchContext,
    focusLeftIdx: number,
    focusRightIdx: number,
  ): [number, number] | null => {
    const { boundaries, branchEnd } = branch;
    const minLeft = Math.max(0, focusLeftIdx - 4);
    const maxRight = Math.min(boundaries.length - 1, focusRightIdx + 5);

    // Try widest within this branch first (so `\int_{}^{}□\,dx` beats bare `\int_{}^{}`,
    // and `\lim_{□\to□}(□)` beats bare `\lim_{□\to□}`), while NEVER crossing branch boundaries!
    for (let li = minLeft; li <= focusLeftIdx; li++) {
      const start = boundaries[li];
      for (let ri = maxRight; ri >= focusRightIdx; ri--) {
        const end = boundaries[ri];
        if (start >= end) continue;
        // Must strictly enclose the focus position (or contain the selected placeholder)
        if (!isPlaceholderSelection && !(start < selEnd && end > selEnd)) {
          if (!(start <= selStart && end >= selEnd && (start < selStart || end > selEnd))) {
            continue;
          }
        }
        const slice = mf.getValue(start, end, 'latex');
        if (!slice) continue;
        const trailing = end < branchEnd ? mf.getValue(end, branchEnd, 'latex') : '';
        if (isAtomicUnitLatex(slice, 'enclosing', '', trailing, isPlaceholderSelection)) {
          return [start, end];
        }
      }
    }
    return null;
  };

  // 1. Check enclosing template inside current branch (handles flat templates like `\log_2(|)`,
  //    `\int_{}^{}|dx`, `(|)`, `f(|)`, or selected placeholder inside `\sin(\placeholder{})`)
  const curLeftIdx = (() => {
    let idx = 0;
    for (let i = 0; i < curBranch.boundaries.length; i++) {
      if (curBranch.boundaries[i] <= selStart) idx = i;
      else break;
    }
    return idx;
  })();
  const curRightIdx = (() => {
    for (let i = 0; i < curBranch.boundaries.length; i++) {
      if (curBranch.boundaries[i] >= selEnd) return i;
    }
    return curBranch.boundaries.length - 1;
  })();

  const directEnclosing = matchEnclosingInBranch(curBranch, curLeftIdx, curRightIdx);
  if (directEnclosing) return directEnclosing;

  // 2. Walk up ancestor parent atoms (up to 3 levels, e.g. superscript inside subscript of \lim)
  let walkBranch: BranchContext | null = curBranch;
  for (let hop = 0; hop < 3 && walkBranch && walkBranch.parentOffset !== -1; hop++) {
    const parentOff = walkBranch.parentOffset;
    const parentBranch = getBranch(parentOff);
    if (!parentBranch) break;

    const pIdx = parentBranch.boundaries.indexOf(parentOff);
    if (pIdx > 0) {
      // Parent atom occupies [boundaries[pIdx - 1], boundaries[pIdx]] strictly inside parentBranch
      const matched = matchEnclosingInBranch(parentBranch, pIdx - 1, pIdx);
      if (matched) return matched;
    }
    walkBranch = parentBranch;
  }

  // 3. If this was a placeholder selection and no enclosing empty template matched,
  //    do NOT fall through to `after` mode (let standard Backspace delete just the placeholder).
  if (isPlaceholderSelection) {
    return null;
  }

  // 4. Rule A (`after` mode): caret collapsed immediately after an atomic operator/differential
  //    strictly within `curBranch` (never crossing `curBranch.branchFirst`!).
  const posIdx = curBranch.boundaries.indexOf(selEnd);
  if (posIdx > 0) {
    const parentLatex =
      curBranch.parentOffset !== -1 ? (getMeta(curBranch.parentOffset)?.latex ?? '') : '';
    const insideDerivativeDenom = /^\\frac(?:\s*\{\s*d(?:\^\{?2\}?)?\s*\}|\s*d(?![a-zA-Z]))/.test(
      parentLatex,
    );
    const minLeft = Math.max(0, posIdx - 6);
    const trailing =
      selEnd < curBranch.branchEnd ? mf.getValue(selEnd, curBranch.branchEnd, 'latex') : '';
    for (let li = minLeft; li < posIdx; li++) {
      const start = curBranch.boundaries[li];
      const slice = mf.getValue(start, selEnd, 'latex');
      if (!slice) continue;
      // Do not treat `dx` inside the denominator of `\frac{d}{dx}` as a standalone integral differential
      if (insideDerivativeDenom && /^d\s*[xtuy]$/.test(slice.trim())) {
        continue;
      }
      const prevChar =
        li > 0 ? mf.getValue(curBranch.boundaries[li - 1], start, 'latex') : '';
      if (isAtomicUnitLatex(slice, 'after', prevChar, trailing, false)) {
        return [start, selEnd];
      }
    }
  }

  return null;
}

type FractionDeleteAction =
  | { kind: 'span'; span: [number, number] }
  | { kind: 'move'; position: number };

/**
 * Plain-fraction Backspace rule (MathLive 0.111.4 natively dissolves `\frac{4}{|}` into `4`):
 *  - caret at the start of an EMPTY denominator whose numerator has content -> delete the last
 *    numerator token instead (keeping the empty `\frac{□}{□}` shell visible);
 *  - caret at the start of an empty numerator/denominator of a fully EMPTY fraction -> delete the
 *    whole fraction.
 * Derivative fractions (`\frac{d}{d…}`) are excluded and keep their dedicated behavior.
 */
function findFractionDeleteAction(mf: MathfieldElement, pos: number): FractionDeleteAction | null {
  const lastOffset = mf.lastOffset;
  if (pos <= 0 || pos >= lastOffset) return null;

  const getMeta = (offset: number): AtomMeta | null => {
    if (offset < 0 || offset > lastOffset) return null;
    try {
      const info = mf.getElementInfo(offset);
      return info && typeof info.depth === 'number'
        ? { depth: info.depth, latex: info.latex ?? '' }
        : null;
    } catch {
      return null;
    }
  };

  const isPlainFrac = (latex: string) =>
    /^\\[dt]?frac(?![a-zA-Z])/.test(latex) &&
    !/^\\[dt]?frac(?:\s*\{\s*d(?:\^\{?2\}?)?\s*\}|\s*d(?![a-zA-Z]))/.test(latex);

  const cur = getMeta(pos);
  if (!cur || cur.depth <= 0) return null;
  const d = cur.depth;

  if (cur.latex !== '') {
    // Caret right after the SOLE simple token of a fraction branch (`\frac{1|}{}`, `\frac{}{5|}`):
    // MathLive would dissolve the whole fraction when the other branch is empty; delete just the
    // token so the empty `\frac{□}{□}` shell stays visible.
    const before = getMeta(pos - 1);
    const after = getMeta(pos + 1);
    if (!before || !after || before.depth !== d || before.latex !== '') return null;
    if (after.depth > d || (after.depth === d && after.latex !== '')) return null;
    // Locate the parent fraction atom: first offset after this branch at depth d - 1
    let parentLatex = '';
    for (let i = pos + 1; i <= lastOffset; i++) {
      const m = getMeta(i);
      if (!m || m.depth < d - 1) return null;
      if (m.depth === d - 1) {
        parentLatex = m.latex;
        break;
      }
    }
    if (!isPlainFrac(parentLatex)) return null;
    return { kind: 'span', span: [pos - 1, pos] };
  }
  // Otherwise the caret must be at a branch start

  // The current branch must be empty: the very next offset is no longer inside this branch.
  const next = getMeta(pos + 1);
  if (!next) return null;
  const curBranchEmpty = next.depth < d || (next.depth === d && next.latex === '');
  if (!curBranchEmpty) return null;

  const prev = getMeta(pos - 1);
  if (!prev) return null;

  if (prev.depth === d) {
    // Caret is in the DENOMINATOR (second branch); numerator is [numFirst, pos - 1].
    const parentOffset = pos + 1;
    if (next.depth !== d - 1) return null;
    if (!isPlainFrac(getMeta(parentOffset)?.latex ?? '')) return null;

    let numFirst = -1;
    const numBoundaries: number[] = [];
    for (let i = pos - 1; i >= 0; i--) {
      const m = getMeta(i);
      if (!m || m.depth < d) return null;
      if (m.depth === d) {
        if (m.latex === '') {
          numFirst = i;
          break;
        }
        numBoundaries.unshift(i);
      }
    }
    if (numFirst < 1) return null;

    if (numBoundaries.length === 0) {
      // Fully empty fraction -> remove it entirely
      return { kind: 'span', span: [numFirst - 1, parentOffset] };
    }
    const numEnd = numBoundaries[numBoundaries.length - 1];
    const tokenStart = numBoundaries.length > 1 ? numBoundaries[numBoundaries.length - 2] : numFirst;
    if (numEnd - tokenStart === 1) {
      // Simple single token (digit/letter/operator) -> delete it, keep the empty denominator
      return { kind: 'span', span: [tokenStart, numEnd] };
    }
    // Structured last atom (e.g. `\sqrt{3}`, `x^2`): just step into the numerator end
    return { kind: 'move', position: numEnd };
  }

  if (prev.depth === d - 1 && next.depth === d && next.latex === '') {
    // Caret is in an empty NUMERATOR; delete the fraction only if the denominator is empty too.
    const after = getMeta(pos + 2);
    if (!after || after.depth !== d - 1) return null;
    if (!isPlainFrac(after.latex)) return null;
    return { kind: 'span', span: [pos - 1, pos + 2] };
  }

  return null;
}

/**
 * Execute atomic backspace on a MathLive MathfieldElement.
 * Returns true if an atomic block (or guarded single slot token) was removed,
 * or false to fall back to standard single-char delete.
 */
export function smartDeleteBackward(mf: MathfieldElement): boolean {
  if (mf.lastOffset <= 0) return false;

  const range = mf.selection?.ranges?.[0];
  const selStart = range ? Math.min(range[0], range[1]) : mf.position;
  const selEnd = range ? Math.max(range[0], range[1]) : mf.position;

  let isPlaceholderSelection = false;
  if (!mf.selectionIsCollapsed) {
    const selectedLatex = mf.getValue(selStart, selEnd, 'latex').trim();
    if (selectedLatex === '\\placeholder{}') {
      isPlaceholderSelection = true;
    } else {
      return false;
    }
  } else if (selEnd <= 0) {
    return false;
  }

  let span = findMathfieldAtomicDeleteSpan(mf, selStart, selEnd, isPlaceholderSelection);
  if (!span && !isPlaceholderSelection) {
    const fracAction = findFractionDeleteAction(mf, selEnd);
    if (fracAction?.kind === 'move') {
      mf.position = fracAction.position;
      return true;
    }
    if (fracAction?.kind === 'span') span = fracAction.span;
  }
  if (!span) {
    return false;
  }

  const [start, end] = span;
  const prevSelection = mf.selection;
  const expectedSlice = mf.getValue(start, end, 'latex');

  // Break MathLive's undo coalescing before deleting so atomic deletion always gets its own
  // undo snapshot and never pops/merges with the preceding insertion snapshot.
  // NOTE: Do NOT move out of an empty sub/superscript via `moveToMathfieldStart/End` if that would
  // strip empty script branches and shift offsets; check if `mf.selection` still matches cleanly.
  const prevLastOffset = mf.lastOffset;
  mf.executeCommand(
    mf.position === mf.lastOffset ? 'moveToMathfieldStart' : 'moveToMathfieldEnd',
  );

  // If moving the caret collapsed an empty script branch (e.g. `\int_{}` -> `\int`),
  // adjust `end` by the exact offset delta so we still select the target operator atom cleanly!
  const offsetDelta = mf.lastOffset - prevLastOffset;
  const adjEnd = end + offsetDelta;

  if (adjEnd > start && start >= 0 && adjEnd <= mf.lastOffset) {
    mf.selection = { ranges: [[start, adjEnd]] };
    const actualSelected = mf.getValue(mf.selection, 'latex');

    // Accept exact match OR the exact same operator after MathLive stripped its empty _{}/^{}
    const strippedExpected = expectedSlice
      .replace(/_\{(?:\s*)\}/g, '')
      .replace(/\^\{(?:\s*)\}/g, '');

    if (actualSelected === expectedSlice || actualSelected === strippedExpected) {
      mf.insert('', {
        insertionMode: 'replaceSelection',
        selectionMode: 'after',
      });
    } else {
      mf.selection = prevSelection;
      return false;
    }
  } else {
    mf.selection = prevSelection;
    return false;
  }

  // If only an empty placeholder remains across the whole field, clear it via undoable selection delete
  const afterLatex = mf.getValue('latex');
  if (
    afterLatex.length > 0 &&
    afterLatex.replace(/\\placeholder\{[^}]*\}/g, '').trim() === ''
  ) {
    mf.select();
    mf.insert('', {
      insertionMode: 'replaceSelection',
      selectionMode: 'after',
    });
  }

  return true;
}
