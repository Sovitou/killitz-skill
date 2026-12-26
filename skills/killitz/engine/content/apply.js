// Killitz: puts a copied design on a block of your own page. Your words, links and pictures go into their design,
// the result shows in place of the block, and one short prompt tells your AI how to build it in the block's own file.
(() => {
  if (globalThis.KZApply) return;

  const INLINE = /^(a|abbr|b|bdi|br|cite|code|em|i|kbd|mark|q|s|small|span|strong|sub|sup|time|u|wbr)$/;
  const PICTURE = /^(img|picture|video|canvas|iframe)$/;
  const tidy = (t) => String(t).replace(/[\s\u200b]+/g, " ").trim();
  const px = (v) => (/^-?[\d.]+px$/.test(String(v)) ? parseFloat(v) : NaN);

  // ---------- one way to read both sides: a capture's tree, and an element of the page ----------
  const treeKit = (capsule) => {
    const size = new Map(), parent = new Map();
    const style = (n) => capsule.styles[n.s] || {};
    const walk = (n, from) => {
      const own = style(n);
      size.set(n, { size: px(own["font-size"]) || from.size, weight: Number(own["font-weight"]) || from.weight });
      for (const k of n.children || []) if (typeof k !== "string") parent.set(k, n), walk(k, size.get(n));
    };
    walk(capsule.tree, { size: 16, weight: 400 });
    return {
      root: capsule.tree,
      tag: (n) => n.tag,
      kids: (n) => n.children || [],
      parent: (n) => parent.get(n),
      hidden: (n) => !!n.sr,
      picture: (n) => PICTURE.test(n.tag) || (!!n.svg && (n.box?.[0] || 0) >= 80),
      drawing: (n) => !!n.svg,
      type: (n) => size.get(n),
      attr: (n, k) => n.a?.[k] || "",
      like: (n) => `${n.tag} ${n.s}`,
    };
  };
  const pageKit = (el) => ({
    root: el,
    tag: (n) => n.localName,
    kids: (n) => [...n.childNodes].filter((k) => k.nodeType === 1 || k.nodeType === 3).map((k) => (k.nodeType === 3 ? k.data : k)),
    parent: (n) => (n === el ? null : n.parentElement),
    hidden(n) {
      if (/^(script|style|template|noscript|link|meta)$/.test(n.localName)) return true;
      const r = n.getBoundingClientRect(), s = getComputedStyle(n);
      return s.display === "none" || s.visibility === "hidden" || (s.display !== "contents" && s.position === "absolute" && r.width <= 1 && r.height <= 1);
    },
    picture: (n) => PICTURE.test(n.localName) || (n.localName === "svg" && n.getBoundingClientRect().width >= 80),
    drawing: (n) => n.localName === "svg",
    like: (n) => `${n.localName} ${n.getAttribute("class")}`,
    type(n) {
      const s = getComputedStyle(n);
      return { size: parseFloat(s.fontSize), weight: Number(s.fontWeight) };
    },
    attr: (n, k) => (k === "src" ? n.currentSrc || n.src || "" : k === "href" ? n.getAttribute("href") || "" : n.getAttribute(k) || ""),
  });

  /** The content of a block: { intro: leaf[], items: [{ nodes, leaves }] }. A leaf is { role, node, text, src, href }. */
  function outline(kit) {
    const leaves = [];
    const words = (n) => tidy(kit.kids(n).map((k) => (typeof k === "string" ? k : kit.hidden(k) || kit.drawing(k) ? "" : words(k))).join(""));
    const onlyWords = (n) => kit.kids(n).every((k) => typeof k === "string" || kit.hidden(k) || kit.drawing(k) || (INLINE.test(kit.tag(k)) && onlyWords(k)));
    // A sentence with a button or a tooltip in it is still one sentence.
    const sentence = (n) => kit.kids(n).every((k) => typeof k === "string" || kit.hidden(k) || kit.drawing(k) || (!kit.picture(k) && !/^(h[1-6]|p|ul|ol|table|form|input)$/.test(kit.tag(k)) && sentence(k)));
    const walk = (n) => {
      if (kit.hidden(n)) return;
      if (kit.picture(n)) return leaves.push({ role: "picture", node: n, src: kit.attr(n, "src"), alt: kit.attr(n, "alt") });
      if (kit.drawing(n)) return;
      const tag = kit.tag(n);
      const heading = /^h[1-6]$/.test(tag);
      const direct = kit.kids(n).some((k) => typeof k === "string" && k.trim());
      if (heading || (direct && sentence(n)) || (/^(a|button)$/.test(tag) && onlyWords(n))) {
        const text = words(n);
        // The same words twice side by side are one line: sites that roll their text on hover draw it double.
        const last = leaves.at(-1);
        if (last?.text?.toLowerCase() === text.toLowerCase() && kit.parent(last.node) === kit.parent(n)) return (last.twins ||= []).push(n);
        if (text) leaves.push({ role: heading ? "heading" : /^(a|button)$/.test(tag) || kit.attr(n, "role") === "button" ? "action" : "text", node: n, text, href: kit.attr(n, "href"), ...kit.type(n) });
        return;
      }
      for (const k of kit.kids(n)) if (typeof k !== "string") walk(k);
    };
    walk(kit.root);
    // A page without heading tags: the larger or bolder lines are its headings.
    if (!leaves.some((l) => l.role === "heading")) {
      const texts = leaves.filter((l) => l.role === "text");
      const sizes = texts.map((l) => l.size).sort((a, b) => a - b);
      const usual = sizes[Math.floor((sizes.length - 1) / 2)] || 16;
      if (texts.length > 1) for (const l of texts) if (l.size > usual * 1.1 || (l.weight >= 600 && l.size >= usual)) l.role = "heading";
    }
    // Cards: the headings of the most common kind, each with everything around it that has no other heading.
    const heads = leaves.filter((l) => l.role === "heading");
    const kinds = new Map();
    for (const h of heads) {
      const k = `${kit.tag(h.node)} ${Math.round(h.size)}`;
      kinds.set(k, [...(kinds.get(k) || []), h]);
    }
    const byTag = new Map();
    for (const h of heads) byTag.set(kit.tag(h.node), [...(byTag.get(kit.tag(h.node)) || []), h]);
    // Cards of one set may differ in heading size (a large first card), so the tag decides when it can.
    const sets = [...(byTag.size > 1 ? byTag : kinds).values(), ...kinds.values()].sort((a, b) => b.length - a.length);
    let cards = sets[0]?.length > 1 ? sets[0] : [];
    const above = (n) => {
      const up = [];
      for (let p = n; p; p = kit.parent(p)) up.push(p);
      return up;
    };
    const holds = new Map();
    for (const h of heads) for (const p of above(h.node)) holds.set(p, (holds.get(p) || 0) + 1);
    const list = (n) => above(n).find((p) => /^(li|article)$/.test(kit.tag(p)));
    // A name and its count, both as headings on one line, are one card: the first leads.
    const beside = (h) => cards.find((x) => kit.parent(x.node) === kit.parent(h.node));
    const firsts = cards.filter((h) => beside(h) === h);
    if (firsts.length > 1 && cards.length === firsts.length * 2) {
      for (const h of cards) if (!firsts.includes(h)) {
        h.role = "text";
        for (const p of above(h.node)) holds.set(p, holds.get(p) - 1);
      }
      heads.splice(0, heads.length, ...heads.filter((h) => h.role === "heading"));
      cards = firsts;
    }
    if (cards.length) {
      // The big card of a list often has another heading tag than the small ones. It is in the same list, so it counts.
      const lists = new Set(cards.map((h) => list(h.node)).filter((n) => n && holds.get(n) === 1).map((n) => kit.parent(n)));
      cards = heads.filter((h) => cards.includes(h) || (holds.get(list(h.node)) === 1 && lists.has(kit.parent(list(h.node)))));
    } else {
      // No headings to go by: columns or cards built alike, side by side, each with a few lines. Their first line leads.
      const lines = (n) => leaves.filter((l) => l.text && above(l.node).includes(n));
      const alike = (n) => {
        const kids = kit.kids(n).filter((k) => typeof k !== "string" && !kit.hidden(k));
        const same = kids.filter((k) => kit.like(k) === kit.like(kids.at(-1)) && lines(k).length > 1);
        if (same.length > 1 && same.length >= kids.length - 1) return same;
        for (const k of kids) {
          const found = alike(k);
          if (found) return found;
        }
      };
      const columns = leaves.length < 400 && !heads.length ? alike(kit.root) : null;
      cards = (columns || []).map((n) => Object.assign(lines(n)[0], { role: "heading" }));
      for (const h of cards) for (const p of above(h.node)) holds.set(p, (holds.get(p) || 0) + 1);
    }
    const items = cards.map((h) => {
      let top = h.node;
      for (const p of above(h.node)) if (holds.get(p) === 1 && p !== kit.root) top = p;
      return { nodes: [top], leaves: [] };
    });
    // A heading with its text beside it, not around it: the card is the heading and what follows it.
    const mine = new Set(items.map((i) => i.nodes[0]));
    for (const it of items) {
      const top = it.nodes[0], p = kit.parent(top);
      if (!/^h[1-6]$/.test(kit.tag(top)) || !p) continue;
      const kids = kit.kids(p).filter((k) => typeof k !== "string");
      for (const k of kids.slice(kids.indexOf(top) + 1)) {
        if (mine.has(k) || holds.get(k)) break;
        it.nodes.push(k);
      }
    }
    const owner = new Map(items.flatMap((it) => it.nodes.map((n) => [n, it])));
    const intro = [];
    for (const l of leaves) {
      const it = above(l.node).map((p) => owner.get(p)).find(Boolean);
      (it ? it.leaves : intro).push(l);
    }
    return { intro, items };
  }

  /** What a block says, as plain data. */
  const contentOf = ({ intro, items }) => {
    const plain = (l) => (l.role === "picture" ? { role: l.role, src: l.src, ...(l.alt ? { alt: l.alt } : {}) } : { role: l.role, text: l.text, ...(l.href ? { href: l.href } : {}) });
    return { intro: intro.map(plain), items: items.map((it) => it.leaves.map(plain)) };
  };
  const readBlock = (el) => contentOf(outline(pageKit(el)));

  /** The list a card of yours is in: a design with several cards goes to all of them, not to the one that was clicked. */
  function listOf(el, source) {
    const line = /^(h[1-6]|p|a|span|b|strong|em|li|button)$/.test(el.localName);
    const around = () => (line && el.closest("section, article, header, footer")) || el; // a line of text is too small: its section is meant
    if (outline(treeKit(source)).items.length < 2) return around();
    if (readBlock(el).items.length > 1) return el;
    // The nearest block around it with several items and room for the design, and never past the section it is in.
    let list = null;
    for (let n = el, i = 0; i < 8 && !/^(section|header|footer|nav|main)$/.test(n.localName); i++) {
      n = n.parentElement;
      if (!n || n === document.body || n.localName === "main") break;
      if (readBlock(n).items.length < 2) continue;
      if (n.getBoundingClientRect().width >= source.selection.box.w * 0.6) return n;
      list ||= n;
    }
    if (list) return list;
    return around();
  }

  // ---------- your content in their design ----------
  /** Returns a new capture with `mine` in it, and what had no place or is still theirs. */
  function fill(capsule, mine, { pictures = true } = {}) {
    const c = structuredClone(capsule);
    const kit = treeKit(c);
    const theirs = outline(kit);
    const parent = new Map();
    const link = (n) => (n.children || []).forEach((k) => typeof k !== "string" && (parent.set(k, n), link(k)));
    link(c.tree);
    const left = [];
    const linked = new Set(); // links that lead where yours do
    let samples = 0;
    const setText = (n, text) => {
      const at = (n.children || []).findIndex((k) => (typeof k === "string" ? k.trim() : !k.svg && !k.sr));
      const keep = (n.children || []).filter((k) => typeof k !== "string" && k.svg);
      const before = (n.children || []).slice(0, Math.max(0, at)).filter((k) => keep.includes(k));
      // Words inside one styled element (a button's label) keep that element.
      const inner = (n.children || []).filter((k) => typeof k !== "string" && !k.svg && !k.sr);
      if (inner.length === 1 && !(n.children || []).some((k) => typeof k === "string" && k.trim())) return setText(inner[0], text);
      n.children = [...before, text, ...keep.filter((k) => !before.includes(k))];
    };
    const put = (leaf, l) => {
      if (leaf.role === "picture") {
        // A picture of yours takes the place and size of theirs, whatever theirs was drawn with.
        const { node } = leaf;
        const st = { ...(node.st || {}), ...(node.svg ? { width: `${node.box[0]}px`, height: `${node.box[1]}px` } : {}), "object-fit": "cover" };
        for (const k of ["svg", "svgFull", "children"]) delete node[k];
        Object.assign(node, { tag: "img", a: { src: l.src, alt: l.alt || "" }, st });
      } else {
        for (const n of [leaf.node, ...(leaf.twins || [])]) setText(n, l.text);
        if (l.href && leaf.node.tag === "a") (leaf.node.a = { ...leaf.node.a, href: l.href }), linked.add(leaf.node);
      }
    };
    const plain = (n) => !Object.keys(c.styles[n.s] || {}).some((k) => /^(background|border|box-shadow|height|min-height|animation)/.test(k));
    const drop = (n) => {
      const p = parent.get(n);
      if (!p) return;
      p.children = p.children.filter((k) => k !== n);
      if (!p.children.some((k) => typeof k !== "string" || k.trim()) && plain(p)) drop(p);
    };
    const pour = (leaves, content) => {
      const used = new Set();
      // A big price or number of theirs only gets a number of yours, never a sentence.
      const figure = (t) => /^\W{0,3}\d[\d.,\s]*\S{0,3}$/.test((t || "").trim());
      // A tag or a small line above the heading only gets a short line of yours.
      const lead = leaves.findIndex((l) => l.role === "heading");
      const next = (roles, was, tag) => {
        const l = content.find((x) => !used.has(x) && roles.includes(x.role) && (!figure(was) || figure(x.text)) && !(tag && x.text?.length > 30 && x.text.length > was.length * 2));
        if (l) used.add(l);
        return l;
      };
      const last = {};
      for (const leaf of leaves) {
        const l = leaf.role === "picture" ? pictures && next(["picture"]) : next([leaf.role], leaf.text, leaf.role === "text" && leaves.indexOf(leaf) < lead && leaf.text.length <= 24);
        if (l) put(leaf, l), (last[leaf.role] = leaf);
        else if (leaf.role === "picture") samples++;
        else for (const n of [leaf.node, ...(leaf.twins || [])]) drop(n);
      }
      // More lines than they had: repeat their last one of that kind. Nothing of yours goes missing quietly.
      for (const l of content) {
        if (used.has(l) || (l.role === "picture" && !pictures)) continue;
        // A button they had none of becomes a link in the style of their text.
        const after = l.role === "picture" ? null : last[l.role] || (l.role === "action" ? last.text || last.heading : l.role === "text" ? last.heading : null);
        const p = after && parent.get(after.node);
        if (!p) {
          left.push(l);
          continue;
        }
        const copy = structuredClone(after.node);
        if (l.role === "action" && after.role !== "action") Object.assign(copy, { tag: "a", a: { href: l.href || "#" }, st: { ...(copy.st || {}), color: "inherit", "text-decoration": "underline", "margin-top": "8px", "align-self": "flex-start" } });
        if (l.role === "text" && after.role === "heading") Object.assign(copy, { tag: "p", st: { ...(copy.st || {}), "font-size": "16px", "line-height": "1.5", "font-weight": "400", "letter-spacing": "normal", height: "auto" } });
        // In a card that is a row, the new line goes under theirs, not beside it.
        const flow = c.styles[p.s] || {};
        let into = p;
        if (l.role !== after.role && /flex/.test(flow.display || "") && !/column/.test(flow["flex-direction"] || "")) {
          into = { tag: "div", children: [after.node], st: { "min-width": "0px" } };
          p.children.splice(p.children.indexOf(after.node), 1, into);
          parent.set(into, p), parent.set(after.node, into);
        }
        parent.set(copy, into), link(copy);
        into.children.splice(into.children.indexOf(after.node) + 1, 0, copy);
        const leaf = { ...after, node: copy, twins: undefined };
        put(leaf, l);
        last[l.role] = leaf;
      }
    };
    const have = theirs.items.length, want = mine.items.length;
    if (have && want) {
      const cards = [...theirs.items];
      const end = cards.at(-1);
      let after = end.nodes.at(-1);
      const p = parent.get(after);
      const roles = (it, nodes, copies) => {
        const pairs = new Map();
        const pair = (a, b) => (pairs.set(a, b), (a.children || []).forEach((k, i) => typeof k !== "string" && pair(k, b.children[i])));
        nodes.forEach((n, i) => pair(n, copies[i]));
        return it.leaves.map((l) => ({ ...l, node: pairs.get(l.node), twins: l.twins?.map((n) => pairs.get(n)) }));
      };
      for (let i = have; i < want && p; i++) {
        const from = theirs.items[i % have];
        const copies = from.nodes.map((n) => structuredClone(n));
        for (const n of copies) {
          p.children.splice(p.children.indexOf(after) + 1, 0, n);
          parent.set(n, p), link(n);
          after = n;
        }
        cards.push({ nodes: copies, leaves: roles(from, from.nodes, copies) });
      }
      cards.forEach((it, i) => (i < want ? pour(it.leaves, mine.items[i]) : it.nodes.forEach(drop)));
      // A title over the cards, when their design has none: it goes above, set in the font of their headings.
      const title = !theirs.intro.some((l) => l.role !== "picture") && mine.intro.some((l) => l.role === "heading");
      if (title) {
        const like = cards[0].leaves.find((l) => l.role === "heading")?.node;
        const [root, text] = [c.styles[c.tree.s] || {}, (l) => (l.role === "action" ? "a" : "p")];
        const face = { ...(root.color ? { color: root.color } : {}), ...(root["font-family"] ? { "font-family": root["font-family"] } : {}) };
        const lead = mine.intro.filter((l) => l.role !== "picture").map((l) =>
          l.role === "heading"
            ? { tag: "h2", ...(like?.s ? { s: like.s } : {}), st: { "font-size": "36px", "line-height": "1.15", margin: "0 0 8px" }, children: [l.text] }
            : { tag: text(l), ...(l.href ? { a: { href: l.href } } : {}), st: { display: "block", "font-size": "17px", "line-height": "1.5", margin: "0 0 8px", ...(l.role === "action" ? { color: "inherit" } : {}) }, children: [l.text] });
        c.tree = { tag: "div", st: face, children: [{ tag: "div", st: { "margin-bottom": "24px" }, children: lead }, c.tree] };
        for (const l of mine.intro) if (l.role === "picture" && pictures) left.push(l);
      } else pour(theirs.intro, mine.intro);
    } else if (have && !theirs.intro.some((l) => l.role !== "picture")) pour(theirs.items[0].leaves, mine.intro); // one card of yours takes their first
    else if (want && mine.intro.length) pour(theirs.intro, mine.intro), left.push(...mine.items.flat()); // one piece, such as a hero: your cards don't belong in its headline
    else pour([...theirs.intro, ...(want ? theirs.items.flatMap((i) => i.leaves) : [])], [...mine.intro, ...mine.items.flat()]);
    // Links of theirs lead nowhere on your page. And a link can't hold a link: where the whole card is one, it takes your address.
    const tidy = (n, outer) => {
      if (n.tag === "a") {
        const { href, ...rest } = n.a || {};
        if (outer) {
          if (linked.has(n) && !outer.a?.href) outer.a = { ...outer.a, href };
          Object.assign(n, { tag: "span", a: rest });
        } else {
          if (!linked.has(n)) n.a = rest;
          outer = n;
        }
      }
      for (const k of n.children || []) if (typeof k !== "string") tidy(k, outer);
    };
    tidy(c.tree, null);
    return { capsule: c, left, samples, cards: { theirs: have, mine: want } };
  }

  // ---------- changing their design ----------
  const rgb = (v) => {
    const s = String(v).trim();
    const h = /^#([0-9a-f]{3,8})$/i.exec(s)?.[1];
    if (h) {
      const w = h.length < 6 ? [...h].map((x) => x + x).join("") : h;
      return [0, 2, 4].map((i) => parseInt(w.slice(i, i + 2), 16)).concat(w.length === 8 ? parseInt(w.slice(6), 16) / 255 : 1);
    }
    const m = /^rgba?\(([^)]+)\)$/.exec(s)?.[1].split(/[\s,/]+/).map(Number);
    return m && m.length >= 3 && m.every((x) => !Number.isNaN(x)) ? [m[0], m[1], m[2], m[3] ?? 1] : null;
  };
  const light = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const vivid = ([r, g, b]) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  const paint = (hex, alpha) => {
    const c = rgb(hex);
    return !c || alpha >= 1 ? hex : `rgba(${c.slice(0, 3).join(", ")}, ${+alpha.toFixed(3)})`;
  };
  /** Their main accent: the most colorful one in use. */
  const accentOf = (capsule) => Object.entries(capsule.tokens.colors).map(([k, v]) => ({ k, v, c: rgb(v) })).filter((x) => x.c && x.c[3] > 0.3 && vivid(x.c) > 0.25).sort((a, b) => vivid(b.c) - vivid(a.c))[0] || null;

  const DEFAULTS = { content: "mine", pictures: "mine", colors: "theirs", fonts: "theirs", accent: "", radius: 1, space: 1, speed: 1, motion: true };

  /** look: { background, surface, text, muted, border, accent, body, heading } of the page the design goes to. */
  function restyle(capsule, options, look = {}) {
    const o = { ...DEFAULTS, ...options };
    const c = structuredClone(capsule);
    const t = c.tokens;
    const accent = accentOf(c);
    if (o.colors === "mine" && look.text) {
      const roles = t.colorRoles || {};
      const all = Object.entries(t.colors).map(([k, v]) => ({ k, v, c: rgb(v), role: roles[v] || "" })).filter((x) => x.c);
      const texts = all.filter((x) => /text/.test(x.role) && vivid(x.c) <= 0.25);
      const page = rgb(c.selection.background) || [255, 255, 255, 1];
      const strongest = texts.sort((a, b) => Math.abs(light(b.c) - light(page)) - Math.abs(light(a.c) - light(page)))[0];
      const named = {};
      for (const x of all) {
        let to;
        if (vivid(x.c) > 0.25 && look.accent) to = look.accent;
        else if (/text/.test(x.role)) to = !strongest || Math.abs(light(x.c) - light(strongest.c)) < 0.12 ? look.text : look.muted || look.text;
        else if (/background/.test(x.role)) to = Math.abs(light(x.c) - light(page)) < 0.015 ? look.background : look.surface || look.background;
        else if (/border/.test(x.role)) to = look.border || look.muted;
        if (!to) continue;
        t.colors[x.k] = paint(to, x.c[3]);
        named[t.colors[x.k]] = x.role;
      }
      t.colorRoles = { ...roles, ...named };
      c.selection.background = look.background || c.selection.background;
    }
    if (o.accent && accent) t.colors[accent.k] = paint(o.accent, rgb(accent.v)[3]);
    if (o.fonts === "mine" && look.body) {
      const kit = treeKit(c), heads = new Set();
      const inherit = (n, font) => {
        const f = /--(f\d+)/.exec(c.styles[n.s]?.["font-family"] || "")?.[1] || font;
        if (/^h[1-6]$/.test(n.tag) && f) heads.add(f);
        for (const k of kit.kids(n)) if (typeof k !== "string") inherit(k, f);
      };
      inherit(c.tree, null);
      for (const [k, f] of Object.entries(t.fonts)) if (!/mono/i.test(f.family)) t.fonts[k] = { family: heads.size < Object.keys(t.fonts).length && heads.has(k) ? look.heading || look.body : look.body };
      c.fontFaces = [];
      c.fontLinks = [];
    }
    const scale = (v, by, most = Infinity) => String(v).replace(/(-?[\d.]+)px/g, (m, n) => (Math.abs(n) >= most ? m : `${+(n * by).toFixed(2)}px`));
    if (o.radius !== 1) for (const k of Object.keys(t.radii)) t.radii[k] = scale(t.radii[k], o.radius, 500);
    const each = (f) => {
      for (const s of Object.values(c.styles)) f(s);
      for (const s of c.states) f(s.style);
      const walk = (n) => (n.st && f(n.st), (n.children || []).forEach((k) => typeof k !== "string" && walk(k)));
      walk(c.tree);
    };
    if (o.space !== 1) each((s) => Object.keys(s).forEach((k) => /^(padding|gap|row-gap|column-gap)/.test(k) && (s[k] = scale(s[k], o.space))));
    const slower = (v) => String(v).replace(/(^|[\s,])([\d.]+)(ms|s)\b/g, (_, a, n, u) => `${a}${+(n / o.speed).toFixed(3)}${u}`);
    if (!o.motion) {
      each((s) => Object.keys(s).forEach((k) => /^(transition|animation)/.test(k) && delete s[k]));
      Object.assign(c, { keyframes: [], motion: [], baseTransition: "" });
    } else if (o.speed !== 1) {
      each((s) => Object.keys(s).forEach((k) => /^(transition|animation)/.test(k) && (s[k] = slower(s[k]))));
      if (c.baseTransition) c.baseTransition = slower(c.baseTransition);
      for (const m of c.motion || []) if (m.animation) m.animation = slower(m.animation);
    }
    return c;
  }

  /** The px a window happened to give become shares, so the design fits a block of another width. */
  function fit(capsule) {
    const c = structuredClone(capsule);
    const tracks = (v) => {
      const list = String(v).trim().split(/\s+/);
      const n = list.map(px);
      if (list.length < 2 || n.some(Number.isNaN)) return null;
      const least = Math.min(...n);
      // A narrow track beside a wide one is an icon or a number: that one stays as it is.
      return list.map((x, i) => (n[i] < 64 && Math.max(...n) > n[i] * 3 ? x : `minmax(0, ${+(n[i] / least).toFixed(3)}fr)`)).join(" ").replace(/^(minmax\(0, 1fr\))(?: \1)+$/, (m) => `repeat(${m.split(") ").length}, minmax(0, 1fr))`);
    };
    // Fixed layers cover the window they came from. Here they may only cover the block.
    for (const s of Object.values(c.styles)) if (s.position === "fixed") s.position = "absolute";
    const top = c.styles[c.tree.s];
    if (top && /absolute|static/.test(top.position || "static")) c.styles[c.tree.s] = { ...top, position: "relative", ...Object.fromEntries(["top", "left", "right", "bottom", "inset"].filter((k) => top[k]).map((k) => [k, "auto"])) };
    const grids = new Set();
    for (const s of Object.values(c.styles)) if (/grid/.test(s.display) && s["grid-template-columns"]) s["grid-template-columns"] = tracks(s["grid-template-columns"]) || s["grid-template-columns"];
    const walk = (n, box, up) => {
      const s = c.styles[n.s] || {};
      const w = px(s.width);
      const flows = !/absolute|fixed/.test(s.position || "");
      if (!n.s && !n.box) { // a wrapper of ours: it has no size of its own
        for (const k of n.children || []) if (typeof k !== "string") walk(k, 0, null);
        return;
      }
      if (!up) {
        if (w) n.st = { ...n.st, width: "100%" };
        for (const k of ["margin", "margin-left", "margin-right"]) if (s[k] && /auto|\d{2,}px/.test(s[k])) n.st = { ...n.st, [k]: "0px" };
      } else if (w && flows && box > 0 && !/^(img|svg|video|canvas|input|button)$/.test(n.tag)) {
        if (/grid/.test(up.display || "")) n.st = { ...n.st, width: "auto" };
        else if (w >= box * 0.3) n.st = { ...n.st, width: `${+Math.min(100, (w / box) * 100).toFixed(2)}%` };
      } else if (w >= 64 && flows && box > 0 && w >= box * 0.6) n.st = { ...n.st, width: "100%" };
      if (/grid/.test(s.display || "")) grids.add(n.s);
      const pad = String(s.padding || "0").split(/\s+/).map((x) => px(x) || 0);
      const inside = (n.box?.[0] || w || box) - (pad[1] ?? pad[0]) - (pad[3] ?? pad[1] ?? pad[0]);
      for (const k of n.children || []) if (typeof k !== "string") walk(k, inside, s);
    };
    walk(c.tree, 0, null);
    // A change every element of a class got belongs in the class, not on each element.
    const users = new Map();
    const collect = (n) => {
      if (n.s) users.set(n.s, [...(users.get(n.s) || []), n]);
      for (const k of n.children || []) if (typeof k !== "string") collect(k);
    };
    collect(c.tree);
    for (const [cls, nodes] of users)
      for (const k of ["width", "margin", "margin-left", "margin-right"]) {
        const v = nodes[0].st?.[k];
        if (v === undefined || !nodes.every((n) => n.st?.[k] === v)) continue;
        const { width, ...rest } = c.styles[cls];
        c.styles[cls] = k === "width" ? (v === "auto" ? rest : { ...rest, width: v }) : { ...c.styles[cls], [k]: v };
        void width;
        for (const n of nodes) {
          n.st = Object.fromEntries(Object.entries(n.st).filter(([x]) => x !== k));
          if (!Object.keys(n.st).length) delete n.st;
        }
      }
    return { capsule: c, grids: [...grids].filter((g) => /\s|repeat/.test(c.styles[g]["grid-template-columns"] || "")) };
  }
  // ---------- the page it goes to ----------
  const toHex = (v) => {
    const c = rgb(v);
    return c && c[3] === 1 ? `#${c.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}` : v;
  };
  const clear = (v) => !v || v === "transparent" || rgb(v)?.[3] === 0;
  /** Any CSS color, also oklch and the like, as rgb. */
  const plainColor = (() => {
    let g;
    return (v) => {
      if (clear(v) || rgb(v)) return v;
      g ||= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
      g.clearRect(0, 0, 1, 1);
      g.fillStyle = v;
      g.fillRect(0, 0, 1, 1);
      const [r, gg, b, a] = g.getImageData(0, 0, 1, 1).data;
      return `rgba(${r}, ${gg}, ${b}, ${+(a / 255).toFixed(3)})`;
    };
  })();
  function lookOf(el) {
    const css = (n) => getComputedStyle(n);
    const behind = (n) => {
      for (let p = n; p; p = p.parentElement) {
        const v = plainColor(css(p).backgroundColor);
        if (!clear(v)) return toHex(v);
      }
      return "#ffffff";
    };
    const background = behind(el);
    const all = [...el.querySelectorAll("*")].slice(0, 400);
    const surface = all.map((n) => plainColor(css(n).backgroundColor)).filter((v) => !clear(v)).map(toHex).find((v) => v !== background && vivid(rgb(v) || [0, 0, 0]) < 0.2);
    const head = el.querySelector("h1,h2,h3,h4,h5,h6") || document.querySelector("h1,h2,h3");
    const text = toHex(plainColor(css(head || el).color));
    const muted = [...el.querySelectorAll("p,span,li")].map((n) => toHex(plainColor(css(n).color))).find((v) => v !== text);
    const lined = all.find((n) => parseFloat(css(n).borderTopWidth) > 0);
    // The accent is what the page's own buttons and links are made of.
    const links = [...el.querySelectorAll("a,button"), ...document.querySelectorAll("a,button,[role=button]")].slice(0, 300);
    const accent = ["backgroundColor", "color"].flatMap((k) => links.map((n) => css(n)[k])).filter((v) => v !== "rgb(0, 0, 238)").map(plainColor).filter((v) => !clear(v)).map(toHex).find((v) => vivid(rgb(v) || [0, 0, 0]) > 0.3);
    // What is behind the block, not its own color: once the design is built, the block has the design's.
    return { page: behind(el.parentElement || el), background, surface: surface || background, text, muted: muted || text, border: lined ? toHex(plainColor(css(lined).borderTopColor)) : muted || text, accent: accent || "", body: css(el).fontFamily, heading: css(head || el).fontFamily };
  }

  /** The finished design for a block: { capsule, css, html, left, samples, cards }. */
  function make(source, mine, look, options) {
    const o = { ...DEFAULTS, ...options };
    const F = globalThis.KZFormat;
    const filled = o.content === "mine" ? fill(source, mine, { pictures: o.pictures === "mine" }) : { capsule: source, left: [], samples: 0, cards: { theirs: outline(treeKit(source)).items.length, mine: mine.items.length } };
    const { capsule, grids } = fit(restyle(filled.capsule, o, look));
    // Their design stood on another background than your page has: it comes along, with room around it.
    const under = toHex(capsule.selection.background || ""), root = capsule.styles[capsule.tree.s] || {};
    // A see-through background of its own still needs what was behind it.
    const tokens = Object.fromEntries(Object.entries(capsule.tokens.colors).map(([k, v]) => [`var(--${k.replace(/^-+/, "")})`, v]));
    const own = Object.entries(root).some(([k, v]) => /^background(-color|-image)?$/.test(k) && !(rgb(tokens[v] || v)?.[3] < 1));
    if (under && look.page && under !== look.page && !own) {
      const st = { background: under, padding: "24px" };
      capsule.tree = capsule.tree.s ? { tag: "div", st, children: [capsule.tree] } : { ...capsule.tree, st: { ...capsule.tree.st, ...st } };
    }
    if (grids.length) capsule.stack = grids; // on a phone these grids become one column
    // Styles of parts of theirs that are gone only cost tokens.
    const used = new Set();
    (function walk(n) {
      if (n.s) used.add(n.s);
      for (const k of n.children || []) if (typeof k !== "string") walk(k);
    })(capsule.tree);
    capsule.styles = Object.fromEntries(Object.entries(capsule.styles).filter(([k]) => used.has(k)));
    return { ...filled, capsule, html: F.toHtml(capsule, true) };
  }

  // ---------- shown in place of the block ----------
  /** Puts the design where the block is. Returns { host, root, update, original, remove }. */
  function show(el, made) {
    const css = getComputedStyle(el);
    const host = document.createElement("div");
    host.setAttribute("data-kz-preview", "");
    const place = ["grid-column-start", "grid-column-end", "grid-row-start", "grid-row-end", "order", "flex-grow", "flex-shrink", "align-self", "justify-self", "margin-top", "margin-bottom", "margin-left", "margin-right"].map((k) => `${k}:${css.getPropertyValue(k)}`);
    host.style.cssText = `all:initial;display:block;position:relative;z-index:0;box-sizing:border-box;container-type:inline-size;width:100%;max-width:${el.getBoundingClientRect().width}px;${place.join(";")}`;
    const root = host.attachShadow({ mode: "open" });
    const before = [el.style.getPropertyValue("display"), el.style.getPropertyPriority("display")];
    const fonts = document.createElement("style");
    fonts.setAttribute("data-kz-preview", "");
    const update = ({ capsule: c, html }) => {
      const F = globalThis.KZFormat;
      const first = ".uk-made";
      // Fonts only load from the document, not from inside the preview.
      const wanted = [...(c.fontLinks || []).map((l) => `@import url(${JSON.stringify(l)});`), ...(c.fontFaces || [])].join("\n");
      if (fonts.textContent !== wanted) fonts.textContent = wanted;
      const rules = [
        c.boxSizing === "border-box" ? "*,::before,::after{box-sizing:border-box}" : "",
        ".sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}",
        F.tokensCss(c).replace(":root", ":host"),
        c.baseTransition ? `${first} *{transition:${c.baseTransition}}` : "",
        // The preview answers to the width of its place, not of the window.
        F.toCss(c).replace("@media (max-width: 640px)", "@container (max-width: 640px)"),
        F.motionCss(c),
      ];
      root.innerHTML = `<style>${rules.filter(Boolean).join("\n").replace(/<\/style/gi, "")}</style><div class="uk-made">${html}</div>`;
    };
    update(made);
    const original = (on) => {
      host.style.display = on ? "none" : "block";
      if (on) before[0] ? el.style.setProperty("display", ...before) : el.style.removeProperty("display");
      else el.style.setProperty("display", "none", "important");
    };
    (document.head || document.documentElement).append(fonts);
    el.after(host);
    original(false);
    return {
      host,
      root,
      update,
      original,
      remove() {
        original(true);
        host.remove();
        fonts.remove();
      },
    };
  }

  // ---------- words that are longer than their place ----------
  /** Makes your words a little smaller where they stick out of the design's place for them, on the page and in the
      capture. Returns { smaller, long }: how many got smaller, and the ones that need fewer words. */
  function settle(root, made, mine) {
    const words = new Set([...mine.intro, ...mine.items.flat()].map((l) => l.text).filter(Boolean));
    const top = root.querySelector(".uk-made");
    const out = { smaller: 0, long: [] };
    if (!top) return out;
    const nodes = new Map();
    (function walk(n) {
      const own = (n.children || []).filter((k) => typeof k === "string").join("").trim();
      if (words.has(own)) nodes.set(own, [...(nodes.get(own) || []), n]);
      for (const k of n.children || []) if (typeof k !== "string") walk(k);
    })(made.capsule.tree);
    // The place: the nearest box around the words that can be seen, or that cuts off what is outside it.
    const placeOf = (el) => {
      for (let n = el; n && n !== top; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.display !== "inline" && (/hidden|clip/.test(cs.overflow) || !/^(transparent|rgba\(.*, 0\))$/.test(cs.backgroundColor) || cs.backgroundImage !== "none" || parseFloat(cs.borderTopWidth))) return n;
      }
      return top;
    };
    const range = document.createRange();
    const over = (el, place) => {
      range.selectNodeContents(el);
      const [a, b] = [range.getBoundingClientRect(), place.getBoundingClientRect()];
      return a.width > 0 && Math.max(a.right - b.right, b.left - a.left, a.bottom - b.bottom, b.top - a.top) > 1.5;
    };
    const seen = new Map();
    for (const el of top.querySelectorAll("*")) {
      const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join("").trim();
      if (!words.has(text)) continue;
      const i = seen.get(text) || 0;
      seen.set(text, i + 1);
      const place = placeOf(el);
      if (!over(el, place)) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      const before = el.style.fontSize;
      const fits = [0.9, 0.8, 0.7].map((k) => Math.round(size * k)).find((px) => px >= 11 && (el.style.setProperty("font-size", `${px}px`), !over(el, place)));
      if (!fits) {
        el.style.fontSize = before;
        out.long.push(text);
        continue;
      }
      out.smaller++;
      const n = nodes.get(text)?.[i];
      if (n) n.st = { ...(n.st || {}), "font-size": `${fits}px` };
    }
    out.long = [...new Set(out.long)];
    if (out.smaller) made.html = globalThis.KZFormat.toHtml(made.capsule, true);
    return out;
  }

  // ---------- what your AI gets ----------
  const said = (o, what) => {
    const out = [];
    if (o.content !== "mine") out.push("The words are still the original's: use them only as samples and put mine in.");
    if (o.colors === "mine") out.push("Colors: mine, already in the tokens below. Use my theme's names for them where they exist.");
    if (o.accent) out.push(`Accent color: ${o.accent}.`);
    if (o.fonts === "mine") out.push("Fonts: mine. Load nothing new.");
    if (o.radius !== 1) out.push(`Corners: ${o.radius}× the original, already in the values.`);
    if (o.space !== 1) out.push(`Padding and gaps: ${o.space}× the original, already in the values.`);
    if (!o.motion) out.push("No motion: leave animations and transitions out.");
    else if (o.speed !== 1) out.push(`Motion speed: ${o.speed}×, already in the values.`);
    if (what.samples) out.push(`${what.samples} picture${what.samples > 1 ? "s are" : " is"} still the original site's. Keep the place and size, and use my own or a plain placeholder.`);
    if (what.long?.length) out.push(`These are longer than their place in the design. Give them more room, or ask me for shorter words. Don't cut them off:\n${what.long.map((t) => `  - “${t}”`).join("\n")}`);
    if (what.left.length) out.push(`These had no place in the design. Add them where they fit:\n${what.left.map((l) => `  - ${l.role}: ${l.text || l.src}`).join("\n")}`);
    return out;
  };
  const whereLines = (t) =>
    [
      t.file ? `File: \`${t.file}${t.line ? `:${t.line}` : ""}\`` : "",
      t.component ? `Component: \`<${t.component}>\`${t.usedIn ? `, used in \`${t.usedIn}\`` : ""}` : "",
      `Page: ${t.url}`,
      `Element: \`${t.selector}\` (${t.w}×${t.h}px)`,
      t.starts ? `Starts with: “${t.starts}”` : "",
      t.stack ? `Built with: ${t.stack}` : "",
    ].filter(Boolean);

  function prompt(source, made, target, options, note = "") {
    const o = { ...DEFAULTS, ...options };
    const F = globalThis.KZFormat;
    const more = said(o, made);
    return [
      "# Put this design on my block",
      F.list([...whereLines(target), `Design from: ${source.source.url}`]),
      note.trim() ? `## My instructions\nThese come first.\n\n${note.trim()}` : "",
      `## What to do\n${[
        `Open ${target.file ? "that file" : "the file that renders this block (search for its first words)"}. Change only this block.`,
        "Replace its markup and styling with the design below. My own words, links and pictures are already in it.",
        "Keep what the block does: data, props, state, handlers, ids and tests. If it draws from a list or props, keep drawing from them. Don't paste the words in.",
        `Write it the way my project does${target.stack ? ` (${target.stack})` : ""}. The class names here are only for reading.`,
        "Use the exact values. 57px stays 57px. Widths are shares of the block, so let it fill its place.",
        "On a phone, stack the columns.",
        ...(o.motion && F.hasMotion(made.capsule) ? ["Build the motion with the same trigger, time and curve, and respect `prefers-reduced-motion`."] : []),
      ].map((x, i) => `${i + 1}. ${x}`).join("\n")}${more.length ? `\n\n${F.list(more)}` : ""}`,
      F.compact(made.capsule),
      "When it is done, I'll pick the block again and choose Check. It compares it with this design.",
    ].filter(Boolean).join("\n\n");
  }
  function json(source, made, target, options) {
    const F = globalThis.KZFormat;
    const c = made.capsule;
    return JSON.stringify({ task: "Put this design on my block. Keep its data and behavior.", target, from: source.source.url, options: { ...DEFAULTS, ...options }, left: made.left, sample_pictures: made.samples, tokens: F.flatTokens(c), html: F.shortHtml(c), css: F.shortCss(c), motion: F.motionData(c) });
  }

  // ---------- did it work? ----------
  /** How much of picture b looks like picture a, in percent: every pixel, and only the edges of text, lines and pictures. */
  async function score(a, b) {
    const load = async (u) => createImageBitmap(await (await fetch(u)).blob());
    const [p, q] = await Promise.all([load(a), load(b)]);
    const w = p.width, h = Math.max(p.height, q.height);
    const read = (img) => {
      const g = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, w, h).data;
    };
    const [x, y] = [read(p), read(q)];
    let near = 0, edges = 0, right = 0;
    for (let i = 0; i < x.length; i += 4) {
      const ok = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]), Math.abs(x[i + 3] - y[i + 3])) <= 24;
      if (ok) near++;
      if (i % (w * 4) && (Math.abs(x[i + 1] - x[i - 3]) > 24 || Math.abs(y[i + 1] - y[i - 3]) > 24)) edges++, ok && right++;
    }
    const share = (n, of) => Math.floor((n / Math.max(1, of)) * 1000) / 10;
    return { near: share(near, w * h), detail: edges ? share(right, edges) : 100, width: [p.width, q.width], height: [p.height, q.height] };
  }

  globalThis.KZApply = { DEFAULTS, outline, treeKit, readBlock, listOf, contentOf, fill, restyle, fit, make, show, settle, lookOf, accentOf, prompt, json, score };
})();
