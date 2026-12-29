// Xem màu trực tiếp trên khung ngắm bằng WebGL. Công thức phải khớp applyFilter trong editor.js.

const VERTEX = `
attribute vec2 p; uniform vec4 crop; uniform float flip; varying vec2 uv;
void main() {
  vec2 t = vec2(p.x * .5 + .5, .5 - p.y * .5);
  if (flip > .5) t.x = 1. - t.x;
  uv = crop.xy + t * crop.zw;
  gl_Position = vec4(p, 0., 1.);
}`;
const FRAGMENT = `
precision mediump float;
varying vec2 uv; uniform sampler2D img; uniform vec3 gain; uniform vec3 tone; // contrast, sat, fade
void main() {
  vec3 c = texture2D(img, uv).rgb * gain;
  float l = dot(c, vec3(.299, .587, .114));
  c = l + (c - l) * tone.y;
  gl_FragColor = vec4((c - 128. / 255.) * tone.x + 128. / 255. + tone.z, 1.);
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
    u = Object.fromEntries(['crop', 'flip', 'gain', 'tone'].map(n => [n, gl.getUniformLocation(program, n)]));
  }
  setup();
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); u = null; });
  canvas.addEventListener('webglcontextrestored', setup);

  // crop: [x, y, rộng, cao] theo tỉ lệ 0..1 của nguồn. Trả về false nếu không vẽ được.
  return (source, crop, flip, f) => {
    if (!u) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source); } catch { return false; }
    gl.uniform4fv(u.crop, crop);
    gl.uniform1f(u.flip, flip ? 1 : 0);
    gl.uniform3fv(u.gain, f.gain || [1, 1, 1]);
    gl.uniform3f(u.tone, f.contrast ?? 1, f.sat ?? 1, (f.fade || 0) / 255);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  };
}
