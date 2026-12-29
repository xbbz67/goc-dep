// AI nhận diện vật thể (EfficientDet-Lite0 của Google, đã train sẵn trên bộ ảnh COCO).
// Chạy ngay trên máy: ảnh không được gửi đi đâu.

const FOOD = {
  cup: 'ly nước', 'wine glass': 'ly', bottle: 'chai', bowl: 'tô', cake: 'bánh', donut: 'bánh donut', pizza: 'pizza',
  sandwich: 'bánh mì', 'hot dog': 'hot dog', apple: 'táo', banana: 'chuối', orange: 'cam', broccoli: 'rau', carrot: 'cà rốt',
};
const ANIMAL = {
  cat: 'mèo', dog: 'chó', bird: 'chim', horse: 'ngựa', sheep: 'cừu', cow: 'bò', elephant: 'voi', bear: 'gấu',
  zebra: 'ngựa vằn', giraffe: 'hươu cao cổ',
};
const THING = {
  car: 'ô tô', motorcycle: 'xe máy', bicycle: 'xe đạp', bus: 'xe buýt', train: 'tàu', boat: 'thuyền', airplane: 'máy bay',
  'potted plant': 'chậu cây', vase: 'bình hoa', book: 'sách', laptop: 'laptop', clock: 'đồng hồ', chair: 'ghế', couch: 'sofa',
  bench: 'băng ghế', umbrella: 'ô', backpack: 'ba lô', handbag: 'túi xách', 'teddy bear': 'gấu bông', kite: 'diều',
  surfboard: 'ván lướt', skateboard: 'ván trượt', 'sports ball': 'bóng', 'cell phone': 'điện thoại',
};
const KINDS = { person: ['person', 'người'] };
for (const [kind, names] of Object.entries({ food: FOOD, animal: ANIMAL, thing: THING }))
  for (const [en, vi] of Object.entries(names)) KINDS[en] = [kind, vi];

let loading = null;
export function loadVision() {
  loading ||= (async () => {
    const { ObjectDetector } = await import('./ai/vision_bundle.mjs');
    const at = f => new URL('./ai/' + f, import.meta.url).href;
    return ObjectDetector.createFromOptions(
      { wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: at('vision_wasm_internal.wasm') },
      { baseOptions: { modelAssetPath: at('efficientdet_lite0.tflite'), delegate: 'CPU' },
        runningMode: 'IMAGE', scoreThreshold: 0.35, maxResults: 12 });
  })().catch(e => { loading = null; throw e; }); // lỗi mạng thì lần sau thử lại
  return loading;
}

// Danh sách chủ thể, quan trọng nhất đứng đầu; toạ độ tâm và kích thước theo tỉ lệ 0..1.
export async function findSubjects(canvas) {
  const detector = await loadVision();
  return detector.detect(canvas).detections.flatMap(d => {
    const c = d.categories[0], known = KINDS[c.categoryName], b = d.boundingBox;
    if (!known) return [];
    const s = {
      kind: known[0], name: known[1],
      x: (b.originX + b.width / 2) / canvas.width, y: (b.originY + b.height / 2) / canvas.height,
      w: b.width / canvas.width, h: b.height / canvas.height,
    };
    const area = s.w * s.h;
    if (area < 0.006) return [];
    const boost = { person: 2, animal: 1.8, food: 1.3, thing: 1 }[s.kind];
    s.weight = Math.sqrt(area) * c.score * boost * (1 - 0.5 * Math.hypot(s.x - .5, s.y - .5));
    return [s];
  }).sort((a, b) => b.weight - a.weight);
}
