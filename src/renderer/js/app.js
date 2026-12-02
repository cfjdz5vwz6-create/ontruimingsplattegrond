// Hoofdprogramma: knoppen, zijbalken, projectbeheer, ongedaan maken.
import { api } from './api.js';
import {
  newProject, newFloor, migrateProject, pruneProject, uid, defaultTemplate, PAGE_SIZES, computeLayout, pageDimensions, orthogonalize,
} from './model.js';
import { BUILTIN_SYMBOLS, CATEGORIES, symbolSvgDocument, importSymbolContent } from './symbols.js';
import { floorSvgString, formatDate } from './render.js';
import { Editor } from './editor.js';
import { openCleanupDialog } from './cleanup.js';
import { runChecks } from './check.js';
import { el, modal, alertBox, confirmBox, promptBox, toast, fileToDataUrl, loadImage } from './ui.js';
import { openAutoPlan } from './autoplan.js';

const $ = (s) => document.querySelector(s);

const state = {
  project: null,
  floorIndex: 0,
  file: null,
  readOnly: false,
  lockOwner: null,
  dirty: false,
  settings: null,
  userSymbols: [],
  info: {},
  undo: [],
  redo: [],
  current: null,
  routeDefaults: { width: 1.4, spacing: 25 },
  straight: true,
  erase: { size: 4, mode: 'brush' },
};

let editor = null;

// ------------------------------------------------------------------
// Ongedaan maken / opnieuw (snapshots zonder afbeeldingen)
// ------------------------------------------------------------------

function snapshot() {
  const { assets, ...rest } = state.project;
  return JSON.stringify({ p: rest, f: state.floorIndex, sel: editor ? editor.selectedId : null });
}

function resetHistory() {
  state.undo = [];
  state.redo = [];
  state.current = snapshot();
  updateUndoButtons();
}

function commit(label = '') {
  const snap = snapshot();
  if (snap === state.current) return;
  state.undo.push({ snap: state.current, label });
  if (state.undo.length > 200) state.undo.shift();
  state.redo = [];
  state.current = snap;
  setDirty(true);
  updateUndoButtons();
}

function restore(snap) {
  const { p, f, sel } = JSON.parse(snap);
  const assets = state.project.assets;
  state.project = { ...p, assets };
  state.floorIndex = Math.min(f, state.project.floors.length - 1);
  state.current = snap;
  if (editor) editor.selectedId = sel;
  setDirty(true);
  refreshAll();
}

function undo() {
  if (state.readOnly || !state.undo.length) return;
  if (editor.draft) { editor.cancelDraft(); return; }
  const u = state.undo.pop();
  state.redo.push({ snap: state.current, label: u.label });
  restore(u.snap);
  toast('Ongedaan: ' + (u.label || 'wijziging'));
  updateUndoButtons();
}

function redo() {
  if (state.readOnly || !state.redo.length) return;
  const r = state.redo.pop();
  state.undo.push({ snap: state.current, label: r.label });
  restore(r.snap);
  toast('Opnieuw: ' + (r.label || 'wijziging'));
  updateUndoButtons();
}

function updateUndoButtons() {
  $('#btn-undo').disabled = state.readOnly || !state.undo.length;
  $('#btn-redo').disabled = state.readOnly || !state.redo.length;
  $('#btn-undo').title = 'Ongedaan maken' + (state.undo.length ? ': ' + state.undo[state.undo.length - 1].label : '') + ' (Ctrl+Z)';
  $('#btn-redo').title = 'Opnieuw uitvoeren' + (state.redo.length ? ': ' + state.redo[state.redo.length - 1].label : '') + ' (Ctrl+Y)';
}

function setDirty(d) {
  state.dirty = d;
  updateTitle();
}

function updateTitle() {
  const name = state.file ? state.file.split(/[\\/]/).pop() : 'Nieuw project (niet opgeslagen)';
  document.title = (state.dirty ? '● ' : '') + name + ' – Ontruimingsplattegrond';
  $('#status-file').textContent = state.file || 'Nog niet opgeslagen';
  const lock = $('#status-lock');
  if (!state.file) { lock.textContent = ''; lock.className = ''; }
  else if (state.readOnly) {
    lock.textContent = '🔒 Alleen-lezen' + (state.lockOwner ? ` – in gebruik door ${state.lockOwner.user} (${state.lockOwner.computer})` : '');
    lock.className = 'ro';
  } else { lock.textContent = '✎ Jij bewerkt dit project (vergrendeld voor anderen)'; lock.className = 'own'; }
  document.body.classList.toggle('readonly', state.readOnly);
  $('#readonly-banner').hidden = !state.readOnly;
  if (state.readOnly) {
    $('#readonly-text').textContent = state.lockOwner
      ? `Alleen-lezen: dit project wordt bewerkt door ${state.lockOwner.user} op ${state.lockOwner.computer}. Je kunt kijken en exporteren, en een kopie opslaan.`
      : 'Alleen-lezen geopend. Je kunt kijken en exporteren, en een kopie opslaan.';
  }
}

// ------------------------------------------------------------------
// Toegang voor de editor
// ------------------------------------------------------------------

const appApi = {
  project: () => state.project,
  floor: () => state.project && state.project.floors[state.floorIndex],
  readOnly: () => state.readOnly,
  commit,
  routeDefaults: () => state.routeDefaults,
  selectionChanged: (live) => renderProps(live),
  toolChanged: (tool, symbolId) => updateToolButtons(tool, symbolId),
  addSymbolAt,
  addTextAt,
  editText,
  zoomBackground,
  straightLines: () => state.straight,
  eraseSettings: () => state.erase,
  applyErase,
};

// ------------------------------------------------------------------
// Rechttrekken en gummen
// ------------------------------------------------------------------

function straightenRoute(it) {
  const view = editor.parts.view;
  const page = it.points.map(([x, y]) => view.toPage(x, y));
  it.points = orthogonalize(page).map(([x, y]) => view.toWorld(x, y));
}

function straightenRoutes(all) {
  if (state.readOnly) return;
  const floor = appApi.floor();
  const sel = editor.selected();
  const routes = all ? floor.items.filter((i) => i.type === 'route') : (sel && sel.type === 'route' ? [sel] : []);
  if (!routes.length) { toast('Er zijn geen vluchtroutes om recht te trekken.'); return; }
  routes.forEach(straightenRoute);
  commit(routes.length > 1 ? 'Alle routes rechttrekken' : 'Route rechttrekken');
  editor.render();
  toast(routes.length > 1 ? `${routes.length} vluchtroutes rechtgetrokken.` : 'Vluchtroute rechtgetrokken.');
}

async function applyErase(shape) {
  const floor = appApi.floor();
  const bg = floor.background;
  if (!bg || state.readOnly) return;
  const img = await loadImage(state.project.assets[bg.assetId]);
  const c = document.createElement('canvas');
  c.width = bg.width; c.height = bg.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, bg.width, bg.height);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  if (shape.kind === 'rect') {
    ctx.fillRect(Math.min(shape.x1, shape.x2), Math.min(shape.y1, shape.y2), Math.abs(shape.x2 - shape.x1), Math.abs(shape.y2 - shape.y1));
  } else {
    ctx.lineWidth = shape.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    shape.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (shape.points.length === 1) ctx.lineTo(shape.points[0][0] + 0.01, shape.points[0][1]);
    ctx.stroke();
  }
  const jpeg = state.project.assets[bg.assetId].startsWith('data:image/jpeg');
  const id = uid('a');
  state.project.assets[id] = jpeg ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png');
  floor.background = { ...bg, assetId: id, erased: true };
  commit('Gummen');
  editor.render();
}

function library() {
  return [...BUILTIN_SYMBOLS, ...state.userSymbols];
}

function libSymbol(id) {
  return library().find((s) => s.id === id) || null;
}

function defaultSymbolSize(id) {
  const L = computeLayout(state.project.template, appApi.floor());
  const base = id === 'u-bevindt-zich-hier' ? 11 : id === 'verzamelplaats' ? 12 : 9;
  return Math.round(base * L.k * 10) / 10;
}

function addSymbolAt(id, x, y, opts = {}) {
  const def = libSymbol(id) || state.project.symbols[id];
  if (!def) return;
  if (!state.project.symbols[id]) {
    const { builtin, ...copy } = def;
    state.project.symbols[id] = { ...copy, builtin: !!builtin };
  }
  const floor = appApi.floor();
  if (id === 'u-bevindt-zich-hier' && floor.items.some((it) => it.symbolId === id)) {
    toast('Let op: er staat al een "U bevindt zich hier"-markering op deze verdieping.', 'warn');
  }
  const item = { id: uid('s'), type: 'symbol', symbolId: id, x, y, size: defaultSymbolSize(id), rotation: 0 };
  floor.items.push(item);
  commit('Symbool plaatsen: ' + def.name);
  editor.selectedId = item.id;
  editor.render();
  renderProps();
  renderLibrary();
  if (!opts.keepTool && editor.tool === 'place') editor.setTool('select');
}

async function addTextAt(x, y) {
  const text = await promptBox('Tekst plaatsen', 'Tekst (bijv. een ruimtenaam):', '', { multiline: true });
  if (!text || !text.trim()) return;
  const L = computeLayout(state.project.template, appApi.floor());
  const item = { id: uid('t'), type: 'text', x, y, text: text.trim(), size: Math.round(4 * L.k * 10) / 10, bold: false, color: '#1a1a1a' };
  appApi.floor().items.push(item);
  commit('Tekst plaatsen');
  editor.selectedId = item.id;
  editor.setTool('select');
  editor.render();
  renderProps();
}

async function editText(it) {
  const text = await promptBox('Tekst wijzigen', 'Tekst:', it.text, { multiline: true });
  if (text == null) return;
  it.text = text;
  commit('Tekst wijzigen');
  editor.render();
  renderProps();
}

function zoomBackground(f) {
  const floor = appApi.floor();
  floor.view.zoom = Math.max(0.3, Math.min(8, (floor.view.zoom || 1) * f));
  editor.render();
  renderFloorPanel();
  clearTimeout(zoomBackground.t);
  zoomBackground.t = setTimeout(() => commit('Tekening vergroten/verkleinen'), 400);
}

// ------------------------------------------------------------------
// Bibliotheek (linker zijbalk)
// ------------------------------------------------------------------

function renderLibrary() {
  const box = $('#library');
  const q = ($('#lib-search').value || '').trim().toLowerCase();
  box.innerHTML = '';
  const lib = library();
  const used = new Set((appApi.floor() ? appApi.floor().items : []).filter((i) => i.type === 'symbol').map((i) => i.symbolId));

  const tile = (s, { foreign = false } = {}) => {
    const t = el('div', {
      class: 'sym-tile' + (used.has(s.id) ? ' used' : '') + (editor && editor.placeSymbolId === s.id && editor.tool === 'place' ? ' armed' : ''),
      draggable: state.readOnly ? 'false' : 'true',
      title: s.name + (s.iso ? ` (${s.iso})` : '') + '\nSleep naar de tekening, of klik en klik daarna op de tekening.',
      'data-id': s.id,
    });
    t.innerHTML = symbolSvgDocument(s, 40);
    t.append(el('span', {}, s.name));
    t.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/x-symbol', s.id);
      e.dataTransfer.effectAllowed = 'copy';
    });
    t.addEventListener('click', () => {
      if (state.readOnly) return;
      if (editor.tool === 'place' && editor.placeSymbolId === s.id) editor.setTool('select');
      else editor.setTool('place', s.id);
      renderLibrary();
    });
    if (foreign) {
      t.append(el('button', {
        class: 'tile-btn add', title: 'Toevoegen aan mijn bibliotheek',
        onclick: (e) => { e.stopPropagation(); addForeignSymbol(s); },
      }, '+ bewaren'));
    } else if (!s.builtin) {
      t.append(el('button', {
        class: 'tile-btn del', title: 'Verwijderen uit mijn bibliotheek',
        onclick: (e) => { e.stopPropagation(); deleteUserSymbol(s); },
      }, '×'));
    }
    return t;
  };

  // Symbolen die in het project zitten maar niet in de eigen bibliotheek
  const foreign = Object.values(state.project ? state.project.symbols : {}).filter((s) => !lib.some((l) => l.id === s.id));
  if (foreign.length) {
    const grid = el('div', { class: 'sym-grid' }, foreign.map((s) => tile(s, { foreign: true })));
    box.append(el('details', { open: true, class: 'cat foreign' }, el('summary', {}, 'Uit dit project (niet in jouw bibliotheek)'), grid));
  }

  for (const cat of CATEGORIES) {
    const syms = lib.filter((s) => (s.category || 'eigen') === cat.id && (!q || s.name.toLowerCase().includes(q)));
    if (!syms.length && cat.id !== 'eigen') continue;
    if (!syms.length && q) continue;
    const grid = el('div', { class: 'sym-grid' }, syms.map((s) => tile(s)));
    if (cat.id === 'eigen') grid.append(el('button', { class: 'add-own', onclick: addUserSymbol }, '+ Eigen symbool toevoegen'));
    box.append(el('details', { open: true, class: 'cat' }, el('summary', {}, cat.name), grid));
  }
}

async function saveUserSymbols() {
  await api.writeSymbols({ version: 1, symbols: state.userSymbols });
}

async function addUserSymbol() {
  const f = await api.pickFile('symbol');
  if (!f) return;
  let svg;
  try { svg = importSymbolContent(f.ext, f.base64); } catch (e) { alertBox('Symbool toevoegen', e.message); return; }
  const nameIn = el('input', { type: 'text', value: f.name.replace(/\.[^.]+$/, '') });
  const catSel = el('select', {}, CATEGORIES.map((c) => el('option', { value: c.id, selected: c.id === 'eigen' }, c.name)));
  const preview = el('div', { class: 'sym-preview', html: `<svg viewBox="0 0 100 100" width="90" height="90">${svg}</svg>` });
  const ok = await modal({
    title: 'Eigen symbool toevoegen',
    body: el('div', { class: 'form' }, preview,
      el('label', { class: 'field' }, el('span', {}, 'Naam (zoals in de legenda)'), nameIn),
      el('label', { class: 'field' }, el('span', {}, 'Categorie'), catSel),
      el('p', { class: 'hint' }, 'Tip: gebruik een vierkant symbool. Officiële ISO 7010-bestanden kun je zelf kopen en hier toevoegen.')),
    buttons: [{ label: 'Annuleren', value: false }, { label: 'Toevoegen', value: true, primary: true }],
  });
  if (!ok) return;
  state.userSymbols.push({ id: uid('eigen'), name: nameIn.value.trim() || 'Eigen symbool', category: catSel.value, svg, builtin: false, version: 1 });
  await saveUserSymbols();
  renderLibrary();
  toast('Symbool toegevoegd aan je bibliotheek.');
}

async function addForeignSymbol(s) {
  const { builtin, ...copy } = s;
  state.userSymbols.push({ ...copy, builtin: false, category: s.category || 'eigen' });
  await saveUserSymbols();
  renderLibrary();
  toast(`"${s.name}" is toegevoegd aan je bibliotheek.`);
}

async function deleteUserSymbol(s) {
  if (!(await confirmBox('Symbool verwijderen', `"${s.name}" uit je eigen bibliotheek verwijderen? Projecten waarin het gebruikt wordt, blijven het gewoon tonen.`, 'Verwijderen', 'Annuleren', true))) return;
  state.userSymbols = state.userSymbols.filter((x) => x.id !== s.id);
  await saveUserSymbols();
  renderLibrary();
}

// ------------------------------------------------------------------
// Rechter zijbalk: verdiepingen, project, eigenschappen
// ------------------------------------------------------------------

function renderFloors() {
  const list = $('#floor-list');
  list.innerHTML = '';
  state.project.floors.forEach((f, i) => {
    const row = el('div', { class: 'floor' + (i === state.floorIndex ? ' active' : ''), onclick: () => selectFloor(i) },
      el('span', { class: 'floor-name' }, f.name),
      el('span', { class: 'floor-actions' },
        el('button', { title: 'Naam wijzigen', onclick: (e) => { e.stopPropagation(); renameFloor(i); } }, '✎'),
        el('button', { title: 'Omhoog', disabled: i === 0, onclick: (e) => { e.stopPropagation(); moveFloor(i, -1); } }, '↑'),
        el('button', { title: 'Omlaag', disabled: i === state.project.floors.length - 1, onclick: (e) => { e.stopPropagation(); moveFloor(i, 1); } }, '↓'),
        el('button', { title: 'Verwijderen', onclick: (e) => { e.stopPropagation(); deleteFloor(i); } }, '🗑')));
    list.append(row);
  });
}

function selectFloor(i) {
  if (editor.draft) editor.finishRoute();
  state.floorIndex = i;
  editor.selectedId = null;
  state.current = snapshot();
  refreshAll();
}

async function addFloor() {
  const name = await promptBox('Verdieping toevoegen', 'Naam van de verdieping:', `${state.project.floors.length}e verdieping`);
  if (!name) return;
  state.project.floors.push(newFloor(name.trim()));
  state.floorIndex = state.project.floors.length - 1;
  commit('Verdieping toevoegen');
  refreshAll();
}

async function renameFloor(i) {
  const name = await promptBox('Verdieping hernoemen', 'Naam:', state.project.floors[i].name);
  if (!name) return;
  state.project.floors[i].name = name.trim();
  commit('Verdieping hernoemen');
  refreshAll();
}

function moveFloor(i, d) {
  const fl = state.project.floors;
  const j = i + d;
  if (j < 0 || j >= fl.length) return;
  [fl[i], fl[j]] = [fl[j], fl[i]];
  if (state.floorIndex === i) state.floorIndex = j; else if (state.floorIndex === j) state.floorIndex = i;
  commit('Volgorde verdiepingen');
  refreshAll();
}

async function deleteFloor(i) {
  if (state.project.floors.length === 1) { alertBox('Verdieping verwijderen', 'Een project heeft minimaal één verdieping.'); return; }
  if (!(await confirmBox('Verdieping verwijderen', `"${state.project.floors[i].name}" en alles wat erop staat verwijderen?`, 'Verwijderen', 'Annuleren', true))) return;
  state.project.floors.splice(i, 1);
  state.floorIndex = Math.min(state.floorIndex, state.project.floors.length - 1);
  commit('Verdieping verwijderen');
  refreshAll();
}

function bindInput(input, get, set, label, { live = true } = {}) {
  input.value = get();
  const apply = () => { set(input.type === 'number' || input.type === 'range' ? Number(input.value) : input.value); editor.render(); };
  if (live) input.addEventListener('input', apply);
  input.addEventListener('change', () => { apply(); commit(label); renderFloorPanel(); });
}

function renderProjectPanel() {
  const p = state.project;
  const box = $('#project-panel');
  box.innerHTML = '';
  const name = el('input', { type: 'text' });
  const addr = el('input', { type: 'text' });
  const date = el('input', { type: 'date' });
  bindInput(name, () => p.name, (v) => { p.name = v; }, 'Projectnaam');
  bindInput(addr, () => p.address, (v) => { p.address = v; }, 'Adres');
  bindInput(date, () => p.date, (v) => { p.date = v; }, 'Datum');
  box.append(
    el('label', { class: 'field' }, el('span', {}, 'Object / gebouw'), name),
    el('label', { class: 'field' }, el('span', {}, 'Adres'), addr),
    el('label', { class: 'field' }, el('span', {}, 'Datum plattegrond'), date),
  );
}

function renderFloorPanel() {
  const f = appApi.floor();
  const box = $('#floor-panel');
  box.innerHTML = '';
  const rot = el('input', { type: 'range', min: -180, max: 180, step: 0.5 });
  const rotNum = el('input', { type: 'number', min: -180, max: 180, step: 0.5, class: 'num' });
  const setRot = (v) => { f.rotation = Math.round(((((Number(v) + 180) % 360) + 360) % 360 - 180) * 10) / 10; };
  rot.value = f.rotation; rotNum.value = f.rotation;
  rot.addEventListener('input', () => { setRot(rot.value); rotNum.value = f.rotation; editor.render(); });
  rot.addEventListener('change', () => commit('Tekening draaien'));
  rotNum.addEventListener('change', () => { setRot(rotNum.value); rot.value = f.rotation; editor.render(); commit('Tekening draaien'); });
  const zoom = el('input', { type: 'range', min: 0.3, max: 6, step: 0.05 });
  zoom.value = f.view.zoom || 1;
  zoom.addEventListener('input', () => { f.view.zoom = Number(zoom.value); editor.render(); });
  zoom.addEventListener('change', () => commit('Tekening vergroten/verkleinen'));
  const chk = (key, label) => {
    const c = el('input', { type: 'checkbox' });
    c.checked = f[key] !== false;
    c.addEventListener('change', () => { f[key] = c.checked; commit(label); editor.render(); });
    return el('label', { class: 'check' }, c, ' ', label);
  };
  box.append(
    el('div', { class: 'field' }, el('span', {}, 'Draaiing tekening (graden)'),
      el('div', { class: 'row' },
        el('button', { title: '90° linksom', onclick: () => rotateBy(-90) }, '⟲ 90°'),
        el('button', { title: '90° rechtsom', onclick: () => rotateBy(90) }, '⟳ 90°'),
        rotNum),
      rot,
      el('p', { class: 'hint' }, 'Draai de tekening zo dat links op de tekening ook links is op de plek waar de plattegrond hangt. Symbolen en teksten blijven rechtop.')),
    el('div', { class: 'field' }, el('span', {}, 'Tekening vergroten/verkleinen'), zoom,
      el('div', { class: 'row' },
        el('button', { onclick: () => editor.setTool(editor.tool === 'bgmove' ? 'select' : 'bgmove') }, editor && editor.tool === 'bgmove' ? '✓ Klaar met verschuiven' : '✥ Tekening verschuiven'),
        el('button', { onclick: () => { f.view = { zoom: 1, panX: 0, panY: 0 }; commit('Tekening passend maken'); editor.render(); renderFloorPanel(); } }, 'Passend'))),
    chk('showTitle', 'Titel "ONTRUIMINGSPLATTEGROND" tonen'),
    chk('showLegend', 'Legenda tonen'),
  );
}

function rotateBy(d) {
  const f = appApi.floor();
  let r = (f.rotation || 0) + d;
  r = ((((r + 180) % 360) + 360) % 360) - 180;
  f.rotation = r;
  commit('Tekening draaien');
  editor.render();
  renderFloorPanel();
}

function renderProps(live = false) {
  const box = $('#props');
  const it = editor && editor.selected();
  if (live && it) {
    // Tijdens slepen alleen de getallen bijwerken.
    box.querySelectorAll('[data-live]').forEach((inp) => { inp.value = it[inp.dataset.live]; });
    return;
  }
  box.innerHTML = '';
  if (editor && editor.tool === 'erase') {
    const size = el('input', { type: 'range', min: 1, max: 30, step: 0.5 });
    size.value = state.erase.size;
    const out = el('output', {}, state.erase.size + ' mm');
    size.addEventListener('input', () => { state.erase.size = Number(size.value); out.textContent = size.value + ' mm'; });
    const seg = el('div', { class: 'seg' }, ...[['brush', '🧽 Vegen'], ['rect', '▭ Rechthoek wissen']].map(([v, l]) => {
      const b = el('button', { type: 'button', class: state.erase.mode === v ? 'on' : '' }, l);
      b.addEventListener('click', () => { state.erase.mode = v; renderProps(); });
      return b;
    }));
    box.append(el('h3', {}, 'Gum'),
      el('p', { class: 'hint' }, 'Veeg over teksten, maatvoering of andere details in de ondergrond om ze weg te halen. Met "Rechthoek wissen" sleep je een vak dat helemaal wit wordt. Ctrl+Z maakt het ongedaan.'),
      seg,
      state.erase.mode === 'brush' ? el('label', { class: 'field range' }, el('span', {}, 'Dikte gum ', out), size) : '',
      el('div', { class: 'row' }, el('button', { onclick: () => editor.setTool('select') }, '✓ Klaar met gummen')));
    return;
  }
  if (!it) {
    box.append(el('p', { class: 'hint' }, 'Selecteer iets op de tekening om het aan te passen.'),
      el('p', { class: 'hint' }, 'Sneltoetsen: Delete = verwijderen, Ctrl+D = dupliceren, Ctrl+slepen = kopie maken, pijltjes = verschuiven, Ctrl+Z = ongedaan maken.'));
    return;
  }
  const ro = state.readOnly;
  const num = (key, label, min, max, step, cb) => {
    const i = el('input', { type: 'number', min, max, step, class: 'num', 'data-live': key, disabled: ro });
    i.value = it[key];
    i.addEventListener('change', () => { it[key] = Math.max(min, Math.min(max, Number(i.value) || min)); if (cb) cb(); editor.render(); commit(label); });
    return el('label', { class: 'field inline' }, el('span', {}, label), i);
  };
  const buttons = el('div', { class: 'row' },
    el('button', { onclick: duplicateSelected, disabled: ro }, '⧉ Dupliceren'),
    el('button', { class: 'danger', onclick: deleteSelected, disabled: ro }, '🗑 Verwijderen'));

  if (it.type === 'symbol') {
    const def = state.project.symbols[it.symbolId] || { name: 'Onbekend symbool' };
    const label = el('input', { type: 'text', placeholder: def.showLabel ? def.name : '(geen)', disabled: ro });
    label.value = it.label || '';
    label.addEventListener('change', () => { it.label = label.value; editor.render(); commit('Bijschrift'); });
    box.append(el('h3', {}, def.name),
      el('div', { class: 'sym-preview', html: `<svg viewBox="0 0 100 100" width="56" height="56">${def.svg || ''}</svg>` }),
      num('size', 'Grootte (mm)', 3, 120, 0.5));
    if (def.rotatable) box.append(num('rotation', 'Richting (graden)', 0, 359, 15));
    box.append(el('label', { class: 'field' }, el('span', {}, 'Bijschrift (optioneel)'), label), buttons);
  } else if (it.type === 'route') {
    const dashed = el('input', { type: 'checkbox', disabled: ro });
    dashed.checked = !!it.dashed;
    dashed.addEventListener('change', () => { it.dashed = dashed.checked; editor.render(); commit('Route-stijl'); });
    box.append(el('h3', {}, 'Vluchtroute'),
      num('width', 'Lijndikte (mm)', 0.3, 6, 0.1, () => { state.routeDefaults.width = it.width; }),
      num('spacing', 'Afstand tussen pijlen (mm)', 6, 150, 1, () => { state.routeDefaults.spacing = it.spacing; }),
      el('label', { class: 'check' }, dashed, ' Gestreepte lijn'),
      el('div', { class: 'row' },
        el('button', { disabled: ro, onclick: () => straightenRoutes(false), title: 'Alle stukken horizontaal of verticaal maken' }, '⊾ Rechttrekken'),
        el('button', { disabled: ro, onclick: () => { it.points.reverse(); editor.render(); commit('Looprichting omdraaien'); } }, '⇄ Looprichting omdraaien')),
      el('p', { class: 'hint' }, 'Sleep de vierkantjes om de route aan te passen. Sleep een rondje om een knik toe te voegen. Dubbelklik op een vierkantje om dat punt te verwijderen.'),
      buttons);
  } else if (it.type === 'text') {
    const ta = el('textarea', { rows: 3, disabled: ro });
    ta.value = it.text;
    ta.addEventListener('input', () => { it.text = ta.value; editor.render(); });
    ta.addEventListener('change', () => commit('Tekst wijzigen'));
    const bold = el('input', { type: 'checkbox', disabled: ro });
    bold.checked = !!it.bold;
    bold.addEventListener('change', () => { it.bold = bold.checked; editor.render(); commit('Tekst vet'); });
    const color = el('select', { disabled: ro }, [['#1a1a1a', 'Zwart'], ['#00843D', 'Groen'], ['#C1121C', 'Rood'], ['#005387', 'Blauw']].map(([v, l]) => el('option', { value: v, selected: it.color === v }, l)));
    color.addEventListener('change', () => { it.color = color.value; editor.render(); commit('Tekstkleur'); });
    box.append(el('h3', {}, 'Tekst'), el('label', { class: 'field' }, el('span', {}, 'Tekst'), ta),
      num('size', 'Tekstgrootte (mm)', 1.5, 60, 0.5),
      el('label', { class: 'check' }, bold, ' Vet'),
      el('label', { class: 'field inline' }, el('span', {}, 'Kleur'), color),
      buttons);
  }
}

function deleteSelected() {
  const it = editor.selected();
  if (!it || state.readOnly) return;
  const f = appApi.floor();
  f.items = f.items.filter((x) => x.id !== it.id);
  editor.selectedId = null;
  commit('Verwijderen');
  editor.render();
  renderProps();
  renderLibrary();
}

function duplicateSelected() {
  const it = editor.selected();
  if (!it || state.readOnly) return;
  const copy = JSON.parse(JSON.stringify(it));
  copy.id = uid(it.type[0]);
  // 6 mm naar rechtsonder op papier
  const view = editor.parts.view;
  const off = (x, y) => { const [px, py] = view.toPage(x, y); return view.toWorld(px + 6, py + 6); };
  if (copy.type === 'route') copy.points = copy.points.map(([x, y]) => off(x, y));
  else [copy.x, copy.y] = off(copy.x, copy.y);
  appApi.floor().items.push(copy);
  editor.selectedId = copy.id;
  commit('Dupliceren');
  editor.render();
  renderProps();
}

function nudgeSelected(dx, dy) {
  const it = editor.selected();
  if (!it || state.readOnly) return;
  const view = editor.parts.view;
  const mv = (x, y) => { const [px, py] = view.toPage(x, y); return view.toWorld(px + dx, py + dy); };
  if (it.type === 'route') it.points = it.points.map(([x, y]) => mv(x, y));
  else [it.x, it.y] = mv(it.x, it.y);
  editor.render();
  clearTimeout(nudgeSelected.t);
  nudgeSelected.t = setTimeout(() => commit('Verschuiven'), 500);
}

function updateToolButtons(tool, symbolId) {
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  const hints = {
    select: 'Selecteren: klik op een onderdeel om het te kiezen; sleep om te verplaatsen. Sleep op een lege plek om de pagina te verschuiven, scroll om te zoomen.',
    route: 'Vluchtroute: klik punt voor punt van de ruimte naar de uitgang. Dubbelklik, rechtermuisknop of Enter = klaar. Met "Rechte lijnen" aan gaat alles horizontaal/verticaal (Shift = vrij). Esc = annuleren.',
    text: 'Tekst: klik op de plek waar de tekst moet komen.',
    place: 'Klik op de tekening om het symbool te plaatsen (Shift+klik = meerdere plaatsen). Esc = stoppen.',
    erase: 'Gum: veeg over teksten of details in de ondergrond om ze weg te halen (of sleep een rechthoek). Ctrl+Z = ongedaan maken. Esc = stoppen.',
    bgmove: 'Tekening verschuiven: sleep de ondergrond binnen het kader; scroll om te vergroten/verkleinen. Alle symbolen schuiven mee.',
  };
  $('#status-hint').textContent = hints[tool] || '';
  if (tool !== 'place') renderLibrary();
  renderFloorPanel();
  renderProps();
}

function refreshAll() {
  editor.render();
  renderFloors();
  renderProjectPanel();
  renderFloorPanel();
  renderProps();
  renderLibrary();
  updateUndoButtons();
  updateTitle();
  $('#btn-cleanup').disabled = !(appApi.floor().background && appApi.floor().background.originalAssetId) || state.readOnly;
}

// ------------------------------------------------------------------
// Ondergrond inladen
// ------------------------------------------------------------------

async function pdfToCanvas(base64) {
  const pdfjs = window.pdfjsLib;
  if (!pdfjs) throw new Error('PDF-ondersteuning is niet geladen.');
  pdfjs.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  let pageNo = 1;
  if (doc.numPages > 1) {
    const v = await promptBox('PDF met meerdere pagina\'s', `Deze PDF heeft ${doc.numPages} pagina's. Welke pagina wil je gebruiken?`, '1');
    if (v == null) return null;
    pageNo = Math.max(1, Math.min(doc.numPages, parseInt(v, 10) || 1));
  }
  const page = await doc.getPage(pageNo);
  const vp1 = page.getViewport({ scale: 1 });
  const scale = Math.min(4000 / Math.max(vp1.width, vp1.height), 6);
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return c;
}

function capToCanvas(img, maxSide = 4000) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const f = Math.min(1, maxSide / Math.max(iw, ih));
  const c = document.createElement('canvas');
  c.width = Math.round(iw * f); c.height = Math.round(ih * f);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

async function loadBackground() {
  if (state.readOnly) return;
  const f = await api.pickFile('background');
  if (!f) return;
  let source;
  try {
    if (f.ext === 'pdf') {
      source = await pdfToCanvas(f.base64);
      if (!source) return;
    } else {
      source = capToCanvas(await loadImage(fileToDataUrl(f.ext, f.base64)));
    }
  } catch (e) {
    alertBox('Ondergrond inladen', 'Dit bestand kan niet worden gelezen: ' + e.message);
    return;
  }
  const originalUrl = source.toDataURL('image/jpeg', 0.88);
  const res = await openCleanupDialog(source);
  if (!res) return;
  const origId = uid('a');
  state.project.assets[origId] = originalUrl;
  applyBackground(res, origId);
}

async function recleanBackground() {
  const floor = appApi.floor();
  if (!floor.background || !floor.background.originalAssetId || state.readOnly) return;
  if (floor.background.erased && !(await confirmBox('Opnieuw opschonen', 'Opnieuw opschonen begint vanaf het origineel. Wat je met de gum hebt weggehaald, moet je daarna opnieuw wegvegen. Doorgaan?', 'Doorgaan'))) return;
  const img = await loadImage(state.project.assets[floor.background.originalAssetId]);
  const res = await openCleanupDialog(img, floor.background.cleanup);
  if (!res) return;
  applyBackground(res, floor.background.originalAssetId);
}

function applyBackground(res, originalAssetId) {
  const floor = appApi.floor();
  const old = floor.background;
  const id = uid('a');
  state.project.assets[id] = res.dataUrl;
  if (old && floor.items.length) {
    // Bestaande onderdelen naar verhouding meeschalen.
    const fx = res.width / old.width, fy = res.height / old.height;
    for (const it of floor.items) {
      if (it.type === 'route') it.points = it.points.map(([x, y]) => [x * fx, y * fy]);
      else { it.x *= fx; it.y *= fy; }
    }
    toast('Bestaande symbolen en routes zijn meegeschaald. Controleer hun positie.', 'warn');
  } else if (!old && floor.items.length) {
    const [ow, oh] = [1400, 1000];
    for (const it of floor.items) {
      if (it.type === 'route') it.points = it.points.map(([x, y]) => [(x * res.width) / ow, (y * res.height) / oh]);
      else { it.x = (it.x * res.width) / ow; it.y = (it.y * res.height) / oh; }
    }
  }
  floor.background = { assetId: id, width: res.width, height: res.height, originalAssetId, cleanup: res.params };
  floor.view = { zoom: 1, panX: 0, panY: 0 };
  commit('Ondergrond inladen');
  refreshAll();
}

// ------------------------------------------------------------------
// Sjabloon
// ------------------------------------------------------------------

async function editTemplate() {
  const t = JSON.parse(JSON.stringify(state.project.template));
  const ro = state.readOnly;
  const inp = (key, type = 'text') => { const i = el('input', { type, disabled: ro }); i.value = t[key] || ''; i.addEventListener('input', () => { t[key] = i.value; }); return i; };
  const ta = (key, rows) => { const i = el('textarea', { rows, disabled: ro }); i.value = t[key] || ''; i.addEventListener('input', () => { t[key] = i.value; }); return i; };
  const sel = (key, opts) => { const s = el('select', { disabled: ro }, opts.map(([v, l]) => el('option', { value: v, selected: t[key] === v }, l))); s.addEventListener('change', () => { t[key] = s.value; }); return s; };
  const logoBox = el('div', { class: 'logo-box' });
  const drawLogo = () => {
    logoBox.innerHTML = '';
    if (t.logo) logoBox.append(el('img', { src: t.logo }), el('button', { disabled: ro, onclick: () => { t.logo = null; drawLogo(); } }, 'Logo verwijderen'));
    logoBox.append(el('button', {
      disabled: ro,
      onclick: async () => {
        const f = await api.pickFile('logo');
        if (!f) return;
        t.logo = fileToDataUrl(f.ext, f.base64);
        drawLogo();
      },
    }, t.logo ? 'Ander logo kiezen' : 'Logo kiezen'));
  };
  drawLogo();
  const instr = el('input', { type: 'checkbox', disabled: ro });
  instr.checked = t.showInstructions !== false;
  instr.addEventListener('change', () => { t.showInstructions = instr.checked; });
  const asDefault = el('input', { type: 'checkbox' });
  asDefault.checked = true;

  const body = el('div', { class: 'form two-col' },
    el('div', {},
      el('h3', {}, 'Bedrijf'),
      el('label', { class: 'field' }, el('span', {}, 'Bedrijfsnaam'), inp('companyName')),
      el('label', { class: 'field' }, el('span', {}, 'Contactgegevens (adres, telefoon, e-mail)'), ta('contact', 4)),
      el('div', { class: 'field' }, el('span', {}, 'Logo'), logoBox),
      el('label', { class: 'field' }, el('span', {}, 'Regel onderaan (bijv. "Gemaakt door …")'), inp('footerNote'))),
    el('div', {},
      el('h3', {}, 'Pagina'),
      el('div', { class: 'row' },
        el('label', { class: 'field' }, el('span', {}, 'Papierformaat'), sel('pageSize', Object.keys(PAGE_SIZES).map((k) => [k, k]))),
        el('label', { class: 'field' }, el('span', {}, 'Richting'), sel('orientation', [['landscape', 'Liggend'], ['portrait', 'Staand']]))),
      el('label', { class: 'field' }, el('span', {}, 'Titel'), sel('titleStyle', [['bar', 'Witte tekst in groene balk'], ['text', 'Groene tekst']])),
      el('label', { class: 'field' }, el('span', {}, 'Titeltekst'), inp('titleText')),
      el('label', { class: 'check' }, instr, ' Instructies tonen'),
      el('label', { class: 'field' }, el('span', {}, 'Instructies bij brand / ontruiming'), ta('instructions', 9))),
  );
  const res = await modal({
    title: 'Sjabloon (layout)',
    body: el('div', {}, body, el('label', { class: 'check' }, asDefault, ' Ook gebruiken als standaard voor nieuwe projecten')),
    wide: true,
    buttons: ro ? [{ label: 'Sluiten', value: false, primary: true }] : [{ label: 'Annuleren', value: false }, { label: 'Toepassen', value: true, primary: true }],
  });
  if (!res) return;
  state.project.template = t;
  if (asDefault.checked) {
    state.settings.template = t;
    await api.writeSettings(state.settings);
  }
  commit('Sjabloon aanpassen');
  editor.vb = null; // paginaformaat kan gewijzigd zijn
  refreshAll();
}

// ------------------------------------------------------------------
// Controle en export
// ------------------------------------------------------------------

async function showChecks({ forExport = false } = {}) {
  const results = runChecks(state.project);
  const problems = results.filter((r) => r.level !== 'ok');
  const icon = { ok: '✔', warn: '⚠', error: '✖' };
  const list = el('ul', { class: 'checks' }, results
    .sort((a, b) => ({ error: 0, warn: 1, ok: 2 }[a.level] - { error: 0, warn: 1, ok: 2 }[b.level]))
    .map((r) => el('li', {
      class: r.level,
      onclick: () => {
        if (r.floorId) { const i = state.project.floors.findIndex((f) => f.id === r.floorId); if (i >= 0) selectFloor(i); }
      },
    }, el('b', {}, icon[r.level]), ' ', r.text)));
  const errors = results.filter((r) => r.level === 'error').length;
  const summary = errors
    ? el('p', { class: 'check-summary error' }, `${errors} belangrijk(e) punt(en) ontbreken nog.`)
    : problems.length
      ? el('p', { class: 'check-summary warn' }, 'Geen ontbrekende verplichte onderdelen gevonden, wel enkele aandachtspunten.')
      : el('p', { class: 'check-summary ok' }, 'Alles in orde.');
  const buttons = forExport
    ? [{ label: 'Terug naar tekenen', value: false }, { label: errors ? 'Toch exporteren' : 'Exporteren', value: true, primary: true }]
    : [{ label: 'Sluiten', value: false, primary: true }];
  return modal({
    title: 'Controle volgens NEN 1414',
    body: el('div', {}, summary, list, el('p', { class: 'hint' }, 'Deze controle helpt, maar vervangt geen beoordeling door een deskundige. Klik op een regel om naar die verdieping te gaan.')),
    buttons,
    wide: true,
  });
}

async function exportPdf() {
  if (editor.draft) editor.finishRoute();
  const ok = await showChecks({ forExport: true });
  if (!ok) return;
  let floors = [appApi.floor()];
  if (state.project.floors.length > 1) {
    const which = await modal({
      title: 'PDF exporteren',
      body: el('p', {}, 'Welke verdiepingen wil je exporteren?'),
      buttons: [{ label: 'Annuleren', value: null }, { label: 'Alleen ' + appApi.floor().name, value: 'one' }, { label: 'Alle verdiepingen', value: 'all', primary: true }],
    });
    if (!which) return;
    if (which === 'all') floors = state.project.floors;
  }
  const [W, H] = pageDimensions(state.project.template);
  const pages = floors.map((f) => `<div class="page">${floorSvgString(state.project, f)}</div>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${W}mm ${H}mm;margin:0}html,body{margin:0;padding:0}.page{width:${W}mm;height:${H}mm;overflow:hidden;page-break-after:always;break-after:page}.page:last-child{page-break-after:auto;break-after:auto}svg{display:block;width:${W}mm;height:${H}mm}</style></head><body>${pages}</body></html>`;
  const base = (state.project.name || 'Ontruimingsplattegrond') + (floors.length === 1 ? ' - ' + floors[0].name : '');
  toast('PDF wordt gemaakt…');
  const r = await api.exportPdf(html, {
    defaultName: base.replace(/[\\/:*?"<>|]/g, '_'),
    pageSize: state.project.template.pageSize,
    landscape: state.project.template.orientation !== 'portrait',
  });
  if (r.status === 'ok') toast('PDF opgeslagen' + (r.file ? ': ' + r.file : ''));
  else if (r.status === 'error') alertBox('PDF exporteren', r.message);
}

// ------------------------------------------------------------------
// Projecten: nieuw, openen, opslaan
// ------------------------------------------------------------------

async function confirmDiscard() {
  if (!state.dirty || state.readOnly) return true;
  const r = await modal({
    title: 'Wijzigingen opslaan?',
    body: el('p', {}, 'Er zijn wijzigingen die nog niet zijn opgeslagen.'),
    buttons: [{ label: 'Annuleren', value: 'cancel' }, { label: 'Niet opslaan', value: 'discard', danger: true }, { label: 'Opslaan', value: 'save', primary: true }],
    dismissValue: 'cancel',
  });
  if (r === 'cancel') return false;
  if (r === 'save') return saveProject();
  return true;
}

async function closeCurrent() {
  if (state.file && !state.readOnly) await api.closeProject(state.file);
}

function loadProjectObject(p, file, readOnly, lockOwner = null) {
  state.project = p;
  state.floorIndex = 0;
  state.file = file;
  state.readOnly = readOnly;
  state.lockOwner = lockOwner;
  state.dirty = false;
  if (editor) { editor.selectedId = null; editor.vb = null; editor.cancelDraft(); editor.setTool('select'); }
  resetHistory();
  refreshAll();
}

async function newProjectCmd() {
  if (!(await confirmDiscard())) return;
  await closeCurrent();
  loadProjectObject(newProject(state.settings.template || undefined), null, false);
  toast('Nieuw project. Begin met "Ondergrond inladen".');
}

async function openProjectCmd(file) {
  if (!(await confirmDiscard())) return;
  if (!file) file = await api.openProjectDialog();
  if (!file) return;
  if (state.file === file && !state.readOnly) { toast('Dit project is al geopend.'); return; }
  let r = await api.openProject(file, {});
  if (r.status === 'locked' || r.status === 'stale') {
    const i = r.info || {};
    const since = i.since ? new Date(i.since).toLocaleString('nl-NL') : 'onbekend';
    const last = i.heartbeat ? new Date(i.heartbeat).toLocaleString('nl-NL') : 'onbekend';
    const stale = r.status === 'stale';
    const choice = await modal({
      title: stale ? 'Project lijkt niet meer in gebruik' : 'Project is in gebruik',
      body: el('div', {},
        el('p', {}, stale
          ? `Dit project is het laatst geopend door ${i.user} op ${i.computer} (sinds ${since}), maar dat programma reageert al een tijd niet meer (laatst actief: ${last}). Mogelijk is de pc uitgezet of vastgelopen.`
          : `${i.user} bewerkt dit project op dit moment op ${i.computer} (sinds ${since}).`),
        el('p', {}, stale
          ? 'Je kunt het project overnemen en bewerken, of alleen-lezen openen.'
          : 'Je kunt het alleen-lezen openen. Overnemen kan ook, maar dan gaan wijzigingen van de ander mogelijk verloren.')),
      buttons: [
        { label: 'Annuleren', value: null },
        { label: stale ? 'Overnemen en bewerken' : 'Toch overnemen', value: 'force', danger: !stale },
        { label: 'Alleen-lezen openen', value: 'ro', primary: true },
      ],
    });
    if (!choice) return;
    if (choice === 'force' && !stale) {
      if (!(await confirmBox('Weet je het zeker?', `Als ${i.user} daarna nog opslaat, kan dat niet meer. Niet-opgeslagen werk van ${i.user} gaat dan verloren. Overleg bij voorkeur eerst.`, 'Overnemen', 'Annuleren', true))) return;
    }
    r = await api.openProject(file, choice === 'force' ? { force: true } : { readOnly: true });
    if (r.status === 'readonly') r.lockOwner = i;
  }
  if (r.status === 'error') { alertBox('Project openen', r.message); return; }
  if (r.status !== 'ok' && r.status !== 'readonly') return;
  let parsed;
  try {
    parsed = migrateProject(JSON.parse(r.text));
  } catch (e) {
    if (r.status === 'ok') await api.closeProject(file);
    alertBox('Project openen', 'Dit bestand kan niet worden geopend: ' + e.message);
    return;
  }
  if (state.file && state.file !== file && !state.readOnly) await api.closeProject(state.file);
  loadProjectObject(parsed.project, r.file || file, r.status === 'readonly', r.lockOwner || null);
  if (parsed.warnings.length) alertBox('Let op', parsed.warnings.join('\n'));
  else toast(r.status === 'readonly' ? 'Alleen-lezen geopend.' : 'Project geopend.');
}

function serialize() {
  state.project.modified = new Date().toISOString();
  state.project.appVersion = state.info.version;
  return JSON.stringify(pruneProject(state.project));
}

async function saveProject() {
  if (editor.draft) editor.finishRoute();
  if (state.readOnly || !state.file) return saveProjectAs();
  const r = await api.saveProject(state.file, serialize(), {});
  if (r.status === 'ok') { setDirty(false); toast('Opgeslagen.'); return true; }
  if (r.status === 'lost') {
    state.readOnly = true;
    updateTitle();
    await alertBox('Opslaan', r.message);
    return saveProjectAs();
  }
  alertBox('Opslaan', r.message);
  return false;
}

async function saveProjectAs() {
  if (editor.draft) editor.finishRoute();
  const file = await api.saveProjectDialog(state.project.name || 'Nieuw project');
  if (!file) return false;
  if (file === state.file && !state.readOnly) return saveProject();
  const r = await api.saveProject(file, serialize(), { newFile: true });
  if (r.status !== 'ok') { alertBox('Opslaan', r.message); return false; }
  if (state.file && state.file !== file && !state.readOnly) await api.closeProject(state.file);
  state.file = file;
  state.readOnly = false;
  state.lockOwner = null;
  setDirty(false);
  refreshAll();
  toast('Opgeslagen als ' + file.split(/[\\/]/).pop());
  return true;
}

async function retryEdit() {
  if (!state.file) return;
  const info = await api.lockInfo(state.file);
  if (state.dirty) {
    alertBox('Bewerken', 'Je hebt in de alleen-lezen weergave niets gewijzigd dat bewaard kan worden. Het project wordt opnieuw geopend.');
  }
  state.dirty = false;
  await openProjectCmd(state.file);
  if (info && state.readOnly) toast(`Nog steeds in gebruik door ${info.user}.`, 'warn');
}

async function settingsDialog() {
  const s = state.settings;
  s.ai = s.ai || { apiKey: '' };
  const nameIn = el('input', { type: 'text', placeholder: state.info.user });
  nameIn.value = s.userName || '';
  const keyIn = el('input', { type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off' });
  keyIn.value = s.ai.apiKey || '';
  const ok = await modal({
    title: 'Instellingen',
    body: el('div', { class: 'form' },
      el('label', { class: 'field' }, el('span', {}, 'Jouw naam (zichtbaar voor collega\'s als je een project open hebt)'), nameIn),
      el('label', { class: 'field' }, el('span', {}, 'API-sleutel voor AI-herkenning (optioneel, van console.anthropic.com)'), keyIn),
      el('p', { class: 'hint' }, 'De sleutel wordt alleen op deze pc bewaard. Zonder sleutel werkt alles, behalve het herkennen van uitgangen en trappen met AI.'),
      el('p', { class: 'hint' }, `Versie ${state.info.version}. Je eigen symbolen en instellingen staan op deze pc in: ${state.info.userData || '-'}`)),
    buttons: [{ label: 'Annuleren', value: false }, { label: 'Opslaan', value: true, primary: true }],
  });
  if (!ok) return;
  s.userName = nameIn.value.trim();
  s.ai.apiKey = keyIn.value.trim();
  await api.writeSettings(s);
  state.info = await api.appInfo();
  toast('Instellingen opgeslagen.');
}

// ------------------------------------------------------------------
// Start
// ------------------------------------------------------------------

function bindToolbar() {
  const on = (id, fn) => $(id).addEventListener('click', fn);
  on('#btn-new', newProjectCmd);
  on('#btn-open', () => openProjectCmd());
  on('#btn-save', saveProject);
  on('#btn-saveas', saveProjectAs);
  on('#btn-undo', undo);
  on('#btn-redo', redo);
  on('#btn-bg', loadBackground);
  on('#btn-cleanup', recleanBackground);
  on('#btn-rot-left', () => rotateBy(-90));
  on('#btn-rot-right', () => rotateBy(90));
  on('#btn-template', editTemplate);
  on('#btn-check', () => showChecks());
  on('#btn-export', exportPdf);
  on('#btn-auto', () => { if (!state.readOnly) openAutoPlan(appApi, { commit, refreshAll, addSymbolDef: ensureSymbol, settings: state.settings, saveSettings: () => api.writeSettings(state.settings) }); });
  on('#btn-settings', settingsDialog);
  on('#btn-add-floor', addFloor);
  on('#btn-zoom-in', () => editor.zoomBy(1 / 1.25));
  on('#btn-zoom-out', () => editor.zoomBy(1.25));
  on('#btn-zoom-fit', () => editor.fit());
  on('#btn-retry-edit', retryEdit);
  document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => editor.setTool(b.dataset.tool)));
  $('#lib-search').addEventListener('input', renderLibrary);
  on('#btn-straighten-all', () => straightenRoutes(true));
  const st = $('#chk-straight');
  st.checked = state.straight;
  st.addEventListener('change', () => { state.straight = st.checked; state.settings.straightLines = st.checked; api.writeSettings(state.settings); });
}

function ensureSymbol(id) {
  if (!state.project.symbols[id]) {
    const def = libSymbol(id);
    if (def) { const { builtin, ...copy } = def; state.project.symbols[id] = { ...copy, builtin: !!builtin }; }
  }
}

function bindKeys() {
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.modal-back')) return;
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ctrl && k === 's') { e.preventDefault(); if (e.shiftKey) saveProjectAs(); else saveProject(); return; }
    if (ctrl && k === 'o') { e.preventDefault(); openProjectCmd(); return; }
    if (ctrl && k === 'n') { e.preventDefault(); newProjectCmd(); return; }
    if (ctrl && k === 'p') { e.preventDefault(); exportPdf(); return; }
    if (typing) return;
    if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
    if (ctrl && k === 'd') { e.preventDefault(); duplicateSelected(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (editor.draft && e.key === 'Backspace') { editor.draft.pop(); if (!editor.draft.length) editor.cancelDraft(); else editor.renderDraft(); return; }
      e.preventDefault(); deleteSelected(); return;
    }
    if (e.key === 'Escape') {
      if (editor.draft) editor.cancelDraft();
      else if (editor.tool !== 'select') editor.setTool('select');
      else editor.select(null);
      return;
    }
    if (e.key === 'Enter' && editor.draft) { editor.finishRoute(); return; }
    if (e.key === ' ') { editor.spaceDown = true; editor.svg.classList.add('space'); e.preventDefault(); return; }
    const step = e.shiftKey ? 5 : 0.5;
    if (e.key === 'ArrowLeft') { e.preventDefault(); nudgeSelected(-step, 0); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); nudgeSelected(step, 0); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); nudgeSelected(0, -step); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); nudgeSelected(0, step); return; }
    if (ctrl) return;
    if (k === 'v') editor.setTool('select');
    if (k === 'r' && !state.readOnly) editor.setTool('route');
    if (k === 't' && !state.readOnly) editor.setTool('text');
    if (k === 'g' && !state.readOnly) editor.setTool('erase');
    if (k === '0') editor.fit();
    if (k === '+' || k === '=') editor.zoomBy(1 / 1.25);
    if (k === '-') editor.zoomBy(1.25);
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === ' ') { editor.spaceDown = false; editor.svg.classList.remove('space'); }
  });
}

async function start() {
  state.info = await api.appInfo();
  state.settings = await api.readSettings();
  if (state.settings.straightLines === false) state.straight = false;
  const lib = await api.readSymbols();
  state.userSymbols = (lib && lib.symbols) || [];
  state.project = newProject(state.settings.template || undefined);
  editor = new Editor($('#canvas'), appApi);
  bindToolbar();
  bindKeys();
  resetHistory();
  editor.setTool('select');
  refreshAll();
  $('#app-version').textContent = 'v' + state.info.version;

  api.on('app:request-close', async () => {
    if (await confirmDiscard()) { await closeCurrent(); api.confirmClose(); }
  });
  api.on('app:open-file', (f) => openProjectCmd(f));
  api.on('project:lock-lost', async (file, info) => {
    if (file !== state.file) return;
    state.readOnly = true;
    state.lockOwner = info;
    updateTitle();
    refreshAll();
    await alertBox('Project overgenomen', `${info ? info.user + ' (' + info.computer + ')' : 'Iemand anders'} heeft dit project overgenomen. Je kunt je werk nog bewaren met "Opslaan als" onder een andere naam.`);
  });
  if (state.info.pendingFile) openProjectCmd(state.info.pendingFile);
  window.__app = { state, editor, appApi, commit, refreshAll }; // voor testen
}

start().catch((e) => {
  console.error(e);
  document.body.append(el('pre', { class: 'fatal' }, 'Fout bij starten: ' + e.stack));
});
