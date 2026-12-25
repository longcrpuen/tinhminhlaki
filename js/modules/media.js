export const DEFAULT_THEME_WALLPAPERS = [
  './backgrounds/bg-2.webp',
  './backgrounds/bg-noir-mono.webp',
  './backgrounds/bg-white-orange.webp'
];

export const LIGHTBOX_MIN_SCALE = 1;
export const LIGHTBOX_MAX_SCALE = 5;
export const LIGHTBOX_TOGGLE_SCALE = 2.5;
export const LIGHTBOX_AUTOFIT_MAX_UP = 2.2;
export const LIGHTBOX_SMOOTH_TAU = 0.06;

/** Compute initial Lightbox stage dimensions inside ~86vw x 82vh, upscaling small diagrams up to 2.2x. */
export function computeLightboxAutoFit(naturalWidth, naturalHeight, viewportW, viewportH) {
  const nw = Number(naturalWidth) || 0;
  const nh = Number(naturalHeight) || 0;
  const vw = Number(viewportW) || 0;
  const vh = Number(viewportH) || 0;
  if (nw <= 0 || nh <= 0 || vw <= 0 || vh <= 0) return null;
  const fitRatio = Math.min((vw * 0.86) / nw, (vh * 0.82) / nh);
  const ratio = Math.min(fitRatio, LIGHTBOX_AUTOFIT_MAX_UP);
  return {
    width: Math.max(1, Math.round(nw * ratio)),
    height: Math.max(1, Math.round(nh * ratio)),
    ratio
  };
}

/** Clamp pan offsets so the zoomed image cannot be dragged completely off-screen. */
export function clampLightboxPan(tx, ty, scale, baseWidth, baseHeight, stageWidth, stageHeight) {
  const s = Number(scale) || 1;
  if (s <= 1.001) return { tx: 0, ty: 0 };
  const bw = Number(baseWidth) > 0 ? Number(baseWidth) : 600;
  const bh = Number(baseHeight) > 0 ? Number(baseHeight) : 400;
  const sw = Number(stageWidth) > 0 ? Number(stageWidth) : 1280;
  const sh = Number(stageHeight) > 0 ? Number(stageHeight) : 800;
  const frameW = Math.min(sw * 0.92, bw);
  const frameH = Math.min(sh * 0.92, bh);
  const maxTx = Math.max(0, (bw * s - frameW) / 2);
  const maxTy = Math.max(0, (bh * s - frameH) / 2);
  const safeTx = Number.isFinite(tx) ? tx : 0;
  const safeTy = Number.isFinite(ty) ? ty : 0;
  return {
    tx: Math.max(-maxTx, Math.min(maxTx, safeTx)),
    ty: Math.max(-maxTy, Math.min(maxTy, safeTy))
  };
}

/** Compute clamped scale and cursor-anchored pan offsets for Lightbox zoom. */
export function computeCursorAnchoredZoom({
  scale = 1,
  tx = 0,
  ty = 0,
  nextScale = 1,
  clientX = 0,
  clientY = 0,
  centerX = 0,
  centerY = 0,
  baseWidth = 0,
  baseHeight = 0,
  stageWidth = 1280,
  stageHeight = 800
} = {}) {
  const targetScale = Math.max(LIGHTBOX_MIN_SCALE, Math.min(LIGHTBOX_MAX_SCALE, Number(nextScale) || 1));
  if (targetScale <= 1.001) {
    return { scale: 1, tx: 0, ty: 0 };
  }
  const curScale = Number(scale) > 0 ? Number(scale) : 1;
  const ratio = targetScale / curScale;
  const dx = (Number(clientX) || 0) - (Number(centerX) || 0);
  const dy = (Number(clientY) || 0) - (Number(centerY) || 0);
  const rawTx = dx - ratio * (dx - (Number(tx) || 0));
  const rawTy = dy - ratio * (dy - (Number(ty) || 0));
  const clamped = clampLightboxPan(rawTx, rawTy, targetScale, baseWidth, baseHeight, stageWidth, stageHeight);
  return { scale: targetScale, tx: clamped.tx, ty: clamped.ty };
}

export const mediaModule = {
  _currentBgBlobUrl: null,
  _preloadedWallpapers: new Map(),
  _wallpapersPreloadScheduled: false,
  _lightboxState: { images: [], index: 0 },
  _lightboxReqSeq: 0,
  _lightboxViewport: null,
  _lightboxListenersBound: false,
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
      typeof db._blobToDataUrl === 'function' &&
      typeof db._hasMediaStore === 'function' &&
      db._hasMediaStore();

    if (canUseMediaStore) {
      const blob = await this.compressImageToWebPBlob(fileOrBlob, maxWidth, quality);
      if (!blob) return null;
      // Keep the draft inline until saveCard commits the card and its image blobs together.
      return db._blobToDataUrl(blob);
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
    this.initLightboxInteractions();
    const modal = document.getElementById('modal-lightbox');
    if (modal) {
      this._setLightboxZoom(false, true);
      this._updateLightboxView();
      this._showModal(modal);
      const img = document.getElementById('lightbox-image');
      if (img && img.complete && img.naturalWidth > 0) {
        this._fitLightboxImage();
      }
    }
  },

  closeImageLightbox(e) {
    if (e) {
      if (this._shouldIgnoreLightboxBackdropClick()) return;
      const target = e.target;
      if (target && typeof target.closest === 'function') {
        const isBackdrop = target.id === 'modal-lightbox' || target.classList?.contains('lightbox-stage');
        const isCloseBtn = Boolean(target.closest('.lightbox-close'));
        if (!isBackdrop && !isCloseBtn) return;
      }
    }
    this._lightboxState = { images: [], index: 0 };
    this._stopLightboxRaf();
    const vp = this._ensureLightboxViewport();
    vp.dragging = false;
    vp.pointerId = null;
    vp.dragMoved = false;
    vp.baseWidth = 0;
    vp.baseHeight = 0;
    vp.stageMetrics = null;
    vp.stageMetricsStale = true;
    vp.lastToolbarKey = null;
    vp.suppressBackdropClickUntil = 0;
    this._setLightboxZoom(false, true);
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
        if (img.style) {
          img.style.width = '';
          img.style.height = '';
          img.style.transform = '';
        }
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

    const vp = this._ensureLightboxViewport();
    vp.baseWidth = 0;
    vp.baseHeight = 0;
    vp.stageMetrics = null;
    vp.stageMetricsStale = true;
    vp.lastToolbarKey = null;

    const img = document.getElementById('lightbox-image');
    const safeLightboxSrc = this.sanitizeImageUrl(images[idx], { allowBlob: true });
    if (!safeLightboxSrc) return;
    if (img) {
      if (img.style) {
        img.style.width = '';
        img.style.height = '';
        img.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
      }
      img.alt = total > 1 ? `Ảnh phóng to (${idx + 1}/${total})` : 'Ảnh phóng to';
      if (safeLightboxSrc.startsWith('media:')) {
        if (typeof img.setAttribute === 'function') img.setAttribute('data-media-ref', safeLightboxSrc);
        const cached = this._getCachedMediaObjectUrl(safeLightboxSrc);
        if (cached) {
          this._lightboxReqSeq = (this._lightboxReqSeq || 0) + 1;
          if (img.classList) img.classList.remove('card-media-pending');
          img.src = cached;
          if (img.complete && img.naturalWidth > 0) this._fitLightboxImage();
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
              if (img.complete && img.naturalWidth > 0) this._fitLightboxImage();
            }
          });
        }
      } else {
        this._lightboxReqSeq = (this._lightboxReqSeq || 0) + 1;
        if (typeof img.removeAttribute === 'function') img.removeAttribute('data-media-ref');
        if (img.classList) img.classList.remove('card-media-pending');
        img.src = safeLightboxSrc;
        if (img.complete && img.naturalWidth > 0) this._fitLightboxImage();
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
    this._setLightboxZoom(false, true);
    this._updateLightboxView();
  },

  _setLightboxZoom(zoomed, immediate = false) {
    const vp = this._ensureLightboxViewport();
    const targetScale = zoomed ? LIGHTBOX_TOGGLE_SCALE : LIGHTBOX_MIN_SCALE;
    vp.targetScale = targetScale;
    vp.targetTx = 0;
    vp.targetTy = 0;
    if (immediate) {
      this._stopLightboxRaf();
      vp.scale = targetScale;
      vp.tx = 0;
      vp.ty = 0;
      this._applyLightboxTransform();
      return;
    }
    this._syncLightboxToolbarUI();
    this._scheduleLightboxFrame();
  },

  toggleLightboxZoom(clientX, clientY) {
    const vp = this._ensureLightboxViewport();
    const modal = typeof document !== 'undefined' ? document.getElementById('modal-lightbox') : null;
    const isZoomed = vp.targetScale > 1.01 || Boolean(modal && modal.classList && modal.classList.contains('is-zoomed'));
    if (isZoomed) {
      this.resetLightboxZoom();
    } else if (typeof clientX === 'number' && typeof clientY === 'number') {
      this.setLightboxScaleAtPoint(LIGHTBOX_TOGGLE_SCALE, clientX, clientY);
    } else {
      this._setLightboxZoom(true);
    }
  },

  _ensureLightboxViewport() {
    if (!this._lightboxViewport || typeof this._lightboxViewport !== 'object') {
      this._lightboxViewport = {
        scale: 1,
        targetScale: 1,
        tx: 0,
        ty: 0,
        targetTx: 0,
        targetTy: 0,
        baseWidth: 0,
        baseHeight: 0,
        stageMetrics: null,
        stageMetricsStale: true,
        lastToolbarKey: null,
        rafId: null,
        lastFrameMs: 0,
        dragging: false,
        pointerId: null,
        dragStartX: 0,
        dragStartY: 0,
        dragOriginTx: 0,
        dragOriginTy: 0,
        dragMoved: false,
        suppressBackdropClickUntil: 0
      };
    }
    return this._lightboxViewport;
  },

  _stopLightboxRaf() {
    const vp = this._lightboxViewport;
    if (!vp) return;
    if (vp.rafId !== null && vp.rafId !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(vp.rafId);
    }
    vp.rafId = null;
    vp.lastFrameMs = 0;
  },

  _isLightboxOpen() {
    if (typeof document === 'undefined') return false;
    const modal = document.getElementById('modal-lightbox');
    return Boolean(modal && modal.classList && (modal.classList.contains('show') || modal.classList.contains('active')));
  },

  _getLightboxStageMetrics({ force = false } = {}) {
    const vp = this._ensureLightboxViewport();
    if (!force && vp.stageMetrics && !vp.stageMetricsStale && vp.stageMetrics.stage?.isConnected !== false) {
      const m = vp.stageMetrics;
      return {
        stage: m.stage,
        stageWidth: m.stageWidth,
        stageHeight: m.stageHeight,
        centerX: m.centerX,
        centerY: m.centerY,
        baseWidth: vp.baseWidth || m.baseWidth,
        baseHeight: vp.baseHeight || m.baseHeight
      };
    }
    const winW = (typeof window !== 'undefined' && Number(window.innerWidth)) ? Number(window.innerWidth) : 1280;
    const winH = (typeof window !== 'undefined' && Number(window.innerHeight)) ? Number(window.innerHeight) : 800;
    const modal = typeof document !== 'undefined' ? document.getElementById('modal-lightbox') : null;
    const stage = modal && typeof modal.querySelector === 'function'
      ? (modal.querySelector('.lightbox-stage') || modal.querySelector('.lightbox-content') || modal)
      : modal;
    const rect = stage && typeof stage.getBoundingClientRect === 'function'
      ? stage.getBoundingClientRect()
      : null;
    const stageWidth = (rect && rect.width > 0) ? rect.width : (stage?.clientWidth || winW);
    const stageHeight = (rect && rect.height > 0) ? rect.height : (stage?.clientHeight || winH);
    const left = rect ? rect.left : 0;
    const top = rect ? rect.top : 0;
    const img = typeof document !== 'undefined' ? document.getElementById('lightbox-image') : null;
    const baseWidth = vp.baseWidth || img?.clientWidth || img?.naturalWidth || Math.round(stageWidth * 0.6);
    const baseHeight = vp.baseHeight || img?.clientHeight || img?.naturalHeight || Math.round(stageHeight * 0.6);
    const computed = {
      stage,
      stageWidth,
      stageHeight,
      centerX: left + stageWidth / 2,
      centerY: top + stageHeight / 2,
      baseWidth,
      baseHeight
    };
    vp.stageMetrics = computed;
    vp.stageMetricsStale = false;
    return computed;
  },

  _syncLightboxToolbarUI(force = false) {
    if (typeof document === 'undefined') return;
    const vp = this._ensureLightboxViewport();
    const zoomed = vp.targetScale > 1.01;
    const pctVal = Math.round(vp.targetScale * 100);
    const atMax = vp.targetScale >= LIGHTBOX_MAX_SCALE - 0.01;
    const atMin = vp.targetScale <= LIGHTBOX_MIN_SCALE + 0.01;
    const atReset = !zoomed && Math.abs(vp.targetTx) < 0.5 && Math.abs(vp.targetTy) < 0.5;
    const toolbarKey = `${zoomed ? 1 : 0}|${vp.dragging ? 1 : 0}|${pctVal}|${atMax ? 1 : 0}|${atMin ? 1 : 0}|${atReset ? 1 : 0}`;
    if (!force && vp.lastToolbarKey === toolbarKey) return;
    vp.lastToolbarKey = toolbarKey;

    const modal = document.getElementById('modal-lightbox');
    if (modal && modal.classList) {
      if (zoomed) modal.classList.add?.('is-zoomed');
      else modal.classList.remove?.('is-zoomed');
      if (vp.dragging) modal.classList.add?.('is-dragging');
      else modal.classList.remove?.('is-dragging');
    }
    const pctText = `${pctVal}%`;
    const pctBtn = document.getElementById('lightbox-zoom-pct');
    if (pctBtn) {
      pctBtn.textContent = pctText;
      if (typeof pctBtn.setAttribute === 'function') {
        pctBtn.setAttribute('aria-pressed', zoomed ? 'true' : 'false');
      }
    }
    const zoomBtn = document.getElementById('lightbox-zoom');
    if (zoomBtn) {
      if (typeof zoomBtn.setAttribute === 'function') {
        zoomBtn.setAttribute('aria-pressed', zoomed ? 'true' : 'false');
        zoomBtn.setAttribute('aria-label', zoomed ? 'Phóng to thêm ảnh' : 'Phóng to ảnh');
      }
      zoomBtn.disabled = atMax;
    }
    const zoomOutBtn = document.getElementById('lightbox-zoom-out');
    if (zoomOutBtn) {
      zoomOutBtn.disabled = atMin;
    }
    const resetBtn = document.getElementById('lightbox-zoom-reset');
    if (resetBtn) {
      resetBtn.disabled = atReset;
    }
  },

  _applyLightboxTransform() {
    if (typeof document === 'undefined') return;
    const vp = this._ensureLightboxViewport();
    const img = document.getElementById('lightbox-image');
    if (img && img.style) {
      if (Math.abs(vp.scale - 1) < 0.0005 && Math.abs(vp.tx) < 0.1 && Math.abs(vp.ty) < 0.1) {
        img.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
      } else {
        img.style.transform = `translate3d(${vp.tx.toFixed(2)}px, ${vp.ty.toFixed(2)}px, 0) scale(${vp.scale.toFixed(4)})`;
      }
    }
    this._syncLightboxToolbarUI();
  },

  _fitLightboxImage() {
    if (typeof document === 'undefined') return;
    const img = document.getElementById('lightbox-image');
    const vp = this._ensureLightboxViewport();
    if (!img) return;
    const metrics = this._getLightboxStageMetrics({ force: true });
    const fit = computeLightboxAutoFit(img.naturalWidth, img.naturalHeight, metrics.stageWidth, metrics.stageHeight);
    if (fit) {
      vp.baseWidth = fit.width;
      vp.baseHeight = fit.height;
      if (img.style) {
        img.style.width = `${fit.width}px`;
        img.style.height = `${fit.height}px`;
      }
    }
    const clampedTarget = clampLightboxPan(
      vp.targetTx,
      vp.targetTy,
      vp.targetScale,
      vp.baseWidth || metrics.baseWidth,
      vp.baseHeight || metrics.baseHeight,
      metrics.stageWidth,
      metrics.stageHeight
    );
    vp.targetTx = clampedTarget.tx;
    vp.targetTy = clampedTarget.ty;
    const clampedNow = clampLightboxPan(
      vp.tx,
      vp.ty,
      vp.scale,
      vp.baseWidth || metrics.baseWidth,
      vp.baseHeight || metrics.baseHeight,
      metrics.stageWidth,
      metrics.stageHeight
    );
    vp.tx = clampedNow.tx;
    vp.ty = clampedNow.ty;
    this._applyLightboxTransform();
  },

  _scheduleLightboxFrame() {
    const vp = this._ensureLightboxViewport();
    const reduced = typeof this.isArriveDisabled === 'function' && this.isArriveDisabled();
    if (reduced || typeof requestAnimationFrame !== 'function') {
      vp.scale = vp.targetScale;
      vp.tx = vp.targetTx;
      vp.ty = vp.targetTy;
      this._applyLightboxTransform();
      return;
    }
    if (vp.rafId !== null && vp.rafId !== undefined) return;
    const step = (ts) => {
      vp.rafId = null;
      const now = Number.isFinite(ts)
        ? ts
        : ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now());
      const dt = vp.lastFrameMs
        ? Math.min(Math.max((now - vp.lastFrameMs) / 1000, 0.001), 0.05)
        : (1 / 60);
      vp.lastFrameMs = now;
      const alpha = 1 - Math.exp(-dt / LIGHTBOX_SMOOTH_TAU);

      vp.scale += (vp.targetScale - vp.scale) * alpha;
      if (vp.dragging) {
        vp.tx = vp.targetTx;
        vp.ty = vp.targetTy;
      } else {
        vp.tx += (vp.targetTx - vp.tx) * alpha;
        vp.ty += (vp.targetTy - vp.ty) * alpha;
      }

      const settled =
        Math.abs(vp.targetScale - vp.scale) < 0.001 &&
        Math.abs(vp.targetTx - vp.tx) < 0.25 &&
        Math.abs(vp.targetTy - vp.ty) < 0.25;

      if (settled) {
        vp.scale = vp.targetScale;
        vp.tx = vp.targetTx;
        vp.ty = vp.targetTy;
        vp.lastFrameMs = 0;
        this._applyLightboxTransform();
        return;
      }

      this._applyLightboxTransform();
      vp.rafId = requestAnimationFrame(step);
    };
    vp.rafId = requestAnimationFrame(step);
  },

  setLightboxScaleAtPoint(nextScale, clientX, clientY, { immediate = false } = {}) {
    const vp = this._ensureLightboxViewport();
    const metrics = this._getLightboxStageMetrics();
    const px = typeof clientX === 'number' && Number.isFinite(clientX) ? clientX : metrics.centerX;
    const py = typeof clientY === 'number' && Number.isFinite(clientY) ? clientY : metrics.centerY;
    const next = computeCursorAnchoredZoom({
      scale: vp.targetScale,
      tx: vp.targetTx,
      ty: vp.targetTy,
      nextScale,
      clientX: px,
      clientY: py,
      centerX: metrics.centerX,
      centerY: metrics.centerY,
      baseWidth: metrics.baseWidth,
      baseHeight: metrics.baseHeight,
      stageWidth: metrics.stageWidth,
      stageHeight: metrics.stageHeight
    });
    vp.targetScale = next.scale;
    vp.targetTx = next.tx;
    vp.targetTy = next.ty;
    if (immediate) {
      this._stopLightboxRaf();
      vp.scale = next.scale;
      vp.tx = next.tx;
      vp.ty = next.ty;
      this._applyLightboxTransform();
      return;
    }
    this._syncLightboxToolbarUI();
    this._scheduleLightboxFrame();
  },

  zoomLightboxBy(deltaScale, clientX, clientY) {
    const vp = this._ensureLightboxViewport();
    const nextScale = Math.max(LIGHTBOX_MIN_SCALE, Math.min(LIGHTBOX_MAX_SCALE, vp.targetScale + (Number(deltaScale) || 0)));
    this.setLightboxScaleAtPoint(nextScale, clientX, clientY);
  },

  resetLightboxZoom(immediate = false) {
    this._setLightboxZoom(false, immediate);
  },

  handleLightboxWheel(e) {
    if (!e || !this._isLightboxOpen()) return false;
    e.preventDefault?.();
    e.stopPropagation?.();
    const vp = this._ensureLightboxViewport();
    const rawDy = Number(e.deltaY) || 0;
    const modeScale = e.deltaMode === 1 ? 32 : (e.deltaMode === 2 ? 320 : 1);
    const dy = Math.max(-240, Math.min(240, rawDy * modeScale));
    if (!dy) return false;
    let nextScale = vp.targetScale * Math.exp(-dy * 0.0022);
    if (dy > 0 && nextScale < 1.03) nextScale = 1;
    this.setLightboxScaleAtPoint(nextScale, e.clientX, e.clientY);
    return true;
  },

  handleLightboxPointerDown(e) {
    if (!e || !this._isLightboxOpen()) return false;
    if (e.button !== undefined && e.button !== 0) return false;
    if (e.target && typeof e.target.closest === 'function') {
      if (e.target.closest('.lightbox-toolbar, .lightbox-nav')) return false;
    }
    const vp = this._ensureLightboxViewport();
    if (vp.targetScale <= 1.01) return false;
    e.preventDefault?.();
    vp.dragging = true;
    vp.pointerId = e.pointerId !== undefined ? e.pointerId : null;
    vp.dragStartX = Number(e.clientX) || 0;
    vp.dragStartY = Number(e.clientY) || 0;
    vp.dragOriginTx = vp.targetTx;
    vp.dragOriginTy = vp.targetTy;
    vp.dragMoved = false;
    const { stage } = this._getLightboxStageMetrics();
    if (stage && typeof stage.setPointerCapture === 'function' && vp.pointerId !== null) {
      try { stage.setPointerCapture(vp.pointerId); } catch (_) {}
    }
    this._syncLightboxToolbarUI();
    return true;
  },

  handleLightboxPointerMove(e) {
    const vp = this._ensureLightboxViewport();
    if (!vp.dragging || !e) return false;
    if (vp.pointerId !== null && e.pointerId !== undefined && e.pointerId !== vp.pointerId) return false;
    const dx = (Number(e.clientX) || 0) - vp.dragStartX;
    const dy = (Number(e.clientY) || 0) - vp.dragStartY;
    if (Math.hypot(dx, dy) > 4) vp.dragMoved = true;
    const metrics = this._getLightboxStageMetrics();
    const clamped = clampLightboxPan(
      vp.dragOriginTx + dx,
      vp.dragOriginTy + dy,
      vp.targetScale,
      metrics.baseWidth,
      metrics.baseHeight,
      metrics.stageWidth,
      metrics.stageHeight
    );
    vp.targetTx = clamped.tx;
    vp.targetTy = clamped.ty;
    vp.tx = clamped.tx;
    vp.ty = clamped.ty;
    this._scheduleLightboxFrame();
    return true;
  },

  handleLightboxPointerUp(e) {
    const vp = this._ensureLightboxViewport();
    if (!vp.dragging) return false;
    const { stage } = this._getLightboxStageMetrics();
    if (stage && typeof stage.releasePointerCapture === 'function' && vp.pointerId !== null) {
      try { stage.releasePointerCapture(vp.pointerId); } catch (_) {}
    }
    const hadDrag = vp.dragMoved;
    vp.dragging = false;
    vp.pointerId = null;
    vp.dragMoved = false;
    if (hadDrag) {
      vp.suppressBackdropClickUntil = Date.now() + 260;
    }
    this._syncLightboxToolbarUI();
    return true;
  },

  handleLightboxDblClick(e) {
    if (!e || !this._isLightboxOpen()) return false;
    const isImg = e.target && (e.target.id === 'lightbox-image' || e.target.closest?.('#lightbox-image'));
    if (!isImg) return false;
    e.preventDefault?.();
    e.stopPropagation?.();
    this.toggleLightboxZoom(e.clientX, e.clientY);
    return true;
  },

  _shouldIgnoreLightboxBackdropClick() {
    return Boolean(this._lightboxViewport && Date.now() < (this._lightboxViewport.suppressBackdropClickUntil || 0));
  },

  initLightboxInteractions() {
    if (this._lightboxListenersBound || typeof document === 'undefined') return;
    const modal = document.getElementById('modal-lightbox');
    if (!modal || typeof modal.addEventListener !== 'function') return;
    this._lightboxListenersBound = true;
    modal.addEventListener('wheel', (e) => this.handleLightboxWheel(e), { passive: false });
    modal.addEventListener('pointerdown', (e) => this.handleLightboxPointerDown(e));
    modal.addEventListener('pointermove', (e) => this.handleLightboxPointerMove(e));
    modal.addEventListener('pointerup', (e) => this.handleLightboxPointerUp(e));
    modal.addEventListener('pointercancel', (e) => this.handleLightboxPointerUp(e));
    modal.addEventListener('dblclick', (e) => this.handleLightboxDblClick(e));

    const img = document.getElementById('lightbox-image');
    if (img && typeof img.addEventListener === 'function') {
      img.addEventListener('load', () => this._fitLightboxImage());
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', () => {
        if (this._isLightboxOpen()) this._fitLightboxImage();
      }, { passive: true });
    }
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

      if (inputEl && typeof inputEl.addEventListener === 'function' && (!inputEl.dataset || inputEl.dataset.pasteBound !== '1')) {
        if (inputEl.dataset) inputEl.dataset.pasteBound = '1';
        inputEl.addEventListener('paste', handlePaste);
      }
      if (zoneEl && typeof zoneEl.addEventListener === 'function' && (!zoneEl.dataset || zoneEl.dataset.pasteBound !== '1')) {
        if (zoneEl.dataset) zoneEl.dataset.pasteBound = '1';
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
        localStorage.removeItem('tinhminh_bg_src');
        return;
      }
      localStorage.setItem('tinhminh_bg_src', String(bgValue));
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
