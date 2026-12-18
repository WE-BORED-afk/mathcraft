import { describe, expect, it } from 'vitest';
import { evaluateFast } from '../src/engine/fastEngine';

describe('fastEngine', () => {
  it('evaluates fractions and roots accurately', () => {
    const res = evaluateFast('\\frac{3}{4} + \\frac{5}{6} \\times \\sqrt{16}', 'DEG');
    expect(res).not.toBeNull();
    expect(res?.ok).toBe(true);
    expect(res?.finalAnswerLatex).toBe('\\frac{49}{12}');
    expect(res?.alternativeForms.some((a) => a.labelTh === 'ทศนิยม')).toBe(true);
  });

  it('respects DEG vs RAD mode for trig functions', () => {
    const degRes = evaluateFast('\\sin(30)', 'DEG');
    expect(degRes?.finalAnswerLatex).toBe('\\frac{1}{2}');

    const radRes = evaluateFast('\\sin(\\frac{\\pi}{6})', 'RAD');
    expect(radRes?.finalAnswerLatex).toBe('\\frac{1}{2}');
  });

  it('evaluates logarithms with custom base and absolute value', () => {
    const logRes = evaluateFast('\\log_{2}(8) + |-5|', 'RAD');
    expect(logRes?.finalAnswerPlain).toBe('8');
  });

  it('returns null for symbolic equations without throwing', () => {
    expect(evaluateFast('x^2 - 5x + 6 = 0', 'DEG')).toBeNull();
  });

  it('handles MathLive operators without trailing spaces like 7851\\div59', () => {
    const divRes = evaluateFast('7851\\div59', 'DEG');
    expect(divRes?.ok).toBe(true);
    expect(Number(divRes?.finalAnswerPlain)).toBeCloseTo(7851 / 59, 6);

    const exactDiv = evaluateFast('3\\div4', 'DEG');
    expect(exactDiv?.finalAnswerLatex).toBe('\\frac{3}{4}');

    const mulRes = evaluateFast('6\\times7', 'DEG');
    expect(mulRes?.finalAnswerPlain).toBe('42');

    const mixedRes = evaluateFast('1\\:\\frac{2}{3} + \\frac{1}{3}', 'DEG');
    expect(mixedRes?.finalAnswerPlain).toBe('2');
  });
});
