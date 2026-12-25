/**
 * ==============================================================================
 * HƯỚNG DẪN THÊM BÀI HÁT TỰ CHỌN VÀO HỆ THỐNG NHẠC LOFI (LOFI BACKGROUND MUSIC)
 * ==============================================================================
 *
 * Bạn có 2 cách cực kỳ đơn giản để thêm nhạc của riêng mình:
 *
 * CÁCH 1: TẢI TRỰC TIẾP TỪ GIAO DIỆN (KHUYÊN DÙNG - KHÔNG CẦN CHẠM CODE)
 * 1. Bấm nút Tải lên (icon mũi tên tải lên) ngay trên thanh nhạc dưới Quote hoặc trong Cài đặt.
 * 2. Chọn 1 hoặc nhiều file nhạc (.mp3, .m4a, .wav, .ogg) từ máy tính hoặc điện thoại.
 * 3. Nhạc sẽ được lưu bền vững vào IndexedDB nội bộ của trình duyệt và tự động phát khi học!
 *
 * CÁCH 2: BỎ FILE VÀO THƯ MỤC music/
 * 1. Tạo thư mục 'music' trong thư mục gốc của dự án nếu chưa có.
 * 2. Sao chép các file nhạc (.mp3 hoặc .m4a) vào thư mục 'music/'.
 * 3. Khai báo danh sách bài hát vào mảng window.CUSTOM_LOFI_FILES bên dưới:
 *
 *    window.CUSTOM_LOFI_FILES = [
 *      { title: 'Tên bài hát 1', url: './music/ten-file-1.mp3' },
 *      { title: 'Tên bài hát 2', url: './music/ten-file-2.m4a' }
 *    ];
 * ==============================================================================
 */

// Danh sách file nhạc cục bộ trong thư mục music/ (nếu người dùng thêm thủ công)
if (typeof window !== 'undefined') {
  window.CUSTOM_LOFI_FILES = window.CUSTOM_LOFI_FILES || [
    // Ví dụ: { title: 'Lofi Chill 1', url: './music/chill-1.mp3' }
  ];
}

const LOFI_DB_NAME = 'TinhMinhLaKeyLofiDB';
const LEGACY_LOFI_DB_NAME = 'MindSparksLofiDB';
const LOFI_DB_MIGRATED_KEY = 'tinhminh_lofi_db_migrated';

class LofiMusicPlayer {
  constructor() {
    this.audioCtx = null;
    this.isPlaying = false;
    this.currentIndex = 0;
    this.currentTrackIndex = 0;
    this.volume = 0.14; // Âm lượng mặc định 14% (nhỏ nhẹ để học bài)
    this.audioElement = null;
    this.synthLoopTimer = null;
    this.customTracks = []; // Tracks loaded from IndexedDB
    this.isSynthesizing = false;
    this.masterGainNode = null;
    this.vinylNode = null;
    this.vinylFilter = null;
    this.vinylGain = null;
    this._lofiDbPromise = null;
    this._activeBlobUrl = null;
    this._activeBlobTrackId = null;
    this._playSeq = 0;

    // Load saved volume
    try {
      const savedVol = localStorage.getItem('tinhminh_lofi_volume');
      if (savedVol !== null) {
        this.volume = Math.max(0, Math.min(1, parseFloat(savedVol)));
      }
    } catch (_) {}

    // Preset Procedural Lofi Chill Tracks (Hòa âm chuẩn Jazz & Neo-Soul)
    this.proceduralTracks = [
      {
        id: 'proc_1',
        title: 'Midnight Rain in Hanoi (Lofi Chill)',
        type: 'procedural',
        bpm: 72,
        chords: [
          // Fm9 -> Bb13 -> Ebmaj9 -> C7b13
          [174.61, 220.00, 261.63, 311.13, 349.23], // Fm9
          [116.54, 185.00, 233.08, 293.66, 349.23], // Bb13
          [155.56, 196.00, 233.08, 293.66, 349.23], // Ebmaj9
          [130.81, 164.81, 207.65, 233.08, 329.63]  // C7b13
        ],
        roots: [87.31, 58.27, 77.78, 65.41]
      },
      {
        id: 'proc_2',
        title: 'Warm Espresso & Old Books',
        type: 'procedural',
        bpm: 68,
        chords: [
          // Dmaj9 -> Bm11 -> Em9 -> A13sus4
          [146.83, 185.00, 220.00, 277.18, 329.63], // Dmaj9
          [123.47, 164.81, 220.00, 246.94, 293.66], // Bm11
          [164.81, 196.00, 246.94, 293.66, 370.00], // Em9
          [110.00, 164.81, 220.00, 293.66, 370.00]  // A13sus4
        ],
        roots: [73.42, 61.74, 82.41, 55.00]
      },
      {
        id: 'proc_3',
        title: 'Starlight Study Session',
        type: 'procedural',
        bpm: 64,
        chords: [
          // Am9 -> Fmaj9 -> Cmaj9 -> E7#9
          [110.00, 164.81, 220.00, 261.63, 329.63], // Am9
          [174.61, 220.00, 261.63, 329.63, 392.00], // Fmaj9
          [130.81, 196.00, 246.94, 261.63, 329.63], // Cmaj9
          [164.81, 207.65, 246.94, 311.13, 392.00]  // E7#9
        ],
        roots: [55.00, 87.31, 65.41, 82.41]
      },
      {
        id: 'proc_4',
        title: 'Autumn Leaves on West Lake',
        type: 'procedural',
        bpm: 74,
        chords: [
          // Gm9 -> C13 -> Fmaj9 -> Dm11
          [196.00, 233.08, 293.66, 349.23, 440.00], // Gm9
          [130.81, 196.00, 261.63, 329.63, 440.00], // C13
          [174.61, 220.00, 261.63, 329.63, 440.00], // Fmaj9
          [146.83, 220.00, 261.63, 293.66, 349.23]  // Dm11
        ],
        roots: [98.00, 65.41, 87.31, 73.42]
      }
    ];

    this.init();
    this.loadCustomTracksFromDB();
  }

  init() {
    this.initAudioElement();
    this.setupFirstInteractionAutoPlay();
    this.initCyberDropdown();
    this.syncVolumeSliders();
    this.updateUI();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !this._pagehideBound) {
      this._pagehideBound = true;
      window.addEventListener('pagehide', () => this.revokeCustomTrackUrls());
    }
  }

  // Tự động kích hoạt phát nhạc Lofi ngay ở thao tác chạm / click / phím bấm đầu tiên khi vào App
  setupFirstInteractionAutoPlay() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    if (this._firstInteractionBound) return;
    this._firstInteractionBound = true;

    const onFirstUserGesture = (e) => {
      ['pointerdown', 'touchstart', 'mousedown', 'keydown'].forEach((evtName) => {
        window.removeEventListener(evtName, onFirstUserGesture, true);
      });

      // Nếu thao tác đầu tiên của người dùng là bấm thẳng vào nút #btn-lofi-toggle
      // thì để sự kiện onclick của nút đó tự xử lý để không bị bật-tắt chồng nhau
      if (e && e.target && typeof e.target.closest === 'function' && e.target.closest('#btn-lofi-toggle')) {
        return;
      }

      if (!this.isPlaying) {
        this.play();
      }
    };

    ['pointerdown', 'touchstart', 'mousedown', 'keydown'].forEach((evtName) => {
      window.addEventListener(evtName, onFirstUserGesture, { capture: true, passive: true });
    });
  }

  initCyberDropdown() {
    if (typeof document === 'undefined') return;
    if (this._cyberDropdownBound) return;
    this._cyberDropdownBound = true;

    document.addEventListener('click', (e) => {
      const wrap = document.getElementById('lofi-track-dropdown-wrap');
      const trigger = document.getElementById('lofi-track-dropdown-trigger');
      if (!wrap || !trigger) return;

      if (trigger.contains(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        const isOpen = wrap.classList.toggle('open');
        trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        const lofiCard = wrap.closest('#settings-lofi-section, .quiz-card');
        if (lofiCard) lofiCard.classList.toggle('has-open-dropdown', isOpen);
      } else if (!wrap.contains(e.target)) {
        wrap.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        const lofiCard = wrap.closest('#settings-lofi-section, .quiz-card');
        if (lofiCard) lofiCard.classList.remove('has-open-dropdown');
      }
    });
  }

  initAudioElement() {
    if (typeof document === 'undefined' || typeof Audio === 'undefined') return;
    if (!this.audioElement) {
      this.audioElement = new Audio();
      this.audioElement.volume = this.volume;
      this.audioElement.onended = () => {
        this.nextTrack();
      };
      this.audioElement.onerror = () => {
        console.warn('[LofiPlayer] Audio file error, switching to next track');
        this.nextTrack();
      };
    }
  }

  _revokeActiveBlobUrl(urlToRevoke = this._activeBlobUrl) {
    if (typeof urlToRevoke === 'string' && urlToRevoke.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(urlToRevoke);
      } catch (_) {}
    }
    if (!urlToRevoke || urlToRevoke === this._activeBlobUrl) {
      this._activeBlobUrl = null;
      this._activeBlobTrackId = null;
    }
  }

  revokeCustomTrackUrls() {
    this._revokeActiveBlobUrl();
    if (!Array.isArray(this.customTracks)) return;
    for (const t of this.customTracks) {
      if (t && typeof t.url === 'string' && t.url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(t.url);
        } catch (_) {}
        delete t.url;
      }
    }
  }

  async _loadTrackBlobById(trackId) {
    if (!trackId || typeof indexedDB === 'undefined') return null;
    try {
      const db = await this._openLofiDB();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction('tracks', 'readonly');
        const store = tx.objectStore('tracks');
        const req = store.get(trackId);
        req.onsuccess = () => resolve(req.result?.blob || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) {
      return null;
    }
  }

  _openLofiDB() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (this._lofiDbPromise) return this._lofiDbPromise;
    this._lofiDbPromise = new Promise((resolve) => {
      try {
        const openReq = indexedDB.open(LOFI_DB_NAME, 1);
        openReq.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('tracks')) {
            db.createObjectStore('tracks', { keyPath: 'id' });
          }
        };
        openReq.onsuccess = async (e) => {
          const db = e.target.result;
          db.onclose = () => { this._lofiDbPromise = null; };
          await this._migrateLegacyLofiDBIfNeeded(db);
          resolve(db);
        };
        openReq.onerror = () => {
          this._lofiDbPromise = null;
          resolve(null);
        };
      } catch (_) {
        this._lofiDbPromise = null;
        resolve(null);
      }
    });
    return this._lofiDbPromise;
  }

  async _migrateLegacyLofiDBIfNeeded(newDb) {
    if (!newDb || !newDb.objectStoreNames || typeof newDb.transaction !== 'function' || typeof indexedDB === 'undefined') return;
    const setFlag = (val) => {
      try { localStorage.setItem(LOFI_DB_MIGRATED_KEY, val); } catch (_) {}
    };
    const reqToPromise = (req) => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IDB request failed'));
    });
    const countTracks = (dbConn) => {
      if (!dbConn.objectStoreNames || !dbConn.objectStoreNames.contains('tracks')) {
        return Promise.resolve(0);
      }
      const tx = dbConn.transaction('tracks', 'readonly');
      const store = tx.objectStore('tracks');
      if (typeof store.count === 'function') return reqToPromise(store.count());
      return reqToPromise(store.getAll()).then((rows) => (Array.isArray(rows) ? rows.length : 0));
    };
    const openLegacyIfExists = () => new Promise((resolve, reject) => {
      let upgraded = false;
      const req = indexedDB.open(LEGACY_LOFI_DB_NAME);
      req.onupgradeneeded = (e) => {
        upgraded = true;
        try {
          if (e?.target?.transaction && typeof e.target.transaction.abort === 'function') {
            e.target.transaction.abort();
          }
        } catch (_) {}
      };
      req.onsuccess = (e) => {
        const db = e?.target?.result || req.result || null;
        if (upgraded) {
          try { if (db && typeof db.close === 'function') db.close(); } catch (_) {}
          resolve(null);
          return;
        }
        resolve(db);
      };
      req.onerror = (e) => {
        if (upgraded) { resolve(null); return; }
        reject(e?.target?.error || req.error || new Error('Legacy Lofi DB open failed'));
      };
    });

    let legacyDb = null;
    try {
      let migratedFlag = null;
      try { migratedFlag = localStorage.getItem(LOFI_DB_MIGRATED_KEY); } catch (_) {}
      if (migratedFlag) return;

      const existingCount = await countTracks(newDb);
      if (existingCount > 0) {
        setFlag('skipped_non_empty');
        return;
      }

      if (typeof indexedDB.databases === 'function') {
        try {
          const dbs = await indexedDB.databases();
          if (Array.isArray(dbs) && !dbs.some((info) => info && info.name === LEGACY_LOFI_DB_NAME)) {
            setFlag('no_legacy_db');
            return;
          }
        } catch (_) {}
      }

      legacyDb = await openLegacyIfExists();
      if (!legacyDb || !legacyDb.objectStoreNames || !legacyDb.objectStoreNames.contains('tracks')) {
        setFlag('no_legacy_db');
        return;
      }

      const readTx = legacyDb.transaction('tracks', 'readonly');
      const rows = await reqToPromise(readTx.objectStore('tracks').getAll());
      const list = Array.isArray(rows) ? rows : [];

      if (list.length > 0) {
        await new Promise((resolve, reject) => {
          const writeTx = newDb.transaction('tracks', 'readwrite');
          writeTx.oncomplete = () => resolve();
          writeTx.onerror = (e) => reject(e?.target?.error || writeTx.error || new Error('Lofi migration write failed'));
          writeTx.onabort = (e) => reject(e?.target?.error || writeTx.error || new Error('Lofi migration write aborted'));
          const store = writeTx.objectStore('tracks');
          for (const rec of list) store.put(rec);
        });
      }

      const writtenCount = await countTracks(newDb);
      if (writtenCount !== list.length) {
        throw new Error(`Lofi migration count mismatch: expected ${list.length}, got ${writtenCount}`);
      }
      setFlag('migrated');
    } catch (err) {
      console.warn(`[LofiPlayer] Legacy ${LEGACY_LOFI_DB_NAME} migration failed:`, err);
    } finally {
      try {
        if (legacyDb && typeof legacyDb.close === 'function') legacyDb.close();
      } catch (_) {}
    }
  }

  async loadCustomTracksFromDB() {
    if (typeof indexedDB === 'undefined') return;
    try {
      const db = await this._openLofiDB();
      if (!db) return;
      const tx = db.transaction('tracks', 'readonly');
      const store = tx.objectStore('tracks');
      const getReq = store.getAll();
      getReq.onsuccess = () => {
        const files = getReq.result || [];
        this.revokeCustomTrackUrls();
        this.customTracks = files.map((f, idx) => {
          const cleanTitle = String(f.title || f.name || `Track ${idx + 1}`).replace(/[\x00-\x1F\x7F]/g, '').trim() || `Track ${idx + 1}`;
          return {
            id: f.id,
            title: cleanTitle,
            type: 'uploaded'
          };
        });
        this.updateUI();
      };
    } catch (err) {
      console.warn('[LofiPlayer] Error loading tracks from IndexedDB:', err);
    }
  }

  async saveTrackToDB(file) {
    if (!file) return null;
    const cleanTitle = String(file.name || '').replace(/\.[^/.]+$/, '').replace(/[\x00-\x1F\x7F]/g, '').trim() || 'Untitled Track';
    const trackRecord = {
      id: 'lofi_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      name: cleanTitle,
      title: cleanTitle,
      blob: file,
      addedAt: Date.now()
    };

    try {
      const db = await this._openLofiDB();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction('tracks', 'readwrite');
        const store = tx.objectStore('tracks');
        store.put(trackRecord);
        tx.oncomplete = () => {
          this.customTracks.push({
            id: trackRecord.id,
            title: trackRecord.title,
            type: 'uploaded'
          });
          this.updateUI();
          resolve(trackRecord);
        };
        tx.onerror = () => resolve(null);
      });
    } catch (_) {
      return null;
    }
  }

  getAllTracks() {
    const list = [...this.proceduralTracks];
    const customFiles = (typeof window !== 'undefined' && Array.isArray(window.CUSTOM_LOFI_FILES))
      ? window.CUSTOM_LOFI_FILES
      : [];
    customFiles.forEach((f, idx) => {
      if (f && f.url) {
        const cleanTitle = String(f.title || `Track ${idx + 1}`).replace(/[\x00-\x1F\x7F]/g, '').trim() || `Track ${idx + 1}`;
        list.push({
          id: 'custom_file_' + idx,
          title: cleanTitle,
          type: 'file',
          url: f.url
        });
      }
    });
    this.customTracks.forEach(t => list.push(t));
    return list;
  }

  _escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  getCurrentTrack() {
    const tracks = this.getAllTracks();
    if (this.currentTrackIndex >= tracks.length) {
      this.currentTrackIndex = 0;
    }
    this.currentIndex = this.currentTrackIndex;
    return tracks[this.currentTrackIndex] || this.proceduralTracks[0];
  }

  ensureAudioContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.audioCtx = new AudioCtx();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  async togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      await this.play();
    }
  }

  async play() {
    const playSeq = ++this._playSeq;
    this.isPlaying = true;
    const track = this.getCurrentTrack();

    if (track.type === 'procedural') {
      const prevBlobUrl = this._activeBlobUrl;
      if (this.audioElement) {
        this.audioElement.pause();
        this.audioElement.removeAttribute?.('src');
      }
      this._activeBlobUrl = null;
      this._activeBlobTrackId = null;
      if (prevBlobUrl) this._revokeActiveBlobUrl(prevBlobUrl);
      this.ensureAudioContext();
      this.startProceduralSynth(track);
    } else if (track.type === 'uploaded') {
      this.stopProceduralSynth();
      this.initAudioElement();
      let resolvedUrl = track.url || null;
      let createdNewBlobUrl = false;
      if (!resolvedUrl) {
        if (this._activeBlobTrackId === track.id && this._activeBlobUrl) {
          resolvedUrl = this._activeBlobUrl;
        } else {
          const blob = await this._loadTrackBlobById(track.id);
          if (playSeq !== this._playSeq || !this.isPlaying) return;
          if (blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            resolvedUrl = URL.createObjectURL(blob);
            createdNewBlobUrl = true;
          }
        }
      }
      if (!resolvedUrl || !this.audioElement) {
        this.updateUI();
        return;
      }
      const prevBlobUrl = this._activeBlobUrl;
      this.audioElement.src = resolvedUrl;
      this.audioElement.volume = this.volume;
      if (createdNewBlobUrl) {
        this._activeBlobUrl = resolvedUrl;
        this._activeBlobTrackId = track.id;
      } else if (resolvedUrl !== prevBlobUrl) {
        this._activeBlobUrl = null;
        this._activeBlobTrackId = null;
      }
      if (prevBlobUrl && prevBlobUrl !== resolvedUrl) {
        this._revokeActiveBlobUrl(prevBlobUrl);
      }
      try {
        await this.audioElement.play();
      } catch (err) {
        console.warn('[LofiPlayer] Direct audio play prevented:', err);
      }
    } else if (track.url) {
      this.stopProceduralSynth();
      this.initAudioElement();
      const prevBlobUrl = this._activeBlobUrl;
      this.audioElement.src = track.url;
      this.audioElement.volume = this.volume;
      this._activeBlobUrl = null;
      this._activeBlobTrackId = null;
      if (prevBlobUrl) this._revokeActiveBlobUrl(prevBlobUrl);
      try {
        await this.audioElement.play();
      } catch (err) {
        console.warn('[LofiPlayer] Direct audio play prevented:', err);
      }
    }
    this.updateUI();
  }

  pause() {
    this.isPlaying = false;
    this.stopProceduralSynth();
    if (this.audioElement) {
      this.audioElement.pause();
    }
    this.updateUI();
  }

  stop() {
    this.isPlaying = false;
    this.stopProceduralSynth();
    if (this.audioElement) {
      try {
        this.audioElement.pause();
        this.audioElement.currentTime = 0;
      } catch (_) {}
    }
    this.updateUI();
  }

  selectTrack(trackKey, event) {
    if (event) {
      if (typeof event.preventDefault === 'function') event.preventDefault();
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
    }

    const allTracks = this.getAllTracks ? this.getAllTracks() : (this.tracks || []);
    if (!allTracks.length) return;

    // Hỗ trợ cả truyền vào index số (0, 1, 2...), chuỗi số ("0", "1"), hoặc id / title của bài nhạc
    let resolvedIdx = -1;
    if (typeof trackKey === 'number' && trackKey >= 0 && trackKey < allTracks.length) {
      resolvedIdx = trackKey;
    } else if (typeof trackKey === 'string' && /^\d+$/.test(trackKey.trim())) {
      const parsed = parseInt(trackKey.trim(), 10);
      if (parsed >= 0 && parsed < allTracks.length) resolvedIdx = parsed;
    }
    if (resolvedIdx === -1) {
      resolvedIdx = allTracks.findIndex(
        (t, i) => String(t.id) === String(trackKey) || String(t.title) === String(trackKey) || i === trackKey
      );
    }
    if (resolvedIdx === -1) resolvedIdx = 0;

    // 1. Dừng ngay lập tức bài nhạc đang phát (cả Procedural WebAudio lẫn thẻ <audio>)
    this.stop();

    // 2. Cập nhật index bài nhạc mới & lưu vào localStorage
    this.currentIndex = resolvedIdx;
    this.currentTrackIndex = resolvedIdx;
    try {
      localStorage.setItem('tinhminhlakey_lofi_track_idx', String(resolvedIdx));
      localStorage.setItem('tinhminh_lofi_track_index', String(resolvedIdx));
    } catch (_) {}

    // 3. Phát ngay bài nhạc mới vừa chọn!
    this.play();

    // 4. Cập nhật toàn bộ nhãn tên bài hát trên Trang chủ + trong Cài đặt + đóng Dropdown
    this.updateUI();
    const wrap = document.getElementById('lofi-track-dropdown-wrap');
    if (wrap) {
      wrap.classList.remove('open');
      const lofiCard = wrap.closest('#settings-lofi-section, .quiz-card');
      if (lofiCard) lofiCard.classList.remove('has-open-dropdown');
    }
    const menu = document.getElementById('lofi-track-dropdown-menu');
    if (menu) menu.classList.remove('open', 'show');
  }

  nextTrack() {
    const tracks = this.getAllTracks();
    if (!tracks.length) return;
    if (!Number.isInteger(this.currentIndex)) this.currentIndex = this.currentTrackIndex || 0;
    this.selectTrack((this.currentIndex + 1) % tracks.length);
  }

  prevTrack() {
    const tracks = this.getAllTracks();
    if (!tracks.length) return;
    if (!Number.isInteger(this.currentIndex)) this.currentIndex = this.currentTrackIndex || 0;
    this.selectTrack((this.currentIndex - 1 + tracks.length) % tracks.length);
  }

  setTrack(index) {
    this.selectTrack(index);
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.audioElement) {
      this.audioElement.volume = this.volume;
    }
    if (this.masterGainNode && this.audioCtx) {
      this.masterGainNode.gain.setValueAtTime(this.volume, this.audioCtx.currentTime);
    }
    try {
      localStorage.setItem('tinhminh_lofi_volume', String(this.volume));
    } catch (_) {}
    this.syncVolumeSliders();
  }

  syncVolumeSliders() {
    if (typeof document === 'undefined') return;
    const sliders = [
      document.getElementById('setting-lofi-volume'),
      document.getElementById('lofi-volume-slider'),
      ...Array.from(document.querySelectorAll('.lofi-volume-slider') || [])
    ].filter(Boolean);

    const pct = Math.max(0, Math.min(100, this.volume * 100));
    const pctStr = `${pct.toFixed(1)}%`;

    sliders.forEach(slider => {
      slider.style.setProperty('--slider-pct', pctStr);
      slider.value = String(Math.round(pct));
    });

    const label = document.getElementById('lofi-volume-label');
    if (label) {
      label.textContent = `${Math.round(pct)}%`;
    }
  }

  triggerUpload() {
    const fileInput = document.getElementById('lofi-file-upload');
    if (fileInput) fileInput.click();
  }

  async handleFilesUpload(event) {
    const files = event?.target?.files;
    if (!files || files.length === 0) return;
    for (let i = 0; i < files.length; i++) {
      await this.saveTrackToDB(files[i]);
    }
    if (typeof App !== 'undefined' && App.showToast) {
      App.showToast(`Đã thêm ${files.length} bài nhạc Lofi của bạn thành công!`, 'success');
    }
    this.currentTrackIndex = this.getAllTracks().length - 1;
    this.currentIndex = this.currentTrackIndex;
    this.play();
  }

  // --- PROCEDURAL SYNTHESIS ENGINE (Warm Rhodes + Jazz Chords + Vinyl Noise) ---
  startProceduralSynth(track) {
    if (!this.audioCtx) return;
    this.stopProceduralSynth();
    this.isSynthesizing = true;

    // Master Gain
    this.masterGainNode = this.audioCtx.createGain();
    this.masterGainNode.gain.setValueAtTime(this.volume, this.audioCtx.currentTime);
    this.masterGainNode.connect(this.audioCtx.destination);

    // Warm Vinyl / Rain Atmosphere Generator
    this.startVinylAtmosphere();

    const bpm = track.bpm || 70;
    const barDuration = (60 / bpm) * 4; // 4 beats per chord
    const chords = track.chords;
    const roots = track.roots;
    let chordIdx = 0;

    const playChordBar = () => {
      if (!this.isSynthesizing || !this.isPlaying) return;
      const now = this.audioCtx.currentTime;
      const chord = chords[chordIdx % chords.length];
      const root = roots[chordIdx % roots.length];

      // 1. Play Soft Rhodes Electric Piano Chord
      this.playRhodesChord(chord, now, barDuration * 0.95);

      // 2. Play Deep Mellow Sub-bass
      this.playMellowSubBass(root, now, barDuration * 0.92);

      chordIdx++;
      this.synthLoopTimer = setTimeout(playChordBar, barDuration * 1000);
    };

    playChordBar();
  }

  stopProceduralSynth() {
    this.isSynthesizing = false;
    if (this.synthLoopTimer) {
      clearTimeout(this.synthLoopTimer);
      this.synthLoopTimer = null;
    }
    if (this.vinylNode) {
      try {
        this.vinylNode.stop();
        this.vinylNode.disconnect();
      } catch (_) {}
      this.vinylNode = null;
    }
    if (this.vinylFilter) {
      try { this.vinylFilter.disconnect(); } catch (_) {}
      this.vinylFilter = null;
    }
    if (this.vinylGain) {
      try { this.vinylGain.disconnect(); } catch (_) {}
      this.vinylGain = null;
    }
    if (this.masterGainNode) {
      try { this.masterGainNode.disconnect(); } catch (_) {}
      this.masterGainNode = null;
    }
  }

  startVinylAtmosphere() {
    if (!this.audioCtx || !this.masterGainNode) return;
    try {
      const bufferSize = this.audioCtx.sampleRate * 2;
      const buffer = this.audioCtx.createBuffer(1, bufferSize, this.audioCtx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        // Soft pink noise with occasional vinyl pops
        const white = Math.random() * 2 - 1;
        const pop = (Math.random() < 0.0004) ? (Math.random() * 2 - 1) * 0.6 : 0;
        data[i] = white * 0.03 + pop;
      }

      this.vinylNode = this.audioCtx.createBufferSource();
      this.vinylNode.buffer = buffer;
      this.vinylNode.loop = true;

      const filter = this.audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 850;
      this.vinylFilter = filter;

      const gain = this.audioCtx.createGain();
      gain.gain.value = 0.28;
      this.vinylGain = gain;

      this.vinylNode.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGainNode);
      this.vinylNode.start();
    } catch (_) {}
  }

  playRhodesChord(freqs, startTime, duration) {
    if (!this.audioCtx || !this.masterGainNode) return;
    freqs.forEach((freq, i) => {
      // Warm Rhodes Voice: Sine + Triangle with slight detuning
      const osc = this.audioCtx.createOscillator();
      const oscTri = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      const filter = this.audioCtx.createBiquadFilter();

      osc.type = 'sine';
      osc.frequency.value = freq;

      oscTri.type = 'triangle';
      oscTri.frequency.value = freq * 1.002; // subtle chorus

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(650 + i * 80, startTime);
      filter.frequency.exponentialRampToValueAtTime(320, startTime + duration);

      // Soft Bell Attack, warm mellow decay
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(0.08 / freqs.length, startTime + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.00005, startTime + duration);

      osc.connect(filter);
      oscTri.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGainNode);

      osc.onended = () => {
        try {
          osc.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch (_) {}
      };
      oscTri.onended = () => {
        try {
          oscTri.disconnect();
        } catch (_) {}
      };

      osc.start(startTime);
      oscTri.start(startTime);
      osc.stop(startTime + duration);
      oscTri.stop(startTime + duration);
    });
  }

  playMellowSubBass(freq, startTime, duration) {
    if (!this.audioCtx || !this.masterGainNode) return;
    const osc = this.audioCtx.createOscillator();
    const gain = this.audioCtx.createGain();
    const filter = this.audioCtx.createBiquadFilter();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.value = 160;

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.12, startTime + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGainNode);

    osc.onended = () => {
      try {
        osc.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch (_) {}
    };

    osc.start(startTime);
    osc.stop(startTime + duration);
  }

  updateUI() {
    const track = this.getCurrentTrack();
    const nameEl = document.getElementById('lofi-current-track-name');
    if (nameEl && track) {
      nameEl.textContent = track.title;
    }

    const playIcon = document.getElementById('lofi-play-icon');
    if (playIcon) {
      if (this.isPlaying) {
        // Pause icon: two bars
        playIcon.innerHTML = '<rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect>';
      } else {
        // Play icon: triangle
        playIcon.innerHTML = '<polygon points="5 3 19 12 5 21 5 3"></polygon>';
      }
    }

    const eqBars = document.getElementById('lofi-eq-bars');
    if (eqBars) {
      eqBars.classList.toggle('playing', this.isPlaying);
    }

    // Sync Settings elements if available
    this.syncVolumeSliders();
    const setVol = document.getElementById('setting-lofi-volume');
    if (setVol) {
      setVol.value = Math.round(this.volume * 100);
      if (!setVol.classList.contains('lofi-volume-slider')) {
        setVol.classList.add('lofi-volume-slider');
      }
    }
    const tracks = this.getAllTracks();
    const setTrack = document.getElementById('setting-lofi-track');
    if (setTrack) {
      setTrack.innerHTML = tracks.map((t, idx) => `
        <option value="${idx}" ${idx === this.currentTrackIndex ? 'selected' : ''}>
          ${idx + 1}. ${this._escapeHtml(t.title)}
        </option>
      `).join('');
    }

    // Sync CyberDropdown in Settings
    const ddLabel = document.getElementById('lofi-track-current-label');
    const curTrack = this.getCurrentTrack();
    if (ddLabel && curTrack) {
      ddLabel.textContent = `${this.currentTrackIndex + 1}. ${curTrack.title}`;
    }
    const ddMenu = document.getElementById('lofi-track-dropdown-menu');
    if (ddMenu) {
      ddMenu.innerHTML = tracks.map((t, idx) => `
        <button type="button" class="cyber-dropdown-item ${idx === this.currentTrackIndex ? 'active' : ''}"
                data-track-index="${idx}"
                role="option"
                aria-selected="${idx === this.currentTrackIndex ? 'true' : 'false'}"
                data-action="lofi-select-track" data-idx="${idx}">
          <span class="lofi-track-index">${idx + 1}.</span>
          <span class="lofi-track-title">${this._escapeHtml(t.title)}</span>
          ${idx === this.currentTrackIndex ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" class="lofi-track-check"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
        </button>
      `).join('');
    }
  }
}

// Global Singleton
const LofiPlayer = (typeof document !== 'undefined') ? new LofiMusicPlayer() : null;
if (typeof window !== 'undefined') {
  if (LofiPlayer) window.LofiPlayer = LofiPlayer;
  window.LofiMusicPlayer = LofiMusicPlayer;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LofiMusicPlayer, LofiPlayer };
}
