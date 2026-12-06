// Звёздный фон с параллаксом: три слоя смещаются с разной скоростью
import { hash3 } from '../lib/noise.js';
import { cam } from './camera.js';
import { glowSprite, drawGlow } from './glow.js';

// k: сдвиг звёзд в px на метр при полёте корабля; f: доля сдвига карты при перетаскивании (px на px)
// a — яркость слоя: звёзды приглушены, чтобы не спорить с метками боя
const LAYERS = [{ k: 0.004, f: 0.05, n: 16, s: 1, a: 0.3 }, { k: 0.012, f: 0.12, n: 9, s: 1.4, a: 0.42 }, { k: 0.03, f: 0.22, n: 4, s: 2, a: 0.58 }];
const COLORS = ['#ffffff', '#cfe0ff', '#ffe6c2'];
const TILE = 400;
const off = LAYERS.map(() => [0, 0]);
let prev = null, prevFollow = true;

export function resetStars() { prev = null; }

// (vx, vy) — центр камеры в метрах
export function updateStars(vx, vy) {
  if (prev && prevFollow === cam.follow) {
    const dx = vx - prev[0], dy = vy - prev[1];
    LAYERS.forEach((L, i) => {
      const k = cam.follow ? L.k : L.f / cam.mpp;
      off[i][0] += dx * k; off[i][1] -= dy * k;
    });
  }
  prev = [vx, vy]; prevFollow = cam.follow;
}

// Для каждого слоя один повторяемый рисунок. Разные периоды скрывают повторение общего фона.
const patterns = [];
function starPattern(ctx, L, li, size) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const g = tile.getContext('2d');
  const count = Math.round(L.n * size * size / (TILE * TILE));
  for (let n = 0; n < count; n++) {
    const x = Math.floor(hash3(n, li, 0) * size), y = Math.floor(hash3(n, li, 1) * size);
    const b = hash3(n, li, 2), col = COLORS[Math.floor(b * 7) % 3];
    const sz = L.s * (b > 0.9 ? 1.6 : 1);
    // Дублируем крайние звёзды с ореолом на противоположном краю рисунка.
    const wrap = v => v < 8 ? [v, v + size] : v > size - 8 ? [v, v - size] : [v];
    for (const sx of wrap(x)) for (const sy of wrap(y)) {
      g.globalAlpha = L.a * (0.4 + 0.6 * b);
      g.fillStyle = col;
      g.fillRect(sx, sy, sz, sz);
      if (b > 0.97) drawGlow(g, glowSprite(col, 8), sx + sz / 2, sy + sz / 2, 5, 0.45 * L.a);
    }
  }
  return ctx.createPattern(tile, 'repeat');
}

export function drawStars(ctx, W, H) {
  LAYERS.forEach((L, li) => {
    const size = 768 + 80 * li;
    const pattern = patterns[li] ||= starPattern(ctx, L, li, size);
    const x = off[li][0] % size, y = off[li][1] % size;
    ctx.save(); ctx.translate(-x, -y);
    ctx.fillStyle = pattern; ctx.fillRect(x, y, W, H);
    ctx.restore();
  });
}
