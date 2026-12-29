import { createDetector, detect } from './vision-core.js?v=15';
const ready = createDetector(true);
ready.then(() => postMessage({ ready: true }), e => postMessage({ ready: false, error: String(e) }));
onmessage = async ({ data: { id, image } }) => {
  try { postMessage({ id, found: detect(await ready, image) }); }
  catch (e) { postMessage({ id, error: String(e) }); }
  finally { image.close?.(); }
};
