import {
  BookOpen,
  History,
  Keyboard,
  LineChart,
  Moon,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { AnswerBar } from './components/AnswerBar';
import { GraphCanvas } from './components/GraphCanvas';
import { HistoryDrawer } from './components/HistoryDrawer';
import { KatexMath } from './components/KatexMath';
import { LoadingScreen } from './components/LoadingScreen';
import { MathEditor, MathEditorHandle } from './components/MathEditor';
import { MathKeypad } from './components/MathKeypad';
import { MatrixBuilder } from './components/MatrixBuilder';
import { StepByStepView } from './components/StepByStepView';
import { EditorSlotContext } from './engine/slotContext';
import { useCalculatorStore } from './store/useCalculatorStore';

type MobileViewTab = 'keypad' | 'steps' | 'graph';

const QUICK_PRESETS = [
  '\\frac{3}{4} + \\frac{5}{6} \\times \\sqrt{16}',
  'x^2 - 5x + 6 = 0',
  '\\begin{cases} 2x + y = 7 \\\\ x - y = 2 \\end{cases}',
  '\\sin(30) + \\log_{2}(8)',
  '\\frac{d}{dx}(x^3 - 3x^2 + 2)',
  '\\int_{0}^{2} (3x^2 + 1)\\,dx',
  '\\lim_{x \\to 0} \\frac{\\sin(x)}{x}',
  '\\det\\begin{pmatrix} 2 & 3 \\\\ 1 & 4 \\end{pmatrix}',
];

export function App() {
  const store = useCalculatorStore();
  const editorRef = useRef<MathEditorHandle>(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileViewTab>('keypad');
  const [slotContext, setSlotContext] = useState<EditorSlotContext>('normal');

  const handleSolveAndSave = () => {
    store.solveCurrent();
    if (window.innerWidth < 1024) {
      setMobileTab('steps');
    }
  };

  const handleShowSteps = () => {
    store.saveCurrentToHistory();
    if (window.innerWidth < 1024) {
      setMobileTab('steps');
    }
  };

  const handleLoadPreset = (sampleLatex: string) => {
    setPresetsOpen(false);
    store.solveCurrent(sampleLatex);
    editorRef.current?.focus();
  };

  const statusTitle =
    store.workerStatus === 'ready'
      ? 'SymPy ออฟไลน์พร้อมใช้งาน'
      : store.workerStatus === 'error'
        ? store.workerError || 'SymPy ขัดข้อง'
        : 'กำลังเตรียมเอนจิน SymPy...';

  return (
    <div className="min-h-screen flex flex-col bg-[#f5f6f8] dark:bg-[#13161d] text-slate-900 dark:text-slate-100 transition-colors">
      <LoadingScreen loading={store.workerStatus === 'loading'} />
      {/* Minimal Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#181c25]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-13 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <img
              src="/icons/icon.svg"
              alt="MathCraft"
              className="w-7 h-7 rounded-lg shrink-0"
            />
            <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
              MathCraft
            </h1>
            <span
              title={statusTitle}
              aria-label={statusTitle}
              className={`w-2 h-2 rounded-full ${
                store.workerStatus === 'ready'
                  ? 'bg-emerald-500'
                  : store.workerStatus === 'error'
                    ? 'bg-rose-500'
                    : 'bg-amber-400 animate-pulse'
              }`}
            />
          </div>

          {/* Compact Icon Controls */}
          <div className="flex items-center gap-1.5 relative">
            <button
              type="button"
              onClick={() => setPresetsOpen((p) => !p)}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-700 dark:text-slate-200 transition"
              title="โจทย์ตัวอย่าง"
              aria-label="โจทย์ตัวอย่าง"
            >
              <Sparkles className="w-4 h-4" />
            </button>

            {presetsOpen && (
              <div className="absolute right-0 top-11 z-40 w-72 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1c202a] shadow-xl p-2 space-y-1">
                {QUICK_PRESETS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => handleLoadPreset(sample)}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 overflow-x-auto transition"
                  >
                    <KatexMath latex={sample} />
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={store.toggleAngleMode}
              className="px-2.5 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-800 dark:text-slate-100 transition"
              title="สลับหน่วยมุม DEG / RAD"
            >
              {store.angleMode}
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="relative p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-700 dark:text-slate-200 transition"
              aria-label="ประวัติ"
            >
              <History className="w-4 h-4" />
              {store.history.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-700 text-white text-[10px] font-bold flex items-center justify-center">
                  {store.history.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={store.toggleTheme}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#232834] hover:bg-slate-100 dark:hover:bg-[#2b3140] text-slate-700 dark:text-slate-200 transition"
              aria-label={store.theme === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด'}
            >
              {store.theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-5 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Editor + AnswerBar + Keypad */}
        <section className="lg:col-span-5 space-y-2.5">
          {/* 2D Math Editor Card */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1c202a] shadow-xs px-3.5 py-2">
            <MathEditor
              ref={editorRef}
              value={store.latex}
              onChange={store.setLatex}
              onSubmit={handleSolveAndSave}
              onSlotContextChange={setSlotContext}
            />
          </div>

          {/* Instant Answer Bar */}
          <AnswerBar
            result={store.activeResult}
            isSolving={store.isSolving}
            hasInput={store.latex.trim().length > 0}
            onShowSteps={handleShowSteps}
            onShowGraph={
              store.activeResult?.graph
                ? () => setMobileTab('graph')
                : undefined
            }
          />

          {/* Mobile View Switcher */}
          <div className="lg:hidden grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#1c202a] border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setMobileTab('keypad')}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                mobileTab === 'keypad'
                  ? 'bg-white dark:bg-[#2a303e] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>แป้นพิมพ์</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('steps')}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                mobileTab === 'steps'
                  ? 'bg-white dark:bg-[#2a303e] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>วิธีทำ</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('graph')}
              disabled={!store.activeResult?.graph}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-40 ${
                mobileTab === 'graph'
                  ? 'bg-white dark:bg-[#2a303e] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <LineChart className="w-3.5 h-3.5" />
              <span>กราฟ</span>
            </button>
          </div>

          {/* Keypad */}
          <div
            className={`${
              mobileTab === 'keypad' ? 'block' : 'hidden lg:block'
            } rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1c202a] shadow-xs p-3`}
          >
            <MathKeypad
              angleMode={store.angleMode}
              slotContext={slotContext}
              onToggleAngleMode={store.toggleAngleMode}
              onInsert={(snippet) => editorRef.current?.insertLatex(snippet)}
              onNewLine={() => editorRef.current?.insertNewLine()}
              onCommand={(cmd) => editorRef.current?.executeCommand(cmd)}
              onOpenHistory={() => setHistoryOpen(true)}
              onOpenMatrixBuilder={() => setMatrixOpen(true)}
            />
          </div>
        </section>

        {/* Right Column: Step-by-Step + Interactive 2D Graph */}
        <section className="lg:col-span-7 space-y-4">
          <div className={mobileTab === 'steps' ? 'block' : 'hidden lg:block'}>
            <StepByStepView
              result={store.activeResult}
              isSolving={store.isSolving}
              detailedMode={store.detailedMode}
              onToggleDetailedMode={store.toggleDetailedMode}
              selectedMethodId={store.selectedMethodId}
              onSelectMethod={store.setSelectedMethodId}
              theme={store.theme}
            />
          </div>

          {store.activeResult?.graph && (
            <div className={mobileTab === 'graph' ? 'block' : 'hidden lg:block'}>
              <GraphCanvas graph={store.activeResult.graph} theme={store.theme} />
            </div>
          )}
        </section>
      </main>

      {/* Modals & Drawers */}
      <MatrixBuilder
        open={matrixOpen}
        onClose={() => setMatrixOpen(false)}
        onInsert={(matLatex) => editorRef.current?.insertLatex(matLatex)}
      />

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        history={store.history}
        onSelect={(item) => store.loadFromHistory(item)}
        onToggleBookmark={store.toggleBookmark}
        onDelete={store.deleteHistoryItem}
        onClearAll={() => store.clearHistory(true)}
      />
    </div>
  );
}

export default App;
