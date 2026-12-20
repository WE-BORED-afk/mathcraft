import { RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';

interface MatrixBuilderProps {
  open: boolean;
  onClose: () => void;
  onInsert: (latex: string) => void;
}

type MatrixWrapOp = 'plain' | 'det' | 'inv' | 'transpose';

function makeDefaultCells(): string[][] {
  return Array.from({ length: 5 }, (_, r) =>
    Array.from({ length: 5 }, (_, c) => (r === c ? '1' : '0')),
  );
}

function validateMatrixCell(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.includes('&') || s.includes('\\\\')) {
    return 'ห้ามใช้สัญลักษณ์ & หรือ \\\\ ภายในช่องเมทริกซ์';
  }
  if (/\\(?:begin|end)\b/.test(s)) {
    return 'ห้ามซ้อนคำสั่ง \\begin หรือ \\end ภายในช่องเมทริกซ์';
  }
  let braceDepth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && (s[i + 1] === '{' || s[i + 1] === '}')) {
      i++;
      continue;
    }
    if (s[i] === '{') braceDepth++;
    else if (s[i] === '}') {
      braceDepth--;
      if (braceDepth < 0) {
        return 'วงเล็บปีกกา { } ไม่สมดุล';
      }
    }
  }
  if (braceDepth !== 0) {
    return 'วงเล็บปีกกา { } ไม่สมดุล';
  }
  return null;
}

export function MatrixBuilder({ open, onClose, onInsert }: MatrixBuilderProps) {
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(2);
  const [wrapOp, setWrapOp] = useState<MatrixWrapOp>('plain');
  const [cells, setCells] = useState<string[][]>(() => makeDefaultCells());

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isSquare = rows === cols;
  const effectiveWrapOp: MatrixWrapOp =
    !isSquare && (wrapOp === 'det' || wrapOp === 'inv') ? 'plain' : wrapOp;

  const handleRowsChange = (nextRows: number) => {
    setRows(nextRows);
    if (nextRows !== cols && (wrapOp === 'det' || wrapOp === 'inv')) {
      setWrapOp('plain');
    }
  };

  const handleColsChange = (nextCols: number) => {
    setCols(nextCols);
    if (rows !== nextCols && (wrapOp === 'det' || wrapOp === 'inv')) {
      setWrapOp('plain');
    }
  };

  const updateCell = (r: number, c: number, val: string) => {
    setCells((prev) => {
      const next = prev.map((row) => [...row]);
      next[r][c] = val;
      return next;
    });
  };

  const handleReset = () => {
    setCells(makeDefaultCells());
    setWrapOp('plain');
  };

  // Validate all active cells
  let firstError: string | null = null;
  const cellErrors: boolean[][] = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      const err = validateMatrixCell(cells[r][c]);
      if (err && !firstError) {
        firstError = `แถว ${r + 1} คอลัมน์ ${c + 1}: ${err}`;
      }
      return Boolean(err);
    }),
  );

  const handleInsert = () => {
    if (firstError) return;

    const body = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => cells[r][c].trim() || '0').join(' & '),
    ).join(' \\\\ ');

    const matLatex = `\\begin{pmatrix} ${body} \\end{pmatrix}`;
    let finalLatex = matLatex;
    if (effectiveWrapOp === 'det' && isSquare) finalLatex = `\\det${matLatex}`;
    else if (effectiveWrapOp === 'inv' && isSquare) finalLatex = `${matLatex}^{-1}`;
    else if (effectiveWrapOp === 'transpose') finalLatex = `${matLatex}^{T}`;

    onInsert(finalLatex);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="matrix-builder-title"
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-5"
      >
        <div className="flex items-center justify-between mb-4">
          <h3
            id="matrix-builder-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            สร้างเมทริกซ์ / เวกเตอร์ (N × M)
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="ปิด"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleInsert();
          }}
        >
          <div className="grid grid-cols-2 gap-3 mb-4">
            <label className="text-xs text-slate-600 dark:text-slate-300 flex flex-col gap-1">
              จำนวนแถว (Rows)
              <select
                value={rows}
                onChange={(e) => handleRowsChange(Number(e.target.value))}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-sm"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} แถว
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-600 dark:text-slate-300 flex flex-col gap-1">
              จำนวนคอลัมน์ (Cols)
              <select
                value={cols}
                onChange={(e) => handleColsChange(Number(e.target.value))}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-sm"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} คอลัมน์
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mb-4">
            <span className="block text-xs text-slate-600 dark:text-slate-300 mb-1.5">
              ตัวดำเนินการคลุมเมทริกซ์
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  ['plain', 'เมทริกซ์เปล่า'],
                  ['det', 'det(A)'],
                  ['inv', 'A⁻¹ (อินเวอร์ส)'],
                  ['transpose', 'Aᵀ (ทรานสโพส)'],
                ] as const
              ).map(([op, label]) => (
                <button
                  key={op}
                  type="button"
                  onClick={() => setWrapOp(op)}
                  disabled={(op === 'det' || op === 'inv') && !isSquare}
                  className={`px-2 py-1.5 rounded-lg text-xs font-medium border transition ${
                    effectiveWrapOp === op
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 mb-3 overflow-x-auto">
            <div
              className="grid gap-2"
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(48px, 1fr))` }}
            >
              {Array.from({ length: rows }, (_, r) =>
                Array.from({ length: cols }, (_, c) => (
                  <input
                    key={`${r}-${c}`}
                    type="text"
                    value={cells[r][c]}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => updateCell(r, c, e.target.value)}
                    aria-invalid={cellErrors[r][c] || undefined}
                    className={`w-full rounded-lg border bg-white dark:bg-slate-900 px-2 py-1.5 text-center text-sm font-mono focus:outline-none focus:ring-2 ${
                      cellErrors[r][c]
                        ? 'border-rose-500 focus:ring-rose-500 text-rose-700 dark:text-rose-300'
                        : 'border-slate-300 dark:border-slate-600 focus:ring-indigo-500'
                    }`}
                    aria-label={`แถว ${r + 1} คอลัมน์ ${c + 1}`}
                  />
                )),
              )}
            </div>
          </div>

          {firstError && (
            <p
              role="alert"
              className="text-xs text-rose-600 dark:text-rose-400 mb-3"
            >
              {firstError}
            </p>
          )}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="รีเซ็ตค่าเมทริกซ์เริ่มต้น"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>รีเซ็ต</span>
            </button>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={Boolean(firstError)}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:pointer-events-none text-white shadow-sm"
              >
                แทรกลงช่องพิมพ์
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
