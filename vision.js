// AI nhận diện vật thể (EfficientDet-Lite2 của Google, đã train sẵn trên bộ ảnh COCO, 80 loại).
// Chạy ngay trên máy: ảnh không được gửi đi đâu.

const NAMES = {
  person: 'người:người',
  animal: 'cat:mèo,dog:chó,bird:chim,horse:ngựa,sheep:cừu,cow:bò,elephant:voi,bear:gấu,zebra:ngựa vằn,giraffe:hươu cao cổ,teddy bear:gấu bông',
  food: 'cup:ly,wine glass:ly,bottle:chai,bowl:tô,cake:bánh,donut:bánh donut,pizza:pizza,sandwich:bánh mì,hot dog:hot dog,'
    + 'apple:táo,banana:chuối,orange:cam,broccoli:rau,carrot:cà rốt,dining table:bàn ăn,spoon:thìa,fork:nĩa,knife:dao',
  thing: 'car:ô tô,motorcycle:xe máy,bicycle:xe đạp,bus:xe buýt,truck:xe tải,train:tàu,boat:thuyền,airplane:máy bay,'
    + 'traffic light:đèn giao thông,fire hydrant:trụ nước,stop sign:biển báo,parking meter:cột đỗ xe,bench:băng ghế,'
    + 'potted plant:chậu cây,vase:bình hoa,book:sách,laptop:laptop,tv:màn hình,mouse:chuột,remote:điều khiển,keyboard:bàn phím,'
    + 'cell phone:điện thoại,clock:đồng hồ,chair:ghế,couch:sofa,bed:giường,toilet:bồn cầu,sink:bồn rửa,refrigerator:tủ lạnh,'
    + 'oven:lò nướng,microwave:lò vi sóng,toaster:máy nướng,umbrella:ô,backpack:ba lô,handbag:túi xách,suitcase:vali,tie:cà vạt,'
    + 'kite:diều,frisbee:đĩa bay,skis:ván tuyết,snowboard:ván tuyết,surfboard:ván lướt,skateboard:ván trượt,sports ball:bóng,'
    + 'baseball bat:gậy bóng chày,baseball glove:găng bóng chày,tennis racket:vợt,scissors:kéo,hair drier:máy sấy,toothbrush:bàn chải',
};
const KINDS = { person: ['person', 'người'] };
for (const kind of ['animal', 'food', 'thing'])
  for (const pair of NAMES[kind].split(',')) { const [en, vi] = pair.split(':'); KINDS[en] = [kind, vi]; }
// Vật nền hiếm khi là thứ người ta muốn chụp.
const MINOR = new Set(['dining table', 'spoon', 'fork', 'knife', 'chair', 'tv', 'refrigerator', 'oven', 'microwave', 'sink',
  'toilet', 'traffic light', 'keyboard', 'mouse', 'remote', 'bed', 'couch', 'parking meter']);

let loading = null;
export function loadVision() {
  loading ||= (async () => {
    const { ObjectDetector } = await import('./ai/vision_bundle.mjs');
    const at = f => new URL('./ai/' + f, import.meta.url).href;
    return ObjectDetector.createFromOptions(
      { wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: at('vision_wasm_internal.wasm') },
      { baseOptions: { modelAssetPath: at('efficientdet_lite2.tflite'), delegate: 'CPU' },
        runningMode: 'IMAGE', scoreThreshold: 0.33, maxResults: 20 });
  })().catch(e => { loading = null; throw e; }); // lỗi mạng thì lần sau thử lại
  return loading;
}

function same(a, b) { // hai khung gần trùng nhau: AI gọi một vật bằng hai tên
  const w = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2);
  const h = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
  return w > 0 && h > 0 && w * h / (a.w * a.h + b.w * b.h - w * h) > 0.6;
}

// Danh sách chủ thể, quan trọng nhất đứng đầu; toạ độ tâm và kích thước theo tỉ lệ 0..1.
export async function findSubjects(canvas) {
  const detector = await loadVision(), out = [];
  for (const d of detector.detect(canvas).detections) {
    const c = d.categories[0], known = KINDS[c.categoryName], b = d.boundingBox;
    if (!known) continue;
    const s = {
      kind: known[0], name: known[1], minor: MINOR.has(c.categoryName),
      x: (b.originX + b.width / 2) / canvas.width, y: (b.originY + b.height / 2) / canvas.height,
      w: b.width / canvas.width, h: b.height / canvas.height,
    };
    const area = s.w * s.h;
    if (area < 0.004) continue;
    const boost = s.minor ? 0.35 : { person: 2, animal: 1.8, food: 1.3, thing: 1 }[s.kind];
    s.weight = Math.sqrt(area) * c.score * boost * (1 - 0.5 * Math.hypot(s.x - .5, s.y - .5));
    out.push(s);
  }
  out.sort((a, b) => b.weight - a.weight);
  return out.filter((s, i) => !out.slice(0, i).some(o => same(o, s))).slice(0, 7);
}
