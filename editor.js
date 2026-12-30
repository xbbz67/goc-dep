// Màu và khung ảnh. Tự xử lý từng điểm ảnh vì Safari cũ không có ctx.filter.

export const FILTERS = [
  { name: 'Gốc' },
  { name: 'Trong', gain: [1.04, 1.05, 1.07], contrast: 1.06, sat: 1.08 },
  { name: 'Biển', gain: [0.93, 1.0, 1.1], contrast: 1.05, sat: 0.92 },
  { name: 'Hoàng hôn', gain: [1.12, 1.0, 0.98], contrast: 1.04, sat: 1.2 },
  { name: 'Phim cũ', gain: [1.08, 1.02, 0.86], contrast: 0.9, sat: 0.75, fade: 16 },
  { name: 'Đen trắng', contrast: 1.15, sat: 0 },
];
// Cộng thêm độ sáng (ev, mỗi nấc sáng gấp khoảng 1,4 lần) vào một màu.
export function brighten(f, ev) {
  if (!ev) return f;
  const k = 2 ** (ev / 2);
  return { contrast: 1, sat: 1, ...f, gain: (f.gain || [1, 1, 1]).map(v => v * k) };
}
export const FRAMES = ['Không', 'Trắng', 'Giấy', 'Thông tin', 'Ngày'];

// Làm từng dải ngang, vì đọc cả ảnh lớn một lần tốn thêm mấy chục MB và iPhone dễ tắt trang.
function applyFilter(ctx, w, h, f) {
  if (!f.contrast && !f.lut) return;
  for (let y = 0; y < h; y += 256) {
    const img = ctx.getImageData(0, y, w, Math.min(256, h - y));
    recolour(img.data, f);
    ctx.putImageData(img, 0, y);
  }
}
function recolour(d, f) {
  if (f.lut) { // màu do AI chỉnh (tone.js): bảng tra từng kênh, rồi làm tươi những chỗ còn nhạt, da người thì nhẹ tay
    const [R, G, B] = f.lut;
    for (let i = 0; i < d.length; i += 4) {
      const r = R[d[i]], g = G[d[i + 1]], b = B[d[i + 2]], l = 0.299 * r + 0.587 * g + 0.114 * b;
      const span = Math.max(r, g, b) - Math.min(r, g, b), skin = r > g && g > b && r - g > 8 && r - b < 110;
      const s = 1 + f.vib * (1 - span / 255) * (skin ? .35 : 1);
      d[i] = l + (r - l) * s; d[i + 1] = l + (g - l) * s; d[i + 2] = l + (b - l) * s;
    }
    return;
  }
  const [gr, gg, gb] = f.gain || [1, 1, 1], fade = f.fade || 0;
  const tone = v => (v - 128) * f.contrast + 128 + fade;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] * gr, g = d[i + 1] * gg, b = d[i + 2] * gb;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = tone(l + (r - l) * f.sat);
    d[i + 1] = tone(l + (g - l) * f.sat);
    d[i + 2] = tone(l + (b - l) * f.sat);
  }
}

export function filtered(photo, filter, width = photo.width) {
  const c = document.createElement('canvas');
  c.width = width; c.height = Math.round(width * photo.height / photo.width);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(photo, 0, 0, c.width, c.height);
  applyFilter(ctx, c.width, c.height, filter);
  return c;
}

// size: kích thước ảnh gốc để in lên khung, vì image có thể chỉ là bản xem trước.
export function compose(out, image, frame, caption, date, size = image) {
  const w = image.width, h = image.height;
  const framed = ['Trắng', 'Giấy', 'Thông tin'].includes(frame);
  const pad = framed ? Math.round(w * (frame === 'Giấy' ? 0.07 : 0.035)) : 0;
  const foot = frame === 'Thông tin' ? Math.round(w * 0.14) : pad;
  out.width = w + pad * 2; out.height = h + pad + foot;
  const ctx = out.getContext('2d');
  ctx.fillStyle = frame === 'Giấy' ? '#f1ebdd' : '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(image, pad, pad);

  const day = date.toLocaleDateString('vi-VN');
  const time = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const font = (weight, size) => `${weight} ${Math.round(w * size)}px -apple-system, "Segoe UI", sans-serif`;
  if (frame === 'Thông tin') {
    const mid = out.width / 2, top = h + pad;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (caption) {
      ctx.fillStyle = '#111'; ctx.font = font(600, 0.032);
      ctx.fillText(caption, mid, top + foot * 0.38, w);
    }
    ctx.fillStyle = '#777'; ctx.font = font(400, 0.023);
    ctx.fillText(`${day}  ${time}  ·  ${size.width}×${size.height}`, mid, top + foot * (caption ? 0.7 : 0.5), w);
  } else if (frame === 'Ngày') {
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ff7a2f'; ctx.font = font(600, 0.04);
    ctx.fillText(day, w * 0.95, h * 0.96);
  }
}
