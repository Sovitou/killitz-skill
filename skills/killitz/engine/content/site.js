// Whole-site scan, the part without a page: which links to visit, which parts repeat across pages, and the kit's files.
(() => {
  if (window.KZSite) return;

  const FILES = /\.(?:pdf|zip|gz|dmg|exe|pkg|png|jpe?g|gif|webp|avif|svg|ico|mp[34]|webm|mov|css|js|mjs|json|xml|txt|csv|md|rss|atom|woff2?|ttf|otf|docx?|xlsx?|pptx?)$/i;
  // Opening these could sign the user out or change something.
  const ACTIONS = /(?:^|[/_-])(?:log-?out|sign-?out|logoff|delete|remove|unsubscribe|deactivate|add-to-cart|checkout)(?:[/_-]|$)/i;
  const bare = (host) => host.replace(/^www\./, "");
  const TWO_PART_TLD = /\.(?:co|com|org|net|gov|edu|ac)\.[a-z]{2}$/i;
  /** Registrable domain for subdomain matching (e.g. docs.dodopayments.com → dodopayments.com). */
  function rootDomain(host) {
    const h = bare(String(host || "").toLowerCase());
    if (!h || h === "localhost" || /^[\d.]+$/.test(h) || h.includes(":")) return h;
    const parts = h.split(".");
    if (parts.length <= 2) return h;
    return TWO_PART_TLD.test(h) && parts.length >= 3 ? parts.slice(-3).join(".") : parts.slice(-2).join(".");
  }

  /** Scan depth presets: Overview (fast top-level map), Detail (sections + key sub-routes), Deep dive (every sub-route). */
  const SCAN_MODES = {
    overview: {
      id: "overview",
      label: "Overview",
      desc: "Main menu and top-level pages (fast snapshot).",
      maxDepth: 1,
      maxPerFolder: 2,
      defaultPages: 15,
      views: false,
    },
    detail: {
      id: "detail",
      label: "Detail",
      desc: "Main pages plus key sub-routes in each section.",
      maxDepth: 2,
      maxPerFolder: 6,
      defaultPages: 40,
      views: false,
    },
    deep: {
      id: "deep",
      label: "Deep dive",
      desc: "Every reachable sub-route and nested page across the site.",
      maxDepth: Infinity,
      maxPerFolder: Infinity,
      defaultPages: 200,
      views: true,
    },
  };

  /** The address to visit for a link, or null when it leaves the site, is a file, or could change something. */
  function pageUrl(href, base, opts = {}) {
    let u;
    const b = new URL(base);
    try {
      u = new URL(href, b);
    } catch {
      return null;
    }
    if (!/^https?:$/.test(u.protocol) || u.port !== b.port) return null;
    const sameHost = bare(u.hostname) === bare(b.hostname);
    if (!sameHost) {
      if (!opts.subdomains) return null;
      const root = rootDomain(b.hostname);
      if (!root || !root.includes(".") || rootDomain(u.hostname) !== root) return null;
    }
    if (FILES.test(u.pathname) || ACTIONS.test(u.pathname)) return null;
    const path = u.pathname.replace(/\/index\.html?$/i, "/").replace(/(.)\/+$/, "$1");
    if (opts.pathPrefix) {
      const pre = opts.pathPrefix.replace(/\/+$/, "");
      if (pre && path !== pre && !path.startsWith(`${pre}/`)) return null;
    }
    return (sameHost ? b.origin : u.origin) + path;
  }

  /** Sitemap addresses listed in robots.txt. */
  function readRobots(text, base) {
    const out = [];
    for (const m of String(text || "").matchAll(/^\s*sitemap:\s*(\S+)/gim)) {
      try {
        const u = new URL(m[1].trim(), base);
        if (/^https?:$/.test(u.protocol)) out.push(u.href);
      } catch {}
    }
    return [...new Set(out)];
  }

  /** Addresses in a sitemap; `maps` are the further sitemaps a sitemap index points to. */
  function readSitemap(xml) {
    const locs = [...String(xml).matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
    return /<sitemapindex/i.test(xml) ? { pages: [], maps: locs } : { pages: locs, maps: [] };
  }

  /** Discovers all sitemap URLs for an origin (robots.txt + /sitemap.xml + /sitemap-index.xml, walking indexes). */
  async function discoverSitemaps(origin, fetchText, { limit = 24 } = {}) {
    const queue = [];
    const seenMaps = new Set();
    const pages = [];
    const enqueue = (u) => {
      if (u && !seenMaps.has(u)) {
        seenMaps.add(u);
        queue.push(u);
      }
    };
    const robots = await Promise.resolve(fetchText(`${origin}/robots.txt`)).catch(() => "");
    for (const u of readRobots(robots, origin)) enqueue(u);
    enqueue(`${origin}/sitemap.xml`);
    enqueue(`${origin}/sitemap-index.xml`);
    for (let i = 0; i < queue.length && i < limit; i++) {
      const xml = await Promise.resolve(fetchText(queue[i])).catch(() => "");
      if (!xml || !/<(?:urlset|sitemapindex)\b/i.test(xml)) continue;
      const found = readSitemap(xml);
      pages.push(...found.pages);
      for (const m of found.maps) enqueue(m);
    }
    return { pages: [...new Set(pages)], sitemaps: queue.slice(0, limit) };
  }

  /** The queue of pages: the main menu, then pages other pages link to, then the rest of the sitemap. Among equals it
   *  takes the least visited section and the shortest address first, so a limit isn't used up by one long blog.
   *  Supports depth modes (overview / detail / deep), optional sibling subdomains, and optional path-prefix scoping. */
  function crawler(start, options = {}) {
    const preset = options.mode && SCAN_MODES[options.mode] ? SCAN_MODES[options.mode] : null;
    let cfg = {
      mode: preset?.id || options.mode || null,
      maxDepth: options.maxDepth ?? preset?.maxDepth ?? Infinity,
      maxPerFolder: options.maxPerFolder ?? preset?.maxPerFolder ?? Infinity,
      subdomains: !!options.subdomains,
      pathPrefix: options.pathPrefix || "",
    };
    const startHost = bare(new URL(start).hostname);
    const startRoot = rootDomain(startHost);
    const known = new Map(); // url → rank: 0 main menu, 1 linked, 2 only in the sitemap
    const visited = new Set();
    const siblings = new Set(); // other subdomains on the same root domain seen in links
    const folder = (url) => {
      const u = new URL(url);
      const host = bare(u.hostname);
      const segs = u.pathname.split("/").filter(Boolean);
      const dir = segs.length > 1 ? `/${segs[0]}` : "/";
      return host === startHost ? dir : `${host}${dir}`;
    };
    const sectionOf = (url) => {
      const u = new URL(url);
      const host = bare(u.hostname);
      const segs = u.pathname.split("/").filter(Boolean);
      const top = segs.length ? `/${segs[0]}` : "/";
      return host === startHost ? top : `${host}${top}`;
    };
    const taken = new Map();
    const depth = (url) => new URL(url).pathname.split("/").filter(Boolean).length;
    const baseUrl = pageUrl(start, start, { subdomains: true });

    const recordSibling = (href) => {
      try {
        const u = new URL(href, start);
        if (!/^https?:$/.test(u.protocol)) return;
        const h = bare(u.hostname);
        if (h !== startHost && startRoot.includes(".") && rootDomain(h) === startRoot) siblings.add(u.hostname);
      } catch {}
    };

    const add = (hrefs, rank = 1) => {
      for (const h of hrefs) {
        recordSibling(h);
        const u = pageUrl(h, start, { subdomains: cfg.subdomains, pathPrefix: cfg.pathPrefix });
        if (u && !(known.get(u) <= rank)) known.set(u, rank);
      }
    };
    add([start], 0);

    const eligible = (u, c = cfg, takenMap = taken) => {
      if (u === baseUrl) return true;
      const rank = known.get(u);
      if (rank === 0 && c.maxDepth >= 1) return depth(u) <= Math.max(c.maxDepth, 1);
      if (depth(u) > c.maxDepth) return false;
      if (Number.isFinite(c.maxPerFolder) && (takenMap.get(folder(u)) || 0) >= c.maxPerFolder) return false;
      return true;
    };

    return {
      add,
      /** Update depth/limits in place (e.g. continuing from Overview to Detail or Deep dive). */
      reconfigure(next = {}) {
        const p = next.mode && SCAN_MODES[next.mode] ? SCAN_MODES[next.mode] : null;
        cfg = {
          mode: p?.id ?? next.mode ?? cfg.mode,
          maxDepth: next.maxDepth ?? p?.maxDepth ?? cfg.maxDepth,
          maxPerFolder: next.maxPerFolder ?? p?.maxPerFolder ?? cfg.maxPerFolder,
          subdomains: next.subdomains ?? cfg.subdomains,
          pathPrefix: next.pathPrefix ?? cfg.pathPrefix,
        };
      },
      /** Marks a page as done; false when it was done already (a redirect to a page we have). */
      visit(url) {
        const u = pageUrl(url, start, { subdomains: cfg.subdomains, pathPrefix: cfg.pathPrefix });
        if (!u || visited.has(u)) return false;
        visited.add(u);
        if (!known.has(u)) known.set(u, 1);
        return true;
      },
      next() {
        const open = [...known.keys()].filter((u) => !visited.has(u) && eligible(u));
        if (!open.length) return null;
        const score = (u) => (known.get(u) ? [known.get(u), taken.get(folder(u)) || 0, depth(u)] : [0]);
        const before = (a, b) => { const i = a.findIndex((v, k) => v !== b[k]); return i >= 0 && a[i] < b[i]; };
        const best = open.reduce((a, b) => (before(score(b), score(a)) ? b : a));
        taken.set(folder(best), (taken.get(folder(best)) || 0) + 1);
        return best;
      },
      left: () => [...known.keys()].filter((u) => !visited.has(u)),
      remainingEligible: () => [...known.keys()].filter((u) => !visited.has(u) && eligible(u)).length,
      size: () => known.size,
      subdomains: () => [...siblings],
      /** Summarizes discovered routes by top-level section and estimates counts for each depth mode. */
      summary() {
        const bySection = new Map();
        for (const u of known.keys()) {
          const s = sectionOf(u);
          bySection.set(s, (bySection.get(s) || 0) + 1);
        }
        const sections = [...bySection.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
        const countFor = (modeId) => {
          const p = SCAN_MODES[modeId];
          const simTaken = new Map();
          let n = 0;
          const ordered = [...known.keys()].sort((a, b) => (known.get(a) - known.get(b)) || (depth(a) - depth(b)));
          for (const u of ordered) {
            if (!eligible(u, p, simTaken)) continue;
            simTaken.set(folder(u), (simTaken.get(folder(u)) || 0) + 1);
            n++;
          }
          return n;
        };
        return {
          total: known.size,
          sections,
          subdomains: [...siblings],
          counts: { overview: countFor("overview"), detail: countFor("detail"), deep: countFor("deep") },
        };
      },
    };
  }

  const textOf = (n) => (typeof n === "string" ? n : (n.children || []).map(textOf).join(" ")).replace(/\s+/g, " ").trim();
  /** Two parts are the same component when their tag, words and size match. The active link may still differ. */
  function fingerprint(capsule) {
    const { w, h } = capsule.selection.box;
    const text = textOf(capsule.tree);
    return [capsule.view ? capsule.view.path.join(">") : "", capsule.tree.tag, w, Math.round(h / 4), text || window.KZFormat.toHtml(capsule)].join("|");
  }

  function createSite(startUrl, title) {
    return { url: startUrl, title, pages: [], parts: [], errors: [], left: [], byPrint: new Map() };
  }

  /** page: { url, title, viewport, height, background, parts: [{ capsule, screenshot, place }] } */
  function addPage(site, page) {
    const u = new URL(page.url);
    const rootHost = bare(new URL(site.url).hostname);
    const pageHost = bare(u.hostname);
    const sub = pageHost !== rootHost ? pageHost.replace(new RegExp(`\\.${rootDomain(rootHost).replace(/\./g, "\\.")}$`), "") : "";
    const path = sub ? `${pageHost}${u.pathname}` : u.pathname;
    const raw = (sub ? `${sub}-${u.pathname.replace(/^\/|\/$/g, "") || "home"}` : u.pathname.replace(/^\/|\/$/g, ""))
      .replace(/[^\w-]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase()
      .slice(0, 60) || "home";
    let slug = raw;
    for (let n = 2; site.pages.some((p) => p.slug === slug); n++) slug = `${base}-${n}`;
    const entry = { ...page, path, slug, parts: [] };
    for (const { capsule, screenshot, place } of page.parts) {
      const print = fingerprint(capsule);
      let part = site.byPrint.get(print);
      if (!part) {
        part = { capsule, screenshot, pages: new Set() };
        site.byPrint.set(print, part);
        site.parts.push(part);
      }
      part.pages.add(slug);
      entry.parts.push({ part, place });
    }
    site.pages.push(entry);
    return entry;
  }

  /** Names every part: shared-1 for one that is on several pages, home-2 for one that isn't. */
  function nameParts(site) {
    let shared = 0;
    for (const part of site.parts) if (part.pages.size > 1) part.id = `shared-${++shared}`;
    for (const page of site.pages) page.parts.forEach(({ part }, i) => part.pages.size === 1 && (part.id = `${page.slug}-${i + 1}`));
    return site.parts.filter((p) => p.pages.size > 1);
  }

  const tokensOf = (site) => site.parts.reduce((n, p) => n + p.capsule.stats.tokenEstimate, 0);
  const ext = (dataUrl) => (/^data:image\/jpeg/.test(dataUrl) ? "jpg" : "png");
  const shotName = (part) => `${part.pages.size > 1 ? "shared" : `pages/${[...part.pages][0]}`}/${part.id}.${ext(part.screenshot)}`;

  /** A page as plain HTML and CSS with no AI: every part placed where it was, at the width it was captured. */
  function pageReference(page) {
    // What is behind a tab has no place of its own: it would cover the page.
    page = { ...page, parts: page.parts.filter(({ part }) => !part.capsule.view) };
    if (!page.parts.length) return "";
    const code = window.KZFormat.buildCode(page.parts.map(({ part }) => ({ capsule: part.capsule })));
    const at = code.search(/<!-- [^\n]* · \d+×\d+ -->/);
    const bodies = code.slice(at).split(/(?=^<!-- [^\n]* · \d+×\d+ -->$)/m);
    const px = (n) => `${Math.round(n * 100) / 100}px`;
    const placed = bodies.map((b, i) => {
      const p = page.parts[i]?.place;
      return p ? `<div class="uk-part" style="left:${px(p.x)};top:${px(p.y)};width:${px(p.w)};height:${px(p.h)}${p.over ? ";z-index:1" : ""}">\n${b.trim()}\n</div>` : b;
    });
    const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    return `<!doctype html>
<html lang="${attr(page.lang || "en")}">
<head>
<meta charset="utf-8">
<title>${attr(page.title)}</title>
<meta name="viewport" content="width=${page.viewport.w}">
${code.slice(0, at).trim()}
<style>body{margin:0;position:relative;width:${page.viewport.w}px;height:${Math.round(page.height)}px;background:${page.background}}.uk-part{position:absolute}.uk-part>:not(style){margin:0!important}</style>
</head>
<body>
${placed.join("\n")}
</body>
</html>
`;
  }

  /** The whole page as one prompt that stands on its own, for a chat. */
  const pagePrompt = (page, options) =>
    window.KZFormat.buildMultiPrompt(page.parts.map(({ part }) => ({ capsule: part.capsule, note: "" })), { ...options, scan: true });

  const FRAMEWORK = { "next-tailwind": "Next.js (App Router, TypeScript) with Tailwind CSS v4", "react-tailwind": "React and TypeScript with Tailwind CSS v4 and a router", "html-tailwind": "plain HTML files with Tailwind CSS v4", html: "plain HTML and CSS files, without a framework" };

  const title = (t) => String(t || "").replace(/[\s\u200b]+/g, " ").trim();
  /** The parts in the order they are numbered: the shared ones first, then page by page. */
  function ordered(site) {
    const shared = nameParts(site);
    return { shared, parts: [...shared, ...site.parts.filter((p) => p.pages.size === 1)] };
  }
  const facts = (site, more = []) =>
    window.KZFormat.list([
      `Captured from: ${site.url}${site.title ? ` (“${title(site.title)}”)` : ""}`,
      ...(site.mode && SCAN_MODES[site.mode] ? [`Scan depth: ${SCAN_MODES[site.mode].label} (${SCAN_MODES[site.mode].desc.replace(/\.$/, "")})`] : []),
      `Pages: ${site.pages.length}`,
      `Parts: ${site.parts.length}${more.length ? `, ${more.join(", ")}` : ""}`,
      `Window: ${site.pages[0].viewport.w}px wide`,
    ]);
  const changes = (text) => (text ? `## Instructions from the user\nThese come first, also where they differ from the original.\n\n${text}` : "");
  const task = (site, { target, anonymize }, steps, check) => {
    const F = window.KZFormat;
    return [
      "## Task\nRebuild this website as an exact copy, not a redesign. The HTML and CSS were read from the live pages, so every value you need is here.",
      `Build it with ${FRAMEWORK[target] || FRAMEWORK["next-tailwind"]}.`,
      `### Steps\n${steps.filter(Boolean).map((s, i) => `${i + 1}. ${s}`).join("\n")}`,
      `### Match it exactly\n${F.list(anonymize ? [...F.MATCH, F.ANONYMIZE] : F.MATCH)}`,
      `### Check every page\n${F.list(check)}`,
    ].join("\n\n");
  };
  const NARROW = (w) => `The capture only has the ${w}px layout. On a phone, keep the same content and stack it sensibly, with nothing cut off.`;
  const missing = (site) => [
    site.errors.length ? `## Pages that couldn't be captured\n${site.errors.map((e) => `- ${e.url}: ${e.error}`).join("\n")}` : "",
    site.left.length ? `## Pages found but not captured\nLink to these, but don't invent their content.\n\n${site.left.slice(0, 200).map((u) => `- ${u}`).join("\n")}${site.left.length > 200 ? `\n- and ${site.left.length - 200} more` : ""}` : "",
  ];
  const RIGHTS = "## Rights\nLogos, photos, artwork, text and fonts belong to their owners. Replace whatever the user has no right to use before publishing.";
  const join = (blocks) => `${blocks.filter(Boolean).join("\n\n")}\n`;
  const sizeCheck = (w) => `Size: at ${w}px wide, every part has the width and height in its heading.`;

  function sitePrompt(site, { target = "next-tailwind", anonymize = false, instructions = "", compare = "" } = {}) {
    const { cell, partName } = window.KZFormat;
    const { shared, parts } = ordered(site);
    const { w } = site.pages[0].viewport;
    return join([
      "# Rebuild this website",
      facts(site),
      "This folder has everything you need. Read this file first, then work through the pages one at a time.",
      changes(instructions),
      task(site, { target, anonymize }, [
        "Set up the project. Put `assets/` in its public folder.",
        "Read `styles.md`. Set up its design tokens and fonts once, for the whole site. `assets/fonts.css` loads the site's own font files, if there are any.",
        shared.length && "Build the shared parts from `shared/shared.md` once, as components. A page's active link can differ, so check it in that page's `reference.html`.",
        "Build each page from its `page.md`, with its parts in the order given. Parts named “Tab” show only when their tab is chosen.",
        `${compare || `Open your page and its \`reference.html\` at ${w}px wide. Take a screenshot of both and compare them part by part, also with the pictures in the folder.`} Fix every difference, then compare again. Go to the next page when you can't find any more.`,
        "Link the pages together with the paths below.",
        NARROW(w),
      ], [sizeCheck(w), "Text: same font, size, weight, line height and letter spacing, and lines break in the same place.", "Content: no element, word or image is missing.", "States: hover, focus and motion work as listed."]),
      `## Pages\n| Path | Title | Folder | Parts, in order |\n|---|---|---|---|\n${site.pages.map((p) => `| ${p.path} | ${cell(title(p.title))} | pages/${p.slug}/ | ${p.parts.map(({ part }) => parts.indexOf(part) + 1).join(", ")} |`).join("\n")}`,
      `## Parts\n| Part | What it is | Size | Described in | Picture |\n|---|---|---|---|---|\n${parts.map((p, i) => `| ${i + 1} | ${cell(partName(p.capsule))} | ${p.capsule.selection.box.w}×${p.capsule.selection.box.h}px | ${p.pages.size > 1 ? "shared/shared.md" : `pages/${[...p.pages][0]}/page.md`} | ${shotName(p)} |`).join("\n")}`,
      `## What is in the folder\n${window.KZFormat.list([
        "`styles.md`: colors, fonts, shared styles and icons for every page, and how to read the code.",
        ...(shared.length ? ["`shared/shared.md`: the parts that are on more than one page."] : []),
        "`pages/<name>/page.md`: the HTML, CSS, images and motion of the parts only that page has.",
        "`pages/<name>/reference.html`: the captured page as plain HTML and CSS, to compare with. Don't ship it: its positions and width are fixed.",
        "`assets/`: images, media and fonts, in one folder per part. `assets/README.md` lists where each came from.",
      ])}`,
      ...missing(site),
      RIGHTS,
    ]);
  }

  /** The whole site in one Markdown text, for a chat or a file: what to build, the shared parts, then every page. */
  function siteMarkdown(site, options = {}) {
    const { target = "next-tailwind", anonymize = false, instructions = "" } = options;
    const { cell, describe, partName, checks } = window.KZFormat;
    const { shared, parts } = ordered(site);
    const { w } = site.pages[0].viewport;
    const text = describe(parts.map((p) => ({ capsule: p.capsule })), "###");
    const number = (part) => parts.indexOf(part) + 1;
    const body = (list) => list.map((p) => text.parts[number(p) - 1]).join("\n\n");
    return join([
      "# Rebuild this website",
      facts(site, shared.length ? [`${shared.length} of them shared by several pages`] : []),
      changes(instructions),
      task(site, { target, anonymize }, [
        "Set up the design tokens and fonts once, for the whole site.",
        shared.length && "Build the shared parts once, as components.",
        "Build one page at a time, with its parts in the order given. Parts named “Tab” show only when their tab is chosen. If you run out of room, stop after a finished page and say which page is next.",
        "Link the pages together with the paths below.",
        NARROW(w),
      ], checks(site.parts.map((p) => p.capsule), sizeCheck(w))),
      `## Pages\n| Path | Title | Parts, in order |\n|---|---|---|\n${site.pages.map((p) => `| ${p.path} | ${cell(title(p.title))} | ${p.parts.map(({ part }) => `${number(part)} ${cell(partName(part.capsule))}`).join(", ")} |`).join("\n")}`,
      ...text.shared,
      shared.length ? `## Shared parts\nBuild each one once. ${shared.length === 1 ? "It is" : "They are"} on several pages.\n\n${body(shared)}` : "",
      ...site.pages.map((page) => {
        const own = page.parts.map(({ part }) => part).filter((p) => p.pages.size === 1);
        const order = page.parts.map(({ part }) => `Part ${number(part)}${part.pages.size > 1 ? " (shared)" : ""}`).join(", ");
        return `## Page ${page.path}\n${window.KZFormat.list([...(page.title ? [`Title: ${title(page.title)}`] : []), `Address: ${page.url}`, `Page background: ${page.background}`, `Top to bottom: ${order}`])}\n\n${own.length ? body(own) : "Every part of this page is shared."}`;
      }),
      ...missing(site),
      RIGHTS,
    ]);
  }

  /** Every file of the kit except assets/: [{ name, text }] or [{ name, dataUrl }]. */
  function kitFiles(site, options = {}) {
    const { describe, partName } = window.KZFormat;
    const { shared, parts } = ordered(site);
    const file = (part) => shotName(part).split("/").pop();
    const text = describe(parts.map((p) => ({ capsule: p.capsule, facts: [`Picture: \`${file(p)}\``, `Assets: \`assets/${p.id}/\``] })));
    const number = (part) => parts.indexOf(part) + 1;
    const body = (list) => list.map((p) => text.parts[number(p) - 1]).join("\n\n");
    const files = [
      { name: "PROMPT.md", text: sitePrompt(site, options) }, // the user's instructions are here, once
      { name: "styles.md", text: join(["# Styles for the whole site", "Every page and shared part uses these names.", ...text.shared]) },
    ];
    if (shared.length) files.push({ name: "shared/shared.md", text: join(["# Shared parts", "On more than one page, so build each one once. Colors, fonts and how to read the code are in `../styles.md`.", body(shared)]) });
    for (const page of site.pages) {
      const own = page.parts.map(({ part }) => part).filter((p) => p.pages.size === 1);
      const order = page.parts.map(({ part }, i) => `${i + 1}. Part ${number(part)}, ${partName(part.capsule)}${part.pages.size > 1 ? ": in `../../shared/shared.md`" : ""}`).join("\n");
      files.push(
        { name: `pages/${page.slug}/page.md`, text: join([`# ${title(page.title) || page.path}`, window.KZFormat.list([`Path: \`${page.path}\``, `Captured from: ${page.url}`, `Page background: ${page.background}`, "Colors, fonts and how to read the code: `../../styles.md`"]), `## Top to bottom\n${order}`, own.length ? body(own) : "Every part of this page is shared."]) },
        { name: `pages/${page.slug}/reference.html`, text: pageReference(page) },
      );
    }
    for (const part of site.parts) files.push({ name: shotName(part), dataUrl: part.screenshot });
    return files;
  }

  const dataUrlBytes = (u) => {
    const b64 = u.slice(u.indexOf(",") + 1);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  const EXT_BY_TYPE = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif", "image/gif": "gif", "image/svg+xml": "svg", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "application/json": "json", "text/html": "html", "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "ttf", "font/otf": "otf" };

  // Downloads every file the parts use. Returns null when there are none.
  async function packAssets(parts, dirOf, { ask, from, progress = () => {} }) {
    const entries = [];
    parts.forEach((it, i) => {
      const dir = dirOf(i);
      const c = it.capsule;
      const stem = (f) => f.replace(/\.[a-z0-9]+$/i, "");
      const sheet = (m) => m.sheet && entries.push({ part: i + 1, dir, file: `${stem(m.file)}-frames.jpg`, kind: "key frames with their times", still: m.sheet });
      const text = (file, kind, words) => entries.push({ part: i + 1, dir, file, kind, bytes: new TextEncoder().encode(words) });
      for (const img of c.images || []) sheet(img);
      for (const m of c.media || []) {
        sheet(m);
        if (m.videoClip) {
          const clipBytes = globalThis.KZMedia?.files.get(m.videoClip);
          if (clipBytes) entries.push({ part: i + 1, dir, file: `${stem(m.file)}-clip.webm`, kind: "canvas looping video clip", bytes: clipBytes });
        }
        if (m.shaders?.programs?.length && !m.model) {
          text(`${stem(m.file)}-shaders.txt`, `${m.shaders.engine || "webgl"} shader code`, globalThis.KZFormat.shaderText(m));
        }
        if (!m.model) continue;
        const glb = globalThis.KZMedia?.modelBytes(m);
        if (glb) entries.push({ part: i + 1, dir, file: `${stem(m.file)}.glb`, kind: `3D model${m.model.tracks ? " with its movement" : ""}`, bytes: glb });
        text(`${stem(m.file)}.js`, "three.js code that shows the scene", globalThis.KZFormat.sceneCode(m));
        if (m.model.shaders?.length) text(`${stem(m.file)}-shaders.txt`, "custom shader code", globalThis.KZFormat.shaderText(m));
      }
      for (const img of c.images || []) entries.push({ part: i + 1, dir, file: img.file, kind: img.kind === "img" ? "image" : "background image", url: img.url, w: img.w, h: img.h, alt: img.alt });
      (it.frames || []).forEach((f, k) => entries.push({ part: i + 1, dir, file: `scroll-story-${String(k + 1).padStart(2, "0")}.jpg`, kind: `scroll story frame at ${c.chapters?.[k]?.at ?? "?"}%`, still: f }));
      for (const m of c.media || []) {
        (m.frames || []).forEach((f, k) => entries.push({ part: i + 1, dir, file: `${m.file.replace(/\.[a-z0-9]+$/i, "")}-frame-${k + 1}.jpg`, kind: "canvas animation frame", still: f }));
        entries.push({ part: i + 1, dir, file: m.file, kind: m.kind, url: m.url, w: m.w, h: m.h, svg: m.svg, still: m.still, bytes: m.data && globalThis.KZMedia?.files.get(m.data), poster: m.poster, flags: ["autoplay", "loop", "muted", "playsinline"].filter((k) => m[k]) });
        if (m.kind === "video" && m.poster) entries.push({ part: i + 1, dir, file: m.file.replace(/\.[a-z0-9]+$/i, "") + "-poster", kind: "video poster", url: m.poster, w: m.w, h: m.h });
      }
    });
    // Files the page loaded for 3D, textures and video (glb, ktx2, mp4…), when the server allows a download.
    const seenPage = new Set();
    for (const it of parts)
      for (const a of it.capsule.pageAssets || []) {
        if (seenPage.has(a.url)) continue;
        seenPage.add(a.url);
        const base = decodeURIComponent(a.url.split(/[?#]/)[0].split("/").pop() || a.kind).replace(/[^\w.-]+/g, "-").slice(0, 80);
        entries.push({ part: "all", dir: "page-assets/", file: base, kind: `page ${a.kind}`, url: a.url });
      }
    // Font files: every @font-face the parts use, plus a fonts.css that points at the local copies.
    const fontCss = [];
    const fontSeen = new Map();
    for (const it of parts)
      for (const face of it.capsule.fontFaces || []) {
        let css = face;
        for (const m of face.matchAll(/url\(["']?(https?:[^"')]+)["']?\)/g)) {
          const url = m[1];
          if (!fontSeen.has(url)) {
            const base = decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() || "font").replace(/[^\w.-]+/g, "-").slice(0, 60) || "font";
            let name = base;
            for (let k = 2; [...fontSeen.values()].includes(name); k++) name = base.replace(/(\.\w+)?$/, `-${k}$1`);
            fontSeen.set(url, name);
            entries.push({ part: "all", dir: "fonts/", file: name, kind: "font", url });
          }
          css = css.split(url).join(`fonts/${fontSeen.get(url)}`);
        }
        if (!fontCss.includes(css)) fontCss.push(css);
      }
    if (!entries.length) return null;
    const files = [];
    const fetched = new Map(); // the same picture is often in several parts
    const enc = new TextEncoder();
    // Six at a time: a big site has hundreds of files.
    const queue = [...new Set(entries.filter((e) => !e.svg && !e.still && !e.bytes && e.url && !e.url.startsWith("blob:")).map((e) => e.url))];
    const total = queue.length;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const url = queue.shift();
        fetched.set(url, await ask({ type: "kz:fetch-data-url", url, maxBytes: 40_000_000 }).catch((err) => ({ error: String(err?.message || err) })));
        progress(fetched.size, total);
      }
    }));
    for (const e of entries) {
      try {
        if (e.svg) e.data = enc.encode(e.svg.includes("xmlns") ? e.svg : e.svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'));
        else if (e.bytes) e.data = e.bytes;
        else if (e.still) e.data = dataUrlBytes(e.still);
        else if (e.url && !e.url.startsWith("blob:")) {
          const res = fetched.get(e.url);
          if (res?.dataUrl) {
            e.data = dataUrlBytes(res.dataUrl);
            const type = /^data:([^;,]+)/.exec(res.dataUrl)?.[1];
            const ext = EXT_BY_TYPE[type];
            if (ext && !/\.[a-z0-9]{2,5}$/i.test(e.file)) e.file += "." + ext;
          } else e.error = res?.error || "couldn't download";
        } else e.error = "no file (streamed or not exposed)";
      } catch (err) {
        e.error = String(err?.message || err);
      }
      if (e.data) files.push({ name: e.dir + e.file, data: e.data });
    }
    const manifest = entries.map(({ part, file, kind, url, w, h, alt, flags, error }) => ({ part, file, kind, url: url || null, width: w, height: h, alt: alt || undefined, video: flags?.length ? flags : undefined, downloaded: !error, error }));
    const readme = [
      `# Assets from ${from}`,
      "",
      "Captured with Killitz. The prompt and the HTML refer to these by file name (`data-asset`).",
      "Put them in your project's `public/assets/` folder, or replace any of them with your own file under the same name — keep the same size and aspect ratio.",
      "",
      "| Part | File | Kind | Size | Source |",
      "|---|---|---|---|---|",
      ...entries.map((e) => `| ${e.part} | ${e.dir}${e.file} | ${e.kind}${e.flags?.length ? ` (${e.flags.join(", ")})` : ""} | ${e.w ? `${e.w}×${e.h}` : "—"} | ${e.error ? `not downloaded: ${e.error}` : ""}${e.url ? ` ${e.url}` : ""} |`),
    ].join("\n");
    files.push({ name: "assets.json", data: enc.encode(JSON.stringify(manifest, null, 2)) }, { name: "README.md", data: enc.encode(readme) });
    if (fontCss.length) files.push({ name: "fonts.css", data: enc.encode(`/* The site's own fonts, pointing at the files in fonts/. Check each font's licence before you ship it. */\n${fontCss.join("\n")}\n`) });
    return { files, entries, fontCss };
  }

  /** The whole kit as [{ name, data }], with its images and fonts in assets/. */
  async function kit(site, options, packing) {
    const enc = new TextEncoder();
    const files = kitFiles(site, options).map((f) => ({ name: f.name, data: f.dataUrl ? dataUrlBytes(f.dataUrl) : enc.encode(f.text) }));
    const pack = await packAssets(site.parts, (i) => `${site.parts[i].id}/`, packing);
    if (!pack) return files;
    // reference.html uses the kit's own copies, so its fonts and pictures load from the folder, offline too.
    const local = new Map(pack.entries.filter((e) => e.data && /^https?:/.test(e.url || "")).map((e) => [e.url, `../../assets/${e.dir}${encodeURIComponent(e.file)}`]));
    const urls = [...local.keys()].sort((a, b) => b.length - a.length);
    for (const f of files) {
      if (!f.name.endsWith("/reference.html")) continue;
      let html = new TextDecoder().decode(f.data);
      for (const u of urls) for (const form of new Set([u, u.replace(/&/g, "&amp;")])) html = html.split(`"${form}"`).join(`"${local.get(u)}"`);
      f.data = enc.encode(html);
    }
    files.push(...pack.files.map((f) => ({ ...f, name: `assets/${f.name}` })));
    return files;
  }

  window.KZSite = { SCAN_MODES, rootDomain, dataUrlBytes, EXT_BY_TYPE, packAssets, kit, pageUrl, readRobots, readSitemap, discoverSitemaps, crawler, fingerprint, createSite, addPage, nameParts, tokensOf, pageReference, pagePrompt, sitePrompt, siteMarkdown, kitFiles };
})();
