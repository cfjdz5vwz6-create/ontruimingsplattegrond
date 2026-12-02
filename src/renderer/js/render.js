// Tekent een verdieping als SVG. Dezelfde code wordt gebruikt voor het scherm
// en voor de PDF-export, zodat wat je ziet ook is wat er wordt afgedrukt.

import {
  computeLayout, makeView, routeArrowPositions, arrowPolygon, wrapText, escapeXml, usedSymbolIds,
} from './model.js';
import { COLORS, CATEGORIES } from './symbols.js';

const FONT = 'Arial, Helvetica, sans-serif';
const n = (v) => Math.round(v * 1000) / 1000;

export function symbolDef(project, id) {
  return project.symbols[id] || null;
}

export function legendEntries(project, floor) {
  const order = CATEGORIES.map((c) => c.id);
  const entries = usedSymbolIds(floor)
    .map((id) => symbolDef(project, id) || { id, name: 'Onbekend symbool', category: 'overig', svg: missingSvg() })
    .filter((s) => !s.noLegend)
    .sort((a, b) => (order.indexOf(a.category) - order.indexOf(b.category)) || a.name.localeCompare(b.name, 'nl'));
  const list = entries.map((s) => ({ kind: 'symbol', name: s.legend || s.name, svg: s.svg }));
  if (floor.items.some((it) => it.type === 'route')) list.unshift({ kind: 'route', name: 'Vluchtroute' });
  return list;
}

function missingSvg() {
  return `<rect x="2" y="2" width="96" height="96" fill="#ddd" stroke="#888" stroke-width="4"/><text x="50" y="66" text-anchor="middle" font-size="50" font-family="${FONT}" fill="#666">?</text>`;
}

function textBlock(lines, x, y, size, opts = {}) {
  const lh = size * (opts.lineHeight || 1.25);
  const attrs = `font-family="${FONT}" font-size="${n(size)}" fill="${opts.fill || COLORS.black}"${opts.weight ? ` font-weight="${opts.weight}"` : ''}${opts.anchor ? ` text-anchor="${opts.anchor}"` : ''}`;
  return `<text x="${n(x)}" y="${n(y)}" ${attrs}>` + lines.map((l, i) =>
    `<tspan x="${n(x)}" dy="${i === 0 ? 0 : n(lh)}"${/^[A-Z ]{4,}$/.test(l) && opts.boldCaps ? ' font-weight="700"' : ''}>${escapeXml(l) || ' '}</tspan>`).join('') + '</text>';
}

export function renderSymbolItem(project, it, view) {
  const def = symbolDef(project, it.symbolId);
  const [px, py] = view.toPage(it.x, it.y);
  const s = it.size || 10;
  const inner = def ? def.svg : missingSvg();
  let out = `<g data-id="${it.id}" class="item item-symbol" transform="translate(${n(px)} ${n(py)})">`;
  out += `<g transform="rotate(${n(it.rotation || 0)})"><svg x="${n(-s / 2)}" y="${n(-s / 2)}" width="${n(s)}" height="${n(s)}" viewBox="0 0 100 100" overflow="visible">${inner}</svg></g>`;
  const label = it.label != null && it.label !== '' ? it.label : (def && def.showLabel ? def.name : '');
  if (label) {
    const fs = Math.max(2.2, s * 0.3);
    out += `<text x="0" y="${n(s / 2 + fs * 1.05)}" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="${n(fs)}" fill="${COLORS.black}" stroke="#fff" stroke-width="${n(fs * 0.25)}" paint-order="stroke" stroke-linejoin="round">${escapeXml(label)}</text>`;
  }
  return out + '</g>';
}

export function renderRouteItem(it, view) {
  const pts = it.points.map(([x, y]) => view.toPage(x, y));
  if (pts.length < 2) return '';
  const w = it.width || 1.4;
  const color = COLORS.green;
  const d = pts.map((p, i) => (i ? 'L' : 'M') + n(p[0]) + ' ' + n(p[1])).join(' ');
  const dash = it.dashed ? ` stroke-dasharray="${n(w * 3)} ${n(w * 2)}"` : '';
  let out = `<g data-id="${it.id}" class="item item-route">`;
  // Brede onzichtbare lijn om makkelijk te kunnen aanklikken.
  out += `<path d="${d}" fill="none" stroke="transparent" stroke-width="${n(Math.max(w * 4, 4))}" class="hit"/>`;
  out += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${n(w)}" stroke-linejoin="round" stroke-linecap="round"${dash}/>`;
  const size = Math.max(w * 2.8, 3.2) * (it.arrowScale || 1);
  for (const a of routeArrowPositions(pts, it.spacing || 25)) {
    const poly = arrowPolygon(a, size).map((p) => n(p[0]) + ',' + n(p[1])).join(' ');
    out += `<polygon points="${poly}" fill="${color}"/>`;
  }
  return out + '</g>';
}

export function renderTextItem(it, view) {
  const [px, py] = view.toPage(it.x, it.y);
  const fs = it.size || 4;
  const lines = String(it.text || '').split('\n');
  const lh = fs * 1.2;
  const y0 = -((lines.length - 1) * lh) / 2;
  const color = it.color || COLORS.black;
  let out = `<g data-id="${it.id}" class="item item-text" transform="translate(${n(px)} ${n(py)})">`;
  out += `<text x="0" y="${n(y0)}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="${n(fs)}"${it.bold ? ' font-weight="700"' : ''} fill="${color}" stroke="#fff" stroke-width="${n(fs * 0.22)}" paint-order="stroke" stroke-linejoin="round">`;
  out += lines.map((l, i) => `<tspan x="0" dy="${i ? n(lh) : 0}">${escapeXml(l) || ' '}</tspan>`).join('');
  return out + '</text></g>';
}

export function renderItems(project, floor, view) {
  // Routes onderop, dan teksten, dan symbolen (zodat symbolen goed zichtbaar blijven).
  const order = { route: 0, text: 1, symbol: 2 };
  const items = [...floor.items].sort((a, b) => (order[a.type] - order[b.type]));
  return items.map((it) => {
    if (it.type === 'symbol') return renderSymbolItem(project, it, view);
    if (it.type === 'route') return renderRouteItem(it, view);
    if (it.type === 'text') return renderTextItem(it, view);
    return '';
  }).join('');
}

function renderTitle(project, floor, L) {
  if (floor.showTitle === false) return '';
  const t = project.template;
  const { title, k } = L;
  const label = escapeXml(t.titleText || 'ONTRUIMINGSPLATTEGROND');
  const sub = escapeXml([project.name, floor.name].filter(Boolean).join(' · '));
  const fs = 9 * k;
  if (t.titleStyle === 'text') {
    return `<g class="title"><text x="${n(title.x)}" y="${n(title.y + title.h * 0.68)}" font-family="${FONT}" font-weight="700" font-size="${n(fs)}" fill="${COLORS.green}">${label}</text>` +
      `<text x="${n(title.x + title.w)}" y="${n(title.y + title.h * 0.66)}" text-anchor="end" font-family="${FONT}" font-weight="700" font-size="${n(fs * 0.6)}" fill="${COLORS.black}">${sub}</text>` +
      `<line x1="${n(title.x)}" y1="${n(title.y + title.h)}" x2="${n(title.x + title.w)}" y2="${n(title.y + title.h)}" stroke="${COLORS.green}" stroke-width="${n(0.8 * k)}"/></g>`;
  }
  return `<g class="title"><rect x="${n(title.x)}" y="${n(title.y)}" width="${n(title.w)}" height="${n(title.h)}" fill="${COLORS.green}"/>` +
    `<text x="${n(title.x + 5 * k)}" y="${n(title.y + title.h * 0.68)}" font-family="${FONT}" font-weight="700" font-size="${n(fs)}" fill="#fff">${label}</text>` +
    `<text x="${n(title.x + title.w - 5 * k)}" y="${n(title.y + title.h * 0.66)}" text-anchor="end" font-family="${FONT}" font-weight="700" font-size="${n(fs * 0.6)}" fill="#fff">${sub}</text></g>`;
}

function renderLegend(project, floor, box, k) {
  const entries = legendEntries(project, floor);
  const pad = 3 * k;
  const head = 6 * k;
  let out = `<g class="legend"><rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" fill="#fff" stroke="${COLORS.black}" stroke-width="${n(0.35 * k)}"/>`;
  out += `<text x="${n(box.x + pad)}" y="${n(box.y + pad + head * 0.7)}" font-family="${FONT}" font-weight="700" font-size="${n(4.6 * k)}">LEGENDA</text>`;
  const availH = box.h - pad * 2 - head - 1.5 * k;
  let rowH = 8 * k;
  let cols = 1;
  if (entries.length * rowH > availH) cols = 2;
  const perCol = Math.ceil(entries.length / cols);
  if (perCol * rowH > availH) rowH = Math.max(3.2 * k, availH / Math.max(1, perCol));
  const colW = (box.w - pad * 2) / cols;
  const icon = Math.min(rowH * 0.8, 6.5 * k);
  const fs = Math.min(3.3 * k, rowH * 0.45) * (cols === 2 ? 0.88 : 1);
  entries.forEach((e, i) => {
    const c = Math.floor(i / perCol), r = i % perCol;
    const x = box.x + pad + c * colW;
    const y = box.y + pad + head + 1.5 * k + r * rowH;
    const cy = y + rowH / 2;
    if (e.kind === 'route') {
      const x2 = x + icon * 1.0;
      out += `<line x1="${n(x)}" y1="${n(cy)}" x2="${n(x2 - icon * 0.3)}" y2="${n(cy)}" stroke="${COLORS.green}" stroke-width="${n(1.4 * k)}"/>`;
      const poly = arrowPolygon({ x: x2, y: cy, ux: 1, uy: 0 }, icon * 0.5).map((p) => n(p[0]) + ',' + n(p[1])).join(' ');
      out += `<polygon points="${poly}" fill="${COLORS.green}"/>`;
    } else {
      out += `<svg x="${n(x)}" y="${n(cy - icon / 2)}" width="${n(icon)}" height="${n(icon)}" viewBox="0 0 100 100">${e.svg}</svg>`;
    }
    const lines = wrapText(e.name, colW - icon - 3 * k, fs).slice(0, 2);
    const ty = cy + fs * 0.35 - ((lines.length - 1) * fs * 1.1) / 2;
    out += textBlock(lines, x + icon + 2 * k, ty, fs, { lineHeight: 1.1 });
  });
  return out + '</g>';
}

function renderInstructions(t, box, k) {
  const fs = 3 * k;
  const pad = 3 * k;
  const lines = wrapText(t.instructions || '', box.w - pad * 2, fs);
  const maxLines = Math.floor((box.h - pad * 2) / (fs * 1.25));
  return `<g class="instructions"><rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" fill="#fff" stroke="${COLORS.black}" stroke-width="${n(0.35 * k)}"/>` +
    textBlock(lines.slice(0, maxLines), box.x + pad, box.y + pad + fs, fs, { boldCaps: true }) + '</g>';
}

function renderCompany(project, floor, box, k) {
  const t = project.template;
  const pad = 3 * k;
  let out = `<g class="company"><rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" fill="#fff" stroke="${COLORS.black}" stroke-width="${n(0.35 * k)}"/>`;
  let y = box.y + pad;
  if (t.logo) {
    const lh = Math.min(16 * k, box.h * 0.35);
    out += `<image x="${n(box.x + pad)}" y="${n(y)}" width="${n(box.w - pad * 2)}" height="${n(lh)}" preserveAspectRatio="xMinYMid meet" href="${t.logo}"/>`;
    y += lh + 2 * k;
  }
  const fs = 3 * k;
  if (t.companyName) {
    out += textBlock([t.companyName], box.x + pad, y + fs * 1.1, fs * 1.2, { weight: 700 });
    y += fs * 1.7;
  }
  if (t.contact) {
    const lines = wrapText(t.contact, box.w - pad * 2, fs * 0.9);
    out += textBlock(lines, box.x + pad, y + fs, fs * 0.9);
    y += lines.length * fs * 0.9 * 1.25 + fs * 0.6;
  }
  // Projectgegevens onderaan
  const info = [];
  if (project.name) info.push('Object: ' + project.name);
  if (project.address) info.push('Adres: ' + project.address);
  info.push('Verdieping: ' + (floor.name || ''));
  if (project.date) info.push('Datum: ' + formatDate(project.date));
  if (t.footerNote) info.push(t.footerNote);
  const fs2 = 2.7 * k;
  const infoLines = info.flatMap((l) => wrapText(l, box.w - pad * 2, fs2));
  const iy = box.y + box.h - pad - (infoLines.length - 1) * fs2 * 1.25;
  out += textBlock(infoLines, box.x + pad, iy, fs2);
  return out + '</g>';
}

export function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : iso || '';
}

function sideBoxes(project, floor, L) {
  const { side, k, gap } = L;
  const t = project.template;
  const showLegend = floor.showLegend !== false;
  const companyH = (t.logo ? 62 : 46) * k;
  const instrH = t.showInstructions && t.instructions ? 64 * k : 0;
  const boxes = {};
  if (side.dir === 'column') {
    let y = side.y;
    const legendH = side.h - companyH - (instrH ? instrH + gap : 0) - gap;
    if (showLegend) { boxes.legend = { x: side.x, y, w: side.w, h: legendH }; }
    y += legendH + gap;
    if (instrH) { boxes.instructions = { x: side.x, y, w: side.w, h: instrH }; y += instrH + gap; }
    boxes.company = { x: side.x, y: side.y + side.h - companyH, w: side.w, h: companyH };
  } else {
    const compW = side.w * 0.3;
    const instrW = instrH ? side.w * 0.3 : 0;
    const legendW = side.w - compW - (instrW ? instrW + gap : 0) - gap;
    let x = side.x;
    if (showLegend) boxes.legend = { x, y: side.y, w: legendW, h: side.h };
    x += legendW + gap;
    if (instrW) { boxes.instructions = { x, y: side.y, w: instrW, h: side.h }; x += instrW + gap; }
    boxes.company = { x: side.x + side.w - compW, y: side.y, w: compW, h: side.h };
  }
  return boxes;
}

/**
 * Berekent alle onderdelen van een pagina.
 * Geeft { L, view, layoutSvg, itemsSvg, bg } terug.
 */
export function renderFloorParts(project, floor) {
  const L = computeLayout(project.template, floor);
  const view = makeView(floor, L.frame);
  const boxes = sideBoxes(project, floor, L);
  let layout = `<rect x="0" y="0" width="${L.W}" height="${L.H}" fill="#fff"/>`;
  layout += renderTitle(project, floor, L);
  if (boxes.legend) layout += renderLegend(project, floor, boxes.legend, L.k);
  if (boxes.instructions) layout += renderInstructions(project.template, boxes.instructions, L.k);
  layout += renderCompany(project, floor, boxes.company, L.k);
  const frameSvg = `<rect class="frame" x="${n(L.frame.x)}" y="${n(L.frame.y)}" width="${n(L.frame.w)}" height="${n(L.frame.h)}" fill="none" stroke="${COLORS.black}" stroke-width="${n(0.35 * L.k)}"/>`;
  let bg = null;
  if (floor.background && project.assets[floor.background.assetId]) {
    bg = {
      href: project.assets[floor.background.assetId],
      width: floor.background.width,
      height: floor.background.height,
      transform: view.transform,
    };
  }
  return { L, view, boxes, layoutSvg: layout, frameSvg, itemsSvg: renderItems(project, floor, view), bg };
}

/** Complete, losstaande SVG van een verdieping (voor export). */
export function floorSvgString(project, floor) {
  const P = renderFloorParts(project, floor);
  const { L } = P;
  const clipId = 'clip-' + floor.id;
  const f = L.frame;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.W} ${L.H}" width="${L.W}mm" height="${L.H}mm">`;
  s += `<defs><clipPath id="${clipId}"><rect x="${n(f.x)}" y="${n(f.y)}" width="${n(f.w)}" height="${n(f.h)}"/></clipPath></defs>`;
  s += P.layoutSvg;
  s += `<g clip-path="url(#${clipId})">`;
  if (P.bg) s += `<image href="${P.bg.href}" x="0" y="0" width="${P.bg.width}" height="${P.bg.height}" transform="${P.bg.transform}" preserveAspectRatio="none"/>`;
  s += P.itemsSvg + '</g>';
  s += P.frameSvg + '</svg>';
  return s;
}
