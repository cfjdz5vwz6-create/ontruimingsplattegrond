// Controle vóór het exporteren: waarschuwt bij ontbrekende onderdelen.
import { computeLayout, makeView } from './model.js';

const has = (floor, ids) => floor.items.some((it) => it.type === 'symbol' && ids.includes(it.symbolId));
const count = (floor, ids) => floor.items.filter((it) => it.type === 'symbol' && ids.includes(it.symbolId)).length;

const EXITS = ['nooduitgang-rechts', 'nooduitgang-links', 'uitgang'];
const FIRE = ['brandblusser', 'brandslanghaspel', 'blusdeken'];

/** Geeft een lijst { level: 'ok'|'warn'|'error', text, floorId } terug. */
export function runChecks(project) {
  const out = [];
  const t = project.template;
  const add = (level, text, floorId = null) => out.push({ level, text, floorId });

  if (!t.companyName) add('warn', 'Er is geen bedrijfsnaam ingevuld in het sjabloon.');
  if (!project.name || project.name === 'Nieuw project') add('warn', 'Het project (object) heeft nog geen naam.');
  if (!project.address) add('warn', 'Het adres van het object is niet ingevuld.');

  const anyAssembly = project.floors.some((f) => has(f, ['verzamelplaats']));

  for (const f of project.floors) {
    const name = `${f.name}: `;
    if (!f.background) add('error', name + 'er is nog geen ondergrond (plattegrond) ingeladen.', f.id);
    if (f.showTitle === false) add('error', name + 'de titel "ONTRUIMINGSPLATTEGROND" staat uit.', f.id);
    else add('ok', name + 'titel aanwezig.', f.id);
    if (f.showLegend === false) add('error', name + 'de legenda staat uit.', f.id);
    else add('ok', name + 'legenda aanwezig (alleen gebruikte symbolen).', f.id);

    const here = count(f, ['u-bevindt-zich-hier']);
    if (here === 0) add('error', name + 'de markering "U bevindt zich hier" ontbreekt.', f.id);
    else if (here > 1) add('warn', name + `"U bevindt zich hier" staat er ${here} keer op. Gebruik per plattegrond één markering (maak per ophangplek een eigen kopie).`, f.id);
    else add('ok', name + '"U bevindt zich hier" aanwezig.', f.id);

    if (!has(f, ['verzamelplaats'])) {
      add(anyAssembly ? 'warn' : 'error', name + (anyAssembly
        ? 'de verzamelplaats staat niet op deze verdieping (wel op een andere).'
        : 'de verzamelplaats ontbreekt.'), f.id);
    } else add('ok', name + 'verzamelplaats aanwezig.', f.id);

    const routes = f.items.filter((it) => it.type === 'route');
    if (!routes.length) add('error', name + 'er is geen vluchtroute getekend.', f.id);
    else add('ok', name + `${routes.length} vluchtroute(s) getekend.`, f.id);

    if (!has(f, [...EXITS, 'vluchttrap-omhoog', 'vluchttrap-omlaag', 'vluchthelling'])) {
      add('error', name + 'er staat geen (nood)uitgang of vluchttrap op de tekening.', f.id);
    }
    if (!has(f, FIRE)) add('warn', name + 'er staan geen blusmiddelen (brandblusser, haspel of blusdeken) op.', f.id);
    if (!has(f, ['handbrandmelder'])) add('warn', name + 'er staat geen handbrandmelder op. Controleer of dat klopt.', f.id);

    // Onderdelen buiten het tekenvlak
    const L = computeLayout(project.template, f);
    const view = makeView(f, L.frame);
    const outside = f.items.filter((it) => {
      const pts = it.type === 'route' ? it.points : [[it.x, it.y]];
      return pts.some(([x, y]) => {
        const [px, py] = view.toPage(x, y);
        return px < L.frame.x || py < L.frame.y || px > L.frame.x + L.frame.w || py > L.frame.y + L.frame.h;
      });
    }).length;
    if (outside) add('warn', name + `${outside} onderdeel/onderdelen vallen (deels) buiten het tekenvlak en worden afgesneden.`, f.id);

    const unknown = f.items.filter((it) => it.type === 'symbol' && !project.symbols[it.symbolId]).length;
    if (unknown) add('error', name + `${unknown} symbool/symbolen zijn onbekend en worden als vraagteken getoond.`, f.id);
  }
  return out;
}
