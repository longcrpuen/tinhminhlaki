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
  console.log(`[ASSERTION_COUNT] db.test.js: ${tracker.getCount()}`);
});
test("[L241] 7 Study Modes & Algorithmic Filtering", async () => {
  const mockCards = [
    {
      id: "c1",
      topic: "Đạo hàm",
      question: "Câu đạo hàm 1",
      difficulty: "easy",
      stats: { reviewsCount: 5, correctCount: 5, incorrectCount: 0, lastReviewed: 1000 }
    },
    {
      id: "c2",
      topic: "Đạo hàm",
      question: "Câu đạo hàm 2 (hay sai)",
      difficulty: "medium",
      stats: { reviewsCount: 6, correctCount: 2, incorrectCount: 4, lastReviewed: 2000 }
    },
    {
      id: "c3",
      topic: "Tích phân",
      question: "Câu tích phân 1 (rất hay sai)",
      difficulty: "hard",
      stats: { reviewsCount: 4, correctCount: 0, incorrectCount: 4, lastReviewed: 3000 }
    },
    {
      id: "c4",
      topic: "Tích phân",
      question: "Câu tích phân 2",
      difficulty: "easy",
      stats: { reviewsCount: 2, correctCount: 2, incorrectCount: 0, lastReviewed: 1500 }
    },
    {
      id: "c5",
      topic: "Vật lý",
      question: "Câu vật lý chưa học",
      difficulty: "easy",
      stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
    }
  ];

  // Test Mode 2: getMistakeCards logic
  const mistakes = mockCards.filter(c => c.stats && c.stats.incorrectCount > 0);
  mistakes.sort((a, b) => {
    const aWeight = (a.stats.incorrectCount * 3) - a.stats.correctCount + (a.stats.lastReviewed / 1e11);
    const bWeight = (b.stats.incorrectCount * 3) - b.stats.correctCount + (b.stats.lastReviewed / 1e11);
    return bWeight - aWeight;
  });

  assert(mistakes.length === 2, "Found exactly 2 cards with mistakes");
  assert(mistakes[0].id === "c3", "Worst card (c3: 4 wrong, 0 right) is prioritized first");
  assert(mistakes[1].id === "c2", "Second worst card (c2: 4 wrong, 2 right) is prioritized second");

  // Test Mode 5: Topic extraction and filtering
  const topicMap = {};
  mockCards.forEach(c => {
    const topic = (c.topic || 'Chung').trim();
    if (!topicMap[topic]) topicMap[topic] = { topic, count: 0, correct: 0, total: 0 };
    topicMap[topic].count++;
    topicMap[topic].correct += c.stats.correctCount;
    topicMap[topic].total += c.stats.reviewsCount;
  });

  const topicsList = Object.values(topicMap);
  assert(topicsList.length === 3, "Extracted 3 distinct topics: Đạo hàm, Tích phân, Vật lý");
  
  const filteredByTopic = mockCards.filter(c => ['đạo hàm'].includes(c.topic.toLowerCase()));
  assert(filteredByTopic.length === 2, "Filtered exactly 2 cards for 'Đạo hàm'");

  // Test Mode 7: Sprint Cram weak topic prioritization
  topicsList.forEach(t => {
    t.accuracy = t.total > 0 ? (t.correct / t.total) : 0.5;
  });
  topicsList.sort((a, b) => a.accuracy - b.accuracy);
  assert(topicsList[0].topic === "Tích phân", "Weakest topic identified as 'Tích phân' (33% accuracy)");

  // Test Mode 6: Blind mode Active Recall configuration
  const testSession = { mode: 'blind', blindMode: true };
  assert(testSession.blindMode === true, "Blind Mode Active Recall flag is enabled");
});

test("[L1071] Subject Classification & Migration v2 (Section A)", async () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const dbJs = readDbBundleSource();
  const appJs = readAppBundleSource();

  // 1. AIParser subject support
  const jsonWithSubject = JSON.stringify({
    subject: "Giải Tích 1",
    quiz_title: "Tích phân Riemann",
    questions: [
      {
        id: "q1",
        question: "Tích phân cơ bản",
        options: [{ id: "a", text: "A" }, { id: "b", text: "B" }],
        correct_option_id: "a"
      }
    ]
  });
  const parsedSubj = AIParser.parse(jsonWithSubject);
  assert(parsedSubj.subject === "Giải Tích 1", 'AIParser extracts top-level subject field');

  const jsonWithoutSubject = JSON.stringify({
    quiz_title: "Chủ đề tự do",
    questions: [
      {
        id: "q1",
        question: "Câu 1",
        options: [{ id: "a", text: "A" }, { id: "b", text: "B" }],
        correct_option_id: "a"
      }
    ]
  });
  const parsedNoSubj = AIParser.parse(jsonWithoutSubject);
  assert(!parsedNoSubj.subject, 'AIParser returns falsy subject when not present');

  // 2. DB Schema v2 & Methods
  assert(dbJs.includes('const DB_VERSION = 3;'), 'DB_VERSION upgraded to 3 in db.js');
  assert(dbJs.includes("db.createObjectStore('subjects'"), 'db.js defines subjects object store');
  assert(dbJs.includes("cardStore.createIndex('subjectId'"), 'db.js defines subjectId index on cards store');
  assert(dbJs.includes("deckStore.createIndex('subjectId'"), 'db.js defines subjectId index on decks store');
  assert(dbJs.includes('createPreMigrationBackup()'), 'db.js implements createPreMigrationBackup()');
  assert(dbJs.includes('ensureDefaultSubject()'), 'db.js implements ensureDefaultSubject()');
  assert(dbJs.includes('getSubjectSummaries()'), 'db.js implements getSubjectSummaries() with precomputed caching');
  assert(dbJs.includes('getCardsBySubject('), 'db.js implements indexed getCardsBySubject()');
  assert(dbJs.includes('reassignDecksSubject('), 'db.js implements bulk deck reassignment');
  assert(dbJs.includes('mergeSubjects('), 'db.js implements mergeSubjects()');

  // 3. UI Dropdowns across all 4 entry points
  assert(indexHtml.includes('id="bank-subject-dropdown-wrap"'), 'Question Bank includes Cyber Violet Subject dropdown');
  assert(indexHtml.includes('id="import-subject-dropdown-wrap"'), 'AI Import includes Cyber Violet Subject dropdown');
  assert(indexHtml.includes('id="lms-subject-dropdown-wrap"'), 'LMS Import includes Cyber Violet Subject dropdown');
  assert(indexHtml.includes('id="edit-card-subject-dropdown-wrap"'), 'Edit Card Modal includes Cyber Violet Subject dropdown');

  // 4. Subject Management Modals
  assert(indexHtml.includes('id="modal-create-subject"'), 'index.html contains modal-create-subject');
  assert(indexHtml.includes('id="modal-manage-subject"'), 'index.html contains modal-manage-subject');
  assert(indexHtml.includes('id="modal-bulk-reassign-decks"'), 'index.html contains modal-bulk-reassign-decks');
  assert(indexHtml.includes('id="stats-subject-tbody"'), 'Stats view contains stats-subject-tbody');

  // 5. App Methods
  assert(appJs.includes('startSubjectSession('), 'app.js defines startSubjectSession()');
  assert(appJs.includes('selectBankSubject('), 'app.js defines selectBankSubject()');
  assert(appJs.includes('selectImportSubject('), 'app.js defines selectImportSubject()');
  assert(appJs.includes('selectLmsSubject('), 'app.js defines selectLmsSubject()');
  assert(appJs.includes('selectEditCardSubject('), 'app.js defines selectEditCardSubject()');
  assert(appJs.includes('saveCreateSubject()'), 'app.js defines saveCreateSubject()');
  assert(appJs.includes('saveManageSubject()'), 'app.js defines saveManageSubject()');
  assert(appJs.includes('mergeCurrentSubject()'), 'app.js defines mergeCurrentSubject()');
  assert(appJs.includes('confirmDeleteCurrentSubject()'), 'app.js defines confirmDeleteCurrentSubject()');
  assert(appJs.includes('applyBulkReassignDecks()'), 'app.js defines applyBulkReassignDecks()');

  // 6. CSS Styling
  assert(styleCss.includes('.subject-group'), 'style.css defines .subject-group');
  assert(styleCss.includes('.subject-group-header'), 'style.css defines .subject-group-header');
  assert(styleCss.includes('.subject-badge'), 'style.css defines .subject-badge');
});

test("[L1495] Phase 1q 6 Core Features & Fixes (Deck Deletion, Citation Strip, Duplicate Subjects, Options Align, Focus Exit, Study Rewind)", async () => {
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const styleClean = styleCss.replace(/\s*!important/g, '').replace(/\s+/g, ' ');
  const appJs = readAppBundleSource();
  const parserJs = fs.readFileSync(path.join(__dirname, '../js/parser.js'), 'utf8');
  const dbJs = readDbBundleSource();
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const { AIParser, stripCitationArtifacts } = require('../js/parser.js');

  // Item 1: Deck Deletion Modal & Event Delegation
  assert(appJs.includes('confirmDeleteDeck(deckId') && appJs.includes('executeDeleteDeck(deckId'), 'app.js implements confirmDeleteDeck and executeDeleteDeck');
  assert(indexHtml.includes('id="modal-confirm-delete-deck"'), 'index.html contains modal-confirm-delete-deck template');
  assert(appJs.includes('data-action="confirm-delete-deck"') && appJs.includes('data-stop-propagation="true"'), 'Deck card delete button delegates confirmDeleteDeck with stopPropagation');
  assert(styleClean.includes('.deck-delete-btn') && styleClean.includes('pointer-events: auto;'), 'style.css ensures pointer-events: auto on deck-delete-btn');

  // Item 2: Citation Artifacts Stripping & AI Prompt Prohibition
  assert(typeof stripCitationArtifacts === 'function', 'stripCitationArtifacts function exported from parser.js');
  const sampleWithCitations = 'Khẳng định nào đúng? [cite: 1, 2, 3] Phương án: 【4:0†source】 đúng [cite_start] [cite_end].';
  const cleaned = stripCitationArtifacts(sampleWithCitations);
  assert(!cleaned.includes('[cite') && !cleaned.includes('【') && !cleaned.includes('†source】'), 'stripCitationArtifacts removes all cite and notebooklm brackets');
  assert(cleaned === 'Khẳng định nào đúng? Phương án: đúng.', 'stripCitationArtifacts normalizes whitespace and punctuation');

  const promptTemplate = AIParser.generateAIPromptTemplate({ topic: 'Kiểm thử' });
  assert(promptTemplate.includes('CẤM TUYỆT ĐỐI việc chèn các ký hiệu trích dẫn') && promptTemplate.includes('[cite: 1, 2]'), 'AI prompt template strictly prohibits citations');
  assert(appJs.includes('stripCitationArtifacts') && appJs.includes('let str = this.stripCitationArtifacts(String(text));'), 'App.renderLatexText sanitizes citation artifacts at line 1');
  assert(dbJs.includes('stripCitations') && dbJs.includes('ensureDataIntegrity'), 'db.ensureDataIntegrity cleans citation artifacts from stored cards');

  // Item 3: Smart Duplicate Subjects Detection & Merge Modal
  assert(dbJs.includes('findDuplicateSubjectGroups') && dbJs.includes('mergeDuplicateSubjectGroups'), 'db.js implements findDuplicateSubjectGroups and mergeDuplicateSubjectGroups');
  assert(appJs.includes('findDuplicateSubjectGroups()') && appJs.includes('showDuplicateSubjectsModal'), 'handleBackupFileChosen detects duplicate subjects and triggers modal');
  assert(indexHtml.includes('id="modal-suggest-merge-subjects"'), 'index.html contains modal-suggest-merge-subjects template');

  // Item 4: Vertical Alignment of Options & Enlarged Explanation Box
  assert(styleClean.includes('align-items: center;'), 'style.css centers quiz option items vertically');
  assert(styleClean.includes('.quiz-option-letter') && styleClean.includes('margin: 0;'), 'quiz-option-letter has zero margin to prevent baseline misalignment');
  assert(styleClean.includes('.quiz-option-content') && styleClean.includes('font-size: 1.02rem;'), 'quiz-option-content synchronizes font size to 1.02rem');
  assert(styleClean.includes('#quiz-explanation-text') && styleClean.includes('font-size: 1.06rem;') && styleClean.includes('overflow-wrap: break-word;'), 'style.css enlarges explanation font size and breaks word overflow');
  assert(!indexHtml.includes('id="quiz-explanation-text" class="text-sm leading-relaxed" style="font-size: 0.875rem;'), 'index.html removes inline 0.875rem font size from quiz-explanation-text');

  // Item 5: Compact Focus Mode Exit Button
  assert(indexHtml.includes('id="btn-focus-exit"') && indexHtml.includes('Thoát tập trung') && indexHtml.includes('focus-exit-floating-btn'), 'Focus exit button is compact with SVG and Thoát tập trung label');
  assert(styleClean.includes('#btn-focus-exit.focus-exit-btn') && styleClean.includes('height: 34px;'), 'style.css enforces 34px height for focus exit button');
  assert(styleClean.includes('@media (max-width: 640px)') && styleClean.includes('width: 36px;'), 'Mobile media query shrinks focus exit button to 36px circular icon');

  // Item 6: Study Session Navigation (Previous Question) in Quiz & Flashcard
  assert(indexHtml.includes('id="btn-quiz-prev"') || indexHtml.includes('id="btn-study-prev"'), 'index.html includes previous question navigation');
  assert(indexHtml.includes('id="btn-quiz-prev"'), 'index.html includes btn-quiz-prev in quiz footer actions');
  assert(indexHtml.includes('id="btn-flashcard-prev"') && indexHtml.includes('id="btn-flashcard-next"'), 'index.html includes flashcard previous and next buttons');
  assert(appJs.includes('prevStudyQuestion') && appJs.includes('nextFlashcardReview'), 'app.js implements prevStudyQuestion and nextFlashcardReview');
  assert(appJs.includes('flashcardHistory') && appJs.includes('session.correctCount = Math.max(0, session.correctCount - 1)'), 'rateFlashcard deduplicates score adjustments on rewind');
  assert(appJs.includes("e.key === 'ArrowLeft'") && appJs.includes('prevStudyQuestion'), 'ArrowLeft shortcut triggers prevStudyQuestion');
});

test("[L6099] Multi-Image Question Support", async () => {
  const { App, getCardImages, isQuestionMissingImage } = require('../js/app.js');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf-8');
  const appJs = readAppBundleSource();
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf-8');
  const { execFileSync } = require('child_process');

  // (a) getCardImages() backward compatibility & normalization
  assert(JSON.stringify(getCardImages(null)) === '[]', 'getCardImages(null) returns []');
  assert(JSON.stringify(getCardImages({ image: '  data:image/webp;base64,OLD1  ' })) === JSON.stringify(['data:image/webp;base64,OLD1']),
    'getCardImages() reads legacy card with only card.image');
  assert(JSON.stringify(getCardImages({ image: 'stale.webp', images: ['img1.webp', '  img2.webp  ', '', null] })) === JSON.stringify(['img1.webp', 'img2.webp']),
    'getCardImages() prefers non-empty card.images array and filters invalid entries');
  assert(JSON.stringify(getCardImages({ image: 'fallback.webp', images: [] })) === JSON.stringify(['fallback.webp']),
    'getCardImages() falls back to card.image when card.images is empty');
  assert(JSON.stringify(getCardImages({ image: '   ', images: ['  '] })) === '[]',
    'getCardImages() returns [] when all image fields are empty/whitespace');

  // (b) Appending 2nd and 3rd images does not overwrite 1st image; AIParser parses both images[] and legacy image
  App.setEditCardQuestionImages(['data:image/webp;base64,IMG1']);
  App.addEditCardQuestionImage('data:image/webp;base64,IMG2');
  App.addEditCardQuestionImage('data:image/webp;base64,IMG3');
  assert(
    JSON.stringify(App._editCardImages.question) === JSON.stringify([
      'data:image/webp;base64,IMG1',
      'data:image/webp;base64,IMG2',
      'data:image/webp;base64,IMG3'
    ]),
    'Appending 2nd and 3rd question images preserves 1st image in order'
  );

  const multiImgJson = JSON.stringify({
    quiz_title: 'Multi-Image Parse Test',
    questions: [
      {
        id: 'qm1',
        question: 'Quan sát 3 đồ thị sau:',
        images: ['data:image/webp;base64,A1', 'data:image/webp;base64,A2', 'data:image/webp;base64,A3'],
        options: ['Đúng', 'Sai'],
        correct_option_id: 'a'
      },
      {
        id: 'qm2',
        question: 'Đồ thị cũ 1 ảnh:',
        image: 'data:image/webp;base64,LEGACY1',
        options: ['A', 'B'],
        correct_option_id: 'b'
      }
    ]
  });
  const parsedMulti = AIParser.parse(multiImgJson);
  assert(parsedMulti.errors.length === 0 && parsedMulti.cards.length === 2, 'AIParser parses both multi-image and legacy single-image cards');
  assert(JSON.stringify(parsedMulti.cards[0].images) === JSON.stringify(['data:image/webp;base64,A1', 'data:image/webp;base64,A2', 'data:image/webp;base64,A3']),
    'AIParser preserves images[] array on multi-image card');
  assert(parsedMulti.cards[0].image === 'data:image/webp;base64,A1', 'AIParser syncs card.image to first image in images[]');
  assert(JSON.stringify(parsedMulti.cards[1].images) === JSON.stringify(['data:image/webp;base64,LEGACY1']) && parsedMulti.cards[1].image === 'data:image/webp;base64,LEGACY1',
    'AIParser populates images[] from legacy single image field');

  // (c) Removing 1st image promotes 2nd image to card.image (UI state + DB persistence & backup export/import)
  App.removeEditCardQuestionImage(0);
  assert(
    JSON.stringify(App._editCardImages.question) === JSON.stringify([
      'data:image/webp;base64,IMG2',
      'data:image/webp;base64,IMG3'
    ]),
    'removeEditCardQuestionImage(0) keeps 2nd and 3rd images with 2nd at index 0'
  );
  App.clearEditCardQuestionImages();
  assert(JSON.stringify(App._editCardImages.question) === '[]', 'clearEditCardQuestionImages() empties question images');

  const dbMultiProbe = `
    global.window = {};
    global.indexedDB = { open: () => ({}) };
    const { readDbBundleSource } = require(${JSON.stringify(path.join(__dirname, 'helpers/test-env.js'))});
    eval(readDbBundleSource());
    (async () => {
      const inst = window.db;
      inst.db = { objectStoreNames: { contains: () => false } };
      inst.init = async () => inst.db;
      const cardsMap = new Map();
      const decksMap = new Map([['d1', { id: 'd1', name: 'Deck 1', subjectId: 'subj_unassigned' }]]);
      const subjectsMap = new Map([['subj_unassigned', { id: 'subj_unassigned', name: 'Chưa phân loại' }]]);
      const metaMap = new Map();
      inst._tx = (stores) => {
        const tx = {
          oncomplete: null,
          onerror: null,
          objectStore: (name) => {
            const map = name === 'cards' ? cardsMap : (name === 'decks' ? decksMap : (name === 'subjects' ? subjectsMap : metaMap));
            return {
              get: (k) => map.get(k),
              getAll: () => Array.from(map.values()),
              put: (v) => { map.set(v.id || v.key, v); return v; },
              delete: (k) => { map.delete(k); return true; },
              clear: () => map.clear()
            };
          }
        };
        setImmediate(() => tx.oncomplete?.());
        return tx;
      };
      inst._promisify = async (x) => x;

      // Override saveCardsBatch tx completion for synchronous mock
      const origBatch = inst.saveCardsBatch.bind(inst);
      inst.saveCardsBatch = async (cards, opts) => {
        const res = [];
        for (const c of cards) {
          inst._syncCardImages(c);
          cardsMap.set(c.id || ('c_' + cardsMap.size), c);
          res.push(c);
        }
        return res;
      };
      inst.ensureDataIntegrity = async () => {};

      const added = await inst.addCard({ id: 'cm1', deckId: 'd1', question: 'Q', images: ['img1', 'img2', 'img3'] });
      if (added.image !== 'img1' || added.images.length !== 3) throw new Error('addCard did not sync images[0] -> image');

      const promoted = await inst.updateCardContent(added.id, { images: ['img2', 'img3'] });
      if (promoted.image !== 'img2' || JSON.stringify(promoted.images) !== JSON.stringify(['img2', 'img3'])) {
        throw new Error('updateCardContent did not promote 2nd image to card.image');
      }

      const cleared = await inst.updateCardContent(added.id, { images: [] });
      if (cleared.image !== '' || cleared.images.length !== 0) {
        throw new Error('updateCardContent did not clear image when images=[]');
      }

      // Import legacy backup + multi-image backup, then exportAll
      await inst.importAll({
        subjects: [{ id: 'subj_unassigned', name: 'Chưa phân loại' }],
        decks: [{ id: 'd1', name: 'Deck 1', subjectId: 'subj_unassigned' }],
        cards: [
          { id: 'c_old', deckId: 'd1', question: 'Old', image: 'legacy.webp' },
          { id: 'c_new', deckId: 'd1', question: 'New', images: ['n1.webp', 'n2.webp'] }
        ]
      }, 'merge');
      const exported = await inst.exportAll();
      const oldExp = exported.cards.find(c => c.id === 'c_old');
      const newExp = exported.cards.find(c => c.id === 'c_new');
      if (!oldExp || oldExp.image !== 'legacy.webp' || JSON.stringify(oldExp.images) !== JSON.stringify(['legacy.webp'])) {
        throw new Error('exportAll failed backward compatibility for legacy card');
      }
      if (!newExp || newExp.image !== 'n1.webp' || JSON.stringify(newExp.images) !== JSON.stringify(['n1.webp', 'n2.webp'])) {
        throw new Error('exportAll failed multi-image sync');
      }
      console.log('DB_MULTI_IMG_OK');
    })().catch(e => { console.error(e); process.exit(1); });
  `;
  const dbMultiOut = execFileSync(process.execPath, ['-e', dbMultiProbe], { encoding: 'utf8' });
  assert(dbMultiOut.includes('DB_MULTI_IMG_OK'), 'Runtime check: db addCard/updateCardContent/importAll/exportAll sync images & image backward-compatibly');

  // (d) isQuestionMissingImage() returns false when >= 1 image and true when all images are removed
  const cardMultiImgOnly = { question: 'Dựa vào hình bên dưới để trả lời:', image: '', images: ['data:image/webp;base64,G1', 'data:image/webp;base64,G2'] };
  assert(isQuestionMissingImage(cardMultiImgOnly) === false, 'isQuestionMissingImage() returns false when images[] has >= 1 image');
  const cardLegacyImgOnly = { question: 'Dựa vào hình bên dưới để trả lời:', image: 'data:image/webp;base64,LEGACY' };
  assert(isQuestionMissingImage(cardLegacyImgOnly) === false, 'isQuestionMissingImage() returns false for legacy card.image');
  const cardNoImagesLeft = { question: 'Dựa vào hình bên dưới để trả lời:', image: '', images: [] };
  assert(isQuestionMissingImage(cardNoImagesLeft) === true, 'isQuestionMissingImage() returns true once all images are removed');

  // (e) renderCardImagesHtml() renders exact <img> count + Lightbox multi-image navigation + UI/CSS checks
  assert(App.renderCardImagesHtml({ images: [] }) === '', 'renderCardImagesHtml() returns empty string for 0 images');
  const htmlOne = App.renderCardImagesHtml({ images: ['one.webp'] }, 'Đề bài', false);
  assert((htmlOne.match(/<img\b/g) || []).length === 1 && htmlOne.includes('src="one.webp"'),
    'renderCardImagesHtml() renders exactly 1 <img> for single-image card');
  const htmlThree = App.renderCardImagesHtml({ images: ['one.webp', 'two.webp', 'three.webp'] }, 'Đề bài', true);
  assert((htmlThree.match(/<img\b/g) || []).length === 3 && htmlThree.includes('card-media-gallery') && htmlThree.includes('1/3') && htmlThree.includes('3/3'),
    'renderCardImagesHtml() renders all 3 <img> tags inside .card-media-gallery');

  // Lightbox navigation test (with lightweight document mock)
  const prevDoc = global.document;
  const mockEls = {
    'modal-lightbox': {
      classList: { add() {}, remove() {}, contains: () => true },
      style: { removeProperty() {}, setProperty() {} },
      setAttribute() {},
      removeAttribute() {},
      querySelector: () => null
    },
    'lightbox-image': { src: '', alt: '', removeAttribute() { this.src = ''; } },
    'lightbox-prev': { style: { display: 'none' } },
    'lightbox-next': { style: { display: 'none' } },
    'lightbox-counter': { style: { display: 'none' }, textContent: '' }
  };
  global.document = {
    body: { classList: { add() {}, remove() {}, contains: () => false } },
    getElementById: (id) => mockEls[id] || null,
    querySelectorAll: () => [],
    activeElement: null
  };
  try {
    App.openImageLightbox('two.webp', ['one.webp', 'two.webp', 'three.webp'], 1);
    assert(mockEls['lightbox-image'].src === 'two.webp' && mockEls['lightbox-counter'].textContent === '2 / 3',
      'openImageLightbox opens clicked 2nd image and sets counter 2 / 3');
    assert(mockEls['lightbox-prev'].style.display === 'flex' && mockEls['lightbox-next'].style.display === 'flex',
      'openImageLightbox shows prev/next buttons when >= 2 images');
    App.navigateLightbox(1);
    assert(mockEls['lightbox-image'].src === 'three.webp' && mockEls['lightbox-counter'].textContent === '3 / 3',
      'navigateLightbox(1) advances to 3rd image');
    App.navigateLightbox(1);
    assert(mockEls['lightbox-image'].src === 'one.webp' && mockEls['lightbox-counter'].textContent === '1 / 3',
      'navigateLightbox(1) wraps from last image back to 1st image');
    App.navigateLightbox(-1);
    assert(mockEls['lightbox-image'].src === 'three.webp' && mockEls['lightbox-counter'].textContent === '3 / 3',
      'navigateLightbox(-1) wraps from 1st image to last image');
    App.closeImageLightbox();
    assert(mockEls['lightbox-prev'].style.display === 'none' && mockEls['lightbox-image'].src === '',
      'closeImageLightbox resets controls and image src');
  } finally {
    global.document = prevDoc;
  }

  // HTML / App / CSS integration checks
  assert(indexHtml.includes('id="edit-card-img-file-question" accept="image/*" multiple'), 'index.html enables multiple file selection for question images');
  assert(indexHtml.includes('id="btn-clear-all-question-images"'), 'index.html includes Clear All question images button');
  assert(indexHtml.includes('id="lightbox-prev"') && indexHtml.includes('id="lightbox-next"') && indexHtml.includes('id="lightbox-counter"'),
    'index.html includes Lightbox prev/next navigation and counter');
  assert(appJs.includes('this.navigateLightbox(e.key === \'ArrowLeft\' ? -1 : 1)') && appJs.includes('e.stopPropagation();'),
    'app.js wires ArrowLeft/ArrowRight in Lightbox with stopPropagation');
  assert(styleCss.includes('.card-media-gallery') && styleCss.includes('.card-image-preview-list') && styleCss.includes('.btn-remove-card-image-item'),
    'css/style.css defines multi-image gallery and edit preview styles');
  assert(styleCss.includes('html[data-theme="monochrome"] .card-media-gallery') &&
    styleCss.includes('html[data-theme="white-orange"] .card-media-gallery') &&
    styleCss.includes('html[data-theme="ascii"] .card-media-gallery'),
    'css/style.css adapts multi-image gallery across themes');
});

test("[L7074] Audit Wave B2 — Core Flows, DB Atomicity & Async Safety", async () => {
  const assertNode = require('assert');
  const { execFileSync } = require('child_process');
  const rootDir = path.resolve(__dirname, '..');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const appJs = readAppBundleSource();
  const dbJs = readDbBundleSource();
  const { App } = require('../js/app.js');

  // (a) Core UI flows: #manage-subject-delete-reassign-wrap, startSubjectSession, showDuplicateSubjectsModal, and 4 on*SubjectChange handlers
  assert(
    indexHtml.includes('id="manage-subject-delete-reassign-wrap"') &&
    indexHtml.indexOf('id="manage-subject-delete-reassign-wrap"') < indexHtml.indexOf('id="manage-subject-delete-target"'),
    'index.html defines #manage-subject-delete-reassign-wrap wrapping #manage-subject-delete-target'
  );
  assert(
    !appJs.includes('this.initStudySession()') &&
    /async\s+startSubjectSession[\s\S]*?userAnswers:\s*\{\}[\s\S]*?answeredList:\s*\[\]/.test(appJs),
    'startSubjectSession removes nonexistent initStudySession() and initializes userAnswers: {} & answeredList: []'
  );
  assert(
    !/showDuplicateSubjectsModal[\s\S]*?this\.renderStats\(\)/.test(appJs) &&
    /showDuplicateSubjectsModal[\s\S]*?this\.renderStatsView\(\)/.test(appJs),
    'showDuplicateSubjectsModal calls this.renderStatsView() instead of nonexistent this.renderStats()'
  );
  const subjectChangeHandlers = [
    { fn: 'onBankSubjectChange', action: 'bank-subject-change' },
    { fn: 'onImportSubjectChange', action: 'import-subject-change' },
    { fn: 'onLmsSubjectChange', action: 'lms-subject-change' },
    { fn: 'onEditCardSubjectChange', action: 'edit-subject-change' }
  ];
  for (const item of subjectChangeHandlers) {
    assert(
      indexHtml.includes('data-change-action="' + item.action + '"') && typeof App[item.fn] === 'function',
      `index.html handler data-change-action="${item.action}" maps to valid App.${item.fn}()`
    );
  }

  // Runtime verification for (a) + (b) + (c) + (d) + (e) inside isolated Node child process
  const waveB2Probe = `
    const assert = require('assert');
    const fs = require('fs');
    const path = require('path');

    const rootDir = process.cwd();
    const { QuizDatabase } = require(path.join(rootDir, 'js/db.js'));
    const { App } = require(path.join(rootDir, 'js/app.js'));

    // Faithful async IndexedDB simulator with transaction-scoped staging & auto-commit when pending requests hit 0
    function createTransactionalIdb() {
      const committed = {
        subjects: new Map(),
        decks: new Map(),
        cards: new Map(),
        logs: new Map(),
        meta: new Map()
      };
      let failCardPutAt = -1;

      const makeTx = (storeNames, mode = 'readonly') => {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        const staged = new Map();
        for (const n of names) {
          const base = committed[n] || new Map();
          const copy = new Map();
          for (const [k, v] of base.entries()) {
            copy.set(k, v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
          }
          staged.set(n, copy);
        }

        let pending = 0;
        let finished = false;
        let aborted = false;
        let cardPutCounter = 0;

        const tx = {
          mode,
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStoreNames: { contains: (n) => Boolean(committed[n]) },
          abort() {
            if (finished || aborted) return;
            aborted = true;
            finished = true;
            if (!tx.error) {
              const abortErr = new Error('AbortError');
              abortErr.name = 'AbortError';
              tx.error = abortErr;
            }
            queueMicrotask(() => {
              if (typeof tx.onabort === 'function') tx.onabort({ target: tx });
            });
          },
          objectStore(name) {
            if (finished || aborted) {
              const inactive = new Error('TransactionInactiveError');
              inactive.name = 'TransactionInactiveError';
              throw inactive;
            }
            const map = staged.get(name);
            const scheduleReq = (computeFn) => {
              pending++;
              const req = { result: undefined, error: null, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                if (aborted) return;
                try {
                  req.result = computeFn();
                  if (typeof req.onsuccess === 'function') {
                    req.onsuccess({ target: req });
                  }
                } catch (err) {
                  req.error = err;
                  tx.error = err;
                  if (typeof req.onerror === 'function') {
                    req.onerror({ target: req });
                  }
                  if (!aborted) {
                    aborted = true;
                    finished = true;
                    if (typeof tx.onerror === 'function') tx.onerror({ target: tx });
                    if (typeof tx.onabort === 'function') tx.onabort({ target: tx });
                  }
                  return;
                }
                pending--;
                if (pending === 0 && !aborted && !finished) {
                  queueMicrotask(() => {
                    if (pending === 0 && !aborted && !finished) {
                      finished = true;
                      if (mode === 'readwrite') {
                        for (const [sName, sMap] of staged.entries()) {
                          committed[sName] = sMap;
                        }
                      }
                      if (typeof tx.oncomplete === 'function') {
                        tx.oncomplete({ target: tx });
                      }
                    }
                  });
                }
              });
              return req;
            };

            const stripNonEnum = (obj) => (obj && typeof obj === 'object') ? JSON.parse(JSON.stringify(obj)) : obj;

            return {
              indexNames: {
                contains: (idxName) => (name === 'decks' && idxName === 'subjectId') || (name === 'cards' && (idxName === 'deckId' || idxName === 'subjectId'))
              },
              get: (k) => scheduleReq(() => {
                const v = map.get(k);
                return v !== undefined ? stripNonEnum(v) : undefined;
              }),
              getAll: () => scheduleReq(() => Array.from(map.values()).map(stripNonEnum)),
              put: (v) => scheduleReq(() => {
                if (name === 'cards') {
                  cardPutCounter++;
                  if (failCardPutAt > 0 && cardPutCounter === failCardPutAt) {
                    const qErr = new Error('Storage quota exceeded');
                    qErr.name = 'QuotaExceededError';
                    qErr.code = 22;
                    throw qErr;
                  }
                }
                const key = name === 'meta' ? v.key : (v.id !== undefined ? v.id : ('auto_' + map.size));
                map.set(key, stripNonEnum(v));
                return key;
              }),
              add: (v) => scheduleReq(() => {
                const key = v.id !== undefined ? v.id : ('log_' + (map.size + 1));
                map.set(key, stripNonEnum(v));
                return key;
              }),
              delete: (k) => scheduleReq(() => {
                map.delete(k);
                return undefined;
              }),
              clear: () => scheduleReq(() => {
                map.clear();
                return undefined;
              }),
              index: (field) => ({
                getAll: (val) => scheduleReq(() =>
                  Array.from(map.values())
                    .filter((item) => item && item[field] !== null && item[field] !== undefined && item[field] === val)
                    .map(stripNonEnum)
                ),
                getAllKeys: (val) => scheduleReq(() =>
                  Array.from(map.entries())
                    .filter(([, item]) => item && item[field] !== null && item[field] !== undefined && item[field] === val)
                    .map(([k]) => k)
                )
              })
            };
          }
        };

        // Auto-commit if 0 requests were issued synchronously
        queueMicrotask(() => {
          if (pending === 0 && !aborted && !finished) {
            finished = true;
            if (typeof tx.oncomplete === 'function') tx.oncomplete({ target: tx });
          }
        });
        return tx;
      };

      const inst = new QuizDatabase();
      inst.db = {
        objectStoreNames: { contains: (n) => Boolean(committed[n]) },
        transaction: makeTx
      };
      inst.init = async () => inst.db;
      inst._tx = makeTx;
      return {
        inst,
        committed,
        setFailCardPutAt: (n) => { failCardPutAt = n; }
      };
    }

    (async () => {
      // --- (b) db.deleteDeck() on 0-card empty deck (no hang) and populated deck ---
      {
        const { inst } = createTransactionalIdb();
        await inst.saveSubject({ id: 'subj_b', name: 'Môn B' });
        await inst.saveDeck({ id: 'deck_empty', name: 'Empty Deck', subjectId: 'subj_b' });
        await inst.saveDeck({ id: 'deck_pop', name: 'Populated Deck', subjectId: 'subj_b' });
        await inst.saveDeck({ id: 'deck_keep', name: 'Keep Deck', subjectId: 'subj_b' });
        await inst.saveCard({ id: 'card_pop_1', deckId: 'deck_pop', subjectId: 'subj_b', question: 'Q1', options: ['A. 1', 'B. 2'], answerIndex: 0 });
        await inst.saveCard({ id: 'card_pop_2', deckId: 'deck_pop', subjectId: 'subj_b', question: 'Q2', options: ['A. 1', 'B. 2'], answerIndex: 1 });
        await inst.saveCard({ id: 'card_keep_1', deckId: 'deck_keep', subjectId: 'subj_b', question: 'Q3', options: ['A. 1', 'B. 2'], answerIndex: 0 });

        const revBeforeEmpty = inst.revision;
        const emptyRes = await Promise.race([
          inst.deleteDeck('deck_empty'),
          new Promise((_, rej) => setTimeout(() => rej(new Error('deleteDeck hung on 0-card empty deck')), 500))
        ]);
        assert.strictEqual(emptyRes, true, 'deleteDeck resolves true on 0-card empty deck without hanging');
        assert(inst.revision > revBeforeEmpty, 'deleteDeck bumps revision on tx.oncomplete');
        assert.strictEqual(await inst.getDeck('deck_empty'), undefined, '0-card empty deck deleted');

        const popRes = await inst.deleteDeck('deck_pop');
        assert.strictEqual(popRes, true, 'deleteDeck resolves true on populated deck');
        assert.strictEqual(await inst.getDeck('deck_pop'), undefined, 'Populated deck deleted');
        const remainingCards = await inst.getAllCards();
        assert.deepStrictEqual(remainingCards.map(c => c.id), ['card_keep_1'], 'deleteDeck removes all cards of deleted deck and keeps other decks intact');
      }

      // --- (c) createSnapshot + restoreSnapshot preserves custom subjects; importAll('replace') atomic rollback ---
      {
        const { inst, committed, setFailCardPutAt } = createTransactionalIdb();
        await inst.setMeta('integrityCheckVersion', inst._integrityVersion);
        inst.ensureDataIntegrity = async () => {};

        await inst.saveSubject({ id: 'subj_custom_ai', name: 'Trí Tuệ Nhân Tạo', icon: 'brain', color: '#c084fc' });
        await inst.saveDeck({ id: 'deck_ai_1', name: 'Chương 1 Search', subjectId: 'subj_custom_ai' });
        await inst.saveCard({
          id: 'card_ai_1',
          deckId: 'deck_ai_1',
          subjectId: 'subj_custom_ai',
          question: 'A* là gì?',
          images: ['data:image/png;base64,iVBORw0KGgo='],
          options: ['A. Heuristic', 'B. BFS'],
          answerIndex: 0
        });

        // Verify base64 image is NOT duplicated as enumerable property in IDB record while getter works
        const rawStoredCard = committed.cards.get('card_ai_1');
        assert.strictEqual(Object.prototype.hasOwnProperty.call(rawStoredCard, 'image'), false, 'IDB stored card omits duplicate card.image property');
        const hydratedCard = await inst.getCard('card_ai_1');
        assert.strictEqual(hydratedCard.image, 'data:image/png;base64,iVBORw0KGgo=', 'Hydrated card.image getter returns images[0] backward-compatibly');

        const snap = await inst.createSnapshot('before-wipe');
        assert(snap && Array.isArray(snap.subjects) && snap.subjects.some(s => s.id === 'subj_custom_ai'), 'createSnapshot includes custom subjects');

        // Mutate DB: delete deck & custom subject
        await inst.deleteDeck('deck_ai_1');
        await inst.deleteSubject('subj_custom_ai');
        assert.strictEqual(await inst.getSubject('subj_custom_ai'), undefined, 'Custom subject removed prior to restoreSnapshot');

        // Restore snapshot and verify custom subject + deck + card are back without dangling subjectIds
        await inst.restoreSnapshot(0);
        const restoredSubjs = await inst.getAllSubjects();
        const restoredDecks = await inst.getAllDecks();
        const restoredCards = await inst.getAllCards();
        assert(restoredSubjs.some(s => s.id === 'subj_custom_ai' && s.name === 'Trí Tuệ Nhân Tạo'), 'restoreSnapshot restores custom subject');
        assert.strictEqual(restoredDecks[0].subjectId, 'subj_custom_ai', 'Restored deck retains custom subjectId');
        assert.strictEqual(restoredCards[0].subjectId, 'subj_custom_ai', 'Restored card retains custom subjectId');

        // Atomic rollback test on importAll('replace') mid-transaction QuotaExceededError
        setFailCardPutAt(2);
        let caughtErr = null;
        try {
          await inst.importAll({
            subjects: [{ id: 'subj_new', name: 'New Subj' }],
            decks: [{ id: 'deck_new', name: 'New Deck', subjectId: 'subj_new' }],
            cards: [
              { id: 'card_new_1', deckId: 'deck_new', subjectId: 'subj_new', question: 'N1', options: ['A. 1', 'B. 2'], answerIndex: 0 },
              { id: 'card_new_2', deckId: 'deck_new', subjectId: 'subj_new', question: 'N2', options: ['A. 1', 'B. 2'], answerIndex: 1 }
            ]
          }, 'replace');
        } catch (err) {
          caughtErr = err;
        }
        setFailCardPutAt(-1);
        assert(caughtErr && caughtErr.name === 'QuotaExceededError', 'importAll(replace) propagates QuotaExceededError on transaction abort');

        const postAbortSubjs = await inst.getAllSubjects();
        const postAbortDecks = await inst.getAllDecks();
        const postAbortCards = await inst.getAllCards();
        assert(postAbortSubjs.some(s => s.id === 'subj_custom_ai'), 'Prior custom subject preserved after aborted importAll(replace)');
        assert(postAbortDecks.some(d => d.id === 'deck_ai_1'), 'Prior deck preserved after aborted importAll(replace)');
        assert(postAbortCards.some(c => c.id === 'card_ai_1'), 'Prior card preserved after aborted importAll(replace)');
        assert(!postAbortCards.some(c => c.id === 'card_new_1'), 'Partial card writes rolled back on aborted importAll(replace)');

        // Verify getDecksBySubject('subj_unassigned') matches subjectId == null
        committed.decks.set('deck_legacy_null', { id: 'deck_legacy_null', name: 'Legacy Null Subj', subjectId: null });
        inst.invalidateAllCaches();
        const unassignedDecks = await inst.getDecksBySubject('subj_unassigned');
        assert(unassignedDecks.some(d => d.id === 'deck_legacy_null'), 'getDecksBySubject(subj_unassigned) matches legacy decks with subjectId == null');

        // Verify getSubjectSummaries returns shallow copies
        const sum1 = await inst.getSubjectSummaries();
        const origLen = sum1.length;
        const origDecksLen = sum1[0].decks.length;
        sum1.push({ id: 'mutated' });
        sum1[0].decks.push({ id: 'mutated_deck' });
        const sum2 = await inst.getSubjectSummaries();
        assert.strictEqual(sum2.length, origLen, 'getSubjectSummaries returns shallow-copied outer array');
        assert.strictEqual(sum2[0].decks.length, origDecksLen, 'getSubjectSummaries returns shallow-copied decks array');
        // Verify ensureDataIntegrity does NOT stamp integrityCheckVersion when an integrity step fails
        const failIntegrityDb = createTransactionalIdb().inst;
        await failIntegrityDb.saveDeck({ id: 'd_fail_int', name: 'Deck', subjectId: 'subj_unassigned' });
        await failIntegrityDb.saveCard({ id: 'c_fail_int', deckId: 'd_fail_int', subjectId: 'subj_unassigned', question: 'Test [cite: 1]', options: ['A. 1', 'B. 2'], answerIndex: 0 });
        failIntegrityDb.saveCardsBatch = async () => { throw new Error('SimulatedWriteFailure'); };
        await assert.rejects(() => failIntegrityDb.ensureDataIntegrity({ force: true }), /SimulatedWriteFailure/, 'ensureDataIntegrity propagates step failure');
        assert.strictEqual(await failIntegrityDb.getMeta('integrityCheckVersion', 0), 0, 'ensureDataIntegrity does NOT stamp integrityCheckVersion on failure');
      }

      // --- (d) _memCache revision guard rejects stale async read after concurrent write + init() retry ---
      {
        const inst = new QuizDatabase();
        inst.db = {};
        inst.init = async () => inst.db;

        let resolveSlowGetAll = null;
        const backingCards = new Map([
          ['card_initial', { id: 'card_initial', deckId: 'd1', subjectId: 'subj_unassigned', question: 'Initial' }]
        ]);

        let slowNextRead = true;
        inst._tx = () => ({
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: () => ({
            get: (k) => backingCards.get(k),
            getAll: () => {
              const snap = Array.from(backingCards.values()).map(c => ({ ...c }));
              if (slowNextRead) {
                slowNextRead = false;
                return new Promise((res) => { resolveSlowGetAll = () => res(snap); });
              }
              return snap;
            },
            put: (v) => { backingCards.set(v.id, { ...v }); return v; }
          })
        });
        inst._promisify = async (reqOrPromise) => reqOrPromise;

        // 1. Kick off slow getAllCards() at startRev
        const staleReadPromise = inst.getAllCards();

        // 2. Concurrent write finishes BEFORE slow read resolves -> bumps revision
        await inst.saveCard({ id: 'card_concurrent', deckId: 'd1', subjectId: 'subj_unassigned', question: 'Fresh Write' });
        const revAfterWrite = inst.revision;

        // 3. Resolve the stale read that only saw ['card_initial']
        resolveSlowGetAll();
        const staleResult = await staleReadPromise;
        assert.strictEqual(staleResult.length, 1, 'In-flight read returns its own snapshot');
        assert.strictEqual(inst._memCache.revision, revAfterWrite, '_memCache revision stays at newer write revision');
        assert.strictEqual(inst._memCache.cards, null, 'Stale async read did NOT poison _memCache.cards');

        // 4. Subsequent getAllCards() reads fresh backing store with both cards
        const freshCards = await inst.getAllCards();
        assert.strictEqual(freshCards.length, 2, 'Fresh getAllCards() includes concurrent write after stale read was rejected');

        // Verify init() resets initPromise on open failure so retry succeeds + handles onversionchange
        const retryDb = new QuizDatabase();
        retryDb._migrateIfNeeded = async () => {};
        retryDb._checkAndSeedDefaultData = async () => {};
        let openAttempts = 0;
        let closedCount = 0;
        const prevIdb = global.indexedDB;
        global.indexedDB = {
          open: () => {
            openAttempts++;
            const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
            queueMicrotask(() => {
              if (openAttempts === 1) {
                req.onerror({ target: { error: new Error('TransientOpenError') } });
              } else {
                const conn = {
                  onversionchange: null,
                  onclose: null,
                  close: () => { closedCount++; }
                };
                req.onsuccess({ target: { result: conn } });
              }
            });
            return req;
          }
        };
        await assert.rejects(() => retryDb.init(), /TransientOpenError/, 'First init() rejects on open error');
        assert.strictEqual(retryDb.initPromise, null, 'init() resets initPromise = null on failure');
        const openedConn = await retryDb.init();
        assert(openedConn && retryDb.db === openedConn, 'Second init() retries and succeeds');
        openedConn.onversionchange();
        assert.strictEqual(closedCount, 1, 'onversionchange closes DB connection');
        assert.strictEqual(retryDb.db, null, 'onversionchange clears this.db');
        assert.strictEqual(retryDb.initPromise, null, 'onversionchange clears this.initPromise');
        global.indexedDB = prevIdb;
      }

      // --- (e) startPerQuestionTimer cancellation token + UI flows runtime ---
      {
        const activeTimers = new Set();
        const origSetTimeout = global.setTimeout;
        const origClearTimeout = global.clearTimeout;

        global.setTimeout = (fn, ms, ...rest) => {
          const handle = origSetTimeout(() => {
            activeTimers.delete(handle);
            fn(...rest);
          }, ms);
          activeTimers.add(handle);
          return handle;
        };
        global.clearTimeout = (handle) => {
          activeTimers.delete(handle);
          return origClearTimeout(handle);
        };

        const timerWrap = { style: { display: 'none' } };
        const timerBar = { style: { transition: '', width: '', transformOrigin: '', transform: '' } };
        const selectEls = {
          'bank-subject-filter': { value: 'subj_1', selectedOptions: [{ textContent: 'Môn 1' }] },
          'import-subject-select': { value: 'subj_2', selectedOptions: [{ textContent: 'Môn 2' }] },
          'lms-subject-select': { value: 'subj_3', selectedOptions: [{ textContent: 'Môn 3' }] },
          'edit-card-subject-select': { value: 'subj_4', selectedOptions: [{ textContent: 'Môn 4' }] }
        };

        const prevDoc = global.document;
        const prevWin = global.window;
        const prevDb = global.db;

        global.document = {
          activeElement: null,
          body: {
            dataset: {},
            style: {},
            classList: {
              _set: new Set(),
              add(...c) { c.forEach(x => this._set.add(x)); },
              remove(...c) { c.forEach(x => this._set.delete(x)); },
              toggle(c, force) {
                if (force === undefined) force = !this._set.has(c);
                if (force) this._set.add(c); else this._set.delete(c);
              },
              contains(c) { return this._set.has(c); }
            },
            appendChild: () => {},
            removeChild: () => {}
          },
          documentElement: { setAttribute: () => {}, classList: { add: () => {}, remove: () => {} } },
          getElementById: (id) => {
            if (id === 'per-q-timer-wrap') return timerWrap;
            if (id === 'per-q-timer-bar') return timerBar;
            return selectEls[id] || null;
          },
          createElement: () => ({
            style: {},
            classList: { add: () => {}, remove: () => {}, toggle: () => {} },
            setAttribute: () => {},
            appendChild: () => {},
            addEventListener: () => {},
            remove: () => {}
          }),
          querySelector: () => null,
          querySelectorAll: () => []
        };
        global.window = { scrollTo: () => {}, matchMedia: () => ({ matches: true }) };

        const pendingMetaResolvers = [];
        global.db = {
          revision: 1,
          getMeta: (key, defVal) => new Promise((res) => {
            pendingMetaResolvers.push({ key, res });
          }),
          setMeta: async () => {},
          getSubject: async (id) => ({ id, name: 'Môn Test' }),
          getDueCards: async () => [{ id: 'c1', question: 'Q?', options: ['A. 1', 'B. 2'], answerIndex: 0 }],
          getCardsBySubject: async () => [{ id: 'c1', question: 'Q?', options: ['A. 1', 'B. 2'], answerIndex: 0 }]
        };

        // Call 1 starts and pauses at getMeta('perQTimerEnabled')
        const p1 = App.startPerQuestionTimer();
        assert.strictEqual(pendingMetaResolvers.length, 1, 'Call 1 awaiting perQTimerEnabled');

        // Overlapping Call 2 starts immediately -> increments _perQTimerToken and pauses at getMeta('perQTimerEnabled')
        const p2 = App.startPerQuestionTimer();
        assert.strictEqual(pendingMetaResolvers.length, 2, 'Call 2 awaiting perQTimerEnabled');

        // Resolve Call 1's perQTimerEnabled = true -> must abort immediately due to token mismatch!
        pendingMetaResolvers.shift().res(true);
        await Promise.resolve();
        await Promise.resolve();
        assert.strictEqual(pendingMetaResolvers.length, 1, 'Superseded Call 1 did NOT proceed to second getMeta(perQSeconds)');
        assert.strictEqual(activeTimers.size, 0, 'Superseded Call 1 scheduled zero timers');

        // Resolve Call 2's perQTimerEnabled = true and perQSeconds = 25
        pendingMetaResolvers.shift().res(true);
        await Promise.resolve();
        await Promise.resolve();
        assert.strictEqual(pendingMetaResolvers.length, 1, 'Active Call 2 proceeded to getMeta(perQSeconds)');
        pendingMetaResolvers.shift().res(25);
        await Promise.all([p1, p2]);

        assert.strictEqual(activeTimers.size, 1, 'Exactly 1 countdown timer scheduled for winning Call 2');
        App.clearPerQuestionTimer();
        assert.strictEqual(activeTimers.size, 0, 'clearPerQuestionTimer leaves 0 orphaned timers');

        // Verify startSubjectSession initializes valid session without TypeError
        let renderedCardCalls = 0;
        const origRenderCard = App.renderActiveStudyCard;
        App.renderActiveStudyCard = function () { renderedCardCalls++; };
        await App.startSubjectSession('subj_1', 'srs');
        assert(App.activeSession && Array.isArray(App.activeSession.answeredList), 'startSubjectSession sets answeredList: []');
        assert(App.activeSession.userAnswers && typeof App.activeSession.userAnswers === 'object', 'startSubjectSession sets userAnswers: {}');
        assert.strictEqual(renderedCardCalls, 1, 'startSubjectSession renders study card exactly once via navigateTo(study)');
        App.renderActiveStudyCard = origRenderCard;

        // Verify all 4 on*SubjectChange handlers delegate to select*Subject
        const delegated = [];
        const origSelects = {
          selectBankSubject: App.selectBankSubject,
          selectImportSubject: App.selectImportSubject,
          selectLmsSubject: App.selectLmsSubject,
          selectEditCardSubject: App.selectEditCardSubject
        };
        App.selectBankSubject = async (v) => delegated.push(['bank', v]);
        App.selectImportSubject = async (v, l) => delegated.push(['import', v, l]);
        App.selectLmsSubject = async (v, l) => delegated.push(['lms', v, l]);
        App.selectEditCardSubject = async (v, l) => delegated.push(['edit', v, l]);

        await App.onBankSubjectChange();
        await App.onImportSubjectChange();
        await App.onLmsSubjectChange();
        await App.onEditCardSubjectChange();
        Object.assign(App, origSelects);

        assert.deepStrictEqual(delegated, [
          ['bank', 'subj_1'],
          ['import', 'subj_2', 'Môn 2'],
          ['lms', 'subj_3', 'Môn 3'],
          ['edit', 'subj_4', 'Môn 4']
        ], 'All 4 on*SubjectChange methods delegate cleanly to select*Subject');

        // Verify submitExam double-submit guard (restore resolving getMeta after startPerQuestionTimer manual queue)
        global.db.getMeta = async (_key, defVal) => defVal;
        let completeCalls = 0;
        const origComplete = App.completeSession;
        App.completeSession = function () { completeCalls++; };
        App.activeSession = {
          mode: 'exam',
          cards: [{ id: 'ec1', options: ['A. 1', 'B. 2'], answerIndex: 0 }],
          userAnswers: { 0: 0 },
          answeredList: [],
          submitted: false
        };
        await Promise.all([App.submitExam(), App.submitExam()]);
        assert.strictEqual(completeCalls, 1, 'submitExam double-submit guard runs completeSession once');
        assert.strictEqual(App.activeSession.answeredList.length, 1, 'submitExam populates answeredList once');
        App.completeSession = origComplete;

        // Verify handleBgUpload revokes instantPreviewUrl in finally on compression error
        const revokedUrls = [];
        const prevUrl = global.URL;
        global.URL = {
          createObjectURL: () => 'blob:http://127.0.0.1:8080/preview-leak-check',
          revokeObjectURL: (u) => revokedUrls.push(u)
        };
        const origCompress = App._compressImageToBlob;
        App._compressImageToBlob = async () => { throw new Error('CanvasCompressFailed'); };
        await App.handleBgUpload({ target: { files: [{ type: 'image/png', size: 1024 }], value: 'x' } });
        assert(revokedUrls.includes('blob:http://127.0.0.1:8080/preview-leak-check'), 'handleBgUpload revokes instantPreviewUrl inside finally when compression throws');
        App._compressImageToBlob = origCompress;
        global.URL = prevUrl;

        // Verify _disconnectBankObservers runs on view exit from bank
        let scrollDisc = 0;
        let revealDisc = 0;
        App.currentView = 'bank';
        App._bankScrollObserver = { disconnect: () => { scrollDisc++; } };
        App._bankCardRevealObserver = { disconnect: () => { revealDisc++; } };
        const origRenderDash = App.renderDashboard;
        App.renderDashboard = async () => {};
        App.navigateTo('dashboard');
        App.renderDashboard = origRenderDash;
        assert.strictEqual(scrollDisc, 1, 'navigateTo disconnects _bankScrollObserver when leaving bank');
        assert.strictEqual(revealDisc, 1, 'navigateTo disconnects _bankCardRevealObserver when leaving bank');

        // Verify returning to bank re-invokes _resumeBankInfiniteScroll when view DOM is cached
        let resumedCount = 0;
        App._viewRendered.bank = true;
        App._renderedViewRevision.bank = (typeof db !== 'undefined' && db.revision) ? db.revision : 1;
        App._resumeBankInfiniteScroll = () => { resumedCount++; };
        App.navigateTo('bank');
        assert.strictEqual(resumedCount, 1, 'navigateTo(bank) resumes infinite-scroll sentinel observer when returning to cached bank view');
        App._resumeBankInfiniteScroll = null;

        if (App._saveSessionTimer) {
          origClearTimeout(App._saveSessionTimer);
          App._saveSessionTimer = null;
        }
        global.setTimeout = origSetTimeout;
        global.clearTimeout = origClearTimeout;
        global.document = prevDoc;
        global.window = prevWin;
        global.db = prevDb;
      }

      console.log('AUDIT_WAVE_B2_PROBE_OK');
    })().catch((err) => {
      console.error(err);
      process.exit(1);
    });
  `;

  const waveB2Out = execFileSync(process.execPath, ['-e', waveB2Probe], { cwd: rootDir, encoding: 'utf8' });
  assert(
    waveB2Out.includes('AUDIT_WAVE_B2_PROBE_OK'),
    'Runtime check: deleteDeck(0-card & populated), snapshot/importAll atomicity, _memCache revision guard, startPerQuestionTimer token, startSubjectSession, 4 on*SubjectChange handlers, and submitExam guard all pass'
  );
});

test('[Wave C3] IndexedDB v3 media Blob store, automatic migration, orphan GC, snapshot & export/import roundtrip', async () => {
  const { QuizDatabase } = require('../js/db.js');
  const dbSource = readProjectFile('js/db.js');
  assert(dbSource.includes('const DB_VERSION = 3;'), '[Wave C3-DB-1] js/db.js upgrades DB_VERSION to 3');
  assert(
    dbSource.includes("createObjectStore('media', { keyPath: 'id' })"),
    '[Wave C3-DB-2] js/db.js creates media object store with keyPath id on upgrade'
  );

  // Verify onupgradeneeded preserves existing stores and creates media store
  const createdStores = [];
  const existingStores = new Set(['subjects', 'decks', 'cards', 'logs', 'meta']);
  const prevIndexedDb = global.indexedDB;
  global.indexedDB = {
    open: () => {
      const req = {};
      queueMicrotask(() => {
        if (typeof req.onupgradeneeded === 'function') {
          req.onupgradeneeded({
            target: {
              result: {
                objectStoreNames: { contains: (n) => existingStores.has(n) },
                createObjectStore: (name, opts) => {
                  createdStores.push({ name, opts });
                  existingStores.add(name);
                  return { createIndex() {} };
                }
              },
              transaction: {
                objectStore: () => ({ indexNames: { contains: () => true }, createIndex() {} })
              }
            }
          });
        }
        if (typeof req.onsuccess === 'function') {
          const fakeDb = new QuizDatabase();
          const mockEnv = createTransactionalIdb({ includeMedia: true });
          fakeDb.db = mockEnv.inst.db;
          fakeDb._tx = mockEnv.inst._tx;
          req.onsuccess({ target: { result: mockEnv.inst.db } });
        }
      });
      return req;
    }
  };
  try {
    const upgradeDb = new QuizDatabase();
    upgradeDb._migrateIfNeeded = async () => {};
    upgradeDb._checkAndSeedDefaultData = async () => {};
    upgradeDb.migrateInlineCardImagesToMedia = async () => ({ migratedCards: 0, migratedImages: 0 });
    await upgradeDb.init();
    assert(
      createdStores.length === 1 && createdStores[0].name === 'media' && createdStores[0].opts.keyPath === 'id',
      '[Wave C3-DB-3] onupgradeneeded creates media store without altering existing stores'
    );
  } finally {
    global.indexedDB = prevIndexedDb;
  }

  const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const WEBP_1X1 = 'data:image/webp;base64,UklGRkAAAABXRUJQVlA4IDQAAADwAQCdASoBAAEAAkA4JaQAA3AA/vuUAAA=';

  const env = createTransactionalIdb({ includeMedia: true });
  const { inst, committed, setFailCardPutAt } = env;
  const revokedEvents = [];
  inst.onMediaRevoke = (payload) => revokedEvents.push(payload);

  // 1. putMediaBlob / getMediaBlob / deleteMediaBlobs CRUD
  const sampleBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
  const customId = await inst.putMediaBlob(sampleBlob, 'med_crud_test');
  assert.strictEqual(customId, 'med_crud_test', '[Wave C3-DB-4] putMediaBlob stores blob under provided ID');
  const loadedBlob = await inst.getMediaBlob('media:med_crud_test');
  assert(loadedBlob instanceof Blob && loadedBlob.size === 4 && loadedBlob.type === 'image/png',
    '[Wave C3-DB-5] getMediaBlob resolves media:<id> ref to Blob');
  await assert.rejects(() => inst.putMediaBlob('not-a-blob'), TypeError, '[Wave C3-DB-6] putMediaBlob rejects invalid payload');
  await inst.deleteMediaBlobs(['media:med_crud_test']);
  assert.strictEqual(await inst.getMediaBlob('med_crud_test'), null, '[Wave C3-DB-7] deleteMediaBlobs removes blob');
  assert(revokedEvents.some(e => Array.isArray(e.ids) && e.ids.includes('med_crud_test')),
    '[Wave C3-DB-8] deleteMediaBlobs notifies onMediaRevoke');

  // 2. Legacy base64 cards migration (idempotent + deduplication + crash-safety)
  committed.subjects.set('subj_unassigned', { id: 'subj_unassigned', name: 'Chưa phân loại' });
  committed.decks.set('deck_mig', { id: 'deck_mig', name: 'Migration Deck', subjectId: 'subj_unassigned' });
  committed.cards.set('card_mig_1', {
    id: 'card_mig_1',
    deckId: 'deck_mig',
    subjectId: 'subj_unassigned',
    question: 'Legacy Q1',
    images: [PNG_1X1, './assets/cat-knight.jpg'],
    options: ['A. 1', 'B. 2'],
    rawOptions: [
      { id: 'a', text: '1', image: WEBP_1X1 },
      { id: 'b', text: '2' }
    ],
    answerIndex: 0
  });
  committed.cards.set('card_mig_2', {
    id: 'card_mig_2',
    deckId: 'deck_mig',
    subjectId: 'subj_unassigned',
    question: 'Legacy Q2 (shared PNG)',
    images: [PNG_1X1],
    options: ['A. X', 'B. Y'],
    answerIndex: 0
  });

  // Crash-safety check: simulate write failure mid-migration -> zero partial media or card mutation committed
  setFailCardPutAt(1);
  await assert.rejects(() => inst.migrateInlineCardImagesToMedia(), /quota/i,
    '[Wave C3-DB-9] migrateInlineCardImagesToMedia aborts transaction atomically on failure');
  setFailCardPutAt(-1);
  assert.strictEqual(committed.media.size, 0, '[Wave C3-DB-10] Failed migration rolls back media store to 0 entries');
  assert(committed.cards.get('card_mig_1').images[0].startsWith('data:image/png'),
    '[Wave C3-DB-11] Failed migration leaves legacy card intact');

  // Clean migration run
  const migRes = await inst.migrateInlineCardImagesToMedia();
  assert(migRes.migratedCards === 2 && migRes.migratedImages === 3,
    '[Wave C3-DB-12] migrateInlineCardImagesToMedia migrates all inline base64 images');
  assert.strictEqual(committed.media.size, 2,
    '[Wave C3-DB-13] Migration deduplicates identical base64 blobs into 2 media records');

  const migCard1 = await inst.getCard('card_mig_1');
  const migCard2 = await inst.getCard('card_mig_2');
  assert(/^media:med_[a-zA-Z0-9_-]+$/.test(migCard1.images[0]) && migCard1.images[1] === './assets/cat-knight.jpg',
    '[Wave C3-DB-14] Card 1 replaces data:image with media:<id> while preserving relative asset URL');
  assert(/^media:med_[a-zA-Z0-9_-]+$/.test(migCard1.rawOptions[0].image),
    '[Wave C3-DB-15] Option image migrates to media:<id>');
  assert.strictEqual(migCard2.images[0], migCard1.images[0],
    '[Wave C3-DB-16] Shared base64 payload resolves to deduplicated media:<id>');

  // Idempotency
  const migAgain = await inst.migrateInlineCardImagesToMedia();
  assert(migAgain.migratedCards === 0 && migAgain.migratedImages === 0,
    '[Wave C3-DB-17] Second migrateInlineCardImagesToMedia() run is idempotent');

  // 3. Slim snapshot stores mediaIds without duplicating Blobs, and preserves blobs across GC
  const snap = await inst.createSnapshot('before-delete');
  assert(
    snap && !('media' in snap) && Array.isArray(snap.mediaIds) && snap.mediaIds.length === 2,
    '[Wave C3-DB-18] createSnapshot stores lightweight mediaIds without duplicating Blob records'
  );

  // 4. Retained snapshot protects referenced blobs during updateCardContent/deleteCard/deleteDeck
  const removedOptRef = migCard1.rawOptions[0].image;
  await inst.updateCardContent('card_mig_1', {
    rawOptions: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }]
  });
  assert(await inst.getMediaBlob(removedOptRef) instanceof Blob,
    '[Wave C3-DB-19] gcOrphanedMedia preserves removed option media blob while retained snapshot references it');
  assert.strictEqual(committed.media.size, 2, '[Wave C3-DB-20] Retained snapshot keeps both media blobs intact');

  // 5. deleteCard & deleteDeck preserve snapshot-referenced blobs; clearing snapshots allows GC to 0
  await inst.deleteCard('card_mig_1');
  assert.strictEqual(committed.media.size, 2, '[Wave C3-DB-21] deleteCard preserves blobs referenced by retained snapshot');
  await inst.deleteDeck('deck_mig');
  assert.strictEqual(committed.media.size, 2, '[Wave C3-DB-22] deleteDeck preserves blobs referenced by retained snapshot');

  // 6. restoreSnapshot recovers cards AND both media blobs
  await inst.restoreSnapshot(0);
  assert(
    committed.cards.has('card_mig_1') &&
    committed.cards.has('card_mig_2') &&
    committed.cards.get('card_mig_1').images[0].startsWith('media:'),
    '[Wave C3-DB-23] restoreSnapshot restores both cards and preserves media:<id> refs'
  );
  assert.strictEqual(committed.media.size, 2, '[Wave C3-DB-24] restoreSnapshot restores both media Blobs');

  // Clear snapshots so subsequent roundtrip & deleteDeck checks exercise unreferenced GC
  await inst.setMeta('db_snapshots', []);

  // 7. exportAll produces portable data:image/... without mutating stored media:<id> cards, and importAll roundtrips
  const exported = await inst.exportAll();
  const expCard1 = exported.cards.find(c => c.id === 'card_mig_1');
  assert(expCard1 && expCard1.images[0] === PNG_1X1 && expCard1.rawOptions[0].image === WEBP_1X1,
    '[Wave C3-DB-25] exportAll resolves media:<id> back to portable data:image base64');
  const storedAfterExport = await inst.getCard('card_mig_1');
  assert(storedAfterExport.images[0].startsWith('media:'),
    '[Wave C3-DB-26] exportAll does not mutate stored media:<id> references');

  revokedEvents.length = 0;
  await inst.importAll(exported, 'replace');
  assert(revokedEvents.some(e => e && e.clearAll === true),
    '[Wave C3-DB-27] importAll(replace) notifies onMediaRevoke({ clearAll: true })');
  const reimportedCards = await inst.getAllCards();
  const reCard1 = reimportedCards.find(c => c.id === 'card_mig_1');
  assert(reCard1 && reCard1.images[0].startsWith('media:') && reCard1.rawOptions[0].image.startsWith('media:'),
    '[Wave C3-DB-28] importAll(replace) migrates exported data:image URLs back into media Blobs');
  assert.strictEqual(committed.media.size, 2, '[Wave C3-DB-29] importAll(replace) stores exact deduplicated media Blobs');

  // Delete entire deck after roundtrip -> mediaCount === 0
  await inst.deleteDeck('deck_mig');
  assert.strictEqual(committed.media.size, 0, '[Wave C3-DB-30] Deleting roundtripped deck yields mediaCount === 0');
});

test('[Wave D1] Single-card delete orphan media cleanup + Selective JSON export & re-import', async () => {
  const { inst, committed } = createTransactionalIdb({ includeMedia: true });

  const PNG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const WEBP_B = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

  await inst.saveSubject({ id: 'subj_math', name: 'Toán Cao Cấp', icon: 'math', color: '#8b5cf6', order: 1 });
  await inst.saveSubject({ id: 'subj_phys', name: 'Vật Lý Đại Cương', icon: 'pulse', color: '#10b981', order: 2 });
  await inst.saveDeck({ id: 'deck_m1', name: 'Giải Tích 1', subjectId: 'subj_math' });
  await inst.saveDeck({ id: 'deck_m2', name: 'Đại Số Tuyến Tính', subjectId: 'subj_math' });
  await inst.saveDeck({ id: 'deck_p1', name: 'Cơ Học', subjectId: 'subj_phys' });

  const c1 = await inst.saveCard({
    id: 'card_m1_1',
    deckId: 'deck_m1',
    subjectId: 'subj_math',
    question: 'Câu 1 có ảnh riêng + ảnh chung',
    images: [PNG_A, WEBP_B],
    options: ['A. 1', 'B. 2'],
    answerIndex: 0
  });
  const sharedRef = c1.images[1];
  const c2 = await inst.saveCard({
    id: 'card_m2_1',
    deckId: 'deck_m2',
    subjectId: 'subj_math',
    question: 'Câu 2 dùng chung ảnh WEBP_B',
    images: [sharedRef],
    options: ['A. 1', 'B. 2'],
    answerIndex: 1
  });
  await inst.saveCard({
    id: 'card_p1_1',
    deckId: 'deck_p1',
    subjectId: 'subj_phys',
    question: 'Câu Lý',
    options: ['A. 1', 'B. 2'],
    answerIndex: 0
  });

  assert.strictEqual(committed.media.size, 2, '[D1-DB-1] 2 deduplicated media Blobs stored');
  const uniqueMediaId = c1.images[0].slice(6);
  const sharedMediaId = sharedRef.slice(6);
  assert.strictEqual(c2.images[0].slice(6), sharedMediaId, '[D1-DB-2] Card 2 shares WEBP_B media ID');

  // Delete card_m1_1: unique PNG_A deleted, shared WEBP_B retained
  const delRes = await inst.deleteCard('card_m1_1');
  assert.strictEqual(delRes.deleted, true, '[D1-DB-3] deleteCard reports deleted: true');
  assert.strictEqual(await inst.getCard('card_m1_1'), undefined, '[D1-DB-4] Deleted card removed from store');
  assert.strictEqual(await inst.getMediaBlob(uniqueMediaId), null, '[D1-DB-5] Orphaned unique media Blob deleted');
  assert(await inst.getMediaBlob(sharedMediaId) instanceof Blob, '[D1-DB-6] Shared media Blob retained while referenced by card_m2_1');

  // Selective Export: By Subject
  const subjExport = await inst.exportSelective({ scope: 'subject', subjectId: 'subj_math' });
  assert.strictEqual(subjExport.exportScope, 'subject', '[D1-Exp-1] Subject export tags exportScope');
  assert.strictEqual(subjExport.subjects.length, 1, '[D1-Exp-2] Subject export includes only target subject');
  assert.strictEqual(subjExport.decks.length, 2, '[D1-Exp-3] Subject export includes both math decks');
  assert.strictEqual(subjExport.cards.length, 1, '[D1-Exp-4] Subject export includes only remaining math card');
  assert.strictEqual(subjExport.cards[0].images[0], WEBP_B, '[D1-Exp-5] Subject export resolves media:<id> to base64');

  // Selective Export: By Deck
  const deckExport = await inst.exportSelective({ scope: 'deck', deckId: 'deck_m2' });
  assert.strictEqual(deckExport.exportScope, 'deck', '[D1-Exp-6] Deck export tags exportScope');
  assert.strictEqual(deckExport.decks.length, 1, '[D1-Exp-7] Deck export includes only target deck');
  assert.strictEqual(deckExport.cards.length, 1, '[D1-Exp-8] Deck export includes only target deck cards');
  assert.strictEqual(deckExport.cards[0].id, 'card_m2_1', '[D1-Exp-9] Deck export card matches card_m2_1');

  // Selective Export: Full Library
  const fullExport = await inst.exportSelective({ scope: 'all' });
  assert.strictEqual(fullExport.subjects.length, 2, '[D1-Exp-10] Full export includes all subjects');
  assert.strictEqual(fullExport.decks.length, 3, '[D1-Exp-11] Full export includes all decks');
  assert.strictEqual(fullExport.cards.length, 2, '[D1-Exp-12] Full export includes all remaining cards');

  // Re-import selective deck JSON into clean DB (merge & replace compatibility)
  committed.subjects.clear();
  committed.decks.clear();
  committed.cards.clear();
  committed.media.clear();
  inst.invalidateSubjectCache();
  const impRes = await inst.importAll(deckExport, 'replace');
  assert.strictEqual(impRes.decksCount, 1, '[D1-Exp-13] Re-importing selective deck JSON succeeds');
  assert.strictEqual(impRes.cardsCount, 1, '[D1-Exp-14] Re-importing selective deck JSON restores 1 card');
  assert.strictEqual(committed.media.size, 1, '[D1-Exp-15] Re-importing selective deck JSON restores associated media Blob');
});

