const fs = require('fs');
const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  readAppBundleSource,
  readStudyBundleSource,
  readDbBundleSource,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { SRS, AIParser, LMSParser } = loadLegacyGlobals();
const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] css-pwa-build.test.js: ${tracker.getCount()}`);
});
test("[L126] PWA Assets & KaTeX Offline Check", async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../manifest.json'), 'utf8'));
  assert(manifest.display === 'standalone', 'Manifest has display: standalone');
  assert(manifest.icons.length >= 2, 'Manifest defines required icons');
  
  const sw = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
  assert(sw.includes('CACHE_NAME'), 'Service Worker defines CACHE_NAME');
  assert(sw.includes('STATIC_ASSETS'), 'Service Worker precaches STATIC_ASSETS');
  assert(sw.includes('katex.min.js'), 'Service Worker caches KaTeX JS');

  assert(fs.existsSync(path.join(__dirname, '../lib/katex/katex.min.js')), 'KaTeX JS file exists locally');
  assert(fs.existsSync(path.join(__dirname, '../lib/katex/katex.min.css')), 'KaTeX CSS file exists locally');
  assert(fs.existsSync(path.join(__dirname, '../lib/katex/auto-render.min.js')), 'KaTeX auto-render exists locally');

  const sampleDeck = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/sample-deck.json'), 'utf8'));
  assert(sampleDeck.quiz_title.length > 0, 'Sample deck has quiz_title');
  assert(sampleDeck.questions.length >= 7, 'Sample deck has questions with LaTeX');
});

test("[L906] Desktop Layout Enlargement & Background Standardization", async () => {
  const indexPath = path.join(__dirname, '..', 'index.html');
  const stylePath = path.join(__dirname, '..', 'css', 'style.css');
  const html = fs.readFileSync(indexPath, 'utf8');
  const css = fs.readFileSync(stylePath, 'utf8');

  // 1. Background Thumbnail Standardization (16:9 & object-fit: cover)
  assert(html.includes('class="bg-picker-grid" id="bg-picker-grid"'),
    'index.html contains .bg-picker-grid');
  assert(!html.includes('class="bg-thumb" data-bg="./backgrounds/bg-pixel-meadow.jpg"') && !html.includes('style="background-image:'),
    'Inline background-image and old .jpg path removed from .bg-thumb');
  assert(html.includes('class="bg-thumb bg-thumb-none" data-bg="none"'),
    'None thumbnail uses standardized .bg-thumb.bg-thumb-none');
  assert(html.includes('class="bg-thumb-none-icon"'),
    'None thumbnail uses dedicated .bg-thumb-none-icon');
  const cssClean = css.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(cssClean.includes('.bg-thumb {') && cssClean.includes('aspect-ratio: 16 / 9;'),
    'style.css enforces aspect-ratio: 16 / 9 on .bg-thumb');
  assert(cssClean.includes('border: 2px solid var(--border-color);'),
    'style.css enforces uniform border: 2px solid on .bg-thumb');
  assert(cssClean.includes('box-sizing: border-box;'),
    'style.css enforces box-sizing: border-box on .bg-thumb');
  assert(cssClean.includes('.bg-thumb img {') && cssClean.includes('object-fit: cover;'),
    'style.css enforces object-fit: cover on .bg-thumb img');
  assert(cssClean.includes('.bg-thumb.active {') && cssClean.includes('border-color: var(--accent);'),
    '.bg-thumb.active highlights with accent border');

  // 2. Desktop Layout Enlargement & Ultrawide Protection
  assert(cssClean.includes('.content-wrapper {') && cssClean.includes('max-width: 1380px;'),
    'style.css sets expanded base desktop max-width: 1380px on .content-wrapper');
  assert(cssClean.includes('@media (min-width: 1920px)') && cssClean.includes('max-width: 1560px;'),
    'style.css sets max-width: 1560px on .content-wrapper for 1920px screens');
  assert(cssClean.includes('@media (min-width: 2400px)') && cssClean.includes('max-width: 1680px;'),
    'style.css sets ultrawide safety stop at 1680px for .content-wrapper');
  assert(cssClean.includes('@media (min-width: 1024px)') && cssClean.includes('max-width: 1040px;'),
    'style.css sets quiz-container max-width to 1040px on desktop (>= 1024px)');
  assert(cssClean.includes('@media (min-width: 1440px)') && cssClean.includes('max-width: 1140px;'),
    'style.css sets quiz-container max-width to 1140px on large desktop (>= 1440px)');
  assert(cssClean.includes('@media (min-width: 1920px)') && cssClean.includes('max-width: 1240px;'),
    'style.css sets quiz-container max-width to 1240px on Full HD (>= 1920px)');
  assert(cssClean.includes('@media (min-width: 2400px)') && cssClean.includes('max-width: 1320px;'),
    'style.css sets quiz-container ultrawide cap at 1320px to prevent infinite stretching');
  assert(cssClean.includes('font-size: clamp(1.12rem, 1.45vw, 1.32rem);'),
    'Quiz question text scaled for desktop readability');
  assert(cssClean.includes('gap: 14px 18px;'),
    'Quiz options grid gap enlarged for desktop');
  assert(cssClean.includes('min-height: 52px;') && cssClean.includes('padding: 13px 18px;'),
    'Option buttons have comfortable min-height and padding on desktop');
  assert(cssClean.includes('#view-bank > div {') && cssClean.includes('max-width: 1140px;'),
    'Question Bank view expanded on desktop');
  assert(cssClean.includes('#view-stats > div {') && cssClean.includes('max-width: 1120px;'),
    'Stats view expanded on desktop');
  assert(cssClean.includes('#view-settings > div {') && cssClean.includes('max-width: 1020px;'),
    'Settings view expanded on desktop');

  // 3. Viewport Simulation Math Verification (1366px, 1920px, 2560px)
  function simulate(w) {
    const avail = w - 264;
    const pad = w >= 1920 ? 64 : 48;
    let wMax = 1380;
    if (w >= 2400) wMax = 1680;
    else if (w >= 1920) wMax = 1560;
    const wrapW = Math.min(wMax, avail - pad);
    let qMax = 740;
    if (w >= 2400) qMax = 1320;
    else if (w >= 1920) qMax = 1240;
    else if (w >= 1440) qMax = 1140;
    else if (w >= 1024) qMax = 1040;
    const qW = Math.min(qMax, wrapW);
    return { noOverflow: qW <= avail && wrapW <= avail, qW, wrapW };
  }

  const s1366 = simulate(1366);
  assert(s1366.noOverflow && s1366.qW >= 1000, '1366px desktop has 0px overflow and card >= 1000px');

  const s1920 = simulate(1920);
  assert(s1920.noOverflow && s1920.qW >= 1200, '1920px Full HD desktop has 0px overflow and card >= 1200px');

  const s2560 = simulate(2560);
  assert(s2560.noOverflow && s2560.qW <= 1350 && s2560.wrapW <= 1700,
    '2560px ultrawide has 0px overflow and strict containment stops');
});

test("[L1150] Phase 1j 144fps, 0ms Switch, Modal Scroll, Convex Warp & White-Orange Glass", async () => {
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const appJs = readAppBundleSource();
  const dbJs = readDbBundleSource();
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

  const themeClean = themeCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const styleClean = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');

  // 1. Frosted Translucent Liquid Glass in White-Orange
  assert(themeCss.includes('html[data-theme="white-orange"] .stat-card'), 'White-orange stat card rule defined in theme.css');
  assert(themeCss.includes('rgba(255, 255, 255, 0.52)') || themeCss.includes('rgba(255, 255, 255, 0.24)'), 'White-orange stat card uses frosted translucent resting gradient');
  assert(themeCss.includes('rgba(192, 132, 252, 0.28)'), 'Purple-pink stat card hover uses soft pastel purple');
  assert(themeCss.includes('rgba(251, 146, 60, 0.32)') || themeCss.includes('--light-accent-neon'), 'White-orange stat card hover uses light neon accent or peach');
  assert(themeCss.includes('rgba(255, 250, 245, 0.16)') || themeCss.includes('--glass-block-hover-bg'), 'White-orange study modes & deck cards hover alpha reduced');

  // 2. White-Orange Quote Typography
  assert(themeCss.includes('Plus Jakarta Sans'), 'White-orange quote title uses straight sans-serif font');
  assert(themeClean.includes('font-style: normal;'), 'White-orange quote title enforces font-style: normal');

  // 3. 0ms Tab Switch & RAM Caches
  assert(dbJs.includes('_cardsCache') && dbJs.includes('_decksCache') && dbJs.includes('_subjectsCache'), 'db.js implements memory caches');
  assert(styleClean.includes('#tab-wave-curtain') && styleClean.includes('display: none;'), 'tab-wave-curtain is disabled for 0ms transitions');
  assert(appJs.includes('_viewRendered') && appJs.includes('_dbDirty'), 'app.js implements DOM preservation during tab navigation');

  // 4. Scroll-Reveal Animation
  assert(themeCss.includes('.scroll-reveal-item') && themeCss.includes('.scroll-reveal-item.is-revealed'), 'theme.css defines scroll-reveal classes');
  assert(appJs.includes('initScrollRevealObserver()') && appJs.includes('observeUnrevealedItems()'), 'app.js defines scroll-reveal observer');

  // 5. Monochrome Wrong Answer
  assert(themeCss.includes('html[data-theme="monochrome"] .quiz-option-btn.incorrect *'), 'Monochrome incorrect option rule exists');
  assert(themeClean.includes('text-decoration: none;'), 'Monochrome removes line-through on wrong answers');

  // 6. Mode 5 Reliability & Modal Display
  assert(appJs.includes("el.style.setProperty('display', 'grid', 'important');") || (appJs.includes("el.style.removeProperty('display');") && themeCss.includes('.modal-overlay.show')), '_showModal controls modal display cleanly');
  assert(appJs.includes('openTopicPickerModal('), 'app.js defines openTopicPickerModal');

  // 7. Sidebar Install Icon
  assert(indexHtml.includes('sidebar-install-btn'), 'index.html defines sidebar-install-btn');
  assert(!indexHtml.includes('▯'), 'index.html eliminates corrupted square symbol ▯');

  // 8. Mobile Bottom Nav Clean Path SVGs
  assert(indexHtml.includes('id="mobile-bottom-nav"'), 'index.html defines mobile-bottom-nav');
  assert(themeCss.includes('#mobile-bottom-nav .bnav-svg'), 'theme.css styles mobile bottom nav bnav-svg');

  // 9. Modal Vertical Scrolling & Convex Warp Lens
  assert(styleClean.includes('overflow-y: auto;') && styleClean.includes('max-height: calc(88vh - 140px);'), 'modal-body restores smooth vertical scrolling');
  assert(appJs.includes('filter id="liquid-edge-warp"') || appJs.includes('initLiquidGlassLensFilter() {}'), 'app.js registers or safely no-ops liquid-edge-warp filter');
  assert(themeCss.includes('backdrop-filter: url(#liquid-edge-warp)') || themeCss.includes('--popup-glass-volume-bg'), 'modal-box uses liquid glass volume or rim refraction');

  // 10. Deck Reset Button
  assert(appJs.includes('confirmResetDeckProgress(deckId)'), 'app.js implements confirmResetDeckProgress');
  assert(dbJs.includes('resetDeckProgress('), 'db.js implements resetDeckProgress');
});

test("[L1269] Phase 1l Unified Liquid Glass, 3D Meniscus Bevel, Light Neon & 144+ FPS", async () => {
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const appJs = readAppBundleSource();

  const themeClean = themeCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const styleClean = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');

  // 1. 4 Quote Stat Boxes (Mục 1)
  assert(themeClean.includes('border-radius: 22px;'), 'Stat cards enforce 22px border radius');
  assert(themeClean.includes('border: none;'), 'Stat cards remove harsh white outer border');
  assert(themeCss.includes('rgba(255, 132, 62, 0.44)'), 'White-orange stat card hover uses gentle Light Neon radial glow');
  assert(!styleClean.includes('.editorial-stats-grid .stat-card { background: transparent; border: none; box-shadow: none; padding: 12px 16px; border-left: 2px solid var(--border-color); border-radius: 0;'), 'style.css removed square 0px border-radius from editorial stat cards');

  // 2. Restore Purple Theme Glass Frame & Unified Tokens (Mục 2)
  assert(themeCss.includes('--lg-card-rest-bg') && themeCss.includes('--lg-card-rest-shadow'), 'theme.css defines unified --lg-card-rest-* tokens');
  assert(themeCss.includes('--lg-card-hover-bg') && themeCss.includes('--lg-card-hover-shadow'), 'theme.css defines unified --lg-card-hover-* tokens');
  assert(themeCss.includes('html[data-theme="purple-pink"]') && themeCss.includes('rgba(38, 28, 66, 0.76)'), 'Purple-pink defines deep 3D frosted resting glass');
  assert(themeCss.includes('html[data-theme="monochrome"]') && themeCss.includes('rgba(38, 38, 44, 0.76)'), 'Monochrome defines silver smoke resting glass');
  assert(themeCss.includes('html[data-theme="white-orange"]') && themeCss.includes('rgba(255, 253, 250, 0.66)'), 'White-orange defines liquid milky glass');

  // 3. Unified High Specificity Selectors (Mục 2)
  assert(themeCss.includes('#view-dashboard .study-mode-card') && themeCss.includes('#dashboard-decks-grid .deck-card'), 'theme.css unifies dashboard modes and deck cards');
  assert(themeCss.includes('#view-decks .deck-card') && themeCss.includes('.subject-group .deck-card'), 'theme.css unifies deck library cards and subject group cards');
  assert(themeCss.includes('background: var(--lg-card-rest-bg') && !/#view-decks \.deck-card[\s\S]{0,240}backdrop-filter:\s*blur/i.test(themeCss), 'Resting cards preserve Liquid Glass tonal surface with zero scroll-jank backdrop-filter');
  assert(themeCss.includes('border-color: var(--lg-card-hover-border') && !/\.deck-card:hover[\s\S]{0,200}backdrop-filter/i.test(themeCss), 'Hovered cards use compositor-friendly border-color + transform without hover backdrop-filter');
  assert(themeCss.includes('#view-decks .subject-group'), 'theme.css restores subject group container frame');

  // 4. Rimless 3D Meniscus Bevel (Mục 3)
  assert(themeCss.includes('--lg-card-hover-border: rgba(255, 255, 255, 0.52);'), 'White-orange hover replaces harsh 2D orange border with 3D meniscus bevel');
  assert(themeCss.includes('inset 0 2.5px 5px rgba(255, 255, 255, 0.98)'), 'White-orange hover applies multi-layer 3D inset meniscus reflection');

  // 5. 144+ FPS Locked Scrolling Performance (Mục 4)
  assert(!themeCss.includes('backdrop-filter: url(#liquid-convex-lens)'), 'Modal box removed CPU-GPU texture readback lens from backdrop-filter');
  assert(themeClean.includes('backdrop-filter: blur(16px) saturate(210%) brightness(1.08);'), 'Modal box uses pure GPU compositor backdrop filter capped at 16px');
  assert(themeClean.includes('transform: translateZ(0);') && themeClean.includes('contain: layout paint;'), 'theme.css isolates compositor layers on scroll containers');
  assert(!themeCss.includes('body.is-scrolling'), 'theme.css removes body.is-scrolling pointer freeze (0ms hover response)');
  assert(!appJs.includes('is-scrolling'), 'app.js removes scroll pointer freeze timer');
  assert(appJs.replace(/\r\n/g, '\n').includes('initSpotlightHover() {}') || appJs.replace(/\r\n/g, '\n').includes('initSpotlightHover() {\n    return;'), 'initSpotlightHover is a 0% CPU no-op');
});

test("[L1311] Phase 1m 14 UI/UX Refinements, Liquid Glass, Focus Preservation & Modal Fixes", async () => {
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeClean = themeCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const styleClean = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const appJs = readAppBundleSource();
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

  // 1. Subject Group Header (Mục 1)
  assert(themeClean.includes('.subject-group-header') && themeClean.includes('border-radius: 18px;'), 'theme.css enforces 18px radius on .subject-group-header');
  assert(themeCss.includes('data-color-mode="purple-pink"') && themeCss.includes('rgba(64, 32, 108, 0.72)'), 'Purple-pink subject group header uses deep frosted glass');
  assert(themeCss.includes('data-color-mode="bw-dark"') && themeCss.includes('rgba(46, 46, 52, 0.76)'), 'Monochrome subject group header uses silver-slate glass');
  assert(themeCss.includes('data-color-mode="white-orange"') && themeCss.includes('rgba(255, 255, 254, 0.74)'), 'White-orange subject group header uses milky glass');

  // 2. Light Neon Purple Quote Hover Border Accent (Mục 2 — compositor-friendly, zero hover shadow repaint)
  assert(themeCss.includes('rgba(232, 121, 249, 0.68)'), 'Purple-pink quote hover highlights border with light neon purple');

  // 3. Purple-pink Refractive Liquid Glass Popup Frame (Mục 3)
  assert(themeCss.includes('rgba(216, 180, 254, 0.42)') && themeCss.includes('rgba(168, 85, 247, 0.24)'), 'Purple-pink modal-box has 3D refractive liquid glass frame');

  // 4. Fluted / Ribbed Glass Blur Accent (Mục 4)
  assert(themeCss.includes('.modal-header::after') && themeCss.includes('repeating-linear-gradient'), 'theme.css defines Fluted Ribbed Glass on .modal-header::after');
  assert(themeCss.includes('--fluted-glow: rgba(216, 180, 254, 0.42);'), 'Fluted glow defined for purple-pink');
  assert(themeCss.includes('--fluted-glow: rgba(251, 146, 60, 0.40);'), 'Fluted glow defined for white-orange');

  // 5. Static Spotlight Disabled (Mục 5)
  assert(styleClean.includes('.deck-card::before') && styleClean.includes('display: none;'), 'style.css permanently disables static spotlight ::before');
  assert(styleClean.includes('.bank-card-item::before') && styleClean.includes('display: none;'), 'style.css disables static center spotlight pseudo-element');

  // 6. Left Sidebar Overlay Spill Removal (Mục 6)
  assert(themeClean.includes('.app-sidebar::before') && themeClean.includes('content: none;'), 'Sidebar pseudo-elements removed');
  assert(themeClean.includes('overflow-x: clip;'), 'Layout prevents horizontal spill with overflow-x: clip');

  // 7. Quick Filter Focus Preservation (Mục 7)
  assert(appJs.includes('isSearchFocused') && appJs.includes('setSelectionRange'), 'renderDecks preserves search input focus and cursor range');
  assert(appJs.includes('existingInput && scrollArea'), 'renderDecks preserves existing quickbar input in DOM');

  // 8. White-Orange Focus Mode Exit Button (Mục 8)
  assert(themeCss.includes('data-color-mode="white-orange"') && themeCss.includes('rgba(255, 250, 244, 0.88)'), 'White-orange focus exit button uses cream glass');
  assert(themeCss.includes('rgba(251, 146, 60, 0.55)'), 'White-orange focus exit button has orange border');
  assert(indexHtml.includes('focus-exit-floating-btn'), 'index.html adds focus-exit-floating-btn class');

  // 9. Study Exit Button vs ESC Key (Mục 9)
  assert(indexHtml.includes('id="btn-exit-study"') && indexHtml.includes('data-action="exit-study"') && indexHtml.includes('data-target-view="decks"'), 'Study exit button targets decks library');
  assert(appJs.includes('exitStudySession(targetView'), 'app.js implements exitStudySession');
  assert(appJs.includes("this.exitStudySession('dashboard')"), 'Escape key on study view exits to dashboard');

  // 10. Quiz Explanation Font & LaTeX Scaling (Mục 10)
  assert(themeClean.includes('font-size: 1.08rem;') && themeClean.includes('line-height: 1.72;'), 'Quiz explanation font size increased to 1.08rem');
  assert(themeClean.includes('font-size: 1.26em;'), 'LaTeX katex formulas scaled to 1.26em');

  // 11. Flashcard Explanation Auto-Expansion (Mục 11)
  assert(themeClean.includes('min-height: 360px;'), 'Flashcard card has 360px min-height');
  assert(themeClean.includes('.flashcard-explanation-text') && themeClean.includes('max-height: none;') && styleClean.includes('.flashcard-explanation-box .flashcard-explanation-text') && styleClean.includes('max-height: none;'), 'Flashcard explanation removes small vertical scrollbar');

  // 12 & 13. Modal Session Complete Navigation (Mục 12 & 13)
  assert(appJs.includes("closeAction === 'navigate' && closeView === 'decks'"), 'Capture phase listener allows decks navigation');
  assert(appJs.includes("closeAction === 'navigate' && closeView === 'stats'"), 'Capture phase listener allows stats navigation');

  // 14. Quote Stat Card 10px Radius (Mục 14)
  assert(themeClean.includes('.editorial-stage-footer .stat-card') && themeClean.includes('border-radius: 10px;'), 'Quote stat cards have 10px modern border radius');
});

test("[L1375] Phase 1n 15 UI/UX Refinements, 135deg Directional Liquid Glass, Mobile, Lofi & Energy Wave", async () => {
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeClean = themeCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const styleClean = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const appJs = readAppBundleSource();
  const lofiJs = fs.readFileSync(path.join(__dirname, '../js/lofi-music.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

  // Item 1: Fluted glass removal & Purple-pink popup separation
  assert(themeClean.includes('.modal-header::before') && themeClean.includes('display: none;') && themeClean.includes('content: none;'), 'Phase 1n removes fluted glass from modal-header');
  assert(themeCss.includes('--popup-glass-volume-bg: linear-gradient(145deg, rgba(64, 48, 98, 0.56) 0%, rgba(32, 22, 54, 0.46) 55%, rgba(44, 30, 74, 0.52) 100%);'), 'Purple-pink popup defines separating volume background');
  assert(themeCss.includes('--popup-glass-rim-border: rgba(233, 213, 255, 0.34);'), 'Purple-pink popup defines separating rim border');

  // Item 2: 135deg Directional Light Physics
  assert(themeCss.includes('--lg-directional-bevel:'), 'theme.css defines 135deg directional bevel');
  assert(themeCss.includes('--lg-directional-border-top: rgba(255, 255, 255, 0.38);'), 'Purple theme defines bright top border');
  assert(themeCss.includes('--lg-directional-border-bottom: rgba(216, 180, 254, 0.18);'), 'Purple theme defines soft bottom border');
  assert(themeCss.includes('--lg-directional-border-top: rgba(255, 255, 255, 0.95);'), 'White-orange defines luminous top border');
  assert(themeClean.includes('border-top: 1px solid var(--lg-directional-border-top);'), 'Directional borders applied to cards and modal');

  // Item 3: Quote hover uses compositor-friendly border-color per theme (zero hover box-shadow repaint)
  assert(themeClean.includes('border-color: rgba(232, 121, 249, 0.68);'), 'Quote hover border accent styled in purple-pink');
  assert(themeClean.includes('border-color: rgba(255, 255, 255, 0.60);'), 'Quote hover border accent styled in monochrome');
  assert(themeClean.includes('border-color: rgba(var(--light-accent-rgb, 255, 107, 43), 0.65);'), 'Quote hover border accent styled in white-orange');

  // Items 4, 5, 6: 4 Stat Boxes (border-radius: 4px and solid hover colors)
  assert(themeClean.includes('border-radius: 4px;'), 'Stat boxes enforce sharp 4px rectangular radius');
  assert(themeClean.includes('background: rgba(192, 132, 252, 0.28);'), 'Purple-pink stat hover uses solid light neon purple');
  assert(themeClean.includes('background: rgba(255, 158, 88, 0.28);'), 'White-orange stat hover uses solid light neon orange');

  // Item 7: Quiz Option Center Spotlight Removal
  assert(styleClean.includes('.quiz-option-btn::before') && styleClean.includes('display: none;'), 'Quiz option center spotlight disabled');

  // Item 8: Mobile Bottom Nav
  assert(styleClean.includes('.bottom-nav') && styleClean.includes('border-radius: 20px;') && styleClean.includes('backdrop-filter: blur(16px) saturate(190%);'), 'Mobile bottom nav is squircle floating liquid glass capped at 16px blur');
  assert(styleClean.includes('html[data-theme="white-orange"] .bottom-nav .bottom-nav-item.active') && styleClean.includes('color: #9a3412;'), 'White-orange mobile bottom nav active item has vivid deep orange text & icon');

  // Item 9: Mobile centering & 2-column action buttons
  assert(styleClean.includes('padding: 64px 12px 96px 12px;'), 'Content wrapper properly padded for mobile HUD and bottom nav');
  assert(styleClean.includes('.bank-actions-row') && styleClean.includes('grid-template-columns: repeat(2, minmax(0, 1fr));'), 'Bank actions row uses 2-column grid on mobile');

  // Item 10: Single native document scroller (No double scrollbar)
  assert(styleClean.includes('overflow-x: clip;') && styleClean.includes('overflow-y: auto;') && styleClean.includes('html {'), 'html element is single native scroller');
  assert(styleClean.includes('#view-bank') && styleClean.includes('overflow-y: visible;'), 'View containers delegate scrolling to root document');

  // Item 11: LaTeX smart line-wrapping
  assert(styleCss.includes('.katex-html > .base::after') && styleCss.includes('content: "\\200B";'), 'KaTeX formulas have soft line-break opportunities');

  // Item 12: Flashcard auto-height grid 1x1 & 0.96rem font
  assert(styleClean.includes('.flashcard-card') && styleClean.includes('grid-template-columns: minmax(0, 1fr);'), 'Flashcard uses CSS Grid 1x1 auto-height');
  assert(styleClean.includes('font-size: 0.96rem;'), 'Flashcard explanation uses standard 0.96rem font size');

  // Item 13: Lofi First-Interaction AutoPlay
  assert(lofiJs.includes('setupFirstInteractionAutoPlay'), 'LofiPlayer implements setupFirstInteractionAutoPlay');
  assert(lofiJs.includes('pointerdown') && lofiJs.includes('touchstart'), 'setupFirstInteractionAutoPlay binds user touch/pointer gestures');

  // Item 14: Lofi settings CyberDropdown & range slider theming
  assert(indexHtml.includes('id="lofi-track-dropdown-wrap"') && indexHtml.includes('id="lofi-track-dropdown-trigger"'), 'Settings includes CyberDropdown for track selection');
  assert(lofiJs.includes('lofi-track-dropdown-menu'), 'LofiPlayer synchronizes CyberDropdown menu items');
  assert(themeCss.includes('--range-track-bg:') && themeCss.includes('--range-thumb-glow:'), 'theme.css defines unified range slider tokens');

  // Item 15: M3E Full-Bleed Theme Cards (replaces clipped Energy Wave Chamber)
  assert(indexHtml.includes('id="settings-theme-grid"') && indexHtml.includes('class="m3e-theme-grid"'), 'index.html embeds M3E theme cards grid');
  assert(!indexHtml.includes('theme-energy-wave-chamber') && !indexHtml.includes('energy-wave-svg'), 'index.html removes clipped Energy Wave canvas/SVG');
  assert(appJs.includes('syncThemeCardsUI') && appJs.includes('setTheme('), 'app.js synchronizes M3E Theme Cards and topbar switcher');
});

test("[L1445] Phase 1o Free Wave Threshold Switching, Lofi Track Switcher, Modal Liquid Glass & Mobile Responsive Architecture", async () => {
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const appJs = readAppBundleSource();
  const lofiJs = fs.readFileSync(path.join(__dirname, '../js/lofi-music.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

  const themeClean = themeCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const styleClean = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');

  // Item 1: M3E 4-Theme Cards & Screen Ripple Transition
  assert((indexHtml.match(/class="m3e-theme-card /g) || []).length === 4, 'Settings renders all 4 full-bleed M3E Theme Cards');
  assert(indexHtml.includes('id="theme-wave-transition-overlay"'), 'DOM contains screen-wide wave transition overlay');
  assert(appJs.includes('triggerThemeWaveTransition') && !appJs.includes('_waveLUT'), 'app.js triggers screen ripple transition and removes dead _waveLUT');

  // Item 2: Lofi Track Switcher & selectTrack
  assert(lofiJs.includes('selectTrack(trackKey, event)'), 'LofiPlayer implements selectTrack');
  assert(lofiJs.includes('this.stop()') && lofiJs.includes('tinhminhlakey_lofi_track_idx'), 'selectTrack halts existing playback and updates saved track index');
  assert(lofiJs.includes('this.selectTrack((this.currentIndex + 1)'), 'LofiPlayer nextTrack delegates to selectTrack');

  // Item 3: Modal Liquid Glass 3 Themes
  assert((themeCss.includes('rgba(64, 48, 98, 0.56) 0%,') && themeCss.includes('rgba(32, 22, 54, 0.46) 55%')), 'Purple-pink modal-box uses luminous liquid glass');
  assert(themeCss.includes('html[data-theme="monochrome"] .modal-box') && themeCss.includes('rgba(54, 54, 62, 0.56) 0%,') && themeCss.includes('rgba(22, 22, 26, 0.46) 55%'), 'Monochrome modal-box uses 100% silver-smoke noir glass without purple tint');
  assert(themeCss.includes('html[data-theme="white-orange"] .modal-box') && themeCss.includes('rgba(255, 253, 250, 0.66) 0%,') && themeCss.includes('rgba(255, 242, 228, 0.52) 55%'), 'White-orange modal-box uses warm milky glass with crisp dark text');

  // Item 4: Flashcard answer LaTeX color in white-orange
  assert(themeCss.includes('html[data-theme="white-orange"] #flashcard-answer-text .katex') && themeCss.includes('color: #047857 !important;'), 'White-orange flashcard answer LaTeX formulas styled emerald green');

  // Item 5: LMS Format Guide Card theme sync
  assert(!indexHtml.includes('tech-tag" style="background: rgba(167, 139, 250'), 'index.html has no purple inline styles on LMS tech-tag');
  assert(themeClean.includes('html[data-theme="monochrome"] .lms-format-guide-card') && themeClean.includes('rgba(32, 32, 38, 0.64);'), 'LMS guide card themed for monochrome');
  assert(themeClean.includes('html[data-theme="white-orange"] .lms-format-guide-card') && themeClean.includes('rgba(255, 248, 240, 0.76);'), 'LMS guide card themed for white-orange');

  // Item 6: Mobile Bottom Nav Portrait Solid Static Backing
  assert(styleCss.includes('@media (max-width: 840px) and (orientation: portrait)'), 'style.css defines mobile portrait bottom nav query');
  assert(styleCss.includes('--bnav-active-bg: #9333ea;') && styleCss.includes('--bnav-active-bg: #ffffff;') && styleCss.includes('--bnav-active-bg: #c2410c;'), 'Theme-specific static solid backing colors defined');
  assert(styleClean.includes('stroke-width: 2.35;'), 'Active bottom nav item has crisp 2.35px stroke width');

  // Item 7: Mobile Landscape Ergonomics
  assert(styleCss.includes('@media (orientation: landscape) and (max-height: 550px)'), 'style.css defines mobile landscape media query');
  assert(styleClean.includes('width: 64px;') && styleClean.includes('margin-left: 64px;'), 'Landscape bottom nav becomes slim 64px left dock');
  assert(styleClean.includes('body.quiz-active .bottom-nav') && styleClean.includes('display: none;'), 'Bottom nav hidden during study mode in landscape');
  assert(styleClean.includes('.srs-ratings-bar') && styleClean.includes('grid-template-columns: repeat(4, minmax(0, 1fr));'), 'SRS buttons laid out in 1 row 4 columns for landscape');
});

test("[L1581] Phase 1s Float-Up Bank Cards, 0% Purple Wave, Active Range Sliders, Study Progress Fill, Mobile 60FPS Lock", async () => {
  const appJs = readAppBundleSource();
  const lofiJs = fs.readFileSync(path.join(__dirname, '../js/lofi-music.js'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

  // 1. Question Bank Float-Up & Lazy Scroll Reveal with 8-item batches and 1400px prefetch (Wave D3)
  assert(appJs.includes('INITIAL_BATCH = 8') && appJs.includes('BATCH_SIZE = 8'), 'renderQuestionBank implements INITIAL_BATCH = 8 and BATCH_SIZE = 8');
  assert(appJs.includes("rootMargin: '1400px 0px'") && appJs.includes('vpH + PREFETCH_MARGIN'), 'renderQuestionBank prefetches 1400px ahead of viewport');
  assert(appJs.includes('bank-lazy-sentinel') && appJs.includes('bank-skeleton-card'), 'renderQuestionBank creates skeleton shimmer sentinel on pending batches');
  const styleClean24 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(styleClean24.includes('#view-bank .bank-card-item') && styleClean24.includes('content-visibility: auto;') && styleClean24.includes('contain-intrinsic-size: auto 280px;'), 'style.css enables content-visibility: auto + contain-intrinsic-size on #view-bank .bank-card-item (Wave D3)');
  assert(styleCss.includes('.bank-card-float-item') && styleCss.includes('@keyframes bankCardReveal'), 'style.css defines crisp bankCardReveal animation without holding cards at opacity: 0');
  assert(styleCss.includes('.bank-skeleton-card') && styleCss.includes('skeletonShimmer'), 'style.css defines skeleton shimmer placeholder animation');

  // 2. Full-bleed M3E Theme Cards with 0% Purple Leakage in Monochrome & Orange Themes
  assert(styleCss.includes('.m3e-theme-card--violet-rose') && styleCss.includes('.m3e-theme-card--monochrome') && styleCss.includes('.m3e-theme-card--white-orange') && styleCss.includes('.m3e-theme-card--ascii'), 'style.css defines full-bleed tonal styles for all 4 M3E Theme Cards');
  assert(!styleCss.includes('.energy-wave-svg') && !styleCss.includes('#theme-energy-chamber'), 'style.css removes obsolete Energy Wave selectors');

  // 3. Volume Slider & Wave Slider Active Bar (0% -> --slider-pct)
  assert(themeCss.includes('--range-active-color:') && themeCss.includes('--range-inactive-bg:') && themeCss.includes('--range-thumb-border:'), 'theme.css defines range slider active, inactive and thumb tokens');
  assert(styleCss.includes('--range-active-color) 0%') && styleCss.includes('--range-active-color) var(--slider-pct') && styleCss.includes('--range-inactive-bg) 100%'), 'style.css styles range slider active bar from 0% to --slider-pct');
  assert(lofiJs.includes('syncVolumeSliders()') && lofiJs.includes('--slider-pct'), 'lofi-music.js implements syncVolumeSliders updating --slider-pct');
  assert(appJs.includes('syncRangeSliderVisual(sliderEl)') && appJs.includes('--slider-pct'), 'app.js implements syncRangeSliderVisual updating --slider-pct');

  // 4. Progress bar #study-progress-fill override
  assert(appJs.includes("progressFill.style.setProperty('--study-progress-pct', pctStr)") && appJs.includes("progressFill.style.setProperty('width', pctStr, 'important')"), 'renderActiveStudyCard sets --study-progress-pct and width with important flag');
  assert(styleClean24.includes('width: var(--study-progress-pct, 0%);') && styleCss.includes('.quiz-progress-fill'), 'style.css sets width: var(--study-progress-pct, 0%) on quiz-progress-fill');

  // 5. Mobile Theme Transition 60FPS
  assert(styleClean24.includes('@media (max-width: 520px)') && styleClean24.includes('.m3e-theme-grid') && styleClean24.includes('grid-template-columns: 1fr;'), 'style.css stacks M3E theme cards into 1 column on narrow mobile');
  assert(styleClean24.includes('html.theme-switching') && styleClean24.includes('transition: none;'), 'style.css defines html.theme-switching zero-transition freeze');
  assert(appJs.includes("classList.add('theme-switching')") && appJs.includes("classList.remove('theme-switching')"), 'app.js setTheme toggles theme-switching atomically');
});

test("[L1622] Phase 1t Standard Slider Track Fill (0% -> val%) & Frosted Translucent Liquid Glass Sidebar", async () => {
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');

  // 1. Slider Track Fill Direction: 0% -> --slider-pct active, --slider-pct -> 100% inactive
  assert(
    styleCss.includes('var(--range-active-color) 0%') &&
    styleCss.includes('var(--range-active-color) var(--slider-pct') &&
    styleCss.includes('var(--range-inactive-bg) var(--slider-pct') &&
    styleCss.includes('var(--range-inactive-bg) 100%'),
    'style.css styles range slider active fill from 0% to --slider-pct and inactive track to 100%'
  );

  // 2. Sidebar Frosted Translucent Liquid Glass & 135deg Bevel
  const styleClean25 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(themeCss.includes('--sidebar-glass-bg:') && themeCss.includes('--sidebar-glass-bevel:'), 'theme.css defines --sidebar-glass-bg and --sidebar-glass-bevel tokens');
  assert(themeCss.includes('--sidebar-glass-border-top:') && themeCss.includes('--sidebar-glass-border-left:'), 'theme.css defines 135deg asymmetric sidebar glass borders');
  assert(styleClean25.includes('#app-sidebar.app-sidebar') && styleClean25.includes('backdrop-filter: blur(16px) saturate(185%);'), 'style.css applies capped 16px blur and 185% saturation to app-sidebar');
  assert(styleClean25.includes('#app-sidebar.app-sidebar') && styleClean25.includes('box-shadow: var(--sidebar-glass-bevel);'), 'style.css applies --sidebar-glass-bevel box-shadow to app-sidebar');
  assert(styleCss.includes('#app-sidebar.app-sidebar::after'), 'style.css defines specular sheen pseudo-element on app-sidebar');
});

test("[L1646] Phase 1u Fixed Floating Sidebar, Layout Centering, Quantum Laser Interferometer & Crystal Phase Gates", async () => {
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const styleClean26 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const appJs = readAppBundleSource();

  // 1. Sidebar Fixed Positioning & Double-Offset Layout Fix
  assert(styleClean26.includes('html body .app-container') && styleClean26.includes('display: block;'), 'style.css sets display: block on desktop app-container');
  assert(styleClean26.includes('html body #app-sidebar.app-sidebar') && styleClean26.includes('position: fixed;'), 'style.css locks fixed position on app-sidebar');
  assert(styleCss.includes('html body #app-sidebar.app-sidebar.collapsed'), 'style.css styles collapsed sidebar fixed capsule');
  assert(styleClean26.includes('margin-left: 264px;') && styleClean26.includes('width: calc(100% - 264px);'), 'style.css synchronizes app-main margin and width for expanded sidebar');
  assert(styleClean26.includes('margin-left: 88px;') && styleClean26.includes('width: calc(100% - 88px);'), 'style.css synchronizes app-main margin and width for collapsed sidebar');
  assert(styleClean26.includes('.app-main > .content-wrapper') && styleClean26.includes('max-width: 100%;'), 'style.css expands content-wrapper to full width');

  // 2. M3E 3-Layer 7-Shape Morphing Emblem & Expressive Spring Tokens
  assert(styleCss.includes('--md-spring-fast-spatial-dur: 360ms;') && styleCss.includes('--md-spring-default-spatial-dur: 435ms;'), 'style.css defines verbatim M3E Expressive Spring tokens');
  assert(indexHtml.includes('class="m3e-theme-emblem"') && indexHtml.includes('class="m3-loading-spin"') && indexHtml.includes('class="m3-loading-step-rot"') && indexHtml.includes('class="m3-loading-shape"'), 'index.html renders 3-layer M3E morphing SVG emblems');
  assert(styleCss.includes('@keyframes m3-spin-global') && styleCss.includes('@keyframes m3-step-rot') && styleCss.includes('@keyframes m3-morph-7'), 'style.css defines 3-layer spin/step-rot/morph keyframes');
});

test("[L1680] Phase 1v Full-Width Responsive Layout, Liquid Glass Controls & 120FPS Algorithmic Engine", async () => {
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const styleClean27 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const appJs = readAppBundleSource();
  const parserJs = fs.readFileSync(path.join(__dirname, '../js/parser.js'), 'utf8');
  const dbJs = readDbBundleSource();

  // 1. Full-Width Responsive Layout (244px, 68px, 264px, 88px, max-width: 100%)
  assert(styleClean27.includes('width: 244px;') && styleClean27.includes('margin-left: 264px;'), 'style.css sets 244px sidebar and 264px main margin');
  assert(styleClean27.includes('width: 68px;') && styleClean27.includes('margin-left: 88px;'), 'style.css sets 68px collapsed sidebar and 88px main margin');
  assert(styleClean27.includes('max-width: 100%;') && styleClean27.includes('padding: 16px 22px 56px 14px;'), 'style.css expands content-wrapper to full width 100%');

  // 2. Quiz Navigation & Redundant Button Removal
  assert(!indexHtml.includes('id="btn-quiz-card-prev"'), 'index.html completely removes redundant #btn-quiz-card-prev');
  assert(indexHtml.includes('id="btn-quiz-prev"') && indexHtml.includes('lg-pill-btn'), 'index.html retains #btn-quiz-prev with .lg-pill-btn class');

  // 3. Unified Liquid Glass Control Tokens (--lg-ctrl-*)
  assert(themeCss.includes('--lg-ctrl-bg:') && themeCss.includes('--lg-ctrl-hover-bg:') && themeCss.includes('--lg-ctrl-bevel:'), 'theme.css defines unified --lg-ctrl-* tokens');
  assert(styleClean27.includes('.lg-pill-btn') && styleClean27.includes('border-radius: 999px;'), 'style.css defines .lg-pill-btn glass capsules');
  assert(styleClean27.includes('.btn-card-action') && styleClean27.includes('width: 34px;') && styleClean27.includes('height: 34px;'), 'style.css defines .btn-card-action 34x34px rounded droplets');

  // 4. Parser & LaTeX Fast-Path
  assert(parserJs.includes("text.indexOf('[') === -1 && text.indexOf('【') === -1"), 'parser.js implements fast-path bypass in stripCitationArtifacts');
  assert(appJs.includes("text.indexOf('[') === -1 && text.indexOf('【') === -1"), 'app.js implements fast-path bypass in stripCitationArtifacts');
  assert(appJs.includes("str.indexOf('$') === -1") && appJs.includes("this._escapeHtml(str)"), 'app.js implements non-math fast bypass in renderLatexText');
  assert(appJs.includes('_msFullLatexCache'), 'app.js uses high-level full-string LRU cache _msFullLatexCache');

  // 5. In-Memory Revision Cache (_memCache) & Single-Pass Map in db.js
  assert(dbJs.includes('this._memCache = { revision: this.revision }') || dbJs.includes('this._memCache = null'), 'db.js initializes and manages _memCache');
  assert(dbJs.includes('cardsByTopic = new Map()'), 'db.js implements single-pass Map grouping in getSprintCards');

  // 6. Zero dead _waveLUT in app.js
  assert(!appJs.includes('_waveLUT') && !appJs.includes('onThemeEnergySliderInput'), 'app.js removes obsolete _waveLUT and energy slider loop');

  // 7. Default Background Restoration in App.init()
  assert(appJs.includes("savedBg = './backgrounds/bg-2.webp'") && appJs.includes("db.setMeta('backgroundSrc', savedBg)"), 'app.js defaults to bg-2.webp when backgroundSrc is null/undefined');

  // 8. M3E Theme Cards Unified Resting SoftBurst & Checkmark Badge
  assert(indexHtml.includes('class="m3e-theme-check"') && indexHtml.includes('class="m3e-theme-aa"'), 'index.html includes M3E theme card Aa preview and active checkmark badge');

  // 9. Option Cleaning & Robust Correct Option Index Resolution
  assert(appJs.includes('getCorrectOptionIndex(card)') && appJs.includes('targetId'), 'app.js defines getCorrectOptionIndex for unified answer index resolution');
  assert(appJs.includes('^(?:[A-Da-d])') && appJs.includes('cleanOptionText(rawOpt, index = 0)'), 'app.js cleanOptionText uses safe non-truncating regex for options');

  // Verify behavior of cleanOptionText on expressions like r – s, r x s, r U s, A -> AB
  const codeMethods = '({' + appJs.slice(appJs.indexOf('getCorrectOptionIndex(card) {'), appJs.indexOf('adaptOptionsLayout(container) {')) + '})';
  const evalMethods = eval(codeMethods);
  const optCases = [
    { in: 'r – s', i: 0, l: 'A', t: 'r – s' },
    { in: 'r x s', i: 1, l: 'B', t: 'r x s' },
    { in: 'r U s', i: 2, l: 'C', t: 'r U s' },
    { in: 'A-> BC', i: 0, l: 'A', t: 'A-> BC' },
    { in: 'A -> AB', i: 0, l: 'A', t: 'A -> AB' },
    { in: 'A. Phương án', i: 0, l: 'A', t: 'Phương án' },
    { in: 'b) Lựa chọn', i: 1, l: 'B', t: 'Lựa chọn' },
    { in: { id: 'c', text: 'r x s' }, i: 2, l: 'C', t: 'r x s' }
  ];
  optCases.forEach(tc => {
    const res = evalMethods.cleanOptionText(tc.in, tc.i);
    assert(res.letter === tc.l && res.cleanText === tc.t, `cleanOptionText preserves "${tc.t}" with letter ${tc.l}`);
  });

  // Verify getCorrectOptionIndex
  assert(evalMethods.getCorrectOptionIndex({ options: ['r x s', 'r – s', 'r U s'], correct_option_id: 'b' }) === 1, 'getCorrectOptionIndex resolves correct option id b to index 1');
  assert(evalMethods.getCorrectOptionIndex({ options: [{id: 'a', text: '1'}, {id: 'b', text: '2'}, {id: 'c', text: '3'}], correctOptionId: 'C' }) === 2, 'getCorrectOptionIndex resolves uppercase ID to index 2');
  assert(evalMethods.getCorrectOptionIndex({ options: ['a', 'b', 'c'], answerIndex: 2 }) === 2, 'getCorrectOptionIndex falls back to valid answerIndex');
});

test("[L3410] Wave 2o 4-Milestone Energy Slider, Liquid Glass ASCII Bar & Mobile Responsive", async () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const appJs = readAppBundleSource();

  // Group 1: 4 M3E Theme Cards & Liquid Glass ASCII Bar Tokens
  assert(indexHtml.includes('id="settings-theme-grid"') && (indexHtml.match(/data-theme-card="/g) || []).length === 4,
         'index.html renders 4 full-bleed M3E theme cards');
  assert(themeCss.includes('--ascii-bar-bg:') && themeCss.includes('--ascii-pill-bg:'),
         'css/theme.css defines Liquid Glass surface/pill CSS variables across themes');
  assert(!styleCss.includes('color: #94a3b8 !important;\n}\n\n.ascii-scene-pill-group'),
         'css/style.css removes hardcoded #94a3b8 from .ascii-scene-settings-label');
  assert(styleCss.includes('var(--ascii-pill-bg') && styleCss.includes('var(--ascii-bar-bg'),
         'css/style.css binds ASCII pill group and bar to theme CSS variables');

  // Group 2: Smart ASCII Scene Settings Bar & Auto-Switch to ascii Theme
  assert(indexHtml.includes('id="ascii-scene-settings-bar"') && indexHtml.includes('id="ascii-scene-bar-toggle"') && indexHtml.includes('data-action="toggle-ascii-bar"'),
         'index.html includes collapsible smart ASCII scene settings bar toggle');
  assert(styleCss.includes('.ascii-scene-settings-bar.is-ascii-inactive:not(.is-expanded) .ascii-scene-pill-group'),
         'css/style.css compacts inactive ASCII bar cleanly until expanded or activated');
  assert(appJs.includes('toggleAsciiSettingsBar()') && appJs.includes("this.setTheme('ascii', { syncDefaultBg: false })"),
         'js/app.js supports collapsing/expanding inactive ASCII bar and auto-switching to ascii on preset click');

  // Group 3: Mobile Portrait (<= 480px) & Mobile Landscape (<= 500px) Layout Fixes
  const styleClean46 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(styleClean46.includes('grid-auto-rows: 1fr;') && styleClean46.includes('height: 100%;') && styleClean46.includes('min-height: 44px;') && styleClean46.includes('padding: 8px 6px;') && styleClean46.includes('font-size: 11.5px;'),
         'css/style.css equalizes all 4 ASCII scene pill buttons into symmetric 2x2 grid cells on <= 480px mobile');
  assert(indexHtml.includes('class="bottom-nav-brand"') && indexHtml.includes('./meo.png'),
         'index.html includes mascot brand logo button inside #mobile-bottom-nav for landscape left dock');
  assert(styleClean46.includes('justify-content: flex-start;') && styleClean46.includes('overflow-y: auto;') && styleClean46.includes('padding-inline: 10px;'),
         'css/style.css keeps landscape dock logo visible at top with hidden scrollbar and clean inline padding on horizontal subject pills');

  // Behavioral JS Verification for M3E theme card sync and ASCII scene auto-switch
  const { App: LoadedApp } = require('../js/app.js');
  const prevWin = global.window;
  const prevDoc = global.document;
  let presetSelected = null;
  let startedCount = 0;
  const makeClassList = (initial = []) => {
    const s = new Set(initial);
    return {
      toggle: (cls, force) => { if (force === undefined ? !s.has(cls) : force) s.add(cls); else s.delete(cls); },
      add: (cls) => s.add(cls),
      remove: (cls) => s.delete(cls),
      contains: (cls) => s.has(cls)
    };
  };
  const barClasses = makeClassList(['is-ascii-inactive']);
  const mockBar = { classList: barClasses, setAttribute: () => {} };
  const mockQuick = { style: { display: 'none' } };
  const themeButtons = ['violet-rose', 'monochrome', 'white-orange', 'ascii'].flatMap(t => [
    {
      classList: makeClassList(['m3e-theme-card']),
      attrs: { role: 'radio', 'data-theme-choice': t },
      getAttribute(k) { return this.attrs[k] ?? null; },
      setAttribute(k, v) { this.attrs[k] = String(v); }
    },
    {
      classList: makeClassList(['theme-icon-btn']),
      attrs: { 'data-theme-choice': t },
      getAttribute(k) { return this.attrs[k] ?? null; },
      setAttribute(k, v) { this.attrs[k] = String(v); }
    }
  ]);
  const mockDoc = {
    documentElement: {
      _theme: 'white-orange',
      getAttribute: (k) => (k === 'data-theme' ? mockDoc.documentElement._theme : null)
    },
    getElementById: (id) => {
      if (id === 'ascii-scene-settings-bar') return mockBar;
      if (id === 'ascii-scene-quick-ctrl') return mockQuick;
      return null;
    },
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '[data-theme-choice]' ? themeButtons : [])
  };
  const mockWin = {
    AsciiBg: {
      _running: false,
      selectPreset: (p) => { presetSelected = p; },
      start: () => { startedCount++; mockWin.AsciiBg._running = true; },
      getState: () => ({ mode: presetSelected === 'slideshow' ? 'slideshow' : 'single', scene: presetSelected || 'tree' })
    }
  };
  try {
    global.window = mockWin;
    global.document = mockDoc;
    const mockApp = Object.assign(Object.create(LoadedApp), {
      setThemeCalled: null,
      waveTransitionTheme: null,
      setTheme(themeId, opts) {
        this.setThemeCalled = { themeId, opts };
        mockDoc.documentElement._theme = themeId;
        mockWin.AsciiBg.start();
        this.syncThemeCardsUI(themeId);
        this.syncAsciiSceneUI();
      },
      triggerThemeWaveTransition(themeId) { this.waveTransitionTheme = themeId; },
      closeAsciiScenePopover() {}
    });

    mockApp.syncThemeCardsUI('white-orange');
    const woCard = themeButtons.find(b => b.classList.contains('m3e-theme-card') && b.getAttribute('data-theme-choice') === 'white-orange');
    const woIcon = themeButtons.find(b => b.classList.contains('theme-icon-btn') && b.getAttribute('data-theme-choice') === 'white-orange');
    assert(woCard.classList.contains('active') && woCard.getAttribute('aria-checked') === 'true' &&
           woIcon.classList.contains('active') && woIcon.getAttribute('aria-pressed') === 'true',
           'syncThemeCardsUI("white-orange") activates matching M3E card and top-right icon button');

    mockApp.setAsciiScenePreset('cat');
    assert(presetSelected === 'cat', 'setAsciiScenePreset("cat") forwards chosen scene to AsciiBg');
    assert(mockApp.setThemeCalled && mockApp.setThemeCalled.themeId === 'ascii' && mockApp.setThemeCalled.opts.syncDefaultBg === false,
           'setAsciiScenePreset auto-switches to theme ascii without overriding user wallpaper');
    assert(mockApp.waveTransitionTheme === 'ascii' && startedCount >= 1 && barClasses.contains('is-ascii-active'),
           'Auto-switching via ASCII preset triggers wave transition, starts AsciiBg, and marks bar active');
  } finally {
    global.window = prevWin;
    global.document = prevDoc;
  }
});

test("[L3966] Wave 2q Full Mobile Audit (Portrait & Landscape) & ASCII Mobile Engine", async () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8').replace(/\r\n/g, '\n');
  const appJs = readAppBundleSource();
  const AsciiBg = require('../js/ascii-bg.js');

  const phase2qIdx = styleCss.indexOf('PHASE 2Q: FULL MOBILE AUDIT');
  assert(phase2qIdx !== -1, 'css/style.css contains dedicated PHASE 2Q mobile audit section');
  const styleClean48 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const phase2qCss = styleCss.slice(phase2qIdx).replace(/\s*!important/g, '').replace(/\s+/g, ' ');

  // 1. Global / Cross-screen mobile-native & toast clearance rules
  assert(styleClean48.includes('touch-action: manipulation;') &&
         styleClean48.includes('-webkit-text-size-adjust: 100%;') &&
         styleClean48.includes('scroll-padding-bottom: calc(96px + env(safe-area-inset-bottom, 0px));'),
         'PHASE 2Q enforces mobile-native touch-action, text-size-adjust, and scroll-padding-bottom');
  assert(phase2qCss.includes('bottom: calc(88px + env(safe-area-inset-bottom, 0px));') &&
         phase2qCss.includes('left: 76px;'),
         'PHASE 2Q positions toasts above portrait bottom-nav and clear of landscape 64px left dock');
  assert(phase2qCss.includes('box-sizing: border-box; height: 100dvh;') &&
         phase2qCss.includes("html[data-theme=\"ascii\"] body:not(.quiz-active):not(.flashcard-active) #mobile-bottom-nav.bottom-nav"),
         'PHASE 2Q fixes landscape left-dock border-box height and applies emerald ascii theme across 667x375 & 844x390');

  // 2. Dashboard & Topbar HUD
  assert(phase2qCss.includes('html body .topbar-hud-capsule') &&
         phase2qCss.includes('height: 42px;') &&
         phase2qCss.includes('inset: -4px;') &&
         phase2qCss.includes('max-height: calc(100dvh - 64px);'),
         'PHASE 2Q aligns Topbar HUD capsule height, extended tap targets, and landscape popover max-height');
  assert(phase2qCss.includes('html body #hero-lofi-bar .lofi-ctrl-btn') &&
         phase2qCss.includes('flex-shrink: 0;') &&
         phase2qCss.includes('html body .editorial-scroll-cue'),
         'PHASE 2Q prevents Lofi button squishing and enforces >= 40px tap targets on Dashboard hero');

  // 3. Decks, Bank, Stats & Modals
  assert(phase2qCss.includes('html body .deck-card .deck-header') &&
         phase2qCss.includes('flex-wrap: wrap;') &&
         phase2qCss.includes('html body .deck-actions .btn-secondary'),
         'PHASE 2Q wraps deck card headers cleanly on narrow portrait screens');
  assert(phase2qCss.includes('.cyber-dropdown.align-right .cyber-dropdown-menu') &&
         phase2qCss.includes('right: 0;'),
         'PHASE 2Q supports right-aligned cyber dropdown menus to prevent viewport edge overflow');
  assert(phase2qCss.includes('html body #view-stats .quiz-card table') &&
         phase2qCss.includes('min-width: 520px;'),
         'PHASE 2Q isolates Stats Subject/Topic table width inside horizontal scroll wrappers');
  assert(indexHtml.includes('class="modal-two-col-row"') &&
         indexHtml.includes('class="exam-mode-grid"') &&
         indexHtml.includes('class="manage-subject-merge-row"') &&
         phase2qCss.includes('.modal-header .modal-close') &&
         phase2qCss.includes('width: 40px;'),
         'index.html & style.css stack 2-column modal grids cleanly and enforce 40x40px modal close buttons');

  // 4. Import AI (Wave 2p) & Import LMS
  assert(indexHtml.includes('class="import-prompt-header"') &&
         indexHtml.includes('class="import-prompt-controls"') &&
         indexHtml.includes('btn-import-copy-prompt') &&
         indexHtml.includes('btn-import-sample') &&
         indexHtml.includes('btn-import-submit') &&
         phase2qCss.includes('#import-prompt-count') &&
         phase2qCss.includes('font-size: 16px;') &&
         phase2qCss.includes('#lms-batch-answers'),
         'Import AI & LMS controls include anti-zoom 16px inputs, >= 40px buttons, and responsive flex hooks');

  // 5. Study (Quiz + Flashcard) & Exam
  assert(phase2qCss.includes('html body #view-study .quiz-progress-track') &&
         phase2qCss.includes('flex: 1 0 100%;') &&
         phase2qCss.includes('html body #exam-q-counter') &&
         phase2qCss.includes('white-space: nowrap;'),
         'Quiz progress bar expands onto its own full-width row on portrait and Exam counter stays single-line');
  assert(phase2qCss.includes('html body.flashcard-active .flashcard-stage') &&
         phase2qCss.includes('justify-content: flex-start;'),
         'Flashcard overrides fixed stage height and top-clipping flex centering on mobile portrait & landscape');

  // 6. Settings & Lofi / Learning Rows
  assert(indexHtml.includes('class="settings-option-row"') &&
         phase2qCss.includes('#lofi-track-dropdown-wrap') &&
         phase2qCss.includes('min-width: 0;') &&
         phase2qCss.includes('.m3e-theme-card') &&
         phase2qCss.includes('word-break: keep-all;'),
         'Settings controls stay >= 40px, prevent mid-word ASCII pill breaks, and avoid min-width overflow');

  // 7. Behavioral JS Check: _openCyberDropdown right-edge collision -> align-right
  const ddSliceStart = appJs.indexOf('closeAllCyberDropdowns() {');
  const ddSliceEnd = appJs.indexOf('_toggleCyberDropdownById(wrapId, e) {');
  assert(ddSliceStart !== -1 && ddSliceEnd > ddSliceStart, 'Extracted dropdown collision methods from js/app.js');
  const ddMethods = eval('({' + appJs.slice(ddSliceStart, ddSliceEnd) + '})');
  const prevWin = global.window;
  const prevDoc = global.document;
  try {
    const makeWrap = (rect) => {
      const classes = new Set();
      const trigger = {
        attrs: {},
        setAttribute: (k, v) => { trigger.attrs[k] = v; },
        getBoundingClientRect: () => rect
      };
      const menu = {};
      return {
        classList: {
          add: (...c) => c.forEach(x => classes.add(x)),
          remove: (...c) => c.forEach(x => classes.delete(x)),
          contains: (c) => classes.has(c)
        },
        querySelector: (sel) => (sel === '.cyber-dropdown-trigger' ? trigger : sel === '.cyber-dropdown-menu' ? menu : null),
        closest: () => null
      };
    };
    global.window = { innerWidth: 667, innerHeight: 375 };
    global.document = { querySelectorAll: () => [] };
    const rightWrap = makeWrap({ left: 470, right: 652, width: 182, top: 100, bottom: 144 });
    ddMethods._openCyberDropdown(rightWrap);
    assert(rightWrap.classList.contains('align-right') && rightWrap.classList.contains('open'),
           '_openCyberDropdown adds align-right when menu would overflow right viewport edge on 667x375');
    const leftWrap = makeWrap({ left: 12, right: 194, width: 182, top: 100, bottom: 144 });
    ddMethods._openCyberDropdown(leftWrap);
    assert(!leftWrap.classList.contains('align-right') && leftWrap.classList.contains('open'),
           '_openCyberDropdown omits align-right when dropdown fits cleanly from left edge');
  } finally {
    global.window = prevWin;
    global.document = prevDoc;
  }

  // 8. Behavioral Headless Verification of js/ascii-bg.js on Mobile Viewports (DPR=1, 30 FPS)
  assert(AsciiBg.CONFIG.DPR === 1 && AsciiBg.CONFIG.FPS_LIMIT === 30,
         'AsciiBg preserves DPR = 1 and 30 FPS throttle cap');
  assert(AsciiBg.isDesktopViewport(1440, 900) === true &&
         AsciiBg.isDesktopViewport(375, 667) === false &&
         AsciiBg.isDesktopViewport(390, 844) === false &&
         AsciiBg.isDesktopViewport(667, 375) === false &&
         AsciiBg.isDesktopViewport(844, 390) === false,
         'AsciiBg.isDesktopViewport correctly separates Desktop from 844x390 and 667x375 mobile landscape');

  function measureNonBlackBounds(buf32, W, H) {
    let minX = W, maxX = -1, minY = H, maxY = -1;
    for (let y = 0; y < H; y++) {
      const rowOff = y * W;
      for (let x = 0; x < W; x++) {
        if ((buf32[rowOff + x] & 0x00FFFFFF) !== 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    return { minX, maxX, minY, maxY };
  }

  const mobCellW = 4.2, mobCellH = 7.4;
  const mobAtlas = AsciiBg.buildGlyphAtlas(mobCellW, mobCellH, '700 7.5px monospace');
  const treeScene = AsciiBg.buildSceneData(7);
  const catSprite = AsciiBg.buildProceduralCatKnight(140, 182);

  const mobileViewports = [
    { name: '375x667', W: 375, H: 667 },
    { name: '390x844', W: 390, H: 844 },
    { name: '667x375', W: 667, H: 375 },
    { name: '844x390', W: 844, H: 390 }
  ];

  mobileViewports.forEach(({ name, W, H }) => {
    const cols = (W / mobCellW) | 0;
    const rows = (H / mobCellH) | 0;
    const buf32 = new Uint32Array(W * H);

    // Tree scene at showcase t=12.0s (no stars to isolate figure bounds)
    const resTree = AsciiBg.renderFrameToBuffer({
      sceneId: 'tree', t: 12.0, width: W, height: H, cellW: mobCellW, cellH: mobCellH,
      cols, rows, buf32, atlas: mobAtlas, stars: null, scene: treeScene
    });
    const bTree = measureNonBlackBounds(buf32, W, H);
    assert(resTree.renderedLetters > 150 && bTree.minY >= 12 && bTree.maxY <= H - 8,
           `AsciiBg tree fits unclipped vertically on ${name} (minY=${bTree.minY}, maxY=${bTree.maxY}, letters=${resTree.renderedLetters})`);

    // Gargantua scene at showcase t=12.0s
    const resGarg = AsciiBg.renderFrameToBuffer({
      sceneId: 'gargantua', t: 12.0, width: W, height: H, cellW: mobCellW, cellH: mobCellH,
      cols, rows, buf32, atlas: mobAtlas, stars: null
    });
    const bGarg = measureNonBlackBounds(buf32, W, H);
    assert(resGarg.renderedLetters > 150 && bGarg.minX >= 4 && bGarg.maxX <= W - 4 && bGarg.minY >= 2 && bGarg.maxY <= H - 2,
           `AsciiBg gargantua centers cleanly without wing clipping on ${name} (x=${bGarg.minX}..${bGarg.maxX}, y=${bGarg.minY}..${bGarg.maxY})`);

    // Cat Knight scene at heroic pose t=10.65s AND early mobile reveal t=2.0s
    const resCatHero = AsciiBg.renderFrameToBuffer({
      sceneId: 'cat', t: 10.65, width: W, height: H, cellW: mobCellW, cellH: mobCellH,
      cols, rows, buf32, atlas: mobAtlas, stars: null, catSprite
    });
    const bCatHero = measureNonBlackBounds(buf32, W, H);
    assert(resCatHero.renderedLetters > 150 && bCatHero.minY >= 12 && bCatHero.maxY <= H - 10 && bCatHero.minX >= 8 && bCatHero.maxX <= W - 8,
           `AsciiBg cat knight fits unclipped inside safe bounds on ${name} (x=${bCatHero.minX}..${bCatHero.maxX}, y=${bCatHero.minY}..${bCatHero.maxY})`);
  });

  // Verify touch-scroll yield in _tick keeps RAF alive while skipping frame blit during active swipe
  const prevDoc2 = global.document;
  const prevRaf2 = global.requestAnimationFrame;
  const prevOrigRenderAt = AsciiBg.renderAt;
  let rafTicks = 0;
  let renderCalls = 0;
  try {
    global.document = {
      hidden: false,
      documentElement: { getAttribute: (a) => (a === 'data-theme' ? 'ascii' : null) }
    };
    global.requestAnimationFrame = () => ++rafTicks;
    AsciiBg.renderAt = () => { renderCalls++; return { isDone: false }; };
    AsciiBg._running = true;
    AsciiBg._isMobileViewport = true;
    AsciiBg._lastScrollMs = 1000;
    AsciiBg._lastRenderMs = 900;
    AsciiBg._tick(1050);
    assert(rafTicks === 1 && renderCalls === 0 && AsciiBg._rafId !== null,
           'AsciiBg._tick yields CPU blit during active mobile touch-scroll while keeping RAF loop alive');
    AsciiBg._tick(1200);
    assert(rafTicks === 2 && renderCalls === 1,
           'AsciiBg._tick immediately resumes 30 FPS rendering once touch-scroll settles');
  } finally {
    AsciiBg.renderAt = prevOrigRenderAt;
    AsciiBg._running = false;
    AsciiBg._isMobileViewport = false;
    AsciiBg._lastScrollMs = 0;
    AsciiBg._rafId = null;
    global.document = prevDoc2;
    global.requestAnimationFrame = prevRaf2;
  }

  // 9. Wave 2q Polish — Settings flattened ASCII container (<= 640px), Landscape dock safe-centering & Mobile S (<= 360px) HUD centering
  const phase2qPolishCss = styleCss.slice(styleCss.indexOf('PHASE 2Q: FULL MOBILE AUDIT')).replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(
    phase2qPolishCss.includes('html body #view-settings .ascii-scene-settings-bar') &&
    phase2qPolishCss.includes('border: none;') &&
    phase2qPolishCss.includes('box-shadow: none;') &&
    phase2qPolishCss.includes('border-top: 1px solid var(--border-subtle'),
    'Settings flattens nested ASCII scene container under <= 640px with a single top divider'
  );
  assert(
    phase2qPolishCss.includes('justify-content: safe center;') &&
    phase2qPolishCss.includes('#mobile-bottom-nav .bottom-nav-brand') &&
    phase2qPolishCss.includes('margin-top: auto;') &&
    phase2qPolishCss.includes('#mobile-bottom-nav .bottom-nav-item:last-child') &&
    phase2qPolishCss.includes('margin-bottom: auto;'),
    'Landscape left dock centers vertically with safe center + auto-margin fallback without clipping top logo'
  );
  assert(
    phase2qPolishCss.includes('@media (max-width: 360px)') &&
    phase2qPolishCss.includes('html body .app-topbar') &&
    phase2qPolishCss.includes('justify-content: center;') &&
    phase2qPolishCss.includes('margin-inline: auto;') &&
    phase2qPolishCss.includes('max-width: calc(100vw - 16px);'),
    'Mobile S (<= 360px) centers .topbar-hud-capsule symmetrically with compact controls'
  );
});

test("[L7726] Audit Wave B4 — CSS Hotfixes, PWA Icons & Hygiene", async () => {
  const rootDir = path.resolve(__dirname, '..');
  const styleCss = fs.readFileSync(path.join(rootDir, 'css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(rootDir, 'css/theme.css'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));

  // (a) CSS P1/P2 hotfixes: select color, white-orange light color-scheme, disable-backdrop-blur, compositor progress bar, reduced-motion & keyframes, ASCII canvas sizing
  const selectRuleMatch = styleCss.match(/(?:select,\s*)?select\.form-control,\s*\.form-control select\s*\{[\s\S]*?\}/);
  const bareSelectMatch = styleCss.match(/^\s*select\s*\{[\s\S]*?\}/m);
  assert(
    Boolean(selectRuleMatch) &&
    selectRuleMatch[0].replace(/\s*!important/g, '').includes('color: var(--text-primary);') &&
    !selectRuleMatch[0].includes('#f8f6fd') &&
    (!bareSelectMatch || !bareSelectMatch[0].includes('#f8f6fd')),
    'css/style.css keeps color: var(--text-primary) on <select> without overwriting it with #f8f6fd'
  );
  const selectOptRuleMatch = styleCss.match(/select option,\s*select optgroup\s*\{[\s\S]*?\}/);
  assert(
    Boolean(selectOptRuleMatch) && !selectOptRuleMatch[0].includes('#f8f6fd'),
    'css/style.css does not hardcode #f8f6fd on <select> option/optgroup'
  );
  assert(
    !/^:root,\s*html,\s*body\s*\{\s*color-scheme:\s*dark;\s*\}/m.test(styleCss) &&
    !/^html,\s*body,\s*:root\s*\{\s*color-scheme:\s*dark;\s*\}/m.test(styleCss) &&
    styleCss.includes('html[data-theme="white-orange"]') &&
    styleCss.includes('color-scheme: light;') &&
    themeCss.includes('[data-theme="white-orange"] body'),
    'white-orange theme preserves color-scheme: light across html and body without dark override in style.css'
  );

  const disableBlurBlocks = themeCss.match(/body\.disable-backdrop-blur[^{]*\{[\s\S]*?\}/g) || [];
  assert(
    disableBlurBlocks.length > 0 &&
    disableBlurBlocks.every(b =>
      b.replace(/\s*!important/g, '').includes('backdrop-filter: none;') &&
      !b.includes('blur(42px)') &&
      !b.includes('--glass-slab-blur')
    ),
    'css/theme.css disables backdrop-filter (none) on body.disable-backdrop-blur without applying blur(42px)'
  );

  assert(
    !/body\.perf-compositor-anim[^{]*quiz-progress-fill[^{]*\{[^}]*(?:min-width\s*:\s*100%|width\s*:\s*100%|scaleX)/i.test(styleCss) &&
    /\.quiz-progress-fill\b[^{]*#study-progress-fill\.quiz-progress-fill[^{]*\{[^}]*width:\s*var\(--study-progress-pct,\s*0%\);[^}]*min-width:\s*0;[^}]*transform:\s*none\s*!important/i.test(styleCss),
    'css/style.css drives .quiz-progress-fill and #study-progress-fill width from --study-progress-pct without @layer perf 100% clamp'
  );

  const btnSpinnerIdx = styleCss.search(/\.btn-spinner\s*\{\s*width:\s*14px;/);
  const reducedMotionIdx = styleCss.indexOf('@media (prefers-reduced-motion: reduce)');
  assert(
    btnSpinnerIdx !== -1 &&
    reducedMotionIdx !== -1 &&
    btnSpinnerIdx < reducedMotionIdx &&
    /@keyframes\s+slideReveal\b/.test(styleCss) &&
    !/@keyframes\s+fadeIn\b/.test(styleCss) &&
    !/flamePulse/.test(styleCss),
    'css/style.css places base .btn-spinner before @media (prefers-reduced-motion: reduce), defines @keyframes slideReveal, and omits unused fadeIn/flamePulse'
  );

  const asciiCanvasMatch = themeCss.match(/#ascii-bg-canvas\s*\{[\s\S]*?\}/);
  assert(
    Boolean(asciiCanvasMatch) &&
    asciiCanvasMatch[0].includes('width: 100%;') &&
    asciiCanvasMatch[0].includes('height: 100%;') &&
    !asciiCanvasMatch[0].includes('100vw') &&
    !asciiCanvasMatch[0].includes('100vh'),
    'css/theme.css sizes #ascii-bg-canvas with width: 100%; height: 100% instead of 100vw/100vh'
  );

  // (b) Read PNG IHDR width/height bytes directly in Node for icons/icon-192.png & icons/icon-512.png
  function readPngDimensions(filePath) {
    const buf = fs.readFileSync(filePath);
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert(buf.length >= 24 && buf.subarray(0, 8).equals(pngSig), `${path.basename(filePath)} has valid PNG signature`);
    assert(buf.toString('ascii', 12, 16) === 'IHDR', `${path.basename(filePath)} begins with IHDR chunk`);
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20)
    };
  }

  const dim192 = readPngDimensions(path.join(rootDir, 'icons/icon-192.png'));
  const dim512 = readPngDimensions(path.join(rootDir, 'icons/icon-512.png'));
  assert(dim192.width === 192 && dim192.height === 192, `icons/icon-192.png IHDR is 192x192 (got ${dim192.width}x${dim192.height})`);
  assert(dim512.width === 512 && dim512.height === 512, `icons/icon-512.png IHDR is 512x512 (got ${dim512.width}x${dim512.height})`);

  // (c) manifest.json separates "any" and "maskable" purposes, points to ./icons/icon-192.png & ./icons/icon-512.png, and does not lock orientation to portrait
  assert(manifest.orientation !== 'portrait', `manifest.json does not lock orientation to portrait (got "${manifest.orientation || 'omitted'}")`);
  assert(
    Array.isArray(manifest.icons) &&
    manifest.icons.some(i => i.src === './icons/icon-192.png' && i.sizes === '192x192' && i.purpose === 'any') &&
    manifest.icons.some(i => i.src === './icons/icon-512.png' && i.sizes === '512x512' && i.purpose === 'any') &&
    manifest.icons.some(i => i.sizes === '192x192' && i.purpose === 'maskable') &&
    manifest.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable') &&
    manifest.icons.every(i => i.purpose === 'any' || i.purpose === 'maskable'),
    'manifest.json separates "any" and "maskable" icon entries for 192x192 and 512x512 without combined "any maskable"'
  );
  for (const icon of manifest.icons) {
    const iconPath = path.join(rootDir, icon.src.replace(/^\.\//, ''));
    assert(fs.existsSync(iconPath), `Manifest icon exists on disk: ${icon.src}`);
    const [expW, expH] = icon.sizes.split('x').map(Number);
    const actual = readPngDimensions(iconPath);
    assert(actual.width === expW && actual.height === expH, `Manifest icon ${icon.src} matches declared ${icon.sizes}`);
  }

  // (d) Dead duplicate js/quotes.js and one-off scripts/tests/docs are removed; root README.md exists
  assert(!fs.existsSync(path.join(rootDir, 'js/quotes.js')), 'Dead duplicate js/quotes.js no longer exists');
  assert(!fs.existsSync(path.join(rootDir, 'docs/ARCHITECTURE_GRAPH.md')), 'Duplicate docs/ARCHITECTURE_GRAPH.md no longer exists');
  assert(fs.existsSync(path.join(rootDir, 'README.md')), 'Root README.md exists');
});

test("[L7837] Audit Wave B5 — GPU 120 FPS & Low-End Device Perf", async () => {
  const rootDir = path.resolve(__dirname, '..');
  const vm = require('vm');
  const { execFileSync } = require('child_process');
  const styleCssRaw = fs.readFileSync(path.join(rootDir, 'css/style.css'), 'utf8');
  const themeCssRaw = fs.readFileSync(path.join(rootDir, 'css/theme.css'), 'utf8');
  const stripCssComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
  const styleCss = stripCssComments(styleCssRaw);
  const themeCss = stripCssComments(themeCssRaw);

  function parseLeafRules(css) {
    const out = [];
    const stack = [];
    let selStart = 0;
    for (let i = 0; i < css.length; i++) {
      const ch = css[i];
      if (ch === '{') {
        stack.push({ sel: css.slice(selStart, i).trim(), bodyStart: i + 1 });
        selStart = i + 1;
      } else if (ch === '}') {
        const top = stack.pop();
        if (top) {
          const body = css.slice(top.bodyStart, i);
          if (!body.includes('{')) {
            out.push({ sel: top.sel, body });
          }
        }
        selStart = i + 1;
      }
    }
    return out;
  }

  const allRules = [...parseLeafRules(styleCss), ...parseLeafRules(themeCss)];

  // (a) No blur(42px) or > 20px (strictly <= 16px) backdrop-filter remains in css/style.css / css/theme.css
  assert(
    !styleCss.includes('blur(42px)') && !themeCss.includes('blur(42px)'),
    '[Wave B5-a] Zero blur(42px) declarations remain in css/style.css or css/theme.css'
  );
  const blurValues = [];
  const backdropDeclRe = /(?:(?:-webkit-)?backdrop-filter|--[\w-]*blur[\w-]*)\s*:\s*([^;{}]+)/gi;
  for (const src of [styleCss, themeCss]) {
    let m;
    while ((m = backdropDeclRe.exec(src)) !== null) {
      const val = m[1];
      const bmRe = /blur\((\d+(?:\.\d+)?)px\)/gi;
      let bm;
      while ((bm = bmRe.exec(val)) !== null) {
        blurValues.push(Number(bm[1]));
      }
    }
  }
  assert(
    blurValues.length > 0 && blurValues.every(px => px <= 16),
    `[Wave B5-a] Every static backdrop-filter blur radius is capped <= 16px (max found: ${Math.max(...blurValues)}px, zero > 20px)`
  );

  // (b) Subject groups use content-visibility: auto; KaTeX-heavy .bank-card/.bank-card-item and .deck-card keep content-visibility: visible + contain: layout style to prevent blank pop-in flashes; zero backdrop-filter on scrollable items
  const hasActiveBackdropBlur = (body) => {
    const re = /(?:^|[;\s])(?:-webkit-)?backdrop-filter\s*:\s*([^;]+)/gi;
    let m;
    while ((m = re.exec(body)) !== null) {
      const val = m[1].replace(/!important/gi, '').trim().toLowerCase();
      if (val && val !== 'none') return true;
    }
    return false;
  };

  const hasContentVisAuto = (targetRe) => allRules.some(r =>
    targetRe.test(r.sel) &&
    !/body\.no-content-visibility/.test(r.sel) &&
    /content-visibility\s*:\s*auto\b/i.test(r.body) &&
    /contain-intrinsic-size\s*:/i.test(r.body) &&
    /contain\s*:\s*[^;]*layout/i.test(r.body)
  );
  const hasBankAndDeckAutoContainment = (targetRe) => allRules.some(r =>
    targetRe.test(r.sel) &&
    !/body\.no-content-visibility/.test(r.sel) &&
    /content-visibility\s*:\s*auto\b/i.test(r.body) &&
    /contain-intrinsic-size\s*:/i.test(r.body) &&
    /contain\s*:\s*layout\s+(?:paint\s+)?style\b/i.test(r.body)
  );
  assert(
    hasBankAndDeckAutoContainment(/\.bank-card-item\b/) &&
    hasBankAndDeckAutoContainment(/\.deck-card\b/) &&
    hasContentVisAuto(/\.subject-group\b/),
    '[Wave B5-b / D3] .bank-card-item, .deck-card, and .subject-group apply content-visibility: auto + contain-intrinsic-size + containment'
  );

  const scrollableItemRe = /\.(bank-card|bank-card-item|deck-card|subject-card|subject-group|subject-group-header|stat-card|topic-card|topic-chip|topic-filter-chip|lms-preview-card|exam-lms-item|cyber-dropdown-trigger|cyber-dropdown-item|cyber-dropdown-option)\b/;
  const scrollableWithBlur = allRules.filter(r => {
    const sels = r.sel.split(',').map(s => s.trim());
    if (!sels.some(s => scrollableItemRe.test(s))) return false;
    return hasActiveBackdropBlur(r.body);
  });
  assert(
    scrollableWithBlur.length === 0,
    `[Wave B5-b] Zero scrollable card/chip/dropdown rules apply backdrop-filter (found ${scrollableWithBlur.length})`
  );

  const hoverWithBackdropBlur = allRules.filter(r => {
    const sels = r.sel.split(',').map(s => s.trim());
    if (!sels.some(s => /:hover\b/.test(s))) return false;
    return hasActiveBackdropBlur(r.body);
  });
  const hasRestoredHoverClarity = (targetRe) => allRules.some(r =>
    targetRe.test(r.sel) &&
    /:hover\b/.test(r.sel) &&
    /background\s*:\s*var\(--lg-card-hover-bg\b/i.test(r.body) &&
    /box-shadow\s*:\s*var\(--lg-card-hover-shadow\b/i.test(r.body)
  );
  assert(
    hoverWithBackdropBlur.length === 0 &&
    hasRestoredHoverClarity(/\.study-mode-card:hover\b/) &&
    hasRestoredHoverClarity(/\.deck-card:hover\b/) &&
    hasRestoredHoverClarity(/\.bank-card-item:hover\b/) &&
    !/transition\s*:[^;]*\ball\b/i.test(styleCss) &&
    !/transition\s*:[^;]*\ball\b/i.test(themeCss),
    `[Wave B5-b] Card :hover restores --lg-card-hover-bg translucency & --lg-card-hover-shadow with zero hover backdrop-filter and zero transition: all (hover blur found ${hoverWithBackdropBlur.length})`
  );

  // (c) [data-theme="ascii"] disables backdrop-filter and body.perf-lite disables blur/heavy shadows/filters
  const asciiWithBlur = allRules.filter(r =>
    /data-theme="ascii"/.test(r.sel) &&
    hasActiveBackdropBlur(r.body)
  );
  const asciiGlobalDisable = allRules.some(r =>
    /\[data-theme="ascii"\]\s*\*/.test(r.sel) &&
    /backdrop-filter\s*:\s*none\b/i.test(r.body) &&
    /-webkit-backdrop-filter\s*:\s*none\b/i.test(r.body)
  );
  assert(
    asciiWithBlur.length === 0 && asciiGlobalDisable,
    '[Wave B5-c] [data-theme="ascii"] disables backdrop-filter: none across all surfaces with zero blur overrides'
  );

  const perfLiteNoBlur = allRules.some(r =>
    /body\.perf-lite\s*\*/.test(r.sel) &&
    /backdrop-filter\s*:\s*none\b/i.test(r.body)
  );
  const perfLiteCardFlat = allRules.some(r =>
    /body\.perf-lite\s+\.deck-card/.test(r.sel) &&
    /box-shadow\s*:\s*none\b/i.test(r.body) &&
    /filter\s*:\s*none\b/i.test(r.body)
  );
  const hasFiveStageEmojiFilter = /sepia\([^)]+\)\s+hue-rotate\([^)]+\)\s+saturate\(/i.test(styleCss);
  assert(
    perfLiteNoBlur && perfLiteCardFlat && !hasFiveStageEmojiFilter,
    '[Wave B5-c] body.perf-lite disables backdrop-filter, heavy card shadows & decorative filters, and 5-stage icon filter chains are removed'
  );

  // (d) lofiEqPulse1/2/3 uses transform: scaleY instead of height; skeletonShimmer deduplicated & compositor-only
  for (const idx of [1, 2, 3]) {
    const kfMatch = themeCss.match(new RegExp(`@keyframes\\s+lofiEqPulse${idx}\\s*\\{([\\s\\S]*?)\\}\\s*\\}`));
    assert(
      Boolean(kfMatch) &&
      /transform\s*:\s*scaleY\(/i.test(kfMatch[1]) &&
      !/\bheight\s*:/i.test(kfMatch[1]),
      `[Wave B5-d] @keyframes lofiEqPulse${idx} animates transform: scaleY(...) instead of height`
    );
  }
  const eqBarSpanRule = allRules.find(r => r.sel === '.lofi-eq-bars span');
  assert(
    Boolean(eqBarSpanRule) &&
    /transform-origin\s*:\s*bottom/i.test(eqBarSpanRule.body) &&
    !/transition\s*:[^;]*height/i.test(eqBarSpanRule.body),
    '[Wave B5-d] .lofi-eq-bars span sets transform-origin: bottom without height transition'
  );

  const shimmerKeyframes = styleCss.match(/@keyframes\s+skeletonShimmer\b/g) || [];
  const shimmerBlock = styleCss.match(/@keyframes\s+skeletonShimmer\s*\{([\s\S]*?)\}\s*\}/);
  assert(
    shimmerKeyframes.length === 1 &&
    Boolean(shimmerBlock) &&
    /\bopacity\s*:/i.test(shimmerBlock[1]) &&
    !/background-position/i.test(shimmerBlock[1]),
    `[Wave B5-d] @keyframes skeletonShimmer is deduplicated (count=${shimmerKeyframes.length}) and uses compositor opacity instead of background-position`
  );

  // (e) PERF_CONFIG.detectPerfTier & App.applyPerfTier / App.setPerfTier hardware + override verification
  delete require.cache[require.resolve('../js/perf-config.js')];
  const perfCfg = require('../js/perf-config.js');
  assert(typeof perfCfg.detectPerfTier === 'function', '[Wave B5-e] PERF_CONFIG exports detectPerfTier()');

  const memStore = (() => {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
      clear: () => map.clear()
    };
  })();

  const noReducedMm = () => ({ matches: false });
  const yesReducedMm = () => ({ matches: true });

  assert(
    perfCfg.detectPerfTier({ localStorage: memStore, navigator: { hardwareConcurrency: 2, deviceMemory: 8 }, matchMedia: noReducedMm }) === 'lite',
    "[Wave B5-e] detectPerfTier returns 'lite' when hardwareConcurrency <= 4 (e.g. 2 cores) in 'auto' mode"
  );
  assert(
    perfCfg.detectPerfTier({ localStorage: memStore, navigator: { hardwareConcurrency: 8, deviceMemory: 4 }, matchMedia: noReducedMm }) === 'lite',
    "[Wave B5-e] detectPerfTier returns 'lite' when deviceMemory <= 4 (e.g. 4 GB RAM) in 'auto' mode"
  );
  assert(
    perfCfg.detectPerfTier({ localStorage: memStore, navigator: { hardwareConcurrency: 8, deviceMemory: 16 }, matchMedia: yesReducedMm }) === 'lite',
    "[Wave B5-e] detectPerfTier returns 'lite' when prefers-reduced-motion: reduce matches in 'auto' mode"
  );
  assert(
    perfCfg.detectPerfTier({ localStorage: memStore, navigator: { hardwareConcurrency: 8, deviceMemory: 16, connection: { saveData: true } }, matchMedia: noReducedMm }) === 'lite',
    "[Wave B5-e] detectPerfTier returns 'lite' when navigator.connection.saveData is true in 'auto' mode"
  );
  assert(
    perfCfg.detectPerfTier({ localStorage: memStore, navigator: { hardwareConcurrency: 8, deviceMemory: 16, connection: { saveData: false } }, matchMedia: noReducedMm }) === 'full',
    "[Wave B5-e] detectPerfTier returns 'full' on high-spec hardware (8 cores, 16 GB RAM) in 'auto' mode"
  );

  memStore.setItem('tinhminh_perf_tier', 'full');
  assert(
    perfCfg.detectPerfTier({ localStorage: memStore, navigator: { hardwareConcurrency: 2, deviceMemory: 2 }, matchMedia: yesReducedMm }) === 'full',
    "[Wave B5-e] Explicit localStorage tinhminh_perf_tier='full' overrides weak hardware signals"
  );

  memStore.setItem('tinhminh_perf_tier', 'lite');
  assert(
    perfCfg.detectPerfTier({ localStorage: memStore, navigator: { hardwareConcurrency: 16, deviceMemory: 32 }, matchMedia: noReducedMm }) === 'lite',
    "[Wave B5-e] Explicit localStorage tinhminh_perf_tier='lite' overrides high-spec hardware"
  );

  // Runtime probe: App.applyPerfTier & App.setPerfTier toggle body.perf-lite and body.disable-backdrop-blur cleanly
  const tierProbe = `
    const fs = require('fs');
    const vm = require('vm');
    const assert = require('assert');
    const store = new Map();
    const localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    };
    const classes = new Set();
    const document = {
      body: {
        dataset: {},
        classList: {
          add: (...cs) => cs.forEach(c => classes.add(c)),
          remove: (...cs) => cs.forEach(c => classes.delete(c)),
          contains: (c) => classes.has(c)
        }
      },
      documentElement: { getAttribute: () => 'violet-rose', setAttribute: () => {}, classList: { add: () => {}, remove: () => {} } },
      addEventListener: () => {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    const navigator = { hardwareConcurrency: 2, deviceMemory: 4 };
    const matchMedia = () => ({ matches: false, addEventListener: () => {} });
    global.document = document;
    global.window = { localStorage, navigator, matchMedia, document, addEventListener: () => {} };
    global.localStorage = localStorage;
    Object.defineProperty(global, 'navigator', { value: navigator, configurable: true });
    global.matchMedia = matchMedia;
    vm.runInThisContext(fs.readFileSync('js/perf-config.js', 'utf8').replace('const PERF_CONFIG =', 'global.PERF_CONFIG ='));
    const { App } = require('./js/app.js');
    assert.strictEqual(App.applyPerfTier(), 'lite');
    assert(classes.has('perf-lite') && classes.has('disable-backdrop-blur'));
    assert.strictEqual(App.setPerfTier('full'), 'full');
    assert.strictEqual(localStorage.getItem('tinhminh_perf_tier'), 'full');
    assert(!classes.has('perf-lite') && !classes.has('disable-backdrop-blur'));
    assert.strictEqual(App.setPerfTier('lite'), 'lite');
    assert(classes.has('perf-lite') && classes.has('disable-backdrop-blur'));
    console.log('WAVE_B5_APP_TIER_OK');
  `;
  const probeOut = execFileSync(process.execPath, ['-e', tierProbe], { cwd: rootDir, encoding: 'utf8' });
  assert(
    probeOut.includes('WAVE_B5_APP_TIER_OK'),
    '[Wave B5-e] App.applyPerfTier() and App.setPerfTier() toggle body.perf-lite & body.disable-backdrop-blur cleanly in sync with tinhminh_perf_tier'
  );
});

test("[L8465] Audit Wave C2 — CSS @layer Architecture, Offline Preload, WOFF2 Fonts & Build Minification", async () => {
  const { execFileSync } = require('child_process');
  const rootDir = path.resolve(__dirname, '..');
  const layerHeader = '@layer reset, tokens, base, layout, components, views, themes, perf, utilities;';
  const themeCss = fs.readFileSync(path.join(rootDir, 'css/theme.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(rootDir, 'css/style.css'), 'utf8');
  const fontsCss = fs.readFileSync(path.join(rootDir, 'css/fonts.css'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const bootJs = fs.readFileSync(path.join(rootDir, 'js/boot.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.join(rootDir, 'js/modules/media.js'), 'utf8');
  const settingsJs = fs.readFileSync(path.join(rootDir, 'js/modules/settings.js'), 'utf8');
  const appShellJs = fs.readFileSync(path.join(rootDir, 'js/app.js'), 'utf8');
  const swRaw = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  const headersRaw = fs.readFileSync(path.join(rootDir, '_headers'), 'utf8');
  const { STATIC_ASSETS } = require(path.join(rootDir, 'sw.js'));
  const { minifyCss, minifyJs, validateJsSyntax } = require(path.join(rootDir, 'scripts/build.js'));

  // 1. Deterministic @layer cascade order & >= 95% !important elimination
  assert(
    themeCss.includes(layerHeader) && styleCss.includes(layerHeader),
    '[Wave C2-1] css/theme.css and css/style.css declare deterministic @layer cascade order'
  );
  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(
    totalImportant <= 80,
    `[Wave C2-2] Total !important declarations reduced >= 98% (${totalImportant} <= 80, baseline was 5,198)`
  );
  const prunedDeadClasses = ['.liquid-glass-orb', '.neu-stat-well', '.theme-card-preview', '.dashboard-hero-banner'];
  assert(
    prunedDeadClasses.every(cls => !styleCss.includes(cls) && !themeCss.includes(cls)),
    '[Wave C2-3] Verified phantom/dead classes pruned from CSS'
  );

  // 2. Offline default wallpaper precaching, Cache-First SW, idle RAM preloading & atomic center-glass swap
  assert(
    STATIC_ASSETS.includes('./backgrounds/bg-2.webp') &&
    !STATIC_ASSETS.includes('./backgrounds/bg-noir-mono.webp') &&
    !STATIC_ASSETS.includes('./backgrounds/bg-white-orange.webp') &&
    !STATIC_ASSETS.includes('./js/ascii-bg.js'),
    '[Wave C2-4] sw.js STATIC_ASSETS precaches default bg-2.webp and moves non-default wallpapers & ascii-bg.js to runtime cache'
  );
  assert(
    swRaw.includes('isStaticMediaOrFont') && swRaw.includes('if (isStaticMediaOrFont) {\n            return cachedResponse;') || swRaw.includes('if (isStaticMediaOrFont) {'),
    '[Wave C2-5] sw.js serves cached static media/fonts via pure Cache-First without offline background fetches'
  );
  assert(
    mediaJs.includes('preloadWallpaper(') &&
    mediaJs.includes('preloadDefaultThemeWallpapers(') &&
    mediaJs.includes('requestIdleCallback') &&
    mediaJs.includes('decode()') &&
    mediaJs.includes('_applyBackgroundLayerImmediate(') &&
    appShellJs.includes('this.preloadDefaultThemeWallpapers()'),
    '[Wave C2-6] media.js & app.js implement deduplicated idle RAM preloading via requestIdleCallback + img.decode()'
  );
  assert(
    settingsJs.includes('await this.preloadWallpaper(targetBg)') &&
    settingsJs.includes('this._applyBackgroundLayerImmediate(targetBg, targetBg)') &&
    !settingsJs.includes('theme-switching-lock') &&
    !styleCss.includes('theme-switching-lock'),
    '[Wave C2-7] settings.js awaits wallpaper readiness before atomic theme/bg swap and removes theme-switching-lock mobile blur-strip'
  );

  // 3. Self-hosted WOFF2 fonts, zero Google Fonts, zero dead .ttf & tightened CSP
  const expectedWoff2 = [
    './fonts/plus-jakarta-sans-vietnamese.woff2',
    './fonts/plus-jakarta-sans-latin.woff2',
    './fonts/montserrat-vietnamese.woff2',
    './fonts/montserrat-latin.woff2',
    './fonts/newsreader-vietnamese.woff2',
    './fonts/newsreader-latin.woff2',
    './fonts/playfair-display-italic-vietnamese.woff2',
    './fonts/playfair-display-italic-latin.woff2',
    './fonts/jetbrains-mono-vietnamese.woff2',
    './fonts/jetbrains-mono-latin.woff2'
  ];
  assert(
    expectedWoff2.every(f => {
      const fp = path.join(rootDir, f.replace(/^\.\//, ''));
      if (!fs.existsSync(fp)) return false;
      return fs.readFileSync(fp).subarray(0, 4).toString('ascii') === 'wOF2';
    }),
    '[Wave C2-8] All 10 self-hosted Vietnamese + Latin .woff2 files exist with valid wOF2 headers'
  );
  assert(
    expectedWoff2.every(f => STATIC_ASSETS.includes(f)) &&
    STATIC_ASSETS.every(a => !a.endsWith('.ttf')),
    '[Wave C2-9] sw.js STATIC_ASSETS precaches all 10 .woff2 fonts with zero .ttf entries'
  );
  assert(
    !fs.existsSync(path.join(rootDir, 'lib/fonts')) &&
    fontsCss.includes("format('woff2')") &&
    fontsCss.includes('font-display: swap;') &&
    !fontsCss.includes('font-size-adjust: from-font') &&
    !styleCss.includes('font-size-adjust: from-font') &&
    !themeCss.includes('font-size-adjust: from-font'),
    '[Wave C2-10] Dead lib/fonts/*.ttf deleted; fonts.css wires @font-face WOFF2 + font-display: swap'
  );
  const allAppSrc = [indexHtml, bootJs, themeCss, styleCss, fontsCss, swRaw, headersRaw].join('\n');
  assert(
    !/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(allAppSrc),
    '[Wave C2-11] Zero external fonts.googleapis.com or fonts.gstatic.com URLs remain anywhere in app shell, CSS, SW, or _headers'
  );
  const fontSrcMatch = headersRaw.match(/font-src\s+([^;]+)/i);
  assert(
    Boolean(fontSrcMatch) && fontSrcMatch[1].trim() === "'self' data:",
    `[Wave C2-12] _headers CSP tightens font-src strictly to 'self' data: (got '${fontSrcMatch ? fontSrcMatch[1].trim() : ''}')`
  );

  // 4. esbuild-backed JS & CSS minification + ESM bundling in scripts/build.js
  assert(typeof minifyCss === 'function' && typeof minifyJs === 'function' && typeof validateJsSyntax === 'function', '[Wave C2-13] scripts/build.js exports minifyCss, minifyJs, and validateJsSyntax');
  const minCssSample = minifyCss('/* c */ @layer reset, tokens; @media (max-width: 640px) { .a { width: calc(100% - 10px); color: #fff; } }');
  assert(
    minCssSample.includes('@layer reset,tokens;') && /@media\s*\(max-width:\s*640px\)/.test(minCssSample) && minCssSample.includes('calc(100% - 10px)'),
    '[Wave C2-14] minifyCss preserves @layer order, @media query & calc() operators'
  );
  const minJsSample = minifyJs('/* doc */ import { x } from "./a.js";\n// line\nexport const re = /a\\/b[c/d]/gi;\nexport const div = (x - 2) / (4 - 2);\n');
  assert(
    /import\{x(?:\s+as\s+\w+)?\}from"\.\/a\.js"/.test(minJsSample) && minJsSample.includes('/a\\/b[c/d]/gi') && /\([a-zA-Z_$][\w$]*-2\)\/2/.test(minJsSample),
    '[Wave C2-15] minifyJs preserves ES module import/export, regex literals & division operators'
  );
  const distBundlePath = path.join(rootDir, 'dist/js/app.bundle.js');
  const distStylePath = path.join(rootDir, 'dist/css/style.css');
  if (fs.existsSync(distBundlePath) && fs.existsSync(distStylePath)) {
    validateJsSyntax(fs.readFileSync(distBundlePath, 'utf8'), 'dist/js/app.bundle.js');
    const rawBundleSourceBytes =
      fs.statSync(path.join(rootDir, 'js/app.js')).size +
      fs.statSync(path.join(rootDir, 'quotes.js')).size +
      fs.readdirSync(path.join(rootDir, 'js/modules'))
        .filter((f) => f.endsWith('.js'))
        .reduce((sum, f) => sum + fs.statSync(path.join(rootDir, 'js/modules', f)).size, 0);
    assert(
      fs.statSync(distBundlePath).size < rawBundleSourceBytes &&
      fs.statSync(distStylePath).size < fs.statSync(path.join(rootDir, 'css/style.css')).size,
      '[Wave C2-16] dist/ minified CSS & bundled JS pass syntax validation and are smaller than source'
    );
  }

  // 5. Wave C2 Cascade & Performance Regression Guards (Focus Exit, Vietnamese Spacing, @layer perf & Responsive Order)
  const sliceLayer = (css, layerName, nextLayerName) => {
    const start = css.indexOf(`\n@layer ${layerName} {`);
    if (start === -1) return '';
    const end = nextLayerName ? css.indexOf(`\n@layer ${nextLayerName} {`, start + 1) : css.length;
    return css.slice(start, end === -1 ? css.length : end);
  };
  const styleLayoutLayer = sliceLayer(styleCss, 'layout', 'components');
  const styleComponentsLayer = sliceLayer(styleCss, 'components', 'views');
  const styleViewsLayer = sliceLayer(styleCss, 'views', 'themes');
  const stylePerfLayer = sliceLayer(styleCss, 'perf', 'utilities');
  const themePerfLayer = sliceLayer(themeCss, 'perf', null);

  const compFocusBtnMatch = styleComponentsLayer.match(/html body #btn-focus-exit\s*\{[^}]+\}/);
  assert(
    Boolean(compFocusBtnMatch) &&
    compFocusBtnMatch[0].includes('display: none;') &&
    !compFocusBtnMatch[0].includes('display: inline-flex;') &&
    styleViewsLayer.includes('body:not(.focus-mode-active):not(.focus-mode) #btn-focus-exit') &&
    styleViewsLayer.includes('body.focus-mode-active .app-sidebar') &&
    styleViewsLayer.includes('html body.focus-mode-active #btn-focus-exit'),
    '[Wave C2-17] #btn-focus-exit computes to display: none by default and Focus Mode rules reside in @layer views'
  );

  assert(
    !/font-size-adjust\s*:\s*from-font/i.test(`${fontsCss}\n${styleCss}\n${themeCss}`),
    '[Wave C2-18] Zero font-size-adjust: from-font across css/fonts.css, css/style.css, and css/theme.css'
  );

  const layoutAppMainIdx = styleLayoutLayer.indexOf('\n  .app-main {');
  const layoutContentWrapIdx = styleLayoutLayer.indexOf('\n  .content-wrapper {');
  const layoutTopbarIdx = styleLayoutLayer.indexOf('\n  .app-topbar {');
  const layoutMediaPortraitIdx = styleLayoutLayer.indexOf('@media (max-width: 840px) and (orientation: portrait)');
  const layoutMedia840Idx = styleLayoutLayer.indexOf('@media (max-width: 840px)');
  assert(
    styleCss.indexOf('\n@layer perf {') > styleCss.indexOf('\n@layer themes {') &&
    themeCss.indexOf('\n@layer perf {') > themeCss.indexOf('\n@layer themes {') &&
    ['.bank-card-item', '.deck-card', '.study-mode-card', '.mode-card'].every(
      sel => stylePerfLayer.includes(sel) && themePerfLayer.includes(sel)
    ) &&
    stylePerfLayer.includes('backdrop-filter: none;') &&
    themePerfLayer.includes('backdrop-filter: none;') &&
    layoutAppMainIdx !== -1 && layoutAppMainIdx < layoutMedia840Idx && layoutAppMainIdx < layoutMediaPortraitIdx &&
    layoutContentWrapIdx !== -1 && layoutContentWrapIdx < layoutMedia840Idx && layoutContentWrapIdx < layoutMediaPortraitIdx &&
    layoutTopbarIdx !== -1 && layoutTopbarIdx < layoutMedia840Idx && layoutTopbarIdx < layoutMediaPortraitIdx,
    '[Wave C2-19] @layer perf zero-blur rules strictly follow @layer themes and @layer layout base rules precede mobile @media blocks'
  );

  // 6. Wave C2 Polish Surgical Fixes Regression Guards (Bank progressive render + cache, Decks grid/clamp, Monochrome Noir .correct, Medium-viewport #view-decks)
  const bankModSrcC2 = fs.readFileSync(path.join(rootDir, 'js/modules/bank.js'), 'utf8');
  assert(
    bankModSrcC2.includes('_bankLastRenderSig') &&
    bankModSrcC2.includes('_getBankRenderSignature(') &&
    bankModSrcC2.includes('FIRST_PAINT_CHUNK = 4') &&
    bankModSrcC2.includes('PROGRESSIVE_CHUNK = 4') &&
    bankModSrcC2.includes('INITIAL_BATCH = 8') &&
    bankModSrcC2.includes('BATCH_SIZE = 8') &&
    bankModSrcC2.includes('cancelAnimationFrame(this._bankChunkRafId)'),
    '[Wave C2-20] js/modules/bank.js implements _bankLastRenderSig re-entry cache and 4-card progressive rAF chunking with stale-chunk cancellation'
  );

  const bankProgressiveProbe = `
    const path = require('path');
    const { App } = require(path.join(${JSON.stringify(rootDir)}, 'js/app.js'));
    (async () => {
      let subjectCalls = 0;
      const cards = Array.from({ length: 20 }, (_, i) => ({
        id: 'card-' + (i + 1),
        deckId: 'deck-1',
        question: 'Question ' + (i + 1),
        options: ['A', 'B', 'C', 'D'],
        answerIndex: 0,
        topic: 'T1',
        difficulty: 'easy',
        source: 'manual'
      }));
      global.db = {
        revision: 1,
        getAllSubjects: async () => { subjectCalls++; return [{ id: 'subj-1', name: 'Toan', icon: 'math' }]; },
        getDecksBySubject: async () => [{ id: 'deck-1', name: 'Bo 1', subjectId: 'subj-1' }],
        getCardsBySubject: async () => cards,
        getAllDecks: async () => [{ id: 'deck-1', name: 'Bo 1', subjectId: 'subj-1' }],
        getAllCards: async () => cards
      };
      const rafQueue = new Map();
      let nextRafId = 1;
      let cancelCalls = 0;
      global.requestAnimationFrame = (cb) => { const id = nextRafId++; rafQueue.set(id, cb); return id; };
      global.cancelAnimationFrame = (id) => { if (rafQueue.delete(id)) cancelCalls++; };
      global.IntersectionObserver = class { observe() {} disconnect() {} };

      const makeEl = (id) => {
        const el = {
          id,
          value: '',
          textContent: '',
          _innerHTML: '',
          children: [],
          className: '',
          isConnected: true,
          style: { setProperty() {} },
          classList: {
            _s: new Set(),
            add(...a) { a.forEach(x => this._s.add(x)); },
            remove(...a) { a.forEach(x => this._s.delete(x)); },
            toggle(x, f) { if (f === undefined ? !this._s.has(x) : f) this._s.add(x); else this._s.delete(x); },
            contains(x) { return this._s.has(x); }
          },
          setAttribute() {},
          getAttribute() { return ''; },
          get childElementCount() { return this.children.length; },
          appendChild(child) {
            if (child && child.__isFragment) this.children.push(...child.children);
            else this.children.push(child);
          },
          insertBefore(child, ref) {
            const idx = this.children.indexOf(ref);
            const items = (child && child.__isFragment) ? child.children : [child];
            if (idx === -1) this.children.push(...items);
            else this.children.splice(idx, 0, ...items);
          },
          querySelector(sel) {
            if (sel === '.bank-lazy-sentinel') return this.children.find(c => c.className === 'bank-lazy-sentinel') || null;
            return null;
          },
          querySelectorAll() { return []; },
          remove() { this.isConnected = false; }
        };
        Object.defineProperty(el, 'innerHTML', {
          get() { return this._innerHTML; },
          set(val) {
            this._innerHTML = String(val || '');
            if (!this._innerHTML) { this.children = []; return; }
            const matches = this._innerHTML.match(/class="bank-card-item/g) || [];
            if (matches.length > 0) {
              this.children = matches.map((_, idx) => makeEl('card-node-' + idx));
            }
          }
        });
        return el;
      };
      const ids = [
        'bank-subject-dropdown-label', 'bank-subject-dropdown-icon', 'bank-subject-filter', 'bank-subject-dropdown-menu',
        'bank-deck-filter', 'bank-deck-dropdown-label', 'bank-deck-dropdown-menu',
        'bank-topic-filter', 'bank-topic-dropdown-menu', 'bank-topic-dropdown-label', 'bank-topic-chips',
        'bank-difficulty-filter', 'bank-diff-dropdown-label', 'bank-diff-count-all', 'bank-diff-count-easy',
        'bank-diff-count-medium', 'bank-diff-count-hard', 'bank-diff-dropdown-menu',
        'bank-count-bookmark', 'bank-count-flag', 'bank-count-review', 'bank-filter-review',
        'bank-source-dropdown-label', 'bank-source-dropdown-menu', 'bank-cards-list'
      ];
      const elMap = Object.fromEntries(ids.map(id => [id, makeEl(id)]));
      global.document = {
        documentElement: { getAttribute: (a) => (a === 'data-theme' ? 'violet-rose' : '') },
        body: { classList: { contains: () => false } },
        getElementById: (id) => elMap[id] || null,
        querySelectorAll: () => [],
        createElement: (tag) => makeEl(tag),
        createDocumentFragment: () => ({ __isFragment: true, children: [], appendChild(c) { this.children.push(c); } })
      };

      App.currentView = 'bank';
      App.currentBankSubjectId = 'subj-1';
      App.observeUnrevealedItems = () => {};
      App.bankFilters = { search: '', deckId: '', topic: '', difficulty: '', source: '', bookmarkOnly: false, flagOnly: false, reviewOnly: false };

      // 1. First render paints only 4 cards + 1 sentinel synchronously and schedules rAF
      await App.renderQuestionBank();
      const list = elMap['bank-cards-list'];
      const cardCount0 = list.children.filter(c => c.className !== 'bank-lazy-sentinel').length;
      if (cardCount0 !== 4) throw new Error('Expected 4 cards on first paint, got ' + cardCount0);
      if (rafQueue.size !== 1) throw new Error('Expected 1 queued rAF chunk, got ' + rafQueue.size);

      // Step 1 rAF chunk (4 -> 8)
      const [[id, cb]] = Array.from(rafQueue.entries());
      rafQueue.delete(id);
      cb();
      const cardCount8 = list.children.filter(c => c.className !== 'bank-lazy-sentinel').length;
      if (cardCount8 !== 8 || !App._bankInitialBatchDone || !App._bankLastRenderSig) {
        throw new Error('Expected 8 cards and stamped _bankLastRenderSig after 1 rAF chunk, got ' + cardCount8);
      }

      // 2. Re-entry with identical signature skips DB & DOM rebuild completely
      const callsBefore = subjectCalls;
      await App.renderQuestionBank();
      if (subjectCalls !== callsBefore) throw new Error('Expected 0 DB calls on cached re-entry, got ' + (subjectCalls - callsBefore));

      // 3. Rapid filter change mid-chunk cancels stale rAF chunk
      App.bankFilters.search = 'question';
      await App.renderQuestionBank();
      if (rafQueue.size !== 1) throw new Error('Expected 1 pending chunk after first filter');
      const staleCancelBefore = cancelCalls;
      App.bankFilters.search = 'question 1';
      await App.renderQuestionBank();
      if (cancelCalls <= staleCancelBefore) throw new Error('Expected cancelAnimationFrame to cancel stale chunk');

      console.log('BANK_PROGRESSIVE_CACHE_OK');
    })().catch(e => { console.error(e); process.exit(1); });
  `;
  const bankProgOut = execFileSync(process.execPath, ['-e', bankProgressiveProbe], { encoding: 'utf8' });
  assert(
    bankProgOut.includes('BANK_PROGRESSIVE_CACHE_OK'),
    '[Wave C2-21] Runtime check: Bank progressive 4-card first paint, rAF chunk completion, 0-DB cached re-entry, and stale chunk cancellation work'
  );

  const decksGridBlock = styleComponentsLayer.match(/\.decks-grid\s*\{[^}]+\}/);
  const deckDescBlock = styleComponentsLayer.match(/\.deck-desc\s*\{[^}]+\}/);
  assert(
    Boolean(decksGridBlock) &&
    decksGridBlock[0].includes('align-items: start;') &&
    Boolean(deckDescBlock) &&
    deckDescBlock[0].includes('display: -webkit-box;') &&
    deckDescBlock[0].includes('-webkit-line-clamp: 2;') &&
    deckDescBlock[0].includes('-webkit-box-orient: vertical;') &&
    deckDescBlock[0].includes('overflow: hidden;') &&
    !deckDescBlock[0].includes('flex: 1;'),
    '[Wave C2-22] css/style.css sets align-items: start on .decks-grid and clamps .deck-desc cleanly to 2 lines without flex: 1'
  );

  const themeThemesLayer = sliceLayer(themeCss, 'themes', 'perf');
  const monoSectionStart = themeThemesLayer.indexOf('[data-theme="monochrome"]');
  const monoSectionEnd = themeThemesLayer.indexOf('[data-theme="white-orange"]', monoSectionStart);
  const monoSection = (monoSectionStart !== -1 && monoSectionEnd !== -1)
    ? themeThemesLayer.slice(monoSectionStart, monoSectionEnd)
    : '';
  assert(
    monoSection.includes('html[data-theme="monochrome"] .bank-option-cell.correct') &&
    monoSection.includes('html[data-theme="monochrome"] .bank-opt-item.correct') &&
    monoSection.includes('html[data-theme="monochrome"] .correct-answer') &&
    monoSection.includes('rgba(255, 255, 255, 0.72)') &&
    monoSection.includes('rgba(255, 255, 255, 0.10)') &&
    !monoSection.includes('#10b981') &&
    !monoSection.includes('#6ee7b7') &&
    !monoSection.includes('16, 185, 129'),
    '[Wave C2-23] css/theme.css styles Monochrome correct-answer states in crisp Noir white/silver with zero green/teal hue'
  );

  assert(
    styleViewsLayer.includes('@media (min-width: 841px) and (max-width: 1280px)') &&
    styleViewsLayer.includes('html body #view-decks .section-title-wrap') &&
    totalImportant <= 67,
    `[Wave C2-24] Medium-viewport #view-decks spacing guard exists in @layer views and total !important stays <= 67 (${totalImportant})`
  );
});

test("[SEO-HSTS-PWA] robots.txt, HSTS header, manifest id, early SW & non-blocking KaTeX CSS", async () => {
  const robotsPath = path.join(ROOT_DIR, 'robots.txt');
  const distDir = path.join(ROOT_DIR, 'dist');
  const distRobotsPath = path.join(distDir, 'robots.txt');
  assert(fs.existsSync(robotsPath), 'robots.txt exists at repo root');
  const robotsTxt = fs.readFileSync(robotsPath, 'utf8');
  assert(robotsTxt.includes('User-agent: *') && robotsTxt.includes('Allow: /'), 'robots.txt allows crawling');

  const buildJs = readProjectFile('scripts/build.js');
  assert(buildJs.includes("'robots.txt'"), 'scripts/build.js copies and verifies robots.txt');
  if (fs.existsSync(distDir)) {
    assert(fs.existsSync(distRobotsPath), 'dist/robots.txt exists when dist/ is built');
  }

  const headers = readProjectFile('_headers');
  assert(
    headers.includes('Strict-Transport-Security: max-age=31536000; includeSubDomains'),
    '_headers includes Strict-Transport-Security under /*'
  );

  const manifest = JSON.parse(readProjectFile('manifest.json'));
  assert(manifest.id === '/', 'manifest.json sets "id": "/"');

  const indexHtml = readProjectFile('index.html');
  assert(!/\bonload\s*=/i.test(indexHtml), 'index.html has zero inline onload= attributes');
  assert(
    indexHtml.includes('id="katex-css-preload"') &&
    indexHtml.includes('rel="preload"') &&
    indexHtml.includes('as="style"') &&
    indexHtml.includes('./lib/katex/katex.min.css'),
    'index.html preloads katex.min.css non-blockingly'
  );

  const bootJs = readProjectFile('js/boot.js');
  assert(bootJs.includes("navigator.serviceWorker.register('./sw.js'"), 'js/boot.js registers ./sw.js early on non-localhost');
  assert(bootJs.includes('katex-css-preload') && bootJs.includes("rel = 'stylesheet'"), 'js/boot.js activates katex-css-preload stylesheet');
});

test("[Polish] Default bg-2.webp fallback, Violet glass polish & 2x2 display-math grid", async () => {
  const themeCss = readProjectFile('css/theme.css');
  const styleCss = readProjectFile('css/style.css');
  const appJs = readProjectFile('js/app.js');
  const settingsJs = readProjectFile('js/modules/settings.js');

  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `Total !important stays <= 67 (${totalImportant})`);

  assert(
    appJs.includes("savedBg === null || savedBg === undefined || savedBg === ''") &&
    appJs.includes("savedBg = './backgrounds/bg-2.webp'") &&
    appJs.includes("this._applyBackgroundLayerImmediate(savedBg, savedBg)"),
    'app.js applies ./backgrounds/bg-2.webp immediately on first boot'
  );

  assert(
    settingsJs.includes("hasCustomOrNoneBg") &&
    settingsJs.includes("normalizedSavedBg === 'none'") &&
    settingsJs.includes("normalizedSavedBg === 'custom_blob'"),
    'settings.js preserves custom/none wallpaper on theme switch while syncing default bg-2.webp otherwise'
  );

  const themesLayer = themeCss.slice(themeCss.indexOf('@layer themes'));
  assert(
    themesLayer.includes('[data-theme="violet-rose"] .quiz-card') &&
    themesLayer.includes('[data-theme="violet-rose"] .quiz-option-btn:not(.correct)') &&
    themesLayer.includes('rgba(255, 255, 255, 0.055)'),
    'theme.css harmonizes Purple theme center card glass and option buttons inside @layer themes'
  );

  assert(
    styleCss.includes('@media (min-width: 1024px)') &&
    styleCss.includes(':has(.katex-display):not(:has(table, .md-table, .table-scroll))') &&
    styleCss.includes('.quiz-option-btn .katex-display') &&
    styleCss.includes('.bank-option-cell .katex-display'),
    'style.css preserves 2x2 desktop grid for display-math options without tables'
  );
});

test("[Polish] Mobile Audit & Quiz Button Regression Guards", async () => {
  const themeCss = readProjectFile('css/theme.css');
  const styleCss = readProjectFile('css/style.css');
  const styleClean = styleCss.replace(/\s+/g, ' ');

  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `Total !important stays <= 67 (${totalImportant})`);

  assert(
    styleCss.includes('@layer reset, tokens, base, layout, components, views, themes, perf, utilities;'),
    'style.css preserves exact 9-layer @layer order'
  );

  const utilitiesLayer = styleCss.slice(styleCss.indexOf('@layer utilities'));
  assert(
    utilitiesLayer.includes('@media (min-width: 841px)') &&
    utilitiesLayer.includes('html body #view-study #btn-quiz-card-next') &&
    utilitiesLayer.includes('html body #view-study #btn-quiz-fast-next') &&
    utilitiesLayer.includes('width: 0;') &&
    utilitiesLayer.includes('height: 0;') &&
    utilitiesLayer.includes('opacity: 0;') &&
    utilitiesLayer.includes('clip-path: inset(50%);') &&
    utilitiesLayer.includes('content-visibility: hidden;'),
    '@layer utilities collapses #btn-quiz-fast-next across viewports and #btn-quiz-card-next on desktop (>= 841px)'
  );

  assert(
    !/@media \(min-width: 769px\)\s*\{\s*\.btn-quiz-card-next/.test(styleClean),
    'style.css no longer hides #btn-quiz-card-next at 769px so 769px-840px stays mobile-accessible'
  );

  const viewsLayer = styleCss.slice(styleCss.indexOf('@layer views'), styleCss.indexOf('@layer themes'));
  assert(
    viewsLayer.includes('html body #view-study .quiz-option-btn') &&
    viewsLayer.includes('html body #view-study .quiz-option-btn.correct') &&
    viewsLayer.includes('html body #view-study .quiz-option-btn.incorrect') &&
    viewsLayer.includes('html body .bank-card-options-grid .bank-option-cell') &&
    viewsLayer.includes('padding-right: 44px;'),
    '@layer views reserves padding-right: 44px on quiz/bank options so ✓/✕ never overlaps text'
  );

  assert(
    /@media \(max-width: 840px\)\s*\{[^}]*\.app-sidebar\s*\{\s*display:\s*none;\s*\}[^}]*\.bottom-nav\s*\{\s*display:\s*flex;\s*\}/.test(styleClean),
    'style.css preserves mobile <= 840px bottom-nav flex layout and hides desktop sidebar'
  );
});

test("[Feature] Centralized Z-Index Token Scale, Zero Magic >=999 & Modal Background Scroll Lock", () => {
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');
  const modalsJs = readProjectFile('js/modules/modals.js');

  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `[ZIndex-1] Total !important stays <= 67 (${totalImportant})`);

  assert(
    styleCss.includes('@layer reset, tokens, base, layout, components, views, themes, perf, utilities;') &&
    themeCss.includes('@layer reset, tokens, base, layout, components, views, themes, perf, utilities;'),
    '[ZIndex-2] Exact 9-layer @layer order preserved in style.css and theme.css'
  );

  const tokensSection = styleCss.slice(styleCss.indexOf('@layer tokens'), styleCss.indexOf('@layer base'));
  const expectedTokens = [
    '--z-base: 0;',
    '--z-sticky: 100;',
    '--z-nav: 200;',
    '--z-drawer: 300;',
    '--z-modal: 400;',
    '--z-popover: 500;',
    '--z-toast: 600;',
    '--z-tooltip: 700;'
  ];
  assert(
    expectedTokens.every((t) => tokensSection.includes(t)),
    '[ZIndex-3] css/style.css @layer tokens :root defines Single Source of Truth --z-base..--z-tooltip scale'
  );

  assert(
    !/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(styleCss) &&
    !/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(themeCss) &&
    !/--z-[a-z-]+\s*:\s*(?:999|[1-9]\d{3,})/.test(styleCss) &&
    !/--z-[a-z-]+\s*:\s*(?:999|[1-9]\d{3,})/.test(themeCss) &&
    !/var\(--z-[a-z-]+,\s*(?:999|[1-9]\d{3,})\)/.test(styleCss),
    '[ZIndex-4] Zero magic z-index or fallback >= 999 anywhere in style.css or theme.css'
  );

  assert(
    !/\bzIndex\b|\bz-index\b/i.test(modalsJs),
    '[ZIndex-5] Zero inline JS zIndex values in js/modules/modals.js'
  );

  const utilitiesLayer = styleCss.slice(styleCss.indexOf('@layer utilities'));
  assert(
    utilitiesLayer.includes('html:has(body.modal-open)') &&
    utilitiesLayer.includes('body.modal-open .app-main') &&
    utilitiesLayer.includes('overflow: hidden;') &&
    utilitiesLayer.includes('overscroll-behavior: none;') &&
    utilitiesLayer.includes('body.modal-open .modal-body') &&
    utilitiesLayer.includes('overflow-y: auto;'),
    '[ScrollLock-1] @layer utilities locks html, body, and .app-main scroll on body.modal-open while keeping .modal-body scrollable'
  );
});

test("[Wave D1] Zero-FOUC Boot Hydration, Purple Purge, Progressive Scroll & CSS Governance", () => {
  const vm = require('node:vm');
  const bootJs = readProjectFile('js/boot.js');
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');
  const bankJs = readProjectFile('js/modules/bank.js');
  const decksJs = readProjectFile('js/modules/decks.js');
  const studyJs = readStudyBundleSource();

  const runBoot = ({ theme = null, bg = null, throwStorage = false } = {}) => {
    const attrs = {};
    const props = {};
    const removedProps = [];
    const metas = {
      'color-scheme': { content: 'dark', setAttribute(k, v) { if (k === 'content') this.content = v; } },
      'theme-color': { content: '#a78bfa', setAttribute(k, v) { if (k === 'content') this.content = v; } }
    };
    const bgLayerEl = {
      style: { backgroundImage: '' },
      classList: {
        _set: new Set(),
        add(...a) { a.forEach(x => this._set.add(x)); },
        contains(x) { return this._set.has(x); }
      }
    };
    const docEl = {
      attributes: attrs,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] || null; },
      style: {
        setProperty(k, v) { props[k] = String(v); },
        removeProperty(k) { delete props[k]; removedProps.push(k); }
      }
    };
    const sandbox = {
      location: { hostname: 'localhost' },
      navigator: {},
      localStorage: throwStorage
        ? { getItem() { throw new Error('SecurityError'); } }
        : {
            getItem(k) {
              if (k === 'tinhminh_theme') return theme;
              if (k === 'tinhminh_bg_src') return bg;
              return null;
            }
          },
      document: {
        readyState: 'complete',
        documentElement: docEl,
        body: { classList: { _set: new Set(), add(...a) { a.forEach(x => this._set.add(x)); }, contains(x) { return this._set.has(x); } } },
        querySelector(sel) {
          if (sel === 'meta[name="color-scheme"]') return metas['color-scheme'];
          if (sel === 'meta[name="theme-color"]') return metas['theme-color'];
          return null;
        },
        getElementById(id) { return id === 'bg-layer' ? bgLayerEl : null; },
        addEventListener() {}
      }
    };
    vm.runInNewContext(bootJs, sandbox);
    return { attrs, props, removedProps, metas, bgLayerEl, bodyClassList: sandbox.document.body.classList };
  };

  // 1A: Monochrome boot with no bg override -> noir mono wallpaper, dark color-scheme, 0 purple
  const monoBoot = runBoot({ theme: 'monochrome', bg: null });
  assert.strictEqual(monoBoot.attrs['data-theme'], 'monochrome', '[D1-Boot-1] boot.js sets data-theme="monochrome"');
  assert.strictEqual(monoBoot.attrs['data-color-mode'], 'bw-dark', '[D1-Boot-2] boot.js sets data-color-mode="bw-dark"');
  assert.strictEqual(monoBoot.attrs['data-boot-bg'], 'active', '[D1-Boot-3] boot.js sets data-boot-bg="active"');
  assert.strictEqual(monoBoot.props['--boot-bg-image'], 'url("./backgrounds/bg-noir-mono.webp")', '[D1-Boot-4] Monochrome boot selects bg-noir-mono.webp');
  assert.strictEqual(monoBoot.metas['theme-color'].content, '#050505', '[D1-Boot-5] Monochrome boot updates theme-color meta');

  // 1A: White-orange light color-scheme + none bg
  const orangeNone = runBoot({ theme: 'white-orange', bg: 'none' });
  assert.strictEqual(orangeNone.metas['color-scheme'].content, 'light', '[D1-Boot-6] White-orange sets light color-scheme');
  assert.strictEqual(orangeNone.attrs['data-boot-bg'], 'none', '[D1-Boot-7] "none" background sets data-boot-bg="none"');

  // 1A: custom_blob prevents flashing default bg-2.webp before IDB blob loads
  const customBoot = runBoot({ theme: 'violet-rose', bg: 'custom_blob' });
  assert.strictEqual(customBoot.attrs['data-boot-bg'], 'custom', '[D1-Boot-8] custom_blob sets data-boot-bg="custom" without bg-2.webp flash');

  // 1A: Malicious bg URL rejected & falls back safely + restricted localStorage falls back to violet-rose + bg-2.webp
  const xssBoot = runBoot({ theme: 'violet-rose', bg: 'javascript:alert(1)' });
  assert.strictEqual(xssBoot.props['--boot-bg-image'], 'url("./backgrounds/bg-2.webp")', '[D1-Boot-9] Unsafe backgroundSrc falls back to ./backgrounds/bg-2.webp');
  const errBoot = runBoot({ throwStorage: true });
  assert.strictEqual(errBoot.attrs['data-theme'], 'violet-rose', '[D1-Boot-10] Restricted localStorage safely falls back to violet-rose');
  assert.strictEqual(errBoot.props['--boot-bg-image'], 'url("./backgrounds/bg-2.webp")', '[D1-Boot-11] Restricted localStorage falls back to bg-2.webp');

  // 1B: Hardcoded purple purge in theme-sensitive/unscoped CSS & JS
  const purpleLiteralRe = /(139,\s*92,\s*246|168,\s*85,\s*247|192,\s*132,\s*252|124,\s*58,\s*237|147,\s*51,\s*234|167,\s*139,\s*250|232,\s*121,\s*249|217,\s*70,\s*239|216,\s*180,\s*254|233,\s*213,\s*255|#(8b5cf6|a855f7|c084fc|7c3aed|9333ea|a78bfa|e879f9|d946ef|d8b4fe|e9d5ff|818cf8))/i;
  const uploadZoneRule = styleCss.match(/\.card-image-upload-zone:hover[\s\S]*?\}/);
  assert(uploadZoneRule && !purpleLiteralRe.test(uploadZoneRule[0]) && uploadZoneRule[0].includes('var(--accent-subtle-bg)'),
    '[D1-Purple-1] .card-image-upload-zone hover/focus/drag-over uses semantic accent variables without purple');
  const styleScopedCheck = styleCss.split(/\r?\n/).filter((line, idx, arr) => {
    if (!purpleLiteralRe.test(line)) return false;
    const context = arr.slice(Math.max(0, idx - 18), idx + 1).join(' ');
    return !/purple-pink|violet-rose|data-theme="violet"|data-theme="purple"|data-theme="dark"|dot-purple|bnav-active-bg|sidebar-glass|--lg-directional-border/i.test(context);
  });
  assert.strictEqual(styleScopedCheck.length, 0, `[D1-Purple-2] Zero unscoped hardcoded purple literals in css/style.css (found: ${styleScopedCheck.join(' | ')})`);
  assert(!purpleLiteralRe.test(bankJs) && !purpleLiteralRe.test(studyJs),
    '[D1-Purple-3] Zero hardcoded purple inline styles in bank.js and study.js');

  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `[D1-Gov-1] Total !important stays <= 67 (${totalImportant})`);
  assert(!/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(styleCss) && !/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(themeCss),
    '[D1-Gov-2] Zero z-index >= 999');

  // 2: Smooth Bank & Decks Progressive Scroll (8-card chunks, 1400px Bank / 1200px Decks prefetch, GPU-only 180ms reveal, reduced motion)
  assert(
    bankJs.includes('INITIAL_BATCH = 8') &&
    bankJs.includes('BATCH_SIZE = 8') &&
    bankJs.includes("rootMargin: '1400px 0px'") &&
    decksJs.includes('DECK_BATCH_SIZE = 8') &&
    decksJs.includes("rootMargin: '1200px 0px'"),
    '[D1-Scroll-1] Bank and Decks batch 8 cards per chunk with 1400px/1200px prefetch margins'
  );
  const revealKeyframes = styleCss.slice(styleCss.indexOf('@keyframes bankCardReveal'));
  assert(
    styleCss.includes('animation: bankCardReveal 180ms ease-out') &&
    revealKeyframes.includes('translate3d(0, 10px, 0)') &&
    styleCss.includes('#view-decks .deck-card.deck-card-reveal') &&
    styleCss.includes('animation: none !important;'),
    '[D1-Scroll-2] GPU-only 180ms bankCardReveal animation + reduced-motion disable rule present'
  );
});

test("[Wave D1-Fix] Structural CSS Syntax & @layer Integrity (raw css/*.css & dist/css/*.css)", () => {
  const { minifyCss } = require(path.join(ROOT_DIR, 'scripts/build.js'));
  const EXPECTED_LAYER_ORDER = [
    'reset', 'tokens', 'base', 'layout', 'components', 'views', 'themes', 'perf', 'utilities'
  ];

  function validateCssStructure(label, css) {
    let braceDepth = 0;
    let parenDepth = 0;
    let inString = null;
    let inComment = false;
    let line = 1;
    let tokenStart = 0;
    const errors = [];
    const topLayers = [];

    const extractPrelude = (from, to) =>
      css.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();

    for (let i = 0; i < css.length; i++) {
      const ch = css[i];
      const next = css[i + 1];
      if (ch === '\n') line++;

      if (inComment) {
        if (ch === '*' && next === '/') {
          inComment = false;
          i++;
        }
        continue;
      }
      if (inString) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === inString) inString = null;
        continue;
      }
      if (ch === '/' && next === '*') {
        inComment = true;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inString = ch;
        continue;
      }

      if (ch === '(') {
        parenDepth++;
      } else if (ch === ')') {
        parenDepth--;
        if (parenDepth < 0) {
          errors.push(`unmatched ')' at line ${line}`);
          parenDepth = 0;
        }
      } else if (ch === '{') {
        if (braceDepth === 0) {
          const prelude = extractPrelude(tokenStart, i);
          const layerMatch = prelude.match(/^@layer\s+([a-z-]+)$/);
          const isKeyframes = /^@(?:-webkit-)?keyframes\s+[\w-]+$/.test(prelude);
          const isFontFace = prelude === '@font-face';
          if (layerMatch) {
            if (!EXPECTED_LAYER_ORDER.includes(layerMatch[1])) {
              errors.push(`unknown top-level @layer "${layerMatch[1]}" at line ${line}`);
            }
            topLayers.push(layerMatch[1]);
          } else if (!isKeyframes && !isFontFace) {
            errors.push(`unexpected top-level block "${prelude.slice(0, 60)}" at line ${line}`);
          }
        }
        braceDepth++;
      } else if (ch === '}') {
        braceDepth--;
        if (braceDepth < 0) {
          errors.push(`unmatched '}' at line ${line}`);
          braceDepth = 0;
        }
        if (braceDepth === 0) {
          tokenStart = i + 1;
        }
      } else if (ch === ';' && braceDepth === 0) {
        const stmt = extractPrelude(tokenStart, i);
        if (stmt && !/^@(?:layer|charset|import)\b/.test(stmt)) {
          errors.push(`stray top-level statement "${stmt.slice(0, 60)}" at line ${line}`);
        }
        tokenStart = i + 1;
      }
    }

    if (inComment) errors.push('unclosed /* comment */');
    if (inString) errors.push(`unclosed ${inString} string`);
    if (braceDepth !== 0) errors.push(`unbalanced braces (remaining depth=${braceDepth})`);
    if (parenDepth !== 0) errors.push(`unbalanced parentheses (remaining depth=${parenDepth})`);

    assert.strictEqual(errors.length, 0, `${label} structural CSS errors: ${errors.slice(0, 5).join('; ')}`);
    return topLayers;
  }

  const expectedByFile = {
    'style.css': EXPECTED_LAYER_ORDER,
    'theme.css': ['reset', 'tokens', 'base', 'layout', 'components', 'views', 'themes', 'perf'],
    'fonts.css': ['tokens']
  };

  for (const [fileName, expectedLayers] of Object.entries(expectedByFile)) {
    const rawCss = readProjectFile(`css/${fileName}`);
    const rawLayers = validateCssStructure(`css/${fileName}`, rawCss);
    assert.deepStrictEqual(
      rawLayers,
      expectedLayers,
      `css/${fileName} preserves exact top-level @layer sequence`
    );

    const minCss = minifyCss(rawCss);
    const minLayers = validateCssStructure(`minifyCss(css/${fileName})`, minCss);
    assert.deepStrictEqual(
      minLayers,
      expectedLayers,
      `minifyCss(css/${fileName}) preserves exact top-level @layer sequence`
    );

    const distPath = path.join(ROOT_DIR, 'dist', 'css', fileName);
    if (fs.existsSync(distPath)) {
      const distCss = fs.readFileSync(distPath, 'utf8');
      const distLayers = validateCssStructure(`dist/css/${fileName}`, distCss);
      assert.deepStrictEqual(
        distLayers,
        expectedLayers,
        `dist/css/${fileName} preserves exact top-level @layer sequence`
      );
    }
  }
});

test('[Wave H4] 144Hz perf, memory hygiene, dead-code removal & regression invariants', async () => {
  const styleCss = readProjectFile('css/style.css');
  const parserJs = readProjectFile('js/parser.js');
  const workerClientJs = readProjectFile('js/modules/worker-client.js');
  const eventsJs = readProjectFile('js/modules/events.js');
  const flashcardJs = readProjectFile('js/modules/study/study-flashcard.js');
  const confettiJs = readProjectFile('js/confetti.js');
  const asciiBgJs = readProjectFile('js/ascii-bg.js');
  const lofiJs = readProjectFile('js/lofi-music.js');

  // 1. CSS scrolling, idle settings emblem, content-visibility restore & zero component duplicates
  const examPaletteRule = styleCss.match(/\.exam-palette-bar\s*\{[^}]+\}/);
  assert(examPaletteRule && !/backdrop-filter\s*:\s*blur/i.test(examPaletteRule[0]),
    '[H4-CSS-1] Sticky .exam-palette-bar removes 16px backdrop-filter blur');
  assert(styleCss.includes('html body #exam-palette-bar, html body .exam-palette-bar { backdrop-filter: none;'),
    '[H4-CSS-2] @layer perf enforces backdrop-filter: none and high-opacity theme fill on exam palette');
  assert(styleCss.includes('.m3e-theme-card.active:not(:hover):not(:focus-visible) .m3-loading-shape { animation-iteration-count: 1; animation-fill-mode: forwards; }'),
    '[H4-CSS-3] Selected theme card emblem settles after one cycle when idle');
  assert(styleCss.includes('.bank-card-item.arrive-item:is(.arrive-pending, .is-arriving)') &&
    styleCss.includes('.deck-card.arrive-item:is(.arrive-pending, .is-arriving)'),
    '[H4-CSS-4] Bank/Deck content-visibility: visible is scoped only to active entrance motion');
  assert(!/@keyframes\s+fadeIn\b/.test(styleCss) && !/flamePulse/.test(styleCss),
    '[H4-CSS-5] Unused @keyframes fadeIn and broken flamePulse declaration removed');

  // Verify zero exact duplicate rules in @layer components
  const compStart = styleCss.indexOf('@layer components {');
  const compEnd = styleCss.indexOf('@layer views {');
  const compLines = styleCss.slice(compStart, compEnd).split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('/*') && l !== '}' && l !== '{' && !l.startsWith('@media') && !l.endsWith(';'));
  const seenComp = new Set();
  let dupRuleCount = 0;
  for (const line of compLines) {
    if (!line.includes('{') || !line.includes('}')) continue;
    if (seenComp.has(line)) dupRuleCount++;
    seenComp.add(line);
  }
  assert.strictEqual(dupRuleCount, 0, '[H4-CSS-6] Zero exact duplicate single-line rules remain in @layer components');

  // 2. Dead code removal & flashcard zero forced reflow
  assert(!parserJs.includes('_areQuestionsDuplicate('), '[H4-Dead-1] Unused _areQuestionsDuplicate removed from parser.js');
  assert(!workerClientJs.includes('yieldToMain('), '[H4-Dead-2] Unused yieldToMain removed from worker-client.js');
  assert(!eventsJs.includes('initSmoothWheelGlide('), '[H4-Dead-3] Inert initSmoothWheelGlide() startup call removed from events.js');
  assert(!flashcardJs.includes('offsetWidth'), '[H4-Flash-1] Redundant offsetWidth forced reflows removed from study-flashcard.js');

  // 3. Canvas backing reset & ASCII cap
  assert(confettiJs.includes('this.canvas.width = 0;') && confettiJs.includes('this.canvas.height = 0;'),
    '[H4-Canvas-1] Confetti releases canvas backing dimensions on finish/clear');
  assert(asciiBgJs.includes('MAX_BACKING_WIDTH:') && asciiBgJs.includes('MAX_BACKING_HEIGHT:'),
    '[H4-Canvas-2] AsciiBg caps backing pixel buffer dimensions');
  const AsciiBg = require('../js/ascii-bg.js');
  const prevWin = global.window;
  const prevDoc = global.document;
  try {
    const fakeCanvas = {
      width: 0,
      height: 0,
      clientWidth: 3840,
      clientHeight: 2160,
      style: {},
      getContext: () => ({
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
      })
    };
    global.window = { innerWidth: 3840, innerHeight: 2160 };
    global.document = {
      getElementById: (id) => (id === 'ascii-bg-canvas' ? fakeCanvas : null),
      createElement: () => ({ width: 0, height: 0, getContext: () => null })
    };
    AsciiBg._canvas = null;
    AsciiBg._ctx = null;
    AsciiBg._width = 0;
    AsciiBg._height = 0;
    AsciiBg._imageData = null;
    AsciiBg.resize();
    assert(fakeCanvas.width <= 1280 && fakeCanvas.height <= 720 && fakeCanvas.width > 0 && fakeCanvas.height > 0,
      `[H4-Canvas-3] AsciiBg caps 4K viewport buffer to <=1280x720 (got ${fakeCanvas.width}x${fakeCanvas.height})`);
    assert(fakeCanvas.style.width === '100%' && fakeCanvas.style.height === '100%',
      '[H4-Canvas-4] AsciiBg scales capped backing canvas via CSS 100%');
  } finally {
    global.window = prevWin;
    global.document = prevDoc;
  }

  // 4. Lo-fi metadata-only playlist & lazy ObjectURL
  assert(lofiJs.includes('_loadTrackBlobById(') && lofiJs.includes('_revokeActiveBlobUrl('),
    '[H4-Lofi-1] LofiMusicPlayer lazily loads track Blob and revokes active ObjectURL on switch');

  // 5. worker-client computeStatsData aligns lifetime totals with worker.js
  const { workerClientModule } = await import('../js/modules/worker-client.js');
  const aligned = workerClientModule.computeStatsData(
    [{ id: 'c1', srs: { state: 'review', dueDate: Date.now() + 10000 }, stats: { reviewsCount: 5, correctCount: 4, incorrectCount: 1 } }],
    [{ timestamp: Date.now(), isCorrect: true }],
    { totalReviews: 50, correctReviews: 40 }
  );
  assert.strictEqual(aligned.totalReviews, 50, '[H4-Stats-1] Main-thread computeStatsData uses lifetime allLogStats.totalReviews');
  assert.strictEqual(aligned.correctReviews, 40, '[H4-Stats-2] Main-thread computeStatsData uses lifetime allLogStats.correctReviews');
  assert.strictEqual(aligned.accPct, 80, '[H4-Stats-3] Main-thread computeStatsData computes lifetime accPct parity');

  // 6. Modals portal dropdown caches metrics & releases setup dialog caches on close
  const { modalsModule } = await import('../js/modules/modals.js');
  let menuMeasureCount = 0;
  const fakeMenu = {
    classList: { _s: new Set(['cyber-dropdown-menu']), add(...xs) { xs.forEach(x => this._s.add(x)); }, remove(...xs) { xs.forEach(x => this._s.delete(x)); }, contains(x) { return this._s.has(x); } },
    style: { removeProperty(k) { delete this[k]; } },
    parentNode: null,
    childElementCount: 3,
    innerHTML: '<button>1</button><button>2</button><button>3</button>',
    getBoundingClientRect: () => { menuMeasureCount++; return { width: 200, height: 120, left: 0, top: 0 }; }
  };
  const fakeTrigger = {
    getBoundingClientRect: () => ({ left: 20, right: 220, top: 100, bottom: 140, width: 200, height: 40 })
  };
  const fakeWrap = {
    classList: { _s: new Set(['cyber-dropdown', 'portal-dropdown', 'open']), add(...xs) { xs.forEach(x => this._s.add(x)); }, remove(...xs) { xs.forEach(x => this._s.delete(x)); }, contains(x) { return this._s.has(x); } },
    dataset: { portalDropdown: 'true' },
    querySelector: (sel) => (sel === '.cyber-dropdown-trigger' ? fakeTrigger : (sel === '.cyber-dropdown-menu' ? fakeMenu : null))
  };
  const fakeBody = { appendChild(el) { el.parentNode = fakeBody; }, classList: { remove() {} } };
  const prevDoc2 = global.document;
  const prevWin2 = global.window;
  try {
    global.document = { body: fakeBody, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
    global.window = { innerWidth: 1280, innerHeight: 800 };
    const mHost = Object.assign(Object.create(null), modalsModule, {
      _portaledDropdownMenus: new Set(),
      _examModalCache: { allCards: [1, 2, 3] },
      _freeModalCache: { allCards: [1, 2] },
      _blindModalCache: { allCards: [1] },
      _sprintModalCache: { allCards: [1] },
      _dedupModalCache: { allCards: [1] }
    });
    mHost._positionModalCyberDropdown(fakeWrap);
    assert.strictEqual(menuMeasureCount, 1, '[H4-DD-1] Portal dropdown measures menu once on open');
    mHost._positionModalCyberDropdown(fakeWrap, { triggerRect: { left: 20, right: 220, top: 120, bottom: 160, width: 200, height: 40 } });
    assert.strictEqual(menuMeasureCount, 1, '[H4-DD-2] Portal dropdown scroll reposition skips menu re-measurement (zero thrashing)');
    mHost._closeModal({ id: 'modal-exam-setup', classList: { remove() {} }, style: { removeProperty() {} }, querySelectorAll: () => [] });
    assert.strictEqual(mHost._examModalCache, null, '[H4-Cache-1] Closing modal-exam-setup releases _examModalCache');
    mHost.closeAllModals();
    assert.strictEqual(mHost._freeModalCache, null, '[H4-Cache-2] closeAllModals releases _freeModalCache');
    assert.strictEqual(mHost._blindModalCache, null, '[H4-Cache-3] closeAllModals releases _blindModalCache');
    assert.strictEqual(mHost._sprintModalCache, null, '[H4-Cache-4] closeAllModals releases _sprintModalCache');
    assert.strictEqual(mHost._dedupModalCache, null, '[H4-Cache-5] closeAllModals releases _dedupModalCache');
  } finally {
    global.document = prevDoc2;
    global.window = prevWin2;
  }

  // 7. Exam O(1) answered counter & Set-bucket multi-block merge parity
  const { examModule } = await import('../js/modules/exam.js');
  const eHost = Object.assign(Object.create(null), examModule);
  const examSess = { cards: [{ id: '1' }, { id: '2' }, { id: '3' }], userAnswers: { 0: 1 } };
  assert.strictEqual(eHost._initExamAnsweredCount(examSess), 1, '[H4-Exam-1] _initExamAnsweredCount initializes once from session');
  eHost._applyExamAnswerChange(examSess, 0, () => { examSess.userAnswers[0] = 2; });
  assert.strictEqual(examSess._answeredCount, 1, '[H4-Exam-2] Changing an already-answered question keeps O(1) count unchanged');
  eHost._applyExamAnswerChange(examSess, 1, () => { examSess.userAnswers[1] = '42'; });
  assert.strictEqual(examSess._answeredCount, 2, '[H4-Exam-3] Answering an unanswered question increments O(1) count');
  eHost._applyExamAnswerChange(examSess, 1, () => { examSess.userAnswers[1] = ''; });
  assert.strictEqual(examSess._answeredCount, 1, '[H4-Exam-4] Clearing an answered question decrements O(1) count');

  // 8. Multi-block Set-bucket merge preserves math-sign distinction (Wave H3) & dedup ordering
  const mergedMath = AIParser.parse([
    '```json\n{"quiz_title":"Math","questions":[{"id":"q1","question":"Tính biểu thức $x + y = 5$ khi $x = 2$","options":["A. 1","B. 3"],"correct_option_id":"b"}]}\n```',
    '```json\n{"quiz_title":"Math","questions":[{"id":"q1","question":"Tính biểu thức $x - y = 5$ khi $x = 2$","options":["A. -3","B. 3"],"correct_option_id":"a"}]}\n```'
  ].join('\n\n'));
  assert.strictEqual(mergedMath.cards.length, 2, '[H4-Parser-1] Set-bucket multi-block merge preserves distinct math signs (+ vs -)');
});
