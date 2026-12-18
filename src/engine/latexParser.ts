import { AngleMode, ProblemDomain } from './types';

/**
 * Normalize MathLive-specific LaTeX wrappers and whitespace into canonical LaTeX.
 */
export function normalizeLatex(raw: string): string {
  let s = raw.trim();
  if (!s) return '';

  // Remove MathLive placeholder markers and thin spacing
  s = s.replace(/\\placeholder\{[^}]*\}/g, '');
  // Convert mixed fractions like 1\:\frac{2}{3} into (1+\frac{2}{3}) before stripping \:
  s = s.replace(/(\d+)\s*\\:\s*\\d?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '(($1)+\\frac{$2}{$3})');
  s = s.replace(/\\[,;:!]/g, ' ');
  s = s.replace(/\\left\s*/g, '');
  s = s.replace(/\\right\s*/g, '');
  s = s.replace(/\\differentialD/g, 'd');
  s = s.replace(/\\mathrm\{d\}/g, 'd');
  s = s.replace(/\\operatorname\{([^}]+)\}/g, '\\$1');
  s = s.replace(/\\exponentialE/g, 'e');
  s = s.replace(/\\imaginaryI/g, 'i');
  s = s.replace(/\u2212/g, '-'); // unicode minus
  s = s.replace(/\u00d7/g, '\\times ');
  s = s.replace(/\u00f7/g, '\\div ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

/**
 * Classify a LaTeX expression into one of the 6 core domains for UI badges & fast checks.
 */
export function classifyLatexInput(rawLatex: string): ProblemDomain {
  const s = normalizeLatex(rawLatex);
  if (!s) return 'arithmetic';

  if (
    /\\begin\{(pmatrix|bmatrix|vmatrix|matrix)\}/.test(s) ||
    /\\det(?![a-zA-Z])/.test(s) ||
    /\\vec(?![a-zA-Z])/.test(s) ||
    /\^\{\s*(-1|T|\\top)\s*\}/.test(s)
  ) {
    return 'matrix_vector';
  }

  if (
    /\\int(?![a-zA-Z])/.test(s) ||
    /\\lim(?![a-zA-Z])/.test(s) ||
    /\\sum(?![a-zA-Z])/.test(s) ||
    /\\frac\s*\{\s*d(\^[0-9]+)?\s*\}\s*\{\s*d[a-zA-Z]/.test(s) ||
    /\\partial/.test(s)
  ) {
    return 'calculus';
  }

  if (
    /\\(sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|ln|log)(?![a-zA-Z])/.test(s) ||
    /\b(sin|cos|tan|arcsin|arccos|arctan|ln|log)\s*\(/.test(s)
  ) {
    return 'trig_log';
  }

  const hasEqualsOrIneq = /(=|<|>|\\le|\\ge|\\neq|;|\\begin\{cases\})/.test(s);
  const strippedCmds = s.replace(/\\[a-zA-Z]+/g, ' ');
  const hasVarXOrY = /\b[xyzt]\b|[xy]/.test(strippedCmds);

  if (hasEqualsOrIneq) {
    if (/^\s*y\s*=/.test(s) && /\bx\b|[0-9]x|x\^|x/.test(strippedCmds.replace(/y/g, ''))) {
      return 'graphing';
    }
    return 'algebra';
  }

  if (hasVarXOrY) {
    return 'algebra';
  }

  return 'arithmetic';
}

function findMatchingBrace(str: string, openIdx: number): number {
  if (str[openIdx] !== '{') return -1;
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function replaceLatexCommandWithTwoArgs(
  input: string,
  cmd: string,
  formatter: (a: string, b: string) => string,
): string {
  let s = input;
  let safety = 0;
  while (safety++ < 64) {
    const idx = s.indexOf(cmd);
    if (idx === -1) break;
    let cursor = idx + cmd.length;
    while (cursor < s.length && s[cursor] === ' ') cursor++;
    if (s[cursor] !== '{') break;
    const endA = findMatchingBrace(s, cursor);
    if (endA === -1) break;
    const argA = s.slice(cursor + 1, endA);

    cursor = endA + 1;
    while (cursor < s.length && s[cursor] === ' ') cursor++;
    if (s[cursor] !== '{') break;
    const endB = findMatchingBrace(s, cursor);
    if (endB === -1) break;
    const argB = s.slice(cursor + 1, endB);

    s = s.slice(0, idx) + formatter(argA, argB) + s.slice(endB + 1);
  }
  return s;
}

function replaceSqrt(input: string): string {
  let s = input;
  let safety = 0;
  while (safety++ < 64) {
    const idx = s.indexOf('\\sqrt');
    if (idx === -1) break;
    let cursor = idx + 5;
    while (cursor < s.length && s[cursor] === ' ') cursor++;

    let rootOrder = '';
    if (s[cursor] === '[') {
      const closeBracket = s.indexOf(']', cursor);
      if (closeBracket === -1) break;
      rootOrder = s.slice(cursor + 1, closeBracket).trim();
      cursor = closeBracket + 1;
      while (cursor < s.length && s[cursor] === ' ') cursor++;
    }

    if (s[cursor] !== '{') break;
    const endArg = findMatchingBrace(s, cursor);
    if (endArg === -1) break;
    const inner = s.slice(cursor + 1, endArg);

    const replacement = rootOrder ? `nthRoot((${inner}), (${rootOrder}))` : `sqrt(${inner})`;
    s = s.slice(0, idx) + replacement + s.slice(endArg + 1);
  }
  return s;
}

function replaceAbsBars(input: string): string {
  // Replace |expr| pairs with abs(expr)
  let s = input;
  let safety = 0;
  while (safety++ < 32) {
    const first = s.indexOf('|');
    if (first === -1) break;
    const second = s.indexOf('|', first + 1);
    if (second === -1) return input; // unmatched
    const inner = s.slice(first + 1, second);
    s = s.slice(0, first) + `abs(${inner})` + s.slice(second + 1);
  }
  return s;
}

function replaceLogBase(input: string): string {
  let s = input;
  let safety = 0;
  while (safety++ < 32) {
    const match = /\\log_\{/.exec(s);
    if (!match) break;
    const braceStart = match.index + 5;
    const braceEnd = findMatchingBrace(s, braceStart);
    if (braceEnd === -1) break;
    const base = s.slice(braceStart + 1, braceEnd);
    let cursor = braceEnd + 1;
    while (cursor < s.length && s[cursor] === ' ') cursor++;
    if (s[cursor] === '(') {
      let depth = 0;
      let closeParen = -1;
      for (let i = cursor; i < s.length; i++) {
        if (s[i] === '(') depth++;
        else if (s[i] === ')') {
          depth--;
          if (depth === 0) {
            closeParen = i;
            break;
          }
        }
      }
      if (closeParen === -1) break;
      const arg = s.slice(cursor + 1, closeParen);
      s = s.slice(0, match.index) + `log((${arg}), (${base}))` + s.slice(closeParen + 1);
    } else if (s[cursor] === '{') {
      const argEnd = findMatchingBrace(s, cursor);
      if (argEnd === -1) break;
      const arg = s.slice(cursor + 1, argEnd);
      s = s.slice(0, match.index) + `log((${arg}), (${base}))` + s.slice(argEnd + 1);
    } else {
      break;
    }
  }
  return s;
}

/**
 * Convert pure numeric/constant LaTeX into a mathjs-compatible expression string.
 * Returns null for symbolic expressions, equations, calculus, matrices, or incomplete syntax.
 */
export function latexToMathJs(rawLatex: string, angleMode: AngleMode): string | null {
  const norm = normalizeLatex(rawLatex);
  if (!norm) return null;

  // Reject anything symbolic, relational, calculus, or matrix
  if (
    /(=|<|>|\\le|\\ge|\\neq|;|\\begin\{|\\int|\\lim|\\sum|\\det|\\vec)/.test(norm) ||
    /\\frac\s*\{\s*d/.test(norm)
  ) {
    return null;
  }

  let s = norm;

  // Replace \frac{a}{b} (supports nested via loop)
  s = replaceLatexCommandWithTwoArgs(s, '\\frac', (a, b) => `((${a})/(${b}))`);
  s = replaceLatexCommandWithTwoArgs(s, '\\dfrac', (a, b) => `((${a})/(${b}))`);
  s = replaceSqrt(s);
  s = replaceLogBase(s);

  // Inverse trig written as \sin^{-1} etc.
  s = s.replace(/\\(sin|cos|tan)\^\{-1\}/g, (_, fn) => `a${fn}`);
  s = s.replace(/\\arcsin(?![a-zA-Z])/g, 'asin');
  s = s.replace(/\\arccos(?![a-zA-Z])/g, 'acos');
  s = s.replace(/\\arctan(?![a-zA-Z])/g, 'atan');

  // Trig functions (respect DEG vs RAD via custom wrapper names in mathjs scope)
  if (angleMode === 'DEG') {
    s = s.replace(/\\(sin|cos|tan)(?![a-zA-Z])/g, (_, fn) => `${fn}Deg`);
    s = s.replace(/\b(asin|acos|atan)(?![a-zA-Z])/g, (_, fn) => `${fn}Deg`);
  } else {
    s = s.replace(/\\(sin|cos|tan)(?![a-zA-Z])/g, '$1');
  }

  s = s.replace(/\\ln(?![a-zA-Z])/g, 'ln');
  s = s.replace(/\\log(?![a-zA-Z])/g, 'log10');
  s = s.replace(/\\pi(?![a-zA-Z])/g, 'pi');
  s = s.replace(/\\cdot(?![a-zA-Z])/g, '*');
  s = s.replace(/\\times(?![a-zA-Z])/g, '*');
  s = s.replace(/\\div(?![a-zA-Z])/g, '/');
  s = s.replace(/\\pm(?![a-zA-Z])/g, '');
  s = s.replace(/(\d+(?:\.\d+)?)\\?%/g, '($1/100)');

  // Replace remaining braces in exponents/grouping e.g. 2^{3+1} -> 2^(3+1)
  s = s.replace(/\^\{([^{}]+)\}/g, '^($1)');
  // Handle nested braces if any remain
  s = s.replace(/\{/g, '(').replace(/\}/g, ')');
  s = replaceAbsBars(s);

  // If any unknown backslash command or free variable letters remain, bail to SymPy tier
  if (s.includes('\\')) return null;

  const withoutKnownNames = s
    .replace(/\b(sinDeg|cosDeg|tanDeg|asinDeg|acosDeg|atanDeg|asin|acos|atan|sin|cos|tan|sqrt|nthRoot|abs|log10|log|ln|pi|e)\b/g, '');
  if (/[a-zA-Z]/.test(withoutKnownNames)) {
    return null;
  }

  // Insert implicit multiplication: "2pi" -> "2*pi", "2(" -> "2*(", ")(" -> ")*(", ")2" -> ")*2"
  s = s.replace(/(\d)\s*(pi|e|sinDeg|cosDeg|tanDeg|asinDeg|acosDeg|atanDeg|asin|acos|atan|sin|cos|tan|sqrt|nthRoot|abs|log10|log|ln|\()/g, '$1*$2');
  s = s.replace(/\)\s*(\()/g, ')*$1');
  s = s.replace(/\)\s*(\d|pi|e)/g, ')*$1');
  s = s.replace(/\b(pi|e)\s*(\()/g, '$1*$2');
  s = s.replace(/\b(pi|e)\s+(\d)/g, '$1*$2');

  return s.trim();
}
