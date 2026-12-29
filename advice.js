// Lời nhắc khi căn khung và mẹo chụp. Toạ độ 0..1 theo khung ngắm; chủ thể dùng toạ độ tâm.

export const OK_TEXT = 'Được rồi, chụp đi!';

// dx, dy: chủ thể còn phải dịch bao nhiêu trên màn hình để vào đúng chỗ.
function moveText(dx, dy, tolX, tolY, selfie) {
  const h = Math.abs(dx) > tolX, v = Math.abs(dy) > tolY;
  if (selfie) return [h && 'dịch người sang ' + (dx > 0 ? 'phải' : 'trái'), v && (dy > 0 ? 'nâng máy lên' : 'hạ máy xuống')].filter(Boolean).join(', ');
  // Lia máy sang trái thì vật trên màn hình chạy sang phải.
  return h || v ? 'lia máy ' + [h && 'sang ' + (dx > 0 ? 'trái' : 'phải'), v && (dy > 0 ? 'lên' : 'xuống')].filter(Boolean).join(' và ') : '';
}
const cap = s => s[0].toUpperCase() + s.slice(1);

// p = [trái, trên, rộng, cao] của khung người. loose: đang khớp rồi thì nới ra một chút cho khỏi nhấp nháy.
export function alignPerson(subjects, p, loose, selfie) {
  const s = subjects.filter(s => s.kind === 'person').sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (!s) return { ok: false, text: 'Chưa thấy người, đưa người vào khung nhé' };
  const k = loose ? 1.5 : 1, top = s.y - s.h / 2, bottom = s.y + s.h / 2, dx = p[0] + p[2] / 2 - s.x;
  let far, close, dy;
  if (p[1] + p[3] > .98) { // nửa người: thân phải chạm mép dưới, chỉ so đỉnh đầu
    far = bottom < 1 - .08 * k;
    dy = p[1] - top;
    close = s.w > p[2] * (1.5 + .2 * k) || (dy > .16 * k && s.w > p[2] * 1.15);
  } else {
    const size = s.h / p[3];
    far = size < 1 - .18 * k; close = size > 1 + .18 * k;
    dy = p[1] + p[3] / 2 - s.y;
  }
  if (far) return { ok: false, text: selfie ? 'Đưa máy lại gần thêm chút' : 'Lại gần thêm chút' };
  if (close) return { ok: false, text: selfie ? 'Đưa máy ra xa chút' : 'Lùi ra một chút' };
  const move = moveText(dx, dy, .07 * k, .08 * k, selfie);
  return move ? { ok: false, text: cap(move) } : { ok: true, text: OK_TEXT };
}

// circles = [x, y, r (theo bề rộng)]; ratio = rộng / cao của khung.
export function alignCircles(subjects, circles, ratio, loose, selfie) {
  const k = loose ? 1.5 : 1, free = subjects.filter(s => s.kind !== 'person' && Math.max(s.w, s.h / ratio) < .95);
  if (!free.length) return null; // AI không biết món này: không nói gì còn hơn nói sai
  let filled = 0, hint = '';
  for (const [x, y, r] of circles) {
    const gap = s => Math.hypot(s.x - x, (s.y - y) / ratio);
    free.sort((a, b) => gap(a) - gap(b));
    const s = free[0];
    if (!s) break;
    const size = Math.max(s.w, s.h / ratio) / (2 * r);
    if (gap(s) < r * .45 * k && size > 1 - .45 * k && size < 1 + .35 * k) { filled++; free.shift(); continue; }
    hint ||= gap(s) < r * .45 * k ? (size < 1 ? 'Lại gần thêm chút' : 'Lùi ra một chút')
      : circles.length === 1 ? cap(moveText(x - s.x, y - s.y, r * .3, r * .3 * ratio, selfie) || 'dịch thêm chút nữa') : '';
  }
  if (filled === circles.length) return { ok: true, text: OK_TEXT };
  return { ok: false, text: circles.length > 1 ? `Đã vào chỗ ${filled}/${circles.length} món, ${hint ? hint.toLowerCase() : 'xếp nốt các món còn lại'}` : hint };
}

const TIPS = {
  person: [
    'Hạ máy ngang ngực, chân trông dài hơn',
    'Đừng để mép ảnh cắt ngang đầu gối hay cổ chân',
    'Chừa khoảng trống phía mặt đang nhìn tới',
    'Bảo người ấy xoay vai 45 độ, đừng đứng thẳng đơ',
    'Lùi lại rồi zoom 2x, mặt đỡ bị méo',
  ],
  food: [
    'Chụp cạnh cửa sổ, tắt đèn vàng trên đầu',
    'Đĩa phẳng thì chụp thẳng từ trên, ly cao thì chụp ngang',
    'Dọn khăn giấy và đồ thừa khỏi khung',
    'Nghiêng máy 45 độ để thấy cả mặt và thân món',
  ],
  animal: [
    'Hạ máy xuống ngang mắt bé',
    'Lấy nét vào mắt, đợi bé nhìn sang rồi bấm',
    'Để bé đứng xa nền một chút cho nổi',
  ],
  thing: [
    'Chọn nền trơn để vật nổi lên',
    'Thử hạ máy thấp, vật trông to và lạ hơn',
    'Để ánh sáng chiếu xéo từ một bên',
  ],
  building: [
    'Giữ máy thẳng đứng để tường không bị đổ nghiêng',
    'Lùi xa rồi zoom, công trình đỡ bị méo',
    'Đứng chính diện để hai bên cân nhau',
  ],
  cafe: [
    'Chọn bàn cạnh cửa sổ, tắt đèn trần nếu được',
    'Chụp từ góc phòng để thấy hết không gian',
  ],
  street: [
    'Cho con đường chạy xéo từ góc ảnh vào trong',
    'Đợi có người đi qua rồi hãy bấm',
  ],
  land: [
    'Đặt chân trời ở 1/3, đừng để giữa ảnh',
    'Thêm một người hoặc cái cây để thấy cảnh rộng',
    'Giữ chân trời thật thẳng',
  ],
};
// Ánh sáng được nhắc trước, vì nó ảnh hưởng ảnh nhiều nhất.
export function tipFor(kind, light, turn) {
  if (light.mean < 50) return 'Hơi tối: ra chỗ sáng hơn, tì tay cho vững';
  if (light.mean > 120 && light.subject < light.mean - 70) return 'Đang ngược sáng: xoay cho nắng chiếu vào chủ thể';
  if (light.mean > 215) return 'Hơi chói: giảm mục Sáng một chút';
  const list = TIPS[kind === 'temple' ? 'building' : kind === 'garden' ? 'thing' : ['sea', 'lake', 'mountain', 'field'].includes(kind) ? 'land' : kind];
  return list ? list[turn % list.length] : '';
}

export function recommendText(s) {
  return { person: 'Người trong khung đẹp đấy', animal: `${cap(s.name)} dễ thương quá`,
    food: `Chụp ${s.name} này đi`, thing: `Thử chụp ${s.name} này xem`, land: `${cap(s.name)} đẹp đấy` }[s.kind];
}
