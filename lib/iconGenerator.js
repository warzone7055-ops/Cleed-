import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { crc32 } from './zipBuilder.js';

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderShieldPng(size, { maskable = false } = {}) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  const padScale = maskable ? 0.62 : 0.78;
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      // Smooth espresso gradient background
      const gx = x / size;
      const gy = y / size;
      let r = 0x3b + (1 - gy) * 0x22 + gx * 0x0c;
      let g = 0x24 + (1 - gy) * 0x16 + gx * 0x08;
      let b = 0x18 + (1 - gy) * 0x0f + gx * 0x05;

      // Normalized shield coords
      const nx = (x - cx) / (size * 0.5 * padScale);
      const ny = (y - cy) / (size * 0.5 * padScale);

      // Shield envelope equation
      const topLimit = -0.82 + Math.abs(nx) * 0.24;
      const sideLimit = ny < 0.08
        ? 0.76
        : Math.max(0, 0.76 - ((ny - 0.08) / 0.86) * 0.76);
      const inOuter = ny >= topLimit && ny <= 0.94 && Math.abs(nx) <= sideLimit;
      const inInner = ny >= topLimit + 0.14 && ny <= 0.76 && Math.abs(nx) <= Math.max(0, sideLimit - 0.14);

      if (inOuter) {
        if (!inInner) {
          // Brushed bronze rim
          r = 0xd8 - Math.abs(nx) * 0x30 + (1 - gy) * 0x18;
          g = 0xac - Math.abs(nx) * 0x2a + (1 - gy) * 0x14;
          b = 0x82 - Math.abs(nx) * 0x22 + (1 - gy) * 0x0c;
        } else {
          // Center warm espresso inner shield with vertical bronze crest
          if (Math.abs(nx) < 0.13 && ny > -0.25 && ny < 0.58) {
            r = 0xe3; g = 0xbb; b = 0x94;
          } else if (ny < -0.18 && Math.abs(nx) < 0.42 - (ny + 0.55) * 0.22) {
            r = 0xc9; g = 0x99; b = 0x6c;
          } else {
            r = 0x4b; g = 0x2f; b = 0x20;
          }
        }
      }

      const idx = y * stride + 1 + x * 4;
      raw[idx] = Math.max(0, Math.min(255, Math.round(r)));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      raw[idx + 3] = 255;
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

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function ensurePwaIcons(publicDir) {
  const specs = [
    { name: 'pwa-192x192.png', size: 192, maskable: false },
    { name: 'pwa-512x512.png', size: 512, maskable: false },
    { name: 'pwa-maskable-512x512.png', size: 512, maskable: true },
    { name: 'apple-touch-icon.png', size: 180, maskable: false },
  ];
  for (const spec of specs) {
    const out = path.join(publicDir, spec.name);
    if (!fs.existsSync(out)) {
      fs.writeFileSync(out, renderShieldPng(spec.size, { maskable: spec.maskable }));
    }
  }
}
