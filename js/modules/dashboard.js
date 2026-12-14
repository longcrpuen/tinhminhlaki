export const dashboardModule = {
  defaultQuotes: [
    "if the enemy can predict your next move then **dont move**",
    "khi bạn muốn từ bỏ hãy nhớ lại lý do vì sao bạn **bắt đầu**",
    "kỷ luật là cầu nối giữa **mục tiêu** và **thành tựu**",
    "học không phải để hơn người khác mà là để **hơn chính mình hôm qua**",
    "bước chậm không thành vấn đề miễn là bạn **không dừng lại**",
    "thành công không phải đích đến mà là **hành trình nỗ lực mỗi ngày**"
  ],

  currentDashboardSubjectFilter: 'all',

  async updateGlobalStats(cachedStreak, cachedDueCount) {
    if ((cachedDueCount === undefined || cachedDueCount === null) && this._viewRendered && typeof this._viewRendered === 'object') {
      this._viewRendered.decks = false;
    }
    const streakData = (cachedStreak !== undefined && cachedStreak !== null)
      ? cachedStreak
      : await db.getMeta('streak', { count: 0 });
    const streakDisplay = document.getElementById('global-streak-count');
    if (streakDisplay) streakDisplay.textContent = streakData.count;

    const dueCount = (cachedDueCount !== undefined && cachedDueCount !== null)
      ? cachedDueCount
      : (await db.getDueCards(
          null,
          null,
          15 * 60 * 1000,
          typeof this.getDueCardsCapOptions === 'function' ? this.getDueCardsCapOptions() : {}
        )).length;
    const dueBadges = document.querySelectorAll('.due-count-badge');
    dueBadges.forEach(badge => {
      badge.textContent = dueCount;
      badge.style.display = dueCount > 0 ? 'inline-block' : 'none';
    });
  },

  updateHeroQuote() {
    const heroTitle = document.getElementById('hero-title') || document.querySelector('.hero-title');
    if (!heroTitle) return;

    let quotesList = (window.QUOTES && Array.isArray(window.QUOTES) && window.QUOTES.length > 0)
      ? window.QUOTES
      : this.defaultQuotes;

    if (!quotesList || !Array.isArray(quotesList) || quotesList.length === 0) {
      quotesList = ["if the enemy can predict your next move then **dont move**"];
    }

    let selectedQuote = quotesList[0];

    if (quotesList.length > 1) {
      let lastIdx = -1;
      try {
        const savedIdx = localStorage.getItem('tinhminh_last_quote_idx');
        if (savedIdx !== null && !isNaN(parseInt(savedIdx, 10))) {
          lastIdx = parseInt(savedIdx, 10);
        }
      } catch (e) {}

      const availableIndices = [];
      for (let i = 0; i < quotesList.length; i++) {
        if (i !== lastIdx) {
          availableIndices.push(i);
        }
      }

      const pool = availableIndices.length > 0 ? availableIndices : quotesList.map((_, i) => i);
      const chosenIdx = pool[Math.floor(Math.random() * pool.length)];

      try {
        localStorage.setItem('tinhminh_last_quote_idx', String(chosenIdx));
      } catch (e) {}

      selectedQuote = quotesList[chosenIdx];
    }

    const cleanLength = String(selectedQuote).replace(/\*\*/g, '').trim().length;
    let responsiveFontSize = 'clamp(2.5rem, 5.8vw, 4.4rem)';
    if (cleanLength <= 32) {
      responsiveFontSize = 'clamp(3.0rem, 7.0vw, 5.4rem)';
    } else if (cleanLength <= 60) {
      responsiveFontSize = 'clamp(2.6rem, 6.0vw, 4.6rem)';
    } else if (cleanLength <= 90) {
      responsiveFontSize = 'clamp(2.2rem, 4.8vw, 3.8rem)';
    } else {
      responsiveFontSize = 'clamp(1.85rem, 3.8vw, 3.0rem)';
    }
    heroTitle.style.fontSize = responsiveFontSize;
    heroTitle.innerHTML = this.formatQuoteHtml(selectedQuote);
  },

  formatQuoteHtml(rawQuote) {
    if (!rawQuote || typeof rawQuote !== 'string') {
      rawQuote = 'TÔI **NGU** BẠN CŨNG THẾ';
    }

    const caseMode = (typeof window !== 'undefined' && window.QUOTE_CASE_MODE) ? window.QUOTE_CASE_MODE : 'sentence';
    let processed = rawQuote;
    if (caseMode === 'lowercase') {
      processed = processed.toLowerCase();
    } else if (caseMode === 'sentence') {
      const lower = processed.toLowerCase();
      let capitalized = false;
      processed = lower.replace(/\p{L}/u, match => {
        if (!capitalized) {
          capitalized = true;
          return match.toUpperCase();
        }
        return match;
      });
    }

    const parts = processed.split(/(\*\*[^*]+\*\*)/g);
    let html = '';

    parts.forEach(part => {
      if (!part) return;
      if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
        const accent = part.slice(2, -2);
        html += `<span class="hero-title-accent">${this._escapeHtml(accent)}</span>`;
      } else {
        html += `<span class="hero-title-main">${this._escapeHtml(part)}</span>`;
      }
    });

    return html || `<span class="hero-title-main">${this._escapeHtml(processed)}</span>`;
  },

  async filterDashboardDecks(subjectId) {
    this.currentDashboardSubjectFilter = subjectId || 'all';
    await this.renderDashboard();
  },

  async renderDashboard() {
    if (!this._renderSeq) this._renderSeq = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    const seq = ++this._renderSeq.dashboard;
    const startRev = (typeof db !== 'undefined' && db && db.revision) ? db.revision : 1;

    this.updateHeroQuote();

    const nowDate = new Date();
    const nowTs = nowDate.getTime();
    const learnAheadMs = 15 * 60 * 1000;
    const formatLocalDateKey = (input) => {
      if (typeof db !== 'undefined' && db && typeof db._formatLocalDateKey === 'function') {
        return db._formatLocalDateKey(input);
      }
      if (typeof this._getLocalDateKey === 'function') {
        return this._getLocalDateKey(input);
      }
      const d = input instanceof Date ? input : new Date(input);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const sevenDaysStartMs = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate() - 6,
      0, 0, 0, 0
    ).getTime();

    const capOpts = typeof this.getDueCardsCapOptions === 'function' ? this.getDueCardsCapOptions(nowDate) : {};
    const [subjects, decks, allCards, streakData, dailyGoal, logs, cappedDueCards] = await Promise.all([
      db.getAllSubjects(),
      db.getAllDecks(),
      db.getAllCards(),
      db.getMeta('streak', { count: 0 }),
      db.getMeta('dailyGoal', 20),
      typeof db.getLogsSince === 'function' ? db.getLogsSince(sevenDaysStartMs) : db.getRecentLogs(200),
      typeof db.getDueCards === 'function'
        ? db.getDueCards(null, null, learnAheadMs, capOpts)
        : Promise.resolve(null)
    ]);
    if (seq !== this._renderSeq.dashboard) return;

    let fallbackDueNonNew = 0;
    let fallbackNewCount = 0;
    let totalCardReviews = 0;
    let masteredCount = 0;
    let nonLapsedCount = 0;
    let learnedCount = 0;
    const deckSubjectMap = new Map();
    for (let i = 0; i < (decks || []).length; i++) {
      const d = decks[i];
      if (d && d.id) deckSubjectMap.set(d.id, d.subjectId || 'subj_unassigned');
    }
    const cardsByDeckMap = new Map();

    for (let i = 0; i < allCards.length; i++) {
      const c = allCards[i];
      const isHidden = (typeof SRS !== 'undefined' && typeof SRS.isCardHiddenFromDue === 'function')
        ? SRS.isCardHiddenFromDue(c.srs, nowTs)
        : Boolean(c.srs?.suspended) || (Number.isFinite(c.srs?.buriedUntil) && c.srs.buriedUntil > nowTs);
      const isNew = !isHidden && (!c.srs?.dueDate || c.srs.state === 'new');
      const isLearningDue = !isHidden && !isNew && c.srs.state === 'learning' && c.srs.dueDate <= nowTs + learnAheadMs;
      const isReviewDue = !isHidden && !isNew && c.srs.state !== 'learning' && c.srs.dueDate <= nowTs;
      if (isNew) {
        fallbackNewCount++;
      } else if (isLearningDue || isReviewDue) {
        fallbackDueNonNew++;
      }
      if (c.stats && Number.isFinite(c.stats.reviewsCount)) {
        totalCardReviews += c.stats.reviewsCount;
      }
      if (c.srs?.state === 'mastered') masteredCount++;
      const reps = c.srs ? (c.srs.repetition ?? c.srs.repetitions ?? 0) : 0;
      if (reps > 0 || (c.stats && c.stats.reviewsCount > 0)) {
        learnedCount++;
        if (c.srs?.state !== 'learning' && c.srs?.state !== 'lapsed') {
          nonLapsedCount++;
        }
      }
      if (c.deckId) {
        let stat = cardsByDeckMap.get(c.deckId);
        if (!stat) {
          stat = { count: 0, dueNonNew: 0, newCount: 0, due: 0, subjectId: c.subjectId || null };
          cardsByDeckMap.set(c.deckId, stat);
        }
        stat.count++;
        if (!stat.subjectId && c.subjectId) stat.subjectId = c.subjectId;
        if (isNew) {
          stat.newCount++;
        } else if (isLearningDue || isReviewDue) {
          stat.dueNonNew++;
        }
      }
    }

    const newCardLimit = (capOpts && Number.isInteger(capOpts.newCardLimit) && capOpts.newCardLimit > 0)
      ? capOpts.newCardLimit
      : 0;
    const remainingBySubject = new Map();
    const getRemainingNewForSubject = (subjId) => {
      if (newCardLimit <= 0) return Infinity;
      const key = subjId || '__global__';
      if (remainingBySubject.has(key)) return remainingBySubject.get(key);
      const subjCapOpts = typeof this.getDueCardsCapOptions === 'function'
        ? this.getDueCardsCapOptions(nowDate, subjId)
        : capOpts;
      const studiedRaw = Number(subjCapOpts?.newStudiedToday);
      const studiedToday = Number.isFinite(studiedRaw) && studiedRaw > 0 ? Math.floor(studiedRaw) : 0;
      const rem = Math.max(0, newCardLimit - studiedToday);
      remainingBySubject.set(key, rem);
      return rem;
    };
    for (const [deckId, stat] of cardsByDeckMap.entries()) {
      const deckSubjId = deckSubjectMap.get(deckId) || stat.subjectId || null;
      const remainingNew = getRemainingNewForSubject(deckSubjId);
      stat.due = stat.dueNonNew + Math.min(stat.newCount, remainingNew);
    }

    const fallbackDueCount = fallbackDueNonNew + Math.min(fallbackNewCount, getRemainingNewForSubject(null));
    const dueCardsCount = Array.isArray(cappedDueCards) ? cappedDueCards.length : fallbackDueCount;
    await this.updateGlobalStats(streakData, dueCardsCount);
    if (seq !== this._renderSeq.dashboard) return;

    if (typeof this.updateBackupReminderBanner === 'function') {
      const totalReviews = Math.max(totalCardReviews, Array.isArray(logs) ? logs.length : 0);
      this.updateBackupReminderBanner({ totalCards: allCards.length, totalReviews });
    }

    const subjectsMap = {};
    (subjects || []).forEach(s => { subjectsMap[s.id] = s; });

    const todayStr = formatLocalDateKey(nowDate);
    const logsByDate = new Map();
    for (let i = 0; i < logs.length; i++) {
      const l = logs[i];
      if (l && l.timestamp) {
        const dateKey = formatLocalDateKey(l.timestamp);
        logsByDate.set(dateKey, (logsByDate.get(dateKey) || 0) + 1);
      }
    }
    const todayReviews = logsByDate.get(todayStr) || 0;

    const goalRatio = Math.min(1, Math.max(0, todayReviews / Math.max(1, dailyGoal)));
    const pctVal = Math.round(goalRatio * 100);

    const radialContainer = document.getElementById('dashboard-radial-container');
    const radialBar = document.getElementById('daily-radial-bar');
    const radialPct = document.getElementById('daily-radial-pct');
    const radialCount = document.getElementById('daily-radial-count');

    if (radialPct) radialPct.textContent = `${pctVal}%`;
    if (radialCount) radialCount.textContent = `${todayReviews} / ${dailyGoal} câu`;
    if (radialBar) {
      const circ = 251.32;
      const offset = circ * (1 - goalRatio);
      radialBar.style.strokeDashoffset = offset;
    }
    if (radialContainer) {
      if (pctVal >= 100) radialContainer.classList.add('goal-reached');
      else radialContainer.classList.remove('goal-reached');
    }

    const batteryContainer = document.getElementById('dashboard-battery-container');
    const batteryPct = document.getElementById('dashboard-battery-pct');
    const batteryFill = document.getElementById('dashboard-battery-fill');
    const batterySub = document.getElementById('dashboard-battery-sub');
    if (batteryPct) batteryPct.textContent = `${pctVal}%`;
    if (batteryFill) batteryFill.style.width = `${pctVal}%`;
    if (batterySub) batterySub.textContent = `${todayReviews} / ${dailyGoal} câu`;
    if (batteryContainer) {
      if (pctVal >= 100) batteryContainer.classList.add('charged');
      else batteryContainer.classList.remove('charged');

      const activeSegs = Math.round((pctVal / 100) * 10);
      const segs = batteryContainer.querySelectorAll('.pixel-battery-segment');
      segs.forEach((s, idx) => {
        const isActive = (idx + 1) <= activeSegs;
        s.classList.toggle('active', isActive);
        s.classList.toggle('high', isActive && (idx + 1) >= 8);
      });
    }

    let retentionPct = 96;
    if (learnedCount > 0) {
      retentionPct = Math.round((nonLapsedCount / learnedCount) * 100);
      retentionPct = Math.min(99, Math.max(75, retentionPct));
    }
    const elRetentionPct = document.getElementById('dashboard-retention-pct');
    const elRetentionFill = document.getElementById('dashboard-retention-fill');
    const elRetentionStatus = document.getElementById('dashboard-retention-status');
    if (elRetentionPct) elRetentionPct.textContent = `${retentionPct}%`;
    if (elRetentionFill) elRetentionFill.style.width = `${retentionPct}%`;
    if (elRetentionStatus) {
      if (retentionPct >= 90) elRetentionStatus.textContent = 'Tối ưu (Optimal)';
      else if (retentionPct >= 80) elRetentionStatus.textContent = 'Ổn định (Good)';
      else elRetentionStatus.textContent = 'Cần củng cố (Review Due)';
    }

    const miniHeatmapEl = document.getElementById('mini-heatmap-days');
    if (miniHeatmapEl) {
      const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
      const dots = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - i);
        const dateStr = formatLocalDateKey(d);
        const isToday = (i === 0);
        const dayReviewCount = logsByDate.get(dateStr) || 0;
        const isActive = dayReviewCount > 0 || (isToday && todayReviews > 0);
        const dayLabel = dayNames[d.getDay()];
        const dotTitle = isToday ? `Hôm nay: ${todayReviews} câu` : `${dateStr}: ${dayReviewCount} câu`;
        dots.push(`<div class="mini-day-dot ${isActive ? 'active' : ''} ${isToday ? 'today' : ''}" title="${dotTitle}"><span class="day-dot-label">${dayLabel}</span></div>`);
      }
      miniHeatmapEl.innerHTML = dots.join('');
    }

    const elTotalCards = document.getElementById('stat-total-cards');
    if (elTotalCards) elTotalCards.textContent = allCards.length;

    const elDueToday = document.getElementById('stat-due-today');
    if (elDueToday) elDueToday.textContent = dueCardsCount;

    const elMastered = document.getElementById('stat-mastered-cards');
    if (elMastered) elMastered.textContent = masteredCount;

    const elStreakDays = document.getElementById('stat-streak-days');
    if (elStreakDays) elStreakDays.textContent = `${streakData.count} ngày`;

    const filterContainer = document.getElementById('dashboard-subject-filters');
    if (filterContainer && subjects.length > 0) {
      const currentFilter = this.currentDashboardSubjectFilter || 'all';
      let filterHtml = `
        <button type="button" class="dashboard-subject-pill ${currentFilter === 'all' ? 'active' : ''}" data-action="filter-dashboard-decks" data-subject-id="all">
          <span>${this.getMonoSvg('globe')} Tất cả môn</span>
          <span class="pill-count-muted">(${decks.length})</span>
        </button>
      `;

      const deckCountBySubj = {};
      decks.forEach(d => {
        const sId = d.subjectId || 'subj_unassigned';
        deckCountBySubj[sId] = (deckCountBySubj[sId] || 0) + 1;
      });

      subjects.forEach(s => {
        const count = deckCountBySubj[s.id] || 0;
        if (count > 0) {
          const isActive = currentFilter === s.id;
          filterHtml += `
            <button type="button" class="dashboard-subject-pill ${isActive ? 'active' : ''}" data-action="filter-dashboard-decks" data-subject-id="${this._escapeHtml(s.id)}">
              <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
              <span class="pill-count-muted">(${count})</span>
            </button>
          `;
        }
      });
      filterContainer.innerHTML = filterHtml;
    }

    const grid = document.getElementById('dashboard-decks-grid');
    if (grid) {
      if (decks.length === 0) {
        grid.innerHTML = this.renderEmptyState({
          icon: 'cards',
          title: 'Chưa có bộ câu hỏi nào',
          desc: 'Dán câu hỏi từ AI hoặc nhập từ LMS để bắt đầu ôn tập ngay.',
          actions: [{ label: '+ Dán câu hỏi từ AI ngay', action: 'navigate', attrs: { 'data-view': 'import' }, variant: 'primary' }],
          extraClass: 'empty-state--grid-full'
        });
      } else {
        const currentFilter = this.currentDashboardSubjectFilter || 'all';
        const displayDecks = currentFilter === 'all'
          ? decks.slice(0, 6)
          : decks.filter(d => (d.subjectId || 'subj_unassigned') === currentFilter);

        if (displayDecks.length === 0) {
          grid.innerHTML = this.renderEmptyState({
            icon: 'folder',
            title: 'Chưa có bộ câu hỏi nào thuộc môn này',
            desc: 'Chuyển về tất cả môn hoặc thêm bộ câu hỏi mới vào môn này.',
            actions: [{ label: 'Xem tất cả môn', action: 'filter-dashboard-decks', attrs: { 'data-subject-id': 'all' }, variant: 'secondary btn-sm' }],
            compact: true,
            extraClass: 'empty-state--grid-full'
          });
        } else {
          let html = '';
          for (const deck of displayDecks) {
            const stat = cardsByDeckMap.get(deck.id) || { count: 0, due: 0 };
            const subj = subjectsMap[deck.subjectId] || subjectsMap['subj_unassigned'] || { name: 'Chưa phân loại', icon: 'book', color: '#a855f7' };
            html += this._createDeckCardHtml(deck, stat.count, stat.due, subj);
          }
          grid.innerHTML = html;
        }
      }
    }
    this.observeUnrevealedItems();
    if (seq === this._renderSeq.dashboard) {
      if (this._viewRendered) this._viewRendered.dashboard = true;
      if (this._renderedViewRevision) this._renderedViewRevision.dashboard = startRev;
    }
  },

  _createDeckCardHtml(deck, totalCards, dueCards, subject = null, options = {}) {
    const subjName = subject?.name || 'Chưa phân loại';
    const hasDesc = deck.description && deck.description.trim() && deck.description.trim() !== 'Không có mô tả';
    const safeDeckIdAttr = this._escapeHtml(deck.id);
    return `
      <div class="deck-card" data-deck-id="${safeDeckIdAttr}">
        <div>
          <div class="deck-header">
            <h3 class="deck-name">${this._escapeHtml(deck.name)}</h3>
            <div class="dashboard-deck-actions">
              <span class="deck-subject-badge"><span class="deck-subject-icon">${this.renderSubjectIcon(subject?.icon)}</span> <span class="deck-subject-name">${this._escapeHtml(subjName)}</span></span>
              ${options.showDelete ? `
                <button class="icon-btn deck-delete-btn" title="Xóa bộ thẻ" data-action="confirm-delete-deck" data-stop-propagation="true" data-deck-id="${safeDeckIdAttr}" aria-label="Xóa bộ thẻ">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              ` : ''}
            </div>
          </div>
          ${hasDesc ? `<p class="deck-desc">${this._escapeHtml(deck.description)}</p>` : ''}
        </div>
        <div>
          <div class="deck-meta">
            <span><strong>${totalCards}</strong> câu hỏi</span>
            <span class="deck-meta-dot">•</span>
            <span class="${dueCards > 0 ? 'due-highlight' : ''}"><strong>${dueCards}</strong> cần ôn</span>
          </div>
          <div class="deck-actions">
            <button class="btn btn-primary btn-deck-study" data-action="start-session" data-deck-id="${safeDeckIdAttr}" data-mode="srs">
              Ôn tập
            </button>
            <button class="btn btn-secondary" data-action="start-session" data-deck-id="${safeDeckIdAttr}" data-mode="flashcard">
              Lật thẻ
            </button>
            <button class="btn btn-secondary" data-action="open-exam-modal" data-deck-id="${safeDeckIdAttr}">
              Thi thử
            </button>
            <button type="button" class="btn btn-secondary" data-action="open-topic-picker" data-deck-id="${safeDeckIdAttr}">Theo chương</button>
            <button class="btn btn-secondary" data-action="open-add-card" data-deck-id="${safeDeckIdAttr}">
              Thêm câu
            </button>
            <button class="btn btn-secondary" title="Đặt lại tiến trình học về ban đầu" data-action="confirm-reset-deck" data-deck-id="${safeDeckIdAttr}">
              Đặt lại
            </button>
          </div>
        </div>
      </div>
    `;
  }
};
