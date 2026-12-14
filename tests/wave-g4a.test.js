const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const fs = require('node:fs');

const {
  createAssertTracker,
  loadLegacyGlobals,
  readProjectFile,
  readAppBundleSource
} = require('./helpers/test-env');

function makeMockDom() {
  const byId = new Map();
  class MockClassList {
    constructor(el) {
      this.el = el;
      this._set = new Set();
    }
    _syncFromAttr(val) {
      this._set = new Set(String(val || '').trim().split(/\s+/).filter(Boolean));
    }
    _syncToAttr() {
      this.el._className = Array.from(this._set).join(' ');
    }
    add(...names) {
      names.forEach(n => { if (n) this._set.add(n); });
      this._syncToAttr();
    }
    remove(...names) {
      names.forEach(n => this._set.delete(n));
      this._syncToAttr();
    }
    toggle(name, force) {
      if (force === undefined) {
        if (this._set.has(name)) { this._set.delete(name); this._syncToAttr(); return false; }
        this._set.add(name); this._syncToAttr(); return true;
      }
      if (force) this._set.add(name);
      else this._set.delete(name);
      this._syncToAttr();
      return Boolean(force);
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  class MockElement {
    constructor(tagName = 'div', id = '') {
      this.tagName = String(tagName).toUpperCase();
      this._id = id || '';
      this._className = '';
      this.classList = new MockClassList(this);
      this.dataset = {};
      this.attributes = new Map();
      this.children = [];
      this.parentNode = null;
      this._innerHTML = '';
      this._textContent = '';
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.focused = false;
      this.style = {
        _props: new Map(),
        setProperty: (k, v) => this.style._props.set(k, v),
        removeProperty: (k) => this.style._props.delete(k),
        getPropertyValue: (k) => this.style._props.get(k) || ''
      };
      if (this._id) byId.set(this._id, this);
    }
    get id() { return this._id; }
    set id(v) {
      if (this._id) byId.delete(this._id);
      this._id = v || '';
      if (this._id) byId.set(this._id, this);
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromAttr(this._className);
    }
    get innerHTML() {
      if (this._innerHTML) return this._innerHTML;
      if (this.children.length > 0) {
        return this.children.map(c => `<${c.tagName.toLowerCase()} class="${c._className}">${c.innerHTML}</${c.tagName.toLowerCase()}>`).join('');
      }
      return '';
    }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      if (!this._innerHTML) this.children = [];
    }
    get textContent() {
      if (this._innerHTML && !this._textContent) {
        return this._innerHTML.replace(/<[^>]+>/g, '');
      }
      return this._textContent;
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this._innerHTML = this._textContent;
    }
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      child.parentNode = this;
      const idx = this.children.indexOf(ref);
      if (idx === -1) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'id') this.id = String(v);
      else if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
      if (k === 'id') return this.id;
      if (k === 'class') return this.className;
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    focus() { this.focused = true; }
    scrollIntoView() {}
    addEventListener() {}
    removeEventListener() {}
    _walk(pred, acc = []) {
      for (const ch of this.children) {
        if (pred(ch)) acc.push(ch);
        ch._walk(pred, acc);
      }
      return acc;
    }
    querySelectorAll(sel) {
      const clsMatch = sel.match(/\.([a-zA-Z0-9_-]+)/g);
      const wantedClasses = clsMatch ? clsMatch.map(s => s.slice(1)) : [];
      if (wantedClasses.length === 0) return [];
      const allCls = wantedClasses[wantedClasses.length - 1];
      return this._walk(el => el.classList.contains(allCls));
    }
    querySelector(sel) {
      if (sel.startsWith('#') && !sel.includes(' ')) return byId.get(sel.slice(1)) || null;
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const root = new MockElement('body');
  const doc = {
    body: root,
    _byId: byId,
    createElement(tag) { return new MockElement(tag); },
    register(tag, id, parent = root) {
      const el = new MockElement(tag, id);
      if (parent) parent.appendChild(el);
      return el;
    },
    getElementById(id) { return byId.get(id) || null; },
    querySelectorAll(sel) {
      const parts = sel.trim().split(/\s+/);
      if (parts.length === 2 && parts[0].startsWith('#')) {
        const host = byId.get(parts[0].slice(1));
        return host ? host.querySelectorAll(parts[1]) : [];
      }
      if (sel.startsWith('.')) {
        const cls = sel.slice(1).split('.')[0];
        return root._walk(el => el.classList.contains(cls));
      }
      return [];
    },
    querySelector(sel) {
      if (sel.startsWith('#') && !sel.includes(' ')) return byId.get(sel.slice(1)) || null;
      if (sel === '#study-quiz-area .quiz-card') return byId.get('mock-quiz-card') || null;
      if (sel === '.quiz-footer-actions') return byId.get('mock-quiz-footer') || null;
      return this.querySelectorAll(sel)[0] || null;
    }
  };
  return doc;
}

async function loadModulesHarness() {
  const { richTextModule } = await import('../js/modules/rich-text.js');
  const { studyModule } = await import('../js/modules/study.js');
  const { bankModule } = await import('../js/modules/bank.js');
  const { examModule, formatCardsForAIReview } = await import('../js/modules/exam.js');
  const { modalsModule } = await import('../js/modules/modals.js');
  const { importModule } = await import('../js/modules/import.js');
  const dedup = await import('../js/modules/dedup.js');
  return { richTextModule, studyModule, bankModule, examModule, formatCardsForAIReview, modalsModule, importModule, dedup };
}

function attachSharedAppHelpers(target, richTextModule, studyModule) {
  return Object.assign(target, {
    _escapeHtml: richTextModule._escapeHtml.bind(richTextModule),
    setSafeHtml: richTextModule.setSafeHtml.bind(richTextModule),
    createSafeFragment: richTextModule.createSafeFragment.bind(richTextModule),
    formatRichText: richTextModule.formatRichText.bind(richTextModule),
    extractClozeBlanks: richTextModule.extractClozeBlanks.bind(richTextModule),
    getCardTypeBadgeHtml: richTextModule.getCardTypeBadgeHtml.bind(richTextModule),
    formatClozeQuestion: richTextModule.formatClozeQuestion.bind(richTextModule),
    getCardType: studyModule.getCardType.bind(studyModule),
    getCorrectOptionIndices: studyModule.getCorrectOptionIndices.bind(studyModule),
    getCorrectOptionIndex: studyModule.getCorrectOptionIndex.bind(studyModule),
    _getClozeExpectedBlanks: studyModule._getClozeExpectedBlanks.bind(studyModule),
    _formatAcceptedAnswerDisplay: studyModule._formatAcceptedAnswerDisplay.bind(studyModule),
    compareMultiSelectAnswer: studyModule.compareMultiSelectAnswer.bind(studyModule),
    compareTextAnswer: studyModule.compareTextAnswer.bind(studyModule),
    compareNumericAnswer: studyModule.compareNumericAnswer.bind(studyModule),
    _evaluateClozeAnswers: studyModule._evaluateClozeAnswers.bind(studyModule),
    compareClozeAnswers: studyModule.compareClozeAnswers.bind(studyModule),
    normalizeDifficulty: (d) => (['easy', 'medium', 'hard'].includes(d) ? d : 'medium'),
    cleanOptionText: studyModule.cleanOptionText.bind(studyModule),
    getCardRawOptionAt: studyModule.getCardRawOptionAt.bind(studyModule),
    getCardImages: (c) => (Array.isArray(c?.images) ? c.images : (c?.image ? [c.image] : [])),
    getCardReviewReasons: () => [],
    getMonoSvg: () => '',
    renderCardImagesHtml: () => '',
    renderCardImageHtml: () => '',
    renderMissingImageBadgeHtml: () => '',
    isWideMatrixOrTableOption: () => false,
    shuffleArray: (arr) => arr.slice(),
    _shuffleArray: (arr) => arr.slice(),
    adaptOptionsLayout: () => {},
    getOptionLetterMap: () => ({}),
    remapExplanationLetters: (s) => s,
    showToast: () => {},
    clearPerQuestionTimer: () => {},
    saveActiveSessionState: () => {},
    renderCardMedia: () => {},
    closeAllCyberDropdowns: () => {},
    closeAllModals: () => {},
    _showModal: () => {},
    _closeModal: () => {},
    initNumberSteppers: () => {},
    initCardEditImagePaste: () => {},
    cleanupStagedEditMedia: () => {},
    hydrateMediaImages: () => {},
    applyCurrentCardToStudyDom: () => {},
    setEditCardQuestionImages: () => {},
    setEditCardImage: () => {},
    _hasMissingImageTag: () => false,
    renderActiveStudyCard: () => {},
    renderBankCards: async () => {},
    updateDashboard: async () => {},
    updateGlobalStats: async () => {},
    renderMath: () => {},
    renderDecks: async () => {}
  });
}

test('[Wave G4a-1] AIParser & LMSParser support multi_select, short_text, cloze & legacy card types', () => {
  const { AIParser, LMSParser } = loadLegacyGlobals();
  const { assert, getCount } = createAssertTracker();

  assert(typeof AIParser.extractClozeBlanks === 'function', 'G4a-1-1 extractClozeBlanks exported');
  const blanks = AIParser.extractClozeBlanks('Giao thức {{c1::HTTP|http}} chạy trên {{c2::TCP::giao thức vận chuyển}}.');
  assert(blanks.length === 2, 'G4a-1-2 extracted 2 cloze blanks');
  assert(blanks[0].answer === 'HTTP|http' && blanks[0].hint === '', 'G4a-1-3 first cloze answer parsed');
  assert(blanks[1].answer === 'TCP' && blanks[1].hint === 'giao thức vận chuyển', 'G4a-1-4 cloze hint parsed');
  assert(AIParser.hasClozeSyntax('Text {{c1::abc}} end') === true, 'G4a-1-5 hasClozeSyntax positive');
  assert(AIParser.hasClozeSyntax('Plain text') === false, 'G4a-1-6 hasClozeSyntax negative');
  assert(AIParser.normalizeCardType('multi-select') === 'multi_select', 'G4a-1-7 normalize multi_select alias');
  assert(AIParser.normalizeCardType('short-text') === 'short_text', 'G4a-1-8 normalize short_text alias');
  assert(AIParser.normalizeCardType('fill_in_blank') === 'cloze', 'G4a-1-9 normalize cloze alias');

  const jsonPayload = JSON.stringify({
    deck_name: 'Wave G4a Mixed',
    cards: [
      {
        type: 'multi_select',
        question: 'Chọn các số nguyên tố:',
        options: [
          { id: 'A', text: '2' },
          { id: 'B', text: '4' },
          { id: 'C', text: '5' },
          { id: 'D', text: '9' }
        ],
        correct_option_ids: ['a', 'c'],
        explanation: '2 và 5 là số nguyên tố.'
      },
      {
        type: 'multi_select',
        question: 'Chọn giao thức tầng ứng dụng:',
        options: [
          { id: 'a', text: 'DNS', is_correct: true },
          { id: 'b', text: 'ARP', is_correct: false },
          { id: 'c', text: 'SMTP', is_correct: true }
        ]
      },
      {
        type: 'short_text',
        question: 'Độ phức tạp trung bình của QuickSort?',
        correct_answer: 'O(n log n) | n log n'
      },
      {
        type: 'cloze',
        question: 'Thủ đô của Việt Nam là {{c1::Hà Nội::thành phố}} nằm bên sông {{c2::Hồng}}.'
      },
      {
        type: 'numeric',
        question: '12 * 12 = ?',
        correct_answer: '144'
      },
      {
        question: 'Câu trắc nghiệm truyền thống?',
        options: [{ id: 'a', text: 'Một' }, { id: 'b', text: 'Hai' }],
        correct_option_id: 'b'
      }
    ]
  });

  const aiParsed = AIParser.parse(jsonPayload);
  assert(aiParsed.cards.length === 6, 'G4a-1-10 AIParser parsed all 6 cards');
  assert(aiParsed.cards[0].type === 'multi_select' && JSON.stringify(aiParsed.cards[0].correct_option_ids) === '["A","C"]', 'G4a-1-11 AIParser multi_select normalized uppercase IDs');
  assert(aiParsed.cards[1].type === 'multi_select' && JSON.stringify(aiParsed.cards[1].correct_option_ids) === '["A","C"]', 'G4a-1-12 AIParser multi_select inferred from option is_correct');
  assert(aiParsed.cards[2].type === 'short_text' && aiParsed.cards[2].correct_answer === 'O(n log n) | n log n', 'G4a-1-13 AIParser short_text preserved synonyms');
  assert(aiParsed.cards[3].type === 'cloze' && JSON.stringify(aiParsed.cards[3].cloze_answers) === '["Hà Nội","Hồng"]', 'G4a-1-14 AIParser cloze auto-extracted cloze_answers');
  assert(aiParsed.cards[4].type === 'numeric' && aiParsed.cards[4].correct_answer === '144', 'G4a-1-15 AIParser numeric preserved');
  assert(aiParsed.cards[5].type === 'multiple_choice' && aiParsed.cards[5].answerIndex === 1, 'G4a-1-16 AIParser legacy multiple_choice preserved');

  const lmsText = `Câu hỏi 1
Thủ đô Nhật Bản là {{c1::Tokyo}} và nằm trên đảo {{c2::Honshu::tên đảo}}.

Câu hỏi 2
Chọn các ngôn ngữ biên dịch:
Select one or more:
a. C
b. Python
c. Rust
d. HTML

Câu hỏi 3
Cho biết tên viết tắt của HyperText Transfer Protocol?
The correct answer is: HTTP | http

Câu hỏi 4
Giá trị của $\\pi$ làm tròn 2 chữ số thập phân?
The correct answer is: 3.14`;

  const lmsParsed = LMSParser.parse(lmsText);
  assert(lmsParsed.length === 4, 'G4a-1-17 LMSParser parsed 4 questions');
  assert(lmsParsed[0].type === 'cloze' && JSON.stringify(lmsParsed[0].cloze_answers) === '["Tokyo","Honshu"]', 'G4a-1-18 LMSParser auto-detected cloze');
  assert(lmsParsed[1].type === 'multi_select' && lmsParsed[1].needs_review === true, 'G4a-1-19 LMSParser flagged multi_select needs_review');
  assert(lmsParsed[2].type === 'short_text' && lmsParsed[2].correct_answer === 'HTTP | http', 'G4a-1-20 LMSParser detected Short answer short_text');
  assert(lmsParsed[3].type === 'numeric' && lmsParsed[3].correct_answer === '3.14', 'G4a-1-21 LMSParser kept numeric Answer');

  const batchInput = [
    { type: 'multi_select', question: 'Q1', options: ['A. 1', 'B. 2', 'C. 3'], correct_option_ids: ['A', 'C'], answerIndex: 0 },
    { type: 'short_text', question: 'Q2', options: [], correct_answer: 'unchanged' },
    { type: 'multiple_choice', question: 'Q3', options: ['A. 1', 'B. 2', 'C. 3'], answerIndex: 0 }
  ];
  const assignedCount = LMSParser.applyBatchAnswers(batchInput, 'C');
  assert(assignedCount === 1, 'G4a-1-22 applyBatchAnswers assigned 1 MCQ answer');
  assert(JSON.stringify(batchInput[0].correct_option_ids) === '["A","C"]', 'G4a-1-23 applyBatchAnswers skipped multi_select untouched');
  assert(batchInput[1].correct_answer === 'unchanged' && batchInput[2].answerIndex === 2, 'G4a-1-24 applyBatchAnswers skipped short_text and updated MCQ to C');

  console.log(`[ASSERTION_COUNT] wave-g4a-1: ${getCount()}`);
});

test('[Wave G4a-2] Grading helpers: multi_select, short_text NFC/synonyms, and cloze multi-blank', async () => {
  const { studyModule } = await loadModulesHarness();
  const { assert, getCount } = createAssertTracker();

  // multi_select comparisons
  assert(studyModule.compareMultiSelectAnswer([0, 2], [2, 0]) === true, 'G4a-2-1 multi_select unordered exact match');
  assert(studyModule.compareMultiSelectAnswer([0], [0, 2]) === false, 'G4a-2-2 multi_select partial miss fails');
  assert(studyModule.compareMultiSelectAnswer([0, 1, 2], [0, 2]) === false, 'G4a-2-3 multi_select extra wrong fails');
  assert(studyModule.compareMultiSelectAnswer([], [0, 2]) === false, 'G4a-2-4 multi_select empty fails');

  // short_text comparisons (case, whitespace collapse, NFC vs NFD, pipes)
  assert(studyModule.compareTextAnswer('  o(n   log n) ', 'O(n log n) | n log n') === true, 'G4a-2-5 short_text whitespace + case match');
  assert(studyModule.compareTextAnswer('n log n', 'O(n log n) | n log n') === true, 'G4a-2-6 short_text synonym pipe match');
  assert(studyModule.compareTextAnswer('Tiếng Việt'.normalize('NFD'), 'tiếng việt'.normalize('NFC')) === true, 'G4a-2-7 short_text NFC/NFD match');
  assert(studyModule.compareTextAnswer('O(n^2)', 'O(n log n) | n log n') === false, 'G4a-2-8 short_text mismatch fails');
  assert(studyModule.compareTextAnswer('   ', 'abc') === false, 'G4a-2-9 short_text blank fails');

  // cloze multi-blank evaluation
  const expected = ['HTTP|http', 'TCP'];
  const evalAllOk = studyModule._evaluateClozeAnswers(['http', ' tcp '], expected);
  assert(evalAllOk.isCorrect === true && evalAllOk.perBlank.every(Boolean), 'G4a-2-10 cloze multi-blank all correct');
  const evalPartial = studyModule._evaluateClozeAnswers(['HTTP', 'UDP'], expected);
  assert(evalPartial.isCorrect === false && evalPartial.perBlank[0] === true && evalPartial.perBlank[1] === false, 'G4a-2-11 cloze partial perBlank tracked');
  assert(studyModule.compareClozeAnswers(['HTTP', 'TCP'], expected) === true, 'G4a-2-12 compareClozeAnswers helper');

  console.log(`[ASSERTION_COUNT] wave-g4a-2: ${getCount()}`);
});

test('[Wave G4a-3] Study Flashcard & Quiz UI grading, feedback, SRS update, and Undo restore', async () => {
  const { richTextModule, studyModule } = await loadModulesHarness();
  const { assert, getCount } = createAssertTracker();

  const origDoc = global.document;
  const origWin = global.window;
  const origSounds = global.sounds;
  const doc = makeMockDom();

  // Register elements needed by flashcard and quiz
  doc.register('span', 'flashcard-tag-front');
  doc.register('div', 'flashcard-question-text');
  doc.register('div', 'flashcard-front-image');
  doc.register('div', 'flashcard-answer-text');
  doc.register('div', 'flashcard-back-image');
  const fcExpWrap = doc.register('div', 'flashcard-explanation-wrap');
  doc.register('div', 'flashcard-explanation-text', fcExpWrap);
  doc.register('button', 'btn-flashcard-exp-toggle', fcExpWrap);
  doc.register('span', 'fc-topic-badge');

  doc.register('div', 'mock-quiz-card');
  doc.register('div', 'mock-quiz-footer');
  doc.register('div', 'quiz-card-tag');
  doc.register('div', 'quiz-card-question');
  doc.register('div', 'quiz-card-image');
  doc.register('div', 'quiz-blind-veil');
  doc.register('div', 'quiz-options-container');
  const multiWrap = doc.register('div', 'quiz-multi-submit-wrap');
  multiWrap.classList.add('is-hidden');
  doc.register('button', 'btn-quiz-multi-submit', multiWrap);
  const numCont = doc.register('div', 'quiz-numeric-container');
  doc.register('label', 'quiz-numeric-label', numCont);
  doc.register('div', 'quiz-cloze-inputs', numCont);
  doc.register('input', 'quiz-numeric-input', numCont);
  doc.register('button', 'btn-quiz-numeric-submit', numCont);
  doc.register('div', 'quiz-numeric-feedback', numCont);
  const expBox = doc.register('div', 'quiz-explanation-box');
  doc.register('div', 'quiz-explanation-text', expBox);
  doc.register('button', 'btn-quiz-fast-next');
  doc.register('button', 'btn-quiz-card-next');
  doc.register('button', 'btn-quiz-next');

  global.document = doc;
  global.window = { scrollTo() {}, innerWidth: 1280 };
  global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {} };

  const persistedCalls = [];
  const host = Object.create(studyModule);
  attachSharedAppHelpers(host, richTextModule, studyModule);
  host._syncStudyUndoButtonUI = () => {};
  host._syncQuizGuessOverrideUI = () => {};
  host._applyStudyAnswerPersistence = async (session, card, payload) => {
    persistedCalls.push({ cardId: card.id, payload });
  };

  try {
    // 1. Flashcard rendering for cloze, multi_select, short_text
    const clozeCard = {
      id: 'fc_cloze_1',
      type: 'cloze',
      topic: 'Network',
      difficulty: 'medium',
      question: 'Port mặc định của {{c1::HTTPS::bảo mật}} là {{c2::443}}.',
      cloze_answers: ['HTTPS', '443']
    };
    host._renderFlashcardContent(clozeCard);
    assert(doc.getElementById('flashcard-tag-front').innerHTML.includes('topic-badge--cloze'), 'G4a-3-1 flashcard renders cloze type badge');
    assert(doc.getElementById('flashcard-question-text').innerHTML.includes('cloze-blank'), 'G4a-3-2 flashcard front masks cloze blanks');
    assert(doc.getElementById('flashcard-question-text').innerHTML.includes('bảo mật'), 'G4a-3-3 flashcard front shows cloze hint');
    assert(doc.getElementById('flashcard-answer-text').innerHTML.includes('cloze-reveal') && doc.getElementById('flashcard-answer-text').innerHTML.includes('HTTPS'), 'G4a-3-4 flashcard back reveals cloze answer');
    assert(!doc.getElementById('flashcard-question-text').innerHTML.includes('style='), 'G4a-3-5 flashcard front CSP-clean');

    const msCard = {
      id: 'ms_1',
      type: 'multi_select',
      topic: 'Math',
      options: [{ id: 'a', text: '2' }, { id: 'b', text: '4' }, { id: 'c', text: '5' }],
      correct_option_ids: ['a', 'c'],
      srs: { state: 'new', interval: 0, repetition: 0, easeFactor: 2.5 }
    };
    host._renderFlashcardContent(msCard);
    assert(doc.getElementById('flashcard-answer-text').innerHTML.includes('A. 2') && doc.getElementById('flashcard-answer-text').innerHTML.includes('C. 5'), 'G4a-3-6 flashcard back lists all multi_select correct options');

    const stCard = {
      id: 'st_1',
      type: 'short_text',
      topic: 'CS',
      question: 'Viết tắt của CPU?',
      correct_answer: 'Central Processing Unit | Bộ xử lý trung tâm',
      srs: { state: 'new', interval: 0, repetition: 0, easeFactor: 2.5 }
    };
    host._renderFlashcardContent(stCard);
    assert(doc.getElementById('flashcard-answer-text').innerHTML.includes('Central Processing Unit'), 'G4a-3-7 flashcard back lists short_text synonyms');

    // 2. Study Quiz multi_select toggle, submit (missed-correct + incorrect + correct), undo
    host.activeSession = {
      mode: 'quiz',
      cards: [msCard, clozeCard, stCard],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: {},
      answeredList: [],
      pendingMultiSelect: {},
      cardShuffledOptions: {}
    };
    host._renderQuizContent(msCard);
    const optBtns = doc.getElementById('quiz-options-container').querySelectorAll('.quiz-option-btn');
    assert(optBtns.length === 3 && optBtns.every(b => b.classList.contains('quiz-option-btn--multi')), 'G4a-3-8 quiz renders multi_select checkboxes');
    assert(!doc.getElementById('quiz-multi-submit-wrap').classList.contains('is-hidden'), 'G4a-3-9 quiz multi_select shows submit button');
    assert(doc.getElementById('btn-quiz-multi-submit').disabled === true, 'G4a-3-10 submit disabled until option picked');

    // User picks index 0 (A, correct) and index 1 (B, wrong), missing index 2 (C)
    host.toggleMultiSelectOption(0);
    host.toggleMultiSelectOption(1);
    assert(optBtns[0].getAttribute('aria-checked') === 'true' && optBtns[1].getAttribute('aria-checked') === 'true', 'G4a-3-11 multi_select toggles aria-checked');
    assert(doc.getElementById('btn-quiz-multi-submit').disabled === false, 'G4a-3-12 submit enabled after toggle');

    await host.submitMultiSelectAnswer();
    assert(host.activeSession.userAnswers[0].isCorrect === false, 'G4a-3-13 partial/wrong multi_select graded incorrect');
    assert(host.activeSession.incorrectCount === 1 && persistedCalls.at(-1).payload.rating === 1, 'G4a-3-14 multi_select persists SRS fail rating');
    assert(optBtns[0].classList.contains('correct'), 'G4a-3-15 picked correct option marked .correct');
    assert(optBtns[1].classList.contains('incorrect'), 'G4a-3-16 picked wrong option marked .incorrect');
    assert(optBtns[2].classList.contains('missed-correct'), 'G4a-3-17 unpicked correct option marked .missed-correct');
    assert(host.activeSession.lastActionSnapshot !== null, 'G4a-3-18 undo snapshot captured for multi_select');

    // 3. Study Quiz multi-blank cloze
    host.activeSession.currentIndex = 1;
    host._renderQuizContent(clozeCard);
    const clozeInputsHtml = doc.getElementById('quiz-cloze-inputs').innerHTML;
    assert(clozeInputsHtml.includes('quiz-cloze-input-0') && clozeInputsHtml.includes('quiz-cloze-input-1'), 'G4a-3-19 multi-blank cloze renders 2 inputs');
    // Populate mock inputs in querySelectorAll
    const ci0 = doc.createElement('input'); ci0.className = 'quiz-cloze-input'; ci0.value = 'https';
    const ci1 = doc.createElement('input'); ci1.className = 'quiz-cloze-input'; ci1.value = '443';
    doc.getElementById('quiz-cloze-inputs').appendChild(ci0);
    doc.getElementById('quiz-cloze-inputs').appendChild(ci1);
    await host.submitNumericAnswer();
    assert(host.activeSession.userAnswers[1].isCorrect === true && host.activeSession.correctCount === 1, 'G4a-3-20 multi-blank cloze graded correct case-insensitively');
    assert(doc.getElementById('quiz-card-question').innerHTML.includes('cloze-reveal') && doc.getElementById('quiz-card-question').innerHTML.includes('is-correct'), 'G4a-3-21 cloze reveal classes applied on submit');
    assert(persistedCalls.at(-1).payload.rating === 3, 'G4a-3-22 cloze persists SRS pass rating');

    // 4. Study Quiz short_text
    host.activeSession.currentIndex = 2;
    host._renderQuizContent(stCard);
    doc.getElementById('quiz-numeric-input').value = 'Bộ xử lý trung tâm';
    await host.submitNumericAnswer();
    assert(host.activeSession.userAnswers[2].isCorrect === true && host.activeSession.correctCount === 2, 'G4a-3-23 short_text accepted pipe synonym');
  } finally {
    global.document = origDoc;
    global.window = origWin;
    global.sounds = origSounds;
  }

  console.log(`[ASSERTION_COUNT] wave-g4a-3: ${getCount()}`);
});

test('[Wave G4a-4] Bank, Exam, Modals, Import, Dedup & DB Backup support all 3 new card types cleanly', async () => {
  const { richTextModule, studyModule, bankModule, examModule, formatCardsForAIReview, modalsModule, importModule, dedup } = await loadModulesHarness();
  const { assert, getCount } = createAssertTracker();

  const origDoc = global.document;
  const origDb = global.db;
  const origAlerts = global.alert;
  const doc = makeMockDom();

  // Exam DOM elements
  doc.register('span', 'exam-q-counter');
  doc.register('span', 'exam-card-type-badge');
  doc.register('div', 'exam-q-text');
  doc.register('div', 'exam-q-image-wrap');
  doc.register('div', 'exam-options-container');
  doc.register('div', 'exam-numeric-container');
  doc.register('label', 'exam-numeric-label');
  doc.register('input', 'exam-numeric-input');
  doc.register('div', 'exam-cloze-inputs');
  doc.register('div', 'exam-palette-bar');
  doc.register('div', 'exam-all-questions-list');
  doc.register('div', 'exam-review-section');
  doc.register('div', 'exam-review-list');
  doc.register('span', 'exam-review-count-all');
  doc.register('span', 'exam-review-count-wrong');
  doc.register('span', 'exam-review-count-flagged');
  doc.register('span', 'exam-review-score');
  doc.register('div', 'exam-review-topic-breakdown');
  doc.register('button', 'btn-exam-prev');
  doc.register('button', 'btn-exam-next');
  doc.register('button', 'btn-exam-submit');
  doc.register('button', 'btn-exam-review-retry');
  doc.register('button', 'btn-exam-review-export-ai');
  doc.register('div', 'modal-exam-complete');
  doc.register('div', 'exam-result-score');
  doc.register('span', 'exam-result-correct');
  doc.register('span', 'exam-result-total');
  doc.register('span', 'exam-result-pct');
  doc.register('span', 'exam-result-time');
  doc.register('div', 'exam-result-msg');

  // Edit Card modal DOM elements
  doc.register('div', 'modal-edit-card');
  doc.register('span', 'modal-edit-card-title');
  doc.register('input', 'edit-card-id');
  doc.register('select', 'edit-card-deck');
  doc.register('input', 'edit-card-topic');
  doc.register('select', 'edit-card-difficulty');
  doc.register('span', 'edit-card-diff-dropdown-label');
  doc.register('div', 'edit-card-diff-dropdown-menu');
  doc.register('input', 'edit-card-type').value = 'multiple_choice';
  doc.register('span', 'edit-card-type-dropdown-label');
  doc.register('div', 'edit-card-type-dropdown-menu');
  doc.register('textarea', 'edit-card-question');
  doc.register('textarea', 'edit-card-explanation');
  doc.register('input', 'edit-card-correct-answer');
  doc.register('label', 'edit-card-answer-label');
  doc.register('div', 'edit-card-answer-section');
  doc.register('div', 'edit-card-options-section');
  doc.register('div', 'edit-card-cloze-helper');
  doc.register('div', 'edit-card-cloze-detected');
  doc.register('div', 'edit-card-correct-row');
  doc.register('div', 'edit-card-preview-box');
  doc.register('div', 'edit-card-preview-content');
  doc.register('button', 'btn-edit-card-delete');
  doc.register('select', 'edit-card-correct');
  ['a', 'b', 'c', 'd'].forEach(l => {
    doc.register('input', `edit-card-opt-${l}`);
    const cb = doc.register('input', `edit-card-multi-${l}`);
    cb.dataset.optionLetter = l;
  });

  // LMS import preview container
  doc.register('div', 'lms-preview-list');
  doc.register('span', 'lms-preview-count');
  doc.register('div', 'lms-preview-warning-summary');

  global.document = doc;
  global.alert = () => {};

  const savedCards = [];
  const batchSaved = [];
  const fakeDb = {
    async getAllDecks() { return [{ id: 'deck_1', subjectId: 'subj_1', name: 'Test Deck' }]; },
    async getAllSubjects() { return [{ id: 'subj_1', name: 'Test Subj', icon: '📚' }]; },
    async getDeck() { return { id: 'deck_1', subjectId: 'subj_1', name: 'Test Deck' }; },
    async getCard(id) { return savedCards.find(c => c.id === id) || (id === 'c_ms' ? { ...msCard } : null); },
    async updateCardContent(id, updates) {
      const existing = await this.getCard(id);
      const merged = { ...(existing || { id }), ...updates };
      savedCards.push(merged);
      return merged;
    },
    async saveCard(c) { savedCards.push(c); return c; },
    async saveCardsBatch(cs) { batchSaved.push(...cs); return cs.length; },
    async saveExamHistory() {},
    async getExamHistory() { return []; },
    generateUniqueCardId() { return `card_gen_${savedCards.length + batchSaved.length + 1}`; }
  };
  global.db = fakeDb;

  const msCard = {
    id: 'c_ms',
    deckId: 'deck_1',
    type: 'multi_select',
    topic: 'CS',
    question: 'Chọn hệ điều hành mã nguồn mở:',
    options: [{ id: 'a', text: 'Linux' }, { id: 'b', text: 'Windows' }, { id: 'c', text: 'FreeBSD' }],
    rawOptions: [{ id: 'a', text: 'Linux' }, { id: 'b', text: 'Windows' }, { id: 'c', text: 'FreeBSD' }],
    correct_option_ids: ['a', 'c'],
    explanation: 'Linux và FreeBSD.'
  };
  const stCard = {
    id: 'c_st',
    deckId: 'deck_1',
    type: 'short_text',
    topic: 'Web',
    question: 'Từ khóa khai báo hằng số trong JS?',
    correct_answer: 'const | CONST',
    explanation: 'Dùng const.'
  };
  const clCard = {
    id: 'c_cl',
    deckId: 'deck_1',
    type: 'cloze',
    topic: 'Net',
    question: 'Giao thức {{c1::UDP}} là {{c2::không kết nối::tính chất}}.',
    cloze_answers: ['UDP', 'không kết nối'],
    explanation: 'UDP không thiết lập handshake.'
  };

  try {
    // 1. Bank card HTML rendering
    const bankHost = Object.create(bankModule);
    attachSharedAppHelpers(bankHost, richTextModule, studyModule);
    const decksMap = new Map([['deck_1', { id: 'deck_1', name: 'Test Deck' }]]);
    const msBankHtml = bankHost._generateBankCardHtml(msCard, decksMap, () => false, () => false);
    const stBankHtml = bankHost._generateBankCardHtml(stCard, decksMap, () => false, () => false);
    const clBankHtml = bankHost._generateBankCardHtml(clCard, decksMap, () => false, () => false);
    assert(msBankHtml.includes('topic-badge--multi-select') && msBankHtml.includes('quiz-option-checkbox'), 'G4a-4-1 Bank renders multi_select badge & checkboxes');
    assert((msBankHtml.match(/bank-option-cell--multi correct is-correct/g) || []).length === 2, 'G4a-4-2 Bank highlights 2 correct options for multi_select');
    assert(stBankHtml.includes('bank-short-text-answer') && stBankHtml.includes('const'), 'G4a-4-3 Bank renders short_text synonym pills');
    assert(clBankHtml.includes('bank-cloze-summary') && clBankHtml.includes('cloze-reveal'), 'G4a-4-4 Bank renders cloze blanks & summary');
    assert(!msBankHtml.includes('style=') && !stBankHtml.includes('style=') && !clBankHtml.includes('style='), 'G4a-4-5 Bank HTML has zero inline style=');

    // 2. Exam flow + Review + AI Export
    const origSounds = global.sounds;
    global.sounds = { playClick() {}, playCorrect() {}, playIncorrect() {} };
    const examHost = Object.create(examModule);
    attachSharedAppHelpers(examHost, richTextModule, studyModule);
    examHost.switchView = () => {};
    examHost.renderExamScoreTrendChart = async () => {};
    examHost.stopExamTimer = () => {};
    examHost.openModal = () => {};
    examHost.syncExamCompleteActions = () => {};
    examHost._detachExamBeforeUnload = () => {};
    examHost.saveSession = () => {};
    examHost.completeSession = async () => {};
    examHost.getExamScoreTrendData = async () => [];
    examHost._showModal = () => {};
    examHost._closeModal = () => {};
    examHost.closeAllCyberDropdowns = () => {};
    examHost.updateDashboard = async () => {};
    examHost.showConfirmDialog = async () => true;
    examHost.activeSession = {
      mode: 'exam',
      cards: [msCard, stCard, clCard],
      currentIndex: 0,
      userAnswers: { 0: [0, 2], 1: 'CONST', 2: ['udp', 'sai rồi'] },
      cardShuffledOptions: {},
      startTime: Date.now() - 5000,
      timeRemainingSec: 300,
      displayMode: 'single',
      submitted: false,
      deckId: 'deck_1',
      title: 'Test Exam'
    };
    assert(examHost._isExamCardAnswered(examHost.activeSession, 0) === true, 'G4a-4-6 _isExamCardAnswered true for non-empty multi_select');
    assert(examHost._isExamCardAnswered(examHost.activeSession, 2) === true, 'G4a-4-7 _isExamCardAnswered true for array cloze');
    examHost.renderExamQuestion();
    assert(doc.getElementById('exam-options-container').querySelectorAll('.quiz-option-btn--multi').length === 3, 'G4a-4-8 Exam single-question renders multi_select checkboxes');
    examHost.selectExamOption(1);
    assert(JSON.stringify(examHost.activeSession.userAnswers[0]) === '[0,1,2]', 'G4a-4-9 selectExamOption toggles multi_select array');
    examHost.activeSession.userAnswers[0] = [0, 2];

    await examHost.submitExam();
    const wrongs = examHost.activeSession.answeredList.filter(r => !r.isCorrect);
    assert(examHost.activeSession.correctCount === 2 && wrongs.length === 1, 'G4a-4-10 submitExam grades multi_select(true), short_text(true), cloze(false) -> 2/3');
    examHost.renderExamReviewSection(examHost.activeSession, 'all');
    assert(doc.getElementById('exam-review-list').innerHTML.includes('cloze-reveal') && doc.getElementById('exam-review-list').innerHTML.includes('is-incorrect'), 'G4a-4-11 Exam review renders per-blank cloze status');
    const aiExportText = formatCardsForAIReview(wrongs, { includeUserAnswer: true });
    assert(aiExportText.includes('udp | sai rồi'), 'G4a-4-12 formatCardsForAIReview exports wrong cloze details cleanly');
    global.sounds = origSounds;

    // 3. Edit Card Modal round-trip
    const modalHost = Object.create(modalsModule);
    attachSharedAppHelpers(modalHost, richTextModule, studyModule);
    modalHost.currentEditCardType = 'multiple_choice';
    modalHost.closeModal = () => {};
    modalHost._initDropdownsInModal = () => {};
    modalHost.refreshActiveView = async () => {};
    modalHost._cleanupCardDraftImages = () => {};
    await modalHost.openEditCardModal(msCard);
    assert(doc.getElementById('edit-card-type').value === 'multi_select', 'G4a-4-13 openEditCardModal loads multi_select');
    assert(doc.getElementById('edit-card-multi-a').checked === true && doc.getElementById('edit-card-multi-b').checked === false && doc.getElementById('edit-card-multi-c').checked === true, 'G4a-4-14 openEditCardModal checks a & c checkboxes');
    await modalHost.saveCardEdit();
    assert(savedCards.at(-1).type === 'multi_select' && JSON.stringify(savedCards.at(-1).correct_option_ids) === '["A","C"]', 'G4a-4-15 saveCardEdit persists multi_select correct_option_ids');

    modalHost.selectEditCardType('cloze');
    doc.getElementById('edit-card-question').value = 'Mẫu {{c1::X}} và {{c2::Y}}.';
    await modalHost.saveCardEdit();
    assert(savedCards.at(-1).type === 'cloze' && JSON.stringify(savedCards.at(-1).cloze_answers) === '["X","Y"]', 'G4a-4-16 saveCardEdit extracts cloze_answers');

    modalHost.selectEditCardType('short_text');
    doc.getElementById('edit-card-question').value = 'Câu trả lời ngắn?';
    doc.getElementById('edit-card-correct-answer').value = 'foo | bar';
    await modalHost.saveCardEdit();
    assert(savedCards.at(-1).type === 'short_text' && savedCards.at(-1).correct_answer === 'foo | bar', 'G4a-4-17 saveCardEdit saves short_text correct_answer');

    // 4. Import LMS interactive controls
    const importHost = Object.create(importModule);
    attachSharedAppHelpers(importHost, richTextModule, studyModule);
    importHost._lmsParsedQuestions = [
      { id: 'q1', type: 'multi_select', question: 'Q1', options: ['a', 'b', 'c'], correct_option_ids: ['a'], answerIndex: 0 },
      { id: 'q2', type: 'cloze', question: 'Hello {{c1::world}}', options: [], cloze_answers: ['world'] }
    ];
    importHost.onLmsCheckboxChange(0, 'c', true);
    assert(JSON.stringify(importHost._lmsParsedQuestions[0].correct_option_ids) === '["A","C"]', 'G4a-4-18 onLmsCheckboxChange adds checked option');
    importHost.renderLmsPreview();
    assert(doc.getElementById('lms-preview-list').innerHTML.includes('lms-cloze-hint-row'), 'G4a-4-19 renderLmsPreview renders cloze preview & hints');

    // 5. Dedup 3-way classification for new types
    const stem1 = dedup.normalizeQuestionStem('Port của {{c1::HTTP}} là gì?');
    const stem2 = dedup.normalizeQuestionStem('Port của {{c1::HTTPS}} là gì?');
    assert(stem1 === stem2 && stem1.includes('__cloze_blank__'), 'G4a-4-20 normalizeQuestionStem uses neutral __CLOZE_BLANK__ token');

    const aaExact = dedup.analyzeClusterAnswers([msCard, { ...msCard, id: 'c_ms_2' }]);
    assert(aaExact.optionsMatch === true && aaExact.correctAnswerMatch === true, 'G4a-4-21 Dedup multi_select identical -> exact');
    const aaDiffAns = dedup.analyzeClusterAnswers([msCard, { ...msCard, id: 'c_ms_diff', correct_option_ids: ['a', 'b'] }]);
    assert(aaDiffAns.optionsMatch === true && aaDiffAns.correctAnswerMatch === false, 'G4a-4-22 Dedup multi_select differing sets -> diff_answers');
    const aaDiffOpt = dedup.analyzeClusterAnswers([msCard, {
      ...msCard,
      id: 'c_ms_opt',
      options: [{ id: 'a', text: 'Linux' }, { id: 'b', text: 'macOS' }, { id: 'c', text: 'FreeBSD' }],
      rawOptions: [{ id: 'a', text: 'Linux' }, { id: 'b', text: 'macOS' }, { id: 'c', text: 'FreeBSD' }]
    }]);
    assert(aaDiffOpt.optionsMatch === false, 'G4a-4-23 Dedup multi_select differing options -> diff_options');
    const aaStDiff = dedup.analyzeClusterAnswers([stCard, { ...stCard, id: 'c_st_diff', correct_answer: 'let' }]);
    assert(aaStDiff.optionsMatch === true && aaStDiff.correctAnswerMatch === false, 'G4a-4-24 Dedup short_text differing answers -> diff_answers');
    const aaClDiff = dedup.analyzeClusterAnswers([clCard, { ...clCard, id: 'c_cl_diff', cloze_answers: ['TCP', 'có kết nối'] }]);
    assert(aaClDiff.optionsMatch === true && aaClDiff.correctAnswerMatch === false, 'G4a-4-25 Dedup cloze differing answers -> diff_answers');

    // 6. dbBackupMixin healCorruptedCardOptions parity
    const dbBackupSrc = readProjectFile('js/db/db-backup.js');
    const backupSandbox = { TinhMinhSecurity: {}, module: { exports: {} }, console, Array, Set, Map, JSON, Date, Object, String, Number, Boolean, RegExp, Math };
    backupSandbox.globalThis = backupSandbox;
    vm.createContext(backupSandbox);
    vm.runInContext(dbBackupSrc, backupSandbox);
    const dbBackupMethods = backupSandbox.__TinhMinhDbMixins?.backup || backupSandbox.module.exports;
    assert(dbBackupMethods.healCorruptedCardOptions({ ...stCard }) === false, 'G4a-4-26 dbBackup skips short_text/cloze coercion');
    const msHealTarget = { ...msCard, correct_option_ids: ['a', 'c'], options: ['A. Linux', 'B. Windows', 'C. FreeBSD'], rawOptions: [{ text: 'Linux', isCorrect: false }, { text: 'Windows', isCorrect: false }, { text: 'FreeBSD', isCorrect: false }] };
    dbBackupMethods.healCorruptedCardOptions(msHealTarget);
    assert(msHealTarget.rawOptions[0].isCorrect === true && msHealTarget.rawOptions[2].isCorrect === true && msHealTarget.rawOptions[1].isCorrect === false, 'G4a-4-27 dbBackup healCorruptedCardOptions syncs multi_select rawOptions.isCorrect');
  } finally {
    global.document = origDoc;
    global.db = origDb;
    global.alert = origAlerts;
  }

  console.log(`[ASSERTION_COUNT] wave-g4a-4: ${getCount()}`);
});

test('[Wave G4a-5] Strict CSP (zero style=), SW v4.27.0, 4-theme CSS & bundle parity', () => {
  const { assert, getCount } = createAssertTracker();

  const swSrc = readProjectFile('sw.js');
  assert(/const CACHE_VERSION_PREFIX = 'tinhminhlakey-v4\.(2[7-9]|[3-9][0-9])\.[0-9]+';/.test(swSrc), 'G4a-5-1 sw.js CACHE_VERSION_PREFIX is v4.27.0 or newer');

  const htmlSrc = readProjectFile('index.html');
  assert(!/\sstyle\s*=\s*["']/.test(htmlSrc), 'G4a-5-2 index.html has zero inline style=');
  assert(htmlSrc.includes('id="quiz-multi-submit-wrap"') && htmlSrc.includes('id="quiz-cloze-inputs"'), 'G4a-5-3 Study Quiz multi & cloze containers present in index.html');
  assert(htmlSrc.includes('id="exam-card-type-badge"') && htmlSrc.includes('id="exam-cloze-inputs"'), 'G4a-5-4 Exam multi & cloze elements present in index.html');
  assert(htmlSrc.includes('id="edit-card-type-dropdown-wrap"') && htmlSrc.includes('id="edit-card-cloze-helper"') && htmlSrc.includes('edit-card-multi-check'), 'G4a-5-5 Edit Card modal controls present inside template');

  const cssStyle = readProjectFile('css/style.css');
  const cssTheme = readProjectFile('css/theme.css');
  assert(cssStyle.includes('.quiz-option-btn--multi') && cssStyle.includes('.cloze-blank') && cssStyle.includes('.topic-badge--cloze'), 'G4a-5-6 style.css includes Wave G4a component classes');
  assert(cssTheme.includes('.missed-correct') && cssTheme.includes('html[data-theme="monochrome"]') && cssTheme.includes('html[data-theme="white-orange"]') && cssStyle.includes('html[data-theme="ascii"]'), 'G4a-5-7 style & theme CSS cover all 4 themes & missed-correct');
  assert(!/\)\s+:/.test(cssStyle) && !/\)\s+:/.test(cssTheme), 'G4a-5-8 CSS files contain zero ") :" pseudo-class bugs');

  // Verify zero magic numeric z-index >= 10 outside :root token definitions
  const outsideRootStyle = cssStyle.replace(/:root\s*\{[\s\S]*?\}/g, '');
  assert(!/z-index\s*:\s*[0-9]{2,}/.test(outsideRootStyle), 'G4a-5-9 zero magic z-index >= 10 in css/style.css');

  // Walk js/ files to verify zero inline style= attribute emission
  const jsRoot = path.join(__dirname, '..', 'js');
  const walk = (dir) => {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walk(full));
      else if (ent.name.endsWith('.js')) out.push(full);
    }
    return out;
  };
  for (const file of walk(jsRoot)) {
    const rel = path.relative(path.join(__dirname, '..'), file).replace(/\\/g, '/');
    const src = fs.readFileSync(file, 'utf8');
    if (rel === 'js/parser.js' || rel === 'js/security.js' || rel === 'js/modules/rich-text.js') continue;
    assert(!/\sstyle\s*=\s*["'`]/.test(src), `G4a-5-10 zero HTML style= attribute in ${rel}`);
  }

  const bundle = readAppBundleSource();
  assert(bundle.includes('submitMultiSelectAnswer') && bundle.includes('formatClozeQuestion') && bundle.includes('compareTextAnswer'), 'G4a-5-11 dist/js/app.bundle.js bundles all Wave G4a APIs');

  console.log(`[ASSERTION_COUNT] wave-g4a-5: ${getCount()}`);
});
