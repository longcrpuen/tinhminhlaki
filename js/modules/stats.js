const SESSION_MODE_LABELS = {
  srs: 'Ôn tập',
  cram: 'Ôn gấp',
  sprint: 'Nước rút',
  topic: 'Theo chương',
  mistakes: 'Câu sai',
  flashcard: 'Lật thẻ',
  exam: 'Thi thử',
  bank: 'Ngân hàng'
};

export function mergeTrendSessions(studyHistory = [], examHistory = [], options = {}) {
  const tab = options?.tab === 'exam' ? 'exam' : 'all';
  const requestedDeckId = (options?.deckId && options.deckId !== 'all') ? String(options.deckId) : 'all';
  const decksById = new Map();
  (Array.isArray(options?.decks) ? options.decks : []).forEach((d) => {
    if (d && d.id !== undefined && d.id !== null) decksById.set(String(d.id), d);
  });

  const combined = [];
  const seenIds = new Set();
  const examFingerprints = [];
  let seqOrder = 0;

  (Array.isArray(studyHistory) ? studyHistory : []).forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const total = Math.floor(Number(item.total));
    if (!Number.isFinite(total) || total < 1) return;
    const correct = Math.max(0, Math.min(total, Math.floor(Number(item.correct) || 0)));
    const rawPct = (item.accuracyPct !== null && item.accuracyPct !== undefined && item.accuracyPct !== '')
      ? Number(item.accuracyPct)
      : Math.round((correct / total) * 100);
    if (!Number.isFinite(rawPct)) return;
    const pct = Math.max(0, Math.min(100, Math.round(rawPct)));
    const ts = Number.isFinite(Number(item.ts)) ? Number(item.ts) : 0;
    const mode = SESSION_MODE_LABELS[item.mode] ? item.mode : 'srs';
    const rawDeckId = (item.deckId !== null && item.deckId !== undefined) ? String(item.deckId).trim() : '';
    const deckId = (rawDeckId && rawDeckId !== 'all') ? rawDeckId : null;
    const deckName = String(item.deckName ?? '').trim()
      || (deckId ? decksById.get(deckId)?.name : '')
      || String(item.subjectName ?? '').trim()
      || (mode === 'exam' ? 'Bài thi thử' : 'Phiên ôn tập');
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (id && seenIds.has(id)) return;
    if (id) seenIds.add(id);
    if (mode === 'exam') {
      examFingerprints.push({ ts, deckId: deckId || '', pct });
    }
    combined.push({
      id: id || `study_${seqOrder}`,
      ts,
      mode,
      modeLabel: SESSION_MODE_LABELS[mode] || 'Ôn tập',
      deckId,
      deckName,
      correct,
      total,
      pct,
      order: seqOrder++
    });
  });

  (Array.isArray(examHistory) ? examHistory : []).forEach((item) => {
    if (!item || typeof item !== 'object') return;
    if (item.scorePct === null || item.scorePct === undefined || item.scorePct === '' || !Number.isFinite(Number(item.scorePct))) {
      return;
    }
    const pct = Math.max(0, Math.min(100, Math.round(Number(item.scorePct))));
    const ts = Number.isFinite(Number(item.timestamp)) ? Number(item.timestamp) : 0;
    const rawDeckId = (item.deckId !== null && item.deckId !== undefined) ? String(item.deckId).trim() : '';
    const deckId = (rawDeckId && rawDeckId !== 'all') ? rawDeckId : null;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (id && seenIds.has(id)) return;
    const isDuplicateExam = examFingerprints.some((fp) =>
      Math.abs(fp.ts - ts) <= 2000 && fp.deckId === (deckId || '') && fp.pct === pct
    );
    if (isDuplicateExam) return;
    if (id) seenIds.add(id);
    examFingerprints.push({ ts, deckId: deckId || '', pct });

    const deckName = (deckId ? decksById.get(deckId)?.name : '')
      || String(item.title ?? '').trim()
      || 'Bài thi thử';
    const correct = Number.isFinite(Number(item.correct)) ? Number(item.correct) : null;
    const total = Number.isFinite(Number(item.total)) ? Number(item.total) : null;
    combined.push({
      id: id || `exam_${seqOrder}`,
      ts,
      mode: 'exam',
      modeLabel: SESSION_MODE_LABELS.exam,
      deckId,
      deckName,
      correct,
      total,
      pct,
      order: seqOrder++
    });
  });

  const tabFiltered = tab === 'exam' ? combined.filter((s) => s.mode === 'exam') : combined;
  const deckMap = new Map();
  tabFiltered.forEach((s) => {
    if (!s.deckId) return;
    if (!deckMap.has(s.deckId)) {
      deckMap.set(s.deckId, decksById.get(s.deckId)?.name || s.deckName);
    }
  });
  const deckOptions = Array.from(deckMap.entries())
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const activeDeckId = (requestedDeckId !== 'all' && deckMap.has(requestedDeckId)) ? requestedDeckId : 'all';
  const deckFiltered = activeDeckId === 'all'
    ? tabFiltered
    : tabFiltered.filter((s) => s.deckId === activeDeckId);

  deckFiltered.sort((a, b) => (a.ts - b.ts) || (a.order - b.order));
  return {
    points: deckFiltered.slice(-15),
    recent5: deckFiltered.slice(-5).reverse(),
    totalMatched: deckFiltered.length,
    deckOptions,
    activeDeckId
  };
}

export function computeDeckPerformanceRows(decks = [], subjects = [], cards = [], studyHistory = []) {
  const subjectNameById = new Map();
  (Array.isArray(subjects) ? subjects : []).forEach((s) => {
    if (s && s.id !== undefined && s.id !== null) {
      subjectNameById.set(String(s.id), String(s.name || 'Chưa phân loại'));
    }
  });

  const bucketMap = new Map();
  (Array.isArray(decks) ? decks : []).forEach((d) => {
    if (!d || d.id === undefined || d.id === null) return;
    const deckId = String(d.id);
    const subjectId = d.subjectId ? String(d.subjectId) : 'subj_unassigned';
    bucketMap.set(deckId, {
      deckId,
      deckName: String(d.name || 'Bộ thẻ'),
      subjectId,
      subjectName: subjectNameById.get(subjectId) || 'Chưa phân loại',
      totalCards: 0,
      studiedCards: 0,
      correctSum: 0,
      incorrectSum: 0,
      completedSessions: 0,
      sessionAccSum: 0,
      latestSessionPct: null,
      latestSessionTs: null
    });
  });

  (Array.isArray(cards) ? cards : []).forEach((c) => {
    if (!c || c.deckId === undefined || c.deckId === null) return;
    const row = bucketMap.get(String(c.deckId));
    if (!row) return;
    row.totalCards += 1;
    if ((c.stats?.reviewsCount || 0) > 0 || (c.srs?.state && c.srs.state !== 'new')) {
      row.studiedCards += 1;
    }
    row.correctSum += (c.stats?.correctCount || 0);
    row.incorrectSum += (c.stats?.incorrectCount || 0);
  });

  (Array.isArray(studyHistory) ? studyHistory : []).forEach((s) => {
    if (!s || !s.deckId) return;
    const row = bucketMap.get(String(s.deckId));
    if (!row) return;
    const total = Number(s.total) || 0;
    if (total < 1) return;
    const pct = (s.accuracyPct !== null && s.accuracyPct !== undefined && s.accuracyPct !== '' && Number.isFinite(Number(s.accuracyPct)))
      ? Math.max(0, Math.min(100, Math.round(Number(s.accuracyPct))))
      : Math.max(0, Math.min(100, Math.round((Math.max(0, Number(s.correct) || 0) / total) * 100)));
    const ts = Number.isFinite(Number(s.ts)) ? Number(s.ts) : 0;
    row.completedSessions += 1;
    row.sessionAccSum += pct;
    if (row.latestSessionTs === null || ts > row.latestSessionTs) {
      row.latestSessionTs = ts;
      row.latestSessionPct = pct;
    }
  });

  const rows = [];
  for (const row of bucketMap.values()) {
    if (row.totalCards === 0 && row.completedSessions === 0) continue;
    const attempts = row.correctSum + row.incorrectSum;
    const avgAccuracyPct = attempts > 0
      ? Math.round((row.correctSum / attempts) * 100)
      : (row.completedSessions > 0 ? Math.round(row.sessionAccSum / row.completedSessions) : null);
    rows.push({
      deckId: row.deckId,
      deckName: row.deckName,
      subjectId: row.subjectId,
      subjectName: row.subjectName,
      totalCards: row.totalCards,
      studiedCards: row.studiedCards,
      completedSessions: row.completedSessions,
      avgAccuracyPct,
      latestSessionPct: row.latestSessionPct,
      latestSessionTs: row.latestSessionTs
    });
  }

  rows.sort((a, b) => (
    ((b.latestSessionTs || 0) - (a.latestSessionTs || 0)) ||
    (b.completedSessions - a.completedSessions) ||
    (b.studiedCards - a.studiedCards) ||
    (b.totalCards - a.totalCards) ||
    a.deckName.localeCompare(b.deckName, 'vi')
  ));
  return rows;
}

export const statsModule = {
  mergeTrendSessions,
  computeDeckPerformanceRows,
  async renderStatsView() {
    if (!this._renderSeq) this._renderSeq = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    const seq = ++this._renderSeq.stats;
    const startRev = (typeof db !== 'undefined' && db && db.revision) ? db.revision : 1;

    const nowDate = new Date();
    const oneYearAgoTs = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate() - 365,
      0, 0, 0, 0
    ).getTime();

    const [allCards, logs, allLogStats, streak, subjects, decks, dailyGoal, examHistory, studyHistory] = await Promise.all([
      db.getAllCards(),
      typeof db.getLogsSince === 'function' ? db.getLogsSince(oneYearAgoTs) : db.getRecentLogs(2000),
      typeof db.getAllLogStats === 'function' ? db.getAllLogStats() : Promise.resolve(null),
      db.getMeta('streak', { count: 0, history: [] }),
      db.getAllSubjects(),
      db.getAllDecks(),
      db.getMeta('dailyGoal', 20),
      db.getMeta('exam_history', []),
      typeof db.getStudyHistory === 'function' ? db.getStudyHistory(100) : db.getMeta('study_history', [])
    ]);
    if (seq !== this._renderSeq.stats) return;

    const hasLifetimeStats = Boolean(allLogStats && Number.isFinite(allLogStats.totalReviews));
    let states = null;
    let accPct = 0;
    let totalReviews = hasLifetimeStats ? allLogStats.totalReviews : logs.length;
    let statsWorkerRes = null;

    if (typeof PERF_CONFIG !== 'undefined' && PERF_CONFIG.USE_WEB_WORKER) {
      try {
        const lightCards = new Array(allCards.length);
        for (let i = 0; i < allCards.length; i++) {
          const c = allCards[i];
          lightCards[i] = {
            id: c.id,
            topic: c.topic,
            tag: c.tag,
            subjectId: c.subjectId,
            srs: c.srs ? {
              state: c.srs.state,
              dueDate: c.srs.dueDate,
              suspended: Boolean(c.srs.suspended)
            } : null,
            stats: c.stats ? {
              reviewsCount: c.stats.reviewsCount || 0,
              correctCount: c.stats.correctCount || 0,
              incorrectCount: c.stats.incorrectCount || 0
            } : null
          };
        }
        const lightLogs = new Array(logs.length);
        for (let i = 0; i < logs.length; i++) {
          const l = logs[i];
          lightLogs[i] = {
            timestamp: l.timestamp,
            isCorrect: l.isCorrect,
            cardId: l.cardId,
            rating: l.rating,
            prevState: l.prevState,
            cramMode: l.cramMode,
            mode: l.mode
          };
        }
        statsWorkerRes = await this.callWorker('COMPUTE_STATS', {
          cards: lightCards,
          logs: lightLogs,
          allLogStats
        });
        if (seq !== this._renderSeq.stats) return;
        if (statsWorkerRes && statsWorkerRes.states) {
          states = statsWorkerRes.states;
          accPct = statsWorkerRes.accPct;
          totalReviews = statsWorkerRes.totalReviews;
        }
      } catch (err) {
        console.warn('[WebWorker] Stats worker error, falling back:', err);
      }
    }

    if (!states) {
      if (typeof this.computeStatsData === 'function') {
        const fallback = this.computeStatsData(allCards, logs, allLogStats);
        states = fallback.states;
        accPct = fallback.accPct;
        totalReviews = fallback.totalReviews;
        statsWorkerRes = fallback;
      } else {
        states = { new: 0, learning: 0, review: 0, mastered: 0 };
        allCards.forEach(c => {
          const s = c.srs?.state || 'new';
          states[s] = (states[s] || 0) + 1;
        });
        const correctReviews = logs.filter(l => l.isCorrect).length;
        accPct = totalReviews > 0 ? Math.round((correctReviews / totalReviews) * 100) : 0;
      }
    }

    if (hasLifetimeStats) {
      totalReviews = allLogStats.totalReviews;
      const lifetimeCorrect = Number.isFinite(allLogStats.correctReviews) ? allLogStats.correctReviews : 0;
      accPct = totalReviews > 0 ? Math.round((lifetimeCorrect / totalReviews) * 100) : 0;
    }

    const totalBreakdown = (states.new || 0) + (states.learning || 0) + (states.review || 0) + (states.mastered || 0);
    const pctNew = totalBreakdown > 0 ? Math.round(((states.new || 0) / totalBreakdown) * 100) : 0;
    const pctLearning = totalBreakdown > 0 ? Math.round(((states.learning || 0) / totalBreakdown) * 100) : 0;
    const pctReview = totalBreakdown > 0 ? Math.round(((states.review || 0) / totalBreakdown) * 100) : 0;
    const pctMastered = totalBreakdown > 0 ? Math.max(0, 100 - pctNew - pctLearning - pctReview) : 0;

    const elNew = document.getElementById('stat-breakdown-new');
    const elLearning = document.getElementById('stat-breakdown-learning');
    const elReview = document.getElementById('stat-breakdown-review');
    const elMastered = document.getElementById('stat-breakdown-mastered');
    if (elNew) elNew.textContent = states.new;
    if (elLearning) elLearning.textContent = states.learning;
    if (elReview) elReview.textContent = states.review;
    if (elMastered) elMastered.textContent = states.mastered;

    const badgeNew = document.getElementById('stat-pct-new');
    const badgeLearning = document.getElementById('stat-pct-learning');
    const badgeReview = document.getElementById('stat-pct-review');
    const badgeMastered = document.getElementById('stat-pct-mastered');
    if (badgeNew) badgeNew.textContent = `${pctNew}%`;
    if (badgeLearning) badgeLearning.textContent = `${pctLearning}%`;
    if (badgeReview) badgeReview.textContent = `${pctReview}%`;
    if (badgeMastered) badgeMastered.textContent = `${pctMastered}%`;

    const barNew = document.getElementById('sm2-bar-new');
    const barLearning = document.getElementById('sm2-bar-learning');
    const barReview = document.getElementById('sm2-bar-review');
    const barMastered = document.getElementById('sm2-bar-mastered');
    if (barNew) barNew.style.width = `${pctNew}%`;
    if (barLearning) barLearning.style.width = `${pctLearning}%`;
    if (barReview) barReview.style.width = `${pctReview}%`;
    if (barMastered) barMastered.style.width = `${pctMastered}%`;

    const forecast = Array.isArray(statsWorkerRes?.forecast)
      ? statsWorkerRes.forecast
      : this.computeReviewForecast(allCards);
    const trueRetention = (statsWorkerRes?.trueRetention && typeof statsWorkerRes.trueRetention === 'object')
      ? statsWorkerRes.trueRetention
      : this.computeTrueRetention(allCards, logs);

    const elAccPct = document.getElementById('stat-acc-pct');
    if (elAccPct) elAccPct.textContent = `${accPct}%`;
    const elTrueRetPct = document.getElementById('stat-true-retention-pct');
    if (elTrueRetPct) {
      elTrueRetPct.textContent = trueRetention.pct === null ? '—' : `${trueRetention.pct}%`;
    }
    const elTrueRetLabel = document.getElementById('stat-true-retention-label');
    if (elTrueRetLabel) {
      elTrueRetLabel.textContent = `Ghi nhớ thực (${trueRetention.total} lượt)`;
    }
    const elTotalReviews = document.getElementById('stat-total-reviews');
    if (elTotalReviews) elTotalReviews.textContent = totalReviews;
    const elViewStreak = document.getElementById('stat-view-streak');
    if (elViewStreak) elViewStreak.textContent = `${streak.count} ngày`;

    const safeExamHistory = Array.isArray(examHistory) ? examHistory : [];
    const safeStudyHistory = Array.isArray(studyHistory) ? studyHistory : [];
    const safeDecks = Array.isArray(decks) ? decks : [];
    this._statsTrendCache = {
      examHistory: safeExamHistory,
      studyHistory: safeStudyHistory,
      decks: safeDecks
    };

    this.renderReviewForecast(forecast);
    this.renderExamScoreTrend(safeExamHistory, safeStudyHistory, { decks: safeDecks });

    const logList = document.getElementById('stats-recent-logs');
    if (logList) {
      if (logs.length === 0) {
        logList.innerHTML = this.renderEmptyState({
          icon: 'clock',
          title: 'Chưa có lịch sử học tập',
          desc: 'Hoàn thành phiên ôn tập đầu tiên để ghi nhận tiến độ.',
          actions: [{ label: 'Bắt đầu ôn tập', action: 'navigate', attrs: { 'data-view': 'dashboard' }, variant: 'secondary btn-sm' }],
          compact: true
        });
      } else {
        let html = '';
        logs.slice(0, 15).forEach(l => {
          const d = new Date(l.timestamp).toLocaleDateString('vi-VN', {
            hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit'
          });
          const badge = l.isCorrect
            ? '<span class="stats-status-pass">✓ Đúng</span>'
            : '<span class="stats-status-fail">✗ Sai</span>';
          html += `
            <div class="stats-log-row">
              <span>${this._escapeHtml(d)} (${this._escapeHtml(l.mode || 'quiz')})</span>
              <span>${badge}</span>
            </div>
          `;
        });
        logList.innerHTML = html;
      }
    }

    await this.renderContributionHeatmap(statsWorkerRes?.heatmapMap || null, dailyGoal);
    if (seq !== this._renderSeq.stats) return;
    this.renderDeckPerformanceList?.(safeDecks, subjects, allCards, safeStudyHistory);
    await this.renderSubjectPerformanceTable(allCards, {
      subjects,
      decks: safeDecks,
      subjectStats: statsWorkerRes?.subjectStats || null
    });
    if (typeof this.setStatsBreakdownTab === 'function') {
      this.setStatsBreakdownTab(this._statsBreakdownTab || 'deck');
    }
    if (seq !== this._renderSeq.stats) return;
    await this.renderTopicPerformanceTable(allCards, statsWorkerRes?.topicStats || null);
    if (seq !== this._renderSeq.stats) return;
    this.observeUnrevealedItems();
    if (seq === this._renderSeq.stats) {
      if (this._viewRendered) this._viewRendered.stats = true;
      if (this._renderedViewRevision) this._renderedViewRevision.stats = startRev;
    }
  },

  _esc(str) {
    if (typeof this._escapeHtml === 'function') return this._escapeHtml(str);
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  },

  computeReviewForecast(cards = [], nowMs = Date.now()) {
    const now = (typeof nowMs === 'number' && Number.isFinite(nowMs)) ? nowMs : Date.now();
    const dNow = new Date(now);
    const studyDayOffset = dNow.getHours() < 4 ? -1 : 0;
    const baseY = dNow.getFullYear();
    const baseM = dNow.getMonth();
    const baseD = dNow.getDate() + studyDayOffset;
    const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const boundaries = new Array(15);
    const forecast = new Array(14);
    for (let k = 0; k <= 14; k++) {
      boundaries[k] = new Date(baseY, baseM, baseD + k, 4, 0, 0, 0).getTime();
    }
    for (let k = 0; k < 14; k++) {
      const dt = new Date(boundaries[k]);
      const dateKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const dateShort = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const dayOfWeek = WEEKDAYS[dt.getDay()];
      forecast[k] = {
        dayOffset: k,
        dateKey,
        dayOfWeek,
        dateShort,
        label: k === 0 ? 'Nay' : (k < 7 ? dayOfWeek : dateShort),
        count: 0,
        overdue: 0
      };
    }

    const list = Array.isArray(cards) ? cards : [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c || !c.srs) continue;
      const s = c.srs.state || 'new';
      if (c.srs.suspended || s === 'new') continue;
      const dueDate = c.srs.dueDate;
      if (typeof dueDate !== 'number' || !Number.isFinite(dueDate)) continue;
      if (dueDate < boundaries[1]) {
        forecast[0].count++;
        if (dueDate <= now) forecast[0].overdue++;
      } else if (dueDate < boundaries[14]) {
        for (let k = 1; k < 14; k++) {
          if (dueDate >= boundaries[k] && dueDate < boundaries[k + 1]) {
            forecast[k].count++;
            break;
          }
        }
      }
    }
    return forecast;
  },

  computeTrueRetention(cards = [], logs = []) {
    const graduatedCardIds = new Set();
    const cardList = Array.isArray(cards) ? cards : [];
    for (let i = 0; i < cardList.length; i++) {
      const c = cardList[i];
      const s = c?.srs?.state || 'new';
      if (c && c.id !== undefined && c.id !== null && (s === 'review' || s === 'mastered')) {
        graduatedCardIds.add(c.id);
      }
    }

    let total = 0;
    let passed = 0;
    const logList = Array.isArray(logs) ? logs : [];
    for (let i = 0; i < logList.length; i++) {
      const l = logList[i];
      if (!l) continue;
      if (l.cramMode === true || l.mode === 'cram' || l.mode === 'exam') continue;
      const hasPrevState = typeof l.prevState === 'string' && l.prevState.length > 0;
      const isGraduated = hasPrevState
        ? (l.prevState === 'review' || l.prevState === 'mastered')
        : (l.cardId !== undefined && l.cardId !== null && graduatedCardIds.has(l.cardId));
      if (!isGraduated) continue;
      total++;
      const ok = (typeof l.rating === 'number' && Number.isFinite(l.rating))
        ? l.rating >= 2
        : Boolean(l.isCorrect);
      if (ok) passed++;
    }

    return {
      pct: total > 0 ? Math.round((passed / total) * 100) : null,
      total,
      passed
    };
  },

  computeHeatmapLevel(count, dailyGoal = 20) {
    const cnt = Math.max(0, Number(count) || 0);
    if (cnt === 0) return 0;
    const goal = Math.max(4, Number(dailyGoal) || 20);
    if (cnt >= goal) return 4;
    if (cnt >= Math.max(3, Math.ceil(goal * 0.60))) return 3;
    if (cnt >= Math.max(2, Math.ceil(goal * 0.25))) return 2;
    return 1;
  },

  renderReviewForecast(forecast = []) {
    const container = document.getElementById('stats-forecast-chart');
    const summaryEl = document.getElementById('stats-forecast-summary');
    if (!container) return;

    const list = Array.isArray(forecast) ? forecast : [];
    let total = 0;
    let peak = 0;
    for (let i = 0; i < list.length; i++) {
      const cnt = Math.max(0, Number(list[i]?.count) || 0);
      total += cnt;
      if (cnt > peak) peak = cnt;
    }

    if (summaryEl) {
      summaryEl.textContent = `Tổng 14 ngày: ${total} thẻ · Đỉnh: ${peak} thẻ`;
    }

    if (total === 0) {
      if (typeof this.renderEmptyState === 'function') {
        container.innerHTML = this.renderEmptyState({
          icon: 'chart',
          title: 'Chưa có lịch ôn trong 14 ngày tới',
          desc: 'Ôn tập thẻ mới hoặc thẻ đến hạn để hệ thống lập lịch dự báo.',
          compact: true
        });
      } else {
        container.innerHTML = '<div class="stats-chart-empty">Chưa có lịch ôn trong 14 ngày tới.</div>';
      }
      return;
    }

    let barsHtml = '<div class="forecast-bars" role="img" aria-label="Biểu đồ dự báo 14 ngày ôn tập">';
    for (let i = 0; i < list.length; i++) {
      const d = list[i] || {};
      const cnt = Math.max(0, Number(d.count) || 0);
      const pct = peak > 0 ? (cnt > 0 ? Math.max(8, Math.round((cnt / peak) * 100)) : 0) : 0;
      const isToday = i === 0;
      const isPeak = cnt > 0 && cnt === peak;
      const dayTitle = d.dayOffset === 0 ? 'Hôm nay' : (d.dayOfWeek || '');
      const overdueNote = d.overdue > 0 ? ` (${d.overdue} quá hạn)` : '';
      const tip = `${dayTitle} ${d.dateShort || d.dateKey || ''}: ${cnt} thẻ${overdueNote}`.trim();
      barsHtml += `
        <div class="forecast-col${isToday ? ' is-today' : ''}${isPeak ? ' is-peak' : ''}" title="${this._esc(tip)}">
          <span class="forecast-count">${cnt > 0 ? cnt : ''}</span>
          <div class="forecast-bar-track">
            <div class="forecast-bar-fill" data-height-pct="${pct}"></div>
          </div>
          <span class="forecast-day">${this._esc(d.label || d.dateShort || '')}</span>
        </div>
      `;
    }
    barsHtml += '</div>';
    container.innerHTML = barsHtml;
    if (typeof container.querySelectorAll === 'function') {
      container.querySelectorAll('.forecast-bar-fill[data-height-pct]').forEach((bar) => {
        if (bar && bar.style) bar.style.height = `${bar.dataset?.heightPct ?? '0'}%`;
      });
    }
  },

  setStatsTrendTab(tab = 'all') {
    this._statsTrendTab = tab === 'exam' ? 'exam' : 'all';
    if (this._statsTrendCache) {
      this.renderExamScoreTrend(
        this._statsTrendCache.examHistory,
        this._statsTrendCache.studyHistory,
        { decks: this._statsTrendCache.decks, tab: this._statsTrendTab, deckId: this._statsTrendDeckFilter || 'all' }
      );
    }
  },

  setStatsTrendDeckFilter(deckId = 'all') {
    this._statsTrendDeckFilter = deckId && deckId !== 'all' ? String(deckId) : 'all';
    if (this._statsTrendCache) {
      this.renderExamScoreTrend(
        this._statsTrendCache.examHistory,
        this._statsTrendCache.studyHistory,
        { decks: this._statsTrendCache.decks, tab: this._statsTrendTab || 'all', deckId: this._statsTrendDeckFilter }
      );
    }
  },

  setStatsBreakdownTab(tab = 'deck') {
    const activeTab = tab === 'subject' ? 'subject' : 'deck';
    this._statsBreakdownTab = activeTab;
    const deckTab = document.getElementById('stats-breakdown-tab-deck');
    const subjTab = document.getElementById('stats-breakdown-tab-subject');
    const deckPanel = document.getElementById('stats-panel-deck');
    const subjPanel = document.getElementById('stats-panel-subject');
    if (deckTab) {
      deckTab.classList.toggle('active', activeTab === 'deck');
      deckTab.setAttribute?.('aria-selected', activeTab === 'deck' ? 'true' : 'false');
    }
    if (subjTab) {
      subjTab.classList.toggle('active', activeTab === 'subject');
      subjTab.setAttribute?.('aria-selected', activeTab === 'subject' ? 'true' : 'false');
    }
    if (deckPanel) deckPanel.hidden = activeTab !== 'deck';
    if (subjPanel) subjPanel.hidden = activeTab !== 'subject';
  },

  renderExamScoreTrend(examHistory = [], studyHistory = undefined, options = {}) {
    const container = document.getElementById('stats-exam-trend');
    const summaryEl = document.getElementById('stats-exam-trend-summary');
    if (!container) return;

    const legacyExamOnly = studyHistory === undefined;
    const activeTab = legacyExamOnly ? 'exam' : (options?.tab || this._statsTrendTab || 'all');
    const requestedDeck = legacyExamOnly ? 'all' : (options?.deckId ?? this._statsTrendDeckFilter ?? 'all');
    const merged = mergeTrendSessions(
      legacyExamOnly ? [] : (Array.isArray(studyHistory) ? studyHistory : []),
      Array.isArray(examHistory) ? examHistory : [],
      { tab: activeTab, deckId: requestedDeck, decks: options?.decks || this._statsTrendCache?.decks || [] }
    );
    if (!legacyExamOnly) {
      this._statsTrendTab = activeTab;
      this._statsTrendDeckFilter = merged.activeDeckId;
    }

    const tabAllEl = document.getElementById('stats-trend-tab-all');
    const tabExamEl = document.getElementById('stats-trend-tab-exam');
    if (tabAllEl) {
      tabAllEl.classList.toggle('active', activeTab === 'all');
      tabAllEl.setAttribute?.('aria-selected', activeTab === 'all' ? 'true' : 'false');
    }
    if (tabExamEl) {
      tabExamEl.classList.toggle('active', activeTab === 'exam');
      tabExamEl.setAttribute?.('aria-selected', activeTab === 'exam' ? 'true' : 'false');
    }

    const deckSelect = document.getElementById('stats-trend-deck-filter');
    const deckWrap = document.getElementById('stats-trend-deck-dropdown-wrap');
    const deckLabel = document.getElementById('stats-trend-deck-dropdown-label');
    const deckMenu = document.getElementById('stats-trend-deck-dropdown-menu');
    const showFilter = !legacyExamOnly && merged.deckOptions.length >= 2;

    if (deckSelect) {
      deckSelect.hidden = !showFilter;
      if (showFilter) {
        let optHtml = '<option value="all">Tất cả bộ thẻ</option>';
        merged.deckOptions.forEach((opt) => {
          const sel = opt.id === merged.activeDeckId ? ' selected' : '';
          optHtml += `<option value="${this._esc(opt.id)}"${sel}>${this._esc(opt.name)}</option>`;
        });
        deckSelect.innerHTML = optHtml;
        deckSelect.value = merged.activeDeckId;
      } else {
        deckSelect.innerHTML = '<option value="all">Tất cả bộ thẻ</option>';
        deckSelect.value = 'all';
      }
    }

    if (deckWrap) {
      deckWrap.hidden = !showFilter;
      if (!showFilter) {
        deckWrap.classList.remove('open', 'dropup', 'align-right');
        const trigger = typeof deckWrap.querySelector === 'function'
          ? deckWrap.querySelector('.cyber-dropdown-trigger')
          : null;
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
        if (typeof deckWrap.closest === 'function') {
          const parentControls = deckWrap.closest('.stats-trend-controls');
          if (parentControls) parentControls.classList.remove('has-open-dropdown');
          const parentCard = deckWrap.closest('.quiz-card');
          if (parentCard) parentCard.classList.remove('has-open-dropdown');
        }
      }
    }

    const activeDeckOpt = showFilter
      ? merged.deckOptions.find((opt) => opt.id === merged.activeDeckId)
      : null;
    if (deckLabel) {
      deckLabel.textContent = activeDeckOpt ? activeDeckOpt.name : 'Tất cả bộ thẻ';
    }
    if (deckMenu) {
      if (showFilter) {
        let menuHtml = `
          <button type="button" class="cyber-dropdown-item ${merged.activeDeckId === 'all' ? 'active' : ''}" data-action="select-stats-trend-deck" data-deck-id="all">
            <span>Tất cả bộ thẻ</span>
          </button>
        `;
        merged.deckOptions.forEach((opt) => {
          const isActive = opt.id === merged.activeDeckId;
          const escapedName = this._esc(opt.name);
          const escapedId = this._esc(opt.id);
          menuHtml += `
            <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" title="${escapedName}" data-action="select-stats-trend-deck" data-deck-id="${escapedId}">
              <span>${escapedName}</span>
            </button>
          `;
        });
        deckMenu.innerHTML = menuHtml;
      } else {
        deckMenu.innerHTML = `
          <button type="button" class="cyber-dropdown-item active" data-action="select-stats-trend-deck" data-deck-id="all">
            <span>Tất cả bộ thẻ</span>
          </button>
        `;
      }
    }

    const valid = merged.points;
    if (valid.length === 0) {
      if (summaryEl) {
        summaryEl.textContent = activeTab === 'exam' ? 'Chưa có bài thi thử' : 'Chưa có phiên hoàn thành';
      }
      if (typeof this.renderEmptyState === 'function') {
        container.innerHTML = this.renderEmptyState({
          icon: 'chart',
          title: activeTab === 'exam' ? 'Chưa có dữ liệu thi thử' : 'Chưa có phiên học hoàn thành',
          desc: activeTab === 'exam'
            ? 'Hoàn thành một bài thi thử để theo dõi xu hướng điểm số.'
            : 'Hoàn thành một phiên ôn tập hoặc thi thử để theo dõi xu hướng điểm.',
          compact: true
        });
      } else {
        container.innerHTML = `<div class="stats-chart-empty">${activeTab === 'exam' ? 'Chưa có dữ liệu thi thử.' : 'Chưa có phiên học hoàn thành.'}</div>`;
      }
      return;
    }

    const scores = valid.map((item) => item.pct);
    const avgScore = Math.round(scores.reduce((acc, s) => acc + s, 0) / scores.length);
    const bestScore = Math.max(...scores);
    const latestScore = scores[scores.length - 1];

    if (summaryEl) {
      const unitLabel = activeTab === 'exam' ? 'bài' : 'phiên';
      summaryEl.textContent = `Trung bình: ${avgScore}% · Cao nhất: ${bestScore}% (${valid.length} ${unitLabel})`;
    }

    const svgW = 600;
    const svgH = 180;
    const left = 42;
    const right = 582;
    const top = 22;
    const bottom = 148;
    const plotW = right - left;
    const plotH = bottom - top;
    const barW = Math.max(10, Math.min(24, Math.floor(plotW / Math.max(valid.length * 1.8, 6))));

    const formatShortDate = (ts) => {
      if (!ts) return '';
      const dt = new Date(ts);
      if (Number.isNaN(dt.getTime())) return '';
      return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
    };

    const points = valid.map((item, idx) => {
      const pct = scores[idx];
      const x = valid.length === 1
        ? left + plotW / 2
        : left + (idx / (valid.length - 1)) * plotW;
      const y = bottom - (pct / 100) * plotH;
      const dateStr = formatShortDate(item.ts);
      const ratioStr = (Number.isFinite(item.correct) && Number.isFinite(item.total))
        ? ` (${item.correct}/${item.total})`
        : '';
      const modeTag = activeTab === 'all' && item.modeLabel ? ` · ${item.modeLabel}` : '';
      const title = `${item.deckName}${modeTag}${dateStr ? ` (${dateStr})` : ''}: ${pct}%${ratioStr}`;
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, pct, dateStr, title };
    });

    const gridLines = [0, 50, 100].map((val) => {
      const gy = Math.round((bottom - (val / 100) * plotH) * 10) / 10;
      return `
        <line class="exam-trend-grid" x1="${left}" y1="${gy}" x2="${right}" y2="${gy}" />
        <text class="exam-trend-axis-label" x="${left - 8}" y="${gy + 3}" text-anchor="end">${val}%</text>
      `;
    }).join('');

    const barsSvg = points.map((p) => {
      const h = Math.max(2, Math.round((bottom - p.y) * 10) / 10);
      const bx = Math.round((p.x - barW / 2) * 10) / 10;
      return `<rect class="exam-trend-bar" x="${bx}" y="${p.y}" width="${barW}" height="${h}" rx="3" />`;
    }).join('');

    const polylineSvg = points.length >= 2
      ? `<polyline class="exam-trend-line" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${points.map((p) => `${p.x},${p.y}`).join(' ')}" />`
      : '';

    const labelStep = valid.length > 9 ? 2 : 1;
    const markersSvg = points.map((p, idx) => {
      const showLabel = idx === 0 || idx === points.length - 1 || idx % labelStep === 0;
      const dateLabel = showLabel && p.dateStr
        ? `<text class="exam-trend-axis-label" x="${p.x}" y="${svgH - 10}" text-anchor="middle">${this._esc(p.dateStr)}</text>`
        : '';
      const valLabel = showLabel
        ? `<text class="exam-trend-val" x="${p.x}" y="${Math.max(12, p.y - 9)}" text-anchor="middle">${p.pct}%</text>`
        : '';
      return `
        <g>
          ${dateLabel}
          ${valLabel}
          <circle class="exam-trend-dot" cx="${p.x}" cy="${p.y}" r="4.5">
            <title>${this._esc(p.title)}</title>
          </circle>
        </g>
      `;
    }).join('');

    const recentRows = merged.recent5.map((s) => {
      const ratioText = (Number.isFinite(s.correct) && Number.isFinite(s.total)) ? `${s.correct}/${s.total}` : '—';
      const toneCls = s.pct >= 80 ? 'is-good' : (s.pct >= 50 ? 'is-warn' : 'is-bad');
      const dateStr = formatShortDate(s.ts) || '—';
      return `
        <div class="stats-recent-session-row">
          <span class="stats-session-name" title="${this._esc(s.deckName)}">${this._esc(s.deckName)}</span>
          <span class="stats-session-meta">
            <span class="stats-session-mode">${this._esc(s.modeLabel)}</span>
            <span class="stats-session-ratio">${ratioText}</span>
            <span class="stats-session-pct ${toneCls}">${s.pct}%</span>
            <span class="stats-session-date">${this._esc(dateStr)}</span>
          </span>
        </div>
      `;
    }).join('');

    const recentHtml = recentRows
      ? `
        <div class="stats-recent-sessions">
          <div class="stats-recent-sessions-head">5 phiên gần nhất</div>
          <div class="stats-recent-sessions-list">${recentRows}</div>
        </div>
      `
      : '';

    container.innerHTML = `
      <div class="exam-trend-meta">
        <span class="exam-trend-pill">Trung bình: <strong>${avgScore}%</strong></span>
        <span class="exam-trend-pill">Cao nhất: <strong>${bestScore}%</strong></span>
        <span class="exam-trend-pill">Gần nhất: <strong>${latestScore}%</strong></span>
      </div>
      <div class="exam-trend-svg-wrap">
        <svg class="exam-trend-svg" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="${activeTab === 'exam' ? 'Xu hướng điểm thi thử' : 'Xu hướng điểm các phiên học'}">
          ${gridLines}
          ${barsSvg}
          ${polylineSvg}
          ${markersSvg}
        </svg>
      </div>
      ${recentHtml}
    `;
  },

  renderDeckPerformanceList(decks = [], subjects = [], cards = [], studyHistory = []) {
    const container = document.getElementById('stats-deck-performance-list');
    if (!container) return;

    const rows = computeDeckPerformanceRows(decks, subjects, cards, studyHistory);
    if (rows.length === 0) {
      if (typeof this.renderEmptyState === 'function') {
        container.innerHTML = this.renderEmptyState({
          icon: 'book',
          title: 'Chưa có dữ liệu bộ thẻ',
          desc: 'Tạo bộ thẻ và hoàn thành phiên học để xem hiệu suất theo từng bộ.',
          compact: true
        });
      } else {
        container.innerHTML = '<div class="stats-chart-empty">Chưa có dữ liệu bộ thẻ.</div>';
      }
      return;
    }

    container.innerHTML = rows.map((row) => {
      const progressPct = row.totalCards > 0 ? Math.min(100, Math.round((row.studiedCards / row.totalCards) * 100)) : 0;
      const accTone = row.avgAccuracyPct === null ? 'is-muted' : (row.avgAccuracyPct >= 80 ? 'is-good' : (row.avgAccuracyPct >= 50 ? 'is-warn' : 'is-bad'));
      const accText = row.avgAccuracyPct === null ? 'Chưa có' : `${row.avgAccuracyPct}%`;
      const sessText = row.completedSessions > 0 ? `${row.completedSessions} lượt` : 'Chưa hoàn thành lượt nào';
      const latestText = row.latestSessionPct !== null ? ` · Gần nhất: ${row.latestSessionPct}%` : '';
      return `
        <div class="stats-deck-row">
          <div class="stats-deck-row-top">
            <div class="stats-deck-row-info">
              <div class="stats-deck-row-name" title="${this._esc(row.deckName)}">${this._esc(row.deckName)}</div>
              <div class="stats-deck-row-subject">${this._esc(row.subjectName)}</div>
            </div>
            <div class="stats-deck-row-scores">
              <span class="stats-deck-acc-pill ${accTone}">${accText}</span>
              ${latestText ? `<span class="stats-deck-latest">${this._esc(latestText.replace(/^ · /, ''))}</span>` : ''}
            </div>
          </div>
          <div class="stats-deck-row-bottom">
            <div class="stats-deck-progress-track">
              <div class="stats-deck-progress-fill" data-width-pct="${progressPct}"></div>
            </div>
            <span class="stats-deck-row-meta">${row.studiedCards}/${row.totalCards} thẻ · ${this._esc(sessText)}</span>
          </div>
        </div>
      `;
    }).join('');

    if (typeof container.querySelectorAll === 'function') {
      container.querySelectorAll('.stats-deck-progress-fill[data-width-pct]').forEach((bar) => {
        if (bar && bar.style) bar.style.width = `${bar.dataset?.widthPct ?? '0'}%`;
      });
    }
  },

  _formatLocalDateKey(d) {
    const dt = d instanceof Date ? d : new Date(d);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  },

  async renderContributionHeatmap(precomputedHeatmapMap = null, dailyGoal = 20) {
    const grid = document.getElementById('stats-heatmap-grid');
    if (!grid) return;

    const goal = Math.max(4, Number(dailyGoal) || 20);
    const goalLegendEl = document.getElementById('heatmap-goal-legend');
    if (goalLegendEl) {
      goalLegendEl.textContent = `Mục tiêu: ${goal} lượt/ngày`;
    }

    const now = new Date();
    const todayStr = this._formatLocalDateKey(now);

    try {
      let data;
      if (precomputedHeatmapMap && typeof precomputedHeatmapMap === 'object') {
        data = [];
        for (let i = 364; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
          const dateStr = this._formatLocalDateKey(d);
          const count = precomputedHeatmapMap[dateStr] || 0;
          data.push({ date: dateStr, count, level: this.computeHeatmapLevel(count, goal) });
        }
      } else {
        data = await db.getContributionHeatmapData(365);
      }
      grid.innerHTML = '';

      if (!Array.isArray(data)) {
        console.warn('[Heatmap] db.getContributionHeatmapData không trả về mảng:', data);
        if (data && typeof data === 'object') {
          data = Object.entries(data).map(([date, count]) => {
            const cnt = typeof count === 'number' ? count : (count?.count || 0);
            return { date, count: cnt, level: this.computeHeatmapLevel(cnt, goal) };
          });
        } else {
          data = [];
        }
      } else {
        data = data.map((day) => {
          const cnt = Math.max(0, Number(day?.count) || 0);
          return { ...day, count: cnt, level: this.computeHeatmapLevel(cnt, goal) };
        });
      }

      let maxStreak = 0;
      let currentConsecutive = 0;
      data.forEach(d => {
        if (d.count > 0) {
          currentConsecutive++;
          if (currentConsecutive > maxStreak) maxStreak = currentConsecutive;
        } else {
          currentConsecutive = 0;
        }
      });
      const streakEl = document.getElementById('stats-max-streak');
      if (streakEl) streakEl.textContent = maxStreak;

      const fragment = document.createDocumentFragment();
      data.forEach(day => {
        const cell = document.createElement('div');
        cell.className = `heatmap-cell level-${day.level || 0}`;
        cell.title = `Ngày ${day.date}: ${day.count}/${goal} lượt ôn tập (Mục tiêu: ${goal} lượt/ngày)`;
        if (day.date === todayStr) {
          cell.classList.add('today');
        }
        fragment.appendChild(cell);
      });
      grid.appendChild(fragment);

      requestAnimationFrame(() => this.scrollHeatmapToToday(false));
    } catch (err) {
      console.error('[Heatmap] Lỗi khi render contribution heatmap:', err);
    }
  },

  scrollHeatmapToToday(smooth = false) {
    const wrap = document.getElementById('heatmap-scroll-wrap');
    if (wrap) {
      const targetLeft = wrap.scrollWidth;
      if (smooth) {
        wrap.scrollTo({ left: targetLeft, behavior: 'smooth' });
      } else {
        wrap.scrollLeft = targetLeft;
      }
    }
  },

  async renderTopicPerformanceTable(cachedCards = null, precomputedTopicStats = null) {
    const tbody = document.getElementById('stats-topic-tbody');
    if (!tbody) return;

    let list;
    if (Array.isArray(precomputedTopicStats)) {
      list = [...precomputedTopicStats];
    } else {
      const allCards = cachedCards || await db.getAllCards();
      const topicsMap = {};

      allCards.forEach(c => {
        const topic = c.topic || c.tag || 'Chung';
        if (!topicsMap[topic]) {
          topicsMap[topic] = {
            topic,
            total: 0,
            reviewed: 0,
            correct: 0,
            incorrect: 0
          };
        }
        topicsMap[topic].total++;
        if (c.stats?.reviewsCount > 0) {
          topicsMap[topic].reviewed++;
        }
        topicsMap[topic].correct += (c.stats?.correctCount || 0);
        topicsMap[topic].incorrect += (c.stats?.incorrectCount || 0);
      });

      list = Object.values(topicsMap);
    }
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5">${this.renderEmptyState({
        icon: 'chart',
        title: 'Chưa có chủ đề nào',
        desc: 'Thêm câu hỏi có chủ đề để phân tích điểm mạnh và điểm yếu.',
        compact: true
      })}</td></tr>`;
      return;
    }

    list.sort((a, b) => {
      const totA = a.correct + a.incorrect;
      const accA = totA > 0 ? (a.correct / totA) : 1;
      const totB = b.correct + b.incorrect;
      const accB = totB > 0 ? (b.correct / totB) : 1;
      return accA - accB;
    });

    let html = '';
    list.forEach(t => {
      const attempts = t.correct + t.incorrect;
      const acc = attempts > 0 ? Math.round((t.correct / attempts) * 100) : null;
      const accClass = acc === null ? 'stats-td--acc-muted' : acc >= 80 ? 'stats-td--acc-good' : acc >= 50 ? 'stats-td--acc-warn' : 'stats-td--acc-bad';
      const accText = acc === null ? 'Chưa thi' : `${acc}%`;

      html += `
        <tr class="stats-table-row">
          <td class="stats-td--label">${this._escapeHtml(t.topic)}</td>
          <td class="stats-td--center">${t.total}</td>
          <td class="stats-td--center">${t.reviewed}</td>
          <td class="stats-td--success">${t.correct}</td>
          <td class="${accClass}">${accText}</td>
        </tr>
      `;
    });
    tbody.innerHTML = html;
  },

  async renderSubjectPerformanceTable(cachedCards = null, precomputed = null) {
    const tbody = document.getElementById('stats-subject-tbody');
    if (!tbody) return;

    const subjects = (precomputed && Array.isArray(precomputed.subjects)) ? precomputed.subjects : await db.getAllSubjects();
    const decks = (precomputed && Array.isArray(precomputed.decks)) ? precomputed.decks : await db.getAllDecks();
    const preSubjectStats = precomputed && precomputed.subjectStats && typeof precomputed.subjectStats === 'object' ? precomputed.subjectStats : null;

    const subjectStatsMap = new Map();
    subjects.forEach(s => {
      const pre = preSubjectStats ? preSubjectStats[s.id] : null;
      subjectStatsMap.set(s.id, {
        subject: s,
        deckCount: 0,
        totalCards: pre ? (pre.totalCards || 0) : 0,
        dueCards: pre ? (pre.dueCards || 0) : 0,
        reviewsCount: pre ? (pre.reviewsCount || 0) : 0,
        correctCount: pre ? (pre.correctCount || 0) : 0,
        incorrectCount: pre ? (pre.incorrectCount || 0) : 0
      });
    });

    decks.forEach(d => {
      const sId = d.subjectId || 'subj_unassigned';
      const stat = subjectStatsMap.get(sId);
      if (stat) stat.deckCount++;
    });

    if (!preSubjectStats) {
      const allCards = cachedCards || await db.getAllCards();
      const now = Date.now();
      allCards.forEach(c => {
        const sId = c.subjectId || 'subj_unassigned';
        const stat = subjectStatsMap.get(sId);
        if (stat) {
          stat.totalCards++;
          if (!c.srs?.dueDate || c.srs.dueDate <= now) stat.dueCards++;
          if (c.stats) {
            stat.reviewsCount += (c.stats.reviewsCount || 0);
            stat.correctCount += (c.stats.correctCount || 0);
            stat.incorrectCount += (c.stats.incorrectCount || 0);
          }
        }
      });
    }

    let html = '';
    let count = 0;
    for (const [sId, stat] of subjectStatsMap) {
      if (stat.totalCards === 0 && stat.deckCount === 0 && sId === 'subj_unassigned' && subjects.length > 1) {
        continue;
      }
      count++;
      const attempts = stat.correctCount + stat.incorrectCount;
      const acc = attempts > 0 ? Math.round((stat.correctCount / attempts) * 100) : null;
      const accClass = acc === null ? 'stats-td--acc-muted' : acc >= 80 ? 'stats-td--acc-good' : acc >= 50 ? 'stats-td--acc-warn' : 'stats-td--acc-bad';
      const accText = acc === null ? 'Chưa thi' : `${acc}%`;

      html += `
        <tr class="stats-table-row">
          <td class="stats-td--label">
            <span class="stats-subject-icon">${this.renderSubjectIcon(stat.subject.icon)}</span>
            <span>${this._escapeHtml(stat.subject.name)}</span>
          </td>
          <td class="stats-td--center">${stat.deckCount}</td>
          <td class="stats-td--center">${stat.totalCards}</td>
          <td class="stats-td--due">${stat.dueCards}</td>
          <td class="${accClass}">${accText}</td>
          <td class="stats-td--center">
            ${stat.totalCards > 0 ? `
              <button type="button" class="btn btn-sm btn-primary stats-action-btn" data-action="start-subject-session" data-subject-id="${this._escapeHtml(stat.subject.id)}" data-mode="srs">
                Ôn môn
              </button>
            ` : '-'}
          </td>
        </tr>
      `;
    }

    if (count === 0) {
      tbody.innerHTML = `<tr><td colspan="6">${this.renderEmptyState({
        icon: 'book',
        title: 'Chưa có môn học nào',
        desc: 'Tạo môn học và bắt đầu ôn tập để xem bảng phân tích.',
        compact: true
      })}</td></tr>`;
      return;
    }

    tbody.innerHTML = html;
  }
};
