// Xem màu trực tiếp trên khung ngắm bằng WebGL. Công thức phải khớp recolour trong editor.js.

const VERTEX = `
attribute vec2 p; uniform vec4 crop; uniform float flip; varying vec2 uv;
void main() {
  vec2 t = vec2(p.x * .5 + .5, .5 - p.y * .5);
  if (flip > .5) t.x = 1. - t.x;
  uv = crop.xy + t * crop.zw;
  gl_Position = vec4(p, 0., 1.);
}`;
// Làm mịn da: lấy trung bình các điểm lân cận gần màu, chỉ ở vùng màu da, nên mắt và tóc vẫn nét.
const FRAGMENT = `
precision highp float;
varying vec2 uv; uniform sampler2D img; uniform vec3 gain; uniform vec3 tone; // contrast, sat, fade
uniform vec3 tint; uniform vec3 wash; uniform vec4 pad; // k, depth, vivid, curve
uniform vec3 soft; // bước ngang, bước dọc, độ mịn
float luma(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
float middle(vec3 c) { float x = clamp(luma(c), 0., 1.); return 4. * x * (1. - x); }
vec3 smoothSkin(vec3 c) {
  vec3 sum = c; float n = 1.;
  for (int ring = 1; ring <= 3; ring++) for (int k = 0; k < 8; k++) {
    float a = (float(k) + .5 * float(ring)) * .7854;
    vec3 s = texture2D(img, uv + vec2(cos(a), sin(a)) * soft.xy * float(ring)).rgb;
    float w = exp(-dot(s - c, s - c) * 90.);
    sum += s * w; n += w;
  }
  float cb = dot(c, vec3(-.169, -.331, .5)), cr = dot(c, vec3(.5, -.419, -.081));
  float skin = smoothstep(.02, .06, cr) * (1. - smoothstep(.2, .26, cr)) * (1. - smoothstep(-.02, .03, cb));
  return mix(c, sum / n, skin * soft.z);
}
void main() {
  vec3 c = texture2D(img, uv).rgb;
  if (soft.z > 0.) c = smoothSkin(c);
  c *= pad.x;
  vec3 plain = c;
  c *= gain;
  float l = luma(c);
  c = (l + (c - l) * tone.y - 128. / 255.) * tone.x + 128. / 255. + tone.z;
  c += tint * middle(c);
  c = clamp(mix(plain, c, pad.y), 0., 1.);
  l = luma(c);
  c = clamp(l + (c - l) * pad.z, 0., 1.);
  c += pad.w * c * (1. - c) * (1. - c);
  gl_FragColor = vec4(c + wash * middle(c), 1.);
}`;

// Trả về hàm vẽ, hoặc null nếu máy không có WebGL (màu vẫn được áp khi chụp).
export function createLive(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  let u = null;

  function setup() {
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { u = null; return; }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    u = Object.fromEntries(['crop', 'flip', 'gain', 'tone', 'soft', 'tint', 'wash', 'pad'].map(n => [n, gl.getUniformLocation(program, n)]));
  }
  setup();
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); u = null; });
  canvas.addEventListener('webglcontextrestored', setup);

  // crop: [x, y, rộng, cao] theo tỉ lệ 0..1 của nguồn. Trả về false nếu không vẽ được.
  const draw = (source, crop, flip, f) => {
    if (!u) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source); } catch { return false; }
    gl.uniform4fv(u.crop, crop);
    gl.uniform1f(u.flip, flip ? 1 : 0);
    gl.uniform3fv(u.gain, f.gain || [1, 1, 1]);
    gl.uniform3f(u.tone, f.contrast ?? 1, f.sat ?? 1, (f.fade || 0) / 255);
    gl.uniform4f(u.pad, f.k ?? 1, f.depth ?? 1, f.vivid ?? 1, f.curve || 0);
    for (const n of ['tint', 'wash']) gl.uniform3fv(u[n], (f[n] || [0, 0, 0]).map(v => v / 255));
    const step = .0035; // theo bề rộng ảnh, để ảnh lưu giống hệt khung ngắm
    gl.uniform3f(u.soft, step * crop[2], step * crop[3] * canvas.width / canvas.height, f.smooth || 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  };
  draw.failed = () => gl.isContextLost() || gl.getError() !== gl.NO_ERROR; // slow: only for single photos
  draw.max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  draw.free = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
  return draw;
}

// Làm mịn da trên ảnh đã chụp. Máy không làm được thì trả lại ảnh gốc.
export function smoothPhoto(photo, amount) {
  const c = document.createElement('canvas'); c.width = photo.width; c.height = photo.height;
  const draw = createLive(c);
  if (!draw) return photo;
  const out = document.createElement('canvas'); out.width = photo.width; out.height = photo.height;
  let ok = Math.max(c.width, c.height) <= draw.max && draw(photo, [0, 0, 1, 1], false, { smooth: amount }) && !draw.failed();
  if (ok) out.getContext('2d').drawImage(c, 0, 0);
  draw.free(); c.width = c.height = 0;
  if (!ok) out.width = out.height = 0;
  return ok ? out : photo;
}
