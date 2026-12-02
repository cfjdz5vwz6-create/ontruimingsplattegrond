// Ingebouwde symbolen, zelf getekend in de stijl van NEN-EN-ISO 7010 / NEN 1414.
// Alle symbolen gebruiken viewBox "0 0 100 100". Geen id's in de SVG, zodat
// symbolen veilig meerdere keren op één pagina kunnen staan.

export const COLORS = {
  green: '#00843D', // Pantone 348 C (~ RAL 6032 signaalgroen)
  red: '#C1121C', // ~ RAL 3001 signaalrood
  yellow: '#F9A800', // ~ RAL 1003 signaalgeel
  blue: '#005387', // ~ RAL 5005 signaalblauw
  black: '#1a1a1a',
  white: '#ffffff',
};

export const CATEGORIES = [
  { id: 'vlucht', name: 'Vluchtwegen en uitgangen' },
  { id: 'ehbo', name: 'EHBO en veiligheid' },
  { id: 'brand', name: 'Brandbestrijding en melding' },
  { id: 'afsluiters', name: 'Afsluiters' },
  { id: 'gevaar', name: 'Gevaarlijke stoffen' },
  { id: 'overig', name: 'Overig' },
  { id: 'eigen', name: 'Eigen symbolen' },
];

const W = COLORS.white;
const n = (v) => Math.round(v * 100) / 100;

function square(color) {
  return `<rect x="1" y="1" width="98" height="98" rx="5" fill="${color}"/>`;
}

/** Lijn met pijlpunt van (x1,y1) naar (x2,y2). */
function arrow(x1, y1, x2, y2, color, w = 6, head = 14) {
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const bx = x2 - ux * head, by = y2 - uy * head;
  const px = -uy * head * 0.6, py = ux * head * 0.6;
  return `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(bx + ux * 1)}" y2="${n(by + uy * 1)}" stroke="${color}" stroke-width="${w}" stroke-linecap="butt"/>` +
    `<polygon points="${n(x2)},${n(y2)} ${n(bx + px)},${n(by + py)} ${n(bx - px)},${n(by - py)}" fill="${color}"/>`;
}

function flame(cx, cy, s, color) {
  // Vlam rond (cx,cy), hoogte ~2s
  const p = (x, y) => `${n(cx + x * s)} ${n(cy + y * s)}`;
  return `<path d="M${p(0, -1)} C${p(0.55, -0.45)} ${p(0.7, 0.05)} ${p(0.55, 0.5)} C${p(0.42, 0.9)} ${p(-0.42, 0.9)} ${p(-0.55, 0.5)} C${p(-0.68, 0.1)} ${p(-0.45, -0.2)} ${p(-0.2, -0.45)} C${p(-0.2, -0.15)} ${p(-0.05, 0)} ${p(0.05, -0.1)} C${p(0.15, -0.35)} ${p(-0.05, -0.65)} ${p(0, -1)} Z" fill="${color}"/>`;
}

function runningMan(tx, ty, s, color, flip = false) {
  const t = `translate(${tx} ${ty}) scale(${flip ? -s : s} ${s})`;
  const st = `fill="none" stroke="${color}" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"`;
  return `<g transform="${t}">` +
    `<circle cx="2" cy="-29" r="7.5" fill="${color}"/>` +
    `<path d="M-1 -18 L-9 6" ${st}/>` +
    `<path d="M-1 -16 L9 -8 L18 -13" ${st}/>` +
    `<path d="M-1 -16 L-13 -12 L-20 -2" ${st}/>` +
    `<path d="M-9 6 L4 15 L1 31" ${st}/>` +
    `<path d="M-9 6 L-18 19 L-31 19" ${st}/>` +
    `</g>`;
}

function person(cx, cy, color, outline) {
  const o = outline ? ` stroke="${outline}" stroke-width="3"` : '';
  return `<circle cx="${cx}" cy="${cy - 13}" r="6"${o} fill="${color}"/>` +
    `<rect x="${cx - 8}" y="${cy - 5}" width="16" height="24" rx="6"${o} fill="${color}"/>`;
}

function handset(tx, ty, s, color) {
  return `<g transform="translate(${tx} ${ty}) scale(${s})"><path d="M-22 -30 l10 -2 l8 15 l-8 7 q7 15 21 22 l7 -8 l15 8 l-2 10 q-2 8 -11 8 q-38 -6 -48 -48 q1 -9 8 -12z" fill="${color}"/></g>`;
}

function door(x, color, inner) {
  return `<rect x="${x}" y="12" width="28" height="76" fill="${color}"/><rect x="${x + 6}" y="18" width="16" height="70" fill="${inner}"/>`;
}

function valve(color) {
  return `<polygon points="18,40 50,56 18,72" fill="${color}"/><polygon points="82,40 50,56 82,72" fill="${color}"/>` +
    `<line x1="50" y1="56" x2="50" y2="28" stroke="${color}" stroke-width="5"/>` +
    `<line x1="36" y1="27" x2="64" y2="27" stroke="${color}" stroke-width="6" stroke-linecap="round"/>`;
}

function textGlyph(txt, color, size = 26, y = 60) {
  return `<text x="50" y="${y}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${size}" fill="${color}">${txt}</text>`;
}

const G = COLORS.green, R = COLORS.red, Y = COLORS.yellow, B = COLORS.blue, K = COLORS.black;

const defs = [
  // ---------------- Vluchtwegen ----------------
  {
    id: 'nooduitgang-rechts', name: 'Nooduitgang (rechts)', category: 'vlucht', iso: 'E002',
    svg: square(G) + door(62, W, G) + runningMan(36, 52, 1.05, W),
  },
  {
    id: 'nooduitgang-links', name: 'Nooduitgang (links)', category: 'vlucht', iso: 'E001',
    svg: square(G) + door(10, W, G) + runningMan(64, 52, 1.05, W, true),
  },
  {
    id: 'uitgang', name: 'Uitgang', category: 'vlucht',
    svg: square(G) + door(58, W, G) + arrow(14, 50, 80, 50, W, 9, 20),
  },
  {
    id: 'richtingpijl', name: 'Richtingpijl vluchtroute', category: 'vlucht', iso: 'E005', rotatable: true,
    svg: square(G) + `<polygon points="14,40 54,40 54,22 86,50 54,78 54,60 14,60" fill="${W}"/>`,
  },
  {
    id: 'vluchttrap-omhoog', name: 'Vluchttrap (omhoog)', category: 'vlucht',
    svg: square(G) + `<polygon points="12,88 12,76 30,76 30,62 48,62 48,48 66,48 66,34 84,34 84,20 90,20 90,88" fill="${W}"/>` + arrow(14, 56, 44, 24, W, 6, 14),
  },
  {
    id: 'vluchttrap-omlaag', name: 'Vluchttrap (omlaag)', category: 'vlucht',
    svg: square(G) + `<polygon points="12,88 12,76 30,76 30,62 48,62 48,48 66,48 66,34 84,34 84,20 90,20 90,88" fill="${W}"/>` + arrow(46, 22, 14, 54, W, 6, 14),
  },
  {
    id: 'vluchthelling', name: 'Helling met vluchtwegfunctie', category: 'vlucht',
    svg: square(G) + `<polygon points="10,86 90,86 90,46" fill="${W}"/>` + arrow(14, 58, 62, 34, W, 6, 14),
  },
  {
    id: 'verzamelplaats', name: 'Verzamelplaats', category: 'vlucht', iso: 'E007',
    svg: square(G) + arrow(8, 8, 26, 26, W, 5, 11) + arrow(92, 8, 74, 26, W, 5, 11) + arrow(8, 92, 26, 74, W, 5, 11) + arrow(92, 92, 74, 74, W, 5, 11) +
      person(34, 56, W, G) + person(66, 56, W, G) + person(50, 52, W, G),
  },
  {
    id: 'u-bevindt-zich-hier', name: 'U bevindt zich hier', category: 'vlucht', showLabel: true, required: true,
    svg: `<circle cx="50" cy="50" r="46" fill="${W}" stroke="${R}" stroke-width="8"/><circle cx="50" cy="50" r="22" fill="${R}"/>`,
  },
  {
    id: 'evacuatiestoel', name: 'Evacuatiestoel', category: 'vlucht', iso: 'E018',
    svg: square(G) + `<path d="M28 20 L36 70 L74 70" fill="none" stroke="${W}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<circle cx="40" cy="82" r="7" fill="${W}"/><circle cx="70" cy="82" r="7" fill="${W}"/>` + person(54, 50, W),
  },

  // ---------------- EHBO en veiligheid ----------------
  {
    id: 'ehbo', name: 'EHBO-middelen', category: 'ehbo', iso: 'E003',
    svg: square(G) + `<rect x="38" y="14" width="24" height="72" fill="${W}"/><rect x="14" y="38" width="72" height="24" fill="${W}"/>`,
  },
  {
    id: 'aed', name: 'AED (defibrillator)', category: 'ehbo', iso: 'E010',
    svg: square(G) + `<g transform="translate(46 54) scale(0.82) translate(-50 -52)"><path d="M50 84 C18 62 10 46 16 31 C23 15 43 16 50 31 C57 16 77 15 84 31 C90 46 82 62 50 84 Z" fill="${W}"/>` +
      `<polygon points="55,28 40,54 51,54 44,76 64,46 53,46 60,28" fill="${G}"/></g>` +
      `<rect x="77" y="7" width="7" height="21" fill="${W}"/><rect x="70" y="14" width="21" height="7" fill="${W}"/>`,
  },
  {
    id: 'oogspoeling', name: 'Oogspoeling', category: 'ehbo', iso: 'E011',
    svg: square(G) + `<path d="M12 64 Q50 32 88 64 Q50 94 12 64 Z" fill="${W}"/><circle cx="50" cy="64" r="11" fill="${G}"/><circle cx="50" cy="64" r="4" fill="${W}"/>` +
      ['34,14', '50,10', '66,14'].map((p) => { const [x, y] = p.split(','); return `<path d="M${x} ${y} q6 10 0 16 q-6 -6 0 -16z" fill="${W}"/>`; }).join(''),
  },
  {
    id: 'nooddouche', name: 'Nooddouche', category: 'ehbo', iso: 'E012',
    svg: square(G) + `<line x1="50" y1="6" x2="50" y2="16" stroke="${W}" stroke-width="6"/><polygon points="32,16 68,16 62,24 38,24" fill="${W}"/>` +
      [36, 44, 56, 64].map((x) => `<line x1="${x}" y1="29" x2="${x + (x - 50) * 0.15}" y2="38" stroke="${W}" stroke-width="3.5" stroke-linecap="round"/>`).join('') +
      `<circle cx="50" cy="52" r="7.5" fill="${W}"/><rect x="39" y="62" width="22" height="30" rx="7" fill="${W}"/>`,
  },
  {
    id: 'noodtelefoon', name: 'Noodtelefoon', category: 'ehbo', iso: 'E004',
    svg: square(G) + handset(44, 58, 1.05, W) + `<rect x="74" y="10" width="8" height="24" fill="${W}"/><rect x="66" y="18" width="24" height="8" fill="${W}"/>`,
  },
  {
    id: 'brancard', name: 'Brancard', category: 'ehbo', iso: 'E013',
    svg: square(G) + `<rect x="12" y="50" width="76" height="8" rx="3" fill="${W}"/><line x1="22" y1="58" x2="22" y2="74" stroke="${W}" stroke-width="6"/><line x1="78" y1="58" x2="78" y2="74" stroke="${W}" stroke-width="6"/>` +
      `<rect x="58" y="62" width="8" height="24" fill="${W}"/><rect x="50" y="70" width="24" height="8" fill="${W}"/><circle cx="24" cy="40" r="7" fill="${W}"/><rect x="34" y="36" width="44" height="12" rx="5" fill="${W}"/>`,
  },

  // ---------------- Brandbestrijding ----------------
  {
    id: 'brandblusser', name: 'Brandblusser', category: 'brand', iso: 'F001',
    svg: square(R) + `<rect x="40" y="30" width="24" height="60" rx="9" fill="${W}"/><rect x="46" y="20" width="12" height="12" fill="${W}"/>` +
      `<path d="M58 22 L70 16" stroke="${W}" stroke-width="5" stroke-linecap="round"/><path d="M47 24 Q24 22 24 44 L24 62" fill="none" stroke="${W}" stroke-width="5" stroke-linecap="round"/>` +
      `<rect x="20" y="60" width="8" height="10" fill="${W}"/>` + flame(80, 70, 12, W),
  },
  {
    id: 'brandslanghaspel', name: 'Brandslanghaspel', category: 'brand', iso: 'F002',
    svg: square(R) + `<circle cx="40" cy="46" r="24" fill="none" stroke="${W}" stroke-width="9"/><circle cx="40" cy="46" r="7" fill="${W}"/>` +
      `<path d="M40 70 L78 70 L78 54" fill="none" stroke="${W}" stroke-width="6"/><polygon points="72,54 84,54 81,40 75,40" fill="${W}"/>` + flame(80, 22, 11, W),
  },
  {
    id: 'blusdeken', name: 'Blusdeken', category: 'brand',
    svg: square(R) + `<rect x="22" y="12" width="56" height="44" rx="3" fill="${W}"/><path d="M22 44 L78 44" stroke="${R}" stroke-width="3"/>` +
      `<line x1="34" y1="56" x2="34" y2="76" stroke="${W}" stroke-width="6" stroke-linecap="round"/><line x1="66" y1="56" x2="66" y2="76" stroke="${W}" stroke-width="6" stroke-linecap="round"/>` + flame(50, 76, 12, W),
  },
  {
    id: 'handbrandmelder', name: 'Handbrandmelder', category: 'brand', iso: 'F005',
    svg: square(R) + `<rect x="16" y="26" width="46" height="50" rx="4" fill="none" stroke="${W}" stroke-width="7"/><circle cx="39" cy="51" r="10" fill="${W}"/>` +
      `<path d="M70 36 q8 15 0 30" fill="none" stroke="${W}" stroke-width="5" stroke-linecap="round"/><path d="M80 28 q14 23 0 46" fill="none" stroke="${W}" stroke-width="5" stroke-linecap="round"/>` + flame(76, 14, 7, W),
  },
  {
    id: 'brandmeldcentrale', name: 'Brandmeldcentrale', category: 'brand',
    svg: square(R) + `<rect x="10" y="22" width="80" height="56" rx="4" fill="none" stroke="${W}" stroke-width="5"/>` + textGlyph('BMC', W, 28, 60),
  },
  {
    id: 'brandweerpaneel', name: 'Brandweerpaneel', category: 'brand',
    svg: square(R) + `<rect x="10" y="22" width="80" height="56" rx="4" fill="none" stroke="${W}" stroke-width="5"/>` + textGlyph('BWP', W, 28, 60),
  },
  {
    id: 'droge-blusleiding', name: 'Droge blusleiding', category: 'brand',
    svg: square(R) + `<circle cx="50" cy="50" r="34" fill="none" stroke="${W}" stroke-width="6"/>` + textGlyph('DB', W, 30, 61),
  },
  {
    id: 'noodtelefoon-brand', name: 'Telefoon voor brandalarm', category: 'brand', iso: 'F006',
    svg: square(R) + handset(42, 58, 1.05, W) + flame(78, 24, 13, W),
  },
  {
    id: 'brandbestrijdingsmiddelen', name: 'Brandbestrijdingsmiddelen', category: 'brand', iso: 'F004',
    svg: square(R) + `<rect x="10" y="10" width="38" height="38" fill="none" stroke="${W}" stroke-width="4"/><rect x="52" y="10" width="38" height="38" fill="none" stroke="${W}" stroke-width="4"/>` +
      `<rect x="10" y="52" width="38" height="38" fill="none" stroke="${W}" stroke-width="4"/><rect x="52" y="52" width="38" height="38" fill="none" stroke="${W}" stroke-width="4"/>` +
      `<rect x="24" y="22" width="10" height="20" rx="4" fill="${W}"/><circle cx="71" cy="29" r="10" fill="none" stroke="${W}" stroke-width="4"/>` + flame(29, 72, 10, W) + `<circle cx="71" cy="71" r="6" fill="${W}"/>`,
  },

  // ---------------- Afsluiters ----------------
  {
    id: 'afsluiter-gas', name: 'Hoofdafsluiter gas', category: 'afsluiters',
    svg: `<rect x="1" y="1" width="98" height="98" rx="5" fill="${Y}"/>` + valve(K) + textGlyph('GAS', K, 20, 94),
  },
  {
    id: 'afsluiter-elektra', name: 'Hoofdschakelaar elektra', category: 'afsluiters',
    svg: `<rect x="1" y="1" width="98" height="98" rx="5" fill="${Y}"/><polygon points="56,6 30,50 48,50 40,92 72,40 54,40 64,6" fill="${K}"/>`,
  },
  {
    id: 'afsluiter-water', name: 'Hoofdafsluiter water', category: 'afsluiters',
    svg: `<rect x="1" y="1" width="98" height="98" rx="5" fill="${B}"/>` + valve(W) + textGlyph('WATER', W, 17, 93),
  },
  {
    id: 'afsluiter-sprinkler', name: 'Afsluiter sprinkler', category: 'afsluiters',
    svg: `<rect x="1" y="1" width="98" height="98" rx="5" fill="${R}"/>` + valve(W) + textGlyph('SPRINKLER', W, 13, 93),
  },

  // ---------------- Gevaarlijke stoffen ----------------
  {
    id: 'brandbare-stoffen', name: 'Opslag brandbare stoffen (verf, verdunners)', category: 'gevaar', iso: 'W021',
    svg: `<polygon points="50,7 95,90 5,90" fill="${Y}" stroke="${K}" stroke-width="7" stroke-linejoin="round"/>` + flame(50, 66, 17, K),
  },
  {
    id: 'gevaarlijke-stoffen', name: 'Gevaarlijke stoffen (algemeen)', category: 'gevaar', iso: 'W001',
    svg: `<polygon points="50,7 95,90 5,90" fill="${Y}" stroke="${K}" stroke-width="7" stroke-linejoin="round"/>` +
      `<rect x="45" y="34" width="10" height="32" rx="3" fill="${K}"/><circle cx="50" cy="76" r="6" fill="${K}"/>`,
  },
  {
    id: 'gasflessen', name: 'Gasflessen', category: 'gevaar', iso: 'W029',
    svg: `<polygon points="50,7 95,90 5,90" fill="${Y}" stroke="${K}" stroke-width="7" stroke-linejoin="round"/>` +
      `<rect x="40" y="42" width="20" height="38" rx="8" fill="${K}"/><rect x="45" y="34" width="10" height="9" fill="${K}"/>`,
  },
  {
    id: 'bijtende-stoffen', name: 'Bijtende stoffen', category: 'gevaar', iso: 'W023',
    svg: `<polygon points="50,7 95,90 5,90" fill="${Y}" stroke="${K}" stroke-width="7" stroke-linejoin="round"/>` +
      `<path d="M30 46 L44 46 L44 54 L30 54 Z M58 46 L72 46 L72 54 L58 54 Z" fill="${K}"/>` +
      `<path d="M37 56 q3 6 0 8 M65 56 q3 6 0 8" stroke="${K}" stroke-width="3" fill="none"/><rect x="24" y="72" width="52" height="8" fill="${K}"/>`,
  },

  // ---------------- Overig ----------------
  {
    id: 'noordpijl', name: 'Noordpijl', category: 'overig', rotatable: true, noLegend: true,
    svg: `<circle cx="50" cy="56" r="40" fill="${W}" stroke="${K}" stroke-width="4"/><polygon points="50,20 64,76 50,64 36,76" fill="${K}"/>` + textGlyph('N', K, 22, 16),
  },
  {
    id: 'lift', name: 'Lift (niet gebruiken bij brand)', category: 'overig',
    svg: `<rect x="1" y="1" width="98" height="98" rx="5" fill="${W}" stroke="${K}" stroke-width="5"/><rect x="18" y="14" width="64" height="74" fill="none" stroke="${K}" stroke-width="5"/>` +
      `<line x1="50" y1="14" x2="50" y2="88" stroke="${K}" stroke-width="4"/><polygon points="34,30 42,42 26,42" fill="${K}"/><polygon points="66,42 74,30 58,30" fill="${K}"/>` +
      `<line x1="8" y1="92" x2="92" y2="8" stroke="${R}" stroke-width="7"/>`,
  },
  {
    id: 'brandwerende-deur', name: 'Brandwerende deur (gesloten houden)', category: 'overig',
    svg: `<rect x="1" y="1" width="98" height="98" rx="5" fill="${W}" stroke="${R}" stroke-width="6"/><rect x="30" y="14" width="40" height="74" fill="none" stroke="${K}" stroke-width="6"/>` +
      `<circle cx="61" cy="52" r="4" fill="${K}"/>` + flame(50, 34, 9, R),
  },
];

export const BUILTIN_SYMBOLS = defs.map((d) => ({ ...d, builtin: true, version: 1 }));

export function builtinById(id) {
  return BUILTIN_SYMBOLS.find((s) => s.id === id) || null;
}

/** Losse SVG-string van een symbool, bijv. voor de zijbalk of als afbeelding. */
export function symbolSvgDocument(sym, size = 48) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">${sym.svg}</svg>`;
}

/** Maakt van een geïmporteerd SVG- of afbeeldingsbestand de inhoud van een symbool. */
export function importSymbolContent(ext, base64) {
  if (ext === 'svg') {
    let text = new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    text = sanitizeSvg(text);
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg') throw new Error('Geen geldig SVG-bestand.');
    let vb = root.getAttribute('viewBox');
    if (!vb) {
      const w = parseFloat(root.getAttribute('width')) || 100;
      const h = parseFloat(root.getAttribute('height')) || 100;
      vb = `0 0 ${w} ${h}`;
    }
    const inner = root.innerHTML;
    return `<svg x="0" y="0" width="100" height="100" viewBox="${vb}" preserveAspectRatio="xMidYMid meet">${inner}</svg>`;
  }
  const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
  return `<image x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet" href="data:${mime};base64,${base64}"/>`;
}

export function sanitizeSvg(text) {
  return text
    .replace(/<\?xml[^>]*>/gi, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])\s*javascript:[^"']*/gi, '$1#');
}
