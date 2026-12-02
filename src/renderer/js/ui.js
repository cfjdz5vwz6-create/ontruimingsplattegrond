// Kleine hulpfuncties voor dialoogvensters en meldingen.
// (Electron ondersteunt window.prompt niet, daarom eigen dialogen.)

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}

/**
 * Toont een modaal venster.
 * buttons: [{label, value, primary, danger}]  -> belooft de value van de gekozen knop.
 */
export function modal({ title, body, buttons = [{ label: 'OK', value: true, primary: true }], wide = false, onOpen, dismissValue = null }) {
  return new Promise((resolve) => {
    const back = el('div', { class: 'modal-back' });
    const box = el('div', { class: 'modal' + (wide ? ' wide' : '') });
    const close = (v) => {
      back.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(dismissValue); }
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
        const p = buttons.find((b) => b.primary);
        if (p) {
          e.preventDefault(); e.stopPropagation();
          const v = typeof p.value === 'function' ? p.value() : p.value;
          if (v !== undefined) close(v);
        }
      }
    };
    box.append(el('h2', {}, title || ''));
    const content = el('div', { class: 'modal-body' });
    if (typeof body === 'string') content.innerHTML = body; else if (body) content.append(body);
    box.append(content);
    const bar = el('div', { class: 'modal-buttons' });
    for (const b of buttons) {
      bar.append(el('button', {
        class: (b.primary ? 'primary' : '') + (b.danger ? ' danger' : ''),
        onclick: () => {
          const v = typeof b.value === 'function' ? b.value() : b.value;
          if (v === undefined) return; // validatie mislukt: open laten
          close(v);
        },
      }, b.label));
    }
    box.append(bar);
    back.append(box);
    document.body.append(back);
    document.addEventListener('keydown', onKey, true);
    if (onOpen) onOpen(box, close);
    const focus = box.querySelector('input, textarea, select') || box.querySelector('button.primary');
    if (focus) setTimeout(() => focus.focus(), 30);
  });
}

export function alertBox(title, message) {
  return modal({ title, body: el('p', {}, message) });
}

export function confirmBox(title, message, yes = 'Ja', no = 'Annuleren', danger = false) {
  return modal({ title, body: el('p', {}, message), buttons: [{ label: no, value: false }, { label: yes, value: true, primary: true, danger }], dismissValue: false });
}

export function promptBox(title, label, value = '', { multiline = false } = {}) {
  const input = multiline ? el('textarea', { rows: 4 }) : el('input', { type: 'text' });
  input.value = value;
  const body = el('label', { class: 'field' }, el('span', {}, label), input);
  return modal({
    title, body,
    buttons: [{ label: 'Annuleren', value: null }, { label: 'OK', value: () => input.value, primary: true }],
  });
}

let toastTimer = null;
export function toast(message, kind = 'info') {
  let t = document.getElementById('toast');
  if (!t) { t = el('div', { id: 'toast' }); document.body.append(t); }
  t.textContent = message;
  t.className = 'show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, kind === 'error' ? 6000 : 2800);
}

export function fileToDataUrl(ext, base64) {
  const mime = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
    svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff', pdf: 'application/pdf',
  }[ext] || 'application/octet-stream';
  return `data:${mime};base64,${base64}`;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Afbeelding kan niet worden geladen.'));
    img.src = src;
  });
}
