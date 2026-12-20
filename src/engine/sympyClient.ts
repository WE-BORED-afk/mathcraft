import { AngleMode, DOMAIN_LABELS_TH, SolveResult, WorkerStatus } from './types';

type StatusListener = (status: WorkerStatus, error?: string) => void;

interface PendingRequest {
  resolve: (result: SolveResult) => void;
  timer: ReturnType<typeof setTimeout>;
  inputLatex: string;
  angleMode: AngleMode;
}

type WorkerMessage =
  | { type: 'status'; status: WorkerStatus; error?: string }
  | { type: 'result'; id: string; jsonStr?: string; error?: string; cancelled?: boolean };

function makeErrorResult(
  inputLatex: string,
  angleMode: AngleMode,
  errorTh: string,
): SolveResult {
  return {
    ok: false,
    engine: 'sympy',
    inputLatex,
    angleMode,
    domain: 'arithmetic',
    domainLabelTh: DOMAIN_LABELS_TH.arithmetic,
    finalAnswerLatex: '',
    finalAnswerPlain: '',
    alternativeForms: [],
    methods: [],
    errorTh,
  };
}

class SympyClient {
  private worker: Worker | null = null;
  private status: WorkerStatus = 'loading';
  private statusError?: string;
  private listeners = new Set<StatusListener>();
  private pending = new Map<string, PendingRequest>();
  private seq = 0;

  private emitStatus(status: WorkerStatus, error?: string): void {
    this.status = status;
    this.statusError = error;
    this.listeners.forEach((cb) => cb(status, error));
  }

  private settleAllPending(errorTh: string): void {
    for (const [id, req] of this.pending.entries()) {
      clearTimeout(req.timer);
      this.pending.delete(id);
      req.resolve(makeErrorResult(req.inputLatex, req.angleMode, errorTh));
    }
  }

  private terminateWorker(): void {
    if (!this.worker) return;
    this.worker.onmessage = null;
    this.worker.onerror = null;
    try {
      this.worker.terminate();
    } catch {
      // Ignore termination errors
    }
    this.worker = null;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = new Worker(new URL('./sympyWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      // Ignore stale events from a previously terminated worker
      if (this.worker !== worker) return;
      const data = event.data;
      if (!data) return;

      if (data.type === 'status') {
        this.emitStatus(data.status, data.error);
        return;
      }

      if (data.type === 'result') {
        const req = this.pending.get(data.id);
        if (!req) return;
        clearTimeout(req.timer);
        this.pending.delete(data.id);

        if (data.cancelled) {
          req.resolve(makeErrorResult(req.inputLatex, req.angleMode, ''));
          return;
        }

        if (data.error || !data.jsonStr) {
          req.resolve(
            makeErrorResult(
              req.inputLatex,
              req.angleMode,
              data.error || 'ไม่สามารถประมวลผลสมการนี้ได้',
            ),
          );
          return;
        }

        try {
          const parsed = JSON.parse(data.jsonStr) as SolveResult;
          parsed.angleMode = req.angleMode;
          req.resolve(parsed);
        } catch {
          req.resolve(
            makeErrorResult(
              req.inputLatex,
              req.angleMode,
              'รูปแบบผลลัพธ์จากเอนจินไม่ถูกต้อง',
            ),
          );
        }
      }
    };

    worker.onerror = (err) => {
      if (this.worker !== worker) return;
      const errMsg = err.message || 'Web Worker ขัดข้อง';
      this.terminateWorker();
      this.emitStatus('error', errMsg);
      this.settleAllPending(errMsg);
    };

    this.worker = worker;
    return worker;
  }

  public init(): void {
    if (typeof Worker !== 'undefined') {
      this.ensureWorker();
    }
  }

  public getStatus(): { status: WorkerStatus; error?: string } {
    return { status: this.status, error: this.statusError };
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.status, this.statusError);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onStatus(listener: StatusListener): () => void {
    return this.subscribeStatus(listener);
  }

  public retry(): Promise<void> {
    if (typeof Worker === 'undefined') {
      return Promise.resolve();
    }

    this.terminateWorker();
    this.settleAllPending('กำลังเริ่มต้นเอนจินคำนวณใหม่');
    this.emitStatus('loading', undefined);

    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        unsub();
        resolve();
      };
      const unsub = this.subscribeStatus((st) => {
        if (st === 'ready' || st === 'error') {
          finish();
        }
      });
      this.ensureWorker();
    });
  }

  public solve(latex: string, angleMode: AngleMode, timeoutMs = 20000): Promise<SolveResult> {
    const worker = this.ensureWorker();
    const id = `req_${++this.seq}_${Date.now()}`;

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          resolve(
            makeErrorResult(
              latex,
              angleMode,
              'การคำนวณใช้เวลานานเกินกำหนด กรุณาลองลดรูปสมการหรือตรวจสอบรูปแบบโจทย์',
            ),
          );
          // Terminate wedged WASM worker and respawn a clean instance so future solves succeed
          this.terminateWorker();
          this.settleAllPending('เอนจินกำลังรีสตาร์ทหลังจากคำนวณเกินเวลา กรุณาลองใหม่อีกครั้ง');
          this.emitStatus('loading', undefined);
          if (typeof Worker !== 'undefined') {
            this.ensureWorker();
          }
        }
      }, timeoutMs);

      this.pending.set(id, { resolve, timer, inputLatex: latex, angleMode });
      worker.postMessage({ type: 'solve', id, latex, angleMode });
    });
  }
}

export const sympyClient = new SympyClient();
