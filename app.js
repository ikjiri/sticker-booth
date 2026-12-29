import { SCHOOL } from './school.js';
import { FILTERS, applyFilter, dotsToImage } from './filters.js';
import { CUTS, FRAMES, SHOT_W, SKINS, frameOf, loadArt, makeStrip, testPage } from './frames.js';
import { Printer, Pool } from './printer.js';

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DEMO = new URLSearchParams(location.search).has('demo'); // 주소 끝에 ?demo 를 붙이면 카메라 없이 체험

/* ---------- 설정 (이 태블릿 브라우저에만 저장, 사진은 저장하지 않음) ---------- */
const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k)) }; } catch { return { ...d }; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

const settings = load('booth.settings', { mode: 'both', level: 1, brightness: 10, maxCopies: 4, rowsPerSec: 80, countdown: 4, allowSave: false, camera: '' });
const schoolEdits = load('booth.school', {});
const printerOpts = load('booth.printers', {});
const A = { enabled: true, transport: 'serial', dialect: 'yhk1', freshLink: false, ...printerOpts.A };
const B = { enabled: true, transport: 'ble', dialect: 'x6h', freshLink: false, ...printerOpts.B };
const savePrinters = () => store('booth.printers', { A, B });

const today = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}.${z(d.getMonth() + 1)}.${z(d.getDate())}`; };
function school() {
  const s = { ...SCHOOL };
  for (const k in schoolEdits) if (schoolEdits[k]) s[k] = schoolEdits[k];
  s.date ||= today();
  s.no = String(ticketNo).padStart(4, '0');
  return s;
}
let ticketNo = +(load('booth.no', { n: 1 }).n);

/* ---------- 프린터 ---------- */
const printers = [new Printer('A', 'A (YHK)', A, refresh), new Printer('B', 'B (X6h)', B, refresh)];
const pool = new Pool(printers, settings, refresh);
const STATE = { off: '연결 안 됨', connecting: '연결 중', ready: '준비됨', busy: '인쇄 중', error: '문제 있음' };
const LIGHT = { off: '○', connecting: '…', ready: '●', busy: '●', error: '!' };

let jobs = [];
let refreshQueued = false;
function refresh() { // 여러 번 불려도 화면은 한 번만 다시 그린다
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => { refreshQueued = false; draw(); });
}
function draw() {
  $('lights').textContent = printers.map(p => `${p.id}${LIGHT[p.state]}`).join('  ');
  for (const p of printers) {
    const el = p.el; if (!el) continue;
    el.status.textContent = `${STATE[p.state]}${p.error ? ' · ' + p.error : ''}${p.state === 'busy' ? ` ${Math.round(p.progress * 100)}%` : ''} · 지금까지 ${p.count}장`;
    el.connect.textContent = p.link ? '다시 연결' : '연결하기';
    el.connect.disabled = !p.supported || p.state === 'busy' || p.state === 'connecting';
    el.test.disabled = p.state !== 'ready';
    el.off.disabled = !p.link || p.state === 'busy';
  }
  $('queueInfo').textContent = `기다리는 인쇄 ${pool.queue.length}장`;
  $('clearQueue').hidden = !pool.queue.length;
  if (!$('done').hidden) drawJobs();
}

function buildPrinterPanel() {
  for (const p of printers) {
    const box = document.createElement('div'); box.className = 'printer';
    box.innerHTML = `<h3>프린터 ${p.title}</h3><p class="s"></p>
      <div class="acts"><button class="c"></button><button class="t">시험 인쇄</button><button class="o">연결 끊기</button></div>
      <label class="check"><input type="checkbox" data-k="enabled"> 이 프린터 사용</label>
      <details><summary>잘 안 될 때 바꾸는 설정</summary>
        <label>연결 방식 <select data-k="transport"><option value="serial">블루투스 클래식</option><option value="ble">저전력 블루투스(BLE)</option></select></label>
        <label>인쇄 방식 <select data-k="dialect"><option value="yhk1">YHK 방식 1</option><option value="yhk2">YHK 방식 2</option><option value="x6h">X6h 방식</option></select></label>
        <label class="check"><input type="checkbox" data-k="freshLink"> 한 장마다 다시 연결 (두 번째 장부터 안 나올 때)</label>
      </details>`;
    p.el = { status: box.querySelector('.s'), connect: box.querySelector('.c'), test: box.querySelector('.t'), off: box.querySelector('.o') };
    p.el.connect.onclick = () => p.connect().then(savePrinters);
    p.el.test.onclick = () => p.print(testPage(p.id), settings.level, settings.rowsPerSec).catch(() => {});
    p.el.off.onclick = () => p.disconnect();
    for (const i of box.querySelectorAll('[data-k]')) {
      const k = i.dataset.k, check = i.type === 'checkbox';
      if (check) i.checked = p.opts[k]; else i.value = p.opts[k];
      i.onchange = async () => {
        p.opts[k] = check ? i.checked : i.value; savePrinters();
        if (k === 'transport') await p.disconnect();
        refresh();
      };
    }
    $('printers').append(box);
  }
  const missing = [!('serial' in navigator) && '블루투스 클래식', !('bluetooth' in navigator) && 'BLE'].filter(Boolean);
  if (missing.length) {
    $('support').hidden = false;
    $('support').textContent = `이 브라우저는 ${missing.join(', ')} 연결을 지원하지 않아요. 안드로이드 태블릿의 최신 크롬에서 https 주소로 열어 주세요.`;
  }
}

/* ---------- 카메라 ---------- */
const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, autoplay: true });
let stream = null, fake = DEMO;

async function startCamera() {
  if (DEMO || stream?.active) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
      width: { ideal: 1280 }, height: { ideal: 960 },
      ...(settings.camera ? { deviceId: { ideal: settings.camera } } : { facingMode: 'user' }) } });
    video.srcObject = stream; await video.play(); fake = false;
  } catch (e) { stream = null; throw e; }
}
function stopCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; }

// 카메라가 없을 때 쓰는 그림 얼굴 (첫 화면 견본에도 사용)
function drawFake(c, w, h, t, at) {
  const sky = c.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#999'); sky.addColorStop(1, '#eee');
  c.fillStyle = sky; c.fillRect(0, 0, w, h);
  const face = (x, y, r, hair, tilt, wink) => {
    c.save(); c.translate(x, y); c.rotate(tilt);
    c.fillStyle = '#eee'; c.fillRect(-r * 1.2, r * 1.15, r * 2.4, r * 2);
    c.fillStyle = '#444'; c.beginPath(); c.moveTo(-r * .3, r * 1.15); c.lineTo(r * .3, r * 1.15); c.lineTo(0, r * 1.8); c.fill();
    c.fillStyle = hair; c.beginPath(); c.arc(0, -r * .1, r * 1.16, 0, 7); c.fill();
    const g = c.createRadialGradient(-r * .3, -r * .2, r * .2, 0, 0, r * 1.1); g.addColorStop(0, '#fff'); g.addColorStop(1, '#bbb');
    c.fillStyle = g; c.beginPath(); c.ellipse(0, r * .1, r * .9, r, 0, 0, 7); c.fill();
    c.fillStyle = hair; c.beginPath(); c.ellipse(0, -r * .72, r * .88, r * .42, 0, 0, 7); c.fill();
    c.fillStyle = c.strokeStyle = '#111'; c.lineWidth = r * .07; c.lineCap = 'round';
    c.beginPath(); c.arc(-r * .35, r * .05, r * .09, 0, 7); c.fill();
    c.beginPath(); wink ? c.arc(r * .35, r * .1, r * .13, Math.PI, 0) : c.arc(r * .35, r * .05, r * .09, 0, 7); wink ? c.stroke() : c.fill();
    c.beginPath(); c.arc(0, r * .32, r * .32, .25, Math.PI - .25); c.stroke();
    c.restore();
  };
  const s = Math.min(w, h * 1.2);
  if (at) return face(w * at, h * .42, s * .17, '#1b1b1b', Math.sin(t) * .1, Math.floor(t) % 2);
  face(w * .32, h * .5, s * .19, '#1b1b1b', -.1 + Math.sin(t) * .1, Math.floor(t) % 2);
  face(w * .69, h * .47, s * .19, '#555', .12 + Math.cos(t) * .1, Math.floor(t) % 3 === 1);
}

// 지금 화면을 컷 크기로 잘라 거울처럼 그린다
function grab(canvas, i, t = performance.now() / 900) {
  const f = frameOf(look.frame);
  const c = canvas.getContext('2d', { willReadFrequently: true }), { width: w, height: h } = canvas;
  if (fake) { drawFake(c, w, h, t, f.free?.[i]); f.over?.(c, w, h, i); return; }
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw) return;
  const k = Math.max(w / vw, h / vh), sw = w / k, sh = h / k;
  c.save(); c.translate(w, 0); c.scale(-1, 1);
  c.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, w, h);
  c.restore();
  f.over?.(c, w, h, i);
}
const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/* ---------- 화면 흐름 ---------- */
const look = { filter: 'soft', frame: 'ticket', skin: 'white' };
let hintOn = true, shots = [], copies = 1, strip = null, session = 0, idle;

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  resetIdle();
}
// 손님이 그냥 가도 사진이 화면에 남지 않도록 처음으로 돌아간다
function resetIdle() {
  clearTimeout(idle);
  if (!$('start').hidden || $('panel').open) return;
  idle = setTimeout(home, $('done').hidden ? 90000 : 12000);
}
addEventListener('pointerdown', resetIdle);

function home() {
  session++; shots = []; strip = null; jobs = [];
  $('result').replaceChildren(); stopCamera();
  $('live').getContext('2d').clearRect(0, 0, $('live').width, $('live').height);
  Object.assign(look, { filter: 'soft', skin: 'white' });
  show('start'); refresh();
}

async function begin(frame) {
  look.frame = frame; look.skin = 'white'; shots = []; hintOn = true; const mine = ++session;
  show('shoot'); $('shutter').disabled = true;
  $('shotNo').textContent = '카메라를 켜는 중'; $('guide').textContent = '';
  chips('liveFilters', FILTERS, 'filter');
  try { await startCamera(); }
  catch (e) {
    if (mine !== session) return;
    $('shotNo').textContent = e.name === 'NotAllowedError' ? '카메라 권한이 꺼져 있어요. 운영자를 불러 주세요.' : '카메라를 찾지 못했어요. 운영자를 불러 주세요.';
    return;
  }
  if (mine !== session) { if ($('shoot').hidden) stopCamera(); return; }
  $('shotNo').textContent = `${CUTS}컷을 이어서 찍어요`; showGuide(0);
  $('shutter').disabled = false;
  live(mine);
}

const showGuide = i => { $('guide').textContent = frameOf(look.frame).guide?.[i] ?? ''; };

function live(mine) {
  const w = SHOT_W, h = frameOf(look.frame).shotH, src = newCanvas(w, h), out = $('live');
  out.width = w; out.height = h;
  const fit = () => { const v = out.parentElement, k = Math.min(v.clientWidth / w, v.clientHeight / h); out.style.width = w * k + 'px'; };
  let last = 0;
  const tick = now => {
    if (mine !== session || $('shoot').hidden) return;
    if (now - last > 66) {
      last = now; fit(); const i = Math.min(shots.length, CUTS - 1); grab(src, i);
      out.getContext('2d').putImageData(dotsToImage(applyFilter(src, look.filter, settings.brightness), w, h), 0, 0);
      if (hintOn) frameOf(look.frame).hint?.(out.getContext('2d'), w, h, i); // 화면에만 그린다
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function shootAll() {
  const mine = session, w = SHOT_W, h = frameOf(look.frame).shotH;
  $('shutter').disabled = true;
  for (let i = 0; i < CUTS; i++) {
    $('shotNo').textContent = `${CUTS}컷 중 ${i + 1}번째`; showGuide(i);
    const f = frameOf(look.frame), hasHint = !!f.hint && i === 1;
    for (let s = settings.countdown + (f.extraSec?.[i] ?? 0); s > 0; s--) {
      hintOn = s > 1; // 찍기 1초 전에 안내를 지운다
      $('count').classList.toggle('small', hasHint);
      $('count').textContent = s; await sleep(1000);
      if (mine !== session) { $('count').textContent = ''; return; }
    }
    $('count').textContent = '';
    const c = newCanvas(w, h); grab(c, i); shots.push(c);
    $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on');
    resetIdle(); await sleep(700);
    if (mine !== session) return;
  }
  stopCamera(); decorate();
}

function chips(id, list, key, onpick = () => {}) {
  $(id).replaceChildren(...list.map(x => {
    const b = document.createElement('button');
    b.textContent = x.name; b.setAttribute('aria-pressed', look[key] === x.id);
    b.onclick = () => {
      look[key] = x.id;
      for (const o of $(id).children) o.setAttribute('aria-pressed', o === b);
      onpick();
    };
    return b;
  }));
}

function render() {
  strip = makeStrip(shots, { filter: look.filter, frame: look.frame, look: look.skin, brightness: settings.brightness, school: school() });
  $('result').replaceChildren(strip.canvas);
}
function decorate() {
  copies = 1; show('decorate');
  chips('filters', FILTERS, 'filter', render);
  chips('skins', SKINS, 'skin', render);
  $('save').hidden = !settings.allowSave;
  setCopies(1); render();
}
function setCopies(n) {
  copies = Math.max(1, Math.min(settings.maxCopies, n));
  $('copies').textContent = copies; $('less').disabled = copies <= 1; $('more').disabled = copies >= settings.maxCopies;
}

function print() {
  jobs = Array.from({ length: copies }, () => pool.add(strip.img));
  store('booth.no', { n: ++ticketNo });
  shots = []; show('done'); drawJobs();
}
function drawJobs() {
  const over = jobs.every(j => j.state === 'done');
  const anyPrinter = printers.some(p => p.link && p.opts.enabled);
  $('doneTitle').textContent = over ? '다 나왔어요!' : anyPrinter ? '인쇄하고 있어요' : '프린터를 확인할게요';
  $('jobs').replaceChildren(...jobs.map((j, i) => {
    const li = document.createElement('li');
    li.textContent = `${i + 1}번째 장: ` + ({
      printing: `프린터 ${j.printer?.id}에서 나오는 중`, done: `프린터 ${j.printer?.id}에서 나왔어요`,
      waiting: '순서를 기다리는 중', cancelled: '취소됐어요' })[j.state];
    return li;
  }));
  $('doneHint').textContent = anyPrinter ? '잠시 뒤 처음 화면으로 돌아가요. 인쇄는 계속돼요.' : '운영자를 불러 주세요. 프린터를 연결하면 이어서 인쇄돼요.';
}

/* ---------- 운영자 화면 ---------- */
function applySchool() {
  const s = school();
  for (const e of document.querySelectorAll('[data-school]')) e.textContent = s[e.dataset.school];
  const [r, g, b] = [1, 3, 5].map(i => parseInt(s.color.slice(i, i + 2), 16));
  const root = document.documentElement.style;
  root.setProperty('--c', s.color); root.setProperty('--on', r * .3 + g * .59 + b * .11 > 130 ? '#0b2f66' : '#ffffff');
  // 첫 화면의 프레임 견본
  $('picks').replaceChildren(...FRAMES.map(f => {
    const pics = [0.4, 1.3].map((t, i) => {
      const c = newCanvas(SHOT_W, f.shotH), x = c.getContext('2d');
      drawFake(x, c.width, c.height, t, f.free?.[i]); f.over?.(x, c.width, c.height, i); return c;
    });
    const b = document.createElement('button'), n = document.createElement('span');
    n.textContent = f.name; b.onclick = () => begin(f.id);
    b.append(makeStrip(pics, { filter: 'plain', frame: f.id, brightness: 0, school: s }).canvas, n);
    return b;
  }));
}
async function openPanel() {
  $('panel').showModal(); clearTimeout(idle); refresh();
  const list = (await navigator.mediaDevices?.enumerateDevices?.() ?? []).filter(d => d.kind === 'videoinput');
  $('cameras').replaceChildren(new Option('자동 (앞면)', ''), ...list.map((d, i) => new Option(d.label || `카메라 ${i + 1}`, d.deviceId)));
  $('cameras').value = settings.camera;
}

function wire() {
  for (const b of document.querySelectorAll('[data-home]')) b.onclick = home;
  $('shutter').onclick = shootAll;
  $('less').onclick = () => setCopies(copies - 1);
  $('more').onclick = () => setCopies(copies + 1);
  $('retake').onclick = () => begin(look.frame);
  $('print').onclick = print;
  $('save').onclick = () => strip.canvas.toBlob(b => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(b), download: `sticker_${Date.now()}.png` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });

  let hold;
  $('staff').onpointerdown = () => { hold = setTimeout(openPanel, 1000); };
  $('staff').onpointerup = $('staff').onpointerleave = $('staff').onpointercancel = () => clearTimeout(hold);
  $('staff').onkeydown = e => { if (e.key === 'Enter') openPanel(); };
  $('staff').oncontextmenu = e => e.preventDefault();
  $('closePanel').onclick = () => $('panel').close();
  $('panel').onclose = () => { applySchool(); resetIdle(); };
  $('clearQueue').onclick = () => pool.clearWaiting();
  $('cameras').onchange = e => { settings.camera = e.target.value; store('booth.settings', settings); stopCamera(); };
  $('full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();

  for (const i of document.querySelectorAll('[data-set]')) {
    const k = i.dataset.set, check = i.type === 'checkbox';
    if (check) i.checked = settings[k]; else i.value = settings[k];
    i.onchange = () => {
      let v = check ? i.checked : 'num' in i.dataset ? +i.value : i.value;
      if (i.type === 'number') { v = Math.round(Math.min(+i.max, Math.max(+i.min, v || +i.min))); i.value = v; }
      settings[k] = v; store('booth.settings', settings);
    };
  }
  for (const i of document.querySelectorAll('[data-school-set]')) {
    const k = i.dataset.schoolSet;
    i.value = schoolEdits[k] || SCHOOL[k];
    i.onchange = () => { schoolEdits[k] = i.value.trim(); store('booth.school', schoolEdits); applySchool(); };
  }
}

// 화면이 꺼지면 인쇄와 연결이 끊기므로 켜 둔다
async function stayAwake() { try { await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden) stayAwake(); });
addEventListener('beforeunload', e => { if (pool.queue.length || printers.some(p => p.state === 'busy')) e.preventDefault(); });

wire(); buildPrinterPanel(); stayAwake(); refresh();
await Promise.all([loadArt(), document.fonts.load('40px Title', '가A'), document.fonts.load('26px Print', '가A'), document.fonts.load('40px Head', '가A')]).catch(() => {});
applySchool();
if (!DEMO) for (const p of printers) if (p.opts.enabled) p.restore();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
