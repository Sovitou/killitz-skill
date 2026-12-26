// Killitz site scanner: a website's design system — tokens, brand, tech, data and assets — from one or more pages.
// scanPage() collects raw counts on the current page (mergeable across pages); finalize() turns them into a design
// system; exportDesign() writes CSS variables, a Tailwind @theme, a shadcn theme, design-token JSON or an AI prompt.
(() => {
  if (window.KZTokens) return;

  // ---------- helpers ----------
  const hex2 = (n) => Math.round(n).toString(16).padStart(2, "0");
  // Any CSS color (rgb, lab, oklch, color(display-p3)…) → #rrggbb or rgba(); a 1×1 canvas does the conversion.
  let cx = null;
  const colorCache = new Map();
  function viaCanvas(v) {
    if (colorCache.has(v)) return colorCache.get(v);
    cx ||= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    let out = null;
    cx.fillStyle = "#010203";
    cx.fillStyle = v;
    if (cx.fillStyle !== "#010203" || /^#010203$/i.test(v)) {
      cx.clearRect(0, 0, 1, 1);
      cx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data;
      out = a === 0 ? "transparent" : a === 255 ? `#${hex2(r)}${hex2(g)}${hex2(b)}` : `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 100) / 100})`;
    }
    colorCache.set(v, out);
    return out;
  }
  function normColor(v) {
    if (!v || v === "none" || v === "transparent" || /^url\(/.test(v) || /currentcolor/i.test(v)) return v === "transparent" ? "transparent" : "";
    const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(v || "");
    if (!m) return viaCanvas(v) || "";
    let a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    if (a >= 1) return `#${hex2(m[1])}${hex2(m[2])}${hex2(m[3])}`;
    a = Math.round(a * 100) / 100;
    return a === 0 ? "transparent" : `rgba(${+m[1]}, ${+m[2]}, ${+m[3]}, ${a})`;
  }
  // sRGB → [h, s, l] for sorting and naming (works for hex and rgba).
  function rgbOf(c) {
    let m = /^#([0-9a-f]{6})$/i.exec(c);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    m = /^rgba\((\d+), (\d+), (\d+)/.exec(c);
    if (m) return [+m[1], +m[2], +m[3]];
    const n = viaCanvas(c);
    return n && n !== c && n !== "transparent" ? rgbOf(n) : null;
  }
  function hsl(c) {
    const rgb = rgbOf(c);
    if (!rgb) return null;
    const [r, g, b] = rgb.map((x) => x / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  // 0 (gray) … 1 (pure hue): better than HSL saturation for telling near-whites from brand colors.
  const chroma = (c) => {
    const rgb = rgbOf(c);
    return rgb ? (Math.max(...rgb) - Math.min(...rgb)) / 255 : 0;
  };
  const luminance = (c) => {
    const rgb = rgbOf(c);
    if (!rgb) return 0.5;
    const [r, g, b] = rgb.map((x) => {
      x /= 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const hueName = (h, s, l) => {
    if (s < 0.12) return l > 0.92 ? "white" : l < 0.08 ? "black" : "gray";
    return ["red", "orange", "yellow", "lime", "green", "teal", "cyan", "sky", "blue", "indigo", "violet", "purple", "pink", "rose"][
      [15, 40, 60, 85, 140, 170, 190, 205, 225, 245, 265, 285, 320, 345, 361].findIndex((x) => h < x) % 14
    ];
  };
  const add = (map, key, n = 1, extra) => {
    if (!key) return;
    const cur = map.get(key) || { n: 0, ...(extra || {}) };
    cur.n += n;
    map.set(key, cur);
  };
  const toMs = (t) => (t.endsWith("ms") ? parseFloat(t) : parseFloat(t) * 1000);
  const splitTop = (v) => {
    const out = [];
    let depth = 0, cur = "";
    for (const ch of String(v)) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      if (ch === "," && !depth) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  const EASE_RE = /cubic-bezier\([^)]*\)|steps\([^)]*\)|linear\([^)]*\)|ease-in-out|ease-in|ease-out|ease|linear/;
  const firstFamily = (f) => f.split(",")[0].replace(/["']/g, "").trim();

  // ---------- stylesheets: the site's own custom properties, breakpoints and font faces ----------
  async function readSheets(ask) {
    const sheets = [];
    for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) {
      try {
        sheets.push(sheet.cssRules);
      } catch {
        if (!sheet.href || !ask) continue;
        const res = await ask({ type: "kz:fetch-text", url: sheet.href }).catch(() => null);
        if (!res?.text) continue;
        try {
          const s = new CSSStyleSheet();
          s.replaceSync(res.text.replace(/@import[^;]+;/g, ""));
          sheets.push(s.cssRules);
        } catch {}
      }
    }
    const vars = []; // { name, value, scope: "root" | "dark" | "light" | other selector }
    const breakpoints = new Map();
    const faces = [];
    const SCOPE_RE = /^(:root|html|body|:host|\.dark|\.light|\[data-theme[^\]]*\]|\[data-mode[^\]]*\]|\[data-color-scheme[^\]]*\]|html\.[\w-]+|:root\.[\w-]+|html\[[^\]]+\])$/;
    const walk = (rules, darkMedia = false) => {
      for (const rule of rules) {
        try {
          if (rule instanceof CSSStyleRule) {
            const sels = splitTop(rule.selectorText);
            const scopeSel = sels.find((x) => SCOPE_RE.test(x.trim()));
            if (scopeSel) {
              const dark = darkMedia || /dark/i.test(rule.selectorText);
              const light = /light/i.test(rule.selectorText);
              for (let i = 0; i < rule.style.length; i++) {
                const n = rule.style[i];
                if (n.startsWith("--")) vars.push({ name: n, value: rule.style.getPropertyValue(n).trim(), scope: dark ? "dark" : light ? "light" : "root" });
              }
            }
            if (rule.cssRules?.length) walk(rule.cssRules, darkMedia);
          } else if (rule instanceof CSSMediaRule) {
            const t = rule.media.mediaText;
            for (const m of t.matchAll(/(min|max)-width:\s*([\d.]+)(px|em|rem)/g)) add(breakpoints, `${m[1]} ${Math.round(parseFloat(m[2]) * (m[3] === "px" ? 1 : 16))}px`);
            walk(rule.cssRules, darkMedia || /prefers-color-scheme:\s*dark/.test(t));
          } else if (rule instanceof CSSFontFaceRule) {
            faces.push({
              family: rule.style.getPropertyValue("font-family").replace(/["']/g, "").trim(),
              weight: rule.style.getPropertyValue("font-weight") || "400",
              style: rule.style.getPropertyValue("font-style") || "normal",
              src: [...rule.style.getPropertyValue("src").matchAll(/url\(["']?([^"')]+)/g)].map((m) => {
                try {
                  return new URL(m[1], rule.parentStyleSheet?.href || location.href).href;
                } catch {
                  return m[1];
                }
              }),
            });
          } else if (rule.cssRules) walk(rule.cssRules, darkMedia);
        } catch {}
      }
    };
    for (const r of sheets) walk(r);
    return { vars, breakpoints, faces };
  }

  // ---------- tech stack: DOM signals here, page globals via the background (MAIN world) ----------
  function domTech() {
    const found = new Map();
    const hit = (name, category, evidence) => {
      if (!found.has(name)) found.set(name, { name, category, evidence });
    };
    const html = document.documentElement;
    const srcs = [...document.scripts].map((s) => s.src).filter(Boolean).join(" ");
    const links = [...document.querySelectorAll("link[href]")].map((l) => l.href).join(" ");
    const gen = document.querySelector('meta[name="generator"]')?.content || "";
    if (gen) hit(gen.split(/[ ;]/)[0], "Site builder", `meta generator “${gen}”`);
    if (document.getElementById("__NEXT_DATA__") || /\/_next\//.test(srcs + links)) hit("Next.js", "Framework", "/_next/ assets");
    if (/\/_nuxt\//.test(srcs) || document.getElementById("__NUXT__")) hit("Nuxt", "Framework", "/_nuxt/ assets");
    if (document.querySelector("astro-island, [data-astro-cid]") || /\/_astro\//.test(srcs + links)) hit("Astro", "Framework", "astro islands");
    if (document.getElementById("___gatsby")) hit("Gatsby", "Framework", "#___gatsby");
    if (document.querySelector("[data-sveltekit-preload-data], [data-sveltekit-hydrate]") || /\/_app\/immutable\//.test(srcs)) hit("SvelteKit", "Framework", "_app/immutable");
    if (document.querySelector("[ng-version]")) hit("Angular", "Framework", `ng-version ${document.querySelector("[ng-version]").getAttribute("ng-version")}`);
    if (document.querySelector("[data-v-app], [data-server-rendered]") || [...document.querySelectorAll("*")].slice(0, 400).some((e) => [...e.attributes].some((a) => a.name.startsWith("data-v-"))))
      hit("Vue", "Framework", "data-v- attributes");
    if (html.hasAttribute("data-wf-page") || /webflow/.test(srcs)) hit("Webflow", "Site builder", "data-wf-page");
    if (/framerusercontent|framer\.com\/m\//.test(srcs + links) || document.querySelector("[data-framer-name], [class*=framer-]")) hit("Framer", "Site builder", "Framer runtime");
    if (/wp-content|wp-includes/.test(srcs + links)) hit("WordPress", "CMS", "wp-content");
    if (/cdn\.shopify|shopifycdn/.test(srcs + links)) hit("Shopify", "Commerce", "Shopify CDN");
    if (/squarespace/.test(srcs + links)) hit("Squarespace", "Site builder", "Squarespace assets");
    if (/wixstatic|parastorage/.test(srcs + links)) hit("Wix", "Site builder", "Wix assets");
    // CSS approach, from class names and variables.
    const classes = [...document.querySelectorAll("[class]")].slice(0, 2500).flatMap((e) => String(e.className.baseVal ?? e.className).split(/\s+/));
    const tw = classes.filter((c) => /^(?:[a-z0-9-]+:)*-?(?:flex|grid|block|hidden|items-|justify-|gap-|p[xytrbl]?-|m[xytrbl]?-|w-|h-|text-|bg-|border|rounded|shadow|font-|leading-|tracking-)/.test(c)).length;
    const rootCs = getComputedStyle(html);
    const hasVar = (n) => rootCs.getPropertyValue(n) !== "";
    if (tw > classes.length * 0.15 || /--tw-/.test([...document.querySelectorAll("[style]")].slice(0, 50).map((e) => e.getAttribute("style")).join(" ")))
      hit("Tailwind CSS", "CSS", `${Math.round((tw / Math.max(1, classes.length)) * 100)}% utility classes`);
    if (classes.some((c) => /^(col-(xs|sm|md|lg)-\d+|row|container-fluid)$/.test(c)) || hasVar("--bs-primary")) hit("Bootstrap", "CSS", "grid classes / --bs- variables");
    if (document.querySelector("[data-slot]") && hasVar("--radius")) hit("shadcn/ui", "Components", "data-slot + --radius tokens");
    if (document.querySelector("[data-radix-collection-item], [data-radix-popper-content-wrapper], [data-state][aria-controls^=radix]")) hit("Radix UI", "Components", "data-radix attributes");
    if (classes.some((c) => /^Mui/.test(c))) hit("Material UI", "Components", "Mui classes");
    if (hasVar("--chakra-colors-gray-100")) hit("Chakra UI", "Components", "--chakra- variables");
    if (document.querySelector("style[data-styled], [class^=sc-]")) hit("styled-components", "CSS", "data-styled");
    if (document.querySelector("style[data-emotion]")) hit("Emotion", "CSS", "data-emotion");
    if (classes.some((c) => /^[A-Za-z]+_[a-zA-Z0-9]+__[A-Za-z0-9_-]{5}$/.test(c))) hit("CSS Modules", "CSS", "hashed class names");
    // Fonts, icons, motion, 3D.
    if (/fonts\.googleapis/.test(links)) hit("Google Fonts", "Fonts", "fonts.googleapis.com");
    if (/use\.typekit|p\.typekit/.test(links + srcs)) hit("Adobe Fonts", "Fonts", "Typekit");
    if (document.querySelector("svg.lucide, [class*=lucide-]")) hit("Lucide icons", "Icons", "lucide classes");
    if (classes.some((c) => /^fa-/.test(c))) hit("Font Awesome", "Icons", "fa- classes");
    if (classes.some((c) => /^material-symbols|^material-icons/.test(c))) hit("Material Symbols", "Icons", "material-symbols");
    if (html.classList.contains("lenis") || document.querySelector(".lenis")) hit("Lenis", "Motion", "lenis smooth scroll");
    if (document.querySelector("[data-scroll-container], .has-scroll-smooth")) hit("Locomotive Scroll", "Motion", "data-scroll-container");
    if (document.querySelector("lottie-player, dotlottie-player, dotlottie-wc, [data-lottie]")) hit("Lottie", "Motion", "Lottie player");
    if (document.querySelector("[data-gl-scene], [data-gl-canvas], canvas[data-engine*=three]")) hit("WebGL (three.js)", "3D", "WebGL canvas");
    if (document.querySelector(".swiper, .swiper-wrapper")) hit("Swiper", "UI library", ".swiper");
    return [...found.values()];
  }

  // ---------- one page: raw, mergeable counts ----------
  async function scanPage(ask, { tech = true } = {}) {
    const t0 = performance.now();
    const host = document.getElementById("killitz-host");
    const all = [...document.body.querySelectorAll("*")].filter((e) => e !== host && !host?.contains(e)).slice(0, 7000);
    const colors = new Map(); // value → { n, text, bg, border, area }
    const type = new Map(); // "family|size|weight|lh|ls|transform" → { n, chars, tags{}, sample }
    const spacing = new Map(), radii = new Map(), shadows = new Map(), containers = new Map(), grids = new Map(), durations = new Map(), easings = new Map(), borders = new Map();
    const buttons = []; // button-ish elements' bg/text/radius, for primary color and shape
    for (const el of all) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) continue;
      const area = Math.min(r.width * r.height, innerWidth * innerHeight);
      // colors
      const bg = normColor(cs.backgroundColor);
      if (bg && bg !== "transparent") {
        add(colors, bg, 1, { text: 0, bg: 0, border: 0, area: 0 });
        colors.get(bg).bg += 1;
        colors.get(bg).area += area;
      }
      const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ").replace(/\s+/g, " ");
      if (own) {
        const fg = normColor(cs.color);
        add(colors, fg, 1, { text: 0, bg: 0, border: 0, area: 0 });
        colors.get(fg).text += own.length;
        const key = [firstFamily(cs.fontFamily), cs.fontSize, cs.fontWeight, cs.lineHeight, cs.letterSpacing, cs.textTransform].join("|");
        const cur = type.get(key) || { n: 0, chars: 0, tags: {}, sample: own.slice(0, 48), family: cs.fontFamily };
        cur.n++;
        cur.chars += own.length;
        cur.tags[el.localName] = (cur.tags[el.localName] || 0) + 1;
        type.set(key, cur);
      }
      if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== "none") {
        const bc = normColor(cs.borderTopColor);
        add(colors, bc, 1, { text: 0, bg: 0, border: 0, area: 0 });
        colors.get(bc).border++;
        add(borders, `${cs.borderTopWidth} ${cs.borderTopStyle}`);
      }
      if (el instanceof SVGElement && el.localName !== "svg") {
        const f = normColor(cs.fill);
        if (f && f !== "transparent" && !/url/.test(f)) add(colors, f, 1, { text: 0, bg: 0, border: 0, area: 0 });
      }
      // spacing, radii, shadows
      for (const p of ["padding-top", "padding-right", "padding-bottom", "padding-left", "margin-top", "margin-bottom", "row-gap", "column-gap"]) {
        const v = parseFloat(cs.getPropertyValue(p));
        if (v > 0 && v <= 400) add(spacing, Math.round(v));
      }
      const rad = cs.borderTopLeftRadius;
      if (rad && rad !== "0px") add(radii, /%$/.test(rad) || parseFloat(rad) >= 999 ? "9999px" : `${Math.round(parseFloat(rad))}px`);
      if (cs.boxShadow && cs.boxShadow !== "none") add(shadows, normShadow(cs.boxShadow) || null);
      // layout
      if (cs.maxWidth !== "none" && /px$/.test(cs.maxWidth) && parseFloat(cs.maxWidth) >= 480 && cs.marginLeft === cs.marginRight) add(containers, `${Math.round(parseFloat(cs.maxWidth))}px`);
      if (/grid/.test(cs.display)) {
        const spec = el.computedStyleMap?.().get("grid-template-columns")?.toString();
        if (spec && spec !== "none") add(grids, spec.replace(/minmax\(0px,/g, "minmax(0,"));
      }
      // motion
      for (const [prop, dur, ease] of [
        ["transition", cs.transitionDuration, cs.transitionTimingFunction],
        ["animation", cs.animationDuration, cs.animationTimingFunction],
      ]) {
        const ds = splitTop(dur), es = splitTop(ease);
        ds.forEach((d, i) => {
          if (toMs(d) > 0) {
            add(durations, `${Math.round(toMs(d))}ms`);
            add(easings, (es[i] || es[0] || "ease").match(EASE_RE)?.[0] || es[i] || "ease");
          }
        });
        void prop;
      }
      // buttons: the clearest signal of brand color and shape
      if (el.matches("button, a[class*=btn], a[class*=button], [role=button], input[type=submit]") && bg !== "transparent" && r.width < 420 && r.height < 90)
        buttons.push({ bg, fg: normColor(cs.color), radius: /%$/.test(cs.borderTopLeftRadius) || parseFloat(cs.borderTopLeftRadius) >= 999 ? "9999px" : `${Math.round(parseFloat(cs.borderTopLeftRadius) || 0)}px`, area });
    }
    const sheets = await readSheets(ask);
    // brand
    const meta = (sel) => document.querySelector(sel)?.getAttribute("content") || "";
    const abs = (u) => {
      try {
        return new URL(u, location.href).href;
      } catch {
        return u;
      }
    };
    // Logo: the best-scoring image or SVG near the top-left — linked home, named "logo" or the brand.
    const siteName = (meta('meta[property="og:site_name"]') || document.title.split(/[|–—:-]/).pop()).trim().toLowerCase();
    let logoEl = null, best = 0;
    for (const el of document.querySelectorAll("header img, header svg, nav img, nav svg, [role=banner] img, [role=banner] svg, body > div img, body > div svg")) {
      if (el.parentElement?.closest("svg")) continue; // only outermost SVGs
      const r = el.getBoundingClientRect();
      if (r.top > 160 || r.width < 16 || r.width > 320 || r.height < 8 || r.height > 120) continue;
      const a = el.closest("a");
      let path = "";
      try {
        path = a ? new URL(a.href, location.href).pathname : "";
      } catch {}
      const label = `${el.getAttribute("alt") || ""} ${el.getAttribute("aria-label") || ""} ${a?.getAttribute("aria-label") || ""} ${el.className?.baseVal ?? el.className} ${a?.className || ""} ${el.closest("[class*=logo i]") ? "logo" : ""}`.toLowerCase();
      let score = 1;
      if (a && ["/", "/home", "/en", "/en/", ""].includes(path) && new URL(a.href, location.href).origin === location.origin) score += 4;
      if (/logo|brand|wordmark/.test(label)) score += 3;
      if (siteName && label.includes(siteName.split(" ")[0])) score += 2;
      if (/home/.test(label)) score += 2;
      score += Math.max(0, 1 - r.left / innerWidth) * 2;
      if (score > best) {
        best = score;
        logoEl = el;
      }
    }
    if (best < 3) logoEl = null;
    let logo = null;
    // The color behind the logo, so a white logo isn't shown on white.
    let logoBg = "";
    for (let n = logoEl; n && n !== document.documentElement; n = n.parentElement) {
      const c = normColor(getComputedStyle(n).backgroundColor);
      if (c && c !== "transparent" && !/^rgba/.test(c)) {
        logoBg = c;
        break;
      }
    }
    logoBg ||= normColor(getComputedStyle(document.body).backgroundColor) || "#ffffff";
    if (logoEl?.localName === "img") logo = { kind: "img", url: abs(logoEl.currentSrc || logoEl.src), alt: logoEl.alt, bg: logoBg };
    else if (logoEl?.localName === "svg") {
      const c = logoEl.cloneNode(true);
      c.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      logo = { kind: "svg", bg: logoBg, svg: c.outerHTML.replace(/currentColor/g, normColor(getComputedStyle(logoEl).color)).slice(0, 200_000) };
    }
    const icons = [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="mask-icon"]')].map((l) => ({ rel: l.rel, url: abs(l.href), sizes: l.sizes?.value || "" }));
    const manifestHref = document.querySelector('link[rel="manifest"]')?.href;
    let manifest = null;
    if (manifestHref && ask) {
      const res = await ask({ type: "kz:fetch-text", url: manifestHref }).catch(() => null);
      try {
        manifest = res?.text ? JSON.parse(res.text) : null;
      } catch {}
    }
    const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map((s) => {
        try {
          return JSON.parse(s.textContent);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .slice(0, 6);
    const nextData = document.getElementById("__NEXT_DATA__");
    let nextInfo = null;
    if (nextData) {
      try {
        const j = JSON.parse(nextData.textContent);
        nextInfo = { page: j.page, buildId: j.buildId, propsKeys: Object.keys(j.props?.pageProps || {}).slice(0, 20), bytes: nextData.textContent.length };
      } catch {}
    }
    const pageTech = tech && ask ? await ask({ type: "kz:page-tech" }).catch(() => null) : null;
    // images worth keeping in a brand kit: the largest visible ones
    const images = [...document.images]
      .filter((i) => i.naturalWidth > 0 && i.getBoundingClientRect().width > 80)
      .map((i) => ({ url: abs(i.currentSrc || i.src), alt: i.alt, w: i.naturalWidth, h: i.naturalHeight, area: i.getBoundingClientRect().width * i.getBoundingClientRect().height }))
      .sort((a, b) => b.area - a.area)
      .slice(0, 24);
    // nav links for a multi-page scan
    const navLinks = [...new Set([...document.querySelectorAll("header a[href], nav a[href], footer a[href]")].map((a) => a.href.split("#")[0]).filter((h) => h.startsWith(location.origin) && h !== location.href.split("#")[0]))].slice(0, 30);
    const toObj = (m) => [...m].map(([k, v]) => [k, v]);
    return {
      url: location.href,
      title: document.title,
      ms: Math.round(performance.now() - t0),
      colors: toObj(colors),
      type: toObj(type),
      spacing: toObj(spacing),
      radii: toObj(radii),
      shadows: toObj(shadows),
      borders: toObj(borders),
      containers: toObj(containers),
      grids: toObj(grids),
      durations: toObj(durations),
      easings: toObj(easings),
      buttons: buttons.slice(0, 60),
      vars: sheets.vars,
      breakpoints: toObj(sheets.breakpoints),
      faces: sheets.faces,
      rootFontSize: getComputedStyle(document.documentElement).fontSize,
      bodyBg: normColor(getComputedStyle(document.body).backgroundColor),
      htmlBg: normColor(getComputedStyle(document.documentElement).backgroundColor),
      brand: {
        name:
          meta('meta[property="og:site_name"]') ||
          meta('meta[name="application-name"]') ||
          manifest?.short_name ||
          manifest?.name ||
          (/[|–—:]| - /.test(document.title) ? document.title.split(/\s*(?:[|–—:]| - )\s*/).sort((a, b) => a.length - b.length)[0] : "") ||
          (/^[\d.]+$|^localhost$|^\[/.test(location.hostname) ? document.title.trim() || location.hostname : location.hostname.replace(/^www\./, "").split(".")[0].replace(/^./, (c) => c.toUpperCase())),
        description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
        themeColor: meta('meta[name="theme-color"]'),
        ogImage: meta('meta[property="og:image"]') ? abs(meta('meta[property="og:image"]')) : "",
        logo,
        icons,
      },
      data: { manifest, jsonLd, next: nextInfo },
      tech: [...domTech(), ...((pageTech && !pageTech.error && pageTech.tech) || [])],
      images,
      navLinks,
    };
  }
  // Drop the empty layers Tailwind stacks up (transparent 0 0 0 0) and normalise colors.
  function normShadow(v) {
    const layers = splitTop(v)
      .map((l) => l.replace(/(?:rgba?|lab|oklab|oklch|lch|hsla?|color)\([^)]*\)/g, (c) => normColor(c) || c))
      .filter((l) => !/^transparent\b|\btransparent$/.test(l.trim()) && !/rgba\([^)]*, 0\)/.test(l) && !/^(?:\S+\s+)?0px 0px 0px 0px$/.test(l.trim().replace(/^(inset\s+)?/, "")));
    return layers.join(", ");
  }

  // ---------- several pages → one design system ----------
  function finalize(pages) {
    const merge = (key) => {
      const m = new Map();
      for (const p of pages)
        for (const [k, v] of p[key] || []) {
          if (typeof v === "object") {
            const cur = m.get(k);
            if (!cur) m.set(k, structuredClone(v));
            else for (const f of Object.keys(v)) if (typeof v[f] === "number") cur[f] = (cur[f] || 0) + v[f];
          } else m.set(k, (m.get(k) || 0) + v);
        }
      return m;
    };
    const nOf = (v) => (typeof v === "object" ? v.n : v);
    const top = (m, n, sortBy = nOf) => [...m].sort((a, b) => sortBy(b[1]) - sortBy(a[1])).slice(0, n);
    const first = pages[0];

    // --- site variables (their own token names), deduped by name+scope ---
    const varMap = new Map();
    for (const p of pages) for (const v of p.vars) varMap.set(`${v.scope}|${v.name}`, v);
    const siteVars = [...varMap.values()];
    const TOKEN_NAME = /^--(?:(?:ds|color|colors|clr|c|tw|theme|brand|palette|ui|geist)-)?(?:[a-z]+-)?(?:primary|secondary|accent|brand|background|foreground|bg|fg|text|muted|border|ring|surface|card|link|success|warning|error|danger|info|gray|grey|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-[a-z0-9]+)*$/i;
    const isColor = (v) => !/var\(/.test(v) && CSS.supports("color", v) && !/^(inherit|initial|unset|currentcolor|transparent)$/i.test(v);
    const colorVars = siteVars.filter((v) => isColor(v.value));

    // --- colors ---
    const colors = merge("colors");
    const list = [...colors]
      .filter(([c]) => c && c !== "transparent")
      .map(([value, s]) => {
        const h = hsl(value);
        const varName = colorVars.find((v) => v.scope === "root" && TOKEN_NAME.test(v.name) && normColor(v.value) === value)?.name || "";
        return { value, n: s.n, text: s.text, bg: s.bg, border: s.border, area: s.area, hsl: h, varName };
      });
    const byArea = [...list].sort((a, b) => b.area - a.area);
    const byText = [...list].filter((c) => c.text > 0).sort((a, b) => b.text - a.text);
    const background = first.bodyBg !== "transparent" ? first.bodyBg : first.htmlBg !== "transparent" ? first.htmlBg : byArea[0]?.value || "#ffffff";
    // Foreground: of the main text colors, the one with the most contrast (headings beat grey body copy).
    const mainText = byText.filter((c) => c.text >= (byText[0]?.text || 0) * 0.15 && !/^rgba/.test(c.value));
    const foreground = [...mainText].sort((a, b) => contrast(b.value, background) - contrast(a.value, background))[0]?.value || byText[0]?.value || "#111111";
    const isNeutral = (c) => chroma(c.value) < 0.12;
    // Brand: the most used saturated colors, buttons first.
    const btns = pages.flatMap((p) => p.buttons || []);
    const btnCount = new Map();
    for (const b of btns) add(btnCount, b.bg, b.area);
    const btnTop = [...btnCount].sort((a, b) => b[1].n - a[1].n).filter(([c]) => !/^rgba/.test(c) && contrast(c, background) >= 1.25);
    const weight = (c) => c.n + c.text / 20 + Math.sqrt(c.area) / 40;
    const accents = list.filter((c) => !isNeutral(c) && !/^rgba/.test(c.value)).sort((a, b) => weight(b) - weight(a));
    const theme = first.brand.themeColor ? normColor(first.brand.themeColor) : "";
    // Primary: the main button fill. A colored button wins unless a neutral one is used far more (black-and-white brands).
    const colorBtn = btnTop.find(([c]) => chroma(c) >= 0.12);
    const primary = (colorBtn && colorBtn[1].n >= (btnTop[0]?.[1].n || 0) * 0.3 ? colorBtn[0] : btnTop[0]?.[0]) || accents[0]?.value || (theme && chroma(theme) >= 0.12 ? theme : "") || foreground;
    const neutrals = list.filter(isNeutral).sort((a, b) => (a.hsl?.[2] ?? 0) - (b.hsl?.[2] ?? 0));
    const fgC = contrast(foreground, background);
    const mutedFg = byText.find((c) => c.value !== foreground && isNeutral(c) && !/^rgba/.test(c.value) && contrast(c.value, background) >= 3 && contrast(c.value, background) < fgC * 0.85)?.value || byText.find((c) => c.value !== foreground && !/^rgba/.test(c.value) && contrast(c.value, background) >= 3)?.value || foreground;
    const borderColor = [...list].filter((c) => c.border > 0 && !/^rgba/.test(c.value) && contrast(c.value, background) > 1.04 && contrast(c.value, background) < 3).sort((a, b) => b.border - a.border)[0]?.value || "#e5e5e5";
    const surfaces = byArea.filter((c) => c.bg > 0 && c.value !== background && !/^rgba/.test(c.value) && isNeutral(c) && contrast(c.value, background) < 1.4);
    const roles = {
      background,
      foreground,
      primary,
      "primary-foreground": contrast("#ffffff", primary) >= contrast("#0a0a0a", primary) ? "#ffffff" : "#0a0a0a",
      secondary: surfaces[0]?.value || neutrals.find((c) => (c.hsl?.[2] ?? 0) > 0.9 && c.value !== background)?.value || background,
      muted: surfaces[0]?.value || background,
      "muted-foreground": mutedFg,
      accent: accents.find((c) => c.value !== primary)?.value || primary,
      "accent-foreground": contrast("#ffffff", accents.find((c) => c.value !== primary)?.value || primary) >= 3 ? "#ffffff" : "#0a0a0a",
      border: borderColor,
      ring: primary,
    };
    const palette = [...list].filter((c) => c.value !== "transparent").sort((a, b) => b.n - a.n).slice(0, 48);
    const darkVars = colorVars.filter((v) => v.scope === "dark");

    // --- typography ---
    const type = merge("type");
    const styles = [...type]
      .map(([k, v]) => {
        const [family, size, weight, lineHeight, letterSpacing, transform] = k.split("|");
        return { family, size, weight, lineHeight, letterSpacing, transform, n: v.n, chars: v.chars, tags: v.tags, sample: v.sample, stack: v.family };
      })
      .filter((s) => s.chars > 3)
      .sort((a, b) => parseFloat(b.size) - parseFloat(a.size) || b.chars - a.chars);
    // One style per size step, the most used one at that size.
    const steps = [];
    for (const s of styles) {
      const same = steps.find((x) => Math.abs(parseFloat(x.size) - parseFloat(s.size)) < 0.5);
      if (!same) steps.push(s);
      else if (s.chars > same.chars) steps[steps.indexOf(same)] = s;
    }
    const scale = steps.slice(0, 12).map((s, i, arr) => {
      const tag = Object.entries(s.tags).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
      const name = /^h[1-6]$/.test(tag) ? tag : i === 0 && parseFloat(s.size) >= 40 ? "display" : parseFloat(s.size) <= 13 ? "caption" : s === arr.find((x) => x.chars === Math.max(...arr.map((y) => y.chars))) ? "body" : `text-${Math.round(parseFloat(s.size))}`;
      return { name, ...s };
    });
    const seenNames = new Map();
    for (const t of scale) {
      const k = seenNames.get(t.name) || 0;
      seenNames.set(t.name, k + 1);
      if (k) t.name = `${t.name}-${Math.round(parseFloat(t.size))}`;
    }
    const familyUse = new Map();
    for (const s of styles) add(familyUse, s.family, s.chars);
    const families = [...familyUse].sort((a, b) => b[1].n - a[1].n).map(([f]) => f);
    const bodyFamily = scale.find((s) => s.name === "body")?.family || families[0] || "";
    const headingFamily = scale.find((s) => /^h[12]$|display/.test(s.name))?.family || bodyFamily;
    const mono = families.find((f) => /mono|code|courier|consolas|menlo/i.test(f)) || "";
    const faces = pages.flatMap((p) => p.faces);

    // --- spacing / radii / shadows / layout / motion ---
    const spacing = top(merge("spacing"), 14).map(([v]) => +v).sort((a, b) => a - b);
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    // Base unit: the largest of 8/4/2 that most spacing (weighted by use) is a multiple of.
    const spAll = [...merge("spacing")].map(([v, n]) => [+v, nOf(n)]);
    const spTotal = spAll.reduce((t, [, n]) => t + n, 0) || 1;
    const base = [8, 4, 2].find((b) => spAll.filter(([v]) => v % b === 0).reduce((t, [, n]) => t + n, 0) / spTotal >= 0.7) || 1;
    void gcd;
    const radii = top(merge("radii"), 8).map(([v, n]) => ({ value: v, n: nOf(n) })).sort((a, b) => parseFloat(a.value) - parseFloat(b.value));
    const shadows = top(merge("shadows"), 6).map(([v, n]) => ({ value: v, n: nOf(n) }));
    const containers = top(merge("containers"), 5).map(([v, n]) => ({ value: v, n: nOf(n) }));
    const grids = top(merge("grids"), 8).map(([v, n]) => ({ value: v, n: nOf(n) }));
    const breakpoints = top(merge("breakpoints"), 10)
      .map(([v, n]) => ({ value: v, n: nOf(n) }))
      .sort((a, b) => parseFloat(a.value.split(" ")[1]) - parseFloat(b.value.split(" ")[1]));
    const durations = top(merge("durations"), 6).map(([v, n]) => ({ value: v, n: nOf(n) })).sort((a, b) => parseFloat(a.value) - parseFloat(b.value));
    const easings = top(merge("easings"), 6).map(([v, n]) => ({ value: v, n: nOf(n) }));
    const borders = top(merge("borders"), 3).map(([v, n]) => ({ value: v, n: nOf(n) }));
    const btnRadius = btns.length ? top(new Map(btns.map((b) => [b.radius, 0]).map(([r]) => [r, btns.filter((b) => b.radius === r).length])), 1)[0]?.[0] : radii[0]?.value;

    // --- tech, data, assets ---
    const techMap = new Map();
    for (const t of pages.flatMap((p) => p.tech || [])) if (!techMap.has(t.name)) techMap.set(t.name, t);
    const imgs = new Map();
    for (const im of pages.flatMap((p) => p.images || [])) if (!imgs.has(im.url)) imgs.set(im.url, im);

    return {
      version: "design-system/v1",
      source: { url: first.url, title: first.title, pages: pages.map((p) => ({ url: p.url, title: p.title })), scannedAt: new Date().toISOString(), viewport: innerWidth },
      brand: { ...first.brand, primary, palette: [...new Set([primary, ...accents.slice(0, 4).map((c) => c.value), foreground, background])].slice(0, 6) },
      colors: { roles, palette: palette.map(({ value, n, text, bg, border, varName, hsl: h }) => ({ value, n, uses: [text && "text", bg && "background", border && "border"].filter(Boolean), varName, name: h ? hueName(...h) : "" })), siteVars: colorVars.slice(0, 120), dark: darkVars.slice(0, 80) },
      typography: { families: families.slice(0, 6), body: bodyFamily, heading: headingFamily, mono, scale, faces: faces.slice(0, 40), rootFontSize: first.rootFontSize },
      spacing: { base, scale: spacing },
      radii: { values: radii, button: btnRadius },
      shadows,
      borders,
      layout: { containers, grids, breakpoints },
      motion: { durations, easings },
      siteVars: siteVars.slice(0, 400),
      tech: [...techMap.values()],
      data: first.data,
      assets: { logo: first.brand.logo, icons: first.brand.icons, ogImage: first.brand.ogImage, images: [...imgs.values()].slice(0, 24), fonts: [...new Set(faces.flatMap((f) => f.src))].slice(0, 30) },
    };
  }

  // ---------- exports ----------
  const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const fontStack = (f, fallback = "ui-sans-serif, system-ui, sans-serif") => (f ? `"${f}", ${fallback}` : fallback);
  function sections(ds, subset) {
    const want = (k) => subset === "all" || subset === k;
    return { colors: want("colors") || want("brand"), type: want("type") || want("brand"), spacing: want("spacing"), layout: want("layout") || want("spacing"), effects: want("effects"), motion: want("motion"), brand: want("brand") };
  }

  function toCss(ds, subset = "all") {
    const s = sections(ds, subset);
    const L = [];
    if (s.colors) {
      for (const [k, v] of Object.entries(ds.colors.roles)) L.push(`  --${k}: ${v};`);
      ds.colors.palette.slice(0, 16).forEach((c, i) => L.push(`  --color-${c.varName ? slug(c.varName.slice(2)) : `${c.name}-${i + 1}`}: ${c.value};`));
    }
    if (s.type) {
      L.push(`  --font-sans: ${fontStack(ds.typography.body)};`);
      if (ds.typography.heading !== ds.typography.body) L.push(`  --font-heading: ${fontStack(ds.typography.heading)};`);
      if (ds.typography.mono) L.push(`  --font-mono: ${fontStack(ds.typography.mono, "ui-monospace, monospace")};`);
      for (const t of ds.typography.scale) L.push(`  --text-${slug(t.name)}: ${t.size}; --text-${slug(t.name)}-line-height: ${t.lineHeight}; --text-${slug(t.name)}-weight: ${t.weight};${t.letterSpacing !== "normal" ? ` --text-${slug(t.name)}-tracking: ${t.letterSpacing};` : ""}`);
    }
    if (s.spacing) {
      L.push(`  --spacing: ${ds.spacing.base}px;`);
      ds.spacing.scale.forEach((v) => L.push(`  --space-${v}: ${v}px;`));
    }
    if (s.layout) {
      ds.layout.containers.forEach((c, i) => L.push(`  --container-${i + 1}: ${c.value};`));
      ds.layout.breakpoints.filter((b) => b.value.startsWith("min")).forEach((b) => L.push(`  --breakpoint-${b.value.split(" ")[1]}: ${b.value.split(" ")[1]};`));
    }
    if (s.effects || s.colors) {
      L.push(`  --radius: ${ds.radii.button || ds.radii.values[0]?.value || "8px"};`);
      if (s.effects) ds.radii.values.forEach((r, i) => L.push(`  --radius-${i + 1}: ${r.value};`));
    }
    if (s.effects) ds.shadows.forEach((sh, i) => L.push(`  --shadow-${i + 1}: ${sh.value};`));
    if (s.motion) {
      ds.motion.durations.forEach((d, i) => L.push(`  --duration-${i + 1}: ${d.value};`));
      ds.motion.easings.forEach((e, i) => L.push(`  --ease-${i + 1}: ${e.value};`));
    }
    let out = `/* Design tokens from ${ds.source.url} (Killitz) */\n:root {\n${L.join("\n")}\n}`;
    if (s.colors && ds.colors.dark.length) out += `\n\n/* The site's own dark-mode variables */\n.dark {\n${ds.colors.dark.map((v) => `  ${v.name}: ${v.value};`).join("\n")}\n}`;
    return out;
  }

  function toTailwind(ds, subset = "all") {
    const s = sections(ds, subset);
    const L = [];
    if (s.colors) {
      for (const [k, v] of Object.entries(ds.colors.roles)) L.push(`  --color-${k}: ${v};`);
      ds.colors.palette.slice(0, 12).forEach((c, i) => L.push(`  --color-brand-${c.varName ? slug(c.varName.slice(2)) : `${c.name}-${i + 1}`}: ${c.value};`));
    }
    if (s.type) {
      L.push(`  --font-sans: ${fontStack(ds.typography.body)};`);
      if (ds.typography.heading !== ds.typography.body) L.push(`  --font-heading: ${fontStack(ds.typography.heading)};`);
      if (ds.typography.mono) L.push(`  --font-mono: ${fontStack(ds.typography.mono, "ui-monospace, monospace")};`);
      for (const t of ds.typography.scale) {
        L.push(`  --text-${slug(t.name)}: ${t.size};`);
        L.push(`  --text-${slug(t.name)}--line-height: ${t.lineHeight === "normal" ? "1.5" : t.lineHeight};`);
        L.push(`  --text-${slug(t.name)}--font-weight: ${t.weight};`);
        if (t.letterSpacing !== "normal") L.push(`  --text-${slug(t.name)}--letter-spacing: ${t.letterSpacing};`);
      }
    }
    if (s.spacing) L.push(`  --spacing: ${ds.spacing.base / 4 === 1 ? "0.25rem" : `${ds.spacing.base}px`};`);
    if (s.layout) {
      ds.layout.breakpoints.filter((b) => b.value.startsWith("min")).slice(0, 6).forEach((b, i) => L.push(`  --breakpoint-${["sm", "md", "lg", "xl", "2xl", "3xl"][i]}: ${b.value.split(" ")[1]};`));
      ds.layout.containers.slice(0, 3).forEach((c, i) => L.push(`  --container-site${i ? `-${i + 1}` : ""}: ${c.value};`));
    }
    if (s.effects || s.colors) ds.radii.values.forEach((r, i) => L.push(`  --radius-${["xs", "sm", "md", "lg", "xl", "2xl", "3xl", "full"][i] || i}: ${r.value};`));
    if (s.effects) ds.shadows.forEach((sh, i) => L.push(`  --shadow-${["xs", "sm", "md", "lg", "xl", "2xl"][i] || i}: ${sh.value};`));
    if (s.motion) {
      ds.motion.easings.forEach((e, i) => L.push(`  --ease-site-${i + 1}: ${e.value};`));
      ds.motion.durations.forEach((d, i) => L.push(`  --duration-site-${i + 1}: ${d.value};`));
    }
    return `/* Tailwind CSS v4 theme from ${ds.source.url} (Killitz). Put it in your global CSS after @import "tailwindcss". */\n@theme {\n${L.join("\n")}\n}`;
  }

  function toShadcn(ds) {
    const r = ds.colors.roles;
    const L = [
      ["background", r.background], ["foreground", r.foreground], ["card", r.background], ["card-foreground", r.foreground], ["popover", r.background], ["popover-foreground", r.foreground],
      ["primary", r.primary], ["primary-foreground", r["primary-foreground"]], ["secondary", r.secondary], ["secondary-foreground", r.foreground], ["muted", r.muted], ["muted-foreground", r["muted-foreground"]],
      ["accent", r.secondary], ["accent-foreground", r.foreground], ["destructive", "#dc2626"], ["border", r.border], ["input", r.border], ["ring", r.ring],
    ].map(([k, v]) => `  --${k}: ${v};`);
    L.push(`  --radius: ${ds.radii.button && !/9999/.test(ds.radii.button) ? ds.radii.button : ds.radii.values.find((x) => !/9999/.test(x.value))?.value || "0.625rem"};`);
    L.push(`  --font-sans: ${fontStack(ds.typography.body)};`);
    return `/* shadcn/ui theme from ${ds.source.url} (Killitz). Replace the :root block in app/globals.css. */\n:root {\n${L.join("\n")}\n}`;
  }

  function toJson(ds, subset = "all") {
    const s = sections(ds, subset);
    const tok = (type, value) => ({ $type: type, $value: value });
    const out = { $description: `Design tokens from ${ds.source.url}, scanned by Killitz` };
    if (s.colors) {
      out.color = Object.fromEntries(Object.entries(ds.colors.roles).map(([k, v]) => [k, tok("color", v)]));
      out.palette = Object.fromEntries(ds.colors.palette.slice(0, 24).map((c, i) => [c.varName ? slug(c.varName.slice(2)) : `${c.name}-${i + 1}`, tok("color", c.value)]));
    }
    if (s.type) {
      out.fontFamily = { body: tok("fontFamily", ds.typography.body), heading: tok("fontFamily", ds.typography.heading), ...(ds.typography.mono ? { mono: tok("fontFamily", ds.typography.mono) } : {}) };
      out.typography = Object.fromEntries(ds.typography.scale.map((t) => [slug(t.name), tok("typography", { fontFamily: t.family, fontSize: t.size, fontWeight: +t.weight || t.weight, lineHeight: t.lineHeight, letterSpacing: t.letterSpacing })]));
    }
    if (s.spacing) out.spacing = Object.fromEntries(ds.spacing.scale.map((v) => [v, tok("dimension", `${v}px`)]));
    if (s.effects || s.colors) out.radius = Object.fromEntries(ds.radii.values.map((r, i) => [i + 1, tok("dimension", r.value)]));
    if (s.effects) out.shadow = Object.fromEntries(ds.shadows.map((x, i) => [i + 1, tok("shadow", x.value)]));
    if (s.layout) out.layout = { containers: ds.layout.containers.map((c) => c.value), breakpoints: ds.layout.breakpoints.map((b) => b.value), grids: ds.layout.grids.map((g) => g.value) };
    if (s.motion) out.motion = { duration: Object.fromEntries(ds.motion.durations.map((d, i) => [i + 1, tok("duration", d.value)])), easing: Object.fromEntries(ds.motion.easings.map((e, i) => [i + 1, tok("cubicBezier", e.value)])) };
    if (subset === "all" || s.brand) out.$extensions = { brand: { name: ds.brand.name, themeColor: ds.brand.themeColor, logo: ds.brand.logo?.url || (ds.brand.logo ? "inline svg" : null) }, tech: ds.tech.map((t) => t.name) };
    return JSON.stringify(out, null, 2);
  }

  function summary(ds, subset = "all") {
    const s = sections(ds, subset);
    const L = [];
    if (s.brand) {
      L.push(`Brand: ${ds.brand.name || "(unnamed)"}${ds.brand.description ? ` — ${ds.brand.description.slice(0, 140)}` : ""}.`);
      L.push(`Brand colors: ${ds.brand.palette.join(", ")}${ds.brand.themeColor ? ` (theme-color ${ds.brand.themeColor})` : ""}. Logo: ${ds.brand.logo ? (ds.brand.logo.url || "inline SVG (in the kit)") : "not found"}.`);
    }
    if (s.colors) L.push(`Color roles: ${Object.entries(ds.colors.roles).map(([k, v]) => `${k} ${v}`).join(" · ")}.${ds.colors.dark.length ? ` The site defines ${ds.colors.dark.length} dark-mode color variables.` : ""}`);
    if (s.type) {
      L.push(`Fonts: body “${ds.typography.body}”, headings “${ds.typography.heading}”${ds.typography.mono ? `, code “${ds.typography.mono}”` : ""}. Root font size ${ds.typography.rootFontSize}.`);
      L.push(`Type scale (size / line-height / weight / tracking — sample):\n${ds.typography.scale.map((t) => `- ${t.name}: ${t.size} / ${t.lineHeight} / ${t.weight}${t.letterSpacing !== "normal" ? ` / ${t.letterSpacing}` : ""}${t.transform !== "none" ? ` / ${t.transform}` : ""} — “${t.sample}”`).join("\n")}`);
    }
    if (s.spacing) L.push(`Spacing: base ${ds.spacing.base}px; most used ${ds.spacing.scale.join(", ")} px.`);
    if (s.layout) L.push(`Layout: containers ${ds.layout.containers.map((c) => c.value).join(", ") || "none detected"}; breakpoints ${ds.layout.breakpoints.map((b) => b.value).join(", ") || "none"}; grids ${ds.layout.grids.slice(0, 4).map((g) => g.value).join(" | ") || "none"}.`);
    if (s.effects) L.push(`Shape: radii ${ds.radii.values.map((r) => r.value).join(", ")} (buttons ${ds.radii.button || "?"}); shadows ${ds.shadows.map((x) => x.value).join(" | ") || "none"}; borders ${ds.borders.map((b) => b.value).join(", ") || "none"}.`);
    if (s.motion) L.push(`Motion: durations ${ds.motion.durations.map((d) => d.value).join(", ") || "none"}; easings ${ds.motion.easings.map((e) => e.value).join(", ") || "none"}.`);
    if (subset === "all") L.push(`Built with: ${ds.tech.map((t) => `${t.name}${t.version ? ` ${t.version}` : ""}`).join(", ") || "unknown"}.`);
    return L.join("\n");
  }

  function toPrompt(ds, mode = "apply", subset = "all") {
    const head =
      mode === "apply"
        ? `# Apply this design system to my project\n\nI scanned ${ds.source.url}${ds.source.pages.length > 1 ? ` (${ds.source.pages.length} pages)` : ""} with Killitz. Apply its ${subset === "all" ? "visual language" : subset} to my existing project. Keep my content, routes, components and behaviour; change only how it looks: put the tokens below into the theme (globals.css / Tailwind @theme / shadcn variables), load the same fonts (or the closest Google Fonts), then restyle components to use the tokens — buttons, inputs, cards, navigation, headings and body text — so the result reads as the same brand. Don't copy their logo, wording or images; use mine.`
        : `# Start a new project with this design system\n\nI scanned ${ds.source.url}${ds.source.pages.length > 1 ? ` (${ds.source.pages.length} pages)` : ""} with Killitz. Set up a new Next.js (App Router, TypeScript) project with Tailwind CSS v4 and shadcn/ui that uses this design system from the start: add the theme below to app/globals.css, load the fonts with next/font, map the shadcn variables, and build a small starter (layout with header and footer, a hero, a feature grid, a pricing section and a contact form) to show the system off. Use placeholder brand and copy — not theirs.`;
    return [
      head,
      `## Summary\n${summary(ds, subset)}`,
      `## Tailwind v4 theme\n\`\`\`css\n${toTailwind(ds, subset)}\n\`\`\``,
      subset === "all" || subset === "colors" ? `## shadcn/ui variables\n\`\`\`css\n${toShadcn(ds)}\n\`\`\`` : "",
      subset === "all" && ds.tech.length ? `## Their stack (for reference)\n${ds.tech.map((t) => `- ${t.name}${t.version ? ` ${t.version}` : ""} — ${t.category}${t.evidence ? ` (${t.evidence})` : ""}`).join("\n")}` : "",
      subset === "all" && ds.typography.faces.length ? `## Font files\n${[...new Set(ds.typography.faces.map((f) => `${f.family} ${f.weight} ${f.style}`))].slice(0, 12).map((f) => `- ${f}`).join("\n")}\nThe asset kit has the files; check each font's licence before shipping it, or use the closest Google Font.` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  function exportDesign(ds, format, subset = "all") {
    if (format === "css") return toCss(ds, subset);
    if (format === "tailwind") return toTailwind(ds, subset);
    if (format === "shadcn") return toShadcn(ds);
    if (format === "json") return toJson(ds, subset);
    if (format === "summary") return summary(ds, subset);
    if (format === "prompt-new") return toPrompt(ds, "new", subset);
    return toPrompt(ds, "apply", subset);
  }

  window.KZTokens = { scanPage, finalize, exportDesign, contrast };
})();
