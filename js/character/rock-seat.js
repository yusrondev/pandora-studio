/* =========================================================
   DUDUK DI BATU (tombol Segitiga / klik kanan)
   Hero yang punya hero/<folder>/stand-to-sitting.fbx (klip "stand_to_sitting") bisa duduk di batu daratan:
   - Hadapan duduk bebas 100% mengikuti arah hadap karakter saat ini (tanpa jalan memutar / tanpa putar otomatis ke air).
   - Pantat diletakkan tepat di permukaan batu (raycast ke mesh batu), kaki ditahan di atas tanah
     dengan IK dua tulang, jadi tidak mengambang dan tidak tembus.
   - Berdiri: gerak (WASD / analog), lompat, atau Segitiga lagi -> klip diputar mundur.
   - Memancing tetap bisa sambil duduk: pose joran (IK lengan) ditumpuk di atas pose duduk, badan
     berputar terbatas dengan pantat sebagai poros saat membidik.
   Posisi & bobot klip ikut tersinkron ke pemain lain lewat state animasi biasa (remote-players.js).
   ========================================================= */
(function () {
    const CLIP = 'stand_to_sitting';
    // Waktu klip stand-to-sitting.fbx (2.23 dtk): berdiri diam s/d ~0.5, pinggul turun 0.55 -> 1.55, lalu menetap
    const T_IN = 0.3;           // klip dimulai di sini (detik awal hanya berdiri diam)
    const T_DROP0 = 0.55;       // pinggul mulai turun
    const T_DROP1 = 1.55;       // pinggul sudah di kursi
    const T_OUT = 0.62;         // saat berdiri: lepas kendali di sini (pinggul hampir tegak)
    const SIT_RATE = 1.0;
    const STAND_RATE = 1.25;
    const HAND_LIFT = 0.022;    // telapak bertumpu di atas paha (tidak tembus celana)
    const BUTT_DROP = 0.115;    // sendi pinggul -> permukaan pantat di batu (menempel mantap di kontur bulat batu)
    const CHAIR_BUTT_DROP = 0.182; // jarak sendi pinggul ke dasar pantat/paha di kursi datar (lebih besar = duduk lebih tinggi di atas kain)
    const FOOT_H = 0.122;       // tinggi sendi pergelangan kaki dari tanah saat duduk
    const SOLE_GAP = 0.018;     // sol & ujung sepatu sedikit di atas tanah: tidak berimpit (z-fighting berkedip)
    const WALK = 1.25;          // m/s saat berjalan ke titik duduk
    const NEAR_WATER = 6.5;     // air dalam radius ini (dari kaki) = mode "menghadap air"
    const MAX_YAW_TWIST = 0.75; // putaran badan maksimum dari arah duduk (saat membidik joran)
    const PROMPT_R = 1.1;       // jarak tepi batu untuk menampilkan petunjuk

    const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
    const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
    const _Y = new THREE.Vector3(0, 1, 0);
    const sm = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const groundAt = (x, z) => (typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0);
    const depthAt = (x, z) => { const TP = window.TerraPaint; const d = TP && TP.waterDepthAt ? TP.waterDepthAt(x, z) : -1; return d > 0 ? d : 0; };

    const PandoraRockSeat = {
        active: false,
        phase: null,        // 'walk' | 'turn' | 'sit' | 'seated' | 'stand'
        plan: null,
        char: null,
        promptEl: null,
        promptT: 0,
        nearRock: false,
        nearLabel: 'Duduk di batu',

        character() {
            return (typeof wolfCharacter !== 'undefined' && wolfCharacter) ? wolfCharacter : window.wolfCharacter;
        },

        hasClip(c) {
            return !!(c && c.actions && c.actions[CLIP]);
        },

        ownsAction(c, action) {
            return !!(action && c && c.actions && c.actions[CLIP] === action && (this.active || c.castTarget === 0));
        },

        // Duduk = pantat di batu (memancing tetap jalan, gerak & serangan dikunci)
        isSeated() {
            return this.active && (this.phase === 'sit' || this.phase === 'seated' || this.phase === 'stand');
        },

        canBegin(c) {
            if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
            if (!c || !c.root || !c.mixer || !c.isLoaded || c.isDead || c.isJumping || c.isTakingHit) return false;
            if (c.isPunching || c.isKicking || c.isBlocking) return false;
            if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
            if (window.PandoraUltimateCasting || window.PandoraGamePaused || window.PandoraFishingBusy) return false;
            if (typeof isFoxSwimmingDeep !== 'undefined' && isFoxSwimmingDeep) return false;
            if (window.isFoxShoulderInWater) return false;
            if (window.PandoraDodge && PandoraDodge.isBusy(c)) return false;
            if (window.PandoraBackflip && PandoraBackflip.active) return false;
            if (window.PandoraFishCook && PandoraFishCook.eat) return false;
            if (window.PandoraPebbleThrow && PandoraPebbleThrow.state !== 'idle') return false;
            if (window.PandoraFishBag && PandoraFishBag.isOpen) return false;
            // pose lain yang sedang menimpa (jutsu, rage, klip pad) tidak dipotong
            if (c.castAction && c.castTarget && c.castAction !== c.actions[CLIP]) return false;
            return true;
        },

        // Tombol Segitiga / Klik kanan. true = tombol dipakai di sini (tendangan / klip segitiga tidak dijalankan).
        request() {
            if (window.PandoraCrashFall && PandoraCrashFall.active) return false;
            const c = this.character();
            if (!this.hasClip(c)) return false;
            // Debounce agar pointerdown + mousedown (atau touchstart + click) dari 1 klik tidak memicu duduk lalu langsung batal
            const now = (typeof performance !== 'undefined') ? performance.now() : Date.now();
            if (now - (this._lastReqAt || 0) < 180) return this.active || this.nearRock;
            if (this.active) {
                this._lastReqAt = now;
                if (this.phase === 'walk' || this.phase === 'turn') this.release(c, false);
                else if (!window.PandoraFishingBusy) this.standUp(c);
                return true;
            }
            if (!this.canBegin(c)) return false;
            const plan = this.findSeat(c);
            if (!plan) return false;
            this._lastReqAt = now;
            this.begin(c, plan);
            return true;
        },

        // ---------- Mencari tempat duduk ----------
        rocksNear(c, R) {
            const TP = window.TerraPaint;
            if (!TP || !TP.ready || !TP.seatRocks) return [];
            const p = c.root.position;
            const pg = groundAt(p.x, p.z);
            return TP.seatRocks(p.x, p.z, R).filter((r) => {
                if (r.top - Math.min(r.g0, pg) < 0.2) return false;   // terlalu pendek untuk diduduki
                if (r.d - r.rM > R) return false;
                // Tolak hanya bila batu terendam air (puncak batu tidak muncul cukup di atas permukaan air)
                const wl = TP.waterLevelAt ? TP.waterLevelAt(r.x, r.z) : NaN;
                if (wl === wl && r.top <= wl + 0.12) return false;
                return true;
            }).sort((a, b) => (a.d - a.rM) - (b.d - b.rM));
        },

        // Kunci unik tempat duduk (sama di semua client multiplayer) agar maks 1 pemain per kursi/batu
        seatKeyOf(plan) {
            if (!plan) return '';
            if (plan.isObjectSeat && plan.objectItem && plan.objectItem.root) {
                const rp = plan.objectItem.root.position;
                return `obj:${plan.objectItem.name || ''}:${Math.round(rp.x * 10)}:${Math.round(rp.z * 10)}`;
            }
            if (plan.rock) {
                return `rock:${Math.round(plan.rock.x * 10)}:${Math.round(plan.rock.z * 10)}`;
            }
            return plan.S ? `pt:${Math.round(plan.S.x * 10)}:${Math.round(plan.S.z * 10)}` : '';
        },

        // Snapshot status duduk untuk disinkronkan lewat multiplayer (remote-players.js)
        netSnapshot() {
            if (!this.active || !this.plan || this.phase === 'stand') return null;
            const k = this.plan.seatKey || this.seatKeyOf(this.plan);
            if (!k || !this.plan.S) return null;
            return {
                k,
                x: Math.round(this.plan.S.x * 100) / 100,
                z: Math.round(this.plan.S.z * 100) / 100,
                s: (this.phase === 'sit' || this.phase === 'seated') ? 1 : 0
            };
        },

        // Cek apakah kursi/batu ini sedang diduduki atau sedang dituju oleh pemain online lain (maks 1 pemain)
        seatOccupant(plan) {
            if (!plan) return null;
            const RP = window.PandoraRemotePlayers;
            if (!RP || !RP.active || !RP.players || !RP.players.size) return null;
            const myStage = window.currentStageId || null;
            const key = plan.seatKey || this.seatKeyOf(plan);
            const sx = plan.S ? plan.S.x : 0, sz = plan.S ? plan.S.z : 0;
            for (const [id, rp] of RP.players) {
                if (!rp || rp.dead) continue;
                if ((rp.stage || null) !== myStage) continue;
                if (rp.seat && rp.seat.k) {
                    if (key && rp.seat.k === key) return { id, rp, seated: !!rp.seat.s };
                    if (Number.isFinite(rp.seat.x) && Number.isFinite(rp.seat.z) && Math.hypot(sx - rp.seat.x, sz - rp.seat.z) < 0.85) {
                        return { id, rp, seated: !!rp.seat.s };
                    }
                }
                const inst = rp.instance;
                if (inst && inst.root && inst.root.visible && this.hasClip(inst) && this.seatWeight(inst) > 0.12) {
                    const rx = inst.root.position.x, rz = inst.root.position.z;
                    if (Math.hypot(sx - rx, sz - rz) < 0.95) return { id, rp, seated: true };
                }
            }
            return null;
        },

        isSeatOccupied(plan) {
            return this.seatOccupant(plan) !== null;
        },

        findSeat(c) {
            let best = null;
            // 1. Cek objek 3D impor yang ditandai Sittable (kursi, bangku, stool, dll.)
            const objs = window.importedObjectsList;
            if (Array.isArray(objs) && objs.length) {
                for (let i = 0; i < objs.length; i++) {
                    const item = objs[i];
                    if (!item || !item.isSittable || !item.root || !item.root.visible) continue;
                    const cand = this.planOnObject(c, item);
                    if (!cand) continue;
                    cand.seatKey = this.seatKeyOf(cand);
                    if (this.isSeatOccupied(cand)) continue;
                    if (!best || cand._score < best._score) best = cand;
                }
            }
            // 2. Cek batu TerraPaint terdekat
            const rocks = this.rocksNear(c, 1.8);
            for (const r of rocks) {
                const cand = this.planOnRock(c, r, rocks);
                if (!cand) continue;
                cand.seatKey = this.seatKeyOf(cand);
                if (this.isSeatOccupied(cand)) continue;
                if (!best || cand._score < best._score) best = cand;
            }
            return best;
        },

        // Analisis geometri mesh objek 3D Sittable secara otomatis:
        // menemukan tinggi bantalan duduk, pusat dudukan, keberadaan sandaran, dan arah hadap depan.
        analyzeObjectSeat(item) {
            if (!item || !item.root) return null;
            item.root.updateMatrixWorld(true);
            const p = item.root.position, q = item.root.quaternion, sc = item.root.scale.x || item.scale || 1;
            const offDeg = item.seatYawOffset || 0;
            const key = `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)},${q.x.toFixed(4)},${q.y.toFixed(4)},${q.z.toFixed(4)},${q.w.toFixed(4)},${sc.toFixed(4)},${offDeg}`;
            if (item._seatInfo && item._seatInfo.key === key) return item._seatInfo;

            const invRoot = new THREE.Matrix4().copy(item.root.matrixWorld).invert();
            const relMat = new THREE.Matrix4();
            const a = new THREE.Vector3(), b = new THREE.Vector3(), cv = new THREE.Vector3();
            const ab = new THREE.Vector3(), ac = new THREE.Vector3(), norm = new THREE.Vector3();

            // Kumpulkan semua segitiga dalam koordinat lokal-meter (tetap terbaca walau batcher menyembunyikan mesh asli)
            const tris = [];
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
            const scanMesh = (node) => {
                if (!node) return;
                if (node.isMesh && node.geometry && node.geometry.attributes && node.geometry.attributes.position) {
                    const pos = node.geometry.attributes.position;
                    const idx = node.geometry.index;
                    relMat.multiplyMatrices(invRoot, node.matrixWorld);
                    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
                    const stride = triCount > 24000 ? Math.ceil(triCount / 16000) : 1;
                    for (let t = 0; t < triCount; t += stride) {
                        const i0 = idx ? idx.getX(t * 3) : t * 3;
                        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
                        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
                        a.fromBufferAttribute(pos, i0).applyMatrix4(relMat).multiplyScalar(sc);
                        b.fromBufferAttribute(pos, i1).applyMatrix4(relMat).multiplyScalar(sc);
                        cv.fromBufferAttribute(pos, i2).applyMatrix4(relMat).multiplyScalar(sc);
                        if (a.x < minX) minX = a.x; if (a.x > maxX) maxX = a.x;
                        if (b.x < minX) minX = b.x; if (b.x > maxX) maxX = b.x;
                        if (cv.x < minX) minX = cv.x; if (cv.x > maxX) maxX = cv.x;
                        if (a.y < minY) minY = a.y; if (a.y > maxY) maxY = a.y;
                        if (b.y < minY) minY = b.y; if (b.y > maxY) maxY = b.y;
                        if (cv.y < minY) minY = cv.y; if (cv.y > maxY) maxY = cv.y;
                        if (a.z < minZ) minZ = a.z; if (a.z > maxZ) maxZ = a.z;
                        if (b.z < minZ) minZ = b.z; if (b.z > maxZ) maxZ = b.z;
                        if (cv.z < minZ) minZ = cv.z; if (cv.z > maxZ) maxZ = cv.z;
                        ab.subVectors(b, a);
                        ac.subVectors(cv, a);
                        norm.crossVectors(ab, ac);
                        const dblArea = norm.length();
                        if (dblArea < 1e-6) continue;
                        const absNy = Math.abs(norm.y) / dblArea;
                        tris.push((a.x + b.x + cv.x) / 3, (a.y + b.y + cv.y) / 3, (a.z + b.z + cv.z) / 3, dblArea * 0.5, absNy);
                    }
                }
                const ch = node.children;
                if (ch) for (let i = 0; i < ch.length; i++) scanMesh(ch[i]);
            };
            scanMesh(item.root);

            if (!tris.length || !Number.isFinite(minY)) return null;
            const H = maxY - minY;
            if (H < 0.14) return null;
            const midX = (minX + maxX) * 0.5, halfX = Math.max(0.05, (maxX - minX) * 0.5);
            const midZ = (minZ + maxZ) * 0.5, halfZ = Math.max(0.05, (maxZ - minZ) * 0.5);

            // Histogram ketinggian permukaan datar (bin 3 cm) untuk mendeteksi bantalan duduk (mengabaikan armrest & puncak sandaran)
            const BIN = 0.03;
            const maxH = Math.min(1.18, H + 0.04);
            const nBins = Math.max(4, Math.ceil(maxH / BIN) + 1);
            const bins = new Float32Array(nBins);
            const tallObj = H > 0.65;

            for (let i = 0; i < tris.length; i += 5) {
                const tx = tris[i], ty = tris[i + 1], tz = tris[i + 2], area = tris[i + 3], absNy = tris[i + 4];
                if (absNy < 0.72) continue;
                const h = ty - minY;
                if (h < 0.14 || h > maxH) continue;
                const bi = Math.min(nBins - 1, Math.floor(h / BIN));
                const cxN = Math.abs(tx - midX) / halfX;
                const czN = Math.abs(tz - midZ) / halfZ;
                const centerW = (cxN < 0.72 && czN < 0.72) ? 2.4 : 0.35;
                const heightW = tallObj
                    ? ((h >= 0.22 && h <= H * 0.66) ? 1.8 : (h <= H * 0.78 ? 0.6 : 0.18))
                    : (h >= H * 0.55 ? 1.8 : 0.45);
                bins[bi] += area * centerW * heightW;
            }

            let bestB = -1, bestScore = 0;
            for (let bi = 0; bi < nBins; bi++) {
                const s = bins[bi] + (bi > 0 ? bins[bi - 1] * 0.5 : 0) + (bi + 1 < nBins ? bins[bi + 1] * 0.5 : 0);
                if (s > bestScore) { bestScore = s; bestB = bi; }
            }

            let seatY = bestB >= 0 ? (minY + (bestB + 0.5) * BIN) : (tallObj ? minY + Math.min(0.5, H * 0.48) : maxY);
            let seatCX = midX, seatCZ = midZ;
            const cushionPts = [];

            if (bestB >= 0) {
                let sumW = 0, sx = 0, sy = 0, sz = 0;
                const ySamples = [];
                for (let i = 0; i < tris.length; i += 5) {
                    const tx = tris[i], ty = tris[i + 1], tz = tris[i + 2], area = tris[i + 3], absNy = tris[i + 4];
                    if (absNy < 0.70 || Math.abs(ty - seatY) > 0.065) continue;
                    const cxN = Math.abs(tx - midX) / halfX;
                    const czN = Math.abs(tz - midZ) / halfZ;
                    const w = area * ((cxN < 0.78 && czN < 0.78) ? 2.0 : 0.45);
                    sx += tx * w; sy += ty * w; sz += tz * w; sumW += w;
                    cushionPts.push(tx, tz, area);
                    ySamples.push([ty, w]);
                }
                if (sumW > 1e-6) {
                    seatCX = sx / sumW;
                    seatCZ = sz / sumW;
                    // Pakai persentil ke-80 permukaan bantalan agar kain yang melengkung ke bawah (kursi lipat)
                    // tidak menarik pantat/paha menembus bagian bawah kain & palang depan
                    ySamples.sort((u, v) => u[0] - v[0]);
                    let acc = 0, p80 = sy / sumW;
                    for (let i = 0; i < ySamples.length; i++) {
                        acc += ySamples[i][1];
                        if (acc >= sumW * 0.80) { p80 = ySamples[i][0]; break; }
                    }
                    seatY = Math.max(sy / sumW, p80);
                }
            }

            // Deteksi sandaran (bagian di atas dudukan) -> arah hadap otomatis berlawanan dengan sandaran
            let bx = 0, bz = 0, bSum = 0, maxUpperY = seatY;
            for (let i = 0; i < tris.length; i += 5) {
                const tx = tris[i], ty = tris[i + 1], tz = tris[i + 2], area = tris[i + 3];
                const dh = ty - seatY;
                if (dh < 0.10) continue;
                if (ty > maxUpperY) maxUpperY = ty;
                const w = area * Math.pow(dh, 1.6);
                bx += (tx - seatCX) * w;
                bz += (tz - seatCZ) * w;
                bSum += w;
            }

            let hasBackrest = false;
            let fx = 0, fz = 1;
            if (maxUpperY - seatY >= 0.20 && bSum > 1e-6) {
                const ox = bx / bSum, oz = bz / bSum;
                const mag = Math.hypot(ox, oz);
                if (mag >= 0.045) {
                    hasBackrest = true;
                    fx = -ox / mag;
                    fz = -oz / mag;
                    if (Math.abs(fx) >= 0.90) { fx = fx > 0 ? 1 : -1; fz = 0; }
                    else if (Math.abs(fz) >= 0.90) { fz = fz > 0 ? 1 : -1; fx = 0; }
                }
            }

            if (offDeg) {
                const rad = THREE.MathUtils.degToRad(offDeg);
                const cs = Math.cos(rad), sn = Math.sin(rad);
                const nfx = fx * cs + fz * sn;
                const nfz = -fx * sn + fz * cs;
                fx = nfx; fz = nfz;
                hasBackrest = true;
            }

            // Kedalaman & lebar bantalan mengikuti arah hadap kursi
            const rx = fz, rz = -fx;
            let frontCoord = 0.22, backCoord = -0.22, minSide = -0.22, maxSide = 0.22;
            if (cushionPts.length) {
                let fc = -Infinity, bc = Infinity, sMin = Infinity, sMax = -Infinity;
                for (let i = 0; i < cushionPts.length; i += 3) {
                    const dx = cushionPts[i] - seatCX, dz = cushionPts[i + 1] - seatCZ;
                    const along = dx * fx + dz * fz;
                    const side = dx * rx + dz * rz;
                    if (along > fc) fc = along;
                    if (along < bc) bc = along;
                    if (side < sMin) sMin = side;
                    if (side > sMax) sMax = side;
                }
                if (Number.isFinite(fc)) { frontCoord = fc; backCoord = bc; minSide = sMin; maxSide = sMax; }
            } else {
                const depthH = Math.abs(fx) * halfX + Math.abs(fz) * halfZ;
                const sideH = Math.abs(rx) * halfX + Math.abs(rz) * halfZ;
                frontCoord = depthH * 0.85; backCoord = -depthH * 0.85;
                minSide = -sideH * 0.8; maxSide = sideH * 0.8;
            }

            let backrestWall = backCoord;
            if (hasBackrest) {
                // Hanya periksa zona tengah kursi (abaikan sandaran tangan/armrest di sisi kiri & kanan)
                const midSide = (minSide + maxSide) * 0.5;
                const centerBand = Math.max(0.08, (maxSide - minSide) * 0.32);
                const backMinY = seatY + Math.max(0.20, (maxUpperY - seatY) * 0.45);
                let wallMax = -Infinity;
                for (let i = 0; i < tris.length; i += 5) {
                    const tx = tris[i], ty = tris[i + 1], tz = tris[i + 2];
                    if (ty < backMinY) continue;
                    const dx = tx - seatCX, dz = tz - seatCZ;
                    const side = dx * rx + dz * rz;
                    if (Math.abs(side - midSide) > centerBand) continue;
                    const along = dx * fx + dz * fz;
                    if (along < 0.0 && along > wallMax) wallMax = along;
                }
                if (Number.isFinite(wallMax)) backrestWall = Math.max(backCoord, wallMax);
            }

            const toWorld = (lx, ly, lz) => new THREE.Vector3(lx / sc, ly / sc, lz / sc).applyMatrix4(item.root.matrixWorld);
            const wCenter = toWorld(seatCX, seatY, seatCZ);
            const wFrontPt = toWorld(seatCX + fx, seatY, seatCZ + fz);
            const wFwd = wFrontPt.sub(wCenter); wFwd.y = 0;
            if (wFwd.lengthSq() < 1e-6) wFwd.set(0, 0, 1); else wFwd.normalize();
            const wRight = new THREE.Vector3(wFwd.z, 0, -wFwd.x);
            const worldYaw = Math.atan2(wFwd.x, wFwd.z);

            const info = {
                key, item, scale: sc,
                minY, maxY, H, halfX, halfZ,
                rM: Math.hypot(halfX, halfZ),
                seatLocalY: seatY,
                seatHeight: seatY - minY,
                seatCX, seatCZ,
                hasBackrest,
                localFx: fx, localFz: fz,
                localRx: rx, localRz: rz,
                frontCoord, backCoord, backrestWall,
                minSide, maxSide,
                seatWidth: maxSide - minSide,
                worldCenter: wCenter,
                worldFwd: wFwd,
                worldRight: wRight,
                worldYaw
            };
            item._seatInfo = info;
            return info;
        },

        planOnObject(c, item) {
            const p = c.root.position;
            const rp = item.root.position;
            const maxR = Math.max(item.collisionRadius || 0.5, Math.max(item.baseSize ? item.baseSize.x : 1, item.baseSize ? item.baseSize.z : 1) * (item.scale || 1) * 0.65);
            if (Math.hypot(p.x - rp.x, p.z - rp.z) > maxR + 2.1) return null;

            const hip = this.hipEnd(c);
            const info = this.analyzeObjectSeat(item);
            if (!hip || !info) return null;

            const dist = Math.hypot(p.x - info.worldCenter.x, p.z - info.worldCenter.z);
            const edgeD = Math.max(0, dist - info.rM);
            if (edgeD > 1.75) return null;

            const sc = info.scale || 1;
            const toWorld = (lx, ly, lz) => new THREE.Vector3(lx / sc, ly / sc, lz / sc).applyMatrix4(item.root.matrixWorld);
            const hipBack = Math.max(0.22, -hip.z);

            if (info.hasBackrest) {
                // Kursi / bangku bersandaran: tempatkan pinggul merapat nyaman ke sandaran, paha menopang di bantalan, kaki di depan kursi
                const idealAlong = info.frontCoord - Math.max(0.32, hipBack - 0.04);
                const along = Math.max(info.backrestWall + 0.13, Math.min(info.frontCoord - 0.14, idealAlong));
                let side = (info.minSide + info.maxSide) * 0.5;
                if (info.seatWidth > 0.90) {
                    const projSide = (p.x - info.worldCenter.x) * info.worldRight.x + (p.z - info.worldCenter.z) * info.worldRight.z;
                    side = THREE.MathUtils.clamp(projSide, info.minSide + 0.28, info.maxSide - 0.28);
                }
                const lx = info.seatCX + info.localFx * along + info.localRx * side;
                const lz = info.seatCZ + info.localFz * along + info.localRz * side;
                const S = toWorld(lx, info.seatLocalY, lz);
                const sitYaw = info.worldYaw;
                const off = _v.set(hip.x, 0, hip.z).applyAxisAngle(_Y, sitYaw);
                const rootX = S.x - off.x, rootZ = S.z - off.z;
                const feetG = groundAt(rootX, rootZ);
                const seatH = S.y - feetG;
                if (seatH < 0.16 || seatH > 1.20) return null;
                if (depthAt(rootX, rootZ) > 0.15) return null;

                const standPt = toWorld(
                    info.seatCX + info.localFx * (info.frontCoord + 0.42) + info.localRx * side,
                    info.seatLocalY,
                    info.seatCZ + info.localFz * (info.frontCoord + 0.42) + info.localRz * side
                );
                const standRoot = new THREE.Vector3(standPt.x, groundAt(standPt.x, standPt.z), standPt.z);

                const dStand = Math.hypot(standRoot.x - p.x, standRoot.z - p.z);
                const path = [];
                if (dStand > 0.42) {
                    const relFwd = (p.x - info.worldCenter.x) * info.worldFwd.x + (p.z - info.worldCenter.z) * info.worldFwd.z;
                    if (relFwd < 0.08) {
                        // Pemain di belakang/sisi belakang kursi: jalan memutar halus melewati sisi lengan terdekat
                        const relSide = (p.x - info.worldCenter.x) * info.worldRight.x + (p.z - info.worldCenter.z) * info.worldRight.z;
                        const sgn = relSide >= 0 ? 1 : -1;
                        const halfW = Math.max(0.32, Math.abs(sgn > 0 ? info.maxSide : info.minSide));
                        const wp = toWorld(
                            info.seatCX + info.localFx * (info.frontCoord + 0.42) + info.localRx * (sgn * (halfW + 0.42)),
                            info.seatLocalY,
                            info.seatCZ + info.localFz * (info.frontCoord + 0.42) + info.localRz * (sgn * (halfW + 0.42))
                        );
                        path.push(new THREE.Vector2(wp.x, wp.z));
                    }
                    path.push(new THREE.Vector2(standRoot.x, standRoot.z));
                }
                return {
                    rock: null,
                    isObjectSeat: true,
                    objectItem: item,
                    yaw: sitYaw,
                    dirYaw: sitYaw,
                    S,
                    seatH,
                    root: new THREE.Vector3(rootX, S.y - (hip.y - CHAIR_BUTT_DROP), rootZ),
                    standRoot,
                    feetG,
                    path,
                    turnInPlace: true,
                    mode: 'chair',
                    // Sedikit diutamakan dibanding batu liar pada jarak setara karena kursi memang dipasang sengaja
                    _score: edgeD * 0.85 + dStand * 0.55 - 0.15
                };
            }

            // Objek datar tanpa sandaran (stool, peti, batang kayu): hadap bebas seperti batu
            const userYaw = wrap(c.root.rotation.y || 0);
            const outYaw = Math.atan2(p.x - info.worldCenter.x, p.z - info.worldCenter.z);
            const candidates = [
                { y: userYaw, tier: 0, turn: false },
                { y: wrap(userYaw + Math.PI), tier: 1, turn: true },
                { y: outYaw, tier: 2, turn: true }
            ];
            let best = null;
            for (const cand of candidates) {
                const sfx = Math.sin(cand.y), sfz = Math.cos(cand.y);
                const halfDepth = Math.max(0.18, Math.min(info.halfX, info.halfZ));
                const S = new THREE.Vector3(
                    info.worldCenter.x + sfx * Math.max(0, halfDepth - 0.14),
                    info.worldCenter.y,
                    info.worldCenter.z + sfz * Math.max(0, halfDepth - 0.14)
                );
                const off = _v.set(hip.x, 0, hip.z).applyAxisAngle(_Y, cand.y);
                const rootX = S.x - off.x, rootZ = S.z - off.z;
                const feetG = groundAt(rootX, rootZ);
                const seatH = S.y - feetG;
                if (seatH < 0.16 || seatH > 1.20) continue;
                if (depthAt(rootX, rootZ) > 0.15) continue;
                const dRoot = Math.hypot(rootX - p.x, rootZ - p.z);
                if (dRoot > 0.95) continue;
                const turnErr = Math.abs(wrap(cand.y - userYaw));
                const score = dRoot * 1.4 + edgeD * 0.85 + (cand.tier === 0 ? 0 : cand.tier === 1 ? 0.22 : 0.35 + turnErr * 0.1) - 0.12;
                if (!best || score < best._score) {
                    const srX = rootX + sfx * 0.28, srZ = rootZ + sfz * 0.28;
                    best = {
                        rock: null,
                        isObjectSeat: true,
                        objectItem: item,
                        yaw: cand.y,
                        dirYaw: cand.y,
                        S,
                        seatH,
                        root: new THREE.Vector3(rootX, S.y - (hip.y - CHAIR_BUTT_DROP), rootZ),
                        standRoot: new THREE.Vector3(srX, groundAt(srX, srZ), srZ),
                        feetG,
                        path: dRoot > 0.55 ? [new THREE.Vector2(srX, srZ)] : [],
                        turnInPlace: cand.turn && turnErr > 0.25,
                        mode: 'stool',
                        _score: score
                    };
                }
            }
            return best;
        },

        hipEnd(c) {
            if (c._seatHip) return c._seatHip;
            const action = c.actions[CLIP], clip = action.getClip();
            const tr = clip.tracks.find(t => /Hips\.position$/.test(t.name));
            let hips = null;
            c.root.traverse(o => { if (!hips && o.isBone && /Hips$/.test(o.name)) hips = o; });
            if (!tr || !hips || !hips.parent) return null;
            const val = tr.createInterpolant().evaluate(clip.duration);
            c.root.updateMatrixWorld(true);
            const inv = new THREE.Matrix4().copy(c.root.matrixWorld).invert();
            const p = new THREE.Vector3(val[0], val[1], val[2]).applyMatrix4(hips.parent.matrixWorld).applyMatrix4(inv);
            const s = c.root.scale.x || 1;
            // Buang pergeseran sementara PandoraFootGrounding._footLift agar tinggi pinggul duduk murni di posisi dasar (S.base)
            const liftY = c._footLift || 0;
            const res = new THREE.Vector3(p.x * s, p.y * s - liftY, p.z * s);
            if (c._feetGrounded) c._seatHip = res;
            return res;
        },

        // Evaluasi titik duduk persis di posisi (rx, rz) dengan hadapan bebas milik user (yaw)
        seatAtUserPose(c, r, rx, rz, yaw, allRocks) {
            const TP = window.TerraPaint;
            const hip = this.hipEnd(c);
            if (!hip || !TP || !TP.rockSurfaceY) return null;
            const off = _v.set(hip.x, 0, hip.z).applyAxisAngle(_Y, yaw);
            const sx0 = rx + off.x, sz0 = rz + off.z;
            const lx = Math.cos(yaw), lz = -Math.sin(yaw), fx = Math.sin(yaw), fz = Math.cos(yaw);
            const y0 = TP.rockSurfaceY(r, sx0, sz0);
            const yL = TP.rockSurfaceY(r, sx0 + lx * 0.085, sz0 + lz * 0.085);
            const yR = TP.rockSurfaceY(r, sx0 - lx * 0.085, sz0 - lz * 0.085);
            const yF = TP.rockSurfaceY(r, sx0 + fx * 0.07, sz0 + fz * 0.07);
            const core = [y0, yL, yR].filter(v => v === v);
            if (!core.length) return null;
            let sy = (y0 === y0) ? y0 : (core.reduce((a, b) => a + b, 0) / core.length);
            const maxCore = Math.max(...core);
            // Hanya naik sedikit (maks 1.8cm) bila sisi kiri/kanan sedikit lebih tinggi agar tidak tembus
            sy = Math.min(maxCore, sy + 0.018);
            // Bila permukaan tepat di depan/bawah paha menurun (batu miring), turunkan sedikit agar paha & pantat tetap menempel rapat
            if (yF === yF && yF < sy - 0.02) {
                sy = sy - Math.min(0.035, (sy - yF) * 0.45);
            }
            // Bila ada batu tetangga yang tumpang-tindih di titik pantat, pakai permukaan tertinggi agar tidak tembus
            if (allRocks && allRocks.length > 1) {
                for (let i = 0; i < allRocks.length; i++) {
                    const o = allRocks[i];
                    if (o === r || Math.hypot(sx0 - o.x, sz0 - o.z) > o.rM + 0.25) continue;
                    const oy = TP.rockSurfaceY(o, sx0, sz0);
                    if (oy === oy && oy > sy) sy = oy;
                }
            }
            // Permukaan duduk harus kering (di atas air)
            const wl = TP.waterLevelAt ? TP.waterLevelAt(sx0, sz0) : NaN;
            if (wl === wl && sy <= wl + 0.08) return null;
            const feetG = groundAt(rx, rz);
            const seatH = sy - feetG;
            if (seatH < 0.20 || seatH > 1.15) return null;
            if (depthAt(rx, rz) > 0.12) return null;               // kaki tidak boleh di air dalam
            // Penalti lunak bila posisi kaki/betis terlalu menabrak badan batu atau batu tetangga di depan
            let obstPen = 0;
            const kx = rx + fx * 0.18, kz = rz + fz * 0.18;
            const list = allRocks && allRocks.length ? allRocks : [r];
            for (let i = 0; i < list.length; i++) {
                const o = list[i];
                if (Math.hypot(kx - o.x, kz - o.z) > o.rM + 0.2) continue;
                const ky = TP.rockSurfaceY(o, kx, kz);
                if (ky === ky && ky > feetG + 0.28) obstPen = Math.max(obstPen, (ky - (feetG + 0.28)) * 1.4);
            }
            return {
                rock: r,
                yaw,
                dirYaw: yaw,
                S: new THREE.Vector3(sx0, sy, sz0),
                seatH,
                root: new THREE.Vector3(rx, sy - (hip.y - BUTT_DROP), rz),
                feetG,
                mode: 'free',
                _obstPen: obstPen
            };
        },

        // Hadapan duduk bebas mengikuti user (tanpa jalan memutar / tanpa putar otomatis ke air):
        // - Bila batu di belakang: langsung duduk menghadap arah user saat ini.
        // - Bila batu di depan: otomatis berbalik 180° di tempat agar membelakangi batu lalu duduk.
        // - Bila berdiri menyamping / diagonal di sebelah batu: berputar di tempat membelakangi batu lalu duduk.
        planOnRock(c, r, allRocks) {
            const p = c.root.position;
            const yaw = wrap(c.root.rotation.y || 0);
            const backYaw = wrap(yaw + Math.PI);
            const outYaw = Math.atan2(p.x - r.x, p.z - r.z);
            const edgeD = Math.max(0, r.d - r.rM);
            const steps = [0, 0.12, -0.12, 0.24, -0.24, 0.36, 0.48, 0.60];
            let best = null;
            const tryYaw = (testYaw, tier, turnInPlace) => {
                const sfx = Math.sin(testYaw), sfz = Math.cos(testYaw);
                const turnErr = Math.abs(wrap(testYaw - yaw));
                for (let i = 0; i < steps.length; i++) {
                    const st = steps[i];
                    const plan = this.seatAtUserPose(c, r, p.x - sfx * st, p.z - sfz * st, testYaw, allRocks);
                    if (!plan) continue;
                    const moveD = Math.abs(st);
                    const tierPen = tier === 0 ? 0 : tier === 1 ? 0.22 : (0.35 + turnErr * 0.12);
                    const score = moveD * 2.2 + edgeD * 0.9 + tierPen + (plan._obstPen || 0);
                    if (!best || score < best._score) {
                        plan.turnInPlace = turnInPlace && turnErr > 0.25;
                        plan._score = score;
                        best = plan;
                    }
                    // Jika sudah ketemu titik pas tepat di posisi berdiri tanpa halangan, tidak perlu geser lebih jauh
                    if (moveD <= 0.12 && !(plan._obstPen > 0.05)) break;
                }
            };
            // 1. Batu di belakang karakter -> duduk langsung tanpa memutar badan
            tryYaw(yaw, 0, false);
            // 2. Batu di depan karakter -> berbalik 180° di tempat (membelakangi batu)
            tryYaw(backYaw, 1, true);
            // 3. Berdiri menyamping / diagonal di sisi batu -> berputar di tempat menghadap keluar dari batu
            tryYaw(outYaw, 2, true);
            if (!best) {
                tryYaw(wrap(outYaw + 0.35), 2, true);
                tryYaw(wrap(outYaw - 0.35), 2, true);
            }
            return best;
        },

        begin(c, plan) {
            if (window.PandoraPadMoves && PandoraPadMoves.active) PandoraPadMoves.stop(c, true);
            this.active = true;
            this.char = c;
            plan.seatKey = plan.seatKey || this.seatKeyOf(plan);
            this.plan = plan;
            this.path = Array.isArray(plan.path) ? plan.path.map(v => v.clone()) : [];
            this.pos = c.root.position.clone();
            this.yaw = c.root.rotation.y;
            this.spd = 0;
            this.t = 0;
            c.idleTimer = 0; c.activeIdleKey = null; c.idleCycleTimer = 0;
            // Kursi bersandaran yang posisinya sedikit jauh -> jalan singkat ke depan kursi dulu, lalu berbalik & duduk
            if (this.path.length > 0) {
                this.phase = 'walk';
            } else if (plan.turnInPlace && Math.abs(wrap(plan.yaw - this.yaw)) > 0.35) {
                this.phase = 'turn';
            } else {
                this.startClip(c);
            }
            this.updatePrompt(true);
            if (window.PandoraRemotePlayers && PandoraRemotePlayers.sendLocalState) PandoraRemotePlayers.sendLocalState();
        },

        startClip(c) {
            const a = c.actions[CLIP];
            a.reset();
            if (typeof a.stopFading === 'function') a.stopFading();
            a.setLoop(THREE.LoopOnce, 1);
            a.clampWhenFinished = true;
            a.time = T_IN;
            a.timeScale = SIT_RATE;
            a.enabled = true;
            a.paused = false;
            a.play();
            c.castAction = a;
            c.castTarget = 1;
            c.castWeight = Math.max(c.castWeight || 0, 0.05);
            this.phase = 'sit';
            this.standY = this.pos.y;
        },

        standUp(c) {
            if (!this.active || this.phase === 'stand') return;
            const a = c.actions[CLIP];
            if (this.phase !== 'sit' && this.phase !== 'seated') { this.release(c, false); return; }
            a.enabled = true;
            a.paused = false;
            a.timeScale = -STAND_RATE;
            this.phase = 'stand';
            // kembali ke arah duduk sebelum berdiri (badan mungkin berputar saat membidik)
            this.standYaw = this.yaw;
            if (window.PandoraRemotePlayers && PandoraRemotePlayers.sendLocalState) PandoraRemotePlayers.sendLocalState();
        },

        // hard = lepas seketika (mati, terkena pukulan, ganti mode)
        release(c, hard) {
            const a = c && c.actions ? c.actions[CLIP] : null;
            if (a && c.castAction === a) {
                c.castTarget = 0;
                if (hard) { c.castWeight = 0; a.stop(); c.castAction = null; }
            }
            this.active = false;
            this.phase = null;
            this.plan = null;
            this.char = null;
            this.updatePrompt(false);
            if (window.PandoraRemotePlayers && PandoraRemotePlayers.sendLocalState) PandoraRemotePlayers.sendLocalState();
        },

        reset(c) {
            if (this.active) this.release(c || this.char, true);
        },

        seatProgress(a) {
            return sm((a.time - T_DROP0) / (T_DROP1 - T_DROP0));
        },

        // Posisi root untuk arah badan yaw saat duduk: pantat (S) menjadi poros
        pivotRoot(yaw, out) {
            const hip = this.hipEnd(this.char), S = this.plan.S;
            const off = _v2.set(hip.x, 0, hip.z).applyAxisAngle(_Y, yaw);
            return out.set(S.x - off.x, this.plan.root.y, S.z - off.z);
        },

        // Sistem lain (memancing, makan) ingin memutar badan: saat duduk badan berputar di atas pantat, terbatas
        applyYaw(root, yaw) {
            if (!this.isSeated() || !this.char || root !== this.char.root) return false;
            if (this.phase !== 'seated') return true;
            const d = Math.max(-MAX_YAW_TWIST, Math.min(MAX_YAW_TWIST, wrap(yaw - this.plan.yaw)));
            this.yaw = wrap(this.plan.yaw + d);
            root.rotation.y = this.yaw;
            this.pivotRoot(this.yaw, root.position);
            this.pos.copy(root.position);
            return true;
        },

        // ---------- Dipanggil fisika pemain setiap frame (sebelum animasi lokomotif) ----------
        // move = besar input gerak (sebelum dikunci), jump = spasi ditekan. Mengembalikan {pos, yaw, speed} atau null.
        physics(dt, c, move, jump) {
            if (!this.active) return null;
            if (c !== this.char || !this.hasClip(c) || c.isDead || c.isTakingHit ||
                (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) || (typeof isPlayMode !== 'undefined' && !isPlayMode)) {
                this.release(this.char || c, true);
                return null;
            }
            const wants = (move > 0.2 || jump) && !window.PandoraFishingBusy;
            // Resolusi konflik multiplayer: bila 2 pemain klik tempat duduk yang sama bersamaan, hanya 1 yang boleh duduk
            if (this.plan && this.phase !== 'stand') {
                const occ = this.seatOccupant(this.plan);
                if (occ) {
                    const mySeated = (this.phase === 'sit' || this.phase === 'seated');
                    const myId = String((window.PandoraNet && PandoraNet.myId) || '');
                    const otherId = String(occ.id || '');
                    const yieldSeat = (!mySeated && occ.seated) || (mySeated === occ.seated && myId > otherId);
                    if (yieldSeat) {
                        if (mySeated) this.standUp(c);
                        else { this.release(c, false); return null; }
                    }
                }
            }
            const a = c.actions[CLIP];
            this.t += dt;
            let speed = 0;

            if (this.phase === 'walk' || this.phase === 'turn') {
                if (wants || this.t > 8) { this.release(c, false); return null; }
            }

            if (this.phase === 'walk') {
                const wp = this.path[0], last = this.path.length === 1;
                const dx = wp.x - this.pos.x, dz = wp.y - this.pos.z, dist = Math.hypot(dx, dz);
                let remain = dist;
                for (let i = 1; i < this.path.length; i++) remain += this.path[i].distanceTo(this.path[i - 1]);
                const want = Math.atan2(dx, dz), err = wrap(want - this.yaw);
                this.yaw = wrap(this.yaw + err * Math.min(1, dt * 9));
                const target = Math.abs(err) > 1.2 ? 0.15 : Math.min(WALK, 0.25 + remain * 1.8);
                this.spd += (target - this.spd) * Math.min(1, dt * 6);
                const step = Math.min(this.spd * dt, dist);
                this.pos.x += Math.sin(this.yaw) * step * Math.max(0, Math.cos(err)) + (dx / (dist || 1)) * step * (1 - Math.max(0, Math.cos(err))) * 0.5;
                this.pos.z += Math.cos(this.yaw) * step * Math.max(0, Math.cos(err)) + (dz / (dist || 1)) * step * (1 - Math.max(0, Math.cos(err))) * 0.5;
                this.pos.y = groundAt(this.pos.x, this.pos.z);
                speed = this.spd;
                if (!last && dist < 0.2) this.path.shift();
                else if (last && dist < 0.06) { this.phase = 'turn'; this.spd = 0; }
            } else if (this.phase === 'turn') {
                const g = this.plan.standRoot || this.plan.root;
                this.pos.x += (g.x - this.pos.x) * Math.min(1, dt * 10);
                this.pos.z += (g.z - this.pos.z) * Math.min(1, dt * 10);
                this.pos.y = groundAt(this.pos.x, this.pos.z);
                const err = wrap(this.plan.yaw - this.yaw);
                this.yaw = wrap(this.yaw + err * Math.min(1, dt * 7));
                speed = Math.min(0.35, Math.abs(err) * 0.25);      // langkah kecil saat berbalik
                if (Math.abs(err) < 0.55) this.startClip(c);
            }

            if (this.phase === 'sit' || this.phase === 'seated' || this.phase === 'stand') {
                if (this.phase === 'sit') {
                    const err = wrap(this.plan.yaw - this.yaw);
                    this.yaw = wrap(this.yaw + err * Math.min(1, dt * 9));
                    if (wants && a.time > T_DROP0 + 0.1) this.standUp(c);
                    else if (wants) { this.release(c, false); return null; }
                    else if (a.time >= T_DROP1 + 0.15) this.phase = 'seated';
                } else if (this.phase === 'seated') {
                    if (wants) this.standUp(c);
                } else if (this.phase === 'stand') {
                    // pinggul yang sudah tenang setelah duduk (akhir klip) dipercepat, lalu bangkit normal
                    a.timeScale = a.time > T_DROP1 + 0.05 ? -STAND_RATE * 2.2 : -STAND_RATE;
                    const err = wrap(this.plan.yaw - this.yaw);
                    this.yaw = wrap(this.yaw + err * Math.min(1, dt * 6));
                }
                const k = this.seatProgress(a);
                const base = this.phase === 'seated' ? this.pivotRoot(this.yaw, _v3) : _v3.copy(this.plan.root);
                if (this.phase !== 'seated') {
                    // root berpindah mulus antara standRoot (di depan kursi) dan titik duduk mengikuti turun/naiknya pinggul
                    const standT = this.plan.standRoot || this.plan.root;
                    const wantX = standT.x + (this.plan.root.x - standT.x) * k;
                    const wantZ = standT.z + (this.plan.root.z - standT.z) * k;
                    const gy = groundAt(wantX, wantZ);
                    base.y = gy + (this.plan.root.y - gy) * k;
                    const tx = this.pos.x, tz = this.pos.z;
                    base.x = tx + (wantX - tx) * Math.min(1, dt * 12);
                    base.z = tz + (wantZ - tz) * Math.min(1, dt * 12);
                }
                this.pos.copy(base);
                if (this.phase === 'stand' && a.time <= T_OUT) {
                    if (this.plan.standRoot) {
                        this.pos.x = this.plan.standRoot.x;
                        this.pos.z = this.plan.standRoot.z;
                    }
                    this.pos.y = groundAt(this.pos.x, this.pos.z);
                    const out = { pos: this.pos.clone(), yaw: this.yaw, speed: 0 };
                    this.release(c, false);
                    return out;
                }
            }
            return { pos: this.pos, yaw: this.yaw, speed };
        },

        // ---------- Setelah pose final (mixer, joran, makan): IK kaki menapak tanah ----------
        // ---------- Urutan per frame (pemain lokal) ----------
        // 1. preAnim (fisika, sebelum mixer): kembalikan tulang yang kita tulis frame lalu bila mixer tidak menimpanya
        // 2. afterAnim (tepat setelah fisika/mixer, sebelum rig joran & makan): IK kaki -> lutut sudah di posisi akhir
        // 3. postUpdate (setelah rig joran & makan): tangan yang bebas bertumpu di lutut
        preAnim(c) {
            if (c && c._seatIK) this.restoreBones(c);
        },

        afterAnim(c) {
            if (!c || !this.hasClip(c) || !c.root) return;
            this.captureHands(c);
            this.legIK(c);
        },

        postUpdate(dt) {
            this.promptT -= dt;
            if (this.promptT <= 0) { this.promptT = 0.25; this.refreshPrompt(); }
            else if (this.promptEl && this.promptEl.classList.contains('visible')) this.updatePromptStack();
            const c = this.character();
            if (c && this.hasClip(c)) this.handIK(c);
            // pemain lain: preAnim & afterAnim (IK kaki) sudah berjalan persis sebelum/sesudah mixer di RemotePlayer;
            // di sini tinggal selesaikan IK tangan di lutut setelah rig joran & makan pemain lain selesai
            const RP = window.PandoraRemotePlayers;
            if (RP && RP.active && RP.players && RP.players.size) {
                RP.players.forEach(p => {
                    const inst = p && p.instance;
                    if (!inst || !inst.root || !inst.root.visible || !this.hasClip(inst)) return;
                    this.handIK(inst);
                });
            }
        },

        // Mixer three.js hanya menulis tulang bila nilainya berubah dari frame lalu. Saat pose duduk diam,
        // frame tanpa tulisan mixer masih memegang hasil IK frame lalu -> IK menumpuk di atas dirinya sendiri
        // dan berganti-ganti dengan frame yang ditulis mixer = bergetar. Tulang yang tidak ditimpa dikembalikan.
        restoreBones(c) {
            const st = c._seatIK;
            if (!st) return;
            for (const [bn, rec] of st) {
                if (rec.w && bn.quaternion.equals(rec.w)) bn.quaternion.copy(rec.base);
                rec.w = null;
            }
        },
        markBase(c, bones) {
            const st = c._seatIK || (c._seatIK = new Map());
            for (const bn of bones) {
                const rec = st.get(bn);
                if (rec) { rec.base.copy(bn.quaternion); rec.w = null; }
                else st.set(bn, { base: bn.quaternion.clone(), w: null, wq: new THREE.Quaternion() });
            }
        },
        markWritten(c, bones) {
            const st = c._seatIK;
            for (const bn of bones) {
                const rec = st.get(bn);
                if (rec && !bn.quaternion.equals(rec.base)) rec.w = rec.wq.copy(bn.quaternion);
            }
        },

        seatWeight(c) {
            const a = c.actions[CLIP];
            return a && a.enabled ? (a.getEffectiveWeight ? a.getEffectiveWeight() : 0) * this.seatProgress(a) : 0;
        },

        legBones(c) {
            if (c._seatLegs !== undefined) return c._seatLegs;
            const find = (re) => { let b = null; c.root.traverse(o => { if (!b && o.isBone && re.test(o.name)) b = o; }); return b; };
            const L = [find(/LeftUpLeg$/), find(/LeftLeg$/), find(/LeftFoot$/), find(/LeftToe_End$/) || find(/LeftToeBase$/)];
            const R = [find(/RightUpLeg$/), find(/RightLeg$/), find(/RightFoot$/), find(/RightToe_End$/) || find(/RightToeBase$/)];
            c._seatLegs = (L.slice(0, 3).every(Boolean) && R.slice(0, 3).every(Boolean)) ? [L, R] : null;
            return c._seatLegs;
        },

        legIK(c) {
            const legs = this.legBones(c);
            if (!legs) return;
            const list = legs.flatMap(l => l.slice(0, 3));
            this.markBase(c, list);
            const w = this.seatWeight(c);
            if (w < 0.02) return;
            c.root.updateMatrixWorld(true);
            for (const [up, knee, foot, toe] of legs) this.solveLeg(up, knee, foot, toe, w);
            this.markWritten(c, list);
        },

        // ---------- Tangan bertumpu di lutut ----------
        armBones(c) {
            if (c._seatArms !== undefined) return c._seatArms;
            const find = (re) => { let b = null; c.root.traverse(o => { if (!b && o.isBone && re.test(o.name)) b = o; }); return b; };
            const L = [find(/LeftArm$/), find(/LeftForeArm$/), find(/LeftHand$/)];
            const R = [find(/RightArm$/), find(/RightForeArm$/), find(/RightHand$/)];
            c._seatArms = (L.every(Boolean) && R.every(Boolean)) ? [L, R] : null;
            return c._seatArms;
        },

        // Posisi & orientasi tangan relatif paha diambil dari pose klip (sebelum IK kaki / rig): tangan ikut paha
        captureHands(c) {
            const legs = this.legBones(c), arms = this.armBones(c);
            if (!legs || !arms) return;
            c.root.updateMatrixWorld(true);
            const rel = c._seatHandRel || (c._seatHandRel = [new THREE.Matrix4(), new THREE.Matrix4()]);
            for (let i = 0; i < 2; i++) rel[i].copy(legs[i][0].matrixWorld).invert().multiply(arms[i][2].matrixWorld);
        },

        // Bobot tangan bebas: tangan yang dipakai joran / makan tidak disentuh
        handFree(c, isRight) {
            const local = c === this.character();
            if (!local) {
                // pemain lain: lengan dari jaringan saat memegang joran; tangan kanan saat makan
                if (c._remoteFishing) return 0;
                const C = window.PandoraFishCook;
                if (isRight && C && C.remoteEats) for (const e of C.remoteEats.values()) if (e.inst === c) return 0;
                return 1;
            }
            let busy = 0;
            const F = window.PandoraFishing;
            if (F && (F.equipped || F.equipT > 0.01)) {
                const W = (F.weight || 0) * THREE.MathUtils.smoothstep(F.equipT || 0, 0, 1);
                busy = isRight ? W : W * (F.leftW || 0);
            }
            const E = window.PandoraFishCook && PandoraFishCook.eat;
            if (isRight && E && E.inst === c) busy = 1;
            return 1 - Math.min(1, busy);
        },

        handIK(c) {
            const legs = this.legBones(c), arms = this.armBones(c), rel = c._seatHandRel;
            if (!legs || !arms || !rel) return;
            const list = arms.flat();
            this.markBase(c, list);
            const sw = this.seatWeight(c);
            if (sw < 0.02) return;
            c.root.updateMatrixWorld(true);
            const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
            for (let i = 0; i < 2; i++) {
                const w = sw * this.handFree(c, i === 1);
                if (w < 0.02) continue;
                const [up, knee] = legs[i], [ua, fa, hand] = arms[i];
                M.copy(up.matrixWorld).multiply(rel[i]).decompose(P, Q, S);
                // dorong telapak ke atas paha: arah "atas" yang tegak lurus sumbu paha
                const H = _v.setFromMatrixPosition(up.matrixWorld), K = _v2.setFromMatrixPosition(knee.matrixWorld);
                const ax = K.sub(H).normalize();
                const n = _v3.set(0, 1, 0).addScaledVector(ax, -ax.y);
                if (n.lengthSq() > 1e-6) P.addScaledVector(n.normalize(), HAND_LIFT);
                const cur = new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld);
                const curQ = hand.getWorldQuaternion(new THREE.Quaternion());
                P.lerp(cur, 1 - w);
                Q.copy(curQ.clone().slerp(Q, w));
                this.solveChain(ua, fa, hand, P, Q);
            }
            this.markWritten(c, list);
        },

        // IK dua tulang: ujung (end) ke T, sendi tengah ditekuk ke arah tekukan semula; orientasi ujung = endQ
        solveChain(up, mid, end, T, endQ) {
            const H = new THREE.Vector3().setFromMatrixPosition(up.matrixWorld);
            const K = new THREE.Vector3().setFromMatrixPosition(mid.matrixWorld);
            const E = new THREE.Vector3().setFromMatrixPosition(end.matrixWorld);
            const a = H.distanceTo(K), b = K.distanceTo(E);
            const dirV = T.clone().sub(H);
            let d = dirV.length();
            if (d < 1e-4 || a < 1e-4 || b < 1e-4) return;
            dirV.divideScalar(d);
            d = Math.max(Math.abs(a - b) + 1e-3, Math.min(a + b - 1e-3, d));
            const along = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - along * along));
            const pole = K.clone().sub(H); pole.addScaledVector(dirV, -pole.dot(dirV));
            if (pole.lengthSq() < 1e-8) return;
            pole.normalize();
            const K2 = H.clone().addScaledVector(dirV, along).addScaledVector(pole, h);
            this.rotateBone(up, K.clone().sub(H), K2.clone().sub(H));
            up.updateMatrixWorld(true);
            const Kn = new THREE.Vector3().setFromMatrixPosition(mid.matrixWorld);
            const En = new THREE.Vector3().setFromMatrixPosition(end.matrixWorld);
            const Tn = H.clone().addScaledVector(dirV, d);
            this.rotateBone(mid, En.sub(Kn), Tn.sub(Kn));
            mid.updateMatrixWorld(true);
            if (endQ) {
                end.parent.getWorldQuaternion(_q3).invert();
                end.quaternion.copy(_q3.multiply(endQ));
                end.updateMatrixWorld(true);
            }
        },

        // Titik genggam joran saat duduk: di atas paha kanan dekat lutut (lengan bawah bertumpu di paha).
        // Mengembalikan bobot (0..1) dan mengisi out bila dipakai sistem memancing.
        seatGrip(c, fwd, right, out, pole) {
            if (!this.active || !c || c !== this.char) return 0;
            const k = this.seatWeight(c);
            if (k < 0.02) return 0;
            const legs = this.legBones(c);
            if (!legs) return 0;
            const H = _v.setFromMatrixPosition(legs[1][0].matrixWorld), K = _v2.setFromMatrixPosition(legs[1][1].matrixWorld);
            out.copy(H).lerp(K, 0.78);
            out.y = Math.max(H.y, K.y) + 0.15;
            out.addScaledVector(fwd, 0.05).addScaledVector(right, 0.03);
            if (pole) pole.copy(out).addScaledVector(right, 0.45).addScaledVector(fwd, -0.25).y -= 0.12;
            return k;
        },

        solveLeg(up, knee, foot, toe, w) {
            const H = new THREE.Vector3().setFromMatrixPosition(up.matrixWorld);
            const K = new THREE.Vector3().setFromMatrixPosition(knee.matrixWorld);
            const F = new THREE.Vector3().setFromMatrixPosition(foot.matrixWorld);
            const footQ = foot.getWorldQuaternion(new THREE.Quaternion());
            // pergelangan di atas tanah, dan ujung sepatu juga tidak menembus tanah miring (telapak tetap sejajar semula)
            let g = groundAt(F.x, F.z) + FOOT_H;
            if (toe) {
                const Tp = _v.setFromMatrixPosition(toe.matrixWorld);
                g = Math.max(g, groundAt(Tp.x, Tp.z) + SOLE_GAP + (F.y - Tp.y));
            }
            const T = F.clone(); T.y += (g - F.y) * w;
            if (Math.abs(T.y - F.y) < 0.004) return;
            const a = H.distanceTo(K), b = K.distanceTo(F);
            const dirV = T.clone().sub(H);
            let d = dirV.length();
            if (d < 1e-4) return;
            dirV.divideScalar(d);
            d = Math.max(Math.abs(a - b) + 1e-3, Math.min(a + b - 1e-3, d));
            const along = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - along * along));
            const pole = K.clone().sub(H); pole.addScaledVector(dirV, -pole.dot(dirV));
            if (pole.lengthSq() < 1e-8) return;
            pole.normalize();
            const K2 = H.clone().addScaledVector(dirV, along).addScaledVector(pole, h);
            this.rotateBone(up, K.clone().sub(H), K2.clone().sub(H));
            up.updateMatrixWorld(true);
            const Kn = new THREE.Vector3().setFromMatrixPosition(knee.matrixWorld);
            const Fn = new THREE.Vector3().setFromMatrixPosition(foot.matrixWorld);
            const Tn = H.clone().addScaledVector(dirV, d);
            this.rotateBone(knee, Fn.sub(Kn), Tn.sub(Kn));
            knee.updateMatrixWorld(true);
            // telapak tetap pada orientasi dunia semula (tidak ikut miring)
            foot.parent.getWorldQuaternion(_q3).invert();
            foot.quaternion.copy(_q3.multiply(footQ));
            foot.updateMatrixWorld(true);
        },

        rotateBone(bone, from, to) {
            if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
            _q.setFromUnitVectors(from.normalize(), to.normalize());
            bone.getWorldQuaternion(_q2);
            _q2.premultiply(_q);
            bone.parent.getWorldQuaternion(_q3).invert();
            bone.quaternion.copy(_q3.multiply(_q2));
        },

        // ---------- Petunjuk tombol ----------
        refreshPrompt() {
            const c = this.character();
            if (this.active) { this.updatePrompt(true); return; }
            let plan = null;
            if (this.hasClip(c) && this.canBegin(c)) plan = this.findSeat(c);
            this.nearRock = plan !== null;
            this.nearLabel = plan ? (plan.isObjectSeat ? 'Duduk' : 'Duduk di batu') : 'Duduk di batu';
            this.updatePrompt(this.nearRock);
        },

        updatePromptStack() {
            if (!this.promptEl) return;
            const P = window.PandoraPebbleThrow;
            const pebbleOn = !!(P && (P.nearPebble || P.hasPebble || P.state === 'aim'));
            const fishHint = document.querySelector('#fishing-hud .fh-hint.visible');
            const fishGauge = document.querySelector('#fishing-hud .ff-gauge.visible');
            const fishOn = !!(fishHint && !fishGauge && !document.body.classList.contains('gear-wheel-open'));
            const dropOn = !!document.querySelector('#fish-drop-prompt.visible');
            this.promptEl.classList.toggle('stack', pebbleOn || fishOn || dropOn);
        },

        updatePrompt(show) {
            const body = document.body;
            const hide = !show || body.classList.contains('fish-pickup-ready') || body.classList.contains('fish-eat-ready') ||
                body.classList.contains('gear-wheel-open') ||
                (this.active && (this.phase === 'walk' || this.phase === 'turn' || window.PandoraFishingBusy));
            body.classList.toggle('rock-seat-ready', !hide);
            if (hide) {
                if (this.promptEl) this.promptEl.classList.remove('visible');
                return;
            }
            if (!this.promptEl) {
                const el = document.createElement('div');
                el.id = 'seat-prompt';
                document.body.appendChild(el);
                this.promptEl = el;
            }
            const tri = '<svg class="fh-tri" viewBox="0 0 12 11" width="12" height="11" aria-hidden="true"><path d="M6 1.3 11 9.9H1Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
            // segitiga hanya saat tombol aksi mobile tampil (body.touch-ui); di PC keycap mouse klik kanan
            const mouse = '<kbd class="pk pk-mouse" title="Klik kanan"><svg viewBox="0 0 10 14" width="9" height="12" aria-hidden="true"><rect x="0.8" y="0.8" width="8.4" height="12.4" rx="4.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5 0.8v5.2h4.2V5A4.2 4.2 0 0 0 5 0.8Z" fill="currentColor"/></svg>Klik kanan</kbd>';
            const key = `<span class="fh-key">${tri}${mouse}</span>`;
            const txt = this.active ? 'Berdiri (atau bergerak)' : (this.nearLabel || 'Duduk di batu');
            const html = `${key}<span>${txt}</span>`;
            if (this.promptEl.innerHTML !== html) this.promptEl.innerHTML = html;
            this.updatePromptStack();
            this.promptEl.classList.add('visible');
        }
    };

    window.PandoraRockSeat = PandoraRockSeat;
})();
