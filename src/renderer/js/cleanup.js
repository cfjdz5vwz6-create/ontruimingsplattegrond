// Dialoogvenster "Ondergrond opschonen".
import { el, modal } from './ui.js';
import { processImage, detectSkew, toGray, warp, quadOutputSize } from './imaging.js';

const PREVIEW_MAX = 1100;

function imageToCanvas(img, maxSide) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const f = Math.min(1, maxSide / Math.max(iw, ih));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(iw * f));
  c.height = Math.max(1, Math.round(ih * f));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return { canvas: c, factor: f };
}

export function defaultCleanupParams(w, h) {
  return {
    quad: [[0, 0], [w, 0], [w, h], [0, h]],
    rotate: 0,
    angle: 0,
    mode: 'zwartwit',
    brightness: 0,
    contrast: 0,
    sensitivity: 15,
    despeckle: 30,
    thicken: false,
    lineGray: false,
  };
}

/**
 * @param img HTMLImageElement of canvas met het origineel (maximaal ~4000px)
 * @returns {Promise<null|{dataUrl,width,height,params}>}
 */
export async function openCleanupDialog(img, startParams) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const params = { angle: 0, ...JSON.parse(JSON.stringify(startParams || defaultCleanupParams(iw, ih))) };
  const small = imageToCanvas(img, PREVIEW_MAX);
  const smallData = small.canvas.getContext('2d').getImageData(0, 0, small.canvas.width, small.canvas.height);

  // ---------- Opbouw ----------
  const srcWrap = el('div', { class: 'cl-src' });
  const srcCanvas = small.canvas;
  srcCanvas.className = 'cl-canvas';
  const NS = 'http://www.w3.org/2000/svg';
  const overlay = document.createElementNS(NS, 'svg');
  overlay.setAttribute('class', 'cl-overlay');
  overlay.setAttribute('viewBox', `0 0 ${iw} ${ih}`);
  overlay.setAttribute('preserveAspectRatio', 'none');
  const stage = el('div', { class: 'cl-stage' }, srcCanvas, overlay);
  srcWrap.append(stage);
  const sizeStage = () => {
    const r = srcWrap.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const f = Math.min((r.width - 28) / srcCanvas.width, (r.height - 28) / srcCanvas.height);
    stage.style.width = srcCanvas.width * f + 'px';
    stage.style.height = srcCanvas.height * f + 'px';
  };
  const ro = new ResizeObserver(sizeStage);
  ro.observe(srcWrap);

  const prevCanvas = el('canvas', { class: 'cl-canvas' });
  const prevWrap = el('div', { class: 'cl-prev' }, prevCanvas);
  const busy = el('div', { class: 'cl-busy' }, 'Bezig…');
  prevWrap.append(busy);

  const slider = (key, label, min, max, step = 1) => {
    const out = el('output', {}, String(params[key]));
    const input = el('input', { type: 'range', min, max, step, value: params[key] });
    input.addEventListener('input', () => { params[key] = Number(input.value); out.textContent = input.value; schedule(); });
    return el('label', { class: 'field range', 'data-key': key }, el('span', {}, label, ' ', out), input);
  };
  const check = (key, label) => {
    const input = el('input', { type: 'checkbox' });
    input.checked = !!params[key];
    input.addEventListener('change', () => { params[key] = input.checked; schedule(); });
    return el('label', { class: 'check' }, input, ' ', label);
  };
  const modeSel = el('div', { class: 'seg' }, ...[['zwartwit', 'Zwart-wit'], ['grijs', 'Grijstinten'], ['origineel', 'Origineel']].map(([v, l]) => {
    const b = el('button', { type: 'button', class: params.mode === v ? 'on' : '' }, l);
    b.addEventListener('click', () => {
      params.mode = v;
      modeSel.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      updateVisibility();
      schedule();
    });
    return b;
  }));
  const rotLabel = el('span', {}, '');
  const updateRot = () => { rotLabel.textContent = `${params.rotate}°`; };
  const rotRow = el('div', { class: 'row' },
    el('button', { type: 'button', onclick: () => { params.rotate = (params.rotate + 270) % 360; updateRot(); schedule(); } }, '⟲ 90°'),
    el('button', { type: 'button', onclick: () => { params.rotate = (params.rotate + 90) % 360; updateRot(); schedule(); } }, '⟳ 90°'),
    rotLabel);
  updateRot();

  const angleSlider = slider('angle', 'Rechtzetten (fijn, graden)', -15, 15, 0.1);
  const setAngle = (v) => {
    params.angle = Math.round(v * 10) / 10;
    angleSlider.querySelector('input').value = params.angle;
    angleSlider.querySelector('output').textContent = String(params.angle);
    schedule();
  };
  function autoDeskew() {
    const f = small.factor;
    const q = params.quad.map(([x, y]) => [x * f, y * f]);
    let [ow, oh] = quadOutputSize(q);
    const k = Math.min(1, 900 / Math.max(ow, oh));
    ow = Math.max(1, Math.round(ow * k)); oh = Math.max(1, Math.round(oh * k));
    const g = warp(toGray(smallData), smallData.width, smallData.height, 1, q, ow, oh);
    setAngle(detectSkew(g, ow, oh));
  }
  const bwControls = el('div', {}, slider('sensitivity', 'Gevoeligheid', 2, 40), slider('despeckle', 'Vlekjes verwijderen', 0, 300, 5),
    check('thicken', 'Lijnen iets dikker maken'), check('lineGray', 'Lijnen donkergrijs (symbolen vallen beter op)'));
  const toneControls = el('div', {}, slider('brightness', 'Helderheid', -60, 60), slider('contrast', 'Contrast', -50, 80));
  const updateVisibility = () => {
    bwControls.style.display = params.mode === 'zwartwit' ? '' : 'none';
    toneControls.style.display = params.mode === 'origineel' ? 'none' : '';
  };
  updateVisibility();

  const controls = el('div', { class: 'cl-controls' },
    el('h3', {}, '1. Hoeken aanwijzen'),
    el('p', { class: 'hint' }, 'Sleep de vier blauwe hoekpunten naar de hoeken van de plattegrond. Zo wordt een scheef gefotografeerde tekening rechtgetrokken en meteen bijgesneden.'),
    el('div', { class: 'row' },
      el('button', { type: 'button', onclick: () => { params.quad = [[0, 0], [iw, 0], [iw, ih], [0, ih]]; drawQuad(); schedule(); } }, 'Hele afbeelding'),
      el('button', { type: 'button', onclick: () => { autoQuad(); } }, 'Automatisch zoeken')),
    el('h3', {}, '2. Draaien en rechtzetten'),
    rotRow,
    angleSlider,
    el('div', { class: 'row' },
      el('button', { type: 'button', onclick: () => autoDeskew() }, '📐 Automatisch rechtzetten'),
      el('button', { type: 'button', onclick: () => setAngle(0) }, 'Terug naar 0°')),
    el('h3', {}, '3. Opschonen'),
    modeSel,
    toneControls,
    bwControls,
  );

  const body = el('div', { class: 'cleanup' },
    el('div', { class: 'cl-col' }, el('div', { class: 'cl-label' }, 'Origineel'), srcWrap),
    el('div', { class: 'cl-col' }, el('div', { class: 'cl-label' }, 'Resultaat'), prevWrap),
    controls);

  // ---------- Hoekpunten ----------
  const poly = document.createElementNS(NS, 'polygon');
  poly.setAttribute('class', 'cl-quad');
  overlay.append(poly);
  const handles = params.quad.map((_, i) => {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('class', 'cl-handle');
    c.dataset.i = i;
    overlay.append(c);
    return c;
  });
  function drawQuad() {
    const r = Math.max(iw, ih) / 70;
    poly.setAttribute('points', params.quad.map((p) => p.join(',')).join(' '));
    poly.style.strokeWidth = r / 3;
    handles.forEach((h, i) => {
      h.setAttribute('cx', params.quad[i][0]); h.setAttribute('cy', params.quad[i][1]); h.setAttribute('r', r);
      h.style.strokeWidth = r / 3;
    });
  }
  drawQuad();
  let dragI = -1;
  const toImg = (e) => {
    const r = overlay.getBoundingClientRect();
    return [Math.max(0, Math.min(iw, ((e.clientX - r.left) / r.width) * iw)), Math.max(0, Math.min(ih, ((e.clientY - r.top) / r.height) * ih))];
  };
  overlay.addEventListener('pointerdown', (e) => {
    const p = toImg(e);
    // Dichtstbijzijnde hoek pakken
    let best = -1, bd = Infinity;
    params.quad.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; best = i; } });
    const tol = Math.max(iw, ih) / 12;
    if (bd > tol) return;
    dragI = best;
    overlay.setPointerCapture(e.pointerId);
  });
  overlay.addEventListener('pointermove', (e) => {
    if (dragI < 0) return;
    params.quad[dragI] = toImg(e);
    drawQuad();
    schedule();
  });
  overlay.addEventListener('pointerup', () => { dragI = -1; });

  // Eenvoudige automatische detectie: grootste lichte vlak (papier) zoeken.
  function autoQuad() {
    const { width: w, height: h, data } = smallData;
    const g = new Uint8ClampedArray(w * h);
    const hist = new Float64Array(256);
    for (let i = 0; i < w * h; i++) { g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]; hist[g[i]]++; }
    // Otsu-drempel: scheidt het lichte papier van de (donkere) achtergrond.
    let total = w * h, sumAll = 0;
    for (let v = 0; v < 256; v++) sumAll += v * hist[v];
    let wB = 0, sumB = 0, best0 = 0, thr = 128;
    for (let v = 0; v < 256; v++) {
      wB += hist[v]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sumB += v * hist[v];
      const mB = sumB / wB, mF = (sumAll - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best0) { best0 = between; thr = v; }
    }
    // Hoeken: punt van "papier" (licht) dat het verst richting elke hoek ligt.
    const corners = [[0, 0], [w, 0], [w, h], [0, h]];
    const best = corners.map(() => ({ s: -Infinity, p: null }));
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        if (g[y * w + x] < thr) continue;
        const scores = [-x - y, x - y, x + y, -x + y];
        for (let k = 0; k < 4; k++) if (scores[k] > best[k].s) { best[k].s = scores[k]; best[k].p = [x, y]; }
      }
    }
    if (best.some((b) => !b.p)) return;
    const f = 1 / small.factor;
    params.quad = best.map((b) => [b.p[0] * f, b.p[1] * f]);
    drawQuad();
    schedule();
  }

  // ---------- Voorbeeld ----------
  let timer = null;
  function schedule() {
    clearTimeout(timer);
    busy.style.display = 'flex';
    timer = setTimeout(renderPreview, 120);
  }
  function renderPreview() {
    const f = small.factor;
    const p = { ...params, quad: params.quad.map(([x, y]) => [x * f, y * f]), maxSide: PREVIEW_MAX };
    // Ruisfilter schaalt mee met de resolutie.
    try {
      const res = processImage(smallData, p);
      prevCanvas.width = res.width; prevCanvas.height = res.height;
      prevCanvas.getContext('2d').putImageData(new ImageData(res.rgba, res.width, res.height), 0, 0);
    } catch (err) {
      console.error(err);
    }
    busy.style.display = 'none';
  }

  const result = await modal({
    title: 'Ondergrond opschonen',
    body,
    wide: true,
    buttons: [
      { label: 'Annuleren', value: null },
      { label: 'Zonder opschonen gebruiken', value: 'raw' },
      { label: 'Toepassen', value: 'apply', primary: true },
    ],
    onOpen: () => { sizeStage(); schedule(); },
  });
  ro.disconnect();
  if (!result) return null;

  // ---------- Definitieve verwerking op volle resolutie ----------
  const back = el('div', { class: 'modal-back' }, el('div', { class: 'modal small' }, el('h2', {}, 'Ondergrond verwerken…'), el('p', {}, 'Even geduld, de tekening wordt opgeschoond.')));
  document.body.append(back);
  await new Promise((r) => setTimeout(r, 50));
  try {
    const full = imageToCanvas(img, 4000);
    const fdata = full.canvas.getContext('2d').getImageData(0, 0, full.canvas.width, full.canvas.height);
    const f = full.factor;
    const p = result === 'raw'
      ? { mode: 'origineel', rotate: params.rotate, maxSide: 4000 }
      : { ...params, quad: params.quad.map(([x, y]) => [x * f, y * f]), maxSide: 4000 };
    const res = processImage(fdata, p);
    const c = document.createElement('canvas');
    c.width = res.width; c.height = res.height;
    c.getContext('2d').putImageData(new ImageData(res.rgba, res.width, res.height), 0, 0);
    const dataUrl = p.mode === 'origineel' ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png');
    return { dataUrl, width: res.width, height: res.height, params: result === 'raw' ? null : params };
  } finally {
    back.remove();
  }
}
