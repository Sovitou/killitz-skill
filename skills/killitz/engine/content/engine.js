// Killitz capture engine: turns a DOM element into a "design capsule".
// Keeps only styles that differ from browser defaults (or from the inherited value),
// pulls repeated values into tokens, dedupes identical style sets into classes,
// and collects hover/focus/active rules, keyframes and fonts.
(() => {
  if (window.KZEngine) return;
  // A site can close its shadow root to scripts of the page; an extension may still read it. (The skill has no chrome.dom.)
  const shadowOf = (window.KZShadow = (el) => {
    if (el.shadowRoot) return el.shadowRoot;
    try {
      return (el instanceof HTMLElement && globalThis.chrome?.dom?.openOrClosedShadowRoot?.(el)) || null;
    } catch {
      return null;
    }
  });
  const MEDIA_ELEMENTS = new WeakMap(); // a capture's media item -> its element, while the page is open

  const LITE_PROPS = [
    "display", "position", "top", "right", "bottom", "left", "z-index",
    "flex-direction", "flex-wrap", "justify-content", "align-items", "align-content", "align-self", "justify-self",
    "flex-grow", "flex-shrink", "flex-basis", "order", "row-gap", "column-gap",
    "grid-template-columns", "grid-template-rows", "grid-template-areas", "grid-auto-rows", "grid-auto-columns", "grid-area", "grid-column", "grid-row", "grid-auto-flow",
    "padding-top", "padding-right", "padding-bottom", "padding-left",
    "margin-top", "margin-right", "margin-bottom", "margin-left",
    "min-width", "max-width", "min-height", "max-height", "box-sizing",
    "color", "background-color", "background-image",
    "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-align", "text-transform",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
    "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
    "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
    "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
    "box-shadow", "opacity", "overflow-x", "overflow-y",
  ];
  const EXTRA_PROPS = [
    "font-style", "text-decoration-line", "text-decoration-style", "text-decoration-color", "text-decoration-thickness", "text-underline-offset",
    "white-space", "word-break", "overflow-wrap", "text-overflow", "-webkit-line-clamp", "-webkit-box-orient",
    "vertical-align", "list-style-type", "object-fit", "object-position", "aspect-ratio",
    "background-size", "background-position", "background-repeat", "background-clip", "-webkit-background-clip",
    "-webkit-text-fill-color", "backdrop-filter", "filter", "mix-blend-mode", "transform", "transform-origin",
    "transition", "animation", "cursor", "outline-width", "outline-style", "outline-color", "outline-offset",
    "text-shadow", "fill", "stroke", "stroke-width", "clip-path", "isolation", "visibility", "pointer-events",
    "font-variant-numeric", "font-feature-settings", "content", "counter-reset", "counter-increment", "counter-set",
    "animation-timeline", "animation-range", "view-timeline-name", "view-timeline-axis", "scroll-timeline-name", "scroll-timeline-axis",
    "transition-behavior", "offset-path", "offset-distance", "offset-rotate", "offset-anchor",
    "text-wrap-mode", "text-wrap-style", "hyphens", "word-spacing", "text-indent", "font-variation-settings", "font-optical-sizing", "font-kerning", "-webkit-font-smoothing", "text-rendering",
    "mask-image", "mask-composite", "mask-clip", "mask-origin", "mask-size", "mask-repeat", "mask-position", "mask-mode",
    "translate", "scale", "rotate", "zoom", "perspective", "transform-style", "backface-visibility", "font-stretch", "font-synthesis",
    "float", "clear", "column-count", "writing-mode", "direction", "tab-size", "border-collapse", "border-spacing", "table-layout",
    "background-origin", "background-blend-mode", "background-attachment", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
  ];
  const INHERITED = new Set([
    "color", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align",
    "text-transform", "white-space", "word-break", "overflow-wrap", "list-style-type", "visibility", "cursor",
    "fill", "stroke", "stroke-width", "text-shadow", "-webkit-text-fill-color", "font-variant-numeric",
    "font-feature-settings", "pointer-events", "text-underline-offset",
    "text-wrap-mode", "text-wrap-style", "hyphens", "word-spacing", "text-indent", "font-variation-settings", "font-optical-sizing", "font-kerning", "-webkit-font-smoothing", "text-rendering",
    "font-stretch", "font-synthesis", "writing-mode", "direction", "tab-size", "border-collapse", "border-spacing", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
  ]);
  const REPLACED = new Set(["img", "svg", "video", "canvas", "iframe", "input", "select", "textarea", "picture", "object", "embed"]);
  const SKIP = new Set(["script", "style", "noscript", "template", "link", "meta", "head", "title", "base", "source", "track"]);
  const KEEP_ATTRS = ["href", "src", "alt", "title", "aria-label", "aria-current", "aria-selected", "aria-expanded", "aria-checked", "aria-pressed", "role", "type", "placeholder", "value", "poster", "for", "name", "colspan", "rowspan"];
  const LEVELS = {
    lite: { extra: false, states: false, pseudo: false, svgMax: 1500, textMax: 120, embedImages: false, budget: 4000 },
    standard: { extra: true, states: true, pseudo: true, svgMax: 8000, textMax: 2000, embedImages: false, budget: 15000 },
    full: { extra: true, states: true, pseudo: true, svgMax: 60000, textMax: 100000, embedImages: true, budget: 40000 },
  };
  const MAX_NODES = 1500;
  const FOCUSABLE = 'a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]:not([contenteditable="false"]), audio[controls], video[controls]';
  const STATE_RE = /:(hover|focus-visible|focus-within|focus|active)\b/;

  // "__Inter_Tight_a1b2c3" (next/font) → "Inter Tight"; quotes stripped.
  function cleanFamily(f) {
    const name = String(f).replace(/["']/g, "").trim();
    const m = /^__(.+?)(?:_Fallback)?_[0-9a-f]{5,}$/i.exec(name);
    return m ? m[1].replace(/_/g, " ") : name;
  }
  const spriteCache = new Map();
  const googleFontCache = new Map();
  async function isGoogleFont(name, ask) {
    if (!name || !ask || /^(system-ui|ui-|-apple-system|sans-serif|serif|monospace|inherit)/i.test(name)) return false;
    const key = name.toLowerCase();
    if (!googleFontCache.has(key))
      googleFontCache.set(
        key,
        ask({ type: "kz:fetch-text", url: `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, "+")}` })
          .then((r) => !!r?.text && /@font-face/.test(r.text))
          .catch(() => false),
      );
    return googleFontCache.get(key);
  }

  // ---------- browser defaults, from an isolated blank iframe ----------
  let defaultsFrame = null;
  const defaultsCache = new Map();
  function defaultsFor(tag, pseudo) {
    const key = tag + (pseudo || "");
    if (defaultsCache.has(key)) return defaultsCache.get(key);
    if (!defaultsFrame || !defaultsFrame.isConnected) {
      defaultsFrame = document.createElement("iframe");
      defaultsFrame.setAttribute("aria-hidden", "true");
      defaultsFrame.style.cssText = "position:fixed;left:-10000px;top:0;width:800px;height:600px;visibility:hidden;border:0";
      document.documentElement.appendChild(defaultsFrame);
    }
    const doc = defaultsFrame.contentDocument;
    let el;
    try {
      el = tag === "svg" ? doc.createElementNS("http://www.w3.org/2000/svg", "svg") : doc.createElement(tag);
    } catch {
      el = doc.createElement("div");
    }
    if (tag === "a") el.setAttribute("href", "#"); // links only get UA link styles with an href
    doc.body.appendChild(el);
    const cs = defaultsFrame.contentWindow.getComputedStyle(el, pseudo || null);
    const out = {};
    for (const p of LITE_PROPS.concat(EXTRA_PROPS)) out[p] = cs.getPropertyValue(p);
    el.remove();
    defaultsCache.set(key, out);
    return out;
  }
  function cleanupDefaults() {
    defaultsFrame?.remove();
    defaultsFrame = null;
  }

  // ---------- small helpers ----------
  const px = (v) => parseFloat(v) || 0;
  // transform-origin resolves to px against the element's own box; pseudo-elements report their size in cs.
  function boxOf(el, cs, pseudo) {
    if (pseudo) return [px(cs.width), px(cs.height)];
    return [el.offsetWidth ?? el.getBoundingClientRect().width, el.offsetHeight ?? el.getBoundingClientRect().height];
  }
  function isCentered(box, v) {
    const [x, y] = v.split(" ").map(px);
    return Math.abs(x - box[0] / 2) < 0.6 && Math.abs(y - box[1] / 2) < 0.6;
  }
  /** "26.78px 22.47px" on a 53.56×22.47 box → "50% 100%", so same-shaped elements of different widths share a class. */
  function originPercent(box, v) {
    const parts = v.split(" ");
    if (parts.length < 2 || !box[0] || !box[1]) return v;
    const pct = (n, size) => {
      const p = Math.round((px(n) / size) * 10000) / 100;
      return `${Math.abs(p - Math.round(p)) < 0.5 ? Math.round(p) : p}%`;
    };
    return [pct(parts[0], box[0]), pct(parts[1], box[1]), ...parts.slice(2).filter((z) => z !== "0px")].join(" ");
  }
  /** matrix(a, b, c, d, e, f) that is a rotation/uniform scale → "translate(…) rotate(…deg) scale(…)", which reads far better. */
  function readableMatrix(v) {
    const m = v.match(/^matrix\((-?[\d.e-]+), (-?[\d.e-]+), (-?[\d.e-]+), (-?[\d.e-]+), (-?[\d.e-]+), (-?[\d.e-]+)\)$/);
    if (!m) return v;
    const [a, b, c, d, e, f] = m.slice(1).map(Number);
    const move = e || f ? [`translate(${+e.toFixed(3)}px, ${+f.toFixed(3)}px)`] : [];
    if (Math.abs(b) < 1e-6 && Math.abs(c) < 1e-6 && Math.abs(a - d) > 1e-3) {
      const n = (x) => +x.toFixed(4);
      const sc = Math.abs(d - 1) < 1e-3 ? `scaleX(${n(a)})` : Math.abs(a - 1) < 1e-3 ? `scaleY(${n(d)})` : `scale(${n(a)}, ${n(d)})`;
      return move.concat(sc).join(" ");
    }
    if (Math.abs(a - d) > 1e-3 || Math.abs(b + c) > 1e-3) return v;
    const scale = Math.hypot(a, b);
    const deg = Math.round((Math.atan2(b, a) * 180) / Math.PI * 100) / 100;
    const out = move;
    if (deg) out.push(`rotate(${deg}deg)`);
    if (Math.abs(scale - 1) > 1e-3) out.push(`scale(${+scale.toFixed(4)})`);
    return out.join(" ") || "none";
  }
  // Screen-reader-only text (clip-path/clip tricks) — keep the words, drop the positioning.
  function isVisuallyHidden(cs, rect) {
    if (/inset\([^)]*99/.test(cs.clipPath)) return true;
    if (/^rect\((0|1)px,? (0|1)px,? (0|1)px,? (0|1)px\)$/.test(cs.clip)) return true;
    return cs.position === "absolute" && rect.width <= 1 && rect.height <= 1 && cs.overflow === "hidden";
  }
  function hex2(n) {
    return Math.round(n).toString(16).padStart(2, "0");
  }
  function oklabToSrgb(L, a, b, alpha) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    const to255 = (c) => {
      const cl = Math.min(1, Math.max(0, c));
      return Math.round((cl <= 0.0031308 ? 12.92 * cl : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055) * 255);
    };
    const r = to255(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
    const g = to255(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
    const bl = to255(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
    return normColor(`rgba(${r}, ${g}, ${bl}, ${Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000})`);
  }
  function parseAlpha(v) {
    if (v === undefined) return 1;
    return v.endsWith("%") ? parseFloat(v) / 100 : parseFloat(v);
  }
  function normColor(v) {
    const hx3 = v.match(/^#([0-9a-fA-F]{3})$/);
    if (hx3) return `#${hx3[1].replace(/./g, "$&$&").toLowerCase()}`;
    const hx6 = v.match(/^#([0-9a-fA-F]{6})$/);
    if (hx6) return `#${hx6[1].toLowerCase()}`;
    const hx = v.match(/^#([0-9a-fA-F]{8}|[0-9a-fA-F]{4})$/);
    if (hx) {
      const h = hx[1].length === 4 ? hx[1].replace(/./g, "$&$&") : hx[1];
      const [r, g, b, a] = [0, 2, 4, 6].map((i) => parseInt(h.slice(i, i + 2), 16));
      return normColor(`rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`);
    }
    const lab = v.match(/^oklab\(\s*([\d.eE+-]+%?)\s+([\d.eE+-]+%?)\s+([\d.eE+-]+%?)(?:\s*\/\s*([\d.eE+-]+%?))?\s*\)$/);
    if (lab) {
      const L = lab[1].endsWith("%") ? parseFloat(lab[1]) / 100 : parseFloat(lab[1]);
      const a = lab[2].endsWith("%") ? (parseFloat(lab[2]) / 100) * 0.4 : parseFloat(lab[2]);
      const b = lab[3].endsWith("%") ? (parseFloat(lab[3]) / 100) * 0.4 : parseFloat(lab[3]);
      return oklabToSrgb(L, a, b, parseAlpha(lab[4]));
    }
    const lch = v.match(/^oklch\(\s*([\d.eE+-]+%?)\s+([\d.eE+-]+%?)\s+([\d.eE+-]+(?:deg|rad|grad|turn)?|none)(?:\s*\/\s*([\d.eE+-]+%?))?\s*\)$/);
    if (lch) {
      const L = lch[1].endsWith("%") ? parseFloat(lch[1]) / 100 : parseFloat(lch[1]);
      const C = lch[2].endsWith("%") ? (parseFloat(lch[2]) / 100) * 0.4 : parseFloat(lch[2]);
      const hRaw = lch[3];
      let rad = 0;
      if (hRaw !== "none") {
        const n = parseFloat(hRaw);
        rad = hRaw.endsWith("rad") ? n : hRaw.endsWith("turn") ? n * 2 * Math.PI : hRaw.endsWith("grad") ? (n * Math.PI) / 200 : (n * Math.PI) / 180;
      }
      return oklabToSrgb(L, C * Math.cos(rad), C * Math.sin(rad), parseAlpha(lch[4]));
    }
    const srgb = v.match(/^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+%?))?\s*\)$/);
    if (srgb) {
      const [r, g, b] = srgb.slice(1, 4).map((x) => Math.round(Math.min(1, Math.max(0, +x)) * 255));
      const alpha = parseAlpha(srgb[4]);
      return normColor(`rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 1000) / 1000})`);
    }
    const m = v.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
    if (!m) return v;
    let a = parseAlpha(m[4]);
    if (a >= 1) return `#${hex2(m[1])}${hex2(m[2])}${hex2(m[3])}`;
    a = Math.round(a * 1000) / 1000;
    return `rgba(${+m[1]}, ${+m[2]}, ${+m[3]}, ${a})`;
  }
  const COLOR_RE = /rgba?\([^)]*\)|oklab\([^)]*\)|oklch\([^)]*\)|color\(srgb [^)]*\)|#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g;
  // Colors inside url("data:image/svg+xml,…") belong to that picture: a variable wouldn't reach them there.
  const inColors = (v, f) => v.split(/(url\("(?:[^"\\]|\\.)*"\)|url\([^")]*\))/).map((x, i) => (i % 2 ? x : x.replace(COLOR_RE, f))).join("");
  const normColorsIn = (v) => inColors(v, (c) => normColor(c));
  function isTransparent(c) {
    // Only a fourth value of 0 is see-through: rgb(0, 0, 0) is black.
    return !c || c === "transparent" || /^rgba?\((?:[^,)]+,){3}\s*0\)$/.test(c) || /\/\s*0\)$/.test(c);
  }

  function shortSelector(el) {
    const parts = [];
    let cur = el;
    for (let depth = 0; cur && cur.nodeType === 1 && depth < 5; depth++) {
      if (cur.id && /^[A-Za-z][\w-]*$/.test(cur.id) && document.querySelectorAll(`#${cur.id}`).length === 1) {
        parts.unshift(`#${cur.id}`);
        break;
      }
      let part = cur.tagName.toLowerCase();
      const classes = [...cur.classList].filter((c) => /^[A-Za-z_][\w-]*$/.test(c) && c.length < 30).slice(0, 2);
      if (classes.length) part += "." + classes.join(".");
      const parent = cur.parentElement;
      if (parent) {
        const same = [...parent.children].filter((c) => c.tagName === cur.tagName);
        if (same.length > 1 && !classes.length) part += `:nth-of-type(${same.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
      if (cur.tagName === "BODY" || cur.tagName === "MAIN") break;
      cur = parent;
    }
    return parts.join(" > ");
  }

  /** The color behind the element. Its own background is in its styles; using it here would hide rounded corners. */
  function effectiveBackground(el) {
    for (let cur = el.parentElement || el.getRootNode()?.host || el; cur && cur.nodeType === 1; cur = cur.parentElement || cur.getRootNode()?.host) {
      const bg = getComputedStyle(cur).backgroundColor;
      if (!isTransparent(bg)) return normColor(bg);
    }
    return "#ffffff";
  }

  function resolveVars(value, el) {
    let guard = 0;
    const cs = getComputedStyle(el);
    while (value.includes("var(") && guard++ < 10) {
      value = value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (m, name, fb, at, str) => {
        const raw = cs.getPropertyValue(name).trim();
        // An explicit empty fallback like Tailwind's `var(--tw-blur,)` substitutes empty, not `initial`.
        const v = raw || (fb !== undefined ? fb.trim() : "initial");
        if (!v) return "";
        // Minified CSS writes "var(--x)70%"; without a space the value and the next token run together.
        const before = /[\w%)]/.test(str[at - 1] || "") ? " " : "";
        const after = /[\w#.%(-]/.test(str[at + m.length] || "") ? " " : "";
        return before + v + after;
      });
    }
    return value.replace(/\s{2,}/g, " ").trim();
  }

  function dedupeFontFamily(v) {
    const seen = new Set();
    const out = [];
    for (const part of String(v).split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const key = trimmed.replace(/^["']|["']$/g, "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
    return out.join(", ");
  }

  // Collapse the four sides into shorthands where possible.
  function compress(style) {
    const s = { ...style };
    for (const box of ["padding", "margin"]) {
      const k = ["top", "right", "bottom", "left"].map((d) => `${box}-${d}`);
      if (k.some((p) => p in s)) {
        const v = k.map((p) => s[p] ?? "0px");
        k.forEach((p) => delete s[p]);
        s[box] = v[0] === v[2] && v[1] === v[3] ? (v[0] === v[1] ? v[0] : `${v[0]} ${v[1]}`) : v.join(" ");
      }
    }
    const sides = ["top", "right", "bottom", "left"];
    const bw = sides.map((d) => s[`border-${d}-width`]);
    const bs = sides.map((d) => s[`border-${d}-style`]);
    const bc = sides.map((d) => s[`border-${d}-color`]);
    if (bw.some(Boolean) || bs.some(Boolean)) {
      const same = (a) => a.every((x) => x === a[0]);
      if (same(bw) && same(bs) && same(bc) && bw[0] && bs[0]) {
        sides.forEach((d) => ["width", "style", "color"].forEach((t) => delete s[`border-${d}-${t}`]));
        s.border = `${bw[0]} ${bs[0]}${bc[0] ? " " + bc[0] : ""}`;
      } else {
        // keep only sides that actually draw something
        sides.forEach((d, i) => {
          const draws = bs[i] && bs[i] !== "none" && bw[i] && bw[i] !== "0px";
          ["width", "style", "color"].forEach((t) => delete s[`border-${d}-${t}`]);
          if (draws) s[`border-${d}`] = `${bw[i]} ${bs[i]}${bc[i] ? " " + bc[i] : ""}`;
          else if (bw[i] === "0px" || bs[i] === "none") s[`border-${d}`] = "0"; // listed because the browser gives this tag a border
        });
      }
    }
    const rk = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
    if (rk.some((p) => p in s)) {
      const v = rk.map((p) => s[p] ?? "0px");
      rk.forEach((p) => delete s[p]);
      s["border-radius"] = v.every((x) => x === v[0]) ? v[0] : v.join(" ");
    }
    if (s["overflow-x"] && s["overflow-x"] === s["overflow-y"]) {
      s.overflow = s["overflow-x"];
      delete s["overflow-x"];
      delete s["overflow-y"];
    }
    if (s["row-gap"] && s["row-gap"] === s["column-gap"]) {
      s.gap = s["row-gap"];
      delete s["row-gap"];
      delete s["column-gap"];
    }
    if (s["outline-style"] === "none" || s["outline-width"] === "0px") {
      delete s["outline-style"];
      delete s["outline-width"];
      delete s["outline-color"];
      delete s["outline-offset"];
    }
    return denoise(s, false);
  }

  const splitTop = (v) => v.split(/,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean);
  const isClearShadow = (layer) => {
    const stripped = layer.replace(/\binset\b/g, "").replace(COLOR_RE, "").replace(/\btransparent\b/g, "").trim();
    if (/^(?:0(?:px)?(?:\s+|$)){2,4}$/.test(stripped)) return true;
    return /(?:^|\s)(?:transparent|rgba?\([^)]*,\s*0\)|#0000(?:0000)?)(?:\s|$)/.test(layer);
  };
  /** Drops values that draw nothing: invisible shadow layers, framework custom properties in
   *  transitions, a 0 0 background position, and grid/flex container props on other displays. */
  function denoise(s, isState) {
    if (s["box-shadow"]) {
      const layers = splitTop(s["box-shadow"]).filter((l) => !isClearShadow(l));
      if (layers.length) s["box-shadow"] = layers.join(", ");
      else if (isState) s["box-shadow"] = "none";
      else delete s["box-shadow"];
    }
    for (const fp of ["filter", "backdrop-filter", "-webkit-backdrop-filter"]) {
      if (s[fp] && /\binitial\b/.test(s[fp])) {
        const cleaned = s[fp].replace(/\binitial\b/g, "").replace(/\s{2,}/g, " ").trim();
        if (cleaned && cleaned !== "none") s[fp] = cleaned;
        else delete s[fp];
      }
    }
    if (s.transition) {
      const items = splitTop(s.transition).filter((t) => !t.startsWith("--"));
      if (items.length) s.transition = items.join(", ");
      else delete s.transition;
    }
    if (/^0(px|%)? 0(px|%)?$/.test(s["background-position"] || "")) delete s["background-position"];
    if (!isState && (s["outline-width"] === "0px" || s["outline-style"] === "none")) {
      delete s["outline-width"];
      delete s["outline-style"];
      delete s["outline-color"];
      delete s["outline-offset"];
    }
    if (s["outline-width"] === "0px" && !s["outline-style"]) delete s["outline-width"];
    const allLayers = (v, re) => v !== undefined && splitTop(v).every((x) => re.test(x));
    for (const [p, re] of [
      ["mask-size", /^auto( auto)?$/],
      ["mask-repeat", /^repeat( repeat)?$/],
      ["mask-position", /^0(%|px)? 0(%|px)?$/],
      ["mask-mode", /^match-source$/],
      ["mask-composite", /^add$/],
      ["mask-clip", /^border-box$/],
      ["mask-origin", /^border-box$/],
      ["background-origin", /^padding-box$/],
      ["background-blend-mode", /^normal$/],
      ["background-attachment", /^scroll$/],
      ["background-size", /^auto( auto)?$/],
      ["background-repeat", /^repeat( repeat)?$/],
      ["background-position", /^0(%|px)? 0(%|px)?$/],
      ["background-clip", /^border-box$/],
      ["-webkit-background-clip", /^border-box$/],
    ])
      if (allLayers(s[p], re)) delete s[p];
    // Trailing `none` layers draw nothing once the per-layer lists are gone.
    if (s["background-image"] && !["background-size", "background-repeat", "background-position", "background-clip"].some((p) => p in s)) {
      const layers = splitTop(s["background-image"]).filter((l) => l !== "none");
      if (layers.length) s["background-image"] = layers.join(", ");
      else delete s["background-image"];
    }
    if (!isState && !s["outline-style"]) for (const p of ["outline-color", "outline-offset", "outline-width"]) delete s[p];
    if (!isState) {
      const d = s.display || "";
      if (!/grid/.test(d)) for (const p of ["grid-template-columns", "grid-template-rows", "grid-template-areas", "grid-auto-rows", "grid-auto-columns", "grid-auto-flow"]) delete s[p];
      if (!/flex/.test(d)) for (const p of ["flex-direction", "flex-wrap"]) delete s[p];
      if (!/flex|grid/.test(d)) for (const p of ["justify-content", "align-items", "align-content", "gap", "row-gap"]) delete s[p];
      if (!/flex|grid/.test(d) && !s["column-count"] && !s.columns) delete s["column-gap"];
    }
    return s;
  }

  // "300px 300px 300px" in a grid that fills its width → repeat(3, minmax(0, 1fr))
  function gridHint(value) {
    const tracks = value.split(/\s+(?![^(]*\))/);
    if (tracks.length > 1 && tracks.every((t) => /px$/.test(t))) {
      const n = tracks.map(px);
      if (Math.max(...n) - Math.min(...n) <= 1) return `repeat(${tracks.length}, minmax(0, 1fr))`;
    }
    return value;
  }

  // Wait for running CSS transitions on the element (e.g. a hover that just ended) so we
  // read resting styles, not a frame in the middle of an animation.
  async function settle(root) {
    const running = document
      .getAnimations()
      .filter((a) => typeof CSSTransition !== "undefined" && a instanceof CSSTransition && a.effect?.target && root.contains(a.effect.target));
    if (!running.length) return;
    await Promise.race([Promise.allSettled(running.map((a) => a.finished)), new Promise((r) => setTimeout(r, 1200))]);
  }

  // ---------- the capture ----------
  // opts.reveal: Map(element → { delay, changes }) recorded by the picker while scrolling the element into view.
  async function capture(root, level = "standard", ask, opts = {}) {
    const cfg = LEVELS[level] || LEVELS.standard;
    const props = cfg.extra ? LITE_PROPS.concat(EXTRA_PROPS) : LITE_PROPS;
    const warnings = [];
    const mediaRaw = []; // videos, Lottie, canvas, embeds, inline SVGs — everything visual that isn't a plain <img>
    const fluid = new Map(); // element → { prop: source expression } for fluid sizing
    const responsiveRaw = new Map(); // mediaText → Map(el → styleObj) for non-matching @media breakpoints
    const styleSets = []; // {node, style, pseudo}
    const elements = []; // [el, node]
    let nodeCount = 0;
    let truncated = false;
    let idSeq = 0;
    const ids = new Map();
    const nodeOf = new Map();
    const idOf = (el) => {
      if (!ids.has(el)) {
        ids.set(el, `n${++idSeq}`);
        const node = nodeOf.get(el);
        if (node) node.id = ids.get(el);
      }
      return ids.get(el);
    };
    const rootRect = root.getBoundingClientRect();
    // GSAP tweens, ScrollTriggers and animation libraries, read from the page's own JavaScript.
    const pageMotion = cfg.states && ask ? await ask({ type: "kz:page-motion" }).catch(() => null) : null;
    const host = document.getElementById("killitz-host");

    function readStyle(el, cs, parentCs, isRoot, pseudo) {
      const tag = pseudo ? "span" : el.localName;
      const def = defaultsFor(tag === "svg" ? "svg" : tag, null);
      const plainDef = defaultsFor("div", null);
      const style = {};
      // The Typed OM keeps grid tracks as written (repeat(), fr, minmax(), named areas); getComputedStyle gives px.
      const tmap = !pseudo && el.computedStyleMap ? el.computedStyleMap() : null;
      for (const p of props) {
        let v = cs.getPropertyValue(p);
        if (!v) continue;
        if (p === "content" && !pseudo) continue;
        if (INHERITED.has(p)) {
          const ref = parentCs && !isRoot ? parentCs.getPropertyValue(p) : def[p];
          // When the browser's own stylesheet sets this for the tag (h1 weight, button font…), a rebuild
          // can't tell "kept the default" from "reset to inherit", so list it unless it's both.
          // Form controls never inherit color; their default just happens to be black, like the page's.
          // They, and lists, also reset properties to what an ordinary element starts with, so the values look alike.
          const uaSets =
            def[p] !== plainDef[p] ||
            (/^(button|input|select|textarea)$/.test(tag) && /^(color|font-(weight|style|stretch|variant-numeric|feature-settings|variation-settings)|letter-spacing|word-spacing|line-height|text-(transform|indent|shadow|align))$/.test(p)) ||
            (/^(ul|ol|menu)$/.test(tag) && p === "list-style-type");
          if (v === ref && (!uaSets || v === def[p]) && !(pseudo && p === "content")) continue;
        } else if (p === "box-sizing") {
          if (v === "content-box") continue; // a button's own default is border-box, so compare with the plain one
        } else if (v === def[p] && !(pseudo && p === "content")) {
          // A paragraph's 1em margin equals its default, but a rebuild starts from a reset: keep what isn't zero.
          if (!/^(margin|padding)-/.test(p) || v === "0px") continue;
        }
        if ((p === "top" || p === "right" || p === "bottom" || p === "left" || p === "z-index") && cs.position === "static") continue;
        if (/^grid-(template-(rows|columns|areas)|auto-(rows|columns))$/.test(p) && tmap) {
          const spec = tmap.get(p)?.toString();
          if (!spec || spec === "none" || spec === "auto") continue; // implicit
          v = spec.replace(/\bminmax\(0px,/g, "minmax(0,");
        } else if (p === "grid-template-rows" && v.split(/\s+/).every((t) => /px$/.test(t))) continue; // implicit rows
        else if (p.startsWith("grid-template") && v !== "none") v = gridHint(v);
        if (p === "grid-area") {
          // Only a named area is worth keeping here; numbered placement comes through grid-row/grid-column.
          if (!/^[a-z_-][\w-]*$/i.test(v)) continue;
        }
        if (p.endsWith("-color") && p !== "background-color" && p !== "color" && v === cs.color) continue; // currentcolor
        if (p === "transform-origin") {
          const box = boxOf(el, cs, pseudo);
          if ([cs.transform, cs.scale, cs.rotate].every((t) => !t || t === "none") || isCentered(box, v)) continue;
          v = originPercent(box, v);
        }
        if (/^(translate|scale|rotate)$/.test(p) && /^(0(px|deg)?( 0px)*|1( 1)*)$/.test(v)) continue; // moves nothing
        if (p === "transform") {
          v = readableMatrix(v);
          const m = v.match(/^matrix\(1, 0, 0, 1, (-?[\d.]+), (-?[\d.]+)\)$/);
          if (m) v = `translate(${+m[1]}px, ${+m[2]}px)`;
          if (v === "translate(0px, 0px)" || v === "none") continue;
        }
        if ((p === "top" || p === "right" || p === "bottom" || p === "left") && cs.position === "relative" && (v === "0px" || v === "auto")) continue;
        if ((p === "min-width" || p === "min-height") && (v === "auto" || v === "0px")) continue;
        if (p === "transition" && /^(all|none) 0s ease 0s$|^none$/.test(v)) continue;
        // 0.9977 is a fade caught one frame before it ends.
        if (p === "opacity" && px(v) >= 0.99) continue;
        if ((p === "object-fit" || p === "object-position") && !REPLACED.has(tag)) continue;
        if (p === "animation" && /^none\b/.test(v)) continue;
        if (p === "view-timeline-axis" && (!cs.getPropertyValue("view-timeline-name") || cs.getPropertyValue("view-timeline-name") === "none")) continue;
        if (p === "scroll-timeline-axis" && (!cs.getPropertyValue("scroll-timeline-name") || cs.getPropertyValue("scroll-timeline-name") === "none")) continue;
        if (/^offset-(distance|rotate|anchor)$/.test(p) && (!cs.getPropertyValue("offset-path") || cs.getPropertyValue("offset-path") === "none")) continue;
        if (p.startsWith("border-") && p.endsWith("-color") && cs.getPropertyValue(p.replace("color", "style")) === "none") continue;
        if (p === "-webkit-text-fill-color" && v === cs.color) continue;
        if (p === "font-family") v = dedupeFontFamily(v);
        if (p === "justify-content" || p.startsWith("align-")) v = v.replace(/\bflow-(start|end)\b/g, "flex-$1");
        style[p] = normColorsIn(v);
      }
      if (isRoot) {
        for (const p of ["margin-top", "margin-right", "margin-bottom", "margin-left", "top", "right", "bottom", "left", "z-index", "grid-column", "grid-row", "order", "align-self", "justify-self", "flex-grow", "flex-shrink", "flex-basis"]) delete style[p];
        if (style.position === "absolute" || style.position === "fixed" || style.position === "sticky") style.position = "relative";
      }
      // getComputedStyle resolves auto insets and sizes to px; the Typed OM keeps what the CSS said.
      const map = !pseudo && el.computedStyleMap ? el.computedStyleMap() : null;
      if (map) {
        if (!isRoot && cs.position !== "static") {
          for (const side of ["top", "right", "bottom", "left"]) {
            const tv = map.get(side)?.toString();
            if (!tv || tv === "auto") delete style[side];
            else style[side] = tv;
          }
        }
        if (!isRoot) {
          // `margin: 0 auto` computes to equal px margins, and sometimes to 0px; keep the auto.
          const inFlex = /flex|grid/.test(parentCs?.display || "");
          for (const side of ["left", "right", "top", "bottom"])
            if ((inFlex || /left|right/.test(side) || style[`margin-${side}`]) && map.get(`margin-${side}`)?.toString() === "auto") style[`margin-${side}`] = "auto";
          for (const dim of ["width", "height"]) {
            const tv = map.get(dim)?.toString();
            if (tv && tv !== "auto") style[dim] = tv;
          }
        }
      }
      // A box that clips its content (overflow hidden/auto) and gets its height from layout must keep that
      // height, or the content spills out to full length when rebuilt on its own.
      if (!pseudo && !isRoot && !style.height && !style["max-height"] && /hidden|auto|scroll|clip/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1)
        style.height = cs.height;
      const r = el.getBoundingClientRect?.();
      const kids = el.childNodes ? [...el.childNodes].some((n) => n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim())) : true;
      if (!pseudo && r && r.width > 0 && (REPLACED.has(el.localName) || (!map && !kids))) {
        // Boxes on screen include any CSS zoom; sizes in the styles don't.
        const zoom = el.currentCSSZoom || 1;
        style.width ??= `${Math.round((r.width / zoom) * 100) / 100}px`;
        style.height ??= `${Math.round((r.height / zoom) * 100) / 100}px`;
      }
      // A drawn ::before/::after has no words to size it: without its own width and height it would collapse.
      if (pseudo && /^("\s*"|url\()/.test(cs.content) && cs.display !== "inline" && px(cs.width) > 0 && px(cs.height) > 0) {
        style.width = cs.width;
        style.height = cs.height;
      }
      // A running animation's current frame isn't the element's style: drop the properties it animates.
      if (!pseudo && el.getAnimations) {
        for (const a of el.getAnimations()) {
          if (typeof CSSTransition !== "undefined" && a instanceof CSSTransition) continue;
          if (a.playState !== "running" && a.playState !== "paused") continue;
          for (const f of a.effect?.getKeyframes?.() ?? [])
            for (const k of Object.keys(f)) delete style[k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())];
        }
      }
      // A large block at opacity 0 with content inside is almost always waiting for a scroll or load
      // reveal; capturing it invisible would rebuild an empty section.
      if (!pseudo && !isRoot && style.opacity !== undefined && px(style.opacity) < 0.05 && r) {
        const big = r.width * r.height >= rootRect.width * rootRect.height * 0.25;
        if (big && (el.textContent.trim() || el.querySelector?.("img, svg, video, picture"))) {
          delete style.opacity;
          if (/blur\(/.test(style.filter || "")) delete style.filter;
          warnings.push("A large block had opacity: 0 (most likely waiting for a scroll-in reveal); it is captured as visible.");
        }
      }
      // display: contents draws no box, so only inherited styles reach anything.
      if (cs.display === "contents") for (const p of Object.keys(style)) if (p !== "display" && !INHERITED.has(p)) delete style[p];
      if (isRoot) {
        // rootRect is the border box, so size the root as one.
        const zoom = el.currentCSSZoom || 1;
        if (zoom !== 1) style.zoom = String(zoom); // its own and its ancestors'
        style.width = `${Math.round(rootRect.width / zoom)}px`;
        style["box-sizing"] = "border-box";
        // Keep a set height (h-16, var(--header-height)…): children sized with height: 100% depend on it.
        const th = map?.get("height")?.toString();
        if (th && th !== "auto") style.height = /%$/.test(th) || /^calc|^var/.test(th) ? `${Math.round(rootRect.height / zoom)}px` : th;
      }
      return style;
    }

    // CSS that draws the shapes inside an SVG. Classes don't come along, so their effect goes on the shape itself.
    const SHAPE_PROPS = { fill: "rgb(0, 0, 0)", stroke: "none", "stroke-width": "1px", "stroke-linecap": "butt", "stroke-linejoin": "miter", "stroke-dasharray": "none", "stroke-dashoffset": "0px", "fill-rule": "nonzero", "fill-opacity": "1", "stroke-opacity": "1", opacity: "1", display: "inline", visibility: "visible", transform: "none", "transform-origin": "", "transform-box": "view-box", "mix-blend-mode": "normal", "stop-color": "rgb(0, 0, 0)", "stop-opacity": "1", "clip-path": "none", mask: "none", filter: "none" };
    const INHERITED_SHAPE = /^(fill|stroke)(-(width|linecap|linejoin|dasharray|dashoffset|rule|opacity))?$|^visibility$/;
    const svgAnimNames = new Map(); // animation name → SVG element (for @keyframes extraction)
    const svgWaapiAnims = []; // { cls, anim } for WAAPI animations on inner SVG shapes
    let svgAnimSeq = 0;
    const ANIM_KEYWORDS = /^(ease|linear|infinite|normal|reverse|alternate|alternate-reverse|both|forwards|backwards|none|running|paused|ease-in|ease-out|ease-in-out|step-start|step-end)$/;
    const extractAnimNames = (animVal) => {
      if (!animVal || /^none\b/.test(animVal)) return [];
      const names = [];
      for (const a of splitTop(animVal)) {
        const name = a.trim().split(/\s+/).find((t) => /^[A-Za-z_-][\w-]*$/.test(t) && !ANIM_KEYWORDS.test(t));
        if (name) names.push(name);
      }
      return names;
    };
    function shapeStyle(el) {
      const cs = getComputedStyle(el);
      const up = getComputedStyle(el.parentElement);
      const anims = el.getAnimations?.() || [];
      const moving = anims.some((a) => !(typeof CSSTransition !== "undefined" && a instanceof CSSTransition) && (a.playState === "running" || a.playState === "paused"));
      const parts = Object.entries(SHAPE_PROPS)
        .filter(([p]) => (!/^stop-/.test(p) || el.localName === "stop") && !(moving && /^(transform|opacity|stroke-dash)/.test(p)))
        .map(([p, initial]) => {
          const v = cs.getPropertyValue(p);
          if (p === "transform-origin") return cs.transform === "none" && !moving ? null : [p, v];
          if (!v || (v === (INHERITED_SHAPE.test(p) ? up.getPropertyValue(p) : initial) && !el.hasAttribute(p))) return null;
          return [p, normColorsIn(v)];
        })
        .filter(Boolean);
      const animVal = cs.getPropertyValue("animation");
      if (animVal && !/^none\b/.test(animVal)) {
        parts.push(["animation", animVal]);
        for (const name of extractAnimNames(animVal)) if (!svgAnimNames.has(name)) svgAnimNames.set(name, el);
      }
      const trVal = cs.getPropertyValue("transition");
      if (trVal && !/^(all|none) 0s ease 0s$|^none$/.test(trVal)) parts.push(["transition", trVal]);
      return parts.map(([p, v]) => `${p}:${v}`).join(";");
    }

    /** Puts what a <use> points at in its place, so the icon survives on its own. */
    function inlineUse(u, clone) {
      const ref = u.getAttribute("href") || u.getAttribute("xlink:href") || "";
      const [file, id] = ref.split("#");
      if (!id) return;
      const doc = file ? sprites.get(new URL(file, document.baseURI).href) : document;
      const target = doc?.getElementById(id);
      if (!target) return;
      const NS = "http://www.w3.org/2000/svg";
      const g = document.createElementNS(NS, "g");
      for (const at of u.attributes) if (!/^(href|xlink:href|width|height|x|y|class|style)$/.test(at.name)) g.setAttribute(at.name, at.value);
      const [x, y] = [parseFloat(u.getAttribute("x")) || 0, parseFloat(u.getAttribute("y")) || 0];
      if (x || y) g.setAttribute("transform", `${u.getAttribute("transform") || ""} translate(${x} ${y})`.trim());
      if (/^(symbol|svg)$/.test(target.localName)) {
        const box = target.getAttribute("viewBox");
        const only = clone.querySelectorAll("use").length === 1 && !clone.getAttribute("viewBox") && !u.hasAttribute("width");
        let into = g;
        if (box && only) clone.setAttribute("viewBox", box);
        else if (box) {
          into = document.createElementNS(NS, "svg");
          into.setAttribute("viewBox", box);
          into.setAttribute("width", u.getAttribute("width") || "100%");
          into.setAttribute("height", u.getAttribute("height") || "100%");
          g.append(into);
        }
        for (const at of target.attributes) if (!/^(id|viewBox|width|height|x|y|class|style|xmlns.*)$/.test(at.name)) into.setAttribute(at.name, at.value);
        for (const k of target.childNodes) into.append(document.importNode(k, true));
      } else {
        const copy = document.importNode(target, true);
        copy.removeAttribute("id");
        g.append(copy);
      }
      // Gradients and clips the shape points at live elsewhere in the sprite.
      if (file)
        for (const [, need] of g.outerHTML.matchAll(/url\(["']?#([^"')]+)/g)) {
          const def = doc.getElementById(need);
          if (def && !target.contains(def) && !g.querySelector(`#${CSS.escape(need)}`)) g.prepend(document.importNode(def, true));
        }
      u.replaceWith(g);
    }

    function cleanSvg(svg) {
      const clone = svg.cloneNode(true);
      const shapes = [...svg.querySelectorAll("*")];
      const copies = [...clone.querySelectorAll("*")];
      let hasAnim = !!svg.querySelector("animate, animateTransform, animateMotion, set") || (svg.getAnimations?.().length > 0);
      shapes.slice(0, 600).forEach((el, i) => {
        const waapi = (el.getAnimations?.() || []).filter((a) => !(typeof CSSTransition !== "undefined" && a instanceof CSSTransition) && !(typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) && a.effect?.getKeyframes);
        if (waapi.length && svgWaapiAnims.length < 16) {
          hasAnim = true;
          const cls = `kz-svga-${++svgAnimSeq}`;
          copies[i].setAttribute("data-kz-cls", cls);
          for (const a of waapi) svgWaapiAnims.push({ cls, anim: a });
        }
        const csAnim = getComputedStyle(el).animation;
        const hasCssAnim = csAnim && !/^none\b/.test(csAnim);
        if (hasCssAnim) hasAnim = true;
        if (!el.hasAttribute("class") && !el.hasAttribute("style") && !hasCssAnim) return;
        if (el.closest("defs, symbol, clipPath, mask") && el.localName !== "stop") {
          // Not drawn where it stands, so what is written on it is what counts. A moved mask is a different icon.
          const own = el.getAttribute("style");
          if (own) copies[i].setAttribute("data-kz-style", own);
          return;
        }
        const style = shapeStyle(el);
        copies[i].removeAttribute("style");
        if (style) copies[i].setAttribute("data-kz-style", style);
      });
      clone.querySelectorAll("use").forEach((u) => inlineUse(u, clone));
      const r = svg.getBoundingClientRect();
      clone.setAttribute("width", String(Math.round(r.width)));
      clone.setAttribute("height", String(Math.round(r.height)));
      const color = getComputedStyle(svg).color;
      const full = resolveVars(clone.outerHTML, svg)
        .replace(/\s(class|data-(?!kz-(?:style|cls))[\w-]+|style)="[^"]*"/g, "")
        .replace(/ data-kz-style=/g, " style=")
        .replace(/ data-kz-cls=/g, " class=")
        .replace(/currentColor/g, normColor(color));
      // Animated SVGs get a higher inline budget so motion paths/strokes aren't omitted as empty placeholders.
      const limit = hasAnim ? Math.max(cfg.svgMax, 24000) : cfg.svgMax;
      const html =
        full.length > limit ? `<svg width="${Math.round(r.width)}" height="${Math.round(r.height)}" aria-hidden="true"><!-- icon omitted (${full.length} chars) --></svg>` : full;
      return { html, full };
    }

    function childNodesOf(el) {
      const shadow = shadowOf(el);
      if (shadow) return [...shadow.childNodes];
      if (el.localName === "slot") return el.assignedNodes({ flatten: true });
      return [...el.childNodes];
    }

    function walk(el, parentCs, isRoot) {
      if (nodeCount >= MAX_NODES) {
        truncated = true;
        return null;
      }
      const tag = el.localName;
      if (!tag || SKIP.has(tag) || el === host || el.id === "killitz-host") return null;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return null;
      const rect = el.getBoundingClientRect();
      if (!isRoot && isVisuallyHidden(cs, rect)) {
        const text = el.textContent.replace(/\s+/g, " ").trim();
        if (!text) return null;
        nodeCount++;
        return { tag: "span", sr: true, children: [text] };
      }
      if ((rect.width === 0 || rect.height === 0) && !isRoot && cs.overflow !== "visible") return null;

      nodeCount++;
      // A site's own tag is inline unless it says otherwise. As a div it would be a box, and heights in % inside it would be lost.
      const node = { tag: tag.includes("-") ? (cs.display === "inline" ? "span" : "div") : tag };
      nodeOf.set(el, node);
      if (ids.has(el)) node.id = ids.get(el);
      node.box = [Math.round(rect.width), Math.round(rect.height)];

      const attrs = {};
      // An open accordion or a ticked box looks different: keep the state it is in.
      if (tag === "details" && el.open) attrs.open = "";
      if (tag === "input" && el.checked) attrs.checked = "";
      for (const a of KEEP_ATTRS) {
        if (!el.hasAttribute?.(a)) continue;
        let v = el.getAttribute(a);
        if (a === "href" && el.href) v = el.href;
        if (a === "src") v = el.currentSrc || el.src || v;
        if (a === "value" && v.length > 200) v = v.slice(0, 200);
        if (v) attrs[a] = v;
      }
      if (tag === "img") {
        const lazy = el.dataset?.src || el.dataset?.lazySrc || el.dataset?.original || el.dataset?.lazy;
        const set = el.getAttribute("srcset") || el.dataset?.srcset || "";
        const biggest = set
          .split(",")
          .map((s) => s.trim().split(/\s+/))
          .filter(([u]) => u)
          .sort((a, b) => parseFloat(b[1] || "0") - parseFloat(a[1] || "0"))[0]?.[0];
        let src = el.currentSrc || el.src || "";
        if (!src || /^data:/.test(src) || (el.complete && el.naturalWidth <= 2)) src = lazy || biggest || src;
        if (src) {
          try {
            attrs.src = new URL(src, location.href).href;
          } catch {
            attrs.src = src;
          }
        }
        if (/^data:/.test(attrs.src || "") && attrs.src.length > 300) attrs.src = "(inline image: use the screenshot)";
      }
      if (Object.keys(attrs).length) node.a = attrs;

      styleSets.push({ node, style: readStyle(el, cs, parentCs, isRoot) });
      elements.push([el, node]);

      const lottieSrc =
        /^(lottie-player|dotlottie-player|dotlottie-wc|lottie-web)$/.test(tag) || el.hasAttribute?.("data-animation-path") || el.hasAttribute?.("data-lottie")
          ? el.getAttribute("src") || el.getAttribute("data-animation-path") || el.getAttribute("data-lottie") || el.getAttribute("data-src") || ""
          : null;
      if (lottieSrc !== null) {
        const url = lottieSrc ? new URL(lottieSrc, location.href).href : "";
        node.tag = "div";
        node.a = { "data-media": "lottie", ...(url ? { "data-src": url } : {}) };
        mediaRaw.push({ el, kind: "lottie", url, w: node.box[0], h: node.box[1], loop: el.hasAttribute("loop"), autoplay: el.hasAttribute("autoplay"), node });
        return node;
      }

      if (tag === "svg") {
        const svgOut = cleanSvg(el);
        node.svg = svgOut.html;
        if (svgOut.full !== svgOut.html && svgOut.full.length < 400_000) node.svgFull = svgOut.full;
        const animated = !!el.querySelector("animate, animateTransform, animateMotion, set") || [el, ...el.querySelectorAll("*")].some((x) => x.getAnimations?.().length);
        // Bodymovin renders Lottie as an SVG inside a container: note it so it can be swapped for the real file.
        const lottieLike = !!el.closest?.("[class*=lottie i], [id*=lottie i]") && el.querySelectorAll("g").length > 8;
        mediaRaw.push({ el, kind: lottieLike ? "lottie" : animated ? "animated svg" : "svg", url: "", w: node.box[0], h: node.box[1], svg: node.svgFull || node.svg, large: !!node.svgFull, chars: (node.svgFull || node.svg).length, node });
        return node;
      }
      if (tag === "video") {
        const src = el.currentSrc || el.getAttribute("src") || el.querySelector("source[src]")?.src || "";
        const streamed = !src || src.startsWith("blob:");
        const flags = { autoplay: el.autoplay, loop: el.loop, muted: el.muted || el.defaultMuted, playsinline: el.playsInline };
        node.a = {
          ...(streamed ? {} : { src }),
          ...(el.poster ? { poster: el.poster } : {}),
          ...Object.fromEntries(Object.entries(flags).filter(([, v]) => v).map(([k]) => [k, ""])),
          ...(el.getAttribute("aria-label") ? { "aria-label": el.getAttribute("aria-label") } : {}),
        };
        mediaRaw.push({ el, kind: "video", url: streamed ? "" : src, poster: el.poster || "", w: node.box[0], h: node.box[1], ...flags, streamed, node });
        if (streamed)
          warnings.push(`A video (${node.box[0]}×${node.box[1]}) is streamed (no file URL); use its poster${el.poster ? "" : " or the screenshot"} or your own video file.`);
        return node;
      }
      if (tag === "canvas") {
        // A still frame of the drawing. WebGL canvases usually read back blank (no preserveDrawingBuffer):
        // then the picker cuts the frame out of the part's screenshot instead (x/y below).
        let still = "";
        let blank = false;
        try {
          const probe = document.createElement("canvas");
          probe.width = probe.height = 24;
          const pc = probe.getContext("2d");
          pc.drawImage(el, 0, 0, 24, 24);
          blank = !pc.getImageData(0, 0, 24, 24).data.some((v, i) => i % 4 === 3 && v > 0);
          if (!blank) {
            still = el.toDataURL("image/png");
            if (still.length > 2_000_000 || still.length < 200) still = "";
          }
        } catch {}
        const gl = blank || /\bgl\b|webgl|three|scene|3d/i.test([...el.attributes].map((a) => a.name + " " + a.value).join(" ") + " " + [...(el.closest("[data-gl-scene], [class*=gl i], [class*=three i], [class*=scene i]")?.attributes || [])].map((a) => a.name).join(" "));
        const cr = el.getBoundingClientRect();
        node.tag = "div";
        node.a = { "data-media": gl ? "webgl canvas" : "canvas" };
        mediaRaw.push({ el, kind: "canvas", url: "", still, webgl: gl, x: Math.round(cr.left - rootRect.left), y: Math.round(cr.top - rootRect.top), w: node.box[0], h: node.box[1], node });
        warnings.push(
          gl
            ? `A WebGL/3D canvas (${node.box[0]}×${node.box[1]}) draws this area (three.js or similar): it isn't empty. Its still frame is in the asset pack (cut from the screenshot); rebuild it with your own 3D scene, a video or that image. The 3D files the page loaded are listed under Images and media.`
            : `A canvas (${node.box[0]}×${node.box[1]}) is drawn by script (Rive, a chart…) and can't be rebuilt from the DOM: ${still ? "a still frame is in the asset pack" : "use the screenshot"}, or replace it with your own image, video or canvas code.`,
        );
        return node;
      }
      if (tag === "iframe" && !safeDoc(el)) {
        const url = el.src || "";
        node.tag = "div";
        node.a = { "data-media": "embed", ...(url ? { "data-src": url } : {}) };
        mediaRaw.push({ el, kind: "embed", url, w: node.box[0], h: node.box[1], node });
        return node;
      }
      if (tag === "canvas" || tag === "video" || (tag === "iframe" && !safeDoc(el))) {
        warnings.push(`A <${tag}> (${node.box[0]}×${node.box[1]}) can't be rebuilt from the DOM; it is a placeholder. Use the screenshot for it.`);
        node.tag = "div";
        node.a = { ...(node.a || {}), "data-placeholder": tag };
        return node;
      }

      if (cfg.pseudo) {
        if (cs.display === "list-item" && cs.listStyleType !== "none") {
          const { color } = getComputedStyle(el, "::marker");
          if (color && color !== cs.color) styleSets.push({ node, style: { color: normColor(color) }, pseudo: "::marker" });
        }
        for (const pseudo of ["::before", "::after"]) {
          const ps = getComputedStyle(el, pseudo);
          const content = ps.content;
          if (!content || content === "none" || content === "normal") continue;
          const st = readStyle(el, ps, cs, false, pseudo);
          const blank = /^"\s*"$/.test(content);
          if (blank && Object.keys(st).every((k) => /^(content|display|box-sizing|grid-(column|row|area))$/.test(k))) continue; // clearfix
          // Letter-roll effects repeat each letter in ::before; attr() lets every letter share one class.
          const own = el.textContent.trim();
          if (own && own.length <= 40 && content === JSON.stringify(own)) {
            st.content = "attr(data-text)";
            node.a = { ...(node.a || {}), "data-text": own };
          }
          if (Object.keys(st).length) styleSets.push({ node, style: st, pseudo });
        }
      }

      const preserve = /^(pre|pre-wrap|pre-line|break-spaces)$/.test(cs.whiteSpace);
      if (preserve) node.pre = true;
      const children = [];
      let lastInline = false;
      const kids = tag === "iframe" ? [safeDoc(el).body] : childNodesOf(el);
      for (const child of kids) {
        if (child.nodeType === 3) {
          let text = child.textContent;
          // Code blocks and other whitespace-preserving text keep every space and newline exactly.
          if (preserve) {
            if (text) children.push(text.length > cfg.textMax ? text.slice(0, cfg.textMax) + "…" : text);
            continue;
          }
          text = text.replace(/\s+/g, " ");
          if (!text.trim()) {
            const flow = !/flex|grid/.test(cs.display);
            if (flow && text === " " && children.length && lastInline) children.push(" ");
            continue;
          }
          lastInline = true;
          if (text.length > cfg.textMax) text = text.slice(0, cfg.textMax) + "…";
          children.push(text);
        } else if (child.nodeType === 1) {
          const n = walk(child, cs, false);
          if (n) {
            children.push(n);
            lastInline = getComputedStyle(child).display.startsWith("inline");
          }
        }
      }
      // trim stray spaces at the edges
      if (!preserve) {
        while (children[0] === " ") children.shift();
        while (children[children.length - 1] === " ") children.pop();
      }
      if (children.length) node.children = children;
      if (tag === "iframe") node.tag = "div";
      return node;
    }

    function safeDoc(iframe) {
      try {
        return iframe.contentDocument?.body ? iframe.contentDocument : null;
      } catch {
        return null;
      }
    }

    // Icon sprites in files of their own (<use href="/sprite.svg#icon">) don't load anywhere but on this site.
    const sprites = new Map();
    const files = new Set([...root.querySelectorAll("use")].map((u) => (u.getAttribute("href") || u.getAttribute("xlink:href") || "").split("#")).filter(([f, id]) => f && id).map(([f]) => new URL(f, document.baseURI).href));
    await Promise.all(
      [...files].slice(0, 12).map(async (url) => {
        if (!spriteCache.has(url)) spriteCache.set(url, fetch(url).then((x) => (x.ok ? x.text() : "")).catch(() => "").then(async (t) => t || (ask && (await ask({ type: "kz:fetch-text", url }).catch(() => null))?.text) || ""));
        const text = await spriteCache.get(url);
        if (text) sprites.set(url, new DOMParser().parseFromString(text, "image/svg+xml"));
        else warnings.push(`An icon file couldn't be read (${url}), so its icons are missing here. Take them from the screenshot.`);
      }),
    );

    const tree = walk(root, root.parentElement ? getComputedStyle(root.parentElement) : null, true);
    if (!tree) throw new Error("This element is hidden or empty.");
    if (truncated) warnings.push(`Only the first ${MAX_NODES} elements were captured. Select a smaller part for a complete capture.`);

    // ---------- hover / focus / active rules ----------
    const states = [];
    const keyframes = [];
    const fontFaces = [];
    const startingStyles = [];
    if (cfg.states) {
      const sheets = await collectSheets(ask, warnings);
      const usedAnimations = new Set();
      const animEl = new Map();
      const allKeyframes = new Map(); // name → CSSKeyframesRule
      const elOfNode = new Map(elements.map(([el, node]) => [node, el]));
      const registerAnim = (animVal, el) => {
        for (const name of extractAnimNames(animVal)) {
          usedAnimations.add(name);
          if (el && !animEl.has(name)) animEl.set(name, el);
        }
      };
      for (const { style, node } of styleSets) {
        if (style.animation) registerAnim(style.animation, elOfNode.get(node));
      }
      for (const [name, el] of svgAnimNames) {
        usedAnimations.add(name);
        if (!animEl.has(name)) animEl.set(name, el);
      }
      // var(--x) inside @keyframes reads the animated element's value; leave it as is if there is none.
      const resolveKeyframeVars = (text, el) => {
        if (!el) return text;
        const cs = getComputedStyle(el);
        return text.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (m, name, fb) => cs.getPropertyValue(name).trim() || (fb || "").trim() || m);
      };
      const seen = new Set();
      let checks = 0;
      // Rule text keeps the author's rem; the rebuild's 1rem is 16px, so write the page's size out.
      const rootFs = px(getComputedStyle(document.documentElement).fontSize) || 16;
      const cleanVal = (v) =>
        v
          .replace(/\/\*.*?\*\//g, "")
          .replace(/(^|[^\w.-])(-?\d*\.?\d+)rem\b/g, (m, pre, n) => (rootFs === 16 ? m : `${pre}${Math.round(n * rootFs * 1000) / 1000}px`))
          .trim();
      const elList = elements.map(([el]) => el);
      const TRIGGER_ANIM_RE = /(?:\[(?:data-(?:state|open|closed|enter|leave|visible|active|expanded|mounted|side|motion)|aria-(?:expanded|selected|current|hidden)|open)[^\]]*\]|\.(?:open|is-open|active|is-active|visible|is-visible|show|shown|in-view|inview|animate|animated|entering|entered|leaving|revealed|aos-animate)\b)/gi;
      const onTriggerAnim = (selector, decls) => {
        const anim = decls.getPropertyValue("animation") || decls.getPropertyValue("animation-name");
        if (!anim || /^none\b/.test(anim.trim())) return;
        const names = extractAnimNames(anim);
        if (!names.length) return;
        for (const part of splitSelectors(selector)) {
          if (STATE_RE.test(part) || !TRIGGER_ANIM_RE.test(part)) continue;
          TRIGGER_ANIM_RE.lastIndex = 0;
          const base = part.replace(TRIGGER_ANIM_RE, "").replace(/\s{2,}/g, " ").trim();
          if (!base || base === "*") continue;
          for (const el of elList) {
            let ok = false;
            try { ok = el.matches(base); } catch { break; }
            if (!ok) continue;
            for (const name of names) {
              usedAnimations.add(name);
              if (!animEl.has(name)) animEl.set(name, el);
            }
            break;
          }
        }
      };
      const onStartingStyle = (selector, decls) => {
        if (startingStyles.length >= 24) return;
        for (const el of elList) {
          let ok = false;
          try { ok = el.matches(selector); } catch { break; }
          if (!ok) continue;
          const st = {};
          for (let i = 0; i < decls.length; i++) {
            const p = decls[i];
            if (p.startsWith("--")) continue;
            const v = cleanVal(resolveVars(decls.getPropertyValue(p), el));
            if (v && v !== "initial") st[p] = normColorsIn(v);
          }
          if (Object.keys(st).length) startingStyles.push({ el, style: st });
        }
      };
      const onRule = (selector, decls) => {
        onTriggerAnim(selector, decls);
        if (!STATE_RE.test(selector) || checks > 400000) return;
        for (const part of splitSelectors(selector)) {
          if (!STATE_RE.test(part)) continue;
          const compounds = splitCompounds(part);
          const idx = compounds.findIndex((c) => STATE_RE.test(c.text));
          if (idx === -1) continue;
          const state = compounds[idx].text.match(STATE_RE)[1];
          const focusOnly = state === "focus" || state === "focus-visible";
          const bare = compounds[idx].text.replace(new RegExp(STATE_RE.source, "g"), "").trim();
          if (compounds.length === 1 && (bare === "" || bare === "*")) {
            // A site-wide rule such as :focus-visible { … } — record it once, not per element.
            const style = {};
            for (let i = 0; i < decls.length; i++) {
              const p = decls[i];
              if (p.startsWith("--")) continue;
              const v = cleanVal(resolveVars(decls.getPropertyValue(p), root));
              if (v && v !== "initial") style[p] = normColorsIn(v);
            }
            const entry = { node: "*", state, style };
            const key = JSON.stringify(entry);
            if (Object.keys(style).length && !seen.has(key)) {
              seen.add(key);
              states.push(entry);
            }
            continue;
          }
          // Chrome serializes "a *:hover" as "a :hover", so a compound left empty without its state means "any element".
          const bareOf = (c) => c.comb + (c.text.replace(new RegExp(STATE_RE.source, "g"), "").trim() || "*");
          const base = compounds.map(bareOf).join("").trim() || "*";
          const ownerSel = compounds.slice(0, idx + 1).map(bareOf).join("").trim() || "*";
          for (const el of elList) {
            checks++;
            let matches = false;
            try {
              matches = el.matches(base);
            } catch {
              return;
            }
            if (!matches) continue;
            let owner = el;
            if (idx < compounds.length - 1) {
              try {
                owner = el.parentElement?.closest(ownerSel);
              } catch {
                owner = null;
              }
              if (!owner || !root.contains(owner)) continue;
            }
            if (focusOnly && !owner.matches(FOCUSABLE)) continue;
            const style = {};
            for (let i = 0; i < decls.length; i++) {
              const p = decls[i];
              if (p.startsWith("--")) continue;
              const v = cleanVal(resolveVars(decls.getPropertyValue(p), el));
              if (v && v !== "initial") style[p] = normColorsIn(v);
            }
            if (!Object.keys(style).length) continue;
            if (style.animation) registerAnim(style.animation, el);
            if (style["animation-name"]) registerAnim(style["animation-name"], el);
            const entry = owner === el ? { node: idOf(el), state, style } : { node: idOf(owner), state, target: idOf(el), style };
            const key = JSON.stringify(entry);
            if (seen.has(key)) continue;
            seen.add(key);
            states.push(entry);
          }
        }
      };
      const onKeyframes = (rule) => {
        if (rule.name) allKeyframes.set(rule.name, rule);
      };
      const onFontFace = (rule, base) => {
        const fam = rule.style.getPropertyValue("font-family").replace(/["']/g, "").trim().toLowerCase();
        if (!usedFamilies().has(fam) || fontFaces.length > 20) return;
        fontFaces.push(rule.cssText.replace(/url\((["']?)([^"')]+)\1\)/g, (_, q, u) => {
          try {
            return `url("${new URL(u, base).href}")`;
          } catch {
            return `url("${u}")`;
          }
        }));
      };
      let familiesCache = null;
      const usedFamilies = () => {
        if (!familiesCache) {
          familiesCache = new Set();
          for (const { style } of styleSets)
            if (style["font-family"]) style["font-family"].split(",").forEach((f) => familiesCache.add(f.replace(/["']/g, "").trim().toLowerCase()));
          familiesCache.add(getComputedStyle(root).fontFamily.split(",")[0].replace(/["']/g, "").trim().toLowerCase());
        }
        return familiesCache;
      };
      // Fluid sizing: the source expressions (clamp(), vw, min()/max()…) behind the px we read, so a rebuild scales
      // with the window instead of freezing the captured width. Later rules win (source order).
      const FLUID_RE = /clamp\(|min\(|max\(|calc\(|\d(?:vw|vh|vmin|vmax|svh|dvh|lvh|svw|dvw|lvw|cqi|cqw|cqh)\b/;
      const FLUID_PROPS = new Set(["font-size", "line-height", "letter-spacing", "padding-top", "padding-right", "padding-bottom", "padding-left", "margin-top", "margin-right", "margin-bottom", "margin-left", "gap", "row-gap", "column-gap", "width", "max-width", "min-width", "height", "min-height", "max-height", "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius", "top", "right", "bottom", "left"]);
      const rootEl = document.documentElement;
      let fluidChecks = 0;
      const onFluid = (selector, decls) => {
        if (STATE_RE.test(selector) || fluidChecks > 300000) return;
        let props = null;
        for (let i = 0; i < decls.length; i++) {
          const p = decls[i];
          if (!FLUID_PROPS.has(p)) continue;
          const v = decls.getPropertyValue(p);
          if (FLUID_RE.test(v) || v.includes("var(")) (props ||= []).push([p, v]);
        }
        if (!props) return;
        for (const el of [rootEl, ...elList]) {
          fluidChecks++;
          let ok = false;
          try {
            ok = el.matches(selector);
          } catch {
            return;
          }
          if (!ok) continue;
          for (const [p, v] of props) {
            if (el === rootEl && p !== "font-size") continue;
            const expr = resolveVars(v, el).replace(/\s+/g, " ").trim();
            if (!FLUID_RE.test(expr)) continue;
            if (!fluid.has(el)) fluid.set(el, {});
            fluid.get(el)[p] = expr;
          }
        }
      };
      // Responsive breakpoint rules: inspect non-matching width breakpoints & prefers-reduced-motion so
      // clones know how layouts and animations adapt across mobile/tablet/reduced-motion without a second pass.
      const RESP_PROPS = new Set([
        "display", "grid-template-columns", "grid-template-rows", "flex-direction", "flex-wrap", "justify-content", "align-items",
        "gap", "row-gap", "column-gap", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
        "margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "font-size", "line-height",
        "width", "max-width", "min-width", "height", "min-height", "position", "top", "right", "bottom", "left",
        "animation", "animation-name", "animation-duration", "animation-timing-function", "animation-play-state",
        "transition", "transition-property", "transition-duration", "transition-timing-function",
        "transform", "opacity", "overflow", "visibility",
      ]);
      const RESP_SHORTHANDS = [
        ["transition", ["transition-property", "transition-duration", "transition-timing-function"]],
        ["animation", ["animation-name", "animation-duration", "animation-timing-function", "animation-play-state"]],
        ["gap", ["row-gap", "column-gap"]],
        ["padding", ["padding-top", "padding-right", "padding-bottom", "padding-left"]],
        ["margin", ["margin-top", "margin-right", "margin-bottom", "margin-left"]],
      ];
      let respChecks = 0;
      const onMediaRule = (mediaText, innerRules) => {
        if (respChecks > 180000 || responsiveRaw.size >= 8) return;
        const normMedia = mediaText.replace(/\s+/g, " ").trim();
        if (!/(?:max-width|min-width|prefers-reduced-motion)/i.test(normMedia) || /\bprint\b/i.test(normMedia)) return;
        const collectInner = (rlist, parentSel) => {
          for (const r of rlist) {
            try {
              if (r instanceof CSSStyleRule) {
                const sel = parentSel ? nest(r.selectorText, parentSel) : r.selectorText;
                if (r.style.length && !STATE_RE.test(sel) && respChecks <= 180000) {
                  let props = null;
                  const covered = new Set();
                  for (const [sh, longs] of RESP_SHORTHANDS) {
                    const sv = r.style.getPropertyValue(sh).trim();
                    if (sv) {
                      (props ||= []).push([sh, sv]);
                      covered.add(sh);
                      longs.forEach((l) => covered.add(l));
                    }
                  }
                  for (let i = 0; i < r.style.length; i++) {
                    const p = r.style[i];
                    if (covered.has(p) || !RESP_PROPS.has(p)) continue;
                    const v = r.style.getPropertyValue(p).trim();
                    if (v) (props ||= []).push([p, v]);
                  }
                  if (props) {
                    for (const el of elList) {
                      respChecks++;
                      let ok = false;
                      try { ok = el.matches(sel); } catch { break; }
                      if (!ok) continue;
                      if (!responsiveRaw.has(normMedia)) responsiveRaw.set(normMedia, new Map());
                      const byEl = responsiveRaw.get(normMedia);
                      if (!byEl.has(el)) byEl.set(el, {});
                      const st = byEl.get(el);
                      for (const [p, v] of props) {
                        const val = normColorsIn(cleanVal(resolveVars(v, el)));
                        if (val && val !== "initial") st[p] = val;
                      }
                    }
                  }
                }
                if (r.cssRules?.length) collectInner(r.cssRules, sel);
              } else if (r.cssRules && !(r instanceof CSSMediaRule)) {
                collectInner(r.cssRules, parentSel);
              }
            } catch {}
          }
        };
        collectInner(innerRules, "");
      };
      for (const { rules, base } of sheets)
        walkRules(
          rules,
          "",
          (sel, d) => {
            onRule(sel, d);
            onFluid(sel, d);
          },
          onKeyframes,
          (r) => onFontFace(r, base),
          onStartingStyle,
          onMediaRule,
        );
      // Resolve every referenced @keyframes rule (resting, SVG shapes, :hover/:focus states, and reveal triggers).
      for (const name of usedAnimations) {
        const rule = allKeyframes.get(name);
        if (rule) keyframes.push(normColorsIn(cleanVal(resolveKeyframeVars(rule.cssText, animEl.get(name)))));
      }
      for (const el of elList) {
        if (!el.style?.length) continue;
        for (const p of FLUID_PROPS) {
          const v = el.style.getPropertyValue(p);
          if (v && FLUID_RE.test(resolveVars(v, el))) {
            if (!fluid.has(el)) fluid.set(el, {});
            fluid.get(el)[p] = resolveVars(v, el);
          }
        }
      }
    }

    // One rule per element and state: later rules override earlier ones (source order), and
    // declarations that match the element's resting style are dropped, since they change nothing.
    {
      const elOf = new Map([...ids].map(([el, id]) => [id, el]));
      const merged = new Map();
      for (const st of states) {
        const key = `${st.node}|${st.state}|${st.target || ""}`;
        if (!merged.has(key)) merged.set(key, { ...st, style: {} });
        Object.assign(merged.get(key).style, st.style);
      }
      const same = (a, b) => normColorsIn(a.replace(/\btransparent\b/g, "rgba(0, 0, 0, 0)")) === normColorsIn(b.replace(/\btransparent\b/g, "rgba(0, 0, 0, 0)"));
      states.length = 0;
      for (const st of merged.values()) {
        denoise(st.style, true);
        const el = elOf.get(st.target || st.node);
        if (el) {
          const cs = getComputedStyle(el);
          for (const [p, v] of Object.entries(st.style)) {
            // The browser draws its own focus ring, so "outline: none" on focus matters even when the resting outline is none.
            if (st.state.startsWith("focus") && p.startsWith("outline")) continue;
            const rest = cs.getPropertyValue(p);
            if (rest && same(v, rest)) delete st.style[p];
          }
        }
        if (Object.keys(st.style).length) states.push(st);
      }
    }

    // node ids may have been assigned after the node object was created
    for (const [el, node] of elements) if (ids.has(el)) node.id = ids.get(el);

    // ---------- tokens ----------
    const compressed = styleSets.map((s) => ({ ...s, style: compress(s.style) }));
    const borderBoxCount = compressed.filter((s) => s.style["box-sizing"] === "border-box").length;
    const boxSizing = borderBoxCount >= compressed.length * 0.6 ? "border-box" : undefined;
    if (boxSizing) {
      for (const { style } of compressed) {
        if (style["box-sizing"] === "border-box") delete style["box-sizing"];
        else if (!style["box-sizing"] && (style.width || style.height) && Object.keys(style).some((p) => p.startsWith("padding") || p.startsWith("border") && p.endsWith("width") || p === "border" || /^border-(top|right|bottom|left)$/.test(p)))
          style["box-sizing"] = "content-box";
      }
    }
    // Split text staggers each letter by a delay; with the delay on the element itself, all letters share one class.
    const roundTime = (t) => `${Math.round((t.endsWith("ms") ? parseFloat(t) / 1000 : parseFloat(t)) * 1000) / 1000}s`;
    for (const s of compressed) {
      if (s.pseudo) continue;
      for (const [prop, delayProp] of [["transition", "transition-delay"], ["animation", "animation-delay"]]) {
        const v = s.style[prop];
        if (!v || splitTop(v).length !== 1) continue;
        const toks = v.split(/\s+(?![^(]*\))/);
        const times = toks.map((t, i) => [t, i]).filter(([t]) => /^-?[\d.]+m?s$/.test(t));
        if (times.length < 2 || !parseFloat(times[1][0])) continue;
        toks.splice(times[1][1], 1);
        s.style[prop] = toks.join(" ");
        s.node.st = { ...(s.node.st || {}), [delayProp]: roundTime(times[1][0]) };
      }
    }
    // Sites often put one transition on every element (`* { transition: … }`); say it once.
    let baseTransition;
    {
      const bases = compressed.filter((s) => !s.pseudo);
      const count = new Map();
      for (const { style } of bases) if (style.transition) count.set(style.transition, (count.get(style.transition) || 0) + 1);
      const [t, n] = [...count].sort((a, b) => b[1] - a[1])[0] || [];
      if (t && n >= 8 && n >= bases.length * 0.5) {
        baseTransition = t;
        for (const { style } of bases) if (style.transition === t) delete style.transition;
      }
    }
    const allStyles = compressed.map((s) => s.style).concat(states.map((s) => s.style));
    const colorCount = new Map();
    const fontCount = new Map();
    const radiusCount = new Map();
    const shadowCount = new Map();
    const spacingCount = new Map();
    const colorRoleCount = new Map();
    for (const st of allStyles) {
      for (const [p, v] of Object.entries(st)) {
        if (p === "font-family") fontCount.set(v, (fontCount.get(v) || 0) + 1);
        else if (p === "border-radius" && !v.includes(" ")) radiusCount.set(v, (radiusCount.get(v) || 0) + 1);
        else if (p === "box-shadow") shadowCount.set(v, (shadowCount.get(v) || 0) + 1);
        if (/^(padding|margin|gap|row-gap|column-gap)$/.test(p))
          for (const n of v.split(" ")) if (/px$/.test(n) && px(n) > 0) spacingCount.set(px(n), (spacingCount.get(px(n)) || 0) + 1);
        for (const c of v.match(COLOR_RE) || []) {
          colorCount.set(c, (colorCount.get(c) || 0) + 1);
          const role = /^(color|-webkit-text-fill-color|text-decoration-color|caret-color)$/.test(p) ? "text"
            : p.startsWith("background") ? "background"
            : /^(border|outline)/.test(p) ? "border"
            : /shadow/.test(p) ? "shadow"
            : /^(fill|stroke)$/.test(p) ? "icon"
            : /^mask/.test(p) ? null
            : "other";
          if (!role) continue;
          if (!colorRoleCount.has(c)) colorRoleCount.set(c, new Map());
          const m = colorRoleCount.get(c);
          m.set(role, (m.get(role) || 0) + 1);
        }
      }
    }
    const colorRoles = {};
    for (const [c, m] of colorRoleCount)
      colorRoles[c] = [...m].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([r]) => r).join(", ");
    const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map((e) => e[0]);
    const colors = {};
    const colorVar = new Map();
    top(colorCount, 32).forEach((c, i) => {
      colors[`c${i + 1}`] = c;
      colorVar.set(c, `var(--c${i + 1})`);
    });
    const linkHrefs = [...document.querySelectorAll('link[rel="stylesheet"][href*="fonts.googleapis.com"]')].map((l) => l.href);
    const importHrefs = [];
    const fonts = {};
    const fontVar = new Map();
    top(fontCount, 8).forEach((f, i) => {
      const first = cleanFamily(f.split(",")[0]);
      const g = first.replace(/ /g, "+");
      const googleFont = linkHrefs.concat(importHrefs).some((h) => h.includes(`family=${g}`)) || /^(Inter|Roboto|Open Sans|Lato|Montserrat|Poppins|Source Sans 3|Nunito|Raleway|Work Sans|DM Sans|Manrope|Plus Jakarta Sans|Space Grotesk|IBM Plex Sans|IBM Plex Mono|JetBrains Mono|Fira Code|Playfair Display|Merriweather|Lora|Rubik|Outfit|Figtree|Geist|Geist Mono|Sora|Urbanist|Lexend|Noto Sans|Noto Serif|Instrument Sans|Instrument Serif|Libre Franklin|Archivo|Barlow|Karla|Mulish|Quicksand|Josefin Sans|Oswald|Bebas Neue|PT Sans|PT Serif|Ubuntu|Cabin|Hind|Heebo|Assistant|Kanit|Prompt|Sarabun)$/i.test(first);
      fonts[`f${i + 1}`] = { family: f, googleFont, name: first };
      fontVar.set(f, `var(--f${i + 1})`);
    });
    // Self-hosted fonts (next/font/google, Fontsource…) are often still Google Fonts: ask the Google Fonts API.
    for (const tok of Object.values(fonts)) if (!tok.googleFont) tok.googleFont = await isGoogleFont(tok.name, ask);
    const radii = {};
    const radiusVar = new Map();
    top(radiusCount, 8).forEach((r, i) => {
      radii[`r${i + 1}`] = r;
      radiusVar.set(r, `var(--r${i + 1})`);
    });
    const shadows = {};
    const shadowVar = new Map();
    top(shadowCount, 8).forEach((s, i) => {
      shadows[`sh${i + 1}`] = s;
      shadowVar.set(s, `var(--sh${i + 1})`);
    });
    const tokenize = (st) => {
      const out = {};
      for (const [p, v] of Object.entries(st)) {
        if (p === "font-family" && fontVar.has(v)) out[p] = fontVar.get(v);
        else if (p === "border-radius" && radiusVar.has(v)) out[p] = radiusVar.get(v);
        else if (p === "box-shadow" && shadowVar.has(v)) out[p] = shadowVar.get(v);
        else out[p] = inColors(v, (c) => colorVar.get(c) || c);
      }
      return out;
    };

    // Icon sets (e.g. FontAwesome mask-image) and card thumbnails often share the exact same style except one URL:
    // keep the URL on the element's inline style so all of them share one CSS class.
    {
      const pseudoNodes = new Set(compressed.filter((s) => s.pseudo).map((s) => s.node));
      const SINGLE_URL = /^url\((?:"[^"]*"|'[^']*'|[^)]*)\)$/;
      for (const prop of ["mask-image", "background-image"]) {
        const groups = new Map();
        for (const s of compressed) {
          if (s.pseudo || pseudoNodes.has(s.node)) continue;
          const v = s.style[prop];
          if (!v || !SINGLE_URL.test(v)) continue;
          const rest = Object.entries(s.style).filter(([k]) => k !== prop && k !== `-webkit-${prop}`).sort();
          if (!rest.length) continue;
          const key = JSON.stringify(rest);
          if (!groups.has(key)) groups.set(key, { items: [], urls: new Set() });
          const g = groups.get(key);
          g.items.push(s);
          g.urls.add(v);
        }
        for (const g of groups.values()) {
          if (g.urls.size < 2) continue;
          for (const s of g.items) {
            const v = s.style[prop];
            s.node.st = { ...(s.node.st || {}), [prop]: v };
            delete s.style[prop];
            delete s.style[`-webkit-${prop}`];
          }
        }
      }
    }

    // ---------- dedupe into classes ----------
    const styles = {};
    const classOf = new Map();
    let cls = 0;
    const classFor = (style) => {
      const key = JSON.stringify(Object.entries(style).sort());
      if (!classOf.has(key)) {
        const name = `s${++cls}`;
        classOf.set(key, name);
        styles[name] = style;
      }
      return classOf.get(key);
    };
    // A pseudo rule hangs off its node's class, so nodes with ::before/::after get classes keyed by
    // the base style plus the pseudo styles: identical ones (e.g. ten list rows) still share one class.
    const pseudoOf = new Map();
    for (const s of compressed) {
      if (!s.pseudo) continue;
      if (!pseudoOf.has(s.node)) pseudoOf.set(s.node, {});
      pseudoOf.get(s.node)[s.pseudo] = tokenize(s.style);
    }
    const withPseudo = new Map();
    for (const s of compressed) {
      if (s.pseudo) continue;
      const style = tokenize(s.style);
      const ps = pseudoOf.get(s.node);
      if (!ps) {
        if (Object.keys(style).length) s.node.s = classFor(style);
        continue;
      }
      const key = JSON.stringify([Object.entries(style).sort(), Object.entries(ps).sort().map(([k, v]) => [k, Object.entries(v).sort()])]);
      if (!withPseudo.has(key)) {
        const name = `s${++cls}`;
        withPseudo.set(key, name);
        styles[name] = style;
        for (const [pseudo, pst] of Object.entries(ps)) styles[`${name}${pseudo}`] = pst;
      }
      s.node.s = withPseudo.get(key);
    }
    for (const st of states) st.style = tokenize(st.style);

    // Collapse per-element state selectors (n1..n100) onto their style class (.sK:hover) when every element
    // with that class shares the exact same state rule, or onto a shared state class (.hK:hover) when several
    // elements share identical direct state rules.
    collapseStates(elements, states, ids);

    // ---------- motion ----------
    const motion = [];
    if (cfg.states) {
      let k = 0;
      const kebab = (p) => p.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
      const waapiToMotion = (node, a) => {
        const eff = a.effect;
        if (!eff?.getKeyframes) return null;
        const frames = eff.getKeyframes();
        if (!frames.length) return null;
        const t = eff.getTiming();
        const name = `uk-motion-${++k}`;
        const steps = frames
          .map((f) => {
            const pct = Math.round((f.offset ?? f.computedOffset ?? 0) * 100);
            const decls = Object.entries(f)
              .filter(([p]) => !["offset", "computedOffset", "easing", "composite"].includes(p))
              .map(([p, v]) => `${kebab(p)}: ${p === "transform" ? readableMatrix(String(v)) : normColorsIn(String(v))}`)
              .join("; ");
            return `  ${pct}% { ${decls}${f.easing && f.easing !== "linear" ? `; animation-timing-function: ${f.easing}` : ""} }`;
          })
          .join("\n");
        const duration = typeof t.duration === "number" ? `${Math.round(t.duration)}ms` : "1s";
        const iterations = t.iterations === Infinity ? "infinite" : t.iterations;
        return {
          node,
          source: "web-animations",
          keyframes: `@keyframes ${name} {\n${steps}\n}`,
          animation: `${name} ${duration} ${t.easing} ${Math.round(t.delay || 0)}ms ${iterations} ${t.direction} ${t.fill}`,
        };
      };
      for (const [el] of elements) {
        for (const a of el.getAnimations?.() ?? []) {
          // CSS transitions are in the styles and CSS animations' keyframes come from the stylesheets.
          if (typeof CSSTransition !== "undefined" && a instanceof CSSTransition) continue;
          if (typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) continue;
          if (motion.length >= 32) continue;
          const m = waapiToMotion(idOf(el), a);
          if (m) motion.push(m);
        }
      }
      for (const { cls, anim } of svgWaapiAnims) {
        if (motion.length >= 36) break;
        const m = waapiToMotion(cls, anim);
        if (m) motion.push(m);
      }
      for (const { el, style } of startingStyles) {
        const decls = Object.entries(style).map(([p, v]) => `${p}: ${v}`).join("; ");
        motion.push({ node: idOf(el), source: "scroll", note: `CSS @starting-style entry state (animate from these values on mount/open): ${decls}` });
      }
      // Picks and scans record script and hover motion in a separate pass afterwards (recordMotion + addMotion),
      // so the capture itself stays fast.
      const sampled = opts.deferMotion ? [] : await sampleScriptMotion(elements.map(([el]) => el), 1100);
      // Elements GSAP drives are described by their tweens below; sampling them again only adds noise.
      const gsapEls = new Set(elements.map(([el]) => el).filter((el) => el.hasAttribute("data-kz-tw")));
      for (const m of sampled) {
        if (gsapEls.has(m.el)) continue;
        const entry = { node: idOf(m.el), source: "script", note: m.note };
        if (m.keyframes && m.animation) {
          const name = `uk-motion-${++k}`;
          entry.keyframes = m.keyframes.replace(/__NAME__/g, name);
          entry.animation = m.animation.replace(/__NAME__/g, name);
        }
        motion.push(entry);
      }

      if (pageMotion && !pageMotion.error) {
        const nodesFor = (attr, id) =>
          elements.filter(([el]) => (el.getAttribute(attr) || "").split(" ").includes(id)).map(([el]) => idOf(el));
        const obj = (o) =>
          `{ ${Object.entries(o)
            .map(([k, v]) => `${k}: ${typeof v === "string" ? JSON.stringify(v) : Array.isArray(v) ? JSON.stringify(v) : v && typeof v === "object" ? obj(v) : v}`)
            .join(", ")} }`;
        const trig = (s) =>
          s
            ? `; ScrollTrigger start "${s.start}", end "${s.end}"${s.scrub !== false ? `, scrub ${s.scrub === true ? "true" : s.scrub}` : ""}${s.pin ? ", pinned" : ""}${s.toggleActions ? `, toggleActions "${s.toggleActions}"` : ""}${s.toggleClass ? `, toggles class "${s.toggleClass}"` : ""}${s.snap ? ", snaps" : ""}`
            : "";
        for (const t of pageMotion.tweens || []) {
          const nodes = nodesFor("data-kz-tw", t.id);
          if (!nodes.length) continue;
          const call = t.kind === "fromTo" ? `gsap.fromTo(${obj(t.from || {})}, ${obj(t.props)})` : `gsap.${t.kind}(${obj(t.props)})`;
          const bits = [
            call,
            `${t.duration}s`,
            t.ease,
            t.delay ? `delay ${t.delay}s` : "",
            t.stagger !== undefined ? `stagger ${typeof t.stagger === "object" ? obj(t.stagger) : t.stagger + "s"}` : "",
            t.repeat ? `repeat ${t.repeat}${t.yoyo ? " yoyo" : ""}` : "",
            t.timeline ? `in timeline ${t.timeline} at ${t.at}s` : "",
          ].filter(Boolean);
          motion.push({ node: nodes[0], nodes, source: "gsap", note: `${bits.join(" · ")}${trig(t.scroll)}` });
        }
        for (const s of pageMotion.triggers || []) {
          const nodes = nodesFor("data-kz-st", s.id);
          if (nodes.length) motion.push({ node: nodes[0], nodes, source: "gsap", note: `ScrollTrigger without a tween${trig(s)}` });
        }
        // Framer Motion / Motion props read directly from React fiber (initial, animate, whileInView, whileHover, transition…).
        const fmGroups = new Map();
        for (const fm of pageMotion.framer || []) {
          const nodes = nodesFor("data-kz-fm", fm.id);
          if (!nodes.length) continue;
          const props = ["initial", "animate", "whileInView", "whileHover", "whileTap", "whileFocus", "exit", "transition", "viewport", "layout", "motionValues"]
            .filter((p) => fm.props[p] !== undefined)
            .map((p) => `${p}=${typeof fm.props[p] === "object" ? obj(fm.props[p]) : JSON.stringify(fm.props[p])}`);
          if (!props.length) continue;
          const note = props.join(" · ");
          if (!fmGroups.has(note)) fmGroups.set(note, []);
          fmGroups.get(note).push(...nodes);
        }
        for (const [note, nodes] of [...fmGroups].slice(0, 40)) {
          const uniq = [...new Set(nodes)];
          motion.push({ node: uniq[0], nodes: uniq, source: "framer", note });
        }
        // Page-load entrance animations recorded from t = 0 by scene-hook.js (before capture ran).
        for (const en of pageMotion.entrance || []) {
          const nodes = nodesFor("data-kz-en", en.id);
          if (!nodes.length) continue;
          if (en.kind === "waapi" && en.keyframes) {
            const tm = en.timing || {};
            const name = `uk-motion-${++k}`;
            let steps = "";
            if (Array.isArray(en.keyframes)) {
              steps = en.keyframes.map((f, idx) => {
                const pct = f.offset !== undefined ? Math.round(f.offset * 100) : Math.round((idx / Math.max(1, en.keyframes.length - 1)) * 100);
                const decls = Object.entries(f).filter(([p]) => p !== "offset" && p !== "easing").map(([p, v]) => `${kebab(p)}: ${p === "transform" ? readableMatrix(String(v)) : normColorsIn(String(v))}`).join("; ");
                return `  ${pct}% { ${decls} }`;
              }).join("\n");
            } else if (typeof en.keyframes === "object") {
              const keys = Object.keys(en.keyframes);
              const len = Math.max(2, ...keys.map((kp) => (Array.isArray(en.keyframes[kp]) ? en.keyframes[kp].length : 1)));
              steps = Array.from({ length: len }, (_, idx) => {
                const pct = Math.round((idx / (len - 1)) * 100);
                const decls = keys.map((kp) => {
                  const arr = Array.isArray(en.keyframes[kp]) ? en.keyframes[kp] : [en.keyframes[kp]];
                  const v = arr[Math.min(idx, arr.length - 1)];
                  return `${kebab(kp)}: ${kp === "transform" ? readableMatrix(String(v)) : normColorsIn(String(v))}`;
                }).join("; ");
                return `  ${pct}% { ${decls} }`;
              }).join("\n");
            }
            const dur = `${tm.duration || 300}ms`;
            const anim = `${name} ${dur} ${tm.easing || "ease"} ${tm.delay || 0}ms ${tm.iterations ?? 1} ${tm.direction || "normal"} ${tm.fill || "both"}`;
            motion.push({
              node: nodes[0],
              nodes,
              source: "entrance",
              keyframes: steps ? `@keyframes ${name} {\n${steps}\n}` : undefined,
              animation: steps ? anim : undefined,
              note: `page-load WAAPI entrance at +${en.at}ms (${dur} ${tm.easing || "ease"}${tm.delay ? `, delay ${tm.delay}ms` : ""})`,
            });
          } else if (en.kind === "css-animation") {
            motion.push({ node: nodes[0], nodes, source: "entrance", note: `page-load CSS animation "${en.name}" started at +${en.at}ms (${en.animation})` });
          } else if (en.kind === "css-transition") {
            motion.push({ node: nodes[0], nodes, source: "entrance", note: `page-load transition on ${en.property} at +${en.at}ms (${en.transition})` });
          }
        }
        // Bundled GSAP elements (detected via el._gsap when window.gsap isn't exposed globally).
        for (const gb of pageMotion.gsapBundled || []) {
          const nodes = nodesFor("data-kz-gb", gb.id);
          if (!nodes.length) continue;
          motion.push({ node: nodes[0], nodes, source: "gsap", note: `GSAP-driven element (bundled GSAP; current transform state ${obj(gb.cache)})` });
        }
        // Declarative scroll / parallax libraries (AOS, Locomotive Scroll, GSAP ScrollSmoother data-speed/data-lag).
        const attrGroups = new Map();
        for (const at of pageMotion.attrs || []) {
          const nodes = nodesFor("data-kz-at", at.id);
          if (!nodes.length) continue;
          if (!attrGroups.has(at.note)) attrGroups.set(at.note, []);
          attrGroups.get(at.note).push(...nodes);
        }
        for (const [note, nodes] of [...attrGroups].slice(0, 30)) {
          const uniq = [...new Set(nodes)];
          motion.push({ node: uniq[0], nodes: uniq, source: "scroll", note });
        }
      }
      if (opts.reveal) {
        // Elements that change the same way at the same moment share one line.
        const groups = new Map();
        for (const [el, r] of opts.reveal) {
          if (!nodeOf.has(el) || el.hasAttribute("data-kz-tw")) continue; // already listed from GSAP's own timeline
          const timing = [
            r.duration ? `${r.duration}ms` : "",
            r.easing || "",
            r.delay ? `delay ${r.delay}s` : "",
            r.scrubbed ? "scrubbed with scroll" : "",
          ].filter(Boolean).join(", ");
          const kind = r.scrubbed ? "animates with scroll" : "reveals when scrolled into view";
          const note = `${kind}${timing ? ` (${timing})` : ""}: ${r.changes.join("; ")}${r.mid ? ` (midpoint: ${r.mid})` : ""}`;
          if (!groups.has(note)) groups.set(note, { nodes: [], waapi: r.waapi || null });
          groups.get(note).nodes.push(idOf(el));
        }
        for (const [note, { nodes, waapi }] of [...groups].slice(0, 35)) {
          const entry = { node: nodes[0], nodes, source: "scroll", note };
          if (waapi?.keyframes && waapi?.animation) {
            const name = `uk-motion-${++k}`;
            entry.keyframes = waapi.keyframes.replace(/__NAME__/g, name);
            entry.animation = waapi.animation.replace(/__NAME__/g, name);
          }
          motion.push(entry);
        }
      }
      if (opts.scrubCurves) {
        const scrubGroups = new Map();
        for (const [el, stops] of opts.scrubCurves) {
          if (!nodeOf.has(el) || !stops?.length) continue;
          const curveStr = stops
            .map((st) => `${st.pct}% { ${Object.entries(st.values).map(([p, v]) => `${p}: ${v}`).join("; ")} }`)
            .join(" → ");
          if (!scrubGroups.has(curveStr)) scrubGroups.set(curveStr, []);
          scrubGroups.get(curveStr).push(idOf(el));
        }
        for (const [curveStr, nodes] of [...scrubGroups].slice(0, 20)) {
          motion.push({ node: nodes[0], nodes: [...new Set(nodes)], source: "scrub", note: `scroll-scrubbed curve: ${curveStr}` });
        }
      }
      if (opts.cssStarted)
        warnings.push(
          `${opts.cssStarted} of this part's CSS animations (the \`animation\` values above) start only when it scrolls into view: trigger them with \`whileInView\`, an IntersectionObserver or ScrollTrigger, not on page load.`,
        );
    }
    for (const el of document.querySelectorAll("[data-kz-tw], [data-kz-st], [data-kz-fm], [data-kz-gb], [data-kz-at], [data-kz-en], [data-kz-mv]")) {
      el.removeAttribute("data-kz-tw");
      el.removeAttribute("data-kz-st");
      el.removeAttribute("data-kz-fm");
      el.removeAttribute("data-kz-gb");
      el.removeAttribute("data-kz-at");
      el.removeAttribute("data-kz-en");
      el.removeAttribute("data-kz-mv");
    }

    // Every picture the part shows, for the prompt's image list (and next.config remotePatterns).
    const images = [];
    {
      const seenUrl = new Set();
      const add = (url, node, kind) => {
        if (!url || seenUrl.has(url) || /^(data|blob):/.test(url) || url.startsWith("(")) return;
        seenUrl.add(url);
        images.push({ url, w: node.box?.[0], h: node.box?.[1], alt: node.a?.alt || "", kind });
      };
      for (const [, node] of elements) {
        if (node.tag === "img") add(node.a?.src, node, "img");
        if (node.st)
          for (const v of Object.values(node.st))
            for (const m of String(v).matchAll(/url\(["']?([^"')]+)["']?\)/g)) add(m[1], node, "background");
      }
      for (const s of compressed)
        for (const v of Object.values(s.style))
          for (const m of String(v).matchAll(/url\(["']?([^"')]+)["']?\)/g)) add(m[1], s.node, s.pseudo ? `background (${s.pseudo})` : "background");
    }

    // ---------- asset names: one stable file name per picture or media item ----------
    // The AI keeps these names, so anyone can drop in replacements with the same names.
    const media = [];
    {
      const used = new Set();
      let n = 0;
      const slug = (s) =>
        String(s || "")
          .toLowerCase()
          .replace(/\.[a-z0-9]{2,5}$/, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 32);
      const extOf = (url, kind) => {
        const m = /\.(png|jpe?g|webp|avif|gif|svg|mp4|webm|mov|m4v|json|lottie)(?:[?#]|$)/i.exec(url || "");
        if (m) return m[1].toLowerCase().replace("jpeg", "jpg");
        return { svg: "svg", "animated svg": "svg", canvas: "png", lottie: "json", video: "mp4" }[kind] || "";
      };
      const nameFor = (url, kind, alt) => {
        let base = slug(alt) || slug(decodeURIComponent((url || "").split(/[?#]/)[0].split("/").pop() || "")) || slug(kind);
        if (/^[a-f0-9-]{16,}$/.test(base)) base = slug(kind); // hashes make poor names
        const ext = extOf(url, kind);
        let name;
        do name = `${String(++n).padStart(2, "0")}-${base || "asset"}${ext ? "." + ext : ""}`;
        while (used.has(name));
        used.add(name);
        return name;
      };
      for (const img of images) img.file = nameFor(img.url, img.kind === "img" ? "image" : "background", img.alt);
      for (const [, node] of elements) {
        if (node.tag !== "img" || !node.a?.src) continue;
        const im = images.find((i) => i.url === node.a.src);
        if (im) node.a["data-asset"] = im.file;
      }
      const seenSvg = new Set();
      for (const m of mediaRaw) {
        // Identical inline icons share one file.
        if (m.svg && seenSvg.has(m.svg)) continue;
        if (m.svg) seenSvg.add(m.svg);
        if (m.kind === "svg" && seenSvg.size > 40) continue;
        const file = nameFor(m.url || (m.kind === "video" && m.poster) || "", m.kind, m.node?.a?.["aria-label"]);
        if (m.node && (m.kind !== "svg" || m.large)) m.node.a = { ...(m.node.a || {}), "data-asset": file };
        const { node, el, ...rest } = m;
        void node;
        const item = { ...rest, file };
        MEDIA_ELEMENTS.set(item, el);
        media.push(item);
      }
    }

    // ---------- images ----------
    // Keep the clean URL on node.a.src for AI prompts, and store the embedded data URL on node.srcData
    // so standalone HTML/React exports (exact=true) still work offline without bloating prompts with base64.
    if (cfg.embedImages && ask) {
      for (const [el, node] of elements) {
        if (node.tag !== "img" || !node.a?.src || node.a.src.startsWith("data:")) continue;
        const res = await ask({ type: "kz:fetch-data-url", url: node.a.src, maxBytes: 50000 }).catch(() => null);
        if (res?.dataUrl) node.srcData = res.dataUrl;
        void el;
      }
    }

    const fontLinks = linkHrefs.filter((h) =>
      Object.values(fonts).some((f) => h.includes(f.family.split(",")[0].replace(/["']/g, "").trim().replace(/ /g, "+"))),
    );

    cleanupDefaults();
    const capsule = {
      version: "capsule/v1",
      level,
      source: {
        url: location.href,
        title: document.title,
        capturedAt: new Date().toISOString(),
        viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
      },
      selection: {
        selector: shortSelector(root),
        box: { w: Math.round(rootRect.width), h: Math.round(rootRect.height) },
        background: effectiveBackground(root),
        pageTop: Math.round(rootRect.top + scrollY),
        link: partLink(root),
        heading: partHeading(root),
      },
      tokens: {
        colors,
        fonts,
        radii,
        shadows,
        colorRoles,
        spacing: top(spacingCount, 16).sort((a, b) => a - b),
      },
      styles,
      states,
      keyframes,
      motion,
      fontLinks,
      fontFaces,
      images,
      media,
      libs: pageMotion?.libs || [],
      boxSizing,
      baseTransition,
      tree,
      stats: { nodes: nodeCount, truncated, tokenEstimate: 0 },
      // The same note can fire once per element (e.g. every video); list it once with a count.
      warnings: [...warnings.reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map())].map(([w, n]) => (n > 1 ? `${w} (×${n})` : w)),
    };
    const prompt = window.KZFormat.buildPrompt(capsule);
    capsule.stats.tokenEstimate = Math.round(prompt.length / 3.6);
    if (capsule.stats.tokenEstimate > cfg.budget)
      capsule.warnings.push(`This capture is about ${capsule.stats.tokenEstimate.toLocaleString()} tokens, over the ${cfg.budget.toLocaleString()} budget for ${level}. Select a smaller part or use a lower level.`);
    // A page-wide canvas (a fixed three.js/WebGL layer) drawing over or behind this part: the part's own DOM is
    // just a placeholder for it (often marked data-gl-scene), so record it like a canvas of its own.
    for (const cv of document.querySelectorAll("canvas")) {
      if (root.contains(cv) || cv.closest("#killitz-host")) continue;
      const cr = cv.getBoundingClientRect();
      const ix = Math.max(cr.left, rootRect.left), iy = Math.max(cr.top, rootRect.top);
      const iw = Math.min(cr.right, rootRect.right) - ix, ih = Math.min(cr.bottom, rootRect.bottom) - iy;
      if (iw <= 0 || ih <= 0 || iw * ih < Math.min(40000, rootRect.width * rootRect.height * 0.2)) continue;
      const cs2 = getComputedStyle(cv);
      if (cs2.display === "none" || cs2.visibility === "hidden" || +cs2.opacity === 0) continue;
      const scene = root.matches("[data-gl-scene], [data-gl], [data-webgl]") ? root : root.querySelector("[data-gl-scene], [data-gl], [data-webgl]");
      // A fixed full-window canvas sits behind every part: count it only for the part that hosts its scene,
      // or for a part that's essentially an empty placeholder (no words, no pictures).
      let fixed = false;
      for (let e = cv; e && e !== document.documentElement; e = e.parentElement) if (getComputedStyle(e).position === "fixed") fixed = true;
      const fullWindow = fixed && cr.width >= innerWidth * 0.9 && cr.height >= innerHeight * 0.9;
      const placeholder = (root.innerText || "").replace(/\s+/g, "").length < 40 && !root.querySelector("img, svg, video, picture");
      if (fullWindow && !scene && !placeholder) continue;
      media.push({
        kind: "canvas", url: "", still: "", webgl: true, overlay: true,
        x: Math.round(ix - rootRect.left), y: Math.round(iy - rootRect.top), w: Math.round(iw), h: Math.round(ih),
        file: `${String(media.length + images.length + 1).padStart(2, "0")}-webgl-scene.png`,
        scene: scene ? [...scene.attributes].filter((a) => a.name.startsWith("data-gl")).map((a) => `${a.name}="${a.value}"`).join(" ") : "",
      });
      MEDIA_ELEMENTS.set(media.at(-1), cv);
      warnings.push(
        `A page-wide WebGL canvas (${cv.width}×${cv.height}${fixed ? ", fixed behind the page" : ""}) draws ${Math.round(iw)}×${Math.round(ih)}px of this part${scene ? ` (the part marks it with ${[...scene.attributes].filter((a) => a.name.startsWith("data-gl")).map((a) => a.name).join(", ") || "a data attribute"})` : ""}: the HTML here is only a placeholder, so this area is NOT empty. Rebuild it as a 3D scene (three.js / react-three-fiber), a video, or the still frame from the asset pack.`,
      );
    }

    // Files the page loaded for 3D, textures, video and animation, when this part draws with them.
    if (media.some((m) => ["canvas", "lottie", "video"].includes(m.kind))) {
      const RE = /\.(glb|gltf|ktx2|basis|hdr|exr|obj|fbx|usdz|drc|riv|lottie|m3u8|mpd|mp4|webm|wasm)(?:[?#]|$)/i;
      const seen = new Set();
      capsule.pageAssets = performance
        .getEntriesByType("resource")
        .map((e) => e.name)
        .filter((u) => RE.test(u) && !seen.has(u) && seen.add(u))
        .slice(0, 40)
        .map((url) => ({ url, kind: RE.exec(url)[1].toLowerCase() }));
      if (!capsule.pageAssets.length) delete capsule.pageAssets;
    }
    // Click behaviours: modal/drawer/menu togglers and their payload attributes, so a rebuild knows what a click opens.
    {
      const HOOK = /toggle|toggler|modal|dialog|popup|popover|lightbox|drawer|menu|tab|accordion|collapse|expand|open|close|target|play|video|playback|slide|carousel/i;
      const behaviors = [];
      for (const [el] of elements) {
        if (behaviors.length >= 24 || !(el instanceof Element)) continue;
        const attrs = {};
        for (const a of el.attributes) {
          const n = a.name;
          if ((n.startsWith("data-") && HOOK.test(n)) || /^aria-(controls|haspopup|expanded)$/.test(n) || n === "onclick" || (n === "href" && /^#./.test(a.value)) || (n.startsWith("data-") && el.matches("[data-modal-pilot-toggler], [data-bs-toggle], [data-toggle]") && n !== "data-kz-tw"))
            attrs[n] = a.value.length > 80 ? a.value.slice(0, 80) + "…" : a.value;
        }
        if (!Object.keys(attrs).length) continue;
        const label = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40);
        behaviors.push({ node: idOf(el), tag: el.localName, label, attrs });
      }
      if (behaviors.length) capsule.behaviors = behaviors;
    }
    // Fluid sizing, grouped by style class where every element with that class shares the expression.
    if (fluid.size) {
      const PX_OF = (el, p) => getComputedStyle(el).getPropertyValue(p);
      const rootFluid = !!fluid.get(document.documentElement)?.["font-size"];
      // Keep an expression only if it really scales (viewport units, clamp/min/max, or rem on a fluid root)
      // and, evaluated in the element's own place, gives the value the page shows (so the winning rule is right).
      const scales = (expr) => /clamp\(|min\(|max\(|\d(?:vw|vh|vmin|vmax|svh|dvh|lvh|svw|dvw|lvw|cqi|cqw|cqh)\b/.test(expr) || (rootFluid && /rem\b/.test(expr));
      const verify = (el, p, expr) => {
        const parent = el.parentElement;
        if (!parent) return false;
        const probe = document.createElement(el.localName === "svg" ? "div" : el.localName);
        probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;box-sizing:" + getComputedStyle(el).boxSizing;
        probe.style.setProperty(p, expr);
        parent.appendChild(probe);
        const got = parseFloat(getComputedStyle(probe).getPropertyValue(p));
        probe.remove();
        const want = parseFloat(PX_OF(el, p));
        return Number.isFinite(got) && Number.isFinite(want) && Math.abs(got - want) <= Math.max(1, want * 0.02);
      };
      const byKey = new Map();
      for (const [el, props] of fluid) {
        if (el === document.documentElement) continue;
        const node = nodeOf.get(el);
        if (!node) continue;
        for (const [p, expr] of Object.entries(props)) {
          if (!scales(expr) || PX_OF(el, p) === "0px" || !verify(el, p, expr)) continue;
          const key = `${node.s || idOf(el)}|${p}`;
          const cur = byKey.get(key);
          if (cur && cur.expr !== expr) {
            // Same class, different expressions: name this element on its own.
            byKey.set(`${idOf(el)}|${p}`, { sel: idOf(el), prop: p, expr, px: PX_OF(el, p) });
            continue;
          }
          if (!cur) byKey.set(key, { sel: node.s || idOf(el), prop: p, expr, px: PX_OF(el, p) });
        }
      }
      if (byKey.size) capsule.fluid = [...byKey.values()].slice(0, 60);
    }
    // Compact responsive breakpoint diffs, deduplicated onto shared style classes (.sK).
    if (responsiveRaw.size) {
      const responsive = [];
      let totalRules = 0;
      for (const [media, byEl] of responsiveRaw) {
        const bySel = new Map();
        for (const [el, st] of byEl) {
          const node = nodeOf.get(el);
          if (!node) continue;
          const cs = getComputedStyle(el);
          const diff = {};
          for (const [p, v] of Object.entries(st)) {
            const cur = normColorsIn(cs.getPropertyValue(p));
            if (cur && cur === v) continue;
            diff[p] = v;
          }
          if (!Object.keys(diff).length) continue;
          const sel = node.s || idOf(el);
          const key = `${sel}|${JSON.stringify(Object.entries(diff).sort())}`;
          if (!bySel.has(key) && totalRules < 48) {
            bySel.set(key, { sel, style: diff });
            totalRules++;
          }
        }
        if (bySel.size) responsive.push({ media, rules: [...bySel.values()] });
      }
      if (responsive.length) capsule.responsive = responsive;
    }
    {
      const rootFs = getComputedStyle(document.documentElement).fontSize;
      const rootExpr = fluid.get(document.documentElement)?.["font-size"];
      if (rootExpr || rootFs !== "16px") capsule.rootFontSize = { px: rootFs, expr: rootExpr || "" };
    }
    // Immersive pages (a WebGL scene on a page that doesn't scroll) and content the page keeps hidden
    // (list views, detail panels, fallbacks): the AI needs that content to rebuild the scene.
    try {
      const scene = [...root.querySelectorAll("canvas")].concat(root.localName === "canvas" ? [root] : []).find((c) => {
        const r = c.getBoundingClientRect();
        return r.width * r.height >= innerWidth * innerHeight * 0.6;
      });
      const locked = document.documentElement.scrollHeight <= innerHeight + 4 || /hidden|clip/.test(getComputedStyle(document.body).overflowY + getComputedStyle(document.documentElement).overflowY);
      if (scene && locked) capsule.immersive = { canvas: shortSelector(scene), w: Math.round(scene.getBoundingClientRect().width), h: Math.round(scene.getBoundingClientRect().height) };
      // For a scene, its content lives in the page's (hidden) HTML, not inside the canvas.
      layeringNotes(root, capsule);
      const hidden = hiddenContent(capsule.immersive && root.localName === "canvas" ? document.querySelector("main") || document.body : root);
      if (hidden) capsule.hiddenContent = hidden;
    } catch {}
    idMaps.set(capsule, { idOf, has: (el) => nodeOf.has(el) });
    return capsule;
  }

  // Why a wrapper starts its own stacking context (blend modes can't see past one).
  function stackingReasons(cs) {
    return [
      cs.position === "fixed" && "position: fixed",
      cs.position === "sticky" && "position: sticky",
      cs.position !== "static" && cs.zIndex !== "auto" && `z-index ${cs.zIndex}`,
      cs.transform !== "none" && "transform",
      +cs.opacity < 1 && `opacity ${cs.opacity}`,
      cs.filter !== "none" && "filter",
      cs.backdropFilter && cs.backdropFilter !== "none" && "backdrop-filter",
      cs.isolation === "isolate" && "isolation: isolate",
      cs.mixBlendMode !== "normal" && `mix-blend-mode: ${cs.mixBlendMode}`,
      /transform|opacity|filter/.test(cs.willChange) && `will-change: ${cs.willChange}`,
      /paint|layout|strict|content/.test(cs.contain) && `contain: ${cs.contain}`,
    ].filter(Boolean);
  }
  // Sticky/fixed positioning around and inside the part, and what each blend mode blends with.
  function layeringNotes(root, capsule) {
    const pos = [];
    // Fixed elements resolve both top and bottom to px, so name only the edge it sits against.
    const sides = (n, cs) => {
      const set = ["top", "bottom"].filter((k) => cs[k] !== "auto");
      if (cs.position !== "fixed" || set.length < 2) return set;
      const r = n.getBoundingClientRect();
      return [r.top <= innerHeight - r.bottom ? "top" : "bottom"];
    };
    const describe = (n, cs) => `${cs.position}${sides(n, cs).map((k) => ` ${k}: ${cs[k]}`).join("")}${cs.zIndex !== "auto" ? ` z-index ${cs.zIndex}` : ""}`;
    for (let n = root; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.position === "sticky" || cs.position === "fixed") pos.push(`${n === root ? "the part itself" : `its ancestor \`${shortSelector(n)}\``} is ${describe(n, cs)}`);
    }
    for (const n of [...root.querySelectorAll("*")].slice(0, 3000)) {
      const cs = getComputedStyle(n);
      if ((cs.position === "sticky" || cs.position === "fixed") && n.getBoundingClientRect().height >= 40) pos.push(`\`${shortSelector(n)}\` inside it is ${describe(n, cs)}`);
      if (pos.length >= 6) break;
    }
    if (pos.length) capsule.warnings.push(`Positioning: ${pos.join("; ")}. Keep these exactly: they decide what pins or floats while the page scrolls.`);
    const scene = [...document.querySelectorAll("canvas")].find((c) => {
      const r = c.getBoundingClientRect();
      return r.width * r.height >= innerWidth * innerHeight * 0.5 && /fixed|sticky/.test(getComputedStyle(c).position + getComputedStyle(c.parentElement || c).position);
    });
    const blends = [root, ...root.querySelectorAll("*")].filter((n) => getComputedStyle(n).mixBlendMode !== "normal").slice(0, 4);
    for (const b of blends) {
      let ctx = null, why = [];
      for (let n = b.parentElement; n && n !== document.documentElement; n = n.parentElement) {
        why = stackingReasons(getComputedStyle(n));
        if (why.length) {
          ctx = n;
          break;
        }
      }
      const reaches = !scene || !ctx || ctx.contains(scene);
      capsule.warnings.push(
        `\`${shortSelector(b)}\` uses mix-blend-mode: ${getComputedStyle(b).mixBlendMode}, so it blends with whatever is painted behind it${scene ? `, here the page-wide canvas \`${shortSelector(scene)}\`` : ""}. A blend only sees layers inside its own stacking context: ${
          ctx
            ? `on the live page that context is \`${shortSelector(ctx)}\` (${why.join(", ")})${scene ? (reaches ? ", which also contains the canvas" : ", which does not contain the canvas") : ""}.`
            : "on the live page no wrapper creates one, so it blends with the whole page."
        } ${reaches ? "In the rebuild, don't add a transform, opacity, filter, isolation, z-index or sticky/fixed position to any wrapper between it and the canvas, or the blend stops reaching it." : ""}`.trim(),
      );
    }
  }

  // The text, links and images inside parts of `root` that aren't shown right now, as a Markdown outline.
  function hiddenContent(root, max = 8000) {
    const out = [];
    const seen = new Set();
    let size = 0;
    const abs = (u) => {
      try {
        return new URL(u, location.href).href;
      } catch {
        return u;
      }
    };
    const push = (line) => {
      line = line.replace(/\s+/g, " ").trim();
      if (!line || seen.has(line) || size > max) return;
      seen.add(line);
      out.push(line);
      size += line.length + 1;
    };
    const isHidden = (el) => {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.contentVisibility === "hidden") return true;
      const r = el.getBoundingClientRect();
      return r.width === 0 && r.height === 0 && cs.display !== "contents";
    };
    const walk = (el, hidden) => {
      if (SKIP.has(el.localName) || el.id === "killitz-host" || size > max) return;
      const h = hidden || isHidden(el);
      if (h) {
        const tag = el.localName;
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").trim();
        if (/^h[1-6]$/.test(tag)) return push(`${"#".repeat(Math.min(6, +tag[1] + 1))} ${el.textContent}`);
        if (tag === "img") {
          const src = el.currentSrc || el.getAttribute("src") || el.dataset.src || el.getAttribute("srcset")?.split(/[\s,]+/)[0] || "";
          if (src && !src.startsWith("data:")) push(`- image: ${abs(src)}${el.alt ? ` — “${el.alt}”` : ""}`);
          return;
        }
        if (tag === "a" && el.textContent.trim()) return push(`- link: [${el.textContent.trim().slice(0, 120)}](${abs(el.getAttribute("href") || "")})`);
        if (tag === "button" && el.textContent.trim() && !el.querySelector("img, h1, h2, h3, h4, p")) return push(`- button: ${el.textContent.trim().slice(0, 120)}`);
        if (tag === "dt" || tag === "dd") return push(`- ${tag === "dt" ? "**" + el.textContent.trim() + "**" : el.textContent.trim()}`);
        if (["p", "li", "figcaption", "blockquote", "label", "span", "div", "small", "strong", "em", "time"].includes(tag) && own.length > 1 && el.children.length === 0) push(tag === "li" ? `- ${el.textContent}` : el.textContent.slice(0, 600));
        else if (own.length > 1) push(own.slice(0, 600));
      }
      for (const c of el.children) walk(c, h);
    };
    walk(root, false);
    const text = out.join("\n");
    return out.length >= 2 && text.length > 60 ? { text: text.slice(0, max), lines: out.length } : null;
  }

  // ---------- where the part is on the page ----------
  const firstWords = (s, n) => s.replace(/\s+/g, " ").trim().split(" ").slice(0, n).join(" ");
  const BLOCKY = /^(block|flex|grid|list-item|table|flow-root)/;
  /** The text a reader sees: no screen-reader copies, hidden menus or aria-hidden bits; split letters joined back up. */
  function visibleText(root, max = 160) {
    const hidden = new Map();
    const isHidden = (el) => {
      if (!el || el === root.parentElement) return false;
      if (hidden.has(el)) return hidden.get(el);
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const h =
        el.getAttribute("aria-hidden") === "true" ||
        cs.display === "none" ||
        cs.visibility === "hidden" ||
        +cs.opacity < 0.05 ||
        (r.width <= 1 && r.height <= 1 && cs.position === "absolute") ||
        isHidden(el.parentElement);
      hidden.set(el, h);
      return h;
    };
    const blockOf = (el) => {
      while (el && el !== root && !BLOCKY.test(getComputedStyle(el).display)) el = el.parentElement;
      return el;
    };
    let out = "";
    let lastBlock = null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && out.length < max; n = walker.nextNode()) {
      const t = n.data.replace(/\s+/g, " ");
      if (isHidden(n.parentElement)) continue;
      if (!t.trim()) {
        if (out && !out.endsWith(" ")) out += " "; // the space between split-letter words
        continue;
      }
      const b = blockOf(n.parentElement);
      out += (b !== lastBlock && out && !out.endsWith(" ") ? " " : "") + t;
      lastBlock = b;
    }
    return out.replace(/\s+/g, " ").trim();
  }
  function partHeading(root) {
    const h = [...(root.querySelectorAll?.("h1, h2, h3, h4, [role=heading]") || [])].find((e) => visibleText(e));
    const text = visibleText(h || root);
    const words = firstWords(text, 12);
    return words.length > 110 ? words.slice(0, 110).replace(/\s\S*$/, "") + "…" : words;
  }
  /** A link that opens the page at this part: its id, an ancestor's id, or a text fragment of its first words. */
  function partLink(root) {
    const base = location.href.split("#")[0];
    const rb = root.getBoundingClientRect();
    for (let el = root; el && el !== document.body; el = el.parentElement) {
      const b = el.getBoundingClientRect();
      // Only an id that starts where the part starts; #main around the whole page would land somewhere else.
      if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && Math.abs(b.top - rb.top) < 80 && b.height < rb.height * 1.5) return `${base}#${el.id}`;
    }
    // A text fragment matches within one run of text, so use the first text node with a few words in it
    // (screen-reader copies of split-letter headings are fine: they sit where the heading is).
    // Prefer a heading's own words (or its screen-reader copy), then any run of three or more words.
    const runs = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && runs.length < 400; n = walker.nextNode()) {
      const t = n.data.replace(/\s+/g, " ").trim();
      const pe = n.parentElement;
      if (!t || pe?.closest("[aria-hidden=true], script, style, template, noscript, svg")) continue;
      const cs = getComputedStyle(pe);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const heading = !!pe.closest("h1, h2, h3, h4, h5, h6, [role=heading]") || (/sr-only|visually-hidden/.test(pe.className) && t.split(" ").length >= 2);
      runs.push({ t, n: t.split(" ").length, heading });
    }
    const pick = runs.find((r) => r.heading && r.n >= 2) || runs.find((r) => r.n >= 3) || runs.find((r) => r.heading && r.t.length >= 4);
    return pick ? `${base}#:~:text=${encodeURIComponent(firstWords(pick.t, 6)).replace(/-/g, "%2D")}` : base;
  }

  // ---------- script-driven motion (GSAP, Framer Motion, requestAnimationFrame loops, scroll handlers) ----------
  // Samples real multi-frame trajectories so we extract actual keyframes, duration, easing/spring curves and loop periods
  // instead of a raw two-point text snapshot.
  const MOTION_PROPS = ["transform", "translate", "scale", "rotate", "opacity", "filter", "clip-path", "top", "left", "width", "height", "background-color", "color", "stroke-dashoffset"];
  const niceMotionVal = (p, v) => {
    if (!v) return "";
    if (p === "transform") return readableMatrix(v);
    return normColorsIn(v);
  };
  /** Extracts a primary 1D numeric value from a CSS value string (e.g. translateY, rotate, scale, opacity) for curve fitting. */
  function scalarOf(p, v) {
    if (!v || v === "none") return p === "scale" ? 1 : 0;
    if (p === "transform") {
      const n = readableMatrix(v);
      const rot = /rotate\((-?[\d.]+)deg\)/.exec(n);
      if (rot) return parseFloat(rot[1]);
      const tr = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(n);
      if (tr) return Math.abs(parseFloat(tr[2])) >= Math.abs(parseFloat(tr[1])) ? parseFloat(tr[2]) : parseFloat(tr[1]);
      const sc = /scale[XY]?\((-?[\d.]+)/.exec(n);
      if (sc) return parseFloat(sc[1]);
      const mat = /^matrix\(([^)]+)\)/.exec(v);
      if (mat) {
        const a = mat[1].split(",").map(Number);
        return Math.hypot(a[4] || 0, a[5] || 0) || a[0] || 0;
      }
      return 0;
    }
    const m = /-?[\d.]+/.exec(v);
    return m ? parseFloat(m[0]) : null;
  }
  /** Infers easing curve (linear, ease-out, cubic-bezier, ease-in, ease-in-out, or spring with overshoot) from timestamped scalar points. */
  function inferCurve(points) {
    if (points.length < 3) return { easing: "ease-out", cssEasing: "ease-out", spring: false };
    const t0 = points[0].t, t1 = points.at(-1).t, dur = t1 - t0;
    const v0 = points[0].v, v1 = points.at(-1).v, span = v1 - v0;
    if (dur <= 0 || Math.abs(span) < 1e-4) return { easing: "linear", cssEasing: "linear", spring: false };
    const norm = points.map((pt) => ({ u: (pt.t - t0) / dur, p: (pt.v - v0) / span }));
    const maxP = Math.max(...norm.map((x) => x.p));
    const minP = Math.min(...norm.map((x) => x.p));
    const overshoot = Math.max(maxP - 1, -minP);
    if (overshoot > 0.035) {
      return { easing: `spring (overshoot ~${Math.round(overshoot * 100)}%)`, cssEasing: "cubic-bezier(0.34, 1.56, 0.64, 1)", spring: true };
    }
    const at = (u) => {
      for (let i = 1; i < norm.length; i++) {
        if (norm[i].u >= u) {
          const a = norm[i - 1], b = norm[i];
          const k = b.u === a.u ? 0 : (u - a.u) / (b.u - a.u);
          return a.p + (b.p - a.p) * k;
        }
      }
      return norm.at(-1).p;
    };
    const p25 = at(0.25), p50 = at(0.5), p75 = at(0.75);
    if (Math.abs(p50 - 0.5) <= 0.06 && Math.abs(p25 - 0.25) <= 0.07 && Math.abs(p75 - 0.75) <= 0.07) return { easing: "linear", cssEasing: "linear", spring: false };
    if (p50 > 0.76) return { easing: "cubic-bezier(0.16, 1, 0.3, 1)", cssEasing: "cubic-bezier(0.16, 1, 0.3, 1)", spring: false };
    if (p50 > 0.60) return { easing: "ease-out", cssEasing: "cubic-bezier(0, 0, 0.2, 1)", spring: false };
    if (p50 < 0.40) return { easing: "ease-in", cssEasing: "cubic-bezier(0.4, 0, 1, 1)", spring: false };
    if (p25 < 0.20 && p75 > 0.80) return { easing: "ease-in-out", cssEasing: "cubic-bezier(0.4, 0, 0.2, 1)", spring: false };
    return { easing: "ease", cssEasing: "ease", spring: false };
  }
  /** Turns timestamped multi-frame property samples into executable @keyframes + duration + easing + loop metadata. */
  function analyzeTrajectory(samples) {
    if (!samples || samples.length < 2) return null;
    const props = MOTION_PROPS.filter((p) => {
      const first = samples[0].values[p];
      return samples.some((s) => s.values[p] !== first);
    });
    if (!props.length) return null;
    // Trim trailing stationary samples to find true settle time.
    let endIdx = samples.length - 1;
    while (endIdx > 1 && props.every((p) => samples[endIdx].values[p] === samples[endIdx - 1].values[p])) endIdx--;
    const settled = endIdx < samples.length - 2;
    const active = samples.slice(0, endIdx + 1);
    const t0 = active[0].t;
    const spanMs = Math.max(16, Math.round(active.at(-1).t - t0));

    // Check primary changing property for oscillation/looping vs monotonic transition.
    const primary = props[0];
    const series = active.map((s) => ({ t: s.t - t0, v: scalarOf(primary, s.values[primary]) })).filter((x) => x.v !== null);
    let turns = 0;
    let lastDir = 0;
    const turnIdx = [];
    for (let i = 1; i < series.length; i++) {
      const d = series[i].v - series[i - 1].v;
      if (Math.abs(d) < 1e-3) continue;
      const dir = d > 0 ? 1 : -1;
      if (lastDir && dir !== lastDir) {
        turns++;
        turnIdx.push(i - 1);
      }
      lastDir = dir;
    }
    const vals = series.map((x) => x.v);
    const minV = vals.length ? Math.min(...vals) : 0;
    const maxV = vals.length ? Math.max(...vals) : 0;
    const range = maxV - minV;
    const returnedNearStart = series.length >= 4 && range > 1e-3 && Math.abs(series.at(-1).v - series[0].v) <= range * 0.15;
    const looping = !settled && (turns >= 1 || returnedNearStart || spanMs >= 700);
    const alternating = turns >= 1 && !settled;
    const periodMs = turns >= 2 && turnIdx.length >= 2 ? Math.round((series[turnIdx[1]].t - series[turnIdx[0]].t) * 2) : spanMs;
    const curve = !looping ? inferCurve(series) : { easing: alternating ? "ease-in-out" : "linear", cssEasing: alternating ? "ease-in-out" : "linear", spring: false };

    // Select 5–7 representative keyframe stops: 0%, extrema/turning points, even interior points, and 100%.
    const pick = new Set([0, active.length - 1]);
    for (const ti of turnIdx.slice(0, 3)) pick.add(ti);
    const targetStops = Math.min(active.length, 6);
    for (let i = 1; i < targetStops - 1; i++) pick.add(Math.round((i * (active.length - 1)) / (targetStops - 1)));
    const stops = [...pick].sort((a, b) => a - b).map((idx) => ({
      pct: Math.round(((active[idx].t - t0) / Math.max(1, active.at(-1).t - t0)) * 100),
      values: Object.fromEntries(props.map((p) => [p, niceMotionVal(p, active[idx].values[p]) || (p === "transform" ? "none" : "0")])),
    }));
    // Deduplicate identical percentages.
    const uniqStops = [];
    for (const st of stops) {
      if (!uniqStops.length || uniqStops.at(-1).pct !== st.pct) uniqStops.push(st);
    }
    const kfSteps = uniqStops
      .map((st) => `  ${st.pct}% { ${Object.entries(st.values).map(([p, v]) => `${p}: ${v}`).join("; ")} }`)
      .join("\n");
    const dur = Math.max(100, looping ? periodMs : spanMs);
    const dir = alternating ? "alternate" : "normal";
    const iter = looping ? "infinite" : "1";
    const summary = props
      .map((p) => {
        const a = uniqStops[0].values[p];
        const b = uniqStops.at(-1).values[p];
        const mid = uniqStops.length > 2 ? uniqStops[Math.floor(uniqStops.length / 2)].values[p] : null;
        return mid && mid !== a && mid !== b ? `${p}: ${a} → ${mid} → ${b}` : `${p}: ${a} → ${b}`;
      })
      .join("; ");
    const kind = looping ? (alternating ? `continuous oscillating loop (~${dur}ms ${dir})` : `continuous loop (~${dur}ms)`) : `${dur}ms ${curve.easing}`;
    return {
      props,
      durationMs: dur,
      easing: curve.easing,
      looping,
      alternating,
      stops: uniqStops,
      keyframes: `@keyframes __NAME__ {\n${kfSteps}\n}`,
      animation: `__NAME__ ${dur}ms ${curve.cssEasing} 0ms ${iter} ${dir} both`,
      note: `${kind} (${samples.length} sampled frames): ${summary}`,
    };
  }

  async function sampleScriptMotion(els, ms = 1100) {
    const set = new Set(els);
    const mutated = new Set();
    const samples = new Map(); // el → [{ t, values }]
    const read = (el) => {
      const cs = getComputedStyle(el);
      const values = {};
      for (const p of MOTION_PROPS) {
        const inline = el.style?.getPropertyValue(p);
        values[p] = inline || cs.getPropertyValue(p);
      }
      return values;
    };
    const t0 = performance.now();
    const obs = new MutationObserver((records) => {
      const now = performance.now() - t0;
      for (const r of records) {
        if (!set.has(r.target)) continue;
        if (!mutated.has(r.target)) {
          mutated.add(r.target);
          // Seed with the pre-mutation inline style if available, then current frame.
          const seed = {};
          if (r.oldValue) {
            const d = document.createElement("div");
            d.setAttribute("style", r.oldValue);
            const cs = getComputedStyle(r.target);
            for (const p of MOTION_PROPS) seed[p] = d.style.getPropertyValue(p) || cs.getPropertyValue(p);
          } else Object.assign(seed, read(r.target));
          samples.set(r.target, [{ t: Math.max(0, now - 16), values: seed }]);
        }
      }
    });
    obs.observe(document.body, { attributes: true, attributeFilter: ["style"], attributeOldValue: true, subtree: true });
    // Sample every ~45ms via rAF so we capture full trajectories, peaks, and easing curves.
    let lastTick = -100;
    const endAt = t0 + ms;
    await new Promise((resolve) => {
      const step = () => {
        const now = performance.now();
        if (now - lastTick >= 45) {
          lastTick = now;
          const rel = now - t0;
          for (const el of mutated) {
            const list = samples.get(el);
            if (list && list.length < 30 && el.isConnected) list.push({ t: rel, values: read(el) });
          }
        }
        if (now < endAt) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    obs.disconnect();
    const out = [];
    for (const [el, list] of samples) {
      if (out.length >= 20) break;
      const distinct = new Set(list.map((s) => JSON.stringify(s.values))).size;
      if (distinct < 3) continue; // one-off style writes aren't animation
      const traj = analyzeTrajectory(list);
      if (traj) out.push({ el, ...traj });
    }
    return out;
  }

  // ---------- stylesheet access (including cross-origin, fetched by the background worker) ----------
  async function collectSheets(ask, warnings) {
    const out = [];
    const blocked = [];
    const roots = [document];
    for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) {
      try {
        out.push({ rules: sheet.cssRules, base: sheet.href || location.href });
      } catch {
        if (sheet.href) blocked.push(sheet.href);
      }
    }
    void roots;
    if (blocked.length && ask) {
      let failed = 0;
      for (const href of blocked.slice(0, 15)) {
        const res = await ask({ type: "kz:fetch-text", url: href }).catch(() => null);
        if (!res?.text) {
          failed++;
          continue;
        }
        try {
          const s = new CSSStyleSheet();
          s.replaceSync(res.text.replace(/@import[^;]+;/g, ""));
          out.push({ rules: s.cssRules, base: href });
        } catch {
          failed++;
        }
      }
      if (failed) warnings.push(`${failed} cross-origin stylesheet(s) couldn't be read, so some hover/focus states may be missing.`);
    }
    return out;
  }

  function walkRules(rules, parentSel, onRule, onKeyframes, onFontFace, onStartingStyle, onMediaRule) {
    for (const rule of rules) {
      try {
        if (rule instanceof CSSStyleRule) {
          const sel = parentSel ? nest(rule.selectorText, parentSel) : rule.selectorText;
          if (rule.style.length) onRule(sel, rule.style);
          if (rule.cssRules?.length) walkRules(rule.cssRules, sel, onRule, onKeyframes, onFontFace, onStartingStyle, onMediaRule);
        } else if (rule instanceof CSSMediaRule) {
          if (matchMedia(rule.media.mediaText).matches) walkRules(rule.cssRules, parentSel, onRule, onKeyframes, onFontFace, onStartingStyle, onMediaRule);
          else if (onMediaRule && rule.cssRules?.length) onMediaRule(rule.media.mediaText, rule.cssRules);
        } else if (rule instanceof CSSKeyframesRule) {
          onKeyframes(rule);
        } else if (rule instanceof CSSFontFaceRule) {
          onFontFace(rule);
        } else if (typeof CSSStartingStyleRule !== "undefined" && rule instanceof CSSStartingStyleRule) {
          if (onStartingStyle && rule.cssRules?.length) {
            for (const inner of rule.cssRules) {
              if (inner instanceof CSSStyleRule && inner.style.length) {
                const sel = parentSel ? nest(inner.selectorText, parentSel) : inner.selectorText;
                onStartingStyle(sel, inner.style);
              } else if (typeof CSSNestedDeclarations !== "undefined" && inner instanceof CSSNestedDeclarations && parentSel && inner.style.length) {
                onStartingStyle(parentSel, inner.style);
              }
            }
          }
        } else if (typeof CSSNestedDeclarations !== "undefined" && rule instanceof CSSNestedDeclarations) {
          if (parentSel && rule.style.length) onRule(parentSel, rule.style);
        } else if (rule.cssRules) {
          // @supports, @layer, @container, @scope
          walkRules(rule.cssRules, parentSel, onRule, onKeyframes, onFontFace, onStartingStyle, onMediaRule);
        }
      } catch {
        // skip rules we can't read
      }
    }
  }

  function nest(sel, parent) {
    const p = splitSelectors(parent).length > 1 ? `:is(${parent})` : parent;
    return splitSelectors(sel)
      .map((s) => (s.includes("&") ? s.replace(/&/g, p) : `${p} ${s}`))
      .join(", ");
  }

  function splitSelectors(sel) {
    const out = [];
    let depth = 0;
    let cur = "";
    for (const ch of sel) {
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      if (ch === "," && depth === 0) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  // Splits "a > b:hover c" into compounds with their leading combinator.
  function splitCompounds(sel) {
    const out = [];
    let depth = 0;
    let cur = "";
    let comb = "";
    const flush = () => {
      if (cur.trim()) out.push({ comb: out.length ? comb : "", text: cur.trim() });
      cur = "";
      comb = " ";
    };
    for (let i = 0; i < sel.length; i++) {
      const ch = sel[i];
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      if (depth === 0 && (ch === ">" || ch === "+" || ch === "~")) {
        flush();
        comb = ` ${ch} `;
        continue;
      }
      if (depth === 0 && /\s/.test(ch)) {
        if (cur.trim()) flush();
        continue;
      }
      cur += ch;
    }
    flush();
    return out;
  }

  // ---------- motion pass: script motion + hover motion, recorded after the capture ----------
  const idMaps = new WeakMap(); // capsule → { idOf, has } from its capture

  // Hover motion run by script (Framer Motion whileHover, GSAP on mouseenter, class toggles…). Synthetic pointer
  // events never trigger CSS :hover (already captured from the stylesheets), so whatever changes now is JavaScript.
  const HOVER_PROPS = ["transform", "translate", "scale", "rotate", "opacity", "filter", "box-shadow", "background-color", "color", "border-color", "clip-path", "width", "height"];
  const readHover = (e) => {
    const cs = getComputedStyle(e);
    return HOVER_PROPS.map((p) => cs.getPropertyValue(p));
  };
  async function probeHover(roots) {
    const isTarget = (el) => {
      if (!(el instanceof HTMLElement)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 16 || r.height < 16) return false;
      if (el.matches("a[href], button, summary, [role=button], [role=link], [onmouseenter], [onmouseover]")) return true;
      const cs = getComputedStyle(el);
      // Cards and tiles built to animate declare a transition; pointer cursors mark clickable areas.
      return cs.cursor === "pointer" || (cs.transitionDuration.split(",").some((d) => parseFloat(d) > 0) && r.width * r.height > 2500);
    };
    const targets = [];
    for (const root of roots) for (const el of [root, ...root.querySelectorAll("*")]) if (targets.length < 60 && isTarget(el)) targets.push(el);
    // Attribute each change to the innermost target that contains it.
    const ownerOf = (e) => {
      let best = null;
      for (const t of targets) if ((t === e || t.contains(e)) && (!best || best.contains(t))) best = t;
      return best;
    };
    if (!targets.length) return [];
    const watch = targets.flatMap((t) => [t, ...[...t.querySelectorAll("*")].slice(0, 30)]).slice(0, 600);
    // The element under the real pointer (the one just picked) may already be in its hover state: start everything from rest.
    const fireOut = () =>
      targets.forEach((t) => {
        for (const type of ["pointerout", "pointerleave", "mouseout", "mouseleave"])
          t.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, { bubbles: !/leave/.test(type), pointerType: "mouse" }) : new MouseEvent(type, { bubbles: !/leave/.test(type) }));
      });
    fireOut();
    await new Promise((r) => setTimeout(r, 350));
    const busy = (e) => (e.getAnimations?.() || []).some((a) => !(typeof CSSTransition !== "undefined" && a instanceof CSSTransition) && a.playState === "running");
    const before = watch.map(readHover);
    const priorAnims = new WeakMap();
    for (const e of watch) priorAnims.set(e, new Set(e.getAnimations?.() || []));
    const classes = new Map();
    const obs = new MutationObserver((recs) => {
      for (const r of recs) if (r.attributeName === "class" && !classes.has(r.target)) classes.set(r.target, r.oldValue || "");
    });
    for (const t of targets) obs.observe(t, { attributes: true, attributeFilter: ["class"], attributeOldValue: true, subtree: true });
    const fire = (types) =>
      targets.forEach((t) => {
        const r = t.getBoundingClientRect();
        const init = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerType: "mouse", isPrimary: true };
        for (const type of types) {
          const ev = type.startsWith("pointer") ? new PointerEvent(type, { ...init, bubbles: !/enter|leave/.test(type) }) : new MouseEvent(type, { ...init, bubbles: !/enter|leave/.test(type) });
          t.dispatchEvent(ev);
        }
      });
    const t0 = performance.now();
    fire(["pointerover", "pointerenter", "mouseover", "mouseenter"]);
    const first = new Array(watch.length).fill(null);
    const history = watch.map((e, i) => [{ t: 0, vals: before[i] }]);
    const newWaapi = new Map(); // el → [{ duration, easing, frames }]
    let peak = before;
    for (let k = 0; k < 12; k++) {
      await new Promise((r) => setTimeout(r, 45));
      const dt = performance.now() - t0;
      peak = watch.map(readHover);
      peak.forEach((v, i) => {
        if (first[i] === null && v.some((x, j) => x !== before[i][j])) first[i] = dt;
        if (first[i] !== null) history[i].push({ t: dt, vals: v });
        if (k <= 3 && !newWaapi.has(watch[i])) {
          const prev = priorAnims.get(watch[i]);
          const spawned = (watch[i].getAnimations?.() || []).filter((a) => !prev?.has(a) && !(typeof CSSTransition !== "undefined" && a instanceof CSSTransition) && a.effect?.getKeyframes);
          if (spawned.length) {
            newWaapi.set(watch[i], spawned.map((a) => {
              const tm = a.effect.getTiming();
              return { duration: typeof tm.duration === "number" ? Math.round(tm.duration) : null, easing: tm.easing || "ease" };
            }));
          }
        }
      });
    }
    obs.disconnect();
    // Classes added by the hover, read at its peak (before the hover-out removes them).
    const addedClasses = [...classes].map(([el, old]) => [el, [...el.classList].filter((c) => !old.split(/\s+/).includes(c))]).filter(([, a]) => a.length);
    fire(["pointerout", "pointerleave", "mouseout", "mouseleave"]);
    const out = new Map(); // target → { els, changes, ms }
    watch.forEach((e, i) => {
      if (first[i] === null || busy(e)) return;
      const nice = (p, v) => (p === "transform" && typeof readableMatrix === "function" ? readableMatrix(v) : normColorsIn(v));
      const changedIdx = HOVER_PROPS.map((p, j) => (peak[i][j] !== before[i][j] ? j : -1)).filter((j) => j >= 0);
      const changes = changedIdx.map((j) => `${HOVER_PROPS[j]} ${nice(HOVER_PROPS[j], before[i][j])} → ${nice(HOVER_PROPS[j], peak[i][j])}`);
      // Measure real hover timing: prefer spawned WAAPI timing, then CSS transition, then trajectory curve fit.
      const wa = newWaapi.get(e)?.[0];
      const tr = getComputedStyle(e).transition;
      if (wa?.duration) changes.push(`${wa.duration}ms ${wa.easing}`);
      else if (tr && !/^(all )?0s/.test(tr) && !/^none/.test(tr)) changes.push(`transition ${tr.replace(/ 0s$/, "")}`);
      else if (history[i].length >= 4 && changedIdx.length) {
        const j0 = changedIdx[0];
        const pts = history[i].map((h) => ({ t: h.t, v: scalarOf(HOVER_PROPS[j0], h.vals[j0]) })).filter((x) => x.v !== null);
        // Trim trailing settled points to get true hover-in duration.
        let end = pts.length - 1;
        while (end > 1 && Math.abs(pts[end].v - pts[end - 1].v) < 1e-3) end--;
        const sub = pts.slice(0, end + 1);
        if (sub.length >= 3) {
          const dur = Math.round(sub.at(-1).t - sub[0].t);
          const curve = inferCurve(sub);
          if (dur > 20) changes.push(`~${dur}ms ${curve.easing}`);
        }
      }
      if (!changes.length) return;
      const t = ownerOf(e);
      if (!t) return;
      if (!out.has(t)) out.set(t, { els: [], changes: new Set(), ms: 0 });
      const o = out.get(t);
      o.els.push(e);
      changes.slice(0, 5).forEach((c) => o.changes.add(c));
      o.ms = Math.max(o.ms, first[i]);
    });
    for (const [el, added] of addedClasses) {
      const t = ownerOf(el);
      if (!t) continue;
      if (!out.has(t)) out.set(t, { els: [el], changes: new Set(), ms: 0 });
      out.get(t).changes.add(`adds class ${added.map((c) => `“${c}”`).join(", ")}`);
    }
    // Let the hover-out play before anything else reads the page.
    await new Promise((r) => setTimeout(r, 450));
    return [...out].slice(0, 20).map(([target, o]) => ({ target, els: o.els, note: `on hover (script-driven): ${[...o.changes].slice(0, 6).join("; ")}` }));
  }

  // Safe click-triggered interactive state-machine diffing (accordions, dropdowns, switches, carousels, modals).
  // Clicks non-navigating UI triggers, captures the state/DOM/CSS transition delta, and restores the original state.
  const UNSAFE_CLICK = /\b(log ?out|sign ?(out|in|up)|log ?in|delete|remove|unsubscribe|deactivate|buy|pay|check ?out|add to (cart|bag|basket)|submit|save|send|subscribe|download|upload|confirm|accept|reject|publish|install|copy|close|dismiss)\b/i;
  const TRIGGER_SEL = 'button[aria-expanded], summary, button[aria-haspopup], [role="switch"], button[aria-pressed], [data-accordion-trigger], [data-bs-toggle="collapse"], [data-slot="accordion-trigger"]';
  async function probeInteractions(roots) {
    const triggers = [];
    for (const root of roots) {
      for (const el of [root, ...root.querySelectorAll(TRIGGER_SEL)]) {
        if (triggers.length >= 6) break;
        if (!(el instanceof HTMLElement) || el.disabled || el.getAttribute("aria-disabled") === "true") continue;
        if (el.localName === "a" && el.getAttribute("href") && el.getAttribute("href") !== "#") continue;
        if (el.localName === "button" && el.form && el.type === "submit") continue;
        const r = el.getBoundingClientRect();
        if (r.width < 12 || r.height < 12) continue;
        const label = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim();
        if (UNSAFE_CLICK.test(label)) continue;
        if (!triggers.includes(el)) triggers.push(el);
      }
    }
    if (!triggers.length) return [];
    const results = [];
    const blockNav = (e) => e.cancelable && !e.destination?.sameDocument && !e.hashChange && e.preventDefault();
    window.navigation?.addEventListener("navigate", blockNav);
    try {
      for (const el of triggers) {
        const ctrlId = el.getAttribute("aria-controls");
        const panel = (ctrlId && document.getElementById(ctrlId)) || (el.localName === "summary" ? el.parentElement : null);
        const iconEl = el.querySelector("svg");
        const beforeAttr = {
          expanded: el.getAttribute("aria-expanded"),
          pressed: el.getAttribute("aria-pressed"),
          checked: el.getAttribute("aria-checked"),
          state: el.getAttribute("data-state"),
          open: el.localName === "summary" ? el.parentElement?.open : null,
        };
        const beforeIconTf = iconEl ? readableMatrix(getComputedStyle(iconEl).transform) : null;
        const beforePanel = panel ? {
          h: Math.round(panel.getBoundingClientRect().height),
          op: getComputedStyle(panel).opacity,
          disp: getComputedStyle(panel).display,
          state: panel.getAttribute("data-state"),
          tr: getComputedStyle(panel).transition,
        } : null;
        const priorAnims = new Set(document.getAnimations?.() || []);
        const priorPopups = new Set([...document.querySelectorAll('[role="menu"], [role="dialog"], [role="listbox"], [data-state="open"], [popover]:popover-open')]);
        const scrollBefore = { x: scrollX, y: scrollY };
        try {
          el.click();
        } catch {
          continue;
        }
        await new Promise((r) => setTimeout(r, 260));
        const changes = [];
        const afterExpanded = el.getAttribute("aria-expanded");
        if (afterExpanded !== beforeAttr.expanded) changes.push(`aria-expanded ${beforeAttr.expanded} → ${afterExpanded}`);
        const afterPressed = el.getAttribute("aria-pressed");
        if (afterPressed !== beforeAttr.pressed) changes.push(`aria-pressed ${beforeAttr.pressed} → ${afterPressed}`);
        const afterChecked = el.getAttribute("aria-checked");
        if (afterChecked !== beforeAttr.checked) changes.push(`aria-checked ${beforeAttr.checked} → ${afterChecked}`);
        const afterState = el.getAttribute("data-state");
        if (afterState !== beforeAttr.state) changes.push(`data-state "${beforeAttr.state}" → "${afterState}"`);
        if (el.localName === "summary" && el.parentElement?.open !== beforeAttr.open) changes.push(`<details> ${beforeAttr.open ? "open → closed" : "closed → open"}`);
        if (iconEl) {
          const afterIconTf = readableMatrix(getComputedStyle(iconEl).transform);
          if (afterIconTf !== beforeIconTf) changes.push(`icon transform ${beforeIconTf} → ${afterIconTf}`);
        }
        if (panel && beforePanel) {
          const ah = Math.round(panel.getBoundingClientRect().height);
          const aop = getComputedStyle(panel).opacity;
          const adisp = getComputedStyle(panel).display;
          const atr = getComputedStyle(panel).transition;
          if (Math.abs(ah - beforePanel.h) > 4) changes.push(`panel height ${beforePanel.h}px → ${ah}px`);
          if (adisp !== beforePanel.disp) changes.push(`panel display ${beforePanel.disp} → ${adisp}`);
          if (aop !== beforePanel.op) changes.push(`panel opacity ${beforePanel.op} → ${aop}`);
          const tr = atr && !/^(all )?0s/.test(atr) && !/^none/.test(atr) ? atr.replace(/ 0s$/, "") : "";
          if (tr) changes.push(`panel transition ${tr}`);
        }
        const newPopups = [...document.querySelectorAll('[role="menu"], [role="dialog"], [role="listbox"], [data-state="open"], [popover]:popover-open')].filter((p) => !priorPopups.has(p) && p !== el && p.getBoundingClientRect().height > 10);
        if (newPopups.length) {
          const pr = newPopups[0].getBoundingClientRect();
          changes.push(`opens ${newPopups[0].getAttribute("role") || newPopups[0].localName} (${Math.round(pr.width)}×${Math.round(pr.height)}px)`);
        }
        const spawned = (document.getAnimations?.() || []).filter((a) => !priorAnims.has(a) && a.effect?.getTiming);
        if (spawned.length) {
          const tm = spawned[0].effect.getTiming();
          if (typeof tm.duration === "number" && tm.duration > 0) changes.push(`animation ${Math.round(tm.duration)}ms ${tm.easing || "ease"}`);
        }
        if (changes.length) {
          const label = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 36);
          results.push({ target: el, note: `on click${label ? ` (“${label}”)` : ""}: ${changes.slice(0, 6).join("; ")}` });
        }
        // Restore original state cleanly.
        try {
          if (newPopups.length && el.getAttribute("aria-haspopup")) {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
            await new Promise((r) => setTimeout(r, 120));
            if (newPopups[0].isConnected && newPopups[0].getBoundingClientRect().height > 10) el.click();
          } else {
            el.click();
          }
          if (document.activeElement === el) el.blur();
        } catch {}
        window.scrollTo({ left: scrollBefore.x, top: scrollBefore.y, behavior: "instant" });
        await new Promise((r) => setTimeout(r, 160));
      }
    } finally {
      window.navigation?.removeEventListener("navigate", blockNav);
    }
    return results;
  }

  // One pass for several roots (a scan) or one (a pick): ambient script motion, hover motion, and safe click interactions.
  async function recordMotion(roots, { ambientMs = 1100, hover = true, interactive = true } = {}) {
    const all = roots.flatMap((r) => [r, ...r.querySelectorAll("*")]).slice(0, 4000);
    const ambient = await sampleScriptMotion(all, ambientMs);
    const hovers = hover ? await probeHover(roots).catch(() => []) : [];
    const interactions = interactive ? await probeInteractions(roots).catch(() => []) : [];
    return { ambient, hovers, interactions };
  }

  // Adds a motion pass's findings to a capsule made by capture().
  function addMotion(capsule, root, rec) {
    const map = idMaps.get(capsule);
    if (!map || !rec) return 0;
    capsule.motion ||= [];
    const gsapNodes = new Set(capsule.motion.filter((m) => m.source === "gsap").flatMap((m) => m.nodes || [m.node]));
    let added = 0;
    let k = capsule.motion.filter((m) => m.keyframes).length;
    for (const m of rec.ambient || []) {
      if (!root.contains(m.el) || !map.has(m.el)) continue;
      const id = map.idOf(m.el);
      if (gsapNodes.has(id) || capsule.motion.some((x) => x.node === id && x.source === "script")) continue;
      const entry = { node: id, source: "script", note: m.note };
      if (m.keyframes && m.animation) {
        const name = `uk-motion-${++k}`;
        entry.keyframes = m.keyframes.replace(/__NAME__/g, name);
        entry.animation = m.animation.replace(/__NAME__/g, name);
      }
      capsule.motion.push(entry);
      added++;
    }
    // Identical hover animations (a row of cards) share one line.
    const byNote = new Map();
    for (const h of rec.hovers || []) {
      if (!root.contains(h.target) || !map.has(h.target)) continue;
      if (!byNote.has(h.note)) byNote.set(h.note, []);
      byNote.get(h.note).push(map.idOf(h.target));
    }
    for (const [note, nodes] of byNote) {
      capsule.motion.push({ node: nodes[0], nodes: [...new Set(nodes)], source: "hover", note });
      added++;
    }
    for (const it of rec.interactions || []) {
      if (!root.contains(it.target) || !map.has(it.target)) continue;
      capsule.motion.push({ node: map.idOf(it.target), source: "interaction", note: it.note });
      added++;
    }
    return added;
  }

  function collapseStates(elements, states, ids) {
    if (!states.length) return;
    const directByNode = new Map(); // nodeId → Map(state → { state, style, key })
    const pinned = new Set(); // nodeIds referenced by parent→child state rules
    const kept = [];
    for (const st of states) {
      if (st.node === "*" || st.target) {
        kept.push(st);
        if (st.target) {
          pinned.add(st.node);
          pinned.add(st.target);
        }
        continue;
      }
      if (!directByNode.has(st.node)) directByNode.set(st.node, new Map());
      const key = `${st.state}|${JSON.stringify(Object.entries(st.style).sort())}`;
      directByNode.get(st.node).set(st.state, { state: st.state, style: st.style, key });
    }
    // 1. Promote rules shared identically by EVERY element of a style class (.sK) onto .sK itself.
    const nodesByClass = new Map();
    const nodeById = new Map();
    const elById = new Map();
    for (const [el, node] of elements) {
      if (node.s) {
        if (!nodesByClass.has(node.s)) nodesByClass.set(node.s, []);
        nodesByClass.get(node.s).push(node);
      }
      if (node.id) {
        nodeById.set(node.id, node);
        elById.set(node.id, el);
      }
    }
    for (const [cls, nodes] of nodesByClass) {
      if (!nodes.length) continue;
      const firstId = nodes[0].id;
      const firstMap = firstId ? directByNode.get(firstId) : null;
      if (!firstMap || !firstMap.size) continue;
      for (const [stateName, entry] of [...firstMap.entries()]) {
        if (nodes.every((n) => n.id && directByNode.get(n.id)?.get(stateName)?.key === entry.key)) {
          kept.push({ node: cls, state: stateName, style: entry.style });
          for (const n of nodes) directByNode.get(n.id)?.delete(stateName);
        }
      }
    }
    // 2. Group remaining elements with identical direct-state sets onto a shared state class (.hK).
    const bySig = new Map();
    for (const [id, map] of directByNode) {
      if (!map.size) continue;
      const entries = [...map.values()].sort((a, b) => a.state.localeCompare(b.state));
      const sig = entries.map((e) => e.key).join(";");
      if (!bySig.has(sig)) bySig.set(sig, { entries, nodeIds: [] });
      bySig.get(sig).nodeIds.push(id);
    }
    let hSeq = 0;
    const stillUsed = new Set(pinned);
    for (const { entries, nodeIds } of bySig.values()) {
      if (nodeIds.length >= 2) {
        const h = `h${++hSeq}`;
        for (const id of nodeIds) {
          const node = nodeById.get(id);
          if (node) node.h = h;
        }
        for (const e of entries) kept.push({ node: h, state: e.state, style: e.style });
      } else {
        const id = nodeIds[0];
        stillUsed.add(id);
        for (const e of entries) kept.push({ node: id, state: e.state, style: e.style });
      }
    }
    // 3. Drop node.id on elements whose individual id is no longer needed.
    for (const [id, node] of nodeById) {
      if (stillUsed.has(id)) continue;
      delete node.id;
      const el = elById.get(id);
      if (el && ids) ids.delete(el);
    }
    states.length = 0;
    states.push(...kept);
  }

  window.KZEngine = { capture, shortSelector, settle, recordMotion, addMotion, mediaElement: (m) => MEDIA_ELEMENTS.get(m), _internal: { normColor, normColorsIn, compress, denoise, dedupeFontFamily, collapseStates, analyzeTrajectory, inferCurve, scalarOf } };
})();
