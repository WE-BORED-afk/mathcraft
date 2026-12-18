import { AngleMode, DOMAIN_LABELS_TH, SolveResult, WorkerStatus } from './types';

type StatusListener = (status: WorkerStatus, error?: string) => void;

interface PendingRequest {
  resolve: (result: SolveResult) => void;
  timer: ReturnType<typeof setTimeout>;
  inputLatex: string;
}

class SympyClient {
  private worker: Worker | null = null;
  private status: WorkerStatus = 'loading';
  private statusError?: string;
  private listeners = new Set<StatusListener>();
  private pending = new Map<string, PendingRequest>();
  private seq = 0;

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = new Worker(new URL('./sympyWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as
        | { type: 'status'; status: WorkerStatus; error?: string }
        | { type: 'result'; id: string; jsonStr?: string; error?: string };

      if (data.type === 'status') {
        this.status = data.status;
        this.statusError = data.error;
        this.listeners.forEach((cb) => cb(data.status, data.error));
        return;
      }

      if (data.type === 'result') {
        const req = this.pending.get(data.id);
        if (!req) return;
        clearTimeout(req.timer);
        this.pending.delete(data.id);

        if (data.error || !data.jsonStr) {
          req.resolve({
            ok: false,
            engine: 'sympy',
            inputLatex: req.inputLatex,
            domain: 'arithmetic',
            domainLabelTh: DOMAIN_LABELS_TH.arithmetic,
            finalAnswerLatex: '',
            finalAnswerPlain: '',
            alternativeForms: [],
            methods: [],
            errorTh: data.error || 'ไม่สามารถประมวลผลสมการนี้ได้',
          });
          return;
        }

        try {
          const parsed = JSON.parse(data.jsonStr) as SolveResult;
          req.resolve(parsed);
        } catch {
          req.resolve({
            ok: false,
            engine: 'sympy',
            inputLatex: req.inputLatex,
            domain: 'arithmetic',
            domainLabelTh: DOMAIN_LABELS_TH.arithmetic,
            finalAnswerLatex: '',
            finalAnswerPlain: '',
            alternativeForms: [],
            methods: [],
            errorTh: 'รูปแบบผลลัพธ์จากเอนจินไม่ถูกต้อง',
          });
        }
      }
    };

    worker.onerror = (err) => {
      this.status = 'error';
      this.statusError = err.message || 'Web Worker ขัดข้อง';
      this.listeners.forEach((cb) => cb('error', this.statusError));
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

  public solve(latex: string, angleMode: AngleMode, timeoutMs = 20000): Promise<SolveResult> {
    const worker = this.ensureWorker();
    const id = `req_${++this.seq}_${Date.now()}`;

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          resolve({
            ok: false,
            engine: 'sympy',
            inputLatex: latex,
            domain: 'arithmetic',
            domainLabelTh: DOMAIN_LABELS_TH.arithmetic,
            finalAnswerLatex: '',
            finalAnswerPlain: '',
            alternativeForms: [],
            methods: [],
            errorTh: 'การคำนวณใช้เวลานานเกินกำหนด กรุณาลองลดรูปสมการหรือตรวจสอบรูปแบบโจทย์',
          });
        }
      }, timeoutMs);

      this.pending.set(id, { resolve, timer, inputLatex: latex });
      worker.postMessage({ type: 'solve', id, latex, angleMode });
    });
  }
}

export const sympyClient = new SympyClient();
