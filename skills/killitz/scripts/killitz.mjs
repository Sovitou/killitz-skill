#!/usr/bin/env node
// Captures the design of a web page or site into a folder an AI can build from, and scores a rebuild against it.
// It runs the Killitz extension's own capture code in the Chrome on this computer. Needs Node 20 or later.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import vm from "node:vm";

import { launch } from "./chrome.mjs";
import { film, compareMotion } from "./film.mjs";

const HELP = `Killitz

  node killitz.mjs capture <link> [options]     Save a page's design to a folder
  node killitz.mjs views <link>                 List the tabs and views inside a page
  node killitz.mjs compare <page> <folder>      Score your page against a captured one
  node killitz.mjs block <link> <selector>      Save one part of a page: block.md, block.json and block.png
  node killitz.mjs check <page>                 Find what to fix in a page's design, why, and the exact change
  node killitz.mjs image <file or link>         Measure a picture, trace it to SVG and write the prompt to rebuild it
  node killitz.mjs image <file> --against <page>  Score your SVG or page against that picture
  node killitz.mjs video <page>                 Make a video of a page, frame by frame
  node killitz.mjs motion <page> <other page>   Compare how two pages move, moment by moment

Options for capture
  --depth <mode>   How deep to scan: overview (top-level), detail (key sub-routes), or deep (every sub-route)
  --pages <n>      How many pages to capture, main menu first (default 1, or 15/40/200 with --depth; most 200)
  --subdomains     Also capture linked sibling subdomains (e.g. docs., blog.) on the same root domain
  --section        Only capture routes under the starting URL's top-level path (e.g. /docs)
  --map            Discover routes from navigation, robots.txt and sitemaps without capturing, and print counts
  --out <folder>   Where to save (default .killitz/<site>)
  --width <px>     Window width (default 1440)
  --height <px>    Window height (default 900)
  --dark           Ask the site for its dark theme
  --views <which>  Also open the tabs inside each page: all, or a file saved by the views command
  --target <name>  next-tailwind (default), react-tailwind, html-tailwind or html
  --show           Show the Chrome window while it works
  --json           Save only the captured parts, as one capture.json the Killitz app can read

Options for image
  --as <what>      svg (default), 3d or video
  --style <name>   same (default), flat, line or soft
  --color <#hex>   Use this as the main color
  --code <what>    file (default) or react
  --moves          Let it move
  --seconds <n>    How long, for 3d and video (default 5)
  --note <text>    Anything else you want

Options for video and motion
  --seconds <n>    How long (default 5, most 60)
  --fps <n>        Frames a second (default 30)
  --size <WxH>     Size (default 1280x720)
  --scroll         Scroll from the top to the bottom while filming
  --hover          Also verify hover states and transitions on matching interactive elements (motion command)
  --selector <css> Film only this part
  --out <file>     .mp4, .webm or .gif (default video.mp4)

compare takes a link such as http://localhost:3000 or an .html file, and a folder such as .killitz/<site>/pages/home.
With --width 390 it takes a picture of your page at that width instead, and says if it scrolls sideways.`;

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const { values: o, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: { as: { type: "string", default: "svg" }, style: { type: "string", default: "same" }, color: { type: "string" }, code: { type: "string", default: "file" }, moves: { type: "boolean" }, note: { type: "string", default: "" }, against: { type: "string" }, seconds: { type: "string", default: "5" }, fps: { type: "string", default: "30" }, size: { type: "string", default: "1280x720" }, scroll: { type: "boolean" }, hover: { type: "boolean" }, selector: { type: "string" }, depth: { type: "string" }, subdomains: { type: "boolean" }, section: { type: "boolean" }, map: { type: "boolean" }, pages: { type: "string" }, out: { type: "string" }, width: { type: "string" }, height: { type: "string", default: "900" }, dark: { type: "boolean" }, target: { type: "string", default: "next-tailwind" }, show: { type: "boolean" }, views: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } },
    });
  } catch (e) {
    fail(`${e.message}\n\n${HELP}`);
  }
})();
const [command, first, second] = positionals;
if (o.help || !command) {
  console.log(HELP);
  process.exit(0);
}
const number = (name, min, max) => {
  const n = Number(o[name]);
  if (!Number.isInteger(n) || n < min || n > max) fail(`--${name} must be a whole number from ${min} to ${max}.`);
  return n;
};

const here = path.dirname(fileURLToPath(import.meta.url));
// In the download the extension's code is in engine/. In the Killitz project it is the extension itself.
const engine = [path.join(here, "../engine"), path.resolve(here, "../../../../extension")].find((d) => existsSync(path.join(d, "content/engine.js")));
if (!engine) fail("The skill's engine folder is missing. Download the skill again.");
const source = (file) => readFile(path.join(engine, file), "utf8");
let userAgent;
const seconds = (from) => `${Math.round((Date.now() - from) / 1000)}s`;

if (command === "capture") await capture();
else if (command === "views") await capture(true);
else if (command === "compare") await compare();
else if (command === "block") await block();
else if (command === "check") await check();
else if (command === "image") await image();
else if (command === "video" || command === "motion") await filmCommand();
else fail(`Unknown command: ${command}\n\n${HELP}`);

async function capture(listOnly = false) {
  if (!first) fail(`Give a link to capture.\n\n${HELP}`);
  const start = (() => {
    try {
      const u = new URL(/^[a-z]+:\/\//i.test(first) ? first : `https://${first}`);
      if (!/^https?:$/.test(u.protocol)) throw 0;
      return u.href;
    } catch {
      fail(`This isn't a web address: ${first}`);
    }
  })();
  const depthMode = o.depth ? o.depth.toLowerCase() : null;
  if (depthMode && !["overview", "detail", "deep"].includes(depthMode)) fail(`Unknown --depth: ${o.depth} (use overview, detail or deep)`);
  const { S, inject, version, background, sceneHook, sceneKit } = await tools();
  const preset = depthMode ? S.SCAN_MODES[depthMode] : null;
  const limit = o.pages ? number("pages", 1, 200) : preset ? preset.defaultPages : 1;
  const view = { width: o.width ? number("width", 320, 3840) : 1440, height: number("height", 400, 2160) };
  if (!["next-tailwind", "react-tailwind", "html-tailwind", "html"].includes(o.target)) fail(`Unknown --target: ${o.target}`);

  // The chosen views: "all", or { page, views } from a file.
  let views = null;
  if (o.views === "all" || (!o.views && depthMode === "deep")) views = "all";
  else if (o.views) {
    const saved = await readFile(path.resolve(o.views), "utf8").then(JSON.parse).catch(() => fail(`Can't read the views in ${o.views}`));
    if (!Array.isArray(saved.views)) fail(`${o.views} has no list of views.`);
    views = { page: saved.page !== false, list: saved.views };
  }

  const startUrl = new URL(start);
  const pathPrefix = o.section ? `/${startUrl.pathname.split("/").filter(Boolean)[0] || ""}`.replace(/^\/$/, "") : "";
  const crawlOpts = {
    ...(depthMode ? { mode: depthMode } : {}),
    subdomains: !!o.subdomains,
    pathPrefix,
  };

  const began = Date.now();
  const crawl = S.crawler(start, crawlOpts);
  const site = S.createSite(start, "");
  if (depthMode) site.mode = depthMode;
  const designs = [];
  const chrome = await launch({ show: o.show });
  userAgent = chrome.userAgent;
  try {
    const fetchText = (u) => ask({ type: "kz:fetch-text", url: u }).then((r) => r?.text || "").catch(() => "");
    if (o.map || limit > 1 || depthMode) {
      const maps = await S.discoverSitemaps(startUrl.origin, fetchText, { limit: depthMode === "deep" || o.map ? 30 : 12 });
      crawl.add(maps.pages, 2);
    }
    if (o.map) {
      const tab = await chrome.open({ ...view, scheme: o.dark ? "dark" : "light" });
      try {
        await tab.goto(start);
        const found = await tab.evaluate(`(() => {
          const menu = [...document.querySelectorAll("header a[href], nav a[href], [role=navigation] a[href], aside a[href]")].map((a) => a.href);
          const links = [...document.querySelectorAll("a[href], area[href]")].map((a) => a.href);
          return { menu, links };
        })()`);
        crawl.add(found.menu, 0);
        crawl.add(found.links, 1);
      } finally {
        await tab.close();
      }
      if (o.subdomains) {
        for (const sub of crawl.subdomains().slice(0, 3)) {
          const subMaps = await S.discoverSitemaps(`${startUrl.protocol}//${sub}`, fetchText, { limit: 10 });
          crawl.add(subMaps.pages, 2);
        }
      }
      const s = crawl.summary();
      console.log(`Route map for ${start}`);
      console.log(`  Discovered: ${s.total} routes across ${s.sections.length} section${s.sections.length === 1 ? "" : "s"}`);
      for (const sec of s.sections.slice(0, 12)) console.log(`    ${sec.name} (${sec.count})`);
      if (s.sections.length > 12) console.log(`    … and ${s.sections.length - 12} more sections`);
      if (s.subdomains.length) console.log(`  Linked subdomains: ${s.subdomains.join(", ")} (add --subdomains to include them)`);
      console.log(`\nChoose a scan depth:`);
      console.log(`  --depth overview   ~${Math.min(s.counts.overview, 15)} pages  (${S.SCAN_MODES.overview.desc})`);
      console.log(`  --depth detail     ~${Math.min(s.counts.detail, 40)} pages  (${S.SCAN_MODES.detail.desc})`);
      console.log(`  --depth deep        ${s.counts.deep} pages  (${S.SCAN_MODES.deep.desc})`);
      return;
    }
    while (site.pages.length < limit && site.errors.length < limit + 2) {
      const url = site.pages.length || site.errors.length ? crawl.next() : start;
      if (!url) break;
      const at = Date.now();
      crawl.visit(url);
      let tab;
      try {
        tab = await chrome.open({ ...view, scheme: o.dark ? "dark" : "light" });
        if (listOnly) return await listViews(await inPage(tab, url, { inject, version, background, sceneHook, sceneKit }, "return await __killitzFindViews();"));
        const page = await inPage(tab, url, { inject, version, background, sceneHook, sceneKit }, `
          const page = await __killitzCapturePage("standard", ${JSON.stringify(views)});
          page.design = await KZTokens.scanPage((m) => chrome.runtime.sendMessage(m));
          return page;`);
        const landed = S.pageUrl(page.url, start, { subdomains: crawlOpts.subdomains, pathPrefix });
        if (!landed && site.pages.length) throw new Error(`sends you to another site (${new URL(page.url).hostname})`);
        if (landed && landed !== S.pageUrl(url, start, { subdomains: crawlOpts.subdomains, pathPrefix }) && !crawl.visit(landed)) continue; // a page we already have
        if (page.status >= 400) throw new Error(`the site answered with error ${page.status}`);
        if (!page.parts.length) throw new Error("no sections found");
        if (page.menu?.length) crawl.add(page.menu, 0);
        crawl.add(page.links || [], 1);
        site.title ||= page.title;
        designs.push(page.design);
        if (page.mediaFiles && globalThis.KZMedia?.files) {
          const remap = new Map();
          for (const [oldId, b64] of Object.entries(page.mediaFiles)) {
            const newId = `c${globalThis.KZMedia.files.size + 1}-${oldId}`;
            globalThis.KZMedia.files.set(newId, new Uint8Array(Buffer.from(b64, "base64")));
            remap.set(oldId, newId);
          }
          for (const p of page.parts) {
            for (const m of p.capsule.media || []) {
              if (m.data && remap.has(m.data)) m.data = remap.get(m.data);
              if (m.videoClip && remap.has(m.videoClip)) m.videoClip = remap.get(m.videoClip);
              if (m.model?.glb && remap.has(m.model.glb)) m.model.glb = remap.get(m.model.glb);
            }
          }
        }
        const entry = S.addPage(site, { ...page, url: landed || page.url });
        for (const f of page.failed) site.errors.push({ url: page.url, error: `one section is missing (${f})` });
        console.log(`✓ ${entry.path}  ${entry.parts.length} sections, ${seconds(at)}`);
      } catch (e) {
        site.errors.push({ url, error: e.message });
        console.log(`✗ ${new URL(url).pathname}  ${e.message}`);
      } finally {
        await tab?.close();
      }
    }
    if (!site.pages.length) {
      process.exitCode = 1;
      return console.error("Nothing was captured. If the site asks for a sign-in or a robot check, use the Killitz browser extension on it instead.");
    }
    site.left = crawl.left();

    const out = path.resolve(o.out ?? path.join(".killitz", new URL(site.pages[0].url).hostname.replace(/^www\./, "")));
    if (o.json) {
      await mkdir(out, { recursive: true });
      const items = site.pages.flatMap((page) => page.parts.map(({ part }) => ({ capsule: part.capsule, screenshot: part.screenshot })));
      await writeFile(path.join(out, "capture.json"), JSON.stringify({ title: site.pages[0].title, url: site.pages[0].url, missing: site.errors.length, items }));
      return console.log(`Saved ${items.length} parts to ${path.join(path.relative(process.cwd(), out) || ".", "capture.json")}`);
    }
    const files = await S.kit(site, { target: o.target, compare: "Run the `compare` command of the Killitz skill on your page and this page's folder to score every part and inspect `diff.png`, and run `motion --hover` (plus `--scroll` for scroll scenes) to verify animations, easing curves, and hover states." }, { ask, from: start });
    // The originals to compare with: each part's own picture, in its place.
    for (const page of site.pages) {
      const placed = page.parts.filter(({ part }) => !part.capsule.view); // a tab's content has no place of its own
      const tab = await chrome.open(view);
      const sheet = `<!doctype html><style>body{margin:0;background:${page.background}}img{position:absolute}</style>${placed.map(({ part, place: p }) => `<img src="${part.screenshot}" style="left:${Math.max(0, Math.round(p.x))}px;top:${Math.round(p.y)}px${p.over ? ";z-index:1" : ""}">`).join("")}`;
      const { frameTree } = await tab.call("Page.getFrameTree");
      await tab.call("Page.setDocumentContent", { frameId: frameTree.frame.id, html: sheet });
      await tab.evaluate("Promise.all([...document.images].map((i) => i.decode().catch(() => {}))).then(() => 1)");
      files.push({ name: `pages/${page.slug}/original.png`, data: Buffer.from(await tab.shot({ width: view.width, height: Math.ceil(page.height) }), "base64") });
      const parts = placed.map(({ part, place: p }) => ({ id: part.id, top: Math.round(p.y), height: Math.round(p.h), what: part.capsule.selection.selector }));
      files.push({ name: `pages/${page.slug}/parts.json`, data: JSON.stringify({ url: page.url, width: view.width, height: Math.ceil(page.height), viewport: view.height, dark: !!o.dark, parts }, null, 2) });
      await tab.close();
    }
    const tab = await chrome.open(view);
    await tab.evaluate(await source("content/tokens.js"));
    for (const [name, format] of [["design.md", "summary"], ["design.css", "css"]]) files.push({ name, data: await tab.evaluate(`KZTokens.exportDesign(KZTokens.finalize(${JSON.stringify(designs)}), "${format}")`) });
    await tab.close();
    files.push({ name: ".gitignore", data: "*\n" }); // someone else's design shouldn't end up in your repository by accident

    for (const f of files) {
      const to = path.resolve(out, f.name);
      if (!to.startsWith(out + path.sep)) continue; // file names come from the site
      await mkdir(path.dirname(to), { recursive: true });
      await writeFile(to, f.data);
    }
    const shown = path.relative(process.cwd(), out) || ".";
    console.log(`\nSaved ${site.pages.length} page${site.pages.length === 1 ? "" : "s"} to ${shown} in ${seconds(began)}`);
    console.log(`  PROMPT.md   what to build, in order\n  design.md   colors, type, spacing and motion\n  pages/      each page: page.md, original.png and reference.html`);
    for (const page of site.pages) {
      const r = await score(chrome, pathToFileURL(path.join(out, `pages/${page.slug}/reference.html`)).href, path.join(out, "pages", page.slug));
      console.log(`Check: the capture of ${page.path} drawn on its own is ${r.near}% the same as the original`);
    }
    if (site.left.length) console.log(`${site.left.length} more pages found. Add --pages to capture more.`);
    if (site.errors.length) console.log(`Problems:\n${site.errors.map((e) => `  ${e.url}: ${e.error}`).join("\n")}`);
  } finally {
    await chrome.close();
  }
}

/** Saves the views of a page, so some of them can be captured with --views. */
async function listViews(found) {
  const out = path.resolve(o.out ?? path.join(".killitz", new URL(found.url).hostname.replace(/^www\./, "")));
  await mkdir(out, { recursive: true });
  const file = path.join(out, "views.json");
  await writeFile(file, JSON.stringify({ ...found, page: true }, null, 2));
  for (const v of found.views) console.log(`  ${v.path.join(" > ")}${v.title ? `  (in "${v.title}")` : ""}${v.closed ? "  (not opened yet)" : ""}`);
  console.log(found.views.length ? `${found.views.length} views, saved to ${path.relative(process.cwd(), file)}. Remove the ones you don't need, then add --views ${path.relative(process.cwd(), file)} to capture.` : "This page has no tabs or switches that show something else.");
}

/** The background worker's part of the job: files the page can't read itself. Without cookies, reading only. */
async function ask(msg) {
  if (!/^https?:/.test(msg.url ?? "")) return { error: "Unsupported address" };
  try {
    const res = await fetch(msg.url, { headers: { "user-agent": userAgent }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    if (msg.type === "kz:fetch-text") {
      const text = await res.text();
      return { text: text.length > 4_000_000 ? "" : text };
    }
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > (msg.maxBytes ?? 50_000)) return { error: "Too large" };
    return { dataUrl: `data:${(res.headers.get("content-type") || "image/png").split(";")[0]};base64,${data.toString("base64")}` };
  } catch (e) {
    return { error: String(e.message) };
  }
}

/** Runs the extension's own code in a world of its own, where the page's scripts can't see or call it. */
async function inPage(tab, url, { inject, version, background, sceneHook, sceneKit }, script) {
  const minutes = o.views ? 10 : 4; // a page can hold dozens of tabs
  // Pre-register the three.js scene listener before navigation so live 3D/4D scenes export as real GLB models.
  if (sceneHook) await tab.call("Page.addScriptToEvaluateOnNewDocument", { source: sceneHook }).catch(() => {});
  await tab.goto(url);
  const { frameTree } = await tab.call("Page.getFrameTree");
  const { executionContextId: world } = await tab.call("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "killitz" });
  let sceneKitLoaded = false;
  const answers = {
    "kz:capture-visible": async () => ({ dataUrl: `data:image/png;base64,${await tab.shot()}` }),
    "kz:page-motion": () => tab.evaluate(`(${background.readPageMotion})()`),
    "kz:page-lottie": () => tab.evaluate(`(${background.readPageLottie})()`),
    "kz:webgl-shaders": () => tab.evaluate(`(${background.readWebGLShaders})()`),
    "kz:page-tech": () => tab.evaluate(`(${background.readPageTech})()`),
    "kz:scene-state": () => tab.evaluate(`(window.__kzScene ? window.__kzScene.scenes.length : -1)`),
    "kz:scene-take": async ({ ms } = {}) => {
      if (!sceneKit) return { error: "no-kit" };
      const hasHook = await tab.evaluate(`!!window.__kzScene`).catch(() => false);
      if (!hasHook) return { error: "no-hook" };
      if (!sceneKitLoaded) {
        await tab.evaluate(`${sceneKit}\n;0`);
        sceneKitLoaded = true;
      }
      const dur = Math.min(10_000, Math.max(0, Number(ms) || 0));
      return await tab.evaluate(`window.__kzTakeScene(${dur})`);
    },
    "kz:fetch-text": ask,
    "kz:fetch-data-url": ask,
  };
  await tab.call("Runtime.addBinding", { name: "kzSend", executionContextName: "killitz" });
  let timer;
  const off = tab.on("Runtime.bindingCalled", async ({ name, payload, executionContextId }) => {
    if (name !== "kzSend" || executionContextId !== world) return;
    const { n, msg } = JSON.parse(payload);
    const answer = await Promise.resolve(answers[msg.type]?.(msg) ?? null).catch((e) => ({ error: String(e.message) }));
    await tab.evaluate(`ukAnswer(${n}, ${JSON.stringify(answer ?? null)})`, world).catch(() => {});
  });
  try {
    await tab.evaluate(
      `{
        let n = 0;
        const open = new Map();
        globalThis.ukAnswer = (id, v) => { open.get(id)?.(v); open.delete(id); };
        globalThis.chrome = { runtime: { sendMessage: (msg) => new Promise((r) => { open.set(++n, r); kzSend(JSON.stringify({ n, msg })); }), getManifest: () => ({ version: ${JSON.stringify(version)} }), onMessage: { addListener() {} } } };
      }
      ${inject}\n;0`,
      world,
    );
    return await Promise.race([
      new Promise((_, no) => (timer = setTimeout(no, minutes * 60_000, new Error(`took longer than ${minutes} minutes`)))),
      tab.evaluate(
        `(async () => {${script}})()`,
        world,
      ),
    ]);
  } finally {
    clearTimeout(timer);
    off();
  }
}

/** How much of a page is the same as the captured original, overall and per part. Writes nothing. */
async function score(chrome, url, folder, keep = false) {
  const info = JSON.parse(await readFile(path.join(folder, "parts.json"), "utf8"));
  const original = (await readFile(path.join(folder, "original.png"))).toString("base64");
  const tab = await chrome.open({ width: info.width, height: info.viewport, scheme: info.dark ? "dark" : "light" });
  try {
    await tab.goto(url);
    // Scroll through once, so pictures load and sections that appear on scroll have appeared.
    const height = await tab.evaluate(`(async () => {
      for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 40000); y += innerHeight * 0.7) { scrollTo({ top: y, behavior: "instant" }); await new Promise((r) => setTimeout(r, 120)); }
      scrollTo({ top: 0, behavior: "instant" });
      await document.fonts.ready;
      await new Promise((r) => setTimeout(r, 500));
      return document.documentElement.scrollHeight;
    })()`);
    const mine = await tab.shot({ width: info.width, height: Math.max(height, 1) });
    const sheet = await chrome.open({ width: 800, height: 600 });
    const r = await sheet.evaluate(`(async () => {
      const load = async (b) => createImageBitmap(await (await fetch("data:image/png;base64," + b)).blob());
      const [a, b] = await Promise.all([load(${JSON.stringify(original)}), load(${JSON.stringify(mine)})]);
      const parts = ${JSON.stringify(info.parts)};
      const [w, h] = [a.width, Math.max(a.height, b.height)];
      const strip = (img, y, n) => { const c = new OffscreenCanvas(w, n); const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, -y); return x.getImageData(0, 0, w, n); };
      const diff = ${keep} ? new OffscreenCanvas(w, h) : null;
      const good = new Float64Array(h);
      let same = 0;
      let [detail, right] = [0, 0]; // pixels at the edge of a letter, line or picture, and how many of those match
      for (let y = 0; y < h; y += 400) {
        const n = Math.min(400, h - y);
        const [p, q] = [strip(a, y, n), strip(b, y, n)];
        let left = [0, 0]; // green of the pixel before this one, before it is painted over
        for (let i = 0; i < p.data.length; i += 4) {
          const d = Math.max(Math.abs(p.data[i] - q.data[i]), Math.abs(p.data[i + 1] - q.data[i + 1]), Math.abs(p.data[i + 2] - q.data[i + 2]), Math.abs(p.data[i + 3] - q.data[i + 3]));
          if (d <= 2) same++;
          if (i % (w * 4) && (Math.abs(p.data[i + 1] - left[0]) > 24 || Math.abs(q.data[i + 1] - left[1]) > 24)) {
            detail++;
            if (d <= 24) right++;
          }
          left = [p.data[i + 1], q.data[i + 1]];
          if (d <= 24) good[y + Math.floor(i / 4 / w)]++;
          // What differs is red, on a faint copy of the original.
          for (let k = 0; k < 3; k++) p.data[i + k] = d > 24 ? [230, 30, 60][k] : 255 - (255 - p.data[i + k]) * 0.25;
          p.data[i + 3] = 255;
        }
        diff?.getContext("2d").putImageData(p, 0, y);
      }
      const share = (from, to) => { let n = 0; for (let y = from; y < to; y++) n += good[y]; return Math.floor((n / Math.max(1, (to - from) * w)) * 1000) / 10; };
      const file = diff && new Uint8Array(await (await diff.convertToBlob({ type: "image/png" })).arrayBuffer());
      let text = "";
      if (file) for (let i = 0; i < file.length; i += 0x8000) text += String.fromCharCode(...file.subarray(i, i + 0x8000));
      return { detail: Math.floor((right / Math.max(1, detail)) * 1000) / 10, same: Math.floor((same / (w * h)) * 1000) / 10, near: share(0, h), height: a.height, yours: b.height, parts: parts.map((p) => ({ ...p, near: share(Math.max(0, p.top), Math.min(h, p.top + p.height)) })), diff: btoa(text) };
    })()`);
    await sheet.close();
    return { ...r, mine };
  } finally {
    await tab.close();
  }
}

async function compare() {
  if (!first || !second) fail(`Give your page and the captured page's folder.\n\n${HELP}`);
  const folder = path.resolve(second);
  if (!existsSync(path.join(folder, "parts.json"))) fail(`${second} isn't a captured page. Use a folder such as .killitz/<site>/pages/home`);
  const url = /^https?:\/\//.test(first) ? first : pathToFileURL(path.resolve(first)).href;
  if (url.startsWith("file:") && !existsSync(fileURLToPath(url))) fail(`There is no file at ${first}`);
  const chrome = await launch({ show: o.show });
  try {
    if (o.width) {
      const width = number("width", 320, 3840);
      const tab = await chrome.open({ width, height: 844 });
      await tab.goto(url);
      const { height, over } = await tab.evaluate("({ height: document.documentElement.scrollHeight, over: document.documentElement.scrollWidth - innerWidth })");
      const file = path.join(folder, `yours-${width}.png`);
      await writeFile(file, Buffer.from(await tab.shot({ width, height }), "base64"));
      console.log(`${over > 0 ? `The page scrolls sideways by ${over}px at ${width}px wide. Fix that.` : `Nothing scrolls sideways at ${width}px wide.`}\nLook at ${path.relative(process.cwd(), file)}`);
      return;
    }
    const r = await score(chrome, url, folder, true);
    await writeFile(path.join(folder, "yours.png"), Buffer.from(r.mine, "base64"));
    await writeFile(path.join(folder, "diff.png"), Buffer.from(r.diff, "base64"));
    console.log(`Match: ${r.near}% the same or nearly the same, ${r.same}% exactly the same`);
    console.log(`Detail: ${r.detail}% of the edges of text, lines and pictures match. Empty space doesn't count here, so watch this one on a quiet page.`);
    if (r.height !== r.yours) console.log(`Height: yours is ${r.yours}px, the original is ${r.height}px. Fix this first: everything below the first wrong height counts as different.`);
    console.log("\nPart by part, top to bottom");
    for (const p of r.parts) console.log(`  ${String(p.near).padStart(5)}%  ${p.id}  (${p.top}px to ${p.top + p.height}px)  ${p.what}`);
    console.log(`\nLook at ${path.relative(process.cwd(), path.join(folder, "diff.png"))}: red marks what differs. Your page is yours.png beside it.`);
  } finally {
    await chrome.close();
  }
}

/** The extension's code, ready to run in a page. */
async function tools() {
  // These files only define functions, so they work here as well as in a page.
  globalThis.window = globalThis;
  for (const f of ["content/format.js", "content/site.js", "content/media.js"]) vm.runInThisContext(await source(f), { filename: f });
  // The extension's helpers that read the page's own animation code.
  const nothing = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "" : nothing), apply: () => nothing });
  const background = vm.createContext({ chrome: nothing, URL, setTimeout, Promise, console });
  vm.runInContext(await source("background.js"), background);
  const inject = (await Promise.all(["annotations", "format", "engine", "tokens", "site", "views", "media", "apply", "review", "recreate", "picker"].map((f) => source(`content/${f}.js`)))).join("\n;\n");
  const sceneHook = await source("content/scene-hook.js").catch(() => "");
  const sceneKit = await source("vendor/scene-kit.js").catch(() => "");
  const { version } = JSON.parse(await source("manifest.json"));

  return { S: globalThis.KZSite, F: globalThis.KZFormat, inject, version, background, sceneHook, sceneKit };
}
function address(text) {
  return (/^https?:\/\//.test(text) ? text : /^[\w-]+(\.[\w-]+)+(\/|$)/.test(text) && !existsSync(path.resolve(text)) ? `https://${text}` : pathToFileURL(path.resolve(text)).href);
}
function shownPath(file) {
  return path.relative(process.cwd(), file) || ".";
}

/** One part of a page, in the short form. */
async function block() {
  if (!first || !second) fail(`Give a link and a CSS selector, such as: block https://example.com "#features"`);
  const { F, inject, version, background, sceneHook, sceneKit } = await tools();
  const url = address(first);
  const out = path.resolve(o.out ?? path.join(".killitz", new URL(url).hostname.replace(/^www\./, "") || "page", "block"));
  const chrome = await launch({ show: o.show });
  userAgent = chrome.userAgent;
  try {
    const tab = await chrome.open({ width: o.width ? number("width", 320, 3840) : 1440, height: number("height", 400, 2160), scheme: o.dark ? "dark" : "light" });
    const part = await inPage(tab, url, { inject, version, background, sceneHook, sceneKit }, `return await __killitzCaptureOne(${JSON.stringify(second)});`).catch((e) => fail(e.message.replace(/^Error: /, "")));
    await mkdir(out, { recursive: true });
    const md = F.buildMultiPrompt([part], { target: o.target, short: true });
    await writeFile(path.join(out, "block.md"), md);
    await writeFile(path.join(out, "block.json"), F.buildJson([part]));
    const motion = F.buildMotion([part]);
    if (motion) await writeFile(path.join(out, "motion.md"), motion);
    await writeFile(path.join(out, "block.png"), Buffer.from(part.screenshot.split(",")[1], "base64"));
    await writeFile(path.join(out, ".gitignore"), "*\n");
    console.log(`Saved ${part.capsule.selection.box.w}×${part.capsule.selection.box.h}px to ${shownPath(out)}\n  block.md    the design, about ${Math.round(md.length / 4)} tokens\n  block.json  the same as data${motion ? "\n  motion.md   only what moves" : ""}\n  block.png   how it looks`);
  } finally {
    await chrome.close();
  }
}

/** What a careful designer would change on a page, measured on a computer and on a phone. */
async function check() {
  if (!first) fail("Give a page, such as: check http://localhost:3000");
  const { inject, version, background } = await tools();
  const url = address(first);
  const out = path.resolve(o.out ?? path.join(".killitz", new URL(url).hostname.replace(/^www\./, "") || "page", "check"));
  const widths = o.width ? [number("width", 320, 3840)] : [1440, 390];
  const chrome = await launch({ show: o.show });
  userAgent = chrome.userAgent;
  try {
    await mkdir(out, { recursive: true });
    await writeFile(path.join(out, ".gitignore"), "*\n");
    const docs = [], data = [];
    for (const width of widths) {
      const tab = await chrome.open({ width, height: width < 600 ? 844 : number("height", 400, 2160), scheme: o.dark ? "dark" : "light" });
      const r = await inPage(tab, url, { inject, version, background }, "return await __killitzReview();").catch((e) => fail(`Can't check that page: ${e.message.replace(/^Error: /, "")}`));
      docs.push(r.md);
      data.push(JSON.parse(r.json));
      await writeFile(path.join(out, `${width}.png`), Buffer.from(await tab.shot(), "base64"));
      console.log(`${width}px: ${r.passed} of ${r.of} checks pass${r.findings.length ? `\n${r.findings.map((f) => `  ${{ fix: "fix first", better: "improve  ", polish: "polish   " }[f.level]}  ${f.title}`).join("\n")}` : ""}`);
    }
    await writeFile(path.join(out, "check.md"), docs.join("\n\n---\n\n"));
    await writeFile(path.join(out, "check.json"), JSON.stringify(data));
    console.log(`Saved to ${shownPath(out)}: check.md (what, why, fix and where), check.json, and a picture of each width.`);
  } finally {
    await chrome.close();
  }
}

/** A picture as a data link, from a file or an address. */
async function picture(from) {
  if (/^https?:\/\//.test(from)) {
    const res = await ask({ type: "kz:fetch-data-url", url: from, maxBytes: 20_000_000 });
    if (res.error) fail(`Can't load that picture: ${res.error}`);
    return res.dataUrl;
  }
  const type = { ".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg", ".webp": "webp", ".gif": "gif", ".svg": "svg+xml", ".avif": "avif" }[path.extname(from).toLowerCase()];
  if (!type) fail("Give a picture: PNG, JPG, WebP, GIF, AVIF or SVG.");
  const data = await readFile(path.resolve(from)).catch(() => fail(`There is no file at ${from}`));
  return `data:image/${type};base64,${data.toString("base64")}`;
}
async function image() {
  if (!first) fail(`Give a picture.\n\n${HELP}`);
  if (!["svg", "3d", "video"].includes(o.as)) fail(`--as must be svg, 3d or video.`);
  if (!["same", "flat", "line", "soft"].includes(o.style)) fail(`--style must be same, flat, line or soft.`);
  if (o.color && !/^#[0-9a-f]{6}$/i.test(o.color)) fail("--color must look like #6d5dfc.");
  const chrome = await launch({ show: o.show });
  userAgent = chrome.userAgent;
  try {
    const url = await picture(first);
    const tab = await chrome.open({ width: 800, height: 600 });
    for (const f of ["format", "apply", "recreate"]) await tab.evaluate(`${await source(`content/${f}.js`)}\n;0`);
    const out = path.resolve(o.out ?? path.join(".killitz", "images", path.basename(new URL(address(first)).pathname).replace(/\.\w+$/, "").replace(/[^\w-]+/g, "-").slice(0, 40) || "picture"));
    await mkdir(out, { recursive: true });
    const facts = await tab.evaluate(`KZRecreate.read(${JSON.stringify(url)}).then((i) => KZRecreate.facts(i))`);
    if (o.against) {
      // Drawn at the picture's own size, then compared like a page.
      const page = await chrome.open({ width: facts.width, height: facts.height });
      const target = address(o.against);
      if (target.startsWith("file:") && !existsSync(fileURLToPath(target))) fail(`There is no file at ${o.against}`);
      if (/\.svg$/i.test(target)) {
        await page.goto("about:blank", 100);
        const { frameTree } = await page.call("Page.getFrameTree");
        await page.call("Page.setDocumentContent", { frameId: frameTree.frame.id, html: `<!doctype html><style>body{margin:0}img{display:block;width:${facts.width}px;height:${facts.height}px}</style><img src="${await picture(o.against)}">` });
        await page.evaluate("document.images[0].decode().then(() => 1)");
      } else await page.goto(target);
      const mine = `data:image/png;base64,${await page.shot({ width: facts.width, height: facts.height })}`;
      const r = await tab.evaluate(`(async () => {
        const i = new Image(); i.src = ${JSON.stringify(url)}; await i.decode();
        const c = Object.assign(document.createElement("canvas"), { width: ${facts.width}, height: ${facts.height} });
        const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
        return KZApply.score(c.toDataURL(), ${JSON.stringify(mine)});
      })()`);
      await writeFile(path.join(out, "yours.png"), Buffer.from(mine.split(",")[1], "base64"));
      return console.log(`Match: ${r.near}% the same or nearly the same\nDetail: ${r.detail}% of the edges match\nLook at ${shownPath(path.join(out, "yours.png"))} beside the picture and fix the largest difference.`);
    }
    const options = { kind: o.as, style: o.style, colors: o.color ? "mine" : "same", color: o.color, code: o.code, moves: !!o.moves, seconds: number("seconds", 1, 60), note: o.note };
    const brief = (format) => tab.evaluate(`KZRecreate.brief(${JSON.stringify(facts)}, ${JSON.stringify(options)}, "${format}")`);
    await writeFile(path.join(out, "prompt.md"), await brief("md"));
    await writeFile(path.join(out, "prompt.json"), await brief("json"));
    await writeFile(path.join(out, "traced.svg"), facts.svg);
    console.log(`${facts.width}×${facts.height}px, ${{ flat: "flat colors", shaded: "shaded", photo: "a photo or painting" }[facts.look]}: ${facts.palette.map((c) => c.color).join(" ")}\nSaved to ${shownPath(out)}\n  prompt.md   how to rebuild it, with its measurements. Look at the picture too\n  prompt.json the same as data\n  traced.svg  ${facts.look === "photo" ? "a rough poster of it: photos don't trace well" : "a clean trace to start from"}`);
  } finally {
    await chrome.close();
  }
}

async function filmCommand() {
  if (!first || (command === "motion" && !second)) fail(command === "motion" ? "Give two pages to compare." : `Give a page.\n\n${HELP}`);
  const [, w, h] = /^(\d{2,4})x(\d{2,4})$/.exec(o.size) ?? fail("--size must look like 1280x720.");
  const options = { width: +w - (w % 2), height: +h - (h % 2), seconds: number("seconds", 1, 60), fps: number("fps", 1, 60), scroll: !!o.scroll, hover: !!o.hover, selector: o.selector, dark: !!o.dark };
  const pages = [first, second].filter(Boolean).slice(0, command === "motion" ? 2 : 1).map((p) => {
    const url = address(p);
    if (url.startsWith("file:") && !existsSync(fileURLToPath(url))) fail(`There is no file at ${p}`);
    return url;
  });
  const chrome = await launch({ show: o.show });
  const began = Date.now();
  try {
    if (command === "motion") return await compareMotion(chrome, pages, options, await source("content/apply.js"), path.resolve(o.out ?? path.join(".killitz", "motion")));
    const out = path.resolve(o.out ?? "video.mp4");
    if (!/\.(mp4|webm|gif)$/i.test(out)) fail("--out must end in .mp4, .webm or .gif.");
    await mkdir(path.dirname(out), { recursive: true });
    const made = await film(chrome, pages[0], options, out);
    console.log(`Saved ${shownPath(made.file)}: ${made.width}×${made.height}, ${options.seconds} second${options.seconds === 1 ? "" : "s"} at ${options.fps} frames a second, ${Math.max(1, Math.round(made.bytes / 1024))} KB (${seconds(began)})${made.note ? `\n${made.note}` : ""}`);
  } catch (e) {
    fail(e.message);
  } finally {
    await chrome.close();
  }
}
