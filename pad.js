// Bảng màu kiểu iPhone: kéo ngang đổi độ rực, kéo dọc đổi tông sáng trầm, thanh dưới chỉnh kiểu màu đậm hay nhạt.
// Dùng cho cả khung ngắm lẫn lúc chỉnh ảnh.

export const PLAIN = { tone: 0, color: 0, depth: 100 }; // tone, color: -100..100; depth: 0..100
const num = v => v < 0 ? '−' + -v : v;
const plain = look => !look.contrast && !look.ai;   // "Gốc" không có gì để đậm nhạt
export const padText = (p, look) => `Tông ${num(p.tone)}  ·  Màu ${num(p.color)}${plain(look) ? '' : '  ·  Độ đậm ' + p.depth}`;

const EDGE = 16; // chấm trắng dừng cách mép bảng chừng này px
const HTML = `<div class="names strip"></div>
<div class="padRow">
  <button class="disc small" aria-label="Đóng bảng màu"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>
  <div class="pad" tabindex="0" role="group" aria-label="Bảng màu: ngang là độ rực, dọc là tông sáng"><i></i><b></b></div>
  <button class="disc small" aria-label="Trả về mặc định"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 3.5v5h5"/></svg></button>
</div>
<input class="depth" type="range" min="0" max="100" aria-label="Độ đậm">`;

// looks: [{ name, hue }]. on: { pick(i), change(), end(), close() }.
// Trả về show(i, state): mở kiểu thứ i. state được sửa trực tiếp khi người dùng kéo.
export function createPad(host, looks, on) {
  host.innerHTML = HTML;
  const [names, row, depth] = host.children, [close, pad, reset] = row.children;
  let state = { ...PLAIN }, grab = null;

  const place = () => {
    pad.style.setProperty('--x', (state.color + 100) / 200);
    pad.style.setProperty('--y', (100 - state.tone) / 200);
    depth.value = state.depth;
  };
  const changed = () => { place(); on.change(); };

  names.replaceChildren(...looks.map((look, i) => {
    const b = document.createElement('button');
    b.textContent = look.name; b.onclick = () => on.pick(i);
    return b;
  }));

  const snap = v => { v = Math.round(Math.max(-1, Math.min(1, v)) * 100); return Math.abs(v) < 5 ? 0 : v; }; // hít nhẹ vào giữa
  const move = e => {
    const r = pad.getBoundingClientRect(), half = r.width / 2 - EDGE;
    const color = snap((e.clientX - grab.x - r.left - r.width / 2) / half), tone = snap((r.top + r.height / 2 - e.clientY + grab.y) / half);
    if (color === state.color && tone === state.tone) return;
    state.color = color; state.tone = tone; changed();
  };
  pad.addEventListener('pointerdown', e => {
    if (grab) return;
    const r = pad.lastElementChild.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    grab = { id: e.pointerId, ...(Math.hypot(x, y) < 26 ? { x, y } : { x: 0, y: 0 }) }; // chạm trúng chấm thì kéo từ chỗ đó, không nhảy
    try { pad.setPointerCapture(e.pointerId); } catch { /* vẫn kéo được trong bảng */ }
    pad.classList.add('held'); move(e);
  });
  pad.addEventListener('pointermove', e => { if (grab?.id === e.pointerId) move(e); });
  for (const type of ['pointerup', 'pointercancel']) pad.addEventListener(type, e => {
    if (grab?.id !== e.pointerId) return;
    grab = null; pad.classList.remove('held'); on.end();
  });
  pad.addEventListener('keydown', e => {
    const [axis, by] = { ArrowLeft: ['color', -5], ArrowRight: ['color', 5], ArrowUp: ['tone', 5], ArrowDown: ['tone', -5] }[e.key] || [];
    if (!axis) return;
    e.preventDefault(); state[axis] = Math.max(-100, Math.min(100, state[axis] + by)); changed(); on.end();
  });
  depth.oninput = () => { state.depth = +depth.value; changed(); };
  depth.onchange = () => on.end();
  reset.onclick = () => { Object.assign(state, PLAIN); changed(); on.end(); };
  close.onclick = () => on.close();

  return (i, next) => {
    state = next; grab = null; pad.classList.remove('held');
    pad.style.setProperty('--h', looks[i].hue ?? 0); pad.classList.toggle('mono', looks[i].sat === 0);
    depth.disabled = plain(looks[i]);
    [...names.children].forEach((b, j) => { b.classList.toggle('on', j === i); b.setAttribute('aria-pressed', j === i); });
    place();
    const b = names.children[i]; names.scrollTo({ left: b.offsetLeft - names.offsetLeft - (names.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
  };
}
