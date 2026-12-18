import { all, create } from 'mathjs';
import { classifyLatexInput, latexToMathJs, normalizeLatex } from './latexParser';
import { AngleMode, DOMAIN_LABELS_TH, SolveResult } from './types';

const math = create(all, {});

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const evalScope: Record<string, unknown> = {
  pi: Math.PI,
  e: Math.E,
  ln: (x: number) => Math.log(x),
  log10: (x: number) => Math.log10(x),
  sinDeg: (x: number) => Math.sin(x * DEG_TO_RAD),
  cosDeg: (x: number) => Math.cos(x * DEG_TO_RAD),
  tanDeg: (x: number) => {
    const mod = ((x % 180) + 180) % 180;
    if (Math.abs(mod - 90) < 1e-12) throw new Error('tan(90°) ไม่นิยาม');
    return Math.tan(x * DEG_TO_RAD);
  },
  asinDeg: (x: number) => Math.asin(x) * RAD_TO_DEG,
  acosDeg: (x: number) => Math.acos(x) * RAD_TO_DEG,
  atanDeg: (x: number) => Math.atan(x) * RAD_TO_DEG,
};

function cleanFloat(val: number): number {
  if (Math.abs(val) < 1e-12) return 0;
  return Number(val.toPrecision(12));
}

function formatNumberDisplay(val: number): string {
  const cleaned = cleanFloat(val);
  if (!Number.isFinite(cleaned)) return String(cleaned);
  if (Number.isInteger(cleaned)) return String(cleaned);
  return String(Number(cleaned.toFixed(10)));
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

    let exactLatex = plain;
    const alternativeForms = [];

    if (!Number.isInteger(cleaned)) {
      try {
        const frac = math.fraction(cleaned);
        if (frac.d <= 10000n && Math.abs(Number(frac.n) / Number(frac.d) - cleaned) < 1e-10) {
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
