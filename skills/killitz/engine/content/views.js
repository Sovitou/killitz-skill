// The views inside one page: tabs, segmented switches and menus that change the page without leaving it.
// Finds the switches, opens each one, and tells what really changed on screen, whatever the page is built with.
(() => {
  if (window.KZViews) return;

  const HOST = "killitz-host";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  // Clicking one of these could change something for real.
  const ACTION = /\b(log ?out|sign ?(out|in|up)|log ?in|delete|remove|unsubscribe|deactivate|buy|pay|check ?out|add to (cart|bag|basket)|submit|save|send|subscribe|download|upload|confirm|accept|reject|publish|install|copy)\b/i;
  // Slides, pages of a list and arrows show more of the same thing; they aren't views.
  const STEPPER = /^(next|prev(ious)?|back|close|menu|search|\d+|«|»|‹|›|←|→|…)$|\b(slide|page) ?\d+/i;
  // The site's own light and dark switch redraws everything; it isn't a view.
  const THEME = /^((use|switch to|turn on) )?(the )?(light|dark|system|auto)( (mode|theme))?$/i;
  const ACTIVE = /(^|[-_:])(active|current|selected|is-active|w--current)$/i;
  const CONTROL = 'button, [role="button"], a, label, [data-tab], [data-bs-toggle="tab"], [data-bs-toggle="pill"], [data-w-tab], li, div, span';

  /** Every element under a root, open shadow roots included, without our own UI. */
  function* walk(root) {
    for (const el of root.children) {
      if (el.id === HOST || /^(script|style|template|noscript|head)$/.test(el.localName)) continue;
      yield el;
      if (el.localName === "svg") continue;
      yield* walk(el);
      const shadow = window.KZShadow(el);
      if (shadow) yield* walk(shadow);
    }
  }
  const parentOf = (el) => el.assignedSlot || el.parentElement || el.getRootNode()?.host || null;
  const within = (el, box) => {
    for (let e = el; e; e = parentOf(e)) if (e === box) return true;
    return false;
  };
  const shown = (el) => {
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const labelOf = (el) => clean(el.getAttribute("aria-label")) || clean(el.innerText || el.textContent) || clean(el.getAttribute("title")) || clean(el.querySelector("img[alt]")?.alt);

  // ---------- finding the switches ----------
  const said = (el) => {
    const one = (e) => {
      for (const a of ["aria-selected", "aria-checked", "aria-pressed"]) if (e.hasAttribute(a)) return e.getAttribute(a) === "true";
      if (e.hasAttribute("aria-current")) return e.getAttribute("aria-current") !== "false";
      if (/^(active|on|checked|open)$/.test(e.dataset?.state || "")) return true;
      if (e.hasAttribute("data-active") || e.hasAttribute("data-selected")) return ![e.dataset.active, e.dataset.selected].includes("false");
      return [...e.classList].some((c) => ACTIVE.test(c)) || null;
    };
    const own = one(el);
    if (own !== null) return own;
    const parent = el.parentElement;
    return parent?.children.length === 1 ? one(parent) : null; // <li class="active"><a>
  };
  const look = (el) => {
    const inner = el.querySelector("span, p, div") || el;
    return [el, inner].map((e) => {
      const c = getComputedStyle(e);
      return [c.color, c.backgroundColor, c.backgroundImage, c.fontWeight, c.borderBottomColor, c.borderBottomWidth, c.boxShadow, c.opacity].join();
    }).join("|");
  };
  /** Which one is open: what the page says, or else the only one that looks different. -1 when neither tells. */
  function activeOf(tabs) {
    const flags = tabs.map(said);
    if (flags.filter(Boolean).length === 1) return flags.indexOf(true);
    const looks = tabs.map(look);
    const odd = looks.map((l, i) => (looks.filter((x) => x === l).length === 1 ? i : -1)).filter((i) => i >= 0);
    return odd.length === 1 && tabs.length > 2 ? odd[0] : -1;
  }

  /** A link that only changes this page: "#", "#/route", a hidden panel's id, or the same page with another ?query. */
  function staysHere(a) {
    if (a.localName !== "a" || !a.hasAttribute("href")) return true;
    if (a.target && a.target !== "_self") return false;
    const href = a.getAttribute("href");
    if (/^javascript:/i.test(href) || href === "" || href === "#") return true;
    if (!URL.canParse(href, location.href)) return false;
    const u = new URL(href, location.href);
    if (u.origin !== location.origin || u.pathname !== location.pathname) return false;
    if (u.search !== location.search) return true;
    if (/^#[!/]/.test(u.hash)) return true;
    const target = u.hash.length > 1 && document.getElementById(decodeURIComponent(u.hash.slice(1)));
    return !!target && !shown(target); // a visible target is just a place further down
  }
  function usable(el) {
    if (!shown(el) || el.disabled || el.getAttribute("aria-disabled") === "true") return false;
    if (el.hasAttribute("aria-haspopup") || el.hasAttribute("aria-expanded")) return false;
    const tab = el.getAttribute("role") === "tab";
    if (!tab && el.localName === "button" && el.form && el.type === "submit") return false;
    if (!staysHere(el)) return false;
    const label = labelOf(el);
    return !!label && label.length <= 60 && (tab || !STEPPER.test(label)) && !ACTION.test(label) && !THEME.test(label);
  }

  function titleOf(box) {
    const by = box.getAttribute("aria-labelledby");
    const named = clean(box.getAttribute("aria-label")) || (by && clean(box.getRootNode().getElementById?.(by.split(" ")[0])?.textContent));
    if (named) return named.slice(0, 60);
    // The heading it stands under: the last one before it, in the closest part of the page that has one.
    for (let e = parentOf(box), i = 0; e && i < 6; e = parentOf(e), i++) {
      const heads = [...e.querySelectorAll("h1, h2, h3, h4, [role=heading]")].filter((h) => h.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING && !h.contains(box) && shown(h));
      if (heads.length) return clean(heads.at(-1).textContent.replace(/[\u200b-\u200d\ufeff]/g, "")).replace(/\s*[#¶]$/, "").slice(0, 60);
    }
    return "";
  }

  /** Every switch on the page now: [{ key, title, tabs: [{ el, label }], active, el }], in page order. */
  function find() {
    const all = [...walk(document.body)];
    const groups = [];
    const taken = new Set();
    const add = (box, list) => {
      const tabs = list.filter((t) => !taken.has(t) && usable(t));
      if (tabs.length < 2 || tabs.length > 40) return;
      const active = activeOf(tabs);
      if (active < 0) return;
      tabs.forEach((t) => taken.add(t));
      groups.push({ el: box, tabs: tabs.map((el) => ({ el, label: labelOf(el) })), active });
    };
    // What the page says are tabs.
    for (const box of all.filter((e) => e.getAttribute("role") === "tablist")) add(box, [...walk(box)].filter((t) => t.getAttribute("role") === "tab" && t.closest('[role="tablist"]') === box));
    for (const box of all.filter((e) => e.getAttribute("role") === "radiogroup" && !e.closest("form"))) add(box, [...walk(box)].filter((t) => t.getAttribute("role") === "radio"));
    // Radio buttons with labels: tabs made with CSS alone.
    const radios = new Map();
    for (const r of all) if (r.localName === "input" && r.type === "radio" && r.name && !r.form) radios.set(r.name, [...(radios.get(r.name) || []), r]);
    for (const list of radios.values()) {
      const tabs = list.map((r) => r.labels?.[0]);
      if (list.length < 2 || !tabs.every((t) => t && usable(t)) || tabs.some((t) => taken.has(t))) continue;
      const active = list.findIndex((r) => r.checked);
      if (active < 0) continue;
      tabs.forEach((t) => taken.add(t));
      groups.push({ el: common(tabs), tabs: tabs.map((el) => ({ el, label: labelOf(el) })), active });
    }
    // Rows of buttons where one is on. A plain element counts only when it is clearly made to be clicked.
    const clickable = (e) => {
      if (taken.has(e) || !e.matches(CONTROL)) return false;
      if (/^(li|div|span)$/.test(e.localName) && !e.matches('[role="button"], [data-tab], [data-w-tab]'))
        return getComputedStyle(e).cursor === "pointer" && getComputedStyle(e.parentElement).cursor !== "pointer" && !e.querySelector("a, button, input, select, textarea");
      return e.localName !== "label";
    };
    const rows = new Map();
    for (const e of all) {
      if (!clickable(e)) continue;
      const box = e.parentElement?.children.length === 1 ? e.parentElement.parentElement : e.parentElement;
      if (box) rows.set(box, [...(rows.get(box) || []), e]);
    }
    for (const [box, list] of rows) {
      const tabs = list.filter((e) => e.localName === list[0].localName);
      if (tabs.length < 2) continue;
      // Two buttons side by side are usually two actions, so a pair must say which one is on.
      if (tabs.length === 2 && tabs.map(said).filter(Boolean).length !== 1) continue;
      add(box, tabs);
    }
    groups.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    // The same words can be on many switches ("Preview, Code"), so each also has its number.
    const count = new Map();
    for (const g of groups) {
      const words = g.tabs.map((t) => t.label).join("|");
      count.set(words, (count.get(words) || 0) + 1);
      g.key = `${words}#${count.get(words)}`;
      g.title = titleOf(g.el);
    }
    return groups;
  }

  // ---------- opening one ----------
  /** What a visible element shows by itself: its own words, its picture, and how far from the left it is. */
  function snapshot() {
    const seen = new Map();
    for (const el of walk(document.body)) {
      if (seen.size > 12000) break;
      if (!shown(el)) continue;
      let own = "";
      for (const n of el.childNodes) if (n.nodeType === 3) own += n.data;
      const picture = el.localName === "img" ? el.currentSrc || el.src : el.localName === "svg" ? el.innerHTML.length : el.localName === "iframe" || el.localName === "video" ? el.src : "";
      seen.set(el, `${clean(own)}|${picture}|${Math.round(el.getBoundingClientRect().left / 12)}`);
    }
    return seen;
  }
  /** Elements that came, or show something else now. Falls back to where something left from. */
  function changes(before, after, skip) {
    const ignore = (el) => skip.some((s) => (s instanceof Set ? s.has(el) : within(el, s)));
    // Something new to see counts first. What only moved counts when nothing is new: a strip that slides to its
    // next panel. Otherwise it is a neighbour that shifted along.
    const what = (sig) => sig?.slice(0, sig.lastIndexOf("|"));
    const now = [];
    const moved = [];
    for (const [el, sig] of after) {
      const was = before.get(el);
      if (was === sig || ignore(el)) continue;
      (what(was) === what(sig) ? moved : now).push(el);
    }
    if (now.length) return now;
    if (moved.length) return moved;
    const left = [];
    for (const el of before.keys()) if (!after.has(el) && !ignore(el)) left.push(el);
    return [...new Set(left.map((el) => parentOf(el)).filter((p) => p && after.has(p)))];
  }
  /** Where every scrolling box is. A page may slide one along when a tab in it gets the focus. */
  function scrolls() {
    const boxes = [];
    for (const el of walk(document.body)) if (el.firstElementChild && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && getComputedStyle(el).overflow !== "visible") boxes.push([el, el.scrollLeft, el.scrollTop]);
    return boxes;
  }
  function common(els) {
    let box = els[0];
    for (const el of els) while (box && !within(el, box)) box = parentOf(box);
    return box || document.body;
  }

  /** Waits until the page has stopped changing, and until its "loading" signs are gone. */
  let hurry = () => false; // the person asked to stop looking: no more waiting
  async function quiet(max = 5000) {
    const t0 = performance.now();
    let last = t0;
    const seen = new MutationObserver((list) => list.some((m) => !document.getElementById(HOST)?.contains(m.target)) && (last = performance.now()));
    seen.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "style", "hidden", "src", "aria-busy", "data-state"] });
    try {
      while (performance.now() - t0 < max) {
        await sleep(60);
        if (hurry()) return;
        const now = performance.now();
        const moving = document.getAnimations().some((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity && !(typeof ScrollTimeline !== "undefined" && a.timeline instanceof ScrollTimeline));
        const loading = now - t0 < max * 0.8 && [...document.querySelectorAll('[aria-busy="true"], [class*="skeleton" i], [data-slot="skeleton"], [class*="spinner" i]')].some(shown);
        if (now - last > 260 && now - t0 > 320 && !moving && !loading) return;
        if (now - t0 > 1800 && !loading && now - last > 260) return; // something animates for longer; it is there already
        if (now - t0 > 2600 && !loading) return; // a page that never rests
      }
    } finally {
      seen.disconnect();
    }
  }
  /** Runs something while clicks can't take the page to another address. A change made by the page itself is fine. */
  async function staying(job) {
    const stop = (e) => e.cancelable && !e.destination.sameDocument && !e.hashChange && e.preventDefault();
    window.navigation?.addEventListener("navigate", stop);
    try {
      return await job();
    } finally {
      window.navigation?.removeEventListener("navigate", stop);
    }
  }
  function pressFully(el) {
    const r = el.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    const pointer = { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true };
    el.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
    el.dispatchEvent(new MouseEvent("mousedown", { ...at, buttons: 1, detail: 1 }));
    el.focus?.({ preventScroll: true });
    el.dispatchEvent(new PointerEvent("pointerup", pointer));
    el.dispatchEvent(new MouseEvent("mouseup", { ...at, detail: 1 }));
    el.click();
  }

  // A count in a tab's name ("Inbox 3") may have changed since; then the tab's own words decide.
  const group = (key, label, first) => {
    const all = find();
    return all.find((g) => g.key === key) || all.find((g) => [label, first].every((l) => !l || g.tabs.some((t) => t.label === l)));
  };
  // What changes by itself, such as a clock or a carousel, isn't what a tab opened.
  let noise = null;
  let restless = [];
  async function findNoise() {
    const before = snapshot();
    await sleep(700);
    const moved = changes(before, snapshot(), []);
    noise = new Set(moved);
    // A part that is drawn anew each time gives new elements, so its small box counts.
    restless = [...new Set(moved.filter((el) => !before.has(el)).map(parentOf))].filter((box) => box && box !== document.body && box.querySelectorAll("*").length < 40);
  }

  /** Opens one tab. Returns the elements that changed (none when nothing did). */
  function press(key, label, first = "") {
    return staying(async () => {
      const g = group(key, label, first);
      const tab = g?.tabs.find((t) => t.label === label);
      if (!tab) return null;
      const y = scrollY;
      const before = snapshot();
      const boxes = scrolls();
      const read = async () => {
        await quiet();
        if (document.activeElement === tab.el) tab.el.blur(); // its focus ring isn't part of the design
        let changed = differences();
        // The page may scroll to its panel, or slide a neighbour along. Unless that is the view itself, put it back.
        const slides = changed.length && changed.every((el) => before.has(el) && before.get(el).split("|").slice(0, -1).join("|") === now.get(el)?.split("|").slice(0, -1).join("|"));
        const shifted = slides ? [] : boxes.filter(([el, left, top]) => el.scrollLeft !== left || el.scrollTop !== top);
        for (const [el, left, top] of shifted) el.scrollTo({ left, top, behavior: "instant" });
        if (shifted.length) {
          await sleep(350); // arrows and dots that came with the slide leave again
          changed = differences();
        }
        window.scrollTo({ top: y, behavior: "instant" });
        return changed;
      };
      let now;
      const differences = () => {
        now = snapshot();
        return changes(before, now, [noise, ...restless, g.el, ...g.tabs.map((t) => t.el)]);
      };
      tab.el.click();
      let changed = await read();
      const on = () => said(tab.el) || changed.length;
      // Some libraries open a tab when the button goes down, not on the click.
      if (!on() && tab.el.isConnected) {
        pressFully(tab.el);
        changed = await read();
      }
      return changed;
    });
  }

  const idOf = (steps) => {
    let h = 5381;
    for (const c of JSON.stringify(steps.map((s) => [s.key, s.label]))) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
    return h.toString(36);
  };

  /** The part of the page a set of changed elements belongs to: as small as possible, but a real block. */
  function areaOf(changed) {
    let box = common(changed);
    const root = document.body;
    const inline = (e) => /^(inline|contents)/.test(getComputedStyle(e).display) && !/flex|grid|block|table/.test(getComputedStyle(e).display);
    while (box !== root && parentOf(box)) {
      const r = box.getBoundingClientRect();
      const up = parentOf(box);
      // A sliding strip is wider than the window it slides in.
      const slides = r.width > up.clientWidth + 1 && getComputedStyle(up).overflowX !== "visible";
      if (box instanceof SVGElement || inline(box) || r.width < 80 || r.height < 40 || slides) box = up;
      else break;
    }
    return box;
  }

  /**
   * Opens every switch once and reports the views that show something new, then puts the page back.
   * onView(view, changed) runs while a view is open, for its picture. Returns { views, more }.
   * A page with more than `gallery` tabs is a gallery of demos: opening them all takes many minutes, so none are.
   * rest: also list the tabs that weren't opened, marked `closed`. stop() ends the looking early.
   */
  async function explore({ progress = () => {}, onView = async () => {}, max = 40, limit = 90_000, gallery = 40, rest = false, stop = () => false } = {}) {
    const t0 = performance.now();
    const top = find();
    if (!top.length) return { views: [], more: 0 };
    const views = [];
    let more = 0;
    let done = 0;
    let total = top.reduce((n, g) => n + g.tabs.length - 1, 0);
    const closed = [];
    const viewOf = (g, label, before) => {
      const first = g.tabs[g.active].label;
      const steps = [...before, { key: g.key, label, first }];
      return { id: idOf(steps), label, title: g.title, tabs: g.tabs.map((t) => t.label), first, steps, path: steps.map((s) => s.label) };
    };
    const skip = (g, label, before) => {
      if (rest && closed.length + views.length < 60) closed.push({ ...viewOf(g, label, before), closed: true });
      else more++;
    };
    if (total > gallery) {
      for (const g of top) g.tabs.forEach((t, i) => i !== g.active && skip(g, t.label, []));
      return { views: closed, more };
    }
    hurry = stop;
    await findNoise();
    const visit = async (g, before, depth) => {
      const first = g.tabs[g.active].label;
      let opened = false;
      for (const { label } of g.tabs) {
        if (label === first) continue;
        if (views.length >= max || performance.now() - t0 > limit || stop()) {
          skip(g, label, before);
          continue;
        }
        progress(++done, total, label);
        const known = new Set(find().map((x) => x.key));
        opened = true;
        const changed = await press(g.key, label);
        if (!changed?.length && !stop()) continue;
        // Stopped halfway: what it shows may not be there yet, so it counts as not opened.
        if (stop()) {
          skip(g, label, before);
          continue;
        }
        const view = viewOf(g, label, before);
        views.push(view);
        await onView(view, changed);
        if (depth < 3)
          for (const inner of find().filter((x) => !known.has(x.key) && x.key !== g.key)) {
            total += inner.tabs.length - 1;
            await visit(inner, view.steps, depth + 1);
          }
      }
      if (opened) await press(g.key, first);
    };
    try {
      for (const g of top) await visit(g, [], 1);
    } finally {
      hurry = () => false;
    }
    return { views: [...views, ...closed], more };
  }

  /** Opens a view from the page as it was. Returns the elements its last step changed, or null when it is gone. */
  async function open(view) {
    if (!noise) await findNoise();
    let changed = null;
    for (const s of view.steps) {
      changed = await press(s.key, s.label, s.first);
      if (!changed) return null;
    }
    return changed;
  }
  /** Goes back to what was open before `open`. */
  async function close(view) {
    for (const s of [...view.steps].reverse()) await press(s.key, s.first, s.label);
  }
  /** Slides an element into view inside sideways scrolling boxes, such as a carousel. Returns how to undo it. */
  function slideTo(el) {
    const back = [];
    for (let box = parentOf(el); box && box !== document.body && box !== document.documentElement; box = parentOf(box)) {
      if (box.scrollWidth <= box.clientWidth + 1 || !/auto|scroll|hidden/.test(getComputedStyle(box).overflowX)) continue;
      const [r, b] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
      const [from, to] = [Math.max(0, b.left), Math.min(innerWidth, b.right)];
      if (r.left >= from - 1 && r.right <= to + 1) continue;
      const was = box.scrollLeft;
      box.scrollTo({ left: was + r.left - from - Math.max(0, (to - from - r.width) / 2), behavior: "instant" });
      back.push(() => box.scrollTo({ left: was, behavior: "instant" }));
    }
    return () => back.forEach((undo) => undo());
  }

  /** What a capture keeps about the view it came from. */
  const about = (view) => ({ path: view.path, tabs: view.tabs, first: view.first, ...(view.title ? { title: view.title } : {}) });

  window.KZViews = { find, explore, open, close, slideTo, areaOf, about, shown };
})();
