import { describe, expect, it } from 'vitest';
import { classifyLatexInput, latexToMathJs, normalizeLatex } from '../src/engine/latexParser';

describe('latexParser', () => {
  it('normalizes MathLive quirks cleanly', () => {
    expect(normalizeLatex('\\left(\\frac{1}{2}\\right)\\cdot x')).toBe('(\\frac{1}{2})\\cdot x');
    expect(normalizeLatex('2\\times 3 \\placeholder{}')).toBe('2\\times 3');
    expect(normalizeLatex('\\left\\{\\begin{cases} x+y=5 \\\\ x-y=1 \\end{cases}\\right.')).toBe(
      '\\begin{cases} x+y=5 \\\\ x-y=1 \\end{cases}',
    );
    expect(normalizeLatex('\\text{2+3}')).toBe('2+3');
  });

  it('normalizes braced, nested, and unbraced mixed fractions', () => {
    expect(normalizeLatex('1\\:\\frac{2}{3}')).toBe('((1)+\\frac{2}{3})');
    expect(normalizeLatex('2\\:\\frac12')).toBe('((2)+\\frac{1}{2})');
    expect(normalizeLatex('-2\\:\\frac12')).toBe('-((2)+\\frac{1}{2})');
    expect(normalizeLatex('1\\:\\frac{\\sqrt{4}}{3}')).toBe('((1)+\\frac{\\sqrt{4}}{3})');
  });

  it('classifies all 6 math domains accurately without false positives', () => {
    expect(classifyLatexInput('\\frac{3}{4} + 5')).toBe('arithmetic');
    expect(classifyLatexInput('2^{-1}')).toBe('arithmetic');
    expect(classifyLatexInput('x^{-1}')).toBe('algebra');
    expect(classifyLatexInput('x^2 - 5x + 6 = 0')).toBe('algebra');
    expect(classifyLatexInput('\\sin(30) + \\log_{2}(8)')).toBe('trig_log');
    expect(classifyLatexInput('\\sin^{-1}(0.5)')).toBe('trig_log');
    expect(classifyLatexInput('\\sinh(0)')).toBe('trig_log');
    expect(classifyLatexInput('\\operatorname{arsinh}(1)')).toBe('trig_log');
    expect(classifyLatexInput('\\exp(2)')).toBe('trig_log');
    expect(classifyLatexInput('\\frac{d}{dx}(x^3)')).toBe('calculus');
    expect(classifyLatexInput('\\int_{0}^{2} x^2 dx')).toBe('calculus');
    expect(classifyLatexInput('\\lim_{x \\to 0} \\frac{\\sin(x)}{x}')).toBe('calculus');
    expect(classifyLatexInput('\\prod_{i=1}^{5} i')).toBe('calculus');
    expect(classifyLatexInput('y = x^2 - 4')).toBe('graphing');
    expect(classifyLatexInput('f(x) = x^2 - 4')).toBe('graphing');
    expect(classifyLatexInput('\\det\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}')).toBe(
      'matrix_vector',
    );
  });

  it('converts pure numeric LaTeX to mathjs expression including implicit mul, log10, unbraced args, and nested abs', () => {
    expect(latexToMathJs('\\frac{3}{4} + \\sqrt{16}', 'DEG')).toBe('((3)/(4)) + sqrt(16)');
    expect(latexToMathJs('\\sin(30)', 'DEG')).toBe('sinDeg(30)');
    expect(latexToMathJs('\\sin(\\frac{\\pi}{6})', 'RAD')).toBe('sin(((pi)/(6)))');
    expect(latexToMathJs('\\log(100)', 'DEG')).toBe('logTen(100)');
    expect(latexToMathJs('log(100)', 'DEG')).toBe('logTen(100)');
    expect(latexToMathJs('sin(30)', 'DEG')).toBe('sinDeg(30)');
    expect(latexToMathJs('2\\pi', 'RAD')).toBe('2*pi');
    expect(latexToMathJs('2\\sin(30)', 'DEG')).toBe('2*sinDeg(30)');
    expect(latexToMathJs('3\\sqrt{4}', 'DEG')).toBe('3*sqrt(4)');
    expect(latexToMathJs('2e', 'RAD')).toBe('2*e');
    expect(latexToMathJs('\\frac12 + \\sqrt9', 'DEG')).toBe('((1)/(2)) + sqrt(9)');
    expect(latexToMathJs('\\log_2(8)', 'DEG')).toBe('logBase((8), (2))');
    expect(latexToMathJs('\\log_{2} 8', 'DEG')).toBe('logBase((8), (2))');
    expect(latexToMathJs('|1 - |-5||', 'DEG')).toBe('abs(1 - abs(-5))');
    expect(latexToMathJs('|-2||-3|', 'DEG')).toBe('abs(-2)*abs(-3)');
  });

  it('returns null for symbolic, equation, calculus, matrix, and unsupported \\pm inputs', () => {
    expect(latexToMathJs('x^2 - 5x + 6 = 0', 'DEG')).toBeNull();
    expect(latexToMathJs('\\frac{d}{dx}(x^2)', 'RAD')).toBeNull();
    expect(latexToMathJs('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}', 'RAD')).toBeNull();
    expect(latexToMathJs('5 \\pm 3', 'DEG')).toBeNull();
    expect(latexToMathJs('\\pm 5', 'DEG')).toBeNull();
  });

  it('unwraps MathLive \\operatorname{\\mathrm{...}} while preserving \\operatorname{...} for KaTeX', () => {
    const funcs = [
      'arccot',
      'arcsec',
      'arccsc',
      'coth',
      'sech',
      'csch',
      'arsinh',
      'arcosh',
      'artanh',
      'arcoth',
      'arsech',
      'arcsch',
    ];
    for (const fn of funcs) {
      expect(normalizeLatex(`\\operatorname{\\mathrm{${fn}}}(1)`)).toBe(`\\operatorname{${fn}}(1)`);
      expect(classifyLatexInput(`\\operatorname{\\mathrm{${fn}}}(1)`)).toBe('trig_log');
      expect(latexToMathJs(`\\operatorname{\\mathrm{${fn}}}(1)`, 'DEG')).not.toBeNull();
    }
  });

  it('normalizes unbraced \\binom and converts \\binom, trig powers, paren percent, brackets, and bare log/ln', () => {
    expect(normalizeLatex('\\binom42')).toBe('\\binom{4}{2}');
    expect(normalizeLatex('\\binom{10}3')).toBe('\\binom{10}{3}');
    expect(normalizeLatex('\\binom4{10}')).toBe('\\binom{4}{10}');
    expect(latexToMathJs('\\binom42', 'DEG')).toBe('binom((4), (2))');
    expect(latexToMathJs('\\sin^{2}(30) + \\cos^{2}(30)', 'DEG')).toBe(
      '((sinDeg(30))^(2)) + ((cosDeg(30))^(2))',
    );
    expect(latexToMathJs('(10+20)\\%', 'DEG')).toBe('((10+20)/100)');
    expect(latexToMathJs('[2+3] \\times 4', 'DEG')).toBe('(2+3) * 4');
    expect(latexToMathJs('\\log 100', 'DEG')).toBe('logTen(100)');
    expect(latexToMathJs('\\ln e', 'RAD')).toBe('ln(e)');
  });
});
