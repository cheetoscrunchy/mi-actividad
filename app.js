'use strict';

/* ================= Configuración ================= */
const ACTIVITIES = [
  { id: 'flexiones',   name: 'Flexiones',   unit: 'rep', emoji: '💪', quick: [5, 10, 20] },
  { id: 'abdominales', name: 'Abdominales', unit: 'rep', emoji: '🔥', quick: [10, 20, 30] },
  { id: 'sentadillas', name: 'Sentadillas', unit: 'rep', emoji: '🦵', quick: [10, 20, 30] },
  { id: 'dominadas',   name: 'Dominadas',   unit: 'rep', emoji: '🧗', quick: [3, 5, 10] },
  { id: 'correr',      name: 'Correr',      unit: 'km',  emoji: '🏃', quick: [0.5, 1, 5] },
  { id: 'andar',       name: 'Andar',       unit: 'km',  emoji: '🚶', quick: [0.5, 1, 2] },
];
// "Excesos": se registran aparte y no cuentan para la racha
const VICES = [
  { id: 'cheatmeal', name: 'Cheat meals', unit: 'ud', emoji: '🍔', one: 'cheat meal', many: 'cheat meals', quick: [1, 2], cardQuick: [1] },
  { id: 'cervezas',  name: 'Cervezas',    unit: 'ud', emoji: '🍺', one: 'cerveza',    many: 'cervezas',    quick: [1, 2, 5], cardQuick: [1, 2, 5] },
];
const ALL = [...ACTIVITIES, ...VICES];
const ACT = Object.fromEntries(ALL.map(a => [a.id, a]));
const isVice = (id) => ACT[id].unit === 'ud';
const STORAGE_KEY = 'mi-actividad-v1';

/* ================= Almacenamiento ================= */
function loadDb() {
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (d && Array.isArray(d.entries)) {
      if (!Array.isArray(d.weights)) d.weights = [];
      return d;
    }
  } catch (e) { /* datos corruptos o sin acceso */ }
  return { version: 1, entries: [], weights: [] };
}
let db = loadDb();

function saveDb() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    return true;
  } catch (e) {
    toast('⚠️ No se pudo guardar en el teléfono');
    return false;
  }
}

// Pide al navegador que no borre los datos automáticamente
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

/* ================= Utilidades ================= */
const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayStr = () => ymd(new Date());
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const nf = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const longDate = (s) => parseYmd(s).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function fmtAmount(actId, v) {
  const a = ACT[actId];
  if (a.unit === 'km') return `${nf.format(v)} km`;
  if (a.unit === 'ud') return `${nf.format(v)} ${v === 1 ? a.one : a.many}`;
  return `${nf.format(v)} rep.`;
}
const unitShort = (a) => a.unit === 'km' ? ' km' : a.unit === 'rep' ? ' rep.' : '';
const unitLong = (a) => a.unit === 'km' ? 'km' : a.unit === 'rep' ? 'repeticiones' : a.many;
function addedMsg(actId, v) {
  return isVice(actId) ? `+${fmtAmount(actId, v)}` : `+${fmtAmount(actId, v)} de ${ACT[actId].name.toLowerCase()}`;
}

function totalsFor(pred) {
  const t = {};
  for (const e of db.entries) if (pred(e)) t[e.act] = (t[e.act] || 0) + e.amount;
  // redondeo para evitar 0.30000000000000004
  for (const k in t) t[k] = Math.round(t[k] * 100) / 100;
  return t;
}

function streak() {
  const days = new Set(db.entries.filter(e => !isVice(e.act)).map(e => e.date));
  let d = todayStr();
  if (!days.has(d)) d = addDays(d, -1);
  let n = 0;
  while (days.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

/* ================= Estado ================= */
const state = {
  view: 'hoy',
  day: todayStr(),
  calMonth: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(),
  calDay: todayStr(),
  addAct: null,
};
let lastToday = todayStr();

/* ================= Vista: Hoy ================= */
function renderHoy() {
  const d = state.day;
  const isToday = d === todayStr();
  $('#day-label').textContent = isToday ? 'Hoy' : (d === addDays(todayStr(), -1) ? 'Ayer' : cap(parseYmd(d).toLocaleDateString('es-ES', { weekday: 'long' })));
  $('#day-sub').textContent = cap(longDate(d));
  $('#day-next').disabled = isToday;
  $('#day-today').hidden = isToday;

  const s = streak();
  $('#streak').textContent = s > 0 ? `🔥 Racha: ${s} ${s === 1 ? 'día' : 'días'}` : 'Empieza tu racha hoy';

  const t = totalsFor(e => e.date === d);
  $('#cards').innerHTML = '';
  $('#vices').innerHTML = '';
  for (const a of ALL) {
    const vice = isVice(a.id);
    const card = document.createElement('div');
    card.className = vice ? 'card vice' : 'card';
    card.dataset.act = a.id;
    card.style.setProperty('--c', `var(--act-${a.id})`);
    card.innerHTML = `
      <span class="card-top">
        <span class="card-emoji" aria-hidden="true">${a.emoji}</span>
        <button class="card-plus" type="button" aria-label="Añadir otra cantidad de ${a.name}">+</button>
      </span>
      <span class="card-bottom">
        <span class="card-info">
          <span class="card-name">${a.name}</span>
          <span class="card-total" data-total>${nf.format(t[a.id] || 0)}<small>${unitShort(a)}</small></span>
        </span>
        <span class="card-quick"></span>
      </span>`;
    card.querySelector('.card-plus').addEventListener('click', () => openAdd(a.id));
    const q = card.querySelector('.card-quick');
    for (const v of (a.cardQuick || QUICK_ADD)) {
      const qb = document.createElement('button');
      qb.type = 'button';
      qb.className = 'qbtn';
      qb.textContent = `+${v}`;
      qb.setAttribute('aria-label', `Sumar ${fmtAmount(a.id, v)}${vice ? '' : ` de ${a.name}`}`);
      qb.addEventListener('click', () => quickAdd(a.id, v));
      q.append(qb);
    }
    $(vice ? '#vices' : '#cards').append(card);
  }

  const items = db.entries.filter(e => e.date === d).sort((x, y) => y.ts - x.ts);
  const list = $('#day-list');
  list.innerHTML = '';
  $('#day-empty').hidden = items.length > 0;
  for (const e of items) {
    const a = ACT[e.act];
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="dot" style="background:var(--act-${a.id})"></span>
      <span class="entry-name">${a.emoji} ${a.name}</span>
      <span class="entry-amount">${fmtAmount(a.id, e.amount)}</span>`;
    const del = document.createElement('button');
    del.className = 'icon-btn small';
    del.setAttribute('aria-label', `Eliminar ${a.name} ${fmtAmount(a.id, e.amount)}`);
    del.textContent = '✕';
    del.addEventListener('click', () => removeEntry(e.id));
    li.append(del);
    list.append(li);
  }
}

/* ---- Suma rápida desde la tarjeta ---- */
// Toques seguidos (menos de 15 s entre ellos) en la misma actividad y día
// se acumulan en un único registro para no llenar el historial.
const QUICK_ADD = [1, 5, 10];
const MERGE_MS = 15000;
let lastQuick = null; // { id, act, date, time }

function quickAdd(actId, v) {
  const a = ACT[actId];
  const now = Date.now();
  let entry = null;
  if (lastQuick && lastQuick.act === actId && lastQuick.date === state.day && now - lastQuick.time < MERGE_MS) {
    entry = db.entries.find(e => e.id === lastQuick.id) || null;
  }
  let undo;
  if (entry) {
    entry.amount = Math.round((entry.amount + v) * 100) / 100;
    entry.ts = now;
    const target = entry;
    undo = () => {
      target.amount = Math.round((target.amount - v) * 100) / 100;
      if (target.amount <= 0) db.entries = db.entries.filter(e => e !== target);
    };
  } else {
    entry = { id: uid(), date: state.day, act: actId, amount: v, ts: now };
    db.entries.push(entry);
    const target = entry;
    undo = () => { db.entries = db.entries.filter(e => e !== target); };
  }
  if (!saveDb()) return;
  lastQuick = { id: entry.id, act: actId, date: state.day, time: now };
  if (navigator.vibrate) navigator.vibrate(20);
  render();
  const totalEl = document.querySelector(`.card[data-act="${actId}"] [data-total]`);
  if (totalEl) { totalEl.classList.remove('bump'); void totalEl.offsetWidth; totalEl.classList.add('bump'); }
  toast(addedMsg(actId, v), 'Deshacer', () => {
    undo();
    lastQuick = null;
    saveDb();
    render();
  });
}

function removeEntry(id) {
  const idx = db.entries.findIndex(e => e.id === id);
  if (idx < 0) return;
  const [removed] = db.entries.splice(idx, 1);
  saveDb();
  render();
  toast('Registro eliminado', 'Deshacer', () => {
    db.entries.push(removed);
    saveDb();
    render();
  });
}

/* ================= Diálogo añadir ================= */
const dlg = $('#add-dlg');

function openAdd(actId) {
  const a = ACT[actId];
  state.addAct = actId;
  $('#add-title').textContent = `${a.emoji} ${a.name}`;
  $('#add-date').textContent = state.day === todayStr() ? 'Hoy' : cap(longDate(state.day));
  const input = $('#add-input');
  input.value = '';
  input.inputMode = a.unit === 'km' ? 'decimal' : 'numeric';
  $('#add-unit').textContent = unitLong(a);
  $('#add-error').hidden = true;

  const q = $('#quick');
  q.innerHTML = '';
  for (const v of a.quick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = `+${nf.format(v)}`;
    b.addEventListener('click', () => {
      const cur = parseAmount(input.value) || 0;
      input.value = nf.format(Math.round((cur + v) * 100) / 100).replace(/\./g, '');
    });
    q.append(b);
  }
  dlg.showModal();
  setTimeout(() => input.focus(), 50);
}

function parseAmount(str) {
  const s = String(str).trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  return parseFloat(s);
}

$('#add-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const a = ACT[state.addAct];
  let v = parseAmount($('#add-input').value);
  const err = $('#add-error');
  if (!isFinite(v) || v <= 0) { err.textContent = 'Escribe una cantidad mayor que 0.'; err.hidden = false; return; }
  if (a.unit !== 'km' && !Number.isInteger(v)) { err.textContent = 'Debe ser un número entero.'; err.hidden = false; return; }
  if (v > (a.unit === 'km' ? 500 : a.unit === 'ud' ? 100 : 10000)) { err.textContent = 'Esa cantidad parece demasiado alta.'; err.hidden = false; return; }
  v = Math.round(v * 100) / 100;

  db.entries.push({ id: uid(), date: state.day, act: a.id, amount: v, ts: Date.now() });
  if (!saveDb()) return;
  dlg.close();
  if (navigator.vibrate) navigator.vibrate(30);
  render();
  toast(addedMsg(a.id, v));
});
$('#add-cancel').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); }); // toque fuera

/* ================= Vista: Calendario ================= */
function renderLegend() {
  const lg = $('#legend');
  lg.innerHTML = ACTIVITIES.map(a =>
    `<span class="legend-item"><span class="dot" style="background:var(--act-${a.id})"></span>${a.name}</span>`
  ).join('') + VICES.map(a =>
    `<span class="legend-item"><span aria-hidden="true">${a.emoji}</span>${a.name}</span>`
  ).join('');
}

function totalsList(items, totals, showZero) {
  return items.filter(a => showZero || totals[a.id]).map(a =>
    `<li><span class="dot" style="background:var(--act-${a.id})"></span><span>${a.emoji} ${a.name}</span><strong>${fmtAmount(a.id, totals[a.id] || 0)}</strong></li>`
  ).join('');
}

function renderCal() {
  const m = state.calMonth;
  const year = m.getFullYear(), month = m.getMonth();
  $('#m-label').textContent = cap(m.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }));
  const now = new Date();
  $('#m-next').disabled = year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth());

  // actividades por día del mes
  const prefix = `${year}-${pad(month + 1)}-`;
  const byDay = {};
  for (const e of db.entries) {
    if (!e.date.startsWith(prefix)) continue;
    (byDay[e.date] = byDay[e.date] || new Set()).add(e.act);
  }

  const grid = $('#cal-grid');
  grid.innerHTML = '';
  const offset = (new Date(year, month, 1).getDay() + 6) % 7; // lunes primero
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = todayStr();

  for (let i = 0; i < offset; i++) {
    const s = document.createElement('span');
    s.className = 'cal-cell blank';
    grid.append(s);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const ds = prefix + pad(day);
    const acts = byDay[ds] || new Set();
    const ex = ACTIVITIES.filter(a => acts.has(a.id));
    const vc = VICES.filter(a => acts.has(a.id));
    const b = document.createElement('button');
    b.className = 'cal-cell';
    if (ds === today) b.classList.add('today');
    if (ds === state.calDay) b.classList.add('selected');
    if (ex.length) b.classList.add('active');
    if (ds > today) { b.disabled = true; b.classList.add('future'); }
    const names = [...ex, ...vc].map(a => a.name).join(', ') || 'sin actividad';
    b.setAttribute('aria-label', `${day}: ${names}`);
    const dots = ex.map(a => `<span class="dot" style="background:var(--act-${a.id})"></span>`).join('');
    const vices = vc.map(a => a.emoji).join('');
    b.innerHTML = `<span class="cal-num">${day}</span><span class="cal-dots">${dots}</span>${vices ? `<span class="cal-vices" aria-hidden="true">${vices}</span>` : ''}`;
    b.addEventListener('click', () => { state.calDay = ds; renderCal(); });
    grid.append(b);
  }

  // detalle del día seleccionado
  const det = $('#cal-detail');
  const dt = totalsFor(e => e.date === state.calDay);
  const rows = totalsList(ACTIVITIES, dt, false);
  const vrows = totalsList(VICES, dt, false);
  det.innerHTML = `
    <h2 class="panel-title">${cap(longDate(state.calDay))}</h2>
    ${rows ? `<ul class="totals">${rows}</ul>` : '<p class="muted">Sin actividad registrada.</p>'}
    ${vrows ? `<h3 class="sub-title">Excesos</h3><ul class="totals">${vrows}</ul>` : ''}
    <button class="btn" id="cal-edit">${rows || vrows ? 'Ver / editar este día' : 'Añadir actividad este día'}</button>`;
  $('#cal-edit').addEventListener('click', () => { state.day = state.calDay; switchView('hoy'); });

  // totales del mes
  const mt = totalsFor(e => e.date.startsWith(prefix));
  const sets = Object.values(byDay);
  const activeDays = sets.filter(s => ACTIVITIES.some(a => s.has(a.id))).length;
  const viceDays = sets.filter(s => VICES.some(a => s.has(a.id))).length;
  $('#m-days').textContent = `${activeDays} ${activeDays === 1 ? 'día' : 'días'} con actividad`;
  $('#m-totals').innerHTML = totalsList(ACTIVITIES, mt, true);
  $('#m-vice-days').textContent = `${viceDays} ${viceDays === 1 ? 'día' : 'días'} con excesos`;
  $('#m-vices').innerHTML = totalsList(VICES, mt, true);
}

$('#m-prev').addEventListener('click', () => {
  state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() - 1, 1);
  renderCal();
});
$('#m-next').addEventListener('click', () => {
  state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + 1, 1);
  renderCal();
});

/* ================= Vista: Peso ================= */
const nf1 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const shortDate = (s) => parseYmd(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const signed = (v) => (v > 0 ? '▲ +' : v < 0 ? '▼ −' : '= ') + nf1.format(Math.abs(v));
state.wRange = 90; // días visibles en la gráfica (0 = todo)

const weightsSorted = () => [...db.weights].sort((a, b) => a.date.localeCompare(b.date));

function renderPeso() {
  const ws = weightsSorted();
  const dateIn = $('#w-date');
  dateIn.max = todayStr();
  if (!dateIn.value) dateIn.value = todayStr();

  // Último pesaje
  const last = ws[ws.length - 1];
  const prev = ws[ws.length - 2];
  if (last) {
    $('#w-current').innerHTML = `${nf1.format(last.kg)}<small> kg</small>`;
    $('#w-current-sub').textContent = cap(longDate(last.date)) +
      (prev ? ` · ${signed(last.kg - prev.kg)} kg desde el anterior` : '');
  } else {
    $('#w-current').innerHTML = '—';
    $('#w-current-sub').textContent = 'Todavía no has registrado ningún peso.';
  }

  // Filtro de periodo
  document.querySelectorAll('#w-ranges button').forEach(b =>
    b.classList.toggle('active', Number(b.dataset.r) === state.wRange));
  const from = state.wRange ? addDays(todayStr(), -state.wRange) : null;
  const data = from ? ws.filter(w => w.date >= from) : ws;
  $('#w-change').textContent = data.length >= 2
    ? `${signed(data[data.length - 1].kg - data[0].kg)} kg desde el ${shortDate(data[0].date)}`
    : '';
  drawWeightChart(data);

  // Historial (tabla)
  const list = $('#w-list');
  list.innerHTML = '';
  $('#w-empty').hidden = ws.length > 0;
  for (let i = ws.length - 1; i >= 0; i--) {
    const w = ws[i], p = ws[i - 1];
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="w-l-date">${cap(parseYmd(w.date).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</span>
      <span class="w-l-diff">${p ? signed(w.kg - p.kg) : ''}</span>
      <strong class="w-l-kg">${nf1.format(w.kg)} kg</strong>`;
    const del = document.createElement('button');
    del.className = 'icon-btn small';
    del.textContent = '✕';
    del.setAttribute('aria-label', `Eliminar pesaje del ${longDate(w.date)}`);
    del.addEventListener('click', () => {
      db.weights = db.weights.filter(x => x !== w);
      saveDb(); render();
      toast('Pesaje eliminado', 'Deshacer', () => { db.weights.push(w); saveDb(); render(); });
    });
    li.append(del);
    list.append(li);
  }
}

function niceStep(raw) {
  const steps = [0.2, 0.5, 1, 2, 5, 10, 20, 50];
  return steps.find(s => s >= raw) || 100;
}

function drawWeightChart(data) {
  const box = $('#w-chart');
  box.innerHTML = '';
  if (!data.length) { box.innerHTML = '<p class="muted w-nodata">Sin pesajes en este periodo.</p>'; return; }

  const W = box.clientWidth || 340, H = 220;
  const m = { l: 40, r: 18, t: 22, b: 26 };
  const ts = data.map(d => parseYmd(d.date).getTime());
  let x0 = ts[0], x1 = ts[ts.length - 1];
  if (x0 === x1) { x0 -= 3 * 864e5; x1 += 3 * 864e5; }
  const kgs = data.map(d => d.kg);
  const lo = Math.min(...kgs), hi = Math.max(...kgs);
  const step = niceStep(Math.max(hi - lo, 1) / 4);
  let y0 = Math.floor(lo / step) * step, y1 = Math.ceil(hi / step) * step;
  if (y1 === hi) y1 += step;
  if (y0 === lo) y0 -= step;
  const X = t => m.l + (t - x0) / (x1 - x0) * (W - m.l - m.r);
  const Y = v => m.t + (y1 - v) / (y1 - y0) * (H - m.t - m.b);

  const NS = 'http://www.w3.org/2000/svg';
  let s = `<svg xmlns="${NS}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfica de peso: ${data.length} pesajes, de ${nf1.format(data[0].kg)} a ${nf1.format(data[data.length - 1].kg)} kg">`;
  // rejilla + eje Y
  for (let v = y0; v <= y1 + 1e-9; v += step) {
    const y = Y(v).toFixed(1);
    s += `<line class="w-grid" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/>`;
    s += `<text class="w-axis" x="${m.l - 6}" y="${y}" text-anchor="end" dominant-baseline="middle">${nf.format(Math.round(v * 10) / 10)}</text>`;
  }
  // eje X: inicio, medio y fin
  const xt = data.length > 2 ? [ts[0], ts[Math.floor((ts.length - 1) / 2)], ts[ts.length - 1]] : [...new Set(ts)];
  xt.forEach((t, i) => {
    const anchor = xt.length === 1 ? 'middle' : i === 0 ? 'start' : i === xt.length - 1 ? 'end' : 'middle';
    s += `<text class="w-axis" x="${X(t).toFixed(1)}" y="${H - 6}" text-anchor="${anchor}">${shortDate(ymd(new Date(t)))}</text>`;
  });
  // línea
  if (data.length > 1) {
    s += `<path class="w-line" d="${data.map((d, i) => `${i ? 'L' : 'M'}${X(ts[i]).toFixed(1)},${Y(d.kg).toFixed(1)}`).join('')}"/>`;
  }
  // marcadores (todos si son pocos; si no, solo el último)
  data.forEach((d, i) => {
    if (data.length <= 45 || i === data.length - 1) {
      s += `<circle class="w-dot" cx="${X(ts[i]).toFixed(1)}" cy="${Y(d.kg).toFixed(1)}" r="4"/>`;
    }
  });
  // valor al final de la línea
  const lx = X(ts[ts.length - 1]), ly = Y(data[data.length - 1].kg);
  s += `<text class="w-end" x="${lx.toFixed(1)}" y="${(ly - 10).toFixed(1)}" text-anchor="end">${nf1.format(data[data.length - 1].kg)}</text>`;
  // cruz de lectura
  s += `<line class="w-cross" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/>`;
  s += `<circle class="w-focus" r="5" visibility="hidden"/>`;
  s += `<rect class="w-hit" x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}"/>`;
  s += '</svg>';
  box.innerHTML = s + '<div class="w-tip" hidden></div>';

  const svg = box.querySelector('svg');
  const cross = svg.querySelector('.w-cross'), focus = svg.querySelector('.w-focus');
  const tip = box.querySelector('.w-tip');
  let hideTimer;
  const show = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = (ev.clientX - r.left) * (W / r.width);
    let best = 0;
    for (let i = 1; i < ts.length; i++) if (Math.abs(X(ts[i]) - px) < Math.abs(X(ts[best]) - px)) best = i;
    const cx = X(ts[best]), cy = Y(data[best].kg);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    focus.setAttribute('cx', cx); focus.setAttribute('cy', cy); focus.setAttribute('visibility', 'visible');
    const p = data[best - 1];
    tip.innerHTML = `<span class="w-tip-date">${cap(parseYmd(data[best].date).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</span>
      <span><span class="w-key"></span><strong>${nf1.format(data[best].kg)} kg</strong>${p ? ` <span class="muted">${signed(data[best].kg - p.kg)}</span>` : ''}</span>`;
    tip.hidden = false;
    const left = cx * (r.width / W);
    const tw = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(r.width - tw, left - tw / 2)) + 'px';
    clearTimeout(hideTimer);
  };
  const hide = () => {
    cross.setAttribute('visibility', 'hidden'); focus.setAttribute('visibility', 'hidden'); tip.hidden = true;
  };
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') hide(); });
  svg.addEventListener('pointerup', (ev) => { if (ev.pointerType !== 'mouse') { clearTimeout(hideTimer); hideTimer = setTimeout(hide, 2500); } });
}

$('#w-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const err = $('#w-error');
  const kg = parseAmount($('#w-input').value);
  const date = $('#w-date').value || todayStr();
  if (!isFinite(kg) || kg < 20 || kg > 400) { err.textContent = 'Escribe un peso válido en kg (por ejemplo 78,4).'; err.hidden = false; return; }
  if (date > todayStr()) { err.textContent = 'La fecha no puede ser futura.'; err.hidden = false; return; }
  err.hidden = true;
  const value = Math.round(kg * 10) / 10;
  const old = db.weights.find(w => w.date === date);
  db.weights = db.weights.filter(w => w.date !== date); // un pesaje por día
  const entry = { date, kg: value, ts: Date.now() };
  db.weights.push(entry);
  if (!saveDb()) return;
  $('#w-input').value = '';
  $('#w-input').blur();
  if (navigator.vibrate) navigator.vibrate(30);
  render();
  toast(old ? `Peso del día actualizado: ${nf1.format(value)} kg` : `Peso guardado: ${nf1.format(value)} kg`, 'Deshacer', () => {
    db.weights = db.weights.filter(w => w !== entry);
    if (old) db.weights.push(old);
    saveDb(); render();
  });
});

document.querySelectorAll('#w-ranges button').forEach(b => b.addEventListener('click', () => {
  state.wRange = Number(b.dataset.r);
  renderPeso();
}));

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state.view === 'peso') renderPeso(); }, 150);
});

/* ================= Vista: Ajustes ================= */
function renderAjustes() {
  const n = db.entries.length;
  const days = new Set(db.entries.map(e => e.date)).size;
  const nw = db.weights.length;
  $('#data-count').textContent = `${n} ${n === 1 ? 'registro' : 'registros'} en ${days} ${days === 1 ? 'día' : 'días'} y ${nw} ${nw === 1 ? 'pesaje' : 'pesajes'}.`;
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

$('#btn-export').addEventListener('click', () => {
  download(`mi-actividad-${todayStr()}.json`, JSON.stringify(db, null, 1), 'application/json');
  toast('Copia exportada');
});

$('#btn-csv').addEventListener('click', () => {
  const rows = [...db.entries].sort((a, b) => a.date.localeCompare(b.date) || a.ts - b.ts);
  const lines = ['fecha;actividad;cantidad;unidad'];
  for (const e of rows) {
    const a = ACT[e.act];
    lines.push(`${e.date};${a.name};${String(e.amount).replace('.', ',')};${a.unit === 'ud' ? 'unidades' : unitLong(a)}`);
  }
  for (const w of weightsSorted()) lines.push(`${w.date};Peso;${String(w.kg).replace('.', ',')};kg`);
  download(`mi-actividad-${todayStr()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
  toast('CSV exportado');
});

$('#btn-import').addEventListener('click', () => $('#file-import').click());
$('#file-import').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.entries)) throw new Error('formato');
    const valid = data.entries.filter(e =>
      e && typeof e.id === 'string' && ACT[e.act] &&
      typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
      typeof e.amount === 'number' && isFinite(e.amount) && e.amount > 0
    ).map(e => ({ id: e.id, date: e.date, act: e.act, amount: e.amount, ts: Number(e.ts) || 0 }));
    const existing = new Set(db.entries.map(e => e.id));
    const fresh = valid.filter(e => !existing.has(e.id));
    db.entries.push(...fresh);
    let nw = 0;
    if (Array.isArray(data.weights)) {
      const have = new Set(db.weights.map(w => w.date));
      const ws = data.weights.filter(w =>
        w && typeof w.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w.date) &&
        typeof w.kg === 'number' && w.kg > 0 && w.kg < 1000 && !have.has(w.date)
      ).map(w => ({ date: w.date, kg: w.kg, ts: Number(w.ts) || 0 }));
      db.weights.push(...ws);
      nw = ws.length;
    }
    saveDb();
    render();
    toast(`Importados ${fresh.length} registros y ${nw} pesajes nuevos`);
  } catch (e) {
    toast('⚠️ El archivo no es una copia válida');
  }
});

$('#btn-wipe').addEventListener('click', () => {
  if (!db.entries.length && !db.weights.length) { toast('No hay registros'); return; }
  if (!confirm('¿Borrar TODOS los registros y pesajes? Esta acción no se puede deshacer.')) return;
  if (!confirm('¿Seguro? Te recomendamos exportar una copia antes.')) return;
  db.entries = [];
  db.weights = [];
  saveDb();
  render();
  toast('Registros borrados');
});

/* ================= Navegación ================= */
function switchView(view) {
  state.view = view;
  for (const v of ['hoy', 'cal', 'peso', 'ajustes']) $(`#view-${v}`).hidden = v !== view;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === view));
  window.scrollTo(0, 0);
  render();
}
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
  if (t.dataset.view === 'cal') {
    const d = new Date(); state.calMonth = new Date(d.getFullYear(), d.getMonth(), 1); state.calDay = todayStr();
  }
  switchView(t.dataset.view);
}));

$('#day-prev').addEventListener('click', () => { state.day = addDays(state.day, -1); renderHoy(); });
$('#day-next').addEventListener('click', () => { if (state.day < todayStr()) { state.day = addDays(state.day, 1); renderHoy(); } });
$('#day-today').addEventListener('click', () => { state.day = todayStr(); renderHoy(); });

function render() {
  if (state.view === 'hoy') renderHoy();
  else if (state.view === 'cal') renderCal();
  else if (state.view === 'peso') renderPeso();
  else renderAjustes();
}

// Si la app queda abierta y cambia el día, avanzar a "hoy"
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const t = todayStr();
  if (t !== lastToday) {
    if (state.day === lastToday) state.day = t;
    lastToday = t;
  }
  db = loadDb();
  render();
});

/* ================= Toast ================= */
let toastTimer;
function toast(msg, actionLabel, action) {
  const el = $('#toast');
  $('#toast-msg').textContent = msg;
  const btn = $('#toast-action');
  if (actionLabel) {
    btn.textContent = actionLabel;
    btn.hidden = false;
    btn.onclick = () => { el.hidden = true; action(); };
  } else {
    btn.hidden = true;
    btn.onclick = null;
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, actionLabel ? 5000 : 2200);
}

/* ================= Inicio ================= */
renderLegend();
render();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
