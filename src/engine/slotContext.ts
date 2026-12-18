export type EditorSlotContext = 'normal' | 'variable-only';

/**
 * Detect whether the MathLive caret is currently inside a variable-binding slot
 * (such as the variable of a limit, derivative denominator d/d□, or summation index),
 * so the keypad can highlight variable keys and dim irrelevant numeric/operator keys.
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
