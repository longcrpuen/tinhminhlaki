const { test, after } = require('node:test');
const {
  readProjectFile,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');
const {
  AIParser,
  parseForgivingQuizJson,
  mergeQuestionBanks
} = require('../js/parser.js');

loadLegacyGlobals();
const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] forgiving-quiz-pipeline.test.js: ${tracker.getCount()}`);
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

const makeQ = (id, question, correct = 'a') => ({
  id,
  question,
  options: [
    { id: 'a', text: 'Đáp án A' },
    { id: 'b', text: 'Đáp án B' },
    { id: 'c', text: 'Đáp án C' },
    { id: 'd', text: 'Đáp án D' }
  ],
  explanation: `Giải thích ngắn cho ${id}.`,
  correct_option_id: correct
});

test('[Forgiving-1] Clean JSON array, wrapper objects (questions/items/data), and single object', () => {
  // Top-level array
  const arrRes = parseForgivingQuizJson(JSON.stringify([makeQ('q1', 'Câu 1?'), makeQ('q2', 'Câu 2?')]));
  assert.strictEqual(arrRes.items.length, 2, 'Parses clean top-level array');
  assert.strictEqual(arrRes.salvaged, false, 'Clean array is not salvaged');
  assert.strictEqual(arrRes.skippedCount, 0, 'Clean array skips 0 items');

  // Wrapper: questions
  const qWrap = parseForgivingQuizJson(JSON.stringify({ quiz_title: 'Test', questions: [makeQ('q1', 'Q1?')] }));
  assert.strictEqual(qWrap.items.length, 1, 'Parses questions wrapper');
  assert.strictEqual(qWrap.salvaged, false);

  // Wrapper: items
  const itemsWrap = parseForgivingQuizJson(JSON.stringify({ items: [makeQ('q1', 'Item 1?'), makeQ('q2', 'Item 2?')] }));
  assert.strictEqual(itemsWrap.items.length, 2, 'Parses items wrapper');
  assert.strictEqual(itemsWrap.salvaged, false);
  const parsedItemsViaAI = AIParser.parse(JSON.stringify({ title: 'Items Deck', items: [makeQ('q1', 'Item 1?')] }));
  assert.strictEqual(parsedItemsViaAI.cards.length, 1, 'AIParser.parse supports items wrapper');

  // Wrapper: data
  const dataWrap = parseForgivingQuizJson(JSON.stringify({ data: [makeQ('q1', 'Data 1?')] }));
  assert.strictEqual(dataWrap.items.length, 1, 'Parses data wrapper');
  const parsedDataViaAI = AIParser.parse(JSON.stringify({ title: 'Data Deck', data: [makeQ('q1', 'Data 1?')] }));
  assert.strictEqual(parsedDataViaAI.cards.length, 1, 'AIParser.parse supports data wrapper');

  // Single object
  const singleRes = parseForgivingQuizJson(JSON.stringify(makeQ('q1', 'Single question?')));
  assert.strictEqual(singleRes.items.length, 1, 'Parses single question object');
  assert.strictEqual(singleRes.salvaged, false);
});

test('[Forgiving-2] Copy-pasted AI chatter + markdown fences + multiple code blocks in one paste', () => {
  const multiPaste = `\uFEFFDưới đây là đợt 1 (2 câu hỏi) cho bạn:
\`\`\`json
{
  "quiz_title": "Mạng máy tính",
  "questions": [
    ${JSON.stringify(makeQ('q1', 'Giao thức nào ở tầng vận chuyển?'))},
    ${JSON.stringify(makeQ('q2', 'Cổng mặc định của HTTP là gì?'))}
  ]
}
\`\`\`
Gõ "tiếp" để sinh đợt câu hỏi kế tiếp (không trùng các câu đã tạo).

Tuyệt vời, đây là đợt 2:
\`\`\`
[
  ${JSON.stringify(makeQ('q3', 'DNS dùng để làm gì?'))}
]
\`\`\`
Chúc bạn học tốt!`;

  const res = parseForgivingQuizJson(multiPaste);
  assert.strictEqual(res.items.length, 3, 'Extracts all 3 questions across multiple fenced blocks with chatter & BOM');
  assert.strictEqual(res.salvaged, false, 'Clean multi-block paste is not flagged as salvaged');
  assert.strictEqual(res.skippedCount, 0, 'No items skipped');

  const rawChatter = `\uFEFFChào bạn, đây là JSON:\n${JSON.stringify({ questions: [makeQ('q1', 'Raw chatter Q?')] })}\nHy vọng hữu ích!`;
  const rawRes = parseForgivingQuizJson(rawChatter);
  assert.strictEqual(rawRes.items.length, 1, 'Strips BOM and leading/trailing chatter without fences');
  assert.strictEqual(rawRes.salvaged, false);
});

test('[Forgiving-3] Trailing commas before } and ]', () => {
  const trailing = `{
    "quiz_title": "Trailing Commas",
    "questions": [
      {
        "id": "q1",
        "question": "2 + 2 bằng mấy?",
        "options": [
          { "id": "a", "text": "4", },
          { "id": "b", "text": "5", },
        ],
        "explanation": "2 + 2 = 4.",
        "correct_option_id": "a",
      },
    ],
  }`;

  const res = parseForgivingQuizJson(trailing);
  assert.strictEqual(res.items.length, 1, 'Parses JSON with trailing commas cleanly');
  assert.strictEqual(res.salvaged, false, 'Trailing comma retry does not mark as salvaged');
  assert.strictEqual(res.skippedCount, 0);
});

test('[Forgiving-4] JSONL (one object per line, raw and fenced)', () => {
  const jsonlRaw = [
    JSON.stringify(makeQ('q1', 'JSONL câu 1?')),
    JSON.stringify(makeQ('q2', 'JSONL câu 2?')),
    JSON.stringify(makeQ('q3', 'JSONL câu 3?'))
  ].join('\n');

  const resRaw = parseForgivingQuizJson(jsonlRaw);
  assert.strictEqual(resRaw.items.length, 3, 'Parses raw JSONL into 3 items');
  assert.strictEqual(resRaw.salvaged, false, 'Clean JSONL is not marked salvaged');
  assert.strictEqual(resRaw.skippedCount, 0);

  const jsonlFenced = `Kết quả JSONL:\n\`\`\`jsonl\n${jsonlRaw}\n\`\`\``;
  const resFenced = parseForgivingQuizJson(jsonlFenced);
  assert.strictEqual(resFenced.items.length, 3, 'Parses ```jsonl fenced block into 3 items');
  assert.strictEqual(resFenced.salvaged, false);

  const aiParsed = AIParser.parse(jsonlFenced);
  assert.strictEqual(aiParsed.cards.length, 3, 'AIParser.parse parses JSONL into 3 valid cards');
  assert.strictEqual(aiParsed.salvaged, false);
});

test('[Forgiving-5] Truncated JSON cut off mid-object and mid-string (including } inside string values)', () => {
  // 5a. Wrapper object truncated mid-string, with braces `{}` inside valid string values and inside truncated string
  const truncatedWrapped = `\`\`\`json
{
  "quiz_title": "Tập hợp & Logic",
  "total_questions": 3,
  "questions": [
    {
      "id": "q1",
      "question": "Tập hợp A = {1, 2, 3} có bao nhiêu phần tử?",
      "options": [
        { "id": "a", "text": "3 (tức |{1,2,3}| = 3)" },
        { "id": "b", "text": "2" }
      ],
      "explanation": "Đếm trực tiếp các phần tử trong {1, 2, 3} cho kết quả 3.",
      "correct_option_id": "a"
    },
    {
      "id": "q2",
      "question": "Hàm f(x) = {x^2} khi x = 2 bằng mấy?",
      "options": [
        { "id": "a", "text": "4" },
        { "id": "b", "text": "2" }
      ],
      "explanation": "Thay x = 2 vào {x^2} được 4.",
      "correct_option_id": "a"
    },
    {
      "id": "q3",
      "question": "Câu 3 bị cắt ngang ngay giữa chuỗi có dấu } và \\"} bên trong`;

  const resWrapped = parseForgivingQuizJson(truncatedWrapped);
  assert.strictEqual(resWrapped.items.length, 2, 'Salvages 2 complete items from wrapped truncated JSON');
  assert.strictEqual(resWrapped.salvaged, true, 'Flags salvaged = true');
  assert.strictEqual(resWrapped.skippedCount, 1, 'Counts 1 truncated trailing item as skipped');
  assert(resWrapped.items[0].question.includes('{1, 2, 3}'), 'Preserves braces inside string values');

  const aiTrunc = AIParser.parse(truncatedWrapped);
  assert.strictEqual(aiTrunc.cards.length, 2, 'AIParser.parse salvages 2 valid cards');
  assert.strictEqual(aiTrunc.salvaged, true, 'AIParser.parse propagates salvaged = true');
  assert.strictEqual(aiTrunc.skippedCount, 1, 'AIParser.parse propagates skippedCount = 1');

  // 5b. Top-level array truncated mid-object (between fields)
  const truncatedArray = `[
    ${JSON.stringify(makeQ('q1', 'Array câu 1?'))},
    { "id": "q2", "question": "Array câu 2 bị cắt giữa chừng", "options": [{"id": "a", "text": "A"`;

  const resArr = parseForgivingQuizJson(truncatedArray);
  assert.strictEqual(resArr.items.length, 1, 'Salvages 1 complete item from truncated top-level array');
  assert.strictEqual(resArr.salvaged, true, 'Flags salvaged = true for truncated array');
  assert.strictEqual(resArr.skippedCount, 1, 'Counts 1 truncated object as skipped');
});

test('[Forgiving-6] Append & deduplication via mergeQuestionBanks (punctuation/case/whitespace/Unicode)', () => {
  const existing = [
    { id: 'c1', question: 'Đạo hàm của x^2 là gì?' },
    { id: 'c2', question: 'Thủ đô của Việt Nam là gì?' }
  ];
  const incoming = [
    { id: 'n1', question: '  đạo   hàm của x^2 là gì!!! ' }, // duplicate (case + whitespace + punctuation)
    { id: 'n2', question: 'THỦ ĐÔ CỦA VIỆT NAM LÀ GÌ...' },  // duplicate (Unicode case + punctuation)
    { id: 'n3', question: 'Tích phân của 2x là gì?' },        // new
    { id: 'n4', question: 'tích phân của 2x là gì?' }         // duplicate within incoming batch itself
  ];

  const result = mergeQuestionBanks(existing, incoming);
  assert.strictEqual(result.merged.length, 3, 'Merged bank has 2 existing + 1 unique new question');
  assert.strictEqual(result.addedCount, 1, 'Reports addedCount = 1');
  assert.strictEqual(result.duplicateCount, 3, 'Reports duplicateCount = 3 (2 vs existing + 1 in-batch)');
  assert.strictEqual(result.merged[0].id, 'c1', 'Preserves existing items untouched');
  assert.strictEqual(result.merged[2].id, 'n3', 'Appends unique new item');
});

test('[Forgiving-7] Import UI integration: Append toggle, deduplication, and salvaged/duplicate toasts', async () => {
  const { importModule } = await import('../js/modules/import.js');
  const indexHtml = readProjectFile('index.html');
  assert(
    indexHtml.includes('id="import-append-mode"') && indexHtml.includes('Nối vào bộ đề hiện tại'),
    'index.html renders Append mode checkbox with Vietnamese label'
  );

  const prevDoc = global.document;
  const prevDb = global.db;
  const prevConfetti = global.Confetti;
  const prevPerf = global.PERF_CONFIG;

  try {
    const { inst } = createTransactionalIdb();
    const subj = await inst.saveSubject({ id: 'subj_math', name: 'Toán' });
    const deck = await inst.saveDeck({ id: 'deck_calc', name: 'Giải tích', subjectId: subj.id });
    await inst.saveCardsBatch([
      {
        id: 'existing_1',
        deckId: deck.id,
        subjectId: subj.id,
        question: 'Đạo hàm của x^2 là gì?',
        options: ['A. 2x', 'B. x'],
        rawOptions: [{ id: 'a', text: '2x' }, { id: 'b', text: 'x' }],
        answerIndex: 0,
        correct_option_id: 'a'
      }
    ]);

    global.db = inst;
    global.Confetti = { fire() {} };
    global.PERF_CONFIG = { USE_WEB_WORKER: false };

    const elems = {
      'import-raw-input': createMockElement({ id: 'import-raw-input', value: '' }),
      'import-validation-alert': createMockElement({ id: 'import-validation-alert' }),
      'import-deck-select': createMockElement({ id: 'import-deck-select', value: deck.id }),
      'import-subject-select': createMockElement({ id: 'import-subject-select', value: subj.id }),
      'import-new-deck-name': createMockElement({ id: 'import-new-deck-name', value: '' }),
      'import-new-deck-desc': createMockElement({ id: 'import-new-deck-desc', value: '' }),
      'import-append-mode': createMockElement({ id: 'import-append-mode', checked: true }),
      'btn-import-submit': createMockElement({ id: 'btn-import-submit' })
    };
    global.document = {
      getElementById: (id) => elems[id] || null,
      querySelector: () => null
    };

    const toasts = [];
    const ctx = Object.assign(Object.create(null), importModule, {
      lastUsedSubjectId: subj.id,
      withButtonLoading: async (_btn, fn) => fn(),
      showToast: (msg, type) => toasts.push({ msg, type }),
      _escapeHtml: (s) => String(s ?? ''),
      setLastUsedSubject(id) { this.lastUsedSubjectId = id; },
      markDbDirty() {},
      _syncImportDeckSelector: async () => {},
      countNeedsReviewCards: () => ({ total: 0, missingImageCount: 0 }),
      updateGlobalStats: async () => {},
      navigateTo() {}
    });

    // 7a. Append mode with 1 duplicate + 1 new question
    elems['import-raw-input'].value = JSON.stringify({
      questions: [
        makeQ('q1', '  đạo hàm của x^2 là gì?! '),
        makeQ('q2', 'Đạo hàm của sin(x) là gì?')
      ]
    });
    await ctx.processImport();

    const cardsAfterAppend = await inst.getCardsByDeck(deck.id);
    assert.strictEqual(cardsAfterAppend.length, 2, 'Append mode adds only 1 non-duplicate card');
    assert(
      toasts.some((t) => t.msg.includes('Đã thêm 1 câu mới (lọc bỏ 1 câu trùng)')),
      'Shows append-with-duplicates toast with exact counts'
    );

    // 7b. Salvaged truncated import (append mode off)
    toasts.length = 0;
    elems['import-append-mode'].checked = false;
    elems['import-raw-input'].value = `{"questions": [${JSON.stringify(makeQ('q3', 'Đạo hàm của cos(x) là gì?'))}, {"id": "q4", "question": "Bị cắt ngang`;
    await ctx.processImport();

    assert(
      toasts.some((t) => t.msg.includes('Đã tự cứu 1 câu hợp lệ (bỏ qua 1 câu lỗi/cắt ngang)')),
      'Shows salvaged import toast with exact counts'
    );
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
    if (prevConfetti === undefined) delete global.Confetti; else global.Confetti = prevConfetti;
    if (prevPerf === undefined) delete global.PERF_CONFIG; else global.PERF_CONFIG = prevPerf;
  }
});

test('[Forgiving-8] Built-in AI prompt template: explanation-before-answer, anti-fatigue batching (>45), and quality floor', () => {
  const prompt20 = AIParser.generateAIPromptTemplate({ topic: 'Giải tích', count: 20, difficulty: 'medium' });
  const prompt60 = AIParser.generateAIPromptTemplate({ topic: 'Giải tích', count: 60, difficulty: 'medium' });
  const promptAuto = AIParser.generateAIPromptTemplate({ topic: 'Giải tích', count: 'auto', difficulty: 'medium' });

  for (const [label, prompt] of [['count=20', prompt20], ['count=60', prompt60], ['auto', promptAuto]]) {
    const jsonMatch = prompt.match(/(?:^|\r?\n)```json\s*\r?\n([\s\S]*?)\r?\n```/);
    assert(Boolean(jsonMatch && jsonMatch[1]), `[${label}] Prompt contains JSON schema sample`);
    const sample = jsonMatch[1];
    const expIdx = sample.indexOf('"explanation"');
    const ansIdx = sample.indexOf('"correct_option_id"');
    assert(expIdx !== -1 && ansIdx !== -1 && expIdx < ansIdx, `[${label}] Schema places "explanation" BEFORE "correct_option_id"`);
    assert(
      prompt.includes('đặt trường `"explanation"` TRƯỚC trường `"correct_option_id"`'),
      `[${label}] Explicit rule instructs writing explanation before finalizing answer key`
    );
    assert(
      prompt.includes('Gõ "tiếp" để sinh đợt câu hỏi kế tiếp (không trùng các câu đã tạo).') &&
      prompt.includes('45'),
      `[${label}] Includes anti-fatigue >45 batching rule and exact continuation line`
    );
    assert(
      prompt.includes('từ câu đầu tiên đến câu cuối cùng') && prompt.includes('1–2 câu'),
      `[${label}] Enforces uniform quality floor from first question to last`
    );
  }

  assert(
    prompt60.includes('VÌ SỐ CÂU YÊU CẦU (60) > 45'),
    'count=60 activates anti-fatigue max-45 batching mode in opening rule'
  );
});
