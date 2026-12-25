/**
 * Database Media Blob Store Mixin
 */
(function (root) {
  'use strict';

  const methods = {
    // --- MEDIA BLOB STORE (V3) ---
    _hasMediaStore() {
      return Boolean(
        this.db &&
        this.db.objectStoreNames &&
        typeof this.db.objectStoreNames.contains === 'function' &&
        this.db.objectStoreNames.contains('media')
      );
    },
  
    generateMediaId() {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `med_${crypto.randomUUID().replace(/-/g, '')}`;
      }
      const t = Date.now().toString(36);
      const r = Math.random().toString(36).slice(2, 10);
      return `med_${t}_${r}`;
    },
  
    _normalizeMediaId(idOrRef) {
      if (typeof idOrRef !== 'string') return '';
      const trimmed = idOrRef.trim();
      if (!trimmed) return '';
      const rawId = trimmed.startsWith('media:') ? trimmed.slice(6) : trimmed;
      return globalThis.TinhMinhSecurity.isValidEntityId(rawId) ? rawId : '';
    },
  
    _notifyMediaRevoke(payload) {
      if (typeof this.onMediaRevoke === 'function') {
        try {
          this.onMediaRevoke(payload);
        } catch (_) {}
      }
    },
  
    _dataUrlToBlob(dataUrl) {
      if (typeof dataUrl !== 'string') return null;
      const trimmed = dataUrl.trim();
      const match = trimmed.match(/^data:(image\/(?:webp|png|jpeg|jpg|gif));base64,([A-Za-z0-9+/=_-]+)$/i);
      if (!match) return null;
      const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      let b64 = match[2].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4 !== 0) b64 += '=';
      try {
        let bytes;
        if (typeof atob === 'function') {
          const binary = atob(b64);
          bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
        } else if (typeof Buffer !== 'undefined') {
          bytes = new Uint8Array(Buffer.from(b64, 'base64'));
        } else {
          return null;
        }
        return new Blob([bytes], { type: mimeType });
      } catch (_) {
        return null;
      }
    },
  
    async _blobToDataUrl(blob, fallbackMime = 'image/webp') {
      if (!blob || typeof blob !== 'object') return '';
      const mime = (typeof blob.type === 'string' && blob.type) ? blob.type : fallbackMime;
      if (typeof FileReader !== 'undefined') {
        try {
          return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
            reader.readAsDataURL(blob);
          });
        } catch (_) {}
      }
      if (typeof blob.arrayBuffer === 'function') {
        const ab = await blob.arrayBuffer();
        const bytes = new Uint8Array(ab);
        if (typeof Buffer !== 'undefined') {
          return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
        }
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return `data:${mime};base64,${btoa(binary)}`;
      }
      return '';
    },
  
    _transformCardImageSlots(card, visitor) {
      if (!card || typeof card !== 'object' || typeof visitor !== 'function') return;
      if (Array.isArray(card.images)) {
        for (let i = 0; i < card.images.length; i++) {
          if (typeof card.images[i] === 'string' && card.images[i]) {
            const next = visitor(card.images[i]);
            if (next !== undefined) card.images[i] = next;
          }
        }
      } else if (typeof card.image === 'string' && card.image) {
        const next = visitor(card.image);
        if (next !== undefined) card.images = next ? [next] : [];
      }
      if (Array.isArray(card.explanationImages)) {
        for (let i = 0; i < card.explanationImages.length; i++) {
          if (typeof card.explanationImages[i] === 'string' && card.explanationImages[i]) {
            const next = visitor(card.explanationImages[i]);
            if (next !== undefined) card.explanationImages[i] = next;
          }
        }
      }
      if (typeof card.explanationImage === 'string' && card.explanationImage) {
        const next = visitor(card.explanationImage);
        if (next !== undefined) card.explanationImage = next;
      }
      const visitOptions = (opts) => {
        if (!Array.isArray(opts)) return;
        for (let i = 0; i < opts.length; i++) {
          const opt = opts[i];
          if (opt && typeof opt === 'object' && typeof opt.image === 'string' && opt.image) {
            const next = visitor(opt.image);
            if (next !== undefined) opt.image = next;
          }
        }
      };
      visitOptions(card.rawOptions);
      visitOptions(card.options);
    },
  
    _collectCardMediaIds(card, outSet = new Set()) {
      this._transformCardImageSlots(card, (val) => {
        const mediaId = globalThis.TinhMinhSecurity.extractMediaId(val);
        if (mediaId) outSet.add(mediaId);
      });
      return outSet;
    },
  
    _cardHasInlineDataImage(card) {
      let found = false;
      this._transformCardImageSlots(card, (val) => {
        if (!found && typeof val === 'string' && /^data:image\//i.test(val.trim())) {
          found = true;
        }
      });
      return found;
    },
  
    _cloneCardForMutation(card) {
      const clone = { ...card };
      if (Array.isArray(card.images)) clone.images = card.images.slice();
      if (Array.isArray(card.explanationImages)) clone.explanationImages = card.explanationImages.slice();
      if (Array.isArray(card.rawOptions)) {
        clone.rawOptions = card.rawOptions.map(o => (o && typeof o === 'object' ? { ...o } : o));
      }
      if (Array.isArray(card.options)) {
        clone.options = card.options.map(o => (o && typeof o === 'object' ? { ...o } : o));
      }
      return clone;
    },
  
    _extractInlineMediaFromCards(cards, mediaMap = new Map(), dedupDataUrlToId = new Map()) {
      const mutatedCards = [];
      let migratedCardsCount = 0;
      let migratedImagesCount = 0;
  
      for (let i = 0; i < cards.length; i++) {
        const srcCard = cards[i];
        if (!srcCard || typeof srcCard !== 'object') continue;
        const cloned = this._cloneCardForMutation(srcCard);
        let cardChanged = false;
  
        this._transformCardImageSlots(cloned, (val) => {
          if (typeof val !== 'string') return undefined;
          const trimmed = val.trim();
          if (!/^data:image\//i.test(trimmed)) return undefined;
          let mediaId = dedupDataUrlToId.get(trimmed);
          if (!mediaId) {
            const blob = this._dataUrlToBlob(trimmed);
            if (!blob) return undefined;
            mediaId = this.generateMediaId();
            dedupDataUrlToId.set(trimmed, mediaId);
            mediaMap.set(mediaId, {
              id: mediaId,
              blob,
              mimeType: blob.type || 'image/webp',
              size: blob.size || 0,
              createdAt: Date.now()
            });
          }
          cardChanged = true;
          migratedImagesCount++;
          return `media:${mediaId}`;
        });
  
        if (cardChanged) {
          this._attachCardImageGetter(cloned);
          mutatedCards.push(cloned);
          migratedCardsCount++;
        }
      }
  
      return { mutatedCards, mediaMap, migratedCardsCount, migratedImagesCount };
    },
  
    async _commitMediaAndCardsTx(mediaRecords, cardsToPut) {
      const tx = this._tx(['media', 'cards'], 'readwrite');
      return new Promise((resolve, reject) => {
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          reject(err || tx.error || new Error('Media+cards transaction failed'));
        };
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve(true);
        };
        tx.onerror = (e) => fail(tx.error || e?.target?.error);
        tx.onabort = (e) => fail(tx.error || e?.target?.error || new Error('Media+cards transaction aborted'));
  
        try {
          const mediaStore = tx.objectStore('media');
          const cardStore = tx.objectStore('cards');
          for (const rec of mediaRecords) {
            const req = mediaStore.put(rec);
            if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
          }
          for (const card of cardsToPut) {
            const req = cardStore.put(card);
            if (req && typeof req === 'object') req.onerror = (ev) => fail(req.error || ev?.target?.error);
          }
        } catch (err) {
          try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
          fail(err);
        }
      });
    },
  
    async putMediaBlob(blobOrDataUrl, id = null) {
      await this.init();
      if (!this._hasMediaStore()) {
        throw new Error('IndexedDB media object store is not available.');
      }
      let blob = blobOrDataUrl;
      if (typeof blobOrDataUrl === 'string') {
        blob = this._dataUrlToBlob(blobOrDataUrl);
      }
      if (!blob || typeof blob !== 'object' || typeof blob.size !== 'number') {
        throw new TypeError('putMediaBlob requires a valid Blob or data:image URL.');
      }
      let mediaId = '';
      if (id !== null && id !== undefined) {
        mediaId = this._normalizeMediaId(id);
        if (!mediaId) {
          throw new TypeError('Invalid media ID.');
        }
      } else {
        mediaId = this.generateMediaId();
      }
      const record = {
        id: mediaId,
        blob,
        mimeType: (typeof blob.type === 'string' && blob.type) ? blob.type : 'image/webp',
        size: blob.size || 0,
        createdAt: Date.now()
      };
      const tx = this._tx('media', 'readwrite');
      const store = tx.objectStore('media');
      await this._promisify(store.put(record));
      return mediaId;
    },
  
    async getMediaRecord(idOrRef) {
      const mediaId = this._normalizeMediaId(idOrRef);
      if (!mediaId) return null;
      await this.init();
      if (!this._hasMediaStore()) return null;
      const tx = this._tx('media', 'readonly');
      const store = tx.objectStore('media');
      return (await this._promisify(store.get(mediaId))) || null;
    },
  
    async getMediaBlob(idOrRef) {
      const record = await this.getMediaRecord(idOrRef);
      return (record && record.blob) ? record.blob : null;
    },
  
    async getAllMediaKeys() {
      await this.init();
      if (!this._hasMediaStore()) return [];
      const tx = this._tx('media', 'readonly');
      const store = tx.objectStore('media');
      if (typeof store.getAllKeys === 'function') {
        const keys = await this._promisify(store.getAllKeys());
        return Array.isArray(keys) ? keys : [];
      }
      const records = await this._promisify(store.getAll());
      return Array.isArray(records) ? records.map(r => r && r.id).filter(Boolean) : [];
    },
  
    async deleteMediaBlobs(ids) {
      if (!ids) return 0;
      const arr = Array.isArray(ids) || ids instanceof Set ? Array.from(ids) : [ids];
      const uniqueIds = Array.from(new Set(arr.map(x => this._normalizeMediaId(x)).filter(Boolean)));
      if (uniqueIds.length === 0) return 0;
  
      await this.init();
      if (!this._hasMediaStore()) return 0;
  
      const tx = this._tx('media', 'readwrite');
      await new Promise((resolve, reject) => {
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          reject(err || tx.error || new Error('deleteMediaBlobs transaction failed'));
        };
        if ('oncomplete' in tx) {
          tx.oncomplete = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          tx.onerror = (e) => fail(tx.error || e?.target?.error);
          tx.onabort = (e) => fail(tx.error || e?.target?.error);
        }
        try {
          const store = tx.objectStore('media');
          for (const mediaId of uniqueIds) {
            store.delete(mediaId);
          }
          if (!('oncomplete' in tx)) resolve();
        } catch (err) {
          try { if (typeof tx.abort === 'function') tx.abort(); } catch (_) {}
          fail(err);
        }
      });
  
      this._notifyMediaRevoke({ ids: uniqueIds });
      return uniqueIds.length;
    },
  
    _collectSnapshotMediaIds(snap, targetSet = new Set()) {
      if (!snap || typeof snap !== 'object') return targetSet;
      if (Array.isArray(snap.mediaIds)) {
        for (let i = 0; i < snap.mediaIds.length; i++) {
          const mid = this._normalizeMediaId(snap.mediaIds[i]);
          if (mid) targetSet.add(mid);
        }
      } else if (Array.isArray(snap.cards)) {
        for (let i = 0; i < snap.cards.length; i++) {
          this._collectCardMediaIds(snap.cards[i], targetSet);
        }
      }
      return targetSet;
    },
  
    _collectRetainedMediaIds(cards, snapshots) {
      const retainedIds = new Set();
      for (const card of cards) {
        this._collectCardMediaIds(card, retainedIds);
      }
      if (Array.isArray(snapshots)) {
        for (const snapshot of snapshots) {
          this._collectSnapshotMediaIds(snapshot, retainedIds);
        }
      }
      return retainedIds;
    },
  
    async gcOrphanedMedia(candidateIds = null) {
      await this.init();
      if (!this._hasMediaStore()) return { deletedCount: 0, deletedIds: [] };

      const tx = this._tx(['cards', 'meta', 'media'], 'readwrite');
      const media = tx.objectStore('media');
      const cards = tx.objectStore('cards').getAll();
      const snapshots = tx.objectStore('meta').get('db_snapshots');
      const useKeys = typeof media.getAllKeys === 'function';
      const keys = useKeys ? media.getAllKeys() : media.getAll();
      const deletedIds = await new Promise((resolve, reject) => {
        let orphaned = [];
        let error;
        tx.oncomplete = () => resolve(orphaned);
        tx.onerror = (event) => { error = event.target.error; };
        tx.onabort = () => reject(error || tx.error || new Error('Media cleanup aborted.'));

        // Requests in one transaction complete in order. Keep the reference scan and deletes together.
        keys.onsuccess = () => {
          try {
            const retained = this._collectRetainedMediaIds(cards.result, snapshots.result?.value);
            const allIds = useKeys ? keys.result : keys.result.map(record => record.id);
            orphaned = allIds.filter(id => (!candidateIds || candidateIds.has(id)) && !retained.has(id));
            for (const id of orphaned) media.delete(id);
          } catch (err) {
            error = err;
            tx.abort();
          }
        };
      });

      if (deletedIds.length > 0) this._notifyMediaRevoke({ ids: deletedIds });
      return { deletedCount: deletedIds.length, deletedIds };
    },
  
    async migrateInlineCardImagesToMedia() {
      if (this._mediaMigrationPromise) {
        return this._mediaMigrationPromise;
      }
      this._mediaMigrationPromise = (async () => {
        await this.init();
        if (!this._hasMediaStore()) {
          return { migratedCards: 0, migratedImages: 0, skipped: true };
        }
  
        const allCards = await this.getAllCards();
        const targetCards = allCards.filter(c => this._cardHasInlineDataImage(c));
        if (targetCards.length === 0) {
          return { migratedCards: 0, migratedImages: 0, skipped: false };
        }
  
        const dedupMap = new Map();
        const CHUNK_SIZE = 20;
        let totalMigratedCards = 0;
        let totalMigratedImages = 0;
  
        for (let offset = 0; offset < targetCards.length; offset += CHUNK_SIZE) {
          const chunk = targetCards.slice(offset, offset + CHUNK_SIZE);
          const mediaMap = new Map();
          const { mutatedCards, migratedCardsCount, migratedImagesCount } =
            this._extractInlineMediaFromCards(chunk, mediaMap, dedupMap);
  
          if (mutatedCards.length === 0) continue;
          await this._commitMediaAndCardsTx(Array.from(mediaMap.values()), mutatedCards);
          totalMigratedCards += migratedCardsCount;
          totalMigratedImages += migratedImagesCount;
        }
  
        if (totalMigratedCards > 0) {
          this.invalidateSubjectCache();
          try {
            await this.setMeta('mediaMigrationStats', {
              migratedCards: totalMigratedCards,
              migratedImages: totalMigratedImages,
              completedAt: Date.now()
            });
          } catch (_) {}
        }
  
        return {
          migratedCards: totalMigratedCards,
          migratedImages: totalMigratedImages,
          skipped: false
        };
      })();
  
      try {
        return await this._mediaMigrationPromise;
      } finally {
        this._mediaMigrationPromise = null;
      }
    }
  };

  const registry = root.__TinhMinhDbMixins || (root.__TinhMinhDbMixins = {});
  registry.media = methods;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = methods;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this)));
