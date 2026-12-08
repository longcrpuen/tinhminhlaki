# TinhMinhLaKey

**TinhMinhLaKey** is an offline-first, zero-dependency Progressive Web App (PWA) built with vanilla HTML5, CSS3, and ES-module JavaScript for flashcards, spaced-repetition quizzes, and timed practice exams.

**Live Demo:** [https://tinhminhlakey.tsdr.workers.dev](https://tinhminhlakey.tsdr.workers.dev)

## Highlights

- **IndexedDB v3 Blob Storage**: Persists decks, study logs, and media in `MindSparksQuizDB` with a dedicated `media` Blob store, LRU `ObjectURL` lifecycle management, orphan garbage collection, and portable JSON export/import.
- **SM-2 Spaced Repetition & 7 Study Modes**: SuperMemo SM-2 scheduling paired with Quiz, 3D Flashcards, Blind Recall, Topic Drill, Mistake Review, Sprint Timer, and Dual-Mode Practice Exams (single-card and full-scroll question palette).
- **Off-Thread Question Parsing**: Dedicated Web Worker (`js/worker.js`) for AI JSON and Moodle LMS question imports with centralized URL/media allowlist sanitization (`MindSparksSecurity`).
- **Self-Hosted KaTeX & Vietnamese Typography**: Bundled offline KaTeX (`lib/katex/`) for LaTeX math rendering and self-hosted Latin/Vietnamese `.woff2` fonts (`fonts/`).
- **4 Themes, M3E Motion & View Transitions**: `violet-rose`, `monochrome`, `white-orange`, and `ascii` (real-time 3D ASCII canvas) featuring Material 3 Expressive motion, circular View Transitions theme reveals, and a procedural WebAudio Lofi synth.
- **Strict CSP & Offline Service Worker**: Enforces a strict Content Security Policy (`_headers`), layered CSS (`@layer`), and a SHA-256 stamped Service Worker (`sw.js`) precaching core static assets.

## Requirements

- **Node.js >= 22.12.0** (zero third-party runtime or test dependencies)

## Local Commands

```bash
# Start local development server at http://127.0.0.1:5173/
npm start

# Run automated test suite (node --test tests/*.test.js)
npm test

# Build minified production bundle into ./dist and stamp sw.js
npm run build

# Preview production ./dist bundle locally
npm run preview
```

## Deployment

Configured for Cloudflare Workers Static Assets via [`wrangler.jsonc`](./wrangler.jsonc) and [`_headers`](./_headers):

```bash
npm run build
npx wrangler deploy
```

## Project Structure

```text
├── index.html             # Application shell (views & accessible dialogs)
├── manifest.json          # PWA manifest (192x192 & 512x512 square/maskable icons)
├── sw.js                  # Offline-first Service Worker precache & routing
├── server.js              # Local Node static dev/preview server
├── quotes.js              # Dashboard quote data module
├── wrangler.jsonc         # Cloudflare Workers Static Assets config
├── _headers               # Edge CSP & cache-control headers
├── css/
│   ├── theme.css          # 4-theme design tokens & glass surfaces
│   ├── fonts.css          # Self-hosted @font-face declarations
│   └── style.css          # Layered layout, components, motion & responsive styles
├── js/
│   ├── app.js             # Application controller
│   ├── boot.js            # Early theme/background bootstrap
│   ├── db.js              # IndexedDB v3 persistence, Blob media store & GC
│   ├── parser.js          # AI JSON & Moodle LMS parser + MindSparksSecurity
│   ├── srs.js             # SuperMemo SM-2 algorithm
│   ├── worker.js          # Background Web Worker
│   ├── ascii-bg.js        # 3D ASCII canvas renderer
│   ├── lofi-music.js      # Procedural WebAudio Lofi player
│   ├── audio.js           # WebAudio UI feedback synthesizer
│   └── modules/           # Modular UI & feature ES modules
├── fonts/                 # Self-hosted Latin & Vietnamese WOFF2 fonts
├── lib/katex/             # Self-hosted KaTeX bundle & math fonts
├── backgrounds/           # WebP theme wallpapers
├── icons/                 # Square & maskable PWA icons
├── data/                  # Sample deck fixture
├── scripts/               # Production build (build.js) & headless smoke test
└── tests/                 # Automated node --test regression suites
```
