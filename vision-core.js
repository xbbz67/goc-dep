// Nạp hai mô hình: một tìm vị trí (80 loại), một đọc tên và khung cảnh (1.000 loại).
// Dùng chung cho luồng nền (vision-worker.js) và luồng chính (dự phòng).
const BOX = 'ai-1'; // ngăn chứa tệp AI trong máy; thay mô hình thì tăng số này
const SIZE = { 'vision_wasm_module_internal.wasm': 13793942, 'vision_wasm_internal.wasm': 13793926, 'efficientdet_lite2.tflite': 7515971, 'efficientnet_lite2.tflite': 7165461 };
const at = f => new URL('./ai/' + f, import.meta.url).href;

// Tải tệp AI, hoặc lấy bản đã giữ trong máy: mở app lại khỏi tải lại 15 MB. step(số byte) để báo tiến độ.
async function openBox() {
  try {
    for (const k of await caches.keys()) if (k.startsWith('ai-') && k !== BOX) caches.delete(k);
    return await caches.open(BOX);
  } catch { return null; } // chế độ riêng tư
}
async function load(name, box, step) {
  const url = at(name);
  try {
    const kept = await (await box.match(url)).arrayBuffer();
    if (kept.byteLength === SIZE[name]) { step(kept.byteLength); return new Uint8Array(kept); }
  } catch { /* chưa có thì tải */ }
  for (let turn = 1; ; turn++) {
    let n = 0;
    try {
      const r = await fetch(url), parts = [];
      if (!r.ok) throw new Error('HTTP ' + r.status);
      for (const from = r.body.getReader(); ;) {
        const { done, value } = await from.read();
        if (done) break;
        parts.push(value); n += value.length; step(value.length);
      }
      const all = new Blob(parts);
      if (n === SIZE[name]) box?.put(url, new Response(all)).catch(() => {}); // thiếu byte thì không giữ
      return new Uint8Array(await all.arrayBuffer());
    } catch (e) { // mạng chập chờn: thử lại hai lần
      step(-n);
      if (turn > 2) throw Object.assign(new Error(`${name}: ${e.message}`), { network: true });
      await new Promise(ok => setTimeout(ok, 1500 * turn));
    }
  }
}

// report(0..1): đã tải được bao nhiêu phần.
export async function createAI(inWorker, report = () => {}) {
  const wasm = inWorker ? 'vision_wasm_module_internal' : 'vision_wasm_internal';
  const names = [wasm + '.wasm', 'efficientdet_lite2.tflite', 'efficientnet_lite2.tflite'], total = names.reduce((s, n) => s + SIZE[n], 0);
  let got = 0, told = -1;
  const step = n => { got += n; const p = Math.min(99, Math.floor(100 * got / total)); if (p !== told) report((told = p) / 100); };
  report(0); // báo là luồng này sống
  const box = await openBox(), [code, detect, classify] = names.map(n => load(n, box, step));
  classify.catch(() => {}); detect.catch(() => {}); // lỗi được xử lý ở chỗ dùng
  const [{ ObjectDetector, ImageClassifier }, module] = await Promise.all([import('./ai/vision_bundle.mjs'), code.then(b => WebAssembly.compile(b))]);
  // The loader hands over its factory once per import, so each model needs its own import URL in a worker.
  const files = n => ({ wasmLoaderPath: at(wasm + '.js?' + n), wasmBinaryPath: at(wasm + '.wasm') });
  // Own canvas: MediaPipe otherwise reaches for document in some iPhone browsers, which a worker lacks.
  const base = () => ({ runningMode: 'IMAGE', ...(inWorker && typeof OffscreenCanvas !== 'undefined' ? { canvas: new OffscreenCanvas(1, 1) } : {}) });
  // Hai mô hình dùng chung một bản WebAssembly đã dịch sẵn: khởi động nhanh hơn, đỡ tốn bộ nhớ.
  const start = async (kind, n, model, options) => {
    const modelAssetBuffer = await model;
    return new Promise((ok, bad) => {
      self.Module = { instantiateWasm: (imports, done) => { WebAssembly.instantiate(module, imports).then(i => done(i, module)).catch(bad); return {}; } };
      kind.createFromOptions(files(n), { ...base(), baseOptions: { modelAssetBuffer, delegate: 'CPU' }, ...options }).then(ok, bad);
    });
  };
  const detector = await start(ObjectDetector, 1, detect, { scoreThreshold: 0.35, maxResults: 20 });
  // Thiếu mô hình đọc tên thì vẫn chạy được, chỉ kém chính xác hơn.
  const classifier = await start(ImageClassifier, 2, classify, { scoreThreshold: 0, maxResults: -1 })
    .catch(e => { console.warn('Không nạp được mô hình đọc tên:', e); return null; });
  // Bộ nhận khung cảnh tự train thêm (hơn 2.500 ảnh, nhiều quán và phố châu Á): đọc 1.000 điểm của mô hình trên rồi đoán cảnh.
  const weights = await fetch(at('scene.bin?v=20')).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then(b => new Float32Array(b)).catch(e => { console.warn('Không nạp được bộ nhận khung cảnh:', e); return null; });
  const PLACES = ['none', 'cafe', 'street', 'sea', 'mountain', 'lake', 'temple', 'building', 'field', 'garden', 'home'], N = PLACES.length;
  const placeOf = scores => {
    if (!weights) return null;
    const v = Array.from(weights.subarray(0, N)), D = (weights.length - N) / N;
    for (const [i, p] of scores) { const x = Math.sqrt(Math.max(0, p)); for (let k = 0; k < N; k++) v[k] += x * weights[N + k * D + i]; }
    const top = Math.max(...v), e = v.map(a => Math.exp(a - top)), sum = e.reduce((a, b) => a + b);
    return PLACES.map((id, k) => [id, e[k] / sum]);
  };

  const scan = (image, box) => (classifier.classify(image, box ? { regionOfInterest: box } : undefined).classifications[0]?.categories || [])
    .map(c => [c.index, c.score]);
  const best = scores => scores.filter(s => s[1] >= .01).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const guess = (image, box) => classifier && best(scan(image, box));
  // quick: chỉ cần vị trí (lúc căn vào mẫu), bỏ bước đọc tên cho nhanh.
  return (image, quick) => {
    const W = image.width, H = image.height;
    const found = detector.detect(image).detections.map(({ categories: [c], boundingBox: b }) => ({
      label: c.categoryName, score: c.score,
      x: (b.originX + b.width / 2) / W, y: (b.originY + b.height / 2) / H, w: b.width / W, h: b.height / H,
    }));
    if (quick) return { found, whole: null, place: null };
    const size = d => d.score * Math.sqrt(d.w * d.h), pad = .56; // nới mỗi bên 6%
    for (const d of found.filter(d => d.label !== 'person' && d.w * d.h > .008).sort((a, b) => size(b) - size(a)).slice(0, 4))
      d.guesses = guess(image, { left: Math.max(0, d.x - pad * d.w), top: Math.max(0, d.y - pad * d.h),
        right: Math.min(1, d.x + pad * d.w), bottom: Math.min(1, d.y + pad * d.h) });
    const all = classifier && scan(image);
    return { found, whole: all && best(all), place: all && placeOf(all) };
  };
}
