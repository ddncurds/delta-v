// Эффекты карты в реальном времени. Симуляция кладёт эффект в S.fx и через f.dur игровых секунд убирает,
// а рендер заводит на каждый объект свою запись (WeakMap по ссылке, поля S.fx не трогаем) и ведёт её
// по часам рендера clock.fx: эффект живёт одинаково при ×1 и ×30, замирает на паузе и доигрывает после боя
import { rng } from '../lib/noise.js';
import { C } from './theme.js';
import { clock, reducedMotion } from './clock.js';
import { glowSprite, drawGlow } from './glow.js';
import { explode, stepExplosions, drawExplosions } from './explosion.js';

// длительность записи эффекта, реальные секунды (сами взрывы ведёт explosion.js, им запись нужна для подписи и сети)
export const FX_LIFE = { boom: 3.2, burst: 1.6, melt: 1.6, frag: 1.6, puff: 0.9, fizz: 0.9, hit: 0.6 };
// эффекты-взрывы: по ним explosion.js строит вспышку, газ, искры и обломки
const BLAST = new Set(['boom', 'burst', 'frag', 'hit']);
const life = r => FX_LIFE[r.kind] || 1;

const seen = new WeakMap();
let recs = [], lastS = null;

// зерно рисунка из позиции и времени эффекта: у хоста и гостя рисунок совпадает
const seedOf = f => (Math.round(f.pos[0]) * 73856093 ^ Math.round(f.pos[1]) * 19349663 ^ Math.round((f.t0 || 0) * 20) * 83492791) >>> 0;

// новые записи для эффектов из state.fx; возвращает только что заведённые. now — часы рендера (clock.fx)
export function syncFx(state, now = clock.fx) {
  if (state !== lastS) { recs = []; lastS = state; }
  stepExplosions(state, now);
  const fresh = [];
  for (const f of state.fx) {
    if (seen.has(f)) continue;
    const r = { kind: f.kind, pos: [f.pos[0], f.pos[1]], r: f.r, owner: f.team, born: now, seed: seedOf(f), drift: null, en: f.en ?? 0 };
    if (r.kind === 'melt') r.pieces = meltPieces(r.seed);
    seen.set(f, r); recs.push(r); fresh.push(r);
    if (BLAST.has(f.kind)) explode({ ...f, seed: f.seed ?? r.seed }, now);
  }
  recs = recs.filter(r => now - r.born < life(r));
  return fresh;
}

export const fxRecords = () => recs;
// возраст записи в реальных секундах и доля прожитого
export const fxAge = (r, now = clock.fx) => now - r.born;
export const fxAlive = (r, now = clock.fx) => now - r.born < life(r);

// Расплавленный корпус распадается на шесть тлеющих кусков, которые сносит факелом.
function meltPieces(seed) {
  const rand = rng(seed);
  return Array.from({ length: 6 }, () => ({
    angle: (rand() - 0.5) * 1.2, speed: 12 + 26 * rand(), rotation: rand() * 2 * Math.PI,
    spin: (rand() - 0.5) * 3, length: 2.5 + 3 * rand(), bend: rand() - 0.5,
  }));
}

function drawMeltPieces(ctx, r, x, y, age, u, slow) {
  const drift = r.drift || [1, 0], dir = Math.atan2(drift[1], drift[0]);
  const travel = (1 - Math.exp(-1.3 * age)) / 1.3 * slow;
  ctx.globalAlpha = (1 - u) * 0.9;
  ctx.strokeStyle = u < 0.25 ? C.white : u < 0.6 ? C.plume : C.ember;
  ctx.lineWidth = 1.2;
  for (const p of r.pieces) {
    const a = dir + p.angle, cx = x + Math.cos(a) * p.speed * travel, cy = y + Math.sin(a) * p.speed * travel;
    const rot = p.rotation + p.spin * age * slow, h = p.length / 2;
    ctx.beginPath(); ctx.moveTo(cx - Math.cos(rot) * h, cy - Math.sin(rot) * h); ctx.lineTo(cx, cy);
    ctx.lineTo(cx + Math.cos(rot + p.bend) * h, cy + Math.sin(rot + p.bend) * h); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

const easeOut = u => 1 - (1 - u) * (1 - u);

// X, Y — мир → экран; mpp — метров на пиксель; colFor(team) — цвет стороны; W, H — размер экрана, px
export function drawFx(ctx, X, Y, mpp, colFor, W = 1e9, H = 1e9) {
  const now = clock.fx, rm = reducedMotion();
  const cap = Math.min(W, H) * 0.22, R = v => Math.min(v, cap);
  drawExplosions(ctx, X, Y, mpp, W, H, now);
  for (const r of recs) {
    const age = now - r.born, u = age / life(r);
    if (u < 0 || u >= 1) continue;
    const x = X(r.pos[0]), y = Y(r.pos[1]), col = colFor(r.owner), rpx = r.r / mpp;
    switch (r.kind) {
      case 'boom': case 'burst': case 'hit': break;   // взрывы рисует explosion.js
      case 'melt': {
        // уничтожение выхлопом: корпус торпеды раскаляется добела, затем распадается на тлеющие куски
        const d = r.drift || [0, 0], s = (rm ? 12 : 40) * easeOut(u), heat = u < 0.3 ? u / 0.3 : 1 - (u - 0.3) / 0.7;
        drawGlow(ctx, glowSprite(C.plume, 32), x + d[0] * s, y + d[1] * s, R(Math.max(16, rpx * 0.3)), 0.8 * (1 - u));
        drawGlow(ctx, glowSprite(C.white, 16), x + d[0] * s * 0.5, y + d[1] * s * 0.5, 9, 0.9 * Math.max(0, heat) * (u < 0.3 ? 1 : 0.5));
        drawMeltPieces(ctx, r, x, y, age, u, rm ? 0.35 : 1);
        break;
      }
      case 'frag': {
        const rr = R(Math.max(28, r.r * (0.2 + 0.8 * u) / mpp));
        drawGlow(ctx, glowSprite(col, 32), x, y, rr, 0.6 * (1 - u));
        ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.globalAlpha = 1 - u; ctx.beginPath();
        for (let k = 0; k < 20; k++) {
          const a = k * Math.PI / 10;
          ctx.moveTo(x + Math.cos(a) * rr * 0.55, y + Math.sin(a) * rr * 0.55); ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        ctx.stroke(); ctx.globalAlpha = 1;
        break;
      }
      case 'puff': {
        const rr = R(Math.max(12, r.r * (0.3 + 0.7 * easeOut(u)) / mpp)), rand = rng(r.seed);
        for (let k = 0; k < 3; k++) {
          const a = rand() * 6.3, o = rr * 0.35 * rand();
          drawGlow(ctx, glowSprite(C.puff, 32), x + Math.cos(a) * o, y + Math.sin(a) * o, rr * (0.7 + 0.3 * rand()), 0.35 * (1 - u));
        }
        break;
      }
      default: { // fizz: торпеда выдохлась — тусклое кольцо
        ctx.strokeStyle = C.ink2; ctx.lineWidth = 1; ctx.globalAlpha = 0.5 * (1 - u);
        ctx.beginPath(); ctx.arc(x, y, R(Math.max(8, r.r * (0.2 + 0.8 * u) / mpp)), 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
      }
    }
  }
}
