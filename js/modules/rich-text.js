export const richTextModule = {
  _katexCache: new Map(),

  preloadNextCardMath(session) {
    if (!session || !session.cards) return;
    const nextCard = session.cards[session.currentIndex + 1];
    if (!nextCard) return;

    const runPreload = () => {
      try {
        if (nextCard.question) this.renderLatexText(nextCard.question);
        if (Array.isArray(nextCard.options)) {
          nextCard.options.forEach(opt => {
            const txt = typeof opt === 'string' ? opt : (opt?.text || '');
            if (txt) this.renderLatexText(txt);
          });
        }
        if (nextCard.explanation) this.renderLatexText(nextCard.explanation);
      } catch (_) {}
    };

    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(runPreload, { timeout: 200 });
    } else {
      setTimeout(runPreload, 30);
    }
  },

  stripCitationArtifacts(text) {
    if (!text || (typeof text === 'string' && text.indexOf('[') === -1 && text.indexOf('【') === -1)) {
      return text || '';
    }
    if (typeof stripCitationArtifacts === 'function') {
      return stripCitationArtifacts(text);
    }
    if (typeof text !== 'string') return text || '';
    return text
      .replace(/\[\s*cite(?:_start|_end)?\s*(?::[^\]]*)?\]/gi, '')
      .replace(/【[^】]*】/g, '')
      .replace(/\s+([.,;:?!])/g, '$1')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  },

  // --- OPTION LAYOUT ADAPTATION & WIDE CONTENT DETECTOR ---
  isWideMatrixOrTableOption(text) {
    if (!text) return false;
    const str = typeof text === 'object' && text !== null ? String(text.text || '') : String(text);
    if (!str.trim()) return false;

    if (str.includes('<table') || /\|[ \t]*:?-{2,}:?[ \t]*\|/.test(str)) {
      return true;
    }

    const matrixRegex = /\\begin\{(?:[a-zA-Z]*matrix|array)\}([\s\S]*?)\\end\{(?:[a-zA-Z]*matrix|array)\}/g;
    let mMatch;
    while ((mMatch = matrixRegex.exec(str)) !== null) {
      const matrixBody = mMatch[1];
      const rows = matrixBody.split(/\\\\|\\cr/);
      for (const row of rows) {
        const ampCount = (row.match(/(?<!\\)&/g) || []).length;
        if (ampCount >= 2) {
          return true;
        }
      }
    }

    return false;
  },

  // --- CENTRALIZED IMAGE URL ALLOWLIST & MISSING IMAGE DETECTOR ---
  sanitizeImageUrl(rawUrl, options = {}) {
    if (typeof globalThis !== 'undefined' && globalThis.TinhMinhSecurity && typeof globalThis.TinhMinhSecurity._coreSanitizeImageUrl === 'function') {
      return globalThis.TinhMinhSecurity._coreSanitizeImageUrl(rawUrl, options);
    }
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || /[\x00-\x20\x7f]/.test(trimmed)) return '';
    if (/^data:/i.test(trimmed)) {
      return /^data:image\/(?:webp|png|jpeg|jpg|gif);base64,[A-Za-z0-9+/=_-]+$/i.test(trimmed) ? trimmed : '';
    }
    if (/^media:/i.test(trimmed)) {
      return /^media:[a-zA-Z0-9_-]{1,128}$/.test(trimmed) ? trimmed : '';
    }
    const allowBlob = !options || options.allowBlob !== false;
    if (/^blob:/i.test(trimmed)) {
      if (!allowBlob || trimmed.includes('..') || /["'<>()\\`;]/.test(trimmed)) return '';
      const blobRest = trimmed.slice(5);
      if (!blobRest || /^(?:javascript|data|vbscript):/i.test(blobRest)) return '';
      return /^blob:[A-Za-z0-9._:/-]+$/.test(trimmed) ? trimmed : '';
    }
    if (trimmed.includes(':') || trimmed.startsWith('/') || trimmed.includes('\\') || /["'<>()`;]/.test(trimmed)) {
      return '';
    }
    if (!trimmed.startsWith('./') && trimmed.includes('/')) return '';
    let decoded = trimmed;
    try {
      decoded = decodeURIComponent(trimmed);
    } catch (_) {
      return '';
    }
    if (decoded.includes(':') || decoded.startsWith('/') || decoded.includes('\\') || /[\x00-\x1f\x7f"'<>()`;]/.test(decoded)) {
      return '';
    }
    if (!decoded.startsWith('./') && decoded.includes('/')) return '';
    const cleanPath = decoded.split(/[?#]/)[0];
    if (!cleanPath) return '';
    const segments = cleanPath.split('/');
    const startIdx = segments[0] === '.' ? 1 : 0;
    if (segments.length <= startIdx) return '';
    for (let i = startIdx; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg || seg === '.' || seg === '..') return '';
    }
    return trimmed;
  },

  isAllowedImageUrl(rawUrl, options = {}) {
    return Boolean(this.sanitizeImageUrl(rawUrl, options));
  },

  _sanitizeInlineHttpsImageUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || !trimmed.startsWith('https://')) return '';
    if (/[\x00-\x20\x7f\s<>"'`\\;()]/.test(trimmed)) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' || !parsed.hostname) return '';
      if (!/\.(?:png|jpe?g|webp|gif)$/i.test(parsed.pathname)) return '';
      return parsed.href;
    } catch (_) {
      return '';
    }
  },

  getCardImages(card, options = {}) {
    if (!card || typeof card !== 'object') return [];
    const allowBlob = !options || options.allowBlob !== false;
    if (Array.isArray(card.images)) {
      const valid = card.images
        .map((src) => this.sanitizeImageUrl(src, { allowBlob }))
        .filter(Boolean);
      if (valid.length > 0) return valid;
    }
    const single = this.sanitizeImageUrl(card.image, { allowBlob });
    return single ? [single] : [];
  },

  _cardHasAnyImage(card) {
    if (!card) return false;
    if (this.getCardImages(card).length > 0) return true;
    const rawOpts = Array.isArray(card.rawOptions) ? card.rawOptions : [];
    for (let i = 0; i < rawOpts.length; i++) {
      const o = rawOpts[i];
      if (o && typeof o === 'object' && o.image && this.isAllowedImageUrl(o.image, { allowBlob: true })) return true;
    }
    const opts = Array.isArray(card.options) ? card.options : [];
    for (let i = 0; i < opts.length; i++) {
      const o = opts[i];
      if (o && typeof o === 'object' && o.image && this.isAllowedImageUrl(o.image, { allowBlob: true })) return true;
    }
    return false;
  },

  _getCardOptionTexts(card) {
    if (!card) return [];
    const texts = [];
    const collect = (arr) => {
      if (!Array.isArray(arr)) return;
      for (let i = 0; i < arr.length; i++) {
        const o = arr[i];
        if (typeof o === 'string') {
          if (o) texts.push(o);
        } else if (o && typeof o === 'object' && typeof o.text === 'string' && o.text) {
          texts.push(o.text);
        }
      }
    };
    collect(card.rawOptions);
    collect(card.options);
    return texts;
  },

  _hasMissingImageTag(text) {
    return /\[Cần hình minh họa[^\]]*\]/i.test(String(text || ''));
  },

  _stripMissingImageTag(text) {
    if (typeof text !== 'string' || !text) return text || '';
    return text
      .replace(/[ \t]*\[Cần hình minh họa[^\]]*\][ \t]*/gi, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  },

  isQuestionMissingImage(card) {
    if (!card) return false;
    if (this.getCardImages(card).length === 0 && !this._cardHasAnyImage(card)) {
      if (card.ignoreMissingImage) return false;

      const q = String(card.question || '');
      const optTexts = this._getCardOptionTexts(card);

      if (card.needsImage || card.missingImage) return true;

      if (this._hasMissingImageTag(q) || optTexts.some(t => this._hasMissingImageTag(t))) {
        return true;
      }
      if (!q) return false;

      if (/(?:hình vẽ minh họa|đồ thị bên|trên hình vẽ|hình bên|đồ thị dưới đây|hình dưới đây)/i.test(q)) {
        return true;
      }

      if (/(?:bảng bên dưới|bảng dưới đây|bảng sau)/i.test(q)) {
        const hasTable = q.includes('<table') || /\|[ \t]*:?-{2,}:?[ \t]*\|/.test(q);
        if (!hasTable) return true;
      }
    }

    return false;
  },

  getCardReviewReasons(card) {
    if (!card) return [];
    const reasons = [];
    const addReason = (reason) => {
      const clean = String(reason || '').replace(/^⚠️\s*/, '').trim();
      if (clean && !reasons.includes(clean)) reasons.push(clean);
    };

    if (this.isQuestionMissingImage(card)) {
      addReason('Thiếu hình minh họa');
    }

    const q = String(card.question || '');
    if (Boolean(card.hasDuplicateOptions) || q.includes('[Cần kiểm tra: trùng đáp án]')) {
      addReason('Trùng đáp án');
    }

    if (Boolean(card.needsReview || card.needs_review)) {
      const explicitReason = String(card.reviewReason || card.reviewWarning || '').replace(/^⚠️\s*/, '').trim();
      if (explicitReason) {
        addReason(explicitReason);
      } else if (reasons.length === 0) {
        addReason('Cần kiểm tra lại');
      }
    }

    return reasons;
  },

  isCardNeedsReview(card) {
    return this.getCardReviewReasons(card).length > 0;
  },

  countNeedsReviewCards(cards) {
    const list = Array.isArray(cards) ? cards : [];
    let total = 0;
    let missingImageCount = 0;
    for (let i = 0; i < list.length; i++) {
      const card = list[i];
      if (this.isCardNeedsReview(card)) {
        total++;
        if (this.isQuestionMissingImage(card)) {
          missingImageCount++;
        }
      }
    }
    return {
      total,
      missingImageCount,
      otherCount: total - missingImageCount
    };
  },

  renderMissingImageBadgeHtml(card, options = {}) {
    let html = '';
    if (this.isQuestionMissingImage(card)) {
      const safeIdAttr = card && card.id
        ? this._escapeHtml(String(card.id))
        : '';
      const dismissBtnHtml = safeIdAttr && options.allowDismiss !== false
        ? `<button type="button" class="btn-dismiss-missing-image" data-action="dismiss-missing-image" data-stop-propagation="true" data-card-id="${safeIdAttr}" title="Gỡ cảnh báo nếu câu hỏi đã đủ dữ kiện, không cần ảnh">Không cần ảnh</button>`
        : '';
      html += `
        <div class="card-missing-image-badge" role="alert">
          <span class="missing-image-icon">⚠️</span>
          <span class="missing-image-text">Câu hỏi này cần hình minh họa gốc — bấm biểu tượng ✏️ <strong>Sửa thẻ</strong> để dán/tải ảnh lên</span>
          ${dismissBtnHtml}
        </div>
      `;
    }
    if (card && (card.hasDuplicateOptions || (card.question && card.question.includes('[Cần kiểm tra: trùng đáp án]')))) {
      html += `
        <div class="card-missing-image-badge card-duplicate-warning-badge" role="alert">
          <span class="missing-image-icon">⚠️</span>
          <span class="missing-image-text">Cần kiểm tra: Câu hỏi có phương án trùng lặp nội dung — bấm biểu tượng ✏️ <strong>Sửa thẻ</strong> để điều chỉnh</span>
        </div>
      `;
    }
    return html;
  },

  async dismissMissingImageWarning(cardId, btnEl = null) {
    if (!cardId) return null;
    const card = await db.getCard(cardId);
    if (!card) return null;

    const wasNeedsReview = this.isCardNeedsReview(card);
    const stripOptList = (list) => Array.isArray(list)
      ? list.map(opt => {
          if (typeof opt === 'string') return this._stripMissingImageTag(opt);
          if (opt && typeof opt === 'object') {
            return { ...opt, text: this._stripMissingImageTag(opt.text || '') };
          }
          return opt;
        })
      : list;

    const updates = {
      question: this._stripMissingImageTag(card.question || ''),
      rawOptions: stripOptList(card.rawOptions),
      options: stripOptList(card.options),
      needsImage: false,
      missingImage: false,
      ignoreMissingImage: true
    };
    if (/thiếu hình/i.test(String(card.reviewReason || card.reviewWarning || ''))) {
      updates.needsReview = false;
      updates.needs_review = false;
      updates.reviewReason = '';
      updates.reviewWarning = '';
    }

    const savedCard = await db.updateCardContent(cardId, updates);
    const updatedCard = savedCard || { ...card, ...updates };
    const stillNeedsReview = this.isCardNeedsReview(updatedCard);

    if (this.activeSession && Array.isArray(this.activeSession.cards)) {
      const idx = this.activeSession.cards.findIndex(c => c.id === cardId);
      if (idx !== -1) {
        Object.assign(this.activeSession.cards[idx], updates);
      }
    }

    if (Array.isArray(this.currentFilteredBankCards)) {
      const fIdx = this.currentFilteredBankCards.findIndex(c => c.id === cardId);
      if (fIdx !== -1) {
        if (this.bankFilters?.reviewOnly && !stillNeedsReview) {
          this.currentFilteredBankCards.splice(fIdx, 1);
        } else {
          Object.assign(this.currentFilteredBankCards[fIdx], updates);
        }
      }
    }

    if (typeof document !== 'undefined') {
      if (wasNeedsReview && !stillNeedsReview) {
        const rCountEl = document.getElementById('bank-count-review');
        if (rCountEl) {
          const curCount = parseInt(rCountEl.textContent, 10) || 0;
          const nextCount = Math.max(0, curCount - 1);
          rCountEl.textContent = String(nextCount);
          const rBtnEl = document.getElementById('bank-filter-review');
          if (rBtnEl && !this.bankFilters?.reviewOnly) {
            rBtnEl.classList.toggle('has-items', nextCount > 0);
          }
        }
      }

      const cardEl = document.getElementById(`bank-item-${cardId}`);
      if (cardEl) {
        if (this.bankFilters?.reviewOnly && !stillNeedsReview) {
          cardEl.remove();
          const listContainer = document.getElementById('bank-cards-list');
          if (listContainer && listContainer.querySelectorAll('.bank-card-item').length === 0) {
            await this.renderQuestionBank();
          }
        } else {
          cardEl.classList?.toggle('is-needs-review', stillNeedsReview);
          cardEl.querySelectorAll?.('.card-missing-image-badge:not(.card-duplicate-warning-badge)')?.forEach(el => el.remove());

          const flagBadge = cardEl.querySelector?.('.badge-review-flag');
          if (flagBadge) {
            if (!stillNeedsReview) {
              flagBadge.remove();
            } else {
              const reasons = this.getCardReviewReasons(updatedCard);
              flagBadge.title = reasons.join(' • ') || 'Cần kiểm tra lại';
            }
          }

          const qEl = cardEl.querySelector?.('.bank-question-text');
          if (qEl) {
            this.setSafeHtml(qEl, this.formatRichText(updatedCard.question));
          }

          const optCells = cardEl.querySelectorAll?.('.bank-option-text');
          if (optCells && optCells.length > 0) {
            const ansIdx = this.getCorrectOptionIndex(updatedCard);
            optCells.forEach((optTextEl, i) => {
              const rawText = this.getCardRawOptionAt(updatedCard, i);
              const { letter, cleanText } = this.cleanOptionText(rawText, i);
              const rawOpt = updatedCard.rawOptions && updatedCard.rawOptions[i];
              const opt = updatedCard.options && updatedCard.options[i];
              const optImg = (rawOpt && rawOpt.image) || (typeof opt === 'object' && opt !== null ? opt.image : null) || null;
              this.setSafeHtml(optTextEl, `${cleanText ? this.formatRichText(cleanText) : ''}${optImg ? this.renderCardImageHtml(optImg, 'Hình đáp án ' + letter, true) : ''}`);
              const optCell = typeof optTextEl.closest === 'function'
                ? optTextEl.closest('.bank-option-cell')
                : optTextEl.parentElement;
              if (optCell && typeof optCell.querySelector === 'function') {
                const existingIcon = optCell.querySelector('.opt-status-icon');
                if (i === ansIdx) {
                  if (!existingIcon && typeof document.createElement === 'function' && typeof optCell.appendChild === 'function') {
                    const iconEl = document.createElement('span');
                    iconEl.className = 'opt-status-icon';
                    if (typeof iconEl.setAttribute === 'function') iconEl.setAttribute('aria-hidden', 'true');
                    iconEl.textContent = '✓';
                    optCell.appendChild(iconEl);
                  } else if (existingIcon) {
                    existingIcon.textContent = '✓';
                  }
                } else if (existingIcon && typeof existingIcon.remove === 'function') {
                  existingIcon.remove();
                }
              }
            });
          }
        }
      } else if (btnEl && typeof btnEl.closest === 'function') {
        const badgeEl = btnEl.closest('.card-missing-image-badge');
        if (badgeEl) badgeEl.remove();
      }
    }

    this.showToast('Đã gỡ cảnh báo thiếu hình minh họa', 'success');
    return updatedCard;
  },

  // --- REMAP EXPLANATION LETTERS ON SHUFFLE ---
  remapExplanationLetters(text, letterMap) {
    if (!text || !letterMap || typeof text !== 'string') return text || '';

    const normMap = {};
    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    letters.forEach((L, idx) => {
      const l = L.toLowerCase();
      const mapped = letterMap[L] || letterMap[l] || letterMap[idx];
      if (mapped) {
        normMap[L] = String(mapped).toUpperCase();
        normMap[l] = String(mapped).toLowerCase();
      }
    });

    let hasChange = false;
    for (const [k, v] of Object.entries(normMap)) {
      if (k.toUpperCase() !== v.toUpperCase()) {
        hasChange = true;
        break;
      }
    }
    if (!hasChange) return text;

    const nonce = this._makeRichTextNonce();
    const protectedBlocks = [];
    const protect = (match) => {
      const idx = protectedBlocks.length;
      protectedBlocks.push(match);
      return `@@@MS_${nonce}_EXP_PROTECTED_${idx}@@@`;
    };

    let str = text;
    str = str.replace(/```[\s\S]*?```/g, protect);
    str = str.replace(/`[^`\r\n]+`/g, protect);
    str = str.replace(/\$\$[\s\S]*?\$\$/g, protect);
    str = str.replace(/\\\[[\s\S]*?\\\]/g, protect);
    str = str.replace(/\\\(.*?\\\)/g, protect);
    str = str.replace(/\$[^$\r\n]+?\$/g, protect);

    const groupRegex = /((?:^|[^\p{L}\p{N}_])(?:phương án|đáp án|lựa chọn|loại trừ|loại bỏ|loại|chọn)(?:\s+(?:các\s+)?(?:phương án|đáp án|lựa chọn|câu))?(?:\s*(?:là|gồm|đúng là|sai là|:))?\s+)(\(?[A-Ga-g]\)?(?:(?:[\s,;]+|[\s,;]+(?:và|hoặc|hay|and|or)[\s,;]+)\(?[A-Ga-g]\)?)*)(?=[^\p{L}\p{N}]|$)/giu;

    str = str.replace(groupRegex, (fullMatch, prefix, lettersList) => {
      const remappedLetters = lettersList.replace(/(?<!\p{L})([A-Ga-g])(?!\p{L})/gu, (m, letter) => {
        return normMap[letter] || letter;
      });
      return `${prefix}${remappedLetters}`;
    });

    protectedBlocks.forEach((block, idx) => {
      str = str.replace(`@@@MS_${nonce}_EXP_PROTECTED_${idx}@@@`, () => block);
    });

    return str;
  },

  getOptionLetterMap(card, cardIdx = null) {
    const session = this.activeSession;
    if (!session || !session.cardShuffledOptions) return null;
    const idx = (cardIdx !== null && cardIdx !== undefined) ? cardIdx : session.currentIndex;
    const shuffledList = session.cardShuffledOptions[idx];
    if (!shuffledList || !Array.isArray(shuffledList)) return null;

    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const letterMap = {};

    shuffledList.forEach((item, displayIdx) => {
      const displayLetter = defaultLetters[displayIdx] || String.fromCharCode(65 + displayIdx);
      const origIdx = (item.originalIdx !== undefined) ? item.originalIdx : (item.origIdx !== undefined ? item.origIdx : displayIdx);
      const origLetter = defaultLetters[origIdx] || String.fromCharCode(65 + origIdx);

      letterMap[origLetter] = displayLetter;
      letterMap[origLetter.toLowerCase()] = displayLetter.toLowerCase();
      letterMap[origIdx] = displayLetter;
    });

    return letterMap;
  },

  // --- MARKDOWN TABLE PARSER & CELL RENDERER ---
  _renderMarkdownTable(tableStr) {
    if (!tableStr) return null;
    const lines = tableStr.trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;

    let delimIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+[ \t]*\|?$/.test(line)) {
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
      const cells = clean.split('|').map(c => c.replace(/@@@ESCAPED_PIPE@@@/g, '|').trim());
      return cells;
    };

    const delimCells = parseRow(lines[delimIdx]);
    const alignments = delimCells.map(c => {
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
          const align = alignments[idx] ? ` class="text-${alignments[idx]}"` : '';
          const content = this._renderTableCell(cell);
          html += `<th${align}>${content}</th>`;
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
          const align = alignments[idx] ? ` class="text-${alignments[idx]}"` : '';
          const content = this._renderTableCell(cell);
          html += `<td${align}>${content}</td>`;
        });
        html += '</tr>';
      });
      html += '</tbody>';
    }

    html += '</table></div>';
    return html;
  },

  _renderTableCell(cellText) {
    if (!cellText) return '';
    const nonce = this._makeRichTextNonce();
    const inlineCodes = [];
    const str = cellText.replace(/`([^`\r\n]+)`/g, (match, inline) => {
      const idx = inlineCodes.length;
      inlineCodes.push(`<code class="inline-code">${this._escapeHtml(inline)}</code>`);
      return `@@@MS_${nonce}_INLINE_CODE_${idx}@@@`;
    });

    let rendered = this.renderLatexText(str);

    inlineCodes.forEach((cHtml, idx) => {
      rendered = rendered.replace(`@@@MS_${nonce}_INLINE_CODE_${idx}@@@`, () => cHtml);
    });

    return rendered;
  },

  // --- HELPER: SMART KATEX SOFT-BREAK FOR INLINE FORMULAS ---
  _normalizeKatexLineBreaks(code) {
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
  },

  // --- HELPER: RENDER SINGLE MATH FORMULA VIA KATEX ---
  _renderMathCode(rawMathCode, isBlock) {
    let code = rawMathCode;
    code = code.replace(/\x09heta/g, '\\theta')
               .replace(/\x0crac/g, '\\frac')
               .replace(/\x08eta/g, '\\beta')
               .replace(/\x0dho/g, '\\rho')
               .replace(/\\frac\{/g, '\\dfrac{');

    code = code.replace(/@@@MS_ESCAPED_DOLLAR@@@/g, '\\$');
    code = code.replace(/(^|[^\\])%/g, '$1\\%');
    if (!isBlock) {
      code = this._normalizeKatexLineBreaks(code);
    }

    const hasKatex = (typeof katex !== 'undefined' && typeof katex.renderToString === 'function') ||
                     (typeof window !== 'undefined' && typeof window.katex !== 'undefined' && typeof window.katex.renderToString === 'function');
    const katexEngine = typeof katex !== 'undefined' && typeof katex.renderToString === 'function'
      ? katex
      : (typeof window !== 'undefined' ? window.katex : null);

    if (!hasKatex || !katexEngine) {
      return `<span class="katex-inline-wrap inline-block align-middle mx-1 font-mono">${this._escapeHtml(code)}</span>`;
    }

    try {
      const cacheKey = (isBlock ? 'B:' : 'I:') + code;
      let rendered = null;
      let cache = (typeof this !== 'undefined' && this && this._katexCache) || null;
      if (!cache) {
        try {
          if (typeof globalThis !== 'undefined') {
            if (!globalThis._msKatexCache) globalThis._msKatexCache = new Map();
            cache = globalThis._msKatexCache;
          }
        } catch (_) {}
      }

      if (cache && cache.has(cacheKey)) {
        rendered = cache.get(cacheKey);
      } else {
        rendered = katexEngine.renderToString(code, {
          displayMode: isBlock,
          throwOnError: false,
          maxSize: 50,
          maxExpand: 100,
          trust: false
        });
        if (cache) {
          if (cache.size >= 2500) {
            const firstKey = cache.keys().next().value;
            cache.delete(firstKey);
          }
          cache.set(cacheKey, rendered);
        }
      }

      if (isBlock) {
        return `<div class="katex-display-wrap overflow-x-auto">${rendered}</div>`;
      } else {
        return `<span class="katex-inline-wrap inline-block align-middle mx-1">${rendered}</span>`;
      }
    } catch (e) {
      console.warn('KaTeX render error:', e);
      return `<span class="katex-inline-wrap inline-block align-middle mx-1 font-mono">${this._escapeHtml(code)}</span>`;
    }
  },

  _getFullLatexCache() {
    if (typeof globalThis === 'undefined') return null;
    if (!globalThis._msFullLatexCache) {
      globalThis._msFullLatexCache = new Map();
    }
    return globalThis._msFullLatexCache;
  },

  _setFullLatexCache(key, html) {
    const cache = this._getFullLatexCache();
    if (!cache || !key) return;
    if (cache.size >= 2000) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
    cache.set(key, html);
  },

  seedRichTextCache(entries = []) {
    if (!Array.isArray(entries) || entries.length === 0) return 0;
    let seeded = 0;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry || typeof entry.html !== 'string') continue;
      const rawKey = entry.key !== undefined ? entry.key : entry.text;
      if (rawKey === undefined || rawKey === null) continue;
      const stripped = this.stripCitationArtifacts(String(rawKey));
      if (!stripped.trim()) continue;
      this._setFullLatexCache('RT:' + stripped, entry.html);
      if (!stripped.includes('\n') && !stripped.includes('```') && !stripped.includes('`') &&
          !(stripped.includes('|') && /\|[ \t]*:?-{2,}:?[ \t]*\|/.test(stripped))) {
        this._setFullLatexCache(stripped, entry.html);
      }
      seeded++;
    }
    return seeded;
  },

  // --- RICH TEXT & MARKDOWN CODE & MIXED LATEX PARSER & RENDERER ---
  formatRichText(text) {
    if (text === null || text === undefined) return '';
    let str = this.stripCitationArtifacts(String(text));
    if (!str.trim()) return '';

    const cache = this._getFullLatexCache();
    const cacheKey = 'RT:' + str;
    if (cache && cache.has(cacheKey)) {
      return cache.get(cacheKey);
    }

    const nonce = this._makeRichTextNonce();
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
      const safeCode = this._escapeHtml(cleanCode);
      const langAttr = lang ? ` data-lang="${this._escapeHtml(lang)}" class="language-${this._escapeHtml(lang)}"` : '';
      return `\n${makeToken('BLOCK', `<pre class="code-block"${langAttr}><code>${safeCode}</code></pre>`)}\n`;
    });

    str = str.replace(/```([\s\S]*?)```/g, (match, code) => {
      const safeCode = this._escapeHtml(code.trim().split(dollarToken).join('\\$'));
      return `\n${makeToken('BLOCK', `<pre class="code-block"><code>${safeCode}</code></pre>`)}\n`;
    });

    const tableRegex = /((?:^[ \t]*\|?[^\r\n|]+\|[^\r\n]*\|?[ \t]*\r?\n)+^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+[ \t]*\|?[ \t]*(?:\r?\n^[ \t]*\|?[^\r\n|]+\|[^\r\n]*\|?[ \t]*)*)/gm;
    str = str.replace(tableRegex, (match) => {
      const rawTable = match.split(dollarToken).join('\\$');
      const tableHtml = this._renderMarkdownTable(rawTable);
      if (!tableHtml) return match;
      return `\n${makeToken('BLOCK', tableHtml)}\n`;
    });

    str = str.replace(/`([^`\r\n]+)`/g, (match, inline) => {
      const safeInline = this._escapeHtml(inline.split(dollarToken).join('\\$'));
      return makeToken('INLINE', `<code class="inline-code">${safeInline}</code>`);
    });

    const mathRegex = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]+?\$)/g;

    str = str.replace(mathRegex, (match) => {
      let isBlock = false;
      let code = match;
      if (code.startsWith('$$') && code.endsWith('$$')) {
        isBlock = true;
        code = code.slice(2, -2);
      } else if (code.startsWith('\\[') && code.endsWith('\\]')) {
        isBlock = true;
        code = code.slice(2, -2);
      } else if (code.startsWith('\\(') && code.endsWith('\\)')) {
        isBlock = false;
        code = code.slice(2, -2);
      } else if (code.startsWith('$') && code.endsWith('$')) {
        isBlock = false;
        code = code.slice(1, -1);
      }

      const cleanMathCode = code.split(dollarToken).join('\\$').trim();
      const renderedHtml = this._renderMathCode(cleanMathCode, isBlock);
      return isBlock ? `\n${makeToken('BLOCK', renderedHtml)}\n` : makeToken('INLINE', renderedHtml);
    });

    const makeInlineImageToken = (url, rawAlt) => {
      const safeUrl = this._sanitizeInlineHttpsImageUrl(url);
      if (!safeUrl) return null;
      const safeSrc = this._escapeHtml(safeUrl);
      const safeAlt = this._escapeHtml((rawAlt && rawAlt.trim()) ? rawAlt.trim() : 'Hình minh họa');
      return makeToken(
        'INLINE',
        `<img class="rich-inline-img" src="${safeSrc}" alt="${safeAlt}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
      );
    };

    str = str.replace(/!\[([^\]\r\n]{0,120})\]\((https:\/\/[^\s)\r\n]+)\)/g, (match, alt, url) => {
      return makeInlineImageToken(url, alt) || match;
    });

    str = str.replace(/\[(https:\/\/[^\s\]\r\n]+)\]/g, (match, url) => {
      return makeInlineImageToken(url, '') || match;
    });

    const tokenRegex = new RegExp(`(@@@MS_${nonce}_(?:BLOCK|INLINE)_\\d+@@@)`, 'g');
    const segments = str.split(tokenRegex);
    const escapedSegments = segments.map(seg => {
      if (tokenMap.has(seg)) {
        return seg;
      }
      return this._escapeHtml(seg).replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>');
    });
    let processed = escapedSegments.join('');

    const blockWrapRe = new RegExp(`(?:\\r?\\n)*(@@@MS_${nonce}_BLOCK_\\d+@@@)(?:\\r?\\n)*`, 'g');
    processed = processed.replace(blockWrapRe, '\n$1\n');

    processed = processed.replace(/\r?\n/g, '<br>');

    const brBeforeBlockRe = new RegExp(`(?:<br\\s*\\/?>)+(@@@MS_${nonce}_BLOCK_\\d+@@@)`, 'gi');
    const brAfterBlockRe = new RegExp(`(@@@MS_${nonce}_BLOCK_\\d+@@@)(?:<br\\s*\\/?>)+`, 'gi');
    processed = processed.replace(brBeforeBlockRe, '$1');
    processed = processed.replace(brAfterBlockRe, '$1');

    const entries = Array.from(tokenMap.entries());
    for (let i = entries.length - 1; i >= 0; i--) {
      const [token, html] = entries[i];
      processed = processed.replace(token, () => html);
    }

    processed = processed.split(dollarToken).join('$');

    this._setFullLatexCache(cacheKey, processed);
    if (!str.includes('\n') && !str.includes('```') && !str.includes('`') &&
        !(str.includes('|') && /\|[ \t]*:?-{2,}:?[ \t]*\|/.test(str))) {
      this._setFullLatexCache(str, processed);
    }
    return processed;
  },

  // --- ROBUST MIXED LATEX & TEXT PARSER & RENDERER ---
  renderLatexText(text) {
    if (text === null || text === undefined) return '';
    let str = this.stripCitationArtifacts(String(text));
    if (!str.trim()) return '';

    if (str.includes('```') || str.includes('`') || (str.includes('|') && /\|[ \t]*:?-{2,}:?[ \t]*\|/.test(str))) {
      return this.formatRichText(text);
    }

    const rawCacheKey = str;
    if (typeof globalThis !== 'undefined') {
      if (!globalThis._msFullLatexCache) globalThis._msFullLatexCache = new Map();
      if (globalThis._msFullLatexCache.has(rawCacheKey)) {
        return globalThis._msFullLatexCache.get(rawCacheKey);
      }
    }

    const nonce = this._makeRichTextNonce();
    const dollarToken = `@@@MS_${nonce}_DOLLAR@@@`;
    str = str.replace(/(?<!\\)\\\$/g, dollarToken);

    if (str.indexOf('$') === -1 && str.indexOf('\\(') === -1 && str.indexOf('\\[') === -1) {
      if (str.indexOf('**') !== -1) {
        return this._escapeHtml(str).replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>').split(dollarToken).join('$');
      }
      return this._escapeHtml(str).split(dollarToken).join('$');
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
      if (match.index > lastIdx) {
        parts.push({ type: 'text', content: str.slice(lastIdx, match.index) });
      }
      parts.push({ type: 'math', raw: match[0] });
      lastIdx = mathRegex.lastIndex;
    }
    if (lastIdx < str.length) {
      parts.push({ type: 'text', content: str.slice(lastIdx) });
    }

    const cleanMath = (raw) => {
      let isBlock = false;
      let code = raw;
      if (code.startsWith('$$') && code.endsWith('$$')) {
        isBlock = true;
        code = code.slice(2, -2);
      } else if (code.startsWith('\\[') && code.endsWith('\\]')) {
        isBlock = true;
        code = code.slice(2, -2);
      } else if (code.startsWith('\\(') && code.endsWith('\\)')) {
        isBlock = false;
        code = code.slice(2, -2);
      } else if (code.startsWith('$') && code.endsWith('$')) {
        isBlock = false;
        code = code.slice(1, -1);
      }

      code = code.replace(/\x09heta/g, '\\theta')
                 .replace(/\x0crac/g, '\\frac')
                 .replace(/\x08eta/g, '\\beta')
                 .replace(/\x0dho/g, '\\rho')
                 .replace(/\\frac\{/g, '\\dfrac{');

      code = code.split(dollarToken).join('\\$');
      code = code.replace(/(^|[^\\])%/g, '$1\\%');

      return { code: code.trim(), isBlock };
    };

    const renderedParts = parts.map(p => {
      if (p.type === 'text') {
        return this._escapeHtml(p.content).replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>').split(dollarToken).join('$');
      } else {
        const { code, isBlock } = cleanMath(p.raw);
        return this._renderMathCode(code, isBlock);
      }
    }).join('');

    const finalHtml = renderedParts.split(dollarToken).join('$');

    if (typeof globalThis !== 'undefined' && globalThis._msFullLatexCache) {
      if (globalThis._msFullLatexCache.size >= 1500) {
        const firstKey = globalThis._msFullLatexCache.keys().next().value;
        globalThis._msFullLatexCache.delete(firstKey);
      }
      globalThis._msFullLatexCache.set(rawCacheKey, finalHtml);
    }
    return finalHtml;
  },

  // --- CSP-SAFE KATEX / RICH-TEXT DOM HYDRATION ---
  _rewriteInlineStyleAttrsToData(html) {
    if (!html || typeof html !== 'string' || !/\bstyle\s*=/i.test(html)) return html;
    return html.replace(/<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+(?:[^<>"']|"[^"]*"|'[^']*')*)?)>/g, (tagMatch, tagName, attrs) => {
      if (!attrs || !/\bstyle\s*=/i.test(attrs)) return tagMatch;
      const nextAttrs = attrs.replace(
        /(^|\s)style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
        (_, ws, dq, sq) => {
          const val = dq !== undefined ? dq : String(sq || '').replace(/"/g, '&quot;');
          return `${ws}data-csp-style="${val}"`;
        }
      );
      return `<${tagName}${nextAttrs}>`;
    });
  },

  _applyCssTextViaCssom(el, cssText) {
    if (!el || !el.style || !cssText) return;
    const decls = String(cssText).split(';');
    for (let i = 0; i < decls.length; i++) {
      const decl = decls[i].trim();
      if (!decl) continue;
      const colonIdx = decl.indexOf(':');
      if (colonIdx === -1) continue;
      const prop = decl.slice(0, colonIdx).trim();
      let val = decl.slice(colonIdx + 1).trim();
      if (!prop || !val) continue;
      let priority = '';
      if (/\s*!important\s*$/i.test(val)) {
        val = val.replace(/\s*!important\s*$/i, '').trim();
        priority = 'important';
      }
      if (!val) continue;
      if (typeof el.style.setProperty === 'function') {
        el.style.setProperty(prop, val, priority);
      } else {
        const camel = prop.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        el.style[camel] = priority ? `${val} !important` : val;
      }
    }
  },

  hydrateInlineStyles(root) {
    if (!root) return root;
    const applyEl = (node) => {
      if (!node || typeof node.getAttribute !== 'function') return;
      const cssText = node.getAttribute('data-csp-style');
      if (typeof node.removeAttribute === 'function') node.removeAttribute('data-csp-style');
      if (cssText) this._applyCssTextViaCssom(node, cssText);
    };
    if (typeof root.hasAttribute === 'function' && root.hasAttribute('data-csp-style')) {
      applyEl(root);
    }
    if (typeof root.querySelectorAll === 'function') {
      const nodes = root.querySelectorAll('[data-csp-style]');
      for (let i = 0; i < nodes.length; i++) applyEl(nodes[i]);
    }
    return root;
  },

  createSafeFragment(html) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const tpl = document.createElement('template');
    if (!tpl || !('content' in tpl)) return null;
    tpl.innerHTML = this._rewriteInlineStyleAttrsToData(html == null ? '' : String(html));
    this.hydrateInlineStyles(tpl.content);
    return tpl.content;
  },

  setSafeHtml(el, html) {
    if (!el) return el;
    const str = html == null ? '' : String(html);
    if (!str || !/\bstyle\s*=/i.test(str)) {
      el.innerHTML = str;
      return el;
    }
    const frag = this.createSafeFragment(str);
    if (frag) {
      if (typeof el.replaceChildren === 'function') {
        el.replaceChildren(frag);
      } else {
        el.textContent = '';
        if (typeof el.appendChild === 'function') el.appendChild(frag);
      }
      return el;
    }
    el.innerHTML = str;
    return el;
  },

  // --- KATEX MATH RENDERING ---
  renderMath(container) {
    if (typeof renderMathInElement === 'function' && container) {
      try {
        renderMathInElement(container, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false }
          ],
          ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
          throwOnError: false,
          maxSize: 50,
          maxExpand: 100,
          trust: false
        });
      } catch (err) {
        console.warn('KaTeX rendering error:', err);
      }
    }
    this.hydrateInlineStyles(container);
  },

  extractClozeBlanks(text) {
    if (!text || typeof text !== 'string') return [];
    const blanks = [];
    const re = /\{\{c(\d+)::([\s\S]*?)\}\}/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      const inner = m[2];
      const sepIdx = inner.indexOf('::');
      const answer = (sepIdx === -1 ? inner : inner.slice(0, sepIdx)).trim();
      const hint = sepIdx === -1 ? '' : inner.slice(sepIdx + 2).trim();
      if (!answer) continue;
      blanks.push({
        index: blanks.length,
        num: Number(m[1]) || (blanks.length + 1),
        answer,
        hint,
        raw: m[0]
      });
    }
    return blanks;
  },

  getCardTypeBadgeHtml(card) {
    const t = card && card.type ? String(card.type).trim().toLowerCase() : 'multiple_choice';
    if (t === 'numeric') return '<span class="topic-badge topic-badge--numeric">Điền số</span>';
    if (t === 'multi_select') return '<span class="topic-badge topic-badge--multi-select">Chọn nhiều</span>';
    if (t === 'short_text') return '<span class="topic-badge topic-badge--short-text">Điền ngắn</span>';
    if (t === 'cloze') return '<span class="topic-badge topic-badge--cloze">Cloze</span>';
    return '';
  },

  formatClozeQuestion(text, { mode = 'masked', userAnswers = null, results = null } = {}) {
    if (text === null || text === undefined) return '';
    const raw = String(text);
    if (!/\{\{c\d+::[\s\S]*?\}\}/i.test(raw)) {
      return this.formatRichText(raw);
    }

    const nonce = this._makeRichTextNonce();
    const tokens = [];
    const placeholderText = raw.replace(/\{\{c(\d+)::([\s\S]*?)\}\}/gi, (full, numStr, inner) => {
      const sepIdx = inner.indexOf('::');
      const answer = (sepIdx === -1 ? inner : inner.slice(0, sepIdx)).trim();
      const hint = sepIdx === -1 ? '' : inner.slice(sepIdx + 2).trim();
      if (!answer) return full;

      const idx = tokens.length;
      const token = `@@@CLOZE_${nonce}_${idx}@@@`;
      let replacementHtml = '';

      if (mode === 'masked') {
        const label = hint ? this._escapeHtml(hint) : '...';
        replacementHtml = `<span class="cloze-blank" data-cloze-idx="${idx}">[ ${label} ]</span>`;
      } else {
        const displayAnswer = answer.includes('|')
          ? answer.split('|').map(s => s.trim()).filter(Boolean).join(' / ')
          : answer;
        const renderedAns = this.formatRichText(displayAnswer);
        const resVal = Array.isArray(results) ? results[idx] : undefined;
        const resCls = resVal === true ? ' is-correct' : (resVal === false ? ' is-incorrect' : '');
        const bankCls = mode === 'bank' ? ' cloze-reveal--bank' : '';
        const userTip = (resVal === false && Array.isArray(userAnswers) && userAnswers[idx] !== undefined && String(userAnswers[idx]).trim() !== '')
          ? ` title="Bạn nhập: ${this._escapeHtml(String(userAnswers[idx]).trim())}"`
          : '';
        replacementHtml = `<span class="cloze-reveal${bankCls}${resCls}" data-cloze-idx="${idx}"${userTip}>${renderedAns}</span>`;
      }

      tokens.push([token, replacementHtml]);
      return token;
    });

    let html = this.formatRichText(placeholderText);
    for (let i = 0; i < tokens.length; i++) {
      const [token, replacementHtml] = tokens[i];
      html = html.replace(token, () => replacementHtml);
    }
    return html;
  },

  _makeRichTextNonce() {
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
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`.replace(/[^a-zA-Z0-9]/g, '');
  },

  _escapeHtml(str) {
    if (str === null || str === undefined || str === false) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  },

  _escapeJsAttr(str) {
    if (str === null || str === undefined || str === false) return '';
    const jsEscaped = String(str)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029')
      .replace(/</g, '\\x3c')
      .replace(/>/g, '\\x3e');
    return this._escapeHtml(jsEscaped);
  }
};
