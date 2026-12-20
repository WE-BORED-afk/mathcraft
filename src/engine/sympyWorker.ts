import solverPy from './solver.py?raw';

interface WorkerRequest {
  type: 'solve';
  id: string;
  latex: string;
  angleMode: 'DEG' | 'RAD';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let pyodideInstance: any = null;
let readyPromise: Promise<void> | null = null;

// Single-slot latest-wins queue so queued intermediate requests never pile up
let pendingLatest: WorkerRequest | null = null;
let isProcessing = false;

async function initPyodide(): Promise<void> {
  try {
    self.postMessage({ type: 'status', status: 'loading' });

    const pyodideUrl = new URL('/pyodide/pyodide.mjs', self.location.origin).href;
    const { loadPyodide } = await import(/* @vite-ignore */ pyodideUrl);
    const pyodide = await loadPyodide({
      indexURL: new URL('/pyodide/', self.location.origin).href,
    });

    const manifestUrl = new URL('/pyodide/wheels/manifest.json', self.location.origin).href;
    const manifestRes = await fetch(manifestUrl);
    if (!manifestRes.ok) {
      throw new Error(`ไม่พบไฟล์ manifest ของแพ็กเกจ (${manifestRes.status})`);
    }
    const manifest = (await manifestRes.json()) as { wheels: string[] };

    for (const wheelName of manifest.wheels) {
      const wheelUrl = new URL(`/pyodide/wheels/${wheelName}`, self.location.origin).href;
      const wheelRes = await fetch(wheelUrl);
      if (!wheelRes.ok) {
        throw new Error(`โหลดแพ็กเกจ ${wheelName} ไม่สำเร็จ (${wheelRes.status})`);
      }
      const buf = await wheelRes.arrayBuffer();
      pyodide.unpackArchive(buf, 'wheel', { extractDir: '/offline_pkgs' });
    }

    await pyodide.runPythonAsync(`
import sys
if '/offline_pkgs' not in sys.path:
    sys.path.insert(0, '/offline_pkgs')
import mpmath
import sympy
`);

    await pyodide.runPythonAsync(solverPy);
    pyodideInstance = pyodide;
    self.postMessage({ type: 'status', status: 'ready' });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    pyodideInstance = null;
    readyPromise = null;
    self.postMessage({ type: 'status', status: 'error', error: message });
    throw err;
  }
}

function ensureReady(): Promise<void> {
  if (pyodideInstance) return Promise.resolve();
  if (!readyPromise) {
    readyPromise = initPyodide();
    // Prevent unhandled rejection at module/worker level; callers awaiting readyPromise still receive rejection
    readyPromise.catch(() => {});
  }
  return readyPromise;
}

// Kick off eager Pyodide initialization on worker startup
void ensureReady().catch(() => {});

async function processQueue(): Promise<void> {
  if (isProcessing) return;
  isProcessing = true;
  try {
    while (pendingLatest) {
      const msg = pendingLatest;
      pendingLatest = null;

      try {
        await ensureReady();

        // If a newer request superseded this one while waiting for init, skip it
        if (pendingLatest) {
          self.postMessage({ type: 'result', id: msg.id, cancelled: true });
          continue;
        }

        // Invoke solve_latex(latex, angle_mode) directly without shared mutable Python globals
        const solveFn = pyodideInstance.globals.get('solve_latex');
        let jsonStr: string;
        try {
          jsonStr = String(solveFn(msg.latex, msg.angleMode));
        } finally {
          if (solveFn && typeof solveFn.destroy === 'function') {
            solveFn.destroy();
          }
        }

        self.postMessage({ type: 'result', id: msg.id, jsonStr });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        self.postMessage({
          type: 'result',
          id: msg.id,
          error: message,
        });
      }
    }
  } finally {
    isProcessing = false;
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'solve') return;

  // Drop any queued-but-unstarted intermediate request in favor of the latest input
  if (pendingLatest) {
    self.postMessage({ type: 'result', id: pendingLatest.id, cancelled: true });
  }
  pendingLatest = msg;
  void processQueue();
};
