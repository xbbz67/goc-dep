// Quay video từ một canvas, nên video có đúng zoom, màu và tỉ lệ đang thấy trên khung ngắm.

const TYPE = window.MediaRecorder && ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm']
  .find(t => MediaRecorder.isTypeSupported(t));
export const canRecord = !!TYPE && !!HTMLCanvasElement.prototype.captureStream;

const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { alpha: false });
let pictures = null;

// Gọi mỗi khung hình khi đang quay: draw(ctx, w, h).
export const paint = draw => draw(ctx, canvas.width, canvas.height);

export function record(width, ratio, sound = []) {
  const w = Math.round(width / 2) * 2, h = Math.round(width / ratio / 2) * 2;
  if (!pictures || canvas.width !== w || canvas.height !== h) {
    pictures?.getTracks().forEach(t => t.stop());
    canvas.width = w; canvas.height = h;
    pictures = canvas.captureStream(30);
  }
  const parts = [], began = performance.now();
  const r = new MediaRecorder(new MediaStream([...pictures.getVideoTracks(), ...sound]),
    { mimeType: TYPE, videoBitsPerSecond: w * h * 7 });
  r.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  const done = new Promise(ok => { r.onstop = r.onerror = () => ok(); });
  r.start();
  return {
    began,
    // Trả về null nếu máy không ghi được gì.
    async stop() {
      if (r.state !== 'inactive') r.stop();
      await Promise.race([done, new Promise(ok => setTimeout(ok, 4000))]);
      const blob = new Blob(parts, { type: TYPE.split(';')[0] });
      return blob.size > 1000 ? blob : null;
    },
  };
}
export const fileName = blob => `goc-dep-${Date.now()}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`;
