function _normalizeMathSegment(tex) {
  return String(tex || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s+(\\[a-zA-Z]+)/g, '$1')
    .replace(/\s*([=+\-*/^_,(){}[\]])\s*/g, '$1');
}

function _extractMathAndTokens(rawText) {
  let text = String(rawText || '').normalize('NFC').replace(/\r\n/g, '\n');
  const mathTokens = [];
  const stash = (prefix, body, suffix) => {
    const normBody = _normalizeMathSegment(body);
    const token = `${prefix}${normBody}${suffix}`;
    const idx = mathTokens.length;
    mathTokens.push(token);
    return ` \uE000M${idx}\uE001 `;
  };

  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_, b) => stash('$$', b, '$$'));
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_, b) => stash('\\[', b, '\\]'));
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_, b) => stash('\\(', b, '\\)'));
  text = text.replace(/(?<!\\)\$(?!\$)([^\n$]+?)(?<!\\)\$/g, (_, b) => stash('$', b, '$'));

  return { text, mathTokens };
}

export function normalizeQuestionStem(rawText) {
  if (rawText === null || rawText === undefined) return '';
  let input = String(rawText);
  if (/\{\{c\d+::[\s\S]*?\}\}/i.test(input)) {
    input = input.replace(/\{\{c\d+::[\s\S]*?\}\}/gi, ' __CLOZE_BLANK__ ');
  }
  const { text: stashed, mathTokens } = _extractMathAndTokens(input);

  let text = stashed.trim();
  const leadingNumberRe = /^(?:\s*(?:(?:câu|cau|question|bài|bai|q)\s*#?\s*\d+\s*[:.)\-–—]?|\(?\d+\)?\s*[:.)\-–—]))+\s*/i;
  let prev = null;
  while (text && text !== prev) {
    prev = text;
    text = text.replace(leadingNumberRe, '');
  }

  text = text
    .toLowerCase()
    .replace(/[.,;:!?'"“”‘’()[\]{}…–—\-/\\|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (mathTokens.length > 0) {
    text = text
      .replace(/\uE000m(\d+)\uE001/g, (_, idx) => mathTokens[Number(idx)] || '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return text;
}

const _LATEX_SYMBOL_MAP = {
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  Rightarrow: '⇒',
  Leftrightarrow: '⇔',
  infty: '∞',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  pm: '±',
  mp: '∓',
  times: '×',
  cdot: '·',
  div: '÷',
  pi: 'π',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  Delta: 'Δ',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  sigma: 'σ',
  omega: 'ω',
  Omega: 'Ω',
  sum: '∑',
  prod: '∏',
  int: '∫',
  partial: '∂',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  forall: '∀',
  exists: '∃',
  emptyset: '∅',
  circ: '°',
  degree: '°'
};

// Lightweight plain-text preview formatter for the left master list & search index (never mutates card data)
export function formatDedupPlainText(rawText, maxLength = 180) {
  if (rawText === null || rawText === undefined) return '';
  let text = String(rawText)
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\n+/g, ' ');

  // Strip LaTeX math delimiters while preserving inner content
  text = text
    .replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ')
    .replace(/\\\[([\s\S]*?)\\\]/g, ' $1 ')
    .replace(/\\\(([\s\S]*?)\\\)/g, ' $1 ')
    .replace(/(?<!\\)\$(?!\$)([^\n$]+?)(?<!\\)\$/g, ' $1 ')
    .replace(/\\\$/g, '$');

  // Unwrap fractions & roots (up to 3 nesting levels)
  for (let pass = 0; pass < 3; pass++) {
    const next = text
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
      .replace(/\\sqrt\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/g, '√($2)')
      .replace(/\\(?:mathbb|mathbf|mathrm|mathit|mathcal|mathsf|mathtt|text|textbf|textit|textrm|operatorname|overline|underline|hat|vec|bar|tilde)\s*\{([^{}]*)\}/g, '$1');
    if (next === text) break;
    text = next;
  }

  // Strip layout/spacing macros and convert common symbols
  text = text
    .replace(/\\(?:left|right|big|Big|bigg|Bigg|displaystyle|textstyle|limits|nolimits)\b/g, ' ')
    .replace(/\\(?:quad|qquad|,|;|:|!|\\)/g, ' ')
    .replace(/\\([a-zA-Z]+)/g, (_, cmd) => (_LATEX_SYMBOL_MAP[cmd] !== undefined ? ` ${_LATEX_SYMBOL_MAP[cmd]} ` : ` ${cmd} `))
    .replace(/[{}]/g, '')
    .replace(/\$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (maxLength > 0 && text.length > maxLength) {
    return `${text.slice(0, maxLength - 1).trimEnd()}…`;
  }
  return text;
}

function _foldSearchText(rawText) {
  const lower = String(rawText || '').toLowerCase();
  const folded = lower
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  return `${lower} ${folded}`;
}

export function scoreCardForKeep(card) {
  if (!card || typeof card !== 'object') {
    return { score: 0, progressScore: 0, isBookmarked: false, hasImages: false, hasExplanation: false, timestamp: 0 };
  }
  const rep = Number(card.srs?.repetition) || 0;
  const interval = Number(card.srs?.interval) || 0;
  const reviews = Number(card.stats?.reviewsCount) || 0;
  const correct = Number(card.stats?.correctCount) || 0;
  const progressScore = rep * 100 + interval * 20 + reviews * 10 + correct * 5;

  const isBookmarked = Boolean(
    (typeof card.bookmarked === 'boolean' && card.bookmarked) ||
    (typeof card.isBookmarked === 'boolean' && card.isBookmarked) ||
    (typeof card.bookmarked === 'object' && card.bookmarked !== null && (card.bookmarked.isBookmarked || card.bookmarked.bookmarked))
  );
  const bookmarkScore = isBookmarked ? 1000 : 0;

  const hasImages = Boolean(
    (typeof card.image === 'string' && card.image.trim()) ||
    (Array.isArray(card.images) && card.images.some(img => typeof img === 'string' && img.trim())) ||
    (Array.isArray(card.rawOptions) && card.rawOptions.some(o => o && typeof o === 'object' && typeof o.image === 'string' && o.image.trim())) ||
    (Array.isArray(card.options) && card.options.some(o => o && typeof o === 'object' && typeof o.image === 'string' && o.image.trim()))
  );
  const imageScore = hasImages ? 50 : 0;

  const hasExplanation = Boolean(typeof card.explanation === 'string' && card.explanation.trim().length > 0);
  const explanationScore = hasExplanation ? 40 : 0;

  const timestamp = Math.max(
    Number(card.updatedAt) || 0,
    Number(card.createdAt) || 0,
    Number(card.stats?.lastReviewed) || 0
  );

  return {
    score: progressScore + bookmarkScore + imageScore + explanationScore,
    progressScore,
    isBookmarked,
    hasImages,
    hasExplanation,
    timestamp
  };
}

function _stripOptionLetterPrefix(rawText) {
  const text = String(rawText ?? '').trim();
  const prefixMatch = text.match(/^(?:[A-Ga-g])[\.\)\:]\s+(.*)$/s);
  if (prefixMatch && prefixMatch[1].trim().length > 0) {
    return prefixMatch[1].trim();
  }
  return text;
}

function _normalizeOptionText(rawText) {
  if (rawText === null || rawText === undefined) return '';
  const stripped = _stripOptionLetterPrefix(rawText);
  if (!stripped) return '';
  const { text: stashed, mathTokens } = _extractMathAndTokens(stripped);

  // Preserve numeric signs, decimals, fractions, and comparison operators while normalizing case & cosmetic punctuation
  let text = stashed
    .toLowerCase()
    .replace(/["'“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:!?…]+$/g, '')
    .trim();

  if (mathTokens.length > 0) {
    text = text
      .replace(/\uE000m(\d+)\uE001/g, (_, idx) => mathTokens[Number(idx)] || '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return text;
}

export function parseCardAnswers(card) {
  if (!card || typeof card !== 'object') {
    return { type: 'mcq', options: [], correctIndex: -1, correctIndices: [], correctAnswerText: '', clozeAnswers: [] };
  }
  const rawType = String(card.type || '').trim().toLowerCase();
  if (rawType === 'numeric') {
    return {
      type: 'numeric',
      options: [],
      correctIndex: -1,
      correctIndices: [],
      correctAnswerText: String(card.correct_answer ?? '').trim(),
      clozeAnswers: []
    };
  }
  if (rawType === 'short_text') {
    return {
      type: 'short_text',
      options: [],
      correctIndex: -1,
      correctIndices: [],
      correctAnswerText: String(card.correct_answer ?? '').trim(),
      clozeAnswers: []
    };
  }
  if (rawType === 'cloze') {
    let blanks = Array.isArray(card.cloze_answers) ? card.cloze_answers.map(a => String(a ?? '').trim()).filter(Boolean) : [];
    if (blanks.length === 0 && typeof card.question === 'string') {
      const re = /\{\{c\d+::([\s\S]*?)\}\}/gi;
      let m;
      while ((m = re.exec(card.question)) !== null) {
        const inner = m[1];
        const sep = inner.indexOf('::');
        const ans = (sep === -1 ? inner : inner.slice(0, sep)).trim();
        if (ans) blanks.push(ans);
      }
    }
    if (blanks.length === 0 && card.correct_answer) {
      blanks = [String(card.correct_answer).trim()];
    }
    return {
      type: 'cloze',
      options: [],
      correctIndex: -1,
      correctIndices: [],
      correctAnswerText: blanks.join(' | '),
      clozeAnswers: blanks
    };
  }

  const rawOpts = Array.isArray(card.rawOptions) ? card.rawOptions : [];
  const opts = Array.isArray(card.options) ? card.options : [];
  const count = Math.max(rawOpts.length, opts.length);
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const normalizedOptions = [];

  for (let i = 0; i < count; i++) {
    const ro = rawOpts[i];
    const o = opts[i];
    const roText = ro === undefined || ro === null
      ? ''
      : (typeof ro === 'object' ? String(ro.text ?? ro.content ?? ro.value ?? '').trim() : String(ro).trim());
    const oText = o === undefined || o === null
      ? ''
      : (typeof o === 'object' ? String(o.text ?? o.content ?? o.value ?? '').trim() : String(o).trim());
    const rawText = roText || oText;
    const letter = letters[i] || String.fromCharCode(65 + i);
    const id = (ro && typeof ro === 'object' && ro.id !== undefined)
      ? String(ro.id).trim().toLowerCase()
      : ((o && typeof o === 'object' && o.id !== undefined) ? String(o.id).trim().toLowerCase() : letter.toLowerCase());
    const image = (ro && typeof ro === 'object' && typeof ro.image === 'string' && ro.image.trim())
      ? ro.image.trim()
      : ((o && typeof o === 'object' && typeof o.image === 'string' && o.image.trim()) ? o.image.trim() : '');

    normalizedOptions.push({
      letter,
      id,
      cleanText: _stripOptionLetterPrefix(rawText),
      image
    });
  }

  if (rawType === 'multi_select') {
    const lowerLetters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const rawIds = Array.isArray(card.correct_option_ids)
      ? card.correct_option_ids
      : (Array.isArray(card.correctOptionIds) ? card.correctOptionIds : []);
    const matched = new Set();
    rawIds.forEach((rawId) => {
      const targetId = String(rawId ?? '').trim().toLowerCase();
      if (!targetId) return;
      const byId = normalizedOptions.findIndex(item => item.id === targetId);
      if (byId !== -1) { matched.add(byId); return; }
      const lIdx = lowerLetters.indexOf(targetId);
      if (lIdx !== -1 && lIdx < normalizedOptions.length) matched.add(lIdx);
    });
    if (matched.size === 0 && rawOpts.length > 0) {
      rawOpts.forEach((ro, idx) => {
        if (ro && ro.isCorrect === true && idx < normalizedOptions.length) matched.add(idx);
      });
    }
    const correctIndices = Array.from(matched).sort((a, b) => a - b);
    return {
      type: 'multi_select',
      options: normalizedOptions,
      correctIndex: correctIndices.length > 0 ? correctIndices[0] : -1,
      correctIndices,
      correctAnswerText: '',
      clozeAnswers: []
    };
  }

  let correctIndex = -1;
  if (normalizedOptions.length > 0) {
    const rawId = card.correct_option_id ?? card.correctOptionId ?? null;
    if (rawId !== null && rawId !== undefined && String(rawId).trim() !== '') {
      const targetId = String(rawId).trim().toLowerCase();
      const byId = normalizedOptions.findIndex((item) => item.id === targetId);
      if (byId !== -1) {
        correctIndex = byId;
      } else {
        const lowerLetters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
        const letterIdx = lowerLetters.indexOf(targetId);
        if (letterIdx !== -1 && letterIdx < normalizedOptions.length) {
          correctIndex = letterIdx;
        }
      }
    }
    if (correctIndex === -1 && typeof card.answerIndex === 'number' && card.answerIndex >= 0 && card.answerIndex < normalizedOptions.length) {
      correctIndex = card.answerIndex;
    }
    if (correctIndex === -1) correctIndex = 0;
  }

  return {
    type: 'mcq',
    options: normalizedOptions,
    correctIndex,
    correctIndices: correctIndex >= 0 ? [correctIndex] : [],
    correctAnswerText: '',
    clozeAnswers: []
  };
}

function _extractCardOptionsAndAnswer(card) {
  return parseCardAnswers(card);
}

export function analyzeClusterAnswers(cards = []) {
  const list = Array.isArray(cards) ? cards.filter(Boolean) : [];
  if (list.length < 2) {
    return { answersMatch: true, optionsMatch: true, correctAnswerMatch: true };
  }

  const signatures = list.map((card) => {
    const parsed = parseCardAnswers(card);
    if (parsed.type === 'numeric') {
      return {
        type: 'numeric',
        optionsSig: '',
        correctSig: _normalizeOptionText(parsed.correctAnswerText)
      };
    }
    if (parsed.type === 'short_text') {
      const parts = String(parsed.correctAnswerText || '')
        .split('|')
        .map(p => _normalizeOptionText(p))
        .filter(Boolean)
        .sort();
      return {
        type: 'short_text',
        optionsSig: '',
        correctSig: parts.join('\u001f')
      };
    }
    if (parsed.type === 'cloze') {
      const normBlanks = (parsed.clozeAnswers || []).map(b => _normalizeOptionText(b));
      return {
        type: 'cloze',
        optionsSig: '',
        correctSig: normBlanks.join('\u001f')
      };
    }
    const normOpts = parsed.options.map((opt) => {
      const txt = _normalizeOptionText(opt.cleanText);
      return opt.image ? `${txt}[img:${opt.image}]` : txt;
    });
    const sortedOpts = [...normOpts].sort();
    if (parsed.type === 'multi_select') {
      const correctParts = (parsed.correctIndices || [])
        .filter(i => i >= 0 && i < normOpts.length)
        .map(i => normOpts[i])
        .sort();
      return {
        type: 'multi_select',
        optionsSig: sortedOpts.join('\u001f'),
        correctSig: correctParts.join('\u001f')
      };
    }
    const correctSig = parsed.correctIndex >= 0 && parsed.correctIndex < normOpts.length
      ? normOpts[parsed.correctIndex]
      : '';
    return {
      type: 'mcq',
      optionsSig: sortedOpts.join('\u001f'),
      correctSig
    };
  });

  const base = signatures[0];
  const sameType = signatures.every((sig) => sig.type === base.type);
  const optionsMatch = sameType && signatures.every((sig) => sig.optionsSig === base.optionsSig);
  const correctAnswerMatch = sameType && signatures.every((sig) => sig.correctSig === base.correctSig);
  return {
    answersMatch: optionsMatch && correctAnswerMatch,
    optionsMatch,
    correctAnswerMatch
  };
}

function _normalizeQuestionMediaList(card) {
  if (!card || typeof card !== 'object') return [];
  const seen = new Set();
  const out = [];
  const pushRef = (raw) => {
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    out.push(trimmed);
  };
  if (Array.isArray(card.images)) {
    for (let i = 0; i < card.images.length; i++) pushRef(card.images[i]);
  }
  if (typeof card.image === 'string') {
    pushRef(card.image);
  }
  const q = typeof card.question === 'string' ? card.question : '';
  if (q) {
    const mdImgRe = /!\[[^\]]*\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
    let m;
    while ((m = mdImgRe.exec(q)) !== null) pushRef(m[1]);
    const htmlImgRe = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
    while ((m = htmlImgRe.exec(q)) !== null) pushRef(m[1] || m[2]);
  }
  return out;
}

function _normalizeQuestionMediaSig(card) {
  const list = _normalizeQuestionMediaList(card);
  return list.length > 0 ? list.join('\u001f') : '';
}

function _getClusterType(cluster) {
  if (!cluster) return 'exact';
  if (cluster.questionMediaMatch === false) return 'diff_options';
  if (cluster.clusterType === 'exact' || cluster.clusterType === 'diff_answers' || cluster.clusterType === 'diff_options') {
    return cluster.clusterType;
  }
  if (cluster.optionsMatch === false) return 'diff_options';
  return cluster.answersMatch === false ? 'diff_answers' : 'exact';
}

function _compareCardsForKeep(a, b) {
  const sa = scoreCardForKeep(a);
  const sb = scoreCardForKeep(b);
  if (sb.score !== sa.score) return sb.score - sa.score;
  if (sb.timestamp !== sa.timestamp) return sb.timestamp - sa.timestamp;
  return String(a.id || '').localeCompare(String(b.id || ''));
}

export function findDuplicateClusters(cards = [], decks = [], subjects = [], { scope = 'library', subjectId = null } = {}) {
  const deckMap = new Map();
  (decks || []).forEach(d => deckMap.set(String(d.id), d));
  const subjectMap = new Map();
  (subjects || []).forEach(s => subjectMap.set(String(s.id), s));

  const resolveMeta = (c) => {
    const deck = deckMap.get(String(c.deckId));
    const resolvedSubjId = (c.subjectId && c.subjectId !== 'subj_unassigned')
      ? c.subjectId
      : (deck?.subjectId || c.subjectId || 'subj_unassigned');
    const subj = subjectMap.get(String(resolvedSubjId));
    return {
      deckId: String(c.deckId || ''),
      deckName: deck?.name || 'Bộ thẻ không xác định',
      subjectId: String(resolvedSubjId),
      subjectName: subj?.name || (resolvedSubjId === 'subj_unassigned' ? 'Chưa phân loại' : 'Môn học')
    };
  };

  const targetSubj = (scope === 'subject' && subjectId && subjectId !== 'all' && subjectId !== '__all__')
    ? String(subjectId)
    : null;

  // Single-pass O(N) Map-based canonical stem hash bucketing
  const buckets = new Map();
  for (const card of (cards || [])) {
    if (!card || !card.id) continue;
    const meta = resolveMeta(card);
    if (targetSubj && meta.subjectId !== targetSubj) continue;
    const stem = normalizeQuestionStem(card.question);
    if (!stem || stem.length < 3) continue;

    let bucket = buckets.get(stem);
    if (!bucket) {
      bucket = [];
      buckets.set(stem, bucket);
    }
    bucket.push({ card, meta });
  }

  const clusters = [];
  let clusterIdx = 0;
  for (const [stem, items] of buckets.entries()) {
    if (items.length < 2) continue;
    items.sort((x, y) => _compareCardsForKeep(x.card, y.card));
    const recommendedKeepId = items[0].card.id;
    const deckIds = new Set(items.map(it => it.meta.deckId));
    const answerAnalysis = analyzeClusterAnswers(items.map(it => it.card));
    const nonEmptyMediaSigs = new Set(items.map(it => _normalizeQuestionMediaSig(it.card)).filter(Boolean));
    const questionMediaMatch = nonEmptyMediaSigs.size <= 1;
    const clusterType = (!questionMediaMatch || !answerAnalysis.optionsMatch)
      ? 'diff_options'
      : (answerAnalysis.correctAnswerMatch ? 'exact' : 'diff_answers');
    const previewText = formatDedupPlainText(items[0].card.question, 180) || stem;

    const searchParts = [previewText, stem];
    for (const it of items) {
      searchParts.push(it.meta.deckName, it.meta.subjectName);
      if (it.card.topic) searchParts.push(String(it.card.topic));
      const fullPlain = formatDedupPlainText(it.card.question, 0);
      if (fullPlain && fullPlain !== previewText) searchParts.push(fullPlain);
    }

    clusters.push({
      id: `dup_cluster_${++clusterIdx}`,
      normalizedStem: stem,
      matchType: 'exact',
      clusterType,
      isCrossDeck: deckIds.size > 1,
      deckCount: deckIds.size,
      questionMediaMatch,
      answersMatch: questionMediaMatch && answerAnalysis.answersMatch,
      optionsMatch: questionMediaMatch && answerAnalysis.optionsMatch,
      correctAnswerMatch: answerAnalysis.correctAnswerMatch,
      recommendedKeepId,
      previewText,
      _searchText: _foldSearchText(searchParts.join(' ')),
      cards: items.map((it) => ({
        card: it.card,
        ...it.meta,
        metrics: scoreCardForKeep(it.card),
        isRecommendedKeep: it.card.id === recommendedKeepId
      }))
    });
  }

  // Exact duplicates FIRST (highest duplicate count first), then diff_answers conflicts, then diff_options
  const typeRank = (t) => (t === 'exact' ? 0 : (t === 'diff_answers' ? 1 : 2));
  clusters.sort((a, b) => {
    const ra = typeRank(_getClusterType(a));
    const rb = typeRank(_getClusterType(b));
    if (ra !== rb) return ra - rb;
    if (b.cards.length !== a.cards.length) return b.cards.length - a.cards.length;
    if (b.isCrossDeck !== a.isCrossDeck) return b.isCrossDeck ? 1 : -1;
    return a.normalizedStem.localeCompare(b.normalizedStem);
  });

  return clusters;
}

export const dedupModule = {
  _dedupScope: 'library',
  _dedupSubjectId: 'all',
  _dedupFilter: 'all',
  _dedupSearchQuery: '',
  _dedupActiveClusterId: null,
  _dedupModalCache: null,
  _dedupClusters: [],
  _dedupFilteredClusters: [],
  _dedupCardToClusterId: new Map(),
  _dedupSelectedDeleteIds: new Set(),

  normalizeQuestionStem,
  formatDedupPlainText,
  scoreCardForKeep,
  analyzeClusterAnswers,
  findDuplicateClusters,

  _releaseDedupModalCache() {
    this._dedupModalCache = null;
    this._dedupClusters = [];
    this._dedupFilteredClusters = [];
    this._dedupActiveClusterId = null;
    if (this._dedupCardToClusterId instanceof Map) this._dedupCardToClusterId.clear();
    if (this._dedupSelectedDeleteIds instanceof Set) this._dedupSelectedDeleteIds.clear();
  },

  async openDuplicateScannerModal({ scope = null, subjectId = null } = {}) {
    this.ensureModalMounted?.('modal-duplicate-scanner');
    let subjects = [];
    let decks = [];
    let allCards = [];
    if (typeof db !== 'undefined' && db) {
      [subjects, decks, allCards] = await Promise.all([
        typeof db.getAllSubjects === 'function' ? db.getAllSubjects() : [],
        typeof db.getAllDecks === 'function' ? db.getAllDecks() : [],
        typeof db.getAllCards === 'function' ? db.getAllCards() : []
      ]);
    }
    subjects = Array.isArray(subjects) ? subjects : [];
    decks = Array.isArray(decks) ? decks : [];
    allCards = Array.isArray(allCards) ? allCards : [];

    this._dedupModalCache = { subjects, decks, allCards };
    this._dedupFilter = 'all';
    this._dedupSearchQuery = '';
    this._dedupActiveClusterId = null;

    if (typeof document !== 'undefined') {
      const searchInput = document.getElementById('dedup-search-input');
      if (searchInput) searchInput.value = '';
    }

    if (scope === 'subject' || scope === 'library') {
      this._dedupScope = scope;
    } else if (this.currentView === 'bank' && this.currentBankSubjectId && this.currentBankSubjectId !== '__all__') {
      this._dedupScope = 'subject';
    } else {
      this._dedupScope = 'library';
    }

    if (subjectId) {
      this._dedupSubjectId = subjectId;
    } else if (this.currentView === 'bank' && this.currentBankSubjectId && this.currentBankSubjectId !== '__all__') {
      this._dedupSubjectId = this.currentBankSubjectId;
    } else {
      this._dedupSubjectId = subjects[0]?.id || 'all';
    }

    const countsBySubject = typeof this._buildSubjectCardCounts === 'function'
      ? this._buildSubjectCardCounts(allCards, decks)
      : new Map();

    if (typeof this._renderModalSubjectDropdown === 'function') {
      this._renderModalSubjectDropdown({
        menuId: 'dedup-subject-dropdown-menu',
        selectId: 'dedup-subject-select',
        iconId: 'dedup-subject-dropdown-icon',
        labelId: 'dedup-subject-dropdown-label',
        action: 'select-dedup-subject',
        subjects,
        selectedSubjectId: this._dedupSubjectId,
        countsBySubject,
        totalCount: allCards.length
      });
    }

    this._syncDedupScopeUI();
    this.runDuplicateScan();

    const modal = document.getElementById('modal-duplicate-scanner');
    if (modal) this._showModal(modal);
  },

  _syncDedupScopeUI() {
    if (typeof document === 'undefined') return;
    const scope = this._dedupScope === 'subject' ? 'subject' : 'library';
    const labelEl = document.getElementById('dedup-scope-dropdown-label');
    if (labelEl) {
      labelEl.textContent = scope === 'subject' ? 'Theo Môn học' : 'Toàn bộ thư viện';
    }
    const menu = document.getElementById('dedup-scope-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach((item) => {
        const active = item.dataset.scope === scope;
        item.classList.toggle('active', active);
        item.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    const subjGroup = document.getElementById('dedup-subject-group');
    if (subjGroup) subjGroup.hidden = (scope !== 'subject');
  },

  toggleDedupScopeDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('dedup-scope-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('dedup-scope-dropdown-wrap', e);
    }
  },

  selectDedupScope(scope) {
    this._dedupScope = scope === 'subject' ? 'subject' : 'library';
    this._dedupActiveClusterId = null;
    if (this._dedupScope === 'subject' && (!this._dedupSubjectId || this._dedupSubjectId === 'all')) {
      const firstSubj = this._dedupModalCache?.subjects?.[0]?.id;
      if (firstSubj) this._dedupSubjectId = firstSubj;
    }
    this._syncDedupScopeUI();
    this.closeAllCyberDropdowns();
    this.runDuplicateScan();
  },

  toggleDedupSubjectDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('dedup-subject-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('dedup-subject-dropdown-wrap', e);
    }
  },

  selectDedupSubject(subjectId, label) {
    const targetSubj = subjectId || 'all';
    this._dedupSubjectId = targetSubj;
    this._dedupActiveClusterId = null;

    const cache = this._dedupModalCache || {};
    const matchedSubj = (cache.subjects || []).find(s => String(s.id) === String(targetSubj));
    const select = document.getElementById('dedup-subject-select');
    if (select) select.value = targetSubj;

    const iconEl = document.getElementById('dedup-subject-dropdown-icon');
    if (iconEl) {
      iconEl.innerHTML = targetSubj === 'all'
        ? (typeof this.getMonoSvg === 'function' ? this.getMonoSvg('globe') : '')
        : (typeof this.renderSubjectIcon === 'function' ? this.renderSubjectIcon(matchedSubj?.icon) : '');
    }
    const labelEl = document.getElementById('dedup-subject-dropdown-label');
    if (labelEl) {
      labelEl.textContent = label || matchedSubj?.name || (targetSubj === 'all' ? 'Tất cả môn học' : 'Chưa phân loại');
    }
    const menu = document.getElementById('dedup-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach((item) => {
        const active = item.dataset.subjectId === targetSubj;
        item.classList.toggle('active', active);
        item.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    this.closeAllCyberDropdowns();
    this.runDuplicateScan();
  },

  getFilteredDedupClusters() {
    const clusters = Array.isArray(this._dedupClusters) ? this._dedupClusters : [];
    const filter = this._dedupFilter || 'all';
    const rawQuery = String(this._dedupSearchQuery || '').trim();
    const tokens = rawQuery
      ? rawQuery
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/g, 'd')
          .split(/\s+/)
          .filter(Boolean)
      : [];

    return clusters.filter((cl) => {
      const cType = _getClusterType(cl);
      if (filter === 'exact' && cType !== 'exact') return false;
      if (filter === 'diff_answers' && cType !== 'diff_answers') return false;
      if (filter === 'diff_options' && cType !== 'diff_options') return false;
      if (tokens.length > 0) {
        const hay = cl._searchText || '';
        for (let i = 0; i < tokens.length; i++) {
          if (!hay.includes(tokens[i])) return false;
        }
      }
      return true;
    });
  },

  runDuplicateScan() {
    const cache = this._dedupModalCache || { subjects: [], decks: [], allCards: [] };
    const clusters = findDuplicateClusters(cache.allCards, cache.decks, cache.subjects, {
      scope: this._dedupScope,
      subjectId: this._dedupSubjectId
    });
    this._dedupClusters = clusters;
    this._dedupCardToClusterId = new Map();
    this._dedupSelectedDeleteIds = new Set();

    clusters.forEach((cluster) => {
      const isExact = _getClusterType(cluster) === 'exact' && cluster.questionMediaMatch !== false;
      cluster.cards.forEach((entry) => {
        this._dedupCardToClusterId.set(String(entry.card.id), cluster.id);
        if (isExact && !entry.isRecommendedKeep) {
          this._dedupSelectedDeleteIds.add(String(entry.card.id));
        }
      });
    });

    this._renderDuplicateScannerResults({ forceDetailRender: true, animateDetail: false });
    return clusters;
  },

  setDedupFilter(filter) {
    const next = (filter === 'exact' || filter === 'diff_answers' || filter === 'diff_options') ? filter : 'all';
    if (this._dedupFilter === next) return;
    this._dedupFilter = next;
    this._renderDuplicateScannerResults({ forceDetailRender: false, animateDetail: true });
  },

  onDedupSearchInput(query) {
    this._dedupSearchQuery = String(query ?? '');
    this._renderDuplicateScannerResults({ forceDetailRender: false, animateDetail: false });
  },

  selectDedupCluster(clusterId, { scrollIntoView = false } = {}) {
    if (!clusterId) return;
    const id = String(clusterId);
    const filtered = Array.isArray(this._dedupFilteredClusters) ? this._dedupFilteredClusters : this.getFilteredDedupClusters();
    const exists = filtered.some((cl) => cl.id === id);
    if (!exists) return;

    const changed = this._dedupActiveClusterId !== id;
    this._dedupActiveClusterId = id;

    if (typeof document !== 'undefined') {
      const listEl = document.getElementById('dedup-clusters-list');
      if (listEl && typeof listEl.querySelectorAll === 'function') {
        listEl.querySelectorAll('.dedup-master-item').forEach((btn) => {
          const isActive = btn.dataset?.clusterId === id;
          btn.classList.toggle('is-active', isActive);
          btn.setAttribute('aria-current', isActive ? 'true' : 'false');
          if (isActive && scrollIntoView && typeof btn.scrollIntoView === 'function') {
            btn.scrollIntoView({ block: 'nearest' });
          }
        });
      }
    }

    if (changed) {
      this._renderDedupDetailPane({ animate: true });
    }
    this._syncDedupNavControls();
  },

  navigateDedupCluster(delta) {
    const filtered = Array.isArray(this._dedupFilteredClusters) ? this._dedupFilteredClusters : this.getFilteredDedupClusters();
    if (filtered.length === 0) return;
    const currentIdx = filtered.findIndex((cl) => cl.id === this._dedupActiveClusterId);
    const baseIdx = currentIdx === -1 ? 0 : currentIdx;
    const nextIdx = Math.max(0, Math.min(filtered.length - 1, baseIdx + delta));
    if (nextIdx !== currentIdx) {
      this.selectDedupCluster(filtered[nextIdx].id, { scrollIntoView: true });
    }
  },

  _escapeDedupHtml(val) {
    if (typeof this._escapeHtml === 'function') return this._escapeHtml(val);
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  _renderDedupRichText(text) {
    if (text === null || text === undefined) return '';
    const str = String(text);
    if (!str.trim()) return '';
    if (typeof this.formatRichText === 'function') {
      return this.formatRichText(str);
    }
    if (typeof this.renderLatexText === 'function') {
      return this.renderLatexText(str);
    }
    return this._escapeDedupHtml(str);
  },

  _countClusterSelectedDelete(cluster) {
    if (!cluster || !Array.isArray(cluster.cards)) return 0;
    const selected = this._dedupSelectedDeleteIds instanceof Set ? this._dedupSelectedDeleteIds : new Set();
    let count = 0;
    for (let i = 0; i < cluster.cards.length; i++) {
      if (selected.has(String(cluster.cards[i].card.id))) count++;
    }
    return count;
  },

  _renderDedupCardMetaLineHtml(entry) {
    const esc = (s) => this._escapeDedupHtml(s);
    const c = entry.card;
    const rep = Number(c.srs?.repetition) || 0;
    const rev = Number(c.stats?.reviewsCount) || 0;
    const parts = [esc(entry.deckName), esc(entry.subjectName)];
    if (entry.metrics.isBookmarked) parts.push('Đã lưu');
    if (rep > 0 || rev > 0) parts.push(`Tiến độ: ${rep}`);
    if (entry.metrics.hasExplanation) parts.push('Có giải thích');
    if (entry.metrics.hasImages) parts.push('Có ảnh');
    return parts
      .map((part, i) => `<span class="dedup-meta-item${i === 0 ? ' is-primary' : ''}">${part}</span>`)
      .join('<span class="dedup-meta-sep" aria-hidden="true">·</span>');
  },

  _renderDedupCardQuestionImagesHtml(card) {
    if (!card || typeof this.renderCardImageHtml !== 'function') return '';
    const images = typeof this.getCardImages === 'function'
      ? this.getCardImages(card, { allowBlob: true })
      : (Array.isArray(card.images) && card.images.length > 0
          ? card.images.filter(Boolean)
          : (card.image ? [card.image] : []));
    if (!images || images.length === 0) return '';
    const itemsHtml = images
      .map((imgSrc, idx) => this.renderCardImageHtml(imgSrc, images.length > 1 ? `Hình câu hỏi ${idx + 1}` : 'Hình câu hỏi', true))
      .filter(Boolean)
      .join('');
    return itemsHtml ? `<div class="dedup-compare-images">${itemsHtml}</div>` : '';
  },

  _renderDedupCompareCardHtml(entry) {
    const esc = (s) => this._escapeDedupHtml(s);
    const c = entry.card;
    const cid = String(c.id);
    const isDelete = this._dedupSelectedDeleteIds instanceof Set && this._dedupSelectedDeleteIds.has(cid);
    const parsed = _extractCardOptionsAndAnswer(c);
    const qImagesHtml = this._renderDedupCardQuestionImagesHtml(c);

    let answersHtml = '';
    if (parsed.type === 'numeric' || parsed.type === 'short_text' || parsed.type === 'cloze') {
      const ansLabel = parsed.type === 'numeric'
        ? 'Đáp án số:'
        : (parsed.type === 'short_text' ? 'Đáp án ngắn:' : 'Đáp án Cloze:');
      answersHtml = `
        <div class="dedup-compare-numeric">
          <span class="dedup-compare-section-label">${ansLabel}</span>
          <span>${this._renderDedupRichText(parsed.correctAnswerText)}</span>
        </div>
      `;
    } else if (parsed.options.length > 0) {
      const correctSet = new Set(parsed.correctIndices || (parsed.correctIndex >= 0 ? [parsed.correctIndex] : []));
      const optRows = parsed.options.map((opt, i) => {
        const isCorrect = correctSet.has(i);
        const optImgHtml = opt.image && typeof this.renderCardImageHtml === 'function'
          ? this.renderCardImageHtml(opt.image, `Hình đáp án ${opt.letter}`, true)
          : '';
        return `
          <div class="dedup-compare-option ${isCorrect ? 'is-correct' : ''}">
            <span class="dedup-compare-option-letter">${esc(opt.letter)}.</span>
            <div class="dedup-compare-option-content">
              <div class="dedup-compare-option-text">${opt.cleanText ? this._renderDedupRichText(opt.cleanText) : ''}</div>
              ${optImgHtml}
            </div>
            ${isCorrect ? '<span class="dedup-compare-correct-mark" aria-label="Đáp án đúng">✓</span>' : ''}
          </div>
        `;
      }).join('');
      answersHtml = `<div class="dedup-compare-options">${optRows}</div>`;
    }

    const explanationHtml = entry.metrics.hasExplanation
      ? `
        <div class="dedup-compare-explanation">
          <span class="dedup-compare-section-label">Giải thích:</span>
          <div class="dedup-compare-explanation-body">${this._renderDedupRichText(c.explanation)}</div>
        </div>
      `
      : '<div class="dedup-compare-explanation is-empty">Chưa có giải thích</div>';

    return `
      <div class="dedup-compare-card ${entry.isRecommendedKeep ? 'is-recommended' : ''} ${isDelete ? 'is-selected-delete' : ''}" data-card-id="${esc(cid)}">
        <div class="dedup-compare-card-head">
          <label class="dedup-compare-select-bar">
            <input type="checkbox" class="dedup-card-checkbox" data-change-action="toggle-dedup-card" data-card-id="${esc(cid)}" ${isDelete ? 'checked' : ''} aria-label="Chọn xóa câu hỏi trong bộ ${esc(entry.deckName)}">
            <span class="dedup-compare-action-label">${isDelete ? 'Đánh dấu xóa' : 'Giữ lại'}</span>
          </label>
          ${entry.isRecommendedKeep ? '<span class="dedup-keep-badge">Đề xuất giữ</span>' : ''}
        </div>
        <div class="dedup-card-meta-line">${this._renderDedupCardMetaLineHtml(entry)}</div>
        <div class="dedup-compare-question">${this._renderDedupRichText(c.question)}</div>
        ${qImagesHtml}
        ${answersHtml}
        ${explanationHtml}
      </div>
    `;
  },

  _renderDedupStatusIndicatorHtml(clusterType) {
    const meta = clusterType === 'diff_answers'
      ? { cls: 'is-diff', label: 'Khác đáp án!' }
      : (clusterType === 'diff_options'
        ? { cls: 'is-diff-options', label: 'Khác bộ đáp án' }
        : { cls: 'is-same', label: 'Trùng hoàn toàn' });
    return `
      <span class="dedup-status-indicator ${meta.cls}">
        <span class="dedup-status-dot" aria-hidden="true"></span>
        <span>${meta.label}</span>
      </span>
    `;
  },

  _renderDedupMasterItemHtml(cluster, idx) {
    const esc = (s) => this._escapeDedupHtml(s);
    const isActive = cluster.id === this._dedupActiveClusterId;
    const delCount = this._countClusterSelectedDelete(cluster);
    const total = cluster.cards.length;
    const cType = _getClusterType(cluster);
    const statusHtml = this._renderDedupStatusIndicatorHtml(cType);
    const itemTypeClass = cType === 'diff_answers' ? 'has-answer-diff' : (cType === 'diff_options' ? 'has-diff-options' : '');
    const deckScopeText = cluster.isCrossDeck
      ? `${cluster.deckCount || 2} bộ thẻ · Liên bộ thẻ`
      : 'Cùng bộ thẻ';
    const delLabel = delCount > 0 ? `Xóa ${delCount}/${total}` : 'Giữ tất cả';

    return `
      <button type="button" class="dedup-master-item ${isActive ? 'is-active' : ''} ${itemTypeClass}" data-action="select-dedup-cluster" data-cluster-id="${esc(cluster.id)}" aria-current="${isActive ? 'true' : 'false'}">
        <div class="dedup-master-item-top">
          <span class="dedup-master-num">Nhóm #${idx + 1}</span>
          ${statusHtml}
        </div>
        <div class="dedup-master-preview">${esc(cluster.previewText || cluster.normalizedStem)}</div>
        <div class="dedup-master-item-meta">
          <span class="dedup-master-scope">${total} bản · ${deckScopeText}</span>
          <span class="dedup-master-del-count ${delCount > 0 ? 'has-selected-delete' : ''}" data-cluster-del-count="${esc(cluster.id)}">${delLabel}</span>
        </div>
      </button>
    `;
  },

  _renderDedupDetailPane({ animate = false } = {}) {
    if (typeof document === 'undefined') return;
    const detailEl = document.getElementById('dedup-detail-pane');
    if (!detailEl) return;

    const filtered = Array.isArray(this._dedupFilteredClusters) ? this._dedupFilteredClusters : [];
    const activeIdx = filtered.findIndex((cl) => cl.id === this._dedupActiveClusterId);
    const cluster = activeIdx !== -1 ? filtered[activeIdx] : null;

    if (!cluster) {
      const hasAny = Array.isArray(this._dedupClusters) && this._dedupClusters.length > 0;
      const title = hasAny ? 'Không khớp bộ lọc hiện tại' : 'Thư viện sạch sẽ!';
      const desc = hasAny
        ? 'Hãy thử từ khóa khác hoặc chuyển sang tab Tất cả để xem các nhóm trùng lặp.'
        : 'Không có câu hỏi trùng lặp nào trong phạm vi hiện tại.';
      detailEl.innerHTML = typeof this.renderEmptyState === 'function'
        ? this.renderEmptyState({ icon: hasAny ? 'search' : 'check', title, desc })
        : `<div class="dedup-detail-empty"><p class="dedup-detail-empty-title">${this._escapeDedupHtml(title)}</p><p class="dedup-detail-empty-desc">${this._escapeDedupHtml(desc)}</p></div>`;
      detailEl.scrollTop = 0;
      return;
    }

    const esc = (s) => this._escapeDedupHtml(s);
    const cType = _getClusterType(cluster);
    const statusHtml = this._renderDedupStatusIndicatorHtml(cType);
    const scopeSummary = cluster.isCrossDeck
      ? `Liên bộ thẻ (${cluster.deckCount || 2} bộ)`
      : 'Cùng bộ thẻ';
    const diffHint = cType === 'diff_answers'
      ? '<div class="dedup-detail-diff-hint">Các bản sao có cùng bộ lựa chọn nhưng đáp án đúng khác nhau — không tự động chọn xóa, hãy đối chiếu kỹ trước khi đánh dấu.</div>'
      : (cType === 'diff_options'
        ? '<div class="dedup-detail-diff-hint is-diff-options">Các câu dùng chung đề bài nhưng khác bộ đáp án — mặc định giữ tất cả, không tự động chọn xóa.</div>'
        : '');

    const detailHtml = `
      <div class="dedup-detail-stage ${animate ? 'is-animating' : ''}" data-active-cluster-id="${esc(cluster.id)}">
        <div class="dedup-detail-header">
          <div class="dedup-detail-heading">
            <h4 class="dedup-detail-title">Nhóm #${activeIdx + 1}</h4>
            <div class="dedup-detail-meta-inline">
              ${statusHtml}
              <span class="dedup-meta-sep" aria-hidden="true">·</span>
              <span>${cluster.cards.length} bản sao</span>
              <span class="dedup-meta-sep" aria-hidden="true">·</span>
              <span>${scopeSummary}</span>
            </div>
          </div>
          ${diffHint}
        </div>
        <div class="dedup-compare-grid">
          ${cluster.cards.map((entry) => this._renderDedupCompareCardHtml(entry)).join('')}
        </div>
      </div>
    `;
    if (typeof this.setSafeHtml === 'function') {
      this.setSafeHtml(detailEl, detailHtml);
    } else {
      detailEl.innerHTML = detailHtml;
    }
    detailEl.scrollTop = 0;

    if (typeof this.hydrateMediaImages === 'function') {
      this.hydrateMediaImages(detailEl);
    }
  },

  _syncDedupFilterTabsUI() {
    if (typeof document === 'undefined') return;
    const clusters = Array.isArray(this._dedupClusters) ? this._dedupClusters : [];
    let exactCount = 0;
    let diffAnswersCount = 0;
    let diffOptionsCount = 0;
    for (let i = 0; i < clusters.length; i++) {
      const cType = _getClusterType(clusters[i]);
      if (cType === 'exact') exactCount++;
      else if (cType === 'diff_options') diffOptionsCount++;
      else diffAnswersCount++;
    }

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };
    setTxt('dedup-tab-count-all', clusters.length);
    setTxt('dedup-tab-count-exact', exactCount);
    setTxt('dedup-tab-count-diff', diffAnswersCount);
    setTxt('dedup-tab-count-diff-options', diffOptionsCount);

    const tabsWrap = document.getElementById('dedup-filter-tabs');
    if (tabsWrap && typeof tabsWrap.querySelectorAll === 'function') {
      const activeFilter = this._dedupFilter || 'all';
      tabsWrap.querySelectorAll('.dedup-filter-tab').forEach((tab) => {
        const isActive = tab.dataset?.filter === activeFilter;
        tab.classList.toggle('is-active', isActive);
        tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }
  },

  _syncDedupNavControls() {
    if (typeof document === 'undefined') return;
    const filtered = Array.isArray(this._dedupFilteredClusters) ? this._dedupFilteredClusters : [];
    const idx = filtered.findIndex((cl) => cl.id === this._dedupActiveClusterId);
    const prevBtn = document.getElementById('btn-dedup-prev-cluster');
    const nextBtn = document.getElementById('btn-dedup-next-cluster');
    const counterEl = document.getElementById('dedup-nav-counter');

    if (prevBtn) prevBtn.disabled = filtered.length <= 1 || idx <= 0;
    if (nextBtn) nextBtn.disabled = filtered.length <= 1 || idx === -1 || idx >= filtered.length - 1;
    if (counterEl) {
      counterEl.textContent = filtered.length > 0 && idx !== -1 ? `${idx + 1} / ${filtered.length}` : '0 / 0';
    }
  },

  _renderDuplicateScannerResults({ forceDetailRender = true, animateDetail = false } = {}) {
    if (typeof document === 'undefined') return;
    const allClusters = Array.isArray(this._dedupClusters) ? this._dedupClusters : [];
    const filtered = this.getFilteredDedupClusters();
    this._dedupFilteredClusters = filtered;

    const prevActiveId = this._dedupActiveClusterId;
    const stillVisible = prevActiveId && filtered.some((cl) => cl.id === prevActiveId);
    this._dedupActiveClusterId = stillVisible ? prevActiveId : (filtered[0]?.id || null);

    this._syncDedupFilterTabsUI();

    const summaryEl = document.getElementById('dedup-summary-bar');
    if (summaryEl) {
      const totalDupCopies = allClusters.reduce((sum, cl) => sum + Math.max(0, cl.cards.length - 1), 0);
      if (allClusters.length === 0) {
        summaryEl.textContent = 'Không có nhóm trùng';
      } else if (filtered.length !== allClusters.length) {
        summaryEl.textContent = `Hiển thị ${filtered.length}/${allClusters.length} nhóm • ${totalDupCopies} bản dư`;
      } else {
        summaryEl.textContent = `${allClusters.length} nhóm • ${totalDupCopies} bản dư`;
      }
    }

    const listEl = document.getElementById('dedup-clusters-list');
    if (listEl) {
      if (filtered.length === 0) {
        const emptyText = allClusters.length === 0
          ? 'Không phát hiện câu hỏi trùng lặp.'
          : 'Không có nhóm nào khớp bộ lọc.';
        listEl.innerHTML = `<div class="dedup-master-empty">${this._escapeDedupHtml(emptyText)}</div>`;
      } else {
        // Strictly plain-text items in the left master pane (zero KaTeX work)
        listEl.innerHTML = filtered.map((cluster, idx) => this._renderDedupMasterItemHtml(cluster, idx)).join('');
      }
    }

    if (forceDetailRender || prevActiveId !== this._dedupActiveClusterId || filtered.length === 0) {
      this._renderDedupDetailPane({ animate: animateDetail });
    }

    this._syncDedupNavControls();
    this._syncDedupDeleteButton();
  },

  _syncDedupDeleteButton() {
    if (typeof document === 'undefined') return;
    const count = this._dedupSelectedDeleteIds instanceof Set ? this._dedupSelectedDeleteIds.size : 0;
    const delBtn = document.getElementById('btn-dedup-delete-selected');
    if (delBtn) {
      delBtn.disabled = count === 0;
      delBtn.textContent = count > 0 ? `Xóa ${count} câu đã chọn` : 'Xóa câu đã chọn';
    }
  },

  _syncDedupClusterBadge(clusterId) {
    if (!clusterId || typeof document === 'undefined') return;
    const cluster = (this._dedupClusters || []).find((cl) => cl.id === clusterId);
    if (!cluster) return;
    const delCount = this._countClusterSelectedDelete(cluster);
    const total = cluster.cards.length;
    const escapedId = String(clusterId).replace(/"/g, '\\"');
    const listEl = document.getElementById('dedup-clusters-list');
    const badgeEl = (listEl && typeof listEl.querySelector === 'function'
      ? listEl.querySelector(`[data-cluster-del-count="${escapedId}"]`)
      : null) || (typeof document.querySelector === 'function'
      ? document.querySelector(`[data-cluster-del-count="${escapedId}"]`)
      : null);

    if (badgeEl) {
      badgeEl.textContent = delCount > 0 ? `Xóa ${delCount}/${total}` : 'Giữ tất cả';
      if (badgeEl.classList) {
        badgeEl.classList.toggle('has-selected-delete', delCount > 0);
      }
    }
  },

  _syncAllDedupSelectionUI() {
    if (typeof document === 'undefined') return;
    const selected = this._dedupSelectedDeleteIds instanceof Set ? this._dedupSelectedDeleteIds : new Set();

    // Update left-pane badges incrementally without touching KaTeX or scroll positions
    (this._dedupFilteredClusters || this._dedupClusters || []).forEach((cl) => {
      this._syncDedupClusterBadge(cl.id);
    });

    // Update rendered checkboxes & card states in the right detail pane without re-rendering KaTeX
    const detailEl = document.getElementById('dedup-detail-pane');
    const scopeRoot = (detailEl && typeof detailEl.querySelectorAll === 'function') ? detailEl : document;
    if (scopeRoot && typeof scopeRoot.querySelectorAll === 'function') {
      scopeRoot.querySelectorAll('.dedup-card-checkbox[data-card-id]').forEach((cb) => {
        const cid = String(cb.dataset?.cardId || '');
        const isChecked = selected.has(cid);
        cb.checked = isChecked;
        const container = typeof cb.closest === 'function' ? cb.closest('.dedup-compare-card') : null;
        if (container && container.classList) {
          container.classList.toggle('is-selected-delete', isChecked);
          const statusEl = typeof container.querySelector === 'function'
            ? container.querySelector('.dedup-compare-action-label')
            : null;
          if (statusEl) statusEl.textContent = isChecked ? 'Đánh dấu xóa' : 'Giữ lại';
        }
      });
    }

    this._syncDedupDeleteButton();
  },

  toggleDedupCardSelection(cardId, checked) {
    if (!cardId) return;
    const cid = String(cardId);
    if (!(this._dedupSelectedDeleteIds instanceof Set)) this._dedupSelectedDeleteIds = new Set();
    const nextChecked = Boolean(checked);
    if (nextChecked) this._dedupSelectedDeleteIds.add(cid);
    else this._dedupSelectedDeleteIds.delete(cid);

    if (typeof document !== 'undefined') {
      const escapedCid = cid.replace(/"/g, '\\"');
      const safeSelector = `.dedup-card-checkbox[data-card-id="${escapedCid}"]`;
      const detailEl = document.getElementById('dedup-detail-pane');
      const checkboxes = (detailEl && typeof detailEl.querySelectorAll === 'function'
        ? detailEl.querySelectorAll(safeSelector)
        : null) || (typeof document.querySelectorAll === 'function' ? document.querySelectorAll(safeSelector) : []);
      const list = checkboxes && checkboxes.length > 0
        ? Array.from(checkboxes)
        : (() => {
            const single = (detailEl && typeof detailEl.querySelector === 'function' ? detailEl.querySelector(safeSelector) : null)
              || (typeof document.querySelector === 'function' ? document.querySelector(safeSelector) : null);
            return single ? [single] : [];
          })();

      list.forEach((cb) => {
        cb.checked = nextChecked;
        const container = typeof cb.closest === 'function' ? cb.closest('.dedup-compare-card') : null;
        if (container && container.classList) {
          container.classList.toggle('is-selected-delete', nextChecked);
          const statusEl = typeof container.querySelector === 'function'
            ? container.querySelector('.dedup-compare-action-label')
            : null;
          if (statusEl) {
            statusEl.textContent = nextChecked ? 'Đánh dấu xóa' : 'Giữ lại';
          }
        }
      });

      let clusterId = this._dedupCardToClusterId instanceof Map ? this._dedupCardToClusterId.get(cid) : null;
      if (!clusterId && Array.isArray(this._dedupClusters)) {
        const found = this._dedupClusters.find((cl) => cl.cards.some((e) => String(e.card.id) === cid));
        if (found) clusterId = found.id;
      }
      if (clusterId) this._syncDedupClusterBadge(clusterId);
    }

    this._syncDedupDeleteButton();
  },

  dedupSelectRecommended() {
    this._dedupSelectedDeleteIds = new Set();
    (this._dedupClusters || []).forEach((cluster) => {
      if (_getClusterType(cluster) !== 'exact' || cluster.questionMediaMatch === false) return;
      cluster.cards.forEach((entry) => {
        if (!entry.isRecommendedKeep) {
          this._dedupSelectedDeleteIds.add(String(entry.card.id));
        }
      });
    });
    this._syncAllDedupSelectionUI();
  },

  dedupClearSelection() {
    this._dedupSelectedDeleteIds = new Set();
    this._syncAllDedupSelectionUI();
  },

  async executeDedupDelete() {
    const ids = Array.from(this._dedupSelectedDeleteIds || []);
    if (ids.length === 0) {
      this.showToast?.('Hãy chọn ít nhất 1 câu hỏi trùng lặp để xóa.', 'info');
      return { deletedCount: 0, deletedMediaIds: [] };
    }

    const selectedSet = new Set(ids);
    const fullDeleteClusters = (this._dedupClusters || []).filter(cl =>
      cl.cards.every(entry => selectedSet.has(String(entry.card.id)))
    ).length;
    const warningExtra = fullDeleteClusters > 0
      ? ` Lưu ý: có ${fullDeleteClusters} nhóm bạn đang chọn xóa toàn bộ các bản sao.`
      : '';

    const confirmed = await this.openConfirmDialog({
      title: 'Xác nhận xóa câu hỏi trùng lặp',
      message: `Bạn có chắc muốn xóa ${ids.length} câu hỏi trùng lặp đã chọn? Ảnh còn dùng chung với các câu được giữ lại sẽ được bảo toàn tự động.${warningExtra}`,
      confirmText: `Xóa ${ids.length} câu trùng`,
      cancelText: 'Hủy',
      danger: true
    });
    if (!confirmed) return { deletedCount: 0, deletedMediaIds: [] };

    let deletedCount = 0;
    const deletedMediaSet = new Set();
    for (const cardId of ids) {
      const res = await db.deleteCard(cardId);
      if (res && res.deleted) {
        deletedCount++;
        if (Array.isArray(res.deletedMediaIds)) {
          res.deletedMediaIds.forEach(mid => deletedMediaSet.add(mid));
        }
      }
    }

    if (this.activeSession && Array.isArray(this.activeSession.cards)) {
      this.activeSession.cards = this.activeSession.cards.filter(c => !selectedSet.has(String(c.id)));
    }

    if (typeof this.markDbDirty === 'function') this.markDbDirty();
    this._bankLastRenderSig = null;

    if (typeof this.updateGlobalStats === 'function') await this.updateGlobalStats();
    if (this.currentView === 'bank' && typeof this.renderQuestionBank === 'function') {
      await this.renderQuestionBank();
    } else if (this.currentView === 'decks' && typeof this.renderDecks === 'function') {
      await this.renderDecks();
    } else if (this.currentView === 'dashboard' && typeof this.renderDashboard === 'function') {
      await this.renderDashboard();
    }

    if (typeof db !== 'undefined' && db) {
      const [subjects, decks, allCards] = await Promise.all([
        typeof db.getAllSubjects === 'function' ? db.getAllSubjects() : [],
        typeof db.getAllDecks === 'function' ? db.getAllDecks() : [],
        typeof db.getAllCards === 'function' ? db.getAllCards() : []
      ]);
      this._dedupModalCache = {
        subjects: Array.isArray(subjects) ? subjects : [],
        decks: Array.isArray(decks) ? decks : [],
        allCards: Array.isArray(allCards) ? allCards : []
      };
    }
    this.runDuplicateScan();

    const deletedMediaIds = Array.from(deletedMediaSet);
    const mediaNote = deletedMediaIds.length > 0 ? `, giải phóng ${deletedMediaIds.length} ảnh mồ côi` : '';
    this.showToast?.(`Đã xóa ${deletedCount} câu hỏi trùng lặp${mediaNote}.`, 'success');
    return { deletedCount, deletedMediaIds };
  }
};
