export const statsModule = {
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

    const [allCards, logs, allLogStats, streak, subjects, decks, dailyGoal, examHistory] = await Promise.all([
      db.getAllCards(),
      typeof db.getLogsSince === 'function' ? db.getLogsSince(oneYearAgoTs) : db.getRecentLogs(2000),
      typeof db.getAllLogStats === 'function' ? db.getAllLogStats() : Promise.resolve(null),
      db.getMeta('streak', { count: 0, history: [] }),
      db.getAllSubjects(),
      db.getAllDecks(),
      db.getMeta('dailyGoal', 20),
      db.getMeta('exam_history', [])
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

    this.renderReviewForecast(forecast);
    this.renderExamScoreTrend(examHistory);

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
            ? '<span style="color: var(--success); font-weight: 700;">✓ Đúng</span>'
            : '<span style="color: var(--danger); font-weight: 700;">✗ Sai</span>';
          html += `
            <div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid var(--border-color); font-size: 0.9rem;">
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
    await this.renderSubjectPerformanceTable(allCards, {
      subjects,
      decks,
      subjectStats: statsWorkerRes?.subjectStats || null
    });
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
      if (l.cramMode === true || l.mode === 'cram') continue;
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
            <div class="forecast-bar-fill" style="height: ${pct}%;"></div>
          </div>
          <span class="forecast-day">${this._esc(d.label || d.dateShort || '')}</span>
        </div>
      `;
    }
    barsHtml += '</div>';
    container.innerHTML = barsHtml;
  },

  renderExamScoreTrend(examHistory = []) {
    const container = document.getElementById('stats-exam-trend');
    const summaryEl = document.getElementById('stats-exam-trend-summary');
    if (!container) return;

    const valid = (Array.isArray(examHistory) ? examHistory : [])
      .filter((item) => (
        item &&
        item.scorePct !== null &&
        item.scorePct !== undefined &&
        item.scorePct !== '' &&
        Number.isFinite(Number(item.scorePct))
      ))
      .slice(-15);

    if (valid.length === 0) {
      if (summaryEl) summaryEl.textContent = 'Chưa có bài thi thử';
      if (typeof this.renderEmptyState === 'function') {
        container.innerHTML = this.renderEmptyState({
          icon: 'chart',
          title: 'Chưa có dữ liệu thi thử',
          desc: 'Hoàn thành một bài thi thử để theo dõi xu hướng điểm số.',
          compact: true
        });
      } else {
        container.innerHTML = '<div class="stats-chart-empty">Chưa có dữ liệu thi thử.</div>';
      }
      return;
    }

    const scores = valid.map((item) => Math.max(0, Math.min(100, Math.round(Number(item.scorePct)))));
    const avgScore = Math.round(scores.reduce((acc, s) => acc + s, 0) / scores.length);
    const bestScore = Math.max(...scores);
    const latestScore = scores[scores.length - 1];

    if (summaryEl) {
      summaryEl.textContent = `Trung bình: ${avgScore}% · Cao nhất: ${bestScore}% (${valid.length} bài)`;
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
      const dt = new Date(ts || Date.now());
      if (Number.isNaN(dt.getTime())) return '';
      return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
    };

    const points = valid.map((item, idx) => {
      const pct = scores[idx];
      const x = valid.length === 1
        ? left + plotW / 2
        : left + (idx / (valid.length - 1)) * plotW;
      const y = bottom - (pct / 100) * plotH;
      const dateStr = formatShortDate(item.timestamp);
      const title = `${item.title || 'Bài thi thử'}${dateStr ? ` (${dateStr})` : ''}: ${pct}%` +
        (Number.isFinite(item.correct) && Number.isFinite(item.total) ? ` (${item.correct}/${item.total})` : '');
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

    container.innerHTML = `
      <div class="exam-trend-meta">
        <span class="exam-trend-pill">Trung bình: <strong>${avgScore}%</strong></span>
        <span class="exam-trend-pill">Cao nhất: <strong>${bestScore}%</strong></span>
        <span class="exam-trend-pill">Gần nhất: <strong>${latestScore}%</strong></span>
      </div>
      <div class="exam-trend-svg-wrap">
        <svg class="exam-trend-svg" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Xu hướng điểm thi thử">
          ${gridLines}
          ${barsSvg}
          ${polylineSvg}
          ${markersSvg}
        </svg>
      </div>
    `;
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
      const accColor = acc === null ? 'var(--text-muted)' : acc >= 80 ? 'var(--success)' : acc >= 50 ? '#F59E0B' : 'var(--danger)';
      const accText = acc === null ? 'Chưa thi' : `${acc}%`;

      html += `
        <tr style="border-bottom: 1px solid var(--border-color);">
          <td style="padding: 10px 12px; font-weight: 600;">${this._escapeHtml(t.topic)}</td>
          <td style="padding: 10px 12px; text-align: center;">${t.total}</td>
          <td style="padding: 10px 12px; text-align: center;">${t.reviewed}</td>
          <td style="padding: 10px 12px; text-align: center; color: var(--success);">${t.correct}</td>
          <td style="padding: 10px 12px; text-align: center; font-weight: 700; color: ${accColor};">${accText}</td>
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
      const accColor = acc === null ? 'var(--text-muted)' : acc >= 80 ? 'var(--success)' : acc >= 50 ? '#F59E0B' : 'var(--danger)';
      const accText = acc === null ? 'Chưa thi' : `${acc}%`;

      html += `
        <tr style="border-bottom: 1px solid var(--border-color);">
          <td style="padding: 10px 12px; font-weight: 600;">
            <span style="margin-right: 6px;">${this.renderSubjectIcon(stat.subject.icon)}</span>
            <span>${this._escapeHtml(stat.subject.name)}</span>
          </td>
          <td style="padding: 10px 12px; text-align: center;">${stat.deckCount}</td>
          <td style="padding: 10px 12px; text-align: center;">${stat.totalCards}</td>
          <td style="padding: 10px 12px; text-align: center; color: var(--accent-primary); font-weight: 600;">${stat.dueCards}</td>
          <td style="padding: 10px 12px; text-align: center; font-weight: 700; color: ${accColor};">${accText}</td>
          <td style="padding: 10px 12px; text-align: center;">
            ${stat.totalCards > 0 ? `
              <button type="button" class="btn btn-sm btn-primary" data-action="start-subject-session" data-subject-id="${this._escapeHtml(stat.subject.id)}" data-mode="srs" style="padding: 3px 10px; font-size: 0.78rem;">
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
