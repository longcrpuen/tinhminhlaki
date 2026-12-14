const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  createAssertTracker,
  readProjectFile,
  readAppBundleSource
} = require('./helpers/test-env');

const ROOT = path.resolve(__dirname, '..');

test('[Wave G4b-1] CSV/TSV & Anki parser: RFC-4180, BOM, Anki directives, 5 card types, mapping & errors', async () => {
  const { assert, getCount } = createAssertTracker();
  const {
    CSVAnkiParser,
    detectDelimiter,
    parseDelimitedRows,
    detectColumnMapping,
    parseToCards
  } = await import('../js/csv-parser.js');

  assert(typeof CSVAnkiParser.parseToCards === 'function', 'CSVAnkiParser exports parseToCards');

  // 1. UTF-8 BOM + CRLF + RFC-4180 multiline quoted cell + escaped "" quotes
  const bomCsv = '\uFEFFQuestion,Answer,Explanation,Tags\r\n'
    + '"Line 1\r\n""Quoted"" Line 2","Alpha | Beta","First line.\r\nSecond line.","bio, cell"\r\n';
  assert.strictEqual(detectDelimiter(bomCsv), ',', 'detects comma delimiter with BOM');
  const parsedRows = parseDelimitedRows(bomCsv);
  assert.strictEqual(parsedRows.rows.length, 2, 'parses header + 1 multiline row');
  assert.strictEqual(parsedRows.rows[1][0], 'Line 1\n"Quoted" Line 2', 'unescapes "" quotes and preserves multiline cell');

  const bomResult = parseToCards(bomCsv);
  assert.strictEqual(bomResult.cards.length, 1, 'produces 1 valid card');
  assert.strictEqual(bomResult.cards[0].type, 'short_text', '2/4-col Basic card defaults to short_text');
  assert.strictEqual(bomResult.cards[0].correct_answer, 'Alpha | Beta', 'preserves synonym pipe in short_text');
  assert.deepStrictEqual(bomResult.cards[0].tags, ['bio', 'cell'], 'parses comma-separated tags');

  // 2. Anki directives (#separator:tab, #html:true, #columns:, #tags column:) + HTML/script sanitization
  const ankiTxt = [
    '#separator:tab',
    '#html:true',
    '#deck:Sinh học 12',
    '#columns:Front\tBack\tExtra\tTags',
    '#tags column:4',
    '<b>ADN</b> là viết tắt của gì?<br><script>alert(1)</script>Gợi ý\tAxit deoxyribonucleic &amp; nhân tế bào\tNằm trong nhân.\tgenetics molecular',
    '{{c1::Mitochondria::bào quan}} là nhà máy {{c2::năng lượng|ATP}}.\t\tSinh ATP.\tcell'
  ].join('\n');

  assert.strictEqual(detectDelimiter(ankiTxt), '\t', 'honors #separator:tab directive');
  const ankiRes = parseToCards(ankiTxt);
  assert.strictEqual(ankiRes.errors.length, 0, 'Anki sample parses with zero errors');
  assert.strictEqual(ankiRes.cards.length, 2, 'Anki sample produces 2 cards');
  assert(!ankiRes.cards[0].question.includes('<script>') && !ankiRes.cards[0].question.includes('<b>'), 'strips HTML and script tags when #html:true');
  assert(ankiRes.cards[0].question.includes('\nGợi ý'), 'converts <br> to newline');
  assert(ankiRes.cards[0].correct_answer.includes('& nhân tế bào'), 'decodes &amp; HTML entity');
  assert.strictEqual(ankiRes.cards[0].source, 'anki', 'marks source as anki when directives present');
  assert.strictEqual(ankiRes.cards[1].type, 'cloze', 'auto-detects cloze card from {{c1::...}}');
  assert.deepStrictEqual(ankiRes.cards[1].cloze_answers, ['Mitochondria', 'năng lượng|ATP'], 'extracts cloze_answers array');

  // 3. Semicolon CSV with MCQ, multi_select, numeric, and malformed row errors
  const semiCsv = [
    'Câu hỏi;Option A;Option B;Option C;Option D;Đáp án;Giải thích;Loại',
    'Thủ đô Việt Nam?;TP.HCM;Hà Nội;Đà Nẵng;Huế;B;Hà Nội từ 1945;',
    'Số nguyên tố chẵn và lẻ < 4?;1;2;3;4;B, C;2 và 3 là số nguyên tố;',
    'Giá trị của 6*7?;;;;;42;6 nhân 7 = 42;numeric',
    ';A;B;C;D;A;Thiếu câu hỏi;',
    'Câu lỗi MCQ;Một;Hai;Ba;Bốn;Z;Đáp án Z không tồn tại;'
  ].join('\n');

  assert.strictEqual(detectDelimiter(semiCsv), ';', 'detects semicolon delimiter');
  const semiRes = parseToCards(semiCsv);
  assert.strictEqual(semiRes.cards.length, 3, 'parses 3 valid cards (MCQ + multi_select + numeric)');
  assert.strictEqual(semiRes.errors.length, 2, 'reports 2 malformed row errors');
  assert.strictEqual(semiRes.cards[0].type, 'multiple_choice', 'single letter B maps to multiple_choice');
  assert.strictEqual(semiRes.cards[0].answerIndex, 1, 'answerIndex matches B (1)');
  assert.strictEqual(semiRes.cards[1].type, 'multi_select', 'multi-letter B, C maps to multi_select');
  assert.deepStrictEqual(semiRes.cards[1].correct_option_ids, ['B', 'C'], 'sets uppercase correct_option_ids');
  assert.strictEqual(semiRes.cards[2].type, 'numeric', 'explicit numeric cardType maps to numeric');
  assert.strictEqual(semiRes.cards[2].correct_answer, '42', 'preserves numeric answer');

  // 4. Sparse MCQ columns (A, C, D filled, B empty, answer C) preserve original column letter IDs
  const sparseCsv = [
    'Question,Option A,Option B,Option C,Option D,Answer,Explanation',
    'Sparse MCQ?,Alpha,,Gamma,Delta,C,Column C is Gamma',
    'Sparse invalid B?,Alpha,,Gamma,Delta,B,Column B is empty'
  ].join('\n');
  const sparseRes = parseToCards(sparseCsv);
  assert.strictEqual(sparseRes.cards.length, 1, 'sparse MCQ parses valid row and rejects empty column answer');
  assert.strictEqual(sparseRes.errors.length, 1, 'sparse MCQ reports error when answer targets blank column B');
  assert.deepStrictEqual(sparseRes.cards[0].rawOptions.map(o => o.id), ['a', 'c', 'd'], 'preserves original column letter IDs a, c, d');
  assert.strictEqual(sparseRes.cards[0].answerIndex, 1, 'answer C resolves to index 1 (Gamma)');
  assert.strictEqual(sparseRes.cards[0].correct_option_id, 'c', 'preserves correct_option_id as c');
  assert.strictEqual(sparseRes.cards[0].options[1], 'C. Gamma', 'display option preserves C. Gamma label');

  // 5. Custom column mapping & hasHeader override
  const headerless = 'ColA_ans,ColQ_front\n"Paris","Capital of France?"';
  const colCheck = detectColumnMapping([['ColA_ans', 'ColQ_front'], ['Paris', 'Capital of France?']], {}, { hasHeader: true });
  assert.strictEqual(colCheck.hasHeader, true, 'honors explicit hasHeader override');
  const mappedRes = parseToCards(headerless, {
    hasHeader: true,
    mapping: { question: 1, answer: 0 }
  });
  assert.strictEqual(mappedRes.cards.length, 1, 'custom mapping parses 1 card');
  assert.strictEqual(mappedRes.cards[0].question, 'Capital of France?', 'custom mapping maps col 1 to question');
  assert.strictEqual(mappedRes.cards[0].correct_answer, 'Paris', 'custom mapping maps col 0 to answer');
  assert(Array.isArray(mappedRes.previewRows) && mappedRes.previewRows.length === 1, 'returns previewRows');

  // 6. Explicit -1 unmaps an auto-detected column cleanly
  const unmappedRes = parseToCards('Question,Answer,Tags\n"Q1","A1","bio, cell"', {
    mapping: { tags: -1 }
  });
  assert.strictEqual(unmappedRes.cards.length, 1, 'unmapping tags still parses card');
  assert.deepStrictEqual(unmappedRes.cards[0].tags, [], 'explicit -1 keeps auto-detected tags column unmapped');

  console.log(`[ASSERTION_COUNT] wave-g4b-1: ${getCount()}`);
});

test('[Wave G4b-2] Offline TTS sanitizer, language detector, chunker, voice selector & lifecycle', async () => {
  const { assert, getCount } = createAssertTracker();
  const {
    detectSpeechLang,
    sanitizeTextForSpeech,
    splitSpeechChunks,
    filterAndSortTtsVoices,
    selectBestVoice,
    TTS_AUTO_VOICE_LABEL,
    ttsModule
  } = await import('../js/modules/tts.js');

  // 1. Language detection
  assert.strictEqual(detectSpeechLang('Đạo hàm của hàm số bậc hai là gì?'), 'vi-VN', 'detects Vietnamese diacritics as vi-VN');
  assert.strictEqual(detectSpeechLang('What is the derivative of x squared?'), 'en-US', 'detects English prose as en-US');

  // 2. Cloze masked vs revealed
  const clozeRaw = '{{c1::H2O::công thức}} là nước và {{c2::O2}} là khí oxi.';
  const maskedVi = sanitizeTextForSpeech(clozeRaw, { maskCloze: true, lang: 'vi-VN' });
  assert(maskedVi.includes('chỗ trống, công thức') && !maskedVi.includes('H2O'), 'masked Vietnamese cloze replaces answer with chỗ trống + hint');
  const revealedVi = sanitizeTextForSpeech(clozeRaw, { maskCloze: false, lang: 'vi-VN' });
  assert(revealedVi.includes('H2O') && revealedVi.includes('O2'), 'revealed cloze includes inner answers');
  const maskedEn = sanitizeTextForSpeech('{{c1::Paris::capital}} is in France.', { maskCloze: true, lang: 'en-US' });
  assert(maskedEn.includes('blank, capital') && !maskedEn.includes('Paris'), 'masked English cloze uses blank');

  // 3. LaTeX, HTML & Markdown sanitization
  const mathRaw = '<p>Công thức: $\\frac{a}{b} + \\sqrt{x} \\times \\pi \\le 10$ và **đậm** `code`.</p><script>bad()</script>';
  const mathSpeech = sanitizeTextForSpeech(mathRaw, { lang: 'vi-VN' });
  assert(!mathSpeech.includes('<p>') && !mathSpeech.includes('bad()') && !mathSpeech.includes('**') && !mathSpeech.includes('$'), 'strips HTML, script, markdown, and math delimiters');
  assert(mathSpeech.includes('a / b') && mathSpeech.includes('căn bậc hai x') && mathSpeech.includes('nhân') && mathSpeech.includes('pi'), 'converts LaTeX commands to spoken Vietnamese');

  // 4. Sentence chunking <= 280 chars
  const longText = Array.from({ length: 12 }, (_, i) => `Đây là câu giải thích chi tiết số ${i + 1} giúp ghi nhớ kiến thức lâu dài hơn.`).join(' ');
  const chunks = splitSpeechChunks(longText, 280);
  assert(chunks.length >= 2, 'splits long text into multiple chunks');
  assert(chunks.every(c => c.length <= 280), 'every speech chunk is <= 280 characters');

  // 5. Voice selection & fallback
  const mockVoices = [
    { voiceURI: 'en-remote', name: 'En Remote', lang: 'en-US', localService: false },
    { voiceURI: 'en-local', name: 'En Local', lang: 'en-US', localService: true },
    { voiceURI: 'vi-prefix', name: 'Vi Generic', lang: 'vi', localService: false },
    { voiceURI: 'vi-local', name: 'Vi Local', lang: 'vi-VN', localService: true }
  ];
  assert.strictEqual(selectBestVoice(mockVoices, 'vi-VN', 'auto')?.voiceURI, 'vi-local', 'prefers local exact vi-VN voice');
  assert.strictEqual(selectBestVoice(mockVoices, 'en-US', 'en-remote')?.voiceURI, 'en-remote', 'honors matching preferredVoiceURI');
  assert.strictEqual(selectBestVoice(mockVoices, 'vi-VN', 'en-remote')?.voiceURI, 'vi-local', 'ignores cross-language preferredVoiceURI and picks vi-VN');
  assert.strictEqual(selectBestVoice([], 'vi-VN', 'auto'), null, 'returns null when no voices available');

  // 5b. filterAndSortTtsVoices: strict VI/EN filtering, VI-first Natural/local ordering, en-US/en-GB priority
  const mixedVoices = [
    { voiceURI: 'fr-1', name: 'Thomas', lang: 'fr-FR', localService: true },
    { voiceURI: 'ja-1', name: 'Kyoko', lang: 'ja-JP', localService: true },
    { voiceURI: 'en-au', name: 'Karen', lang: 'en-AU', localService: true },
    { voiceURI: 'en-gb', name: 'Daniel', lang: 'en-GB', localService: true },
    { voiceURI: 'en-us', name: 'Samantha', lang: 'en-US', localService: true },
    { voiceURI: 'vi-remote', name: 'Google Tiếng Việt', lang: 'vi-VN', localService: false },
    { voiceURI: 'vi-local', name: 'Microsoft An', lang: 'vi-VN', localService: true },
    { voiceURI: 'vi-natural', name: 'Microsoft HoaiMy Online (Natural)', lang: 'vi-VN', localService: false },
    { voiceURI: 'vi-short', name: 'Vi Generic', lang: 'vi', localService: false }
  ];
  const sortedMixed = filterAndSortTtsVoices(mixedVoices);
  assert.deepStrictEqual(
    sortedMixed.map(v => v.voiceURI),
    ['vi-natural', 'vi-local', 'vi-remote', 'vi-short', 'en-us', 'en-gb'],
    'filterAndSortTtsVoices drops non-VI/EN & en-AU when en-US/en-GB exist, sorting VI (Natural/local first) before en-US then en-GB'
  );
  const enFallbackOnly = filterAndSortTtsVoices([
    { voiceURI: 'de-1', name: 'Anna', lang: 'de-DE', localService: true },
    { voiceURI: 'en-au', name: 'Karen', lang: 'en-AU', localService: true }
  ]);
  assert.deepStrictEqual(
    enFallbackOnly.map(v => v.voiceURI),
    ['en-au'],
    'filterAndSortTtsVoices falls back to other en-* only when zero en-US/en-GB exist'
  );
  const noViEn = filterAndSortTtsVoices([
    { voiceURI: 'fr-1', name: 'Thomas', lang: 'fr-FR', localService: true },
    { voiceURI: 'zh-1', name: 'Tingting', lang: 'zh-CN', localService: true }
  ]);
  assert.deepStrictEqual(noViEn, [], 'filterAndSortTtsVoices returns empty array when neither VI nor EN voices exist');
  assert.strictEqual(TTS_AUTO_VOICE_LABEL, 'Tự động (Ưu tiên Tiếng Việt)', 'default auto voice label matches Vietnamese-first copy');

  // 6. Graceful no-op when speechSynthesis is absent + stopSpeech on navigation/study transitions
  const ctx = Object.assign({}, ttsModule);
  assert.strictEqual(ctx.isTtsSupported(), false, 'detects absence of window.speechSynthesis in Node');
  assert.strictEqual(ctx.speakText('Test'), false, 'speakText safely returns false when unsupported');
  assert.doesNotThrow(() => ctx.stopSpeech(), 'stopSpeech no-ops cleanly without window');

  const appSrc = readProjectFile('js/app.js');
  const sessionSrc = readProjectFile('js/modules/study/study-session.js');
  const quizSrc = readProjectFile('js/modules/study/study-quiz.js');
  const fcSrc = readProjectFile('js/modules/study/study-flashcard.js');
  assert(appSrc.includes('this.stopSpeech'), 'App.navigateTo stops speech');
  assert(sessionSrc.includes('this.stopSpeech'), 'study-session stops speech on exit/render/complete');
  assert(quizSrc.includes('this.stopSpeech'), 'study-quiz stops speech on next/prev');
  assert(fcSrc.includes('this.stopSpeech'), 'study-flashcard stops speech on flip/rate/next');

  console.log(`[ASSERTION_COUNT] wave-g4b-2: ${getCount()}`);
});

test('[Wave G4b-3] Strict CSP, SW v4.28.1, TTS cyber-dropdown, sparse backup self-heal & bundle parity', async () => {
  const { assert, getCount } = createAssertTracker();

  // 1. SW version & precache entries
  const { CACHE_VERSION_PREFIX, STATIC_ASSETS } = require(path.join(ROOT, 'sw.js'));
  assert(
    /^tinhminhlakey-v4\.(28\.[1-9]\d*|29\.\d+|[3-9]\d+\.\d+)$/.test(CACHE_VERSION_PREFIX),
    'sw.js bumped to tinhminhlakey-v4.28.1 or newer'
  );
  assert.strictEqual(STATIC_ASSETS.length, 63, 'sw.js STATIC_ASSETS preserves 63 precached entries');
  assert(STATIC_ASSETS.includes('./js/modules/tts.js'), 'sw.js STATIC_ASSETS includes ./js/modules/tts.js');

  // 2. Zero inline style= in index.html & js/**/*.js + TTS .cyber-dropdown markup
  const html = readProjectFile('index.html');
  assert(!/\sstyle\s*=\s*["']/.test(html), 'index.html has zero inline style= attributes');
  assert(html.includes('id="btn-import-mode-csv"') && html.includes('id="import-csv-panel"'), 'index.html adds CSV/Anki tab & panel');
  assert(html.includes('id="btn-card-tts"') && html.includes('id="btn-flashcard-tts-front"') && html.includes('id="btn-flashcard-tts-back"'), 'index.html adds Quiz & Flashcard TTS buttons');
  assert(html.includes('id="settings-tts-section"') && html.includes('id="setting-tts-autoread"'), 'index.html adds TTS settings section');
  assert(
    html.includes('id="tts-voice-dropdown-wrap"') &&
    html.includes('id="tts-voice-dropdown-trigger"') &&
    html.includes('id="tts-voice-dropdown-label"') &&
    html.includes('id="tts-voice-dropdown-menu"') &&
    html.includes('id="setting-tts-voice" class="form-control is-hidden"') &&
    html.includes('Tự động (Ưu tiên Tiếng Việt)'),
    'index.html upgrades TTS voice selector to .cyber-dropdown with hidden select parity and Vietnamese-first label'
  );

  // 2b. Sparse MCQ backup self-heal preserves rawOptions[].id & answerIndex
  const backupMethods = require(path.join(ROOT, 'js', 'db', 'db-backup.js'));
  const sparseCard = {
    type: 'multiple_choice',
    question: 'Sparse MCQ backup test?',
    options: ['A. Alpha', 'C. Gamma', 'D. Delta'],
    rawOptions: [
      { id: 'a', text: 'Alpha' },
      { id: 'c', text: 'Gamma' },
      { id: 'd', text: 'Delta' }
    ],
    answerIndex: 1,
    correct_option_id: 'c',
    correctOptionId: 'c'
  };
  const sparseMutated = backupMethods.healCorruptedCardOptions(sparseCard);
  assert.strictEqual(sparseMutated, false, 'healthy sparse MCQ card is not needlessly mutated by healCorruptedCardOptions');
  assert.strictEqual(sparseCard.answerIndex, 1, 'sparse MCQ answerIndex stays 1 (Gamma) instead of shifting to 2');
  assert.strictEqual(sparseCard.correct_option_id, 'c', 'sparse MCQ preserves correct_option_id as c');
  assert.strictEqual(sparseCard.options[1], 'C. Gamma', 'sparse MCQ preserves C. Gamma display prefix');

  const shiftedSparse = {
    type: 'multiple_choice',
    question: 'Sparse MCQ with stale answerIndex?',
    options: ['A. Alpha', 'C. Gamma', 'D. Delta'],
    rawOptions: [
      { id: 'a', text: 'Alpha' },
      { id: 'c', text: 'Gamma' },
      { id: 'd', text: 'Delta' }
    ],
    answerIndex: 2,
    correct_option_id: 'C'
  };
  assert.strictEqual(backupMethods.healCorruptedCardOptions(shiftedSparse), true, 'heals stale answerIndex on sparse MCQ');
  assert.strictEqual(shiftedSparse.answerIndex, 1, 'resolves uppercase C against rawOptions[].id to index 1');
  assert.strictEqual(shiftedSparse.correct_option_id, 'c', 'normalizes correct_option_id to lowercase c');
  assert.strictEqual(shiftedSparse.correctOptionId, 'c', 'syncs correctOptionId to lowercase c');

  const walk = (dir) => {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walk(full));
      else if (ent.name.endsWith('.js')) out.push(full);
    }
    return out;
  };
  for (const file of walk(path.join(ROOT, 'js'))) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (rel === 'js/parser.js' || rel === 'js/modules/rich-text.js') continue;
    const src = fs.readFileSync(file, 'utf8');
    assert(!/\sstyle\s*=\s*["'`]/.test(src), `zero HTML style= attribute in ${rel}`);
  }

  // 3. CSS invariants: !important <= 67, zero ") :", Wave G4b import/TTS CSS present & Spring Float hover reverted
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');
  const totalImportant = ((styleCss + themeCss).match(/!important/g) || []).length;
  assert(totalImportant <= 67, `total !important (${totalImportant}) stays <= 67`);
  assert(!/\)\s+:/.test(styleCss) && !/\)\s+:/.test(themeCss), 'CSS files contain zero ") :" pseudo-class bugs');
  assert(styleCss.includes('.import-mode-tabs') && styleCss.includes('.csv-preview-table') && styleCss.includes('.btn-card-tts.is-speaking'), 'Wave G4b CSV import and TTS CSS rules remain intact');
  assert(!styleCss.includes('.bank-card-item::after {') && !styleCss.includes('.stat-card::after {'), 'Spring Float ::after shadow layers reverted on card components');
  assert(!/\.quiz-card:hover\b/.test(styleCss) && !/\.exam-question-card:hover\b/.test(styleCss), 'quiz-card and exam-question-card have no hover lift');

  // 4. Bundle parity
  const bundle = readAppBundleSource();
  assert(bundle.includes('toggleSpeakCurrentCard') && bundle.includes('sanitizeTextForSpeech'), 'app bundle includes TTS APIs');

  console.log(`[ASSERTION_COUNT] wave-g4b-3: ${getCount()}`);
});
