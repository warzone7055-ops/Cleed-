// Pure Node.js HD 128x128 animated GIF89a encoder for CleedBot's 25 monochrome emojis.
// Uses signed-distance-field (SDF) anti-aliasing against a 16-shade grayscale ramp (index 0 transparent)
// so every icon looks razor-sharp with zero color tint (no brown, no purple, no muddy pixels).

const PALETTE = [
  [0x00, 0x00, 0x00], // 0: transparent
  [0x09, 0x09, 0x0b], // 1: obsidian
  [0x18, 0x18, 0x1b], // 2: deep charcoal
  [0x27, 0x27, 0x2a], // 3: charcoal
  [0x3f, 0x3f, 0x46], // 4: graphite
  [0x52, 0x52, 0x5b], // 5: slate
  [0x68, 0x68, 0x71], // 6: mid gray
  [0x7d, 0x7d, 0x87], // 7: steel
  [0x94, 0x94, 0x9e], // 8: light steel
  [0xaa, 0xaa, 0xb3], // 9: brushed silver
  [0xbf, 0xbf, 0xc7], // 10: silver
  [0xd4, 0xd4, 0xd8], // 11: pale silver
  [0xe4, 0xe4, 0xe7], // 12: mist
  [0xef, 0xef, 0xf2], // 13: frost
  [0xf7, 0xf7, 0xf9], // 14: soft white
  [0xff, 0xff, 0xff], // 15: pure white
];

function lzwEncode(indices, minCodeSize = 4) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let dict = new Map();
  let nextCode = eoiCode + 1;

  const resetDict = () => {
    dict = new Map();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  const bytes = [];
  let bitBuf = 0;
  let bitCount = 0;
  const emit = (code) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  resetDict();
  emit(clearCode);

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
    } else {
      emit(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > 1 << codeSize && codeSize < 12) codeSize++;
      } else {
        emit(clearCode);
        resetDict();
      }
      prefix = k;
    }
  }
  emit(prefix);
  emit(eoiCode);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);

  const blocks = [minCodeSize];
  for (let i = 0; i < bytes.length; i += 255) {
    const slice = bytes.slice(i, i + 255);
    blocks.push(slice.length, ...slice);
  }
  blocks.push(0);
  return Buffer.from(blocks);
}

// Smooth grayscale canvas with SDF anti-aliased blending (coordinates normalized to 0..100).
function makeCanvas(size = 128) {
  const shade = new Float32Array(size * size); // 0..1 luminance
  const alpha = new Float32Array(size * size); // 0..1 coverage
  const scale = size / 100;

  const paintSDF = (x0, y0, x1, y1, distFn, lumFn) => {
    const px0 = Math.max(0, Math.floor(x0 * scale) - 2);
    const py0 = Math.max(0, Math.floor(y0 * scale) - 2);
    const px1 = Math.min(size - 1, Math.ceil(x1 * scale) + 2);
    const py1 = Math.min(size - 1, Math.ceil(y1 * scale) + 2);
    const aa = 1.0 / scale; // ~1px feather
    for (let py = py0; py <= py1; py++) {
      const y = (py + 0.5) / scale;
      for (let px = px0; px <= px1; px++) {
        const x = (px + 0.5) / scale;
        const d = distFn(x, y);
        if (d > aa) continue;
        const cov = d <= -aa ? 1 : (aa - d) / (2 * aa);
        if (cov <= 0.01) continue;
        const idx = py * size + px;
        const lum = Math.max(0, Math.min(1, typeof lumFn === 'function' ? lumFn(x, y, d) : lumFn));
        const prevA = alpha[idx];
        const outA = cov + prevA * (1 - cov);
        if (outA > 0) {
          shade[idx] = (lum * cov + shade[idx] * prevA * (1 - cov)) / outA;
          alpha[idx] = outA;
        }
      }
    }
  };

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  const disc = (cx, cy, r, lum) =>
    paintSDF(cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1, (x, y) => Math.hypot(x - cx, y - cy) - r, lum);

  const ring = (cx, cy, r, thick, lum) =>
    paintSDF(
      cx - r - thick - 1,
      cy - r - thick - 1,
      cx + r + thick + 1,
      cy + r + thick + 1,
      (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) - thick * 0.5,
      lum
    );

  const roundRect = (x, y, w, h, r, lum) => {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const bx = w * 0.5 - r;
    const by = h * 0.5 - r;
    paintSDF(
      x - 1,
      y - 1,
      x + w + 1,
      y + h + 1,
      (px, py) => {
        const dx = Math.abs(px - cx) - bx;
        const dy = Math.abs(py - cy) - by;
        return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
      },
      lum
    );
  };

  const capsule = (x0, y0, x1, y1, thick, lum) => {
    const vx = x1 - x0;
    const vy = y1 - y0;
    const len2 = vx * vx + vy * vy || 1;
    const pad = thick * 0.5 + 2;
    paintSDF(
      Math.min(x0, x1) - pad,
      Math.min(y0, y1) - pad,
      Math.max(x0, x1) + pad,
      Math.max(y0, y1) + pad,
      (x, y) => {
        const t = clamp01(((x - x0) * vx + (y - y0) * vy) / len2);
        return Math.hypot(x - (x0 + vx * t), y - (y0 + vy * t)) - thick * 0.5;
      },
      lum
    );
  };

  const clearDisc = (cx, cy, r) => {
    const px0 = Math.max(0, Math.floor((cx - r - 1) * scale));
    const py0 = Math.max(0, Math.floor((cy - r - 1) * scale));
    const px1 = Math.min(size - 1, Math.ceil((cx + r + 1) * scale));
    const py1 = Math.min(size - 1, Math.ceil((cy + r + 1) * scale));
    for (let py = py0; py <= py1; py++) {
      const y = (py + 0.5) / scale;
      for (let px = px0; px <= px1; px++) {
        const x = (px + 0.5) / scale;
        if (Math.hypot(x - cx, y - cy) < r) {
          const idx = py * size + px;
          alpha[idx] = 0;
          shade[idx] = 0;
        }
      }
    }
  };

  const clearRect = (x, y, w, h) => {
    const px0 = Math.max(0, Math.floor(x * scale));
    const py0 = Math.max(0, Math.floor(y * scale));
    const px1 = Math.min(size - 1, Math.ceil((x + w) * scale));
    const py1 = Math.min(size - 1, Math.ceil((y + h) * scale));
    for (let py = py0; py <= py1; py++) {
      for (let px = px0; px <= px1; px++) {
        const idx = py * size + px;
        alpha[idx] = 0;
        shade[idx] = 0;
      }
    }
  };

  const badge = (cx = 50, cy = 50, r = 42, fillLum = 0.14, rimLum = 0.85) => {
    disc(cx, cy, r, (_, y) => fillLum + (1 - y / 100) * 0.18);
    ring(cx, cy, r - 2.2, 3.2, (_, y) => rimLum - (y / 100) * 0.35);
  };

  const sparkle = (cx, cy, r, lum = 1.0) => {
    paintSDF(
      cx - r - 1,
      cy - r - 1,
      cx + r + 1,
      cy + r + 1,
      (x, y) => {
        const dx = Math.abs(x - cx) / r;
        const dy = Math.abs(y - cy) / r;
        return (Math.pow(dx, 0.55) + Math.pow(dy, 0.55) - 1.0) * r * 0.45;
      },
      lum
    );
  };

  const toIndices = () => {
    const out = new Uint8Array(size * size);
    for (let i = 0; i < out.length; i++) {
      if (alpha[i] < 0.38) {
        out[i] = 0;
      } else {
        const idx = Math.round(clamp01(shade[i]) * 14) + 1;
        out[i] = Math.min(15, Math.max(1, idx));
      }
    }
    return out;
  };

  return { disc, ring, roundRect, capsule, clearDisc, clearRect, badge, sparkle, paintSDF, toIndices };
}

function drawEmojiFrame(name, frame, totalFrames, size = 128) {
  const c = makeCanvas(size);
  const t = (frame / totalFrames) * Math.PI * 2;
  const bob = Math.sin(t) * 3.8;
  const pulse = (Math.sin(t) + 1) / 2;

  switch (name) {
    case 'cleed_shield': {
      const sh = 1 + pulse * 0.04;
      c.ring(50, 50, 41 + pulse * 3, 2.2, 0.65);
      c.paintSDF(
        14, 12, 86, 90,
        (x, y) => {
          const sx = (x - 50) / sh;
          const sy = (y - 16) / sh;
          if (sy < 0) return Math.hypot(sx, sy) - 29;
          if (sy > 68) return sy - 68;
          const hw = sy < 30 ? 29 : Math.max(0, 29 * Math.cos(((sy - 30) / 38) * Math.PI * 0.5));
          return Math.max(Math.abs(sx) - hw, sy - 68);
        },
        (x, y) => 0.14 + (x < 50 ? 0.14 : 0.04) + (1 - y / 100) * 0.22
      );
      c.paintSDF(
        20, 18, 80, 82,
        (x, y) => {
          const sx = (x - 50) / sh;
          const sy = (y - 22) / sh;
          if (sy < 0 || sy > 56) return 10;
          const hw = sy < 24 ? 22 : Math.max(0, 22 * Math.cos(((sy - 24) / 32) * Math.PI * 0.5));
          return Math.max(Math.abs(sx) - hw, Math.abs(hw - Math.abs(sx)) > 3.2 ? 10 : -1);
        },
        0.92
      );
      c.capsule(50, 26, 50, 72, 4.5, 0.96);
      c.sparkle(36 + pulse * 24, 34, 9 + pulse * 3, 1.0);
      break;
    }
    case 'cleed_crown': {
      const y = 32 + bob;
      c.roundRect(18, y + 32, 64, 15, 6, (_, py) => 0.22 + (1 - (py - y) / 50) * 0.65);
      c.capsule(22, y + 34, 18, y + 4, 10, 0.88);
      c.capsule(50, y + 34, 50, y - 6, 11, 0.98);
      c.capsule(78, y + 34, 82, y + 4, 10, 0.88);
      c.capsule(18, y + 4, 36, y + 24, 9, 0.72);
      c.capsule(36, y + 24, 50, y - 6, 9, 0.92);
      c.capsule(50, y - 6, 64, y + 24, 9, 0.92);
      c.capsule(64, y + 24, 82, y + 4, 9, 0.72);
      c.disc(18, y + 2, 6.2, 1.0);
      c.disc(50, y - 8, 7.2, 0.85 + pulse * 0.15);
      c.disc(82, y + 2, 6.2, 1.0);
      c.disc(50, y + 39.5, 3.8, 0.12);
      break;
    }
    case 'cleed_lock': {
      const drop = pulse > 0.65 ? 3 : 0;
      c.ring(50, 36 + drop, 19, 8.2, 0.88);
      c.roundRect(22, 40, 56, 46, 11, (_, y) => 0.16 + (1 - y / 90) * 0.22);
      c.roundRect(26, 44, 48, 38, 8, (_, y) => 0.78 - (y / 120) * 0.45);
      c.disc(50, 60, 6.2, 0.1);
      c.capsule(50, 62, 50, 74, 5.2, 0.1);
      break;
    }
    case 'cleed_unlock': {
      const lift = pulse * 6;
      c.ring(60, 32 - lift * 0.5, 18, 8, 0.88);
      c.clearRect(35, 34 - lift * 0.5, 14, 16);
      c.roundRect(22, 40, 56, 46, 11, (_, y) => 0.16 + (1 - y / 90) * 0.22);
      c.roundRect(26, 44, 48, 38, 8, (_, y) => 0.88 - (y / 120) * 0.4);
      c.disc(50, 60, 6.2, 0.1);
      c.capsule(50, 62, 50, 74, 5.2, 0.1);
      break;
    }
    case 'cleed_warn': {
      const s = 1 + pulse * 0.04;
      c.paintSDF(
        10, 10, 90, 90,
        (x, y) => {
          const cy = (y - 16) / s;
          const hw = (cy / 68) * 38;
          return Math.max(Math.abs(x - 50) - hw, -cy, cy - 68) - 4;
        },
        (_, y) => 0.18 + (1 - y / 100) * 0.75
      );
      c.capsule(50, 36, 50, 58, 7.5, 0.08);
      c.disc(50, 71, 4.8, 0.08);
      break;
    }
    case 'cleed_ban': {
      const a = Math.sin(t) * 0.4;
      const dx = Math.sin(a) * 20;
      const dy = Math.cos(a) * 20;
      c.capsule(26, 78, 50 + dx * 0.7, 46 - dy * 0.5, 9, 0.55);
      c.capsule(30 + dx * 0.4, 28, 72 + dx * 0.4, 54, 18, 0.15);
      c.capsule(34 + dx * 0.4, 30, 68 + dx * 0.4, 52, 12, 0.92);
      c.capsule(20, 82, 58, 82, 8, 0.72);
      break;
    }
    case 'cleed_kick': {
      const shift = bob * 1.8;
      c.capsule(20, 38, 38 + shift, 38, 5.5, 0.55);
      c.capsule(14, 52, 34 + shift, 52, 5.5, 0.78);
      c.capsule(22, 66, 40 + shift, 66, 5.5, 0.55);
      c.roundRect(42 + shift * 0.6, 28, 22, 36, 7, 0.85);
      c.roundRect(42 + shift * 0.6, 54, 42, 18, 8, 0.96);
      c.roundRect(42 + shift * 0.6, 66, 42, 6, 3, 0.25);
      break;
    }
    case 'cleed_quarantine': {
      c.ring(50, 50, 41, 6.5, 0.92);
      for (let i = 0; i < 3; i++) {
        const a = t + (i * Math.PI * 2) / 3;
        const px = 50 + Math.cos(a) * 21;
        const py = 50 + Math.sin(a) * 21;
        c.disc(px, py, 11.5, 0.92);
        c.clearDisc(px, py, 5.2);
      }
      c.disc(50, 50, 10, 0.16);
      c.disc(50, 50, 5.2, 1.0);
      break;
    }
    case 'cleed_bot': {
      c.capsule(50, 14 + bob * 0.3, 50, 29, 5.5, 0.75);
      c.disc(50, 14 + bob * 0.3, 6.5, 0.88 + pulse * 0.12);
      c.roundRect(16, 28, 68, 52, 14, (_, y) => 0.16 + (1 - y / 90) * 0.2);
      c.roundRect(21, 33, 58, 42, 10, 0.9);
      c.roundRect(28, 42, 44, 22, 7, 0.1);
      if (frame === 3) {
        c.capsule(36, 53, 44, 53, 3.2, 0.95);
        c.capsule(56, 53, 64, 53, 3.2, 0.95);
      } else {
        c.disc(40, 53, 5.4, 0.96);
        c.disc(60, 53, 5.4, 0.96);
      }
      break;
    }
    case 'cleed_staff': {
      c.badge(50, 50, 42, 0.14, 0.9);
      c.sparkle(50, 50, 22 + pulse * 5, 1.0);
      c.disc(50, 50, 6.5, 0.18);
      break;
    }
    case 'cleed_check': {
      c.badge(50, 50, 42, 0.16, 0.92);
      const prog = Math.min(1, (frame + 2) / totalFrames);
      c.capsule(30, 52, 44, 66, 9, 1.0);
      if (prog > 0.3) {
        const u = Math.min(1, (prog - 0.3) / 0.7);
        c.capsule(44, 66, 44 + (72 - 44) * u, 66 + (34 - 66) * u, 9, 1.0);
      }
      break;
    }
    case 'cleed_cross': {
      const sh = Math.sin(t * 2) * 2.5;
      c.badge(50 + sh, 50, 41, 0.15, 0.88);
      c.capsule(34 + sh, 34, 66 + sh, 66, 8.5, 1.0);
      c.capsule(66 + sh, 34, 34 + sh, 66, 8.5, 1.0);
      break;
    }
    case 'cleed_arrow': {
      const sx = bob * 2.2;
      c.capsule(18 + sx, 50, 68 + sx, 50, 10, 0.22);
      c.capsule(48 + sx, 28, 72 + sx, 50, 10, 0.92);
      c.capsule(48 + sx, 72, 72 + sx, 50, 10, 0.92);
      break;
    }
    case 'cleed_dot': {
      const r = 18 + pulse * 5;
      c.ring(50, 50, r + 14, 5, 0.72);
      c.disc(50, 50, r, 0.95);
      c.disc(44, 43, r * 0.32, 0.18);
      break;
    }
    case 'cleed_honey': {
      c.roundRect(30, 18, 40, 13, 5, 0.25);
      c.roundRect(22, 30, 56, 54, 15, (_, y) => 0.92 - (y / 110) * 0.45);
      c.roundRect(28, 36, 44, 11, 5, 1.0);
      const drip = (frame * 3.5) % 24;
      c.capsule(64, 40, 64, 54 + drip * 0.7, 8, 0.22);
      c.disc(64, 56 + drip * 0.9, 5.2, 0.22);
      break;
    }
    case 'cleed_owl': {
      c.disc(50, 56, 29, 0.22);
      c.disc(50, 38, 24, 0.35);
      c.capsule(30, 24, 24, 12, 8, 0.2);
      c.capsule(70, 24, 76, 12, 8, 0.2);
      c.disc(39, 39, 10.5, 0.98);
      c.disc(61, 39, 10.5, 0.98);
      if (frame !== 4) {
        c.disc(39, 39, 5, 0.08);
        c.disc(61, 39, 5, 0.08);
        c.disc(37, 37, 1.8, 1.0);
        c.disc(59, 37, 1.8, 1.0);
      } else {
        c.capsule(32, 39, 46, 39, 3.2, 0.08);
        c.capsule(54, 39, 68, 39, 3.2, 0.08);
      }
      c.capsule(46, 49, 50, 58, 4.5, 0.88);
      c.capsule(54, 49, 50, 58, 4.5, 0.88);
      break;
    }
    case 'cleed_jail': {
      const sh = frame % 2 === 0 ? 1.5 : -1.5;
      c.roundRect(14, 16, 72, 10, 4, 0.16);
      c.roundRect(14, 74, 72, 10, 4, 0.16);
      for (const x of [24, 41, 58, 75]) {
        c.roundRect(x - 3.6 + sh, 16, 7.2, 68, 3.5, 0.78);
        c.roundRect(x - 1.2 + sh, 18, 2.4, 64, 1, 1.0);
      }
      break;
    }
    case 'cleed_raid': {
      const r1 = 12 + ((frame * 5.2) % 34);
      const r2 = 12 + (((frame + 4) * 5.2) % 34);
      c.ring(50, 50, r1, 4.2, 0.85);
      c.ring(50, 50, r2, 3.5, 0.52);
      c.disc(50, 50, 10, 0.16);
      c.disc(50, 50, 5, 1.0);
      break;
    }
    case 'cleed_night': {
      c.disc(46, 52, 31, 0.88);
      c.clearDisc(62, 42, 26);
      c.sparkle(74, 24, 8 + pulse * 3, 1.0);
      c.sparkle(78, 66, 6 + (1 - pulse) * 2.5, 0.82);
      break;
    }
    case 'cleed_panic': {
      const bright = frame % 2 === 0 ? 1.0 : 0.62;
      c.roundRect(22, 66, 56, 16, 6, 0.22);
      c.roundRect(30, 34, 40, 34, 16, bright);
      c.capsule(50, 12, 50, 25, 6, bright);
      c.capsule(16, 30, 26, 37, 6, bright);
      c.capsule(84, 30, 74, 37, 6, bright);
      break;
    }
    case 'cleed_vc': {
      const bars = [
        20 + Math.sin(t) * 14,
        42 + Math.cos(t) * 18,
        54 + Math.sin(t + 1.5) * 14,
        36 + Math.cos(t + 1.2) * 18,
        18 + Math.sin(t + 2.4) * 10,
      ];
      bars.forEach((h, i) => {
        const hh = Math.max(14, h * 1.15);
        c.roundRect(14 + i * 15.5, 50 - hh / 2, 10, hh, 5, i % 2 === 0 ? 0.35 : 0.92);
      });
      break;
    }
    case 'cleed_role': {
      c.badge(50, 50, 41, 0.16, 0.9);
      c.ring(50, 50, 22, 6, 0.85);
      c.disc(50 + Math.cos(t) * 22, 50 + Math.sin(t) * 22, 6.5, 1.0);
      c.disc(50, 50, 7, 0.95);
      break;
    }
    case 'cleed_channel': {
      c.capsule(36, 18 + bob * 0.4, 28, 82 + bob * 0.4, 9.5, 0.72);
      c.capsule(70, 18 - bob * 0.4, 62, 82 - bob * 0.4, 9.5, 0.72);
      c.capsule(16, 37, 84, 37, 9.5, 0.96);
      c.capsule(14, 63, 82, 63, 9.5, 0.96);
      break;
    }
    case 'cleed_sparkle': {
      c.sparkle(48, 52, 26 + pulse * 6, 0.96);
      c.sparkle(24, 24, 10 + (1 - pulse) * 4, 0.52);
      c.sparkle(76, 74, 10 + pulse * 4, 0.75);
      break;
    }
    case 'cleed_loading':
    default: {
      c.ring(50, 50, 36, 9, 0.25);
      for (let s = 0; s < 7; s++) {
        const a = t - s * 0.34;
        c.disc(50 + Math.cos(a) * 36, 50 + Math.sin(a) * 36, 6.2 - s * 0.45, 1.0 - s * 0.1);
      }
      break;
    }
  }

  return c.toIndices();
}

/**
 * Encodes a crisp HD animated multi-frame GIF89a Buffer for a named CleedBot emoji.
 */
export function encodeAnimatedEmojiGif(name, { size = 128, frames = 8, delayCs = 10 } = {}) {
  const parts = [];
  parts.push(Buffer.from('GIF89a', 'ascii'));

  const lsd = Buffer.alloc(7);
  lsd.writeUInt16LE(size, 0);
  lsd.writeUInt16LE(size, 2);
  lsd.writeUInt8(0b1_011_0_011, 4); // GCT 16 colors
  lsd.writeUInt8(0, 5);
  lsd.writeUInt8(0, 6);
  parts.push(lsd);

  const gct = Buffer.alloc(16 * 3);
  for (let i = 0; i < 16; i++) {
    const [r, g, b] = PALETTE[i];
    gct[i * 3] = r;
    gct[i * 3 + 1] = g;
    gct[i * 3 + 2] = b;
  }
  parts.push(gct);

  parts.push(Buffer.from([
    0x21, 0xff, 0x0b,
    0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
    0x03, 0x01, 0x00, 0x00, 0x00,
  ]));

  for (let f = 0; f < frames; f++) {
    const gce = Buffer.alloc(8);
    gce[0] = 0x21;
    gce[1] = 0xf9;
    gce[2] = 0x04;
    gce[3] = 0x09; // disposal=2, transparent=1
    gce.writeUInt16LE(delayCs, 4);
    gce[6] = 0;
    gce[7] = 0;
    parts.push(gce);

    const desc = Buffer.alloc(10);
    desc[0] = 0x2c;
    desc.writeUInt16LE(0, 1);
    desc.writeUInt16LE(0, 3);
    desc.writeUInt16LE(size, 5);
    desc.writeUInt16LE(size, 7);
    desc[9] = 0;
    parts.push(desc);

    const framePixels = drawEmojiFrame(name, f, frames, size);
    parts.push(lzwEncode(framePixels, 4));
  }

  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}
