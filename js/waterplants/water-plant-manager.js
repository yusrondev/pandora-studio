/* =========================================================
   TANAMAN AIR MENGAPUNG: TERATAI (Nymphaea) & LEMNA (Lemna minor)
   - Kuas di panel Brush (tab "Air+"): tanam hanya di atas permukaan air
     (air Terra Paint / sungai maupun kuas air klasik)
   - Daun teratai bertekstur prosedural (urat menjari, tepi kemerahan, celah V),
     bunga berlapis (putih / merah muda) dan kuncup
   - Lemna: hamparan daun mungil berkelompok (2-4 helai), berkilau basah
   - Fisika pegas per daun: terdorong, berputar, miring, dan terayun ombak saat
     dilewati pemain, pemain lain (multiplayer), maupun musuh; lemna tersibak
     lalu menutup kembali perlahan di belakang jejak
   ========================================================= */
(function () {
    'use strict';

    const MAX_LILY = 2500;
    const MAX_LEMNA = 3000;
    const CELL = 2.5;            // sel grid tetangga (m)
    const PUSH_N = 10;           // slot pendorong di shader (badan + jejak)
    const TRAIL_LIFE = 4.0;      // detik lemna menutup kembali
    const LILY = 0, LEMNA = 1;
    const FLOWER_WHITE = 1, FLOWER_PINK = 2, FLOWER_BUD = 3;

    const group = new THREE.Group();
    group.name = 'waterPlantsGroup';
    scene.add(group);

    const items = [];
    const grid = new Map();
    const awake = new Set();

    const params = { brushRadius: 3, density: 3, flowerRatio: 0.3 };

    // ---------- util warna (renderer sRGB: warna verteks harus linear) ----------
    const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
    const rnd = (a, b) => a + Math.random() * (b - a);
    function mulberry(seed) {
        let s = seed >>> 0;
        return () => {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = s;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // =========================================================
    // 1. TEKSTUR PROSEDURAL
    // =========================================================
    function padTextures() {
        const N = 512, c = document.createElement('canvas'), b = document.createElement('canvas');
        c.width = c.height = b.width = b.height = N;
        const g = c.getContext('2d'), bg = b.getContext('2d');
        const R = mulberry(7123), cx = N / 2, cy = N / 2, RAD = N / 2;

        // dasar: tengah lebih terang (tangkai), tepi lebih gelap
        const gr = g.createRadialGradient(cx, cy, 4, cx, cy, RAD);
        gr.addColorStop(0, '#8aa24c');
        gr.addColorStop(0.12, '#6f8f3a');
        gr.addColorStop(0.5, '#56772c');
        gr.addColorStop(0.86, '#486a27');
        gr.addColorStop(0.96, '#3d5a22');
        gr.addColorStop(1, '#5a3b25');
        g.fillStyle = gr;
        g.fillRect(0, 0, N, N);

        // belang lembut (lapisan lilin tidak rata)
        for (let i = 0; i < 900; i++) {
            const a = R() * Math.PI * 2, r = Math.sqrt(R()) * RAD * 0.98;
            const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, s = 6 + R() * 26;
            g.fillStyle = R() < 0.5 ? `rgba(120,150,70,${0.03 + R() * 0.05})` : `rgba(30,50,18,${0.03 + R() * 0.06})`;
            g.beginPath(); g.ellipse(x, y, s, s * (0.4 + R() * 0.6), R() * 3, 0, Math.PI * 2); g.fill();
        }

        bg.fillStyle = '#808080';
        bg.fillRect(0, 0, N, N);

        // urat menjari dari tengah, bercabang dua menjelang tepi
        const vein = (x0, y0, a, len, w, depth) => {
            const steps = 14;
            let x = x0, y = y0, ang = a;
            const pts = [[x, y]];
            for (let s = 0; s < steps; s++) {
                ang += (R() - 0.5) * 0.06;
                x += Math.cos(ang) * len / steps; y += Math.sin(ang) * len / steps;
                pts.push([x, y]);
            }
            const draw = (ctx, col, lw, off) => {
                ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round';
                ctx.beginPath(); ctx.moveTo(pts[0][0] + off, pts[0][1] + off);
                for (const p of pts) ctx.lineTo(p[0] + off, p[1] + off);
                ctx.stroke();
            };
            draw(g, 'rgba(28,45,15,0.28)', w + 1.6, 1);
            draw(g, 'rgba(175,195,110,0.42)', w, 0);
            draw(bg, 'rgba(40,40,40,0.9)', w + 1.2, 0);
            if (depth < 2) {
                const ex = pts[steps][0], ey = pts[steps][1];
                const left = len * (0.55 - depth * 0.15);
                vein(ex, ey, ang - 0.16 - R() * 0.08, left, w * 0.62, depth + 1);
                vein(ex, ey, ang + 0.16 + R() * 0.08, left, w * 0.62, depth + 1);
            }
        };
        const NV = 23;
        for (let i = 0; i < NV; i++) {
            const a = (i / NV) * Math.PI * 2 + (R() - 0.5) * 0.06;
            vein(cx + Math.cos(a) * 4, cy + Math.sin(a) * 4, a, RAD * 0.42, 2.6, 0);
        }
        // anyaman urat halus
        g.strokeStyle = 'rgba(160,185,100,0.10)'; g.lineWidth = 0.8;
        for (let i = 0; i < 260; i++) {
            const a = R() * Math.PI * 2, r = (0.2 + R() * 0.75) * RAD;
            g.beginPath(); g.arc(cx, cy, r, a, a + 0.05 + R() * 0.08); g.stroke();
        }
        // bintik coklat & bekas gigitan (daun tua)
        for (let i = 0; i < 26; i++) {
            const a = R() * Math.PI * 2, r = (0.55 + R() * 0.42) * RAD, s = 2 + R() * 7;
            g.fillStyle = `rgba(${110 + R() * 30 | 0},${70 + R() * 20 | 0},35,${0.35 + R() * 0.35})`;
            g.beginPath(); g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, s, 0, Math.PI * 2); g.fill();
        }
        // tepi kemerahan khas Nymphaea
        g.strokeStyle = 'rgba(120,62,38,0.75)'; g.lineWidth = 7;
        g.beginPath(); g.arc(cx, cy, RAD - 4, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = 'rgba(150,150,80,0.35)'; g.lineWidth = 2;
        g.beginPath(); g.arc(cx, cy, RAD - 9, 0, Math.PI * 2); g.stroke();
        // titik tangkai di tengah
        g.fillStyle = 'rgba(190,200,120,0.7)';
        g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();

        const map = new THREE.CanvasTexture(c);
        map.encoding = THREE.sRGBEncoding;
        map.anisotropy = 4;
        const bump = new THREE.CanvasTexture(b);
        return { map, bump };
    }

    function lemnaTexture() {
        const N = 1024, c = document.createElement('canvas');
        c.width = c.height = N;
        const g = c.getContext('2d'), R = mulberry(4417), cx = N / 2, cy = N / 2;
        // noise sederhana untuk tepi hamparan yang tidak bulat
        const lobes = Array.from({ length: 7 }, () => [R() * 6.283, 0.06 + R() * 0.1, 2 + Math.floor(R() * 5)]);
        const edge = (a) => 0.8 + lobes.reduce((s, l) => s + Math.sin(a * l[2] + l[0]) * l[1], 0) * 0.55;
        const pal = ['#6f9a2e', '#7da638', '#88b13f', '#5f8a28', '#94b84a', '#a3b54a', '#6c9330'];
        const frond = (x, y, rx, ry, a, col) => {
            g.save(); g.translate(x, y); g.rotate(a);
            g.fillStyle = 'rgba(25,40,12,0.55)';
            g.beginPath(); g.ellipse(0.8, 1.2, rx + 0.8, ry + 0.8, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = col;
            g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.fill();
            // kilap basah & urat tengah samar
            g.fillStyle = 'rgba(230,245,190,0.35)';
            g.beginPath(); g.ellipse(-rx * 0.3, -ry * 0.35, rx * 0.35, ry * 0.25, 0, 0, Math.PI * 2); g.fill();
            g.restore();
        };
        const total = 5200;
        for (let i = 0; i < total; i++) {
            const a = R() * Math.PI * 2, rr = Math.sqrt(R());
            const lim = edge(a);
            if (rr > lim) continue;
            // lebih jarang di tepi
            if (rr > lim * 0.75 && R() < (rr - lim * 0.75) / (lim * 0.25) * 0.85) continue;
            const x = cx + Math.cos(a) * rr * (N / 2 - 14), y = cy + Math.sin(a) * rr * (N / 2 - 14);
            const n = 1 + Math.floor(R() * 3.6), base = R() * 6.283, col = pal[Math.floor(R() * pal.length)];
            const rx = 6 + R() * 4, ry = rx * (0.68 + R() * 0.2);
            frond(x, y, rx, ry, base, col);
            for (let k = 1; k < n; k++) {
                const ang = base + (k * 2.1) + (R() - 0.5) * 0.6, d = rx * 1.35;
                frond(x + Math.cos(ang) * d, y + Math.sin(ang) * d, rx * (0.6 + R() * 0.3), ry * (0.6 + R() * 0.3), ang, pal[Math.floor(R() * pal.length)]);
            }
        }
        const map = new THREE.CanvasTexture(c);
        map.encoding = THREE.sRGBEncoding;
        map.anisotropy = 4;
        return map;
    }

    // =========================================================
    // 2. GEOMETRI
    // =========================================================
    function buildPadGeometry() {
        const RINGS = 6, SEG = 44, NOTCH = 0.2;
        const pos = [], uv = [], idx = [];
        pos.push(0, 0, 0); uv.push(0.5, 0.5);
        for (let r = 1; r <= RINGS; r++) {
            const f = r / RINGS;
            for (let s = 0; s <= SEG; s++) {
                const a = NOTCH / 2 + (Math.PI * 2 - NOTCH) * s / SEG;
                const wav = 1 + 0.018 * Math.sin(a * 7 + 1.3) + 0.01 * Math.sin(a * 13 + 0.4);
                const x = Math.cos(a) * f * wav, z = Math.sin(a) * f * wav;
                // tepi sedikit menggulung naik; tidak ada bagian di bawah 0 supaya daun tidak menembus permukaan air
                const y = 0.04 * Math.pow(f, 7) + 0.002 * (1 + Math.sin(a * 5)) * f;
                pos.push(x, y, z);
                uv.push(0.5 + x * 0.5, 0.5 - z * 0.5);
            }
        }
        for (let s = 0; s < SEG; s++) idx.push(0, 1 + s + 1, 1 + s);
        for (let r = 1; r < RINGS; r++) {
            const a0 = 1 + (r - 1) * (SEG + 1), a1 = 1 + r * (SEG + 1);
            for (let s = 0; s < SEG; s++) {
                idx.push(a0 + s, a0 + s + 1, a1 + s);
                idx.push(a0 + s + 1, a1 + s + 1, a1 + s);
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        return geo;
    }

    // Kelopak: memanjang meruncing, cekung melintang, ujung sedikit melengkung naik
    function addPetal(B, o) {
        const SL = 7, SW = 4, base = B.pos.length / 3;
        const ce = Math.cos(o.elev), se = Math.sin(o.elev), cy = Math.cos(o.yaw), sy = Math.sin(o.yaw);
        for (let i = 0; i <= SL; i++) {
            const t = i / SL;
            const w = o.wid * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)), 0.75) * (1 - t * 0.15);
            const along = t * o.len;
            const col = new THREE.Color().copy(o.c0).lerp(o.c1, Math.pow(t, o.tipPow || 1.6));
            for (let j = 0; j <= SW; j++) {
                const s = j / SW * 2 - 1;
                const lx = s * w;
                const up = o.cup * s * s * w + o.len * (o.curl || 0.12) * t * t;
                // bingkai kelopak: keluar = (0, se, ce), normal = (0, ce, -se)
                const px = lx, py = along * se + up * ce, pz = along * ce - up * se;
                const r0 = o.r0 || 0;
                const X = px, Z = pz + r0;
                B.pos.push(X * cy + Z * sy, py + o.y0, -X * sy + Z * cy);
                B.col.push(col.r, col.g, col.b);
            }
        }
        for (let i = 0; i < SL; i++) for (let j = 0; j < SW; j++) {
            const a = base + i * (SW + 1) + j, b2 = a + SW + 1;
            B.idx.push(a, b2, a + 1, a + 1, b2, b2 + 1);
        }
    }

    function addStamens(B, n, y0, c0, c1) {
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + Math.random() * 0.1, r0 = 0.012, r1 = 0.022 + Math.random() * 0.006;
            const h = 0.028 + Math.random() * 0.01, w = 0.0028;
            const ca = Math.cos(a), sa = Math.sin(a), tx = -sa * w, tz = ca * w, base = B.pos.length / 3;
            B.pos.push(ca * r0 - tx, y0, sa * r0 - tz, ca * r0 + tx, y0, sa * r0 + tz, ca * r1 + tx, y0 + h, sa * r1 + tz, ca * r1 - tx, y0 + h, sa * r1 - tz);
            B.col.push(c0.r, c0.g, c0.b, c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, c1.r, c1.g, c1.b);
            B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
        // cakram putik
        const seg = 14, cBase = B.pos.length / 3, dc = lin('#c9922a');
        B.pos.push(0, y0 + 0.012, 0); B.col.push(dc.r, dc.g, dc.b);
        for (let s = 0; s <= seg; s++) {
            const a = s / seg * Math.PI * 2;
            B.pos.push(Math.cos(a) * 0.013, y0 + 0.008, Math.sin(a) * 0.013); B.col.push(dc.r * 1.15, dc.g * 1.1, dc.b);
        }
        for (let s = 0; s < seg; s++) B.idx.push(cBase, cBase + 2 + s, cBase + 1 + s);
    }

    function finishGeo(B) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
        geo.setIndex(B.idx);
        geo.computeVertexNormals();
        return geo;
    }

    function buildFlowerGeometry(kind) {
        const B = { pos: [], col: [], idx: [] };
        const sep0 = lin('#5d6a33'), sep1 = lin('#8d9452');
        const pink = kind === FLOWER_PINK;
        const p0 = pink ? lin('#f3cdd6') : lin('#f7f2e6');
        const p1 = pink ? lin('#d76f93') : lin('#f0d5dc');
        const p0i = pink ? lin('#f6dde2') : lin('#fbf8ef');
        if (kind === FLOWER_BUD) {
            const b0 = lin('#e9d9d2'), b1 = lin('#d98aa5');
            for (let i = 0; i < 4; i++) addPetal(B, { yaw: i * Math.PI / 2 + 0.3, elev: 1.28, len: 0.085, wid: 0.034, cup: 0.6, c0: sep0, c1: sep1, y0: 0.01, curl: -0.05, r0: 0.004 });
            for (let i = 0; i < 5; i++) addPetal(B, { yaw: i * Math.PI * 0.4, elev: 1.4, len: 0.09, wid: 0.028, cup: 0.7, c0: b0, c1: b1, y0: 0.012, curl: -0.08, r0: 0.002 });
            return finishGeo(B);
        }
        const R = mulberry(kind * 991);
        for (let i = 0; i < 4; i++) addPetal(B, { yaw: i * Math.PI / 2 + 0.4, elev: 0.1, len: 0.12, wid: 0.045, cup: 0.35, c0: sep0, c1: sep1, y0: 0.006, curl: 0.06, r0: 0.01 });
        const layers = [
            { n: 9, elev: 0.38, len: 0.125, wid: 0.036, y: 0.012, r0: 0.012 },
            { n: 9, elev: 0.66, len: 0.11, wid: 0.032, y: 0.016, r0: 0.011 },
            { n: 8, elev: 0.95, len: 0.09, wid: 0.027, y: 0.02, r0: 0.01 },
            { n: 7, elev: 1.2, len: 0.065, wid: 0.022, y: 0.024, r0: 0.008 }
        ];
        layers.forEach((L, li) => {
            for (let i = 0; i < L.n; i++) {
                addPetal(B, {
                    yaw: (i + li * 0.5) / L.n * Math.PI * 2 + (R() - 0.5) * 0.15,
                    elev: L.elev + (R() - 0.5) * 0.12, len: L.len * (0.92 + R() * 0.16), wid: L.wid,
                    cup: 0.55, c0: li > 1 ? p0i : p0, c1: p1, y0: L.y, curl: 0.1, r0: L.r0, tipPow: pink ? 1.2 : 2.2
                });
            }
        });
        addStamens(B, 30, 0.026, lin('#d9a22a'), lin('#f4d35e'));
        return finishGeo(B);
    }

    function buildLemnaGeometry() {
        const RINGS = 6, SEG = 30;
        const pos = [0, 0, 0], uv = [0.5, 0.5], idx = [];
        for (let r = 1; r <= RINGS; r++) {
            const f = r / RINGS;
            for (let s = 0; s <= SEG; s++) {
                const a = s / SEG * Math.PI * 2, x = Math.cos(a) * f, z = Math.sin(a) * f;
                pos.push(x, 0, z); uv.push(0.5 + x * 0.5, 0.5 - z * 0.5);
            }
        }
        for (let s = 0; s < SEG; s++) idx.push(0, 1 + s + 1, 1 + s);
        for (let r = 1; r < RINGS; r++) {
            const a0 = 1 + (r - 1) * (SEG + 1), a1 = 1 + r * (SEG + 1);
            for (let s = 0; s < SEG; s++) idx.push(a0 + s, a0 + s + 1, a1 + s, a0 + s + 1, a1 + s + 1, a1 + s);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        return geo;
    }

    // =========================================================
    // 3. MATERIAL: ayunan diam (shader) + lemna tersibak di sekitar pendorong
    // =========================================================
    const U = {
        uWPTime: { value: 0 },
        uWPPush: { value: Array.from({ length: PUSH_N }, () => new THREE.Vector4(0, 0, 0, 0)) }
    };
    function patchMaterial(mat, part, bob) {
        mat.onBeforeCompile = (sh) => {
            sh.uniforms.uWPTime = U.uWPTime;
            sh.uniforms.uWPPush = U.uWPPush;
            sh.vertexShader = sh.vertexShader
                .replace('#include <common>', `#include <common>
uniform float uWPTime;
uniform vec4 uWPPush[${PUSH_N}];`)
                .replace('#include <project_vertex>', `
vec4 wpPos = vec4(transformed, 1.0);
vec3 wpO = vec3(0.0);
#ifdef USE_INSTANCING
wpO = vec3(instanceMatrix[3].x, instanceMatrix[3].y, instanceMatrix[3].z);
wpPos = instanceMatrix * wpPos;
#endif
wpPos = modelMatrix * wpPos;
float wpPh = wpO.x * 1.7 + wpO.z * 2.3;
// ayunan diam: hanya naik dari posisi dasar (tidak pernah tenggelam ke bawah permukaan air)
wpPos.y += (1.0 + sin(uWPTime * 1.3 + wpPh) * 0.6 + sin(uWPTime * 0.73 + wpPh * 1.9) * 0.4) * 0.002 * ${bob.toFixed(2)};
wpPos.y += ((wpPos.x - wpO.x) * sin(uWPTime * 0.9 + wpPh) + (wpPos.z - wpO.z) * cos(uWPTime * 1.1 + wpPh)) * 0.006 * ${bob.toFixed(2)};
${part ? `
for (int i = 0; i < ${PUSH_N}; i++) {
    vec4 P = uWPPush[i];
    if (P.w <= 0.0) continue;
    vec2 d = wpPos.xz - P.xy;
    float L = length(d);
    float k = (1.0 - smoothstep(P.z * 0.4, P.z * 1.9, L)) * P.w;
    wpPos.xz += (d / max(L, 1e-3)) * k * P.z * 0.75;
}` : ''}
vec4 mvPosition = viewMatrix * wpPos;
gl_Position = projectionMatrix * mvPosition;`);
        };
        mat.customProgramCacheKey = () => 'waterplant' + (part ? 'P' : '') + bob;
        // Daun hanya beberapa mm di atas air: tanpa offset, dari kejauhan presisi depth tidak cukup dan air
        // menembus daun bergantian (z-fighting) sehingga permukaan danau tampak terpotong-potong
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -2;
        mat.polygonOffsetUnits = -6;
        return mat;
    }

    // =========================================================
    // 4. MESH (dibuat saat pertama dipakai)
    // =========================================================
    let M = null;
    function meshes() {
        if (M) return M;
        const pt = padTextures();
        const padMat = patchMaterial(new THREE.MeshStandardMaterial({
            map: pt.map, bumpMap: pt.bump, bumpScale: 0.5, roughness: 0.38, metalness: 0, side: THREE.DoubleSide
        }), false, 1);
        const flowerMat = patchMaterial(new THREE.MeshStandardMaterial({
            vertexColors: true, roughness: 0.55, metalness: 0, side: THREE.DoubleSide
        }), false, 1);
        const lemnaMat = patchMaterial(new THREE.MeshStandardMaterial({
            map: lemnaTexture(), alphaTest: 0.5, roughness: 0.32, metalness: 0, side: THREE.DoubleSide
        }), true, 0.5);
        const mk = (geo, mat, cap, name, shadow) => {
            const m = new THREE.InstancedMesh(geo, mat, cap);
            m.count = 0; m.name = name; m.frustumCulled = false;
            m.castShadow = shadow; m.receiveShadow = true;
            m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            group.add(m);
            return m;
        };
        const pad = mk(buildPadGeometry(), padMat, MAX_LILY, 'LilyPads', false);
        pad.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LILY * 3), 3);
        const flowers = [null, FLOWER_WHITE, FLOWER_PINK, FLOWER_BUD].map(k => k ? mk(buildFlowerGeometry(k), flowerMat, MAX_LILY, 'LilyFlower' + k, true) : null);
        const lemna = mk(buildLemnaGeometry(), lemnaMat, MAX_LEMNA, 'Lemna', false);
        lemna.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LEMNA * 3), 3);
        M = { pad, flowers, lemna };
        return M;
    }

    // Warna daun: hijau segar, kekuningan tua, kemerahan muda, hijau gelap
    const PAD_TINTS = [[1, 1, 1], [1.18, 1.08, 0.72], [1.3, 0.86, 0.72], [0.78, 0.9, 0.84]];
    const LEMNA_TINTS = [[1, 1, 1], [1.08, 1.05, 0.85], [0.88, 0.95, 0.9]];

    // =========================================================
    // 5. AIR: tinggi permukaan di (x, z)
    // =========================================================
    function waterAt(x, z) {
        const TP = window.TerraPaint;
        if (TP && TP.ready && TP.waterLevelAt) {
            const lv = TP.waterLevelAt(x, z);
            if (lv === lv) {
                const d = TP.waterDepthAt ? TP.waterDepthAt(x, z) : 1;
                if (d > 0.04) return { y: lv, src: 1 };
            }
        }
        if (typeof hasWaterDrawn === 'function' && hasWaterDrawn() && typeof isWaterAtWorld === 'function' && isWaterAtWorld(x, z)) {
            const lv = typeof getWaterCurrentLevel === 'function' ? getWaterCurrentLevel() : 0;
            const g = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : -1e9;
            if (lv - g > 0.04) return { y: lv, src: 2 };
        }
        return null;
    }

    // =========================================================
    // 6. DATA & GRID
    // =========================================================
    const cellKey = (x, z) => Math.floor(x / CELL) * 73856093 ^ Math.floor(z / CELL) * 19349663;
    function gridAdd(it) {
        const k = cellKey(it.x, it.z);
        let arr = grid.get(k);
        if (!arr) grid.set(k, arr = []);
        arr.push(it);
    }
    function rebuildGrid() {
        grid.clear();
        for (const it of items) gridAdd(it);
    }
    function forNear(x, z, r, fn) {
        const c0x = Math.floor((x - r) / CELL), c1x = Math.floor((x + r) / CELL);
        const c0z = Math.floor((z - r) / CELL), c1z = Math.floor((z + r) / CELL);
        for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
            const arr = grid.get(cx * 73856093 ^ cz * 19349663);
            if (arr) for (const it of arr) fn(it);
        }
    }

    function makeItem(d) {
        return {
            t: d.t, x: d.x, z: d.z, r: d.r, s: d.s, v: d.v | 0, f: d.f | 0, fa: d.fa || 0, fs: d.fs || 1, e: d.e || 1,
            y: d.y !== undefined ? d.y : NaN, src: 0,
            ox: 0, oz: 0, vx: 0, vz: 0, a: 0, va: 0, px: 0, pz: 0, vpx: 0, vpz: 0, d: 0, vd: 0,
            ring: -10, mi: -1, fi: -1
        };
    }

    const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'XZY');
    const _fm = new THREE.Matrix4(), _fl = new THREE.Matrix4(), _fq = new THREE.Quaternion();

    function writeItem(it) {
        const m = meshes();
        const y = it.y === it.y ? it.y : 0;
        if (it.t === LILY) {
            _p.set(it.x + it.ox, y + 0.012 + it.d, it.z + it.oz);
            _e.set(it.px, it.r + it.a, it.pz, 'XZY');
            _q.setFromEuler(_e);
            _s.set(it.s, it.s, it.s);
            _m.compose(_p, _q, _s);
            m.pad.setMatrixAt(it.mi, _m);
            if (it.f && it.fi >= 0) {
                // bunga mengapung di sisi daun, ikut terayun dengan kemiringan lebih lembut
                const off = it.s * 0.62;
                _p.set(it.x + it.ox + Math.cos(it.fa + it.r + it.a) * off, y + 0.012 + it.d * 0.7, it.z + it.oz + Math.sin(it.fa + it.r + it.a) * off);
                _e.set(it.px * 0.6 + it.vpz * 0.01, it.r * 1.7 + it.a, it.pz * 0.6 - it.vpx * 0.01, 'XZY');
                _q.setFromEuler(_e);
                _s.setScalar(it.fs);
                _fm.compose(_p, _q, _s);
                m.flowers[it.f].setMatrixAt(it.fi, _fm);
            }
        } else {
            _p.set(it.x + it.ox, y + 0.009 + Math.max(it.d * 0.5, -0.004), it.z + it.oz);
            _e.set(it.px * 0.4, it.r + it.a, it.pz * 0.4, 'XZY');
            _q.setFromEuler(_e);
            _s.set(it.s * it.e, 1, it.s / it.e);
            _m.compose(_p, _q, _s);
            m.lemna.setMatrixAt(it.mi, _m);
        }
    }

    function markDirty(it) {
        const m = meshes();
        if (it.t === LILY) {
            m.pad.instanceMatrix.needsUpdate = true;
            if (it.f && it.fi >= 0) m.flowers[it.f].instanceMatrix.needsUpdate = true;
        } else m.lemna.instanceMatrix.needsUpdate = true;
    }

    function rebuildMeshes() {
        if (!items.length && !M) { updateCountUI(); return; }
        const m = meshes();
        const fc = [0, 0, 0, 0];
        let np = 0, nl = 0;
        for (const it of items) {
            if (it.y !== it.y) { const w = waterAt(it.x, it.z); it.y = w ? w.y : 0; it.src = w ? w.src : 0; }
            if (it.t === LILY) {
                it.mi = np++;
                const tn = PAD_TINTS[it.v % PAD_TINTS.length];
                m.pad.instanceColor.setXYZ(it.mi, tn[0], tn[1], tn[2]);
                it.fi = it.f ? fc[it.f]++ : -1;
            } else {
                it.mi = nl++;
                const tn = LEMNA_TINTS[it.v % LEMNA_TINTS.length];
                m.lemna.instanceColor.setXYZ(it.mi, tn[0], tn[1], tn[2]);
            }
            writeItem(it);
        }
        m.pad.count = np; m.lemna.count = nl;
        for (let k = 1; k <= 3; k++) { m.flowers[k].count = fc[k]; m.flowers[k].instanceMatrix.needsUpdate = true; }
        m.pad.instanceMatrix.needsUpdate = true; m.pad.instanceColor.needsUpdate = true;
        m.lemna.instanceMatrix.needsUpdate = true; m.lemna.instanceColor.needsUpdate = true;
        awake.clear();
        rebuildGrid();
        updateCountUI();
    }

    // =========================================================
    // 7. KUAS
    // =========================================================
    function readBrush() {
        const num = (id, def) => { const el = document.getElementById(id); const v = el ? parseFloat(el.value) : NaN; return v === v ? v : def; };
        return {
            radius: num('slider-waterplant-radius', params.brushRadius),
            density: num('slider-waterplant-density', params.density),
            flower: num('slider-waterplant-flower', params.flowerRatio * 100) / 100
        };
    }

    function placeWaterPlantsAt(hit, type) {
        if (!hit) return 0;
        const b = readBrush(), R = b.radius;
        const isLemna = type === 'spawn_lemna';
        const nLily = items.reduce((n, it) => n + (it.t === LILY ? 1 : 0), 0);
        const nLemna = items.length - nLily;
        const want = Math.max(1, Math.round(b.density * R * R * (isLemna ? 0.55 : 0.35) * 0.35));
        let placed = 0;
        for (let tries = 0; tries < want * 6 && placed < want; tries++) {
            if (isLemna ? nLemna + placed >= MAX_LEMNA : nLily + placed >= MAX_LILY) break;
            const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * R;
            const x = hit.x + Math.cos(a) * rr, z = hit.z + Math.sin(a) * rr;
            const w = waterAt(x, z);
            if (!w) continue;
            const s = isLemna ? rnd(0.32, 0.62) : (Math.random() < 0.15 ? rnd(0.42, 0.55) : rnd(0.18, 0.38));
            let ok = true;
            forNear(x, z, 1.5, (o) => {
                if (!ok || o.t !== (isLemna ? LEMNA : LILY)) return;
                const minD = isLemna ? (s + o.s) * 0.5 : (s + o.s) * 0.78;
                if (Math.hypot(o.x - x, o.z - z) < minD) ok = false;
            });
            if (!ok) continue;
            let f = 0;
            if (!isLemna && type !== 'spawn_lily_leaf' && Math.random() < b.flower) {
                if (type === 'spawn_lily_pink') f = Math.random() < 0.82 ? FLOWER_PINK : FLOWER_BUD;
                else { const q = Math.random(); f = q < 0.5 ? FLOWER_WHITE : q < 0.8 ? FLOWER_PINK : FLOWER_BUD; }
            }
            const it = makeItem({
                t: isLemna ? LEMNA : LILY, x, z, r: Math.random() * Math.PI * 2, s,
                v: isLemna ? Math.floor(Math.random() * LEMNA_TINTS.length) : (Math.random() < 0.6 ? 0 : 1 + Math.floor(Math.random() * 3)),
                f, fa: rnd(-0.5, 0.5) + Math.PI, fs: rnd(0.85, 1.15), e: isLemna ? rnd(0.75, 1.3) : 1, y: w.y
            });
            it.src = w.src;
            items.push(it);
            gridAdd(it);
            placed++;
        }
        if (placed) rebuildMeshes();
        return placed;
    }

    function removeWaterPlantsInRadius(hit, radius) {
        if (!hit) return 0;
        const n0 = items.length;
        for (let i = items.length - 1; i >= 0; i--) {
            if (Math.hypot(items[i].x - hit.x, items[i].z - hit.z) <= radius) items.splice(i, 1);
        }
        if (items.length !== n0) rebuildMeshes();
        return n0 - items.length;
    }

    function clearAllWaterPlants() {
        items.length = 0;
        rebuildMeshes();
    }

    // =========================================================
    // 8. SIMPAN / MUAT
    // =========================================================
    const r3 = v => Math.round(v * 1000) / 1000;
    function serialize() {
        return items.map(it => [it.t, r3(it.x), r3(it.z), r3(it.r), r3(it.s), it.v, it.f, r3(it.fa), r3(it.fs), r3(it.e)]);
    }
    function load(data) {
        items.length = 0;
        if (Array.isArray(data)) {
            for (const a of data) {
                if (!Array.isArray(a) || a.length < 5) continue;
                const it = makeItem({ t: a[0] | 0, x: +a[1], z: +a[2], r: +a[3], s: +a[4], v: a[5], f: a[6], fa: +a[7] || Math.PI, fs: +a[8] || 1, e: +a[9] || 1 });
                if (!isFinite(it.x) || !isFinite(it.z) || !(it.s > 0)) continue;
                items.push(it);
            }
        }
        resampleAll = true;
        rebuildMeshes();
    }

    // =========================================================
    // 9. PENDORONG (pemain, pemain lain, musuh) & JEJAK
    // =========================================================
    const pushers = [];
    const trail = [];
    const pstate = new Map();
    let lastT = 0;
    function gatherPushers(t, dt) {
        pushers.length = 0;
        const play = (typeof isPlayMode !== 'undefined' && isPlayMode) || (typeof CinematicManager !== 'undefined' && CinematicManager.isFoxEnabled);
        const roots = [];
        const w = window.wolfCharacter;
        if (play && w && w.root) roots.push(w.root);
        if (window.PandoraRemotePlayers && PandoraRemotePlayers.active) roots.push(...PandoraRemotePlayers.roots());
        if (play && Array.isArray(window.spawnedFoxesList) && typeof camera !== 'undefined') {
            const cp = camera.position;
            const en = window.spawnedFoxesList.filter(f => f && f.root && f.root.parent && f.root.visible !== false).map(f => f.root);
            en.sort((a, b) => a.position.distanceToSquared(cp) - b.position.distanceToSquared(cp));
            roots.push(...en.slice(0, 4));
        }
        for (const root of roots) {
            const p = root.position;
            let s = pstate.get(root);
            if (!s) { s = { px: p.x, pz: p.z, vx: 0, vz: 0, tx: 1e9, tz: 1e9 }; pstate.set(root, s); }
            const ddt = Math.max(1e-3, Math.min(dt, 0.1));
            let vx = (p.x - s.px) / ddt, vz = (p.z - s.pz) / ddt;
            if (Math.hypot(vx, vz) > 30) { vx = 0; vz = 0; } // teleport / respawn
            s.vx += (vx - s.vx) * Math.min(1, ddt * 10); s.vz += (vz - s.vz) * Math.min(1, ddt * 10);
            s.px = p.x; s.pz = p.z; s.seen = t;
            const wtr = waterAt(p.x, p.z);
            if (!wtr || p.y > wtr.y + 1.0) continue;
            // skala hero bawaan ~1.85 (lihat pendorong tanaman Terra Paint)
            const r = 0.42 * Math.max(0.5, Math.min(2, ((root.scale && root.scale.x) || 1.85) / 1.85));
            const sp = Math.hypot(s.vx, s.vz);
            pushers.push({ x: p.x, z: p.z, vx: s.vx, vz: s.vz, r: Math.min(r, 0.9), sp });
            if (Math.hypot(p.x - s.tx, p.z - s.tz) > 0.4) {
                s.tx = p.x; s.tz = p.z;
                trail.unshift({ x: p.x, z: p.z, t, r: Math.min(r, 0.9) });
                if (trail.length > 24) trail.length = 24;
            }
        }
        if (t - lastT > 10) { lastT = t; pstate.forEach((s, k) => { if (t - (s.seen || 0) > 10) pstate.delete(k); }); }

        // slot shader: badan dulu, lalu jejak terbaru
        const PU = U.uWPPush.value;
        let n = 0;
        for (const P of pushers) { if (n >= PUSH_N) break; PU[n++].set(P.x, P.z, P.r * 1.1, 1); }
        for (const tr of trail) {
            if (n >= PUSH_N) break;
            const age = t - tr.t;
            if (age > TRAIL_LIFE) continue;
            const k = 1 - age / TRAIL_LIFE;
            PU[n++].set(tr.x, tr.z, tr.r, k * k * (3 - 2 * k));
        }
        for (; n < PUSH_N; n++) PU[n].w = 0;
    }

    // =========================================================
    // 10. FISIKA PEGAS PER DAUN
    // =========================================================
    let ringsThisFrame = 0;
    function interact(it, P, t, dt) {
        const px = it.x + it.ox, pz = it.z + it.oz;
        const dx = px - P.x, dz = pz - P.z, d = Math.hypot(dx, dz) || 1e-4;
        const R = it.t === LILY ? it.s * 0.92 : it.s * 0.7;
        const reach = P.r + R;
        if (d > reach + 1.8) return;
        const nx = dx / d, nz = dz / d;
        if (d < reach) {
            const ov = reach - d;
            const kPush = it.t === LILY ? 26 : 14;
            it.vx += nx * ov * kPush * dt + (P.vx - it.vx) * Math.min(1, dt * 3) * 0.5;
            it.vz += nz * ov * kPush * dt + (P.vz - it.vz) * Math.min(1, dt * 3) * 0.5;
            // gesekan menyamping memutar daun
            const tang = nx * P.vz - nz * P.vx;
            it.va += tang * ov * 2.5 * dt / Math.max(0.2, R);
            // sisi yang terinjak tenggelam: daun miring & sedikit karam
            it.vpx += -nz * ov * 30 * dt;
            it.vpz += nx * ov * 30 * dt;
            it.vd -= ov * 4 * dt * 10;
            if (it.src === 1 && ringsThisFrame < 2 && t - it.ring > 0.9 && P.sp > 0.6 && it.t === LILY) {
                const TP = window.TerraPaint;
                if (TP && TP.waterRing) { TP.waterRing(px, pz, 0.12 + Math.min(0.2, P.sp * 0.04)); ringsThisFrame++; it.ring = t; }
            }
        }
        // gelombang haluan dari gerakan di air: daun terayun naik-turun & sedikit terdorong menjauh
        if (P.sp > 0.35) {
            const f = Math.max(0, 1 - (d - P.r) / (R + 1.8)) * Math.min(1.6, P.sp) * dt;
            it.vd += Math.sin(t * 8 + d * 5) * f * 0.5;
            it.vpx += (Math.sin(t * 6.1 + it.x * 3) * 0.5 + nz * 0.5) * f * 3;
            it.vpz += (Math.cos(t * 5.3 + it.z * 3) * 0.5 - nx * 0.5) * f * 3;
            it.vx += nx * f * 0.7; it.vz += nz * f * 0.7;
        }
        awake.add(it);
    }

    function integrate(it, dt) {
        const lily = it.t === LILY;
        const k = lily ? 4.5 : 1.4, c = lily ? 2.2 : 1.5;
        it.vx += (-k * it.ox - c * it.vx) * dt; it.vz += (-k * it.oz - c * it.vz) * dt;
        it.ox += it.vx * dt; it.oz += it.vz * dt;
        // tangkai teratai membatasi geseran
        const om = Math.hypot(it.ox, it.oz), lim = lily ? 0.9 + it.s : 1.6;
        if (om > lim) { it.ox *= lim / om; it.oz *= lim / om; it.vx *= 0.5; it.vz *= 0.5; }
        const ka = lily ? 2.5 : 0.5;
        it.va += (-ka * it.a - 1.6 * it.va) * dt; it.a += it.va * dt;
        const kt = lily ? 70 : 40, ct = lily ? 4.5 : 5;
        it.vpx += (-kt * it.px - ct * it.vpx) * dt; it.px += it.vpx * dt;
        it.vpz += (-kt * it.pz - ct * it.vpz) * dt; it.pz += it.vpz * dt;
        it.px = Math.max(-0.4, Math.min(0.4, it.px)); it.pz = Math.max(-0.4, Math.min(0.4, it.pz));
        it.vd += (-55 * it.d - 6 * it.vd) * dt; it.d += it.vd * dt;
        it.d = Math.max(-0.03, Math.min(0.03, it.d));
        const energy = Math.abs(it.ox) + Math.abs(it.oz) + Math.abs(it.vx) + Math.abs(it.vz) + Math.abs(it.a) + Math.abs(it.va) * 0.3 +
            Math.abs(it.px) + Math.abs(it.pz) + (Math.abs(it.vpx) + Math.abs(it.vpz)) * 0.1 + Math.abs(it.d) + Math.abs(it.vd) * 0.2;
        if (energy < 0.0015) {
            it.ox = it.oz = it.vx = it.vz = it.a = it.va = it.px = it.pz = it.vpx = it.vpz = it.d = it.vd = 0;
            return false;
        }
        return true;
    }

    // =========================================================
    // 11. UPDATE PER FRAME
    // =========================================================
    let resampleAll = false, resampleIdx = 0, lastClassicLevel = NaN, time = 0;
    function update(delta) {
        if (!items.length) return;
        const dt = Math.min(Math.max(delta || 0.016, 0), 0.05);
        time += dt;
        U.uWPTime.value = time;
        ringsThisFrame = 0;
        gatherPushers(time, dt);

        for (const P of pushers) forNear(P.x, P.z, P.r + 2.6, (it) => interact(it, P, time, dt));

        // tinggi air bisa berubah (slider level air, kuas sungai Terra Paint): cek ulang bertahap
        const classic = typeof getWaterCurrentLevel === 'function' ? getWaterCurrentLevel() : NaN;
        if (classic !== lastClassicLevel) { lastClassicLevel = classic; resampleAll = true; }
        const budget = resampleAll ? items.length : Math.min(items.length, 120);
        for (let i = 0; i < budget; i++) {
            resampleIdx = (resampleIdx + 1) % items.length;
            const it = items[resampleIdx];
            const w = waterAt(it.x, it.z);
            if (w && Math.abs(w.y - it.y) > 0.002) { it.y = w.y; it.src = w.src; writeItem(it); markDirty(it); }
            else if (w) it.src = w.src;
        }
        resampleAll = false;

        if (awake.size) {
            const steps = dt > 1 / 50 ? 2 : 1, sdt = dt / steps;
            for (const it of awake) {
                let alive = true;
                for (let s = 0; s < steps; s++) alive = integrate(it, sdt);
                writeItem(it); markDirty(it);
                if (!alive) awake.delete(it);
            }
        }
    }

    function updateCountUI() {
        const el = document.getElementById('val-waterplant-count');
        if (!el) return;
        let l = 0, f = 0;
        for (const it of items) if (it.t === LILY) { l++; if (it.f) f++; }
        el.textContent = `${l} Teratai · ${f} Bunga · ${items.length - l} Lemna`;
    }

    const API = {
        group, items, params,
        place: placeWaterPlantsAt,
        remove: removeWaterPlantsInRadius,
        clear: clearAllWaterPlants,
        serialize, load, update, waterAt,
        count: () => items.length
    };
    window.PandoraWaterPlants = API;
    window.placeWaterPlantsAt = placeWaterPlantsAt;
    window.removeWaterPlantsInRadius = removeWaterPlantsInRadius;
    window.clearAllWaterPlants = clearAllWaterPlants;
})();
