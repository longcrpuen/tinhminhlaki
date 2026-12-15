/**
 * Database Backup, Snapshots, Integrity & Import/Export Mixin
 */
(function (root) {
  'use strict';

  const methods = {
    // --- IMPORT / EXPORT ---
    async importDeckWithCards(data) {
      let parsed;
      if (typeof data === 'string') {
        parsed = AIParser.parse(data);
      } else {
        parsed = AIParser._normalizeJsonData(data);
      }
  
      // Determine subject
      let subjectId = data.subjectId || null;
      if (!subjectId && parsed.subject) {
        const existing = await this.findSubjectByName(parsed.subject);
        if (existing) {
          subjectId = existing.id;
        } else {
          const newSubj = await this.saveSubject({
            name: parsed.subject.trim(),
            icon: '📚',
            color: '#8b5cf6'
          });
          subjectId = newSubj.id;
        }
      }
      if (!subjectId) {
        const def = await this.ensureDefaultSubject();
        subjectId = def.id;
      }
  
      const deck = await this.saveDeck({
        name: parsed.deckName,
        description: parsed.description,
        subjectId: subjectId
      });
  
      const cards = parsed.cards.map(c => ({
        ...c,
        id: this.generateUniqueCardId(),
        deckId: deck.id,
        subjectId: subjectId,
        srs: {
          repetition: 0,
          interval: 0,
          easeFactor: 2.5,
          dueDate: Date.now(),
          state: 'new'
        },
        stats: {
          reviewsCount: 0,
          correctCount: 0,
          incorrectCount: 0,
          lastReviewed: null
        }
      }));
  
      await this.saveCardsBatch(cards, { forceNew: true });
      this.invalidateSubjectCache();
      return { deck, subjectId, cardsCount: cards.length, errors: parsed.errors };
    },
  
    // --- SNAPSHOTS & SELF-HEALING FALLBACK ---
    async createSnapshot(label = 'auto') {
      try {
        await this.init();
        const [subjects, decks, cards] = await Promise.all([
          this.getAllSubjects(),
          this.getAllDecks(),
          this.getAllCards()
        ]);
        const existingSnapshots = await this.getMeta('db_snapshots', []);
        const neededIds = new Set();
        for (let i = 0; i < cards.length; i++) {
          this._collectCardMediaIds(cards[i], neededIds);
        }
  
        const newSnapshot = {
          id: 'snap_' + Date.now(),
          timestamp: Date.now(),
          label,
          subjectsCount: subjects.length,
          decksCount: decks.length,
          cardsCount: cards.length,
          subjects,
          decks,
          cards,
          mediaIds: Array.from(neededIds)
        };
  
        const prevSnapshots = Array.isArray(existingSnapshots) ? existingSnapshots : [];
        const updated = [newSnapshot, ...prevSnapshots].slice(0, 2); // Keep last 2 slim snapshots
        await this.setMeta('db_snapshots', updated);
        if (prevSnapshots.length >= 2 && this._hasMediaStore()) {
          try {
            await this.gcOrphanedMedia();
          } catch (_) {}
        }
        return newSnapshot;
      } catch (e) {
        if (this._isQuotaExceededError(e)) throw e;
        console.warn('Could not create DB snapshot:', e);
        return null;
      }
    },
  
    async getSnapshots() {
      return this.getMeta('db_snapshots', []);
    },
  
    async restoreSnapshot(index = 0) {
      await this.init();
      const snapshots = await this.getSnapshots();
      if (!snapshots || index < 0 || snapshots.length <= index || !snapshots[index]) {
        throw new Error('Không tìm thấy bản sao lưu snapshot phù hợp.');
      }
      const snap = snapshots[index];
      const currentSubjects = await this.getAllSubjects();
      let subjectsToRestore = Array.isArray(snap.subjects) && snap.subjects.length > 0
        ? snap.subjects.slice()
        : currentSubjects.slice();
  
      // Preserve any existing custom subject still referenced by snapshot decks/cards
      const subjIds = new Set(subjectsToRestore.filter(Boolean).map(s => s.id));
      const currentById = new Map(currentSubjects.filter(Boolean).map(s => [s.id, s]));
      const checkReferenced = (sid) => {
        if (sid && !subjIds.has(sid) && currentById.has(sid)) {
          subjIds.add(sid);
          subjectsToRestore.push(currentById.get(sid));
        }
      };
      (snap.decks || []).forEach(d => checkReferenced(d?.subjectId));
      (snap.cards || []).forEach(c => checkReferenced(c?.subjectId));
  
      return this.importAll({
        subjects: subjectsToRestore,
        decks: snap.decks || [],
        cards: snap.cards || [],
        media: Array.isArray(snap.media) ? snap.media : []
      }, 'replace', { preserveSnapshotMedia: true });
    },
  
    async recoverOrphanedCards() {
      await this.init();
      const decks = await this.getAllDecks();
      const cards = await this.getAllCards();
      if (decks.length === 0 || cards.length === 0) return 0;
  
      const deckIdSet = new Set(decks.map(d => d.id));
      const orphaned = cards.filter(c => !c.deckId || !deckIdSet.has(c.deckId));
      if (orphaned.length === 0) return 0;
  
      // Attach to first available deck
      const fallbackDeckId = decks[0].id;
      for (const card of orphaned) {
        card.deckId = fallbackDeckId;
        card.updatedAt = Date.now();
      }
      await this.saveCardsBatch(orphaned);
      return orphaned.length;
    },
  
    // --- DUPLICATE SUBJECTS DETECTION & MERGING (PHASE 1Q) ---
    async findDuplicateSubjectGroups() {
      await this.init();
      const subjects = await this.getAllSubjects();
      const byName = new Map();
  
      for (const s of subjects) {
        if (!s || !s.name) continue;
        // So khớp tên môn học đã cắt khoảng trắng 2 đầu
        const key = s.name.trim();
        if (!byName.has(key)) byName.set(key, []);
        byName.get(key).push(s);
      }
  
      const duplicateGroups = [];
      for (const [name, list] of byName.entries()) {
        if (list.length > 1) {
          // Ưu tiên giữ lại môn được tạo sớm nhất làm môn gốc (primary)
          list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
          duplicateGroups.push({
            name,
            primary: list[0],
            duplicates: list.slice(1)
          });
        }
      }
      return duplicateGroups;
    },
  
    async mergeDuplicateSubjectGroups(groups = null) {
      const dupGroups = groups || await this.findDuplicateSubjectGroups();
      if (!dupGroups || dupGroups.length === 0) return 0;
  
      let mergedCount = 0;
      for (const group of dupGroups) {
        for (const dup of group.duplicates) {
          await this.mergeSubjects(dup.id, group.primary.id);
          mergedCount++;
        }
      }
      this.revision = (this.revision || 1) + 1;
      this.invalidateSubjectCache();
      return mergedCount;
    },
  
    _cleanCitationText(text) {
      if (!text || typeof text !== 'string') return text;
      return text
        .replace(/\[\s*cite(?:_start|_end)?\s*(?::[^\]]*)?\]/gi, '')
        .replace(/【[^】]*】/g, '')
        .replace(/\s+([.,;:?!])/g, '$1')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
    },
  
    /**
     * Tự động phát hiện và khôi phục các phương án đáp án (options) đã bị vòng lặp regex cũ
     * trong parser.js cắt hỏng ("R. – s", "X. s", "U. s", "R. + s", "A. > AB", "A. > BC", "> B"...).
     * Giữ nguyên 100% tiến độ học SRS và thống kê của thẻ.
     * @param {Object} card
     * @returns {boolean} true nếu thẻ vừa được sửa và cần lưu lại vào IndexedDB
     */
    healCorruptedCardOptions(card) {
      if (!card || card.type === 'numeric' || card.type === 'short_text' || card.type === 'cloze' || !Array.isArray(card.options) || card.options.length === 0) {
        return false;
      }
  
      const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
      const lowerLetters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
      let mutated = false;
  
      if (card.type === 'multi_select') {
        const rawIds = Array.isArray(card.correct_option_ids) ? card.correct_option_ids : (Array.isArray(card.correctOptionIds) ? card.correctOptionIds : []);
        const validSet = new Set(rawIds.map(id => lowerLetters.indexOf(String(id || '').trim().toLowerCase())).filter(i => i !== -1 && i < card.options.length));
        if (validSet.size === 0 && Array.isArray(card.rawOptions)) card.rawOptions.forEach((ro, i) => { if (ro?.isCorrect === true && i < card.options.length) validSet.add(i); });
        const sorted = Array.from(validSet).sort((a, b) => a - b);
        const expectedIds = sorted.map(i => defaultLetters[i] || `${i + 1}`);
        const prev = Array.isArray(card.correct_option_ids) ? card.correct_option_ids : [];
        if (prev.length !== expectedIds.length || prev.some((v, i) => v !== expectedIds[i])) { card.correct_option_ids = expectedIds; mutated = true; }
        const prevC = Array.isArray(card.correctOptionIds) ? card.correctOptionIds : [];
        if (prevC.length !== expectedIds.length || prevC.some((v, i) => v !== expectedIds[i])) { card.correctOptionIds = [...expectedIds]; mutated = true; }
        if (Array.isArray(card.rawOptions)) card.rawOptions.forEach((ro, i) => { if (ro && typeof ro === 'object' && Boolean(ro.isCorrect) !== validSet.has(i)) { ro.isCorrect = validSet.has(i); mutated = true; } });
        const firstIdx = sorted.length > 0 ? sorted[0] : -1;
        if (card.answerIndex !== firstIdx) { card.answerIndex = firstIdx; mutated = true; }
        return mutated;
      }

      // Bước 1: Giải quyết index đáp án đúng chuẩn xác từ correct_option_id / correctOptionId / answerIndex
      let resolvedAnswerIdx = typeof card.answerIndex === 'number' && card.answerIndex >= 0 ? card.answerIndex : 0;
      const rawCid = card.correct_option_id ?? card.correctOptionId ?? null;
      if (rawCid !== null && rawCid !== undefined && String(rawCid).trim() !== '') {
        const cid = String(rawCid).trim().toLowerCase();
        const rawOptIdx = Array.isArray(card.rawOptions)
          ? card.rawOptions.findIndex(ro => ro && typeof ro === 'object' && String(ro.id ?? '').trim().toLowerCase() === cid)
          : -1;
        if (rawOptIdx !== -1 && rawOptIdx < card.options.length) {
          resolvedAnswerIdx = rawOptIdx;
        } else {
          const letterIdx = lowerLetters.indexOf(cid);
          if (letterIdx !== -1 && letterIdx < card.options.length) {
            resolvedAnswerIdx = letterIdx;
          }
        }
      }
      if (card.answerIndex !== resolvedAnswerIdx) {
        card.answerIndex = resolvedAnswerIdx;
        mutated = true;
      }
      const preservedRawId = Array.isArray(card.rawOptions) && card.rawOptions[resolvedAnswerIdx] && typeof card.rawOptions[resolvedAnswerIdx] === 'object'
        ? String(card.rawOptions[resolvedAnswerIdx].id ?? '').trim().toLowerCase()
        : '';
      const expectedCid = preservedRawId || lowerLetters[resolvedAnswerIdx] || 'a';
      if (card.correct_option_id !== expectedCid) {
        card.correct_option_id = expectedCid;
        mutated = true;
      }
      if (card.correctOptionId !== expectedCid) {
        card.correctOptionId = expectedCid;
        mutated = true;
      }
  
      // Helper: Làm sạch tiền tố hợp lệ duy nhất (A. / B) / C:) mà không bao giờ ăn vào nội dung
      const normalizeSingleText = (rawStr) => {
        let s = String(rawStr ?? '').trim();
        const m = s.match(/^(?:[A-Da-d])[\.\)\:]\s+(.*)$/s);
        if (m && m[1].trim().length > 0) {
          s = m[1].trim();
        }
        return s;
      };
  
      // Helper: Kiểm tra xem một chuỗi rawOption có còn nguyên vẹn (không bị dính lỗi "> " hay "X. s") hay không
      const isCleanRawText = (txt) => {
        if (!txt || typeof txt !== 'string') return false;
        const t = txt.trim();
        if (/^(?:[A-Za-z]\.\s*)?>\s*\S/.test(t)) return false;
        if (/^(?:R\.\s*[–\-+]\s*s|X\.\s*s|U\.\s*s)$/i.test(t)) return false;
        return true;
      };
  
      // Bước 2: Khôi phục ưu tiên từ card.rawOptions (nơi lưu nguyên bản opt.text từ JSON lúc import)
      if (Array.isArray(card.rawOptions) && card.rawOptions.length === card.options.length) {
        const rawTexts = card.rawOptions.map(ro => (typeof ro === 'object' && ro !== null) ? String(ro.text ?? '').trim() : String(ro ?? '').trim());
        if (rawTexts.every(isCleanRawText)) {
          const rebuiltOptions = rawTexts.map((rt, idx) => {
            const clean = normalizeSingleText(rt);
            const rawId = typeof card.rawOptions[idx] === 'object' && card.rawOptions[idx] !== null
              ? String(card.rawOptions[idx].id ?? '').trim().toUpperCase()
              : '';
            const letter = (/^[A-G]$/.test(rawId) ? rawId : '') || defaultLetters[idx] || `${idx + 1}`;
            return `${letter}. ${clean}`;
          });
  
          let rebuiltDiff = card.options.length !== rebuiltOptions.length;
          if (!rebuiltDiff) {
            for (let idx = 0; idx < rebuiltOptions.length; idx++) {
              if (card.options[idx] !== rebuiltOptions[idx]) {
                rebuiltDiff = true;
                break;
              }
            }
          }
          if (rebuiltDiff) {
            card.options = rebuiltOptions;
            mutated = true;
          }
          return mutated;
        }
      }
  
      // Bước 3: Cơ chế khôi phục dự phòng (Fallback Heuristics) nếu thẻ không có rawOptions hoặc rawOptions bị ghi đè
      // Trích xuất đáp án đúng từ câu giải thích (VD: "... phương án chính xác là: r x s." hoặc "... phương án chính xác là: A-> BC.")
      let expAnswerHint = '';
      if (typeof card.explanation === 'string' && card.explanation.includes('phương án chính xác là:')) {
        const parts = card.explanation.split('phương án chính xác là:');
        expAnswerHint = parts[parts.length - 1].trim().replace(/\.$/, '').trim();
      }
  
      // Nhận diện quy luật mũi tên trong câu hỏi ("A->" hay "A ->")
      const qText = String(card.question || '');
      const prefersSpacedArrow = /([A-Za-z])\s+->/.test(qText) || /([A-Za-z])\s+->/.test(expAnswerHint);
      const defaultArrowPrefix = prefersSpacedArrow ? 'A -> ' : 'A-> ';
  
      const healedTexts = card.options.map((opt, idx) => {
        let raw = (typeof opt === 'object' && opt !== null) ? String(opt.text ?? '').trim() : String(opt ?? '').trim();
  
        // 3.1. Khôi phục bộ câu hỏi đại số quan hệ bị biến thành "R. – s", "X. s", "U. s", "R. + s"
        const strippedLead = raw.replace(/^[A-Da-d]\.\s+/, '').trim();
        if (/^R\.\s*[–\-]\s*s$/i.test(strippedLead)) return 'r – s';
        if (/^X\.\s*s$/i.test(strippedLead)) return 'r x s';
        if (/^U\.\s*s$/i.test(strippedLead)) return 'r U s';
        if (/^R\.\s*\+\s*s$/i.test(strippedLead)) return 'r + s';
  
        // 3.2. Khôi phục các đáp án phụ thuộc hàm bị cắt mất "A -" / "A-" thành "> AB", "A. > BC", "> B và A-> C"
        const brokenArrowMatch = strippedLead.match(/^(?:[A-Za-z]\.\s*)?>\s*(.+)$/);
        if (brokenArrowMatch) {
          const rhs = brokenArrowMatch[1].trim();
          // Nếu đây là phương án đúng và trong explanation có ghi rõ đáp án gốc, lấy chính xác từ explanation
          if (idx === resolvedAnswerIdx && expAnswerHint && expAnswerHint.endsWith(rhs)) {
            return expAnswerHint;
          }
          return `${defaultArrowPrefix}${rhs}`;
        }
  
        // 3.3. Nếu đây là phương án đúng và bị lệch với expAnswerHint do cắt nhầm ký tự đầu
        const clean = normalizeSingleText(strippedLead);
        if (idx === resolvedAnswerIdx && expAnswerHint && clean !== expAnswerHint && expAnswerHint.endsWith(clean)) {
          return expAnswerHint;
        }
  
        return clean;
      });
  
      const finalOptions = healedTexts.map((clean, idx) => {
        const letter = defaultLetters[idx] || `${idx + 1}`;
        return `${letter}. ${clean}`;
      });
  
      let optionsDiff = card.options.length !== finalOptions.length;
      if (!optionsDiff) {
        for (let idx = 0; idx < finalOptions.length; idx++) {
          if (card.options[idx] !== finalOptions[idx]) {
            optionsDiff = true;
            break;
          }
        }
      }
      if (optionsDiff) {
        card.options = finalOptions;
        card.rawOptions = healedTexts.map((clean, idx) => {
          const existingImg = (card.rawOptions && card.rawOptions[idx] && card.rawOptions[idx].image) || null;
          const entry = {
            id: lowerLetters[idx] || `${idx + 1}`,
            text: clean
          };
          if (existingImg) entry.image = existingImg;
          return entry;
        });
        mutated = true;
      }
  
      return mutated;
    },
  
    async ensureDataIntegrity() {
      const opts = (arguments[0] && typeof arguments[0] === 'object') ? arguments[0] : {};
      const force = Boolean(opts.force);
      await this.init();
      const targetVersion = this._integrityVersion || 2;
      const verifiedVer = await this.getMeta('integrityCheckVersion', 0);
      if (!force && verifiedVer >= targetVersion) {
        return { skipped: true, version: verifiedVer };
      }
      const defaultSubject = await this.ensureDefaultSubject();
      const decks = await this.getAllDecks();
      const deckSubjMap = new Map();
  
      for (const d of decks) {
        if (!d.subjectId) {
          d.subjectId = defaultSubject.id;
          await this.saveDeck(d, { skipCardSync: true });
        }
        deckSubjMap.set(d.id, d.subjectId);
      }
  
      // 1. Recover orphaned cards if any
      await this.recoverOrphanedCards();
  
      // 2. Fix cards subjectId and clean citation artifacts ([cite: 1, 2], 【...】) safely
      const stripCitations = (text) => this._cleanCitationText(text);
      const allCards = await this.getAllCards();
  
      try {
        const hasCiteRegex = /\[\s*cite|【[^】]*】/i;
        const cardsToFix = [];
  
        for (const c of allCards) {
          if (!c || typeof c !== 'object') continue;
          let changed = false;
          const expectedSubj = deckSubjMap.get(c.deckId) || defaultSubject.id;
          if (c.subjectId !== expectedSubj) {
            c.subjectId = expectedSubj;
            changed = true;
          }
  
          if (typeof c.question === 'string' && hasCiteRegex.test(c.question)) {
            c.question = this._cleanCitationText(c.question);
            changed = true;
          }
          if (typeof c.explanation === 'string' && hasCiteRegex.test(c.explanation)) {
            c.explanation = this._cleanCitationText(c.explanation);
            changed = true;
          }
          if (typeof c.topic === 'string' && hasCiteRegex.test(c.topic)) {
            c.topic = this._cleanCitationText(c.topic);
            changed = true;
          }
          if (typeof c.correct_answer === 'string' && hasCiteRegex.test(c.correct_answer)) { c.correct_answer = this._cleanCitationText(c.correct_answer); changed = true; }
          if (Array.isArray(c.cloze_answers) && c.cloze_answers.some(a => typeof a === 'string' && hasCiteRegex.test(a))) {
            c.cloze_answers = c.cloze_answers.map(a => (typeof a === 'string' && hasCiteRegex.test(a) ? this._cleanCitationText(a) : a));
            changed = true;
          }
          if (c.type === 'cloze' && (!Array.isArray(c.cloze_answers) || c.cloze_answers.length === 0) && typeof c.question === 'string') {
            const extracted = Array.from(c.question.matchAll(/\{\{c\d+::([\s\S]*?)\}\}/gi), m => m[1].split('::')[0].trim()).filter(Boolean);
            if (extracted.length > 0) {
              c.cloze_answers = extracted;
              if (!c.correct_answer) c.correct_answer = extracted.length === 1 ? extracted[0] : extracted.join(' ; ');
              changed = true;
            }
          }
          if (Array.isArray(c.options)) {
            let optNeedsClean = false;
            for (let oi = 0; oi < c.options.length; oi++) {
              const opt = c.options[oi];
              if ((typeof opt === 'string' && hasCiteRegex.test(opt)) ||
                  (opt && typeof opt === 'object' && typeof opt.text === 'string' && hasCiteRegex.test(opt.text))) {
                optNeedsClean = true;
                break;
              }
            }
            if (optNeedsClean) {
              c.options = c.options.map(opt => {
                if (typeof opt === 'string' && hasCiteRegex.test(opt)) {
                  return this._cleanCitationText(opt);
                } else if (opt && typeof opt === 'object' && typeof opt.text === 'string' && hasCiteRegex.test(opt.text)) {
                  return { ...opt, text: this._cleanCitationText(opt.text) };
                }
                return opt;
              });
              changed = true;
            }
          }
  
          // Tự động khôi phục các đáp án bị cắt hỏng trong IndexedDB ("R. – s", "X. s", "> BC"...)
          if (this.healCorruptedCardOptions(c)) {
            changed = true;
          }
  
          // Chuẩn hóa source cho các thẻ cũ chưa có source (hoặc id bắt đầu bằng 'lms_')
          if (typeof c.id === 'string' && c.id.startsWith('lms_')) {
            if (c.source !== 'lms') {
              c.source = 'lms';
              changed = true;
            }
          } else if (!c.source) {
            const isSystemSample = typeof c.id === 'string' && (c.id.startsWith('card_active_constraint_') || c.id.startsWith('card_ridge_regression_'));
            if (!isSystemSample && ((Array.isArray(c.rawOptions) && c.rawOptions.length > 0) || c.correctOptionId)) {
              c.source = 'ai';
            } else {
              c.source = 'manual';
            }
            changed = true;
          }
  
          if (changed) {
            cardsToFix.push(c);
          }
        }
  
        if (cardsToFix.length > 0) {
          await this.saveCardsBatch(cardsToFix, { forceNew: false });
        }
      } catch (citeCleanErr) {
        if (this._isQuotaExceededError(citeCleanErr)) throw citeCleanErr;
        console.warn('[DB] Bỏ qua bước làm sạch citation tự động:', citeCleanErr);
        throw citeCleanErr;
      }
  
      // 3. If decks exist but total cards is 0 (or default deck is empty), auto heal
      if (decks.length > 0 && allCards.length === 0) {
        console.warn('[DB] Phát hiện dữ liệu bị rỗng ruột (0 câu hỏi). Bắt đầu kích hoạt cơ chế tự phục hồi...');
        try {
          const sampleData = await this._loadSampleData();
          if (sampleData) {
            const parsed = AIParser._normalizeJsonData(sampleData);
            const defaultDeck = decks[0];
            const restoredCards = parsed.cards.map(c => ({
              ...c,
              id: this.generateUniqueCardId(),
              deckId: defaultDeck.id,
              subjectId: defaultDeck.subjectId || defaultSubject.id,
              srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' },
              stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
            }));
            await this.saveCardsBatch(restoredCards, { forceNew: true });
          }
        } catch (err) {
          console.error('[DB] Lỗi khi tự phục hồi dữ liệu rỗng:', err);
          throw err;
        }
      }
  
      // 3. Ensure sample question "Khái niệm ràng buộc tích cực" is available in the primary deck
      const hasActiveConstraintCard = allCards.some(c => 
        (c.topic && c.topic.includes('ràng buộc tích cực')) || 
        (c.question && c.question.includes('ràng buộc tích cực'))
      );
      if (!hasActiveConstraintCard && decks.length > 0) {
        const targetDeck = decks[0];
        const newCard = {
          id: 'card_active_constraint_' + Date.now(),
          deckId: targetDeck.id,
          subjectId: targetDeck.subjectId || defaultSubject.id,
          topic: 'Khái niệm ràng buộc tích cực',
          difficulty: 'medium',
          question: 'Trong bài toán tối ưu hóa có điều kiện $\\min f(x)$ với các ràng buộc bất đẳng thức $g_i(x) \\le 0$ ($i = 1, \\dots, m$), một ràng buộc $g_i(x) \\le 0$ được gọi là **ràng buộc tích cực (active constraint)** tại điểm khả thi $x^*$ khi nào?',
          options: [
            { id: 'a', text: '$g_i(x^*) = 0$' },
            { id: 'b', text: '$g_i(x^*) < 0$' },
            { id: 'c', text: '$g_i(x^*) > 0$' },
            { id: 'd', text: '$\\nabla g_i(x^*) = 0$' }
          ],
          correct_option_id: 'a',
          answerIndex: 0,
          explanation: 'Theo định nghĩa trong lý thuyết tối ưu hóa toán học, ràng buộc bất đẳng thức $g_i(x) \\le 0$ được coi là tích cực (active constraint / binding) tại $x^*$ nếu dấu đẳng thức xảy ra, tức là $g_i(x^*) = 0$.',
          type: 'multiple_choice',
          source: 'manual',
          srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' },
          stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null },
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        await this.saveCard(newCard);
      }
  
      // 4. Ensure sample question "Hồi quy Ridge" is available in the primary deck
      const hasRidgeCard = allCards.some(c => 
        (c.topic && c.topic.includes('Hồi quy Ridge')) || 
        (c.question && c.question.includes('hồi quy Ridge'))
      );
      if (!hasRidgeCard && decks.length > 0) {
        const targetDeck = decks[0];
        const ridgeCard = {
          id: 'card_ridge_regression_' + Date.now(),
          deckId: targetDeck.id,
          subjectId: targetDeck.subjectId || defaultSubject.id,
          topic: 'Hồi quy Ridge',
          difficulty: 'hard',
          question: 'Trong bài toán hồi quy Ridge (L2 regularization) với ma trận đặc trưng $X \\in \\mathbb{R}^{n \\times d}$ và vector nhãn $y$, nghiệm giải tích (closed-form solution) $w^*$ tìm được bằng cách giải phương trình đạo hàm bằng 0 có dạng nào sau đây?',
          options: [
            { id: 'a', text: '$w^* = (X^T X + \\lambda I)^{-1} X^T y$' },
            { id: 'b', text: '$w^* = (X^T X - \\lambda I)^{-1} X^T y$' },
            { id: 'c', text: '$w^* = (X^T X)^{-1} X^T y$' },
            { id: 'd', text: '$w^* = (X X^T + \\lambda I)^{-1} X y$' }
          ],
          correct_option_id: 'a',
          answerIndex: 0,
          explanation: 'Hàm mất mát hồi quy Ridge là $L(w) = \\|Xw - y\\|_2^2 + \\lambda \\|w\\|_2^2$. Đạo hàm theo $w$ cho $2X^T(Xw - y) + 2\\lambda w = 0 \\iff (X^T X + \\lambda I)w = X^T y \\iff w^* = (X^T X + \\lambda I)^{-1} X^T y$.',
          type: 'multiple_choice',
          source: 'manual',
          srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' },
          stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null },
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        await this.saveCard(ridgeCard);
      }
  
      await this.setMeta('integrityCheckVersion', targetVersion);
    },
  
    async exportSelective(options = {}) {
      const scope = (options && (options.scope === 'subject' || options.scope === 'deck')) ? options.scope : 'all';
      const subjects = await this.getAllSubjects();
      const decks = await this.getAllDecks();
      const cards = await this.getAllCards();
  
      let targetSubjects = subjects;
      let targetDecks = decks;
      let targetCards = cards;
      let extraMeta = { exportScope: scope };
  
      if (scope === 'subject') {
        const subjectId = options.subjectId || '';
        const targetSubj = subjects.find((s) => s && s.id === subjectId);
        if (!targetSubj) {
          throw new Error('Không tìm thấy môn học cần xuất dữ liệu.');
        }
        targetSubjects = [targetSubj];
        targetDecks = decks.filter((d) => (d.subjectId || 'subj_unassigned') === subjectId);
        const deckIdSet = new Set(targetDecks.map((d) => d.id));
        targetCards = cards.filter((c) => (c.subjectId || 'subj_unassigned') === subjectId || deckIdSet.has(c.deckId));
        extraMeta = { exportScope: 'subject', exportSubjectId: targetSubj.id, exportSubjectName: targetSubj.name };
      } else if (scope === 'deck') {
        const deckId = options.deckId || '';
        const targetDeck = decks.find((d) => d && d.id === deckId);
        if (!targetDeck) throw new Error('Không tìm thấy bộ thẻ cần xuất dữ liệu.');
        const parentSubjectId = targetDeck.subjectId || 'subj_unassigned';
        const parentSubj = subjects.find((s) => s && s.id === parentSubjectId)
          || subjects.find((s) => s && s.id === 'subj_unassigned')
          || { id: parentSubjectId, name: 'Chưa phân loại', color: '#8b5cf6', icon: '📁', order: 9999, createdAt: Date.now() };
        targetSubjects = [parentSubj];
        targetDecks = [targetDeck];
        targetCards = cards.filter((c) => c.deckId === deckId);
        extraMeta = { exportScope: 'deck', exportDeckId: targetDeck.id, exportDeckName: targetDeck.name, exportSubjectId: parentSubj.id };
      }
  
      const hasMedia = this._hasMediaStore();
      const resolvedDataUrlCache = new Map();
  
      const resolveRefToDataUrl = async (val) => {
        const mediaId = globalThis.TinhMinhSecurity.extractMediaId(val);
        if (!mediaId) return val;
        if (resolvedDataUrlCache.has(mediaId)) {
          return resolvedDataUrlCache.get(mediaId);
        }
        const blob = await this.getMediaBlob(mediaId);
        if (!blob) {
          resolvedDataUrlCache.set(mediaId, val);
          return val;
        }
        const dataUrl = await this._blobToDataUrl(blob, blob.type || 'image/webp');
        const out = dataUrl || val;
        resolvedDataUrlCache.set(mediaId, out);
        return out;
      };
  
      const normalizedCards = [];
      for (let i = 0; i < targetCards.length; i++) {
        const clone = this._cloneCardForMutation(targetCards[i]);
        if (hasMedia) {
          const neededIds = this._collectCardMediaIds(clone);
          for (const mediaId of neededIds) {
            if (!resolvedDataUrlCache.has(mediaId)) {
              await resolveRefToDataUrl(`media:${mediaId}`);
            }
          }
          this._transformCardImageSlots(clone, (val) => {
            const mediaId = globalThis.TinhMinhSecurity.extractMediaId(val);
            return mediaId ? (resolvedDataUrlCache.get(mediaId) || val) : undefined;
          });
        }
        const imgs = globalThis.TinhMinhSecurity.getCardImages(clone, { allowBlob: false });
        normalizedCards.push({ ...clone, images: imgs, image: imgs[0] || '' });
      }
  
      const payload = {
        version: '2.0',
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        appName: 'TinhMinhLaKey',
        ...extraMeta,
        subjects: targetSubjects,
        decks: targetDecks,
        cards: normalizedCards
      };
  
      if (scope === 'all') {
        payload.streak = await this.getMeta('streak', { count: 0, lastDate: null, history: [] });
        payload.study_history = typeof this.getStudyHistory === 'function' ? await this.getStudyHistory(100) : await this.getMeta('study_history', []);
        payload.exam_history = await this.getMeta('exam_history', []);
        payload.settings = {
          theme: await this.getMeta('theme', 'dark'),
          soundEnabled: await this.getMeta('soundEnabled', true),
          dailyGoal: await this.getMeta('dailyGoal', 20)
        };
        try {
          if (typeof localStorage !== 'undefined' && localStorage) {
            localStorage.setItem('tinhminh_last_backup_ts', String(Date.now()));
          }
        } catch (_) {}
      }
  
      return payload;
    },
  
    async exportAll() {
      return this.exportSelective({ scope: 'all' });
    },
  
    async importAll(data, mode = 'merge', options = {}) {
      if (!data || !Array.isArray(data.decks) || !Array.isArray(data.cards)) {
        throw new Error('File JSON không đúng cấu trúc backup của TinhMinhLaKey.');
      }
  
      await this.init();
  
      const now = Date.now();
      const subjectIdMap = new Map();
      const deckIdMap = new Map();
      const resolvedDeckSubjectMap = new Map();
      const usedSubjIds = new Set(['subj_unassigned']);
      const usedDeckIds = new Set();
      const usedCardIds = new Set();
  
      const remapEntityId = (map, usedSet, prefix, rawId, fallbackSeed) => {
        if (globalThis.TinhMinhSecurity.isValidEntityId(rawId)) {
          usedSet.add(rawId);
          return rawId;
        }
        const hasRawKey = rawId !== null && rawId !== undefined && String(rawId) !== '';
        if (hasRawKey) {
          const key = String(rawId);
          if (map.has(key)) return map.get(key);
          const safe = globalThis.TinhMinhSecurity.deterministicSafeEntityId(prefix, key, usedSet);
          map.set(key, safe);
          return safe;
        }
        return globalThis.TinhMinhSecurity.deterministicSafeEntityId(prefix, fallbackSeed, usedSet);
      };
  
      // Prepare subjects (validating & deterministically remapping unsafe IDs)
      const rawSubjects = Array.isArray(data.subjects) ? data.subjects : [];
      const subjectsToWrite = [];
      const validSubjectIds = new Set();
  
      if (mode !== 'replace') {
        const existingSubjects = await this.getAllSubjects();
        for (const s of existingSubjects) {
          if (s && s.id) validSubjectIds.add(s.id);
        }
      }
  
      for (let i = 0; i < rawSubjects.length; i++) {
        const rawSubj = rawSubjects[i];
        if (!rawSubj || typeof rawSubj !== 'object') continue;
        const safeSubjId = remapEntityId(subjectIdMap, usedSubjIds, 'subj', rawSubj.id, `subj_idx_${i}`);
        const subjRecord = { ...rawSubj, id: safeSubjId, createdAt: rawSubj.createdAt || now, order: rawSubj.order !== undefined ? rawSubj.order : 100, color: rawSubj.color || '#8b5cf6', icon: rawSubj.icon || '📚', updatedAt: now };
        subjectsToWrite.push(subjRecord);
        validSubjectIds.add(safeSubjId);
      }
  
      // Prepare decks (validating deck.id and rewriting deck.subjectId foreign keys)
      const decksToImport = [];
      let needsDefaultSubject = subjectsToWrite.length === 0 && mode === 'replace';
      if (subjectsToWrite.length === 0 && mode !== 'replace' && validSubjectIds.size === 0) {
        needsDefaultSubject = true;
      }
  
      for (let i = 0; i < data.decks.length; i++) {
        const rawDeck = data.decks[i];
        if (!rawDeck || typeof rawDeck !== 'object') continue;
        const safeDeckId = remapEntityId(deckIdMap, usedDeckIds, 'deck', rawDeck.id, `deck_idx_${i}`);
        let safeSubjectId = 'subj_unassigned';
        if (rawDeck.subjectId !== null && rawDeck.subjectId !== undefined && String(rawDeck.subjectId) !== '') {
          const rawSubjKey = String(rawDeck.subjectId);
          if (subjectIdMap.has(rawSubjKey)) {
            safeSubjectId = subjectIdMap.get(rawSubjKey);
          } else if (globalThis.TinhMinhSecurity.isValidEntityId(rawDeck.subjectId) && validSubjectIds.has(rawDeck.subjectId)) {
            safeSubjectId = rawDeck.subjectId;
          } else {
            needsDefaultSubject = true;
          }
        } else {
          needsDefaultSubject = true;
        }
        resolvedDeckSubjectMap.set(safeDeckId, safeSubjectId);
        const deckCopy = { ...rawDeck, id: safeDeckId, subjectId: safeSubjectId, createdAt: rawDeck.createdAt || now, updatedAt: now };
        decksToImport.push(deckCopy);
      }
  
      // Prepare cards (validating card.id, rewriting deckId/subjectId foreign keys, and sanitizing image URLs)
      const cardsToImport = [];
      for (let i = 0; i < data.cards.length; i++) {
        const rawCard = data.cards[i];
        if (!rawCard || typeof rawCard !== 'object') continue;
        let safeCardId;
        if (globalThis.TinhMinhSecurity.isValidEntityId(rawCard.id) && !usedCardIds.has(rawCard.id)) {
          usedCardIds.add(rawCard.id);
          safeCardId = rawCard.id;
        } else {
          const seed = (rawCard.id !== null && rawCard.id !== undefined && String(rawCard.id) !== '')
            ? String(rawCard.id)
            : `card_idx_${i}`;
          safeCardId = globalThis.TinhMinhSecurity.deterministicSafeEntityId('card', seed, usedCardIds);
        }
  
        let safeDeckId = '';
        if (rawCard.deckId !== null && rawCard.deckId !== undefined && String(rawCard.deckId) !== '') {
          const rawDeckKey = String(rawCard.deckId);
          if (deckIdMap.has(rawDeckKey)) {
            safeDeckId = deckIdMap.get(rawDeckKey);
          } else if (globalThis.TinhMinhSecurity.isValidEntityId(rawCard.deckId)) {
            safeDeckId = rawCard.deckId;
          } else {
            safeDeckId = remapEntityId(deckIdMap, usedDeckIds, 'deck', rawDeckKey, `card_deck_${i}`);
          }
        }
  
        let safeSubjectId = '';
        if (rawCard.subjectId !== null && rawCard.subjectId !== undefined && String(rawCard.subjectId) !== '') {
          const rawSubjKey = String(rawCard.subjectId);
          if (subjectIdMap.has(rawSubjKey)) {
            safeSubjectId = subjectIdMap.get(rawSubjKey);
          } else if (globalThis.TinhMinhSecurity.isValidEntityId(rawCard.subjectId) && validSubjectIds.has(rawCard.subjectId)) {
            safeSubjectId = rawCard.subjectId;
          }
        }
        if (!safeSubjectId) {
          safeSubjectId = (safeDeckId && resolvedDeckSubjectMap.get(safeDeckId)) || 'subj_unassigned';
          if (safeSubjectId === 'subj_unassigned') needsDefaultSubject = true;
        }
  
        const cardCopy = { ...rawCard, id: safeCardId, deckId: safeDeckId, subjectId: safeSubjectId, createdAt: rawCard.createdAt || now, updatedAt: now };
        if (!cardCopy.srs) cardCopy.srs = { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: now, state: 'new' };
        if (!cardCopy.stats) cardCopy.stats = { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null };
        if (Array.isArray(rawCard.rawOptions)) cardCopy.rawOptions = rawCard.rawOptions.map(o => (o && typeof o === 'object' ? { ...o } : o));
        if (Array.isArray(rawCard.options)) cardCopy.options = rawCard.options.map(o => (o && typeof o === 'object' ? { ...o } : o));
        for (const k of ['correct_option_ids', 'correctOptionIds', 'cloze_answers']) {
          if (Array.isArray(rawCard[k])) cardCopy[k] = rawCard[k].slice();
        }
        this._syncCardImages(cardCopy);
        cardsToImport.push(cardCopy);
      }
  
      if (needsDefaultSubject && !validSubjectIds.has('subj_unassigned')) {
        subjectsToWrite.push({ id: 'subj_unassigned', name: 'Chưa phân loại', color: '#8b5cf6', icon: '📁', order: 9999, createdAt: now });
        validSubjectIds.add('subj_unassigned');
      }
  
      const mediaRecordsMap = new Map();
      if (this._hasMediaStore()) {
        if (Array.isArray(data.media)) {
          for (const item of data.media) {
            if (!item || typeof item !== 'object') continue;
            const mid = this._normalizeMediaId(item.id);
            if (!mid) continue;
            let blob = item.blob;
            if (!blob && typeof item.dataUrl === 'string') {
              blob = this._dataUrlToBlob(item.dataUrl);
            }
            if (blob && typeof blob === 'object' && typeof blob.size === 'number') {
              mediaRecordsMap.set(mid, {
                id: mid,
                blob,
                mimeType: item.mimeType || blob.type || 'image/webp',
                size: item.size || blob.size || 0,
                createdAt: item.createdAt || now
              });
            }
          }
        }
  
        const dedupMap = new Map();
        const { mutatedCards } = this._extractInlineMediaFromCards(cardsToImport, mediaRecordsMap, dedupMap);
        if (mutatedCards.length > 0) {
          const byId = new Map(mutatedCards.map(c => [c.id, c]));
          for (let i = 0; i < cardsToImport.length; i++) {
            const updated = byId.get(cardsToImport[i].id);
            if (updated) {
              cardsToImport[i] = updated;
            }
          }
        }
  
        // Preserve any existing media records referenced by imported cards before replace clears the store
        const neededIds = new Set();
        for (let i = 0; i < cardsToImport.length; i++) {
          this._collectCardMediaIds(cardsToImport[i], neededIds);
        }
        if (mode === 'replace' && options?.preserveSnapshotMedia) {
          try {
            const retainedSnaps = await this.getMeta('db_snapshots', []);
            if (Array.isArray(retainedSnaps)) {
              for (let i = 0; i < retainedSnaps.length; i++) {
                this._collectSnapshotMediaIds(retainedSnaps[i], neededIds);
              }
            }
          } catch (_) {}
        }
        for (const neededId of neededIds) {
          if (!mediaRecordsMap.has(neededId)) {
            const existingRec = await this.getMediaRecord(neededId);
            if (existingRec) mediaRecordsMap.set(neededId, existingRec);
          }
        }
        if (mode === 'replace') {
          for (const existingKey of Array.from(mediaRecordsMap.keys())) {
            if (!neededIds.has(existingKey)) {
              mediaRecordsMap.delete(existingKey);
            }
          }
        }
      }
  
      const nextStudyHistory = Array.isArray(data.study_history) && typeof this._prepareImportedHistory === 'function'
        ? this._prepareImportedHistory(data.study_history, mode === 'replace' ? [] : await this.getStudyHistory(100), deckIdMap, subjectIdMap, 'study')
        : null;
      const nextExamHistory = Array.isArray(data.exam_history) && typeof this._prepareImportedHistory === 'function'
        ? this._prepareImportedHistory(data.exam_history, mode === 'replace' ? [] : await this.getMeta('exam_history', []), deckIdMap, subjectIdMap, 'exam')
        : null;

      if (mode === 'replace') {
        if (this._logStatsQueue) await this._logStatsQueue;
        const hasStore = (name) => !this.db?.objectStoreNames || typeof this.db.objectStoreNames.contains !== 'function' || this.db.objectStoreNames.contains(name);
        const stores = ['decks', 'cards'];
        if (hasStore('logs')) stores.push('logs');
        if (hasStore('subjects')) stores.push('subjects');
        if (hasStore('media')) stores.push('media');
        const hasMetaStore = hasStore('meta');
        if (hasMetaStore) stores.push('meta');
  
        const tx = this._tx(stores, 'readwrite');
        await new Promise((resolve, reject) => {
          let settled = false;
          const fail = (err) => {
            if (settled) return;
            settled = true;
            reject(err || tx.error || new Error('IndexedDB replace import transaction failed'));
          };
  
          tx.oncomplete = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          tx.onerror = (e) => fail(tx.error || e?.target?.error);
          tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('IndexedDB replace import transaction aborted'));
  
          try {
            const deckStore = tx.objectStore('decks');
            const cardStore = tx.objectStore('cards');
            deckStore.clear();
            cardStore.clear();
            if (stores.includes('logs')) {
              tx.objectStore('logs').clear();
            }
            if (stores.includes('media')) {
              const mediaStore = tx.objectStore('media');
              mediaStore.clear();
              for (const rec of mediaRecordsMap.values()) {
                const req = mediaStore.put(rec);
                if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
              }
            }
            if (stores.includes('subjects')) {
              const subjStore = tx.objectStore('subjects');
              subjStore.clear();
              for (const subj of subjectsToWrite) {
                const req = subjStore.put(subj);
                if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
              }
            }
            for (const deck of decksToImport) {
              const req = deckStore.put(deck);
              if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
            }
            for (const card of cardsToImport) {
              const req = cardStore.put(card);
              if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
            }
            if (hasMetaStore) {
              const metaStore = tx.objectStore('meta');
              metaStore.put({ key: 'lifetime_log_stats', value: null });
              if (data.streak) metaStore.put({ key: 'streak', value: data.streak });
              if (nextStudyHistory) metaStore.put({ key: 'study_history', value: nextStudyHistory });
              if (nextExamHistory) metaStore.put({ key: 'exam_history', value: nextExamHistory });
              if (data.settings) {
                if (data.settings.theme) metaStore.put({ key: 'theme', value: data.settings.theme });
                if (data.settings.soundEnabled !== undefined) metaStore.put({ key: 'soundEnabled', value: data.settings.soundEnabled });
                if (data.settings.dailyGoal) metaStore.put({ key: 'dailyGoal', value: data.settings.dailyGoal });
              }
            }
          } catch (syncErr) {
            try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
            fail(syncErr);
          }
        });
  
        this._notifyMediaRevoke({ clearAll: true });
        this.invalidateSubjectCache();
      } else {
        if (this._hasMediaStore() && mediaRecordsMap.size > 0) {
          const mediaTx = this._tx('media', 'readwrite');
          await new Promise((resolve, reject) => {
            let settled = false;
            const fail = (err) => {
              if (settled) return;
              settled = true;
              reject(err || mediaTx.error || new Error('Media merge write failed'));
            };
            if ('oncomplete' in mediaTx) {
              mediaTx.oncomplete = () => { if (!settled) { settled = true; resolve(); } };
              mediaTx.onerror = (e) => fail(mediaTx.error || e?.target?.error);
              mediaTx.onabort = (e) => fail(mediaTx.error || e?.target?.error);
            }
            try {
              const mediaStore = mediaTx.objectStore('media');
              for (const rec of mediaRecordsMap.values()) {
                mediaStore.put(rec);
              }
              if (!('oncomplete' in mediaTx)) resolve();
            } catch (err) {
              try { if (typeof mediaTx.abort === 'function') mediaTx.abort(); } catch (_) {}
              fail(err);
            }
          });
        }
        for (const subj of subjectsToWrite) await this.saveSubject(subj);
        for (const deck of decksToImport) await this.saveDeck(deck, { skipCardSync: true });
        await this.saveCardsBatch(cardsToImport);
        if (data.streak) await this.setMeta('streak', data.streak);
        if (nextStudyHistory) await this.setMeta('study_history', nextStudyHistory);
        if (nextExamHistory) await this.setMeta('exam_history', nextExamHistory);
        if (data.settings) {
          if (data.settings.theme) await this.setMeta('theme', data.settings.theme);
          if (data.settings.soundEnabled !== undefined) await this.setMeta('soundEnabled', data.settings.soundEnabled);
          if (data.settings.dailyGoal) await this.setMeta('dailyGoal', data.settings.dailyGoal);
        }
        if (typeof this._invalidateLifetimeLogStats === 'function') await this._invalidateLifetimeLogStats();
      }
  
      await this.ensureDataIntegrity({ force: true });
      this.invalidateSubjectCache();
  
      return {
        subjectsCount: (data.subjects || []).length,
        decksCount: data.decks.length,
        cardsCount: data.cards.length
      };
    }
  };

  const registry = root.__TinhMinhDbMixins || (root.__TinhMinhDbMixins = {});
  registry.backup = methods;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = methods;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this)));
