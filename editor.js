// Màu và khung ảnh. Tự xử lý từng điểm ảnh vì Safari cũ không có ctx.filter.

// gain: nhân từng kênh. fade: nhấc vùng tối. tint: sắc phủ lên vùng sáng vừa. hue: màu của bảng kéo (pad.js).
export const FILTERS = [
  { name: 'Gốc', hue: 215 },
  { name: 'Trong', hue: 200, gain: [1.04, 1.05, 1.07], contrast: 1.06, sat: 1.08 },
  { name: 'Ngọc trai', hue: 335, gain: [1.04, 1.02, 1.02], contrast: 0.92, sat: 0.9, fade: 9, tint: [5, -1, 1] },
  { name: 'Vàng hồng', hue: 14, gain: [1.06, 1.0, 0.96], contrast: 1.02, sat: 0.98, fade: 4, tint: [10, 0, -3] },
  { name: 'Biển', hue: 190, gain: [0.93, 1.0, 1.1], contrast: 1.05, sat: 0.92 },
  { name: 'Hoàng hôn', hue: 22, gain: [1.12, 1.0, 0.98], contrast: 1.04, sat: 1.2 },
  { name: 'Phim cũ', hue: 42, gain: [1.08, 1.02, 0.86], contrast: 0.9, sat: 0.75, fade: 16 },
  { name: 'Trầm', hue: 160, gain: [0.95, 0.96, 0.95], contrast: 0.96, sat: 0.66, fade: 5, tint: [-3, 2, 1] },
  { name: 'Đen trắng', hue: 0, contrast: 1.15, sat: 0 },
];
// Một kiểu màu (hoặc màu AI) + chỗ chấm trắng trên bảng kéo + độ sáng ev (mỗi nấc sáng gấp khoảng 1,4 lần).
export function styled(f, pad, ev = 0) {
  const t = pad.tone / 100, s = pad.color / 100, mono = f.sat === 0;
  return {
    ...f, k: 2 ** (ev / 2), depth: pad.depth / 100,
    vivid: mono ? 1 : 1 + s * (s < 0 ? .8 : .6),
    curve: t * (t > 0 ? 1.1 : .85),                  // lên: nhấc vùng tối cho trong trẻo; xuống: dìm cho sâu
    wash: mono ? [18 * s, 3 * s, -20 * s] : null,    // đen trắng không có màu để đổi, nên ngả nâu hay ngả xanh
  };
}
export const FRAMES = ['Không', 'Trắng', 'Giấy', 'Thông tin', 'Ngày'];

// Làm từng dải ngang, vì đọc cả ảnh lớn một lần tốn thêm mấy chục MB và iPhone dễ tắt trang.
function applyFilter(ctx, w, h, f) {
  if (!f.contrast && !f.lut && (f.k ?? 1) === 1 && (f.vivid ?? 1) === 1 && !f.curve) return;
  for (let y = 0; y < h; y += 256) {
    const img = ctx.getImageData(0, y, w, Math.min(256, h - y));
    recolour(img.data, f);
    ctx.putImageData(img, 0, y);
  }
}
const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const cut = v => v < 0 ? 0 : v > 255 ? 255 : v;
const middle = l => { const x = cut(l) / 255; return 4 * x * (1 - x); }; // 1 ở vùng sáng vừa, 0 ở đen và trắng
function recolour(d, f) {
  const { lut, tint, wash, k = 1, depth = 1, vivid = 1, curve = 0, contrast = 1, sat = 1, fade = 0, vib = 0 } = f;
  const [gr, gg, gb] = f.gain || [1, 1, 1], [R, G, B] = lut || [], lift = 128 * (1 - contrast) + fade, bend = v => { const x = cut(v) / 255; return 255 * (x + curve * x * (1 - x) ** 2); };
  for (let i = 0; i < d.length; i += 4) {
    const r0 = d[i] * k, g0 = d[i + 1] * k, b0 = d[i + 2] * k; let r, g, b;
    if (lut) { // màu do AI chỉnh (tone.js): bảng tra từng kênh, rồi làm tươi những chỗ còn nhạt, da người thì nhẹ tay
      r = R[d[i]]; g = G[d[i + 1]]; b = B[d[i + 2]];
      const l = luma(r, g, b), span = Math.max(r, g, b) - Math.min(r, g, b), skin = r > g && g > b && r - g > 8 && r - b < 110;
      const s = 1 + vib * (1 - span / 255) * (skin ? .35 : 1);
      r = l + (r - l) * s; g = l + (g - l) * s; b = l + (b - l) * s;
    } else {
      r = r0 * gr; g = g0 * gg; b = b0 * gb;
      const l = luma(r, g, b);
      r = (l + (r - l) * sat) * contrast + lift; g = (l + (g - l) * sat) * contrast + lift; b = (l + (b - l) * sat) * contrast + lift;
      if (tint) { const m = middle(luma(r, g, b)); r += tint[0] * m; g += tint[1] * m; b += tint[2] * m; }
    }
    if (depth < 1) { r = r0 + (r - r0) * depth; g = g0 + (g - g0) * depth; b = b0 + (b - b0) * depth; }
    if (vivid !== 1) { r = cut(r); g = cut(g); b = cut(b); const l = luma(r, g, b); r = l + (r - l) * vivid; g = l + (g - l) * vivid; b = l + (b - l) * vivid; }
    if (curve) { r = bend(r); g = bend(g); b = bend(b); }
    if (wash) { const m = middle(luma(r, g, b)); r += wash[0] * m; g += wash[1] * m; b += wash[2] * m; }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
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
