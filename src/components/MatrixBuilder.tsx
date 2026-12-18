import { X } from 'lucide-react';
import { useState } from 'react';

interface MatrixBuilderProps {
  open: boolean;
  onClose: () => void;
  onInsert: (latex: string) => void;
}

type MatrixWrapOp = 'plain' | 'det' | 'inv' | 'transpose';

export function MatrixBuilder({ open, onClose, onInsert }: MatrixBuilderProps) {
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(2);
  const [wrapOp, setWrapOp] = useState<MatrixWrapOp>('plain');
  const [cells, setCells] = useState<string[][]>(() =>
    Array.from({ length: 5 }, (_, r) =>
      Array.from({ length: 5 }, (_, c) => (r === c ? '1' : '0')),
    ),
  );

  if (!open) return null;

  const updateCell = (r: number, c: number, val: string) => {
    setCells((prev) => {
      const next = prev.map((row) => [...row]);
      next[r][c] = val;
      return next;
    });
  };

  const handleInsert = () => {
    const body = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => (cells[r][c].trim() || '0')).join(' & '),
    ).join(' \\\\ ');

    const matLatex = `\\begin{pmatrix} ${body} \\end{pmatrix}`;
    let finalLatex = matLatex;
    if (wrapOp === 'det') finalLatex = `\\det${matLatex}`;
    else if (wrapOp === 'inv') finalLatex = `${matLatex}^{-1}`;
    else if (wrapOp === 'transpose') finalLatex = `${matLatex}^{T}`;

    onInsert(finalLatex);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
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

        <div className="grid grid-cols-2 gap-3 mb-4">
          <label className="text-xs text-slate-600 dark:text-slate-300 flex flex-col gap-1">
            จำนวนแถว (Rows)
            <select
              value={rows}
              onChange={(e) => setRows(Number(e.target.value))}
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
              onChange={(e) => setCols(Number(e.target.value))}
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
                disabled={(op === 'det' || op === 'inv') && rows !== cols}
                className={`px-2 py-1.5 rounded-lg text-xs font-medium border transition ${
                  wrapOp === op
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 mb-4 overflow-x-auto">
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
                  onChange={(e) => updateCell(r, c, e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5 text-center text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  aria-label={`แถว ${r + 1} คอลัมน์ ${c + 1}`}
                />
              )),
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={handleInsert}
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm"
          >
            แทรกลงช่องพิมพ์
          </button>
        </div>
      </div>
    </div>
  );
}
