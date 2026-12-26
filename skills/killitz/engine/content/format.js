// Killitz: turns capsules into HTML, CSS, an exact code snippet, and a ready-to-paste AI prompt.
// The extension, the web app (src/lib/capsule.ts) and the /killitz skill all use this one file.
(() => {
  if (globalThis.KZFormat) return;

  const VOID = new Set(["img", "input", "br", "hr", "source", "meta", "link", "area", "col", "embed", "wbr", "track"]);
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const escAttr = (s) => esc(s).replace(/"/g, "&quot;");
  const byIndex = (o) => Object.entries(o).sort((a, b) => Number(a[0].replace(/\D/g, "")) - Number(b[0].replace(/\D/g, "")));
  const SR_ONLY = ".sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}";

  // Next to loose text or inside a line, an added line break would show as a space: print those children as they are.
  const INLINE = /^(a|abbr|b|bdi|button|cite|code|em|i|img|kbd|label|mark|q|s|small|span|strong|sub|sup|svg|time|u|var)$/;
  const inLine = (kids) => kids.length > 1 && kids.some((k) => (typeof k === "string" ? k.trim() : INLINE.test(k.tag)));

  // Repeated inline <svg> icons (same markup, >= 120 chars, with a viewBox and no internal id/defs) are
  // defined once as <symbol id="uk-iN"> and referenced with <use href="#uk-iN"/> in AI prompts.
  const SVG_PRES_ATTRS = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "fill-rule", "clip-rule"];
  function parseReusableSvg(svg) {
    if (!svg || svg.length < 120 || /\bid=|<defs\b|<animate|animation:|transition:|kz-svga-/i.test(svg)) return null;
    const m = /^<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/i.exec(svg);
    if (!m) return null;
    const [, rawAttrs, inner] = m;
    const attrs = {};
    for (const am of rawAttrs.matchAll(/\s([a-zA-Z_:][\w:.-]*)\s*=\s*"([^"]*)"/g)) attrs[am[1]] = am[2];
    if (!attrs.viewBox) return null;
    return { attrs, inner: inner.trim() };
  }
  function collectSharedIcons(capsules) {
    const counts = new Map();
    const walk = (n) => {
      if (!n || typeof n === "string") return;
      if (n.svg && !n.svgFull) counts.set(n.svg, (counts.get(n.svg) || 0) + 1);
      (n.children || []).forEach(walk);
    };
    for (const c of capsules) walk(c.tree);
    const map = new Map();
    const symbols = [];
    let seq = 0;
    for (const [svg, n] of counts) {
      if (n < 2) continue;
      const parsed = parseReusableSvg(svg);
      if (!parsed) continue;
      const id = `uk-i${++seq}`;
      const pres = SVG_PRES_ATTRS.filter((k) => parsed.attrs[k] !== undefined).map((k) => ` ${k}="${escAttr(parsed.attrs[k])}"`).join("");
      const body = pres ? `<g${pres}>${parsed.inner}</g>` : parsed.inner;
      symbols.push(`  <symbol id="${id}" viewBox="${escAttr(parsed.attrs.viewBox)}">${body}</symbol>`);
      map.set(svg, { id, attrs: parsed.attrs });
    }
    const defs = symbols.length ? `<svg hidden aria-hidden="true"><defs>\n${symbols.join("\n")}\n</defs></svg>` : "";
    return { map, defs };
  }

  // full: the capture's media by file name, for exact output (Copy code): whole SVGs, canvas still frames as images, embeds as iframes.
  // rows: the classes that lay their children out with flex or grid, where a line break between two children never shows.
  // flat: inside text, where even an added line break would show, so everything stays on one line.
  function renderNode(node, depth, out, { full, rows, icons, imgUrlByFile }, flat = false) {
    const pad = flat ? "" : "  ".repeat(depth);
    if (typeof node === "string") return out.push(pad + esc(node));
    const classes = [node.sr ? "sr-only" : null, node.s, node.h, node.id].filter(Boolean).join(" ");
    let svg = full && node.svgFull ? node.svgFull : node.svg;
    if (svg && !full && icons?.has(svg)) {
      const icon = icons.get(svg);
      const keep = [];
      if (classes) keep.push(`class="${classes}"`);
      for (const k of ["width", "height", "aria-hidden", "aria-label", "role"])
        if (icon.attrs[k] !== undefined) keep.push(`${k}="${escAttr(icon.attrs[k])}"`);
      if (node.a?.["data-asset"]) keep.push(`data-asset="${escAttr(node.a["data-asset"])}"`);
      return out.push(`${pad}<svg${keep.length ? " " + keep.join(" ") : ""}><use href="#${icon.id}"/></svg>`);
    }
    if (svg && !full && node.svgFull && node.a?.["data-asset"]) svg = svg.replace(/^<svg/, `<svg data-asset="${escAttr(node.a["data-asset"])}"`);
    if (svg) return out.push(pad + (classes ? svg.replace(/^<svg/, `<svg class="${classes}"`) : svg));
    const media = full && node.a?.["data-asset"] ? full.get(node.a["data-asset"]) : null;
    if (media?.kind === "canvas" && media.still)
      return out.push(`${pad}<img${classes ? ` class="${classes}"` : ""} src="${media.still}" width="${media.w}" height="${media.h}" alt="" data-asset="${escAttr(media.file)}">`);
    if (media?.kind === "embed" && media.url)
      return out.push(`${pad}<iframe${classes ? ` class="${classes}"` : ""} src="${escAttr(media.url)}" width="${media.w}" height="${media.h}" style="border:0" title="${escAttr(media.file)}" data-asset="${escAttr(media.file)}"></iframe>`);
    const attrs = [];
    if (classes) attrs.push(`class="${classes}"`);
    for (const [k, v] of Object.entries(node.a || {})) {
      if (node.tag === "img" && k === "src") {
        if (full && node.srcData) {
          attrs.push(`src="${escAttr(node.srcData)}"`);
          continue;
        }
        // Never dump huge base64 data URLs into AI prompts: use the clean URL (or data-asset) instead.
        if (!full && /^data:/i.test(v) && v.length > 256) {
          const cleanUrl = node.a?.["data-asset"] && imgUrlByFile?.get(node.a["data-asset"]);
          if (cleanUrl) attrs.push(`src="${escAttr(cleanUrl)}"`);
          continue;
        }
      }
      attrs.push(`${k}="${escAttr(v)}"`);
    }
    if (node.st) attrs.push(`style="${escAttr(Object.entries(node.st).map(([k, v]) => `${k}: ${v}`).join("; "))}"`);
    if (node.tag === "img" && node.box) attrs.push(`width="${node.box[0]}" height="${node.box[1]}"`);
    const open = `<${node.tag}${attrs.length ? " " + attrs.join(" ") : ""}>`;
    if (VOID.has(node.tag)) return out.push(pad + open);
    const kids = node.children || [];
    // In code blocks and other white-space: pre text, any indentation we add would show; print it inline.
    if (flat || node.pre || (inLine(kids) && (!rows.has(node.s) || kids.some((k) => typeof k === "string")))) {
      const inner = kids.map((k) => {
        if (typeof k === "string") return esc(k);
        const o = [];
        const text = INLINE.test(k.tag) && (k.children || []).every((c) => typeof c === "string" || INLINE.test(c.tag));
        renderNode(k, depth, o, { full, rows, icons, imgUrlByFile }, flat || node.pre || text);
        return o.join("\n").slice(o.length && !(flat || node.pre || text) ? pad.length : 0);
      });
      return out.push(`${pad}${open}${inner.join("")}</${node.tag}>`);
    }
    if (!kids.length) out.push(`${pad}${open}</${node.tag}>`);
    else if (kids.length === 1 && typeof kids[0] === "string" && kids[0].length < 80)
      out.push(`${pad}${open}${esc(kids[0])}</${node.tag}>`);
    else {
      out.push(pad + open);
      for (const k of kids) renderNode(k, depth + 1, out, { full, rows, icons, imgUrlByFile });
      out.push(`${pad}</${node.tag}>`);
    }
  }

  function toHtml(capsule, exact = false, sharedIcons = null) {
    const out = [];
    const localIcons = !exact && !sharedIcons ? collectSharedIcons([capsule]) : null;
    const icons = exact ? null : sharedIcons || (localIcons?.map.size ? localIcons.map : null);
    const imgUrlByFile = !exact ? new Map((capsule.images || []).filter((i) => i.file && i.url && !/^data:/i.test(i.url)).map((i) => [i.file, i.url])) : null;
    if (localIcons?.defs) out.push(localIcons.defs);
    renderNode(capsule.tree, 0, out, {
      full: exact ? new Map((capsule.media || []).map((m) => [m.file, m])) : null,
      rows: new Set(Object.keys(capsule.styles).filter((k) => /flex|grid/.test(capsule.styles[k].display))),
      icons,
      imgUrlByFile,
    });
    return out.join("\n");
  }

  const decl = (style) =>
    Object.entries(style)
      .map(([k, v]) => `  ${k}: ${v};`)
      .join("\n");

  function tokensCss(capsule) {
    const t = capsule.tokens;
    const lines = [];
    for (const [k, v] of byIndex(t.colors)) lines.push(`  --${k}: ${v};${t.colorRoles?.[v] ? ` /* ${t.colorRoles[v]} */` : ""}`);
    for (const [k, v] of byIndex(t.fonts)) lines.push(`  --${k}: ${v.family};`);
    for (const [k, v] of byIndex(t.radii)) lines.push(`  --${k}: ${v};`);
    for (const [k, v] of byIndex(t.shadows)) lines.push(`  --${k}: ${v};`);
    return `:root {\n${lines.join("\n")}\n}`;
  }

  function toCss(capsule) {
    const blocks = [];
    for (const [cls, style] of byIndex(capsule.styles).sort((a, b) => Number(a[0].includes("::")) - Number(b[0].includes("::")))) {
      if (!Object.keys(style).length) continue;
      const pseudo = cls.match(/^([\w-]*s\d+)(::?(?:before|after|marker))$/);
      blocks.push(`${pseudo ? `.${pseudo[1]}${pseudo[2]}` : `.${cls}`} {\n${decl(style)}\n}`);
    }
    // Identical state rules are grouped into one selector list, keeping first-seen order.
    const groups = new Map();
    for (const st of capsule.states) {
      const sel = st.node === "*" ? `*:${st.state}` : `.${st.node}:${st.state}${st.target ? ` .${st.target}` : ""}`;
      const key = `${st.state}|${st.target ? 1 : 0}|${JSON.stringify(st.style)}`;
      if (!groups.has(key)) groups.set(key, { sels: [], style: st.style });
      groups.get(key).sels.push(sel);
    }
    for (const g of groups.values()) blocks.push(`${g.sels.join(", ")} {\n${decl(g.style)}\n}`);
    blocks.push(...capsule.keyframes);
    if (capsule.stack?.length) blocks.push(`@media (max-width: 640px) {\n${capsule.stack.map((g) => `  .${g} { grid-template-columns: minmax(0, 1fr); }\n  .${g} > * { grid-column: auto; grid-row: auto; }`).join("\n")}\n}`);
    return blocks.join("\n");
  }

  function motionCss(capsule) {
    return (capsule.motion || [])
      .filter((m) => m.keyframes)
      .map((m) => `${m.keyframes}\n.${m.node} {\n  animation: ${m.animation};\n}`)
      .join("\n");
  }

  const MOTION_INTRO =
    "Reproduce every animation and transition accurately—never replace live motion with a static image or placeholder text. Keep exact durations, delays, easings, springs, and scroll triggers, and wrap non-essential motion in `@media (prefers-reduced-motion: no-preference)`.";
  const hasMotion = (capsule) =>
    !!(motionCss(capsule) || capsule.baseTransition || (capsule.motion || []).some((m) => m.note) || capsule.keyframes.length || Object.values(capsule.styles).some((s) => s.transition || s.animation));

  const MOTION_GROUPS = [
    ["entrance", "Page-load entrance animations recorded from t = 0 (replay these on initial mount with the same delay, duration and curve):"],
    ["framer", "Framer Motion / Motion props read directly from the React tree (rebuild with `motion/react` using these exact props and spring/timing transitions):"],
    ["gsap", "GSAP on the page, read from its own timeline (rebuild these tweens with `gsap` and ScrollTrigger, same values and eases):"],
    ["scrub", "Scroll-scrubbed progress curves sampled from 0% to 100% of this section's scroll distance (rebuild with GSAP ScrollTrigger `scrub: true` or Motion `useScroll` + `useTransform` using these exact stops):"],
    ["scroll", "Scroll reveals and scroll-linked motion seen while scrolling (the styles show the revealed state; animate from the first value with the measured duration/easing or scrub):"],
    ["hover", "Hover motion run by script (it plays on pointer enter, so rebuild it with `whileHover`/`onMouseEnter` or a GSAP tween on mouseenter, same values and timing):"],
    ["interaction", "Click-triggered UI state transitions measured by interacting with the controls (rebuild these open/close/toggle animations with the exact height/opacity/transform transitions):"],
    ["script", "Script-driven loops and rAF motion (sampled multi-frame trajectories; rebuild with the `@keyframes` above, `motion/react`, or `gsap` using the same duration, curve and loop):"],
  ];
  // "Motion at a glance": what moves, when, and the timing vocabulary (durations and easings) it uses.
  const EASE_RE = /cubic-bezier\([^)]*\)|steps\([^)]*\)|linear\([^)]*\)|ease-in-out|ease-in|ease-out|ease|linear|step-start|step-end/;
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
  const toMs = (t) => (t.endsWith("ms") ? parseFloat(t) : parseFloat(t) * 1000);
  const fmtMs = (ms) => (ms >= 1000 ? `${+(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`);
  function motionGlance(capsule) {
    const durs = new Map(), eases = new Map();
    const count = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    let loops = 0, onceAnims = 0;
    for (const st of Object.values(capsule.styles || {})) {
      for (const t of st.transition ? splitTop(st.transition) : []) {
        const times = t.match(/-?[\d.]+m?s\b/g) || [];
        if (!times.length || toMs(times[0]) <= 0) continue;
        count(durs, fmtMs(toMs(times[0])));
        count(eases, (t.match(EASE_RE) || ["ease"])[0]);
      }
      for (const a of st.animation ? splitTop(st.animation) : []) {
        const times = a.match(/-?[\d.]+m?s\b/g) || [];
        if (!times.length || toMs(times[0]) <= 0) continue;
        count(durs, fmtMs(toMs(times[0])));
        count(eases, (a.match(EASE_RE) || ["ease"])[0]);
        if (/\binfinite\b/.test(a)) loops++;
        else onceAnims++;
      }
    }
    const motion = capsule.motion || [];
    const by = (src) => motion.filter((m) => m.note && m.source === src).length;
    const cssHover = new Set((capsule.states || []).filter((s) => s.state === "hover" && s.node !== "*").map((s) => s.node)).size;
    const waapi = motion.filter((m) => m.keyframes).length;
    const lines = [];
    const hoverBits = [cssHover && `${cssHover} element${cssHover > 1 ? "s" : ""} change with CSS`, by("hover") && `${by("hover")} run a script hover animation`, by("interaction") && `${by("interaction")} click state transition${by("interaction") > 1 ? "s" : ""}`].filter(Boolean);
    if (hoverBits.length) lines.push(`- On hover / click: ${hoverBits.join("; ")}.`);
    const scrollBits = [by("entrance") && `${by("entrance")} page-load entrance${by("entrance") > 1 ? "s" : ""}`, by("scrub") && `${by("scrub")} scroll-scrubbed curve${by("scrub") > 1 ? "s" : ""}`, by("scroll") && `${by("scroll")} reveal${by("scroll") > 1 ? "s" : ""}`, by("gsap") && `${by("gsap")} GSAP tween${by("gsap") > 1 ? "s" : ""}/ScrollTrigger${by("gsap") > 1 ? "s" : ""}`, by("framer") && `${by("framer")} Framer Motion / Motion component${by("framer") > 1 ? "s" : ""}`].filter(Boolean);
    if (scrollBits.length) lines.push(`- On load / scroll: ${scrollBits.join("; ")}.`);
    const runBits = [loops && `${loops} looping CSS animation${loops > 1 ? "s" : ""}`, onceAnims && `${onceAnims} one-shot CSS animation${onceAnims > 1 ? "s" : ""}`, waapi && `${waapi} Web Animation${waapi > 1 ? "s" : ""}`, by("script") && `${by("script")} script-driven animation${by("script") > 1 ? "s" : ""}`].filter(Boolean);
    if (runBits.length) lines.push(`- On its own: ${runBits.join("; ")}.`);
    const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k} (×${n})`).join(", ");
    if (durs.size) lines.push(`- Durations: ${top(durs)}. Easings: ${top(eases)}. Use these exact values.`);
    return lines.length ? `Motion at a glance:\n${lines.join("\n")}` : "";
  }

  const nodeList = (m) => {
    const ids = m.nodes || [m.node];
    return ids.slice(0, 6).map((n) => `\`.${n}\``).join(", ") + (ids.length > 6 ? ` and ${ids.length - 6} more` : "");
  };
  const libsLine = (libs) =>
    libs && libs.length ? `Animation libraries on the page: ${libs.join(", ")}. Use the same ones in the rebuild where they fit.` : "";

  // intro=false (multi-part prompts) leaves the general sentence to the prompt's head.
  // includeCss=false (short prompts) avoids duplicating motionCss when shortCss already printed the @keyframes.
  function motionSection(capsule, h = "##", intro = true, includeCss = true) {
    const css = includeCss ? motionCss(capsule) : "";
    const groups = MOTION_GROUPS.map(([src, title]) => {
      const notes = (capsule.motion || []).filter((m) => m.note && (m.source === src || (src === "script" && !["entrance", "framer", "gsap", "scrub", "scroll", "hover", "interaction"].includes(m.source))));
      return notes.length ? `${title}\n${notes.map((m) => `- ${nodeList(m)}: ${m.note}`).join("\n")}` : "";
    }).filter(Boolean);
    if (!hasMotion(capsule) || (!intro && !css && !groups.length)) return "";
    const parts = [];
    if (intro) parts.push(MOTION_INTRO, libsLine(capsule.libs));
    parts.push(motionGlance(capsule));
    if (css) parts.push("Running animations captured from the page:\n```css\n" + css + "\n```");
    parts.push(...groups);
    return `${h} Motion\n${parts.filter(Boolean).join("\n\n")}`;
  }

  // Rename classes and tokens so several captured parts can share one page without clashing.
  function prefixed(capsule, p, keepTokens = false) {
    const c = structuredClone(capsule);
    if (c.stack) c.stack = c.stack.map((g) => p + g);
    if (c.fluid) c.fluid = c.fluid.map((f) => ({ ...f, sel: p + f.sel }));
    if (c.responsive) c.responsive = c.responsive.map((r) => ({ ...r, rules: r.rules.map((x) => ({ ...x, sel: p + x.sel })) }));
    if (c.behaviors) c.behaviors = c.behaviors.map((b) => ({ ...b, node: p + b.node }));
    const v = keepTokens ? String : (s) => String(s).replace(/var\(--((?:c|f|r|sh)\d+)\)/g, (_, k) => `var(--${p}${k})`);
    const vals = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, v(x)]));
    const keys = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [p + k, x]));
    if (!keepTokens)
      c.tokens = { ...c.tokens, colors: keys(c.tokens.colors), fonts: keys(c.tokens.fonts), radii: keys(c.tokens.radii), shadows: keys(c.tokens.shadows) };
    c.styles = Object.fromEntries(Object.entries(c.styles).map(([k, s]) => [p + k, vals(s)]));
    c.states = c.states.map((st) => ({ ...st, node: st.node === "*" ? "*" : p + st.node, target: st.target && p + st.target, style: vals(st.style) }));
    c.motion = (c.motion || []).map((m) => ({
      ...m,
      node: p + m.node,
      nodes: m.nodes?.map((n) => p + n),
      keyframes: m.keyframes?.replace(/uk-motion-/g, `${p}uk-motion-`),
      animation: m.animation?.replace(/uk-motion-/g, `${p}uk-motion-`),
    }));
    const walk = (n) => {
      if (typeof n === "string") return;
      if (n.s) n.s = p + n.s;
      if (n.h) n.h = p + n.h;
      if (n.id) n.id = p + n.id;
      if (n.svg) n.svg = n.svg.replace(/class="kz-svga-/g, `class="${p}kz-svga-`);
      if (n.svgFull) n.svgFull = n.svgFull.replace(/class="kz-svga-/g, `class="${p}kz-svga-`);
      (n.children || []).forEach(walk);
    };
    walk(c.tree);
    return c;
  }

  const list = (lines) => lines.map((l) => `- ${l}`).join("\n");
  const ARBITRARY = "Where Tailwind has no exact match, write the value itself: `p-[18px]`, `text-[#0b0b0f]`, `shadow-[0_1px_2px_rgba(0,0,0,.06)]`.";
  const TARGETS = {
    "html-tailwind": [
      "One self-contained HTML fragment with Tailwind CSS v4 classes.",
      ARBITRARY,
      "Hover and focus: `hover:` and `focus-visible:` variants.",
      "Fonts: load them with a `<link>`.",
      "Answer with one ```html code block, without `<html>`, `<head>` or `<body>` tags.",
    ],
    "react-tailwind": [
      "One React component in TypeScript with Tailwind CSS v4 classes: `export default function Component()`.",
      ARBITRARY,
      "Icons: inline SVG.",
      "Fonts: load them inside the component, for example with a `<link>`.",
      "Import only from `react`, plus `motion/react`, `gsap` or `@gsap/react` when the motion needs them.",
      "Answer with one ```tsx code block.",
    ],
    "next-tailwind": [
      "Next.js App Router, React 19, TypeScript and Tailwind CSS v4, in one file: `export default function Component()`. Start it with `\"use client\"` if it uses hooks or animation.",
      ARBITRARY,
      "Pictures: `next/image`, with the width and height from the HTML. For cover images, `fill` inside a sized `relative` box.",
      "Links inside the site: `next/link`. Icons: inline SVG.",
      "Fonts: `next/font/google`, called at the top level of the file.",
      "Motion: Tailwind classes for plain transitions, `motion/react` for simple enter and hover animation, and `gsap` with `useGSAP` and `ScrollTrigger` for timelines, for scrubbed, pinned or staggered motion, and for everything listed under GSAP.",
      "Import only from `react`, `next/image`, `next/link`, `next/font/google`, `motion/react`, `gsap`, `gsap/ScrollTrigger` and `@gsap/react`.",
      "Start the file with a comment that lists the npm packages to install and the image hosts to allow in `next.config.ts` (`images.remotePatterns`).",
      "Answer with one ```tsx code block.",
    ],
  };
  const MATCH = [
    "Keep every element and every word of the HTML, in the same order.",
    "Take sizes, spacing, type, colors, corners, borders and shadows from the CSS. Don't round them: 57px stays 57px.",
    "Use the image addresses and the icons given. Don't draw your own.",
    "Rebuild every hover, focus, transition, scroll reveal, and animation with the exact trigger, duration, delay, easing/spring, and keyframes given—never replace live animations with static images or raw text placeholders.",
    "If a screenshot is attached, it shows how it really looks. Where the CSS and the screenshot disagree, follow the screenshot.",
  ];
  const ANONYMIZE =
    "Replace logos, brand names and product names with neutral placeholders (for example a simple geometric mark and the name “Acme”). Keep everything else identical.";

  /** What to compare before answering, with this capture's own numbers. */
  function countStateElements(c) {
    const active = new Set((c.states || []).filter((x) => x.node !== "*").map((x) => x.node));
    if (!active.size) return 0;
    let n = 0;
    const walk = (node) => {
      if (!node || typeof node === "string") return;
      if ((node.id && active.has(node.id)) || (node.h && active.has(node.h)) || (node.s && active.has(node.s))) n++;
      (node.children || []).forEach(walk);
    };
    walk(c.tree);
    return n || active.size;
  }
  function checks(capsules, size) {
    const sum = (f) => capsules.reduce((n, c) => n + f(c), 0);
    const images = sum((c) => (c.images || []).length);
    const states = sum(countStateElements);
    return [
      size,
      "Text: every line has the same font, size, weight, line height and letter spacing, and breaks in the same place.",
      `Content: nothing is missing. The capture has ${sum((c) => c.stats.nodes).toLocaleString("en-US")} elements${images ? ` and ${images} image${images === 1 ? "" : "s"}` : ""}.`,
      states ? `States: ${states} element${states === 1 ? " changes" : "s change"} on hover, focus or press. Yours do too.` : "",
    ].filter(Boolean);
  }
  const numbered = (lines) => lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
  const MATCH_SHORT = "Keep every element and word, in order. Take every value from the CSS as it is: 57px stays 57px. Use the images, icons, states and motion given, with the exact triggers, times, curves and keyframes—never swap live motion for static images or raw text placeholders. Where a screenshot is attached and differs, follow it.";
  const taskSection = (goal, how, anonymize, check, short) =>
    short
      ? `## Task\n${goal}\n\n${list([...how, MATCH_SHORT, ...(anonymize ? [ANONYMIZE] : []), `Before you finish, check: ${check.join(" ")}`])}`
      : [`## Task\n${goal}`, `### Build it with\n${list(how)}`, `### Match it exactly\n${list(anonymize ? [...MATCH, ANONYMIZE] : MATCH)}`, `### Check before you finish\nCompare your result with the capture and fix what differs.\n\n${numbered(check)}`].join("\n\n");
  const changes = (text) => (text ? `## Instructions from the user\nThese come first, also where they differ from the original.\n\n${text}` : "");

  // The token's clean name when it has one ("__Inter_Tight_a1b2c3" from next/font → "Inter Tight").
  const familyName = (f) => f.name || f.family.split(",")[0].replace(/["']/g, "").trim();

  // Closest Google Font for common commercial or system fonts, matched on the family name.
  const SUBSTITUTES = [
    [/mono|code|consol|menlo|courier/i, "JetBrains Mono"],
    [/grotesk|grotesque/i, "Hanken Grotesk"],
    [/serif|times|georgia|garamond|tiempos|canela|freight|caslon/i, "Newsreader"],
    [/display|condensed|compressed/i, "Inter Tight"],
  ];
  const closestGoogleFont = (name) => (SUBSTITUTES.find(([re]) => re.test(name)) || [null, "Inter"])[1];

  /** Which fonts to load, and from where. Fonts that aren't on Google Fonts get the closest one. */
  function fontsSection(capsule) {
    const fonts = Object.values(capsule.tokens.fonts);
    if (!fonts.length) return "";
    const seen = new Map(); // lower-case name → { name, google }
    for (const f of fonts) {
      const name = familyName(f);
      const prev = seen.get(name.toLowerCase());
      seen.set(name.toLowerCase(), { name: prev ? prev.name : name, google: !!(f.googleFont || (prev && prev.google)) });
    }
    const google = [...seen.values()].filter((f) => f.google).map((f) => f.name);
    const other = [...seen.values()].filter((f) => !f.google).map((f) => ({ name: f.name, sub: closestGoogleFont(f.name) }));
    const load = [...new Set(google.concat(other.map((o) => o.sub)))];
    const weights = new Set(["400"]);
    for (const st of Object.values(capsule.styles).concat(capsule.states.map((x) => x.style)))
      if (/^\d+$/.test(st["font-weight"] || "")) weights.add(st["font-weight"]);
    const w = [...weights].sort((a, b) => Number(a) - Number(b)).join(";");
    const links = capsule.fontLinks && capsule.fontLinks.length && !other.length
      ? capsule.fontLinks
      : load.length
        ? [`https://fonts.googleapis.com/css2?${load.map((g) => `family=${g.replace(/ /g, "+")}:wght@${w}`).join("&")}&display=swap`]
        : [];
    const lines = [`Used here: ${[...seen.values()].map((f) => f.name).join(", ")}. The tokens \`--f1\`, \`--f2\`… hold each one's full fallback list.`];
    if (other.length)
      lines.push(`Not on Google Fonts: ${other.map((o) => `${o.name} (closest: ${o.sub})`).join(", ")}. Put the closest one right after the original in the list.`);
    if (links.length) lines.push(`Load from Google Fonts: ${links.join(" ")}`);
    const files = fontFiles(capsule);
    if (files.length)
      lines.push(`The page's own font files give the exact look. Use them only with a licence:\n${files.map((f) => `  - ${f}`).join("\n")}`);
    return `## Fonts\n${list(lines)}`;
  }
  /** One line per family, weight and style. A font split by alphabet is listed once, with the file that has the Latin letters. */
  function fontFiles(capsule) {
    const out = new Map(); // family, weight and style → { url, latin }
    for (const face of capsule.fontFaces || []) {
      const fam = (face.match(/font-family:\s*["']?([^;"']+)/) || [])[1];
      const urls = [...face.matchAll(/url\("?([^")]+)"?\)/g)].map((m) => m[1]).filter((u) => /^https?:/.test(u));
      if (!fam || !urls.length) continue;
      const weight = (face.match(/font-weight:\s*([^;}]+)/) || [])[1] || "400";
      const style = ((face.match(/font-style:\s*([^;}]+)/) || [])[1] || "normal").trim();
      const key = `${fam.trim()} ${weight.trim().replace(/^(\d+) (\d+)$/, "$1 to $2")}${style !== "normal" ? ` ${style}` : ""}`;
      const range = (face.match(/unicode-range:\s*([^;}]+)/) || [])[1];
      const latin = !range || /U\+0{0,3}(?:0?0-|[24][0-9a-f]\b)/i.test(range);
      if (!out.has(key) || (latin && !out.get(key).latin)) out.set(key, { url: urls.find((u) => /woff2/.test(u)) || urls[0], latin });
    }
    return [...out].slice(0, 24).map(([key, { url }]) => `${key}: ${url}`);
  }

  const hostsOf = (images) => [...new Set(images.map((i) => { try { return new URL(i.url).hostname; } catch { return ""; } }).filter(Boolean))];
  // Immersive scenes and hidden content: what the page shows in WebGL, or keeps out of view (list views, panels, menus).
  const TRACKER = /image: \S*(?:doubleclick|analytics|adnxs|adsrvr|bidr\.io|facebook\.com\/tr|\/(?:pixel|track|pxl|px|seg|collect|beacon)\b)/i;
  function sceneSection(capsule, h) {
    const parts = [];
    if (capsule.immersive)
      parts.push(
        `This page is an immersive scene: the page itself doesn't scroll, and a full-window canvas (\`${capsule.immersive.canvas}\`, ${capsule.immersive.w}×${capsule.immersive.h}) draws the experience: scroll, drag and clicks drive the scene, not the document. The screenshot is one frame of it. Rebuild it as a scene (three.js or React Three Fiber, with GSAP or the render loop for motion) in a full-window canvas, put the HTML parts (header, hints, buttons) over it as fixed overlays, and use the content below for the scene's objects. Keep an accessible HTML fallback (a list view) for that same content.`,
      );
    const hidden = (capsule.hiddenContent?.text || "").split("\n").filter((l) => !TRACKER.test(l)).join("\n");
    if (hidden.trim())
      parts.push(`${capsule.immersive ? "Content the scene shows" : "Content that is hidden right now (menus, tabs, panels, list views)"}, from the page's HTML:\n${hidden}`);
    const out = parts.length ? `${h} ${capsule.immersive ? "Scene and content" : "Hidden content"}\n${parts.join("\n\n")}` : "";
    const story = capsule.chapters?.length
      ? `${h} Scroll story\nThis part is ${capsule.selection.box.h.toLocaleString()}px of scroll with almost nothing in its own HTML: while it scrolls by, fixed or sticky layers elsewhere on the page (a canvas, overlays) change. The screenshot is a grid of ${capsule.chapters.length} moments, left to right, top to bottom, and the asset pack has each frame (scroll-story-NN.jpg). What is on screen at each point:\n${capsule.chapters.map((c, i) => `${i + 1}. at ${c.at}% (${c.y.toLocaleString()}px in): ${c.text.length ? c.text.map((t) => `“${t}”`).join(" · ") : "(no text: visuals only)"}`).join("\n")}\nRebuild it as a pinned scroll sequence over the same distance that swaps these chapters in order (GSAP ScrollTrigger with pin + scrub, or sticky + Motion useScroll).`
      : "";
    const handoff = capsule.handoff
      ? `${h} Scroll hand-off\nScrolling ${capsule.handoff.atEnd ? "to the very end of the page" : `to ${capsule.handoff.at.toLocaleString()}px`} opens ${capsule.handoff.url} by script (the scan blocked it). Keep that behaviour: when the user reaches that point, navigate there (for example \`router.push\` or \`location.assign\` from the scroll handler), and don't trigger it during measurement or prefetch.`
      : "";
    return [out, story, handoff].filter(Boolean).join("\n\n");
  }

  // Responsive breakpoint diffs from non-matching @media queries (mobile/tablet/reduced-motion).
  function responsiveSection(capsule, h) {
    const resp = capsule.responsive || [];
    if (!resp.length) return "";
    const blocks = resp.map((g) => `@media ${g.media} {\n${g.rules.map((r) => `  .${r.sel} { ${Object.entries(r.style).map(([k, v]) => `${k}: ${v};`).join(" ")} }`).join("\n")}\n}`);
    return `${h} Responsive breakpoints\nHow layout, typography, and motion change at other viewport widths and under \`prefers-reduced-motion\` (apply these exact overrides):\n\`\`\`css\n${blocks.join("\n")}\n\`\`\``;
  }

  // Fluid sizing: the source expressions behind the px in the styles, so the rebuild scales with the window.
  function fluidSection(capsule, h) {
    const f = capsule.fluid || [];
    const root = capsule.rootFontSize;
    if (!f.length && !root) return "";
    const w = capsule.source?.viewport?.w;
    const byExpr = new Map();
    for (const x of f) {
      const k = `${x.prop}: ${x.expr}`;
      if (!byExpr.has(k)) byExpr.set(k, { sels: [], px: x.px });
      byExpr.get(k).sels.push(`.${x.sel}`);
    }
    const lines = [...byExpr].map(([k, v]) => `- ${v.sels.slice(0, 6).join(", ")}${v.sels.length > 6 ? ` +${v.sels.length - 6}` : ""}: ${k} (= ${v.px} here)`);
    return [
      `${h} Fluid sizing`,
      `The px values in the styles are what this ${w ? `${w}px-wide ` : ""}window shows. The site scales these with the window. Use the expressions below instead of the px, so the rebuild is right at every width.`,
      root ? `- Root font size: ${root.expr ? `html { font-size: ${root.expr} }` : `html { font-size: ${root.px} }`} (= ${root.px} here). rem values depend on it.` : "",
      ...lines,
    ]
      .filter(Boolean)
      .join("\n");
  }

  // What a click does: modal/drawer/menu togglers and the data they carry.
  function interactionsSection(capsule, h) {
    // A link to a place on the same page is already in the HTML.
    const b = (capsule.behaviors || []).filter((x) => !(x.tag === "a" && Object.keys(x.attrs).join() === "href" && x.attrs.href.length > 1));
    if (!b.length) return "";
    const lines = b.map((x) => `- \`.${x.node}\` (${x.tag}${x.label ? ` “${x.label}”` : ""}): ${Object.entries(x.attrs).map(([k, v]) => (v ? `${k}="${v}"` : k)).join(", ")}`);
    return `${h} Interactions\nThese elements do something on click (the page's own hooks). Rebuild what they do (open the modal, drawer, menu, tab or video they point to), not only how they look:\n${lines.join("\n")}`;
  }

  // ---------- what the media tools read: frames, Lottie data and 3D scenes ----------
  const stemOf = (f) => String(f).replace(/\.[a-z0-9]+$/i, "");
  const num = (v) => (Array.isArray(v) ? `[${v.join(", ")}]` : v);
  function clipLine(m) {
    const c = m.clip;
    if (!c) return "";
    const bits = [c.frames && `${c.frames} frames`, c.rate && c.frames && `${c.rate} per second`, c.duration && `${c.duration}s long`, c.loop === true ? "loops forever" : c.loop ? `plays ${c.loop + 1} times` : "", c.frameStarts && `frames start at ${c.frameStarts.join(", ")}s`].filter(Boolean);
    return `${bits.length ? `. ${bits.join(", ")}` : ""}${m.sheet ? `. Key frames at ${c.keyTimes.map((t) => `${t}s`).join(", ")} are side by side in \`${stemOf(m.file)}-frames.jpg\`: look at them to see what moves` : ""}`;
  }
  const missingLines = (m) => (m.missing?.length ? `\n  - Not captured, so don't guess it silently:\n${m.missing.map((x) => `    - ${x}`).join("\n")}` : "");
  /** A captured 3D scene in words and numbers. */
  function customLine({ custom: c }) {
    if (!c) return "";
    const said = [
      ...(c.colors || []).map((x) => `${x.name} is ${x.to} (was ${x.from})`),
      c.background && `the background is ${c.background}`,
      c.speed && `it moves at ${c.speed}× the speed`,
      c.still?.length && `${c.still.map((x) => x.name).join(", ")} ${c.still.length === 1 ? "stays" : "stay"} still`,
    ].filter(Boolean);
    return `**Customized. Use these changes, not the original:** ${said.join("; ")}. They are already in the model file and its code. The pictures and the numbers below show the original`;
  }
  function modelLines(m) {
    const s = m.model;
    if (!s) return missingLines(m);
    const look = ({ type, name, ...rest }) => `${name ? `${name} ` : ""}(${type}${Object.entries(rest).filter(([, v]) => v !== undefined).map(([k, v]) => `, ${k} ${num(v)}`).join("")})`;
    const lines = [
      customLine(m),
      `Read from the live scene: ${s.meshes} mesh${s.meshes === 1 ? "" : "es"}, ${s.triangles.toLocaleString("en-US")} triangles, ${s.materialCount} material${s.materialCount === 1 ? "" : "s"}. ${s.glb ? `\`${stemOf(m.file)}.glb\` holds the model${s.tracks ? " and its movement" : ""}, and ` : ""}\`${stemOf(m.file)}.js\` is three.js code that shows it with the same camera and lights. ${s.looks === "shapes" ? "Its look is painted by code, so use the GLB only for shapes and places, and match the still picture for colors and surfaces" : `Start from ${s.glb ? "those" : "that"}`}`,
      s.camera && `Camera: ${s.camera.type}${s.camera.fov ? `, fov ${s.camera.fov}` : ""}, position ${num(s.camera.position)}, quaternion ${num(s.camera.quaternion)}`,
      `Background: ${s.background}${s.fog ? `; ${s.fog.type} ${s.fog.color}` : ""}. Tone mapping ${s.renderer.toneMapping}, exposure ${s.renderer.exposure}`,
      s.lights.length && `Lights: ${s.lights.map(look).join("; ")}`,
      s.materials.length && `Materials: ${s.materials.slice(0, 12).map(look).join("; ")}${s.materialCount > 12 ? `; and ${s.materialCount - 12} more in the GLB` : ""}`,
      s.objects.some((o) => o.made) && `Built-in shapes you can write as code: ${s.objects.filter((o) => o.made).slice(0, 12).map((o) => `${o.name || o.type}: ${o.geometry}(${Object.entries(o.made).map(([k, v]) => `${k} ${v}`).join(", ")}) at ${num(o.position)}`).join("; ")}`,
      s.moving?.length && `Moves (recorded for ${s.duration}s; the page may go on differently after that): ${s.moving.slice(0, 16).map((o) => `${o.name} (${o.what.join(", ")})`).join("; ")}${s.moving.length > 16 ? `; and ${s.moving.length - 16} more` : ""}`,
      s.cameraPath && `Camera path: ${s.cameraPath.map((c) => `${c.t}s ${num(c.position)}`).join("; ")}`,
      !s.moving?.length && !s.cameraPath && s.duration === 0 && "Nothing moved while it was captured",
    ].filter(Boolean);
    return `\n${lines.map((l) => `  - ${l}`).join("\n")}${missingLines(m)}`;
  }
  const shaderText = (m) => {
    const list = m.model?.shaders?.length
      ? m.model.shaders
      : (m.shaders?.programs || []).map((p, i) => ({ type: m.shaders.engine || "webgl", on: `program-${i + 1}`, ...p }));
    return list.map((s, i) => `// ===== ${i + 1}. ${s.type} on ${s.on}\n// uniforms: ${JSON.stringify(s.uniforms || {})}\n\n// ----- vertex\n${s.vertex}\n\n// ----- fragment\n${s.fragment}\n`).join("\n");
  };
  /** three.js code that shows a captured scene: same camera, lights and background, with its movement playing. */
  function sceneCode(m) {
    // What the person changed. The model file already has its colors, speed and parts.
    const own = m.custom || {};
    const s = { ...m.model, background: own.background ?? m.model.background, cameraPath: m.model.cameraPath?.map((p) => ({ ...p, t: p.t / (own.speed || 1) })) };
    const c = s.camera || { type: "PerspectiveCamera", fov: 50, near: 0.1, far: 1000, zoom: 1, position: [0, 0, 5], quaternion: [0, 0, 0, 1] };
    const js = JSON.stringify;
    const studio = s.environment || !s.lights.length; // without any light the model would be black
    const camera = c.type === "OrthographicCamera" ? `new THREE.OrthographicCamera(${c.left}, ${c.right}, ${c.top}, ${c.bottom}, ${c.near}, ${c.far})` : `new THREE.PerspectiveCamera(${c.fov}, ${m.w} / ${m.h}, ${c.near}, ${c.far})`;
    const lights = s.lights.map((l) => {
      const o = js(l.color);
      const made = { AmbientLight: `new THREE.AmbientLight(${o}, ${l.intensity})`, HemisphereLight: `new THREE.HemisphereLight(${o}, ${js(l.groundColor)}, ${l.intensity})`, DirectionalLight: `new THREE.DirectionalLight(${o}, ${l.intensity})`, PointLight: `new THREE.PointLight(${o}, ${l.intensity}, ${l.distance}, ${l.decay})`, SpotLight: `new THREE.SpotLight(${o}, ${l.intensity}, ${l.distance}, ${l.angle}, ${l.penumbra}, ${l.decay})`, RectAreaLight: `new THREE.RectAreaLight(${o}, ${l.intensity}, ${l.width}, ${l.height})` }[l.type];
      if (!made) return `// A ${l.type} was here; three.js has no plain copy of it.`;
      const at = l.position && l.type !== "HemisphereLight" ? `, { at: ${js(l.position)}${l.target ? `, to: ${js(l.target)}` : ""}${l.quaternion ? `, turn: ${js(l.quaternion)}` : ""} }` : "";
      return `light(${made}${at});`;
    });
    return `// ${m.file}: a 3D scene captured with Killitz. Needs three.js (npm install three).
// showScene(document.querySelector("#scene"), "/assets/${stemOf(m.file)}.glb")
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
${studio ? 'import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";\n' : ""}
export async function showScene(container, model) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = ${s.renderer.toneMapping};
  renderer.toneMappingExposure = ${s.renderer.exposure};
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
${/^#/.test(s.background) ? `  scene.background = new THREE.Color("${s.background}");\n` : ""}${s.fog ? `  scene.fog = ${s.fog.type === "FogExp2" ? `new THREE.FogExp2("${s.fog.color}", ${s.fog.density})` : `new THREE.Fog("${s.fog.color}", ${s.fog.near}, ${s.fog.far})`};\n` : ""}${studio ? `  // The page's own ${s.environment ? "environment map" : "lighting is made by its shaders and"} can't be captured: this neutral studio stands in for it.
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = ${s.environment?.intensity ?? 1};\n` : ""}
  const camera = ${camera};
  camera.position.set(${c.position.join(", ")});
  camera.quaternion.set(${c.quaternion.join(", ")});
  camera.zoom = ${c.zoom};
${lights.length ? `
  const light = (l, { at, to, turn } = {}) => {
    if (at) l.position.set(...at);
    if (turn) l.quaternion.set(...turn);
    if (to) l.target.position.set(...to), scene.add(l.target);
    scene.add(l);
  };
${lights.map((l) => `  ${l}`).join("\n")}
` : ""}
  const { scene: captured, animations } = await new GLTFLoader().loadAsync(model);
  captured.traverse((o) => { if (o.isLight) o.visible = false; }); // the lights above are exact
  scene.add(captured);
  const mixer = new THREE.AnimationMixer(captured);
  for (const clip of animations) mixer.clipAction(clip).play();
${s.cameraPath ? `
  // The camera's path, as it was recorded.
  const path = ${js(s.cameraPath)};
  const times = path.map((p) => p.t);
  const moves = new THREE.AnimationMixer(camera);
  moves.clipAction(new THREE.AnimationClip("camera", -1, [
    new THREE.VectorKeyframeTrack(".position", times, path.flatMap((p) => p.position)),
    new THREE.QuaternionKeyframeTrack(".quaternion", times, path.flatMap((p) => p.quaternion)),
  ])).play();
` : ""}
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = container;
    renderer.setSize(w, h);
    if (camera.isPerspectiveCamera) camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  };
  fit();
  const watch = new ResizeObserver(fit);
  watch.observe(container);

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let last = performance.now();
  if (!still) renderer.setAnimationLoop((now) => {
    const passed = (now - last) / 1000;
    last = now;
    mixer.update(passed);
${s.cameraPath ? "    moves.update(passed);\n" : ""}    renderer.render(scene, camera);
  });
  return () => {
    renderer.setAnimationLoop(null);
    watch.disconnect();
    renderer.dispose();
    renderer.domElement.remove();
  };
}
`;
  }
  /** What the person was after when they took the part with one of the media tools. */
  const focusLine = (capsule) => (capsule.focus ? `Taken with the ${capsule.focus.name} tool. What matters most here is ${capsule.focus.what}` : "");

  // Pictures and media, each with a stable file name (data-asset in the HTML) so the AI keeps the
  // names and anyone can drop in their own files — or the downloaded asset pack — under the same names.
  function imagesSection(capsule, h, shared = false, seenBg = null) {
    const imgs = (capsule.images || []).filter((i) => {
      if (!seenBg || i.kind === "img") return true;
      if (seenBg.has(i.url)) return false;
      seenBg.add(i.url);
      return true;
    });
    const media = (capsule.media || []).filter((m) => m.kind !== "svg" || m.large);
    const pageAssets = capsule.pageAssets || [];
    if (!imgs.length && !media.length && !pageAssets.length) return "";
    const flags = (m) => ["autoplay", "loop", "muted", "playsinline"].filter((k) => m[k]).join(", ");
    const lines = imgs.slice(0, 40).map((i) => `- \`${i.file || "?"}\`: ${i.url} (${i.w}×${i.h}px, ${i.kind}${i.alt ? `, alt “${i.alt}”` : ""})${i.clip ? `, animated${clipLine(i)}` : ""}`);
    if (imgs.length > 40) lines.push(`- and ${imgs.length - 40} more images in the HTML`);
    for (const m of media.slice(0, 20)) {
      const size = `${m.w}×${m.h}px`;
      if (m.kind === "video")
        lines.push(`- \`${m.file}\`: video ${m.url || "(streamed, no file)"}${m.poster ? `, poster ${m.poster}` : ""} (${size}${flags(m) ? `, ${flags(m)}` : ""})${clipLine(m)}`);
      else if (m.kind === "model") lines.push(`- \`${m.file}\`: 3D model ${m.url}, shown with <${m.viewer}> (${size})${Object.keys(m.options || {}).length ? `. Its settings: ${Object.entries(m.options).map(([k, v]) => (v ? `${k}="${v}"` : k)).join(" ")}` : ""}`);
      else if (m.kind === "lottie") lines.push(`- \`${m.file}\`: Lottie animation ${m.url || "(file not exposed; recreate it or use a video)"} (${size}${m.loop ? ", loop" : ""})${clipLine(m)}${missingLines(m)}`);
      else if (m.kind === "canvas" && m.rive)
        lines.push(`- \`${m.file}\`: Rive interactive animation ${m.url || "(bundled .riv)"} (${size}${m.stateMachine ? `, state machine “${m.stateMachine}”` : ""}). Rebuild with \`@rive-app/react-canvas\` using this \`.riv\` file, not a static image`);
      else if (m.kind === "canvas") {
        const shaderNote = m.shaders?.programs?.length
          ? `\n  - Extracted ${m.shaders.programs.length} raw ${m.shaders.engine || "WebGL"} GLSL shader program${m.shaders.programs.length === 1 ? "" : "s"} in \`${stemOf(m.file)}-shaders.txt\` (uniforms: ${[...new Set(m.shaders.programs.flatMap((p) => Object.keys(p.uniforms || {})))].slice(0, 12).join(", ") || "none"}). Rebuild the live shader canvas from this GLSL instead of a static image`
          : "";
        const clipNote = m.videoClip ? `. A smooth looping video clip (\`${stemOf(m.file)}-clip.webm\`) is in the asset pack as a live fallback if you cannot reconstruct the canvas draw loop in code` : "";
        lines.push(`- \`${m.file}\`: ${m.overlay ? `page-wide WebGL/3D canvas covering ${size} of this part (at ${m.x}, ${m.y})${m.scene ? `, marked ${m.scene}` : ""}` : m.webgl ? `WebGL/3D canvas (three.js or similar) (${size})` : `canvas drawing/animation (${size})`}; its still frame is in the asset pack${m.webgl ? ". It is not empty: rebuild it as a live 3D scene (three.js / React Three Fiber or raw WebGL shader), not a static image" : ""}${m.motion ? (m.motion.animated ? `. It animates continuously: ${m.motion.changed}% of its pixels change within ${m.motion.frameGapMs}ms. The asset pack has ${m.motion.frames || 3} frames (${m.file.replace(/\.[a-z0-9]+$/i, "")}-frame-1…${m.motion.frames || 3}.jpg)${m.sheet ? ` and a timestamped contact sheet (\`${stemOf(m.file)}-frames.jpg\`)` : ""} ${m.motion.frameGapMs}ms apart; study them to rebuild it as a live render loop / shader animation, not a static image` : ". It did not change over a second: a still image will do") : ""}${clipNote}${m.webgl ? modelLines(m) : ""}${shaderNote}`);
      }
      else if (m.kind === "svg" && m.large) lines.push(`- \`${m.file}\`: large inline SVG (${(m.chars || 0).toLocaleString()} characters), shortened in the HTML above; take it from the asset pack and inline it whole`);
      else if (m.kind === "embed") lines.push(`- \`${m.file}\`: embedded frame ${m.url} (${size})`);
      else if (m.kind === "animated svg") lines.push(`- \`${m.file}\`: animated SVG (${size}), inline in the HTML`);
    }
    const intro = shared
      ? [
          media.some((m) => m.kind === "video") ? "Videos keep their autoplay, loop, muted and playsinline settings, and their poster." : "",
          media.some((m) => m.kind === "lottie") ? "A Lottie animation plays with `lottie-react` or `@lottiefiles/dotlottie-react`." : "",
        ].filter(Boolean).join(" ")
      : [
          `Use them at the sizes shown, and keep each file name (\`data-asset\` in the HTML). The files can go in \`public/assets/\` under the same names.`,
          media.some((m) => m.kind === "video") ? "Videos keep their autoplay, loop, muted and playsinline settings, and their poster." : "",
          media.some((m) => m.kind === "lottie") ? "A Lottie animation plays with `lottie-react` or `@lottiefiles/dotlottie-react`." : "",
          imgs.length ? `Image hosts: ${hostsOf(imgs).join(", ")}.` : "",
        ].filter(Boolean).join(" ");
    return [
      `${h} Images and media`,
      ...(intro ? [intro, ""] : []),
      lines.join("\n"),
      pageAssets.length
        ? `3D, texture, video and animation files the page loaded for this part (same URLs; the asset pack downloads the ones the server allows):\n${pageAssets.map((a) => `- ${a.kind}: ${a.url}`).join("\n")}`
        : "",
    ]
      .join("\n")
      .trim();
  }

  /** For a part that is behind a tab: which one, and what it belongs to. */
  const viewLine = (capsule) => {
    const v = capsule.view;
    if (!v) return "";
    const inside = v.path.length > 1 ? ` That switch is itself inside ${v.path.slice(0, -1).map((p) => `“${p}”`).join(", then ")}.` : "";
    return `Behind a tab: this shows only after choosing “${v.path.at(-1)}” in the switch${v.title ? ` of “${clean(v.title)}”` : ""} with ${v.tabs.map((t) => `“${t}”`).join(", ")}. When the page opens, “${v.first}” is chosen.${inside} It takes the place of what “${v.first}” shows, so build it as that tab's content, not as one more section.`;
  };
  /** Where the part is on the page, with a link that opens the page right there. */
  function locationLine({ selection: sel }) {
    if (!sel.link) return "";
    return `See it live: ${sel.link}${sel.pageTop ? ` (${sel.pageTop.toLocaleString("en-US")}px down the page)` : ""}`;
  }
  const clean = (t) => String(t).replace(/[\s\u200b]+/g, " ").trim();
  const short = (t) => (t.length > 48 ? `${t.slice(0, 48).replace(/\s+\S*$/, "")}…` : t);
  const LANDMARK = { header: "Header", nav: "Navigation", footer: "Footer", aside: "Sidebar" };
  /** What a person would call this part: its tab, its place on the page, or its first words. */
  function partName(capsule) {
    if (capsule.view) return `Tab “${capsule.view.path.map(clean).join(" › ")}”${capsule.view.title ? ` in ${short(clean(capsule.view.title))}` : ""}`;
    const { tree, selection, source } = capsule;
    if (LANDMARK[tree.tag]) return LANDMARK[tree.tag];
    // The bar across the top is the header, whatever its tag is.
    if (selection.pageTop < 10 && selection.box.h < 160 && selection.box.w > source.viewport.w * 0.9 && /"tag":"(?:header|nav)"/.test(JSON.stringify(tree))) return LANDMARK.header;
    const words = clean(selection.heading || "") || componentName(capsule).replace(/([a-z0-9])([A-Z])/g, "$1 $2");
    return short(words);
  }

  const CLASSES_NOTE = "Only styles that differ from the browser's own are listed. Elements that look the same share a class.";
  const STATES_NOTE = "State rules (`:hover`, `:focus-visible`, …) are already resolved: one rule per element and state, with the final values.";
  const BOX_NOTE = "Every element uses `box-sizing: border-box` (as Tailwind does), so the styles don't repeat it. Elements that need `content-box` say so.";
  const SR_NOTE = "`sr-only` is the usual visually-hidden utility (Tailwind's `sr-only`).";
  const DELAY_NOTE = "Staggered letters and words carry their own `transition-delay` / `animation-delay` in a `style` attribute; keep those delays.";
  const hasSr = (capsule) => JSON.stringify(capsule.tree).includes('"sr":true');
  const hasDelays = (capsule) => JSON.stringify(capsule.tree).includes('"st":{');
  const transitionNote = (capsule) =>
    capsule.baseTransition
      ? `Every element in this part, the root included, has \`transition: ${capsule.baseTransition}\` unless its class sets its own \`transition\`, so the styles don't repeat it.`
      : "";

  // general=false leaves the notes that apply to every part to a multi-part prompt's head.
  function formatNotes(capsule, general = true) {
    const notes = general ? [CLASSES_NOTE, STATES_NOTE] : [];
    if (capsule.boxSizing === "border-box" && general) notes.push(BOX_NOTE);
    if (general && hasSr(capsule)) notes.push(SR_NOTE);
    if (general && hasDelays(capsule)) notes.push(DELAY_NOTE);
    if (!general && capsule.boxSizing !== "border-box") notes.push("This part does not use border-box sizing.");
    notes.push(transitionNote(capsule));
    return notes.filter(Boolean);
  }

  // shared: the tokens, fonts and general notes are in the head of a multi-part prompt.
  function partSections(capsule, h, shared = false, short = false, ctx = null) {
    const notes = formatNotes(capsule, !shared);
    if (short) {
      const sCss = shortCss(capsule);
      return [
        shared ? "" : `${h} Design\n${list(shortNotes(capsule))}\n\n\`\`\`css\n${oneLine(tokensCss(capsule))}\n\`\`\``,
        shared ? "" : fontsSection(capsule),
        `\`\`\`html\n${shortHtml(capsule)}\n\`\`\``,
        sCss || (shared && transitionNote(capsule))
          ? `${shared && transitionNote(capsule) ? `${transitionNote(capsule)}\n\n` : ""}${sCss ? `\`\`\`css\n${sCss}\n\`\`\`` : ""}`.trim()
          : "",
        imagesSection(capsule, h, shared, ctx?.seenBg || null),
        motionSection(capsule, h, !shared, false),
        interactionsSection(capsule, h),
        fluidSection(capsule, h),
        responsiveSection(capsule, h),
        sceneSection(capsule, h),
        capsule.warnings.length ? `${h} Watch out for\n${list(capsule.warnings)}` : "",
      ];
    }
    const css = toCss(capsule);
    const stylesBlock = css || notes.length || !shared
      ? `${h} Styles (CSS)\n${notes.length ? `${list(notes)}\n\n` : ""}${css ? `\`\`\`css\n${css}\n\`\`\`` : "Uses only the shared styles above."}`
      : "";
    return [
      shared ? "" : `${h} Design tokens\nEvery color, font, corner and shadow, used by name in the styles.\n\n\`\`\`css\n${tokensCss(capsule)}\n\`\`\``,
      shared ? "" : fontsSection(capsule),
      `${h} Structure (HTML)\n\`\`\`html\n${toHtml(capsule, false, ctx?.icons || null)}\n\`\`\``,
      stylesBlock,
      imagesSection(capsule, h, shared, ctx?.seenBg || null),
      motionSection(capsule, h, !shared),
      interactionsSection(capsule, h),
      fluidSection(capsule, h),
      responsiveSection(capsule, h),
      sceneSection(capsule, h),
      capsule.warnings.length ? `${h} Watch out for\n${list(capsule.warnings)}` : "",
    ];
  }

  /** Promotes identical styles across >= 2 parts into shared `.sh-s*` classes, and deduplicates global `*:<state>` rules once. */
  function shareStyles(capsules) {
    const sharedStyles = {};
    const sharedStates = [];
    const seenGlobal = new Set();
    const sortEntries = (o) => Object.entries(o || {}).sort((a, b) => a[0].localeCompare(b[0]));

    // 1. Deduplicate site-wide state rules (*:focus-visible, etc.) once across all parts.
    for (const c of capsules) {
      c.states = (c.states || []).filter((st) => {
        if (st.node !== "*") return true;
        const key = `${st.state}|${JSON.stringify(sortEntries(st.style))}`;
        if (!seenGlobal.has(key)) {
          seenGlobal.add(key);
          sharedStates.push(st);
        }
        return false;
      });
    }

    // 2. Find base classes (style + pseudos + direct states) that appear identically in >= 2 distinct parts.
    const bySig = new Map();
    const PSEUDOS = ["::before", "::after", "::marker"];
    capsules.forEach((c, idx) => {
      const pinned = new Set();
      for (const st of c.states || []) if (st.target) { pinned.add(st.node); pinned.add(st.target); }
      for (const m of c.motion || []) { pinned.add(m.node); (m.nodes || []).forEach((n) => pinned.add(n)); }
      for (const b of c.behaviors || []) pinned.add(b.node);
      for (const f of c.fluid || []) pinned.add(f.sel);
      for (const r of c.responsive || []) for (const x of r.rules || []) pinned.add(x.sel);

      const baseNames = Object.keys(c.styles || {}).filter((k) => !k.includes(":"));
      for (const cls of baseNames) {
        if (pinned.has(cls)) continue;
        const base = c.styles[cls];
        if (!base || !Object.keys(base).length) continue;
        const pseudos = [];
        for (const ps of PSEUDOS) if (c.styles[cls + ps]) pseudos.push([ps, sortEntries(c.styles[cls + ps])]);
        const direct = (c.states || [])
          .filter((st) => st.node === cls && !st.target)
          .map((st) => [st.state, sortEntries(st.style)])
          .sort((a, b) => a[0].localeCompare(b[0]));
        const sig = JSON.stringify([sortEntries(base), pseudos, direct]);
        if (!bySig.has(sig)) bySig.set(sig, { parts: new Set(), refs: [], base, pseudos, direct });
        const entry = bySig.get(sig);
        entry.parts.add(idx);
        entry.refs.push({ idx, cls });
      }
    });

    let shSeq = 0;
    const renames = capsules.map(() => new Map());
    for (const entry of bySig.values()) {
      if (entry.parts.size < 2) continue;
      const shName = `sh-s${++shSeq}`;
      sharedStyles[shName] = entry.base;
      for (const [ps, pairs] of entry.pseudos) sharedStyles[shName + ps] = Object.fromEntries(pairs);
      for (const [state, pairs] of entry.direct) sharedStates.push({ node: shName, state, style: Object.fromEntries(pairs) });
      for (const { idx, cls } of entry.refs) renames[idx].set(cls, shName);
    }

    // 3. Also deduplicate shared state-only classes (.pN-hK) with identical state rules across >= 2 parts.
    const hBySig = new Map();
    capsules.forEach((c, idx) => {
      const byH = new Map();
      for (const st of c.states || []) {
        if (st.target || !/-h\d+$/.test(st.node)) continue;
        if (!byH.has(st.node)) byH.set(st.node, []);
        byH.get(st.node).push([st.state, sortEntries(st.style)]);
      }
      for (const [hCls, list] of byH) {
        list.sort((a, b) => a[0].localeCompare(b[0]));
        const sig = JSON.stringify(list);
        if (!hBySig.has(sig)) hBySig.set(sig, { parts: new Set(), refs: [], list });
        const entry = hBySig.get(sig);
        entry.parts.add(idx);
        entry.refs.push({ idx, cls: hCls });
      }
    });
    let shHSeq = 0;
    const hRenames = capsules.map(() => new Map());
    for (const entry of hBySig.values()) {
      if (entry.parts.size < 2) continue;
      const shH = `sh-h${++shHSeq}`;
      for (const [state, pairs] of entry.list) sharedStates.push({ node: shH, state, style: Object.fromEntries(pairs) });
      for (const { idx, cls } of entry.refs) hRenames[idx].set(cls, shH);
    }

    // Apply renames and remove promoted rules from individual parts.
    capsules.forEach((c, idx) => {
      const sMap = renames[idx];
      const hMap = hRenames[idx];
      if (!sMap.size && !hMap.size) return;
      for (const oldCls of sMap.keys()) {
        delete c.styles[oldCls];
        for (const ps of PSEUDOS) delete c.styles[oldCls + ps];
      }
      c.states = (c.states || []).filter((st) => st.target || (!sMap.has(st.node) && !hMap.has(st.node)));
      const walk = (n) => {
        if (!n || typeof n === "string") return;
        if (n.s && sMap.has(n.s)) n.s = sMap.get(n.s);
        if (n.h && hMap.has(n.h)) n.h = hMap.get(n.h);
        (n.children || []).forEach(walk);
      };
      walk(c.tree);
    });

    const css = toCss({ styles: sharedStyles, states: sharedStates, keyframes: [] });
    return { css, hasSharedClasses: shSeq > 0 || shHSeq > 0 };
  }

  function buildPrompt(capsule, target = "react-tailwind", anonymize = false, short = false) {
    const { source, selection } = capsule;
    const { w, h } = selection.box;
    return [
      `# Rebuild this UI`,
      list([
        `Captured from: ${source.url}${source.title ? ` (“${clean(source.title)}”)` : ""}`,
        `Element: \`${selection.selector}\``,
        `Size: ${w}×${h}px, in a window ${source.viewport.w}px wide`,
        `Page background: ${selection.background}`,
        locationLine(capsule),
        viewLine(capsule),
        focusLine(capsule),
      ].filter(Boolean)),
      changes(capsule.instructions),
      capsule.note ? `Note from the user about this element: ${capsule.note}` : "",
      taskSection(
        "Rebuild this UI as an exact copy, not a redesign. The HTML and CSS below were read from the live page, so every value you need is here.",
        TARGETS[target] || TARGETS["react-tailwind"],
        anonymize,
        checks([capsule], `Size: ${w}×${h}px in a window ${source.viewport.w}px wide.`),
        short,
      ),
      ...partSections(capsule, "##", false, short),
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  /** What several parts share, once, and each part by itself. Used for a page and for a whole site, so a color has one name everywhere.
   *  items: [{ capsule, note, facts }]. Part numbers count from 1 and are also in the class names: Part 3 uses p3-. */
  function describe(items, h = "##", short = false) {
    const { capsules, tokens } = shareTokens(items.map((it, i) => prefixed(it.capsule, `p${i + 1}-`, true)));
    shareKeyframes(capsules);
    const merged = {
      tokens,
      fontLinks: [...new Set(capsules.flatMap((c) => c.fontLinks || []))],
      fontFaces: [...new Set(capsules.flatMap((c) => c.fontFaces || []))],
      styles: Object.assign({}, ...capsules.map((c) => c.styles)),
      states: capsules.flatMap((c) => c.states),
    };
    const sharedStyle = shareStyles(capsules);
    const sharedIcons = collectSharedIcons(capsules);
    const allImgs = capsules.flatMap((c) => c.images || []);
    const allMedia = capsules.flatMap((c) => (c.media || []).filter((m) => m.kind !== "svg" || m.large));
    const notes = [
      sharedStyle.hasSharedClasses
        ? "Classes starting with `sh-` (like `.sh-s1`) are shared across parts and defined in Shared styles above; classes starting with a part's number (`.p3-s1`) belong to that part. They are for reading; name your own as you like."
        : "Classes start with the part's number: `.p3-s1` belongs to Part 3. They are for reading; name your own as you like.",
      CLASSES_NOTE,
      STATES_NOTE,
    ];
    if (capsules.every((c) => c.boxSizing === "border-box")) notes.push(BOX_NOTE);
    else if (capsules.some((c) => c.boxSizing === "border-box")) notes.push(BOX_NOTE.replace("Every element uses", "Unless a part says otherwise, every element uses"));
    if (capsules.some(hasSr)) notes.push(SR_NOTE);
    if (capsules.some(hasDelays)) notes.push(DELAY_NOTE);
    if (allImgs.length || allMedia.length) {
      const hosts = hostsOf(allImgs);
      notes.push(`Images and media keep their file names (\`data-asset\` in the HTML) for \`public/assets/\`.${hosts.length ? ` Image hosts: ${hosts.join(", ")}.` : ""}`);
    }
    const seenBg = new Set();
    return {
      shared: [
        `## Design tokens\nEvery color, font, corner and shadow, used by name in all parts. Set them up first.\n\n\`\`\`css\n${short ? oneLine(tokensCss(merged)) : tokensCss(merged)}\n\`\`\``,
        sharedStyle.css ? `## Shared styles\nStyles shared across multiple parts and site-wide state rules.\n\n\`\`\`css\n${short ? oneLine(sharedStyle.css) : sharedStyle.css}\n\`\`\`` : "",
        sharedIcons.defs && !short ? `## Shared icons\nRepeated inline SVG icons referenced with \`<use href="#uk-i1"/>\` in the parts below.\n\n\`\`\`html\n${sharedIcons.defs}\n\`\`\`` : "",
        fontsSection(merged),
        `## How to read the code\n${list(short ? [...notes.slice(0, 2), ...notes.slice(3), REPEAT_NOTE, SAME_NOTE] : notes)}`,
        items.some((it) => hasMotion(it.capsule)) ? [`## Motion\n${MOTION_INTRO}`, libsLine([...new Set(capsules.flatMap((c) => c.libs || []))])].filter(Boolean).join("\n") : "",
      ].filter(Boolean),
      parts: items.map((it, i) => {
        const c = capsules[i];
        return [
          `${h} Part ${i + 1}: ${partName(c)} (${c.selection.box.w}×${c.selection.box.h}px)\n` +
          list([`Element: \`${c.selection.selector}\``, ...(it.facts || []), locationLine(c), viewLine(c), focusLine(c)].filter(Boolean)),
          it.note ? `Note from the user about this part: ${it.note}` : "",
          ...partSections(c, `${h}#`, true, short, { icons: sharedIcons.map.size ? sharedIcons.map : null, seenBg }),
        ]
          .filter(Boolean)
          .join("\n\n");
      }),
    };
  }
  const cell = (t) => String(t).replace(/\|/g, "\\|");

  /** items: [{ capsule, note }]. One item gives the single-part prompt; several give one prompt with numbered parts. */
  function buildMultiPrompt(items, { target = "react-tailwind", anonymize = false, instructions = "", scan = false, short = false } = {}) {
    if (!items.length) return "";
    if (items.length === 1) return buildPrompt({ ...items[0].capsule, note: items[0].note, instructions }, target, anonymize, short);
    const { source, selection } = items[0].capsule;
    const tabs = items.some((it) => it.capsule.view);
    const { shared, parts } = describe(items, "##", short);
    const how = [
      ...(TARGETS[target] || TARGETS["react-tailwind"]),
      scan ? "Build one component per part, and a page component that stacks them in order." : "Build each part as its own component, and a default component that shows them in order.",
      ...(scan && tabs ? ["Parts named “Tab” aren't stacked. Make the page's tabs work, with the keyboard too, and show each of these parts when its tab is chosen."] : []),
    ];
    return [
      scan ? "# Rebuild this page" : "# Rebuild this UI",
      list([
        `Captured from: ${source.url}${source.title ? ` (“${clean(source.title)}”)` : ""}`,
        `Parts: ${items.length}${scan ? `, the page from top to bottom${tabs ? ", then what is behind its tabs" : ""}` : ""}`,
        `Window: ${source.viewport.w}px wide`,
        `Page background: ${selection.background}`,
      ]),
      changes(instructions),
      taskSection(
        `Rebuild ${scan ? "this page" : "these parts"} as an exact copy, not a redesign. The HTML and CSS below were read from the live page, so every value you need is here. Work through the parts one at a time.`,
        how,
        anonymize,
        checks(items.map((it) => it.capsule), `Size: at ${source.viewport.w}px wide, every part has the width and height in its heading.`),
        short,
      ),
      `## Parts\nScreenshots, if attached, are in this order.\n\n| Part | What it is | Size | From the top |\n|---|---|---|---|\n${items.map(({ capsule: c }, i) => `| ${i + 1} | ${cell(partName(c))} | ${c.selection.box.w}×${c.selection.box.h}px | ${c.selection.pageTop === undefined ? "" : `${c.selection.pageTop.toLocaleString("en-US")}px`} |`).join("\n")}`,
      ...shared,
      ...parts,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  /** Gives several capsules one token set: equal values share a name, numbered by first use. */
  function shareTokens(capsules) {
    const tokens = { colors: {}, fonts: {}, radii: {}, shadows: {}, spacing: [], colorRoles: {} };
    for (const c of capsules) for (const [v, r] of Object.entries(c.tokens.colorRoles || {})) tokens.colorRoles[v] ??= r;
    const kinds = [["colors", "c"], ["fonts", "f"], ["radii", "r"], ["shadows", "sh"]];
    const byValue = Object.fromEntries(kinds.map(([kind]) => [kind, new Map()]));
    const out = capsules.map((c) => {
      const rename = new Map();
      for (const [kind, pre] of kinds) {
        for (const [k, val] of byIndex(c.tokens[kind])) {
          const key = kind === "fonts" ? val.family : val;
          if (!byValue[kind].has(key)) {
            const name = `${pre}${byValue[kind].size + 1}`;
            byValue[kind].set(key, name);
            tokens[kind][name] = kind === "fonts" ? { ...val } : val;
          } else if (kind === "fonts" && val.googleFont) tokens.fonts[byValue.fonts.get(key)].googleFont = true;
          rename.set(k, byValue[kind].get(key));
        }
      }
      const v = (s) => String(s).replace(/var\(--((?:c|f|r|sh)\d+)\)/g, (m, k) => (rename.has(k) ? `var(--${rename.get(k)})` : m));
      const vals = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, v(x)]));
      return {
        ...c,
        tokens,
        styles: Object.fromEntries(Object.entries(c.styles).map(([k, s]) => [k, vals(s)])),
        states: c.states.map((st) => ({ ...st, style: vals(st.style) })),
        keyframes: c.keyframes.map(v),
        baseTransition: c.baseTransition && v(c.baseTransition),
      };
    });
    return { capsules: out, tokens };
  }

  /** Each @keyframes is listed once; a part whose keyframes differ under the same name gets its own name. */
  function shareKeyframes(capsules) {
    const known = new Map(); // name → text
    capsules.forEach((c, i) => {
      const renames = new Map();
      c.keyframes = c.keyframes.filter((text) => {
        const name = (text.match(/^@keyframes\s+([\w-]+)/) || [])[1];
        if (!name) return true;
        const norm = (t) => t.replace(/\s+/g, " ").trim();
        if (!known.has(name)) {
          known.set(name, norm(text));
          return true;
        }
        if (known.get(name) === norm(text)) return false;
        renames.set(name, `p${i + 1}-${name}`);
        return true;
      });
      if (!renames.size) return;
      const re = new RegExp(`(^|[\\s,])(${[...renames.keys()].join("|")})(?=$|[\\s,])`, "g");
      const fix = (s) => s.replace(re, (_, pre, n) => pre + renames.get(n));
      c.keyframes = c.keyframes.map((t) => t.replace(/^(@keyframes\s+)([\w-]+)/, (m, a, n) => (renames.has(n) ? a + renames.get(n) : m)));
      for (const s of Object.values(c.styles)) if (s.animation) s.animation = fix(s.animation);
      for (const st of c.states) if (st.style.animation) st.style.animation = fix(st.style.animation);
    });
  }

  /** The captured design as a standalone HTML + CSS snippet — no AI involved. */
  function buildCode(items) {
    const many = items.length > 1;
    const links = new Set();
    const styles = [SR_ONLY];
    if (items.some((it) => it.capsule.boxSizing === "border-box")) styles.push("*,::before,::after{box-sizing:border-box}");
    const bodies = [];
    items.forEach((it, i) => {
      const c = many ? prefixed(it.capsule, `p${i + 1}-`) : it.capsule;
      (c.fontLinks || []).forEach((l) => links.add(l));
      const root = c.tree.s ? `.${c.tree.s}` : null;
      const base = c.baseTransition && root ? `${root},${root} *{transition:${c.baseTransition}}` : "";
      styles.push(...(c.fontFaces || []), tokensCss(c), base, toCss(c), motionCss(c));
      bodies.push(`<!-- ${c.selection.selector} · ${c.selection.box.w}×${c.selection.box.h} -->\n${toHtml(c, true)}`);
    });
    const first = items[0].capsule;
    return [
      `<!-- Captured with Killitz from ${first.source.url} -->`,
      ...[...links].map((l) => `<link rel="stylesheet" href="${escAttr(l)}">`),
      `<style>\n${styles.filter(Boolean).join("\n")}\n</style>`,
      ...bodies,
    ].join("\n");
  }

  /** The copied code as a page that opens on its own. */
  function buildPage(items) {
    const code = buildCode(items);
    const first = items[0].capsule;
    const end = code.indexOf("</style>") + "</style>".length;
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(first.source.title || first.selection.selector)}</title>
${code.slice(0, end)}
<style>body{margin:0;padding:24px;background:${first.selection.background || "#ffffff"}}</style>
</head>
<body>
${code.slice(end).trim()}
</body>
</html>
`;
  }

  // ---------- React: the same HTML and CSS as one component file, with no package to install ----------
  const JSX_ATTR = { class: "className", for: "htmlFor", tabindex: "tabIndex", readonly: "readOnly", maxlength: "maxLength", minlength: "minLength", colspan: "colSpan", rowspan: "rowSpan", srcset: "srcSet", crossorigin: "crossOrigin", autoplay: "autoPlay", playsinline: "playsInline", autocomplete: "autoComplete", contenteditable: "contentEditable", spellcheck: "spellCheck", inputmode: "inputMode", datetime: "dateTime", novalidate: "noValidate", allowfullscreen: "allowFullScreen", referrerpolicy: "referrerPolicy", enterkeyhint: "enterKeyHint", usemap: "useMap", frameborder: "frameBorder" };
  const BOOLEAN = /^(checked|disabled|multiple|muted|loop|open|required|selected|hidden|inert|controls|readonly|autoplay|playsinline|novalidate|allowfullscreen)$/i;
  const NUMBERS = /^(tabindex|rowspan|colspan|maxlength|minlength|rows|cols|size)$/i;
  const camel = (s) => s.replace(/[-:]([a-z])/g, (_, c) => c.toUpperCase());
  const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, "\u00a0").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, "&");
  function jsxStyle(css) {
    const list = css.split(/;(?![^(]*\))/).map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]).filter(([k, v]) => k && v);
    return `{{ ${list.map(([k, v]) => `${k.startsWith("--") ? JSON.stringify(k) : camel(k.replace(/^-ms-/, "ms-"))}: ${JSON.stringify(v)}`).join(", ")} }}`;
  }
  /** Our own output is well formed, so a small reader is enough: tags, attributes and text. */
  function toJsx(html) {
    let out = "", form = "", pre = 0;
    for (const m of html.matchAll(/<!--[\s\S]*?-->|<\/([\w:-]+)\s*>|<([\w:-]+)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)/g)) {
      const [whole, close, open, attrs, self, text] = m;
      if (whole.startsWith("<!--")) continue;
      if (close) {
        if (close === "pre" && pre) pre--;
        if (!VOID.has(close)) out += `</${close}>`;
      } else if (open) {
        form = open;
        if (open === "pre" && !self) pre++;
        let a = "";
        for (const [, key, d, s] of (attrs || "").matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
          const v = d ?? s;
          if (/^(xmlns(:.*)?|version|xml:space)$/.test(key)) continue;
          if (key === "style") { if (v) a += ` style=${jsxStyle(unesc(v))}`; continue; }
          let name = JSX_ATTR[key.toLowerCase()] || (/^(data|aria)-/.test(key) ? key : camel(key));
          if (/^(input|textarea|select)$/.test(form) && (key === "value" || key === "checked")) name = key === "value" ? "defaultValue" : "defaultChecked";
          if (BOOLEAN.test(key) && (v === undefined || v === "" || v === "true" || v === key)) a += ` ${name}`;
          else if (NUMBERS.test(key) && /^-?\d+$/.test(v ?? "")) a += ` ${name}={${v}}`;
          else { const raw = unesc(v ?? ""); a += ` ${name}=${/["\\\n{}&]/.test(raw) ? `{${JSON.stringify(raw)}}` : `"${raw}"`}`; }
        }
        out += `<${open}${a}${self || VOID.has(open) ? " /" : ""}>`;
      } else if (pre) out += `{${JSON.stringify(unesc(text))}}`;
      else if (!text.trim()) out += text.includes("\n") ? text : '{" "}';
      else {
        // JSX drops spaces next to a line break, so text that needs them, or a brace, is written as a string.
        const [, lead, body, tail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
        const edge = (s) => (!s ? "" : s.includes("\n") ? s : null);
        const plain = edge(lead) !== null && edge(tail) !== null && !/[{}\n]| {2}/.test(body);
        out += plain ? text : `${lead.includes("\n") ? lead : ""}{${JSON.stringify(unesc(`${lead.includes("\n") ? "" : lead}${body}${tail.includes("\n") ? "" : tail}`))}}${tail.includes("\n") ? tail : ""}`;
      }
    }
    return out;
  }
  const TAG_NAMES = { a: "Link", button: "Button", nav: "Nav", header: "Header", footer: "Footer", section: "Section", form: "Form", table: "Table", ul: "List", ol: "List", img: "Picture", svg: "Icon", article: "Card", aside: "Sidebar", input: "Field" };
  /** A component name from its first words: "Welcome back" gives WelcomeBack. */
  function componentName(capsule) {
    let words = "";
    const walk = (n) => {
      if (words) return;
      if (typeof n === "string") words = /[a-z]{2}/i.test(n) ? n : "";
      else if (!n.sr) (n.children || []).forEach(walk);
    };
    walk(capsule.tree);
    const name = (words.normalize("NFKD").match(/[A-Za-z][A-Za-z0-9]*/g) || []).slice(0, 3).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join("").slice(0, 32);
    if (!name && capsule.tree.tag === "svg" && capsule.selection.box.w > 80) return "Drawing";
    return name || TAG_NAMES[capsule.tree.tag] || "Block";
  }
  /** items: [{ capsule }]. One file: a component for each part and, when there are several, one that stacks them. */
  function buildReact(items) {
    const used = new Set();
    const links = new Set();
    const css = new Set();
    const parts = items.map((it) => {
      const base = componentName(it.capsule);
      let name = base;
      for (let k = 2; used.has(name) || name === "Page"; k++) name = `${base}${k}`;
      used.add(name);
      // Its own prefix, so nothing here touches the styles of the project it lands in.
      const p = `${name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}-`;
      const c = prefixed(it.capsule, p);
      (c.fontLinks || []).forEach((l) => links.add(l));
      (c.fontFaces || []).forEach((f) => css.add(f));
      const root = c.tree.s ? `.${c.tree.s}` : "";
      if (root && c.boxSizing === "border-box") css.add([root, `${root} *`, `${root}::before`, `${root}::after`, `${root} *::before`, `${root} *::after`].join(", ") + " { box-sizing: border-box; }");
      if (hasSr(c)) css.add(SR_ONLY);
      if (root) css.add(`:where(${root}) :where(h1, h2, h3, h4, h5, h6, p, ul, ol, dl, dd, figure, blockquote, pre) { margin: 0; }`);
      if (c.baseTransition && root) css.add(`${root}, ${root} * { transition: ${c.baseTransition}; }`);
      for (const block of [tokensCss(c), toCss(c), motionCss(c)]) if (block) css.add(block);
      return { name, jsx: toJsx(toHtml(c, true)).trim() };
    });
    const indent = (s, by) => s.split("\n").map((l) => (l ? by + l : l)).join("\n");
    const head = [...[...links].map((l) => `      <link rel="stylesheet" href=${JSON.stringify(l)} />`), "      <style dangerouslySetInnerHTML={{ __html: css }} />"].join("\n");
    const literal = [...css].join("\n").replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
    const wrap = (body) => `(\n    <>\n${head}\n${indent(body, "      ")}\n    </>\n  )`;
    const source = items[0].capsule.source;
    return [
      `// Captured with Killitz from ${source.url}`,
      "// The exact design as one React file. Replace the text, pictures, logos and fonts you have no right to use.",
      "",
      `const css = \`\n${literal}\n\`;`,
      "",
      ...(parts.length === 1
        ? [`export default function ${parts[0].name}() {\n  return ${wrap(parts[0].jsx)};\n}`]
        : [...parts.map((p) => `export function ${p.name}() {\n  return (\n${indent(p.jsx, "    ")}\n  );\n}\n`), `export default function Page() {\n  return ${wrap(parts.map((p) => `<${p.name} />`).join("\n"))};\n}`]),
      "",
    ].join("\n");
  }

  // ---------- the short form: everything the full prompt has, in fewer tokens ----------
  /** Elements that change in the same way share one name, unless something else refers to them by their own. */
  function joinStates(capsule) {
    const refs = JSON.stringify([capsule.motion || [], capsule.behaviors || [], capsule.fluid || [], capsule.states.filter((s) => s.target), capsule.focus || null]);
    const by = new Map();
    for (const s of capsule.states) if (s.node !== "*") by.set(s.node, [...(by.get(s.node) || []), s]);
    const names = new Map(), rename = new Map();
    for (const [node, list] of by) {
      if (new RegExp(`\\b${node}\\b`).test(refs)) continue;
      const key = JSON.stringify(list.map((s) => [s.state, s.style]));
      if (!names.has(key)) names.set(key, node);
      rename.set(node, names.get(key));
    }
    const used = new Set([...rename.values(), ...by.keys()]);
    const walk = (n) => {
      if (typeof n === "string") return n;
      const { id, children, ...rest } = n;
      const own = rename.get(id) || (id && (used.has(id) || new RegExp(`\\b${id}\\b`).test(refs)) ? id : null);
      return { ...rest, ...(own ? { id: own } : {}), ...(children ? { children: children.map(walk) } : {}) };
    };
    return { ...capsule, tree: walk(capsule.tree), states: capsule.states.filter((s) => !rename.has(s.node) || rename.get(s.node) === s.node) };
  }
  /** Four equal borders are one, and so on. */
  function shorter(style) {
    const s = { ...style };
    for (const part of ["color", "width", "style"]) {
      const keys = ["top", "right", "bottom", "left"].map((k) => `border-${k}-${part}`);
      if (keys.every((k) => s[k] !== undefined && s[k] === s[keys[0]])) {
        const v = s[keys[0]];
        for (const k of keys) delete s[k];
        s[`border-${part}`] = v;
      }
    }
    for (const k of Object.keys(s)) if (/^(margin|padding)$/.test(k)) s[k] = s[k].replace(/\b0px\b/g, "0").replace(/^(\S+) (\S+) \1 \2$/, "$1 $2").replace(/^(\S+) \1$/, "$1");
    return s;
  }
  const shortCapsule = (capsule) => {
    const c = joinStates(capsule);
    return { ...c, styles: Object.fromEntries(Object.entries(c.styles).map(([k, s]) => [k, shorter(s)])), states: c.states.map((s) => ({ ...s, style: shorter(s.style) })) };
  };
  const oneLine = (css) => css.replace(/\{\s*([^{}]*?)\s*\}/g, (_, body) => `{ ${body.replace(/\s*\n\s*/g, " ")} }`).replace(/(@(?:-webkit-)?keyframes [\w-]+\s*)\{([\s\S]*?\})\s*\}/g, (_, a, b) => `${a.trim()} { ${b.trim().replace(/\s*\n\s*/g, " ")} }`).replace(/\n\s*\n/g, "\n");
  /** What several classes have in common, written once in front of them. Related longhands stay together, so nothing is overridden. */
  function shared(styles) {
    const by = new Map();
    for (const [cls, s] of Object.entries(styles)) {
      if (cls.includes(":")) continue;
      const keys = Object.keys(s);
      for (const k of keys) {
        if (k !== "border-radius" && keys.some((x) => x !== k && x !== "border-radius" && (x.startsWith(`${k}-`) || k.startsWith(`${x}-`)))) continue;
        const d = `${k}: ${s[k]};`;
        by.set(d, [...(by.get(d) || []), cls]);
      }
    }
    const groups = new Map();
    for (const [d, list] of by) if (list.length > 1) groups.set(list.join(), [...(groups.get(list.join()) || []), d]);
    const rest = Object.fromEntries(Object.entries(styles).map(([k, s]) => [k, { ...s }]));
    const rules = [];
    for (const [key, list] of groups) {
      const classes = key.split(","), text = list.join(" ");
      const names = classes.map((c) => `.${c}`).join(", ");
      if (text.length * (classes.length - 1) < names.length + 12) continue;
      rules.push(`${names} { ${text} }`);
      for (const c of classes) for (const d of list) delete rest[c][d.slice(0, d.indexOf(":"))];
    }
    return { rules, rest };
  }
  const shortCss = (capsule) => {
    const c = shortCapsule(capsule);
    const { rules, rest } = shared(c.styles);
    return oneLine([...rules, toCss({ ...c, styles: rest }), motionCss(capsule)].filter(Boolean).join("\n"));
  };
  const flatTokens = ({ tokens: t }) => Object.fromEntries([...byIndex(t.colors), ...byIndex(t.fonts).map(([k, f]) => [k, f.family]), ...byIndex(t.radii), ...byIndex(t.shadows)]);

  // Siblings built the same way are written once. The others are a list of what is in them, in the same order.
  const VARY = /^(src|srcset|href|alt|title|aria-label|data-asset|width|height|id|for|value|datetime)$/;
  const shapeOf = (n) => {
    if (typeof n === "string") return "#";
    if (n.svg) return `svg:${n.s || ""}:${n.h || ""}:${n.id || ""}:${n.svg.length}:${n.svg}`;
    return `${n.tag}.${n.s || ""}.${n.h || ""}.${n.id || ""}.${n.sr ? 1 : 0}.${JSON.stringify(n.st || 0)}.${JSON.stringify(Object.entries(n.a || {}).map(([k, v]) => [k, VARY.test(k) ? 0 : v]))}(${(n.children || []).map(shapeOf).join()})`;
  };
  const wordsOf = (n, out = []) => {
    if (typeof n === "string") out.push(n.trim());
    else {
      for (const [k, v] of Object.entries(n.a || {})) if (VARY.test(k)) out.push(v);
      for (const k of n.children || []) wordsOf(k, out);
    }
    return out;
  };
  const REPEAT = "uk-repeat";
  function fold(n) {
    if (typeof n === "string" || !n.children) return n;
    const out = [];
    for (let i = 0; i < n.children.length; ) {
      const k = n.children[i];
      let j = i + 1;
      if (typeof k !== "string") {
        const shape = shapeOf(k);
        while (j < n.children.length && typeof n.children[j] !== "string" && shapeOf(n.children[j]) === shape) j++;
      }
      out.push(fold(k));
      const same = n.children.slice(i + 1, j);
      const rows = same.map((x) => wordsOf(x));
      const list = `${same.length} more the same${rows.some((r) => r.length) ? `, with: ${rows.map((r) => r.map((w) => JSON.stringify(w)).join(", ")).join(" | ")}` : ""}`;
      const plain = [], hold = { children: same };
      for (const x of same) renderNode(x, 0, plain, { full: null, rows: new Set() });
      // Only when it is shorter: two small icons are clearer written out.
      if (same.length && list.length + 20 < plain.join("\n").length) out.push({ tag: REPEAT, children: [list.replace(/--+>?/g, "–")] });
      else out.push(...hold.children.map(fold));
      i = j;
    }
    return { ...n, children: out };
  }
  // Icons are most of a dense page. One that comes back is named the first time and called by its name after that.
  // Path numbers keep two decimals: a hundredth of a unit is far below a pixel in a normal icon.
  function shortDrawings(html) {
    const all = html.match(/<svg\b[\s\S]*?<\/svg>/g) || [];
    const bare = (s) => s.replace(/^<svg class="[^"]*"/, "<svg");
    const count = new Map();
    for (const s of all) count.set(bare(s), (count.get(bare(s)) || 0) + 1);
    const names = new Map();
    return html.replace(/<svg\b[\s\S]*?<\/svg>/g, (s) => {
      const key = bare(s), cls = /^<svg( class="[^"]*")/.exec(s)?.[1] || "";
      if (names.has(key)) return `<svg${cls} data-same="${names.get(key)}"/>`;
      const width = Number(/viewBox="\s*\S+\s+\S+\s+([\d.]+)/.exec(s)?.[1]);
      const thin = width >= 12 ? s.replace(/ (d|points)="([^"]*)"/g, (_, k, v) => ` ${k}="${v.replace(/(\.\d\d)\d+/g, "$1")}"`) : s;
      if (count.get(key) < 2 || key.length < 120) return thin;
      names.set(key, `i${names.size + 1}`);
      return thin.replace(/^<svg( class="[^"]*")?/, `<svg$1 data-name="${names.get(key)}"`);
    });
  }
  const shortHtml = (capsule) => {
    const c = shortCapsule(capsule);
    const html = shortDrawings(toHtml({ ...c, tree: fold(c.tree) }));
    return html.replace(new RegExp(`<${REPEAT}>([\\s\\S]*?)</${REPEAT}>`, "g"), (_, t) => `<!-- ${unesc(t.replace(/\s*\n\s*/g, " "))} -->`).replace(/^( +)/gm, (m) => " ".repeat(m.length / 2));
  };

  /** Only what moves: when, which elements, from what to what, how long. Small enough to read and to change. */
  function motionData(capsule) {
    const out = [];
    const name = new Map();
    const walk = (n) => {
      if (typeof n === "string") return;
      const words = tidyWords(n);
      for (const k of [n.s, n.h, n.id]) if (k && !name.has(k)) name.set(k, `${n.tag}${words ? ` “${words}”` : ""}`);
      (n.children || []).forEach(walk);
    };
    walk(capsule.tree);
    const t = flatTokens(capsule);
    const real = (v) => String(v).replace(/var\(--(\w+)\)/g, (m, k) => t[k] ?? m);
    const vals = (s) => Object.fromEntries(Object.entries(shorter(s)).map(([k, v]) => [k, real(v)]));
    const frames = (a) => capsule.keyframes.find((k) => new RegExp(`(^|\\s|,)${(/^@(?:-webkit-)?keyframes\s+([\w-]+)/.exec(k) || [])[1]}(\\s|,|$)`).test(a));
    const seen = new Set();
    for (const s of capsule.states) {
      const key = JSON.stringify([s.state, s.style]);
      if (seen.has(key)) continue;
      seen.add(key);
      const node = (function find(n) { return typeof n === "string" ? null : (n.id === s.node || n.h === s.node || n.s === s.node) ? n : (n.children || []).map(find).find(Boolean); })(capsule.tree);
      out.push({ when: s.state, what: name.get(s.target || s.node) || s.node, to: vals(s.style), transition: capsule.styles[node?.s]?.transition || capsule.baseTransition || "none" });
    }
    for (const [k, s] of Object.entries(capsule.styles)) if (s.animation && !/^none/.test(s.animation)) out.push({ when: "on its own", what: name.get(k.split(":")[0]) || k, animation: real(s.animation), keyframes: frames(s.animation)?.replace(/\s+/g, " ") });
    for (const m of capsule.motion || []) out.push({ when: { entrance: "page load", framer: "Framer Motion / Motion", scrub: "scroll scrub", scroll: "scrolled into view", gsap: "GSAP", hover: "hover", interaction: "click" }[m.source] || "script", what: (m.nodes || [m.node]).filter(Boolean).slice(0, 4).map((n) => name.get(n) || n).join(", "), ...(m.note ? { does: m.note } : {}), ...(m.animation ? { animation: m.animation, keyframes: String(m.keyframes || "").replace(/\s+/g, " ") } : {}) });
    return out;
  }
  const tidyWords = (n) => {
    const w = (function read(x) { return typeof x === "string" ? x : x.sr ? "" : (x.children || []).map(read).join(" "); })(n).replace(/\s+/g, " ").trim();
    return w.length > 32 ? `${w.slice(0, 31)}…` : w;
  };
  /** The motion alone, as a prompt: for a page that has its own look and only needs to move like this. */
  function buildMotion(items) {
    const parts = items.map((it) => ({ c: it.capsule, list: motionData(it.capsule) })).filter((p) => p.list.length);
    if (!parts.length) return "";
    const line = (m) => [`**${m.when[0].toUpperCase()}${m.when.slice(1)}**, ${m.what}`, m.to && `to ${Object.entries(m.to).map(([k, v]) => `\`${k}: ${v}\``).join(", ")}`, m.transition && `transition \`${m.transition}\``, m.animation && `animation \`${m.animation}\``, m.keyframes && `\`${m.keyframes}\``, m.does].filter(Boolean).join(" · ");
    return [
      "# Give my page this motion",
      list([`Seen on: ${parts[0].c.source.url}`, "Add only the movement. Keep my layout, colors and words.", "Match each element here with the one that does the same job on my page.", "Same trigger, time and curve. Use CSS where it can do it, and the animation library my project has for the rest.", "Move only `transform` and `opacity` where possible, and hold still under `prefers-reduced-motion: reduce`."]),
      ...parts.map((p) => `## ${partName(p.c)}\n${[libsLine(p.c.libs), list(p.list.map(line))].filter(Boolean).join("\n\n")}`),
    ].join("\n\n");
  }

  /** The capture as short JSON: the same HTML and CSS as the short prompt, without pictures inside. */
  function buildJson(items) {
    const one = ({ capsule: c }) => ({
      from: c.source.url,
      element: c.selection.selector,
      size: [c.selection.box.w, c.selection.box.h],
      window: c.source.viewport.w,
      background: c.selection.background,
      ...(c.note ? { note: c.note } : {}),
      ...(c.annotations ? { annotations: c.annotations } : {}),
      tokens: flatTokens(c),
      html: shortHtml(c),
      css: shortCss(c),
      motion: motionData(c),
      images: (c.images || []).map((i) => i.url).filter((u) => u && !u.startsWith("data:")),
      ...(c.fontLinks?.length ? { fonts: c.fontLinks } : {}),
      ...(c.warnings.length ? { warnings: c.warnings } : {}),
    });
    return JSON.stringify(items.length === 1 ? one(items[0]) : items.map(one));
  }

  const REPEAT_NOTE = "`<!-- 3 more the same, with: … | … -->` stands for siblings built like the one before it. The list has their words and links, in order.";
  const SAME_NOTE = "`data-same=\"i1\"` is the same drawing as the one with `data-name=\"i1\"`.";
  function shortNotes(capsule) {
    const html = shortHtml(capsule);
    return [
      `Only what differs from the browser's own styles is listed.${capsule.boxSizing === "border-box" ? " Everything is `border-box`." : ""}`,
      html.includes("more the same") && REPEAT_NOTE,
      html.includes("data-same=") && SAME_NOTE,
      hasSr(capsule) && SR_NOTE,
      transitionNote(capsule),
    ].filter(Boolean);
  }
  /** The design alone in its short form, without a task. */
  const compact = (capsule) => partSections(capsule, "##", false, true).filter(Boolean).join("\n\n");

  globalThis.KZFormat = { compact, buildJson, shortHtml, shortCss, flatTokens, motionData, buildMotion, hasMotion, toHtml, toCss, tokensCss, motionCss, buildPrompt, buildMultiPrompt, describe, checks, partName, list, cell, MATCH, ANONYMIZE, buildCode, buildPage, buildReact, componentName, sceneCode, shaderText };
})();
