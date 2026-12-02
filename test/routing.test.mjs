import test from 'node:test';
import assert from 'node:assert';
import { detectExitGaps, planRoutes } from '../src/renderer/js/routing.js';

// Eenvoudige plattegrond: rechthoek met een gang, twee kamers en één deur naar buiten.
function plan() {
  const S = 3, w = 200 * S, h = 120 * S;
  const wall = new Uint8Array(w * h);
  const set = (v) => (x1, y1, x2, y2) => {
    for (let x = x1 * S; x <= x2 * S + S - 1; x++) for (let y = y1 * S; y <= y2 * S + S - 1; y++) wall[y * w + x] = v;
  };
  const line = set(1), open = set(0);
  line(10, 10, 190, 11); line(10, 109, 190, 110); line(10, 10, 11, 110); line(189, 10, 190, 110);
  line(10, 60, 190, 61); // scheiding kamers / gang
  line(100, 10, 101, 60);
  open(40, 60, 47, 61); open(140, 60, 147, 61); // kamerdeuren
  open(189, 80, 190, 87); // buitendeur rechts in de gang
  return { w, h, wall, f: 1 };
}

test('buitendeur wordt herkend', () => {
  const gaps = detectExitGaps(plan());
  assert.equal(gaps.length, 1);
  assert.ok(Math.abs(gaps[0].x - 571) < 8 && Math.abs(gaps[0].y - 253) < 10, JSON.stringify(gaps));
});

test('routes lopen vanuit elke kamer naar de uitgang', () => {
  const g = plan();
  const [{ x: gx, y: gy }] = detectExitGaps(g);
  const res = planRoutes(g, [[gx, gy]], []);
  assert.ok(res.routes.length >= 2, 'minstens twee routes');
  // Elke route eindigt bij de uitgang of sluit aan op een andere route.
  const first = res.routes[0];
  const end = first[first.length - 1];
  assert.ok(Math.hypot(end[0] - gx, end[1] - gy) < 15, JSON.stringify(end));
  // Routes kruisen geen muren
  for (const r of res.routes) for (const [x, y] of r) assert.equal(g.wall[Math.round(y) * g.w + Math.round(x)], 0);
});
