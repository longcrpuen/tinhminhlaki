export const DEFAULT_THEME_WALLPAPERS = [
  './backgrounds/bg-2.webp',
  './backgrounds/bg-noir-mono.webp',
  './backgrounds/bg-white-orange.webp'
];

export const mediaModule = {
  _currentBgBlobUrl: null,
  _preloadedWallpapers: new Map(),
  _wallpapersPreloadScheduled: false,
  _lightboxState: { images: [], index: 0 },
  _lightboxReqSeq: 0,
  _editCardImages: { question: [], a: null, b: null, c: null, d: null },
  _mediaUrlCache: null,
  _mediaInFlight: null,
  _mediaUrlCacheMax: 120,
  _mediaHydrationScheduled: false,
  _stagedEditMediaIds: null,

  _getMediaUrlCache() {
    if (!(this._mediaUrlCache instanceof Map)) {
      this._mediaUrlCache = new Map();
    }
    return this._mediaUrlCache;
  },

  _getMediaInFlightMap() {
    if (!(this._mediaInFlight instanceof Map)) {
      this._mediaInFlight = new Map();
    }
    return this._mediaInFlight;
  },

  _extractMediaIdFromRef(refOrId) {
    if (typeof refOrId !== 'string') return '';
    const trimmed = refOrId.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('media:')) {
      const id = trimmed.slice(6);
      return /^[a-zA-Z0-9_-]{1,128}$/.test(id) ? id : '';
    }
    return /^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) ? trimmed : '';
  },

  _getCachedMediaObjectUrl(refOrId) {
    const mediaId = this._extractMediaIdFromRef(refOrId);
    if (!mediaId) return '';
    const cache = this._getMediaUrlCache();
    const url = cache.get(mediaId);
    if (!url) return '';
    // Touch LRU order
    cache.delete(mediaId);
    cache.set(mediaId, url);
    return url;
  },

  _cacheMediaObjectUrl(mediaId, blob) {
    if (!mediaId || !blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
    const cache = this._getMediaUrlCache();
    const existing = cache.get(mediaId);
    if (existing) {
      cache.delete(mediaId);
      cache.set(mediaId, existing);
      return existing;
    }
    const maxEntries = this._mediaUrlCacheMax || 120;
    while (cache.size >= maxEntries) {
      const oldestKey = cache.keys().next().value;
      const oldestUrl = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (oldestUrl && typeof URL.revokeObjectURL === 'function') {
        try { URL.revokeObjectURL(oldestUrl); } catch (_) {}
      }
    }
    const objectUrl = URL.createObjectURL(blob);
    cache.set(mediaId, objectUrl);
    return objectUrl;
  },

  revokeMediaUrl(idOrRef) {
    const mediaId = this._extractMediaIdFromRef(idOrRef);
    if (!mediaId || !(this._mediaUrlCache instanceof Map)) return false;
    const url = this._mediaUrlCache.get(mediaId);
    this._mediaUrlCache.delete(mediaId);
    if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(url); } catch (_) {}
    }
    return Boolean(url);
  },

  revokeMediaUrls(ids) {
    if (!ids) return 0;
    const list = Array.isArray(ids) || ids instanceof Set ? Array.from(ids) : [ids];
    let count = 0;
    for (let i = 0; i < list.length; i++) {
      if (this.revokeMediaUrl(list[i])) count++;
    }
    return count;
  },

  revokeAllMediaUrls() {
    if (this._mediaInFlight instanceof Map) {
      this._mediaInFlight.clear();
    }
    if (!(this._mediaUrlCache instanceof Map)) return 0;
    let count = 0;
    for (const url of this._mediaUrlCache.values()) {
      if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try { URL.revokeObjectURL(url); } catch (_) {}
      }
      count++;
    }
    this._mediaUrlCache.clear();
    return count;
  },

  async resolveMediaUrl(refOrUrl) {
    if (typeof refOrUrl !== 'string') return '';
    const trimmed = refOrUrl.trim();
    if (!trimmed) return '';
    if (!trimmed.startsWith('media:')) {
      return typeof this.sanitizeImageUrl === 'function'
        ? this.sanitizeImageUrl(trimmed, { allowBlob: true })
        : trimmed;
    }
    const mediaId = this._extractMediaIdFromRef(trimmed);
    if (!mediaId) return '';

    const cached = this._getCachedMediaObjectUrl(mediaId);
    if (cached) return cached;

    const inFlight = this._getMediaInFlightMap();
    if (inFlight.has(mediaId)) {
      return inFlight.get(mediaId);
    }

    const promise = (async () => {
      try {
        if (typeof db === 'undefined' || !db || typeof db.getMediaBlob !== 'function') return '';
        const blob = await db.getMediaBlob(mediaId);
        if (!blob) return '';
        return this._cacheMediaObjectUrl(mediaId, blob);
      } catch (err) {
        console.warn('[Media] Failed to resolve media blob:', mediaId, err);
        return '';
      } finally {
        inFlight.delete(mediaId);
      }
    })();

    inFlight.set(mediaId, promise);
    return promise;
  },

  _scheduleMediaHydration() {
    if (this._mediaHydrationScheduled || typeof document === 'undefined') return;
    this._mediaHydrationScheduled = true;
    const run = () => {
      this._mediaHydrationScheduled = false;
      this.hydrateMediaImages(document);
    };
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(run);
    } else {
      Promise.resolve().then(run);
    }
  },

  async hydrateMediaImages(root = (typeof document !== 'undefined' ? document : null)) {
    if (!root || typeof root.querySelectorAll !== 'function') return 0;
    const imgs = root.querySelectorAll('img[data-media-ref]');
    if (!imgs || imgs.length === 0) return 0;

    let hydrated = 0;
    const tasks = [];
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      const ref = typeof img.getAttribute === 'function' ? img.getAttribute('data-media-ref') : '';
      if (!ref || !ref.startsWith('media:')) continue;

      const cached = this._getCachedMediaObjectUrl(ref);
      const currentSrc = typeof img.getAttribute === 'function' ? img.getAttribute('src') : img.src;
      if (cached) {
        if (currentSrc !== cached) {
          img.src = cached;
        }
        if (img.classList) img.classList.remove('card-media-pending');
        hydrated++;
        continue;
      }

      tasks.push(
        this.resolveMediaUrl(ref).then((blobUrl) => {
          if (!blobUrl) return;
          const stillRef = typeof img.getAttribute === 'function' ? img.getAttribute('data-media-ref') : '';
          if (stillRef === ref) {
            img.src = blobUrl;
            if (img.classList) img.classList.remove('card-media-pending');
            hydrated++;
          }
        })
      );
    }
    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
    return hydrated;
  },

  async cleanupStagedEditMedia() {
    if (!(this._stagedEditMediaIds instanceof Set) || this._stagedEditMediaIds.size === 0) return 0;
    this._stagedEditMediaIds.clear();
    if (typeof db !== 'undefined' && db && typeof db.gcOrphanedMedia === 'function') {
      try {
        const res = await db.gcOrphanedMedia();
        return res?.deletedCount || 0;
      } catch (_) {
        return 0;
      }
    }
    return 0;
  },

  async _compressImageToBlob(file, maxDim = 1920, quality = 0.80) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        try {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Không thể khởi tạo Canvas 2D context.');

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);

          if (canvas.toBlob) {
            canvas.toBlob((blob) => {
              if (blob && blob.size > 0) {
                resolve(blob);
              } else {
                canvas.toBlob((jpegBlob) => {
                  if (jpegBlob && jpegBlob.size > 0) {
                    resolve(jpegBlob);
                  } else {
                    reject(new Error('Không thể tạo file ảnh Blob nén.'));
                  }
                }, 'image/jpeg', 0.82);
              }
            }, 'image/webp', quality);
          } else {
            const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
            fetch(dataUrl).then(res => res.blob()).then(resolve).catch(reject);
          }
        } catch (canvasErr) {
          reject(canvasErr);
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Không thể đọc file ảnh qua đối tượng Image.'));
      };

      img.src = objectUrl;
    });
  },

  async compressImageToWebP(fileOrBlob, maxWidth = 880, quality = 0.78) {
    if (!fileOrBlob || typeof document === 'undefined') return null;

    return this._renderImageOnCanvas(fileOrBlob, maxWidth, (canvas) => {
      let dataUrl = canvas.toDataURL('image/webp', quality);
      if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
      return dataUrl;
    });
  },

  async compressImageToWebPBlob(fileOrBlob, maxWidth = 880, quality = 0.78) {
    if (!fileOrBlob || typeof document === 'undefined') return null;

    return this._renderImageOnCanvas(fileOrBlob, maxWidth, (canvas) => {
      if (typeof canvas.toBlob === 'function') {
        return new Promise((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob && blob.size > 0) {
              resolve(blob);
            } else {
              canvas.toBlob((jpegBlob) => {
                if (jpegBlob && jpegBlob.size > 0) resolve(jpegBlob);
                else reject(new Error('Không thể nén ảnh sang Blob'));
              }, 'image/jpeg', quality);
            }
          }, 'image/webp', quality);
        });
      }
      let dataUrl = canvas.toDataURL('image/webp', quality);
      if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
      if (typeof db !== 'undefined' && db && typeof db._dataUrlToBlob === 'function') {
        return db._dataUrlToBlob(dataUrl);
      }
      return fetch(dataUrl).then(res => res.blob());
    });
  },

  async _renderImageOnCanvas(fileOrBlob, maxWidth, exportFn) {
    return new Promise((resolve, reject) => {
      const renderToCanvas = (sourceObj, origWidth, origHeight, cleanupFn) => {
        try {
          let w = origWidth;
          let h = origHeight;
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            if (cleanupFn) cleanupFn();
            return reject(new Error('Canvas 2D context không khả dụng'));
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(sourceObj, 0, 0, w, h);

          Promise.resolve(exportFn(canvas)).then(
            (out) => { if (cleanupFn) cleanupFn(); resolve(out); },
            (err) => { if (cleanupFn) cleanupFn(); reject(err); }
          );
        } catch (err) {
          if (cleanupFn) cleanupFn();
          reject(err);
        }
      };

      if (typeof fileOrBlob === 'string') {
        const img = new Image();
        img.onload = () => renderToCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height, null);
        img.onerror = () => reject(new Error('Không thể tải ảnh từ URL string'));
        img.src = fileOrBlob;
        return;
      }

      if (typeof createImageBitmap === 'function') {
        createImageBitmap(fileOrBlob).then(bitmap => {
          renderToCanvas(bitmap, bitmap.width, bitmap.height, () => {
            if (typeof bitmap.close === 'function') bitmap.close();
          });
        }).catch(() => {
          const objectUrl = URL.createObjectURL(fileOrBlob);
          const img = new Image();
          img.onload = () => renderToCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height, () => URL.revokeObjectURL(objectUrl));
          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Không thể tải ảnh qua Image fallback'));
          };
          img.src = objectUrl;
        });
      } else {
        const objectUrl = URL.createObjectURL(fileOrBlob);
        const img = new Image();
        img.onload = () => renderToCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height, () => URL.revokeObjectURL(objectUrl));
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Không thể tải ảnh'));
        };
        img.src = objectUrl;
      }
    });
  },

  async persistCardImageFile(fileOrBlob, maxWidth = 880, quality = 0.78) {
    const canUseMediaStore =
      typeof db !== 'undefined' &&
      db &&
      typeof db.putMediaBlob === 'function' &&
      typeof db._hasMediaStore === 'function' &&
      db._hasMediaStore();

    if (canUseMediaStore) {
      const blob = await this.compressImageToWebPBlob(fileOrBlob, maxWidth, quality);
      if (!blob) return null;
      const mediaId = await db.putMediaBlob(blob);
      this._cacheMediaObjectUrl(mediaId, blob);
      if (!(this._stagedEditMediaIds instanceof Set)) {
        this._stagedEditMediaIds = new Set();
      }
      this._stagedEditMediaIds.add(mediaId);
      return `media:${mediaId}`;
    }

    return this.compressImageToWebP(fileOrBlob, maxWidth, quality);
  },

  renderCardImageHtml(src, alt = 'Hình minh họa', compact = false) {
    if (!src || typeof src !== 'string' || !src.trim()) return '';
    const cleanSrc = typeof this.sanitizeImageUrl === 'function'
      ? this.sanitizeImageUrl(src, { allowBlob: true })
      : (typeof sanitizeImageUrl === 'function' ? sanitizeImageUrl(src, { allowBlob: true }) : '');
    if (!cleanSrc) return '';
    const cleanAlt = this._escapeHtml(alt || 'Hình minh họa');
    const compactClass = compact ? ' card-media-compact' : '';
    if (cleanSrc.startsWith('media:')) {
      const mediaId = cleanSrc.slice(6);
      const cachedUrl = (this._mediaUrlCache instanceof Map) ? this._mediaUrlCache.get(mediaId) : '';
      const escapedRef = this._escapeHtml(cleanSrc);
      if (cachedUrl) {
        return `<div class="card-media-wrap${compactClass}"><img src="${this._escapeHtml(cachedUrl)}" data-media-ref="${escapedRef}" alt="${cleanAlt}" role="button" tabindex="0" aria-label="Phóng to ảnh" loading="lazy" decoding="async" data-action="open-lightbox-self" data-stop-propagation="true" title="Bấm để phóng to"></div>`;
      }
      if (typeof this._scheduleMediaHydration === 'function') {
        this._scheduleMediaHydration();
      }
      return `<div class="card-media-wrap${compactClass}"><img class="card-media-pending" data-media-ref="${escapedRef}" alt="${cleanAlt}" role="button" tabindex="0" aria-label="Phóng to ảnh" loading="lazy" decoding="async" data-action="open-lightbox-self" data-stop-propagation="true" title="Bấm để phóng to"></div>`;
    }
    return `<div class="card-media-wrap${compactClass}"><img src="${this._escapeHtml(cleanSrc)}" alt="${cleanAlt}" role="button" tabindex="0" aria-label="Phóng to ảnh" loading="lazy" decoding="async" data-action="open-lightbox-self" data-stop-propagation="true" title="Bấm để phóng to"></div>`;
  },

  openImageLightbox(src) {
    const gallery = Array.isArray(arguments[1])
      ? arguments[1].map((s) => this.sanitizeImageUrl(s, { allowBlob: true })).filter(Boolean)
      : [];
    const requestedIdx = typeof arguments[2] === 'number' ? arguments[2] : -1;
    const cleanSrc = this.sanitizeImageUrl(src, { allowBlob: true });
    const images = gallery.length > 0 ? gallery : (cleanSrc ? [cleanSrc] : []);
    if (images.length === 0) return;
    if (typeof window !== 'undefined' && images.length === 1 && images[0] === window.location.href) return;

    let idx = requestedIdx;
    if (idx < 0 || idx >= images.length) {
      idx = cleanSrc ? images.indexOf(cleanSrc) : 0;
      if (idx < 0) idx = 0;
    }

    this._lightboxState = { images, index: idx };
    const modal = document.getElementById('modal-lightbox');
    if (modal) {
      this._setLightboxZoom(false);
      this._updateLightboxView();
      this._showModal(modal);
    }
  },

  closeImageLightbox(e) {
    if (e && e.target && typeof e.target.closest === 'function' && e.target.closest('.lightbox-content') && !e.target.closest('.lightbox-close')) {
      return;
    }
    this._lightboxState = { images: [], index: 0 };
    this._setLightboxZoom(false);
    this._lightboxReqSeq = (this._lightboxReqSeq || 0) + 1;
    const prevBtn = document.getElementById('lightbox-prev');
    const nextBtn = document.getElementById('lightbox-next');
    const counterEl = document.getElementById('lightbox-counter');
    if (prevBtn) prevBtn.style.display = 'none';
    if (nextBtn) nextBtn.style.display = 'none';
    if (counterEl) counterEl.style.display = 'none';
    const modal = document.getElementById('modal-lightbox');
    if (modal) {
      this._closeModal(modal);
      const img = document.getElementById('lightbox-image');
      if (img) {
        if (typeof img.removeAttribute === 'function') {
          img.removeAttribute('src');
          img.removeAttribute('data-media-ref');
        } else {
          img.src = '';
        }
        if (img.classList) img.classList.remove('card-media-pending');
      }
    }
  },

  _updateLightboxView() {
    const state = this._lightboxState || { images: [], index: 0 };
    const images = Array.isArray(state.images) ? state.images : [];
    const total = images.length;
    if (total === 0) return;
    const idx = ((state.index % total) + total) % total;
    state.index = idx;

    const img = document.getElementById('lightbox-image');
    const safeLightboxSrc = this.sanitizeImageUrl(images[idx], { allowBlob: true });
    if (!safeLightboxSrc) return;
    if (img) {
      img.alt = total > 1 ? `Ảnh phóng to (${idx + 1}/${total})` : 'Ảnh phóng to';
      if (safeLightboxSrc.startsWith('media:')) {
        if (typeof img.setAttribute === 'function') img.setAttribute('data-media-ref', safeLightboxSrc);
        const cached = this._getCachedMediaObjectUrl(safeLightboxSrc);
        if (cached) {
          this._lightboxReqSeq = (this._lightboxReqSeq || 0) + 1;
          if (img.classList) img.classList.remove('card-media-pending');
          img.src = cached;
        } else {
          const reqSeq = (this._lightboxReqSeq = (this._lightboxReqSeq || 0) + 1);
          if (typeof img.removeAttribute === 'function') img.removeAttribute('src');
          else img.src = '';
          if (img.classList) img.classList.add('card-media-pending');
          this.resolveMediaUrl(safeLightboxSrc).then((blobUrl) => {
            if (reqSeq !== this._lightboxReqSeq) return;
            const activeModal = typeof document !== 'undefined' ? document.getElementById('modal-lightbox') : null;
            if (activeModal && !activeModal.classList.contains('show') && !activeModal.classList.contains('active')) return;
            if (blobUrl) {
              img.src = blobUrl;
              if (img.classList) img.classList.remove('card-media-pending');
            }
          });
        }
      } else {
        this._lightboxReqSeq = (this._lightboxReqSeq || 0) + 1;
        if (typeof img.removeAttribute === 'function') img.removeAttribute('data-media-ref');
        if (img.classList) img.classList.remove('card-media-pending');
        img.src = safeLightboxSrc;
      }
    }
    const showNav = total >= 2;
    const prevBtn = document.getElementById('lightbox-prev');
    const nextBtn = document.getElementById('lightbox-next');
    const counterEl = document.getElementById('lightbox-counter');
    if (prevBtn) prevBtn.style.display = showNav ? 'flex' : 'none';
    if (nextBtn) nextBtn.style.display = showNav ? 'flex' : 'none';
    if (counterEl) {
      counterEl.style.display = showNav ? 'inline-flex' : 'none';
      if (showNav) counterEl.textContent = `${idx + 1} / ${total}`;
    }
  },

  navigateLightbox(delta) {
    const state = this._lightboxState;
    if (!state || !Array.isArray(state.images) || state.images.length < 2) return;
    const len = state.images.length;
    state.index = (state.index + delta + len) % len;
    this._setLightboxZoom(false);
    this._updateLightboxView();
  },

  _setLightboxZoom(zoomed) {
    const modal = document.getElementById('modal-lightbox');
    if (!modal || !modal.classList) return;
    if (zoomed) modal.classList.add('is-zoomed');
    else modal.classList.remove('is-zoomed');
    const btn = document.getElementById('lightbox-zoom');
    if (btn) {
      btn.setAttribute('aria-pressed', zoomed ? 'true' : 'false');
      btn.setAttribute('aria-label', zoomed ? 'Thu nhỏ ảnh' : 'Phóng to ảnh');
      btn.textContent = zoomed ? '−' : '+';
    }
  },

  toggleLightboxZoom() {
    const modal = document.getElementById('modal-lightbox');
    if (modal && modal.classList) this._setLightboxZoom(!modal.classList.contains('is-zoomed'));
  },

  openImageLightboxFromEl(imgEl) {
    if (!imgEl) return;
    const readImgRef = (el) => (
      (typeof el.getAttribute === 'function'
        ? (el.getAttribute('data-media-ref') || el.getAttribute('data-src') || el.getAttribute('src'))
        : '') || el.src || ''
    );
    const container = typeof imgEl.closest === 'function'
      ? imgEl.closest('.card-media-gallery, .card-image-preview-list')
      : null;
    if (container && typeof container.querySelectorAll === 'function') {
      const imgs = Array.from(container.querySelectorAll('img'));
      const gallery = imgs
        .map((el) => String(readImgRef(el)).trim())
        .filter(Boolean);
      const idx = imgs.indexOf(imgEl);
      if (gallery.length > 0) {
        this.openImageLightbox(gallery[idx >= 0 ? idx : 0], gallery, idx >= 0 ? idx : 0);
        return;
      }
    }
    const src = readImgRef(imgEl);
    if (src) this.openImageLightbox(src);
  },

  _buildImgSrcOrMediaAttrs(src) {
    if (typeof src === 'string' && src.startsWith('media:')) {
      const cachedUrl = this._getCachedMediaObjectUrl(src);
      const escapedRef = this._escapeHtml(src);
      if (cachedUrl) {
        return { attrs: `src="${this._escapeHtml(cachedUrl)}" data-media-ref="${escapedRef}"`, needsHydration: false };
      }
      return { attrs: `data-media-ref="${escapedRef}"`, needsHydration: true };
    }
    return { attrs: `src="${this._escapeHtml(src)}"`, needsHydration: false };
  },

  renderCardImagesHtml(cardOrImages, alt = 'Hình minh họa', compact = false) {
    const images = Array.isArray(cardOrImages)
      ? cardOrImages.map((s) => this.sanitizeImageUrl(s, { allowBlob: true })).filter(Boolean)
      : this.getCardImages(cardOrImages, { allowBlob: true });
    if (images.length === 0) return '';
    if (images.length === 1) {
      return this.renderCardImageHtml(images[0], alt, compact);
    }
    const compactClass = compact ? ' card-media-compact' : '';
    const baseAlt = this._escapeHtml(alt || 'Hình minh họa');
    let needsHydration = false;
    const itemsHtml = images.map((src, idx) => {
      const { attrs, needsHydration: itemNeeds } = this._buildImgSrcOrMediaAttrs(src);
      if (itemNeeds) needsHydration = true;
      const pendingClass = itemNeeds ? ' class="card-media-pending"' : '';
      const num = idx + 1;
      return `<div class="card-media-wrap card-media-gallery-item${compactClass}"><img${pendingClass} ${attrs} alt="${baseAlt} ${num}" role="button" tabindex="0" aria-label="Phóng to ảnh ${num} / ${images.length}" loading="lazy" decoding="async" data-action="open-lightbox-el" data-stop-propagation="true" title="Bấm để phóng to (${num}/${images.length})"><span class="card-media-index-badge" aria-hidden="true">${num}/${images.length}</span></div>`;
    }).join('');
    if (needsHydration) this._scheduleMediaHydration();
    return `<div class="card-media-gallery${compactClass}" data-image-count="${images.length}">${itemsHtml}</div>`;
  },

  _ensureEditCardImagesState() {
    if (!this._editCardImages || typeof this._editCardImages !== 'object') {
      this._editCardImages = { question: [], a: null, b: null, c: null, d: null };
    }
    if (!Array.isArray(this._editCardImages.question)) {
      const single = this.sanitizeImageUrl(this._editCardImages.question, { allowBlob: true });
      this._editCardImages.question = single ? [single] : [];
    }
    return this._editCardImages;
  },

  setEditCardQuestionImages(images) {
    const state = this._ensureEditCardImagesState();
    const list = Array.isArray(images)
      ? images
      : (typeof images === 'string' && images.trim() ? [images] : []);
    state.question = list
      .map((src) => this.sanitizeImageUrl(src, { allowBlob: true }))
      .filter(Boolean);
    this.renderEditCardQuestionImages();
    return state.question;
  },

  addEditCardQuestionImage(dataUrl) {
    const state = this._ensureEditCardImagesState();
    const additions = Array.isArray(dataUrl) ? dataUrl : [dataUrl];
    for (let i = 0; i < additions.length; i++) {
      const clean = this.sanitizeImageUrl(additions[i], { allowBlob: true });
      if (clean) state.question.push(clean);
    }
    this.renderEditCardQuestionImages();
    return state.question;
  },

  removeEditCardQuestionImage(index) {
    const state = this._ensureEditCardImagesState();
    if (index >= 0 && index < state.question.length) {
      state.question.splice(index, 1);
    }
    this.renderEditCardQuestionImages();
    return state.question;
  },

  clearEditCardQuestionImages() {
    const state = this._ensureEditCardImagesState();
    state.question = [];
    this.renderEditCardQuestionImages();
    return state.question;
  },

  renderEditCardQuestionImages() {
    const state = this._ensureEditCardImagesState();
    const images = state.question
      .map((src) => this.sanitizeImageUrl(src, { allowBlob: true }))
      .filter(Boolean);
    state.question = images;
    if (typeof document === 'undefined') return;
    const previewList = document.getElementById('edit-card-img-preview-question');
    const promptSlot = document.getElementById('edit-card-img-prompt-question');
    const clearAllBtn = document.getElementById('btn-clear-all-question-images');

    if (previewList) {
      if (images.length > 0) {
        previewList.innerHTML = images.map((src, idx) => {
          const { attrs } = this._buildImgSrcOrMediaAttrs(src);
          return `
          <div class="card-image-preview-item" data-img-index="${idx}">
            <img ${attrs} alt="Ảnh câu hỏi ${idx + 1}" class="card-image-preview-thumb" role="button" tabindex="0" aria-label="Phóng to ảnh ${idx + 1}" data-action="open-lightbox-el" title="Bấm để phóng to (${idx + 1}/${images.length})">
            <span class="card-image-preview-idx" aria-hidden="true">${idx + 1}</span>
            <button type="button" class="btn-remove-card-image-item" data-action="remove-edit-q-image" data-stop-propagation="true" data-idx="${idx}" title="Xóa ảnh ${idx + 1}" aria-label="Xóa ảnh ${idx + 1}">×</button>
          </div>
        `;
        }).join('');
        previewList.style.display = 'flex';
        this.hydrateMediaImages(previewList);
      } else {
        previewList.innerHTML = '';
        previewList.style.display = 'none';
      }
    }
    if (promptSlot) {
      promptSlot.style.display = 'flex';
    }
    if (clearAllBtn) {
      clearAllBtn.style.display = images.length >= 2 ? 'inline-flex' : 'none';
    }
  },

  setEditCardImage(key, dataUrl) {
    if (key === 'question') {
      return this.setEditCardQuestionImages(dataUrl);
    }
    const state = this._ensureEditCardImagesState();
    const safeUrl = dataUrl ? this.sanitizeImageUrl(dataUrl, { allowBlob: true }) : '';
    state[key] = safeUrl || null;

    if (typeof document === 'undefined') return;
    const previewSlot = document.getElementById(`edit-card-img-preview-${key}`);
    const promptSlot = document.getElementById(`edit-card-img-prompt-${key}`);
    if (previewSlot && promptSlot) {
      const thumb = previewSlot.querySelector('.card-image-preview-thumb');
      if (safeUrl) {
        if (thumb) {
          if (safeUrl.startsWith('media:')) {
            thumb.setAttribute('data-media-ref', safeUrl);
            const cached = this._getCachedMediaObjectUrl(safeUrl);
            if (cached) {
              thumb.src = cached;
              thumb.classList.remove('card-media-pending');
            } else {
              thumb.removeAttribute('src');
              thumb.classList.add('card-media-pending');
              this.resolveMediaUrl(safeUrl).then((blobUrl) => {
                if (blobUrl && thumb.getAttribute('data-media-ref') === safeUrl) {
                  thumb.src = blobUrl;
                  thumb.classList.remove('card-media-pending');
                }
              });
            }
          } else {
            thumb.removeAttribute('data-media-ref');
            thumb.classList.remove('card-media-pending');
            thumb.src = safeUrl;
          }
        }
        previewSlot.style.display = 'flex';
        promptSlot.style.display = 'none';
      } else {
        if (thumb) {
          thumb.removeAttribute('data-media-ref');
          thumb.classList.remove('card-media-pending');
          thumb.removeAttribute('src');
        }
        previewSlot.style.display = 'none';
        promptSlot.style.display = 'flex';
      }
    }
  },

  async _applySelectedCardImages(key, files, verbPast = 'thêm') {
    if (!files || files.length === 0) return;
    if (key === 'question') {
      let added = 0;
      for (const file of files) {
        const ref = await this.persistCardImageFile(file, 880, 0.78);
        if (ref) {
          this.addEditCardQuestionImage(ref);
          added++;
        }
      }
      if (added > 0) {
        const total = this._editCardImages?.question?.length || added;
        this.showToast(`Đã ${verbPast} ${added} ảnh cho câu hỏi (hiện có ${total} ảnh)!`, 'success');
      }
    } else {
      const ref = await this.persistCardImageFile(files[0], 640, 0.78);
      this.setEditCardImage(key, ref);
      this.showToast(`Đã ${verbPast} ảnh cho đáp án ${key.toUpperCase()}!`, 'success');
    }
  },

  async onCardImageFileSelect(event, key) {
    const files = Array.from(event?.target?.files || []).filter(Boolean);
    if (files.length === 0) return;
    try {
      await this._applySelectedCardImages(key, files, 'thêm');
    } catch (err) {
      console.error('Lỗi khi nén ảnh:', err);
      this.showToast('Không thể xử lý file ảnh đã chọn.', 'error');
    } finally {
      if (event?.target) event.target.value = '';
    }
  },

  initCardEditImagePaste() {
    const keys = ['question', 'a', 'b', 'c', 'd'];
    keys.forEach(k => {
      const inputEl = k === 'question' ? document.getElementById('edit-card-question') : document.getElementById(`edit-card-opt-${k}`);
      const zoneEl = document.getElementById(`edit-card-img-zone-${k}`);

      const handlePaste = async (e) => {
        const items = e.clipboardData?.items;
        if (!items) return;
        const imageFiles = [];
        for (let i = 0; i < items.length; i++) {
          if (items[i].type && items[i].type.startsWith('image/')) {
            const file = items[i].getAsFile();
            if (file) imageFiles.push(file);
          }
        }
        if (imageFiles.length === 0) return;
        e.preventDefault();
        try {
          await this._applySelectedCardImages(k, imageFiles, 'dán');
        } catch (err) {
          console.error('Lỗi dán ảnh:', err);
          this.showToast('Không thể dán ảnh từ clipboard.', 'error');
        }
      };

      if (inputEl) {
        inputEl.addEventListener('paste', handlePaste);
      }
      if (zoneEl) {
        zoneEl.addEventListener('paste', handlePaste);
        zoneEl.addEventListener('dragover', (e) => {
          e.preventDefault();
          zoneEl.classList.add('drag-over');
        });
        zoneEl.addEventListener('dragleave', () => {
          zoneEl.classList.remove('drag-over');
        });
        zoneEl.addEventListener('drop', async (e) => {
          e.preventDefault();
          zoneEl.classList.remove('drag-over');
          const files = Array.from(e.dataTransfer?.files || []).filter(f => f && f.type && f.type.startsWith('image/'));
          if (files.length === 0) return;
          try {
            await this._applySelectedCardImages(k, files, 'thêm');
          } catch (err) {
            console.error('Lỗi thả ảnh:', err);
            this.showToast('Không thể xử lý file ảnh thả vào.', 'error');
          }
        });
      }
    });
  },

  getDefaultWallpaperForTheme(theme) {
    if (theme === 'ascii') return null;
    if (theme === 'monochrome' || theme === 'bw-dark') return './backgrounds/bg-noir-mono.webp';
    if (theme === 'white-orange') return './backgrounds/bg-white-orange.webp';
    return './backgrounds/bg-2.webp';
  },

  _normalizeBgSrc(src) {
    if (typeof src === 'string' && src.startsWith('./backgrounds/') && /\.(jpg|jpeg|png)$/i.test(src)) {
      return src.replace(/\.(jpg|jpeg|png)$/i, '.webp');
    }
    return src;
  },

  preloadWallpaper(src) {
    const normalized = this._normalizeBgSrc(src);
    const cleanSrc = this.sanitizeImageUrl(normalized, { allowBlob: true });
    if (!cleanSrc || typeof Image === 'undefined') return Promise.resolve(null);

    if (!(this._preloadedWallpapers instanceof Map)) {
      this._preloadedWallpapers = new Map();
    }
    const existing = this._preloadedWallpapers.get(cleanSrc);
    if (existing) {
      return existing.ready ? Promise.resolve(existing.img) : existing.promise;
    }

    const img = new Image();
    img.decoding = 'async';
    const entry = { img, ready: false, promise: null };

    entry.promise = new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        if (ok) {
          entry.ready = true;
          resolve(img);
        } else {
          this._preloadedWallpapers.delete(cleanSrc);
          resolve(null);
        }
      };

      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(() => done(true)).catch(() => done(true));
        } else {
          done(true);
        }
      };
      img.onerror = () => done(false);
      img.src = cleanSrc;

      if (typeof img.decode === 'function') {
        img.decode().then(() => done(true)).catch(() => {
          // Wait for onload/onerror if decode rejects before load completes
          if (img.complete && img.naturalWidth > 0) done(true);
        });
      }
    });

    this._preloadedWallpapers.set(cleanSrc, entry);
    return entry.promise;
  },

  preloadDefaultThemeWallpapers() {
    if (this._wallpapersPreloadScheduled || typeof window === 'undefined') return;
    this._wallpapersPreloadScheduled = true;
    const run = () => {
      Promise.allSettled(DEFAULT_THEME_WALLPAPERS.map((src) => this.preloadWallpaper(src)));
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 1500 });
    } else {
      setTimeout(run, 250);
    }
  },

  _mirrorBgToStorage(bgValue) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return;
      if (bgValue === null || bgValue === undefined || bgValue === '') {
        localStorage.removeItem('mindsparks_bg_src');
        return;
      }
      localStorage.setItem('mindsparks_bg_src', String(bgValue));
    } catch (_) {}
  },

  _syncBootBgAttr(bgValue) {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const rootEl = document.documentElement;
    const activeTheme = rootEl.getAttribute('data-theme');
    if (activeTheme === 'ascii' || !bgValue || bgValue === 'none') {
      rootEl.setAttribute('data-boot-bg', 'none');
      if (rootEl.style && typeof rootEl.style.removeProperty === 'function') {
        rootEl.style.removeProperty('--boot-bg-image');
      }
      return;
    }
    if (bgValue === 'custom_blob' || (typeof Blob !== 'undefined' && bgValue instanceof Blob)) {
      rootEl.setAttribute('data-boot-bg', 'custom');
      if (rootEl.style && typeof rootEl.style.removeProperty === 'function') {
        rootEl.style.removeProperty('--boot-bg-image');
      }
      return;
    }
    const clean = typeof this.sanitizeImageUrl === 'function'
      ? this.sanitizeImageUrl(this._normalizeBgSrc(bgValue), { allowBlob: false })
      : String(bgValue);
    if (clean && !clean.startsWith('data:')) {
      let resolvedCssUrl = clean;
      try {
        if (typeof URL === 'function' && typeof window !== 'undefined' && window.location && window.location.href) {
          resolvedCssUrl = new URL(clean, window.location.href).href;
        }
      } catch (_) {}
      const safeCss = resolvedCssUrl.replace(/[\r\n\f\0]/g, '').replace(/([\\"'()])/g, '\\$1');
      rootEl.setAttribute('data-boot-bg', 'active');
      if (rootEl.style && typeof rootEl.style.setProperty === 'function') {
        rootEl.style.setProperty('--boot-bg-image', `url("${safeCss}")`);
      }
    } else {
      rootEl.setAttribute('data-boot-bg', 'custom');
      if (rootEl.style && typeof rootEl.style.removeProperty === 'function') {
        rootEl.style.removeProperty('--boot-bg-image');
      }
    }
  },

  _applyBackgroundLayerImmediate(cleanBgSrc, activeAttrValue = cleanBgSrc) {
    const layer = typeof document !== 'undefined' ? document.getElementById('bg-layer') : null;
    if (this._currentBgBlobUrl && this._currentBgBlobUrl !== cleanBgSrc) {
      URL.revokeObjectURL(this._currentBgBlobUrl);
      this._currentBgBlobUrl = null;
    }
    this._syncBootBgAttr(cleanBgSrc);
    const safeSrc = cleanBgSrc.replace(/[\r\n\f\0]/g, '').replace(/([\\"'()])/g, '\\$1');
    const urlVal = `url("${safeSrc}")`;
    if (layer) {
      layer.style.backgroundImage = urlVal;
      layer.classList.add('active');
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.add('has-custom-bg');
      document.querySelectorAll('.bg-thumb').forEach((thumb) => {
        const thumbBg = thumb.dataset.bg;
        thumb.classList.toggle('active', thumbBg === (activeAttrValue || 'none'));
      });
    }
  },

  async setBackground(src, skipSave) {
    const seq = (this._bgReqSeq = (this._bgReqSeq || 0) + 1);
    try {
      src = this._normalizeBgSrc(src);
      const layer = document.getElementById('bg-layer');

      if (!src || src === 'none') {
        if (this._currentBgBlobUrl && this._currentBgBlobUrl !== src) {
          URL.revokeObjectURL(this._currentBgBlobUrl);
          this._currentBgBlobUrl = null;
        }
        if (layer) {
          layer.style.backgroundImage = '';
          layer.classList.remove('active');
        }
        document.body.classList.remove('has-custom-bg');
        document.body.style.backgroundImage = '';
        this._syncBootBgAttr('none');

        if (!skipSave) {
          this._mirrorBgToStorage('none');
          await db.setMeta('backgroundSrc', 'none');
          await db.setMeta('customBackgroundBlob', null);
          if (seq !== this._bgReqSeq) return;
        }
      } else if (src instanceof Blob) {
        if (this._currentBgBlobUrl) {
          URL.revokeObjectURL(this._currentBgBlobUrl);
          this._currentBgBlobUrl = null;
        }
        this._currentBgBlobUrl = URL.createObjectURL(src);
        const urlVal = `url("${this._currentBgBlobUrl}")`;
        if (layer) {
          layer.style.backgroundImage = urlVal;
          layer.classList.add('active');
        }
        document.body.classList.add('has-custom-bg');
        this._syncBootBgAttr('custom_blob');

        if (!skipSave) {
          this._mirrorBgToStorage('custom_blob');
          await db.setMeta('customBackgroundBlob', src);
          await db.setMeta('backgroundSrc', 'custom_blob');
          if (seq !== this._bgReqSeq) return;
        }
      } else {
        if (src === 'custom_blob') {
          this._mirrorBgToStorage('custom_blob');
          const blob = await db.getMeta('customBackgroundBlob', null);
          if (seq !== this._bgReqSeq) return;
          if (blob instanceof Blob) {
            return this.setBackground(blob, true);
          } else {
            return this.setBackground('none', false);
          }
        }

        const cleanBgSrc = this.sanitizeImageUrl(src, { allowBlob: true });
        if (!cleanBgSrc) {
          return this.setBackground('none', skipSave);
        }

        const cached = this._preloadedWallpapers instanceof Map
          ? this._preloadedWallpapers.get(cleanBgSrc)
          : null;
        if (!cached || !cached.ready) {
          await this.preloadWallpaper(cleanBgSrc);
          if (seq !== this._bgReqSeq) return;
        }

        this._applyBackgroundLayerImmediate(cleanBgSrc, src);

        if (!skipSave) {
          this._mirrorBgToStorage(cleanBgSrc);
          await db.setMeta('backgroundSrc', cleanBgSrc);
          await db.setMeta('customBackgroundBlob', null);
          if (seq !== this._bgReqSeq) return;
        }
        return;
      }

      if (seq !== this._bgReqSeq) return;
      document.querySelectorAll('.bg-thumb').forEach(thumb => {
        const thumbBg = thumb.dataset.bg;
        if (src instanceof Blob || src === 'custom_blob') {
          thumb.classList.remove('active');
        } else {
          thumb.classList.toggle('active', thumbBg === (src || 'none'));
        }
      });
    } catch (err) {
      console.error('[Background] Lỗi cài đặt hình nền:', err);
      throw err;
    }
  },

  async handleBgUpload(event) {
    let instantPreviewUrl = null;
    try {
      const file = event.target.files?.[0];
      if (!file) return;

      if (!file.type || !file.type.startsWith('image/')) {
        this.showToast('Vui lòng chọn file ảnh hợp lệ (jpg, png, webp...)', 'warning');
        return;
      }
      if (file.size > 25 * 1024 * 1024) {
        this.showToast('Ảnh quá lớn (tối đa 25MB)', 'warning');
        return;
      }

      this.showToast('Đang tối ưu hóa hình nền...', 'info');

      instantPreviewUrl = URL.createObjectURL(file);
      const layer = document.getElementById('bg-layer');
      if (layer) {
        layer.style.backgroundImage = `url("${instantPreviewUrl}")`;
        layer.classList.add('active');
      }
      document.body.classList.add('has-custom-bg');

      const compressedBlob = await this._compressImageToBlob(file, 1920, 0.80);

      URL.revokeObjectURL(instantPreviewUrl);
      instantPreviewUrl = null;

      await this.setBackground(compressedBlob, false);
      this.showToast('Đã lưu hình nền tùy chọn thành công!', 'success');

      event.target.value = '';
    } catch (err) {
      console.error('Lỗi tải ảnh nền:', err);
      this.showToast('Không thể lưu hình nền: ' + (err.message || 'Lỗi không xác định'), 'danger');
    } finally {
      if (instantPreviewUrl) {
        URL.revokeObjectURL(instantPreviewUrl);
        instantPreviewUrl = null;
      }
    }
  }
};
