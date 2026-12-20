// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPlainTextExport } from '../src/components/ExportActions';
import { computeFittedView } from '../src/components/GraphCanvas';
import { shouldPrefixEquals } from '../src/components/KatexMath';
import { AngleMode, SolveResult, WorkerStatus } from '../src/engine/types';

// Mock sympyClient before importing useCalculatorStore
type StatusCb = (status: WorkerStatus, error?: string) => void;

const mockState = {
  status: 'ready' as WorkerStatus,
  error: undefined as string | undefined,
  listeners: new Set<StatusCb>(),
  solveCalls: [] as Array<{
    latex: string;
    angleMode: AngleMode;
    resolve: (res: SolveResult) => void;
  }>,
  retryCount: 0,
};

vi.mock('../src/engine/sympyClient', () => ({
  sympyClient: {
    init: vi.fn(),
    getStatus: () => ({ status: mockState.status, error: mockState.error }),
    subscribeStatus: (cb: StatusCb) => {
      mockState.listeners.add(cb);
      cb(mockState.status, mockState.error);
      return () => {
        mockState.listeners.delete(cb);
      };
    },
    solve: vi.fn((latex: string, angleMode: AngleMode) => {
      return new Promise<SolveResult>((resolve) => {
        mockState.solveCalls.push({ latex, angleMode, resolve });
      });
    }),
    retry: vi.fn(() => {
      mockState.retryCount += 1;
      mockState.status = 'loading';
      mockState.error = undefined;
      mockState.listeners.forEach((cb) => cb('loading', undefined));
      return Promise.resolve();
    }),
  },
}));

import { useCalculatorStore } from '../src/store/useCalculatorStore';

function makeSympyResult(
  inputLatex: string,
  finalAnswerLatex: string,
  angleMode: AngleMode = 'DEG',
  ok = true,
): SolveResult & { angleMode?: AngleMode } {
  return {
    ok,
    engine: 'sympy',
    inputLatex,
    angleMode,
    domain: 'algebra',
    domainLabelTh: 'พีชคณิตและสมการ',
    finalAnswerLatex,
    finalAnswerPlain: finalAnswerLatex,
    alternativeForms: [],
    methods: [
      {
        id: 'm1',
        nameTh: 'วิธีที่ 1',
        descriptionTh: 'คำอธิบาย 1',
        steps: [
          {
            id: 's1',
            titleTh: 'ขั้น 1',
            summaryTh: 'สรุป 1',
            detailRuleTh: 'กฎ 1',
            expressionLatex: finalAnswerLatex,
          },
        ],
      },
    ],
    errorTh: ok ? undefined : 'เกิดข้อผิดพลาด',
  };
}

describe('shouldPrefixEquals', () => {
  it('prefixes plain expressions and values with =', () => {
    expect(shouldPrefixEquals('5')).toBe(true);
    expect(shouldPrefixEquals('\\frac{49}{12}')).toBe(true);
    expect(shouldPrefixEquals('2x + 3')).toBe(true);
    expect(shouldPrefixEquals('\\sum_{i=1}^{5} i')).toBe(true);
  });

  it('omits = prefix for equations, inequalities, set membership, and text statements', () => {
    expect(shouldPrefixEquals('')).toBe(false);
    expect(shouldPrefixEquals('x = 2, \\; x = 3')).toBe(false);
    expect(shouldPrefixEquals('y = x^{2}')).toBe(false);
    expect(shouldPrefixEquals('x > 3')).toBe(false);
    expect(shouldPrefixEquals('x \\le 5')).toBe(false);
    expect(shouldPrefixEquals('x \\in (3, \\infty)')).toBe(false);
    expect(shouldPrefixEquals('\\text{ไม่มีคำตอบ (สมการเป็นเท็จ)}')).toBe(false);
  });
});

describe('buildPlainTextExport', () => {
  it('exports the selected method and includes detailed rules when detailedMode is enabled', () => {
    const res: SolveResult = {
      ok: true,
      engine: 'sympy',
      inputLatex: 'x^2 - 5x + 6 = 0',
      domain: 'algebra',
      domainLabelTh: 'พีชคณิตและสมการ',
      finalAnswerLatex: 'x = 2, x = 3',
      finalAnswerPlain: 'x = 2, x = 3',
      alternativeForms: [],
      methods: [
        {
          id: 'factor',
          nameTh: 'แยกตัวประกอบ',
          descriptionTh: '',
          steps: [
            {
              id: 'f1',
              titleTh: 'แยกตัวประกอบ',
              summaryTh: '(x-2)(x-3)=0',
              detailRuleTh: 'กฎแยกตัวประกอบ',
              expressionLatex: '(x-2)(x-3)=0',
            },
          ],
        },
        {
          id: 'quadratic',
          nameTh: 'สูตรกำลังสอง',
          descriptionTh: '',
          steps: [
            {
              id: 'q1',
              titleTh: 'แทนค่าสูตร',
              summaryTh: 'ใช้สูตร (-b ± √Δ)/2a',
              detailRuleTh: 'กฎสูตรกำลังสอง',
              expressionLatex: 'x=\\frac{5\\pm 1}{2}',
            },
          ],
        },
      ],
    };

    const brief = buildPlainTextExport(res, 'quadratic', false);
    expect(brief).toContain('[สูตรกำลังสอง]');
    expect(brief).toContain('1. แทนค่าสูตร: ใช้สูตร (-b ± √Δ)/2a');
    expect(brief).not.toContain('แยกตัวประกอบ');
    expect(brief).not.toContain('กฎสูตรกำลังสอง');

    const detailed = buildPlainTextExport(res, 'quadratic', true);
    expect(detailed).toContain('กฎสูตรกำลังสอง');
  });
});

describe('computeFittedView', () => {
  it('auto-fits scale and center for wide point spreads like y = x^2 - 100', () => {
    const view = computeFittedView(
      {
        curves: [{ id: 'main', label: 'y = x^2 - 100', exprJs: 'x*x - 100', color: '#6366f1' }],
        points: [
          { x: -10, y: 0, kind: 'root', labelTh: '(-10, 0)' },
          { x: 10, y: 0, kind: 'root', labelTh: '(10, 0)' },
          { x: 0, y: -100, kind: 'extremum', labelTh: '(0, -100)' },
        ],
      },
      480,
      340,
    );

    expect(view.centerX).toBe(0);
    expect(view.centerY).toBe(-50);
    // All points must fit inside the 340px-tall canvas at the chosen scale
    const visibleHalfY = 340 / 2 / view.scale;
    expect(view.centerY - visibleHalfY).toBeLessThan(-100);
    expect(view.centerY + visibleHalfY).toBeGreaterThan(0);
  });

  it('respects explicit xRange and yRange when provided', () => {
    const view = computeFittedView(
      { curves: [], points: [], xRange: [-20, 20], yRange: [-10, 10] },
      400,
      200,
    );
    expect(view.centerX).toBe(0);
    expect(view.centerY).toBe(0);
    expect(view.scale).toBe(10);
  });
});

describe('useCalculatorStore state coherence', () => {
  let container: HTMLDivElement;
  let root: Root;
  let storeApi: ReturnType<typeof useCalculatorStore>;

  function mountStore() {
    function Harness() {
      storeApi = useCalculatorStore();
      return null;
    }
    act(() => {
      root.render(createElement(Harness));
    });
  }

  function setWorkerStatus(status: WorkerStatus, error?: string) {
    mockState.status = status;
    mockState.error = error;
    act(() => {
      mockState.listeners.forEach((cb) => cb(status, error));
    });
  }

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    localStorage.clear();
    mockState.status = 'ready';
    mockState.error = undefined;
    mockState.listeners.clear();
    mockState.solveCalls = [];
    mockState.retryCount = 0;

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
  });

  it('does not duplicate SymPy solve or drop history when solveCurrent(preset) exceeds 450ms', async () => {
    mountStore();

    act(() => {
      storeApi.solveCurrent('x^2 - 5x + 6 = 0');
    });
    expect(mockState.solveCalls.length).toBe(1);

    // Advance past 450ms debounce while solve #1 is still in-flight
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(mockState.solveCalls.length).toBe(1);

    // Resolve slow solve #1
    await act(async () => {
      mockState.solveCalls[0].resolve(
        makeSympyResult('x^2 - 5x + 6 = 0', 'x = 2, \\; x = 3', 'DEG'),
      );
      await Promise.resolve();
    });

    expect(storeApi.activeResult?.finalAnswerLatex).toBe('x = 2, \\; x = 3');
    expect(storeApi.history.length).toBe(1);
    expect(storeApi.history[0].latex).toBe('x^2 - 5x + 6 = 0');
  });

  it('saves activeResult (not stale sympyResult) when user edits input and calls saveCurrentToHistory', async () => {
    mountStore();

    act(() => {
      storeApi.solveCurrent('x^2 - 5x + 6 = 0');
    });
    await act(async () => {
      mockState.solveCalls[0].resolve(
        makeSympyResult('x^2 - 5x + 6 = 0', 'x = 2, \\; x = 3', 'DEG'),
      );
      await Promise.resolve();
    });

    // Edit to 2 + 3 and immediately save before SymPy debounce runs
    act(() => {
      storeApi.setLatex('2 + 3');
    });
    expect(storeApi.activeResult?.engine).toBe('fast');
    expect(storeApi.activeResult?.finalAnswerPlain).toBe('5');

    act(() => {
      storeApi.saveCurrentToHistory();
    });

    expect(storeApi.history[0].latex).toBe('2 + 3');
    expect(storeApi.history[0].answerPlain).toBe('5');
  });

  it('clears stale sympyResult on DEG/RAD toggle and dispatches only one solve', async () => {
    mountStore();

    act(() => {
      storeApi.solveCurrent('\\sin(30)');
    });
    await act(async () => {
      mockState.solveCalls[0].resolve(makeSympyResult('\\sin(30)', '\\frac{1}{2}', 'DEG'));
      await Promise.resolve();
    });
    expect(storeApi.activeResult?.finalAnswerLatex).toBe('\\frac{1}{2}');

    // Toggle DEG -> RAD
    act(() => {
      storeApi.toggleAngleMode();
    });

    // Must immediately reflect RAD fastResult instead of stale DEG 1/2
    expect(storeApi.angleMode).toBe('RAD');
    expect(storeApi.activeResult?.engine).toBe('fast');
    expect(storeApi.activeResult?.finalAnswerLatex).not.toBe('\\frac{1}{2}');
    expect(mockState.solveCalls.length).toBe(2);

    // Debounce must NOT fire a 3rd redundant solve
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(mockState.solveCalls.length).toBe(2);
  });

  it('preserves fastResult when workerStatus is error and user triggers solveCurrent', () => {
    mockState.status = 'error';
    mockState.error = 'Pyodide offline failure';
    mountStore();

    act(() => {
      storeApi.setLatex('2 + 3');
    });
    expect(storeApi.activeResult?.ok).toBe(true);
    expect(storeApi.activeResult?.finalAnswerPlain).toBe('5');

    act(() => {
      storeApi.solveCurrent();
    });

    expect(mockState.solveCalls.length).toBe(0);
    expect(storeApi.activeResult?.ok).toBe(true);
    expect(storeApi.activeResult?.finalAnswerPlain).toBe('5');
    expect(storeApi.history[0]?.latex).toBe('2 + 3');

    act(() => {
      storeApi.retryWorker();
    });
    expect(mockState.retryCount).toBe(1);
    expect(storeApi.workerStatus).toBe('loading');

    setWorkerStatus('ready');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(mockState.solveCalls.length).toBe(1);
  });

  it('ignores in-flight SymPy result after input is cleared', async () => {
    mountStore();

    act(() => {
      storeApi.solveCurrent('x^2 - 1 = 0');
    });
    expect(storeApi.isSolving).toBe(true);

    act(() => {
      storeApi.setLatex('');
    });
    expect(storeApi.isSolving).toBe(false);

    // Late resolution from abandoned request must not mutate state or history
    await act(async () => {
      mockState.solveCalls[0].resolve(makeSympyResult('x^2 - 1 = 0', 'x = -1, x = 1', 'DEG'));
      await Promise.resolve();
    });

    expect(storeApi.activeResult).toBeNull();
    expect(storeApi.history.length).toBe(0);
  });
});
