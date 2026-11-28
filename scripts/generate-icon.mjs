import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BUILD_DIR = path.resolve('build');
fs.mkdirSync(BUILD_DIR, { recursive: true });

// Original "Night Stadium Booth" icon (no GoFoot brand art): rounded pitch-night badge,
// scoreboard-green shield, and three illuminated tactical slider bars.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <rect x="8" y="8" width="240" height="240" rx="52" fill="#0b1015" stroke="#1e293b" stroke-width="8"/>
  <rect x="20" y="20" width="216" height="216" rx="42" fill="#0e141b"/>
  <path d="M128 38 L196 66 V126 C196 172 166 204 128 220 C90 204 60 172 60 126 V66 Z" fill="#065f46" stroke="#10b981" stroke-width="8" stroke-linejoin="round"/>
  <path d="M128 54 L182 76 V125 C182 162 158 189 128 203 C98 189 74 162 74 125 V76 Z" fill="#111820"/>
  <rect x="92" y="96" width="72" height="12" rx="6" fill="#334155"/>
  <rect x="92" y="96" width="52" height="12" rx="6" fill="#34d399"/>
  <circle cx="144" cy="102" r="9" fill="#f1f5f9"/>
  <rect x="92" y="126" width="72" height="12" rx="6" fill="#334155"/>
  <rect x="92" y="126" width="36" height="12" rx="6" fill="#10b981"/>
  <circle cx="128" cy="132" r="9" fill="#f1f5f9"/>
  <rect x="92" y="156" width="72" height="12" rx="6" fill="#334155"/>
  <rect x="92" y="156" width="60" height="12" rx="6" fill="#6ee7b7"/>
  <circle cx="152" cy="162" r="9" fill="#f1f5f9"/>
</svg>
`;

fs.writeFileSync(path.join(BUILD_DIR, 'icon.svg'), SVG, 'utf8');

function blendPixel(buf, size, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= size || y >= size || a <= 0) return;
  const idx = (y * size + x) * 4;
  const srcA = a / 255;
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function sdRoundedRect(px, py, cx, cy, hw, hh, radius) {
  const dx = Math.abs(px - cx) - hw + radius;
  const dy = Math.abs(py - cy) - hh + radius;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
}

function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function shieldPolygon(scale) {
  const pts = [
    [128, 38],
    [196, 66],
    [196, 126],
    [190, 158],
    [176, 184],
    [154, 205],
    [128, 220],
    [102, 205],
    [80, 184],
    [66, 158],
    [60, 126],
    [60, 66],
  ];
  return pts.map(([x, y]) => [x * scale, y * scale]);
}

function innerShieldPolygon(scale) {
  const pts = [
    [128, 52],
    [183, 75],
    [183, 125],
    [177, 152],
    [165, 175],
    [147, 192],
    [128, 205],
    [109, 192],
    [91, 175],
    [79, 152],
    [73, 125],
    [73, 75],
  ];
  return pts.map(([x, y]) => [x * scale, y * scale]);
}

function renderIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size / 256;
  const outerShield = shieldPolygon(s);
  const innerShield = innerShieldPolygon(s);

  const sliders = [
    { y: 102 * s, fillEnd: 144 * s, knobX: 144 * s, color: [52, 211, 153] },
    { y: 132 * s, fillEnd: 128 * s, knobX: 128 * s, color: [16, 185, 129] },
    { y: 162 * s, fillEnd: 152 * s, knobX: 152 * s, color: [110, 231, 183] },
  ];

  // 2x2 supersampling for smooth edges at all sizes (16..256)
  const samples = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rr = 0, gg = 0, bb = 0, aa = 0;
      for (const [ox, oy] of samples) {
        const px = x + ox;
        const py = y + oy;

        const dCard = sdRoundedRect(px, py, 128 * s, 128 * s, 120 * s, 120 * s, 52 * s);
        if (dCard > 0) continue;

        let r = 11, g = 16, b = 21; // #0b1015
        const dBorder = sdRoundedRect(px, py, 128 * s, 128 * s, 112 * s, 112 * s, 44 * s);
        if (dBorder > 0) {
          r = 30; g = 41; b = 59; // #1e293b
        } else {
          r = 14; g = 20; b = 27; // #0e141b
        }

        if (pointInPoly(px, py, outerShield)) {
          r = 16; g = 185; b = 129; // #10b981
          if (pointInPoly(px, py, innerShield)) {
            r = 17; g = 24; b = 32; // #111820
          }
        }

        for (const sl of sliders) {
          const trackDist = sdRoundedRect(px, py, 128 * s, sl.y, 36 * s, 6 * s, 6 * s);
          if (trackDist <= 0) {
            if (px <= sl.fillEnd) {
              [r, g, b] = sl.color;
            } else {
              r = 51; g = 65; b = 85; // #334155
            }
          }
          const knobDist = Math.hypot(px - sl.knobX, py - sl.y);
          if (knobDist <= 9.5 * s) {
            r = 241; g = 245; b = 249; // #f1f5f9
          }
        }

        rr += r;
        gg += g;
        bb += b;
        aa += 255;
      }

      if (aa > 0) {
        const cnt = aa / 255;
        blendPixel(
          buf,
          size,
          x,
          y,
          Math.round(rr / cnt),
          Math.round(gg / cnt),
          Math.round(bb / cnt),
          Math.round(aa / 4)
        );
      }
    }
  }
  return buf;
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(rgba, width, height) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function encodeIco(pngEntries) {
  const count = pngEntries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(count * 16);
  let offset = 6 + dir.length;
  for (let i = 0; i < count; i++) {
    const { size, png } = pngEntries[i];
    const base = i * 16;
    dir[base] = size >= 256 ? 0 : size;
    dir[base + 1] = size >= 256 ? 0 : size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += png.length;
  }
  return Buffer.concat([header, dir, ...pngEntries.map((e) => e.png)]);
}

const sizes = [16, 32, 48, 64, 128, 256];
const entries = sizes.map((size) => ({
  size,
  png: encodePng(renderIconRgba(size), size, size),
}));

const png256 = entries[entries.length - 1].png;
fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), png256);
fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), encodeIco(entries));
console.log(`Generated build/icon.svg, build/icon.png (${png256.length}B), build/icon.ico (${sizes.join(',')}px)`);
