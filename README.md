# Killitz Skill

**Copy any design. Build it in code.**

The official [Killitz](https://killitz.com) coding-agent skill for Claude Code, Codex, Cursor, OpenCode, Antigravity, and other [Agent Skills](https://skills.sh)-compatible agents.

Give your coding agent any website URL. Killitz captures the live page's real DOM structure, computed CSS values, design tokens, fonts, images, and motion using your local Chromium browser, builds it in your project, and pixel-diffs the result against the original.

## Install

```bash
npx skills add Sovitou/killitz-skill
```

### Requirements

- **Node.js 20+**
- **Google Chrome** (or Microsoft Edge, Brave, or Chromium)
- No account, no cloud upload, and no external API key required.

## Usage

Open your project in your coding agent and invoke `/killitz` (or `$killitz` in Codex):

```text
/killitz https://example.com
/killitz https://example.com/pricing use my logo and a violet accent
/killitz https://example.com only extract colors and typography tokens
/killitz https://example.com capture the whole site including its docs subdomain
/killitz apply the bento grid from https://example.com to my features section
/killitz trace logo.png into an editable SVG
/killitz record an 8-second scroll video of http://localhost:3000
/killitz check the design of http://localhost:3000 and fix every issue
```

## Prompt template (copy & paste into any agent)

Paste this prompt into Claude Code, Codex, Cursor, OpenCode, or Antigravity to guarantee it uses the [Killitz skill](https://www.skills.sh/sovitou/killitz-skill/killitz) and verifies both pixels and animations:

```text
Use the Killitz skill (https://www.skills.sh/sovitou/killitz-skill/killitz). If it is not installed yet, install it first with `npx skills add Sovitou/killitz-skill`.

Target URL: <PASTE_URL_HERE>
Customizations (optional): <e.g., use my brand name, logo, and violet accent — or "match the original">

Follow the full Killitz workflow without skipping steps:
1. Capture: Run `killitz capture <URL>` (use `--map` first for multi-page sites, `--views all` for tabs, `--dark` for dark mode). Read `PROMPT.md`, `styles.md`, `design.css`, `pages/<name>/page.md`, and `original.png`.
2. Rebuild from exact values: Match fonts, tokens, layout geometry, and responsive `@media` / `prefers-reduced-motion` breakpoints in my project's stack.
3. Reproduce every animation and interactive state from `page.md` and `assets/`:
   - Page-load entrances (recorded from t = 0), 9-stop scroll-scrub curves (0%–100%), Framer Motion / MotionValue & GSAP timelines, and CSS `@keyframes` / `@starting-style`.
   - Hover, focus, active, and click-triggered state transitions (accordions, dropdowns, switches, modals).
   - Interactive media: Three.js `.glb` scenes, raw WebGL GLSL shaders & uniforms (`*-shaders.txt`), Rive `.riv` state machines, Lottie JSON, animated SVGs, or looping canvas clips (`*-clip.webm`).
4. Visual verify loop: Run `killitz compare <LOCAL_URL> .killitz/<site>/pages/<name>` at 1440px and `--width 390`. Inspect `diff.png` and fix the lowest-scoring sections.
5. Motion & hover verify loop: Run `killitz motion <URL> <LOCAL_URL> --seconds 4 --hover` (plus `--scroll` for scroll scenes). Read `motion-report.json` and fix any timing drift, easing curve mismatch, element style delta, or hover mismatch.
6. Report final desktop/mobile `compare` scores, `motion-report.json` results, and any third-party assets still to replace.
```

## What it can do

- **Capture pages & full sites** — Maps routes (`--map`), scans 1 to 200 pages (`--depth overview|detail|deep`, `--subdomains`, `--section`), captures tabs/sub-views (`--views all`), and writes structured specs, responsive `@media` / `prefers-reduced-motion` diffs, tokens, assets, and screenshots to `.killitz/<site>/`.
- **Full-fidelity motion, 3D & shaders** — Records page-load entrance animations from `t = 0`, 9-point scroll-scrub curves (`0%..100%`), Framer Motion props & `MotionValue`s, bundled GSAP timelines, click-triggered UI state transitions (accordions, switches, popups), animated SVGs, Three.js `.glb` models + scene code, raw WebGL/WebGL2 GLSL shaders + live uniforms (`*-shaders.txt`), Rive `.riv` state machines, Lottie JSON, and looping canvas `.webm` clips (`*-clip.webm`).
- **Measure & fix visual diffs** — Renders your local build at desktop (`1440px`) and mobile (`390px`), compares it pixel-by-pixel against `original.png`, writes `diff.png`, and scores each section.
- **Automated motion & hover verification** — Compares timeline snapshots (`motion <urlA> <urlB> --hover`), diagnoses phase-shift timing drift and easing curve mismatches, logs DOM computed-style deltas, tests real CDP pointer hovers across matching controls, and writes `motion-report.json`.
- **Apply a single block** — Captures one component or section (`block <url> <selector>`) and applies its layout, spacing, typography, and motion to an existing section in your repo.
- **30-point design check** — Audits your own page (`check <url>`) for contrast, spacing, alignment, typography, tap targets, overflow, and more.
- **Image to SVG, 3D, or video** — Measures an image, traces flat artwork to editable SVG, and generates rebuild prompts with visual scoring.
- **Frame-by-frame video recording** — Records smooth MP4, WebM, or GIF videos of pages or animations (`video`).

## CLI subcommands

The skill runs via `skills/killitz/scripts/killitz.mjs`:

| Subcommand | Description |
|---|---|
| `capture <url>` | Map or capture 1–200 pages into `.killitz/<site>/` with full motion, click states, responsive diffs, 3D `.glb`, raw WebGL shaders, Rive, and canvas `.webm` clips |
| `views <url>` | Discover interactive tabs and sub-views on a page |
| `compare <url> <dir>` | Pixel-diff your local build against a captured reference at desktop and mobile widths |
| `block <url> <selector>` | Capture a single DOM selector as compact Markdown, JSON, motion notes, and PNG |
| `check <url>` | Run 30 automated design checks at 1440px and 390px |
| `image <file>` | Measure an image, trace SVG, and write a rebuild prompt (`--as svg\|3d\|video`) |
| `video <url>` | Record MP4, WebM, or GIF frame-by-frame |
| `motion <urlA> <urlB>` | Compare motion timing, easing curves, DOM deltas, and real pointer hovers (`--hover`, `--scroll`) with `motion-report.json` |

## Links

- Skill page: **[skills.sh/sovitou/killitz-skill/killitz](https://www.skills.sh/sovitou/killitz-skill/killitz)**
- Website & docs: **[killitz.com](https://killitz.com)**
- Skill guide: **[killitz.com/docs/skill](https://killitz.com/docs/skill)**

## License

[MIT](LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
