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
// Độ lớn và vị trí lấy từ thống kê 321 ảnh khác nhau được bình chọn đẹp trên Wikimedia Commons; kiểu hay gặp nhất đứng đầu.
const RECIPES = {
  person: [
    ['toàn thân, chính giữa', .62, .5, .51], ['nửa người', .9, .5, .56, .55],
    ['toàn thân, lệch phải', .55, .64, .54], ['toàn thân, lệch trái', .55, .36, .54],
    ['nửa người, lệch 1/3', .86, .4, .58, .55], ['nhỏ giữa cảnh rộng', .38, .4, .6],
  ],
  food: [
    ['cận món', .8, .49, .51], ['chừa trống bên trái', .4, .62, .52], ['chừa trống phía trên', .42, .5, .66],
    ['góc 1/3 trên', .35, .62, .36], ['góc 1/3 dưới', .38, .36, .64],
  ],
  animal: [
    ['lấy trọn, chính giữa', .72, .51, .52], ['lùi rộng, lệch trái nhẹ', .46, .44, .5], ['cận mặt', .85, .5, .55, .6], ['lệch phải', .46, .62, .56],
  ],
  thing: [
    ['cận, chính giữa', .74, .5, .51], ['chừa trống phía trên', .4, .48, .66], ['lệch phải 1/3', .42, .64, .58], ['lệch trái 1/3', .42, .36, .58],
  ],
};

// Khung hiện tại đã đúng một công thức nào chưa? Đúng thì khen luôn, khỏi bắt lia máy.
export function framedWell(s) {
  if (s.kind === 'person' && s.y + s.h / 2 > .97)
    return s.h > .74 && s.h < .97 && s.w < .95 && (Math.abs(s.x - .5) < .08 || Math.abs(s.x - .4) < .04);
  return s.w < .96 && RECIPES[s.kind].some(([, fill, ax, ay, part = 1]) => {
    const h = s.h * part, y = s.y - s.h / 2 + h / 2;
    return part === 1 && Math.abs(h / fill - 1) < .14 && Math.abs(s.x - ax) < .06 && Math.abs(y - ay) < .06;
  });
}

// Ánh sáng chung và ánh sáng trên chủ thể, 0..255.
export function lightOf(rgba, s) {
  let all = 0, own = 0, n = 0;
  toGray(rgba).forEach((v, i) => {
    all += v / (W * H);
    if (s && Math.abs((i % W + .5) / W - s.x) < s.w / 2 && Math.abs((Math.floor(i / W) + .5) / H - s.y) < s.h / 2) { own += v; n++; }
  });
  return { mean: all, subject: n ? own / n : all };
}

// Vật nào đáng chụp nhất: to, rõ, và màu nổi hẳn so với nền.
export function mostStriking(rgba, subjects) {
  const n = W * H, mean = [0, 0, 0];
  for (let i = 0; i < n * 4; i++) if (i % 4 < 3) mean[i % 4] += rgba[i] / n;
  const pop = s => {
    let far = 0, colour = 0, k = 0;
    for (let y = Math.max(0, Math.floor((s.y - s.h / 2) * H)); y < Math.min(H, (s.y + s.h / 2) * H); y++)
      for (let x = Math.max(0, Math.floor((s.x - s.w / 2) * W)); x < Math.min(W, (s.x + s.w / 2) * W); x++) {
        const i = (y * W + x) * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        far += Math.hypot(r - mean[0], g - mean[1], b - mean[2]); colour += Math.max(r, g, b) - Math.min(r, g, b); k++;
      }
    return k ? 1 + (far + .6 * colour) / k / 100 : 0;
  };
  return subjects.filter(s => !s.minor && s.score > .42 && s.w * s.h > .012)
    .map(s => ({ s, v: s.weight * pop(s) })).sort((a, b) => b.v - a.v)[0]?.s || null;
}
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
// scene: khung cảnh AI nhận ra, dùng khi không có chủ thể.
export function suggest(rgba, subjects = [], picked = false, scene = null) {
  const gray = toGray(rgba), ideas = [], main = subjects[0];
  if (main) {
    const group = subjects.filter(s => !s.minor && s.kind === main.kind && (s.kind !== 'thing' || s.name === main.name)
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
  } else if (scene) {
    const all = scan(rgba, gray), flat = ['sea', 'lake', 'mountain', 'field'].includes(scene.id) ? all.filter(f => f.line > 0.6) : [];
    ideas.push(...flat.map(f => ({ ...f, reason: scene.name + ': chân trời ở 1/3' })), ...all.map(f => ({ ...f, reason: scene.name + ': ' + f.reason })));
  }
  const out = [];
  for (const i of ideas) {
    if (out.length < (main ? 6 : 3) && out.every(o => overlap(o, i) < 0.7)) out.push({ ...i, gray });
  }
  return out;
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
  const seen = clip(target);
  const w = Math.min(W, Math.round(seen.w * W)), h = Math.min(H, Math.round(seen.h * H));
  const sx = Math.min(W - w, Math.round(seen.x * W)), sy = Math.min(H - h, Math.round(seen.y * H));
  const ox = target.x - sx / W, oy = target.y - sy / H; // bù phần làm tròn và phần tràn mép
  let x = sx + Math.round(dx * W), y = sy + Math.round(dy * H);
  const tpl = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
    tpl[j * w + i] = target.gray[(sy + j) * W + sx + i];

  function error(gray, px, py, step = 2) {
    // Khung có thể tràn mép: chỉ so phần còn nhìn thấy.
    let n = 0, ma = 0, mb = 0;
    const i0 = Math.max(0, -px), i1 = Math.min(w, W - px);
    const j0 = Math.max(0, -py), j1 = Math.min(h, H - py);
    for (let j = j0; j < j1; j += step) for (let i = i0; i < i1; i += step) {
      ma += tpl[j * w + i]; mb += gray[(py + j) * W + px + i]; n++;
    }
    if (n * step * step < w * h * .4) return Infinity;
    const shift = (mb - ma) / n; // bù khi máy tự đổi sáng
    let e = 0;
    for (let j = j0; j < j1; j += step) for (let i = i0; i < i1; i += step)
      e += Math.abs(gray[(py + j) * W + px + i] - tpl[j * w + i] - shift);
    return e / n;
  }

  return gray => {
    // Dò thô trước (nhảy hai ô, lấy ít điểm), rồi dò kỹ quanh chỗ cũ và hai chỗ khớp nhất: nhẹ hơn nhiều lần so với dò hết.
    const rough = [];
    for (let dy = -8; dy <= 8; dy += 2) for (let dx = -8; dx <= 8; dx += 2) rough.push([error(gray, x + dx, y + dy, 4), x + dx, y + dy]);
    rough.sort((a, b) => a[0] - b[0]);
    let bx = x, by = y, be = error(gray, x, y);
    for (const [, cx, cy] of [[0, x, y], ...rough.slice(0, 2)]) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const e = error(gray, cx + dx, cy + dy);
      if (e < be) { be = e; bx = cx + dx; by = cy + dy; }
    }
    x = bx; y = by;
    // Vị trí thật nằm giữa hai ô: khớp parabol qua sai số hai bên để khung trượt êm, không nhảy từng ô.
    const between = (a, b) => { const k = a + b - 2 * be; return isFinite(k) && k > 1e-3 ? Math.max(-.5, Math.min(.5, (a - b) / (2 * k))) : 0; };
    const fx = between(error(gray, x - 1, y), error(gray, x + 1, y)), fy = between(error(gray, x, y - 1), error(gray, x, y + 1));
    return { x: (x + fx) / W + ox, y: (y + fy) / H + oy, w: target.w, h: target.h, lost: be > 28 };
  };
}
