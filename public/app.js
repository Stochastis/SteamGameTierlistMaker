'use strict';

// ===== Constants =====
const STORAGE_KEY = 'game-tierlist:v1';
const STEAMID_KEY = 'game-tierlist:steamId';
const VIEW_KEY = 'game-tierlist:view';
const DEFAULT_TIERS = [
  ['S', '#ff7f7f'], ['A', '#ffbf7f'], ['B', '#ffdf7f'],
  ['C', '#ffff7f'], ['D', '#bfff7f'], ['F', '#7fbfff'],
];
const EXTRA_COLORS = ['#ff7fff', '#bf7fff', '#7fffff', '#cfcfcf'];
const steamImg = (appid) => `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`;

// ===== Helpers =====
const $ = (sel) => document.querySelector(sel);

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

// Plain-text editing where supported (older browsers fall back to normal editing).
function makeEditable(elm) {
  try { elm.contentEditable = 'plaintext-only'; } catch { elm.contentEditable = 'true'; }
  if (elm.contentEditable !== 'plaintext-only') elm.contentEditable = 'true';
}

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);

function textColorFor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111' : '#fff';
}

function formatPlaytime(min) {
  if (!min) return 'never played';
  if (min < 60) return `${min} min played`;
  const h = min / 60;
  return `${h < 10 ? h.toFixed(1) : Math.round(h).toLocaleString()} h played`;
}

function safeFilename(s) {
  return String(s).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '').trim().slice(0, 80) || 'tier-list';
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function toast(message, { error = false, action, onAction, ms = 5000 } = {}) {
  const t = el('div', { class: 'toast' + (error ? ' error' : ''), role: error ? 'alert' : 'status' }, el('span', { textContent: message }));
  if (action) {
    t.append(el('button', { type: 'button', textContent: action, onclick: () => { t.remove(); onAction(); } }));
  }
  $('#toasts').append(t);
  setTimeout(() => t.remove(), action ? Math.max(ms, 8000) : ms);
}

// ===== State =====
function newState() {
  return {
    version: 1,
    title: 'My Game Tier List',
    tiers: DEFAULT_TIERS.map(([name, color]) => ({ id: uid(), name, color, items: [] })),
    pool: [],
    items: {},
  };
}

// Validates and cleans a saved or imported tier list, so a bad file can't break the page.
function sanitizeState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tiers) || !raw.items || typeof raw.items !== 'object') {
    throw new Error('This file is not a tier list exported from this app.');
  }
  const items = {};
  for (const [id, it] of Object.entries(raw.items)) {
    if (id === '__proto__' || !it || typeof it.name !== 'string') continue;
    const clean = { id, name: it.name.slice(0, 200), added: Number(it.added) || 0 };
    if (Number.isInteger(it.appid) && it.appid > 0) {
      clean.appid = it.appid;
      clean.playtime = Math.max(0, Math.floor(Number(it.playtime) || 0));
    }
    if (typeof it.img === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(it.img)) {
      clean.img = it.img;
      if (it.contain) clean.contain = true;
    }
    items[id] = clean;
  }
  const used = new Set();
  const take = (ids) => (Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && items[id] && !used.has(id) && used.add(id));
  const tiers = raw.tiers.slice(0, 50).map((t) => ({
    id: uid(),
    name: String(t?.name ?? '').slice(0, 60),
    color: /^#[0-9a-f]{6}$/i.test(t?.color) ? t.color : '#cfcfcf',
    items: take(t?.items),
  }));
  if (!tiers.length) tiers.push({ id: uid(), name: 'S', color: DEFAULT_TIERS[0][1], items: [] });
  const pool = take(raw.pool);
  for (const id of Object.keys(items)) if (!used.has(id)) pool.push(id);
  return { version: 1, title: String(raw.title ?? 'My Game Tier List').slice(0, 100), tiers, pool, items };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return sanitizeState(JSON.parse(raw));
  } catch (e) {
    console.error('Could not load the saved tier list:', e);
  }
  return newState();
}

let state = loadState();
let saveWarned = false;

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    saveWarned = false;
  } catch {
    if (!saveWarned) {
      toast('Browser storage is full, so recent changes may not be kept. Export JSON to keep a copy, or remove some custom images.', { error: true, ms: 10000 });
      saveWarned = true;
    }
  }
}

// Runs a change with an "Undo" button on the toast.
function withUndo(message, change) {
  const snapshot = JSON.stringify(state);
  change();
  save();
  render();
  toast(message, {
    action: 'Undo',
    onAction: () => { state = JSON.parse(snapshot); save(); render(); },
  });
}

// ===== Rendering =====
function tileTitle(item) {
  if (item.appid) return `${item.name}\n${formatPlaytime(item.playtime)}`;
  return `${item.name}\nDouble-click to edit`;
}

function renderTile(item) {
  const tile = el('div', { class: 'tile', draggable: true, dataset: { id: item.id }, title: tileTitle(item) });
  const src = item.img || (item.appid ? steamImg(item.appid) : null);
  const showText = () => {
    tile.classList.add('text');
    tile.prepend(el('span', { class: 'tile-text', textContent: item.name }));
  };
  if (src) {
    if (item.contain) tile.classList.add('contain');
    const img = el('img', { src, alt: item.name, loading: 'lazy', draggable: false });
    img.addEventListener('error', () => { img.remove(); showText(); }, { once: true });
    tile.append(img);
  } else {
    showText();
  }
  tile.append(el('span', { class: 'tile-name', textContent: item.name }));
  tile.append(el('button', {
    type: 'button', class: 'tile-del', title: 'Remove this game', textContent: '×', draggable: false,
    onclick: (e) => { e.stopPropagation(); removeItem(item.id); },
  }));
  if (!item.appid) tile.addEventListener('dblclick', () => openGameDialog(item));
  return tile;
}

function renderTier(tier, index) {
  const label = el('div', { class: 'tier-label' });
  label.style.background = tier.color;
  label.style.color = textColorFor(tier.color);
  const name = el('div', {
    class: 'tier-name', spellcheck: false, textContent: tier.name,
    title: 'Click to rename',
  });
  makeEditable(name);
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } });
  name.addEventListener('blur', () => {
    const v = name.textContent.trim().slice(0, 60);
    if (v !== tier.name) { tier.name = v; save(); }
    name.textContent = v;
  });
  label.append(name);

  const zone = el('div', { class: 'zone tier-items', dataset: { tier: tier.id } },
    ...tier.items.map((id) => renderTile(state.items[id])));

  const color = el('input', { type: 'color', value: tier.color, title: 'Tier color' });
  color.addEventListener('input', () => {
    tier.color = color.value;
    label.style.background = tier.color;
    label.style.color = textColorFor(tier.color);
  });
  color.addEventListener('change', save);

  const controls = el('div', { class: 'tier-controls' },
    el('button', { type: 'button', textContent: '▲', title: 'Move tier up', disabled: index === 0, onclick: () => moveTier(index, -1) }),
    color,
    el('button', { type: 'button', textContent: '▼', title: 'Move tier down', disabled: index === state.tiers.length - 1, onclick: () => moveTier(index, 1) }),
    el('button', { type: 'button', textContent: '✕', title: 'Delete tier', onclick: () => deleteTier(index) }),
  );

  return el('div', { class: 'tier' }, label, zone, controls);
}

function renderPool() {
  const q = $('#pool-search').value.trim().toLowerCase();
  const minPlay = Number($('#pool-playtime').value);
  const sort = $('#pool-sort').value;
  const items = state.pool.map((id) => state.items[id]);
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  if (sort === 'name') items.sort((a, b) => collator.compare(a.name, b.name));
  else if (sort === 'playtime') items.sort((a, b) => (b.playtime ?? -1) - (a.playtime ?? -1) || collator.compare(a.name, b.name));
  else if (sort === 'added') items.sort((a, b) => b.added - a.added || collator.compare(a.name, b.name));

  let shown = 0;
  const tiles = items.map((it) => {
    const t = renderTile(it);
    const visible = (!q || it.name.toLowerCase().includes(q)) && (!it.appid || it.playtime >= minPlay);
    if (visible) shown++; else t.hidden = true;
    return t;
  });
  const zone = $('#pool-items');
  zone.replaceChildren(...tiles);
  zone.classList.toggle('filtered', items.length > 0 && shown < items.length);
  $('#pool-count').textContent = items.length
    ? (shown < items.length ? `(${shown} of ${items.length} shown)` : `(${items.length})`)
    : '';
}

function render() {
  const title = $('#title');
  if (document.activeElement !== title) title.textContent = state.title;
  document.title = state.title || 'Game Tier List';
  $('#tiers').replaceChildren(...state.tiers.map(renderTier));
  renderPool();
}

// ===== Tier & item actions =====
function moveTier(index, dir) {
  const j = index + dir;
  if (j < 0 || j >= state.tiers.length) return;
  [state.tiers[index], state.tiers[j]] = [state.tiers[j], state.tiers[index]];
  save();
  render();
}

function deleteTier(index) {
  if (state.tiers.length <= 1) { toast('A tier list needs at least one tier.'); return; }
  const tier = state.tiers[index];
  withUndo(`Deleted tier "${tier.name || '(unnamed)'}"${tier.items.length ? `; its ${tier.items.length} game(s) moved to Unranked` : ''}.`, () => {
    state.pool.push(...tier.items);
    state.tiers.splice(index, 1);
  });
}

function addTier() {
  const used = new Set(state.tiers.map((t) => t.color));
  const color = [...DEFAULT_TIERS.map((t) => t[1]), ...EXTRA_COLORS].find((c) => !used.has(c)) || '#cfcfcf';
  state.tiers.push({ id: uid(), name: 'New', color, items: [] });
  save();
  render();
  const names = document.querySelectorAll('.tier-name');
  const last = names[names.length - 1];
  last.focus();
  document.getSelection().selectAllChildren(last);
}

function removeItem(id) {
  const item = state.items[id];
  if (!item) return;
  withUndo(`Removed "${item.name}".${item.appid ? ' It will come back if you import your Steam library again.' : ''}`, () => {
    for (const t of state.tiers) t.items = t.items.filter((x) => x !== id);
    state.pool = state.pool.filter((x) => x !== id);
    delete state.items[id];
  });
}

// ===== Drag and drop =====
let drag = null; // { id, el }

function endDrag() {
  document.body.classList.remove('is-dragging');
  $('#trash').classList.remove('over');
  drag?.el.classList.remove('dragging');
  drag = null;
}

function insertionPoint(zone, x, y) {
  for (const t of zone.children) {
    if (!t.classList.contains('tile') || t === drag.el || t.hidden) continue;
    const r = t.getBoundingClientRect();
    if (y < r.top) return t;
    if (y <= r.bottom && x < r.left + r.width / 2) return t;
  }
  return null;
}

// Reads the order of tiles on screen back into the state after a drop.
function commitFromDom() {
  const byId = new Map(state.tiers.map((t) => [t.id, t]));
  document.querySelectorAll('#tiers .tier-items').forEach((z) => {
    const t = byId.get(z.dataset.tier);
    if (t) t.items = [...z.querySelectorAll('.tile')].map((x) => x.dataset.id);
  });
  state.pool = [...$('#pool-items').querySelectorAll('.tile')].map((x) => x.dataset.id);
  save();
  render();
}

document.addEventListener('dragstart', (e) => {
  const tile = e.target.closest?.('.tile');
  if (!tile || !tile.dataset.id) return;
  drag = { id: tile.dataset.id, el: tile };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', tile.dataset.id);
  const current = drag;
  requestAnimationFrame(() => {
    if (drag !== current) return; // drag already ended
    tile.classList.add('dragging');
    document.body.classList.add('is-dragging');
  });
});

document.addEventListener('dragover', (e) => {
  if (!drag) {
    // Image files dragged in from the desktop: allow dropping to add a game.
    if (e.dataTransfer.types.includes('Files')) e.preventDefault();
    return;
  }
  const zone = e.target.closest?.('.zone');
  $('#trash').classList.toggle('over', zone?.id === 'trash');
  if (!zone) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (zone.id === 'trash') return;
  if (zone.id === 'pool-items') {
    if (drag.el.parentElement !== zone) zone.prepend(drag.el);
    return;
  }
  const before = insertionPoint(zone, e.clientX, e.clientY);
  if (before === null) {
    if (zone.lastElementChild !== drag.el) zone.append(drag.el);
  } else if (before !== drag.el && before.previousElementSibling !== drag.el) {
    zone.insertBefore(drag.el, before);
  }
});

document.addEventListener('drop', (e) => {
  if (!drag) {
    const file = [...(e.dataTransfer.files || [])].find((f) => f.type.startsWith('image/'));
    if (file) {
      e.preventDefault();
      if (!$('#game-dialog').open) openGameDialog(null);
      setDialogImage(file, true);
    }
    return;
  }
  const zone = e.target.closest?.('.zone');
  if (!zone) return;
  e.preventDefault();
  // Clean up here: re-rendering removes the dragged tile, so "dragend" may never reach the page.
  const id = drag.id;
  endDrag();
  if (zone.id === 'trash') {
    render();
    removeItem(id);
  } else {
    commitFromDom();
  }
});

document.addEventListener('dragend', () => {
  if (!drag) return; // already handled by "drop"
  endDrag();
  render(); // drag was cancelled: put everything back
});

// ===== Steam import =====
const steamDialog = $('#steam-dialog');
const steamKey = $('#steam-key');

function showError(elm, msg) {
  elm.textContent = msg || '';
  elm.hidden = !msg;
}

$('#btn-steam').addEventListener('click', () => {
  const remembered = localStorage.getItem(STEAMID_KEY);
  $('#steam-id').value = remembered || '';
  $('#remember-id').checked = !!remembered;
  steamKey.value = '';
  showError($('#steam-error'), '');
  steamDialog.showModal();
  (remembered ? steamKey : $('#steam-id')).focus();
});

steamDialog.addEventListener('close', () => { steamKey.value = ''; });

$('#steam-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const steamId = $('#steam-id').value.trim();
  const submit = $('#steam-submit');
  const errBox = $('#steam-error');
  if (!/^[A-Fa-f0-9]{32}$/.test(steamKey.value.trim())) {
    showError(errBox, 'A Steam API key is 32 characters of 0–9 and A–F. Copy it again from the Steam page.');
    return;
  }
  showError(errBox, '');
  submit.disabled = true;
  submit.textContent = 'Importing…';
  try {
    const res = await fetch('/api/steam/games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: steamKey.value.trim(), steamId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Import failed (HTTP ${res.status}).`);

    steamKey.value = '';
    if ($('#remember-id').checked) localStorage.setItem(STEAMID_KEY, steamId);
    else localStorage.removeItem(STEAMID_KEY);

    let added = 0;
    const now = Date.now();
    for (const g of data.games) {
      const id = 's' + g.appid;
      const existing = state.items[id];
      if (existing) {
        existing.name = g.name;
        existing.playtime = g.playtime;
      } else {
        state.items[id] = { id, name: g.name, appid: g.appid, playtime: g.playtime, added: now };
        state.pool.push(id);
        added++;
      }
    }
    save();
    render();
    steamDialog.close();
    const already = data.games.length - added;
    toast(`Imported ${data.games.length} games: ${added} new${already ? `, ${already} already in your list (playtime updated)` : ''}.`);
  } catch (err) {
    showError(errBox, err.message === 'Failed to fetch'
      ? 'Couldn\'t reach the local server. Is "node server.js" still running?'
      : err.message);
  } finally {
    submit.disabled = false;
    submit.textContent = 'Import';
  }
});

// ===== Custom (non-Steam) games =====
const gameDialog = $('#game-dialog');
let editing = null;      // item being edited, or null when adding
let dialogImage = null;  // data URL of the chosen image, or null

function updatePreview() {
  const p = $('#game-preview');
  p.replaceChildren();
  p.classList.toggle('contain', $('#game-contain').checked);
  if (dialogImage) {
    p.classList.remove('text');
    p.append(el('img', { src: dialogImage, alt: '' }));
  } else {
    p.classList.add('text');
    p.append(el('span', { class: 'tile-text', textContent: $('#game-name').value.trim() || 'No image' }));
  }
  $('#game-clear-img').disabled = !dialogImage;
}

function openGameDialog(item) {
  editing = item;
  dialogImage = item?.img || null;
  $('#game-dialog-title').textContent = item ? 'Edit game' : 'Add a game';
  $('#game-name').value = item?.name || '';
  $('#game-contain').checked = !!item?.contain;
  $('#game-save-another').hidden = !!item;
  $('#game-file').value = '';
  showError($('#game-error'), '');
  updatePreview();
  if (!gameDialog.open) gameDialog.showModal();
  $('#game-name').focus();
}

// Shrinks the image so lots of them fit in browser storage.
async function imageToDataUrl(file) {
  if (file.size > 30 * 1024 * 1024) throw new Error('That image is too large (over 30 MB).');
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('That file isn\'t an image this browser can read.'); }
  const scale = Math.min(1, 460 / bmp.width, 430 / bmp.height);
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const c = el('canvas', { width: w, height: h });
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#11131a';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  const aspect = bmp.width / bmp.height;
  bmp.close();
  return { url: c.toDataURL('image/jpeg', 0.86), aspect };
}

async function setDialogImage(file, useFileName = false) {
  try {
    const { url, aspect } = await imageToDataUrl(file);
    dialogImage = url;
    // Box art and other tall images look better uncropped.
    $('#game-contain').checked = aspect < 1.6;
    if (useFileName && !$('#game-name').value.trim() && file.name && !/^image\.\w+$/i.test(file.name)) {
      $('#game-name').value = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
    }
    showError($('#game-error'), '');
    updatePreview();
  } catch (err) {
    showError($('#game-error'), err.message);
  }
}

$('#btn-add').addEventListener('click', () => openGameDialog(null));
$('#game-file').addEventListener('change', (e) => { if (e.target.files[0]) setDialogImage(e.target.files[0], true); });
$('#game-clear-img').addEventListener('click', () => { dialogImage = null; $('#game-file').value = ''; updatePreview(); });
$('#game-contain').addEventListener('change', updatePreview);
$('#game-name').addEventListener('input', () => { if (!dialogImage) updatePreview(); });

gameDialog.addEventListener('dragover', () => gameDialog.classList.add('drop-over'));
gameDialog.addEventListener('dragleave', (e) => { if (e.target === gameDialog) gameDialog.classList.remove('drop-over'); });
gameDialog.addEventListener('drop', () => gameDialog.classList.remove('drop-over'));

$('#game-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#game-name').value.trim();
  if (!name) return;
  const another = e.submitter?.value === 'another';
  const fields = { name, contain: dialogImage && $('#game-contain').checked ? true : undefined };
  if (dialogImage) fields.img = dialogImage;
  if (editing) {
    const it = state.items[editing.id];
    if (it) {
      delete it.img; delete it.contain;
      Object.assign(it, JSON.parse(JSON.stringify(fields)));
    }
  } else {
    const id = 'c' + uid();
    state.items[id] = JSON.parse(JSON.stringify({ id, added: Date.now(), ...fields }));
    state.pool.push(id);
  }
  save();
  render();
  if (another) {
    toast(`Added "${name}".`, { ms: 2500 });
    openGameDialog(null);
  } else {
    gameDialog.close();
  }
});

// Paste an image anywhere: adds it to the open "Add game" box, or opens one.
document.addEventListener('paste', (e) => {
  if (steamDialog.open) return;
  const file = [...(e.clipboardData?.items || [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile();
  if (!file) return;
  e.preventDefault();
  if (!gameDialog.open) openGameDialog(null);
  setDialogImage(file);
});

document.querySelectorAll('dialog [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

// ===== Export / import JSON =====
$('#btn-json').addEventListener('click', () => {
  const data = JSON.stringify({ app: 'game-tierlist', exported: new Date().toISOString(), ...state });
  download(new Blob([data], { type: 'application/json' }), `${safeFilename(state.title)}.json`);
});

$('#file-json').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const next = sanitizeState(JSON.parse(await file.text()));
    withUndo(`Loaded "${next.title}" (${Object.keys(next.items).length} games).`, () => { state = next; });
  } catch (err) {
    toast(`Couldn't load that file: ${err instanceof SyntaxError ? 'it isn\'t valid JSON.' : err.message}`, { error: true });
  }
});

// ===== Export PNG =====
function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 15000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = src;
  });
}

function wrapLines(ctx, text, maxW, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  const pushWordPieces = (word) => {
    // Break a single word that is too long for one line.
    let piece = '';
    for (const ch of word) {
      if (ctx.measureText(piece + ch).width > maxW && piece) { lines.push(piece); piece = ''; }
      piece += ch;
    }
    return piece;
  };
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxW) { line = test; continue; }
    if (line) lines.push(line);
    line = ctx.measureText(w).width > maxW ? pushWordPieces(w) : w;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
    lines[maxLines - 1] = last + '…';
  }
  return lines;
}

function drawCenteredText(ctx, text, x, y, w, h, font, color, maxLines) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lineH = parseInt(font.match(/(\d+)px/)[1], 10) * 1.2;
  const lines = wrapLines(ctx, text, w - 12, maxLines);
  const startY = y + h / 2 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((ln, i) => ctx.fillText(ln, x + w / 2, startY + i * lineH));
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

async function exportPng() {
  const btn = $('#btn-png');
  const ranked = state.tiers.flatMap((t) => t.items);
  if (!ranked.length) { toast('Drag some games into the tiers first. Only ranked games go in the image.'); return; }
  btn.disabled = true;
  btn.textContent = 'Rendering…';
  try {
    const TW = 184, TH = 86, GAP = 4, LABEL = 140, TITLE_H = 70, FOOT = 6;
    const maxItems = Math.max(...state.tiers.map((t) => t.items.length));
    const cols = Math.min(10, Math.max(5, maxItems));
    const W = LABEL + GAP + cols * (TW + GAP) + GAP;
    const rowH = (t) => Math.max(1, Math.ceil(t.items.length / cols)) * (TH + GAP) + GAP;
    const H = TITLE_H + state.tiers.reduce((s, t) => s + rowH(t) + GAP, 0) + FOOT;

    const images = new Map();
    await Promise.all(ranked.map(async (id) => {
      const it = state.items[id];
      const src = it.img || (it.appid ? steamImg(it.appid) : null);
      images.set(id, src ? await loadImage(src) : null);
    }));

    const scale = 2; // sharper image
    const canvas = el('canvas', { width: W * scale, height: H * scale });
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#14161b';
    ctx.fillRect(0, 0, W, H);
    drawCenteredText(ctx, state.title || 'Tier List', 0, 0, W, TITLE_H, 'bold 30px system-ui, "Segoe UI", sans-serif', '#e8eaf0', 1);

    let y = TITLE_H;
    for (const tier of state.tiers) {
      const h = rowH(tier);
      ctx.fillStyle = '#1d2027';
      ctx.fillRect(GAP, y, W - GAP * 2, h);
      ctx.fillStyle = tier.color;
      ctx.fillRect(GAP, y, LABEL - GAP, h);
      drawCenteredText(ctx, tier.name, GAP, y, LABEL - GAP, h, 'bold 24px system-ui, "Segoe UI", sans-serif', textColorFor(tier.color), Math.max(2, Math.floor(h / 30)));

      tier.items.forEach((id, i) => {
        const it = state.items[id];
        const x = LABEL + GAP + (i % cols) * (TW + GAP);
        const ty = y + GAP + Math.floor(i / cols) * (TH + GAP);
        const img = images.get(id);
        ctx.save();
        roundRect(ctx, x, ty, TW, TH, 4);
        ctx.clip();
        if (img) {
          ctx.fillStyle = '#11131a';
          ctx.fillRect(x, ty, TW, TH);
          const fit = it.contain ? Math.min : Math.max;
          const s = fit(TW / img.naturalWidth, TH / img.naturalHeight);
          const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
          ctx.drawImage(img, x + (TW - dw) / 2, ty + (TH - dh) / 2, dw, dh);
        } else {
          const g = ctx.createLinearGradient(x, ty, x + TW, ty + TH);
          g.addColorStop(0, '#3b4252');
          g.addColorStop(1, '#272b35');
          ctx.fillStyle = g;
          ctx.fillRect(x, ty, TW, TH);
          drawCenteredText(ctx, it.name, x, ty, TW, TH, '600 15px system-ui, "Segoe UI", sans-serif', '#e8eaf0', 3);
        }
        ctx.restore();
      });
      y += h + GAP;
    }

    const blob = await new Promise((resolve, reject) => {
      try { canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The browser couldn\'t create the image.'))), 'image/png'); }
      catch (e) { reject(e); }
    });
    download(blob, `${safeFilename(state.title)}.png`);
  } catch (err) {
    console.error(err);
    toast(`Couldn't export the image: ${err.message}`, { error: true });
  } finally {
    btn.disabled = false;
    btn.textContent = 'Export PNG';
  }
}

$('#btn-png').addEventListener('click', exportPng);

// ===== Header actions =====
const title = $('#title');
makeEditable(title);
title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } });
title.addEventListener('blur', () => {
  state.title = title.textContent.trim().slice(0, 100) || 'My Game Tier List';
  title.textContent = state.title;
  document.title = state.title;
  save();
});

$('#btn-add-tier').addEventListener('click', addTier);

$('#btn-reset').addEventListener('click', () => {
  const n = state.tiers.reduce((s, t) => s + t.items.length, 0);
  if (!n) { toast('Nothing is ranked yet.'); return; }
  withUndo(`Moved ${n} game(s) back to Unranked.`, () => {
    for (const t of state.tiers) { state.pool.push(...t.items); t.items = []; }
  });
});

$('#btn-clear').addEventListener('click', () => {
  const n = Object.keys(state.items).length;
  if (!confirm(`Delete all ${n} games and reset the tiers? You can undo this right afterwards, or export JSON first to keep a copy.`)) return;
  withUndo('Cleared the tier list.', () => { state = newState(); });
});

// ===== View options =====
const view = (() => { try { return JSON.parse(localStorage.getItem(VIEW_KEY)) || {}; } catch { return {}; } })();
const sizeInput = $('#tile-size');
const namesInput = $('#show-names');

function applyView() {
  document.documentElement.style.setProperty('--tile-w', `${view.size}px`);
  document.body.classList.toggle('show-names', !!view.names);
}
view.size = Math.min(230, Math.max(92, Number(view.size) || 138));
sizeInput.value = view.size;
namesInput.checked = !!view.names;
sizeInput.addEventListener('input', () => { view.size = Number(sizeInput.value); applyView(); });
sizeInput.addEventListener('change', () => localStorage.setItem(VIEW_KEY, JSON.stringify(view)));
namesInput.addEventListener('change', () => { view.names = namesInput.checked; applyView(); localStorage.setItem(VIEW_KEY, JSON.stringify(view)); });

for (const id of ['#pool-search', '#pool-playtime', '#pool-sort']) {
  $(id).addEventListener('input', renderPool);
}

// Pick up changes made in another tab of this page.
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY && e.newValue) {
    try { state = sanitizeState(JSON.parse(e.newValue)); render(); } catch { /* ignore */ }
  }
});

applyView();
render();
