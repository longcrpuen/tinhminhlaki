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

    const [allCards, logs, allLogStats, streak, subjects, decks] = await Promise.all([
      db.getAllCards(),
      typeof db.getLogsSince === 'function' ? db.getLogsSince(oneYearAgoTs) : db.getRecentLogs(2000),
      typeof db.getAllLogStats === 'function' ? db.getAllLogStats() : Promise.resolve(null),
      db.getMeta('streak', { count: 0, history: [] }),
      db.getAllSubjects(),
      db.getAllDecks()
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
            topic: c.topic,
            tag: c.tag,
            subjectId: c.subjectId,
            srs: c.srs ? { state: c.srs.state, dueDate: c.srs.dueDate } : null,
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
          lightLogs[i] = { timestamp: l.timestamp, isCorrect: l.isCorrect };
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

    const elAccPct = document.getElementById('stat-acc-pct');
    if (elAccPct) elAccPct.textContent = `${accPct}%`;
    const elTotalReviews = document.getElementById('stat-total-reviews');
    if (elTotalReviews) elTotalReviews.textContent = totalReviews;
    const elViewStreak = document.getElementById('stat-view-streak');
    if (elViewStreak) elViewStreak.textContent = `${streak.count} ngày`;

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

    await this.renderContributionHeatmap(statsWorkerRes?.heatmapMap || null);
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

  _formatLocalDateKey(d) {
    const dt = d instanceof Date ? d : new Date(d);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  },

  async renderContributionHeatmap(precomputedHeatmapMap = null) {
    const grid = document.getElementById('stats-heatmap-grid');
    if (!grid) return;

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
          let level = 0;
          if (count >= 10) level = 4;
          else if (count >= 6) level = 3;
          else if (count >= 3) level = 2;
          else if (count >= 1) level = 1;
          data.push({ date: dateStr, count, level });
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
            let level = 0;
            if (cnt >= 10) level = 4;
            else if (cnt >= 6) level = 3;
            else if (cnt >= 3) level = 2;
            else if (cnt >= 1) level = 1;
            return { date, count: cnt, level };
          });
        } else {
          data = [];
        }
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
        cell.title = `Ngày ${day.date}: ${day.count} lượt ôn tập`;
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
