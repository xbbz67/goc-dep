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

// Gần cuối mô hình đọc tên có lớp 1.280 đặc trưng, chi tiết hơn hẳn 1.000 điểm tên mà nó trả ra. Đổi ba con số trong tệp
// (nối đầu ra vào lớp đó, đúng kích thước và thang đo) để lấy đặc trưng, rồi tự tính nốt lớp cuối ra tên: một lần chạy được cả hai.
const WIRES = [[6157612, 213, 211], [6163512, 1000, 1280], [6163488, 998244352, 1019265217]]; // [vị trí, đang là, đổi thành]
const DEEP = 1280, KINDS = 1000;
function openUp(bytes) {
  const v = new DataView(bytes.buffer);
  if (WIRES.some(([at, was]) => v.getInt32(at, true) !== was)) throw new Error('tệp mô hình đọc tên khác bản đã biết');
  const w = new Int8Array(bytes.buffer.slice(4822268, 4822268 + KINDS * DEEP)), b = new Int32Array(bytes.buffer.slice(6153156, 6153156 + KINDS * 4));
  const kw = v.getFloat32(6999608, true), kb = v.getFloat32(7154480, true);
  for (const [at, , now] of WIRES) v.setInt32(at, now, true);
  // Đặc trưng -> [[số loại, điểm]…], bỏ những loại dưới 1%. Giới hạn -4.35..14.13 là khoảng số mà mô hình gốc giữ được.
  return f => {
    const x = Float32Array.from(f), z = new Float32Array(KINDS); let top = -99, sum = 0;
    for (let k = 0, o = 0; k < KINDS; k++) {
      let s = 0; for (let j = 0; j < DEEP; j++) s += w[o++] * x[j];
      z[k] = Math.min(14.13, Math.max(-4.35, s * kw + b[k] * kb)); if (z[k] > top) top = z[k];
    }
    for (let k = 0; k < KINDS; k++) sum += z[k] = Math.exp(z[k] - top);
    const out = []; for (let k = 0; k < KINDS; k++) if (z[k] >= .01 * sum) out.push([k, z[k] / sum]);
    return out;
  };
}

// 80 loại của AI tìm vị trí, đúng thứ tự lúc train things.bin.
const SEEN = ('person,bicycle,car,motorcycle,airplane,bus,train,truck,boat,traffic light,fire hydrant,stop sign,parking meter,bench,bird,cat,dog,horse,'
  + 'sheep,cow,elephant,bear,zebra,giraffe,backpack,umbrella,handbag,tie,suitcase,frisbee,skis,snowboard,sports ball,kite,baseball bat,baseball glove,'
  + 'skateboard,surfboard,tennis racket,bottle,wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,carrot,hot dog,pizza,donut,'
  + 'cake,chair,couch,potted plant,bed,dining table,toilet,tv,laptop,mouse,remote,keyboard,cell phone,microwave,oven,toaster,sink,refrigerator,book,'
  + 'clock,vase,scissors,teddy bear,hair drier,toothbrush').split(',');

// report(0..1): đã tải được bao nhiêu phần.
export async function createAI(inWorker, report = () => {}) {
  const wasm = inWorker ? 'vision_wasm_module_internal' : 'vision_wasm_internal';
  const names = [wasm + '.wasm', 'efficientdet_lite2.tflite', 'efficientnet_lite2.tflite'], total = names.reduce((s, n) => s + SIZE[n], 0);
  let got = 0, told = -1;
  const step = n => { got += n; const p = Math.min(99, Math.floor(100 * got / total)); if (p !== told) report((told = p) / 100); };
  report(0); // báo là luồng này sống
  const box = await openBox(), [code, detect, classify] = names.map(n => load(n, box, step));
  classify.catch(() => {}); detect.catch(() => {}); // lỗi được xử lý ở chỗ dùng
  const [{ ObjectDetector, ImageEmbedder }, module] = await Promise.all([import('./ai/vision_bundle.mjs'), code.then(b => WebAssembly.compile(b))]);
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
  let namesOf;
  const reader = await start(ImageEmbedder, 2, classify.then(b => { namesOf = openUp(b); return b; }), {})
    .catch(e => { console.warn('Không nạp được mô hình đọc tên:', e); return null; });
  // Bộ nhận khung cảnh tự train thêm (hơn 3.000 ảnh, nhiều quán và phố châu Á): đọc 1.280 đặc trưng của mô hình trên rồi đoán cảnh.
  const weights = await fetch(at('places.bin?v=22')).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then(b => new Float32Array(b)).catch(e => { console.warn('Không nạp được bộ nhận khung cảnh:', e); return null; });
  const PLACES = ['none', 'cafe', 'street', 'sea', 'mountain', 'lake', 'temple', 'building', 'field', 'garden', 'home'], N = PLACES.length;
  const placeOf = f => {
    if (weights?.length !== N + N * DEEP) return null;
    const v = Array.from(weights.subarray(0, N), (s, k) => { for (let j = 0, o = N + k * DEEP; j < DEEP; j++) s += f[j] * weights[o + j]; return s; });
    const top = Math.max(...v), e = v.map(a => Math.exp(a - top)), sum = e.reduce((a, b) => a + b);
    return PLACES.map((id, k) => [id, e[k] / sum]);
  };

  // Bộ đọc tên đồ vật tự train thêm: ngoài 1.280 đặc trưng còn xét AI đầu gọi vật đó là gì, chắc bao nhiêu. Tệp: K số bù, K thang đo, rồi mỗi trọng số một byte.
  const names2 = await fetch(at('things.bin?v=22')).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(a => {
    const K = a.byteLength / (8 + DEEP + 82);
    if (!Number.isInteger(K)) throw new Error('tệp sai cỡ');
    return { K, b: new Float32Array(a, 0, K), s: new Float32Array(a, 4 * K, K), w: new Int8Array(a, 8 * K) };
  }).catch(e => { console.warn('Không nạp được bộ đọc tên đồ vật:', e); return null; });
  const thingsOf = (f, d) => { // d: vật do AI đầu tìm ra; không có là đọc cả ảnh
    if (!names2) return null;
    const { K, b, s, w } = names2, z = new Float64Array(K), out = new Float32Array(K);
    const add = (j, v) => { for (let k = 0, o = j * K; k < K; k++) z[k] += w[o + k] * v; };
    for (let j = 0; j < DEEP; j++) if (f[j]) add(j, f[j]);
    if (d) { const i = SEEN.indexOf(d.label); if (i >= 0) { add(DEEP + i, d.score); add(DEEP + 80, 1); } } else add(DEEP + 81, 1);
    let top = -1e9, sum = 0;
    for (let k = 0; k < K; k++) { z[k] = z[k] * s[k] + b[k]; if (z[k] > top) top = z[k]; }
    for (let k = 0; k < K; k++) sum += z[k] = Math.exp(z[k] - top);
    for (let k = 0; k < K; k++) out[k] = z[k] / sum;
    return out;
  };

  const read = (image, box) => reader.embed(image, box ? { regionOfInterest: box } : undefined).embeddings[0].floatEmbedding;
  const best = f => namesOf(f).sort((a, b) => b[1] - a[1]).slice(0, 12);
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
      if (reader) {
        const f = read(image, { left: Math.max(0, d.x - pad * d.w), top: Math.max(0, d.y - pad * d.h),
          right: Math.min(1, d.x + pad * d.w), bottom: Math.min(1, d.y + pad * d.h) });
        d.guesses = best(f); d.things = thingsOf(f, d);
      }
    const all = reader && read(image);
    return { found, whole: all && best(all), things: all && thingsOf(all), place: all && placeOf(all) };
  };
}
