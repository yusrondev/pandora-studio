/**
 * Pandora - Jubah Kain (Cloth Cape) Realtime
 * Attachment bertipe 'cape': kerah, bahu & punggung atas dibentuk dari permukaan kulit asli dan
 * mengikuti tulang kulit di bawahnya (logika yang sama dengan syal leher: presisi, tanpa celah).
 * Sisa kainnya kain Verlet yang tergantung dari bagian itu, tertiup angin cuaca (slider-wind-speed
 * + badai), terseret gerak karakter, dan bertabrakan dengan kapsul tubuh (pinggul, kaki).
 *
 * Tekstur, normal map & bentuk sobekan dibuat oleh js/character/cloth-fabric.js.
 * Piksel transparan = kain tidak ada (alphaTest). Ikatan horizontal yang melintasi robekan
 * diputus, jadi tiap rumbai kain berkibar sendiri seperti kain sobek sungguhan.
 */
(function () {
    'use strict';

    const Fabric = window.PandoraClothFabric;
    const TEX_W = Fabric.W;
    const TEX_H = Fabric.H;

    const DEFAULTS = {
        width: 1.05,       // lebar atas = lebar bahu x nilai ini
        length: 1.0,       // panjang kain (meter, ikut skala tubuh)
        cols: 12,
        rows: 16,
        color: '#8b1e2d',
        fabric: null,      // null/'plain' = polos, 'worn' = kain usang prosedural
        seed: 1,           // pola acak kain usang & sobekan
        wear: 0.6,         // keusangan: sobekan, lubang, tambalan, pudar
        dirt: 0.5,         // kotoran & lumpur di bagian bawah
        texture: null,     // dataURL lukisan pengguna (mode lama: lukisan penuh)
        cuts: null,        // dataURL potongan manual (kuas Hapus)
        shape: 'straight', // straight | point | round | tattered | shredded (sobek alami)
        wind: 1.0,         // pengali angin
        gravity: 1.0,      // BERAT kain (massa per luas): ringan = lebih mudah tertiup, gravitasi tetap
        stiffness: 0.85,   // kekakuan tekuk (0 = lemas, 1 = kaku)
        damping: 0.035,
        flare: 0.6,        // ujung bawah lebih lebar
        collar: 0.03,      // tepi kerah melingkar ke depan bahu
        offsetUp: 0.04,    // tinggi kerah di atas sendi bahu
        offsetBack: 0.0,   // jarak tambahan dari punggung
        hold: 0.22,        // bagian atas jubah (fraksi panjang) yang menempel mengikuti bahu & punggung
        bodyRadius: 1.0,   // pengali radius kapsul tubuh
        slack: 0.3,        // syal: lipatan alami (kain bawah sedikit lebih lebar -> berkerut sendiri)
        frontDrop: 0.1,    // syal: juntai depan sedikit lebih panjang
        backDrop: 0.0,     // syal: ekor kain di punggung yang berkibar (0 = tanpa ekor)
        sideDrop: 0.0,     // syal: sisi syal turun lebih jauh dari bahu ke lengan atas
        thickness: 0.007,  // syal: tebal kain (satuan tubuh)
        collide: true
    };

    // Kapsul tubuh Mixamo: [boneA, boneB, radius dasar (untuk tinggi pinggul→leher ±0.5m)]
    // Kapsul tubuh Mixamo: [boneA, boneB, jenis, radius cadangan (skala tubuh 1), perpanjang ujung A]
    //  torso: penampang elips (lebar samping & tebal belakang diukur terpisah dari mesh)
    //  limb : penampang bulat, diukur dari belakang & depan (ikut rok jaket / celana)
    //  fixed: radius cadangan saja
    // Hips->Spine1 diperpanjang ke bawah pinggul supaya pantat & rok jaket ikut tertutup.
    const BODY_CAPSULES = [
        ['Hips', 'Spine1', 'torso', 0.16, 0.9],
        // Ujung atas diturunkan (0.7): setengah bola kapsul tidak boleh menonjol di belakang leher,
        // kalau tidak, kain kerah/syal terdorong naik seperti tudung.
        ['Spine1', 'Neck', 'torso', 0.15, 0, false, 0.7],
        ['LeftArm', 'RightArm', 'fixed', 0.055, 0],
        ['Neck', 'Head', 'fixed', 0.07, 0],
        ['LeftUpLeg', 'LeftLeg', 'limb', 0.1, 0],
        ['RightUpLeg', 'RightLeg', 'limb', 0.1, 0],
        ['LeftLeg', 'LeftFoot', 'limb', 0.07, 0],
        ['RightLeg', 'RightFoot', 'limb', 0.07, 0],
        // Permukaan atas bahu (jubah & syal bertumpu di sini), diukur dari atas & belakang.
        // Mulai 40% dari leher (ext -0.4) supaya kapsul TIDAK menelan leher (kalau menelan, kain di sisi
        // leher terdorong keluar & meregang/sobek), dan diperpanjang melewati sendi bahu (otot bahu).
        // Hanya jubah (syal dibentuk dari permukaan kulit asli, lihat ScarfShell).
        ['Neck', 'LeftArm', 'shoulder', 0.07, -0.4, 'cape', 1.3],
        ['Neck', 'RightArm', 'shoulder', 0.07, -0.4, 'cape', 1.3],
        // Lengan sengaja tidak ikut: jubah jatuh di belakang lengan, dan kapsul lengan yang
        // terangkat (pose bertarung) malah mendorong tepi kain naik melewati bahu.
    ];

    const _v1 = new THREE.Vector3();
    const _v2 = new THREE.Vector3();
    const _v3 = new THREE.Vector3();
    const _q = new THREE.Quaternion();
    const _s = new THREE.Vector3();
    const _p = new THREE.Vector3();
    const _inv = new THREE.Matrix4();
    const _right = new THREE.Vector3();
    const _up = new THREE.Vector3();
    const _back = new THREE.Vector3();

    function mergeParams(cape) {
        const out = Object.assign({}, DEFAULTS);
        if (cape && typeof cape === 'object') {
            Object.keys(DEFAULTS).forEach(k => {
                if (cape[k] !== undefined && cape[k] !== null) out[k] = cape[k];
            });
        }
        out.gravity = Math.max(0.5, Math.min(3, Number(out.gravity) || 1));
        out.collar = Math.max(-0.05, Math.min(0.1, Number(out.collar) || 0));
        out.hold = Math.max(0, Math.min(0.7, Number(out.hold) || 0));
        out.slack = Math.max(0, Math.min(1, Number(out.slack) || 0));
        out.frontDrop = Math.max(0, Math.min(0.8, Number(out.frontDrop) || 0));
        out.backDrop = Math.max(0, Math.min(1.5, Number(out.backDrop) || 0));
        out.sideDrop = Math.max(0, Math.min(0.3, Number(out.sideDrop) || 0));
        out.thickness = Math.max(0.002, Math.min(0.04, Number(out.thickness) || 0.007));
        out.cols = Math.max(4, Math.min(120, Math.round(out.cols)));

        out.rows = Math.max(4, Math.min(40, Math.round(out.rows)));
        out.wear = Math.max(0, Math.min(1, Number(out.wear) || 0));
        out.dirt = Math.max(0, Math.min(1, Number(out.dirt) || 0));
        return out;
    }

    function windNow(time) {
        const slider = typeof document !== 'undefined' ? document.getElementById('slider-wind-speed') : null;
        let base = slider ? (parseFloat(slider.value) || 0) : 1;
        if (typeof PandoraCloth.windOverride === 'number') base = PandoraCloth.windOverride;
        let storm = 0;
        const W = window.PandoraWeather;
        if (W && typeof W.precip === 'number') storm = Math.max(0, W.precip - 1) / 2;
        const ang = typeof PandoraCloth.windAngle === 'number'
            ? THREE.MathUtils.degToRad(PandoraCloth.windAngle)
            : Math.atan2(0.7, 1.4); // arah sama dengan hujan/salju di weather.js
        const gust = 0.7 + 0.3 * Math.sin(time * 1.3) + 0.22 * Math.sin(time * 3.7 + 1.1) + 0.12 * Math.sin(time * 7.9)
            + storm * (0.8 + 0.5 * Math.sin(time * 0.9));
        const strength = base * 3.2 * Math.max(0.15, gust) * (1 + storm * 1.5);
        return { x: Math.cos(ang) * strength, z: Math.sin(ang) * strength, y: 0 };
    }

    class ClothCape {
        constructor(wrapper, att) {
            this.wrapper = wrapper;
            this.att = att;
            this.p = mergeParams(att.cape);
            this.p.kind = att.type; // 'cape' | 'scarf' (bentuk sobekan berbeda)

            this.layers = new Fabric.CapeLayers(this.p, (physics) => this.onLayersChanged(physics));
            this.texture = new THREE.CanvasTexture(this.layers.out);
            this.texture.encoding = THREE.sRGBEncoding;
            this.texture.anisotropy = 8;
            this.normalTexture = new THREE.CanvasTexture(this.layers.normal);
            this.normalTexture.anisotropy = 8;
            this.layers.normalChanged = false;

            this.lastTime = 0;
            this.time = Math.random() * 100;
            this.capsules = [];
            this.bones = null;
            this.body = null;
            this.buildGeometry();
            this.buildMesh();
        }

        /** Lapisan kain berubah (gambar dimuat / dilukis). physics = hitung ulang robekan. */
        onLayersChanged(physics) {
            this.texture.needsUpdate = true;
            if (this.layers.normalChanged) {
                this.normalTexture.needsUpdate = true;
                this.layers.normalChanged = false;
            }
            if (physics) this.updateAlive();
            if (typeof PandoraCloth.onLayersChanged === 'function') PandoraCloth.onLayersChanged(this);
        }

        recompose() {
            this.layers.compose();
            this.onLayersChanged(true);
        }

        /**
         * Ikatan yang melintasi bagian kain kosong (robekan / lubang / potongan) diputus.
         * Ikatan vertikal selalu dipertahankan supaya tiap rumbai tetap menggantung utuh.
         */
        updateAlive() {
            if (!this.cons) return;
            const c = this.cons, L = this.layers, nx = this.nx, cols = this.p.cols, rows = this.p.rows;
            const alive = new Uint8Array(c.length / 3);
            for (let m = 0, q = 0; m < c.length; m += 3, q++) {
                const a = c[m], b = c[m + 1];
                const ia = a % nx, ja = (a / nx) | 0, ib = b % nx, jb = (b / nx) | 0;
                if (ia === ib) { alive[q] = 1; continue; }
                const i0 = Math.min(ia, ib), j0 = Math.min(ja, jb);
                let ok = true;
                if (ja === jb) {
                    for (let i = i0; i < Math.max(ia, ib) && ok; i++) ok = L.solidAt((i + 0.5) / cols, ja / rows);
                } else {
                    ok = L.solidAt((i0 + 0.5) / cols, (j0 + 0.5) / rows);
                }
                alive[q] = ok ? 1 : 0;
            }
            this.alive = alive;
        }

        buildGeometry() {
            const { cols, rows } = this.p;
            const nx = cols + 1, ny = rows + 1, n = nx * ny;
            this.nx = nx; this.ny = ny; this.n = n;
            this.pos = new Float32Array(n * 3);
            this.prev = new Float32Array(n * 3);
            this.rest = new Float32Array(n * 3); // posisi istirahat lokal (right, up, back)
            this.normals = new Float32Array(n * 3);

            const geo = new THREE.BufferGeometry();
            const positions = new Float32Array(n * 3);
            const uvs = new Float32Array(n * 2);
            const index = [];
            for (let j = 0; j < ny; j++) {
                for (let i = 0; i < nx; i++) {
                    const k = j * nx + i;
                    const u = i / cols, v = j / rows;
                    uvs[k * 2] = u;
                    uvs[k * 2 + 1] = 1 - v;
                    if (i < cols && j < rows) {
                        const a = k, b = k + 1, c = k + nx, d = k + nx + 1;
                        index.push(a, c, b, b, c, d);
                    }
                }
            }
            geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
            geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
            geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
            geo.setIndex(index);
            this.geometry = geo;

            // Constraint jarak: struktural, geser (diagonal), tekuk (lompat 2)
            const cons = [];
            const add = (a, b, w) => cons.push(a, b, w);
            for (let j = 0; j < ny; j++) {
                for (let i = 0; i < nx; i++) {
                    const k = j * nx + i;
                    if (i + 1 < nx) add(k, k + 1, 1);
                    if (j + 1 < ny) add(k, k + nx, 1);
                    if (i + 1 < nx && j + 1 < ny) { add(k, k + nx + 1, 0.7); add(k + 1, k + nx, 0.7); }
                    if (i + 2 < nx) add(k, k + 2, -1);
                    if (j + 2 < ny) add(k, k + 2 * nx, -1);
                }
            }
            this.cons = cons;
            this.restLen = new Float32Array(cons.length / 3);
            this.updateAlive();
            this.computeRest();
        }

        computeRest(reset = true) {
            this.restDirty = true;
            if (reset) this.needsReset = true;
        }

        /**
         * Posisi istirahat dalam koordinat badan (kanan, atas, belakang) dari ukuran tubuh nyata:
         * tepi atas melingkar dari bahu kiri -> belakang leher -> bahu kanan, lalu turun di punggung
         * dan melebar ke bawah (trapesium, seperti jubah sungguhan).
         */
        buildRest() {
            // Rig dikenal (tulang Mixamo + mesh skinned): bagian atas jubah menempel kulit
            if (!this.isScarf && this.buildDrape()) return;
            this.drape = null;
            const { cols, rows, width, length, flare, collar, offsetBack } = this.p;
            const B = this.body;
            const s = B.scale;
            const topW = B.halfShoulder * 2 * width;
            const neckZ = B.backDepth * 0.65 + offsetBack * s; // belakang leher
            const backZ = B.backDepth + 0.025 * s + offsetBack * s; // permukaan punggung
            const nx = this.nx;
            for (let j = 0; j < this.ny; j++) {
                const v = j / rows;
                const w = topW * (1 + flare * v);
                const drop = Math.min(1, v * 5); // baris atas cepat menempel ke punggung
                for (let i = 0; i < nx; i++) {
                    const e = (i / cols) * 2 - 1; // -1 bahu kiri .. 1 bahu kanan
                    const wrap = 1 - e * e;
                    const k = (j * nx + i) * 3;
                    const zTop = neckZ * wrap - collar * s * (1 - wrap); // tepi melingkar ke depan bahu
                    this.rest[k] = e * 0.5 * w;
                    this.rest[k + 1] = -e * e * 0.03 * s * (1 - v) - v * length * s;
                    this.rest[k + 2] = zTop + (backZ - zTop) * drop;
                }
            }
            const c = this.cons, r = this.rest;
            for (let m = 0; m < c.length; m += 3) {
                const a = c[m] * 3, b = c[m + 1] * 3;
                this.restLen[m / 3] = Math.hypot(r[a] - r[b], r[a + 1] - r[b + 1], r[a + 2] - r[b + 2]);
            }
            // Bobot tempel per baris: penuh di kerah, memudar halus sampai batas zona tempel
            this.holdW = new Float32Array(this.ny);
            const hold = this.p.hold;
            for (let j = 1; j < this.ny; j++) {
                const v = j / rows;
                if (hold <= 0 || v >= hold) break;
                const t = 1 - v / hold;
                this.holdW[j] = t * t * (3 - 2 * t) * 0.6;
            }
            this.restDirty = false;
        }

        /** Hitung posisi target baris yang ditahan (sekali per langkah, bukan per iterasi). */
        computeHoldTargets() {
            if (this.drape) {
                // Ingatan bentuk: kain tepat di bawah bagian yang menempel ikut punggung secara kaku
                const D = this.drape, T = D.holdT, h = D.hold;
                for (let k = 0; k < this.n; k++) if (h[k] > 0) this.drapeSkin(k, T, k * 3);
                if (this.p.collide && this.capsules && this.capsules.length && this.capsules[0].ax !== undefined) this.collide(T, this.nx, this.n);
                return;
            }
            const hw = this.holdW, nx = this.nx;
            if (!hw) { this.holdRows = 0; return; }
            let rows = 0;
            for (let j = 1; j < this.ny && hw[j]; j++) rows = j;
            this.holdRows = rows;
            if (!rows) return;
            const need = (rows + 1) * nx * 3;
            if (!this.holdT || this.holdT.length < need) this.holdT = new Float32Array(need);
            const T = this.holdT, r = this.rest;
            const px = _p.x, py = _p.y, pz = _p.z;
            const rx = _right.x, ry = _right.y, rz = _right.z, ux = _up.x, uy = _up.y, uz = _up.z, bx = _back.x, by = _back.y, bz = _back.z;
            for (let k = nx; k < (rows + 1) * nx; k++) {
                const k3 = k * 3, a = r[k3], b = r[k3 + 1], c = r[k3 + 2];
                T[k3] = px + rx * a + ux * b + bx * c;
                T[k3 + 1] = py + ry * a + uy * b + by * c;
                T[k3 + 2] = pz + rz * a + uz * b + bz * c;
            }
            // Target ingatan bentuk tidak boleh berada di dalam tubuh (saat badan condong / punggung melengkung):
            // kalau tidak, ingatan menarik kain ke dalam & tabrakan mendorong keluar -> kain meregang/sobek.
            if (this.p.collide && this.capsules && this.capsules.length && this.capsules[0].ax !== undefined) {
                this.collide(T, nx, (rows + 1) * nx);
            }
        }

        /** Tarik baris atas ke bentuk istirahatnya di badan (bahu & punggung atas ikut condong badan). */
        applyHold() {
            if (this.drape) {
                const D = this.drape, h = D.hold, T = D.holdT, pos = this.pos;
                for (let k = 0; k < this.n; k++) {
                    const w = h[k];
                    if (!w) continue;
                    const k3 = k * 3;
                    pos[k3] += (T[k3] - pos[k3]) * w;
                    pos[k3 + 1] += (T[k3 + 1] - pos[k3 + 1]) * w;
                    pos[k3 + 2] += (T[k3 + 2] - pos[k3 + 2]) * w;
                }
                return;
            }
            const hw = this.holdW, nx = this.nx, pos = this.pos, T = this.holdT, rows = this.holdRows;
            if (!rows || !T) return;
            for (let j = 1; j <= rows; j++) {
                const w = hw[j];
                for (let k3 = j * nx * 3, end = (j + 1) * nx * 3; k3 < end; k3 += 3) {
                    pos[k3] += (T[k3] - pos[k3]) * w;
                    pos[k3 + 1] += (T[k3 + 1] - pos[k3 + 1]) * w;
                    pos[k3 + 2] += (T[k3 + 2] - pos[k3 + 2]) * w;
                }
            }
        }

        buildMesh() {
            this.material = new THREE.MeshStandardMaterial({
                map: this.texture,
                normalMap: this.normalTexture,
                normalScale: new THREE.Vector2(1, 1),
                color: 0xffffff,
                side: THREE.DoubleSide,
                alphaTest: 0.5,
                roughness: 0.94,
                metalness: 0.0
            });
            // Sisi dalam (lapisan) sedikit lebih gelap supaya jubah terbaca sebagai kain bervolume
            this.material.onBeforeCompile = (shader) => {
                shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <map_fragment>',
                    '#include <map_fragment>\n\tif (!gl_FrontFacing) diffuseColor.rgb *= 0.6;'
                );
            };
            const mesh = new THREE.Mesh(this.geometry, this.material);
            mesh.name = 'ClothCape_' + (this.att.id || '');
            mesh.frustumCulled = false;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
                depthPacking: THREE.RGBADepthPacking, map: this.texture, alphaTest: 0.5
            });
            mesh.userData.isClothCape = true;
            mesh.userData.cloth = this;
            // Langkah simulasi tepat setelah matrix tulang diperbarui renderer,
            // jadi kain tidak tertinggal satu frame dari animasi.
            const self = this;
            const baseUpdate = mesh.updateMatrixWorld;
            mesh.updateMatrixWorld = function (force) {
                baseUpdate.call(this, force);
                self.tick();
            };
            this.mesh = mesh;
        }

        findRoot() {
            let o = this.wrapper;
            while (o.parent && !o.parent.isScene) o = o.parent;
            return o;
        }

        resolveBones() {
            const root = this.findRoot();
            if (this.bones && this.bonesRoot === root) return;
            this.bonesRoot = root;
            const bones = {};
            root.traverse(ch => {
                if (!ch.isBone) return;
                const clean = ch.name.replace(/^mixamorig\d*[:_]?/i, '');
                if (!bones[clean]) bones[clean] = ch;
            });
            this.bones = bones;
            this.hasBody = !!(bones.LeftArm && bones.RightArm && bones.Neck && bones.Hips);
            this.capsules = BODY_CAPSULES
                .filter(([a, b, , , , only]) => bones[a] && bones[b] && (!only || only === (this.isScarf ? 'scarf' : 'cape')))
                .map(([a, b, kind, r, ext, , topCut]) => ({
                    a: bones[a], b: bones[b], kind, r, ext, topCut: topCut || 1,
                    // badan atas (Spine1 -> leher) menyempit ke ~60% di ujung atas (pangkal leher)
                    taper: kind === 'torso' && b === 'Neck' ? 0.75 : 0,
                    side: r, back: r, front: r, // diisi ulang oleh measureBody (satuan dunia / skala tubuh)
                    pa: new THREE.Vector3(), pb: new THREE.Vector3()
                }));
        }

        collisionTargets() {
            const targets = [];
            this.findRoot().traverse(ch => {
                if (!ch.isMesh || ch.userData.isClothCape || !ch.visible) return;
                for (let o = ch; o; o = o.parent) if (o.userData && o.userData.isAttachmentSocket) return;
                targets.push(ch);
            });
            return targets;
        }

        /**
         * Titik-titik permukaan tubuh di pose saat ini (skinning dihitung sekali di CPU).
         * Dipakai bersama oleh semua kain di karakter yang sama selama 1 detik: jauh lebih murah
         * daripada raycast ke puluhan ribu segitiga skinned untuk setiap sinar.
         */
        skinPoints(targets) {
            const root = this.findRoot();
            const cache = root.userData.__clothSkinPts;
            const now = performance.now();
            if (cache && now - cache.time < 1000) return cache.pts;
            let total = 0;
            targets.forEach(m => { if (m.geometry && m.geometry.attributes.position) total += m.geometry.attributes.position.count; });
            const step = Math.max(1, Math.ceil(total / 60000));
            const out = [];
            const v = new THREE.Vector3();
            targets.forEach(m => {
                const pa = m.geometry && m.geometry.attributes.position;
                if (!pa) return;
                m.updateMatrixWorld(true);
                if (m.isSkinnedMesh && m.skeleton) m.skeleton.update();
                for (let i = 0; i < pa.count; i += step) {
                    v.fromBufferAttribute(pa, i);
                    if (m.isSkinnedMesh && typeof m.boneTransform === 'function') m.boneTransform(i, v);
                    v.applyMatrix4(m.matrixWorld);
                    out.push(v.x, v.y, v.z);
                }
            });
            const pts = new Float32Array(out);
            root.userData.__clothSkinPts = { time: now, pts };
            return pts;
        }

        /**
         * Jarak terjauh dari titik-titik sumbu ke permukaan tubuh pada arah `dir`:
         * titik kulit yang berada dalam tabung sempit di sepanjang sinar (pt + dir * t, 0..far).
         */
        surfaceDistance(targets, points, dir, far) {
            const P = this.skinPoints(targets);
            const s = this.body ? this.body.scale : 1;
            const tol2 = Math.pow(0.02 * s, 2);
            const gap = 0.012 * s;
            const dx = dir.x, dy = dir.y, dz = dir.z;
            let best = null;
            const ts = [];
            points.forEach(pt => {
                const ox = pt.x, oy = pt.y, oz = pt.z;
                ts.length = 0;
                for (let i = 0; i < P.length; i += 3) {
                    const wx = P[i] - ox, wy = P[i + 1] - oy, wz = P[i + 2] - oz;
                    const t = wx * dx + wy * dy + wz * dz;
                    if (t <= 0 || t > far) continue;
                    const px = wx - dx * t, py = wy - dy * t, pz = wz - dz * t;
                    if (px * px + py * py + pz * pz > tol2) continue;
                    ts.push(t);
                }
                if (!ts.length) return;
                // Permukaan bagian tubuh INI saja: berjalan keluar dari sumbu dan berhenti di celah udara
                // pertama (kepala di atas bahu / kaki sebelah tidak ikut terhitung).
                ts.sort((a, b) => a - b);
                let surf = ts[0]; // permukaan pertama dari sumbu (awan titik hanya berisi kulit)
                for (let i = 1; i < ts.length; i++) {
                    if (ts[i] - surf > gap) break;
                    surf = ts[i];
                }
                if (best === null || surf > best) best = surf;
            });
            return best;
        }

        measureBody() {
            this.resolveBones();
            const b = this.bones;
            let scale = 1, halfShoulder = 0.18;
            if (this.hasBody) {
                b.Hips.getWorldPosition(_v1);
                b.Neck.getWorldPosition(_v2);
                scale = Math.max(0.2, _v1.distanceTo(_v2) / 0.5);
                b.LeftArm.getWorldPosition(_v1);
                b.RightArm.getWorldPosition(_v2);
                halfShoulder = Math.max(0.05 * scale, _v1.distanceTo(_v2) / 2);
            }
            this.body = { scale, halfShoulder, backDepth: 0.12 * scale };
            this.frame();

            let targets = [];
            try { targets = this.collisionTargets(); } catch (e) { targets = []; }
            const far = 1.2 * scale;
            const right = _right.clone(), left = _right.clone().negate();
            const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

            this.capsules.forEach(c => {
                c.side = c.back = c.front = c.r * scale;
                if (c.kind === 'fixed' || !targets.length) return;
                const pa = c.a.getWorldPosition(new THREE.Vector3());
                const pb = c.b.getWorldPosition(new THREE.Vector3());
                const axis = pb.clone().sub(pa);
                const ts = c.ext ? [-c.ext, -c.ext * 0.5, 0, 0.35, 0.7, 1] : [0.1, 0.35, 0.6, 0.9];
                const pts = ts.map(t => pa.clone().addScaledVector(axis, t));
                try {
                    if (c.kind === 'shoulder') {
                        // dari atas & belakang, hanya bahu bagian luar (dekat leher sinar ke atas kena leher/rahang)
                        const spts = [0.75, 0.95, 1.15].map(t => pa.clone().addScaledVector(axis, t));
                        const up = this.surfaceDistance(targets, spts, _up, far * 0.5);
                        const bk = this.surfaceDistance(targets, spts, _back, far * 0.5);
                        if (up) c.top = clamp(up, 0.03 * scale, 0.2 * scale);
                        const r = Math.max(up || 0, bk || 0);
                        if (r) { c.back = c.front = clamp(r, 0.03 * scale, 0.2 * scale); c.side = c.back; }
                    } else if (c.kind === 'torso') {
                        const bk = this.surfaceDistance(targets, pts, _back, far);
                        // samping diukur dari sisi luar; lengan yang turun dibatasi oleh lebar bahu
                        const sd = Math.max(this.surfaceDistance(targets, pts, right, far) || 0,
                            this.surfaceDistance(targets, pts, left, far) || 0);
                        if (bk) c.back = clamp(bk, 0.04 * scale, 0.45 * scale);
                        if (sd) c.side = clamp(sd, c.back * 0.8, halfShoulder * 0.95);
                        // Dada biasanya jauh lebih menonjol dari tulang punggung daripada punggung
                        const fr = this.surfaceDistance(targets, pts, _back.clone().negate(), far);
                        if (fr) c.front = clamp(fr, 0.04 * scale, 0.5 * scale);
                    } else {
                        // Jubah hanya menyentuh sisi belakang tungkai; bagian atas paha sudah ditutup kapsul pinggul
                        const r = this.surfaceDistance(targets, pts.slice(1), _back, far * 0.5);
                        if (r) { c.back = c.front = clamp(r, 0.03 * scale, 0.3 * scale); c.side = c.back * 0.85; }
                    }
                } catch (e) { /* mesh tidak bisa di-raycast: pakai radius cadangan */ }
            });

            // Tebal punggung atas = acuan posisi kerah & jatuhnya kain
            // Tinggi permukaan atas bahu di atas sendi bahu: tempat kerah jubah bertumpu
            const sh = this.capsules.filter(c => c.kind === 'shoulder' && c.top);
            this.body.shoulderTop = sh.length ? sh.reduce((a, c) => a + c.top, 0) / sh.length : 0.08 * scale;
            const upper = this.capsules.find(c => c.kind === 'torso' && c.ext === 0);
            if (upper) { this.body.backDepth = upper.back; this.body.chestDepth = upper.front; }
        }

        /** Rangka badan di dunia (tanpa skala): X kanan karakter, Y atas, Z belakang. Titik pusat = tengah bahu. */
        frame() {
            const b = this.bones;
            if (b && this.hasBody) {
                b.LeftArm.getWorldPosition(_v1);
                b.RightArm.getWorldPosition(_v2);
                _p.addVectors(_v1, _v2).multiplyScalar(0.5);
                _right.subVectors(_v2, _v1).normalize();
                b.Neck.getWorldPosition(_v2);
                b.Hips.getWorldPosition(_v1);
                _up.subVectors(_v2, _v1);
                _up.addScaledVector(_right, -_up.dot(_right)).normalize();
                _back.crossVectors(_right, _up);
            } else {
                // Rig tanpa nama Mixamo: pakai orientasi socket apa adanya
                this.wrapper.matrixWorld.decompose(_p, _q, _s);
                _right.set(1, 0, 0).applyQuaternion(_q);
                _up.set(0, 1, 0).applyQuaternion(_q);
                _back.set(0, 0, -1).applyQuaternion(_q);
            }
            const s = this.body ? this.body.scale : 1;
            // Kerah jubah duduk DI ATAS permukaan bahu terukur (minimal), bukan di dalam rompi/otot bahu
            const shoulderTop = this.body && this.body.shoulderTop ? this.body.shoulderTop * 0.9 : 0;
            _p.addScaledVector(_up, Math.max(this.p.offsetUp * s, shoulderTop + 0.01 * s));
        }

        anchorWorld(k3, out) {
            const r = this.rest;
            return out.copy(_p)
                .addScaledVector(_right, r[k3])
                .addScaledVector(_up, r[k3 + 1])
                .addScaledVector(_back, r[k3 + 2]);
        }

        reset() {
            this.frame();
            if (this.drape) {
                this.drapeBones();
                const pos = this.pos, prev = this.prev;
                for (let k = 0; k < this.n; k++) {
                    this.drapeSkin(k, pos, k * 3);
                    prev[k * 3] = pos[k * 3]; prev[k * 3 + 1] = pos[k * 3 + 1]; prev[k * 3 + 2] = pos[k * 3 + 2];
                }
                this.drape.pinPrev.set(pos);
                this.drape.pinValid = true;
                this.needsReset = false;
                this.capsPrevValid = false;
                return;
            }
            for (let k = 0; k < this.n; k++) {
                this.anchorWorld(k * 3, _v1);
                this.pos[k * 3] = this.prev[k * 3] = _v1.x;
                this.pos[k * 3 + 1] = this.prev[k * 3 + 1] = _v1.y;
                this.pos[k * 3 + 2] = this.prev[k * 3 + 2] = _v1.z;
            }
            this.needsReset = false;
            this.capsPrevValid = false;
        }

        isShown() {
            for (let o = this.mesh; o; o = o.parent) if (!o.visible) return false;
            return true;
        }

        tick() {
            const now = performance.now() / 1000;
            const gap = now - this.lastTime;
            if (gap < 0.004) return; // updateMatrixWorld bisa terpanggil berkali-kali per frame
            this.lastTime = now;
            if (!this.mesh.parent || !this.isShown()) return;
            if (!this.body || this.bonesRoot !== this.findRoot()) {
                this.measureBody();
                this.restDirty = true;
                this.needsReset = true;
            }
            if (this.restDirty) this.buildRest();
            if (gap > 0.3) this.needsReset = true;
            if (this.needsReset) this.reset();
            this.simulate(Math.min(gap, 1 / 30));
            this.writeGeometry();
        }

        simulate(dt) {
            if (this.drape) return this.simulateDrape(dt);
            const P = this.p;
            this.time += dt;
            this.frame();
            const wind = windNow(this.time);
            const windMul = P.wind;
            if (P.collide) {
                const s = this.body.scale;
                const margin = (this.isScarf ? 0.012 : 0.022) * s + (this.layer || 0); // tebal kain + jarak aman (+ lapisan di bawahnya)
                this.capsules.forEach(c => {
                    if (!c.paCur) { c.paCur = new THREE.Vector3(); c.pbCur = new THREE.Vector3(); c.paPrev = new THREE.Vector3(); c.pbPrev = new THREE.Vector3(); }
                    c.a.getWorldPosition(c.paCur);
                    c.b.getWorldPosition(c.pbCur);
                    if (c.ext) c.paCur.addScaledVector(_v1.subVectors(c.paCur, c.pbCur), c.ext);
                    if (c.topCut !== 1) c.pbCur.lerpVectors(c.paCur, c.pbCur, c.topCut);
                    // Frame pertama / setelah reset: tidak ada posisi sebelumnya
                    if (!this.capsPrevValid) { c.paPrev.copy(c.paCur); c.pbPrev.copy(c.pbCur); }
                    // Kaki: +15% karena celana longgar berubah bentuk saat lutut menekuk (diukur di pose awal)
                    const k = c.kind === 'limb' ? 1.15 : 1;
                    c.rx = c.side * P.bodyRadius * k + margin;
                    c.rz = c.back * P.bodyRadius * k + margin;
                    c.rf = (c.front || c.back) * P.bodyRadius * k + margin;
                });
            }

            // Langkah lebih rapat saat fps rendah, supaya kaki yang berayun tidak melompati kain
            // Syal: grid kecil & banyak kontak dengan tubuh -> lebih banyak langkah/iterasi agar kain tidak tersangkut
            const SUB = Math.min(5, Math.max(this.isScarf ? 3 : 2, Math.ceil(dt * 100)));
            const h = dt / SUB;
            const g = -9.8;                   // gravitasi selalu sama
            const aero = 1.3 / P.gravity;     // kain berat kurang terdorong angin (a = F / m)
            const maxLift = 9.8 * 0.55;       // angin tidak boleh mengangkat kain melawan gravitasi
            const damp = Math.pow(1 - P.damping, 3 / SUB); // redaman per detik tetap sama berapa pun langkahnya
            const pos = this.pos, prev = this.prev, nrm = this.normals, nx = this.nx, n = this.n;
            this.computeNormals();

            for (let s = 0; s < SUB; s++) {
                // Integrasi Verlet + gaya aerodinamis (angin relatif terhadap kecepatan kain, diproyeksikan ke normal)
                for (let k = nx; k < n; k++) {
                    const i3 = k * 3;
                    const vx = (pos[i3] - prev[i3]) / h;
                    const vy = (pos[i3 + 1] - prev[i3 + 1]) / h;
                    const vz = (pos[i3 + 2] - prev[i3 + 2]) / h;
                    const rx = wind.x * windMul - vx, ry = wind.y * windMul - vy, rz = wind.z * windMul - vz;
                    const dn = rx * nrm[i3] + ry * nrm[i3 + 1] + rz * nrm[i3 + 2];
                    const ax = nrm[i3] * dn * aero + rx * 0.08;
                    const ay = Math.min(maxLift, nrm[i3 + 1] * dn * aero + ry * 0.08) + g;
                    const az = nrm[i3 + 2] * dn * aero + rz * 0.08;
                    const px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
                    pos[i3] += (px - prev[i3]) * damp + ax * h * h;
                    pos[i3 + 1] += (py - prev[i3 + 1]) * damp + ay * h * h;
                    pos[i3 + 2] += (pz - prev[i3 + 2]) * damp + az * h * h;
                    prev[i3] = px; prev[i3 + 1] = py; prev[i3 + 2] = pz;
                }
                // Baris atas mengikuti socket
                for (let i = 0; i < nx; i++) {
                    this.anchorWorld(i * 3, _v1);
                    pos[i * 3] = prev[i * 3] = _v1.x;
                    pos[i * 3 + 1] = prev[i * 3 + 1] = _v1.y;
                    pos[i * 3 + 2] = prev[i * 3 + 2] = _v1.z;
                }
                if (P.collide) {
                    // Kapsul tubuh bergerak mulus di antara langkah (bukan melompat sekali per frame)
                    const f = (s + 1) / SUB;
                    for (let q = 0; q < this.capsules.length; q++) {
                        const c = this.capsules[q];
                        c.pa.lerpVectors(c.paPrev, c.paCur, f);
                        c.pb.lerpVectors(c.pbPrev, c.pbCur, f);
                        // data siap pakai untuk loop tabrakan (angka biasa) + bola pembatas untuk tolak cepat
                        c.ax = c.pb.x - c.pa.x; c.ay = c.pb.y - c.pa.y; c.az = c.pb.z - c.pa.z;
                        c.len2 = c.ax * c.ax + c.ay * c.ay + c.az * c.az || 1e-6;
                        c.mx = (c.pa.x + c.pb.x) * 0.5; c.my = (c.pa.y + c.pb.y) * 0.5; c.mz = (c.pa.z + c.pb.z) * 0.5;
                        const br = Math.sqrt(c.len2) * 0.5 + Math.max(c.rx, c.rz, c.rf);
                        c.bound2 = br * br;
                    }
                }
                this.computeHoldTargets();
                this.solveConstraints(this.isScarf ? 6 : 3, P.collide);
            }
            if (P.collide) {
                this.capsules.forEach(c => { c.paPrev.copy(c.paCur); c.pbPrev.copy(c.pbCur); });
                this.capsPrevValid = true;
            }
        }

        solveConstraints(iters, collide) {
            const c = this.cons, L = this.restLen, pos = this.pos, nx = this.nx;
            const bend = this.p.stiffness, alive = this.alive;
            const pin = this.drape ? this.drape.pinned : null;
            for (let it = 0; it < iters; it++) {
                for (let m = 0, q = 0; m < c.length; m += 3, q++) {
                    if (alive && !alive[q]) continue; // robekan: ikatan putus
                    const a = c[m], b = c[m + 1];
                    let w = c[m + 2];
                    if (w < 0) w = bend * 0.5;
                    const a3 = a * 3, b3 = b * 3;
                    const dx = pos[b3] - pos[a3], dy = pos[b3 + 1] - pos[a3 + 1], dz = pos[b3 + 2] - pos[a3 + 2];
                    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
                    const diff = (d - L[q]) / d * w;
                    const pinA = pin ? pin[a] === 1 : a < nx, pinB = pin ? pin[b] === 1 : b < nx;
                    if (pinA && pinB) continue;
                    const fa = pinA ? 0 : (pinB ? 1 : 0.5);
                    const fb = pinB ? 0 : (pinA ? 1 : 0.5);
                    pos[a3] += dx * diff * fa; pos[a3 + 1] += dy * diff * fa; pos[a3 + 2] += dz * diff * fa;
                    pos[b3] -= dx * diff * fb; pos[b3 + 1] -= dy * diff * fb; pos[b3 + 2] -= dz * diff * fb;
                }
                if (this.afterIteration) this.afterIteration();
                this.applyHold();
                // Tabrakan di dua iterasi terakhir: ikatan kain tidak bisa menarik titik masuk lagi ke badan
                if (collide && it >= iters - 2) this.collide();
            }
        }

        /**
         * Dorong titik keluar dari kapsul berpenampang elips (lebar rx ke samping, rz ke belakang).
         * Bawaan: titik kain bebas (this.pos). Juga dipakai untuk target ingatan bentuk.
         */
        collide(arr, kFrom, kTo) {
            const caps = this.capsules;
            const nc = caps ? caps.length : 0;
            if (!nc) return;
            const pos = arr || this.pos, n = kTo !== undefined ? kTo : this.n;
            const oneSided = !this.isScarf;
            const maxStep = 0.015 * (this.body ? this.body.scale : 1);
            const Rx = _right.x, Ry = _right.y, Rz = _right.z, Bx = _back.x, By = _back.y, Bz = _back.z;
            const skipPin = !arr && this.drape ? this.drape.pinned : null;
            for (let k = kFrom !== undefined ? kFrom : this.nx; k < n; k++) {
                if (skipPin && skipPin[k]) continue;
                const i3 = k * 3;
                let px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
                // Dua putaran hanya jika ada dorongan: titik terjepit di antara dua kaki tidak terlempar ke kaki lain
                for (let pass = 0; pass < 2; pass++) {
                    let moved = false;
                    for (let ci = 0; ci < nc; ci++) {
                        const cap = caps[ci];
                        // Kapsul bahu hanya untuk mengukur tinggi bahu (kerah jubah). Sebagai benda tabrakan,
                        // ujung bulatnya menelan leher & sudut kerah yang terkunci -> kain meregang/sobek.
                        if (cap.kind === 'shoulder' || cap.skip) continue;
                        const mx = px - cap.mx, my = py - cap.my, mz = pz - cap.mz;
                        if (mx * mx + my * my + mz * mz > cap.bound2) continue; // jelas jauh: lewati
                        const wx = px - cap.pa.x, wy = py - cap.pa.y, wz = pz - cap.pa.z;
                        let t = (wx * cap.ax + wy * cap.ay + wz * cap.az) / cap.len2;
                        // Ujung atas kapsul badan dibiarkan terbuka: setengah-bolanya selebar dada menjulang sampai
                        // setinggi leher/bahu dan menekan kerah jubah & cincin syal yang terkunci.
                        if (t > 1 && cap.kind === 'torso') continue;
                        t = t < 0 ? 0 : (t > 1 ? 1 : t);
                        const cx = cap.pa.x + cap.ax * t, cy = cap.pa.y + cap.ay * t, cz = cap.pa.z + cap.az * t;
                        const vx = px - cx, vy = py - cy, vz = pz - cz;
                        const dx = vx * Rx + vy * Ry + vz * Rz, dz = vx * Bx + vy * By + vz * Bz;
                        const d2 = vx * vx + vy * vy + vz * vz;
                        const rest2 = d2 - dx * dx - dz * dz > 0 ? d2 - dx * dx - dz * dz : 0;
                        // Badan atas menyempit ke pangkal leher (dada -> leher), bukan silinder selebar dada sampai
                        // atas. Kalau tidak, saat badan condong silinder menembus pangkal leher & menekan kain di sana.
                        let taper = 1;
                        if (cap.taper && t > 0.5) { const u = (t - 0.5) * 2; taper = 1 - (1 - cap.taper) * u * u * (3 - 2 * u); }
                        const crx = cap.rx * taper;
                        const rz = (dz >= 0 ? cap.rz : cap.rf) * taper; // belakang / depan
                        const e2 = (dx * dx) / (crx * crx) + (dz * dz + rest2) / (rz * rz);
                        if (e2 >= 1) continue;
                        moved = true;
                        if (oneSided && cap.kind === 'limb' && dz < 0) {
                            // Titik terlanjur di depan sumbu kaki: giring ke BELAKANG kaki supaya kaki tidak tampak
                            // menembus jubah, tapi BERTAHAP (maks 1.5 cm per langkah). Lompatan sekaligus dari depan
                            // ke belakang kaki (hingga 30 cm) membuat kain sobek-meregang.
                            const lat = Math.max(-0.9, Math.min(0.9, dx / crx));
                            const zOut = cap.rz * Math.sqrt(Math.max(0.05, 1 - lat * lat));
                            const ax = vx - Rx * dx - Bx * dz, ay = vy - Ry * dx - By * dz, az = vz - Rz * dx - Bz * dz;
                            const tx = cx + ax + Rx * dx + Bx * zOut, ty = cy + ay + Ry * dx + By * zOut, tz = cz + az + Rz * dx + Bz * zOut;
                            const mxd = tx - px, myd = ty - py, mzd = tz - pz;
                            const md = Math.sqrt(mxd * mxd + myd * myd + mzd * mzd);
                            const f = md > maxStep ? maxStep / md : 1;
                            px += mxd * f; py += myd * f; pz += mzd * f;
                        } else if (e2 < 1e-8) {
                            px = cx + Bx * rz; py = cy + By * rz; pz = cz + Bz * rz;
                        } else {
                            const f = 1 / Math.sqrt(e2);
                            px = cx + vx * f; py = cy + vy * f; pz = cz + vz * f;
                        }
                    }
                    if (!moved) break;
                }
                pos[i3] = px; pos[i3 + 1] = py; pos[i3 + 2] = pz;
            }
        }

        // =================================================================
        // Mode tempel-kulit (logika sama dengan syal leher)
        // =================================================================

        /**
         * Bentuk istirahat dari permukaan tubuh asli (pose ikat). Tiap kolom kain = irisan vertikal di
         * sekeliling punggung & bahu (kiri -> belakang -> kanan):
         *  - bagian MENEMPEL: kontur kulit dari kerah (tepat di bawah dagu / "Tinggi Kerah"), menyusuri
         *    tengkuk, bahu & punggung atas sampai batas bahu atau sepanjang "Menempel di Bahu & Punggung".
         *    Titik-titik ini memakai bobot tulang kulit di bawahnya -> presisi di setiap animasi.
         *  - bagian BEBAS: jatuh dari ujung bagian menempel, sedikit menjauh ke belakang (lewat belakang
         *    lengan) dan melebar ke bawah; disimulasikan sebagai kain.
         * false = rig/tubuh tidak dikenal (dipakai mode lama).
         */
        buildDrape() {
            let found = null;
            try { found = getBodyData(this.findRoot()); } catch (e) { found = null; }
            if (!found || !this.body) return false;
            const { data: B, main } = found;
            const P = this.p, nx = this.nx, ny = this.ny, n = this.n, cols = P.cols, rows = P.rows;
            const sp = this.drapeSpec(B);
            const { thW, xCap, holdLen, off } = sp;
            const restF = new Float32Array(n * 3);
            const pinned = new Uint8Array(n), hold = new Float32Array(n);
            const skinIdx = new Uint16Array(n * 4), skinW = new Float32Array(n * 4);
            const rp = [0, 0], g = { x: 0, y: 0, z: 0 };
            // tulang lengan (dan turunannya) -> tulang bahu (clavicle) di atasnya
            const armToShoulder = {};
            const skb = main.skeleton.bones;
            ['Left', 'Right'].forEach(side => {
                const arm = B.boneIndex[side + 'Arm'];
                if (arm === undefined) return;
                const sh = B.boneIndex[side + 'Shoulder'] !== undefined ? B.boneIndex[side + 'Shoulder'] : B.boneIndex.Spine2;
                if (sh === undefined) return;
                skb.forEach((bone, bi) => { for (let o = bone; o; o = o.parent) if (o === skb[arm]) { armToShoulder[bi] = sh; break; } });
            });
            for (let i = 0; i < nx; i++) {
                const th = (i / cols * 2 - 1) * thW, sx = Math.sin(th), sz = Math.cos(th);
                const W = walkAtAngle(B, th);
                const top = W ? findTopOnWalk(W, sp.yTop) : null;
                const zone = sp.zone(th);
                const px = [], py = [], pz = [];
                if (top) {
                    let minY = Infinity;
                    const sLast = W.s[W.s.length - 1], s0 = top.sT + sp.start;
                    for (let s = s0; s <= sLast; s += 0.004) {
                        walkAt(W, s, rp);
                        const x = rp[0] * sx, z = rp[0] * sz, y = rp[1];
                        if (px.length && (s - s0 > zone || Math.abs(x) > xCap || y > minY + 0.012)) break;
                        minY = Math.min(minY, y);
                        px.push(x); py.push(y); pz.push(z);
                    }
                }
                if (!px.length) { px.push(sx * 0.1); py.push(sp.yTop); pz.push(sz * 0.1); }
                const arc = [0];
                for (let q = 1; q < px.length; q++) arc.push(arc[q - 1] + Math.hypot(px[q] - px[q - 1], py[q] - py[q - 1], pz[q] - pz[q - 1]));
                const sPin = arc[arc.length - 1];
                const ex = px[px.length - 1], ey = py[py.length - 1], ez = pz[pz.length - 1];
                const backSlope = sp.backSlope(sx);
                const total = sp.total(th);
                let lastPin = i;
                for (let j = 0; j < ny; j++) {
                    const s = total * (j / rows);
                    const k = j * nx + i, k3 = k * 3;
                    if (j === 0 || s <= sPin + 1e-6) {
                        let q = 0;
                        while (q < arc.length - 2 && arc[q + 1] < s) q++;
                        const f = arc.length > 1 ? Math.max(0, Math.min(1, (s - arc[q]) / ((arc[q + 1] - arc[q]) || 1e-6))) : 0;
                        const q1 = Math.min(arc.length - 1, q + 1);
                        let x = px[q] + (px[q1] - px[q]) * f, y = py[q] + (py[q1] - py[q]) * f, z = pz[q] + (pz[q1] - pz[q]) * f;
                        skinWeightsNear(B, x, y, z, skinIdx, skinW, k * 4);
                        // tepat sejauh `off` dari permukaan (tanpa celah, tanpa tembus)
                        for (let it = 0; it < 3; it++) {
                            const d = sdfAt(B, x, y, z) - off;
                            sdfGrad(B, x, y, z, g);
                            x -= g.x * d; y -= g.y * d; z -= g.z * d;
                        }
                        restF[k3] = x; restF[k3 + 1] = y; restF[k3 + 2] = z;
                        pinned[k] = 1;
                        lastPin = k;
                    } else {
                        const d = s - sPin;
                        restF[k3] = ex * (1 + sp.flare * 0.7 * d);
                        restF[k3 + 1] = ey - d;
                        restF[k3 + 2] = ez + backSlope * d;
                        hold[k] = (1 - smoothstep(0, holdLen, d)) * 0.5;
                        // Kain bebas (ingatan bentuk) ikut bahu & punggung secara kaku, TIDAK ikut ayunan lengan:
                        // tulang lengan diganti tulang bahu di atasnya
                        for (let t = 0; t < 4; t++) {
                            const b = skinIdx[lastPin * 4 + t];
                            skinIdx[k * 4 + t] = armToShoulder[b] !== undefined ? armToShoulder[b] : b;
                            skinW[k * 4 + t] = skinW[lastPin * 4 + t];
                        }
                    }
                }
            }
            // ke ruang ikat (bind) untuk skinning; panjang istirahat dalam satuan dunia
            const restBind = new Float32Array(n * 3);
            const S = B.S, C = B.C, R = B.right, U = B.up, K = B.back;
            for (let k = 0; k < n; k++) {
                const x = restF[k * 3], y = restF[k * 3 + 1], z = restF[k * 3 + 2];
                restBind[k * 3] = C.x + (R.x * x + U.x * y + K.x * z) * S;
                restBind[k * 3 + 1] = C.y + (R.y * x + U.y * y + K.y * z) * S;
                restBind[k * 3 + 2] = C.z + (R.z * x + U.z * y + K.z * z) * S;
            }
            const sc = this.body.scale, cn = this.cons;
            for (let m = 0; m < cn.length; m += 3) {
                const a = cn[m] * 3, b = cn[m + 1] * 3;
                this.restLen[m / 3] = Math.hypot(restF[a] - restF[b], restF[a + 1] - restF[b + 1], restF[a + 2] - restF[b + 2]) * sc;
            }
            const used = new Set();
            for (let k = 0; k < n * 4; k++) if (skinW[k] > 0) used.add(skinIdx[k]);
            this.drape = {
                main, restBind, pinned, hold, skinIdx, skinW,
                usedBones: Array.from(used),
                boneMats: new Float32Array(B.nb * 16),
                pinCur: new Float32Array(n * 3), pinPrev: new Float32Array(n * 3), holdT: new Float32Array(n * 3),
                pinValid: false,
                thW, offsetUp: sp.yTop,
                B, off,
                // ruas tulang belakang untuk tabrakan bentuk tubuh asli (punggung)
                spine: ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck'].map(nm => B.boneIndex[nm]).filter(v => v !== undefined),
                spineM: [], spineInv: [], spineP: []
            };
            this.holdW = null;
            this.restDirty = false;
            return true;
        }

        /**
         * Ukuran bentuk mode tempel-kulit (jubah). thW: sudut bungkus kiri/kanan dari tengah punggung,
         * zone(th): panjang bagian menempel, total(th): panjang kain kolom itu, start: mulai di bawah tepi atas.
         */
        drapeSpec(B) {
            const P = this.p;
            return {
                thW: THREE.MathUtils.degToRad(Math.max(60, Math.min(135, 90 + P.collar * 400))),
                yTop: P.offsetUp,
                start: 0,
                xCap: B.halfShoulder * Math.max(0.55, Math.min(1.05, 0.6 + 0.35 * P.width)),
                zone: () => 0.06 + P.hold * 0.5,
                total: () => P.length,
                holdLen: 0.08 + P.hold * 0.35,
                off: Math.max(0.002, 0.005 + P.offsetBack),
                flare: P.flare,
                backSlope: (sx) => 0.12 + 0.3 * Math.abs(sx)
            };
        }

        /** Matriks tulang frame ini (sama dengan yang dipakai GPU untuk kulit). */
        drapeBones() {
            const D = this.drape, sk = D.main.skeleton, M = D.boneMats;
            const detached = D.main.bindMode === 'detached';
            if (detached) _inv.multiplyMatrices(D.main.matrixWorld, D.main.bindMatrixInverse);
            for (let q = 0; q < D.usedBones.length; q++) {
                const b = D.usedBones[q];
                _m4.multiplyMatrices(sk.bones[b].matrixWorld, sk.boneInverses[b]);
                if (detached) _m4.premultiply(_inv);
                M.set(_m4.elements, b * 16);
            }
        }

        /** Posisi dunia titik k dari bentuk istirahat + bobot tulang (skinning di CPU). */
        drapeSkin(k, out, o) {
            const D = this.drape, R = D.restBind, M = D.boneMats, k3 = k * 3, k4 = k * 4;
            const x = R[k3], y = R[k3 + 1], z = R[k3 + 2];
            let ox = 0, oy = 0, oz = 0;
            for (let t = 0; t < 4; t++) {
                const w = D.skinW[k4 + t];
                if (!w) continue;
                const e = D.skinIdx[k4 + t] * 16;
                ox += w * (M[e] * x + M[e + 4] * y + M[e + 8] * z + M[e + 12]);
                oy += w * (M[e + 1] * x + M[e + 5] * y + M[e + 9] * z + M[e + 13]);
                oz += w * (M[e + 2] * x + M[e + 6] * y + M[e + 10] * z + M[e + 14]);
            }
            out[o] = ox; out[o + 1] = oy; out[o + 2] = oz;
        }

        /** Matriks ruas tulang belakang frame ini (pose ikat -> dunia, dan kebalikannya). */
        spineFrame() {
            const D = this.drape, sk = D.main.skeleton;
            D.spine.forEach((b, q) => {
                if (!D.spineM[q]) { D.spineM[q] = new THREE.Matrix4(); D.spineInv[q] = new THREE.Matrix4(); D.spineP[q] = new THREE.Vector3(); }
                D.spineM[q].multiplyMatrices(sk.bones[b].matrixWorld, sk.boneInverses[b]);
                D.spineInv[q].copy(D.spineM[q]).invert();
                D.spineP[q].setFromMatrixPosition(sk.bones[b].matrixWorld);
            });
        }

        /**
         * Tabrakan dengan BENTUK TUBUH ASLI di punggung (bukan kapsul): titik kain dibawa ke pose ikat lewat
         * ruas tulang belakang terdekat (punggung bergerak hampir kaku bersama ruasnya), dicek terhadap medan
         * jarak tubuh yang sama dengan syal, lalu didorong keluar bila masuk. Kain jatuh lurus tidak lagi
         * tenggelam ke punggung yang menonjol (jaket tebal, punuk, tulang belikat).
         * Hanya badan bagian tengah: lengan & kepala di pose ikat berada di tempat lain saat beranimasi.
         */
        collideBodyShape() {
            const D = this.drape, B = D.B;
            if (!B || D.spine.length < 2 || !D.spineM.length) return;
            const pos = this.pos, pin = D.pinned, n = this.n, m = D.spine.length;
            const S = B.S, C = B.C, R = B.right, U = B.up, K = B.back;
            const { D: DOM, Y0, Y1 } = SHELL;
            const hs = B.halfShoulder, off = D.off, g = { x: 0, y: 0, z: 0 };
            const SP = D.spineP;
            for (let k = 0; k < n; k++) {
                if (pin[k]) continue;
                const k3 = k * 3;
                _v1.set(pos[k3], pos[k3 + 1], pos[k3 + 2]);
                // ruas tulang belakang tempat titik ini berada (diproyeksikan ke sumbu ruas)
                let seg = m - 2;
                for (let q = 0; q < m - 1; q++) {
                    _v2.subVectors(SP[q + 1], SP[q]);
                    const t = _v3.subVectors(_v1, SP[q]).dot(_v2) / (_v2.lengthSq() || 1e-9);
                    if (t <= 1) { seg = q; break; }
                }
                _v3.copy(_v1).applyMatrix4(D.spineInv[seg]).sub(C);
                const x = _v3.dot(R) / S, y = _v3.dot(U) / S, z = _v3.dot(K) / S;
                // lengan pose ikat (T) ada di samping setinggi bahu: di sana hanya bagian tengah punggung
                const xLim = hs * (y < -0.12 ? 0.95 : 0.78);
                if (y > 0.04 || y < Y0 + 0.01 || Math.abs(x) > xLim || Math.abs(z) > DOM - 0.01 || (y > -0.02 && z < 0.02)) continue;
                const d = sdfAt(B, x, y, z) - off;
                if (d >= 0 || d < -0.08) continue;
                sdfGrad(B, x, y, z, g);
                // dorong keluar di pose ikat, kembalikan ke dunia
                _v3.set(x - g.x * d, y - g.y * d, z - g.z * d);
                _v2.copy(C).addScaledVector(R, _v3.x * S).addScaledVector(U, _v3.y * S).addScaledVector(K, _v3.z * S).applyMatrix4(D.spineM[seg]);
                pos[k3] = _v2.x; pos[k3 + 1] = _v2.y; pos[k3 + 2] = _v2.z;
            }
        }

        /** Simulasi mode tempel-kulit: titik menempel mengikuti kulit, sisanya kain Verlet. */
        simulateDrape(dt) {
            const P = this.p, D = this.drape, pin = D.pinned;
            this.time += dt;
            this.frame();
            const wind = windNow(this.time);
            const windMul = P.wind;
            const s = this.body.scale;
            if (P.collide) {
                this.capsules.forEach(c => {
                    if (!c.paCur) { c.paCur = new THREE.Vector3(); c.pbCur = new THREE.Vector3(); c.paPrev = new THREE.Vector3(); c.pbPrev = new THREE.Vector3(); }
                    c.a.getWorldPosition(c.paCur);
                    c.b.getWorldPosition(c.pbCur);
                    if (c.ext) c.paCur.addScaledVector(_v1.subVectors(c.paCur, c.pbCur), c.ext);
                    if (c.topCut !== 1) c.pbCur.lerpVectors(c.paCur, c.pbCur, c.topCut);
                    if (!this.capsPrevValid) { c.paPrev.copy(c.paCur); c.pbPrev.copy(c.pbCur); }
                    // Leher, bahu & punggung atas sudah dijaga bagian yang menempel + ingatan bentuk. Kapsul di sana
                    // (badan atas, bahu-ke-bahu, leher) lebih gemuk dari tubuh asli di samping ketiak & sendi bahu,
                    // jadi malah mendorong kain tepat di bawah bagian menempel -> meregang. Cukup pinggul & kaki.
                    c.skip = !(c.kind === 'limb' || (c.kind === 'torso' && !/Neck$/.test(c.b.name)));
                    const margin = (c.kind === 'torso' ? 0.012 : 0.022) * s;
                    const k = c.kind === 'limb' ? 1.15 : 1;
                    c.rx = c.side * P.bodyRadius * k + margin;
                    c.rz = c.back * P.bodyRadius * k + margin;
                    c.rf = (c.front || c.back) * P.bodyRadius * k + margin;
                });
            }
            // titik menempel di frame ini (skinning CPU = persis seperti kulit di GPU)
            this.drapeBones();
            this.spineFrame();
            const n = this.n, cur = D.pinCur, pp = D.pinPrev;
            for (let k = 0; k < n; k++) if (pin[k]) this.drapeSkin(k, cur, k * 3);
            if (!D.pinValid) { pp.set(cur); D.pinValid = true; }

            const SUB = Math.min(5, Math.max(2, Math.ceil(dt * 100)));
            const h = dt / SUB;
            const g = -9.8;
            const aero = 1.3 / P.gravity;
            const maxLift = 9.8 * 0.55;
            const damp = Math.pow(1 - P.damping, 3 / SUB);
            const pos = this.pos, prev = this.prev, nrm = this.normals;
            this.computeNormals();
            for (let st = 0; st < SUB; st++) {
                for (let k = 0; k < n; k++) {
                    if (pin[k]) continue;
                    const i3 = k * 3;
                    const vx = (pos[i3] - prev[i3]) / h;
                    const vy = (pos[i3 + 1] - prev[i3 + 1]) / h;
                    const vz = (pos[i3 + 2] - prev[i3 + 2]) / h;
                    const rx = wind.x * windMul - vx, ry = wind.y * windMul - vy, rz = wind.z * windMul - vz;
                    const dn = rx * nrm[i3] + ry * nrm[i3 + 1] + rz * nrm[i3 + 2];
                    const ax = nrm[i3] * dn * aero + rx * 0.08;
                    const ay = Math.min(maxLift, nrm[i3 + 1] * dn * aero + ry * 0.08) + g;
                    const az = nrm[i3 + 2] * dn * aero + rz * 0.08;
                    const px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
                    pos[i3] += (px - prev[i3]) * damp + ax * h * h;
                    pos[i3 + 1] += (py - prev[i3 + 1]) * damp + ay * h * h;
                    pos[i3 + 2] += (pz - prev[i3 + 2]) * damp + az * h * h;
                    prev[i3] = px; prev[i3 + 1] = py; prev[i3 + 2] = pz;
                }
                // titik menempel bergerak mulus dari posisi frame lalu ke frame ini
                const f = (st + 1) / SUB;
                for (let k = 0; k < n; k++) {
                    if (!pin[k]) continue;
                    const i3 = k * 3;
                    pos[i3] = prev[i3] = pp[i3] + (cur[i3] - pp[i3]) * f;
                    pos[i3 + 1] = prev[i3 + 1] = pp[i3 + 1] + (cur[i3 + 1] - pp[i3 + 1]) * f;
                    pos[i3 + 2] = prev[i3 + 2] = pp[i3 + 2] + (cur[i3 + 2] - pp[i3 + 2]) * f;
                }
                if (P.collide) {
                    for (let q = 0; q < this.capsules.length; q++) {
                        const c = this.capsules[q];
                        c.pa.lerpVectors(c.paPrev, c.paCur, f);
                        c.pb.lerpVectors(c.pbPrev, c.pbCur, f);
                        c.ax = c.pb.x - c.pa.x; c.ay = c.pb.y - c.pa.y; c.az = c.pb.z - c.pa.z;
                        c.len2 = c.ax * c.ax + c.ay * c.ay + c.az * c.az || 1e-6;
                        c.mx = (c.pa.x + c.pb.x) * 0.5; c.my = (c.pa.y + c.pb.y) * 0.5; c.mz = (c.pa.z + c.pb.z) * 0.5;
                        const br = Math.sqrt(c.len2) * 0.5 + Math.max(c.rx, c.rz, c.rf);
                        c.bound2 = br * br;
                    }
                }
                this.computeHoldTargets();
                this.solveConstraints(3, P.collide);
                if (P.collide) this.collideBodyShape();
                if (this.layerOver) this.layerOver();
            }
            pp.set(cur);
            if (P.collide) {
                this.capsules.forEach(c => { c.paPrev.copy(c.paCur); c.pbPrev.copy(c.pbCur); });
                this.capsPrevValid = true;
            }
        }

        computeNormals() {
            const pos = this.pos, nrm = this.normals, nx = this.nx, ny = this.ny;
            for (let j = 0; j < ny; j++) {
                for (let i = 0; i < nx; i++) {
                    const k = j * nx + i;
                    const l = j * nx + Math.max(0, i - 1), r = j * nx + Math.min(nx - 1, i + 1);
                    const u = Math.max(0, j - 1) * nx + i, d = Math.min(ny - 1, j + 1) * nx + i;
                    const ax = pos[r * 3] - pos[l * 3], ay = pos[r * 3 + 1] - pos[l * 3 + 1], az = pos[r * 3 + 2] - pos[l * 3 + 2];
                    const bx = pos[d * 3] - pos[u * 3], by = pos[d * 3 + 1] - pos[u * 3 + 1], bz = pos[d * 3 + 2] - pos[u * 3 + 2];
                    let cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
                    const len = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
                    nrm[k * 3] = cx / len; nrm[k * 3 + 1] = cy / len; nrm[k * 3 + 2] = cz / len;
                }
            }
        }

        writeGeometry() {
            // Posisi dunia → lokal wrapper (mesh adalah anak wrapper tanpa transform sendiri)
            _inv.copy(this.mesh.matrixWorld).invert();
            const attr = this.geometry.attributes.position;
            const arr = attr.array, pos = this.pos;
            for (let k = 0; k < this.n; k++) {
                _v1.set(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]).applyMatrix4(_inv);
                arr[k * 3] = _v1.x; arr[k * 3 + 1] = _v1.y; arr[k * 3 + 2] = _v1.z;
            }
            attr.needsUpdate = true;
            this.geometry.computeVertexNormals();
            this.geometry.computeBoundingSphere();
        }

        /** Terapkan parameter baru (editor) tanpa membuat ulang mesh jika resolusi grid sama. */
        setParams(cape) {
            const next = mergeParams(cape);
            next.kind = this.att.type;
            // Syal dipindah naik/turun: ukur ulang lingkar leher di ketinggian baru
            if (this.isScarf && this.p && next.offsetUp !== this.p.offsetUp) { this.body = null; this.needsReset = true; }
            const regrid = next.cols !== this.p.cols || next.rows !== this.p.rows;
            this.p = next;
            this.layers.update(next);
            if (regrid) {
                const old = this.geometry;
                this.buildGeometry();
                this.mesh.geometry = this.geometry;
                old.dispose();
            } else {
                this.computeRest(false);
            }
            this.onLayersChanged(true);
        }

        dispose() {
            this.geometry.dispose();
            this.material.dispose();
            if (this.mesh.customDepthMaterial) this.mesh.customDepthMaterial.dispose();
            this.texture.dispose();
            this.normalTexture.dispose();
        }
    }

    // =====================================================================
    // Syal leher: cangkang kain yang di-skin ke tulang yang sama dengan kulit
    // =====================================================================
    /*
     * Kain bebas (Verlet) tidak pernah bisa menempel presisi di leher: selalu ada celah, tembus,
     * atau sobek. Syal di game seperti ini dibuat sebagai mesh yang MENGIKUTI KULIT:
     *  1. Tubuh pada pose ikat (bind pose) di-voxel-kan di sekitar leher, bagian luar diisi dari tepi.
     *  2. "Closing" 2 cm: celah sempit (lipatan dagu-dada, rompi-bulu) dijembatani seperti kain sungguhan.
     *  3. Medan jarak (SDF) -> di tiap irisan vertikal sekeliling leher, kontur permukaan ditelusuri dari
     *     kepala ke bawah. Tepi atas syal = titik pertama di bawah "Tinggi di Leher" yang bukan kepala
     *     (bobot tulang Head), jadi syal masuk tepat di bawah dagu tanpa celah.
     *  4. Dari tepi atas, kontur diikuti sepanjang "Panjang Turun" (+ juntai depan): kain menempel di
     *     leher, tengkuk, bahu & dada.
     *  5. Tiap titik memakai bobot tulang kulit di bawahnya -> ikut leher, bahu & dada persis seperti kulit
     *     di setiap animasi. Lipatan hanya menonjol KELUAR, kain punya tebal (sisi dalam, luar & tepi),
     *     dan ujung bawah bergoyang oleh angin & gerak badan (di shader, tidak pernah masuk ke tubuh).
     */
    const SHELL = {
        D: 0.36,          // setengah lebar domain voxel (satuan tubuh: pinggul -> leher = 0.5)
        Y0: -0.36,
        Y1: 0.36,
        h: 0.0065,        // ukuran voxel
        close: 0.02,      // radius closing (menjembatani celah sempit)
        margin: 0.003,    // jarak sisi dalam kain dari permukaan tubuh
        yStart: 0.22,     // penelusuran kontur dimulai setinggi kepala
        ds: 0.003,        // langkah penelusuran kontur
        COLS: 96,
        ROWS: 26
    };
    const _bodyCache = new WeakMap(); // geometry tubuh -> data tubuh pose ikat (dipakai bersama semua syal)
    const _m3 = new THREE.Matrix3();
    const _m4 = new THREE.Matrix4();

    function cleanBoneName(n) {
        return n.replace(/^mixamorig\d*[:_]?/i, '');
    }

    /** Pembaca atribut (interleaved / normalized aman). */
    function attrReader(a) {
        const inter = !!a.isInterleavedBufferAttribute;
        const arr = inter ? a.data.array : a.array;
        const stride = inter ? a.data.stride : a.itemSize;
        const off = inter ? a.offset : 0;
        let sc = 1;
        if (a.normalized) sc = arr instanceof Uint8Array ? 1 / 255 : arr instanceof Uint16Array ? 1 / 65535 : 1;
        return (i, k) => arr[i * stride + off + k] * sc;
    }

    /** Mesh skinned tubuh karakter: bukan kain, bukan kembaran efek, bukan isi socket attachment. */
    function findBodyMeshes(root) {
        const list = [];
        root.traverse(ch => {
            if (!ch.isSkinnedMesh || !ch.skeleton || !ch.geometry || !ch.geometry.attributes.skinIndex) return;
            if (ch.userData.isClothCape || ch.userData.isEagleVisionTwin || ch.userData.isShadowProxy) return;
            for (let p = ch.parent; p; p = p.parent) if (p.userData && p.userData.isAttachmentSocket) return;
            list.push(ch);
        });
        return list;
    }

    /** Transformasi jarak Euclid kuadrat 1D (Felzenszwalb) pada satu baris grid. */
    function edtLine(f, off, stride, n, B) {
        const ff = B.ff, v = B.v, z = B.z;
        for (let q = 0; q < n; q++) ff[q] = f[off + q * stride];
        let k = 0;
        v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
        for (let q = 1; q < n; q++) {
            let p = v[k];
            let s = ((ff[q] + q * q) - (ff[p] + p * p)) / (2 * q - 2 * p);
            while (s <= z[k]) {
                k--;
                p = v[k];
                s = ((ff[q] + q * q) - (ff[p] + p * p)) / (2 * q - 2 * p);
            }
            k++;
            v[k] = q; z[k] = s; z[k + 1] = Infinity;
        }
        k = 0;
        for (let q = 0; q < n; q++) {
            while (z[k + 1] < q) k++;
            const d = q - v[k];
            f[off + q * stride] = d * d + ff[v[k]];
        }
    }

    /** Jarak Euclid kuadrat (satuan voxel) ke voxel bernilai 0, untuk seluruh grid 3D. */
    function edt3(f, nx, ny, nz) {
        const m = Math.max(nx, ny, nz);
        const B = { ff: new Float64Array(m), v: new Int32Array(m), z: new Float64Array(m + 1) };
        for (let iy = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) edtLine(f, (iy * nz + iz) * nx, 1, nx, B);
        for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) edtLine(f, iy * nz * nx + ix, nx, nz, B);
        for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) edtLine(f, iz * nx + ix, nz * nx, ny, B);
    }

    /** Blur [1 2 1] terpisah per sumbu (menghaluskan tangga voxel pada medan jarak). */
    function blur3(F, nx, ny, nz) {
        const m = Math.max(nx, ny, nz), L = new Float32Array(m);
        const line = (off, stride, n) => {
            for (let q = 0; q < n; q++) L[q] = F[off + q * stride];
            for (let q = 1; q < n - 1; q++) F[off + q * stride] = (L[q - 1] + 2 * L[q] + L[q + 1]) * 0.25;
        };
        for (let iy = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) line((iy * nz + iz) * nx, 1, nx);
        for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) line(iy * nz * nx + ix, nx, nz);
        for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) line(iz * nx + ix, nz * nx, ny);
    }

    /**
     * Data tubuh pada pose ikat, sekali per geometry: rangka leher, titik kulit + bobot tulang, medan
     * jarak bertanda (SDF) tubuh yang sudah dijembatani, dan kontur tiap irisan di sekeliling leher.
     */
    function buildBodyData(main, meshes) {
        const t0 = performance.now();
        const sk = main.skeleton;
        const boneIndex = {};
        sk.bones.forEach((b, i) => { const n = cleanBoneName(b.name); if (boneIndex[n] === undefined) boneIndex[n] = i; });
        if (['Hips', 'Neck', 'LeftArm', 'RightArm'].some(n => boneIndex[n] === undefined)) return null;
        const bindPos = (i) => new THREE.Vector3().setFromMatrixPosition(_m4.copy(sk.boneInverses[i]).invert());
        const C = bindPos(boneIndex.Neck), hips = bindPos(boneIndex.Hips);
        const la = bindPos(boneIndex.LeftArm), ra = bindPos(boneIndex.RightArm);
        const S = Math.max(1e-5, C.distanceTo(hips) / 0.5);
        const up = C.clone().sub(hips).normalize();
        const right = ra.clone().sub(la);
        right.addScaledVector(up, -right.dot(up)).normalize();
        const back = new THREE.Vector3().crossVectors(right, up);
        const nb = sk.bones.length;
        const isHead = new Float32Array(nb);
        if (boneIndex.Head !== undefined) {
            const head = sk.bones[boneIndex.Head];
            sk.bones.forEach((b, i) => { for (let o = b; o; o = o.parent) if (o === head) { isHead[i] = 1; break; } });
        }
        const { D, Y0, Y1, h } = SHELL;

        // ---- 1. Verteks (pose ikat) dalam koordinat badan ternormalisasi: x kanan, y atas, z belakang ----
        const parts = [];
        const v = new THREE.Vector3(), acc = new THREE.Vector3(), tmp = new THREE.Vector3();
        meshes.forEach(m => {
            const g = m.geometry, pa = g.attributes.position;
            const SI = attrReader(g.attributes.skinIndex), SW = attrReader(g.attributes.skinWeight);
            const n = pa.count;
            const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
            const BI = new Uint16Array(n * 4), BW = new Float32Array(n * 4);
            // tulang mesh lain -> indeks tulang mesh utama (nama sama); posisi dibawa ke pose ikat mesh utama
            const map = m.skeleton === sk ? null : m.skeleton.bones.map(b => { const j = boneIndex[cleanBoneName(b.name)]; return j === undefined ? -1 : j; });
            const mats = map ? m.skeleton.bones.map((b, i) => map[i] < 0 ? null
                : new THREE.Matrix4().copy(sk.boneInverses[map[i]]).invert().multiply(m.skeleton.boneInverses[i])) : null;
            for (let i = 0; i < n; i++) {
                v.fromBufferAttribute(pa, i).applyMatrix4(m.bindMatrix);
                if (mats) {
                    acc.set(0, 0, 0);
                    let tw = 0;
                    for (let k = 0; k < 4; k++) {
                        const wk = SW(i, k), M = mats[SI(i, k)];
                        if (!wk || !M) continue;
                        acc.addScaledVector(tmp.copy(v).applyMatrix4(M), wk);
                        tw += wk;
                    }
                    if (tw > 0) v.copy(acc).multiplyScalar(1 / tw);
                }
                v.sub(C);
                X[i] = v.dot(right) / S; Y[i] = v.dot(up) / S; Z[i] = v.dot(back) / S;
                for (let k = 0; k < 4; k++) {
                    const j = SI(i, k);
                    const jj = map ? map[j] : j;
                    BI[i * 4 + k] = jj >= 0 ? jj : 0;
                    BW[i * 4 + k] = jj >= 0 ? SW(i, k) : 0;
                }
            }
            parts.push({ X, Y, Z, BI, BW, n, index: g.index ? g.index.array : null, tris: g.index ? g.index.count / 3 : Math.floor(n / 3) });
        });
        if (!parts.length) return null;

        // ---- 2. Titik kulit di sekitar leher -> hash ruang (cari bobot tulang & "kepala") ----
        const HC = 0.02, HR = D + 0.08, HY0 = Y0 - 0.08, HY1 = Y1 + 0.08;
        const hnx = Math.ceil(2 * HR / HC), hny = Math.ceil((HY1 - HY0) / HC);
        const hcell = (x, y, z) => {
            const ix = Math.floor((x + HR) / HC), iy = Math.floor((y - HY0) / HC), iz = Math.floor((z + HR) / HC);
            if (ix < 0 || iy < 0 || iz < 0 || ix >= hnx || iy >= hny || iz >= hnx) return -1;
            return (iy * hnx + iz) * hnx + ix;
        };
        const sel = [];
        parts.forEach((p, pi) => { for (let i = 0; i < p.n; i++) if (hcell(p.X[i], p.Y[i], p.Z[i]) >= 0) sel.push(pi, i); });
        const nv = sel.length / 2;
        const VX = new Float32Array(nv), VY = new Float32Array(nv), VZ = new Float32Array(nv), VH = new Float32Array(nv);
        const VBI = new Uint16Array(nv * 4), VBW = new Float32Array(nv * 4);
        const cellOf = new Int32Array(nv);
        const counts = new Int32Array(hnx * hny * hnx + 1);
        for (let q = 0; q < nv; q++) {
            const p = parts[sel[q * 2]], i = sel[q * 2 + 1];
            VX[q] = p.X[i]; VY[q] = p.Y[i]; VZ[q] = p.Z[i];
            let hd = 0, tw = 0;
            for (let k = 0; k < 4; k++) {
                const b = p.BI[i * 4 + k], w = p.BW[i * 4 + k];
                VBI[q * 4 + k] = b; VBW[q * 4 + k] = w;
                hd += w * isHead[b]; tw += w;
            }
            VH[q] = tw > 0 ? hd / tw : 0;
            cellOf[q] = hcell(VX[q], VY[q], VZ[q]);
            counts[cellOf[q] + 1]++;
        }
        for (let c = 1; c < counts.length; c++) counts[c] += counts[c - 1];
        const cellItems = new Int32Array(nv);
        const fill = counts.slice(0, counts.length - 1);
        for (let q = 0; q < nv; q++) cellItems[fill[cellOf[q]]++] = q;
        const vhash = { HC, HR, HY0, hnx, hny, start: counts, items: cellItems };

        // ---- 3. Voxel tubuh + bayangan di luar domain (untuk menentukan benih "udara luar") ----
        const nx = Math.ceil(2 * D / h), ny = Math.ceil((Y1 - Y0) / h), nz = nx;
        const N = nx * ny * nz;
        const occ = new Uint8Array(N);
        const shadow = {
            xp: new Uint8Array(ny * nz), xn: new Uint8Array(ny * nz),
            yp: new Uint8Array(nx * nz), yn: new Uint8Array(nx * nz),
            zp: new Uint8Array(nx * ny), zn: new Uint8Array(nx * ny)
        };
        const step = h * 0.7;
        const mark = (x, y, z) => {
            const ix = Math.floor((x + D) / h), iy = Math.floor((y - Y0) / h), iz = Math.floor((z + D) / h);
            const inX = ix >= 0 && ix < nx, inY = iy >= 0 && iy < ny, inZ = iz >= 0 && iz < nz;
            if (inX && inY && inZ) { occ[(iy * nz + iz) * nx + ix] = 1; return; }
            // di luar domain: tandai bayangannya pada sisi domain yang dilewati (benih di sana bukan udara luar)
            if (inY && inZ) { if (ix >= nx) shadow.xp[iy * nz + iz] = 1; else shadow.xn[iy * nz + iz] = 1; }
            if (inX && inZ) { if (iy >= ny) shadow.yp[iz * nx + ix] = 1; else shadow.yn[iz * nx + ix] = 1; }
            if (inX && inY) { if (iz >= nz) shadow.zp[iy * nx + ix] = 1; else shadow.zn[iy * nx + ix] = 1; }
        };
        parts.forEach(p => {
            const X = p.X, Y = p.Y, Z = p.Z, I = p.index;
            for (let t = 0; t < p.tris; t++) {
                const a = I ? I[t * 3] : t * 3, b = I ? I[t * 3 + 1] : t * 3 + 1, c = I ? I[t * 3 + 2] : t * 3 + 2;
                const ax = X[a], ay = Y[a], az = Z[a];
                const ux = X[b] - ax, uy = Y[b] - ay, uz = Z[b] - az;
                const wx = X[c] - ax, wy = Y[c] - ay, wz = Z[c] - az;
                const L = Math.max(Math.hypot(ux, uy, uz), Math.hypot(wx, wy, wz), Math.hypot(ux - wx, uy - wy, uz - wz));
                const k = Math.min(160, Math.max(1, Math.ceil(L / step)));
                for (let i = 0; i <= k; i++) {
                    for (let j = 0; j <= k - i; j++) {
                        const s = i / k, r = j / k;
                        mark(ax + ux * s + wx * r, ay + uy * s + wy * r, az + uz * s + wz * r);
                    }
                }
            }
        });
        // tutup lubang kecil mesh (1 voxel) supaya isi tubuh tidak "bocor" saat diisi dari luar
        const wall = new Uint8Array(N);
        for (let iy = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
            const id = (iy * nz + iz) * nx + ix;
            if (!occ[id]) continue;
            wall[id] = 1;
            if (ix > 0) wall[id - 1] = 1; if (ix < nx - 1) wall[id + 1] = 1;
            if (iz > 0) wall[id - nx] = 1; if (iz < nz - 1) wall[id + nx] = 1;
            if (iy > 0) wall[id - nx * nz] = 1; if (iy < ny - 1) wall[id + nx * nz] = 1;
        }

        // ---- 4. Udara luar: diisi dari sisi domain yang tidak terhalang tubuh di luar domain ----
        const ext = new Uint8Array(N);
        const queue = new Int32Array(N);
        let qh = 0, qt = 0;
        const seed = (id) => { if (!wall[id] && !ext[id]) { ext[id] = 1; queue[qt++] = id; } };
        for (let iy = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) {
            if (!shadow.xp[iy * nz + iz]) seed((iy * nz + iz) * nx + nx - 1);
            if (!shadow.xn[iy * nz + iz]) seed((iy * nz + iz) * nx);
        }
        for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
            if (!shadow.yp[iz * nx + ix]) seed(((ny - 1) * nz + iz) * nx + ix);
            if (!shadow.yn[iz * nx + ix]) seed(iz * nx + ix);
        }
        for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
            if (!shadow.zp[iy * nx + ix]) seed((iy * nz + nz - 1) * nx + ix);
            if (!shadow.zn[iy * nx + ix]) seed((iy * nz) * nx + ix);
        }
        const sxy = nx * nz;
        while (qh < qt) {
            const id = queue[qh++];
            const ix = id % nx, iz = ((id / nx) | 0) % nz, iy = (id / sxy) | 0;
            if (ix > 0) seed(id - 1); if (ix < nx - 1) seed(id + 1);
            if (iz > 0) seed(id - nx); if (iz < nz - 1) seed(id + nx);
            if (iy > 0) seed(id - sxy); if (iy < ny - 1) seed(id + sxy);
        }

        // ---- 5. Closing (jembatani celah sempit) + medan jarak bertanda ----
        const BIG = 1e20;
        const rc = SHELL.close / h, rc2 = rc * rc;
        const f = new Float32Array(N), g = new Float32Array(N);
        for (let i = 0; i < N; i++) f[i] = ext[i] ? BIG : 0;
        edt3(f, nx, ny, nz);                                       // jarak ke tubuh
        for (let i = 0; i < N; i++) g[i] = f[i] <= rc2 ? BIG : 0;
        edt3(g, nx, ny, nz);                                       // jarak ke luar tubuh yang digemukkan
        const solid = new Uint8Array(N);
        for (let i = 0; i < N; i++) solid[i] = g[i] > rc2 ? 1 : 0;  // tubuh hasil closing
        for (let i = 0; i < N; i++) { f[i] = solid[i] ? 0 : BIG; g[i] = solid[i] ? BIG : 0; }
        edt3(f, nx, ny, nz);
        edt3(g, nx, ny, nz);
        const sdf = new Float32Array(N);
        for (let i = 0; i < N; i++) sdf[i] = solid[i] ? -(Math.sqrt(g[i]) - 0.5) * h : (Math.sqrt(f[i]) - 0.5) * h;

        const data = {
            S, C, up, right, back, isHead, nb, boneIndex,
            halfShoulder: la.distanceTo(ra) / 2 / S,
            nx, ny, nz, sdf, VX, VY, VZ, VH, VBI, VBW, vhash
        };
        // Kalibrasi: dinding voxel & pembulatan membuat permukaan nol SDF sedikit di luar kulit asli.
        // Ukur di titik-titik kulit terluar (bukan yang tertutup closing) dan geser supaya kulit = 0.
        const vals = [];
        for (let q = 0; q < nv; q += 3) {
            if (Math.abs(VX[q]) > D - 0.01 || Math.abs(VZ[q]) > D - 0.01 || VY[q] < Y0 + 0.01 || VY[q] > Y1 - 0.01) continue;
            const d = sdfAt(data, VX[q], VY[q], VZ[q]);
            if (d > -3.5 * h && d < 1.5 * h) vals.push(d);
        }
        vals.sort((a, b) => a - b);
        const bias = vals.length > 50 ? -vals[Math.floor(vals.length * 0.5)] : 1.5 * h;
        for (let i = 0; i < N; i++) sdf[i] += bias;
        data.sdfBias = bias;
        blur3(sdf, nx, ny, nz);
        blur3(sdf, nx, ny, nz);
        data.walks = [];
        for (let i = 0; i < SHELL.COLS; i++) data.walks.push(walkColumn(data, (i / SHELL.COLS) * Math.PI * 2));
        data.buildMs = performance.now() - t0;
        return data;
    }

    /** SDF tubuh (satuan tubuh) di titik (x, y, z) koordinat badan, interpolasi trilinear. */
    function sdfAt(B, x, y, z) {
        const { D, Y0, h } = SHELL;
        const nx = B.nx, ny = B.ny, nz = B.nz, F = B.sdf;
        let gx = (x + D) / h - 0.5, gy = (y - Y0) / h - 0.5, gz = (z + D) / h - 0.5;
        gx = gx < 0 ? 0 : (gx > nx - 1.001 ? nx - 1.001 : gx);
        gy = gy < 0 ? 0 : (gy > ny - 1.001 ? ny - 1.001 : gy);
        gz = gz < 0 ? 0 : (gz > nz - 1.001 ? nz - 1.001 : gz);
        const ix = gx | 0, iy = gy | 0, iz = gz | 0;
        const fx = gx - ix, fy = gy - iy, fz = gz - iz;
        const sxy = nx * nz;
        const i0 = (iy * nz + iz) * nx + ix;
        const c00 = F[i0] + (F[i0 + 1] - F[i0]) * fx;
        const c01 = F[i0 + nx] + (F[i0 + nx + 1] - F[i0 + nx]) * fx;
        const c10 = F[i0 + sxy] + (F[i0 + sxy + 1] - F[i0 + sxy]) * fx;
        const c11 = F[i0 + sxy + nx] + (F[i0 + sxy + nx + 1] - F[i0 + sxy + nx]) * fx;
        const c0 = c00 + (c01 - c00) * fz, c1 = c10 + (c11 - c10) * fz;
        return c0 + (c1 - c0) * fy;
    }

    function sdfGrad(B, x, y, z, out) {
        const e = SHELL.h * 0.6;
        out.x = sdfAt(B, x + e, y, z) - sdfAt(B, x - e, y, z);
        out.y = sdfAt(B, x, y + e, z) - sdfAt(B, x, y - e, z);
        out.z = sdfAt(B, x, y, z + e) - sdfAt(B, x, y, z - e);
        const l = Math.hypot(out.x, out.y, out.z) || 1;
        out.x /= l; out.y /= l; out.z /= l;
        return out;
    }

    /** "Kepala-an" kulit di sekitar titik: 0 = leher/badan, 1 = kepala (rata-rata berbobot jarak). */
    function headnessAt(B, x, y, z) {
        let sw = 0, sh = 0;
        eachSkinNear(B, x, y, z, 0.022, (q, d2) => { const w = Math.exp(-d2 / (2 * 0.009 * 0.009)); sw += w; sh += w * B.VH[q]; });
        return sw > 1e-6 ? sh / sw : 0;
    }

    function eachSkinNear(B, x, y, z, rad, fn) {
        const H = B.vhash, r2 = rad * rad;
        const x0 = Math.max(0, Math.floor((x - rad + H.HR) / H.HC)), x1 = Math.min(H.hnx - 1, Math.floor((x + rad + H.HR) / H.HC));
        const y0 = Math.max(0, Math.floor((y - rad - H.HY0) / H.HC)), y1 = Math.min(H.hny - 1, Math.floor((y + rad - H.HY0) / H.HC));
        const z0 = Math.max(0, Math.floor((z - rad + H.HR) / H.HC)), z1 = Math.min(H.hnx - 1, Math.floor((z + rad + H.HR) / H.HC));
        for (let iy = y0; iy <= y1; iy++) for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
            const c = (iy * H.hnx + iz) * H.hnx + ix;
            for (let p = H.start[c], e = H.start[c + 1]; p < e; p++) {
                const q = H.items[p];
                const dx = B.VX[q] - x, dy = B.VY[q] - y, dz = B.VZ[q] - z;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 <= r2) fn(q, d2);
            }
        }
    }

    /**
     * Telusuri kontur permukaan pada irisan vertikal arah th (0 = belakang, pi/2 = kanan, pi = depan),
     * mulai dari setinggi kepala ke bawah, dengan tubuh selalu di sisi dalam. Hasil: titik (r, y) tiap ~3 mm
     * + "kepala-an" kulit di titik itu.
     */
    function walkColumn(B, th) {
        const { D, Y0, Y1, h, margin, ds } = SHELL;
        const sx = Math.sin(th), sz = Math.cos(th);
        const F = (r, y) => sdfAt(B, r * sx, y, r * sz) - margin;
        const rMax = 0.97 * D / Math.max(Math.abs(sx), Math.abs(sz));
        const e = h * 0.6;
        const grad = (r, y, o) => {
            o[0] = F(r + e, y) - F(r - e, y);
            o[1] = F(r, y + e) - F(r, y - e);
            const l = Math.hypot(o[0], o[1]) || 1;
            o[0] /= l; o[1] /= l;
            return o;
        };
        let y = SHELL.yStart;
        while (F(rMax, y) < 0 && y < Y1 - 0.03) y += 0.01;
        // Masuk dari tepi domain sampai menyentuh permukaan
        let r = rMax, found = false;
        const st = h * 0.5;
        while (r > st) {
            if (F(r - st, y) <= 0) {
                let lo = r - st, hi = r;
                for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; if (F(mid, y) <= 0) lo = mid; else hi = mid; }
                r = hi; found = true;
                break;
            }
            r -= st;
        }
        if (!found) return null;
        const R = [r], Yv = [y];
        const gr = [0, 0];
        for (let n = 0; n < 700; n++) {
            grad(r, y, gr);
            // tangen: turun menyusuri permukaan, tubuh di sisi dalam
            r += gr[1] * ds; y += -gr[0] * ds;
            for (let it = 0; it < 3; it++) {
                const fv = F(r, y);
                grad(r, y, gr);
                r -= fv * gr[0]; y -= fv * gr[1];
            }
            if (r > rMax && y > Y0 + 0.02) {
                // Kontur keluar domain (moncong / lengan): lanjut dari tempat kontur masuk lagi di bawahnya
                let yy = Math.min(y, Yv[Yv.length - 1]) + 2 * st, ok = false, inside = false;
                while (yy > Y0 + 0.02) {
                    yy -= st;
                    const fv = F(rMax, yy);
                    if (fv < 0) { inside = true; continue; }
                    if (inside) {
                        let lo = yy, hi = yy + st;
                        for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; if (F(rMax, mid) > 0) lo = mid; else hi = mid; }
                        r = rMax; y = lo; ok = true;
                        break;
                    }
                }
                if (!ok) break;
                R.push(r); Yv.push(y);
                continue;
            }
            if (r < 0.004 || y < Y0 + 0.01 || y > Y1 - 0.01) break;
            R.push(r); Yv.push(y);
        }
        const n = R.length;
        const out = { th, r: new Float32Array(R), y: new Float32Array(Yv), head: new Float32Array(n), s: new Float32Array(n) };
        for (let k = 0; k < n; k++) {
            // tepi atas syal selalu di bawah setinggi ini: bagian atas kontur tidak perlu dinilai
            out.head[k] = Yv[k] > 0.17 ? 1 : headnessAt(B, R[k] * sx, Yv[k], R[k] * sz);
            if (k) out.s[k] = out.s[k - 1] + Math.hypot(R[k] - R[k - 1], Yv[k] - Yv[k - 1]);
        }
        return out;
    }

    function getBodyData(root) {
        const meshes = findBodyMeshes(root);
        if (!meshes.length) return null;
        let main = null;
        meshes.forEach(m => {
            const names = m.skeleton.bones.map(b => cleanBoneName(b.name));
            if (names.indexOf('Neck') < 0 || names.indexOf('Hips') < 0) return;
            if (!main || m.geometry.attributes.position.count > main.geometry.attributes.position.count) main = m;
        });
        if (!main) return null;
        let data = _bodyCache.get(main.geometry);
        if (data === undefined) {
            try { data = buildBodyData(main, meshes.filter(m => m.skeleton)); } catch (e) { console.warn('[Syal] gagal membaca tubuh:', e); data = null; }
            _bodyCache.set(main.geometry, data);
        }
        return data ? { data, main } : null;
    }

    function smoothstep(a, b, x) {
        const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
    }

    /** Titik kontur (r, y) pada panjang busur s. */
    function walkAt(W, s, out) {
        const n = W.r.length;
        if (s <= W.s[0]) { out[0] = W.r[0]; out[1] = W.y[0]; return out; }
        if (s >= W.s[n - 1]) { out[0] = W.r[n - 1]; out[1] = W.y[n - 1]; return out; }
        let lo = 0, hi = n - 1;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (W.s[mid] <= s) lo = mid; else hi = mid; }
        const f = (s - W.s[lo]) / ((W.s[hi] - W.s[lo]) || 1e-6);
        out[0] = W.r[lo] + (W.r[hi] - W.r[lo]) * f;
        out[1] = W.y[lo] + (W.y[hi] - W.y[lo]) * f;
        return out;
    }

    /**
     * Tepi atas kain pada kontur (dipakai syal & jubah): titik pertama di bawah yTop. Kalau di bawahnya
     * masih ada sisi bawah kepala (dagu / rahang: kontur bergerak MASUK saat turun), tepi atas dipindah ke
     * setelahnya, jadi kain masuk tepat ke lekuk di bawah dagu. Kulit yang murni kepala tidak ditutupi.
     * Hasil { kT, sT } atau null.
     */
    function findTopOnWalk(W, yTop) {
        const n = W.r.length;
        let k0 = -1;
        for (let k = 1; k < n; k++) if (W.y[k] <= yTop && W.head[k] < 0.85) { k0 = k; break; }
        if (k0 < 0) return null;
        const slope = (k) => (W.r[k] - W.r[k - 1]) / ((W.s[k] - W.s[k - 1]) || 1e-6);
        let kU = -1;
        for (let k = k0; k < n && W.y[k] > yTop - 0.12; k++) if (k > 0 && slope(k) < -0.35 && W.head[k] > 0.15) kU = k;
        let kT = k0;
        if (kU >= 0) {
            kT = kU + 1;
            while (kT < n - 1 && slope(kT + 1) < -0.1) kT++;
        }
        if (kT >= n - 2) return null;
        let sT = W.s[kT];
        const a = kT - 1;
        if (kT === k0 && a >= 0 && W.y[a] > yTop && W.y[a] !== W.y[kT]) sT = W.s[a] + (W.s[kT] - W.s[a]) * (W.y[a] - yTop) / (W.y[a] - W.y[kT]);
        return { kT, sT };
    }

    /** Kontur kolom di sudut sembarang (jubah), disimpan di data tubuh. */
    function walkAtAngle(B, th) {
        if (!B.walkCache) B.walkCache = new Map();
        const key = Math.round(th * 10000);
        let w = B.walkCache.get(key);
        if (w === undefined) { w = walkColumn(B, th); B.walkCache.set(key, w); }
        return w;
    }

    /** Bobot tulang kulit di sekitar titik (rata-rata berbobot jarak) -> 4 tulang teratas. */
    function skinWeightsNear(B, x, y, z, idxOut, wOut, o) {
        const acc = new Map();
        const add = (rad, sig) => eachSkinNear(B, x, y, z, rad, (q, d2) => {
            const w = Math.exp(-d2 / (2 * sig * sig));
            for (let t = 0; t < 4; t++) {
                const bw = B.VBW[q * 4 + t];
                if (bw) { const b = B.VBI[q * 4 + t]; acc.set(b, (acc.get(b) || 0) + w * bw); }
            }
        });
        add(0.03, 0.012);
        if (!acc.size) add(0.08, 0.03);
        if (!acc.size) acc.set(B.boneIndex.Neck, 1);
        const top = Array.from(acc.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
        const sum = top.reduce((a, e) => a + e[1], 0) || 1;
        for (let t = 0; t < 4; t++) {
            idxOut[o + t] = t < top.length ? top[t][0] : 0;
            wOut[o + t] = t < top.length ? top[t][1] / sum : 0;
        }
    }

    /** Jubah (bukan syal) yang tampil di karakter: sudut bungkus & tinggi kerahnya (syal ditumpuk di atasnya). */
    function capeUnder(root) {
        let info = null;
        root.traverse(ch => {
            const cl = ch.userData && ch.userData.cloth;
            if (info || !cl || cl.isScarf || cl.isScarfTail || !cl.p || !cl.isShown || !cl.isShown()) return;
            info = { thW: THREE.MathUtils.degToRad(Math.max(60, Math.min(135, 90 + cl.p.collar * 400))), yTop: cl.p.offsetUp, cloth: cl };
        });
        return info;
    }

    /** Kekuatan sobek syal: 'Sobek Alami' kuat (diatur Keusangan); bentuk lain hanya sedikit terurai. */
    function scarfTearAmount(P) {
        const w = Math.max(0, Math.min(1, P.wear || 0));
        return P.shape === 'shredded' ? 0.35 + 0.65 * w : 0.3 * w;
    }

    /**
     * Peta sobekan syal: u = keliling leher 0..1 (sekali putaran, tanpa pengulangan), v = tepi atas 0 ->
     * ujung bawah 1. Alpha = kain ada; RGB = gelap di dekat tepi sobekan (serat terurai & kotor).
     * Robekan vertikal melebar ke bawah, ujung rumbai runcing/miring/terbelah, lubang, takik kecil di
     * tepi atas, dan benang yang masih menjuntai melintasi robekan.
     */
    function buildScarfTears(cv, seed, amt) {
        const TW = cv.width, TH = cv.height;
        const r = Fabric.rng((seed | 0) * 91 + 11);
        const mask = document.createElement('canvas');
        mask.width = TW; mask.height = TH;
        const m = mask.getContext('2d');
        m.fillStyle = '#fff';
        m.fillRect(0, 0, TW, TH);
        const wrap3 = (fn) => { fn(-TW); fn(0); fn(TW); };
        const threads = [];
        m.globalCompositeOperation = 'destination-out';
        m.fillStyle = '#000';
        if (amt > 0.001) {
            // 1. Robekan vertikal: lebar di ujung bawah, menyempit ke atas, jalurnya berkelok
            const nT = Math.round(5 + amt * 24);
            const tears = [];
            for (let i = 0; i < nT; i++) tears.push((i + 0.2 + r() * 0.6) / nT * TW);
            tears.forEach(xc => {
                // sebagian robekan pendek, sebagian panjang sampai lebih dari separuh tinggi syal
                const long = r() < 0.3 + 0.3 * amt;
                const depth = Math.min(TH * 0.6, TH * (long ? 0.3 + r() * 0.35 * (0.5 + amt) : 0.07 + r() * (0.1 + 0.2 * amt)));
                const wBot = 4 + r() * (6 + 26 * amt);
                const phase = r() * 6.283, wig = 2 + r() * 5;
                const N = 18, L = [], R = [];
                for (let s = 0; s <= N; s++) {
                    const t = s / N, y = TH - depth + (depth + 4) * t;
                    const half = wBot * 0.5 * Math.pow(t, 0.8) + 0.4;
                    const drift = Math.sin(phase + t * 4) * wig * t;
                    L.push([xc + drift - half - r() * 1.5 * t, y]);
                    R.push([xc + drift + half + r() * 1.5 * t, y]);
                }
                wrap3(dx => {
                    m.beginPath();
                    L.forEach((p, i) => i ? m.lineTo(p[0] + dx, p[1]) : m.moveTo(p[0] + dx, p[1]));
                    for (let i = R.length - 1; i >= 0; i--) m.lineTo(R[i][0] + dx, R[i][1]);
                    m.closePath(); m.fill();
                });
                if (r() < 0.7) threads.push({ x: L[2][0], y: L[2][1] + 2, dx: (R[2][0] - L[2][0]) * (0.7 + r() * 0.6), dy: 3 + r() * 8, w: 1 + r() * 0.8 });
            });
            // 2. Ujung rumbai di antara robekan: runcing / miring / terbelah, panjang tak rata
            const edges = tears.slice().sort((a, b) => a - b);
            for (let s = 0; s < edges.length; s++) {
                const x0 = edges[s], x1 = s + 1 < edges.length ? edges[s + 1] : edges[0] + TW;
                const endY = TH - TH * amt * (0.02 + r() * 0.18);
                const depth = TH * (0.03 + r() * 0.2 * amt);
                const style = r();
                const pts = [];
                const K = 12;
                for (let k = 0; k <= K; k++) {
                    const f = k / K;
                    let tip;
                    if (style < 0.45) tip = 1 - Math.abs(f * 2 - 1);
                    else if (style < 0.7) tip = f;
                    else if (style < 0.9) tip = 1 - f;
                    else tip = Math.abs(Math.sin(f * Math.PI * 2));
                    const x = x0 + (x1 - x0) * f, y = endY - (1 - tip) * depth + (r() - 0.5) * 3;
                    pts.push([x, y]);
                    if (k > 0 && k < K && r() < 0.25 * amt) threads.push({ x, y: y - 1, dx: (r() - 0.5) * 6, dy: 4 + r() * 12, w: 1 + r() * 0.8 });
                }
                wrap3(dx => {
                    m.beginPath();
                    m.moveTo(x0 + dx - 1, TH + 4);
                    pts.forEach(p => m.lineTo(p[0] + dx, p[1]));
                    m.lineTo(x1 + dx + 1, TH + 4);
                    m.closePath(); m.fill();
                });
            }
            // 3. Lubang tak beraturan di bagian bawah-tengah (tepi atas yang tergulung tetap utuh)
            const holes = Math.round(amt * 10 * (0.6 + r() * 0.6));
            for (let i = 0; i < holes; i++) {
                const cx = r() * TW, cy = TH * (0.3 + r() * 0.45);
                const rx = 4 + r() * 14 * (0.5 + amt), ry = rx * (0.9 + r() * 1.4);
                const pts = [];
                for (let k = 0; k < 14; k++) {
                    const a = k / 14 * Math.PI * 2, mm = 0.55 + r() * 0.6;
                    pts.push([cx + Math.cos(a) * rx * mm, cy + Math.sin(a) * ry * mm]);
                }
                wrap3(dx => {
                    m.beginPath();
                    pts.forEach((p, k) => k ? m.lineTo(p[0] + dx, p[1]) : m.moveTo(p[0] + dx, p[1]));
                    m.closePath(); m.fill();
                });
                threads.push({ x: cx - rx * 0.4, y: cy - ry * 0.3, dx: rx * (0.5 + r()), dy: ry * (0.4 + r()), w: 1 + r() * 0.8 });
            }
            // 4. Takik kecil di tepi atas
            const nicks = Math.round(amt * 8);
            for (let i = 0; i < nicks; i++) {
                const x = r() * TW, w = 3 + r() * 6, d = 3 + r() * 8, tip = (r() - 0.5) * 3;
                wrap3(dx => { m.beginPath(); m.moveTo(x + dx - w, -1); m.lineTo(x + dx + tip, d); m.lineTo(x + dx + w, -1); m.closePath(); m.fill(); });
            }
        }
        // 5. Benang terurai (tetap kain)
        m.globalCompositeOperation = 'source-over';
        m.strokeStyle = '#fff';
        m.lineCap = 'round';
        threads.forEach(t => wrap3(dx => {
            m.lineWidth = t.w;
            m.beginPath();
            m.moveTo(t.x + dx, t.y);
            m.quadraticCurveTo(t.x + dx + t.dx * 0.3, t.y + t.dy * 0.6, t.x + dx + t.dx, t.y + t.dy);
            m.stroke();
        }));
        // Hasil: RGB menggelap di dekat tepi sobekan, alpha = kain
        const ctx = cv.getContext('2d');
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.filter = 'none';
        ctx.clearRect(0, 0, TW, TH);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, TW, TH);
        const inv = document.createElement('canvas');
        inv.width = TW; inv.height = TH;
        const ic = inv.getContext('2d');
        ic.fillStyle = '#000';
        ic.fillRect(0, 0, TW, TH);
        ic.globalCompositeOperation = 'destination-out';
        ic.drawImage(mask, 0, 0);
        ctx.filter = 'blur(6px)';
        ctx.globalAlpha = 0.8;
        ctx.drawImage(inv, 0, 0); ctx.drawImage(inv, -TW, 0); ctx.drawImage(inv, TW, 0);
        ctx.filter = 'none';
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(mask, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
    }

    class ScarfShell extends ClothCape {
        constructor(wrapper, att) {
            super(wrapper, att);
            [this.texture, this.normalTexture].forEach(t => { t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; });
            this.sway = new THREE.Vector3();
            this.swayVel = new THREE.Vector3();
            this.neckPrev = null;
            this.neckVel = new THREE.Vector3();
            this.retryAt = 0;
            // Peta sobekan sendiri (sekali putaran leher, tanpa pengulangan tekstur kain)
            this.tearCanvas = document.createElement('canvas');
            this.tearCanvas.width = 1024;
            this.tearCanvas.height = 256;
            this.tearTex = new THREE.CanvasTexture(this.tearCanvas);
            this.tearTex.flipY = false;
            this.tearTex.wrapS = THREE.RepeatWrapping;
            this.tearTex.anisotropy = 4;
            this.uniforms.tearMap.value = this.tearTex;
            this.updateTears();
            this.sim = null;
        }

        /** Simulasi juntai belakang dibuat / diperbarui / dilepas mengikuti bentuk syal terbaru. */
        syncSim() {
            const G = this.dynSpec;
            if (!G) {
                if (this.sim) { this.mesh.remove(this.sim.mesh); this.sim.dispose(); this.sim = null; }
                return;
            }
            if (!this.sim) {
                this.sim = new ScarfTail(this, G);
                this.mesh.add(this.sim.mesh);
            } else {
                this.sim.setParams(ScarfTail.simParams(this.p, G));
            }
            this.sim.restDirty = true;
            this.sim.needsReset = true;
        }

        /**
         * Tulis posisi juntai (hasil simulasi kain) ke cangkang syal: tebal, lipatan, tepi & sobekan ikut,
         * jadi juntai tetap SATU kain dengan syal. Titik juntai di-skin ke satu tulang punggung, posisinya
         * ditulis dalam ruang ikat tulang itu sehingga GPU menaruhnya tepat di posisi simulasi.
         */
        updateDynamic() {
            const G = this.dynSpec, sim = this.sim;
            if (!G || !sim || !sim.drape || !this.skinned || sim.nx !== G.nc || sim.ny !== G.nr) return;
            if (!G.Linv) {
                G.Linv = new THREE.Matrix4(); G.Mb = new THREE.Matrix4();
                G.outW = new Float32Array(G.nc * G.nr * 3); G.inW = new Float32Array(G.nc * G.nr * 3); G.nW = new Float32Array(G.nc * G.nr * 3);
            }
            const sk = this.mainMesh.skeleton;
            G.Mb.multiplyMatrices(sk.bones[G.bone].matrixWorld, sk.boneInverses[G.bone]);
            G.Linv.copy(G.Mb).invert().premultiply(G.bindInv);
            const P = sim.pos, nc = G.nc, nr = G.nr, ws = this.worldScale || 1, me = G.Mb.elements;
            const at = (r, c) => (Math.max(0, Math.min(nr - 1, r)) * nc + Math.max(0, Math.min(nc - 1, c))) * 3;
            const O = G.outW, I = G.inW, N = G.nW;
            // 1. normal permukaan dasar dari simulasi (arah keluar = searah normal pose istirahat)
            for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
                const q3 = (r * nc + c) * 3;
                const a1 = at(r, c + 1), a0 = at(r, c - 1), b1 = at(r + 1, c), b0 = at(r - 1, c);
                const ux = P[a1] - P[a0], uy = P[a1 + 1] - P[a0 + 1], uz = P[a1 + 2] - P[a0 + 2];
                const vx = P[b1] - P[b0], vy = P[b1 + 1] - P[b0 + 1], vz = P[b1 + 2] - P[b0 + 2];
                let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                const l = Math.hypot(nx, ny, nz) || 1;
                nx /= l; ny /= l; nz /= l;
                const bx = G.nb[q3], by = G.nb[q3 + 1], bz = G.nb[q3 + 2];
                if (nx * (me[0] * bx + me[4] * by + me[8] * bz) + ny * (me[1] * bx + me[5] * by + me[9] * bz) + nz * (me[2] * bx + me[6] * by + me[10] * bz) < 0) { nx = -nx; ny = -ny; nz = -nz; }
                const q = q3 / 3, o = G.oOut[q] * ws, ii = G.oIn[q] * ws;
                O[q3] = P[q3] + nx * o; O[q3 + 1] = P[q3 + 1] + ny * o; O[q3 + 2] = P[q3 + 2] + nz * o;
                I[q3] = P[q3] + nx * ii; I[q3 + 1] = P[q3 + 1] + ny * ii; I[q3 + 2] = P[q3 + 2] + nz * ii;
                N[q3] = nx; N[q3 + 1] = ny; N[q3 + 2] = nz;
            }
            // 2. titik juntai ditulis ke geometry (dunia -> ruang ikat tulang punggung)
            const geo = this.skinned.geometry, pArr = geo.attributes.position.array, nArr = geo.attributes.normal.array, L = G.Linv;
            const put = (vi, x, y, z) => { _v1.set(x, y, z).applyMatrix4(L); pArr[vi * 3] = _v1.x; pArr[vi * 3 + 1] = _v1.y; pArr[vi * 3 + 2] = _v1.z; };
            const putN = (vi, x, y, z) => { _v1.set(x, y, z).transformDirection(L); nArr[vi * 3] = _v1.x; nArr[vi * 3 + 1] = _v1.y; nArr[vi * 3 + 2] = _v1.z; };
            for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
                const q = r * nc + c;
                if (G.pinned[q]) continue;
                const q3 = q * 3, j = G.j0 + r, i = G.idxCols[c];
                // normal sisi luar (ikut lipatan) dari grid sisi luar
                const a1 = at(r, c + 1), a0 = at(r, c - 1), b1 = at(r + 1, c), b0 = at(r - 1, c);
                const ux = O[a1] - O[a0], uy = O[a1 + 1] - O[a0 + 1], uz = O[a1 + 2] - O[a0 + 2];
                const vx = O[b1] - O[b0], vy = O[b1 + 1] - O[b0 + 1], vz = O[b1 + 2] - O[b0 + 2];
                let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                if (nx * N[q3] + ny * N[q3 + 1] + nz * N[q3 + 2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
                const cols = i === 0 ? [0, G.COLS] : [i];
                for (let t = 0; t < cols.length; t++) {
                    const k = j * G.nxv + cols[t];
                    put(k, O[q3], O[q3 + 1], O[q3 + 2]); putN(k, nx, ny, nz);
                    put(G.nG + k, I[q3], I[q3 + 1], I[q3 + 2]); putN(G.nG + k, -nx, -ny, -nz);
                    if (j === G.ROWS) {
                        const p3 = at(r - 1, c);
                        const dx = O[q3] - O[p3], dy = O[q3 + 1] - O[p3 + 1], dz = O[q3 + 2] - O[p3 + 2];
                        put(G.rimBot + cols[t], O[q3], O[q3 + 1], O[q3 + 2]); putN(G.rimBot + cols[t], dx, dy, dz);
                        put(G.rimBot + G.nxv + cols[t], I[q3], I[q3 + 1], I[q3 + 2]); putN(G.rimBot + G.nxv + cols[t], dx, dy, dz);
                    }
                }
            }
            geo.attributes.position.needsUpdate = true;
            geo.attributes.normal.needsUpdate = true;
        }

        updateTears() {
            const amt = scarfTearAmount(this.p);
            const key = (this.p.seed | 0) + '|' + amt.toFixed(3);
            if (key === this.tearKey) return;
            this.tearKey = key;
            buildScarfTears(this.tearCanvas, this.p.seed | 0, amt);
            this.tearTex.needsUpdate = true;
        }

        // Tidak ada simulasi kain bebas
        buildGeometry() { this.geometry = new THREE.BufferGeometry(); }
        updateAlive() { this.alive = null; }
        computeRest() { }

        buildMesh() {
            this.material = new THREE.MeshStandardMaterial({
                map: this.texture,
                normalMap: this.normalTexture,
                normalScale: new THREE.Vector2(0.8, 0.8),
                color: 0xffffff,
                vertexColors: true,
                roughness: 0.93,
                metalness: 0.0,
                skinning: true,
                side: THREE.DoubleSide, // tepi sobekan memperlihatkan tebal kain (sisi dalam gelap)
                alphaTest: 0.5          // potongan manual (kuas Potong)
            });
            this.uniforms = { uSway: { value: new THREE.Vector3() }, uFlutter: { value: 0 }, uTime: { value: 0 }, tearMap: { value: null } };
            const U = this.uniforms;
            const tearVert = (vs) => vs
                .replace('#include <common>', '#include <common>\nattribute vec2 aTearUv;\nvarying vec2 vTearUv;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvTearUv = aTearUv;');
            this.material.onBeforeCompile = (shader) => {
                Object.assign(shader.uniforms, U);
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', '#include <common>\nuniform sampler2D tearMap;\nvarying vec2 vTearUv;')
                    .replace('#include <map_fragment>', `#include <map_fragment>
	{
		// sobekan alami: kain hilang di robekan, tepinya menggelap; sisi belakang (tebal kain) lebih gelap
		vec4 tearS = texture2D(tearMap, vTearUv);
		if (tearS.a < 0.5) discard;
		diffuseColor.rgb *= tearS.r;
		if (!gl_FrontFacing) diffuseColor.rgb *= 0.45;
	}`);
                shader.vertexShader = tearVert(shader.vertexShader)
                    .replace('#include <common>', '#include <common>\nattribute vec2 aSway;\nattribute vec3 aOut;\nuniform vec3 uSway;\nuniform float uFlutter;\nuniform float uTime;')
                    .replace('#include <skinning_vertex>', `#include <skinning_vertex>
	{
	#ifdef USE_SKINNING
		vec3 swOut = normalize((skinMatrix * vec4(aOut, 0.0)).xyz);
	#else
		vec3 swOut = aOut;
	#endif
		// Ujung bawah tertiup angin & tertinggal saat badan bergerak, tapi tidak pernah masuk ke tubuh
		vec3 sw = uSway * aSway.x * (0.8 + 0.2 * sin(uTime * 2.3 + aSway.y));
		float swIn = dot(sw, swOut);
		if (swIn < 0.0) sw -= swOut * swIn;
		sw += swOut * uFlutter * aSway.x * (0.5 + 0.5 * sin(uTime * 6.5 + aSway.y * 3.0));
		transformed += sw;
	}`);
            };
            this.material.customProgramCacheKey = () => 'pandoraScarfShell2';
            // Bayangan ikut sobek
            this.depthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, skinning: true, map: this.texture, alphaTest: 0.5 });
            this.depthMaterial.onBeforeCompile = (shader) => {
                shader.uniforms.tearMap = U.tearMap;
                shader.vertexShader = tearVert(shader.vertexShader);
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', '#include <common>\nuniform sampler2D tearMap;\nvarying vec2 vTearUv;')
                    .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n\tif (texture2D(tearMap, vTearUv).a < 0.5) discard;');
            };
            this.depthMaterial.customProgramCacheKey = () => 'pandoraScarfDepth1';
            const group = new THREE.Group();
            group.name = 'ClothScarf_' + (this.att.id || '');
            group.userData.isClothCape = true;
            group.userData.cloth = this;
            const self = this;
            const baseUpdate = group.updateMatrixWorld;
            group.updateMatrixWorld = function (force) {
                baseUpdate.call(this, force);
                self.tick();
            };
            this.mesh = group;
            this.skinned = null;
        }

        tick() {
            const now = performance.now() / 1000;
            const gap = now - this.lastTime;
            if (gap < 0.004) return;
            this.lastTime = now;
            if (!this.mesh.parent || !this.isShown()) return;
            const root = this.findRoot();
            // Jubah dipasang / dilepas / diubah: syal dibangun ulang supaya tetap menumpuk di atas kerahnya
            if (now - (this.capeCheckAt || 0) > 1) {
                this.capeCheckAt = now;
                const ci = capeUnder(root);
                if ((ci ? ci.thW.toFixed(3) + '|' + ci.yTop.toFixed(3) : '') !== this.capeSig) this.shellDirty = true;
                else if (ci && this.capeInfo) this.capeInfo.cloth = ci.cloth; // jubah dibuat ulang dengan ukuran sama
            }
            if (!this.skinned || this.shellRoot !== root || this.shellDirty) {
                if (now < this.retryAt) return;
                if (!this.rebuildShell(root)) { this.retryAt = now + 0.5; return; }
            }
            this.updateSway(Math.min(gap, 1 / 20));
            this.updateDynamic();
        }

        /** Bangun (ulang) cangkang syal dari data tubuh. false = tubuh belum siap. */
        rebuildShell(root) {
            const found = getBodyData(root);
            if (!found) return false;
            const { data, main } = found;
            this.capeInfo = capeUnder(root);
            this.capeSig = this.capeInfo ? this.capeInfo.thW.toFixed(3) + '|' + this.capeInfo.yTop.toFixed(3) : '';
            const geo = this.buildShellGeometry(data, main);
            if (!geo) return false;
            if (!this.skinned) {
                const sm = new THREE.SkinnedMesh(geo, this.material);
                sm.name = 'ScarfShell_' + (this.att.id || '');
                sm.frustumCulled = false; // bounding box pose ikat tidak berlaku setelah skinning
                sm.castShadow = true;
                sm.receiveShadow = true;
                sm.customDepthMaterial = this.depthMaterial;
                sm.userData.isClothCape = true;
                sm.userData.cloth = this;
                this.mesh.add(sm);
                this.skinned = sm;
            } else {
                const old = this.skinned.geometry;
                this.skinned.geometry = geo;
                if (old !== geo) old.dispose();
            }
            this.skinned.bind(main.skeleton, main.bindMatrix);
            this.geometry = geo;
            this.shellRoot = root;
            this.shellDirty = false;
            this.bodyData = data;
            this.mainMesh = main;
            this.neckPrev = null;
            this.sway.set(0, 0, 0);
            this.swayVel.set(0, 0, 0);
            // satuan tubuh -> meter dunia (pinggul -> leher = 0.5 satuan)
            this.resolveBones();
            const b = this.bones;
            this.worldScale = b && b.Neck && b.Hips ? Math.max(0.05, b.Neck.getWorldPosition(_v1).distanceTo(b.Hips.getWorldPosition(_v2)) / 0.5) : 1;
            this.syncSim();
            return true;
        }

        /**
         * Profil tiap kolom (tepi atas -> ujung bawah) dari kontur yang sudah ditelusuri.
         * R0 baris = syal biasa (menempel kontur); RE baris tambahan = "Juntai Belakang": syal yang sama
         * memanjang dari ujung bawahnya, tergantung di punggung (digerakkan simulasi kain, lihat ScarfTail).
         * Hasil: { cols: titik (x, y, z) koordinat badan per kolom (R0 + RE + 1 baris), meta: { L0, E } }.
         */
        profiles(B, R0, RE) {
            const P = this.p;
            const COLS = SHELL.COLS, ROWS = R0 + RE;
            const g = { x: 0, y: 0, z: 0 };
            const meta = new Array(COLS);
            const yTop = P.offsetUp;
            const wf = Math.max(0, Math.min(1, P.width));
            const xCap = B.halfShoulder * (0.5 + 0.55 * wf); // batas samping (tidak sampai menutupi lengan)
            const rh = Fabric.rng((P.seed || 1) * 17 + 3);
            const hemPh = [rh() * 6.28, rh() * 6.28, rh() * 6.28];
            const out = new Array(COLS);
            for (let i = 0; i < COLS; i++) {
                const W = B.walks[i];
                if (!W || W.r.length < 4) { out[i] = null; continue; }
                const n = W.r.length;
                const th = W.th, sx = Math.sin(th), sz = Math.cos(th);
                const front = Math.max(0, -sz);
                // Tepi atas: di bawah "Tinggi di Leher", masuk tepat ke lekuk di bawah dagu
                const top = findTopOnWalk(W, yTop);
                if (!top) { out[i] = null; continue; }
                const { kT, sT } = top;
                // Ujung bawah: sepanjang kontur, depan lebih panjang (juntai V), sedikit tidak rata seperti
                // kain sungguhan; berhenti di batas bahu. ("Juntai Belakang" = ekor kain fisika, lihat ScarfTail)
                const hemN = 0.5 + 0.22 * Math.sin(th * 2 + hemPh[0]) + 0.16 * Math.sin(th * 3 + hemPh[1]) + 0.12 * Math.sin(th * 5 + hemPh[2]);
                // sobek: kain sedikit lebih panjang supaya rumbainya tetap menutupi
                // "Turun di Lengan": sisi syal turun melewati bahu ke sisi luar lengan atas (hanya menutupi bagian
                // atas/luar lengan, tidak melingkari lengan; ikut bobot tulang lengan sehingga ikut gerak lengan)
                const sideW = smoothstep(0.55, 0.95, Math.abs(sx));
                const sideExtra = P.sideDrop * sideW;
                const L = (P.length + P.frontDrop * front * front + sideExtra) * (0.9 + 0.2 * hemN) * (1 + 0.35 * scarfTearAmount(P));
                const xCapCol = xCap + sideExtra;
                let sH = sT + L, minY = Infinity;
                for (let k = kT; k < n; k++) {
                    const x = W.r[k] * sx;
                    if (W.s[k] - sT >= L) break;
                    // kontur melompat (keluar domain, lanjut di bawah lengan): berhenti, jangan membungkus lengan
                    if (k > kT && W.s[k] - W.s[k - 1] > 0.02) { sH = W.s[k - 1]; break; }
                    if (Math.abs(x) > xCapCol || W.y[k] > minY + 0.015) { sH = W.s[k]; break; }
                    minY = Math.min(minY, W.y[k]);
                    if (k === n - 1) sH = W.s[k];
                }
                sH = Math.max(sH, sT + 0.02);
                const L0 = sH - sT;
                // juntai belakang: penuh di tengah punggung, memendek halus ke arah bahu (ujung bentuk U)
                const E = RE ? P.backDrop * smoothstep(0, 0.9, sz) : 0;
                // ambil ulang R0 + 1 titik berjarak rata sepanjang kontur
                const col = new Float32Array((ROWS + 1) * 3);
                let k = Math.max(0, kT - 1);
                for (let j = 0; j <= R0; j++) {
                    const s = sT + L0 * (j / R0);
                    while (k < n - 2 && W.s[k + 1] < s) k++;
                    const f = Math.max(0, Math.min(1, (s - W.s[k]) / ((W.s[k + 1] - W.s[k]) || 1e-6)));
                    const r = W.r[k] + (W.r[k + 1] - W.r[k]) * f, y = W.y[k] + (W.y[k + 1] - W.y[k]) * f;
                    col[j * 3] = r * sx; col[j * 3 + 1] = y; col[j * 3 + 2] = r * sz;
                }
                if (RE) {
                    // Juntai: jatuh dari ujung bawah syal, sedikit menjauh dari badan, menumpu di atas punggung
                    // (bentuk awal simulasi; tidak pernah masuk ke tubuh)
                    let x = col[R0 * 3], y = col[R0 * 3 + 1], z = col[R0 * 3 + 2], acc = 0, m = 1;
                    const dl = Math.hypot(sx * 0.06, 1, sz * 0.06), st = 0.006;
                    const ddx = sx * 0.06 / dl, ddy = -1 / dl, ddz = sz * 0.06 / dl;
                    while (m <= RE) {
                        if (E <= 1e-6) { col[(R0 + m) * 3] = x; col[(R0 + m) * 3 + 1] = y; col[(R0 + m) * 3 + 2] = z; m++; continue; }
                        x += ddx * st; y += ddy * st; z += ddz * st;
                        if (y > SHELL.Y0 + 0.02 && Math.abs(x) < SHELL.D - 0.02 && Math.abs(z) < SHELL.D - 0.02) {
                            const d = sdfAt(B, x, y, z) - SHELL.margin - 0.004;
                            if (d < 0) { sdfGrad(B, x, y, z, g); x -= g.x * d; y -= g.y * d; z -= g.z * d; }
                        }
                        acc += st;
                        while (m <= RE && acc >= E * (m / RE) - 1e-9) { col[(R0 + m) * 3] = x; col[(R0 + m) * 3 + 1] = y; col[(R0 + m) * 3 + 2] = z; m++; }
                    }
                }
                out[i] = col;
                meta[i] = { L0, E };
            }
            // kolom gagal: ambil dari tetangga terdekat yang berhasil
            for (let i = 0; i < COLS; i++) {
                if (out[i]) continue;
                for (let d = 1; d < COLS; d++) {
                    const a = out[(i + d) % COLS] ? (i + d) % COLS : (out[(i - d + COLS) % COLS] ? (i - d + COLS) % COLS : -1);
                    if (a >= 0) { out[i] = out[a].slice(); meta[i] = Object.assign({}, meta[a]); break; }
                }
            }
            if (!out[0]) return null;
            return { cols: out, meta };
        }

        buildShellGeometry(B, main) {
            const P = this.p;
            const COLS = SHELL.COLS, R0 = SHELL.ROWS;
            // baris tambahan untuk juntai belakang (~3.5 cm per baris)
            const RE = P.backDrop > 0.005 ? Math.max(3, Math.min(32, Math.ceil(P.backDrop / 0.035))) : 0;
            const ROWS = R0 + RE;
            const prof = this.profiles(B, R0, RE);
            if (!prof) return null;
            const cols = prof.cols, meta = prof.meta;
            const nxv = COLS + 1, nyv = ROWS + 1, nG = nxv * nyv;
            // vF: posisi di syal (0 tepi atas, 1 ujung bawah syal biasa, >1 = juntai); vT: 0..1 sepanjang kolom
            const vF = new Float32Array(nG), vT = new Float32Array(nG);
            for (let i = 0; i < nxv; i++) {
                const mt = meta[i % COLS];
                for (let j = 0; j < nyv; j++) {
                    const s = j <= R0 ? mt.L0 * (j / R0) : mt.L0 + mt.E * ((j - R0) / RE);
                    vF[j * nxv + i] = s / Math.max(1e-4, mt.L0);
                    vT[j * nxv + i] = s / Math.max(1e-4, mt.L0 + mt.E);
                }
            }
            const base = new Float32Array(nG * 3), nrm = new Float32Array(nG * 3);
            for (let i = 0; i < nxv; i++) {
                const c = cols[i % COLS];
                for (let j = 0; j < nyv; j++) {
                    const k = (j * nxv + i) * 3;
                    base[k] = c[j * 3]; base[k + 1] = c[j * 3 + 1]; base[k + 2] = c[j * 3 + 2];
                }
            }
            // Permukaan dasar: tempel tepat di jarak `margin`, lalu dihaluskan ke dua arah. Setelah tiap
            // penghalusan titik hanya DIDORONG KELUAR bila masuk ke dalam jarak aman (tidak ditarik masuk),
            // jadi kain halus menumpu di puncak permukaan, tidak mengikuti tangga voxel / kerut kecil kulit.
            const margin = SHELL.margin;
            const tmp = new Float32Array(base.length), g = { x: 0, y: 0, z: 0 };
            const settle = (k, both) => {
                for (let it = 0; it < 4; it++) {
                    const d = sdfAt(B, base[k], base[k + 1], base[k + 2]) - margin;
                    if (!both && d >= 0) break;
                    sdfGrad(B, base[k], base[k + 1], base[k + 2], g);
                    base[k] -= g.x * d; base[k + 1] -= g.y * d; base[k + 2] -= g.z * d;
                }
            };
            for (let j = 0; j <= R0; j++) for (let i = 0; i < COLS; i++) settle((j * nxv + i) * 3, true);
            for (let pass = 0; pass < 6; pass++) {
                for (let j = 0; j < nyv; j++) for (let i = 0; i < COLS; i++) {
                    const k = (j * nxv + i) * 3, l = (j * nxv + (i + COLS - 1) % COLS) * 3, r = (j * nxv + (i + 1) % COLS) * 3;
                    const edge = j === 0 || j === ROWS;
                    const u = (Math.max(0, j - 1) * nxv + i) * 3, d = (Math.min(ROWS, j + 1) * nxv + i) * 3;
                    for (let t = 0; t < 3; t++) {
                        tmp[k + t] = edge
                            ? base[k + t] * 0.5 + (base[l + t] + base[r + t]) * 0.25
                            : base[k + t] * 0.4 + (base[l + t] + base[r + t]) * 0.15 + (base[u + t] + base[d + t]) * 0.15;
                    }
                }
                for (let j = 0; j < nyv; j++) for (let i = 0; i < COLS; i++) {
                    const k = (j * nxv + i) * 3;
                    base[k] = tmp[k]; base[k + 1] = tmp[k + 1]; base[k + 2] = tmp[k + 2];
                    if (j <= R0) settle(k, false);
                }
            }
            // Normal dari permukaan halus itu sendiri (bukan gradien voxel), arahnya keluar dari tubuh
            const P3 = (i, j, t) => base[(j * nxv + ((i + COLS) % COLS)) * 3 + t];
            for (let j = 0; j < nyv; j++) for (let i = 0; i < COLS; i++) {
                const k = (j * nxv + i) * 3;
                const j0 = Math.max(0, j - 1), j1 = Math.min(ROWS, j + 1);
                const ax = P3(i + 1, j, 0) - P3(i - 1, j, 0), ay = P3(i + 1, j, 1) - P3(i - 1, j, 1), az = P3(i + 1, j, 2) - P3(i - 1, j, 2);
                const bx = P3(i, j1, 0) - P3(i, j0, 0), by = P3(i, j1, 1) - P3(i, j0, 1), bz = P3(i, j1, 2) - P3(i, j0, 2);
                let nx_ = ay * bz - az * by, ny_ = az * bx - ax * bz, nz_ = ax * by - ay * bx;
                const l = Math.hypot(nx_, ny_, nz_) || 1;
                nx_ /= l; ny_ /= l; nz_ /= l;
                // arah keluar: dari medan jarak tubuh; juntai yang tergantung: menjauh dari sumbu badan
                if (j <= R0) sdfGrad(B, base[k], base[k + 1], base[k + 2], g);
                else { const th = (i / COLS) * Math.PI * 2; g.x = Math.sin(th); g.y = 0; g.z = Math.cos(th); }
                if (nx_ * g.x + ny_ * g.y + nz_ * g.z < 0) { nx_ = -nx_; ny_ = -ny_; nz_ = -nz_; }
                nrm[k] = nx_; nrm[k + 1] = ny_; nrm[k + 2] = nz_;
            }
            // Di atas jubah: bagian syal yang menindih kerah & bahu jubah diangkat setebal kain jubah,
            // tepi atas di leher (di atas kerah jubah) tetap rapat ke kulit
            const cape = this.capeInfo;
            if (cape) {
                for (let j = 0; j < nyv; j++) for (let i = 0; i < COLS; i++) {
                    const k = (j * nxv + i) * 3;
                    const th = Math.abs(Math.atan2(base[k], base[k + 2]));
                    const lift = 0.01 * smoothstep(cape.thW + 0.3, cape.thW - 0.05, th) * smoothstep(cape.yTop + 0.035, cape.yTop + 0.005, base[k + 1]);
                    base[k] += nrm[k] * lift; base[k + 1] += nrm[k + 1] * lift; base[k + 2] += nrm[k + 2] * lift;
                }
            }
            // kolom terakhir = kolom pertama (sambungan belakang)
            for (let j = 0; j < nyv; j++) {
                const a = (j * nxv) * 3, b = (j * nxv + COLS) * 3;
                for (let t = 0; t < 3; t++) { base[b + t] = base[a + t]; nrm[b + t] = nrm[a + t]; }
            }

            // ---- Lipatan (hanya keluar) & tebal kain ----
            //  - lilitan: 2-3 gulungan kain miring melingkari leher (seperti syal yang dililit)
            //  - juntai: lipatan turun di bahu, tengkuk & dada, tidak sama lebar
            //  - depan: lipatan melengkung U (swag) karena kain menggantung di dada
            //  - volume: kain berlapis sedikit menggembung di tengah, sisi dalam tetap rapat ke tubuh
            const rnd = Fabric.rng((P.seed || 1) * 31 + 7);
            const slack = P.slack, thick = Math.max(0.002, P.thickness || 0.007);
            const nFold = 7 + Math.floor(rnd() * 3);
            const foldAmp = []; for (let q = 0; q < nFold + 2; q++) foldAmp.push(0.5 + rnd() * 0.9);
            const ph = []; for (let q = 0; q < 8; q++) ph.push(rnd() * 6.283);
            const nWrap = 2.2 + rnd() * 0.8;
            const F = new Float32Array(nG), Fmax = new Float32Array(nG), roll = new Float32Array(nG);
            const frac = (x) => x - Math.floor(x);
            for (let j = 0; j < nyv; j++) {
                for (let i = 0; i < nxv; i++) {
                    const v = vF[j * nxv + i];
                    const u = (i % COLS) / COLS, th = u * Math.PI * 2;
                    const a = (th - Math.PI) / (Math.PI / 2); // -1..1 di setengah depan
                    const swagMask = smoothstep(1.0, 0.2, Math.abs(a));
                    // lilitan miring (spiral) di bagian atas: gulungan besar & lembut
                    const qW = v * nWrap + 0.3 * Math.sin(th + ph[0]) + 0.1 * Math.sin(th * 2 + ph[1]);
                    const ridgeW = Math.pow(Math.sin(Math.PI * frac(qW)), 0.7);
                    const ampW = slack * 0.032 * (1 - smoothstep(0.45, 0.85, v)) * (0.7 + 0.3 * Math.sin(th * 2 + ph[3]));
                    // juntai turun (lebar lipatan tidak sama, sedikit menyebar ke bawah)
                    const qG = u * nFold + 0.25 * Math.sin(th * 2 + ph[4]) + 0.08 * Math.sin(th * 3 + ph[5]) + 0.25 * Math.min(v, 1.5) * Math.sin(th * 2 + ph[6]);
                    const fi = ((Math.floor(qG) % nFold) + nFold) % nFold;
                    const ridgeG = Math.pow(Math.sin(Math.PI * frac(qG)), 0.75) * foldAmp[fi];
                    const ampG = slack * 0.026 * smoothstep(0.3, 0.75, v) * (1 - 0.35 * smoothstep(0.85, 1, v));
                    // swag depan: lipatan melengkung U
                    const qs = v * 2.0 - 0.8 * (1 - a * a);
                    const ridgeS = Math.pow(Math.max(0, Math.sin(Math.PI * frac(qs))), 1.1);
                    const ampS = slack * 0.022 * smoothstep(0.25, 0.6, v) * swagMask;
                    // volume kain berlapis
                    const bulk = slack * 0.008 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.15)), 0.7);
                    const k = j * nxv + i;
                    F[k] = bulk + ampW * ridgeW + ampG * ridgeG * (1 - 0.5 * swagMask) + ampS * ridgeS;
                    Fmax[k] = bulk + ampW + ampG * 1.4 * (1 - 0.5 * swagMask) + ampS + 1e-5;
                    // tepi atas sedikit tergulung (tebal & membulat)
                    roll[k] = (0.003 + 0.006 * slack) * Math.exp(-Math.pow((v - 0.03) / 0.07, 2));
                }
            }
            // Haluskan medan lipatan (tanpa kerut kecil / tepi bergerigi): 2x rata-rata tetangga
            const Ft = new Float32Array(nG);
            for (let pass = 0; pass < 1; pass++) {
                for (let j = 0; j < nyv; j++) for (let i = 0; i < COLS; i++) {
                    const k = j * nxv + i;
                    const l = j * nxv + (i + COLS - 1) % COLS, r = j * nxv + (i + 1) % COLS;
                    const u = j > 0 ? k - nxv : k, d = j < ROWS ? k + nxv : k;
                    Ft[k] = F[k] * 0.4 + (F[l] + F[r]) * 0.2 + (F[u] + F[d]) * 0.1;
                }
                for (let j = 0; j < nyv; j++) {
                    for (let i = 0; i < COLS; i++) F[j * nxv + i] = Ft[j * nxv + i];
                    F[j * nxv + COLS] = F[j * nxv];
                }
            }

            // ---- Bobot tulang dari kulit di bawahnya (dihaluskan antar tetangga) ----
            const nb = B.nb;
            const W = new Float32Array(nG * nb);
            for (let i = 0; i < nxv; i++) for (let j = 0; j < nyv; j++) {
                const k = j * nxv + i, k3 = k * 3;
                let tot = 0;
                const add = (rad, sig) => eachSkinNear(B, base[k3], base[k3 + 1], base[k3 + 2], rad, (qv, d2) => {
                    const w = Math.exp(-d2 / (2 * sig * sig));
                    for (let t = 0; t < 4; t++) { const bw = B.VBW[qv * 4 + t]; if (bw) { W[k * nb + B.VBI[qv * 4 + t]] += w * bw; tot += w * bw; } }
                });
                add(0.03, 0.012);
                if (tot < 1e-6) add(0.08, 0.03);
                if (tot < 1e-6) W[k * nb + B.boneIndex.Neck] = 1;
            }
            const W2 = new Float32Array(W.length);
            for (let j = 0; j < nyv; j++) for (let i = 0; i < nxv; i++) {
                const k = j * nxv + i;
                const nbrs = [k, j * nxv + (i + COLS - 1) % COLS, j * nxv + (i + 1) % COLS];
                if (j > 0) nbrs.push(k - nxv);
                if (j < ROWS) nbrs.push(k + nxv);
                nbrs.forEach((q, idx) => {
                    let s = 0; for (let b = 0; b < nb; b++) s += W[q * nb + b];
                    const f = (idx === 0 ? 2 : 1) / (s || 1);
                    for (let b = 0; b < nb; b++) W2[k * nb + b] += W[q * nb + b] * f;
                });
            }
            const skinIdx = new Uint16Array(nG * 4), skinW = new Float32Array(nG * 4);
            for (let k = 0; k < nG; k++) {
                const top = [];
                for (let b = 0; b < nb; b++) { const w = W2[k * nb + b]; if (w > 0) top.push([w, b]); }
                top.sort((x, y) => y[0] - x[0]);
                let s = 0;
                for (let t = 0; t < 4 && t < top.length; t++) s += top[t][0];
                for (let t = 0; t < 4; t++) {
                    if (t < top.length && s > 0) { skinIdx[k * 4 + t] = top[t][1]; skinW[k * 4 + t] = top[t][0] / s; }
                }
            }
            // seam: kolom terakhir = kolom pertama
            for (let j = 0; j < nyv; j++) for (let t = 0; t < 4; t++) {
                skinIdx[(j * nxv + COLS) * 4 + t] = skinIdx[(j * nxv) * 4 + t];
                skinW[(j * nxv + COLS) * 4 + t] = skinW[(j * nxv) * 4 + t];
            }

            // ---- Permukaan luar & dalam (koordinat badan, satuan tubuh) ----
            const outer = new Float32Array(nG * 3), inner = new Float32Array(nG * 3);
            const dOutA = new Float32Array(nG), dInA = new Float32Array(nG);
            for (let j = 0; j < nyv; j++) {
                for (let i = 0; i < nxv; i++) {
                    const k = j * nxv + i, k3 = k * 3;
                    // sisi dalam: rapat di leher (atas); ke bawah mengikuti lipatan supaya tepi bawah tetap tipis
                    const wIn = smoothstep(0.06, 0.3, vF[k]) * 0.55;
                    const dOut = F[k] + thick + roll[k], dIn = F[k] * wIn;
                    dOutA[k] = dOut; dInA[k] = dIn;
                // (sisi dalam tidak pernah lebih jauh dari sisi luar dikurangi tebal kain)
                    for (let t = 0; t < 3; t++) {
                        outer[k3 + t] = base[k3 + t] + nrm[k3 + t] * dOut;
                        inner[k3 + t] = base[k3 + t] + nrm[k3 + t] * dIn;
                    }
                }
            }

            // ---- Juntai belakang: bagian syal yang memanjang digerakkan simulasi kain (lihat ScarfTail) ----
            this.dynSpec = null;
            const dynVert = new Uint8Array(nG);
            if (RE) {
                const dynCol = new Uint8Array(COLS);
                for (let i = 0; i < COLS; i++) dynCol[i] = meta[i].E > 1e-4 ? 1 : 0;
                let start = -1;
                for (let i = 0; i < COLS; i++) if (dynCol[i] && !dynCol[(i + COLS - 1) % COLS]) { start = i; break; }
                const idxCols = [];
                if (start >= 0) for (let q = 0; q < COLS && dynCol[(start + q) % COLS]; q++) idxCols.push((start + q) % COLS);
                const bi = B.boneIndex;
                const bone = bi.Spine2 !== undefined ? bi.Spine2 : (bi.Spine1 !== undefined ? bi.Spine1 : bi.Neck);
                if (idxCols.length >= 5) {
                    const jPin = Math.floor(R0 * 0.85), j0 = jPin - 2, nc = idxCols.length, nr = ROWS - j0 + 1, nS = nc * nr;
                    const G = {
                        idxCols, j0, jPin, nc, nr, bone, R0, ROWS, COLS, nxv, nG,
                        restF: new Float32Array(nS * 3), pinned: new Uint8Array(nS), hold: new Float32Array(nS),
                        skinIdx: new Uint16Array(nS * 4), skinW: new Float32Array(nS * 4),
                        oOut: new Float32Array(nS), oIn: new Float32Array(nS), nb: new Float32Array(nS * 3),
                        off: SHELL.margin + 0.002,
                        bindInv: new THREE.Matrix4().copy(main.bindMatrix).invert()
                    };
                    const Rr = B.right, Uu = B.up, Bk = B.back;
                    for (let r = 0; r < nr; r++) for (let cc = 0; cc < nc; cc++) {
                        const j = j0 + r, i = idxCols[cc], k = j * nxv + i, q = r * nc + cc;
                        for (let t = 0; t < 3; t++) G.restF[q * 3 + t] = base[k * 3 + t];
                        G.pinned[q] = j <= jPin ? 1 : 0;
                        // ingatan bentuk: bawah syal biasa tetap berbentuk, juntainya bebas berkibar
                        G.hold[q] = j <= jPin ? 0 : 0.45 * (1 - smoothstep(jPin, R0 + 1.5, j));
                        const ks = j <= R0 ? k : R0 * nxv + i;
                        for (let t = 0; t < 4; t++) { G.skinIdx[q * 4 + t] = skinIdx[ks * 4 + t]; G.skinW[q * 4 + t] = skinW[ks * 4 + t]; }
                        G.oOut[q] = dOutA[k]; G.oIn[q] = dInA[k];
                        const nx_ = nrm[k * 3], ny_ = nrm[k * 3 + 1], nz_ = nrm[k * 3 + 2];
                        G.nb[q * 3] = Rr.x * nx_ + Uu.x * ny_ + Bk.x * nz_;
                        G.nb[q * 3 + 1] = Rr.y * nx_ + Uu.y * ny_ + Bk.y * nz_;
                        G.nb[q * 3 + 2] = Rr.z * nx_ + Uu.z * ny_ + Bk.z * nz_;
                        if (!G.pinned[q]) dynVert[k] = 1;
                    }
                    // titik juntai: satu tulang punggung; posisinya ditulis ulang tiap frame dari simulasi
                    for (let j = 0; j < nyv; j++) dynVert[j * nxv + COLS] = dynVert[j * nxv];
                    for (let k = 0; k < nG; k++) {
                        if (!dynVert[k]) continue;
                        skinIdx[k * 4] = bone; skinW[k * 4] = 1;
                        for (let t = 1; t < 4; t++) { skinIdx[k * 4 + t] = 0; skinW[k * 4 + t] = 0; }
                    }
                    this.dynSpec = G;
                }
            }

            // ---- Susun geometry: luar, dalam, tepi atas, tepi bawah ----
            const nV = nG * 2 + nxv * 4;
            const pos = new Float32Array(nV * 3), nor = new Float32Array(nV * 3), uv = new Float32Array(nV * 2), col = new Float32Array(nV * 3);
            const aSway = new Float32Array(nV * 2), aOut = new Float32Array(nV * 3);
            const sIdx = new Uint16Array(nV * 4), sW = new Float32Array(nV * 4);
            const tUv = new Float32Array(nV * 2);
            const repU = 3;
            const index = [];
            const S = B.S, Cb = B.C, Rr = B.right, Uu = B.up, Bk = B.back;
            _inv.copy(main.bindMatrix).invert();
            const toLocal = (x, y, z, out, o) => {
                _v1.copy(Cb).addScaledVector(Rr, x * S).addScaledVector(Uu, y * S).addScaledVector(Bk, z * S).applyMatrix4(_inv);
                out[o] = _v1.x; out[o + 1] = _v1.y; out[o + 2] = _v1.z;
            };
            const dirLocal = (x, y, z, out, o) => {
                _v1.set(0, 0, 0).addScaledVector(Rr, x).addScaledVector(Uu, y).addScaledVector(Bk, z).transformDirection(_inv);
                out[o] = _v1.x; out[o + 1] = _v1.y; out[o + 2] = _v1.z;
            };
            const rows = [];
            const putVertex = (vi, src, k, uu, vv, shade, swayW) => {
                const k3 = k * 3;
                toLocal(src[k3], src[k3 + 1], src[k3 + 2], pos, vi * 3);
                dirLocal(nrm[k3], nrm[k3 + 1], nrm[k3 + 2], aOut, vi * 3);
                uv[vi * 2] = uu; uv[vi * 2 + 1] = vv;
                col[vi * 3] = col[vi * 3 + 1] = col[vi * 3 + 2] = shade;
                aSway[vi * 2] = swayW; aSway[vi * 2 + 1] = (k % nxv) / COLS * 6.283 * 3;
                for (let t = 0; t < 4; t++) { sIdx[vi * 4 + t] = skinIdx[k * 4 + t]; sW[vi * 4 + t] = skinW[k * 4 + t]; }
            };
            const swayOf = (j, i) => {
                if (dynVert[j * nxv + i]) return 0; // juntai: digerakkan simulasi kain
                const v = Math.min(1, vF[j * nxv + i]), th = (i % COLS) / COLS * Math.PI * 2;
                return Math.pow(smoothstep(0.3, 1, v), 1.3) * (0.55 + 0.45 * Math.max(0, -Math.cos(th)));
            };
            // luar
            for (let j = 0; j < nyv; j++) for (let i = 0; i < nxv; i++) {
                const k = j * nxv + i;
                const ao = 0.5 + 0.5 * Math.pow(Math.min(1, F[k] / Fmax[k]), 0.7);
                const under = 1 - 0.25 * Math.exp(-Math.pow((vF[k] - 0.11) / 0.05, 2)); // bayangan di bawah gulungan
                putVertex(k, outer, k, (i / COLS) * repU, 1 - vT[k] * 0.92, ao * under, swayOf(j, i));
            }
            // dalam
            for (let j = 0; j < nyv; j++) for (let i = 0; i < nxv; i++) {
                const k = j * nxv + i;
                putVertex(nG + k, inner, k, (i / COLS) * repU, 1 - vT[k] * 0.92, 0.42, swayOf(j, i));
            }
            // tepi atas (luar -> dalam) & tepi bawah
            const rimTop = nG * 2, rimBot = nG * 2 + nxv * 2;
            for (let i = 0; i < nxv; i++) {
                const kt = i, kb = ROWS * nxv + i;
                putVertex(rimTop + i, outer, kt, (i / COLS) * repU, 1, 0.7, 0);
                putVertex(rimTop + nxv + i, inner, kt, (i / COLS) * repU, 0.985, 0.45, 0);
                putVertex(rimBot + i, outer, kb, (i / COLS) * repU, 0.08, 0.55, swayOf(ROWS, i));
                putVertex(rimBot + nxv + i, inner, kb, (i / COLS) * repU, 0.065, 0.4, swayOf(ROWS, i));
            }
            // koordinat peta sobekan: sekali putaran leher (u), tepi atas -> ujung bawah (v)
            for (let j = 0; j < nyv; j++) for (let i = 0; i < nxv; i++) {
                const k = j * nxv + i;
                tUv[k * 2] = tUv[(nG + k) * 2] = i / COLS;
                tUv[k * 2 + 1] = tUv[(nG + k) * 2 + 1] = vT[k];
            }
            for (let i = 0; i < nxv; i++) {
                [[rimTop + i, 0.002], [rimTop + nxv + i, 0.002], [rimBot + i, 0.998], [rimBot + nxv + i, 0.998]].forEach(([vi, tv]) => {
                    tUv[vi * 2] = i / COLS; tUv[vi * 2 + 1] = tv;
                });
            }
            // Segitiga: arah depan tiap lembar (luar, dalam, tepi) ditentukan SEKALI dari suara mayoritas
            // terhadap normal yang diharapkan, supaya seluruh lembar konsisten (tanpa segitiga terbalik/bolong).
            const sheet = (quads, expect) => {
                let vote = 0;
                quads.forEach(([a, b, c], qi) => {
                    const pa = a * 3, pb = b * 3, pc = c * 3;
                    const ux = pos[pb] - pos[pa], uy = pos[pb + 1] - pos[pa + 1], uz = pos[pb + 2] - pos[pa + 2];
                    const wx = pos[pc] - pos[pa], wy = pos[pc + 1] - pos[pa + 1], wz = pos[pc + 2] - pos[pa + 2];
                    const e = expect(qi);
                    vote += (uy * wz - uz * wy) * e[0] + (uz * wx - ux * wz) * e[1] + (ux * wy - uy * wx) * e[2];
                });
                quads.forEach(([a, b, c, d]) => {
                    if (vote >= 0) index.push(a, b, c, b, d, c);
                    else index.push(a, c, b, b, c, d);
                });
            };
            const ex = [0, 0, 0];
            const qOut = [], qIn = [], qTop = [], qBot = [];
            for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
                const a = j * nxv + i;
                qOut.push([a, a + 1, a + nxv, a + nxv + 1]);
                qIn.push([nG + a, nG + a + 1, nG + a + nxv, nG + a + nxv + 1]);
            }
            for (let i = 0; i < COLS; i++) {
                qTop.push([rimTop + i, rimTop + i + 1, rimTop + nxv + i, rimTop + nxv + i + 1]);
                qBot.push([rimBot + i, rimBot + i + 1, rimBot + nxv + i, rimBot + nxv + i + 1]);
            }
            const nrmOf = (vi, sign) => { ex[0] = aOut[vi * 3] * sign; ex[1] = aOut[vi * 3 + 1] * sign; ex[2] = aOut[vi * 3 + 2] * sign; return ex; };
            // arah keluar tepi = dari baris dalam syal menuju baris tepi
            const edgeDir = (kFrom, kTo) => {
                ex[0] = pos[kTo * 3] - pos[kFrom * 3]; ex[1] = pos[kTo * 3 + 1] - pos[kFrom * 3 + 1]; ex[2] = pos[kTo * 3 + 2] - pos[kFrom * 3 + 2];
                return ex;
            };
            sheet(qOut, (qi) => nrmOf(qOut[qi][0], 1));
            sheet(qIn, (qi) => nrmOf(qIn[qi][0], -1));
            sheet(qTop, (i) => edgeDir(nxv + i, i));
            sheet(qBot, (i) => edgeDir((ROWS - 1) * nxv + i, ROWS * nxv + i));

            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
            geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
            geo.setAttribute('skinIndex', new THREE.BufferAttribute(sIdx, 4));
            geo.setAttribute('skinWeight', new THREE.BufferAttribute(sW, 4));
            geo.setAttribute('aSway', new THREE.BufferAttribute(aSway, 2));
            geo.setAttribute('aOut', new THREE.BufferAttribute(aOut, 3));
            geo.setAttribute('aTearUv', new THREE.BufferAttribute(tUv, 2));
            geo.setIndex(index);
            geo.computeVertexNormals();
            // normal halus melintasi sambungan belakang (tanpa garis)
            const nA = geo.attributes.normal.array;
            const mergeSeam = (a, b) => {
                for (let t = 0; t < 3; t++) { const m = (nA[a * 3 + t] + nA[b * 3 + t]) * 0.5; nA[a * 3 + t] = nA[b * 3 + t] = m; }
            };
            for (let j = 0; j < nyv; j++) { mergeSeam(j * nxv, j * nxv + COLS); mergeSeam(nG + j * nxv, nG + j * nxv + COLS); }
            for (let r = 0; r < 4; r++) mergeSeam(rimTop + r * nxv, rimTop + r * nxv + COLS);
            geo.computeBoundingSphere();
            if (this.dynSpec) {
                this.dynSpec.rimBot = rimBot;
                geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
                geo.attributes.normal.setUsage(THREE.DynamicDrawUsage);
            }
            return geo;
        }

        updateSway(dt) {
            const P = this.p, sm = this.skinned;
            this.time += dt;
            this.resolveBones();
            const neck = this.bones && this.bones.Neck;
            const s = this.worldScale || 1;
            let acc = _v2.set(0, 0, 0);
            if (neck) {
                neck.getWorldPosition(_v1);
                if (this.neckPrev) {
                    _v3.subVectors(_v1, this.neckPrev).divideScalar(dt);
                    acc.subVectors(_v3, this.neckVel).divideScalar(dt);
                    if (acc.length() > 80) acc.setLength(80);
                    this.neckVel.lerp(_v3, 0.5);
                } else this.neckPrev = new THREE.Vector3();
                this.neckPrev.copy(_v1);
            }
            const wind = windNow(this.time);
            const wm = P.wind;
            // pegas teredam: target = dorongan angin; badan berakselerasi -> ujung kain tertinggal
            const K = 70, Cd = 11;
            const tx = wind.x * wm * 0.004 * s, ty = 0, tz = wind.z * wm * 0.004 * s;
            const o = this.sway, vel = this.swayVel;
            vel.x += ((tx - o.x) * K - vel.x * Cd - acc.x * 0.5 * wm) * dt;
            vel.y += ((ty - o.y) * K - vel.y * Cd - acc.y * 0.3 * wm) * dt;
            vel.z += ((tz - o.z) * K - vel.z * Cd - acc.z * 0.5 * wm) * dt;
            o.addScaledVector(vel, dt);
            const cap = 0.035 * s;
            if (o.length() > cap) o.setLength(cap);
            // dunia -> lokal mesh syal
            _inv.copy(sm.matrixWorld).invert();
            _m3.setFromMatrix4(_inv);
            this.uniforms.uSway.value.copy(o).applyMatrix3(_m3);
            const local = 1 / Math.max(1e-6, sm.matrixWorld.getMaxScaleOnAxis());
            this.uniforms.uFlutter.value = Math.min(0.006, Math.hypot(wind.x, wind.z) * wm * 0.0007) * s * local;
            this.uniforms.uTime.value = this.time;
        }

        setParams(cape) {
            const next = mergeParams(cape);
            next.kind = this.att.type;
            this.p = next;
            this.layers.update(next);
            this.updateTears();
            this.shellDirty = true;
            this.retryAt = 0;
            this.onLayersChanged(false);
        }

        dispose() {
            if (this.skinned) this.skinned.geometry.dispose();
            this.material.dispose();
            this.depthMaterial.dispose();
            if (this.sim) { this.sim.dispose(); this.sim = null; }
            this.tearTex.dispose();
            this.texture.dispose();
            this.normalTexture.dispose();
        }
    }
    ScarfShell.prototype.isScarf = true;

    /**
     * Simulasi kain (tak terlihat) untuk "Juntai Belakang" syal. Gridnya = bagian punggung cangkang syal:
     * baris atas menempel kulit (ikut tulang), baris bawahnya kain Verlet seperti jubah (gravitasi, angin,
     * terseret gerak, tabrakan bentuk tubuh asli + pinggul & kaki, selalu di luar jubah). Posisinya dibaca
     * syal tiap frame (ScarfShell.updateDynamic), jadi yang terlihat tetap SATU syal yang memanjang.
     */
    class ScarfTail extends ClothCape {
        constructor(scarf, G) {
            super(scarf.wrapper, { id: (scarf.att.id || '') + '_sim', type: 'scarfTail', cape: ScarfTail.simParams(scarf.p, G) });
            this.scarf = scarf;
            this.mesh.name = 'ScarfSim_' + (scarf.att.id || '');
            this.mesh.material.visible = false;
            this.mesh.castShadow = false;
            this.mesh.receiveShadow = false;
        }

        static simParams(sp, G) {
            return {
                fabric: 'plain', color: '#808080', shape: 'straight', seed: 1, wear: 0, dirt: 0, texture: null, cuts: null,
                cols: G.nc - 1, rows: G.nr - 1, wind: sp.wind, gravity: 0.85, stiffness: 0.5, damping: 0.04,
                collide: true, bodyRadius: 1, length: 1, offsetUp: sp.offsetUp, hold: 0.2, flare: 0, collar: 0, width: 1, offsetBack: 0
            };
        }

        buildRest() {
            if (!this.buildDrape()) { this.drape = null; this.restDirty = false; }
        }

        /** Bentuk istirahat, titik menempel & bobot tulang langsung dari cangkang syal. */
        buildDrape() {
            const S = this.scarf, G = S.dynSpec, B = S.bodyData, main = S.mainMesh;
            if (!G || !B || !main || !this.body || G.nc !== this.nx || G.nr !== this.ny) return false;
            const n = this.n, restF = G.restF;
            const restBind = new Float32Array(n * 3);
            const Sc = B.S, C = B.C, R = B.right, U = B.up, K = B.back;
            for (let k = 0; k < n; k++) {
                const x = restF[k * 3], y = restF[k * 3 + 1], z = restF[k * 3 + 2];
                restBind[k * 3] = C.x + (R.x * x + U.x * y + K.x * z) * Sc;
                restBind[k * 3 + 1] = C.y + (R.y * x + U.y * y + K.y * z) * Sc;
                restBind[k * 3 + 2] = C.z + (R.z * x + U.z * y + K.z * z) * Sc;
            }
            const sc = this.body.scale, cn = this.cons;
            for (let m = 0; m < cn.length; m += 3) {
                const a = cn[m] * 3, b = cn[m + 1] * 3;
                this.restLen[m / 3] = Math.hypot(restF[a] - restF[b], restF[a + 1] - restF[b + 1], restF[a + 2] - restF[b + 2]) * sc;
            }
            const used = new Set();
            for (let k = 0; k < n * 4; k++) if (G.skinW[k] > 0) used.add(G.skinIdx[k]);
            this.drape = {
                main, restBind, pinned: G.pinned, hold: G.hold, skinIdx: G.skinIdx, skinW: G.skinW,
                usedBones: Array.from(used),
                boneMats: new Float32Array(B.nb * 16),
                pinCur: new Float32Array(n * 3), pinPrev: new Float32Array(n * 3), holdT: new Float32Array(n * 3),
                pinValid: false, thW: 0, offsetUp: 0,
                B, off: G.off,
                spine: ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck'].map(nm => B.boneIndex[nm]).filter(v => v !== undefined),
                spineM: [], spineInv: [], spineP: []
            };
            this.layerW = null;
            this.holdW = null;
            this.restDirty = false;
            return true;
        }

        simulate(dt) { if (this.drape) this.simulateDrape(dt); }
        reset() { if (this.drape) super.reset(); else this.needsReset = false; }
        writeGeometry() { } // tidak digambar: posisinya dipakai cangkang syal

        /**
         * Ekor syal selalu DI LUAR jubah: kedalaman jubah (arah punggung) dipetakan per sel (samping x tinggi),
         * titik ekor yang masuk ke balik jubah didorong keluar searah punggung. Murah: tanpa tabrakan kain-kain.
         */
        layerOver() {
            const ci = this.scarf.capeInfo, cape = ci && ci.cloth;
            if (!cape || !cape.pos || !cape.n || !cape.isShown() || !this.drape) return;
            const s = this.body.scale, NX = 14, NY = 40, cw = 0.06 * s, ch = 0.05 * s, y0 = -1.7 * s;
            if (!this.depthBins) this.depthBins = new Float32Array(NX * NY);
            const bins = this.depthBins;
            bins.fill(-Infinity);
            const px = _p.x, py = _p.y, pz = _p.z;
            const Rx = _right.x, Ry = _right.y, Rz = _right.z, Ux = _up.x, Uy = _up.y, Uz = _up.z, Bx = _back.x, By = _back.y, Bz = _back.z;
            const cp = cape.pos;
            for (let k = 0; k < cape.n; k++) {
                const dx = cp[k * 3] - px, dy = cp[k * 3 + 1] - py, dz = cp[k * 3 + 2] - pz;
                const ix = Math.floor((dx * Rx + dy * Ry + dz * Rz) / cw + NX / 2), iy = Math.floor((dx * Ux + dy * Uy + dz * Uz - y0) / ch);
                if (ix < 0 || iy < 0 || ix >= NX || iy >= NY) continue;
                const z = dx * Bx + dy * By + dz * Bz;
                for (let oy = -1; oy <= 1; oy++) {
                    const by = iy + oy;
                    if (by < 0 || by >= NY) continue;
                    const b = by * NX + ix;
                    if (z > bins[b]) bins[b] = z;
                }
            }
            // Bobot dorongan: nol tepat di bawah pangkal (di sana ekor masih di bawah syal, rapat ke tubuh),
            // penuh ~12 cm di bawahnya. Tanpa ini tepi ekor tertarik jauh dari pangkalnya -> meregang.
            if (!this.layerW || this.layerW.length !== this.n || this.layerWFor !== this.drape) {
                this.layerWFor = this.drape;
                this.layerW = new Float32Array(this.n);
                const nx = this.nx, sp = this.p.length / this.p.rows;
                for (let i = 0; i < nx; i++) {
                    let jp = 0;
                    for (let j = 0; j < this.ny; j++) if (this.drape.pinned[j * nx + i]) jp = j;
                    for (let j = jp + 1; j < this.ny; j++) this.layerW[j * nx + i] = smoothstep(0, 0.12, (j - jp) * sp);
                }
            }
            const pos = this.pos, pin = this.drape.pinned, gap = 0.012 * s, maxStep = 0.01 * s, LW = this.layerW;
            for (let k = 0; k < this.n; k++) {
                if (pin[k] || !LW[k]) continue;
                const dx = pos[k * 3] - px, dy = pos[k * 3 + 1] - py, dz = pos[k * 3 + 2] - pz;
                const ix = Math.floor((dx * Rx + dy * Ry + dz * Rz) / cw + NX / 2), iy = Math.floor((dx * Ux + dy * Uy + dz * Uz - y0) / ch);
                if (ix < 0 || iy < 0 || ix >= NX || iy >= NY) continue;
                const zc = bins[iy * NX + ix];
                if (zc === -Infinity) continue;
                const push = Math.min(maxStep, (zc + gap - (dx * Bx + dy * By + dz * Bz)) * LW[k]);
                if (push > 0) { pos[k * 3] += Bx * push; pos[k * 3 + 1] += By * push; pos[k * 3 + 2] += Bz * push; }
            }
        }
    }
    ScarfTail.prototype.isScarfTail = true;

    /** Nilai syal yang proporsional untuk karakter berukuran manusia (dipakai juga oleh editor). */
    const SCARF_DEFAULTS = {
        fabric: 'worn', shape: 'shredded', color: '#3a393b', wear: 0.5, dirt: 0.15,
        width: 0.5, length: 0.1, frontDrop: 0.06, backDrop: 0, sideDrop: 0, slack: 0.7, thickness: 0.008,
        offsetUp: 0.1, wind: 1.0, cols: 36, rows: 12
    };

    const PandoraCloth = {
        SCARF_DEFAULTS,
        DEFAULTS,
        TEX_W,
        TEX_H,
        windOverride: null, // editor: angka angin uji (null = ikut slider cuaca)
        windAngle: null,    // editor: arah angin uji dalam derajat (null = arah cuaca)
        onLayersChanged: null, // editor: dipanggil saat lapisan kain berubah
        mergeParams,
        /** Data tubuh pose ikat (debug / alat). */
        getBodyData,

        /** Buat jubah di dalam wrapper socket. Dipanggil oleh PandoraAttachmentSystem. */
        createCape(wrapper, att) {
            if (!att.cape) att.cape = {};
            const cloth = att.type === 'scarf' ? new ScarfShell(wrapper, att) : new ClothCape(wrapper, att);
            wrapper.add(cloth.mesh);
            wrapper.userData.cloth = cloth;
            wrapper.userData.visualObject = cloth.mesh;
            wrapper.userData.isModelLoaded = true;
            return cloth;
        },

        /** Syal leher bawaan: menempel di leher di bawah dagu, turun ke bahu & dada, juntai V halus di depan. */
        createScarfAttachment() {
            return {
                id: 'att_' + Date.now().toString(36),
                type: 'scarf',
                name: 'Syal Leher',
                bone: 'Neck',
                position: [0, 0, 0],
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
                visible: true,
                cape: Object.assign({}, DEFAULTS, SCARF_DEFAULTS, {
                    seed: Math.floor(Math.random() * 100000)
                })
            };
        },

        createAttachment(bone) {
            return {
                id: 'att_' + Date.now().toString(36),
                type: 'cape',
                name: 'Jubah',
                bone: bone || 'Spine2',
                position: [0, 0, 0],
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
                visible: true,
                // Bawaan: kain usang gelap dengan sobekan alami (bisa diganti Polos di editor)
                cape: Object.assign({}, DEFAULTS, {
                    fabric: 'worn', shape: 'shredded', color: '#2c2a2b',
                    seed: Math.floor(Math.random() * 100000), cols: 18, rows: 24,
                    stiffness: 0.55, flare: 0.75
                })
            };
        }
    };

    window.PandoraCloth = PandoraCloth;
})();
