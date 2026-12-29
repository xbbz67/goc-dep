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

export function suggest(rgba) {
  const gray = toGray(rgba), sal = saliency(rgba, gray), horizon = findHorizon(gray);
  const total = sal.reduce((a, v) => a + v, 0) || 1;
  let best = null;
  for (const scale of [0.5, 0.6, 0.7, 0.8]) {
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
      if (!best || score > best.score) best = {
        score, x: x / W, y: y / H, w: w / W, h: h / H,
        reason: line > 0.6 ? 'chân trời ở 1/3 khung'
          : thirds > centre ? 'chủ thể ở điểm 1/3' : 'chủ thể ở giữa',
      };
    }
  }
  return best && { ...best, gray };
}

// Bám vùng đã chọn bằng cách so khớp mẫu quanh vị trí trước đó.
export function createTracker(target) {
  const w = Math.round(target.w * W), h = Math.round(target.h * H);
  let x = Math.round(target.x * W), y = Math.round(target.y * H);
  const tpl = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
    tpl[j * w + i] = target.gray[(y + j) * W + x + i];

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
    return { x: x / W, y: y / H, w: target.w, h: target.h, lost: be > 28 };
  };
}
