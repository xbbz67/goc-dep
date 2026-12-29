import { createDetector, detect } from './vision-core.js?v=15';

// AI nhận diện vật thể (EfficientDet-Lite2 của Google, đã train sẵn trên bộ ảnh COCO, 80 loại).
// Chạy ngay trên máy: ảnh không được gửi đi đâu.

const NAMES = {
  person: 'người:người',
  animal: 'cat:mèo,dog:chó,bird:chim,horse:ngựa,sheep:cừu,cow:bò,elephant:voi,bear:thú cưng,zebra:ngựa vằn,giraffe:hươu cao cổ,teddy bear:gấu bông',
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

// Chạy ở luồng nền để khung ngắm không khựng; máy không hỗ trợ thì chạy ở luồng chính.
let loading = null;
export let background = false;
function startWorker() {
  return new Promise((yes, no) => {
    const w = new Worker(new URL('./vision-worker.js?v=15', import.meta.url), { type: 'module' });
    const waiting = new Map(); let n = 0;
    const timer = setTimeout(() => { w.terminate(); no(new Error('worker timeout')); }, 45000);
    w.onerror = e => { clearTimeout(timer); w.terminate(); no(new Error(e.message || 'worker error')); };
    w.onmessage = ({ data }) => {
      if ('ready' in data) {
        clearTimeout(timer);
        if (!data.ready) { w.terminate(); no(new Error(data.error)); return; }
        yes(async canvas => {
          const image = await createImageBitmap(canvas), id = ++n;
          return new Promise((ok, bad) => { waiting.set(id, [ok, bad]); w.postMessage({ id, image }, [image]); });
        });
        return;
      }
      const p = waiting.get(data.id); waiting.delete(data.id);
      if (p) data.error ? p[1](new Error(data.error)) : p[0](data.found);
    };
  });
}
export function loadVision() {
  loading ||= (async () => {
    try {
      const run = await startWorker();
      await run(Object.assign(document.createElement('canvas'), { width: 64, height: 64 })); // thử thật một lần
      background = true;
      return run;
    } catch (e) {
      console.warn('AI chạy nền không được, chuyển sang luồng chính:', e);
      const detector = await createDetector(false);
      return async canvas => detect(detector, canvas);
    }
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
  const run = await loadVision(), out = [];
  for (const d of await run(canvas)) {
    const known = KINDS[d.label];
    if (!known) continue;
    const s = {
      kind: known[0], name: known[1], minor: MINOR.has(d.label), score: d.score,
      x: (d.x + d.w / 2) / canvas.width, y: (d.y + d.h / 2) / canvas.height,
      w: d.w / canvas.width, h: d.h / canvas.height,
    };
    const area = s.w * s.h;
    if (area < 0.004) continue;
    const boost = s.minor ? 0.35 : { person: 2, animal: 1.8, food: 1.3, thing: 1 }[s.kind];
    s.weight = Math.sqrt(area) * d.score * boost * (1 - 0.5 * Math.hypot(s.x - .5, s.y - .5));
    out.push(s);
  }
  out.sort((a, b) => b.weight - a.weight);
  return out.filter((s, i) => !out.slice(0, i).some(o => same(o, s))).slice(0, 7);
}
