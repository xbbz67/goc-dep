// Tìm khung hình đẹp và bám theo nó. Chạy hoàn toàn trên máy, không gọi mạng.
// Mọi toạ độ trả về là tỉ lệ 0..1 so với khung ngắm.

export const W = 72, H = 96;

export function toGray(rgba) {
  const g = new Float32Array(rgba.length / 4);
  for (let i = 0; i < g.length; i++)
    g[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return g;
}

// Độ nổi bật: màu khác với trung bình cảnh + rực màu + nhiều chi tiết.
function saliency(rgba, gray) {
  const n = W * H, mean = [0, 0, 0], s = new Float32Array(n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) mean[c] += rgba[i * 4 + c] / n;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    const contrast = Math.hypot(r - mean[0], g - mean[1], b - mean[2]);
    const colour = Math.max(r, g, b) - Math.min(r, g, b);
    const edge = Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + W] - gray[i - W]);
    s[i] = contrast + 0.4 * colour + 0.8 * edge;
  }
  // Bỏ phần nền để chỉ giữ vùng thật sự nổi bật.
  const avg = s.reduce((a, v) => a + v, 0) / n;
  for (let i = 0; i < n; i++) s[i] = Math.max(0, s[i] - avg);
  return s;
}

// Đường chân trời: hàng có thay đổi sáng tối đồng đều nhất theo chiều ngang.
function findHorizon(gray) {
  let best = 0, row = -1;
  for (let y = 8; y < H - 8; y++) {
    let sum = 0, abs = 0;
    for (let x = 0; x < W; x++) {
      const d = gray[(y + 1) * W + x] - gray[(y - 1) * W + x];
      sum += d; abs += Math.abs(d);
    }
    const score = Math.abs(sum) / W * (Math.abs(sum) / (abs + 1));
    if (score > best) { best = score; row = y; }
  }
  return best > 10 ? row : -1;
}

const near = (d, width) => Math.exp(-(d * d) / (2 * width * width));

// Công thức bố cục theo loại chủ thể: [tên, chủ thể chiếm bao nhiêu khung, tâm ngang, tâm dọc, phần thân lấy].
const RECIPES = {
  person: [
    ['toàn thân, lệch phải', .62, .667, .58], ['toàn thân, lệch trái', .62, .333, .58],
    ['toàn thân, chính giữa', .74, .5, .54], ['nửa người', .8, .5, .58, .55],
    ['nửa người, lệch 1/3', .7, .62, .6, .55], ['nhỏ giữa cảnh rộng', .38, .5, .68],
  ],
  food: [
    ['cận món', .72, .5, .5], ['chừa trống bên trái', .42, .667, .5], ['chừa trống phía trên', .45, .5, .66],
    ['góc 1/3 trên', .38, .64, .36], ['góc 1/3 dưới', .38, .36, .64],
  ],
  animal: [
    ['cận mặt', .8, .5, .55, .6], ['chính giữa', .66, .5, .54], ['lệch phải', .5, .64, .58], ['lệch trái', .5, .36, .58],
  ],
  thing: [
    ['chính giữa', .66, .5, .52], ['lệch phải 1/3', .45, .65, .58], ['lệch trái 1/3', .45, .35, .58], ['chừa trống phía trên', .42, .5, .68],
  ],
};

// Target frame that puts the subject where the recipe wants it. It may reach outside the
// current view: the user pans there. Null when it is too far away or the subject is too close.
function place(s, [label, fill, ax, ay, part = 1]) {
  const h = s.h * part, y = s.y - s.h / 2 + h / 2;
  let size = Math.max(0.45, h / fill, s.w / Math.max(fill, .8));
  if (size > 1.3) return null;
  size = Math.min(1, size);
  const f = { x: s.x - size * ax, y: y - size * ay, w: size, h: size, reason: `${s.name}: ${label}` };
  return reachable(f) ? f : null;
}

function reachable(f) {
  if (Math.abs(f.x + f.w / 2 - .5) > 0.42 || Math.abs(f.y + f.h / 2 - .5) > 0.42) return false;
  const c = clip(f);
  return c.w > 0.3 && c.h > 0.3; // enough visible area to track
}
function clip(f) {
  const x = Math.max(0, f.x), y = Math.max(0, f.y);
  return { x, y, w: Math.min(1, f.x + f.w) - x, h: Math.min(1, f.y + f.h) - y };
}

function union(list) {
  const l = Math.min(...list.map(s => s.x - s.w / 2)), r = Math.max(...list.map(s => s.x + s.w / 2));
  const t = Math.min(...list.map(s => s.y - s.h / 2)), b = Math.max(...list.map(s => s.y + s.h / 2));
  return { x: (l + r) / 2, y: (t + b) / 2, w: r - l, h: b - t };
}

function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return w * h / (a.w * a.h + b.w * b.h - w * h);
}

// Trả về tối đa 6 góc khác nhau, góc nên chụp nhất đứng đầu.
// subjects: do vision.js tìm ra, chủ thể chính đứng đầu. picked: người dùng tự chạm chọn chủ thể đó.
export function suggest(rgba, subjects = [], picked = false) {
  const gray = toGray(rgba), ideas = [], main = subjects[0];
  if (main) {
    const group = subjects.filter(s => s.kind === main.kind && (s.kind !== 'thing' || s.name === main.name)
      && s.weight > 0.35 * main.weight);
    const both = !picked && group.length > 1 && place({ ...union(group), name: 'cả nhóm' }, ['đủ hết trong khung', .82, .5, .52]);
    const own = RECIPES[main.kind].map(r => place(main, r)).filter(Boolean);
    if (both) ideas.push(both);
    ideas.push(...own);
    if (!own.length) {
      const back = { x: main.x - .5, y: main.y - .5, w: 1, h: 1, reason: main.name + ': hơi gần, lùi lại một bước' };
      if (reachable(back)) ideas.push(back);
    }
    if (!picked && group[1]?.weight > 0.6 * main.weight)
      ideas.push(...RECIPES[main.kind].slice(0, 2).map(r => place(group[1], r)).filter(Boolean));
  } else if (isLandscape(gray)) {
    ideas.push(...scan(rgba, gray).filter(f => f.line > 0.6).map(f => ({ ...f, reason: 'phong cảnh: chân trời ở 1/3' })));
  }
  const out = [];
  for (const i of ideas) {
    if (out.length < (main ? 6 : 2) && out.every(o => overlap(o, i) < 0.7)) out.push({ ...i, gray });
  }
  return out;
}

// Chỉ coi là phong cảnh khi nửa trên giống bầu trời: sáng hơn và ít chi tiết hơn hẳn nửa dưới.
function isLandscape(gray) {
  const row = findHorizon(gray);
  if (row < H * .2 || row > H * .85) return false;
  const stat = (y0, y1) => {
    let light = 0, edge = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      light += gray[i]; edge += Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + W] - gray[i - W]); n++;
    }
    return { light: light / n, edge: edge / n };
  };
  const sky = stat(1, row - 2), land = stat(row + 2, H - 1);
  return sky.light > land.light + 8 && sky.edge < 9 && sky.edge < 0.75 * land.edge + 1;
}

// Chấm điểm mọi khung theo màu sắc, chi tiết, đường chân trời.
function scan(rgba, gray) {
  const sal = saliency(rgba, gray), horizon = findHorizon(gray), all = [];
  const total = sal.reduce((a, v) => a + v, 0) || 1;
  for (const scale of [0.6, 0.7, 0.8]) {
    const w = Math.round(W * scale), h = Math.round(H * scale);
    for (let y = 0; y <= H - h; y += 3) for (let x = 0; x <= W - w; x += 3) {
      let sum = 0, cx = 0, cy = 0;
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
        const v = sal[j * W + i];
        sum += v; cx += v * i; cy += v * j;
      }
      if (!sum) continue;
      cx = (cx / sum - x) / w; cy = (cy / sum - y) / h;
      const dx3 = Math.min(Math.abs(cx - 1 / 3), Math.abs(cx - 2 / 3));
      const dy3 = Math.min(Math.abs(cy - 1 / 3), Math.abs(cy - 2 / 3));
      const thirds = near(Math.hypot(dx3, dy3), 0.1);
      const centre = 0.8 * near(Math.hypot(cx - 0.5, cy - 0.5), 0.08);
      let line = 0;
      if (horizon > y && horizon < y + h) {
        const p = (horizon - y) / h;
        line = near(Math.min(Math.abs(p - 1 / 3), Math.abs(p - 2 / 3)), 0.06);
        if (p < 0.12 || p > 0.88) line = -0.5; // chân trời sát mép trông như bị cắt
      }
      const kept = sum / total;                    // giữ được bao nhiêu phần nổi bật
      const density = Math.min(kept / (scale * scale), 2) / 2; // và loại được bao nhiêu phần thừa
      const score = 1.1 * kept + 0.9 * density + 0.5 * Math.max(thirds, centre) + 0.5 * line;
      all.push({
        score, line, x: x / W, y: y / H, w: w / W, h: h / H,
        reason: line > 0.6 ? '\u0111\u01b0\u1eddng ngang \u1edf 1/3 khung'
          : thirds > centre ? 'chủ thể ở điểm 1/3' : 'chủ thể ở giữa',
      });
    }
  }
  return all.sort((a, b) => b.score - a.score);
}

// Bám vùng đã chọn bằng cách so khớp mẫu quanh vị trí trước đó.
export function createTracker(target, dx = 0, dy = 0) {
  const seen = clip(target), ox = target.x - seen.x, oy = target.y - seen.y;
  const w = Math.min(W, Math.round(seen.w * W)), h = Math.min(H, Math.round(seen.h * H));
  const sx = Math.min(W - w, Math.round(seen.x * W)), sy = Math.min(H - h, Math.round(seen.y * H));
  let x = sx + Math.round(dx * W), y = sy + Math.round(dy * H);
  const tpl = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
    tpl[j * w + i] = target.gray[(sy + j) * W + sx + i];

  function error(gray, px, py) {
    // Khung có thể tràn mép: chỉ so phần còn nhìn thấy.
    let n = 0, ma = 0, mb = 0;
    const i0 = Math.max(0, -px), i1 = Math.min(w, W - px);
    const j0 = Math.max(0, -py), j1 = Math.min(h, H - py);
    for (let j = j0; j < j1; j += 2) for (let i = i0; i < i1; i += 2) {
      ma += tpl[j * w + i]; mb += gray[(py + j) * W + px + i]; n++;
    }
    if (n < w * h / 10) return Infinity;
    const shift = (mb - ma) / n; // bù khi máy tự đổi sáng
    let e = 0;
    for (let j = j0; j < j1; j += 2) for (let i = i0; i < i1; i += 2)
      e += Math.abs(gray[(py + j) * W + px + i] - tpl[j * w + i] - shift);
    return e / n;
  }

  return gray => {
    let bx = x, by = y, be = error(gray, x, y);
    for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
      const e = error(gray, x + dx, y + dy);
      if (e < be) { be = e; bx = x + dx; by = y + dy; }
    }
    x = bx; y = by;
    return { x: x / W + ox, y: y / H + oy, w: target.w, h: target.h, lost: be > 28 };
  };
}
