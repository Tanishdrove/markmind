import { execSync } from 'child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join, relative } from 'path';
import zlib from 'zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function createZipFromDir(dirPath, outZipPath) {
  const files = collectFiles(dirPath);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const relPath = relative(dirPath, file).replace(/\\/g, '/');
    const nameBuf = Buffer.from(relPath, 'utf8');
    const raw = readFileSync(file);
    const compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8
    centralHeader.writeUInt16LE(8, 10); // deflate
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  writeFileSync(outZipPath, Buffer.concat([...localParts, centralDir, eocd]));
}

const root = process.cwd();

console.log('Building base bundle with Vite...');
execSync('npx vite build', { stdio: 'inherit', cwd: root });

console.log('Bundling content script as self-contained IIFE...');
execSync('npx esbuild src/content/index.ts --bundle --format=iife --target=es2022 --minify --outfile=dist/base/content.js', {
  stdio: 'inherit',
  cwd: root,
});

// Minimal valid RGBA PNG generator (solid indigo rounded-look badge)
function createSolidPng(size) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const raw = Buffer.alloc((size * 4 + 1) * size);
  const corner = size * 0.22;
  const pad = size * 0.06;

  function insideRoundedRect(px, py) {
    const x0 = pad, y0 = pad, x1 = size - pad, y1 = size - pad;
    if (px < x0 || px > x1 || py < y0 || py > y1) return false;
    const cx = Math.min(Math.max(px, x0 + corner), x1 - corner);
    const cy = Math.min(Math.max(py, y0 + corner), y1 - corner);
    return Math.hypot(px - cx, py - cy) <= corner;
  }

  function distToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  const rootX = size * 0.28, rootY = size * 0.5;
  const topX = size * 0.72, topY = size * 0.29;
  const botX = size * 0.72, botY = size * 0.71;
  const lineW = Math.max(1.1, size * 0.055);
  const nodeR = Math.max(1.8, size * 0.11);

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const cx = x + 0.5, cy = y + 0.5;
      if (!insideRoundedRect(cx, cy)) {
        raw[px + 3] = 0;
        continue;
      }

      // Indigo gradient background
      const grad = (x + y) / (2 * size);
      let r = Math.round(67 + grad * 35);
      let g = Math.round(56 + grad * 46);
      let b = Math.round(202 + grad * 40);

      const onBranch =
        distToSegment(cx, cy, rootX, rootY, topX, topY) <= lineW ||
        distToSegment(cx, cy, rootX, rootY, botX, botY) <= lineW;
      const onRootNode = Math.hypot(cx - rootX, cy - rootY) <= nodeR * 1.15;
      const onTopNode = Math.hypot(cx - topX, cy - topY) <= nodeR;
      const onBotNode = Math.hypot(cx - botX, cy - botY) <= nodeR;

      if (onRootNode) {
        r = 250; g = 204; b = 21; // Yellow highlight accent
      } else if (onTopNode) {
        r = 56; g = 189; b = 248; // Cyan node
      } else if (onBotNode) {
        r = 244; g = 114; b = 182; // Pink node
      } else if (onBranch) {
        r = 224; g = 231; b = 255; // Crisp white-indigo connector
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function packageTarget(targetName, manifestFile) {
  const targetDir = join(root, 'dist', targetName);
  rmSync(targetDir, { recursive: true, force: true });
  cpSync(join(root, 'dist', 'base'), targetDir, { recursive: true });
  cpSync(join(root, manifestFile), join(targetDir, 'manifest.json'));

  const iconsDir = join(targetDir, 'icons');
  mkdirSync(iconsDir, { recursive: true });
  for (const size of [16, 48, 128]) {
    writeFileSync(join(iconsDir, `icon${size}.png`), createSolidPng(size));
  }
  const zipPath = join(root, 'dist', `markmind-${targetName}.zip`);
  rmSync(zipPath, { force: true });
  createZipFromDir(targetDir, zipPath);
  console.log(`Packaged dist/${targetName} & dist/markmind-${targetName}.zip`);
}

packageTarget('chrome', 'manifest.chrome.json');
packageTarget('firefox', 'manifest.firefox.json');
