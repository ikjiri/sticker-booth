// 프린터 두 대를 다루는 파일.
//  A = YHK-17FA  : 블루투스 클래식(SPP) → 크롬의 Web Serial 사용
//  B = X6h-6304  : 저전력 블루투스(BLE) → 크롬의 Web Bluetooth 사용
export const WIDTH = 384; // 두 프린터 모두 한 줄에 점 384개 (약 48mm)
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 1. 그림 → 프린터 명령 ---------- */

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function crc8(data) {
  let c = 0;
  for (const b of data) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = c & 0x80 ? ((c << 1) ^ 7) & 255 : (c << 1) & 255;
  }
  return c;
}

const packet = (cmd, payload) =>
  Uint8Array.from([0x51, 0x78, cmd, 0, payload.length & 255, payload.length >> 8, ...payload, crc8(payload), 0xff]);

function packRow(bits, y, lsbFirst) {
  const row = new Uint8Array(WIDTH / 8), o = y * WIDTH;
  for (let x = 0; x < WIDTH; x++) if (bits[o + x]) row[x >> 3] |= lsbFirst ? 1 << (x & 7) : 128 >> (x & 7);
  return row;
}

function runLength(bits, y) {
  const out = [], o = y * WIDTH;
  let prev = bits[o], n = 0;
  const flush = () => {
    while (n > 127) { out.push((prev << 7) | 127); n -= 127; }
    if (n) out.push((prev << 7) | n);
  };
  for (let x = 0; x < WIDTH; x++) {
    if (bits[o + x] === prev) n++;
    else { flush(); prev = bits[o + x]; n = 1; }
  }
  flush();
  return out;
}

// X6h (TinyPrint 앱) 방식
export function buildX6h(img, { quality = 3, energy = 9500, speed = 10 } = {}) {
  const p = [
    packet(0xa4, [0x30 + quality]),
    packet(0xaf, [energy & 255, energy >> 8]),
    packet(0xbe, [0]),
    packet(0xbd, [speed]),
  ];
  for (let y = 0; y < img.h; y++) {
    const rle = runLength(img.bits, y);
    p.push(rle.length <= WIDTH / 8 ? packet(0xbf, rle) : packet(0xa2, packRow(img.bits, y, true)));
    if ((y + 1) % 200 === 0) p.push(packet(0xbd, [speed]));
  }
  p.push(packet(0xbd, [0]), packet(0xa1, [0x30, 0]), packet(0xa1, [0x30, 0]), packet(0xbd, [0]), packet(0xa3, [0]));
  return [{ data: join(p), wait: 0 }];
}

function rasterGSv0(img) {
  const rows = [Uint8Array.from([0x1d, 0x76, 0x30, 0, WIDTH / 8, 0, img.h & 255, img.h >> 8])];
  for (let y = 0; y < img.h; y++) rows.push(packRow(img.bits, y, false));
  return join(rows);
}

// YHK (Walk Print 앱) 방식 1 — 기본
export function buildYhk1(img, { density = 18 } = {}) {
  return [
    { data: Uint8Array.from([0x1b, 0x40]), wait: 500 },
    { data: Uint8Array.from([0x1d, 0x49, 0xf0, density]), wait: 500 },
    { data: rasterGSv0(img), wait: 300 },
    { data: Uint8Array.from([10, 10, 10, 10]), wait: 0 },
  ];
}

// YHK 방식 2 — 방식 1로 안 나올 때
export function buildYhk2(img, { density = 1 } = {}) {
  return [
    { data: Uint8Array.from([0x10, 0xff, 0x10, 0x03, 0x01]), wait: 100 },
    { data: join([
      Uint8Array.from([0x10, 0xff, 0xfe, 0x01, ...new Array(12).fill(0), 0x1b, 0x61, 0x01]),
      rasterGSv0(img),
      Uint8Array.from([0x1d, 0x0c, 0x10, 0xff, 0xfe, 0x45, 0x10, 0xff, 0x10, 0x00, density]),
    ]), wait: 0 },
  ];
}

// 진하기 0=연하게 1=보통 2=진하게
export function buildJob(dialect, img, level = 1) {
  if (dialect === 'x6h') return buildX6h(img, [{ quality: 2, energy: 7000 }, { quality: 3, energy: 9500 }, { quality: 5, energy: 14000 }][level]);
  if (dialect === 'yhk2') return buildYhk2(img, { density: level });
  return buildYhk1(img, { density: [12, 18, 25][level] });
}

/* ---------- 2. 연결 ---------- */

const withTimeout = (promise, ms, msg) => {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
};

class SerialLink {
  static get supported() { return 'serial' in navigator; }
  static async pick() { return new SerialLink(await navigator.serial.requestPort()); }
  static async remembered() {
    const ports = SerialLink.supported ? await navigator.serial.getPorts() : [];
    return ports.length === 1 ? new SerialLink(ports[0]) : null;
  }
  constructor(port) { this.port = port; this.label = '블루투스 클래식'; }
  async open() {
    if (this.port.writable) return;
    await withTimeout(this.port.open({ baudRate: 115200 }), 15000, '연결 시간이 지났어요');
    this.drain();
  }
  // 프린터가 보내는 답을 비워 줘야 통신이 막히지 않는다
  async drain() {
    try {
      this.reader = this.port.readable.getReader();
      while (!(await this.reader.read()).done);
    } catch { /* 연결이 끊긴 경우 */ } finally { this.reader?.releaseLock(); this.reader = null; }
  }
  async send(data, onProgress) {
    const writer = this.port.writable.getWriter();
    try {
      for (let i = 0; i < data.length; i += 1024) {
        await withTimeout(writer.write(data.slice(i, i + 1024)), 20000, '프린터가 응답하지 않아요');
        onProgress(Math.min(1024, data.length - i));
        await sleep(50);
      }
    } finally { writer.releaseLock(); }
  }
  async close() {
    try { await withTimeout(this.reader?.cancel() ?? Promise.resolve(), 2000, ''); } catch {}
    try { await withTimeout(this.port.close(), 3000, ''); } catch {}
  }
}

const u = n => `0000${n}-0000-1000-8000-00805f9b34fb`;
const BLE_SERVICES = [u('ae30'), u('af30'), u('ae3a'), u('ae00'), u('ff00'), u('ab00'), u('18f0'), '49535343-fe7d-4ae5-8fa9-9fafd205e455'];
const BLE_WRITERS = [u('ae01'), u('ae3b'), u('ff02'), u('ab01'), u('2af1'), '49535343-8841-43f4-a8d4-ecbe34729bb3'];

class BleLink {
  static get supported() { return 'bluetooth' in navigator; }
  static async pick() {
    return new BleLink(await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'X6' }, { namePrefix: 'YHK' }, { services: [u('ae30')] }, { services: [u('af30')] }],
      optionalServices: BLE_SERVICES,
    }));
  }
  static async remembered(id) {
    if (!id || !navigator.bluetooth?.getDevices) return null;
    const d = (await navigator.bluetooth.getDevices()).find(x => x.id === id);
    return d ? new BleLink(d) : null;
  }
  constructor(device) {
    this.device = device; this.label = device.name || 'BLE'; this.flags = 0; this.paused = false;
    device.addEventListener('gattserverdisconnected', () => { this.tx = null; this.onlost?.(); });
  }
  async open() {
    if (this.tx && this.device.gatt.connected) return;
    this.flags = 0; this.paused = false; this.tx = null;
    const server = await withTimeout(this.device.gatt.connect(), 15000, '연결 시간이 지났어요');
    const chars = [];
    for (const s of await server.getPrimaryServices()) chars.push(...await s.getCharacteristics());
    const tx = BLE_WRITERS.map(id => chars.find(c => c.uuid === id)).find(Boolean);
    if (!tx) throw new Error('인쇄 통로를 찾지 못했어요');
    for (const c of chars) if (c.properties.notify) {
      c.addEventListener('characteristicvaluechanged', e => this.onNotify(new Uint8Array(e.target.value.buffer)));
      try { await c.startNotifications(); } catch {}
    }
    this.tx = tx;
  }
  onNotify(d) {
    for (let i = 0; i + 6 < d.length; i++) {
      if (d[i] !== 0x51 || d[i + 1] !== 0x78) continue;
      if (d[i + 2] === 0xae) this.paused = d[i + 6] === 0x10;      // 잠깐 멈춤 / 다시 보내기
      if (d[i + 2] === 0xa3) this.flags = d[i + 6];                 // 용지·뚜껑·과열 상태
    }
  }
  problem() {
    if (this.flags & 1) return '용지가 없어요';
    if (this.flags & 2) return '뚜껑이 열려 있어요';
    if (this.flags & 4) return '과열됐어요. 잠시 쉬어야 해요';
    return '';
  }
  async send(data, onProgress) {
    let size = 180;
    for (let i = 0; i < data.length;) {
      for (let t = 0; this.paused; t += 30) {
        if (t > 60000) throw new Error(this.problem() || '프린터가 멈춰 있어요');
        await sleep(30);
      }
      if (!this.tx) throw new Error('연결이 끊겼어요');
      const part = data.slice(i, i + size);
      try {
        await withTimeout(this.tx.properties.writeWithoutResponse
          ? this.tx.writeValueWithoutResponse(part) : this.tx.writeValueWithResponse(part), 20000, '프린터가 응답하지 않아요');
      } catch (e) {
        if (i === 0 && size > 20 && this.tx) { size = 20; continue; } // 작은 단위만 받는 태블릿 대비
        throw e;
      }
      i += part.length; onProgress(part.length);
      await sleep(8);
    }
  }
  async close() { this.device.gatt.disconnect(); this.tx = null; }
}

const LINKS = { serial: SerialLink, ble: BleLink };

/* ---------- 3. 프린터 한 대 ---------- */

export class Printer {
  constructor(id, title, opts, notify) {
    Object.assign(this, { id, title, opts, notify, link: null, state: 'off', error: '', progress: 0, count: 0, retryAt: 0 });
  }
  set(state, error = '') { this.state = state; this.error = error; this.notify(); }
  get supported() { return LINKS[this.opts.transport].supported; }
  get usable() { return !!this.link && this.opts.enabled && (this.state === 'ready' || (this.state === 'error' && Date.now() > this.retryAt)); }

  attach(link) {
    this.link = link;
    link.onlost = () => { if (this.state === 'ready' && !this.opts.freshLink) this.fail('연결이 끊겼어요'); };
  }
  async connect() { // 버튼을 눌렀을 때만 호출할 수 있다 (브라우저 보안 규칙)
    if (this.state === 'busy' || this.state === 'connecting') return;
    const before = this.state, beforeErr = this.error;
    let link;
    try { link = await LINKS[this.opts.transport].pick(); }
    catch (e) { this.set(before, e.name === 'NotFoundError' ? beforeErr : e.message); return; }
    if (this.link) await this.link.close();
    this.attach(link);
    if (link.device) this.opts.deviceId = link.device.id;
    await this.open();
  }
  async restore() {
    try {
      const link = await LINKS[this.opts.transport].remembered(this.opts.deviceId);
      if (link) { this.attach(link); await this.open(); }
    } catch { /* 자동 연결 실패는 조용히 넘어간다 */ }
  }
  async open() {
    this.set('connecting');
    try { await this.link.open(); this.set('ready'); }
    catch (e) { await this.link.close(); this.fail(e.message); }
  }
  async disconnect() { const l = this.link; this.link = null; this.set('off'); await l?.close(); }
  fail(msg) { this.retryAt = Date.now() + 15000; this.set('error', msg); }

  async print(img, level, rowsPerSec) {
    this.progress = 0; this.set('busy');
    try {
      await this.link.open();
      const steps = buildJob(this.opts.dialect, img, level);
      const total = steps.reduce((n, s) => n + s.data.length, 0), start = Date.now();
      let sent = 0;
      for (const s of steps) {
        await this.link.send(s.data, n => { sent += n; this.progress = sent / total; this.notify(); });
        await sleep(s.wait);
      }
      // 다 보낸 뒤에도 종이가 나오는 중이므로, 예상 시간이 지나야 다음 장을 받는다
      await sleep(Math.max(1500, (img.h / rowsPerSec) * 1000 - (Date.now() - start) + 1000));
      const bad = this.link.problem?.();
      if (bad) throw new Error(bad);
      this.count++;
      if (this.opts.freshLink) await this.link.close();
      this.set('ready');
    } catch (e) {
      await this.link?.close();
      this.fail(e.message || '인쇄하지 못했어요');
      throw e;
    }
  }
}

/* ---------- 4. 대기열: 두 대에 나눠 주기 ---------- */

export class Pool {
  constructor(printers, settings, notify) {
    Object.assign(this, { printers, settings, notify, queue: [] });
    setInterval(() => this.pump(), 1000);
  }
  add(img, tag) {
    const job = { img, tag, state: 'waiting', printer: null };
    this.queue.push(job); this.pump();
    return job;
  }
  clearWaiting() { for (const j of this.queue) j.state = 'cancelled'; this.queue = []; this.notify(); }
  next() {
    const free = this.printers.filter(p => p.usable);
    if (this.settings.mode === 'backup') {
      const main = this.printers[0];
      const mainAlive = main.link && main.opts.enabled && main.state !== 'error' && main.state !== 'off';
      if (mainAlive) return free.includes(main) ? main : null;
    }
    // 정상인 프린터 우선, 그다음 적게 인쇄한 쪽
    return free.sort((a, b) => (a.state === 'error') - (b.state === 'error') || a.count - b.count)[0];
  }
  pump() {
    let p;
    while (this.queue.length && (p = this.next())) this.run(p, this.queue.shift());
  }
  async run(p, job) {
    job.state = 'printing'; job.printer = p;
    try { await p.print(job.img, this.settings.level, this.settings.rowsPerSec); job.state = 'done'; }
    catch { job.state = 'waiting'; job.printer = null; this.queue.unshift(job); } // 다른 프린터가 이어받는다
    this.notify(); this.pump();
  }
}
