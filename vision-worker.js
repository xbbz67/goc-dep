import { createAI } from './vision-core.js?v=21';
// Ở luồng nền, AI cần WebGL trên OffscreenCanvas (iPhone từ iOS 17). Máy không có thì báo ngay, khỏi tải 14 MB rồi mới biết.
const able = () => { try { const c = new OffscreenCanvas(1, 1); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };
const ready = able() ? createAI(true, loaded => postMessage({ loaded })) : Promise.reject(new Error('luồng nền không có WebGL'));
ready.then(() => postMessage({ ready: true }), e => postMessage({ ready: false, error: String(e), network: !!e.network }));
onmessage = async ({ data: { id, image, quick } }) => {
  try { postMessage({ id, seen: (await ready)(image, quick) }); }
  catch (e) { postMessage({ id, error: String(e) }); }
  finally { image.close?.(); }
};
