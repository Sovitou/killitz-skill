// Killitz annotations: the rules behind the pins, with no DOM and no chrome.* calls, so they can be unit tested.
// Kinds, statuses, layout hints, budgets, and the Markdown / JSON a list of annotations turns into.
(() => {
  if (globalThis.KZAnnotations) return;

  const MAX_NODES = 1500; // F-12, same as engine.js
  const BUDGETS = { lite: 4000, standard: 15000, full: 40000 };

  // What a pin points at. Each kind has its own colour; "element" follows the marker colour in Settings.
  const KINDS = {
    element: { label: "Element", color: null },
    text: { label: "Text", color: "#b45309" },
    region: { label: "Region", color: "#0e7490" },
    group: { label: "Multi-select", color: "#15803d" },
  };

  const STATUSES = ["pending", "acknowledged", "resolved", "dismissed"];
  const STATUS_LABELS = { pending: "Pending", acknowledged: "Acknowledged", resolved: "Resolved", dismissed: "Dismissed" };
  // Closed notes can only be reopened, so "resolved" never silently becomes "dismissed".
  const TRANSITIONS = {
    pending: ["acknowledged", "resolved", "dismissed"],
    acknowledged: ["pending", "resolved", "dismissed"],
    resolved: ["pending"],
    dismissed: ["pending"],
  };
  const isOpen = (status) => status === "pending" || status === "acknowledged";
  const canMove = (from, to) => (TRANSITIONS[from] || []).includes(to);

  // Where the part should go in the rebuild. Hints for the AI, not pixel-exact instructions.
  const PLACEMENTS = {
    none: { label: "As captured", text: "" },
    first: { label: "Move to the top", text: "place this part first on the page" },
    last: { label: "Move to the bottom", text: "place this part last on the page" },
    earlier: { label: "Move up one", text: "place this part before the one above it" },
    later: { label: "Move down one", text: "place this part after the one below it" },
    full: { label: "Full width", text: "stretch this part to the full page width" },
    sticky: { label: "Stick to the top", text: "keep this part stuck to the top of the screen while scrolling" },
    remove: { label: "Leave it out", text: "leave this part out of the rebuild" },
  };

  const now = () => new Date().toISOString();
  const clean = (s, max = 4000) => String(s ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);

  /** The annotation fields of a new pin. The picker keeps them next to the capsule and screenshot. */
  function create({ kind = "element", note = "", selectedText = "", region = null, group = null, at = now() } = {}) {
    return {
      kind: KINDS[kind] ? kind : "element",
      status: "pending",
      note: String(note),
      placement: "none",
      selectedText: clean(selectedText, 1000),
      region,
      group,
      createdAt: at,
      updatedAt: at,
    };
  }

  /** Changes a status in place. Returns false, changing nothing, when the move isn't allowed. */
  function setStatus(item, to, at = now()) {
    if (!canMove(item.status, to)) return false;
    item.status = to;
    item.updatedAt = at;
    // Closed notes leave the copy selection; reopening one puts it back.
    item.off = !isOpen(to);
    return true;
  }

  function setPlacement(item, placement, at = now()) {
    if (!PLACEMENTS[placement]) return false;
    item.placement = placement;
    item.updatedAt = at;
    return true;
  }

  function setNote(item, note, at = now()) {
    if (item.note === note) return false;
    item.note = note;
    item.updatedAt = at;
    return true;
  }

  /** Pins sharing one multi-select note, the given one included. */
  const peers = (items, item) => (item.group ? items.filter((it) => it.group === item.group) : [item]);

  function counts(items) {
    const out = { pending: 0, acknowledged: 0, resolved: 0, dismissed: 0, open: 0, total: items.length };
    for (const it of items) {
      out[it.status]++;
      if (isOpen(it.status)) out.open++;
    }
    return out;
  }

  /** A rectangle in page coordinates, relative to the element that contains it. */
  function relativeRegion(rect, box) {
    const x = Math.max(0, Math.round(rect.left - box.left));
    const y = Math.max(0, Math.round(rect.top - box.top));
    return {
      x,
      y,
      w: Math.max(1, Math.min(Math.round(box.width) - x, Math.round(rect.right - rect.left))),
      h: Math.max(1, Math.min(Math.round(box.height) - y, Math.round(rect.bottom - rect.top))),
    };
  }

  /** Token budget of one capture: how full it is, and what to do when it's over. */
  function budget(capsule) {
    const limit = BUDGETS[capsule.level] || BUDGETS.standard;
    const used = capsule.stats.tokenEstimate;
    const over = used > limit;
    const lower = { full: "Standard", standard: "Lite" }[capsule.level];
    return { limit, used, over, ratio: used / limit, advice: over ? `Pick a smaller part${lower ? ` or use ${lower}` : ""}.` : "" };
  }

  /** Problems the user should act on before copying: too many elements (F-12), over budget (US-3). */
  function guard(capsule) {
    const out = [];
    if (capsule.stats.truncated)
      out.push({ code: "too-many-nodes", message: `Too big: only the first ${MAX_NODES.toLocaleString("en-US")} elements were captured. Pick a smaller part.` });
    const b = budget(capsule);
    if (b.over)
      out.push({ code: "over-budget", message: `About ${b.used.toLocaleString("en-US")} tokens, over the ${b.limit.toLocaleString("en-US")} ${capsule.level} budget. ${b.advice}` });
    return out;
  }

  /** Everything the user said about one part, as the note the AI prompt carries. */
  function promptNote(item) {
    const bits = [];
    const note = clean(item.note);
    if (note) bits.push(note);
    if (item.selectedText) bits.push(`This is about the text “${item.selectedText}”.`);
    if (item.region) bits.push(`This is about the ${item.region.w}×${item.region.h}px area at x ${item.region.x}, y ${item.region.y} inside the part.`);
    const place = PLACEMENTS[item.placement]?.text;
    if (place) bits.push(`Layout: ${place}.`);
    return bits.join(" ");
  }

  /** Plain annotation record: goes into capsule.annotations, in the JSON export and the web app. */
  function toRecord(item, number) {
    const c = item.capsule;
    return {
      number,
      kind: item.kind,
      status: item.status,
      note: clean(item.note),
      ...(item.placement !== "none" ? { placement: item.placement } : {}),
      ...(item.selectedText ? { selectedText: item.selectedText } : {}),
      ...(item.region ? { region: item.region } : {}),
      ...(item.group ? { group: item.group } : {}),
      ...(c ? { selector: c.selection.selector, box: c.selection.box, ...(c.selection.link ? { link: c.selection.link } : {}) } : {}),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  }

  // Numbers follow the pins on the page, so a list of ticked pins keeps its gaps (1, 3, 4).
  const numbered = (items) => items.filter((it) => !it.off).map((it) => [it, items.indexOf(it) + 1]);

  const TARGET_LINES = {
    "next-tailwind": "Apply them in the Next.js App Router project (TypeScript, Tailwind CSS v4): keep Server Components unless a note needs the browser.",
    "react-tailwind": "Apply them in the React project (TypeScript, Tailwind CSS v4), in the component that renders each element.",
    "html-tailwind": "Apply them to the HTML, with Tailwind CSS v4 utility classes.",
  };
  // Notes are free text: keep them inside their list item so a pasted "# heading" can't restructure the document.
  const inItem = (s) => s.split("\n").map((l) => l.replace(/^(\s*)([#>]|[-*+] |\d+[.)] |```)/, "$1\\$2")).join("\n   ");
  const code = (s) => (s.includes("`") ? `\`\` ${s} \`\`` : `\`${s}\``);

  /** The notes alone, short: for an agent that already has the code. The full rebuild prompt is KZFormat's job. */
  function toMarkdown(items, { target = "next-tailwind", source, instructions = "" } = {}) {
    const list = numbered(items);
    if (!list.length) return "";
    const head = [
      `# UI notes: ${source?.title || source?.url || "this page"}`,
      source?.url ? `Page: ${source.url}${source.viewport ? ` (${source.viewport.w}×${source.viewport.h})` : ""}` : "",
      `${list.length} note${list.length === 1 ? "" : "s"}. ${TARGET_LINES[target] || TARGET_LINES["react-tailwind"]}`,
      clean(instructions) ? `Instructions: ${clean(instructions)}` : "",
    ];
    const body = list.map(([it, n]) => {
      const c = it.capsule;
      const lines = [`${n}. **${KINDS[it.kind].label}** ${code(c.selection.selector)} · ${c.selection.box.w}×${c.selection.box.h} · ${it.status}`];
      if (clean(it.note)) lines.push(inItem(clean(it.note)));
      if (it.selectedText) lines.push(`Text: “${it.selectedText.replace(/\s+/g, " ")}”`);
      if (it.region) lines.push(`Area: ${it.region.w}×${it.region.h} at ${it.region.x}, ${it.region.y} inside the element`);
      if (it.placement !== "none") lines.push(`Layout: ${PLACEMENTS[it.placement].text}`);
      if (it.group) {
        const others = list.filter(([o]) => o !== it && o.group === it.group).map(([, k]) => k);
        if (others.length) lines.push(`Same note as ${others.join(", ")}`);
      }
      if (c.selection.link) lines.push(`Open: ${c.selection.link}`);
      return lines.join("\n   ");
    });
    return [...head, body.join("\n")].filter(Boolean).join("\n\n") + "\n";
  }

  globalThis.KZAnnotations = {
    MAX_NODES, BUDGETS, KINDS, STATUSES, STATUS_LABELS, TRANSITIONS, PLACEMENTS,
    create, setStatus, setPlacement, setNote, canMove, isOpen, peers, counts, relativeRegion, budget, guard, promptNote, toRecord, toMarkdown,
  };
})();
