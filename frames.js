// 사진 띠(2컷) 디자인. 모든 프레임은 폭 384점 흑백으로 그립니다.
// 프레임 하나의 구성 (숫자는 점 개수, 8점 = 1mm)
//   shotH  : 사진 한 컷의 높이        top / mid / bottom : 위, 두 컷 사이, 아래 여백
//   head   : 위 여백 그리기           between / foot     : 사이, 아래 여백 그리기 (y = 시작 위치)
//   over   : 사진 위에 겹치는 그림 (촬영 화면에도 보임, i = 0 첫째 컷, 1 둘째 컷)
//   guide  : 촬영할 때 보여 줄 안내
import { WIDTH as W } from './printer.js';
import { applyFilter, dotsToImage } from './filters.js';

export const CUTS = 2, SHOT_W = 352;
const PAD = 16;
const T = 'Title, sans-serif';

// 바탕 무늬 (프레임 바꾸기). 새 무늬는 SKINS 에 { id, name, tile, draw } 를 추가하면 된다.
// draw 는 tile × tile 크기의 흰 칸에 검은 그림을 그리고, 그 칸이 바둑판처럼 반복된다.
const both = (n, f) => c => { f(c, n / 4, n / 4); f(c, n * 3 / 4, n * 3 / 4); }; // 엇갈리게 두 개
export const SKINS = [
  { id: 'white', name: '흰색' },
  { id: 'black', name: '검정', tile: 8, draw: c => c.fillRect(0, 0, 8, 8) },
  { id: 'dots', name: '물방울', tile: 20, draw: both(20, (c, x, y) => { c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); }) },
  { id: 'hatch', name: '빗금', tile: 14, draw: c => { c.lineWidth = 4; for (const d of [-14, 0, 14]) { c.beginPath(); c.moveTo(d - 2, 16); c.lineTo(d + 16, -2); c.stroke(); } } },
  { id: 'cross', name: 'X자', tile: 24, draw: both(24, (c, x, y) => { c.lineWidth = 3; c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x + 4, y + 4); c.moveTo(x + 4, y - 4); c.lineTo(x - 4, y + 4); c.stroke(); }) },
  { id: 'check', name: '체크', tile: 16, draw: c => { c.fillRect(0, 0, 8, 8); c.fillRect(8, 8, 8, 8); } },
  { id: 'heart', name: '하트', tile: 28, draw: both(28, (c, x, y) => { c.beginPath(); c.moveTo(x, y + 6); c.bezierCurveTo(x - 11, y - 2, x - 5, y - 9, x, y - 3); c.bezierCurveTo(x + 5, y - 9, x + 11, y - 2, x, y + 6); c.fill(); }) },
  { id: 'star', name: '별', tile: 28, draw: both(28, (c, x, y) => { c.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, d = i % 2 ? 3 : 7; c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } c.fill(); }) },
];
let skin = 'white'; // 지금 그리는 중인 바탕
function paintSkin(c, h) {
  const k = SKINS.find(x => x.id === skin);
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, h);
  if (!k?.draw) return;
  const t = Object.assign(document.createElement('canvas'), { width: k.tile, height: k.tile });
  k.draw(t.getContext('2d')); c.fillStyle = c.createPattern(t, 'repeat'); c.fillRect(0, 0, W, h);
}
// 무늬 위에서도 그림과 글자가 보이도록 까는 흰 판
const plate = (c, x, y, w, h) => { if (skin !== 'white') { c.fillStyle = '#fff'; c.fillRect(x, y, w, h); } };

// 인쇄용 글자. 도트 폰트라서 크기는 13의 배수, 위치는 정수로 맞춰야 획이 또렷하다.
const P = 'Print, Title, sans-serif', DOT = 13;
function text(c, s, x, y, size, { align = 'center', color = '#000', max = 350 } = {}) {
  size = Math.max(DOT, Math.round(size / DOT) * DOT);
  c.font = `${size}px ${P}`;
  while (size > DOT && c.measureText(s).width > max) c.font = `${size -= DOT}px ${P}`;
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  const m = c.measureText(s), left = align === 'center' ? x - m.width / 2 : align === 'right' ? x - m.width : x;
  const up = m.actualBoundingBoxAscent, down = m.actualBoundingBoxDescent, base = Math.round(y + (up - down) / 2);
  if (color === '#000' && skin === 'black') color = '#fff';
  else if (color === '#000') m.width > 340 ? plate(c, 0, base - up - 7, W, up + down + 40) : plate(c, Math.round(left) - 6, base - up - 5, Math.ceil(m.width) + 12, up + down + 10);
  c.fillStyle = color;
  c.fillText(s, Math.round(left), base);
}
const line = (c, x1, y1, x2, y2, w = 2, dash = []) => {
  c.setLineDash([]);
  if (skin !== 'white') { c.strokeStyle = '#fff'; c.lineWidth = w + 6; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
  c.strokeStyle = '#000'; c.lineWidth = w; c.setLineDash(dash);
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]);
};
const black = (c, x, y, w, h) => { c.fillStyle = '#000'; c.fillRect(x, y, w, h); };

// 이미지 조각 (art-이름.png). 인쇄 크기에 딱 맞춰 만들어 두었으니 확대·축소하지 않는다.
const NAMES = ['emblem', 'bird1', 'bird2', 'teacher1', 'teacher2', 'vest', 'polo', 'gym', 'jacket', 'track', 'pants', 'skirt', 'stage', 'tree', 'block', 'domino1', 'domino2', 'domino3', 'school'];
const art = {};
export const loadArt = () => Promise.all(NAMES.map(async n => {
  const im = new Image(); im.src = `art-${n}.png`; await im.decode(); art[n] = im;
}));
const halos = {};
function put(c, n, x, y) {
  const im = art[n]; if (!im) return;
  x = Math.round(x); y = Math.round(y);
  if (skin !== 'white' && !n.startsWith('teacher')) { // 그림 둘레에 흰 테두리
    if (!halos[n]) {
      const h = halos[n] = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }), k = h.getContext('2d');
      k.drawImage(im, 0, 0); k.globalCompositeOperation = 'source-in'; k.fillStyle = '#fff'; k.fillRect(0, 0, im.width, im.height);
    }
    for (let a = 0; a < 16; a++) c.drawImage(halos[n], x + Math.round(Math.cos(a * Math.PI / 8) * 4), y + Math.round(Math.sin(a * Math.PI / 8) * 4));
  }
  c.drawImage(im, x, y);
}

// 빨랫줄에 옷을 가운데 정렬로 건다. items = [이름, 가운데 x]
function clothesline(c, y, items) {
  const sag = x => y + 10 * (1 - ((x - W / 2) / (W / 2)) ** 2);
  for (const [color, w] of skin === 'white' ? [['#000', 3]] : [['#fff', 9], ['#000', 3]]) {
    c.strokeStyle = color; c.lineWidth = w; c.beginPath();
    for (let x = 0; x <= W; x += 4) c.lineTo(x, sag(x));
    c.stroke();
  }
  for (const [n, x] of items) {
    if (!art[n]) continue;
    put(c, n, x - art[n].width / 2, sag(x) + 3);
    for (const dx of [-15, 15]) { // 집게
      c.fillStyle = '#fff'; c.fillRect(x + dx - 5, sag(x + dx) - 9, 10, 22);
      c.strokeStyle = '#000'; c.lineWidth = 2; c.strokeRect(x + dx - 4, sag(x + dx) - 8, 8, 20);
    }
  }
}

export const FRAMES = [
  { id: 'ticket', name: '매홀제', shotH: 288, top: 118, mid: 10, bottom: 128,
    head(c, s) {
      black(c, 0, 0, W, 58);
      text(c, '축제 입장권', W / 2, 31, 38, { color: '#fff' });
      text(c, s.festival, 16, 86, 32, { align: 'left', max: 230 });
      text(c, 'No.' + s.no, W - 16, 86, 24, { align: 'right', max: 110 });
    },
    foot(c, y, s) {
      line(c, 0, y + 20, W, y + 20, 3, [8, 7]);
      text(c, s.name, 16, y + 54, 30, { align: 'left', max: 200 });
      text(c, s.date, 16, y + 90, 24, { align: 'left' });
      plate(c, 228, y + 30, 148, 82);
      let x = 236; // 장식용 막대 무늬 (스캔되지 않음)
      for (const n of [3, 1, 2, 4, 1, 3, 2, 1, 4, 2, 1, 3, 2, 4, 1, 2]) { black(c, x, y + 38, n * 1.8, 66); x += n * 1.8 + 4; if (x > 362) break; }
    } },

  { id: 'osan', name: '오산 매홀중', shotH: 288, top: 138, mid: 10, bottom: 306,
    head(c, s) {
      put(c, 'emblem', 16, 10);
      text(c, s.name, 252, 50, 44, { max: 220 });
      line(c, 148, 79, W - 16, 79, 3);
      text(c, s.festival, 252, 106, 34, { max: 220 });
    },
    foot(c, y, s) {
      plate(c, 0, y, W, 122);
      if (art.school) put(c, 'school', (W - art.school.width) / 2, y + 8);
      put(c, 'bird1', 10, y + 122); put(c, 'bird2', W - 102, y + 122);
      text(c, '오산', 218, y + 166, 39, { max: 122 });
      text(c, '매홀중', 218, y + 212, 39, { max: 122 });
      text(c, s.date, W / 2, y + 286, 26);
    } },

  { id: 'teacher', name: '익성쌤과 찰칵', shotH: 320, top: 16, mid: 12, bottom: 104,
    guide: ['왼쪽 빈자리에 서 주세요', '선생님 옆에 서서 어깨동무해 보세요'], free: [0.3, 0.66],
    extraSec: [0, 2], // 둘째 컷은 자리를 옮길 시간을 2초 더 준다
    head() {},
    over(c, w, h, i) { if (i) put(c, 'teacher2', 0, h - 312); else put(c, 'teacher1', w - 311, h - 300); },
    hint(c, w, h, i) { // 촬영 화면에만 보이는 안내. 사진과 인쇄물에는 들어가지 않는다
      if (i !== 1) return;
      c.strokeStyle = '#0b2f66'; c.lineWidth = 7; c.strokeRect(155, 206, 136, h - 214);
      c.strokeStyle = '#fff'; c.lineWidth = 3; c.strokeRect(155, 206, 136, h - 214);
      ['이곳에 서서', '어깨동무 해봐요!'].forEach((t, n) => {
        c.font = `18px ${T}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
        c.strokeStyle = '#0b2f66'; c.lineWidth = 6; c.strokeText(t, 223, 248 + n * 28);
        c.fillStyle = '#fff'; c.fillText(t, 223, 248 + n * 28);
      });
    },
    foot(c, y, s) {
      text(c, '익성쌤과 찰칵', W / 2, y + 38, 44);
      text(c, `${s.name} ${s.festival} ${s.date}`, W / 2, y + 80, 26, { max: 376 });
    } },

  { id: 'uniform', name: '교복데이', shotH: 288, top: 186, mid: 10, bottom: 190,
    head(c) {
      text(c, '교복데이', W / 2, 32, 52);
      clothesline(c, 66, [['vest', 66], ['polo', 192], ['gym', 318]]);
    },
    foot(c, y, s) {
      clothesline(c, y + 18, [['jacket', 58], ['skirt', 154], ['pants', 240], ['track', 326]]);
      text(c, `${s.name} ${s.festival} ${s.date}`, W / 2, y + 170, 26, { max: 376 });
    } },

  { id: 'yearend', name: '학년말 프로그램', shotH: 288, top: 140, mid: 84, bottom: 284,
    head(c) {
      put(c, 'block', 8, 16); put(c, 'tree', W - 92, 24);
      text(c, '학년말', 206, 50, 48, { max: 160 }); text(c, '프로그램', 206, 98, 42, { max: 160 });
    },
    between(c, y) { // 왼쪽부터 차례로 쓰러지는 도미노
      plate(c, 0, y, W, 84);
      line(c, 0, y + 74, W, y + 74, 3);
      [36, 30, 23, 15, 7, 0, 0, 0, 0].forEach((deg, i) => {
        const im = art['domino' + (i % 3 + 1)]; if (!im) return;
        c.save(); c.translate(22 + i * 41 + im.width / 2, y + 73); c.rotate(deg * Math.PI / 180);
        c.drawImage(im, -im.width, -im.height); c.restore();
      });
    },
    foot(c, y, s) {
      plate(c, 0, y, W, 244);
      if (art.stage) c.drawImage(art.stage, 14, 0, W, 236, 0, y + 6, W, 236);
      text(c, `${s.name} ${s.festival} ${s.date}`, W / 2, y + 264, 26, { max: 376 });
    } },
];

export const frameOf = id => FRAMES.find(x => x.id === id) || FRAMES[0];

// 완성된 띠를 만들어 { canvas, img:{bits,h} } 로 돌려준다
export function makeStrip(shots, { frame, filter, look = 'white', brightness, school }) {
  const f = frameOf(frame), w = SHOT_W, h = f.shotH;
  const total = f.top + shots.length * h + (shots.length - 1) * f.mid + f.bottom;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: total });
  const c = canvas.getContext('2d', { willReadFrequently: true });
  skin = look; paintSkin(c, total);
  f.head(c, school);
  let y = f.top;
  shots.forEach((shot, i) => {
    if (i) { f.between?.(c, y, school); y += f.mid; }
    c.putImageData(dotsToImage(applyFilter(shot, filter, brightness), w, h), PAD, y);
    c.strokeStyle = '#000'; c.lineWidth = 2; c.strokeRect(PAD, y, w, h);
    y += h;
  });
  f.foot(c, y, school);
  skin = 'white';
  // 글자 가장자리의 회색을 없애고 순수한 흑백 점으로 확정
  const d = c.getImageData(0, 0, W, total), bits = new Uint8Array(W * total);
  for (let i = 0; i < bits.length; i++) bits[i] = d.data[i * 4 + 1] < 140 ? 1 : 0;
  c.putImageData(dotsToImage(bits, W, total), 0, 0);
  return { canvas, img: { bits, h: total } };
}

// 시험 인쇄: 이름표 + 명암 단계 + 1점 간격 줄
export function testPage(title) {
  const H2 = 210, canvas = Object.assign(document.createElement('canvas'), { width: W, height: H2 });
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H2);
  text(c, `프린터 ${title}`, W / 2, 34, 44);
  const g = c.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#000'); g.addColorStop(1, '#fff');
  c.fillStyle = g; c.fillRect(0, 70, W, 90);
  const bits = applyFilter(canvas, 'plain', 0);
  for (let y = 172; y < 200; y++) for (let x = 0; x < W; x++) bits[y * W + x] = x < W / 2 ? x & 1 : y & 1;
  return { bits, h: H2 };
}
