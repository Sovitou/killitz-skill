// Killitz: from a picture to something you can edit. It measures the picture, traces it into a clean SVG,
// and writes the brief your own AI needs to rebuild it as an illustration, a 3D scene or a video. Nothing leaves this computer.
(() => {
  if (globalThis.KZRecreate) return;

  const hex = (c) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`;
  const apart = (a, b) => (a[0] - b[0]) ** 2 * 0.3 + (a[1] - b[1]) ** 2 * 0.59 + (a[2] - b[2]) ** 2 * 0.11;

  /** The picture as pixels, at most `side` px long. */
  async function read(url, side = 640) {
    const img = await createImageBitmap(await (await fetch(url)).blob()).catch(async () => {
      // An SVG has to be drawn by an image element.
      const el = new Image();
      el.src = url;
      await el.decode();
      return el;
    });
    const [w, h] = [img.width || 512, img.height || 512];
    if (w * h < 4) throw new Error("This picture is empty.");
    const k = Math.min(1, side / Math.max(w, h));
    const c = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    const g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, c.width, c.height);
    return { w, h, cw: c.width, ch: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
  }

  /** The picture in few colors: { colors: [[r,g,b]], at: Int16Array } where at[i] is a color, or -1 where it is see-through. */
  function quantize({ data, cw, ch }, most) {
    // Counting similar colors first keeps small but clear ones, which picking pixels at random would miss.
    const bins = new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const k = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
      const b = bins.get(k) || [0, 0, 0, 0];
      b[0] += data[i], b[1] += data[i + 1], b[2] += data[i + 2], b[3]++;
      bins.set(k, b);
    }
    const list = [...bins.values()].map((b) => ({ c: [b[0] / b[3], b[1] / b[3], b[2] / b[3]], n: b[3] })).sort((a, b) => b.n - a.n);
    let colors = [];
    for (const { c, n } of list) {
      if (colors.length >= most || n < cw * ch * 0.0012) break;
      if (colors.every((x) => apart(x, c) > 130)) colors.push(c);
    }
    if (!colors.length && list.length) colors = [list[0].c];
    const nearest = (c) => colors.reduce((best, x, i) => (apart(x, c) < apart(colors[best], c) ? i : best), 0);
    for (let turn = 0; turn < 4; turn++) {
      const sum = colors.map(() => [0, 0, 0, 0]);
      for (const { c, n } of list) {
        const s = sum[nearest(c)];
        for (let k = 0; k < 3; k++) s[k] += c[k] * n;
        s[3] += n;
      }
      colors = colors.map((c, i) => (sum[i][3] ? sum[i].slice(0, 3).map((x) => x / sum[i][3]) : c));
    }
    const at = new Int16Array(cw * ch).fill(-1);
    for (let i = 0; i < at.length; i++) if (data[i * 4 + 3] >= 128) at[i] = nearest([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
    // The soft edge between two colors is a third color, one pixel wide: it goes to the neighbor most around it.
    for (let turn = 0; turn < 2; turn++) {
      const from = at.slice();
      for (let y = 1; y < ch - 1; y++)
        for (let x = 1; x < cw - 1; x++) {
          const i = y * cw + x, count = new Map();
          for (const d of [-cw - 1, -cw, -cw + 1, -1, 1, cw - 1, cw, cw + 1]) count.set(from[i + d], (count.get(from[i + d]) || 0) + 1);
          if ((count.get(from[i]) || 0) >= 3) continue;
          at[i] = [...count].sort((a, b) => b[1] - a[1])[0][0];
        }
    }
    return { colors, at };
  }

  /** Areas of one color that hang together, largest first. */
  function areas({ at }, cw, ch, least) {
    const seen = new Int32Array(at.length).fill(-1);
    const out = [];
    for (let s = 0; s < at.length; s++) {
      if (seen[s] >= 0 || at[s] < 0) continue;
      const id = out.length, color = at[s], cells = [s];
      seen[s] = id;
      let [x0, y0, x1, y1] = [cw, ch, 0, 0];
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i], x = c % cw, y = (c - x) / cw;
        x0 = Math.min(x0, x), x1 = Math.max(x1, x), y0 = Math.min(y0, y), y1 = Math.max(y1, y);
        for (const n of [x > 0 && c - 1, x < cw - 1 && c + 1, y > 0 && c - cw, y < ch - 1 && c + cw]) if (n !== false && seen[n] < 0 && at[n] === color) seen[n] = id, cells.push(n);
      }
      out.push({ id, color, n: cells.length, x0, y0, x1: x1 + 1, y1: y1 + 1 });
    }
    return { seen, list: out.filter((a) => a.n >= least).sort((a, b) => b.n - a.n) };
  }

  /** The outlines of an area as closed loops of grid points: its outside, and its holes. */
  function loops(seen, a, cw, ch) {
    const inside = (x, y) => x >= 0 && y >= 0 && x < cw && y < ch && seen[y * cw + x] === a.id;
    const next = new Map();
    const add = (x, y, u, v) => {
      const k = y * (cw + 1) + x;
      next.set(k, [...(next.get(k) || []), v * (cw + 1) + u]);
    };
    for (let y = a.y0; y < a.y1; y++)
      for (let x = a.x0; x < a.x1; x++) {
        if (!inside(x, y)) continue;
        if (!inside(x, y - 1)) add(x, y, x + 1, y);
        if (!inside(x + 1, y)) add(x + 1, y, x + 1, y + 1);
        if (!inside(x, y + 1)) add(x + 1, y + 1, x, y + 1);
        if (!inside(x - 1, y)) add(x, y + 1, x, y);
      }
    const out = [];
    for (const [start] of next) {
      while (next.get(start)?.length) {
        const line = [];
        for (let k = start; next.get(k)?.length; ) {
          line.push([k % (cw + 1), Math.floor(k / (cw + 1))]);
          k = next.get(k).pop();
        }
        if (line.length > 3) out.push(line);
      }
    }
    return out;
  }
  /** Fewer points, none further than `by` from the line (Douglas-Peucker). */
  function simplify(line, by) {
    const keep = new Uint8Array(line.length);
    let far = 0;
    for (let i = 1; i < line.length; i++) if (Math.hypot(line[i][0] - line[0][0], line[i][1] - line[0][1]) > Math.hypot(line[far][0] - line[0][0], line[far][1] - line[0][1])) far = i;
    const all = [...line, line[0]];
    const todo = [[0, far], [far, line.length]];
    keep[0] = keep[far] = 1;
    while (todo.length) {
      const [a, b] = todo.pop();
      const [p, q] = [all[a], all[b]];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      let [most, at] = [by, -1];
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs((q[0] - p[0]) * (p[1] - all[i][1]) - (p[0] - all[i][0]) * (q[1] - p[1])) / len;
        if (d > most) [most, at] = [d, i];
      }
      if (at > 0) keep[at] = 1, todo.push([a, at], [at, b]);
    }
    return line.filter((_, i) => keep[i]);
  }
  /** Gentle turns become curves, sharp ones stay corners. */
  function pathOf(points, k) {
    const n = points.length;
    const f = (v) => +(v * k).toFixed(1);
    const at = (i) => points[(i + n) % n];
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const sharp = points.map((p, i) => {
      const [a, b] = [at(i - 1), at(i + 1)];
      const turn = Math.abs(Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]));
      return Math.min(turn, Math.PI * 2 - turn) > 0.95;
    });
    const start = mid(at(-1), points[0]);
    let d = `M${f(start[0])} ${f(start[1])}`;
    points.forEach((p, i) => {
      const m = mid(p, at(i + 1));
      d += sharp[i] ? `L${f(p[0])} ${f(p[1])}L${f(m[0])} ${f(m[1])}` : `Q${f(p[0])} ${f(p[1])} ${f(m[0])} ${f(m[1])}`;
    });
    return `${d}Z`;
  }

  const size = (l) => Math.abs(l.reduce((sum, [x, y], i) => sum + x * l[(i + 1) % l.length][1] - l[(i + 1) % l.length][0] * y, 0)) / 2;

  /** An SVG of the picture: whole shapes from back to front, with real rectangles and ellipses where that is what they are. */
  function trace(img, { colors = 12, detail = 1 } = {}) {
    const { w, h, cw, ch } = img;
    const q = quantize(img, colors);
    const k = w / cw;
    const f = (v) => +(v * k).toFixed(1);
    const solid = !q.at.includes(-1);
    const { seen, list } = areas(q, cw, ch, Math.max(6, (cw * ch) / (8000 * detail)));
    const shapes = list.slice(0, 600).map((a) => {
      const lines = loops(seen, a, cw, ch).sort((x, y) => size(y) - size(x));
      return { a, outer: size(lines[0]), lines };
    }).sort((x, y) => y.outer - x.outer).map(({ a, outer, lines }, i) => {
      const [bw, bh] = [a.x1 - a.x0, a.y1 - a.y0];
      const share = outer / (bw * bh);
      // What reaches across the whole picture at the back is its background.
      if (!i && solid && bw === cw && (a.y0 === 0 || bh === ch)) return { a, kind: "background", tag: `<rect class="c#" width="${w}" height="${h}"/>` };
      // Holes are drawn over by what is in them, so shapes stay whole. Only see-through ones are cut out.
      const cut = lines.slice(1).filter((l) => {
        const [x, y] = l.reduce(([p, r], [u, v]) => (v < r || (v === r && u < p) ? [u, v] : [p, r]), [Infinity, Infinity]);
        return q.at[y * cw + x] < 0;
      });
      if (!cut.length && share > 0.985) return { a, kind: "rectangle", tag: `<rect class="c#" x="${f(a.x0)}" y="${f(a.y0)}" width="${f(bw)}" height="${f(bh)}"/>` };
      if (!cut.length && Math.abs(share - Math.PI / 4) < 0.03 && bw > 5 && bh > 5) {
        const off = lines[0].reduce((m, [x, y]) => Math.max(m, Math.abs(Math.hypot((x - a.x0 - bw / 2) / (bw / 2), (y - a.y0 - bh / 2) / (bh / 2)) - 1) * Math.min(bw, bh) / 2), 0);
        if (off < 1.8) return { a, kind: Math.abs(bw - bh) < 2 ? "circle" : "ellipse", tag: `<ellipse class="c#" cx="${f(a.x0 + bw / 2)}" cy="${f(a.y0 + bh / 2)}" rx="${f(bw / 2)}" ry="${f(bh / 2)}"/>` };
      }
      // The middle of each pixel edge instead of its corners: a slanted line is then a line, not a staircase.
      const smooth = (l) => l.map((p, n) => [(p[0] + l[(n + 1) % l.length][0]) / 2, (p[1] + l[(n + 1) % l.length][1]) / 2]);
      const d = [lines[0], ...cut].map((l) => simplify(smooth(l), 1.15 / detail)).filter((l) => l.length > 2).map((l) => pathOf(l, k)).join("");
      return d ? { a, kind: "shape", tag: `<path class="c#" d="${d}"/>` } : null;
    }).filter(Boolean);
    const names = new Map();
    for (const s of shapes) {
      if (!names.has(s.a.color)) names.set(s.a.color, `c${names.size + 1}`);
      s.tag = s.tag.replace("c#", names.get(s.a.color));
    }
    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" fill-rule="evenodd">`,
      "  <!-- From back to front. Change a color here and it changes everywhere. -->",
      `  <style>${[...names].map(([c, n]) => `.${n}{fill:${hex(q.colors[c])};stroke:${hex(q.colors[c])}}`).join("")}path{stroke-width:${+(k * 0.9).toFixed(2)};stroke-linejoin:round}rect,ellipse{stroke:none}</style>`,
      ...shapes.map((s) => `  ${s.tag}`),
      "</svg>",
      "",
    ].join("\n");
    return { svg, shapes, colors: q.colors, at: q.at };
  }

  /** What can be measured about the picture, so the AI doesn't have to guess it. */
  function facts(img) {
    const { w, h, cw, ch, data } = img;
    const t = trace(img, { colors: 10 });
    const total = cw * ch;
    const count = new Array(t.colors.length).fill(0);
    let clear = 0, off = 0;
    for (let i = 0; i < t.at.length; i++) {
      if (t.at[i] < 0) {
        clear++;
        continue;
      }
      count[t.at[i]]++;
      off += Math.sqrt(apart(t.colors[t.at[i]], [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]));
    }
    const solid = Math.max(1, total - clear);
    const palette = t.colors.map((c, i) => ({ color: hex(c), share: Math.round((count[i] / solid) * 100) })).sort((a, b) => b.share - a.share);
    const rough = off / solid; // how far the pixels are from ten flat colors
    const edge = [];
    for (let x = 0; x < cw; x++) edge.push(t.at[x], t.at[(ch - 1) * cw + x]);
    for (let y = 0; y < ch; y++) edge.push(t.at[y * cw], t.at[y * cw + cw - 1]);
    const rim = [...edge.reduce((m, v) => m.set(v, (m.get(v) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1])[0];
    const background = rim[1] / edge.length > 0.7 ? (rim[0] < 0 ? "transparent" : hex(t.colors[rim[0]])) : "";
    let same = 0;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw >> 1; x++) if (t.at[y * cw + x] === t.at[y * cw + cw - 1 - x]) same++;
    const pct = (v, of) => Math.round((v / of) * 100);
    const main = t.shapes.filter((s) => s.kind !== "background" && s.a.n < total * 0.9).slice(0, 14);
    return {
      width: w,
      height: h,
      look: rough < 7 ? "flat" : rough < 15 ? "shaded" : "photo",
      background,
      palette,
      symmetric: same / ((cw >> 1) * ch) > 0.93,
      shapes: main.map((s) => ({ kind: s.kind, color: hex(t.colors[s.a.color]), x: pct(s.a.x0, cw), y: pct(s.a.y0, ch), w: pct(s.a.x1 - s.a.x0, cw), h: pct(s.a.y1 - s.a.y0, ch) })),
      svg: t.svg,
    };
  }

  // ---------- the brief ----------
  const KINDS = {
    svg: { name: "Illustration", file: "illustration.svg" },
    "3d": { name: "3D", file: "scene.js" },
    video: { name: "Video", file: "video.html" },
  };
  const STYLES = { same: "the same style as the picture", flat: "flat shapes, no gradients or shadows", line: "outlines only, one stroke width, no fills", soft: "soft 3D look: rounded shapes, gentle gradients, one light from the top left" };
  const DEFAULTS = { kind: "svg", style: "same", colors: "same", color: "#6d5dfc", code: "file", moves: false, seconds: 5, note: "" };
  const LOOKS = { flat: "flat colors", shaded: "shapes with shading or gradients", photo: "a photo or a rich painting" };

  function plan(f, o) {
    const size = `${f.width} ${f.height}`;
    const react = o.code === "react";
    if (o.kind === "svg")
      return {
        goal: `Redraw the attached picture as ${react ? "a React component that returns one inline SVG" : "one SVG file"}, clean enough to edit in Illustrator or Figma.`,
        steps: [
          "Look first. List what is in it, from back to front, before you draw anything.",
          `Use \`viewBox="0 0 ${size}"\` and place things by the measurements below.`,
          "Build from `rect`, `circle`, `ellipse` and `line`. Use a `path` only for what they can't make, with as few points as you can.",
          "One `<g id>` per object, named for what it is (`sun`, `left-hand`), in the order it is stacked.",
          "Each color once, as a CSS variable at the top, so I can change it in one place.",
          "No embedded pictures, no filters unless the style needs one, no text turned into outlines.",
          ...(o.moves ? ["Then make it move a little: two or three parts, `transform` and `opacity` only, each a loop of 2 to 6 seconds, still under `prefers-reduced-motion`."] : []),
        ],
        check: "Draw it at the size above, put it beside the picture and fix the largest difference. Do this three times: outline first, then position, then color.",
      };
    if (o.kind === "3d")
      return {
        goal: `Rebuild the attached picture as a real 3D scene in ${react ? "one React Three Fiber component" : "one three.js module that exports `showScene(container)`"}.`,
        steps: [
          "Look first. List each object, the simple solid it is made of, and which objects touch.",
          "Use the picture as the first camera view: same framing, same angle. Say which way the camera looks.",
          "Build from boxes, spheres, cylinders, cones, tori, capsules and rounded boxes, and `LatheGeometry` or `ExtrudeGeometry` for the rest. Bevel hard edges a little.",
          "Round shapes get enough segments to look round, and small ones fewer.",
          "`MeshStandardMaterial` or `MeshPhysicalMaterial`. Take the colors below as the lit side and let the light make the shadows.",
          "One key light with soft shadows, one weak fill, and an environment for reflections. Put a shadow under what stands on the ground.",
          "Name every mesh. Keep sizes, colors and speeds in one `settings` object at the top, so I can change them.",
          "Guess the sides the picture doesn't show, and tell me what you guessed.",
          o.moves ? `Let it move: a loop of exactly ${o.seconds} seconds that ends where it starts, driven by time and not by frame count.` : "Let me turn it with the mouse (`OrbitControls`), and hold it still otherwise.",
        ],
        check: "Take a picture of the first view, put it beside the original and fix the largest difference: outline, then position, then light. Then turn the scene by 90° twice and look for gaps and floating parts.",
      };
    return {
      goal: `Turn the attached picture into a ${o.seconds}-second video, written as one HTML page.`,
      steps: [
        "Look first. Say what the picture is about, then write three to five beats with their start and end time. Show me the beats before the code.",
        `The stage is ${f.width}×${f.height}px${f.width / f.height > 1.2 ? " (landscape)" : f.width / f.height < 0.85 ? " (portrait)" : ""}. Rebuild the things that move as separate SVG or HTML layers. Leave the rest as one layer behind them.`,
        "One thing moves at a time. Enter with `cubic-bezier(.16,1,.3,1)`, leave faster than you came, and hold each beat long enough to read it.",
        "Use CSS animations or the Web Animations API with fixed times. No random values, no timers, nothing that depends on frame rate. Each frame must depend only on the time.",
        "Animate `transform`, `opacity`, `clip-path` and stroke offsets, not `width` or `top`.",
        `It ends at ${o.seconds} seconds on a frame that works as a still picture${o.moves ? ", and that frame is the same as the first, so it loops" : ""}.`,
      ],
      check: `Make the file with the Killitz skill: \`video video.html --seconds ${o.seconds} --size ${f.width}x${f.height}\`. Then look at one frame of every beat.`,
    };
  }

  /** The prompt for the AI, to paste together with the picture. */
  function brief(f, options, format = "md") {
    const o = { ...DEFAULTS, ...options };
    const p = plan(f, o);
    const color = o.colors === "mine" ? `Use my color ${o.color} for the main color, and shades of it for the ones near it. Keep whites, blacks and grays.` : "Use exactly these colors.";
    const traced = f.look === "flat" && o.kind === "svg";
    if (format === "json")
      return JSON.stringify({ task: p.goal, style: STYLES[o.style], ...(o.note.trim() ? { instructions: o.note.trim() } : {}), steps: p.steps, check: p.check, picture: { width: f.width, height: f.height, look: LOOKS[f.look], background: f.background, symmetric: f.symmetric, color_rule: color, palette: f.palette, shapes_in_percent: f.shapes } });
    const list = (a) => a.map((x) => `- ${x}`).join("\n");
    return [
      `# ${{ svg: "Redraw this picture as an illustration", "3d": "Rebuild this picture in 3D", video: "Turn this picture into a video" }[o.kind]}`,
      `${p.goal}\nStyle: ${STYLES[o.style]}.`,
      o.note.trim() ? `## My instructions\nThese come first.\n\n${o.note.trim()}` : "",
      `## Steps\n${p.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`,
      `## Measured from the picture\n${list([
        `Size: ${f.width}×${f.height}px. It is ${LOOKS[f.look]}${f.symmetric ? ", and the same on the left and right" : ""}.`,
        f.background ? `Background: ${f.background}` : "The background isn't one color.",
        `Colors, by how much of it they cover: ${f.palette.map((c) => `${c.color} ${c.share || "<1"}%`).join(", ")}. ${color}`,
      ])}`,
      f.shapes.length && f.look !== "photo" ? `Largest areas, in percent of the picture (left, top, width, height):\n\n${list(f.shapes.map((s) => `${s.kind} ${s.color}: ${s.x}, ${s.y}, ${s.w}, ${s.h}`))}` : "",
      `## Check it\n${p.check}${traced ? "\n\nThe picture is flat, so Killitz's traced SVG (`.svg`) is already close. If I attach it, clean that one up instead of starting over: join its pieces into objects and name them." : ""}`,
      "If the picture isn't mine, make something new in its spirit. Leave out logos and people.",
    ].filter(Boolean).join("\n\n") + "\n";
  }

  globalThis.KZRecreate = { KINDS, STYLES, DEFAULTS, read, facts, trace, brief };
})();
