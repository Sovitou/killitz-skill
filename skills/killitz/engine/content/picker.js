// Killitz on-page UI: a floating toolbar (like Agentation's), numbered markers on picked
// elements, a note popover next to each, and copy actions. Styled after shadcn/ui.
(() => {
  if (window.__killitz) return;
  window.__killitz = true;

  const ask = (msg) => chrome.runtime.sendMessage(msg);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Two drawn frames. A covered window draws none, so a capture there goes on after a moment instead of waiting for ever.
  const frames = () => Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), sleep(500)]);
  // Chrome reads these files from disk each time but keeps the old background worker and manifest until the extension is reloaded.
  const VERSION = "0.10.0"; // same as manifest.json
  const outdated = () => chrome.runtime.getManifest().version !== VERSION;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const ANN = window.KZAnnotations;
  const MEDIA = window.KZMedia;

  const ICONS = {
    // The media tools: Lucide's shapes, box, rotate-3d, pen-tool, clapperboard and activity (ISC licence).
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    apply: '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><path d="M3 15.5h5M3 20h5M13 21l8-8M21 18v-5h-5"/>',
    wand: '<path d="m4 20 11-11M14 4v3M19 9h3M17.5 5.5 19 4M20 14v2M9 3v1"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9 5 3-5 3z"/>',
    sliders: '<path d="M10 5H3M12 19H3M14 3v4M16 17v4M21 12h-9M21 19h-5M21 5h-7M8 10v4M8 12H3"/>',
    "2d": '<path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/>',
    "3d": '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16zM3.3 7l8.7 5 8.7-5M12 22V12"/>',
    "4d": '<path d="m15.194 13.707 3.814 1.86-1.86 3.814M16.472 7.528A5 10 0 1 0 13 21.798M21.798 11A10 5 0 1 0 19 15.57"/>',
    "illustration": '<path d="m18 13-.654-4.736a4 4 0 0 0-2.756-3.266l-9.163-2.9a2 2 0 0 0-2.017.493l-.82.819a2 2 0 0 0-.492 2.017l2.9 9.163a4 4 0 0 0 3.266 2.756L13 18"/><path d="M18.648 12.352a1.205 1.205 0 0 1 1.704 0l1.296 1.296a1.205 1.205 0 0 1 0 1.704l-6.296 6.296a1.205 1.205 0 0 1-1.704 0l-1.296-1.296a1.205 1.205 0 0 1 0-1.704zM3 3l6.586 6.586"/><circle cx="11" cy="11" r="2"/>',
    "animation": '<path d="m12.296 3.464 3.02 3.956M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3zM3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM6.18 5.276l3.1 3.899"/>',
    "motion": '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
    text: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
    note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5"/>',
    pick: '<path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="4"/>',
    scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/>',
    site: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    send: '<path d="M7 7h10v10M7 17 17 7"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    up: '<path d="m18 15-6-6-6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    logo: '<svg viewBox="220 220 760 760" width="24" height="24" fill="currentColor" stroke="none"><path d="M575 255H625V425C625 508.7 691.3 575 775 575H965V625H775C691.3 625 625 691.3 625 775V945H575V705C575 637 563 625 495 625H235V575H425C508.7 575 575 508.7 575 425ZM575 351.9A250 250 0 0 0 363.6 539H417.6A198 198 0 0 1 575 404.4ZM357.3 625A250 250 0 0 0 539 840.9V786.3A198 198 0 0 1 409.6 625ZM625 849.3A250 250 0 0 0 822.5 725L777.5 699A198 198 0 0 1 625 797.1ZM661 356.1A250 250 0 0 1 822.5 475L777.5 501A198 198 0 0 0 661 409.8Z"/></svg>', // `small` in src/lib/brand-mark.json
    download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
    play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 8 10 8a13.2 13.2 0 0 1-1.67 2.68M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.39-1.61M14.12 14.12a3 3 0 1 1-4.24-4.24M2 2l20 20"/>',
    review: '<path d="M21 10.5V6a2 2 0 0 0-2-2h-2M7 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h7"/><rect x="7" y="2" width="10" height="5" rx="1.5"/><path d="m14.5 18 2.2 2.2L22 15M7 12h6M7 16h3"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.2 9a3 3 0 0 1 5.8 1c0 2-3 2.6-3 4M12 17.5h.01"/>',
    settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    type: '<path d="m3 18 5-13 5 13M4.8 13.5h6.4"/><circle cx="17.5" cy="14.5" r="3.5"/><path d="M21 11v7"/>',
    palette: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c.93 0 1.5-.75 1.5-1.5 0-.39-.15-.74-.39-1.01-.24-.27-.38-.62-.38-.99a1.5 1.5 0 0 1 1.5-1.5H16a6 6 0 0 0 6-6c0-5-4.5-9-10-9z"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/>',
    braces: '<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  };
  const icon = (n) =>
    `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
  const kbd = (k) => `<kbd>${k}</kbd>`;

  // ---------- shadow-DOM UI so the page's CSS can't touch it ----------
  const host = document.createElement("div");
  host.id = "killitz-host";
  host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
<style>
:host{all:initial}
*{box-sizing:border-box;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
[hidden]{display:none!important}
.ui{--background:#fff;--foreground:#160d2b;--muted:#f3f0fa;--muted-foreground:#665e78;--border:#e4deef;--primary:#1c1430;--primary-foreground:#fafafa;--accent:#6d5dfc;--ring:#a79fc0;--cta:#6a3df5;--warn:#a16207;--warn-bg:rgba(234,179,8,.12);--danger:#dc2626;--ok:#16a34a;--shadow:0 12px 40px rgba(0,0,0,.16),0 2px 6px rgba(0,0,0,.06);--ease:cubic-bezier(.22,1,.36,1);--r-sm:6px;--r-md:8px;--r-lg:12px;--h-sm:28px;--h-md:32px;--fs-xs:11px;--fs-sm:12px;--fs-md:13px}
@media (prefers-color-scheme:dark){.ui{--background:#121017;--foreground:#f6f4fb;--muted:#25212e;--muted-foreground:#aaa4b8;--border:#322d3e;--primary:#fafafa;--primary-foreground:#171717;--ring:#6a5f86;--warn:#facc15;--warn-bg:rgba(234,179,8,.14);--danger:#f87171;--ok:#4ade80;--shadow:0 12px 40px rgba(0,0,0,.5),0 0 0 1px rgba(255,255,255,.04)}}
button{font:inherit;color:inherit}

/* picking */
.box{position:fixed;pointer-events:none;border:2px solid var(--accent);background:color-mix(in oklch,var(--accent),transparent 92%);border-radius:4px;display:none}
.box{transition:left .09s var(--ease),top .09s var(--ease),width .09s var(--ease),height .09s var(--ease)}
.box.busy{border-style:dashed;animation:pulse 1s ease-in-out infinite}
@keyframes pulse{50%{background:color-mix(in oklch,var(--accent),transparent 82%)}}
.label{position:fixed;pointer-events:none;display:none;background:var(--accent);color:#fff;font:500 11px/1 ui-monospace,Menlo,monospace;padding:4px 6px;border-radius:4px;white-space:nowrap;max-width:60vw;overflow:hidden;text-overflow:ellipsis}
.drag{position:fixed;pointer-events:none;border:1.5px dashed var(--accent);background:color-mix(in oklch,var(--accent),transparent 94%);display:none}
.hint{position:fixed;left:50%;top:16px;transform:translateX(-50%);background:var(--primary);color:var(--primary-foreground);font-size:12px;padding:7px 12px;border-radius:999px;pointer-events:none;box-shadow:0 4px 16px rgba(0,0,0,.2);white-space:nowrap;opacity:0;transition:opacity .25s var(--ease)}
.hint.on{opacity:1}
.hint .btn{margin:-4px -7px -4px 8px;pointer-events:auto}
.cand{position:fixed;pointer-events:none;border:1.5px dashed var(--accent);border-radius:4px;background:color-mix(in oklch,var(--accent),transparent 95%)}
.hint kbd{background:color-mix(in oklch,var(--primary-foreground),transparent 82%);color:inherit;border:0}

/* markers */
.layer.off{display:none}
.outline{position:fixed;pointer-events:none;border:1.5px solid color-mix(in oklch,var(--accent),transparent 50%);border-radius:4px;transition:background-color .15s,border-color .15s}
.outline.hot{border:2px solid var(--accent);background:color-mix(in oklch,var(--accent),transparent 90%)}
.marker{position:fixed;pointer-events:auto;cursor:pointer;border:0;padding:0;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:999px;background:var(--accent);color:#fff;font:600 11px/24px ui-sans-serif,system-ui;text-align:center;font-variant-numeric:tabular-nums;box-shadow:0 0 0 2px #fff,0 2px 8px rgba(0,0,0,.25);transition:transform .15s var(--ease)}
.marker:hover,.marker.on{transform:scale(1.12)}
.marker.has-note::after{content:"";position:absolute;right:-2px;top:-2px;width:8px;height:8px;border-radius:999px;background:#fff;box-shadow:inset 0 0 0 2px var(--accent)}
/* status: a small sign on the pin, so it never relies on colour alone */
.marker[data-status]:not([data-status=pending])::before{position:absolute;left:-5px;bottom:-5px;width:14px;height:14px;border-radius:999px;background:var(--background);color:var(--foreground);box-shadow:0 0 0 1px var(--border);font:700 9px/14px ui-sans-serif,system-ui}
.marker[data-status=acknowledged]::before{content:"…"}
.marker[data-status=resolved]::before{content:"✓"}
.marker[data-status=dismissed]::before{content:"×"}
.mo{position:fixed;pointer-events:none;border:2px dashed var(--accent);background:color-mix(in oklch,var(--accent),transparent 88%);border-radius:4px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.two label{display:flex;flex-direction:column;gap:4px;font-size:var(--fs-xs);color:var(--muted-foreground)}
.quote{margin:0;padding:2px 0 2px 8px;border-left:2px solid var(--accent);font-size:var(--fs-sm);color:var(--muted-foreground);max-height:54px;overflow:hidden;overflow-wrap:anywhere}
.guard{margin:0;padding:6px 8px;border-radius:var(--r-sm);background:var(--warn-bg);color:var(--warn);font-size:var(--fs-sm)}
.pst{flex:none;font-size:var(--fs-xs);color:var(--muted-foreground)}
.tip{position:fixed;max-width:280px;background:var(--primary);color:var(--primary-foreground);font-size:12px;line-height:1.4;padding:7px 9px;border-radius:8px;pointer-events:none;box-shadow:0 4px 16px rgba(0,0,0,.2);opacity:0;transition:opacity .12s}
.tip.on{opacity:1}
.tip b{font-weight:600;display:block}
.tip span{opacity:.75}

/* toolbar */
.toolbar{position:fixed;right:16px;bottom:16px;display:flex;align-items:center;gap:2px;padding:4px;pointer-events:auto;background:var(--background);color:var(--foreground);border:1px solid var(--border);border-radius:999px;box-shadow:var(--shadow);touch-action:none;user-select:none}
.logo{position:relative;width:36px;height:36px;flex:none;border:0;border-radius:999px;background:var(--cta);color:#fff;display:grid;place-items:center;cursor:grab}
.logo:active{cursor:grabbing}
.logo>svg{width:26px;height:26px}
.logo .badge{position:absolute;top:-5px;right:-5px;min-width:18px;height:18px;padding:0 4px;border-radius:999px;background:var(--accent);color:#fff;border:2px solid var(--background);font-size:10px;font-weight:600;line-height:14px;text-align:center;font-variant-numeric:tabular-nums}
.tools{display:flex;align-items:center;gap:2px;padding-left:2px}
.toolbar.collapsed .tools{display:none}
.ui{transition:opacity .2s var(--ease)}
.ui.leaving{opacity:0}
.toolbar{transition:transform .22s var(--ease)}
.ui.leaving .toolbar{transform:translateY(10px) scale(.96)}
.toolbar.morph .tools{display:flex;flex:1 1 0;min-width:0;overflow:clip}
.tb{position:relative;width:34px;height:34px;flex:none;border:0;border-radius:999px;background:transparent;display:grid;place-items:center;cursor:pointer;transition:background-color .15s,color .15s,transform .1s var(--ease)}
.tb.named{width:auto;display:flex;align-items:center;gap:6px;padding:0 11px 0 9px;font-size:var(--fs-sm);font-weight:500;white-space:nowrap}
@media (max-width:660px){.tb.named{width:34px;padding:0;justify-content:center}.tb.named .tl{display:none}}
@media (max-width:460px){.toolbar{right:8px}.tools{gap:0;padding-left:1px}.sep{display:none}.toolbar .tb{width:27px}.toolbar .tb.caret{width:24px;margin:0}}
.quick{display:flex;flex-wrap:wrap;gap:4px}
/* One violet fill for whatever is in use. It glides from button to button. */
.tools{position:relative}
.glide{position:absolute;top:50%;left:0;width:34px;height:34px;margin-top:-17px;border-radius:999px;background:var(--accent);opacity:0;pointer-events:none;transform:translateX(var(--x,0));transition:transform .26s var(--ease),width .26s var(--ease),opacity .16s}
.glide.on{opacity:1}
.glide.jump{transition:opacity .16s}
.tb:active:not(:disabled){transform:scale(.94)}
.tb:hover{background:var(--muted)}
.tb[aria-pressed=true],.tb[aria-expanded=true],.tb.on{background:transparent;color:#fff}
.tb[aria-expanded=true] .n,.tb.on .n{background:#fff;color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.toolbar.using .tb.main[aria-pressed=true]{background:var(--muted);color:var(--foreground)}
.tb:disabled{opacity:.4;cursor:default;background:transparent}
.tb.ok{color:var(--ok)}
.tb.caret{width:30px;margin-right:6px}
.tb.caret svg{width:18px;height:18px}
.tb .n{position:absolute;top:1px;right:-1px;min-width:16px;height:16px;padding:0 3px;border-radius:999px;background:var(--accent);color:#fff;font-size:10px;font-weight:600;line-height:16px;text-align:center;font-variant-numeric:tabular-nums}
.tb .n:empty{display:none}
.sep{width:1px;height:18px;background:var(--border);margin:0 3px;flex:none}
.tbtip{position:fixed;display:flex;align-items:center;gap:6px;white-space:nowrap;background:var(--primary);color:var(--primary-foreground);font-size:var(--fs-xs);font-weight:500;line-height:1;padding:5px 6px 5px 8px;border-radius:var(--r-sm);pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,.18);opacity:0;transform:translateY(var(--tip-dy,3px)) scale(.97);transition:opacity .12s var(--ease),transform .12s var(--ease)}
.tbtip.on{opacity:1;transform:none}
.tbtip.nokey{padding-right:8px}
.tbtip kbd{height:16px;min-width:16px;background:color-mix(in oklch,var(--primary-foreground),transparent 84%);border:0;color:inherit}

/* status + popovers */
.status{position:fixed;display:flex;align-items:center;gap:8px;max-width:min(360px,calc(100vw - 32px));padding:7px 12px;border-radius:999px;background:var(--background);color:var(--foreground);border:1px solid var(--border);box-shadow:var(--shadow);font-size:12px;pointer-events:none}
.status,.ui.looking .toolbar{z-index:1}
.status .btn{pointer-events:auto;margin:-3px -8px -3px 2px}
.spin{width:14px;height:14px;flex:none;border:2px solid currentColor;border-right-color:transparent;border-radius:999px;animation:s .7s linear infinite}
@keyframes s{to{transform:rotate(360deg)}}
.pop,.editor{position:fixed;pointer-events:auto;background:var(--background);color:var(--foreground);border:1px solid var(--border);border-radius:var(--r-lg);box-shadow:var(--shadow);font-size:var(--fs-md);line-height:1.45;opacity:0;transform:translateY(4px) scale(.98);transition:opacity .16s var(--ease),transform .16s var(--ease)}
.pop.on,.editor.on{opacity:1;transform:none}
.pop{transform-origin:var(--from,100%) 100%;transform:translateY(6px) scale(.96)}
.pop.below{transform-origin:var(--from,100%) 0}
.pop.swap .ph,.pop.swap .pbody,.pop.swap .dfoot,.pop.swap .selbar{animation:swap .2s var(--ease)}
@keyframes swap{from{opacity:0}}
/* design check */
.pop.review{width:min(368px,calc(100vw - 16px));max-height:min(84vh,680px);border-radius:16px}
.pop.review .ph{border:0;padding-bottom:4px}
.pop.review .pbody{padding:4px 10px 10px}
.rvsum{display:flex;align-items:center;gap:14px;padding:12px 14px;margin:2px 0 10px;border-radius:12px;background:var(--muted)}
.rvring{position:relative;flex:none;width:58px;height:58px;display:grid;place-items:center;font-size:17px;font-weight:600;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.rvring svg{position:absolute;inset:0;transform:rotate(-90deg)}
.rvring circle{fill:none;stroke-width:5;stroke:color-mix(in srgb,var(--foreground) 12%,transparent)}
.rvring circle+circle{stroke:var(--accent);stroke-linecap:round;stroke-dasharray:var(--p) 100;animation:ring .7s var(--ease)}
@keyframes ring{from{stroke-dasharray:0 100}}
.rvsum p{margin:0;font-size:var(--fs-sm);color:var(--muted-foreground);line-height:1.45}
.rvsum b{display:block;font-size:14px;color:var(--foreground);letter-spacing:-.01em}
.rvsum .good{color:var(--ok);font-weight:500}
.rvh{display:flex;align-items:center;gap:6px;margin:12px 4px 4px;font-size:var(--fs-sm);font-weight:500;color:var(--muted-foreground)}
.rvh::before,.rvn{background:var(--lv)}
.rvh::before{content:"";width:7px;height:7px;border-radius:99px}
[data-level=fix]{--lv:#d92d20}[data-level=better]{--lv:#b45309}[data-level=polish]{--lv:#6d5dfc}
.rvl{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.rvi{border-radius:12px;transition:background-color .15s}
.rvi.open{background:var(--muted)}
.rvi.skip>.rvb{opacity:.45;text-decoration:line-through}
.rvb{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:6px 8px;border:0;border-radius:12px;background:transparent;text-align:left;cursor:pointer;transition:background-color .12s}
.rvi:not(.open)>.rvb:hover{background:var(--muted)}
.rvn{flex:none;width:20px;height:20px;border-radius:99px;color:#fff;font-size:11px;font-weight:600;line-height:20px;text-align:center;font-variant-numeric:tabular-nums}
.rvb .grow{flex:1;min-width:0;font-weight:500;line-height:1.35}
.rvb .hint2{display:block;font-size:var(--fs-sm);font-weight:400;color:var(--muted-foreground)}
.rvb>svg{flex:none;color:var(--muted-foreground);transition:transform .2s var(--ease)}
.rvi.open>.rvb>svg{transform:rotate(180deg)}
.rvd{padding:0 10px 10px 38px;display:flex;flex-direction:column;gap:8px;font-size:var(--fs-sm);line-height:1.5;animation:swap .2s var(--ease)}
.rvd dl{margin:0;display:grid;grid-template-columns:28px 1fr;gap:6px 6px}
.rvd dt{color:var(--muted-foreground)}
.rvd dd{margin:0;overflow-wrap:anywhere}
.rvd dd.do{font-weight:500}
.rvd a{color:var(--accent);text-underline-offset:3px}
.rvacts{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-left:-4px}
.rvacts .btn{padding:0 9px}
.rvacts .btn.icon{padding:0}
.rvacts .btn[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}
.rvacts .of{min-width:44px;text-align:center;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.rvok{margin:12px 4px 0;font-size:var(--fs-sm);color:var(--muted-foreground)}
.rvok summary{cursor:pointer;font-weight:500;min-height:28px;display:flex;align-items:center;gap:6px;list-style:none}
.rvok summary::-webkit-details-marker{display:none}
.rvok ul{margin:4px 0 0;padding:0;list-style:none;display:grid;gap:5px}
.rvok li{display:flex;gap:8px;align-items:flex-start}
.rvok svg{flex:none;width:14px;height:14px;margin-top:2px;color:var(--ok)}
.pop.review .dfoot{border:0;padding:8px 14px 14px}
.rvgo{display:grid;grid-template-columns:1fr auto auto;gap:6px}
.rvgo .btn{height:38px;border-radius:10px}.rvgo .btn.icon{width:38px}
.rvpin{position:fixed;width:22px;height:22px;padding:0;border:2px solid #fff;border-radius:99px;background:var(--lv);color:#fff;font-size:11px;font-weight:700;line-height:18px;text-align:center;pointer-events:auto;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3);transform:translate(-50%,-50%);transition:transform .15s var(--ease)}
.rvpin:hover,.rvpin.on{transform:translate(-50%,-50%) scale(1.2);z-index:1}
.rvbox{position:fixed;pointer-events:none;border:1.5px dashed var(--lv);border-radius:5px;background:color-mix(in srgb,var(--lv) 8%,transparent)}
.rvbox.on{border-style:solid;border-width:2px;box-shadow:0 0 0 4px color-mix(in srgb,var(--lv) 22%,transparent)}
/* settings and help */
.tabs{padding:8px 12px 0;flex:none}
.stools{display:flex;flex-direction:column;gap:14px}
.sgroup{display:flex;flex-direction:column}
.sgroup>h3,.keys>h3{margin:0 0 2px;font-size:var(--fs-sm);font-weight:500;color:var(--muted-foreground)}
.srow{display:flex;align-items:center;gap:10px;min-height:42px;padding:4px 0;cursor:pointer}
.srow>svg{flex:none;color:var(--muted-foreground)}
.srow .grow{flex:1;min-width:0;font-weight:500;font-size:var(--fs-md);line-height:1.3}
.srow .grow small{display:block;font-size:var(--fs-sm);font-weight:400;color:var(--muted-foreground)}
.srow:has(input:not(:checked)) .grow{opacity:.6}
.keys{display:grid;grid-template-columns:1fr 1fr;gap:2px 18px}
.keys>h3{grid-column:1/-1;margin-top:10px}
.keys>h3:first-child{margin-top:0}
.keys>div{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:26px;font-size:var(--fs-sm)}
.pop{width:min(320px,calc(100vw - 16px));max-height:min(70vh,560px);display:flex;flex-direction:column;overflow:hidden}
.ph{display:flex;align-items:center;gap:8px;min-height:48px;padding:8px 8px 8px 14px;border-bottom:1px solid var(--border)}
.ph,.selbar,.dfoot{flex:none}
.ph-actions{display:flex;align-items:center;gap:4px;margin-left:auto}
.ph h2{margin:0;font-size:13px;font-weight:600;letter-spacing:-.01em}
.ph .sub{font-size:var(--fs-sm);color:var(--muted-foreground);font-weight:400;font-variant-numeric:tabular-nums}
.pbody{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--border) transparent;padding:6px}
.pbody.pad{padding:12px;display:flex;flex-direction:column;gap:14px}

/* parts list */
.prow{display:flex;align-items:center;gap:10px;width:100%;padding:6px;border:0;border-radius:var(--r-md);background:transparent;text-align:left;cursor:pointer;transition:background-color .12s}
.num{width:20px;height:20px;flex:none;border-radius:999px;background:var(--accent);color:#fff;font-size:11px;font-weight:600;line-height:20px;text-align:center;font-variant-numeric:tabular-nums}
.thumb{width:40px;height:40px;flex:none;border-radius:6px;border:1px solid var(--border);background:var(--muted);overflow:hidden}
.thumb img{width:100%;height:100%;object-fit:contain;display:block}
.pmeta{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.pname{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.psub{font-size:12px;color:var(--muted-foreground);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
.psub .warn,.warn{color:var(--warn)}
.notedot{width:6px;height:6px;flex:none;border-radius:999px;background:var(--accent)}
.empty{padding:18px 10px;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center}
.empty b{font-size:13px}
.steps{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px;text-align:left;font-size:12px;color:var(--muted-foreground)}
.steps b{color:var(--foreground);font-weight:500}

/* selection */
.plist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.pli{display:flex;align-items:center;gap:4px;padding-left:4px;border-radius:8px}
.pli .prow{flex:1;width:auto;min-width:0}
.pli.off .prow{opacity:.5}
.prow{transition:background-color .12s,opacity .15s var(--ease)}
.pchk,.chk input{appearance:none;width:16px;height:16px;flex:none;margin:0;border:1px solid var(--ring);border-radius:4px;background:var(--background);cursor:pointer;display:grid;place-items:center;transition:background-color .12s,border-color .12s}
.pchk:checked,.chk input:checked,.chk input:indeterminate{background:var(--primary);border-color:var(--primary)}
.pchk:checked::after,.chk input:checked::after{animation:tick .16s var(--ease);content:"";width:9px;height:5px;border:2px solid var(--primary-foreground);border-top:0;border-right:0;transform:translateY(-1px) rotate(-45deg)}
@keyframes tick{from{opacity:0;scale:.5}}
.chk input:indeterminate::after{animation:tick .16s var(--ease);content:"";width:8px;height:2px;background:var(--primary-foreground);border-radius:1px}
.selbar{display:flex;align-items:center;gap:4px;padding:6px 8px 6px 10px;border-bottom:1px solid var(--border)}
.selbar .grow{flex:1}
.chk{display:inline-flex;align-items:center;gap:8px;font-size:12px;color:var(--muted-foreground);cursor:pointer;font-variant-numeric:tabular-nums}
.marker.off,.outline.off{opacity:.35}

.sitep{padding:6px 4px}
.vrow{display:flex;align-items:center;gap:10px;padding:6px;border-radius:var(--r-md);cursor:pointer;transition:background-color .12s}
.vrow:hover{background:var(--muted)}
.vrow.off>:not(input){opacity:.55}
.vthumb{width:76px;height:48px;display:grid;place-items:center;color:var(--muted-foreground)}
.vthumb img{width:100%;height:100%;object-fit:cover;object-position:left top}

/* design system panel */
.pop.wide{width:min(380px,calc(100vw - 16px));max-height:min(80vh,680px)}
.lead{margin:0;font-size:var(--fs-sm);color:var(--muted-foreground)}
.row0{display:flex;gap:4px}
.dsec{border-bottom:1px solid var(--border);interpolate-size:allow-keywords}
.dsec::details-content{block-size:0;overflow-y:clip;transition:block-size .22s var(--ease),content-visibility .22s allow-discrete}
.dsec[open]::details-content{block-size:auto}
.dsec:last-child{border-bottom:0}
.dsec summary{display:flex;align-items:center;gap:8px;min-height:36px;padding:0 6px;cursor:pointer;list-style:none;font-weight:500;font-size:var(--fs-md);border-radius:var(--r-sm)}
.dsec summary::-webkit-details-marker{display:none}
.dsec summary::after{content:"";width:6px;height:6px;border-right:1.5px solid var(--muted-foreground);border-bottom:1.5px solid var(--muted-foreground);transform:rotate(-45deg);transition:transform .15s var(--ease);margin-left:4px}
.dsec[open] summary::after{transform:rotate(45deg)}
.dsec summary .sub{margin-left:auto;font-size:var(--fs-sm);color:var(--muted-foreground);font-weight:400;font-variant-numeric:tabular-nums}
.dsec summary:hover{background:var(--muted)}
.dbody{display:flex;flex-direction:column;gap:6px;padding:2px 6px 10px}
.dbrand{display:flex;align-items:center;gap:10px}
.dlogo{max-width:96px;max-height:32px;object-fit:contain;background:var(--muted);border-radius:6px;padding:4px}
.dbmeta{display:flex;flex-direction:column;min-width:0}
.dbmeta b{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dbmeta .sub{font-size:var(--fs-xs);color:var(--muted-foreground)}
.dgrid{display:grid;grid-template-columns:1fr 1fr;gap:2px}
.dsws{display:flex;flex-wrap:wrap;gap:4px}
.dsw{display:flex;align-items:center;gap:6px;min-width:0;padding:4px;border:0;border-radius:var(--r-sm);background:transparent;cursor:pointer;text-align:left;font-size:11px}
.dsw .swatch-chip{width:18px;height:18px;flex:none;border-radius:5px;box-shadow:inset 0 0 0 1px color-mix(in oklch,var(--foreground),transparent 78%)}
.dsw .k{color:var(--muted-foreground);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsw .v{font-family:ui-monospace,Menlo,monospace;margin-left:auto}
.dot{width:20px;height:20px;border-radius:999px;border:0;padding:0;cursor:pointer;box-shadow:inset 0 0 0 1px color-mix(in oklch,var(--foreground),transparent 78%)}
.pills,.dfam{display:flex;flex-wrap:wrap;gap:4px}
.pill{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border:1px solid var(--border);border-radius:999px;background:var(--background);color:var(--foreground);font:500 var(--fs-xs)/1 ui-monospace,Menlo,monospace;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pill.static{cursor:default}
.pill .k{font-family:ui-sans-serif,system-ui;color:var(--muted-foreground);font-weight:400}
.rad span{width:14px;height:14px;border:1.5px solid var(--foreground);border-right:0;border-bottom:0}
.lbl2{font-size:var(--fs-sm);font-weight:500;color:var(--muted-foreground);margin-top:6px}
.shws{display:flex;gap:10px;padding:6px 2px}
.shw{width:40px;height:32px;border:0;padding:6px;background:transparent;border-radius:6px;cursor:pointer}
.shw span{display:block;width:100%;height:100%;background:var(--background);border-radius:4px}
.dtype{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.dtype button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;padding:6px;border:0;border-radius:var(--r-sm);background:transparent;cursor:pointer;text-align:left}
.tsample{line-height:1.2;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tmeta{font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.tmeta b{color:var(--foreground);font-weight:500}
.dfoot{border-top:1px solid var(--border);padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.dfoot .seg button{font-size:var(--fs-xs);padding:0 2px}
.dprompts{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.dfmts{display:flex;gap:6px}
.dfmts .btn:not(.icon){flex:1}

/* menu items (copy) */
.mi{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:6px 8px;border:0;border-radius:var(--r-md);background:transparent;text-align:left;cursor:pointer;font-size:var(--fs-md)}
.mi .grow{flex:1}
.mh{margin:10px 8px 2px;font-size:var(--fs-sm);font-weight:500;color:var(--muted-foreground)}
.mh:first-child{margin-top:4px}
.pop.menu{max-height:min(86vh,640px)}
.mrow{display:flex;align-items:center;gap:2px}
.mrow .mi{flex:1;width:auto;min-width:0}
.mrow>.btn{flex:none;min-width:58px;padding:0 6px;color:var(--muted-foreground)}
.takes{display:flex;align-items:center;gap:2px;margin:0 -6px}
.takes .btn{padding:0 6px}
.dfoot .two .btn{width:100%}
.mi .hint2{display:block;font-size:var(--fs-sm);color:var(--muted-foreground)}
.mi:disabled{opacity:.45;cursor:default;background:transparent}
.mi[aria-pressed=true]{background:var(--muted)}
.mi[aria-pressed=true]>svg{color:var(--accent)}
.feats{display:grid;grid-template-columns:1fr 1fr;gap:2px 16px}
.feat{display:flex;align-items:center;gap:8px;min-height:32px;font-size:var(--fs-sm);cursor:pointer}
.feat span{flex:1;min-width:0}
.feat svg{width:16px;height:16px;flex:none;color:var(--muted-foreground)}
.apart{display:flex;gap:10px;align-items:center;min-width:0}
.apart img{flex:none;width:52px;height:36px;object-fit:cover;border-radius:var(--r-sm);box-shadow:0 0 0 1px var(--border);background:var(--muted)}
.apart .grow{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px;font-size:var(--fs-sm)}
.apart .grow *{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pop.apply{width:min(336px,calc(100vw - 16px));max-height:min(86vh,690px);border-radius:16px}
.pop.apply .ph{border:0;padding-bottom:4px}
.pop.apply .pbody{padding:6px 14px 4px;gap:16px}
.apflow{position:relative;display:flex;flex-direction:column;border-radius:12px;background:var(--muted)}
.apflow .apart{padding:9px 6px 9px 10px;min-height:54px}
.apflow .apart+.apart{border-top:1px solid var(--background)}
.apflow .apic{flex:none;display:grid;place-items:center;width:52px;height:36px;border-radius:var(--r-sm);color:var(--accent);background:var(--background)}
button.apic{border:0;padding:0;cursor:pointer;transition:background-color .15s,color .15s}
button.apic:hover{background:var(--accent);color:#fff}
.apflow .apact{flex:none;display:flex}
.apflow .btn.icon{width:26px;height:26px;color:var(--muted-foreground)}
.apflow .btn.icon:hover:not(:disabled){background:var(--background);color:var(--foreground)}
.apflow label{position:relative;display:block}
.apflow label:has(select){cursor:pointer}
.apflow select{position:absolute;inset:-10px -6px -10px -62px;opacity:0;cursor:pointer}
.apflow .apart:has(select:focus-visible){outline:2px solid var(--ring);outline-offset:-2px;border-radius:12px}
.apsec{display:flex;flex-direction:column;gap:8px}
.apsec>h3{display:flex;align-items:center;justify-content:space-between;margin:0;min-height:20px;font-size:var(--fs-sm);font-weight:500;color:var(--muted-foreground)}
.apsec>h3 .btn{height:20px;padding:0 6px;font-size:var(--fs-xs);color:var(--muted-foreground)}
.apchips{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.apchip{display:flex;flex-direction:column;align-items:center;gap:5px;padding:9px 2px 7px;border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--muted-foreground);font-size:var(--fs-xs);font-weight:500;cursor:pointer;transition:background-color .15s var(--ease),border-color .15s,color .15s}
.apchip:hover{color:var(--foreground);background:var(--muted)}
.apchip[aria-pressed=true]{color:var(--accent);border-color:color-mix(in srgb,var(--accent) 55%,transparent);background:color-mix(in srgb,var(--accent) 10%,transparent)}
.apbars{display:flex;flex-direction:column;gap:6px}
.apbar{position:relative;display:flex;align-items:center;justify-content:space-between;height:34px;padding:0 12px;border-radius:10px;overflow:hidden;background:var(--muted);font-size:var(--fs-sm);font-weight:500;transition:opacity .15s}
.apbar::before{content:"";position:absolute;inset:0 auto 0 0;width:var(--p,0%);background:color-mix(in srgb,var(--accent) 20%,transparent);border-right:2px solid var(--accent)}
.apbar>*{position:relative}
.apbar output,.apbar code{color:var(--muted-foreground);font:inherit;font-variant-numeric:tabular-nums}
.apbar input[type=range]{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize}
.apbar:has(input:focus-visible){outline:2px solid var(--ring);outline-offset:1px}
.apbar.off{opacity:.45}
.apbar.flat{cursor:pointer}
.apbar.flat::before{display:none}
.apbar .sw{display:flex;align-items:center;gap:8px}
.apbar input[type=color]{width:20px;height:20px;padding:0;border:0;border-radius:50%;overflow:hidden;background:none;cursor:pointer;box-shadow:0 0 0 2px var(--background)}
.apbar input[type=color]::-webkit-color-swatch-wrapper{padding:0}
.apbar input[type=color]::-webkit-color-swatch{border:0;border-radius:50%}
.apscore{margin:0;font-size:var(--fs-sm);line-height:1.45;color:var(--muted-foreground)}
.apscore:empty{display:none}
.apnums{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:6px;color:var(--foreground)}
.apnums b{display:block;font-size:22px;line-height:1.2;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.apnums i{display:block;height:3px;margin-top:6px;border-radius:3px;background:linear-gradient(90deg,var(--accent) var(--p),var(--muted) 0)}
.pop.apply .dfoot{border:0;padding:10px 14px 14px}
.apgo{display:grid;grid-template-columns:1fr auto auto;gap:6px}
.apgo .btn{height:38px;border-radius:10px}
.apgo .btn.icon{width:38px}
.apgo .btn small{font-size:var(--fs-xs);font-weight:400;opacity:.75}
.apmore{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.apmore[hidden]{display:none}
.apmore .btn{padding:0 2px;gap:4px}
.aprow{display:grid;grid-template-columns:84px minmax(0,1fr);align-items:center;gap:6px 10px;font-size:var(--fs-sm)}
.aprow .seg{height:var(--h-sm,28px)}
.drop{display:grid;place-items:center;text-align:center;gap:4px;padding:18px 12px;border:1.5px dashed var(--border);border-radius:var(--r-md);cursor:pointer;font-size:var(--fs-sm);color:var(--muted-foreground)}
.drop.over,.drop:focus-within{border-color:var(--primary)}
.drop input{position:absolute;opacity:0;width:1px;height:1px}
.czview{position:relative;flex:none;height:210px;border-bottom:1px solid var(--border);background:repeating-conic-gradient(var(--muted) 0 25%,transparent 0 50%) 0 0/16px 16px}
.czview canvas{display:block;position:absolute;inset:0}
.czview .words{position:absolute;inset:0;display:grid;place-items:center;font-size:var(--fs-sm);color:var(--muted-foreground)}
.czcolors{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:4px 10px}
.czc{display:flex;align-items:center;gap:8px;min-height:32px;min-width:0;font-size:var(--fs-sm);cursor:pointer}
.czc span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.czc input{flex:none;width:28px;height:28px;padding:0;border:1px solid var(--border);border-radius:var(--r-sm);background:none;cursor:pointer}
.czc input::-webkit-color-swatch-wrapper{padding:2px}
.czc input::-webkit-color-swatch{border:0;border-radius:4px}
.msep{height:1px;background:var(--border);margin:4px 2px}

/* editor (the popover next to an element) */
.editor{width:min(340px,calc(100vw - 16px));padding:10px;display:flex;flex-direction:column;gap:8px}
.eh{display:flex;align-items:center;gap:8px}
.et{flex:1;min-width:0}
.ename{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.emeta{font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.rec{color:var(--accent);font-weight:500}
.rec::before{content:"";display:inline-block;width:6px;height:6px;margin-right:4px;border-radius:999px;background:var(--accent);vertical-align:1px;animation:blink 1s ease-in-out infinite}
@keyframes blink{50%{opacity:.25}}
.edetails{display:flex;flex-direction:column;gap:8px;padding-top:2px}
.edetails.opening{animation:din .2s var(--ease)}
@keyframes din{from{opacity:0;transform:translateY(-4px)}}
.sel{font:11px/1.5 ui-monospace,Menlo,monospace;color:var(--muted-foreground);word-break:break-all}
.chips{display:flex;gap:4px;flex-wrap:wrap}
.chip{display:inline-flex;align-items:center;height:20px;font-size:var(--fs-xs);padding:0 8px;border-radius:999px;background:var(--muted);color:var(--foreground);font-variant-numeric:tabular-nums}
.chip.warn{background:var(--warn-bg);color:var(--warn)}
.row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.row .grow{flex:1}
.chev{transition:transform .18s var(--ease)}
[aria-expanded=true] > .chev{transform:rotate(180deg)}

/* focus: one ring everywhere; list rows draw it inside */
.ui :is(button,input,select,textarea,summary,a):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ui :is(.prow,.mi,.dsw,.dtype button,.dsec summary):focus-visible{outline-offset:-2px}
.ui :is(textarea,select):focus-visible{outline:none}
.ui :is(.swatch,.dot):focus-visible{outline-color:var(--foreground)}
.ui .marker:focus-visible{outline-offset:3px}
.prow:hover,.mi:hover,.dsw:hover,button.pill:hover,.shw:hover,.dtype button:hover{background:var(--muted)}
.mi:disabled:hover{background:transparent}

/* controls */
.btn:active:not(:disabled){transform:scale(.98)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:var(--h-md);padding:0 12px;border-radius:var(--r-md);border:1px solid var(--border);background:var(--background);font-size:var(--fs-sm);font-weight:500;cursor:pointer;transition:background-color .15s,opacity .15s,transform .1s var(--ease);white-space:nowrap;color:var(--foreground)}
.btn:hover{background:var(--muted)}
.btn.primary{background:var(--cta);color:#fff;border-color:var(--cta)}
.btn.primary:hover{opacity:.9}
.btn.ghost{border-color:transparent;background:transparent}
.btn.ghost:hover{background:var(--muted)}
.btn.sm{height:var(--h-sm);padding:0 10px}
.btn.icon{width:var(--h-md);padding:0}
.btn.sm.icon{width:var(--h-sm)}
.btn.danger{color:var(--danger)}
.btn:disabled{opacity:.5;cursor:default}
.btn svg{flex:none}
kbd{display:inline-flex;align-items:center;justify-content:center;height:18px;min-width:18px;padding:0 4px;border-radius:4px;border:1px solid var(--border);background:var(--muted);color:var(--foreground);font:500 10px/1 ui-monospace,Menlo,monospace}
.btn.primary kbd{background:rgba(255,255,255,.18);border-color:transparent;color:inherit}
textarea,select{width:100%;border:1px solid var(--border);border-radius:var(--r-md);background:transparent;color:var(--foreground);font-size:13px;padding:7px 9px;outline:none;resize:vertical;line-height:1.45}
textarea{min-height:64px}
textarea:focus,select:focus-visible{border-color:var(--ring);box-shadow:0 0 0 3px color-mix(in oklch,var(--ring),transparent 55%)}
select{height:var(--h-md);font-size:var(--fs-sm);appearance:none;padding-right:30px;cursor:pointer;resize:none;background-image:linear-gradient(45deg,transparent 50%,var(--muted-foreground) 50%),linear-gradient(135deg,var(--muted-foreground) 50%,transparent 50%);background-position:calc(100% - 15px) 50%,calc(100% - 10px) 50%;background-size:5px 5px;background-repeat:no-repeat;transition:border-color .15s,box-shadow .15s}
select:hover{border-color:var(--ring)}
select option{background:var(--background);color:var(--foreground)}
textarea{transition:border-color .15s,box-shadow .15s}
.field{display:flex;flex-direction:column;gap:6px}
.lbl{font-size:var(--fs-sm);font-weight:500}
.desc{font-size:var(--fs-sm);color:var(--muted-foreground)}
.seg{display:flex;height:var(--h-md);background:var(--muted);border-radius:var(--r-md);padding:3px;gap:2px}
.seg button{transition:background-color .15s var(--ease),color .15s,box-shadow .15s;flex:1;min-width:0;border:0;background:transparent;color:var(--muted-foreground);border-radius:var(--r-sm);font-size:var(--fs-sm);font-weight:500;cursor:pointer}
.seg button:not([aria-pressed=true]):hover{color:var(--foreground)}
.seg button[aria-pressed=true]{background:var(--background);color:var(--foreground);box-shadow:0 1px 2px rgba(0,0,0,.08)}
.switch{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:12px;cursor:pointer}
.switch input{appearance:none;width:32px;height:18px;flex:none;border-radius:999px;background:var(--border);position:relative;cursor:pointer;transition:background-color .15s;margin:0}
.switch input::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:999px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2);transition:transform .15s var(--ease)}
.switch input:checked{background:var(--accent)}
.switch input:checked::after{transform:translateX(14px)}
.legal{font-size:11px;color:var(--muted-foreground)}
.switches{display:flex;flex-direction:column;gap:12px}
.switch > span{display:flex;flex-direction:column;gap:1px;font-weight:500}
.switch .desc{font-weight:400}
.swatches{display:flex;gap:8px}
.swatch{width:22px;height:22px;border-radius:999px;border:2px solid var(--background);box-shadow:0 0 0 1px var(--border);cursor:pointer;padding:0;transition:box-shadow .15s var(--ease),transform .15s var(--ease)}
.swatch:hover{transform:scale(1.08)}
.swatch[aria-checked=true]{box-shadow:0 0 0 2px var(--foreground)}

.toast{position:fixed;left:50%;bottom:76px;transform:translate(-50%,6px) scale(.98);transition:opacity .2s var(--ease),transform .2s var(--ease);background:var(--primary);color:var(--primary-foreground);font-size:12px;padding:8px 12px;border-radius:8px;pointer-events:none;opacity:0;max-width:80vw;box-shadow:0 6px 20px rgba(0,0,0,.2)}
.toast.on{opacity:1;transform:translate(-50%,0)}
/* With a popover or the editor open the toast would cover it: show it at the top instead. */
.ui:has(.pop.on,.editor.on) .toast{bottom:auto;top:16px;transform:translate(-50%,-6px) scale(.98)}
.ui:has(.pop.on,.editor.on) .toast.on{transform:translate(-50%,0)}
.ui:has(.hint.on):has(.pop.on,.editor.on) .toast{top:56px}
.shield{position:fixed;inset:0;pointer-events:auto;background:transparent;cursor:progress;display:none}
/* Under the toolbar and popovers: keeps the page out of real :hover while motion is recorded. */
.pshield{position:fixed;inset:0;pointer-events:auto;background:transparent;cursor:crosshair;display:none}
.ui.shooting>*:not(.shield){visibility:hidden}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}
@media (prefers-reduced-motion:reduce){.box{transition:none}.rec::before{animation:none}.pop,.editor{transform:none;transition:opacity .12s linear}.marker,.chev,.hint,.outline{transition:none}.box.busy{animation:none}.spin{animation-duration:2s}.toast{transition:none}.ui,.toolbar{transition:opacity .12s linear}.ui.leaving .toolbar{transform:none}.tbtip{transform:none!important}.toast{transform:translateX(-50%)!important}.btn,.tb,.swatch{transform:none!important}.dsec::details-content{transition:none}.edetails.opening{animation:none}.pchk::after,.chk input::after{animation:none!important}}
</style>
<div class="ui">
  <div class="pshield" aria-hidden="true"></div>
  <div class="rvlayer"></div>
  <div class="layer"></div>
  <div class="drag"></div>
  <div class="box"></div>
  <div class="label"></div>
  <div class="hint" aria-hidden="true"></div>
  <div class="sr" role="status" aria-live="polite" id="uk-live"></div>
  <div class="tip" role="tooltip" id="uk-tip" hidden></div>
  <div class="tbtip" aria-hidden="true"></div>
  <div class="editor" role="dialog" aria-labelledby="uk-ed-title" hidden></div>
  <div class="pop" role="dialog" hidden></div>
  <div class="status" role="status" hidden></div>
  <div class="toolbar" role="toolbar" aria-label="Killitz">
    <button class="logo" data-act="collapse" aria-label="Killitz: collapse or expand the toolbar (drag to move)" data-tip="Click to fold or open, drag to move">${icon("logo")}<span class="badge" hidden></span></button>
    <div class="tools">
      <span class="glide" aria-hidden="true"></span>
      <button class="tb named main" data-act="pick" aria-label="Pick elements" data-tip="Click the part you want  V">${icon("pick")}<span class="tl" aria-hidden="true">Pick</span></button>
      <button class="tb caret" data-act="tools" aria-label="Pick only one kind of thing" aria-haspopup="dialog" aria-expanded="false" data-tip="Text, 2D, 3D, 4D, motion and more">${icon("down")}</button>
      <button class="tb named" data-act="scan" aria-label="Scan the whole page" data-tip="Take every part of this page">${icon("scan")}<span class="tl" aria-hidden="true">Page</span></button>
      <button class="tb named" data-act="site" aria-label="Scan the whole website" aria-haspopup="dialog" aria-expanded="false" data-tip="Take several pages  W">${icon("site")}<span class="tl" aria-hidden="true">Site</span></button>
      <button class="tb named" data-act="review" aria-label="Check the design of this page" aria-haspopup="dialog" aria-expanded="false" data-tip="Find what to fix on your page, and why  Q">${icon("review")}<span class="tl" aria-hidden="true">Check</span></button>
      <span class="sep"></span>
      <button class="tb" data-act="parts" aria-label="Parts" aria-haspopup="dialog" aria-expanded="false" data-tip="Your parts  L">${icon("list")}<span class="n"></span></button>
      <button class="tb named" data-act="copy-prompt" aria-label="Copy prompt" data-tip="Copy the prompt for your AI  C">${icon("copy")}<span class="tl" aria-hidden="true">Copy</span></button>
      <button class="tb caret" data-act="copy-menu" aria-label="More copy options" aria-haspopup="dialog" aria-expanded="false" data-tip="More formats">${icon("down")}</button>
      <button class="tb named" data-act="send" aria-label="Send to your agent" data-tip="Give it to your coding agent  S">${icon("send")}<span class="tl" aria-hidden="true">Send</span></button>
      <span class="sep"></span>
      <button class="tb" data-act="more" aria-label="More: design system, pause, help and settings" aria-haspopup="dialog" aria-expanded="false" data-tip="Design system, help, settings">${icon("more")}</button>
      <button class="tb" data-act="close" aria-label="Close Killitz" data-tip="Close. ${/Mac/.test(navigator.platform) ? "⌥⇧C" : "Alt+Shift+C"} opens it again">${icon("close")}</button>
    </div>
  </div>
  <div class="toast" role="status" aria-live="polite"></div>
  <div class="shield"></div>
</div>`;
  const $ = (s) => shadow.querySelector(s);
  const box = $(".box");
  const label = $(".label");
  const drag = $(".drag");
  const hint = $(".hint");
  const layer = $(".layer");
  const toastEl = $(".toast");
  const ui = $(".ui");
  const live = $("#uk-live");
  const tipEl = $("#uk-tip");
  const editorEl = $(".editor");
  const popEl = $(".pop");
  const statusEl = $(".status");
  const toolbarEl = $(".toolbar");
  const announce = (text) => {
    live.textContent = "";
    requestAnimationFrame(() => (live.textContent = text));
  };
  const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Exit transitions: drop .on so the CSS transition plays, then hide once it has finished.
  function fadeOut(el, ms = 170) {
    el.classList.remove("on");
    // Focus must leave at once (not after the fade), or keys typed next still go to a closing textarea.
    if (el.contains(shadow.activeElement)) shadow.activeElement.blur();
    el.inert = true;
    clearTimeout(el._fadeT);
    if (reduceMotion()) ms = Math.min(ms, 120);
    el._fadeT = setTimeout(() => {
      if (!el.classList.contains("on")) el.hidden = true;
    }, ms);
  }
  function fadeIn(el) {
    clearTimeout(el._fadeT);
    el.inert = false;
    el.hidden = false;
  }
  const shield = $(".shield");

  // ---------- state ----------
  const state = {
    on: false,
    picking: false,
    current: null,
    trail: [],
    items: [], // { id, el, capsule, screenshot, spot, ...KZAnnotations.create() }
    tool: "pick", // "pick" (click, drag, shift-click) or "text" (select words)
    multi: [], // elements shift-clicked so far, waiting for Enter
    active: null,
    level: "standard",
    target: "next-tailwind",
    anonymize: false,
    instructions: "",
    scan: false,
    busy: null,
    dragStart: null,
    dragging: false,
    swallowClick: false,
    ds: null, // the scanned design system
    dsPages: 1, // how many pages to scan: this one plus linked pages
    dsSubset: "all",
    site: null, // the scanned website (KZSite), once a whole-site scan has pages
    siteMode: "detail", // overview | detail | deep
    sitePages: 40,
    siteScope: "site", // site | section
    siteSubdomains: false, // include sibling subdomains (e.g. docs., blog.)
    siteViews: false, // also open the tabs inside every page
    sitePreview: null, // { loading, total, sections, subdomains, counts, key }
    siteCrawl: null, // active crawler kept so "Go deeper" continues without re-capturing
    views: null, // { list, more, off, page } after a look inside this page's tabs
    siteRun: null, // { windowId, stop, status } while it runs
  };
  let seq = 0;
  // The prompt target is remembered across pages.
  chrome.storage?.local?.get("target").then(({ target } = {}) => {
    if (target) state.target = target;
  }).catch(() => {});

  let toastTimer;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("on"), 2600);
  }

  // Toolbar tooltips: a real element (not ::after) so the shortcut shows as a key and the tip can fade.
  const tbTip = $(".tbtip");
  let tipFor = null, tipTimer = 0, tipShownAt = 0;
  function showTbTip(btn, now = false) {
    clearTimeout(tipTimer);
    if (!btn || btn.disabled || btn.getAttribute("aria-expanded") === "true" || toolbarEl.classList.contains("dragging")) return hideTbTip();
    const run = () => {
      const [label, key] = btn.dataset.tip.split(/\s{2,}/);
      tbTip.innerHTML = `${esc(label)}${key ? kbd(key) : ""}`;
      tbTip.classList.toggle("nokey", !key);
      const r = btn.getBoundingClientRect(), t = tbTip.getBoundingClientRect();
      const below = toolbarEl.classList.contains("below");
      const left = Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2));
      const top = below ? r.bottom + 10 : r.top - t.height - 10;
      tbTip.style.setProperty("--tip-dy", below ? "-3px" : "3px");
      Object.assign(tbTip.style, { left: `${left}px`, top: `${top}px` });
      tbTip.classList.add("on");
      tipFor = btn;
      tipShownAt = Date.now();
    };
    // The first tip waits a beat; moving along the toolbar after that shows the next one at once.
    if (now || Date.now() - tipShownAt < 500 || tipFor) run();
    else tipTimer = setTimeout(run, 380);
  }
  function hideTbTip() {
    clearTimeout(tipTimer);
    if (tipFor) tipShownAt = Date.now();
    tipFor = null;
    tbTip.classList.remove("on");
  }
  toolbarEl.addEventListener("pointerover", (e) => {
    const btn = e.target.closest?.("[data-tip]");
    if (btn === tipFor) return;
    if (btn) showTbTip(btn);
    else hideTbTip();
  });
  toolbarEl.addEventListener("pointerleave", hideTbTip);
  toolbarEl.addEventListener("pointerdown", hideTbTip);
  toolbarEl.addEventListener("focusin", (e) => {
    const btn = e.target.closest?.("[data-tip]");
    if (btn?.matches(":focus-visible")) showTbTip(btn, true);
  });
  toolbarEl.addEventListener("focusout", hideTbTip);

  function describe(el) {
    const r = el.getBoundingClientRect();
    const cls = [...el.classList].filter((c) => /^[\w-]+$/.test(c)).slice(0, 2);
    return `${el.localName}${el.id ? "#" + el.id : ""}${cls.length ? "." + cls.join(".") : ""}  ${Math.round(r.width)}×${Math.round(r.height)}`;
  }

  function showBox(el) {
    if (!el) {
      box.style.display = label.style.display = "none";
      return;
    }
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: "block", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    label.textContent = describe(el);
    label.style.display = "block";
    const top = r.top > 24 ? r.top - 22 : r.bottom + 4;
    Object.assign(label.style, { left: `${Math.max(4, Math.min(r.left, innerWidth - 300))}px`, top: `${Math.min(top, innerHeight - 22)}px` });
  }

  // Numbered markers and outlines on every annotated element.
  const markerEls = new Map(); // item id -> { outline, marker }
  let markerFrame = 0;
  const colorOf = (it) => ANN.KINDS[it.kind].color || state.markerColor || MARKER_COLORS[0][0];
  // Where the note points: the whole element, or the region / words inside it.
  function rectOf(it) {
    const r = it.el.getBoundingClientRect();
    if (!it.spot) return r;
    const left = r.left + it.spot.x, top = r.top + it.spot.y;
    return { left, top, width: it.spot.w, height: it.spot.h, right: left + it.spot.w, bottom: top + it.spot.h };
  }
  const multiEls = [];
  function placeMulti() {
    while (multiEls.length > state.multi.length) multiEls.pop().remove();
    state.multi.forEach((el, i) => {
      if (!multiEls[i]) {
        multiEls[i] = document.createElement("div");
        multiEls[i].className = "mo";
        multiEls[i].style.setProperty("--accent", ANN.KINDS.group.color);
        ui.insertBefore(multiEls[i], layer);
      }
      const r = el.getBoundingClientRect();
      Object.assign(multiEls[i].style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    });
  }
  function placeMarkers() {
    if (!state.on) return;
    cancelAnimationFrame(markerFrame);
    markerFrame = requestAnimationFrame(() => {
      placeMulti();
      placeReview();
      const ids = new Set(state.items.map((it) => it.id));
      for (const [id, m] of markerEls) {
        if (ids.has(id)) continue;
        m.outline.remove();
        m.marker.remove();
        markerEls.delete(id);
      }
      state.items.forEach((it, i) => {
        let m = markerEls.get(it.id);
        if (!m) {
          const outline = document.createElement("div");
          outline.className = "outline";
          const marker = document.createElement("button");
          marker.className = "marker";
          marker.type = "button";
          marker.dataset.focus = String(it.id);
          layer.append(outline, marker);
          m = { outline, marker };
          markerEls.set(it.id, m);
        }
        m.marker.textContent = String(i + 1);
        m.marker.dataset.kind = it.kind;
        m.marker.dataset.status = it.status;
        for (const x of [m.marker, m.outline]) x.style.setProperty("--accent", colorOf(it));
        m.marker.classList.toggle("off", !!it.off);
        m.outline.classList.toggle("off", !!it.off);
        m.marker.classList.toggle("has-note", !!(state.edit?.id === it.id ? state.edit.draft ?? it.note : it.note).trim());
        m.marker.setAttribute("aria-label", `Part ${i + 1}: ${partName(it.capsule)}. ${ANN.KINDS[it.kind].label}, ${it.status}${it.note.trim() ? `. Note: ${it.note.trim()}` : ""}. Click to edit`);
        const r = it.el.isConnected ? rectOf(it) : null;
        // A part from a tab shows its marker only while that tab is open.
        const visible = !!r && (!it.view || it.el.textContent === it.words) && r.width > 0 && r.bottom > 0 && r.top < innerHeight;
        m.outline.style.display = m.marker.style.display = visible ? "" : "none";
        if (!visible) return;
        Object.assign(m.outline.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
        m.marker.style.left = `${Math.max(12, r.left)}px`;
        m.marker.style.top = `${Math.max(12, r.top)}px`;
      });
      placeEditor();
    });
  }
  let markerLoop = null;

  // Events on the under-UI layer (up while motion is recorded) count as the page: picking never pauses.
  const onOurUi = (e) => {
    const path = e.composedPath();
    return path.includes(host) && !path[0]?.classList?.contains("pshield");
  };
  // Component galleries stretch an empty link or button over each card. It shows nothing: what the user points at is below it.
  function isVeil(el) {
    if (!el || el === document.body || el === document.documentElement || el.shadowRoot) return false;
    if (/^(img|svg|video|canvas|iframe|input|select|textarea|picture|object|embed)$/.test(el.localName) || el.ownerSVGElement) return false;
    const cs = getComputedStyle(el);
    const clear = (c) => c === "transparent" || /^rgba?\((?:[^,)]+,){3}\s*0(?:\.0+)?%?\)$|\/\s*0(?:\.0+)?%?\)$/.test(c);
    const bare = (s) => clear(s.backgroundColor) && s.backgroundImage === "none" && s.boxShadow === "none" && ["Top", "Right", "Bottom", "Left"].every((d) => s[`border${d}Style`] === "none" || s[`border${d}Width`] === "0px" || clear(s[`border${d}Color`]));
    if (cs.opacity === "0") return true;
    if (!bare(cs) || (cs.backdropFilter && cs.backdropFilter !== "none")) return false;
    for (const p of ["::before", "::after"]) {
      const ps = getComputedStyle(el, p);
      if (ps.content !== "none" && ps.content !== "normal" && !(ps.content === '""' && bare(ps))) return false;
    }
    const words = (n) => (n.nodeType === 3 ? n.data.trim() : n.nodeType === 1 && !(n.offsetWidth <= 1 && n.offsetHeight <= 1) && getComputedStyle(n).display !== "none");
    return ![...el.childNodes].some(words);
  }
  // Previews are often switched off with pointer-events: none, so the browser reports the box around them.
  function intoInert(el, x, y) {
    for (let depth = 0; depth < 40; depth++) {
      const next = [...el.children].reverse().find((c) => {
        if (c === host || c.ownerSVGElement) return false;
        const cs = getComputedStyle(c);
        if (cs.pointerEvents !== "none" || cs.visibility === "hidden" || cs.display === "none" || (cs.position === "absolute" && !c.children.length)) return false;
        const r = c.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && !isVeil(c);
      });
      if (!next || next.localName === "svg") return next || el;
      el = next;
    }
    return el;
  }
  function deepElementFromPoint(x, y) {
    let el = document.elementFromPoint(x, y);
    if (el === host) el = document.elementsFromPoint(x, y).find((n) => n !== host && !host.contains(n)) || null;
    if (isVeil(el)) el = document.elementsFromPoint(x, y).find((n) => n !== host && !isVeil(n)) || el;
    if (el && el !== host) el = intoInert(el, x, y);
    for (let shadow; el && el !== host && (shadow = window.KZShadow(el)); ) {
      const inner = shadow.elementFromPoint(x, y);
      if (!inner || inner === el || inner.getRootNode() !== shadow) break;
      el = inner;
    }
    // One line of a chart or icon is no use on its own: take the whole drawing.
    while (el?.ownerSVGElement) el = el.ownerSVGElement;
    return el === host ? null : el;
  }
  const parentOf = (el) => el.parentElement || el.getRootNode()?.host || null;

  // ---------- on / off / picking ----------
  const cursorStyle = document.createElement("style");
  const CURSORS = {
    pick: "*{cursor:crosshair!important}",
    media: "*{cursor:pointer!important}",
    apply: "*{cursor:copy!important}",
    text: "*{cursor:text!important;user-select:text!important;-webkit-user-select:text!important;-webkit-user-drag:none!important}",
  };

  function turnOn() {
    if (!host.isConnected) document.documentElement.appendChild(host);
    state.on = true;
    state.collapsed = false;
    clearTimeout(state.offTimer);
    ui.classList.add("leaving");
    host.style.display = "";
    markerLoop ??= setInterval(() => (placeMarkers(), findCands()), 1000); // catches layout shifts; scroll/resize update at once
    setPicking(true, "pick", MORPH_MS);
    render();
    // The bar unfolds out of the logo while it fades in.
    morphToolbar(() => {}, 46);
    requestAnimationFrame(() => ui.classList.remove("leaving"));
  }
  function turnOff() {
    closeMenu();
    closeEditor(true);
    if (state.paused) setPaused(false);
    setPicking(false, "pick", MORPH_MS);
    state.on = false;
    if (!state.collapsed) morphToolbar(() => (state.collapsed = true));
    // Fade the toolbar and markers out, then hide the UI.
    ui.classList.add("leaving");
    clearTimeout(state.offTimer);
    state.offTimer = setTimeout(() => {
      if (!state.on) host.style.display = "none";
    }, reduceMotion() ? 120 : MORPH_MS + 20);
    clearInterval(markerLoop);
    markerLoop = null;
  }
  const HINTS = {
    pick: `Click the part you want · drag for an area · ${kbd("Shift")} click for several · ${kbd("?")} help · ${kbd("Esc")} stop`,
    apply: `Click the block of yours that should get the design · ${kbd("Esc")} stop`,
    text: `Select the words your note is about · ${kbd("V")} pick elements · ${kbd("Esc")} stop`,
  };
  function setMulti(list) {
    state.multi = list;
    placeMulti();
    if (!list.length) return hint.classList.remove("on");
    clearTimeout(state.hintTimer);
    hint.innerHTML = `${list.length} selected · ${kbd("Enter")} write one note · click to add or remove · ${kbd("Esc")} clear`;
    hint.classList.add("on");
    announce(`${list.length} selected. Enter to write one note for all of them.`);
  }
  // The cursor is a style on every element, which stalls a big page for a moment. `later` keeps that out of the
  // way of the toolbar's own movement.
  let cursorTimer = null;
  function showCursor(on, later) {
    clearTimeout(cursorTimer);
    const set = () => {
      if (on) (document.head || document.documentElement).appendChild(cursorStyle);
      else cursorStyle.remove();
    };
    if (later && !reduceMotion()) cursorTimer = setTimeout(set, later);
    else set();
  }
  // ---------- media tools: 2D, 3D, 4D, illustration, animation, motion ----------
  // Like Pick, but only what the tool is for can be picked. All of it is outlined, so there is no guessing.
  const mediaTool = () => (state.picking && MEDIA.TOOLS[state.tool] ? state.tool : null);
  let candEls = [];
  function placeCands() {
    const list = mediaTool() && !state.busy ? state.cands : [];
    const seen = list.map((el) => el.getBoundingClientRect()).filter((r) => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && r.width > 0).slice(0, 80);
    while (candEls.length < seen.length) {
      const e = Object.assign(document.createElement("div"), { className: "cand" });
      box.before(e);
      candEls.push(e);
    }
    candEls.splice(seen.length).forEach((e) => e.remove());
    seen.forEach((r, i) => Object.assign(candEls[i].style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }));
  }
  /** Looks again when the page changed; pages keep adding things while they are read. */
  function findCands() {
    if (!mediaTool() || state.busy) return;
    state.cands = MEDIA.find(state.tool);
    placeCands();
  }
  function startMedia(tool) {
    closeMenu();
    closeEditor(true);
    if (mediaTool() === tool) return setPicking(false);
    // After a mouse click the arrow keys are for the page. Someone using the keyboard stays in the toolbar.
    if (!shadow.activeElement?.matches(":focus-visible")) shadow.activeElement?.blur();
    return motionDone().then(() => {
      if (!state.on) return;
      setPicking(true, tool);
      const t = MEDIA.TOOLS[tool];
      const n = state.cands.length;
      const say = (html, stay) => {
        if (mediaTool() !== tool) return;
        clearTimeout(state.hintTimer);
        hint.innerHTML = html;
        hint.classList.add("on");
        if (!stay) state.hintTimer = setTimeout(() => hint.classList.remove("on"), 5000);
      };
      say(n ? `${t.name}: ${n} found · click one · ${kbd("←")} ${kbd("→")} step through · ${kbd("Esc")} stop` : `No ${t.what} found on this page · ${kbd("Esc")} stop`);
      announce(n ? `${t.name}. ${n} found. Arrow keys to step through, Enter to add, Escape to stop.` : `No ${t.what} found on this page.`);
      if (!/^[34]d$/.test(tool) || !state.cands.some((el) => el.localName === "canvas")) return;
      return ask({ type: "kz:scene-state" }).then((scenes) => {
        if (scenes !== -1) return;
        // Without the reload the tool still works, with pictures in place of the model.
        const lost = state.items.length;
        say(`Click for pictures only, or get the real 3D model${UI.button({ label: lost ? `Reload and lose ${lost} part${lost === 1 ? "" : "s"}` : "Reload for 3D", act: "scene-reload", title: "Reloads the page so Killitz can read its 3D scene" })}`, true);
      }).catch(() => {});
    });
  }
  function setPicking(on, tool = "pick", later = 0) {
    state.tool = tool;
    state.cands = [];
    setMulti([]);
    cursorStyle.textContent = CURSORS[tool] || CURSORS.media;
    hint.innerHTML = HINTS[tool] || "";
    state.dragStart = null;
    state.dragging = false;
    state.picking = on;
    state.current = null;
    state.trail = [];
    showBox(null);
    // The hint shows for a few seconds when picking starts, then gets out of the way.
    clearTimeout(state.hintTimer);
    hint.classList.toggle("on", on);
    if (on) state.hintTimer = setTimeout(() => hint.classList.remove("on"), 4000);
    drag.style.display = "none";
    showCursor(on, later);
    if (mediaTool()) state.cands = MEDIA.find(tool);
    placeCands();
    renderToolbar();
    if (state.on && !mediaTool()) announce(on && tool === "text" ? "Select the words your note is about. Escape to stop." : on ? "Picking. Point at an element or use the arrow keys, Enter to add, Escape to stop." : "Stopped picking.");
  }

  const block = (e) => {
    if (state.swallowClick && e.type === "click" && !state.passThrough) {
      state.swallowClick = false;
      if (!onOurUi(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (!state.picking || onOurUi(e)) return;
    if (state.passThrough) return; // "Block page interactions" is off: the page gets its clicks too
    // preventDefault on pointer or touch events would suppress the mousedown/mouseup the picker needs,
    // and on mousedown it would stop the words being selected.
    if (!/^(pointer|touch)/.test(e.type) && !(state.tool === "text" && e.type === "mousedown")) e.preventDefault();
    e.stopImmediatePropagation();
  };

  function onMove(e) {
    if (!state.picking || state.busy || state.hoverPaused) return;
    if (state.dragStart) {
      if (state.dragStart.text || state.dragStart.media) return;
      const dx = e.clientX - state.dragStart.x;
      const dy = e.clientY - state.dragStart.y;
      if (!state.dragging && Math.hypot(dx, dy) > 6) state.dragging = true;
      if (state.dragging) {
        Object.assign(drag.style, {
          display: "block",
          left: `${Math.min(e.clientX, state.dragStart.x)}px`,
          top: `${Math.min(e.clientY, state.dragStart.y)}px`,
          width: `${Math.abs(dx)}px`,
          height: `${Math.abs(dy)}px`,
        });
        return;
      }
    }
    if (onOurUi(e) || state.tool === "text") return showBox(null);
    const el = mediaTool() ? MEDIA.at(state.cands, e.clientX, e.clientY) : deepElementFromPoint(e.clientX, e.clientY);
    if (!el && mediaTool()) {
      state.current = null;
      return showBox(null);
    }
    if (el && el !== state.current) {
      state.current = el;
      state.trail = [];
      showBox(el);
    }
  }

  function onDown(e) {
    if (!state.picking || onOurUi(e)) return;
    block(e); // every button: a middle or right press must not reach the page either
    if (e.button !== 0) return;
    // Highlight updates run once per frame; a quick move-and-click must still pick what's under the click,
    // unless it's inside the element you widened to with ↑.
    if (mediaTool()) state.current = MEDIA.at(state.cands, e.clientX, e.clientY);
    else if (!state.edit) {
      const at = deepElementFromPoint(e.clientX, e.clientY);
      if (at && (!state.current || !state.current.contains(at))) {
        state.current = at;
        state.trail = [];
      }
    }
    // Clicking the page while a note is open just closes it (keeping what was typed).
    if (state.edit) {
      state.swallowClick = true;
      setTimeout(() => (state.swallowClick = false), 400);
      return closeEditor(true);
    }
    state.dragStart = { x: e.clientX, y: e.clientY };
    state.dragging = false;
    if (state.tool === "text") state.dragStart = { text: true };
    if (mediaTool()) state.dragStart.media = true;
  }

  function onUp(e) {
    if (!state.picking) return;
    if (onOurUi(e)) {
      // The drag ended on our toolbar: drop it, or the next click would finish a drag from here.
      state.dragStart = null;
      state.dragging = false;
      drag.style.display = "none";
      return;
    }
    block(e);
    if (!state.dragStart || e.button !== 0) return;
    state.swallowClick = true;
    setTimeout(() => (state.swallowClick = false), 400);
    const start = state.dragStart;
    state.dragStart = null;
    drag.style.display = "none";
    if (start.text) return void setTimeout(addSelectedText); // the selection settles after mouseup
    if (!state.dragging) {
      if ((e.shiftKey || state.multi.length) && state.tool !== "apply") return toggleMulti(state.current);
      return addElement(state.current, start.media ? { focus: state.tool } : {});
    }
    state.dragging = false;
    const rect = {
      left: Math.min(start.x, e.clientX),
      top: Math.min(start.y, e.clientY),
      right: Math.max(start.x, e.clientX),
      bottom: Math.max(start.y, e.clientY),
    };
    let el = deepElementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
    while (el && el !== document.body) {
      const r = el.getBoundingClientRect();
      if (r.left <= rect.left + 2 && r.top <= rect.top + 2 && r.right >= rect.right - 2 && r.bottom >= rect.bottom - 2) break;
      el = parentOf(el);
    }
    el ||= document.body;
    const r = el.getBoundingClientRect();
    // A box drawn around (nearly) the whole element is just that element.
    const whole = (rect.right - rect.left) * (rect.bottom - rect.top) >= r.width * r.height * 0.85;
    addElement(el, whole ? {} : { kind: "region", spot: ANN.relativeRegion(rect, r) });
  }

  function toggleMulti(el) {
    if (!el || el === document.documentElement || state.busy) return;
    setMulti(state.multi.includes(el) ? state.multi.filter((x) => x !== el) : [...state.multi, el]);
  }
  async function finishMulti() {
    const els = state.multi;
    setMulti([]);
    if (els.length === 1) return addElement(els[0]);
    const group = `g${++seq}`;
    let last = null;
    for (const el of els) last = (await addElement(el, { kind: "group", group, silent: true })) || last;
    if (last) openEditor(last, true);
  }

  function addSelectedText() {
    const sel = getSelection();
    const text = sel?.toString().trim();
    if (!text || !sel.rangeCount || state.busy) return;
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || host.contains(el)) return;
    const spot = ANN.relativeRegion(range.getBoundingClientRect(), el.getBoundingClientRect());
    sel.removeAllRanges(); // or the highlight would be in the screenshot
    addElement(el, { kind: "text", selectedText: text, spot });
  }

  const typing = (e) => {
    const t = e.composedPath()[0];
    return t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.tagName === "SELECT" || t.isContentEditable);
  };

  function onKey(e) {
    if (!state.on || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (state.edit) return closeEditor(false);
      if (typing(e)) return e.composedPath()[0].blur();
      if (state.menu) return closeMenu(true);
      if (state.multi.length) return setMulti([]);
      if (state.looking) return stopLooking();
      if (state.picking) return setPicking(false);
      if (!state.collapsed) return morphToolbar(() => (state.collapsed = true));
      return turnOff();
    }
    if (typing(e)) return;
    const path = e.composedPath();
    const toolbar = shadow.querySelector(".toolbar");
    if (path.includes(toolbar) && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      // Toolbar: arrow keys move between buttons (WAI-ARIA toolbar pattern).
      e.preventDefault();
      e.stopImmediatePropagation();
      const btns = [...toolbar.querySelectorAll("button:not(:disabled)")];
      const i = btns.indexOf(shadow.activeElement);
      const next = e.key === "Home" ? 0 : e.key === "End" ? btns.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + btns.length) % btns.length;
      return btns[next]?.focus();
    }
    if (state.picking && state.multi.length && e.key === "Enter" && !path.includes(host)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return finishMulti();
    }
    if (mediaTool() && !path.includes(host) && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Enter") return void (state.current && addElement(state.current, { focus: state.tool }));
      const list = state.cands.filter(isVisible);
      if (!list.length) return;
      const i = list.indexOf(state.current);
      const back = e.key === "ArrowLeft" || e.key === "ArrowUp";
      return focusCurrent(list[i < 0 ? 0 : (i + (back ? -1 : 1) + list.length) % list.length]);
    }
    if (state.picking && state.tool === "pick" && !path.includes(host) && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) {
      // Keyboard picking: start at the middle of the screen, then walk the page.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!state.current) {
        state.trail = [];
        return focusCurrent(deepElementFromPoint(innerWidth / 2, innerHeight / 2) || document.body.firstElementChild);
      }
      if (e.key === "Enter") return addElement(state.current);
      let next = null;
      if (e.key === "ArrowUp") {
        next = parentOf(state.current);
        if (next && next !== document.documentElement) state.trail.push(state.current);
      } else if (e.key === "ArrowDown") next = state.trail.pop() || firstVisible([...state.current.children]);
      else if (e.key === "ArrowRight") next = siblingVisible(state.current, "nextElementSibling");
      else next = siblingVisible(state.current, "previousElementSibling");
      if (next && next !== document.documentElement) focusCurrent(next, e.key === "ArrowUp" || e.key === "ArrowDown");
      return;
    }
    const map = { w: "site", d: "design", v: "pick", t: "text", n: "copy-notes", s: "send", c: "copy-prompt", k: "copy-code", r: "copy-react", g: "copy-svg", i: "copy-image", j: "copy-json", u: "undo", f: "focus", b: "apply", m: "recreate", q: "review", "?": "help", a: "assets", p: "pause", h: "markers", l: "parts", ",": "settings", ...Object.fromEntries(Object.entries(MEDIA.TOOLS).map(([id, t]) => [t.key, `media-${id}`])) };
    const act = map[e.key.toLowerCase()];
    if (act && !isOff(act)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      run(act);
    }
  }

  const isVisible = (el) => {
    if (!el || el === host) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const firstVisible = (list) => list.find(isVisible) || null;
  function siblingVisible(el, dir) {
    for (let s = el[dir]; s; s = s[dir]) if (isVisible(s)) return s;
    return null;
  }
  function focusCurrent(el, keepTrail = false) {
    if (!el) return;
    if (!keepTrail) state.trail = [];
    state.current = el;
    el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduceMotion() ? "auto" : "smooth" });
    requestAnimationFrame(() => showBox(el));
    announce(`${describe(el)}. Enter to add.`);
  }

  for (const t of ["click", "auxclick", "dblclick", "pointerdown", "pointerup", "contextmenu", "dragstart"]) window.addEventListener(t, block, true);
  for (const t of ["touchstart", "touchend"]) window.addEventListener(t, block, { capture: true, passive: true });
  window.addEventListener("mousedown", onDown, true);
  window.addEventListener("mouseup", onUp, true);
  // One highlight update per frame, however fast the pointer moves.
  let moveEv = null;
  window.addEventListener(
    "mousemove",
    (e) => {
      if (state.dragStart) return onMove(e); // drags stay immediate
      if (!moveEv) requestAnimationFrame(() => {
        const ev = moveEv;
        moveEv = null;
        if (ev) onMove(ev);
      });
      moveEv = e;
    },
    { capture: true, passive: true },
  );
  window.addEventListener("keydown", onKey, true);
  window.addEventListener(
    "scroll",
    () => {
      if (state.picking && state.current && !state.busy && !state.hoverPaused) showBox(state.current);
      placeMarkers();
      placeCands();
      placeReview();
    },
    { capture: true, passive: true },
  );
  window.addEventListener("resize", () => (placeMarkers(), placeCands()), { passive: true });
  // Nothing that happens in our UI bubbles into the page: its shortcuts, click-outside handlers and focus traps
  // would otherwise react to it. (A page listener in the capture phase still sees that our host was the target.)
  for (const t of ["click", "auxclick", "dblclick", "contextmenu", "pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "keydown", "keyup", "keypress", "beforeinput", "input", "focusin", "focusout", "paste", "copy", "cut"])
    host.addEventListener(t, (e) => e.stopPropagation(), { passive: true });

  // ---------- screenshot: scroll, capture the viewport, crop and stitch ----------
  async function screenshot(el) {
    const dpr = devicePixelRatio || 1;
    const startX = scrollX;
    const startY = scrollY;
    const r0 = el.getBoundingClientRect();
    const docTop = r0.top + scrollY;
    const height = Math.min(r0.height, 12000);
    const left = Math.max(0, r0.left);
    const width = Math.min(r0.right, innerWidth) - left;
    if (width <= 0 || height <= 0) throw new Error("The element has no visible area.");
    const clipped = r0.left < 0 || r0.right > innerWidth + 1;

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");

    ui.classList.add("shooting");
    // Fixed and sticky bars from elsewhere on the page (a site header, a cookie banner) would sit on top of
    // the part in every stitched frame: hide them while shooting.
    const covers = [];
    for (const x of document.querySelectorAll("body *")) {
      if (x === host || x.contains(el) || el.contains(x)) continue;
      // A page-wide WebGL canvas or background video is content behind the part, not a bar on top of it.
      if (x.localName === "canvas" || x.localName === "video" || x.querySelector("canvas, video")) continue;
      const pos = getComputedStyle(x).position;
      if (pos !== "fixed" && pos !== "sticky") continue;
      covers.push([x, x.style.getPropertyValue("visibility"), x.style.getPropertyPriority("visibility")]);
      x.style.setProperty("visibility", "hidden", "important");
    }
    // Sidebars and bars inside the part that stick while scrolling would be photographed again in every frame.
    const sticks = height <= innerHeight ? [] : [...el.querySelectorAll("*")].filter((x) => {
      if (!/^(sticky|fixed)$/.test(getComputedStyle(x).position)) return false;
      const b = x.getBoundingClientRect();
      return b.width < Math.max(r0.width, innerWidth) * 0.5 || b.height < 160;
    });
    try {
      let y = height <= innerHeight ? docTop - Math.max(0, (innerHeight - height) / 2) : docTop;
      let first = true;
      for (;;) {
        window.scrollTo({ left: startX, top: y, behavior: "instant" });
        await frames();
        await sleep(first ? 120 : 550); // captureVisibleTab allows ~2 calls a second
        first = false;
        const res = await ask({ type: "kz:capture-visible" });
        if (!res?.dataUrl) throw new Error(res?.error || "Screenshot failed.");
        const img = await loadImage(res.dataUrl);
        const r = el.getBoundingClientRect();
        const visTop = Math.max(0, r.top);
        const visBottom = Math.min(innerHeight, r.bottom);
        const destY = visTop - r.top;
        const sh = Math.min(visBottom - visTop, height - destY);
        if (sh > 0) {
          const scale = img.width / innerWidth;
          // Whole pixels only: a cut between two pixels would blur every letter.
          const px = Math.round;
          ctx.drawImage(img, px(left * scale), px(visTop * scale), px(width * scale), px(sh * scale), 0, px(destY * dpr), px(width * dpr), px(sh * dpr));
        }
        const done = r.top + height <= innerHeight + 1 || scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
        if (done || height <= innerHeight) break;
        for (const x of sticks.splice(0)) {
          covers.push([x, x.style.getPropertyValue("visibility"), x.style.getPropertyPriority("visibility")]);
          x.style.setProperty("visibility", "hidden", "important");
        }
        y = scrollY + innerHeight;
      }
    } finally {
      for (const [x, v, prio] of covers) {
        if (v) x.style.setProperty("visibility", v, prio);
        else x.style.removeProperty("visibility");
      }
      window.scrollTo({ left: startX, top: startY, behavior: "instant" });
      ui.classList.remove("shooting");
    }
    let url = canvas.toDataURL("image/png");
    if (url.length > 8_000_000) url = canvas.toDataURL("image/jpeg", 0.9);
    return { url, clipped };
  }

  /** A picture of a WebGL canvas alone, without the text and panels in front of it. */
  async function canvasStill(cv) {
    const startY = scrollY;
    const b = cv.getBoundingClientRect();
    window.scrollTo({ left: scrollX, top: b.top + scrollY - Math.max(0, (innerHeight - b.height) / 2), behavior: "instant" });
    try {
      const dpr = devicePixelRatio || 1;
      const copy = Object.assign(document.createElement("canvas"), { width: Math.round(b.width * dpr), height: Math.round(b.height * dpr) });
      const ctx = copy.getContext("2d", { willReadFrequently: true });
      // The page's own frame callbacks run before this one, so what they drew is still in the buffer.
      for (let i = 0; i < 8; i++) {
        await Promise.race([new Promise((r) => requestAnimationFrame(r)), sleep(200)]);
        try {
          ctx.drawImage(cv, 0, 0, copy.width, copy.height);
          const small = Object.assign(document.createElement("canvas"), { width: 32, height: 32 }).getContext("2d");
          small.drawImage(copy, 0, 0, 32, 32);
          if (small.getImageData(0, 0, 32, 32).data.some((v, k) => k % 4 === 3 && v)) return copy.toDataURL("image/png");
        } catch {
          break; // drawn with images from another site: it can't be read
        }
      }
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`*,*::before,*::after{visibility:hidden!important}[data-kz-still]{visibility:visible!important}canvas[data-kz-still]{opacity:1!important}`);
      const shown = [];
      for (let e = cv; e; e = e.parentElement) shown.push(e);
      shown.forEach((e) => e.setAttribute("data-kz-still", ""));
      document.adoptedStyleSheets.push(sheet);
      try {
        await sleep(60);
        return (await screenshot(cv)).url;
      } finally {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== sheet);
        shown.forEach((e) => e.removeAttribute("data-kz-still"));
      }
    } finally {
      window.scrollTo({ left: scrollX, top: startY, behavior: "instant" });
    }
  }

  // True when an image is (almost) one flat color.
  async function blankImage(src) {
    try {
      const img = await loadImage(src);
      const c = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 64, 64);
      const d = ctx.getImageData(0, 0, 64, 64).data;
      let min = 255, max = 0;
      for (let i = 0; i < d.length; i += 4) {
        const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      return max - min < 6;
    } catch {
      return false;
    }
  }
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Couldn't read the screenshot."));
      img.src = src;
    });
  }

  // ---------- capture ----------
  // Capture the element at rest: the pointer is usually over it (you just clicked it), so cover
  // the page with a transparent shield to end :hover, drop the picker's cursor, and wait for the
  // hover-out transitions to finish before reading styles or taking the screenshot.
  const phase = (text) => {
    if (!state.busy || state.busy.startsWith("Scanning")) return;
    state.busy = text;
    renderStatus();
  };
  // While we scroll a page, a script that opens another page at the end of the scroll (a hand-off) would unload
  // it mid-capture. Cancel such navigations and remember where they wanted to go.
  let navDepth = 0;
  const onNavigate = (e) => {
    if (!e.cancelable || e.hashChange || e.navigationType === "traverse" || e.userInitiated) return;
    let dest;
    try {
      dest = new URL(e.destination.url);
    } catch {
      return;
    }
    if (dest.href.split("#")[0] === location.href.split("#")[0]) return;
    e.preventDefault();
    const max = document.documentElement.scrollHeight - innerHeight;
    state.blockedNav ||= { url: dest.href, at: Math.round(scrollY), atEnd: scrollY >= max - innerHeight * 0.5 };
  };
  function guardNavigation(on) {
    if (!window.navigation) return;
    navDepth += on ? 1 : -1;
    if (on && navDepth === 1) navigation.addEventListener("navigate", onNavigate);
    if (!on && navDepth === 0) navigation.removeEventListener("navigate", onNavigate);
  }
  const handoffOf = () => {
    const b = state.blockedNav;
    state.blockedNav = null;
    return b ? { url: b.url, at: b.at, atEnd: b.atEnd } : null;
  };

  // One frame of the visible window, with our UI hidden.
  async function viewportFrame() {
    ui.classList.add("shooting");
    try {
      await frames();
      const res = await ask({ type: "kz:capture-visible" });
      if (!res?.dataUrl) throw new Error(res?.error || "Screenshot failed.");
      return await loadImage(res.dataUrl);
    } finally {
      ui.classList.remove("shooting");
    }
  }
  function cropFrame(img, r, maxW = 640) {
    const k = img.width / innerWidth;
    const s = Math.min(1, maxW / Math.max(1, r.width));
    const c = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(r.width * s)), height: Math.max(1, Math.round(r.height * s)) });
    c.getContext("2d").drawImage(img, r.left * k, r.top * k, r.width * k, r.height * k, 0, 0, c.width, c.height);
    return c;
  }
  // Share of pixels that differ between two frames (64×64, grayscale).
  function frameDiff(a, b) {
    const g = (cv) => {
      const c = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(cv, 0, 0, 64, 64);
      return x.getImageData(0, 0, 64, 64).data;
    };
    const p = g(a), q = g(b);
    let n = 0;
    for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] + p[i + 1] + p[i + 2] - q[i] - q[i + 1] - q[i + 2]) > 36) n++;
    return n / 4096;
  }

  /** A photo of one element as the window shows it, for pictures that can't be read directly. */
  async function shootElement(el) {
    let r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) {
      window.scrollTo({ left: scrollX, top: r.top + scrollY - Math.max(0, (innerHeight - r.height) / 2), behavior: "instant" });
      await sleep(200);
      r = el.getBoundingClientRect();
    }
    if (r.width < 1 || r.bottom <= 0 || r.top >= innerHeight) return null;
    return cropFrame(await viewportFrame(), r);
  }

  // Animated canvases (render loops, Rive, shaders, page-wide WebGL): capture multiple frames and a timestamped
  // contact sheet so the AI sees the actual motion progression instead of a single static still.
  function canvasSheet(shots, gapMs) {
    const w = Math.min(320, shots[0].width);
    const h = Math.max(1, Math.round((w * shots[0].height) / Math.max(1, shots[0].width)));
    const cols = Math.min(3, shots.length), rows = Math.ceil(shots.length / cols), gap = 8, line = 20;
    const c = Object.assign(document.createElement("canvas"), { width: cols * (w + gap) + gap, height: rows * (h + line + gap) + gap });
    const x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    x.font = "600 13px ui-monospace, Menlo, monospace";
    x.textBaseline = "middle";
    shots.forEach((s, i) => {
      const left = gap + (i % cols) * (w + gap), top = gap + Math.floor(i / cols) * (h + line + gap);
      x.drawImage(s, left, top, w, h);
      x.fillStyle = "#111";
      x.fillText(`${i + 1} · ${((i * gapMs) / 1000).toFixed(2)}s`, left, top + h + line / 2);
    });
    return c.toDataURL("image/jpeg", 0.85);
  }
  async function canvasMotion(el, capsule) {
    const media = (capsule.media || []).filter((m) => m.kind === "canvas" && m.w >= 40 && m.h >= 40).slice(0, 4);
    if (!media.length) return;
    const canvases = [...(el.localName === "canvas" ? [el] : []), ...el.querySelectorAll("canvas"), ...(media.some((m) => m.overlay) ? document.querySelectorAll("canvas") : [])];
    for (const m of media) {
      const cv = window.KZEngine.mediaElement?.(m) || canvases.find((c) => {
        const r = c.getBoundingClientRect();
        return Math.abs(r.width - m.w) <= 2 && Math.abs(r.height - m.h) <= 2;
      });
      if (!cv) continue;
      let r = cv.getBoundingClientRect();
      if (!m.overlay && !pageLocked() && (r.top < 0 || r.bottom > innerHeight)) {
        window.scrollTo({ left: scrollX, top: r.top + scrollY - Math.max(0, (innerHeight - r.height) / 2), behavior: "instant" });
        await sleep(300);
        r = cv.getBoundingClientRect();
      }
      const left = Math.max(0, r.left), top = Math.max(0, r.top);
      const right = Math.min(innerWidth, r.right), bottom = Math.min(innerHeight, r.bottom);
      if (right - left < 20 || bottom - top < 20) continue;
      const cropRect = { left, top, width: right - left, height: bottom - top };
      const gapMs = 520; // captureVisibleTab allows ~2 calls a second
      const shots = [];
      for (let k = 0; k < 4; k++) {
        if (k) await sleep(gapMs);
        shots.push(cropFrame(await viewportFrame(), cropRect, 480));
        // Early stop after 2 frames if completely static (saves 1s on static canvases).
        if (k === 1 && frameDiff(shots[0], shots[1]) <= 0.005) {
          await sleep(gapMs);
          shots.push(cropFrame(await viewportFrame(), cropRect, 480));
          break;
        }
      }
      let change = 0;
      for (let k = 1; k < shots.length; k++) change = Math.max(change, frameDiff(shots[k - 1], shots[k]));
      m.motion = { changed: Math.round(change * 100), animated: change > 0.01, frameGapMs: gapMs, frames: shots.length };
      if (m.motion.animated) {
        m.frames = shots.map((c) => c.toDataURL("image/jpeg", 0.85));
        m.sheet = canvasSheet(shots, gapMs);
        m.clip ||= { frames: shots.length, duration: Math.round(((shots.length - 1) * gapMs) / 10) / 100, keyTimes: shots.map((_, i) => Math.round((i * gapMs) / 10) / 100) };
      }
    }
  }

  // A tall block that is (nearly) empty in the HTML but drives fixed or sticky visuals while it scrolls by
  // (a scroll story over a canvas): sample what is on screen at several points along it.
  const looksEmptyTall = (el) => {
    const cs = getComputedStyle(el);
    if (cs.position === "absolute" || cs.position === "fixed" || cs.pointerEvents === "none") return false;
    const r = el.getBoundingClientRect();
    if (r.height < innerHeight * 3) return false;
    const text = (el.innerText || "").replace(/\s+/g, " ").trim();
    const media = [...el.querySelectorAll("img, video, canvas, svg")].filter((x) => x.getBoundingClientRect().width > 40).length;
    if (text.length >= 160 || media > 1) return false;
    // Only treat as a scroll story when a large canvas or sticky/fixed stage actually exists to be driven.
    const candidates = [...document.querySelectorAll("canvas, video"), ...el.querySelectorAll("*")].slice(0, 120);
    return candidates.some((node) => {
      if (node === host || host.contains(node)) return false;
      const ncs = getComputedStyle(node);
      if (ncs.display === "none" || ncs.visibility === "hidden" || +ncs.opacity < 0.05) return false;
      const nr = node.getBoundingClientRect();
      if (node.localName === "canvas" && nr.width * nr.height >= innerWidth * innerHeight * 0.25) return true;
      return (ncs.position === "sticky" || ncs.position === "fixed") && nr.width >= innerWidth * 0.3 && nr.height >= innerHeight * 0.3;
    });
  };
  function screenText() {
    const out = [];
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && out.length < 60; n = walker.nextNode()) {
      const t = n.textContent.replace(/\s+/g, " ").trim();
      const p = n.parentElement;
      if (t.length < 2 || !p || host.contains(p) || seen.has(t) || /^(script|style|noscript)$/i.test(p.localName)) continue;
      const r = p.getBoundingClientRect();
      if (r.width < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const cs = getComputedStyle(p);
      if (cs.visibility === "hidden" || +cs.opacity < 0.05) continue;
      seen.add(t);
      out.push(t.slice(0, 160));
    }
    return out;
  }
  async function sampleChapters(el) {
    const top = el.getBoundingClientRect().top + scrollY;
    const h = el.getBoundingClientRect().height;
    const n = Math.max(4, Math.min(10, Math.round(h / innerHeight / 4)));
    const chapters = [];
    for (let k = 0; k < n; k++) {
      const y = top + Math.max(0, h - innerHeight) * ((k + 0.5) / n);
      window.scrollTo({ left: scrollX, top: y, behavior: "instant" });
      phase(`Sampling scroll story ${k + 1} of ${n}…`);
      await frames();
      await sleep(k ? 520 : 400);
      const img = await viewportFrame();
      chapters.push({ at: Math.round(((k + 0.5) / n) * 100), y: Math.round(y - top), text: screenText(), frame: cropFrame(img, { left: 0, top: 0, width: innerWidth, height: innerHeight }, 560) });
    }
    // Text on every chapter (a site header) isn't chapter content.
    const everywhere = chapters.length > 1 ? chapters[0].text.filter((t) => chapters.every((c) => c.text.includes(t))) : [];
    for (const c of chapters) c.text = c.text.filter((t) => !everywhere.includes(t)).slice(0, 25);
    return chapters;
  }
  // Chapter frames in a 2-column grid: the part's image when its own HTML is empty.
  function chapterSheet(chapters) {
    const w = chapters[0].frame.width, hh = chapters[0].frame.height, gap = 12, cols = 2;
    const rows = Math.ceil(chapters.length / cols);
    const c = Object.assign(document.createElement("canvas"), { width: cols * w + gap, height: rows * hh + (rows - 1) * gap });
    const x = c.getContext("2d");
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, c.width, c.height);
    chapters.forEach((ch, i) => x.drawImage(ch.frame, (i % cols) * (w + gap), Math.floor(i / cols) * (hh + gap)));
    return c.toDataURL("image/jpeg", 0.85);
  }

  async function captureEl(el, level = state.level, recorded, focus) {
    // A motion pass still running (hover probe) must finish before we read this element's resting styles.
    await state.motionQueue;
    guardNavigation(true);
    shield.style.display = "block";
    cursorStyle.remove();
    const startX = scrollX;
    const startY = scrollY;
    try {
      // Sections off screen (a page scan) are often still waiting for their scroll-in reveal:
      // bring each one into view first so its DOM is read in its shown state.
      let r = el.getBoundingClientRect();
      let rec = recorded || null;
      if (pageLocked() && (r.bottom > innerHeight + 1 || r.top < -1) && (state.virtual ||= findVirtualScroller())?.contains(el)) {
        phase("Scrolling to it…");
        await virtualScrollTo(el);
        r = el.getBoundingClientRect();
      } else if (recorded) {
        // A page scan already recorded the motion in one pass; just bring the section back into view.
        window.scrollTo({ left: startX, top: r.top + scrollY, behavior: "instant" });
        await frames();
        await sleep(200);
      } else if (r.bottom > innerHeight + 1) {
        phase("Recording scroll motion…");
        rec = await recordReveal(el);
      }
      else if (r.bottom < 0) {
        window.scrollTo({ left: startX, top: r.top + scrollY, behavior: "instant" });
        await frames();
        await sleep(700);
      }
      await frames();
      // A pick has the pointer over the element: give its hover-out a moment (a scan never hovers).
      if (!recorded) await sleep(150);
      await window.KZEngine.settle(el);
      phase("Reading styles…");
      const capsule = await window.KZEngine.capture(el, level, ask, { reveal: rec?.reveal, scrubCurves: rec?.scrubCurves, cssStarted: rec?.cssStarted, deferMotion: true });
      if (rec?.scene) capsule.warnings.push(rec.scene);
      if (rec?.texts?.length)
        capsule.warnings.push(
          `Text shown while scrolling through this part that the HTML above (its end state) doesn't have; put it back in the same scroll sequence:\n${rec.texts.map((t) => `  - “${t}”`).join("\n")}`,
        );
      phase("Taking the screenshot…");
      const shot = await screenshot(el);
      // A blank shot over a page-wide canvas: this part's visuals are drawn by WebGL, not by its HTML.
      if (await blankImage(shot.url)) {
        const scene = [...document.querySelectorAll("canvas")].find((cv) => {
          const cr = cv.getBoundingClientRect();
          return cr.width * cr.height >= innerWidth * innerHeight * 0.6;
        });
        capsule.warnings.push(
          scene
            ? `The screenshot of this part is blank: what shows here is drawn by the page-wide WebGL canvas (\`${window.KZEngine.shortSelector(scene)}\`), and its HTML only holds the layout and text. Rebuild the visuals in the shared scene, in sync with this part's scroll position.`
            : "The screenshot of this part is blank: its content probably only appears while scrolling or after an interaction. Take its look from the HTML and CSS.",
        );
      }
      if (shot.clipped) capsule.warnings.push("The element is wider than the window, so the screenshot only shows the visible part.");
      // Canvases that read back blank (WebGL): read one right after it draws, or photograph it with the rest hidden.
      for (const m of capsule.media || []) {
        if (m.kind !== "canvas" || m.still || m.overlay || m.w < 2 || m.h < 2) continue;
        const at = el.getBoundingClientRect();
        const near = (a, b) => Math.abs(a - b) <= 2;
        const cv = [...el.querySelectorAll("canvas"), ...(el.localName === "canvas" ? [el] : [])].find((c) => {
          const b = c.getBoundingClientRect();
          return near(b.left - at.left, m.x) && near(b.top - at.top, m.y) && near(b.width, m.w) && near(b.height, m.h);
        });
        if (cv) m.still = await canvasStill(cv).catch(() => "");
      }
      // A page-wide canvas behind the part: its still is this part's area of the screenshot.
      const blankCanvases = (capsule.media || []).filter((m) => m.kind === "canvas" && !m.still && m.w > 0 && m.h > 0);
      if (blankCanvases.length) {
        try {
          const img = await loadImage(shot.url);
          const k = img.width / Math.max(1, capsule.selection.box.w);
          for (const m of blankCanvases) {
            const c = document.createElement("canvas");
            c.width = Math.max(1, Math.round(m.w * k));
            c.height = Math.max(1, Math.round(m.h * k));
            c.getContext("2d").drawImage(img, m.x * k, m.y * k, m.w * k, m.h * k, 0, 0, c.width, c.height);
            m.still = c.toDataURL("image/png");
            m.stillFrom = "screenshot";
          }
        } catch {}
      }
      let screenshotUrl = shot.url;
      let chapterFrames = null;
      if (!pageLocked() && looksEmptyTall(el)) {
        const chapters = await sampleChapters(el).catch(() => []);
        if (chapters.length) {
          capsule.chapters = chapters.map(({ at, y, text }) => ({ at, y, text }));
          chapterFrames = chapters.map((c) => c.frame.toDataURL("image/jpeg", 0.85));
          screenshotUrl = chapterSheet(chapters);
        }
      }
      phase("Checking canvas motion…");
      await canvasMotion(el, capsule).catch(() => {});
      if (level !== "lite") await MEDIA.details(el, capsule, { ask, shoot: shootElement, elementOf: window.KZEngine.mediaElement, still: focus === "3d", onStep: phase }).catch(() => {});
      if (focus) capsule.focus = { tool: focus, name: MEDIA.TOOLS[focus].name, what: MEDIA.TOOLS[focus].focus };
      if (!state.scanning) {
        const h = handoffOf();
        if (h) capsule.handoff = h;
      }
      return { capsule, screenshot: screenshotUrl, frames: chapterFrames };
    } finally {
      guardNavigation(false);
      window.scrollTo({ left: startX, top: startY, behavior: "instant" });
      shield.style.display = "none";
      if (state.picking) (document.head || document.documentElement).appendChild(cursorStyle);
    }
  }

  // Scroll reveals, whatever drives them (GSAP, Motion, AOS, IntersectionObserver + CSS classes): note how each
  // element looks below the fold, scroll it in like a reader would, and record what changed and when.
  const REVEAL_PROPS = ["opacity", "transform", "translate", "scale", "rotate", "filter", "clip-path", "visibility"];
  const readableValue = (v) => {
    const m = v.match(/^matrix\(([^)]+)\)$/);
    if (!m) return v;
    const [a, b, c, d, e, f] = m[1].split(",").map(Number);
    const parts = [];
    if (Math.abs(e) >= 0.5 || Math.abs(f) >= 0.5) parts.push(`translate(${+e.toFixed(2)}px, ${+f.toFixed(2)}px)`);
    if (Math.abs(b) < 1e-6 && Math.abs(c) < 1e-6) {
      if (Math.abs(a - 1) > 1e-3 || Math.abs(d - 1) > 1e-3) parts.push(a === d ? `scale(${+a.toFixed(3)})` : `scale(${+a.toFixed(3)}, ${+d.toFixed(3)})`);
    } else parts.push(`rotate(${Math.round((Math.atan2(b, a) * 180) / Math.PI)}deg)`);
    return parts.join(" ") || "none";
  };
  // One reader-style pass down the page for all the roots (a page scan), so a section's reveal isn't spent
  // by the previous section's pass. Returns one result per root.
  async function recordRevealAll(roots) {
    const read = (e) => {
      const cs = getComputedStyle(e);
      return REVEAL_PROPS.map((p) => readableValue(cs.getPropertyValue(p)));
    };
    // CSS animations (marquees, letter slides started by a class) are already in the styles; only note that they start on scroll.
    const cssAnimated = (e) =>
      (e.getAnimations?.() || []).some((a) => typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation && ["running", "pending"].includes(a.playState));
    const serializeWaapi = (a) => {
      const eff = a.effect;
      if (!eff?.getKeyframes) return null;
      const fs = eff.getKeyframes();
      if (!fs.length) return null;
      const t = eff.getTiming();
      const kebab = (p) => p.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
      const steps = fs.map((f) => {
        const pct = Math.round((f.offset ?? f.computedOffset ?? 0) * 100);
        const decls = Object.entries(f)
          .filter(([p]) => !["offset", "computedOffset", "easing", "composite"].includes(p))
          .map(([p, v]) => `${kebab(p)}: ${p === "transform" ? readableValue(String(v)) : v}`)
          .join("; ");
        return `  ${pct}% { ${decls}${f.easing && f.easing !== "linear" ? `; animation-timing-function: ${f.easing}` : ""} }`;
      }).join("\n");
      const dur = typeof t.duration === "number" ? Math.round(t.duration) : null;
      const iters = t.iterations === Infinity ? "infinite" : t.iterations;
      return {
        duration: dur,
        easing: t.easing && t.easing !== "linear" ? t.easing : "",
        keyframes: `@keyframes __NAME__ {\n${steps}\n}`,
        animation: `__NAME__ ${dur ? `${dur}ms` : "1s"} ${t.easing || "ease"} ${Math.round(t.delay || 0)}ms ${iters} ${t.direction} ${t.fill}`,
      };
    };
    // Text seen along the way: pinned scroll stories swap their copy as you scroll.
    const lines = (t) => (t || "").split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => s.split(" ").length >= 2 && s.length >= 8);
    const recs = roots.map((el) => {
      const els = [el, ...el.querySelectorAll("*")].filter((e) => !(e instanceof SVGElement) || e.localName === "svg").slice(0, 600);
      return {
        el,
        els,
        before: els.map(read),
        lastVal: els.map(read),
        firstChange: new Array(els.length).fill(null),
        lastChange: new Array(els.length).fill(null),
        distinctVals: els.map(() => new Set()),
        midSample: new Array(els.length).fill(null),
        waapi: new Array(els.length).fill(null),
        animatedBefore: new Set(els.filter(cssAnimated)),
        priorWaapi: els.map((e) => new Set(e.getAnimations?.() || [])),
        startedCss: new Set(),
        seenText: new Set(),
        sticky: [...el.querySelectorAll("*")].find((e) => getComputedStyle(e).position === "sticky" && e.getBoundingClientRect().height >= innerHeight * 0.6),
      };
    });
    const t0 = performance.now();
    const poll = () => {
      const now = performance.now() - t0;
      for (const r of recs) {
        const box = r.el.getBoundingClientRect();
        if (box.bottom < -innerHeight || box.top > innerHeight * 2) continue; // far away: nothing to see yet
        r.els.forEach((e, i) => {
          const cur = read(e);
          if (cur.some((v, k) => v !== r.before[i][k])) {
            if (r.firstChange[i] === null) r.firstChange[i] = now;
            if (cur.some((v, k) => v !== r.lastVal[i][k])) {
              r.lastChange[i] = now;
              r.lastVal[i] = cur;
              const sig = cur.join("|");
              if (r.distinctVals[i].size < 10) r.distinctVals[i].add(sig);
              if (!r.midSample[i] && r.distinctVals[i].size === 2) r.midSample[i] = cur;
            }
          }
          if (!r.waapi[i]) {
            const spawned = (e.getAnimations?.() || []).find((a) => !r.priorWaapi[i].has(a) && !(typeof CSSTransition !== "undefined" && a instanceof CSSTransition) && !(typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) && a.effect?.getKeyframes);
            if (spawned) r.waapi[i] = serializeWaapi(spawned);
          }
          if (!r.animatedBefore.has(e) && !r.startedCss.has(e) && cssAnimated(e)) r.startedCss.add(e);
        });
        if (box.bottom > 0 && box.top < innerHeight) for (const l of lines(r.el.innerText)) if (r.seenText.size < 200) r.seenText.add(l);
      }
    };
    const tops = roots.map((el) => el.getBoundingClientRect().top + scrollY);
    const first = tops[0];
    const last = roots[roots.length - 1].getBoundingClientRect();
    const from = Math.max(0, Math.min(...tops) - innerHeight);
    const to = Math.max(...tops) + Math.max(0, last.height - innerHeight * 0.5);
    const step = roots.length > 1 ? innerHeight * 0.5 : Math.max(innerHeight * 0.5, (to - from) / 16);
    let nextTop = 0;
    for (let y = from + step; y < to + step; y += step) {
      const at = Math.min(y, to);
      window.scrollTo({ left: scrollX, top: at, behavior: "instant" });
      await frames();
      await sleep(80);
      poll();
      // Linger a moment as each section arrives, for reveals with a delay.
      const sorted = [...tops].sort((p, q) => p - q);
      while (nextTop < sorted.length && sorted[nextTop] <= at + innerHeight * 0.5) {
        nextTop++;
        if (roots.length > 1)
          for (let k = 0; k < 6; k++) {
            await sleep(70);
            poll();
          }
      }
    }
    if (roots.length === 1) window.scrollTo({ left: scrollX, top: first, behavior: "instant" });
    const end = performance.now() + (roots.length === 1 ? 1500 : 700);
    while (performance.now() < end) {
      await sleep(70);
      poll();
    }
    return recs.map(({ el, els, before, firstChange, lastChange, distinctVals, midSample, waapi, animatedBefore, startedCss, seenText, sticky }) => {
      const changedTimes = firstChange.filter((t) => t !== null);
      const start = changedTimes.length ? Math.min(...changedTimes) : 0;
      const out = new Map();
      const index = new Map(els.map((e, i) => [e, i]));
      const afters = els.map(read);
      els.forEach((e, i) => {
        if (firstChange[i] === null || out.size >= 120) return;
        if (animatedBefore.has(e) || startedCss.has(e)) return;
        const after = afters[i];
        const pi = index.get(e.parentElement);
        const changes = REVEAL_PROPS.flatMap((p, k) => {
          if (after[k] === before[i][k]) return [];
          // visibility is inherited: a child flipping with its parent isn't a change of its own.
          if (p === "visibility" && pi !== undefined && afters[pi][k] === after[k] && before[pi][k] === before[i][k]) return [];
          return [`${p} ${before[i][k]} → ${after[k]}`];
        });
        if (!changes.length) return;
        const cs = getComputedStyle(e);
        const td = parseFloat(cs.transitionDuration) || 0;
        const cssDur = td > 0.01 ? Math.round(td * 1000) : 0;
        const cssEase = td > 0.01 && cs.transitionTimingFunction ? cs.transitionTimingFunction.split(",")[0].trim() : "";
        const measuredDur = lastChange[i] !== null && lastChange[i] > firstChange[i] + 40 ? Math.round(lastChange[i] - firstChange[i]) : 0;
        const scrubbed = distinctVals[i].size >= 4 && !cssDur && !waapi[i];
        const mid = midSample[i]
          ? REVEAL_PROPS.flatMap((p, k) => (midSample[i][k] !== before[i][k] && midSample[i][k] !== after[k] ? [`${p} ${midSample[i][k]}`] : [])).slice(0, 2).join(", ")
          : "";
        out.set(e, {
          delay: Math.round((firstChange[i] - start) / 10) / 100,
          duration: waapi[i]?.duration || cssDur || measuredDur || undefined,
          easing: waapi[i]?.easing || cssEase || undefined,
          scrubbed,
          mid: mid || undefined,
          waapi: waapi[i] || undefined,
          changes,
        });
      });
      const finalText = new Set(lines(el.innerText));
      const texts = [...seenText].filter((t) => !finalText.has(t)).slice(0, 40);
      const h = Math.round(el.getBoundingClientRect().height);
      const scene =
        sticky && h > innerHeight * 1.5
          ? `Scroll scene: this part is ${h.toLocaleString()}px tall and its sticky ${Math.round(sticky.getBoundingClientRect().height)}px view stays pinned while the page scrolls through it; its content changes with scroll progress (the HTML shows one moment of it). Rebuild it as a pinned scroll sequence (GSAP ScrollTrigger \`pin\` + \`scrub\`, or \`position: sticky\` with Motion \`useScroll\`) over the same scroll distance.`
          : "";
      return { el, els, reveal: out.size ? out : null, cssStarted: startedCss.size, texts: sticky || texts.length <= 12 ? texts : [], scene, sticky, h };
    });
  }
  // Fine-grained 9-point scroll-scrub curve profiler (0%..100%) for pinned/sticky/parallax/MotionValue sections.
  async function profileScrollScrub(results) {
    const read = (e) => {
      const cs = getComputedStyle(e);
      return REVEAL_PROPS.map((p) => readableValue(cs.getPropertyValue(p)));
    };
    let profiled = 0;
    for (const res of results) {
      if (profiled >= 4) break;
      const scrubbedEls = [];
      if (res.reveal) {
        for (const [e, r] of res.reveal) if (r.scrubbed) scrubbedEls.push(e);
      }
      const tagged = res.els.filter((e) => e.hasAttribute?.("data-kz-mv") || e.hasAttribute?.("data-speed") || e.hasAttribute?.("data-scroll-speed") || e.hasAttribute?.("data-parallax"));
      const stickyKids = res.sticky ? [res.sticky, ...res.sticky.querySelectorAll("*")].filter((e) => !(e instanceof SVGElement) || e.localName === "svg").slice(0, 60) : [];
      const watch = [...new Set([...scrubbedEls, ...tagged, ...stickyKids])].slice(0, 80);
      if (!watch.length || res.h < innerHeight * 0.9) continue;
      profiled++;
      const top = res.el.getBoundingClientRect().top + scrollY;
      const startY = Math.max(0, top - innerHeight * 0.5);
      const endY = Math.max(startY + innerHeight * 0.5, top + res.h - innerHeight * 0.5);
      const STEPS = 9;
      const perEl = watch.map(() => []);
      for (let s = 0; s < STEPS; s++) {
        const pct = Math.round((s / (STEPS - 1)) * 100);
        const y = startY + ((endY - startY) * s) / (STEPS - 1);
        window.scrollTo({ left: scrollX, top: y, behavior: "instant" });
        await frames();
        await sleep(50);
        watch.forEach((e, i) => perEl[i].push({ pct, vals: read(e) }));
      }
      const curves = new Map();
      watch.forEach((e, i) => {
        const rows = perEl[i];
        const changedProps = REVEAL_PROPS.map((p, k) => (rows.some((r) => r.vals[k] !== rows[0].vals[k]) ? k : -1)).filter((k) => k >= 0);
        if (!changedProps.length) return;
        const distinct = new Set(rows.map((r) => changedProps.map((k) => r.vals[k]).join("|"))).size;
        if (distinct < 3) return; // static or 1-step toggle, not a scrubbed curve
        // Keep 0%, 100%, and any interior step where a value changed meaningfully (up to 6 stops).
        const compact = [];
        for (let j = 0; j < rows.length; j++) {
          const valsObj = Object.fromEntries(changedProps.map((k) => [REVEAL_PROPS[k], rows[j].vals[k]]));
          const sig = JSON.stringify(valsObj);
          if (j === 0 || j === rows.length - 1 || sig !== compact.at(-1)?.sig) compact.push({ pct: rows[j].pct, values: valsObj, sig });
        }
        if (compact.length < 3) return;
        const step = Math.max(1, Math.floor((compact.length - 1) / 5));
        const picked = compact.filter((_, idx) => idx === 0 || idx === compact.length - 1 || idx % step === 0).slice(0, 6);
        if (picked.at(-1) !== compact.at(-1)) picked.push(compact.at(-1));
        curves.set(e, picked.map(({ pct, values }) => ({ pct, values })));
      });
      if (curves.size) res.scrubCurves = curves;
    }
    return results;
  }
  const recordReveal = async (el) => (await profileScrollScrub(await recordRevealAll([el])))[0];

  /** opts: silent, and the annotation's kind, selectedText, spot (the area inside the element) and group. */
  async function addElement(el, { silent = false, spot = null, focus = null, ...ann } = {}) {
    if (!el || el === document.documentElement || state.busy) return null;
    if (state.picking && state.tool === "apply") return chooseBlock(el);
    const known = state.items.find((it) => it.el === el && (it.capsule.focus?.tool || null) === focus);
    if (known && (ann.kind || "element") === "element" && state.items.some((it) => it.capsule === known.capsule && it.kind === "element")) {
      toast("That element is already annotated.");
      return null;
    }
    const make = (parts) => ({ id: ++seq, el, spot, ...parts, ...ANN.create({ ...ann, region: ann.kind === "region" ? spot : null }) });
    if (known) {
      // Another note on the same element: share its capture, so the prompt carries the element once.
      const added = make({ capsule: known.capsule, screenshot: known.screenshot, frames: known.frames });
      state.items.push(added);
      placeMarkers();
      if (!silent) openEditor(added, true);
      return added;
    }
    state.busy = "Capturing…";
    showBox(el);
    label.textContent = "Capturing…";
    box.classList.add("busy");
    render();
    let added = null;
    try {
      const { capsule, screenshot: shot, frames: chapterFrames } = await captureEl(el, state.level, undefined, focus);
      added = make({ capsule, screenshot: shot, frames: chapterFrames });
      state.items.push(added);
      state.active = added.id;
      announce(`Added part ${state.items.length}: ${partName(capsule)}. Write a note, Enter to add, Escape to discard.`);
    } catch (err) {
      toast(err?.message || "Capture failed.");
    } finally {
      state.busy = null;
      box.classList.remove("busy");
      showBox(null);
      render();
      placeMarkers();
    }
    if (added && !silent) openEditor(added, true);
    // Said at once, not only in the prompt: the model is less than what the page shows.
    if (added && (added.capsule.media || []).some((m) => m.model?.looks === "shapes")) toast("Shaders paint this scene: the 3D model has its shapes, the picture has its look.");
    if (added && state.level !== "lite") recordMotionFor([added]);
    return added;
  }

  // Script and hover motion, recorded after the capture (in the background for a pick) so picking feels instant.
  // One pass at a time; copying waits for any pass still running.
  function recordMotionFor(items) {
    items.forEach((it) => (it.motionPending = true));
    const job = async () => {
      renderEditorMeta();
      const ps = shadow.querySelector(".pshield");
      ps.style.display = "block";
      try {
        const rec = await window.KZEngine.recordMotion(items.map((it) => it.el));
        for (const it of items) window.KZEngine.addMotion(it.capsule, it.el, rec);
      } catch {}
      ps.style.display = "none";
      items.forEach((it) => (it.motionPending = false));
      renderEditorMeta();
      if (state.menu) renderMenu();
    };
    state.motionQueue = (state.motionQueue || Promise.resolve()).then(job, job);
    return state.motionQueue;
  }
  const motionDone = async () => {
    if (!state.items.some((it) => it.motionPending)) return;
    const prev = state.busy;
    state.busy = "Finishing the motion recording…";
    renderStatus();
    await state.motionQueue;
    state.busy = prev;
    renderStatus();
  };

  async function recapture(item, el) {
    if (!el || el === document.documentElement || state.busy) return;
    state.busy = "Capturing…";
    render();
    const area = item.spot && rectOf(item);
    try {
      Object.assign(item, { el }, await captureEl(el, state.level, undefined, item.capsule.focus?.tool));
      if (area) {
        item.spot = ANN.relativeRegion(area, el.getBoundingClientRect());
        if (item.region) item.region = item.spot;
      }
    } catch (err) {
      toast(err?.message || "Capture failed.");
    } finally {
      state.busy = null;
      render();
      placeMarkers();
    }
  }

  // Top-level sections of the page: descend through single wrappers, then take the big blocks.
  // ---------- virtual scroll: sites that lock the document and move a fixed wrapper with JavaScript ----------
  // (custom smooth scrollers, many WebGL/GSAP sites). window.scrollTo does nothing there, so drive them like a
  // user does: with wheel events.
  const pageLocked = () => document.documentElement.scrollHeight <= innerHeight + 4;
  function findVirtualScroller() {
    if (!pageLocked()) return null;
    let best = null;
    for (const el of document.body.querySelectorAll("*")) {
      if (el === host || host.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < innerHeight * 1.8 || r.width < Math.min(innerWidth * 0.5, 600)) continue;
      if (!best || r.height > best.getBoundingClientRect().height * 1.05) best = el;
    }
    return best;
  }
  async function virtualScrollTo(el, timeout = 6000) {
    const target = () => {
      const r = el.getBoundingClientRect();
      // Short sections are centred; tall ones are brought to the top.
      return r.height <= innerHeight ? r.top - Math.max(0, (innerHeight - r.height) / 2) : r.top;
    };
    const end = Date.now() + timeout;
    let last = Infinity, stuck = 0;
    while (Date.now() < end) {
      const d = target();
      if (Math.abs(d) < 24) break;
      if (Math.abs(d - last) < 1 && ++stuck > 4) break; // the page didn't respond
      if (Math.abs(d - last) >= 1) stuck = 0;
      last = d;
      const x = innerWidth / 2, y = innerHeight / 2;
      host.style.visibility = "hidden";
      const at = document.elementFromPoint(x, y) || document.body;
      host.style.visibility = "";
      const shieldWas = shield.style.display;
      at.dispatchEvent(new WheelEvent("wheel", { deltaY: Math.max(-1200, Math.min(1200, d)), deltaMode: 0, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true }));
      shield.style.display = shieldWas;
      await sleep(90);
    }
    // Let the smoothing settle.
    for (let i = 0, prev = NaN; i < 15; i++) {
      await sleep(80);
      const t = el.getBoundingClientRect().top;
      if (Math.abs(t - prev) < 0.5) break;
      prev = t;
    }
  }

  const inOrder = (list) => list.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  // What the wide sections leave out: slim or fixed headers, sidebars, cards that sit side by side.
  function missedBlocks(sections) {
    const found = [];
    const shows = (el) => el.innerText?.trim() || el.matches("img, svg, video, canvas, input") || el.querySelector("img, svg, video, canvas, input");
    const visit = (parent) => {
      for (const el of parent.children) {
        if (el === host || sections.includes(el) || /^(script|style|noscript|template|dialog)$/.test(el.localName)) continue;
        if (sections.some((s) => el.contains(s))) {
          visit(el);
          continue;
        }
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity < 0.05) continue;
        const r = el.getBoundingClientRect();
        if (cs.display === "contents" || r.width < 1 || r.height < 1) {
          visit(el); // an empty box can still hold a fixed header
          continue;
        }
        if (r.width < 24 || r.height < 16 || r.right <= 0 || r.left >= innerWidth || r.bottom + scrollY <= 0) continue;
        // Fixed bars that start at the top belong to the layout; chat buttons, banners and dialogs don't.
        if (el.matches('[role="dialog"], [aria-modal="true"]') || (cs.position === "fixed" && r.top > 80)) continue;
        if (shows(el)) found.push(el);
      }
    };
    visit(document.body);
    const area = (el) => el.offsetWidth * el.offsetHeight || 1;
    return found.sort((a, b) => area(b) - area(a)).slice(0, 16);
  }

  // Centred max-width layouts (1100–1280px) are under half of a 2560px window, so cap the width test.
  const wide = (w) => w >= Math.min(innerWidth * 0.5, 600);
  const hasVisibleContent = (el) =>
    !!(el.innerText?.trim() || el.matches("img, svg, video, canvas, iframe, input, textarea, select") || el.querySelector("img, svg, video, canvas, iframe, input, textarea, select"));
  const big = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed") return false;
    // Empty decorative overlays (e.g. full-page backdrop spans) are not content sections.
    if (cs.pointerEvents === "none" && !hasVisibleContent(el)) return false;
    if (cs.position === "absolute" && !hasVisibleContent(el) && !el.children.length) return false;
    const r = el.getBoundingClientRect();
    return r.height >= 60 && wide(r.width);
  };
  const PROSE_CHILD = /^(p|h[1-6]|ul|ol|dl|pre|blockquote|table|figure|hr)$/;
  const isProseFlow = (kids) => {
    if (kids.some((k) => PROSE_CHILD.test(k.localName))) return true;
    if (kids.length >= 10) {
      const hs = kids.map((k) => k.getBoundingClientRect().height).sort((a, b) => a - b);
      if (hs[Math.floor(hs.length / 2)] < Math.min(innerHeight * 0.4, 360)) return true;
    }
    return false;
  };
  // A "section" several screens tall is usually a content wrapper: split it into its real sections, so each
  // part stays small enough to rebuild exactly. Pinned scroll scenes (one sticky child) and cohesive prose/docs
  // columns that fit comfortably within MAX_NODES stay whole instead of shattering into dozens of tiny parts.
  const splitTall = (el, depth = 0) => {
    const kids = [...el.children].filter(big);
    const tall = el.getBoundingClientRect().height > innerHeight * 2.5;
    if (depth < 6 && tall && kids.length === 1 && kids[0].getBoundingClientRect().height > innerHeight * 2.5) return splitTall(kids[0], depth + 1);
    if (depth < 6 && tall && kids.length > 1) {
      if (isProseFlow(kids) && el.querySelectorAll("*").length <= 1100) return [el];
      return kids.flatMap((k) => splitTall(k, depth + 1));
    }
    return [el];
  };
  // The parts of one view: its own area, or, when it changes most of the page, the sections it changed.
  function areaSections(area, changed) {
    const whole = area === document.body || area.localName === "main" || area.getBoundingClientRect().height > innerHeight * 2.5;
    if (!whole) return [area];
    let box = area;
    for (let i = 0; i < 6; i++) {
      const kids = [...box.children].filter(big);
      if (kids.length !== 1) break;
      box = kids[0];
    }
    const kids = [...box.children].filter(big);
    // A menu beside the page is no section of it: go into the column that changed.
    const parts = (kids.length ? kids : [box]).flatMap((k) => splitTall(k));
    const touched = parts.filter((p) => changed.some((c) => p.contains(c)));
    return touched.length ? touched.slice(0, 40) : [area === document.body ? box : area];
  }

  function pageSections(area, changed) {
    if (area) return areaSections(area, changed);
    let container = state.virtual || document.body;
    for (let i = 0; i < 6; i++) {
      const kids = [...container.children].filter(big);
      if (kids.length === 1) container = kids[0];
      else break;
    }
    let sections = [...container.children].filter(big);
    // A <main> among the sections usually holds the real sections.
    sections = sections.flatMap((s) => (s.localName === "main" && [...s.children].filter(big).length > 1 ? [...s.children].filter(big) : [s]));
    const fixedHeader = [...document.querySelectorAll("header, nav")].find(
      (h) => getComputedStyle(h).position === "fixed" && wide(h.getBoundingClientRect().width),
    );
    sections = sections.flatMap((s) => splitTall(s));
    if (fixedHeader && !sections.some((s) => s.contains(fixedHeader))) sections.unshift(fixedHeader);
    // A locked page with a full-window canvas (an immersive WebGL scene): the scene and the fixed overlays
    // drawn over it (hints, maps, buttons) are its sections.
    if (pageLocked() && !state.virtual) {
      const scene = [...document.querySelectorAll("canvas")].find((c) => {
        const r = c.getBoundingClientRect();
        return r.width * r.height >= innerWidth * innerHeight * 0.6;
      });
      if (scene && !sections.some((x) => x.contains(scene))) {
        sections.push(scene);
        const overlays = [...document.body.querySelectorAll("*")].filter((x) => {
          if (x === host || x === scene || x.contains(scene) || sections.some((y) => y.contains(x) || x.contains(y))) return false;
          const cs = getComputedStyle(x);
          if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) return false;
          const r = x.getBoundingClientRect();
          return r.width >= 24 && r.height >= 16 && r.width * r.height < innerWidth * innerHeight * 0.5 && !!x.textContent.trim();
        });
        // Only the outermost overlays.
        sections.push(...overlays.filter((x) => !overlays.some((y) => y !== x && y.contains(x))).slice(0, 6));
      }
    }
    return inOrder([...sections.slice(0, 60), ...missedBlocks(sections)]);
  }

  /** Runs a step of "Page" with its button filled. */
  async function pageScan(job) {
    if (state.busy) return;
    state.pageRun = true;
    renderToolbar();
    try {
      return await job();
    } finally {
      state.pageRun = false;
      renderToolbar();
    }
  }
  /** "Page": looks inside the page's tabs first. With any, the person chooses which views to take. */
  async function startScan() {
    if (state.busy) return;
    if (!window.KZViews.find().length) return scanPage();
    setPicking(false);
    state.busy = "Looking inside this page's tabs…";
    state.looking = true;
    state.lookEnd = false;
    render();
    shield.style.display = "block";
    const y = scrollY;
    try {
      const { views, more } = await window.KZViews.explore({
        rest: true,
        limit: 30_000,
        stop: () => state.lookEnd || !state.on,
        progress: (done, total, label) => {
          if (state.lookEnd) return;
          state.busy = `Looking inside tabs, ${done} of ${total}: ${label}`;
          renderStatus();
        },
        onView: async (view, changed) => {
          view.picture = await viewPicture(changed).catch(() => null);
        },
      });
      // Tabs that weren't opened may show nothing new, so they start unticked.
      state.views = views.length ? { list: views, more, off: new Set(views.filter((v) => v.closed).map((v) => v.id)), page: true } : null;
    } catch (err) {
      console.warn("Killitz:", err);
      state.views = null;
    } finally {
      shield.style.display = "none";
      window.scrollTo({ top: y, behavior: "instant" });
      state.busy = null;
      state.looking = false;
      render();
    }
    if (!state.on) return;
    if (!state.views) return scanPage();
    openMenu("views");
    announce(`${tabCount(state.views.list.length)} found in this page. Choose which to scan.`);
  }
  const tabCount = (n) => `${n} ${n === 1 ? "tab" : "tabs"}`;
  /** Ends the look inside the tabs: the list opens with what was found, and the rest unticked. */
  function stopLooking() {
    state.lookEnd = true;
    state.busy = "One moment…";
    renderStatus();
  }
  async function viewPicture(changed) {
    const area = window.KZViews.areaOf(changed);
    const slideBack = window.KZViews.slideTo(area);
    const r0 = area.getBoundingClientRect();
    if (r0.top < 0 || r0.bottom > innerHeight) window.scrollTo({ top: Math.max(0, r0.top + scrollY - 80), behavior: "instant" });
    const img = await viewportFrame();
    const r = area.getBoundingClientRect();
    slideBack();
    const left = clamp(r.left, 0, innerWidth - 1);
    const top = clamp(r.top, 0, innerHeight - 1);
    const height = Math.min(r.bottom, innerHeight) - top;
    // A wide, low panel would be unreadable as a thumbnail: show where it begins.
    return cropFrame(img, { left, top, width: Math.min(Math.min(r.right, innerWidth) - left, Math.max(360, height * 1.6)), height }, 320).toDataURL("image/jpeg", 0.8);
  }

  /** Captures a list of sections as new parts, `view` being the tab they are in. */
  async function captureSections(sections, view, prefix = "") {
    setPicking(false);
    guardNavigation(true);
    state.scanning = true;
    state.blockedNav = null;
    state.busy = `${prefix}Scrolling the page to record its motion…`;
    render();
    let recorded = [];
    const added = [];
    const startY = scrollY;
    try {
      if (state.virtual) {
        // Virtual scroll: each capture wheels its section into view (which plays its reveal), so no separate pass.
        shield.style.display = "block";
      } else
        try {
          shield.style.display = "block";
          recorded = await profileScrollScrub(await recordRevealAll(sections));
        } catch {
          recorded = [];
        } finally {
          window.scrollTo({ left: scrollX, top: startY, behavior: "instant" });
        }
      for (let i = 0; i < sections.length; i++) {
        state.busy = `Scanning ${prefix}section ${i + 1} of ${sections.length}…`;
        render();
        try {
          const { capsule, screenshot: shot, frames: chapterFrames } = await captureEl(sections[i], state.level, recorded[i]);
          if (view) capsule.view = window.KZViews.about(view);
          const it = { id: ++seq, words: view && sections[i].textContent, el: sections[i], capsule, screenshot: shot, frames: chapterFrames, view, ...ANN.create() };
          state.items.push(it);
          added.push(it);
        } catch (err) {
          toast(`Section ${i + 1}: ${err?.message || "capture failed"}`);
          state.failedSections = [...(state.failedSections || []), `${describe(sections[i]).split("  ")[0]}: ${err?.message || "capture failed"}`];
        }
        placeMarkers();
      }
      if (state.virtual) await virtualScrollTo(sections[0], 8000);
    } finally {
      state.scanning = false;
      guardNavigation(false);
    }
    const handoff = handoffOf();
    if (handoff && added.length) added[added.length - 1].capsule.handoff = handoff;
    // Measured now: another tab may take these elements off the page.
    const y = scrollY;
    window.scrollTo({ left: 0, top: 0, behavior: "instant" });
    await frames();
    for (const it of added) {
      const r = it.el.getBoundingClientRect();
      it.place = { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height, over: /fixed|sticky/.test(getComputedStyle(it.el).position) };
    }
    window.scrollTo({ top: y, behavior: "instant" });
    if (added.length && state.level !== "lite") {
      state.busy = `${prefix}Recording hover and script motion…`;
      renderStatus();
      await recordMotionFor(added);
    }
    return added;
  }

  // quiet: another scan is capturing this page; it reads the parts itself. views: the tabs to open after the page.
  async function scanPage(quiet = false, views = [], page = true) {
    if (state.busy) return;
    state.virtual = findVirtualScroller();
    const sections = page ? pageSections().filter((s) => !state.items.some((it) => it.el === s)) : [];
    if (!sections.length && !views.length) return quiet ? [] : toast("No sections found on this page.");
    state.scan = state.items.length === 0;
    const added = sections.length ? await captureSections(sections) : [];
    for (const [i, view] of views.entries()) {
      const name = view.path.join(" › ");
      const prefix = `view ${i + 1} of ${views.length}, “${name}”: `;
      state.busy = `Opening ${name}…`;
      renderStatus();
      const changed = await window.KZViews.open(view);
      if (changed?.length) {
        const area = window.KZViews.areaOf(changed);
        const slideBack = window.KZViews.slideTo(area);
        await frames();
        added.push(...(await captureSections(pageSections(area, changed), view, prefix)));
        slideBack();
      }
      else state.failedSections = [...(state.failedSections || []), `${name}: this tab didn't open`];
      await window.KZViews.close(view);
    }
    state.busy = null;
    render();
    if (quiet) return added;
    const missed = (state.failedSections || []).length;
    state.failedSections = [];
    toast(`Captured ${added.length} parts${views.length ? ` from ${views.length + (page ? 1 : 0)} views` : ""}${missed ? `; ${missed} couldn't be captured` : ""}. Copy the prompt (C) and the image (I) into your AI.`);
    openMenu("parts");
    announce(`Captured ${added.length} parts.`);
    return added;
  }

  function viewsHtml() {
    const v = state.views;
    if (!v) return "";
    const n = v.list.length - v.off.size + (v.page ? 1 : 0);
    const total = v.list.length + 1;
    const closed = v.list.filter((x) => x.closed).length;
    const about = (x) => (x.closed ? "Not opened yet · " : "") + (x.title ? `Tab in “${x.title}”` : `Tab next to “${x.first}”`);
    const note = !closed ? "" : closed > 40 ? "This page has many small tabs, so they weren't opened. Scan the page, or tick a tab you need." : "The tabs you see unticked weren't opened yet. Tick the ones you need.";
    const row = (id, on, name, sub, picture) =>
      `<li><label class="vrow ${on ? "" : "off"}">${UI.checkbox({ cls: "pchk", checked: on, "data-view": id })}<span class="thumb vthumb" aria-hidden="true">${picture ? `<img alt="" src="${picture}">` : icon("scan")}</span><span class="pmeta"><span class="pname">${esc(name)}</span><span class="psub">${esc(sub)}</span></span></label></li>`;
    return `${UI.header("What should be scanned?", { sub: `${tabCount(v.list.length + v.more)} found` })}
      <div class="selbar">
        ${UI.checkbox({ label: `${n} of ${total} selected`, checked: n === total, "data-view-all": true, "aria-label": "Select every view" })}
        <span class="grow"></span>
      </div>
      <div class="pbody">${note ? `<p class="lead" style="padding:6px">${note}</p>` : ""}<ul class="plist" aria-label="Views in this page">
        ${row("page", v.page, "The page as it is now", "Every section, top to bottom", "")}
        ${v.list.map((x) => row(x.id, !v.off.has(x.id), x.path.join(" › "), about(x), x.picture)).join("")}
      </ul>${v.more ? `<p class="lead" style="padding:6px">${v.more} more tabs aren't listed. Open the one you need yourself, then scan.</p>` : ""}</div>
      <div class="dfoot">${UI.button({ label: n === 1 && v.page ? "Scan the page" : `Scan ${n} view${n === 1 ? "" : "s"}`, icon: "scan", act: "views-scan", variant: "primary", size: "md", disabled: !n, "data-first": true })}</div>`;
  }

  // ---------- output ----------
  // Parts with their checkbox ticked; every copy, image and asset action uses only these.
  const chosen = () => state.items.filter((it) => !it.off);
  // Several notes can share one capture: each capture goes out once, with all of its notes.
  const uniqueParts = () => {
    const byCapsule = new Map();
    for (const it of chosen()) {
      const p = byCapsule.get(it.capsule);
      if (p) p.notes.push(it);
      else byCapsule.set(it.capsule, { ...it, notes: [it] });
    }
    return [...byCapsule.values()];
  };
  const noteOf = (p) => [...new Set(p.notes.map(ANN.promptNote).filter(Boolean))].join(" ");
  const items = () => uniqueParts().map((p) => ({ capsule: p.capsule, note: noteOf(p) }));
  const pageSource = () => ({ url: location.href, title: document.title, viewport: { w: innerWidth, h: innerHeight } });
  // The capture with its notes inside, for the JSON export and the MCP server.
  const withNotes = (p) => ({
    ...p.capsule,
    ...(noteOf(p) ? { note: noteOf(p) } : {}),
    annotations: p.notes.map((it) => ANN.toRecord(it, state.items.indexOf(it) + 1)),
  });
  async function sendToAgent() {
    await motionDone();
    const instructions = state.instructions.trim();
    const payload = { items: uniqueParts().map((p) => ({ capsule: { ...withNotes(p), ...(instructions ? { instructions } : {}) }, screenshot: p.screenshot })) };
    const res = await ask({ type: "kz:send", payload });
    if (res?.error) throw new Error(res.error);
    toast(`Sent ${payload.items.length} part${payload.items.length === 1 ? "" : "s"} to your agent.`);
  }
  const prompt = () =>
    window.KZFormat.buildMultiPrompt(items(), {
      target: state.target,
      anonymize: state.anonymize,
      instructions: state.instructions.trim(),
      scan: state.scan,
      short: !state.fullPrompt,
    });

  async function copyText(text, done) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px";
      shadow.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (!ok) {
        toast("The page blocked the clipboard.");
        return false;
      }
    }
    toast(done);
    return true;
  }

  // ---------- take a part away: prompt, code or drawing, copied or as a file ----------
  function saveFile(name, data, type = "text/plain") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: `${type};charset=utf-8` }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  }
  const siteName = () => location.hostname.replace(/^www\./, "") || "page";
  const fileBase = (parts) => (parts.length === 1 ? window.KZFormat.componentName(parts[0].capsule).replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase() : `${siteName()}-${parts.length}-parts`);
  const promptOf = (parts) => window.KZFormat.buildMultiPrompt(parts, { target: state.target, anonymize: state.anonymize, instructions: state.instructions.trim(), scan: state.scan, short: !state.fullPrompt });
  async function svgOf(parts) {
    const drawn = [];
    for (const p of parts) {
      if (!p.el?.isConnected) throw new Error("This part is no longer on the page. Pick it again to get its SVG.");
      drawn.push(await window.KZSvg.toSvg(p.el, ask));
    }
    for (const note of new Set(drawn.flatMap((d) => d.notes))) toast(note);
    if (drawn.length === 1) return drawn[0].svg;
    // Several parts: one drawing with the parts under each other. Every id gets its part's number, so none clash.
    let y = 0, width = 0;
    const body = drawn.map(({ svg }, i) => {
      const [, w, h] = /width="([\d.]+)" height="([\d.]+)"/.exec(svg).map(Number);
      const own = svg.replace(/\bid="([^"]+)"/g, `id="p${i + 1}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#p${i + 1}-$1)`).replace(/((?:xlink:)?href)="#([^"]+)"/g, `$1="#p${i + 1}-$2"`).replace(/^<svg xmlns="[^"]+" xmlns:xlink="[^"]+"/, `<svg y="${y}"`);
      y += Math.ceil(h) + 24;
      width = Math.max(width, w);
      return own.trim();
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${y - 24}" viewBox="0 0 ${width} ${y - 24}">\n${body.join("\n")}\n</svg>\n`;
  }
  // What each format is called, how it is made, and the file it becomes.
  const TAKES = {
    prompt: { label: "Prompt", ext: "md", type: "text/markdown", make: promptOf },
    html: { label: "HTML", ext: "html", type: "text/html", make: (parts) => window.KZFormat.buildCode(parts), file: (parts) => window.KZFormat.buildPage(parts) },
    react: { label: "React", ext: "tsx", make: (parts) => window.KZFormat.buildReact(parts) },
    svg: { label: "SVG", ext: "svg", type: "image/svg+xml", make: svgOf },
    motion: { label: "Motion", ext: "md", type: "text/markdown", make(parts) {
      const text = window.KZFormat.buildMotion(parts);
      if (!text) throw new Error("Nothing moves in this part.");
      return text;
    } },
    json: { label: "JSON", ext: "json", type: "application/json", make: (parts) => (state.fullPrompt ? JSON.stringify(parts.length === 1 ? parts[0].capsule : parts.map((p) => p.capsule), null, 2) : window.KZFormat.buildJson(parts)) },
  };
  async function take(format, how, parts) {
    const f = TAKES[format];
    await motionDone();
    const text = await (how === "save" && f.file ? f.file(parts) : f.make(parts));
    const what = parts.length > 1 ? `${f.label}, ${parts.length} parts` : f.label;
    if (how === "copy") return copyText(text, `${what} copied.`);
    if (format === "motion") return saveFile(`${fileBase(parts)}-motion.md`, text, f.type), toast("Motion downloaded.");
    const base = format === "react" && parts.length === 1 ? window.KZFormat.componentName(parts[0].capsule) : fileBase(parts);
    saveFile(`${base}.${f.ext}`, text, f.type);
    toast(`${what} downloaded as ${base}.${f.ext}.`);
    return true;
  }
  const taking = (format, how, parts) => take(format, how, parts).catch((err) => toast(err?.message || "That didn't work. Try a smaller part."));

  // All screenshots stacked into one image, in order, so one paste gives the AI every part.
  async function combinedImage() {
    const imgs = await Promise.all(uniqueParts().map((it) => loadImage(it.screenshot)));
    if (imgs.length === 1) return imgs[0];
    const gap = 24;
    const c = document.createElement("canvas");
    c.width = Math.max(...imgs.map((i) => i.width));
    c.height = imgs.reduce((h, i) => h + i.height, 0) + gap * (imgs.length - 1);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    let y = 0;
    for (const img of imgs) {
      ctx.drawImage(img, 0, y);
      y += img.height + gap;
    }
    return c;
  }

  async function copyImage() {
    const src = await combinedImage();
    const canvas = src instanceof HTMLCanvasElement ? src : Object.assign(document.createElement("canvas"), { width: src.width, height: src.height });
    if (!(src instanceof HTMLCanvasElement)) canvas.getContext("2d").drawImage(src, 0, 0);
    try {
      const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast("Screenshot copied. Paste it next to the prompt.");
    } catch {
      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = "killitz-capture.png";
      a.click();
      toast("This page can't copy images, so the screenshot was downloaded.");
    }
  }

  // ---------- asset pack: every picture and media file, named as in the prompt ----------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  // A minimal ZIP (stored, no compression — media is already compressed).
  function makeZip(files) {
    const enc = new TextEncoder();
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(12, 0x21, true); // 1980-01-01
      local.setUint32(14, crc, true);
      local.setUint32(18, f.data.length, true);
      local.setUint32(22, f.data.length, true);
      local.setUint16(26, name.length, true);
      chunks.push(new Uint8Array(local.buffer), name, f.data);
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true);
      cd.setUint16(14, 0x21, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, f.data.length, true);
      cd.setUint32(24, f.data.length, true);
      cd.setUint16(28, name.length, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), name);
      offset += 30 + name.length + f.data.length;
    }
    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
  }
  const { dataUrlBytes, EXT_BY_TYPE } = window.KZSite;
  const packing = {
    ask,
    from: location.href,
    progress(done, total) {
      state.busy = `Packing assets ${done} of ${total}…`;
      renderStatus();
    },
  };

  async function downloadAssets() {
    const parts = uniqueParts();
    await motionDone();
    const pack = await packAssets(parts, (i) => (parts.length > 1 ? `part-${i + 1}/` : ""));
    const list = items();
    const enc = new TextEncoder();
    const files = [
      { name: "prompt.md", data: enc.encode(prompt()) },
      { name: "index.html", data: enc.encode(window.KZFormat.buildPage(list)) },
      { name: `${parts.length === 1 ? window.KZFormat.componentName(parts[0].capsule) : "Page"}.tsx`, data: enc.encode(window.KZFormat.buildReact(list)) },
    ];
    const svg = await svgOf(parts).catch(() => "");
    if (svg) files.push({ name: "design.svg", data: enc.encode(svg) });
    parts.forEach((p, i) => files.push({ name: parts.length === 1 ? "screenshot.png" : `screenshots/part-${i + 1}.${/^data:image\/jpeg/.test(p.screenshot) ? "jpg" : "png"}`, data: dataUrlBytes(p.screenshot) }));
    files.push(...(pack?.files || []).map((f) => ({ ...f, name: `assets/${f.name}` })));
    saveZip(files, `killitz-${fileBase(parts)}.zip`);
    const missed = (pack?.entries || []).filter((e) => e.error).length;
    toast(`Downloaded: prompt, code, SVG, screenshot${pack ? " and assets" : ""}${missed ? `. ${missed} asset${missed === 1 ? " is" : "s are"} listed but couldn't be downloaded` : ""}.`);
    announce("Everything downloaded.");
  }
  function saveZip(files, name) {
    saveFile(name, makeZip(files));
  }
  // Downloads every file the parts use. Returns null when there are none.
  async function packAssets(parts, dirOf) {
    const pack = await window.KZSite.packAssets(parts, dirOf, packing);
    state.busy = null;
    renderStatus();
    renderToolbar();
    return pack;
  }

  // ---------- whole site: capture every page the site links to, then pack it for an AI ----------
  function currentSectionPrefix() {
    const segs = location.pathname.split("/").filter(Boolean);
    return segs.length ? `/${segs[0]}` : "";
  }
  function siteCrawlOptions(mode = state.siteMode) {
    return {
      mode,
      subdomains: state.siteSubdomains,
      pathPrefix: state.siteScope === "section" ? currentSectionPrefix() : "",
    };
  }
  /** Reads navigation, sidebar, body, and shadow-DOM links from the current document. */
  function collectPageLinks(doc = document) {
    const menu = [];
    const links = [];
    const seenMenu = new Set();
    const seenLink = new Set();
    const addMenu = (u) => { if (u && !seenMenu.has(u)) { seenMenu.add(u); menu.push(u); } };
    const addLink = (u) => { if (u && !seenLink.has(u)) { seenLink.add(u); links.push(u); } };
    for (const a of doc.querySelectorAll("header a[href], nav a[href], [role=navigation] a[href], aside a[href]")) {
      if (a.closest("footer, main") && !a.closest("nav, [role=navigation], aside")) continue;
      if (a.href) addMenu(a.href);
    }
    const walkRoot = (root) => {
      for (const a of root.querySelectorAll("a[href], area[href]")) if (a.href) addLink(a.href);
      for (const el of root.querySelectorAll("[data-href]")) {
        const h = el.getAttribute("data-href");
        if (h) addLink(h);
      }
      for (const el of root.querySelectorAll("*")) {
        const sr = window.KZShadow ? window.KZShadow(el) : el.shadowRoot;
        if (sr && el.id !== "killitz-host") walkRoot(sr);
      }
    };
    walkRoot(doc);
    for (const l of doc.querySelectorAll('link[rel="next"][href], link[rel="prev"][href], link[rel="alternate"][href]')) {
      if (l.href) addLink(l.href);
    }
    return { menu, links };
  }
  async function siteLinks(crawl, opts = {}) {
    const { menu, links } = collectPageLinks(document);
    crawl.add(menu, 0);
    crawl.add(links, 1);
    const fetchText = (url) => ask({ type: "kz:fetch-text", url }).then((r) => r?.text || "").catch(() => "");
    const found = await window.KZSite.discoverSitemaps(location.origin, fetchText, { limit: opts.mode === "deep" ? 30 : 12 });
    crawl.add(found.pages, 2);
    // When subdomains are enabled, also discover sitemaps for up to 3 sibling subdomains (e.g. docs.).
    if (opts.subdomains) {
      for (const sub of crawl.subdomains().slice(0, 3)) {
        const subFound = await window.KZSite.discoverSitemaps(`${location.protocol}//${sub}`, fetchText, { limit: 10 });
        crawl.add(subFound.pages, 2);
      }
    }
  }
  async function discoverSiteRoutes(force = false) {
    if (!/^https?:$/.test(location.protocol) || state.site || state.siteRun) return;
    const key = `${location.href}|${state.siteScope}|${state.siteSubdomains}`;
    if (!force && state.sitePreview?.key === key) return;
    state.sitePreview = { loading: true, key, total: 0, sections: [], subdomains: [], counts: { overview: 0, detail: 0, deep: 0 } };
    if (state.menu === "site") renderMenu();
    const crawl = window.KZSite.crawler(location.href, siteCrawlOptions("deep"));
    await siteLinks(crawl, siteCrawlOptions("deep")).catch(() => {});
    if (state.sitePreview?.key !== key) return;
    state.sitePreview = { loading: false, key, ...crawl.summary() };
    if (state.menu === "site") {
      renderMenu();
      placeFloating();
    }
  }
  async function scanSite(continueMode = null) {
    if (outdated()) return renderMenu();
    const S = window.KZSite;
    if (!/^https?:$/.test(location.protocol)) return toast("Open a page on the web first.");
    setPicking(false);
    const continuing = !!(continueMode && state.site && state.siteCrawl);
    if (continueMode && S.SCAN_MODES[continueMode]) {
      state.siteMode = continueMode;
      state.sitePages = Math.max(state.sitePages, S.SCAN_MODES[continueMode].defaultPages);
      if (continueMode === "deep") state.siteViews = true;
    }
    const modeInfo = S.SCAN_MODES[state.siteMode] || S.SCAN_MODES.detail;
    const opts = siteCrawlOptions(modeInfo.id);
    const run_ = (state.siteRun = { windowId: null, stop: false, status: continuing ? `Going deeper (${modeInfo.label})…` : "Looking for pages…" });
    const show = (text) => {
      run_.status = state.busy = text;
      renderStatus();
      renderToolbar();
      if (state.menu === "site") renderMenu();
    };
    show(run_.status);
    const crawl = continuing ? state.siteCrawl : S.crawler(location.href, opts);
    if (continuing) crawl.reconfigure(opts);
    const site = continuing ? state.site : S.createSite(location.href, document.title);
    site.mode = modeInfo.id;
    const view = { w: innerWidth, h: innerHeight, outerW: outerWidth, outerH: outerHeight };
    state.siteError = "";
    try {
      if (!continuing) await siteLinks(crawl, opts);
      else if (modeInfo.id === "deep") await siteLinks(crawl, opts); // pick up deeper sitemaps/subdomains if newly enabled
      while (!run_.stop && site.pages.length < state.sitePages && site.pages.length + site.errors.length < state.sitePages * 2) {
        const url = crawl.next();
        if (!url) break;
        const totalTarget = Math.min(state.sitePages, site.pages.length + crawl.remainingEligible() + 1);
        const labelPath = new URL(url).hostname === location.hostname ? new URL(url).pathname : `${new URL(url).hostname}${new URL(url).pathname}`;
        show(`${modeInfo.label} · Page ${site.pages.length + 1} of ${totalTarget}: ${labelPath}`);
        const res = await ask({ type: "kz:site-page", url, windowId: run_.windowId, view, level: state.level, views: state.siteViews }).catch((err) => ({ error: String(err?.message || err) }));
        run_.windowId = res?.windowId ?? run_.windowId;
        if (!res || res.closed) break; // the user closed the scan window: keep what we have
        crawl.visit(url);
        const page = res.page;
        if (!page) {
          site.errors.push({ url, error: res.error || "couldn't be captured" });
          if (!site.pages.length && site.errors.length === 3) break; // nothing works here: say so now, not after every page
          continue;
        }
        const landed = S.pageUrl(page.url, location.href, { subdomains: opts.subdomains, pathPrefix: opts.pathPrefix });
        if (!landed) site.errors.push({ url, error: `sends you to another site (${new URL(page.url).hostname})` });
        else if (landed !== url && !crawl.visit(landed)) continue; // redirected to a page we already have
        else if (page.status >= 400) site.errors.push({ url, error: `HTTP ${page.status}` });
        else if (!page.parts.length) site.errors.push({ url, error: "no sections found" });
        else {
          // Restore any 3D GLB / inline Lottie binary files captured in the scan tab into this tab's KZMedia.files.
          if (page.mediaFiles && MEDIA?.files) {
            const remap = new Map();
            for (const [oldId, b64] of Object.entries(page.mediaFiles)) {
              const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
              const newId = `s${MEDIA.files.size + 1}-${oldId}`;
              MEDIA.files.set(newId, bytes);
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
          if (page.menu?.length) crawl.add(page.menu, 0);
          crawl.add(page.links || [], 1);
          for (const f of page.failed) site.errors.push({ url: landed, error: `one section is missing (${f})` });
          S.addPage(site, { ...page, url: landed });
        }
      }
    } finally {
      if (run_.windowId) ask({ type: "kz:site-close", windowId: run_.windowId }).catch(() => {});
      site.left = crawl.left();
      state.siteCrawl = crawl;
      state.siteRun = null;
      state.busy = null;
      if (site.pages.length) state.site = site;
      render();
    }
    if (!site.pages.length) {
      state.siteError = site.errors[0] ? `Nothing was captured. ${new URL(site.errors[0].url).pathname}: ${site.errors[0].error}` : "The scan stopped before a page was captured.";
      return openMenu("site");
    }
    openMenu("site");
    toast(`Captured ${site.pages.length} page${site.pages.length === 1 ? "" : "s"} (${modeInfo.label}). Download the kit for your AI.`);
    announce(`Whole-site scan finished: ${site.pages.length} pages.`);
  }
  // The whole site as one text. Kept until something it depends on changes, because the panel shows its size.
  let siteTextCache = {};
  function siteText() {
    const key = JSON.stringify(siteOptions());
    if (siteTextCache.site !== state.site || siteTextCache.key !== key) siteTextCache = { site: state.site, key, text: window.KZSite.siteMarkdown(state.site, siteOptions()) };
    return siteTextCache.text;
  }
  const siteOptions = () => ({ target: state.target, anonymize: state.anonymize, instructions: state.instructions.trim() });
  async function siteKit() {
    const files = await window.KZSite.kit(state.site, siteOptions(), packing);
    state.busy = null;
    renderStatus();
    renderToolbar();
    saveZip(files, `killitz-site-${location.hostname.replace(/^www\./, "")}.zip`);
    toast("Site kit downloaded. Unzip it, then tell your AI to follow PROMPT.md.");
  }
  function siteHtml() {
    const S = window.KZSite;
    const site = state.site;
    const modeInfo = S.SCAN_MODES[state.siteMode] || S.SCAN_MODES.detail;
    const note = UI.field({ label: "What should be different?", forId: "uk-site-instructions", control: `<textarea id="uk-site-instructions" data-field="instructions" rows="3" placeholder="Optional, e.g. “Use my brand color #0ea5e9, my own copy, and add a dark mode”">${esc(state.instructions)}</textarea>`, desc: "Goes at the top of the prompt. Leave it empty for a close copy." });
    if (outdated())
      return `${UI.header("Whole site")}<div class="pbody pad">
        <p class="guard" role="alert">Killitz was updated, and Chrome is still running the old version.</p>
        <p class="lead">Open chrome://extensions, press the reload arrow on Killitz, then refresh this page.</p>
      </div>`;
    if (state.siteRun)
      return `${UI.header("Whole site")}<div class="pbody pad">
        <p class="lead" role="status">${esc(state.siteRun.status)}</p>
        <p class="lead">Keep the scan window open and in view. It closes by itself.</p>
        ${note}
        ${UI.button({ label: state.siteRun.stop ? "Stopping after this page…" : "Stop and keep these pages", act: "site-stop", size: "md", disabled: state.siteRun.stop })}
      </div>`;
    if (!site) {
      const pv = state.sitePreview;
      const prefix = currentSectionPrefix();
      const previewLine = pv?.loading
        ? "Looking for sub-routes and sitemaps…"
        : pv && pv.total > 1
          ? `Found ${pv.total} route${pv.total === 1 ? "" : "s"}${pv.sections.length > 1 ? ` across ${pv.sections.length} sections (${pv.sections.slice(0, 4).map((s) => `${s.name} ${s.count}`).join(", ")}${pv.sections.length > 4 ? "…" : ""})` : ""}. Overview: ~${Math.min(pv.counts.overview, 15)} · Detail: ~${Math.min(pv.counts.detail, 40)} · Deep dive: ${pv.counts.deep}.`
          : "Pages come from the site's navigation, links, robots.txt and sitemaps. Close cookie banners first.";
      const subLabel = pv?.subdomains?.length
        ? `Include subdomains (${pv.subdomains.slice(0, 2).join(", ")}${pv.subdomains.length > 2 ? "…" : ""})`
        : "Include subdomains (docs., blog., …)";
      const est = pv && !pv.loading ? Math.min(state.sitePages, pv.counts[state.siteMode] || pv.total) : null;
      const btnLabel = est && est > 1 ? `Scan ${modeInfo.label.toLowerCase()} (~${est} pages)` : "Scan whole site";
      return `${UI.header("Whole site")}<div class="pbody pad">
        ${state.siteError ? `<p class="guard" role="alert">${esc(state.siteError)}</p>` : ""}
        <p class="lead">${esc(previewLine)}</p>
        ${UI.field({ label: "How deep should we scan?", control: UI.segmented("siteMode", [["overview", "Overview"], ["detail", "Detail"], ["deep", "Deep dive"]], state.siteMode, "Scan depth"), desc: modeInfo.desc })}
        ${UI.field({ label: "Pages, at most", control: UI.segmented("sitePages", [[15, "15"], [40, "40"], [100, "100"], [200, "200"]], state.sitePages, "Pages, at most") })}
        ${prefix ? UI.field({ label: "Scope", control: UI.segmented("siteScope", [["site", "Whole site"], ["section", `Only ${prefix}`]], state.siteScope, "Scan scope") }) : ""}
        ${UI.switchRow({ field: "siteSubdomains", label: subLabel, desc: "Also capture linked sibling subdomains on the same root domain.", checked: state.siteSubdomains })}
        ${UI.switchRow({ field: "siteViews", label: "Open the tabs inside each page", desc: "Also captures what is behind tabs and switches. Takes longer.", checked: state.siteViews })}
        ${note}
        ${UI.button({ label: btnLabel, icon: "site", act: "site-scan", variant: "primary", size: "md", "data-first": true })}
      </div>`;
    }
    window.KZSite.nameParts(site);
    const shared = site.parts.filter((p) => p.pages.size > 1).length;
    const missed = site.errors.length;
    const moreCount = site.left.length;
    return `${UI.header("Whole site", { sub: `${S.SCAN_MODES[site.mode]?.label ? `${S.SCAN_MODES[site.mode].label} · ` : ""}${site.pages.length} page${site.pages.length === 1 ? "" : "s"} · ~${fmtTokens(window.KZSite.tokensOf(site))} tokens`, actions: UI.button({ icon: "refresh", act: "site-reset", variant: "ghost", title: "Scan again" }) })}
      <div class="pbody">
        <ol class="plist" aria-label="Captured pages">${site.pages
          .map((p, i) => `<li class="pli"><span class="pmeta sitep"><span class="pname">${esc(p.path)}</span><span class="psub">${p.parts.length} parts${p.title ? ` · ${esc(p.title)}` : ""}</span></span>${UI.button({ label: "Copy", variant: "ghost", "data-site-page": i, "aria-label": `Copy the prompt for ${p.path}` })}${UI.button({ icon: "download", variant: "ghost", "data-site-md": i, title: `Download ${p.slug}.md` })}</li>`)
          .join("")}</ol>
        ${missed || moreCount ? `<p class="lead sitep">${[missed && `${missed} page${missed === 1 ? "" : "s"} couldn't be captured`, moreCount && `${moreCount} more sub-route${moreCount === 1 ? "" : "s"} found but not visited`].filter(Boolean).join(". ")}. ${missed ? "The kit lists them." : ""}</p>` : ""}
        ${moreCount && state.siteCrawl ? `<div class="two" style="padding:0 12px 10px">${site.mode === "overview" ? UI.button({ label: "Go deeper: Detail", act: "site-deeper-detail", size: "sm" }) : ""}${UI.button({ label: `Dive deep (+${moreCount})`, act: "site-deeper-deep", size: "sm" })}</div>` : ""}
      </div>
      <div class="dfoot">
        ${note}
        <div class="two">
          ${UI.button({ label: "Copy all", icon: "copy", act: "site-copy", variant: "primary", size: "md", "data-first": true })}
          ${UI.button({ label: "Download .md", icon: "download", act: "site-md", size: "md" })}
        </div>
        <span class="desc">Every page in one text, about ${fmtTokens(Math.round(siteText().length / 4))} tokens. ${siteText().length > 600_000 ? "That is too long for most chats: copy one page at a time, or use the kit." : ""}</span>
        ${UI.button({ label: "Download site kit (.zip)", icon: "download", act: "site-zip", size: "md" })}
        <span class="desc">For a coding agent: a prompt, ${shared ? `${shared} shared part${shared === 1 ? "" : "s"}, ` : ""}exact HTML, CSS, pictures and assets for every page.</span>
      </div>`;
  }



  /** The 3D models of the ticked parts as files, without the rest of the pack. */
  const modelsOf = (parts) => parts.flatMap((p) => p.capsule.media || []).filter((m) => m.model?.glb && MEDIA.files.has(m.model.glb));
  function saveModels() {
    const models = modelsOf(uniqueParts());
    if (!models.length) return toast("No 3D model in these parts. Pick one with the 3D or 4D tool.");
    if (models.length === 1) saveFile(models[0].file.replace(/\.\w+$/, ".glb"), new Blob([MEDIA.modelBytes(models[0])], { type: "model/gltf-binary" }));
    else saveZip(models.map((m, i) => ({ name: `${i + 1}-${m.file.replace(/\.\w+$/, ".glb")}`, data: MEDIA.modelBytes(m) })), `killitz-${siteName()}-models.zip`);
    toast(`Downloaded ${models.length === 1 ? "the 3D model" : `${models.length} 3D models`} (.glb).`);
  }

  function run(act, trigger) {
    if (["pause", "markers"].includes(act) && state.menu === "more") closeMenu(true);
    if (act.startsWith("media-")) return state.busy ? undefined : startMedia(act.slice(6));
    const needItems = ["copy-notes", "send", "copy-prompt", "copy-code", "copy-react", "copy-svg", "copy-image", "copy-json", "copy-motion", "keep", "assets"];
    if (needItems.includes(act) && !state.items.length) return toast("Pick an element or scan the page first.");
    if (needItems.includes(act) && !chosen().length) return toast("No parts selected. Tick the parts to copy in the Parts list (L).");
    if (state.busy && !["close", "parts", "settings", "collapse", "markers", "pause", "design", "site", "site-stop", "pop-close", "look-stop"].includes(act)) return;
    switch (act) {
      case "pick":
        closeEditor(true);
        return setPicking(!(state.picking && state.tool === "pick"), "pick", 160); // after the button has filled
      case "text":
        closeMenu();
        closeEditor(true);
        if (state.picking && state.tool === "text") return setPicking(false);
        // The layer that keeps the page still while motion is recorded would also block selecting words.
        return motionDone().then(() => state.on && setPicking(true, "text"));
      case "scene-reload":
        return ask({ type: "kz:scene-reload", tool: state.tool }).then((res) => res?.error && toast(res.error));
      case "copy-model":
        if (state.menu !== "customize") closeMenu(); // there you may want to change more
        return saveModels();
      case "look-stop":
        return stopLooking();
      case "scan":
        closeMenu();
        closeEditor(true);
        return pageScan(startScan);
      case "views-scan": {
        const v = state.views;
        if (!v) return;
        closeMenu();
        return pageScan(() => scanPage(false, v.list.filter((x) => !v.off.has(x.id)), v.page));
      }
      case "pause":
        return setPaused(!state.paused);
      case "markers":
        state.markersOff = !state.markersOff;
        layer.classList.toggle("off", state.markersOff);
        announce(state.markersOff ? "Markers hidden." : "Markers shown.");
        return renderToolbar();
      case "parts":
      case "panel":
        return toggleMenu("parts", trigger);
      case "copy-menu":
        return toggleMenu("copy", trigger);
      case "settings":
      case "help":
        return toggleMenu(act);
      case "pick-start":
        closeMenu();
        return setPicking(true);
      case "review":
        return startReview();
      case "review-again":
        endReview();
        closeMenu();
        return startReview();
      case "review-copy":
        return reviewPrompt().then((text) => copyText(text, `${reviewed().length === 1 ? "The fix is" : `${reviewed().length} fixes are`} copied. Paste into your AI, then check again.`));
      case "review-save":
        return reviewPrompt().then((text) => (saveFile(`${siteName()}-design-check.md`, text, "text/markdown"), toast("Downloaded the design check.")));
      case "tools":
      case "more":
        return toggleMenu(act, trigger);
      case "customize":
        return openMenu("customize");
      case "apply":
        return state.picking && state.tool === "apply" ? setPicking(false) : startApply();
      case "recreate":
        if (state.menu === "recreate") return closeMenu();
        state.pic = null;
        return openMenu("recreate");
      case "keep":
        return keepDesign(uniqueParts()[0]);
      case "copy-motion":
        closeMenu();
        return taking("motion", "copy", items());
      case "cz-video":
        return saveVideo();
      case "cz-reset":
        delete customModel()?.custom;
        stopPreview();
        announce("Back to the original.");
        return renderMenu();
      case "design":
        return toggleMenu("design", trigger);
      case "ds-scan":
        return scanDesign();
      case "site":
        return toggleMenu("site", trigger);
      case "site-scan":
        return scanSite().catch((err) => toast(err?.message || "The site scan failed."));
      case "site-deeper-detail":
        return scanSite("detail").catch((err) => toast(err?.message || "The site scan failed."));
      case "site-deeper-deep":
        return scanSite("deep").catch((err) => toast(err?.message || "The site scan failed."));
      case "site-stop":
        if (state.siteRun) state.siteRun.stop = true;
        return renderMenu();
      case "site-reset":
        state.site = null;
        state.siteCrawl = null;
        discoverSiteRoutes(true);
        return renderMenu();
      case "site-copy":
        return copyText(siteText(), `Everything copied: ${state.site.pages.length} page${state.site.pages.length === 1 ? "" : "s"}, about ${fmtTokens(Math.round(siteText().length / 4))} tokens.`);
      case "site-md":
        saveFile(`${siteName()}-site.md`, siteText(), "text/markdown");
        return toast(`Downloaded ${siteName()}-site.md.`);
      case "site-zip":
        return siteKit().catch((err) => {
          state.busy = null;
          renderStatus();
          toast(err?.message || "Couldn't build the site kit.");
        });
      case "pop-close":
        return closeMenu(true);
      case "ds-reset":
        state.ds = null;
        return renderMenu();
      case "ds-zip":
        return designKit().catch((err) => {
          state.busy = null;
          renderStatus();
          toast(err?.message || "Couldn't build the brand kit.");
        });
      case "collapse":
        if (state.collapsed) return morphToolbar(() => (state.collapsed = false));
        closeMenu();
        closeEditor(true);
        setPicking(false);
        return morphToolbar(() => (state.collapsed = true));
      case "close":
        return turnOff();
      case "focus":
        state.collapsed = false;
        renderToolbar();
        return shadow.querySelector(".toolbar .logo")?.focus();
      case "clear":
        if (!state.confirmClear) {
          state.confirmClear = true;
          clearTimeout(state.confirmTimer);
          state.confirmTimer = setTimeout(() => {
            state.confirmClear = false;
            render();
          }, 3000);
          announce("Press Clear again to remove every part.");
          return render();
        }
        state.confirmClear = false;
        remember();
        clearAll();
        toast("All parts removed. Press U to undo.");
        announce("All parts removed.");
        return render();
      case "sel-all":
      case "sel-none":
        for (const it of state.items) it.off = act === "sel-none";
        announce(act === "sel-all" ? "Every part selected." : "No parts selected.");
        placeMarkers();
        render();
        return popEl.querySelector("[data-sel-all]")?.focus();
      case "undo":
        if (!state.undo) return toast("Nothing to undo.");
        // Parts added since then stay.
        state.items = [...state.undo.items, ...state.items.filter((it) => !state.undo.items.includes(it))];
        state.scan = state.undo.scan;
        state.undo = null;
        placeMarkers();
        render();
        announce("Parts restored.");
        return toast("Parts restored.");
      case "copy-prompt":
        if (state.menu !== "customize") closeMenu(); // there you may want to change more
        return motionDone().then(() => copyText(prompt(), `Prompt copied — ${chosen().length} part${chosen().length > 1 ? "s" : ""}${chosen().length < state.items.length ? ` of ${state.items.length}` : ""}. Paste it into your AI with the image (I).`).then((ok) => {
          if (ok) flash('[data-act="copy-prompt"]', "copy");
          if (ok && state.clearAfter) clearAll(true);
        }));
      case "copy-notes":
        closeMenu();
        return copyText(ANN.toMarkdown(state.items, { target: state.target, source: pageSource(), instructions: state.instructions }), `Notes copied as Markdown — ${chosen().length} note${chosen().length === 1 ? "" : "s"}, no design data.`);
      case "send":
        closeMenu();
        return sendToAgent().catch((err) => toast(err?.message || "Couldn't send the capture to your agent."));
      case "copy-code":
        closeMenu();
        return taking("html", "copy", items());
      case "copy-react":
        closeMenu();
        return taking("react", "copy", items());
      case "copy-svg":
        closeMenu();
        return taking("svg", "copy", uniqueParts());
      case "copy-json":
        closeMenu();
        return taking("json", "copy", uniqueParts().map((p) => ({ capsule: withNotes(p) })));
      case "copy-image":
        closeMenu();
        return copyImage();
      case "assets":
        if (state.menu !== "customize") closeMenu(); // there you may want to change more
        return downloadAssets().catch((err) => {
          state.busy = null;
          renderStatus();
          toast(err?.message || "Couldn't build the download.");
        });
    }
  }

  /** Keeps the parts as they are now, so U can bring back what is removed next. */
  function remember() {
    if (state.items.length) state.undo = { items: [...state.items], scan: state.scan };
  }
  function clearAll(undoable = false) {
    if (undoable && state.items.length) {
      remember();
      setTimeout(() => toast("Parts cleared after copying. Press U to undo."), 1400);
    }
    // After a copy only the copied (ticked) parts go; "Clear all" removes everything.
    state.items = undoable ? state.items.filter((it) => it.off) : [];
    if (!state.items.length) state.scan = false;
    closeEditor(true);
    placeMarkers();
    render();
  }

  // Brief ✓ on a toolbar button after it worked.
  function flash(sel, iconName) {
    const b = shadow.querySelector(`.toolbar ${sel}`);
    if (!b) return;
    // Only the icon changes, so a button with a name keeps its name and its width.
    const show = (n) => b.querySelector("svg")?.replaceWith(document.createRange().createContextualFragment(icon(n)));
    b.classList.add("ok");
    show("check");
    setTimeout(() => {
      b.classList.remove("ok");
      show(iconName);
    }, 1300);
  }

  // ---------- pause motion ----------
  const pauseStyle = document.createElement("style");
  pauseStyle.textContent = "*,*::before,*::after{animation-play-state:paused!important;transition:none!important;scroll-behavior:auto!important}";
  let pausedAnims = [];
  let pausedVideos = [];
  function setPaused(on) {
    state.paused = on;
    if (on) {
      pausedAnims = document.getAnimations().filter((a) => a.playState === "running");
      pausedAnims.forEach((a) => a.pause());
      pausedVideos = [...document.querySelectorAll("video")].filter((v) => !v.paused);
      pausedVideos.forEach((v) => v.pause());
      (document.head || document.documentElement).appendChild(pauseStyle);
    } else {
      pauseStyle.remove();
      pausedAnims.forEach((a) => {
        try {
          a.play();
        } catch {}
      });
      pausedVideos.forEach((v) => v.play().catch(() => {}));
      pausedAnims = [];
      pausedVideos = [];
    }
    announce(on ? "Page motion paused." : "Page motion resumed.");
    toast(on ? "Motion paused — capture the moment you want, then press P to resume." : "Motion resumed.");
    renderToolbar();
  }

  // ---------- names ----------
  const LEVEL_NAMES = { lite: "Lite", standard: "Standard", full: "Full" };
  const KINDS = { section: "Section", header: "Header", nav: "Navigation", footer: "Footer", main: "Main", aside: "Sidebar", article: "Article", form: "Form", a: "Link", button: "Button", img: "Image", ul: "List", ol: "List", li: "List item", h1: "Heading", h2: "Heading", h3: "Heading", h4: "Heading", p: "Paragraph", table: "Table", svg: "Icon", figure: "Figure", input: "Input", label: "Label", span: "Text" };
  const fmtTokens = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));
  function partName(c) {
    const kind = ((c.media || []).some((m) => m.model) && c.tree.tag === "div" ? "3D scene" : c.tree.tag === "svg" && c.selection.box.w > 80 ? "Drawing" : KINDS[c.tree.tag]) || (c.tree.tag === "div" ? "Block" : c.tree.tag);
    let text = "";
    const walk = (n) => {
      if (text) return;
      if (typeof n === "string") {
        const t = n.trim();
        if (t.length > 1) text = t;
        return;
      }
      if (n.sr) return;
      (n.children || []).forEach(walk);
    };
    walk(c.tree);
    if (text.length > 34) text = text.slice(0, 33) + "…";
    return text ? `${kind} · “${text}”` : kind;
  }
  const motionCount = (c) => (c.motion || []).length + c.keyframes.length;
  const metaLine = (c) =>
    `${c.view ? `${c.view.path.join(" › ")} · ` : ""}${c.selection.box.w}×${c.selection.box.h} · ${ANN.budget(c).over ? "⚠ " : ""}~${fmtTokens(c.stats.tokenEstimate)} tokens${motionCount(c) ? ` · ${motionCount(c)} motion` : ""}`;

  const MARKER_COLORS = [["#6d5dfc", "Violet"], ["#2563eb", "Blue"], ["#16a34a", "Green"], ["#ea580c", "Orange"], ["#db2777", "Pink"]];
  function setMarkerColor(c, save = true) {
    state.markerColor = c;
    ui.style.setProperty("--accent", c);
    if (save) chrome.storage?.local?.set({ markerColor: c }).catch(() => {});
  }

  // ---------- toolbar: draggable, collapsible, remembered ----------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  // ---------- features a person can switch off, so the toolbar shows only what they use ----------
  // [action, name, icon, what it does, key]
  const FEATURES = [
    ["Copy from a website", [
      ["scan", "Page", "scan", "Every part of this page at once"],
      ["site", "Site", "site", "Many pages in one folder", "W"],
      ["design", "Design system", "palette", "Colors, fonts and spacing", "D"],
      ["text", "Text", "text", "Notes on words you select", "T"],
      ...Object.entries(MEDIA.TOOLS).map(([id, t]) => [`media-${id}`, t.name, id, t.what[0].toUpperCase() + t.what.slice(1), t.key]),
    ]],
    ["Your own website", [
      ["review", "Check", "review", "What to fix on your page, and why", "Q"],
      ["apply", "Apply a design", "apply", "A copied design on your block", "B"],
    ]],
    ["More", [
      ["send", "Send to agent", "send", "Send captures to your MCP server", "S"],
      ["recreate", "Picture to prompt", "wand", "An image as SVG, 3D or video", "M"],
    ]],
  ];
  const ALL_FEATURES = FEATURES.flatMap(([, list]) => list.map(([act]) => act));
  const SIMPLE = ["scan", "review", "apply"]; // with Pick and Copy, all that most people need
  const isOff = (act) => !!state.featuresOff?.includes(act);
  function showFeatures() {
    for (const act of ALL_FEATURES) {
      const b = shadow.querySelector(`.toolbar .tb:not(.main)[data-act="${act}"]`);
      if (b) b.hidden = isOff(act);
    }
    shadow.querySelector('.toolbar [data-act="tools"]').hidden = ["text", "apply", "recreate", ...Object.keys(MEDIA.TOOLS).map((id) => `media-${id}`)].every(isOff);
    placeToolbar();
    placeGlide();
  }
  function switchFeature(act, on) {
    setFeatures(on ? (state.featuresOff || []).filter((x) => x !== act) : [...new Set([...(state.featuresOff || []), act])]);
  }
  function setFeatures(off) {
    state.featuresOff = off;
    // A tool that is switched off can't stay in use: its button would be the only way to stop it.
    if (state.picking && (off.includes(state.tool) || off.includes(`media-${state.tool}`))) setPicking(false);
    chrome.storage?.local?.set({ featuresOff: state.featuresOff }).catch(() => {});
    showFeatures();
    placeFloating();
  }

  chrome.storage?.local
    ?.get(["fullPrompt", "clips", "applyLast", "featuresOff", "toolbarPos", "clearAfter", "level", "markerColor", "passThrough"])
    .then(({ fullPrompt, clips, applyLast, featuresOff, toolbarPos, clearAfter, level, markerColor, passThrough } = {}) => {
      if (markerColor) setMarkerColor(markerColor, false);
      if (passThrough) state.passThrough = true;
      if (toolbarPos) state.pos = toolbarPos;
      if (clearAfter) state.clearAfter = true;
      if (level) state.level = level;
      if (fullPrompt) state.fullPrompt = true;
      if (Array.isArray(clips)) state.clips = clips;
      state.applyLast = applyLast;
      if (Array.isArray(featuresOff)) state.featuresOff = featuresOff;
      showFeatures();
    })
    .catch(() => {});

  function placeToolbar() {
    const s = toolbarEl.style;
    if (!state.pos) Object.assign(s, { left: "", top: "", right: "16px", bottom: "16px" });
    else {
      const r = toolbarEl.getBoundingClientRect();
      Object.assign(s, {
        left: `${clamp(state.pos.x, 8, innerWidth - r.width - 8)}px`,
        top: `${clamp(state.pos.y, 8, innerHeight - r.height - 8)}px`,
        right: "auto",
        bottom: "auto",
      });
    }
    toolbarEl.classList.toggle("below", toolbarEl.getBoundingClientRect().top < 140);
    placeFloating();
  }

  // Opening and closing: the bar grows out of the logo or folds back into it, from wherever it is right now.
  const MORPH_MS = 240;
  let morph = null;
  function morphToolbar(change, from = toolbarEl.offsetWidth) {
    const tools = shadow.querySelector(".tools");
    const faded = morph ? getComputedStyle(tools).opacity : from > 60 ? "1" : "0";
    const left = toolbarEl.getBoundingClientRect().left;
    morph?.stop();
    change();
    renderToolbar();
    placeToolbar();
    const to = toolbarEl.offsetWidth;
    if (reduceMotion() || from === to) return;
    const timing = { duration: MORPH_MS, easing: "cubic-bezier(.32,.72,0,1)" };
    const toLeft = parseFloat(toolbarEl.style.left);
    toolbarEl.classList.add("morph");
    const run = [
      toolbarEl.animate({ width: [`${from}px`, `${to}px`], ...(state.pos ? { left: [`${left}px`, `${toLeft}px`] } : {}) }, timing),
      tools.animate({ opacity: [faded, state.collapsed ? "0" : "1"] }, { ...timing, easing: "ease-out" }),
    ];
    const mine = (morph = {
      stop() {
        run.forEach((a) => a.cancel());
        toolbarEl.classList.remove("morph");
        morph = null;
      },
    });
    run[0].onfinish = () => {
      if (morph !== mine) return;
      mine.stop();
      placeFloating();
    };
  }

  // Drag the logo to move the toolbar; a click without moving collapses/expands it.
  const logo = shadow.querySelector(".logo");
  let dragFrom = null;
  logo.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const r = toolbarEl.getBoundingClientRect();
    dragFrom = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
    try {
      logo.setPointerCapture(e.pointerId);
    } catch {
      dragFrom = null; // the button is up again already
    }
  });
  logo.addEventListener("pointermove", (e) => {
    if (!dragFrom) return;
    const dx = e.clientX - dragFrom.x;
    const dy = e.clientY - dragFrom.y;
    if (!dragFrom.moved && Math.hypot(dx, dy) < 4) return;
    dragFrom.moved = true;
    toolbarEl.classList.add("dragging");
    state.pos = { x: dragFrom.left + dx, y: dragFrom.top + dy };
    placeToolbar();
  });
  logo.addEventListener("pointerup", () => {
    if (!dragFrom) return;
    const moved = dragFrom.moved;
    dragFrom = null;
    toolbarEl.classList.remove("dragging");
    if (moved) {
      chrome.storage?.local?.set({ toolbarPos: state.pos }).catch(() => {});
      state.suppressLogoClick = true;
      setTimeout(() => (state.suppressLogoClick = false), 0);
    }
  });
  window.addEventListener("resize", () => state.on && placeToolbar(), { passive: true });

  function renderToolbar() {
    toolbarEl.classList.toggle("collapsed", !!state.collapsed);
    shadow.querySelector(".tools").inert = !!state.collapsed;
    const n = state.items.length;
    const badge = shadow.querySelector(".logo .badge");
    badge.hidden = !state.collapsed || !n;
    badge.textContent = String(n);
    shadow.querySelector(".tb .n").textContent = n ? String(n) : "";
    const set = (act, attr, val) => shadow.querySelector(`.toolbar [data-act="${act}"]`)?.setAttribute(attr, val);
    // The first button is the tool in use, so a click on it always turns that tool off.
    const using = state.picking ? state.tool : "pick";
    const kind = MEDIA.TOOLS[using];
    const main = shadow.querySelector(".tb.main");
    const act = kind ? `media-${using}` : using;
    if (main.dataset.act !== act) {
      const name = kind ? kind.name : using === "text" ? "Text" : using === "apply" ? "Apply" : "Pick";
      main.dataset.act = act;
      main.innerHTML = `${icon(using)}<span class="tl" aria-hidden="true">${name}</span>`;
      main.setAttribute("aria-label", kind ? `Pick ${kind.what} (${name})` : using === "text" ? "Note on text" : using === "apply" ? "Pick the block to apply the design to" : "Pick elements");
      main.dataset.tip = kind ? `Stop picking ${kind.what}  ${kind.key}` : using === "text" ? "Stop selecting text  T" : using === "apply" ? "Stop  B" : "Click the part you want  V";
    }
    main.setAttribute("aria-pressed", String(!!state.picking));
    set("more", "aria-expanded", String(["more", "settings", "help", "design"].includes(state.menu)));
    set("tools", "aria-expanded", String(state.menu === "tools"));
    for (const m of ["parts", "copy-menu", "site"]) set(m, "aria-expanded", String(state.menu === (m === "copy-menu" ? "copy" : m) || (m === "copy-menu" && state.menu === "customize")));
    // The tool in use is filled: a scan while it runs or its list is open, a panel while it is open. One at a time,
    // so picking steps back until then.
    const page = !!state.looking || !!state.pageRun || state.menu === "views";
    shadow.querySelector('.toolbar [data-act="scan"]').classList.toggle("on", page);
    shadow.querySelector('.toolbar [data-act="scan"]').setAttribute("aria-busy", String(!!state.looking || !!state.pageRun));
    shadow.querySelector('.toolbar [data-act="site"]').classList.toggle("on", !!state.siteRun);
    toolbarEl.classList.toggle("using", page || !!state.menu);
    set("review", "aria-expanded", String(state.menu === "review"));
    requestAnimationFrame(placeGlide);
    for (const act of ["copy-prompt", "copy-menu"]) {
      const b = shadow.querySelector(`.toolbar [data-act="${act}"]`);
      if (b) b.disabled = (act === "copy-menu" ? !n : !chosen().length) || !!state.busy;
    }
  }

  /** The violet fill moves to the button in use, so you see what changed. */
  function placeGlide() {
    const glide = $(".glide");
    const b = [...shadow.querySelectorAll(".tools .tb")].find((x) => !x.hidden && (x.getAttribute("aria-expanded") === "true" || x.classList.contains("on"))) || (toolbarEl.classList.contains("using") ? null : shadow.querySelector('.tb.main[aria-pressed="true"]'));
    const on = !!b && b.offsetWidth > 0 && !state.collapsed;
    if (on) {
      // Coming back after it was away: start at the button, don't fly in from the last one.
      glide.classList.toggle("jump", !glide.classList.contains("on"));
      glide.style.setProperty("--x", `${b.offsetLeft}px`);
      glide.style.width = `${b.offsetWidth}px`;
    }
    glide.classList.toggle("on", on);
  }

  // ---------- status pill (progress) ----------
  function renderStatus() {
    statusEl.hidden = !state.busy;
    const stop = !!state.looking && !state.lookEnd;
    ui.classList.toggle("looking", !!state.looking);
    const words = statusEl.querySelector(".words");
    // Only the words change while the button is there, so a click on it isn't lost.
    if (state.busy && words && !!statusEl.querySelector("button") === stop) words.textContent = state.busy;
    else statusEl.innerHTML = state.busy ? `<span class="spin" aria-hidden="true"></span><span class="words">${esc(state.busy)}</span>${stop ? UI.button({ label: "Choose now", act: "look-stop", size: "sm", title: "Stop looking and choose (Esc)" }) : ""}` : "";
    placeFloating();
  }

  // Popovers and the status pill sit just above (or below) the toolbar, right-aligned with it.
  function placeFloating() {
    const r = toolbarEl.getBoundingClientRect();
    const below = r.top < 140;
    let offset = 8;
    for (const el of [statusEl, popEl]) {
      if (el.hidden || (el === popEl && swapping)) continue;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      // The tools and "more" menus open at their button; the wide panels line up with the bar's end.
      const from = el === popEl && state.menu === "tools" && shadow.querySelector('.toolbar [data-act="tools"]')?.getBoundingClientRect().left;
      const left = clamp(from ? from - 80 : r.right - w, 8, innerWidth - w - 8);
      const top = below ? r.bottom + offset : r.top - offset - h;
      Object.assign(el.style, { left: `${left}px`, top: `${clamp(top, 8, innerHeight - h - 8)}px` });
      if (el === popEl) {
        // It grows out of the button that opened it.
        const b = menuTrigger?.isConnected && menuTrigger.offsetWidth ? menuTrigger.getBoundingClientRect() : null;
        popEl.classList.toggle("below", below);
        popEl.style.setProperty("--from", b ? `${Math.round(clamp(b.left + b.width / 2 - left, 0, w))}px` : "100%");
      }
      offset += h + 8;
    }
  }


  // ---------- component kit: every control in the UI comes from these, so sizes, radii, type and focus match ----------
  // Sizes: controls are 28px (sm) or 32px (md); radius 8px (controls), 6px (inner), 12px (surfaces), full (pills).
  // Type: 13px primary, 12px secondary, 11px meta.
  const at = (o = {}) =>
    Object.entries(o)
      .filter(([, v]) => v !== false && v != null)
      .map(([k, v]) => (v === true ? k : `${k}="${esc(v)}"`))
      .join(" ");
  const UI = {
    // variant: outline | primary | ghost | danger-ghost; size: sm | md
    button: ({ label = "", icon: ic, act, variant = "outline", size = "sm", key, title, cls = "", ...rest } = {}) =>
      `<button type="button" class="btn ${{ outline: "", "danger-ghost": "ghost danger" }[variant] ?? variant} ${size}${label ? "" : " icon"}${cls ? " " + cls : ""}" ${at({ "data-act": act, title, "aria-label": label ? null : title, ...rest })}>${ic ? icon(ic) : ""}${label}${key ? kbd(key) : ""}</button>`,
    header: (title, { sub = "", actions = "" } = {}) =>
      `<div class="ph"><h2 id="uk-pop-title">${title}</h2>${sub ? `<span class="sub">${sub}</span>` : ""}<span class="ph-actions">${actions}<button type="button" class="btn ghost sm icon pclose" data-act="pop-close" aria-label="Close" title="Close (Esc)">${icon("close")}</button></span></div>`,
    segmented: (name, options, value, label) =>
      `<div class="seg" data-seg="${name}" role="group" aria-label="${esc(label)}">${options.map(([v, l]) => `<button type="button" data-val="${v}" aria-pressed="${String(v) === String(value)}">${l}</button>`).join("")}</div>`,
    switchRow: ({ field, label, desc, checked }) =>
      `<label class="switch"><span>${label}${desc ? `<span class="desc">${desc}</span>` : ""}</span><input type="checkbox" role="switch" data-field="${field}" ${checked ? "checked" : ""}></label>`,
    checkbox: ({ label = "", checked, cls = "chk", ...rest }) =>
      label ? `<label class="${cls}"><input type="checkbox" ${at(rest)} ${checked ? "checked" : ""}><span>${label}</span></label>` : `<input type="checkbox" class="${cls}" ${at(rest)} ${checked ? "checked" : ""}>`,
    field: ({ label, forId, labelId, control, desc }) =>
      `<div class="field">${forId ? `<label class="lbl" for="${forId}">${label}</label>` : `<span class="lbl" ${labelId ? `id="${labelId}"` : ""}>${label}</span>`}${control}${desc ? `<span class="desc">${desc}</span>` : ""}</div>`,
    menuItem: ({ act, icon: ic, label, desc, key, disabled, pressed }) =>
      `<button type="button" class="mi" data-act="${act}" ${pressed === undefined ? "" : `aria-pressed="${pressed}"`} ${disabled ? "disabled" : ""}>${ic}<span class="grow">${label}${desc ? `<span class="hint2">${desc}</span>` : ""}</span>${key ? kbd(key) : ""}</button>`,
    badge: (text, tone = "") => `<span class="chip${tone ? " " + tone : ""}">${text}</span>`,
    pill: (value, { copy = value, k = "" } = {}) => `<button type="button" class="pill" data-copy="${esc(copy)}" title="Copy ${esc(copy)}">${k ? `<span class="k">${k}</span> ` : ""}${esc(value)}</button>`,
    tag: (value, { k = "", title = "" } = {}) => `<span class="pill static" ${title ? `title="${esc(title)}"` : ""}>${k ? `<span class="k">${k}</span> ` : ""}${esc(value)}</span>`,
    empty: (title, body, actions) => `<div class="empty"><b>${title}</b>${body}${actions ? `<div class="row">${actions}</div>` : ""}</div>`,
  };

  // ---------- popovers: parts, copy, settings ----------
  let menuTrigger = null;
  let swapping = null; // the panel on its way from one size to the next
  function toggleMenu(name, trigger) {
    if (state.menu === name) return closeMenu();
    openMenu(name, trigger);
  }
  function openMenu(name, trigger) {
    hideTbTip();
    closeEditor(true);
    if (state.menu === "apply" && name !== "apply") endApply();
    if (state.menu === "review" && name !== "review") endReview();
    // From one panel to the next: the same card changes its size, it doesn't blink.
    const was = state.menu && !popEl.hidden && popEl.classList.contains("on") ? popEl.getBoundingClientRect() : null;
    swapping?.cancel();
    swapping = null;
    if (state.menu !== name) popEl.querySelector(".pbody")?.scrollTo(0, 0);
    state.menu = name;
    menuTrigger = trigger || shadow.querySelector(`.toolbar [data-act="${{ copy: "copy-menu", customize: "copy-menu", settings: "more", help: "more", design: "more", apply: "tools", recreate: "tools" }[name] || name}"]`);
    if (state.collapsed) state.collapsed = false;
    renderMenu();
    renderToolbar();
    if (name === "site" && !state.site && !state.siteRun) discoverSiteRoutes();
    fadeIn(popEl);
    placeFloating();
    if (was && !reduceMotion()) {
      const px = (b) => ({ left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
      const run = (swapping = popEl.animate([px(was), px(popEl.getBoundingClientRect())], { duration: 220, easing: "cubic-bezier(.22,1,.36,1)" }));
      run.onfinish = () => {
        if (swapping !== run) return;
        swapping = null;
        placeFloating(); // what changed meanwhile was measured in the wrong size
      };
      popEl.classList.add("swap");
      setTimeout(() => popEl.classList.remove("swap"), 240);
    }
    requestAnimationFrame(() => {
      popEl.classList.add("on");
      // Focus the first useful thing — a part, a menu item or the first field — never "Clear all".
      const first = ["[data-first]", ".prow", ".mi:not(:disabled)", "textarea", "select"].map((q) => popEl.querySelector(q)).find(Boolean);
      first?.focus({ preventScroll: true });
    });
  }
  function closeMenu(restoreFocus = false) {
    if (!state.menu) return;
    if (state.menu === "apply") endApply();
    if (state.menu === "review") endReview();
    state.menu = null;
    stopPreview();
    fadeOut(popEl);
    renderToolbar();
    if (restoreFocus) menuTrigger?.focus();
  }

  function partsHtml() {
    const total = uniqueParts().reduce((s, p) => s + p.capsule.stats.tokenEstimate, 0);
    const head = UI.header("Parts", {
      sub: state.items.length ? `${ANN.counts(state.items).open} open · ~${fmtTokens(total)} tokens` : "",
      actions: state.items.length ? UI.button({ label: state.confirmClear ? "Click again to clear" : "Clear all", act: "clear", variant: state.confirmClear ? "danger-ghost" : "ghost" }) : "",
    });
    if (!state.items.length)
      return `${head}<div class="pbody">${UI.empty(
        "Nothing captured yet",
        `<ol class="steps">
          <li><b>Pick</b> ${kbd("V")} — click an element, drag a region, ${kbd("Shift")} click several, or use the arrow keys and ${kbd("Enter")}.</li>
          <li><b>Note on text</b> ${kbd("T")} — select the words it's about.</li>
          <li>Or <b>scan the page</b> to capture every section in order.</li>
          <li>Write a note, then <b>copy the prompt</b> ${kbd("C")} and the <b>image</b> ${kbd("I")} into your AI.</li>
        </ol>`,
        UI.button({ label: "Pick", icon: "pick", act: "pick", "data-first": true }) + UI.button({ label: "Scan page", icon: "scan", act: "scan" }) + UI.button({ label: "Help", icon: "help", act: "help" }),
      )}</div>`;
    const sel = chosen().length;
    const all = sel === state.items.length;
    const bar = `<div class="selbar">
      ${UI.checkbox({ label: `${all ? "All" : sel} of ${state.items.length} selected`, checked: all, "data-sel-all": true, "aria-label": "Select every part" })}
      <span class="grow"></span>
      ${UI.button({ label: "Select all", act: "sel-all", variant: "ghost", disabled: all })}
      ${UI.button({ label: "Select none", act: "sel-none", variant: "ghost", disabled: !sel })}</div>`;
    const rows = state.items
      .map((it, i) => {
        const c = it.capsule;
        const over = ANN.budget(c).over;
        return `<li class="pli ${it.off ? "off" : ""}">${UI.checkbox({ cls: "pchk", checked: !it.off, "data-sel": it.id, "aria-label": `Include part ${i + 1} (${partName(c)}) when copying` })}<button type="button" class="prow" data-open="${it.id}" aria-label="Part ${i + 1}: ${esc(partName(c))}. ${esc(metaLine(c))}. ${ANN.STATUS_LABELS[it.status]}${it.note.trim() ? `. Note: ${esc(it.note.trim())}` : ""}. Open">
          <span class="num" style="--accent:${colorOf(it)}" aria-hidden="true">${i + 1}</span>
          <span class="thumb" aria-hidden="true"><img alt="" src="${it.screenshot}"></span>
          <span class="pmeta" aria-hidden="true"><span class="pname">${c.focus ? `${esc(c.focus.name)} · ` : ""}${esc(partName(c))}</span><span class="psub ${over ? "warn" : ""}">${esc(it.note.trim() || metaLine(c))}</span></span>
          ${it.status !== "pending" ? `<span class="pst" aria-hidden="true">${ANN.STATUS_LABELS[it.status]}</span>` : it.note.trim() ? '<span class="notedot" aria-hidden="true"></span>' : ""}
        </button></li>`;
      })
      .join("");
    return `${head}${bar}<div class="pbody"><ol class="plist" aria-label="Captured parts">${rows}</ol></div>
      <div class="dfoot"><div class="two">
        ${UI.button({ label: "Copy all", icon: "copy", act: "copy-prompt", variant: "primary", size: "md", disabled: !sel, title: "Copy one prompt with every selected part" })}
        ${UI.button({ label: "Download .md", icon: "download", "data-take": "prompt save", size: "md", disabled: !sel })}
      </div></div>`;
  }

  function copyHtml() {
    const disabled = !chosen().length;
    const n = chosen().length;
    const sub = state.items.length ? (n === state.items.length ? `${n} part${n === 1 ? "" : "s"}` : `${n} of ${state.items.length} parts selected`) : "";
    const item = (act, ic, label, desc, key) => UI.menuItem({ act, icon: ic, label, desc, key, disabled });
    // Copy on the left, the same thing as a file on the right.
    const both = (format, act, ic, label, desc, key) => `<div class="mrow">${item(act, ic, label, desc, key)}${UI.button({ label: `.${TAKES[format].ext}`, icon: "download", variant: "ghost", disabled, "data-take": `${format} save`, "aria-label": `Download the ${TAKES[format].label} as a .${TAKES[format].ext} file` })}</div>`;
    return `${UI.header("Copy", { sub })}<div class="pbody">
      ${both("prompt", "copy-prompt", icon("copy"), "Prompt for AI", "With your notes", "C")}
      ${both("html", "copy-code", icon("code"), "HTML", "Exact, no AI needed", "K")}
      ${both("react", "copy-react", icon("code"), "React", "One file, no packages", "R")}
      ${both("svg", "copy-svg", icon("palette"), "SVG", "Shapes you can edit", "G")}
      ${both("motion", "copy-motion", icon("motion"), "Motion only", "What moves, when and how")}
      ${both("json", "copy-json", icon("braces"), "JSON", "Short, for scripts and tools", "J")}
      ${item("copy-image", icon("image"), "Image", "All parts' screenshots, stacked", "I")}
      ${item("copy-notes", icon("note"), "Notes (Markdown)", "Only what you wrote", "N")}
      ${modelsOf(chosen()).length ? item("copy-model", icon("3d"), "3D model (.glb)", "Opens in Blender, three.js and other 3D tools") + item("customize", icon("sliders"), "Customize 3D", "Change colors, speed and moving parts first") : ""}
      <div class="msep"></div>
      ${isOff("apply") ? "" : item("keep", icon("apply"), "Use on my site", "Keep this design, then put it on a block of yours")}
      ${item("assets", icon("download"), "Everything (.zip)", "Prompt, code, SVG, images and fonts", "A")}
      ${item("send", icon("send"), "Send to your agent", "Through the Killitz MCP server", "S")}
    </div>`;
  }

  // ---------- the tools menu, and what is needed less often ----------
  function toolsHtml() {
    const using = state.picking ? state.tool : null;
    const item = (act, ic, label, desc, key, id) => UI.menuItem({ act, icon: icon(ic), label, desc, key, pressed: using === id });
    const cap = (t) => esc(t[0].toUpperCase() + t.slice(1));
    return `${UI.header("Tools")}<div class="pbody">
      ${isOff("text") ? "" : item("text", "text", "Text", "Words you select, with a note", "T", "text")}
      ${Object.entries(MEDIA.TOOLS).filter(([id]) => !isOff(`media-${id}`)).map(([id, t]) => item(`media-${id}`, id, t.name, cap(t.what), t.key, id)).join("")}
      ${isOff("apply") && isOff("recreate") ? "" : '<div class="msep"></div>'}
      ${isOff("apply") ? "" : item("apply", "apply", "Apply a design", state.clips?.length ? `“${esc(state.clips[0].name)}” to a block of yours` : "Put a copied design on your own block", "B", "apply")}
      ${isOff("recreate") ? "" : item("recreate", "wand", "Picture to prompt", "Rebuild an image as SVG, 3D or video", "M", "recreate")}
    </div>`;
  }
  const moreHtml = () => `${UI.header("More")}<div class="pbody">
      ${isOff("design") ? "" : `${UI.menuItem({ act: "design", icon: icon("palette"), label: "Design system", desc: "Colors, fonts and spacing of this site", key: "D" })}<div class="msep"></div>`}
      ${UI.menuItem({ act: "pause", icon: icon(state.paused ? "play" : "pause"), label: state.paused ? "Resume motion" : "Pause motion", desc: state.paused ? "Let the page move again" : "Hold the page still to pick one moment", key: "P" })}
      ${UI.menuItem({ act: "markers", icon: icon(state.markersOff ? "eyeOff" : "eye"), label: state.markersOff ? "Show markers" : "Hide markers", desc: "The numbers on your parts", key: "H" })}
      <div class="msep"></div>
      ${UI.menuItem({ act: "help", icon: icon("help"), label: "Help", desc: "Every tool, by what you want to do", key: "?" })}
      ${UI.menuItem({ act: "settings", icon: icon("settings"), label: "Settings", desc: "Turn tools on or off", key: "," })}
    </div>`;

  // ---------- customizing a 3D model before it is copied ----------
  let preview = null; // { m, box, view }
  const customModel = () => {
    const all = modelsOf(state.items);
    return all.includes(state.customOf) ? state.customOf : modelsOf(chosen())[0] || all[0];
  };
  function stopPreview() {
    preview?.view?.stop();
    preview = null;
  }
  function customizeHtml() {
    const m = customModel();
    if (!m) return `${UI.header("Customize 3D")}<div class="pbody">${UI.empty("No 3D model yet", "Pick a 3D scene with the 3D or 4D tool first.")}</div>`;
    const { colors, moving } = MEDIA.choices(m);
    const c = m.custom || {};
    const all = modelsOf(state.items);
    const background = c.background ?? m.model.background;
    const solid = /^#/.test(background);
    return `${UI.header("Customize 3D", { actions: UI.button({ label: "Reset", act: "cz-reset", variant: "ghost" }) })}
      <div class="czview" role="img" aria-label="Live preview of your version"><span class="words">Loading the preview…</span></div>
      <div class="pbody pad">
        ${all.length > 1 ? UI.field({ label: "Model", forId: "uk-cz-model", control: `<select id="uk-cz-model" data-cz="model">${all.map((x, i) => `<option value="${i}" ${x === m ? "selected" : ""}>${i + 1}. ${esc(x.file.replace(/\.\w+$/, ""))}</option>`).join("")}</select>` }) : ""}
        ${colors.length ? UI.field({ label: "Colors", control: `<div class="czcolors">${colors.slice(0, 24).map((x) => `<label class="czc" title="${esc(x.name)}${x.textured ? ": tints its picture" : ""}"><input type="color" data-cz="color" data-i="${x.material}" value="${(c.colors || []).find((y) => y.material === x.material)?.to || x.from}"><span>${esc(x.name)}</span></label>`).join("")}</div>`, desc: colors.length > 24 ? `${colors.length - 24} more are in the file.` : m.model.looks === "shapes" ? "This page paints its scene with code, so these are stand-in colors." : "" }) : ""}
        ${UI.field({ label: "Background", control: `<div class="row"><label class="czc"><input type="color" data-cz="background" value="${solid ? background : "#ffffff"}"><span>Color</span></label>${UI.checkbox({ label: "See-through", checked: !solid, "data-cz": "clear" })}</div>` })}
        ${moving.length || m.model.cameraPath ? UI.field({ label: "Speed", control: UI.segmented("czSpeed", [["0.5", "0.5×"], ["0.75", "0.75×"], ["1", "1×"], ["1.5", "1.5×"], ["2", "2×"]], c.speed || 1, "Speed") }) : ""}
        ${moving.length ? UI.field({ label: "Moving parts", control: `<div class="czcolors">${moving.slice(0, 24).map((x, i) => UI.checkbox({ label: esc(x.name), checked: !(c.still || []).some((y) => y.name === x.name), "data-cz": "part", "data-i": i })).join("")}</div>`, desc: moving.length > 24 ? `${moving.length - 24} more keep moving.` : "" }) : ""}
      </div>
      <div class="dfoot"><div class="dfmts">
        ${UI.button({ label: "Copy prompt", icon: "copy", act: "copy-prompt", variant: "primary" })}
        ${UI.button({ label: "Video", icon: "film", act: "cz-video", title: "Record the preview as a video" })}
        ${UI.button({ label: ".glb", icon: "download", act: "copy-model", title: "Download your version of the model" })}
        ${UI.button({ label: ".zip", icon: "download", act: "assets", title: "Download the model, its code and everything else" })}
      </div></div>`;
  }
  async function startPreview() {
    const m = customModel();
    const boxEl = popEl.querySelector(".czview");
    if (!m || !boxEl) return;
    const mine = (preview = { m, box: boxEl, view: null });
    try {
      if (!window.KZSceneView) await ask({ type: "kz:load-viewer" });
      if (preview !== mine) return;
      mine.view = window.KZSceneView(boxEl, m);
      await showCustom(m, true);
      boxEl.querySelector(".words")?.remove();
    } catch {
      if (preview === mine) boxEl.querySelector(".words").textContent = "No preview on this page. Your changes are still saved.";
    }
  }
  /** Puts the changes on the preview. Colors, speed and background are instant; other parts moving means the file again. */
  async function showCustom(m, file = false) {
    const view = preview?.view;
    if (!view) return;
    if (file) await view.load(MEDIA.modelBytes(m, { still: m.custom?.still }));
    for (const x of MEDIA.choices(m).colors) {
      const own = (m.custom?.colors || []).find((y) => y.material === x.material);
      if (own || !file) view.color(x.material, own?.to || x.from);
    }
    view.background(m.custom?.background ?? m.model.background);
    view.speed(m.custom?.speed || 1);
  }
  function customize(t) {
    const m = customModel();
    if (!m) return;
    const c = (m.custom ||= {});
    const { colors, moving } = MEDIA.choices(m);
    const kind = t.dataset.cz;
    if (kind === "color") {
      const x = colors.find((y) => y.material === Number(t.dataset.i));
      c.colors = (c.colors || []).filter((y) => y.material !== x.material);
      if (t.value !== x.from) c.colors.push({ material: x.material, name: x.name, from: x.from, to: t.value });
      if (!c.colors.length) delete c.colors;
    } else if (kind === "background" || kind === "clear") {
      const clear = popEl.querySelector('[data-cz="clear"]');
      if (kind === "background") clear.checked = false;
      c.background = clear.checked ? "transparent" : popEl.querySelector('[data-cz="background"]').value;
      if (c.background === m.model.background) delete c.background;
    } else if (kind === "part") {
      const x = moving[Number(t.dataset.i)];
      c.still = (c.still || []).filter((y) => y.name !== x.name);
      if (!t.checked) c.still.push(x);
      if (!c.still.length) delete c.still;
    } else if (kind === "speed") {
      if (Number(t.dataset.val) === 1) delete c.speed;
      else c.speed = Number(t.dataset.val);
    }
    if (!Object.keys(c).length) delete m.custom;
    showCustom(m, kind === "part").catch(() => {});
  }
  popEl.addEventListener("input", (e) => {
    if (!e.target.dataset.cz) return;
    e.stopPropagation();
    if (e.target.dataset.cz === "model") {
      state.customOf = modelsOf(state.items)[Number(e.target.value)];
      stopPreview();
      return renderMenu();
    }
    customize(e.target);
  });
  popEl.addEventListener("change", (e) => e.target.dataset.cz && e.stopPropagation());
  popEl.addEventListener("click", (e) => {
    const b = e.target.closest?.('[data-seg="czSpeed"] [data-val]');
    if (!b) return;
    e.stopPropagation();
    for (const x of b.parentElement.children) x.setAttribute("aria-pressed", String(x === b));
    customize({ dataset: { cz: "speed", val: b.dataset.val } });
  });

  const KEYS = [
    ["Tools", [["Pick a part", "V"], ["Text", "T"], ["Whole site", "W"], ["Design system", "D"], ["Check my page", "Q"], ["Apply a design", "B"], ["Picture to prompt", "M"], ...Object.values(MEDIA.TOOLS).map((t) => [t.name, t.key])]],
    ["Copy", [["Prompt", "C"], ["Image", "I"], ["HTML", "K"], ["React", "R"], ["SVG", "G"], ["JSON", "J"], ["Notes", "N"], ["Everything (.zip)", "A"]]],
    ["Window", [["Your parts", "L"], ["Undo", "U"], ["Pause motion", "P"], ["Markers", "H"], ["To the toolbar", "F"], ["Settings", ","], ["Help", "?"], ["Stop or close", "Esc"]]],
  ];
  function settingsHtml() {
    const tab = state.settingsTab || "tools";
    const color = state.markerColor || MARKER_COLORS[0][0];
    const opt = (v, l) => `<option value="${v}" ${state.target === v ? "selected" : ""}>${l}</option>`;
    const off = state.featuresOff || [];
    const simple = ALL_FEATURES.every((act) => off.includes(act) !== SIMPLE.includes(act));
    const body = {
      tools: () => `<div class="stools">
        ${UI.field({ label: "Show me", control: UI.segmented("preset", [["simple", "The basics"], ["all", "Every tool"]], simple ? "simple" : off.length ? "" : "all", "Which tools to show"), desc: simple ? "Pick, Page, Check, Apply and Copy." : off.length ? `Your own choice: ${ALL_FEATURES.length - off.length} of ${ALL_FEATURES.length} on.` : "Everything is on. Turn off what you don't use." })}
        ${FEATURES.map(([title, list]) => `<div class="sgroup" role="group" aria-label="${title}"><h3>${title}</h3>${list.map(([act, name, ic, desc, key]) => `<label class="srow switch">${icon(ic)}<span class="grow">${name}<small>${esc(desc)}</small></span>${key ? kbd(key) : ""}<input type="checkbox" role="switch" data-feature="${act}" ${isOff(act) ? "" : "checked"}></label>`).join("")}</div>`).join("")}
        <span class="desc">What you turn off is hidden, and its key does nothing. Pick and Copy always stay.</span></div>`,
      copy: () => `
        ${UI.field({ label: "Build it with", forId: "uk-target", control: `<select id="uk-target" data-field="target" data-first>${opt("next-tailwind", "Next.js + Tailwind (GSAP, Motion)")}${opt("react-tailwind", "React + Tailwind")}${opt("html-tailwind", "HTML + Tailwind")}</select>` })}
        ${UI.field({ label: "Instructions for the AI", forId: "uk-instructions", control: `<textarea id="uk-instructions" data-field="instructions" rows="3" placeholder="Added to the top of every prompt, e.g. “Use my brand color #0ea5e9 and my own copy”">${esc(state.instructions)}</textarea>` })}
        ${UI.field({ label: "Output detail", control: UI.segmented("level", [["lite", "Lite"], ["standard", "Standard"], ["full", "Full"]], state.level, "Output detail"), desc: "How much to capture. Lite is smallest; Full adds images and every SVG." })}
        <div class="switches">
          ${UI.switchRow({ field: "short", label: "Short prompts", desc: "The same design in about a quarter fewer tokens. Off writes everything out, and JSON is the raw capture.", checked: !state.fullPrompt })}
          ${UI.switchRow({ field: "anonymize", label: "Replace brands", desc: "Ask the AI to swap logos and brand names for placeholders.", checked: state.anonymize })}
          ${UI.switchRow({ field: "clearAfter", label: "Clear after copy", desc: "Remove the copied parts once the prompt is copied (U undoes it). Copy the image first.", checked: state.clearAfter })}
        </div>
        <span class="desc">Capture only designs you have the right to use.</span>`,
      look: () => `
        ${UI.field({
          label: "Marker color",
          labelId: "uk-color-label",
          control: `<div class="swatches" role="radiogroup" aria-labelledby="uk-color-label">${MARKER_COLORS.map(([c, n]) => `<button type="button" class="swatch" role="radio" aria-checked="${c === color}" aria-label="${n}" title="${n}" data-color="${c}" style="background:${c}"></button>`).join("")}</div>`,
        })}
        <div class="switches">
          ${UI.switchRow({ field: "block", label: "Hold the page while I pick", desc: "Clicks pick a part and don't open links.", checked: !state.passThrough })}
        </div>
        ${UI.field({ label: "Toolbar", control: `<div class="row">${UI.button({ label: "Move it back to the corner", act: "reset-pos" })}</div>`, desc: "Drag the logo to move it. Click the logo to fold it." })}`,
      keys: () => `<div class="keys">${KEYS.map(([title, list]) => `<h3>${title}</h3>${list.map(([name, k]) => `<div><span>${name}</span>${kbd(k)}</div>`).join("")}`).join("")}</div>
        <span class="desc">${/Mac/.test(navigator.platform) ? `${kbd("⌥")} ${kbd("⇧")} ${kbd("C")}` : `${kbd("Alt")} ${kbd("Shift")} ${kbd("C")}`} opens and closes Killitz on any page.</span>`,
    }[tab]();
    return `${UI.header("Settings", { sub: `v${esc(chrome.runtime.getManifest?.().version || "")}` })}
      <div class="tabs">${UI.segmented("settingsTab", [["tools", "Tools"], ["copy", "Copying"], ["look", "Look"], ["keys", "Keys"]], tab, "Settings")}</div>
      <div class="pbody pad">${body}</div>`;
  }

  // ---------- design check: your page, the way a careful designer looks at it ----------
  const REVIEW = window.KZReview;
  const reviewLayer = $(".rvlayer");
  const pageKey = () => location.origin + location.pathname;
  async function startReview() {
    if (state.menu === "review") return closeMenu();
    if (state.busy) return;
    const skipped = state.review?.skipped || new Set();
    closeMenu();
    closeEditor(true);
    setPicking(false);
    const step = (p) => {
      state.busy = `Checking the design… ${Math.round(p * 100)}%`;
      renderStatus();
    };
    step(0);
    renderToolbar();
    try {
      await motionDone();
      await REVIEW.lookThrough(step);
      await frames();
      const result = REVIEW.check();
      const { reviews = {} } = (await chrome.storage?.local?.get("reviews").catch(() => ({}))) || {};
      const last = reviews[pageKey()];
      // A fix counts when the same rule passes now, at the same width.
      const fixed = last?.width === result.width ? last.rules.filter((x) => result.passed.includes(x)).length : 0;
      const keep = Object.entries({ ...reviews, [pageKey()]: { at: Date.now(), width: result.width, rules: [...new Set(result.findings.map((f) => f.rule))] } }).sort((a, b) => b[1].at - a[1].at).slice(0, 20);
      chrome.storage?.local?.set({ reviews: Object.fromEntries(keep) }).catch(() => {});
      state.review = { result, fixed, skipped, open: 0, place: 0, tried: new Map() };
    } catch (err) {
      console.error(err);
      toast("Couldn't check this page.");
    }
    state.busy = null;
    renderStatus();
    if (!state.on || !state.review) return renderToolbar();
    openMenu("review");
    const n = state.review.result.findings.length;
    announce(n ? `Design check done. ${n} thing${n === 1 ? "" : "s"} to look at.` : "Design check done. Nothing to fix.");
  }
  const reviewed = () => state.review.result.findings.filter((f) => !state.review.skipped.has(f.key));
  function reviewHtml() {
    const v = state.review;
    if (!v) return `${UI.header("Design check")}<div class="pbody">${UI.empty("Not checked yet", "", UI.button({ label: "Check this page", act: "review-again", variant: "primary" }))}</div>`;
    const { result } = v;
    const list = reviewed();
    const many = (lv) => list.filter((f) => f.level === lv).length;
    const [a, b, c] = ["fix", "better", "polish"].map(many);
    const words = [a && `${a} to fix first`, b && `${b} to improve`, c && `${c} to polish`].filter(Boolean).join(", ");
    const row = (f) => {
      const open = v.open === f.id, skip = v.skipped.has(f.key);
      const n = f.els.length;
      return `<li class="rvi${open ? " open" : ""}${skip ? " skip" : ""}" data-level="${f.level}">
        <button type="button" class="rvb" data-rv="${f.id}" aria-expanded="${open}"><span class="rvn" aria-hidden="true">${f.id}</span><span class="grow">${esc(f.title)}<span class="hint2">${REVIEW.GROUPS[f.group]}${n > 1 ? ` · ${n} places` : ""}</span></span>${icon("down")}</button>
        ${open ? `<div class="rvd"><dl><dt>Why</dt><dd>${esc(f.why)}${f.link ? ` <a href="${f.link}" target="_blank" rel="noreferrer">The rule</a>` : ""}</dd><dt>Fix</dt><dd class="do">${esc(f.fix)}</dd></dl>
          <div class="rvacts">${n > 1 ? `${UI.button({ icon: "up", variant: "ghost", title: "Previous place", "data-rvgo": -1 })}<span class="of">${v.place + 1} of ${n}</span>${UI.button({ icon: "down", variant: "ghost", title: "Next place", "data-rvgo": 1 })}` : n ? UI.button({ label: "Show", icon: "eye", variant: "ghost", "data-rvgo": 0 }) : ""}
          ${f.css && n ? UI.button({ label: v.tried.has(f.id) ? "Undo" : "Try the fix", icon: v.tried.has(f.id) ? "refresh" : "wand", "data-rvtry": f.id, "aria-pressed": String(v.tried.has(f.id)), title: "Only on this screen. Your code doesn't change." }) : ""}
          ${UI.button({ label: skip ? "Put back" : "Leave out", variant: "ghost", "data-rvskip": f.id, title: "It's meant to be this way" })}</div></div>` : ""}</li>`;
    };
    return `${UI.header("Design check", { sub: `${result.width}px wide` })}<div class="pbody">
      <div class="rvsum"><span class="rvring" style="--p:${Math.round((result.passed.length / result.of) * 100)}"><svg viewBox="0 0 58 58" aria-hidden="true"><circle cx="29" cy="29" r="26" pathLength="100"/><circle cx="29" cy="29" r="26" pathLength="100"/></svg>${result.passed.length}</span>
        <p><b>${result.passed.length} of ${result.of} checks pass</b>${words || "Nothing left to fix."}${v.fixed ? ` <span class="good">${v.fixed} fixed since last time.</span>` : ""}</p></div>
      ${Object.entries(REVIEW.LEVELS).map(([lv, name]) => {
        const some = result.findings.filter((f) => f.level === lv);
        return some.length ? `<h3 class="rvh" data-level="${lv}">${name}</h3><ul class="rvl">${some.map(row).join("")}</ul>` : "";
      }).join("")}
      <details class="rvok"${result.findings.length ? "" : " open"}><summary>${icon("check")}${result.passed.length} things are fine</summary><ul>${result.passed.map((x) => `<li>${icon("check")}${REVIEW.RULES[x][1]}</li>`).join("")}</ul></details>
    </div>
    <div class="dfoot"><div class="rvgo">
      ${UI.button({ label: `Copy ${list.length === 1 ? "the fix" : `${list.length || ""} fixes`} for my AI`, icon: "copy", act: "review-copy", variant: "primary", size: "md", disabled: !list.length, title: "What, why, the exact change and where it is in your code" })}
      ${UI.button({ icon: "download", act: "review-save", size: "md", disabled: !list.length, title: "Download as a .md file" })}
      ${UI.button({ icon: "refresh", act: "review-again", size: "md", title: "Check again" })}
    </div></div>`;
  }
  /** Numbered pins on the page, and a box around every place of the open finding. */
  function placeReview() {
    const v = state.review;
    if (state.menu !== "review" || !v) return reviewLayer.replaceChildren();
    layer.classList.add("off"); // two kinds of numbers on one page would be read as one
    const want = [];
    for (const f of v.result.findings) {
      if (v.skipped.has(f.key) && v.open !== f.id) continue;
      const open = v.open === f.id;
      if (open) f.els.slice(0, 60).forEach((el, i) => want.push({ k: `b${f.id}-${i}`, cls: `rvbox${i === v.place ? " on" : ""}`, el, f }));
      const el = open ? f.els[v.place] : f.els[0];
      if (el) want.push({ k: `p${f.id}`, cls: `rvpin${open ? " on" : ""}`, el, f, pin: true });
    }
    const had = new Map([...reviewLayer.children].map((n) => [n.dataset.k, n]));
    const taken = [];
    for (const w of want) {
      let n = had.get(w.k);
      had.delete(w.k);
      if (!n) {
        n = document.createElement(w.pin ? "button" : "div");
        n.dataset.k = w.k;
        n.dataset.level = w.f.level;
        if (w.pin) Object.assign(n, { type: "button", textContent: w.f.id }), (n.dataset.rvpin = w.f.id), n.setAttribute("aria-label", `${w.f.id}: ${w.f.title}`);
        reviewLayer.append(n);
      }
      n.className = w.cls;
      const r = w.el.isConnected ? w.el.getBoundingClientRect() : null;
      const visible = !!r && r.width > 0 && r.bottom > 0 && r.top < innerHeight;
      n.style.display = visible ? "" : "none";
      if (!visible) continue;
      if (!w.pin) Object.assign(n.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
      else {
        // Pins of findings about the same element stand side by side.
        let [x, y] = [clamp(r.left - 4, 14, innerWidth - 14), clamp(r.top - 4, 14, innerHeight - 14)];
        while (taken.some(([a, b]) => Math.abs(a - x) < 20 && Math.abs(b - y) < 20)) x += 22;
        taken.push([x, y]);
        Object.assign(n.style, { left: `${x}px`, top: `${y}px` });
      }
    }
    for (const n of had.values()) n.remove();
  }
  function showFinding(id, place = 0) {
    const v = state.review;
    v.open = id;
    const f = v.result.findings.find((x) => x.id === id);
    v.place = f?.els.length ? (place + f.els.length) % f.els.length : 0;
    renderMenu();
    popEl.querySelector(`[data-rv="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: reduceMotion() ? "auto" : "smooth" });
    const el = f?.els[v.place];
    if (el?.isConnected) {
      const r = el.getBoundingClientRect();
      // Only when it is out of sight or under the panel.
      const p = popEl.getBoundingClientRect();
      const hidden = r.top < 8 || r.bottom > innerHeight - 70 || (r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top && r.left > p.left - 40);
      if (hidden) el.scrollIntoView({ block: r.height > innerHeight * 0.7 ? "start" : r.left > p.left - 40 ? "start" : "center", behavior: reduceMotion() ? "auto" : "smooth" });
    }
    placeReview();
  }
  /** Puts the fix on the page, only on this screen, so you can see it before you ask for it. */
  function tryFix(f) {
    const { tried } = state.review;
    if (tried.has(f.id)) return undoTry(f.id);
    tried.set(f.id, f.els.filter((el) => el.isConnected).map((el) => {
      const was = Object.keys(f.css).map((k) => [k, el.style.getPropertyValue(k), el.style.getPropertyPriority(k)]);
      for (const [k, x] of Object.entries(f.css)) el.style.setProperty(k, x, "important");
      return [el, was];
    }));
    toast("This is how it would look. Only here: your code didn't change.");
  }
  function undoTry(id) {
    const { tried } = state.review || {};
    for (const [el, was] of tried?.get(id) || []) for (const [k, x, p] of was) x ? el.style.setProperty(k, x, p) : el.style.removeProperty(k);
    tried?.delete(id);
  }
  function endReview() {
    for (const id of [...(state.review?.tried.keys() || [])]) undoTry(id);
    reviewLayer.replaceChildren();
    layer.classList.toggle("off", !!state.markersOff);
  }
  /** The fixes for your AI, with the file and line of the first place of each where your dev server knows it. */
  async function reviewPrompt() {
    const list = reviewed();
    const end = Date.now() + 4000;
    for (const f of list) {
      const el = f.els[0];
      if (!el?.isConnected || f.seen[0].source || Date.now() > end) continue;
      el.setAttribute("data-kz-target", "");
      const at = await Promise.race([ask({ type: "kz:block-source" }).catch(() => null), sleep(1500)]);
      el.removeAttribute("data-kz-target");
      if (!at?.file) {
        if (!at?.component) break; // not a page a dev server made: none of the others will say either
        continue;
      }
      f.seen[0].source = `${at.file}${at.line ? `:${at.line}` : ""}`;
    }
    return REVIEW.toPrompt(state.review.result, list, { url: location.href, title: document.title, instructions: state.instructions });
  }

  // ---------- help: every tool, by what you want to do ----------
  const GOALS = [
    ["From a website you like", [["pick", "pick", "Copy one part", "Click it, then Copy", "V"], ["scan", "scan", "Copy the whole page", "Every part, in order"], ["site", "site", "Copy a whole website", "Up to 100 pages, as one folder", "W"], ["design", "palette", "Get its colors and fonts", "As CSS, Tailwind or shadcn", "D"], ["tools", "3d", "Get its 3D, motion or drawings", "Each has its own tool"]]],
    ["On your own website", [["review", "review", "Check my design", "What to fix, why, and how", "Q"], ["apply", "apply", "Put a copied design on my page", "Your words, their layout", "B"]]],
    ["More", [["recreate", "wand", "Turn a picture into code", "SVG, 3D or video", "M"], ["settings", "settings", "Turn tools on or off", "Keep only what you use", ","]]],
  ];
  const helpHtml = () => `${UI.header("What do you want to do?")}<div class="pbody">${GOALS.map(([title, list]) => {
    const some = list.filter(([act]) => !isOff(act));
    return some.length ? `<h3 class="mh">${title}</h3>${some.map(([act, ic, label, desc, key]) => UI.menuItem({ act: act === "pick" ? "pick-start" : act, icon: icon(ic), label, desc, key })).join("")}` : "";
  }).join("")}</div>`;

  // ---------- a copied design on a block of your own page ----------
  const APPLY = window.KZApply;
  const RECREATE = window.KZRecreate;
  /** Keeps a part for later, on any site. The last eight stay. */
  async function keepDesign(it) {
    if (!it) return;
    const thumb = await smaller(it.screenshot, 320).catch(() => "");
    const { clips = [] } = await chrome.storage.local.get("clips");
    const clip = { id: `${Date.now()}`, name: partName(it.capsule).replace(/^.*“|”$/g, "") || "Design", site: location.hostname, thumb, capsule: it.capsule };
    state.clips = [clip, ...clips.filter((c) => JSON.stringify(c.capsule.selection) !== JSON.stringify(clip.capsule.selection) || c.site !== clip.site)].slice(0, 8);
    await chrome.storage.local.set({ clips: state.clips });
    closeEditor(true);
    // Saved at once, so you can leave right away. Motion that is still being recorded is added when it is ready.
    if (it.motionPending)
      motionDone().then(async () => {
        const { clips: now = [] } = await chrome.storage.local.get("clips");
        state.clips = now.map((c) => (c.id === clip.id ? { ...c, capsule: it.capsule } : c));
        await chrome.storage.local.set({ clips: state.clips });
      }).catch(() => {});
    toast(it.capsule.selection?.box?.h > 2600 ? "Design kept, but it is most of a page. One section works better in a block." : "Design kept. On your own page, press B and click your block.");
    announce("Design kept. On your own page, press B and pick your block.");
  }
  async function smaller(url, w) {
    const img = await loadImage(url);
    const c = document.createElement("canvas");
    c.width = Math.min(w, img.width);
    c.height = Math.max(1, Math.round((c.width / img.width) * img.height));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.8);
  }
  async function startApply() {
    closeMenu();
    closeEditor(true);
    const { clips = [] } = await chrome.storage.local.get("clips");
    state.clips = clips;
    if (!clips.length) return toast("Pick a design first, then choose “Use on my site”.");
    if (!shadow.activeElement?.matches(":focus-visible")) shadow.activeElement?.blur();
    setPicking(true, "apply");
    announce("Click the block of yours that should get the design. Escape to stop.");
  }
  async function chooseBlock(el, inside = null) {
    setPicking(false);
    if (el === document.body) return toast("Pick one block, not the whole page.");
    endApply(); // a hidden block can't be measured
    if (!inside) {
      const clip = state.clips.find((c) => c.id === state.applyLast?.clip) || state.clips[0];
      const list = APPLY.listOf(el, clip.capsule);
      if (list !== el) inside = [el];
      el = list;
    }
    const look = APPLY.lookOf(el), mine = APPLY.readBlock(el);
    const r = el.getBoundingClientRect();
    const first = mine.intro.find((l) => l.text) || mine.items.flat().find((l) => l.text);
    const classes = [...el.querySelectorAll("[class]")].slice(0, 60).map((x) => x.getAttribute("class")).join(" ");
    const tailwind = /(^|\s)(?:[a-z]+:)*(?:p|px|py|gap|text|bg|rounded|flex|grid|w|h|mt|mb)-[\w[]/.test(classes) && /(^|\s)(flex|grid|block|items-[a-z]+)(\s|$)/.test(`${classes} ${el.className?.baseVal ?? el.className}`);
    const target = { url: location.href.replace(/#.*$/, ""), selector: window.KZEngine.shortSelector(el), w: Math.round(r.width), h: Math.round(r.height), starts: (first?.text || "").slice(0, 60), file: "", component: "", stack: tailwind ? "Tailwind CSS" : "" };
    const last = state.applyLast;
    const clip = state.clips.find((c) => c.id === last?.clip) || state.clips[0];
    state.apply = { el, inside: inside || [], look, mine, target, clip, options: { ...APPLY.DEFAULTS, ...(last?.clip === clip.id ? last.options : {}) }, shown: null, view: "new", score: "" };
    openMenu("apply");
    showDesign();
    // Which file it is in: only local pages in development say so.
    el.setAttribute("data-kz-target", "");
    const at = await ask({ type: "kz:block-source" }).catch(() => null);
    el.removeAttribute("data-kz-target");
    if (state.apply?.el !== el || !at || at.error) return;
    Object.assign(target, { file: at.file || "", line: at.line || 0, component: at.component || "", usedIn: at.usedIn || "", stack: [at.framework, target.stack].filter(Boolean).join(", ") });
    const where = popEl.querySelector("[data-ap-where]");
    if (where) where.innerHTML = whereHtml(target);
    placeFloating();
  }
  const whereHtml = (t) => t.file ? `<b title="${esc(t.file)}">${esc(t.file.split("/").pop())}${t.line ? `:${t.line}` : ""}</b><span class="sub">${t.component ? `&lt;${esc(t.component)}&gt; · ` : ""}${t.w}×${t.h}</span>` : `<b title="${esc(t.file || t.selector)}">${esc(t.file ? `${t.file}${t.line ? `:${t.line}` : ""}` : t.starts || t.selector)}</b><span class="sub">${t.component ? `&lt;${esc(t.component)}&gt; · ` : ""}${t.w}×${t.h}px</span>`;
  /** Makes the design again with the options as they are, and puts it on the page. */
  function showDesign() {
    const a = state.apply;
    if (!a) return;
    a.made = APPLY.make(a.clip.capsule, a.mine, a.look, a.options);
    if (a.shown) a.shown.update(a.made);
    else {
      a.shown = APPLY.show(a.el, a.made);
      a.shown.original(a.view === "mine");
    }
    settleWords(a);
    document.fonts.ready.then(() => state.apply === a && a.view !== "mine" && settleWords(a)); // their font has other widths
    a.score = "";
    const say = popEl.querySelector("[data-ap-say]");
    if (say) say.innerHTML = applySays();
    clearTimeout(a.counting);
    a.counting = setTimeout(() => {
      const small = state.apply === a && popEl.querySelector("[data-ap-tokens]");
      if (small) small.textContent = `~${fmtTokens(Math.round(APPLY.prompt(a.clip.capsule, a.made, a.target, a.options, state.instructions).length / 4))}`;
    }, 250);
    state.applyLast = { clip: a.clip.id, options: a.options };
    chrome.storage.local.set({ applyLast: state.applyLast }).catch(() => {});
    placeMarkers();
    placeFloating();
  }
  function settleWords(a) {
    if (a.options.content !== "mine" || a.view === "mine") return;
    const { smaller, long } = APPLY.settle(a.shown.root, a.made, a.mine);
    a.made.smaller = (a.made.smaller || 0) + smaller;
    a.made.long = long;
    const say = popEl.querySelector("[data-ap-say]");
    if (say && !a.score) say.innerHTML = applySays();
  }
  function endApply() {
    state.apply?.shown?.remove();
    state.apply = null;
    placeMarkers();
  }
  function applySays() {
    const { made, score } = state.apply;
    if (score) return score;
    const { theirs, mine } = made.cards;
    const box = state.apply.clip.capsule.selection?.box;
    return [
      box?.h > 2600 ? `<b>This design is most of a page (${Math.round(box.w)}×${Math.round(box.h)}).</b> One section of it will fit your block much better.` : "",
      theirs && mine && theirs !== mine ? `Their design has ${theirs} cards, yours has ${mine}.${mine > theirs ? " The last ones repeat." : ""}` : "",
      !theirs && mine && state.apply.options.content === "mine" ? `This design is one piece, so it has no place for your ${mine} cards.` : "",
      theirs && !mine && state.apply.options.content === "mine" ? "No cards found in your block, so your words fill their first places." : "",
      made.long?.length ? `<b>${made.long.length} text${made.long.length > 1 ? "s are" : " is"} too long for ${made.long.length > 1 ? "their places" : "its place"}:</b> “${esc(made.long[0].slice(0, 40))}${made.long[0].length > 40 ? "…" : ""}”. Shorter words will look better.` : made.smaller ? `${made.smaller} long text${made.smaller > 1 ? "s were" : " was"} made smaller to fit.` : "",
      made.samples ? `${made.samples} picture${made.samples > 1 ? "s are" : " is"} still theirs.` : "",
      made.left.length && (theirs || !mine) ? `${made.left.length} thing${made.left.length > 1 ? "s" : ""} of yours had no place. The prompt lists ${made.left.length > 1 ? "them" : "it"}.` : "",
    ].filter(Boolean).join(" ");
  }
  function applyHtml() {
    const a = state.apply;
    if (!a) return `${UI.header("Apply a design")}<div class="pbody">${UI.empty("No block chosen", "Press B, then click the block of yours that should change.")}</div>`;
    const o = a.options;
    const keep = (key, label, ic) => `<button type="button" class="apchip" data-ap="${key}" data-flip aria-pressed="${o[key] === "mine"}" title="${label}: yours when on, theirs when off">${icon(ic)}${label}</button>`;
    const share = (v, min, max) => `${(((v - min) / (max - min)) * 100).toFixed(1)}%`;
    const bar = (key, label, min, max, step) => `<div class="apbar${key === "speed" && !o.motion ? " off" : ""}" data-bar="${key}" style="--p:${share(o[key], min, max)}"><label for="uk-ap-${key}">${label}</label><output>${o[key]}×</output><input type="range" id="uk-ap-${key}" data-ap="${key}" min="${min}" max="${max}" step="${step}" value="${o[key]}"></div>`;
    const accent = o.accent || APPLY.accentOf(a.clip.capsule)?.v;
    const hex = /^#[0-9a-f]{6}$/i.test(accent) ? accent : "#6d5dfc";
    const many = state.clips.length > 1;
    const name = `<b>${esc(a.clip.name)}</b><span class="sub">${esc(a.clip.site)}</span>`;
    return `${UI.header("Apply a design")}
      <div class="pbody pad">
        <div class="apflow">
          <div class="apart">${a.clip.thumb ? `<img alt="" src="${a.clip.thumb}">` : `<span class="apic">${icon("image")}</span>`}${many ? `<label class="grow">${name}<select data-ap="clip" aria-label="Design to apply">${state.clips.map((c) => `<option value="${c.id}" ${c === a.clip ? "selected" : ""}>${esc(c.name)} · ${esc(c.site)}</option>`).join("")}</select></label><span class="apact" style="padding:0 6px;color:var(--muted-foreground)">${icon("down")}</span>` : `<div class="grow">${name}</div>`}</div>
          <div class="apart"><button type="button" class="apic" data-act="apply" title="Choose another block" aria-label="Choose another block">${icon("pick")}</button><div class="grow" data-ap-where>${whereHtml(a.target)}</div>
            <span class="apact">${UI.button({ icon: "up", variant: "ghost", "data-ap": "wider", title: "Wider: the block around this one", disabled: !a.el.parentElement || a.el.parentElement === document.body })}${UI.button({ icon: "down", variant: "ghost", "data-ap": "narrower", title: "Narrower: back to the smaller block", disabled: !a.inside.length })}</span></div>
        </div>
        <div class="seg" role="group" aria-label="Show on the page"><button type="button" data-ap="view" data-v="new" aria-pressed="${a.view === "new"}">New design</button><button type="button" data-ap="view" data-v="mine" aria-pressed="${a.view === "mine"}">My block now</button></div>
        <div class="apscore" data-ap-say role="status">${a.made ? applySays() : "Placing it…"}</div>
        <section class="apsec"><h3>Keep mine</h3><div class="apchips">${keep("content", "Words", "text")}${keep("pictures", "Pictures", "image")}${keep("colors", "Colors", "palette")}${keep("fonts", "Fonts", "type")}</div></section>
        <section class="apsec"><h3>Adjust${UI.button({ label: "Reset", variant: "ghost", "data-ap": "reset" })}</h3><div class="apbars">
          ${accent ? `<label class="apbar flat"><span>Accent</span><span class="sw"><code data-ap-hex>${hex}</code><input type="color" data-ap="accent" aria-label="Accent color" value="${hex}"></span></label>` : ""}
          ${bar("radius", "Corners", 0, 2, 0.1)}
          ${bar("space", "Padding", 0.5, 1.5, 0.05)}
          <label class="apbar flat switch"><span>Motion</span><input type="checkbox" role="switch" data-ap="motion" ${o.motion ? "checked" : ""}></label>
          ${bar("speed", "Speed", 0.25, 3, 0.25)}
        </div></section>
      </div>
      <div class="dfoot">
        <div class="apgo">
          ${UI.button({ label: `Copy prompt <small data-ap-tokens></small>`, icon: "copy", "data-ap": "take", "data-v": "md copy", variant: "primary" })}
          ${UI.button({ label: "Check", icon: "check", "data-ap": "check", title: "After your AI built it: how close is your block to this design?" })}
          ${UI.button({ icon: "more", "data-ap": "more", title: "Other formats", "aria-expanded": "false" })}
        </div>
        <div class="apmore" hidden>
          ${UI.button({ label: ".md", icon: "download", "data-ap": "take", "data-v": "md save", title: "Download the prompt" })}
          ${UI.button({ label: ".json", icon: "download", "data-ap": "take", "data-v": "json save", title: "Download as JSON" })}
          ${UI.button({ label: "React", icon: "copy", "data-ap": "take", "data-v": "react copy", title: "Copy the finished block as one React file" })}
          ${UI.button({ label: "HTML", icon: "copy", "data-ap": "take", "data-v": "html copy", title: "Copy the finished block as HTML and CSS" })}
        </div>
      </div>`;
  }
  async function takeApplied(v) {
    const a = state.apply;
    const [format, how] = v.split(" ");
    const parts = [{ capsule: a.made.capsule }];
    const text = {
      md: () => APPLY.prompt(a.clip.capsule, a.made, a.target, a.options, state.instructions),
      json: () => APPLY.json(a.clip.capsule, a.made, a.target, a.options),
      react: () => window.KZFormat.buildReact(parts),
      html: () => window.KZFormat.buildCode(parts),
    }[format]();
    if (how === "copy") return copyText(text, format === "md" ? `Prompt copied, about ${fmtTokens(Math.round(text.length / 4))} tokens. Paste it into your AI.` : `${format === "react" ? "React" : "HTML"} copied.`);
    saveFile(`apply-${window.KZFormat.componentName(a.made.capsule).toLowerCase()}.${format}`, text, format === "md" ? "text/markdown" : "application/json");
    toast("Downloaded.");
  }
  /** A picture of the design and one of your block, with everything held still, compared pixel by pixel. */
  async function checkBlock() {
    const a = state.apply;
    if (!a || state.busy) return;
    if (!a.el.isConnected) return toast("Your block was replaced. Choose “Other block” and pick it again.");
    state.busy = "Comparing…";
    renderStatus();
    a.score = "";
    const before = popEl.querySelector("[data-ap-say]");
    if (before) before.textContent = "Comparing your block with the design…";
    shield.style.display = "block";
    const held = [];
    const hold = (list) => {
      for (const x of list) {
        try {
          held.push([x, x.currentTime, x.playState]);
          x.pause();
          const end = x.effect?.getComputedTiming().endTime;
          x.currentTime = Number.isFinite(end) ? end : 0;
        } catch {}
      }
    };
    try {
      a.shown.original(false);
      await frames();
      hold(a.shown.root.getAnimations());
      const wanted = await screenshot(a.shown.host);
      a.shown.original(true);
      await frames();
      hold(a.el.getAnimations({ subtree: true }));
      const got = await screenshot(a.el);
      const s = await APPLY.score(wanted.url, got.url);
      const off = Math.round((s.height[1] - s.height[0]) / (devicePixelRatio || 1));
      const num = (v, label) => `<span><b>${v}%</b>${label}<i style="--p:${v}%"></i></span>`;
      a.score = `<div class="apnums">${num(s.near, "the same")}${num(s.detail, "of the details")}</div>${Math.abs(off) > 2 ? `Your block is ${Math.abs(off)}px too ${off > 0 ? "tall" : "short"}: fix that first.` : "The size matches."}`;
      state.applyScore = s;
    } catch (err) {
      toast(err?.message || "The check didn't work.");
    } finally {
      for (const [x, t, was] of held) {
        try {
          x.currentTime = t;
          if (was === "running") x.play();
        } catch {}
      }
      a.shown?.original(a.view === "mine");
      shield.style.display = "none";
      state.busy = null;
      renderStatus();
      const say = popEl.querySelector("[data-ap-say]");
      if (say && state.apply === a) say.innerHTML = applySays();
      placeFloating();
    }
  }
  function changeApply(t) {
    const a = state.apply;
    const key = t.dataset.ap;
    if (!a) return;
    if (key === "take") return takeApplied(t.dataset.v);
    if (key === "check") return checkBlock();
    if (key === "wider") return chooseBlock(a.el.parentElement, [...a.inside, a.el]);
    if (key === "narrower") return chooseBlock(a.inside.at(-1), a.inside.slice(0, -1));
    if (key === "more") {
      const row = popEl.querySelector(".apmore");
      row.hidden = !row.hidden;
      t.setAttribute("aria-expanded", String(!row.hidden));
      return placeFloating();
    }
    if (key === "reset") {
      a.options = { ...a.options, accent: "", radius: 1, space: 1, speed: 1, motion: true };
      a.panel = null;
      showDesign();
      return renderMenu();
    }
    if (t.dataset.v) for (const x of t.parentElement.children) x.setAttribute("aria-pressed", String(x === t));
    if (key === "view") {
      a.view = t.dataset.v;
      return a.shown?.original(a.view === "mine");
    }
    if (key === "clip") {
      a.clip = state.clips.find((c) => c.id === t.value) || a.clip;
      a.options = { ...a.options, accent: "" };
      a.panel = null;
      showDesign();
      return renderMenu();
    }
    if ("flip" in t.dataset) {
      a.options[key] = a.options[key] === "mine" ? "theirs" : "mine";
      t.setAttribute("aria-pressed", String(a.options[key] === "mine"));
    } else a.options[key] = t.type === "checkbox" ? t.checked : t.type === "range" ? Number(t.value) : t.value;
    if (t.type === "range") {
      t.parentElement.style.setProperty("--p", `${((t.value - t.min) / (t.max - t.min)) * 100}%`);
      t.previousElementSibling.textContent = `${t.value}×`;
    }
    if (key === "accent") popEl.querySelector("[data-ap-hex]").textContent = t.value;
    if (key === "motion") popEl.querySelector('[data-bar="speed"]').classList.toggle("off", !t.checked);
    showDesign();
  }

  // ---------- a picture to a prompt, an SVG, 3D or a video ----------
  const isPicture = (c) => /^(img|picture|svg|canvas|video)$/.test(c.tree.tag) || ((c.images || []).length === 1 && c.stats.nodes < 4);
  async function openPicture(url, name = "picture") {
    try {
      const facts = RECREATE.facts(await RECREATE.read(url));
      state.pic = { url, name, facts, options: { ...RECREATE.DEFAULTS, ...(state.pic?.options || {}) } };
      if (state.menu === "recreate") renderMenu();
      else openMenu("recreate");
    } catch (err) {
      toast(err?.message || "This picture can't be read.");
    }
  }
  function openFile(file) {
    if (!file || !/^image\//.test(file.type)) return toast("Choose a picture: PNG, JPG, WebP, GIF or SVG.");
    const r = new FileReader();
    r.onload = () => openPicture(r.result, file.name.replace(/\.\w+$/, ""));
    r.readAsDataURL(file);
  }
  function recreateHtml() {
    const p = state.pic;
    if (!p)
      return `${UI.header("Picture to prompt")}<div class="pbody pad">
        <label class="drop" data-rc-drop><input type="file" accept="image/*" data-rc="file" data-first><b>Drop a picture here, paste it, or choose a file</b><span>It stays on this computer</span></label>
        <span class="desc">Or pick a picture on this page and choose “Rebuild it”.</span></div>`;
    const o = p.options, f = p.facts;
    const seg = (key, options, label) => `<span>${label}</span><div class="seg" role="group" aria-label="${label}">${options.map(([v, l]) => `<button type="button" data-rc="${key}" data-v="${v}" aria-pressed="${String(o[key]) === v}">${l}</button>`).join("")}</div>`;
    return `${UI.header("Picture to prompt", { actions: UI.button({ label: "Other picture", "data-rc": "other", variant: "ghost" }) })}
      <div class="pbody pad">
        <div class="apart"><img alt="" src="${esc(p.url)}"><div class="grow"><b>${esc(p.name)}</b><span class="sub">${f.width}×${f.height}px · ${{ flat: "flat colors", shaded: "shaded", photo: "photo" }[f.look]} · ${f.palette.length} colors</span></div></div>
        <div class="dsws">${f.palette.slice(0, 8).map((c) => `<button type="button" class="dot" style="background:${c.color}" data-copy="${c.color}" title="${c.color} · ${c.share}%" aria-label="Copy ${c.color}"></button>`).join("")}</div>
        <div class="seg" role="group" aria-label="Rebuild it as">${Object.entries(RECREATE.KINDS).map(([k, v]) => `<button type="button" data-rc="kind" data-v="${k}" aria-pressed="${o.kind === k}">${v.name}</button>`).join("")}</div>
        <div class="aprow">
          ${o.kind === "video" ? "" : seg("code", o.kind === "svg" ? [["file", "SVG file"], ["react", "React"]] : [["file", "three.js"], ["react", "React"]], "Code")}
          ${seg("style", [["same", "Same"], ["flat", "Flat"], ["line", "Line"], ["soft", "Soft 3D"]], "Style")}
          ${seg("colors", [["same", "Same"], ["mine", "Mine"]], "Colors")}
          ${o.colors === "mine" ? `<span>My color</span><label class="czc"><input type="color" data-rc="color" aria-label="My color" value="${o.color}"><span data-rc-color>${o.color}</span></label>` : ""}
          ${seg("moves", o.kind === "video" ? [["false", "Once"], ["true", "Loop"]] : [["false", "Still"], ["true", "Moves"]], "Motion")}
          ${o.kind === "svg" ? "" : seg("seconds", [["3", "3 s"], ["5", "5 s"], ["10", "10 s"], ["15", "15 s"]], "Length")}
        </div>
        ${UI.field({ label: "Anything else?", forId: "uk-rc-note", control: `<textarea id="uk-rc-note" data-rc="note" rows="2" placeholder="Optional, e.g. “Make the sky night”">${esc(o.note)}</textarea>` })}
      </div>
      <div class="dfoot"><div class="dprompts">
        ${UI.button({ label: "Copy prompt", icon: "copy", "data-rc": "take", "data-v": "md copy", variant: "primary" })}
        ${UI.button({ label: "Copy picture", icon: "image", "data-rc": "picture", title: "Paste it into your AI together with the prompt" })}
      </div><div class="dfmts">
        ${UI.button({ label: ".md", icon: "download", "data-rc": "take", "data-v": "md save", title: "Download the prompt" })}
        ${UI.button({ label: ".json", icon: "download", "data-rc": "take", "data-v": "json save", title: "Download as JSON" })}
        ${UI.button({ label: ".svg", icon: "download", "data-rc": "take", "data-v": "svg save", title: f.look === "photo" ? "A traced SVG. On a photo it is only a rough poster." : "A traced SVG you can edit, made without AI" })}
      </div></div>`;
  }
  async function changePicture(t) {
    const p = state.pic, key = t.dataset.rc;
    if (key === "file") return openFile(t.files?.[0]);
    if (key === "other") {
      state.pic = null;
      return renderMenu();
    }
    if (!p) return;
    if (key === "note") return void (p.options.note = t.value);
    if (key === "color") {
      p.options.color = t.value;
      popEl.querySelector("[data-rc-color]").textContent = t.value;
      return;
    }
    if (key === "picture") {
      try {
        const img = await loadImage(p.url);
        const c = Object.assign(document.createElement("canvas"), { width: img.naturalWidth || p.facts.width, height: img.naturalHeight || p.facts.height });
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const blob = await new Promise((r) => c.toBlob(r, "image/png"));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        return toast("Picture copied. Paste it into your AI with the prompt.");
      } catch {
        return toast("The page blocked the clipboard.");
      }
    }
    if (key === "take") {
      const [format, how] = t.dataset.v.split(" ");
      const text = format === "svg" ? p.facts.svg : RECREATE.brief(p.facts, p.options, format);
      if (how === "copy") return copyText(text, "Prompt copied. Paste it into your AI together with the picture.");
      saveFile(`${p.name.replace(/[^\w-]+/g, "-").slice(0, 40).toLowerCase() || "picture"}${format === "svg" ? "" : `-${p.options.kind}`}.${format}`, text, { md: "text/markdown", json: "application/json", svg: "image/svg+xml" }[format]);
      return toast(format === "svg" && p.facts.look === "photo" ? "Downloaded. A photo only traces into a rough poster." : "Downloaded.");
    }
    p.options[key] = key === "moves" ? t.dataset.v === "true" : key === "seconds" ? Number(t.dataset.v) : t.dataset.v;
    p.panel = null;
    renderMenu();
  }
  // Both panels listen here, before the handlers every panel shares.
  for (const [attr, run] of [["ap", changeApply], ["rc", changePicture]]) {
    popEl.addEventListener("click", (e) => {
      const b = e.target.closest?.(`button[data-${attr}]`);
      if (!b || b.disabled) return;
      e.stopPropagation();
      Promise.resolve(run(b)).catch((err) => toast(err?.message || "That didn't work."));
    });
    for (const type of ["input", "change"])
      popEl.addEventListener(type, (e) => {
        const t = e.target;
        if (!t.dataset[attr]) return;
        e.stopPropagation();
        // A slider or color answers while it moves, a list or file once it is chosen.
        if ((type === "change") === (t.localName === "select" || t.type === "file" || t.type === "checkbox")) run(t);
      });
  }
  popEl.addEventListener("dragover", (e) => {
    const d = e.target.closest?.("[data-rc-drop]");
    if (d) e.preventDefault(), d.classList.add("over");
  });
  popEl.addEventListener("dragleave", (e) => e.target.closest?.("[data-rc-drop]")?.classList.remove("over"));
  popEl.addEventListener("drop", (e) => {
    if (!e.target.closest?.("[data-rc-drop]")) return;
    e.preventDefault();
    openFile(e.dataTransfer.files[0]);
  });
  window.addEventListener("paste", (e) => {
    if (state.menu !== "recreate" || state.pic) return;
    const file = [...(e.clipboardData?.files || [])].find((f) => /^image\//.test(f.type));
    if (file) e.preventDefault(), e.stopImmediatePropagation(), openFile(file);
  }, true);
  /** The 3D preview as a video file, one whole loop of it. */
  async function saveVideo() {
    const m = customModel();
    if (!preview?.view || state.busy) return toast("The preview isn't ready yet.");
    const seconds = Math.min(20, Math.max(2, (m.model.duration || 5) / (m.custom?.speed || 1)));
    state.busy = `Recording ${Math.round(seconds)} seconds…`;
    renderStatus();
    try {
      const { blob, ext } = await preview.view.record(seconds, m.w / m.h);
      saveFile(`${m.file.replace(/\.\w+$/, "")}.${ext}`, blob);
      toast(`Video downloaded (${Math.max(1, Math.round(blob.size / 1024))} KB).`);
    } catch (err) {
      toast(err?.message || "This browser can't record the preview.");
    } finally {
      state.busy = null;
      renderStatus();
    }
  }

  // ---------- design system: tokens, brand, tech and data for the whole site ----------
  const DS_SUBSETS = [["all", "All"], ["colors", "Colors"], ["type", "Type"], ["layout", "Grid"], ["effects", "Shape"], ["motion", "Motion"], ["brand", "Brand"]];
  async function scanDesign() {
    const T = window.KZTokens;
    if (!T) return toast("Reload the page, then open Killitz again.");
    state.busy = "Reading this page's design tokens…";
    renderStatus();
    renderMenu();
    try {
      const here = await T.scanPage(ask);
      const pages = [here];
      const extra = here.navLinks.slice(0, Math.max(0, state.dsPages - 1));
      if (extra.length) {
        state.busy = `Scanning ${extra.length} linked page${extra.length > 1 ? "s" : ""} in background tabs…`;
        renderStatus();
        const res = await ask({ type: "kz:scan-pages", urls: extra });
        for (const p of res?.pages || []) if (!p.error) pages.push(p);
      }
      state.ds = T.finalize(pages);
      state.dsRaw = pages;
      announce(`Design system ready: ${state.ds.colors.palette.length} colors, ${state.ds.typography.scale.length} text styles, ${state.ds.tech.length} technologies.`);
      toast(`Scanned ${pages.length} page${pages.length > 1 ? "s" : ""}. Copy the tokens or a prompt below.`);
    } catch (err) {
      toast(`Scan failed: ${err?.message || err}`);
    }
    state.busy = null;
    renderStatus();
    if (state.menu !== "design") openMenu("design");
    else renderMenu();
  }

  function designHtml() {
    const ds = state.ds;
    if (!ds)
      return `${UI.header("Design system")}
      <div class="pbody pad">
        <p class="lead">Scan the site for its design tokens — brand colors, fonts and type scale, spacing, grid, radius, shadows and motion — plus its logo, tech stack and data. Copy any part as CSS, a Tailwind theme, a shadcn theme, token JSON, or an AI prompt.</p>
        ${UI.field({ label: "Pages", control: UI.segmented("dsPages", [[1, "This page"], [4, "+3 linked"], [8, "+7 linked"]], state.dsPages, "Pages to scan"), desc: "Linked pages open in background tabs and close when read." })}
        ${state.busy ? `<button type="button" class="btn primary md" disabled><span class="spin"></span>Scanning…</button>` : UI.button({ label: "Scan design system", icon: "palette", act: "ds-scan", variant: "primary", size: "md", "data-first": true })}
      </div>`;
    const sw = (c, label) => `<button type="button" class="dsw" data-copy="${esc(c)}" title="Copy ${esc(c)}" aria-label="${esc(label || c)}: ${esc(c)}. Copy"><span class="swatch-chip" style="background:${esc(c)}"></span>${label ? `<span class="k">${esc(label)}</span>` : ""}<span class="v">${esc(c)}</span></button>`;
    const none = '<span class="desc">None found</span>';
    const group = (label, body) => `<span class="lbl2">${label}</span>${body}`;
    const sec = (id, title, count, body, open = false) =>
      `<details class="dsec" ${open ? "open" : ""} data-sec="${id}"><summary><span>${title}</span><span class="sub">${count}</span></summary><div class="dbody">${body}</div></details>`;
    const logo = ds.brand.logo
      ? `<img class="dlogo" style="background:${esc(ds.brand.logo.bg || "transparent")}" alt="${esc(ds.brand.name || "")} logo" src="${esc(ds.brand.logo.url || `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ds.brand.logo.svg)}`)}">`
      : "";
    const brand = `<div class="dbrand">${logo}<div class="dbmeta"><b>${esc(ds.brand.name || location.hostname)}</b><span class="sub">${ds.source.pages.length} page${ds.source.pages.length > 1 ? "s" : ""} · ${esc(location.hostname)}</span></div></div>
      <div class="dsws">${ds.brand.palette.map((c, i) => sw(c, i ? "" : "Brand")).join("")}</div>`;
    const colors = `<div class="dgrid">${Object.entries(ds.colors.roles).map(([k, v]) => sw(v, k)).join("")}</div>
      <div class="dsws">${ds.colors.palette.slice(0, 24).map((c) => `<button type="button" class="dot" style="background:${esc(c.value)}" data-copy="${esc(c.value)}" title="${esc(c.value)}${c.varName ? ` · ${esc(c.varName)}` : ""} · ${c.uses.join(", ")}" aria-label="Copy ${esc(c.value)}"></button>`).join("")}</div>
      ${ds.colors.siteVars.length ? `<span class="desc">${ds.colors.siteVars.length} color variables in their CSS${ds.colors.dark.length ? `, ${ds.colors.dark.length} for dark mode` : ""}.</span>` : ""}`;
    const type = `<div class="pills">${[["Body", ds.typography.body], ["Headings", ds.typography.heading], ["Code", ds.typography.mono]].filter(([, f]) => f).map(([k, f]) => UI.pill(f, { k })).join("")}</div>
      <ul class="dtype">${ds.typography.scale.map((t) => `<li><button type="button" data-copy="${esc(`font: ${t.weight} ${t.size}/${t.lineHeight} ${t.family};${t.letterSpacing !== "normal" ? ` letter-spacing: ${t.letterSpacing};` : ""}`)}" title="Copy as CSS"><span class="tsample" style="font-family:${esc(t.stack)};font-size:${Math.min(parseFloat(t.size), 28)}px;font-weight:${esc(t.weight)};letter-spacing:${esc(t.letterSpacing)}">${esc(t.sample.slice(0, 28) || "Aa")}</span><span class="tmeta"><b>${esc(t.name)}</b> ${esc(t.size)} / ${esc(t.lineHeight)} · ${esc(t.weight)}</span></button></li>`).join("")}</ul>`;
    const pills = (list) => (list.length ? `<div class="pills">${list.map((v) => UI.pill(v)).join("")}</div>` : none);
    const layout = [
      group(`Spacing · base ${ds.spacing.base}px`, pills(ds.spacing.scale.map((v) => `${v}px`))),
      group("Containers", pills(ds.layout.containers.map((c) => c.value))),
      group("Breakpoints", pills(ds.layout.breakpoints.map((b) => b.value))),
      group("Grids", pills(ds.layout.grids.slice(0, 6).map((g) => g.value))),
    ].join("");
    const effects = [
      group(`Radius${ds.radii.button ? ` · buttons ${esc(ds.radii.button)}` : ""}`, `<div class="pills">${ds.radii.values.map((x) => `<button type="button" class="pill rad" data-copy="${esc(x.value)}" title="Copy ${esc(x.value)}"><span style="border-radius:${esc(x.value)}"></span>${esc(x.value)}</button>`).join("")}</div>`),
      group("Shadows", ds.shadows.length ? `<div class="shws">${ds.shadows.map((x) => `<button type="button" class="shw" data-copy="${esc(x.value)}" title="${esc(x.value)}" aria-label="Copy shadow ${esc(x.value)}"><span style="box-shadow:${esc(x.value)}"></span></button>`).join("")}</div>` : none),
    ].join("");
    const motion = group("Durations", pills(ds.motion.durations.map((d) => d.value))) + group("Easings", pills(ds.motion.easings.map((e) => e.value)));
    const tech = `${ds.tech.length ? `<div class="pills">${ds.tech.map((t) => UI.tag(`${t.name}${t.version ? ` ${t.version}` : ""}`, { k: t.category, title: t.evidence || "" })).join("")}</div>` : '<span class="desc">Nothing recognised.</span>'}
      <span class="desc">${[ds.data.manifest && "web manifest", ds.data.jsonLd?.length && `${ds.data.jsonLd.length} JSON-LD block${ds.data.jsonLd.length > 1 ? "s" : ""}`, ds.data.next && "Next.js page data"].filter(Boolean).join(" · ") || "No structured data found."} ${ds.assets.fonts.length} font files, ${ds.assets.images.length} key images.</span>`;
    const copyBtn = (fmt, label, variant = "outline", ic) => UI.button({ label, icon: ic, variant, "data-ds-copy": fmt });
    return `${UI.header("Design system", { actions: UI.button({ icon: "refresh", act: "ds-scan", variant: "ghost", title: "Scan again" }) })}
      <div class="pbody">
        ${sec("brand", "Brand", `${ds.brand.palette.length} colors`, brand, true)}
        ${sec("colors", "Colors", ds.colors.palette.length, colors, true)}
        ${sec("type", "Typography", `${ds.typography.scale.length} styles`, type)}
        ${sec("layout", "Spacing &amp; grid", `${ds.spacing.scale.length} steps`, layout)}
        ${sec("effects", "Radius &amp; shadows", ds.radii.values.length + ds.shadows.length, effects)}
        ${sec("motion", "Motion", ds.motion.durations.length + ds.motion.easings.length, motion)}
        ${sec("tech", "Tech &amp; data", ds.tech.length, tech)}
      </div>
      <div class="dfoot">
        ${UI.field({ label: "Copy", control: UI.segmented("dsSubset", DS_SUBSETS, state.dsSubset, "What to copy") })}
        <div class="dprompts">${copyBtn("prompt", "Apply to my project", "primary", "copy")}${copyBtn("prompt-new", "Start from scratch")}</div>
        <div class="dfmts">${copyBtn("tailwind", "Tailwind")}${copyBtn("css", "CSS vars")}${copyBtn("shadcn", "shadcn")}${copyBtn("json", "JSON")}${UI.button({ icon: "download", act: "ds-zip", title: "Download brand kit (.zip)" })}</div>
      </div>`;
  }

  const DS_LABEL = { prompt: "“Apply to my project” prompt", "prompt-new": "“Start from scratch” prompt", tailwind: "Tailwind v4 @theme", css: "CSS variables", shadcn: "shadcn/ui theme", json: "Design-token JSON" };
  function copyDesign(format) {
    if (!state.ds) return;
    const subset = format === "shadcn" ? "colors" : state.dsSubset;
    const label = DS_SUBSETS.find(([v]) => v === subset)?.[1] || "All";
    let text = window.KZTokens.exportDesign(state.ds, format, subset);
    if (/^prompt/.test(format) && state.instructions.trim()) text = `${state.instructions.trim()}\n\n${text}`;
    copyText(text, `${DS_LABEL[format]} copied${subset === "all" ? "" : ` (${label.toLowerCase()} only)`}.`);
  }

  // Brand kit: logo, icons, key images, fonts, every token format, the raw scan and the prompts.
  async function designKit() {
    const ds = state.ds;
    if (!ds) return;
    const T = window.KZTokens;
    const enc = new TextEncoder();
    const files = [
      { name: "tokens.css", data: enc.encode(T.exportDesign(ds, "css")) },
      { name: "theme.tailwind.css", data: enc.encode(T.exportDesign(ds, "tailwind")) },
      { name: "theme.shadcn.css", data: enc.encode(T.exportDesign(ds, "shadcn")) },
      { name: "tokens.json", data: enc.encode(T.exportDesign(ds, "json")) },
      { name: "design-system.json", data: enc.encode(JSON.stringify(ds, null, 2)) },
      { name: "prompt-apply.md", data: enc.encode(T.exportDesign(ds, "prompt")) },
      { name: "prompt-new-project.md", data: enc.encode(T.exportDesign(ds, "prompt-new")) },
    ];
    if (ds.data.manifest) files.push({ name: "data/manifest.json", data: enc.encode(JSON.stringify(ds.data.manifest, null, 2)) });
    if (ds.data.jsonLd?.length) files.push({ name: "data/json-ld.json", data: enc.encode(JSON.stringify(ds.data.jsonLd, null, 2)) });
    if (ds.data.next) files.push({ name: "data/next-page.json", data: enc.encode(JSON.stringify(ds.data.next, null, 2)) });
    if (ds.brand.logo?.svg) files.push({ name: "brand/logo.svg", data: enc.encode(ds.brand.logo.svg) });
    const base = (u, fallback) => decodeURIComponent(u.split(/[?#]/)[0].split("/").pop() || fallback).replace(/[^\w.-]+/g, "-").slice(0, 60) || fallback;
    const fetches = [
      ...(ds.brand.logo?.url ? [{ dir: "brand/", name: "logo-" + base(ds.brand.logo.url, "logo"), url: ds.brand.logo.url }] : []),
      ...ds.assets.icons.map((i) => ({ dir: "brand/", name: base(i.url, "icon"), url: i.url })),
      ...(ds.assets.ogImage ? [{ dir: "brand/", name: "og-" + base(ds.assets.ogImage, "image"), url: ds.assets.ogImage }] : []),
      ...ds.assets.images.slice(0, 12).map((i) => ({ dir: "images/", name: base(i.url, "image"), url: i.url })),
      ...ds.assets.fonts.slice(0, 16).map((u) => ({ dir: "fonts/", name: base(u, "font"), url: u })),
    ];
    const seen = new Set();
    const missed = [];
    for (let k = 0; k < fetches.length; k++) {
      const f = fetches[k];
      if (seen.has(f.url) || f.url.startsWith("data:") === false && !/^https?:/.test(f.url)) continue;
      seen.add(f.url);
      state.busy = `Packing brand kit ${k + 1} of ${fetches.length}…`;
      renderStatus();
      const res = f.url.startsWith("data:") ? { dataUrl: f.url } : await ask({ type: "kz:fetch-data-url", url: f.url, maxBytes: 15_000_000 }).catch(() => null);
      if (!res?.dataUrl) {
        missed.push(f.url);
        continue;
      }
      let name = f.name;
      const ext = EXT_BY_TYPE[/^data:([^;,]+)/.exec(res.dataUrl)?.[1]];
      if (ext && !/\.[a-z0-9]{2,5}$/i.test(name)) name += "." + ext;
      let n = 2;
      while (files.some((x) => x.name === f.dir + name)) name = name.replace(/(-\d+)?(\.\w+)?$/, `-${n++}$2`);
      files.push({ name: f.dir + name, data: dataUrlBytes(res.dataUrl) });
    }
    files.push({
      name: "README.md",
      data: enc.encode(
        [
          `# Design system — ${ds.brand.name || location.hostname}`,
          "",
          `Scanned from ${ds.source.pages.map((p) => p.url).join(", ")} by Killitz on ${ds.source.scannedAt.slice(0, 10)}.`,
          "",
          "- `theme.tailwind.css` — paste after `@import \"tailwindcss\";` in your global CSS.",
          "- `theme.shadcn.css` — replace the `:root` block in `app/globals.css` of a shadcn/ui project.",
          "- `tokens.css` — plain CSS custom properties; `tokens.json` — design tokens (DTCG format).",
          "- `prompt-apply.md` / `prompt-new-project.md` — paste into your AI to restyle a project or start a new one.",
          "- `brand/`, `images/`, `fonts/` — the site's files. Check licences before you ship fonts, logos or photos.",
          "",
          "## Summary",
          "",
          T.exportDesign(ds, "summary"),
          missed.length ? `\n## Not downloaded\n\n${missed.map((u) => `- ${u}`).join("\n")}` : "",
        ].join("\n"),
      ),
    });
    state.busy = null;
    renderStatus();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(makeZip(files));
    a.download = `design-system-${location.hostname.replace(/^www\./, "")}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
    toast(`Brand kit downloaded — ${files.length} files${missed.length ? `, ${missed.length} couldn't be fetched` : ""}.`);
  }

  function renderMenu() {
    if (!state.menu) return;
    // The preview keeps playing while other things on the page change.
    if (state.menu === "customize" && preview && preview.m === customModel() && popEl.contains(preview.box)) return placeFloating();
    if (state.menu === "recreate" && state.pic && popEl.contains(state.pic.panel)) return placeFloating();
    if (state.menu === "apply" && state.apply?.panel && popEl.contains(state.apply.panel)) return placeFloating();
    stopPreview();
    const ae = shadow.activeElement;
    const keep = ae && popEl.contains(ae) ? (ae.dataset.rv ? `[data-rv="${ae.dataset.rv}"]` : ae.dataset.rvtry ? "[data-rvtry]" : ae.dataset.rvskip ? "[data-rvskip]" : ae.dataset.rvgo ? `[data-rvgo="${ae.dataset.rvgo}"]` : ae.dataset.val && ae.closest("[data-seg]") ? `[data-seg="${ae.closest("[data-seg]").dataset.seg}"] [data-val="${ae.dataset.val}"]` : ae.dataset.feature ? `[data-feature="${ae.dataset.feature}"]` : ae.dataset.sel ? `[data-sel="${ae.dataset.sel}"]` : "selAll" in ae.dataset ? "[data-sel-all]" : ae.dataset.view ? `[data-view="${ae.dataset.view}"]` : "viewAll" in ae.dataset ? "[data-view-all]" : ae.dataset.open ? `[data-open="${ae.dataset.open}"]` : ae.dataset.field ? `[data-field="${ae.dataset.field}"]` : ae.dataset.act ? `[data-act="${ae.dataset.act}"]` : ae.dataset.val ? `[data-val="${ae.dataset.val}"]` : ae.dataset.dsCopy ? `[data-ds-copy="${ae.dataset.dsCopy}"]` : null) : null;
    const caret = ae && typeof ae.selectionStart === "number" ? [ae.selectionStart, ae.selectionEnd] : null;
    const scroll = popEl.querySelector(".pbody")?.scrollTop || 0;
    const openSecs = popEl.querySelector(".dsec") ? new Set([...popEl.querySelectorAll(".dsec[open]")].map((d) => d.dataset.sec)) : null;
    popEl.innerHTML = state.menu === "parts" ? partsHtml() : state.menu === "copy" ? copyHtml() : state.menu === "design" ? designHtml() : state.menu === "site" ? siteHtml() : state.menu === "views" ? viewsHtml() : state.menu === "tools" ? toolsHtml() : state.menu === "apply" ? applyHtml() : state.menu === "recreate" ? recreateHtml() : state.menu === "more" ? moreHtml() : state.menu === "review" ? reviewHtml() : state.menu === "help" ? helpHtml() : state.menu === "customize" ? customizeHtml() : settingsHtml();
    if (state.menu === "customize") startPreview();
    if (state.menu === "apply" && state.apply) state.apply.panel = popEl.querySelector(".pbody");
    if (state.menu === "recreate" && state.pic) state.pic.panel = popEl.querySelector(".pbody");
    popEl.setAttribute("aria-labelledby", "uk-pop-title");
    const master = popEl.querySelector("[data-sel-all]");
    if (master) master.indeterminate = chosen().length > 0 && chosen().length < state.items.length;
    popEl.classList.toggle("wide", state.menu === "design" || state.menu === "site" || ["views", "customize", "recreate", "settings"].includes(state.menu));
    popEl.classList.toggle("apply", state.menu === "apply");
    popEl.classList.toggle("menu", ["tools", "more", "help", "copy"].includes(state.menu));
    popEl.classList.toggle("review", state.menu === "review");
    if (state.menu === "review") requestAnimationFrame(placeReview);
    if (openSecs) for (const d of popEl.querySelectorAll(".dsec")) d.open = openSecs.has(d.dataset.sec);
    const body = popEl.querySelector(".pbody");
    if (body) body.scrollTop = scroll;
    if (keep) {
      const el = popEl.querySelector(keep);
      el?.focus({ preventScroll: true });
      if (caret && el?.setSelectionRange) el.setSelectionRange(caret[0], caret[1]);
    }
    placeFloating();
  }

  // ---------- the editor: a popover next to the element ----------
  // state.edit = { id, isNew, details }
  function openEditor(it, isNew = false) {
    closeMenu();
    state.edit = { id: it.id, isNew, details: false, draft: it.note, status: it.status, placement: it.placement };
    state.hoverPaused = true;
    state.current = null;
    showBox(null);
    renderEditor(true);
  }
  function closeEditor(save = true) {
    const ed = state.edit;
    if (!ed) return;
    const it = state.items.find((x) => x.id === ed.id);
    if (it) {
      const same = ANN.peers(state.items, it); // a multi-select note is one note on several parts
      if (save)
        for (const p of same) {
          ANN.setNote(p, ed.draft ?? it.note);
          if (ed.placement !== p.placement) ANN.setPlacement(p, ed.placement);
          if (ed.status !== p.status) ANN.setStatus(p, ed.status);
        }
      else if (ed.isNew) {
        state.items = state.items.filter((x) => !same.includes(x));
        announce("Part discarded.");
      }
    }
    state.edit = null;
    state.hoverPaused = false;
    fadeOut(editorEl);
    setHot(null);
    placeMarkers();
    render();
  }
  // One click adds what people ask for most, after anything already written.
  const QUICK_NOTES = [
    ["Use my colors", "Use my brand colors."],
    ["Use my text", "Use my own text."],
    ["Keep the motion", "Keep its motion exactly."],
    ["Fit phones too", "Make it fit a phone too."],
  ];
  function renderEditor(focus = false) {
    const ed = state.edit;
    if (!ed) return;
    const i = state.items.findIndex((x) => x.id === ed.id);
    const it = state.items[i];
    if (!it) return closeEditor(false);
    const c = it.capsule;
    const over = ANN.budget(c).over;
    const problems = ANN.guard(c);
    const options = (list, value) => list.map(([v, l]) => `<option value="${v}" ${v === value ? "selected" : ""}>${l}</option>`).join("");
    const statuses = ANN.STATUSES.filter((s) => s === it.status || ANN.canMove(it.status, s)).map((s) => [s, ANN.STATUS_LABELS[s]]);
    editorEl.innerHTML = `
      <div class="eh">
        <span class="num" style="--accent:${colorOf(it)}" aria-hidden="true">${i + 1}</span>
        <div class="et"><div class="ename" id="uk-ed-title">${esc(partName(c))}</div><div class="emeta ${over ? "warn" : ""}">${esc(metaLine(c))}${it.motionPending ? ' · <span class="rec">recording motion…</span>' : ""}</div></div>
        <button type="button" class="btn ghost sm icon" data-act="ed-details" aria-expanded="${ed.details}" aria-label="Details and actions" title="Details">${icon("down").replace("<svg", '<svg class="chev"')}</button>
      </div>
      ${problems.map((p) => `<p class="guard" role="alert">${esc(p.message)}</p>`).join("")}
      ${it.group ? `<div class="emeta">One note for ${ANN.peers(state.items, it).length} parts</div>` : it.region ? `<div class="emeta">Region ${it.region.w}×${it.region.h} inside this part</div>` : ""}
      ${it.selectedText ? `<blockquote class="quote" style="--accent:${colorOf(it)}">${esc(it.selectedText)}</blockquote>` : ""}
      <textarea data-ed-note aria-label="Note for the AI about part ${i + 1}" placeholder="What should the AI keep or change? (optional)">${esc(ed.draft ?? it.note)}</textarea>
      <div class="quick" role="group" aria-label="Quick notes">${QUICK_NOTES.map(([label, note]) => `<button type="button" class="pill" style="font-family:inherit" data-quick="${esc(note)}">${label}</button>`).join("")}</div>
      <div class="takes" role="group" aria-label="Copy this part as">
        ${Object.entries(TAKES).filter(([f]) => f !== "json" && (f !== "motion" || motionCount(c) || c.states.length)).map(([f, t]) => UI.button({ label: t.label, variant: "ghost", "data-take": `${f} copy`, title: `Copy this part as ${f === "prompt" ? "a prompt for your AI" : t.label}` })).join("")}
        <span class="grow"></span>
        ${UI.button({ icon: "download", variant: "ghost", "data-take": "prompt save", title: "Download this part's prompt as a .md file" })}
      </div>
      <div class="row">
        ${isOff("apply") ? "" : UI.button({ label: "Use on my site", icon: "apply", act: "ed-keep", title: "Keep this design, then put it on a block of your own page" })}
        ${isOff("recreate") || !isPicture(c) ? "" : UI.button({ label: "Rebuild it", icon: "wand", act: "ed-recreate", title: "A prompt to rebuild this picture as SVG, 3D or video" })}
        ${modelsOf([it]).length ? UI.button({ label: "Customize 3D", icon: "sliders", act: "ed-customize", title: "Change its colors, speed and moving parts" }) : ""}
      </div>
      <div class="edetails" ${ed.details ? "" : "hidden"}>
        <div class="two">
          ${ed.isNew ? "" : `<label>Status<select data-ed="status">${options(statuses, ed.status)}</select></label>`}
          <label>Layout in the rebuild<select data-ed="placement">${options(Object.entries(ANN.PLACEMENTS).map(([k, p]) => [k, p.label]), ed.placement)}</select></label>
        </div>
        <div class="sel">${esc(c.selection.selector)}</div>
        <div class="chips">
          ${UI.badge(`${c.stats.nodes} elements`)}
          ${c.states.length ? UI.badge(`${c.states.length} hover/focus state${c.states.length === 1 ? "" : "s"}`) : ""}
          ${motionCount(c) ? UI.badge(`${motionCount(c)} motion`) : ""}
          ${(c.images || []).length + (c.media || []).filter((m) => m.kind !== "svg").length ? UI.badge(`${(c.images || []).length + (c.media || []).filter((m) => m.kind !== "svg").length} images &amp; media`) : ""}
          ${UI.badge(LEVEL_NAMES[c.level] || c.level)}
        </div>
        <div class="row">
          ${UI.button({ label: "Narrower", act: "ed-child", title: "Capture its first child" })}
          <span class="grow"></span>
          ${UI.button({ icon: "up", act: "ed-up", disabled: i === 0, title: `Move part ${i + 1} up` })}
          ${UI.button({ icon: "down", act: "ed-down", disabled: i === state.items.length - 1, title: `Move part ${i + 1} down` })}
        </div>
      </div>
      <div class="row">
        ${ed.isNew ? "" : UI.button({ label: "Delete", icon: "trash", act: "ed-delete", variant: "danger-ghost" })}
        ${UI.button({ label: "Wider", icon: "up", act: "ed-parent", variant: "ghost", title: "Take the element around it too" })}
        <span class="grow"></span>
        ${UI.button({ label: "Cancel", act: "ed-cancel" })}
        ${UI.button({ label: ed.isNew ? "Add" : "Save", act: "ed-save", variant: "primary", key: "↵" })}
      </div>`;
    fadeIn(editorEl);
    setHot(it.id);
    placeEditor();
    requestAnimationFrame(() => {
      editorEl.classList.add("on");
      if (focus) {
        const ta = editorEl.querySelector("textarea");
        ta?.focus({ preventScroll: true });
        ta?.setSelectionRange(ta.value.length, ta.value.length);
      }
    });
  }
  // Update just the editor's meta line (motion progress) without touching what's being typed.
  function renderEditorMeta() {
    if (!state.edit) return;
    const it = state.items.find((x) => x.id === state.edit.id);
    const meta = editorEl.querySelector(".emeta");
    if (!it || !meta) return;
    meta.innerHTML = `${esc(metaLine(it.capsule))}${it.motionPending ? ' · <span class="rec">recording motion…</span>' : ""}`;
    const chips = editorEl.querySelector(".edetails .chips");
    if (chips && !it.motionPending && motionCount(it.capsule) && !chips.textContent.includes("motion")) renderEditor(false);
  }

  // Below the element if there's room, else above, else pinned inside the viewport.
  function placeEditor() {
    if (!state.edit || editorEl.hidden) return;
    const it = state.items.find((x) => x.id === state.edit.id);
    if (!it) return;
    const r = rectOf(it);
    const w = editorEl.offsetWidth;
    const h = editorEl.offsetHeight;
    let top = r.bottom + 10;
    if (top + h > innerHeight - 8) top = r.top - h - 10;
    if (top < 8) top = clamp(r.top + 10, 8, innerHeight - h - 8);
    const left = clamp(r.left, 8, innerWidth - w - 8);
    Object.assign(editorEl.style, { left: `${left}px`, top: `${top}px` });
  }

  // ---------- marker tooltip ----------
  function showTip(marker) {
    const it = state.items.find((x) => x.id === Number(marker.dataset.focus));
    if (!it || state.edit?.id === it.id) return hideTip();
    const i = state.items.indexOf(it);
    tipEl.innerHTML = `<b>${i + 1} · ${esc(partName(it.capsule))}</b>${it.status === "pending" ? "" : `<span>${ANN.STATUS_LABELS[it.status]} · </span>`}<span>${esc(it.note.trim() || "No note — click to add one")}</span>`;
    const r = marker.getBoundingClientRect();
    const w = Math.min(280, innerWidth - 16);
    tipEl.style.left = `${clamp(r.right + 8, 8, innerWidth - w - 8)}px`;
    tipEl.style.top = `${clamp(r.top - 4, 8, innerHeight - 60)}px`;
    tipEl.hidden = false;
    requestAnimationFrame(() => tipEl.classList.add("on"));
    marker.setAttribute("aria-describedby", "uk-tip");
    setHot(it.id);
  }
  function hideTip() {
    tipEl.classList.remove("on");
    tipEl.hidden = true;
    if (!state.edit) setHot(null);
  }

  function setHot(id) {
    for (const [itemId, m] of markerEls) {
      m.outline.classList.toggle("hot", itemId === id);
      m.marker.classList.toggle("on", itemId === id);
    }
  }

  // ---------- render everything ----------
  function render() {
    renderToolbar();
    renderStatus();
    renderMenu();
    if (state.edit) {
      // Keep the open editor in step (e.g. after Wider/Narrower) without wiping what's being typed.
      const ta = editorEl.querySelector("textarea");
      const typing = ta && shadow.activeElement === ta;
      if (!typing) renderEditor(false);
      else placeEditor();
    }
  }

  function movePart(it, delta) {
    const i = state.items.indexOf(it);
    const j = i + delta;
    if (j < 0 || j >= state.items.length) return;
    state.items.splice(i, 1);
    state.items.splice(j, 0, it);
    placeMarkers();
    announce(`Moved to position ${j + 1} of ${state.items.length}.`);
    renderEditor(false);
    renderMenu();
    requestAnimationFrame(() => editorEl.querySelector(`[data-act="${delta < 0 ? "ed-up" : "ed-down"}"]:not(:disabled)`)?.focus());
  }

  // ---------- events ----------
  // A page that is still starting (React while it hydrates) stops every click before it gets to our buttons.
  // Such an event is sent again, inside our own UI only, where the page can't see it.
  const arrived = new WeakSet();
  for (const type of ["click", "pointerdown", "pointerup"]) {
    shadow.addEventListener(type, (e) => arrived.add(e), true);
    window.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted || !onOurUi(e)) return;
        const target = e.composedPath()[0];
        setTimeout(() => {
          // The browser ticks a checkbox or opens a select by itself; those report through "change".
          if (arrived.has(e) || !target.isConnected || (type === "click" && target.closest("label, input, select, textarea, summary"))) return;
          const at = { bubbles: true, cancelable: true, composed: false, button: e.button, buttons: e.buttons, clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, detail: e.detail, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary };
          target.dispatchEvent(new PointerEvent(type, at));
        });
      },
      true,
    );
  }
  shadow.addEventListener("click", (e) => {
    const pin = e.target.closest("[data-rvpin]");
    if (pin) return showFinding(Number(pin.dataset.rvpin));
    const finding = e.target.closest("[data-rv]");
    if (finding) {
      const id = Number(finding.dataset.rv);
      if (state.review.open !== id) return showFinding(id);
      state.review.open = 0;
      return renderMenu();
    }
    const act2 = state.menu === "review" && e.target.closest("[data-rvgo],[data-rvtry],[data-rvskip]");
    if (act2) {
      const v = state.review, f = v.result.findings.find((x) => x.id === v.open);
      if (act2.dataset.rvgo) return showFinding(v.open, v.place + Number(act2.dataset.rvgo));
      if (act2.dataset.rvtry) tryFix(f);
      else if (!v.skipped.delete(f.key)) {
        undoTry(f.id);
        v.skipped.add(f.key);
        v.open = 0;
      }
      return renderMenu();
    }
    const marker = e.target.closest(".marker[data-focus]");
    if (marker) {
      const it = state.items.find((x) => x.id === Number(marker.dataset.focus));
      if (it) {
        hideTip();
        openEditor(it, false);
      }
      return;
    }
    const open = e.target.closest("[data-open]");
    if (open) {
      const it = state.items.find((x) => x.id === Number(open.dataset.open));
      if (!it) return;
      const show = () => {
        it.el.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
        setTimeout(() => openEditor(it, false), reduceMotion() ? 0 : 350);
      };
      if (it.view && !(it.el.isConnected && window.KZViews.shown(it.el) && it.el.textContent === it.words)) window.KZViews.open(it.view).finally(show);
      else show();
      return;
    }
    const sitePage = e.target.closest("[data-site-page]");
    const siteMd = e.target.closest("[data-site-md]");
    if (siteMd) {
      const p = state.site.pages[siteMd.dataset.siteMd];
      saveFile(`${p.slug}.md`, window.KZSite.pagePrompt(p, siteOptions()), "text/markdown");
      return toast(`Downloaded ${p.slug}.md.`);
    }
    // A format button: of the open note's part, or of every ticked part.
    const quick = e.target.closest("[data-quick]");
    if (quick) {
      const note = editorEl.querySelector("[data-ed-note]");
      if (!note.value.includes(quick.dataset.quick)) note.value = `${note.value.trim()} ${quick.dataset.quick}`.trim();
      note.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
      note.focus({ preventScroll: true });
      return;
    }
    const get = e.target.closest("[data-take]");
    if (get) {
      if (get.disabled) return;
      const [format, how] = get.dataset.take.split(" ");
      const open = get.closest(".editor, .ed") && state.edit && state.items.find((x) => x.id === state.edit.id);
      return taking(format, how, open ? [{ capsule: open.capsule, el: open.el, note: noteOf({ notes: [{ ...open, note: state.edit.draft ?? open.note }] }) }] : uniqueParts().map((p) => ({ ...p, note: noteOf(p) })));
    }
    if (sitePage) {
      const p = state.site.pages[sitePage.dataset.sitePage];
      return copyText(window.KZSite.pagePrompt(p, siteOptions()), `Prompt for ${p.path} copied.`);
    }
    const dsCopy = e.target.closest("[data-ds-copy]");
    if (dsCopy) return copyDesign(dsCopy.dataset.dsCopy);
    const one = e.target.closest("[data-copy]");
    if (one) return copyText(one.dataset.copy, `Copied ${one.dataset.copy.length > 60 ? one.dataset.copy.slice(0, 60) + "…" : one.dataset.copy}`);
    const t = e.target.closest("[data-act],[data-val],[data-color]");
    if (!t || t.disabled) return;
    if (t.dataset.color) {
      setMarkerColor(t.dataset.color);
      return renderMenu();
    }
    const seg = t.closest("[data-seg]");
    if (seg && t.dataset.val) {
      state[seg.dataset.seg] = /Pages$/.test(seg.dataset.seg) ? Number(t.dataset.val) : t.dataset.val;
      if (seg.dataset.seg === "siteMode" && window.KZSite.SCAN_MODES[t.dataset.val]) {
        const m = window.KZSite.SCAN_MODES[t.dataset.val];
        state.sitePages = m.defaultPages;
        state.siteViews = m.views;
      }
      if (seg.dataset.seg === "siteScope") discoverSiteRoutes(true);
      if (seg.dataset.seg === "settingsTab") popEl.querySelector(".pbody").scrollTop = 0;
      if (seg.dataset.seg === "preset") {
        setFeatures(t.dataset.val === "all" ? [] : ALL_FEATURES.filter((act) => !SIMPLE.includes(act)));
        return renderMenu();
      }
      if (seg.dataset.seg === "level") chrome.storage?.local?.set({ level: t.dataset.val }).catch(() => {});
      return renderMenu();
    }
    const act = t.dataset.act;
    if (act === "collapse" && state.suppressLogoClick) return;
    if (act.startsWith("ed-")) {
      const it = state.items.find((x) => x.id === state.edit?.id);
      if (!it) return;
      if (act === "ed-save") return closeEditor(true);
      if (act === "ed-cancel") return closeEditor(false);
      if (act === "ed-delete") {
        const i = state.items.indexOf(it);
        state.edit = null;
        remember();
        state.items = state.items.filter((x) => x !== it);
        toast(`Part ${i + 1} deleted. Press U to undo.`);
        fadeOut(editorEl);
        state.hoverPaused = false;
        placeMarkers();
        render();
        announce(`Deleted part ${i + 1}.`);
        return;
      }
      if (act === "ed-customize") {
        const it = state.items.find((x) => x.id === state.edit?.id);
        state.customOf = modelsOf([it])[0];
        return openMenu("customize");
      }
      if (act === "ed-keep") return keepDesign(it);
      if (act === "ed-recreate") return openPicture(it.screenshot, partName(it.capsule));
      if (act === "ed-details") {
        state.edit.details = !state.edit.details;
        renderEditor(false);
        if (state.edit.details) editorEl.querySelector(".edetails")?.classList.add("opening");
        return;
      }
      if (act === "ed-up") return movePart(it, -1);
      if (act === "ed-down") return movePart(it, 1);
      if (act === "ed-parent") return recapture(it, parentOf(it.el));
      if (act === "ed-child") return recapture(it, it.el.firstElementChild);
      return;
    }
    if (act === "reset-pos") {
      state.pos = null;
      chrome.storage?.local?.remove("toolbarPos").catch(() => {});
      placeToolbar();
      return toast("Toolbar moved back to the corner.");
    }
    run(act, t);
  });

  shadow.addEventListener("pointerover", (e) => {
    const marker = e.target.closest?.(".marker[data-focus]");
    if (marker) return showTip(marker);
    const row = e.target.closest?.("[data-open]");
    if (row) setHot(Number(row.dataset.open));
  });
  shadow.addEventListener("pointerout", (e) => {
    if (e.target.closest?.(".marker[data-focus]") || e.target.closest?.("[data-open]")) hideTip();
  });
  shadow.addEventListener("focusin", (e) => {
    const marker = e.target.closest?.(".marker[data-focus]");
    if (marker) showTip(marker);
    const row = e.target.closest?.("[data-open]");
    if (row) setHot(Number(row.dataset.open));
  });
  shadow.addEventListener("focusout", (e) => {
    if (e.target.closest?.(".marker[data-focus]")) hideTip();
  });
  // Right-click a marker to edit it too.
  shadow.addEventListener("contextmenu", (e) => {
    const marker = e.target.closest(".marker[data-focus]");
    if (!marker) return;
    e.preventDefault();
    const it = state.items.find((x) => x.id === Number(marker.dataset.focus));
    if (it) openEditor(it, false);
  });

  // Keep wheel and touch scrolling inside popovers on sites that hijack the wheel (Lenis and the like).
  for (const el of [popEl, editorEl])
    for (const type of ["wheel", "touchmove"]) el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });

  shadow.addEventListener("keydown", (e) => {
    // Editor: Enter adds/saves, Shift+Enter is a new line, Esc cancels.
    if (e.target.matches?.("[data-ed-note]")) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        closeEditor(true);
      }
    }
  });
  shadow.addEventListener("input", (e) => {
    const t = e.target;
    if (t.matches("[data-ed-note]") && state.edit) {
      state.edit.draft = t.value;
      const m = markerEls.get(state.edit.id);
      m?.marker.classList.toggle("has-note", !!t.value.trim());
    } else if (t.dataset.field === "instructions") state.instructions = t.value;
  });
  shadow.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.ed && state.edit) {
      state.edit[t.dataset.ed] = t.value;
      return;
    }
    if (t.dataset.view || "viewAll" in t.dataset) {
      const v = state.views;
      if (!v) return;
      if ("viewAll" in t.dataset) {
        v.page = t.checked;
        v.off = new Set(t.checked ? [] : v.list.map((x) => x.id));
      } else if (t.dataset.view === "page") v.page = t.checked;
      else if (t.checked) v.off.delete(t.dataset.view);
      else v.off.add(t.dataset.view);
      return renderMenu();
    }
    if (t.dataset.field === "siteViews") state.siteViews = t.checked;
    if (t.dataset.field === "siteSubdomains") {
      state.siteSubdomains = t.checked;
      discoverSiteRoutes(true);
    }
    if (t.dataset.sel || "selAll" in t.dataset) {
      if ("selAll" in t.dataset) for (const it of state.items) it.off = !t.checked;
      else {
        const it = state.items.find((x) => x.id === Number(t.dataset.sel));
        if (it) it.off = !t.checked;
      }
      announce(`${chosen().length} of ${state.items.length} parts selected.`);
      placeMarkers();
      return render();
    }
    if (t.dataset.field === "target") {
      state.target = t.value;
      chrome.storage?.local?.set({ target: t.value }).catch(() => {});
    }
    if (t.dataset.feature) {
      switchFeature(t.dataset.feature, t.checked);
      return renderMenu();
    }
    if (t.dataset.field === "anonymize") state.anonymize = t.checked;
    if (t.dataset.field === "short") {
      state.fullPrompt = !t.checked;
      chrome.storage?.local?.set({ fullPrompt: state.fullPrompt }).catch(() => {});
    }
    if (t.dataset.field === "block") {
      state.passThrough = !t.checked;
      chrome.storage?.local?.set({ passThrough: state.passThrough }).catch(() => {});
    }
    if (t.dataset.field === "clearAfter") {
      state.clearAfter = t.checked;
      chrome.storage?.local?.set({ clearAfter: t.checked }).catch(() => {});
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "kz:use-tool" && MEDIA.TOOLS[msg.tool]) {
      // After the reload for 3D: give the page a moment to build its scene.
      return void sleep(1500).then(() => state.on && mediaTool() !== msg.tool && startMedia(msg.tool));
    }
    if (msg?.type !== "kz:toggle") return;
    if (!state.on) turnOn();
    else if (!state.picking) setPicking(true);
    else turnOff();
  });

  // A whole-site scan runs this in each page it opens (from the background worker).
  // views: null for the page as it opens, "all" to open every tab too, or { page, list } for the chosen ones.
  window.__killitzCapturePage = async (level, views) => {
    state.level = level;
    turnOn();
    setPicking(false);
    state.failedSections = [];
    const list = views === "all" ? (await exploreQuietly({ limit: 45_000, gallery: Infinity })).views : views?.list || [];
    const scanned = (await scanPage(true, list, views?.page ?? true)) || [];
    window.scrollTo({ left: 0, top: 0, behavior: "instant" });
    await frames();
    const parts = scanned.map((it) => ({ capsule: it.capsule, screenshot: it.screenshot, place: it.place }));
    // Serialize any captured binary media (GLB models, inline Lottie JSON) across tab/process boundaries.
    const mediaFiles = {};
    if (MEDIA?.files?.size) {
      const toB64 = (bytes) => {
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(bin);
      };
      for (const p of parts) {
        for (const m of p.capsule.media || []) {
          for (const id of [m.data, m.videoClip, m.model?.glb]) {
            if (id && MEDIA.files.has(id) && !mediaFiles[id]) mediaFiles[id] = toB64(MEDIA.files.get(id));
          }
        }
      }
    }
    // The colour behind most of the page: often a wrapper's, not the body's.
    const behind = new Map();
    for (const p of parts) behind.set(p.capsule.selection.background, (behind.get(p.capsule.selection.background) || 0) + p.place.w * p.place.h);
    const bg = [...behind].sort((a, b) => b[1] - a[1])[0]?.[0] || "#ffffff";
    return {
      url: location.href,
      title: document.title,
      lang: document.documentElement.lang,
      status: performance.getEntriesByType("navigation")[0]?.responseStatus || 200,
      viewport: { w: innerWidth, h: innerHeight },
      height: Math.max(document.documentElement.scrollHeight, innerHeight),
      background: bg,
      failed: state.failedSections,
      ...collectPageLinks(document),
      parts,
      ...(Object.keys(mediaFiles).length ? { mediaFiles } : {}),
    };
  };

  /** One element, for the skill: the same as a click on it. */
  window.__killitzCaptureOne = async (selector, level = "standard") => {
    state.level = level;
    turnOn();
    setPicking(false);
    const el = document.querySelector(selector);
    if (!el) throw new Error(`nothing on the page matches ${selector}`);
    const it = await addElement(el, { silent: true });
    if (!it) throw new Error("this element couldn't be captured");
    await motionDone();
    return { capsule: it.capsule, screenshot: it.screenshot };
  };

  async function exploreQuietly(options) {
    shield.style.display = "block";
    try {
      return await window.KZViews.explore(options);
    } finally {
      shield.style.display = "none";
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }
  /** The views in this page with a picture of each, for the app's link flow. */
  window.__killitzFindViews = async () => {
    turnOn();
    setPicking(false);
    const { views, more } = await exploreQuietly({ rest: true, onView: async (view, changed) => void (view.picture = await viewPicture(changed).catch(() => null)) });
    return { url: location.href, title: document.title, views, more };
  };

  // For automated fidelity tests. Lives in the extension's isolated world, so page scripts can't see it.
  /** The design check, for the skill. */
  window.__killitzReview = async () => {
    await REVIEW.lookThrough();
    const r = REVIEW.check();
    const meta = { url: location.href, title: document.title };
    return { passed: r.passed.length, of: r.of, findings: r.findings.map(({ level, title }) => ({ level, title })), md: REVIEW.toPrompt(r, r.findings, meta), json: REVIEW.toJson(r, r.findings, meta) };
  };
  window.__kzDebug = { review: () => state.review && { passed: state.review.result.passed, fixed: state.review.fixed, findings: state.review.result.findings.map(({ els, ...f }) => ({ ...f, places: els.length })) }, apply: () => state.apply && { target: state.apply.target, cards: state.apply.made?.cards, left: state.apply.made?.left, long: state.apply.made?.long, smaller: state.apply.made?.smaller, options: state.apply.options, score: state.applyScore, prompt: APPLY.prompt(state.apply.clip.capsule, state.apply.made, state.apply.target, state.apply.options, state.instructions) }, clips: () => (state.clips || []).map((c) => c.name), pic: () => state.pic && { ...state.pic.facts, brief: RECREATE.brief(state.pic.facts, state.pic.options) }, cands: () => state.cands?.length ?? 0, files: () => [...MEDIA.files.values()].map((f) => f.length), pack: async () => { const pack = await packAssets(uniqueParts(), () => ""); return pack.files.map((f) => ({ name: f.name, size: f.data.length, ...(/\.(json|js|md|txt)$/.test(f.name) ? { text: new TextDecoder().decode(f.data) } : {}) })); }, scan: (views) => scanPage(true, views), site: () => state.site && { pages: state.site.pages.map((p) => ({ path: p.path, parts: p.parts.length })), errors: state.site.errors, left: state.site.left, files: window.KZSite.kitFiles(state.site, siteOptions()) }, items: () => state.items.map((it) => ({ capsule: it.capsule, screenshot: it.screenshot, note: it.note, kind: it.kind, status: it.status, placement: it.placement, region: it.region, selectedText: it.selectedText, group: it.group, off: !!it.off })), prompt, notes: () => ANN.toMarkdown(state.items, { target: state.target, source: pageSource() }) };

  host.style.display = "none";
  document.documentElement.appendChild(host);
  // A framework that rebuilds the whole page takes our UI out with it: put it back. Not without end, if a page keeps at it.
  let returns = 0;
  const watch = new MutationObserver(() => {
    if (!state.on || host.isConnected || !document.documentElement || returns++ > 20) return;
    document.documentElement.appendChild(host);
    if (state.picking) showCursor(true);
    placeToolbar();
  });
  watch.observe(document, { childList: true });
  watch.observe(document.documentElement, { childList: true });
})();
