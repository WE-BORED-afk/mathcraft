import { AngleMode, ProblemDomain } from './types';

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

/**
 * Read a single LaTeX argument starting at `cursor`:
 * - `{...}` (brace-balanced)
 * - `\command` (e.g. `\pi`)
 * - single non-delimiter atom (e.g. `1`, `2`, `x`) for MathLive's unbraced `\frac12` / `\sqrt9` / `\log_2`
 */
function readLatexArg(
  str: string,
  startCursor: number,
): { arg: string; nextCursor: number } | null {
  let cursor = startCursor;
  while (cursor < str.length && str[cursor] === ' ') cursor++;
  if (cursor >= str.length) return null;

  if (str[cursor] === '{') {
    const end = findMatchingBrace(str, cursor);
    if (end === -1) return null;
    return { arg: str.slice(cursor + 1, end), nextCursor: end + 1 };
  }

  if (str[cursor] === '\\') {
    let j = cursor + 1;
    while (j < str.length && /[a-zA-Z]/.test(str[j])) j++;
    if (j === cursor + 1) return null;
    return { arg: str.slice(cursor, j), nextCursor: j };
  }

  if (str[cursor] === '}' || str[cursor] === ')' || str[cursor] === ']') {
    return null;
  }

  return { arg: str[cursor], nextCursor: cursor + 1 };
}

/**
 * Replace mixed fractions like `1\:\frac{2}{3}`, `2\:\frac12`, or `1\:\frac{\sqrt{4}}{3}`
 * with `((1)+\frac{2}{3})` before thin spaces `\:` are stripped.
 */
function replaceMixedFractions(input: string): string {
  const re = /(\d+)\s*\\:\s*\\(?:d|t)?frac(?![a-zA-Z])/g;
  let out = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(input)) !== null) {
    const matchStart = match.index;
    if (matchStart < lastIdx) continue;
    const whole = match[1];
    const afterCmd = matchStart + match[0].length;
    const argA = readLatexArg(input, afterCmd);
    if (!argA) continue;
    const argB = readLatexArg(input, argA.nextCursor);
    if (!argB) continue;

    out += input.slice(lastIdx, matchStart);
    out += `((${whole})+\\frac{${argA.arg}}{${argB.arg}})`;
    lastIdx = argB.nextCursor;
    re.lastIndex = lastIdx;
  }

  if (lastIdx === 0) return input;
  return out + input.slice(lastIdx);
}

/**
 * Normalize unbraced `\binom` arguments (e.g. MathLive's `\binom42`, `\binom{10}3`, `\binom4{10}`)
 * into canonical `\binom{n}{k}` form. Kept strictly aligned with `normalize_binom_args` in `solver.py`.
 */
function normalizeBinomArgs(input: string): string {
  const re = /\\binom(?![a-zA-Z])/g;
  let out = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(input)) !== null) {
    const matchStart = match.index;
    if (matchStart < lastIdx) continue;
    const afterCmd = matchStart + match[0].length;
    const argA = readLatexArg(input, afterCmd);
    if (!argA) continue;
    const argB = readLatexArg(input, argA.nextCursor);
    if (!argB) continue;

    out += input.slice(lastIdx, matchStart);
    out += `\\binom{${normalizeBinomArgs(argA.arg)}}{${normalizeBinomArgs(argB.arg)}}`;
    lastIdx = argB.nextCursor;
    re.lastIndex = lastIdx;
  }

  if (lastIdx === 0) return input;
  return out + input.slice(lastIdx);
}

/**
 * Normalize MathLive-specific LaTeX wrappers and whitespace into canonical LaTeX.
 * Kept strictly aligned with `normalize_latex` in `solver.py`.
 */
export function normalizeLatex(raw: string): string {
  let s = raw.trim();
  if (!s) return '';

  // Remove MathLive placeholder markers
  s = s.replace(/\\placeholder\{[^}]*\}/g, '');
  // Unwrap \left\{\begin{cases}...\end{cases}\right. BEFORE stripping \left/\right
  s = s.replace(
    /\\left\s*\\\{\s*\\begin\{cases\}([\s\S]*?)\\end\{cases\}\s*\\right\s*\./g,
    '\\begin{cases}$1\\end{cases}',
  );
  // Convert mixed fractions (both braced/nested and unbraced MathLive output like 2\:\frac12)
  s = replaceMixedFractions(s);
  // Normalize unbraced \binom42 -> \binom{4}{2}
  s = normalizeBinomArgs(s);
  s = s.replace(/\\[,;:!]/g, ' ');
  s = s.replace(/\\left\s*/g, '');
  s = s.replace(/\\right\s*/g, '');
  s = s.replace(/\\differentialD/g, 'd');
  s = s.replace(/\\mathrm\{d\}/g, 'd');
  // Unwrap MathLive 0.111.4 \operatorname{\mathrm{arccot}} -> \operatorname{arccot}
  // Keep \operatorname{...} intact so KaTeX renders all 12 trig/hyperbolic functions cleanly
  s = s.replace(/\\operatorname\{\s*\\(?:mathrm|text|rm)\{([^}]+)\}\s*\}/g, '\\operatorname{$1}');
  s = s.replace(/\\text\{([^}]*)\}/g, '$1');
  s = s.replace(/\\exponentialE/g, 'e');
  s = s.replace(/\\imaginaryI/g, 'i');
  s = s.replace(/\u2212/g, '-'); // unicode minus
  s = s.replace(/\u00d7/g, '\\times ');
  s = s.replace(/\u00f7/g, '\\div ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

const TRIG_LOG_FUNCS =
  'sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|arccot|arcsec|arccsc|asin|acos|atan|acot|asec|acsc|sinh|cosh|tanh|coth|sech|csch|arsinh|arcosh|artanh|arcoth|arsech|arcsch|asinh|acosh|atanh|acoth|asech|acsch|ln|log|exp';
const TRIG_LOG_CMD_RE = new RegExp(`\\\\(${TRIG_LOG_FUNCS})(?![a-zA-Z])`);
const TRIG_LOG_OP_RE = new RegExp(`\\\\operatorname\\{\\s*(${TRIG_LOG_FUNCS})\\s*\\}`);
const TRIG_LOG_PLAIN_RE = new RegExp(`\\b(${TRIG_LOG_FUNCS})\\s*\\(`);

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
    /\^\{\s*(T|\\top)\s*\}/.test(s)
  ) {
    return 'matrix_vector';
  }

  if (
    /\\int(?![a-zA-Z])/.test(s) ||
    /\\lim(?![a-zA-Z])/.test(s) ||
    /\\sum(?![a-zA-Z])/.test(s) ||
    /\\prod(?![a-zA-Z])/.test(s) ||
    /\\frac\s*\{\s*d(\^[0-9]+|\^\{[0-9]+\})?\s*\}\s*\{\s*d[a-zA-Z]/.test(s) ||
    /\\partial/.test(s)
  ) {
    return 'calculus';
  }

  const hasEqualsOrIneq = /(=|<|>|\\le|\\ge|\\neq|;|\\begin\{cases\})/.test(s);
  const strippedCmds = s.replace(/\\operatorname\{[^}]*\}/g, ' ').replace(/\\[a-zA-Z]+/g, ' ');

  if (hasEqualsOrIneq) {
    if (
      /^\s*(y|[fghPQ]\s*\(\s*x\s*\))\s*=/.test(s) &&
      !/[<>]|\\le|\\ge|\\neq|;|\\begin\{cases\}/.test(s) &&
      /\bx\b|[0-9]x|x\^|x/.test(strippedCmds.replace(/^\s*(y|[fghPQ]\s*\(\s*x\s*\))\s*=/, ''))
    ) {
      return 'graphing';
    }
    return 'algebra';
  }

  if (TRIG_LOG_CMD_RE.test(s) || TRIG_LOG_OP_RE.test(s) || TRIG_LOG_PLAIN_RE.test(s)) {
    return 'trig_log';
  }

  const hasVarXOrY = /\b[xyzt]\b|[xy]/.test(strippedCmds);
  if (hasVarXOrY) {
    return 'algebra';
  }

  return 'arithmetic';
}

function replaceLatexCommandWithTwoArgs(
  input: string,
  cmd: string,
  formatter: (a: string, b: string) => string,
): string {
  let s = input;
  let safety = 0;
  let searchFrom = 0;
  while (safety++ < 64) {
    const idx = s.indexOf(cmd, searchFrom);
    if (idx === -1) break;
    const afterCmd = idx + cmd.length;
    // Ensure command boundary (e.g. \frac doesn't match \fracfoo)
    if (afterCmd < s.length && /[a-zA-Z]/.test(s[afterCmd])) {
      searchFrom = afterCmd;
      continue;
    }

    const argA = readLatexArg(s, afterCmd);
    if (!argA) break;
    const argB = readLatexArg(s, argA.nextCursor);
    if (!argB) break;

    s = s.slice(0, idx) + formatter(argA.arg, argB.arg) + s.slice(argB.nextCursor);
    searchFrom = 0;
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
    if (cursor < s.length && /[a-zA-Z]/.test(s[cursor])) break;
    while (cursor < s.length && s[cursor] === ' ') cursor++;

    let rootOrder = '';
    if (s[cursor] === '[') {
      const closeBracket = s.indexOf(']', cursor);
      if (closeBracket === -1) break;
      rootOrder = s.slice(cursor + 1, closeBracket).trim();
      cursor = closeBracket + 1;
      while (cursor < s.length && s[cursor] === ' ') cursor++;
    }

    const inner = readLatexArg(s, cursor);
    if (!inner) break;

    const replacement = rootOrder ? `nthRoot((${inner.arg}), (${rootOrder}))` : `sqrt(${inner.arg})`;
    s = s.slice(0, idx) + replacement + s.slice(inner.nextCursor);
  }
  return s;
}

/**
 * Replace potentially nested `|expr|` pairs with `abs(expr)`.
 * Returns `null` if bars are unbalanced.
 */
function replaceAbsBars(input: string): string | null {
  if (!input.includes('|')) return input;

  let out = '';
  let depth = 0;
  let lastSignificant = '';

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '|') {
      const isOpening =
        depth === 0 ||
        lastSignificant === '' ||
        lastSignificant === '|' ||
        '([{,+-*/^'.includes(lastSignificant);
      if (isOpening) {
        out += 'abs(';
        depth++;
        lastSignificant = '|';
      } else {
        out += ')';
        depth--;
        lastSignificant = ')';
      }
    } else {
      out += ch;
      if (ch !== ' ') {
        lastSignificant = ch;
      }
    }
  }

  return depth === 0 ? out : null;
}

function replaceLogBase(input: string): string {
  let s = input;
  let safety = 0;
  while (safety++ < 32) {
    const match = /\\log_/.exec(s);
    if (!match) break;

    const baseRes = readLatexArg(s, match.index + 5);
    if (!baseRes) break;

    let cursor = baseRes.nextCursor;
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
      s = s.slice(0, match.index) + `logBase((${arg}), (${baseRes.arg}))` + s.slice(closeParen + 1);
    } else if (s[cursor] === '{') {
      const argEnd = findMatchingBrace(s, cursor);
      if (argEnd === -1) break;
      const arg = s.slice(cursor + 1, argEnd);
      s = s.slice(0, match.index) + `logBase((${arg}), (${baseRes.arg}))` + s.slice(argEnd + 1);
    } else {
      // Unparenthesized numeric/constant argument e.g. \log_{2} 8 or \log_{2} 8^{3}
      const argMatch = /^(\d+(?:\.\d+)?|\\pi|e)(?:\^\{([^{}]+)\}|\^(\d+))?/.exec(s.slice(cursor));
      if (!argMatch) break;
      const argText = argMatch[0];
      s =
        s.slice(0, match.index) +
        `logBase((${argText}), (${baseRes.arg}))` +
        s.slice(cursor + argText.length);
    }
  }
  return s;
}

function replaceTrigPowers(input: string): string {
  let s = input;
  let safety = 0;
  let searchFrom = 0;
  const re = /(?<![a-zA-Z])(sinh|cosh|tanh|coth|sech|csch|sin|cos|tan|cot|sec|csc)\^/g;

  while (safety++ < 64) {
    re.lastIndex = searchFrom;
    const match = re.exec(s);
    if (!match) break;

    const fn = match[1];
    const afterCaret = match.index + match[0].length;
    const expRes = readLatexArg(s, afterCaret);
    if (!expRes) {
      searchFrom = afterCaret;
      continue;
    }

    let cursor = expRes.nextCursor;
    while (cursor < s.length && s[cursor] === ' ') cursor++;

    let arg = '';
    let endIdx = -1;
    if (s[cursor] === '(') {
      let depth = 0;
      for (let i = cursor; i < s.length; i++) {
        if (s[i] === '(') depth++;
        else if (s[i] === ')') {
          depth--;
          if (depth === 0) {
            arg = s.slice(cursor + 1, i);
            endIdx = i + 1;
            break;
          }
        }
      }
    } else if (s[cursor] === '{') {
      const closeBrace = findMatchingBrace(s, cursor);
      if (closeBrace !== -1) {
        arg = s.slice(cursor + 1, closeBrace);
        endIdx = closeBrace + 1;
      }
    } else {
      const atomMatch = /^(\d+(?:\.\d+)?|\\pi|pi|e)/.exec(s.slice(cursor));
      if (atomMatch) {
        arg = atomMatch[1];
        endIdx = cursor + atomMatch[0].length;
      }
    }

    if (endIdx === -1) {
      searchFrom = afterCaret;
      continue;
    }

    const replacement = `((${fn}(${arg}))^(${expRes.arg}))`;
    s = s.slice(0, match.index) + replacement + s.slice(endIdx);
    searchFrom = match.index + replacement.length;
  }

  return s;
}

function replacePercent(input: string): string {
  let s = input.replace(/(\d+(?:\.\d+)?)\\?%/g, '($1/100)');
  let safety = 0;
  while (safety++ < 64) {
    const match = /\)\\?%/.exec(s);
    if (!match) break;
    const closeIdx = match.index;
    let depth = 0;
    let openIdx = -1;
    for (let i = closeIdx; i >= 0; i--) {
      if (s[i] === ')') depth++;
      else if (s[i] === '(') {
        depth--;
        if (depth === 0) {
          openIdx = i;
          break;
        }
      }
    }
    if (openIdx === -1) break;
    const inner = s.slice(openIdx, closeIdx + 1);
    s = s.slice(0, openIdx) + `(${inner}/100)` + s.slice(closeIdx + match[0].length);
  }
  return s;
}

const KNOWN_MATH_NAMES = [
  'sinDeg',
  'cosDeg',
  'tanDeg',
  'cotDeg',
  'secDeg',
  'cscDeg',
  'asinDeg',
  'acosDeg',
  'atanDeg',
  'acotDeg',
  'asecDeg',
  'acscDeg',
  'tanRad',
  'cotRad',
  'secRad',
  'cscRad',
  'asin',
  'acos',
  'atan',
  'acot',
  'asec',
  'acsc',
  'asinh',
  'acosh',
  'atanh',
  'acoth',
  'asech',
  'acsch',
  'sinh',
  'cosh',
  'tanh',
  'coth',
  'sech',
  'csch',
  'sin',
  'cos',
  'tan',
  'sqrt',
  'nthRoot',
  'binom',
  'abs',
  'logBase',
  'logTen',
  'ln',
  'exp',
  'pi',
  'e',
];

const KNOWN_NAME_ALT = KNOWN_MATH_NAMES.join('|');
const KNOWN_NAME_WORD_RE = new RegExp(`\\b(${KNOWN_NAME_ALT})\\b`, 'g');
const DIGIT_IMPLICIT_MUL_RE = new RegExp(`(?<![a-zA-Z])(\\d)\\s*(${KNOWN_NAME_ALT}|\\()`, 'g');
const PAREN_IMPLICIT_MUL_RE = new RegExp(`\\)\\s*(\\(|\\d|${KNOWN_NAME_ALT})`, 'g');
const CONST_IMPLICIT_MUL_RE = new RegExp(`\\b(pi|e)\\s*(\\(|${KNOWN_NAME_ALT})`, 'g');
const FACT_IMPLICIT_MUL_RE = new RegExp(`!\\s*(\\(|\\d|${KNOWN_NAME_ALT})`, 'g');

/**
 * Convert pure numeric/constant LaTeX into a mathjs-compatible expression string.
 * Returns null for symbolic expressions, equations, calculus, matrices, or incomplete syntax.
 */
export function latexToMathJs(rawLatex: string, angleMode: AngleMode): string | null {
  const norm = normalizeLatex(rawLatex);
  if (!norm) return null;

  // Reject anything symbolic, relational, calculus, matrix, or \pm
  if (
    /(=|<|>|\\le|\\ge|\\neq|;|\\begin\{|\\int|\\lim|\\sum|\\prod|\\det|\\vec|\\pm|\\mp|\\partial)/.test(
      norm,
    ) ||
    /\\frac\s*\{\s*d/.test(norm)
  ) {
    return null;
  }

  let s = norm;

  // Unwrap \operatorname{NAME} -> \NAME internally for mathjs conversion
  s = s.replace(/\\operatorname\{\s*([a-zA-Z]+)\s*\}/g, '\\$1');

  // Replace \frac / \dfrac / \tfrac / \binom (supports nested and unbraced MathLive output)
  s = replaceLatexCommandWithTwoArgs(s, '\\frac', (a, b) => `((${a})/(${b}))`);
  s = replaceLatexCommandWithTwoArgs(s, '\\dfrac', (a, b) => `((${a})/(${b}))`);
  s = replaceLatexCommandWithTwoArgs(s, '\\tfrac', (a, b) => `((${a})/(${b}))`);
  s = replaceLatexCommandWithTwoArgs(s, '\\binom', (a, b) => `binom((${a}), (${b}))`);
  s = replaceSqrt(s);
  // Convert grouping square brackets [ ... ] to ( ... ) after \sqrt[...] has been processed
  s = s.replace(/\[/g, '(').replace(/\]/g, ')');
  s = replaceLogBase(s);

  // Degree marker ^{\circ} or ^\circ
  s = s.replace(/\^\{\s*\\circ\s*\}/g, angleMode === 'DEG' ? '' : '*(pi/180)');
  s = s.replace(/\^\\circ(?![a-zA-Z])/g, angleMode === 'DEG' ? '' : '*(pi/180)');

  // Inverse trig written as \sin^{-1} etc.
  s = s.replace(/\\(sin|cos|tan|csc|sec|cot)\^\{\s*-1\s*\}/g, (_, fn) => `a${fn}`);
  s = s.replace(/\\arc(sin|cos|tan|cot|sec|csc)(?![a-zA-Z])/g, 'a$1');
  s = s.replace(/\\ar(sinh|cosh|tanh|coth|sech|csch)(?![a-zA-Z])/g, 'a$1');

  // Strip backslashes on known function names so prefixed & unprefixed share one code path
  s = s.replace(
    /\\(asinh|acosh|atanh|acoth|asech|acsch|sinh|cosh|tanh|coth|sech|csch|asin|acos|atan|acot|asec|acsc|sin|cos|tan|cot|sec|csc|ln|log|exp)(?![a-zA-Z])/g,
    '$1',
  );

  // Rewrite trig/hyperbolic powers like sin^{2}(30) -> ((sin(30))^(2))
  s = replaceTrigPowers(s);

  // Map unprefixed arc* / ar* hyperbolic aliases too (use letter boundaries so "2arcsin(0.5)" matches)
  s = s.replace(/(?<![a-zA-Z])arc(sin|cos|tan|cot|sec|csc)(?![a-zA-Z])/g, 'a$1');
  s = s.replace(/(?<![a-zA-Z])ar(sinh|cosh|tanh|coth|sech|csch)(?![a-zA-Z])/g, 'a$1');

  // Map log (base 10) consistently for both \log and unprefixed log
  s = s.replace(/(?<![a-zA-Z])log(?![a-zA-Z])/g, 'logTen');

  // Trig functions (respect DEG vs RAD via custom wrapper names in mathjs scope)
  if (angleMode === 'DEG') {
    s = s.replace(/(?<![a-zA-Z])(sin|cos|tan|cot|sec|csc)(?![a-zA-Z])/g, '$1Deg');
    s = s.replace(/(?<![a-zA-Z])(asin|acos|atan|acot|asec|acsc)(?![a-zA-Z])/g, '$1Deg');
  } else {
    // Pole-guarded wrappers for tan/cot/sec/csc in RAD mode
    s = s.replace(/(?<![a-zA-Z])(tan|cot|sec|csc)(?![a-zA-Z])/g, '$1Rad');
  }

  s = s.replace(/\\pi(?![a-zA-Z])/g, 'pi');
  s = s.replace(/\\cdot(?![a-zA-Z])/g, '*');
  s = s.replace(/\\times(?![a-zA-Z])/g, '*');
  s = s.replace(/\\div(?![a-zA-Z])/g, '/');

  // Replace remaining braces in exponents/grouping e.g. 2^{3+1} -> 2^(3+1)
  s = s.replace(/\^\{([^{}]+)\}/g, '^($1)');
  // Handle nested braces if any remain
  s = s.replace(/\{/g, '(').replace(/\}/g, ')');

  // Percent after numbers (50%) and closing parens ((10+20)%)
  s = replacePercent(s);

  // Unparenthesized log/ln e.g. \log 100, \ln e, \ln e^{3}
  s = s.replace(
    /(?<![a-zA-Z])(logTen|ln)\s+(?!\()(\d+(?:\.\d+)?|pi|e)(?:\^\(([^()]+)\)|\^(-?\d+(?:\.\d+)?))?/g,
    (_, fn: string, arg: string, p1?: string, p2?: string) => {
      const exp = p1 !== undefined ? `^(${p1})` : p2 !== undefined ? `^${p2}` : '';
      return `${fn}(${arg}${exp})`;
    },
  );

  const absReplaced = replaceAbsBars(s);
  if (absReplaced === null) return null;
  s = absReplaced;

  // If any unknown backslash command remains, bail to SymPy tier
  if (s.includes('\\')) return null;

  // Insert implicit multiplication BEFORE known-name validation so "2pi", "2sinDeg(30)", "3sqrt(4)", "2e" pass!
  s = s.replace(DIGIT_IMPLICIT_MUL_RE, '$1*$2');
  s = s.replace(PAREN_IMPLICIT_MUL_RE, ')*$1');
  s = s.replace(CONST_IMPLICIT_MUL_RE, '$1*$2');
  s = s.replace(/\b(pi|e)\s+(\d)/g, '$1*$2');
  s = s.replace(FACT_IMPLICIT_MUL_RE, '!*$1');

  // If any free variable letters remain outside known math names, bail to SymPy tier
  const withoutKnownNames = s.replace(KNOWN_NAME_WORD_RE, '');
  if (/[a-zA-Z]/.test(withoutKnownNames)) {
    return null;
  }

  return s.trim();
}
