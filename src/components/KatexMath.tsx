import katex from 'katex';
import { useMemo } from 'react';

interface KatexMathProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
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
