# TinhMinhLaKey

**TinhMinhLaKey** is a 100% Offline-First Progressive Web App (PWA) for personal quiz mastery, spaced repetition (SuperMemo SM-2), timed exam simulation, and AI/Moodle LMS question bank management.

Built with vanilla HTML5, CSS3, and JavaScript on IndexedDB (`MindSparksQuizDB`), with [`katex@^0.18.7`](./package.json) vendored locally under [`lib/katex/`](./lib/katex/) for offline math rendering.

## Key Features

- **7 Study & Exam Modes**: Spaced Repetition (SM-2), Blind Recall, Flashcards, Topic Drill, Mistake Review, Sprint Timer, and Dual-Mode Mock Exam (single-card & full-scroll LMS palette).
- **Smart Question Import**: Multi-block AI JSON parser with truncation recovery and citation stripping, plus Moodle LMS paste parser — offloaded to a dedicated Web Worker (`js/worker.js`).
- **Offline-First Storage & PWA**: Local IndexedDB persistence with atomic backup/restore snapshots, SHA-256 stamped Service Worker precaching (`sw.js`), and installable square/maskable icons (`manifest.json`).
- **4 Liquid Glass Themes & Procedural Audio**: `violet-rose`, `monochrome`, `white-orange` (light mode), and `ascii` (3D Christmas Tree, Gargantua & Cat Knight canvas), paired with a WebAudio procedural Lofi synth (`js/lofi-music.js`).

## Local Development

Requires **Node.js 18+**.

```bash
# Start local static dev server at http://127.0.0.1:5173/
npm start

# Run full automated regression suite
npm test

# Build production bundle into ./dist (validates JS syntax, stamps sw.js CACHE_NAME, verifies STATIC_ASSETS)
npm run build

# Preview built ./dist bundle locally
npm run preview
```

## Deployment (Cloudflare Workers Static Assets)

Static asset hosting is configured in [`wrangler.jsonc`](./wrangler.jsonc) with response security headers in [`_headers`](./_headers):

- **Worker name**: `tinhminhlakey`
- **Assets directory**: `./dist` (`html_handling: "auto-trailing-slash"`, `not_found_handling: "single-page-application"`)
- **Headers**: Strict CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Cache-Control: no-cache` on `/sw.js`.

```bash
npm run build
npx wrangler deploy
```

## Architecture & Documentation

- [`ARCHITECTURE_GRAPH.md`](./ARCHITECTURE_GRAPH.md) — Root-to-branch architecture map, module metrics, cross-view component matrix, and event/data flows.
- [`DESIGN.md`](./DESIGN.md) — Design tokens, theme specifications, typography, and accessibility guidelines.
- [`PRODUCT.md`](./PRODUCT.md) — Product scope, feature milestones, and domain invariants.

### Core Directory Structure

```text
├── index.html             # App shell (8 views + 12 accessible dialogs)
├── manifest.json          # PWA Web App Manifest (any + maskable square icons)
├── sw.js                  # Offline-First Service Worker (Network-First code, SWR media)
├── quotes.js              # Inspirational hero quotes ES module
├── server.js              # Hardened local Node HTTP dev/preview server
├── wrangler.jsonc         # Cloudflare Workers Static Assets configuration
├── _headers               # Edge CSP and cache-control headers
├── css/
│   ├── theme.css          # 4-theme design tokens & Liquid Glass surfaces
│   ├── fonts.css          # Offline @font-face declarations
│   └── style.css          # Layout, components, compositor motion & responsive rules
├── js/
│   ├── perf-config.js     # GPU/Worker/KaTeX cache feature switches
│   ├── worker.js          # Background Web Worker (parsers, SM-2, stats)
│   ├── db.js              # IndexedDB layer + O(1) revision-guarded memory cache
│   ├── srs.js             # SuperMemo SM-2 algorithm
│   ├── parser.js          # AI JSON & Moodle LMS parser + URL/citation sanitizers
│   ├── audio-config.js    # UI sound effect presets
│   ├── audio.js           # WebAudio UI synth
│   ├── confetti.js        # Celebration canvas particles
│   ├── lofi-music.js      # Procedural WebAudio Lofi player + custom track DB
│   ├── ascii-bg.js        # 3D ASCII renderer (Tree, Gargantua, Cat Knight)
│   └── app.js             # Main application controller
├── icons/                 # Square 192x192 & 512x512 PWA icons (any + maskable)
├── lib/                   # Offline KaTeX (0.18.7) & local font binaries
├── scripts/               # Production build (build.js) & headless smoke test
└── tests/                 # Unified regression runner (test-runner.js)
```
