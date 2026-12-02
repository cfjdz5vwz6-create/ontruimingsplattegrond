// Het tekenvlak: tonen van de pagina, zoomen/pannen, selecteren, slepen,
// schalen, vluchtroutes tekenen en teksten plaatsen.

import { renderFloorParts, renderRouteItem } from './render.js';
import { uid } from './model.js';

const NS = 'http://www.w3.org/2000/svg';
const n = (v) => Math.round(v * 1000) / 1000;

function svgEl(tag, attrs = {}) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

export class Editor {
  constructor(host, app) {
    this.host = host;
    this.app = app; // { project(), floor(), commit(label), selectionChanged(), readOnly(), addSymbolAt(id,x,y), editText(item) }
    this.tool = 'select';
    this.placeSymbolId = null;
    this.selectedId = null;
    this.draft = null; // route in aanmaak: [[x,y],...] (wereld)
    this.hover = null;
    this.drag = null;
    this.spaceDown = false;
    this.vb = null;

    this.svg = svgEl('svg', { class: 'page-svg', tabindex: '0' });
    this.desk = svgEl('rect', { class: 'desk', x: -5000, y: -5000, width: 10000, height: 10000 });
    this.gShadow = svgEl('rect', { class: 'page-shadow' });
    this.gLayout = svgEl('g', { class: 'g-layout' });
    const defs = svgEl('defs');
    this.clipRect = svgEl('rect');
    const clip = svgEl('clipPath', { id: 'frame-clip' });
    clip.append(this.clipRect);
    defs.append(clip);
    this.gBg = svgEl('g', { 'clip-path': 'url(#frame-clip)' });
    this.bgImg = svgEl('image', { preserveAspectRatio: 'none' });
    this.gErase = svgEl('g', { class: 'g-erase' });
    this.gBg.append(this.bgImg, this.gErase);
    this.gItems = svgEl('g', { class: 'g-items' });
    this.gFrame = svgEl('g', { class: 'g-frame' });
    this.gSel = svgEl('g', { class: 'g-sel' });
    this.gDraft = svgEl('g', { class: 'g-draft' });
    this.svg.append(defs, this.desk, this.gShadow, this.gLayout, this.gBg, this.gItems, this.gFrame, this.gSel, this.gDraft);
    host.append(this.svg);

    this.bindEvents();
    new ResizeObserver(() => this.onResize()).observe(host);
  }

  // ---------------------------------------------------------------
  // Weergave
  // ---------------------------------------------------------------

  get parts() { return this._parts; }

  render() {
    const project = this.app.project();
    const floor = this.app.floor();
    if (!project || !floor) return;
    const P = renderFloorParts(project, floor);
    this._parts = P;
    const { L } = P;
    if (!this.vb || this._pageW !== L.W || this._pageH !== L.H) {
      this._pageW = L.W; this._pageH = L.H;
      this.fit();
    }
    this.gShadow.setAttribute('x', 1.5); this.gShadow.setAttribute('y', 1.5);
    this.gShadow.setAttribute('width', L.W); this.gShadow.setAttribute('height', L.H);
    this.gLayout.innerHTML = P.layoutSvg;
    const f = L.frame;
    for (const [k, v] of Object.entries({ x: f.x, y: f.y, width: f.w, height: f.h })) this.clipRect.setAttribute(k, v);
    if (P.bg) {
      if (this._bgHref !== P.bg.href) { this.bgImg.setAttribute('href', P.bg.href); this._bgHref = P.bg.href; }
      this.bgImg.setAttribute('width', P.bg.width);
      this.bgImg.setAttribute('height', P.bg.height);
      this.bgImg.setAttribute('transform', P.bg.transform);
      this.gErase.setAttribute('transform', P.bg.transform);
      this.bgImg.style.display = '';
    } else {
      this.bgImg.style.display = 'none';
    }
    this.gItems.innerHTML = P.itemsSvg;
    let frameHtml = P.frameSvg;
    if (!P.bg) {
      frameHtml += `<text x="${n(f.x + f.w / 2)}" y="${n(f.y + f.h / 2)}" text-anchor="middle" class="empty-hint" font-size="${n(6 * L.k)}">Klik op "Ondergrond inladen" om een plattegrond (PDF of foto) in te laden</text>`;
    }
    this.gFrame.innerHTML = frameHtml;
    this.renderSelection();
    this.renderDraft();
  }

  fit() {
    const r = this.host.getBoundingClientRect();
    const W = this._pageW || 420, H = this._pageH || 297;
    const pad = 12;
    const aspect = (r.height || 600) / (r.width || 800);
    let w = W + pad * 2, h = w * aspect;
    if (h < H + pad * 2) { h = H + pad * 2; w = h / aspect; }
    this.vb = { x: W / 2 - w / 2, y: H / 2 - h / 2, w, h };
    this.applyVb();
  }

  onResize() {
    if (!this.vb) return;
    const r = this.host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const cx = this.vb.x + this.vb.w / 2, cy = this.vb.y + this.vb.h / 2;
    this.vb.h = this.vb.w * (r.height / r.width);
    this.vb.x = cx - this.vb.w / 2; this.vb.y = cy - this.vb.h / 2;
    this.applyVb();
  }

  applyVb() {
    const { x, y, w, h } = this.vb;
    this.svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  }

  zoomBy(factor, cx, cy) {
    const vb = this.vb;
    if (cx == null) { cx = vb.x + vb.w / 2; cy = vb.y + vb.h / 2; }
    const nw = Math.max(20, Math.min(4000, vb.w * factor));
    const f = nw / vb.w;
    vb.x = cx - (cx - vb.x) * f;
    vb.y = cy - (cy - vb.y) * f;
    vb.w = nw; vb.h = vb.h * f;
    this.applyVb();
    this.renderSelection();
  }

  /** Schermcoördinaten -> paginacoördinaten (mm). */
  toPage(e) {
    const pt = this.svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = this.svg.getScreenCTM();
    const p = pt.matrixTransform(m.inverse());
    return [p.x, p.y];
  }

  toWorld(e) {
    const [px, py] = this.toPage(e);
    return this._parts.view.toWorld(px, py);
  }

  /** Grootte van één schermpixel in mm (voor handgrepen). */
  pxMm() {
    const r = this.svg.getBoundingClientRect();
    return this.vb.w / (r.width || 1);
  }

  // ---------------------------------------------------------------
  // Selectie
  // ---------------------------------------------------------------

  select(id) {
    this.selectedId = id;
    this.renderSelection();
    this.app.selectionChanged();
  }

  selected() {
    const floor = this.app.floor();
    return floor && floor.items.find((it) => it.id === this.selectedId) || null;
  }

  itemBox(it) {
    const view = this._parts.view;
    if (it.type === 'symbol') {
      const [px, py] = view.toPage(it.x, it.y);
      const s = it.size || 10;
      return { x: px - s / 2, y: py - s / 2, w: s, h: s, cx: px, cy: py };
    }
    if (it.type === 'text') {
      const [px, py] = view.toPage(it.x, it.y);
      const fs = it.size || 4;
      const lines = String(it.text || '').split('\n');
      const w = Math.max(...lines.map((l) => l.length), 1) * fs * 0.56;
      const h = lines.length * fs * 1.2;
      return { x: px - w / 2, y: py - h / 2, w, h, cx: px, cy: py };
    }
    return null;
  }

  renderSelection() {
    this.gSel.innerHTML = '';
    const it = this.selected();
    if (!it || !this._parts) return;
    const px = this.pxMm();
    const hs = 7 * px; // handgreep ~7 schermpixels
    if (it.type === 'route') {
      const view = this._parts.view;
      const pts = it.points.map(([x, y]) => view.toPage(x, y));
      this.gSel.append(svgEl('polyline', { class: 'sel-route', points: pts.map((p) => p.join(',')).join(' '), 'stroke-width': 2 * px }));
      if (this.app.readOnly()) return;
      for (let i = 1; i < pts.length; i++) {
        const mx = (pts[i][0] + pts[i - 1][0]) / 2, my = (pts[i][1] + pts[i - 1][1]) / 2;
        this.gSel.append(svgEl('circle', { class: 'handle mid', cx: mx, cy: my, r: hs * 0.45, 'data-handle': 'mid', 'data-i': i, 'stroke-width': px }));
      }
      pts.forEach((p, i) => {
        this.gSel.append(svgEl('rect', { class: 'handle vertex', x: p[0] - hs / 2, y: p[1] - hs / 2, width: hs, height: hs, 'data-handle': 'vertex', 'data-i': i, 'stroke-width': px }));
      });
      return;
    }
    const b = this.itemBox(it);
    if (!b) return;
    const m = 1.5 * px;
    this.gSel.append(svgEl('rect', { class: 'sel-box', x: b.x - m, y: b.y - m, width: b.w + 2 * m, height: b.h + 2 * m, 'stroke-width': 1.5 * px, 'stroke-dasharray': `${4 * px} ${3 * px}` }));
    if (this.app.readOnly()) return;
    this.gSel.append(svgEl('rect', { class: 'handle scale', x: b.x + b.w + m - hs / 2, y: b.y + b.h + m - hs / 2, width: hs, height: hs, 'data-handle': 'scale', 'stroke-width': px }));
    const sym = it.type === 'symbol' && this.app.project().symbols[it.symbolId];
    if (sym && sym.rotatable) {
      const rx = b.cx, ry = b.y - m - 6 * px;
      this.gSel.append(svgEl('line', { class: 'rot-line', x1: rx, y1: b.y - m, x2: rx, y2: ry, 'stroke-width': px }));
      this.gSel.append(svgEl('circle', { class: 'handle rotate', cx: rx, cy: ry, r: hs * 0.55, 'data-handle': 'rotate', 'stroke-width': px }));
    }
  }

  renderDraft(cursor) {
    this.gDraft.innerHTML = '';
    if (!this.draft || !this._parts) return;
    const pts = [...this.draft];
    if (cursor) pts.push(cursor);
    if (pts.length >= 2) {
      this.gDraft.innerHTML = renderRouteItem({ id: 'draft', type: 'route', points: pts, width: this.app.routeDefaults().width, spacing: this.app.routeDefaults().spacing }, this._parts.view);
    }
    const view = this._parts.view;
    const px = this.pxMm();
    for (const [x, y] of this.draft) {
      const [a, b] = view.toPage(x, y);
      this.gDraft.append(svgEl('circle', { cx: a, cy: b, r: 3 * px, class: 'draft-pt' }));
    }
  }

  // ---------------------------------------------------------------
  // Gereedschap
  // ---------------------------------------------------------------

  setTool(tool, symbolId = null) {
    if (this.draft && tool !== 'route') this.finishRoute();
    this.tool = tool;
    this.placeSymbolId = symbolId;
    this.svg.dataset.tool = tool;
    this.renderDraft();
    this.app.toolChanged(tool, symbolId);
  }

  finishRoute() {
    const d = this.draft;
    this.draft = null;
    this.renderDraft();
    if (!d) return;
    // Dubbele punten (van dubbelklik) opruimen
    const pts = [];
    const tol = 1.2 / this._parts.view.scale; // 1.2 mm op papier
    for (const p of d) {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > tol) pts.push(p);
    }
    if (pts.length < 2) return;
    const defs = this.app.routeDefaults();
    const item = { id: uid('r'), type: 'route', points: pts, width: defs.width, spacing: defs.spacing, dashed: false };
    this.app.floor().items.push(item);
    this.app.commit('Vluchtroute tekenen');
    this.select(item.id);
    this.render();
  }

  cancelDraft() {
    this.draft = null;
    this.renderDraft();
  }

  snapPoint(world, shift) {
    if (!this.draft || !this.draft.length) return world;
    // "Rechte lijnen" aan: alleen horizontaal/verticaal (Shift = vrij).
    // Uit: vrij tekenen (Shift = stappen van 45 graden).
    const straight = this.app.straightLines();
    if (straight ? shift : !shift) return world;
    const view = this._parts.view;
    const last = this.draft[this.draft.length - 1];
    const [lx, ly] = view.toPage(last[0], last[1]);
    const [px, py] = view.toPage(world[0], world[1]);
    const ang = Math.atan2(py - ly, px - lx);
    const step = straight ? Math.PI / 2 : Math.PI / 4;
    const a = Math.round(ang / step) * step;
    const d = Math.hypot(px - lx, py - ly);
    return view.toWorld(lx + Math.cos(a) * d, ly + Math.sin(a) * d);
  }

  // ---------------------------------------------------------------
  // Muis en toetsenbord
  // ---------------------------------------------------------------

  bindEvents() {
    const svg = this.svg;
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [cx, cy] = this.toPage(e);
      if (this.tool === 'bgmove' && !this.app.readOnly()) {
        this.app.zoomBackground(e.deltaY < 0 ? 1.05 : 1 / 1.05);
        return;
      }
      this.zoomBy(e.deltaY > 0 ? 1.12 : 1 / 1.12, cx, cy);
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => this.onDown(e));
    svg.addEventListener('pointermove', (e) => this.onMove(e));
    svg.addEventListener('pointerup', (e) => this.onUp(e));
    svg.addEventListener('pointercancel', (e) => this.onUp(e));
    svg.addEventListener('dblclick', (e) => {
      if (this.tool === 'route' && this.draft) { this.finishRoute(); return; }
      const h = e.target.closest('[data-handle]');
      if (h && h.dataset.handle === 'vertex') { this.removeVertex(Number(h.dataset.i)); return; }
      const itemEl = e.target.closest('[data-id]');
      if (itemEl && this.tool === 'select') {
        const it = this.app.floor().items.find((i) => i.id === itemEl.dataset.id);
        if (it && it.type === 'text' && !this.app.readOnly()) this.app.editText(it);
      }
    });
    svg.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.tool === 'route' && this.draft) this.finishRoute();
    });

    // Slepen vanuit de zijbalk
    svg.addEventListener('dragover', (e) => { if (!this.app.readOnly()) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    svg.addEventListener('drop', (e) => {
      e.preventDefault();
      if (this.app.readOnly()) return;
      const id = e.dataTransfer.getData('text/x-symbol');
      if (!id) return;
      const [x, y] = this.toWorld(e);
      this.app.addSymbolAt(id, x, y);
    });
  }

  onDown(e) {
    this.svg.focus({ preventScroll: true });
    const ro = this.app.readOnly();
    const pan = e.button === 1 || this.spaceDown || this.tool === 'pan';
    if (pan || e.button === 2) {
      if (e.button === 2) return;
      this.startPan(e);
      return;
    }
    if (e.button !== 0) return;
    if (this.tool === 'route' && !ro) {
      const w = this.snapPoint(this.toWorld(e), e.shiftKey);
      if (!this.draft) this.draft = [];
      this.draft.push(w);
      this.renderDraft();
      return;
    }
    if (this.tool === 'text' && !ro) {
      const [x, y] = this.toWorld(e);
      this.app.addTextAt(x, y);
      return;
    }
    if (this.tool === 'place' && this.placeSymbolId && !ro) {
      const [x, y] = this.toWorld(e);
      this.app.addSymbolAt(this.placeSymbolId, x, y, { keepTool: e.shiftKey });
      return;
    }
    if (this.tool === 'erase' && !ro) {
      const floor = this.app.floor();
      if (!floor.background) return;
      const w = this.toWorld(e);
      const width = this.app.eraseSettings().size / this._parts.view.scale;
      this.drag = { kind: 'erase', mode: this.app.eraseSettings().mode, points: [w], start: w, width, moved: true };
      this.svg.setPointerCapture(e.pointerId);
      this.renderErase();
      return;
    }
    if (this.tool === 'bgmove' && !ro) {
      const floor = this.app.floor();
      this.drag = { kind: 'bg', start: this.toPage(e), view: { ...floor.view }, moved: false };
      this.svg.setPointerCapture(e.pointerId);
      return;
    }
    // Selecteren
    const h = e.target.closest('[data-handle]');
    const it = this.selected();
    if (h && it && !ro) {
      const kind = h.dataset.handle;
      const i = Number(h.dataset.i);
      if (kind === 'vertex' && e.altKey) { this.removeVertex(i); return; }
      if (kind === 'mid') {
        it.points.splice(i, 0, this.toWorld(e));
        this.drag = { kind: 'vertex', i, moved: true };
      } else {
        this.drag = { kind, i, start: this.toPage(e), orig: JSON.parse(JSON.stringify(it)), moved: false };
      }
      this.svg.setPointerCapture(e.pointerId);
      return;
    }
    const itemEl = e.target.closest('[data-id]');
    if (itemEl) {
      const id = itemEl.dataset.id;
      if (id !== this.selectedId) this.select(id);
      if (ro) return;
      const item = this.selected();
      if (e.altKey || e.ctrlKey) {
        // Alt/Ctrl+slepen = kopie maken
        const copy = JSON.parse(JSON.stringify(item));
        copy.id = uid(item.type[0]);
        this.app.floor().items.push(copy);
        this.selectedId = copy.id;
        this.drag = { kind: 'move', start: this.toPage(e), startW: this.toWorld(e), orig: JSON.parse(JSON.stringify(copy)), moved: true, label: 'Dupliceren' };
      } else {
        this.drag = { kind: 'move', start: this.toPage(e), startW: this.toWorld(e), orig: JSON.parse(JSON.stringify(item)), moved: false };
      }
      this.svg.setPointerCapture(e.pointerId);
      return;
    }
    if (this.selectedId) this.select(null);
    this.startPan(e);
  }

  startPan(e) {
    this.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vb: { ...this.vb } };
    this.svg.setPointerCapture(e.pointerId);
    this.svg.classList.add('panning');
  }

  onMove(e) {
    if (this.tool === 'erase') this.renderEraseCursor(e);
    if (this.drag && this.drag.kind === 'erase') {
      const w = this.toWorld(e);
      if (this.drag.mode === 'rect') this.drag.end = w; else this.drag.points.push(w);
      this.renderErase();
      return;
    }
    if (!this.drag) {
      if (this.tool === 'route' && this.draft) this.renderDraft(this.snapPoint(this.toWorld(e), e.shiftKey));
      return;
    }
    const d = this.drag;
    if (d.kind === 'pan') {
      const r = this.svg.getBoundingClientRect();
      const f = this.vb.w / r.width;
      this.vb.x = d.vb.x - (e.clientX - d.sx) * f;
      this.vb.y = d.vb.y - (e.clientY - d.sy) * f;
      this.applyVb();
      return;
    }
    const it = this.selected();
    if (d.kind === 'bg') {
      const floor = this.app.floor();
      const [px, py] = this.toPage(e);
      const view = this._parts.view;
      // Verschuiving op papier omrekenen naar wereldverschuiving (rekening houdend met draaiing).
      const [ax, ay] = view.toWorld(d.start[0], d.start[1]);
      const [bx, by] = view.toWorld(px, py);
      floor.view.panX = d.view.panX - (bx - ax);
      floor.view.panY = d.view.panY - (by - ay);
      d.start = [px, py];
      d.view = { ...floor.view };
      d.moved = true;
      this.render();
      return;
    }
    if (!it) return;
    if (d.kind === 'move') {
      const [wx, wy] = this.toWorld(e);
      const dx = wx - d.startW[0], dy = wy - d.startW[1];
      const [px, py] = this.toPage(e);
      if (!d.moved && Math.hypot(px - d.start[0], py - d.start[1]) < 0.8 * this.pxMm() * 3) return;
      d.moved = true;
      if (it.type === 'route') it.points = d.orig.points.map(([x, y]) => [x + dx, y + dy]);
      else { it.x = d.orig.x + dx; it.y = d.orig.y + dy; }
      this.render();
    } else if (d.kind === 'scale') {
      const b = this.itemBox(d.orig);
      const [px, py] = this.toPage(e);
      const r0 = Math.max(Math.abs(d.start[0] - b.cx), Math.abs(d.start[1] - b.cy)) || 1;
      const r1 = Math.max(Math.abs(px - b.cx), Math.abs(py - b.cy));
      const f = r1 / r0;
      d.moved = true;
      if (it.type === 'symbol') it.size = Math.max(3, Math.min(120, Math.round(d.orig.size * f * 10) / 10));
      if (it.type === 'text') it.size = Math.max(1.5, Math.min(60, Math.round(d.orig.size * f * 10) / 10));
      this.render();
      this.app.selectionChanged(true);
    } else if (d.kind === 'rotate') {
      const b = this.itemBox(d.orig);
      const [px, py] = this.toPage(e);
      let a = (Math.atan2(py - b.cy, px - b.cx) * 180) / Math.PI + 90;
      if (!e.shiftKey) a = Math.round(a / 15) * 15; // Shift = vrij draaien
      it.rotation = ((a % 360) + 360) % 360;
      d.moved = true;
      this.render();
      this.app.selectionChanged(true);
    } else if (d.kind === 'vertex') {
      it.points[d.i] = this.toWorld(e);
      d.moved = true;
      this.render();
    }
  }

  onUp(e) {
    const d = this.drag;
    this.drag = null;
    this.svg.classList.remove('panning');
    try { this.svg.releasePointerCapture(e.pointerId); } catch (_) { /* */ }
    if (!d) return;
    if (d.kind === 'pan') return;
    if (d.kind === 'erase') {
      const shape = d.mode === 'rect'
        ? (d.end ? { kind: 'rect', x1: d.start[0], y1: d.start[1], x2: d.end[0], y2: d.end[1] } : null)
        : { kind: 'brush', points: d.points, width: d.width };
      if (shape) this.app.applyErase(shape).then(() => { this.gErase.innerHTML = ''; });
      else this.gErase.innerHTML = '';
      return;
    }
    if (d.moved) {
      const labels = { move: 'Verplaatsen', scale: 'Schalen', rotate: 'Draaien', vertex: 'Route aanpassen', bg: 'Ondergrond verschuiven' };
      this.app.commit(d.label || labels[d.kind] || 'Wijzigen');
      this.app.selectionChanged();
    }
  }

  renderErase() {
    const d = this.drag;
    this.gErase.innerHTML = '';
    if (!d || d.kind !== 'erase') return;
    if (d.mode === 'rect') {
      if (!d.end) return;
      const x = Math.min(d.start[0], d.end[0]), y = Math.min(d.start[1], d.end[1]);
      this.gErase.append(svgEl('rect', { x, y, width: Math.abs(d.end[0] - d.start[0]), height: Math.abs(d.end[1] - d.start[1]), fill: '#fff', stroke: '#e11d48', 'stroke-width': 2, 'stroke-dasharray': '6 4', 'vector-effect': 'non-scaling-stroke' }));
    } else {
      const pts = d.points.length === 1 ? [d.points[0], [d.points[0][0] + 0.01, d.points[0][1]]] : d.points;
      this.gErase.append(svgEl('polyline', { points: pts.map((p) => p.join(',')).join(' '), fill: 'none', stroke: '#fff', 'stroke-width': d.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    }
  }

  renderEraseCursor(e) {
    if (this.app.eraseSettings().mode !== 'brush') { this.gDraft.innerHTML = ''; return; }
    const [px, py] = this.toPage(e);
    this.gDraft.innerHTML = '';
    this.gDraft.append(svgEl('circle', { cx: px, cy: py, r: this.app.eraseSettings().size / 2, fill: 'none', stroke: '#e11d48', 'stroke-width': this.pxMm() * 1.2 }));
  }

  removeVertex(i) {
    const it = this.selected();
    if (!it || it.type !== 'route' || this.app.readOnly()) return;
    if (it.points.length <= 2) return;
    it.points.splice(i, 1);
    this.app.commit('Routepunt verwijderen');
    this.render();
  }
}
