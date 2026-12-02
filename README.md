# Ontruimingsplattegrond

Windows-programma (Electron) om snel ontruimingsplattegronden te maken volgens NEN 1414, met symbolen in de stijl van NEN-EN-ISO 7010.

## Installeren
Download de nieuwste `Ontruimingsplattegrond-Setup-x.y.z.exe` (tabblad **Actions** → laatste geslaagde build → *Artifacts*, of bij **Releases**) en voer hem uit. Een nieuwe versie installeren vervangt alleen het programma:

- projecten staan op de NAS (`.ontruiming`-bestanden) en blijven onaangeroerd;
- je eigen symbolen en instellingen staan op de pc in `%APPDATA%\Ontruimingsplattegrond` (`symbolen.json`, `instellingen.json`) en blijven behouden, ook bij verwijderen;
- nieuwere versies openen altijd oudere projectbestanden (zie `migrateProject` in `src/renderer/js/model.js`).

## Werken met het programma
1. **Ondergrond inladen**: PDF of foto. In het venster *Ondergrond opschonen* sleep je de vier hoekpunten naar de hoeken van de tekening (of klik *Automatisch zoeken*), draai je per 90°, zet je een scheve tekening recht met de schuifregelaar *Rechtzetten* of de knop *Automatisch rechtzetten*, en kies je *Zwart-wit* met gevoeligheid en vlekjesfilter.
2. **Draaien**: knoppen ⟲/⟳ of de schuifregelaar rechts (vrije hoek). Symbolen en teksten blijven rechtop.
3. **Symbolen**: sleep ze vanuit de linker zijbalk op de tekening, of klik een symbool en klik op de tekening (Shift+klik = meerdere). Verplaatsen door slepen, schalen met het hoekje, Ctrl+D dupliceren, Ctrl+slepen kopie, Delete verwijderen. Eigen symbolen (SVG/PNG) toevoegen onderaan de lijst.
4. **Vluchtroute**: knop *Vluchtroute* (R), klik punt voor punt naar de uitgang, dubbelklik of Enter om af te ronden. Met *Rechte lijnen* aan gaat alles horizontaal/verticaal (Shift = vrij). Met *Routes rechttrekken* (of *Rechttrekken* bij een geselecteerde route) maak je scheef getekende routes in één keer recht. Groene pijlen komen er automatisch op vaste afstanden in.
   - **Gum** (G): veeg teksten of details uit de ondergrond weg, of sleep met *Rechthoek wissen* een vak wit. Ctrl+Z maakt het ongedaan.
5. **Sjabloon**: bedrijfsnaam, logo, contactgegevens, papierformaat, instructietekst.
6. **Controleren** en **PDF exporteren**.
7. **Automatisch plan** (voorstel): het programma zoekt openingen in de buitenmuur als mogelijke uitgangen. Met een API-sleutel van Anthropic (Instellingen ⚙) kan het ook met AI uitgangen, nooduitgangen en trappen herkennen (internet nodig). Je keurt de voorstellen goed of verschuift ze, en het programma berekent vanuit elke ruimte de kortste route naar de dichtstbijzijnde uitgang. Alles blijft daarna los bewerkbaar; Ctrl+Z draait het hele voorstel in één keer terug.

Ongedaan maken: Ctrl+Z, opnieuw: Ctrl+Y.

## Vergrendeling
Wie een project opent, maakt er een `.lock`-bestand naast (wie, welke pc, sinds wanneer). Een collega krijgt dan de keuze om alleen-lezen te openen. Het programma ververst de vergrendeling elke minuut; na 10 minuten zonder teken van leven geldt hij als verlaten en kan een ander het project overnemen. Bij opslaan maakt het programma een reservekopie `project.ontruiming.bak`.

## Ontwikkelen
```
npm install
npm start        # programma starten
npm test         # tests
npm run dist     # Windows-installer bouwen (op Windows)
```
Elke push naar `main` bouwt via GitHub Actions automatisch een Windows-installer. Een tag `v0.2.0` maakt er een release van.

De symbolen zijn zelf getekend in ISO 7010-stijl; controleer ze bij twijfel tegen de officiële norm. PDF-ondersteuning: [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0).
