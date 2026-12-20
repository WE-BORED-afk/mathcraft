import { describe, expect, it } from 'vitest';
import {
  detectEditorSlotContext,
  detectSlotContextFromBranch,
} from '../src/engine/slotContext';

describe('slotContext', () => {
  it('detects variable-only slots inside lim, d/d□, and sum (raw LaTeX)', () => {
    expect(detectEditorSlotContext('\\lim_{\\placeholder{}', '\\to\\placeholder{}}')).toBe('variable-only');
    expect(detectEditorSlotContext('\\lim_{', '\\to0}')).toBe('variable-only');
    expect(detectEditorSlotContext('\\frac{d}{d\\placeholder{}', '}\\left(\\placeholder{}\\right)')).toBe('variable-only');
    expect(detectEditorSlotContext('\\sum_{', '=1}^{10}')).toBe('variable-only');
  });

  it('returns normal for limit target, integrand, and standard expressions (raw LaTeX)', () => {
    expect(detectEditorSlotContext('\\lim_{x\\to', '}\\left(x\\right)')).toBe('normal');
    expect(detectEditorSlotContext('2+\\sin(', ')')).toBe('normal');
    expect(detectEditorSlotContext('', '')).toBe('normal');
  });

  it('detects variable-only slots from MathLive branch metadata', () => {
    // \lim_{#? \to #?}
    expect(
      detectSlotContextFromBranch(
        '\\lim_{\\placeholder{}\\to\\placeholder{}}',
        '',
        '\\to\\placeholder{}',
        true,
      ),
    ).toBe('variable-only');
    expect(
      detectSlotContextFromBranch(
        '\\lim_{\\to 0}',
        '',
        '\\to 0',
        true,
      ),
    ).toBe('variable-only');

    // \frac{d}{d#?} denominator (last child branch)
    expect(
      detectSlotContextFromBranch(
        '\\frac{d}{d\\placeholder{}}',
        'd',
        '',
        true,
      ),
    ).toBe('variable-only');

    // \frac{d}{d#?} numerator (NOT last child branch) -> must stay normal
    expect(
      detectSlotContextFromBranch(
        '\\frac{d}{d\\placeholder{}}',
        'd',
        '',
        false,
      ),
    ).toBe('normal');

    // \sum_{#?=#?}^{#?}
    expect(
      detectSlotContextFromBranch(
        '\\sum_{\\placeholder{}=\\placeholder{}}^{\\placeholder{}}',
        '',
        '=\\placeholder{}',
        false,
      ),
    ).toBe('variable-only');

    // Limit target / sum lower bound / normal fraction -> normal
    expect(
      detectSlotContextFromBranch(
        '\\lim_{x\\to\\placeholder{}}',
        'x\\to',
        '',
        true,
      ),
    ).toBe('normal');
    expect(
      detectSlotContextFromBranch(
        '\\sum_{k=\\placeholder{}}^{\\placeholder{}}',
        'k=',
        '',
        false,
      ),
    ).toBe('normal');
    expect(
      detectSlotContextFromBranch(
        '\\frac{1}{\\placeholder{}}',
        '',
        '',
        true,
      ),
    ).toBe('normal');
  });
});
