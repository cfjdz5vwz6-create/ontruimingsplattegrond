// "Automatisch plan": uitgangen en trappen aanwijzen of laten herkennen,
// daarna kortste vluchtroutes berekenen. Het resultaat is altijd een voorstel.
import { el, modal, alertBox, toast, loadImage } from './ui.js';
import { makeGrid, detectExitGaps, planRoutes } from './routing.js';
import { uid } from './model.js';
import { api } from './api.js';

const NS = 'http://www.w3.org/2000/svg';
const TYPES = {
  uitgang: { label: 'Uitgang', color: '#00843D', symbol: 'uitgang' },
  nooduitgang: { label: 'Nooduitgang', color: '#00843D', symbol: 'nooduitgang-rechts' },
  trap: { label: 'Vluchttrap', color: '#005387', symbol: 'vluchttrap-omlaag' },
};
const SYMBOL_TYPES = {
  uitgang: 'uitgang', 'nooduitgang-rechts': 'nooduitgang', 'nooduitgang-links': 'nooduitgang',
  'vluchttrap-omhoog': 'trap', 'vluchttrap-omlaag': 'trap', 'vluchthelling': 'trap',
};

function svgEl(tag, attrs = {}) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

async function backgroundPixels(project, floor) {
  const img = await loadImage(project.assets[floor.background.assetId]);
  const W = floor.background.width, H = floor.background.height;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, 0, 0, W, H);
  return { img, canvas: c, data: ctx.getImageData(0, 0, W, H).data, W, H };
}

function jpegBase64(canvas, maxSide = 1568) {
  const f = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * f); c.height = Math.round(canvas.height * f);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

/**
 * @param appApi  { project(), floor(), ... }
 * @param ctx     { commit, refreshAll, addSymbolDef, settings }
 */
export async function openAutoPlan(appApi, ctx) {
  const project = appApi.project();
  const floor = appApi.floor();
  if (!floor.background) {
    alertBox('Automatisch plan', 'Laad eerst een ondergrond (plattegrond) in. Het automatische plan werkt het best met een opgeschoonde zwart-witte tekening.');
    return;
  }
  const bg = await backgroundPixels(project, floor);
  const grid = makeGrid(bg.data, bg.W, bg.H, 600);
  const { W, H } = bg;

  // Markeringen: { id, type, x, y (wereld), approved, source }
  const markers = [];
  for (const it of floor.items) {
    if (it.type === 'symbol' && SYMBOL_TYPES[it.symbolId]) {
      markers.push({ id: uid('m'), type: SYMBOL_TYPES[it.symbolId], x: it.x, y: it.y, approved: true, source: 'bestaand', itemId: it.id });
    }
  }
  const addDetected = (list, source) => {
    let added = 0;
    for (const d of list) {
      const tooClose = markers.some((m) => Math.hypot(m.x - d.x, m.y - d.y) < Math.max(W, H) * 0.03);
      if (tooClose) continue;
      markers.push({ id: uid('m'), type: d.type, x: d.x, y: d.y, approved: false, source });
      added++;
    }
    return added;
  };
  // Lokale herkenning: openingen in de buitenmuur
  const gaps = detectExitGaps(grid).map((g) => ({ type: 'uitgang', x: g.x / grid.f, y: g.y / grid.f }));
  addDetected(gaps, 'tekening');

  let addType = 'nooduitgang';
  let stage = 1; // 1 = uitgangen, 2 = routes
  let result = null; // { routes (wereld), starts (wereld) }
  let customStarts = null; // null = automatisch
  const hereItem = floor.items.find((it) => it.type === 'symbol' && it.symbolId === 'u-bevindt-zich-hier');

  // ---------- Opbouw ----------
  const view = el('div', { class: 'ap-view' });
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ap-svg', preserveAspectRatio: 'xMidYMid meet' });
  const image = svgEl('image', { href: project.assets[floor.background.assetId], x: 0, y: 0, width: W, height: H, preserveAspectRatio: 'none' });
  const gRoutes = svgEl('g');
  const gMarkers = svgEl('g');
  svg.append(image, gRoutes, gMarkers);
  view.append(svg);

  const info = el('div', { class: 'ap-info' });
  const typeSeg = el('div', { class: 'seg' }, ...Object.entries(TYPES).map(([k, t]) => {
    const b = el('button', { type: 'button', class: k === addType ? 'on' : '' }, t.label);
    b.addEventListener('click', () => { addType = k; typeSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
    return b;
  }));
  const aiBtn = el('button', { type: 'button' }, '🤖 Herkennen met AI (internet)');
  const replaceChk = el('input', { type: 'checkbox' });
  replaceChk.checked = !floor.items.some((it) => it.type === 'route');
  const symChk = el('input', { type: 'checkbox' });
  symChk.checked = true;

  const step1 = el('div', { class: 'ap-step' },
    el('h3', {}, 'Stap 1: uitgangen en trappen'),
    el('p', { class: 'hint' }, 'Gestreepte rondjes zijn voorstellen. Klik erop om goed te keuren (wordt een dicht rondje), sleep om te verschuiven, dubbelklik om te verwijderen. Klik op een lege plek om er zelf een toe te voegen:'),
    typeSeg,
    el('div', { class: 'row' },
      el('button', { type: 'button', onclick: () => { markers.forEach((m) => { m.approved = true; }); draw(); } }, '✓ Alles goedkeuren'),
      aiBtn),
    info);
  const step2 = el('div', { class: 'ap-step', style: { display: 'none' } },
    el('h3', {}, 'Stap 2: vluchtroutes'),
    el('p', { class: 'hint' }, 'De groene lijnen zijn de kortste routes naar de dichtstbijzijnde uitgang, vanuit elke ruimte. Klik op een lege plek om een extra startpunt toe te voegen; klik op een blauw startpunt om het te verwijderen.'),
    el('div', { class: 'row' },
      el('button', { type: 'button', onclick: () => { customStarts = null; compute(); } }, 'Startpunten automatisch'),
      el('button', { type: 'button', onclick: () => { stage = 1; result = null; showStage(); draw(); } }, '← Terug naar uitgangen')),
    el('label', { class: 'check' }, replaceChk, ' Bestaande vluchtroutes op deze verdieping vervangen'),
    el('label', { class: 'check' }, symChk, ' Symbolen plaatsen bij goedgekeurde uitgangen en trappen (als die er nog niet staan)'),
  );
  const side = el('div', { class: 'ap-side' }, step1, step2,
    el('p', { class: 'hint warn-note' }, 'Dit is een voorstel. Controleer altijd zelf of de routes kloppen met de werkelijke situatie.'));
  const body = el('div', { class: 'autoplan' }, view, side);

  const nextBtnHolder = {};

  function showStage() {
    step1.style.display = stage === 1 ? '' : 'none';
    step2.style.display = stage === 2 ? '' : 'none';
    if (nextBtnHolder.btn) nextBtnHolder.btn.textContent = stage === 1 ? 'Routes berekenen →' : 'Voorstel overnemen';
  }

  const r = () => Math.max(W, H) / 90;

  function draw() {
    gMarkers.innerHTML = '';
    gRoutes.innerHTML = '';
    const R = r();
    if (result) {
      for (const route of result.routes) {
        gRoutes.append(svgEl('polyline', { points: route.map((p) => p.join(',')).join(' '), fill: 'none', stroke: '#00843D', 'stroke-width': R * 0.45, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', opacity: 0.9 }));
        const [x, y] = route[0];
        gRoutes.append(svgEl('circle', { cx: x, cy: y, r: R * 0.55, fill: '#1d6fd8', class: 'ap-start', 'data-start': `${x},${y}` }));
      }
    }
    for (const m of markers) {
      const t = TYPES[m.type];
      const g = svgEl('g', { 'data-marker': m.id, class: 'ap-marker' });
      g.append(svgEl('circle', { cx: m.x, cy: m.y, r: R, fill: m.approved ? t.color : '#fff', 'fill-opacity': m.approved ? 0.85 : 0.6, stroke: t.color, 'stroke-width': R * 0.25, 'stroke-dasharray': m.approved ? 'none' : `${R * 0.5} ${R * 0.35}` }));
      const txt = svgEl('text', { x: m.x, y: m.y + R * 0.35, 'text-anchor': 'middle', 'font-size': R, 'font-weight': 700, fill: m.approved ? '#fff' : t.color, 'font-family': 'Arial' });
      txt.textContent = m.type === 'trap' ? 'T' : m.type === 'nooduitgang' ? 'N' : 'U';
      g.append(txt);
      gMarkers.append(g);
    }
    const appr = markers.filter((m) => m.approved).length;
    const open = markers.length - appr;
    info.innerHTML = '';
    info.append(el('p', {}, `${appr} goedgekeurd`, open ? `, ${open} voorstel(len) nog niet goedgekeurd` : ''),
      el('p', { class: 'hint' }, 'U = uitgang, N = nooduitgang, T = vluchttrap'));
  }

  function toWorld(e) {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [Math.max(0, Math.min(W, p.x)), Math.max(0, Math.min(H, p.y))];
  }

  let drag = null;
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const mEl = e.target.closest('[data-marker]');
    const [x, y] = toWorld(e);
    if (stage === 1) {
      if (mEl) {
        const m = markers.find((k) => k.id === mEl.dataset.marker);
        drag = { m, x0: x, y0: y, moved: false };
        svg.setPointerCapture(e.pointerId);
      } else {
        markers.push({ id: uid('m'), type: addType, x, y, approved: true, source: 'handmatig' });
        draw();
      }
    } else {
      const sEl = e.target.closest('[data-start]');
      if (sEl) {
        const [sx, sy] = sEl.dataset.start.split(',').map(Number);
        customStarts = (customStarts || result.routes.map((rt) => rt[0])).filter(([a, b]) => Math.hypot(a - sx, b - sy) > 1e-6);
      } else {
        customStarts = [...(customStarts || result.routes.map((rt) => rt[0])), [x, y]];
      }
      compute();
    }
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = toWorld(e);
    if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) < r() * 0.4) return;
    drag.moved = true;
    drag.m.x = x; drag.m.y = y; drag.m.approved = true;
    draw();
  });
  svg.addEventListener('pointerup', () => {
    if (drag && !drag.moved) { drag.m.approved = !drag.m.approved; draw(); }
    drag = null;
  });
  svg.addEventListener('dblclick', (e) => {
    const mEl = e.target.closest('[data-marker]');
    if (!mEl || stage !== 1) return;
    const i = markers.findIndex((k) => k.id === mEl.dataset.marker);
    if (i >= 0) markers.splice(i, 1);
    draw();
  });

  aiBtn.addEventListener('click', async () => {
    if (!api.aiDetect) { alertBox('AI-herkenning', 'AI-herkenning is alleen beschikbaar in het Windows-programma.'); return; }
    const s = ctx.settings || {};
    if (!s.ai || !s.ai.apiKey) {
      alertBox('AI-herkenning', 'Voor AI-herkenning is een API-sleutel van Anthropic nodig. Vul die in bij Instellingen (⚙ rechtsboven). Je kunt ook zonder AI werken: wijs de uitgangen dan zelf aan.');
      return;
    }
    aiBtn.disabled = true;
    aiBtn.textContent = '⏳ Bezig met herkennen…';
    try {
      const res = await api.aiDetect(jpegBase64(bg.canvas));
      if (res.status !== 'ok') { alertBox('AI-herkenning', res.message); return; }
      const added = addDetected(res.items.map((i) => ({ type: i.type, x: i.x * W, y: i.y * H })), 'ai');
      toast(`AI vond ${res.items.length} onderdeel/onderdelen, ${added} nieuw toegevoegd als voorstel.`);
      draw();
    } finally {
      aiBtn.disabled = false;
      aiBtn.textContent = '🤖 Herkennen met AI (internet)';
    }
  });

  function compute() {
    const exits = markers.filter((m) => m.approved).map((m) => [m.x * grid.f, m.y * grid.f]);
    const starts = customStarts ? customStarts.map(([x, y]) => [x * grid.f, y * grid.f]) : [];
    let res = planRoutes(grid, exits, starts);
    if (!customStarts && hereItem) res = planRoutes(grid, exits, [[hereItem.x * grid.f, hereItem.y * grid.f], ...res.starts]);
    const routes = res.routes;
    result = { routes: routes.map((rt) => rt.map(([x, y]) => [x / grid.f, y / grid.f])) };
    if (!routes.length) toast('Er konden geen routes worden berekend. Controleer of de uitgangen op een opening in de muur staan.', 'warn');
    draw();
  }

  const answer = await modal({
    title: 'Automatisch plan (voorstel)',
    body,
    wide: true,
    buttons: [
      { label: 'Annuleren', value: null },
      {
        label: 'Routes berekenen →',
        primary: true,
        value: () => {
          if (stage === 1) {
            if (!markers.some((m) => m.approved)) { alertBox('Automatisch plan', 'Keur eerst minimaal één uitgang of trap goed (klik op een rondje), of klik op de tekening om er zelf een aan te wijzen.'); return undefined; }
            stage = 2;
            showStage();
            compute();
            return undefined; // venster openhouden
          }
          return 'apply';
        },
      },
    ],
    onOpen: (box) => {
      nextBtnHolder.btn = box.querySelector('.modal-buttons button.primary');
      draw();
    },
  });
  if (answer !== 'apply' || !result) return;

  // ---------- Overnemen ----------
  if (replaceChk.checked) floor.items = floor.items.filter((it) => it.type !== 'route');
  for (const pts of result.routes) {
    floor.items.push({ id: uid('r'), type: 'route', points: pts, width: 1.4, spacing: 25, dashed: false, auto: true });
  }
  if (symChk.checked) {
    for (const m of markers.filter((k) => k.approved && !k.itemId)) {
      const symId = TYPES[m.type].symbol;
      ctx.addSymbolDef(symId);
      floor.items.push({ id: uid('s'), type: 'symbol', symbolId: symId, x: m.x, y: m.y, size: 9, rotation: 0 });
    }
  }
  ctx.commit('Automatisch plan');
  ctx.refreshAll();
  toast(`${result.routes.length} vluchtroute(s) toegevoegd. Controleer het voorstel en pas waar nodig aan (Ctrl+Z maakt alles in één keer ongedaan).`);
}
