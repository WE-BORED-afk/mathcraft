import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const pyodideSrcDir = path.join(rootDir, 'node_modules', 'pyodide');
const pyodideDestDir = path.join(rootDir, 'public', 'pyodide');
const wheelsDir = path.join(pyodideDestDir, 'wheels');
const mathliveFontsSrc = path.join(rootDir, 'node_modules', 'mathlive', 'fonts');
const mathliveFontsDest = path.join(rootDir, 'public', 'mathlive', 'fonts');
const iconsDir = path.join(rootDir, 'public', 'icons');
const pylibsDir = path.join(rootDir, '.pylibs');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyDirRecursive(src, dest) {
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function setupPyodideRuntime() {
  if (!fs.existsSync(pyodideSrcDir)) {
    throw new Error(`node_modules/pyodide not found at ${pyodideSrcDir}`);
  }
  ensureDir(pyodideDestDir);
  const allowedExts = new Set(['.js', '.mjs', '.wasm', '.zip', '.json']);
  const copied = [];
  for (const entry of fs.readdirSync(pyodideSrcDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name);
    if (!allowedExts.has(ext)) continue;
    if (entry.name === 'package.json') continue;
    fs.copyFileSync(path.join(pyodideSrcDir, entry.name), path.join(pyodideDestDir, entry.name));
    copied.push(entry.name);
  }
  console.log(`[setup-offline-assets] Copied ${copied.length} Pyodide runtime files to public/pyodide/`);
  const required = ['pyodide.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip'];
  for (const req of required) {
    if (!fs.existsSync(path.join(pyodideDestDir, req))) {
      throw new Error(`Missing required Pyodide runtime file: ${req}`);
    }
  }
}

function resolvePythonBin() {
  for (const bin of ['python', 'python3']) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore' });
      return bin;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function parseWheelVersion(filename) {
  const parts = filename.split('-');
  const ver = parts[1] ?? '0';
  return ver.split('.').map((seg) => {
    const n = Number.parseInt(seg, 10);
    return Number.isFinite(n) ? n : 0;
  });
}

function compareVersions(a, b) {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function pickLatestWheels(files) {
  const byPkg = new Map();
  for (const file of files) {
    const pkg = file.split('-')[0].toLowerCase();
    const prev = byPkg.get(pkg);
    if (!prev || compareVersions(parseWheelVersion(file), parseWheelVersion(prev)) > 0) {
      byPkg.set(pkg, file);
    }
  }
  const latest = Array.from(byPkg.values()).sort();
  return [
    ...latest.filter((w) => w.startsWith('mpmath-')),
    ...latest.filter((w) => w.startsWith('sympy-')),
    ...latest.filter((w) => !w.startsWith('mpmath-') && !w.startsWith('sympy-')),
  ];
}

function setupSympyWheels() {
  ensureDir(wheelsDir);
  const existing = fs.readdirSync(wheelsDir).filter((f) => f.endsWith('.whl'));
  const hasMpmath = existing.some((f) => f.startsWith('mpmath-'));
  const hasSympy = existing.some((f) => f.startsWith('sympy-'));
  const pythonBin = resolvePythonBin();

  if (!hasMpmath || !hasSympy) {
    if (!pythonBin) {
      throw new Error('Neither "python" nor "python3" was found to download sympy & mpmath wheels.');
    }
    console.log(`[setup-offline-assets] Downloading pure-Python sympy & mpmath wheels using ${pythonBin}...`);
    execFileSync(
      pythonBin,
      ['-m', 'pip', 'download', '--only-binary=:all:', '--no-deps', 'mpmath', 'sympy', '-d', wheelsDir],
      { stdio: 'inherit' },
    );
  } else {
    console.log('[setup-offline-assets] SymPy & mpmath wheels already present in public/pyodide/wheels/');
  }

  const allWheels = fs.readdirSync(wheelsDir).filter((f) => f.endsWith('.whl')).sort();
  // Keep only the latest version per package and ensure mpmath loads before sympy
  const ordered = pickLatestWheels(allWheels);

  fs.writeFileSync(
    path.join(wheelsDir, 'manifest.json'),
    JSON.stringify({ wheels: ordered }, null, 2),
    'utf-8',
  );
  console.log('[setup-offline-assets] Wrote wheels manifest:', ordered);

  // Unpack wheels into .pylibs/ for local Python unit tests (skip in CI / Vercel or if python is absent)
  if (!process.env.CI && !process.env.VERCEL) {
    ensureDir(pylibsDir);
    const marker = path.join(pylibsDir, '.wheels-stamp');
    const stamp = ordered.join('|');
    const prevStamp = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf-8').trim() : '';
    if (prevStamp !== stamp) {
      if (!pythonBin) {
        console.log('[setup-offline-assets] Skipping .pylibs extraction (python/python3 unavailable).');
      } else {
        const pyScript = `
import os, sys, zipfile
wheels_dir = sys.argv[1]
dest_dir = sys.argv[2]
for name in sys.argv[3:]:
    with zipfile.ZipFile(os.path.join(wheels_dir, name), 'r') as zf:
        zf.extractall(dest_dir)
print("Extracted wheels to", dest_dir)
`;
        try {
          execFileSync(pythonBin, ['-c', pyScript, wheelsDir, pylibsDir, ...ordered], { stdio: 'inherit' });
          fs.writeFileSync(marker, stamp, 'utf-8');
        } catch (err) {
          console.log('[setup-offline-assets] Skipping .pylibs extraction (python unavailable):', err.message);
        }
      }
    }
  } else {
    console.log('[setup-offline-assets] CI/VERCEL detected: skipping .pylibs extraction.');
  }
}

function setupMathLiveFonts() {
  if (!fs.existsSync(mathliveFontsSrc)) {
    throw new Error(`MathLive fonts directory not found at ${mathliveFontsSrc}`);
  }
  copyDirRecursive(mathliveFontsSrc, mathliveFontsDest);
  const count = fs.readdirSync(mathliveFontsDest).length;
  console.log(`[setup-offline-assets] Copied ${count} MathLive font files to public/mathlive/fonts/`);
}

// Minimal CRC32 + PNG encoder for crisp geometric MathCraft icons
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // Rounded square mask
      const dx = Math.max(0, Math.abs(x - cx + 0.5) - (size / 2 - radius));
      const dy = Math.max(0, Math.abs(y - cy + 0.5) - (size / 2 - radius));
      const dist = Math.hypot(dx, dy);
      if (dist > radius) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Indigo -> Cyan diagonal gradient background
      const t = (x + y) / (2 * size);
      let r = Math.round(30 + (15 - 30) * t);
      let g = Math.round(41 + (23 - 41) * t);
      let b = Math.round(82 + (42 - 82) * t);

      // Subtle glowing inner circle
      const centerDist = Math.hypot(x - cx, y - cy) / size;
      if (centerDist < 0.36) {
        const gMix = (0.36 - centerDist) / 0.36;
        r = Math.round(r + 45 * gMix);
        g = Math.round(g + 60 * gMix);
        b = Math.round(b + 135 * gMix);
      }

      // Draw crisp geometric Sigma / integral-inspired "M" + "=" motif in white/cyan
      const nx = x / size;
      const ny = y / size;
      const stroke = 0.045;
      const inLeftBar = nx >= 0.24 && nx <= 0.24 + stroke && ny >= 0.28 && ny <= 0.72;
      const inRightBar = nx >= 0.76 - stroke && nx <= 0.76 && ny >= 0.28 && ny <= 0.72;
      const inLeftDiag = nx >= 0.24 && nx <= 0.5 && Math.abs((ny - 0.28) - ((nx - 0.24) * (0.28 / 0.26))) < stroke * 0.85;
      const inRightDiag = nx >= 0.5 && nx <= 0.76 && Math.abs((ny - 0.56) + ((nx - 0.5) * (0.28 / 0.26))) < stroke * 0.85;
      const inEqTop = nx >= 0.36 && nx <= 0.64 && ny >= 0.66 && ny <= 0.70;
      const inEqBot = nx >= 0.36 && nx <= 0.64 && ny >= 0.74 && ny <= 0.78;

      if (inLeftBar || inRightBar || inLeftDiag || inRightDiag) {
        r = 248;
        g = 250;
        b = 252;
      } else if (inEqTop || inEqBot) {
        r = 56;
        g = 189;
        b = 248;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function setupIcons() {
  ensureDir(iconsDir);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1e2952"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#818cf8"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <circle cx="256" cy="240" r="160" fill="#6366f1" opacity="0.16"/>
  <path d="M128 340 V156 L256 274 L384 156 V340" fill="none" stroke="#f8fafc" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="180" y="366" width="152" height="22" rx="11" fill="url(#accent)"/>
  <rect x="180" y="406" width="152" height="22" rx="11" fill="url(#accent)"/>
</svg>`;
  fs.writeFileSync(path.join(iconsDir, 'icon.svg'), svg, 'utf-8');
  fs.writeFileSync(path.join(iconsDir, 'icon-192.png'), renderIconPng(192));
  fs.writeFileSync(path.join(iconsDir, 'icon-512.png'), renderIconPng(512));
  console.log('[setup-offline-assets] Generated original MathCraft icons in public/icons/');
}

setupPyodideRuntime();
setupSympyWheels();
setupMathLiveFonts();
setupIcons();
console.log('[setup-offline-assets] All offline assets ready.');
