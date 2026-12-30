import { W, H, suggest, toGray, createTracker, framedWell, lightOf, mostStriking } from './composer.js?v=20';
import { FILTERS, FRAMES, filtered, compose, styled } from './editor.js?v=20';
import { createPad, padText, PLAIN } from './pad.js?v=20';
import { TEMPLATES, drawTemplate, thumbnail } from './templates.js?v=20';
import { createLive, smoothPhoto } from './live.js?v=20'; // live = màu xem trực tiếp trên khung ngắm
import { loadVision, findSubjects, background, aiReady, loaded } from './vision.js?v=20';
import { OK_TEXT, alignPerson, alignCircles, tipFor, recommendText } from './advice.js?v=20';
import { autoTone } from './tone.js?v=20';
import { canRecord, record, paint, fileName } from './record.js?v=20';

const VERSION = 20;          // tăng cùng version.json mỗi lần phát hành

const $ = id => document.getElementById(id);
const wait = ms => new Promise(ok => setTimeout(ok, ms));
const video = $('video'), view = $('view'), overlay = $('overlay');
const vctx = view.getContext('2d'), octx = overlay.getContext('2d');
const small = document.createElement('canvas');
small.width = W; small.height = H;
const sctx = small.getContext('2d', { willReadFrequently: true });

// Safari chặn cookie thì đụng tới localStorage là lỗi: app vẫn phải chạy, chỉ không nhớ được cài đặt.
const recall = key => { try { return localStorage.getItem(key); } catch { return null; } };
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* không nhớ được */ } };
const prefs = { auto: true, tips: true, live: false, tone: true, smooth: true, grid: true };
try { Object.assign(prefs, JSON.parse(recall('prefs'))); } catch { /* dùng mặc định */ }
const savePrefs = () => remember('prefs', JSON.stringify(prefs));

let still = null;            // ảnh mở từ máy; null = dùng camera
let pan = { x: 0, y: 0 };    // kéo để giả lập lia máy khi dùng ảnh
let facing = 'environment', stream = null, live = false;
let zoom = 1, ratio = 3 / 4; // ratio = rộng / cao của ảnh
let shown = 1;               // mức zoom đang hiện, trượt êm theo `zoom`
let mode = 'idle';           // idle | guiding | framing | ready
let track = null, box = null, goal = null, reason = '', aligned = 0, lost = 0, anim = null, lastTrack = 0;
let template = 0, opacity = 70, ghost = true;
let dirty = true;            // chỉ vẽ lại khi có gì thay đổi, để máy không nóng và lag
let shooting = false, film = null, videoMode = false;
const onCamera = () => !$('camera').hidden;
const release = c => { if (c) c.width = c.height = 0; }; // trả bộ nhớ canvas ngay, vì iPhone thu hồi rất chậm

function setStatus(text, active = false, good = false) {
  if ($('status').textContent !== text) $('status').textContent = text;
  $('status').classList.toggle('active', active);
  $('status').classList.toggle('good', good);
}

/* ---------- Nguồn hình ---------- */
let opening = false;
let lens = 1;                // 1 = ống kính chính, 0.5 = góc siêu rộng
let hw = null, hwNow = 1;    // zoom phần cứng nếu máy hỗ trợ, và mức đang áp dụng
let mainId = null, ultraId = null;
let settling = false, settleTimer = 0, pinch = null;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Chuyển động: phần đường còn lại đi được sau dt mili giây, để máy 60 hay 120 hình/giây đều êm như nhau.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const glide = (dt, slow) => calm.matches ? 1 : 1 - Math.exp(-dt / slow);

// Che lúc đổi camera hay ống kính: giữ khung hình cuối trên màn hình, có hình mới thì mờ dần đi, không bị nháy đen.
const cover = $('cover'), cctx = cover.getContext('2d');
let coverId = 0;
function hold(blur) {
  if (still || !stream || !onCamera() || video.readyState < 2) return;
  coverId++;
  cover.width = blur ? 72 : Math.min(1080, Math.round($('stage').clientWidth * (window.devicePixelRatio || 1)));
  cover.height = Math.round(cover.width / ratio);
  if (liveCanvas.hidden) drawSource(cctx, cover.width, cover.height);
  else { liveKey = ''; renderLive(); cctx.drawImage(liveCanvas, 0, 0, cover.width, cover.height); }
  cover.className = blur ? 'blur' : ''; cover.hidden = false;
}
const frames = n => Promise.race([wait(500), video.requestVideoFrameCallback
  ? new Promise(ok => { const next = () => n-- ? video.requestVideoFrameCallback(next) : ok(); next(); }) : wait(n * 40)]);
async function uncover() {
  if (cover.hidden) return;
  const id = coverId;
  await frames(3);
  if (id !== coverId) return;
  cover.classList.add('gone');
  setTimeout(() => { if (id === coverId) cover.hidden = true; }, 260);
}

// 60 hình/giây cho khung ngắm. Máy nào phải giảm độ nét mới lên được 60, hoặc trời tối cần phơi sáng lâu, thì dùng 30.
let fps = 30, dim = false, can60 = {};
try { can60 = JSON.parse(recall('can60')) || {}; } catch { /* thử lại từ đầu */ }
const lensName = () => lens < 1 ? 'ultra' : facing;
const pickFps = name => { fps = prefs.smooth && !dim && can60[name] ? 60 : 30; };
const quality = () => ({ width: { ideal: 1920 }, height: { ideal: 1440 }, frameRate: { ideal: fps } });
async function tuneFps() {
  while (settling || opening) await wait(100);
  const t = stream?.getVideoTracks()[0], name = lensName(), want = prefs.smooth && !dim && can60[name] !== false ? 60 : 30;
  if (!t || still || film || want === fps) return;
  settling = true; hold(false);
  const area = s => (s.width || 0) * (s.height || 0), before = area(t.getSettings());
  const gone = () => stream?.getVideoTracks()[0] !== t; // vừa đổi camera giữa chừng thì kết quả này không nói lên gì
  try {
    fps = want;
    await applyTrack();
    if (want === 60 && !gone()) {
      const now = t.getSettings();
      can60[name] = now.frameRate > 45 && area(now) >= before * .98;
      remember('can60', JSON.stringify(can60));
      if (!can60[name]) { fps = 30; await applyTrack(); }
    }
  } catch { if (!gone()) { fps = 30; can60[name] = false; } } finally { settling = false; if (!opening) uncover(); }
}
setInterval(() => {
  if (!live || still || !onCamera() || document.hidden || film || shooting || mode !== 'idle' || fingers.size || !prefs.smooth || !can60[lensName()]) return;
  const d = sample(); let sum = 0;
  for (let i = 1; i < d.length; i += 16) sum += d[i];
  const mean = sum / (d.length / 16), next = mean < (dim ? 90 : 45);
  if (next !== dim) { dim = next; tuneFps(); }
}, 2500);

async function openStream(pick) {
  const ask = () => navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { ...pick, ...quality() },
  });
  const old = stream;
  let next;
  // Xin luồng mới trước khi tắt luồng cũ: đang có quyền thì trình duyệt không hỏi lại.
  try { next = await ask(); } catch (e) {
    if (!old || e.name === 'NotAllowedError') throw e;
    old.getTracks().forEach(t => t.stop()); // có máy chỉ cho mở một camera một lúc
    next = await ask();
  }
  if (cover.hidden) hold(false);
  stream = next;
  video.srcObject = next;
  old?.getTracks().forEach(t => t.stop());
  next.getVideoTracks()[0].addEventListener('ended', () => { if (stream === next) reviveCamera(); });
  await Promise.race([video.play(), wait(4000)]); // play() may never settle on iPhone
}

// Web không đọc được tên máy, nên hỏi thẳng camera xem có những ống kính và mức zoom nào.
let noUltra = false; // ống góc rộng đã thử mà không mở được
// Camera bị máy ngắt mà chưa mở lại được.
const dead = () => live && !still && stream?.getVideoTracks()[0]?.readyState !== 'live';
async function readLenses() {
  const t = stream.getVideoTracks()[0], s = t.getSettings?.() || {}, z = t.getCapabilities?.().zoom;
  lens = hwNow = 1; ultraId = null; mainId = s.deviceId;
  hw = z && z.max > z.min ? { min: z.min, max: z.max, step: z.step || 0, base: s.zoom || Math.max(1, z.min) } : null;
  if (facing === 'environment' && !noUltra && !(hw && hw.min / hw.base < 0.7)) {
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    ultraId = all.find(d => d.kind === 'videoinput' && d.deviceId !== mainId
      && /ultra|siêu rộng|cực rộng/i.test(d.label))?.deviceId || null;
  }
}

// to: camera cần mở. Mở được rồi mới đổi `facing`, để lỡ bị từ chối thì hình không bị lật ngược.
async function startCamera(to = facing) {
  if (opening) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus('Trình duyệt chặn camera: cần mở bằng HTTPS hoặc localhost');
    return;
  }
  opening = true;
  const before = still;
  try {
    pickFps(to);
    await openStream({ facingMode: to });
    if (still !== before) { stream?.getTracks().forEach(t => t.stop()); stream = null; return; } // user opened a photo meanwhile
    facing = to;
    await readLenses();
    still = null; release(before);
    goLive();
    if (flashOn && facing === 'environment') applyTrack().catch(() => setFlash(false));
    tuneFps();
  } catch (e) {
    const why = e.name === 'NotAllowedError' ? 'Bạn chưa cho phép dùng camera'
      : e.name === 'NotFoundError' ? 'Không tìm thấy camera, hãy mở ảnh có sẵn'
      : 'Không mở được camera: ' + e.message;
    if (still !== before) { /* đã chuyển sang xem ảnh, không cần báo */ }
    else if (dead()) { resetGuide(); setStatus(why + '\nChạm vào màn hình để mở lại', true); }
    else if (live) { pickFps(lensName()); notify(why); } // camera cũ, hoặc ảnh đang mở, vẫn còn đó
    else setStatus(why);
  } finally { opening = false; uncover(); }
}

function useStill(source) {
  if (videoMode) setVideoMode(false);
  stream?.getTracks().forEach(t => t.stop());
  release(still);
  stream = null; still = source; pan = { x: 0, y: 0 }; viewKey = '';
  coverId++; cover.hidden = true;
  setFlash(false);
  goLive();
}

// Tải AI trong lúc người dùng đang ngắm. Rớt mạng, hay AI chết giữa chừng, thì lát sau tự thử lại.
let fetching = false;
async function bringAI() {
  if (fetching) return;
  fetching = true;
  while (!aiReady) { try { await loadVision(); } catch { await wait(30000); } }
  fetching = false;
}
function goLive() {
  live = true;
  $('start').hidden = true;
  view.hidden = !still; video.hidden = !!still;
  for (const id of ['shutter', 'suggest', 'panelBtn', 'toolsBtn', 'flashBtn']) $(id).disabled = false;
  $('liveBtn').disabled = $('videoMode').disabled = !canRecord || !!still;
  renderZooms(); resetGuide(); setZoom(1); shown = zoom; rollLive();
  setTimeout(bringAI, 1500);
}

/* ---------- Tỉ lệ ảnh ---------- */
const RATIOS = [['Gốc', 3 / 4], ['9:16', 9 / 16], ['16:9', 16 / 9], ['1:1', 1], ['4:3', 4 / 3]];
$('ratios').replaceChildren(...RATIOS.map(([name], i) => {
  const b = document.createElement('button');
  b.textContent = name; b.classList.toggle('on', !i); b.setAttribute('aria-pressed', !i);
  b.onclick = () => setRatio(i);
  return b;
}));
function setRatio(i) {
  ratio = RATIOS[i][1]; liveKey = '';
  $('stage').style.setProperty('--ratio', ratio);
  $('stage').classList.toggle('wide', ratio > 3 / 4);
  for (const c of [view, overlay, liveCanvas]) { c.width = 720; c.height = Math.round(720 / ratio); }
  [...$('ratios').children].forEach((x, j) => { x.classList.toggle('on', j === i); x.setAttribute('aria-pressed', j === i); });
  if (mode !== 'idle') setZoom(1);
  resetGuide(); rollLive();
}
// Cầm máy ngang thì ảnh cũng sang khổ ngang, dựng máy lên thì trả về khổ dọc.
const sideways = matchMedia('(orientation: landscape) and (max-height: 480px)');
let held = false;            // lần trước máy đang cầm ngang?
function turn() {
  if (film || shooting || sideways.matches === held) return; // không xoay máy thì giữ nguyên khổ người dùng đã chọn
  held = sideways.matches;
  if (held === ratio > 1) return;
  const i = RATIOS.findIndex(r => Math.abs(r[1] * ratio - 1) < .01);
  if (RATIOS[i][1] !== ratio) setRatio(i);
}

/* ---------- Zoom ---------- */
const minZoom = () => still ? 1 : hw && hw.min / hw.base < 0.7 ? hw.min / hw.base : ultraId ? 0.5 : 1;
const maxZoom = () => !still && hw ? clamp(hw.max / hw.base, 5, 10) : 5;
// Phần zoom số còn lại sau khi trừ phần ống kính và phần cứng đã làm.
const digital = () => still ? shown : Math.max(1, shown / (lens * hwNow));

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
function setZoom(z) { zoom = clamp(z, minZoom(), maxZoom()); markZoom(); settleSoon(!still && hw && zoom < hwNow ? 10 : 150); }
const zooming = () => !!pinch || (fingers.size > 0 && !!slide?.moved) || Math.abs(Math.log(shown / zoom)) > .03;
// Mỗi khung hình đưa mức đang hiện lại gần mức muốn tới.
function glideZoom(dt) {
  if (shown === zoom) return;
  const left = Math.log(zoom / shown);
  let next = Math.abs(left) < .002 ? zoom : shown * Math.exp(left * glide(dt, fingers.size ? 32 : 85));
  // Thu nhỏ mà ống kính chưa kịp lùi thì chờ nó, rồi mới trượt tiếp, để hình không khựng rồi nhảy.
  if (!still && hw && lens === 1 && hwNow > zoom * 1.03) next = Math.max(next, Math.min(shown, hwNow));
  shown = next;
  if ($('stage').classList.contains('dialing')) drawDial();
}

// Thước zoom kiểu iPhone: chạy theo ngón tay, vạch vàng ở giữa là mức hiện tại, tự ẩn khi thả tay.
const DIAL = 130; // số px để zoom tăng e lần
let dialTimer = 0;
const dialMarks = () => [minZoom(), 1, 2, 3, 5, 10].filter((z, i) => i === 0 || (z > minZoom() + 0.01 && z <= maxZoom() + 0.01));
function showDial() {
  $('stage').classList.add('dialing');
  clearTimeout(dialTimer);
  dialTimer = setTimeout(() => $('stage').classList.remove('dialing'), 900);
  drawDial();
}
function drawDial() {
  const c = $('dial'), dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight, mid = w / 2;
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const at = z => mid + DIAL * Math.log(z / shown);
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
  x.font = '700 16px -apple-system, "Segoe UI", sans-serif'; x.fillText(zoomText(shown) + 'x', mid, 24);
}
// Hít nhẹ vào các mức tròn cho dễ dừng đúng chỗ.
const snap = z => dialMarks().find(m => Math.abs(Math.log(z / m)) < 0.025) || z;

// Máy chỉ nhận zoom theo nấc thì lấy nấc ngay dưới, phần lẻ để hình lo.
const hwStep = f => hw.step > 0 ? (hw.min + Math.floor((f * hw.base - hw.min) / hw.step + 1e-6) * hw.step) / hw.base : f;
function settleSoon(ms = 150) {
  if (!settleTimer) settleTimer = setTimeout(() => { settleTimer = 0; settle(); }, ms);
}
// Đèn và zoom phải gửi cùng nhau, vì mỗi lần gửi sẽ thay hết yêu cầu trước đó.
let flashOn = false;
function applyTrack(factor = hwNow) {
  const want = {};
  if (hw && lens === 1) want.zoom = hw.base * factor;
  if (stream.getVideoTracks()[0].getCapabilities?.().torch) want.torch = flashOn && facing === 'environment';
  return stream.getVideoTracks()[0].applyConstraints({ ...quality(), advanced: [want] });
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
      let failed = false;
      opening = true;
      try {
        pickFps(wide ? 'ultra' : facing);
        await openStream({ deviceId: { exact: wide ? ultraId : mainId } });
        lens = wide ? 0.5 : 1; hwNow = 1; tuneFps();
        if (flashOn) await applyTrack().catch(() => setFlash(false));
      } catch { failed = true; } finally { opening = false; }
      if (failed) { noUltra = true; ultraId = null; lens = 1; hwNow = 1; renderZooms(); startCamera(); } else uncover();
    } else if (hw && lens === 1) {
      // Đang zoom thì chỉ phóng bằng hình cho êm, xong mới chỉnh ống kính một lần. Thu nhỏ quá mức ống kính
      // đang giữ thì phải lùi ống kính ngay, và lùi dư ra một chút để còn chỗ trượt tiếp.
      const moving = zooming();
      if (moving && target >= hwNow * .97) { settleSoon(); return; }
      const f = hwStep(clamp(moving ? target * .6 : target, hw.min / hw.base, hw.max / hw.base));
      if (Math.abs(f - hwNow) > 0.02) {
        const t = stream.getVideoTracks()[0];
        if (!moving && !film) hold(false);
        try {
          await applyTrack(f);
          const got = (t.getSettings().zoom || hw.base * f) / hw.base;
          await frames(1); // hình với mức zoom mới tới chậm hơn một nhịp
          if (stream?.getVideoTracks()[0] !== t) return; // đã đổi sang camera khác
          hwNow = got;
        } catch { if (stream?.getVideoTracks()[0] !== t) return; hw = null; renderZooms(); markZoom(); }
        uncover();
      }
      if (moving) settleSoon();
    }
  } finally { settling = false; }
  if (zoom !== target) settleSoon();
}

// Vùng của nguồn đang hiện trong khung ngắm.
function sourceRect() {
  const src = still || video;
  const sw = still ? src.width : video.videoWidth, sh = still ? src.height : video.videoHeight;
  if (!sw || !sh) return null;
  const base = Math.min(sw, sh * ratio) * (still ? 0.6 : 1);
  const w = base / digital(), h = w / ratio;
  if (still) {
    const mx = (sw - w) / 2, my = (sh - h) / 2;
    pan.x = clamp(pan.x, -mx, mx); pan.y = clamp(pan.y, -my, my);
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
let epoch = 0; // tăng mỗi lần đổi trạng thái, để bỏ kết quả AI đã cũ
function resetGuide() {
  mode = 'idle'; track = box = goal = anim = null; aligned = lost = 0; dirty = true; wantTap = false; epoch++;
  $('suggest').textContent = '✦ Gợi ý góc'; $('suggest').classList.remove('on');
  $('suggest').setAttribute('aria-label', 'Gợi ý góc chụp');
  $('nextIdea').hidden = true; setWell(false); offer(null);
  $('zooms').hidden = sheetOpen();
  noticeUntil = 0; setStatus(idleText());
  settleSoon(); // lúc đang căn thì ống kính đứng yên, giờ mới chỉnh cho đúng mức zoom
}
const idleText = () => template ? TEMPLATES[template].hint : still ? 'Kéo ảnh để lia máy, bấm ✦ để gợi ý' : live ? 'Hướng máy vào cảnh rồi bấm ✦' : '';

// Thông báo ngắn: giữ đủ lâu để đọc, không cho lời nhắc của AI đè lên, rồi tự trả về câu chờ.
let noticeUntil = 0;
const READY_TEXT = 'Đẹp rồi, chụp thôi!';
function notify(text) {
  setStatus(text); noticeUntil = performance.now() + 3000;
  setTimeout(() => {
    if ($('status').textContent !== text) return;
    if (mode === 'ready') setStatus(READY_TEXT, true, true);
    else if (mode === 'idle' && !wantTap) setStatus(idleText());
  }, 3000);
}

let ideas = [], ideaAt = 0, thinking = false;
let scene = null, subjects = [], subjectAt = { x: 0, y: 0 }; // subjectAt: vị trí góc đang gợi ý lúc phân tích
let wantTap = false;                           // AI không nhận ra gì, chờ người dùng chạm chọn

const shot = document.createElement('canvas'), shotCtx = shot.getContext('2d'); // one canvas for every look: iPhone frees them late
const loadingText = () => `Đang tải AI ${Math.round(loaded * 100)}%, chỉ lần đầu…`;
// Chờ AI tải xong. Mạng đứng im 25 giây thì thôi, để người dùng tự chạm chọn.
function awaitAI() {
  let at = loaded, since = performance.now();
  return Promise.race([loadVision(), new Promise((_, no) => {
    const t = setInterval(() => {
      if (loaded !== at) { at = loaded; since = performance.now(); }
      if (aiReady || performance.now() - since > 25000) { clearInterval(t); no(new Error('slow')); }
    }, 500);
  })]);
}
async function look(quick = false) {
  if (!aiReady) await awaitAI();
  const k = 640 / Math.max(1, 1 / ratio), sw = Math.round(k), sh = Math.round(k / ratio);
  if (shot.width !== sw || shot.height !== sh) { shot.width = sw; shot.height = sh; }
  drawSource(shotCtx, sw, sh);
  return findSubjects(shot, quick);
}

// tap: chỗ người dùng vừa chạm khi app đang hỏi muốn chụp gì. want: thứ AI vừa tự gợi ý.
async function beginSuggest(tap = null, want = null) {
  if (thinking) return;
  thinking = true; $('suggest').disabled = true; offer(null); setWell(false);
  let found = [];
  const at = epoch; // the user may switch template or cancel while the AI is thinking
  scene = null;
  try {
    const say = () => { if (at === epoch) setStatus(aiReady ? 'AI đang xem cảnh…' : loadingText(), true); };
    const saying = setInterval(say, 300);
    let failed = '';
    say();
    // Khung đầu có thể bị nhoè vì đang lia máy, nên không thấy gì thì nhìn lại một lần nữa.
    for (let i = 0; i < 2 && !failed && !scene && !found.some(s => !s.minor); i++) {
      if (i) await wait(350);
      try { ({ subjects: found, scene } = await look()); } catch (e) {
        console.warn('AI không chạy được:', e); bringAI();
        failed = e.network || e.message === 'slow' ? 'AI chưa tải được, xem lại mạng.' : 'AI vừa bị ngắt, đang bật lại.';
      }
    }
    clearInterval(saying);
    if (at !== epoch || mode !== 'idle' || !onCamera()) return;
    subjects = found;
    if (want) {
      const near = s => Math.hypot(s.x - want.x, s.y - want.y);
      const same = found.filter(s => s.kind === want.kind).sort((a, b) => near(a) - near(b))[0];
      if (want.kind === 'land') { subjects = []; scene ||= want.scene; }
      else if (same) subjects = [same, ...found.filter(s => s !== same)];
    }
    if (subjects[0]?.minor && scene) subjects = [];
    if (tap) pickAt(tap.x, tap.y);
    // Chỉ thấy đồ nền (lò nướng, ghế…) thì hỏi, không đoán bừa.
    else if (subjects[0]?.minor || !propose(false)) {
      wantTap = true;
      setStatus((failed || 'Chưa rõ bạn muốn chụp gì.') + '\nChạm vào vật đó nhé', true);
    }
  } finally { thinking = false; $('suggest').disabled = false; }
}

function propose(picked) {
  const list = suggest(sample(), subjects, picked, scene);
  if (!list.length) return false;
  ideas = list; wantTap = false;
  showIdea(0, 0, 0);
  $('suggest').textContent = '✕ Tắt gợi ý'; $('suggest').classList.add('on');
  $('suggest').setAttribute('aria-label', 'Tắt gợi ý');
  return true;
}

// Máy đã lia đi bao nhiêu kể từ lúc phân tích.
const drift = () => mode === 'guiding' ? { x: goal.x - subjectAt.x, y: goal.y - subjectAt.y } : { x: 0, y: 0 };

function showIdea(i, dx, dy) {
  const it = ideas[i];
  ideaAt = i; subjectAt = { x: it.x, y: it.y }; goal = { ...it, x: it.x + dx, y: it.y + dy };
  track = createTracker(it, dx, dy); speed = { x: 0, y: 0 }; shown = zoom;
  box ||= { x: .03, y: .03, w: .94, h: .94 }; // khung thu dần về chỗ đẹp, đổi góc thì trượt sang
  reason = it.reason[0].toUpperCase() + it.reason.slice(1); aligned = lost = 0; mode = 'guiding'; $('zooms').hidden = true;
  $('nextIdea').hidden = ideas.length < 2;
  $('nextIdea').textContent = `Góc khác ${i + 1}/${ideas.length}`;
}
$('nextIdea').onclick = () => {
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

let speed = { x: 0, y: 0 }, effort = 4; // khung đang trôi nhanh cỡ nào; mỗi lần dò tốn bao nhiêu mili giây
function updateGuide(now, dt) {
  if (mode === 'guiding') {
    // Dò vị trí vài chục lần/giây tuỳ máy khoẻ yếu; ở giữa thì đoán theo đà để khung bám sát cảnh, không giật từng nấc.
    const ahead = Math.min(110, now - lastTrack), k = glide(dt, 55);
    for (const a of ['x', 'y']) box[a] += (goal[a] + speed[a] * ahead * .8 - box[a]) * k;
    for (const a of ['w', 'h']) box[a] += (goal[a] - box[a]) * glide(dt, 90);
    if (now - lastTrack < clamp(effort * 8, 40, 110)) return;
    const since = Math.min(200, now - lastTrack), t0 = performance.now(), was = goal;
    lastTrack = now;
    goal = track(toGray(sample()));
    effort += (performance.now() - t0 - effort) * .2;
    for (const a of ['x', 'y']) { const v = (goal[a] - was[a]) / since; speed[a] = goal.lost || Math.abs(v) < 1e-4 ? 0 : speed[a] * .5 + v * .5; }
    lost = goal.lost ? lost + since : 0;
    if (lost > 750) { resetGuide(); notify('Mất dấu khung hình, bấm ✦ để tìm lại'); return; }
    const dx = box.x + box.w / 2 - .5, dy = box.y + box.h / 2 - .5;
    if (Math.hypot(dx, dy) < 0.035) {
      setStatus('Đúng tâm rồi, giữ yên…', true);
      aligned += since;
      if (aligned > 420) {
        mode = 'framing'; $('nextIdea').hidden = true; $('zooms').hidden = false;
        anim = { t0: now, from: zoom, to: Math.min(zoom / goal.w, maxZoom()), box: { ...box } };
      }
    } else {
      aligned = 0;
      const h = Math.abs(dx) > .025 ? (dx > 0 ? 'phải' : 'trái') : '';
      const v = Math.abs(dy) > .025 ? (dy > 0 ? 'xuống' : 'lên') : '';
      setStatus(reason + '\nLia máy ' + [h && 'sang ' + h, v].filter(Boolean).join(' và ') + ' tới chấm vàng', true);
    }
  } else if (mode === 'framing') {
    const p = Math.min(1, (now - anim.t0) / 700), e = p * p * (3 - 2 * p);
    zoom = shown = anim.from + (anim.to - anim.from) * e;
    const k = zoom / anim.from, b = anim.box;
    box = { x: .5 + (b.x - .5) * k, y: .5 + (b.y - .5) * k, w: b.w * k, h: b.h * k };
    setStatus('Đang căn khung…', true);
    if (p === 1) {
      mode = 'ready'; box = null; markZoom(); settleSoon(); lastTrack = now + 900; track = null; lost = 0;
      $('shutter').classList.add('ready');
      setStatus(READY_TEXT, true, true);
      navigator.vibrate?.(40);
    }
  }
}

// Đã căn xong mà lia máy đi chỗ khác thì thôi khen, quay về tìm góc mới.
function watchReady(now) {
  if (now < lastTrack) return;
  lastTrack = now + 250;
  const gray = toGray(sample());
  if (!track) { track = createTracker({ x: .15, y: .15, w: .7, h: .7, gray }); return; }
  const at = track(gray);
  lost = at.lost || Math.hypot(at.x - .15, at.y - .15) > .14 ? lost + 1 : 0;
  if (lost > 3) { resetGuide(); notify('Lệch khung rồi, bấm ✦ để căn lại'); }
}

/* ---------- AI tự xem cảnh: báo khi căn đúng, gợi ý cái đẹp, mẹo chụp ---------- */
let streak = 0, well = false, offered = null, tipTurn = 0, tipAt = 0, tipKind = '';

// Hai lần liên tiếp đều đúng mới báo, để không nháy.
function setWell(ok) {
  streak = ok ? streak + 1 : 0;
  const now = streak > 1;
  if (now && !well) navigator.vibrate?.(40);
  if (now !== well) dirty = true;
  well = now;
  $('shutter').classList.toggle('ready', well || mode === 'ready');
}
function offer(s) {
  offered = s;
  $('reco').hidden = !s;
  if (s) $('reco').textContent = `✨ ${recommendText(s)} · xem góc`;
}
$('reco').onclick = () => { if (offered) beginSuggest(null, offered); };

const checked = () => { const t = TEMPLATES[template]; return !!t.p || (!!t.c && !t.scene); };
const canScan = () => live && onCamera() && !document.hidden && mode === 'idle' && !thinking && !wantTap && !shooting && !film
  && !counting && !sheetOpen() && !fingers.size && aiReady && !dead() && (checked() || (background && !template && (prefs.auto || prefs.tips)));

// AI có lúc lỡ một nhịp: đang đúng (hoặc đang gợi ý) mà hụt một lần thì bỏ qua, hụt hai lần mới tin.
let missed = 0;
const forgive = (had, has) => { missed = had && !has ? missed + 1 : 0; return missed === 1; };

let lastPick = null;
function advise({ subjects: found, scene: place }) {
  if (performance.now() < noticeUntil) return;
  const t = TEMPLATES[template], selfie = !still && facing === 'user';
  if (template) {
    const r = t.p ? alignPerson(found, t.p, well, selfie) : alignCircles(found, t.c, ratio, well, selfie);
    if (forgive(well, !!r?.ok)) return;
    setWell(!!r?.ok);
    if (!r) setStatus(t.hint);
    else if (r.ok) setStatus(well ? OK_TEXT : 'Đúng khung rồi, giữ yên…', true, well);
    else setStatus(r.text || t.hint, !!r.text);
    return;
  }
  const rgba = sample(), s = mostStriking(rgba, found);
  let pick = s || (place ? { kind: 'land', name: place.name, scene: place, x: .5, y: .5 } : null);
  // Hai lần liền thấy cùng một thứ mới tin, vì AI hay nhầm một nhịp.
  const near = (a, b) => a && b && a.kind === b.kind && Math.hypot(a.x - b.x, a.y - b.y) < .2;
  const again = near(pick, lastPick); lastPick = pick;
  // Cùng một vật mà lúc gọi là ly, lúc gọi là cà phê thì giữ tên đang hiện.
  if (s && near(s, offered)) pick = { ...s, name: offered.name };
  if (!again) pick = null;
  const good = !!pick && !!s && !s.guess && framedWell(s);
  if (forgive(well || !!offered, well ? good : !!pick)) return;
  setWell(good);
  if (well) { offer(null); setStatus(OK_TEXT, true, true); return; } // khung đang đẹp sẵn
  offer(prefs.auto ? pick : null);
  const kind = pick?.scene?.id || pick?.kind || '';
  if (performance.now() - tipAt > 7000 || kind !== tipKind) { tipTurn++; tipAt = performance.now(); tipKind = kind; }
  const tip = prefs.tips && tipFor(kind, lightOf(rgba, s), tipTurn);
  setStatus(tip ? '💡 ' + tip : idleText());
}

// Máy để yên, cảnh không đổi: nhìn đủ hai lần rồi thì dùng lại kết quả cho đỡ nóng máy, vài giây mới nhìn lại một lần.
let seen = null;
function unchanged(a, b) {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 10 && ++n > 25) return false;
  return true;
}
async function scan() {
  let pause = 400;
  if (canScan()) {
    const at = epoch, t0 = performance.now(), quick = !!template;
    try {
      const gray = toGray(sample()), again = seen && seen.quick === quick && unchanged(gray, seen.gray);
      if (!again || seen.looks < 2 || t0 - seen.at > 6000) seen = { found: await look(quick), gray, quick, at: t0, looks: again ? seen.looks + 1 : 1 };
      if (at === epoch && canScan()) advise(seen.found);
    } catch (e) { console.warn(e); pause = 5000; bringAI(); }
    // Máy yếu thì nghỉ lâu hơn, để không nóng và lag.
    pause = Math.max(pause, background ? (template ? 450 : 1400) : 1800, (performance.now() - t0) * 2.5);
  }
  setTimeout(scan, pause);
}

function drawOverlay() {
  const w = overlay.width, h = overlay.height;
  octx.clearRect(0, 0, w, h);
  if (prefs.grid) {
    octx.strokeStyle = 'rgba(255,255,255,.45)'; octx.lineWidth = 1.5; octx.setLineDash([]);
    octx.beginPath();
    for (const f of [1 / 3, 2 / 3]) {
      octx.moveTo(w * f, 0); octx.lineTo(w * f, h);
      octx.moveTo(0, h * f); octx.lineTo(w, h * f);
    }
    octx.stroke();
  }
  if (template && mode === 'idle') drawTemplate(octx, TEMPLATES[template], w, h, opacity / 100, ghost);
  if (mode === 'ready' || well) {
    octx.strokeStyle = '#ffcc0a'; octx.lineWidth = 10; octx.setLineDash([]);
    octx.strokeRect(5, 5, w - 10, h - 10);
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

let lastLoop = 0, painted = -1, lastPaint = 0, viewKey = '';
function loop(now) {
  requestAnimationFrame(loop); // first, so one bad frame can never freeze the viewfinder
  const dt = Math.min(100, now - lastLoop); lastLoop = now;
  if (live && onCamera()) {
    glideZoom(dt);
    if (still) { // ảnh có sẵn đứng yên thì khỏi vẽ lại
      const key = [pan.x, pan.y, shown, ratio].join();
      if (key !== viewKey) { viewKey = key; liveKey = ''; drawSource(vctx, view.width, view.height); }
    }
    if (mode === 'guiding' || mode === 'framing') { updateGuide(now, dt); dirty = true; }
    if (mode === 'ready' && !shooting) watchReady(now);
    if (!still) {
      // Trình duyệt tự hiện video bằng GPU, không phải chép từng khung sang canvas.
      const t = `scale(${facing === 'user' ? -digital() : digital()}, ${digital()})`;
      if (video.style.transform !== t) video.style.transform = t;
    }
    renderLive();
    // Chỉ chép sang video khi camera có hình mới; đoạn Live thì 30 hình/giây là đủ.
    if ((film || (liveRec && now - lastPaint > 30)) && video.currentTime !== painted) {
      painted = video.currentTime; lastPaint = now;
      paint((c, w, h) => liveCanvas.hidden ? drawSource(c, w, h) : c.drawImage(liveCanvas, 0, 0, w, h));
    }
    if (dirty) { dirty = false; drawOverlay(); }
  }
}

/* ---------- Nút điều khiển ---------- */
$('startBtn').onclick = () => startCamera();
$('flipBtn').onclick = () => {
  if (opening || shooting) return;
  setFlash(false); hold(true);
  // Đang xem ảnh có sẵn thì nút này đưa về đúng camera vừa dùng.
  startCamera(still ? facing : facing === 'user' ? 'environment' : 'user');
};
$('importBtn').onclick = () => { showPanel(false); $('file').click(); };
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
  try { useStill(await readImage(file, 3000)); } catch { notify('Không đọc được ảnh này'); }
};

// iPhone may cut the camera while the page is in the background.
function reviveCamera(again = true) {
  if (!live || still || document.hidden || !onCamera()) return;
  const t = stream?.getVideoTracks()[0];
  // A muted track usually resumes by itself; asking again could show the permission prompt.
  if (t?.muted && t.readyState === 'live' && again) setTimeout(() => reviveCamera(false), 2500);
  else if (!t || t.readyState === 'ended' || t.muted) startCamera();
  else video.play().catch(() => {});
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stopCount(); if (film) toggleFilm(); return; }
  setTimeout(() => reviveCamera(), 600);
  checkUpdate();
});

function toggle(id, on, attr = 'aria-pressed') { $(id).classList.toggle('on', on); $(id).setAttribute(attr, on); }
toggle('gridBtn', prefs.grid); toggle('liveBtn', prefs.live);
toggle('autoBtn', prefs.auto, 'aria-checked'); toggle('tipsBtn', prefs.tips, 'aria-checked');
$('gridBtn').onclick = () => { prefs.grid = !prefs.grid; dirty = true; savePrefs(); toggle('gridBtn', prefs.grid); };
toggle('toneBtn', prefs.tone, 'aria-checked');
for (const [id, key] of [['autoBtn', 'auto'], ['tipsBtn', 'tips'], ['toneBtn', 'tone']])
  $(id).onclick = () => { prefs[key] = !prefs[key]; savePrefs(); toggle(id, prefs[key], 'aria-checked'); if (live && mode === 'idle') resetGuide(); };
toggle('smoothBtn', prefs.smooth, 'aria-checked');
$('smoothBtn').onclick = () => { prefs.smooth = !prefs.smooth; can60 = {}; savePrefs(); toggle('smoothBtn', prefs.smooth, 'aria-checked'); tuneFps(); };
$('suggest').onclick = () => {
  showPanel(false);
  if (mode === 'idle') beginSuggest();
  else { resetGuide(); setZoom(1); }
};

function setFlash(on) { flashOn = on; toggle('flashBtn', on); }
$('flashBtn').onclick = async () => {
  if (still) { notify('Đang dùng ảnh có sẵn, không cần đèn'); return; }
  if (facing === 'user') { // camera trước: loé sáng màn hình lúc chụp
    setFlash(!flashOn); notify(flashOn ? 'Màn hình sẽ loé sáng lúc chụp' : 'Đã tắt đèn'); return;
  }
  if (!stream?.getVideoTracks()[0].getCapabilities?.().torch) { notify('Trình duyệt trên máy này không cho web bật đèn'); return; }
  setFlash(!flashOn);
  try { await applyTrack(); } catch { setFlash(false); notify('Không bật được đèn'); }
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

/* ---------- Màu, độ sáng, mịn da trên khung ngắm ---------- */
let liveIdx = 0, liveKey = '', ev = 0, beauty = false;
// Mỗi kiểu màu nhớ riêng chỗ chấm trắng trên bảng kéo, lần sau mở app vẫn còn.
const pads = FILTERS.map(() => ({ ...PLAIN }));
try {
  const kept = JSON.parse(recall('pads')) || {}, fit = (v, lo, or) => Number.isFinite(v) ? clamp(Math.round(v), lo, 100) : or;
  FILTERS.forEach((f, i) => { const p = kept[f.name]; if (p) pads[i] = { tone: fit(p.tone, -100, 0), color: fit(p.color, -100, 0), depth: fit(p.depth, 0, 100) }; });
} catch { /* dùng mặc định */ }
const tuned = p => !!(p.tone || p.color);   // "Gốc" mà đã kéo bảng thì cũng là một màu
const SMOOTH = .75;
const liveCanvas = $('live');
let drawLive; // chỉ mở WebGL khi thật sự cần xem màu

function renderLive() {
  const p = pads[liveIdx];
  if (!(liveIdx || ev || beauty || tuned(p)) || !(drawLive ??= createLive(liveCanvas) || false)) { liveCanvas.hidden = true; return; }
  const f = { ...styled(FILTERS[liveIdx], p, ev), smooth: beauty ? SMOOTH : 0 }, look = [liveIdx, p.tone, p.color, p.depth, ev, beauty].join();
  let ok = false;
  if (still) {
    if (look === liveKey && !liveCanvas.hidden) return;
    liveKey = look;
    ok = drawLive(view, [0, 0, 1, 1], false, f);
  } else {
    const r = sourceRect();
    if (!r || video.readyState < 2) return;
    // Bỏ qua khi camera chưa có khung hình mới và không đổi gì (lúc quay thì luôn vẽ, để chép được sang video).
    const key = [video.currentTime, digital(), look].join();
    if (key === liveKey && !liveCanvas.hidden && !film && !liveRec) return;
    liveKey = key;
    const vw = video.videoWidth, vh = video.videoHeight;
    ok = drawLive(video, [r.x / vw, r.y / vh, r.w / vw, r.h / vh], facing === 'user', f);
  }
  liveCanvas.hidden = !ok;
}

const showPadText = () => { $('padRead').textContent = padText(pads[liveIdx], FILTERS[liveIdx]); $('colorBtn').classList.toggle('on', liveIdx > 0 || tuned(pads[0])); };
const showLivePad = createPad($('colorPanel'), FILTERS, {
  pick: i => { liveIdx = i; showLivePad(i, pads[i]); showPadText(); },
  change: showPadText,
  end: () => remember('pads', JSON.stringify(Object.fromEntries(FILTERS.map((f, i) => [f.name, pads[i]])))),
  close: () => showPanel(false),
});
showPadText();
$('colorBtn').onclick = () => { showPanel('colorPanel'); showLivePad(liveIdx, pads[liveIdx]); showPadText(); };
$('beautyBtn').onclick = () => { beauty = !beauty; toggle('beautyBtn', beauty); };
$('evBtn').onclick = () => { $('evRow').hidden = !$('evRow').hidden; $('evBtn').setAttribute('aria-expanded', !$('evRow').hidden); };
$('ev').oninput = () => {
  ev = Math.abs(+$('ev').value) < .15 ? 0 : +$('ev').value;
  $('evVal').textContent = (ev > 0 ? '+' : '') + ev.toFixed(1).replace('.', ',').replace(/,0$/, '');
  $('evBtn').classList.toggle('on', ev !== 0);
};

const TIMERS = [0, 3, 10];
let delay = 0, counting = 0;
$('timerBtn').onclick = () => {
  delay = TIMERS[(TIMERS.indexOf(delay) + 1) % TIMERS.length];
  $('timerText').textContent = delay ? delay + ' giây' : 'Hẹn giờ';
  $('timerBtn').classList.toggle('on', delay > 0);
};

// which: tên bảng cần mở, hoặc false để đóng hết.
const SHEETS = { panel: 'panelBtn', colorPanel: 'colorBtn', tools: 'toolsBtn', settings: 'setBtn' };
const sheetOpen = () => Object.keys(SHEETS).some(id => !$(id).hidden);
function showPanel(which) {
  for (const [id, btn] of Object.entries(SHEETS)) {
    $(id).hidden = which !== id;
    $(btn).setAttribute('aria-expanded', which === id);
    if (btn !== 'colorBtn') $(btn).classList.toggle('on', which === id);
  }
  $('zooms').hidden = !!which || mode === 'guiding';
  $('padRead').hidden = which !== 'colorPanel'; $('finder').classList.toggle('tuning', which === 'colorPanel');
  if (which) offer(null);
}
for (const id of ['panel', 'tools', 'settings']) $(SHEETS[id]).onclick = () => showPanel($(id).hidden && id);

$('finder').addEventListener('click', e => {
  if (e.target.closest('.sheet, #start, button')) return;
  if (sheetOpen()) { showPanel(false); return; }
  if (dead()) { startCamera(); return; }
  if (!live || dragged || e.target.closest('#zooms') || !e.target.closest('#stage')) return;
  if (!(mode === 'guiding' || (mode === 'idle' && wantTap))) return;
  const r = $('stage').getBoundingClientRect();
  const at = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  if (mode === 'guiding') pickAt(at.x, at.y); else beginSuggest(at);
});

function setOpacity(v) {
  opacity = clamp(v, 20, 100); dirty = true;
  $('opVal').textContent = opacity + '%';
}
$('ghostBtn').onclick = () => { ghost = !ghost; dirty = true; toggle('ghostBtn', ghost); };
$('opDown').onclick = () => setOpacity(opacity - 10);
$('opUp').onclick = () => setOpacity(opacity + 10);

// Một ngón: kéo ảnh có sẵn. Hai ngón: chụm để zoom. Vuốt ngang hàng nút zoom: zoom bằng một tay.
let drag = null, slide = null;
let dragged = false, downAt = null; // tách cú chạm khỏi cú kéo
const fingers = new Map();
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
$('stage').addEventListener('pointerdown', e => {
  if (!live) return;
  if (e.isPrimary) { fingers.clear(); pinch = drag = null; } // a lost pointerup must not leave a ghost finger
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 1) { downAt = { x: e.clientX, y: e.clientY }; dragged = false; slide = null; }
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
  if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 12) dragged = true;
  if (pinch) { if (fingers.size === 2) { setZoom(pinch.z * spread() / pinch.d); showDial(); } return; }
  if (slide) {
    const dx = e.clientX - slide.x;
    if (!slide.moved && Math.abs(dx) > 10) { slide.moved = true; slide.x = e.clientX; if (mode !== 'idle') resetGuide(); }
    if (slide.moved) {
      const gap = e.timeStamp - (slide.at || e.timeStamp - 16);
      if (gap > 0) slide.v = (slide.v || 0) * .6 - (e.clientX - (slide.px ?? e.clientX)) / DIAL / gap * .4;
      slide.at = e.timeStamp; slide.px = e.clientX;
      setZoom(snap(slide.z * Math.exp(-(e.clientX - slide.x) / DIAL))); showDial();
    }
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
  // Vuốt nhanh rồi thả thì thước trôi thêm một đoạn theo đà.
  if (slide?.moved && !fingers.size && slide.v && e.timeStamp - slide.at < 50 && Math.abs(slide.v) > .0014) {
    setZoom(snap(zoom * Math.exp(clamp(slide.v * 110, -.5, .5)))); slide.v = 0; showDial();
  }
}
window.addEventListener('pointerup', lift);
window.addEventListener('pointercancel', lift);
$('stage').addEventListener('wheel', e => {
  if (!live) return;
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
  if (!g || g.x == null) return;
  const flat = sideways.matches, down = flat ? g.x : g.y, up = (flat ? -g.y : g.x) / down;
  if (Math.abs(down) < 2) { $('level').hidden = true; return; } // máy đang úp hoặc ngửa
  const deg = Math.atan(up) * 180 / Math.PI;
  $('level').hidden = false;
  $('level').style.transform = `rotate(${deg}deg)`;
  $('level').classList.toggle('flat', Math.abs(deg) < 1);
}
$('levelBtn').onclick = async () => {
  if (!levelOn) {
    try {
      if (window.DeviceMotionEvent?.requestPermission && await DeviceMotionEvent.requestPermission() !== 'granted') {
        notify('Chưa có quyền cảm biến chuyển động'); return;
      }
    } catch { notify('Không dùng được cảm biến chuyển động'); return; }
    window.addEventListener('devicemotion', onMotion);
  } else {
    window.removeEventListener('devicemotion', onMotion);
    $('level').hidden = true;
  }
  levelOn = !levelOn;
  toggle('levelBtn', levelOn, 'aria-checked');
};

/* ---------- Live và video ---------- */
// Live: luôn quay sẵn các đoạn ngắn, chụp thì giữ lại đoạn đang quay cộng thêm hơn một giây.
let liveRec = null, holdLive = false;
function rollLive() {
  if (holdLive) return;
  liveRec?.stop().catch(() => {});
  liveRec = null;
  if (!prefs.live || !canRecord || !live || still || videoMode || !onCamera() || document.hidden) return;
  try { liveRec = record(720, ratio); } catch (e) { console.warn('Không quay được Live:', e); }
}
setInterval(rollLive, 2600);
$('liveBtn').onclick = () => {
  prefs.live = !prefs.live; savePrefs(); toggle('liveBtn', prefs.live); rollLive();
  notify(prefs.live ? 'Live đang bật: ảnh kèm vài giây chuyển động' : 'Đã tắt Live');
};

let mic = null, filmTimer = 0;
async function setVideoMode(on) {
  if (film || on === videoMode) return;
  videoMode = on; stopCount();
  toggle('videoMode', on); toggle('photoMode', !on);
  $('shutter').classList.toggle('film', on);
  $('shutter').setAttribute('aria-label', on ? 'Quay video' : 'Chụp');
  $('liveBtn').disabled = on || !canRecord || !!still;
  rollLive();
  if (!on) { mic?.getTracks().forEach(t => t.stop()); mic = null; return; }
  try {
    const m = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (videoMode) mic = m; else m.getTracks().forEach(t => t.stop());
  } catch { notify('Chưa cho dùng micro, video sẽ không có tiếng'); }
}
$('photoMode').onclick = () => setVideoMode(false);
$('videoMode').onclick = () => setVideoMode(true);

let stopping = false;
async function toggleFilm() {
  if (stopping) return;
  if (!film) {
    showPanel(false); resetGuide(); // chỗ báo giờ quay không bị lời nhắc căn khung chiếm mất
    try { film = record(1080, ratio, mic?.getAudioTracks() || [], fps); } catch (e) { notify('Không quay được video: ' + e.message); return; }
    $('camera').classList.add('recording'); $('shutter').classList.add('rolling');
    const tick = () => {
      const s = Math.floor((performance.now() - film.began) / 1000);
      setStatus(`● ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, true);
      if (s >= 180) toggleFilm(); // giới hạn 3 phút để máy không hết bộ nhớ
    };
    tick(); filmTimer = setInterval(tick, 250);
    return;
  }
  stopping = true; clearInterval(filmTimer);
  const blob = await film.stop().catch(() => null);
  film = null; stopping = false; turn();
  $('camera').classList.remove('recording'); $('shutter').classList.remove('rolling');
  if (mode === 'idle') resetGuide();
  if (!blob) { notify('Máy này không ghi được video, thử lại nhé'); return; }
  movie = blob;
  $('movieView').src = URL.createObjectURL(blob);
  $('camera').hidden = true; $('movie').hidden = false;
  $('movieView').play().catch(() => {});
}
let movie = null;
function closeMovie() {
  $('movieView').pause(); URL.revokeObjectURL($('movieView').src); $('movieView').removeAttribute('src'); $('movieView').load(); movie = null;
  $('movie').hidden = true; $('camera').hidden = false;
  reviveCamera();
}
$('movieDrop').onclick = closeMovie;
$('movieSave').onclick = async () => { if (await saveFile(movie, fileName(movie))) closeMovie(); };

/* ---------- Chụp và chỉnh ảnh ---------- */
let photo = null, shotAt = null, frame = 'Không', graded = null, photoEv = 0, clip = null;
let filterIdx = 0, tone = null; // filterIdx: 0 = màu AI tự chỉnh, từ 1 trở đi là FILTERS[filterIdx - 1]
let photoPads = [];         // chỗ chấm trắng của từng màu, riêng cho ảnh này
const PHOTO_LOOKS = [{ name: '✨ AI', hue: 48, ai: true }, ...FILTERS];
let preview = null;          // bản nhỏ để chỉnh cho mượt; ảnh gốc chỉ xử lý lúc lưu
const regrade = () => { release(graded); graded = null; }; // đổi màu thì tính lại

const MAX_WIDTH = 3024; // stay under the iPhone canvas memory limit

function crop(src, r) {
  const c = document.createElement('canvas');
  c.width = Math.min(MAX_WIDTH, Math.round(r.w)); c.height = Math.round(c.width / ratio);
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
      wait(3000).then(() => { throw new Error('timeout'); }),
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

const stopCount = () => { counting = 0; $('count').hidden = true; };
$('shutter').onclick = async () => {
  if (videoMode) { toggleFilm(); return; }
  if (counting) { stopCount(); return; } // bấm lần nữa để huỷ hẹn giờ
  if (opening || shooting) return;
  if (dead()) { startCamera(); return; } // hình đang đứng, chụp cũng chỉ ra hình cũ
  showPanel(false);
  if (delay) {
    const id = counting = Date.now();
    for (let n = delay; n > 0; n--) {
      $('count').textContent = n; $('count').hidden = false;
      await wait(1000);
      if (counting !== id) return;
    }
    stopCount();
  }
  shoot();
};

async function shoot() {
  if (shooting || !onCamera() || !sourceRect()) return;
  shooting = true;
  const locked = ['shutter', 'suggest', 'flipBtn'];
  locked.forEach(id => { $(id).disabled = true; });
  try {
    const flash = flashOn && facing === 'user' && !still;
    if (flash) { $('flash').hidden = false; await wait(450); }
    const r = sourceRect();
    if (!r) return;
    const fallback = crop(r.src, r), t0 = performance.now(); // grabbed first, so the moment is never lost
    if (!calm.matches) $('stage').animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' }); // nháy như màn trập
    const rec = liveRec; holdLive = !!rec;
    setStatus('Đang chụp, giữ yên máy…', true);
    const sharp = await takeStill(r);
    $('flash').hidden = true;
    let moving = null;
    if (rec) {
      setStatus('Live: giữ yên thêm chút…', true);
      await wait(Math.max(0, 1300 - (performance.now() - t0)));
      moving = await rec.stop().catch(() => null);
    }
    if (sharp) release(fallback);
    setPhoto(sharp || fallback, still ? 'ảnh có sẵn' : sharp ? 'ảnh tĩnh' : 'khung video', moving, !!rec);
  } catch (e) {
    console.warn('Không chụp được:', e); resetGuide(); notify('Chưa chụp được, thử lại nhé');
  } finally {
    if (holdLive) { holdLive = false; liveRec = null; }
    shooting = false; $('flash').hidden = true;
    locked.forEach(id => { $(id).disabled = false; });
    turn();
  }
}

const toned = i => styled(i ? FILTERS[i - 1] : tone, photoPads[i], photoEv);
let sizeText = '';
const showInfo = () => { $('info').textContent = padOpen ? padText(photoPads[filterIdx], PHOTO_LOOKS[filterIdx]) : !filterIdx && tone ? tone.note : sizeText; };
const setThumb = () => { $('thumb').style.backgroundImage = `url(${filtered(preview, toned(filterIdx), 120).toDataURL('image/jpeg')})`; };
function setPhoto(c, source, moving, wantLive) {
  if (beauty) { const s = smoothPhoto(c, SMOOTH); if (s !== c) release(c); c = s; }
  if (photo !== c) release(photo);
  sizeText = `${c.width}×${c.height} · ${source}${moving ? ' · có Live' : wantLive ? ' · Live chưa ghi được' : ''}`;
  photo = c; shotAt = new Date(); photoEv = ev; frame = 'Không'; clip = moving;
  // Đã tự chọn màu lúc ngắm thì tôn trọng màu đó, không thì để AI chỉnh.
  filterIdx = liveIdx || tuned(pads[0]) ? liveIdx + 1 : prefs.tone ? 0 : 1;
  photoPads = [PLAIN, ...pads].map(p => ({ ...p }));
  release(preview); regrade();
  preview = filtered(c, FILTERS[0], Math.min(1080, c.width));
  tone = autoTone(preview, null, photoEv);
  setThumb();
  $('thumb').classList.add('has'); $('thumb').setAttribute('aria-label', 'Xem ảnh vừa chụp');
  openEditor(); refineTone(c);
}
// Hỏi AI trong ảnh có gì rồi chỉnh lại cho hợp. Ảnh đã hiện sẵn, nên AI chậm hay lỗi cũng không phải chờ.
async function refineTone(of) {
  const small1 = filtered(preview, FILTERS[0], Math.min(640, preview.width));
  try {
    const seen = await Promise.race([findSubjects(small1), wait(12000).then(() => { throw new Error('slow'); })]);
    if (photo !== of) return;
    tone = autoTone(preview, seen, photoEv); made = null;
    const first = $('filters').firstElementChild;
    first?.querySelector('canvas')?.replaceWith(filtered(preview, toned(0), 120));
    if (!filterIdx) { regrade(); setThumb(); if (!$('editor').hidden) { render(); if (!calm.matches) $('result').animate?.([{ opacity: .7 }, { opacity: 1 }], 260); } }
  } catch (e) { console.warn('AI không xem được ảnh để chỉnh màu:', e); } finally { release(small1); }
}
$('thumb').onclick = () => photo ? openEditor() : $('file').click();

function openEditor() {
  $('camera').hidden = true; $('editor').hidden = false;
  $('filters').replaceChildren(...PHOTO_LOOKS.map((f, i) => {
    const b = document.createElement('button');
    b.append(filtered(preview, toned(i), 120), f.name);
    b.onclick = () => pickLook(i);
    return b;
  }));
  $('frames').replaceChildren(...FRAMES.map(name => {
    const b = document.createElement('button');
    b.textContent = name;
    b.onclick = () => { frame = name; render(); };
    return b;
  }));
  $('liveTag').hidden = $('saveLive').hidden = !clip; $('discard').textContent = 'Bỏ ảnh';
  if ($('clip').src) URL.revokeObjectURL($('clip').src);
  if (clip) $('clip').src = URL.createObjectURL(clip); else $('clip').removeAttribute('src');
  openPad(false); regrade(); render();
}
function pickLook(i) { filterIdx = i; regrade(); render(); setThumb(); }

// Bảng màu lúc chỉnh ảnh: chiếm chỗ hai hàng nút, để ảnh không bị thu nhỏ nhiều.
let padOpen = false, padFrame = 0;
const showPhotoPad = createPad($('photoPad'), PHOTO_LOOKS, {
  pick: i => { pickLook(i); showPhotoPad(i, photoPads[i]); },
  // Đang kéo thì vẽ bản vừa đủ cho màn hình để theo kịp ngón tay, thả ra mới vẽ bản nét.
  change: () => { padFrame ||= requestAnimationFrame(() => { padFrame = 0; if (photo && !$('editor').hidden) { regrade(); render(Math.min(preview.width, $('result').clientWidth * 2)); } }); },
  end: () => {
    cancelAnimationFrame(padFrame); padFrame = 0;
    if (!photo) return;
    regrade(); render(); setThumb();
    $('filters').children[filterIdx]?.querySelector('canvas')?.replaceWith(filtered(preview, toned(filterIdx), 120));
  },
  close: () => { openPad(false); render(); },
});
function openPad(on) {
  padOpen = on; $('photoPad').hidden = !on; $('looks').hidden = $('frames').hidden = on; $('padBtn').setAttribute('aria-expanded', on);
  if (on) showPhotoPad(filterIdx, photoPads[filterIdx]);
  else { const s = $('filters'), b = s.children[filterIdx]; s.scrollLeft = b.offsetLeft - s.offsetLeft - (s.clientWidth - b.offsetWidth) / 2; }
}
$('padBtn').onclick = () => { openPad(true); render(); };

// Giữ nút LIVE để xem đoạn chuyển động; giữ vào ảnh để so với ảnh gốc.
function playClip(on) {
  if (on && !clip) return;
  const v = $('clip'), r = $('result'), pad = on ? r.clientWidth * (r.width - preview.width) / 2 / r.width : 0;
  v.hidden = !on;
  if (!on) { v.pause(); return; }
  v.style.cssText = `left:${r.offsetLeft + pad}px;top:${r.offsetTop + pad}px;width:${r.clientWidth - pad * 2}px;height:${(r.clientWidth - pad * 2) / (preview.width / preview.height)}px`;
  v.currentTime = 0; v.play().catch(() => {});
}
let comparing = false;
function compare(on) {
  if (on === comparing || !preview) return;
  comparing = on;
  if (on) { compose($('result'), preview, frame, $('caption').value.trim(), shotAt, photo); $('info').textContent = 'Ảnh gốc'; } else render();
}
$('liveTag').addEventListener('pointerdown', () => playClip(true));
$('result').addEventListener('pointerdown', () => compare(true));
for (const id of ['result', 'liveTag']) $(id).addEventListener('contextmenu', e => e.preventDefault());
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { compare(false); if (!$('clip').hidden) playClip(false); });

function render(width) {
  if (comparing) return;
  showInfo();
  graded ||= filtered(preview, toned(filterIdx), width);
  compose($('result'), graded, frame, $('caption').value.trim(), shotAt, photo);
  if (clip) { $('liveTag').style.left = $('result').offsetLeft + 8 + 'px'; $('liveTag').style.top = $('result').offsetTop + 8 + 'px'; }
  [...$('filters').children].forEach((b, i) => b.classList.toggle('on', i === filterIdx));
  [...$('frames').children].forEach((b, i) => b.classList.toggle('on', FRAMES[i] === frame));
  $('captionRow').hidden = padOpen || frame !== 'Thông tin';
}
$('caption').value = recall('caption') || '';
$('caption').oninput = () => { remember('caption', $('caption').value); render(); };

function closeEditor() {
  playClip(false); comparing = false;
  if ($('clip').src) { URL.revokeObjectURL($('clip').src); $('clip').removeAttribute('src'); }
  $('editor').hidden = true; $('camera').hidden = false;
  if (live) { if (mode !== 'idle') setZoom(1); resetGuide(); rollLive(); }
  reviveCamera();
}
$('discard').onclick = () => {
  release(photo); release(preview); regrade(); photo = preview = clip = tone = made = null;
  $('thumb').style.backgroundImage = ''; $('thumb').classList.remove('has'); $('thumb').setAttribute('aria-label', 'Album');
  closeEditor();
};
// Ảnh lớn xử lý mất một lúc, iPhone có thể hết hạn cú chạm và không cho mở bảng chia sẻ.
// Khi đó giữ ảnh đã xong lại, bấm Lưu lần nữa là mở được ngay.
let made = null, saving = false;
$('save').onclick = async () => {
  if (saving || !photo) return;
  const ready = () => { saving = false; $('save').disabled = false; $('save').textContent = '✓ Lưu'; };
  saving = true; $('save').disabled = true; $('save').textContent = 'Đang xử lý…';
  try {
    const key = [shotAt.getTime(), filterIdx, filterIdx ? '' : tone.note, Object.values(photoPads[filterIdx]), frame, $('caption').value].join();
    if (made?.key !== key) {
      await wait(30); // cho nút kịp đổi chữ
      let full = filtered(photo, toned(filterIdx));
      if (frame !== 'Không') { // không có khung thì khỏi chép ảnh lớn thêm lần nữa
        const bare = full; full = document.createElement('canvas');
        compose(full, bare, frame, $('caption').value.trim(), shotAt, photo);
        release(bare);
      }
      const blob = await new Promise(ok => full.toBlob(ok, 'image/jpeg', 0.95));
      release(full);
      made = blob && { key, blob };
    }
    ready(); // mở lại nút trước khi chờ bảng chia sẻ, vì có lúc iPhone không báo lại khi bảng đóng
    const mine = made;
    if (await saveFile(made?.blob, `goc-dep-${Date.now()}.jpg`) && made === mine && !$('editor').hidden && !keepLive()) closeEditor(); // còn đoạn Live thì ở lại để lưu nốt
  } catch (e) { $('info').textContent = 'Không lưu được ảnh: ' + e.message; }
  finally { ready(); }
};
$('saveLive').onclick = async () => { if (clip && await saveFile(clip, fileName(clip))) { clip = null; $('liveTag').hidden = $('saveLive').hidden = true; } };
function keepLive() { if (clip) $('discard').textContent = 'Xong'; return !!clip; }

// Trả về true khi đã lưu hoặc chia sẻ xong.
async function saveFile(blob, name) {
  if (!blob) { $('info').textContent = 'Không tạo được ảnh, hãy thử lại'; return false; }
  const file = new File([blob], name, { type: blob.type });
  // Trên điện thoại, bảng chia sẻ có mục "Lưu hình ảnh" / "Lưu video" vào thư viện.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) {
      if (e.name === 'AbortError' || e.name === 'InvalidStateError') return false; // người dùng đóng bảng, hoặc bảng cũ còn mở
      if (e.name === 'NotAllowedError') { $('info').textContent = 'Ảnh xong rồi, bấm Lưu lần nữa nhé'; return false; }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

/* ---------- Bản mới ---------- */
let later = false;
$('version').textContent = 'Bản ' + VERSION;
async function checkUpdate(asked = false) {
  if (later && !asked) return;
  if (asked) $('version').textContent = 'Đang xem…';
  let note = 'Bản ' + VERSION;
  try {
    const { v } = await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json();
    $('update').hidden = !(v > VERSION);
    if (asked && v <= VERSION) note += ', mới nhất rồi';
  } catch { if (asked) note = 'Không có mạng'; }
  $('version').textContent = note;
}
$('checkBtn').onclick = () => checkUpdate(true);
$('updateLater').onclick = () => { later = true; $('update').hidden = true; };
$('updateBtn').onclick = async () => {
  $('updateBtn').disabled = true; $('updateBtn').textContent = 'Đang tải…';
  try { await fetch(location.pathname, { cache: 'reload' }); } catch { /* mất mạng thì tải lại vẫn dùng bản cũ */ }
  location.reload();
};
checkUpdate();
setInterval(() => { if (!document.hidden) checkUpdate(); }, 30 * 60 * 1000);

sideways.addEventListener('change', turn); turn();
requestAnimationFrame(loop);
scan();

// Already allowed: open the camera straight away.
navigator.permissions?.query({ name: 'camera' })
  .then(p => { if (p.state === 'granted' && !live) startCamera(); }).catch(() => {});
