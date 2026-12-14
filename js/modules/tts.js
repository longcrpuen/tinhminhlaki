// @ts-check
/**
 * Offline Text-to-Speech (Web Speech API) & Pure Speech Sanitizer
 * Zero external APIs; works cleanly in Browser and Node (node:test).
 */

export const TTS_AUTOREAD_KEY = 'tinhminh_tts_autoread';
export const TTS_RATE_KEY = 'tinhminh_tts_rate';
export const TTS_VOICE_KEY = 'tinhminh_tts_voice';

const VI_DIACRITICS_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/gi;
const ASCII_LETTERS_RE = /[a-z]/gi;

const GREEK_MAP = {
  alpha: 'alpha',
  beta: 'beta',
  gamma: 'gamma',
  delta: 'delta',
  epsilon: 'epsilon',
  theta: 'theta',
  lambda: 'lambda',
  mu: 'mu',
  pi: 'pi',
  sigma: 'sigma',
  phi: 'phi',
  omega: 'omega'
};

/**
 * Detect whether text is primarily Vietnamese ('vi-VN') or English ('en-US')
 * based on Vietnamese diacritic character density.
 * @param {string} text
 * @returns {'vi-VN' | 'en-US'}
 */
export function detectSpeechLang(text) {
  if (!text || typeof text !== 'string') return 'vi-VN';
  const stripped = text.replace(/\{\{c\d+::|\}\}/gi, ' ').trim();
  if (!stripped) return 'vi-VN';
  const viMatches = stripped.match(VI_DIACRITICS_RE);
  const viCount = viMatches ? viMatches.length : 0;
  const letterMatches = stripped.match(ASCII_LETTERS_RE);
  const letterCount = (letterMatches ? letterMatches.length : 0) + viCount;
  if (letterCount === 0) return 'vi-VN';
  if (viCount >= 2 || (viCount / letterCount) >= 0.04) {
    return 'vi-VN';
  }
  return 'en-US';
}

/**
 * Convert common LaTeX commands inside math delimiters into readable speech words.
 * @param {string} raw
 * @param {'vi-VN' | 'en-US'} lang
 * @returns {string}
 */
function cleanLatexForSpeech(raw, lang) {
  const isEn = lang === 'en-US';
  let str = String(raw);

  // Strip delimiters without losing inner math
  str = str
    .replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ')
    .replace(/\$([^$]+?)\$/g, ' $1 ')
    .replace(/\\\[([\s\S]*?)\\\]/g, ' $1 ')
    .replace(/\\\(([\s\S]*?)\\\)/g, ' $1 ');

  // Convert nested-friendly simple \frac{a}{b} (two passes for simple nesting)
  for (let pass = 0; pass < 2; pass++) {
    str = str.replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1 / $2');
  }
  str = str.replace(/\\sqrt\s*\{([^{}]+)\}/g, isEn ? 'square root of $1' : 'căn bậc hai $1');
  str = str.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, '$1');

  str = str
    .replace(/\\times\b|\\cdot\b/g, isEn ? ' times ' : ' nhân ')
    .replace(/\\div\b/g, isEn ? ' divided by ' : ' chia ')
    .replace(/\\pm\b/g, isEn ? ' plus or minus ' : ' cộng trừ ')
    .replace(/\\leq?\b/g, isEn ? ' less than or equal to ' : ' nhỏ hơn hoặc bằng ')
    .replace(/\\geq?\b/g, isEn ? ' greater than or equal to ' : ' lớn hơn hoặc bằng ')
    .replace(/\\neq?\b/g, isEn ? ' not equal to ' : ' khác ')
    .replace(/\\approx\b/g, isEn ? ' approximately ' : ' xấp xỉ ')
    .replace(/\\infty\b/g, isEn ? ' infinity ' : ' vô cực ')
    .replace(/\\(?:to|rightarrow)\b/g, isEn ? ' to ' : ' suy ra ')
    .replace(/\\allowbreak\b|\\nobreak\b|\\left\b|\\right\b|\\quad\b|\\qquad\b/g, ' ');

  str = str.replace(/\\([a-zA-Z]+)\b/g, (_, cmd) => {
    const lower = cmd.toLowerCase();
    return Object.prototype.hasOwnProperty.call(GREEK_MAP, lower) ? ` ${GREEK_MAP[lower]} ` : ' ';
  });

  // Remove remaining LaTeX grouping braces
  str = str.replace(/[{}]/g, ' ');
  return str;
}

/**
 * Sanitize raw question/answer/explanation text for clean offline speech output.
 * @param {string} rawText
 * @param {{ maskCloze?: boolean, lang?: 'vi-VN' | 'en-US' | null }} [options]
 * @returns {string}
 */
export function sanitizeTextForSpeech(rawText, options = {}) {
  if (rawText === null || rawText === undefined) return '';
  const maskCloze = Boolean(options.maskCloze);
  const lang = options.lang || detectSpeechLang(String(rawText));
  const isEn = lang === 'en-US';

  let str = String(rawText);

  // 1. Handle Cloze syntax {{c1::answer::hint}}
  str = str.replace(/\{\{c\d+::([\s\S]*?)\}\}/gi, (_, inner) => {
    const sepIdx = inner.indexOf('::');
    const answer = (sepIdx === -1 ? inner : inner.slice(0, sepIdx)).trim();
    const hint = sepIdx === -1 ? '' : inner.slice(sepIdx + 2).trim();
    if (maskCloze) {
      const blankWord = isEn ? 'blank' : 'chỗ trống';
      return hint ? ` ${blankWord}, ${hint} ` : ` ${blankWord} `;
    }
    const primary = answer.includes('|') ? answer.split('|')[0].trim() : answer;
    return ` ${primary} `;
  });

  // 2. Strip HTML & decode basic entities
  str = str
    .replace(/<\s*(script|style|iframe)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, ', ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  // 3. Clean LaTeX formulas
  str = cleanLatexForSpeech(str, lang);

  // 4. Strip Markdown emphasis, links, code fences
  str = str
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`~#>]+/g, ' ');

  return str.replace(/\s+/g, ' ').trim();
}

/**
 * Split long speech text into chunks <= maxLen characters at sentence/word boundaries
 * to prevent Chromium's 15-second SpeechSynthesis utterance cutoff bug.
 * @param {string} text
 * @param {number} [maxLen=280]
 * @returns {string[]}
 */
export function splitSpeechChunks(text, maxLen = 280) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const chunks = [];
  const sentences = clean.split(/(?<=[.!?;\n])\s+/);

  let current = '';
  const pushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  for (const sentence of sentences) {
    if (!sentence) continue;
    if (sentence.length > maxLen) {
      pushCurrent();
      const words = sentence.split(/\s+/);
      let part = '';
      for (const word of words) {
        if (!word) continue;
        if (word.length > maxLen) {
          if (part) { chunks.push(part); part = ''; }
          for (let i = 0; i < word.length; i += maxLen) {
            chunks.push(word.slice(i, i + maxLen));
          }
          continue;
        }
        const candidate = part ? `${part} ${word}` : word;
        if (candidate.length <= maxLen) {
          part = candidate;
        } else {
          if (part) chunks.push(part);
          part = word;
        }
      }
      if (part) chunks.push(part);
      continue;
    }

    const joined = current ? `${current} ${sentence}` : sentence;
    if (joined.length <= maxLen) {
      current = joined;
    } else {
      pushCurrent();
      current = sentence;
    }
  }
  pushCurrent();

  return chunks;
}

/**
 * Select best matching SpeechSynthesisVoice for a language and optional preferred URI.
 * @param {Array<{ voiceURI?: string, name?: string, lang?: string, localService?: boolean }>} voices
 * @param {string} lang
 * @param {string} [preferredVoiceURI='auto']
 */
export function selectBestVoice(voices, lang, preferredVoiceURI = 'auto') {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const targetLang = String(lang || 'vi-VN').toLowerCase();
  const targetPrefix = targetLang.split('-')[0];

  if (preferredVoiceURI && preferredVoiceURI !== 'auto') {
    const preferred = voices.find(v => v && v.voiceURI === preferredVoiceURI);
    if (preferred) {
      const pLang = String(preferred.lang || '').toLowerCase();
      if (!pLang || pLang.startsWith(targetPrefix)) {
        return preferred;
      }
    }
  }

  const normLang = (v) => String(v?.lang || '').replace('_', '-').toLowerCase();
  return (
    voices.find(v => normLang(v) === targetLang && v.localService === true) ||
    voices.find(v => normLang(v) === targetLang) ||
    voices.find(v => normLang(v).startsWith(targetPrefix) && v.localService === true) ||
    voices.find(v => normLang(v).startsWith(targetPrefix)) ||
    null
  );
}

export const ttsModule = {
  _ttsToken: 0,
  _ttsSpeaking: false,
  _ttsActiveButtonId: null,
  _ttsActiveUtterance: null,
  _ttsVoicesBound: false,
  _ttsBeforeUnloadBound: false,

  isTtsSupported() {
    return typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance !== 'undefined';
  },

  initTts() {
    if (typeof window === 'undefined') return;
    const supported = this.isTtsSupported();

    ['btn-card-tts', 'btn-flashcard-tts-front', 'btn-flashcard-tts-back'].forEach((id) => {
      const btn = typeof document !== 'undefined' ? document.getElementById(id) : null;
      if (btn && btn.classList) {
        btn.classList.toggle('is-hidden', !supported);
      }
    });

    if (supported) {
      if (!this._ttsVoicesBound && typeof window.speechSynthesis?.addEventListener === 'function') {
        this._ttsVoicesBound = true;
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          this.populateTtsVoicesSelect();
        });
      }
      if (!this._ttsBeforeUnloadBound && typeof window.addEventListener === 'function') {
        this._ttsBeforeUnloadBound = true;
        window.addEventListener('beforeunload', () => this.stopSpeech());
      }
    }

    this.syncTtsSettingsUI();
  },

  getTtsAutoRead() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        return localStorage.getItem(TTS_AUTOREAD_KEY) === '1';
      }
    } catch (_) {}
    return false;
  },

  setTtsAutoRead(enabled, options = {}) {
    const next = Boolean(enabled);
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(TTS_AUTOREAD_KEY, next ? '1' : '0');
      }
    } catch (_) {}
    this.syncTtsSettingsUI();
    if (!next) this.stopSpeech();
    if (!options?.silent && typeof this.showToast === 'function') {
      this.showToast(next ? 'Đã bật tự động đọc câu hỏi (TTS Offline)' : 'Đã tắt tự động đọc câu hỏi', 'info');
    }
    return next;
  },

  getTtsRate() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const val = parseFloat(localStorage.getItem(TTS_RATE_KEY) || '1');
        if ([0.8, 1, 1.25, 1.5].includes(val)) return val;
      }
    } catch (_) {}
    return 1;
  },

  setTtsRate(rate, options = {}) {
    const parsed = parseFloat(String(rate));
    const normalized = [0.8, 1, 1.25, 1.5].includes(parsed) ? parsed : 1;
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(TTS_RATE_KEY, String(normalized));
      }
    } catch (_) {}
    this.syncTtsSettingsUI();
    if (!options?.silent && typeof this.showToast === 'function') {
      this.showToast(`Tốc độ đọc TTS: ${normalized}x`, 'info');
    }
    return normalized;
  },

  getTtsVoiceURI() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        return localStorage.getItem(TTS_VOICE_KEY) || 'auto';
      }
    } catch (_) {}
    return 'auto';
  },

  setTtsVoiceURI(uri) {
    const val = String(uri || 'auto').trim() || 'auto';
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(TTS_VOICE_KEY, val);
      }
    } catch (_) {}
    this.syncTtsSettingsUI();
    return val;
  },

  populateTtsVoicesSelect() {
    if (typeof document === 'undefined') return;
    const select = /** @type {HTMLSelectElement | null} */ (document.getElementById('setting-tts-voice'));
    if (!select) return;

    const currentPref = this.getTtsVoiceURI();
    const voices = this.isTtsSupported() && typeof window.speechSynthesis.getVoices === 'function'
      ? (window.speechSynthesis.getVoices() || [])
      : [];

    const relevant = voices.filter((v) => {
      const l = String(v?.lang || '').toLowerCase();
      return l.startsWith('vi') || l.startsWith('en');
    });
    const list = relevant.length > 0 ? relevant : voices;

    const escape = typeof this._escapeHtml === 'function'
      ? (s) => this._escapeHtml(s)
      : (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    let html = '<option value="auto">Tự động (Ưu tiên giọng máy / vi-VN · en-US)</option>';
    list.forEach((v) => {
      if (!v || !v.voiceURI) return;
      const label = `${v.name || v.voiceURI} (${v.lang || '?'})${v.localService ? ' · Offline' : ''}`;
      html += `<option value="${escape(v.voiceURI)}">${escape(label)}</option>`;
    });
    select.innerHTML = html;
    select.value = Array.from(select.options).some(o => o.value === currentPref) ? currentPref : 'auto';
  },

  syncTtsSettingsUI() {
    if (typeof document === 'undefined') return;
    const supported = this.isTtsSupported();
    const notice = document.getElementById('tts-unsupported-notice');
    if (notice && notice.classList) {
      notice.classList.toggle('is-hidden', supported);
    }

    const autoCheck = /** @type {HTMLInputElement | null} */ (document.getElementById('setting-tts-autoread'));
    if (autoCheck) {
      autoCheck.checked = this.getTtsAutoRead();
      autoCheck.disabled = !supported;
    }

    const rate = this.getTtsRate();
    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.tts-rate-btn[data-rate]').forEach((btn) => {
        const btnRate = parseFloat(String(btn.dataset?.rate || '1'));
        const isActive = btnRate === rate;
        btn.classList?.toggle('active', isActive);
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
        }
        if ('disabled' in btn) btn.disabled = !supported;
      });
    }

    const testBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('btn-tts-test'));
    if (testBtn) testBtn.disabled = !supported;

    this.populateTtsVoicesSelect();
    const select = /** @type {HTMLSelectElement | null} */ (document.getElementById('setting-tts-voice'));
    if (select) select.disabled = !supported;
  },

  _syncTtsButtonStates(activeId = null) {
    if (typeof document === 'undefined') return;
    ['btn-card-tts', 'btn-flashcard-tts-front', 'btn-flashcard-tts-back'].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      const active = Boolean(activeId && id === activeId);
      btn.classList?.toggle('is-speaking', active);
      btn.setAttribute?.('aria-pressed', active ? 'true' : 'false');
    });
  },

  isSpeaking() {
    return Boolean(this._ttsSpeaking);
  },

  stopSpeech() {
    this._ttsToken++;
    this._ttsSpeaking = false;
    this._ttsActiveButtonId = null;
    this._ttsActiveUtterance = null;
    this._syncTtsButtonStates(null);
    if (this.isTtsSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {}
    }
  },

  speakText(rawText, options = {}) {
    if (!this.isTtsSupported()) return false;
    this.stopSpeech();

    const clean = sanitizeTextForSpeech(rawText, {
      maskCloze: Boolean(options.maskCloze),
      lang: options.lang || null
    });
    if (!clean) return false;

    const lang = options.lang || detectSpeechLang(clean);
    const chunks = splitSpeechChunks(clean, 280);
    if (chunks.length === 0) return false;

    const token = ++this._ttsToken;
    const rate = this.getTtsRate();
    const preferredVoice = this.getTtsVoiceURI();
    const voices = typeof window.speechSynthesis.getVoices === 'function'
      ? (window.speechSynthesis.getVoices() || [])
      : [];
    const voice = selectBestVoice(voices, lang, preferredVoice);

    this._ttsSpeaking = true;
    this._ttsActiveButtonId = options.buttonId || null;
    this._syncTtsButtonStates(this._ttsActiveButtonId);

    const speakChunkAt = (idx) => {
      if (token !== this._ttsToken) return;
      if (idx >= chunks.length) {
        this._ttsSpeaking = false;
        this._ttsActiveButtonId = null;
        this._ttsActiveUtterance = null;
        this._syncTtsButtonStates(null);
        return;
      }
      const UtteranceCtor = window.SpeechSynthesisUtterance;
      const utt = new UtteranceCtor(chunks[idx]);
      this._ttsActiveUtterance = utt;
      utt.lang = lang;
      utt.rate = rate;
      if (voice) utt.voice = voice;
      utt.onend = () => speakChunkAt(idx + 1);
      utt.onerror = () => {
        if (token === this._ttsToken) {
          this._ttsSpeaking = false;
          this._ttsActiveButtonId = null;
          this._ttsActiveUtterance = null;
          this._syncTtsButtonStates(null);
        }
      };
      try {
        window.speechSynthesis.speak(utt);
      } catch (_) {
        this.stopSpeech();
      }
    };

    speakChunkAt(0);
    return true;
  },

  /**
   * Build speech text & masking options for a card face ('quiz' | 'front' | 'back').
   * @param {any} card
   * @param {'quiz' | 'front' | 'back'} [face='quiz']
   */
  getCardSpeechPayload(card, face = 'quiz') {
    if (!card) return { text: '', maskCloze: true, buttonId: 'btn-card-tts' };
    const cardType = typeof this.getCardType === 'function'
      ? this.getCardType(card)
      : (card.type || 'multiple_choice');

    if (face === 'back') {
      let answerText = '';
      if (cardType === 'cloze') {
        answerText = sanitizeTextForSpeech(card.question || '', { maskCloze: false });
      } else if (cardType === 'numeric' || cardType === 'short_text') {
        answerText = String(card.correct_answer || '').split('|').map(s => s.trim()).filter(Boolean).join(', ');
      } else if (cardType === 'multi_select' && typeof this.getCorrectOptionIndices === 'function') {
        const indices = this.getCorrectOptionIndices(card);
        answerText = indices.map((idx) => {
          const rawOpt = typeof this.getCardRawOptionAt === 'function' ? this.getCardRawOptionAt(card, idx) : '';
          return rawOpt || '';
        }).filter(Boolean).join('. ');
      } else if (typeof this.getCorrectOptionIndex === 'function') {
        const cIdx = this.getCorrectOptionIndex(card);
        answerText = cIdx >= 0 && typeof this.getCardRawOptionAt === 'function'
          ? (this.getCardRawOptionAt(card, cIdx) || '')
          : '';
      }
      const combined = [answerText, card.explanation || ''].filter(Boolean).join('. ');
      return { text: combined, maskCloze: false, buttonId: 'btn-flashcard-tts-back' };
    }

    const buttonId = face === 'front' ? 'btn-flashcard-tts-front' : 'btn-card-tts';
    const session = this.activeSession;
    const isAnswered = face === 'quiz' && Boolean(session?.userAnswers?.[session.currentIndex]);
    return {
      text: card.question || '',
      maskCloze: !isAnswered,
      buttonId
    };
  },

  toggleSpeakCurrentCard(face = 'auto') {
    const session = this.activeSession;
    if (!session || !Array.isArray(session.cards)) return false;
    const card = session.cards[session.currentIndex];
    if (!card) return false;

    let resolvedFace = face;
    if (resolvedFace === 'auto') {
      if (session.mode === 'flashcard') {
        const fcEl = typeof document !== 'undefined' ? document.getElementById('active-flashcard') : null;
        resolvedFace = fcEl && fcEl.classList?.contains('flipped') ? 'back' : 'front';
      } else {
        resolvedFace = 'quiz';
      }
    }

    const payload = this.getCardSpeechPayload(card, resolvedFace);
    if (this._ttsSpeaking && this._ttsActiveButtonId === payload.buttonId) {
      this.stopSpeech();
      return false;
    }
    return this.speakText(payload.text, {
      maskCloze: payload.maskCloze,
      buttonId: payload.buttonId
    });
  },

  testTtsVoice() {
    if (!this.isTtsSupported()) {
      if (typeof this.showToast === 'function') {
        this.showToast('Trình duyệt không hỗ trợ đọc giọng nói offline (Web Speech API).', 'warning');
      }
      return false;
    }
    return this.speakText('Xin chào! Đây là giọng đọc offline của Tinh Minh La Key.');
  }
};
