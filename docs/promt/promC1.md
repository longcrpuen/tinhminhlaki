# Wave C1 Specification — ES Modules Monolith Decomposition, Zero Inline JS & Strict CSP `'self'`

> **Branch**: `refactor/wave-c1-es-modules` (branched from `main`)  
> **Scope**: Decompose `js/app.js` monolith into ES Modules under `js/modules/`, eliminate all inline `on*=` attributes & inline `<script>` blocks, tighten CSP `script-src 'self'`, and ship Question Bank scroll-reveal/prefetch polish + Settings Performance Tier UI.

## Stage 1 — Module Architecture, Event Delegation & Boot Extraction
1. Extract inline `<script>` blocks in `index.html` into external `js/boot.js` (loaded cleanly without `'unsafe-inline'`).
2. Create `js/modules/events.js`: centralized delegated event router (`click`, `change`, `input`, `keydown`) via `data-action` / `data-*` attributes replacing all static and dynamic inline `on*=` handlers.
3. Extract shared core modules from `js/app.js` (preserving `window.App` API surface 100%):
   - `js/modules/rich-text.js`
   - `js/modules/media.js`
   - `js/modules/worker-client.js` (with circuit-breaker & `computeStatsData` parity)
   - `js/modules/modals.js`

## Stage 2 — Domain View Modules + Question Bank Polish + Settings Perf-Tier UI
4. Extract domain view modules into `js/modules/`:
   - `js/modules/dashboard.js`
   - `js/modules/decks.js`
   - `js/modules/bank.js`
   - `js/modules/study.js`
   - `js/modules/exam.js`
   - `js/modules/import.js`
   - `js/modules/stats.js`
   - `js/modules/settings.js`
5. Shrink `js/app.js` into an ES Module entry shell (`<script type="module" src="./js/app.js">`, target `<= 450` lines) composing `App` from all domain modules, attaching `window.App = App`, and running startup/navigation/visibility lifecycle.
6. Question Bank Scroll-Reveal & Prefetch Polish (`js/modules/bank.js`, `css/style.css`):
   - `INITIAL_BATCH = 16`, `BATCH_SIZE = 16`, sentinel prefetch `rootMargin: '900px 0px'` & `isSentinelNearViewport` `+900px` buffer.
   - Zero-blank-flash reveal animation for `.bank-card-item` (`translateY(14px) scale(0.985) -> translateY(0) scale(1)` + `opacity: 0.25 -> 1`, `220ms cubic-bezier(0.22, 1, 0.36, 1)`, respecting `prefers-reduced-motion` and `body.perf-lite`), never holding cards at `opacity: 0`.
   - Preserve restored `:hover` translucency/clarity on `.study-mode-card`, `.deck-card`, `.bank-card-item`.
7. Settings Performance Tier UI (`index.html`, `js/modules/settings.js`):
   - 3-option control (`Tự động`, `Đầy đủ`, `Siêu mượt (Máy yếu)`) wired to `App.setPerfTier('auto' | 'full' | 'lite')` reflecting active resolved tier on desktop & mobile.

## Stage 3 — Strict CSP `'self'`, Build/SW Sync, Full Verification & Review
8. Remove ALL remaining inline `on*=` attributes from `index.html` & JS templates; tighten `script-src` in `_headers` to `'self'` (zero `'unsafe-inline'`).
9. Update `sw.js` `STATIC_ASSETS` & `scripts/build.js` so `js/boot.js` and all `js/modules/*.js` are copied to `dist/`, syntax-checked, hashed, and verified in `dist/sw.js`.
10. Update `tests/test-runner.js` for the modular `js/modules/*.js` layout and add Wave C1 assertions.
11. Run `/ponytail-review` on full branch diff and fix any P0/P1 findings before final verification.
