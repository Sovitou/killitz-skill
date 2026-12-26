// Killitz background worker: injects the picker, takes screenshots, fetches cross-origin
// stylesheets, and sends captures to the MCP server on this computer.
const PICKER_FILES = ["content/annotations.js", "content/format.js", "content/engine.js", "content/tokens.js", "content/site.js", "content/views.js", "content/svg.js", "content/media.js", "content/apply.js", "content/review.js", "content/recreate.js", "content/picker.js"];
const DEFAULT_PORT = 41780; // same as mcp/receiver.ts

// Up to 0.8 captures went to a web app, through a script on its pages.
chrome.runtime.onInstalled.addListener(() => {
  chrome.scripting.unregisterContentScripts({ ids: ["kz-bridge"] }).catch(() => {});
  chrome.storage.local.remove("pending");
  chrome.storage.sync.remove("appUrl");
});

/** A page Chrome keeps extensions out of, such as its own pages and the Web Store. */
async function refuse(id) {
  await chrome.action.setBadgeText({ tabId: id, text: "×" });
  setTimeout(() => chrome.action.setBadgeText({ tabId: id, text: "" }).catch(() => {}), 1500);
}

/** A click in the moment a page is being replaced finds nothing to open in, so it tries once more when the page is there. */
const openPicker = (tab) =>
  togglePicker(tab)
    .catch(() => whenLoaded(tab.id).then(togglePicker))
    .catch((err) => (console.error(err), refuse(tab.id)))
    .catch(() => {}); // the tab is gone

async function togglePicker(tab) {
  if (!tab?.id) return;
  if (!/^(https?|file):/.test(tab.url || "")) {
    return refuse(tab.id);
  }
  const [{ result: loaded } = {}] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => !!window.__killitz,
  });
  // A tab that was open when the extension was reloaded still has the old picker, which can't hear us any more.
  if (loaded && (await chrome.tabs.sendMessage(tab.id, { type: "kz:toggle" }).then(() => true, () => false))) return;
  if (loaded)
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        document.getElementById("killitz-host")?.remove();
        for (const k of Object.keys(window)) if (/^(KZ[A-Z]|__killitz)/.test(k)) delete window[k];
      },
    });
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: PICKER_FILES });
  await chrome.tabs.sendMessage(tab.id, { type: "kz:toggle" });
}

chrome.action.onClicked.addListener((tab) => void openPicker(tab));
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-picker") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) openPicker(tab);
});

/** The tab, once its page has loaded (or after 20 seconds, for pages that never finish). */
function whenLoaded(id) {
  return new Promise((ok, no) => {
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(changed);
      chrome.tabs.get(id).then(ok, no);
    };
    const changed = (tabId, info, tab) => tabId === id && info.status === "complete" && /^https?:/.test(tab.url || "") && done();
    const timer = setTimeout(done, 20_000);
    chrome.tabs.onUpdated.addListener(changed);
    chrome.tabs.get(id).then((tab) => tab.status === "complete" && /^https?:/.test(tab.url || "") && done(), no);
  });
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

let lastShot = Promise.resolve(0);

const handlers = {
  async "kz:capture-visible"(_msg, sender) {
    // Chrome allows two of these a second and refuses the rest, so calls wait their turn.
    const turn = lastShot.then(async (at) => {
      await new Promise((r) => setTimeout(r, Math.max(0, at + 520 - Date.now())));
      for (let tries = 0; ; tries++) {
        try {
          return { dataUrl: await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "png" }) };
        } catch (err) {
          const error = String(err?.message || err);
          if (tries > 2 || !/PER_SECOND/.test(error)) return { error };
          await new Promise((r) => setTimeout(r, 600));
        }
      }
    });
    lastShot = turn.then(() => Date.now());
    return turn;
  },
  async "kz:fetch-text"({ url }) {
    if (!/^https?:/.test(url)) return { error: "Unsupported URL" };
    const res = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(25_000) });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const text = await res.text();
    return { text: text.length > 4_000_000 ? "" : text };
  },
  async "kz:fetch-data-url"({ url, maxBytes = 50000 }) {
    if (!/^https?:/.test(url)) return { error: "Unsupported URL" };
    // One file that never ends must not hold up the whole download. It is listed as missing, with its address.
    const res = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(25_000) });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    if (Number(res.headers.get("content-length")) > maxBytes) return { error: "Too large" };
    const buf = await res.arrayBuffer();
    if (buf.byteLength > maxBytes) return { error: "Too large" };
    const type = (res.headers.get("content-type") || "image/png").split(";")[0];
    return { dataUrl: `data:${type};base64,${toBase64(buf)}` };
  },
  // The MCP server a coding agent runs (mcp/killitz-mcp.ts) saves the parts for it.
  async "kz:send"({ payload }) {
    const { port } = await chrome.storage.sync.get("port");
    let res;
    try {
      res = await fetch(`http://127.0.0.1:${port || DEFAULT_PORT}/captures`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    } catch {
      return { error: "No agent is listening. Start your coding agent with the Killitz MCP server, then press S again. Copy (C) works without it." };
    }
    const body = await res.json().catch(() => null);
    if (!body) return { error: "Another program is using the MCP server's port. Choose a different one in the extension's options." };
    return res.ok ? { ok: true } : { error: body.error || "The MCP server refused the capture." };
  },
  // Reads animation libraries from the page's own JavaScript (content scripts can't see window.gsap).
  // Animated elements get data-kz-tw / data-kz-st attributes so the capture can match them; it removes them afterwards.
  async "kz:page-motion"(_msg, sender) {
    try {
      const [{ result } = {}] = await chrome.scripting.executeScript({
        target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] },
        world: "MAIN",
        func: readPageMotion,
      });
      return result || null;
    } catch (err) {
      return { error: String(err?.message || err) };
    }
  },
  // Where the marked element is written: its component and file, from the framework's own development data.
  async "kz:block-source"(_msg, sender) {
    return inPageWorld(sender, readBlockSource).catch(() => null);
  },
  // The Lottie player's own record of the animation in the marked element.
  "kz:page-lottie": (_msg, sender) => inPageWorld(sender, readPageLottie),
  // How many three.js scenes the page has shown us. -1: the listener wasn't there when the page loaded.
  "kz:scene-state": (_msg, sender) => inPageWorld(sender, () => (window.__kzScene ? window.__kzScene.scenes.length : -1)),
  // A three.js scene can only be read by a listener that is there before the page's scripts run. It is added for this
  // one reload and taken out again, so no other visit to the site has it.
  async "kz:scene-reload"({ tool }, sender) {
    const { id, url } = sender.tab;
    if (!/^https?:/.test(url)) return { error: "This page can't be reloaded for 3D." };
    const { protocol, hostname } = new URL(url);
    const ids = [`kz-scene-${id}`];
    const remove = () => chrome.scripting.unregisterContentScripts({ ids }).catch(() => {});
    await remove();
    await chrome.scripting.registerContentScripts([{ id: ids[0], matches: [`${protocol}//${hostname}/*`], js: ["content/scene-hook.js"], runAt: "document_start", world: "MAIN", persistAcrossSessions: false }]);
    // Not awaited: the page that asked is about to go away.
    loadIn(id, () => chrome.tabs.reload(id), 30_000)
      .finally(remove)
      .then(() => chrome.tabs.get(id))
      .then(togglePicker)
      .then(() => chrome.tabs.sendMessage(id, { type: "kz:use-tool", tool }))
      .catch(console.error);
    return { ok: true };
  },
  // The 3D preview for "Customize", in the extension's own world. It is big, so it waits until the panel opens.
  async "kz:load-viewer"(_msg, sender) {
    await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] }, files: ["vendor/scene-view.js"] });
    return { ok: true };
  },
  // The marked canvas's scene as a GLB file and a description.
  async "kz:scene-take"({ ms }, sender) {
    if ((await inPageWorld(sender, () => !!window.__kzScene)) !== true) return { error: "no-hook" };
    const target = { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] };
    await chrome.scripting.executeScript({ target, world: "MAIN", files: ["vendor/scene-kit.js"] });
    const limit = new Promise((ok) => setTimeout(ok, 45_000, { error: "Took too long" }));
    return Promise.race([inPageWorld(sender, (t) => window.__kzTakeScene(t), Math.min(10_000, Math.max(0, Number(ms) || 0))), limit]);
  },
  // Raw WebGL/WebGL2 shaders and live uniforms for canvases not built with three.js (OGL, PixiJS, Babylon, custom GLSL).
  "kz:webgl-shaders": (_msg, sender) => inPageWorld(sender, readWebGLShaders),
  // Libraries and versions from the page's own JavaScript (window.next, React, Vue, GSAP…).
  async "kz:page-tech"(_msg, sender) {
    try {
      const [{ result } = {}] = await chrome.scripting.executeScript({
        target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] },
        world: "MAIN",
        func: readPageTech,
      });
      return result || null;
    } catch (err) {
      return { error: String(err?.message || err) };
    }
  },
  // Whole-site design scan: opens each page in a background tab, reads its tokens, closes it.
  async "kz:scan-pages"(msg, sender) {
    const urls = (msg.urls || []).filter((u) => /^https?:/.test(u)).slice(0, 12);
    const pages = [];
    let done = 0;
    const one = async (url) => {
      let tab;
      try {
        tab = await chrome.tabs.create({ url, active: false, index: sender.tab.index + 1 });
        await waitForLoad(tab.id, 20_000);
        await new Promise((r) => setTimeout(r, 1200)); // let fonts and client rendering settle
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/tokens.js"] });
        const [{ result } = {}] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => window.KZTokens.scanPage((m) => chrome.runtime.sendMessage(m)),
        });
        if (result) pages.push(result);
      } catch (err) {
        pages.push({ url, error: String(err?.message || err) });
      } finally {
        if (tab) chrome.tabs.remove(tab.id).catch(() => {});
        done++;
        chrome.tabs.sendMessage(sender.tab.id, { type: "kz:scan-progress", done, total: urls.length }).catch(() => {});
      }
    };
    // Two at a time: quick, without flooding the window with tabs.
    const queue = [...urls];
    await Promise.all([0, 1].map(async () => {
      while (queue.length) await one(queue.shift());
    }));
    return { pages };
  },
  // Whole-site scan: opens one page in the scan window and captures it. One message per page, so a long scan
  // never outlives this worker. The window has to be visible, because Chrome only takes pictures of what it shows.
  async "kz:site-page"({ url, windowId, view, level, views }, sender) {
    if (!/^https?:/.test(url)) return { error: "Unsupported address" };
    let tab;
    try {
      if (windowId) {
        [tab] = await chrome.tabs.query({ windowId, active: true });
        if (!tab) return { closed: true };
      } else {
        // Over the window it was started from. Chrome refuses sizes that don't fit the screen, so then it picks one.
        const base = { url: "about:blank", type: "popup", focused: true };
        const from = await chrome.windows.get(sender.tab.windowId);
        const win = await chrome.windows.create({ ...base, left: from.left, top: from.top, width: view.outerW, height: view.outerH }).catch(() => chrome.windows.create(base));
        windowId = win.id;
        tab = win.tabs[0];
      }
      // A minimised window draws nothing, so there would be nothing to capture.
      if ((await chrome.windows.get(windowId)).state === "minimized") await chrome.windows.update(windowId, { state: "normal", focused: true });
      // Register the lightweight three.js scene listener before navigating so WebGL/3D pages export real models in whole-site scans.
      const siteHookId = `kz-scene-site-${tab.id}`;
      let hookRegistered = false;
      try {
        const { protocol, hostname } = new URL(url);
        await chrome.scripting.unregisterContentScripts({ ids: [siteHookId] }).catch(() => {});
        await chrome.scripting.registerContentScripts([{ id: siteHookId, matches: [`${protocol}//${hostname}/*`], js: ["content/scene-hook.js"], runAt: "document_start", world: "MAIN", persistAcrossSessions: false }]);
        hookRegistered = true;
      } catch {}
      try {
        await openIn(tab.id, url, 30_000);
      } finally {
        if (hookRegistered) chrome.scripting.unregisterContentScripts({ ids: [siteHookId] }).catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 1200)); // let fonts and client rendering settle
      const inPage = async (func, ...args) => (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0]?.result;
      // Same page width as the user's window, so the layout is the one they saw.
      const now = await inPage(() => ({ w: innerWidth, h: innerHeight }));
      if (now && (now.w !== view.w || now.h !== view.h)) {
        const win = await chrome.windows.get(windowId);
        const width = win.width + view.w - now.w;
        const height = win.height + view.h - now.h;
        // Width decides the layout, so it is kept even when the full height doesn't fit. When neither fits, the
        // page is captured at the size there is: a slightly different width is better than no page.
        await chrome.windows.update(windowId, { width, height }).catch(() => chrome.windows.update(windowId, { width })).catch(() => {});
        await new Promise((r) => setTimeout(r, 400));
      }
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: PICKER_FILES });
      const limit = new Promise((_, no) => setTimeout(() => no(new Error("Took longer than 4 minutes")), 240_000));
      const page = await Promise.race([inPage((l, v) => window.__killitzCapturePage(l, v), level, views ? "all" : null), limit]);
      return page ? { windowId, page } : { windowId, error: "The page changed while it was being captured" };
    } catch (err) {
      const open = windowId && (await chrome.windows.get(windowId).catch(() => null));
      return open ? { windowId, error: String(err?.message || err) } : { closed: true };
    }
  },
  async "kz:site-close"({ windowId }) {
    await chrome.windows.remove(windowId).catch(() => {});
    return { ok: true };
  },
};

/** Runs a function in the page's own JavaScript and returns what it gives back. */
async function inPageWorld(sender, func, ...args) {
  try {
    const [{ result } = {}] = await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] }, world: "MAIN", func, args });
    return result ?? null;
  } catch (err) {
    return { error: String(err?.message || err) };
  }
}

function readWebGLShaders() {
  const cv = document.querySelector("[data-kz-scene]");
  const map = window.__kzWebGL;
  if (!cv || !map) return null;
  const st = map.get(cv);
  if (!st?.programs?.length) return null;
  return {
    engine: st.version || "webgl",
    programs: st.programs.slice(0, 12).map((p) => ({
      vertex: p.vertex,
      fragment: p.fragment,
      uniforms: p.uniforms || {},
    })),
  };
}

function readPageLottie() {
  const el = document.querySelector("[data-kz-lottie]");
  const lib = window.lottie || window.bodymovin;
  const all = [...(lib?.getRegisteredAnimations?.() || []), ...[el, ...(el?.querySelectorAll("lottie-player") || [])].map((p) => p?.getLottie?.())].filter(Boolean);
  const a = all.find((x) => x.wrapper && el && (el === x.wrapper || el.contains(x.wrapper) || x.wrapper.contains(el))) || (all.length === 1 && el?.localName === "lottie-player" ? all[0] : null);
  if (!a) return null;
  let data = "";
  try {
    data = JSON.stringify(a.animationData);
  } catch {}
  return { url: a.path && a.fileName ? new URL(`${a.path}${a.fileName}.json`, location.href).href : "", data: data && data.length < 4_000_000 ? data : "", loop: a.loop === true || a.loop > 0 };
}

// Goes to an address and waits for that load, not for the page that was open before.
const openIn = (tabId, url, timeout) => loadIn(tabId, () => chrome.tabs.update(tabId, { url }), timeout);
function loadIn(tabId, go, timeout) {
  return new Promise((resolve, reject) => {
    let started = false;
    const done = (err) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      if (err) reject(err);
      else resolve();
    };
    const onUpdated = (id, info) => {
      if (id !== tabId) return;
      if (info.status === "loading") started = true;
      if (started && info.status === "complete") done();
    };
    const timer = setTimeout(done, timeout); // a page that never finishes loading is still worth reading
    chrome.tabs.onUpdated.addListener(onUpdated);
    go().catch(done);
  });
}

function waitForLoad(tabId, timeout) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (id, info) => id === tabId && info.status === "complete" && done();
    const timer = setTimeout(done, timeout);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then((t) => t.status === "complete" && done()).catch(done);
  });
}

// Runs in the page's main world: frameworks and libraries the page exposes on window, with versions.
function readPageTech() {
  const tech = [];
  const add = (name, category, version, evidence) => tech.push({ name, category, version: version ? String(version).slice(0, 20) : "", evidence });
  const w = window;
  try {
    if (w.next) add("Next.js", "Framework", w.next.version, w.next.router?.state ? "pages router" : "window.next");
    if (w.__NUXT__ || w.$nuxt || w.useNuxtApp) add("Nuxt", "Framework", w.$nuxt?.$root?.constructor?.version, "window.__NUXT__");
    if (w.__remixContext || w.__remixManifest) add("Remix / React Router", "Framework", "", "window.__remixContext");
    if (w.Shopify) add("Shopify", "Commerce", "", `theme ${w.Shopify.theme?.name || ""}`.trim());
    if (w.Webflow) add("Webflow", "Site builder", "", "window.Webflow");
    if (w.wp || w.wpApiSettings) add("WordPress", "CMS", "", "window.wp");
    if (w.React?.version) add("React", "UI library", w.React.version, "window.React");
    else if (w.__REACT_DEVTOOLS_GLOBAL_HOOK__?.renderers?.size) {
      const r = [...w.__REACT_DEVTOOLS_GLOBAL_HOOK__.renderers.values()][0];
      add("React", "UI library", r?.version, "React renderer");
    } else if ([...document.querySelectorAll("body *")].slice(0, 300).some((e) => Object.keys(e).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps")))) add("React", "UI library", "", "React fiber on DOM");
    if (w.Vue?.version) add("Vue", "UI library", w.Vue.version, "window.Vue");
    else if (document.querySelector("[data-v-app]")?.__vue_app__) add("Vue", "UI library", document.querySelector("[data-v-app]").__vue_app__.version, "__vue_app__");
    if (w.Alpine) add("Alpine.js", "UI library", w.Alpine.version, "window.Alpine");
    if (w.jQuery?.fn?.jquery) add("jQuery", "Library", w.jQuery.fn.jquery, "window.jQuery");
    if (w.htmx) add("htmx", "Library", w.htmx.version, "window.htmx");
    if (w.Stimulus || w.Turbo) add("Hotwire", "Library", "", "Turbo/Stimulus");
    if (w.gsap) add("GSAP", "Motion", w.gsap.version, "window.gsap");
    if (w.ScrollTrigger) add("GSAP ScrollTrigger", "Motion", "", "window.ScrollTrigger");
    if (w.lenis || w.Lenis) add("Lenis", "Motion", w.Lenis?.version || w.lenis?.version, "window.lenis");
    if (w.anime) add("anime.js", "Motion", w.anime.version, "window.anime");
    if (w.lottie || w.bodymovin) add("Lottie", "Motion", (w.lottie || w.bodymovin).version, "window.lottie");
    if (w.__THREE__ || w.THREE) add("three.js", "3D", w.__THREE__ || w.THREE?.REVISION, "three.js revision");
    if (w.PIXI) add("PixiJS", "2D/WebGL", w.PIXI.VERSION, "window.PIXI");
    if (w.Swiper) add("Swiper", "UI library", "", "window.Swiper");
    if (w.Splide) add("Splide", "UI library", "", "window.Splide");
    if (w.Barba || w.barba) add("Barba.js", "Motion", "", "page transitions");
    if (w.Framer || w.__framer_importFromPackage) add("Framer", "Site builder", "", "Framer runtime");
    if (w.Sentry) add("Sentry", "Monitoring", w.Sentry.SDK_VERSION, "window.Sentry");
    if (w.posthog) add("PostHog", "Analytics", "", "window.posthog");
    if (w.gtag || w.dataLayer) add("Google Analytics / GTM", "Analytics", "", "dataLayer");
    if (w.analytics?.track) add("Segment", "Analytics", "", "window.analytics");
    if (w.Intercom) add("Intercom", "Support", "", "window.Intercom");
    if (w.Stripe) add("Stripe", "Payments", "", "window.Stripe");
    if (w.va || w.vaq) add("Vercel Analytics", "Analytics", "", "window.va");
  } catch {}
  return { tech };
}

// Runs in the page's main world. Must be self-contained and return plain data.
function readPageMotion() {
  const out = { libs: [], tweens: [], triggers: [], framer: [], gsapBundled: [], attrs: [], entrance: [] };
  const w = window;
  const de = document.documentElement;
  const q = (s) => {
    try {
      return !!document.querySelector(s);
    } catch {
      return false;
    }
  };
  const g = w.gsap || w.TweenMax?.gsap;
  const ST = w.ScrollTrigger || g?.core?.globals?.()?.ScrollTrigger;
  if (g) out.libs.push(`GSAP ${g.version || ""}`.trim());
  if (ST) out.libs.push("GSAP ScrollTrigger");
  if (w.SplitText || q("[data-split], .split-line, .split-word, .split-char")) out.libs.push("split text (SplitText or similar)");
  if (w.Lenis || w.lenis || de.classList.contains("lenis")) out.libs.push("Lenis smooth scroll");
  if (w.LocomotiveScroll || de.classList.contains("has-scroll-smooth")) out.libs.push("Locomotive Scroll");
  if (q("[data-framer-appear-id], [data-framer-name], [data-projection-id]")) out.libs.push("Framer Motion / Motion");
  if (w.Motion) out.libs.push("Motion (motion.dev)");
  if (w.anime) out.libs.push("anime.js");
  if (w.AOS || q("[data-aos]")) out.libs.push("AOS (animate on scroll)");
  if (w.Swiper || q(".swiper")) out.libs.push("Swiper carousel");
  if (w.Splide || q(".splide")) out.libs.push("Splide carousel");
  if (w.lottie || w.bodymovin || q("lottie-player, dotlottie-player, dotlottie-wc")) out.libs.push("Lottie");
  if (w.rive || q("canvas[data-rive], rive-canvas")) out.libs.push("Rive");
  if (w.THREE) out.libs.push("three.js");
  if (q("[data-w-id]") && w.Webflow) out.libs.push("Webflow Interactions");

  const CONTROL = new Set(["duration", "ease", "delay", "stagger", "repeat", "repeatDelay", "yoyo", "yoyoEase", "scrollTrigger", "overwrite", "immediateRender", "paused", "id", "data", "runBackwards", "startAt", "lazy", "inherit", "callbackScope", "reversed", "keyframes", "defaults", "smoothChildTiming", "autoRemoveChildren"]);
  const plain = (v) => {
    const o = {};
    for (const [k, x] of Object.entries(v || {})) {
      if (CONTROL.has(k) || /^on[A-Z]/.test(k)) continue;
      if (typeof x === "number" || typeof x === "string" || typeof x === "boolean") o[k] = x;
      else if (Array.isArray(x) && x.every((y) => typeof y === "number" || typeof y === "string")) o[k] = x;
      else if (x && typeof x === "object" && k === "css") Object.assign(o, plain(x));
    }
    return o;
  };
  const easeName = (e) => (typeof e === "string" ? e : e ? "custom" : undefined);
  const trigDesc = (st) => {
    if (!st) return null;
    const v = st.vars || {};
    const str = (x) => (typeof x === "function" ? "function" : x == null ? undefined : String(x));
    return {
      start: str(v.start) ?? "top bottom",
      end: str(v.end) ?? "bottom top",
      scrub: v.scrub ?? false,
      pin: !!v.pin,
      toggleActions: v.toggleActions && !/^play( none)*$/.test(v.toggleActions) ? v.toggleActions : undefined,
      toggleClass: typeof v.toggleClass === "string" ? v.toggleClass : v.toggleClass?.className,
      snap: v.snap ? true : undefined,
    };
  };
  const mark = (el, attr, id) => el.setAttribute(attr, ((el.getAttribute(attr) || "") + " " + id).trim());
  const tlIds = new Map();
  const seen = new Set();
  let seq = 0;
  const describe = (t) => {
    if (seen.has(t) || out.tweens.length >= 300) return;
    seen.add(t);
    if (!t.targets) {
      if (!tlIds.has(t)) tlIds.set(t, `tl${tlIds.size + 1}`);
      // A finished timeline has left the global timeline; its own children are still there.
      t.getChildren?.(true, true, false).forEach(describe);
      return;
    }
    {
      const targets = t.targets().filter((x) => x instanceof Element);
      if (!targets.length) return;
      const id = `tw${++seq}`;
      targets.forEach((el) => mark(el, "data-kz-tw", id));
      const v = t.vars || {};
      const parent = t.parent && t.parent !== g.globalTimeline ? t.parent : null;
      if (parent && !tlIds.has(parent)) tlIds.set(parent, `tl${tlIds.size + 1}`);
      const st = t.scrollTrigger || parent?.scrollTrigger;
      out.tweens.push({
        id,
        kind: v.runBackwards ? "from" : v.startAt ? "fromTo" : "to",
        from: v.startAt ? plain(v.startAt) : undefined,
        props: plain(v),
        // t.duration() of a staggered tween includes the stagger; vars.duration is each target's.
        duration: typeof v.duration === "number" ? v.duration : Math.round(t.duration() * 1000) / 1000,
        delay: Math.round((t.delay?.() || 0) * 1000) / 1000,
        ease: easeName(v.ease) ?? easeName(parent?.vars?.defaults?.ease),
        stagger: typeof v.stagger === "number" ? v.stagger : v.stagger && typeof v.stagger === "object" ? plain(v.stagger) : undefined,
        repeat: v.repeat || undefined,
        yoyo: v.yoyo || undefined,
        timeline: parent ? tlIds.get(parent) : undefined,
        at: parent ? Math.round(t.startTime() * 1000) / 1000 : undefined,
        scroll: trigDesc(st),
        count: targets.length,
      });
    }
  };
  if (g?.globalTimeline?.getChildren) g.globalTimeline.getChildren(true, true, true).forEach(describe);
  if (ST?.getAll) {
    let n = 0;
    for (const st of ST.getAll()) {
      // Scroll-triggered tweens that already played are gone from the global timeline; reach them here.
      if (st.animation) {
        describe(st.animation);
        continue;
      }
      if (n >= 60) continue;
      const el = st.trigger || st.pin;
      if (!(el instanceof Element)) continue;
      const id = `st${++n}`;
      mark(el, "data-kz-st", id);
      out.triggers.push({ id, ...trigDesc(st) });
    }
  }

  // Extract React / Framer Motion / Motion props directly from React fibers, bundled GSAP (_gsap cache),
  // and declarative scroll libraries (AOS, Locomotive, ScrollSmoother) so bundled apps aren't invisible.
  const FM_KEYS = ["initial", "animate", "whileInView", "whileHover", "whileTap", "whileFocus", "exit", "transition", "viewport", "layout"];
  const cleanMotionVal = (v, depth = 0) => {
    if (depth > 3 || v == null) return undefined;
    if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : undefined;
    if (typeof v === "string") return v.length <= 120 ? v : undefined;
    if (typeof v === "boolean") return v;
    if (Array.isArray(v)) {
      const arr = v.slice(0, 12).map((x) => cleanMotionVal(x, depth + 1)).filter((x) => x !== undefined);
      return arr.length ? arr : undefined;
    }
    if (typeof v === "object") {
      if (v instanceof Element || v.$$typeof || typeof v.get === "function") return undefined;
      const o = {};
      let count = 0;
      for (const [k, val] of Object.entries(v)) {
        if (count >= 16 || k.startsWith("_") || /^on[A-Z]/.test(k)) continue;
        const cv = cleanMotionVal(val, depth + 1);
        if (cv !== undefined) {
          o[k] = cv;
          count++;
        }
      }
      return count ? o : undefined;
    }
    return undefined;
  };
  let fmSeq = 0, gbSeq = 0, atSeq = 0;
  let foundFramer = false, foundGsapBundled = false;
  const allEls = document.body ? [...document.body.querySelectorAll("*")].slice(0, 2500) : [];
  for (const el of allEls) {
    // 1. React / Framer Motion fiber props on this exact element (stop walking as soon as we hit another host element).
    if (out.framer.length < 120) {
      const fKey = Object.keys(el).find((k) => k.startsWith("__reactFiber") || k.startsWith("__reactInternalInstance"));
      if (fKey) {
        let cur = el[fKey];
        let foundProps = null;
        for (let step = 0; cur && step < 6; step++, cur = cur.return) {
          if (step > 0 && cur.stateNode instanceof Element && cur.stateNode !== el) break;
          const mp = cur.memoizedProps;
          if (!mp || typeof mp !== "object") continue;
          const hasMotion = FM_KEYS.some((k) => mp[k] !== undefined && k !== "layout") || (mp.layout !== undefined && mp.transition !== undefined);
          const styleMvs = {};
          if (mp.style && typeof mp.style === "object") {
            for (const [sk, sv] of Object.entries(mp.style)) {
              if (sv && typeof sv === "object" && typeof sv.get === "function") {
                const curVal = cleanMotionVal(sv.get());
                styleMvs[sk] = curVal !== undefined ? `MotionValue(${curVal})` : "MotionValue";
              }
            }
          }
          const hasMvs = Object.keys(styleMvs).length > 0;
          if (!hasMotion && !hasMvs) continue;
          const variants = mp.variants && typeof mp.variants === "object" ? mp.variants : null;
          const extracted = {};
          for (const k of FM_KEYS) {
            let val = mp[k];
            if (val === undefined) continue;
            if (typeof val === "string" && variants && variants[val] && typeof variants[val] === "object") val = variants[val];
            const cleaned = cleanMotionVal(val);
            if (cleaned !== undefined) extracted[k] = cleaned;
          }
          if (hasMvs) {
            extracted.motionValues = styleMvs;
            el.setAttribute("data-kz-mv", "1");
          }
          if (Object.keys(extracted).length) {
            foundProps = extracted;
            break;
          }
        }
        if (foundProps) {
          const id = `fm${++fmSeq}`;
          mark(el, "data-kz-fm", id);
          out.framer.push({ id, props: foundProps });
          foundFramer = true;
        }
      }
    }
    // 2. Bundled GSAP (when window.gsap is not global, GSAP still attaches el._gsap cache to animated elements).
    if (!g && el._gsap && typeof el._gsap === "object" && out.gsapBundled.length < 80) {
      const c = el._gsap;
      const cache = {};
      for (const k of ["x", "y", "z", "xPercent", "yPercent", "scaleX", "scaleY", "rotation", "rotationX", "rotationY", "skewX", "skewY", "transformOrigin"]) {
        const val = c[k];
        if (val === undefined || val === "" || val === "0px" || val === 0 || (k.startsWith("scale") && (val === 1 || val === "1")) || (k === "transformOrigin" && val === "50% 50%")) continue;
        if (typeof val === "number" || typeof val === "string") cache[k] = val;
      }
      if (Object.keys(cache).length) {
        const id = `gb${++gbSeq}`;
        mark(el, "data-kz-gb", id);
        out.gsapBundled.push({ id, cache });
        foundGsapBundled = true;
      }
    }
    // 3. Declarative scroll / parallax attributes (AOS, Locomotive Scroll, GSAP ScrollSmoother, Sal).
    if (out.attrs.length < 80) {
      const notes = [];
      const aos = el.getAttribute("data-aos");
      if (aos) {
        const bits = [`AOS "${aos}"`];
        for (const a of ["duration", "delay", "easing", "offset", "once"]) {
          const v = el.getAttribute(`data-aos-${a}`);
          if (v) bits.push(`${a} ${v}`);
        }
        notes.push(bits.join(", "));
      }
      const speed = el.getAttribute("data-scroll-speed") || el.getAttribute("data-speed") || el.getAttribute("data-parallax");
      if (speed) notes.push(`scroll parallax speed ${speed}${el.getAttribute("data-lag") ? `, lag ${el.getAttribute("data-lag")}` : ""}`);
      else if (el.getAttribute("data-lag")) notes.push(`scroll smooth lag ${el.getAttribute("data-lag")}`);
      const sal = el.getAttribute("data-sal");
      if (sal) notes.push(`Sal scroll reveal "${sal}"${el.getAttribute("data-sal-duration") ? `, ${el.getAttribute("data-sal-duration")}ms` : ""}`);
      if (notes.length) {
        const id = `at${++atSeq}`;
        mark(el, "data-kz-at", id);
        out.attrs.push({ id, note: notes.join("; ") });
      }
    }
  }
  if (foundFramer && !out.libs.some((l) => /Framer Motion/i.test(l))) out.libs.push("Framer Motion / Motion");
  if (foundGsapBundled && !out.libs.some((l) => /^GSAP/i.test(l))) out.libs.push("GSAP (bundled)");

  // 4. Page-load entrance animations recorded from t = 0 by scene-hook.js (before capture ran).
  if (Array.isArray(w.__kzEntrance) && w.__kzEntrance.length) {
    let enSeq = 0;
    const seenEn = new Set();
    for (const rec of w.__kzEntrance) {
      if (out.entrance.length >= 60) break;
      const el = rec?.el;
      if (!(el instanceof Element) || !el.isConnected) continue;
      const sig = `${rec.kind}|${rec.name || rec.property || ""}|${JSON.stringify(rec.keyframes || "")}`;
      // Deduplicate repeated events on the exact same element.
      const elKey = el;
      const prev = seenEn.has(elKey) ? null : elKey;
      void prev;
      if (seenEn.has(`${enSeq}:${sig}`)) continue;
      const id = `en${++enSeq}`;
      mark(el, "data-kz-en", id);
      out.entrance.push({
        id,
        kind: rec.kind,
        at: rec.at,
        ...(rec.keyframes ? { keyframes: rec.keyframes, timing: rec.timing } : {}),
        ...(rec.name ? { name: rec.name, animation: rec.animation } : {}),
        ...(rec.property ? { property: rec.property, transition: rec.transition, value: rec.value } : {}),
      });
    }
  }
  return out;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  handler(msg, sender)
    .then(sendResponse)
    .catch((err) => sendResponse({ error: String(err?.message || err) }));
  return true;
});

// Runs in the page's main world. Only development builds say where an element comes from, and only local pages are asked.
// React 19 keeps the call stack of each element, React 18 a file and line, Vue, Svelte and Astro a file.
async function readBlockSource() {
  const el = document.querySelector("[data-kz-target]");
  const local = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.(localhost|local|test))$/.test(location.hostname);
  if (!el || !local) return null;
  const clean = (f) => decodeURIComponent(String(f)).replace(/[?#].*$/, "").replace(/^(webpack|turbopack|file|rsc|about):\/\/(\/?(_N_E|React|\[project\]))?\/?(?=\/|\.|\w)/, "").replace(/^\/?\(.*?\)\//, "").replace(/^\.\//, "");
  const ours = (f) => f && !/node_modules|\/dist\/compiled|^<|^node:|react-stack|\/@/.test(f);
  // The dev server's folder is not needed: src/app/page.tsx is enough, and shorter.
  const short = (f) => /^(src|app|pages|components|lib)\//.test(clean(f)) ? clean(f) : clean(f).replace(/^.*?\/((?:apps|packages)\/[^/]+\/(?:src|app|pages|components|lib)\/|(?:src|app|pages|components)\/)/, "$1");
  for (let n = el; n; n = n.parentElement) {
    const astro = n.getAttribute("data-astro-source-file");
    if (astro) return { file: short(astro), line: parseInt(n.getAttribute("data-astro-source-loc")) || 0, component: "", framework: "Astro" };
    const svelte = n.__svelte_meta?.loc;
    if (svelte?.file) return { file: short(svelte.file), line: svelte.line, component: "", framework: "Svelte" };
    const vue = n.__vueParentComponent?.type;
    if (vue?.__file) return { file: short(vue.__file), line: 0, component: vue.__name || vue.name || "", framework: "Vue" };
    if (Object.keys(n).some((k) => k.startsWith("__reactFiber"))) break;
  }
  const key = Object.keys(el).find((k) => k.startsWith("__reactFiber"));
  if (!key) return null;

  // ---------- React ----------
  const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const maps = new Map();
  const mapOf = (url) => {
    if (!maps.has(url))
      maps.set(url, (async () => {
        if (new URL(url, location.href).origin !== location.origin) return null;
        const at = (await (await fetch(url)).text()).match(/\/\/[#@] sourceMappingURL=(\S+)\s*$/)?.[1];
        return at ? (await fetch(new URL(at, new URL(url, location.href)))).json() : null;
      })().catch(() => null));
    return maps.get(url);
  };
  /** The original place of a line and column (both from 1) in a source map. */
  const lookup = (map, line, column) => {
    let [row, col] = [line - 1, column - 1];
    if (map.sections) {
      const s = map.sections.findLast((x) => x.offset.line < row || (x.offset.line === row && x.offset.column <= col));
      if (!s?.map) return null;
      if (s.offset.line === row) col -= s.offset.column;
      row -= s.offset.line;
      map = s.map;
    }
    const rows = map.mappings.split(";");
    let [src, from, best] = [0, 0, null];
    for (let r = 0; r <= row && r < rows.length; r++) {
      let at = 0;
      for (const seg of rows[r].split(",")) {
        const v = [];
        let [n, shift] = [0, 0];
        for (const ch of seg) {
          const d = digits.indexOf(ch);
          n += (d & 31) << shift;
          if (d & 32) shift += 5;
          else v.push(n & 1 ? -(n >> 1) : n >> 1), ([n, shift] = [0, 0]);
        }
        if (!v.length) continue;
        at += v[0];
        if (v.length < 4) continue;
        src += v[1];
        from += v[2];
        if (r === row && (at <= col || !best)) best = { file: `${map.sourceRoot || ""}${map.sources[src]}`, line: from + 1 };
      }
    }
    return best;
  };
  const frames = (error) =>
    String(error?.stack || error || "").split("\n").map((l) => /^\s*at (?:async )?(?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(l)).filter(Boolean).map(([, name = "", url, line, column]) => ({ name: name.replace(/^Object\./, ""), url, line: +line, column: +column })).filter((f) => !/react_stack_bottom_frame|fakeJSXCallSite|jsxDEV|createElement|<anonymous>/.test(`${f.name} ${f.url}`));
  const resolve = async (f) => {
    if (!f) return null;
    if (/^(about|rsc|file):/.test(f.url)) {
      // A server component. Next.js itself turns this into the file, the way its error overlay does.
      const res = await fetch("/__nextjs_original-stack-frames", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ frames: [{ file: f.url, methodName: f.name, arguments: [], line1: f.line, column1: f.column, lineNumber: f.line, column: f.column }], isServer: true, isEdgeServer: false, isAppDirectory: true }) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const at = res?.[0]?.value?.originalStackFrame;
      return at?.file && ours(at.file) ? { file: short(at.file), line: at.line1 ?? at.lineNumber ?? 0 } : null;
    }
    const map = await mapOf(f.url);
    const at = map && lookup(map, f.line, f.column);
    // Vite serves each file under its own name, so the address already says which one it is.
    const own = !/\/_next\/|\/chunks?\//.test(f.url) && /\.[jt]sx?(\?|$)/.test(f.url);
    const file = own ? new URL(f.url, location.href).pathname.replace(/^\/(@fs\/)?/, "") : at?.file;
    return ours(file) ? { file: short(file), line: at?.line || 0 } : null;
  };
  const nameOf = (o) => o?.name || o?.type?.displayName || o?.type?.name || o?.type?.render?.name || "";
  const place = async (o) => {
    const s = o?._debugSource;
    if (s?.fileName) return { file: short(s.fileName), line: s.lineNumber };
    for (const f of frames(o?._debugStack || o?.debugStack).slice(0, 3)) {
      const at = await resolve(f).catch(() => null);
      if (at) return at;
    }
    return null;
  };
  // The first owner whose file is yours: a button from a package is written there, but used in your file.
  let owner = el[key];
  for (let depth = 0; owner && depth < 12; depth++, owner = owner._debugOwner || owner.owner) {
    const at = await place(owner);
    if (!at) continue;
    const by = owner._debugOwner || owner.owner;
    const used = await place(by);
    return { ...at, component: nameOf(by), usedIn: used && used.file !== at.file ? `${used.file}${used.line ? `:${used.line}` : ""}` : "", framework: "React" };
  }
  return { file: "", line: 0, component: nameOf(el[key]._debugOwner), framework: "React" };
}
