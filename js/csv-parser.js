// @ts-check
/**
 * Zero-Dependency CSV / TSV & Anki .txt Importer
 * Pure ES Module compatible with both Browser and Node (node:test).
 */

const VALID_DELIMITERS = ['\t', ',', ';'];

const HTML_ENTITY_MAP = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  ndash: '–',
  mdash: '—',
  hellip: '…'
};

/**
 * Strip unsafe HTML tags and decode common HTML entities.
 * Always removes <script>, <style>, <iframe> blocks even when stripHtml is false.
 * @param {string} raw
 * @param {{ stripTags?: boolean }} [options]
 * @returns {string}
 */
export function stripSafeHtml(raw, options = {}) {
  if (raw === null || raw === undefined) return '';
  let str = String(raw);
  // Always strip executable/styling tag blocks regardless of mode
  str = str.replace(/<\s*(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '');
  str = str.replace(/<\s*(script|style|iframe|object|embed)\b[^>]*\/?>/gi, '');
  if (options.stripTags === false) {
    return str.trim();
  }
  str = str
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '');

  str = str.replace(/&([a-zA-Z0-9#]+);/g, (full, code) => {
    const lower = code.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(HTML_ENTITY_MAP, lower)) {
      return HTML_ENTITY_MAP[lower];
    }
    if (lower.startsWith('#x')) {
      const cp = parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    }
    if (lower.startsWith('#')) {
      const cp = parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    }
    return full;
  });

  return str
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Parse leading Anki directive header lines (#separator:, #html:, #columns:, etc.)
 * @param {string} text
 * @returns {{ meta: Record<string, any>, bodyText: string, dataStartLine: number }}
 */
function extractAnkiDirectives(text) {
  const clean = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = clean.split('\n');
  /** @type {Record<string, any>} */
  const meta = {
    isAnki: false,
    separator: null,
    html: false,
    columns: null,
    notetype: '',
    deck: '',
    tagsColumn: null
  };

  let idx = 0;
  while (idx < lines.length) {
    const line = lines[idx];
    const trimmed = line.trim();
    if (!trimmed) {
      idx++;
      continue;
    }
    if (!trimmed.startsWith('#')) break;

    const directiveMatch = trimmed.match(/^#([a-zA-Z0-9 _-]+)\s*:\s*(.*)$/);
    if (!directiveMatch) break;

    meta.isAnki = true;
    const key = directiveMatch[1].trim().toLowerCase();
    const val = directiveMatch[2].trim();

    if (key === 'separator') {
      const vLow = val.toLowerCase();
      if (vLow === 'tab' || val === '\\t' || val === '\t') meta.separator = '\t';
      else if (vLow === 'comma' || val === ',') meta.separator = ',';
      else if (vLow === 'semicolon' || val === ';') meta.separator = ';';
      else if (vLow === 'pipe' || val === '|') meta.separator = '|';
      else if (vLow === 'space') meta.separator = ' ';
    } else if (key === 'html') {
      meta.html = val.toLowerCase() === 'true';
    } else if (key === 'columns') {
      meta.columns = val.split(/[\t,;]+/).map(s => s.trim()).filter(Boolean);
    } else if (key === 'notetype') {
      meta.notetype = val;
    } else if (key === 'deck') {
      meta.deck = val;
    } else if (key === 'tags column') {
      const n = parseInt(val, 10);
      if (Number.isInteger(n) && n >= 1) meta.tagsColumn = n;
    }
    idx++;
  }

  return {
    meta,
    bodyText: lines.slice(idx).join('\n'),
    dataStartLine: idx + 1
  };
}

/**
 * Count delimiter occurrences outside quoted strings on a single line.
 * @param {string} line
 * @param {string} delim
 * @returns {number}
 */
function countDelimInLine(line, delim) {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delim) {
      count++;
    }
  }
  return count;
}

/**
 * Auto-detect delimiter (\t, ,, ;) honoring Anki #separator directive.
 * @param {string} text
 * @returns {string}
 */
export function detectDelimiter(text) {
  const { meta, bodyText } = extractAnkiDirectives(text);
  if (meta.separator) return meta.separator;

  const sampleLines = bodyText
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .slice(0, 10);

  if (sampleLines.length === 0) return ',';

  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of VALID_DELIMITERS) {
    const counts = sampleLines.map(l => countDelimInLine(l, delim));
    const nonZero = counts.filter(c => c >= 1);
    if (nonZero.length === 0) continue;

    const freq = new Map();
    for (const c of nonZero) {
      freq.set(c, (freq.get(c) || 0) + 1);
    }
    let modeCount = 0;
    let modeFreq = 0;
    for (const [c, f] of freq.entries()) {
      if (f > modeFreq || (f === modeFreq && c > modeCount)) {
        modeCount = c;
        modeFreq = f;
      }
    }
    const consistency = modeFreq / sampleLines.length;
    const score = modeFreq * 10 + consistency * 5 + Math.min(modeCount, 8);
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  return bestDelim;
}

/**
 * RFC-4180 compliant delimited row parser supporting BOM, CRLF/LF, "" escapes,
 * multiline quoted cells, and Anki header directives.
 * @param {string} text
 * @param {{ delimiter?: string }} [options]
 * @returns {{ rows: string[][], delimiter: string, meta: Record<string, any>, dataStartLine: number }}
 */
export function parseDelimitedRows(text, options = {}) {
  const { meta, bodyText, dataStartLine } = extractAnkiDirectives(text);
  const explicitDelim = options.delimiter && options.delimiter !== 'auto' ? options.delimiter : null;
  const delimiter = explicitDelim || meta.separator || detectDelimiter(text);

  /** @type {string[][]} */
  const rows = [];
  /** @type {Array<{ row: number, line: number, code: string, message: string }>} */
  const errors = [];
  /** @type {string[]} */
  let currentRow = [];
  let currentCell = '';
  let inQuotes = false;
  let currentLine = dataStartLine;
  let rowStartLine = dataStartLine;
  let quoteStartLine = -1;

  for (let i = 0; i < bodyText.length; i++) {
    const ch = bodyText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (bodyText[i + 1] === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') currentLine++;
        currentCell += ch;
      }
      continue;
    }

    if (currentRow.length === 0 && currentCell.length === 0 && ch !== '\n') {
      rowStartLine = currentLine;
    }

    if (ch === '"' && currentCell.length === 0) {
      inQuotes = true;
      quoteStartLine = currentLine;
    } else if (ch === delimiter) {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell);
      if (currentRow.some(cell => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      currentLine++;
      rowStartLine = currentLine;
    } else {
      currentCell += ch;
    }
  }

  if (inQuotes) {
    const badLine = rowStartLine > 0 ? rowStartLine : (quoteStartLine > 0 ? quoteStartLine : currentLine);
    errors.push({
      row: badLine,
      line: badLine,
      code: 'UNTERMINATED_QUOTE',
      message: `Dòng ${badLine}: Dấu ngoặc kép (") chưa được đóng trước khi kết thúc dữ liệu.`
    });
  } else if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    if (currentRow.some(cell => cell.trim() !== '')) {
      rows.push(currentRow);
    }
  }

  return { rows, delimiter, meta, dataStartLine, errors, hasUnterminatedQuote: errors.length > 0 };
}

const ROLE_ALIASES = {
  question: ['question', 'front', 'prompt', 'stem', 'câu hỏi', 'cau hoi', 'mặt trước', 'mat truoc', 'đề bài', 'de bai', 'q'],
  answer: ['answer', 'back', 'correct', 'correct_answer', 'correct answer', 'đáp án', 'dap an', 'câu trả lời', 'cau tra loi', 'mặt sau', 'mat sau', 'ans'],
  optionA: ['option a', 'optiona', 'opt a', 'choice a', 'lua chon a', 'lựa chọn a', 'đáp án a', 'dap an a', 'a'],
  optionB: ['option b', 'optionb', 'opt b', 'choice b', 'lua chon b', 'lựa chọn b', 'đáp án b', 'dap an b', 'b'],
  optionC: ['option c', 'optionc', 'opt c', 'choice c', 'lua chon c', 'lựa chọn c', 'đáp án c', 'dap an c', 'c'],
  optionD: ['option d', 'optiond', 'opt d', 'choice d', 'lua chon d', 'lựa chọn d', 'đáp án d', 'dap an d', 'd'],
  explanation: ['explanation', 'explain', 'extra', 'note', 'notes', 'giải thích', 'giai thich', 'ghi chú', 'ghi chu'],
  tags: ['tags', 'tag', 'topic', 'topics', 'chủ đề', 'chu de', 'thẻ', 'nhãn', 'nhan'],
  cardType: ['type', 'cardtype', 'card_type', 'card type', 'loại', 'loai', 'dạng', 'dang']
};

/**
 * Match a raw header cell string to a canonical column role.
 * @param {string} rawHeader
 * @returns {string | null}
 */
function matchHeaderRole(rawHeader) {
  const norm = String(rawHeader ?? '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (!norm) return null;
  for (const [role, aliases] of Object.entries(ROLE_ALIASES)) {
    if (aliases.includes(norm)) return role;
  }
  return null;
}

/**
 * Auto-detect header row and infer column role mapping.
 * @param {string[][]} rows
 * @param {Record<string, any>} [meta]
 * @param {{ hasHeader?: boolean }} [options]
 * @returns {{ hasHeader: boolean, headers: string[], mapping: Record<string, number> }}
 */
export function detectColumnMapping(rows, meta = {}, options = {}) {
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (rows.length === 0 || maxCols === 0) {
    return { hasHeader: false, headers: [], mapping: {} };
  }

  /** @type {Record<string, number>} */
  const mapping = {};
  const firstRow = rows[0] || [];
  const hasExplicitHeaderOpt = typeof options.hasHeader === 'boolean';

  // Detect if first row looks like a header row
  const headerMatches = firstRow.map(cell => matchHeaderRole(cell));
  const hasClozeInRow0 = firstRow.some(cell => /\{\{c\d+::/i.test(String(cell || '')));
  const matchCount = headerMatches.filter(Boolean).length;
  const hasQuestionAndAnswerMatch = headerMatches.includes('question') && (headerMatches.includes('answer') || headerMatches.includes('optionA'));

  const autoHasHeader = !hasClozeInRow0 && (
    hasQuestionAndAnswerMatch ||
    (matchCount >= 2 && firstRow.every(c => String(c || '').trim().length <= 36))
  );
  const hasHeader = hasExplicitHeaderOpt ? options.hasHeader : autoHasHeader;

  if (hasHeader) {
    const hasOptionB = headerMatches.includes('optionB');
    headerMatches.forEach((role, colIdx) => {
      if (!role) return;
      // Avoid misclassifying single-letter 'A' unless 'B' is also present
      if (role === 'optionA' && String(firstRow[colIdx] || '').trim().toLowerCase() === 'a' && !hasOptionB) {
        return;
      }
      if (mapping[role] === undefined) {
        mapping[role] = colIdx;
      }
    });
  } else if (Array.isArray(meta.columns) && meta.columns.length > 0) {
    meta.columns.forEach((colName, colIdx) => {
      const role = matchHeaderRole(colName);
      if (role && mapping[role] === undefined) mapping[role] = colIdx;
    });
  }

  // Apply Anki #tags column: N directive if tags not mapped yet
  if (mapping.tags === undefined && Number.isInteger(meta.tagsColumn) && meta.tagsColumn >= 1 && meta.tagsColumn <= maxCols) {
    mapping.tags = meta.tagsColumn - 1;
  }

  // Heuristic fallbacks when header names are missing or partial
  if (mapping.question === undefined) {
    if (maxCols === 1) {
      mapping.question = 0;
    } else if (maxCols === 2) {
      mapping.question = 0;
      if (mapping.answer === undefined) mapping.answer = 1;
    } else if (maxCols === 3) {
      mapping.question = 0;
      if (mapping.answer === undefined) mapping.answer = 1;
      if (mapping.tags === undefined && mapping.explanation === undefined) {
        // Check if column 3 looks like short tags vs prose explanation
        const sampleRows = rows.slice(hasHeader ? 1 : 0, 6);
        const looksLikeTags = meta.isAnki || sampleRows.every(r => {
          const val = String(r[2] || '').trim();
          return val.length <= 40 && !/[.!?]$/.test(val);
        });
        if (looksLikeTags) mapping.tags = 2;
        else mapping.explanation = 2;
      }
    } else if (maxCols === 4) {
      mapping.question = 0;
      if (mapping.answer === undefined) mapping.answer = 1;
      if (mapping.explanation === undefined) mapping.explanation = 2;
      if (mapping.tags === undefined) mapping.tags = 3;
    } else if (maxCols >= 5) {
      mapping.question = 0;
      if (mapping.optionA === undefined) mapping.optionA = 1;
      if (mapping.optionB === undefined) mapping.optionB = 2;
      if (mapping.optionC === undefined) mapping.optionC = 3;
      if (mapping.optionD === undefined) mapping.optionD = 4;
      if (maxCols >= 6 && mapping.answer === undefined) mapping.answer = 5;
      if (maxCols >= 7 && mapping.explanation === undefined) mapping.explanation = 6;
      if (maxCols >= 8 && mapping.tags === undefined) mapping.tags = 7;
    }
  }

  const headers = [];
  for (let i = 0; i < maxCols; i++) {
    if (hasHeader && firstRow[i] && firstRow[i].trim()) {
      headers.push(firstRow[i].trim());
    } else if (Array.isArray(meta.columns) && meta.columns[i]) {
      headers.push(meta.columns[i]);
    } else {
      headers.push(`Cột ${i + 1}`);
    }
  }

  return { hasHeader, headers, mapping };
}

/**
 * Extract cloze answers from {{c1::answer::hint}} syntax.
 * @param {string} text
 * @returns {string[]}
 */
function extractClozeAnswers(text) {
  const answers = [];
  const re = /\{\{c\d+::([\s\S]*?)\}\}/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const inner = m[1];
    const sepIdx = inner.indexOf('::');
    const ans = (sepIdx === -1 ? inner : inner.slice(0, sepIdx)).trim();
    if (ans) answers.push(ans);
  }
  return answers;
}

/**
 * Normalize raw cardType cell into canonical type or ''.
 * @param {string} raw
 * @returns {string}
 */
function normalizeCsvCardType(raw) {
  const t = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!t) return '';
  if (t === 'cloze' || t === 'cloze_deletion' || t === 'fill_in_blank') return 'cloze';
  if (t === 'multi_select' || t === 'multiselect' || t === 'multiple_select' || t === 'multi') return 'multi_select';
  if (t === 'short_text' || t === 'shorttext' || t === 'basic' || t === 'text') return 'short_text';
  if (t === 'numeric' || t === 'number' || t === 'num') return 'numeric';
  if (t === 'mcq' || t === 'multiple_choice' || t === 'multiplechoice') return 'multiple_choice';
  return '';
}

/**
 * Strip duplicate "A. " / "B) " prefix from an option string.
 * @param {string} text
 * @returns {string}
 */
function stripOptionPrefix(text) {
  const clean = String(text ?? '').trim();
  const m = clean.match(/^[A-Da-d][\.\)\:]\s+(.*)$/s);
  return m && m[1].trim() ? m[1].trim() : clean;
}

/**
 * Resolve answer string against option letters (A-D) or exact option text.
 * @param {string} rawAnswer
 * @param {Array<{ id: string, text: string }>} rawOptions
 * @returns {number[]}
 */
function resolveOptionIndices(rawAnswer, rawOptions) {
  const ans = String(rawAnswer ?? '').trim();
  if (!ans) return [];
  const letters = ['a', 'b', 'c', 'd'];

  // Single exact text match first (e.g. answer is "Paris" and option B is "Paris")
  const exactIdx = rawOptions.findIndex(o => o.text.trim().toLowerCase() === ans.toLowerCase());
  if (exactIdx !== -1 && !/^[a-d]$/i.test(ans)) {
    return [exactIdx];
  }

  // Split multi-letter tokens like "A, C" or "A;C" or "A|C" or "A C"
  const tokens = ans.split(/[,;|/\s]+/).map(s => s.trim()).filter(Boolean);
  const indices = new Set();
  let allTokensAreValidLetters = tokens.length > 0;

  for (const tok of tokens) {
    const m = tok.match(/^(?:option[\s_-]*)?([a-d])(?:[\.\)\:]?)$/i);
    if (m) {
      const letter = m[1].toLowerCase();
      const idx = rawOptions.findIndex(o => String(o?.id || '').toLowerCase() === letter);
      if (idx !== -1) {
        indices.add(idx);
        continue;
      }
    }
    const numIdx = /^[1-4]$/.test(tok) ? parseInt(tok, 10) - 1 : -1;
    if (numIdx >= 0 && numIdx < rawOptions.length && tokens.length === 1) {
      indices.add(numIdx);
      continue;
    }
    allTokensAreValidLetters = false;
  }

  if (allTokensAreValidLetters && indices.size > 0) {
    return Array.from(indices).sort((a, b) => a - b);
  }

  if (exactIdx !== -1) return [exactIdx];
  return [];
}

/**
 * Parse CSV/TSV/Anki text into TinhMinhLaKey canonical DB_VERSION=3 cards.
 * @param {string} text
 * @param {{
 *   delimiter?: string,
 *   hasHeader?: boolean,
 *   mapping?: Record<string, number>,
 *   stripHtml?: boolean
 * }} [options]
 */
export function parseToCards(text, options = {}) {
  const parsed = parseDelimitedRows(text, { delimiter: options.delimiter });
  const { rows, delimiter, meta } = parsed;
  const parseErrors = Array.isArray(parsed.errors) ? parsed.errors : [];

  if (rows.length === 0) {
    return {
      cards: [],
      errors: parseErrors.slice(),
      warnings: [],
      delimiter,
      headers: [],
      hasHeader: false,
      mapping: {},
      rawRowCount: 0,
      previewRows: [],
      meta
    };
  }

  const detected = detectColumnMapping(rows, meta, { hasHeader: options.hasHeader });
  const hasHeader = detected.hasHeader;
  const headers = detected.headers;
  const mapping = (options.mapping && typeof options.mapping === 'object')
    ? { ...detected.mapping, ...options.mapping }
    : detected.mapping;

  const shouldStripHtml = options.stripHtml !== undefined ? Boolean(options.stripHtml) : Boolean(meta.html);
  const cleanCell = (val) => stripSafeHtml(val, { stripTags: shouldStripHtml });

  const dataRows = hasHeader ? rows.slice(1) : rows;
  const cards = [];
  const errors = [];
  const warnings = [];
  const defaultSource = meta.isAnki ? 'anki' : 'csv';

  dataRows.forEach((row, dataIdx) => {
    const rowNum = (hasHeader ? 2 : 1) + dataIdx;
    const getCol = (role) => {
      const colIdx = mapping[role];
      if (!Number.isInteger(colIdx) || colIdx < 0 || colIdx >= row.length) return '';
      return cleanCell(row[colIdx]);
    };

    const question = getCol('question');
    const answer = getCol('answer');
    const explanation = getCol('explanation');
    const tagsRaw = getCol('tags');
    const explicitType = normalizeCsvCardType(getCol('cardType')) || (
      meta.notetype && /cloze/i.test(meta.notetype) ? 'cloze' : ''
    );

    const optValues = [
      getCol('optionA'),
      getCol('optionB'),
      getCol('optionC'),
      getCol('optionD')
    ].map(stripOptionPrefix);
    const nonEmptyOptCount = optValues.filter(Boolean).length;

    if (!question) {
      errors.push({ row: rowNum, message: `Dòng ${rowNum}: Thiếu nội dung câu hỏi (Question/Front).` });
      return;
    }

    const tags = tagsRaw
      ? tagsRaw.split(/[\s,;]+/).map(t => t.trim()).filter(Boolean)
      : [];
    const topic = tags[0] || meta.deck || 'Chung';

    // 1. Cloze detection ({{c1::...}} or explicit cloze)
    const hasCloze = /\{\{c\d+::[\s\S]*?\}\}/i.test(question);
    if (explicitType === 'cloze' || hasCloze) {
      const clozeAnswers = extractClozeAnswers(question);
      if (clozeAnswers.length === 0 && answer) {
        clozeAnswers.push(answer);
      }
      if (clozeAnswers.length === 0) {
        errors.push({ row: rowNum, message: `Dòng ${rowNum}: Câu Cloze thiếu cú pháp {{c1::đáp án}} hoặc cột Đáp án.` });
        return;
      }
      cards.push({
        type: 'cloze',
        question,
        image: null,
        images: [],
        options: [],
        rawOptions: [],
        answerIndex: -1,
        correct_option_id: null,
        correctOptionId: null,
        cloze_answers: clozeAnswers,
        correct_answer: clozeAnswers.join(' ; '),
        explanation,
        topic,
        tag: topic,
        tags,
        difficulty: 'medium',
        source: defaultSource,
        hasDuplicateOptions: false
      });
      return;
    }

    // 2. MCQ / Multi-Select when at least 2 option columns are non-empty
    if (nonEmptyOptCount >= 2) {
      const letters = ['a', 'b', 'c', 'd'];
      const presentOpts = [];
      for (let i = 0; i < optValues.length; i++) {
        if (optValues[i]) {
          presentOpts.push({ id: letters[i], text: optValues[i], isCorrect: false });
        }
      }
      const matchedIndices = resolveOptionIndices(answer, presentOpts);
      if (matchedIndices.length === 0) {
        const validLetters = presentOpts.map(o => o.id.toUpperCase()).join(', ');
        errors.push({
          row: rowNum,
          message: `Dòng ${rowNum}: Đáp án "${answer || '(trống)'}" không khớp lựa chọn (${validLetters}).`
        });
        return;
      }

      const isMulti = explicitType === 'multi_select' || matchedIndices.length >= 2;
      const displayOptions = presentOpts.map(o => `${o.id.toUpperCase()}. ${o.text}`);
      presentOpts.forEach((o, idx) => {
        o.isCorrect = matchedIndices.includes(idx);
      });
      const firstIdx = matchedIndices[0];
      const firstIdLower = presentOpts[firstIdx].id;

      if (isMulti) {
        const correctIdsUpper = matchedIndices.map(idx => presentOpts[idx].id.toUpperCase());
        cards.push({
          type: 'multi_select',
          question,
          image: null,
          images: [],
          options: displayOptions,
          rawOptions: presentOpts,
          answerIndex: firstIdx,
          correct_option_id: firstIdLower,
          correctOptionId: firstIdLower,
          correct_option_ids: correctIdsUpper,
          correctOptionIds: [...correctIdsUpper],
          explanation,
          topic,
          tag: topic,
          tags,
          difficulty: 'medium',
          source: defaultSource,
          hasDuplicateOptions: false
        });
      } else {
        cards.push({
          type: 'multiple_choice',
          question,
          image: null,
          images: [],
          options: displayOptions,
          rawOptions: presentOpts,
          answerIndex: firstIdx,
          correct_option_id: firstIdLower,
          correctOptionId: firstIdLower,
          explanation,
          topic,
          tag: topic,
          tags,
          difficulty: 'medium',
          source: defaultSource,
          hasDuplicateOptions: false
        });
      }
      return;
    }

    // 3. Numeric or Short-Text (default for 2-col Front/Back)
    if (!answer) {
      errors.push({ row: rowNum, message: `Dòng ${rowNum}: Thiếu đáp án (Back/Answer).` });
      return;
    }

    const finalType = explicitType === 'numeric' ? 'numeric' : 'short_text';
    cards.push({
      type: finalType,
      question,
      image: null,
      images: [],
      options: [],
      rawOptions: [],
      answerIndex: -1,
      correct_option_id: null,
      correctOptionId: null,
      correct_answer: answer,
      explanation,
      topic,
      tag: topic,
      tags,
      difficulty: 'medium',
      source: defaultSource,
      hasDuplicateOptions: false
    });
  });

  if (parseErrors.length > 0) {
    errors.push(...parseErrors);
  }

  if (cards.length === 0 && errors.length === 0 && dataRows.length > 0) {
    warnings.push('Không trích xuất được thẻ hợp lệ nào. Hãy kiểm tra dấu phân cách hoặc ánh xạ cột.');
  }

  return {
    cards,
    errors,
    warnings,
    delimiter,
    headers,
    hasHeader,
    mapping,
    rawRowCount: dataRows.length,
    previewRows: cards.slice(0, 15),
    meta
  };
}

/**
 * Resolve a single stored option identifier (letter/id/index) to its canonical
 * position in the card's options list, checking card.rawOptions[].id FIRST
 * before falling back to object .id or display letter indices.
 * @param {Object} card
 * @param {string | number | null | undefined} rawId
 * @returns {number}
 */
export function resolveCanonicalOptionIndex(card, rawId) {
  if (!card || typeof card !== 'object') return -1;
  const opts = Array.isArray(card.options) && card.options.length > 0
    ? card.options
    : (Array.isArray(card.rawOptions) ? card.rawOptions : []);
  const count = opts.length;
  if (count === 0) return -1;

  if (typeof rawId === 'number' && Number.isInteger(rawId) && rawId >= 0 && rawId < count) {
    return rawId;
  }
  const targetId = String(rawId ?? '').trim().toLowerCase();
  if (!targetId) return -1;

  if (Array.isArray(card.rawOptions)) {
    const rawIdx = card.rawOptions.findIndex(
      (ro, idx) => idx < count && ro && typeof ro === 'object' && ro.id !== undefined && ro.id !== null && String(ro.id).trim().toLowerCase() === targetId
    );
    if (rawIdx !== -1) return rawIdx;
  }

  const objIdx = opts.findIndex(
    (o) => o && typeof o === 'object' && o.id !== undefined && o.id !== null && String(o.id).trim().toLowerCase() === targetId
  );
  if (objIdx !== -1) return objIdx;

  if (/^[a-z]$/.test(targetId)) {
    const letterIdx = targetId.charCodeAt(0) - 97;
    if (letterIdx >= 0 && letterIdx < count) return letterIdx;
  }
  return -1;
}

/**
 * Resolve the canonical single correct option index for a card.
 * @param {Object} card
 * @returns {number}
 */
export function resolveCanonicalCorrectIndex(card) {
  const cType = String(card?.type || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!card || cType === 'numeric' || cType === 'number' || cType === 'short_text' || cType === 'shorttext' || cType === 'cloze' || cType === 'cloze_deletion' || cType === 'fill_in_blank') {
    return -1;
  }
  const opts = Array.isArray(card.options) && card.options.length > 0
    ? card.options
    : (Array.isArray(card.rawOptions) ? card.rawOptions : []);
  if (opts.length === 0) return -1;

  const rawId = card.correct_option_id ?? card.correctOptionId ?? null;
  if (rawId !== null && rawId !== undefined && String(rawId).trim() !== '') {
    const resolved = resolveCanonicalOptionIndex(card, rawId);
    if (resolved !== -1) return resolved;
  }

  if (typeof card.answerIndex === 'number' && Number.isInteger(card.answerIndex) && card.answerIndex >= 0 && card.answerIndex < opts.length) {
    return card.answerIndex;
  }

  if (Array.isArray(card.rawOptions)) {
    const rawCorrect = card.rawOptions.findIndex((ro, idx) => idx < opts.length && ro && ro.isCorrect === true);
    if (rawCorrect !== -1) return rawCorrect;
  }

  return 0;
}

/**
 * Resolve all canonical correct option indices for a card (single or multi-select).
 * @param {Object} card
 * @returns {number[]}
 */
export function resolveCanonicalCorrectIndices(card) {
  const cType = String(card?.type || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!card || cType === 'numeric' || cType === 'number' || cType === 'short_text' || cType === 'shorttext' || cType === 'cloze' || cType === 'cloze_deletion' || cType === 'fill_in_blank') {
    return [];
  }
  const opts = Array.isArray(card.options) && card.options.length > 0
    ? card.options
    : (Array.isArray(card.rawOptions) ? card.rawOptions : []);
  if (opts.length === 0) return [];

  const isMulti = cType === 'multi_select' || cType === 'multiselect' || cType === 'multiple_select';
  if (!isMulti) {
    const singleIdx = resolveCanonicalCorrectIndex(card);
    return singleIdx >= 0 ? [singleIdx] : [];
  }

  const rawIds = Array.isArray(card.correct_option_ids)
    ? card.correct_option_ids
    : (Array.isArray(card.correctOptionIds) ? card.correctOptionIds : []);
  const matched = new Set();
  for (let i = 0; i < rawIds.length; i++) {
    const resolved = resolveCanonicalOptionIndex(card, rawIds[i]);
    if (resolved !== -1) matched.add(resolved);
  }
  if (matched.size === 0 && Array.isArray(card.rawOptions)) {
    card.rawOptions.forEach((ro, idx) => {
      if (ro && ro.isCorrect === true && idx < opts.length) matched.add(idx);
    });
  }
  if (matched.size === 0) {
    const fallbackIdx = resolveCanonicalCorrectIndex(card);
    if (fallbackIdx >= 0 && fallbackIdx < opts.length) matched.add(fallbackIdx);
  }
  return Array.from(matched).sort((a, b) => a - b);
}

if (typeof globalThis !== 'undefined') {
  globalThis.TinhMinhOptionResolver = {
    resolveCanonicalOptionIndex,
    resolveCanonicalCorrectIndex,
    resolveCanonicalCorrectIndices
  };
}

export const CSVAnkiParser = {
  detectDelimiter,
  parseDelimitedRows,
  detectColumnMapping,
  parseToCards,
  stripSafeHtml,
  resolveCanonicalOptionIndex,
  resolveCanonicalCorrectIndex,
  resolveCanonicalCorrectIndices
};

export default CSVAnkiParser;
