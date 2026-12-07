/**
 * ===================================================================
 * PANDORA ASSET CACHE (Browser Persistent Caching)
 * ===================================================================
 * Menyimpan seluruh asset 3D (FBX, textures, rig) di browser storage
 * (Cache API + IndexedDB fallback).
 * 
 * - First load: Asset diunduh dan otomatis disimpan ke cache browser.
 * - Reload / Revisit berikutnya: 100% dimuat instan dari local cache
 *   (0ms latency, hemat kuota data, anti-blank saat masuk demo mode).
 * ===================================================================
 */

(function () {
    // Cache build game berlaku per build, karena nama dan isi paket berubah tiap Generate
    const BUILD_ID = window.PANDORA_BUILD_ID || '';
    const CACHE_NAME = BUILD_ID ? 'pandora-packs-' + BUILD_ID : 'pandora-assets-v1';
    const IDB_NAME = BUILD_ID ? 'pandora_packs_' + BUILD_ID : 'pandora_asset_cache_db';
    const IDB_VERSION = 1;
    const IDB_STORE = 'asset_buffers';

    // Aktifkan in-memory Three.js cache
    if (typeof THREE !== 'undefined' && THREE.Cache) {
        THREE.Cache.enabled = true;
    }

    // Build lama (termasuk yang masih menyimpan aset tanpa enkripsi) dihapus dari browser pemain
    if (BUILD_ID) {
        if ('caches' in window) {
            caches.keys().then((names) => names.forEach((name) => {
                if (name.startsWith('pandora-') && name !== CACHE_NAME) caches.delete(name);
            })).catch(() => {});
        }
        if ('indexedDB' in window && window.indexedDB.databases) {
            window.indexedDB.databases().then((list) => list.forEach((db) => {
                if (db.name && db.name.startsWith('pandora_') && db.name !== IDB_NAME) window.indexedDB.deleteDatabase(db.name);
            })).catch(() => {});
        }
    }

    // --- IndexedDB Fallback Store ---
    function openIDB() {
        return new Promise((resolve, reject) => {
            if (typeof window === 'undefined' || !('indexedDB' in window)) {
                return reject(new Error('IndexedDB tidak didukung'));
            }
            try {
                const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains(IDB_STORE)) {
                        db.createObjectStore(IDB_STORE);
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            } catch (err) {
                reject(err);
            }
        });
    }

    async function idbGet(url) {
        try {
            const db = await openIDB();
            return new Promise((resolve) => {
                const tx = db.transaction(IDB_STORE, 'readonly');
                const store = tx.objectStore(IDB_STORE);
                const req = store.get(url);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            });
        } catch {
            return null;
        }
    }

    async function idbSet(url, buffer) {
        try {
            const db = await openIDB();
            return new Promise((resolve) => {
                const tx = db.transaction(IDB_STORE, 'readwrite');
                const store = tx.objectStore(IDB_STORE);
                store.put(buffer, url);
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => resolve(false);
            });
        } catch {
            return false;
        }
    }

    // --- Cache API Store ---
    async function cacheApiGet(url) {
        if (typeof window === 'undefined' || !('caches' in window)) return null;
        try {
            const cache = await caches.open(CACHE_NAME);
            const match = await cache.match(url);
            if (match && match.ok) {
                return await match.arrayBuffer();
            }
        } catch (e) {
            // Abaikan jika sandbox / origin tidak mengizinkan Cache API
        }
        return null;
    }

    async function cacheApiSet(url, responseClone) {
        if (typeof window === 'undefined' || !('caches' in window)) return false;
        try {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(url, responseClone);
            return true;
        } catch (e) {
            return false;
        }
    }

    function extractUrlBase(url) {
        if (typeof THREE !== 'undefined' && THREE.LoaderUtils && THREE.LoaderUtils.extractUrlBase) {
            return THREE.LoaderUtils.extractUrlBase(url);
        }
        const parts = url.split('/');
        parts.pop();
        return parts.length === 0 ? '' : parts.join('/') + '/';
    }

    // Klip hasil pemanggangan Generate Game (lihat tools/protect/bake-clips.js)
    function decodeBakedClip(buffer) {
        const head = new DataView(buffer);
        if (buffer.byteLength < 8 || head.getUint32(0, true) !== 0x504c4350) return null;
        const jsonLength = head.getUint32(4, true);
        const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, jsonLength)));
        let offset = 8 + jsonLength;
        const classes = {
            vector: THREE.VectorKeyframeTrack,
            quaternion: THREE.QuaternionKeyframeTrack,
            number: THREE.NumberKeyframeTrack
        };
        const tracks = meta.t.map((track) => {
            // Disalin (slice): buffer yang sama bisa dibagi beberapa pemuat, dan sebagian kode mengubah nilai track
            const times = new Float32Array(buffer.slice(offset, offset + track.c * 4));
            offset += track.c * 4;
            const values = new Float32Array(buffer.slice(offset, offset + track.v * 4));
            offset += track.v * 4;
            return new classes[track.k](track.n, times, values);
        });
        return { animations: [new THREE.AnimationClip(meta.n, meta.d, tracks)], traverse() {} };
    }

    // ---------- Klip animasi ringkas di Studio (api/clip.php) ----------
    // FBX animasi diganti klip biner hasil panggang server (~10x lebih kecil). Build tidak memakai ini:
    // file hero-nya sudah dipanggang saat Generate Game.
    const CLIP_INDEX_TIMEOUT_MS = 8000;
    const clipIndex = {
        clips: null,        // { 'hero/red/idle2.fbx': versi }
        request: null
    };

    // 'http://host/sub/hero/red/x.fbx' -> { base: 'http://host/sub/', rel: 'hero/red/x.fbx' }
    function splitHeroUrl(url) {
        const clean = String(url).split('?')[0];
        const at = clean.startsWith('hero/') ? 0 : clean.lastIndexOf('/hero/') + 1;
        if (at < 0 || (at === 0 && !clean.startsWith('hero/'))) return null;
        let rel;
        try { rel = decodeURIComponent(clean.slice(at)); } catch (_) { rel = clean.slice(at); }
        return { base: clean.slice(0, at), rel };
    }

    function studioClipsEnabled() {
        return !BUILD_ID && !window.PANDORA_RUNTIME && typeof location !== 'undefined' && location.protocol !== 'file:';
    }

    function loadClipIndex() {
        if (!studioClipsEnabled()) return Promise.resolve(null);
        if (!clipIndex.request) {
            clipIndex.request = fetch('api/clip.php?list=1', { cache: 'no-cache' })
                .then(res => (res.ok ? res.json() : null))
                .then(data => {
                    clipIndex.clips = data && data.clips && typeof data.clips === 'object' ? data.clips : {};
                    // Klip yang belum ada / basi dipanggang di latar untuk pemuatan berikutnya
                    if (data && data.missing > 0 && !data.baking) fetch('api/clip.php?bake=1').catch(() => {});
                    return clipIndex.clips;
                })
                .catch(() => { clipIndex.clips = {}; return clipIndex.clips; });
        }
        if (clipIndex.clips) return Promise.resolve(clipIndex.clips);
        // Server lambat tidak boleh menahan pemuatan: lewat batas waktu, pemanggil ini memakai FBX asli,
        // pemanggil berikutnya tetap memakai daftar klip begitu tiba
        return Promise.race([
            clipIndex.request,
            new Promise(resolve => setTimeout(() => resolve(null), CLIP_INDEX_TIMEOUT_MS))
        ]);
    }

    // Alamat klip untuk FBX animasi, atau null bila tidak ada klip segar
    function clipUrlFor(url, clips) {
        if (!clips) return null;
        const parts = splitHeroUrl(url);
        if (!parts) return null;
        const version = clips[parts.rel];
        if (!version) return null;
        return parts.base + 'api/clip.php?f=' + encodeURIComponent(parts.rel) + '&v=' + encodeURIComponent(version);
    }

    if (studioClipsEnabled()) loadClipIndex();

    const PandoraAssetCache = {
        stats: {
            cacheHits: 0,
            cacheMisses: 0
        },

        isCacheSupported() {
            return (typeof window !== 'undefined') && (('caches' in window) || ('indexedDB' in window));
        },

        /**
         * Mengambil ArrayBuffer dari cache atau download jika belum ada
         */
        // Unduhan latar dan pemuatan model bisa meminta file yang sama bersamaan
        inflight: new Map(),

        getAssetBuffer(url) {
            if (!this.inflight.has(url)) {
                const request = this.readAssetBuffer(url).finally(() => this.inflight.delete(url));
                this.inflight.set(url, request);
            }
            return this.inflight.get(url);
        },

        async readAssetBuffer(url) {
            const vault = window.PandoraVault;
            if (vault && vault.covers(url)) {
                await vault.ready;
                const pack = vault.locate(url);
                return vault.open(await this.readStored(pack.key, pack.url));
            }
            return this.readStored(url, url);
        },

        // key adalah nama di cache, url alamat unduhnya (bisa berbeda karena URL paket bertanda tangan)
        async readStored(key, url) {
            // 1. Cek Cache API
            let buffer = await cacheApiGet(key);
            if (buffer && buffer.byteLength > 0) {
                this.stats.cacheHits++;
                console.log(`[PandoraAssetCache ⚡] HIT (Cache API): ${url} (${(buffer.byteLength / 1024).toFixed(1)} KB)`);
                return buffer;
            }

            // 2. Cek IndexedDB
            buffer = await idbGet(key);
            if (buffer && buffer.byteLength > 0) {
                this.stats.cacheHits++;
                console.log(`[PandoraAssetCache ⚡] HIT (IndexedDB): ${url} (${(buffer.byteLength / 1024).toFixed(1)} KB)`);
                // Replikasi ke Cache API jika memungkinkan
                try {
                    const blob = new Blob([buffer]);
                    cacheApiSet(key, new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } }));
                } catch (_) {}
                return buffer;
            }

            // 3. Cache Miss: Unduh via Network
            this.stats.cacheMisses++;
            console.log(`[PandoraAssetCache 🌐] MISS (Downloading): ${url}`);
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`Gagal memuat asset (${response.status}): ${url}`);
            }

            const responseClone = response.clone();
            const freshBuffer = await response.arrayBuffer();

            // Selesai ditulis sebelum kembali, supaya pembacaan berikutnya tidak mengunduh ulang
            // Satu tempat cukup; IndexedDB hanya untuk browser tanpa Cache API (halaman http://)
            let cached = false;
            try {
                cached = await cacheApiSet(key, responseClone);
            } catch (_) {}
            if (!cached) {
                try {
                    await idbSet(key, freshBuffer);
                } catch (_) {}
            }

            return freshBuffer;
        },

        /**
         * Mengunduh banyak file ke cache secara paralel tanpa mengurainya.
         * Pemuat model mengambil file satu per satu (await berurutan); lewat jaringan lambat atau
         * tunnel, jeda tiap permintaan menumpuk. Dengan prefetch, unduhan berjalan bersamaan dan
         * pemuat tinggal membaca dari cache / permintaan yang sedang berjalan (inflight).
         */
        async prefetch(urls, concurrency = 6) {
            // Di Studio, FBX animasi yang sudah punya klip diunduh sebagai klip (jauh lebih kecil)
            const clips = studioClipsEnabled() ? await loadClipIndex() : null;
            const queue = Array.from(new Set((urls || []).filter(Boolean).map(url => clipUrlFor(url, clips) || url)));
            const worker = async () => {
                while (queue.length > 0) {
                    const url = queue.shift();
                    try { await this.getAssetBuffer(url); } catch (_) { /* file opsional */ }
                }
            };
            return Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
        },

        /**
         * Memuat FBX dengan caching terintegrasi
         * @param {string} url - URL path file FBX
         * @param {THREE.FBXLoader} [loader] - Instance FBXLoader opsional
         * @returns {Promise<THREE.Group>}
         */
        async loadFBX(url, loader) {
            if (!loader) {
                loader = (typeof THREE !== 'undefined' && THREE.FBXLoader) ? new THREE.FBXLoader() : null;
            }
            if (!loader) {
                throw new Error('THREE.FBXLoader tidak tersedia.');
            }

            const basePath = extractUrlBase(url);

            if (studioClipsEnabled()) {
                const clipUrl = clipUrlFor(url, await loadClipIndex());
                if (clipUrl) {
                    try {
                        const clip = decodeBakedClip(await this.getAssetBuffer(clipUrl));
                        if (clip) return clip;
                    } catch (err) {
                        console.warn('[PandoraAssetCache] Klip ' + clipUrl + ' gagal, memakai FBX asli:', err);
                    }
                }
            }

            try {
                const buffer = await this.getAssetBuffer(url);
                const baked = BUILD_ID ? decodeBakedClip(buffer) : null;
                if (baked) return baked;
                // Parse langsung dari buffer memori (0ms network)
                const object = loader.parse(buffer, basePath);
                // Game hasil Generate: tekstur model hero disimpan terpisah sebagai KTX2
                return window.PandoraKTX2 ? PandoraKTX2.applyToFbx(object, url) : object;
            } catch (err) {
                if (err && err.message && err.message.includes('404')) {
                    throw err;
                }
                console.warn(`[PandoraAssetCache] Gagal parse buffer ${url}, fallback ke loader.load:`, err);
                return new Promise((resolve, reject) => {
                    loader.load(url, resolve, undefined, reject);
                });
            }
        },

        /**
         * Membersihkan semua asset yang tersimpan di cache browser
         */
        async clear() {
            let res = false;
            if (typeof window !== 'undefined' && 'caches' in window) {
                try {
                    await caches.delete(CACHE_NAME);
                    res = true;
                } catch (_) {}
            }
            if (typeof window !== 'undefined' && 'indexedDB' in window) {
                try {
                    window.indexedDB.deleteDatabase(IDB_NAME);
                    res = true;
                } catch (_) {}
            }
            this.stats.cacheHits = 0;
            this.stats.cacheMisses = 0;
            console.log('[PandoraAssetCache] Seluruh cache asset berhasil dihapus.');
            return res;
        }
    };

    window.PandoraAssetCache = PandoraAssetCache;
})();
