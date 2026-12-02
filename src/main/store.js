'use strict';
// Lokale opslag per pc (in de gebruikersmap op de C-schijf, bijv.
// C:\Users\<naam>\AppData\Roaming\Ontruimingsplattegrond). Deze map blijft
// bestaan bij het installeren van een nieuwe versie.

const fs = require('fs');
const path = require('path');

function atomicWrite(file, data) {
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, data);
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    // Sommige netwerkshares staan vervangen via rename niet toe.
    fs.copyFileSync(tmp, file);
    fs.unlinkSync(tmp);
  }
}

class JsonStore {
  constructor(file, defaults) {
    this.file = file;
    this.defaults = defaults;
  }
  read() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      return JSON.parse(JSON.stringify(this.defaults));
    }
  }
  write(value) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    // Bewaar de vorige versie als reservekopie.
    if (fs.existsSync(this.file)) {
      try { fs.copyFileSync(this.file, this.file + '.bak'); } catch (e) { /* ok */ }
    }
    atomicWrite(this.file, JSON.stringify(value, null, 1));
  }
}

function createStores(userDataDir) {
  return {
    settings: new JsonStore(path.join(userDataDir, 'instellingen.json'), {
      version: 1,
      userName: '',
      lastFolder: '',
      template: null,
      recent: [],
      ai: { apiKey: '' },
    }),
    symbols: new JsonStore(path.join(userDataDir, 'symbolen.json'), {
      version: 1,
      symbols: [],
    }),
  };
}

module.exports = { createStores, atomicWrite, JsonStore };
