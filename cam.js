'use strict';
/* =====================================================================
   Contar repeticiones con la cámara
   - Detección de postura con MediaPipe Pose (se ejecuta en el móvil;
     el vídeo no se envía a ningún sitio).
   - En una misma sesión distingue solo entre sentadillas (cuerpo de pie)
     y flexiones (cuerpo horizontal) usando la gravedad del móvil.
   Usa de app.js: db, saveDb, render, toast, state, uid, todayStr, nf.
   ===================================================================== */

const MP_VER = '0.10.14';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const MP_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

const CAM_EX = [
  { id: 'sentadillas', name: 'Sentadillas', emoji: '🦵' },
  { id: 'flexiones',   name: 'Flexiones',   emoji: '💪' },
];

/* ---------- Geometría ---------- */
const angleAt = (a, b, c) => {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * 180 / Math.PI;
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
const SIDES = {
  l: { s: 11, e: 13, w: 15, h: 23, k: 25, a: 27 },
  r: { s: 12, e: 14, w: 16, h: 24, k: 26, a: 28 },
};

/* ---------- Contador (lógica pura, sin cámara) ---------- */
function makeCounter() {
  return { mode: null, phase: {}, counts: Object.fromEntries(CAM_EX.map(e => [e.id, 0])), lastRep: 0, ema: {}, top: null, cand: null, candN: 0 };
}

function smooth(c, key, v) {
  c.ema[key] = c.ema[key] == null ? v : c.ema[key] * 0.45 + v * 0.55;
  return c.ema[key];
}

// Máquina de estados: hay que estar "arriba", bajar, y volver arriba = 1 repetición
function step(c, ex, down, up, t) {
  const ph = c.phase[ex];
  if (down && ph === 'up') { c.phase[ex] = 'down'; return false; }
  if (up) {
    c.phase[ex] = 'up';
    if (ph === 'down' && t - c.lastRep > 350) { c.counts[ex]++; c.lastRep = t; return true; }
  }
  return false;
}

/**
 * Analiza un fotograma.
 * lm: 33 puntos normalizados de MediaPipe; o: { w, h, up:[x,y] (vertical real en la imagen), forced, t }
 * Devuelve { status, mode, rep, used }
 */
function analyzePose(c, lm, o) {
  const anyVis = lm.some(p => p.visibility > 0);
  const vis = (p) => (p.visibility == null || !anyVis) ? 1 : p.visibility;
  const inFrame = (p) => p.x > -0.03 && p.x < 1.03 && p.y > -0.03 && p.y < 1.03;
  const score = (ids) => Object.values(ids).reduce((s, i) => s + vis(lm[i]) * (inFrame(lm[i]) ? 1 : 0), 0);
  const ids = score(SIDES.l) >= score(SIDES.r) ? SIDES.l : SIDES.r;
  const p = {};
  for (const k in ids) { const q = lm[ids[k]]; p[k] = { x: q.x * o.w, y: q.y * o.h }; }
  const ok = (min, ...ks) => ks.every(k => vis(lm[ids[k]]) >= min && inFrame(lm[ids[k]]));
  const along = (a, b) => (a.x - b.x) * o.up[0] + (a.y - b.y) * o.up[1]; // cuánto está a por encima de b

  const hasTorso = ok(0.4, 's', 'h');
  const hasArms = ok(0.3, 's', 'e', 'w');
  // De frente tumbado, las caderas pueden quedar tapadas: basta con ver los brazos
  if (!hasTorso && !hasArms) return { status: 'nobody', mode: c.mode };

  // ¿De pie o tumbado?
  // - inclinación del tronco respecto a la vertical real (1 = hombros encima de la cadera)
  // - visto de frente tumbado, el tronco se ve muy corto comparado con los hombros,
  //   o la cadera aparece incluso por encima de la cabeza
  const shW = Math.hypot((lm[11].x - lm[12].x) * o.w, (lm[11].y - lm[12].y) * o.h);
  let cand = null;
  if (hasTorso) {
    const tl = dist(p.s, p.h);
    const sc = along(p.s, p.h) / tl;
    cand = (sc > 0.8 && tl > 0.9 * shW) ? 'sentadillas'
      : (sc < 0.55 || tl < 0.7 * shW) ? 'flexiones' : null;
  } else if (along(p.s, p.w) > 0) {
    cand = 'flexiones'; // sin cadera visible pero con las manos por debajo de los hombros
  }
  let mode = o.forced || null;
  if (mode) {
    if (mode !== c.mode) { c.mode = mode; c.phase = {}; c.ema = {}; c.top = null; }
  } else {
    // cambiar de ejercicio solo si la nueva postura se mantiene un momento
    if (cand && cand !== c.mode) {
      c.candN = c.cand === cand ? c.candN + 1 : 1;
      c.cand = cand;
      if (c.candN >= (c.mode ? 8 : 3)) { c.mode = cand; c.phase = {}; c.ema = {}; c.top = null; c.candN = 0; }
    } else c.candN = 0;
    mode = c.mode;
  }
  if (!mode) return { status: 'pose', mode };

  if (mode === 'sentadillas') {
    if (!hasTorso || !ok(0.5, 'h', 'k', 'a')) return { status: 'legs', mode };
    const knee = smooth(c, 'knee', angleAt(p.h, p.k, p.a));
    const hk = smooth(c, 'hk', along(p.h, p.k) / dist(p.k, p.a)); // altura cadera-rodilla / espinilla
    const down = knee < 110 || hk < 0.45;
    const up = knee > 150 && hk > 0.7;
    return { status: 'ok', mode, rep: step(c, mode, down, up, o.t), used: [ids.s, ids.h, ids.k, ids.a], info: `rodilla ${Math.round(knee)}°` };
  }
  // flexiones (las manos apoyadas se detectan con menos confianza: umbral más bajo)
  if (!hasArms) return { status: 'arms', mode };
  const elbow = smooth(c, 'elbow', angleAt(p.s, p.e, p.w));
  // Altura de los hombros sobre las manos (media de los dos brazos si se ven ambos: más estable de frente)
  const both = [11, 12, 15, 16].every(i => vis(lm[i]) >= 0.3 && inFrame(lm[i]));
  const mid = (i, j) => ({ x: (lm[i].x + lm[j].x) / 2 * o.w, y: (lm[i].y + lm[j].y) / 2 * o.h });
  const v = smooth(c, 'sv', both ? along(mid(11, 12), mid(15, 16)) : along(p.s, p.w));
  // Referencia "arriba": la mayor altura reciente (se olvida despacio)
  c.top = c.top == null ? v : Math.max(v, c.top * 0.998);
  const r = c.top > 0 ? v / c.top : 1;
  // De frente con los codos pegados el brazo parece recto aunque bajes,
  // así que vale tanto el ángulo del codo como lo que bajan los hombros.
  const down = elbow < 110 || r < 0.7;
  const up = (elbow > 140 && r > 0.85) || r > 0.92;
  return { status: 'ok', mode, rep: step(c, mode, down && !up, up, o.t), used: [ids.s, ids.e, ids.w], info: `codo ${Math.round(elbow)}° · bajada ${Math.round((1 - r) * 100)}%` };
}

/* ---------- Interfaz ---------- */
const camEl = $('#cam');
const video = $('#cam-video');
const canvas = $('#cam-canvas');
const ctx2d = canvas.getContext('2d');
const cam = {
  stream: null, running: false, raf: 0, facing: 'user', forced: null,
  voice: true, counter: makeCounter(), lastVT: -1, wake: null, lastStatus: '',
};
let landmarker = null, landmarkerLoading = null;

// Vertical real a partir del acelerómetro (por si el móvil está girado)
let grav = null;
window.addEventListener('devicemotion', (e) => {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || g.y == null) return;
  grav = grav ? [grav[0] * 0.8 + g.x * 0.2, grav[1] * 0.8 + g.y * 0.2] : [g.x, g.y];
});
function upVector() {
  const angle = (screen.orientation && screen.orientation.angle) || 0;
  if (!grav || angle !== 0 || Math.hypot(grav[0], grav[1]) < 3) return [0, -1];
  const n = Math.hypot(grav[0], grav[1]);
  // ejes del móvil: x a la derecha, y hacia arriba; en la imagen y va hacia abajo
  return [(cam.facing === 'user' ? -grav[0] : grav[0]) / n, -grav[1] / n];
}

function loadLandmarker() {
  if (landmarker) return Promise.resolve(landmarker);
  if (landmarkerLoading) return landmarkerLoading;
  landmarkerLoading = (async () => {
    const vision = await import(`${MP_BASE}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
    const make = (delegate) => vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MP_MODEL, delegate },
      runningMode: 'VIDEO', numPoses: 1,
    });
    try { landmarker = await make('GPU'); } catch (e) { landmarker = await make('CPU'); }
    return landmarker;
  })();
  landmarkerLoading.catch(() => { landmarkerLoading = null; });
  return landmarkerLoading;
}

function setStatus(txt) {
  if (txt === cam.lastStatus) return;
  cam.lastStatus = txt;
  $('#cam-status').textContent = txt;
}

function renderCounts() {
  for (const ex of CAM_EX) {
    const el = camEl.querySelector(`.cam-count[data-ex="${ex.id}"]`);
    el.querySelector('strong').textContent = cam.counter.counts[ex.id];
    el.classList.toggle('active', cam.counter.mode === ex.id);
  }
}

function buildCamUi() {
  $('#cam-counts').innerHTML = CAM_EX.map(ex =>
    `<div class="cam-count" data-ex="${ex.id}" style="--c:var(--act-${ex.id})"><span>${ex.emoji} ${ex.name}</span><strong>0</strong></div>`).join('');
  $('#cam-mode').innerHTML = `<button type="button" data-m="" class="active">Auto</button>` +
    CAM_EX.map(ex => `<button type="button" data-m="${ex.id}" aria-label="Solo ${ex.name}">${ex.emoji}</button>`).join('');
  $('#cam-mode').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    cam.forced = b.dataset.m || null;
    $('#cam-mode').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
    cam.counter.mode = null; cam.counter.phase = {}; cam.counter.ema = {};
    renderCounts();
  }));
}
buildCamUi();

/* Sonido / voz al contar */
let audioCtx = null;
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 880; g.gain.value = 0.15;
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + 0.12);
  } catch (e) { /* sin audio */ }
}
function announce(n) {
  if (navigator.vibrate) navigator.vibrate(40);
  if (!cam.voice) return;
  if ('speechSynthesis' in window) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(n));
    u.lang = 'es-ES'; u.rate = 1.2;
    speechSynthesis.speak(u);
  } else beep();
}

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
function drawPose(lm, used) {
  const w = canvas.width, h = canvas.height;
  ctx2d.clearRect(0, 0, w, h);
  if (!lm) return;
  const lw = Math.max(2, w / 160);
  ctx2d.lineCap = 'round';
  ctx2d.lineWidth = lw;
  ctx2d.strokeStyle = 'rgba(255,255,255,.75)';
  for (const [a, b] of BONES) {
    ctx2d.beginPath(); ctx2d.moveTo(lm[a].x * w, lm[a].y * h); ctx2d.lineTo(lm[b].x * w, lm[b].y * h); ctx2d.stroke();
  }
  if (used) {
    ctx2d.strokeStyle = '#00d1a0'; ctx2d.lineWidth = lw * 1.8;
    ctx2d.beginPath();
    used.forEach((i, n) => n ? ctx2d.lineTo(lm[i].x * w, lm[i].y * h) : ctx2d.moveTo(lm[i].x * w, lm[i].y * h));
    ctx2d.stroke();
    ctx2d.fillStyle = '#fff';
    for (const i of used) { ctx2d.beginPath(); ctx2d.arc(lm[i].x * w, lm[i].y * h, lw * 1.6, 0, 7); ctx2d.fill(); }
  }
}

const STATUS = {
  nobody: 'No te veo. Apoya el móvil a 2–3 m y ponte delante.',
  legs: 'Que se te vean las piernas enteras (hasta los tobillos).',
  arms: 'Que se te vean bien los brazos. Ponte de lado al móvil.',
  pose: 'Ponte en posición: de pie para sentadillas o en el suelo para flexiones.',
};

function loop() {
  if (!cam.running) return;
  if (video.readyState >= 2 && video.currentTime !== cam.lastVT && landmarker) {
    cam.lastVT = video.currentTime;
    if (canvas.width !== video.videoWidth) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
    let res = null;
    try { res = landmarker.detectForVideo(video, performance.now()); } catch (e) { /* fotograma inválido */ }
    const lm = res && res.landmarks && res.landmarks[0];
    if (!lm) {
      drawPose(null);
      setStatus(STATUS.nobody);
    } else {
      const r = analyzePose(cam.counter, lm, { w: video.videoWidth, h: video.videoHeight, up: upVector(), forced: cam.forced, t: performance.now() });
      drawPose(lm, r.used);
      if (r.status === 'ok') {
        const ex = CAM_EX.find(e => e.id === r.mode);
        setStatus(`${cam.forced ? 'Contando' : 'Detectado'}: ${ex.emoji} ${ex.name} · ${r.info}`);
      } else setStatus(STATUS[r.status]);
      if (r.rep) {
        announce(cam.counter.counts[r.mode]);
        const n = camEl.querySelector(`.cam-count[data-ex="${r.mode}"] strong`);
        n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump');
      }
      renderCounts();
    }
  }
  cam.raf = requestAnimationFrame(loop);
}

async function startCamera() {
  stopStream();
  cam.running = false;
  setStatus('Abriendo la cámara…');
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: cam.facing, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
    });
  } catch (e) {
    setStatus(e && e.name === 'NotAllowedError'
      ? 'Sin permiso para la cámara. Actívalo en los ajustes del navegador (candado ▸ Permisos).'
      : 'No se pudo abrir la cámara.');
    return;
  }
  video.srcObject = cam.stream;
  camEl.classList.toggle('mirror', cam.facing === 'user');
  try { await video.play(); } catch (e) { /* se reintenta al tocar */ }
  if (!landmarker) setStatus('Cargando el detector… (la primera vez necesita internet, unos 9 MB)');
  try {
    await loadLandmarker();
  } catch (e) {
    setStatus('No se pudo cargar el detector. Conéctate a internet la primera vez y vuelve a intentarlo.');
    return;
  }
  if (!cam.stream) return; // se cerró mientras cargaba
  cam.running = true;
  setStatus(STATUS.nobody);
  cancelAnimationFrame(cam.raf);
  loop();
}

function stopStream() {
  cam.running = false;
  cancelAnimationFrame(cam.raf);
  if (cam.stream) cam.stream.getTracks().forEach(t => t.stop());
  cam.stream = null;
  video.srcObject = null;
}

async function openCam() {
  cam.counter = makeCounter();
  cam.lastStatus = '';
  renderCounts();
  $('#cam-summary').hidden = true;
  camEl.hidden = false;
  document.body.classList.add('cam-open');
  history.pushState({ cam: true }, '');
  try { cam.wake = await navigator.wakeLock.request('screen'); } catch (e) { cam.wake = null; }
  startCamera();
}

function closeCam(fromPop) {
  stopStream();
  if (cam.wake) { cam.wake.release().catch(() => {}); cam.wake = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  camEl.hidden = true;
  document.body.classList.remove('cam-open');
  if (!fromPop && history.state && history.state.cam) history.back();
}

const camTotal = () => Object.values(cam.counter.counts).reduce((a, b) => a + b, 0);

function showSummary() {
  stopStream();
  const rows = $('#cam-sum-rows');
  rows.innerHTML = '';
  for (const ex of CAM_EX) {
    const row = document.createElement('div');
    row.className = 'cam-sum-row';
    row.innerHTML = `<span>${ex.emoji} ${ex.name}</span>
      <button type="button" class="cam-step" aria-label="Quitar una">−</button>
      <strong></strong>
      <button type="button" class="cam-step" aria-label="Añadir una">+</button>`;
    const val = row.querySelector('strong');
    const upd = () => { val.textContent = cam.counter.counts[ex.id]; };
    const [minus, plus] = row.querySelectorAll('button');
    minus.addEventListener('click', () => { cam.counter.counts[ex.id] = Math.max(0, cam.counter.counts[ex.id] - 1); upd(); });
    plus.addEventListener('click', () => { cam.counter.counts[ex.id]++; upd(); });
    upd();
    rows.append(row);
  }
  $('#cam-summary').hidden = false;
}

$('#btn-cam').addEventListener('click', () => {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('⚠️ Este navegador no permite usar la cámara'); return; }
  openCam();
});
$('#cam-done').addEventListener('click', showSummary);
$('#cam-close').addEventListener('click', () => { if (camTotal() > 0) showSummary(); else closeCam(); });
$('#cam-resume').addEventListener('click', () => { $('#cam-summary').hidden = true; startCamera(); });
$('#cam-discard').addEventListener('click', () => {
  if (camTotal() > 0 && !confirm('¿Descartar las repeticiones de esta sesión?')) return;
  closeCam();
});
$('#cam-save').addEventListener('click', () => {
  const day = todayStr();
  const now = Date.now();
  const added = CAM_EX.filter(ex => cam.counter.counts[ex.id] > 0)
    .map(ex => ({ id: uid(), date: day, act: ex.id, amount: cam.counter.counts[ex.id], ts: now }));
  if (!added.length) { closeCam(); return; }
  db.entries.push(...added);
  if (!saveDb()) return;
  closeCam();
  state.day = day;
  render();
  toast(added.map(e => `+${e.amount} ${ACT[e.act].name.toLowerCase()}`).join(' · '), 'Deshacer', () => {
    db.entries = db.entries.filter(e => !added.includes(e));
    saveDb(); render();
  });
});
$('#cam-flip').addEventListener('click', () => {
  cam.facing = cam.facing === 'user' ? 'environment' : 'user';
  startCamera();
});
$('#cam-sound').addEventListener('click', (ev) => {
  cam.voice = !cam.voice;
  ev.currentTarget.textContent = cam.voice ? '🔊' : '🔇';
  ev.currentTarget.setAttribute('aria-label', cam.voice ? 'Silenciar voz' : 'Activar voz');
});

// Botón "atrás" de Android: no cerrar la app, sino la cámara
window.addEventListener('popstate', () => {
  if (camEl.hidden) return;
  if (camTotal() > 0 && $('#cam-summary').hidden) {
    history.pushState({ cam: true }, '');
    showSummary();
  } else closeCam(true);
});
// Si se sale de la app con la cámara abierta, apagarla
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && cam.running) showSummary();
});
