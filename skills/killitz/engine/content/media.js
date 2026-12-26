// Pictures and motion: finds the 2D, 3D, 4D, illustration, animation and motion parts of a page for the toolbar's
// tools, and reads what a single screenshot can't show: GIF and video frames with their times, Lottie data, 3D models.
(() => {
  if (window.KZMedia) return;
  const TOOLS = {
    "2d": { name: "2D", key: "2", what: "pictures, GIFs, videos and drawings", focus: "the picture itself: its size, crop, colors and, for a GIF or video, its frames" },
    "3d": { name: "3D", key: "3", what: "3D scenes and models", focus: "the 3D scene: its shapes, materials, lights and camera, standing still" },
    "4d": { name: "4D", key: "4", what: "3D scenes that move", focus: "the 3D scene and how it moves over time" },
    illustration: { name: "Illustration", key: "5", what: "vector drawings", focus: "the drawing: its shapes, lines and colors, as editable SVG" },
    animation: { name: "Animation", key: "6", what: "things that play by themselves", focus: "the animation that plays by itself: its keyframes, timing, easing and loop" },
    motion: { name: "Motion", key: "7", what: "things that react to scroll or pointer", focus: "how it reacts to scrolling, pointing and clicking: what changes, how long it takes and its easing" },
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const files = new Map(); // big files (GLB, Lottie data) stay out of the capture, which is copied and sent as text
  let made = 0;
  const keep = (bytes) => {
    const id = `f${++made}`;
    files.set(id, bytes);
    return id;
  };

  // ---------- finding ----------
  const MODEL = "model-viewer,spline-viewer";
  const PLAYER = "lottie-player,dotlottie-player,dotlottie-wc,[data-animation-path],[data-lottie],rive-canvas";
  /** Is this canvas drawn by WebGL or WebGPU? Never asks an empty canvas for a context, because that would claim it. */
  function is3d(cv) {
    if (cv.dataset.engine) return true; // three.js and Babylon.js sign their canvases
    let empty = true;
    try {
      const c = Object.assign(document.createElement("canvas"), { width: 24, height: 24 }).getContext("2d", { willReadFrequently: true });
      c.drawImage(cv, 0, 0, 24, 24);
      empty = !c.getImageData(0, 0, 24, 24).data.some((v, i) => i % 4 === 3 && v);
    } catch {
      empty = false; // it holds a picture from another site, so something drew on it
    }
    if (empty) return cv.width * cv.height > 0 && !(cv.width === 300 && cv.height === 150 && !cv.hasAttribute("width"));
    try {
      return !cv.getContext("2d");
    } catch {
      return true; // handed to a worker
    }
  }
  function* everything(root = document) {
    for (const el of root.querySelectorAll("*")) {
      if (el.id === "killitz-host") continue;
      yield el;
      const shadow = window.KZShadow(el);
      if (shadow && !el.matches(MODEL)) yield* everything(shadow);
    }
  }
  const sized = (el, min) => {
    const r = el.getBoundingClientRect();
    return r.width >= min && r.height >= min && el.checkVisibility?.({ visibilityProperty: true, opacityProperty: false }) !== false;
  };
  const srcOf = (el) => el.currentSrc || el.src || "";
  const isGif = (u) => /^data:image\/(gif|apng)/i.test(u) || /\.(gif|apng)(?:[?#]|$)/i.test(u);
  const isSvg = (u) => /^data:image\/svg/i.test(u) || /\.svg(?:[?#]|$)/i.test(u);
  const seconds = (list) => list.split(",").some((t) => parseFloat(t) > 0.01);
  const PRESSABLE = 'a[href],button,summary,label,[role="button"],[role="tab"],[role="switch"],[role="menuitem"],[tabindex],input,select,textarea';
  const REVEAL = "[data-aos],[data-scroll],[data-speed],[data-parallax],[data-sal],[data-framer-appear-id],[data-w-id]";

  /** The parts of the page one tool can take, in page order. */
  function find(tool) {
    const found = new Set();
    if (tool === "animation" || tool === "motion")
      for (const a of document.getAnimations()) {
        const el = a.effect?.target;
        if (!el || el.closest?.("#killitz-host") || a instanceof CSSTransition) continue;
        // An animation tied to scrolling is motion; one tied to the clock plays by itself.
        if ((a.timeline === document.timeline) === (tool === "animation") && a.playState !== "finished") found.add(el.ownerSVGElement || el);
      }
    let n = 0;
    for (const el of everything()) {
      if (++n > 12000) break;
      const tag = el.localName;
      if (tool === "2d") {
        if (tag === "video" || (tag === "img" && !isSvg(srcOf(el))) || (tag === "canvas" && !is3d(el))) found.add(el);
        else if (!el.ownerSVGElement && tag !== "body" && /url\(/.test(getComputedStyle(el).backgroundImage) && !el.children.length) found.add(el);
      } else if (tool === "3d" || tool === "4d") {
        if ((tag === "canvas" && is3d(el)) || el.matches(MODEL)) found.add(el);
        else if (tool === "3d" && !el.ownerSVGElement && getComputedStyle(el).transformStyle === "preserve-3d") found.add(el);
      } else if (tool === "illustration") {
        if ((tag === "svg" && !el.ownerSVGElement) || (tag === "img" && isSvg(srcOf(el)))) found.add(el);
      } else if (tool === "animation") {
        if (el.matches(PLAYER) || (tag === "img" && isGif(srcOf(el))) || (tag === "svg" && el.querySelector("animate,animateTransform,animateMotion"))) found.add(el);
      } else if (tool === "motion") {
        if (el.matches(REVEAL)) found.add(el);
        else if (el.matches(PRESSABLE)) {
          const cs = getComputedStyle(el);
          if (cs.transitionProperty !== "none" && seconds(cs.transitionDuration)) found.add(el);
        }
      }
    }
    const min = tool === "illustration" ? 40 : tool === "motion" ? 12 : 24;
    return [...found].filter((el) => sized(el, min)).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).slice(0, 400);
  }
  /** The match under a point. The smallest wins, and it needn't take clicks itself: scenes often sit behind the text. */
  function at(list, x, y) {
    let best = null, area = Infinity;
    for (const el of list) {
      const r = el.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom || r.width * r.height >= area) continue;
      best = el;
      area = r.width * r.height;
    }
    return best;
  }

  // ---------- frames ----------
  const round = (v, k = 100) => Math.round(v * k) / k;
  /** One picture with the frames side by side and their times below: an AI reads only the first frame of a GIF. */
  function sheetOf(shots) {
    const w = Math.min(320, shots[0].canvas.width);
    const h = Math.max(1, Math.round((w * shots[0].canvas.height) / shots[0].canvas.width));
    const cols = Math.min(3, shots.length), rows = Math.ceil(shots.length / cols), gap = 8, line = 20;
    const c = Object.assign(document.createElement("canvas"), { width: cols * (w + gap) + gap, height: rows * (h + line + gap) + gap });
    const x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    x.font = "600 13px ui-monospace, Menlo, monospace";
    x.textBaseline = "middle";
    shots.forEach((s, i) => {
      const left = gap + (i % cols) * (w + gap), top = gap + Math.floor(i / cols) * (h + line + gap);
      x.drawImage(s.canvas, left, top, w, h);
      x.fillStyle = "#111";
      x.fillText(`${i + 1} · ${s.t.toFixed(2)}s`, left, top + h + line / 2);
    });
    return c.toDataURL("image/jpeg", 0.85);
  }
  const copyOf = (source, w, h) => {
    const k = Math.min(1, 640 / w);
    const c = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) });
    c.getContext("2d", { willReadFrequently: true }).drawImage(source, 0, 0, c.width, c.height);
    return c;
  };
  const spread = (n, k) => [...new Set(Array.from({ length: Math.min(n, k) }, (_, i) => Math.round((i * (n - 1)) / Math.max(1, Math.min(n, k) - 1))))];

  /** Every frame's time in an animated GIF, WebP, APNG or AVIF, and six of its frames. null when it is a still picture. */
  async function readAnimated(bytes, type) {
    if (typeof ImageDecoder === "undefined" || !(await ImageDecoder.isTypeSupported(type))) return null;
    const decoder = new ImageDecoder({ data: bytes, type });
    try {
      await decoder.tracks.ready;
      await decoder.completed;
      const track = decoder.tracks.selectedTrack;
      if (!track?.animated || track.frameCount < 2) return null;
      const count = track.frameCount, wanted = new Set(spread(count, 6)), read = Math.min(count, 400);
      const starts = [], shots = [];
      let t = 0, w = 0, h = 0;
      for (let i = 0; i < read; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        starts.push(round(t / 1e6));
        if (wanted.has(i)) shots.push({ t: t / 1e6, canvas: copyOf(image, (w = image.displayWidth), (h = image.displayHeight)) });
        t += image.duration || 100_000;
        image.close();
      }
      const duration = read < count ? (t / read) * count : t;
      return { clip: { frames: count, duration: round(duration / 1e6), loop: track.repetitionCount === Infinity ? true : track.repetitionCount || false, w, h, keyTimes: shots.map((s) => round(s.t)), ...(new Set(starts.slice(1).map((s, i) => round(s - starts[i]))).size > 1 && count <= 60 ? { frameStarts: starts } : {}) }, sheet: sheetOf(shots) };
    } finally {
      decoder.close();
    }
  }

  const once = (el, event, ms) => new Promise((ok) => {
    const done = (v) => {
      clearTimeout(timer);
      el.removeEventListener(event, yes);
      ok(v);
    };
    const yes = () => done(true);
    const timer = setTimeout(done, ms, false);
    el.addEventListener(event, yes);
  });
  /** Key frames of a video on the page, from the player itself, so streamed videos work too. It is put back afterwards. */
  async function readVideo(v, shoot) {
    if (v.readyState < 1) {
      if (v.preload === "none") v.preload = "metadata";
      await once(v, "loadedmetadata", 2500);
    }
    if (v.readyState < 1 || !v.videoWidth) return null;
    const live = !Number.isFinite(v.duration);
    const was = { t: v.currentTime, paused: v.paused };
    const shots = [];
    const grab = async () => {
      try {
        const c = copyOf(v, v.videoWidth, v.videoHeight);
        c.getContext("2d").getImageData(0, 0, 1, 1); // throws when the video is from another site
        return c;
      } catch {
        return shoot(v);
      }
    };
    try {
      if (live) shots.push({ t: 0, canvas: await grab() });
      else {
        v.pause();
        const own = (() => { try { return !!copyOf(v, 16, 9).getContext("2d").getImageData(0, 0, 1, 1); } catch { return false; } })();
        const n = own ? 6 : 4; // a photo of the window takes half a second each
        for (let i = 0; i < n; i++) {
          const t = (i * Math.max(0, v.duration - 0.05)) / (n - 1);
          if (Math.abs(v.currentTime - t) > 0.01) {
            const there = once(v, "seeked", 2000);
            v.currentTime = t;
            if (!(await there)) continue;
          }
          await sleep(40);
          const canvas = await grab();
          if (canvas) shots.push({ t, canvas });
        }
      }
    } finally {
      if (!live) {
        const back = once(v, "seeked", 1000);
        v.currentTime = was.t;
        await back;
        if (!was.paused) v.play().catch(() => {});
      }
    }
    const got = shots.filter((s) => s.canvas);
    if (!got.length) return null;
    return { clip: { duration: live ? null : round(v.duration), w: v.videoWidth, h: v.videoHeight, keyTimes: got.map((s) => round(s.t)), ...(v.playbackRate !== 1 ? { rate: v.playbackRate } : {}) }, sheet: sheetOf(got) };
  }

  // ---------- Lottie ----------
  const lottieOf = (text) => {
    try {
      const d = typeof text === "string" ? JSON.parse(text) : text;
      return Array.isArray(d?.layers) && d.fr && "op" in d ? d : null;
    } catch {
      return null;
    }
  };
  async function readLottie(m, el, ask) {
    let data = null, text = "", url = m.url && !/\.lottie(?:[?#]|$)/i.test(m.url) ? m.url : "";
    let play = null;
    el.setAttribute("data-kz-lottie", "");
    try {
      play = await ask({ type: "kz:page-lottie" });
    } finally {
      el.removeAttribute("data-kz-lottie");
    }
    url ||= play?.url || "";
    const get = async (u) => {
      const res = await ask({ type: "kz:fetch-text", url: u }).catch(() => null);
      return (data = lottieOf(res?.text)) && (text = res.text);
    };
    if (url) await get(url);
    if (!data && play?.data && (data = lottieOf(play.data))) (text = play.data), (url = "");
    if (!data) {
      // A player bundled into the page's own code can't be asked. Its file is among the JSON the page loaded.
      const loaded = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => /\.json(?:[?#]|$)/i.test(u)).slice(0, 8);
      const near = [];
      for (const u of loaded) if (await get(u)) near.push({ u, data, text, off: Math.abs(data.w / data.h - m.w / Math.max(1, m.h)) });
      const fits = near.filter((x) => x.off < 0.15);
      data = null;
      // Two that fit would be a guess, so then none is taken.
      if (fits.length === 1) ({ u: url, data, text } = fits[0]);
    }
    if (!data) return void (m.missing = ["The Lottie file: the page doesn't show where it is."]);
    m.method = "read";
    if (url) m.url = url;
    else m.data = keep(new TextEncoder().encode(text));
    m.file = m.file.replace(/(\.[a-z0-9]+)?$/i, ".json");
    m.clip = { frames: round(data.op - (data.ip || 0)), rate: round(data.fr), duration: round((data.op - (data.ip || 0)) / data.fr), loop: play?.loop ?? !!m.loop, w: data.w, h: data.h, layers: data.layers.length };
  }

  // ---------- 3D & raw WebGL shaders ----------
  async function readScene(m, el, ask, ms) {
    el.setAttribute("data-kz-scene", "");
    let res = null;
    let glShaders = null;
    try {
      res = await ask({ type: "kz:scene-take", ms });
      if (!res?.model) glShaders = await ask({ type: "kz:webgl-shaders" }).catch(() => null);
    } finally {
      el.removeAttribute("data-kz-scene");
    }
    if (!res?.model) {
      if (glShaders?.programs?.length) {
        m.method = "read";
        m.shaders = glShaders;
        m.missing = [];
        return;
      }
      m.method = "recorded";
      m.missing = ["The 3D model itself: only pictures of it were captured."];
      return;
    }
    m.method = "read";
    m.model = res.model;
    m.missing = res.missing || [];
    if (res.still) {
      m.still = res.still;
      delete m.stillFrom;
    }
    if (res.glb) m.model.glb = keep(Uint8Array.from(atob(res.glb), (c) => c.charCodeAt(0)));
  }

  /** Minimal EBML/WebM muxer for VP8 VideoEncoder chunks so animated canvas clips work reliably in headed & headless Chrome. */
  function muxWebmVP8(frames, width, height, durationMs) {
    const concat = (parts) => {
      const total = parts.reduce((s, p) => s + p.length, 0);
      const out = new Uint8Array(total);
      let off = 0;
      for (const p of parts) { out.set(p, off); off += p.length; }
      return out;
    };
    const vint = (n) => {
      if (n < 0x7f) return new Uint8Array([0x80 | n]);
      if (n < 0x3fff) return new Uint8Array([0x40 | (n >> 8), n & 0xff]);
      if (n < 0x1fffff) return new Uint8Array([0x20 | (n >> 16), (n >> 8) & 0xff, n & 0xff]);
      return new Uint8Array([0x10 | ((n >>> 24) & 0x0f), (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
    };
    const idBytes = (id) => {
      const a = [];
      for (let v = id; v > 0; v = Math.floor(v / 256)) a.unshift(v & 0xff);
      return new Uint8Array(a);
    };
    const el = (id, body) => {
      const b = Array.isArray(body) ? concat(body) : body;
      return concat([idBytes(id), vint(b.length), b]);
    };
    const uInt = (id, n) => {
      const a = [];
      let v = Math.max(0, Math.round(n));
      do { a.unshift(v & 0xff); v = Math.floor(v / 256); } while (v > 0);
      return el(id, new Uint8Array(a));
    };
    const str = (id, s) => el(id, new TextEncoder().encode(s));
    const f64 = (id, n) => {
      const b = new Uint8Array(8);
      new DataView(b.buffer).setFloat64(0, n, false);
      return el(id, b);
    };
    const ebml = el(0x1a45dfa3, [
      uInt(0x4286, 1), uInt(0x42f7, 1), uInt(0x42f2, 4), uInt(0x42f3, 8),
      str(0x4282, "webm"), uInt(0x4287, 2), uInt(0x4285, 2),
    ]);
    const info = el(0x1549a966, [
      uInt(0x2ad7b1, 1_000_000),
      f64(0x4489, Math.max(1, durationMs)),
      str(0x4d80, "killitz"),
      str(0x5741, "killitz"),
    ]);
    const tracks = el(0x1654ae6b, [
      el(0xae, [
        uInt(0xd7, 1), uInt(0x73c5, 1), uInt(0x83, 1),
        str(0x86, "V_VP8"),
        el(0xe0, [uInt(0xb0, width), uInt(0xba, height)]),
      ]),
    ]);
    const clusters = [];
    let cTime = 0;
    let cBlocks = [];
    const flushCluster = () => {
      if (cBlocks.length) clusters.push(el(0x1f43b675, [uInt(0xe7, cTime), ...cBlocks]));
      cBlocks = [];
    };
    for (const f of frames) {
      if (cBlocks.length && (f.key || f.tMs - cTime > 30_000)) flushCluster();
      if (!cBlocks.length) cTime = f.tMs;
      const rel = Math.max(-32768, Math.min(32767, Math.round(f.tMs - cTime)));
      const hdr = new Uint8Array([0x81, (rel >> 8) & 0xff, rel & 0xff, f.key ? 0x80 : 0x00]);
      cBlocks.push(el(0xa3, concat([hdr, f.data])));
    }
    flushCluster();
    return concat([ebml, el(0x18538067, [info, tracks, ...clusters])]);
  }

  /** Records a short looping WebM video clip of an animated canvas when no 3D model or GLSL shaders were read. */
  async function recordCanvasClip(cv, ms = 1800) {
    // Prefer WebCodecs VideoEncoder (works identically in headed & headless Chrome, never suffers 0-frame captureStream bugs).
    if (typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined") {
      try {
        const sw = cv.width || Math.round(cv.getBoundingClientRect().width) || 0;
        const sh = cv.height || Math.round(cv.getBoundingClientRect().height) || 0;
        if (sw >= 2 && sh >= 2) {
          const k = Math.min(1, 640 / sw);
          const w = Math.max(2, Math.round(sw * k) & ~1);
          const h = Math.max(2, Math.round(sh * k) & ~1);
          const mirror = Object.assign(document.createElement("canvas"), { width: w, height: h });
          const mx = mirror.getContext("2d");
          const chunks = [];
          let failed = false;
          const enc = new VideoEncoder({
            output: (ch) => {
              const data = new Uint8Array(ch.byteLength);
              ch.copyTo(data);
              chunks.push({ tMs: Math.round(ch.timestamp / 1000), key: ch.type === "key", data });
            },
            error: () => { failed = true; },
          });
          enc.configure({ codec: "vp8", width: w, height: h, bitrate: 1_500_000, framerate: 20 });
          const fps = 20, step = 1000 / fps;
          const total = Math.max(8, Math.round(ms / step));
          const t0 = performance.now();
          for (let i = 0; i < total && !failed; i++) {
            const wait = t0 + i * step - performance.now();
            if (wait > 4) await sleep(wait);
            try {
              mx.clearRect(0, 0, w, h);
              mx.drawImage(cv, 0, 0, w, h);
              const vf = new VideoFrame(mirror, { timestamp: Math.round(i * step * 1000), duration: Math.round(step * 1000) });
              enc.encode(vf, { keyFrame: i === 0 || i % 20 === 0 });
              vf.close();
            } catch {
              failed = true;
              break;
            }
          }
          if (!failed) {
            await enc.flush();
            enc.close();
            if (chunks.length >= 4) {
              const webm = muxWebmVP8(chunks, w, h, Math.round(total * step));
              if (webm.length > 512 && webm.length < 15_000_000) return webm;
            }
          } else {
            try { enc.close(); } catch {}
          }
        }
      } catch {}
    }
    // Fallback to MediaRecorder when WebCodecs isn't available (e.g. non-secure http:// page).
    if (typeof cv.captureStream !== "function" || typeof MediaRecorder === "undefined") return null;
    const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return null;
    let stream;
    try {
      stream = cv.captureStream(30);
    } catch {
      return null; // cross-origin tainted canvas
    }
    const pieces = [];
    return await new Promise((resolve) => {
      let rec;
      try {
        rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4_000_000 });
      } catch {
        stream.getTracks().forEach((t) => t.stop());
        return resolve(null);
      }
      rec.ondataavailable = (e) => e.data?.size && pieces.push(e.data);
      rec.onerror = () => {
        stream.getTracks().forEach((t) => t.stop());
        resolve(null);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        try {
          const buf = new Uint8Array(await new Blob(pieces, { type }).arrayBuffer());
          resolve(buf.length > 512 && buf.length < 15_000_000 ? buf : null);
        } catch {
          resolve(null);
        }
      };
      try {
        rec.start();
        setTimeout(() => { if (rec.state !== "inactive") rec.stop(); }, ms);
      } catch {
        stream.getTracks().forEach((t) => t.stop());
        resolve(null);
      }
    });
  }

  // ---------- customizing a model ----------
  // The changes a person makes are kept apart (m.custom) and written into a copy of the file when it is used, so they
  // can always be changed back. A GLB is a small header, a JSON part and a part with the numbers.
  // m.custom = { colors: [{ material, name, from, to }], still: [{ name, nodes }], speed, background }
  const openGlb = (bytes) => {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = v.getUint32(12, true);
    return { json: JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + n))), rest: bytes.slice(20 + n) };
  };
  const packGlb = (json, rest) => {
    let text = new TextEncoder().encode(JSON.stringify(json));
    const size = Math.ceil(text.length / 4) * 4;
    const out = new Uint8Array(20 + size + rest.length).fill(32, 20, 20 + size);
    const v = new DataView(out.buffer);
    [0x46546c67, 2, out.length, size, 0x4e4f534a].forEach((x, i) => v.setUint32(i * 4, x, true));
    out.set(text, 20);
    out.set(rest, 20 + size);
    return out;
  };
  // GLB colors are linear; a color picker's are sRGB.
  const toHex = (rgb) => `#${rgb.slice(0, 3).map((c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0")).join("")}`;
  const toLinear = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));

  /** What can be changed in a model: its colors and its moving parts, with names a person can recognize. */
  function choices(m) {
    const { json } = openGlb(files.get(m.model.glb));
    const users = new Map();
    for (const n of json.nodes || []) for (const p of json.meshes?.[n.mesh]?.primitives || []) if (p.material !== undefined && n.name) users.set(p.material, [...(users.get(p.material) || []), n.name]);
    const colors = (json.materials || []).map((x, i) => {
      const on = [...new Set(users.get(i) || [])];
      const pbr = x.pbrMetallicRoughness || {};
      return { material: i, name: x.name || (on.length ? `${on[0]}${on.length > 1 ? ` and ${on.length - 1} more` : ""}` : `Color ${i + 1}`), from: toHex(pbr.baseColorFactor || [1, 1, 1]), textured: !!pbr.baseColorTexture };
    });
    // The bones of a figure are one part: nobody wants to switch off 50 of them.
    const bones = new Set((json.skins || []).flatMap((s) => s.joints));
    const moving = new Map();
    for (const c of json.animations?.[0]?.channels || []) {
      const node = c.target.node;
      const name = bones.has(node) ? "Body" : json.nodes[node]?.name || `Part ${node + 1}`;
      moving.set(name, [...new Set([...(moving.get(name) || []), node])]);
    }
    return { colors, moving: [...moving].map(([name, nodes]) => ({ name, nodes })) };
  }

  /** The model's file with the person's changes in it. */
  function modelBytes(m, custom = m.custom) {
    const bytes = files.get(m.model?.glb);
    if (!bytes || !custom) return bytes;
    const { json, rest } = openGlb(bytes);
    for (const { material, to } of custom.colors || []) {
      const pbr = ((json.materials[material] ||= {}).pbrMetallicRoughness ||= {});
      pbr.baseColorFactor = [...toLinear(to), pbr.baseColorFactor?.[3] ?? 1];
    }
    const still = new Set((custom.still || []).flatMap((s) => s.nodes));
    const numbers = new DataView(rest.buffer, rest.byteOffset + 8); // after the part's own header
    for (const a of json.animations || []) {
      a.channels = a.channels.filter((c) => !still.has(c.target.node));
      if (!custom.speed || custom.speed === 1) continue;
      for (const i of new Set(a.samplers.map((s) => s.input))) {
        const acc = json.accessors[i];
        const view = json.bufferViews[acc.bufferView];
        const start = (view.byteOffset || 0) + (acc.byteOffset || 0);
        for (let k = 0; k < acc.count; k++) numbers.setFloat32(start + k * 4, numbers.getFloat32(start + k * 4, true) / custom.speed, true);
        // The limits have to be the very numbers that were stored, which are 32-bit.
        acc.min = [numbers.getFloat32(start, true)];
        acc.max = [numbers.getFloat32(start + (acc.count - 1) * 4, true)];
      }
    }
    json.animations = (json.animations || []).filter((a) => a.channels.length);
    if (!json.animations.length) delete json.animations;
    return packGlb(json, rest);
  }

  /**
   * Adds what a screenshot can't show to a capture's images and media. One item failing never loses the capture.
   * @param {Element} root @param {object} capsule
   */
  async function details(root, capsule, { ask, shoot, elementOf, still = false, onStep = () => {} }) {
    const attempt = (work) => Promise.resolve().then(work).catch(() => {});
    const pictures = (capsule.images || []).filter((i) => isGif(i.url) || /\.(webp|avif)(?:[?#]|$)/i.test(i.url)).slice(0, 12);
    if (pictures.length) onStep("Reading animated pictures…");
    await Promise.all(pictures.map((i) => attempt(async () => {
      const res = i.url.startsWith("data:") ? { dataUrl: i.url } : await ask({ type: "kz:fetch-data-url", url: i.url, maxBytes: 12_000_000 });
      if (!res?.dataUrl) return;
      const type = /^data:([^;,]+)/.exec(res.dataUrl)?.[1] || "image/gif";
      const read = await readAnimated(Uint8Array.from(atob(res.dataUrl.slice(res.dataUrl.indexOf(",") + 1)), (c) => c.charCodeAt(0)), type);
      if (read) Object.assign(i, read, { method: "read" });
    })));
    let videos = 0, scenes = 0, clips = 0;
    const rivUrls = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => /\.riv(?:[?#]|$)/i.test(u));
    for (const m of capsule.media || []) {
      const el = elementOf(m);
      if (!el?.isConnected) continue;
      if (m.kind === "video" && videos++ < 3) {
        onStep("Reading video frames…");
        await attempt(async () => Object.assign(m, await readVideo(el, shoot), { method: m.streamed ? "recorded" : "read" }));
      } else if (m.kind === "lottie") {
        onStep("Reading the animation…");
        await attempt(() => readLottie(m, el, ask));
      } else if (m.kind === "canvas" && (el.hasAttribute("data-rive") || el.localName === "rive-canvas" || el.closest?.("[class*=rive i], [data-rive]") || (rivUrls.length === 1 && !m.webgl))) {
        const riv = el.getAttribute("data-rive-src") || el.getAttribute("data-src") || el.getAttribute("src") || rivUrls[0] || "";
        m.rive = true;
        if (riv) {
          try { m.url = new URL(riv, location.href).href; } catch { m.url = riv; }
          m.method = "read";
        }
        const sm = el.getAttribute("data-rive-state-machine") || el.getAttribute("data-state-machine") || "";
        if (sm) m.stateMachine = sm;
      } else if (m.kind === "canvas" && el.getRootNode().host?.matches?.(MODEL)) {
        m.method = "recorded"; // the model's own file is listed below
      } else if (m.kind === "canvas" && m.webgl && scenes++ < 2) {
        onStep("Reading the 3D scene…");
        await attempt(() => readScene(m, el, ask, still ? 0 : 3000));
      }
      // Looping WebM clip fallback for animated canvases without a 3D GLB model or extracted GLSL shaders.
      if (m.kind === "canvas" && m.motion?.animated && !m.model?.glb && !m.shaders && !m.rive && !still && clips++ < 2) {
        onStep("Recording canvas motion clip…");
        await attempt(async () => {
          const bytes = await recordCanvasClip(el, 1800);
          if (bytes) m.videoClip = keep(bytes);
        });
      }
    }
    const viewers = [...(root.matches(MODEL) ? [root] : []), ...root.querySelectorAll(MODEL)].slice(0, 6);
    viewers.forEach((el, i) => {
      const src = el.getAttribute("src") || el.getAttribute("url");
      if (!src) return;
      const url = new URL(src, location.href).href;
      const r = el.getBoundingClientRect();
      const ext = /\.(glb|gltf|splinecode)(?:[?#]|$)/i.exec(url)?.[1] || "glb";
      (capsule.media ||= []).push({ kind: "model", method: "read", url, file: `3d-model-${i + 1}.${ext}`, w: Math.round(r.width), h: Math.round(r.height), viewer: el.localName, options: Object.fromEntries([...el.attributes].filter((a) => /^(camera|auto-rotate|autoplay|animation|exposure|shadow|environment|ar$|poster|rotation|field-of-view)/.test(a.name)).map((a) => [a.name, a.value.slice(0, 200)])) });
    });
  }

  window.KZMedia = { TOOLS, find, at, details, files, is3d, choices, modelBytes };
})();
