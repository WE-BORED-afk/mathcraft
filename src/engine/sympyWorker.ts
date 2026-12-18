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
    self.postMessage({ type: 'status', status: 'error', error: message });
    throw err;
  }
}

readyPromise = initPyodide();

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'solve') return;

  try {
    if (!readyPromise) {
      readyPromise = initPyodide();
    }
    await readyPromise;

    pyodideInstance.globals.set('_mc_latex', msg.latex);
    pyodideInstance.globals.set('_mc_angle', msg.angleMode);
    const jsonStr = (await pyodideInstance.runPythonAsync(
      'solve_latex(_mc_latex, _mc_angle)',
    )) as string;

    self.postMessage({ type: 'result', id: msg.id, jsonStr });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({
      type: 'result',
      id: msg.id,
      error: message,
    });
  }
};
