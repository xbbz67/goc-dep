// Nạp mô hình nhận diện. Dùng chung cho luồng nền (vision-worker.js) và luồng chính (dự phòng).
export async function createDetector(inWorker) {
  const { ObjectDetector } = await import('./ai/vision_bundle.mjs');
  const at = f => new URL('./ai/' + f, import.meta.url).href;
  const wasm = inWorker ? 'vision_wasm_module_internal' : 'vision_wasm_internal';
  return ObjectDetector.createFromOptions(
    { wasmLoaderPath: at(wasm + '.js'), wasmBinaryPath: at(wasm + '.wasm') },
    { baseOptions: { modelAssetPath: at('efficientdet_lite2.tflite'), delegate: 'CPU' },
      runningMode: 'IMAGE', scoreThreshold: 0.33, maxResults: 20 });
}
export const detect = (detector, image) => detector.detect(image).detections.map(d => ({
  label: d.categories[0].categoryName, score: d.categories[0].score,
  x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height,
}));
