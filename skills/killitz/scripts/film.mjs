// Films a web page frame by frame. The page's clock is ours, so every frame shows exactly its own moment,
// however long it takes to draw. ffmpeg joins the frames when it is installed. Without it Chrome does.
import { spawn } from "node:child_process";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

// Runs before the page's own scripts: time stands still until it is moved on.
const CLOCK = `(() => {
  const real = { raf: requestAnimationFrame.bind(window), set: setTimeout.bind(window) };
  let now = 0, id = 1;
  const start = Date.now(), frames = new Map(), timers = new Map();
  const D = Date;
  window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(start + now); } static now() { return start + now; } };
  performance.now = () => now;
  window.requestAnimationFrame = (f) => (frames.set(++id, f), id);
  window.cancelAnimationFrame = (i) => frames.delete(i);
  window.setTimeout = (f, ms = 0, ...a) => (timers.set(++id, { f, at: now + Math.max(0, +ms || 0), a }), id);
  window.setInterval = (f, ms = 0, ...a) => (timers.set(++id, { f, at: now + Math.max(4, +ms || 0), a, every: Math.max(4, +ms || 0) }), id);
  window.clearTimeout = window.clearInterval = (i) => timers.delete(i);
  const call = (f, ...a) => { try { typeof f === "function" ? f(...a) : (0, eval)(f); } catch (e) { console.error(e); } };
  const due = (until) => {
    for (let n = 0; n < 5000; n++) {
      const next = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [i, t] = next;
      now = Math.max(now, t.at);
      t.every ? (t.at += t.every) : timers.delete(i);
      call(t.f, ...t.a);
    }
  };
  // The clock stays at zero while the page loads, so the film begins with the page's own opening.
  // Animations tied to scrolling follow the scroll, not the clock.
  const timed = () => document.getAnimations().filter((a) => a.timeline === document.timeline);
  const born = new WeakMap();
    window.__kzFilm = {
    begin() { for (const a of timed()) { a.pause(); born.set(a, 0); a.currentTime = 0; } for (const v of document.querySelectorAll("video")) v.pause(); },
    async to(ms) {
      due(ms);
      now = ms;
      const list = [...frames.values()];
      frames.clear();
      for (const f of list) call(f, now);
      // Animations that began since the last frame start from here.
      for (const a of timed()) {
        if (!born.has(a)) born.set(a, now), a.pause();
        const at = now - born.get(a), end = a.effect?.getComputedTiming().endTime;
        // A finished one has to say so: scripts wait for that before the next step.
        if (at >= end) a.playState !== "finished" && a.finish();
        else a.currentTime = at;
      }
      await Promise.all([...document.querySelectorAll("video")].filter((v) => v.duration).map((v) => new Promise((ok) => { const t = (ms / 1000) % v.duration; if (Math.abs(v.currentTime - t) < 0.001) return ok(); v.onseeked = ok; real.set(ok, 400); v.currentTime = t; })));
      await Promise.race([new Promise((r) => real.raf(() => real.raf(r))), new Promise((r) => real.set(r, 80))]);
    },
  };
})()`;

/** Opens a page with its clock in our hands. Returns { frame(ms) → base64, close, width, height }. */
async function stage(chrome, url, { width, height, seconds, scroll, selector, dark }, format) {
  const tab = await chrome.open({ width, height, scheme: dark ? "dark" : "light" });
  await tab.call("Page.addScriptToEvaluateOnNewDocument", { source: CLOCK });
  await tab.goto(url);
  await tab.evaluate("document.fonts.ready.then(() => 1)");
  let clip = null;
  if (selector) {
    clip = await tab.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect(); const even = (v) => Math.max(2, Math.floor(v / 2) * 2); return { x: r.left + scrollX, y: r.top + scrollY, width: even(r.width), height: even(r.height) }; })()`);
    if (!clip) throw new Error(`Nothing on the page matches ${selector}`);
  }
  const far = scroll ? await tab.evaluate("document.documentElement.scrollHeight - innerHeight") : 0;
  await tab.evaluate("__kzFilm.begin()");
  return {
    tab,
    width: clip?.width ?? width,
    height: clip?.height ?? height,
    async frame(ms) {
      await tab.call("Page.bringToFront").catch(() => {});
      if (far > 0) {
        // Rest at the top, glide, rest at the bottom.
        const t = Math.min(1, Math.max(0, (ms / 1000 - 0.6) / Math.max(0.1, seconds - 1.4)));
        await tab.evaluate(`scrollTo({ top: ${Math.round(far * (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2))}, behavior: "instant" })`);
      }
      await tab.evaluate(`__kzFilm.to(${ms})`);
      return (await tab.call("Page.captureScreenshot", { format, ...(format === "jpeg" ? { quality: 95 } : {}), ...(clip ? { clip: { ...clip, scale: 1 }, captureBeyondViewport: true } : {}) })).data;
    },
    close: () => tab.close(),
  };
}

const hasFfmpeg = () => new Promise((ok) => spawn("ffmpeg", ["-version"], { stdio: "ignore" }).on("error", () => ok(false)).on("exit", (c) => ok(c === 0)));

export async function film(chrome, url, options, out) {
  const { fps, seconds } = options;
  const total = Math.round(seconds * fps);
  const s = await stage(chrome, url, options, "jpeg");
  const ext = path.extname(out).slice(1).toLowerCase();
  const size = { width: s.width, height: s.height };
  if (await hasFfmpeg()) {
    const how = {
      mp4: ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-preset", "medium", "-movflags", "+faststart"],
      webm: ["-c:v", "libvpx-vp9", "-crf", "24", "-b:v", "0", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4"],
      gif: ["-vf", "split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4"],
    }[ext];
    const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(fps), "-i", "-", ...how, out], { stdio: ["pipe", "ignore", "pipe"] });
    let problem = "";
    ff.stderr.on("data", (d) => (problem += d));
    ff.stdin.on("error", () => {});
    const done = new Promise((ok, no) => ff.on("error", no).on("exit", (c) => (c ? no(new Error(`ffmpeg stopped: ${problem.trim().split("\n")[0]}`)) : ok())));
    done.catch(() => {});
    for (let i = 0; i < total; i++) {
      const data = Buffer.from(await s.frame((i / fps) * 1000), "base64");
      if (!ff.stdin.write(data)) await Promise.race([new Promise((r) => ff.stdin.once("drain", r)), done]);
    }
    ff.stdin.end();
    await done;
    await s.close();
    return { file: out, bytes: (await stat(out)).size, ...size };
  }
  if (ext === "gif") throw new Error("A GIF needs ffmpeg. Install it, or use .mp4 or .webm.");
  // No ffmpeg: a second tab plays the frames and records itself, so this takes as long as the video.
  const deck = await chrome.open({ width: 640, height: 360 });
  await deck.evaluate("window.pics = []; 0");
  for (let i = 0; i < total; i++) await deck.evaluate(`fetch("data:image/jpeg;base64,${await s.frame((i / fps) * 1000)}").then((r) => r.blob()).then(createImageBitmap).then((b) => pics.push(b))`);
  await s.close();
  const made = await deck.evaluate(`(async () => {
    const type = [${ext === "mp4" ? '"video/mp4;codecs=avc1.640028", "video/mp4", ' : ""}"video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const c = Object.assign(document.createElement("canvas"), { width: ${s.width}, height: ${s.height} });
    const g = c.getContext("2d");
    g.drawImage(pics[0], 0, 0);
    const track = c.captureStream(0), rec = new MediaRecorder(track, { mimeType: type, videoBitsPerSecond: 14e6 }), pieces = [];
    rec.ondataavailable = (e) => pieces.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    rec.start();
    const t0 = performance.now();
    for (let i = 0; i < pics.length; i++) {
      await new Promise((r) => setTimeout(r, Math.max(0, t0 + (i * 1000) / ${fps} - performance.now())));
      g.drawImage(pics[i], 0, 0);
      track.getVideoTracks()[0].requestFrame();
    }
    await new Promise((r) => setTimeout(r, 1000 / ${fps}));
    rec.stop();
    await done;
    const b = new Uint8Array(await new Blob(pieces).arrayBuffer());
    let text = "";
    for (let i = 0; i < b.length; i += 0x8000) text += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return { type, data: btoa(text) };
  })()`);
  const file = made.type.includes("mp4") ? out : out.replace(/\.\w+$/, ".webm");
  await writeFile(file, Buffer.from(made.data, "base64"));
  await deck.close();
  return { file, bytes: (await stat(file)).size, ...size, note: "Made without ffmpeg. With ffmpeg installed the frames are evenly spaced and the file is sharper." };
}

/** Snapshots key visible elements' opacity and transform for numeric motion diffing. */
const SNAP_DOM = `(() => {
  const els = [...document.querySelectorAll("h1, h2, h3, button, a[href], [role=button], [data-framer-name], section > *, main > *")].slice(0, 40);
  const seen = new Set();
  const out = [];
  for (const el of els) {
    if (seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight) continue;
    const cs = getComputedStyle(el);
    const label = (el.getAttribute("aria-label") || el.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 32);
    out.push({ key: el.localName + ":" + label, tag: el.localName, label, opacity: +parseFloat(cs.opacity).toFixed(2), transform: cs.transform, bg: cs.backgroundColor, color: cs.color, shadow: cs.boxShadow, cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) });
  }
  return out;
})()`;

/** Compares real hover transitions on matching interactive elements across both pages using real CDP pointer moves. */
async function compareHovers(chrome, urls, options) {
  const tabs = [];
  for (const u of urls) {
    const t = await chrome.open({ width: options.width, height: options.height, scheme: options.dark ? "dark" : "light" });
    await t.goto(u);
    await t.evaluate("document.fonts.ready.then(() => 1)");
    tabs.push(t);
  }
  const findings = [];
  try {
    const [origEls, yourEls] = await Promise.all(tabs.map((t) => t.evaluate(`(() => {
      const out = [];
      for (const el of document.querySelectorAll("button, a[href], [role=button]")) {
        const r = el.getBoundingClientRect();
        if (r.width < 16 || r.height < 16 || r.top < 0 || r.bottom > innerHeight) continue;
        const label = (el.getAttribute("aria-label") || el.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 32);
        if (!label) continue;
        const cs = getComputedStyle(el);
        out.push({ key: el.localName + ":" + label, label, cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), rest: { transform: cs.transform, opacity: cs.opacity, bg: cs.backgroundColor, color: cs.color, shadow: cs.boxShadow } });
        if (out.length >= 8) break;
      }
      return out;
    })()`)));
    const pairs = origEls
      .map((a) => ({ a, b: yourEls.find((x) => x.key === a.key) }))
      .filter((p) => p.b)
      .slice(0, 5);
    const probe = async (tab, item) => {
      await tab.call("Page.bringToFront").catch(() => {});
      await tab.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: item.cx, y: item.cy });
      await new Promise((r) => setTimeout(r, 360));
      const hover = await tab.evaluate(`(() => {
        const el = document.elementFromPoint(${item.cx}, ${item.cy});
        if (!el) return null;
        const target = el.closest("button, a[href], [role=button]") || el;
        const cs = getComputedStyle(target);
        return { transform: cs.transform, opacity: cs.opacity, bg: cs.backgroundColor, color: cs.color, shadow: cs.boxShadow };
      })()`);
      await tab.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
      await new Promise((r) => setTimeout(r, 200));
      return hover;
    };
    for (const { a, b } of pairs) {
      const ha = await probe(tabs[0], a);
      const hb = await probe(tabs[1], b);
      if (!ha || !hb) continue;
      const origChanged = Object.keys(a.rest).filter((k) => ha[k] !== a.rest[k]);
      const diffs = [];
      for (const k of new Set([...origChanged, ...Object.keys(b.rest).filter((k) => hb[k] !== b.rest[k])])) {
        if (ha[k] !== hb[k]) diffs.push(`${k}: original ${ha[k]} vs yours ${hb[k]}`);
      }
      findings.push({ element: a.key, origAnimated: origChanged.length > 0, matched: diffs.length === 0, diffs });
    }
  } finally {
    for (const t of tabs) await t.close();
  }
  return findings;
}

/** The same moments of two pages, side by side: does the copy move like the original? */
export async function compareMotion(chrome, urls, options, scorer, out) {
  const stages = [];
  for (const u of urls) stages.push(await stage(chrome, u, options, "png"));
  const sheet = await chrome.open({ width: 640, height: 360 });
  await sheet.evaluate(`${scorer}\n;0`);
  await mkdir(out, { recursive: true });
  const moments = 9;
  const rows = [];
  const origFrames = [];
  const yourFrames = [];
  const domDiffs = [];
  let first = null;
  for (let i = 0; i < moments; i++) {
    const ms = Math.round((options.seconds * 1000 * i) / (moments - 1));
    const [a, b] = [await stages[0].frame(ms), await stages[1].frame(ms)];
    origFrames.push(a);
    yourFrames.push(b);
    first ??= a;
    const [same, moved] = await Promise.all([sheet.evaluate(`KZApply.score("data:image/png;base64,${a}", "data:image/png;base64,${b}")`), sheet.evaluate(`KZApply.score("data:image/png;base64,${first}", "data:image/png;base64,${a}")`)]);
    rows.push({ ms, near: same.near, detail: same.detail, moved: +(100 - moved.near).toFixed(1) });
    if (i === 0 || i === Math.floor(moments / 2) || i === moments - 1) {
      const [da, db] = await Promise.all([stages[0].tab.evaluate(SNAP_DOM).catch(() => []), stages[1].tab.evaluate(SNAP_DOM).catch(() => [])]);
      const stepDiffs = [];
      for (const ea of da) {
        const eb = db.find((x) => x.key === ea.key);
        if (!eb) continue;
        if (Math.abs(ea.opacity - eb.opacity) > 0.08) stepDiffs.push(`${ea.key}: opacity original ${ea.opacity} vs yours ${eb.opacity}`);
        if (ea.transform !== eb.transform) stepDiffs.push(`${ea.key}: transform original ${ea.transform} vs yours ${eb.transform}`);
      }
      if (stepDiffs.length) domDiffs.push({ ms, diffs: stepDiffs.slice(0, 8) });
    }
    await writeFile(path.join(out, `${ms}ms-original.png`), Buffer.from(a, "base64"));
    await writeFile(path.join(out, `${ms}ms-yours.png`), Buffer.from(b, "base64"));
  }
  // Phase-shift / timing-drift detection: compare interior frames of `yours` against neighboring timestamps of `original`.
  let lagVotes = 0, leadVotes = 0;
  const stepMs = Math.round((options.seconds * 1000) / (moments - 1));
  for (let i = 1; i < moments - 1; i++) {
    if (rows[i].near >= 98) continue;
    const [prev, next] = await Promise.all([
      sheet.evaluate(`KZApply.score("data:image/png;base64,${origFrames[i - 1]}", "data:image/png;base64,${yourFrames[i]}")`),
      sheet.evaluate(`KZApply.score("data:image/png;base64,${origFrames[i + 1]}", "data:image/png;base64,${yourFrames[i]}")`),
    ]);
    if (prev.near > rows[i].near + 1.5 && prev.near > next.near) lagVotes++;
    else if (next.near > rows[i].near + 1.5 && next.near > prev.near) leadVotes++;
  }
  const avg = +(rows.reduce((n, r) => n + r.near, 0) / rows.length).toFixed(1);
  const worst = rows.reduce((a, b) => (b.near < a.near ? b : a));
  const diagnosis = [];
  if (lagVotes >= 2) diagnosis.push(`Timing drift: your animation lags ~${stepMs}ms behind the original (check duration or extra delay).`);
  else if (leadVotes >= 2) diagnosis.push(`Timing drift: your animation leads ~${stepMs}ms ahead of the original (check duration or missing delay).`);
  if (rows[0].near >= 95 && rows.at(-1).near >= 95 && worst.near < 92) diagnosis.push(`Curve mismatch: start and end frames match, but ${(worst.ms / 1000).toFixed(2)}s differs (${worst.near}%) — check easing curve or spring stiffness/damping.`);

  for (const s of stages) await s.close();
  await sheet.close();

  const hovers = options.hover ? await compareHovers(chrome, urls, options) : [];

  console.log("  time    the same   details   (moved in the original since the start)");
  for (const r of rows) console.log(`  ${(r.ms / 1000).toFixed(2)}s   ${String(r.near).padStart(5)}%    ${String(r.detail).padStart(5)}%    ${r.moved}%`);
  console.log(`\nMotion match: ${avg}% on average, lowest ${worst.near}% at ${(worst.ms / 1000).toFixed(2)}s`);
  for (const d of diagnosis) console.log(`Diagnosis: ${d}`);
  if (domDiffs.length) {
    console.log("\nElement style deltas:");
    for (const d of domDiffs) console.log(`  at ${(d.ms / 1000).toFixed(2)}s: ${d.diffs.join(" | ")}`);
  }
  if (hovers.length) {
    const bad = hovers.filter((h) => !h.matched);
    console.log(`\nHover check: ${hovers.length - bad.length} of ${hovers.length} interactive elements match on hover`);
    for (const h of bad) console.log(`  ✗ ${h.element}: ${h.diffs.join("; ")}`);
  }
  if (rows.every((r) => r.moved < 0.1) && !hovers.some((h) => h.origAnimated)) console.log("Nothing moved in the original in this time. Try more --seconds, --scroll, --hover, or a --selector.");
  await writeFile(path.join(out, "motion-report.json"), JSON.stringify({ average: avg, worst, rows, diagnosis, domDiffs, hovers }, null, 2));
  console.log(`Frames and motion-report.json saved in ${path.relative(process.cwd(), out) || "."}.`);
}
