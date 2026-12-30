import { createAI } from './vision-core.js?v=22';
import { nameOf, sceneOf, sceneFrom, thingFrom } from './labels.js?v=22';

// Hai AI của Google, đã train sẵn: EfficientDet-Lite2 tìm vị trí (80 loại), EfficientNet-Lite2 đọc tên (1.000 loại).
// Tên đồ vật và khung cảnh do hai bộ nhỏ tự train thêm (ai/things.bin, ai/places.bin). Chạy ngay trên máy: ảnh không được gửi đi đâu.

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

// Những loại AI đầu biết mà bộ tên tự train không có: chỉ đổi tên khi bộ đó rất chắc.
const APART = new Set(['traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'bench', 'zebra', 'giraffe', 'tie', 'frisbee', 'skis', 'snowboard', 'kite',
  'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'fork', 'knife', 'spoon', 'toilet', 'microwave', 'oven', 'toaster', 'sink',
  'refrigerator', 'remote', 'scissors', 'hair drier', 'toothbrush']);

// Chạy ở luồng nền để khung ngắm không khựng; máy không hỗ trợ thì chạy ở luồng chính.
let loading = null, deaths = 0;
export let background = false, aiReady = false, loaded = 0; // loaded: đã tải được bao nhiêu phần, 0..1
function startWorker() {
  return new Promise((yes, no) => {
    const w = new Worker(new URL('./vision-worker.js?v=22', import.meta.url), { type: 'module' });
    const waiting = new Map(); let n = 0, bad = 0, timer = 0, up = false, heard = false;
    // Luồng nền chết hay treo: trả lỗi cho mọi lượt đang chờ để app không đứng, lần sau mở luồng mới.
    const die = (why, network = false) => {
      clearTimeout(timer); w.terminate();
      for (const p of waiting.values()) { clearTimeout(p.timer); p.bad(new Error(why)); }
      waiting.clear();
      if (up) { up = false; loading = null; aiReady = background = false; deaths++; }
      no(Object.assign(new Error(why), { network }));
    };
    // Đang tải mà còn nhúc nhích thì cứ chờ, mạng chậm cỡ nào cũng được.
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => die('worker timeout', heard && loaded < .99), 45000); };
    const run = async (canvas, quick) => {
      const image = await createImageBitmap(canvas), id = ++n;
      return new Promise((ok, no1) => {
        const p = { ok, bad: no1 }; waiting.set(id, p);
        // 20 giây không trả lời là đã treo. Chia hai nhịp, vì lúc app vừa mở lại từ nền thì đồng hồ chạy trước AI.
        p.timer = setTimeout(() => { p.timer = setTimeout(die, 5000, 'AI không trả lời'); }, 15000);
        w.postMessage({ id, image, quick }, [image]);
      });
    };
    alive();
    w.onerror = e => die(e.message || 'worker error');
    w.onmessage = ({ data }) => {
      if ('loaded' in data) { heard = true; loaded = data.loaded; alive(); return; }
      if ('ready' in data) {
        if (!data.ready) { die(data.error, data.network); return; }
        alive(); // chạy thử thật một lần rồi mới tin
        run(Object.assign(document.createElement('canvas'), { width: 64, height: 64 }))
          .then(() => { clearTimeout(timer); up = true; yes(run); }, e => die(e.message));
        return;
      }
      const p = waiting.get(data.id);
      if (!p) return;
      waiting.delete(data.id); clearTimeout(p.timer);
      if (!data.error) { bad = 0; p.ok(data.seen); return; }
      p.bad(new Error(data.error));
      if (++bad > 2) die('AI lỗi liên tục');
    };
  });
}
export function loadVision() {
  if (deaths > 3) return Promise.reject(new Error('AI dừng nhiều lần')); // máy không kham nổi, đừng cố mãi
  loading ||= (async () => {
    let run;
    try { run = await startWorker(); background = true; } catch (e) {
      if (e.network) throw e; // rớt mạng thì đổi luồng cũng vậy, lại còn phải tải thêm
      console.warn('AI chạy nền không được, chuyển sang luồng chính:', e);
      const see = await createAI(false, p => { loaded = p; });
      run = async (canvas, quick) => see(canvas, quick);
    }
    aiReady = true; loaded = 1;
    return run;
  })().catch(e => { loading = null; throw e; }); // lỗi mạng thì lần sau thử lại
  return loading;
}
function same(a, b) { // hai khung gần trùng nhau: AI gọi một vật bằng hai tên
  const w = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2);
  const h = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
  if (w <= 0 || h <= 0) return false;
  if (a.kind === b.kind && a.kind !== 'person' && w * h / Math.min(a.w * a.h, b.w * b.h) > 0.8) return true; // one box inside the other
  return w * h / (a.w * a.h + b.w * b.h - w * h) > 0.6;
}

// Đặt tên cho một vật. Trả về [loại, tên, là vật nền], hoặc null nếu không chắc: thà im lặng còn hơn gọi bừa.
function agree(d, kind, name) {
  if (d.things && !(APART.has(d.label) && MINOR.has(d.label))) { // khung quanh cái thìa thường dính cả cốc, đừng gọi thìa là cốc
    const apart = APART.has(d.label), t = thingFrom(d.things, apart ? .7 : .35, apart ? 2 : .55);
    if (t) return [t.kind, t.name, t.minor];
    if (!apart) return null;
  }
  // Từ đây là cách cũ: so tên của hai AI có sẵn, dùng khi thiếu bộ tự train.
  if (!d.guesses) return d.score > .5 ? [kind, name] : null;
  const top = nameOf(d.guesses)[0], sure = top?.score || 0;
  if (sure > .45 && !(d.score > .75 && sure < .6)) return [top.kind, top.name];
  // Ly, chai trong suốt hay bị AI đầu gọi là bình hoa.
  if (d.label === 'vase' && top?.kind === 'food' && sure > .12) return [top.kind, top.name];
  if (d.score > .62) return [kind, name];
  if (d.score > .42 && top?.kind === kind && sure > .08) return [kind, name];
  return null;
}

// Trả về { subjects, scene }. subjects: quan trọng nhất đứng đầu; toạ độ tâm và kích thước theo tỉ lệ 0..1.
// scene: { id, name, score } hoặc null.
export async function findSubjects(canvas, quick = false) {
  const { found, whole, things, place } = await (await loadVision())(canvas, quick), out = [];
  for (const d of found) {
    const known = KINDS[d.label], area = d.w * d.h;
    if (!known || area < 0.004) continue;
    const who = quick || d.label === 'person' ? (d.score > .42 || quick) && known : agree(d, ...known);
    if (!who) continue;
    const s = { kind: who[0], name: who[1], minor: who[2] ?? (MINOR.has(d.label) && who[1] === known[1]), score: d.score, x: d.x, y: d.y, w: d.w, h: d.h, table: d.label === 'dining table' };
    const boost = s.minor ? 0.35 : { person: 2, animal: 1.8, food: 1.3, thing: 1 }[s.kind];
    s.weight = Math.sqrt(area) * d.score * boost * (1 - 0.5 * Math.hypot(s.x - .5, s.y - .5));
    out.push(s);
  }
  // Khung của cả cái bàn chỉ đáng kể khi trên bàn không thấy món nào riêng, không thì nó nuốt hết các món.
  const inside = (o, t) => Math.abs(o.x - t.x) < t.w / 2 && Math.abs(o.y - t.y) < t.h / 2;
  const real = out.filter(s => !s.table || s.minor || !out.some(o => !o.table && !o.minor && o.kind !== 'person' && inside(o, s)));
  real.sort((a, b) => b.weight - a.weight);
  const subjects = real.filter((s, i) => !real.slice(0, i).some(o => same(o, s))).slice(0, 7);
  if (!whole) return { subjects, scene: null };

  let scene = place ? sceneFrom(place) : sceneOf(whole);
  const main = subjects.find(s => !s.minor), top = things ? thingFrom(things, .5, .65) : nameOf(whole)[0];
  if (!scene || scene.total < .3 || (main && main.w * main.h > (main.kind === 'person' ? .1 : .16))) scene = null;
  // Vật nằm ngoài 80 loại của AI đầu (nước hoa, máy ảnh, hoa…): biết tên nhưng không biết chỗ, coi như ở giữa khung.
  // Có khung cảnh thì những thứ bé tí trong đó chỉ là chi tiết phụ.
  if (scene) for (const s of subjects) if (s.w * s.h < (s.kind === 'person' ? .012 : .035)) s.minor = true;
  if (!main && !scene && top?.score > (things ? 0 : .55) && !top.minor && top.name !== 'màn hình')
    subjects.unshift({ kind: top.kind, name: top.name, minor: false, score: top.score, x: .5, y: .5, w: .55, h: .55, weight: 1, guess: true });
  return { subjects, scene };
}