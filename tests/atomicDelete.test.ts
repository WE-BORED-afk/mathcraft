import { describe, expect, it } from 'vitest';
import { findAtomicDeleteSpan, isAtomicUnitLatex } from '../src/engine/atomicDelete';

function makeMockField(tokens: string[], caretIndex: number) {
  const getSlice = (start: number, end: number) => tokens.slice(start, end).join('');
  return { getSlice, pos: caretIndex, lastOffset: tokens.length };
}

describe('atomicDelete', () => {
  it('recognizes calculus operators and differentials in after mode', () => {
    expect(isAtomicUnitLatex('\\,dx', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\,dt', 'after')).toBe(true);
    expect(isAtomicUnitLatex('dx', 'after', ' ')).toBe(true);
    expect(isAtomicUnitLatex('dx', 'after', 'a')).toBe(false);

    expect(isAtomicUnitLatex('\\lim_{x \\to 0}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\lim_{x \\to 0^{+}}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\lim_{x \\to 0^{-}}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\lim_{x \\to \\infty}', 'after')).toBe(true);

    expect(isAtomicUnitLatex('\\frac{d}{dx}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\frac{d^2}{dx^2}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\frac{d}{dx}\\left(\\placeholder{}\\right)', 'after')).toBe(true);

    expect(isAtomicUnitLatex('\\int', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\int_{0}^{2}', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\int \\placeholder{} \\,dx', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\int_{}^{} \\placeholder{} \\,dx', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\sum_{n=1}^{10}', 'after')).toBe(true);
  });

  it('recognizes trig, log, exp, f(x), and empty matrices', () => {
    expect(isAtomicUnitLatex('\\sin', 'after')).toBe(true);
    expect(isAtomicUnitLatex('\\sin(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\operatorname{arsinh}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\log_{2}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\log_{\\placeholder{}}(\\placeholder{})', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\ln()', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\exp()', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('f(x)', 'after')).toBe(true);
    expect(
      isAtomicUnitLatex('\\det\\begin{pmatrix} \\placeholder{} & \\placeholder{} \\\\ \\placeholder{} & \\placeholder{} \\end{pmatrix}', 'enclosing'),
    ).toBe(true);
  });

  it('deletes enclosing empty templates while preserving prefix', () => {
    // 2 + \frac{d}{dx}\left(\placeholder{}\right) with caret inside parens
    const tokens = ['2', '+', '\\frac{d}{dx}', '\\left(', '\\placeholder{}', '\\right)'];
    const { getSlice, pos, lastOffset } = makeMockField(tokens, 5);
    const span = findAtomicDeleteSpan(getSlice, pos, lastOffset);
    expect(span).toEqual([2, 6]);
    expect(getSlice(0, span![0]) + getSlice(span![1], lastOffset)).toBe('2+');
  });

  it('deletes preset limit targets atomically when enclosing or after', () => {
    const tokens = ['\\lim_', '{', 'x', '\\to', '0^{+}', '}', '\\placeholder{}'];
    const { getSlice, pos, lastOffset } = makeMockField(tokens, 6);
    const span = findAtomicDeleteSpan(getSlice, pos, lastOffset);
    expect(span).toEqual([0, 7]);
  });

  it('does NOT atomically delete custom user operands (non-destructive guard)', () => {
    // 2 + \sin(30|) -> caret after 30 inside parens
    const sinField = makeMockField(['2', '+', '\\sin', '(', '3', '0', ')'], 6);
    expect(findAtomicDeleteSpan(sinField.getSlice, sinField.pos, sinField.lastOffset)).toBeNull();

    // \frac{d}{dx}(x^3|) -> caret after 3 inside parens
    const derivField = makeMockField(['\\frac{d}{dx}', '(', 'x', '^3', ')'], 4);
    expect(findAtomicDeleteSpan(derivField.getSlice, derivField.pos, derivField.lastOffset)).toBeNull();

    // \lim_{x \to 5|} -> caret after 5 inside subscript
    const limTyped = makeMockField(['\\lim_', '{', 'x', '\\to', '5', '}'], 5);
    expect(findAtomicDeleteSpan(limTyped.getSlice, limTyped.pos, limTyped.lastOffset)).toBeNull();

    // Once 5 is deleted: \lim_{x \to |} -> deletes entire \lim
    const limEmpty = makeMockField(['\\lim_', '{', 'x', '\\to', '}'], 4);
    expect(findAtomicDeleteSpan(limEmpty.getSlice, limEmpty.pos, limEmpty.lastOffset)).toEqual([0, 5]);
  });

  it('deletes lim_{□->□}(□) and empty cases blocks atomically', () => {
    expect(isAtomicUnitLatex('\\lim_{\\placeholder{}\\to\\placeholder{}}\\left(\\placeholder{}\\right)', 'enclosing')).toBe(true);
    expect(isAtomicUnitLatex('\\begin{cases}\\placeholder{}\\\\\\placeholder{}\\end{cases}', 'enclosing')).toBe(true);
  });
});
