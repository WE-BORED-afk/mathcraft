import { all, create } from 'mathjs';
import { classifyLatexInput, latexToMathJs, normalizeLatex } from './latexParser';
import { AngleMode, DOMAIN_LABELS_TH, SolveResult } from './types';

const math = create(all, {});

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const TRIG_ZERO_EPS = 1e-14;

function snapTrigZero(arg: number, value: number): number {
  if (Math.abs(arg) > 1e-6 && Math.abs(value) < TRIG_ZERO_EPS) return 0;
  return value;
}

const evalScope: Record<string, unknown> = {
  pi: Math.PI,
  e: Math.E,
  ln: (x: number) => Math.log(x),
  logTen: (x: number) => Math.log10(x),
  logBase: (x: number, base: number) => Math.log(x) / Math.log(base),
  exp: (x: number) => Math.exp(x),
  binom: (n: number, k: number) => {
    if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0) {
      throw new Error('binom requires non-negative integers');
    }
    if (k > n) return 0;
    const kk = Math.min(k, n - k);
    let res = 1;
    for (let i = 1; i <= kk; i++) {
      res = (res * (n - kk + i)) / i;
    }
    const rounded = Math.round(res);
    if (!Number.isSafeInteger(rounded)) {
      throw new Error('binom overflow');
    }
    return rounded;
  },

  // DEG mode trig & inverse trig
  sinDeg: (x: number) => snapTrigZero(x, Math.sin(x * DEG_TO_RAD)),
  cosDeg: (x: number) => snapTrigZero(x, Math.cos(x * DEG_TO_RAD)),
  tanDeg: (x: number) => {
    const mod = ((x % 180) + 180) % 180;
    if (Math.abs(mod - 90) < 1e-12) throw new Error('tan(90°) ไม่นิยาม');
    return snapTrigZero(x, Math.tan(x * DEG_TO_RAD));
  },
  cotDeg: (x: number) => {
    const mod = ((x % 180) + 180) % 180;
    if (mod < 1e-12 || Math.abs(mod - 180) < 1e-12) throw new Error('cot(0°) ไม่นิยาม');
    const rad = x * DEG_TO_RAD;
    return snapTrigZero(x, Math.cos(rad) / Math.sin(rad));
  },
  secDeg: (x: number) => {
    const mod = ((x % 180) + 180) % 180;
    if (Math.abs(mod - 90) < 1e-12) throw new Error('sec(90°) ไม่นิยาม');
    return 1 / Math.cos(x * DEG_TO_RAD);
  },
  cscDeg: (x: number) => {
    const mod = ((x % 180) + 180) % 180;
    if (mod < 1e-12 || Math.abs(mod - 180) < 1e-12) throw new Error('csc(0°) ไม่นิยาม');
    return 1 / Math.sin(x * DEG_TO_RAD);
  },
  asinDeg: (x: number) => Math.asin(x) * RAD_TO_DEG,
  acosDeg: (x: number) => Math.acos(x) * RAD_TO_DEG,
  atanDeg: (x: number) => Math.atan(x) * RAD_TO_DEG,
  acotDeg: (x: number) => Math.atan(1 / x) * RAD_TO_DEG,
  asecDeg: (x: number) => Math.acos(1 / x) * RAD_TO_DEG,
  acscDeg: (x: number) => Math.asin(1 / x) * RAD_TO_DEG,

  // RAD mode trig with pole guards and exact zero snapping at multiples of pi/2
  sin: (x: number) => snapTrigZero(x, Math.sin(x)),
  cos: (x: number) => snapTrigZero(x, Math.cos(x)),
  tanRad: (x: number) => {
    const c = Math.cos(x);
    if (Math.abs(c) < 1e-12) throw new Error('tan(π/2) ไม่นิยาม');
    return snapTrigZero(x, Math.sin(x) / c);
  },
  cotRad: (x: number) => {
    const s = Math.sin(x);
    if (Math.abs(s) < 1e-12) throw new Error('cot(0) ไม่นิยาม');
    return snapTrigZero(x, Math.cos(x) / s);
  },
  secRad: (x: number) => {
    const c = Math.cos(x);
    if (Math.abs(c) < 1e-12) throw new Error('sec(π/2) ไม่นิยาม');
    return 1 / c;
  },
  cscRad: (x: number) => {
    const s = Math.sin(x);
    if (Math.abs(s) < 1e-12) throw new Error('csc(0) ไม่นิยาม');
    return 1 / s;
  },
  acot: (x: number) => Math.atan(1 / x),
  asec: (x: number) => Math.acos(1 / x),
  acsc: (x: number) => Math.asin(1 / x),

  // Hyperbolic & inverse hyperbolic
  sinh: (x: number) => Math.sinh(x),
  cosh: (x: number) => Math.cosh(x),
  tanh: (x: number) => Math.tanh(x),
  coth: (x: number) => {
    const s = Math.sinh(x);
    if (Math.abs(s) < 1e-15) throw new Error('coth(0) ไม่นิยาม');
    return Math.cosh(x) / s;
  },
  sech: (x: number) => 1 / Math.cosh(x),
  csch: (x: number) => {
    const s = Math.sinh(x);
    if (Math.abs(s) < 1e-15) throw new Error('csch(0) ไม่นิยาม');
    return 1 / s;
  },
  asinh: (x: number) => Math.asinh(x),
  acosh: (x: number) => Math.acosh(x),
  atanh: (x: number) => Math.atanh(x),
  acoth: (x: number) => 0.5 * Math.log((x + 1) / (x - 1)),
  asech: (x: number) => Math.acosh(1 / x),
  acsch: (x: number) => Math.asinh(1 / x),
};

function cleanFloat(val: number): number {
  if (val === 0) return 0; // normalize -0 -> 0
  return Number(val.toPrecision(12));
}

function formatNumberDisplay(val: number): string {
  const cleaned = cleanFloat(val);
  if (!Number.isFinite(cleaned)) return String(cleaned);
  if (cleaned === 0) return '0';
  if (Number.isInteger(cleaned) && Math.abs(cleaned) < 1e15) return String(cleaned);
  if (Math.abs(cleaned) < 1e-6 || Math.abs(cleaned) >= 1e12) {
    return cleaned
      .toPrecision(8)
      .replace(/(\.\d*?[1-9])0+(?=e|$)/, '$1')
      .replace(/\.0+(?=e|$)/, '')
      .replace(/e\+?(-?\d+)/, 'e$1');
  }
  return String(Number(cleaned.toFixed(10)));
}

function formatScientificLatex(plain: string): string {
  const m = /^(-?\d+(?:\.\d+)?)e([+-]?\d+)$/.exec(plain);
  if (!m) return plain;
  const mantissa = m[1];
  const exp = Number.parseInt(m[2], 10);
  if (mantissa === '1') return `10^{${exp}}`;
  if (mantissa === '-1') return `-10^{${exp}}`;
  return `${mantissa} \\times 10^{${exp}}`;
}

/**
 * Evaluate purely numeric expressions locally in < 5ms for instant live feedback.
 * Returns null if the expression is symbolic, contains equations/calculus/matrices, or is invalid.
 */
export function evaluateFast(rawLatex: string, angleMode: AngleMode): SolveResult | null {
  const normalized = normalizeLatex(rawLatex);
  if (!normalized) return null;

  const expr = latexToMathJs(normalized, angleMode);
  if (!expr) return null;

  const domain = classifyLatexInput(normalized);

  try {
    const rawResult = math.evaluate(expr, { ...evalScope });
    if (typeof rawResult !== 'number' || !Number.isFinite(rawResult)) {
      return null;
    }

    const cleaned = cleanFloat(rawResult);
    const plain = formatNumberDisplay(cleaned);

    let exactLatex = plain.includes('e') ? formatScientificLatex(plain) : plain;
    const alternativeForms = [];

    if (!Number.isInteger(cleaned) && Math.abs(cleaned) >= 1e-6 && Math.abs(cleaned) <= 1e6) {
      try {
        const frac = math.fraction(cleaned);
        const signedApprox = (Number(frac.s) * Number(frac.n)) / Number(frac.d);
        if (
          frac.n !== 0n &&
          frac.d > 1n &&
          frac.d <= 10000n &&
          Math.abs(signedApprox - cleaned) < 1e-10
        ) {
          const sign = frac.s < 0n ? '-' : '';
          exactLatex = `${sign}\\frac{${frac.n}}{${frac.d}}`;
          alternativeForms.push({ labelTh: 'ทศนิยม', latex: plain });
        }
      } catch {
        // Ignore irrational numbers
      }
    }

    return {
      ok: true,
      engine: 'fast',
      inputLatex: normalized,
      angleMode,
      domain,
      domainLabelTh: DOMAIN_LABELS_TH[domain],
      finalAnswerLatex: exactLatex,
      finalAnswerPlain: plain,
      decimalApprox: exactLatex !== plain ? plain : undefined,
      alternativeForms,
      methods: [
        {
          id: 'fast-eval',
          nameTh: 'คำนวณค่าตัวเลขทันที',
          descriptionTh: 'ประเมินผลลัพธ์เชิงตัวเลขแบบเรียลไทม์ในเบราว์เซอร์',
          steps: [
            {
              id: 'fast-1',
              titleTh: 'ประเมินค่านิพจน์',
              summaryTh: 'คำนวณค่าตามลำดับการดำเนินการทางคณิตศาสตร์',
              detailRuleTh:
                'ใช้ลำดับการดำเนินการ: วงเล็บ → เลขยกกำลังและราก → คูณและหาร (ซ้ายไปขวา) → บวกและลบ (ซ้ายไปขวา)',
              expressionLatex: `${normalized} = ${exactLatex}`,
            },
          ],
        },
      ],
    };
  } catch {
    return null;
  }
}
