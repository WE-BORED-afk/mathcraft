import { Bookmark, Search, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { HistoryItem } from '../engine/types';
import { KatexMath } from './KatexMath';

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  history: HistoryItem[];
  onSelect: (item: HistoryItem) => void;
  onToggleBookmark: (id: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

export function HistoryDrawer({
  open,
  onClose,
  history,
  onSelect,
  onToggleBookmark,
  onDelete,
  onClearAll,
}: HistoryDrawerProps) {
  const [tab, setTab] = useState<'all' | 'bookmarked'>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((item) => {
      if (tab === 'bookmarked' && !item.bookmarked) return false;
      if (!q) return true;
      return (
        item.latex.toLowerCase().includes(q) ||
        item.answerPlain.toLowerCase().includes(q) ||
        item.domainLabelTh.toLowerCase().includes(q)
      );
    });
  }, [history, tab, query]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
      <div className="w-full max-w-md h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            ประวัติการคำนวณและบุ๊กมาร์ก
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="ปิดหน้าต่างประวัติ"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs + Search */}
        <div className="p-3 space-y-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('all')}
              className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                tab === 'all'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              ทั้งหมด ({history.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('bookmarked')}
              className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                tab === 'bookmarked'
                  ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              บุ๊กมาร์ก ({history.filter((i) => i.bookmarked).length})
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาสมการ, คำตอบ, หมวดหมู่..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 scrollbar-thin">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {tab === 'bookmarked' ? 'ยังไม่มีโจทย์ที่ติดบุ๊กมาร์ก' : 'ยังไม่มีประวัติการคำนวณ'}
            </div>
          ) : (
            filtered.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-3 hover:border-indigo-400/70 transition"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300">
                    {item.domainLabelTh} · {item.angleMode}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(item.id)}
                      className={`p-1 rounded-lg transition ${
                        item.bookmarked
                          ? 'text-amber-500 hover:bg-amber-500/10'
                          : 'text-slate-400 hover:text-amber-500'
                      }`}
                      aria-label="บุ๊กมาร์ก"
                    >
                      <Bookmark
                        className="w-3.5 h-3.5"
                        fill={item.bookmarked ? 'currentColor' : 'none'}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-500"
                      aria-label="ลบรายการนี้"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onSelect(item);
                    onClose();
                  }}
                  className="w-full text-left space-y-1"
                >
                  <div className="text-sm text-slate-800 dark:text-slate-100 overflow-x-auto">
                    <KatexMath latex={item.latex} />
                  </div>
                  <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 overflow-x-auto">
                    = <KatexMath latex={item.answerLatex} />
                  </div>
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        {history.length > 0 && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              เก็บในเครื่อง (ออฟไลน์ 100%)
            </span>
            <button
              type="button"
              onClick={onClearAll}
              className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
            >
              ล้างประวัติ (เก็บบุ๊กมาร์ก)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
