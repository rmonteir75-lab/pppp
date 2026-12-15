// Gera os icones PNG do PWA (192, 512, maskable 512 e apple 180) no build,
// sem nenhuma dependencia: so zlib do Node. Identidade SM Express:
// fundo navy #082140, "SM" branco, "EXPRESS" e filete dourados.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

// Fonte bitmap 5x7 (apenas as letras usadas)
const FONT = {
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  X: ['10001', '01010', '00100', '00100', '00100', '01010', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
};

const NAVY = [8, 33, 64, 255];
const GOLD = [250, 180, 0, 255];
const WHITE = [255, 255, 255, 255];

function drawIcon(size, safeScale) {
  const SS = 4;
  const big = drawIconRaw(size * SS, safeScale);
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) sum += big[((y * SS + j) * size * SS + x * SS + i) * 4 + c];
      px[(y * size + x) * 4 + c] = Math.round(sum / (SS * SS));
    }
  }
  return px;
}
function drawIconRaw(size, safeScale) {
  const px = new Uint8Array(size * size * 4);
  const set = (x, y, c) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = c[3];
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) set(x, y, NAVY);

  const u = (size / 512) * safeScale; // unidade de desenho
  const cx = size / 2;
  const rect = (x, y, w, h, c) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(Math.round(x + i), Math.round(y + j), c);
  };
  // Arco dourado no topo (swoosh simplificado)
  for (let x = -190 * u; x <= 190 * u; x += 1) {
    const t = x / (190 * u);
    const y = size * 0.30 - (1 - t * t) * 62 * u;
    rect(cx + x, y, Math.max(2, 3 * u), 20 * u, GOLD);
  }
  const text = (word, centerY, scale, color, spacing) => {
    const w = word.length * 5 * scale + (word.length - 1) * spacing;
    let x = cx - w / 2;
    for (const ch of word) {
      const glyph = FONT[ch];
      for (let r = 0; r < 7; r++)
        for (let c = 0; c < 5; c++)
          if (glyph[r][c] === '1') rect(x + c * scale, centerY - 3.5 * scale + r * scale, scale, scale, color);
      x += 5 * scale + spacing;
    }
  };
  text('SM', size * 0.47, 25 * u, WHITE, 20 * u);
  text('EXPRESS', size * 0.75, 10.5 * u, GOLD, 8 * u);
  rect(cx - 150 * u, size * 0.855, 300 * u, 9 * u, GOLD);
  return px;
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function toPng(size, px) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(px.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bits, RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const files = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.78],
  ['apple-touch-icon.png', 180, 1],
];
for (const [name, size, scale] of files) {
  writeFileSync(join(outDir, name), toPng(size, drawIcon(size, scale)));
  console.log('icone gerado:', name);
}
