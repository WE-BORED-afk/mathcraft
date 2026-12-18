import { describe, expect, it } from 'vitest';
import { detectEditorSlotContext } from '../src/engine/slotContext';

describe('slotContext', () => {
  it('detects variable-only slots inside lim, d/d□, and sum', () => {
    expect(detectEditorSlotContext('\\lim_{\\placeholder{}', '\\to\\placeholder{}}')).toBe('variable-only');
    expect(detectEditorSlotContext('\\lim_{', '\\to0}')).toBe('variable-only');
    expect(detectEditorSlotContext('\\frac{d}{d\\placeholder{}', '}\\left(\\placeholder{}\\right)')).toBe('variable-only');
    expect(detectEditorSlotContext('\\sum_{', '=1}^{10}')).toBe('variable-only');
  });

  it('returns normal for limit target, integrand, and standard expressions', () => {
    expect(detectEditorSlotContext('\\lim_{x\\to', '}\\left(x\\right)')).toBe('normal');
    expect(detectEditorSlotContext('2+\\sin(', ')')).toBe('normal');
    expect(detectEditorSlotContext('', '')).toBe('normal');
  });
});
