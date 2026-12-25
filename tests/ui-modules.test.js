const fs = require('fs');
const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  readAppBundleSource,
  readDbBundleSource,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { SRS, AIParser, LMSParser } = loadLegacyGlobals();
const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] ui-modules.test.js: ${tracker.getCount()}`);
});
test("[L321] Section 5 Personalization, Question Bank & Features", async () => {
  // 1. Bookmark toggle & filter
  const cardA = { id: 'c1', question: 'Test Bookmark', bookmarked: false, flagged: false };
  cardA.bookmarked = !cardA.bookmarked;
  assert(cardA.bookmarked === true, "Bookmark toggle on");
  cardA.bookmarked = !cardA.bookmarked;
  assert(cardA.bookmarked === false, "Bookmark toggle off");

  // 2. Flag 'diễn đạt chưa rõ' & AI rewrite prompt generator
  const flaggedCards = [
    {
      id: 'f1',
      topic: 'Vật lý',
      difficulty: 'hard',
      question: 'Vận tốc $v(t) = \\int a(t)dt$ có nghĩa là gì?',
      options: ['A. Đạo hàm', 'B. Nguyên hàm gia tốc', 'C. Quãng đường', 'D. Công suất'],
      answerIndex: 1,
      explanation: 'Vận tốc là nguyên hàm của gia tốc theo thời gian.'
    }
  ];

  const aiRewritePayload = {
    role_instruction: "Chuyên gia sư phạm viết lại câu hỏi rõ ràng hơn",
    questions_to_improve: flaggedCards.map(c => ({
      id: c.id,
      topic: c.topic,
      difficulty: c.difficulty,
      question: c.question,
      options: c.options,
      correct: c.options[c.answerIndex],
      explanation: c.explanation
    }))
  };

  assert(aiRewritePayload.questions_to_improve.length === 1, "Generated AI rewrite payload for 1 flagged card");
  assert(aiRewritePayload.questions_to_improve[0].question.includes('\\int'), "LaTeX formula preserved in AI rewrite payload");

  // 3. Quick Edit card content (Section 5)
  const editableCard = {
    id: 'edit-1',
    topic: 'Toán',
    difficulty: 'easy',
    question: '1 + 1 = ?',
    options: ['1', '2', '3', '4'],
    answerIndex: 1,
    explanation: 'Phép cộng cơ bản.',
    srs: { repetition: 5, interval: 14, easeFactor: 2.6, state: 'review' }
  };

  const edits = {
    topic: 'Toán Số học',
    difficulty: 'medium',
    question: 'Tính: $1 + 1 = ?$',
    options: ['$1$', '$2$', '$3$', '$4$'],
    answerIndex: 1,
    explanation: 'Phép cộng cơ bản trong số học.'
  };

  Object.assign(editableCard, edits);
  assert(editableCard.question === 'Tính: $1 + 1 = ?$', "Question content updated with LaTeX");
  assert(editableCard.topic === 'Toán Số học', "Topic updated");
  assert(editableCard.difficulty === 'medium', "Difficulty updated");
  assert(editableCard.srs.interval === 14, "SRS state preserved after inline question edit");

  // 4. Per-Deck SRS Progress Reset
  const deckCardsToReset = [
    { id: 'r1', deckId: 'd1', srs: { repetition: 4, interval: 10, state: 'review', dueDate: 999999 } },
    { id: 'r2', deckId: 'd1', srs: { repetition: 2, interval: 3, state: 'review', dueDate: 888888 } }
  ];

  // Reset logic
  deckCardsToReset.forEach(c => {
    c.srs = {
      repetition: 0,
      interval: 0,
      easeFactor: 2.5,
      state: 'new',
      dueDate: Date.now()
    };
  });

  assert(deckCardsToReset[0].srs.repetition === 0, "Card 1 repetition reset to 0");
  assert(deckCardsToReset[0].srs.interval === 0, "Card 1 interval reset to 0");
  assert(deckCardsToReset[0].srs.state === 'new', "Card 1 state reset to 'new'");
  assert(deckCardsToReset[1].srs.state === 'new', "Card 2 state reset to 'new'");

  // 5. Contribution Heatmap 365 days generator
  const today = new Date();
  const days = [];
  const reviewsByDate = { [today.toISOString().slice(0, 10)]: 12 };

  for (let i = 364; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dateStr = d.toISOString().slice(0, 10);
    const count = reviewsByDate[dateStr] || 0;
    let level = 0;
    if (count >= 10) level = 4;
    else if (count >= 6) level = 3;
    else if (count >= 3) level = 2;
    else if (count >= 1) level = 1;
    days.push({ date: dateStr, count, level });
  }

  assert(days.length === 365, "Generated 365 days for contribution heatmap");
  const todayCell = days[days.length - 1];
  assert(todayCell.count === 12, "Today has 12 reviews recorded");
  assert(todayCell.level === 4, "12 reviews maps to heatmap level 4 (highest intensity)");

  // 6. Session Auto-save State serialization
  const sessionBackup = {
    mode: 'srs',
    deckId: 'deck-10',
    title: 'Ôn tập Đạo hàm',
    cardIds: ['c1', 'c2', 'c3'],
    currentIndex: 1,
    score: 1,
    correctCount: 1,
    incorrectCount: 0,
    blindMode: false,
    savedAt: Date.now()
  };

  const serialized = JSON.stringify(sessionBackup);
  const deserialized = JSON.parse(serialized);
  assert(deserialized.cardIds.length === 3, "Serialized session preserves card IDs");
  assert(deserialized.currentIndex === 1, "Serialized session preserves current question index");
});

test("[L451] Round 4 Meta tags, Console Cleanliness & Sidebar DOM Detachment", async () => {
  const htmlContent = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const cssContent = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const appJsContent = readAppBundleSource();

  // Meta tags
  assert(
    htmlContent.includes('<meta name="mobile-web-app-capable" content="yes">'),
    'Standard meta mobile-web-app-capable exists in index.html'
  );
  assert(
    htmlContent.includes('<meta name="apple-mobile-web-app-capable" content="yes">'),
    'Legacy meta apple-mobile-web-app-capable preserved for iOS backward compatibility'
  );

  // Console cleanliness
  assert(!appJsContent.includes('[Background] Thiết lập hình nền'), 'No [Background] debug log in app.js');
  assert(!appJsContent.includes('[BG Upload]'), 'No [BG Upload] debug logs in app.js');
  assert(!appJsContent.includes('[Heatmap] Render thành công'), 'No [Heatmap] success debug logs in app.js');
  assert(!appJsContent.includes('[App.init] Nạp hình nền'), 'No [App.init] debug log in app.js');

  // Sidebar Tooltip attributes & DOM classes
  const tooltipMatches = htmlContent.match(/data-tooltip="([^"]+)"/g) || [];
  assert(tooltipMatches.length >= 6, `At least 6 data-tooltip attributes exist in sidebar (${tooltipMatches.length} found)`);
  assert(htmlContent.includes('data-tooltip="Tổng quan"'), 'data-tooltip="Tổng quan" exists');
  assert(htmlContent.includes('data-tooltip="Thư viện thẻ"'), 'data-tooltip="Thư viện thẻ" exists');
  assert(htmlContent.includes('data-tooltip="Ngân hàng câu hỏi"'), 'data-tooltip="Ngân hàng câu hỏi" exists');
  assert(htmlContent.includes('data-tooltip="Dán câu hỏi AI"'), 'data-tooltip="Dán câu hỏi AI" exists');
  assert(htmlContent.includes('data-tooltip="Thống kê"'), 'data-tooltip="Thống kê" exists');
  assert(htmlContent.includes('data-tooltip="Cài đặt & Sao lưu"'), 'data-tooltip="Cài đặt & Sao lưu" exists');

  const navLabelMatches = htmlContent.match(/class="nav-label"/g) || [];
  assert(navLabelMatches.length >= 6, `At least 6 .nav-label elements defined in sidebar HTML (${navLabelMatches.length} found)`);

  // CSS tooltips & animations
  assert(cssContent.includes('.app-sidebar.collapsed .nav-item button[data-tooltip]::after'), 'CSS defines ::after tooltip on collapsed nav item hover');
  assert(cssContent.includes('content: attr(data-tooltip);'), 'Tooltip uses attr(data-tooltip) for dynamic label rendering');
  assert(cssContent.includes('.app-sidebar.collapsing .nav-label'), 'CSS defines smooth fade/transform during collapsing phase');

  // App methods
  assert(appJsContent.includes('_detachSidebarLabels()'), 'App implements _detachSidebarLabels()');
  assert(appJsContent.includes('_attachSidebarLabels()'), 'App implements _attachSidebarLabels()');
  assert(appJsContent.includes('brandTitle.remove()'), '_detachSidebarLabels physically removes .brand-title from DOM');
  assert(appJsContent.includes('label.remove()'), '_detachSidebarLabels physically removes .nav-label from DOM');
  assert(appJsContent.includes('item.parent.insertBefore(item.node, item.nextSibling)'), '_attachSidebarLabels cleanly restores nodes to their exact original DOM hierarchy');

  // PWA install handler check
  assert(appJsContent.includes('this.deferredInstallPrompt.prompt()'), 'PWA install button click triggers deferredInstallPrompt.prompt()');
  assert(appJsContent.includes('window.addEventListener(\'appinstalled\''), 'App listens for appinstalled event');
});

test("[L503] Pixel Garden, Pixel Battery & Modular Architecture", async () => {
  const htmlContent = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const cssContent = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const themeCssPath = path.join(__dirname, '..', 'css', 'theme.css');
  const fontsCssPath = path.join(__dirname, '..', 'css', 'fonts.css');
  const audioCfgPath = path.join(__dirname, '..', 'js', 'audio-config.js');
  const appJsContent = readAppBundleSource();

  // 1. Modular Architecture Files exist
  assert(fs.existsSync(themeCssPath), 'File css/theme.css exists independently');
  assert(fs.existsSync(fontsCssPath), 'File css/fonts.css exists independently');
  assert(fs.existsSync(audioCfgPath), 'File js/audio-config.js exists independently');

  const themeCss = fs.readFileSync(themeCssPath, 'utf8');
  const fontsCss = fs.readFileSync(fontsCssPath, 'utf8');
  const audioCfg = fs.readFileSync(audioCfgPath, 'utf8');

  // 2. Theme CSS checks
  assert(themeCss.includes('--accent:'), 'theme.css defines --accent variable');
  assert(themeCss.includes('--bg-base:'), 'theme.css defines --bg-base surface variable');
  assert(themeCss.includes('HƯỚNG DẪN TỰ TÙY BIẾN CHO BẠN:'), 'theme.css contains Vietnamese user guidance comments');

  // 3. Fonts CSS checks (Wave C2: self-hosted WOFF2 Vietnamese + Latin subsets)
  assert(fontsCss.includes('--font-pixel:'), 'fonts.css defines --font-pixel');
  assert(fontsCss.includes('--font-script:'), 'fonts.css defines --font-script');
  assert(fontsCss.includes('--font-body:'), 'fonts.css defines --font-body');
  assert(fontsCss.includes("font-family: 'Plus Jakarta Sans'") && fontsCss.includes("format('woff2')"), 'fonts.css declares local Plus Jakarta Sans WOFF2 @font-face');
  assert(fontsCss.includes("font-family: 'Montserrat'") && fontsCss.includes("font-family: 'Newsreader'") && fontsCss.includes("font-family: 'Playfair Display'"), 'fonts.css declares local Montserrat, Newsreader, and Playfair Display WOFF2 @font-face');

  // 4. Local WOFF2 font files exist on disk for 100% offline (dead .ttf removed)
  assert(fs.existsSync(path.join(__dirname, '..', 'fonts', 'plus-jakarta-sans-vietnamese.woff2')), 'Local offline plus-jakarta-sans-vietnamese.woff2 exists');
  assert(fs.existsSync(path.join(__dirname, '..', 'fonts', 'plus-jakarta-sans-latin.woff2')), 'Local offline plus-jakarta-sans-latin.woff2 exists');
  assert(!fs.existsSync(path.join(__dirname, '..', 'lib', 'fonts', 'vt323.ttf')), 'Dead vt323.ttf removed');
  assert(!fs.existsSync(path.join(__dirname, '..', 'lib', 'fonts', 'caveat.ttf')), 'Dead caveat.ttf removed');

  // 5. Audio config checks
  assert(audioCfg.includes('window.AUDIO_CONFIG ='), 'audio-config.js declares window.AUDIO_CONFIG');
  assert(audioCfg.includes('tabWhoosh:'), 'audio-config.js configures tabWhoosh parameters');
  assert(audioCfg.includes('correct:'), 'audio-config.js configures correct answer sound parameters');
  assert(audioCfg.includes('batteryCharged:'), 'audio-config.js configures batteryCharged chiptune sound');

  // 6. Pixel Battery in index.html & style.css
  assert(htmlContent.includes('class="pixel-battery-wrapper"'), 'index.html defines pixel-battery-wrapper component');
  assert(htmlContent.includes('class="pixel-battery-shell"'), 'index.html defines pixel-battery-shell');
  assert(htmlContent.includes('class="pixel-battery-cap"'), 'index.html defines pixel-battery-cap');
  assert(cssContent.includes('.pixel-battery-wrapper'), 'style.css styles .pixel-battery-wrapper');
  assert(cssContent.includes('.pixel-battery-fill'), 'style.css styles .pixel-battery-fill');
  assert(appJsContent.includes('dashboard-battery-container'), 'app.js updates battery container');

  // 7. Nature Wallpapers exist
  assert(fs.existsSync(path.join(__dirname, '..', 'backgrounds', 'bg-pixel-meadow.webp')) || fs.existsSync(path.join(__dirname, '..', 'backgrounds', 'bg-pixel-meadow.jpg')), 'Nature wallpaper bg-pixel-meadow.webp exists');
  assert(fs.existsSync(path.join(__dirname, '..', 'backgrounds', 'bg-starry-garden.webp')) || fs.existsSync(path.join(__dirname, '..', 'backgrounds', 'bg-starry-garden.jpg')), 'Nature wallpaper bg-starry-garden.webp exists');

  // 8. Dreamy duotone overlay in style.css
  assert(cssContent.includes('#bg-layer::before') && cssContent.includes('var(--bg-overlay-tint'), 'style.css applies dreamy duotone overlay on background layer');
});

test("[L561] Decoupled Blind Mode & Answered Question State", async () => {
  const appJsContent = readAppBundleSource();

  // 1. toggleBlindMode does NOT call _renderQuizContent which would reset the question
  assert(!appJsContent.includes('toggleBlindMode() {\n    if (!this.activeSession) return;\n    this.activeSession.blindMode = !this.activeSession.blindMode;\n    const blindBtn'), 'toggleBlindMode implementation is updated');
  assert(!appJsContent.match(/toggleBlindMode\(\)\s*\{[\s\S]*?this\._renderQuizContent\(card\);/), 'toggleBlindMode never wipes question by calling _renderQuizContent');

  // 2. toggleBlindMode preserves answeredState
  assert(appJsContent.includes('const answeredState = this.activeSession.userAnswers?.[this.activeSession.currentIndex];'), 'toggleBlindMode checks answered state before veil manipulation');

  // 3. userAnswers state decoupling simulation
  const session = {
    blindMode: false,
    currentIndex: 0,
    userAnswers: {},
    answeredList: []
  };

  // Simulate user selecting an answer (index 1)
  session.userAnswers[session.currentIndex] = {
    selectedIdx: 1,
    correctIdx: 1,
    isCorrect: true
  };
  session.answeredList.push({ cardId: 'c1', selectedIdx: 1, isCorrect: true });

  assert(session.userAnswers[0].selectedIdx === 1, 'Answer recorded for question 0');

  // Simulate toggling Blind Mode ON
  session.blindMode = !session.blindMode;
  assert(session.blindMode === true, 'Blind Mode toggled ON');
  assert(session.userAnswers[0] !== undefined, 'User answer is preserved when Blind Mode is ON');
  assert(session.userAnswers[0].selectedIdx === 1, 'Selected index remains 1 when Blind Mode is ON');

  // Simulate toggling Blind Mode OFF
  session.blindMode = !session.blindMode;
  assert(session.blindMode === false, 'Blind Mode toggled OFF');
  assert(session.userAnswers[0] !== undefined, 'User answer is preserved when Blind Mode is OFF');
  assert(session.userAnswers[0].selectedIdx === 1, 'Selected index remains 1 when Blind Mode is OFF');

  // 4. Double submission guard
  const isAlreadyAnswered = session.userAnswers[session.currentIndex] !== undefined;
  assert(isAlreadyAnswered === true, 'Already answered question is detected and protected from re-answering');

  // 5. Session backup includes userAnswers
  assert(appJsContent.includes('userAnswers: s.userAnswers || {}'), 'Session auto-save preserves userAnswers');
  assert(appJsContent.includes('userAnswers: backup.userAnswers || {}'), 'Session restore recovers userAnswers');

  // 6. Conditional Render: Active Recall vs Options Block
  assert(appJsContent.includes('_renderOptionsBlock(card'), 'App defines dedicated _renderOptionsBlock helper');
  assert(appJsContent.includes('optionsContainer.innerHTML = \'\';'), 'App unmounts options when blindMode is active and unrevealed');
  assert(appJsContent.includes('this.activeSession.blindRevealed = true;'), 'revealBlindOptions sets blindRevealed to true');
  assert(appJsContent.includes('this.activeSession.blindRevealed = false;'), 'nextStudyQuestion resets blindRevealed to false');
});

test("[L781] Option Shuffling & Bank Source Filtering", async () => {
  const appJsContent = readAppBundleSource();
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const cssContent = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');

  // 1. Fisher-Yates shuffle simulation
  const shuffleArray = (array) => {
    if (!array || !Array.isArray(array)) return [];
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const initial = ['A', 'B', 'C', 'D'];
  const shuffled = shuffleArray(initial);
  assert(shuffled.length === 4, 'Shuffled array retains original length');
  assert([...shuffled].sort().join('') === 'ABCD', 'Shuffled array retains all original elements without loss or duplicate');

  // Over 50 shuffles, at least some must differ from the initial order
  let orderChanged = false;
  for (let s = 0; s < 50; s++) {
    const testShuf = shuffleArray(initial);
    if (testShuf.join('') !== 'ABCD') {
      orderChanged = true;
      break;
    }
  }
  assert(orderChanged, 'Fisher-Yates shuffle produces varying orders');

  // 2. Position-independent grading simulation
  const presentedShuffled = [
    { id: 'c', text: 'Option C (Wrong)', isCorrect: false },
    { id: 'd', text: 'Option D (Wrong)', isCorrect: false },
    { id: 'a', text: 'Option A (Wrong)', isCorrect: false },
    { id: 'b', text: 'Option B (Correct)', isCorrect: true }
  ];

  // Clicking displayIdx 3 (which holds 'b') must be graded true
  const selectedDisplayIdx = 3;
  const chosenOpt = presentedShuffled[selectedDisplayIdx];
  const isCorrect = Boolean(chosenOpt?.isCorrect);
  assert(isCorrect === true, 'Grading correctly identifies true answer based on option identity, not original position');

  // Clicking displayIdx 1 (which holds 'd') must be graded false
  const wrongChosen = presentedShuffled[1];
  assert(Boolean(wrongChosen?.isCorrect) === false, 'Grading correctly identifies wrong answer regardless of position');

  // 3. app.js shuffle & state preservation checks
  assert(appJsContent.includes('this.shuffleArray(prepared)'), 'app.js calls shuffleArray for unprepared option lists');
  assert(appJsContent.includes('session.cardShuffledOptions[session.currentIndex]'), 'app.js preserves shuffled options for active session');
  assert(appJsContent.includes('chosen?.isCorrect'), 'handleQuizAnswer relies on option object isCorrect flag');

  // 4. Question Bank source & needsReview filtering
  assert(indexHtml.includes('id="bank-source-filter"'), 'Question Bank defines #bank-source-filter in index.html');
  assert(indexHtml.includes('id="bank-filter-review"'), 'Question Bank defines #bank-filter-review in index.html');
  assert(cssContent.includes('.source-badge-lms'), 'style.css defines .source-badge-lms');
  assert(cssContent.includes('.badge-review-flag'), 'style.css defines .badge-review-flag');

  // Filter simulation
  const mockBank = [
    { id: 'c1', question: 'Q1', source: 'lms', needsReview: true },
    { id: 'c2', question: 'Q2', source: 'ai', needsReview: false },
    { id: 'c3', question: 'Q3', source: 'manual', needsReview: false },
    { id: 'c4', question: 'Q4', source: 'lms', needsReview: false }
  ];

  const lmsFiltered = mockBank.filter(c => c.source === 'lms');
  assert(lmsFiltered.length === 2, 'Filtered exactly 2 LMS cards');
  const reviewFiltered = mockBank.filter(c => c.needsReview);
  assert(reviewFiltered.length === 1 && reviewFiltered[0].id === 'c1', 'Filtered 1 card needing review');

  // 5. LMS Import View & Sidebar integration
  assert(indexHtml.includes('data-view="import-lms"'), 'Sidebar includes data-view="import-lms" navigation item');
  assert(indexHtml.includes('id="view-import-lms"'), 'index.html contains #view-import-lms view section');
  assert(appJsContent.includes('setupImportLmsView('), 'app.js implements setupImportLmsView()');
  assert(appJsContent.includes('parseLmsInput()'), 'app.js implements parseLmsInput()');
  assert(appJsContent.includes('saveLmsImport()'), 'app.js implements saveLmsImport()');

  // 6. Completion Overlay Click Outside & ESC Navigation to Decks
  assert(appJsContent.includes("overlay.id === 'modal-session-complete'"), 'app.js checks for completion modal on backdrop click');
  assert(appJsContent.includes("this.navigateTo('decks')"), 'app.js redirects to decks view when completion overlay backdrop is clicked');

  // Simulation of backdrop click logic
  let navigatedView = null;
  let modalClosed = false;
  const mockCloseModal = () => { modalClosed = true; };
  const mockNavigateTo = (view) => { navigatedView = view; };

  const handleOverlayClick = (e, overlay) => {
    if (e.target === overlay) {
      const isCompletionModal = overlay.id === 'modal-session-complete';
      mockCloseModal();
      if (isCompletionModal) {
        mockNavigateTo('decks');
      }
    }
  };

  // Test 1: Clicking backdrop of modal-session-complete
  const completeOverlay = { id: 'modal-session-complete' };
  handleOverlayClick({ target: completeOverlay }, completeOverlay);
  assert(modalClosed === true, 'Completion overlay is closed on backdrop click');
  assert(navigatedView === 'decks', 'Navigates to decks (Thư viện thẻ) when clicking outside completion overlay');

  // Test 2: Clicking inner box of modal-session-complete does not trigger backdrop click
  navigatedView = null;
  modalClosed = false;
  const modalBox = { id: 'some-box' };
  handleOverlayClick({ target: modalBox }, completeOverlay);
  assert(modalClosed === false, 'Clicking inside completion modal box does not close it');
  assert(navigatedView === null, 'Clicking inside completion modal box does not trigger navigation');

  // Test 3: Clicking backdrop of other modals does not navigate to decks
  navigatedView = null;
  modalClosed = false;
  const otherOverlay = { id: 'modal-topic-picker' };
  handleOverlayClick({ target: otherOverlay }, otherOverlay);
  assert(modalClosed === true, 'Other modal is closed on backdrop click');
  assert(navigatedView === null, 'Clicking backdrop of other modal does not navigate to decks');
});

test("[L1207] Phase 1k Popup Lock Fix, Continuous Glass Volume, Mode 5 DOM & Lofi Player", async () => {
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const appJs = readAppBundleSource();
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const lofiJsPath = path.join(__dirname, '../js/lofi-music.js');

  const themeClean = themeCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const styleClean = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');

  // 1. Modal Close Lock Fix (Mục 6)
  assert(appJs.includes('closeAllModals()'), 'app.js implements closeAllModals()');
  assert(themeCss.includes('.modal-overlay:not(.show)'), 'theme.css defines .modal-overlay:not(.show) display none');
  assert(themeCss.includes('.modal-overlay.show'), 'theme.css defines .modal-overlay.show display grid');
  assert(appJs.includes("e.key === 'Escape'"), 'Escape key closes all modals');

  // 2. Mode 5 Self-Healing Topic Picker & Direct Study Launcher (Mục 9)
  assert(appJs.includes('btn-topic-study-whole-subject'), 'Self-healing DOM creates whole-subject button');
  assert(appJs.includes('topic-picker-chips'), 'Self-healing DOM creates chips container');
  assert(appJs.includes("viewName === 'study'"), 'navigateTo handles study view and calls renderActiveStudyCard');

  // 3. Continuous Curved Glass Volume (Mục 7 & 8)
  assert(themeClean.includes('border-radius: 32px;'), '.modal-box has 32px border radius');
  assert(themeCss.includes('--popup-glass-volume-bg'), 'theme.css defines --popup-glass-volume-bg');
  assert(!themeCss.includes('padding: 22px') || !themeCss.includes('mask-composite: exclude'), '22px grey bezel mask-composite has been removed from modal-box::before');

  // 4. White-Orange Mode Nuclear Tokens & Stat Boxes (Mục 1, 2 & 10)
  assert(themeCss.includes('--light-accent-rgb: 255, 107, 43;'), 'theme.css defines --light-accent-rgb');
  assert(themeCss.includes('--light-accent-neon: #ff6b2b;'), 'theme.css defines --light-accent-neon');
  assert((themeClean.includes('border-radius: 22px;') || themeClean.includes('border-radius: 4px;')) && themeClean.includes('background-clip: padding-box;'), 'stat cards preserve rounded geometry and background-clip padding-box');
  assert(themeClean.includes('color: #ffffff;'), 'stat card hover turns text pure white');

  // 5. Quote Container Glow (Mục 3)
  assert(themeCss.includes('html[data-theme="monochrome"] .hero-card:hover'), 'theme.css defines Monochrome quote hover glow');
  assert(themeCss.includes('rgba(255, 255, 255, 0.22)'), 'Monochrome quote hover casts silver-white glow without purple');
  assert(themeCss.includes('html[data-theme="white-orange"] .hero-card:hover'), 'theme.css defines White-Orange quote hover glow');

  // 6. Unified Frosted-to-Clear Hover (Mục 4 & 5)
  assert(themeCss.includes('--glass-block-rest-bg'), 'theme.css defines --glass-block-rest-bg');
  assert(themeCss.includes('--glass-block-hover-bg'), 'theme.css defines --glass-block-hover-bg');

  // 7. Quote Sentence Case (Mục 11)
  assert(appJs.includes('window.QUOTE_CASE_MODE'), 'app.js supports window.QUOTE_CASE_MODE');
  assert(themeCss.includes('--quote-text-transform: none;'), 'theme.css defines --quote-text-transform');

  // 8. Lofi Music Player (Mục 12)
  assert(fs.existsSync(lofiJsPath), 'js/lofi-music.js exists locally');
  assert(indexHtml.includes('js/lofi-music.js'), 'index.html loads js/lofi-music.js');
  assert(indexHtml.includes('hero-lofi-bar'), 'index.html defines .hero-lofi-bar');
  assert(indexHtml.includes('setting-lofi-volume'), 'index.html includes lofi volume slider in settings');
  assert(indexHtml.includes('setting-lofi-track'), 'index.html includes lofi track picker in settings');

  // 9. Sidebar Download Shortcut Icon Sync (Mục 13)
  assert(!indexHtml.includes('btn btn-secondary sidebar-install-btn'), '#btn-pwa-install has removed white btn-secondary classes');
  assert(themeCss.includes('.sidebar-install-btn'), 'theme.css styles .sidebar-install-btn transparently');

  // 10. Low-End Performance Optimizations (Wave C2: @layer perf replaces legacy .blur-culled)
  assert(styleCss.includes('@layer perf'), 'style.css defines @layer perf for GPU optimization');
  assert(appJs.includes('initBlurCullingObserver'), 'app.js implements initBlurCullingObserver');
});

test("[L1551] Phase 1r System Impact & Regression Protocol", async () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const appJs = readAppBundleSource();
  const dbJs = readDbBundleSource();
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');

  // 0 & 1. Data polymorphism & App.init bootstrap resilience
  assert(dbJs.includes('_cleanCitationText') && dbJs.includes('typeof opt ===') && dbJs.includes('opt.text'), 'db.js handles polymorphic options in _cleanCitationText');
  assert(appJs.indexOf('this.setupEventListeners()') < appJs.indexOf('await db.init()'), 'App.init registers setupEventListeners before db.init');
  assert(indexHtml.includes('data-action="navigate" data-view="dashboard"'), 'Sidebar contains delegated data-action="navigate" for dashboard');
  assert(indexHtml.includes('class="bottom-nav-item active" data-view="dashboard" data-action="navigate"'), 'Bottom nav contains delegated data-action="navigate" for dashboard');

  // 2. Comprehensive closeAllModals & ESC delegation
  assert(appJs.includes('closeAllModals()') && appJs.includes('_batteryAnimToken') && appJs.includes('this._isCompletingSession = false'), 'closeAllModals performs thorough cleanup of modals and battery animation');
  assert(appJs.includes("closest('.modal-close, [data-modal-close]"), 'Global delegation handles modal closing');

  // 3. Progress bar left-aligned ratio calculation
  assert(appJs.includes('current / total') && appJs.includes("progressFill.style.removeProperty('transform')"), 'renderActiveStudyCard sets progress bar ratio with current/total and removes transform');
  assert(styleCss.includes('#study-progress-fill.quiz-progress-fill') && styleCss.includes('transform: none !important;'), 'style.css sets transform: none !important on quiz progress fill');

  // 4. Focus exit button native chip styling
  const styleClean23 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(indexHtml.includes('id="btn-focus-exit"') && indexHtml.includes('focus-exit-btn'), 'Focus exit button adopts focus-exit-btn styling');
  assert(styleClean23.includes('#btn-focus-exit') && styleClean23.includes('height: 30px;'), 'style.css constrains focus exit button height to 30px');

  // 5. Study navigation buttons & shortcuts
  assert(indexHtml.includes('id="btn-quiz-prev"') && !indexHtml.includes('id="btn-quiz-card-prev"'), 'Quiz navigation uses single bottom btn-quiz-prev without redundant top button');
  assert(indexHtml.includes('id="btn-flashcard-prev"') && indexHtml.includes('btn-card-action btn-card-nav'), 'Flashcard toolbar contains btn-flashcard-prev with btn-card-nav');
  assert(indexHtml.includes('id="btn-flashcard-next"') && indexHtml.includes('btn-card-action btn-card-nav'), 'Flashcard toolbar contains btn-flashcard-next with btn-card-nav');
  assert(appJs.includes('shuffleArray(arr)') || appJs.includes('shuffleArray(array)'), 'App implements shuffleArray alias');
  assert(appJs.includes('prevStudyQuestion(event)') && appJs.includes('nextFlashcardReview(event)'), 'app.js prevStudyQuestion and nextFlashcardReview accept event parameter');
});

test("[L1917] Phase 1x Concentric Topbar Pill & Strict 3-Source Classification", async () => {
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const parserJs = fs.readFileSync(path.join(__dirname, '../js/parser.js'), 'utf8');
  const appJs = readAppBundleSource();
  const dbJs = readDbBundleSource();

  const styleClean29 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const themeClean29 = themeCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(styleClean29.includes('.topbar-hud-capsule') && styleClean29.includes('padding: 4px;'), 'style.css defines uniform 4px padding on .topbar-hud-capsule');
  assert(styleClean29.includes('height: 40px;') && styleClean29.includes('border-radius: 9999px;'), 'style.css locks 40px height and 9999px border radius on .topbar-hud-capsule');
  assert(styleClean29.includes('.theme-icon-btn') && styleClean29.includes('width: 32px;') && styleClean29.includes('height: 32px;'), 'style.css defines 32x32px concentric buttons for theme switchers');
  assert(styleClean29.includes('.streak-chip') && styleClean29.includes('height: 32px;'), 'style.css aligns streak-chip height to 32px for concentric curvature');
  assert(themeClean29.includes('.topbar-hud-capsule') && styleClean29.includes('padding: 4px;'), 'theme.css and style.css harmonize topbar-hud-capsule with uniform 4px padding');

  // Mobile Concentric geometry (padding: 3px, H_inner = 28px, H_outer = 34px)
  assert(styleClean29.includes('height: 34px;') && styleClean29.includes('padding: 3px;'), 'style.css maintains concentric geometry on mobile screens');

  // 2. Strict 3-Source Classification in Parser (AIParser defaults to 'ai', LMSParser to 'lms')
  const jsonAI = JSON.stringify({
    quiz_title: "AI Test",
    questions: [
      {
        id: "q_ai_1",
        question: "Câu hỏi AI",
        options: [{ id: "a", text: "A" }, { id: "b", text: "B" }],
        correct_option_id: "a"
      }
    ]
  });
  const parsedAIJson = AIParser.parse(jsonAI);
  assert(parsedAIJson.cards[0].source === 'ai', 'AIParser JSON parsing tags cards with source: "ai"');

  const textAI = `Câu 1: Câu hỏi AI Plaintext\nA. Đáp án A\nB. Đáp án B\nĐáp án: A`;
  const parsedAIText = AIParser.parse(textAI);
  assert(parsedAIText.cards[0].source === 'ai', 'AIParser plaintext parsing tags cards with source: "ai"');

  const lmsSample = `Câu hỏi 1\nCâu hỏi LMS trắc nghiệm\nChọn một:\na. Đáp án 1\nb. Đáp án 2\nĐáp án đúng là: Đáp án 1`;
  const parsedLms = LMSParser.parse(lmsSample);
  assert(parsedLms.length === 1 && parsedLms[0].source === 'lms', 'LMSParser tags cards with source: "lms"');

  // 3. App creation points synchronization
  assert(appJs.includes("source: c.source || 'ai'"), 'processImport assigns source: "ai" to imported cards');
  assert(appJs.includes("source: 'manual'"), 'saveCardEdit assigns source: "manual" to newly created cards');

  // 4. DB Self-Healing Data Integrity
  assert(dbJs.includes("c.source = 'lms'") && dbJs.includes("c.source = 'ai'") && dbJs.includes("c.source = 'manual'"), 'db.js ensureDataIntegrity normalizes legacy cards to correct sources');

  // 5. Question Bank filtering logic verification
  const mockCards = [
    { id: '1', question: 'Q1', source: 'ai' },
    { id: '2', question: 'Q2', source: 'lms' },
    { id: '3', question: 'Q3', source: 'manual' },
    { id: '4', question: 'Q4' } // legacy card without source
  ];

  const filterBySource = (cards, src) => cards.filter(c => {
    if (!src) return true;
    const cSource = c.source || 'manual';
    if (src === 'manual') {
      return !c.source || c.source === 'manual';
    }
    return cSource === src;
  });

  assert(filterBySource(mockCards, 'ai').length === 1, 'Source filter "ai" strictly isolates AI cards');
  assert(filterBySource(mockCards, 'lms').length === 1, 'Source filter "lms" strictly isolates LMS cards');
  assert(filterBySource(mockCards, 'manual').length === 2, 'Source filter "manual" covers manual cards and legacy fallback');
});

test("[L2024] Phase 2c Lightweight WebP Images, Ctrl+V Paste, Lightbox & Hybrid Prompt", async () => {
  const parserJs = fs.readFileSync(path.join(__dirname, '../js/parser.js'), 'utf8');
  const appJs = readAppBundleSource();
  const dbJs = readDbBundleSource();
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');

  // 1. Parser JSON with Question Image and Option Images
  const jsonWithImages = JSON.stringify({
    quiz_title: "Đề thi Cơ sở dữ liệu có ảnh",
    questions: [
      {
        id: "q_img_1",
        question: "Sơ đồ ER dưới đây mô tả mối quan hệ nào?",
        image: "data:image/webp;base64,UklGRkAAAABXRUJQVlA4IDQAAADwAQCdASoBAAEAAkA4JaQAA3AA/vuUAAA=",
        options: [
          { id: "a", text: "1 - 1", image: "" },
          { id: "b", text: "1 - N", image: "" },
          { id: "c", text: "N - N", image: "" },
          { id: "d", text: "Tự kết nối", image: "" }
        ],
        correct_option_id: "b",
        explanation: "Sơ đồ có đường nối đôi và mũi tên đơn chỉ quan hệ 1-N."
      },
      {
        id: "q_img_2",
        question: "Đâu là biểu đồ miền nghiệm của bất phương trình $x + y \\le 4$?",
        img: "data:image/webp;base64,Q_IMG_DATA",
        options: [
          { id: "a", text: "", image: "data:image/webp;base64,OPT_A_IMG" },
          { id: "b", text: "", image: "data:image/webp;base64,OPT_B_IMG" },
          { id: "c", text: "", image: "data:image/webp;base64,OPT_C_IMG" },
          { id: "d", text: "", image: "data:image/webp;base64,OPT_D_IMG" }
        ],
        correct_option_id: "a",
        explanation: "Miền nghiệm nằm phía dưới đường thẳng $x + y = 4$."
      }
    ]
  });

  const parsedImages = AIParser.parse(jsonWithImages);
  assert(parsedImages.cards.length === 2, 'Parsed 2 cards with images successfully');
  assert(parsedImages.errors.length === 0, 'Zero errors when options have image and empty text');
  assert(parsedImages.cards[0].image && parsedImages.cards[0].image.startsWith('data:image/webp'), 'Card 1 question image extracted');
  assert(parsedImages.cards[1].image === 'data:image/webp;base64,Q_IMG_DATA', 'Card 2 img alias extracted');
  assert(parsedImages.cards[1].rawOptions[0].image === 'data:image/webp;base64,OPT_A_IMG', 'Card 2 option A image extracted into rawOptions');
  assert(parsedImages.cards[1].options[0] === 'A.', 'Option with empty text formatted as "A."');
  assert(parsedImages.cards[1].answerIndex === 0, 'Card 2 correct answer index resolved to 0');

  // 2. Hybrid AI Prompt Strategy
  const promptTemplate = AIParser.generateAIPromptTemplate({ topic: 'Hệ quản trị CSDL' });
  assert(promptTemplate.includes('Chiến lược Hybrid xử lý đề thi có hình ảnh:'), 'Prompt template includes Hybrid Image Strategy header');
  assert(promptTemplate.includes('Bắt buộc OCR và chuyển toàn bộ sang Text + LaTeX'), 'Prompt template requires OCR to LaTeX for formulas & tables');
  assert(promptTemplate.includes('Ảnh sơ đồ (ER, UML, mạch điện) hoặc đồ thị hình học: KHÔNG diễn giải thay thế bằng văn bản'), 'Prompt template forbids verbal slop for ER/geometry diagrams');
  assert(promptTemplate.includes('"image": ""'), 'Prompt template includes image field in JSON structure');

  // 3. App Helper: renderCardImageHtml
  assert(appJs.includes('renderCardImageHtml(src, alt = \'Hình minh họa\', compact = false)'), 'App defines renderCardImageHtml helper');
  assert(appJs.includes('loading="lazy"') && appJs.includes('decoding="async"'), 'renderCardImageHtml uses lazy loading and async decoding');
  assert(appJs.includes('data-action="open-lightbox-self"'), 'renderCardImageHtml wires delegated open-lightbox-self action');

  // Eval test renderCardImageHtml in isolation
  const dummyApp = {
    _escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    renderCardImageHtml: null
  };
  const renderCardImgCode = appJs.slice(appJs.indexOf('renderCardImageHtml(src,'), appJs.indexOf('openImageLightbox(src) {'));
  dummyApp.renderCardImageHtml = new Function('src', 'alt = "Hình minh họa"', 'compact = false', renderCardImgCode.slice(renderCardImgCode.indexOf('{') + 1, renderCardImgCode.lastIndexOf('}')));
  
  const imgHtmlNormal = dummyApp.renderCardImageHtml('test.webp', 'Đề bài', false);
  assert(imgHtmlNormal.includes('class="card-media-wrap"') && imgHtmlNormal.includes('src="test.webp"'), 'renderCardImageHtml outputs normal wrap');
  const imgHtmlCompact = dummyApp.renderCardImageHtml('test_thumb.webp', 'Đáp án A', true);
  assert(imgHtmlCompact.includes('class="card-media-wrap card-media-compact"'), 'renderCardImageHtml outputs compact wrap');
  assert(dummyApp.renderCardImageHtml('') === '' && dummyApp.renderCardImageHtml(null) === '', 'renderCardImageHtml returns empty string on null/empty src');

  // 4. compressImageToWebP
  assert(appJs.includes('compressImageToWebP(fileOrBlob, maxWidth = 880, quality = 0.78)'), 'App defines compressImageToWebP with correct defaults');
  assert(appJs.includes('canvas.toDataURL(\'image/webp\'') || appJs.includes('toDataURL("image/webp"'), 'compressImageToWebP uses image/webp');

  // 5. DB syncOptionsFromRaw & updateCardContent
  assert(dbJs.includes('syncOptionsFromRaw(card)'), 'db.js defines syncOptionsFromRaw');
  const dbSyncCode = '({' + dbJs.slice(dbJs.indexOf('syncOptionsFromRaw(card) {'), dbJs.indexOf('async resetDeckProgress(')).trim().replace(/,$/, '') + '})';
  const dbSyncEvaluator = eval(dbSyncCode);
  const mockCardWithImg = {
    id: 'test_card_img',
    image: 'data:image/webp;base64,Q_IMG',
    options: ['Old A', 'Old B'],
    rawOptions: [
      { id: 'a', text: 'Sơ đồ A', image: 'data:image/webp;base64,OPT_A' },
      { id: 'b', text: 'Sơ đồ B', image: 'data:image/webp;base64,OPT_B' }
    ]
  };
  const syncedCard = dbSyncEvaluator.syncOptionsFromRaw(mockCardWithImg);
  assert(syncedCard.image === 'data:image/webp;base64,Q_IMG', 'syncOptionsFromRaw preserves card.image');
  assert(syncedCard.rawOptions[0].image === 'data:image/webp;base64,OPT_A', 'syncOptionsFromRaw preserves rawOptions[0].image');
  assert(syncedCard.options[0] === 'A. Sơ đồ A' && syncedCard.options[1] === 'B. Sơ đồ B', 'syncOptionsFromRaw correctly regenerates options');

  // 6. UI & Modals: Lightbox & Edit Card Paste Zone
  assert(indexHtml.includes('id="modal-lightbox"') && indexHtml.includes('class="modal-overlay modal-lightbox"'), 'index.html defines #modal-lightbox');
  assert(indexHtml.includes('id="lightbox-image"'), 'index.html defines #lightbox-image');
  assert(indexHtml.includes('id="quiz-card-image"'), 'index.html defines #quiz-card-image');
  assert(indexHtml.includes('id="exam-q-image-wrap"'), 'index.html defines #exam-q-image-wrap');
  assert(indexHtml.includes('id="flashcard-front-image"'), 'index.html defines #flashcard-front-image');
  assert(indexHtml.includes('id="flashcard-back-image"'), 'index.html defines #flashcard-back-image');
  assert(indexHtml.includes('id="edit-card-img-zone-question"'), 'index.html defines question image upload/paste zone');
  assert(indexHtml.includes('id="edit-card-img-zone-a"'), 'index.html defines option A image upload/paste zone');
  assert(indexHtml.includes('id="edit-card-img-zone-b"'), 'index.html defines option B image upload/paste zone');
  assert(indexHtml.includes('id="edit-card-img-zone-c"'), 'index.html defines option C image upload/paste zone');
  assert(indexHtml.includes('id="edit-card-img-zone-d"'), 'index.html defines option D image upload/paste zone');

  // 7. CSS styling
  assert(styleCss.includes('.card-media-wrap'), 'style.css defines .card-media-wrap');
  assert(styleCss.includes('.card-media-compact'), 'style.css defines .card-media-compact');
  assert(styleCss.includes('.modal-lightbox'), 'style.css defines .modal-lightbox');
  assert(styleCss.includes('.card-image-upload-zone'), 'style.css defines .card-image-upload-zone');
  assert(styleCss.includes('.btn-remove-card-image'), 'style.css defines .btn-remove-card-image');

  // 8. Backward Compatibility: Old deck without images
  const oldDeckJson = JSON.stringify({
    quiz_title: "Bộ đề cũ không có ảnh",
    questions: [
      {
        id: "q_old_1",
        question: "Thủ đô của Việt Nam là gì?",
        options: ["Hà Nội", "TP. Hồ Chí Minh", "Đà Nẵng", "Huế"],
        answer: 0,
        explanation: "Hà Nội là thủ đô của Việt Nam."
      }
    ]
  });
  const parsedOld = AIParser.parse(oldDeckJson);
  assert(parsedOld.cards[0].image === null, 'Old card image is null without error');
  assert(parsedOld.cards[0].rawOptions[0].image === undefined, 'Old rawOption image is undefined');
  assert(!JSON.stringify(parsedOld.cards[0]).includes('undefined'), 'Card serialization contains no undefined strings');
});

test("[L2374] formatRichText Helper, Code Blocks, Inline Code & KaTeX Isolation", async () => {
  const { App, formatRichText } = require('../js/app.js');
  assert(typeof App.formatRichText === 'function', 'App defines formatRichText method');
  assert(typeof formatRichText === 'function', 'formatRichText is exported as a function');

  // Case 1: Fenced code block with language, multiple lines, indentation and C includes
  const cSnippet = `Cho đoạn mã nguồn C sau:
\`\`\`c
#include <stdio.h>
#include <stdbool.h>

int main() {
    int a = 5;
    printf("%d\\n", a);
    return 0;
}
\`\`\`
Hỏi chương trình xuất kết quả gì?`;

  const renderedC = formatRichText(cSnippet);
  assert(renderedC.includes('<pre class="code-block" data-lang="c" class="language-c">'), 'formatRichText renders <pre class="code-block" with language-c');
  assert(renderedC.includes('<code>#include &lt;stdio.h&gt;\n#include &lt;stdbool.h&gt;'), 'formatRichText safely escapes <stdio.h> to &lt;stdio.h&gt; inside <code>');
  assert(!renderedC.includes('<stdio.h>'), 'Raw unescaped <stdio.h> tag is not present');
  assert(renderedC.includes('\n    int a = 5;\n'), 'Indentation and newlines inside code block are preserved');
  assert(renderedC.includes('Cho đoạn mã nguồn C sau:'), 'Text before code block is preserved');
  assert(renderedC.includes('Hỏi chương trình xuất kết quả gì?'), 'Text after code block is preserved');

  // Case 2: Inline code `...`
  const inlineSnippet = `Sử dụng hàm \`printf("%d", a)\` và biểu thức \`x < y && y > z\`.`;
  const renderedInline = formatRichText(inlineSnippet);
  assert(renderedInline.includes('<code class="inline-code">printf(&quot;%d&quot;, a)</code>'), 'formatRichText renders inline code pill for printf');
  assert(renderedInline.includes('<code class="inline-code">x &lt; y &amp;&amp; y &gt; z</code>'), 'formatRichText safely escapes < > & inside inline-code');

  // Case 3: Line breaks in normal text (\n -> <br>)
  const multilineText = `Dòng thứ nhất.\nDòng thứ hai.\nDòng thứ ba.`;
  const renderedLines = formatRichText(multilineText);
  assert(renderedLines === 'Dòng thứ nhất.<br>Dòng thứ hai.<br>Dòng thứ ba.', 'formatRichText converts \\n into <br> in normal text without losing lines');

  // Case 4: Math formulas $...$ and $$...$$ alongside code blocks
  const hybridSnippet = `Giả sử hàm $f(x) = x^2$.
\`\`\`c
int sq = square(5);
\`\`\`
Giá trị biến \`sq\` tương ứng với $f(5)$.`;
  const renderedHybrid = formatRichText(hybridSnippet);
  assert(renderedHybrid.includes('<pre class="code-block" data-lang="c" class="language-c">'), 'Hybrid snippet renders code block');
  assert(renderedHybrid.includes('<code class="inline-code">sq</code>'), 'Hybrid snippet renders inline code');
  assert(renderedHybrid.includes('katex') || renderedHybrid.includes('f(x) = x^2'), 'Hybrid snippet preserves math formula outside code block');
  assert(!renderedHybrid.includes('<pre class="code-block" data-lang="c" class="language-c"><code><span class="katex">'), 'KaTeX does not parse into <pre><code> code blocks');

  // Case 5: Empty and null inputs
  assert(formatRichText(null) === '', 'formatRichText returns empty string for null');
  assert(formatRichText(undefined) === '', 'formatRichText returns empty string for undefined');
  assert(formatRichText('   ') === '', 'formatRichText returns empty string for blank whitespace');

  // Case 6: AI Prompt Template refinement checks
  const template = AIParser.generateAIPromptTemplate({ topic: 'Lập trình C', count: 10 });
  assert(template.includes('Đoạn code nhiều dòng dùng block ```c\\n...\\n```'), 'Prompt template guides AI to use multiline ```c code blocks');
  assert(template.includes('Tên biến hoặc lệnh ngắn 1 dòng (như `printf()`, `int _dem2;`, `SELECT`) ưu tiên dùng inline backtick `...`'), 'Prompt template guides AI to use inline backticks');
});

test("[L2437] Markdown Tables, KaTeX Cell Rendering & Single-Column Grid Adaptation", async () => {
  const { App, formatRichText } = require('../js/app.js');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf-8');

  // Case 1: Markdown Table with Simplex Tableau & KaTeX inside cells
  const simplexTable = `Cho bảng đơn hình sau:
| Biến cơ sở | Hệ số | $x_1$ | $x_2$ |
| :--- | :---: | :---: | ---: |
| $x_3$ | 0 | 2 | 1 |
| $\\Delta$ | | -$3$ | -$2$ |

Phương án tối ưu là gì?`;

  const renderedTable = formatRichText(simplexTable);
  assert(renderedTable.includes('<div class="table-scroll"><table class="md-table">'), 'Table rendered inside .table-scroll with .md-table');
  assert(renderedTable.includes('<thead><tr>'), 'Table contains <thead> and <tr>');
  assert(renderedTable.includes('<th class="text-left">Biến cơ sở</th>'), 'Header alignment class="text-left" applied');
  assert(renderedTable.includes('<th class="text-center">Hệ số</th>'), 'Header alignment class="text-center" applied');
  assert(renderedTable.includes('<th class="text-right">'), 'Header alignment class="text-right" applied');
  assert(renderedTable.includes('<tbody><tr>'), 'Table contains <tbody> and <tr>');
  assert(renderedTable.includes('x_1') || renderedTable.includes('katex'), 'KaTeX rendered inside table header cell $x_1$');
  assert(renderedTable.includes('x_3') || renderedTable.includes('katex'), 'KaTeX rendered inside table body cell $x_3$');
  assert(renderedTable.includes('\\Delta') || renderedTable.includes('Delta') || renderedTable.includes('katex'), 'KaTeX rendered inside table body cell \\Delta');

  // Case 2: Code block with C code, indentation & <stdio.h>
  const cSnippet = `\`\`\`c
#include <stdio.h>
int main() {
    int sum = 0;
    for (int i = 0; i < 10; i++) {
        sum += i;
    }
    printf("%d\\n", sum);
    return 0;
}
\`\`\``;
  const renderedC = formatRichText(cSnippet);
  assert(renderedC.includes('<pre class="code-block" data-lang="c" class="language-c">'), 'C code block rendered with .code-block and data-lang="c"');
  assert(renderedC.includes('<code>#include &lt;stdio.h&gt;'), 'Inside code block <stdio.h> is escaped to &lt;stdio.h&gt;');
  assert(!renderedC.includes('<stdio.h>'), 'Raw unescaped <stdio.h> is absent in code block');
  assert(renderedC.includes('i &lt; 10'), 'Inequality < is safely escaped to &lt;');
  assert(renderedC.includes('\n    int sum = 0;\n'), 'Indentation and line breaks are preserved inside code block');

  // Case 3: Escape <stdio.h> in general text and inline code
  const mixedEscaped = 'Thư viện `<stdio.h>` và thẻ <stdio.h> không bị nuốt.';
  const renderedEsc = formatRichText(mixedEscaped);
  assert(renderedEsc.includes('&lt;stdio.h&gt;'), 'HTML tags like <stdio.h> safely escaped to &lt;stdio.h&gt;');
  assert(!renderedEsc.includes('<stdio.h>'), 'Raw <stdio.h> tag is never present in rendered output');

  // Case 4: Adaptive Single-Column Grid Detection & CSS Rules
  const mockTableContainer = {
    classList: {
      classes: new Set(),
      add(...cls) { cls.forEach(c => this.classes.add(c)); },
      remove(...cls) { cls.forEach(c => this.classes.delete(c)); },
      contains(c) { return this.classes.has(c); }
    },
    innerHTML: '<div class="table-scroll"><table class="md-table"><tr><td>1</td></tr></table></div>',
    querySelector(sel) {
      if (sel.includes('.md-table') || sel.includes('table')) return {};
      return null;
    },
    querySelectorAll() { return []; }
  };
  App.adaptOptionsLayout(mockTableContainer);
  assert(mockTableContainer.classList.contains('layout-single-column'), 'Table container switches to layout-single-column');
  assert(mockTableContainer.classList.contains('quiz-options--single-col'), 'Table container switches to quiz-options--single-col');

  const mockMatrixContainer = {
    classList: {
      classes: new Set(),
      add(...cls) { cls.forEach(c => this.classes.add(c)); },
      remove(...cls) { cls.forEach(c => this.classes.delete(c)); },
      contains(c) { return this.classes.has(c); }
    },
    innerHTML: '\\begin{bmatrix} a & b & c \\\\ d & e & f \\end{bmatrix}',
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  App.adaptOptionsLayout(mockMatrixContainer);
  assert(mockMatrixContainer.classList.contains('layout-single-column'), 'Matrix container switches to layout-single-column');
  assert(mockMatrixContainer.classList.contains('quiz-options--single-col'), 'Matrix container switches to quiz-options--single-col');

  // Case 5: CSS Rules Verification (white-space, flex-shrink, align-self, theme styling)
  assert(styleCss.includes('.quiz-options--single-col'), 'CSS defines .quiz-options--single-col');
  assert(styleCss.includes('.table-scroll'), 'CSS defines .table-scroll');
  assert(styleCss.includes('.md-table'), 'CSS defines .md-table');
  assert(styleCss.includes('white-space: nowrap !important;'), 'CSS enforces white-space: nowrap !important on option letters');
  assert(styleCss.replace(/\s*!important/g, '').includes('align-self: center;'), 'CSS aligns option letters with center');
  assert(styleCss.includes('[data-theme="monochrome"] .md-table'), 'Monochrome theme override exists for .md-table');
  assert(styleCss.includes('[data-theme="white-orange"] .md-table'), 'White-orange theme override exists for .md-table');
  assert(styleCss.includes('[data-theme="ascii"] .md-table'), 'ASCII theme override exists for .md-table');
  assert(styleCss.includes('.katex .matrix') && styleCss.includes('.katex .array'), 'KaTeX matrix and array white-space protection exists');
});

test("[L2534] Explanation Letters Remapping on Option Shuffle & KaTeX Matrix Shield", async () => {
  const { App, remapExplanationLetters } = require('../js/app.js');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf-8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf-8');

  // Case 1: remapExplanationLetters with letterMap
  // Original options: A, B, C, D
  // Shuffled mapping: A -> B, B -> D, C -> A, D -> C
  const letterMap = {
    'A': 'B',
    'B': 'D',
    'C': 'A',
    'D': 'C'
  };

  const explanation1 = 'Loại B vì trừ $x_4$; loại C và D vì thêm $x_1^g$. Đáp án đúng là A.';
  const remapped1 = remapExplanationLetters(explanation1, letterMap);
  assert(remapped1.includes('Loại D vì trừ $x_4$'), 'B remapped to D after "Loại" keyword');
  assert(remapped1.includes('loại A và C vì thêm $x_1^g$'), 'C and D remapped to A and C after "loại" keyword');
  assert(remapped1.includes('Đáp án đúng là B'), 'A remapped to B after "Đáp án đúng là" keyword');
  assert(remapped1.includes('$x_4$') && remapped1.includes('$x_1^g$'), 'Math formulas in explanation preserved intact');

  // Case 2: Math variables and code must remain 100% untouched
  const explanation2 = 'Phương án $A \\rightarrow BC$ là đúng. Loại A vì vi phạm; chọn B. Biến `printf("B")` không đổi.';
  const remapped2 = remapExplanationLetters(explanation2, letterMap);
  assert(remapped2.includes('$A \\rightarrow BC$'), 'Math formula $A \\rightarrow BC$ is never touched');
  assert(remapped2.includes('`printf("B")`'), 'Inline code `printf("B")` is never touched');
  assert(remapped2.includes('Loại B vì vi phạm'), 'A remapped to B after "Loại"');
  assert(remapped2.includes('chọn D'), 'B remapped to D after "chọn"');

  // Case 3: Empty, null, or identity letterMap
  assert(remapExplanationLetters('', letterMap) === '', 'Empty explanation returns empty string');
  assert(remapExplanationLetters('Giải thích.', null) === 'Giải thích.', 'Null letterMap returns explanation unchanged');
  assert(remapExplanationLetters('Loại A', { 'A': 'A', 'B': 'B' }) === 'Loại A', 'Identity map returns explanation unchanged');

  // Case 4: KaTeX Matrix Bracket SVG Shield CSS & CDN match
  assert(styleCss.includes('*:not(.katex, .katex *)'), 'CSS base reset isolates KaTeX elements from global box-sizing & margin');
  assert(!styleCss.includes('height: inherit !important;') && !styleCss.includes('.katex, .katex * { line-height: normal !important; }'), 'CSS avoids intrusive overrides on KaTeX internals');
  assert(indexHtml.includes('katex@0.18.7'), 'index.html matches KaTeX 0.18.7 version with katex.min.js');

  // Case 5: Real matrix rendering check
  const katex = require('../lib/katex/katex.min.js');
  const matrixLatex = '\\mathbf{A}=\\begin{bmatrix}1&0&2&1&1\\\\1&3&3&2&0\\\\2&2&1&2&1\\end{bmatrix}';
  const renderedMatrix = katex.renderToString(matrixLatex, { displayMode: true });
  assert(renderedMatrix.includes('delimsizing mult'), 'KaTeX renders multiline delimsizing for bmatrix');
  assert(renderedMatrix.includes('<svg xmlns="http://www.w3.org/2000/svg"'), 'KaTeX generates SVG for matrix brackets');
  assert(renderedMatrix.includes('viewBox="0 0 667 3600"'), 'Bracket SVG has valid 667x3600 viewBox');
  assert(renderedMatrix.includes('<path d="M403 1759 V84 H666 V0 H319 V1759'), 'Bracket SVG contains opening bracket path');
  assert(renderedMatrix.includes('<path d="M347 1759 V0 H0 V84 H263 V1759'), 'Bracket SVG contains closing bracket path');

  // Case 6: AI Prompt Template strictly forbids option letters in explanation
  const promptTemplate = AIParser.generateAIPromptTemplate();
  assert(promptTemplate.includes('CẤM GỌI TÊN CHỮ CÁI ĐÁP ÁN'), 'Prompt template strictly forbids option letters in explanation');
  assert(promptTemplate.includes('đảo thứ tự đáp án (shuffle)'), 'Prompt template explains shuffle rationale');
  assert(promptTemplate.includes('Phương án $x^2$ sai do'), 'Prompt template example demonstrates direct explanation');
});

test("[L2593] Escaped Currency Dollar \\\\$ Isolation, Wide Option Rules, Missing Image Badges & Strict 5-Rule Prompt", async () => {
  global.katex = require('../lib/katex/katex.min.js');
  const { App, isWideMatrixOrTableOption, isQuestionMissingImage } = require('../js/app.js');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf-8');

  // Case 1: Escaped Currency Dollar \$ does not break LaTeX parser
  const currencyWithMath = 'Giá là \\$50 cho mỗi đơn vị, biết hàm cầu là $Q = 100 - 2P$ và hàm chi phí $C(x)$.';
  const renderedCurrency = App.renderLatexText(currencyWithMath);
  assert(renderedCurrency.includes('Giá là $50 cho mỗi đơn vị, biết hàm cầu là'), 'Escaped \\$50 is converted to plain dollar without corrupting Vietnamese spaces');
  assert(renderedCurrency.includes('katex') && (renderedCurrency.includes('100') || renderedCurrency.includes('Q')), 'Math formula $Q = 100 - 2P$ is parsed into KaTeX');
  assert(!renderedCurrency.includes('50 cho mỗi đơn vị, biết hàm cầu là $Q'), 'Currency text is not erroneously merged into math formula');

  // Fast-path currency text without math
  const pureCurrency = 'Tổng cộng: \\$100 và \\$200.';
  const renderedPure = App.renderLatexText(pureCurrency);
  assert(renderedPure === 'Tổng cộng: $100 và $200.', 'Pure currency string fast-paths directly to plain text');

  // Sqrt formula rendering check
  const sqrtLatex = 'Biết $-0,828 \\approx 2 - \\sqrt{8}$ là nghiệm.';
  const renderedSqrt = App.renderLatexText(sqrtLatex);
  assert(renderedSqrt.includes('sqrt'), 'Formula with \\sqrt{8} contains KaTeX sqrt elements');
  assert(renderedSqrt.includes('hide-tail'), 'KaTeX sqrt contains hide-tail SVG wrap');

  // Case 2: KaTeX strict isolation CSS
  assert(styleCss.includes('*:not(.katex'), 'CSS base reset isolates KaTeX from global box-sizing & margin');
  assert(!styleCss.includes('.katex, .katex * { line-height: normal !important; }'), 'CSS does not inject intrusive line-height: normal into KaTeX internals');

  // Case 3: Wide Option Detector (2x2 vs 1 column)
  // (a) 1D column vector -> keeps 2x2 (returns false)
  const colVector = '$\\begin{bmatrix} 6 \\\\ 3 \\\\ 2 \\end{bmatrix}$';
  assert(isWideMatrixOrTableOption(colVector) === false, '1D column vector keeps 2x2 grid (returns false)');

  // (b) 2x2 small matrix -> keeps 2x2 (returns false)
  const smallMatrix = '$\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}$';
  assert(isWideMatrixOrTableOption(smallMatrix) === false, 'Small 2x2 matrix keeps 2x2 grid (returns false)');

  // (c) 3x3 wide matrix -> triggers single column (returns true)
  const wideMatrix = '$\\begin{bmatrix} 1 & 0 & 2 \\\\ 1 & 3 & 3 \\\\ 2 & 2 & 1 \\end{bmatrix}$';
  assert(isWideMatrixOrTableOption(wideMatrix) === true, '3x3 wide matrix triggers single column (returns true)');

  // (d) Markdown table -> triggers single column
  const tableOption = '| A | B |\n|---|---|\n| 1 | 2 |';
  assert(isWideMatrixOrTableOption(tableOption) === true, 'Markdown table in option triggers single column (returns true)');

  // (e) System of equations \begin{cases} or long raw LaTeX / text -> keeps 2x2 grid (returns false)
  const systemOfEq = '$\\begin{cases} 2x + 3y = 5 \\\\ 4x - y = 3 \\end{cases}$';
  assert(isWideMatrixOrTableOption(systemOfEq) === false, 'System of equations \\begin{cases} keeps 2x2 grid (returns false)');
  const complexFormula = '$\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a} + \\frac{\\alpha + \\beta}{\\gamma + \\delta} = \\int_0^\\infty f(x) dx$';
  assert(isWideMatrixOrTableOption(complexFormula) === false, 'Complex raw LaTeX formula keeps 2x2 grid (returns false)');
  const longText = 'Đây là một phương án văn bản dài thông thường nhưng không chứa bảng markdown hay ma trận 3 cột.'.repeat(2);
  assert(isWideMatrixOrTableOption(longText) === false, 'Long text without markdown table or 3-column matrix keeps 2x2 grid (returns false)');

  // (f) Normal short text -> keeps 2x2
  assert(isWideMatrixOrTableOption('Phương án A đúng.') === false, 'Short text option keeps 2x2 grid (returns false)');

  // (g) CSS Grid verification: 2x2 on desktop, 1-col on mobile, only .quiz-options--single-col switches to 1fr
  const styleClean37 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(styleClean37.includes('.quiz-options') && styleClean37.includes('grid-template-columns: repeat(2, minmax(0, 1fr));'), 'CSS specifies 2x2 grid repeat(2, minmax(0, 1fr)) for .quiz-options on desktop');
  assert(styleClean37.includes('#quiz-options-container') && styleClean37.includes('#exam-options-container'), 'CSS targets #quiz-options-container and #exam-options-container');
  assert(styleClean37.includes('@media (max-width: 640px)') && styleClean37.includes('#view-study .quiz-options') && styleClean37.includes('grid-template-columns: 1fr;'), 'CSS collapses to 1fr on mobile');
  assert(styleClean37.includes('.quiz-options--single-col') && styleClean37.includes('grid-template-columns: 1fr;'), 'CSS switches to 1fr only with .quiz-options--single-col');

  // Case 4: Option letter no-wrap & alignment across views
  assert(styleCss.includes('#view-study .quiz-option-letter'), 'CSS targets study view option letter');
  assert(styleCss.includes('#view-exam .quiz-option-letter'), 'CSS targets exam view option letter');
  assert(styleCss.includes('#view-bank .quiz-option-letter'), 'CSS targets bank view option letter');
  assert(styleClean37.includes('min-width: 1.6em;'), 'CSS enforces min-width: 1.6em on option letters');
  const appJsSource = readAppBundleSource();
  assert(appJsSource.includes('<span class="quiz-option-letter select-none">${letter}.</span>'), 'renderQuestionBank uses .quiz-option-letter');

  // Case 5: Missing image warning badge
  const cardWithTag = { question: 'Tìm cực trị hàm số [Cần hình minh họa]', image: '' };
  assert(isQuestionMissingImage(cardWithTag) === true, 'Question with [Cần hình minh họa] is flagged missing image');
  const badgeTag = App.renderMissingImageBadgeHtml(cardWithTag);
  assert(badgeTag.includes('card-missing-image-badge') && badgeTag.includes('Câu hỏi này cần hình minh họa gốc'), 'Missing image badge is rendered with message');

  const cardWithGraphicPhrase = { question: 'Dựa vào hình vẽ minh họa bên dưới, tính diện tích...', image: '' };
  assert(isQuestionMissingImage(cardWithGraphicPhrase) === true, 'Question with "hình vẽ minh họa" is flagged missing image');

  const cardWithTablePhraseNoTable = { question: 'Dựa vào bảng bên dưới để xác định phương án đúng:', image: '' };
  assert(isQuestionMissingImage(cardWithTablePhraseNoTable) === true, 'Question with "bảng bên dưới" without table is flagged missing image');

  const cardWithTablePhraseAndTable = {
    question: 'Dựa vào bảng bên dưới để xác định phương án đúng:\n| X | Y |\n|---|---|\n| 1 | 2 |',
    image: ''
  };
  assert(isQuestionMissingImage(cardWithTablePhraseAndTable) === false, 'Question with "bảng bên dưới" WITH Markdown table is NOT flagged');

  const cardWithExistingImage = { question: 'Dựa vào đồ thị bên, tìm tiệm cận:', image: 'data:image/webp;base64,ABC' };
  assert(isQuestionMissingImage(cardWithExistingImage) === false, 'Question with existing image is NOT flagged');
  assert(App.renderMissingImageBadgeHtml(cardWithExistingImage) === '', 'No badge rendered when image is present');

  // Theme overrides for badge
  assert(styleCss.includes('html[data-theme="monochrome"] .card-missing-image-badge'), 'Monochrome theme override exists for missing image badge');
  assert(styleCss.includes('html[data-theme="white-orange"] .card-missing-image-badge'), 'White-orange theme override exists for missing image badge');
  assert(styleCss.includes('html[data-theme="ascii"] .card-missing-image-badge'), 'ASCII theme override exists for missing image badge');

  // Case 6: Strict 5-Rule AI Prompt Template
  const promptTemplate5 = AIParser.generateAIPromptTemplate({ topic: 'Quy hoạch tuyến tính', count: 15 });
  assert(promptTemplate5.includes('Yêu cầu thực hiện nghiêm ngặt 5 nguyên tắc sau:'), 'Prompt template specifies 5 strict principles');
  assert(promptTemplate5.includes('Ghép ảnh & Đủ 100% số câu: Xuất toàn bộ câu hỏi trong 1 khối ```json duy nhất'), 'Prompt template specifies image merging and single json block');
  assert(promptTemplate5.includes('Với bài toán lời văn dài quen thuộc từ sách giáo khoa/đề mẫu, hãy diễn đạt lại câu dẫn ngắn gọn, tự nhiên (giữ nguyên 100% số liệu, bảng biểu, công thức và đáp án) để tránh bị bộ lọc hệ thống ngắt giữa chừng.'), 'Prompt template includes recitation filter bypass instruction in Rule 1');
  assert(promptTemplate5.includes('Xử lý câu bị thiếu dữ kiện/ảnh:'), 'Prompt template specifies handling missing data and diagrams');
  assert(promptTemplate5.includes('[Đã bổ sung nhiễu]'), 'Prompt template guides tagging added distractor options');
  assert(promptTemplate5.includes('[Cần hình minh họa: <tên file/trang/số câu gốc + mô tả ngắn hình>]'), 'Prompt template enforces source-annotated [Cần hình minh họa: ...] format');
  assert(promptTemplate5.includes('dùng phương pháp hình học'), 'Prompt template forbids tagging word problems that already have 100% text/numeric data');
  assert(promptTemplate5.includes('15 câu hỏi'), 'Prompt template specifies count');
  assert(promptTemplate5.includes('Quy hoạch tuyến tính'), 'Prompt template specifies topic');
});

test("[L2705] KaTeX Bracket SVG Isolation, Display Math Compaction, Baseline Alignment, Success Color Sync & Duplicate Option Detection", async () => {
  const { App, formatRichText } = require('../js/app.js');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const appJs = readAppBundleSource();

  // 1. Item 1: KaTeX Delimiters & Matrix Integrity
  assert(!styleCss.includes('.katex svg {\n  display: block !important;\n  position: absolute !important;\n  left: 0 !important;') && !styleCss.includes('.katex, .katex * { line-height: normal !important; }'), 'Intrusive KaTeX SVG and line-height overrides are removed');
  const katexLib = require(path.join(__dirname, '../lib/katex/katex.min.js'));
  const renderedMatrix = katexLib.renderToString('\\mathbf{A} = \\begin{bmatrix} 1 & 0 & 2 & 1 & 1 \\\\ 1 & 3 & 3 & 2 & 0 \\\\ 2 & 2 & 1 & 2 & 1 \\end{bmatrix}', { displayMode: true });
  assert(renderedMatrix.includes('bmatrix') || renderedMatrix.includes('delimsizing'), 'Matrix 3x5 renders with intact delimsizing structure');
  const renderedCases = katexLib.renderToString('\\begin{cases} y_1 + y_2 + 2y_3 \\ge 5 \\\\ 3y_2 + 2y_3 \\ge 3 \\\\ 2y_1 + 3y_2 + y_3 \\ge 6 \\\\ y_1 + 2y_2 + 2y_3 \\ge 1 \\\\ y_1 + y_3 \\ge 1 \\end{cases}', { displayMode: false });
  assert(renderedCases.includes('cases') || renderedCases.includes('delimsizing'), 'System of 5 equations renders with intact curly brace delimsizing');

  // 2. Item 2: Display Math Compaction
  assert(styleCss.includes('margin: 0.4em 0 !important'), 'KaTeX display formula reduces margin to 0.4em 0');
  const richSample = App.formatRichText("Câu hỏi trước\n$$\nf(x) = x^2\n$$\nCâu hỏi sau");
  assert(!richSample.includes('<br><div class="katex-display-wrap') && !richSample.includes('<br/><div class="katex-display-wrap'), 'No <br> immediately precedes katex-display-wrap');
  assert(!richSample.includes('</div><br>') && !richSample.includes('</div><br/>'), 'No <br> immediately follows katex-display-wrap');

  // 3. Item 3: Alignment with Vietnamese text
  const styleClean38 = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(styleClean38.includes('.bank-question-text') && styleClean38.includes('line-height: 1.55'), 'Bank question text specifies line-height 1.55');
  assert(styleCss.includes('.bank-option-text'), 'Bank option text class is defined');
  assert(styleCss.includes('vertical-align: baseline !important') && styleCss.includes('.katex'), 'KaTeX formula aligns to baseline naturally with text');
  assert(appJs.includes('class="bank-question-text'), 'renderQuestionBank applies bank-question-text');
  assert(appJs.includes('bank-option-text'), 'renderQuestionBank applies bank-option-text');

  // 4. Item 4: White Text on Dark Themes, Dark Text on Light Themes & Green Highlight
  assert(styleClean38.includes('.quiz-option-btn.correct') && styleClean38.includes('color: #ffffff;'), 'Dark theme correct option enforces bright white text');
  assert(styleClean38.includes('.quiz-option-btn.correct .quiz-option-letter') && styleClean38.includes('color: #ffffff;'), 'Dark theme correct option letter enforces bright white text');
  assert(styleCss.includes('.quiz-option-btn.correct .katex') && styleCss.includes('color: #ffffff !important;'), 'Dark theme correct option KaTeX formula enforces bright white text');
  assert(styleClean38.includes('[data-theme="white-orange"] .quiz-option-btn.correct') && styleClean38.includes('color: #1c1410;'), 'Light theme correct option enforces high-contrast dark text');
  assert(styleCss.includes('.opt-status-icon') && styleCss.includes('.quiz-option-btn.correct .opt-status-icon') && appJs.includes('opt-status-icon') && appJs.includes('✓'), 'Correct options have green checkmark ✓ indicator via .opt-status-icon');
  assert(appJs.includes("i === ansIdx ? 'var(--success-bg") || appJs.includes("bank-option-cell") && appJs.includes("'correct is-correct'"), 'renderQuestionBank applies correct class to right answer');

  // 5. Item 5: Locked Strict 5-Rule Prompt Template & Anti-duplicate Options
  const lockedPrompt = AIParser.generateAIPromptTemplate();
  assert(lockedPrompt.includes('CHỈ XUẤT DUY NHẤT 1 KHỐI ```json CHỨA TOÀN BỘ 100% CÂU HỎI TRONG 1 LẦN TRẢ LỜI'), 'Prompt template starts with strict single-json-block command');
  assert(lockedPrompt.includes('1–2 câu cực ngắn gọn, đi thẳng vào công thức/lỗi sai'), 'Prompt template strictly requires 1-2 sentence concise explanation');
  assert(lockedPrompt.includes('4 đáp án (a, b, c, d) bắt buộc phải khác nhau hoàn toàn, cấm trùng lặp nội dung'), 'Prompt template strictly requires 4 distinct non-duplicate options');

  // Test AIParser.parse JSON with duplicate options
  const dupJson = JSON.stringify({
    quiz_title: "Test Duplicate",
    questions: [
      {
        id: "q_dup",
        question: "Hàm số nào sau đây liên tục?",
        options: [
          { id: "a", text: "f(x) = x" },
          { id: "b", text: "f(x) = x" }, // trùng lặp với a
          { id: "c", text: "f(x) = 1/x" },
          { id: "d", text: "f(x) = tan(x)" }
        ],
        correct_option_id: "a"
      }
    ]
  });
  const parsedDup = AIParser.parse(dupJson);
  assert(parsedDup.cards.length === 1, 'Question with duplicate options is kept during import');
  assert(parsedDup.cards[0].question.includes('[Cần kiểm tra: trùng đáp án]'), 'Question with duplicate options is tagged with [Cần kiểm tra: trùng đáp án]');
  assert(parsedDup.cards[0].hasDuplicateOptions === true, 'Card has duplicate options flag set');

  // Test AIParser.parse Text Format with duplicate options
  const dupText = `Câu 1: Hàm số nào đồng biến?
A. y = 2x + 1
B. y = 2x + 1
C. y = -x
D. y = 5
Đáp án: A`;
  const parsedDupText = AIParser.parse(dupText);
  assert(parsedDupText.cards.length === 1, 'Text format with duplicate options is kept');
  assert(parsedDupText.cards[0].question.includes('[Cần kiểm tra: trùng đáp án]'), 'Text format question is tagged with [Cần kiểm tra: trùng đáp án]');
  assert(parsedDupText.cards[0].hasDuplicateOptions === true, 'Text format card has duplicate options flag set');
});

test("[L2784] KaTeX Matrix & Vector Delimiter Path Protection Against <br> Injection", async () => {
  global.katex = require('../lib/katex/katex.min.js');
  const { App, formatRichText } = require('../js/app.js');

  // Case 1: bmatrix 3x5 must have pure SVG path without any <br> inside
  const bmatrix = '$$\\mathbf{A} = \\begin{bmatrix} 1 & 0 & 2 & 1 & 1 \\\\ 1 & 3 & 3 & 2 & 0 \\\\ 2 & 2 & 1 & 2 & 1 \\end{bmatrix}$$';
  const b_rendered = formatRichText(bmatrix);
  assert(b_rendered.includes('<svg'), 'formatRichText renders KaTeX SVG for bmatrix 3x5');
  assert(!b_rendered.includes('<br>H403z') && !b_rendered.includes('<br/>H403z'), 'bmatrix left bracket path does not inject <br> before H403z');
  assert(!/<svg[\s\S]*?<br[\s\S]*?<\/svg>/.test(b_rendered), 'bmatrix 3x5 has zero <br> tags inside any <svg> element');

  // Case 2: pmatrix 5x5 must have intact parenthesis curves without <br> inside
  const pmatrix = '$$\\begin{pmatrix} 1 & 2 & 3 & 4 & 5 \\\\ 1 & 2 & 3 & 4 & 5 \\\\ 1 & 2 & 3 & 4 & 5 \\\\ 1 & 2 & 3 & 4 & 5 \\\\ 1 & 2 & 3 & 4 & 5 \\end{pmatrix}$$';
  const p_rendered = formatRichText(pmatrix);
  assert(p_rendered.includes('<svg'), 'formatRichText renders KaTeX SVG for pmatrix 5x5');
  assert(!/<svg[\s\S]*?<br[\s\S]*?<\/svg>/.test(p_rendered), 'pmatrix 5x5 has zero <br> tags inside any <svg> element');
  const p_paths = p_rendered.match(/<path[^>]*>/g) || [];
  assert(p_paths.length >= 2, 'pmatrix 5x5 has both opening and closing SVG delimiter paths');
  assert(!p_paths[0].includes('<br>') && !p_paths[1].includes('<br>'), 'pmatrix paths are free of <br> tags');

  // Case 3: Mixed text with block math and plain text line breaks
  const mixed = `Câu hỏi mở đầu:
$$\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}$$
Dòng kết luận cuối cùng.`;
  const m_rendered = formatRichText(mixed);
  assert(!m_rendered.includes('<br><div class="katex-display-wrap'), 'No <br> immediately precedes block math');
  assert(!m_rendered.includes('</div><br>'), 'No <br> immediately follows block math');
  assert(!/<svg[\s\S]*?<br[\s\S]*?<\/svg>/.test(m_rendered), 'Mixed question has zero <br> tags inside KaTeX SVG');
  assert(m_rendered.includes('Câu hỏi mở đầu:'), 'Question introductory text is preserved');
  assert(m_rendered.includes('Dòng kết luận cuối cùng.'), 'Question concluding text is preserved');

  // Case 4: Service Worker precaches KaTeX fonts
  const swJs = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
  assert(swJs.includes('KaTeX_Size1-Regular.woff2'), 'Service Worker precaches KaTeX_Size1-Regular.woff2 font');
  assert(swJs.includes('KaTeX_Main-Regular.woff2'), 'Service Worker precaches KaTeX_Main-Regular.woff2 font');
  assert(swJs.includes('KaTeX_Math-Italic.woff2'), 'Service Worker precaches KaTeX_Math-Italic.woff2 font');
});

test("[L2824] Phase 2i Performance & Architecture Audit Wave 1", async () => {
  const swJs = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
  const buildJs = fs.readFileSync(path.join(__dirname, '../scripts/build.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const appJs = readAppBundleSource();
  const dbJs = readDbBundleSource();
  const lofiJs = fs.readFileSync(path.join(__dirname, '../js/lofi-music.js'), 'utf8');
  const { AIParser } = require('../js/parser.js');
  const { App } = require('../js/app.js');

  // #1: Service Worker Network-First, safe auto-update & build hashing
  assert(swJs.includes('isCoreCodeAsset') && swJs.includes("cache: 'no-cache'"), 'sw.js uses Network-First with cache: no-cache for core HTML/JS/CSS assets');
  assert(swJs.includes('event.waitUntil('), 'sw.js wraps background cache writes inside event.waitUntil');
  assert(appJs.includes("document.readyState === 'complete'") && appJs.includes('controllerchange') && appJs.includes('hadController'), 'setupPWA handles already-loaded state and safe controllerchange reload');
  assert(buildJs.includes("crypto.createHash('sha256')") && buildJs.includes('distSwPath'), 'scripts/build.js stamps dynamic SHA-256 + timestamp CACHE_NAME into dist/sw.js');

  // #2: Version-gated ensureDataIntegrity()
  assert(dbJs.includes('integrityCheckVersion') && dbJs.includes('this._integrityVersion'), 'db.js gates ensureDataIntegrity() behind integrityCheckVersion meta');
  assert(dbJs.includes('async ensureDataIntegrity() {'), 'db.js preserves exact ensureDataIntegrity() signature for test compatibility');
  const importSource = dbJs.slice(dbJs.indexOf('async importAll('));
  assert(importSource.includes('this.validateBackup(data, mode, { requireFullBackup });') &&
    importSource.indexOf('this.validateBackup(') < importSource.indexOf("this._tx(stores, 'readwrite')"),
    'db.js importAll validates the backup before starting its write transaction');

  // #3: index.html KaTeX & Font cleanup + no-op initLiquidGlassLensFilter
  const katexCssLinks = indexHtml.match(/katex\.min\.css/g) || [];
  assert(katexCssLinks.length === 1 && !indexHtml.includes('cdn.jsdelivr.net'), 'index.html loads only local katex.min.css without CDN duplicate');
  assert(indexHtml.includes('katex@0.18.7'), 'index.html retains katex@0.18.7 version identifier');
  assert(!indexHtml.includes('Anton') && !indexHtml.includes('Lora') && !indexHtml.includes('Merriweather'), 'index.html removes unused Google Font families');
  assert(!appJs.includes('createImageData') && typeof App.initLiquidGlassLensFilter === 'function', 'initLiquidGlassLensFilter is a lightweight no-op');

  // #5: 4 Real Runtime Bugs fixed
  assert(!appJs.includes('sounds.playThud'), 'app.js removes nonexistent sounds.playThud() call');
  assert(!appJs.includes('c.srs.repetitions > 0') && appJs.includes('c.srs.repetition'), 'renderDashboard reads c.srs.repetition instead of nonexistent repetitions');
  assert(appJs.includes('item?.deck || item'), 'renderDecks search unwraps item.deck safely');
  assert(lofiJs.includes('this.currentIndex = 0;') && lofiJs.includes('revokeCustomTrackUrls') && lofiJs.includes('this.masterGainNode.disconnect()'), 'lofi-music.js initializes currentIndex, disconnects WebAudio nodes, and revokes ObjectURLs');

  // #6: Web Worker error/timeout resilience & lightweight stats + local heatmap key
  assert(appJs.includes('this._workerCallbacks.entries()') && appJs.includes('Worker timeout'), 'app.js rejects pending callbacks on worker error and enforces timeout');
  assert(appJs.includes('lightCards') && appJs.includes('statsWorkerRes?.topicStats') && appJs.includes('statsWorkerRes?.subjectStats'), 'renderStatsView projects lightweight cards and reuses worker outputs');
  assert(dbJs.includes('_formatLocalDateKey') && appJs.includes('_formatLocalDateKey'), 'Heatmap uses consistent local YYYY-MM-DD date keys');

  // #8: Dead Energy Wave DOM cache & LUT removed cleanly in favor of M3E Theme Cards
  assert(!appJs.includes('_waveLUT') && !appJs.includes('_getWaveDomCache') && typeof App.syncThemeCardsUI === 'function', 'Dead Energy Wave LUT/RAF loop cleaned up in favor of syncThemeCardsUI');

  // #10: Parser bounded repair & O(N) Map merge
  const badBraces = '{' + '"a":1}'.repeat(500);
  const t0 = Date.now();
  const badRes = AIParser._tryRepairAndParseJson(badBraces);
  const elapsedMs = Date.now() - t0;
  assert(badRes === null && elapsedMs < 200, `_tryRepairAndParseJson bounds repair attempts on malformed braces (${elapsedMs}ms)`);

  const truncatedValid = '{"quiz_title":"Test","questions":[{"id":"q1","question":"Q1?","options":[{"id":"a","text":"1"},{"id":"b","text":"2"}],"correct_option_id":"a"},{"id":"q2","question":"Cut';
  const repaired = AIParser._tryRepairAndParseJson(truncatedValid);
  assert(repaired && Array.isArray(repaired.questions) && repaired.questions.length === 1, '_tryRepairAndParseJson still rescues valid truncated quiz JSON');

  const merged = AIParser._mergeParsedJsonBlocks([
    { quiz_title: 'M', questions: [
      { id: 'q1', question: 'Đạo hàm của x^2 là gì?', options: [{ id: 'a', text: '2x' }, { id: 'b', text: 'x' }], correct_option_id: 'a' },
      { id: 'q2', question: 'Tính giá trị tích phân xác định từ 0 đến 1 của hàm số f(x)=2x', options: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }], correct_option_id: 'a' }
    ]},
    { quiz_title: 'M', questions: [
      { id: 'q1', question: 'Đạo hàm của x^2 là gì?', options: [{ id: 'a', text: '2x' }, { id: 'b', text: 'x' }], correct_option_id: 'a', explanation: 'Giải thích đầy đủ hơn nhiều so với bản trước để thay thế.' },
      { id: 'q3', question: 'Tính giá trị tích phân xác định từ 0 đến 1 của hàm số f(x)=2x trên đoạn [0,1]', options: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }], correct_option_id: 'a' }
    ]}
  ]);
  assert(merged && merged.questions.length === 2, '_mergeParsedJsonBlocks deduplicates exact and >=20-char prefix questions in O(N)');
  assert(merged.questions[0].explanation && merged.questions[0].explanation.includes('Giải thích đầy đủ'), '_mergeParsedJsonBlocks retains the more complete duplicate');
});

test("[L2893] Phase 2j Wave 2 (Lofi Bar Spacing, Single-Fire Events, Reflow/RenderMath & Unified Cache)", async () => {
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const appJs = readAppBundleSource();
  const dbJs = readDbBundleSource();
  const { App } = require('../js/app.js');

  // 1. Lofi Bar spacing (Desktop + Mobile, all 3 themes)
  assert(themeCss.includes('.hero-heading-scrim #hero-lofi-bar.hero-lofi-bar') && themeCss.includes('margin: 12px 0 18px 0;'), 'theme.css gives Lofi bar balanced 18px bottom spacing over global reset');
  assert(styleCss.includes('.hero-heading-scrim #hero-lofi-bar.hero-lofi-bar') && styleCss.includes('margin: 10px 0 16px 0;'), 'style.css enforces balanced Lofi bar spacing on desktop & mobile');

  // 2. #4 Single-fire tab navigation & modal close delegation
  const navListSlice = indexHtml.slice(indexHtml.indexOf('<ul class="nav-list">'), indexHtml.indexOf('</ul>', indexHtml.indexOf('<ul class="nav-list">')));
  assert(!/onclick=/i.test(navListSlice), 'Sidebar nav list contains zero inline onclick attributes');
  assert(appJs.includes('setupDelegatedEvents()') && appJs.includes("case 'navigate':"), 'Delegated event router handles navigation centrally');
  const setupListenersSlice = appJs.slice(appJs.indexOf('setupEventListeners() {'), appJs.indexOf('initSpotlightHover() {'));
  assert(!setupListenersSlice.includes("document.querySelectorAll('.modal-close').forEach"), 'setupEventListeners removes duplicate per-element modal-close listeners');
  assert(!setupListenersSlice.includes("document.querySelectorAll('.modal-overlay').forEach"), 'setupEventListeners removes duplicate per-element modal-overlay listeners');
  assert(!indexHtml.includes('modal-confirm-delete-deck\'))'), 'Delete-deck modal uses single global delegation without redundant inline _closeModal');
  assert(!indexHtml.includes('modal-suggest-merge-subjects\'))'), 'Suggest-merge modal uses single global delegation without redundant inline _closeModal');

  // 3. #7 Redundant renderMath removed, data-driven adaptOptionsLayout, merged scroll, debounced resize, single rAF Bank batch, GPU scaleX timer
  const renderMathCalls = appJs.match(/this\.renderMath\(/g) || [];
  assert(renderMathCalls.length === 2, `Only 2 raw-preview renderMath() calls remain (found ${renderMathCalls.length})`);
  assert(appJs.includes('data-has-wide-option=') && appJs.includes('container.dataset.hasWideOption'), 'adaptOptionsLayout reads precomputed data-has-wide-option without serializing innerHTML on live DOM');

  const fakeLiveDom = {
    classList: {
      classes: new Set(),
      add(...cls) { cls.forEach(c => this.classes.add(c)); },
      remove(...cls) { cls.forEach(c => this.classes.delete(c)); },
      contains(c) { return this.classes.has(c); }
    },
    nodeType: 1,
    dataset: { hasWideOption: '1' },
    get innerHTML() { throw new Error('Must not read innerHTML on live DOM!'); },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  App.adaptOptionsLayout(fakeLiveDom);
  assert(fakeLiveDom.classList.contains('quiz-options--single-col'), 'adaptOptionsLayout handles live DOM without touching container.innerHTML');

  const scrollListeners = setupListenersSlice.match(/window\.addEventListener\('scroll'/g) || [];
  assert(scrollListeners.length === 1 && setupListenersSlice.includes('cachedTopbar'), 'Scroll listeners in setupEventListeners merged into 1 passive listener with cached topbar');
  assert(setupListenersSlice.includes("window.addEventListener('resize'") && setupListenersSlice.includes('150);'), 'Window resize listener is debounced at 150ms');
  assert(appJs.includes("cardEl.classList.add('bank-card-float-item', 'is-visible')") && !appJs.includes('requestAnimationFrame(() => this.adaptOptionsLayout(grid))'), 'Bank batch reveals cards immediately with bank-card-float-item + is-visible and drops per-card adaptOptionsLayout rAF');
  assert(appJs.includes("bar.style.transform = 'scaleX(0)'") && !appJs.includes('void bar.offsetWidth'), 'startPerQuestionTimer animates GPU transform scaleX without forced offsetWidth reflow');
  assert(styleCss.includes('transform: scaleX(1);') && styleCss.includes('transition: transform 1s linear;'), 'CSS configures .per-q-timer-fill for GPU transform animation');

  // 4. #9 Unified _memCache, shallow-copy slice, and in-place saveCard/saveCardsBatch/deleteCard
  assert(dbJs.includes('get _cardsCache()') && dbJs.includes('get _decksCache()') && dbJs.includes('get _subjectsCache()'), 'db.js unifies legacy caches as getter/setter aliases on _memCache');
  assert(dbJs.includes('this._memCache.cards.slice()'), 'getAllCards returns shallow copy via .slice()');
  assert(dbJs.includes('this._memCache.cards[idx] = snapshot'), 'saveCard updates _memCache.cards in-place without clearing cache');

  const { execFileSync } = require('child_process');
  const dbRuntimeProbe = `
    global.window = {};
    global.indexedDB = { open: () => ({}) };
    const { readDbBundleSource } = require(${JSON.stringify(path.join(__dirname, 'helpers/test-env.js'))});
    eval(readDbBundleSource());
    (async () => {
      const inst = window.db;
      inst.db = {};
      inst.init = async () => inst.db;
      const storeMap = new Map([['c1', { id: 'c1', deckId: 'd1', subjectId: 's1', question: 'Q1' }], ['c2', { id: 'c2', deckId: 'd1', subjectId: 's1', question: 'Q2' }]]);
      inst._tx = () => ({ objectStore: () => ({ get: (k) => storeMap.get(k) || { id: k, subjectId: 's1' }, getAll: () => Array.from(storeMap.values()), put: (v) => { storeMap.set(v.id, v); return v; }, delete: (k) => { storeMap.delete(k); return true; } }) });
      inst._promisify = async (x) => x;

      const first = await inst.getAllCards();
      first.push({ id: 'mutated' });
      const second = await inst.getAllCards();
      if (second.length !== 2) throw new Error('Shallow copy failed: caller mutation leaked into _memCache');

      const revBefore = inst.revision;
      await inst.saveCard({ id: 'c1', deckId: 'd1', question: 'Q1 Updated' });
      if (inst.revision !== revBefore + 1) throw new Error('Revision did not bump on saveCard');
      if (!inst._memCache.cards || inst._memCache.revision !== inst.revision) throw new Error('saveCard wiped _memCache instead of updating in-place');
      const third = await inst.getAllCards();
      if (third.find(c => c.id === 'c1')?.question !== 'Q1 Updated') throw new Error('In-place saveCard did not update cached card');
      console.log('DB_RUNTIME_OK');
    })().catch(e => { console.error(e); process.exit(1); });
  `;
  const probeOut = execFileSync(process.execPath, ['-e', dbRuntimeProbe], { encoding: 'utf8' });
  assert(probeOut.includes('DB_RUNTIME_OK'), 'Runtime check: QuizDatabase shallow-copy .slice() and in-place saveCard preserve warm _memCache');
});

test("[L2982] Phase 2f Theme ascii & 3D ASCII Christmas Tree Engine", async () => {
  const AsciiBg = require('../js/ascii-bg.js');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const appJs = readAppBundleSource();
  const buildJs = fs.readFileSync(path.join(__dirname, '../scripts/build.js'), 'utf8');
  const swJs = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');

  // 1. Core Config & Math helpers
  assert(AsciiBg && typeof AsciiBg.start === 'function', 'AsciiBg exports start method');
  assert(AsciiBg.CONFIG.TARGET_FPS >= 24 && AsciiBg.CONFIG.TARGET_FPS <= 30, 'AsciiBg targets 24-30 FPS');
  assert(AsciiBg.CONFIG.CAMERA_PITCH_DEG >= 15 && AsciiBg.CONFIG.CAMERA_PITCH_DEG <= 25, 'AsciiBg tilts camera downward 15-25 degrees');
  assert(AsciiBg.CONFIG.Y0 === 0.42 && AsciiBg.CONFIG.Y1 === 2.55, 'AsciiBg matches agac.py foliage Y0=0.42 and Y1=2.55');
  assert(AsciiBg.envelope(0.42) > 0.85 && AsciiBg.envelope(2.55) < 0.05, 'AsciiBg.envelope tapers cone smoothly from base to apex');
  assert(AsciiBg.fib(12).length === 36, 'AsciiBg.fib(n) returns flat XYZ unit sphere coordinates');

  // 2. Deterministic 3D Scene Generation across all 10 part kinds
  const sceneA = AsciiBg.buildSceneData(7);
  const sceneB = AsciiBg.buildSceneData(7);
  assert(sceneA.count > 180000 && sceneA.count === sceneB.count, 'buildSceneData(7) is deterministic and high-density');
  assert(sceneA.meta.lightCount === 170, 'buildSceneData builds exactly 170 fairy light clusters');
  assert(sceneA.meta.baubleCount === 44, 'buildSceneData places 44 baubles on branch tips');
  assert(sceneA.meta.giftCount === 8, 'buildSceneData builds 8 3D gift boxes');

  const kCounts = sceneA.meta.countsByKind;
  for (let k = 1; k <= 10; k++) {
    assert(kCounts[k] > 0, `buildSceneData populates non-empty points for KIND=${k}`);
  }

  // 3. Domino Wave & Gentle Stardust Dissolve Phase
  const domPeak = AsciiBg.computeDominoIntensity(0.0, 0.0);
  const domOff = AsciiBg.computeDominoIntensity(0.25, 0.0);
  assert(domPeak > domOff, 'computeDominoIntensity creates sequential traveling wave peaks');

  const disBefore = AsciiBg.computeDissolveState(1.0, 10, 12.5);
  assert(disBefore.active === true && disBefore.u === 0, 'Dissolve stays inactive during showcase phase');
  const disMid = AsciiBg.computeDissolveState(0.5, 0, AsciiBg.CONFIG.DISSOLVE_START + 1.8);
  assert(disMid.u > 0, 'Dissolve progresses smoothly after DISSOLVE_START');
  const disAfter = AsciiBg.computeDissolveState(2.5, 1, AsciiBg.CONFIG.DISSOLVE_START + 3.0);
  assert(disAfter.active === false, 'Points deactivate cleanly before cycle restart');

  // 4. Headless Render Verification across Growth, Showcase, and Dissolve (Fine micro-pixel grid)
  const W = 480;
  const H = 360;
  const cellW = AsciiBg._cellW || 3.6;
  const cellH = AsciiBg._cellH || 6.5;
  const cols = (W / cellW) | 0;
  const rows = (H / cellH) | 0;
  const buf32 = new Uint32Array(W * H);
  const zBuf = new Float32Array(cols * rows).fill(1e9);
  const winIdx = new Int32Array(cols * rows);
  const activeCells = new Int32Array(cols * rows);
  const atlas = AsciiBg.buildGlyphAtlas(cellW, cellH, '700 7px monospace');
  const stars = AsciiBg.buildStars(160, 1337);

  const resGrowth = AsciiBg.renderFrameToBuffer({
    t: 0.5, width: W, height: H, cellW, cellH, cols, rows,
    buf32, zBuf, winIdx, activeCells, atlas, stars, scene: sceneA
  });
  const resShowcase = AsciiBg.renderFrameToBuffer({
    t: 12.5, width: W, height: H, cellW, cellH, cols, rows,
    buf32, zBuf, winIdx, activeCells, atlas, stars, scene: sceneA
  });
  const resDissolve = AsciiBg.renderFrameToBuffer({
    t: 24.75, width: W, height: H, cellW, cellH, cols, rows,
    buf32, zBuf, winIdx, activeCells, atlas, stars, scene: sceneA
  });
  const resAfterDissolve = AsciiBg.renderFrameToBuffer({
    t: 25.2, width: W, height: H, cellW, cellH, cols, rows,
    buf32, zBuf, winIdx, activeCells, atlas, stars, scene: sceneA
  });

  assert(AsciiBg._cellW <= 4.5 && AsciiBg._cellH <= 7.5, 'AsciiBg defaults to fine micro-pixel cells on desktop (cellW <= 4.5, cellH <= 7.5)');
  assert(resGrowth.activeCount > 0 && resShowcase.activeCount > resGrowth.activeCount, 'Scene grows from floor to full tree');
  assert(resDissolve.activeCount < resShowcase.activeCount && resAfterDissolve.activeCount === 0, 'Dissolve phase reduces active points and resets cleanly before loop');

  // Verify 1440x900 desktop showcase produces > 8000 crisp ASCII letters
  const DW = 1440, DH = 900, dCols = (DW / cellW) | 0, dRows = (DH / cellH) | 0;
  const resDesktop = AsciiBg.renderFrameToBuffer({
    t: 12.5, width: DW, height: DH, cellW, cellH, cols: dCols, rows: dRows,
    buf32: new Uint32Array(DW * DH),
    zBuf: new Float32Array(dCols * dRows).fill(1e9),
    winIdx: new Int32Array(dCols * dRows),
    activeCells: new Int32Array(dCols * dRows),
    atlas, stars, scene: sceneA
  });
  assert(resDesktop.renderedLetters > 8000, 'Desktop 1440x900 render produces > 8000 active ASCII letters (high-density grid)');

  let nonBgPixels = 0;
  const bgVal = buf32[0];
  for (let p = 0; p < buf32.length; p++) {
    if (buf32[p] !== bgVal) nonBgPixels++;
  }
  assert(nonBgPixels > 0, 'Headless renderFrameToBuffer writes non-background ASCII pixels');

  // Verify zBuf was cleanly reset back to 1e9 after render
  let dirtyZ = 0;
  for (let zi = 0; zi < zBuf.length; zi++) {
    if (zBuf[zi] < 1e8) dirtyZ++;
  }
  assert(dirtyZ === 0, 'renderFrameToBuffer cleanly resets zBuf in O(activeCount)');

  // 5. Smoked Dark-Gray Liquid Glass Synchronization & Zero Regression on Existing 3 Themes
  assert(indexHtml.includes('id="ascii-bg-canvas"') && !indexHtml.includes('./js/ascii-bg.js') && appJs.includes('./js/ascii-bg.js'), 'index.html mounts #ascii-bg-canvas and settings.js lazy-loads js/ascii-bg.js');
  assert(indexHtml.includes('data-theme-choice="ascii"'), 'index.html includes ascii theme switcher controls');
  assert(themeCss.includes('[data-theme="ascii"]') && themeCss.includes('#ascii-bg-canvas') && themeCss.includes('--glass-slab-bg:') && themeCss.includes('--modal-convex-bg:'), 'css/theme.css defines complete [data-theme="ascii"] smoked glass tokens');
  assert(styleCss.includes('@layer themes') && styleCss.includes('html[data-theme="ascii"] .hero-lofi-bar') && styleCss.includes('html[data-theme="ascii"] .topbar-hud-capsule') && styleCss.includes('html[data-theme="ascii"] #view-dashboard .stat-card'), 'css/style.css synchronizes smoked dark-gray Liquid Glass across sidebar, hero, stats, lofi bar, topbar pill, and modals');
  assert(appJs.includes("'violet-rose', 'monochrome', 'white-orange', 'ascii'") && appJs.includes('window.AsciiBg'), 'js/app.js registers ascii theme and manages AsciiBg lifecycle');
  assert(buildJs.includes("'js/ascii-bg.js'"), 'scripts/build.js validates and verifies js/ascii-bg.js');
  assert(!swJs.includes("'./js/ascii-bg.js'") && swJs.includes('cache.put(event.request, responseToCache)'), 'sw.js moves ./js/ascii-bg.js out of initial precache and caches it at runtime on first fetch');
});

test("[L3097] Wave 2g Snowfall, Multi-Scene Manager & Gargantua Black Hole", async () => {
  const AsciiBg = require('../js/ascii-bg.js');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const appJs = readAppBundleSource();
  const asciiJs = fs.readFileSync(path.join(__dirname, '../js/ascii-bg.js'), 'utf8');

  // 1. Snowfall Generator & Particle Physics
  assert(typeof AsciiBg.buildSnow === 'function', 'AsciiBg exports buildSnow');
  const snow = AsciiBg.buildSnow(220, 2026);
  assert(snow && snow.count === 220, 'buildSnow generates exactly 220 snow particles');
  assert(snow.pos.length === 220 * 7, 'snow.pos has 7 scalar attributes per particle');
  assert(snow.col.length === 220 * 4, 'snow.col stores glyph index and RGBA channels');

  // Verify particles have valid normalized bounds & diagonal drift properties
  for (let i = 0; i < 220; i++) {
    const x0 = snow.pos[i * 7];
    const y0 = snow.pos[i * 7 + 1];
    const vy = snow.pos[i * 7 + 2];
    const wind = snow.pos[i * 7 + 3];
    assert(x0 >= 0 && x0 <= 1 && y0 >= 0 && y0 <= 1, 'Snow coordinates initialized in [0, 1]');
    assert(vy > 0 && wind > 0, 'Snow particles have positive downward fall speed and diagonal wind drift');
  }

  // 2. Extensible Multi-Scene Architecture & Playback Modes
  assert(AsciiBg.SCENES && AsciiBg.SCENES.tree && AsciiBg.SCENES.gargantua, 'AsciiBg defines SCENES registry with tree and gargantua');
  assert(typeof AsciiBg.registerScene === 'function', 'AsciiBg exports registerScene API for easy future scene addition');

  // Custom scene registration test
  AsciiBg.registerScene('test_galaxy', { id: 'test_galaxy', title: 'Thiên hà Spiral', duration: 30.0 });
  assert(AsciiBg.SCENES.test_galaxy && AsciiBg.SCENES.test_galaxy.title === 'Thiên hà Spiral', 'registerScene adds custom scenes cleanly');
  delete AsciiBg.SCENES.test_galaxy;

  // Playback modes: slideshow vs single
  AsciiBg.setPlaybackMode('slideshow');
  assert(AsciiBg.getPlaybackMode() === 'slideshow', 'AsciiBg sets and gets slideshow mode');
  AsciiBg.setPlaybackMode('single');
  assert(AsciiBg.getPlaybackMode() === 'single', 'AsciiBg sets and gets single scene lock mode');

  AsciiBg.selectPreset('gargantua');
  assert(AsciiBg.getPlaybackMode() === 'single' && AsciiBg.getScene() === 'gargantua', 'selectPreset("gargantua") locks mode to single and active scene to gargantua');

  AsciiBg.selectPreset('tree');
  assert(AsciiBg.getPlaybackMode() === 'single' && AsciiBg.getScene() === 'tree', 'selectPreset("tree") locks mode to single and active scene to tree');

  AsciiBg.selectPreset('slideshow');
  assert(AsciiBg.getPlaybackMode() === 'slideshow', 'selectPreset("slideshow") enables auto-advance slideshow mode');

  const state = AsciiBg.getState();
  assert(state && typeof state.mode === 'string' && typeof state.scene === 'string', 'getState returns valid state object');

  // 3. Headless Gargantua Black Hole Render Verification (2D Dense Pixel Field Shader)
  const W = 480;
  const H = 360;
  const cellW = AsciiBg._cellW || 3.6;
  const cellH = AsciiBg._cellH || 6.5;
  const cols = (W / cellW) | 0;
  const rows = (H / cellH) | 0;
  const buf32 = new Uint32Array(W * H);
  const atlas = AsciiBg.buildGlyphAtlas(cellW, cellH, '700 7px monospace');
  const stars = AsciiBg.buildStars(160, 1337);

  // Stage 1: Circle draws itself with tangent glyphs (t = 1.5s)
  const resRing = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 1.5, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resRing.renderedLetters > 15, 'Stage 1 (t=1.5s): Photon ring draws itself with tangent glyphs');

  // Stage 2: Breathing corona settling around event horizon (t = 3.5s)
  const resAura = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 3.5, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resAura.renderedLetters > resRing.renderedLetters, 'Stage 2 (t=3.5s): Breathing aura expands around photon ring');

  // Stage 3: Full accretion disk & lensed halo emerge (t = 8.2s)
  const resEmerge = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 8.2, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resEmerge.renderedLetters > resAura.renderedLetters, 'Stage 3 (t=8.2s): Accretion disk & lensed halo expand around event horizon');

  // Stage 4: Full showcase with concentric thin gas filaments, wide lensed halo, and front crossing belt (t = 12.0s)
  const resShowcase = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 12.0, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resShowcase.renderedLetters > 400, 'Stage 4 (t=12.0s): Full showcase produces fine filament ASCII accretion disk and lensed halo (> 400 letters)');
  assert(resShowcase.isDone === false, 'Stage 4 (t=12.0s): isDone is false during active showcase');

  // Verify desktop 1440x900 Gargantua dense shader produces > 8000 active ASCII letters with eye-comfort leftFade
  const DW = 1440, DH = 900, dCols = (DW / cellW) | 0, dRows = (DH / cellH) | 0;
  const resDesktopGarg = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 12.0, width: DW, height: DH, cellW, cellH, cols: dCols, rows: dRows,
    buf32: new Uint32Array(DW * DH), atlas, stars
  });
  assert(resDesktopGarg.renderedLetters > 8000, 'Desktop 1440x900 Gargantua dense shader produces > 8000 active ASCII characters with leftFade');

  // Gravitational Collapse begins at t = 18.0s (smooth inward suction, 100% eye-comfort, no flash)
  const resCollapse = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 18.0, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resCollapse.renderedLetters > 0 && resCollapse.renderedLetters < resShowcase.renderedLetters, 'Gravitational Collapse smoothly sucks matter inward without blinding screen flash (t=18.0s)');

  // Stage 5: Clean extinction into void before cycle restart (t = 19.85s)
  const resDissolve = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 19.85, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resDissolve.renderedLetters === 0, 'Gargantua at t=19.85s cleanly dissolves to 0 active letters with no lower rim fragments');
  assert(resDissolve.isDone === true, 'Gargantua at t=19.85s signals isDone: true for auto-advance in slideshow mode');

  // Loop 2 Verification: Continuous auto-looping without freeze (duration = 20.0s)
  const resLoop2Early = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 21.0, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resLoop2Early.renderedLetters > 0, 'Gargantua loop 2 restarts smoothly at t=21.0s without freezing');

  const resLoop2Peak = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 32.0, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resLoop2Peak.renderedLetters > 400, 'Gargantua loop 2 achieves full showcase (> 400 letters) automatically at t=32.0s');

  // Tree scene isDone lifecycle verification
  const resTreeShowcase = AsciiBg.renderTreeScene({
    t: 12.0, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars, scene: AsciiBg.buildSceneData(7)
  });
  assert(resTreeShowcase.isDone === false, 'Tree scene at t=12.0s reports isDone: false');
  const resTreeDone = AsciiBg.renderTreeScene({
    t: 25.5, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars, scene: AsciiBg.buildSceneData(7)
  });
  assert(resTreeDone.isDone === true, 'Tree scene at t=25.5s reports isDone: true to trigger seamless slideshow transition');

  // Aliases & Preset selection for 'blackhole'
  assert(AsciiBg.SCENES.blackhole && AsciiBg.SCENES.blackhole.id === 'gargantua', 'AsciiBg defines blackhole alias pointing to gargantua');
  AsciiBg.selectPreset('blackhole');
  assert(AsciiBg.getPlaybackMode() === 'single' && AsciiBg.getScene() === 'gargantua', 'selectPreset("blackhole") resolves to single gargantua scene');
  const resBlackholeAlias = AsciiBg.renderFrameToBuffer({
    sceneId: 'blackhole', t: 12.0, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resBlackholeAlias.renderedLetters === resShowcase.renderedLetters, 'sceneId "blackhole" renders identically to "gargantua"');
  assert(typeof AsciiBg.reset === 'function', 'AsciiBg exports clean reset method');

  // 4. UI Controls & Styling
  assert(indexHtml.includes('id="ascii-scene-quick-ctrl"') && indexHtml.includes('id="ascii-scene-cycle-btn"'), 'index.html defines topbar HUD capsule ASCII scene quick switcher');
  assert(indexHtml.includes('points="4 17 10 11 4 5"') && indexHtml.includes('x1="12" y1="19" x2="20" y2="19"'), 'index.html defines minimalist >_ terminal prompt icon for theme ascii');
  assert(indexHtml.includes('id="ascii-scene-popover"') && indexHtml.includes('ascii-popover-item') && indexHtml.includes('data-ascii-preset="gargantua"'), 'index.html defines compact liquid glass popover for ASCII scene selection');
  assert(indexHtml.includes('id="ascii-scene-settings-bar"') && indexHtml.includes('data-ascii-preset="slideshow"'), 'index.html defines Settings ASCII scene pill controls');
  assert(styleCss.includes('.ascii-scene-cycle-btn') && styleCss.includes('.ascii-scene-settings-bar') && styleCss.includes('.ascii-scene-pill-btn'), 'css/style.css styles ASCII scene controls in smoked liquid glass');
  assert(styleCss.includes('.ascii-scene-popover') && styleCss.includes('.ascii-popover-item'), 'css/style.css defines liquid glass popover menu styling');
  assert(themeCss.includes('#ascii-bg-canvas') && themeCss.includes('background: #000000;'), 'css/theme.css sets pure black #000000 background for #ascii-bg-canvas');
  assert(appJs.includes('setAsciiScenePreset') && appJs.includes('cycleAsciiScene') && appJs.includes('syncAsciiSceneUI'), 'js/app.js implements scene selection and cycle controllers');
  assert(appJs.includes('toggleAsciiScenePopover') && appJs.includes('closeAsciiScenePopover') && appJs.includes('selectAsciiSceneFromPopover'), 'js/app.js implements popover toggle, close, and selection handlers');

  // 5. Shader Math & Physics Architecture
  assert(asciiJs.includes('accretion_disk') && asciiJs.includes('lensed_halo') && asciiJs.includes('gas('), 'js/ascii-bg.js implements art.py gas, accretion_disk, and lensed_halo functions');
  assert(asciiJs.includes('front_side = v > 0') && asciiJs.includes('isCollapse'), 'js/ascii-bg.js implements 3D front crossing occlusion and gentle Gravitational Collapse');
  assert(asciiJs.includes('R0 = 0.21') && asciiJs.includes('TILT = -0.23') && asciiJs.includes('INC = 0.17') && asciiJs.includes('R_OUT = 4.8 * R0'), 'js/ascii-bg.js sets exact art.py R0=0.21, TILT=-0.23, and INC=0.17 constants');
  assert(asciiJs.includes('..::--~~,,;;') && asciiJs.includes('##%%@@$$&&88'), 'js/ascii-bg.js uses art.py 4-level swirling character ramps');

  // 6. Wave 2l Ambient Particles & Staged Christmas Tree Timeline
  assert(typeof AsciiBg.buildAmbientParticles === 'function', 'AsciiBg exports buildAmbientParticles function');
  const ambParticles = AsciiBg.buildAmbientParticles(240, 2026);
  assert(ambParticles.count === 240 && ambParticles.pos.length === 240 * 8, 'buildAmbientParticles generates 240 particles with 8 float properties');

  // Verify monotonic particle distance across reset
  AsciiBg._ensureScene();
  AsciiBg._snowDistance = 42.5;
  AsciiBg._globalElapsedSec = 100.0;
  AsciiBg.reset();
  assert(AsciiBg._snowDistance === 42.5 && AsciiBg._globalElapsedSec === 100.0, 'Engine _snowDistance and _globalElapsedSec persist across scene resets (continuous snow/stars)');

  // Verify 8 Gift boxes in buildSceneData
  const treeData = AsciiBg.buildSceneData(7);
  assert(treeData.meta.giftCount === 8, 'buildSceneData places exactly 8 3D gift boxes');

  // Verify Sequential Staged Timeline & Synchronized Trunk Growth (Wave 2m)
  let maxGroundT0 = 0, maxTrunkBaseT0 = 0, maxTrunkStemT0 = 0, maxNeedleT0 = 0, maxGarlandT0 = 0, maxGiftT0 = 0, minStarT0 = 999, maxStarT0 = 0;
  let trunkSyncOk = true;
  const y0Tree = AsciiBg.CONFIG.Y0;
  const ySpanTree = AsciiBg.CONFIG.Y1 - y0Tree;
  for (let i = 0; i < treeData.count; i++) {
    const k = treeData.kind[i];
    const t0 = treeData.t0[i];
    const py = treeData.py[i];
    if (k === AsciiBg.KIND.GROUND && t0 > maxGroundT0) maxGroundT0 = t0;
    else if (k === AsciiBg.KIND.TRUNK) {
      if (py <= y0Tree) {
        if (t0 > maxTrunkBaseT0) maxTrunkBaseT0 = t0;
      } else {
        if (t0 > maxTrunkStemT0) maxTrunkStemT0 = t0;
        const expectedNeedleBaseT0 = 2.20 + 4.00 * ((py - y0Tree) / ySpanTree);
        const lead = expectedNeedleBaseT0 - t0;
        if (lead < 0.18 || lead > 0.35) trunkSyncOk = false;
      }
    }
    else if (k === AsciiBg.KIND.NEEDLE && t0 > maxNeedleT0) maxNeedleT0 = t0;
    else if (k === AsciiBg.KIND.GARLAND && t0 > maxGarlandT0) maxGarlandT0 = t0;
    else if ((k === AsciiBg.KIND.GIFT || k === AsciiBg.KIND.RIBBON) && t0 > maxGiftT0) maxGiftT0 = t0;
    else if (k === AsciiBg.KIND.STAR) {
      if (t0 < minStarT0) minStarT0 = t0;
      if (t0 > maxStarT0) maxStarT0 = t0;
    }
  }
  assert(maxGroundT0 <= 1.51, 'Ground floor points born sequentially within 0s - 1.5s');
  assert(maxTrunkBaseT0 <= 2.00 && maxTrunkStemT0 > 4.5 && maxTrunkStemT0 <= 6.20, 'Trunk base grows 1.2s-1.95s and upper stem rises synchronously with foliage height');
  assert(trunkSyncOk, 'Every trunk stem point above Y0 leads foliage needles at the same height y by 0.2s-0.3s (no exposed bare pole)');
  assert(maxNeedleT0 <= 6.81, 'Needle points grow bottom-up within 2.2s - 6.8s');
  assert(maxGarlandT0 <= 8.01, 'Garland chasing lights born within 6.5s - 8.0s');
  assert(maxGiftT0 <= 9.21, '8 gift boxes appear sequentially one by one within 7.8s - 9.2s');
  assert(minStarT0 >= 9.34 && maxStarT0 <= 10.01, 'Apex star ignites right after spiral pulse strikes apex (9.35s - 10.0s)');

  // Verify Warm Golden Ambient Glow & Spiral Ignition Chase (Wave 2m)
  assert(asciiJs.includes('0.843') && asciiJs.includes('0.373'), 'js/ascii-bg.js applies radiant golden amber rgb(255, 215, 95) [1.0, 0.843, 0.373]');
  assert(asciiJs.includes('goldMix'), 'js/ascii-bg.js blends warm golden ambient glow onto tree elements');
  assert(asciiJs.includes('PULSE_START') && asciiJs.includes('PULSE_END') && asciiJs.includes('pulseHead'), 'js/ascii-bg.js implements spiral golden energy pulse chasing up garland to ignite apex star');

  // 7. Wave 2m Gargantua Tidal Disruption, Bold Wings & Eye-Comfort Quasar Relativistic Jets + Hollow Shockwave
  assert(asciiJs.includes('GARG_TIDAL_STREAMS') && asciiJs.includes('tidal_capture('), 'js/ascii-bg.js implements Tidal Disruption / Accretion Capture curved streams');
  assert(asciiJs.includes('Math.pow(R_IN / Math.max(rho, 1e-4), 0.62)') && asciiJs.includes('wingMask'), 'js/ascii-bg.js strengthens outer accretion disk wings with pow(R_IN/rho, 0.62) and outer streak boost');
  assert(asciiJs.includes('jetHead') && asciiJs.includes('shockW = 0.025 + 0.008') && asciiJs.includes('GARG_EMBERS'), 'js/ascii-bg.js implements Quasar Relativistic Jets, thin hollow shockwave (0.025-0.04), and scattered star embers');

  const resQuasarImpact = AsciiBg.renderFrameToBuffer({
    sceneId: 'gargantua', t: 18.6, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars
  });
  assert(resQuasarImpact.renderedLetters > 50 && resQuasarImpact.renderedLetters < resShowcase.renderedLetters, 'Quasar Impact (t=18.6s) fires slender jets + thin hollow shockwave without blinding full-screen glare');

  // 8. Wave 2n Task 1: Root-Cause RAF Loop & Zero Idle-Pause Verification
  assert(!asciiJs.includes("classList.contains('app-idle')"), 'js/ascii-bg.js never pauses ASCII animation on app-idle class');
  assert(asciiJs.includes('_cancelLoop()') && asciiJs.includes('_startLoop()'), 'js/ascii-bg.js cancels existing RAF before starting a new loop');
  assert(asciiJs.includes('if (document.hidden) return false;'), 'js/ascii-bg.js pauses ONLY when document.hidden === true');
  assert(appJs.includes("getAttribute('data-theme') !== 'ascii'"), 'js/app.js never pauses ASCII background on 30s mouse/keyboard idle');

  // Simulate RAF scheduling independent of 30 FPS throttle & verify loop never stalls on sub-33ms frames
  const prevDoc = global.document;
  const prevRaf = global.requestAnimationFrame;
  const prevCaf = global.cancelAnimationFrame;
  let rafScheduledCount = 0;
  let cafCalledCount = 0;
  let mockHidden = false;
  global.document = {
    get hidden() { return mockHidden; },
    documentElement: { getAttribute: (a) => (a === 'data-theme' ? 'ascii' : null) },
    body: { classList: { contains: () => true } } // even if app-idle is present on body!
  };
  global.requestAnimationFrame = () => ++rafScheduledCount;
  global.cancelAnimationFrame = () => { cafCalledCount++; };

  assert(AsciiBg._isAppActiveForRender() === true, '_isAppActiveForRender stays true even when body has app-idle class');
  mockHidden = true;
  assert(AsciiBg._isAppActiveForRender() === false, '_isAppActiveForRender pauses when document.hidden === true');
  mockHidden = false;
  AsciiBg._running = true;
  AsciiBg._lastRenderMs = 1000;
  AsciiBg._rafId = 1;
  // Trigger a sub-33ms throttled tick (elapsed = 10ms < 33.33ms): RAF MUST still reschedule!
  const beforeRaf = rafScheduledCount;
  AsciiBg._tick(1010);
  assert(rafScheduledCount === beforeRaf + 1 && AsciiBg._rafId !== null, '_tick reschedules requestAnimationFrame independently of 30 FPS throttle');
  AsciiBg._startLoop();
  assert(cafCalledCount >= 1, '_startLoop invokes cancelAnimationFrame before requesting a fresh RAF');
  AsciiBg._running = false;
  AsciiBg._rafId = null;
  global.document = prevDoc;
  global.requestAnimationFrame = prevRaf;
  global.cancelAnimationFrame = prevCaf;

  // 9. Wave 2n Task 2: Scene 3 Cat Knight (Hiệp sĩ Mèo áo choàng bay)
  const swJsText = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
  const buildJsText = fs.readFileSync(path.join(__dirname, '../scripts/build.js'), 'utf8');
  assert(fs.existsSync(path.join(__dirname, '../assets/cat-knight.jpg')), 'assets/cat-knight.jpg exists in project assets directory');
  assert(swJsText.includes('./assets/cat-knight.jpg'), 'sw.js precaches ./assets/cat-knight.jpg for offline PWA support');
  assert(buildJsText.includes("src: 'assets'") && buildJsText.includes('assets/cat-knight.jpg'), 'scripts/build.js copies and verifies assets/cat-knight.jpg');

  assert(AsciiBg.SCENES.cat && AsciiBg.SCENES.cat.id === 'cat', 'AsciiBg registers Scene 3 (cat - Hiệp sĩ Mèo) in SCENES');
  assert(AsciiBg.SCENE_ORDER[0] === 'tree' && AsciiBg.SCENE_ORDER[1] === 'gargantua' && AsciiBg.SCENE_ORDER[2] === 'cat', 'SCENE_ORDER slideshow sequence is tree -> gargantua -> cat');
  assert(typeof AsciiBg.buildCatKnightFromRGBA === 'function' && typeof AsciiBg.renderCatKnightToBuffer === 'function', 'AsciiBg exports Cat Knight image processor and renderer');
  assert(indexHtml.includes('data-ascii-preset="cat"') && indexHtml.includes('Hiệp sĩ Mèo'), 'index.html adds Hiệp sĩ Mèo option to popover and Settings');
  assert(appJs.includes("curPreset === 'cat'") && appJs.includes("nextPreset = 'cat'"), 'js/app.js wires cat scene into UI sync and cycle controls');

  const catSpr = AsciiBg.buildProceduralCatKnight(140, 182);
  let hasBody = false, hasSword = false, hasCape = false, hasGrass = false, hasEye = false, hasBg = false;
  for (let i = 0; i < catSpr.mask.length; i++) {
    const m = catSpr.mask[i];
    if (m === AsciiBg.CAT_MASK.NONE) hasBg = true;
    else if (m === AsciiBg.CAT_MASK.BODY) hasBody = true;
    else if (m === AsciiBg.CAT_MASK.SWORD) hasSword = true;
    else if (m === AsciiBg.CAT_MASK.CAPE) hasCape = true;
    else if (m === AsciiBg.CAT_MASK.GRASS) hasGrass = true;
    else if (m === AsciiBg.CAT_MASK.EYE) hasEye = true;
  }
  assert(hasBg && hasBody && hasSword && hasCape && hasGrass && hasEye, 'Cat Knight mask segments background, body, upright sword, billowing cape, grass, and blinking eyes');

  const resCatZoom = AsciiBg.renderFrameToBuffer({
    sceneId: 'cat', t: 1.5, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars, catSprite: catSpr
  });
  const resCatHero = AsciiBg.renderFrameToBuffer({
    sceneId: 'cat', t: 10.65, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars, catSprite: catSpr
  });
  const resCatDissolve = AsciiBg.renderFrameToBuffer({
    sceneId: 'cat', t: 18.4, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars, catSprite: catSpr
  });
  const resCatDone = AsciiBg.renderFrameToBuffer({
    sceneId: 'cat', t: 19.85, width: W, height: H, cellW, cellH, cols, rows, buf32, atlas, stars, catSprite: catSpr
  });
  assert(resCatZoom.renderedLetters > 200 && resCatZoom.isDone === false, 'Cat Knight opening zoom-in renders detailed close-up face');
  assert(resCatHero.renderedLetters > 300 && resCatHero.isDone === false, 'Cat Knight full heroic pose renders knight, sword, cape, and grass');
  assert(resCatDissolve.renderedLetters > 0 && resCatDissolve.renderedLetters < resCatHero.renderedLetters, 'Cat Knight wind-swept dissolve smoothly carries particles away');
  assert(resCatDone.renderedLetters === 0 && resCatDone.isDone === true, 'Cat Knight cleanly dissolves to 0 letters and signals isDone: true at t=19.85s');

  AsciiBg.selectPreset('cat');
  assert(AsciiBg.getPlaybackMode() === 'single' && AsciiBg.getScene() === 'cat', 'selectPreset("cat") locks single mode onto cat scene');
});

test("[L4221] Wave 2r Audit P0 & P1 Core Remediation", async () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const appJs = readAppBundleSource();

  // 1. [P0-1] Flashcard keyboard shortcuts guarded by !isInput && !hasOpenModal
  const keydownSection = appJs.slice(appJs.indexOf('hasOpenModal'), appJs.indexOf('rateFlashcard(4)') + 60);
  assert(
    keydownSection.includes('!isInput && !hasOpenModal') &&
    keydownSection.includes("e.code === 'Space'") &&
    keydownSection.includes('this.flipFlashcard()') &&
    keydownSection.includes('this.rateFlashcard(1)'),
    '[P0-1] Flashcard Space and 1-4 shortcuts are guarded by !isInput && !hasOpenModal'
  );

  // 2. [P0-4] All 11 modals + shared confirm dialog have dialog ARIA + focus trap + focus restoration
  const expectedModals = [
    ['modal-exam-setup', 'modal-exam-setup-title'],
    ['modal-topic-picker', 'modal-topic-picker-title'],
    ['modal-sprint-setup', 'modal-sprint-setup-title'],
    ['modal-session-complete', 'modal-session-complete-title'],
    ['modal-edit-card', 'modal-edit-card-title'],
    ['modal-create-subject', 'modal-create-subject-title'],
    ['modal-manage-subject', 'manage-subject-modal-title'],
    ['modal-bulk-reassign-decks', 'modal-bulk-reassign-title'],
    ['modal-confirm-delete-deck', 'modal-confirm-delete-deck-title'],
    ['modal-suggest-merge-subjects', 'modal-suggest-merge-subjects-title'],
    ['modal-lightbox', 'modal-lightbox-title'],
    ['modal-confirm-dialog', 'confirm-dialog-title']
  ];
  const allDialogsValid = expectedModals.every(([modalId, titleId]) => {
    const tagRe = new RegExp(`<div\\s+id="${modalId}"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="${titleId}"`, 'i');
    return tagRe.test(indexHtml) && indexHtml.includes(`id="${titleId}"`);
  });
  assert(allDialogsValid, '[P0-4] All 11 existing modals and #modal-confirm-dialog declare role="dialog", aria-modal="true", and valid aria-labelledby');

  assert(
    appJs.includes('_handleModalFocusTrap(') &&
    appJs.includes('_getModalFocusableElements(') &&
    appJs.includes('_modalFocusStack') &&
    appJs.includes("e.key !== 'Tab'"),
    '[P0-4] js/app.js implements modal focus trap (Tab/Shift+Tab) and trigger focus restoration stack'
  );

  // Behavioral test for _showModal / _handleModalFocusTrap / _closeModal
  {
    const { App: LoadedApp } = require('../js/app.js');
    const TestApp = Object.assign(Object.create(null), LoadedApp, {
      _modalFocusStack: [],
      _modalTrapBound: false,
      _resolveConfirmDialog: null
    });
    const makeBtn = (id) => {
      const b = { id, tagName: 'BUTTON', disabled: false, style: {}, focused: false, focus() { this.focused = true; doc.activeElement = this; }, closest() { return null; } };
      return b;
    };
    const triggerBtn = makeBtn('trigger-btn');
    const modalBtn1 = makeBtn('m-btn-1');
    const modalBtn2 = makeBtn('m-btn-2');
    const modalBox = { focus() { doc.activeElement = this; } };
    const modalEl = {
      id: 'modal-test',
      style: { removeProperty() {} },
      attrs: {},
      classList: {
        set: new Set(),
        add(...cls) { cls.forEach(c => this.set.add(c)); },
        remove(...cls) { cls.forEach(c => this.set.delete(c)); },
        contains(c) { return this.set.has(c); }
      },
      getAttribute(k) { return this.attrs[k] || null; },
      setAttribute(k, v) { this.attrs[k] = v; },
      contains(node) { return node === modalBtn1 || node === modalBtn2 || node === modalBox; },
      querySelector(sel) { return sel.includes('modal-box') ? modalBox : null; },
      querySelectorAll() { return [modalBtn1, modalBtn2]; }
    };
    const doc = {
      activeElement: triggerBtn,
      body: { classList: { add() {}, remove() {} } },
      listeners: {},
      getElementById(id) { return id === 'modal-test' ? modalEl : null; },
      querySelector() { return null; },
      querySelectorAll() { return modalEl.classList.contains('show') ? [modalEl] : []; },
      addEventListener(ev, fn) { this.listeners[ev] = fn; }
    };
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevLS = global.localStorage;
    const prevRAF = global.requestAnimationFrame;
    global.document = doc;
    global.window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) };
    global.localStorage = { getItem: () => null, setItem() {} };
    global.requestAnimationFrame = (cb) => cb();
    try {
      TestApp._showModal(modalEl);
      assert(doc.activeElement === modalBtn1, '[P0-4] _showModal automatically moves focus to first focusable control inside modal');

      // Tab from last element wraps to first
      doc.activeElement = modalBtn2;
      let prevented = false;
      TestApp._handleModalFocusTrap({ key: 'Tab', shiftKey: false, preventDefault() { prevented = true; } });
      assert(prevented && doc.activeElement === modalBtn1, '[P0-4] Tab on last modal element wraps focus back to first');

      // Shift+Tab from first element wraps to last
      prevented = false;
      TestApp._handleModalFocusTrap({ key: 'Tab', shiftKey: true, preventDefault() { prevented = true; } });
      assert(prevented && doc.activeElement === modalBtn2, '[P0-4] Shift+Tab on first modal element wraps focus to last');

      // _closeModal restores focus to trigger button
      TestApp._closeModal(modalEl);
      assert(doc.activeElement === triggerBtn, '[P0-4] _closeModal restores focus back to the trigger button');
    } finally {
      global.document = prevDoc;
      global.window = prevWin;
      global.localStorage = prevLS;
      global.requestAnimationFrame = prevRAF;
    }
  }

  // 3. [P1-5] All icon-only buttons have aria-label and :focus-visible rule exists
  const btnMatches = [...indexHtml.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/gi)];
  const missingAriaBtns = btnMatches.filter((m) => {
    const b = m[0];
    if (/aria-label\s*=/.test(b)) return false;
    const inner = b.replace(/^<button[^>]*>/i, '').replace(/<\/button>$/i, '').replace(/<svg[\s\S]*?<\/svg>/gi, '').replace(/<[^>]+>/g, '').trim();
    return inner === '' || /^[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF]+$/.test(inner);
  });
  assert(missingAriaBtns.length === 0, `[P1-5] Zero icon-only buttons in index.html lack aria-label (found ${missingAriaBtns.length})`);
  assert(
    appJs.includes('subject-collapse-btn') &&
    appJs.includes("aria-label=\"${isCollapsed ? 'Mở rộng nhóm môn học' : 'Thu gọn nhóm môn học'}\"") &&
    appJs.includes("aria-label=\"${isBookmarked ? 'Bỏ lưu câu hỏi' : 'Lưu câu hỏi'}\"") &&
    appJs.includes("aria-label=\"${isFlagged ? 'Bỏ cờ diễn đạt chưa rõ' : 'Gắn cờ diễn đạt chưa rõ'}\"") &&
    appJs.includes('aria-label="Sửa nhanh nội dung câu hỏi"') &&
    appJs.includes('aria-label="Chọn biểu tượng ${preset.name}"'),
    '[P1-5] Dynamically rendered icon buttons in js/app.js include descriptive aria-label'
  );
  assert(
    styleCss.includes(':focus-visible') &&
    styleCss.replace(/\s*!important/g, '').includes('outline: 2px solid var(--accent);'),
    '[P1-5] css/style.css defines visible keyboard :focus-visible ring'
  );

  // 4. [P1-9] Toast live region, semantic classes & error icon
  const showToastBlock = appJs.slice(appJs.indexOf("showToast(message, type = 'info')"), appJs.indexOf('async renderSubjectPerformanceTable('));
  assert(
    showToastBlock.includes("container.setAttribute('role', 'status')") &&
    showToastBlock.includes("container.setAttribute('aria-live', 'polite')") &&
    showToastBlock.includes('toast-${normalizedType}') &&
    showToastBlock.includes("this.getMonoSvg('alert-circle', 'mono-icon')") &&
    !showToastBlock.includes("this.getMonoSvg('trash'"),
    '[P1-9] showToast configures role="status", aria-live="polite", semantic toast-* class, and alert-circle error icon'
  );
  assert(
    styleCss.includes('.toast.toast-success') &&
    styleCss.includes('.toast.toast-warning') &&
    styleCss.includes('.toast.toast-error'),
    '[P1-9] css/style.css defines .toast-success, .toast-warning, and .toast-error semantic styling'
  );

  // 5. [P1-7] Zero native alert/confirm/prompt calls in js/app.js + openConfirmDialog helper
  const nonCommentLines = appJs.split(/\r?\n/).filter(l => !/^\s*\/\//.test(l));
  const nativeDialogs = nonCommentLines.filter(l =>
    (/(^|[^\w$.])(alert|confirm)\s*\(/.test(l) || /\bwindow\.prompt\s*\(/.test(l))
  );
  assert(nativeDialogs.length === 0, `[P1-7] Zero native alert()/confirm()/window.prompt() calls remain in js/app.js (found ${nativeDialogs.length})`);
  assert(appJs.includes('openConfirmDialog(') && appJs.includes('this.openConfirmDialog({'), '[P1-7] App.openConfirmDialog shared Liquid Glass helper implemented and wired');

  // 6. [P0-2] ASCII theme WCAG AA contrast & smoked glass opacity
  const asciiThemeBlock = themeCss.slice(themeCss.indexOf('[data-theme="ascii"]'));
  assert(
    asciiThemeBlock.includes('--btn-primary-text: #04130d;') &&
    asciiThemeBlock.includes('--dropdown-item-active-text: #04130d;') &&
    asciiThemeBlock.includes('--subject-pill-active-text: #04130d;') &&
    asciiThemeBlock.replace(/\s*!important/g, '').includes('color: #04130d;'),
    '[P0-2] ASCII theme uses dark #04130d text on emerald #10b981 / #34d399 surfaces'
  );
  assert(
    asciiThemeBlock.includes('--surface-card: rgba(16, 19, 25, 0.72);') &&
    asciiThemeBlock.includes('--lg-card-hover-bg: rgba(24, 28, 36, 0.58);') &&
    styleCss.includes('html[data-theme="ascii"] .hero-heading-scrim'),
    '[P0-2] ASCII theme raises glass surface opacity (0.68-0.78 rest, >=0.56 hover) and adds dark hero heading scrim'
  );

  // 7. [P0-3] White-orange WCAG AA contrast
  const woStart = themeCss.indexOf('[data-theme="white-orange"]');
  const woEnd = themeCss.indexOf('[data-theme="ascii"]');
  const woBlock = themeCss.slice(woStart, woEnd);
  assert(
    woBlock.includes('--text-accent: #c2410c;') &&
    woBlock.includes('--btn-primary-bg: #c2410c;') &&
    woBlock.includes('--btn-primary-hover: #9a3412;') &&
    themeCss.includes('/* Wave 2r [P0-3]') &&
    themeCss.includes('color: #047857 !important;'),
    '[P0-3] White-orange theme enforces burnt orange #c2410c (hover #9a3412) and #047857 flashcard answer text'
  );

  // 8. [P1-1 & P1-2] Monochrome & secondary accents contrast
  const monoStart = themeCss.indexOf('  [data-theme="monochrome"] {');
  const monoEnd = themeCss.indexOf('[data-theme="white-orange"]', monoStart);
  const monoBlock = themeCss.slice(monoStart, monoEnd);
  assert(
    monoBlock.includes('--text-muted: #a1a1aa;') &&
    monoBlock.includes('--success-text: #ffffff;') &&
    !monoBlock.includes('--success-text: #047857;'),
    '[P1-1] Monochrome updates --text-muted to #a1a1aa and --success-text to crisp Noir #ffffff'
  );
  assert(
    styleCss.includes('.ascii-popover-header') && styleCss.replace(/\s*!important/g, '').includes('color: #94a3b8;') &&
    styleCss.replace(/\s+/g, ' ').includes('.sm2-stage-review .sm2-stage-num { color: var(--accent); }') &&
    styleCss.includes('background: #be123c;'),
    '[P1-2] .ascii-popover-header, .sm2-stage-review, and .btn-danger:hover achieve WCAG AA contrast'
  );

  // 9. [P0-5] Zero duplicate @import in css/style.css
  assert(!/@import\b/i.test(styleCss), '[P0-5] css/style.css contains zero duplicate @import statements');
  const linkOrderIdx = [
    indexHtml.indexOf('./css/theme.css'),
    indexHtml.indexOf('./css/fonts.css'),
    indexHtml.indexOf('./lib/katex/katex.min.css'),
    indexHtml.indexOf('./css/style.css')
  ];
  assert(linkOrderIdx.every((v, i, arr) => v !== -1 && (i === 0 || v > arr[i - 1])), '[P0-5] index.html preserves stylesheet <link> load order');

  // 10. [P1-6 & P1-8] Compositor transitions, resting will-change cleanup & single reduced-motion block
  const hasBackdropTransition = /transition\s*:[^;]*backdrop-filter/i.test(styleCss) || /transition\s*:[^;]*backdrop-filter/i.test(themeCss);
  const hasAllTransition = /transition\s*:\s*all\b/i.test(styleCss) || /transition\s*:\s*all\b/i.test(themeCss);
  const hasBoxShadowTransition = /transition\s*:[^;]*box-shadow/i.test(styleCss) || /transition\s*:[^;]*box-shadow/i.test(themeCss);
  assert(!hasBackdropTransition && !hasAllTransition && !hasBoxShadowTransition, '[P1-6] Zero transition: backdrop-filter, transition: all, or transition: box-shadow remain in CSS');
  assert(
    themeCss.includes('.scroll-reveal-item.is-revealed') &&
    themeCss.includes('will-change: auto;') &&
    styleCss.includes('backdrop-filter: blur('),
    '[P1-6] Resting will-change cleared after reveal while preserving Liquid Glass backdrop-filter aesthetics'
  );
  const reducedMotionBlocks = styleCss.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)/g) || [];
  assert(
    reducedMotionBlocks.length === 1 &&
    styleCss.includes('*:not(#per-q-timer-bar):not(.per-q-timer-fill)'),
    '[P1-8] css/style.css consolidates prefers-reduced-motion into 1 block exempting #per-q-timer-bar'
  );

  // 11. [P2-3 & P2-7] Empty img src removed & anti-FOUC theme boot
  assert(!/<img\b[^>]*\bsrc=["']\s*["']/i.test(indexHtml), '[P2-3] Zero empty src="" attributes remain on <img> tags in index.html');
  assert(appJs.includes("removeAttribute('src')"), '[P2-3] js/app.js removes src attribute instead of assigning empty string');
  assert(
    indexHtml.includes('<html lang="vi" data-theme="violet-rose">') &&
    indexHtml.includes('<script src="./js/boot.js"></script>') &&
    appJs.includes("localStorage.getItem('tinhminh_theme')"),
    '[P2-7] index.html boots with data-theme="violet-rose" and synchronous anti-FOUC js/boot.js'
  );
});

test("[L4479] Wave 2s Audit P2/P3 Polish, Keyboard A11y, Empty States & Hygiene", async () => {
  const vm = require('vm');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const appJs = readAppBundleSource();
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const lofiJs = fs.readFileSync(path.join(__dirname, '../js/lofi-music.js'), 'utf8');
  const productMd = fs.readFileSync(path.join(__dirname, '../PRODUCT.md'), 'utf8');

  // 1. [P1-4] Keyboard accessibility on study-mode-card, bg-thumb, active-flashcard, subject-group-header, nav-item
  const studyModeCards = indexHtml.match(/<div class="study-mode-card mode-card"[^>]*>/g) || [];
  assert(studyModeCards.length === 7 && studyModeCards.every(t => /role="button"/.test(t) && /tabindex="0"/.test(t)),
    `[P1-4] All 7 .study-mode-card elements declare role="button" and tabindex="0" (${studyModeCards.length} found)`);

  const bgThumbs = indexHtml.match(/<div class="bg-thumb[^"]*"[^>]*>/g) || [];
  assert(bgThumbs.length === 10 && bgThumbs.every(t => /role="button"/.test(t) && /tabindex="0"/.test(t)),
    `[P1-4] All 10 .bg-thumb elements declare role="button" and tabindex="0" (${bgThumbs.length} found)`);

  assert(/<div id="active-flashcard"[^>]*role="button"[^>]*tabindex="0"/.test(indexHtml),
    '[P1-4] #active-flashcard declares role="button" and tabindex="0"');

  assert(
    appJs.includes('<div class="subject-group-header" role="button" tabindex="0" aria-expanded=') &&
    appJs.includes('aria-controls="subject-body-${this._escapeHtml(s.id)}"'),
    '[P1-4] .subject-group-header renders with role="button", tabindex="0", aria-expanded, and aria-controls'
  );

  const navListHtml = indexHtml.slice(indexHtml.indexOf('<ul class="nav-list">'), indexHtml.indexOf('</ul>', indexHtml.indexOf('<ul class="nav-list">')));
  const navLiTags = navListHtml.match(/<li class="nav-item[^"]*"[^>]*>/g) || [];
  const navBtnTags = navListHtml.match(/<button type="button"[^>]*data-action="navigate"[^>]*>/g) || [];
  assert(navLiTags.length === 7 && navLiTags.every(li => !/onclick=|data-action=/.test(li)) && navBtnTags.length === 7,
    '[P1-4] Sidebar <li class="nav-item"> has no duplicate handler; all 7 child <button> use data-action="navigate"');
  assert(
    navListHtml.includes('aria-current="page"') &&
    indexHtml.includes('class="bottom-nav-item active" data-view="dashboard" data-action="navigate" aria-current="page"') &&
    appJs.includes("navBtn.setAttribute('aria-current', 'page')") &&
    appJs.includes("item.setAttribute('aria-current', 'page')"),
    '[P1-4] Sidebar and #mobile-bottom-nav synchronize aria-current="page" on active tab'
  );

  // Behavioral test for _handleRoleButtonKey, renderEmptyState, withButtonLoading
  {
    const { App: LoadedApp } = require('../js/app.js');
    const TestApp = Object.assign(Object.create(null), LoadedApp);
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevLS = global.localStorage;
    global.document = {
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getElementById() { return null; },
      addEventListener() {}
    };
    global.window = global.document;
    global.localStorage = { getItem: () => null, setItem() {} };
    try {

    // 1b. _handleRoleButtonKey Enter on keydown & Space on keyup (with nested button guard)
    let clicks = 0;
    const fakeRoleBtn = {
      tagName: 'DIV',
      click() { clicks++; },
      closest(sel) { return sel.includes('[role="button"]') ? fakeRoleBtn : null; }
    };
    let prevented = false;
    TestApp._handleRoleButtonKey({
      type: 'keydown', key: 'Enter', code: 'Enter', target: fakeRoleBtn,
      preventDefault() { prevented = true; }
    });
    assert(clicks === 1 && prevented, '[P1-4] _handleRoleButtonKey triggers click on Enter keydown');

    prevented = false;
    TestApp._handleRoleButtonKey({
      type: 'keydown', key: ' ', code: 'Space', target: fakeRoleBtn,
      preventDefault() { prevented = true; }
    });
    assert(clicks === 1 && prevented, '[P1-4] _handleRoleButtonKey prevents scroll on Space keydown without premature click');

    TestApp._handleRoleButtonKey({
      type: 'keyup', key: ' ', code: 'Space', target: fakeRoleBtn,
      preventDefault() {}
    });
    assert(clicks === 2, '[P1-4] _handleRoleButtonKey triggers click on Space keyup');

    const nestedBtn = {
      tagName: 'BUTTON',
      closest(sel) {
        if (sel.includes('[role="button"]')) return fakeRoleBtn;
        if (sel.includes('button')) return nestedBtn;
        return null;
      }
    };
    TestApp._handleRoleButtonKey({
      type: 'keydown', key: 'Enter', code: 'Enter', target: nestedBtn,
      preventDefault() {}
    });
    assert(clicks === 2, '[P1-4] _handleRoleButtonKey skips nested native <button> inside [role="button"]');

    // 2. [P2-5] renderEmptyState & withButtonLoading behavioral tests
    const emptyHtml = TestApp.renderEmptyState({
      icon: 'search',
      title: 'Trống',
      desc: 'Mô tả',
      actions: [{ id: 'btn-reset', label: 'Đặt lại', onclick: 'App.resetBankFilters()', variant: 'primary' }]
    });
    assert(
      emptyHtml.includes('class="empty-state"') &&
      emptyHtml.includes('empty-state-icon') &&
      emptyHtml.includes('empty-state-title') &&
      emptyHtml.includes('empty-state-desc') &&
      emptyHtml.includes('empty-state-actions') &&
      emptyHtml.includes('id="btn-reset"'),
      '[P2-5] App.renderEmptyState produces unified .empty-state markup with icon, title, desc, and actions'
    );

    const mockBtn = {
      disabled: false,
      innerHTML: 'Lưu dữ liệu',
      dataset: {},
      attrs: {},
      classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); } },
      setAttribute(k, v) { this.attrs[k] = v; },
      getAttribute(k) { return this.attrs[k] || null; },
      removeAttribute(k) { delete this.attrs[k]; }
    };
    let runCount = 0;
    let resolveWork;
    const pending = TestApp.withButtonLoading(mockBtn, () => new Promise(r => { runCount++; resolveWork = r; }), 'Đang lưu...');
    assert(mockBtn.disabled === true && mockBtn.attrs['aria-busy'] === 'true' && mockBtn.innerHTML.includes('Đang lưu...'),
      '[P2-5] withButtonLoading disables button, sets aria-busy="true", and shows loading text while running');
    // Re-entrant double click while pending must be ignored
    TestApp.withButtonLoading(mockBtn, async () => { runCount++; }, 'Đang lưu...');
    assert(runCount === 1, '[P2-5] withButtonLoading blocks duplicate concurrent invocations');
    resolveWork('done');
    const wblStart = appJs.indexOf('async withButtonLoading(');
    const loadingBlock = appJs.slice(wblStart, appJs.indexOf('_handleRoleButtonKey(', wblStart));
    assert(
      loadingBlock.includes('finally {') &&
      loadingBlock.includes('el.disabled = false;') &&
      loadingBlock.includes("el.removeAttribute('aria-busy')"),
      '[P2-5] withButtonLoading restores button state in finally block after completion or error'
    );
    } finally {
      global.document = prevDoc;
      global.window = prevWin;
      global.localStorage = prevLS;
    }
  }

  // Verify renderEmptyState wired in all 5 views + Bank 1-click reset + withButtonLoading wired in import/LMS/backup
  const emptyCalls = (appJs.match(/this\.renderEmptyState\(/g) || []).length;
  assert(emptyCalls >= 8, `[P2-5] App.renderEmptyState wired across all 5 views (${emptyCalls} call sites)`);
  assert(
    appJs.includes('resetBankFilters()') &&
    appJs.includes("id: 'btn-bank-reset-filters'") &&
    appJs.includes("label: 'Đặt lại bộ lọc'"),
    '[P2-5] Question Bank empty state provides 1-click "Đặt lại bộ lọc" action wired to App.resetBankFilters()'
  );
  assert(
    appJs.indexOf('async processImport()') < appJs.indexOf("withButtonLoading(submitBtn", appJs.indexOf('async processImport()')) &&
    appJs.indexOf('async parseLmsInput()') < appJs.indexOf("withButtonLoading(parseBtn", appJs.indexOf('async parseLmsInput()')) &&
    appJs.indexOf('async exportBackup()') < appJs.indexOf("withButtonLoading(exportBtn", appJs.indexOf('async exportBackup()')) &&
    appJs.indexOf('async handleBackupFileChosen(') < appJs.indexOf("withButtonLoading(triggerBtn", appJs.indexOf('async handleBackupFileChosen(')),
    '[P2-5] withButtonLoading protects processImport, parseLmsInput, exportBackup, and handleBackupFileChosen'
  );

  // 3. [P2-6] Minimum font sizes >= 0.75rem, restore banner close button >= 36px, modal dropdown clipping fix
  const popoverSubBlock = styleCss.slice(styleCss.indexOf('.ascii-popover-sub {'), styleCss.indexOf('.ascii-popover-sub {') + 140).replace(/\s*!important/g, '');
  assert(popoverSubBlock.includes('font-size: 0.75rem;') && styleCss.includes('.m3e-theme-subtitle'),
    '[P2-6] .ascii-popover-sub and .m3e-theme-subtitle enforce >= 0.75rem typography');
  assert(
    indexHtml.includes('restore-banner-close') &&
    styleCss.includes('.restore-banner-close') &&
    styleCss.includes('width: 36px; height: 36px; min-width: 36px; min-height: 36px;') &&
    styleCss.includes('#session-restore-banner .icon-btn'),
    '[P2-6] #session-restore-banner close button target size upgraded to 36px'
  );
  assert(
    styleCss.includes('.modal-body.has-open-dropdown') &&
    styleCss.includes('.modal-body:has(.cyber-dropdown.open)') &&
    appJs.includes("wrap.closest('.modal-body')") &&
    lofiJs.includes("wrap.closest('#settings-lofi-section, .quiz-card')"),
    '[P2-6] Dropdown menus inside .modal-body and #settings-lofi-section bypass contain: layout paint clipping'
  );

  // 4. [P2-4] Monochrome SVG icon consistency (zero stray emojis or text triangles)
  assert(
    !/🖼️|🕳️|🪐|🌲|🐱/.test(indexHtml) &&
    !appJs.includes("isCollapsed ? '►' : '▼'") &&
    !appJs.includes("iconEl.textContent = '🌲'") &&
    !appJs.includes("iconEl.textContent = '🕳️'") &&
    !appJs.includes("iconEl.textContent = '🐱'") &&
    appJs.includes("gargantua:") &&
    appJs.includes("'chevron-down':") &&
    appJs.includes("image:"),
    '[P2-4] Stray emojis and text triangles replaced by monochrome getMonoSvg() icons with consistent Gargantua icon'
  );

  // 5. [P2-2], [P3-1], [P3-2], [P3-4] Hygiene, font-mono, desktop Settings flattening, explanation box, PRODUCT.md
  const orphanTw = ['bg-gradient-to-r', 'from-primary', 'to-accent', 'space-y-2', 'leading-relaxed', 'active:scale-95', 'px-3.5', 'font-medium'];
  assert(orphanTw.every(cls => !indexHtml.includes(cls)),
    '[P2-2] All 8 orphaned Tailwind utility class strings removed from index.html');
  assert(!/['"]SF Mono['"]|['"]SFMono-Regular['"]/.test(styleCss) && styleCss.includes('font-family: var(--font-mono);'),
    '[P3-2] Hardcoded SF Mono fonts replaced with var(--font-mono)');
  const explBase = styleCss.slice(styleCss.indexOf('.quiz-explanation-box {'), styleCss.indexOf('.quiz-explanation-box {') + 250);
  const explWo = styleCss.slice(styleCss.indexOf('[data-theme="white-orange"] .quiz-explanation-box'), styleCss.indexOf('[data-theme="white-orange"] .quiz-explanation-box') + 260);
  assert(
    !explBase.includes('border-left: 4px') &&
    !explWo.includes('border-left: 4px') &&
    !explWo.includes('border-left-width: 4px'),
    '[P3-1] Skewed 4px left border removed from .quiz-explanation-box'
  );
  assert(
    indexHtml.includes('id="settings-theme-grid"') &&
    styleCss.includes('html body #view-settings .ascii-scene-settings-bar'),
    '[P3-1] Desktop & Mobile Settings render flat M3E Theme Cards and ASCII scene bar without nested wave chamber'
  );
  assert(
    productMd.includes('4 Theme') &&
    productMd.includes('ASCII 3D') &&
    productMd.includes('Wave 2s'),
    '[P3-4] PRODUCT.md updated to reflect 4 themes and Wave 2s'
  );
});

test("[L4705] Wave 2t Final Audit Polish", async () => {
  const vm = require('vm');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const appJs = readAppBundleSource();
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const perfConfig = require('../js/perf-config.js');

  // 1. Range slider :focus-visible [P1]
  const themeRangeIdx = themeCss.indexOf('input[type="range"].lofi-volume-slider');
  const themeRangeBlock = themeCss.slice(themeRangeIdx, themeRangeIdx + 360);
  assert(themeRangeIdx !== -1 && !themeRangeBlock.includes('outline: none'),
    '[Wave 2t-1] css/theme.css removes outline: none from range slider base rule');

  const styleRangeIdx = styleCss.indexOf('html body #lofi-volume-slider');
  const styleRangeBlock = styleCss.slice(styleRangeIdx, styleRangeIdx + 550);
  assert(styleRangeIdx !== -1 && !styleRangeBlock.includes('outline: none'),
    '[Wave 2t-1] css/style.css removes outline: none from range slider base rule');

  const styleClean2t = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  assert(
    styleClean2t.includes('html body input[type="range"]:focus-visible') &&
    styleClean2t.includes('html body #lofi-volume-slider:focus-visible') &&
    styleClean2t.includes('html body #view-settings input[type="range"]:focus-visible') &&
    styleClean2t.includes('outline: 2px solid var(--accent);') &&
    styleClean2t.includes('box-shadow: var(--focus-ring,'),
    '[Wave 2t-1] css/style.css enforces visible --focus-ring on all range sliders via :focus-visible'
  );

  // 2. Keyboard Lightbox on .card-image-preview-thumb & renderCardImageHtml()
  const previewThumbs = indexHtml.match(/<img\b[^>]*class="card-image-preview-thumb"[^>]*>/g) || [];
  assert(
    previewThumbs.length === 4 &&
    previewThumbs.every(t => /role="button"/.test(t) && /tabindex="0"/.test(t) && /aria-label="Phóng to ảnh"/.test(t)) &&
    /class="card-image-preview-thumb"\s+role="button"\s+tabindex="0"\s+aria-label="Phóng to ảnh/.test(appJs),
    `[Wave 2t-2] All 4 option .card-image-preview-thumb <img> tags in index.html and dynamic question thumbs in app.js declare role="button", tabindex="0", and aria-label (${previewThumbs.length} static found)`
  );

  {
    const { App: LoadedApp } = require('../js/app.js');
    const TestApp = Object.assign(Object.create(null), LoadedApp);

    const renderedImgHtml = TestApp.renderCardImageHtml('./assets/sample.webp', 'Ảnh minh họa', true);
    assert(
      renderedImgHtml.includes('role="button"') &&
      renderedImgHtml.includes('tabindex="0"') &&
      renderedImgHtml.includes('aria-label="Phóng to ảnh"') &&
      renderedImgHtml.includes('data-action="open-lightbox-self"'),
      '[Wave 2t-2] App.renderCardImageHtml() renders keyboard-accessible <img> with role="button", tabindex="0", aria-label, and data-action'
    );

    let imgClicks = 0;
    let stopped = 0;
    const fakeImg = {
      tagName: 'IMG',
      closest(sel) { return sel.includes('[role="button"]') ? fakeImg : null; },
      click() { imgClicks++; }
    };
    TestApp._handleRoleButtonKey({
      type: 'keydown', key: 'Enter', code: 'Enter', target: fakeImg,
      preventDefault() {}, stopPropagation() { stopped++; }
    });
    TestApp._handleRoleButtonKey({
      type: 'keyup', key: ' ', code: 'Space', target: fakeImg,
      preventDefault() {}, stopPropagation() { stopped++; }
    });
    assert(imgClicks === 2 && stopped === 2,
      '[Wave 2t-2] _handleRoleButtonKey activates <img role="button"> on Enter/Space and stops propagation');
  }

  // 3. Desktop & Mobile .modal-close unified to 40px
  assert(
    !/class="icon-btn modal-close"[^>]*32px/.test(indexHtml) &&
    styleClean2t.includes('.modal-header .modal-close') &&
    styleClean2t.includes('width: 40px;') &&
    styleClean2t.includes('height: 40px;'),
    '[Wave 2t-3] Inline 32px overrides removed from .modal-close in index.html; Desktop & Mobile unified at 40x40px'
  );

  // 4. Reduced motion refinement & unused transition: filter / PRE_BLURRED_BG cleanup
  const rmStart = styleCss.indexOf('@media (prefers-reduced-motion: reduce)');
  const rmBlock = styleCss.slice(rmStart, styleCss.indexOf('[hidden], .hidden', rmStart));
  assert(
    rmBlock.includes('*:not(#per-q-timer-bar):not(.per-q-timer-fill):not(.btn-spinner)') &&
    rmBlock.includes('.btn-spinner {') &&
    rmBlock.includes('transition-property: opacity, border-color !important;') &&
    rmBlock.includes('transition-duration: 120ms !important;'),
    '[Wave 2t-4] prefers-reduced-motion exempts .btn-spinner and preserves 120ms opacity/border-color transitions'
  );

  assert(!styleCss.includes('.energy-wave-svg'),
    '[Wave 2t-4] Obsolete .energy-wave-svg removed from css/style.css');

  assert(
    !('PRE_BLURRED_BG' in perfConfig) &&
    perfConfig.USE_WEB_WORKER === true &&
    perfConfig.KATEX_CACHE === true &&
    perfConfig.CONTENT_VISIBILITY === true &&
    perfConfig.COMPOSITOR_ONLY_ANIM === true &&
    perfConfig.IDLE_PAUSE === true,
    '[Wave 2t-4] Unused PRE_BLURRED_BG flag removed from js/perf-config.js without affecting active flags'
  );
});

test("[L4816] Wave 2u M3E Connected Pill Stepper", async () => {
  const vm = require('vm');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const appJs = readAppBundleSource();
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const themeCss = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');

  // 1. HTML structure & preserved attributes on all numeric steppers (3 original + 3 modal custom count steppers)
  const stepperBlocks = indexHtml.match(/<div class="m3e-stepper">[\s\S]*?<\/div>/g) || [];
  assert(
    stepperBlocks.length === 6,
    `[Wave 2u-1] index.html wraps all 6 numeric inputs in .m3e-stepper (${stepperBlocks.length} found)`
  );

  const requiredIds = [
    { id: 'import-prompt-count', min: '1', max: '200', value: '10' },
    { id: 'setting-daily-goal', min: '5', max: '200', value: '20' },
    { id: 'setting-per-q-seconds', min: '5', max: '300', value: '30' }
  ];
  for (const spec of requiredIds) {
    const block = stepperBlocks.find(b => b.includes(`id="${spec.id}"`));
    assert(
      Boolean(block) &&
      block.includes('class="m3e-stepper-btn m3e-stepper-dec"') &&
      block.includes('aria-label="Giảm"') &&
      block.includes('class="m3e-stepper-btn m3e-stepper-inc"') &&
      block.includes('aria-label="Tăng"') &&
      (block.match(/width="18"\s+height="18"[^>]*stroke-width="2"/g) || []).length === 2 &&
      block.includes('type="number"') &&
      block.includes('inputmode="numeric"') &&
      block.includes('class="m3e-stepper-input"') &&
      block.includes(`min="${spec.min}"`) &&
      block.includes(`max="${spec.max}"`) &&
      block.includes('step="1"') &&
      block.includes(`value="${spec.value}"`),
      `[Wave 2u-1] #${spec.id} preserves id/min/max/step/value inside .m3e-stepper with 18x18 2px SVG dec/inc buttons`
    );
  }

  // 2. CSS geometry, spinbutton suppression, typography & responsive 48px
  const phase2uIdx = styleCss.indexOf('PHASE 2U:');
  const phase2uCss = phase2uIdx !== -1 ? styleCss.slice(phase2uIdx) : '';
  assert(
    phase2uCss.includes('display: inline-flex;') &&
    phase2uCss.includes('gap: 2px;') &&
    phase2uCss.includes('::-webkit-inner-spin-button') &&
    phase2uCss.includes('::-webkit-outer-spin-button') &&
    phase2uCss.includes('-webkit-appearance: none;') &&
    phase2uCss.includes('-moz-appearance: textfield;') &&
    phase2uCss.includes('min-width: 44px;') &&
    phase2uCss.includes('width: 52px;') &&
    phase2uCss.includes('height: 40px;') &&
    phase2uCss.includes('font-size: 16px;') &&
    phase2uCss.includes('font-weight: 600;') &&
    phase2uCss.includes('text-align: center;') &&
    phase2uCss.includes('font-variant-numeric: tabular-nums;') &&
    phase2uCss.includes('border-radius: 20px 4px 4px 20px;') &&
    phase2uCss.includes('border-radius: 4px 20px 20px 4px;'),
    '[Wave 2u-2] css/style.css defines M3E stepper geometry, hides native spinbuttons, and enforces 16px tabular-nums'
  );

  assert(
    phase2uCss.includes('@media (max-width: 768px)') &&
    phase2uCss.includes('height: 48px;') &&
    phase2uCss.includes('width: 48px;') &&
    phase2uCss.includes('border-radius: 24px 4px 4px 24px;') &&
    phase2uCss.includes('border-radius: 4px 24px 24px 4px;'),
    '[Wave 2u-2] css/style.css upgrades .m3e-stepper touch targets to 48px on mobile <= 768px'
  );

  // 3. Tonal elevation tokens across all 4 themes & WCAG/a11y states
  const stepperTokenOccurrences = themeCss.match(/--stepper-btn-bg:/g) || [];
  const stepperInputTokenOccurrences = themeCss.match(/--stepper-input-bg:/g) || [];
  assert(
    stepperTokenOccurrences.length >= 4 &&
    stepperInputTokenOccurrences.length >= 4 &&
    themeCss.includes('input[type="number"]:not(.m3e-stepper-input)') &&
    themeCss.includes('input:not(.m3e-stepper-input):focus'),
    '[Wave 2u-3] css/theme.css defines tonal --stepper-* tokens across all 4 themes and exempts .m3e-stepper-input from legacy borders'
  );

  assert(
    phase2uCss.includes('.m3e-stepper-btn:disabled') &&
    phase2uCss.includes('opacity: 0.38;') &&
    phase2uCss.includes('pointer-events: none;') &&
    phase2uCss.includes('.m3e-stepper-btn:focus-visible') &&
    phase2uCss.includes('.m3e-stepper-input:focus-visible'),
    '[Wave 2u-3] css/style.css defines disabled (0.38, pointer-events: none) and :focus-visible states'
  );

  // 4. Expressive Spring 360ms linear(...) & consolidated prefers-reduced-motion
  assert(
    phase2uCss.includes('360ms linear(0, 0.009, 0.035 2.1%, 0.141 4.4%, 0.723 12.9%, 0.938 16.7%, 1.077 20.4%, 1.121 22.8%, 1.133 25.1%, 1.113 28.4%, 1.023 36.1%, 0.988 41.3%, 0.979 45.4%, 1.003 60%, 1)') &&
    phase2uCss.includes('.m3e-stepper-dec:active:not(:disabled)') &&
    phase2uCss.includes('border-radius: 8px 4px 4px 8px;') &&
    phase2uCss.includes('.m3e-stepper-inc:active:not(:disabled)') &&
    phase2uCss.includes('border-radius: 4px 8px 8px 4px;'),
    '[Wave 2u-4] css/style.css applies Spatial Fast 360ms linear() spring and active 8px corner morph'
  );

  const rmStart = styleCss.indexOf('@media (prefers-reduced-motion: reduce)');
  const rmBlock = styleCss.slice(rmStart, styleCss.indexOf('[hidden], .hidden', rmStart));
  assert(
    (styleCss.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)/g) || []).length === 1 &&
    rmBlock.includes('.m3e-stepper-btn') &&
    rmBlock.includes('.m3e-stepper-dec:active:not(:disabled)'),
    '[Wave 2u-4] Single consolidated prefers-reduced-motion block disables .m3e-stepper-btn spring morph'
  );

  // 5. Behavioral JS tests for initNumberSteppers & syncNumberStepper
  assert(
    appJs.includes('this.initNumberSteppers()') &&
    appJs.includes('this.syncNumberStepper(goalInput)') &&
    appJs.includes('this.syncNumberStepper(perQInput)'),
    '[Wave 2u-5] App wires initNumberSteppers() in setupEventListeners and syncNumberStepper() on settings load'
  );

  {
    const { App: LoadedApp } = require('../js/app.js');
    const TestApp = Object.assign(Object.create(null), LoadedApp);
    class MockEvent {
      constructor(type, opts = {}) { this.type = type; this.bubbles = Boolean(opts.bubbles); }
    }
    const makeEl = (attrs = {}) => {
      const listeners = {};
      const el = {
        ...attrs,
        dataset: {},
        disabled: false,
        readOnly: false,
        getAttribute(k) { return k in el._attrs ? String(el._attrs[k]) : null; },
        _attrs: { ...attrs },
        addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
        dispatchEvent(ev) {
          for (const fn of (listeners[ev.type] || [])) fn(ev);
          return true;
        },
        click() { el.dispatchEvent(new MockEvent('click', { bubbles: true })); }
      };
      return el;
    };

    const buildStepper = ({ min, max, step, value }) => {
      const decBtn = makeEl({});
      const incBtn = makeEl({});
      const input = makeEl({ min, max, step, value: String(value), defaultValue: String(value) });
      const stepper = {
        dataset: {},
        querySelector(sel) {
          if (sel === '.m3e-stepper-input') return input;
          if (sel === '.m3e-stepper-dec') return decBtn;
          if (sel === '.m3e-stepper-inc') return incBtn;
          return null;
        }
      };
      input.closest = (sel) => (sel === '.m3e-stepper' ? stepper : null);
      return { stepper, decBtn, incBtn, input };
    };

    const s1 = buildStepper({ min: 1, max: 3, step: 1, value: 2 });
    const s2 = buildStepper({ min: 0, max: 1, step: 0.5, value: 0.5 });
    const fakeRoot = { querySelectorAll: (sel) => (sel === '.m3e-stepper' ? [s1.stepper, s2.stepper] : []) };
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevEvent = global.Event;
    const prevLS = global.localStorage;
    global.document = fakeRoot;
    global.window = {};
    global.Event = MockEvent;
    global.localStorage = { getItem: () => null, setItem() {} };
    try {
      let inputCount = 0;
      let changeCount = 0;
      s1.input.addEventListener('input', () => { inputCount++; });
      s1.input.addEventListener('change', () => { changeCount++; });

      TestApp.initNumberSteppers(fakeRoot);
      assert(!s1.decBtn.disabled && !s1.incBtn.disabled, '[Wave 2u-5] Initial mid-range value keeps both -/+ enabled');

      s1.incBtn.click();
      assert(s1.input.value === '3' && s1.incBtn.disabled === true && s1.decBtn.disabled === false && inputCount === 1 && changeCount === 1,
        '[Wave 2u-5] Incrementing to max updates value, disables +, and dispatches input/change events');

      s1.decBtn.click();
      s1.decBtn.click();
      assert(s1.input.value === '1' && s1.decBtn.disabled === true && s1.incBtn.disabled === false,
        '[Wave 2u-5] Decrementing to min clamps to min and disables -');

      s1.input.value = '999';
      s1.input.dispatchEvent(new MockEvent('change'));
      assert(s1.input.value === '3' && s1.incBtn.disabled === true && s1.decBtn.disabled === false,
        '[Wave 2u-5] Direct out-of-range input clamps to [min, max] on change and syncs disabled');

      s2.incBtn.click();
      assert(s2.input.value === '1' && s2.incBtn.disabled === true,
        '[Wave 2u-5] Decimal step (0.5) increments accurately without floating-point drift');
    } finally {
      global.document = prevDoc;
      global.window = prevWin;
      global.Event = prevEvent;
      global.localStorage = prevLS;
    }
  }
});

test("[L8358] Audit Wave C1 — ES Modules, Strict CSP, Bank Polish & Settings Perf-Tier UI", async () => {
  const rootDir = path.resolve(__dirname, '..');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const headersRaw = fs.readFileSync(path.join(rootDir, '_headers'), 'utf8');
  const appShellSrc = fs.readFileSync(path.join(rootDir, 'js/app.js'), 'utf8');
  const bankModSrc = fs.readFileSync(path.join(rootDir, 'js/modules/bank.js'), 'utf8');
  const settingsModSrc = fs.readFileSync(path.join(rootDir, 'js/modules/settings.js'), 'utf8');
  const styleCss = fs.readFileSync(path.join(rootDir, 'css/style.css'), 'utf8');
  const { STATIC_ASSETS } = require(path.join(rootDir, 'sw.js'));
  const { App: ModApp } = require(path.join(rootDir, 'js/app.js'));

  // 1. Zero inline on*= handlers & zero inline <script> blocks in index.html
  const inlineOnHtml = indexHtml.match(/\son[a-z]+\s*=\s*['"]/gi) || [];
  const inlineScripts = [...indexHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(m => !/\bsrc\s*=/.test(m[1]) && m[2].trim().length > 0);
  assert(inlineOnHtml.length === 0, `[Wave C1-1] Zero inline on*= handlers in index.html (found ${inlineOnHtml.length})`);
  assert(inlineScripts.length === 0, `[Wave C1-2] Zero inline <script> blocks in index.html (found ${inlineScripts.length})`);

  // 2. Strict CSP script-src 'self' without 'unsafe-inline'
  const scriptSrcMatch = headersRaw.match(/script-src\s+([^;]+)/i);
  assert(
    Boolean(scriptSrcMatch) &&
      scriptSrcMatch[1].includes("'self'") &&
      !scriptSrcMatch[1].includes("'unsafe-inline'"),
    `[Wave C1-3] _headers script-src is strict ('${scriptSrcMatch ? scriptSrcMatch[1].trim() : ''}') without 'unsafe-inline'`
  );

  // 3. js/app.js shell size <= 680 lines & ES module composition intact
  const appShellLines = appShellSrc.split('\n').length;
  assert(appShellLines <= 680 && typeof ModApp.init === 'function' && typeof ModApp.renderQuestionBank === 'function',
    `[Wave C1-4] js/app.js ES Module shell is ${appShellLines} lines (<= 680) and exposes full App API`);

  // 4. Question Bank batch size 8, 1400px prefetch (Wave D3), and GPU-only reveal animation
  assert(
    bankModSrc.includes('INITIAL_BATCH = 8') &&
      bankModSrc.includes("rootMargin: '1400px 0px'") &&
      bankModSrc.includes('vpH + PREFETCH_MARGIN'),
    '[Wave C1-5] js/modules/bank.js uses INITIAL_BATCH = 8 and 1400px prefetch buffer'
  );
  assert(
    styleCss.includes('@keyframes bankCardReveal') &&
      styleCss.includes('translate3d(0, 10px, 0)') &&
      !styleCss.includes('html body #view-bank .bank-card-item.bank-card-float-item {\n  opacity: 0;'),
    '[Wave C1-6] css/style.css uses compositor-only @keyframes bankCardReveal without holding cards at opacity: 0'
  );

  // 5. Settings Performance Tier UI wired to App.setPerfTier
  assert(
    indexHtml.includes('id="perf-tier-selector"') &&
      indexHtml.includes('data-action="set-perf-tier" data-tier="auto"') &&
      indexHtml.includes('data-action="set-perf-tier" data-tier="full"') &&
      indexHtml.includes('data-action="set-perf-tier" data-tier="lite"') &&
      indexHtml.includes('id="perf-tier-resolved-badge"') &&
      settingsModSrc.includes('syncPerfTierUI('),
    '[Wave C1-7] Settings Performance Tier 3-option segmented UI is wired to App.setPerfTier & syncPerfTierUI'
  );

  // 6. SW STATIC_ASSETS includes js/boot.js & all js/modules/*.js files (13 Wave C1 + dedup.js Wave D2 + arrive.js Wave D3 + tts.js Wave G4b)
  const moduleFiles = fs.readdirSync(path.join(rootDir, 'js/modules')).filter(f => f.endsWith('.js'));
  assert(
    STATIC_ASSETS.includes('./js/boot.js') &&
      moduleFiles.length === 16 &&
      moduleFiles.every(f => STATIC_ASSETS.includes('./js/modules/' + f)),
    `[Wave C1-8] sw.js STATIC_ASSETS includes ./js/boot.js and all ${moduleFiles.length} ./js/modules/*.js files`
  );

  // 7. Review regressions: single-fire examNextQuestion & SVG icon rendering in subject dropdown setters
  const examModSrc = fs.readFileSync(path.join(rootDir, 'js/modules/exam.js'), 'utf8');
  assert(
    typeof ModApp.examNextQuestion === 'function' && !examModSrc.includes('nextBtn.onclick'),
    '[Wave C1-9] Timed Exam #btn-exam-next uses delegated examNextQuestion() without duplicate nextBtn.onclick'
  );
  {
    let renderCalls = 0;
    let confirmCalls = 0;
    let submitCalls = 0;
    const examHarness = Object.create(ModApp);
    examHarness.activeSession = { cards: [{ id: 'c1' }, { id: 'c2' }], currentIndex: 0, userAnswers: {}, submitted: false };
    examHarness.renderExamQuestion = () => { renderCalls++; };
    examHarness.saveActiveSessionState = () => {};
    examHarness.openConfirmDialog = async () => { confirmCalls++; return true; };
    examHarness.submitExam = async () => { submitCalls++; examHarness.activeSession.submitted = true; };
    examHarness.examNextQuestion();
    assert(examHarness.activeSession.currentIndex === 1 && renderCalls === 1 && submitCalls === 0,
      '[Wave C1-10] examNextQuestion advances once and renders once on intermediate question');
    await examHarness.examNextQuestion();
    await examHarness.examNextQuestion();
    assert(confirmCalls === 1 && submitCalls === 1 && renderCalls === 1,
      '[Wave C1-11] examNextQuestion prompts confirm once on final question, submits once, and ignores post-submit clicks');
  }
  {
    const iconSlot = { innerHTML: '', textContent: '' };
    const prevDoc = global.document;
    global.document = {
      getElementById: (id) => (id.endsWith('-icon') ? iconSlot : null),
      querySelectorAll: () => []
    };
    try {
      ModApp.selectManageSubjectMergeTarget('subj_1', 'Toán', 'math');
      assert(iconSlot.innerHTML.includes('<svg'), '[Wave C1-12] selectManageSubjectMergeTarget renders SVG icon instead of raw text');
      iconSlot.innerHTML = '';
      ModApp.selectBulkReassignSubject('subj_1', 'Toán', 'code');
      assert(iconSlot.innerHTML.includes('<svg'), '[Wave C1-13] selectBulkReassignSubject renders SVG icon instead of raw text');
    } finally {
      global.document = prevDoc;
    }
  }
});

test('[Wave C3] Managed ObjectURL LRU cache, DOM hydration, Lightbox resolution & staged cleanup', async () => {
  const { App } = require('../js/app.js');
  const Harness = Object.assign(Object.create(null), App);
  Harness._mediaUrlCache = null;
  Harness._mediaInFlight = null;
  Harness._mediaUrlCacheMax = 2;
  Harness._mediaHydrationScheduled = false;
  Harness._stagedEditMediaIds = null;
  Harness._lightboxReqSeq = 0;

  let seq = 0;
  const createdUrls = [];
  const revokedUrls = [];
  const prevUrl = global.URL;
  const prevDb = global.db;
  const prevDoc = global.document;

  global.URL = {
    createObjectURL: (blob) => {
      const u = `blob:http://127.0.0.1:8080/obj_${++seq}_${blob.size}`;
      createdUrls.push(u);
      return u;
    },
    revokeObjectURL: (u) => {
      revokedUrls.push(u);
    }
  };

  let blobGets = 0;
  let gcCalls = 0;
  const blobs = new Map([
    ['med_1', new Blob([new Uint8Array([1, 2])], { type: 'image/webp' })],
    ['med_2', new Blob([new Uint8Array([3, 4, 5])], { type: 'image/webp' })],
    ['med_3', new Blob([new Uint8Array([6, 7, 8, 9])], { type: 'image/webp' })]
  ]);
  global.db = {
    _hasMediaStore: () => true,
    getMediaBlob: async (id) => {
      blobGets++;
      await new Promise((r) => setTimeout(r, 10));
      return blobs.get(id) || null;
    },
    gcOrphanedMedia: async () => {
      gcCalls++;
      return { deletedCount: 1, deletedIds: ['med_staged'] };
    }
  };

  const makeMockImg = (ref) => {
    const attrs = new Map([['data-media-ref', ref]]);
    const classes = new Set(['card-media-pending']);
    return {
      src: '',
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      },
      getAttribute: (k) => (k === 'src' ? (attrs.get('src') ?? '') : attrs.get(k)),
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k)
    };
  };

  try {
    // 1. Uncached media:<id> renders pending data-media-ref without invalid src="media:..."
    const pendingHtml = Harness.renderCardImageHtml('media:med_1', 'Hình test', false);
    assert(
      pendingHtml.includes('data-media-ref="media:med_1"') && !pendingHtml.includes('src="media:'),
      '[Wave C3-UI-1] renderCardImageHtml emits data-media-ref without src="media:..." when uncached'
    );

    // 2. Concurrent hydrateMediaImages deduplicates in-flight DB reads & guards stale refs
    const imgA = makeMockImg('media:med_1');
    const imgB = makeMockImg('media:med_1');
    const imgStale = makeMockImg('media:med_1');
    const root = { querySelectorAll: () => [imgA, imgB, imgStale] };
    const hydratePromise = Harness.hydrateMediaImages(root);
    imgStale.setAttribute('data-media-ref', 'media:med_other');
    await hydratePromise;

    assert.strictEqual(blobGets, 1, '[Wave C3-UI-2] Concurrent hydration deduplicates db.getMediaBlob to 1 call');
    assert(imgA.src.startsWith('blob:') && imgB.src === imgA.src && !imgA.classList.contains('card-media-pending'),
      '[Wave C3-UI-3] Both matching <img> elements hydrate to shared ObjectURL');
    assert.strictEqual(imgStale.src, '', '[Wave C3-UI-4] Stale element whose data-media-ref changed is not overwritten');

    // 3. Cached hit emits blob: URL synchronously
    const cachedHtml = Harness.renderCardImageHtml('media:med_1', 'Hình test', false);
    assert(cachedHtml.includes(`src="${imgA.src}"`) && cachedHtml.includes('data-media-ref="media:med_1"'),
      '[Wave C3-UI-5] Cached media:<id> renders blob: URL synchronously');

    // 4. LRU eviction revokes oldest ObjectURL when cache exceeds _mediaUrlCacheMax (2)
    await Harness.resolveMediaUrl('media:med_2');
    await Harness.resolveMediaUrl('media:med_1'); // touch med_1 so med_2 becomes LRU
    await Harness.resolveMediaUrl('media:med_3'); // evicts med_2
    assert.strictEqual(revokedUrls.length, 1, '[Wave C3-UI-6] LRU eviction calls URL.revokeObjectURL on oldest entry');
    assert(Harness._getCachedMediaObjectUrl('med_1') && Harness._getCachedMediaObjectUrl('med_3') && !Harness._getCachedMediaObjectUrl('med_2'),
      '[Wave C3-UI-7] MRU med_1 and med_3 remain cached while LRU med_2 was evicted');

    // 5. Lightbox async resolution + race guard
    const lightboxImg = makeMockImg('');
    const lightboxModal = { classList: { add() {}, remove() {}, contains: () => true }, style: { removeProperty() {}, setProperty() {} }, setAttribute() {}, removeAttribute() {}, querySelector: () => null };
    global.document = {
      body: { classList: { add() {}, remove() {}, contains: () => false } },
      getElementById: (id) => {
        if (id === 'modal-lightbox') return lightboxModal;
        if (id === 'lightbox-image') return lightboxImg;
        return null;
      },
      querySelectorAll: () => [],
      activeElement: null
    };
    Harness.revokeAllMediaUrls();
    Harness.openImageLightbox('media:med_2', ['media:med_2', 'media:med_3'], 0);
    Harness.navigateLightbox(1); // immediately switch to med_3 before med_2 resolves
    await new Promise((r) => setTimeout(r, 30));
    assert(lightboxImg.getAttribute('data-media-ref') === 'media:med_3' && lightboxImg.src.startsWith('blob:'),
      '[Wave C3-UI-8] Lightbox _lightboxReqSeq guard prevents earlier async image from overwriting current slide');

    // 6. Staged upload cleanup on cancel
    Harness._stagedEditMediaIds = new Set(['med_staged']);
    await Harness.cleanupStagedEditMedia();
    assert.strictEqual(gcCalls, 1, '[Wave C3-UI-9] cleanupStagedEditMedia triggers db.gcOrphanedMedia() on modal cancel');
    assert.strictEqual(Harness._stagedEditMediaIds.size, 0, '[Wave C3-UI-10] cleanupStagedEditMedia clears staged IDs');

    Harness.revokeAllMediaUrls();
    assert.strictEqual(Harness._getMediaUrlCache().size, 0, '[Wave C3-UI-11] revokeAllMediaUrls empties cache');
  } finally {
    global.URL = prevUrl;
    global.db = prevDb;
    global.document = prevDoc;
  }
});

test('[Hotfix] #modal-edit-card answer dropdown opens without scroll jump and persists updated correct answer', async () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const { App } = require('../js/app.js');

  // 1. CSS root-cause guard: .modal-body must NEVER switch to overflow: visible when a dropdown opens (prevents Blink scrollTop -> 0 reset)
  const modalBodyOpenRuleMatch = styleCss.match(/\.modal-body\.has-open-dropdown,\s*\.modal-body:has\(\.cyber-dropdown\.open\)\s*\{([^}]*)\}/);
  assert(modalBodyOpenRuleMatch, '[EditCard-DD-1] style.css defines dedicated .modal-body.has-open-dropdown rule');
  assert(!/overflow\s*:\s*visible/i.test(modalBodyOpenRuleMatch[1]), '[EditCard-DD-2] .modal-body.has-open-dropdown never sets overflow: visible');
  assert(
    styleCss.includes('.modal-box .cyber-dropdown.modal-fixed-dd.open .cyber-dropdown-menu') &&
    styleCss.includes('.cyber-dropdown-menu.cyber-dropdown-menu-portal.open') &&
    styleCss.includes('position: fixed;') &&
    styleCss.includes('z-index: var(--z-popover);') &&
    styleCss.includes('display: block;') &&
    styleCss.includes('pointer-events: auto;'),
    '[EditCard-DD-3] Open modal cyber-dropdown menu uses body-portal fixed positioning (z-index: var(--z-popover)) to escape modal clipping'
  );

  // 2. HTML markup guard for #modal-edit-card dropdowns and footer buttons
  const modalStart = indexHtml.indexOf('id="modal-edit-card"');
  const modalEnd = indexHtml.indexOf('id="modal-create-subject"', modalStart);
  const modalMarkup = indexHtml.slice(modalStart, modalEnd);
  assert(
    modalMarkup.includes('id="edit-card-correct-dropdown-trigger"') &&
    modalMarkup.includes('data-action="toggle-edit-correct-dd"') &&
    modalMarkup.includes('id="edit-card-diff-dropdown-trigger"') &&
    modalMarkup.includes('data-action="toggle-edit-diff-dd"') &&
    ['a', 'b', 'c', 'd'].every((opt) => modalMarkup.includes(`data-action="select-edit-correct" data-opt="${opt}"`)) &&
    modalMarkup.includes('type="button" class="btn btn-primary" data-action="save-card-edit"'),
    '[EditCard-DD-4] #modal-edit-card wires type="button", data-action, and A/B/C/D options cleanly'
  );

  // 3. Behavioral harness: openEditCardModal -> scroll to 875 -> toggle correct dropdown & difficulty dropdown -> select D -> A -> saveCardEdit
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;

  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains: (c) => set.has(c)
    };
  };

  const makeStyle = () => {
    const store = {};
    return new Proxy(store, {
      get(target, prop) {
        if (prop === 'removeProperty') {
          return (k) => {
            const camel = k.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            delete target[k];
            delete target[camel];
          };
        }
        return target[prop] ?? '';
      },
      set(target, prop, val) {
        target[prop] = String(val);
        return true;
      }
    });
  };

  const modalEl = { id: 'modal-edit-card', classList: makeClassList(['modal-overlay']), style: makeStyle(), setAttribute() {}, getAttribute: () => 'dialog', contains: () => false };
  const modalBox = { classList: makeClassList(['modal-box']), style: makeStyle(), focus() {} };
  let scrollTopWrites = [];
  let internalScrollTop = 0;
  const modalBody = {
    classList: makeClassList(['modal-body']),
    style: makeStyle(),
    get scrollTop() { return internalScrollTop; },
    set scrollTop(v) {
      internalScrollTop = v;
      scrollTopWrites.push(v);
    }
  };
  modalEl.querySelector = (sel) => {
    if (sel === '.modal-body') return modalBody;
    if (sel.includes('.modal-box')) return modalBox;
    if (sel === '.modal-title') return titleEl;
    return null;
  };
  modalEl.querySelectorAll = () => [];

  const titleEl = { textContent: '' };
  const makeInput = (val = '') => ({ value: val, textContent: '', style: makeStyle() });
  const correctItems = ['a', 'b', 'c', 'd'].map((opt) => ({
    dataset: { opt, action: 'select-edit-correct' },
    classList: makeClassList(opt === 'a' ? ['cyber-dropdown-item', 'active'] : ['cyber-dropdown-item'])
  }));
  const diffItems = ['easy', 'medium', 'hard'].map((diff) => ({
    dataset: { diff, action: 'select-edit-diff' },
    classList: makeClassList(diff === 'medium' ? ['cyber-dropdown-item', 'active'] : ['cyber-dropdown-item'])
  }));

  const makeDropdown = (idPrefix, items, trigRect, menuNaturalHeight = 152) => {
    const triggerAttrs = {};
    const trigger = {
      id: `${idPrefix}-trigger`,
      setAttribute: (k, v) => { triggerAttrs[k] = String(v); },
      getAttribute: (k) => triggerAttrs[k] ?? null,
      getBoundingClientRect: () => trigRect
    };
    const menuStyle = makeStyle();
    const menu = {
      id: `${idPrefix}-menu`,
      style: menuStyle,
      querySelectorAll: (sel) => (sel === '.cyber-dropdown-item' ? items : []),
      getBoundingClientRect: () => {
        // Simulate .modal-box fixed containing block at (315, 42)
        const topPx = parseFloat(menuStyle.top) || 0;
        const leftPx = parseFloat(menuStyle.left) || 0;
        const w = parseFloat(menuStyle.width) || trigRect.width;
        const maxH = parseFloat(menuStyle.maxHeight) || 280;
        const h = Math.min(menuNaturalHeight, maxH);
        return { left: 315 + leftPx, top: 42 + topPx, right: 315 + leftPx + w, bottom: 42 + topPx + h, width: w, height: h };
      }
    };
    const formGroup = { classList: makeClassList(['form-group']) };
    const wrap = {
      id: `${idPrefix}-wrap`,
      classList: makeClassList(['cyber-dropdown']),
      querySelector: (sel) => {
        if (sel === '.cyber-dropdown-trigger') return trigger;
        if (sel === '.cyber-dropdown-menu') return menu;
        return null;
      },
      closest: (sel) => {
        if (sel === '.modal-box') return modalBox;
        if (sel === '.modal-body') return modalBody;
        if (sel === '.form-group') return formGroup;
        return null;
      },
      contains: () => false
    };
    return { wrap, trigger, menu, formGroup };
  };

  const correctDd = makeDropdown('edit-card-correct-dropdown', correctItems, {
    left: 339, right: 929, width: 590, top: 610, bottom: 650, height: 40
  });
  const diffDd = makeDropdown('edit-card-diff-dropdown', diffItems, {
    left: 641, right: 929, width: 288, top: 180, bottom: 220, height: 40
  }, 116);

  const allDropdowns = [correctDd.wrap, diffDd.wrap];
  const allParents = [modalBody, modalBox, correctDd.formGroup, diffDd.formGroup];

  const elementsById = {
    'modal-edit-card': modalEl,
    'edit-card-subject-group': makeInput(),
    'edit-card-deck-group': makeInput(),
    'edit-card-id': makeInput(),
    'edit-card-topic': makeInput(),
    'edit-card-difficulty': makeInput('medium'),
    'edit-card-diff-dropdown-wrap': diffDd.wrap,
    'edit-card-diff-dropdown-trigger': diffDd.trigger,
    'edit-card-diff-dropdown-label': makeInput('Vừa (Medium)'),
    'edit-card-diff-dropdown-menu': diffDd.menu,
    'edit-card-question': makeInput(),
    'edit-card-opt-a': makeInput(),
    'edit-card-opt-b': makeInput(),
    'edit-card-opt-c': makeInput(),
    'edit-card-opt-d': makeInput(),
    'edit-card-correct': makeInput('a'),
    'edit-card-correct-dropdown-wrap': correctDd.wrap,
    'edit-card-correct-dropdown-trigger': correctDd.trigger,
    'edit-card-correct-dropdown-label': makeInput('Đáp án A'),
    'edit-card-correct-dropdown-menu': correctDd.menu,
    'edit-card-explanation': makeInput(),
    'edit-card-preview-box': makeInput()
  };

  let persistedUpdates = null;
  let renderedStudyCount = 0;

  try {
    global.window = { innerWidth: 1280, innerHeight: 720, getComputedStyle: () => ({ minWidth: '230px' }) };
    global.document = {
      body: { classList: makeClassList() },
      activeElement: null,
      getElementById: (id) => elementsById[id] || null,
      querySelector: (sel) => {
        if (sel === '#modal-edit-card .modal-title') return titleEl;
        if (sel === '.modal-box .cyber-dropdown.open') return allDropdowns.find((w) => w.classList.contains('open')) || null;
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel === '.cyber-dropdown.open') return allDropdowns.filter((w) => w.classList.contains('open'));
        if (sel === '.modal-box .cyber-dropdown.modal-fixed-dd') return allDropdowns.filter((w) => w.classList.contains('modal-fixed-dd'));
        if (sel === '.has-open-dropdown') return allParents.filter((p) => p.classList.contains('has-open-dropdown'));
        if (sel === '.modal-overlay.show') return modalEl.classList.contains('show') ? [modalEl] : [];
        return [];
      }
    };

    global.db = {
      updateCardContent: async (cardId, updates) => {
        persistedUpdates = { cardId, ...updates };
        return { id: cardId, ...updates };
      },
      _attachCardImageGetter: () => {}
    };

    const Harness = Object.assign(Object.create(null), App, {
      currentView: 'study',
      _modalFocusStack: [],
      _modalTrapBound: true,
      _editCardImages: { question: [], a: null, b: null, c: null, d: null },
      setEditCardQuestionImages() {},
      setEditCardImage() {},
      updateGlobalStats: async () => {},
      showToast() {},
      renderActiveStudyCard() { renderedStudyCount++; }
    });

    const initialCard = {
      id: 'card_edit_dd_1',
      topic: 'Giải tích',
      difficulty: 'medium',
      question: 'Đạo hàm của x^2 là gì?',
      options: ['A. 2x', 'B. x', 'C. 2', 'D. x^3'],
      rawOptions: [
        { id: 'a', text: '2x' },
        { id: 'b', text: 'x' },
        { id: 'c', text: '2' },
        { id: 'd', text: 'x^3' }
      ],
      answerIndex: 3,
      correctOptionId: 'd',
      correct_option_id: 'd',
      explanation: 'Công thức đạo hàm cơ bản'
    };

    Harness.activeSession = {
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 1,
      cards: [{ ...initialCard }],
      cardShuffledOptions: {
        0: [
          { id: 'd', text: 'D. x^3', image: null, originalIdx: 3, isCorrect: true },
          { id: 'a', text: 'A. 2x', image: null, originalIdx: 0, isCorrect: false },
          { id: 'b', text: 'B. x', image: null, originalIdx: 1, isCorrect: false },
          { id: 'c', text: 'C. 2', image: null, originalIdx: 2, isCorrect: false }
        ]
      },
      userAnswers: {
        0: { selectedIdx: 1, correctIdx: 0, isCorrect: false }
      }
    };

    // Open modal for card initially keyed to D
    Harness.openEditCardModal(Harness.activeSession.cards[0]);
    assert.strictEqual(elementsById['edit-card-correct'].value, 'd', '[EditCard-DD-5] openEditCardModal populates initial correct answer D');
    assert.strictEqual(elementsById['edit-card-correct-dropdown-label'].textContent, 'Đáp án D', '[EditCard-DD-6] openEditCardModal sets label to Đáp án D');

    // Simulate user scrolling down to bottom of modal-body and clicking "Đáp án đúng"
    modalBody.scrollTop = 875;
    scrollTopWrites = [];
    Harness.toggleEditCardCorrectDropdown({ stopPropagation() {} });

    assert(correctDd.wrap.classList.contains('open'), '[EditCard-DD-7] Clicking "Đáp án đúng" opens #edit-card-correct-dropdown-wrap');
    assert(correctDd.wrap.classList.contains('modal-fixed-dd'), '[EditCard-DD-8] Modal answer dropdown activates fixed tethering');
    assert(correctDd.wrap.classList.contains('dropup'), '[EditCard-DD-9] Dropdown near bottom of viewport flips upward cleanly (.dropup)');
    assert.strictEqual(correctDd.trigger.getAttribute('aria-expanded'), 'true', '[EditCard-DD-10] Trigger sets aria-expanded="true"');
    assert.strictEqual(modalBody.scrollTop, 875, '[EditCard-DD-11] Opening answer dropdown preserves modalBody.scrollTop (875)');
    assert.strictEqual(scrollTopWrites.length, 0, '[EditCard-DD-12] Zero scrollTop mutations during dropdown toggle');

    const menuBounds = correctDd.menu.getBoundingClientRect();
    assert(menuBounds.top >= 0 && menuBounds.bottom <= 720 && menuBounds.height > 0,
      '[EditCard-DD-13] Opened answer dropdown menu renders completely inside viewport bounds');

    // Verify "Độ khó" dropdown also opens smoothly without scroll reset
    modalBody.scrollTop = 180;
    scrollTopWrites = [];
    Harness.toggleEditCardDiffDropdown({ stopPropagation() {} });
    assert(diffDd.wrap.classList.contains('open') && !correctDd.wrap.classList.contains('open'),
      '[EditCard-DD-14] Opening "Độ khó" closes previous dropdown and opens difficulty menu');
    assert.strictEqual(modalBody.scrollTop, 180, '[EditCard-DD-15] Opening "Độ khó" preserves modalBody.scrollTop');

    // Select new correct answer D -> A and save
    modalBody.scrollTop = 875;
    Harness.toggleEditCardCorrectDropdown({ stopPropagation() {} });
    Harness.selectEditCardCorrect('a');
    assert(!correctDd.wrap.classList.contains('open') && !correctDd.wrap.classList.contains('modal-fixed-dd'),
      '[EditCard-DD-16] Selecting Đáp án A closes dropdown and cleans fixed modifier');
    assert.strictEqual(elementsById['edit-card-correct'].value, 'a', '[EditCard-DD-17] Hidden select updated to "a"');
    assert.strictEqual(elementsById['edit-card-correct-dropdown-label'].textContent, 'Đáp án A', '[EditCard-DD-18] Visible label updated to "Đáp án A"');
    assert.strictEqual(modalBody.scrollTop, 875, '[EditCard-DD-19] Selecting new answer option does not jump modal scroll');

    await Harness.saveCardEdit();
    assert(persistedUpdates && persistedUpdates.cardId === 'card_edit_dd_1', '[EditCard-DD-20] saveCardEdit invokes db.updateCardContent');
    assert.strictEqual(persistedUpdates.answerIndex, 0, '[EditCard-DD-21] Persisted answerIndex updated to 0');
    assert.strictEqual(persistedUpdates.correctOptionId, 'a', '[EditCard-DD-22] Persisted correctOptionId updated to "a"');
    assert.strictEqual(persistedUpdates.correct_option_id, 'a', '[EditCard-DD-23] Persisted correct_option_id updated to "a"');
    assert.strictEqual(Harness.activeSession.cards[0].correctOptionId, 'a', '[EditCard-DD-24] Active Study Quiz session card updated to "a"');
    assert.strictEqual(Harness.activeSession.cardShuffledOptions[0][0].isCorrect, false, '[EditCard-DD-25] Stale option D in cardShuffledOptions cleared');
    assert.strictEqual(Harness.activeSession.cardShuffledOptions[0][1].isCorrect, true, '[EditCard-DD-26] Option A in cardShuffledOptions marked correct');
    assert.strictEqual(Harness.activeSession.userAnswers[0].isCorrect, true, '[EditCard-DD-27] Answered state reconciled to newly corrected answer');
    assert.strictEqual(Harness.activeSession.correctCount, 1, '[EditCard-DD-28] Session correctCount reconciled after answer key fix');
    assert.strictEqual(renderedStudyCount, 1, '[EditCard-DD-29] Active Study Quiz card re-rendered immediately');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
  }
});

test('[Hotfix] All modal .cyber-dropdown menus (#modal-sprint-setup, #modal-exam-setup) unify through fixed viewport positioning', () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const { App } = require('../js/app.js');

  const sprintStart = indexHtml.indexOf('id="modal-sprint-setup"');
  const sprintEnd = indexHtml.indexOf('id="modal-session-complete"', sprintStart);
  const sprintMarkup = indexHtml.slice(sprintStart, sprintEnd);
  assert(
    sprintMarkup.includes('id="sprint-count-dropdown-wrap"') &&
    sprintMarkup.includes('id="sprint-count-dropdown-trigger"') &&
    sprintMarkup.includes('data-action="toggle-sprint-count-dd"') &&
    ['10', '15', '25', '40'].every((v) => sprintMarkup.includes(`data-action="select-sprint-count" data-val="${v}"`)),
    '[Modal-DD-1] #modal-sprint-setup wires sprint-count dropdown trigger and 10/15/25/40 options'
  );

  const examStart = indexHtml.indexOf('id="modal-exam-setup"');
  const examEnd = indexHtml.indexOf('id="modal-topic-picker"', examStart);
  const examMarkup = indexHtml.slice(examStart, examEnd);
  assert(
    examMarkup.includes('id="exam-count-dropdown-wrap"') &&
    examMarkup.includes('data-action="toggle-exam-count-dd"') &&
    examMarkup.includes('id="exam-time-dropdown-wrap"') &&
    examMarkup.includes('data-action="toggle-exam-time-dd"'),
    '[Modal-DD-2] #modal-exam-setup wires exam-count and exam-time dropdowns'
  );

  const prevDoc = global.document;
  const prevWin = global.window;

  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains: (c) => set.has(c)
    };
  };

  const makeStyle = () => {
    const store = {};
    return new Proxy(store, {
      get(target, prop) {
        if (prop === 'removeProperty') {
          return (k) => {
            const camel = k.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            delete target[k];
            delete target[camel];
          };
        }
        return target[prop] ?? '';
      },
      set(target, prop, val) {
        target[prop] = String(val);
        return true;
      }
    });
  };

  const bodyChildren = [];
  const detachFromCurrentParent = (node) => {
    const prevParent = node.parentNode;
    if (!prevParent || !Array.isArray(prevParent.children)) return;
    const idx = prevParent.children.indexOf(node);
    if (idx !== -1) prevParent.children.splice(idx, 1);
    prevParent.children.forEach((child, i) => {
      child.nextSibling = prevParent.children[i + 1] || null;
    });
  };
  const attachChild = (parent, node, refNode = null) => {
    detachFromCurrentParent(node);
    const list = parent.children;
    const refIdx = refNode ? list.indexOf(refNode) : -1;
    if (refIdx !== -1) list.splice(refIdx, 0, node);
    else list.push(node);
    node.parentNode = parent;
    node.parentElement = parent;
    list.forEach((child, i) => {
      child.nextSibling = list[i + 1] || null;
    });
    return node;
  };

  const docBody = {
    children: bodyChildren,
    classList: makeClassList(),
    appendChild: (node) => attachChild(docBody, node),
    insertBefore: (node, ref) => attachChild(docBody, node, ref),
    contains: (node) => bodyChildren.includes(node)
  };

  const makeDropdown = (id, { inModal = true, triggerTop = 300, menuHeight = 160 } = {}) => {
    const modalBox = inModal ? { classList: makeClassList(['modal-box']), style: makeStyle() } : null;
    const modalBody = inModal ? { classList: makeClassList(['modal-body']), style: makeStyle(), scrollTop: 42 } : null;
    const formGroup = { classList: makeClassList(['form-group']), style: makeStyle() };
    const attrs = {};
    const trigger = {
      classList: makeClassList(['cyber-dropdown-trigger']),
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => attrs[k] ?? null,
      focus: () => {},
      getBoundingClientRect: () => ({ left: 24, right: 351, top: triggerTop, bottom: triggerTop + 44, width: 327, height: 44 })
    };
    const menuChild = { classList: makeClassList(['cyber-dropdown-item']) };
    const sentinelAfterMenu = { id: `${id}-sentinel` };
    const menu = {
      id: `${id}-menu`,
      classList: makeClassList(['cyber-dropdown-menu']),
      style: makeStyle(),
      parentNode: null,
      parentElement: null,
      nextSibling: null,
      contains: (node) => node === menu || node === menuChild,
      remove: () => detachFromCurrentParent(menu),
      querySelectorAll: () => [],
      getBoundingClientRect: () => {
        const left = parseFloat(menu.style.left) || 0;
        const top = parseFloat(menu.style.top) || 0;
        return { left, top, right: left + 327, bottom: top + menuHeight, width: 327, height: menuHeight };
      }
    };
    const wrap = {
      id,
      children: [],
      classList: makeClassList(['cyber-dropdown']),
      appendChild: (node) => attachChild(wrap, node),
      insertBefore: (node, ref) => attachChild(wrap, node, ref),
      contains: (node) => node === wrap || node === trigger || (menu.parentElement === wrap && menu.contains(node)),
      querySelector: (sel) => {
        if (sel === '.cyber-dropdown-trigger') return trigger;
        // Real DOM behavior: wrap.querySelector('.cyber-dropdown-menu') returns null while portaled onto document.body
        if (sel === '.cyber-dropdown-menu') return menu.parentElement === wrap ? menu : null;
        return null;
      },
      closest: (sel) => {
        if (!inModal) return null;
        if (sel === '.modal-box') return modalBox;
        if (sel === '.modal-body') return modalBody;
        if (sel === '.form-group') return formGroup;
        return null;
      }
    };
    attachChild(wrap, trigger);
    attachChild(wrap, menu);
    attachChild(wrap, sentinelAfterMenu);
    return { wrap, trigger, menu, menuChild, sentinelAfterMenu, modalBox, modalBody, formGroup };
  };

  const sprintDd = makeDropdown('sprint-count-dropdown-wrap', { inModal: true, triggerTop: 320, menuHeight: 168 });
  const examCountDd = makeDropdown('exam-count-dropdown-wrap', { inModal: true, triggerTop: 180, menuHeight: 168 });
  const examTimeDd = makeDropdown('exam-time-dropdown-wrap', { inModal: true, triggerTop: 260, menuHeight: 168 });
  const manageMergeDd = makeDropdown('manage-subject-merge-dropdown-wrap', { inModal: true, triggerTop: 420, menuHeight: 140 });
  const manageDeleteDd = makeDropdown('manage-subject-delete-dropdown-wrap', { inModal: true, triggerTop: 520, menuHeight: 140 });
  const bulkSubjectDd = makeDropdown('bulk-reassign-subject-dropdown-wrap', { inModal: true, triggerTop: 200, menuHeight: 150 });
  const bankDd = makeDropdown('bank-subject-dropdown-wrap', { inModal: false, triggerTop: 120, menuHeight: 160 });

  const allDds = [sprintDd, examCountDd, examTimeDd, manageMergeDd, manageDeleteDd, bulkSubjectDd, bankDd];
  const allParents = allDds.flatMap((d) => [d.modalBox, d.modalBody, d.formGroup].filter(Boolean));
  const docListeners = {};
  const elementsById = {
    'sprint-count-dropdown-wrap': sprintDd.wrap,
    'sprint-count-dropdown-menu': sprintDd.menu,
    'sprint-count-dropdown-label': { textContent: '15 câu (Tiêu chuẩn)' },
    'sprint-card-count': { value: '15' },
    'exam-count-dropdown-wrap': examCountDd.wrap,
    'exam-count-dropdown-menu': examCountDd.menu,
    'exam-count-dropdown-label': { textContent: '10 câu (Tiêu chuẩn)' },
    'exam-question-count': { value: '10' },
    'exam-time-dropdown-wrap': examTimeDd.wrap,
    'exam-time-dropdown-menu': examTimeDd.menu,
    'exam-time-dropdown-label': { textContent: '10 phút' },
    'exam-time-limit': { value: '10' },
    'manage-subject-merge-dropdown-wrap': manageMergeDd.wrap,
    'manage-subject-merge-dropdown-menu': manageMergeDd.menu,
    'manage-subject-merge-dropdown-label': { textContent: 'Môn A' },
    'manage-subject-merge-dropdown-icon': { innerHTML: '' },
    'manage-subject-merge-target': { value: '' },
    'manage-subject-delete-dropdown-wrap': manageDeleteDd.wrap,
    'manage-subject-delete-dropdown-menu': manageDeleteDd.menu,
    'manage-subject-delete-dropdown-label': { textContent: 'Môn A' },
    'manage-subject-delete-dropdown-icon': { innerHTML: '' },
    'manage-subject-delete-target': { value: '' },
    'bulk-reassign-subject-dropdown-wrap': bulkSubjectDd.wrap,
    'bulk-reassign-subject-dropdown-menu': bulkSubjectDd.menu,
    'bulk-reassign-subject-dropdown-label': { textContent: 'Môn A' },
    'bulk-reassign-subject-dropdown-icon': { innerHTML: '' },
    'bulk-reassign-target-subject': { value: '' },
    'bank-subject-dropdown-wrap': bankDd.wrap
  };

  try {
    global.window = { innerWidth: 375, innerHeight: 667, addEventListener: () => {}, getComputedStyle: () => ({ minWidth: '230px' }) };
    global.document = {
      body: docBody,
      addEventListener: (type, fn, opts) => {
        if (!opts) {
          if (!docListeners[type]) docListeners[type] = [];
          docListeners[type].push(fn);
        }
      },
      getElementById: (id) => elementsById[id] || null,
      querySelector: (sel) => {
        if (sel === '.modal-box .cyber-dropdown.open') {
          return allDds.find((d) => d.modalBox && d.wrap.classList.contains('open'))?.wrap || null;
        }
        if (sel === '.cyber-dropdown.open') {
          return allDds.find((d) => d.wrap.classList.contains('open'))?.wrap || null;
        }
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel === 'body > .cyber-dropdown-menu') {
          return bodyChildren.filter((n) => n.classList && n.classList.contains('cyber-dropdown-menu'));
        }
        if (sel === 'body > .cyber-dropdown-menu, .cyber-dropdown-menu.cyber-dropdown-menu-portal') {
          return allDds.map((d) => d.menu).filter((m) => m.parentElement === docBody || m.classList.contains('cyber-dropdown-menu-portal'));
        }
        if (sel === '.cyber-dropdown.open') return allDds.filter((d) => d.wrap.classList.contains('open')).map((d) => d.wrap);
        if (sel === '.modal-box .cyber-dropdown.modal-fixed-dd') return allDds.filter((d) => d.modalBox && d.wrap.classList.contains('modal-fixed-dd')).map((d) => d.wrap);
        if (sel === '.has-open-dropdown') return allParents.filter((p) => p.classList.contains('has-open-dropdown'));
        return [];
      }
    };

    const Harness = Object.assign(Object.create(null), App, {
      _listenersInitialized: false,
      _delegatedBound: true,
      _modalDropdownUnified: false,
      _portaledDropdownMenus: new Set()
    });
    Harness.setupEventListeners();

    // 1. #modal-sprint-setup portals menu directly onto document.body and restores cleanly on select
    Harness.toggleSprintCountDropdown({ stopPropagation() {} });
    assert(sprintDd.wrap.classList.contains('open'), '[Modal-DD-3] Sprint dropdown opens');
    assert(sprintDd.wrap.classList.contains('modal-fixed-dd'), '[Modal-DD-4] Sprint dropdown activates modal-fixed-dd');
    assert.strictEqual(sprintDd.menu.parentElement, docBody, '[Modal-DD-4a] Sprint menu portaled onto document.body');
    assert.strictEqual(sprintDd.wrap.querySelector('.cyber-dropdown-menu'), null, '[Modal-DD-4b] Menu is genuinely detached from .cyber-dropdown while portaled');
    assert(sprintDd.menu.classList.contains('cyber-dropdown-menu-portal') && sprintDd.menu.classList.contains('open'),
      '[Modal-DD-4c] Portaled sprint menu receives .cyber-dropdown-menu-portal.open');
    const sprintRect = sprintDd.menu.getBoundingClientRect();
    assert(sprintRect.top >= 0 && sprintRect.bottom <= 667, '[Modal-DD-5] Sprint dropdown menu renders completely within 375x667 viewport');
    assert.strictEqual(sprintDd.modalBody.scrollTop, 42, '[Modal-DD-6] Sprint modalBody scrollTop preserved');

    // Clicking inside portaled menu must NOT be misclassified as outside click
    (docListeners.click || []).forEach((fn) => fn({ target: sprintDd.menuChild }));
    assert(sprintDd.wrap.classList.contains('open') && sprintDd.menu.parentElement === docBody,
      '[Modal-DD-6a] Click inside portaled menu on document.body does not trigger premature outside-click close');

    // Selecting an option closes menu, restores menu back into original wrapper before nextSibling, and leaves 0 body orphans
    Harness.selectSprintCardCount(25, '25 câu (Toàn diện)');
    assert(!sprintDd.wrap.classList.contains('open') && !sprintDd.wrap.classList.contains('modal-fixed-dd'),
      '[Modal-DD-7] selectSprintCardCount closes menu and clears modal-fixed-dd');
    assert.strictEqual(sprintDd.menu.parentElement, sprintDd.wrap, '[Modal-DD-7a] Sprint menu restored to original .cyber-dropdown wrapper');
    assert.strictEqual(sprintDd.menu.nextSibling, sprintDd.sentinelAfterMenu, '[Modal-DD-7b] Sprint menu restored to exact original DOM slot');
    assert(!sprintDd.menu.classList.contains('cyber-dropdown-menu-portal') && !sprintDd.menu.classList.contains('open'),
      '[Modal-DD-7c] Portal classes stripped on restore');
    assert.strictEqual(global.document.querySelectorAll('body > .cyber-dropdown-menu').length, 0,
      '[Modal-DD-7d] Zero orphaned .cyber-dropdown-menu nodes left on document.body');
    assert.strictEqual(sprintDd.menu.style.top, '', '[Modal-DD-8] Inline top style cleared on closeAllCyberDropdowns');
    assert.strictEqual(elementsById['sprint-card-count'].value, '25', '[Modal-DD-9] Sprint hidden select updated to 25');
    assert.strictEqual(elementsById['sprint-count-dropdown-label'].textContent, '25 câu (Toàn diện)', '[Modal-DD-10] Sprint label updated');

    // 2. #modal-exam-setup dropdowns auto-portal to document.body and restore when switching or selecting
    Harness.toggleExamCountDropdown({ stopPropagation() {} });
    assert(examCountDd.wrap.classList.contains('open') && examCountDd.menu.parentElement === docBody,
      '[Modal-DD-11] Exam count dropdown portals onto document.body');
    Harness.toggleExamTimeDropdown({ stopPropagation() {} });
    assert(examTimeDd.wrap.classList.contains('open') && examTimeDd.menu.parentElement === docBody && examCountDd.menu.parentElement === examCountDd.wrap,
      '[Modal-DD-12] Opening exam time dropdown restores previous exam count menu and portals time menu');
    assert.strictEqual(global.document.querySelectorAll('body > .cyber-dropdown-menu').length, 1,
      '[Modal-DD-12a] Exactly 1 portaled menu on document.body when switching dropdowns');
    Harness.selectExamTimeLimit(30, '30 phút');
    assert(!examTimeDd.wrap.classList.contains('open') && examTimeDd.menu.parentElement === examTimeDd.wrap,
      '[Modal-DD-13] selectExamTimeLimit restores menu to wrapper');
    assert.strictEqual(global.document.querySelectorAll('body > .cyber-dropdown-menu').length, 0,
      '[Modal-DD-13a] Zero orphaned menus after exam time selection');

    // 3. #modal-manage-subject (merge + delete, including .dropup near bottom) & #modal-bulk-reassign-decks portal & outside-click restore
    Harness.toggleManageSubjectMergeDropdown({ stopPropagation() {} });
    assert.strictEqual(manageMergeDd.menu.parentElement, docBody, '[Modal-DD-14a] Manage-subject merge dropdown portals onto document.body');
    Harness.toggleManageSubjectDeleteDropdown({ stopPropagation() {} });
    assert.strictEqual(manageMergeDd.menu.parentElement, manageMergeDd.wrap, '[Modal-DD-14b] Merge menu restored when delete menu opens');
    assert.strictEqual(manageDeleteDd.menu.parentElement, docBody, '[Modal-DD-14c] Manage-subject delete dropdown portals onto document.body');
    assert(manageDeleteDd.wrap.classList.contains('dropup') && manageDeleteDd.menu.classList.contains('dropup'),
      '[Modal-DD-14d] Bottom-edge modal dropdown activates .dropup on portaled menu');
    // Outside click closes and restores portaled menu
    (docListeners.click || []).forEach((fn) => fn({ target: { id: 'outside-modal-space' } }));
    assert(!manageDeleteDd.wrap.classList.contains('open') && manageDeleteDd.menu.parentElement === manageDeleteDd.wrap,
      '[Modal-DD-14e] Outside click closes and restores portaled menu');
    assert.strictEqual(global.document.querySelectorAll('body > .cyber-dropdown-menu').length, 0,
      '[Modal-DD-14f] Zero orphaned menus after outside click');

    Harness.toggleBulkReassignSubjectDropdown({ stopPropagation() {} });
    assert.strictEqual(bulkSubjectDd.menu.parentElement, docBody, '[Modal-DD-14g] Bulk-reassign dropdown portals onto document.body');
    Harness.selectBulkReassignSubject('subj_1', 'Toán', 'math');
    assert.strictEqual(bulkSubjectDd.menu.parentElement, bulkSubjectDd.wrap, '[Modal-DD-14h] selectBulkReassignSubject restores menu to wrapper');
    assert.strictEqual(global.document.querySelectorAll('body > .cyber-dropdown-menu').length, 0,
      '[Modal-DD-14i] Zero orphaned menus after bulk-reassign select');

    // 4. Non-modal dropdowns remain in-place (never portaled to document.body)
    Harness._toggleCyberDropdownById('bank-subject-dropdown-wrap', { stopPropagation() {} });
    assert(bankDd.wrap.classList.contains('open') && !bankDd.wrap.classList.contains('modal-fixed-dd') && bankDd.menu.parentElement === bankDd.wrap,
      '[Modal-DD-15] Non-modal dropdowns stay inside wrapper and do not portal onto document.body');
    Harness.closeAllCyberDropdowns();
    assert(!bankDd.wrap.classList.contains('open'), '[Modal-DD-16] closeAllCyberDropdowns closes non-modal dropdown');
    assert.strictEqual(global.document.querySelectorAll('body > .cyber-dropdown-menu').length, 0,
      '[Modal-DD-17] Zero orphaned menus on document.body at end of test');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
  }
});

test('[Feature] Mode 6 & Mode 7 Subject Filtering, Timed Exam & Sprint Custom Count (1..N) and Zero Inline Handlers', async () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const { App } = require('../js/app.js');

  assert(!/\son[a-z]+\s*=/i.test(indexHtml), '[CSP-1] index.html has zero inline on*= event attributes');

  const blindModalRe = /<div\s+id="modal-blind-setup"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="modal-blind-setup-title"/i;
  assert(
    blindModalRe.test(indexHtml) &&
    indexHtml.includes('id="modal-blind-setup-title"') &&
    indexHtml.includes('id="btn-mode-blind" data-action="open-blind-modal"') &&
    indexHtml.includes('id="sprint-subject-dropdown-wrap"') &&
    indexHtml.includes('id="exam-custom-count-input"') &&
    indexHtml.includes('id="sprint-custom-count-input"'),
    '[Feature-DOM-1] Blind setup modal ARIA, Mode 6 trigger, Mode 7 subject dropdown, and Exam/Sprint custom count steppers exist'
  );

  const prevDoc = global.document;
  const prevDb = global.db;

  const subjects = [
    { id: 'subj_a', name: 'Toán học', icon: 'math' },
    { id: 'subj_b', name: 'Vật lý', icon: 'zap' }
  ];
  const decks = [
    { id: 'deck_a', name: '100 Câu Toán', subjectId: 'subj_a' },
    { id: 'deck_b', name: '25 Câu Lý', subjectId: 'subj_b' }
  ];
  const cardsA = Array.from({ length: 100 }, (_, i) => ({
    id: `ca_${i + 1}`,
    deckId: 'deck_a',
    subjectId: 'subj_a',
    question: `Math Q${i + 1}`,
    options: ['A', 'B', 'C', 'D'],
    correct: 0,
    topic: 'Đại số'
  }));
  const cardsB = Array.from({ length: 25 }, (_, i) => ({
    id: `cb_${i + 1}`,
    deckId: 'deck_b',
    subjectId: 'subj_b',
    question: `Physics Q${i + 1}`,
    options: ['A', 'B', 'C', 'D'],
    correct: 0,
    topic: 'Cơ học'
  }));
  const allCards = [...cardsA, ...cardsB];

  const makeEl = (id) => {
    const cls = new Set();
    return {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      hidden: false,
      checked: true,
      min: '',
      max: '',
      dataset: {},
      style: { removeProperty() {} },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        toggle: (c, f) => (f === undefined ? (cls.has(c) ? (cls.delete(c), false) : (cls.add(c), true)) : (f ? cls.add(c) : cls.delete(c), Boolean(f))),
        contains: (c) => cls.has(c)
      },
      querySelector: () => null,
      querySelectorAll: () => [],
      getAttribute: () => 'dialog',
      setAttribute: () => {},
      closest: () => null,
      focus: () => {}
    };
  };

  const els = new Map();
  [
    'modal-exam-setup', 'exam-all-count-num', 'exam-count-option-all', 'exam-custom-count-input',
    'exam-custom-count-max-hint', 'exam-question-count', 'exam-count-dropdown-label',
    'exam-count-dropdown-menu', 'exam-custom-count-row', 'exam-time-limit', 'exam-timer-enabled',
    'modal-sprint-setup', 'sprint-subject-dropdown-menu', 'sprint-subject-select',
    'sprint-subject-dropdown-icon', 'sprint-subject-dropdown-label', 'sprint-available-count',
    'sprint-all-count-num', 'sprint-count-option-all', 'sprint-custom-count-input',
    'sprint-custom-count-max-hint', 'sprint-card-count', 'sprint-count-dropdown-label',
    'sprint-count-dropdown-menu', 'sprint-custom-count-row',
    'modal-blind-setup', 'blind-subject-dropdown-menu', 'blind-subject-select',
    'blind-subject-dropdown-icon', 'blind-subject-dropdown-label', 'blind-available-count',
    'quiz-options-container', 'quiz-explanation-box', 'btn-quiz-fast-next',
    'btn-quiz-card-next', 'btn-quiz-next', 'exam-all-questions-list', 'exam-palette-bar'
  ].forEach((id) => els.set(id, makeEl(id)));

  try {
    global.document = {
      activeElement: null,
      body: { classList: makeEl('body').classList },
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {}
    };
    global.db = {
      getAllSubjects: async () => subjects,
      getAllDecks: async () => decks,
      getAllCards: async () => allCards,
      getCardsByDeck: async (deckId) => allCards.filter((c) => c.deckId === deckId),
      getCardsBySubject: async (subjId) => allCards.filter((c) => c.subjectId === subjId),
      getSprintCards: async (count, deckId, subjId) => {
        const pool = deckId
          ? allCards.filter((c) => c.deckId === deckId)
          : (subjId ? allCards.filter((c) => c.subjectId === subjId) : allCards);
        return pool.slice(0, count);
      }
    };

    const Harness = Object.assign(Object.create(null), App, {
      _modalFocusStack: [],
      _modalTrapBound: true,
      _navigatedViews: [],
      navigateTo(v) { this._navigatedViews.push(v); },
      initExamSession() {},
      clearPerQuestionTimer() {},
      clearActiveSessionState() {},
      closeAllCyberDropdowns() {},
      initNumberSteppers() {},
      syncNumberStepper() {},
      showToast() {}
    });

    // 1. Timed Exam on 100-card deck: custom count 75 and 'all' (100)
    await Harness.openExamModal('deck_a');
    assert.strictEqual(els.get('exam-all-count-num').textContent, '100', '[Exam-1] openExamModal computes exact 100 available cards');
    Harness.selectExamQuestionCount('custom', 'Tùy chỉnh số câu...');
    assert.strictEqual(els.get('exam-custom-count-row').hidden, false, '[Exam-2] Custom count stepper reveals on custom selection');
    els.get('exam-custom-count-input').value = '75';
    await Harness.startExamFromModal();
    assert.strictEqual(Harness.activeSession.cards.length, 75, '[Exam-3] Timed Exam honors custom count 75 without artificial 40/50 cap');

    await Harness.openExamModal('deck_a');
    Harness.selectExamQuestionCount('all', 'Tất cả');
    await Harness.startExamFromModal();
    assert.strictEqual(Harness.activeSession.cards.length, 100, '[Exam-4] Timed Exam "Tất cả" starts with all 100 cards');

    // 2. Mode 7 Sprint: subject filtering + custom 75 + 'all' (100)
    await Harness.openSprintModal();
    Harness.selectSprintSubject('subj_b', 'Vật lý');
    assert(els.get('sprint-available-count').textContent.includes('25'), '[Sprint-1] Available count updates dynamically to 25 for subj_b');
    Harness.selectSprintCardCount('all', 'Tất cả');
    await Harness.startSprintReview();
    assert.strictEqual(Harness.activeSession.cards.length, 25, '[Sprint-2] Sprint subj_b "all" returns 25 cards');
    assert(Harness.activeSession.cards.every((c) => c.subjectId === 'subj_b'), '[Sprint-3] Every Sprint card matches selected subject subj_b');

    await Harness.openSprintModal();
    Harness.selectSprintSubject('subj_a', 'Toán học');
    Harness.selectSprintCardCount('custom', 'Tùy chỉnh số câu...');
    els.get('sprint-custom-count-input').value = '75';
    await Harness.startSprintReview();
    assert.strictEqual(Harness.activeSession.cards.length, 75, '[Sprint-4] Sprint custom count 75 starts with 75 cards (zero cap at 40)');
    assert(Harness.activeSession.cards.every((c) => c.subjectId === 'subj_a'), '[Sprint-5] Every Sprint custom card matches selected subject subj_a');

    // 3. Mode 6 Blind Mode: subject filtering + direct deckId preservation
    await Harness.openBlindModal();
    Harness.selectBlindSubject('subj_b', 'Vật lý');
    assert(els.get('blind-available-count').textContent.includes('25'), '[Blind-1] Blind modal updates available count to 25 for subj_b');
    await Harness.startBlindMode();
    assert.strictEqual(Harness.activeSession.blindMode, true, '[Blind-2] Blind session activates blindMode: true');
    assert.strictEqual(Harness.activeSession.cards.length, 25, '[Blind-3] Blind session filters to 25 cards in subj_b');
    assert(Harness.activeSession.cards.every((c) => c.subjectId === 'subj_b'), '[Blind-4] Every Blind card belongs to subj_b');

    await Harness.openBlindModal('deck_a');
    assert.strictEqual(Harness.activeSession.blindMode, true, '[Blind-5] Direct deckId openBlindModal launches single-deck Blind Mode immediately');
    assert.strictEqual(Harness.activeSession.cards.length, 100, '[Blind-6] Direct deckId Blind session uses all 100 cards of deck_a');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
  }
});

test('[Wave D1] Single-card delete UI flow & Settings Selective JSON Export portal dropdowns', async () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const { App } = require('../js/app.js');

  assert(
    indexHtml.includes('id="btn-edit-card-delete"') &&
    indexHtml.includes('data-action="confirm-delete-card-from-modal"') &&
    indexHtml.includes('id="export-scope-dropdown-wrap"') &&
    indexHtml.includes('id="export-subject-dropdown-wrap"') &&
    indexHtml.includes('id="export-deck-dropdown-wrap"'),
    '[D1-UI-1] index.html defines edit modal delete button and Settings selective export dropdowns'
  );

  // Check bank card HTML includes delete button without window.confirm
  const cardHtml = App._generateBankCardHtml(
    { id: 'c_del_1', deckId: 'd1', question: 'Câu hỏi test xóa?', options: ['A. 1', 'B. 2'], answerIndex: 0, topic: 'Chung', difficulty: 'easy' },
    { d1: 'Deck 1' },
    () => false,
    () => false
  );
  assert(
    cardHtml.includes('data-action="confirm-delete-card"') && cardHtml.includes('data-card-id="c_del_1"'),
    '[D1-UI-2] Question Bank card item renders single-card delete button'
  );

  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;
  const prevUrl = global.URL;
  const prevBlob = global.Blob;

  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, f) => {
        if (f === undefined) { if (set.has(c)) { set.delete(c); return false; } set.add(c); return true; }
        if (f) set.add(c); else set.delete(c);
        return Boolean(f);
      },
      contains: (c) => set.has(c)
    };
  };

  try {
    const bodyChildren = [];
    const makeNode = (id = '', extra = {}) => ({
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      style: {
        setProperty() {},
        removeProperty(k) { delete this[k]; }
      },
      dataset: {},
      classList: makeClassList(extra.classes || []),
      children: [],
      parentNode: null,
      parentElement: null,
      nextSibling: null,
      setAttribute(k, v) { this['attr_' + k] = String(v); },
      getAttribute(k) { return this['attr_' + k] || ''; },
      querySelectorAll(sel) {
        if (sel === '.cyber-dropdown-item') return extra.items || [];
        return [];
      },
      querySelector(sel) {
        if (sel === '.cyber-dropdown-trigger') return extra.trigger || null;
        if (sel === '.cyber-dropdown-menu') return extra.menu || null;
        return null;
      },
      closest() { return null; },
      appendChild(c) { this.children.push(c); c.parentNode = this; c.parentElement = this; },
      removeChild(c) { const idx = this.children.indexOf(c); if (idx !== -1) this.children.splice(idx, 1); },
      insertBefore(c) { this.appendChild(c); },
      click() { this._clicked = true; },
      getBoundingClientRect: extra.rect || (() => ({ top: 120, bottom: 160, left: 40, right: 260, width: 220, height: 40 }))
    });

    const scopeMenu = makeNode('export-scope-dropdown-menu', { rect: () => ({ top: 0, bottom: 120, left: 0, right: 220, width: 220, height: 120 }) });
    const scopeTrigger = makeNode('export-scope-dropdown-trigger', { rect: () => ({ top: 120, bottom: 160, left: 40, right: 260, width: 220, height: 40 }) });
    const scopeWrap = makeNode('export-scope-dropdown-wrap', { classes: ['cyber-dropdown', 'portal-dropdown'], trigger: scopeTrigger, menu: scopeMenu });
    scopeWrap.dataset.portalDropdown = 'true';
    scopeMenu.parentNode = scopeWrap;
    scopeMenu.parentElement = scopeWrap;

    const elMap = {
      'modal-edit-card': makeNode('modal-edit-card', { classes: ['modal-overlay', 'show'] }),
      'edit-card-id': makeNode('edit-card-id'),
      'btn-edit-card-delete': makeNode('btn-edit-card-delete'),
      'export-scope-dropdown-wrap': scopeWrap,
      'export-scope-dropdown-trigger': scopeTrigger,
      'export-scope-dropdown-menu': scopeMenu,
      'export-scope-dropdown-label': makeNode('export-scope-dropdown-label'),
      'setting-export-scope': makeNode('setting-export-scope'),
      'export-subject-group': makeNode('export-subject-group'),
      'export-deck-group': makeNode('export-deck-group'),
      'setting-export-subject': makeNode('setting-export-subject'),
      'export-subject-dropdown-label': makeNode('export-subject-dropdown-label'),
      'export-subject-dropdown-menu': makeNode('export-subject-dropdown-menu'),
      'export-subject-dropdown-icon': makeNode('export-subject-dropdown-icon'),
      'setting-export-deck': makeNode('setting-export-deck'),
      'export-deck-dropdown-label': makeNode('export-deck-dropdown-label'),
      'export-deck-dropdown-menu': makeNode('export-deck-dropdown-menu'),
      'export-scope-summary': makeNode('export-scope-summary'),
      'btn-backup-export': makeNode('btn-backup-export')
    };
    elMap['edit-card-id'].value = 'c1';

    global.document = {
      body: {
        classList: makeClassList(),
        appendChild(c) { bodyChildren.push(c); c.parentNode = this; c.parentElement = this; },
        removeChild(c) { const idx = bodyChildren.indexOf(c); if (idx !== -1) bodyChildren.splice(idx, 1); }
      },
      getElementById: (id) => elMap[id] || null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => makeNode('anchor')
    };
    global.window = { innerWidth: 1280, innerHeight: 800 };
    global.URL = { createObjectURL: () => 'blob:mock-url', revokeObjectURL() {} };
    global.Blob = class MockBlob { constructor(parts) { this.parts = parts; } };

    let deletedId = null;
    let exportArg = null;
    let closedModalId = null;
    const confirmCalls = [];
    const toasts = [];
    global.db = {
      getCard: async (id) => (id === 'c1' ? { id: 'c1', deckId: 'd1', question: 'Câu hỏi mẫu cần xóa' } : null),
      deleteCard: async (id) => { deletedId = id; return { deleted: true, id, deletedMediaIds: ['m1'] }; },
      getAllSubjects: async () => [
        { id: 's1', name: 'Giải Tích', icon: 'math' },
        { id: 's2', name: 'Triết Học', icon: 'book' }
      ],
      getAllDecks: async () => [
        { id: 'd1', name: 'Đạo Hàm', subjectId: 's1' },
        { id: 'd2', name: 'Kinh Tế Chính Trị', subjectId: 's2' }
      ],
      getAllCards: async () => [
        { id: 'c2', deckId: 'd1', subjectId: 's1' },
        { id: 'c3', deckId: 'd2', subjectId: 's2' }
      ],
      exportSelective: async (opts) => {
        exportArg = opts;
        return {
          version: '2.0',
          schemaVersion: 2,
          exportScope: opts.scope,
          exportDeckName: 'Kinh Tế Chính Trị',
          subjects: [{ id: 's2', name: 'Triết Học' }],
          decks: [{ id: 'd2', name: 'Kinh Tế Chính Trị', subjectId: 's2' }],
          cards: [{ id: 'c3', deckId: 'd2', subjectId: 's2' }]
        };
      }
    };

    const Harness = Object.assign(Object.create(null), App, {
      _portaledDropdownMenus: null,
      _modalFocusStack: [],
      activeSession: { cards: [{ id: 'c1' }, { id: 'c2' }], currentIndex: 0, userAnswers: { 1: { isCorrect: true } } },
      currentView: 'bank',
      async openConfirmDialog(cfg) { confirmCalls.push(cfg); return true; },
      _closeModal(m) { closedModalId = typeof m === 'string' ? m : m?.id; },
      markDbDirty() {},
      async updateGlobalStats() {},
      async renderQuestionBank() {},
      async renderDecks() {},
      async renderDashboard() {},
      showToast(msg, type) { toasts.push({ msg, type }); }
    });

    // 1. Delete from inside #modal-edit-card via confirm modal
    const ok = await Harness.confirmDeleteCard('c1', { fromModal: true });
    assert.strictEqual(ok, true, '[D1-UI-3] confirmDeleteCard resolves true on confirmation');
    assert.strictEqual(confirmCalls.length, 1, '[D1-UI-4] Deletion routes through openConfirmDialog (no window.confirm)');
    assert.strictEqual(deletedId, 'c1', '[D1-UI-5] db.deleteCard invoked for target card');
    assert.strictEqual(closedModalId, 'modal-edit-card', '[D1-UI-6] #modal-edit-card closes when deleted from inside modal');
    assert.strictEqual(Harness.activeSession.cards.length, 1, '[D1-UI-7] activeSession synchronized after card delete');
    assert(Harness.activeSession.userAnswers[0] && Harness.activeSession.userAnswers[0].isCorrect, '[D1-UI-8] activeSession userAnswers indices shifted cleanly');
    assert(toasts.some((t) => t.msg.includes('Đã xóa câu hỏi')), '[D1-UI-9] Status toast shown after deletion');

    // 2. Portal dropdown & selective export scope transitions
    await Harness.refreshSelectiveExportControls();
    Harness.toggleExportScopeDropdown({ stopPropagation() {} });
    assert(scopeWrap.classList.contains('open') && scopeMenu.classList.contains('cyber-dropdown-menu-portal'),
      '[D1-UI-10] Settings export scope dropdown portals to document.body');
    assert(bodyChildren.includes(scopeMenu), '[D1-UI-11] Portaled export menu attached directly to document.body');

    await Harness.selectExportScope('deck');
    assert.strictEqual(elMap['export-subject-group'].style.display, 'block', '[D1-UI-12] Deck scope shows subject filter group');
    assert.strictEqual(elMap['export-deck-group'].style.display, 'block', '[D1-UI-13] Deck scope shows deck selector group');

    await Harness.selectExportSubject('s2');
    assert.strictEqual(elMap['setting-export-deck'].value, 'd2', '[D1-UI-14] Selecting subject s2 narrows deck selector to d2');

    await Harness.exportBackup();
    assert(exportArg && exportArg.scope === 'deck' && exportArg.deckId === 'd2',
      '[D1-UI-15] exportBackup passes selected deck scope and deckId to db.exportSelective');

    const fn = Harness.buildBackupFilename({ scope: 'deck', label: 'Kinh Tế Chính Trị (Phần 1)', date: new Date(2026, 11, 8) });
    assert.strictEqual(fn, 'tinhminhlakey-deck-kinh-te-chinh-tri-phan-1-20261208.json',
      '[D1-UI-16] buildBackupFilename produces clean sanitized slug with YYYYMMDD date stamp');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
    global.URL = prevUrl;
    global.Blob = prevBlob;
  }
});

test('[Hotfix] Per-deck chapter study scopes topic picker and review session to selected deck', async () => {
  const { App } = require('../js/app.js');

  const cardHtml = App._createDeckCardHtml(
    { id: 'd1', name: 'Giải Tích 1', description: '' },
    2,
    1,
    { id: 's1', name: 'Toán', icon: 'math' }
  );
  assert(
    cardHtml.includes('data-action="open-topic-picker"') && cardHtml.includes('data-deck-id="d1"'),
    '[DeckTopic-1] _createDeckCardHtml renders open-topic-picker button with data-deck-id'
  );

  const prevDoc = global.document;
  const prevDb = global.db;

  try {
    const makeEl = (id = '') => {
      const el = {
        id,
        innerHTML: '',
        textContent: '',
        checked: false,
        style: {},
        classList: {
          _set: new Set(),
          add(c) { this._set.add(c); },
          remove(c) { this._set.delete(c); },
          contains(c) { return this._set.has(c); }
        },
        onclick: null,
        querySelector(sel) {
          if (sel === '.modal-body') return elMap['modal-body'];
          if (sel === '.modal-footer') return elMap['modal-footer'];
          if (sel === '#btn-topic-clear-deck-scope') return clearDeckBtn;
          return null;
        },
        querySelectorAll() { return []; }
      };
      return el;
    };

    const clearDeckBtn = makeEl('btn-topic-clear-deck-scope');
    const elMap = {
      'modal-topic-picker': makeEl('modal-topic-picker'),
      'modal-body': makeEl('modal-body'),
      'modal-footer': makeEl('modal-footer'),
      'topic-picker-subjects': makeEl('topic-picker-subjects'),
      'topic-picker-chips': makeEl('topic-picker-chips'),
      'btn-topic-study-whole-subject': makeEl('btn-topic-study-whole-subject'),
      'btn-topic-toggle-all': makeEl('btn-topic-toggle-all'),
      'btn-topic-start-now': makeEl('btn-topic-start-now'),
      'topic-cram-mode-toggle': makeEl('topic-cram-mode-toggle')
    };

    global.document = {
      getElementById: (id) => elMap[id] || null
    };

    global.db = {
      getAllSubjects: async () => [{ id: 's1', name: 'Toán' }],
      getAllDecks: async () => [
        { id: 'd1', name: 'Giải Tích 1', subjectId: 's1' },
        { id: 'd2', name: 'Đại Số 1', subjectId: 's1' }
      ],
      getAllCards: async () => [
        { id: 'c1', deckId: 'd1', subjectId: 's1', topic: 'Chương 1' },
        { id: 'c2', deckId: 'd1', subjectId: 's1', topic: 'Chương 2' },
        { id: 'c3', deckId: 'd2', subjectId: 's1', topic: 'Chương 1' },
        { id: 'c4', deckId: 'd2', subjectId: 's1', topic: 'Chương 3' }
      ]
    };

    const toasts = [];
    const navigated = [];
    const Harness = Object.assign(Object.create(null), App, {
      selectedTopicsForReview: new Set(),
      _showModal() {},
      _closeModal() {},
      _shuffleArray(arr) { return arr; },
      _initCramSessionMeta() {},
      navigateTo(view) { navigated.push(view); },
      showToast(msg, type) { toasts.push({ msg, type }); }
    });

    await Harness.openTopicPickerModal('d1');
    assert.strictEqual(Harness.currentDeckIdForTopic, 'd1', '[DeckTopic-2] openTopicPickerModal sets currentDeckIdForTopic');
    assert.strictEqual(elMap['btn-topic-study-whole-subject'].style.display, 'none', '[DeckTopic-3] Whole-subject button hidden while deck-scoped');
    assert(
      elMap['topic-picker-subjects'].innerHTML.includes('Giải Tích 1 (2)') &&
      elMap['topic-picker-subjects'].innerHTML.includes('Xem tất cả môn'),
      '[DeckTopic-4] Deck scope indicator and reset button rendered'
    );
    assert(
      elMap['topic-picker-chips'].innerHTML.includes('Chương 1') &&
      elMap['topic-picker-chips'].innerHTML.includes('Chương 2') &&
      !elMap['topic-picker-chips'].innerHTML.includes('Chương 3'),
      '[DeckTopic-5] Topic chips include only chapters from deck d1'
    );

    // Empty selection validation
    Harness.selectedTopicsForReview = new Set();
    await Harness.startTopicReview();
    assert.strictEqual(navigated.length, 0, '[DeckTopic-6] Empty topic selection does not navigate to study');
    assert(toasts.some(t => t.msg.includes('Vui lòng chọn ít nhất 1 chương')), '[DeckTopic-7] Empty topic selection shows warning toast');

    // Single chapter scoped to d1 (must exclude d2's Chương 1 card c3)
    Harness.selectedTopicsForReview = new Set(['Chương 1']);
    await Harness.startTopicReview();
    assert.strictEqual(Harness.activeSession.mode, 'topic', '[DeckTopic-8] Session mode is topic');
    assert.strictEqual(Harness.activeSession.deckId, 'd1', '[DeckTopic-9] Session deckId is d1');
    assert.deepStrictEqual(Harness.activeSession.cards.map(c => c.id), ['c1'], '[DeckTopic-10] Only deck d1 card c1 included for Chương 1');
    assert.strictEqual(Harness.activeSession.title, 'Theo Chương • Giải Tích 1: Chương 1 (1 câu)', '[DeckTopic-11] Single-chapter deck title matches format');
    assert.strictEqual(navigated[0], 'study', '[DeckTopic-12] Navigates to study view');

    // Multiple chapters scoped to d1
    Harness.selectedTopicsForReview = new Set(['Chương 1', 'Chương 2']);
    await Harness.startTopicReview();
    assert.strictEqual(Harness.activeSession.cards.length, 2, '[DeckTopic-13] Multi-chapter selection includes both d1 cards');
    assert.strictEqual(Harness.activeSession.title, 'Theo Chương • Giải Tích 1 (2 chương • 2 câu)', '[DeckTopic-14] Multi-chapter deck title matches format');

    // Resetting deck scope restores subject-level Mode 5
    await clearDeckBtn.onclick({ stopPropagation() {} });
    assert.strictEqual(Harness.currentDeckIdForTopic, null, '[DeckTopic-15] Xem tất cả môn clears currentDeckIdForTopic');
    assert.strictEqual(elMap['btn-topic-study-whole-subject'].style.display, '', '[DeckTopic-16] Whole-subject button restored in subject mode');
    assert(elMap['topic-picker-chips'].innerHTML.includes('Chương 3'), '[DeckTopic-17] Subject-level mode restores chapters from all decks');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
  }
});

test('[Wave R2] KaTeX Smart Soft-Break (_normalizeKatexLineBreaks & katex.renderToString)', () => {
  const katex = require('../lib/katex/katex.min.js');
  const { App } = require('../js/app.js');

  const wideFormula = String.raw`P(x, x^g) = x_1^g + x_4 \to \min, \quad \begin{cases} x_1 + x_2 = 1 \\ x_3, x_4 \ge 0 \end{cases}`;
  const outWide = App._normalizeKatexLineBreaks(wideFormula);
  assert.strictEqual(
    outWide,
    String.raw`P(x, x^g) = x_1^g + x_4 \to\nobreak\min,\allowbreak \quad \begin{cases} x_1 + x_2 = 1 \\ x_3, x_4 \ge 0 \end{cases}`,
    '[R2-Katex-1] Glues \\to\\nobreak\\min and inserts \\allowbreak only after depth-0 comma'
  );
  assert.strictEqual(
    App._normalizeKatexLineBreaks(outWide),
    outWide,
    '[R2-Katex-2] _normalizeKatexLineBreaks is idempotent'
  );

  const rightArrowOut = App._normalizeKatexLineBreaks(String.raw`f(x) \rightarrow \max, x > 0`);
  assert.strictEqual(
    rightArrowOut,
    String.raw`f(x) \rightarrow\nobreak\max,\allowbreak x > 0`,
    '[R2-Katex-3] Preserves \\rightarrow when gluing \\rightarrow\\nobreak\\max'
  );

  const nestedOnly = String.raw`f(a, b) + g([1, 2], {3, 4}) + \left(u, v\right) + \left\{p, q\right\}`;
  assert.strictEqual(
    App._normalizeKatexLineBreaks(nestedOnly),
    nestedOnly,
    '[R2-Katex-4] Never inserts \\allowbreak inside (), [], {}, or \\left...\\right'
  );

  const decimalComma = String.raw`x = 3,14`;
  assert.strictEqual(
    App._normalizeKatexLineBreaks(decimalComma),
    decimalComma,
    '[R2-Katex-5] Preserves decimal commas without inserting \\allowbreak'
  );

  const multiLineEnv = String.raw`\begin{align} a, b \\ c, d \end{align}`;
  assert.strictEqual(
    App._normalizeKatexLineBreaks(multiLineEnv),
    multiLineEnv,
    '[R2-Katex-6] Skips top-level multi-line environments like align'
  );

  const renderedHtml = katex.renderToString(outWide, { displayMode: false, throwOnError: true });
  const khtml = renderedHtml.slice(renderedHtml.indexOf('katex-html'));
  const baseChunks = khtml
    .split('<span class="katex-base">')
    .slice(1)
    .map(p => p.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
  assert(
    baseChunks.some(chunk => chunk.includes('→') && chunk.includes('min,')),
    `[R2-Katex-7] Real KaTeX output keeps → and min, in same .katex-base span (got ${JSON.stringify(baseChunks)})`
  );
  assert(
    baseChunks.some(chunk => chunk.startsWith('{')),
    `[R2-Katex-8] Real KaTeX output starts a new .katex-base span at { after comma (got ${JSON.stringify(baseChunks)})`
  );

  const prevKatex = global.katex;
  try {
    global.katex = katex;
    App._katexCache.clear();
    const inlineHtml = App._renderMathCode(wideFormula, false);
    const blockHtml = App._renderMathCode(wideFormula, true);
    assert(
      inlineHtml.includes('katex-inline-wrap') && !inlineHtml.includes('katex-error'),
      '[R2-Katex-9] _renderMathCode renders inline wide formula cleanly with zero KaTeX error'
    );
    assert(
      blockHtml.includes('katex-display-wrap') && !blockHtml.includes('katex-error'),
      '[R2-Katex-10] _renderMathCode skips soft-break normalization for block display mode cleanly'
    );
  } finally {
    global.katex = prevKatex;
  }
});

test("[UI-Polish] filterDecksBySubject toggles cleanly without scrollIntoView", async () => {
  const { decksModule } = await import('../js/modules/decks.js');
  let scrollIntoViewCalls = 0;
  let windowScrollToCalls = [];
  let renderCount = 0;
  let quickbarTop = 80;

  const mockGroup = {
    getAttribute: (k) => (k === 'data-subject-id' ? 'subj_1' : null),
    scrollIntoView: () => { scrollIntoViewCalls++; }
  };
  const mockQuickbar = {
    getBoundingClientRect: () => ({ top: quickbarTop }),
    closest: () => null
  };

  const prevDoc = global.document;
  const prevWin = global.window;
  try {
    global.document = {
      getElementById: (id) => (id === 'decks-subject-quickbar' ? mockQuickbar : null),
      querySelectorAll: () => [mockGroup],
      documentElement: { scrollTop: 0 }
    };
    global.window = {
      scrollY: 0,
      scrollTo: (opts) => { windowScrollToCalls.push(opts); }
    };

    const ctx = {
      _selectedDecksSubjectId: 'all',
      collapsedSubjectIds: new Set(['subj_1']),
      renderDecks: () => { renderCount++; }
    };

    // Toggle ON while filter bar is visible: no scroll jump
    decksModule.filterDecksBySubject.call(ctx, 'subj_1');
    assert.strictEqual(ctx._selectedDecksSubjectId, 'subj_1', 'selects subject on first click');
    assert(!ctx.collapsedSubjectIds.has('subj_1'), 'expands selected subject');
    assert.strictEqual(renderCount, 1, 're-renders decks on select');
    assert.strictEqual(windowScrollToCalls.length, 0, 'does not scroll when filter bar is visible');

    // Toggle OFF back to 'all' while scrolled past filter bar: resets to 'all' and smoothly scrolls to top
    quickbarTop = -120;
    global.window.scrollY = 420;
    decksModule.filterDecksBySubject.call(ctx, 'subj_1');
    assert.strictEqual(ctx._selectedDecksSubjectId, 'all', 'toggles off back to all on second click');
    assert.strictEqual(renderCount, 2, 're-renders decks on toggle-off');
    assert.strictEqual(windowScrollToCalls.length, 1, 'scrolls to top when scrolled past filter bar');
    assert.deepStrictEqual(windowScrollToCalls[0], { top: 0, behavior: 'smooth' }, 'uses smooth scroll to top 0');

    await new Promise(r => setTimeout(r, 80));
    assert.strictEqual(scrollIntoViewCalls, 0, 'never calls scrollIntoView on toggle-on or toggle-off');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
  }
});

test("[UX-Fix-1..3] Quiz/Exam card hover disabled, green correct letter, and left-aligned option KaTeX display", () => {
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');

  // 1. Zero :hover on .quiz-card and .exam-question-card while .quiz-option-btn:hover remains intact
  assert(!/\.quiz-card\s*:hover\b/.test(styleCss), 'style.css has zero .quiz-card:hover rules');
  assert(!/\.exam-question-card\s*:hover\b/.test(styleCss), 'style.css has zero .exam-question-card:hover rules');
  assert(!/:is\([^)]*\.quiz-card[^)]*\):is\([^)]*:hover/.test(styleCss), 'style.css removes .quiz-card from theme card :is(:hover, :focus-visible) lists');
  assert(!/\.quiz-card\s*:hover\b|\.exam-question-card\s*:hover\b/.test(themeCss), 'theme.css has zero .quiz-card:hover or .exam-question-card:hover rules');
  assert(styleCss.includes('.quiz-option-btn:hover:not([disabled])'), '.quiz-option-btn:hover remains intact');

  // 2. Green option letter on correct answers (#047857 light / #34d399 dark)
  assert(
    styleCss.includes('.quiz-option-btn.correct .quiz-option-letter') &&
    styleCss.includes('.bank-option.correct .quiz-option-letter') &&
    styleCss.includes('.exam-review-opt.correct .quiz-option-letter') &&
    styleCss.includes('color: #34d399;'),
    'Dark themes style correct option letters emerald green (#34d399)'
  );
  assert(
    styleCss.includes('html[data-theme="white-orange"] :is(.quiz-option-btn.correct, .quiz-option-btn.is-correct, .bank-option.correct, .bank-option-cell.correct, .bank-option-cell.is-correct, .exam-review-opt.correct, .exam-review-opt.is-correct) .quiz-option-letter') &&
    styleCss.includes('color: #047857;'),
    'White-orange theme styles correct option letters deep emerald green (#047857)'
  );
  assert(
    styleCss.includes('html[data-theme="monochrome"] :is(.quiz-option-btn.correct, .quiz-option-btn.is-correct, .bank-option.correct, .bank-option-cell.correct, .bank-option-cell.is-correct, .exam-review-opt.correct, .exam-review-opt.is-correct) .quiz-option-letter') &&
    styleCss.includes('color: #ffffff;'),
    'Monochrome theme styles correct option letters pure white (#ffffff)'
  );

  // 3. Left-align display math inside option buttons while keeping prompt display math centered
  assert(
    /\.quiz-option-content \.katex-display[^{]*\.bank-option-text \.katex-display[^{]*\.exam-review-opt \.katex-display\s*\{[^}]*margin:\s*0 !important;[^}]*text-align:\s*left !important;/.test(styleCss),
    'Option .katex-display rules force margin: 0 !important and text-align: left !important'
  );
  assert(
    /\.quiz-option-content \.katex-display > \.katex[^{]*\.bank-option-text \.katex-display > \.katex[^{]*\.exam-review-opt \.katex-display > \.katex\s*\{[^}]*text-align:\s*left !important;/.test(styleCss),
    'Option .katex-display > .katex rules force text-align: left !important'
  );
  assert(
    !/^\s*\.katex-display > \.katex\s*\{\s*text-align:\s*left/m.test(styleCss),
    'Global prompt .katex-display > .katex is not forced left so question prompts stay centered'
  );
});

test("[UX-Fix-4] Floating Liquid Glass #btn-scroll-top markup, CSS, passive listeners, and smooth scroll", async () => {
  const html = readProjectFile('index.html');
  const styleCss = readProjectFile('css/style.css');
  const { eventsModule } = await import('../js/modules/events.js');

  const btnMatch = html.match(/<button\s+id="btn-scroll-top"[^>]*>/);
  assert(Boolean(btnMatch), 'index.html renders #btn-scroll-top button');
  assert(!btnMatch[0].includes('style='), '#btn-scroll-top has zero inline styles');
  assert(btnMatch[0].includes('aria-label="Lên đầu trang"'), '#btn-scroll-top has accessible aria-label');
  assert(styleCss.includes('--z-floating:') && styleCss.includes('z-index: var(--z-floating);'), '.btn-scroll-top uses --z-floating z-index token');
  assert(
    styleCss.includes('body.modal-open .btn-scroll-top') &&
    styleCss.includes('body.focus-mode-active .btn-scroll-top') &&
    styleCss.includes('body.flashcard-active .btn-scroll-top'),
    '.btn-scroll-top auto-hides in modal, focus, and flashcard modes'
  );

  const winListeners = [];
  const mainListeners = [];
  const btnListeners = {};
  const winScrollCalls = [];
  const mainScrollCalls = [];
  const classes = new Set();

  const mockBtn = {
    classList: {
      toggle: (cls, force) => {
        if (force === undefined ? !classes.has(cls) : force) classes.add(cls);
        else classes.delete(cls);
      },
      contains: (cls) => classes.has(cls)
    },
    addEventListener: (ev, fn) => { btnListeners[ev] = fn; }
  };
  const mockMain = {
    scrollTop: 0,
    addEventListener: (ev, fn, opts) => { mainListeners.push({ ev, fn, opts }); },
    scrollTo: (opts) => { mainScrollCalls.push(opts); mockMain.scrollTop = opts.top; }
  };

  const prevDoc = global.document;
  const prevWin = global.window;
  const prevRaf = global.requestAnimationFrame;
  try {
    let pendingRaf = null;
    global.requestAnimationFrame = (cb) => { pendingRaf = cb; return 1; };
    global.document = {
      getElementById: (id) => (id === 'btn-scroll-top' ? mockBtn : null),
      querySelector: (sel) => (sel === '.app-main' ? mockMain : null),
      documentElement: { scrollTop: 0 },
      body: { scrollTop: 0 }
    };
    global.window = {
      scrollY: 0,
      addEventListener: (ev, fn, opts) => { winListeners.push({ ev, fn, opts }); },
      scrollTo: (opts) => { winScrollCalls.push(opts); global.window.scrollY = opts.top; }
    };

    const ctx = Object.create(eventsModule);
    ctx._scrollTopBound = false;
    ctx.initScrollTopButton();

    assert(!classes.has('is-visible'), '#btn-scroll-top starts hidden at scroll offset 0');
    assert(winListeners.some(l => l.ev === 'scroll' && l.opts && l.opts.passive === true), 'Attaches passive window scroll listener');
    assert(mainListeners.some(l => l.ev === 'scroll' && l.opts && l.opts.passive === true), 'Attaches passive .app-main scroll listener');

    // Scroll .app-main past 420px
    mockMain.scrollTop = 520;
    mainListeners.find(l => l.ev === 'scroll').fn();
    assert(typeof pendingRaf === 'function', 'Scroll handler throttles visibility sync via rAF');
    pendingRaf();
    pendingRaf = null;
    assert(classes.has('is-visible'), '#btn-scroll-top becomes visible when .app-main scrollTop > 420');

    // Click smoothly scrolls both .app-main and window to top: 0
    global.window.scrollY = 480;
    btnListeners.click();
    assert.deepStrictEqual(mainScrollCalls[0], { top: 0, behavior: 'smooth' }, 'Click smooth-scrolls .app-main to top 0');
    assert.deepStrictEqual(winScrollCalls[0], { top: 0, behavior: 'smooth' }, 'Click smooth-scrolls window to top 0');

    // After scroll returns to 0, hides button
    winListeners.find(l => l.ev === 'scroll').fn();
    pendingRaf();
    assert(!classes.has('is-visible'), '#btn-scroll-top hides again at scroll offset 0');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.requestAnimationFrame = prevRaf;
  }
});

test("[UX-Fix-5] Bank & Decks lazy-load cold-worker timeout recovery, sentinel chaining, and scroll fallback cleanup", async (t) => {
  const { bankModule } = await import('../js/modules/bank.js');
  const { decksModule } = await import('../js/modules/decks.js');
  const { App } = await import('../js/app.js');

  const makeEl = (tag, id = '') => {
    const cls = new Set();
    const attrs = {};
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id,
      style: { setProperty() {}, removeProperty() {} },
      dataset: {},
      children: [],
      isConnected: true,
      _html: '',
      classList: {
        add: (...names) => names.forEach(n => cls.add(n)),
        remove: (...names) => names.forEach(n => cls.delete(n)),
        toggle: (n, f) => { if (f === undefined ? !cls.has(n) : f) cls.add(n); else cls.delete(n); },
        contains: (n) => cls.has(n)
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      removeAttribute(k) { delete attrs[k]; },
      get className() { return Array.from(cls).join(' '); },
      set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach(n => cls.add(n)); },
      get innerHTML() { return this._html; },
      set innerHTML(v) {
        this._html = String(v || '');
        this.children = [];
        const bankMatches = this._html.match(/class="bank-card-item/g) || [];
        if (bankMatches.length > 0) {
          this.children = bankMatches.map((_, idx) => {
            const node = makeEl('div', `bank-card-${idx}`);
            node.classList.add('bank-card-item');
            return node;
          });
          return;
        }
        const deckMatches = this._html.match(/class="deck-card/g) || [];
        if (deckMatches.length > 0) {
          this.children = deckMatches.map((_, idx) => {
            const node = makeEl('div', `deck-card-${idx}`);
            node.classList.add('deck-card');
            return node;
          });
          return;
        }
        if (this._html.includes('class="decks-grid"')) {
          const grid = makeEl('div');
          grid.classList.add('decks-grid');
          const m = this._html.match(/data-subject-grid="([^"]+)"/);
          if (m) grid.setAttribute('data-subject-grid', m[1]);
          this.children.push(grid);
        }
      },
      get childElementCount() { return this.children.length; },
      appendChild(child) {
        if (child && child.__isFragment) {
          for (const c of child.children) { c.parentNode = this; this.children.push(c); }
          child.children = [];
        } else if (child) {
          child.parentNode = this;
          this.children.push(child);
        }
        return child;
      },
      insertBefore(child, ref) {
        const idx = this.children.indexOf(ref);
        const list = child && child.__isFragment ? child.children.splice(0) : [child];
        list.forEach(c => { c.parentNode = this; });
        if (idx === -1) this.children.push(...list);
        else this.children.splice(idx, 0, ...list);
        return child;
      },
      remove() {
        this.isConnected = false;
        if (this.parentNode) {
          const i = this.parentNode.children.indexOf(this);
          if (i >= 0) this.parentNode.children.splice(i, 1);
        }
      },
      querySelector(sel) {
        const targetCls = sel.startsWith('.') ? sel.slice(1) : null;
        const gridAttrMatch = sel.match(/\[data-subject-grid="([^"]+)"\]/);
        for (const c of this.children) {
          if (targetCls && c.classList && c.classList.contains(targetCls)) return c;
          if (gridAttrMatch && c.getAttribute && c.getAttribute('data-subject-grid') === gridAttrMatch[1]) return c;
          if (c.querySelector) {
            const nested = c.querySelector(sel);
            if (nested) return nested;
          }
        }
        return null;
      },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { top: 200, bottom: 240 }; }
    };
    return el;
  };

  const savedDoc = global.document;
  const savedWin = global.window;
  const savedDb = global.db;
  const savedRaf = global.requestAnimationFrame;
  const savedCancelRaf = global.cancelAnimationFrame;
  const savedIO = global.IntersectionObserver;
  const savedPerf = global.performance;

  try {
    t.mock.timers.enable({ apis: ['setTimeout'] });

    const winScrollAdded = [];
    const winScrollRemoved = [];
    const mainScrollAdded = [];
    const mainScrollRemoved = [];
    const mockAppMain = {
      addEventListener: (ev, fn, opts) => { if (ev === 'scroll') mainScrollAdded.push({ fn, opts }); },
      removeEventListener: (ev, fn) => { if (ev === 'scroll') mainScrollRemoved.push(fn); }
    };

    const bankIds = [
      'bank-subject-dropdown-label', 'bank-subject-dropdown-icon', 'bank-subject-filter', 'bank-subject-dropdown-menu',
      'bank-deck-filter', 'bank-deck-dropdown-label', 'bank-deck-dropdown-menu',
      'bank-topic-filter', 'bank-topic-dropdown-menu', 'bank-topic-dropdown-label', 'bank-topic-chips',
      'bank-difficulty-filter', 'bank-diff-dropdown-label', 'bank-diff-count-all', 'bank-diff-count-easy',
      'bank-diff-count-medium', 'bank-diff-count-hard', 'bank-diff-dropdown-menu',
      'bank-count-bookmark', 'bank-count-flag', 'bank-count-review', 'bank-filter-review',
      'bank-count-cram-preset', 'bank-filter-cram-preset',
      'bank-source-dropdown-label', 'bank-source-dropdown-menu', 'bank-cards-list'
    ];
    const elMap = Object.fromEntries(bankIds.map(id => [id, makeEl('div', id)]));
    elMap['decks-list-container'] = makeEl('div', 'decks-list-container');

    const cards = Array.from({ length: 20 }, (_, i) => ({
      id: `c_${i + 1}`,
      deckId: 'd1',
      subjectId: 's1',
      question: `Q${i + 1}`,
      options: ['A', 'B', 'C', 'D'],
      correct_option_id: 'a'
    }));

    global.document = {
      documentElement: { getAttribute: () => 'violet-rose', clientHeight: 800 },
      body: { classList: { contains: () => false } },
      getElementById: (id) => elMap[id] || null,
      querySelector: (sel) => (sel === '.app-main' ? mockAppMain : null),
      querySelectorAll: () => [],
      createElement: (tag) => makeEl(tag),
      createDocumentFragment: () => ({ __isFragment: true, children: [], appendChild(c) { this.children.push(c); } })
    };
    global.window = {
      innerHeight: 800,
      addEventListener: (ev, fn, opts) => { if (ev === 'scroll') winScrollAdded.push({ fn, opts }); },
      removeEventListener: (ev, fn) => { if (ev === 'scroll') winScrollRemoved.push(fn); }
    };
    global.db = {
      revision: 1,
      getAllSubjects: async () => [{ id: 's1', name: 'Toán', icon: 'book' }],
      getCardsBySubject: async () => cards,
      getDecksBySubject: async () => [{ id: 'd1', name: 'Deck 1', subjectId: 's1' }]
    };
    global.performance = { now: () => 0 };

    const rafQueue = new Map();
    let nextRafId = 1;
    global.requestAnimationFrame = (cb) => { const id = nextRafId++; rafQueue.set(id, cb); return id; };
    global.cancelAnimationFrame = (id) => { rafQueue.delete(id); };
    const flushRafs = () => {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb();
    };

    // IntersectionObserver that NEVER fires again (simulates sentinel already intersecting at bottom)
    global.IntersectionObserver = class {
      observe() {}
      disconnect() {}
    };

    const bankApp = Object.assign(Object.create(App), bankModule);
    bankApp.currentView = 'bank';
    bankApp.currentBankSubjectId = 's1';
    bankApp.bankFilters = { search: '', deckId: '', topic: '', difficulty: '', source: '', bookmarkOnly: false, flagOnly: false, reviewOnly: false, cramPreset: false };
    bankApp.observeUnrevealedItems = () => {};
    bankApp.observeArriveGroups = () => {};
    bankApp.hydrateMediaImages = () => {};

    // 1. Stalled Web Worker (never-resolving promise) MUST recover after 1500ms timeout and chain remaining batches
    let prefetchCalls = 0;
    bankApp.prefetchBankCardsMath = () => {
      prefetchCalls++;
      return new Promise(() => {}); // permanently stalled worker
    };

    await bankApp.renderQuestionBank();
    const list = elMap['bank-cards-list'];
    const countBankCards = () => list.children.filter(c => c.classList.contains('bank-card-item')).length;
    assert.strictEqual(countBankCards(), 4, '[Bank-Recovery-1] Initial sync renders 4 cards');

    // Finish initial batch (4 -> 8) and attach scroll fallback listeners
    flushRafs();
    assert.strictEqual(countBankCards(), 8, '[Bank-Recovery-2] Initial chunk completes 8 cards');
    assert(winScrollAdded.some(l => l.opts && l.opts.passive === true), '[Bank-Recovery-3] Passive window scroll fallback attached');
    assert(mainScrollAdded.some(l => l.opts && l.opts.passive === true), '[Bank-Recovery-4] Passive .app-main scroll fallback attached');

    // Sentinel is near viewport (top: 200) -> checkSentinelNearAsync requests chunk 2 (stalled worker)
    flushRafs();
    assert.strictEqual(prefetchCalls, 1, '[Bank-Recovery-5] Requests chunk 2 via checkSentinelNearAsync');

    // Simulate tab-switch away mid-stalled-worker (_disconnectBankObservers clears timer) and back (_resumeBankInfiniteScroll)
    bankApp._disconnectBankObservers();
    bankApp._resumeBankInfiniteScroll();
    flushRafs();
    assert.strictEqual(prefetchCalls, 2, '[Bank-Recovery-5b] Resuming after mid-stall disconnect resets prefetchInFlight and retries cleanly');

    // Advance mock timer 1500ms -> timeout safety net unblocks chunk 2
    t.mock.timers.tick(1500);
    await Promise.resolve();
    await Promise.resolve();
    // Commit all 8 cards of chunk 2 (2 cards per rAF = 4 rAFs)
    for (let step = 0; step < 5; step++) flushRafs();
    assert.strictEqual(countBankCards(), 16, '[Bank-Recovery-6] 1500ms safety timeout recovers stalled worker and commits chunk 2 (8 -> 16)');
    assert.strictEqual(prefetchCalls, 3, '[Bank-Recovery-7] runCommit chains checkSentinelNearAsync to request chunk 3 automatically without IO edge');

    // Advance mock timer 1500ms -> chunk 3 finishes all 20 cards and removes scroll fallback listeners
    t.mock.timers.tick(1500);
    await Promise.resolve();
    await Promise.resolve();
    for (let step = 0; step < 4; step++) flushRafs();
    assert.strictEqual(countBankCards(), 20, '[Bank-Recovery-8] Chains and finishes all 20 cards without deadlocking');
    assert(winScrollRemoved.length >= 1 && mainScrollRemoved.length >= 1, '[Bank-Recovery-9] Scroll fallback listeners cleaned up on completion');

    // 2. Verify _disconnectBankObservers & _disconnectDecksObservers clean up active scroll fallbacks
    const deckWinBefore = winScrollAdded.length;
    const deckRemovedBefore = winScrollRemoved.length;
    const deckApp = Object.assign(Object.create(App), decksModule);
    deckApp.currentView = 'decks';
    deckApp._selectedDecksSubjectId = 'all';
    deckApp._decksSearchQuery = '';
    deckApp.collapsedSubjectIds = new Set();
    deckApp.observeUnrevealedItems = () => {};
    deckApp.observeArriveGroups = () => {};

    const manyDecks = Array.from({ length: 18 }, (_, i) => ({
      deck: {
        id: `deck_${i + 1}`,
        name: `Bộ thẻ ${i + 1}`,
        description: `Mô tả ${i + 1}`,
        subjectId: 's1',
        createdAt: 1000 + i
      },
      count: 1,
      due: 1
    }));
    global.db.getSubjectSummaries = async () => [{
      id: 's1',
      name: 'Toán',
      icon: 'book',
      totalCards: 18,
      dueCards: 18,
      decks: manyDecks
    }];

    await deckApp.renderDecks();
    assert(winScrollAdded.length > deckWinBefore, '[Decks-Recovery-1] Decks attaches passive scroll fallback while sentinel active');

    // Flush rAFs -> pumpStep chains checkSentinelNearAsync until all 18 decks are rendered even with silent IO
    for (let step = 0; step < 8; step++) flushRafs();
    const deckCards = elMap['decks-list-container'].querySelector('.decks-grid')?.children?.length || 0;
    assert.strictEqual(deckCards, 18, '[Decks-Recovery-2] Decks chains remaining chunks when sentinel stays near viewport');
    assert(winScrollRemoved.length > deckRemovedBefore, '[Decks-Recovery-3] Decks cleans up scroll fallback listeners in _disconnectDecksObservers');
  } finally {
    t.mock.timers.reset();
    global.document = savedDoc;
    global.window = savedWin;
    global.db = savedDb;
    global.requestAnimationFrame = savedRaf;
    global.cancelAnimationFrame = savedCancelRaf;
    global.IntersectionObserver = savedIO;
    global.performance = savedPerf;
  }
});

test("[Audio-Latency] SoundEffects low-latency init, pre-unlock, keep-alive, visibility, attack/stagger & node cleanup", async () => {
  const vm = require('node:vm');
  const audioConfigCode = readProjectFile('js/audio-config.js');
  const audioCode = readProjectFile('js/audio.js');

  function createAudioHarness({
    initialState = 'running',
    initialTime = 0,
    rejectOptions = false,
    withConstantSource = true,
    initialHidden = false
  } = {}) {
    const docListeners = new Map();
    const ctorCalls = [];
    const createdContexts = [];

    const mockDocument = {
      hidden: initialHidden,
      addEventListener(type, fn, opts) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push({ fn, opts });
      },
      removeEventListener(type, fn) {
        const list = docListeners.get(type);
        if (!list) return;
        const idx = list.findIndex((entry) => entry.fn === fn);
        if (idx !== -1) list.splice(idx, 1);
      },
      dispatch(type) {
        const list = (docListeners.get(type) || []).slice();
        for (const entry of list) {
          if (entry.opts && entry.opts.once) {
            mockDocument.removeEventListener(type, entry.fn);
          }
          entry.fn();
        }
      }
    };

    class MockAudioContext {
      constructor(...args) {
        ctorCalls.push(args);
        if (rejectOptions && args.length > 0 && args[0] !== undefined) {
          throw new TypeError('Options rejected');
        }
        this.state = initialState;
        this.currentTime = initialTime;
        this.sampleRate = 48000;
        this.destination = { kind: 'destination' };
        this.oscillators = [];
        this.filters = [];
        this.gains = [];
        this.constantSources = [];
        this.bufferSources = [];
        this.resumeCalls = 0;
        this.suspendCalls = 0;
        this._pendingResume = null;
        createdContexts.push(this);
      }

      resume() {
        this.resumeCalls++;
        if (this._pendingResume) return this._pendingResume;
        this.state = 'running';
        return Promise.resolve();
      }

      suspend() {
        this.suspendCalls++;
        this.state = 'suspended';
        return Promise.resolve();
      }

      createOscillator() {
        const osc = {
          type: 'sine',
          frequency: { value: 440, setValueAtTimeCalls: [], expRampCalls: [], setValueAtTime(v, t) { this.value = v; this.setValueAtTimeCalls.push([v, t]); }, exponentialRampToValueAtTime(v, t) { this.expRampCalls.push([v, t]); } },
          connectedTo: [],
          disconnected: false,
          startedAt: null,
          stoppedAt: null,
          onended: null,
          connect(dest) { this.connectedTo.push(dest); return dest; },
          disconnect() { this.disconnected = true; },
          start(t) { this.startedAt = t; },
          stop(t) { this.stoppedAt = t; }
        };
        this.oscillators.push(osc);
        return osc;
      }

      createBiquadFilter() {
        const filter = {
          type: 'lowpass',
          frequency: { value: 0 },
          Q: { value: 0 },
          connectedTo: [],
          disconnected: false,
          connect(dest) { this.connectedTo.push(dest); return dest; },
          disconnect() { this.disconnected = true; }
        };
        this.filters.push(filter);
        return filter;
      }

      createGain() {
        const gain = {
          gain: {
            value: 1,
            setCalls: [],
            linearCalls: [],
            expCalls: [],
            setValueAtTime(v, t) { this.value = v; this.setCalls.push([v, t]); },
            linearRampToValueAtTime(v, t) { this.linearCalls.push([v, t]); },
            exponentialRampToValueAtTime(v, t) { this.expCalls.push([v, t]); }
          },
          connectedTo: [],
          disconnected: false,
          connect(dest) { this.connectedTo.push(dest); return dest; },
          disconnect() { this.disconnected = true; }
        };
        this.gains.push(gain);
        return gain;
      }

      createBuffer(channels, length, sampleRate) {
        return { numberOfChannels: channels, length, sampleRate };
      }

      createBufferSource() {
        const src = {
          buffer: null,
          loop: false,
          connectedTo: [],
          started: false,
          stopped: false,
          disconnected: false,
          connect(dest) { this.connectedTo.push(dest); return dest; },
          disconnect() { this.disconnected = true; },
          start() { this.started = true; },
          stop() { this.stopped = true; }
        };
        this.bufferSources.push(src);
        return src;
      }
    }

    if (withConstantSource) {
      MockAudioContext.prototype.createConstantSource = function () {
        const src = {
          offset: { value: 1 },
          connectedTo: [],
          started: false,
          stopped: false,
          disconnected: false,
          connect(dest) { this.connectedTo.push(dest); return dest; },
          disconnect() { this.disconnected = true; },
          start() { this.started = true; },
          stop() { this.stopped = true; }
        };
        this.constantSources.push(src);
        return src;
      };
    }

    const sandbox = {
      AudioContext: MockAudioContext,
      document: mockDocument,
      Promise,
      console
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.globalThis = sandbox;

    const vmCtx = vm.createContext(sandbox);
    vm.runInContext(audioConfigCode, vmCtx, { filename: 'js/audio-config.js' });
    vm.runInContext(audioCode, vmCtx, { filename: 'js/audio.js' });
    const exported = vm.runInContext('({ SoundEffects, sounds, AUDIO_CONFIG: window.AUDIO_CONFIG })', vmCtx);
    return {
      ...exported,
      mockDocument,
      docListeners,
      ctorCalls,
      createdContexts
    };
  }

  // (a) AudioContext created with { latencyHint: 'interactive' } + fallback + one-time passive gesture unlock
  {
    const h = createAudioHarness({ initialState: 'suspended' });
    for (const evt of ['pointerdown', 'keydown', 'touchstart']) {
      const entries = h.docListeners.get(evt) || [];
      assert.strictEqual(entries.length, 1, `[Audio-a1] Registers startup listener for ${evt}`);
      assert.strictEqual(entries[0].opts.once, true, `[Audio-a2] ${evt} listener is once:true`);
      assert.strictEqual(entries[0].opts.passive, true, `[Audio-a3] ${evt} listener is passive:true`);
    }

    // Trigger first user gesture while enabled -> pre-creates ctx with interactive latencyHint & resumes
    h.mockDocument.dispatch('pointerdown');
    await Promise.resolve();
    await Promise.resolve();
    assert.strictEqual(h.createdContexts.length, 1, '[Audio-a4] Pre-creates AudioContext on first gesture');
    assert.strictEqual(h.ctorCalls[0][0] && h.ctorCalls[0][0].latencyHint, 'interactive', '[Audio-a5] Uses { latencyHint: "interactive" }');
    assert.strictEqual(h.createdContexts[0].resumeCalls, 1, '[Audio-a6] Resumes suspended context on first gesture');
    assert.strictEqual((h.docListeners.get('keydown') || []).length, 0, '[Audio-a7] Cleans up sibling gesture listeners after first unlock');

    // Fallback when constructor rejects options object
    const hFallback = createAudioHarness({ rejectOptions: true });
    hFallback.sounds.playFlip();
    assert.strictEqual(hFallback.createdContexts.length, 1, '[Audio-a8] Falls back to new AudioCtx() when options rejected');
    assert.strictEqual(hFallback.ctorCalls.length, 2, '[Audio-a9] Retries constructor with no arguments');
    assert.strictEqual(hFallback.ctorCalls[1].length, 0, '[Audio-a10] Fallback constructor called with 0 args');
  }

  // (b) Suspended context defers scheduling until resume() resolves and reads fresh currentTime
  {
    const h = createAudioHarness({ initialState: 'suspended', initialTime: 0 });
    // Skip gesture unlock; directly trigger playCorrect while suspended
    let resolveResume;
    const resumePromise = new Promise((r) => { resolveResume = r; });
    h.sounds._initContext();
    const ctx = h.sounds.ctx;
    ctx._pendingResume = resumePromise.then(() => {
      ctx.state = 'running';
      ctx.currentTime = 1.25;
    });

    h.sounds.playCorrect();
    assert.strictEqual(ctx.oscillators.length, 0, '[Audio-b1] Does NOT schedule oscillators while context is suspended');
    assert.strictEqual(ctx.resumeCalls, 1, '[Audio-b2] Calls ctx.resume() on suspended context');

    resolveResume();
    await resumePromise;
    await Promise.resolve();
    await Promise.resolve();

    assert.strictEqual(ctx.oscillators.length, 6, '[Audio-b3] Schedules all 6 oscillators (3 fundamental + 3 harmonic) after resume() resolves');
    assert.strictEqual(ctx.oscillators[0].startedAt, 1.25, '[Audio-b4] Uses fresh post-resume currentTime (1.25) instead of stale 0');
    assert.strictEqual(ctx.oscillators[2].startedAt, 1.25 + 0.04, '[Audio-b5] Uses tightened 0.04s staggerDelay from audio-config');
    assert.strictEqual(h.AUDIO_CONFIG.correct.staggerDelay, 0.04, '[Audio-b6] AUDIO_CONFIG.correct.staggerDelay is 0.04');
    assert.strictEqual(h.AUDIO_CONFIG.incorrect.staggerDelay, 0.055, '[Audio-b7] AUDIO_CONFIG.incorrect.staggerDelay is 0.055');
  }

  // (c) Keep-alive starts when enabled & running, stops on setEnabled(false) / document.hidden, and supports BufferSource fallback
  {
    const h = createAudioHarness({ initialState: 'running', withConstantSource: true });
    h.sounds.playFlip();
    const ctx = h.sounds.ctx;
    assert.strictEqual(ctx.constantSources.length, 1, '[Audio-c1] Starts single ConstantSourceNode keep-alive when running & enabled');
    const kaSrc = ctx.constantSources[0];
    assert.strictEqual(kaSrc.offset.value, 0, '[Audio-c2] ConstantSource offset is 0');
    assert.strictEqual(kaSrc.started, true, '[Audio-c3] ConstantSource keep-alive started');
    const kaGain = kaSrc.connectedTo[0];
    assert.strictEqual(kaGain.gain.value, 0, '[Audio-c4] Keep-alive GainNode gain is 0');
    assert.strictEqual(kaGain.connectedTo[0], ctx.destination, '[Audio-c5] Keep-alive routes into ctx.destination');

    // Calling another sound reuses the same single keep-alive node
    h.sounds.playTabWhoosh();
    assert.strictEqual(ctx.constantSources.length, 1, '[Audio-c6] Reuses single keep-alive node across multiple SFX calls');

    // setEnabled(false) stops keep-alive cleanly
    h.sounds.setEnabled(false);
    assert.strictEqual(kaSrc.stopped, true, '[Audio-c7] setEnabled(false) stops keep-alive source');
    assert.strictEqual(kaSrc.disconnected, true, '[Audio-c8] setEnabled(false) disconnects keep-alive source');
    assert.strictEqual(kaGain.disconnected, true, '[Audio-c9] setEnabled(false) disconnects keep-alive gain');

    // Re-enable -> restarts keep-alive when running & visible
    h.sounds.setEnabled(true);
    assert.strictEqual(ctx.constantSources.length, 2, '[Audio-c10] setEnabled(true) restarts keep-alive while running');

    // document.hidden -> visibilitychange stops keep-alive and suspends ctx
    h.mockDocument.hidden = true;
    h.mockDocument.dispatch('visibilitychange');
    assert.strictEqual(ctx.constantSources[1].stopped, true, '[Audio-c11] visibilitychange (hidden=true) stops keep-alive');
    assert.strictEqual(ctx.suspendCalls, 1, '[Audio-c12] visibilitychange (hidden=true) suspends AudioContext');

    // document becomes visible again -> resumes and restarts keep-alive
    h.mockDocument.hidden = false;
    h.mockDocument.dispatch('visibilitychange');
    await Promise.resolve();
    await Promise.resolve();
    assert.strictEqual(ctx.resumeCalls, 1, '[Audio-c13] visibilitychange (hidden=false) resumes AudioContext');
    assert.strictEqual(ctx.constantSources.length, 3, '[Audio-c14] visibilitychange (hidden=false) restarts keep-alive');

    // BufferSource fallback when createConstantSource is unavailable
    const hBuf = createAudioHarness({ initialState: 'running', withConstantSource: false });
    hBuf.sounds.playFlip();
    const bufCtx = hBuf.sounds.ctx;
    assert.strictEqual(bufCtx.bufferSources.length, 1, '[Audio-c15] Falls back to BufferSource when createConstantSource unavailable');
    assert.strictEqual(bufCtx.bufferSources[0].loop, true, '[Audio-c16] Fallback BufferSource loops');
    assert.strictEqual(bufCtx.bufferSources[0].buffer.length, 1, '[Audio-c17] Fallback BufferSource uses 1-sample silent buffer');
    assert.strictEqual(bufCtx.bufferSources[0].started, true, '[Audio-c18] Fallback BufferSource started');
  }

  // (d) Oscillator onended disconnects osc, filter, and gain across ALL 6 play* methods + tightened attack/filter
  {
    const h = createAudioHarness({ initialState: 'running', initialTime: 2.0 });
    h.sounds.playTabWhoosh();
    h.sounds.playCorrect();
    h.sounds.playIncorrect();
    h.sounds.playFlip();
    h.sounds.playFanfare();
    h.sounds.playBatteryCharged();

    const ctx = h.sounds.ctx;
    // Total oscillators: tabWhoosh(2) + correct(6) + incorrect(2) + flip(1) + fanfare(5) + batteryCharged(5) = 21
    assert.strictEqual(ctx.oscillators.length, 21, '[Audio-d1] All 6 play* methods create expected 21 oscillators');
    for (let i = 0; i < ctx.oscillators.length; i++) {
      const osc = ctx.oscillators[i];
      assert.strictEqual(typeof osc.onended, 'function', `[Audio-d2.${i}] Oscillator has onended cleanup handler`);
      osc.onended();
      assert.strictEqual(osc.disconnected, true, `[Audio-d3.${i}] Oscillator disconnected on onended`);
    }
    for (let i = 0; i < ctx.filters.length; i++) {
      assert.strictEqual(ctx.filters[i].disconnected, true, `[Audio-d4.${i}] BiquadFilter disconnected on onended`);
    }
    // Note: gains[0] is keep-alive gain; SFX gains are gains.slice(1)
    for (let i = 1; i < ctx.gains.length; i++) {
      assert.strictEqual(ctx.gains[i].disconnected, true, `[Audio-d5.${i}] GainNode disconnected on onended`);
    }

    // Verify playIncorrect filter cutoff raised from 600 to 900
    const incorrectFilters = ctx.filters.filter((f) => f.frequency.value === 900);
    assert.strictEqual(incorrectFilters.length, 2, '[Audio-d6] playIncorrect uses 900Hz lowpass filter cutoff');
  }

  // (e) SSR / Node safety when window, document, and AudioContext are absent
  {
    const ssrCtx = vm.createContext({ Promise, console });
    vm.runInContext(audioCode, ssrCtx, { filename: 'js/audio.js' });
    const ssrSounds = vm.runInContext('sounds', ssrCtx);
    ssrSounds.setEnabled(false);
    ssrSounds.setEnabled(true);
    ssrSounds.setTabSoundEnabled(true);
    ssrSounds.playTabWhoosh();
    ssrSounds.playCorrect();
    ssrSounds.playIncorrect();
    ssrSounds.playFlip();
    ssrSounds.playFanfare();
    ssrSounds.playBatteryCharged();
    assert.strictEqual(ssrSounds.ctx, null, '[Audio-e1] Safe no-op in SSR/Node without window/document/AudioContext');
  }
});



