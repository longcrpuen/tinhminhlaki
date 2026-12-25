const path = require('path');
const vm = require('vm');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { AIParser, LMSParser } = loadLegacyGlobals();
const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] import-workflow.test.js: ${tracker.getCount()}`);
});

function createMockElement(initial = {}) {
  const classes = new Set(initial.classes || []);
  const attrs = new Map(Object.entries(initial.attrs || {}));
  return {
    id: initial.id || '',
    value: initial.value !== undefined ? initial.value : '',
    textContent: initial.textContent || '',
    innerHTML: initial.innerHTML || '',
    disabled: Boolean(initial.disabled),
    checked: Boolean(initial.checked),
    dataset: { ...(initial.dataset || {}) },
    style: { ...(initial.style || {}) },
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) {
          classes.add(c);
        } else {
          classes.delete(c);
        }
      },
      contains(c) { return classes.has(c); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    appendChild() {},
    focus() {},
    select() {}
  };
}

test('[Wave H3-1] Multi-block AI dedup preserves math signs, requires truncation evidence, and tolerates malformed row metadata', () => {
  // 1a. Distinct math signs across separate JSON blocks must NEVER be merged as duplicates
  const block1 = JSON.stringify({
    quiz_title: 'Đại số',
    questions: [
      {
        id: 'q1',
        question: 'Nghiệm của phương trình khi x = -3 là bao nhiêu?',
        options: [
          { id: 'a', text: 'x = -3' },
          { id: 'b', text: 'x = 3' }
        ],
        correct_option_id: 'a'
      },
      {
        id: 'q2',
        question: 'Giá trị của biểu thức a + b với điều kiện x < 5?',
        options: [
          { id: 'a', text: 'Dương' },
          { id: 'b', text: 'Âm' }
        ],
        correct_option_id: 'a'
      },
      {
        id: 'q3',
        question: 'Trong vật lý cổ điển, định luật II Newton phát biểu...',
        options: [
          { id: 'a', text: 'F = ma' },
          { id: 'b', text: 'E = mc^2' }
        ],
        correct_option_id: 'a'
      },
      {
        id: 'q4',
        question: 'Tính giá trị biểu thức nguyên khi x = 3?',
        options: [
          { id: 'a', text: '9' },
          { id: 'b', text: '6' }
        ],
        correct_option_id: 'a'
      }
    ]
  });

  const block2 = JSON.stringify({
    quiz_title: 'Đại số',
    questions: [
      {
        id: 'q1',
        question: 'Nghiệm của phương trình khi x = 3 là bao nhiêu?',
        options: [
          { id: 'a', text: 'x = -3' },
          { id: 'b', text: 'x = 3' }
        ],
        correct_option_id: 'b'
      },
      {
        id: 'q2',
        question: 'Giá trị của biểu thức a - b với điều kiện x > 5?',
        options: [
          { id: 'a', text: 'Dương' },
          { id: 'b', text: 'Âm' }
        ],
        correct_option_id: 'b'
      },
      {
        id: 'q3',
        question: 'Trong vật lý cổ điển, định luật II Newton phát biểu rằng lực bằng khối lượng nhân gia tốc?',
        options: [
          { id: 'a', text: 'F = ma' },
          { id: 'b', text: 'E = mc^2' }
        ],
        correct_option_id: 'a',
        explanation: 'F = m * a theo cơ học Newton.'
      },
      {
        id: 'q4',
        question: 'Tính giá trị biểu thức nguyên khi x = 3? Biết y = 5.',
        options: [
          { id: 'a', text: '14' },
          { id: 'b', text: '8' }
        ],
        correct_option_id: 'a'
      }
    ]
  });

  const merged = AIParser.parse(`\`\`\`json\n${block1}\n\`\`\`\n\`\`\`json\n${block2}\n\`\`\``);
  assert.strictEqual(merged.mergedBlockCount, 2, 'Parsed 2 distinct JSON blocks');
  assert.strictEqual(merged.cards.length, 7, 'Kept x=-3 vs x=3, a+b/x<5 vs a-b/x>5, both complete q4 variants, and merged only ellipsis-truncated q3');
  assert(
    merged.cards.some((c) => c.question.includes('x = -3')) &&
    merged.cards.some((c) => c.question.includes('x = 3')),
    'Both x = -3 and x = 3 survive multi-block deduplication'
  );
  assert(
    merged.cards.some((c) => c.question.includes('định luật II Newton phát biểu rằng lực')),
    'Ellipsis-truncated stem is replaced by the complete stem'
  );

  // 1b. Malformed non-string metadata fields on one row never abort the batch or drop valid cards
  const badMetaPayload = JSON.stringify({
    quiz_title: { unexpected: true },
    description: ['not-a-string'],
    questions: [
      {
        id: 'q_bad_meta',
        topic: { chapter: 1 },
        difficulty: ['hard'],
        explanation: { summary: 'nested' },
        source: { origin: 'ai' },
        question: '2 + 2 bằng mấy?',
        options: [{ id: 'a', text: '4' }, { id: 'b', text: '5' }],
        correct_option_id: 'a'
      },
      {
        id: 'q_valid',
        topic: 'Số học',
        difficulty: 'easy',
        explanation: '3 + 3 = 6',
        question: '3 + 3 bằng mấy?',
        options: [{ id: 'a', text: '6' }, { id: 'b', text: '7' }],
        correct_option_id: 'a'
      }
    ]
  });

  const parsedMeta = AIParser.parse(badMetaPayload);
  assert.strictEqual(parsedMeta.cards.length, 2, 'Both valid cards survive malformed metadata objects on row 1');
  assert.strictEqual(parsedMeta.deckName, 'Bộ thẻ mới', 'Non-string top-level title falls back safely');
  assert.strictEqual(parsedMeta.cards[0].topic, 'Chung', 'Object topic falls back to default Chung');
  assert.strictEqual(parsedMeta.cards[0].difficulty, 'medium', 'Array difficulty falls back to default medium');
  assert.strictEqual(parsedMeta.cards[0].explanation, '', 'Object explanation falls back to empty string');
  assert.strictEqual(parsedMeta.cards[0].source, 'ai', 'Object source falls back to ai');
  assert(Array.isArray(parsedMeta.warnings) && parsedMeta.warnings.length >= 3, 'Accumulates per-row metadata warnings');
});

test('[Wave H3-2] CSV unterminated quote detection & out-of-order async CSV file read guard', async () => {
  const { parseDelimitedRows, parseToCards } = await import('../js/csv-parser.js');
  const { importModule } = await import('../js/modules/import.js');

  // 2a. Unterminated quote at EOF reports starting line and emits only complete records
  const brokenCsv = [
    '#separator:comma',
    'Question,Answer',
    '"Thủ đô Việt Nam?",Hà Nội',
    '"Câu hỏi bị thiếu ngoặc đóng,TP.HCM',
    'Dòng bị nuốt sau đó,Đà Nẵng'
  ].join('\n');

  const rawRows = parseDelimitedRows(brokenCsv);
  assert.strictEqual(rawRows.hasUnterminatedQuote, true, 'Flags unterminated quote at EOF');
  assert.strictEqual(rawRows.rows.length, 2, 'Emits only complete header + 1 valid record');
  assert.strictEqual(rawRows.errors.length, 1, 'Reports exactly 1 unterminated quote error');
  assert.strictEqual(rawRows.errors[0].line, 4, 'Reports accurate 1-based starting line number (accounting for Anki directive)');
  assert.strictEqual(rawRows.errors[0].code, 'UNTERMINATED_QUOTE', 'Error code is UNTERMINATED_QUOTE');

  const cardResult = parseToCards(brokenCsv);
  assert.strictEqual(cardResult.cards.length, 1, 'parseToCards emits only the 1 complete valid card');
  assert.strictEqual(cardResult.cards[0].question, 'Thủ đô Việt Nam?', 'Valid card before malformed row is intact');
  assert(cardResult.errors.some((e) => e.line === 4 && e.code === 'UNTERMINATED_QUOTE'), 'parseToCards surfaces line-4 unterminated quote error');

  // 2b. Out-of-order concurrent CSV file reads discard stale older read
  const prevDoc = global.document;
  try {
    const rawEl = createMockElement({ id: 'import-csv-raw' });
    const badgeEl = createMockElement({ id: 'import-csv-filename', classes: ['is-hidden'] });
    const elems = {
      'import-csv-raw': rawEl,
      'import-csv-filename': badgeEl
    };
    global.document = {
      getElementById: (id) => elems[id] || null
    };

    const previewCalls = [];
    const ctx = Object.assign(Object.create(null), importModule, {
      _csvReadSeq: 0,
      parseCsvPreview() {
        previewCalls.push({ file: this._csvFileName, text: rawEl.value });
        return null;
      },
      showToast() {}
    });

    let resolveSlow;
    let resolveFast;
    const slowFile = {
      name: 'old-slow.csv',
      text: () => new Promise((r) => { resolveSlow = r; })
    };
    const fastFile = {
      name: 'new-fast.csv',
      text: () => new Promise((r) => { resolveFast = r; })
    };

    const pSlow = ctx._loadCsvFile(slowFile);
    const pFast = ctx._loadCsvFile(fastFile);

    // Newer file resolves first, older slow file resolves afterwards
    resolveFast('Question,Answer\nNew Q,New A');
    await pFast;
    assert.strictEqual(ctx._csvFileName, 'new-fast.csv', 'Newer fast read applied first');
    assert.strictEqual(rawEl.value, 'Question,Answer\nNew Q,New A', 'Textarea contains newer file');

    resolveSlow('Question,Answer\nStale Q,Stale A');
    await pSlow;
    assert.strictEqual(ctx._csvFileName, 'new-fast.csv', 'Stale older read did NOT overwrite newer filename');
    assert.strictEqual(rawEl.value, 'Question,Answer\nNew Q,New A', 'Stale older read did NOT overwrite newer textarea content');
    assert.strictEqual(previewCalls.length, 1, 'Preview parsed only once for the latest read');
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
  }
});

test('[Wave H3-3] LMS numbered batch answers, review feedback separation, unresolved review flagging & stale preview invalidation', async () => {
  const { importModule } = await import('../js/modules/import.js');

  // 3a. Numbered batch answers ("1.b, 3.c") map by original entry number, not sequential array index
  const numberedRaw = [
    'Câu hỏi 1', 'Đoạn văn câu hỏi', 'Câu số một?', 'a. A1', 'b. B1', 'c. C1',
    'Câu hỏi 2', 'Đoạn văn câu hỏi', 'Câu số hai?', 'a. A2', 'b. B2', 'c. C2',
    'Câu hỏi 3', 'Đoạn văn câu hỏi', 'Câu số ba?', 'a. A3', 'b. B3', 'c. C3'
  ].join('\n');
  const parsedNum = LMSParser.parse(numberedRaw);
  assert.strictEqual(parsedNum.length, 3, 'Parsed 3 LMS questions');

  const assignedNum = LMSParser.applyBatchAnswers(parsedNum, '1.b, 3.c');
  assert.strictEqual(assignedNum, 2, 'Assigned exactly 2 cards for 1.b, 3.c');
  assert.strictEqual(parsedNum[0].correct_option_id, 'b', 'Question #1 mapped to b');
  assert.strictEqual(parsedNum[1].correct_option_id, null, 'Question #2 left untouched (not shifted)');
  assert.strictEqual(parsedNum[2].correct_option_id, 'c', 'Question #3 mapped to c');

  // Even after deleting question #2 from preview, numbered key "3.a" still targets original question #3
  const afterDelete = [parsedNum[0], parsedNum[2]];
  LMSParser.applyBatchAnswers(afterDelete, '3.a');
  assert.strictEqual(afterDelete[1].correct_option_id, 'a', 'Numbered answer maps to original entry index after preview deletion');

  // Unnumbered list still assigns sequentially
  const parsedSeq = LMSParser.parse(numberedRaw);
  const assignedSeq = LMSParser.applyBatchAnswers(parsedSeq, 'c, a, b');
  assert.strictEqual(assignedSeq, 3, 'Unnumbered list assigns sequentially');
  assert.deepStrictEqual(
    parsedSeq.map((c) => c.correct_option_id),
    ['c', 'a', 'b'],
    'Sequential assignment order preserved for unnumbered lists'
  );

  // 3b. "The correct answer is" review footer separated from last option; unique match resolved, unresolved flagged
  const reviewRaw = [
    'Câu hỏi 1',
    'Đoạn văn câu hỏi',
    'Thủ đô của Việt Nam là gì?',
    'Select one:',
    'a. TP.HCM',
    'b. Hà Nội',
    'c. Đà Nẵng',
    'd. Huế',
    'Phản hồi',
    'Câu trả lời của bạn đúng',
    'The correct answer is: Hà Nội',
    'Câu hỏi 2',
    'Đoạn văn câu hỏi',
    'Phản hồi không khớp đáp án nào?',
    'Select one:',
    'a. Một',
    'b. Hai',
    'c. Ba',
    'd. Bốn',
    'Your answer is incorrect.',
    'The correct answer is: Không tồn tại'
  ].join('\n');

  const parsedReview = LMSParser.parse(reviewRaw);
  assert.strictEqual(parsedReview.length, 2, 'Parsed both review questions');
  assert.strictEqual(parsedReview[0].options[3].text, 'Huế', 'Feedback text is NEVER appended to last option (Q1)');
  assert.strictEqual(parsedReview[0].correct_option_id, 'b', 'Unique matching feedback resolves to option b');
  assert.strictEqual(parsedReview[0].answerIndex, 1, 'Unique matching feedback sets answerIndex = 1');
  assert.strictEqual(parsedReview[0].needsReview, false, 'Uniquely resolved card does not need review');

  assert.strictEqual(parsedReview[1].options[3].text, 'Bốn', 'Feedback text is NEVER appended to last option (Q2)');
  assert.strictEqual(parsedReview[1].correct_option_id, null, 'Unresolved feedback leaves correct_option_id null');
  assert.strictEqual(parsedReview[1].answerIndex, -1, 'Unresolved feedback leaves answerIndex -1');
  assert.strictEqual(parsedReview[1].needsReview, true, 'Unresolved feedback marks card needsReview = true');

  // 3c. saveLmsImport does NOT silently force unresolved cards to answer 'a' / index 0
  // and stale LMS preview is invalidated on source edit or failed re-parse
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevPerf = global.PERF_CONFIG;
  try {
    const { inst } = createTransactionalIdb();
    await inst.ensureDefaultSubject();
    global.db = inst;
    global.PERF_CONFIG = { USE_WEB_WORKER: false };

    const elems = {
      'lms-raw-input': createMockElement({ id: 'lms-raw-input', value: reviewRaw }),
      'lms-preview-count': createMockElement({ id: 'lms-preview-count', textContent: '0' }),
      'lms-batch-panel': createMockElement({ id: 'lms-batch-panel', classes: ['is-hidden'] }),
      'lms-preview-container': createMockElement({ id: 'lms-preview-container', classes: ['is-hidden'] }),
      'lms-preview-list': createMockElement({ id: 'lms-preview-list' }),
      'btn-lms-save': createMockElement({ id: 'btn-lms-save' }),
      'btn-lms-parse': createMockElement({ id: 'btn-lms-parse' }),
      'lms-deck-select': createMockElement({ id: 'lms-deck-select', value: '__new__' }),
      'lms-subject-select': createMockElement({ id: 'lms-subject-select', value: 'subj_unassigned' }),
      'lms-new-deck-name': createMockElement({ id: 'lms-new-deck-name', value: 'LMS Review Deck' }),
      'lms-new-deck-desc': createMockElement({ id: 'lms-new-deck-desc', value: '' }),
      'lms-batch-topic': createMockElement({ id: 'lms-batch-topic', value: '' })
    };
    global.document = {
      getElementById: (id) => elems[id] || null,
      createElement: () => createMockElement()
    };

    const toasts = [];
    const ctx = Object.assign(Object.create(null), importModule, {
      _lmsParsedQuestions: [],
      lastUsedSubjectId: 'subj_unassigned',
      withButtonLoading: async (_btn, fn) => fn(),
      showToast: (msg, type) => toasts.push({ msg, type }),
      renderLmsPreview() {},
      _escapeHtml: (s) => String(s ?? ''),
      setLastUsedSubject(id) { this.lastUsedSubjectId = id; },
      markDbDirty() {},
      countNeedsReviewCards: (cards) => ({ total: cards.filter((c) => c.needsReview).length, missingImageCount: 0 }),
      updateGlobalStats: async () => {},
      navigateTo() {}
    });

    await ctx.parseLmsInput();
    assert.strictEqual(ctx._lmsParsedQuestions.length, 2, 'Valid LMS parse populates preview');
    assert.strictEqual(elems['lms-preview-count'].textContent, '2', 'Preview count updated to 2');
    assert.strictEqual(elems['btn-lms-save'].disabled, false, 'Save button enabled after valid parse');

    // Editing raw source immediately invalidates stale preview
    elems['lms-raw-input'].value = '   ';
    ctx.onLmsRawInput();
    assert.strictEqual(ctx._lmsParsedQuestions.length, 0, 'Source edit clears stale _lmsParsedQuestions');
    assert.strictEqual(elems['lms-preview-count'].textContent, '0', 'Source edit resets preview count to 0');
    assert.strictEqual(elems['lms-preview-container'].classList.contains('is-hidden'), true, 'Source edit hides preview container');
    assert.strictEqual(elems['btn-lms-save'].disabled, true, 'Source edit disables save button');

    // Re-parse valid input, then fail a subsequent re-parse -> stale preview must be cleared
    elems['lms-raw-input'].value = reviewRaw;
    await ctx.parseLmsInput();
    assert.strictEqual(ctx._lmsParsedQuestions.length, 2, 'Second valid parse succeeds');

    elems['lms-raw-input'].value = 'Hoàn thành\nĐạt điểm 1,00 trên 1,00';
    await ctx.parseLmsInput();
    assert.strictEqual(ctx._lmsParsedQuestions.length, 0, 'Failed re-parse clears earlier preview so it cannot be saved');
    assert.strictEqual(elems['btn-lms-save'].disabled, true, 'Save button disabled after failed re-parse');

    // Parse valid reviewRaw again and save -> unresolved Q2 must stay null/-1/needsReview instead of forced A
    elems['lms-raw-input'].value = reviewRaw;
    await ctx.parseLmsInput();
    await ctx.saveLmsImport();
    const savedCards = await inst.getAllCards();
    assert.strictEqual(savedCards.length, 2, 'Saved both LMS cards');
    const resolvedSaved = savedCards.find((c) => c.question.includes('Thủ đô'));
    const unresolvedSaved = savedCards.find((c) => c.question.includes('không khớp'));
    assert.strictEqual(resolvedSaved.correct_option_id, 'b', 'Resolved LMS card kept option b');
    assert.strictEqual(resolvedSaved.answerIndex, 1, 'Resolved LMS card kept answerIndex 1');
    assert.strictEqual(unresolvedSaved.correct_option_id, null, 'Unresolved LMS card was NOT forced to option a');
    assert.strictEqual(unresolvedSaved.answerIndex, -1, 'Unresolved LMS card was NOT forced to answerIndex 0');
    assert.strictEqual(unresolvedSaved.needsReview, true, 'Unresolved LMS card saved with needsReview = true');
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
    if (prevPerf === undefined) delete global.PERF_CONFIG; else global.PERF_CONFIG = prevPerf;
  }
});

test('[Wave H3-4] Existing deck enforces deck subject over conflicting AI metadata & failed import rolls back cleanly with clean retry', async () => {
  const { importModule } = await import('../js/modules/import.js');
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevConfetti = global.Confetti;

  try {
    const { inst, committed, setFailCardPutAt, setFailMediaPutAt } = createTransactionalIdb();
    const subjBio = await inst.saveSubject({ id: 'subj_bio', name: 'Sinh học' });
    const existingDeck = await inst.saveDeck({ id: 'deck_bio_1', name: 'Di truyền', subjectId: subjBio.id });
    global.db = inst;
    global.Confetti = { fire() {} };

    // 4a. Existing deck import enforces deck's subject over conflicting AI metadata
    const conflictingAiJson = JSON.stringify({
      quiz_title: 'Ignored Title',
      subject: 'Vật lý Lượng tử',
      questions: [
        {
          id: 'q1',
          question: 'ADN viết tắt của gì?',
          options: [{ id: 'a', text: 'Axit deoxyribonucleic' }, { id: 'b', text: 'Axit amin' }],
          correct_option_id: 'a'
        }
      ]
    });

    const elems = {
      'import-raw-input': createMockElement({ id: 'import-raw-input', value: conflictingAiJson }),
      'import-validation-alert': createMockElement({ id: 'import-validation-alert' }),
      'import-deck-select': createMockElement({ id: 'import-deck-select', value: existingDeck.id }),
      'import-subject-select': createMockElement({ id: 'import-subject-select', value: 'subj_unassigned' }),
      'import-new-deck-name': createMockElement({ id: 'import-new-deck-name', value: '' }),
      'import-new-deck-desc': createMockElement({ id: 'import-new-deck-desc', value: '' }),
      'btn-import-submit': createMockElement({ id: 'btn-import-submit' })
    };
    global.document = {
      getElementById: (id) => elems[id] || null,
      querySelector: () => null
    };

    let dirtyCount = 0;
    const toasts = [];
    const ctx = Object.assign(Object.create(null), importModule, {
      lastUsedSubjectId: 'subj_unassigned',
      withButtonLoading: async (_btn, fn) => fn(),
      showToast: (msg, type) => toasts.push({ msg, type }),
      _escapeHtml: (s) => String(s ?? ''),
      setLastUsedSubject(id) { this.lastUsedSubjectId = id; },
      markDbDirty() { dirtyCount++; },
      _syncImportDeckSelector: async () => {},
      countNeedsReviewCards: () => ({ total: 0, missingImageCount: 0 }),
      updateGlobalStats: async () => {},
      navigateTo() {}
    });

    await ctx.processImport();
    const bioCards = await inst.getCardsByDeck(existingDeck.id);
    assert.strictEqual(bioCards.length, 1, 'Imported 1 card into existing deck');
    assert.strictEqual(bioCards[0].subjectId, subjBio.id, 'Enforced existing deck subjectId over conflicting AI metadata');
    assert.strictEqual(await inst.findSubjectByName('Vật lý Lượng tử'), null, 'Did NOT create stray subject from conflicting AI metadata');
    assert.strictEqual(dirtyCount, 1, 'Notified sibling tabs once on successful existing-deck import');

    // 4b. New deck + new AI subject + inline image Blob failure -> rollback leaves 0 stray subject, 0 empty deck, draft intact; retry commits & notifies once
    dirtyCount = 0;
    const tinyPngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const atomicPayload = JSON.stringify({
      quiz_title: 'Hóa hữu cơ',
      subject: 'Hóa học Mới',
      questions: [
        {
          id: 'q1',
          question: 'Công thức metan là gì?',
          image: tinyPngDataUrl,
          options: [{ id: 'a', text: 'CH4' }, { id: 'b', text: 'C2H6' }],
          correct_option_id: 'a'
        },
        {
          id: 'q2',
          question: 'Công thức etan là gì?',
          options: [{ id: 'a', text: 'CH4' }, { id: 'b', text: 'C2H6' }],
          correct_option_id: 'b'
        }
      ]
    });

    elems['import-deck-select'].value = '__new__';
    elems['import-new-deck-name'].value = 'Hóa hữu cơ';
    elems['import-raw-input'].value = atomicPayload;

    // Fail on Blob/media write first
    setFailMediaPutAt(1);
    await ctx.processImport();

    assert.strictEqual(elems['import-raw-input'].value, atomicPayload, 'Draft raw input preserved after media write failure');
    assert.strictEqual(await inst.findSubjectByName('Hóa học Mới'), null, 'No stray subject left behind after failed media write');
    assert.strictEqual(committed.decks.size, 1, 'No empty newly created deck left behind after failed media write');
    assert.strictEqual(committed.media.size, 0, 'No orphan media left behind after failed media write');
    assert.strictEqual(dirtyCount, 0, 'markDbDirty NOT called on failed media write');

    // Fail on 2nd card write next
    setFailMediaPutAt(-1);
    setFailCardPutAt(2);
    await ctx.processImport();

    assert.strictEqual(elems['import-raw-input'].value, atomicPayload, 'Draft raw input preserved after card write failure');
    assert.strictEqual(await inst.findSubjectByName('Hóa học Mới'), null, 'No stray subject left behind after failed card write');
    assert.strictEqual(committed.decks.size, 1, 'No empty newly created deck left behind after failed card write');
    assert.strictEqual(committed.cards.size, 1, 'No partial cards committed on failed card write');
    assert.strictEqual(dirtyCount, 0, 'markDbDirty NOT called on failed card write');

    // Clear injected failure and retry -> commits cleanly and notifies sibling tabs ONCE
    setFailCardPutAt(-1);
    await ctx.processImport();

    const chemSubj = await inst.findSubjectByName('Hóa học Mới');
    assert(Boolean(chemSubj), 'Retry created the new subject cleanly');
    const chemDecks = await inst.getDecksBySubject(chemSubj.id);
    assert.strictEqual(chemDecks.length, 1, 'Retry created exactly 1 deck');
    const chemCards = await inst.getCardsByDeck(chemDecks[0].id);
    assert.strictEqual(chemCards.length, 2, 'Retry committed both cards cleanly');
    assert(chemCards.every((c) => c.subjectId === chemSubj.id), 'All retried cards bound to the new subject');
    assert.strictEqual(committed.media.size, 1, 'Retry stored inline image Blob cleanly');
    assert.strictEqual(elems['import-raw-input'].value, '', 'Draft cleared only after successful commit');
    assert.strictEqual(dirtyCount, 1, 'Sibling tabs notified via markDbDirty exactly ONCE on retry');
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
    if (prevConfetti === undefined) delete global.Confetti; else global.Confetti = prevConfetti;
  }
});

test('[Wave H3-5] SW selective cache cleanup & runtime cap, ASCII loader retry, and Offline TTS local voice preference', async () => {
  const { settingsModule } = await import('../js/modules/settings.js');
  const { selectBestVoice, ttsModule } = await import('../js/modules/tts.js');

  // 5a. sw.js activate deletes ONLY obsolete tinhminhlakey-* caches (preserving foreign caches) & caps runtime cache
  const swCode = readProjectFile('sw.js');
  const listeners = {};
  const namedCaches = new Map([
    ['tinhminhlakey-v4.20.0-old', new Map()],
    ['tinhminhlakey-v4.30.5-runtime', new Map()],
    ['foreign-app-cache-v1', new Map([['https://example.com/keep', { body: 'keep' }]])]
  ]);
  const deletedNames = [];

  const getOrCreateCache = (name) => {
    if (!namedCaches.has(name)) namedCaches.set(name, new Map());
    const store = namedCaches.get(name);
    return {
      addAll: async (list) => { list.forEach((u) => store.set(u, { status: 200, ok: true, body: u })); },
      put: async (req, res) => { store.set(typeof req === 'string' ? req : req.url, res); },
      keys: async () => Array.from(store.keys()).map((url) => ({ url })),
      delete: async (key) => store.delete(typeof key === 'string' ? key : key.url)
    };
  };

  const swSandbox = {
    URL,
    Promise,
    Set,
    Array,
    module: { exports: {} },
    Response: { error: () => ({ status: 0, ok: false, type: 'error' }) },
    self: {
      location: { origin: 'http://127.0.0.1', href: 'http://127.0.0.1/sw.js' },
      navigator: { onLine: true },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: () => {},
      clients: { claim: () => Promise.resolve() }
    },
    caches: {
      open: async (name) => getOrCreateCache(name),
      match: async (req) => {
        const key = typeof req === 'string' ? req : req.url;
        for (const store of namedCaches.values()) {
          if (store.has(key)) return store.get(key);
        }
        return undefined;
      },
      keys: async () => Array.from(namedCaches.keys()),
      delete: async (name) => {
        deletedNames.push(name);
        return namedCaches.delete(name);
      }
    },
    fetch: async (req) => ({
      status: 200,
      ok: true,
      type: 'basic',
      body: `BODY:${typeof req === 'string' ? req : req.url}`,
      clone() { return { ...this }; }
    })
  };
  swSandbox.exports = swSandbox.module.exports;
  vm.runInNewContext(swCode, swSandbox, { filename: 'sw.js' });

  const { CACHE_NAME, RUNTIME_CACHE_NAME, MAX_RUNTIME_CACHE_ENTRIES } = swSandbox.module.exports;

  // Trigger install to populate precache
  const installWaits = [];
  listeners.install({ waitUntil: (p) => installWaits.push(p) });
  await Promise.all(installWaits);
  const precacheSizeAfterInstall = namedCaches.get(CACHE_NAME).size;
  assert(precacheSizeAfterInstall >= 63, 'Install populates precache with all static + source boot assets');

  // Trigger activate -> deletes ONLY obsolete tinhminhlakey-* caches
  const activateWaits = [];
  listeners.activate({ waitUntil: (p) => activateWaits.push(p) });
  await Promise.all(activateWaits);
  assert(deletedNames.includes('tinhminhlakey-v4.20.0-old'), 'Deletes obsolete tinhminhlakey-v4.20.0-old cache');
  assert(deletedNames.includes('tinhminhlakey-v4.30.5-runtime'), 'Deletes obsolete tinhminhlakey-v4.30.5-runtime cache');
  assert(!deletedNames.includes('foreign-app-cache-v1'), 'Preserves foreign same-origin cache untouched');
  assert(namedCaches.has('foreign-app-cache-v1'), 'Foreign cache still exists after activate');
  assert(namedCaches.has(CACHE_NAME), 'Active precache still exists after activate');

  // Flood runtime cache with distinct query variants > MAX_RUNTIME_CACHE_ENTRIES
  const totalVariants = MAX_RUNTIME_CACHE_ENTRIES + 15;
  for (let i = 0; i < totalVariants; i++) {
    let responded = null;
    const waits = [];
    listeners.fetch({
      request: {
        method: 'GET',
        url: `http://127.0.0.1/backgrounds/bg-pixel-meadow.webp?variant=${i}`,
        mode: 'no-cors',
        headers: { get: () => '*/*' }
      },
      respondWith: (p) => { responded = p; },
      waitUntil: (p) => { waits.push(p); }
    });
    await responded;
    await Promise.all(waits);
  }
  const runtimeStore = namedCaches.get(RUNTIME_CACHE_NAME);
  assert(Boolean(runtimeStore), 'Runtime entries stored in dedicated RUNTIME_CACHE_NAME');
  assert.strictEqual(runtimeStore.size, MAX_RUNTIME_CACHE_ENTRIES, `Runtime cache capped at ${MAX_RUNTIME_CACHE_ENTRIES} entries`);
  assert.strictEqual(namedCaches.get(CACHE_NAME).size, precacheSizeAfterInstall, 'Precached STATIC_ASSETS remain untouched and protected');

  // 5b. _ensureAsciiBgLoaded removes failed <script> tag on error and retries cleanly
  const prevDoc = global.document;
  const prevWin = global.window;
  try {
    const domScripts = [];
    const makeScriptEl = () => {
      const listenersMap = {};
      const el = {
        src: '',
        async: false,
        dataset: {},
        parentNode: null,
        addEventListener(type, fn) { listenersMap[type] = fn; },
        emit(type) { if (listenersMap[type]) listenersMap[type](); },
        remove() {
          const idx = domScripts.indexOf(el);
          if (idx !== -1) domScripts.splice(idx, 1);
          el.parentNode = null;
        }
      };
      return el;
    };

    let loadAttempt = 0;
    global.window = {};
    global.document = {
      head: {
        appendChild(el) {
          loadAttempt++;
          el.parentNode = this;
          domScripts.push(el);
          if (loadAttempt === 1) {
            queueMicrotask(() => el.emit('error'));
          } else {
            queueMicrotask(() => {
              global.window.AsciiBg = { start() {}, stop() {} };
              el.emit('load');
            });
          }
          return el;
        }
      },
      createElement: () => makeScriptEl(),
      querySelector: (sel) => (sel.includes('ascii-bg') ? (domScripts[0] || null) : null)
    };

    const settingsCtx = Object.assign(Object.create(null), settingsModule, { _asciiBgLoadPromise: null });
    const firstTry = await settingsCtx._ensureAsciiBgLoaded();
    assert.strictEqual(firstTry, null, 'First offline attempt resolves null cleanly');
    assert.strictEqual(domScripts.length, 0, 'Failed <script> tag was removed from DOM on error');
    assert.strictEqual(settingsCtx._asciiBgLoadPromise, null, 'Loading promise was reset on error');

    const secondTry = await settingsCtx._ensureAsciiBgLoaded();
    assert(Boolean(secondTry && typeof secondTry.start === 'function'), 'Retry after reconnect injects fresh script and resolves AsciiBg');
    assert.strictEqual(loadAttempt, 2, 'Retry triggered a fresh second script load');
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
    if (prevWin === undefined) delete global.window; else global.window = prevWin;
  }

  // 5c. Offline TTS prefers local voices ahead of remote voices & surfaces toast when no local voice / offline failure
  const voices = [
    { voiceURI: 'vi-remote-exact', name: 'Google Tiếng Việt', lang: 'vi-VN', localService: false },
    { voiceURI: 'vi-local-generic', name: 'Local Vi', lang: 'vi', localService: true }
  ];
  assert.strictEqual(
    selectBestVoice(voices, 'vi-VN', 'auto', { offline: true })?.voiceURI,
    'vi-local-generic',
    'Prefers local voice (localService === true) ahead of remote exact voice'
  );
  assert.strictEqual(
    selectBestVoice(voices, 'vi-VN', 'vi-remote-exact', { offline: true })?.voiceURI,
    'vi-local-generic',
    'On offline path, falls back from remote preferred voice to matching local voice'
  );

  const prevWinTts = global.window;
  try {
    const spoken = [];
    const toasts = [];
    global.window = {
      SpeechSynthesisUtterance: class MockUtterance {
        constructor(text) { this.text = text; }
      },
      speechSynthesis: {
        cancel() {},
        getVoices: () => [{ voiceURI: 'vi-remote-only', name: 'Remote VI', lang: 'vi-VN', localService: false }],
        speak(utt) { spoken.push(utt); }
      }
    };

    const ttsCtx = Object.assign(Object.create(null), ttsModule, {
      showToast(msg, type) { toasts.push({ msg, type }); },
      getTtsRate: () => 1,
      getTtsVoiceURI: () => 'auto'
    });

    const okNoLocal = ttsCtx.speakText('Xin chào tiếng Việt', { offline: true });
    assert.strictEqual(okNoLocal, false, 'Offline speakText returns false when only remote voices exist');
    assert.strictEqual(spoken.length, 0, 'Does not enqueue broken remote utterance while offline');
    assert(
      toasts.some((t) => /offline|cục bộ/i.test(t.msg)),
      'Surfaces clear non-intrusive toast when no usable local voice is installed offline'
    );

    // Offline runtime synthesis error surfaces warning toast instead of failing silently
    global.window.speechSynthesis.getVoices = () => [
      { voiceURI: 'vi-local', name: 'Microsoft An', lang: 'vi-VN', localService: true }
    ];
    global.window.speechSynthesis.speak = (utt) => {
      spoken.push(utt);
      if (typeof utt.onerror === 'function') utt.onerror({ error: 'synthesis-failed' });
    };
    toasts.length = 0;
    ttsCtx.speakText('Kiểm tra lỗi ngoại tuyến', { offline: true });
    assert.strictEqual(ttsCtx.isSpeaking(), false, 'Clears speaking state on utterance error');
    assert(
      toasts.some((t) => t.type === 'warning' && /ngoại tuyến|giọng đọc/i.test(t.msg)),
      'Surfaces warning toast when speech synthesis fails offline'
    );
  } finally {
    if (prevWinTts === undefined) delete global.window; else global.window = prevWinTts;
  }
});
