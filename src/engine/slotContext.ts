import type { MathfieldElement } from 'mathlive';

export type EditorSlotContext = 'normal' | 'variable-only';

interface AtomMeta {
  depth: number;
  latex: string;
}

const EMPTY_OR_PLACEHOLDER = /^(?:\s|\\placeholder\{\})*$/;

/**
 * Detect whether the caret is inside a variable-binding slot given raw prefix/suffix LaTeX
 * (such as \lim_{ | \to ... }, \frac{d}{d | }, or \sum_{ | = ... }).
 */
export function detectEditorSlotContext(
  prefixLatex: string,
  suffixLatex: string,
): EditorSlotContext {
  const pre = prefixLatex.trimEnd();
  const suf = suffixLatex.trimStart();

  // 1. Limit variable slot: \lim_{ | \to ... }
  if (
    /\\lim_\{(?:\s|\\placeholder\{\})*$/.test(pre) &&
    /^(?:\s|\\placeholder\{\})*\\to(?![a-zA-Z])/.test(suf)
  ) {
    return 'variable-only';
  }

  // 2. Derivative variable slot: \frac{d}{d | } or \frac{d^2}{d | }
  if (
    /\\frac\{d(?:\^\{?2\}?)?\}\{d(?:\s|\\placeholder\{\})*$/.test(pre) &&
    /^(?:\s|\\placeholder\{\})*\}/.test(suf)
  ) {
    return 'variable-only';
  }

  // 3. Summation index slot: \sum_{ | = ... }
  if (
    /\\sum_\{(?:\s|\\placeholder\{\})*$/.test(pre) &&
    /^(?:\s|\\placeholder\{\})*=/.test(suf)
  ) {
    return 'variable-only';
  }

  return 'normal';
}

/**
 * Pure branch-level slot detector for MathLive's atom tree representation, where
 * `parentLatex` is the immediate enclosing parent atom's serialized LaTeX (e.g.
 * `\lim_{\placeholder{}\to\placeholder{}}`, `\frac{d}{d\placeholder{}}`, `\sum_{...}^{...}`),
 * and `branchPrefix`/`branchSuffix` are the sibling LaTeX before/after the caret within
 * the current branch.
 */
export function detectSlotContextFromBranch(
  parentLatex: string,
  branchPrefix: string,
  branchSuffix: string,
  isLastChildBranch: boolean,
): EditorSlotContext {
  const parent = parentLatex.trim();
  const pre = branchPrefix.trim();
  const suf = branchSuffix.trim();

  // 1. Limit variable slot: inside \lim_{...}, before \to, with nothing (or only placeholder) before caret
  if (
    /^\\lim(?:_|\b)/.test(parent) &&
    EMPTY_OR_PLACEHOLDER.test(pre) &&
    /^(?:\s|\\placeholder\{\})*\\to(?![a-zA-Z])/.test(suf)
  ) {
    return 'variable-only';
  }

  // 2. Derivative variable slot: inside denominator of \frac{d}{d...} or \frac{d^2}{d...}
  if (
    isLastChildBranch &&
    /^\\frac(?:\s*\{\s*d(?:\^\{?2\}?)?\s*\}|\s*d(?![a-zA-Z]))/.test(parent) &&
    /^d(?:\s|\\placeholder\{\})*$/.test(pre) &&
    EMPTY_OR_PLACEHOLDER.test(suf)
  ) {
    return 'variable-only';
  }

  // 3. Summation index slot: inside \sum_{...}^{...}, before '=', with nothing (or only placeholder) before caret
  if (
    /^\\sum(?:_|\^|\b)/.test(parent) &&
    EMPTY_OR_PLACEHOLDER.test(pre) &&
    /^(?:\s|\\placeholder\{\})*=/.test(suf)
  ) {
    return 'variable-only';
  }

  return 'normal';
}

function readAtomMeta(mf: MathfieldElement, offset: number): AtomMeta | null {
  try {
    const info = mf.getElementInfo(offset);
    if (!info || typeof info.depth !== 'number') return null;
    return { depth: info.depth, latex: info.latex ?? '' };
  } catch {
    return null;
  }
}

/**
 * Inspect a live MathLive MathfieldElement using its public `getElementInfo` and `getValue` APIs
 * to determine whether the caret/selection is currently inside a variable-only slot
 * (`\lim_{□ \to ...}`, `\frac{d}{d□}`, or `\sum_{□=...}^{...}`).
 */
export function detectMathfieldSlotContext(mf: MathfieldElement): EditorSlotContext {
  const lastOffset = mf.lastOffset;
  if (lastOffset <= 0) return 'normal';

  const range = mf.selection?.ranges?.[0];
  const selStart = range ? Math.min(range[0], range[1]) : mf.position;
  const selEnd = range ? Math.max(range[0], range[1]) : mf.position;

  // If non-collapsed selection is NOT a single placeholder, treat as normal editing
  if (selStart !== selEnd) {
    const selectedLatex = mf.getValue(selStart, selEnd, 'latex').trim();
    if (selectedLatex !== '\\placeholder{}') {
      return 'normal';
    }
  }

  const pos = selEnd;
  const cur = readAtomMeta(mf, pos);
  if (!cur || cur.depth <= 0) {
    // Top-level root cannot be inside a subscript or fraction denominator
    return 'normal';
  }

  const d = cur.depth;

  // 1. Find the branch-start sentinel (`depth === d && latex === ''`) at or before `pos`
  let branchStart = pos;
  if (!(cur.latex === '')) {
    for (let i = pos - 1; i >= 0; i--) {
      const m = readAtomMeta(mf, i);
      if (!m || m.depth < d) break;
      if (m.depth === d && m.latex === '') {
        branchStart = i;
        break;
      }
    }
  }

  // 2. Find the branch-end (last offset belonging to this branch before next sibling branch or parent)
  let branchEnd = pos;
  let nextOffset = pos + 1;
  for (; nextOffset <= lastOffset; nextOffset++) {
    const m = readAtomMeta(mf, nextOffset);
    if (!m) break;
    if (m.depth < d) break;
    if (m.depth === d && m.latex === '') break;
    branchEnd = nextOffset;
  }

  // 3. Find the immediate parent atom (`depth === d - 1`) after `branchEnd`
  let parentOffset = -1;
  let parentLatex = '';
  let hasLaterSiblingBranch = false;
  for (let i = nextOffset; i <= lastOffset; i++) {
    const m = readAtomMeta(mf, i);
    if (!m) break;
    if (m.depth === d && m.latex === '') {
      hasLaterSiblingBranch = true;
    }
    if (m.depth === d - 1) {
      parentOffset = i;
      parentLatex = m.latex;
      break;
    }
    if (m.depth < d - 1) break;
  }

  if (parentOffset === -1 || !parentLatex) {
    return 'normal';
  }

  const branchPrefix =
    selStart > branchStart ? mf.getValue(branchStart, selStart, 'latex') : '';
  const branchSuffix =
    selEnd < branchEnd ? mf.getValue(selEnd, branchEnd, 'latex') : '';

  return detectSlotContextFromBranch(
    parentLatex,
    branchPrefix,
    branchSuffix,
    !hasLaterSiblingBranch,
  );
}
