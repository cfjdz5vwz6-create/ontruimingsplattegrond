// Beeldbewerking voor het opschonen van de ondergrond: perspectief
// rechttrekken, contrast, zwart-wit maken en ruis verwijderen.
// Werkt op { width, height, data } (zoals ImageData) zodat het ook te testen is.

/** Lost A x = b op (Gauss-eliminatie met pivotering). */
function solve(A, b) {
  const N = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < N; c++) {
    let p = c;
    for (let r = c + 1; r < N; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) throw new Error('Ongeldige hoekpunten');
    for (let r = 0; r < N; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= N; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[N] / row[i]);
}

/** Homografie die de punten src[i] op dst[i] afbeeldt (4 punten). */
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyH(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

/** Geschikte uitvoermaat voor een vierhoek (gemiddelde zijdelengtes). */
export function quadOutputSize(q) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const w = (d(q[0], q[1]) + d(q[3], q[2])) / 2;
  const h = (d(q[0], q[3]) + d(q[1], q[2])) / 2;
  return [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
}

/** Grijswaarden (0-255) van RGBA-data. */
export function toGray(img) {
  const { width, height, data } = img;
  const g = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) {
    const a = data[i + 3] / 255;
    // Transparant telt als wit.
    g[j] = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * a + 255 * (1 - a);
  }
  return g;
}

/**
 * Trekt de vierhoek `quad` (linksboven, rechtsboven, rechtsonder, linksonder,
 * in bronpixels) recht naar een rechthoek van outW x outH. Bilineair.
 * Werkt op een grijsbeeld (Uint8) of RGBA (channels=4).
 */
export function warp(src, sw, sh, channels, quad, outW, outH) {
  const H = homography([[0, 0], [outW, 0], [outW, outH], [0, outH]], quad);
  const out = new Uint8ClampedArray(outW * outH * channels);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      let [sx, sy] = applyH(H, x + 0.5, y + 0.5);
      sx -= 0.5; sy -= 0.5;
      const o = (y * outW + x) * channels;
      if (sx < -1 || sy < -1 || sx > sw || sy > sh) {
        for (let c = 0; c < channels; c++) out[o + c] = 255;
        continue;
      }
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sx)));
      const y0 = Math.max(0, Math.min(sh - 1, Math.floor(sy)));
      const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
      const fx = Math.max(0, Math.min(1, sx - x0)), fy = Math.max(0, Math.min(1, sy - y0));
      for (let c = 0; c < channels; c++) {
        const a = src[(y0 * sw + x0) * channels + c], b = src[(y0 * sw + x1) * channels + c];
        const cc = src[(y1 * sw + x0) * channels + c], d = src[(y1 * sw + x1) * channels + c];
        out[o + c] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
      }
    }
  }
  return out;
}

/** Automatische niveaus: rekt het bereik 1%-99% op naar 0-255. */
export function autoLevels(g) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) hist[g[i]]++;
  const lowCount = g.length * 0.01, highCount = g.length * 0.99;
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= lowCount) { lo = v; break; } }
  acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= highCount) { hi = v; break; } }
  if (hi - lo < 10) return g;
  const out = new Uint8ClampedArray(g.length);
  const f = 255 / (hi - lo);
  for (let i = 0; i < g.length; i++) out[i] = (g[i] - lo) * f;
  return out;
}

/** Helderheid (-100..100) en contrast (-100..100). */
export function brightnessContrast(g, brightness, contrast) {
  if (!brightness && !contrast) return g;
  const c = (contrast || 0) * 2.55;
  const f = (259 * (c + 255)) / (255 * (259 - c));
  const b = (brightness || 0) * 2.55;
  const out = new Uint8ClampedArray(g.length);
  for (let i = 0; i < g.length; i++) out[i] = f * (g[i] - 128) + 128 + b;
  return out;
}

/**
 * Adaptieve drempel (Bradley): een pixel wordt zwart als hij duidelijk donkerder
 * is dan zijn omgeving. Werkt goed bij foto's met ongelijke belichting.
 * sensitivity: 0..50 (percentage onder het lokale gemiddelde).
 * Geeft een Uint8Array terug met 1 = zwart, 0 = wit.
 */
export function adaptiveThreshold(g, w, h, sensitivity = 15, radius = 0) {
  const r = radius || Math.max(8, Math.round(Math.max(w, h) / 40));
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g[y * w + x];
      integral[(y + 1) * (w + 1) + (x + 1)] = integral[y * (w + 1) + (x + 1)] + row;
    }
  }
  const out = new Uint8Array(w * h);
  const t = 1 - sensitivity / 100;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = integral[(y1 + 1) * (w + 1) + (x1 + 1)] - integral[y0 * (w + 1) + (x1 + 1)] - integral[(y1 + 1) * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      out[y * w + x] = g[y * w + x] * count < sum * t ? 1 : 0;
    }
  }
  return out;
}

/** Vaste drempel (0-255). */
export function globalThreshold(g, level = 160) {
  const out = new Uint8Array(g.length);
  for (let i = 0; i < g.length; i++) out[i] = g[i] < level ? 1 : 0;
  return out;
}

/** Verwijdert losse zwarte vlekjes kleiner dan minSize pixels (8-verbonden). */
export function despeckle(bin, w, h, minSize) {
  if (!minSize || minSize < 1) return bin;
  const out = bin.slice();
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const comp = [];
  for (let start = 0; start < w * h; start++) {
    if (!out[start] || seen[start]) continue;
    let sp = 0;
    stack[sp++] = start;
    seen[start] = 1;
    comp.length = 0;
    while (sp) {
      const p = stack[--sp];
      comp.push(p);
      const x = p % w, y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (out[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; }
        }
      }
    }
    if (comp.length < minSize) for (const p of comp) out[p] = 0;
  }
  return out;
}

/** Maakt lijnen dikker (1 pixel dilatatie), handig bij dunne lijnen. */
export function thicken(bin, w, h) {
  const out = bin.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!bin[y * w + x]) continue;
      if (x + 1 < w) out[y * w + x + 1] = 1;
      if (y + 1 < h) out[(y + 1) * w + x] = 1;
    }
  }
  return out;
}

/**
 * Draait een beeld over een kleine hoek (graden, met de klok mee positief)
 * rond het midden. Zelfde afmetingen; lege hoeken worden wit.
 */
export function rotateFine(src, w, h, channels, deg) {
  if (!deg) return src;
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const cx = w / 2, cy = h / 2;
  const out = new Uint8ClampedArray(w * h * channels);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // inverse rotatie: bronpunt
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const sx = c * dx + s * dy + cx - 0.5, sy = -s * dx + c * dy + cy - 0.5;
      const o = (y * w + x) * channels;
      if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) { for (let k = 0; k < channels; k++) out[o + k] = 255; continue; }
      const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
      const fx = sx - x0, fy = sy - y0;
      for (let k = 0; k < channels; k++) {
        const p00 = src[(y0 * w + x0) * channels + k], p10 = src[(y0 * w + x1) * channels + k];
        const p01 = src[(y1 * w + x0) * channels + k], p11 = src[(y1 * w + x1) * channels + k];
        out[o + k] = (p00 * (1 - fx) + p10 * fx) * (1 - fy) + (p01 * (1 - fx) + p11 * fx) * fy;
      }
    }
  }
  return out;
}

/**
 * Bepaalt hoe scheef een tekening staat (graden). Zoekt de hoek waarbij de
 * lijnen het best horizontaal en verticaal liggen. Geeft de hoek terug
 * waarover je moet draaien (rotateFine) om de tekening recht te zetten.
 */
export function detectSkew(g, w, h, maxAngle = 15) {
  const bin = adaptiveThreshold(g, w, h, 15);
  const xs = [], ys = [];
  const step = Math.max(1, Math.round(Math.sqrt((w * h) / 250000)));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (bin[y * w + x]) { xs.push(x - w / 2); ys.push(y - h / 2); }
  if (xs.length < 50) return 0;
  const n = xs.length;
  const R = Math.ceil(Math.hypot(w, h) / 2) + 2;
  const binsY = new Float64Array(2 * R + 1), binsX = new Float64Array(2 * R + 1);
  const score = (deg) => {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    binsY.fill(0); binsX.fill(0);
    for (let i = 0; i < n; i++) {
      // punt na draaien over `deg`
      const rx = c * xs[i] - s * ys[i], ry = s * xs[i] + c * ys[i];
      binsY[Math.round(ry) + R]++;
      binsX[Math.round(rx) + R]++;
    }
    let sc = 0;
    for (let i = 0; i < binsY.length; i++) sc += binsY[i] * binsY[i] + binsX[i] * binsX[i];
    return sc;
  };
  let best = 0, bs = -1;
  for (let d = -maxAngle; d <= maxAngle + 1e-9; d += 0.5) { const sc = score(d); if (sc > bs) { bs = sc; best = d; } }
  const coarse = best;
  for (let d = coarse - 0.5; d <= coarse + 0.5 + 1e-9; d += 0.05) { const sc = score(d); if (sc > bs) { bs = sc; best = d; } }
  return Math.round(best * 100) / 100;
}

/**
 * Volledige opschoonstap.
 * params: { quad, rotate (0/90/180/270), mode: 'origineel'|'grijs'|'zwartwit',
 *           brightness, contrast, sensitivity, despeckle, thicken, lineGray }
 * Geeft { width, height, rgba } terug.
 */
export function processImage(img, params) {
  const { width: sw, height: sh, data } = img;
  const quad = params.quad || [[0, 0], [sw, 0], [sw, sh], [0, sh]];
  let [ow, oh] = quadOutputSize(quad);
  const maxSide = params.maxSide || 4000;
  const f = Math.min(1, maxSide / Math.max(ow, oh));
  ow = Math.max(1, Math.round(ow * f)); oh = Math.max(1, Math.round(oh * f));
  const mode = params.mode || 'zwartwit';
  let w = ow, h = oh, rgba;
  const angle = params.angle || 0;
  if (mode === 'origineel') {
    rgba = rotateFine(warp(data, sw, sh, 4, quad, ow, oh), ow, oh, 4, angle);
  } else {
    let g = rotateFine(warp(toGray(img), sw, sh, 1, quad, ow, oh), ow, oh, 1, angle);
    g = autoLevels(g);
    g = brightnessContrast(g, params.brightness, params.contrast);
    rgba = new Uint8ClampedArray(w * h * 4);
    if (mode === 'grijs') {
      for (let i = 0; i < g.length; i++) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = g[i]; rgba[i * 4 + 3] = 255; }
    } else {
      let bin = adaptiveThreshold(g, w, h, params.sensitivity ?? 15);
      if (params.despeckle) bin = despeckle(bin, w, h, Math.round(params.despeckle * Math.max(1, (w * h) / 1e6)));
      if (params.thicken) bin = thicken(bin, w, h);
      const ink = params.lineGray ? 90 : 0;
      for (let i = 0; i < bin.length; i++) {
        const v = bin[i] ? ink : 255;
        rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v; rgba[i * 4 + 3] = 255;
      }
    }
  }
  const rot = ((params.rotate || 0) % 360 + 360) % 360;
  if (rot) ({ rgba, w, h } = rotateRgba(rgba, w, h, rot));
  return { width: w, height: h, rgba };
}

export function rotateRgba(src, w, h, deg) {
  if (deg === 180) {
    const out = new Uint8ClampedArray(src.length);
    for (let i = 0, n = w * h; i < n; i++) {
      const j = n - 1 - i;
      out[j * 4] = src[i * 4]; out[j * 4 + 1] = src[i * 4 + 1]; out[j * 4 + 2] = src[i * 4 + 2]; out[j * 4 + 3] = src[i * 4 + 3];
    }
    return { rgba: out, w, h };
  }
  const out = new Uint8ClampedArray(src.length);
  const nw = h, nh = w;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [nx, ny] = deg === 90 ? [h - 1 - y, x] : [y, w - 1 - x];
      const s = (y * w + x) * 4, d = (ny * nw + nx) * 4;
      out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2]; out[d + 3] = src[s + 3];
    }
  }
  return { rgba: out, w: nw, h: nh };
}
