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

function text(c, s, x, y, size, { font = T, align = 'center', color = '#000', max = 350 } = {}) {
  c.font = `${size}px ${font}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = color;
  while (size > 12 && c.measureText(s).width > max) c.font = `${--size}px ${font}`;
  c.fillText(s, x, y);
}
const line = (c, x1, y1, x2, y2, w = 2, dash = []) => {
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
const put = (c, n, x, y) => { if (art[n]) c.drawImage(art[n], Math.round(x), Math.round(y)); };

// 빨랫줄에 옷을 가운데 정렬로 건다. items = [이름, 가운데 x]
function clothesline(c, y, items) {
  const sag = x => y + 10 * (1 - ((x - W / 2) / (W / 2)) ** 2);
  c.strokeStyle = '#000'; c.lineWidth = 3; c.beginPath();
  for (let x = 0; x <= W; x += 4) c.lineTo(x, sag(x));
  c.stroke();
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
      if (art.school) put(c, 'school', (W - art.school.width) / 2, y + 8);
      put(c, 'bird1', 10, y + 122); put(c, 'bird2', W - 102, y + 122);
      text(c, '오산', 220, y + 164, 46, { max: 116 });
      text(c, '매홀중', 220, y + 210, 40, { max: 116 });
      text(c, s.date, W / 2, y + 286, 26);
    } },

  { id: 'teacher', name: '익성쌤과 찰칵', shotH: 320, top: 72, mid: 10, bottom: 56,
    guide: ['왼쪽 빈자리에 서 주세요', '이번에는 오른쪽에 서 주세요'], free: [0.3, 0.7],
    head(c) { text(c, '익성쌤과 찰칵', W / 2, 38, 48); },
    over(c, w, h, i) { if (i) put(c, 'teacher2', 0, h - 300); else put(c, 'teacher1', w - 311, h - 300); },
    foot(c, y, s) { text(c, `${s.name} ${s.festival} ${s.date}`, W / 2, y + 28, 24); } },

  { id: 'uniform', name: '교복데이', shotH: 288, top: 186, mid: 10, bottom: 190,
    head(c) {
      text(c, '교복데이', W / 2, 30, 48);
      clothesline(c, 66, [['vest', 66], ['polo', 192], ['gym', 318]]);
    },
    foot(c, y, s) {
      clothesline(c, y + 18, [['jacket', 58], ['skirt', 154], ['pants', 240], ['track', 326]]);
      text(c, `${s.name} ${s.festival} ${s.date}`, W / 2, y + 172, 24);
    } },

  { id: 'yearend', name: '학년말 프로그램', shotH: 288, top: 140, mid: 84, bottom: 284,
    head(c) {
      put(c, 'block', 8, 16); put(c, 'tree', W - 92, 24);
      text(c, '학년말', 206, 50, 48, { max: 160 }); text(c, '프로그램', 206, 98, 42, { max: 160 });
    },
    between(c, y) { // 왼쪽부터 차례로 쓰러지는 도미노
      line(c, 0, y + 74, W, y + 74, 3);
      [36, 30, 23, 15, 7, 0, 0, 0, 0].forEach((deg, i) => {
        const im = art['domino' + (i % 3 + 1)]; if (!im) return;
        c.save(); c.translate(22 + i * 41 + im.width / 2, y + 73); c.rotate(deg * Math.PI / 180);
        c.drawImage(im, -im.width, -im.height); c.restore();
      });
    },
    foot(c, y, s) {
      if (art.stage) c.drawImage(art.stage, 14, 0, W, 236, 0, y + 6, W, 236);
      text(c, `${s.name} ${s.festival} ${s.date}`, W / 2, y + 264, 24);
    } },
];

export const STAMPS = [
  { id: 'none', name: '없음' },
  { id: 'good', name: '참 잘했어요', lines: ['참 잘', '했어요'] },
  { id: 'attend', name: '개근상', lines: ['개근', '상'] },
];

function seal(c, cx, cy, lines) {
  c.save(); c.translate(cx, cy); c.rotate(-0.16); c.scale(0.84, 0.84);
  c.beginPath();
  for (let i = 0; i <= 72; i++) {
    const a = i / 72 * Math.PI * 2, r = 53 + 4 * Math.cos(a * 12);
    c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#000'; c.lineWidth = 4; c.stroke();
  c.beginPath(); c.arc(0, 0, 43, 0, 7); c.lineWidth = 2; c.stroke();
  lines.forEach((t, i) => text(c, t, 0, (i - (lines.length - 1) / 2) * 30 + 2, 29, { max: 78 }));
  c.restore();
}

export const frameOf = id => FRAMES.find(x => x.id === id) || FRAMES[0];

// 완성된 띠를 만들어 { canvas, img:{bits,h} } 로 돌려준다
export function makeStrip(shots, { frame, filter, stamp, brightness, school }) {
  const f = frameOf(frame), w = SHOT_W, h = f.shotH;
  const total = f.top + shots.length * h + (shots.length - 1) * f.mid + f.bottom;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: total });
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, total);
  f.head(c, school);
  let y = f.top;
  shots.forEach((shot, i) => {
    if (i) { f.between?.(c, y, school); y += f.mid; }
    c.putImageData(dotsToImage(applyFilter(shot, filter, brightness), w, h), PAD, y);
    c.strokeStyle = '#000'; c.lineWidth = 2; c.strokeRect(PAD, y, w, h);
    y += h;
  });
  f.foot(c, y, school);
  const st = STAMPS.find(x => x.id === stamp);
  if (st?.lines) seal(c, W - 68, y - 50, st.lines);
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
