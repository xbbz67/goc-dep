import { createAI } from './vision-core.js?v=17';
const ready = createAI(true);
ready.then(() => postMessage({ ready: true }), e => postMessage({ ready: false, error: String(e) }));
onmessage = async ({ data: { id, image, quick } }) => {
  try { postMessage({ id, seen: (await ready)(image, quick) }); }
  catch (e) { postMessage({ id, error: String(e) }); }
  finally { image.close?.(); }
};
