// Datamodel van een project, migratie van oudere bestanden, paginalayout en
// de omrekening tussen tekening-coördinaten (pixels van de ondergrond) en
// papier-coördinaten (millimeters op de pagina).

export const FORMAT = 'ontruimingsplattegrond';
export const FORMAT_VERSION = 1;

export const PAGE_SIZES = {
  A4: [297, 210],
  A3: [420, 297],
  A2: [594, 420],
  A1: [841, 594],
};

export const DEFAULT_INSTRUCTIONS =
  'BIJ BRAND\n' +
  '1. Blijf kalm.\n' +
  '2. Alarmeer: druk op de handbrandmelder of bel 112.\n' +
  '3. Waarschuw personen in de directe omgeving.\n' +
  '4. Bestrijd de brand alleen als dat veilig kan.\n' +
  '\n' +
  'BIJ ONTRUIMING\n' +
  '1. Volg de aanwijzingen van de BHV op.\n' +
  '2. Verlaat het gebouw via de vluchtroute.\n' +
  '3. Gebruik geen lift.\n' +
  '4. Ga direct naar de verzamelplaats.';

export function uid(prefix = 'i') {
  return prefix + '-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function defaultTemplate() {
  return {
    companyName: '',
    contact: '',
    logo: null, // data-URL
    pageSize: 'A3',
    orientation: 'landscape',
    titleStyle: 'bar', // 'bar' (groene balk) of 'text' (groene tekst)
    titleText: 'ONTRUIMINGSPLATTEGROND',
    showInstructions: true,
    instructions: DEFAULT_INSTRUCTIONS,
    footerNote: '',
  };
}

export function newFloor(name = 'Begane grond') {
  return {
    id: uid('v'),
    name,
    background: null, // { assetId, width, height, originalAssetId, cleanup }
    rotation: 0,
    view: { zoom: 1, panX: 0, panY: 0 },
    items: [],
    showTitle: true,
    showLegend: true,
  };
}

export function newProject(template) {
  const now = new Date().toISOString();
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    id: uid('p'),
    name: 'Nieuw project',
    address: '',
    date: now.slice(0, 10),
    created: now,
    modified: now,
    template: { ...defaultTemplate(), ...(template || {}) },
    symbols: {},
    assets: {},
    floors: [newFloor()],
  };
}

/**
 * Zet een ingelezen projectbestand om naar de huidige versie. Nieuwere
 * programmaversies moeten oudere bestanden altijd kunnen openen: voeg bij een
 * formaatwijziging hier een stap toe (version 1 -> 2, enz.).
 */
export function migrateProject(obj) {
  if (!obj || obj.format !== FORMAT) throw new Error('Dit is geen ontruimingsplattegrond-project.');
  const warnings = [];
  if (obj.version > FORMAT_VERSION) {
    warnings.push('Dit project is gemaakt met een nieuwere versie van het programma. Sommige onderdelen worden mogelijk niet goed getoond. Werk het programma bij.');
  }
  // (Toekomstige migraties: if (obj.version < 2) { ...; obj.version = 2; })
  const p = { ...newProject(), ...obj };
  p.template = { ...defaultTemplate(), ...(obj.template || {}) };
  p.symbols = obj.symbols || {};
  p.assets = obj.assets || {};
  p.floors = (obj.floors && obj.floors.length ? obj.floors : [newFloor()]).map((f) => ({
    ...newFloor(),
    ...f,
    view: { zoom: 1, panX: 0, panY: 0, ...(f.view || {}) },
    items: (f.items || []).filter((it) => it && it.type),
  }));
  return { project: p, warnings };
}

/** Verwijdert ongebruikte afbeeldingen en symbolen voordat er wordt opgeslagen. */
export function pruneProject(p) {
  const usedAssets = new Set();
  const usedSymbols = new Set();
  for (const f of p.floors) {
    if (f.background) {
      usedAssets.add(f.background.assetId);
      if (f.background.originalAssetId) usedAssets.add(f.background.originalAssetId);
    }
    for (const it of f.items) if (it.type === 'symbol') usedSymbols.add(it.symbolId);
  }
  const assets = {};
  for (const k of usedAssets) if (p.assets[k]) assets[k] = p.assets[k];
  const symbols = {};
  for (const k of usedSymbols) if (p.symbols[k]) symbols[k] = p.symbols[k];
  return { ...p, assets, symbols };
}

// ------------------------------------------------------------------
// Paginalayout (alle maten in millimeters)
// ------------------------------------------------------------------

export function pageDimensions(template) {
  const [a, b] = PAGE_SIZES[template.pageSize] || PAGE_SIZES.A3;
  return template.orientation === 'portrait' ? [b, a] : [a, b];
}

export function computeLayout(template, floor) {
  const [W, H] = pageDimensions(template);
  const k = Math.min(W, H) / 297; // schaalfactor t.o.v. A3
  const m = 9 * k;
  const gap = 4 * k;
  const showTitle = floor ? floor.showTitle !== false : true;
  const titleH = showTitle ? 16 * k : 0;
  const title = { x: m, y: m, w: W - 2 * m, h: titleH };
  const top = m + titleH + (showTitle ? gap : 0);
  const landscape = W >= H;
  let frame, side;
  if (landscape) {
    const sideW = 92 * k;
    frame = { x: m, y: top, w: W - 2 * m - sideW - gap, h: H - m - top };
    side = { x: W - m - sideW, y: top, w: sideW, h: H - m - top, dir: 'column' };
  } else {
    const bottomH = 92 * k;
    frame = { x: m, y: top, w: W - 2 * m, h: H - m - top - bottomH - gap };
    side = { x: m, y: H - m - bottomH, w: W - 2 * m, h: bottomH, dir: 'row' };
  }
  return { W, H, k, m, gap, title, frame, side };
}

// ------------------------------------------------------------------
// Weergave: tekening (wereld) <-> pagina
// ------------------------------------------------------------------

export function worldSize(floor) {
  if (floor && floor.background) return [floor.background.width, floor.background.height];
  return [1400, 1000];
}

export function makeView(floor, frame) {
  const [bw, bh] = worldSize(floor);
  const rot = ((floor.rotation || 0) * Math.PI) / 180;
  const c = Math.cos(rot), s = Math.sin(rot);
  const rw = Math.abs(bw * c) + Math.abs(bh * s);
  const rh = Math.abs(bw * s) + Math.abs(bh * c);
  const fit = Math.min(frame.w / rw, frame.h / rh) * 0.97;
  const v = floor.view || { zoom: 1, panX: 0, panY: 0 };
  const scale = fit * (v.zoom || 1);
  const wcx = bw / 2 + (v.panX || 0);
  const wcy = bh / 2 + (v.panY || 0);
  const fcx = frame.x + frame.w / 2;
  const fcy = frame.y + frame.h / 2;
  return {
    scale, rotation: floor.rotation || 0, worldW: bw, worldH: bh, fit,
    toPage(x, y) {
      const dx = (x - wcx) * scale, dy = (y - wcy) * scale;
      return [fcx + dx * c - dy * s, fcy + dx * s + dy * c];
    },
    toWorld(px, py) {
      const dx = (px - fcx) / scale, dy = (py - fcy) / scale;
      return [wcx + dx * c + dy * s, wcy - dx * s + dy * c];
    },
    // SVG-transform die de ondergrond (0,0)-(bw,bh) op de pagina plaatst.
    transform: `translate(${fcx} ${fcy}) rotate(${floor.rotation || 0}) scale(${scale}) translate(${-wcx} ${-wcy})`,
  };
}

// ------------------------------------------------------------------
// Vluchtroute-geometrie (in paginacoördinaten)
// ------------------------------------------------------------------

export function polylineLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}

/** Punt en richting op afstand d langs de lijn. */
export function pointAt(pts, d) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
    const seg = Math.hypot(x2 - x1, y2 - y1);
    if (seg === 0) continue;
    if (acc + seg >= d || i === pts.length - 1) {
      const t = Math.max(0, Math.min(1, (d - acc) / seg));
      return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, ux: (x2 - x1) / seg, uy: (y2 - y1) / seg };
    }
    acc += seg;
  }
  const p = pts[pts.length - 1];
  return { x: p[0], y: p[1], ux: 1, uy: 0 };
}

/** Posities van de pijlen langs een route: om de `spacing` mm, plus één aan het eind. */
export function routeArrowPositions(pts, spacing) {
  const L = polylineLength(pts);
  if (L < 0.5) return [];
  const out = [];
  const sp = Math.max(5, spacing || 25);
  for (let d = sp / 2; d <= L - sp * 0.6; d += sp) out.push(pointAt(pts, d));
  out.push(pointAt(pts, L)); // pijl aan het eind (richting uitgang)
  return out;
}

export function arrowPolygon(a, size) {
  const L = size, hw = size * 0.6;
  const tipX = a.x, tipY = a.y;
  const bx = tipX - a.ux * L, by = tipY - a.uy * L;
  const px = -a.uy * hw, py = a.ux * hw;
  return [[tipX, tipY], [bx + px, by + py], [bx + a.ux * L * 0.25, by + a.uy * L * 0.25], [bx - px, by - py]];
}

// ------------------------------------------------------------------
// Tekst
// ------------------------------------------------------------------

export function wrapText(text, maxWidth, fontSize) {
  const avg = fontSize * 0.52;
  const maxChars = Math.max(4, Math.floor(maxWidth / avg));
  const lines = [];
  for (const para of String(text || '').split('\n')) {
    if (!para.trim()) { lines.push(''); continue; }
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!line) line = word;
      else if ((line + ' ' + word).length <= maxChars) line += ' ' + word;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
  }
  return lines;
}

export function escapeXml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function usedSymbolIds(floor) {
  const seen = [];
  for (const it of floor.items) if (it.type === 'symbol' && !seen.includes(it.symbolId)) seen.push(it.symbolId);
  return seen;
}

/**
 * Trekt een lijn (paginacoördinaten) recht: elk stuk wordt horizontaal of
 * verticaal, opeenvolgende stukken in dezelfde richting worden samengevoegd.
 */
export function orthogonalize(pts) {
  if (pts.length < 2) return pts.map((p) => [...p]);
  const out = [[...pts[0]]];
  let lastDir = null;
  for (let i = 1; i < pts.length; i++) {
    const prev = out[out.length - 1];
    const dx = pts[i][0] - prev[0], dy = pts[i][1] - prev[1];
    if (Math.hypot(dx, dy) < 1e-9) continue;
    const dir = Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
    const np = dir === 'h' ? [pts[i][0], prev[1]] : [prev[0], pts[i][1]];
    if (dir === lastDir && out.length > 1) {
      out[out.length - 1] = dir === 'h' ? [np[0], out[out.length - 1][1]] : [out[out.length - 1][0], np[1]];
    } else {
      out.push(np);
    }
    lastDir = dir;
  }
  // Nul-lengte stukken weghalen
  return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 1e-6);
}
