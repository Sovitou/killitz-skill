// Drives the Chrome that is already on this computer, over a private pipe. Nothing to install and no open port.
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

function findChrome() {
  const { CHROME_PATH, PROGRAMFILES = "", LOCALAPPDATA = "" } = process.env;
  const x86 = process.env["PROGRAMFILES(X86)"] ?? "";
  const mac = ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"].flatMap((n) => ["/Applications", path.join(homedir(), "Applications")].map((d) => `${d}/${n}.app/Contents/MacOS/${n}`));
  const windows = [PROGRAMFILES, x86, LOCALAPPDATA].filter(Boolean).flatMap((d) => ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe", "BraveSoftware/Brave-Browser/Application/brave.exe"].map((f) => path.join(d, f)));
  const linux = (process.env.PATH ?? "").split(path.delimiter).flatMap((d) => ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"].map((f) => path.join(d, f)));
  const list = CHROME_PATH ? [CHROME_PATH] : { darwin: mac, win32: windows }[process.platform] ?? linux;
  const found = list.find((f) => existsSync(f));
  if (!found) throw new Error(CHROME_PATH ? `CHROME_PATH points to a file that isn't there: ${CHROME_PATH}` : "Chrome wasn't found. Install Google Chrome, or set CHROME_PATH to a Chrome, Edge, Brave or Chromium program.");
  return found;
}

export async function launch({ show = false } = {}) {
  const profile = await mkdtemp(path.join(tmpdir(), "killitz-"));
  const args = ["--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--mute-audio", "--hide-scrollbars", "--force-color-profile=srgb", "--enable-unsafe-swiftshader", ...(show ? [] : ["--headless=new"]), "about:blank"];
  const child = spawn(findChrome(), args, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  // Ctrl+C, or an agent that stops the command: take Chrome down too.
  const stop = () => {
    child.kill("SIGKILL");
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {}
    process.exit(130);
  };
  for (const s of ["SIGINT", "SIGTERM"]) process.once(s, stop);
  const waiting = new Map();
  const listeners = new Set();
  let id = 0;
  let gone = null;
  const fail = (why) => {
    gone ??= new Error(why);
    for (const { no } of waiting.values()) no(gone);
    waiting.clear();
  };
  child.on("error", (e) => fail(`Chrome didn't start: ${e.message}`));
  child.on("exit", () => fail("Chrome closed."));
  child.stdio[3].on("error", () => fail("Chrome closed."));

  // Messages are JSON, each ended by a zero byte. Pictures make them large, so the pieces are joined once.
  let pieces = [];
  child.stdio[4].on("data", (chunk) => {
    for (let at; (at = chunk.indexOf(0)) >= 0; chunk = chunk.subarray(at + 1)) {
      const msg = JSON.parse(Buffer.concat([...pieces, chunk.subarray(0, at)]).toString());
      pieces = [];
      const call = waiting.get(msg.id);
      if (call) {
        waiting.delete(msg.id);
        if (msg.error) call.no(new Error(msg.error.message));
        else call.ok(msg.result);
      } else for (const f of listeners) f(msg);
    }
    if (chunk.length) pieces.push(chunk);
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((ok, no) => {
      if (gone) return no(gone);
      waiting.set(++id, { ok, no });
      child.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });

  // Font servers send each browser the files that suit it, so what is fetched outside a page says it is this Chrome too.
  const userAgent = (await send("Browser.getVersion")).userAgent.replace("Headless", "");
  return {
    userAgent,
    /** A new tab with its own size. `scheme` is what the page is told the visitor prefers. */
    async open({ width, height, scheme = "light" }) {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const call = (method, params) => send(method, params, sessionId);
      const on = (method, f) => {
        const l = (m) => m.sessionId === sessionId && m.method === method && f(m.params);
        listeners.add(l);
        return () => listeners.delete(l);
      };
      await Promise.all([call("Emulation.setUserAgentOverride", { userAgent }), call("Page.enable"), call("Runtime.enable"), call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }), call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] }), call("Emulation.setFocusEmulationEnabled", { enabled: true })]);
      const evaluate = async (expression, contextId) => {
        const r = await call("Runtime.evaluate", { expression, contextId, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] ?? r.exceptionDetails.text);
        return r.result.value;
      };
      return {
        call,
        on,
        evaluate,
        /** Opens an address and waits until it has loaded and gone quiet, or for `limit` ms. */
        async goto(url, limit = 30_000) {
          let off;
          let timer;
          const loaded = new Promise((r) => (off = on("Page.loadEventFired", r)));
          try {
            const { errorText } = await call("Page.navigate", { url });
            if (errorText) throw new Error(`couldn't open ${url} (${errorText})`);
            await Promise.race([loaded, new Promise((r) => (timer = setTimeout(r, limit)))]);
          } finally {
            clearTimeout(timer);
            off();
          }
          await sleep(1200); // fonts, and pages that draw themselves
        },
        shot: async (clip) => (await call("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { x: 0, y: 0, scale: 1, ...clip }, captureBeyondViewport: true } : {}) })).data,
        close: () => send("Target.closeTarget", { targetId }).catch(() => {}),
      };
    },
    async close() {
      for (const s of ["SIGINT", "SIGTERM"]) process.off(s, stop);
      const closed = new Promise((r) => (child.exitCode === null && !gone ? child.once("exit", r) : r()));
      await Promise.race([send("Browser.close").catch(() => {}), sleep(2000)]);
      await Promise.race([closed, sleep(3000)]);
      child.kill();
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    },
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
