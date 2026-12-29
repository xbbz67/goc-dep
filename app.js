import { W, H, suggest, toGray, createTracker } from './composer.js?v=12';
import { FILTERS, FRAMES, filtered, compose } from './editor.js?v=3';
import { TEMPLATES, drawTemplate, thumbnail } from './templates.js?v=8';
import { createLive } from './live.js?v=9';
import { loadVision, findSubjects } from './vision.js?v=13';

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
let opening = false;
let lens = 1;                // 1 = ống kính chính, 0.5 = góc siêu rộng
let hw = null, hwNow = 1;    // zoom phần cứng nếu máy hỗ trợ, và mức đang áp dụng
let mainId = null, ultraId = null;
let settling = false, settleTimer = 0, pinch = null;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

async function openStream(pick) {
  const ask = () => navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { ...pick, width: { ideal: 1920 }, height: { ideal: 1440 }, frameRate: { ideal: 30 } },
  });
  const old = stream;
  let next;
  // Xin luồng mới trước khi tắt luồng cũ: đang có quyền thì trình duyệt không hỏi lại.
  try { next = await ask(); } catch (e) {
    if (!old || e.name === 'NotAllowedError') throw e;
    old.getTracks().forEach(t => t.stop()); // có máy chỉ cho mở một camera một lúc
    next = await ask();
  }
  stream = next;
  video.srcObject = next;
  old?.getTracks().forEach(t => t.stop());
  await video.play();
}

// Web không đọc được tên máy, nên hỏi thẳng camera xem có những ống kính và mức zoom nào.
async function readLenses() {
  const t = stream.getVideoTracks()[0], s = t.getSettings?.() || {}, z = t.getCapabilities?.().zoom;
  lens = hwNow = 1; ultraId = null; mainId = s.deviceId;
  hw = z && z.max > z.min ? { min: z.min, max: z.max, base: s.zoom || Math.max(1, z.min) } : null;
  if (facing === 'environment' && !(hw && hw.min / hw.base < 0.7)) {
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    ultraId = all.find(d => d.kind === 'videoinput' && d.deviceId !== mainId
      && /ultra|siêu rộng|cực rộng/i.test(d.label))?.deviceId || null;
  }
}

async function startCamera() {
  if (opening) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus('Trình duyệt chặn camera: cần mở bằng HTTPS hoặc localhost');
    return;
  }
  opening = true;
  try {
    await openStream({ facingMode: facing });
    await readLenses();
    still = null;
    goLive();
  } catch (e) {
    setStatus(e.name === 'NotAllowedError' ? 'Bạn chưa cho phép dùng camera'
      : e.name === 'NotFoundError' ? 'Không tìm thấy camera, hãy mở ảnh có sẵn'
      : 'Không mở được camera: ' + e.message);
  } finally { opening = false; }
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
  $('shutter').disabled = $('suggest').disabled = $('panelBtn').disabled = $('colorBtn').disabled = false;
  renderZooms(); resetGuide(); setZoom(1);
  setTimeout(() => loadVision().catch(() => {}), 1500);
}

/* ---------- Zoom ---------- */
const minZoom = () => still ? 1 : hw && hw.min / hw.base < 0.7 ? hw.min / hw.base : ultraId ? 0.5 : 1;
const maxZoom = () => !still && hw ? clamp(hw.max / hw.base, 5, 10) : 5;
// Phần zoom số còn lại sau khi trừ phần ống kính và phần cứng đã làm.
const digital = () => still ? zoom : Math.max(1, zoom / (lens * hwNow));

function renderZooms() {
  const stops = minZoom() < 1 ? [Math.round(minZoom() * 10) / 10, 1, 2] : [1, 2];
  $('zooms').replaceChildren(...stops.map(z => {
    const b = document.createElement('button'); b.dataset.zoom = z; return b;
  }));
}
const zoomText = z => String(Math.round(z * 10) / 10).replace('.', ',');
function markZoom() {
  const all = [...$('zooms').children];
  const at = Math.max(0, all.filter(b => +b.dataset.zoom <= zoom + 0.01).length - 1);
  all.forEach((b, i) => { b.classList.toggle('on', i === at); b.textContent = i === at ? zoomText(zoom) + 'x' : zoomText(+b.dataset.zoom); });
}
function setZoom(z) { zoom = clamp(z, minZoom(), maxZoom()); markZoom(); settleSoon(); }

// Thước zoom kiểu iPhone: chạy theo ngón tay, vạch vàng ở giữa là mức hiện tại, tự ẩn khi thả tay.
const DIAL = 130; // số px để zoom tăng e lần
let dialTimer = 0;
const dialMarks = () => [minZoom(), 1, 2, 3, 5, 10].filter((z, i) => i === 0 || (z > minZoom() + 0.01 && z <= maxZoom() + 0.01));
function showDial() {
  const c = $('dial'), dpr = window.devicePixelRatio || 1;
  $('stage').classList.add('dialing');
  clearTimeout(dialTimer);
  dialTimer = setTimeout(() => $('stage').classList.remove('dialing'), 900);
  const w = c.clientWidth, h = c.clientHeight, mid = w / 2;
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const at = z => mid + DIAL * Math.log(z / zoom);
  x.fillStyle = 'rgba(255,255,255,.6)';
  for (let z = minZoom(); z <= maxZoom() + 0.001; z += z < 0.995 ? 0.05 : z < 1.995 ? 0.1 : z < 4.995 ? 0.25 : 0.5) {
    const p = at(z); if (p > 0 && p < w) x.fillRect(p - .5, 40, 1, 9);
  }
  x.font = '600 12px -apple-system, "Segoe UI", sans-serif'; x.textAlign = 'center'; x.fillStyle = '#fff';
  for (const z of dialMarks()) {
    const p = at(z); if (p < 0 || p > w) continue;
    x.fillRect(p - 1, 36, 2, 17);
    if (Math.abs(p - mid) > 34) x.fillText(zoomText(z), p, 28); // nhường chỗ cho số đang chọn
  }
  x.fillStyle = '#ffcc0a'; x.fillRect(mid - 1, 32, 2, 24);
  x.font = '700 16px -apple-system, "Segoe UI", sans-serif'; x.fillText(zoomText(zoom) + 'x', mid, 24);
}
// Hít nhẹ vào các mức tròn cho dễ dừng đúng chỗ.
const snap = z => dialMarks().find(m => Math.abs(Math.log(z / m)) < 0.025) || z;

function settleSoon() {
  if (!settleTimer) settleTimer = setTimeout(() => { settleTimer = 0; settle(); }, 150);
}
// Zoom số phản hồi ngay theo ngón tay; hàm này chuyển dần sang ống kính/phần cứng để ảnh nét hơn.
async function settle() {
  if (still || !stream || mode === 'guiding' || mode === 'framing') return;
  if (settling || opening) { settleSoon(); return; }
  settling = true;
  const target = zoom, wide = !!ultraId && target < 0.98;
  try {
    if (wide !== lens < 1) {
      if (pinch) return; // đổi ống kính sau khi nhấc tay, tránh giật giữa chừng
      opening = true;
      try {
        await openStream({ deviceId: { exact: wide ? ultraId : mainId } });
        lens = wide ? 0.5 : 1; hwNow = 1;
      } catch {
        ultraId = null; lens = 1; hwNow = 1; renderZooms();
        opening = false; startCamera();
      } finally { opening = false; }
    } else if (hw && lens === 1) {
      const f = clamp(target, hw.min / hw.base, hw.max / hw.base);
      if (Math.abs(f - hwNow) > 0.02) {
        const t = stream.getVideoTracks()[0];
        try {
          await t.applyConstraints({ advanced: [{ zoom: hw.base * f }] });
          hwNow = (t.getSettings().zoom || hw.base * f) / hw.base;
        } catch { hw = null; renderZooms(); markZoom(); }
      }
    }
  } finally { settling = false; }
  if (zoom !== target) settleSoon();
}

// Vùng 3:4 của nguồn đang hiện trong khung ngắm.
function sourceRect() {
  const src = still || video;
  const sw = still ? src.width : video.videoWidth, sh = still ? src.height : video.videoHeight;
  if (!sw || !sh) return null;
  const base = Math.min(sw, sh * 3 / 4) * (still ? 0.6 : 1);
  const w = base / digital(), h = w * 4 / 3;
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
  mode = 'idle'; track = box = goal = anim = null; aligned = lost = 0; dirty = true; wantTap = false;
  $('suggest').textContent = '✦';
  $('suggest').setAttribute('aria-label', 'Gợi ý góc chụp');
  $('shutter').classList.remove('ready'); $('nextIdea').hidden = true;
  $('zooms').hidden = !$('panel').hidden || !$('colorPanel').hidden;
  setStatus(template ? TEMPLATES[template].hint : still ? 'Kéo ảnh để lia máy, bấm ✦ để gợi ý' : 'Hướng máy vào cảnh rồi bấm ✦');
}

let ideas = [], ideaAt = 0, thinking = false;
let subjects = [], subjectAt = { x: 0, y: 0 }; // subjectAt: vị trí góc đang gợi ý lúc phân tích
let wantTap = false;                           // AI không nhận ra gì, chờ người dùng chạm chọn

async function look() {
  await Promise.race([loadVision(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 25000))]);
  const shot = document.createElement('canvas'); shot.width = 480; shot.height = 640;
  drawSource(shot.getContext('2d'), 480, 640);
  return findSubjects(shot);
}

// tap: chỗ người dùng vừa chạm khi app đang hỏi muốn chụp gì.
async function beginSuggest(tap = null) {
  if (thinking) return;
  thinking = true; $('suggest').disabled = true;
  let found = [];
  try {
    setStatus('AI đang xem cảnh…', true);
    const slow = setTimeout(() => setStatus('Đang tải AI, chỉ lần đầu…', true), 1500);
    try { found = await look(); } catch (e) { console.warn('AI không chạy được:', e); }
    clearTimeout(slow);
    if (mode !== 'idle' || !$('editor').hidden) return;
    subjects = found;
    if (tap) pickAt(tap.x, tap.y);
    // Chỉ thấy đồ nền (lò nướng, ghế…) thì hỏi, không đoán bừa.
    else if (subjects[0]?.minor || !propose(false)) {
      wantTap = true;
      setStatus('Chưa rõ bạn muốn chụp gì.\nChạm vào vật đó nhé', true);
    }
  } finally { thinking = false; $('suggest').disabled = false; }
}

function propose(picked) {
  const list = suggest(sample(), subjects, picked);
  if (!list.length) return false;
  ideas = list; wantTap = false;
  showIdea(0, 0, 0);
  $('suggest').textContent = '✕';
  $('suggest').setAttribute('aria-label', 'Tắt gợi ý');
  return true;
}

// Máy đã lia đi bao nhiêu kể từ lúc phân tích.
const drift = () => mode === 'guiding' ? { x: goal.x - subjectAt.x, y: goal.y - subjectAt.y } : { x: 0, y: 0 };

function showIdea(i, dx, dy) {
  const it = ideas[i];
  ideaAt = i; subjectAt = { x: it.x, y: it.y }; goal = { ...it, x: it.x + dx, y: it.y + dy };
  track = createTracker(it, dx, dy);
  box = { x: goal.x, y: goal.y, w: it.w, h: it.h };
  reason = it.reason[0].toUpperCase() + it.reason.slice(1); aligned = lost = 0; mode = 'guiding'; $('zooms').hidden = true;
  $('nextIdea').hidden = ideas.length < 2;
  $('nextIdea').textContent = `Góc khác ${i + 1}/${ideas.length}`;
}
$('nextIdea').onclick = e => {
  e.stopPropagation();
  if (mode !== 'guiding') return;
  const d = drift(); showIdea((ideaAt + 1) % ideas.length, d.x, d.y);
};

// Chạm vào một vật để lấy nó làm chủ thể; chạm chỗ AI không biết thì lấy vùng quanh ngón tay.
function pickAt(x, y) {
  const d = drift();
  subjects = subjects.map(s => ({ ...s, x: s.x + d.x, y: s.y + d.y }));
  const hit = subjects.filter(s => Math.abs(x - s.x) < s.w / 2 && Math.abs(y - s.y) < s.h / 2)
    .sort((a, b) => a.w * a.h - b.w * b.h)[0]
    || { kind: 'thing', name: 'vật bạn chọn', x, y, w: .3, h: .28, weight: 1 };
  subjects = [hit, ...subjects.filter(s => s !== hit && s.name !== 'vật bạn chọn')];
  if (!propose(true)) { resetGuide(); wantTap = true; setStatus('Vật này sát mép quá, lia máy lại gần rồi chạm lần nữa', true); }
}

// Chỉ ghi tên lên từng vật, không vẽ ô, để khung vàng là khung duy nhất trên màn hình.
function drawSubjects(w, h) {
  const d = drift();
  octx.save();
  octx.font = '600 24px -apple-system, "Segoe UI", sans-serif'; octx.textBaseline = 'middle'; octx.textAlign = 'center';
  const placed = [];
  subjects.forEach((s, i) => {
    const x = (s.x + d.x) * w, y = (s.y + d.y) * h, tw = octx.measureText(s.name).width + 28;
    if (i > 4 || (i && s.weight < 0.12 * subjects[0].weight)) return;
    if (placed.some(p => Math.abs(p.x - x) < (p.tw + tw) / 2 && Math.abs(p.y - y) < 44)) return;
    placed.push({ x, y, tw });
    octx.fillStyle = i ? 'rgba(0,0,0,.55)' : '#fff'; octx.fillRect(x - tw / 2, y - 19, tw, 38);
    octx.fillStyle = i ? '#fff' : '#000'; octx.fillText(s.name, x, y + 1);
  });
  octx.restore();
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
        mode = 'framing'; $('nextIdea').hidden = true; $('zooms').hidden = false;
        anim = { t0: now, from: zoom, to: Math.min(zoom / box.w, maxZoom()), box: { ...box } };
      }
    } else {
      aligned = 0;
      const h = Math.abs(dx) > .025 ? (dx > 0 ? 'phải' : 'trái') : '';
      const v = Math.abs(dy) > .025 ? (dy > 0 ? 'xuống' : 'lên') : '';
      setStatus(reason + '\nLia máy ' + [h && 'sang ' + h, v].filter(Boolean).join(' và ')  + ' t\u1edbi ch\u1ea5m v\u00e0ng', true);
    }
  } else if (mode === 'framing') {
    const p = Math.min(1, (now - anim.t0) / 700), e = p * p * (3 - 2 * p);
    zoom = anim.from + (anim.to - anim.from) * e;
    const k = zoom / anim.from, b = anim.box;
    box = { x: .5 + (b.x - .5) * k, y: .5 + (b.y - .5) * k, w: b.w * k, h: b.h * k };
    setStatus('Đang căn khung…', true);
    if (p === 1) {
      mode = 'ready'; box = null; markZoom(); settleSoon();
      $('shutter').classList.add('ready');
      setStatus('Đẹp rồi, chụp thôi!', true);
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
  if (mode === 'guiding') drawSubjects(w, h);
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
}

function loop(now) {
  if (live && $('editor').hidden) {
    if (still) drawSource(vctx, view.width, view.height);
    if (mode === 'guiding' || mode === 'framing') { updateGuide(now); dirty = true; }
    if (!still) {
      // Trình duyệt tự hiện video bằng GPU, không phải chép từng khung sang canvas.
      const t = `scale(${facing === 'user' ? -digital() : digital()}, ${digital()})`;
      if (video.style.transform !== t) video.style.transform = t;
    }
    renderLive();
    if (dirty) { dirty = false; drawOverlay(); }
  }
  requestAnimationFrame(loop);
}

/* ---------- Nút điều khiển ---------- */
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

// iPhone may cut the camera while the page is in the background.
function reviveCamera(again = true) {
  if (!live || still || document.hidden || !$('editor').hidden) return;
  const t = stream?.getVideoTracks()[0];
  // A muted track usually resumes by itself; asking again could show the permission prompt.
  if (t?.muted && t.readyState === 'live' && again) setTimeout(() => reviveCamera(false), 2500);
  else if (!t || t.readyState === 'ended' || t.muted) startCamera();
  else video.play().catch(() => {});
}
document.addEventListener('visibilitychange', () => setTimeout(() => reviveCamera(), 600));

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
    $('ghostBtn').hidden = !!t.p;
    const s = $('templates');
    s.scrollTo({ left: b.offsetLeft - s.offsetLeft - (s.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
  };
  return b;
}));
/* ---------- Màu trên khung ngắm ---------- */
let liveIdx = 0, liveKey = '';
const liveCanvas = $('live'), drawLive = createLive(liveCanvas);

function renderLive() {
  if (!liveIdx || !drawLive) { liveCanvas.hidden = true; return; }
  let ok = false;
  if (still) ok = drawLive(view, [0, 0, 1, 1], false, FILTERS[liveIdx]);
  else {
    const r = sourceRect();
    if (!r || video.readyState < 2) return;
    // Bỏ qua khi camera chưa có khung hình mới và không đổi gì.
    const key = [video.currentTime, digital(), liveIdx].join();
    if (key === liveKey && !liveCanvas.hidden) return;
    liveKey = key;
    const vw = video.videoWidth, vh = video.videoHeight;
    ok = drawLive(video, [r.x / vw, r.y / vh, r.w / vw, r.h / vh], facing === 'user', FILTERS[liveIdx]);
  }
  liveCanvas.hidden = !ok;
}

function openColors() {
  const shot = document.createElement('canvas'); shot.width = 120; shot.height = 160;
  drawSource(shot.getContext('2d'), 120, 160);
  $('colors').replaceChildren(...FILTERS.map((f, i) => {
    const b = document.createElement('button');
    b.append(filtered(shot, f), f.name);
    b.classList.toggle('on', i === liveIdx);
    b.onclick = () => {
      liveIdx = i;
      [...$('colors').children].forEach((x, j) => x.classList.toggle('on', j === i));
      $('colorBtn').classList.toggle('on', i > 0);
    };
    return b;
  }));
  showPanel('colorPanel');
}
$('colorBtn').onclick = () => $('colorPanel').hidden ? openColors() : showPanel(false);

// which: 'panel' (mẫu), 'colorPanel' (màu) hoặc false để đóng hết.
function showPanel(which) {
  $('panel').hidden = which !== 'panel'; $('colorPanel').hidden = which !== 'colorPanel';
  $('zooms').hidden = !!which || mode === 'guiding';
  $('panelBtn').classList.toggle('on', which === 'panel');
  $('panelBtn').setAttribute('aria-expanded', which === 'panel');
  $('colorBtn').setAttribute('aria-expanded', which === 'colorPanel');
}
$('panelBtn').onclick = () => showPanel($('panel').hidden && 'panel');
$('stage').addEventListener('click', e => {
  if (e.target.closest('.sheet, #zooms, #start')) return;
  if (!$('panel').hidden || !$('colorPanel').hidden) { showPanel(false); return; }
  if (!live || dragged || !(mode === 'guiding' || (mode === 'idle' && wantTap))) return;
  const r = $('stage').getBoundingClientRect();
  const at = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  if (mode === 'guiding') pickAt(at.x, at.y); else beginSuggest(at);
});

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

// Một ngón: kéo ảnh có sẵn. Hai ngón: chụm để zoom. Vuốt ngang hàng nút zoom: zoom bằng một tay.
let drag = null, slide = null;
let dragged = false, downAt = null; // tach cu cham khoi cu keo
const fingers = new Map();
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
$('stage').addEventListener('pointerdown', e => {
  if (!live || e.target.closest('.sheet')) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 1) { downAt = { x: e.clientX, y: e.clientY }; dragged = false; }
  if (fingers.size === 2) {
    dragged = true;
    drag = slide = null;
    if (mode !== 'idle') resetGuide();
    pinch = { d: spread(), z: zoom };
  } else if (e.target.closest('#zooms')) slide = { x: e.clientX, z: zoom, moved: false };
  else if (still) drag = { x: e.clientX, y: e.clientY };
});
window.addEventListener('pointermove', e => {
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) dragged = true;
  if (pinch) { if (fingers.size === 2) { setZoom(pinch.z * spread() / pinch.d); showDial(); } return; }
  if (slide) {
    const dx = e.clientX - slide.x;
    if (!slide.moved && Math.abs(dx) > 4) { slide.moved = true; if (mode !== 'idle') resetGuide(); }
    if (slide.moved) { setZoom(snap(slide.z * Math.exp(-dx / DIAL))); showDial(); }
    return;
  }
  if (!drag || !still) return;
  const k = sourceRect().w / $('stage').clientWidth;
  pan.x -= (e.clientX - drag.x) * k; pan.y -= (e.clientY - drag.y) * k;
  drag = { x: e.clientX, y: e.clientY };
});
function lift(e) {
  fingers.delete(e.pointerId);
  drag = null;
  if (pinch && fingers.size < 2) { pinch = null; settleSoon(); }
}
window.addEventListener('pointerup', lift);
window.addEventListener('pointercancel', lift);
$('stage').addEventListener('wheel', e => {
  if (!live || e.target.closest('.sheet')) return;
  e.preventDefault();
  if (mode !== 'idle') resetGuide();
  setZoom(zoom * Math.exp(-e.deltaY / 400)); showDial();
}, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault()); // Safari phóng to cả trang

$('zooms').onclick = e => {
  if (!e.target.dataset.zoom || !live || slide?.moved) return;
  resetGuide(); setZoom(+e.target.dataset.zoom);
};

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
  if (opening) return;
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
  photo = c; shotAt = new Date(); filterIdx = liveIdx; frame = 'Không';
  preview = filtered(c, FILTERS[0], Math.min(1080, c.width));
  $('thumb').style.backgroundImage = `url(${filtered(preview, FILTERS[filterIdx], 120).toDataURL('image/jpeg')})`;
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

// Already allowed: open the camera straight away.
navigator.permissions?.query({ name: 'camera' })
  .then(p => { if (p.state === 'granted' && !live) startCamera(); }).catch(() => {});
