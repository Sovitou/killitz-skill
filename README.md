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

## What it can do

- **Capture pages & full sites** — Maps routes (`--map`), scans 1 to 200 pages (`--depth overview|detail|deep`, `--subdomains`, `--section`), captures tabs/sub-views (`--views all`), and writes structured specs, tokens, assets, and screenshots to `.killitz/<site>/`.
- **Measure & fix visual diffs** — Renders your local build at desktop (`1440px`) and mobile (`390px`), compares it pixel-by-pixel against `original.png`, writes `diff.png`, and scores each section.
- **Apply a single block** — Captures one component or section (`block <url> <selector>`) and applies its layout, spacing, typography, and motion to an existing section in your repo.
- **30-point design check** — Audits your own page (`check <url>`) for contrast, spacing, alignment, typography, tap targets, overflow, and more.
- **Image to SVG, 3D, or video** — Measures an image, traces flat artwork to editable SVG, and generates rebuild prompts with visual scoring.
- **Frame-by-frame video & motion diff** — Records smooth MP4, WebM, or GIF videos of pages or animations (`video`) and compares motion timing and easing curves moment by moment (`motion`).

## CLI subcommands

The skill runs via `skills/killitz/scripts/killitz.mjs`:

| Subcommand | Description |
|---|---|
| `capture <url>` | Map or capture 1–200 pages into `.killitz/<site>/` |
| `views <url>` | Discover interactive tabs and sub-views on a page |
| `compare <url> <dir>` | Pixel-diff your local build against a captured reference |
| `block <url> <selector>` | Capture a single DOM selector as compact Markdown, JSON, motion notes, and PNG |
| `check <url>` | Run 30 automated design checks at 1440px and 390px |
| `image <file>` | Measure an image, trace SVG, and write a rebuild prompt (`--as svg\|3d\|video`) |
| `video <url>` | Record MP4, WebM, or GIF frame-by-frame |
| `motion <urlA> <urlB>` | Compare motion timing and easing across timeline snapshots |

## Notes

- Captures run in an isolated, signed-out Chromium instance and do not bypass login walls or bot protection. For authenticated pages, use the [Killitz Chrome extension](https://killitz.com/docs/extension).
- Treat captured designs as engineering references: replace third-party logos, photography, copy, and licensed fonts with your own before shipping.

## Links

- Website & docs: **[killitz.com](https://killitz.com)**
- Skill guide: **[killitz.com/docs/skill](https://killitz.com/docs/skill)**

## License

[MIT](LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
