'use strict';
// Emblema del reproductor generado en dos resoluciones, sin recursos de terceros.
const { PNG } = require('pngjs');
const fs = require('node:fs');
function icon(size) {
  const img = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const color = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const u = (x + (i + 0.5) / 4) / size, v = (y + (j + 0.5) / 4) / size;
      const r = Math.hypot(Math.max(0, Math.abs(u - 0.5) - 0.28), Math.max(0, Math.abs(v - 0.5) - 0.28));
      if (r > 0.21) continue;
      const play = u > 0.365 && u < 0.765 - Math.abs(v - 0.5) * 1.65;
      const rgb = play ? [8, 24, 39] : [124 - 72 * v, 249 - 41 * u, 193 + 51 * v];
      for (let c = 0; c < 3; c++) color[c] += rgb[c];
      color[3]++;
    }
    const offset = (y * size + x) * 4;
    for (let c = 0; c < 3; c++) img.data[offset + c] = Math.round(color[c] / (color[3] || 1));
    img.data[offset + 3] = Math.round(color[3] * 255 / 16);
  }
  return PNG.sync.write(img);
}
fs.mkdirSync('build', { recursive: true });
fs.writeFileSync('build/icon.png', icon(512));
fs.writeFileSync('tizen/icon.png', icon(117));
