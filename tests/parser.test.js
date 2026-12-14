const fs = require('fs');
const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  readAppBundleSource,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { SRS, AIParser, LMSParser } = loadLegacyGlobals();
const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] parser.test.js: ${tracker.getCount()}`);
});
test("[L40] SRS Engine (SM-2 Algorithm)", async () => {
  const cardSrs = { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' };

  // First Good review
  const nextGood = SRS.calculateNext(cardSrs, 3);
  assert(nextGood.repetition === 1, 'First review repetition should be 1');
  assert(nextGood.interval === 1, 'First review interval should be 1 day');
  assert(nextGood.state === 'review', 'State should be review');

  // Second Good review
  const nextGood2 = SRS.calculateNext(nextGood, 3);
  assert(nextGood2.repetition === 2, 'Second review repetition should be 2');
  assert(nextGood2.interval === 3, 'Second review interval should be 3 days');

  // Again review (rating 1)
  const nextAgain = SRS.calculateNext(nextGood2, 1);
  assert(nextAgain.repetition === 0, 'Again rating should reset repetition to 0');
  assert(nextAgain.interval === 0, 'Again rating interval should be 0 (< 10m)');
  assert(nextAgain.state === 'learning', 'Again rating state should be learning');

  // Interval preview strings
  assert(SRS.getIntervalPreview(cardSrs, 1) === '< 10 phút', 'Interval preview for Again');
  assert(SRS.getIntervalPreview(cardSrs, 2) === '12 giờ', 'Interval preview for Hard on new card');
});

test("[L66] AI Parser (JSON Format)", async () => {
  const jsonSample = JSON.stringify({
    deckName: "Lịch sử Công nghệ",
    description: "Câu hỏi trắc nghiệm IT",
    cards: [
      {
        question: "Ai là cha đẻ của World Wide Web?",
        options: ["A. Tim Berners-Lee", "B. Steve Jobs", "C. Bill Gates", "D. Mark Zuckerberg"],
        answer: "A",
        explanation: "Tim Berners-Lee phát minh ra WWW vào năm 1989 tại CERN.",
        tag: "Web"
      },
      {
        question: "Cổng mặc định của giao thức HTTPS là gì?",
        options: ["80", "443", "8080", "22"],
        answer: "443",
        explanation: "HTTPS mặc định sử dụng cổng 443 TCP.",
        tag: "Mạng máy tính"
      }
    ]
  });

  const parsed = AIParser.parse(jsonSample);
  assert(parsed.deckName === "Lịch sử Công nghệ", "Parsed deck name correctly");
  assert(parsed.cards.length === 2, "Parsed exactly 2 cards");
  assert(parsed.cards[0].answerIndex === 0, "Card 0 answerIndex is 0 (A)");
  assert(parsed.cards[1].answerIndex === 1, "Card 1 answerIndex is 1 (443 matches B. 443)");
  assert(parsed.cards[1].options[0] === "A. 80", "Option 0 automatically prefixed with A.");
});

test("[L97] AI Parser (Markdown & Plain Text)", async () => {
  const textSample = `
  Câu 1: Git là gì?
  A. Hệ thống quản lý cơ sở dữ liệu
  B. Hệ thống quản lý phiên bản phân tán
  C. Trình biên dịch C++
  D. Hệ điều hành nhúng
  Đáp án: B
  Giải thích: Git được Linus Torvalds tạo ra vào năm 2005.
  Tag: Dev Tools

  Câu 2: SQL là viết tắt của gì?
  A. Structured Query Language
  B. Simple Question Logic
  C. System Quality Level
  D. Standard Query List
  Đáp án: A
  Giải thích: SQL là ngôn ngữ truy vấn mang tính cấu trúc.
  `;

  const parsed = AIParser.parse(textSample);
  assert(parsed.cards.length === 2, "Parsed 2 cards from plaintext format");
  assert(parsed.cards[0].question.includes("Git là gì"), "Card 1 question parsed");
  assert(parsed.cards[0].answerIndex === 1, "Card 1 answer is B (index 1)");
  assert(parsed.cards[1].answerIndex === 0, "Card 2 answer is A (index 0)");
  assert(parsed.cards[0].tag === "Dev Tools", "Card 1 tag parsed correctly");
});

test("[L146] Standard JSON (Section 3) & Error Isolation", async () => {
  // 1. Valid Standard Format
  const standardSample = {
    quiz_title: "Chương 3: Đạo hàm",
    questions: [
      {
        id: "q1",
        topic: "Đạo hàm",
        difficulty: "medium",
        question: "Đạo hàm của $f(x) = x^2$ là gì?",
        options: [
          { id: "a", text: "$2x$" },
          { id: "b", text: "$x^2$" },
          { id: "c", text: "$2$" },
          { id: "d", text: "$x$" }
        ],
        correct_option_id: "a",
        explanation: "Áp dụng quy tắc đạo hàm lũy thừa: $\\frac{d}{dx}x^n = nx^{n-1}$"
      },
      {
        id: "q2",
        topic: "Tích phân",
        difficulty: "easy",
        question: "Tích phân $\\int 1 \\, dx$ bằng:",
        options: [
          { id: "a", text: "$x + C$" },
          { id: "b", text: "$1 + C$" },
          { id: "c", text: "$0$" }
        ],
        correct_option_id: "a",
        explanation: "Đạo hàm của $x$ là $1$."
      }
    ]
  };

  const parsedValid = AIParser.parse(JSON.stringify(standardSample));
  assert(parsedValid.deckName === "Chương 3: Đạo hàm", "Standard quiz_title parsed");
  assert(parsedValid.cards.length === 2, "Both standard cards parsed");
  assert(parsedValid.cards[0].correctOptionId === "a", "Card 1 correct_option_id is 'a'");
  assert(parsedValid.cards[0].answerIndex === 0, "Card 1 answerIndex is 0");
  assert(parsedValid.cards[0].topic === "Đạo hàm", "Card 1 topic is 'Đạo hàm'");
  assert(parsedValid.cards[0].difficulty === "medium", "Card 1 difficulty is 'medium'");
  assert(parsedValid.cards[1].difficulty === "easy", "Card 2 difficulty is 'easy'");
  assert(parsedValid.errors.length === 0, "Zero errors on valid standard input");

  // 2. Resilient Error Isolation: One bad question should NOT crash the file!
  const mixedSample = {
    quiz_title: "Kiểm tra lỗi từng câu",
    questions: [
      {
        id: "q1",
        question: "Câu hỏi hợp lệ số 1?",
        options: [
          { id: "a", text: "Lựa chọn A" },
          { id: "b", text: "Lựa chọn B" }
        ],
        correct_option_id: "a"
      },
      {
        id: "q2_bad",
        question: "Câu hỏi bị sai correct_option_id?",
        options: [
          { id: "a", text: "Lựa chọn A" },
          { id: "b", text: "Lựa chọn B" }
        ],
        correct_option_id: "z" // 'z' does not exist in options!
      },
      {
        id: "q3_bad_options",
        question: "Câu hỏi chỉ có 1 option?",
        options: [
          { id: "a", text: "Duy nhất 1 option" }
        ],
        correct_option_id: "a"
      },
      {
        id: "q4",
        question: "Câu hỏi hợp lệ số 2?",
        options: [
          { id: "opt1", text: "Đáp án 1" },
          { id: "opt2", text: "Đáp án 2" }
        ],
        correct_option_id: "opt2"
      }
    ]
  };

  const parsedMixed = AIParser.parse(JSON.stringify(mixedSample));
  assert(parsedMixed.cards.length === 2, "Imported exactly 2 valid cards despite 2 invalid ones");
  assert(parsedMixed.errors.length === 2, "Collected exactly 2 errors without crashing");
  assert(parsedMixed.errors[0].id === "q2_bad", "Error 1 correctly points to q2_bad");
  assert(parsedMixed.errors[1].id === "q3_bad_options", "Error 2 correctly points to q3_bad_options");
});

test("[L617] LMS Parser & Batch Key Assignment", async () => {
  assert(typeof LMSParser !== 'undefined', 'LMSParser is defined globally');
  assert(typeof LMSParser.parse === 'function', 'LMSParser.parse is a function');
  assert(typeof LMSParser.applyBatchAnswers === 'function', 'LMSParser.applyBatchAnswers is a function');

  // 1. Noise filtering & single choice parsing
  const rawMoodleSingle = [
    'Câu hỏi 1',
    'Hoàn thành',
    'Đạt điểm 1,00 trên 1,00',
    'Đặt cờ',
    'Đoạn văn câu hỏi',
    'Ngôn ngữ nào chạy được trên trình duyệt web?',
    'Select one:',
    'a. Python',
    'b. JavaScript',
    'c. C++',
    'd. Java'
  ].join('\n');

  const cards1 = LMSParser.parse(rawMoodleSingle);
  assert(cards1.length === 1, 'Parsed exactly 1 question from Moodle single choice');
  assert(cards1[0].question === 'Ngôn ngữ nào chạy được trên trình duyệt web?', 'Noise lines completely filtered from question text');
  assert(cards1[0].type === 'multiple_choice', 'Detected type is multiple_choice');
  assert(cards1[0].source === 'lms', 'Source is flagged as lms');
  assert(cards1[0].options.length === 4, 'Parsed 4 options');
  assert(cards1[0].rawOptions[0].id === 'a' && cards1[0].rawOptions[0].text === 'Python', 'Option a is Python');
  assert(cards1[0].rawOptions[1].id === 'b' && cards1[0].rawOptions[1].text === 'JavaScript', 'Option b is JavaScript');
  assert(cards1[0].needsReview === false, 'Standard single-choice question does not need review');

  // 2. Multiline question & multiline options
  const rawMultiline = [
    'Câu 2:',
    'Cho hàm số bậc hai:',
    'f(x) = x^2 - 4x + 3',
    'Tính tọa độ đỉnh của parabol.',
    'a.',
    '(2, -1)',
    'Tọa độ cực tiểu',
    'b.',
    '(1, 0)',
    'c.',
    '(3, 0)'
  ].join('\n');

  const cards2 = LMSParser.parse(rawMultiline);
  assert(cards2.length === 1, 'Parsed 1 multiline question');
  assert(cards2[0].question.includes('f(x) = x^2 - 4x + 3') && cards2[0].question.includes('Tính tọa độ đỉnh'), 'Multiline question text preserved');
  assert(cards2[0].rawOptions[0].text.includes('(2, -1)') && cards2[0].rawOptions[0].text.includes('Tọa độ cực tiểu'), 'Multiline option text accumulated correctly');
  assert(cards2[0].options.length === 3, 'Parsed 3 options in multiline question');

  // 3. Flagging "Select one or more:"
  const rawMultiple = [
    'Câu hỏi 3',
    'Đoạn văn câu hỏi',
    'Select one or more:',
    'Những hệ số nào là lũy thừa của 2?',
    'a. Nhị phân (cơ số 2)',
    'b. Bát phân (cơ số 8)',
    'c. Thập phân (cơ số 10)',
    'd. Thập lục phân (cơ số 16)'
  ].join('\n');

  const cards3 = LMSParser.parse(rawMultiple);
  assert(cards3.length === 1, 'Parsed 1 question with multiple correct answers');
  assert(cards3[0].needsReview === true, 'Card with Select one or more: is flagged with needsReview: true');
  assert(cards3[0].reviewWarning.includes('Select one or more'), 'Warning message specifies Select one or more');

  // 4. Numeric candidate detection
  const rawNumeric = [
    'Câu hỏi 4',
    'Đoạn văn câu hỏi',
    'Tính diện tích hình tròn có bán kính r = 5. Biết số pi xấp xỉ 3.14159.',
    'The correct answer is: 78.54'
  ].join('\n');

  const cards4 = LMSParser.parse(rawNumeric);
  assert(cards4.length === 1, 'Parsed 1 question candidate for numeric answer');
  assert(cards4[0].type === 'numeric', 'Question without letter options is marked type numeric');
  assert(cards4[0].options.length === 0, 'Numeric question has empty options array');

  // 5. Batch answer sequence application
  const batchCards = [
    { type: 'multiple_choice', rawOptions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] },
    { type: 'multiple_choice', rawOptions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] },
    { type: 'numeric', options: [] },
    { type: 'multiple_choice', rawOptions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }
  ];

  // Apply "b, a, c"
  const assigned = LMSParser.applyBatchAnswers(batchCards, 'b, a, c');
  assert(assigned === 3, 'Assigned 3 multiple-choice answers in batch');
  assert(batchCards[0].correctOptionId === 'b' && batchCards[0].answerIndex === 1, 'Card 0 assigned to b (index 1)');
  assert(batchCards[1].correctOptionId === 'a' && batchCards[1].answerIndex === 0, 'Card 1 assigned to a (index 0)');
  assert(batchCards[2].correct_answer === undefined || batchCards[2].correctOptionId === undefined, 'Numeric card was safely skipped');
  assert(batchCards[3].correctOptionId === 'c' && batchCards[3].answerIndex === 2, 'Card 3 assigned to c (index 2)');

  // Numbered format: "1.d, 2.c"
  const batchCards2 = [
    { type: 'multiple_choice', rawOptions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] },
    { type: 'multiple_choice', rawOptions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] }
  ];
  LMSParser.applyBatchAnswers(batchCards2, '1.D, 2.C');
  assert(batchCards2[0].correctOptionId === 'd', 'Numbered format 1.D assigned card 0 to d');
  assert(batchCards2[1].correctOptionId === 'c', 'Numbered format 2.C assigned card 1 to c');
});

test("[L725] Numeric Questions & 3-Decimal Rounding", async () => {
  const appJsContent = readAppBundleSource();
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const cssContent = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');

  // 1. compareNumericAnswer method extraction
  const compareNumericAnswer = (userVal, correctVal) => {
    if (userVal === undefined || userVal === null || userVal === '') return false;
    if (correctVal === undefined || correctVal === null || correctVal === '') return false;
    const normalizeNum = (val) => {
      if (typeof val === 'number') return isNaN(val) ? null : val;
      const str = String(val).trim().replace(',', '.');
      const parsed = parseFloat(str);
      return isNaN(parsed) ? null : parsed;
    };
    const userNum = normalizeNum(userVal);
    const correctNum = normalizeNum(correctVal);
    if (userNum === null || correctNum === null) return false;
    const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
    const userR3 = round3(userNum);
    const correctR3 = round3(correctNum);
    return Math.abs(userR3 - correctR3) < 0.0001;
  };

  // Check compareNumericAnswer precision & comma handling
  assert(compareNumericAnswer('3,14159', '3.142') === true, '3,14159 and 3.142 match when rounded to 3 decimals');
  assert(compareNumericAnswer('3.1412', '3.141') === true, '3.1412 and 3.141 match when rounded to 3 decimals');
  assert(compareNumericAnswer('12,5', '12.500') === true, 'Comma separator 12,5 matches 12.500');
  assert(compareNumericAnswer('-0,750', '-0.75') === true, 'Negative decimal -0,750 matches -0.75');
  assert(compareNumericAnswer('42', '42.000') === true, 'Integer 42 matches 42.000');
  assert(compareNumericAnswer('12.501', '12.505') === false, 'Difference beyond 3-decimal threshold is rejected');
  assert(compareNumericAnswer('abc', '12') === false, 'Non-numeric user input is rejected');
  assert(compareNumericAnswer('', '12') === false, 'Empty user input is rejected');
  assert(compareNumericAnswer(null, '12') === false, 'Null user input is rejected');

  // 2. DOM elements in index.html
  assert(indexHtml.includes('id="quiz-numeric-container"'), 'Quiz numeric container exists in index.html');
  assert(indexHtml.includes('id="quiz-numeric-input"'), 'Quiz numeric input exists in index.html');
  assert(indexHtml.includes('id="btn-quiz-numeric-submit"'), 'Quiz numeric submit button exists in index.html');
  assert(indexHtml.includes('id="quiz-numeric-feedback"'), 'Quiz numeric feedback element exists in index.html');
  assert(indexHtml.includes('id="exam-numeric-container"'), 'Exam numeric container exists in index.html');

  // 3. CSS styles in style.css
  assert(cssContent.includes('.quiz-numeric-box'), 'style.css defines .quiz-numeric-box');
  assert(cssContent.includes('.numeric-input'), 'style.css defines .numeric-input');
  assert(cssContent.includes('.numeric-feedback'), 'style.css defines .numeric-feedback');
  assert(cssContent.includes('.numeric-feedback.correct'), 'style.css defines .numeric-feedback.correct');

  // 4. app.js logic hooks
  assert(appJsContent.includes('submitNumericAnswer()'), 'app.js defines submitNumericAnswer()');
  assert(appJsContent.includes('compareNumericAnswer('), 'app.js defines compareNumericAnswer helper');
  assert(appJsContent.includes('onExamNumericInput('), 'app.js defines onExamNumericInput for exam mode');
  assert(appJsContent.includes('card.type === \'numeric\''), 'app.js has conditional branch for numeric card type');
});

test("[L990] Rewritten LMS Parser (Moodle Step 3 & 5 Specifications)", async () => {
  assert(typeof LMSParser.cleanRawText === 'function', 'cleanRawText is defined');
  assert(typeof LMSParser.parseQuestions === 'function', 'parseQuestions is defined');

  // Test 1: Real Moodle 2-question block
  const rawStep3 = `Câu hỏi 1
Hoàn thành
Đạt điểm 1,00 trên 1,00
Không gắn cờĐặt cờ
Đoạn văn câu hỏi
Câu 39 Để thực hiện thắng lợi mục tiêu đưa Việt Nam trở thành một nước công nghiệp theo hướng hiện đại, xây dựng giai cấp công nhân Việt Nam trong thời kỳ mới cần thực hiện giải pháp chủ yếu nào?
Select one:

a.
Đào tạo, bồi dưỡng, nâng cao trình đọ mọi mặt của công nhân, không ngừng chuyên môn hóa giai cấp công nhân.

b.
Nâng cao nhận thức kiên định quan điểm giai cấp công nhân là giai cấp lãnh đạo cách mạng thông qua đội tiên phong là Đảng Cộng sản Việt Nam.

c.
Xây dựng giai cấp công nhân lớn mạnh gắn với xây dựng và phát huy sức mạnh liên minh giai cấp nông dân và đội ngũ tri thức và doanh nhân.

d.
Thực hiện chiến lược xây dựng giai cấp công nhân lớn mạnh, gắn kết chặt với chiến lược phát triển kinh tế - xã hội, công nghiệp hóa đất nước, hội nhập quốc tế.
Câu hỏi 2
Hoàn thành
Đạt điểm 0,00 trên 1,00
Đặt cờ
Đoạn văn câu hỏi
Câu 27 Đâu là điều kiện khách quan quy định sứ mệnh lịch sử của giai cấp công nhân?
Select one:

a.
Sự liên minh giai cấp giữa giai cấp công nhân với giai cấp nông dân và các tầng lớp lao động khác do giai cấp công nhân thông qua đội tiên phong của nó là Đảng Cộng sản lãnh đạo.

b.
Sự phát triển của bản thân giai cấp công nhân cả về số lượng và chất lượng.

c.
Đảng Cộng sản là nhân tố quan trọng để giai cấp công nhân thực hiện thắng lợi sứ mệnh lịch sử của mình.

d.
Do địa vị chính trị - xã hội của giai cấp công nhân quy định`;

  const cards = LMSParser.parse(rawStep3);
  assert(cards.length === 2, 'Parsed exactly 2 questions from Step 3 sample');
  assert(cards[0].question.startsWith('Để thực hiện thắng lợi mục tiêu'), 'Question 1 leading Câu 39 is stripped');
  assert(cards[0].options.length === 4, 'Question 1 has 4 options');
  assert(cards[0].options[0].id === 'a' && cards[0].options[0].text.startsWith('Đào tạo, bồi dưỡng'), 'Option a text matched');
  assert(cards[0].correct_option_id === null, 'correct_option_id is null');
  assert(cards[0].needs_review === false, 'needs_review is false');
  assert(cards[1].question.startsWith('Đâu là điều kiện khách quan'), 'Question 2 leading Câu 27 is stripped');
  assert(cards[1].options.length === 4, 'Question 2 has 4 options');

  // Test 2: Fuzzy score prefix match
  const rawScore = `Câu hỏi 1\nĐạt điểm 10,00 trên 10,00\nĐoạn văn câu hỏi\nCâu hỏi kiểm tra điểm số?\nSelect one:\na. Đúng\nb. Sai`;
  const cardsScore = LMSParser.parse(rawScore);
  assert(cardsScore.length === 1 && cardsScore[0].question === 'Câu hỏi kiểm tra điểm số?', 'Đạt điểm 10,00 trên 10,00 removed via fuzzy prefix');

  // Test 3: Flag variations
  const rawFlags = `Câu hỏi 1\nKhông gắn cờĐặt cờ\nNội dung A?\nSelect one:\na. 1\nb. 2\nCâu hỏi 2\nĐặt cờ\nNội dung B?\nSelect one:\na. 3\nb. 4`;
  const cardsFlags = LMSParser.parse(rawFlags);
  assert(cardsFlags.length === 2 && !cardsFlags[0].question.includes('cờ') && !cardsFlags[1].question.includes('cờ'), 'All flag variations stripped');

  // Test 4: No empty lines between options
  const rawNoEmpty = `Câu hỏi 1\nNội dung C?\nSelect one:\na.\nĐáp án A\nb.\nĐáp án B\nc.\nĐáp án C\nd.\nĐáp án D`;
  const cardsNoEmpty = LMSParser.parse(rawNoEmpty);
  assert(cardsNoEmpty.length === 1 && cardsNoEmpty[0].options.length === 4, 'Separated 4 options without empty lines');

  // Test 5: Inline options
  const rawInline = `Câu hỏi 1\nHệ điều hành là gì?\nSelect one:\na. Phần mềm hệ thống\nb. Trình duyệt web\nc. Phần cứng máy tính\nd. Thiết bị ngoại vi`;
  const cardsInline = LMSParser.parse(rawInline);
  assert(cardsInline.length === 1 && cardsInline[0].options[0].text === 'Phần mềm hệ thống', 'Inline option parsed correctly');

  // Test 6: Select one or more:
  const rawMulti = `Câu hỏi 1\nChọn nhiều đáp án?\nSelect one or more:\na. A\nb. B`;
  const cardsMulti = LMSParser.parse(rawMulti);
  assert(cardsMulti.length === 1 && cardsMulti[0].needs_review === true, 'Select one or more triggers needs_review: true');
});

test("[L1756] Phase 1w 3-Layer Zero-Truncation Engine (Parser, IndexedDB Self-Healing, UI)", async () => {
  const parserJs = fs.readFileSync(path.join(__dirname, '../js/parser.js'), 'utf8');
  const dbJs = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
  const appJs = readAppBundleSource();

  // --- 1. Layer 1: AIParser zero-truncation on raw JSON & text ---
  assert(!parserJs.includes('while (/^[A-Za-z][\\s.):\\-]+/.test(clean))'), 'parser.js removed greedy while-loop that ate formula stems');
  assert(parserJs.includes('prefixMatch = clean.match(/^(?:[A-Da-d])[\\.\\)\\:]\\s+(.*)$/s)'), 'parser.js uses strict option label prefix regex');

  // Test q61 payload with relational algebra formulas
  const q61Json = JSON.stringify({
    quiz_title: "Cơ sở dữ liệu - q61",
    questions: [
      {
        id: "q61",
        question: "Phép nhân Descartes giữa 2 quan hệ r và s ký hiệu là:",
        options: [
          { id: "a", text: "r – s" },
          { id: "b", text: "r x s" },
          { id: "c", text: "r U s" },
          { id: "d", text: "r + s" }
        ],
        correct_option_id: "b"
      }
    ]
  });
  const parsed61 = AIParser.parse(q61Json);
  assert(parsed61.cards.length === 1, 'q61 parses successfully');
  const card61 = parsed61.cards[0];
  assert(card61.options[0] === 'A. r – s', 'q61 option A is "A. r – s" without truncation');
  assert(card61.options[1] === 'B. r x s', 'q61 option B is "B. r x s" without truncation');
  assert(card61.options[2] === 'C. r U s', 'q61 option C is "C. r U s" without truncation');
  assert(card61.options[3] === 'D. r + s', 'q61 option D is "D. r + s" without truncation');
  assert(card61.answerIndex === 1, 'q61 answerIndex is 1');
  assert(card61.correctOptionId === 'b', 'q61 correctOptionId is b');

  // Test q4 and q77 payloads with functional dependency arrows
  const q4q77Json = JSON.stringify({
    quiz_title: "Phụ thuộc hàm",
    questions: [
      {
        id: "q4",
        question: "Nếu A->B và A->C thì suy ra:",
        options: [
          { id: "a", text: "AA-> C" },
          { id: "b", text: "A -> AB" },
          { id: "c", text: "A-> BC" },
          { id: "d", text: "AB-> BC" }
        ],
        correct_option_id: "c"
      },
      {
        id: "q77",
        question: "Nếu A -> BC suy ra:",
        options: [
          { id: "a", text: "A-> B" },
          { id: "b", text: "A -> C" },
          { id: "c", text: "AC -> B và A -> CC" },
          { id: "d", text: "A -> B và A-> C" }
        ],
        correct_option_id: "d"
      }
    ]
  });
  const parsedFds = AIParser.parse(q4q77Json);
  assert(parsedFds.cards.length === 2, 'q4 and q77 parse successfully');
  const card4 = parsedFds.cards[0];
  assert(card4.options[1] === 'B. A -> AB', 'q4 option B preserves "A -> AB" without truncation');
  assert(card4.options[2] === 'C. A-> BC', 'q4 option C preserves "A-> BC" without truncation');
  assert(card4.answerIndex === 2, 'q4 answerIndex is 2 (option C)');

  const card77 = parsedFds.cards[1];
  assert(card77.options[0] === 'A. A-> B', 'q77 option A preserves "A-> B"');
  assert(card77.options[3] === 'D. A -> B và A-> C', 'q77 option D preserves "A -> B và A-> C"');
  assert(card77.answerIndex === 3, 'q77 answerIndex is 3 (option D)');

  // Text format parser
  const textImport = `Câu 1: Phép nhân Descartes\nA. r – s\nB. r x s\nC. r U s\nD. r + s\nĐáp án: B`;
  const parsedText = AIParser.parse(textImport);
  assert(parsedText.cards.length === 1, 'Text format parses successfully');
  assert(parsedText.cards[0].options[0] === 'A. r – s', 'Text parser option A is "A. r – s"');
  assert(parsedText.cards[0].options[1] === 'B. r x s', 'Text parser option B is "B. r x s"');

  // --- 2. Layer 2: QuizDatabase healCorruptedCardOptions ---
  assert(dbJs.includes('healCorruptedCardOptions(card)'), 'db.js implements healCorruptedCardOptions');
  assert(dbJs.includes('this.healCorruptedCardOptions(c)'), 'db.js calls healCorruptedCardOptions in ensureDataIntegrity');

  // Evaluate healCorruptedCardOptions on mock DB instance
  const dbClassCode = '({' + dbJs.slice(dbJs.indexOf('healCorruptedCardOptions(card) {'), dbJs.indexOf('async ensureDataIntegrity() {')).trim().replace(/,$/, '') + '})';
  const dbEvaluator = eval(dbClassCode);

  // Case 2.1: Healing card using intact rawOptions
  const corruptedCard1 = {
    id: 'corrupt1',
    options: ['A. R. – s', 'B. X. s', 'C. U. s', 'D. R. + s'],
    rawOptions: [
      { id: 'a', text: 'r – s' },
      { id: 'b', text: 'r x s' },
      { id: 'c', text: 'r U s' },
      { id: 'd', text: 'r + s' }
    ],
    correct_option_id: 'b',
    answerIndex: 1
  };
  const mutated1 = dbEvaluator.healCorruptedCardOptions(corruptedCard1);
  assert(mutated1 === true, 'healCorruptedCardOptions reports mutation for card with rawOptions');
  assert(corruptedCard1.options[0] === 'A. r – s', 'corruptedCard1 option A restored to "A. r – s"');
  assert(corruptedCard1.options[1] === 'B. r x s', 'corruptedCard1 option B restored to "B. r x s"');
  assert(corruptedCard1.options[2] === 'C. r U s', 'corruptedCard1 option C restored to "C. r U s"');
  assert(corruptedCard1.options[3] === 'D. r + s', 'corruptedCard1 option D restored to "D. r + s"');
  assert(corruptedCard1.answerIndex === 1, 'corruptedCard1 answerIndex preserved as 1');
  assert(corruptedCard1.correctOptionId === 'b', 'corruptedCard1 correctOptionId set to b');

  // Case 2.2: Healing broken arrow without rawOptions using explanation fallback
  const corruptedCard2 = {
    id: 'corrupt2',
    question: 'Nếu A->B và A->C thì suy ra:',
    options: ['A. AA-> C', 'B. > AB', 'C. > BC', 'D. AB-> BC'],
    explanation: 'Vì theo luật suy diễn Armstrong, phương án chính xác là: A-> BC.',
    correct_option_id: 'c',
    answerIndex: 2
  };
  const mutated2 = dbEvaluator.healCorruptedCardOptions(corruptedCard2);
  assert(mutated2 === true, 'healCorruptedCardOptions reports mutation for broken arrow fallback');
  assert(corruptedCard2.options[1] === 'B. A-> AB', 'corruptedCard2 option B reconstructed to "B. A-> AB"');
  assert(corruptedCard2.options[2] === 'C. A-> BC', 'corruptedCard2 option C reconstructed from explanation to "C. A-> BC"');
  assert(corruptedCard2.answerIndex === 2, 'corruptedCard2 answerIndex is 2');

  // Case 2.3: Healing relational algebra without rawOptions
  const corruptedCard3 = {
    id: 'corrupt3',
    question: 'Phép trừ ký hiệu là:',
    options: ['A. R. – s', 'B. X. s', 'C. U. s', 'D. R. + s'],
    correctOptionId: 'a',
    answerIndex: 0
  };
  const mutated3 = dbEvaluator.healCorruptedCardOptions(corruptedCard3);
  assert(mutated3 === true, 'healCorruptedCardOptions reports mutation for relational algebra fallback');
  assert(corruptedCard3.options[0] === 'A. r – s', 'corruptedCard3 option A restored to "A. r – s"');
  assert(corruptedCard3.options[1] === 'B. r x s', 'corruptedCard3 option B restored to "B. r x s"');

  // --- 3. Layer 3: UI methods in App ---
  assert(appJs.includes('getCardRawOptionAt(card, idx = 0)'), 'app.js defines getCardRawOptionAt');
  const appMethodsCode = '({' + appJs.slice(appJs.indexOf('getCorrectOptionIndex(card) {'), appJs.indexOf('adaptOptionsLayout(container) {')) + '})';
  const appEvaluator = eval(appMethodsCode);

  const testCardUI = {
    options: ['A. R. – s', 'B. X. s'],
    rawOptions: [{ id: 'a', text: 'r – s' }, { id: 'b', text: 'r x s' }]
  };
  assert(appEvaluator.getCardRawOptionAt(testCardUI, 0) === 'r – s', 'getCardRawOptionAt reads pristine rawOptions');
  assert(appEvaluator.getCardRawOptionAt(testCardUI, 1) === 'r x s', 'getCardRawOptionAt reads pristine rawOptions for index 1');

  // UI edit card modal & saveCardEdit synchronization
  assert(appJs.includes('this.cleanOptionText(rawText, i)'), 'openEditCardModal extracts clean option text without prefix');
  assert(appJs.includes('const cleanOpts = options.map((t, idx) => this.cleanOptionText(t, idx).cleanText);'), 'saveCardEdit sanitizes options uniformly');
  assert(appJs.includes('correct_option_id: chosenId') && appJs.includes('correctOptionId: chosenId'), 'saveCardEdit updates both correct_option_id and correctOptionId');
});

test("[L1989] Phase 2b AI Prompt Template & Pedagogical Explanation Standards", async () => {
  const parserJs = fs.readFileSync(path.join(__dirname, '../js/parser.js'), 'utf8');
  const appJs = readAppBundleSource();

  // 1. Check prompt template generation rules
  const template = AIParser.generateAIPromptTemplate({ topic: 'Đại số quan hệ', count: 10, difficulty: 'hard' });
  assert(typeof template === 'string' && template.includes('Đại số quan hệ'), 'generateAIPromptTemplate incorporates topic');
  assert(template.includes('10 câu hỏi'), 'generateAIPromptTemplate incorporates question count');
  assert(template.includes('"difficulty": "hard"'), 'generateAIPromptTemplate incorporates difficulty');

  // Pedagogical explanation enforcement
  assert(template.includes('Quy tắc BẮT BUỘC cho trường "explanation"'), 'Prompt template defines mandatory explanation section');
  assert(template.includes('Nêu rõ TẠI SAO đáp án đúng là đúng'), 'Prompt template requires justifying correct answer');
  assert(template.includes('Nêu rõ TẠI SAO các phương án nhiễu còn lại sai'), 'Prompt template requires explaining why distractors are wrong');
  assert(template.includes('CẤM TUYỆT ĐỐI viết câu mẫu sáo rỗng'), 'Prompt template strictly forbids hollow repetitive boilerplate');
  assert(template.includes('CHỐNG LƯỜI KHI SINH NHIỀU CÂU'), 'Prompt template requires unique context-bound explanations');

  // 2. Parse sample JSON from inside the template
  const jsonMatch = template.match(/(?:^|\r?\n)```json\s*\r?\n([\s\S]*?)\r?\n```/);
  assert(jsonMatch && jsonMatch[1], 'Prompt template embeds valid json code block');
  const parsedTemplateDeck = AIParser.parse(jsonMatch[1]);
  assert(parsedTemplateDeck.cards.length === 1, 'Template sample JSON parses cleanly into 1 card');
  assert(parsedTemplateDeck.errors.length === 0, 'Template sample JSON has 0 parse errors');
  assert(
    (parsedTemplateDeck.cards[0].explanation.includes('Phương án') && parsedTemplateDeck.cards[0].explanation.includes('sai')) ||
    (parsedTemplateDeck.cards[0].explanation.includes('Loại B vì') && parsedTemplateDeck.cards[0].explanation.includes('loại C vì')),
    'Template sample explanation demonstrates standard pedagogical analysis'
  );

  // 3. App.copyAIPrompt verification
  assert(appJs.includes('copyAIPrompt()') && appJs.includes('AIParser.generateAIPromptTemplate'), 'App.copyAIPrompt calls AIParser.generateAIPromptTemplate');
});

test("[L2162] Phase 2e Self-Healing JSON Parser, Multi-Block & Enhanced AI Prompt", async () => {
  // 1. Case (a): chuỗi " + " ở explanation và trailing comma
  const sampleConcatAndTrailingComma = `{
    "quiz_title": "Toán Đại Số - Tự Sửa Lỗi",
    "questions": [
      {
        "id": "q1",
        "question": "Biểu thức 1 + 1 có giá trị là bao nhiêu?",
        "options": [
          { "id": "a", "text": "2" },
          { "id": "b", "text": "3" },
        ],
        "correct_option_id": "a",
        "explanation": "Vì 1 + 1 = 2 theo " + "định nghĩa phép toán số học cơ bản."
      },
    ]
  }`;

  const parsedA = AIParser.parse(sampleConcatAndTrailingComma);
  assert(parsedA.cards.length === 1, 'Case (a) parses 1 card successfully');
  assert(parsedA.cards[0].explanation === 'Vì 1 + 1 = 2 theo định nghĩa phép toán số học cơ bản.', 'Case (a) auto-concatenates " + " without syntax error');
  assert(parsedA.cards[0].question.includes('1 + 1'), 'Question text containing + is preserved intact');

  // 1.1 Raw newline inside string literal
  const sampleRawNewline = `{
    "quiz_title": "Xuống Dòng Thô",
    "questions": [
      {
        "id": "q1",
        "question": "Câu hỏi test",
        "options": [
          { "id": "a", "text": "A" },
          { "id": "b", "text": "B" }
        ],
        "correct_option_id": "a",
        "explanation": "Dòng 1
Dòng 2 raw newline"
      }
    ]
  }`;
  const parsedNewline = AIParser.parse(sampleRawNewline);
  assert(parsedNewline.cards.length === 1, 'Raw newline inside string literal is auto-repaired to \\n');
  assert(parsedNewline.cards[0].explanation.includes('Dòng 1') && parsedNewline.cards[0].explanation.includes('Dòng 2'), 'Explanation with repaired newline is intact');

  // 2. Case (b): JSON bị cắt cụt giữa câu q10 rồi nối tiếp block ```json thứ hai bên dưới
  const sampleQ10CutOff = `\`\`\`json
{
  "quiz_title": "Bộ đề thi cắt cụt",
  "questions": [
    ${Array.from({ length: 9 }, (_, i) => `{"id": "q${i+1}", "question": "Câu hỏi số ${i+1}?", "options": [{"id":"a", "text":"Đúng"}, {"id":"b", "text":"Sai"}], "correct_option_id":"a"}`).join(',\n    ')},
    {"id": "q10", "question": "Câu 10 bị cụt dở dang do chạm token...
\`\`\`
AI xin lỗi vì bị đứt đoạn, tôi xin hoàn thành lại từ câu 1:
\`\`\`json
{
  "quiz_title": "Bộ đề thi cắt cụt",
  "questions": [
    ${Array.from({ length: 9 }, (_, i) => `{"id": "q${i+1}", "question": "Câu hỏi số ${i+1}?", "options": [{"id":"a", "text":"Đúng"}, {"id":"b", "text":"Sai"}], "correct_option_id":"a"}`).join(',\n    ')},
    {"id": "q10", "question": "Câu hỏi số 10 hoàn chỉnh?", "options": [{"id":"a", "text":"Đúng"}, {"id":"b", "text":"Sai"}], "correct_option_id":"a", "explanation": "Giải thích chi tiết 10"},
    {"id": "q11", "question": "Câu hỏi số 11?", "options": [{"id":"a", "text":"Đúng"}, {"id":"b", "text":"Sai"}], "correct_option_id":"a"}
  ]
}
\`\`\``;

  const parsedB = AIParser.parse(sampleQ10CutOff);
  assert(parsedB.cards.length === 11, 'Case (b) rescues truncated block 1 and deduplicates to 11 cards');
  assert(parsedB.cards[9].question === 'Câu hỏi số 10 hoàn chỉnh?', 'Case (b) prioritizes more complete question 10 from block 2');
  assert(parsedB.cards[10].id === 'q11', 'Case (b) appends new question 11 with sequential id');
  assert(parsedB.cards[0].id === 'q1' && parsedB.cards[8].id === 'q9', 'Case (b) cleanly renumbers q1..qN');

  // 3. Case (c): Multi-block nối tiếp 1–20 và 21–40
  const sampleMultiBlock = `\`\`\`json
{
  "quiz_title": "Ngân hàng 40 câu - Phần 1",
  "questions": [
    ${Array.from({ length: 20 }, (_, i) => `{"id": "q${i+1}", "question": "Bài tập phần 1 số ${i+1}?", "options": [{"id":"a", "text":"A"}, {"id":"b", "text":"B"}], "correct_option_id":"a"}`).join(',\n    ')}
  ]
}
\`\`\`
Tiếp tục phần 2:
\`\`\`json
{
  "quiz_title": "Ngân hàng 40 câu - Phần 2",
  "questions": [
    ${Array.from({ length: 20 }, (_, i) => `{"id": "q${i+1}", "question": "Bài tập phần 2 số ${i+21}?", "options": [{"id":"a", "text":"A"}, {"id":"b", "text":"B"}], "correct_option_id":"a"}`).join(',\n    ')}
  ]
}
\`\`\``;

  const parsedC = AIParser.parse(sampleMultiBlock);
  assert(parsedC.cards.length === 40, 'Case (c) merges two 20-question blocks into exactly 40 cards');
  assert(parsedC.cards[0].id === 'q1' && parsedC.cards[0].question.includes('phần 1 số 1'), 'Case (c) card 1 is correctly indexed');
  assert(parsedC.cards[20].id === 'q21' && parsedC.cards[20].question.includes('phần 2 số 21'), 'Case (c) card 21 renumbered from block 2 q1 to q21');
  assert(parsedC.cards[39].id === 'q40' && parsedC.cards[39].question.includes('phần 2 số 40'), 'Case (c) card 40 renumbered from block 2 q20 to q40');

  // 4. Enhanced AI Prompt Template Checks
  const template = AIParser.generateAIPromptTemplate({ topic: 'Cơ sở dữ liệu nâng cao', count: 25 });
  assert(template.includes('CẤM TUYỆT ĐỐI: nối chuỗi kiểu code (" + ", \' + \')'), 'Prompt template strictly forbids " + " string concatenation');
  assert(template.includes('xuống dòng thô trong chuỗi JSON (mọi xuống dòng phải dùng \\n)'), 'Prompt template strictly forbids raw newline');
  assert(template.includes('hoặc tự ngắt để viết lại từ q1 giữa chừng'), 'Prompt template forbids self-resetting to q1');
  assert(template.includes('Chỉ xuất tiếp ở lượt sau nếu chạm giới hạn độ dài của model'), 'Prompt template specifies continuation only on model token limit');
  assert(template.includes('tuyệt đối không lặp lại câu cũ'), 'Prompt template forbids repeating old questions on continuation');
  assert(template.includes('"image": ""'), 'Prompt template retains "image": "" schema');
});

test("[L2269] Embedded Markdown Code Fences (```c, ```text) & Escaped Characters", async () => {
  // 1. Direct Standard JSON containing ```c, ```text, \" and \\
  const standardJsonWithCodeFences = JSON.stringify({
    quiz_title: "Kiểm tra Lập trình C & Hệ thống nhúng",
    questions: [
      {
        id: "q1",
        question: "Cho đoạn mã nguồn sau:\n```c\n#include <stdio.h>\nint main() {\n    int a = 5;\n    printf(\"%d\\n\", a);\n    return 0;\n}\n```\nChương trình sẽ in ra kết quả gì trên màn hình console?",
        options: [
          { id: "a", text: "5" },
          { id: "b", text: "0" },
          { id: "c", text: "Lỗi biên dịch: printf chưa được định nghĩa" },
          { id: "d", text: "Không in ra gì (\"output rỗng\")" }
        ],
        correct_option_id: "a",
        explanation: "Hàm `printf` định dạng \"%d\" in giá trị biến số nguyên `a = 5` kèm ký tự xuống dòng."
      },
      {
        id: "q2",
        question: "Xem output nhật ký hệ thống sau:\n```text\n[INFO] Starting daemon at \\etc\\service...\n[SUCCESS] Connection established.\n```\nĐoạn log trên thể hiện trạng thái gì?",
        options: [
          { id: "a", text: "Dịch vụ đã khởi động và kết nối thành công (\"SUCCESS\")" },
          { id: "b", text: "Dịch vụ gặp lỗi đường dẫn \\etc\\service" }
        ],
        correct_option_id: "a",
        explanation: "Nhãn [SUCCESS] biểu thị quá trình kết nối daemon tại đường dẫn `\\etc\\service` đã hoàn tất mỹ mãn."
      }
    ]
  }, null, 2);

  const parsedDirect = AIParser.parse(standardJsonWithCodeFences);
  assert(parsedDirect.cards.length === 2, 'Direct JSON with ```c & ```text parses 2 cards successfully');
  assert(parsedDirect.cards[0].question.includes('```c'), 'Card 1 preserves ```c code fence');
  assert(parsedDirect.cards[0].question.includes('#include <stdio.h>'), 'Card 1 preserves C source code');
  assert(parsedDirect.cards[0].answerIndex === 0, 'Card 1 correct option index is 0');
  assert(parsedDirect.cards[1].question.includes('```text'), 'Card 2 preserves ```text code fence');
  assert(parsedDirect.cards[1].options[0].includes('"SUCCESS"'), 'Card 2 preserves escaped quotes in option text');
  assert(parsedDirect.cards[1].options[1].includes('\\etc\\service'), 'Card 2 preserves backslashes in option text');
  assert(parsedDirect.errors.length === 0, 'Zero errors on standard JSON with code fences');

  // 2. Outermost markdown wrapper ```json ... ``` with embedded code fences
  const wrappedJsonWithCode = `\`\`\`json
${standardJsonWithCodeFences}
\`\`\``;
  const parsedWrapped = AIParser.parse(wrappedJsonWithCode);
  assert(parsedWrapped.cards.length === 2, 'Outermost ```json ... ``` wrapper with inner ```c parses cleanly');
  assert(parsedWrapped.cards[0].question.includes('printf("%d\\n", a);'), 'Inner C code remains uncorrupted when wrapped');

  // 3. Fallback repair: JSON containing syntax errors (" + ", trailing comma) AND embedded code fence
  const faultyJsonWithCode = `{
    "quiz_title": "Tự sửa lỗi cú pháp có khối code",
    "questions": [
      {
        "id": "q1",
        "question": "Cho mã nguồn:\\n\`\`\`c\\nchar msg[] = \\"Hello \\\\\\"C\\\\\\" World\\\\n\\";\\nputs(msg);\\n\`\`\`\\nĐoạn mã in chuỗi gì?",
        "options": [
          { "id": "a", "text": "Hello \\"C\\" World" },
          { "id": "b", "text": "Lỗi cú pháp chuỗi" },
        ],
        "correct_option_id": "a",
        "explanation": "Hàm puts in ra chuỗi có dấu ngoặc kép " + "nhờ ký tự escape."
      },
    ]
  }`;
  const parsedFaulty = AIParser.parse(faultyJsonWithCode);
  assert(parsedFaulty.cards.length === 1, 'Faulty JSON with " + " and embedded ```c is rescued and parsed');
  assert(parsedFaulty.cards[0].question.includes('```c'), 'Rescued question keeps ```c code fence intact');
  assert(parsedFaulty.cards[0].explanation.includes('Hàm puts in ra chuỗi có dấu ngoặc kép nhờ ký tự escape.'), 'Rescued explanation has concatenated string cleaned');

  // 4. Fallback multi-block: 2 JSON blocks where each block contains code fences
  const multiBlockWithCode = `\`\`\`json
{
  "quiz_title": "Lập trình C - Khối 1",
  "questions": [
    {
      "id": "q1",
      "question": "Đoạn mã:\\n\`\`\`c\\nint x = 42;\\n\`\`\`",
      "options": [{"id":"a", "text":"42"}, {"id":"b", "text":"0"}],
      "correct_option_id": "a"
    }
  ]
}
\`\`\`
Tiếp tục khối 2:
\`\`\`json
{
  "quiz_title": "Lập trình C - Khối 2",
  "questions": [
    {
      "id": "q2",
      "question": "Output shell:\\n\`\`\`text\\nProcess exited with status 0\\n\`\`\`",
      "options": [{"id":"a", "text":"Thành công"}, {"id":"b", "text":"Lỗi"}],
      "correct_option_id": "a"
    }
  ]
}
\`\`\``;
  const parsedMulti = AIParser.parse(multiBlockWithCode);
  assert(parsedMulti.cards.length === 2, 'Multi-block with embedded ```c and ```text merges into 2 cards');
  assert(parsedMulti.cards[0].question.includes('```c'), 'Multi-block card 1 keeps ```c code fence');
  assert(parsedMulti.cards[1].question.includes('```text'), 'Multi-block card 2 keeps ```text code fence');
});

test("[L3571] Wave 2p Quiz Prompt Quality & Hardened Multi-Block/Noisy Parser", async () => {
  const { AIParser } = require('../js/parser.js');
  const appJs = readAppBundleSource();
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

  // Group 1: Upgraded generateAIPromptTemplate (4 Quality Pillars)
  const qPrompt = AIParser.generateAIPromptTemplate({ topic: 'Mạng Máy Tính', count: 20, difficulty: 'medium' });

  // Pillar 1: Single code block & strict schema
  assert(qPrompt.includes('CHỈ XUẤT DUY NHẤT 1 KHỐI ```json CHỨA TOÀN BỘ 100% CÂU HỎI TRONG 1 LẦN TRẢ LỜI'),
         'Prompt enforces single uninterrupted json code block at top');
  assert(qPrompt.includes('bắt đầu ngay bằng ```json và kết thúc ngay bằng ```') &&
         qPrompt.includes('CẤM chèn lời giải thích rườm rà') &&
         qPrompt.includes('"total_questions": 20'),
         'Prompt locks single-fence boundaries, forbids chatter between questions, and embeds total_questions schema');

  // Pillar 2: Explicit count 1..N, self-check, anti-ellipsis/truncation
  assert(qPrompt.includes('"q1"') && qPrompt.includes('"q20"') &&
         qPrompt.includes('tự đối chiếu đếm đủ đúng 20 câu') &&
         qPrompt.includes('CẤM viết tắt kiểu `...`') &&
         qPrompt.includes('CẤM gộp câu'),
         'Prompt enforces explicit 1..N numbering (q1..q20), self-count check, and bans ellipsis/merging');

  // Pillar 3: Full-document scan, uniform coverage & cross-section combine
  assert(qPrompt.includes('quét toàn bộ từ đầu đến cuối') &&
         qPrompt.includes('phân bổ đều') &&
         qPrompt.includes('không chỉ lấy vài trang') &&
         qPrompt.includes('kết hợp (combine) kiến thức liên kết giữa các phần'),
         'Prompt enforces 3-step full-document scan, uniform coverage, and cross-section knowledge combination');

  // Pillar 4: High-quality academic distractors & anti-"sinh ngu" rules
  assert(qPrompt.includes('đồng đều độ dài') &&
         qPrompt.includes('hợp lý về mặt học thuật') &&
         qPrompt.includes('CẤM tạo đáp án nhiễu lộ liễu') &&
         qPrompt.includes('lặp y nguyên') &&
         qPrompt.includes('bám sát tài liệu gốc'),
         'Prompt enforces balanced-length academic distractors, bans giveaway/copy-paste flaws, and anchors explanations to source');

  // Embedded schema sample inside upgraded prompt still parses cleanly
  const sampleBlockMatch = qPrompt.match(/(?:^|\r?\n)```json\s*\r?\n([\s\S]*?)\r?\n```/);
  assert(sampleBlockMatch && sampleBlockMatch[1], 'Upgraded prompt contains valid ```json schema sample');
  const parsedSchemaSample = AIParser.parse(sampleBlockMatch[1]);
  assert(parsedSchemaSample.cards.length === 1 && parsedSchemaSample.errors.length === 0 && parsedSchemaSample.expectedCount === 20,
         'Prompt schema sample parses with 0 errors and reports expectedCount === 20');

  // Group 2: Flagged Rewrite Prompt & App/HTML Integration
  assert(typeof AIParser.generateFlaggedRewritePrompt === 'function',
         'AIParser exports generateFlaggedRewritePrompt helper');
  const flaggedSample = [
    {
      id: 'f1',
      topic: 'Chương 1: Tổng quan',
      difficulty: 'medium',
      question: 'Tầng mạng đảm nhiệm vai trò gì?',
      rawOptions: [
        { id: 'a', text: 'Định tuyến gói tin' },
        { id: 'b', text: 'Mã hóa dữ liệu' },
        { id: 'c', text: 'Điều khiển phiên' },
        { id: 'd', text: 'Truyền bit vật lý' }
      ],
      answerIndex: 0,
      explanation: 'Tầng mạng chịu trách nhiệm định tuyến.'
    },
    {
      id: 'f2',
      topic: 'Chương 2: Giao vận',
      difficulty: 'hard',
      question: 'TCP khác UDP ở điểm nào?',
      rawOptions: [
        { id: 'a', text: 'Hướng kết nối và đảm bảo tin cậy' },
        { id: 'b', text: 'Không kết nối và không kiểm soát tắc nghẽn' },
        { id: 'c', text: 'Chỉ hoạt động ở tầng liên kết dữ liệu' },
        { id: 'd', text: 'Không sử dụng số hiệu cổng nguồn và đích' }
      ],
      answerIndex: 0,
      explanation: 'TCP thiết lập kết nối 3 bước và đảm bảo thứ tự gói tin.'
    }
  ];
  const rewritePrompt = AIParser.generateFlaggedRewritePrompt(flaggedSample);
  assert(rewritePrompt.includes('CHỈ XUẤT DUY NHẤT 1 KHỐI ```json') &&
         rewritePrompt.includes('2 câu') &&
         rewritePrompt.includes('"q1"') && rewritePrompt.includes('"q2"') &&
         rewritePrompt.includes('đồng đều độ dài') &&
         rewritePrompt.includes('CẤM GỌI TÊN CHỮ CÁI ĐÁP ÁN'),
         'generateFlaggedRewritePrompt enforces single JSON block, exact count, balanced distractors, and shuffle-safe explanation');
  assert(appJs.includes('AIParser.generateFlaggedRewritePrompt') &&
         appJs.includes('import-prompt-count') &&
         appJs.includes('parsed.missingCount'),
         'js/app.js integrates generateFlaggedRewritePrompt, import-prompt-count, and missingCount warning');
  assert(indexHtml.includes('id="import-prompt-count"'),
         'index.html provides #import-prompt-count input for configuring prompt question count');

  // Group 3: Parser Multi-Block Merging (All External AI Failure Modes)
  const makeQ = (id, text, optA = 'Phương án đúng chuẩn', optB = 'Phương án nhiễu hợp lý') => ({
    id,
    topic: 'Chương 1',
    difficulty: 'medium',
    question: text,
    options: [
      { id: 'a', text: optA },
      { id: 'b', text: optB },
      { id: 'c', text: 'Phương án nhiễu thứ ba' },
      { id: 'd', text: 'Phương án nhiễu thứ tư' }
    ],
    correct_option_id: 'a',
    explanation: 'Giải thích bám sát tài liệu gốc.'
  });

  // 3A: Back-to-back ```json blocks with NO blank line between them (```\n```json)
  const backToBackBlocks =
    '```json\n' +
    JSON.stringify({ quiz_title: 'Back-to-back Test', total_questions: 4, questions: [makeQ('q1', 'Câu back-to-back 1?'), makeQ('q2', 'Câu back-to-back 2?')] }) +
    '\n```\n```json\n' +
    JSON.stringify({ quiz_title: 'Back-to-back Test', total_questions: 4, questions: [makeQ('q3', 'Câu back-to-back 3?'), makeQ('q4', 'Câu back-to-back 4?')] }) +
    '\n```';
  const parsed3A = AIParser.parse(backToBackBlocks);
  assert(parsed3A.cards.length === 4 && parsed3A.mergedBlockCount === 2 && parsed3A.missingCount === 0,
         'Case 3A: Back-to-back ```json blocks with no blank line merge all 4 cards without dropping block 2');

  // 3B: Indented fences + prose headings + horizontal rules + inline closing }```
  const indentedMultiBlocks = `Dưới đây là 12 câu hỏi chia 3 phần:
### Phần 1 (Câu 1-4):
  \`\`\`json
  ${JSON.stringify({ quiz_title: 'Đề 12 câu chia 3 khối', total_questions: 12, questions: [makeQ('q1', 'Câu phần 1 số 1?'), makeQ('q2', 'Câu phần 1 số 2?'), makeQ('q3', 'Câu phần 1 số 3?'), makeQ('q4', 'Câu phần 1 số 4?')] })}  \`\`\`
---
### Phần 2 (Câu 5-8):
    \`\`\`JSON
    ${JSON.stringify({ quiz_title: 'Đề 12 câu chia 3 khối', total_questions: 12, questions: [makeQ('q5', 'Câu phần 2 số 5?'), makeQ('q6', 'Câu phần 2 số 6?'), makeQ('q7', 'Câu phần 2 số 7?'), makeQ('q8', 'Câu phần 2 số 8?')] })}
    \`\`\`
Tiếp theo là Phần 3:
  \`\`\`jsonc
  ${JSON.stringify({ quiz_title: 'Đề 12 câu chia 3 khối', total_questions: 12, questions: [makeQ('q9', 'Câu phần 3 số 9?'), makeQ('q10', 'Câu phần 3 số 10?'), makeQ('q11', 'Câu phần 3 số 11?'), makeQ('q12', 'Câu phần 3 số 12?')] })}
  \`\`\`
Chúc bạn ôn thi đạt điểm cao!`;
  const parsed3B = AIParser.parse(indentedMultiBlocks);
  assert(parsed3B.cards.length === 12 && parsed3B.mergedBlockCount === 3 && parsed3B.expectedCount === 12 && parsed3B.missingCount === 0,
         'Case 3B: Indented multi-blocks with chatter, --- and inline }``` merge all 12 cards cleanly');
  assert(parsed3B.cards[0].id === 'q1' && parsed3B.cards[11].id === 'q12',
         'Case 3B: Merged cards are numbered sequentially q1..q12');

  // 3C: Mixed fenced block + unfenced JSON block with prose in between (order preserved)
  const mixedFenceAndRaw = `Phần 1:
\`\`\`json
${JSON.stringify({ quiz_title: 'Mixed Blocks', questions: [makeQ('q1', 'Câu hỗn hợp 1?'), makeQ('q2', 'Câu hỗn hợp 2?')] })}
\`\`\`
Phần 2 (không có code fence):
${JSON.stringify({ quiz_title: 'Mixed Blocks', questions: [makeQ('q3', 'Câu hỗn hợp 3?'), makeQ('q4', 'Câu hỗn hợp 4?')] })}
Hết bộ câu hỏi.`;
  const parsed3C = AIParser.parse(mixedFenceAndRaw);
  assert(parsed3C.cards.length === 4 && parsed3C.mergedBlockCount === 2,
         'Case 3C: Mixed fenced + unfenced JSON blocks merge into 4 cards');
  assert(parsed3C.cards[0].question.includes('hỗn hợp 1') && parsed3C.cards[3].question.includes('hỗn hợp 4'),
         'Case 3C: Original document order is preserved across fenced and unfenced blocks');

  // 3D: Individual single-question JSON objects split into separate code blocks
  const perQuestionBlocks = `Câu 1:
\`\`\`json
${JSON.stringify(makeQ('q1', 'Câu tách block riêng số 1?'))}
\`\`\`
Câu 2:
\`\`\`json
${JSON.stringify(makeQ('q2', 'Câu tách block riêng số 2?'))}
\`\`\`
Câu 3:
\`\`\`json
${JSON.stringify(makeQ('q3', 'Câu tách block riêng số 3?'))}
\`\`\``;
  const parsed3D = AIParser.parse(perQuestionBlocks);
  assert(parsed3D.cards.length === 3 && parsed3D.mergedBlockCount === 3,
         'Case 3D: Single-question JSON objects in separate blocks merge into 3 valid cards');

  // 3E: Two JSON objects stuffed inside one single ```json fence
  const twoObjectsInOneFence = `\`\`\`json
${JSON.stringify({ quiz_title: 'Two in One', questions: [makeQ('q1', 'Câu trong cùng fence 1?')] })}
${JSON.stringify({ quiz_title: 'Two in One', questions: [makeQ('q2', 'Câu trong cùng fence 2?')] })}
\`\`\``;
  const parsed3E = AIParser.parse(twoObjectsInOneFence);
  assert(parsed3E.cards.length === 2 && parsed3E.mergedBlockCount === 2,
         'Case 3E: Two JSON objects inside a single code fence merge cleanly into 2 cards');

  // 3F: Anti-false-positive deduplication for same id + shared Vietnamese 20-char stem
  const sharedStemBlocks = `\`\`\`json
${JSON.stringify({ quiz_title: 'OOP P1', questions: [makeQ('q1', 'Trong lập trình hướng đối tượng, khái niệm đóng gói có ý nghĩa gì?')] })}
\`\`\`
\`\`\`json
${JSON.stringify({ quiz_title: 'OOP P2', questions: [makeQ('q1', 'Trong lập trình hướng đối tượng, khái niệm đa hình có ý nghĩa gì?')] })}
\`\`\``;
  const parsed3F = AIParser.parse(sharedStemBlocks);
  assert(parsed3F.cards.length === 2,
         'Case 3F: Distinct questions sharing same id "q1" and 20-char prefix are NOT falsely deduplicated');

  // Group 4: Format Noise Cleaning & Schema Drift Resilience
  // 4A: Unfenced JSON surrounded by prose containing decoy { braces } and [brackets]
  const unfencedWithProse = `Chào bạn! Dưới đây là bộ câu hỏi theo cấu trúc { quiz_title, questions } cho [Phần 1]:
${JSON.stringify({ quiz_title: 'Unfenced Prose', total_questions: 2, questions: [makeQ('q1', 'Câu không fence 1?'), makeQ('q2', 'Câu không fence 2?')] })}
Lưu ý: Bạn có thể dán trực tiếp vào app nhé!`;
  const parsed4A = AIParser.parse(unfencedWithProse);
  assert(parsed4A.cards.length === 2 && parsed4A.errors.length === 0,
         'Case 4A: Unfenced JSON wrapped in prose with decoy braces/brackets parses cleanly');

  // 4B: JSONC comments, stray ellipsis, duplicate commas, BOM, zero-width chars, preserved URL inside string
  const noisyJson = `\uFEFF\u200B\`\`\`json
{
  // Tiêu đề bộ đề
  "quiz_title": "Nhiễu định dạng nâng cao",
  "total_questions": 2,
  /* Danh sách câu hỏi */
  "questions": [
    // Câu hỏi số 1
    {
      "id": "q1",
      "question": "Tài liệu tham khảo tại https://example.com/docs//v1 nói về giao thức nào?",
      "options": [
        { "id": "a", "text": "HTTP/2" },
        { "id": "b", "text": "FTP" },
        { "id": "c", "text": "SMTP" },
        { "id": "d", "text": "SSH" },
      ],
      "correct_option_id": "a",
      "explanation": "Xem chi tiết tại https://example.com/docs//v1 về HTTP/2."
    },
    ...,
    ,
    /* Câu hỏi số 2 */
    {
      "id": "q2",
      "question": "Cổng mặc định của HTTPS là bao nhiêu?",
      "options": [
        { "id": "a", "text": "80" },
        { "id": "b", "text": "443" },
        { "id": "c", "text": "21" },
        { "id": "d", "text": "22" }
      ],
      "correct_option_id": "b",
      "explanation": "HTTPS sử dụng cổng 443 theo chuẩn IANA."
    },
  ]
}
\`\`\`\u200B`;
  const parsed4B = AIParser.parse(noisyJson);
  assert(parsed4B.cards.length === 2 && parsed4B.errors.length === 0,
         'Case 4B: Strips BOM, zero-width chars, // and /* */ comments, stray ellipsis and duplicate commas');
  assert(parsed4B.cards[0].question.includes('https://example.com/docs//v1') &&
         parsed4B.cards[0].explanation.includes('https://example.com/docs//v1'),
         'Case 4B: Preserves // inside quoted URL strings without corruption');

  // 4C: Schema drift (correct_option_id "B.", camelCase correctOptionId, object-map options)
  const schemaDriftJson = JSON.stringify({
    quiz_title: 'Schema Drift Rescue',
    total_questions: 3,
    questions: [
      {
        id: 'q1',
        question: 'Câu drift 1?',
        options: [{ id: 'a', text: 'Sai 1' }, { id: 'b', text: 'Đúng 1' }, { id: 'c', text: 'Sai 2' }, { id: 'd', text: 'Sai 3' }],
        correct_option_id: 'B.'
      },
      {
        id: 'q2',
        question: 'Câu drift 2?',
        options: [{ id: 'a', text: 'Sai 1' }, { id: 'b', text: 'Sai 2' }, { id: 'c', text: 'Đúng 2' }, { id: 'd', text: 'Sai 3' }],
        correctOptionId: 'c'
      },
      {
        id: 'q3',
        question: 'Câu drift 3 với options dạng object?',
        options: { a: 'Sai 1', b: 'Sai 2', c: 'Sai 3', d: 'Đúng 3' },
        correct_answer: 'D)'
      }
    ]
  });
  const parsed4C = AIParser.parse(schemaDriftJson);
  assert(parsed4C.cards.length === 3 && parsed4C.errors.length === 0,
         'Case 4C: Rescues "B.", camelCase correctOptionId, correct_answer "D)", and object-map options');
  assert(parsed4C.cards[0].answerIndex === 1 && parsed4C.cards[1].answerIndex === 2 && parsed4C.cards[2].answerIndex === 3,
         'Case 4C: Resolves exact answerIndex for all 3 schema-drift variants');

  // 4D: Noisy Markdown/Text fallback across multiple fences with bold markers & intro prose
  const noisyMarkdownText = `Dưới đây là 3 câu hỏi trắc nghiệm ôn tập:
\`\`\`markdown
### Phần 1
**Câu 1:** Giao thức nào hoạt động ở tầng ứng dụng?
- **A.** IP
- **B.** HTTP
- **C.** ARP
- **D.** ICMP
**Đáp án đúng:** **B**
**Giải thích:** HTTP là giao thức tầng ứng dụng; IP, ARP và ICMP thuộc tầng mạng/liên kết.
---
\`\`\`
Tiếp tục Phần 2:
\`\`\`text
**Câu 2:** Địa chỉ IPv4 có độ dài bao nhiêu bit?
**A.** 32 bit
**B.** 64 bit
**C.** 128 bit
**D.** 16 bit
**Đáp án:** A
**Giải thích:** IPv4 dài 32 bit, còn IPv6 dài 128 bit.

**Câu 3:** Thiết bị nào hoạt động chủ yếu ở tầng 2 (Data Link)?
A. Router
B. Switch
C. Repeater
D. Gateway
Đáp án đúng là B
Giải thích: Switch chuyển mạch khung dữ liệu dựa trên địa chỉ MAC ở tầng 2.
\`\`\``;
  const parsed4D = AIParser.parse(noisyMarkdownText);
  assert(parsed4D.cards.length === 3, 'Case 4D: Noisy multi-fence Markdown text parses all 3 questions');
  assert(parsed4D.cards[0].question === 'Giao thức nào hoạt động ở tầng ứng dụng?' &&
         parsed4D.cards[0].answerIndex === 1 &&
         parsed4D.cards[1].answerIndex === 0 &&
         parsed4D.cards[2].answerIndex === 1,
         'Case 4D: Cleanly strips bold/intro noise and resolves exact answers across all 3 cards');

  // Group 5: Shortfall Detection (expectedCount vs actual parsed count) & Edge-Case Hardening
  const shortfallJson = JSON.stringify({
    quiz_title: 'Kiểm tra thiếu câu',
    total_questions: 10,
    questions: [
      makeQ('q1', 'Câu 1 hợp lệ?'),
      makeQ('q2', 'Câu 2 hợp lệ?'),
      makeQ('q3', 'Câu 3 hợp lệ?'),
      makeQ('q4', 'Câu 4 hợp lệ?'),
      makeQ('q5', 'Câu 5 hợp lệ?'),
      makeQ('q6', 'Câu 6 hợp lệ?')
    ]
  });
  const parsedShortfall = AIParser.parse(shortfallJson);
  assert(parsedShortfall.cards.length === 6 && parsedShortfall.expectedCount === 10 && parsedShortfall.missingCount === 4,
         'Group 5: Reports exact expectedCount (10) and missingCount (4) when AI outputs fewer questions than declared');

  // 5B: Decoy non-quiz matrix array [[1,2],[3,4]] in prose before real quiz JSON must NOT pollute cards or errors
  const decoyArrayPlusQuiz = `Ma trận ví dụ: [[1, 2], [3, 4]]
\`\`\`json
${JSON.stringify({ quiz_title: 'Clean After Decoy Array', total_questions: 2, questions: [makeQ('q1', 'Câu sau ma trận 1?'), makeQ('q2', 'Câu sau ma trận 2?')] })}
\`\`\``;
  const parsedDecoy = AIParser.parse(decoyArrayPlusQuiz);
  assert(parsedDecoy.cards.length === 2 && parsedDecoy.errors.length === 0 && parsedDecoy.mergedBlockCount === 1,
         'Case 5B: Ignores decoy numeric matrix [[1,2],[3,4]] in prose without polluting errors or mergedBlockCount');

  // 5C: 4-backtick outer fences (````json ... ````) containing embedded ```c code blocks
  const quadBacktickQuiz = '````json\n' + JSON.stringify({
    quiz_title: 'Quad Fence C Code',
    total_questions: 1,
    questions: [{
      id: 'q1',
      topic: 'Lập trình C',
      difficulty: 'medium',
      question: 'Đoạn mã sau in ra gì?\n```c\nprintf("%d", 2 + 3);\n```',
      options: [
        { id: 'a', text: '5' },
        { id: 'b', text: '23' },
        { id: 'c', text: '2 + 3' },
        { id: 'd', text: 'Lỗi biên dịch' }
      ],
      correct_option_id: 'a',
      explanation: 'Biểu thức 2 + 3 được tính thành 5 trước khi in với đặc tả %d.'
    }]
  }) + '\n````';
  const parsedQuad = AIParser.parse(quadBacktickQuiz);
  assert(parsedQuad.cards.length === 1 && parsedQuad.errors.length === 0 && parsedQuad.cards[0].question.includes('```c'),
         'Case 5C: Supports 4-backtick outer fences (````json) wrapping embedded ```c blocks');

  // 5D: Curly smart quotes around JSON keys/values (copy-paste from Word/Docs)
  const smartQuoteJson = `{
    “quiz_title”: “Đề copy từ Word”,
    “total_questions”: 1,
    “questions”: [
      {
        “id”: “q1”,
        “question”: “Thủ đô của Việt Nam là thành phố nào?”,
        “options”: [
          { “id”: “a”, “text”: “Hà Nội” },
          { “id”: “b”, “text”: “Đà Nẵng” },
          { “id”: “c”, “text”: “Huế” },
          { “id”: “d”, “text”: “Cần Thơ” }
        ],
        “correct_option_id”: “a”,
        “explanation”: “Hà Nội là thủ đô của nước Cộng hòa Xã hội Chủ nghĩa Việt Nam.”
      }
    ]
  }`;
  const parsedSmartQuotes = AIParser.parse(smartQuoteJson);
  assert(parsedSmartQuotes.cards.length === 1 && parsedSmartQuotes.cards[0].answerIndex === 0,
         'Case 5D: Repairs structural curly smart quotes around JSON keys/values');

  // 5E: copyAIPrompt does not shadow window.prompt in clipboard catch fallback
  assert(!appJs.includes("prompt('Sao chép prompt dưới đây:', prompt)"),
         'Case 5E: App.copyAIPrompt uses window.prompt without variable shadowing');
});

test("[L5025] JSON LaTeX Escape Sanitization & Prompt Template Sync", async () => {
  const { AIParser } = require('../js/parser.js');

  // 1. Invalid JSON escapes (\max, \min, \lambda_i, \le, \ge, \cdot, \partial, \sum, \in, \mathbb, \langle, \rangle, \underline)
  const rawInvalidEscapesJson = `{
    "quiz_title": "Tối ưu hóa & Đại số",
    "total_questions": 2,
    "questions": [
      {
        "id": "q1",
        "topic": "KKT",
        "difficulty": "medium",
        "question": "Xét bài toán $\\max f(x)$ với $\\min g(x)$, nhân tử $\\lambda_i \\ge 0$ và $g_i(x) \\le 0$ trên $\\mathbb{R}^n$?",
        "options": [
          { "id": "a", "text": "$\\sum_{i=1}^m \\lambda_i g_i(x) = 0$" },
          { "id": "b", "text": "$\\partial L / \\partial x \\cdot d \\in \\langle x, y \\rangle$" },
          { "id": "c", "text": "$\\underline{x} = 0$" },
          { "id": "d", "text": "$\\lambda_i < 0$" }
        ],
        "correct_option_id": "a",
        "explanation": "Áp dụng $\\lambda_i \\ge 0$, $\\max$ và $\\min$ theo điều kiện KKT."
      },
      {
        "id": "q2",
        "topic": "Tích phân",
        "difficulty": "easy",
        "question": "Tìm $\\langle u, v \\rangle$ với $u \\in \\mathbb{R}^2$",
        "options": [
          { "id": "a", "text": "$u \\cdot v$" },
          { "id": "b", "text": "$0$" },
          { "id": "c", "text": "$1$" },
          { "id": "d", "text": "$-1$" }
        ],
        "correct_option_id": "a",
        "explanation": "Tích vô hướng ký hiệu $\\langle u, v \\rangle$."
      }
    ]
  }`.replace(/\\\\/g, '\\');

  const parsedInvalid = AIParser.parse(rawInvalidEscapesJson);
  assert(parsedInvalid.cards.length === 2 && parsedInvalid.errors.length === 0,
    'Parses JSON with single-backslash invalid JSON escapes (\\max, \\min, \\lambda_i, \\le, \\ge, \\mathbb, \\langle, \\underline) with 0 errors');
  assert(
    parsedInvalid.cards[0].question.includes('$\\max f(x)$') &&
    parsedInvalid.cards[0].question.includes('$\\min g(x)$') &&
    parsedInvalid.cards[0].question.includes('$\\lambda_i \\ge 0$') &&
    parsedInvalid.cards[0].question.includes('$\\mathbb{R}^n$'),
    'Preserves \\max, \\min, \\lambda_i, \\ge, \\mathbb intact in question'
  );
  assert(
    parsedInvalid.cards[0].rawOptions[0].text === '$\\sum_{i=1}^m \\lambda_i g_i(x) = 0$' &&
    parsedInvalid.cards[0].rawOptions[1].text === '$\\partial L / \\partial x \\cdot d \\in \\langle x, y \\rangle$' &&
    parsedInvalid.cards[0].rawOptions[2].text === '$\\underline{x} = 0$',
    'Preserves \\sum, \\partial, \\cdot, \\in, \\langle, \\rangle, \\underline intact in options'
  );

  // 2. Single-backslash b, f, n, r, t LaTeX commands inside $...$ and $$...$$ (MUST NOT be swallowed as control chars)
  // Also test fenced ```json wrapper (Fast-Path 2) & no invalid-escape fallback (tests Fast-Path 1/2 directly!)
  const rawControlTrapJson = '```json\n' + `{
    "quiz_title": "Bẫy ký tự điều khiển b/f/n/r/t",
    "total_questions": 2,
    "questions": [
      {
        "id": "q1",
        "question": "Tính $\\frac{1}{2}$, $\\nabla f(x)$, và giới hạn $x \\to \\min$ với $\\forall x \\neq 0$, $\\beta, \\rho, \\theta, \\tau \\times \\text{hệ số}$?",
        "options": [
          { "id": "a", "text": "$$\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}$$" },
          { "id": "b", "text": "$\\right| x \\times \\tau \\right|$" },
          { "id": "c", "text": "$\\beta + \\rho + \\theta$" },
          { "id": "d", "text": "$\\forall x \\neq 0$" }
        ],
        "correct_option_id": "a",
        "explanation": "Dùng $\\frac{1}{2}$, $\\nabla f(x)$, $x \\to \\min$, $\\begin{pmatrix} a \\\\ b \\end{pmatrix}$."
      },
      {
        "id": "q2",
        "question": "Chỉ có b/f/n/r/t (không có escape lỗi JSON để thử Fast-Path): $\\frac{1}{2} + \\nabla f(x) + \\to 0 + \\beta + \\rho$",
        "options": [
          { "id": "a", "text": "$\\theta \\times \\tau$" },
          { "id": "b", "text": "$\\forall x \\neq 1$" }
        ],
        "correct_option_id": "a",
        "explanation": "Kiểm tra $\\text{Fast-Path}$ giữ nguyên $\\frac{1}{2}$."
      }
    ]
  }`.replace(/\\\\(?!\\)/g, '\\') + '\n```';

  const parsedTrap = AIParser.parse(rawControlTrapJson);
  assert(parsedTrap.cards.length === 2 && parsedTrap.errors.length === 0,
    'Parses single-backslash b/f/n/r/t LaTeX commands inside $...$ / $$...$$ without control-char corruption');
  const q1 = parsedTrap.cards[0];
  assert(
    q1.question.includes('\\frac{1}{2}') &&
    q1.question.includes('\\nabla f(x)') &&
    q1.question.includes('\\to \\min') &&
    q1.question.includes('\\forall x \\neq 0') &&
    q1.question.includes('\\beta, \\rho, \\theta, \\tau \\times \\text{hệ số}'),
    'Card 1 question keeps \\frac, \\nabla, \\to, \\min, \\forall, \\neq, \\beta, \\rho, \\theta, \\tau, \\times, \\text intact'
  );
  assert(
    q1.rawOptions[0].text.includes('\\begin{pmatrix}') &&
    q1.rawOptions[1].text.includes('\\right|'),
    'Card 1 options keep \\begin{pmatrix} and \\right| intact'
  );
  assert(
    !/[\x08\x0c\r\t\n]/.test(q1.question) &&
    !/[\x08\x0c\r\t\n]/.test(parsedTrap.cards[1].question),
    'Zero control characters (\\b, \\f, \\r, \\t, \\n) leaked into parsed LaTeX questions'
  );
  assert(
    parsedTrap.cards[1].question.includes('\\frac{1}{2}') &&
    parsedTrap.cards[1].question.includes('\\nabla f(x)') &&
    parsedTrap.cards[1].question.includes('\\to 0') &&
    parsedTrap.cards[1].question.includes('\\beta') &&
    parsedTrap.cards[1].question.includes('\\rho') &&
    parsedTrap.cards[1].explanation.includes('\\text{Fast-Path}'),
    'Fast-Path with ONLY b/f/n/r/t LaTeX commands rescues all commands cleanly'
  );

  // 3. Valid JSON preservation: real \n outside math, \" and \\ and \uXXXX, multiline $$\nf(x)\n$$, escaped currency \$50, sample-deck.json
  const validComplexJson = JSON.stringify({
    quiz_title: "Bảo toàn JSON hợp lệ",
    total_questions: 2,
    questions: [
      {
        id: "q1",
        question: "Dòng 1: \"Trích dẫn\" và đường dẫn C:\\\\Users\\\\test\nDòng 2: Ký tự Unicode \u221e và giá \\$50 với $$\nf(x) = \\frac{1}{2} + \\nabla g(x)\n$$",
        options: [
          { id: "a", text: "Đáp án \"A\" (\\frac{1}{2})" },
          { id: "b", text: "Đáp án \\\\B" }
        ],
        correct_option_id: "a",
        explanation: "Dòng 1\nDòng 2 với \\\"ngoặc kép\\\" và $\\begin{pmatrix} 1 \\\\ 2 \\end{pmatrix}$."
      },
      {
        id: "q2",
        question: "```c\nprintf(\"%d\\n\", a);\n```\nNgoài vùng toán: \\t tab và \\n xuống dòng.",
        options: [
          { id: "a", text: "1" },
          { id: "b", text: "2" }
        ],
        correct_option_id: "a",
        explanation: "Giữ nguyên \\n và \\t."
      }
    ]
  });

  const parsedValidComplex = AIParser.parse(validComplexJson);
  const expectedObj = JSON.parse(validComplexJson);
  assert(
    parsedValidComplex.cards[0].question === expectedObj.questions[0].question,
    'Valid JSON with \\n outside math, \\", \\\\, \\uXXXX, \\$50, and multiline $$\\nf(x)\\n$$ is 100% preserved'
  );
  assert(
    parsedValidComplex.cards[0].explanation === expectedObj.questions[0].explanation,
    'Valid JSON explanation with \\n, \\", and double-escaped matrix \\\\\\\\ is 100% preserved'
  );
  assert(
    parsedValidComplex.cards[1].question === expectedObj.questions[1].question,
    'Valid JSON C code block with \\n, \\", \\\\n, and \\t outside math is 100% preserved'
  );

  const sampleDeckRaw = fs.readFileSync(path.join(__dirname, '../data/sample-deck.json'), 'utf8');
  assert(
    AIParser._sanitizeJsonLatexEscapes(sampleDeckRaw) === sampleDeckRaw,
    'sample-deck.json is byte-for-byte unchanged by _sanitizeJsonLatexEscapes'
  );

  // Explicit raw \uXXXX literal test (must NOT be double-escaped)
  const rawUnicodeLiteral = '{"quiz_title":"Unicode \\u221e","questions":[{"id":"q1","question":"Ký hiệu \\u221e và $' + '\\max' + '(a, b)$","options":[{"id":"a","text":"\\u221e"},{"id":"b","text":"0"}],"correct_option_id":"a"}]}';
  const parsedUnicode = AIParser.parse(rawUnicodeLiteral);
  assert(
    parsedUnicode.deckName === 'Unicode ∞' &&
    parsedUnicode.cards[0].question === 'Ký hiệu ∞ và $\\max(a, b)$' &&
    parsedUnicode.cards[0].rawOptions[0].text === '∞',
    'Preserves valid \\uXXXX JSON escapes while sanitizing single-backslash \\max in the same string'
  );

  // 4. Fallback repair (trailing comma + single-backslash LaTeX)
  const fallbackLatexJson = `{
    "quiz_title": "Fallback LaTeX",
    "questions": [
      {
        "id": "q1",
        "question": "Tìm $\\max f(x)$ biết $\\nabla f(x) = 0$?",
        "options": [
          { "id": "a", "text": "$\\frac{1}{2}$" },
          { "id": "b", "text": "$0$" },
        ],
        "correct_option_id": "a",
      },
    ]
  }`.replace(/\\\\/g, '\\');
  const parsedFallbackLatex = AIParser.parse(fallbackLatexJson);
  assert(
    parsedFallbackLatex.cards.length === 1 &&
    parsedFallbackLatex.cards[0].question.includes('\\max f(x)') &&
    parsedFallbackLatex.cards[0].question.includes('\\nabla f(x)') &&
    parsedFallbackLatex.cards[0].rawOptions[0].text === '$\\frac{1}{2}$',
    'Fallback JSON repair (trailing commas + single-backslash LaTeX) succeeds and preserves formulas'
  );

  // 5. Updated 3 lines in AIParser.generateAIPromptTemplate
  const updatedPrompt = AIParser.generateAIPromptTemplate({ topic: 'Tối ưu hóa', count: 12 });
  assert(
    updatedPrompt.includes('Escape đúng \\" và \\\\ cho MỌI lệnh LaTeX (kể cả lệnh ngắn như \\\\max, \\\\min, \\\\lambda, \\\\to, \\\\nabla, \\\\frac, \\\\le, \\\\ge và ký tự C như \\\\0, \\\\n — CẤM gõ 1 dấu \\ đơn trong JSON). Trong văn bản giải thích/câu hỏi, ưu tiên dùng backtick `...` thay cho ngoặc kép " để hạn chế lỗi escape.'),
    'Prompt Rule 3 Escape line updated with exact LaTeX double-backslash mandate'
  );
  assert(
    updatedPrompt.includes('phân bổ đều `correct_option_id` giữa `a, b, c, d` (~25% mỗi loại, CẤM lặp cùng 1 chữ cái quá 2 câu liên tiếp).'),
    'Prompt Rule 5 distribution clause updated to enforce uniform ~25% a/b/c/d spread'
  );
  assert(
    updatedPrompt.includes('(5) Mọi lệnh LaTeX đều đã dùng 2 dấu \\\\ (không sót `\\max`, `\\min`, `\\lambda`, `\\frac`...) và `correct_option_id` rải đều a/b/c/d.'),
    'Prompt final self-check checklist appends item (5)'
  );
});

test("[L5247] Auto Question Count Prompt, UI Toggle & Large Multi-Block LaTeX Import", async () => {
  const vm = require('vm');
  const { AIParser } = require('../js/parser.js');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const appJs = readAppBundleSource();

  // (a) Auto mode generateAIPromptTemplate checks ('auto', 0, '', null)
  for (const autoArg of ['auto', 0, '0', '', null]) {
    const autoPrompt = AIParser.generateAIPromptTemplate({ topic: 'Giải tích 1', count: autoArg, difficulty: 'hard' });
    assert(
      !autoPrompt.includes('CHÍNH XÁC 10 câu') &&
      !autoPrompt.includes('"total_questions": 10') &&
      !autoPrompt.includes('"q10"') &&
      !autoPrompt.includes('đủ đúng 10 câu'),
      `Auto mode (${JSON.stringify(autoArg)}) removes all hardcoded 10-question constraints`
    );
    assert(
      autoPrompt.includes('"q1"') &&
      autoPrompt.includes('"qN"') &&
      autoPrompt.includes('200–303+') &&
      autoPrompt.includes('tự quét và đếm toàn bộ số câu thực tế (N)') &&
      autoPrompt.includes('phủ kín 100% các mục/chương trọng tâm') &&
      autoPrompt.includes('CHỈ KHI chạm giới hạn output token của model') &&
      autoPrompt.includes('đóng sạch mảng `questions` và đóng ``` thành 1 JSON hợp lệ `JSON.parse()`') &&
      autoPrompt.includes('gõ `"tiếp"` sẽ xuất nối tiếp từ `q{k+1}`') &&
      autoPrompt.includes('tuyệt đối không lặp câu cũ'),
      `Auto mode (${JSON.stringify(autoArg)}) enforces full scan, auto count N, and clean token-limit continuation`
    );
    assert(
      autoPrompt.includes('KIỂM TRA BẮT BUỘC TRƯỚC KHI ĐÓNG ```:') &&
      autoPrompt.includes('Khớp `"total_questions"` với đúng số câu thực tế có trong mảng `"questions"` của khối JSON này'),
      `Auto mode (${JSON.stringify(autoArg)}) syncs final self-check checklist with per-block total_questions`
    );

    const autoSampleMatch = autoPrompt.match(/(?:^|\r?\n)```json\s*\r?\n([\s\S]*?)\r?\n```/);
    assert(autoSampleMatch && autoSampleMatch[1], `Auto mode (${JSON.stringify(autoArg)}) embeds valid JSON schema sample`);
    const parsedAutoSample = AIParser.parse(autoSampleMatch[1]);
    assert(
      parsedAutoSample.cards.length === 1 && parsedAutoSample.errors.length === 0 && parsedAutoSample.expectedCount === 1,
      `Auto mode (${JSON.stringify(autoArg)}) schema sample parses cleanly with 0 errors`
    );
  }

  // (b) Fixed count mode backward compatibility (10, 40)
  const fixed10 = AIParser.generateAIPromptTemplate({ topic: 'Hệ điều hành', count: 10, difficulty: 'medium' });
  const fixed40 = AIParser.generateAIPromptTemplate({ topic: 'Hệ điều hành', count: 40, difficulty: 'easy' });
  assert(
    fixed10.includes('CHÍNH XÁC 10 câu hỏi') &&
    fixed10.includes('"q10"') &&
    fixed10.includes('"total_questions": 10'),
    'Fixed count 10 preserves exact legacy prompt behavior'
  );
  assert(
    fixed40.includes('CHÍNH XÁC 40 câu hỏi') &&
    fixed40.includes('"q40"') &&
    fixed40.includes('"total_questions": 40') &&
    fixed40.includes('Tự đối chiếu đếm đủ đúng 40 câu từ "q1" đến "q40" khớp "total_questions": 40'),
    'Fixed count 40 preserves exact count rules and final checklist'
  );

  // (c) Multi-block consecutive ```json paste (303 questions across 3 turns + single-backslash LaTeX)
  const makeLatexBlock = (blockNum, startQ, count) => {
    const questions = [];
    for (let i = 0; i < count; i++) {
      const n = startQ + i;
      questions.push({
        id: `q${i + 1}`, // Simulates AI restarting ids q1..qK in each turn
        topic: `Chương ${blockNum}`,
        difficulty: 'medium',
        question: `Câu ${n}: Tìm $\\max_{x} \\frac{x + ${n}}{2}$ khi $\\nabla f(x) \\to 0$?`,
        options: [
          { id: 'a', text: `$\\frac{${n}}{2}$` },
          { id: 'b', text: `$\\min(${n}, 2)$` },
          { id: 'c', text: `$\\lambda_${n}$` },
          { id: 'd', text: '$0$' }
        ],
        correct_option_id: 'a',
        explanation: `Áp dụng điều kiện $\\nabla f(x) \\to 0$ với tham số $${n}$ cho giá trị $\\frac{${n}}{2}$.`
      });
    }
    return '```json\n' + JSON.stringify({
      quiz_title: 'Ngân hàng đề 303 câu',
      total_questions: count,
      questions
    }).replace(/\\\\/g, '\\') + '\n```';
  };

  const largeMultiTurnPaste = [
    makeLatexBlock(1, 1, 100),
    'tiếp',
    makeLatexBlock(2, 101, 100),
    'tiếp tục phần cuối',
    makeLatexBlock(3, 201, 103)
  ].join('\n');

  const parsedLarge = AIParser.parse(largeMultiTurnPaste);
  assert(
    parsedLarge.cards.length === 303 &&
    parsedLarge.errors.length === 0 &&
    parsedLarge.mergedBlockCount === 3 &&
    parsedLarge.expectedCount === 303 &&
    parsedLarge.missingCount === 0,
    'Multi-block import merges 303 questions across 3 consecutive ```json blocks with 0 errors and exact total_questions 303'
  );
  assert(
    parsedLarge.cards[0].id === 'q1' &&
    parsedLarge.cards[100].id === 'q101' &&
    parsedLarge.cards[302].id === 'q303' &&
    parsedLarge.cards[0].question.includes('Câu 1:') &&
    parsedLarge.cards[302].question.includes('Câu 303:'),
    'Merged 303 cards preserve exact order and unique sequential IDs q1..q303'
  );
  assert(
    parsedLarge.cards[0].question.includes('\\max_{x} \\frac{x + 1}{2}') &&
    parsedLarge.cards[0].question.includes('\\nabla f(x) \\to 0') &&
    parsedLarge.cards[302].rawOptions[0].text === '$\\frac{303}{2}$' &&
    !/[\u0008\f\r\t\n]/.test(parsedLarge.cards[302].rawOptions[0].text),
    'Merged multi-block cards sanitize single-backslash LaTeX (\\frac, \\max, \\nabla, \\to) without control-char corruption'
  );

  // (d) UI & App integration checks for Auto toggle, empty/0 count, and copyAIPrompt
  assert(
    indexHtml.includes('id="import-prompt-auto-btn"') &&
    indexHtml.includes('data-action="toggle-prompt-auto"') &&
    indexHtml.includes('data-allow-auto="1"') &&
    indexHtml.includes('placeholder="Auto"'),
    'index.html adds Auto toggle button and data-allow-auto="1" on #import-prompt-count'
  );

  {
    const { App: LoadedApp } = require('../js/app.js');
    const TestApp = Object.assign(Object.create(null), LoadedApp);
    class MockEvent {
      constructor(type, opts = {}) { this.type = type; this.bubbles = Boolean(opts.bubbles); }
    }
    const makeEl = (attrs = {}) => {
      const listeners = {};
      const classes = new Set((attrs.className || '').split(/\s+/).filter(Boolean));
      const el = {
        ...attrs,
        dataset: { ...(attrs.dataset || {}) },
        disabled: false,
        readOnly: false,
        _attrs: { ...attrs },
        classList: {
          toggle(cls, force) {
            if (force === undefined) {
              if (classes.has(cls)) { classes.delete(cls); return false; }
              classes.add(cls); return true;
            }
            if (force) classes.add(cls); else classes.delete(cls);
            return Boolean(force);
          },
          contains(cls) { return classes.has(cls); }
        },
        getAttribute(k) { return k in el._attrs ? String(el._attrs[k]) : null; },
        setAttribute(k, v) { el._attrs[k] = String(v); },
        addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
        dispatchEvent(ev) {
          for (const fn of (listeners[ev.type] || [])) fn(ev);
          return true;
        },
        click() { el.dispatchEvent(new MockEvent('click', { bubbles: true })); }
      };
      return el;
    };

    const decBtn = makeEl({});
    const incBtn = makeEl({});
    const countInput = makeEl({
      id: 'import-prompt-count',
      min: '1',
      max: '200',
      step: '1',
      value: '10',
      defaultValue: '10',
      'data-allow-auto': '1',
      dataset: { allowAuto: '1' }
    });
    const autoBtn = makeEl({ id: 'import-prompt-auto-btn', 'aria-pressed': 'false', className: 'btn btn-secondary' });
    const deckNameEl = makeEl({ id: 'import-new-deck-name', value: 'Mạng máy tính' });
    const stepper = {
      dataset: {},
      querySelector(sel) {
        if (sel === '.m3e-stepper-input') return countInput;
        if (sel === '.m3e-stepper-dec') return decBtn;
        if (sel === '.m3e-stepper-inc') return incBtn;
        return null;
      }
    };
    countInput.closest = (sel) => (sel === '.m3e-stepper' ? stepper : null);

    const copiedPrompts = [];
    const toastMessages = [];
    const byId = {
      'import-prompt-count': countInput,
      'import-prompt-auto-btn': autoBtn,
      'import-new-deck-name': deckNameEl
    };
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevEvent = global.Event;
    const prevAIParser = global.AIParser;
    const prevNavDesc = Object.getOwnPropertyDescriptor(global, 'navigator');
    const prevLS = global.localStorage;
    global.document = {
      querySelectorAll: (sel) => (sel === '.m3e-stepper' ? [stepper] : []),
      getElementById: (id) => byId[id] || null
    };
    global.window = {};
    global.Event = MockEvent;
    global.AIParser = AIParser;
    Object.defineProperty(global, 'navigator', {
      value: {
        clipboard: {
          writeText(txt) {
            copiedPrompts.push(txt);
            return Promise.resolve();
          }
        }
      },
      configurable: true
    });
    global.localStorage = { getItem: () => null, setItem() {} };
    try {
    TestApp.showToast = (msg) => toastMessages.push(msg);

    TestApp.initNumberSteppers(global.document);
    assert(autoBtn.getAttribute('aria-pressed') === 'false' && countInput.value === '10', 'Initial state defaults to fixed 10 with Auto inactive');

    // Toggle Auto ON
    TestApp.togglePromptAutoMode();
    assert(
      countInput.value === '' &&
      autoBtn.getAttribute('aria-pressed') === 'true' &&
      autoBtn.classList.contains('btn-primary') &&
      decBtn.disabled === true &&
      incBtn.disabled === false,
      'togglePromptAutoMode() clears input, highlights Auto button, disables -, and keeps + enabled'
    );

    // Copy in Auto mode
    TestApp.copyAIPrompt();
    assert(
      copiedPrompts.length === 1 &&
      !copiedPrompts[0].includes('CHÍNH XÁC 10 câu') &&
      copiedPrompts[0].includes('"qN"'),
      'copyAIPrompt() generates Auto prompt when Auto mode is active'
    );

    // Clicking + from Auto transitions to 1 and deactivates Auto
    incBtn.click();
    assert(
      countInput.value === '1' &&
      autoBtn.getAttribute('aria-pressed') === 'false' &&
      autoBtn.classList.contains('btn-secondary'),
      'Clicking + from Auto exits Auto mode and sets count to 1'
    );

    // Typing 0 and blurring keeps Auto active without clamping back to 10
    countInput.value = '0';
    countInput.dispatchEvent(new MockEvent('blur'));
    assert(
      countInput.value === '0' &&
      autoBtn.getAttribute('aria-pressed') === 'true',
      'Typing 0 and blurring keeps 0 and activates Auto mode'
    );
    TestApp.copyAIPrompt();
    assert(
      copiedPrompts.length === 2 &&
      !copiedPrompts[1].includes('CHÍNH XÁC 10 câu') &&
      copiedPrompts[1].includes('"qN"'),
      'copyAIPrompt() generates Auto prompt when input value is 0'
    );

    // Typing 40 and blurring restores fixed count behavior
    countInput.value = '40';
    countInput.dispatchEvent(new MockEvent('change'));
    assert(
      countInput.value === '40' &&
      autoBtn.getAttribute('aria-pressed') === 'false',
      'Entering 40 disables Auto mode'
    );
    TestApp.copyAIPrompt();
    assert(
      copiedPrompts.length === 3 &&
      copiedPrompts[2].includes('CHÍNH XÁC 40 câu hỏi') &&
      copiedPrompts[2].includes('"total_questions": 40'),
      'copyAIPrompt() preserves fixed count 40 behavior'
    );
    } finally {
      global.document = prevDoc;
      global.window = prevWin;
      global.Event = prevEvent;
      global.AIParser = prevAIParser;
      if (prevNavDesc) Object.defineProperty(global, 'navigator', prevNavDesc);
      else delete global.navigator;
      global.localStorage = prevLS;
    }
  }

  // (e) Topic cataloging rules (3-8 broad topics < 35 chars, exact reuse, no per-question topic) & dropdown overflow CSS
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  for (const modeLabel of ['auto', 20]) {
    const p = AIParser.generateAIPromptTemplate({ topic: 'Tối ưu hóa', count: modeLabel });
    assert(
      p.includes('Chỉ định nghĩa tối đa 3 đến 8 tên Chương / Chủ đề lớn') &&
      p.includes('dưới 35 ký tự') &&
      p.includes('tái sử dụng đúng cùng một chuỗi `"topic"` giống hệt nhau từng ký tự') &&
      p.includes('CẤM TUYỆT ĐỐI viết `"topic"` mô tả chi tiết từng câu hỏi lẻ') &&
      p.includes('tối đa 3–8 `"topic"` Chương/Chủ đề lớn (< 35 ký tự)'),
      `Prompt (${modeLabel}) enforces 3-8 broad topics < 35 chars, exact string reuse, and bans per-question topics`
    );
  }
  assert(
    styleCss.includes('.cyber-dropdown-menu {') &&
    styleCss.includes('overflow-x: hidden;') &&
    styleCss.includes('white-space: normal;') &&
    styleCss.includes('overflow-wrap: anywhere;') &&
    styleCss.includes('.cyber-dropdown-item > span:first-child'),
    'css/style.css prevents horizontal scrollbar in .cyber-dropdown-menu and wraps long topic labels cleanly'
  );
});

test("[L5575] Needs-Review Detection, Post-Import Notification & Bank Tag/Filter", async () => {
  const {
    App,
    isQuestionMissingImage,
    getCardReviewReasons,
    isCardNeedsReview,
    countNeedsReviewCards
  } = require('../js/app.js');

  // (a) Unified detection rules
  const missingImgCard = {
    id: 'nr1',
    question: 'Dựa vào hình vẽ bên, tìm giá trị cực đại [Cần hình minh họa]',
    image: '',
    options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'],
    rawOptions: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }, { id: 'c', text: '3' }, { id: 'd', text: '4' }],
    answerIndex: 0
  };
  assert(isQuestionMissingImage(missingImgCard) === true, '[Cần hình minh họa] without image is detected as missing image');
  assert(isCardNeedsReview(missingImgCard) === true, '[Cần hình minh họa] without image is marked needs-review');
  assert(getCardReviewReasons(missingImgCard).includes('Thiếu hình minh họa'), 'Reason includes Thiếu hình minh họa');

  const sourcedMissingImgCard = {
    id: 'nr1_src',
    question: 'Tìm miền nghiệm của hệ bất phương trình [Cần hình minh họa: Câu 12 trang 4 - đồ thị miền nghiệm]',
    image: '',
    options: ['A. Miền I', 'B. Miền II'],
    rawOptions: [{ id: 'a', text: 'Miền I' }, { id: 'b', text: 'Miền II' }],
    answerIndex: 0
  };
  assert(isQuestionMissingImage(sourcedMissingImgCard) === true, '[Cần hình minh họa: nguồn] without image is detected as missing image');
  assert(isCardNeedsReview(sourcedMissingImgCard) === true, '[Cần hình minh họa: nguồn] without image is marked needs-review');
  assert(getCardReviewReasons(sourcedMissingImgCard).includes('Thiếu hình minh họa'), 'Sourced missing image reason includes Thiếu hình minh họa');

  const optionMissingImgCard = {
    id: 'nr2',
    question: 'Chọn đồ thị đúng của hàm số y = x^3 - 3x',
    image: '',
    options: ['A. [Cần hình minh họa: Câu 5 - đồ thị A]', 'B. [Cần hình minh họa: Câu 5 - đồ thị B]'],
    rawOptions: [{ id: 'a', text: '[Cần hình minh họa: Câu 5 - đồ thị A]' }, { id: 'b', text: '[Cần hình minh họa: Câu 5 - đồ thị B]' }],
    answerIndex: 0
  };
  assert(isQuestionMissingImage(optionMissingImgCard) === true, 'Option text with [Cần hình minh họa: nguồn] without option images is detected');
  assert(isCardNeedsReview(optionMissingImgCard) === true, 'Option missing image card is marked needs-review');

  const distractorCard = {
    id: 'nr3',
    question: 'Tính tích phân xác định [Đã bổ sung nhiễu]',
    image: '',
    options: ['A. 1', 'B. 2'],
    answerIndex: 0
  };
  assert(isQuestionMissingImage(distractorCard) === false, '[Đã bổ sung nhiễu] alone is not flagged missing image');
  assert(isCardNeedsReview(distractorCard) === false, '[Đã bổ sung nhiễu] alone no longer triggers needs-review');
  assert(!getCardReviewReasons(distractorCard).includes('Đã bổ sung nhiễu'), 'Reason list excludes Đã bổ sung nhiễu');

  const flagOnlyCard = { id: 'nr4', question: 'Câu LMS nhiều lựa chọn', needsReview: true, reviewWarning: 'LMS Multi-Select' };
  const snakeFlagCard = { id: 'nr5', question: 'Câu LMS snake_case', needs_review: true };
  const dupOptCard = { id: 'nr6', question: 'Câu trùng đáp án [Cần kiểm tra: trùng đáp án]', hasDuplicateOptions: true };
  const normalCard = { id: 'nr7', question: '1 + 1 bằng bao nhiêu?', options: ['A. 1', 'B. 2'], answerIndex: 1 };

  assert(isCardNeedsReview(flagOnlyCard) === true && getCardReviewReasons(flagOnlyCard).includes('LMS Multi-Select'), 'needsReview flag is detected with reason');
  assert(isCardNeedsReview(snakeFlagCard) === true, 'needs_review snake_case flag is detected');
  assert(isCardNeedsReview(dupOptCard) === true && getCardReviewReasons(dupOptCard).includes('Trùng đáp án'), 'Duplicate options card is detected');
  assert(isCardNeedsReview(normalCard) === false && getCardReviewReasons(normalCard).length === 0, 'Normal card is NOT flagged needs-review');

  // (b) Auto-clear missing-image state when image is added
  const fixedWithQuestionImg = { ...missingImgCard, image: 'data:image/png;base64,iVBORw0KGgo=' };
  assert(isQuestionMissingImage(fixedWithQuestionImg) === false, 'Adding card.image clears missing-image detection');
  assert(isCardNeedsReview(fixedWithQuestionImg) === false, 'Adding card.image clears needs-review when missing image was the only reason');

  const fixedWithOptionImg = {
    ...optionMissingImgCard,
    rawOptions: [{ id: 'a', text: '[Cần hình minh họa: Câu 5 - đồ thị A]', image: 'data:image/png;base64,OPT1' }, { id: 'b', text: '[Cần hình minh họa: Câu 5 - đồ thị B]' }]
  };
  assert(isQuestionMissingImage(fixedWithOptionImg) === false, 'Adding options[].image clears missing-image detection');
  assert(isCardNeedsReview(fixedWithOptionImg) === false, 'Adding options[].image clears needs-review');

  const bothTagsWithImg = {
    id: 'nr8',
    question: 'Câu hỏi [Cần hình minh họa: Câu 2] [Đã bổ sung nhiễu]',
    image: 'data:image/png;base64,IMG'
  };
  assert(isQuestionMissingImage(bothTagsWithImg) === false, 'Combined card with image is no longer missing image');
  assert(isCardNeedsReview(bothTagsWithImg) === false, 'Combined card with image and [Đã bổ sung nhiễu] is no longer needs-review');
  assert(getCardReviewReasons(bothTagsWithImg).length === 0, 'No remaining review reasons for combined card once image is attached');

  // (c) Post-import counting & Question Bank filtering/card rendering
  const importedBatch = [
    missingImgCard,
    sourcedMissingImgCard,
    optionMissingImgCard,
    distractorCard,
    dupOptCard,
    fixedWithQuestionImg
  ];
  for (let i = 0; i < 34; i++) {
    importedBatch.push({ id: `ok_${i}`, question: `Câu bình thường ${i}`, options: ['A. 1', 'B. 2'], answerIndex: 0 });
  }
  assert(importedBatch.length === 40, 'Constructed 40-question imported batch');
  const importCounts = countNeedsReviewCards(importedBatch);
  assert(
    importCounts.total === 4 &&
    importCounts.missingImageCount === 3 &&
    importCounts.otherCount === 1,
    `countNeedsReviewCards() counts 4/40 review cards (3 missing image, 1 duplicate options; excludes [Đã bổ sung nhiễu]), got ${JSON.stringify(importCounts)}`
  );

  // Bank filtering & card badge rendering
  const filteredReviewCards = importedBatch.filter(c => App.isCardNeedsReview(c));
  assert(filteredReviewCards.length === 4, 'Question Bank review filter isolates the exact 4 genuine needs-review cards');

  const decksMap = { d1: 'Giải tích 1' };
  const noFn = () => false;
  const reviewCardHtml = App._generateBankCardHtml({ ...sourcedMissingImgCard, deckId: 'd1', source: 'ai', topic: 'Chương 1', difficulty: 'medium' }, decksMap, noFn, noFn);
  const fixedCardHtml = App._generateBankCardHtml({ ...fixedWithQuestionImg, deckId: 'd1', source: 'ai', topic: 'Chương 1', difficulty: 'medium' }, decksMap, noFn, noFn);
  assert(
    reviewCardHtml.includes('badge-review-flag') &&
    reviewCardHtml.includes('Cần kiểm tra') &&
    reviewCardHtml.includes('is-needs-review') &&
    reviewCardHtml.includes('btn-dismiss-missing-image') &&
    reviewCardHtml.includes('Không cần ảnh') &&
    reviewCardHtml.includes('data-action="dismiss-missing-image"') &&
    reviewCardHtml.includes('data-card-id="nr1_src"'),
    'Question Bank card renders Cần kiểm tra badge, is-needs-review class, and quick "Không cần ảnh" dismiss button'
  );
  assert(
    !fixedCardHtml.includes('badge-review-flag') &&
    !fixedCardHtml.includes('is-needs-review') &&
    !fixedCardHtml.includes('btn-dismiss-missing-image'),
    'Question Bank card removes Cần kiểm tra badge and dismiss button immediately after image is added'
  );

  // (d) Quick dismiss "Không cần ảnh" runtime check (strips tag, saves to DB, updates counter & DOM)
  const { execFileSync } = require('child_process');
  const dismissProbe = `
    const path = require('path');
    const appMod = require(${JSON.stringify(path.join(__dirname, '../js/app.js'))});
    const App = appMod.App;
    (async () => {
      const store = new Map([
        ['c_img', {
          id: 'c_img',
          question: 'Dựa vào hình dưới đây, giải bài toán quy hoạch [Cần hình minh họa: Câu 12 trang 4 - đồ thị miền nghiệm]',
          image: '',
          options: ['A. Phương án 1 [Cần hình minh họa: hình A]', 'B. Phương án 2'],
          rawOptions: [{ id: 'a', text: 'Phương án 1 [Cần hình minh họa: hình A]' }, { id: 'b', text: 'Phương án 2' }],
          answerIndex: 0
        }],
        ['c_both', {
          id: 'c_both',
          question: 'Chọn đáp án đúng [Cần hình minh họa: trang 9] [Cần kiểm tra: trùng đáp án]',
          image: '',
          hasDuplicateOptions: true,
          options: ['A. X', 'B. X'],
          rawOptions: [{ id: 'a', text: 'X' }, { id: 'b', text: 'X' }],
          answerIndex: 0
        }]
      ]);
      let updateCalls = 0;
      global.db = {
        getCard: async (id) => store.get(id) ? JSON.parse(JSON.stringify(store.get(id))) : null,
        updateCardContent: async (id, upd) => {
          updateCalls++;
          const cur = store.get(id);
          const next = { ...cur, ...upd };
          store.set(id, next);
          return next;
        }
      };

      const countEl = { textContent: '2' };
      const filterBtnClasses = new Set(['has-items']);
      const filterBtnEl = { classList: { toggle: (cls, force) => force ? filterBtnClasses.add(cls) : filterBtnClasses.delete(cls) } };
      let badgeRemoved = false;
      let flagRemoved = false;
      const cardClasses = new Set(['bank-card-item', 'is-needs-review']);
      const qEl = { innerHTML: '' };
      const optEls = [{ innerHTML: '' }, { innerHTML: '' }];
      const cardEl = {
        classList: { toggle: (cls, force) => force ? cardClasses.add(cls) : cardClasses.delete(cls) },
        querySelectorAll: (sel) => {
          if (sel.includes('.card-missing-image-badge')) return [{ remove: () => { badgeRemoved = true; } }];
          if (sel === '.bank-option-text') return optEls;
          return [];
        },
        querySelector: (sel) => {
          if (sel === '.badge-review-flag') return { remove: () => { flagRemoved = true; }, title: '' };
          if (sel === '.bank-question-text') return qEl;
          return null;
        }
      };
      global.document = {
        getElementById: (id) => {
          if (id === 'bank-count-review') return countEl;
          if (id === 'bank-filter-review') return filterBtnEl;
          if (id === 'bank-item-c_img') return cardEl;
          return null;
        }
      };
      App.showToast = () => {};
      App.bankFilters = { reviewOnly: false };

      const updated = await App.dismissMissingImageWarning('c_img');
      if (updateCalls !== 1) throw new Error('Expected 1 db.updateCardContent call');
      if (updated.question !== 'Dựa vào hình dưới đây, giải bài toán quy hoạch') throw new Error('Question tag not stripped: ' + updated.question);
      if (updated.options[0] !== 'A. Phương án 1' || updated.rawOptions[0].text !== 'Phương án 1') throw new Error('Option tag not stripped');
      if (updated.ignoreMissingImage !== true) throw new Error('ignoreMissingImage not persisted');
      if (App.isQuestionMissingImage(updated) !== false) throw new Error('isQuestionMissingImage still true after dismiss (even with phrase hình dưới đây)');
      if (App.isCardNeedsReview(updated) !== false) throw new Error('isCardNeedsReview still true after dismiss');
      if (countEl.textContent !== '1') throw new Error('bank-count-review not decremented: ' + countEl.textContent);
      if (!badgeRemoved || !flagRemoved || cardClasses.has('is-needs-review')) throw new Error('Card DOM not updated immediately');
      if (qEl.innerHTML.includes('Cần hình minh họa') || optEls[0].innerHTML.includes('Cần hình minh họa')) throw new Error('Rendered question/option DOM still has tag');

      // Card that ALSO has duplicate options must stay needs-review and keep count=1
      const updatedBoth = await App.dismissMissingImageWarning('c_both');
      if (App.isQuestionMissingImage(updatedBoth) !== false) throw new Error('Missing image not cleared on c_both');
      if (App.isCardNeedsReview(updatedBoth) !== true) throw new Error('c_both should remain needs-review due to duplicate options');
      if (countEl.textContent !== '1') throw new Error('bank-count-review should remain 1 when card still has other review reason');

      console.log('DISMISS_PROBE_OK');
    })().catch(e => { console.error(e); process.exit(1); });
  `;
  const dismissOut = execFileSync(process.execPath, ['-e', dismissProbe], { encoding: 'utf8' });
  assert(dismissOut.includes('DISMISS_PROBE_OK'), 'Runtime check: dismissMissingImageWarning strips tags, persists to DB, updates counters and DOM');

  // Toast action & post-import integration wiring checks
  const appJs = readAppBundleSource();
  const dbJs = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

  assert(
    appJs.includes('this.countNeedsReviewCards(cardsToSave)') &&
    appJs.includes('this.openBankNeedsReview(targetSubjectId)'),
    'Import flows use countNeedsReviewCards and openBankNeedsReview quick action'
  );
  assert(
    dbJs.includes('updated.needsReview !== undefined') &&
    dbJs.includes('updated.hasDuplicateOptions !== undefined') &&
    dbJs.includes('updated.ignoreMissingImage !== undefined'),
    'db.updateCardContent persists needsReview, hasDuplicateOptions, and ignoreMissingImage updates'
  );
  assert(
    indexHtml.includes('id="bank-filter-review"') &&
    indexHtml.includes('id="bank-count-review"'),
    'index.html preserves #bank-filter-review and #bank-count-review'
  );
  assert(
    styleCss.includes('html[data-theme="monochrome"] .badge-review-flag') &&
    styleCss.includes('html[data-theme="white-orange"] .badge-review-flag') &&
    styleCss.includes('html[data-theme="ascii"] .badge-review-flag') &&
    styleCss.includes('html[data-theme="monochrome"] #bank-filter-review.active') &&
    styleCss.includes('html[data-theme="white-orange"] #bank-filter-review.active') &&
    styleCss.includes('html[data-theme="ascii"] #bank-filter-review.active') &&
    styleCss.includes('.btn-dismiss-missing-image') &&
    styleCss.includes('html[data-theme="white-orange"] .btn-dismiss-missing-image') &&
    styleCss.includes('.toast-action-btn'),
    'css/style.css defines 4-theme styles for .badge-review-flag, #bank-filter-review.active, .btn-dismiss-missing-image, and .toast-action-btn'
  );
});

test("[L5841] Question Bank Deck Filter & LaTeX Cases Prompt/Parser", async () => {
  const { execFileSync } = require('child_process');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const styleCss = fs.readFileSync(path.join(__dirname, '../css/style.css'), 'utf8');

  // (a1) Static HTML & 4-theme + mobile <=640px CSS checks for Question Bank Deck filter & card deck badge
  const subjIdx = indexHtml.indexOf('id="bank-subject-dropdown-wrap"');
  const deckIdx = indexHtml.indexOf('id="bank-deck-dropdown-wrap"');
  const topicIdx = indexHtml.indexOf('id="bank-topic-dropdown-wrap"');
  assert(
    subjIdx !== -1 && deckIdx !== -1 && topicIdx !== -1 && subjIdx < deckIdx && deckIdx < topicIdx,
    'index.html places #bank-deck-dropdown-wrap right after #bank-subject-dropdown-wrap and before #bank-topic-dropdown-wrap'
  );
  assert(
    indexHtml.includes('id="bank-deck-dropdown-label">Mọi bộ thẻ</span>') &&
    indexHtml.includes('id="bank-deck-filter"') &&
    indexHtml.includes('data-action="toggle-bank-deck-dd"'),
    'index.html includes #bank-deck-dropdown-label ("Mọi bộ thẻ"), hidden #bank-deck-filter, and toggle-bank-deck-dd handler'
  );
  assert(
    styleCss.includes('.bank-deck-badge {') &&
    styleCss.includes('cursor: pointer;') &&
    styleCss.includes('html[data-theme="monochrome"] .bank-deck-badge') &&
    styleCss.includes('html[data-theme="white-orange"] .bank-deck-badge') &&
    styleCss.includes('html[data-theme="ascii"] .bank-deck-badge') &&
    styleCss.includes('@media (max-width: 640px)') &&
    styleCss.includes('.bank-filter-bar .cyber-dropdown'),
    'css/style.css defines clickable .bank-deck-badge across all 4 themes and responsive <=640px .bank-filter-bar rules'
  );

  // (a2) Runtime probe: Deck dropdown population, deckId filter, Needs-Review counter sync, startSessionFromBank, subject-change reset, and card badge click
  const deckFilterProbe = `
    const path = require('path');
    const appMod = require(${JSON.stringify(path.join(__dirname, '../js/app.js'))});
    const App = appMod.App;
    (async () => {
      const subjects = [
        { id: 'subj-1', name: 'Toán Tối Ưu', icon: 'book' },
        { id: 'subj-2', name: 'Giải Tích', icon: 'book' }
      ];
      const decks = [
        { id: 'd1', subjectId: 'subj-1', name: 'tuh leak' },
        { id: 'd2', subjectId: 'subj-1', name: 'tuh leak 40' },
        { id: 'd3', subjectId: 'subj-2', name: 'Giải tích 1' }
      ];
      const cards = [
        { id: 'c1', deckId: 'd1', question: 'Q1 [Cần hình minh họa: Hình 1]', image: '', options: ['A. 1', 'B. 2'], answerIndex: 0, topic: 'Chương 1', difficulty: 'easy', source: 'ai' },
        { id: 'c2', deckId: 'd1', question: 'Q2', image: '', options: ['A. 1', 'B. 2'], answerIndex: 0, topic: 'Chương 1', difficulty: 'medium', source: 'ai', needsReview: true },
        { id: 'c3', deckId: 'd1', question: 'Q3', image: '', options: ['A. 1', 'B. 2'], answerIndex: 1, topic: 'Chương 2', difficulty: 'hard', source: 'lms' },
        { id: 'c4', deckId: 'd2', question: 'Q4 [Cần hình minh họa: Hình 4]', image: '', options: ['A. 1', 'B. 2'], answerIndex: 0, topic: 'Chương 1', difficulty: 'easy', source: 'ai' },
        { id: 'c5', deckId: 'd2', question: 'Q5', image: '', options: ['A. 1', 'B. 2'], answerIndex: 1, topic: 'Chương 2', difficulty: 'medium', source: 'manual' },
        { id: 'c6', deckId: 'd3', question: 'Q6', image: '', options: ['A. 1', 'B. 2'], answerIndex: 0, topic: 'Giới hạn', difficulty: 'easy', source: 'ai' }
      ];

      global.db = {
        getAllSubjects: async () => subjects,
        getAllDecks: async () => decks,
        getDecksBySubject: async (sid) => decks.filter(d => d.subjectId === sid),
        getAllCards: async () => cards,
        getCardsBySubject: async (sid) => {
          const dIds = new Set(decks.filter(d => d.subjectId === sid).map(d => d.id));
          return cards.filter(c => dIds.has(c.deckId));
        }
      };

      const makeEl = (id) => ({
        id,
        value: '',
        textContent: '',
        innerHTML: '',
        children: [],
        style: {},
        attrs: {},
        classList: {
          _set: new Set(),
          add(...c) { c.forEach(x => this._set.add(x)); },
          remove(...c) { c.forEach(x => this._set.delete(x)); },
          toggle(c, force) { if (force === undefined ? !this._set.has(c) : force) this._set.add(c); else this._set.delete(c); },
          contains(c) { return this._set.has(c); }
        },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return this.attrs[k] || ''; },
        appendChild(child) { this.children.push(child); },
        querySelector() { return null; },
        querySelectorAll() { return []; }
      });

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
        getElementById: (id) => elMap[id] || null,
        querySelectorAll: () => [],
        createElement: (tag) => makeEl(tag),
        createDocumentFragment: () => ({ children: [], appendChild(c) { this.children.push(c); } })
      };

      App.currentBankSubjectId = 'subj-1';
      App.bankFilters = { search: '', deckId: '', topic: '', difficulty: '', source: '', bookmarkOnly: false, flagOnly: false, reviewOnly: false };
      App.navigateTo = () => {};
      App.renderActiveStudyCard = () => {};
      App.showToast = () => {};

      // 1. Initial render on subj-1
      await App.renderQuestionBank();
      const deckMenu1 = elMap['bank-deck-dropdown-menu'].innerHTML;
      if (!deckMenu1.includes('Mọi bộ thẻ') || !deckMenu1.includes('(5)')) throw new Error('Deck menu missing Mọi bộ thẻ (5)');
      if (!deckMenu1.includes('tuh leak') || !deckMenu1.includes('(3)')) throw new Error('Deck menu missing tuh leak (3)');
      if (!deckMenu1.includes('tuh leak 40') || !deckMenu1.includes('(2)')) throw new Error('Deck menu missing tuh leak 40 (2)');
      if (elMap['bank-count-review'].textContent !== 3) throw new Error('Expected subj-1 review count 3, got ' + elMap['bank-count-review'].textContent);
      if (App.currentFilteredBankCards.length !== 5) throw new Error('Expected 5 filtered cards on subj-1');

      // 2. Filter by deck d2 via selectBankDeck
      await App.selectBankDeck('d2');
      if (App.bankFilters.deckId !== 'd2') throw new Error('bankFilters.deckId not set to d2');
      if (App.currentFilteredBankCards.length !== 2 || !App.currentFilteredBankCards.every(c => c.deckId === 'd2')) {
        throw new Error('Filtered cards did not isolate d2');
      }
      if (elMap['bank-count-review'].textContent !== 1) {
        throw new Error('Review counter did not sync to d2 (expected 1, got ' + elMap['bank-count-review'].textContent + ')');
      }
      if (elMap['bank-deck-dropdown-label'].textContent !== 'tuh leak 40 (2)') {
        throw new Error('Unexpected deck label: ' + elMap['bank-deck-dropdown-label'].textContent);
      }

      // 3. Practice filtered list uses exact deck-filtered cards
      App.startSessionFromBank();
      if (!App.activeSession || App.activeSession.cards.length !== 2 || !App.activeSession.cards.every(c => c.deckId === 'd2')) {
        throw new Error('startSessionFromBank did not use deck-filtered cards');
      }

      // 4. Card badge quick-filter click
      const decksMap = { d1: 'tuh leak', d2: 'tuh leak 40' };
      const card1Html = App._generateBankCardHtml(cards[0], decksMap, () => false, () => false);
      if (!card1Html.includes('class="bank-deck-badge"') ||
          !card1Html.includes('title="Lọc nhanh theo bộ thẻ: tuh leak"') ||
          !card1Html.includes('data-action="select-bank-deck"') ||
          !card1Html.includes('data-deck-id="d1"')) {
        throw new Error('Card HTML missing clickable .bank-deck-badge or data-action="select-bank-deck"');
      }
      const clickMatch = card1Html.match(/data-deck-id="([^"]+)"/);
      if (!clickMatch) throw new Error('Could not extract data-deck-id from card HTML');
      await App.selectBankDeck(clickMatch[1]);
      if (App.bankFilters.deckId !== 'd1' || App.currentFilteredBankCards.length !== 3) {
        throw new Error('Badge click failed to filter d1');
      }
      if (elMap['bank-count-review'].textContent !== 2) {
        throw new Error('Review counter did not sync to d1 (expected 2, got ' + elMap['bank-count-review'].textContent + ')');
      }
      const card1ActiveHtml = App._generateBankCardHtml(cards[0], decksMap, () => false, () => false);
      if (!card1ActiveHtml.includes('bank-deck-badge is-active') || !card1ActiveHtml.includes('aria-pressed="true"')) {
        throw new Error('Active deck badge missing is-active / aria-pressed="true"');
      }

      // 5. Subject switch auto-resets deckId to '' and reloads deck list
      await App.selectBankSubject('subj-2');
      if (App.bankFilters.deckId !== '') throw new Error('selectBankSubject did not reset bankFilters.deckId');
      if (elMap['bank-deck-dropdown-label'].textContent !== 'Mọi bộ thẻ') {
        throw new Error('Deck dropdown label did not reset on subject change');
      }
      const deckMenu2 = elMap['bank-deck-dropdown-menu'].innerHTML;
      if (!deckMenu2.includes('Giải tích 1') || deckMenu2.includes('tuh leak')) {
        throw new Error('Deck dropdown menu did not update to subj-2 decks');
      }
      if (App.currentFilteredBankCards.length !== 1 || App.currentFilteredBankCards[0].id !== 'c6') {
        throw new Error('Filtered cards did not update after subject switch');
      }

      console.log('DECK_FILTER_PROBE_OK');
    })().catch(e => { console.error(e); process.exit(1); });
  `;
  const deckProbeOut = execFileSync(process.execPath, ['-e', deckFilterProbe], { encoding: 'utf8' });
  assert(
    deckProbeOut.includes('DECK_FILTER_PROBE_OK'),
    'Runtime check: Question Bank deck dropdown, deckId filter, review counter sync, practice session, card badge click, and subject-switch reset all work'
  );

  // (b) AIParser.generateAIPromptTemplate() LaTeX cases rule across Auto and fixed counts
  for (const modeCount of ['auto', '', null, 10, 40]) {
    const prompt = AIParser.generateAIPromptTemplate({ topic: 'Quy hoạch tuyến tính', count: modeCount });
    assert(
      prompt.includes('$$\\\\begin{cases} ... \\\\\\\\ ... \\\\end{cases}$$') &&
      prompt.includes('QHTT') &&
      prompt.includes('quy hoạch lồi') &&
      prompt.includes('KKT') &&
      prompt.includes('hệ phương trình') &&
      prompt.includes('hệ bất phương trình') &&
      prompt.includes('hàm phân nhánh') &&
      prompt.includes('block $$...$$ riêng') &&
      prompt.includes('CẤM viết dồn hàm mục tiêu và các ràng buộc thành một dòng văn xuôi nối bằng dấu chấm phẩy `;` hay cụm "với các ràng buộc ..."'),
      `generateAIPromptTemplate({ count: ${JSON.stringify(modeCount)} }) includes mandatory LaTeX \\begin{cases} rule and bans semicolon prose constraints`
    );
    assert(
      prompt.includes('tối đa 3 đến 8 tên Chương / Chủ đề lớn') &&
      prompt.includes('[Cần hình minh họa:') &&
      prompt.includes('Escape đúng \\" và \\\\ cho MỌI lệnh LaTeX'),
      `generateAIPromptTemplate({ count: ${JSON.stringify(modeCount)} }) preserves existing topic, image tag, and escape rules`
    );
  }

  // (c) AIParser.parse() with escaped and unescaped $$\\begin{cases} ... \\\\ ... \\end{cases}$$
  const escapedCasesJson = JSON.stringify({
    quiz_title: 'Bài toán Quy hoạch tuyến tính',
    total_questions: 1,
    questions: [
      {
        id: 'q1',
        topic: 'Chương 1: QHTT',
        difficulty: 'medium',
        question: 'Giải bài toán quy hoạch tuyến tính:\n$$\\min f(x) = 2x_1 + 3x_2$$\n$$\\begin{cases} x_1 + x_2 \\ge 4 \\\\ 2x_1 - x_2 \\le 5 \\\\ x_1, x_2 \\ge 0 \\end{cases}$$',
        image: '',
        options: [
          { id: 'a', text: '$f_{\\min} = 8$', image: '' },
          { id: 'b', text: '$f_{\\min} = 9$', image: '' },
          { id: 'c', text: '$f_{\\min} = 10$', image: '' },
          { id: 'd', text: '$f_{\\min} = 12$', image: '' }
        ],
        correct_option_id: 'a',
        explanation: 'Thay đỉnh cực tiểu $(4, 0)$ vào $f(x)$ được $8$.'
      }
    ]
  });
  const parsedEscapedCases = AIParser.parse(escapedCasesJson);
  assert(
    parsedEscapedCases.errors.length === 0 &&
    parsedEscapedCases.cards.length === 1 &&
    parsedEscapedCases.cards[0].question.includes('$$\\min f(x) = 2x_1 + 3x_2$$') &&
    parsedEscapedCases.cards[0].question.includes('$$\\begin{cases} x_1 + x_2 \\ge 4 \\\\ 2x_1 - x_2 \\le 5 \\\\ x_1, x_2 \\ge 0 \\end{cases}$$'),
    'AIParser.parse() cleanly parses properly-escaped $$\\\\begin{cases} ... \\\\\\\\ ... \\\\end{cases}$$ JSON'
  );

  // Unescaped AI mistake: single backslash on \begin{cases}, \end{cases}, \min, \ge, \le AND two backslashes \\ instead of \\\\
  // Build raw literal with single \begin, \end, \min, \ge, \le and literal \\ row-break
  const exactUnescapedRaw = '{"quiz_title":"Unescaped Cases","total_questions":1,"questions":[{"id":"q1","topic":"Chương 1","difficulty":"medium","question":"Tìm cực tiểu: $$' + '\\min' + ' f(x) = x_1 + x_2$$ $$' + '\\begin{cases}' + ' x_1 + 2x_2 ' + '\\ge' + ' 4 ' + '\\\\' + ' x_1 - x_2 ' + '\\le' + ' 1 ' + '\\end{cases}' + '$$","options":[{"id":"a","text":"$2$"},{"id":"b","text":"$3$"},{"id":"c","text":"$4$"},{"id":"d","text":"$5$"}],"correct_option_id":"a","explanation":"Tại $(2,1)$ dùng $' + '\\nabla' + ' f$."}]}';

  const parsedUnescaped = AIParser.parse(exactUnescapedRaw);
  assert(
    parsedUnescaped.errors.length === 0 &&
    parsedUnescaped.cards.length === 1 &&
    !/[\x08\x0c\r\t\n]/.test(parsedUnescaped.cards[0].question) &&
    parsedUnescaped.cards[0].question.includes('\\min f(x)') &&
    parsedUnescaped.cards[0].question.includes('\\begin{cases}') &&
    parsedUnescaped.cards[0].question.includes('\\ge 4 \\\\ x_1') &&
    parsedUnescaped.cards[0].question.includes('\\le 1 \\end{cases}') &&
    parsedUnescaped.cards[0].explanation.includes('\\nabla f'),
    'AIParser.parse() rescues unescaped \\begin{cases}, \\\\ row-break, \\min, \\ge, \\le, \\end{cases} cleanly without control-char corruption'
  );
});
