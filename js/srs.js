/**
 * Spaced Repetition Engine (SM-2 Algorithm)
 * Implements the SuperMemo-2 spaced repetition calculation.
 */
const SRS = {
  // Ratings:
  // 1 = AGAIN (Quên hoàn toàn)
  // 2 = HARD (Khó khăn, nhớ mơ hồ)
  // 3 = GOOD (Tốt, nhớ đúng với nỗ lực vừa phải)
  // 4 = EASY (Rất dễ, nhớ tức thì)
  
  RATING_MAP: {
    AGAIN: 1,
    HARD: 2,
    GOOD: 3,
    EASY: 4
  },

  /**
   * Anchor due date to local 04:00:00.000 study-day rollover.
   * If local hour < 4, treat current study day as starting at yesterday's 04:00.
   * @param {number} nowMs
   * @param {number} intervalDays
   * @returns {number} Timestamp in ms
   */
  computeRolloverDueDate(nowMs, intervalDays) {
    const d = new Date(nowMs);
    const daysToAdd = Math.round(intervalDays);
    const studyDayOffset = d.getHours() < 4 ? -1 : 0;
    return new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate() + studyDayOffset + daysToAdd,
      4, 0, 0, 0
    ).getTime();
  },

  /**
   * Calculate next SRS values based on user rating.
   * @param {Object} currentSrs - { repetition, interval, easeFactor, dueDate, state }
   * @param {Number} rating - 1 (Again), 2 (Hard), 3 (Good), 4 (Easy)
   * @param {Object} [options] - { fuzz?: boolean, now?: number }
   * @returns {Object} Updated SRS data
   */
  calculateNext(currentSrs = {}, rating = 3, options = {}) {
    const srs = currentSrs && typeof currentSrs === 'object' ? currentSrs : {};
    const opts = options && typeof options === 'object' ? options : {};
    let rep = srs.repetition || 0;
    let interval = srs.interval || 0;
    let ef = srs.easeFactor || 2.5;
    let state = srs.state || 'new';

    // Map 1-4 scale to SM-2 0-5 scale
    // 1 -> 1, 2 -> 2, 3 -> 4, 4 -> 5
    const sm2Quality = rating === 1 ? 1 : rating === 2 ? 2 : rating === 3 ? 4 : 5;

    // Update Ease Factor (EF)
    // Formula: EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
    ef = ef + (0.1 - (5 - sm2Quality) * (0.08 + (5 - sm2Quality) * 0.02));
    if (ef < 1.3) ef = 1.3;
    if (rating === 3 && rep >= 2 && ef < 2.5) {
      ef = Math.min(2.5, ef + 0.05);
    }
    ef = Math.round(ef * 100) / 100;

    let nextDueDate;
    const now = Number.isFinite(opts.now) ? opts.now : Date.now();
    const shouldFuzz = opts.fuzz !== false;

    if (rating === 1) {
      // Again: Reset repetition and review again in 10 minutes
      rep = 0;
      interval = 0;
      nextDueDate = now + 10 * 60 * 1000;
      state = 'learning';
    } else if (rating === 2 && rep === 0) {
      // Hard on new/learning card: 12-hour learning step
      rep = 0;
      interval = 0.5;
      nextDueDate = now + 12 * 60 * 60 * 1000;
      state = 'learning';
    } else {
      if (rating === 2) {
        // Hard on learned card (rep >= 1): keep rep unchanged
        interval = Math.max(1, Math.max(Math.floor(interval) + 1, Math.round(interval * 1.2)));
      } else if (rep === 0) {
        interval = rating === 4 ? 4 : 1;
        rep = 1;
      } else if (rep === 1) {
        interval = rating === 4 ? 6 : 3;
        rep = 2;
      } else {
        const bonus = rating === 4 ? 1.3 : 1.0;
        interval = Math.max(1, Math.max(Math.floor(interval) + 1, Math.round(interval * ef * bonus)));
        rep += 1;
      }

      if (shouldFuzz && interval >= 7) {
        interval = Math.max(7, Math.round(interval * (0.95 + Math.random() * 0.1)));
      }
      nextDueDate = this.computeRolloverDueDate(now, interval);
      state = interval >= 21 ? 'mastered' : 'review';
    }

    return {
      repetition: rep,
      interval: interval,
      easeFactor: ef,
      dueDate: nextDueDate,
      state: state
    };
  },

  /**
   * Returns human-readable interval preview for UI buttons (e.g. "< 10 phút", "12 giờ", "1 ngày", "4 ngày")
   */
  getIntervalPreview(currentSrs = {}, rating) {
    const next = this.calculateNext(currentSrs, rating, { fuzz: false });
    if (next.interval === 0) {
      return '< 10 phút';
    } else if (next.interval === 0.5) {
      return '12 giờ';
    } else if (next.interval === 1) {
      return '1 ngày';
    } else if (next.interval < 30) {
      return `${next.interval} ngày`;
    } else if (next.interval < 365) {
      const months = Math.round(next.interval / 30);
      return `${months} tháng`;
    } else {
      const years = (Math.round((next.interval / 365) * 10) / 10).toFixed(1).replace(/\.0$/, '');
      return `${years} năm`;
    }
  },

  /**
   * Format due time human-readable
   */
  formatDueDate(timestamp) {
    if (!timestamp) return 'Ngay bây giờ';
    const diff = timestamp - Date.now();
    if (diff <= 0) return 'Đến hạn hôm nay';
    
    const minutes = Math.floor(diff / (60 * 1000));
    if (minutes < 60) return `Sau ${minutes} phút`;

    const hours = Math.floor(diff / (60 * 60 * 1000));
    if (hours < 24) return `Sau ${hours} giờ`;

    const days = Math.floor(diff / (24 * 60 * 60 * 1000));
    return `Sau ${days} ngày`;
  }
};
