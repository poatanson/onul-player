// 외부 이미지 없이 앱 아이콘(build/icon.ico, build/icon.png)을 그린다.
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const out = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'build');
const SAMPLES = 4;

const roundedBox = (x, y, cx, cy, hw, hh, r) => {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const inTriangle = (x, y, [[ax, ay], [bx, by], [cx, cy]]) => {
  const side = (px, py, qx, qy) => (x - qx) * (py - qy) - (px - qx) * (y - qy);
  const d = [side(ax, ay, bx, by), side(bx, by, cx, cy), side(cx, cy, ax, ay)];
  return d.every((v) => v >= 0) || d.every((v) => v <= 0);
};

/** 0~1 좌표의 색. 투명하면 null */
function color(x, y) {
  if (roundedBox(x, y, 0.5, 0.5, 0.47, 0.47, 0.2) > 0) return null;
  if (inTriangle(x, y, [[0.36, 0.22], [0.36, 0.66], [0.74, 0.44]])) return [240, 169, 59];
  if (roundedBox(x, y, 0.5, 0.79, 0.27, 0.028, 0.028) <= 0) return x < 0.55 ? [240, 169, 59] : [84, 88, 98];
  return [20, 22, 26];
}

function render(size) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, hits = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const c = color((x + (sx + 0.5) / SAMPLES) / size, (y + (sy + 0.5) / SAMPLES) / size);
          if (c) { r += c[0]; g += c[1]; b += c[2]; hits++; }
        }
      }
      const i = (y * size + x) * 4;
      if (hits > 0) {
        rgba[i] = r / hits;
        rgba[i + 1] = g / hits;
        rgba[i + 2] = b / hits;
        rgba[i + 3] = (hits / (SAMPLES * SAMPLES)) * 255;
      }
    }
  }
  return rgba;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (data) => {
  let c = 0xffffffff;
  for (const byte of data) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function png(size, rgba) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const buffer = Buffer.alloc(body.length + 8);
    buffer.writeUInt32BE(data.length, 0);
    body.copy(buffer, 4);
    buffer.writeUInt32BE(crc(body), body.length + 4);
    return buffer;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
/** NSIS와 옛 프로그램도 읽을 수 있는 32비트 비트맵 */
function dib(size, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = ((size - 1 - y) * size + x) * 4;
      const d = (y * size + x) * 4;
      pixels.set([rgba[s + 2], rgba[s + 1], rgba[s], rgba[s + 3]], d);
    }
  }
  const mask = Buffer.alloc((Math.ceil(size / 32) * 4) * size);
  return Buffer.concat([header, pixels, mask]);
}

const sizes = [256, 128, 64, 48, 32, 24, 16];
const images = sizes.map((size) => {
  const rgba = render(size);
  return size === 256 ? png(size, rgba) : dib(size, rgba);
});
const directory = Buffer.alloc(6 + 16 * sizes.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
images.forEach((image, i) => {
  const p = 6 + i * 16;
  directory[p] = directory[p + 1] = sizes[i] & 255;
  directory.writeUInt16LE(1, p + 4);
  directory.writeUInt16LE(32, p + 6);
  directory.writeUInt32LE(image.length, p + 8);
  directory.writeUInt32LE(offset, p + 12);
  offset += image.length;
});
writeFileSync(join(out, 'icon.ico'), Buffer.concat([directory, ...images]));
writeFileSync(join(out, 'icon.png'), png(512, render(512)));
console.log('아이콘을 만들었습니다: build/icon.ico, build/icon.png');
