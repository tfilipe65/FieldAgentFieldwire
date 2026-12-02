// Draws the app icon (blue rounded square with a white F) as a 1024x1024 PNG: scripts/app-icon.png.
// `npx tauri icon scripts/app-icon.png` then makes every size and the .ico / .icns from it.
import { deflateSync } from "zlib";
import { writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const N = 1024;
const px = Buffer.alloc(N * N * 4);
const blue = [0x1f, 0x7a, 0xe0], white = [255, 255, 255];
const R = 224; // corner radius
const inRound = (x, y) => {
  const cx = x < R ? R : x > N - 1 - R ? N - 1 - R : x;
  const cy = y < R ? R : y > N - 1 - R ? N - 1 - R : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= R * R;
};
// the "F" in 256-unit design coordinates, scaled by 4
const F = [[82, 60, 186, 94], [82, 94, 120, 196], [120, 126, 174, 160]].map((r) => r.map((v) => v * 4));
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const i = (y * N + x) * 4;
  if (!inRound(x, y)) continue;
  const f = F.some(([x1, y1, x2, y2]) => x >= x1 && x < x2 && y >= y1 && y < y2);
  const c = f ? white : blue;
  px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
}
const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4); }
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "app-icon.png");
writeFileSync(out, png);
console.log("wrote", out);
