import { W, H, suggest, toGray, createTracker } from './composer.js?v=2';
import { FILTERS, FRAMES, filtered, compose } from './editor.js?v=3';
import { TEMPLATES, drawTemplate, thumbnail } from './templates.js?v=6';

const $ = id => document.getElementById(id);
const video = $('video'), view = $('view'), overlay = $('overlay');
const vctx = view.getContext('2d'), octx = overlay.getContext('2d');
const small = document.createElement('canvas');
small.width = W; small.height = H;
const sctx = small.getContext('2d', { willReadFrequently: true });

let still = null;            // ảnh mẫu hoặc ảnh mở từ máy; null = dùng camera
let pan = { x: 0, y: 0 };    // kéo để giả lập lia máy khi dùng ảnh
let facing = 'environment', stream = null, live = false;
let zoom = 1, grid = true;
let mode = 'idle';           // idle | guiding | framing | ready
let track = null, box = null, goal = null, reason = '', aligned = 0, lost = 0, anim = null, lastTrack = 0;
let template = 0, opacity = 70, ghost = true;
let dirty = true;            // chỉ vẽ lại khi có gì thay đổi, để máy không nóng và lag

function setStatus(text, active = false) {
  if ($('status').textContent !== text) $('status').textContent = text;
  $('status').classList.toggle('active', active);
}

/* ---------- Nguồn hình ---------- */
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus('Trình duyệt chặn camera: cần mở bằng HTTPS hoặc localhost');
    return;
  }
  try {
    stream?.getTracks().forEach(t => t.stop());
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 }, frameRate: { ideal: 30 } },
    });
    video.srcObject = stream;
    await video.play();
    still = null;
    goLive();
  } catch (e) {
    setStatus(e.name === 'NotAllowedError' ? 'Bạn chưa cho phép dùng camera'
      : e.name === 'NotFoundError' ? 'Kh\u00f4ng t\u00ecm th\u1ea5y camera, h\u00e3y m\u1edf \u1ea3nh c\u00f3 s\u1eb5n'
      : 'Không mở được camera: ' + e.message);
  }
}

function useStill(source) {
  stream?.getTracks().forEach(t => t.stop());
  stream = null; still = source; pan = { x: 0, y: 0 };
  goLive();
}

function goLive() {
  live = true;
  $('start').hidden = true;
  view.hidden = !still; video.hidden = !!still;
  $('shutter').disabled = $('suggest').disabled = $('panelBtn').disabled = false;
  resetGuide(); setZoom(1);
}

// Vùng 3:4 của nguồn đang hiện trong khung ngắm.
function sourceRect() {
  const src = still || video;
  const sw = still ? src.width : video.videoWidth, sh = still ? src.height : video.videoHeight;
  if (!sw || !sh) return null;
  const base = Math.min(sw, sh * 3 / 4) * (still ? 0.6 : 1);
  const w = base / zoom, h = w * 4 / 3;
  if (still) {
    const mx = (sw - w) / 2, my = (sh - h) / 2;
    pan.x = Math.max(-mx, Math.min(mx, pan.x)); pan.y = Math.max(-my, Math.min(my, pan.y));
  }
  return { src, x: (sw - w) / 2 + (still ? pan.x : 0), y: (sh - h) / 2 + (still ? pan.y : 0), w, h };
}

function drawSource(ctx, w, h) {
  const r = sourceRect();
  if (!r) return false;
  ctx.save();
  if (!still && facing === 'user') { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(r.src, r.x, r.y, r.w, r.h, 0, 0, w, h);
  ctx.restore();
  return true;
}

function sample() {
  drawSource(sctx, W, H);
  return sctx.getImageData(0, 0, W, H).data;
}

/* ---------- Gợi ý góc ---------- */
function resetGuide() {
  mode = 'idle'; track = box = goal = anim = null; aligned = lost = 0; dirty = true;
  $('suggest').textContent = '✦';
  $('suggest').setAttribute('aria-label', 'Gợi ý góc chụp');
  $('shutter').classList.remove('ready');
  setStatus(template ? TEMPLATES[template].hint : still ? 'Kéo ảnh để lia máy, bấm ✦ để gợi ý' : 'Hướng máy vào cảnh rồi bấm ✦');
}

function beginSuggest() {
  const found = suggest(sample());
  goal = found;
  if (!found) { setStatus('Cảnh quá đơn điệu, thử hướng khác nhé'); return; }
  track = createTracker(found);
  box = { x: found.x, y: found.y, w: found.w, h: found.h };
  reason = found.reason; aligned = lost = 0; mode = 'guiding';
  $('suggest').textContent = '✕';
  $('suggest').setAttribute('aria-label', 'Tắt gợi ý');
}

function updateGuide(now) {
  if (mode === 'guiding') {
    // Khung trượt mượt theo từng khung hình, còn việc dò vị trí chỉ chạy ~14 lần/giây.
    for (const k of ['x', 'y']) box[k] += (goal[k] - box[k]) * 0.25;
    if (now - lastTrack < 70) return;
    lastTrack = now;
    goal = track(toGray(sample()));
    lost = goal.lost ? lost + 1 : 0;
    if (lost > 10) { resetGuide(); setStatus('Mất dấu khung hình, bấm ✦ để tìm lại'); return; }
    const dx = box.x + box.w / 2 - .5, dy = box.y + box.h / 2 - .5;
    if (Math.hypot(dx, dy) < 0.035) {
      setStatus('Đúng tâm rồi, giữ yên…', true);
      if (++aligned > 5) {
        mode = 'framing';
        anim = { t0: now, from: zoom, to: Math.min(zoom / box.w, 6), box: { ...box } };
      }
    } else {
      aligned = 0;
      const h = Math.abs(dx) > .025 ? (dx > 0 ? 'phải' : 'trái') : '';
      const v = Math.abs(dy) > .025 ? (dy > 0 ? 'xuống' : 'lên') : '';
      setStatus('Lia máy ' + [h && 'sang ' + h, v].filter(Boolean).join(' và ') , true);
    }
  } else if (mode === 'framing') {
    const p = Math.min(1, (now - anim.t0) / 700), e = p * p * (3 - 2 * p);
    zoom = anim.from + (anim.to - anim.from) * e;
    const k = zoom / anim.from, b = anim.box;
    box = { x: .5 + (b.x - .5) * k, y: .5 + (b.y - .5) * k, w: b.w * k, h: b.h * k };
    setStatus('Đang căn khung…', true);
    if (p === 1) {
      mode = 'ready'; box = null; markZoom();
      $('shutter').classList.add('ready');
      setStatus(still ? 'Đẹp rồi, chụp thôi!'
        : `Đẹp rồi! Muốn nét nhất: bấm Camera iPhone, zoom ${zoom.toFixed(1).replace('.', ',')}x`, true);
      navigator.vibrate?.(40);
    }
  }
}

function drawOverlay() {
  const w = overlay.width, h = overlay.height;
  octx.clearRect(0, 0, w, h);
  if (grid) {
    octx.strokeStyle = 'rgba(255,255,255,.45)'; octx.lineWidth = 1.5; octx.setLineDash([]);
    octx.beginPath();
    for (const f of [1 / 3, 2 / 3]) {
      octx.moveTo(w * f, 0); octx.lineTo(w * f, h);
      octx.moveTo(0, h * f); octx.lineTo(w, h * f);
    }
    octx.stroke();
  }
  if (template && mode === 'idle') drawTemplate(octx, TEMPLATES[template], w, h, opacity / 100, ghost);
  if (mode === 'ready') {
    octx.strokeStyle = '#ffcc0a'; octx.lineWidth = 8; octx.setLineDash([]);
    octx.strokeRect(4, 4, w - 8, h - 8);
  }
  if (!box) return;
  const bx = box.x * w, by = box.y * h, bw = box.w * w, bh = box.h * h;
  octx.strokeStyle = '#ffcc0a'; octx.lineWidth = 6; octx.setLineDash([]); octx.lineJoin = 'round';
  octx.strokeRect(bx, by, bw, bh);
  if (mode !== 'guiding') return;
  const cx = w / 2, cy = h / 2;
  octx.lineWidth = 4;
  octx.beginPath();
  octx.moveTo(cx - 16, cy); octx.lineTo(cx + 16, cy); octx.moveTo(cx, cy - 16); octx.lineTo(cx, cy + 16);
  octx.stroke();
  octx.setLineDash([12, 10]);
  octx.beginPath(); octx.moveTo(cx, cy); octx.lineTo(bx + bw / 2, by + bh / 2); octx.stroke();
  octx.setLineDash([]);
  octx.fillStyle = '#ffcc0a';
  octx.beginPath(); octx.arc(bx + bw / 2, by + bh / 2, 9, 0, 7); octx.fill();

  octx.font = '600 25px -apple-system, "Segoe UI", sans-serif';
  const tw = octx.measureText(reason).width + 32;
  const tx = Math.max(8, Math.min(w - tw - 8, bx + bw / 2 - tw / 2));
  const ty = Math.max(8, Math.min(h - 52, by + bh + 12));
  octx.fillStyle = 'rgba(0,0,0,.65)'; octx.fillRect(tx, ty, tw, 42);
  octx.fillStyle = '#ffcc0a'; octx.textBaseline = 'middle'; octx.fillText(reason, tx + 16, ty + 22);
}

function loop(now) {
  if (live && $('editor').hidden) {
    if (still) drawSource(vctx, view.width, view.height);
    if (mode === 'guiding' || mode === 'framing') { updateGuide(now); dirty = true; }
    if (!still) {
      // Trình duyệt tự hiện video bằng GPU, không phải chép từng khung sang canvas.
      const t = `scale(${facing === 'user' ? -zoom : zoom}, ${zoom})`;
      if (video.style.transform !== t) video.style.transform = t;
    }
    if (dirty) { dirty = false; drawOverlay(); }
  }
  requestAnimationFrame(loop);
}

/* ---------- Nút điều khiển ---------- */
function markZoom() {
  for (const b of $('zooms').querySelectorAll('[data-zoom]')) b.classList.toggle('on', Math.abs(b.dataset.zoom - zoom) < 0.01);
}
function setZoom(z) { zoom = z; markZoom(); }

$('zooms').onclick = e => {
  if (!e.target.dataset.zoom || !live) return;
  resetGuide(); setZoom(+e.target.dataset.zoom);
};
$('startBtn').onclick = startCamera;
$('flipBtn').onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; startCamera(); };
$('importBtn').onclick = () => $('file').click();
async function readImage(file, maxSide) {
  const img = new Image(), url = URL.createObjectURL(file);
  try {
    img.src = url; await img.decode();
    const c = document.createElement('canvas'), k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
$('file').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try { useStill(await readImage(file, 3000)); } catch { setStatus('Không đọc được ảnh này'); }
};

// Chụp bằng app Camera của máy: ảnh đủ độ phân giải, có xử lý ảnh của Apple.
$('nativeBtn').onclick = () => $('nativeFile').click();
$('nativeFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  setStatus('Đang mở ảnh…', true);
  try { setPhoto(await readImage(file, 4032), 'Camera máy'); }
  catch { setStatus('Không đọc được ảnh này'); }
};
$('nativeFile').addEventListener('cancel', () => reviveCamera());

// Mở Camera máy sẽ làm iPhone ngắt camera của trang web, nên quay lại thì bật lại.
function reviveCamera() {
  if (!live || still || document.hidden || !$('editor').hidden) return;
  const t = stream?.getVideoTracks()[0];
  if (!t || t.readyState === 'ended' || t.muted) startCamera();
  else video.play().catch(() => {});
}
document.addEventListener('visibilitychange', () => setTimeout(reviveCamera, 600));

$('gridBtn').onclick = e => {
  grid = !grid; dirty = true;
  e.currentTarget.classList.toggle('on', grid);
  e.currentTarget.setAttribute('aria-pressed', grid);
};
$('suggest').onclick = () => {
  showPanel(false);
  if (mode === 'idle') beginSuggest();
  else { resetGuide(); setZoom(1); }
};

/* ---------- Mẫu bố cục ---------- */
$('templates').replaceChildren(...TEMPLATES.map((t, i) => {
  const b = document.createElement('button');
  b.append(thumbnail(t), t.name);
  b.classList.toggle('on', i === 0);
  b.onclick = () => {
    template = i;
    if (mode !== 'idle') setZoom(1);
    resetGuide();
    [...$('templates').children].forEach((x, j) => x.classList.toggle('on', j === i));
    $('opacity').hidden = i === 0;
    const s = $('templates');
    s.scrollTo({ left: b.offsetLeft - s.offsetLeft - (s.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
  };
  return b;
}));
function showPanel(open) {
  $('panel').hidden = !open; $('zooms').hidden = open;
  $('panelBtn').classList.toggle('on', open);
  $('panelBtn').setAttribute('aria-expanded', open);
}
$('panelBtn').onclick = () => showPanel($('panel').hidden);
$('stage').addEventListener('click', e => { if (!e.target.closest('#panel')) showPanel(false); });

function setOpacity(v) {
  opacity = Math.max(20, Math.min(100, v)); dirty = true;
  $('opVal').textContent = opacity + '%';
}
$('ghostBtn').onclick = () => {
  ghost = !ghost; dirty = true;
  $('ghostBtn').classList.toggle('on', ghost);
  $('ghostBtn').setAttribute('aria-pressed', ghost);
};
$('opDown').onclick = () => setOpacity(opacity - 10);
$('opUp').onclick = () => setOpacity(opacity + 10);

let drag = null;
$('stage').onpointerdown = e => { if (still) drag = { x: e.clientX, y: e.clientY }; };
window.addEventListener('pointermove', e => {
  if (!drag || !still) return;
  const k = sourceRect().w / $('stage').clientWidth;
  pan.x -= (e.clientX - drag.x) * k; pan.y -= (e.clientY - drag.y) * k;
  drag = { x: e.clientX, y: e.clientY };
});
window.addEventListener('pointerup', () => { drag = null; });
window.addEventListener('pointercancel', () => { drag = null; });

// Thước cân bằng: iPhone phải xin quyền sau một lần chạm.
let levelOn = false;
function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || Math.abs(g.y) < 2) return;
  const deg = Math.atan(g.x / g.y) * 180 / Math.PI;
  $('level').hidden = false;
  $('level').style.transform = `rotate(${deg}deg)`;
  $('level').classList.toggle('flat', Math.abs(deg) < 1);
}
$('levelBtn').onclick = async () => {
  if (!levelOn) {
    try {
      if (window.DeviceMotionEvent?.requestPermission && await DeviceMotionEvent.requestPermission() !== 'granted') {
        setStatus('Chưa có quyền cảm biến chuyển động'); return;
      }
    } catch { setStatus('Không dùng được cảm biến chuyển động'); return; }
    window.addEventListener('devicemotion', onMotion);
  } else {
    window.removeEventListener('devicemotion', onMotion);
    $('level').hidden = true;
  }
  levelOn = !levelOn;
  $('levelBtn').classList.toggle('on', levelOn);
  $('levelBtn').setAttribute('aria-pressed', levelOn);
};

/* ---------- Chụp và chỉnh ảnh ---------- */
let photo = null, shotAt = null, filterIdx = 0, frame = 'Không', graded = null;
let preview = null;          // bản nhỏ để chỉnh cho mượt; ảnh gốc chỉ xử lý lúc lưu

const MAX_WIDTH = 3024; // stay under the iPhone canvas memory limit

function crop(src, r) {
  const c = document.createElement('canvas');
  c.width = Math.min(MAX_WIDTH, Math.round(r.w)); c.height = Math.round(c.width * 4 / 3);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  if (!still && facing === 'user') { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return c;
}

// Full-resolution still from the sensor; null when unsupported or no better than video.
async function takeStill(r) {
  const track = stream?.getVideoTracks()[0];
  if (still || !track || !window.ImageCapture) return null;
  const vw = video.videoWidth, vh = video.videoHeight;
  try {
    const blob = await Promise.race([
      new ImageCapture(track).takePhoto(),
      new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 3000)),
    ]);
    const img = await createImageBitmap(blob);
    const k = Math.min(img.width / vw, img.height / vh);
    // A rotated photo cannot be mapped onto the preview.
    const sameWay = (img.width > img.height) === (vw > vh);
    const c = sameWay && k > 1.05 ? crop(img, {
      x: img.width / 2 + (r.x - vw / 2) * k, y: img.height / 2 + (r.y - vh / 2) * k,
      w: r.w * k, h: r.h * k,
    }) : null;
    img.close();
    return c;
  } catch { return null; }
}

$('shutter').onclick = async () => {
  const r = sourceRect();
  if (!r) return;
  const fallback = crop(r.src, r); // grabbed first, so the moment is never lost
  $('shutter').disabled = $('suggest').disabled = true;
  setStatus('\u0110ang ch\u1ee5p, gi\u1eef y\u00ean m\u00e1y\u2026', true);
  const sharp = await takeStill(r);
  $('shutter').disabled = $('suggest').disabled = false;
  setPhoto(sharp || fallback, still ? 'ảnh có sẵn' : sharp ? 'ảnh tĩnh' : 'khung video');
};

function setPhoto(c, source) {
  $('info').textContent = `${c.width}×${c.height} · ${source}`;
  photo = c; shotAt = new Date(); filterIdx = 0; frame = 'Không';
  preview = filtered(c, FILTERS[0], Math.min(1080, c.width));
  $('thumb').style.backgroundImage = `url(${filtered(preview, FILTERS[0], 120).toDataURL('image/jpeg')})`;
  $('thumb').disabled = false;
  openEditor();
}
$('thumb').onclick = () => openEditor();

function openEditor() {
  $('camera').hidden = true; $('editor').hidden = false;
  $('filters').replaceChildren(...FILTERS.map((f, i) => {
    const b = document.createElement('button');
    b.append(filtered(preview, f, 120), f.name);
    b.onclick = () => { filterIdx = i; graded = null; render(); };
    return b;
  }));
  $('frames').replaceChildren(...FRAMES.map(name => {
    const b = document.createElement('button');
    b.textContent = name;
    b.onclick = () => { frame = name; render(); };
    return b;
  }));
  graded = null; render();
}

function render() {
  graded ||= filtered(preview, FILTERS[filterIdx]);
  compose($('result'), graded, frame, $('caption').value.trim(), shotAt, photo);
  [...$('filters').children].forEach((b, i) => b.classList.toggle('on', i === filterIdx));
  [...$('frames').children].forEach((b, i) => b.classList.toggle('on', FRAMES[i] === frame));
  $('captionRow').hidden = frame !== 'Thông tin';
}
$('caption').value = localStorage.getItem('caption') || '';
$('caption').oninput = () => { localStorage.setItem('caption', $('caption').value); render(); };

function closeEditor() {
  $('editor').hidden = true; $('camera').hidden = false;
  if (live) { if (mode !== 'idle') setZoom(1); resetGuide(); }
  else setStatus('Hướng máy vào cảnh rồi bấm ✦');
  reviveCamera();
}
$('discard').onclick = () => {
  photo = preview = graded = null;
  $('thumb').style.backgroundImage = ''; $('thumb').disabled = true;
  closeEditor();
};
$('save').onclick = () => {
  const full = document.createElement('canvas');
  compose(full, filtered(photo, FILTERS[filterIdx]), frame, $('caption').value.trim(), shotAt, photo);
  full.toBlob(blob => { full.width = full.height = 0; saveBlob(blob); }, 'image/jpeg', 0.95);
};
async function saveBlob(blob) {
  if (!blob) { $('info').textContent = 'Không tạo được ảnh, hãy thử lại'; return; }
  const file = new File([blob], `goc-dep-${Date.now()}.jpg`, { type: 'image/jpeg' });
  // Trên điện thoại, bảng chia sẻ có mục "Lưu hình ảnh" vào thư viện.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); closeEditor(); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  closeEditor();
}

requestAnimationFrame(loop);
