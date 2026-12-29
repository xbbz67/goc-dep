// Các mẫu bố cục. Toạ độ là tỉ lệ 0..1 của khung 3:4; bán kính r tính theo chiều rộng.
// c = vòng tròn đặt đồ vật, p = khung đặt người, l = đường gióng.

export const TEMPLATES = [
  { name: 'Không' },
  { name: 'Chính giữa', hint: 'Đặt món chính vào giữa vòng tròn', c: [[.5, .5, .3]] },
  { name: '1 điểm', hint: 'Đặt chủ thể vào vòng tròn, chừa trống phần còn lại', c: [[.66, .36, .19]] },
  { name: '2 điểm', hint: 'Vật cao đặt phía trên, đĩa đặt phía dưới', c: [[.31, .28, .18], [.64, .66, .25]] },
  { name: 'Tam giác 1', hint: 'Đặt 3 món vào 3 vòng tròn', c: [[.55, .24, .15], [.82, .49, .15], [.3, .68, .24]] },
  { name: 'Tam giác 2', hint: 'Đặt 3 món vào 3 vòng tròn', c: [[.68, .25, .18], [.27, .47, .17], [.64, .72, .19]] },
  { name: 'Toàn thân', hint: 'Người đứng trong khung, chân gần sát mép dưới', p: [.34, .36, .32, .6] },
  { name: 'Đứng lệch', hint: 'Người đứng lệch một bên, mặt hướng vào khoảng trống', p: [.14, .38, .32, .58] },
  { name: 'Nửa người', hint: 'Lấy từ eo trở lên, mắt ngang đường 1/3 trên', p: [.4, .2, .5, .8], half: true },
  { name: 'Ngồi', hint: 'Hạ máy ngang ngực người ngồi', p: [.42, .42, .44, .5], half: true },
  { name: 'Phong cảnh', hint: 'Đặt chân trời trùng đường ngang, điểm nhấn vào vòng tròn', l: [[0, .667, 1, .667]], c: [[.333, .56, .12]] },
  { name: 'Chiều sâu', hint: 'Cho lối đi, hàng cây chạy theo hai đường chéo', l: [[0, 1, .5, .36], [1, 1, .5, .36]], c: [[.5, .36, .1]] },
];

function person(ctx, [x, y, w, h], half, W, H) {
  const cx = (x + w / 2) * W, top = (y + h * .06) * H, head = Math.min(w * W * .2, h * H * (half ? .15 : .075));
  const neck = top + head * 2.2, bottom = (y + h) * H, sw = half ? w * W * .4 : head * 1.9;
  ctx.beginPath(); ctx.arc(cx, top + head, head, 0, 7); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - sw, bottom);
  ctx.lineTo(cx - sw, neck + head);
  ctx.quadraticCurveTo(cx - sw, neck, cx, neck);
  ctx.quadraticCurveTo(cx + sw, neck, cx + sw, neck + head);
  ctx.lineTo(cx + sw, bottom);
  ctx.fill();
}

function frame(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath(); ctx.stroke();
}

export function drawTemplate(ctx, t, W, H, opacity, thumb = false) {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = thumb ? 2 : 6;
  ctx.setLineDash(thumb ? [5, 4] : [24, 16]);
  if (!thumb) { ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 6; } // vẫn thấy trên nền sáng
  for (const [x1, y1, x2, y2] of t.l || []) {
    ctx.beginPath(); ctx.moveTo(x1 * W, y1 * H); ctx.lineTo(x2 * W, y2 * H); ctx.stroke();
  }
  for (const [x, y, r] of t.c || []) {
    ctx.beginPath(); ctx.arc(x * W, y * H, r * W, 0, 7); ctx.stroke();
    if (thumb) { ctx.fillStyle = '#c98a4b'; ctx.beginPath(); ctx.arc(x * W, y * H, r * W * .7, 0, 7); ctx.fill(); }
  }
  if (t.p) {
    const [x, y, w, h] = t.p;
    frame(ctx, x * W, y * H, w * W, h * H, W * .05);
    ctx.shadowBlur = 0;
    ctx.fillStyle = thumb ? '#c98a4b' : 'rgba(255,255,255,.22)';
    person(ctx, t.p, t.half, W, H);
  }
  ctx.restore();
}

export function thumbnail(t) {
  const c = document.createElement('canvas'); c.width = 108; c.height = 144;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#26302b'; ctx.fillRect(0, 0, 108, 144);
  ctx.strokeStyle = 'rgba(255,255,255,.22)';
  ctx.beginPath();
  for (const f of [1 / 3, 2 / 3]) {
    ctx.moveTo(108 * f, 0); ctx.lineTo(108 * f, 144); ctx.moveTo(0, 144 * f); ctx.lineTo(108, 144 * f);
  }
  ctx.stroke();
  drawTemplate(ctx, t, 108, 144, 1, true);
  return c;
}
