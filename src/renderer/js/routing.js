// Kortste vluchtroutes over de plattegrond berekenen.
// De ondergrond wordt omgezet naar een raster (muur / vrij). Vanaf alle
// uitgangen wordt met Dijkstra de looptijd naar elk punt berekend; routes
// worden van startpunten "bergafwaarts" naar de dichtstbijzijnde uitgang
// gevolgd. Routes houden afstand tot muren en lopen bij voorkeur midden door
// gangen.

/** Maakt een muurraster van RGBA-pixels. Een blok is muur als er een donkere pixel in zit. */
export function makeGrid(rgba, W, H, maxSide = 600) {
  const f = Math.min(1, maxSide / Math.max(W, H));
  const w = Math.max(1, Math.round(W * f)), h = Math.max(1, Math.round(H * f));
  const wall = new Uint8Array(w * h);
  const sx = W / w, sy = H / h;
  for (let gy = 0; gy < h; gy++) {
    const y0 = Math.floor(gy * sy), y1 = Math.min(H, Math.max(y0 + 1, Math.floor((gy + 1) * sy)));
    for (let gx = 0; gx < w; gx++) {
      const x0 = Math.floor(gx * sx), x1 = Math.min(W, Math.max(x0 + 1, Math.floor((gx + 1) * sx)));
      let dark = 0;
      for (let y = y0; y < y1 && !dark; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * W + x) * 4;
          if (rgba[i] + rgba[i + 1] + rgba[i + 2] < 3 * 110) { dark = 1; break; }
        }
      }
      wall[gy * w + gx] = dark;
    }
  }
  return { w, h, f: w / W, wall };
}

/** Max-filter (vierkant, straal r). */
export function dilate(mask, w, h, r) {
  if (r <= 0) return mask.slice();
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let d = 1e9;
    for (let x = 0; x < w; x++) { d = mask[y * w + x] ? 0 : d + 1; if (d <= r) tmp[y * w + x] = 1; }
    d = 1e9;
    for (let x = w - 1; x >= 0; x--) { d = mask[y * w + x] ? 0 : d + 1; if (d <= r) tmp[y * w + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let d = 1e9;
    for (let y = 0; y < h; y++) { d = tmp[y * w + x] ? 0 : d + 1; if (d <= r) out[y * w + x] = 1; }
    d = 1e9;
    for (let y = h - 1; y >= 0; y--) { d = tmp[y * w + x] ? 0 : d + 1; if (d <= r) out[y * w + x] = 1; }
  }
  return out;
}

export function erode(mask, w, h, r) {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < inv.length; i++) inv[i] = mask[i] ? 0 : 1;
  const d = dilate(inv, w, h, r);
  for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1;
  return d;
}

/** Vult vanaf de rand alle cellen waar `passable` 1 is. */
export function floodFromBorder(passable, w, h) {
  const seen = new Uint8Array(w * h);
  const stack = [];
  const push = (i) => { if (passable[i] && !seen[i]) { seen[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop();
    const x = p % w, y = (p - x) / w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }
  return seen;
}

/** Afstand (in cellen, chamfer 3-4) tot de dichtstbijzijnde muur. */
export function wallDistance(wall, w, h) {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = wall[i] ? 0 : INF;
  const a = 1, b = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!d[i]) continue;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + a);
    if (y > 0) {
      v = Math.min(v, d[i - w] + a);
      if (x > 0) v = Math.min(v, d[i - w - 1] + b);
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + b);
    }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + a);
    if (y < h - 1) {
      v = Math.min(v, d[i + w] + a);
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + b);
      if (x > 0) v = Math.min(v, d[i + w - 1] + b);
    }
    d[i] = v;
  }
  return d;
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const topV = v[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0;
      const n = k.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return topV;
  }
}

/** Dijkstra vanaf meerdere bronnen; cost[i] = kosten om cel i te betreden. */
export function dijkstra(sources, passable, cost, w, h) {
  const dist = new Float32Array(w * h).fill(Infinity);
  const heap = new Heap();
  for (const s of sources) { if (passable[s]) { dist[s] = 0; heap.push(0, s); } }
  const dx = [1, -1, 0, 0, 1, 1, -1, -1];
  const dy = [0, 0, 1, -1, 1, -1, 1, -1];
  const dl = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];
  while (heap.size) {
    const p = heap.pop();
    const x = p % w, y = (p - x) / w;
    const dp = dist[p];
    for (let k = 0; k < 8; k++) {
      const nx = x + dx[k], ny = y + dy[k];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (!passable[q]) continue;
      // diagonaal alleen als beide rechte buren vrij zijn (niet door muurhoeken)
      if (k >= 4 && (!passable[y * w + nx] || !passable[ny * w + x])) continue;
      const nd = dp + dl[k] * cost[q];
      if (nd < dist[q]) { dist[q] = nd; heap.push(nd, q); }
    }
  }
  return dist;
}

/** Volgt de snelste weg naar een uitgang; stopt eerder bij een cel in `stop`. */
export function tracePath(dist, w, h, start, stop) {
  const path = [start];
  let p = start;
  const seen = new Set([p]);
  for (let guard = 0; guard < w * h; guard++) {
    if (dist[p] === 0) break;
    if (stop && stop[p] && path.length > 1) break;
    const x = p % w, y = (p - x) / w;
    let best = p, bd = dist[p];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (dist[q] < bd) { bd = dist[q]; best = q; }
    }
    if (best === p || seen.has(best)) break;
    seen.add(best);
    path.push(best);
    p = best;
  }
  return path;
}

/** Ramer-Douglas-Peucker vereenvoudiging. */
export function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const L = Math.hypot(bx - ax, by - ay) || 1;
  let idx = 0, md = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
    if (d > md) { md = d; idx = i; }
  }
  if (md <= eps) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, idx + 1), eps).slice(0, -1), ...simplify(pts.slice(idx), eps)];
}

/** Gebouwmasker: alles wat niet via de buitenkant bereikbaar is (deuren dichtgemaakt). */
export function buildingMask(wall, w, h) {
  const R = Math.max(3, Math.round(Math.max(w, h) * 0.06));
  // Rand toevoegen zodat het sluiten niet tegen de beeldrand aanloopt.
  const P = R + 2, pw = w + 2 * P, ph = h + 2 * P;
  const padded = new Uint8Array(pw * ph);
  for (let y = 0; y < h; y++) padded.set(wall.subarray(y * w, y * w + w), (y + P) * pw + P);
  const closed = erode(dilate(padded, pw, ph, R), pw, ph, R);
  const free = new Uint8Array(pw * ph);
  for (let i = 0; i < free.length; i++) free[i] = closed[i] ? 0 : 1;
  const outP = floodFromBorder(free, pw, ph);
  const outside = new Uint8Array(w * h);
  const inside = new Uint8Array(w * h);
  let outCount = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = outP[(y + P) * pw + x + P];
    outside[y * w + x] = o; inside[y * w + x] = o ? 0 : 1; outCount += o;
  }
  // Geen gesloten buitenmuur gevonden: dan geldt het hele vlak als binnen.
  if (outCount > w * h * 0.97) { inside.fill(1); outside.fill(0); }
  return { inside, outside, R };
}

/**
 * Zoekt openingen in de buitenmuur (waarschijnlijk deuren naar buiten).
 * Geeft rastercoördinaten [{x,y}] terug.
 */
export function detectExitGaps(grid) {
  const { w, h, wall } = grid;
  const { outside, R } = buildingMask(wall, w, h);
  const near = dilate(wall, w, h, 1);
  const gap = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (outside[i] || near[i]) continue;
    // Binnencel die grenst aan buiten, zonder muur: een opening.
    if (outside[i - 1] || outside[i + 1] || outside[i - w] || outside[i + w]) gap[i] = 1;
  }
  // Clusteren
  const seen = new Uint8Array(w * h);
  const out = [];
  for (let s = 0; s < w * h; s++) {
    if (!gap[s] || seen[s]) continue;
    const stack = [s]; seen[s] = 1;
    let sx = 0, sy = 0, n = 0;
    while (stack.length) {
      const p = stack.pop();
      const x = p % w, y = (p - x) / w;
      sx += x; sy += y; n++;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (gap[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (n >= Math.max(2, R * 0.4)) out.push({ x: sx / n, y: sy / n, size: n });
  }
  return out;
}

/**
 * Berekent routes.
 * @param grid {w,h,wall}
 * @param exits [[gx,gy]] rastercoördinaten van uitgangen/trappen
 * @param starts [[gx,gy]] startpunten (leeg = automatisch)
 * @returns {routes: [[[gx,gy],...]], starts, unreachable}
 */
export function planRoutes(grid, exits, starts = [], opts = {}) {
  const { w, h, wall } = grid;
  const { inside } = buildingMask(wall, w, h);
  const wd = wallDistance(wall, w, h);
  const maxSide = Math.max(w, h);
  let clear = opts.clearance ?? Math.max(1, Math.round(maxSide * 0.007));
  const exitR = clear + 3;

  const exitCells = (pass) => {
    const cells = [];
    for (const [ex, ey] of exits) {
      for (let dy = -exitR; dy <= exitR; dy++) for (let dx = -exitR; dx <= exitR; dx++) {
        if (dx * dx + dy * dy > exitR * exitR) continue;
        const x = Math.round(ex + dx), y = Math.round(ey + dy);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = y * w + x;
        if (!wall[i]) { pass[i] = 1; if (dx * dx + dy * dy <= 2) cells.push(i); }
      }
      const c = Math.round(ey) * w + Math.round(ex);
      if (c >= 0 && c < w * h) { pass[c] = 1; cells.push(c); }
    }
    return cells;
  };

  let dist, passable;
  for (let attempt = 0; attempt < 3; attempt++) {
    const blocked = dilate(wall, w, h, clear);
    passable = new Uint8Array(w * h);
    for (let i = 0; i < passable.length; i++) passable[i] = !blocked[i] && inside[i] ? 1 : 0;
    const src = exitCells(passable);
    const cost = new Float32Array(w * h);
    for (let i = 0; i < cost.length; i++) cost[i] = 1 + 3 / (1 + wd[i]);
    dist = dijkstra(src, passable, cost, w, h);
    // Hoeveel van het binnenoppervlak is bereikbaar?
    let reach = 0, total = 0;
    for (let i = 0; i < dist.length; i++) if (passable[i]) { total++; if (dist[i] < Infinity) reach++; }
    if (total && reach / total > 0.6) break;
    clear = Math.max(0, clear - 1);
  }

  // Startpunten: één per ruimte. Deuropeningen worden "dichtgemaakt" zodat
  // de vrije vlakken uiteenvallen in kamers en gangen; per vlak nemen we het
  // punt dat het verst van de muren ligt.
  let startCells = starts.map(([x, y]) => nearestReachable(dist, w, h, Math.round(x), Math.round(y)));
  if (!starts.length) {
    const Rd = Math.max(2, Math.round(maxSide * (opts.doorFactor || 0.025)));
    const closedDoors = erode(dilate(wall, w, h, Rd), w, h, Rd);
    const label = new Int32Array(w * h).fill(-1);
    const minArea = (maxSide * 0.04) ** 2;
    let nLab = 0;
    for (let s0 = 0; s0 < w * h; s0++) {
      if (label[s0] >= 0 || closedDoors[s0] || !inside[s0] || !passable[s0]) continue;
      const stack = [s0]; label[s0] = nLab;
      let best = s0, area = 0;
      while (stack.length) {
        const p = stack.pop();
        area++;
        if (wd[p] > wd[best]) best = p;
        const x = p % w, y = (p - x) / w;
        const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
        for (const q of nb) {
          if (q < 0 || label[q] >= 0 || closedDoors[q] || !inside[q] || !passable[q]) continue;
          label[q] = nLab; stack.push(q);
        }
      }
      nLab++;
      if (area >= minArea && dist[best] < Infinity) startCells.push(best);
    }
    // Niet vlak bij een uitgang beginnen.
    startCells = startCells.filter((i) => {
      const x = i % w, y = (i - x) / w;
      return exits.every(([ex, ey]) => Math.hypot(ex - x, ey - y) > maxSide * 0.05);
    });
  }
  const unreachable = startCells.filter((i) => i < 0 || dist[i] === Infinity).length;
  startCells = startCells.filter((i) => i >= 0 && dist[i] < Infinity).sort((a, b) => dist[b] - dist[a]);

  const claimed = new Uint8Array(w * h);
  const onPath = new Uint8Array(w * h);
  const claimR = clear + 3;
  const routes = [];
  for (const s of startCells) {
    if (claimed[s]) continue;
    const path = tracePath(dist, w, h, s, claimed);
    if (path.length < 3) continue;
    const pts = path.map((i) => { const x = i % w; return [x, (i - x) / w]; });
    const end = path[path.length - 1];
    if (dist[end] > 0) {
      // Aansluiten op de dichtstbijzijnde bestaande route.
      const ex = end % w, ey = (end - ex) / w;
      let bestQ = -1, bd = Infinity;
      const R2 = claimR + 3;
      for (let dy = -R2; dy <= R2; dy++) for (let dx = -R2; dx <= R2; dx++) {
        const nx = ex + dx, ny = ey + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (onPath[q] && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; bestQ = q; }
      }
      if (bestQ >= 0) { const qx = bestQ % w; pts.push([qx, (bestQ - qx) / w]); }
    }
    routes.push(simplify(pts, opts.smooth || 2.2));
    for (const i of path) onPath[i] = 1;
    for (const i of path) {
      const x = i % w, y = (i - x) / w;
      for (let dy = -claimR; dy <= claimR; dy++) for (let dx = -claimR; dx <= claimR; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) claimed[ny * w + nx] = 1;
      }
    }
  }
  return {
    routes,
    starts: startCells.map((i) => { const x = i % w; return [x, (i - x) / w]; }),
    unreachable,
  };
}

function nearestReachable(dist, w, h, x, y) {
  for (let r = 0; r < 30; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const i = ny * w + nx;
      if (dist[i] < Infinity) return i;
    }
  }
  return -1;
}
