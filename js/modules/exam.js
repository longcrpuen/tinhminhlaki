const _AI_REVIEW_MODE_LABELS = {
  exam: 'Thi thử',
  blind: 'Đoán đáp án',
  cram: 'Ôn thi gấp',
  sprint: 'Ôn thi gấp',
  srs: 'Lặp lại ngắt quãng',
  mistakes: 'Ôn câu sai',
  flashcard: 'Flashcard',
  free: 'Luyện tập',
  study: 'Luyện tập',
  topic: 'Ôn theo chủ đề',
  'bank-filter': 'Ngân hàng câu hỏi (đã lọc)'
};

function _stripLeadingOptionPrefix(rawOpt) {
  let text = '';
  if (rawOpt !== null && rawOpt !== undefined) {
    text = typeof rawOpt === 'object'
      ? String(rawOpt.text ?? rawOpt.content ?? rawOpt.value ?? '').trim()
      : String(rawOpt).trim();
  }
  const m = text.match(/^(?:[A-Ga-g])[\.\)\:]\s+(.*)$/s);
  return (m && m[1].trim().length > 0) ? m[1].trim() : text;
}

import { resolveCanonicalCorrectIndex, resolveCanonicalCorrectIndices } from '../csv-parser.js';

const _OPT_LETTER_REF_PATTERNS = [
  /(?<![\p{L}\p{N}_+#-])cả\s+(?:(?:hai|ba|bốn|2|3|4)\s+)?(?:(?:đáp\s+án|câu|phương\s+án|ý)\s+)?\(?[A-F]\)?(?:\s*[,&]\s*|\s+(?:và|hoặc|and|or)\s+)\(?[A-F]\)?(?![\p{L}\p{N}_+#-])/iu,
  /(?<![\p{L}\p{N}_+#-])(?:đáp\s+án|câu|phương\s+án|ý)\s+\(?[A-F]\)?(?![\p{L}\p{N}_+#-])/iu,
  /(?<![\p{L}\p{N}_+#-])(?:ngoại\s+trừ|trừ)\s+(?:(?:đáp\s+án|câu|phương\s+án|ý)\s+)?\(?[A-F]\)?(?![\p{L}\p{N}_+#-])/iu,
  /(?<![\p{L}\p{N}_+#-])\(?[A-F]\)?(?:\s*,\s*\(?[A-F]\)?)*\s*(?:và|&|hoặc|,)\s*\(?[A-F]\)?[\s(]+đều(?![\p{L}\p{N}_+#-])/iu,
  /(?<![\p{L}\p{N}_+#-])both\s+(?:(?:options?|choices?|answers?)\s+)?\(?[A-F]\)?\s*(?:and|&|,)\s*\(?[A-F]\)?(?![\p{L}\p{N}_+#-])/iu,
  /(?<![\p{L}\p{N}_+#-])\(?[A-F]\)?(?:\s*,\s*\(?[A-F]\)?)*\s*(?:and|&|or)\s*\(?[A-F]\)?\s+(?:are|is)\s+(?:both\s+|all\s+)?(?:correct|true|false|wrong|incorrect|valid|right)(?![\p{L}\p{N}_+#-])/iu,
  /(?<![\p{L}\p{N}_+#-])\(?[A-F]\)?\s*,\s*\(?[A-F]\)?\s*,?\s*(?:và|and|&)\s*\(?[A-F]\)?(?![\p{L}\p{N}_+#-])/iu,
  /(?<![\p{L}\p{N}_+#-])\(?[A-F]\)?\s*&\s*\(?[A-F]\)?(?![\p{L}\p{N}_+#-])(?=\s*(?:$|[.,;)]|đều|và|are|is|cả|đúng|sai))/iu,
  /^\s*\(?[A-F]\)?(?:\s*,\s*\(?[A-F]\)?)*\s*(?:&|và|and|hoặc|or|,)\s*\(?[A-F]\)?\s*\.?\s*$/iu
];

const _OPT_EXCEPT_EN_RE = /(?<![\p{L}\p{N}_+#-])(?:all\s+)?except(?:\s+for)?\s+(?:(?:options?|choices?|answers?)\s+)?(\(?[A-F]\)?)(?![\p{L}\p{N}_+#-])(\s+\p{L}+)?/iu;

const _OPT_CATCH_ALL_PATTERNS = [
  /(?<![\p{L}\p{N}_])tất\s+cả(?:\s+(?:các\s+)?(?:đáp\s+án|phương\s+án|ý|câu))?(?:\s+trên)?(?:\s+đều)?\s+(?:đúng|sai)(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])tất\s+cả\s+(?:các\s+)?(?:đáp\s+án|phương\s+án|ý\s+trên|câu\s+trên)(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])cả\s+(?:2|3|4|hai|ba|bốn)(?:\s+(?:đáp\s+án|phương\s+án|ý|câu))?(?:\s+trên)?\s+đều\s+(?:đúng|sai)(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])không(?:\s+có)?\s+(?:đáp\s+án|phương\s+án|câu|ý)\s+nào(?:\s+(?:đúng|trên|phù\s+hợp))?(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:all|none)\s+of\s+(?:the\s+above|these|the\s+options)(?![\p{L}\p{N}_])/iu
];

function _hasOptionLetterReference(text) {
  if (!text) return false;
  if (_OPT_LETTER_REF_PATTERNS.some((re) => re.test(text))) return true;
  const exMatch = text.match(_OPT_EXCEPT_EN_RE);
  if (exMatch) {
    const token = exMatch[1] || '';
    const trailingWord = (exMatch[2] || '').trim().toLowerCase();
    // Avoid matching English indefinite article "except a <noun>"
    if (token === 'a' && trailingWord && !/^(?:and|or|are|is)$/.test(trailingWord)) {
      return false;
    }
    return true;
  }
  return false;
}

function _isCatchAllOption(text) {
  if (!text) return false;
  return _OPT_CATCH_ALL_PATTERNS.some((re) => re.test(text));
}

function _resolvePureCorrectIndex(card) {
  return resolveCanonicalCorrectIndex(card);
}

function _resolvePureCorrectIndices(card) {
  return resolveCanonicalCorrectIndices(card);
}

function _dedupeAIReviewItems(items) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const byId = new Map();
  for (let i = 0; i < items.length; i++) {
    const rawItem = items[i];
    const card = rawItem?.card || (rawItem && typeof rawItem.question === 'string' ? rawItem : null);
    if (!card) continue;

    const key = (card.id !== undefined && card.id !== null && String(card.id).trim() !== '')
      ? String(card.id)
      : `__idx_${i}`;
    const isWrong = rawItem.isCorrect === false || (Array.isArray(rawItem.statuses) && rawItem.statuses.includes('Sai'));
    const isFlagged = Boolean(
      rawItem.flagged || rawItem.isFlagged || card.flagged || card.isFlagged ||
      (Array.isArray(rawItem.statuses) && rawItem.statuses.includes('Đánh dấu'))
    );

    const cType = card?.type ? String(card.type).trim().toLowerCase() : 'multiple_choice';
    const isInputType = cType === 'numeric' || cType === 'short_text' || cType === 'cloze';
    const rawVal = rawItem.userVal !== undefined ? rawItem.userVal : rawItem.userAns;
    const valStr = Array.isArray(rawVal)
      ? rawVal.map(v => String(v ?? '').trim()).filter(Boolean).join(' | ')
      : (rawVal !== undefined && rawVal !== null ? String(rawVal).trim() : '');
    const hasInputAns = isInputType && rawItem.isAnswered !== false && valStr !== '';
    const selectedIndices = cType === 'multi_select'
      ? (Array.isArray(rawItem.selectedIndices)
          ? rawItem.selectedIndices.filter(Number.isInteger)
          : (Array.isArray(rawItem.userAns) ? rawItem.userAns.filter(Number.isInteger) : []))
      : null;
    const selectedIdx = (!isInputType && cType !== 'multi_select')
      ? (Number.isInteger(rawItem.selectedIdx)
          ? rawItem.selectedIdx
          : (Number.isInteger(rawItem.userAns) && rawItem.isAnswered !== false ? rawItem.userAns : null))
      : null;
    const hasAnswer = isInputType
      ? hasInputAns
      : (cType === 'multi_select' ? (Array.isArray(selectedIndices) && selectedIndices.length > 0) : selectedIdx !== null);
    const shuffledOptions = Array.isArray(rawItem.shuffledOptions) && rawItem.shuffledOptions.length > 0
      ? rawItem.shuffledOptions
      : null;
    const explanation = typeof rawItem.explanation === 'string' ? rawItem.explanation : null;

    if (byId.has(key)) {
      const existing = byId.get(key);
      existing.isWrong = existing.isWrong || isWrong;
      existing.isFlagged = existing.isFlagged || isFlagged;
      if (!existing.hasAnswer && hasAnswer) {
        existing.selectedIdx = selectedIdx;
        existing.selectedIndices = selectedIndices;
        existing.userVal = hasInputAns ? valStr : '';
        existing.shuffledOptions = shuffledOptions || existing.shuffledOptions;
        existing.hasAnswer = true;
      }
      if (!existing.explanation && explanation) {
        existing.explanation = explanation;
      }
    } else {
      byId.set(key, {
        card,
        isWrong,
        isFlagged,
        selectedIdx,
        selectedIndices,
        userVal: hasInputAns ? valStr : '',
        hasAnswer,
        shuffledOptions,
        explanation
      });
    }
  }
  return Array.from(byId.values());
}

/** Format missed/flagged cards into Markdown optimized for pasting into an AI tutor. */
export function formatCardsForAIReview(items, { title, mode } = {}) {
  const deduped = _dedupeAIReviewItems(items);
  if (deduped.length === 0) return '';

  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const getLetter = (pos) => letters[pos] || String.fromCharCode(65 + pos);

  const metaParts = [];
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  if (cleanTitle) metaParts.push(`Chủ đề: ${cleanTitle}`);
  const cleanMode = typeof mode === 'string' ? mode.trim() : '';
  if (cleanMode) {
    const modeLabel = _AI_REVIEW_MODE_LABELS[cleanMode.toLowerCase()] || cleanMode;
    metaParts.push(`Chế độ: ${modeLabel}`);
  }
  metaParts.push(`Tổng số: ${deduped.length} câu`);

  const headerLines = [
    'Hãy đóng vai gia sư và giải thích chi tiết từng câu hỏi dưới đây (giữ nguyên các công thức LaTeX nếu có):',
    '1. Giải thích vì sao đáp án tôi chọn bị sai (nếu đã trả lời).',
    '2. Giải thích vì sao đáp án đúng là chính xác.',
    '3. Chỉ ra bẫy thường gặp hoặc kiến thức cốt lõi cần nhớ.',
    '',
    `> ${metaParts.join(' | ')}`
  ];

  const sections = [headerLines.join('\n')];

  deduped.forEach((rec, idx) => {
    const { card } = rec;
    const badges = [];
    if (rec.isWrong) badges.push('Sai');
    if (rec.isFlagged) badges.push('Đánh dấu');

    const lines = [];
    lines.push(`### Câu ${idx + 1}${badges.length ? ` [${badges.join(' • ')}]` : ''}`);
    lines.push(String(card.question || '').trim());

    const cType = card.type ? String(card.type).trim().toLowerCase() : 'multiple_choice';
    if (cType === 'numeric' || cType === 'short_text' || cType === 'cloze') {
      const typeLabel = cType === 'numeric' ? 'Trả lời số' : (cType === 'short_text' ? 'Điền ngắn' : 'Cloze');
      const expectedAns = cType === 'cloze' && Array.isArray(card.cloze_answers) && card.cloze_answers.length > 0
        ? card.cloze_answers.join(' | ')
        : String(card.correct_answer ?? '').trim();
      lines.push(`- **Dạng câu hỏi:** ${typeLabel}`);
      lines.push(`- **Bạn trả lời:** ${rec.hasAnswer ? rec.userVal : 'Chưa trả lời'}`);
      lines.push(`- **Đáp án đúng:** ${expectedAns}`);
    } else {
      let optList;
      if (rec.shuffledOptions) {
        optList = rec.shuffledOptions.map(o => ({
          text: _stripLeadingOptionPrefix(o),
          isCorrect: Boolean(o?.isCorrect)
        }));
      } else {
        const rawOpts = card.options || card.rawOptions || [];
        const correctSet = new Set(_resolvePureCorrectIndices(card));
        optList = rawOpts.map((o, pos) => ({
          text: _stripLeadingOptionPrefix(o),
          isCorrect: correctSet.has(pos)
        }));
      }

      optList.forEach((opt, pos) => {
        lines.push(`- **${getLetter(pos)}.** ${opt.text}`);
      });

      if (cType === 'multi_select') {
        const pickedList = (rec.selectedIndices || []).filter(i => i >= 0 && i < optList.length);
        lines.push(`- **Bạn chọn:** ${pickedList.length > 0 ? pickedList.map(i => `${getLetter(i)}. ${optList[i].text}`).join(' | ') : 'Chưa trả lời'}`);
        const correctList = optList.map((o, i) => (o.isCorrect ? `${getLetter(i)}. ${o.text}` : null)).filter(Boolean);
        if (correctList.length > 0) {
          lines.push(`- **Đáp án đúng:** ${correctList.join(' | ')}`);
        }
      } else {
        if (rec.selectedIdx !== null && rec.selectedIdx >= 0 && rec.selectedIdx < optList.length) {
          lines.push(`- **Bạn chọn:** ${getLetter(rec.selectedIdx)}. ${optList[rec.selectedIdx].text}`);
        } else {
          lines.push('- **Bạn chọn:** Chưa trả lời');
        }

        if (optList.length > 0) {
          const foundCorrect = optList.findIndex(o => o.isCorrect);
          const cPos = foundCorrect !== -1 ? foundCorrect : 0;
          lines.push(`- **Đáp án đúng:** ${getLetter(cPos)}. ${optList[cPos].text}`);
        }
      }
    }

    const expText = String(rec.explanation ?? card.explanation ?? '').trim();
    if (expText) {
      lines.push(`- **Giải thích sẵn có:** ${expText}`);
    }

    sections.push(lines.join('\n'));
  });

  return sections.join('\n\n').trim();
}

export const examModule = {
  smartShuffleOptions(preparedOptions) {
    if (!Array.isArray(preparedOptions)) return [];
    if (preparedOptions.length <= 1) return [...preparedOptions];

    const cleanedTexts = preparedOptions.map((opt) =>
      _stripLeadingOptionPrefix(opt).replace(/\s+/g, ' ').trim()
    );

    if (cleanedTexts.some((txt) => _hasOptionLetterReference(txt))) {
      return [...preparedOptions];
    }

    const doShuffle = (arr) => {
      if (typeof this?.shuffleArray === 'function') return this.shuffleArray(arr);
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    const regular = [];
    const pinned = [];
    preparedOptions.forEach((opt, idx) => {
      if (_isCatchAllOption(cleanedTexts[idx])) pinned.push(opt);
      else regular.push(opt);
    });

    if (pinned.length > 0) {
      if (regular.length <= 1) return [...regular, ...pinned];
      return [...doShuffle(regular), ...pinned];
    }

    return doShuffle(preparedOptions);
  },

  _getExamAvailableCards() {
    const cache = this._examModalCache;
    if (!cache) return null;
    if (typeof this._resolveScopedCards === 'function') {
      return this._resolveScopedCards({
        allCards: cache.allCards || [],
        decks: cache.decks || [],
        subjectId: this.selectedExamSubjectId || 'all',
        scopeMode: this.examScopeMode || 'subject',
        selectedDeckIds: this.selectedExamDeckIds,
        lockedDeckId: this.examScopeMode !== 'decks' ? this.currentDeckIdForExam : null
      });
    }
    return cache.allCards || [];
  },

  _syncExamCountUI() {
    this._reconcileDeckSelectionFromDom?.('exam-deck-chips', this.selectedExamDeckIds);
    const scopedCards = this._getExamAvailableCards();
    const available = Array.isArray(scopedCards) ? scopedCards.length : (this.currentExamAvailableCount || 0);
    this.currentExamAvailableCount = available;

    const availEl = document.getElementById('exam-available-count');
    if (availEl) availEl.textContent = `Khả dụng: ${available} câu hỏi`;

    const allNumEl = document.getElementById('exam-all-count-num');
    if (allNumEl) allNumEl.textContent = String(available);

    const optAll = document.getElementById('exam-count-option-all');
    if (optAll && optAll.dataset) {
      optAll.dataset.label = 'Tất cả (' + available + ' câu)';
    }

    const maxAllowed = Math.max(1, available);
    const customInput = document.getElementById('exam-custom-count-input');
    if (customInput) {
      customInput.min = '1';
      customInput.max = String(maxAllowed);
      const parsed = parseInt(customInput.value, 10);
      const clamped = Number.isFinite(parsed)
        ? Math.max(1, Math.min(maxAllowed, parsed))
        : Math.min(maxAllowed, 10);
      customInput.value = String(clamped);
      this.syncNumberStepper?.(customInput);
    }

    const maxHint = document.getElementById('exam-custom-count-max-hint');
    if (maxHint) maxHint.textContent = `Tối đa ${available} câu`;

    if (this.selectedExamCountMode === 'all') {
      const labelEl = document.getElementById('exam-count-dropdown-label');
      if (labelEl) labelEl.textContent = `Tất cả (${available} câu)`;
    }

    this._syncStartButtonState?.('btn-exam-start', available);
  },

  async openExamModal(deckId = null) {
    this.ensureModalMounted?.('modal-exam-setup');
    this.currentDeckIdForExam = deckId;
    this.selectedExamCountMode = '10';

    let subjects = [];
    let decks = [];
    let allCards = [];
    if (typeof db !== 'undefined' && db) {
      const [sRes, dRes, cRes] = await Promise.all([
        typeof db.getAllSubjects === 'function' ? db.getAllSubjects() : [],
        typeof db.getAllDecks === 'function' ? db.getAllDecks() : [],
        (deckId && typeof db.getAllCards !== 'function')
          ? (typeof db.getCardsByDeck === 'function' ? db.getCardsByDeck(deckId) : [])
          : (typeof db.getAllCards === 'function' ? db.getAllCards() : [])
      ]);
      subjects = Array.isArray(sRes) ? sRes : [];
      decks = Array.isArray(dRes) ? dRes : [];
      allCards = Array.isArray(cRes) ? cRes : [];
      if (deckId && allCards.length === 0 && typeof db.getCardsByDeck === 'function') {
        const fallback = await db.getCardsByDeck(deckId);
        if (Array.isArray(fallback)) allCards = fallback;
      }
    }

    const targetDeck = deckId ? decks.find(d => String(d.id) === String(deckId)) : null;
    this.selectedExamSubjectId = targetDeck?.subjectId || 'all';
    this.examScopeMode = deckId ? 'decks' : 'subject';
    this.selectedExamDeckIds = deckId ? new Set([String(deckId)]) : new Set();

    const countsBySubject = typeof this._buildSubjectCardCounts === 'function'
      ? this._buildSubjectCardCounts(allCards, decks)
      : new Map();
    this._examModalCache = { subjects, decks, allCards, countsBySubject };

    if (typeof this._renderModalSubjectDropdown === 'function') {
      this._renderModalSubjectDropdown({
        menuId: 'exam-subject-dropdown-menu',
        selectId: 'exam-subject-select',
        iconId: 'exam-subject-dropdown-icon',
        labelId: 'exam-subject-dropdown-label',
        action: 'select-exam-subject',
        subjects,
        selectedSubjectId: this.selectedExamSubjectId,
        countsBySubject,
        totalCount: allCards.length
      });
    }

    this._syncScopeToggleButtons?.('exam-scope-toggle', this.examScopeMode);
    const deckPickerWrap = document.getElementById('exam-deck-picker-wrap');
    if (deckPickerWrap) deckPickerWrap.hidden = (this.examScopeMode !== 'decks');
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks,
      allCards,
      subjectId: this.selectedExamSubjectId,
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });

    const select = document.getElementById('exam-question-count');
    if (select) select.value = '10';

    const labelEl = document.getElementById('exam-count-dropdown-label');
    if (labelEl) labelEl.textContent = '10 câu (Tiêu chuẩn)';

    const menu = document.getElementById('exam-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', String(item.dataset.val) === '10');
      });
    }

    const customRow = document.getElementById('exam-custom-count-row');
    if (customRow) customRow.hidden = true;

    this._syncExamCountUI();
    if (typeof this.renderExamHistoryPanel === 'function') {
      Promise.resolve(this.renderExamHistoryPanel()).catch(() => {});
    }

    const modal = document.getElementById('modal-exam-setup');
    if (modal) this._showModal(modal);
    if (typeof this.initNumberSteppers === 'function') this.initNumberSteppers(modal);
  },

  toggleExamSubjectDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('exam-subject-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('exam-subject-dropdown-wrap', e);
    }
  },

  selectExamSubject(subjectId, label) {
    const targetSubj = subjectId || 'all';
    this.selectedExamSubjectId = targetSubj;

    const select = document.getElementById('exam-subject-select');
    if (select) select.value = targetSubj;

    const cache = this._examModalCache || {};
    const matchedSubj = (cache.subjects || []).find(s => String(s.id) === String(targetSubj));

    const iconEl = document.getElementById('exam-subject-dropdown-icon');
    if (iconEl) {
      iconEl.innerHTML = targetSubj === 'all'
        ? (typeof this.getMonoSvg === 'function' ? this.getMonoSvg('globe') : '')
        : (typeof this.renderSubjectIcon === 'function' ? this.renderSubjectIcon(matchedSubj?.icon) : '');
    }

    const labelEl = document.getElementById('exam-subject-dropdown-label');
    if (labelEl) {
      labelEl.textContent = label || matchedSubj?.name || (targetSubj === 'all' ? 'Tất cả môn học' : 'Chưa phân loại');
    }

    const menu = document.getElementById('exam-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const isActive = item.dataset.subjectId === targetSubj;
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }

    if (!(this.selectedExamDeckIds instanceof Set)) this.selectedExamDeckIds = new Set();
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: targetSubj,
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });

    this._syncExamCountUI();
    this.closeAllCyberDropdowns();
  },

  setExamScope(scope) {
    const nextScope = scope === 'decks' ? 'decks' : 'subject';
    this.examScopeMode = nextScope;
    this._syncScopeToggleButtons?.('exam-scope-toggle', nextScope);
    const wrap = document.getElementById('exam-deck-picker-wrap');
    if (wrap) wrap.hidden = (nextScope !== 'decks');
    const cache = this._examModalCache || {};
    if (!(this.selectedExamDeckIds instanceof Set)) this.selectedExamDeckIds = new Set();
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedExamSubjectId || 'all',
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });
    this._syncExamCountUI();
  },

  toggleExamDeck(deckId) {
    if (!deckId) return;
    if (!(this.selectedExamDeckIds instanceof Set)) this.selectedExamDeckIds = new Set();
    const key = String(deckId);
    if (this.selectedExamDeckIds.has(key)) {
      this.selectedExamDeckIds.delete(key);
    } else {
      this.selectedExamDeckIds.add(key);
    }
    const cache = this._examModalCache || {};
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedExamSubjectId || 'all',
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });
    this._syncExamCountUI();
  },

  toggleAllExamDecks() {
    const cache = this._examModalCache || {};
    const scopedDecks = typeof this._getDecksForSubject === 'function'
      ? this._getDecksForSubject(cache.decks || [], this.selectedExamSubjectId || 'all')
      : (cache.decks || []);
    if (!(this.selectedExamDeckIds instanceof Set)) this.selectedExamDeckIds = new Set();
    const allSelected = scopedDecks.length > 0 && scopedDecks.every(d => this.selectedExamDeckIds.has(String(d.id)));
    if (allSelected) {
      scopedDecks.forEach(d => this.selectedExamDeckIds.delete(String(d.id)));
    } else {
      scopedDecks.forEach(d => this.selectedExamDeckIds.add(String(d.id)));
    }
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedExamSubjectId || 'all',
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });
    this._syncExamCountUI();
  },

  toggleExamCountDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('exam-count-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('exam-count-dropdown-wrap', e);
    }
  },

  selectExamQuestionCount(val, label) {
    const modeVal = String(val);
    this.selectedExamCountMode = modeVal;

    const select = document.getElementById('exam-question-count');
    if (select) select.value = modeVal;

    const available = this.currentExamAvailableCount || 0;
    const labelEl = document.getElementById('exam-count-dropdown-label');
    if (labelEl) {
      if (modeVal === 'all') {
        labelEl.textContent = `Tất cả (${available} câu)`;
      } else if (modeVal === 'custom') {
        labelEl.textContent = 'Tùy chỉnh số câu...';
      } else {
        labelEl.textContent = label || `${modeVal} câu`;
      }
    }

    const menu = document.getElementById('exam-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', String(item.dataset.val) === modeVal);
      });
    }

    const customRow = document.getElementById('exam-custom-count-row');
    if (customRow) customRow.hidden = (modeVal !== 'custom');

    if (modeVal === 'custom') {
      const customInput = document.getElementById('exam-custom-count-input');
      if (customInput) {
        const maxAllowed = Math.max(1, available || 1);
        const parsed = parseInt(customInput.value, 10);
        const clamped = Number.isFinite(parsed)
          ? Math.max(1, Math.min(maxAllowed, parsed))
          : Math.min(maxAllowed, 10);
        customInput.min = '1';
        customInput.max = String(maxAllowed);
        customInput.value = String(clamped);
        this.syncNumberStepper?.(customInput);
        customInput.focus?.();
      }
    }

    this.closeAllCyberDropdowns();
  },

  toggleExamTimeDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('exam-time-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('exam-time-dropdown-wrap', e);
    }
  },

  selectExamTimeLimit(val, label) {
    const select = document.getElementById('exam-time-limit');
    if (select) select.value = String(val);
    const labelEl = document.getElementById('exam-time-dropdown-label');
    if (labelEl) labelEl.textContent = label;
    const menu = document.getElementById('exam-time-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', Number(item.dataset.val) === Number(val));
      });
    }
    this.closeAllCyberDropdowns();
  },

  async startExamFromModal() {
    const rawMode = document.getElementById('exam-question-count')?.value || this.selectedExamCountMode || '10';
    const minutes = parseInt(document.getElementById('exam-time-limit')?.value || '10', 10) || 10;
    const timerEnabled = document.getElementById('exam-timer-enabled')?.checked ?? true;

    let all = this._getExamAvailableCards();
    if (!Array.isArray(all)) {
      all = this.currentDeckIdForExam
        ? await db.getCardsByDeck(this.currentDeckIdForExam)
        : await db.getAllCards();
    } else {
      all = all.slice();
    }

    if (!all || all.length === 0) {
      this.showToast('Không có câu hỏi khả dụng! Hãy chọn môn học hoặc ít nhất 1 bộ thẻ có câu hỏi.', 'warning');
      return;
    }

    const subjId = this.selectedExamSubjectId || 'all';
    const cache = this._examModalCache || {};
    const matchedSubj = (cache.subjects || []).find(s => String(s.id) === String(subjId));
    const selectedDecks = (this.examScopeMode === 'decks' && this.selectedExamDeckIds instanceof Set)
      ? Array.from(this.selectedExamDeckIds)
      : [];
    const resolvedDeckId = this.currentDeckIdForExam || (selectedDecks.length === 1 ? selectedDecks[0] : null);
    const matchedDeck = resolvedDeckId ? (cache.decks || []).find(d => String(d.id) === String(resolvedDeckId)) : null;

    const modal = document.getElementById('modal-exam-setup');
    if (modal) this._closeModal(modal);

    let count;
    if (rawMode === 'all') {
      count = all.length;
    } else if (rawMode === 'custom') {
      const parsed = parseInt(document.getElementById('exam-custom-count-input')?.value || '', 10);
      count = Number.isFinite(parsed)
        ? Math.max(1, Math.min(all.length, parsed))
        : Math.min(all.length, 10);
    } else {
      const parsed = parseInt(rawMode, 10);
      count = Number.isFinite(parsed) && parsed > 0
        ? Math.min(all.length, parsed)
        : Math.min(all.length, 10);
    }

    this._shuffleArray(all);
    const examCards = all.slice(0, count);

    this.clearPerQuestionTimer();
    this.hideExamReviewSection();
    const quizOptions = document.getElementById('quiz-options-container');
    if (quizOptions) quizOptions.innerHTML = '';
    const expBox = document.getElementById('quiz-explanation-box');
    if (expBox) expBox.classList.remove('show');
    const fastNext = document.getElementById('btn-quiz-fast-next');
    if (fastNext) {
      fastNext.classList.remove('show');
      fastNext.style.display = 'none';
    }
    const cardNext = document.getElementById('btn-quiz-card-next');
    if (cardNext) {
      cardNext.classList.remove('show');
      cardNext.style.display = 'none';
    }
    const nextBtn = document.getElementById('btn-quiz-next');
    if (nextBtn) {
      nextBtn.classList.remove('show');
      nextBtn.style.display = 'none';
    }
    this.clearActiveSessionState();

    const examDisplayMode = document.querySelector('input[name="exam-display-mode"]:checked')?.value || 'single';
    const examListEl = document.getElementById('exam-all-questions-list');
    if (examListEl) examListEl.innerHTML = '';
    const examPaletteEl = document.getElementById('exam-palette-bar');
    if (examPaletteEl) examPaletteEl.innerHTML = '';
    this._cancelExamBatchRenders();
    this._examPaletteState = null;

    const examTitle = matchedDeck?.name
      ? `Thi thử: ${matchedDeck.name}`
      : (matchedSubj?.name ? `Thi thử: ${matchedSubj.name}` : `Bài thi thử (${examCards.length} câu)`);

    this.activeSession = {
      sessionId: (typeof this._createSessionId === 'function')
        ? this._createSessionId('exam')
        : `exam_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      mode: 'exam',
      title: examTitle,
      subjectId: subjId,
      deckId: resolvedDeckId,
      startTime: Date.now(),
      deadlineAt: timerEnabled ? Date.now() + minutes * 60 * 1000 : null,
      displayMode: examDisplayMode,
      examLayout: examDisplayMode,
      cards: examCards,
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      timeLimitMinutes: minutes,
      timerEnabled: timerEnabled,
      timeRemainingSec: timerEnabled ? minutes * 60 : null,
      userAnswers: {},
      cardShuffledOptions: {},
      flaggedIndices: new Set(),
      answeredList: [],
      submitted: false,
      _isSubmitting: false,
      _submitRetryState: null
    };

    this.navigateTo('exam');
    this.initExamSession();
  },

  startExam(...args) {
    return this.startExamFromModal(...args);
  },

  _getExamFlagSet(session = this.activeSession) {
    if (!session) return new Set();
    if (session.flaggedIndices instanceof Set) return session.flaggedIndices;
    const nextSet = new Set(Array.isArray(session.flaggedIndices) ? session.flaggedIndices : []);
    session.flaggedIndices = nextSet;
    return nextSet;
  },

  _isExamQuestionFlagged(session, idx) {
    if (!session || !Number.isInteger(idx)) return false;
    return this._getExamFlagSet(session).has(idx);
  },

  _isExamCardAnswered(session, idx) {
    const val = session?.userAnswers?.[idx];
    if (Array.isArray(val)) {
      return val.some(v => typeof v === 'number' || String(v ?? '').trim() !== '');
    }
    return val !== undefined && val !== null && val !== '';
  },

  _attachExamBeforeUnload() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    if (this._examBeforeUnloadHandler) return;
    this._examBeforeUnloadHandler = (e) => {
      if (this.currentView === 'exam' && this.activeSession?.mode === 'exam' && !this.activeSession.submitted) {
        this.saveActiveSessionState?.(true);
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', this._examBeforeUnloadHandler);
  },

  _detachExamBeforeUnload() {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function' && this._examBeforeUnloadHandler) {
      window.removeEventListener('beforeunload', this._examBeforeUnloadHandler);
    }
    this._examBeforeUnloadHandler = null;
  },

  _examAllRenderGen: 0,
  _examAllRafId: null,
  _examAllMountUpTo: null,
  _examReviewRenderGen: 0,
  _examReviewRafId: null,
  _examReviewMountTarget: null,
  _examPaletteState: null,

  _cancelExamBatchRenders() {
    this._examAllRenderGen = (this._examAllRenderGen || 0) + 1;
    this._examReviewRenderGen = (this._examReviewRenderGen || 0) + 1;
    if (this._examAllRafId !== null && this._examAllRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._examAllRafId);
      this._examAllRafId = null;
    }
    if (this._examReviewRafId !== null && this._examReviewRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._examReviewRafId);
      this._examReviewRafId = null;
    }
    this._examAllMountUpTo = null;
    this._examReviewMountTarget = null;
  },

  _initExamAnsweredCount(session = this.activeSession) {
    if (!session) return 0;
    const total = Array.isArray(session.cards) ? session.cards.length : 0;
    let count = 0;
    for (let i = 0; i < total; i++) {
      if (this._isExamCardAnswered(session, i)) count++;
    }
    session._answeredCount = count;
    session._answeredCountReady = true;
    return count;
  },

  _applyExamAnswerChange(session, idx, mutateFn) {
    if (!session) return false;
    if (!session._answeredCountReady) this._initExamAnsweredCount(session);
    const wasAnswered = this._isExamCardAnswered(session, idx);
    mutateFn();
    const isAnsweredNow = this._isExamCardAnswered(session, idx);
    if (wasAnswered !== isAnsweredNow) {
      session._answeredCount = Math.max(0, (session._answeredCount || 0) + (isAnsweredNow ? 1 : -1));
    }
    return isAnsweredNow;
  },

  _appendExamBatchHtml(container, batchHtml) {
    if (!container || !batchHtml) return;
    if (typeof document !== 'undefined' && typeof container.appendChild === 'function') {
      const safeFrag = typeof this.createSafeFragment === 'function' ? this.createSafeFragment(batchHtml) : null;
      let nodes = null;
      if (safeFrag && safeFrag.children) {
        nodes = Array.from(safeFrag.children);
        container.appendChild(safeFrag);
      } else if (typeof document.createElement === 'function' && typeof document.createDocumentFragment === 'function') {
        const tempWrap = document.createElement('div');
        tempWrap.innerHTML = batchHtml;
        nodes = Array.from(tempWrap.children || []);
        const frag = document.createDocumentFragment();
        for (let i = 0; i < nodes.length; i++) frag.appendChild(nodes[i]);
        container.appendChild(frag);
      }
      if (nodes) {
        if (typeof this.hydrateMediaImages === 'function') {
          for (let i = 0; i < nodes.length; i++) this.hydrateMediaImages(nodes[i]);
        }
        return;
      }
    }
    container.innerHTML = (container.innerHTML || '') + batchHtml;
    if (typeof this.hydrateMediaImages === 'function') {
      this.hydrateMediaImages(container);
    }
  },

  _patchExamPaletteButton(session, idx) {
    if (!session || typeof document === 'undefined' || !Number.isInteger(idx) || idx < 0) return;
    const btn = document.getElementById(`exam-palette-btn-${idx}`);
    if (!btn) return;
    const isAnswered = this._isExamCardAnswered(session, idx);
    const isFlagged = this._isExamQuestionFlagged(session, idx);
    const isCurrent = !session.reviewMode && session.displayMode !== 'all' && session.currentIndex === idx;
    if (btn.classList) {
      if (!session.reviewMode) {
        btn.classList.toggle('answered', isAnswered);
        btn.classList.toggle('current', isCurrent);
      }
      btn.classList.toggle('flagged', isFlagged);
    }
    if (typeof btn.setAttribute === 'function' && !session.reviewMode) {
      btn.setAttribute('aria-label', `Câu ${idx + 1}${isFlagged ? ' (Đã đánh dấu)' : ''}`);
    }
  },

  _renderExamPalette(session = this.activeSession, { force = false } = {}) {
    if (!session || typeof document === 'undefined') return;
    const palette = document.getElementById('exam-palette-bar');
    if (!palette) return;
    const cards = Array.isArray(session.cards) ? session.cards : [];
    const reviewMode = Boolean(session.reviewMode);
    const state = this._examPaletteState;

    const canPatchExisting = Boolean(
      !force &&
      !reviewMode &&
      state &&
      state.paletteEl === palette &&
      state.session === session &&
      state.reviewMode === reviewMode &&
      state.count === cards.length &&
      cards.length > 0 &&
      document.getElementById('exam-palette-btn-0')
    );

    if (canPatchExisting) {
      const prevIdx = state.currentIndex;
      const nextIdx = session.currentIndex;
      if (Number.isInteger(prevIdx) && prevIdx !== nextIdx) {
        this._patchExamPaletteButton(session, prevIdx);
      }
      if (Number.isInteger(nextIdx)) {
        this._patchExamPaletteButton(session, nextIdx);
      }
      state.currentIndex = nextIdx;
      return;
    }

    const flagSet = this._getExamFlagSet(session);
    const reviewed = reviewMode
      ? new Map((session.answeredList || []).map(it => [it.index, it]))
      : null;
    palette.innerHTML = cards.map((_, idx) => {
      const isAnswered = this._isExamCardAnswered(session, idx);
      const isFlagged = flagSet.has(idx);
      const isCurrent = !reviewed && session.displayMode !== 'all' && session.currentIndex === idx;
      const isRight = reviewed?.get(idx)?.isCorrect;
      const cls = [
        'exam-palette-btn',
        reviewed ? (isRight ? 'correct' : 'wrong') : (isAnswered ? 'answered' : ''),
        isFlagged ? 'flagged' : '',
        isCurrent ? 'current' : ''
      ].filter(Boolean).join(' ');
      const verdict = reviewed ? (isRight ? ' (Đúng)' : ' (Sai)') : '';
      return `
        <button type="button" class="${cls}" id="exam-palette-btn-${idx}" data-action="exam-scroll-q" data-qidx="${idx}" aria-label="Câu ${idx + 1}${verdict}${isFlagged ? ' (Đã đánh dấu)' : ''}">
          ${idx + 1}
        </button>
      `;
    }).join('');
    this._examPaletteState = {
      paletteEl: palette,
      session,
      reviewMode,
      count: cards.length,
      currentIndex: session.currentIndex
    };
  },

  _syncExamFlagButtonUI(idx) {
    const session = this.activeSession;
    if (!session || typeof document === 'undefined') return;
    const isFlagged = this._isExamQuestionFlagged(session, idx);
    const paletteBtn = document.getElementById(`exam-palette-btn-${idx}`);
    if (paletteBtn) paletteBtn.classList.toggle('flagged', isFlagged);

    if (idx === session.currentIndex) {
      const singleBtn = document.getElementById('btn-exam-flag');
      if (singleBtn) {
        singleBtn.classList.toggle('flagged', isFlagged);
        singleBtn.setAttribute('aria-pressed', isFlagged ? 'true' : 'false');
        const lbl = document.getElementById('btn-exam-flag-label');
        if (lbl) lbl.textContent = isFlagged ? 'Đã đánh dấu' : 'Đánh dấu';
      }
      const singleHint = document.getElementById('exam-single-flag-hint');
      if (singleHint) singleHint.hidden = !isFlagged;
    }

    const listBtn = document.getElementById(`btn-exam-flag-${idx}`);
    if (listBtn) {
      listBtn.classList.toggle('flagged', isFlagged);
      listBtn.setAttribute('aria-pressed', isFlagged ? 'true' : 'false');
      const lbl = listBtn.querySelector('.exam-flag-btn-label');
      if (lbl) lbl.textContent = isFlagged ? 'Đã đánh dấu' : 'Đánh dấu';
    }
  },

  toggleExamQuestionFlag(qIdx) {
    const session = this.activeSession;
    if (!session || session.mode !== 'exam' || session.submitted) return;
    const targetIdx = Number.isInteger(qIdx) ? qIdx : (session.currentIndex || 0);
    if (targetIdx < 0 || targetIdx >= (session.cards || []).length) return;
    const flagSet = this._getExamFlagSet(session);
    if (flagSet.has(targetIdx)) {
      flagSet.delete(targetIdx);
    } else {
      flagSet.add(targetIdx);
    }
    this._syncExamFlagButtonUI(targetIdx);
    this.saveActiveSessionState?.();
  },

  examJumpToQuestion(qIdx) {
    const session = this.activeSession;
    if (!session || !Number.isInteger(qIdx) || qIdx < 0 || qIdx >= (session.cards || []).length) return;
    if (session.reviewMode) {
      if (!document.getElementById(`exam-review-item-${qIdx}`)) {
        const mountedInCurrent = typeof this._examReviewMountTarget === 'function'
          ? this._examReviewMountTarget(qIdx)
          : false;
        if (!mountedInCurrent) {
          this.renderExamReviewSection(session, 'all');
          if (typeof this._examReviewMountTarget === 'function') {
            this._examReviewMountTarget(qIdx);
          }
        }
      }
      document.getElementById(`exam-review-item-${qIdx}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (session.displayMode === 'all') {
      if (!document.getElementById(`exam-q-item-${qIdx}`) && typeof this._examAllMountUpTo === 'function') {
        this._examAllMountUpTo(qIdx);
      }
      document.getElementById(`exam-q-item-${qIdx}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!session.submitted) {
      session.currentIndex = qIdx;
      this.saveActiveSessionState?.();
      this.renderExamQuestion();
    }
  },

  _syncExamDeadlineTimer(session = this.activeSession, nowMs = Date.now()) {
    if (!session || !session.timerEnabled) return null;
    if (!Number.isFinite(session.deadlineAt)) {
      const remSec = Number.isFinite(session.timeRemainingSec)
        ? Math.max(0, session.timeRemainingSec)
        : Math.max(0, (Number(session.timeLimitMinutes) || 10) * 60);
      session.deadlineAt = nowMs + remSec * 1000;
    }
    const remainingSec = Math.max(0, Math.ceil((session.deadlineAt - nowMs) / 1000));
    session.timeRemainingSec = remainingSec;
    return remainingSec;
  },

  initExamSession() {
    const session = this.activeSession;
    if (!session) return;

    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainEl = document.querySelector('.app-main');
    if (mainEl) mainEl.scrollTop = 0;

    if (this.examTimerInterval) {
      clearInterval(this.examTimerInterval);
      this.examTimerInterval = null;
    }

    this._attachExamBeforeUnload();
    this._examPaletteState = null;
    this._initExamAnsweredCount(session);

    const timerDisplay = document.getElementById('exam-timer-display');
    const formatClock = (sec) => {
      const safe = Math.max(0, sec || 0);
      const m = Math.floor(safe / 60).toString().padStart(2, '0');
      const s = (safe % 60).toString().padStart(2, '0');
      return `${m}:${s}`;
    };

    if (!session.timerEnabled) {
      if (timerDisplay) timerDisplay.textContent = 'Không giới hạn';
    } else {
      const initialRemaining = this._syncExamDeadlineTimer(session, Date.now());
      if (timerDisplay) timerDisplay.textContent = formatClock(initialRemaining);
      if (initialRemaining <= 0) {
        this.submitExam({ fromExpiry: true });
      } else {
        let tickSaveCounter = 0;
        this.examTimerInterval = setInterval(() => {
          if (session.submitted || session._isSubmitting) {
            clearInterval(this.examTimerInterval);
            this.examTimerInterval = null;
            return;
          }
          const rem = this._syncExamDeadlineTimer(session, Date.now());
          if (rem <= 0) {
            clearInterval(this.examTimerInterval);
            this.examTimerInterval = null;
            if (timerDisplay) timerDisplay.textContent = formatClock(0);
            this.submitExam({ fromExpiry: true });
            return;
          }
          if (timerDisplay) timerDisplay.textContent = formatClock(rem);
          tickSaveCounter++;
          if (tickSaveCounter % 10 === 0) {
            this.saveActiveSessionState?.();
          }
        }, 1000);
      }
    }

    this.renderExamQuestion();
    this.saveActiveSessionState?.();
  },

  renderExamQuestion() {
    const session = this.activeSession;
    if (!session) return;

    if (session.displayMode === 'all') {
      this.renderExamAllQuestions();
      return;
    }

    const singleWrap = document.getElementById('exam-single-card-wrap');
    const allWrap = document.getElementById('exam-all-questions-wrap');
    const submitHeaderBtn = document.getElementById('btn-exam-header-submit');
    if (singleWrap) singleWrap.style.display = 'block';
    if (allWrap) allWrap.style.display = 'none';
    if (submitHeaderBtn) submitHeaderBtn.style.display = 'none';

    const card = session.cards[session.currentIndex];
    const total = session.cards.length;
    const current = session.currentIndex + 1;
    const cardType = typeof this.getCardType === 'function' ? this.getCardType(card) : (card?.type || 'multiple_choice');

    document.getElementById('exam-q-counter').textContent = `Câu ${current} / ${total}`;
    const typeBadgeEl = document.getElementById('exam-card-type-badge');
    if (typeBadgeEl) {
      const badgeHtml = typeof this.getCardTypeBadgeHtml === 'function' ? this.getCardTypeBadgeHtml(card) : '';
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(typeBadgeEl, badgeHtml);
      else typeBadgeEl.innerHTML = badgeHtml;
    }

    const examQText = document.getElementById('exam-q-text');
    if (examQText) {
      const qHtml = (cardType === 'cloze' && typeof this.formatClozeQuestion === 'function')
        ? this.formatClozeQuestion(card.question, { mode: 'masked' })
        : this.formatRichText(card.question);
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(examQText, qHtml);
      else examQText.innerHTML = qHtml;
    }

    const examImgWrap = document.getElementById('exam-q-image-wrap');
    if (examImgWrap) {
      const qImgs = this.getCardImages(card);
      if (qImgs.length > 0) {
        examImgWrap.innerHTML = this.renderCardImagesHtml(qImgs, 'Hình câu hỏi', false);
        examImgWrap.style.display = 'block';
        if (typeof this.hydrateMediaImages === 'function') {
          this.hydrateMediaImages(examImgWrap);
        }
      } else {
        const badgeHtml = this.renderMissingImageBadgeHtml(card);
        if (badgeHtml) {
          examImgWrap.innerHTML = badgeHtml;
          examImgWrap.style.display = 'block';
        } else {
          examImgWrap.innerHTML = '';
          examImgWrap.style.display = 'none';
        }
      }
    }

    const optContainer = document.getElementById('exam-options-container');
    const numericContainer = document.getElementById('exam-numeric-container');
    const numericInput = document.getElementById('exam-numeric-input');
    const numericLabel = document.getElementById('exam-numeric-label');
    const examClozeInputs = document.getElementById('exam-cloze-inputs');
    const isInputType = card.type === 'numeric' || cardType === 'short_text' || cardType === 'cloze';

    if (isInputType) {
      if (optContainer) optContainer.style.display = 'none';
      if (numericContainer) {
        numericContainer.classList.remove('is-hidden');
        numericContainer.style.display = 'block';
      }
      const expectedBlanks = cardType === 'cloze' && typeof this._getClozeExpectedBlanks === 'function'
        ? this._getClozeExpectedBlanks(card)
        : [];
      const isMultiBlankCloze = cardType === 'cloze' && expectedBlanks.length >= 2;
      const clozeMeta = cardType === 'cloze' && typeof this.extractClozeBlanks === 'function'
        ? this.extractClozeBlanks(card.question || '')
        : [];

      if (numericLabel) {
        numericLabel.textContent = cardType === 'numeric'
          ? 'Nhập đáp án số:'
          : (cardType === 'short_text'
            ? 'Nhập câu trả lời ngắn:'
            : (isMultiBlankCloze ? 'Điền các chỗ trống theo thứ tự:' : 'Điền từ / cụm từ còn thiếu:'));
      }

      if (isMultiBlankCloze && examClozeInputs) {
        if (numericInput) numericInput.classList.add('is-hidden');
        examClozeInputs.classList.remove('is-hidden');
        const curArr = Array.isArray(session.userAnswers[session.currentIndex]) ? session.userAnswers[session.currentIndex] : [];
        const fieldsHtml = expectedBlanks.map((_, bIdx) => {
          const hint = clozeMeta[bIdx]?.hint || '';
          const ph = hint ? `Gợi ý: ${hint}` : `Nhập đáp án chỗ trống ${bIdx + 1}...`;
          return `
            <div class="quiz-cloze-field">
              <label class="quiz-cloze-label" for="exam-cloze-input-${bIdx}">Chỗ trống ${bIdx + 1}:</label>
              <input type="text" id="exam-cloze-input-${bIdx}" class="numeric-input exam-cloze-input" data-cloze-idx="${bIdx}" data-input-action="exam-cloze-input" placeholder="${this._escapeHtml(ph)}" value="${this._escapeHtml(String(curArr[bIdx] ?? ''))}" autocomplete="off">
            </div>
          `;
        }).join('');
        if (typeof this.setSafeHtml === 'function') this.setSafeHtml(examClozeInputs, fieldsHtml);
        else examClozeInputs.innerHTML = fieldsHtml;
      } else {
        if (examClozeInputs) {
          examClozeInputs.classList.add('is-hidden');
          examClozeInputs.innerHTML = '';
        }
        if (numericInput) {
          numericInput.classList.remove('is-hidden');
          numericInput.inputMode = cardType === 'numeric' ? 'decimal' : 'text';
          const firstHint = clozeMeta[0]?.hint || '';
          numericInput.placeholder = cardType === 'numeric'
            ? 'Ví dụ: 3.14 hoặc 12,5'
            : (cardType === 'cloze'
              ? (firstHint ? `Gợi ý: ${firstHint}` : 'Nhập từ / cụm từ còn thiếu...')
              : 'Nhập câu trả lời ngắn...');
          numericInput.value = session.userAnswers[session.currentIndex] !== undefined ? String(session.userAnswers[session.currentIndex]) : '';
          numericInput.focus();
        }
      }
    } else {
      if (numericContainer) {
        numericContainer.classList.add('is-hidden');
        numericContainer.style.display = 'none';
      }
      if (optContainer) {
        optContainer.style.removeProperty('display');
        optContainer.classList.remove('layout-single-column');
        optContainer.innerHTML = '';
      }

      const isMulti = cardType === 'multi_select';
      session.cardShuffledOptions = session.cardShuffledOptions || {};
      let shuffledList = session.cardShuffledOptions[session.currentIndex];
      if (!shuffledList) {
        const correctIndices = typeof this.getCorrectOptionIndices === 'function'
          ? this.getCorrectOptionIndices(card)
          : [this.getCorrectOptionIndex(card)].filter(i => i >= 0);
        const correctSet = new Set(correctIndices);
        shuffledList = (card.options || []).map((text, idx) => {
          const rawOpt = card.rawOptions && card.rawOptions[idx];
          const optImg = (rawOpt && rawOpt.image) || (typeof text === 'object' && text !== null ? text.image : null) || null;
          return {
            text: typeof text === 'string' ? text : (text?.text || ''),
            image: optImg,
            origIdx: idx,
            isCorrect: correctSet.has(idx)
          };
        });
        shuffledList = this.smartShuffleOptions(shuffledList);
        session.cardShuffledOptions[session.currentIndex] = shuffledList;
      }

      const selectedMultiSet = new Set(
        isMulti && Array.isArray(session.userAnswers[session.currentIndex])
          ? session.userAnswers[session.currentIndex]
          : []
      );

      shuffledList.forEach((opt, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = isMulti ? 'quiz-option-btn quiz-option-btn--multi' : 'quiz-option-btn';
        const isSelected = isMulti ? selectedMultiSet.has(idx) : (session.userAnswers[session.currentIndex] === idx);
        if (isMulti) {
          btn.setAttribute('role', 'checkbox');
          btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
        }
        if (isSelected) {
          btn.classList.add('selected');
          btn.classList.add('exam-option-selected');
        }

        const { letter, cleanText } = this.cleanOptionText(opt.text, idx);
        const optImg = opt.image || (card.rawOptions && card.rawOptions[opt.origIdx]?.image) || null;
        const optImgHtml = optImg ? this.renderCardImageHtml(optImg, 'Đáp án ' + letter, true) : '';
        const checkboxHtml = isMulti ? '<span class="quiz-option-checkbox" aria-hidden="true"></span>' : '';

        const optBtnHtml = `
          ${checkboxHtml}
          <span class="quiz-option-letter select-none">${letter}.</span>
          <div class="quiz-option-content">
            ${cleanText ? `<div class="quiz-option-text">${this.formatRichText(cleanText)}</div>` : ''}
            ${optImgHtml}
          </div>
        `;
        if (typeof this.setSafeHtml === 'function') this.setSafeHtml(btn, optBtnHtml);
        else btn.innerHTML = optBtnHtml;
        btn.addEventListener('click', () => {
          this.selectExamOption(idx);
        });
        if (optContainer) optContainer.appendChild(btn);
      });
      if (optContainer && typeof this.hydrateMediaImages === 'function') {
        this.hydrateMediaImages(optContainer);
      }
    }

    if (optContainer) {
      const hasWideOption = (card.options || []).some(opt => this.isWideMatrixOrTableOption(opt));
      optContainer.dataset.hasWideOption = hasWideOption ? '1' : '0';
      this.adaptOptionsLayout(optContainer, card.options);
    }

    const prevBtn = document.getElementById('btn-exam-prev');
    if (prevBtn) prevBtn.disabled = session.currentIndex === 0;
    const nextBtn = document.getElementById('btn-exam-next');
    if (nextBtn) {
      nextBtn.textContent = session.currentIndex === total - 1 ? 'Nộp bài' : 'Câu sau';
    }

    this._renderExamPalette(session);
    this._syncExamFlagButtonUI(session.currentIndex);
  },

  _buildExamAllQuestionItemHtml(session, card, idx, total) {
    const cardType = typeof this.getCardType === 'function' ? this.getCardType(card) : (card?.type || 'multiple_choice');
    const userAns = session.userAnswers[idx];
    const qImgs = this.getCardImages(card);
    const isFlagged = this._isExamQuestionFlagged(session, idx);
    const hasUserAns = this._isExamCardAnswered(session, idx);
    const typeBadge = typeof this.getCardTypeBadgeHtml === 'function' ? this.getCardTypeBadgeHtml(card) : '';
    const qRendered = (cardType === 'cloze' && typeof this.formatClozeQuestion === 'function')
      ? this.formatClozeQuestion(card.question, { mode: 'masked' })
      : this.formatRichText(card.question);

    let html = `
      <div class="quiz-card exam-lms-item exam-lms-item--spaced" id="exam-q-item-${idx}">
        <div class="exam-lms-item-header">
          <div class="exam-lms-item-title-group">
            <span class="exam-lms-item-num">Câu ${idx + 1} / ${total}</span>
            ${typeBadge}
          </div>
          <div class="exam-lms-item-actions">
            <span id="exam-status-badge-${idx}" class="subject-badge exam-status-badge${hasUserAns ? '' : ' is-hidden'}">Đã trả lời</span>
            <button type="button" id="btn-exam-flag-${idx}" class="btn btn-secondary exam-flag-btn${isFlagged ? ' flagged' : ''}" data-action="exam-toggle-flag" data-qidx="${idx}" aria-pressed="${isFlagged ? 'true' : 'false'}">
              <svg class="mono-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>
              <span class="exam-flag-btn-label">${isFlagged ? 'Đã đánh dấu' : 'Đánh dấu'}</span>
            </button>
          </div>
        </div>
        <h3 class="quiz-question-text exam-lms-question-text">
          ${qRendered}
        </h3>
        ${qImgs.length > 0 ? this.renderCardImagesHtml(qImgs, 'Hình câu hỏi', false) : this.renderMissingImageBadgeHtml(card)}
    `;

    if (cardType === 'numeric' || cardType === 'short_text' || cardType === 'cloze') {
      const expectedBlanks = cardType === 'cloze' && typeof this._getClozeExpectedBlanks === 'function'
        ? this._getClozeExpectedBlanks(card)
        : [];
      const isMultiBlankCloze = cardType === 'cloze' && expectedBlanks.length >= 2;
      const clozeMeta = cardType === 'cloze' && typeof this.extractClozeBlanks === 'function'
        ? this.extractClozeBlanks(card.question || '')
        : [];

      if (isMultiBlankCloze) {
        const curArr = Array.isArray(userAns) ? userAns : [];
        html += `
          <div class="numeric-input-card">
            <label class="numeric-label">Điền các chỗ trống theo thứ tự:</label>
            <div class="quiz-cloze-inputs">
              ${expectedBlanks.map((_, bIdx) => {
                const hint = clozeMeta[bIdx]?.hint || '';
                const ph = hint ? `Gợi ý: ${hint}` : `Nhập đáp án chỗ trống ${bIdx + 1}...`;
                return `
                  <div class="quiz-cloze-field">
                    <label class="quiz-cloze-label">Chỗ trống ${bIdx + 1}:</label>
                    <input type="text" class="numeric-input exam-lms-cloze-input" data-card-idx="${idx}" data-cloze-idx="${bIdx}" placeholder="${this._escapeHtml(ph)}" value="${this._escapeHtml(String(curArr[bIdx] ?? ''))}">
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `;
      } else {
        const lbl = cardType === 'numeric'
          ? 'Nhập đáp án số:'
          : (cardType === 'short_text' ? 'Nhập câu trả lời ngắn:' : 'Điền từ / cụm từ còn thiếu:');
        const firstHint = clozeMeta[0]?.hint || '';
        const ph = cardType === 'numeric'
          ? 'Ví dụ: 3.14 hoặc 12,5'
          : (cardType === 'cloze'
            ? (firstHint ? `Gợi ý: ${firstHint}` : 'Nhập từ / cụm từ còn thiếu...')
            : 'Nhập câu trả lời ngắn...');
        html += `
          <div class="numeric-input-card">
            <label class="numeric-label">${lbl}</label>
            <div class="numeric-input-row">
              <input type="text" inputmode="${cardType === 'numeric' ? 'decimal' : 'text'}" class="numeric-input exam-lms-numeric-input" data-card-idx="${idx}" placeholder="${this._escapeHtml(ph)}" value="${userAns !== undefined ? this._escapeHtml(String(userAns)) : ''}">
            </div>
          </div>
        `;
      }
    } else {
      const isMulti = cardType === 'multi_select';
      let shuffledList = session.cardShuffledOptions[idx];
      if (!shuffledList) {
        const correctIndices = typeof this.getCorrectOptionIndices === 'function'
          ? this.getCorrectOptionIndices(card)
          : [this.getCorrectOptionIndex(card)].filter(i => i >= 0);
        const correctSet = new Set(correctIndices);
        shuffledList = (card.options || []).map((text, origIdx) => {
          const rawOpt = card.rawOptions && card.rawOptions[origIdx];
          const optImg = (rawOpt && rawOpt.image) || (typeof text === 'object' && text !== null ? text.image : null) || null;
          return {
            text: typeof text === 'string' ? text : (text?.text || ''),
            image: optImg,
            origIdx: origIdx,
            isCorrect: correctSet.has(origIdx)
          };
        });
        shuffledList = this.smartShuffleOptions(shuffledList);
        session.cardShuffledOptions[idx] = shuffledList;
      }

      const hasWideOption = (card.options || []).some(opt => this.isWideMatrixOrTableOption(opt));
      const singleColClass = hasWideOption ? ' layout-single-column quiz-options--single-col' : '';
      const selectedMultiSet = new Set(isMulti && Array.isArray(userAns) ? userAns : []);
      html += `<div class="quiz-options-list${singleColClass}" id="exam-lms-options-${idx}">`;
      shuffledList.forEach((opt, optIdx) => {
        const isSelected = isMulti ? selectedMultiSet.has(optIdx) : (userAns === optIdx);
        const { letter, cleanText } = this.cleanOptionText(opt.text, optIdx);
        const optImg = opt.image || (card.rawOptions && card.rawOptions[opt.origIdx]?.image) || null;
        const optImgHtml = optImg ? this.renderCardImageHtml(optImg, 'Đáp án ' + letter, true) : '';
        const multiCls = isMulti ? ' quiz-option-btn--multi' : '';
        const roleAttrs = isMulti ? ` role="checkbox" aria-checked="${isSelected ? 'true' : 'false'}"` : '';
        const checkboxHtml = isMulti ? '<span class="quiz-option-checkbox" aria-hidden="true"></span>' : '';
        html += `
          <button type="button" class="quiz-option-btn exam-lms-opt-btn${multiCls} ${isSelected ? 'selected exam-option-selected' : ''}" data-card-idx="${idx}" data-opt-idx="${optIdx}" data-multi="${isMulti ? '1' : '0'}"${roleAttrs}>
            ${checkboxHtml}
            <span class="quiz-option-letter select-none">${letter}.</span>
            <div class="quiz-option-content">
              ${cleanText ? `<div class="quiz-option-text">${this.formatRichText(cleanText)}</div>` : ''}
              ${optImgHtml}
            </div>
          </button>
        `;
      });
      html += `</div>`;
    }

    html += `</div>`;
    return html;
  },

  _bindExamAllListDelegation(listEl) {
    if (!listEl || listEl._examDelegatedBound || typeof listEl.addEventListener !== 'function') return;
    listEl._examDelegatedBound = true;

    const syncAllCardStatus = (session, cardIdx, isAnsweredNow) => {
      const paletteBtn = document.getElementById(`exam-palette-btn-${cardIdx}`);
      if (paletteBtn) paletteBtn.classList.toggle('answered', isAnsweredNow);

      const statusBadge = document.getElementById(`exam-status-badge-${cardIdx}`);
      if (statusBadge) {
        statusBadge.classList.toggle('is-hidden', !isAnsweredNow);
        statusBadge.style.display = isAnsweredNow ? 'inline-flex' : 'none';
      }

      const counterEl = document.getElementById('exam-q-counter');
      const total = Array.isArray(session.cards) ? session.cards.length : 0;
      if (counterEl) counterEl.textContent = `Đã làm: ${session._answeredCount || 0} / ${total}`;
      this.saveActiveSessionState?.();
    };

    listEl.addEventListener('click', (e) => {
      const session = this.activeSession;
      if (!session || session.mode !== 'exam' || session.submitted || session.displayMode !== 'all') return;
      const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.exam-lms-opt-btn') : null;
      if (!btn) return;
      const cardIdx = parseInt(btn.getAttribute('data-card-idx'), 10);
      const optIdx = parseInt(btn.getAttribute('data-opt-idx'), 10);
      if (!Number.isInteger(cardIdx) || !Number.isInteger(optIdx)) return;
      const isMulti = btn.getAttribute('data-multi') === '1';
      const optsBox = document.getElementById(`exam-lms-options-${cardIdx}`);

      const isAnsweredNow = this._applyExamAnswerChange(session, cardIdx, () => {
        if (isMulti) {
          const curArr = Array.isArray(session.userAnswers[cardIdx]) ? session.userAnswers[cardIdx] : [];
          const set = new Set(curArr);
          if (set.has(optIdx)) set.delete(optIdx);
          else set.add(optIdx);
          session.userAnswers[cardIdx] = Array.from(set).sort((a, b) => a - b);
          if (optsBox) {
            optsBox.querySelectorAll('.exam-lms-opt-btn').forEach(b => {
              const oIdx = parseInt(b.getAttribute('data-opt-idx'), 10);
              const active = set.has(oIdx);
              b.classList.toggle('selected', active);
              b.classList.toggle('exam-option-selected', active);
              b.setAttribute('aria-checked', active ? 'true' : 'false');
            });
          }
        } else {
          session.userAnswers[cardIdx] = optIdx;
          if (optsBox) {
            optsBox.querySelectorAll('.exam-lms-opt-btn').forEach(b => {
              const isMatch = b === btn;
              b.classList.toggle('selected', isMatch);
              b.classList.toggle('exam-option-selected', isMatch);
            });
          }
        }
      });

      syncAllCardStatus(session, cardIdx, isAnsweredNow);
    });

    listEl.addEventListener('input', (e) => {
      const session = this.activeSession;
      if (!session || session.mode !== 'exam' || session.submitted || session.displayMode !== 'all') return;
      const target = e.target;
      if (!target || !target.classList) return;

      if (target.classList.contains('exam-lms-numeric-input')) {
        const cardIdx = parseInt(target.getAttribute('data-card-idx'), 10);
        if (!Number.isInteger(cardIdx)) return;
        const val = String(target.value || '').trim();
        const isAnsweredNow = this._applyExamAnswerChange(session, cardIdx, () => {
          session.userAnswers[cardIdx] = val;
        });
        syncAllCardStatus(session, cardIdx, isAnsweredNow);
      } else if (target.classList.contains('exam-lms-cloze-input')) {
        const cardIdx = parseInt(target.getAttribute('data-card-idx'), 10);
        const clozeIdx = parseInt(target.getAttribute('data-cloze-idx'), 10);
        if (!Number.isInteger(cardIdx) || !Number.isInteger(clozeIdx)) return;
        const val = String(target.value || '').trim();
        const isAnsweredNow = this._applyExamAnswerChange(session, cardIdx, () => {
          const arr = Array.isArray(session.userAnswers[cardIdx]) ? session.userAnswers[cardIdx].slice() : [];
          arr[clozeIdx] = val;
          session.userAnswers[cardIdx] = arr;
        });
        syncAllCardStatus(session, cardIdx, isAnsweredNow);
      }
    });
  },

  renderExamAllQuestions() {
    const session = this.activeSession;
    if (!session) return;

    const singleWrap = document.getElementById('exam-single-card-wrap');
    const allWrap = document.getElementById('exam-all-questions-wrap');
    const submitHeaderBtn = document.getElementById('btn-exam-header-submit');
    if (singleWrap) singleWrap.style.display = 'none';
    if (allWrap) allWrap.style.display = 'block';
    if (submitHeaderBtn) submitHeaderBtn.style.display = 'inline-flex';

    const total = session.cards.length;
    const answeredCount = session._answeredCountReady
      ? (session._answeredCount || 0)
      : this._initExamAnsweredCount(session);
    const counterEl = document.getElementById('exam-q-counter');
    if (counterEl) counterEl.textContent = `Đã làm: ${answeredCount} / ${total}`;

    this._renderExamPalette(session);

    const listEl = document.getElementById('exam-all-questions-list');
    if (!listEl) return;
    this._bindExamAllListDelegation(listEl);

    if (listEl.children.length === 0) {
      this._cancelExamBatchRenders();
      const gen = this._examAllRenderGen;
      session.cardShuffledOptions = session.cardShuffledOptions || {};

      const INITIAL_BATCH = 8;
      const CHUNK_SIZE = 8;
      let renderedCount = 0;

      const buildRangeHtml = (start, end) => {
        let chunkHtml = '';
        for (let idx = start; idx < end; idx++) {
          chunkHtml += this._buildExamAllQuestionItemHtml(session, session.cards[idx], idx, total);
        }
        return chunkHtml;
      };

      const firstEnd = Math.min(INITIAL_BATCH, total);
      const firstHtml = buildRangeHtml(0, firstEnd);
      renderedCount = firstEnd;
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(listEl, firstHtml);
      else listEl.innerHTML = firstHtml;
      if (typeof this.hydrateMediaImages === 'function') {
        this.hydrateMediaImages(listEl);
      }

      if (renderedCount < total) {
        const mountUpTo = (targetIdx) => {
          if (gen !== this._examAllRenderGen || this.activeSession !== session) return;
          const end = Math.min(total, Math.max(renderedCount, targetIdx + 1));
          if (end <= renderedCount) return;
          const batchHtml = buildRangeHtml(renderedCount, end);
          renderedCount = end;
          this._appendExamBatchHtml(listEl, batchHtml);
          if (renderedCount >= total) {
            if (this._examAllRafId !== null && this._examAllRafId !== undefined && typeof cancelAnimationFrame === 'function') {
              cancelAnimationFrame(this._examAllRafId);
            }
            this._examAllRafId = null;
            this._examAllMountUpTo = null;
          }
        };
        this._examAllMountUpTo = mountUpTo;

        const pumpRemaining = () => {
          this._examAllRafId = null;
          if (gen !== this._examAllRenderGen || this.activeSession !== session || renderedCount >= total) return;
          mountUpTo(renderedCount + CHUNK_SIZE - 1);
          if (renderedCount < total) {
            if (typeof requestAnimationFrame === 'function') {
              this._examAllRafId = requestAnimationFrame(pumpRemaining);
            } else {
              pumpRemaining();
            }
          }
        };

        if (typeof requestAnimationFrame === 'function') {
          this._examAllRafId = requestAnimationFrame(pumpRemaining);
        } else {
          pumpRemaining();
        }
      }
    }
  },

  onExamClozeInput(event) {
    if (!this.activeSession || !event?.target) return;
    const session = this.activeSession;
    const idx = session.currentIndex;
    const clozeIdx = parseInt(event.target.dataset?.clozeIdx || '0', 10);
    const val = String(event.target.value || '').trim();
    this._applyExamAnswerChange(session, idx, () => {
      const arr = Array.isArray(session.userAnswers[idx]) ? session.userAnswers[idx].slice() : [];
      arr[clozeIdx] = val;
      session.userAnswers[idx] = arr;
    });
    this._patchExamPaletteButton(session, idx);
    this.saveActiveSessionState?.();
  },

  onExamNumericInput(event) {
    if (this.activeSession) {
      const session = this.activeSession;
      const idx = session.currentIndex;
      const val = event.target.value.trim();
      this._applyExamAnswerChange(session, idx, () => {
        session.userAnswers[idx] = val;
      });
      this._patchExamPaletteButton(session, idx);
      this.saveActiveSessionState?.();
    }
  },

  examPrevQuestion() {
    if (this.activeSession && !this.activeSession.submitted && this.activeSession.currentIndex > 0) {
      this.activeSession.currentIndex--;
      this.saveActiveSessionState?.();
      this.renderExamQuestion();
    }
  },

  async discardExamSession() {
    const session = this.activeSession;
    const confirmed = typeof this.openConfirmDialog === 'function'
      ? await this.openConfirmDialog({
          title: 'Hủy bài thi',
          message: 'Bạn có chắc muốn hủy bài thi này? Tiến độ bài thi đang làm sẽ bị xóa hoàn toàn.',
          confirmText: 'Hủy bài thi',
          cancelText: 'Tiếp tục làm',
          danger: true
        })
      : true;
    if (!confirmed) return false;

    if (this.examTimerInterval) {
      clearInterval(this.examTimerInterval);
      this.examTimerInterval = null;
    }
    this._cancelExamBatchRenders();
    this._examPaletteState = null;
    this._detachExamBeforeUnload();
    if (session) {
      session.submitted = true;
      session._discarded = true;
    }
    this.clearActiveSessionState?.(session?.sessionId || null);
    this.activeSession = null;
    this.showToast?.('Đã hủy bài thi và xóa bản nháp đã lưu.', 'info');
    this.navigateTo?.('dashboard');
    return true;
  },

  async confirmSubmitExam() {
    const session = this.activeSession;
    if (!session || session.submitted || session._isSubmitting) return false;
    const total = (session.cards || []).length;
    let answered = 0;
    for (let i = 0; i < total; i++) {
      if (this._isExamCardAnswered(session, i)) answered++;
    }
    const unanswered = Math.max(0, total - answered);
    const message = unanswered > 0
      ? `Bạn còn ${unanswered} câu chưa trả lời. Vẫn nộp bài?`
      : `Bạn đã trả lời tất cả ${total} câu hỏi. Xác nhận nộp bài thi?`;

    const confirmed = typeof this.openConfirmDialog === 'function'
      ? await this.openConfirmDialog({
          title: 'Xác nhận nộp bài thi',
          message,
          confirmText: 'Nộp bài',
          cancelText: 'Tiếp tục làm'
        })
      : true;

    if (!confirmed || session.submitted || session._isSubmitting || this.activeSession !== session) return false;
    await this.submitExam();
    return true;
  },

  examNextQuestion() {
    const session = this.activeSession;
    if (!session || session.submitted || session._isSubmitting) return;
    if (session.currentIndex >= session.cards.length - 1) {
      return this.confirmSubmitExam();
    }
    session.currentIndex++;
    this.saveActiveSessionState?.();
    this.renderExamQuestion();
  },

  async submitExam() {
    if (this.examTimerInterval) {
      clearInterval(this.examTimerInterval);
      this.examTimerInterval = null;
    }
    const session = this.activeSession;
    if (!session || session.submitted || session._isSubmitting || session._discarded) return false;
    session._isSubmitting = true;
    const now = Date.now();
    const flagSet = this._getExamFlagSet(session);
    const retryState = (session._submitRetryState && typeof session._submitRetryState === 'object')
      ? session._submitRetryState
      : {
          attemptId: session.sessionId || `exam_${now}_${Math.random().toString(36).slice(2, 7)}`,
          timestamp: now,
          savedCardIndices: new Set(),
          loggedCardIndices: new Set(),
          examHistorySaved: false,
          studyHistorySaved: false,
          evaluated: null,
          durationSec: null
        };
    session._submitRetryState = retryState;

    try {
      let correct = 0;
      const answeredList = [];
      const cardTasks = [];
      const logTasks = [];

      if (retryState.durationSec === null) {
        if (session.timerEnabled) {
          this._syncExamDeadlineTimer(session, now);
          const limitSec = Number.isFinite(session.timeLimitMinutes) ? session.timeLimitMinutes * 60 : null;
          if (Number.isFinite(limitSec) && Number.isFinite(session.timeRemainingSec)) {
            retryState.durationSec = Math.max(0, Math.min(limitSec, Math.round(limitSec - session.timeRemainingSec)));
          } else if (Number.isFinite(session.startTime)) {
            retryState.durationSec = Math.max(0, Math.round((now - session.startTime) / 1000));
          } else {
            retryState.durationSec = 0;
          }
        } else {
          retryState.durationSec = Number.isFinite(session.startTime) ? Math.max(0, Math.round((now - session.startTime) / 1000)) : 0;
        }
      }

      session.cards.forEach((card, idx) => {
        const cardType = typeof this.getCardType === 'function' ? this.getCardType(card) : (card?.type || 'multiple_choice');
        const ans = session.userAnswers[idx];
        const isAnswered = this._isExamCardAnswered(session, idx);
        let isCorrect = false;
        let clozePerBlank = null;

        if (cardType === 'numeric') {
          isCorrect = this.compareNumericAnswer(ans, card.correct_answer);
        } else if (cardType === 'short_text') {
          isCorrect = typeof this.compareTextAnswer === 'function'
            ? this.compareTextAnswer(ans, card.correct_answer)
            : false;
        } else if (cardType === 'cloze') {
          const expectedBlanks = typeof this._getClozeExpectedBlanks === 'function'
            ? this._getClozeExpectedBlanks(card)
            : [];
          if (typeof this._evaluateClozeAnswers === 'function') {
            const evalRes = this._evaluateClozeAnswers(ans, expectedBlanks);
            isCorrect = evalRes.isCorrect;
            clozePerBlank = evalRes.perBlank;
          }
        } else if (cardType === 'multi_select') {
          const shuffledList = session.cardShuffledOptions?.[idx];
          const correctIndices = Array.isArray(shuffledList) && shuffledList.length > 0
            ? shuffledList.map((o, pos) => (o && o.isCorrect ? pos : -1)).filter(pos => pos !== -1)
            : (typeof this.getCorrectOptionIndices === 'function' ? this.getCorrectOptionIndices(card) : []);
          const selectedIndices = Array.isArray(ans) ? ans : [];
          isCorrect = typeof this.compareMultiSelectAnswer === 'function'
            ? this.compareMultiSelectAnswer(selectedIndices, correctIndices)
            : false;
        } else {
          const shuffledList = session.cardShuffledOptions?.[idx];
          if (shuffledList && isAnswered) {
            isCorrect = Boolean(shuffledList[ans]?.isCorrect);
          } else if (isAnswered) {
            isCorrect = ans === this.getCorrectOptionIndex(card);
          }
        }

        if (isCorrect) correct++;
        answeredList.push({
          index: idx,
          card,
          userAns: ans,
          ...(cardType === 'multi_select' ? { selectedIndices: Array.isArray(ans) ? ans : [] } : {}),
          ...(clozePerBlank ? { perBlank: clozePerBlank } : {}),
          isAnswered,
          isCorrect,
          flagged: flagSet.has(idx)
        });

        // Persist answered mock-exam results into latest DB card.stats & review log without mutating card.srs
        if (isAnswered && typeof db !== 'undefined' && db) {
          if (!retryState.savedCardIndices.has(idx)) {
            if (typeof db.recordCardStatsDelta === 'function') {
              cardTasks.push({
                idx,
                promise: Promise.resolve(db.recordCardStatsDelta(card.id, {
                  isCorrect,
                  reviewedAt: retryState.timestamp
                })).then((res) => {
                  if (res && res.updated && res.card && res.card.stats) {
                    card.stats = { ...res.card.stats };
                  }
                  return res;
                })
              });
            } else if (typeof db.saveCard === 'function') {
              const fallbackTask = async () => {
                let latest = null;
                if (typeof db.getCard === 'function') {
                  latest = await db.getCard(card.id);
                  if (!latest) return { updated: false, skippedDeleted: true };
                } else {
                  latest = card;
                }
                const nextStats = latest.stats && typeof latest.stats === 'object' ? { ...latest.stats } : {};
                nextStats.reviewsCount = (Number(nextStats.reviewsCount) || 0) + 1;
                if (isCorrect) nextStats.correctCount = (Number(nextStats.correctCount) || 0) + 1;
                else nextStats.incorrectCount = (Number(nextStats.incorrectCount) || 0) + 1;
                nextStats.lastReviewed = retryState.timestamp;
                latest.stats = nextStats;
                await db.saveCard(latest);
                card.stats = { ...nextStats };
                return { updated: true, skippedDeleted: false };
              };
              cardTasks.push({ idx, promise: fallbackTask() });
            }
          }
          if (!retryState.loggedCardIndices.has(idx) && typeof db.logReview === 'function') {
            logTasks.push({
              idx,
              promise: Promise.resolve(db.logReview({
                deckId: card.deckId,
                cardId: card.id,
                rating: isCorrect ? 3 : 1,
                isCorrect,
                mode: 'exam'
              }))
            });
          }
        }
      });

      const allPersistItems = [...cardTasks.map(t => ({ kind: 'card', ...t })), ...logTasks.map(t => ({ kind: 'log', ...t }))];
      const failures = [];
      if (allPersistItems.length > 0) {
        const settled = await Promise.allSettled(allPersistItems.map(item => item.promise));
        settled.forEach((res, i) => {
          const item = allPersistItems[i];
          if (res.status === 'fulfilled') {
            if (item.kind === 'card') retryState.savedCardIndices.add(item.idx);
            else retryState.loggedCardIndices.add(item.idx);
          } else {
            failures.push({ kind: item.kind, idx: item.idx, reason: res.reason });
          }
        });
        if (cardTasks.length > 0 || logTasks.length > 0) {
          this.markDbDirty?.();
        }
      }

      if (failures.length > 0) {
        session.submitted = false;
        session._isSubmitting = false;
        await this.saveActiveSessionState?.(true);
        this.showToast?.('Lưu kết quả bài thi thất bại. Vui lòng thử nộp bài lại.', 'danger');
        return { ok: false, retryable: true, failures };
      }

      const total = session.cards.length;
      const scorePct = total > 0 ? Math.round((correct / total) * 100) : 0;
      const topicBreakdown = this.computeExamTopicBreakdown(answeredList);
      const durationSec = retryState.durationSec || 0;

      if (typeof db !== 'undefined' && db) {
        const entry = {
          id: retryState.attemptId,
          timestamp: retryState.timestamp,
          title: session.title || `Bài thi thử (${total} câu)`,
          subjectId: session.subjectId || 'all',
          deckId: session.deckId || null,
          total,
          correct,
          scorePct,
          durationSec,
          topicBreakdown
        };

        if (!retryState.examHistorySaved && (typeof db.updateMeta === 'function' ||
          (typeof db.getMeta === 'function' && typeof db.setMeta === 'function'))) {
          try {
            const upsertEntry = (history) => {
              const list = Array.isArray(history) ? history.filter(h => h && h.id !== entry.id) : [];
              return [...list, entry].slice(-50);
            };
            if (typeof db.updateMeta === 'function') {
              await db.updateMeta('exam_history', upsertEntry);
            } else {
              await db.setMeta('exam_history', upsertEntry(await db.getMeta('exam_history', [])));
            }
            retryState.examHistorySaved = true;
          } catch (histErr) {
            session.submitted = false;
            session._isSubmitting = false;
            await this.saveActiveSessionState?.(true);
            this.showToast?.('Không thể lưu lịch sử bài thi. Vui lòng thử nộp bài lại.', 'danger');
            return { ok: false, retryable: true, failures: [{ kind: 'exam_history', reason: histErr }] };
          }
        }

        if (!retryState.studyHistorySaved && typeof db.recordStudySession === 'function' && total >= 1) {
          try {
            const recRes = await db.recordStudySession({
              id: entry.id,
              ts: retryState.timestamp,
              mode: 'exam',
              deckId: entry.deckId,
              deckName: entry.deckId ? '' : entry.title,
              subjectId: entry.subjectId === 'all' ? null : entry.subjectId,
              correct,
              total,
              accuracyPct: scorePct,
              durationSec
            });
            if (recRes === null) {
              throw new Error('recordStudySession returned null');
            }
            retryState.studyHistorySaved = true;
            session._historyRecorded = true;
            this.markDbDirty?.();
          } catch (studyHistErr) {
            session.submitted = false;
            session._isSubmitting = false;
            await this.saveActiveSessionState?.(true);
            this.showToast?.('Không thể lưu thống kê phiên thi. Vui lòng thử nộp bài lại.', 'danger');
            return { ok: false, retryable: true, failures: [{ kind: 'study_history', reason: studyHistErr }] };
          }
        }
      }

      session.answeredList = answeredList;
      session.topicBreakdown = topicBreakdown;
      session.correctCount = correct;
      session.incorrectCount = total - correct;
      session.submitted = true;
      session._isSubmitting = false;
      this._detachExamBeforeUnload();
      this.completeSession();
      return { ok: true, correct, total, scorePct, durationSec };
    } catch (err) {
      session.submitted = false;
      session._isSubmitting = false;
      await this.saveActiveSessionState?.(true);
      this.showToast?.('Lỗi khi nộp bài thi. Vui lòng thử lại.', 'danger');
      return { ok: false, retryable: true, failures: [{ kind: 'unexpected', reason: err }] };
    }
  },

  computeExamTopicBreakdown(answeredList) {
    const items = Array.isArray(answeredList) ? answeredList : [];
    const byTopic = new Map();
    for (const item of items) {
      const card = item?.card || {};
      const topic = String(card.topic || card.tag || 'Chung').trim() || 'Chung';
      let bucket = byTopic.get(topic);
      if (!bucket) {
        bucket = { topic, total: 0, correct: 0, wrong: 0, pct: 0 };
        byTopic.set(topic, bucket);
      }
      bucket.total += 1;
      if (item?.isCorrect) bucket.correct += 1;
      else bucket.wrong += 1;
    }
    const result = Array.from(byTopic.values()).map((b) => ({
      ...b,
      pct: b.total > 0 ? Math.round((b.correct / b.total) * 100) : 0
    }));
    result.sort((a, b) => (a.pct - b.pct) || (b.wrong - a.wrong) || a.topic.localeCompare(b.topic));
    return result;
  },

  async renderExamHistoryPanel() {
    if (typeof document === 'undefined') return [];
    const details = document.getElementById('exam-history-details');
    const listEl = document.getElementById('exam-history-list');
    const badgeEl = document.getElementById('exam-history-count-badge');
    if (!details || !listEl) return [];

    let history = [];
    if (typeof db !== 'undefined' && db && typeof db.getMeta === 'function') {
      try {
        const raw = await db.getMeta('exam_history', []);
        if (Array.isArray(raw)) history = raw;
      } catch (_) {}
    }

    const latest = history.slice(-10).reverse();
    if (latest.length === 0) {
      details.hidden = true;
      listEl.innerHTML = '';
      if (badgeEl) badgeEl.textContent = '0';
      return [];
    }

    details.hidden = false;
    if (badgeEl) badgeEl.textContent = String(latest.length);

    const formatDuration = (sec) => {
      const s = Math.max(0, Math.round(Number(sec) || 0));
      if (s < 60) return `${s}s`;
      const m = Math.floor(s / 60);
      const rem = s % 60;
      return `${m}p${String(rem).padStart(2, '0')}s`;
    };
    const formatAttemptDate = (ts) => {
      const d = new Date(ts || Date.now());
      if (Number.isNaN(d.getTime())) return '';
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mi = String(d.getMinutes()).padStart(2, '0');
      return `${dd}/${mm} ${hh}:${mi}`;
    };

    const escapeFn = typeof this._escapeHtml === 'function' ? (v) => this._escapeHtml(v) : (v) => String(v ?? '');
    listEl.innerHTML = latest.map((entry) => {
      const pct = Number.isFinite(Number(entry.scorePct))
        ? Number(entry.scorePct)
        : (entry.total > 0 ? Math.round(((entry.correct || 0) / entry.total) * 100) : 0);
      const tierCls = pct < 50 ? 'is-weak' : (pct < 80 ? 'is-medium' : 'is-strong');
      return `
        <div class="exam-history-row">
          <div class="exam-history-meta">
            <span class="exam-history-title">${escapeFn(entry.title || 'Bài thi thử')}</span>
            <span class="exam-history-date">${escapeFn(formatAttemptDate(entry.timestamp))} • ${escapeFn(formatDuration(entry.durationSec))}</span>
          </div>
          <div class="exam-history-score ${tierCls}">${entry.correct || 0}/${entry.total || 0} (${pct}%)</div>
        </div>
      `;
    }).join('');
    return latest;
  },

  hideExamReviewSection() {
    this._cancelExamBatchRenders();
    this._examPaletteState = null;
    if (typeof document === 'undefined') return;
    if (this.activeSession) this.activeSession.reviewMode = false;
    const section = document.getElementById('exam-review-section');
    if (section) section.hidden = true;
    const breakdownEl = document.getElementById('exam-review-topic-breakdown');
    if (breakdownEl) {
      breakdownEl.hidden = true;
      breakdownEl.innerHTML = '';
    }
    const list = document.getElementById('exam-review-list');
    if (list) list.innerHTML = '';
    ['btn-exam-retry-wrong', 'btn-exam-review-retry', 'btn-exam-review-export-ai', 'btn-exam-open-review'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.hidden = true;
    });
    const headerBar = document.querySelector('#view-exam .quiz-header-bar');
    if (headerBar) headerBar.style.removeProperty('display');
  },

  setExamReviewFilter(filter = 'all') {
    if (!this.activeSession || this.activeSession.mode !== 'exam') return;
    this.renderExamReviewSection(this.activeSession, filter);
  },

  // Compact score popup: show "Xem lại bài làm" + "Ôn ngay các câu vừa sai" only when they apply.
  syncExamCompleteActions(session = this.activeSession) {
    const items = Array.isArray(session?.answeredList) ? session.answeredList : [];
    const openBtn = document.getElementById('btn-exam-open-review');
    if (openBtn) openBtn.hidden = items.length === 0;
    const retryBtn = document.getElementById('btn-exam-retry-wrong');
    if (retryBtn) retryBtn.hidden = !items.some(it => !it.isCorrect);
  },

  openExamReview(filter = 'all') {
    const session = this.activeSession;
    if (!session || session.mode !== 'exam' || !Array.isArray(session.answeredList) || session.answeredList.length === 0) return;
    const modal = document.getElementById('modal-session-complete');
    if (modal) this._closeModal(modal);
    this._isCompletingSession = false;
    if (this.currentView !== 'exam') this.navigateTo('exam');
    session.reviewMode = true;
    ['exam-single-card-wrap', 'exam-all-questions-wrap'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    const headerBar = document.querySelector('#view-exam .quiz-header-bar');
    if (headerBar) headerBar.style.display = 'none';
    this._renderExamPalette(session, { force: true });
    this.renderExamReviewSection(session, filter);
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  },

  exitExamReview() {
    this.hideExamReviewSection();
    this.navigateTo('decks');
  },

  _buildExamReviewOptionsHtml(card, idx, item, session) {
    const cardType = typeof this.getCardType === 'function' ? this.getCardType(card) : (card?.type || 'multiple_choice');
    const isMulti = cardType === 'multi_select';
    const shuffled = session.cardShuffledOptions?.[idx];
    const correctSet = new Set(
      typeof this.getCorrectOptionIndices === 'function'
        ? this.getCorrectOptionIndices(card)
        : [this.getCorrectOptionIndex(card)].filter(i => i >= 0)
    );
    const list = Array.isArray(shuffled) && shuffled.length > 0
      ? shuffled
      : (card.options || []).map((opt, i) => ({
          text: typeof opt === 'string' ? opt : (opt?.text || ''),
          image: card.rawOptions?.[i]?.image || (typeof opt === 'object' && opt !== null ? opt.image : null) || null,
          isCorrect: correctSet.has(i)
        }));
    const pickedMultiSet = new Set(isMulti && Array.isArray(item.userAns) ? item.userAns : []);
    return list.map((opt, pos) => {
      const { letter, cleanText } = this.cleanOptionText(opt.text, pos);
      const isPicked = isMulti ? pickedMultiSet.has(pos) : (item.isAnswered && item.userAns === pos);
      let state = '';
      let icon = '';
      if (isMulti) {
        if (opt.isCorrect && isPicked) {
          state = ' is-correct';
          icon = '✓';
        } else if (opt.isCorrect && !isPicked) {
          state = ' is-missed-correct';
          icon = '!';
        } else if (!opt.isCorrect && isPicked) {
          state = ' is-wrong';
          icon = '✕';
        }
      } else {
        state = opt.isCorrect ? ' is-correct' : (isPicked ? ' is-wrong' : '');
        icon = opt.isCorrect ? '✓' : (isPicked ? '✕' : '');
      }
      const imgHtml = opt.image ? this.renderCardImageHtml(opt.image, 'Đáp án ' + letter, true) : '';
      const multiCls = isMulti ? ' exam-review-opt--multi' : '';
      const checkboxHtml = isMulti ? '<span class="quiz-option-checkbox" aria-hidden="true"></span>' : '';
      return `
        <div class="exam-review-opt${multiCls}${state}${isPicked ? ' is-picked' : ''}">
          ${checkboxHtml}
          <span class="quiz-option-letter select-none">${letter}.</span>
          <div class="quiz-option-content">
            ${cleanText ? `<div class="quiz-option-text">${this.formatRichText(cleanText)}</div>` : ''}
            ${imgHtml}
          </div>
          <span class="opt-status-icon" aria-hidden="true">${icon}</span>
        </div>`;
    }).join('');
  },

  _buildExamReviewItemHtml(session, item, pos, total) {
    const idx = Number.isInteger(item.index) ? item.index : pos;
    const card = item.card || {};
    const cardType = typeof this.getCardType === 'function' ? this.getCardType(card) : (card?.type || 'multiple_choice');
    const qImgs = this.getCardImages(card);
    const qImgHtml = qImgs.length > 0
      ? this.renderCardImagesHtml(qImgs, 'Hình câu hỏi', false)
      : this.renderMissingImageBadgeHtml(card);

    let answersHtml;
    if (cardType === 'numeric' || cardType === 'short_text' || cardType === 'cloze') {
      const userDisplay = Array.isArray(item.userAns)
        ? item.userAns.map(v => String(v ?? '').trim() || '∅').join(' | ')
        : String(item.userAns ?? '');
      const mine = item.isAnswered
        ? `<span>${this._escapeHtml(userDisplay)}</span>`
        : '<span class="exam-review-unanswered">Chưa trả lời</span>';
      const expectedDisplay = cardType === 'cloze' && typeof this._getClozeExpectedBlanks === 'function'
        ? this._getClozeExpectedBlanks(card).map(b => (typeof this._formatAcceptedAnswerDisplay === 'function' ? this._formatAcceptedAnswerDisplay(b) : b)).join(' | ')
        : (typeof this._formatAcceptedAnswerDisplay === 'function' ? this._formatAcceptedAnswerDisplay(card.correct_answer ?? '') : String(card.correct_answer ?? ''));
      answersHtml = `
        <div class="exam-review-answers">
          <div class="exam-review-answer-row exam-review-answer-user">
            <span class="exam-review-answer-label">Bạn nhập:</span> ${mine}
          </div>
          <div class="exam-review-answer-row exam-review-answer-correct">
            <span class="exam-review-answer-label">Đáp án đúng:</span> <span>${this._escapeHtml(expectedDisplay)}</span>
          </div>
        </div>`;
    } else {
      answersHtml = `<div class="exam-review-options">${this._buildExamReviewOptionsHtml(card, idx, item, session)}</div>`;
    }

    const letterMap = this.getOptionLetterMap(card, idx);
    const remappedExp = this.remapExplanationLetters(card.explanation || 'Không có giải thích thêm.', letterMap);
    const statusLabel = item.isCorrect ? 'Đúng' : (item.isAnswered ? 'Sai' : 'Bỏ trống');
    const statusCls = item.isCorrect ? 'is-correct' : 'is-incorrect';
    const flagPill = item.flagged ? '<span class="exam-review-flag-pill">Đã đánh dấu</span>' : '';
    const typeBadge = typeof this.getCardTypeBadgeHtml === 'function' ? this.getCardTypeBadgeHtml(card) : '';
    const promptHtml = (cardType === 'cloze' && typeof this.formatClozeQuestion === 'function')
      ? this.formatClozeQuestion(card.question || '', {
          mode: 'revealed',
          userAnswers: Array.isArray(item.userAns) ? item.userAns : (item.userAns !== undefined ? [item.userAns] : null),
          results: item.perBlank
        })
      : this.formatRichText(card.question || '');

    return `
      <article class="quiz-card exam-review-item ${statusCls}" id="exam-review-item-${idx}">
        <div class="exam-review-item-head">
          <span class="exam-review-qnum">Câu ${idx + 1} / ${total}</span>
          <div class="exam-review-badges">
            ${typeBadge}
            ${flagPill}
            <span class="exam-review-status ${statusCls}">${statusLabel}</span>
          </div>
        </div>
        <div class="exam-review-prompt quiz-question-text">${promptHtml}</div>
        ${qImgHtml}
        ${answersHtml}
        <div class="exam-review-explanation">
          <span class="exam-review-exp-label">Giải thích</span>
          <div class="exam-review-exp-body">${this.formatRichText(remappedExp)}</div>
        </div>
      </article>
    `;
  },

  renderExamReviewSection(session = this.activeSession, filter = 'all') {
    if (typeof document === 'undefined' || !session) return;
    const section = document.getElementById('exam-review-section');
    const listEl = document.getElementById('exam-review-list');
    if (!section || !listEl) return;

    this._examReviewRenderGen = (this._examReviewRenderGen || 0) + 1;
    if (this._examReviewRafId !== null && this._examReviewRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._examReviewRafId);
      this._examReviewRafId = null;
    }
    this._examReviewMountTarget = null;
    const gen = this._examReviewRenderGen;

    const items = Array.isArray(session.answeredList) ? session.answeredList : [];
    const wrongCount = items.filter(it => !it.isCorrect).length;
    const flaggedCount = items.filter(it => it.flagged).length;

    section.hidden = false;
    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setText('exam-review-count-all', String(items.length));
    setText('exam-review-count-wrong', String(wrongCount));
    setText('exam-review-count-flagged', String(flaggedCount));
    setText('exam-review-score', `${items.length - wrongCount} / ${items.length} đúng`);
    const breakdownEl = document.getElementById('exam-review-topic-breakdown');
    if (breakdownEl) {
      const breakdown = (Array.isArray(session.topicBreakdown) && session.topicBreakdown.length > 0)
        ? session.topicBreakdown
        : this.computeExamTopicBreakdown(items);
      if (breakdown.length > 0) {
        const escapeFn = typeof this._escapeHtml === 'function' ? (v) => this._escapeHtml(v) : (v) => String(v ?? '');
        breakdownEl.hidden = false;
        breakdownEl.innerHTML = `
          <div class="exam-topic-breakdown-title">Phân tích theo chương</div>
          <div class="exam-topic-breakdown-list">
            ${breakdown.map((b) => {
              const tierCls = b.pct < 50 ? 'is-weak' : (b.pct < 80 ? 'is-medium' : 'is-strong');
              return `
                <span class="exam-topic-chip ${tierCls}">
                  <span class="exam-topic-chip-name">${escapeFn(b.topic)}</span>
                  <span class="exam-topic-chip-stat">${b.correct}/${b.total} (${b.pct}%)</span>
                </span>
              `;
            }).join('')}
          </div>
        `;
      } else {
        breakdownEl.hidden = true;
        breakdownEl.innerHTML = '';
      }
    }
    const retryBtn = document.getElementById('btn-exam-review-retry');
    if (retryBtn) retryBtn.hidden = wrongCount === 0;

    const activeFilter = (filter === 'incorrect' || filter === 'flagged') ? filter : 'all';
    session.reviewFilter = activeFilter;
    const exportBtn = document.getElementById('btn-exam-review-export-ai');
    if (exportBtn) {
      exportBtn.hidden = this._getExamReviewExportItems(session, activeFilter).length === 0;
    }
    section.querySelectorAll('.exam-review-tab').forEach(btn => {
      const isMatch = btn.dataset.filter === activeFilter;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    });

    const filtered = items.filter(it => {
      if (activeFilter === 'incorrect') return !it.isCorrect;
      if (activeFilter === 'flagged') return Boolean(it.flagged);
      return true;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="exam-review-empty">Không có câu hỏi nào trong mục này.</div>`;
      return;
    }

    const total = session.cards?.length || items.length;
    const INITIAL_BATCH = 8;
    const CHUNK_SIZE = 8;
    let renderedCount = 0;

    const buildRangeHtml = (start, end) => {
      let html = '';
      for (let pos = start; pos < end; pos++) {
        html += this._buildExamReviewItemHtml(session, filtered[pos], pos, total);
      }
      return html;
    };

    const firstEnd = Math.min(INITIAL_BATCH, filtered.length);
    const firstHtml = buildRangeHtml(0, firstEnd);
    renderedCount = firstEnd;
    if (typeof this.setSafeHtml === 'function') this.setSafeHtml(listEl, firstHtml);
    else listEl.innerHTML = firstHtml;
    if (typeof this.hydrateMediaImages === 'function') {
      this.hydrateMediaImages(listEl);
    }

    if (renderedCount < filtered.length) {
      const mountUpToPos = (targetPos) => {
        if (gen !== this._examReviewRenderGen || this.activeSession !== session) return;
        const end = Math.min(filtered.length, Math.max(renderedCount, targetPos + 1));
        if (end <= renderedCount) return;
        const batchHtml = buildRangeHtml(renderedCount, end);
        renderedCount = end;
        this._appendExamBatchHtml(listEl, batchHtml);
        if (renderedCount >= filtered.length) {
          if (this._examReviewRafId !== null && this._examReviewRafId !== undefined && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._examReviewRafId);
          }
          this._examReviewRafId = null;
          this._examReviewMountTarget = null;
        }
      };

      this._examReviewMountTarget = (targetQIdx) => {
        if (gen !== this._examReviewRenderGen || this.activeSession !== session) return false;
        const pos = filtered.findIndex((it, i) => (Number.isInteger(it.index) ? it.index : i) === targetQIdx);
        if (pos === -1) return false;
        mountUpToPos(pos);
        return true;
      };

      const pumpRemaining = () => {
        this._examReviewRafId = null;
        if (gen !== this._examReviewRenderGen || this.activeSession !== session || renderedCount >= filtered.length) return;
        mountUpToPos(renderedCount + CHUNK_SIZE - 1);
        if (renderedCount < filtered.length) {
          if (typeof requestAnimationFrame === 'function') {
            this._examReviewRafId = requestAnimationFrame(pumpRemaining);
          } else {
            pumpRemaining();
          }
        }
      };

      if (typeof requestAnimationFrame === 'function') {
        this._examReviewRafId = requestAnimationFrame(pumpRemaining);
      } else {
        pumpRemaining();
      }
    }
  },

  startRetryWrongFromExam() {
    const session = this.activeSession;
    if (!session || !Array.isArray(session.answeredList)) return;

    const seen = new Set();
    const wrongCards = [];
    for (const item of session.answeredList) {
      if (item && !item.isCorrect && item.card && !seen.has(item.card.id)) {
        seen.add(item.card.id);
        wrongCards.push(item.card);
      }
    }

    if (wrongCards.length === 0) {
      this.showToast?.('Không có câu sai nào để ôn lại!', 'info');
      return;
    }

    const modal = typeof document !== 'undefined' ? document.getElementById('modal-session-complete') : null;
    if (modal) {
      if (typeof this._closeModal === 'function') {
        this._closeModal(modal);
      } else {
        modal.classList.remove('show');
        if (typeof document !== 'undefined' && document.body) document.body.classList.remove('modal-open');
      }
    }
    this.hideExamReviewSection();
    this._isCompletingSession = false;

    this.activeSession = {
      mode: 'mistakes',
      deckId: null,
      subjectId: 'all',
      title: `Ôn ngay các câu vừa sai (${wrongCards.length} câu)`,
      cards: wrongCards,
      currentIndex: 0,
      score: 0,
      correctCount: 0,
      incorrectCount: 0,
      blindMode: false,
      blindRevealed: false,
      userAnswers: {},
      answeredList: []
    };
    this._initCramSessionMeta?.(this.activeSession, false);
    this.saveActiveSessionState?.();
    this.navigateTo?.('study');
  },

  selectExamOption(optIdx) {
    const session = this.activeSession;
    if (!session || session.mode !== 'exam' || session.submitted || session.reviewMode || session.displayMode === 'all') {
      return false;
    }
    const card = session.cards?.[session.currentIndex];
    const cardType = typeof this.getCardType === 'function' ? this.getCardType(card) : (card?.type || 'multiple_choice');
    if (!card || cardType === 'numeric' || cardType === 'short_text' || cardType === 'cloze') return false;
    const shuffledList = session.cardShuffledOptions?.[session.currentIndex];
    const optionCount = Array.isArray(shuffledList) ? shuffledList.length : (card.options || []).length;
    if (!Number.isInteger(optIdx) || optIdx < 0 || optIdx >= optionCount) return false;

    const idx = session.currentIndex;
    session.userAnswers = session.userAnswers || {};
    this._applyExamAnswerChange(session, idx, () => {
      if (cardType === 'multi_select') {
        const curArr = Array.isArray(session.userAnswers[idx]) ? session.userAnswers[idx] : [];
        const set = new Set(curArr);
        if (set.has(optIdx)) set.delete(optIdx);
        else set.add(optIdx);
        session.userAnswers[idx] = Array.from(set).sort((a, b) => a - b);
      } else {
        session.userAnswers[idx] = optIdx;
      }
    });
    this.saveActiveSessionState?.();

    const optContainer = typeof document !== 'undefined' ? document.getElementById('exam-options-container') : null;
    const optBtns = optContainer && typeof optContainer.querySelectorAll === 'function'
      ? optContainer.querySelectorAll('.quiz-option-btn')
      : null;

    if (optBtns && optBtns.length === optionCount) {
      const selectedMultiSet = cardType === 'multi_select'
        ? new Set(Array.isArray(session.userAnswers[idx]) ? session.userAnswers[idx] : [])
        : null;
      optBtns.forEach((b, i) => {
        const isSelected = cardType === 'multi_select' ? selectedMultiSet.has(i) : (session.userAnswers[idx] === i);
        b.classList?.toggle('selected', isSelected);
        b.classList?.toggle('exam-option-selected', isSelected);
        if (cardType === 'multi_select' && typeof b.setAttribute === 'function') {
          b.setAttribute('aria-checked', isSelected ? 'true' : 'false');
        }
      });
      this._patchExamPaletteButton(session, idx);
      return true;
    }

    const prevActiveEl = typeof document !== 'undefined' ? document.activeElement : null;
    const prevActiveId = prevActiveEl?.id || '';
    const wasOptionFocused = Boolean(prevActiveEl?.classList?.contains('quiz-option-btn'));
    this.renderExamQuestion();
    if (typeof document !== 'undefined') {
      if (prevActiveId === 'btn-exam-next' || prevActiveId === 'btn-exam-header-submit') {
        const targetBtn = document.getElementById(prevActiveId);
        if (targetBtn && typeof targetBtn.focus === 'function') {
          targetBtn.focus({ preventScroll: true });
        }
      } else if (wasOptionFocused) {
        const nextBtns = document.getElementById('exam-options-container')?.querySelectorAll?.('.quiz-option-btn');
        const nextOptBtn = nextBtns && nextBtns[optIdx];
        if (nextOptBtn && typeof nextOptBtn.focus === 'function') {
          nextOptBtn.focus({ preventScroll: true });
        }
      }
    }
    return true;
  },

  formatCardsForAIReview(items, options = {}) {
    return formatCardsForAIReview(items, options);
  },

  async copyTextToClipboard(text) {
    const payload = String(text ?? '');
    if (!payload) return false;

    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(payload);
        return true;
      } catch (_) {}
    }

    if (
      typeof document !== 'undefined' &&
      typeof document.createElement === 'function' &&
      document.body &&
      typeof document.execCommand === 'function'
    ) {
      const ta = document.createElement('textarea');
      ta.value = payload;
      ta.setAttribute?.('readonly', '');
      if (ta.style) {
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
      }
      document.body.appendChild(ta);
      try {
        ta.focus?.();
        ta.select?.();
        ta.setSelectionRange?.(0, payload.length);
        return Boolean(document.execCommand('copy'));
      } catch (_) {
        return false;
      } finally {
        ta.remove?.();
      }
    }

    return false;
  },

  async exportCardsForAIReview(items, { title, mode } = {}) {
    const deduped = _dedupeAIReviewItems(items);
    if (deduped.length === 0) {
      this.showToast?.('Không có câu sai hoặc đánh dấu nào để sao chép cho AI.', 'info');
      return { copied: false, count: 0, text: '' };
    }

    const text = formatCardsForAIReview(items, { title, mode });
    const copied = await this.copyTextToClipboard(text);
    if (copied) {
      this.showToast?.(`Đã sao chép ${deduped.length} câu cho AI giải thích`, 'success');
    } else {
      this.showToast?.('Không thể sao chép tự động vào clipboard.', 'warning');
    }
    return { copied, count: deduped.length, text };
  },

  _getExamReviewExportItems(session = this.activeSession, filter = session?.reviewFilter || 'all') {
    const items = Array.isArray(session?.answeredList) ? session.answeredList : [];
    const activeFilter = (filter === 'incorrect' || filter === 'flagged') ? filter : 'all';

    return items
      .filter((it) => {
        if (!it || !it.card) return false;
        if (activeFilter === 'incorrect') return !it.isCorrect;
        if (activeFilter === 'flagged') return Boolean(it.flagged);
        return !it.isCorrect || Boolean(it.flagged);
      })
      .map((it, pos) => {
        const idx = Number.isInteger(it.index) ? it.index : pos;
        const card = it.card;
        let explanation = card.explanation || '';
        if (explanation && typeof this.getOptionLetterMap === 'function' && typeof this.remapExplanationLetters === 'function') {
          explanation = this.remapExplanationLetters(explanation, this.getOptionLetterMap(card, idx));
        }
        return {
          ...it,
          shuffledOptions: session.cardShuffledOptions?.[idx] || null,
          explanation
        };
      });
  },

  async exportExamReviewForAI() {
    const session = this.activeSession;
    const filter = session?.reviewFilter || 'all';
    const items = this._getExamReviewExportItems(session, filter);
    return this.exportCardsForAIReview(items, {
      title: session?.title || 'Bài thi thử',
      mode: 'exam'
    });
  }
};
