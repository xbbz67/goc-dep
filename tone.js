// AI tự chỉnh màu sau khi chụp: đo ảnh (ám màu, sáng tối, độ tương phản) rồi chỉnh theo thứ có trong ảnh.
// Trả về một "màu" dùng được trong editor.js: ba bảng tra R, G, B và độ tươi.

// wb: sửa ám màu mạnh cỡ nào. warm: [đỏ, xanh] theo gu. mid: độ sáng nên có. s: tương phản. vib: độ tươi.
// low, high: sắc phủ nhẹ vào vùng tối và vùng sáng, để cả ảnh chung một tông.
const LOOKS = {
  person:   { wb: .55, warm: [1.015, .985], mid: 134, s: .10, vib: .08, low: [0, 0, 2], high: [3, 1, -2] },
  food:     { wb: .5, warm: [1.03, .965], mid: 134, s: .16, vib: .2, low: [2, 0, -2], high: [4, 2, -3] },
  animal:   { wb: .5, warm: [1.01, .99], mid: 124, s: .14, vib: .12, low: [0, 0, 0], high: [2, 1, -1] },
  thing:    { wb: .55, warm: [1, 1], mid: 124, s: .16, vib: .1, low: [0, 0, 1], high: [1, 1, 0] },
  sea:      { wb: .12, warm: [.985, 1.015], mid: 132, s: .14, vib: .24, low: [-3, 1, 4], high: [2, 1, 0] },
  lake:     { wb: .12, warm: [.99, 1.01], mid: 124, s: .16, vib: .22, low: [-2, 1, 3], high: [2, 1, -1] },
  mountain: { wb: .15, warm: [1, 1], mid: 120, s: .2, vib: .22, low: [-1, 1, 3], high: [3, 1, -2] },
  field:    { wb: .15, warm: [1.015, .985], mid: 124, s: .16, vib: .2, low: [0, 1, 0], high: [4, 2, -3] },
  garden:   { wb: .2, warm: [1.01, .99], mid: 126, s: .14, vib: .18, low: [0, 1, 1], high: [3, 1, -1] },
  temple:   { wb: .35, warm: [1.02, .98], mid: 122, s: .16, vib: .16, low: [1, 0, 0], high: [4, 2, -2] },
  building: { wb: .45, warm: [1, 1], mid: 124, s: .18, vib: .12, low: [-1, 0, 2], high: [2, 1, 0] },
  cafe:     { wb: .4, warm: [1.02, .975], mid: 118, s: .12, vib: .08, low: [2, 2, 0], high: [5, 2, -4] },
  street:   { wb: .4, warm: [1, 1], mid: 116, s: .18, vib: .1, low: [-2, 1, 3], high: [4, 1, -3] },
  night:    { wb: .3, warm: [1, 1], mid: 72, s: .12, vib: .12, low: [-1, 0, 3], high: [4, 1, -3] },
  sunset:   { wb: 0, warm: [1.03, .98], mid: 104, s: .14, vib: .2, low: [2, -1, 3], high: [4, 1, -3] },
  other:    { wb: .45, warm: [1, 1], mid: 122, s: .14, vib: .12, low: [0, 0, 1], high: [2, 1, -1] },
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isSkin = (r, g, b) => {
  const cb = 128 - .169 * r - .331 * g + .5 * b, cr = 128 + .5 * r - .419 * g - .081 * b;
  return cr > 135 && cr < 175 && cb > 80 && cb < 125;
};

// Ánh sáng đang ám màu gì: đoán từ cả ảnh, rồi chỉ giữ những điểm gần xám so với chính màu đó mà đo lại vài lần.
function castOf(d, n, people) {
  let light = [1, 1, 1], share = 0;
  for (let round = 0; round < 4; round++) {
    const sum = [0, 0, 0]; let k = 0;
    for (let i = 0; i < n; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], top = Math.max(r, g, b);
      if (top < 30 || Math.min(r, g, b) > 245 || (people && isSkin(r, g, b))) continue;
      const a = r / light[0], c = g / light[1], e = b / light[2], hi = Math.max(a, c, e);
      if (round && hi - Math.min(a, c, e) > .25 * hi) continue;
      sum[0] += r ** 4; sum[1] += g ** 4; sum[2] += b ** 4; k++;
    }
    if (!k) break;
    const m = sum.map(v => (v / k) ** .25 + 1), mid = Math.sqrt(m[0] * m[2]);
    // Ánh sáng thật chỉ ngả vàng hoặc xanh dương; ngả lục hay tím nhiều là do vật trong ảnh.
    const g = clamp(m[1] / mid, .93, 1.08), warm = clamp(Math.sqrt(m[0] / m[2]), .75, 1.45);
    light = [warm, g, 1 / warm]; share = k / n;
  }
  return { light, share };
}

// seen: { subjects, scene } từ vision.js, có thể thiếu. ev: độ sáng người dùng tự chỉnh.
export function autoTone(photo, seen, ev = 0) {
  const w = 120, h = Math.round(120 * photo.height / photo.width), c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(photo, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data, n = w * h;
  const main = seen?.subjects?.find(s => !s.minor), scene = main && main.w * main.h > .12 ? null : seen?.scene;

  const hist = new Uint32Array(256), inBox = new Uint32Array(256), half = [0, 0]; let boxN = 0, orange = 0, orangeUp = 0, sky = 0, skin = 0, lowR = 1, lowB = 0;
  for (let i = 0; i < n; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], l = Math.round(.299 * r + .587 * g + .114 * b), x = (i % w) / w, y = Math.floor(i / w) / h;
    hist[l]++;
    if (main && Math.abs(x - main.x) < main.w / 2 && Math.abs(y - main.y) < main.h / 2) { inBox[l]++; boxN++; }
    const up = i < n / 2; half[up ? 0 : 1] += l;
    if (y < 1 / 3 && b > 130 && b > r * 1.15) sky++;
    if (!up) { lowR += r; lowB += b; }
    if (isSkin(r, g, b)) skin++;
    if (r > 165 && r - b > 75 && g < r * .85 && g > b) { orange++; if (up) orangeUp++; }
  }
  const at = (hs, total, q) => { let k = 0, s = 0; for (; k < 255; k++) { s += hs[k]; if (s >= q * total) break; } return k; };
  const mid = at(hist, n, .5), top = at(hist, n, .995), low = at(hist, n, .005);

  let kind = scene?.id || main?.kind || 'other';
  // Ảnh tối mà không có vật chính thì là ảnh đêm; ly cà phê trên bàn sẫm thì vẫn là món ăn, chỉ đừng kéo sáng quá.
  const dark = mid < 42 && top > 130;
  if (dark && !main) kind = 'night';
  // Nắng chiều: cam nằm trên trời và phía dưới tối hẳn. Đèn vàng trong nhà thì cam ở khắp nơi, cái đó phải bớt vàng đi.
  else if (orange > .08 * n && orangeUp > .7 * orange && half[1] < .72 * half[0] && kind !== 'food' && kind !== 'cafe' && !(main && main.w * main.h > .2)) kind = 'sunset';
  const look = LOOKS[kind] || LOOKS.other;

  // Cân bằng trắng, có giới hạn để không làm mất không khí của ảnh.
  let gain = [1, 1, 1];
  if (look.wb) {
    // Có trời xanh thì ánh sáng vốn đã đúng, chỉ sửa rất nhẹ. "Da" chiếm quá nhiều thì đó là màu đèn chứ không phải da.
    const day = sky > n / 12 && lowB < lowR * 1.08 ? .3 : 1;
    const { light, share } = castOf(d, n, main?.kind === 'person' && skin < .35 * n), trust = Math.min(1, share / .2) * day;
    gain = light.map(v => clamp((light[1] / v) ** (look.wb * trust), .8, 1.3));
  }
  gain[0] *= look.warm[0]; gain[2] *= look.warm[1];
  const keep = .299 * gain[0] + .587 * gain[1] + .114 * gain[2]; // giữ nguyên độ sáng chung
  const cast = gain[0] / gain[2]; gain = gain.map(v => v / keep * 2 ** (ev / 2));

  // Sáng tối: đo chủ thể là chính, để người ngược sáng không bị đen.
  const x0 = Math.min(low, 26) * .7, x1 = Math.max(top, 205);
  const measured = boxN > .02 * n ? .65 * at(inBox, boxN, .5) + .35 * mid : mid;
  const m = clamp((measured - x0) / (x1 - x0), .06, .94), want = look.mid * (dark && kind !== 'night' ? .75 : 1) / 255;
  const gamma = clamp(1 + (Math.log(want) / Math.log(m) - 1) * .5, .72, 1.18);

  // Ảnh vốn đã gắt (nắng trưa, ngược sáng) thì không tăng tương phản nữa mà nâng vùng tối lên cho thấy chi tiết.
  const spread = (at(hist, n, .9) - at(hist, n, .1)) / (x1 - x0), s = look.s * clamp((.95 - spread) / .4, 0, 1);
  const lift = kind === 'night' || kind === 'sunset' ? 0 : clamp((spread - .55) * 1.1, 0, .38);

  const lut = [0, 1, 2].map(k => Float32Array.from({ length: 256 }, (_, v) => {
    let x = clamp((v * gain[k] - x0) / (x1 - x0), 0, 1) ** gamma;
    x += lift * x * (1 - x) ** 3 - s * Math.sin(2 * Math.PI * x) / (2 * Math.PI);
    return clamp(x * 255 + look.low[k] * 1.5 * (1 - x) ** 2 * Math.min(1, x * 8) + look.high[k] * 1.3 * x * x * (1 - x) * 4, 0, 255);
  }));

  const did = [gamma < .94 && 'sáng thêm', gamma >= .94 && lift > .12 && 'rõ vùng tối', gamma > 1.05 && 'dịu bớt sáng', cast > 1.05 && 'ấm hơn', cast < .95 && 'bớt ám vàng', look.vib > .15 && 'màu tươi hơn'].filter(Boolean);
  const what = kind === 'night' ? 'ảnh đêm' : kind === 'sunset' ? 'nắng chiều' : scene?.name || (kind === 'food' ? 'món ăn' : kind === 'person' ? 'người' : kind === 'animal' ? main.name : '');
  return { name: '✨ AI', lut, vib: look.vib, note: ['AI chỉnh màu', what && 'cho ' + what].filter(Boolean).join(' ') + (did.length ? ': ' + did.join(', ') : '') };
}
