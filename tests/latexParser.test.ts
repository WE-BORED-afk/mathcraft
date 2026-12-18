import { describe, expect, it } from 'vitest';
import { classifyLatexInput, latexToMathJs, normalizeLatex } from '../src/engine/latexParser';

describe('latexParser', () => {
  it('normalizes MathLive quirks cleanly', () => {
    expect(normalizeLatex('\\left(\\frac{1}{2}\\right)\\cdot x')).toBe('(\\frac{1}{2})\\cdot x');
    expect(normalizeLatex('2\\times 3 \\placeholder{}')).toBe('2\\times 3');
  });

  it('classifies all 6 math domains', () => {
    expect(classifyLatexInput('\\frac{3}{4} + 5')).toBe('arithmetic');
    expect(classifyLatexInput('x^2 - 5x + 6 = 0')).toBe('algebra');
    expect(classifyLatexInput('\\sin(30) + \\log_{2}(8)')).toBe('trig_log');
    expect(classifyLatexInput('\\frac{d}{dx}(x^3)')).toBe('calculus');
    expect(classifyLatexInput('\\int_{0}^{2} x^2 dx')).toBe('calculus');
    expect(classifyLatexInput('\\lim_{x \\to 0} \\frac{\\sin(x)}{x}')).toBe('calculus');
    expect(classifyLatexInput('y = x^2 - 4')).toBe('graphing');
    expect(classifyLatexInput('\\det\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}')).toBe('matrix_vector');
  });

  it('converts pure numeric LaTeX to mathjs expression', () => {
    expect(latexToMathJs('\\frac{3}{4} + \\sqrt{16}', 'DEG')).toBe('((3)/(4)) + sqrt(16)');
    expect(latexToMathJs('\\sin(30)', 'DEG')).toBe('sinDeg(30)');
    expect(latexToMathJs('\\sin(\\frac{\\pi}{6})', 'RAD')).toBe('sin(((pi)/(6)))');
  });

  it('returns null for symbolic, equation, calculus, and matrix inputs', () => {
    expect(latexToMathJs('x^2 - 5x + 6 = 0', 'DEG')).toBeNull();
    expect(latexToMathJs('\\frac{d}{dx}(x^2)', 'RAD')).toBeNull();
    expect(latexToMathJs('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}', 'RAD')).toBeNull();
  });
});
