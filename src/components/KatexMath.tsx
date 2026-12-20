import katex from 'katex';
import { useMemo } from 'react';

interface KatexMathProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

/**
 * Returns true if an answer LaTeX string represents a plain value/expression
 * that should be prefixed with "= " (as opposed to an equation, inequality,
 * set membership, or Thai text statement).
 */
export function shouldPrefixEquals(latex: string): boolean {
  const s = latex.trim();
  if (!s) return false;
  if (/^\\text\s*\{/.test(s)) return false;
  // Strip subscript groups like _{i=1} so summation/limit indices aren't treated as top-level '='
  const withoutSubscripts = s.replace(/_\{[^{}]*\}/g, '');
  if (
    /[=<>]/.test(withoutSubscripts) ||
    /\\(le|leq|ge|geq|neq|ne|in|notin|approx|equiv|subset|subseteq|implies|iff)(?![a-zA-Z])/.test(
      withoutSubscripts,
    )
  ) {
    return false;
  }
  return true;
}

export function KatexMath({ latex, displayMode = false, className = '' }: KatexMathProps) {
  const html = useMemo(() => {
    if (!latex) return '';
    try {
      return katex.renderToString(latex, {
        displayMode,
        throwOnError: false,
        strict: false,
        trust: false,
      });
    } catch {
      return '';
    }
  }, [latex, displayMode]);

  if (!html) {
    return <span className={`font-mono text-sm ${className}`}>{latex}</span>;
  }

  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
