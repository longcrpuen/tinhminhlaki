/**
 * TinhMinhLaKey Dedicated Background Web Worker (Part B)
 * Offloads CPU-intensive tasks from the main thread:
 * 1. LMS Moodle Raw Text Parsing
 * 2. SM-2 Spaced Repetition Calculations
 * 3. AI Import JSON Parsing & Validation
 * 4. Heatmap & Statistical Aggregation
 */

// --- 1. LMS TEXT PARSER UTILITIES ---
function cleanRawText(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .replace(/^(\s*(\r?\n))+/, '')
    .replace(/(\r?\n\s*)+$/, '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => {
      if (!line) return false;
      const lower = line.toLowerCase();
      if (lower.startsWith('câu hỏi ') && !lower.includes('?')) return false;
      if (lower.startsWith('hoàn thành')) return false;
      if (/^đạt điểm\s+\d+([,\.]\d+)?\s+trên\s+\d+([,\.]\d+)?/i.test(lower)) return false;
      if (lower.includes('không gắn cờ') || lower.includes('đặt cờ')) return false;
      if (lower.startsWith('đoạn văn câu hỏi')) return false;
      return true;
    })
    .join('\n');
}

function parseLmsQuestions(cleanedText) {
  if (!cleanedText || typeof cleanedText !== 'string') return [];
  const rawBlocks = cleanedText.split(/(?=(?:^|\n)Select one(?::|\s+or\s+more:))/i);
  const questions = [];

  for (let i = 0; i < rawBlocks.length; i++) {
    const block = rawBlocks[i].trim();
    if (!block) continue;

    if (!/^Select one(?::|\s+or\s+more:)/i.test(block)) {
      if (i + 1 < rawBlocks.length) {
        rawBlocks[i + 1] = block + '\n' + rawBlocks[i + 1];
      }
      continue;
    }

    const prevBlock = i > 0 ? rawBlocks[i - 1] : '';
    const prevLines = prevBlock.split('\n').map(l => l.trim()).filter(Boolean);
    let qText = prevLines.length > 0 ? prevLines[prevLines.length - 1] : `Câu hỏi ${questions.length + 1}`;
    qText = qText.replace(/^câu\s+\d+[\.:\s]*/i, '').trim();

    const isMultipleSelect = /^Select one or more:/i.test(block);
    const content = block.replace(/^Select one(?::|\s+or\s+more:)/i, '').trim();
    const lines = content.split('\n').map(l => l.trim()).filter(Boolean);

    const options = [];
    let currentOpt = null;

    for (const line of lines) {
      const optMatch = line.match(/^([a-gA-G])[\.:\s]+(.*)$/);
      if (optMatch) {
        if (currentOpt) options.push(currentOpt);
        currentOpt = {
          id: optMatch[1].toLowerCase(),
          text: (optMatch[2] || '').trim()
        };
      } else if (currentOpt) {
        currentOpt.text += ' ' + line;
      }
    }
    if (currentOpt) options.push(currentOpt);

    const isNumeric = options.length === 0;

    questions.push({
      id: `lms_q_${Date.now()}_${questions.length + 1}`,
      type: isNumeric ? 'numeric' : 'multiple_choice',
      question: qText,
      options: options,
      correct_option_id: null,
      correct_answer: null,
      needs_review: isMultipleSelect,
      reviewReason: isMultipleSelect ? '⚠️ Câu hỏi có nhiều đáp án (Select one or more:), vui lòng kiểm tra lại.' : ''
    });
  }

  return questions;
}

// --- 2. SM-2 SRS ALGORITHM ---
function computeRolloverDueDate(nowMs, intervalDays) {
  const d = new Date(nowMs);
  const daysToAdd = Math.round(intervalDays);
  const studyDayOffset = d.getHours() < 4 ? -1 : 0;
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + studyDayOffset + daysToAdd,
    4, 0, 0, 0
  ).getTime();
}

function calculateSRS(currentSrs = {}, rating = 3, options = {}) {
  const srs = currentSrs && typeof currentSrs === 'object' ? currentSrs : {};
  const opts = options && typeof options === 'object' ? options : {};
  let rep = srs.repetition || 0;
  let interval = srs.interval || 0;
  let ef = srs.easeFactor || 2.5;
  let state = srs.state || 'new';

  const sm2Quality = rating === 1 ? 1 : rating === 2 ? 2 : rating === 3 ? 4 : 5;
  ef = ef + (0.1 - (5 - sm2Quality) * (0.08 + (5 - sm2Quality) * 0.02));
  if (ef < 1.3) ef = 1.3;
  if (rating === 3 && rep >= 2 && ef < 2.5) {
    ef = Math.min(2.5, ef + 0.05);
  }
  ef = Math.round(ef * 100) / 100;

  let nextDueDate;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const shouldFuzz = opts.fuzz !== false;

  if (rating === 1) {
    rep = 0;
    interval = 0;
    nextDueDate = now + 10 * 60 * 1000;
    state = 'learning';
  } else if (rating === 2 && rep === 0) {
    rep = 0;
    interval = 0.5;
    nextDueDate = now + 12 * 60 * 60 * 1000;
    state = 'learning';
  } else {
    if (rating === 2) {
      interval = Math.max(1, Math.max(Math.floor(interval) + 1, Math.round(interval * 1.2)));
    } else if (rep === 0) {
      interval = rating === 4 ? 4 : 1;
      rep = 1;
    } else if (rep === 1) {
      interval = rating === 4 ? 6 : 3;
      rep = 2;
    } else {
      const bonus = rating === 4 ? 1.3 : 1.0;
      interval = Math.max(1, Math.max(Math.floor(interval) + 1, Math.round(interval * ef * bonus)));
      rep += 1;
    }

    if (shouldFuzz && interval >= 7) {
      interval = Math.max(7, Math.round(interval * (0.95 + Math.random() * 0.1)));
    }
    nextDueDate = computeRolloverDueDate(now, interval);
    state = interval >= 21 ? 'mastered' : 'review';
  }

  return {
    repetition: rep,
    interval: interval,
    easeFactor: ef,
    dueDate: nextDueDate,
    state: state
  };
}

// --- 3. STATISTICAL AGGREGATION ---
function computeStatsData(cards = [], logs = [], allLogStats = null) {
  const states = { new: 0, learning: 0, review: 0, mastered: 0 };
  const topicMap = {};
  const subjectMap = {};
  const now = Date.now();

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const s = c.srs?.state || 'new';
    states[s] = (states[s] || 0) + 1;

    // Topic aggregation
    const topic = (c.topic || c.tag || 'Chung').trim();
    if (!topicMap[topic]) {
      topicMap[topic] = { topic, total: 0, reviewed: 0, correct: 0, incorrect: 0 };
    }
    topicMap[topic].total++;
    if (c.stats?.reviewsCount > 0) topicMap[topic].reviewed++;
    topicMap[topic].correct += (c.stats?.correctCount || 0);
    topicMap[topic].incorrect += (c.stats?.incorrectCount || 0);

    // Subject aggregation
    const subjId = c.subjectId || 'subj_unassigned';
    if (!subjectMap[subjId]) {
      subjectMap[subjId] = { totalCards: 0, dueCards: 0, reviewsCount: 0, correctCount: 0, incorrectCount: 0 };
    }
    subjectMap[subjId].totalCards++;
    if (!c.srs?.dueDate || c.srs.dueDate <= now) subjectMap[subjId].dueCards++;
    if (c.stats) {
      subjectMap[subjId].reviewsCount += (c.stats.reviewsCount || 0);
      subjectMap[subjId].correctCount += (c.stats.correctCount || 0);
      subjectMap[subjId].incorrectCount += (c.stats.incorrectCount || 0);
    }
  }

  // Logs aggregation for heatmap
  const heatmapMap = {};
  for (let i = 0; i < logs.length; i++) {
    const l = logs[i];
    if (!l.timestamp) continue;
    const d = new Date(l.timestamp);
    const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    heatmapMap[dateKey] = (heatmapMap[dateKey] || 0) + 1;
  }

  const hasAllLogStats = allLogStats && Number.isFinite(allLogStats.totalReviews);
  const totalReviews = hasAllLogStats ? allLogStats.totalReviews : logs.length;
  const correctReviews = hasAllLogStats
    ? (Number.isFinite(allLogStats.correctReviews) ? allLogStats.correctReviews : 0)
    : logs.filter(l => l.isCorrect).length;
  const accPct = totalReviews > 0 ? Math.round((correctReviews / totalReviews) * 100) : 0;

  return {
    states,
    totalReviews,
    correctReviews,
    accPct,
    topicStats: Object.values(topicMap),
    subjectStats: subjectMap,
    heatmapMap
  };
}

// --- 3B. OFF-THREAD KATEX BATCH RENDERER (Wave D3) ---
const _workerKatexCache = new Map();
const _workerRichTextCache = new Map();
let _workerKatexLoadAttempted = false;
let _workerKatexEngine = null;

function _ensureWorkerKatex() {
  if (_workerKatexEngine && typeof _workerKatexEngine.renderToString === 'function') {
    return _workerKatexEngine;
  }
  const existing = (typeof katex !== 'undefined' && katex && typeof katex.renderToString === 'function')
    ? katex
    : (typeof self !== 'undefined' && self.katex && typeof self.katex.renderToString === 'function' ? self.katex : null);
  if (existing) {
    _workerKatexEngine = existing;
    return _workerKatexEngine;
  }
  if (_workerKatexLoadAttempted) return null;
  _workerKatexLoadAttempted = true;
  if (typeof importScripts === 'function') {
    try {
      importScripts('../lib/katex/katex.min.js');
      const loaded = (typeof katex !== 'undefined' && katex && typeof katex.renderToString === 'function')
        ? katex
        : (typeof self !== 'undefined' && self.katex && typeof self.katex.renderToString === 'function' ? self.katex : null);
      if (loaded) {
        _workerKatexEngine = loaded;
        return _workerKatexEngine;
      }
    } catch (_) {
      return null;
    }
  }
  return null;
}

function _wEscapeHtml(str) {
  if (str === null || str === undefined || str === false) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function _wStripCitationArtifacts(text) {
  if (!text || (typeof text === 'string' && text.indexOf('[') === -1 && text.indexOf('【') === -1)) {
    return text || '';
  }
  if (typeof text !== 'string') return text || '';
  return text
    .replace(/\[\s*cite(?:_start|_end)?\s*(?::[^\]]*)?\]/gi, '')
    .replace(/【[^】]*】/g, '')
    .replace(/\s+([.,;:?!])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function _wMakeNonce() {
  if (typeof crypto !== 'undefined') {
    if (typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '');
    }
    if (typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(4);
      crypto.getRandomValues(buf);
      return Array.from(buf, n => n.toString(16).padStart(8, '0')).join('');
    }
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`.replace(/[^a-zA-Z0-9]/g, '');
}

function _wNormalizeKatexLineBreaks(code) {
  if (typeof code !== 'string' || !code) return code || '';
  if (/^\s*\\begin\{(?:align\*?|aligned|gather\*?|gathered|eqnarray\*?|multline\*?|split)\}/i.test(code)) {
    return code;
  }

  const normalized = code.replace(/\\(to|rightarrow)\s*\\(min|max)\b/g, '\\$1\\nobreak\\$2');
  if (!normalized.includes(',')) return normalized;

  let out = '';
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let envDepth = 0;
  const len = normalized.length;

  const readDelimEnd = (startIdx) => {
    let j = startIdx;
    while (j < len && (normalized[j] === ' ' || normalized[j] === '\t')) j++;
    if (j >= len) return j;
    if (normalized[j] === '\\') {
      j++;
      if (j < len && /[a-zA-Z]/.test(normalized[j])) {
        while (j < len && /[a-zA-Z]/.test(normalized[j])) j++;
      } else if (j < len) {
        j++;
      }
    } else {
      j++;
    }
    return j;
  };

  for (let i = 0; i < len; ) {
    const ch = normalized[i];
    if (ch === '\\') {
      if (normalized.startsWith('\\begin{', i)) {
        const closeIdx = normalized.indexOf('}', i + 7);
        if (closeIdx !== -1) {
          out += normalized.slice(i, closeIdx + 1);
          envDepth++;
          i = closeIdx + 1;
          continue;
        }
      }
      if (normalized.startsWith('\\end{', i)) {
        const closeIdx = normalized.indexOf('}', i + 5);
        if (closeIdx !== -1) {
          out += normalized.slice(i, closeIdx + 1);
          envDepth = Math.max(0, envDepth - 1);
          i = closeIdx + 1;
          continue;
        }
      }
      if (normalized.startsWith('\\left', i) && (i + 5 >= len || !/[a-zA-Z]/.test(normalized[i + 5]))) {
        const j = readDelimEnd(i + 5);
        out += normalized.slice(i, j);
        envDepth++;
        i = j;
        continue;
      }
      if (normalized.startsWith('\\right', i) && (i + 6 >= len || !/[a-zA-Z]/.test(normalized[i + 6]))) {
        const j = readDelimEnd(i + 6);
        out += normalized.slice(i, j);
        envDepth = Math.max(0, envDepth - 1);
        i = j;
        continue;
      }
      if (i + 1 < len && !/[a-zA-Z]/.test(normalized[i + 1])) {
        out += normalized[i] + normalized[i + 1];
        i += 2;
        continue;
      }
      let j = i + 1;
      while (j < len && /[a-zA-Z]/.test(normalized[j])) j++;
      out += normalized.slice(i, j);
      i = j;
      continue;
    }

    if (ch === '{') { braceDepth++; out += ch; i++; continue; }
    if (ch === '}') { braceDepth = Math.max(0, braceDepth - 1); out += ch; i++; continue; }
    if (ch === '(') { parenDepth++; out += ch; i++; continue; }
    if (ch === ')') { parenDepth = Math.max(0, parenDepth - 1); out += ch; i++; continue; }
    if (ch === '[') { bracketDepth++; out += ch; i++; continue; }
    if (ch === ']') { bracketDepth = Math.max(0, bracketDepth - 1); out += ch; i++; continue; }

    if (ch === ',') {
      out += ch;
      if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0 && envDepth === 0) {
        const isDecimal = i > 0 && /\d/.test(normalized[i - 1]) && i + 1 < len && /\d/.test(normalized[i + 1]);
        const hasBreakCmd = /^\s*\\(?:allowbreak|nobreak)\b/.test(normalized.slice(i + 1));
        if (!isDecimal && !hasBreakCmd) {
          out += '\\allowbreak';
        }
      }
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function _wRenderMathCode(rawMathCode, isBlock, katexEngine) {
  let code = String(rawMathCode || '')
    .replace(/\x09heta/g, '\\theta')
    .replace(/\x0crac/g, '\\frac')
    .replace(/\x08eta/g, '\\beta')
    .replace(/\x0dho/g, '\\rho')
    .replace(/\\frac\{/g, '\\dfrac{')
    .replace(/@@@MS_ESCAPED_DOLLAR@@@/g, '\\$')
    .replace(/(^|[^\\])%/g, '$1\\%');
  if (!isBlock) {
    code = _wNormalizeKatexLineBreaks(code);
  }

  if (!katexEngine || typeof katexEngine.renderToString !== 'function') {
    return `<span class="katex-inline-wrap inline-block align-middle mx-1 font-mono">${_wEscapeHtml(code)}</span>`;
  }

  try {
    const cacheKey = (isBlock ? 'B:' : 'I:') + code;
    let rendered = null;
    if (_workerKatexCache.has(cacheKey)) {
      rendered = _workerKatexCache.get(cacheKey);
    } else {
      rendered = katexEngine.renderToString(code, {
        displayMode: isBlock,
        throwOnError: false,
        maxSize: 50,
        maxExpand: 100,
        trust: false
      });
      if (_workerKatexCache.size >= 2500) {
        const firstKey = _workerKatexCache.keys().next().value;
        _workerKatexCache.delete(firstKey);
      }
      _workerKatexCache.set(cacheKey, rendered);
    }
    return isBlock
      ? `<div class="katex-display-wrap overflow-x-auto">${rendered}</div>`
      : `<span class="katex-inline-wrap inline-block align-middle mx-1">${rendered}</span>`;
  } catch (_) {
    return `<span class="katex-inline-wrap inline-block align-middle mx-1 font-mono">${_wEscapeHtml(code)}</span>`;
  }
}

function _wRenderLatexText(text, katexEngine) {
  if (text === null || text === undefined) return '';
  let str = _wStripCitationArtifacts(String(text));
  if (!str.trim()) return '';
  if (str.includes('```') || str.includes('`') || (str.includes('|') && /\|[ \t]*:?-{2,}:?[ \t]*\|/.test(str))) {
    return _wRenderRichText(text, katexEngine);
  }
  const nonce = _wMakeNonce();
  const dollarToken = `@@@MS_${nonce}_DOLLAR@@@`;
  str = str.replace(/(?<!\\)\\\$/g, dollarToken);
  if (str.indexOf('$') === -1 && str.indexOf('\\(') === -1 && str.indexOf('\\[') === -1) {
    if (str.indexOf('**') !== -1) {
      return _wEscapeHtml(str).replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>').split(dollarToken).join('$');
    }
    return _wEscapeHtml(str).split(dollarToken).join('$');
  }
  str = str.replace(/\x09heta/g, '\\theta')
    .replace(/\x0crac/g, '\\frac')
    .replace(/\x08eta/g, '\\beta')
    .replace(/\x0dho/g, '\\rho');

  const mathRegex = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]+?\$)/g;
  const parts = [];
  let lastIdx = 0;
  let match;
  while ((match = mathRegex.exec(str)) !== null) {
    if (match.index > lastIdx) parts.push({ type: 'text', content: str.slice(lastIdx, match.index) });
    parts.push({ type: 'math', raw: match[0] });
    lastIdx = mathRegex.lastIndex;
  }
  if (lastIdx < str.length) parts.push({ type: 'text', content: str.slice(lastIdx) });

  return parts.map((p) => {
    if (p.type === 'text') {
      return _wEscapeHtml(p.content).replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>').split(dollarToken).join('$');
    }
    let isBlock = false;
    let code = p.raw;
    if (code.startsWith('$$') && code.endsWith('$$')) { isBlock = true; code = code.slice(2, -2); }
    else if (code.startsWith('\\[') && code.endsWith('\\]')) { isBlock = true; code = code.slice(2, -2); }
    else if (code.startsWith('\\(') && code.endsWith('\\)')) { isBlock = false; code = code.slice(2, -2); }
    else if (code.startsWith('$') && code.endsWith('$')) { isBlock = false; code = code.slice(1, -1); }
    code = code.replace(/\x09heta/g, '\\theta')
      .replace(/\x0crac/g, '\\frac')
      .replace(/\x08eta/g, '\\beta')
      .replace(/\x0dho/g, '\\rho')
      .replace(/\\frac\{/g, '\\dfrac{')
      .split(dollarToken).join('\\$')
      .replace(/(^|[^\\])%/g, '$1\\%')
      .trim();
    return _wRenderMathCode(code, isBlock, katexEngine);
  }).join('').split(dollarToken).join('$');
}

function _wRenderTableCell(cellText, katexEngine) {
  if (!cellText) return '';
  const nonce = _wMakeNonce();
  const inlineCodes = [];
  const str = cellText.replace(/`([^`\r\n]+)`/g, (_, inline) => {
    const idx = inlineCodes.length;
    inlineCodes.push(`<code class="inline-code">${_wEscapeHtml(inline)}</code>`);
    return `@@@MS_${nonce}_INLINE_CODE_${idx}@@@`;
  });
  let rendered = _wRenderLatexText(str, katexEngine);
  inlineCodes.forEach((cHtml, idx) => {
    rendered = rendered.replace(`@@@MS_${nonce}_INLINE_CODE_${idx}@@@`, () => cHtml);
  });
  return rendered;
}

function _wRenderMarkdownTable(tableStr, katexEngine) {
  if (!tableStr) return null;
  const lines = tableStr.trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  let delimIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+[ \t]*\|?$/.test(lines[i])) {
      delimIdx = i;
      break;
    }
  }
  if (delimIdx === -1) return null;
  const parseRow = (rowStr) => {
    let clean = rowStr.trim();
    if (clean.startsWith('|')) clean = clean.slice(1);
    if (clean.endsWith('|')) clean = clean.slice(0, -1);
    clean = clean.replace(/\\\|/g, '@@@ESCAPED_PIPE@@@');
    return clean.split('|').map(c => c.replace(/@@@ESCAPED_PIPE@@@/g, '|').trim());
  };
  const alignments = parseRow(lines[delimIdx]).map(c => {
    const left = c.startsWith(':');
    const right = c.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return '';
  });
  const headers = delimIdx > 0 ? lines.slice(0, delimIdx).map(parseRow) : [];
  const bodyRows = lines.slice(delimIdx + 1).map(parseRow);
  let html = '<div class="table-scroll"><table class="md-table">';
  if (headers.length > 0) {
    html += '<thead>';
    headers.forEach(hRow => {
      html += '<tr>';
      hRow.forEach((cell, idx) => {
        const align = alignments[idx] ? ` style="text-align: ${alignments[idx]};"` : '';
        html += `<th${align}>${_wRenderTableCell(cell, katexEngine)}</th>`;
      });
      html += '</tr>';
    });
    html += '</thead>';
  }
  if (bodyRows.length > 0) {
    html += '<tbody>';
    bodyRows.forEach(bRow => {
      if (bRow.length === 1 && !bRow[0]) return;
      html += '<tr>';
      bRow.forEach((cell, idx) => {
        const align = alignments[idx] ? ` style="text-align: ${alignments[idx]};"` : '';
        html += `<td${align}>${_wRenderTableCell(cell, katexEngine)}</td>`;
      });
      html += '</tr>';
    });
    html += '</tbody>';
  }
  html += '</table></div>';
  return html;
}

function _wRenderRichText(text, katexEngine) {
  if (text === null || text === undefined) return '';
  let str = _wStripCitationArtifacts(String(text));
  if (!str.trim()) return '';

  const cacheKey = 'RT:' + str;
  if (_workerRichTextCache.has(cacheKey)) {
    return _workerRichTextCache.get(cacheKey);
  }

  const nonce = _wMakeNonce();
  const dollarToken = `@@@MS_${nonce}_DOLLAR@@@`;
  const tokenMap = new Map();
  const makeToken = (kind, html) => {
    const token = `@@@MS_${nonce}_${kind}_${tokenMap.size}@@@`;
    tokenMap.set(token, html);
    return token;
  };

  str = str.replace(/(?<!\\)\\\$/g, dollarToken);
  str = str.replace(/```([a-zA-Z0-9_\-]+)?\s*[\r\n]([\s\S]*?)```/g, (match, lang, code) => {
    const cleanCode = code.replace(/\r?\n$/, '').split(dollarToken).join('\\$');
    const safeCode = _wEscapeHtml(cleanCode);
    const langAttr = lang ? ` data-lang="${_wEscapeHtml(lang)}" class="language-${_wEscapeHtml(lang)}"` : '';
    return `\n${makeToken('BLOCK', `<pre class="code-block"${langAttr}><code>${safeCode}</code></pre>`)}\n`;
  });
  str = str.replace(/```([\s\S]*?)```/g, (match, code) => {
    const safeCode = _wEscapeHtml(code.trim().split(dollarToken).join('\\$'));
    return `\n${makeToken('BLOCK', `<pre class="code-block"><code>${safeCode}</code></pre>`)}\n`;
  });
  const tableRegex = /((?:^[ \t]*\|?[^\r\n|]+\|[^\r\n]*\|?[ \t]*\r?\n)+^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+[ \t]*\|?[ \t]*(?:\r?\n^[ \t]*\|?[^\r\n|]+\|[^\r\n]*\|?[ \t]*)*)/gm;
  str = str.replace(tableRegex, (match) => {
    const tableHtml = _wRenderMarkdownTable(match.split(dollarToken).join('\\$'), katexEngine);
    if (!tableHtml) return match;
    return `\n${makeToken('BLOCK', tableHtml)}\n`;
  });
  str = str.replace(/`([^`\r\n]+)`/g, (match, inline) => {
    const safeInline = _wEscapeHtml(inline.split(dollarToken).join('\\$'));
    return makeToken('INLINE', `<code class="inline-code">${safeInline}</code>`);
  });

  const mathRegex = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]+?\$)/g;
  str = str.replace(mathRegex, (match) => {
    let isBlock = false;
    let code = match;
    if (code.startsWith('$$') && code.endsWith('$$')) { isBlock = true; code = code.slice(2, -2); }
    else if (code.startsWith('\\[') && code.endsWith('\\]')) { isBlock = true; code = code.slice(2, -2); }
    else if (code.startsWith('\\(') && code.endsWith('\\)')) { isBlock = false; code = code.slice(2, -2); }
    else if (code.startsWith('$') && code.endsWith('$')) { isBlock = false; code = code.slice(1, -1); }
    const renderedHtml = _wRenderMathCode(code.split(dollarToken).join('\\$').trim(), isBlock, katexEngine);
    return isBlock ? `\n${makeToken('BLOCK', renderedHtml)}\n` : makeToken('INLINE', renderedHtml);
  });

  const tokenRegex = new RegExp(`(@@@MS_${nonce}_(?:BLOCK|INLINE)_\\d+@@@)`, 'g');
  const segments = str.split(tokenRegex);
  let processed = segments.map(seg => (
    tokenMap.has(seg) ? seg : _wEscapeHtml(seg).replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>')
  )).join('');

  const blockWrapRe = new RegExp(`(?:\\r?\\n)*(@@@MS_${nonce}_BLOCK_\\d+@@@)(?:\\r?\\n)*`, 'g');
  processed = processed.replace(blockWrapRe, '\n$1\n');
  processed = processed.replace(/\r?\n/g, '<br>');
  processed = processed.replace(new RegExp(`(?:<br\\s*\\/?>)+(@@@MS_${nonce}_BLOCK_\\d+@@@)`, 'gi'), '$1');
  processed = processed.replace(new RegExp(`(@@@MS_${nonce}_BLOCK_\\d+@@@)(?:<br\\s*\\/?>)+`, 'gi'), '$1');

  const entries = Array.from(tokenMap.entries());
  for (let i = entries.length - 1; i >= 0; i--) {
    const [token, html] = entries[i];
    processed = processed.replace(token, () => html);
  }
  processed = processed.split(dollarToken).join('$');

  if (_workerRichTextCache.size >= 2000) {
    const firstKey = _workerRichTextCache.keys().next().value;
    _workerRichTextCache.delete(firstKey);
  }
  _workerRichTextCache.set(cacheKey, processed);
  return processed;
}

function _wExtractCleanOptionText(rawOpt) {
  if (rawOpt === null || rawOpt === undefined) return '';
  let text = (typeof rawOpt === 'object')
    ? String(rawOpt.text ?? rawOpt.content ?? rawOpt.value ?? '').trim()
    : String(rawOpt).trim();
  const prefixMatch = text.match(/^(?:[A-Da-d])[\.\)\:]\s+(.*)$/s);
  if (prefixMatch && prefixMatch[1].trim().length > 0) {
    text = prefixMatch[1].trim();
  }
  return text;
}

function renderKatexBatch(payload = {}) {
  const katexEngine = _ensureWorkerKatex();
  if (!katexEngine) {
    return { katexAvailable: false, entries: [], htmls: [] };
  }

  const rawTexts = [];
  if (Array.isArray(payload.texts)) {
    for (let i = 0; i < payload.texts.length; i++) {
      const t = payload.texts[i];
      if (t !== null && t !== undefined) rawTexts.push({ key: String(t), text: String(t) });
    }
  } else if (Array.isArray(payload.items)) {
    for (let i = 0; i < payload.items.length; i++) {
      const item = payload.items[i];
      if (item && item.text !== null && item.text !== undefined) {
        rawTexts.push({ key: String(item.key ?? item.text), text: String(item.text) });
      }
    }
  } else if (Array.isArray(payload.cards)) {
    const seen = new Set();
    const pushUnique = (txt) => {
      if (txt === null || txt === undefined) return;
      const s = String(txt);
      if (!s.trim() || seen.has(s)) return;
      seen.add(s);
      rawTexts.push({ key: s, text: s });
    };
    for (let i = 0; i < payload.cards.length; i++) {
      const c = payload.cards[i];
      if (!c) continue;
      pushUnique(c.question);
      const opts = Array.isArray(c.options) ? c.options : [];
      for (let j = 0; j < opts.length; j++) {
        const ro = Array.isArray(c.rawOptions) && c.rawOptions[j] !== undefined ? c.rawOptions[j] : opts[j];
        const clean = _wExtractCleanOptionText(ro);
        if (clean) pushUnique(clean);
      }
      if (c.explanation) pushUnique(c.explanation);
    }
  }

  const entries = new Array(rawTexts.length);
  const htmls = new Array(rawTexts.length);
  for (let i = 0; i < rawTexts.length; i++) {
    const item = rawTexts[i];
    const html = _wRenderRichText(item.text, katexEngine);
    htmls[i] = html;
    entries[i] = { key: item.key, html };
  }

  return { katexAvailable: true, entries, htmls };
}

// --- 4. MESSAGE DISPATCHER ---
if (typeof self !== 'undefined') {
  self.onmessage = function (e) {
  const { id, action, payload } = e.data || {};

  try {
    let result = null;

    switch (action) {
      case 'PARSE_LMS': {
        let qs = null;
        try {
          if (typeof LMSParser === 'undefined' && typeof importScripts === 'function') {
            importScripts('./parser.js');
          }
          if (typeof LMSParser !== 'undefined' && typeof LMSParser.parse === 'function') {
            qs = LMSParser.parse(payload.rawText || '');
          }
        } catch (_) {}
        if (!qs) {
          const cleaned = cleanRawText(payload.rawText || '');
          qs = parseLmsQuestions(cleaned);
        }
        result = Array.isArray(qs) ? qs : (qs?.questions || []);
        break;
      }
      case 'PARSE_AI_JSON': {
        let res = null;
        try {
          if (typeof AIParser === 'undefined' && typeof importScripts === 'function') {
            importScripts('./parser.js');
          }
          if (typeof AIParser !== 'undefined' && typeof AIParser.parse === 'function') {
            res = AIParser.parse(payload.rawInput || '');
          }
        } catch (_) {}
        result = res;
        break;
      }
      case 'CALCULATE_SRS': {
        result = calculateSRS(payload.currentSrs, payload.rating, payload.options);
        break;
      }
      case 'COMPUTE_STATS': {
        result = computeStatsData(payload.cards || [], payload.logs || [], payload.allLogStats || null);
        break;
      }
      case 'RENDER_KATEX_BATCH':
      case 'RENDER_BANK_BATCH': {
        result = renderKatexBatch(payload || {});
        break;
      }
      default:
        throw new Error(`Unknown Worker action: ${action}`);
    }

    self.postMessage({ id, success: true, result });
  } catch (err) {
    self.postMessage({ id, success: false, error: err.message || String(err) });
  }
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    cleanRawText,
    parseLmsQuestions,
    computeRolloverDueDate,
    calculateSRS,
    computeStatsData,
    renderKatexBatch,
    _wRenderRichText
  };
}
