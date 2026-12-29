// Nạp hai mô hình: một tìm vị trí (80 loại), một đọc tên và khung cảnh (1.000 loại).
// Dùng chung cho luồng nền (vision-worker.js) và luồng chính (dự phòng).
export async function createAI(inWorker) {
  const { ObjectDetector, ImageClassifier } = await import('./ai/vision_bundle.mjs');
  const at = f => new URL('./ai/' + f, import.meta.url).href;
  const wasm = inWorker ? 'vision_wasm_module_internal' : 'vision_wasm_internal';
  // The loader hands over its factory once per import, so each model needs its own import URL in a worker.
  const files = n => ({ wasmLoaderPath: at(wasm + '.js?' + n), wasmBinaryPath: at(wasm + '.wasm') });
  // Own canvas: MediaPipe otherwise reaches for document in some iPhone browsers, which a worker lacks.
  const base = () => ({ runningMode: 'IMAGE', ...(inWorker && typeof OffscreenCanvas !== 'undefined' ? { canvas: new OffscreenCanvas(1, 1) } : {}) });
  const detector = await ObjectDetector.createFromOptions(files(1), { ...base(),
    baseOptions: { modelAssetPath: at('efficientdet_lite2.tflite'), delegate: 'CPU' }, scoreThreshold: 0.35, maxResults: 20 });
  // Thiếu mô hình đọc tên thì vẫn chạy được, chỉ kém chính xác hơn.
  const classifier = await ImageClassifier.createFromOptions(files(2), { ...base(),
    baseOptions: { modelAssetPath: at('efficientnet_lite2.tflite'), delegate: 'CPU' }, scoreThreshold: 0, maxResults: -1 })
    .catch(e => { console.warn('Không nạp được mô hình đọc tên:', e); return null; });
  // Bộ nhận khung cảnh tự train thêm (hơn 1.700 ảnh, nhiều quán và phố châu Á): đọc 1.000 điểm của mô hình trên rồi đoán cảnh.
  const weights = await fetch(at('scene.bin?v=18')).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then(b => new Float32Array(b)).catch(e => { console.warn('Không nạp được bộ nhận khung cảnh:', e); return null; });
  const PLACES = ['none', 'cafe', 'street', 'sea', 'mountain', 'lake', 'temple', 'building', 'field', 'garden'], N = PLACES.length;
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
