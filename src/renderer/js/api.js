// Koppeling met het besturingssysteem. In Electron via window.desktop
// (preload). In een gewone browser (latere webversie) een eenvoudige
// vervanging met localStorage en downloads, zonder bestandsvergrendeling.

function browserApi() {
  const ls = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  };
  const pick = (accept) => new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept;
    i.onchange = async () => {
      const f = i.files[0];
      if (!f) return resolve(null);
      const buf = new Uint8Array(await f.arrayBuffer());
      let bin = '';
      for (let k = 0; k < buf.length; k += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(k, k + 0x8000));
      resolve({ name: f.name, ext: f.name.split('.').pop().toLowerCase(), base64: btoa(bin), text: new TextDecoder().decode(buf) });
    };
    i.click();
  });
  const download = (name, blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  let lastPicked = null;
  return {
    browser: true,
    appInfo: async () => ({ version: 'web', user: 'gebruiker', computer: 'browser', pendingFile: null }),
    confirmClose: async () => {},
    readSettings: async () => ls.get('ontruiming.settings', { version: 1, template: null, recent: [] }),
    writeSettings: async (v) => ls.set('ontruiming.settings', v),
    readSymbols: async () => ls.get('ontruiming.symbols', { version: 1, symbols: [] }),
    writeSymbols: async (v) => ls.set('ontruiming.symbols', v),
    openProjectDialog: async () => { lastPicked = await pick('.ontruiming'); return lastPicked ? lastPicked.name : null; },
    saveProjectDialog: async (name) => (name || 'project') + '.ontruiming',
    openProject: async () => (lastPicked ? { status: 'ok', text: lastPicked.text, file: lastPicked.name } : { status: 'error', message: 'Geen bestand' }),
    saveProject: async (file, text) => { download(file.split(/[\\/]/).pop(), new Blob([text], { type: 'application/json' })); return { status: 'ok' }; },
    closeProject: async () => true,
    lockInfo: async () => null,
    recentProjects: async () => [],
    pickFile: async (kind) => pick({ background: '.pdf,image/*', symbol: '.svg,image/png,image/jpeg', logo: '.svg,image/png,image/jpeg' }[kind] || '*/*'),
    exportPdf: async (html) => {
      const w = window.open('', '_blank');
      w.document.write(html); w.document.close();
      setTimeout(() => w.print(), 500);
      return { status: 'ok' };
    },
    on: () => {},
  };
}

export const api = window.desktop || browserApi();
