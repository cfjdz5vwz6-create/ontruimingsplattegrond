import test from 'node:test';
import assert from 'node:assert';
import { newProject, migrateProject, makeView, computeLayout, routeArrowPositions, pruneProject } from '../src/renderer/js/model.js';
import { homography, applyH, adaptiveThreshold, despeckle, processImage } from '../src/renderer/js/imaging.js';
import { BUILTIN_SYMBOLS } from '../src/renderer/js/symbols.js';
import { runChecks } from '../src/renderer/js/check.js';
import { floorSvgString } from '../src/renderer/js/render.js';

test('wereld <-> pagina is omkeerbaar, ook gedraaid', () => {
  const p = newProject();
  const f = p.floors[0];
  f.background = { assetId: 'x', width: 2000, height: 1200 };
  for (const rot of [0, 90, -90, 180, 33.5]) {
    f.rotation = rot;
    f.view = { zoom: 1.7, panX: 120, panY: -40 };
    const v = makeView(f, computeLayout(p.template, f).frame);
    const [px, py] = v.toPage(345, 678);
    const [x, y] = v.toWorld(px, py);
    assert.ok(Math.abs(x - 345) < 1e-6 && Math.abs(y - 678) < 1e-6);
  }
});

test('oudere/onvolledige projecten worden aangevuld', () => {
  const { project, warnings } = migrateProject({ format: 'ontruimingsplattegrond', version: 1, floors: [{ id: 'a', name: 'BG', items: [{ type: 'symbol', symbolId: 'ehbo', x: 1, y: 2 }] }] });
  assert.equal(warnings.length, 0);
  assert.equal(project.floors[0].rotation, 0);
  assert.ok(project.template.titleText);
  const newer = migrateProject({ format: 'ontruimingsplattegrond', version: 99 });
  assert.equal(newer.warnings.length, 1);
  assert.throws(() => migrateProject({ foo: 1 }));
});

test('pijlen langs de route, met pijl aan het einde', () => {
  const a = routeArrowPositions([[0, 0], [100, 0]], 25);
  assert.equal(a.length, 4);
  assert.equal(a[a.length - 1].x, 100);
  assert.equal(a[0].ux, 1);
});

test('homografie beeldt hoekpunten af', () => {
  const src = [[10, 20], [300, 5], [320, 260], [0, 240]];
  const dst = [[0, 0], [100, 0], [100, 80], [0, 80]];
  const H = homography(src, dst);
  src.forEach((s, i) => {
    const [u, v] = applyH(H, s[0], s[1]);
    assert.ok(Math.abs(u - dst[i][0]) < 1e-6 && Math.abs(v - dst[i][1]) < 1e-6);
  });
});

test('zwart-wit en vlekjes verwijderen', () => {
  const w = 60, h = 60;
  const g = new Uint8ClampedArray(w * h).fill(200);
  for (let x = 5; x < 55; x++) g[30 * w + x] = 20; // lijn
  g[5 * w + 5] = 10; // vlekje
  let b = adaptiveThreshold(g, w, h, 15, 8);
  assert.equal(b[30 * w + 20], 1);
  assert.equal(b[5 * w + 5], 1);
  b = despeckle(b, w, h, 5);
  assert.equal(b[5 * w + 5], 0);
  assert.equal(b[30 * w + 20], 1);
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const r = processImage({ width: w, height: h, data: rgba }, { mode: 'zwartwit', rotate: 90 });
  assert.equal(r.width, h);
});

test('symbolen hebben unieke id\'s en geldige inhoud', () => {
  const ids = new Set(BUILTIN_SYMBOLS.map((s) => s.id));
  assert.equal(ids.size, BUILTIN_SYMBOLS.length);
  for (const s of BUILTIN_SYMBOLS) { assert.ok(s.name && s.svg.length > 20 && s.category); assert.ok(!/id="/.test(s.svg)); }
});

test('controle meldt ontbrekende onderdelen; legenda en export werken', () => {
  const p = newProject();
  const res = runChecks(p);
  assert.ok(res.some((r) => r.level === 'error' && r.text.includes('U bevindt zich hier')));
  assert.ok(res.some((r) => r.level === 'error' && r.text.includes('verzamelplaats')));
  const f = p.floors[0];
  for (const id of ['u-bevindt-zich-hier', 'verzamelplaats', 'nooduitgang-rechts', 'brandblusser']) {
    p.symbols[id] = BUILTIN_SYMBOLS.find((s) => s.id === id);
    f.items.push({ id: id, type: 'symbol', symbolId: id, x: 500, y: 500, size: 10 });
  }
  f.items.push({ id: 'r', type: 'route', points: [[100, 100], [600, 100]], width: 1.4, spacing: 25 });
  const res2 = runChecks(p);
  assert.ok(!res2.some((r) => r.level === 'error' && r.text.includes('U bevindt zich hier')));
  const svg = floorSvgString(p, f);
  assert.ok(svg.includes('LEGENDA') && svg.includes('Vluchtroute') && svg.includes('Brandblusser'));
  assert.ok(!svg.includes('Handbrandmelder'));
  const pr = pruneProject(p);
  assert.deepEqual(Object.keys(pr.symbols).sort(), ['brandblusser', 'nooduitgang-rechts', 'u-bevindt-zich-hier', 'verzamelplaats']);
});

import { orthogonalize } from '../src/renderer/js/model.js';
import { detectSkew, rotateFine } from '../src/renderer/js/imaging.js';

test('route rechttrekken maakt alleen horizontale/verticale stukken', () => {
  const out = orthogonalize([[0, 0], [50, 3], [52, 40], [90, 44], [140, 41]]);
  for (let i = 1; i < out.length; i++) {
    const dx = out[i][0] - out[i - 1][0], dy = out[i][1] - out[i - 1][1];
    assert.ok(dx === 0 || dy === 0);
  }
  assert.deepEqual(out[0], [0, 0]);
  assert.equal(out.length, 4); // twee horizontale stukken aan het eind samengevoegd
});

test('scheve tekening wordt rechtgezet', () => {
  const w = 300, h = 200;
  const g = new Uint8ClampedArray(w * h).fill(255);
  for (let x = 20; x < 280; x++) { g[40 * w + x] = 0; g[160 * w + x] = 0; }
  for (let y = 40; y < 161; y++) { g[y * w + 20] = 0; g[y * w + 279] = 0; g[y * w + 150] = 0; }
  const tilted = rotateFine(g, w, h, 1, 4);
  const a = detectSkew(tilted, w, h);
  assert.ok(Math.abs(a + 4) < 0.3, 'hoek ' + a);
});
