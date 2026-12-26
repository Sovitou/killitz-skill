// Runs in the page's own JavaScript, before the page's scripts (document_start).
// 1. Listens to three.js devtools events to capture live 3D/4D scenes.
// 2. Records page-load entrance animations (Element.prototype.animate, animationstart, transitionstart) from t = 0.
// 3. Captures raw WebGL/WebGL2 GLSL shaders and live uniforms for non-three.js 3D/shader canvases.
(() => {
  if (window.__kzScene) return;

  // ---------- 1. Three.js scenes ----------
  const seen = { scenes: [], renderers: [], drawn: new Map() }; // drawn: renderer -> Map(scene -> its camera, and whether effects follow)
  Object.defineProperty(window, "__kzScene", { value: seen, configurable: true });
  const note = (o) => {
    if (o?.isScene) return void (seen.scenes.length < 50 && seen.scenes.push(o));
    if (typeof o?.render !== "function" || !o.domElement || seen.drawn.has(o)) return;
    const scenes = new Map();
    seen.renderers.push(o);
    seen.drawn.set(o, scenes);
    // Which scene and camera a canvas shows is only known when it is drawn.
    const render = o.render;
    o.render = function (scene, camera, ...rest) {
      if (scene?.isScene && (scenes.has(scene) || scenes.size < 12)) scenes.set(scene, { camera, effects: !!this.getRenderTarget?.() });
      return render.call(this, scene, camera, ...rest);
    };
  };
  const tools = window.__THREE_DEVTOOLS__ || new EventTarget();
  tools.addEventListener("observe", (e) => note(e.detail));
  if (!window.__THREE_DEVTOOLS__) window.__THREE_DEVTOOLS__ = tools;

  // ---------- 2. Page-load entrance animation recorder (first 12s from document_start) ----------
  const entrance = [];
  Object.defineProperty(window, "__kzEntrance", { value: entrance, configurable: true });
  const t0 = performance.now();
  const MAX_ENTRANCE = 120;
  const WINDOW_MS = 12_000;
  const inWindow = () => entrance.length < MAX_ENTRANCE && performance.now() - t0 <= WINDOW_MS;
  const cloneFrames = (kf) => {
    if (!kf) return null;
    try {
      if (Array.isArray(kf)) {
        return kf.slice(0, 12).map((f) => {
          const o = {};
          for (const [k, v] of Object.entries(f || {})) if (typeof v === "string" || typeof v === "number") o[k] = v;
          return o;
        });
      }
      if (typeof kf === "object") {
        const o = {};
        for (const [k, v] of Object.entries(kf)) {
          if (Array.isArray(v)) o[k] = v.slice(0, 12).filter((x) => typeof x === "string" || typeof x === "number");
          else if (typeof v === "string" || typeof v === "number") o[k] = v;
        }
        return o;
      }
    } catch {}
    return null;
  };
  const cloneTiming = (opt) => {
    if (typeof opt === "number") return { duration: Math.round(opt), easing: "linear", delay: 0, iterations: 1, direction: "normal", fill: "none" };
    if (!opt || typeof opt !== "object") return { duration: 300, easing: "linear", delay: 0, iterations: 1, direction: "normal", fill: "none" };
    return {
      duration: typeof opt.duration === "number" ? Math.round(opt.duration) : 300,
      easing: typeof opt.easing === "string" ? opt.easing : "linear",
      delay: typeof opt.delay === "number" ? Math.round(opt.delay) : 0,
      iterations: opt.iterations === Infinity ? "infinite" : typeof opt.iterations === "number" ? opt.iterations : 1,
      direction: typeof opt.direction === "string" ? opt.direction : "normal",
      fill: typeof opt.fill === "string" ? opt.fill : "none",
    };
  };
  try {
    const origAnimate = Element.prototype.animate;
    if (typeof origAnimate === "function") {
      Element.prototype.animate = function (keyframes, options) {
        try {
          if (inWindow() && this instanceof Element && !this.closest?.("#killitz-host")) {
            const frames = cloneFrames(keyframes);
            if (frames) entrance.push({ el: this, kind: "waapi", keyframes: frames, timing: cloneTiming(options), at: Math.round(performance.now() - t0) });
          }
        } catch {}
        return origAnimate.call(this, keyframes, options);
      };
    }
  } catch {}
  try {
    const onAnimStart = (e) => {
      if (!inWindow() || !(e.target instanceof Element) || e.target.closest?.("#killitz-host")) return;
      const cs = getComputedStyle(e.target);
      entrance.push({
        el: e.target,
        kind: "css-animation",
        name: e.animationName || "",
        animation: cs.animation || "",
        at: Math.round(performance.now() - t0),
      });
    };
    const onTransStart = (e) => {
      if (!inWindow() || !(e.target instanceof Element) || e.target.closest?.("#killitz-host")) return;
      const prop = e.propertyName || "";
      if (!/^(transform|translate|scale|rotate|opacity|filter|clip-path|width|height|max-height|background-color|color)$/.test(prop)) return;
      const cs = getComputedStyle(e.target);
      entrance.push({
        el: e.target,
        kind: "css-transition",
        property: prop,
        transition: cs.transition || "",
        value: cs.getPropertyValue(prop),
        at: Math.round(performance.now() - t0),
      });
    };
    document.addEventListener("animationstart", onAnimStart, true);
    document.addEventListener("transitionstart", onTransStart, true);
  } catch {}

  // ---------- 3. Universal WebGL / WebGL2 GLSL shader & uniform capture ----------
  const glByCanvas = new WeakMap(); // HTMLCanvasElement -> { version, programs: [{ vertex, fragment, uniforms }] }
  Object.defineProperty(window, "__kzWebGL", { value: glByCanvas, configurable: true });
  const wrapGL = (Proto, version) => {
    if (!Proto) return;
    const stateOf = (gl) => {
      const cv = gl.canvas;
      if (!cv) return null;
      let st = glByCanvas.get(cv);
      if (!st) {
        st = { version, shaders: new WeakMap(), progShaders: new WeakMap(), locInfo: new WeakMap(), programs: [] };
        glByCanvas.set(cv, st);
      }
      return st;
    };
    const patch = (name, fn) => {
      const orig = Proto[name];
      if (typeof orig !== "function") return;
      Proto[name] = function (...args) {
        const res = orig.apply(this, args);
        try { fn.call(this, res, args); } catch {}
        return res;
      };
    };
    patch("createShader", function (sh, [type]) {
      const st = stateOf(this);
      if (st && sh) st.shaders.set(sh, { type, source: "" });
    });
    patch("shaderSource", function (_res, [sh, src]) {
      const st = stateOf(this);
      const rec = st?.shaders.get(sh);
      if (rec && typeof src === "string") rec.source = src.slice(0, 30_000);
    });
    patch("attachShader", function (_res, [prog, sh]) {
      const st = stateOf(this);
      if (!st || !prog || !sh) return;
      let list = st.progShaders.get(prog);
      if (!list) st.progShaders.set(prog, (list = []));
      const rec = st.shaders.get(sh);
      if (rec && list.length < 4) list.push(rec);
    });
    patch("linkProgram", function (_res, [prog]) {
      const st = stateOf(this);
      if (!st || !prog || st.programs.length >= 16) return;
      const list = st.progShaders.get(prog) || [];
      const vertex = list.find((s) => s.type === 0x8b31)?.source || "";
      const fragment = list.find((s) => s.type === 0x8b30)?.source || "";
      if (!vertex && !fragment) return;
      const entry = { prog, vertex, fragment, uniforms: {} };
      st.programs.push(entry);
    });
    patch("getUniformLocation", function (loc, [prog, name]) {
      const st = stateOf(this);
      if (st && loc && prog && typeof name === "string") st.locInfo.set(loc, { prog, name });
    });
    const recordUniform = function (_res, args) {
      const st = stateOf(this);
      const info = st?.locInfo.get(args[0]);
      if (!info) return;
      const entry = st.programs.find((p) => p.prog === info.prog);
      if (!entry || Object.keys(entry.uniforms).length >= 32) return;
      const vals = args.slice(1);
      const flat = vals.length === 1 && (Array.isArray(vals[0]) || ArrayBuffer.isView(vals[0])) ? [...vals[0]].slice(0, 16) : vals;
      const round = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 10000) / 10000 : v);
      entry.uniforms[info.name] = flat.length === 1 ? round(flat[0]) : flat.map(round);
    };
    for (const m of ["uniform1f", "uniform2f", "uniform3f", "uniform4f", "uniform1i", "uniform1fv", "uniform2fv", "uniform3fv", "uniform4fv"]) {
      patch(m, recordUniform);
    }
  };
  try { wrapGL(window.WebGLRenderingContext?.prototype, "webgl"); } catch {}
  try { wrapGL(window.WebGL2RenderingContext?.prototype, "webgl2"); } catch {}
})();
