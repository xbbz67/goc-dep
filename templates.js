// Các mẫu bố cục. Toạ độ là tỉ lệ 0..1 của khung 3:4; bán kính r tính theo chiều rộng.
// c = vòng tròn [x, y, r, đồ vật], p = khung đặt người, l = đường gióng, scene = cảnh nền.

export const TEMPLATES = [
  { name: 'Không' },
  { name: 'Chính giữa', hint: 'Đặt món chính vào giữa vòng tròn', c: [[.5, .5, .3, 'cup']] },
  { name: '1 điểm', hint: 'Đặt chủ thể vào vòng tròn, chừa trống phần còn lại', c: [[.66, .36, .19, 'glass']] },
  { name: '2 điểm', hint: 'Vật cao đặt phía trên, đĩa đặt phía dưới', c: [[.31, .28, .18, 'glass'], [.64, .66, .25, 'cake']] },
  { name: 'Tam giác 1', hint: 'Đặt 3 món vào 3 vòng tròn', c: [[.55, .24, .15, 'glass'], [.82, .49, .15, 'glass'], [.3, .68, .24, 'buns']] },
  { name: 'Tam giác 2', hint: 'Đặt 3 món vào 3 vòng tròn', c: [[.68, .25, .18, 'glass'], [.27, .47, .17, 'cup'], [.64, .72, .19, 'cake']] },
  { name: 'Toàn thân', hint: 'Người đứng trong khung, chân gần sát mép dưới', p: [.34, .36, .32, .6], pose: 'stand' },
  { name: 'Đứng lệch', hint: 'Người đứng lệch một bên, mặt hướng vào khoảng trống', p: [.14, .38, .32, .58], pose: 'stand' },
  { name: 'Nửa người', hint: 'Lấy từ eo trở lên, mắt ngang đường 1/3 trên', p: [.25, .2, .5, .8], pose: 'bust' },
  { name: 'Ngồi', hint: 'Hạ máy ngang ngực người ngồi', p: [.42, .42, .44, .5], pose: 'sit' },
  { name: 'Phong cảnh', hint: 'Đặt chân trời trùng đường ngang, điểm nhấn vào vòng tròn', l: [[0, .667, 1, .667]], c: [[.333, .58, .12, 'tree']], scene: 'land' },
  { name: 'Chiều sâu', hint: 'Cho lối đi, hàng cây chạy theo hai đường chéo', l: [[0, 1, .5, .36], [1, 1, .5, .36]], c: [[.5, .36, .1]], scene: 'path' },
];

const SKIN = '#f0c3a0', HAIR = '#3a2620', PLATE = '#f5f1ea', COFFEE = '#5a3220';

function shape(ctx, fill, points) {
  ctx.fillStyle = fill; ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath(); ctx.fill();
}
function oval(ctx, fill, x, y, rx, ry = rx, turn = 0) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, turn, 0, 7); ctx.fill();
}
function limb(ctx, colour, width, points) {
  ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
}

// Mỗi món vẽ quanh gốc toạ độ, vừa trong vòng tròn bán kính 1.
const ITEMS = {
  cup(ctx) { // tách cà phê nhìn từ trên xuống
    oval(ctx, PLATE, 0, 0, .92); oval(ctx, '#ddd5c8', 0, 0, .74);
    limb(ctx, '#fff', .13, [[.5, -.05], [.78, -.18], [.72, .12], [.5, .1]]);
    oval(ctx, '#fff', 0, 0, .6); oval(ctx, '#a5663a', 0, 0, .5);
    oval(ctx, '#f3dfc2', -.12, -.08, .16, .19, -.6); oval(ctx, '#f3dfc2', .12, -.08, .16, .19, .6);
    shape(ctx, '#f3dfc2', [[-.25, .01], [.25, .01], [0, .32]]);
  },
  glass(ctx) { // ly cà phê đá
    limb(ctx, '#e8b64c', .07, [[.12, -.3], [.34, -.96]]);
    shape(ctx, '#dfe9ec', [[-.52, -.66], [.52, -.66], [.4, .88], [-.4, .88]]);
    shape(ctx, COFFEE, [[-.47, -.42], [.47, -.42], [.37, .8], [-.37, .8]]);
    shape(ctx, '#b98255', [[-.47, -.42], [.47, -.42], [.44, -.1], [-.44, -.1]]);
    for (const [x, y, a] of [[-.2, -.34, .3], [.17, -.38, -.2], [0, -.12, .6]]) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = '#eef4f5'; ctx.fillRect(-.13, -.13, .26, .26); ctx.restore();
    }
    oval(ctx, 'rgba(255,255,255,.55)', 0, -.66, .52, .1);
  },
  cake(ctx) {
    oval(ctx, PLATE, 0, .1, .92, .78); oval(ctx, '#ddd5c8', 0, .1, .7, .58);
    shape(ctx, '#f7e3c4', [[-.5, .1], [.42, -.02], [.42, .32], [-.5, .46]]);
    shape(ctx, '#8a4b2c', [[-.5, .22], [.42, .1], [.42, .18], [-.5, .31]]);
    shape(ctx, '#fff7ea', [[-.5, .1], [.1, -.36], [.42, -.02]]);
    oval(ctx, '#d43f3f', .05, -.24, .14, .15);
  },
  buns(ctx) {
    oval(ctx, PLATE, 0, 0, .94, .86); oval(ctx, '#ddd5c8', 0, 0, .74, .66);
    for (const [x, y] of [[-.3, -.24], [.26, -.28], [-.4, .18], [.02, .02], [.4, .14], [.02, .38]]) {
      oval(ctx, '#a8602c', x, y, .25, .21); oval(ctx, '#d38b48', x - .03, y - .04, .18, .13);
    }
  },
  tree(ctx) {
    limb(ctx, '#5b3d28', .12, [[0, .7], [0, .1]]);
    oval(ctx, '#3f7a4a', 0, -.25, .55, .5); oval(ctx, '#57965d', -.14, -.36, .32, .27);
  },
};

// Người: 1 đơn vị = 1 cái đầu, gốc ở đỉnh đầu, chính giữa thân.
function person(ctx, pose) {
  oval(ctx, HAIR, 0, .55, .46, .56); oval(ctx, HAIR, 0, 0, .2);
  shape(ctx, HAIR, [[-.46, .55], [.46, .55], [.5, 1.35], [-.5, 1.35]]);
  if (pose === 'sit') {
    limb(ctx, '#8a6242', .16, [[-.75, 3.9], [.75, 3.9]]);
    limb(ctx, '#8a6242', .12, [[-.6, 3.9], [-.7, 5.75]]); limb(ctx, '#8a6242', .12, [[.45, 3.9], [.5, 5.75]]);
    limb(ctx, SKIN, .3, [[1.2, 3.7], [1.15, 5.45]]); limb(ctx, SKIN, .3, [[.95, 3.8], [.85, 5.5]]);
    limb(ctx, '#7a4a3a', .24, [[1.15, 5.6], [1.42, 5.65]]); limb(ctx, '#7a4a3a', .24, [[.85, 5.62], [1.1, 5.68]]);
    shape(ctx, '#6d8fb3', [[-.5, 2.9], [.5, 2.9], [1.4, 3.4], [1.35, 4.1], [-.62, 3.95]]);
  } else {
    limb(ctx, SKIN, .3, [[-.26, 5.3], [-.24, 7.4]]); limb(ctx, SKIN, .3, [[.26, 5.3], [.26, 7.4]]);
    limb(ctx, '#7a4a3a', .24, [[-.24, 7.6], [-.4, 7.72]]); limb(ctx, '#7a4a3a', .24, [[.26, 7.6], [.42, 7.72]]);
    shape(ctx, '#6d8fb3', [[-.5, 2.9], [.5, 2.9], [1.05, 5.7], [-1.05, 5.7]]);
  }
  limb(ctx, SKIN, .3, [[0, .9], [0, 1.5]]);
  shape(ctx, '#f4ead8', [[-.25, 1.38], [.25, 1.38], [.8, 1.6], [.52, 3], [-.52, 3], [-.8, 1.6]]);
  const hands = pose === 'sit' ? [[[-.74, 1.75], [-.8, 2.75], [.35, 3.3]], [[.74, 1.75], [.95, 2.7], [1.05, 3.3]]]
    : [[[-.74, 1.75], [-.92, 2.8], [-.85, 3.8]], [[.74, 1.75], [1.0, 2.7], [.55, 3.1]]];
  for (const h of hands) { limb(ctx, SKIN, .25, h); limb(ctx, '#f4ead8', .34, [h[0], [(h[0][0] + h[1][0]) / 2, (h[0][1] + h[1][1]) / 2]]); }
  oval(ctx, SKIN, 0, .6, .35, .44);
  ctx.fillStyle = HAIR; ctx.beginPath(); ctx.ellipse(0, .42, .39, .32, 0, Math.PI, 0); ctx.fill();
  oval(ctx, HAIR, -.13, .62, .035); oval(ctx, HAIR, .13, .62, .035);
  limb(ctx, '#c0605a', .04, [[-.08, .82], [0, .85], [.08, .82]]);
}

function scene(ctx, kind, W, H) {
  const at = pts => pts.map(([x, y]) => [x * W, y * H]);
  if (kind === 'land') {
    oval(ctx, '#ffd27a', W * .72, H * .4, W * .08);
    shape(ctx, '#8fa3b8', at([[0, .667], [0, .5], [.2, .42], [.42, .6], [.62, .47], [.85, .57], [1, .5], [1, .667]]));
    shape(ctx, '#6f9a68', at([[0, .667], [1, .667], [1, 1], [0, 1]]));
  } else {
    shape(ctx, '#cbb798', at([[.02, 1], [.98, 1], [.52, .38], [.48, .38]]));
    for (const k of [.14, .28, .52, .95]) for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(W * (.5 + side * .5 * k), H * (.37 + .33 * k)); ctx.scale(W * .3 * k, W * .3 * k);
      ITEMS.tree(ctx); ctx.restore();
    }
    ctx.save(); ctx.translate(W * .5, H * .33); ctx.scale(H * .0125, H * .0125); person(ctx, 'stand'); ctx.restore();
  }
}

const cache = new Map();
function illustration(t, W, H) {
  const key = t.name + W;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  if (t.scene) scene(ctx, t.scene, W, H);
  for (const [x, y, r, item] of t.c || []) {
    if (!item) continue;
    ctx.save(); ctx.translate(x * W, y * H); ctx.scale(r * W, r * W); ITEMS[item](ctx); ctx.restore();
  }
  if (t.p) {
    const [x, y, w, h] = t.p, u = h * H / { stand: 8.2, bust: 3.9, sit: 6.2 }[t.pose];
    ctx.save();
    ctx.beginPath(); ctx.rect(x * W, y * H, w * W, h * H); ctx.clip();
    ctx.translate((x + w / (t.pose === 'sit' ? 2.4 : 2)) * W, y * H + u * .25); ctx.scale(u, u);
    person(ctx, t.pose); ctx.restore();
  }
  cache.set(key, c);
  return c;
}

function frame(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath(); ctx.stroke();
}

// ghost: có vẽ hình minh hoạ mờ hay không.
export function drawTemplate(ctx, t, W, H, opacity, ghost, thumb = false) {
  ctx.save();
  if (ghost) { ctx.globalAlpha = thumb ? 1 : opacity * .6; ctx.drawImage(illustration(t, W, H), 0, 0); }
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = thumb ? 1.5 : 6;
  ctx.setLineDash(thumb ? [5, 4] : [24, 16]);
  if (!thumb) { ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 6; } // vẫn thấy trên nền sáng
  for (const [x1, y1, x2, y2] of t.l || []) {
    ctx.beginPath(); ctx.moveTo(x1 * W, y1 * H); ctx.lineTo(x2 * W, y2 * H); ctx.stroke();
  }
  for (const [x, y, r] of t.c || []) { ctx.beginPath(); ctx.arc(x * W, y * H, r * W, 0, 7); ctx.stroke(); }
  if (t.p) frame(ctx, t.p[0] * W, t.p[1] * H, t.p[2] * W, t.p[3] * H, W * .05);
  ctx.restore();
}

export function thumbnail(t) {
  const c = document.createElement('canvas'); c.width = 162; c.height = 216;
  const ctx = c.getContext('2d');
  ctx.fillStyle = t.p || t.scene ? '#54707a' : '#3a4a42'; ctx.fillRect(0, 0, 162, 216);
  drawTemplate(ctx, t, 162, 216, 1, true, true);
  return c;
}
