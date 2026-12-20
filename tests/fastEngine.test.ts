import { describe, expect, it } from 'vitest';
import { evaluateFast } from '../src/engine/fastEngine';

describe('fastEngine', () => {
  it('evaluates fractions and roots accurately and stamps angleMode', () => {
    const res = evaluateFast('\\frac{3}{4} + \\frac{5}{6} \\times \\sqrt{16}', 'DEG');
    expect(res).not.toBeNull();
    expect(res?.ok).toBe(true);
    expect(res?.angleMode).toBe('DEG');
    expect(res?.finalAnswerLatex).toBe('\\frac{49}{12}');
    expect(res?.alternativeForms.some((a) => a.labelTh === 'ทศนิยม')).toBe(true);

    const negFrac = evaluateFast('-\\frac{3}{4}', 'RAD');
    expect(negFrac?.angleMode).toBe('RAD');
    expect(negFrac?.finalAnswerLatex).toBe('-\\frac{3}{4}');
  });

  it('respects DEG vs RAD mode for prefixed and unprefixed trig functions and guards RAD poles', () => {
    const degRes = evaluateFast('\\sin(30)', 'DEG');
    expect(degRes?.finalAnswerLatex).toBe('\\frac{1}{2}');

    const unprefixedDeg = evaluateFast('sin(30)', 'DEG');
    expect(unprefixedDeg?.finalAnswerLatex).toBe('\\frac{1}{2}');

    const radRes = evaluateFast('\\sin(\\frac{\\pi}{6})', 'RAD');
    expect(radRes?.finalAnswerLatex).toBe('\\frac{1}{2}');

    expect(evaluateFast('\\tan(\\frac{\\pi}{2})', 'RAD')).toBeNull();
    expect(evaluateFast('\\cot(0)', 'RAD')).toBeNull();
    expect(evaluateFast('\\sec(\\frac{\\pi}{2})', 'RAD')).toBeNull();
    expect(evaluateFast('\\csc(0)', 'RAD')).toBeNull();
    expect(evaluateFast('\\tan(90)', 'DEG')).toBeNull();

    expect(evaluateFast('\\cot(45)', 'DEG')?.finalAnswerPlain).toBe('1');
    expect(evaluateFast('\\sec(60)', 'DEG')?.finalAnswerPlain).toBe('2');
    expect(evaluateFast('\\csc(30)', 'DEG')?.finalAnswerPlain).toBe('2');
  });

  it('evaluates log10, custom-base logs, implicit multiplication, and nested abs accurately', () => {
    expect(evaluateFast('\\log(100)', 'DEG')?.finalAnswerPlain).toBe('2');
    expect(evaluateFast('log(100)', 'DEG')?.finalAnswerPlain).toBe('2');
    expect(evaluateFast('\\log_{2}(8) + |-5|', 'RAD')?.finalAnswerPlain).toBe('8');
    expect(evaluateFast('\\log_2(8)', 'DEG')?.finalAnswerPlain).toBe('3');
    expect(evaluateFast('\\log_{2} 8', 'DEG')?.finalAnswerPlain).toBe('3');
    expect(evaluateFast('2\\sin(30)', 'DEG')?.finalAnswerPlain).toBe('1');
    expect(evaluateFast('3\\sqrt{4}', 'DEG')?.finalAnswerPlain).toBe('6');
    expect(Number(evaluateFast('2\\pi', 'RAD')?.finalAnswerPlain)).toBeCloseTo(2 * Math.PI, 6);
    expect(evaluateFast('|1 - |-5||', 'DEG')?.finalAnswerPlain).toBe('4');
    expect(evaluateFast('|-2||-3|', 'DEG')?.finalAnswerPlain).toBe('6');
  });

  it('never formats small nonzero numbers as 0 or \\frac{0}{1}', () => {
    const e11 = evaluateFast('10^{-11}', 'DEG');
    expect(e11).not.toBeNull();
    expect(e11?.finalAnswerPlain).not.toBe('0');
    expect(e11?.finalAnswerLatex).not.toBe('\\frac{0}{1}');
    expect(e11?.finalAnswerLatex).toBe('10^{-11}');

    const e13 = evaluateFast('10^{-13}', 'DEG');
    expect(e13).not.toBeNull();
    expect(e13?.finalAnswerPlain).not.toBe('0');
    expect(e13?.finalAnswerLatex).toBe('10^{-13}');
  });

  it('returns null for symbolic equations and \\pm without throwing', () => {
    expect(evaluateFast('x^2 - 5x + 6 = 0', 'DEG')).toBeNull();
    expect(evaluateFast('5 \\pm 3', 'DEG')).toBeNull();
    expect(evaluateFast('\\pm 5', 'DEG')).toBeNull();
  });

  it('handles MathLive operators, unbraced fractions/roots, and nested mixed fractions', () => {
    const divRes = evaluateFast('7851\\div59', 'DEG');
    expect(divRes?.ok).toBe(true);
    expect(Number(divRes?.finalAnswerPlain)).toBeCloseTo(7851 / 59, 6);

    expect(evaluateFast('3\\div4', 'DEG')?.finalAnswerLatex).toBe('\\frac{3}{4}');
    expect(evaluateFast('6\\times7', 'DEG')?.finalAnswerPlain).toBe('42');
    expect(evaluateFast('1\\:\\frac{2}{3} + \\frac{1}{3}', 'DEG')?.finalAnswerPlain).toBe('2');
    expect(evaluateFast('2\\:\\frac12', 'DEG')?.finalAnswerLatex).toBe('\\frac{5}{2}');
    expect(evaluateFast('-2\\:\\frac12', 'DEG')?.finalAnswerLatex).toBe('-\\frac{5}{2}');
    expect(evaluateFast('1\\:\\frac{\\sqrt{4}}{3}', 'DEG')?.finalAnswerLatex).toBe('\\frac{5}{3}');
    expect(evaluateFast('\\frac12 + \\frac13', 'DEG')?.finalAnswerLatex).toBe('\\frac{5}{6}');
    expect(evaluateFast('\\sqrt9', 'DEG')?.finalAnswerPlain).toBe('3');
    expect(evaluateFast('\\sqrt[3]{-8}', 'RAD')?.finalAnswerPlain).toBe('-2');
  });
});
