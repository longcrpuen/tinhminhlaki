/**
 * Database Subjects, Decks & Cards Mixin
 */
(function (root) {
  'use strict';
  const methods = {
    updateSubjectsOrder(orderedIds) {
      return this._updateLibraryOrder('subjects', orderedIds);
    },
    updateDecksOrder(subjectId, orderedDeckIds) {
      return this._updateLibraryOrder('decks', orderedDeckIds, subjectId);
    },
    async _updateLibraryOrder(storeName, ids, subjectId) {
      await this.init();
      const startRevision = this.revision;
      const records = await this._writeLibraryOrder(storeName, ids, subjectId);
      // The app's dirty notification also invalidates the singleton's caches.
      const beforeNotification = this.revision;
      this.onOrderChange?.();
      if (this.revision === beforeNotification) this.invalidateSubjectCache();
      if (beforeNotification === startRevision) {
        this._memCache[storeName] = storeName === 'subjects'
          ? this.sortSubjectsByOrder(records) : this.sortDecksBySubjectOrder(records);
      }
    },
    // --- SUBJECTS (V2) ---
    async ensureDefaultSubject() {
      const defaultId = 'subj_unassigned';
      let subject = await this.getSubject(defaultId);
      if (!subject) {
        subject = {
          id: defaultId,
          name: 'Chưa phân loại',
          color: '#8b5cf6',
          icon: '📁',
          order: 9999,
          createdAt: Date.now()
        };
        const tx = this._tx('subjects', 'readwrite');
        const store = tx.objectStore('subjects');
        await this._promisify(store.put(subject));
        this.invalidateSubjectCache();
      }
      return subject;
    },
  
    async getAllSubjects() {
      if (this._memCache && this._memCache.revision === this.revision && this._memCache.subjects) {
        return this._memCache.subjects.slice();
      }
      await this.init();
      if (this._memCache && this._memCache.revision === this.revision && this._memCache.subjects) {
        return this._memCache.subjects.slice();
      }
      const startRev = this.revision;
      const tx = this._tx('subjects', 'readonly');
      const store = tx.objectStore('subjects');
      let subjects = await this._promisify(store.getAll());
      if (!Array.isArray(subjects) || subjects.length === 0) {
        const def = await this.ensureDefaultSubject();
        subjects = [def];
      }
      subjects = this.sortSubjectsByOrder(subjects);
      if (this.revision === startRev) {
        if (!this._memCache) this._memCache = { revision: this.revision };
        if (this._memCache.revision !== startRev) {
          this._memCache = { revision: startRev, cards: null, decks: null, subjects: null };
        }
        this._memCache.subjects = subjects;
      }
      return subjects.slice();
    },
  
    async getSubject(id) {
      if (!id) return null;
      await this.init();
      const tx = this._tx('subjects', 'readonly');
      const store = tx.objectStore('subjects');
      return this._promisify(store.get(id));
    },
  
    async findSubjectByName(name) {
      if (!name || typeof name !== 'string') return null;
      const clean = name.trim().toLowerCase();
      const subjects = await this.getAllSubjects();
      return subjects.find(s => s.name && s.name.trim().toLowerCase() === clean) || null;
    },
  
    async saveSubject(subject) {
      await this.init();
      if (!subject.id) {
        subject.id = 'subj_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
      }
      if (!subject.createdAt) subject.createdAt = Date.now();
      if (subject.order === undefined) subject.order = 100;
      if (!subject.color) subject.color = '#8b5cf6';
      if (!subject.icon) subject.icon = '📚';
      subject.updatedAt = Date.now();
      await this._saveOrderedEntity('subjects', subject);
      this.invalidateSubjectCache();
      return subject;
    },
  
    async deleteSubject(id, targetSubjectId = null) {
      await this.init();
      if (id === 'subj_unassigned' && !targetSubjectId) {
        throw new Error('Không thể xóa môn mặc định "Chưa phân loại".');
      }
  
      const decks = await this.getDecksBySubject(id);
      if (decks.length > 0) {
        if (!targetSubjectId || targetSubjectId === id) {
          throw new Error('Môn học này vẫn còn bộ thẻ. Vui lòng chọn một môn học khác để chuyển bộ thẻ sang trước khi xóa.');
        }
        await this.reassignDecksSubject(decks.map(d => d.id), targetSubjectId);
      }
  
      const tx = this._tx('subjects', 'readwrite');
      const store = tx.objectStore('subjects');
      await this._promisify(store.delete(id));
      this.invalidateSubjectCache();
      return true;
    },
  
    async mergeSubjects(sourceSubjectId, targetSubjectId) {
      await this.init();
      if (!sourceSubjectId || !targetSubjectId || sourceSubjectId === targetSubjectId) {
        throw new Error('Môn nguồn và môn đích phải khác nhau.');
      }
      const sourceDecks = await this.getDecksBySubject(sourceSubjectId);
      if (sourceDecks.length > 0) {
        await this.reassignDecksSubject(sourceDecks.map(d => d.id), targetSubjectId);
      }
      const tx = this._tx('subjects', 'readwrite');
      const store = tx.objectStore('subjects');
      await this._promisify(store.delete(sourceSubjectId));
      this.invalidateSubjectCache();
      return true;
    },
  
    async reassignDecksSubject(deckIds, targetSubjectId) {
      await this.init();
      if (!Array.isArray(deckIds) || deckIds.length === 0 || !targetSubjectId) return 0;
      let targetSubject = await this.getSubject(targetSubjectId);
      if (!targetSubject && targetSubjectId === 'subj_unassigned') {
        targetSubject = await this.ensureDefaultSubject();
      }
      if (!targetSubject) throw new Error('Không tìm thấy môn học đích.');
  
      for (const deckId of deckIds) {
        const deck = await this.getDeck(deckId);
        if (deck) {
          deck.subjectId = targetSubjectId;
          await this.saveDeck(deck, { skipCardSync: true });
        }
        const cards = await this.getCardsByDeck(deckId);
        for (const card of cards) {
          card.subjectId = targetSubjectId;
        }
        if (cards.length > 0) {
          await this.saveCardsBatch(cards, { forceNew: false });
        }
      }
      this.invalidateSubjectCache();
      return deckIds.length;
    },
  
    async getDecksBySubject(subjectId) {
      await this.init();
      if (subjectId === 'subj_unassigned') {
        const all = await this.getAllDecks();
        return all.filter(d => d && (d.subjectId == null || d.subjectId === '' || d.subjectId === 'subj_unassigned'));
      }
      const tx = this._tx('decks', 'readonly');
      const store = tx.objectStore('decks');
      if (store.indexNames && typeof store.indexNames.contains === 'function' && store.indexNames.contains('subjectId')) {
        const index = store.index('subjectId');
        return this.sortItemsByOrder(await this._promisify(index.getAll(subjectId)));
      }
      const all = await this.getAllDecks();
      return all.filter(d => (d.subjectId || 'subj_unassigned') === subjectId);
    },
  
    async getCardsBySubject(subjectId) {
      await this.init();
      const allCards = await this.getAllCards();
      if (!subjectId || subjectId === 'all') {
        return allCards;
      }
      const allDecks = await this.getAllDecks();
      const subjectDeckIds = new Set(
        allDecks
          .filter(d => (d.subjectId || 'subj_unassigned') === subjectId)
          .map(d => d.id)
      );
      return allCards.filter(c => {
        const cardSubj = c.subjectId || 'subj_unassigned';
        return cardSubj === subjectId || subjectDeckIds.has(c.deckId);
      });
    },
  
    invalidateSubjectCache() {
      this._subjectCache = null;
      this.revision = (this.revision || 1) + 1;
      this._memCache = {
        revision: this.revision,
        cards: null,
        decks: null,
        subjects: null
      };
    },
  
    invalidateAllCaches() {
      this.invalidateSubjectCache();
    },
  
    async updateCardSRS(card) {
      return this.saveCard(card);
    },
  
    async logStudySession(sessionData) {
      return this.logReview(sessionData);
    },
  
    _cloneSubjectSummaries(list) {
      if (!Array.isArray(list)) return [];
      return list.map(s => ({
        ...s,
        decks: Array.isArray(s.decks) ? s.decks.slice() : []
      }));
    },
  
    async getSubjectSummaries() {
      await this.init();
      if (this._subjectCache && this._subjectCache.revision === this.revision && (Date.now() - this._subjectCache.timestamp < 10000)) {
        return this._cloneSubjectSummaries(this._subjectCache.data);
      }
  
      const startRev = this.revision;
      const [subjects, decks, cards] = await Promise.all([
        this.getAllSubjects(),
        this.getAllDecks(),
        this.getAllCards()
      ]);
      const now = Date.now(), learnAheadMs = 15 * 60 * 1000;
      const deckStatsMap = new Map();
      for (let i = 0; i < decks.length; i++) {
        const d = decks[i];
        deckStatsMap.set(d.id, { deck: d, subjectId: d.subjectId || 'subj_unassigned', count: 0, due: 0, dueNonNew: 0, newCount: 0 });
      }
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i], dStat = deckStatsMap.get(c.deckId);
        if (!dStat) continue;
        dStat.count++;
        const isHidden = typeof SRS !== 'undefined' && typeof SRS.isCardHiddenFromDue === 'function'
          ? SRS.isCardHiddenFromDue(c.srs, now)
          : Boolean(c.srs?.suspended) || (Number.isFinite(c.srs?.buriedUntil) && c.srs.buriedUntil > now);
        if (isHidden) continue;
        if (!c.srs?.dueDate || c.srs.state === 'new') {
          dStat.newCount++;
          dStat.due++;
        } else if (c.srs.state === 'learning' ? c.srs.dueDate <= now + learnAheadMs : c.srs.dueDate <= now) {
          dStat.dueNonNew++;
          dStat.due++;
        }
      }
  
      // Group decks by subjectId
      const subjectDecksMap = new Map();
      deckStatsMap.forEach((dStat) => {
        let arr = subjectDecksMap.get(dStat.subjectId);
        if (!arr) {
          arr = [];
          subjectDecksMap.set(dStat.subjectId, arr);
        }
        arr.push(dStat);
      });
  
      const summaries = [];
      for (let i = 0; i < subjects.length; i++) {
        const s = subjects[i];
        const sDecks = subjectDecksMap.get(s.id) || [];
        let totalCards = 0;
        let dueCards = 0;
        let dueNonNew = 0;
        let newCount = 0;
        for (let j = 0; j < sDecks.length; j++) {
          totalCards += sDecks[j].count;
          dueCards += sDecks[j].due;
          dueNonNew += sDecks[j].dueNonNew;
          newCount += sDecks[j].newCount;
        }
        summaries.push({
          id: s.id,
          name: s.name,
          icon: s.icon || '📚',
          color: s.color || '#8b5cf6',
          order: s.order ?? 9999,
          decksCount: sDecks.length,
          totalCards: totalCards,
          dueCards: dueCards,
          dueNonNew: dueNonNew,
          newCount: newCount,
          decks: sDecks
        });
      }
  
      if (this.revision === startRev) {
        this._subjectCache = {
          timestamp: Date.now(),
          revision: startRev,
          data: summaries
        };
      }
      return this._cloneSubjectSummaries(summaries);
    },
  
    // --- DECKS ---
    async getAllDecks() {
      if (this._memCache && this._memCache.revision === this.revision && this._memCache.decks) {
        return this._memCache.decks.slice();
      }
      await this.init();
      if (this._memCache && this._memCache.revision === this.revision && this._memCache.decks) {
        return this._memCache.decks.slice();
      }
      const startRev = this.revision;
      const tx = this._tx('decks', 'readonly');
      const store = tx.objectStore('decks');
      const decks = this.sortDecksBySubjectOrder(await this._promisify(store.getAll()));
      if (this.revision === startRev) {
        if (!this._memCache || this._memCache.revision !== startRev) {
          this._memCache = { revision: startRev, cards: null, decks: null, subjects: null };
        }
        this._memCache.decks = decks;
      }
      return decks.slice();
    },
  
    async getDeck(id) {
      await this.init();
      const tx = this._tx('decks', 'readonly');
      const store = tx.objectStore('decks');
      return this._promisify(store.get(id));
    },
  
    async saveDeck(deck, options = {}) {
      await this.init();
      if (!deck.id) {
        deck.id = 'deck_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
      }
      if (!deck.subjectId) {
        deck.subjectId = 'subj_unassigned';
      }
      deck.updatedAt = Date.now();
      if (!deck.createdAt) deck.createdAt = Date.now();
      await this._saveOrderedEntity('decks', deck);
  
      // Keep cards in sync unless told to skip
      if (!options.skipCardSync) {
        const cards = await this.getCardsByDeck(deck.id);
        let changed = false;
        for (const c of cards) {
          if (c.subjectId !== deck.subjectId) {
            c.subjectId = deck.subjectId;
            changed = true;
          }
        }
        if (changed) {
          await this.saveCardsBatch(cards, { forceNew: false });
        }
      }
  
      this.invalidateSubjectCache();
      return deck;
    },
  
    async deleteDeck(id) {
      await this.init();
      const tx = this._tx(['decks', 'cards'], 'readwrite');
  
      return new Promise((resolve, reject) => {
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          reject(err || tx.error || new Error('Failed to delete deck'));
        };
  
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          this.invalidateSubjectCache();
          if (this._hasMediaStore()) {
            this.gcOrphanedMedia().then(
              () => resolve(true),
              (err) => {
                console.warn('[DB] Media GC after deleteDeck failed:', err);
                resolve(true);
              }
            );
          } else {
            resolve(true);
          }
        };
        tx.onerror = (e) => fail(tx.error || e?.target?.error);
        tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('Delete deck transaction aborted'));
  
        try {
          const deckStore = tx.objectStore('decks');
          const cardStore = tx.objectStore('cards');
          deckStore.delete(id);
  
          if (cardStore.indexNames && typeof cardStore.indexNames.contains === 'function' && !cardStore.indexNames.contains('deckId')) {
            const allReq = cardStore.getAll();
            if (allReq && typeof allReq === 'object' && 'onsuccess' in allReq) {
              allReq.onsuccess = () => {
                const list = Array.isArray(allReq.result) ? allReq.result : [];
                for (let i = 0; i < list.length; i++) {
                  if (list[i] && list[i].deckId === id) cardStore.delete(list[i].id);
                }
              };
            } else if (Array.isArray(allReq)) {
              for (let i = 0; i < allReq.length; i++) {
                if (allReq[i] && allReq[i].deckId === id) cardStore.delete(allReq[i].id);
              }
            }
          } else {
            const cardIndex = cardStore.index('deckId');
            if (typeof cardIndex.getAllKeys === 'function') {
              const keysReq = cardIndex.getAllKeys(id);
              if (keysReq && typeof keysReq === 'object' && 'onsuccess' in keysReq) {
                keysReq.onsuccess = () => {
                  const keys = Array.isArray(keysReq.result) ? keysReq.result : [];
                  for (let i = 0; i < keys.length; i++) {
                    cardStore.delete(keys[i]);
                  }
                };
              } else if (Array.isArray(keysReq)) {
                for (let i = 0; i < keysReq.length; i++) {
                  cardStore.delete(keysReq[i]);
                }
              }
            } else {
              const cardsReq = cardIndex.getAll(id);
              if (cardsReq && typeof cardsReq === 'object' && 'onsuccess' in cardsReq) {
                cardsReq.onsuccess = () => {
                  const cards = Array.isArray(cardsReq.result) ? cardsReq.result : [];
                  for (let i = 0; i < cards.length; i++) {
                    if (cards[i]) cardStore.delete(cards[i].id);
                  }
                };
              } else if (Array.isArray(cardsReq)) {
                for (let i = 0; i < cardsReq.length; i++) {
                  if (cardsReq[i]) cardStore.delete(cardsReq[i].id);
                }
              }
            }
          }
        } catch (err) {
          try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
          fail(err);
        }
      });
    },
  
    // --- CARDS ---
    async getAllCards() {
      if (this._memCache && this._memCache.revision === this.revision && this._memCache.cards) {
        return this._memCache.cards.slice();
      }
      await this.init();
      if (this._memCache && this._memCache.revision === this.revision && this._memCache.cards) {
        return this._memCache.cards.slice();
      }
      const startRev = this.revision;
      const tx = this._tx('cards', 'readonly');
      const store = tx.objectStore('cards');
      const cards = await this._promisify(store.getAll());
      if (Array.isArray(cards)) {
        for (let i = 0; i < cards.length; i++) {
          this._attachCardImageGetter(cards[i]);
        }
      }
      if (this.revision === startRev) {
        if (!this._memCache || this._memCache.revision !== startRev) {
          this._memCache = { revision: startRev, cards: null, decks: null, subjects: null };
        }
        this._memCache.cards = cards;
      }
      return cards.slice();
    },
  
    async getCard(id) {
      await this.init();
      const tx = this._tx('cards', 'readonly');
      const store = tx.objectStore('cards');
      const card = await this._promisify(store.get(id));
      return card ? this._attachCardImageGetter(card) : card;
    },
  
    async getCardsByDeck(deckId) {
      await this.init();
      const tx = this._tx('cards', 'readonly');
      const store = tx.objectStore('cards');
      const index = store.index('deckId');
      const cards = await this._promisify(index.getAll(deckId));
      if (Array.isArray(cards)) {
        for (let i = 0; i < cards.length; i++) {
          this._attachCardImageGetter(cards[i]);
        }
      }
      return cards;
    },
  
    // --- UNIQUE ID GENERATION & SANITIZATION ---
    generateUniqueCardId(prefix = 'card') {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `${prefix}_${crypto.randomUUID()}`;
      }
      const t = Date.now().toString(36);
      const r1 = Math.random().toString(36).substring(2, 9);
      const r2 = Math.random().toString(36).substring(2, 7);
      const p = (typeof performance !== 'undefined' ? performance.now() : 0).toString(36).replace('.', '');
      return `${prefix}_${t}_${p}_${r1}_${r2}`;
    },
  
    _isGenericCardId(id) {
      if (!id) return true;
      const s = String(id).trim();
      // Generic IDs like "q1", "q02", "1", "0", "card_1", "item-1"
      return /^(q\d+|\d+|card_\d+|item[_-]?\d+)$/i.test(s);
    },
  
    _attachCardImageGetter(card) {
      if (!card || typeof card !== 'object') return card;
      if (!Array.isArray(card.images) && card.image) {
        const single = globalThis.TinhMinhSecurity.sanitizeImageUrl(card.image, { allowBlob: false });
        card.images = single ? [single] : [];
      }
      delete card.image;
      Object.defineProperty(card, 'image', {
        get() {
          return (Array.isArray(this.images) && this.images.length > 0) ? (this.images[0] || '') : '';
        },
        set(val) {
          const single = globalThis.TinhMinhSecurity.sanitizeImageUrl(val, { allowBlob: false });
          if (single) {
            if (Array.isArray(this.images) && this.images.length > 0) {
              this.images[0] = single;
            } else {
              this.images = [single];
            }
          } else if (!Array.isArray(this.images) || this.images.length <= 1) {
            this.images = [];
          }
        },
        enumerable: false,
        configurable: true
      });
      return card;
    },
  
    _syncCardImages(card) {
      if (!card || typeof card !== 'object') return card;
      const imgs = globalThis.TinhMinhSecurity.getCardImages(card, { allowBlob: false });
      card.images = imgs;
      this._attachCardImageGetter(card);
      if (Array.isArray(card.rawOptions)) {
        card.rawOptions.forEach((opt) => {
          if (opt && typeof opt === 'object' && opt.image !== undefined) {
            const safeOptImg = globalThis.TinhMinhSecurity.sanitizeImageUrl(opt.image, { allowBlob: false });
            if (safeOptImg) opt.image = safeOptImg;
            else delete opt.image;
          }
        });
      }
      if (Array.isArray(card.options)) {
        card.options.forEach((opt) => {
          if (opt && typeof opt === 'object' && opt.image !== undefined) {
            const safeOptImg = globalThis.TinhMinhSecurity.sanitizeImageUrl(opt.image, { allowBlob: false });
            if (safeOptImg) opt.image = safeOptImg;
            else delete opt.image;
          }
        });
      }
      if (Array.isArray(card.explanationImages)) {
        card.explanationImages = card.explanationImages
          .map((src) => globalThis.TinhMinhSecurity.sanitizeImageUrl(src, { allowBlob: false }))
          .filter(Boolean);
      }
      if (typeof card.explanationImage === 'string') {
        const safeExpImg = globalThis.TinhMinhSecurity.sanitizeImageUrl(card.explanationImage, { allowBlob: false });
        if (safeExpImg) card.explanationImage = safeExpImg;
        else delete card.explanationImage;
      }
      return card;
    },
  
    async addCard(card, options = {}) {
      return this.saveCard(card, { forceNew: true, ...options });
    },
  
    async recordCardStatsDelta(cardId, { isCorrect, reviewedAt = Date.now(), srs = undefined } = {}) {
      if (!cardId) return { updated: false, skippedDeleted: true, card: null };
      await this.init();
      const tx = this._tx('cards', 'readwrite');
      return new Promise((resolve, reject) => {
        let done = false, res = { updated: false, skippedDeleted: true, card: null };
        const fail = (err) => { if (!done) { done = true; reject(err || tx.error || new Error('recordCardStatsDelta failed')); } };
        tx.oncomplete = () => {
          if (done) return;
          done = true;
          if (res.updated && res.card) {
            const prevRev = this.revision || 1;
            this.revision = prevRev + 1;
            this._subjectCache = null;
            if (this._memCache?.revision === prevRev && Array.isArray(this._memCache.cards)) {
              const i = this._memCache.cards.findIndex(c => c.id === res.card.id);
              if (i !== -1) this._memCache.cards[i] = this._attachCardImageGetter({ ...res.card });
              this._memCache.revision = this.revision;
            } else this._memCache = { revision: this.revision, cards: null, decks: null, subjects: null };
          }
          resolve(res);
        };
        tx.onerror = (e) => fail(tx.error || e?.target?.error);
        tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('recordCardStatsDelta aborted'));
        try {
          const store = tx.objectStore('cards'), req = store.get(cardId);
          req.onsuccess = () => {
            const latest = req.result;
            if (!latest) return;
            const st = latest.stats && typeof latest.stats === 'object' ? { ...latest.stats } : {};
            const k = isCorrect ? 'correctCount' : 'incorrectCount';
            st.reviewsCount = (Number(st.reviewsCount) || 0) + 1;
            st[k] = (Number(st[k]) || 0) + 1;
            st.lastReviewed = Number.isFinite(reviewedAt) ? reviewedAt : Date.now();
            latest.stats = st;
            if (srs !== undefined) latest.srs = srs;
            latest.updatedAt = Date.now();
            store.put(latest);
            res = { updated: true, skippedDeleted: false, card: latest };
          };
          req.onerror = (e) => fail(req.error || e?.target?.error);
        } catch (err) { fail(err); }
      });
    },

    async saveCard(card, options = {}) {
      await this.init();
      
      // Check if ID needs unique reassignment (forceNew, missing, or generic ID like q1, q2...)
      const needsNewId = options.forceNew || !card.id || this._isGenericCardId(card.id);
  
      if (needsNewId) {
        card.id = this.generateUniqueCardId();
      } else {
        // Check for cross-deck collision in RAM cache first to avoid unnecessary IndexedDB read
        let existing = null;
        if (this._memCache && this._memCache.revision === this.revision && Array.isArray(this._memCache.cards)) {
          existing = this._memCache.cards.find(c => c.id === card.id) || null;
        } else {
          existing = await this.getCard(card.id);
        }
        if (existing && existing.deckId && card.deckId && existing.deckId !== card.deckId) {
          card.id = this.generateUniqueCardId();
        }
      }
  
      // Ensure subjectId is attached for fast index query
      if (!card.subjectId && card.deckId) {
        const d = await this.getDeck(card.deckId);
        card.subjectId = d?.subjectId || 'subj_unassigned';
      }
  
      if (!card.createdAt) card.createdAt = Date.now();
      card.updatedAt = Date.now();
  
      // Default SRS & stats values
      if (!card.srs) card.srs = { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' };
      if (!card.stats) card.stats = { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null };
  
      this._syncCardImages(card);
  
      if (this._hasMediaStore() && !options.keepInlineDataUrl && this._cardHasInlineDataImage(card)) {
        const { mutatedCards, mediaMap } = this._extractInlineMediaFromCards([card]);
        if (mutatedCards.length > 0) {
          const prepared = mutatedCards[0];
          if (mediaMap.size > 0) {
            await this._commitMediaAndCardsTx(Array.from(mediaMap.values()), [prepared]);
          } else {
            const tx = this._tx('cards', 'readwrite');
            await this._promisify(tx.objectStore('cards').put(prepared));
          }
          Object.assign(card, prepared);
          this._attachCardImageGetter(card);
        } else {
          const tx = this._tx('cards', 'readwrite');
          await this._promisify(tx.objectStore('cards').put(card));
        }
      } else {
        const tx = this._tx('cards', 'readwrite');
        const store = tx.objectStore('cards');
        await this._promisify(store.put(card));
      }
  
      const prevRev = this.revision || 1;
      this.revision = prevRev + 1;
      this._subjectCache = null;
  
      if (this._memCache && this._memCache.revision === prevRev) {
        if (Array.isArray(this._memCache.cards)) {
          const idx = this._memCache.cards.findIndex(c => c.id === card.id);
          const snapshot = { ...card };
          this._attachCardImageGetter(snapshot);
          if (idx !== -1) {
            this._memCache.cards[idx] = snapshot;
          } else {
            this._memCache.cards.push(snapshot);
          }
        }
        this._memCache.revision = this.revision;
      } else {
        this._memCache = {
          revision: this.revision,
          cards: null,
          decks: null,
          subjects: null
        };
      }
      return card;
    },
  
    async saveCardsBatch(cards, options = {}) {
      await this.init();
      if (!Array.isArray(cards) || cards.length === 0) return [];
      const now = Date.now();
      const preparedSubject = options.subject && typeof options.subject === 'object'
        ? { ...options.subject, id: options.subject.id || ('subj_' + now + '_' + Math.random().toString(36).substring(2, 7)), createdAt: options.subject.createdAt || now, updatedAt: now, order: options.subject.order !== undefined ? options.subject.order : 100, color: options.subject.color || '#8b5cf6', icon: options.subject.icon || '📚' }
        : null;
      const preparedDeck = options.deck && typeof options.deck === 'object'
        ? { ...options.deck, id: options.deck.id || ('deck_' + now + '_' + Math.random().toString(36).substring(2, 7)), subjectId: options.deck.subjectId || preparedSubject?.id || 'subj_unassigned', createdAt: options.deck.createdAt || now, updatedAt: now }
        : null;

      // Pre-fetch all existing card IDs and their deckIds to prevent cross-deck ID collision
      const existingCards = await this.getAllCards();
      const existingMap = new Map();
      existingCards.forEach(c => existingMap.set(c.id, c.deckId));

      // Pre-fetch decks for fast subjectId lookup
      const allDecks = await this.getAllDecks();
      const deckSubjMap = new Map();
      allDecks.forEach(d => deckSubjMap.set(d.id, d.subjectId || 'subj_unassigned'));
      if (preparedDeck) deckSubjMap.set(preparedDeck.id, preparedDeck.subjectId || 'subj_unassigned');

      const usedBatchIds = new Set();

      for (const card of cards) {
        const isGeneric = this._isGenericCardId(card.id);
        const isCrossDeckCollision = card.id && existingMap.has(card.id) && card.deckId && existingMap.get(card.id) !== card.deckId;
        const isDuplicateInBatch = card.id && usedBatchIds.has(card.id);

        if (options.forceNew || !card.id || isGeneric || isCrossDeckCollision || isDuplicateInBatch) {
          card.id = this.generateUniqueCardId();
        }
        usedBatchIds.add(card.id);

        if (preparedDeck && !card.deckId) card.deckId = preparedDeck.id;
        if (!card.subjectId && card.deckId) {
          card.subjectId = deckSubjMap.get(card.deckId) || preparedSubject?.id || 'subj_unassigned';
        }

        if (!card.createdAt) card.createdAt = now;
        card.updatedAt = now;

        if (!card.srs) card.srs = { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: now, state: 'new' };
        if (!card.stats) card.stats = { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null };
        this._syncCardImages(card);
      }

      let batchMediaRecords = [];
      let cardsToWrite = cards;
      let mutatedById = null;
      if (this._hasMediaStore() && !options.keepInlineDataUrl) {
        const mediaMap = new Map();
        const dedupMap = new Map();
        const { mutatedCards } = this._extractInlineMediaFromCards(cards, mediaMap, dedupMap);
        if (mutatedCards.length > 0) {
          mutatedById = new Map(mutatedCards.map(c => [c.id, c]));
          cardsToWrite = cards.map(c => mutatedById.get(c.id) || c);
        }
        batchMediaRecords = Array.from(mediaMap.values());
      }

      const txStoreList = [];
      if (preparedSubject) txStoreList.push('subjects');
      if (preparedDeck) txStoreList.push('decks');
      if (batchMediaRecords.length > 0) txStoreList.push('media');
      txStoreList.push('cards');
      const txStores = txStoreList.length === 1 ? txStoreList[0] : txStoreList;
      const tx = this._tx(txStores, 'readwrite');
      return new Promise((resolve, reject) => {
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          reject(err || tx.error || new Error('saveCardsBatch transaction failed'));
        };

        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          if (mutatedById) {
            for (let i = 0; i < cards.length; i++) {
              const updated = mutatedById.get(cards[i].id);
              if (updated) {
                Object.assign(cards[i], updated);
                this._attachCardImageGetter(cards[i]);
              }
            }
          }
          const prevRev = this.revision || 1;
          const nextRev = prevRev + 1;
          this.revision = nextRev;
          this._subjectCache = null;

          if (!preparedSubject && !preparedDeck && this._memCache && this._memCache.revision === prevRev && Array.isArray(this._memCache.cards)) {
            const idxMap = new Map();
            for (let i = 0; i < this._memCache.cards.length; i++) {
              idxMap.set(this._memCache.cards[i].id, i);
            }
            for (let i = 0; i < cards.length; i++) {
              const c = cards[i];
              const snapshot = this._attachCardImageGetter({ ...c });
              const existingIdx = idxMap.get(c.id);
              if (existingIdx !== undefined) {
                this._memCache.cards[existingIdx] = snapshot;
              } else {
                idxMap.set(c.id, this._memCache.cards.length);
                this._memCache.cards.push(snapshot);
              }
            }
            this._memCache.revision = nextRev;
          } else {
            this._memCache = { revision: nextRev, cards: null, decks: null, subjects: null };
          }
          resolve(cards);
        };
        tx.onerror = (e) => fail(tx.error || e?.target?.error);
        tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('saveCardsBatch transaction aborted'));

        const write = async () => {
          if (preparedSubject) await this._putOrderedEntity(tx.objectStore('subjects'), 'subjects', preparedSubject);
          if (preparedDeck) await this._putOrderedEntity(tx.objectStore('decks'), 'decks', preparedDeck);
          if (batchMediaRecords.length > 0) {
            const mediaStore = tx.objectStore('media');
            for (const rec of batchMediaRecords) mediaStore.put(rec);
          }
          const store = tx.objectStore('cards');
          for (const card of cardsToWrite) store.put(card);
        };
        write().catch(err => {
          try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
          fail(err);
        });
      });
    },

    async deleteCard(id) {
      await this.init();
      const targetCard = await this.getCard(id);
      const candidateMediaIds = targetCard ? this._collectCardMediaIds(targetCard) : new Set();
  
      const tx = this._tx('cards', 'readwrite');
      const store = tx.objectStore('cards');
      const delPromise = this._promisify(store.delete(id));
      if ('oncomplete' in tx) {
        await new Promise((resolve, reject) => {
          let settled = false;
          const fail = (err) => {
            if (settled) return;
            settled = true;
            reject(err || tx.error || new Error('deleteCard transaction failed'));
          };
          tx.oncomplete = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          tx.onerror = (e) => fail(tx.error || e?.target?.error);
          tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('deleteCard transaction aborted'));
        });
      } else {
        await delPromise;
      }
  
      const prevRev = this.revision || 1;
      const nextRev = prevRev + 1;
      this.revision = nextRev;
      this._subjectCache = null;
  
      if (this._memCache && this._memCache.revision === prevRev && Array.isArray(this._memCache.cards)) {
        this._memCache.cards = this._memCache.cards.filter(c => c.id !== id);
        this._memCache.revision = nextRev;
      } else {
        this._memCache = {
          revision: nextRev,
          cards: null,
          decks: null,
          subjects: null
        };
      }
  
      let deletedMediaIds = [];
      if (this._hasMediaStore() && candidateMediaIds.size > 0) {
        ({ deletedIds: deletedMediaIds } = await this.gcOrphanedMedia(candidateMediaIds));
      }
      return { deleted: Boolean(targetCard), id, deletedMediaIds };
    },
  
    // --- CARD INTERACTION & EDITING (SECTION 5) ---
    async toggleBookmark(cardId) {
      const card = await this.getCard(cardId);
      if (!card) return null;
      let current = false;
      if (typeof card.bookmarked === 'boolean') current = card.bookmarked;
      else if (typeof card.isBookmarked === 'boolean') current = card.isBookmarked;
      else if (typeof card.bookmarked === 'object' && card.bookmarked !== null) {
        current = Boolean(card.bookmarked.isBookmarked ?? card.bookmarked.bookmarked ?? false);
      } else {
        current = Boolean(card.bookmarked || card.isBookmarked);
      }
      const nextState = !current;
      card.isBookmarked = nextState;
      card.bookmarked = nextState;
      await this.saveCard(card);
      return card;
    },
  
    async toggleFlag(cardId) {
      const card = await this.getCard(cardId);
      if (!card) return null;
      let current = false;
      if (typeof card.flagged === 'boolean') current = card.flagged;
      else if (typeof card.isFlagged === 'boolean') current = card.isFlagged;
      else if (typeof card.flagged === 'object' && card.flagged !== null) {
        current = Boolean(card.flagged.isFlagged ?? card.flagged.flagged ?? false);
      } else {
        current = Boolean(card.flagged || card.isFlagged);
      }
      const nextState = !current;
      card.isFlagged = nextState;
      card.flagged = nextState;
      await this.saveCard(card);
      return card;
    },

    async toggleSuspend(cardId) {
      if (!cardId) return false;
      const card = await this.getCard(cardId);
      if (!card) return false;
      card.srs = card.srs || { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' };
      const nextSuspended = !Boolean(card.srs.suspended);
      card.srs.suspended = nextSuspended;
      if (!nextSuspended) card.srs.buriedUntil = 0;
      await this.saveCard(card);
      return nextSuspended;
    },

    async buryCard(cardId) {
      if (!cardId) return 0;
      const card = await this.getCard(cardId);
      if (!card) return 0;
      card.srs = card.srs || { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' };
      const now = Date.now();
      let buriedUntil;
      if (typeof SRS !== 'undefined' && typeof SRS.computeRolloverDueDate === 'function') {
        buriedUntil = SRS.computeRolloverDueDate(now, 1);
      } else {
        const d = new Date(now);
        const offset = d.getHours() < 4 ? -1 : 0;
        buriedUntil = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset + 1, 4, 0, 0, 0).getTime();
      }
      card.srs.buriedUntil = buriedUntil;
      await this.saveCard(card);
      return buriedUntil;
    },

    async unburyCard(cardId) {
      if (!cardId) return false;
      const card = await this.getCard(cardId);
      if (!card) return false;
      card.srs = card.srs || { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' };
      card.srs.buriedUntil = 0;
      await this.saveCard(card);
      return true;
    },
  
    async updateCardContent(cardId, updated) {
      const card = await this.getCard(cardId);
      if (!card) throw new Error('Không tìm thấy câu hỏi để cập nhật.');
      const prevMediaIds = this._collectCardMediaIds(card);
  
      if (updated.question !== undefined) card.question = updated.question;
      if (updated.images !== undefined) {
        const imgs = Array.isArray(updated.images)
          ? updated.images.map((s) => globalThis.TinhMinhSecurity.sanitizeImageUrl(s, { allowBlob: false })).filter(Boolean)
          : [];
        card.images = imgs;
        this._attachCardImageGetter(card);
      } else if (updated.image !== undefined) {
        const single = globalThis.TinhMinhSecurity.sanitizeImageUrl(updated.image, { allowBlob: false });
        card.images = single ? [single] : [];
        this._attachCardImageGetter(card);
      } else {
        this._syncCardImages(card);
      }
      if (updated.options !== undefined) card.options = updated.options;
      if (updated.rawOptions !== undefined) card.rawOptions = updated.rawOptions;
      if (updated.answerIndex !== undefined) card.answerIndex = updated.answerIndex;
      if (updated.correctOptionId !== undefined) card.correctOptionId = updated.correctOptionId;
      if (updated.correct_option_id !== undefined) card.correct_option_id = updated.correct_option_id;
      if (updated.explanation !== undefined) card.explanation = updated.explanation;
      if (updated.hasDuplicateOptions !== undefined) card.hasDuplicateOptions = updated.hasDuplicateOptions;
      if (updated.needsReview !== undefined) card.needsReview = updated.needsReview;
      if (updated.needs_review !== undefined) card.needs_review = updated.needs_review;
      if (updated.reviewReason !== undefined) card.reviewReason = updated.reviewReason;
      if (updated.reviewWarning !== undefined) card.reviewWarning = updated.reviewWarning;
      if (updated.needsImage !== undefined) card.needsImage = updated.needsImage;
      if (updated.missingImage !== undefined) card.missingImage = updated.missingImage;
      if (updated.ignoreMissingImage !== undefined) card.ignoreMissingImage = updated.ignoreMissingImage;
      if (updated.topic !== undefined) {
        card.topic = updated.topic;
        card.tag = updated.topic;
      }
      if (updated.difficulty !== undefined) card.difficulty = updated.difficulty;
  
      await this.saveCard(card);
      if (prevMediaIds.size > 0 && this._hasMediaStore()) {
        const nextMediaIds = this._collectCardMediaIds(card);
        let removedAny = false;
        for (const oldId of prevMediaIds) {
          if (!nextMediaIds.has(oldId)) {
            removedAny = true;
            break;
          }
        }
        if (removedAny) {
          await this.gcOrphanedMedia();
        }
      }
      return card;
    },
  
    /**
     * Đồng bộ options hiển thị từ rawOptions, bảo toàn card.image và rawOptions[].image
     * @param {Object} card
     * @returns {Object} card
     */
    syncOptionsFromRaw(card) {
      if (!card || !Array.isArray(card.rawOptions) || card.rawOptions.length === 0) {
        return card;
      }
      const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
      card.options = card.rawOptions.map((opt, idx) => {
        const text = typeof opt === 'object' && opt !== null ? (opt.text ?? '') : String(opt ?? '');
        const letter = defaultLetters[idx] || `${idx + 1}`;
        let clean = String(text).trim();
        const prefixMatch = clean.match(/^(?:[A-Da-d])[\.\)\:]\s+(.*)$/s);
        if (prefixMatch && prefixMatch[1].trim().length > 0) {
          clean = prefixMatch[1].trim();
        }
        return clean ? `${letter}. ${clean}` : `${letter}.`;
      });
      return card;
    },
  
    /**
     * Reset tiến trình ôn tập riêng biệt cho 1 bộ thẻ
     */
    async resetDeckProgress(deckId) {
      const cards = await this.getCardsByDeck(deckId);
      for (const c of cards) {
        c.srs = { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: Date.now(), state: 'new' };
        c.stats = { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null };
      }
      await this.saveCardsBatch(cards);
      this.invalidateSubjectCache();
      this.invalidateAllCaches();
      return cards.length;
    }
  };

  const registry = root.__TinhMinhDbMixins || (root.__TinhMinhDbMixins = {});
  registry.entities = methods;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = methods;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this)));
