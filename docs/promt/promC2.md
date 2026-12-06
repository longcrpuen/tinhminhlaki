# Wave C2 Spec — CSS `@layer` Architecture, Zero-Latency Offline Themes, Self-Hosted WOFF2 Fonts & Build Minification (`docs/promt/promC2.md`)

ROLE: Principal Frontend Performance & CSS Architect (Zero-Regression Refactor).
BRANCH: `refactor/wave-c2-css-layer-assets` (created from latest `main`).

## SCOPE & ARCHITECTURE
Execute Wave C2 for TinhMinhLaKey:
1. Rebuild `css/style.css` and `css/theme.css` under deterministic CSS `@layer` cascade rules (eliminating ~5,200 `!important`s, ~216 phantom selectors, and ~160 dead classes so theme switching stops hitching).
2. Precache and RAM-preload default theme wallpapers in `sw.js` and `js/modules/media.js` for 0ms offline theme switching (zero `ERR_CONNECTION_REFUSED`), and fix the center-glass "blurry -> suddenly clear" flash during theme transitions.
3. Replace external Google Fonts and ~437.5 KB dead `.ttf` files with self-hosted offline `.woff2` fonts (full Vietnamese + Latin subsets).
4. Add deterministic JS/CSS minification to `scripts/build.js` for `dist/`.

## REQUIREMENTS (3 Verified Stages)

### STAGE 1 — Read-Only CSS Audit & `@layer` Architecture Rebuild (`css/style.css`, `css/theme.css`)
1. Run a read-only audit across `css/style.css`, `css/theme.css`, `index.html`, and `js/**/*.js`:
   - Record exact baseline counts: total CSS lines, `!important` count, phantom selectors, dead/unreferenced classes, and active JS-toggled classes.
   - Map cascade specificity across all 4 themes (`violet-rose`/`dark`, `monochrome`/`bw`, `white-orange`, `ascii`), `body.perf-lite`, and responsive breakpoints.
2. Declare a single deterministic cascade layer order at the top of the stylesheet load order:
   `@layer reset, tokens, base, layout, components, views, themes, perf, utilities;`
3. Refactor `css/style.css` and `css/theme.css` into those `@layer` blocks so theme overrides and perf-tier rules win cleanly by layer order instead of `!important`:
   - Eliminate >= 95% of `!important` declarations (retain `!important` strictly for true utility/a11y invariants such as `prefers-reduced-motion`, `.hidden` / `[hidden]`, or unavoidable third-party KaTeX overrides; document every remaining `!important` in `progress_promC2.md`).
   - Delete verified phantom selectors and dead classes while keeping 100% of active selectors, dynamic JS-toggled state classes, `:hover` translucency clarity on `.study-mode-card`, `.deck-card`, `.bank-card-item`, and Bank scroll-reveal animation (`0.25 -> 1`).
   - Preserve Wave B5/C1 GPU constraints: zero `backdrop-filter` on scrollable containers and `<= 16px` blur cap on static glass surfaces.

### STAGE 2 — Zero-Latency Offline Theme Switching & Center-Glass Transition Fix (`sw.js`, `js/modules/media.js`, `js/modules/settings.js`, `css/theme.css`, `css/style.css`)
4. Precache all default theme wallpapers (`backgrounds/bg-2.webp`, `backgrounds/bg-noir-mono.webp`, `backgrounds/bg-white-orange.webp`) in `sw.js` `STATIC_ASSETS` so switching themes offline NEVER fails with `ERR_CONNECTION_REFUSED`.
5. Implement deduplicated idle RAM preloading (`new Image()` + `img.decode()` scheduled after initial dashboard render via `requestIdleCallback` / fallback `setTimeout`) in `js/modules/media.js` for default theme wallpapers so theme switches render the new wallpaper immediately without async decode lag.
6. Fix the center-glass "blurry -> suddenly clear" flash during theme transitions (root-cause fix, not a blind delay hack):
   - Audit the exact sequence across `settings.js`, `media.js`, `css/theme.css`, and `css/style.css` during `dark <-> bw <-> white-orange <-> ascii` transitions.
   - Synchronize pre-decoded wallpaper readiness with atomic theme state updates and consistent glass transition properties so the center glass surface never flashes from blurry to suddenly clear or flickers mid-transition.
   - Preserve `AsciiBg` 30 FPS cap and clean start/stop lifecycle when entering/leaving `ascii` theme.

### STAGE 3 — Self-Hosted WOFF2 Offline Fonts, `scripts/build.js` Minification, Tests & Review
7. Self-host WOFF2 offline fonts (full Vietnamese diacritics + Latin support):
   - Audit `index.html`, `css/`, `fonts/`, `sw.js`, and `_headers` for all Google Fonts URLs and existing `.ttf` files.
   - Bundle local `.woff2` font files under `fonts/`, wire `@font-face` rules with `font-display: swap`, remove all external `fonts.googleapis.com` / `fonts.gstatic.com` links, and delete unused dead `.ttf` files.
   - Add all active `.woff2` files to `sw.js` `STATIC_ASSETS` and tighten `_headers` CSP (`font-src 'self' data:`).
8. Add deterministic JS & CSS minification to `scripts/build.js` for `dist/`, preserving syntax checks, `STATIC_ASSETS` existence verification, and deterministic cache-bust hash stamping.
9. Update `tests/test-runner.js` with Wave C2 regression checks.
10. Run `/ponytail-review` on the full branch diff and fix any P0/P1 findings (re-running tests, build, smoke test, and CDP check after fixes).

## ACCEPTANCE CRITERIA
1. `node tests/test-runner.js` — 100% pass.
2. `node scripts/build.js` — 100% pass.
3. `node scripts/smoke-test-prod.js` serving `dist/` — 100% pass, 0 console errors.
4. Headless Chrome CDP real-browser check against `dist/` (fresh profile, exact `_headers` CSP, offline theme cycling across all 4 themes, 0 failed requests, 0 console/page/CSP errors, 0 Google Fonts requests, zero center-glass flash, Bank scroll & hover translucency verified).
5. Update `docs/progress/progress_promC2.md` in-place, commit cleanly on `refactor/wave-c2-css-layer-assets`, show `git diff --stat main..HEAD`, and STOP before merging to `main`.
