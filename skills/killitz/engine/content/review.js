// Killitz design check: looks at your own page the way a careful UI designer would. Every finding is measured on the
// page and says what is off, why it matters (with your numbers), and the exact value to change. No AI and no network.
(() => {
  if (globalThis.KZReview) return;

  const WCAG = "https://www.w3.org/WAI/WCAG22/Understanding/";
  const GROUPS = { read: "Reading", order: "Hierarchy", space: "Spacing", same: "Consistency", use: "Using it", media: "Pictures", motion: "Motion", fit: "Screen sizes" };
  // Every rule the check looks at, so the list of what passed is as clear as the list of what didn't.
  const RULES = {
    contrast: ["read", "Text stands out from its background", "contrast-minimum"],
    tiny: ["read", "No text is too small to read"],
    measure: ["read", "Lines are a comfortable length", "visual-presentation"],
    leading: ["read", "Lines have room between them", "text-spacing"],
    cut: ["read", "No words are cut off"],
    h1: ["order", "One main headline", "info-and-relationships"],
    levels: ["order", "Headings go down one step at a time", "info-and-relationships"],
    scale: ["order", "The headline is clearly the biggest text"],
    cta: ["order", "One main button at a time"],
    grid: ["space", "Spacing comes from one set of steps"],
    align: ["space", "Edges line up"],
    cards: ["space", "Cards in a row have the same padding and corners"],
    sections: ["space", "Sections have the same space above and below"],
    sizes: ["same", "A small set of text sizes"],
    fonts: ["same", "Two or three fonts at most"],
    colors: ["same", "No colors that are almost the same"],
    radii: ["same", "A small set of corner sizes"],
    buttons: ["same", "Buttons share their heights"],
    tap: ["use", "Buttons and links are big enough to hit", "target-size-minimum"],
    labels: ["use", "Every field has a label", "labels-or-instructions"],
    names: ["use", "Icon buttons have a name", "name-role-value"],
    focus: ["use", "You can see where the keyboard is", "focus-visible"],
    alt: ["media", "Pictures have a description", "non-text-content"],
    stretched: ["media", "Pictures keep their shape"],
    blurry: ["media", "Pictures are sharp"],
    broken: ["media", "Every picture loads"],
    calm: ["motion", "People who ask for less motion get less", "animation-from-interactions"],
    slow: ["motion", "Hover effects feel instant"],
    sideways: ["fit", "Nothing scrolls sideways", "reflow"],
    viewport: ["fit", "The page is set up for phones", "reflow"],
  };
  const LEVELS = { fix: "Fix first", better: "Improve", polish: "Polish" };

  // ---------- small measures ----------
  let pen;
  const cache = new Map();
  /** Any CSS color as [r, g, b, a], through a canvas, so oklch() and the like work too. */
  function rgba(v) {
    if (cache.has(v)) return cache.get(v);
    const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(v || "");
    let out;
    if (m) out = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    else {
      pen ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = "rgba(0,0,0,0)";
      pen.fillStyle = v;
      pen.fillRect(0, 0, 1, 1);
      const d = pen.getImageData(0, 0, 1, 1).data;
      out = [d[0], d[1], d[2], d[3] / 255];
    }
    cache.set(v, out);
    return out;
  }
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const hex = (c) => `#${c.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`;
  const light = (c) => c.slice(0, 3).map((x) => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => {
    const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  /** The nearest color that can be read: the same one, moved toward black or white only as far as needed. */
  function readable(text, bg, need) {
    let best = null;
    for (const end of [[0, 0, 0], [255, 255, 255]])
      for (let k = 0.02; k <= 1.001; k += 0.02) {
        const c = text.slice(0, 3).map((x, i) => Math.round(x + (end[i] - x) * k)).concat(1);
        if (contrast(c, bg) < need) continue;
        if (!best || k < best.k) best = { k, c };
        break;
      }
    return best && hex(best.c);
  }
  // CIE Lab distance: about 2 is where most eyes start to see a difference.
  const lab = (c) => {
    const [r, g, b] = c.slice(0, 3).map((x) => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)];
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const apart = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));
  const px = (v) => `${Math.round(v * 10) / 10}px`;
  const listed = (a, max = 4) => (a.length > max ? `${a.slice(0, max).join(", ")} and ${a.length - max} more` : a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : a[0] || "");
  const words = (el, max = 42) => {
    const t = (el.innerText || el.getAttribute?.("aria-label") || el.getAttribute?.("alt") || "").trim().replace(/\s+/g, " ");
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  };
  const tally = (list, key) => {
    const m = new Map();
    for (const x of list) {
      const k = key(x);
      if (k == null) continue;
      (m.get(k) || m.set(k, []).get(k)).push(x);
    }
    return [...m].sort((a, b) => b[1].length - a[1].length);
  };
  /** A selector that finds this element again, as short as it can be. */
  function selectorOf(el) {
    const one = (s) => { try { return document.querySelectorAll(s).length === 1; } catch { return false; } };
    if (el === document.documentElement) return "html";
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
      if (n.id && !/[:_]|\d{3}|^radix|^headlessui/.test(n.id) && one(`#${CSS.escape(n.id)}`)) return [`#${CSS.escape(n.id)}`, ...parts].join(" > ");
      const twins = [...(n.parentElement?.children || [])].filter((x) => x.localName === n.localName);
      parts.unshift(`${n.localName}${twins.length > 1 ? `:nth-of-type(${twins.indexOf(n) + 1})` : ""}`);
      if (one(parts.join(" > "))) return parts.join(" > ");
    }
    return parts.join(" > ");
  }

  // ---------- reading the page ----------
  /** Everything on the page that can be seen, measured once. */
  function read(root) {
    const host = document.getElementById("killitz-host");
    const all = [];
    const gone = new Set(); // elements inside something that isn't shown
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (all.length > 9000) break;
      if (el === host || el.closest("[data-kz-preview], script, style, template, noscript, nextjs-portal, [aria-hidden=true] svg *")) continue;
      if (el.parentElement && gone.has(el.parentElement)) { gone.add(el); continue; }
      const cs = getComputedStyle(el);
      if (cs.display === "none" || +cs.opacity === 0) { gone.add(el); continue; }
      const r = el.getBoundingClientRect();
      if (cs.visibility === "hidden" || r.width < 1 || r.height < 1) continue;
      // Words only for screen readers are not a design problem.
      if ((r.width <= 1 || r.height <= 1) && cs.position === "absolute") continue;
      if (/inset\(50%\)|rect\(0/.test(cs.clipPath + cs.clip)) { gone.add(el); continue; }
      const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).map((n) => n.data.trim()).join(" ").replace(/\s+/g, " ");
      all.push({ el, cs, r, own, size: parseFloat(cs.fontSize) });
    }
    return all;
  }
  /** The solid color behind an element, or null when a picture or a gradient is there and only an eye can tell. */
  function behind(el, pictures) {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage !== "none" && !/^linear-gradient\((rgba?\([^)]+\)), \1\)$/.test(cs.backgroundImage)) return null;
      const c = rgba(cs.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 0.999) break;
      if (cs.position === "fixed" && n !== el && c[3] < 1) return null; // a see-through bar: whatever scrolls under it
    }
    const r = el.getBoundingClientRect();
    const solid = layers.at(-1)?.[3] >= 0.999 ? layers.length : 0;
    // A picture lying under the words, beside them in the page's code. A card with its own solid color covers it.
    for (const p of pictures) if (p.el !== el && !p.el.contains(el) && !el.contains(p.el) && p.r.left < r.right - 2 && p.r.right > r.left + 2 && p.r.top < r.bottom - 2 && p.r.bottom > r.top + 2 && !(solid && !coveredBy(el, p.el))) return null;
    let c = [255, 255, 255, 1];
    if (!solid) c = rgba(getComputedStyle(document.documentElement).backgroundColor)[3] ? rgba(getComputedStyle(document.documentElement).backgroundColor) : /dark/.test(getComputedStyle(document.documentElement).colorScheme) && !/light/.test(getComputedStyle(document.documentElement).colorScheme) ? [18, 18, 18, 1] : c;
    for (const l of layers.reverse()) c = over(l, c);
    return c;
  }
  /** True when the nearest solid box around `el` also holds the picture, so the picture can show between them. */
  function coveredBy(el, picture) {
    for (let n = el; n; n = n.parentElement) if (rgba(getComputedStyle(n).backgroundColor)[3] >= 0.999) return n.contains(picture);
    return true;
  }
  /** A link among words that aren't links. Its size is the size of the text, and that is fine. */
  function inSentence(el) {
    let block = el.parentElement;
    while (block.parentElement && getComputedStyle(block).display === "inline") block = block.parentElement;
    const len = (n) => (n.textContent || "").replace(/\s+/g, "").length;
    return len(block) - [...block.querySelectorAll("a, button")].reduce((s, a) => s + len(a), 0) > 8;
  }
  const HIT = "a[href], button, [role=button], [role=tab], [role=switch], [role=checkbox], input:not([type=hidden]), select, textarea, summary";

  // ---------- the check ----------
  /** Looks at the page. Returns { findings, passed, of, width }, the most important first. */
  function check(root = document.body) {
    const all = read(root);
    const text = all.filter((x) => x.own);
    const found = [];
    const phone = innerWidth < 600;
    const add = (rule, level, title, why, fix, places, more = {}) => {
      const els = [...new Set(places.map((p) => p.el || p))].filter((e) => e?.isConnected);
      found.push({ rule, group: RULES[rule][0], level, title, why, fix, els, link: RULES[rule][2] ? `${WCAG}${RULES[rule][2]}.html` : "", ...more });
    };
    const pictures = all.filter((x) => (/^(img|video|canvas|picture)$/.test(x.el.localName) || (x.el.localName === "svg" && x.r.width > 200) || /url\(/.test(x.cs.backgroundImage)) && x.r.width > 60 && x.r.height > 40);
    const docTop = scrollY;

    // --- Reading ---
    const pairs = new Map();
    for (const x of text) {
      if (/transparent|rgba\(0, 0, 0, 0\)/.test(x.cs.webkitTextFillColor) || /text/.test(x.cs.backgroundClip + x.cs.webkitBackgroundClip)) continue;
      if (x.el.closest("[disabled], [aria-disabled=true], [aria-hidden=true]") || !/[\p{L}\p{N}]/u.test(x.own) || (/^\d+$/.test(x.own) && x.el.closest("pre, code"))) continue;
      const bg = behind(x.el, pictures);
      if (!bg) continue;
      let fade = 1, moving = false;
      for (let n = x.el; n; n = n.parentElement) {
        const o = +getComputedStyle(n).opacity;
        fade *= o;
        // Half visible because a script or an animation is still bringing it in: not how it ends up.
        if (o < 1 && ((n.style?.opacity && n.style.opacity !== "1") || n.getAnimations().some((a) => a.playState === "running"))) moving = true;
      }
      if (moving) continue;
      const own = rgba(x.cs.color);
      const fg = over([own[0], own[1], own[2], own[3] * fade], bg);
      const big = x.size >= 24 || (x.size >= 18.66 && +x.cs.fontWeight >= 700);
      const need = big ? 3 : 4.5;
      const ratio = contrast(fg, bg);
      if (ratio >= need - 0.05 || ratio < 1.25) continue; // the same color as its background: hidden on purpose, or still on its way in
      const k = `${hex(fg)} ${hex(bg)} ${need}`;
      const p = pairs.get(k) || pairs.set(k, { fg, bg, need, ratio, list: [], from: Math.round(x.size) }).get(k);
      p.list.push(x);
    }
    for (const p of [...pairs.values()].sort((a, b) => a.ratio - b.ratio || b.list.length - a.list.length).slice(0, 8)) {
      const was = Math.floor(p.ratio * 10) / 10;
      // Light words on a colored button: the button gets darker, the words stay light.
      const button = Math.max(...p.bg) - Math.min(...p.bg.slice(0, 3)) > 60 && Math.min(...p.fg.slice(0, 3)) > 200;
      const to = readable(button ? p.bg : p.fg, button ? p.fg : p.bg, p.need + 0.1);
      add("contrast", p.ratio < p.need * 0.67 ? "fix" : p.ratio > p.need * 0.93 ? "polish" : "better", `“${words(p.list[0].el, 28) || p.list[0].own.slice(0, 28)}” is hard to read`,
        `The text is ${hex(p.fg)} on ${hex(p.bg)}, a contrast of ${was}:1. ${p.need === 3 ? "Large text" : "Text this size"} needs ${p.need}:1, or people with weaker eyes, a cheap screen or sun on it can't read it.`,
        to && button ? `Make the background darker: ${hex(p.bg)} to ${to}. The text can stay ${hex(p.fg)}.` : to ? `Change the text color ${hex(p.fg)} to ${to}.` : `Change the background: no text color in this tone reaches ${p.need}:1 on ${hex(p.bg)}.`, p.list, { css: to && !button ? { color: to } : null });
    }
    const min = 12;
    const tiny = text.filter((x) => x.size < min - 0.01 && x.own.length > 2 && !x.el.closest("sup, sub, svg, [aria-hidden=true], kbd"));
    if (tiny.length) {
      const least = Math.min(...tiny.map((x) => x.size));
      add("tiny", least < 10 ? "fix" : "better", `${tiny.length > 1 ? `${tiny.length} texts are` : "One text is"} smaller than ${min}px`, `The smallest is ${px(least)}. Below ${min}px letters blur together, and on a phone people have to zoom in.`, `Make small text at least ${min}px, and running text 16px.`, tiny, { css: { "font-size": `${min}px` } });
    }
    const paras = text.filter((x) => x.own.length > 90 && /^(block|list-item|flex|inline-block)$/.test(x.cs.display) && x.r.height > x.size * 2 && x.size < 28);
    const perLine = (x) => {
      const lh = parseFloat(x.cs.lineHeight) || x.size * 1.2;
      return { lh, chars: Math.round((x.el.innerText || x.own).length / Math.max(1, Math.round((x.r.height - parseFloat(x.cs.paddingTop) - parseFloat(x.cs.paddingBottom)) / lh))), widest: Math.round((x.r.width - parseFloat(x.cs.paddingLeft) - parseFloat(x.cs.paddingRight)) / (x.size * 0.5)) };
    };
    const long = paras.filter((x) => perLine(x).widest > 95 && perLine(x).chars > 85);
    if (long.length) {
      const most = Math.max(...long.map((x) => perLine(x).chars));
      add("measure", "better", `${long.length > 1 ? `${long.length} paragraphs have` : "A paragraph has"} very long lines`, `About ${most} characters fit on one line. Above 80 the eye loses its place on the way back to the next line.`, `Limit the paragraph's width with max-width: 65ch.`, long, { css: { "max-width": "65ch" } });
    }
    const tight = paras.filter((x) => perLine(x).lh / x.size < 1.28);
    if (tight.length) add("leading", "better", `Lines are packed too close`, `The line height is ${(perLine(tight[0]).lh / tight[0].size).toFixed(2)} at ${px(tight[0].size)}. Running text needs about 1.5, or the lines run into each other.`, `Set line-height: 1.5 on running text.`, tight, { css: { "line-height": "1.5" } });
    const cut = text.filter((x) => {
      if (!/hidden|clip/.test(x.cs.overflow) || x.cs.textOverflow === "ellipsis" || x.cs.webkitLineClamp !== "none" || x.el.closest("[aria-hidden=true], [class*=marquee], [class*=ticker]")) return false;
      return x.el.scrollWidth > x.el.clientWidth + 3 || x.el.scrollHeight > x.el.clientHeight + x.size * 0.6;
    });
    if (cut.length) add("cut", "fix", `Words are cut off`, `“${words(cut[0].el, 40)}” is ${px(cut[0].el.scrollWidth > cut[0].el.clientWidth + 3 ? cut[0].el.scrollWidth - cut[0].el.clientWidth : cut[0].el.scrollHeight - cut[0].el.clientHeight)} bigger than its box, so part of it can't be seen.`, `Let the box grow (height: auto, min-height in place of height), or end the line with text-overflow: ellipsis.`, cut);

    // --- Hierarchy ---
    const heads = all.filter((x) => /^h[1-6]$/.test(x.el.localName) && words(x.el));
    const h1 = heads.filter((x) => x.el.localName === "h1");
    const biggest = [...text].filter((x) => x.own.length > 3 && !x.el.closest("[aria-hidden=true]")).sort((a, b) => b.size - a.size)[0];
    if (!h1.length && text.length > 5) add("h1", "better", "The page has no main headline", `There is no <h1>. Search engines and screen readers use it to say what the page is about.`, `Make “${biggest ? biggest.own.slice(0, 40) : "the main headline"}” the <h1>.`, biggest ? [biggest] : []);
    if (h1.length > 1) add("h1", "polish", `${h1.length} main headlines`, `Every <h1> says “this is what the page is about”. With ${h1.length} of them, none does.`, `Keep the first <h1> and make the others <h2>.`, h1);
    const skips = heads.filter((x, i) => i && +x.el.localName[1] > +heads[i - 1].el.localName[1] + 1);
    if (skips.length) add("levels", "polish", `Headings skip a level`, `“${words(skips[0].el, 30)}” is an <${skips[0].el.localName}> right after an <${heads[heads.indexOf(skips[0]) - 1].el.localName}>. Someone who moves through the page by headings thinks a part is missing.`, `Use the next level down. Set the size with CSS, not with the tag.`, skips);
    const sizeOf = (x) => Math.max(x.size, ...[...x.el.querySelectorAll("*")].filter((n) => n.innerText?.trim()).slice(0, 12).map((n) => parseFloat(getComputedStyle(n).fontSize)));
    const body = tally(text.filter((x) => x.own.length > 40), (x) => Math.round(x.size))[0]?.[0] || 16;
    const lead = h1[0] || heads[0];
    if (lead && sizeOf(lead) < body * 1.5 && lead.r.top + docTop < innerHeight * 1.2) add("scale", "better", `The headline doesn't lead`, `It is ${px(sizeOf(lead))} and the text is ${body}px, only ${(sizeOf(lead) / body).toFixed(1)}× bigger. People scan before they read, and nothing tells them where to start.`, `Make it at least ${Math.round(body * 2)}px${phone ? "" : `, or ${Math.round(body * 3)}px on a landing page`}, with a tighter line height (1.1).`, [lead], { css: { "font-size": `${Math.round(body * 2.25)}px`, "line-height": "1.1" } });
    const filled = all.filter((x) => {
      if (!x.el.matches("button, a[href], [role=button], input[type=submit]") || x.r.height < 26 || x.r.height > 76 || x.r.width > 420 || x.r.width < 56) return false;
      const c = rgba(x.cs.backgroundColor);
      const [mx, mn] = [Math.max(...c.slice(0, 3)), Math.min(...c.slice(0, 3))];
      return c[3] > 0.8 && (mx - mn > 60 || mx < 60);
    });
    const strong = tally(filled, (x) => hex(rgba(x.cs.backgroundColor)));
    // Main buttons that ask for different things, seen at the same moment, outside lists of the same card.
    const main = (strong[0]?.[1] || []).filter((x) => !x.el.closest("header, nav, footer, [role=tablist], li, [role=group], form"));
    let crowd = [];
    for (const a of main) {
      const view = main.filter((b) => b.r.top >= a.r.top && b.r.bottom - a.r.top < innerHeight * 0.7);
      const kinds = new Map(view.map((b) => [words(b.el).toLowerCase(), b]));
      if (kinds.size > crowd.length) crowd = [...kinds.values()];
    }
    if (crowd.length > 2 && new Set(crowd.map((x) => Math.round(x.r.top))).size > 1) add("cta", "better", `${crowd.length} main buttons compete`, `${listed(crowd.map((x) => `“${words(x.el, 20)}”`), 3)} look equally important on one screen. When everything calls, nobody knows what to click.`, `Keep the filled style for one of them. Give the others an outline or make them plain links.`, crowd);

    // --- Spacing ---
    const gaps = [];
    for (const x of all) {
      if (x.el.closest("svg, pre, code, table, [aria-hidden=true]")) continue;
      for (const k of ["paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "marginTop", "marginBottom", "rowGap", "columnGap"]) {
        const v = parseFloat(x.cs[k]);
        if (v >= 5 && v <= 160 && !/em$/.test(k)) gaps.push({ x, k, v: Math.round(v * 10) / 10 });
      }
    }
    if (gaps.length > 30) {
      const off = gaps.filter((g) => Number.isInteger(g.v) && g.v % 2 === 1);
      const steps = new Set(gaps.filter((g) => g.v % 4 === 0).map((g) => g.v));
      if (off.length > 4 && off.length / gaps.length > 0.12) {
        const top = tally(off, (g) => g.v).slice(0, 4);
        const near = (v) => [...steps].sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0] ?? Math.round(v / 4) * 4;
        add("grid", "polish", "Spacing looks random in places", `${Math.round((off.length / gaps.length) * 100)}% of the spaces are odd values such as ${listed(top.map(([v]) => `${v}px`))}. Spaces that follow one set of steps (4, 8, 12, 16, 24, 32…) make a page look calm.`, `Move them to the nearest step: ${top.map(([v]) => `${v}px → ${near(v)}px`).join(", ")}.`, top.flatMap(([, l]) => l.slice(0, 4).map((g) => g.x)));
      }
    }
    // Text blocks whose left edges almost line up, inside the same container.
    const starts = tally(heads.concat(paras).filter((x) => /^(start|left|-webkit-auto)$/.test(x.cs.textAlign) && x.r.width > 120), (x) => x.el.closest("section, main, article, body"));
    const crooked = [];
    for (const [, list] of starts) {
      const lefts = tally(list, (x) => Math.round(x.r.left));
      if (lefts[0]?.[1].length < 2) continue;
      for (const [v, l] of lefts.slice(1)) if (Math.abs(v - lefts[0][0]) >= 2 && Math.abs(v - lefts[0][0]) <= 7) crooked.push({ x: l[0], by: v - lefts[0][0], mate: lefts[0][1][0] });
    }
    if (crooked.length) add("align", "better", `${crooked.length > 1 ? `${crooked.length} texts don't` : "A text doesn't"} quite line up`, `“${words(crooked[0].x.el, 30)}” starts ${Math.abs(crooked[0].by)}px ${crooked[0].by > 0 ? "right" : "left"} of “${words(crooked[0].mate.el, 24)}”. A gap this small looks like a mistake, not a choice.`, `Start both at the same left edge.`, crooked.map((c) => c.x));
    const uneven = [], corners = [];
    for (const x of all) {
      const kids = [...x.el.children].filter((k) => k !== document.getElementById("killitz-host"));
      if (kids.length < 2 || kids.length > 12 || !/grid|flex/.test(x.cs.display)) continue;
      const cards = kids.map((k) => ({ el: k, cs: getComputedStyle(k), r: k.getBoundingClientRect() })).filter((c) => c.r.width > 140 && c.r.height > 80 && (parseFloat(c.cs.borderTopWidth) > 0 || c.cs.boxShadow !== "none" || rgba(c.cs.backgroundColor)[3] > 0.05));
      if (cards.length < 3 || cards.length !== kids.length || new Set(kids.map((k) => k.localName)).size > 1) continue;
      for (const [out, get] of [[uneven, (c) => c.cs.padding], [corners, (c) => c.cs.borderRadius]]) {
        const kinds = tally(cards, get);
        if (kinds.length > 1 && kinds[0][1].length > cards.length / 2) out.push({ usual: kinds[0][0], odd: kinds.slice(1).flatMap(([v, l]) => l.map((c) => ({ ...c, v }))) });
      }
    }
    for (const [list, what, prop] of [[uneven, "padding", "padding"], [corners, "corners", "border-radius"]])
      if (list.length) add("cards", "better", `Cards side by side have different ${what}`, `Most of them have ${list[0].usual}, but “${words(list[0].odd[0].el, 24)}” has ${list[0].odd[0].v}. Next to each other the difference shows.`, `Set ${prop}: ${list[0].usual} on all of them.`, list.flatMap((l) => l.odd), { css: { [prop]: list[0].usual } });
    const secs = all.filter((x) => x.el.localName === "section" && x.r.width > innerWidth * 0.6 && x.r.height > 160 && !x.el.parentElement.closest("section"));
    if (secs.length > 3) {
      const kinds = tally(secs, (x) => `${Math.round(parseFloat(x.cs.paddingTop))}/${Math.round(parseFloat(x.cs.paddingBottom))}`);
      const padded = kinds.filter(([k]) => k !== "0/0");
      if (padded.length > 3 && padded.length > secs.length * 0.6) {
        const usual = tally(secs.flatMap((x) => [Math.round(parseFloat(x.cs.paddingTop)), Math.round(parseFloat(x.cs.paddingBottom))]).filter((v) => v > 24), (v) => v)[0]?.[0] || 96;
        add("sections", "polish", "Every section has its own spacing", `${secs.length} sections use ${padded.length} different paddings (${listed(padded.map(([k]) => k.replace("/", " and ") + "px"), 3)}). An even rhythm shows where one part ends and the next begins.`, `Use one value for all, such as ${usual}px above and below, and a second one for small sections.`, secs);
      }
    }

    // --- Consistency ---
    const sizes = tally(text.filter((x) => !x.el.closest("svg, pre, code")), (x) => Math.round(x.size * 2) / 2);
    if (sizes.length > 9) {
      const rare = sizes.filter(([, l]) => l.length <= 2);
      add("sizes", sizes.length > 13 ? "better" : "polish", `${sizes.length} different text sizes`, `The page uses ${sizes.map(([v]) => v).sort((a, b) => a - b).join(", ")}px. Most designs need 6 to 8. With more, sizes look accidental and the order of importance blurs.`, `Keep the ${Math.min(7, sizes.length)} most used and move the rest to the nearest one.`, (rare.length ? rare : sizes.slice(7)).flatMap(([, l]) => l));
    }
    const fams = tally(text, (x) => x.cs.fontFamily.split(",")[0].replace(/["']/g, "").trim()).filter(([f, l]) => !/mono|code|courier|icon|emoji|symbol/i.test(f) && l.length > 1);
    if (fams.length > 3) add("fonts", "better", `${fams.length} fonts on one page`, `${listed(fams.map(([f]) => f))}. Each one has its own voice, and each has to be downloaded before the text shows.`, `Keep one for headings and one for text. ${fams[0][0]} is used the most.`, fams.slice(2).flatMap(([, l]) => l));
    const inks = tally(text.map((x) => ({ ...x, c: rgba(x.cs.color) })).filter((x) => x.c[3] === 1), (x) => hex(x.c));
    const fills = tally(all.map((x) => ({ ...x, c: rgba(x.cs.backgroundColor) })).filter((x) => x.c[3] === 1 && x.r.width > 30), (x) => hex(x.c));
    const twins = [];
    for (const list of [inks, fills])
      for (let i = 0; i < Math.min(24, list.length); i++)
        for (let j = i + 1; j < Math.min(24, list.length); j++) {
          const d = apart(list[i][1][0].c, list[j][1][0].c);
          // Surfaces are often a hair apart on purpose. Text colors are not.
          if (d > 0 && d < (list === inks ? 3 : 1.2)) twins.push({ keep: list[i], drop: list[j] });
        }
    // a → b and b → c means a → c.
    const final = (t) => { const next = twins.find((o) => o !== t && o.drop[0] === t.keep[0]); return next ? final(next) : t.keep; };
    for (const t of twins) t.to = final(t)[0];
    for (let i = twins.length - 1; i >= 0; i--) if (twins.findIndex((t) => t.drop[0] === twins[i].drop[0]) < i) twins.splice(i, 1);
    if (twins.length > 1 || twins.some((t) => t.drop[1].length > 2)) add("colors", "polish", `${twins.length > 1 ? `${twins.length} pairs of colors are` : "Two colors are"} almost the same`, `${listed(twins.map((t) => `${t.drop[0]} and ${t.to}`), 3)} can hardly be told apart. Usually one was typed by hand in place of the theme color.`, twins.slice(0, 5).map((t) => `${t.drop[0]} → ${t.to}`).join(", ") + ".", twins.flatMap((t) => t.drop[1]));
    const rounds = tally(all.filter((x) => x.r.width > 24 && x.r.height > 18 && !x.el.closest("svg") && (rgba(x.cs.backgroundColor)[3] > 0.05 || parseFloat(x.cs.borderTopWidth) > 0 || /^(img|video)$/.test(x.el.localName))), (x) => {
      const v = parseFloat(x.cs.borderTopLeftRadius);
      return v > 0 && !/%/.test(x.cs.borderTopLeftRadius) && v < Math.min(x.r.width, x.r.height) / 2 - 1 ? Math.round(v) : null;
    });
    if (rounds.length > 5) add("radii", "polish", `${rounds.length} different corner sizes`, `Corners of ${rounds.map(([v]) => v).sort((a, b) => a - b).join(", ")}px are on one page. Two or three (small for buttons, larger for cards) look like one family.`, `Keep ${listed(rounds.slice(0, 3).map(([v]) => `${v}px`))} and move the rest to the nearest one.`, rounds.slice(3).flatMap(([, l]) => l));
    const btns = all.filter((x) => x.el.matches("button, a[href], [role=button], input[type=submit]") && x.r.height >= 26 && x.r.height <= 72 && x.r.width >= 56 && x.r.width < 420 && words(x.el, 60) && words(x.el, 60).length < 32 && (rgba(x.cs.backgroundColor)[3] > 0.05 || parseFloat(x.cs.borderTopWidth) > 0) && !x.el.closest("[role=tablist]"));
    const tall = tally(btns, (x) => Math.round(x.r.height));
    if (tall.length > 4) add("buttons", "better", `Buttons come in ${tall.length} heights`, `They are ${tall.map(([v]) => v).sort((a, b) => a - b).join(", ")}px tall. Two or three sizes are enough, and side by side a few pixels show.`, `Use ${listed(tall.slice(0, 3).map(([v]) => v).sort((a, b) => a - b).map((v) => `${v}px`))} and change the rest.`, tall.slice(3).flatMap(([, l]) => l));

    // --- Using it ---
    const hits = all.filter((x) => x.el.matches(HIT));
    const small = hits.filter((x) => {
      if (Math.min(x.r.width, x.r.height) >= 23.5 || x.el.matches("input[type=radio], input[type=checkbox], input[type=range], input[type=file]")) return false;
      if (x.cs.display === "inline" && inSentence(x.el)) return false;
      if (x.el.querySelector("img, svg, h1, h2, h3") && x.r.height < 4) return false;
      // A bigger area can be drawn by a pseudo-element.
      for (const s of ["::before", "::after"]) {
        const p = getComputedStyle(x.el, s);
        if (p.content !== "none" && p.position === "absolute" && parseFloat(p.width) >= 24 && parseFloat(p.height) >= 24) return false;
      }
      // Small is fine with room around it: no other target within 24px of its middle.
      const [cx, cy] = [x.r.left + x.r.width / 2, x.r.top + x.r.height / 2];
      return phone || Math.min(x.r.width, x.r.height) < 16 || hits.some((o) => o.el !== x.el && !o.el.contains(x.el) && !x.el.contains(o.el) && Math.hypot(Math.max(o.r.left - cx, 0, cx - o.r.right), Math.max(o.r.top - cy, 0, cy - o.r.bottom)) < 12);
    });
    if (small.length) {
      const s = [...small].sort((a, b) => a.r.width * a.r.height - b.r.width * b.r.height)[0];
      add("tap", phone || small.some((x) => Math.min(x.r.width, x.r.height) < 16) ? "fix" : "better", `${small.length > 1 ? `${small.length} buttons or links are` : "A button or link is"} hard to hit`, `${words(s.el, 24) ? `“${words(s.el, 24)}”` : "The smallest"} is ${Math.round(s.r.width)}×${Math.round(s.r.height)}px. A fingertip covers about 44px, so people miss it or hit the one next to it.`, `Give it padding until it is at least 24px tall and wide, and 44px on a phone. The icon or text can stay the same size.`, small, { css: small.some((x) => rgba(x.cs.backgroundColor)[3] > 0.05) ? null : { display: "inline-flex", "align-items": "center", "justify-content": "center", "min-height": phone ? "44px" : "24px", "min-width": phone ? "44px" : "24px" } });
    }
    const nameless = all.filter((x) => x.el.matches("input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea") && !x.el.labels?.length && !x.el.getAttribute("aria-label") && !x.el.getAttribute("aria-labelledby") && !x.el.title);
    if (nameless.length) add("labels", "fix", `${nameless.length > 1 ? `${nameless.length} fields have` : "A field has"} no label`, `${nameless[0].el.placeholder ? `“${nameless[0].el.placeholder.slice(0, 30)}” is only a placeholder. It disappears as soon as someone types, and then nothing says what the field is for.` : "Nothing says what to type, and a screen reader only says “edit text”."}`, `Add a <label> above the field${nameless[0].el.placeholder ? ", and keep the placeholder for an example" : ""}.`, nameless);
    const silent = hits.filter((x) => x.el.matches("a[href], button, [role=button]") && !words(x.el) && !x.el.getAttribute("aria-label") && !x.el.getAttribute("aria-labelledby") && !x.el.title && !x.el.querySelector("img[alt]:not([alt='']), svg title, [aria-label]") && !(x.el.textContent || "").trim());
    if (silent.length) add("names", "better", `${silent.length > 1 ? `${silent.length} icon buttons have` : "An icon button has"} no name`, `${silent.length > 1 ? "They show" : "It shows"} only an icon. A screen reader says “button” and nothing else, and people who don't know the icon have to guess.`, `Add an aria-label that says what it does, such as aria-label="Open menu".`, silent);
    const nofocus = focusRules();
    if (nofocus && hits.length > 1) add("focus", "better", "The keyboard's place is invisible", `Your CSS removes the outline (${nofocus.slice(0, 70)}) and nothing takes its place. Someone who uses Tab can't see where they are.`, `Add :focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }`, []);

    // --- Pictures ---
    const imgs = all.filter((x) => x.el.localName === "img");
    const noAlt = imgs.filter((x) => !x.el.hasAttribute("alt") && !x.el.closest("[aria-hidden=true]") && x.r.width > 8);
    if (noAlt.length) add("alt", "better", `${noAlt.length > 1 ? `${noAlt.length} pictures have` : "A picture has"} no description`, `Without alt text a screen reader reads the file name (“${(noAlt[0].el.currentSrc || noAlt[0].el.src).split("/").pop().split("?")[0].slice(0, 30)}”), and nothing shows if the picture fails to load.`, `Add alt="…" that says what the picture shows, or alt="" when it is only decoration.`, noAlt);
    const bad = imgs.filter((x) => x.el.complete && !x.el.naturalWidth && x.el.src);
    if (bad.length) add("broken", "fix", `${bad.length > 1 ? `${bad.length} pictures don't` : "A picture doesn't"} load`, `${(bad[0].el.currentSrc || bad[0].el.src).slice(0, 80)} can't be opened, so people see a broken picture.`, `Fix the address, or take the picture out.`, bad);
    const good = imgs.filter((x) => x.el.naturalWidth > 1 && x.r.width > 24 && x.r.height > 24 && !/svg/.test(x.el.currentSrc || ""));
    const bent = good.filter((x) => x.cs.objectFit === "fill" && Math.abs(Math.log((x.el.clientWidth / x.el.clientHeight) / (x.el.naturalWidth / x.el.naturalHeight))) > 0.06);
    if (bent.length) add("stretched", bent.some((x) => Math.abs(Math.log((x.el.clientWidth / x.el.clientHeight) / (x.el.naturalWidth / x.el.naturalHeight))) > 0.15) ? "fix" : "polish", `${bent.length > 1 ? `${bent.length} pictures are` : "A picture is"} out of shape`, `It is ${bent[0].el.naturalWidth}×${bent[0].el.naturalHeight} but shown at ${bent[0].el.clientWidth}×${bent[0].el.clientHeight}, so everything in it looks squashed or stretched.`, `Add object-fit: cover (or contain, to show all of it).`, bent, { css: { "object-fit": "cover" } });
    const soft = good.filter((x) => x.el.clientWidth > 80 && x.el.naturalWidth < x.el.clientWidth * 0.92);
    if (soft.length) add("blurry", "better", `${soft.length > 1 ? `${soft.length} pictures look` : "A picture looks"} blurry`, `The file is ${soft[0].el.naturalWidth}px wide but shown at ${soft[0].el.clientWidth}px, so the browser makes up the missing pixels.`, `Use a file at least ${soft[0].el.clientWidth * 2}px wide: twice the shown size, for sharp screens.`, soft);

    // --- Motion ---
    const loops = document.getAnimations().filter((a) => a.effect?.target && root.contains(a.effect.target) && a.effect.getTiming().iterations === Infinity && a.playState === "running" && !/opacity/.test(a.animationName || ""));
    if ((loops.length || all.filter((x) => x.cs.animationName !== "none").length > 2) && !mediaRules(/prefers-reduced-motion/)) add("calm", "better", "The motion can't be turned off", `${loops.length ? `${loops.length} thing${loops.length > 1 ? "s move" : " moves"} without end` : "The page animates"}, and the CSS never asks if someone wants less. For some people motion causes dizziness.`, `Add @media (prefers-reduced-motion: reduce) { *, ::before, ::after { animation: none; transition: none; } }`, loops.map((a) => a.effect.target));
    const lazy = hits.filter((x) => x.cs.transitionProperty !== "none" && x.cs.transitionDuration.split(",").some((d) => parseFloat(d) * (/ms/.test(d) ? 1 : 1000) > 500));
    if (lazy.length > 1) {
      const ms = Math.max(...lazy.flatMap((x) => x.cs.transitionDuration.split(",").map((d) => parseFloat(d) * (/ms/.test(d) ? 1 : 1000))));
      add("slow", "polish", "Hover effects feel slow", `${lazy.length} buttons or links take up to ${Math.round(ms)}ms to answer. Above about 300ms a page feels like it lags behind the hand.`, `Use 150 to 250ms for hover and press. Keep slow motion for things that enter the page.`, lazy, { css: { "transition-duration": "200ms" } });
    }

    // --- Screen sizes ---
    const de = document.documentElement;
    if (Math.max(de.scrollWidth, document.body.scrollWidth) > innerWidth + 2 && !/hidden|clip/.test(getComputedStyle(de).overflowX + getComputedStyle(document.body).overflowX)) {
      const wide = all.filter((x) => x.r.right + scrollX > innerWidth + 2 && !x.el.closest("pre, [role=region]") && !clipped(x.el)).sort((a, b) => b.r.right - a.r.right);
      add("sideways", "fix", "The page scrolls sideways", `At ${innerWidth}px wide, the content is ${Math.max(de.scrollWidth, document.body.scrollWidth) - innerWidth}px too wide. On a phone the whole page wobbles left and right.`, `Let ${wide[0] ? "the marked part" : "wide parts"} shrink: max-width: 100% in place of a fixed width${wide[0] ? ` (it is ${Math.round(wide[0].r.width)}px)` : ""}.`, wide.slice(0, 3), { css: { "max-width": "100%" } });
    }
    const vp = document.querySelector("meta[name=viewport]")?.content || "";
    if (!vp) add("viewport", "fix", "Phones show a tiny desktop page", `The page has no viewport tag, so a phone draws it about 980px wide and shrinks it.`, `Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the head.`, []);
    else if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0*)?\b/.test(vp)) add("viewport", "better", "People can't zoom in", `The viewport tag says “${vp.slice(0, 80)}”. Someone who needs larger text can't get it.`, `Remove user-scalable=no and maximum-scale.`, []);

    const order = Object.keys(LEVELS);
    found.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || b.els.length - a.els.length);
    found.forEach((f, i) => Object.assign(f, { id: i + 1, key: `${f.rule}:${f.title.replace(/\d+/g, "#")}`, seen: f.els.slice(0, 5).map((el) => ({ selector: selectorOf(el), text: words(el), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) })) }));
    const failed = new Set(found.map((f) => f.rule));
    return { findings: found, passed: Object.keys(RULES).filter((r) => !failed.has(r)), of: Object.keys(RULES).length, width: innerWidth, looked: all.length };
  }
  const clipped = (el) => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) if (/hidden|clip|auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
    return false;
  };
  function eachRule(visit) {
    const walk = (rules) => {
      for (const r of rules) {
        if (visit(r)) return true;
        if (r.cssRules?.length && walk(r.cssRules)) return true;
      }
      return false;
    };
    let hidden = false;
    for (const s of document.styleSheets) {
      try {
        if (walk(s.cssRules)) return { yes: true, hidden };
      } catch {
        hidden = true; // another site's file: it can't be read, so nothing is claimed about it
      }
    }
    return { yes: false, hidden };
  }
  const mediaRules = (re) => {
    const { yes, hidden } = eachRule((r) => r.media && re.test(r.media.mediaText));
    return yes || hidden || [...document.scripts].some((s) => re.test(s.textContent));
  };
  /** The rule that takes the focus ring away, when nothing on the page gives one back. */
  function focusRules() {
    let gone = "", back = false;
    const { hidden } = eachRule((r) => {
      const s = r.selectorText || "";
      const outline = r.style?.outline || r.style?.outlineStyle || "";
      if (/:focus/.test(s) && ((outline && !/none|0px|^0/.test(outline)) || r.style.boxShadow || r.style.borderColor || r.style.backgroundColor || [...r.style].some((k) => /^--tw-ring/.test(k)))) back = true;
      if ((/^(\*|a|button|input|:focus)/.test(s) || /:focus(?!-)/.test(s)) && /none|^0/.test(outline) && !/not\(/.test(s)) gone ||= `${s} { outline: ${outline} }`;
      return false;
    });
    return gone && !back && !hidden ? gone : "";
  }

  /** Walks down the page once, so parts that load or appear on scroll are there to look at. Then goes back. */
  async function lookThrough(onStep) {
    const from = [scrollX, scrollY];
    const steps = Math.min(24, Math.ceil(document.documentElement.scrollHeight / innerHeight));
    for (let i = 1; i < steps; i++) {
      scrollTo({ top: i * innerHeight, behavior: "instant" });
      onStep?.(i / steps);
      await new Promise((ok) => setTimeout(ok, 70));
    }
    scrollTo({ left: from[0], top: from[1], behavior: "instant" });
    await new Promise((ok) => setTimeout(ok, steps > 1 ? 350 : 0));
  }

  // ---------- what your AI gets ----------
  const where = (s) => `${s.source ? `\`${s.source}\` · ` : ""}\`${s.selector}\`${s.text ? ` “${s.text}”` : ""}`;
  function toPrompt(result, findings, { url = "", title = "", instructions = "" } = {}) {
    const out = [
      "# Fix the design of my page",
      `Page: ${url}${title ? ` (${title})` : ""}, checked at ${result.width}px wide. Everything below was measured in the browser.`,
      instructions.trim() ? `## My instructions\nThese come first.\n\n${instructions.trim()}` : "",
      "## How\n1. Go from top to bottom: the most important is first.\n2. Find the shared component, class or theme token behind each problem and change it there once, not place by place.\n3. Keep my words, data and behavior, and the look of everything not listed.\n4. If a fix would make something else worse, say so and leave it.",
    ];
    let n = 0;
    for (const [level, name] of Object.entries(LEVELS)) {
      const list = findings.filter((f) => f.level === level);
      if (!list.length) continue;
      out.push(`## ${name}\n\n${list.map((f) => `${++n}. **${f.title}**\n   - Why: ${f.why}\n   - Fix: ${f.fix}${f.seen.length ? `\n   - Where${f.els.length > f.seen.length ? ` (${f.els.length} places, the first ${f.seen.length})` : ""}: ${f.seen.map(where).join("; ")}` : ""}`).join("\n")}`);
    }
    out.push("When you are done, list what you changed and what you left. I'll run the check again.");
    return out.filter(Boolean).join("\n\n");
  }
  const toJson = (result, findings, meta = {}) => JSON.stringify({ page: meta.url, width: result.width, checks: result.of, passed: result.passed, findings: findings.map((f) => ({ rule: f.rule, level: f.level, title: f.title, why: f.why, fix: f.fix, css: f.css || undefined, places: f.els?.length ?? f.places, where: f.seen, more: f.link || undefined })) });

  globalThis.KZReview = { RULES, GROUPS, LEVELS, check, lookThrough, toPrompt, toJson, contrast, readable, rgba };
})();
