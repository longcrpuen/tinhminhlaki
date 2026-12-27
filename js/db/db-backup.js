/**
 * Database Backup, Snapshots, Integrity & Import/Export Mixin
 */
(function (root) {
  'use strict';

  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isId = value => (typeof value === 'string' && value.trim().length > 0) || Number.isFinite(value);
  const isOptionalId = value => value == null || value === '' || isId(value);
  const backupHistoryDefaults = { streak: { count: 0, lastDate: null, history: [] }, study_history: [], exam_history: [] };
  const backupSettingDefaults = { theme: 'dark', soundEnabled: true, dailyGoal: 20 };

  function normalizeLibraryOrder(record) {
    if (!Number.isFinite(record.sortOrder)) delete record.sortOrder;
    return record;
  }

  async function commitBackupWrite(tx, write) {
    const committed = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('Giao dịch sao lưu đã bị hủy.'));
    });
    const pending = write().catch(err => {
      try { tx.abort(); } catch (_) {}
      throw err;
    });
    const [result] = await Promise.all([pending, committed]);
    return result;
  }

  const ORDER_STEP = 1000;
  const deckSubjectId = deck => deck.subjectId || 'subj_unassigned';
  const compareLegacySubjects = (a, b) => (a.order ?? 9999) - (b.order ?? 9999) || (a.createdAt || 0) - (b.createdAt || 0);

  function sortItemsByOrder(items, fallbackCompare = () => 0) {
    return items.slice().sort((a, b) => {
      const aOrdered = Number.isFinite(a.sortOrder);
      const bOrdered = Number.isFinite(b.sortOrder);
      if (aOrdered !== bOrdered) return aOrdered ? -1 : 1;
      return (aOrdered ? a.sortOrder - b.sortOrder : 0) || fallbackCompare(a, b);
    });
  }

  function sortDecksBySubjectOrder(decks) {
    if (!decks.some(deck => Number.isFinite(deck.sortOrder))) return decks;
    const groups = new Map();
    for (const deck of decks) {
      const subjectId = deckSubjectId(deck);
      if (!groups.has(subjectId)) groups.set(subjectId, []);
      groups.get(subjectId).push(deck);
    }
    // Keep each subject's positions in the unfiltered list. Its ranks are local to that subject.
    for (const [subjectId, group] of groups) {
      groups.set(subjectId, sortItemsByOrder(group).reverse());
    }
    return decks.map(deck => groups.get(deckSubjectId(deck)).pop());
  }

  async function putOrderedEntity(database, store, storeName, row) {
    const previous = await database._promisify(store.get(row.id));
    const isDeck = storeName === 'decks';
    if (previous && (!isDeck || deckSubjectId(previous) === deckSubjectId(row))) {
      // An edit may have opened before a reorder in another tab.
      if (Number.isFinite(previous.sortOrder)) row.sortOrder = previous.sortOrder;
      else delete row.sortOrder;
    } else if (previous || !Number.isFinite(row.sortOrder)) {
      let peers = await database._promisify(store.getAll());
      if (isDeck) peers = peers.filter(deck => deckSubjectId(deck) === deckSubjectId(row));
      peers = sortItemsByOrder(peers, isDeck ? undefined : compareLegacySubjects);
      const lastOrder = peers.at(-1)?.sortOrder;
      const nextOrder = lastOrder + ORDER_STEP;
      if (!Number.isFinite(nextOrder) || nextOrder <= lastOrder) {
        // Materialize legacy slots before assigning the new item the last rank.
        peers.forEach((peer, index) => {
          const sortOrder = index * ORDER_STEP;
          if (peer.sortOrder !== sortOrder) store.put({ ...peer, sortOrder });
        });
        row.sortOrder = peers.length * ORDER_STEP;
      } else {
        row.sortOrder = nextOrder;
      }
    }
    store.put(row);
  }

  function saveOrderedEntity(database, storeName, row) {
    const tx = database._tx(storeName, 'readwrite');
    return commitBackupWrite(tx, () => putOrderedEntity(database, tx.objectStore(storeName), storeName, row));
  }

  async function writeLibraryOrder(database, storeName, orderedIds, subjectId) {
    if (!Array.isArray(orderedIds) || orderedIds.length < 2 || new Set(orderedIds).size !== orderedIds.length) {
      throw new Error('Thứ tự sắp xếp không hợp lệ.');
    }
    const tx = database._tx(storeName, 'readwrite');
    return commitBackupWrite(tx, async () => {
      const store = tx.objectStore(storeName);
      const all = await database._promisify(store.getAll());
      const isDeck = storeName === 'decks';
      const scope = sortItemsByOrder(isDeck ? all.filter(deck => deckSubjectId(deck) === subjectId) : all,
        isDeck ? undefined : compareLegacySubjects);
      const byId = new Map(scope.map(row => [row.id, row]));
      if (orderedIds.some(id => !byId.has(id))) throw new Error('Danh sách sắp xếp đã thay đổi.');

      // A collapsed/empty group or a lazy batch can leave some items out of the DOM.
      const requested = new Set(orderedIds);
      const updated = new Map();
      let requestedIndex = 0;
      scope.forEach((row, index) => {
        const item = requested.has(row.id) ? byId.get(orderedIds[requestedIndex++]) : row;
        const sortOrder = index * ORDER_STEP;
        if (item.sortOrder === sortOrder) return;
        const next = { ...item, sortOrder };
        updated.set(item.id, next);
        store.put(next);
      });
      return all.map(row => updated.get(row.id) || row);
    });
  }

  const methods = {
    sortItemsByOrder,
    sortDecksBySubjectOrder,
    sortSubjectsByOrder: items => sortItemsByOrder(items, compareLegacySubjects),

    _saveOrderedEntity(storeName, row) {
      return saveOrderedEntity(this, storeName, row);
    },
    _putOrderedEntity(store, storeName, row) {
      return putOrderedEntity(this, store, storeName, row);
    },
    _writeLibraryOrder(storeName, orderedIds, subjectId) {
      return writeLibraryOrder(this, storeName, orderedIds, subjectId);
    },

    async commitImportBatch({ subject = null, deck = null, cards = [], forceNew = true, keepInlineDataUrl = false } = {}) {
      const saved = await this.saveCardsBatch(cards, { subject, deck, forceNew, keepInlineDataUrl });
      return { subject, deck, cards: saved };
    },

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
    async createSnapshot(label = 'auto', { includeHistory = false } = {}) {
      try {
        await this.init();
        const stores = ['subjects', 'decks', 'cards', 'meta'];
        const hasMedia = this._hasMediaStore();
        if (includeHistory) {
          stores.push('logs');
          if (hasMedia) stores.push('media');
        }
        const tx = this._tx(stores, 'readwrite');
        const { snapshot, evicted } = await commitBackupWrite(tx, async () => {
          const subjects = await this._promisify(tx.objectStore('subjects').getAll());
          const decks = await this._promisify(tx.objectStore('decks').getAll());
          const cards = await this._promisify(tx.objectStore('cards').getAll());
          const meta = tx.objectStore('meta');
          const previous = (await this._promisify(meta.get('db_snapshots')))?.value;
          const snapshots = Array.isArray(previous) ? previous : [];
          const neededIds = new Set();
          for (const card of cards) this._collectCardMediaIds(card, neededIds);
          const snapshot = {
            id: `snap_${Date.now()}_${Math.random().toString(36).slice(2)}`,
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
          if (includeHistory) {
            snapshot.review_logs = await this._promisify(tx.objectStore('logs').getAll());
            snapshot.settings = {};
            for (const [target, defaults] of [[snapshot, backupHistoryDefaults], [snapshot.settings, backupSettingDefaults]]) {
              for (const [key, value] of Object.entries(defaults)) {
                target[key] = (await this._promisify(meta.get(key)))?.value ?? value;
              }
            }
            this.validateBackup(snapshot, 'replace');
            if (hasMedia) {
              const media = tx.objectStore('media');
              for (const id of neededIds) {
                const record = await this._promisify(media.get(id));
                if (!(record?.blob instanceof Blob)) throw new Error(`Không tìm thấy ảnh gốc ${id}.`);
              }
            }
          }
          meta.put({ key: 'db_snapshots', value: [snapshot, ...snapshots].slice(0, 2) });
          return { snapshot, evicted: snapshots.length >= 2 };
        });
        if (evicted && hasMedia) {
          try {
            await this.gcOrphanedMedia();
          } catch (_) {}
        }
        return snapshot;
      } catch (e) {
        if (this._isQuotaExceededError(e)) throw e;
        console.warn('Could not create DB snapshot:', e);
        return null;
      }
    },
  
    async getSnapshots() {
      return this.getMeta('db_snapshots', []);
    },
  
    async restoreSnapshot(indexOrId = 0) {
      await this.init();
      const snapshots = await this.getSnapshots();
      const snap = typeof indexOrId === 'string' ? snapshots?.find(s => s?.id === indexOrId) : snapshots?.[indexOrId];
      if (!snap) {
        throw new Error('Không tìm thấy bản sao lưu snapshot phù hợp.');
      }
      return this.importAll({
        ...snap,
        subjects: snap.subjects ?? await this.getAllSubjects()
      }, 'replace', { rollbackSnapshotId: snap.id });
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
      const resolveOptionIdIdx = (rawId) => {
        if (typeof globalThis !== 'undefined' && globalThis.TinhMinhOptionResolver?.resolveCanonicalOptionIndex) {
          return globalThis.TinhMinhOptionResolver.resolveCanonicalOptionIndex(card, rawId);
        }
        if (typeof rawId === 'number' && Number.isInteger(rawId) && rawId >= 0 && rawId < card.options.length) return rawId;
        const cid = String(rawId ?? '').trim().toLowerCase();
        if (!cid) return -1;
        if (Array.isArray(card.rawOptions)) {
          const rIdx = card.rawOptions.findIndex(
            (ro, i) => i < card.options.length && ro && typeof ro === 'object' && ro.id !== undefined && String(ro.id).trim().toLowerCase() === cid
          );
          if (rIdx !== -1) return rIdx;
        }
        if (/^[a-z]$/.test(cid)) {
          const lIdx = cid.charCodeAt(0) - 97;
          if (lIdx >= 0 && lIdx < card.options.length) return lIdx;
        }
        return -1;
      };
      let mutated = false;
  
      if (card.type === 'multi_select') {
        const sorted = (typeof globalThis !== 'undefined' && globalThis.TinhMinhOptionResolver?.resolveCanonicalCorrectIndices)
          ? globalThis.TinhMinhOptionResolver.resolveCanonicalCorrectIndices(card)
          : (() => {
              const rawIds = Array.isArray(card.correct_option_ids) ? card.correct_option_ids : (Array.isArray(card.correctOptionIds) ? card.correctOptionIds : []);
              const set = new Set(rawIds.map(resolveOptionIdIdx).filter(i => i !== -1 && i < card.options.length));
              if (set.size === 0 && Array.isArray(card.rawOptions)) {
                card.rawOptions.forEach((ro, i) => { if (ro?.isCorrect === true && i < card.options.length) set.add(i); });
              }
              return Array.from(set).sort((a, b) => a - b);
            })();
        const validSet = new Set(sorted);
        const expectedIds = sorted.map((i) => {
          const rawOptId = Array.isArray(card.rawOptions) && card.rawOptions[i] && typeof card.rawOptions[i] === 'object'
            ? String(card.rawOptions[i].id ?? '').trim()
            : '';
          return rawOptId ? rawOptId.toUpperCase() : (defaultLetters[i] || String.fromCharCode(65 + i));
        });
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
        const resolved = resolveOptionIdIdx(rawCid);
        if (resolved !== -1) {
          resolvedAnswerIdx = resolved;
        }
      }
      if (card.answerIndex !== resolvedAnswerIdx) {
        card.answerIndex = resolvedAnswerIdx;
        mutated = true;
      }
      const preservedRawId = Array.isArray(card.rawOptions) && card.rawOptions[resolvedAnswerIdx] && typeof card.rawOptions[resolvedAnswerIdx] === 'object'
        ? String(card.rawOptions[resolvedAnswerIdx].id ?? '').trim().toLowerCase()
        : '';
      const expectedCid = preservedRawId || lowerLetters[resolvedAnswerIdx] || String.fromCharCode(97 + resolvedAnswerIdx) || 'a';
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
  
      await this.setMeta('integrityCheckVersion', targetVersion);
    },
  
    async exportSelective(options = {}) {
      const scope = (options && (options.scope === 'subject' || options.scope === 'deck')) ? options.scope : 'all';
      await this.init();
      const hasMedia = this._hasMediaStore();
      const stores = ['subjects', 'decks', 'cards'];
      if (hasMedia) stores.push('media');
      if (scope === 'all') stores.push('logs', 'meta');
      const tx = this._tx(stores);
      const subjects = await this._promisify(tx.objectStore('subjects').getAll());
      const decks = await this._promisify(tx.objectStore('decks').getAll());
      const cards = await this._promisify(tx.objectStore('cards').getAll());
      subjects.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || (a.createdAt || 0) - (b.createdAt || 0));
  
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
        targetCards = cards.filter((c) => deckIdSet.has(c.deckId));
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
  
      const fullData = {};
      if (scope === 'all') {
        fullData.review_logs = await this._promisify(tx.objectStore('logs').getAll());
        const meta = tx.objectStore('meta');
        fullData.settings = {};
        for (const [target, defaults] of [[fullData, backupHistoryDefaults], [fullData.settings, backupSettingDefaults]]) {
          for (const [key, value] of Object.entries(defaults)) {
            target[key] = (await this._promisify(meta.get(key)))?.value ?? value;
          }
        }
        fullData.study_history = this._mergeStudyHistoryLists(fullData.study_history);
      }

      const resolvedDataUrlCache = new Map();
      if (hasMedia) {
        const media = tx.objectStore('media');
        const neededIds = new Set();
        for (const card of targetCards) this._collectCardMediaIds(card, neededIds);
        const blobs = new Map();
        for (const id of neededIds) {
          const record = await this._promisify(media.get(id));
          if (!record?.blob) throw new Error(`Không tìm thấy ảnh ${id} để sao lưu.`);
          blobs.set(id, record.blob);
        }
        // Blob conversion can outlive the readonly transaction, so read each Blob first.
        for (const [id, blob] of blobs) {
          const dataUrl = await this._blobToDataUrl(blob, blob.type || 'image/webp');
          if (!dataUrl) throw new Error(`Không thể đọc ảnh ${id} để sao lưu.`);
          resolvedDataUrlCache.set(id, dataUrl);
        }
      }
  
      const normalizedCards = [];
      for (let i = 0; i < targetCards.length; i++) {
        const clone = this._cloneCardForMutation(targetCards[i]);
        if (resolvedDataUrlCache.size > 0) {
          this._transformCardImageSlots(clone, val => resolvedDataUrlCache.get(globalThis.TinhMinhSecurity.extractMediaId(val)));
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
        ...fullData,
        subjects: targetSubjects,
        decks: targetDecks,
        cards: normalizedCards
      };
  
      if (scope === 'all') {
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

    validateBackup(data, mode = 'merge', { requireFullBackup = false } = {}) {
      if (!isRecord(data) || !Array.isArray(data.decks) || !Array.isArray(data.cards)) {
        throw new Error('File JSON không đúng cấu trúc backup của TinhMinhLaKey.');
      }
      if (requireFullBackup && data.exportScope !== undefined && data.exportScope !== 'all') {
        throw new Error('Chỉ có thể ghi đè thư viện bằng bản sao lưu toàn bộ. Hãy dùng Gộp thẻ cho bản xuất theo môn hoặc bộ thẻ.');
      }
      const validateRows = (key, isValid, uniqueIds = false) => {
        if (data[key] === undefined) return;
        if (!Array.isArray(data[key])) throw new Error(`Bản sao lưu không hợp lệ: ${key}.`);
        const ids = new Set();
        for (const [index, row] of data[key].entries()) {
          const id = row?.id == null ? null : String(row.id);
          if (!isRecord(row) || !isValid(row) || (uniqueIds && id !== null && ids.has(id))) {
            throw new Error(`Bản sao lưu không hợp lệ: ${key}[${index}].`);
          }
          if (uniqueIds && id !== null) ids.add(id);
        }
      };
      const validEntity = row => isId(row.id) && typeof row.name === 'string' && row.name.trim().length > 0;
      const validOptions = options => options === undefined || (Array.isArray(options) && options.every(option =>
        typeof option === 'string' || (isRecord(option) && typeof option.text === 'string')));
      validateRows('subjects', validEntity, true);
      validateRows('decks', row => validEntity(row) && isOptionalId(row.subjectId), true);
      validateRows('cards', row => isId(row.id) && isId(row.deckId) && isOptionalId(row.subjectId)
        && typeof row.question === 'string' && validOptions(row.options) && validOptions(row.rawOptions)
        && (row.srs == null || isRecord(row.srs)) && (row.stats == null || isRecord(row.stats)), true);
      validateRows('media', row => Boolean(this._normalizeMediaId(row.id))
        && (row.blob instanceof Blob || (typeof row.dataUrl === 'string' && /^data:image\/(?:webp|png|jpe?g|gif);base64,[A-Za-z0-9+/=_-]+$/i.test(row.dataUrl.trim()))), true);
      validateRows('review_logs', row => (row.id == null || isId(row.id)) && isOptionalId(row.deckId) && isId(row.cardId)
        && Number.isFinite(row.timestamp) && typeof row.isCorrect === 'boolean', true);
      validateRows('study_history', row => Number.isFinite(row.ts) && Number.isFinite(row.total) && row.total > 0);
      validateRows('exam_history', row => Number.isFinite(row.timestamp));
      if ((data.settings !== undefined && !isRecord(data.settings)) || (data.streak != null && !isRecord(data.streak))) {
        throw new Error('Bản sao lưu chứa thiết lập hoặc chuỗi ngày học không hợp lệ.');
      }
      if (mode === 'replace') {
        const deckIds = new Set(data.decks.map(deck => String(deck.id)));
        const subjectIds = new Set((data.subjects ?? []).map(subject => String(subject.id)));
        if (data.cards.some(card => !deckIds.has(String(card.deckId)))) {
          throw new Error('Bản sao lưu chứa câu hỏi tham chiếu đến bộ thẻ không tồn tại.');
        }
        if (data.subjects && [...data.decks, ...data.cards].some(row => row.subjectId != null && row.subjectId !== ''
          && row.subjectId !== 'subj_unassigned' && !subjectIds.has(String(row.subjectId)))) {
          throw new Error('Bản sao lưu chứa bộ thẻ hoặc câu hỏi tham chiếu đến môn học không tồn tại.');
        }
      }
    },
  
    async importAll(data, mode = 'merge', { rollbackSnapshotId, requireFullBackup = false } = {}) {
      this.validateBackup(data, mode, { requireFullBackup });
      await this.init();

      const replace = mode === 'replace';
      const now = Date.now();
      const mapIds = (records, prefix) => {
        const security = globalThis.TinhMinhSecurity;
        const ids = records.map(row => String(row.id));
        const used = new Set(ids.filter(security.isValidEntityId));
        return new Map(ids.map(id => [
          id, security.isValidEntityId(id) ? id : security.deterministicSafeEntityId(prefix, id, used)
        ]));
      };
      const subjectIdMap = mapIds(data.subjects ?? [], 'subj');
      const deckIdMap = mapIds(data.decks, 'deck');
      const cardIdMap = mapIds(data.cards, 'card');
      const defaultSubject = { id: 'subj_unassigned', name: 'Chưa phân loại', color: '#8b5cf6', icon: '📁', order: 9999, createdAt: now };
      const subjects = new Map((data.subjects ?? []).map(row => {
        const id = subjectIdMap.get(String(row.id));
        return [id, normalizeLibraryOrder({
          ...row, id, createdAt: row.createdAt || now, updatedAt: now, order: row.order ?? 100,
          color: row.color || '#8b5cf6', icon: row.icon || '📚'
        })];
      }));
      const decks = new Map(data.decks.map(row => {
        const id = deckIdMap.get(String(row.id));
        const subjectId = subjectIdMap.get(String(row.subjectId)) || row.subjectId || defaultSubject.id;
        return [id, normalizeLibraryOrder({ ...row, id, subjectId, createdAt: row.createdAt || now, updatedAt: now })];
      }));
      let cards = data.cards.map(row => {
        const card = this._cloneCardForMutation({
          ...row,
          id: cardIdMap.get(String(row.id)),
          deckId: deckIdMap.get(String(row.deckId)) || row.deckId,
          createdAt: row.createdAt || now,
          updatedAt: now,
          srs: row.srs ?? { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: now, state: 'new' },
          stats: row.stats ?? { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
        });
        this._syncCardImages(card);
        return card;
      });
      const reviewLogs = (data.review_logs ?? []).map(row => {
        const log = { ...row, cardId: cardIdMap.get(String(row.cardId)) ?? row.cardId };
        if (row.id === null) delete log.id;
        const mappedDeckId = deckIdMap.get(String(row.deckId));
        if (mappedDeckId) log.deckId = mappedDeckId;
        return log;
      });

      const mediaRecords = new Map();
      const hasMedia = this._hasMediaStore();
      for (const item of data.media ?? []) {
        const id = this._normalizeMediaId(item.id);
        const blob = item.blob instanceof Blob ? item.blob : this._dataUrlToBlob(item.dataUrl);
        if (!blob || mediaRecords.has(id)) throw new Error('Bản sao lưu chứa ảnh không hợp lệ hoặc trùng ID.');
        mediaRecords.set(id, { id, blob, mimeType: blob.type || item.mimeType || 'image/webp', size: blob.size, createdAt: item.createdAt || now });
      }
      if (hasMedia) {
        const { mutatedCards } = this._extractInlineMediaFromCards(cards, mediaRecords);
        const mutatedById = new Map(mutatedCards.map(card => [card.id, card]));
        cards = cards.map(card => mutatedById.get(card.id) ?? card);
      }

      const resolveLibraryReferences = (oldSubjects, oldDecks) => {
        const validSubjects = new Set([...oldSubjects.map(row => row.id), ...subjects.keys()]);
        const ensureDefault = () => {
          if (!validSubjects.has(defaultSubject.id)) {
            subjects.set(defaultSubject.id, defaultSubject);
            validSubjects.add(defaultSubject.id);
          }
        };
        if (validSubjects.size === 0) ensureDefault();
        for (const deck of decks.values()) {
          if (validSubjects.has(deck.subjectId)) continue;
          if (deck.subjectId !== defaultSubject.id && data.subjects) {
            throw new Error('Bản sao lưu tham chiếu đến môn học không tồn tại.');
          }
          deck.subjectId = defaultSubject.id;
          ensureDefault();
        }
        const decksById = new Map([...oldDecks.map(deck => [deck.id, deck]), ...decks]);
        for (const card of cards) {
          const deck = decksById.get(card.deckId);
          if (!deck) throw new Error('Bản sao lưu chứa câu hỏi tham chiếu đến bộ thẻ không tồn tại.');
          card.subjectId = deck.subjectId || defaultSubject.id;
          if (card.subjectId === defaultSubject.id) ensureDefault();
        }
      };
      if (replace) resolveLibraryReferences([], []);

      const hasStore = name => this.db?.objectStoreNames?.contains?.(name) ?? true;
      const stores = ['decks', 'cards', 'subjects'];
      if (hasMedia) stores.push('media');
      if (replace && hasStore('logs')) stores.push('logs');
      if (hasStore('meta')) stores.push('meta');
      const tx = this._tx(stores, 'readwrite');
      const counts = await commitBackupWrite(tx, async () => {
        const deckStore = tx.objectStore('decks');
        const cardStore = tx.objectStore('cards');
        const subjectStore = tx.objectStore('subjects');
        const meta = stores.includes('meta') ? tx.objectStore('meta') : null;
        const media = hasMedia ? tx.objectStore('media') : null;
        if (!replace) {
          const oldSubjects = await this._promisify(subjectStore.getAll());
          const oldDecks = await this._promisify(deckStore.getAll());
          resolveLibraryReferences(oldSubjects, oldDecks);
          // Older backups carry no rank to replace a local manual order.
          for (const [previous, imported] of [[oldSubjects, subjects], [oldDecks, decks]]) {
            for (const row of previous) {
              const next = imported.get(row.id);
              if (next && !Number.isFinite(next.sortOrder) && Number.isFinite(row.sortOrder)
                && (next.subjectId || defaultSubject.id) === (row.subjectId || defaultSubject.id)) {
                next.sortOrder = row.sortOrder;
              }
            }
          }
          const oldCards = await this._promisify(cardStore.getAll());
          const oldCardsById = new Map(oldCards.map(card => [card.id, card]));
          const reservedCardIds = new Set([...oldCardsById.keys(), ...cards.map(card => card.id)]);
          for (const card of cards) {
            const previous = oldCardsById.get(card.id);
            if (this._isGenericCardId(card.id) || (previous && previous.deckId !== card.deckId)) {
              card.id = globalThis.TinhMinhSecurity.deterministicSafeEntityId('card', card.id, reservedCardIds);
            }
          }
        }

        const snapshotRow = replace && meta && (media || rollbackSnapshotId)
          ? await this._promisify(meta.get('db_snapshots'))
          : null;
        const snapshots = Array.isArray(snapshotRow?.value) ? snapshotRow.value : [];
        if (rollbackSnapshotId && !snapshots.some(snapshot => snapshot?.id === rollbackSnapshotId)) {
          throw new Error('Bản sao gần nhất đã thay đổi. Vui lòng chọn lại bản sao để tiếp tục.');
        }
        const retainedMediaIds = new Set();
        for (const snapshot of snapshots) this._collectSnapshotMediaIds(snapshot, retainedMediaIds);

        let existingMediaIds = [];
        if (media) {
          existingMediaIds = await this._promisify(media.getAllKeys());
          const existingIds = new Set(existingMediaIds);
          const reservedIds = new Set([...existingIds, ...mediaRecords.keys()]);
          const remappedMediaIds = new Map();
          for (const [id, row] of Array.from(mediaRecords)) {
            if (existingIds.has(id) && (!replace || retainedMediaIds.has(id))) {
              const newId = globalThis.TinhMinhSecurity.deterministicSafeEntityId('med', id, reservedIds);
              remappedMediaIds.set(id, newId);
              mediaRecords.set(newId, { ...row, id: newId });
              mediaRecords.delete(id);
            }
          }
          for (const card of cards) {
            if (remappedMediaIds.size > 0) {
              this._transformCardImageSlots(card, source => {
                const id = remappedMediaIds.get(globalThis.TinhMinhSecurity.extractMediaId(source));
                return id ? 'media:' + id : undefined;
              });
            }
            for (const id of this._collectCardMediaIds(card)) {
              if (!existingIds.has(id) && !mediaRecords.has(id)) {
                throw new Error('Bản sao lưu tham chiếu đến ảnh không tồn tại.');
              }
              retainedMediaIds.add(id);
            }
          }
        }

        const importedMeta = new Map();
        if (meta) {
          for (const [key, kind] of [['study_history', 'study'], ['exam_history', 'exam']]) {
            if (data[key] === undefined) continue;
            const current = replace ? [] : (await this._promisify(meta.get(key)))?.value;
            importedMeta.set(key, this._prepareImportedHistory(data[key], current, deckIdMap, subjectIdMap, kind));
          }
          if (data.streak) importedMeta.set('streak', data.streak);
          for (const key of ['theme', 'soundEnabled', 'dailyGoal']) {
            if (data.settings?.[key] !== undefined) importedMeta.set(key, data.settings[key]);
          }
          if (replace) importedMeta.set('lifetime_log_stats', null);
        }

        if (replace) {
          deckStore.clear();
          cardStore.clear();
          subjectStore.clear();
          if (stores.includes('logs')) {
            const logStore = tx.objectStore('logs');
            logStore.clear();
            // Legacy backups omitted review history, so Replace starts with an empty log.
            for (const row of reviewLogs) {
              if (row.id != null) logStore.put(row);
            }
            for (const row of reviewLogs) {
              if (row.id == null) logStore.add(row);
            }
          }
          if (media) {
            for (const id of existingMediaIds) {
              if (!retainedMediaIds.has(id)) media.delete(id);
            }
          }
        }
        if (media) {
          for (const row of mediaRecords.values()) {
            if (!replace || retainedMediaIds.has(row.id)) media.put(row);
          }
        }
        for (const row of subjects.values()) subjectStore.put(row);
        for (const row of decks.values()) deckStore.put(row);
        for (const row of cards) cardStore.put(row);
        for (const [key, value] of importedMeta) meta.put({ key, value });
        return { subjectsCount: subjects.size, decksCount: decks.size, cardsCount: cards.length };
      });

      if (replace) this._notifyMediaRevoke({ clearAll: true });
      this.invalidateSubjectCache();
      return counts;
    }
  };

  const registry = root.__TinhMinhDbMixins || (root.__TinhMinhDbMixins = {});
  registry.backup = methods;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = methods;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this)));
