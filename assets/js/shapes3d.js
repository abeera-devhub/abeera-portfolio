/* Minimal 3D shapes: a few glossy objects floating at the edges of the hero and contact sections.
   - Plain WebGL, no library. Each <canvas data-scene="..."> sits behind its section's content.
   - Shapes float, turn slowly, lean toward the pointer (fine pointers only) and drift with scroll.
   - Draws only while its section is on screen and the tab is visible.
   - Reduced motion: one still frame. No WebGL: the canvas is removed and nothing else changes. */
(() => {
  const canvases = document.querySelectorAll('canvas[data-scene]');
  if (!canvases.length) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* ---------- Colours (site palette) ---------- */
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const C = {
    berry: hex('#DB2777'),
    berryDeep: hex('#BE185D'),
    pink: hex('#F9A8D4'),
    sun: hex('#FACC15'),
    cream: hex('#F4EFE6'),
  };

  /* ---------- Layouts ----------
     x, y: position as a share of the canvas half-width / half-height (-1 … 1).
     s: size as a share of the canvas half-height. z: depth (bigger = closer, moves more). */
  const SCENES = {
    hero: {
      wide: [
        { mesh: 'torus', color: C.berry, x: 0.87, y: 0.52, s: 0.14, z: 1.0, rot: [0.9, 0.3, 0.2], spin: [0.12, 0.2] },
        { mesh: 'sphere', color: C.sun, x: -0.86, y: -0.5, s: 0.085, z: 0.7, rot: [0, 0, 0], spin: [0, 0.15] },
        { mesh: 'capsule', color: C.pink, x: -0.83, y: 0.62, s: 0.072, z: 0.5, rot: [0.2, 0, 0.9], spin: [0.18, 0.1] },
        { mesh: 'sphere', color: C.berryDeep, x: 0.78, y: -0.66, s: 0.045, z: 0.35, rot: [0, 0, 0], spin: [0, 0.2] },
      ],
      mid: [
        { mesh: 'torus', color: C.berry, x: 0.97, y: -0.22, s: 0.09, z: 1.0, rot: [0.9, 0.3, 0.2], spin: [0.12, 0.2] },
        { mesh: 'sphere', color: C.sun, x: -0.95, y: -0.72, s: 0.06, z: 0.7, rot: [0, 0, 0], spin: [0, 0.15] },
      ],
      tablet: [
        { mesh: 'torus', color: C.berry, x: 0.74, y: -0.28, s: 0.16, z: 1.0, rot: [0.9, 0.3, 0.2], spin: [0.12, 0.2] },
        { mesh: 'sphere', color: C.sun, x: -0.72, y: -0.7, s: 0.1, z: 0.7, rot: [0, 0, 0], spin: [0, 0.15] },
        { mesh: 'capsule', color: C.pink, x: 0.8, y: 0.72, s: 0.07, z: 0.5, rot: [0.2, 0, 0.9], spin: [0.18, 0.1] },
      ],
      narrow: [
        { mesh: 'torus', color: C.berry, x: 0.95, y: -0.3, s: 0.2, z: 1.0, rot: [0.9, 0.3, 0.2], spin: [0.12, 0.2] },
        { mesh: 'sphere', color: C.sun, x: -0.97, y: -0.78, s: 0.12, z: 0.7, rot: [0, 0, 0], spin: [0, 0.15] },
      ],
    },
    contact: {
      wide: [
        { mesh: 'knot', color: C.berry, x: 0.82, y: 0.66, s: 0.11, z: 1.0, rot: [0.4, 0.2, 0], spin: [0.1, 0.22] },
        { mesh: 'sphere', color: C.sun, x: -0.85, y: 0.58, s: 0.07, z: 0.6, rot: [0, 0, 0], spin: [0, 0.15] },
        { mesh: 'capsule', color: C.pink, x: -0.88, y: -0.62, s: 0.06, z: 0.45, rot: [0.3, 0, -0.8], spin: [0.15, 0.12] },
      ],
      mid: [
        { mesh: 'knot', color: C.berry, x: 0.9, y: 0.82, s: 0.08, z: 1.0, rot: [0.4, 0.2, 0], spin: [0.1, 0.22] },
        { mesh: 'sphere', color: C.sun, x: -0.9, y: 0.8, s: 0.045, z: 0.6, rot: [0, 0, 0], spin: [0, 0.15] },
      ],
      tablet: [
        { mesh: 'knot', color: C.berry, x: 0.82, y: 0.86, s: 0.16, z: 1.0, rot: [0.4, 0.2, 0], spin: [0.1, 0.22] },
        { mesh: 'sphere', color: C.sun, x: -0.84, y: 0.84, s: 0.08, z: 0.6, rot: [0, 0, 0], spin: [0, 0.15] },
      ],
      narrow: [
        { mesh: 'knot', color: C.berry, x: 0.9, y: 0.9, s: 0.17, z: 1.0, rot: [0.4, 0.2, 0], spin: [0.1, 0.22] },
      ],
    },
  };

  /* ---------- Shaders ---------- */
  const VS = `
    attribute vec3 aP; attribute vec3 aN;
    uniform mat4 uProj; uniform mat4 uMV;
    varying vec3 vN; varying vec3 vP;
    void main() {
      vec4 p = uMV * vec4(aP, 1.0);
      vP = p.xyz;
      vN = (uMV * vec4(aN, 0.0)).xyz;
      gl_Position = uProj * p;
    }`;
  const FS = `
    precision mediump float;
    varying vec3 vN; varying vec3 vP;
    uniform vec3 uColor; uniform float uAlpha;
    void main() {
      vec3 n = normalize(vN);
      vec3 v = normalize(-vP);
      vec3 l = normalize(vec3(-0.55, 0.85, 0.65));
      float diff = max(dot(n, l), 0.0);
      float wrap = max(dot(n, l) * 0.5 + 0.5, 0.0);
      vec3 h = normalize(l + v);
      float spec = pow(max(dot(n, h), 0.0), 60.0) * 0.75;
      float sheen = pow(max(dot(n, h), 0.0), 8.0) * 0.08;
      float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
      vec3 ambient = mix(vec3(0.86, 0.72, 0.80), vec3(1.0, 0.98, 0.94), n.y * 0.5 + 0.5);
      vec3 col = uColor * (ambient * 0.42 + wrap * 0.38 + diff * 0.32);
      col += vec3(spec + sheen) + rim * vec3(1.0, 0.93, 0.96) * 0.28;
      gl_FragColor = vec4(col * uAlpha, uAlpha);
    }`;

  /* ---------- Geometry ---------- */
  // Builds an indexed grid from fn(u, v) -> [x, y, z, nx, ny, nz], u and v in 0…1.
  function grid(us, vs, fn) {
    const data = [];
    for (let j = 0; j <= vs; j++) for (let i = 0; i <= us; i++) data.push(...fn(i / us, j / vs));
    const idx = [];
    for (let j = 0; j < vs; j++) {
      for (let i = 0; i < us; i++) {
        const a = j * (us + 1) + i, b = a + us + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    return { data: new Float32Array(data), idx: new Uint16Array(idx) };
  }
  const TAU = Math.PI * 2;
  const GEOMETRY = {
    sphere: () => grid(40, 28, (u, v) => {
      const th = u * TAU, ph = v * Math.PI;
      const x = Math.sin(ph) * Math.cos(th), y = Math.cos(ph), z = Math.sin(ph) * Math.sin(th);
      return [x, y, z, x, y, z];
    }),
    torus: () => grid(64, 24, (u, v) => {
      const R = 0.72, r = 0.3, th = u * TAU, ph = v * TAU;
      const nx = Math.cos(ph) * Math.cos(th), ny = Math.cos(ph) * Math.sin(th), nz = Math.sin(ph);
      return [(R + r * Math.cos(ph)) * Math.cos(th), (R + r * Math.cos(ph)) * Math.sin(th), r * nz, nx, ny, nz];
    }),
    capsule: () => grid(36, 40, (u, v) => {
      // A sphere pulled apart at its equator: round ends, straight middle.
      const th = u * TAU, ph = v * Math.PI;
      const x = Math.sin(ph) * Math.cos(th), y = Math.cos(ph), z = Math.sin(ph) * Math.sin(th);
      const r = 0.55, half = 0.6;
      return [x * r, y * r + (v < 0.5 ? half : -half), z * r, x, y, z];
    }),
    knot: () => {
      // (2,3) torus knot, built the way three.js builds TorusKnotGeometry.
      const p = 2, q = 3, R = 0.62, tube = 0.2;
      const curve = (t) => {
        const a = t * p * TAU, b = t * q * TAU, rr = R * (2 + Math.cos(b)) * 0.5;
        return [rr * Math.cos(a), rr * Math.sin(a), R * Math.sin(b) * 0.5];
      };
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
      return grid(180, 18, (u, v) => {
        const P1 = curve(u), P2 = curve(u + 0.002);
        const T = sub(P2, P1);
        let N = add(P2, P1);
        const B = norm(cross(T, N));
        N = norm(cross(B, T));
        const cx = -tube * Math.cos(v * TAU), cy = tube * Math.sin(v * TAU);
        const pos = [P1[0] + cx * N[0] + cy * B[0], P1[1] + cx * N[1] + cy * B[1], P1[2] + cx * N[2] + cy * B[2]];
        const n = norm(sub(pos, P1));
        return [...pos, ...n];
      });
    },
  };

  /* ---------- Matrices (column-major) ---------- */
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  }
  // translate * rotateY(ry) * rotateX(rx) * rotateZ(rz) * scale(s)
  function modelView(x, y, z, rx, ry, rz, s) {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    // R = Ry * Rx * Rz
    const m00 = cy * cz + sy * sx * sz, m01 = -cy * sz + sy * sx * cz, m02 = sy * cx;
    const m10 = cx * sz, m11 = cx * cz, m12 = -sx;
    const m20 = -sy * cz + cy * sx * sz, m21 = sy * sz + cy * sx * cz, m22 = cy * cx;
    return new Float32Array([
      m00 * s, m10 * s, m20 * s, 0,
      m01 * s, m11 * s, m21 * s, 0,
      m02 * s, m12 * s, m22 * s, 0,
      x, y, z, 1,
    ]);
  }

  /* ---------- Shared pointer ---------- */
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  if (finePointer && !reduced) {
    window.addEventListener('pointermove', (e) => {
      pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
    }, { passive: true });
  }

  const easeOutBack = (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  function createScene(canvas) {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) { canvas.remove(); return null; }

    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
    };
    const vs = compile(gl.VERTEX_SHADER, VS), fs = compile(gl.FRAGMENT_SHADER, FS);
    const prog = gl.createProgram();
    if (!vs || !fs) { canvas.remove(); return null; }
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); return null; }
    gl.useProgram(prog);
    const loc = {
      aP: gl.getAttribLocation(prog, 'aP'), aN: gl.getAttribLocation(prog, 'aN'),
      uProj: gl.getUniformLocation(prog, 'uProj'), uMV: gl.getUniformLocation(prog, 'uMV'),
      uColor: gl.getUniformLocation(prog, 'uColor'), uAlpha: gl.getUniformLocation(prog, 'uAlpha'),
    };
    gl.enableVertexAttribArray(loc.aP);
    gl.enableVertexAttribArray(loc.aN);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    const meshes = {};
    const getMesh = (name) => {
      if (meshes[name]) return meshes[name];
      const g = GEOMETRY[name]();
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, g.data, gl.STATIC_DRAW);
      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.idx, gl.STATIC_DRAW);
      return (meshes[name] = { vbo, ibo, count: g.idx.length });
    };

    const config = SCENES[canvas.dataset.scene];
    const section = canvas.parentElement;
    const CAM_Z = 16, FOV = 0.3;
    let width = 0, height = 0, proj = null, shapes = [], halfH = 1, halfW = 1;
    let visible = false, started = 0, raf = 0;

    function layout() {
      const dpr = Math.min(window.devicePixelRatio || 1, width < 768 ? 1.5 : 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      proj = perspective(FOV, width / height, 1, 40);
      halfH = CAM_Z * Math.tan(FOV / 2);
      halfW = halfH * (width / height);
      const key = width >= 1280 ? 'wide' : width >= 1024 ? 'mid' : width >= 640 ? 'tablet' : 'narrow';
      // Desktop sizes follow the canvas height; stacked layouts (tall canvases) follow the width.
      const unit = key === 'tablet' || key === 'narrow' ? halfW * 0.5 : Math.min(halfH, halfW * 0.75);
      shapes = config[key].map((d, i) => ({ ...d, size: d.s * unit * 1.9, phase: i * 1.7, mesh: getMesh(d.mesh) }));
    }

    function draw(time) {
      const t = time / 1000;
      const rect = section.getBoundingClientRect();
      // -1 when the section's centre is a viewport below the screen centre, +1 a viewport above.
      const scroll = reduced ? 0 : Math.max(-1.5, Math.min(1.5, ((window.innerHeight / 2) - (rect.top + rect.height / 2)) / window.innerHeight));
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(loc.uProj, false, proj);
      for (const sh of shapes) {
        const enter = reduced ? 1 : easeOutBack(clamp01((t - started - 0.15 - sh.phase * 0.08) / 1.1));
        if (enter <= 0) continue;
        const bob = reduced ? 0 : Math.sin(t * 0.9 + sh.phase) * 0.06 * halfH;
        const x = sh.x * halfW + pointer.x * sh.z * 0.07 * halfH;
        const y = sh.y * halfH + bob + scroll * sh.z * halfH * 0.22 - pointer.y * sh.z * 0.05 * halfH;
        const rx = sh.rot[0] + (reduced ? 0 : t * sh.spin[0]) + pointer.y * 0.35 * sh.z + scroll * 0.6;
        const ry = sh.rot[1] + (reduced ? 0 : t * sh.spin[1]) + pointer.x * 0.45 * sh.z;
        gl.uniformMatrix4fv(loc.uMV, false, modelView(x, y, -CAM_Z, rx, ry, sh.rot[2], sh.size * enter));
        gl.uniform3fv(loc.uColor, sh.color);
        gl.uniform1f(loc.uAlpha, 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, sh.mesh.vbo);
        gl.vertexAttribPointer(loc.aP, 3, gl.FLOAT, false, 24, 0);
        gl.vertexAttribPointer(loc.aN, 3, gl.FLOAT, false, 24, 12);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sh.mesh.ibo);
        gl.drawElements(gl.TRIANGLES, sh.mesh.count, gl.UNSIGNED_SHORT, 0);
      }
    }

    function loop(time) {
      raf = 0;
      if (!visible || document.hidden) return;
      pointer.x += (pointer.tx - pointer.x) * 0.06;
      pointer.y += (pointer.ty - pointer.y) * 0.06;
      draw(time);
      raf = requestAnimationFrame(loop);
    }
    const start = () => {
      if (reduced) { draw(performance.now()); return; }
      if (!raf && visible && !document.hidden) raf = requestAnimationFrame(loop);
    };

    function resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h || (w === width && h === height)) return;
      width = w; height = h;
      layout();
      if (reduced) draw(performance.now());
    }

    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !started) started = performance.now() / 1000;
      if (visible) start();
    }, { rootMargin: '100px 0px' }).observe(canvas);
    document.addEventListener('visibilitychange', start);

    canvas.classList.add('is-ready');
    return true;
  }

  const init = () => canvases.forEach(createScene);
  if ('requestIdleCallback' in window) requestIdleCallback(init, { timeout: 1500 });
  else setTimeout(init, 200);
})();
