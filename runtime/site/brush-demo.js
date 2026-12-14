/* PandoraStudio landing: mini editor with two Terra Paint brushes.
   Pine: the "Pinus" plant of Terra Paint (needle atlas + buildTree pine of js/terrain/terra-paint.js, a bit lighter).
   Cliff: the "Tebing" sculpt tool (sculptAt, tool 'cliff'): tiered rock walls, Shift / right click carves down.
   three.js is loaded only when the demo scrolls into view. No inline script (site CSP). */
(function () {
    'use strict';

    var root = document.querySelector('[data-brush-demo]');
    if (!root) return;

    var stage = root.querySelector('.bd-stage');
    var hint = root.querySelector('.bd-hint');
    var hintText = root.querySelector('.bd-hint-text');
    var counter = root.querySelector('[data-bd-count]');
    var cta = root.querySelector('.bd-cta');
    var coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

    var tag = root.querySelector('.ed-tag');
    var buttons = root.querySelectorAll('[data-bd-tool]');

    function loadThree(cb) {
        if (window.THREE) return cb();
        var s = document.createElement('script');
        s.src = root.getAttribute('data-three');
        s.onload = cb;
        s.onerror = function () { root.classList.add('bd-failed'); };
        document.head.appendChild(s);
    }

    var started = false;
    var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
            if (e.isIntersecting && !started) { started = true; loadThree(init); }
            if (window.__bdVisible) window.__bdVisible(e.isIntersecting);
        });
    }, { rootMargin: '300px 0px' });
    io.observe(root);

    function init() {
        var THREE = window.THREE;
        var canvas = document.createElement('canvas');
        var gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (!gl) { root.classList.add('bd-failed'); return; }

        // ---------------- renderer / scene ----------------
        var renderer = new THREE.WebGLRenderer({ canvas: canvas, context: gl, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 1.75));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        stage.appendChild(canvas);

        var BG = 0x0b0c0e;
        var scene = new THREE.Scene();
        scene.background = new THREE.Color(BG);
        scene.fog = new THREE.Fog(BG, 70, 150);

        var camera = new THREE.PerspectiveCamera(32, 2, 0.5, 400);
        var target = new THREE.Vector3(0, 2.2, 0);

        scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x3a2c1e, 0.62));
        var sun = new THREE.DirectionalLight(0xfff0d2, 1.05);
        sun.position.set(26, 38, 18);
        sun.castShadow = true;
        sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
        var sc = sun.shadow.camera;
        sc.left = -24; sc.right = 24; sc.top = 24; sc.bottom = -24; sc.near = 1; sc.far = 110;
        sun.shadow.bias = -0.0006;
        sun.shadow.normalBias = 0.04;
        scene.add(sun);

        // ---------------- terrain: one blank map tile (sculptable height grid) ----------------
        var SIZE = 34, HALF = SIZE / 2, SEG = 128, VN = SEG + 1, CELL = SIZE / SEG;
        var MIN_H = -2.6, MAX_H = 11, SOIL_BOTTOM = -3.2;
        function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
        function sstep(a, b, v) { var t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); }
        function hash(x, y) { var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
        function noise2(x, y) { // value noise, -1..1
            var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
            fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
            var a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
            return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) * 2 - 1;
        }
        function fbm2(x, y) { return noise2(x, y) * 0.6 + noise2(x * 2.1 + 5.3, y * 2.1) * 0.28 + noise2(x * 4.3, y * 4.3 + 9.1) * 0.12; }
        function edge(v) { return sstep(0, 5, HALF - Math.abs(v)); }
        function baseHeight(x, z) {
            var h = 0.55 * Math.sin(x * 0.16) * Math.cos(z * 0.13) + 0.35 * Math.sin((x + z) * 0.085 + 1.2) + 0.2 * Math.cos(x * 0.31 - z * 0.27);
            return 0.12 + (h + 0.9) * 0.55 * edge(x) * edge(z);
        }

        var tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
        tg.rotateX(-Math.PI / 2);
        var tp = tg.attributes.position, P = tp.array;
        var colors = new Float32Array(tp.count * 3);
        var cA = new THREE.Color(0x3b6127), cB = new THREE.Color(0x5f8a35), cC = new THREE.Color(0x7d6c44), tmp = new THREE.Color();
        for (var i = 0; i < tp.count; i++) {
            var x = tp.getX(i), z = tp.getZ(i);
            tp.setY(i, baseHeight(x, z));
            var n = 0.5 + 0.5 * Math.sin(x * 0.23 + Math.cos(z * 0.19) * 1.7) * Math.cos(z * 0.21 - x * 0.11);
            tmp.copy(cA).lerp(cB, n * 0.75 + Math.random() * 0.25);
            tmp.lerp(cC, (1 - edge(x) * edge(z)) * 0.55);
            colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
        }
        tg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        tg.computeVertexNormals();

        function heightAt(x, z) {
            var gx = clamp01(x / SIZE + 0.5) * SEG, gz = clamp01(z / SIZE + 0.5) * SEG;
            var ix = Math.min(SEG - 1, gx | 0), iz = Math.min(SEG - 1, gz | 0), fx = gx - ix, fz = gz - iz, o = iz * VN + ix;
            var a = P[o * 3 + 1], b = P[(o + 1) * 3 + 1], c = P[(o + VN) * 3 + 1], d = P[(o + VN + 1) * 3 + 1];
            return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
        }
        function slopeAt(x, z) { return Math.hypot(heightAt(x + 0.35, z) - heightAt(x - 0.35, z), heightAt(x, z + 0.35) - heightAt(x, z - 0.35)) / 0.7; }

        // grass comes from vertex colors; earth shoulders and layered rock follow the slope, per pixel
        var groundMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 0, specular: 0x000000 });
        groundMat.onBeforeCompile = function (shader) {
            shader.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n' + shader.vertexShader.replace('#include <begin_vertex>',
                '#include <begin_vertex>\nvWP = position; vWN = normal;');
            shader.fragmentShader = 'varying vec3 vWP; varying vec3 vWN;\n' +
                'float tHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' +
                'float tNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(tHash(i), tHash(i+vec2(1.,0.)), f.x), mix(tHash(i+vec2(0.,1.)), tHash(i+1.), f.x), f.y); }\n' +
                shader.fragmentShader.replace('#include <color_fragment>', [
                    '#include <color_fragment>',
                    '{ float slope = 1. - normalize(vWN).y, nz = tNoise(vWP.xz * 1.3) - .5;',
                    '  float along = vWP.x + vWP.z, y = vWP.y + tNoise(vWP.xz * .55) * .9;',
                    '  float band = tHash(vec2(floor(y * 1.7), 3.)), seam = smoothstep(.0, .14, fract(y * 1.7));',
                    '  vec3 rock = mix(vec3(.30, .27, .24), vec3(.56, .51, .43), band) * (.62 + .38 * seam);',
                    '  rock *= .78 + .3 * tNoise(vec2(along * 2.4, vWP.y * .7)) + .18 * tNoise(vec2(along * 7., vWP.y * 6.));',
                    '  vec3 earth = vec3(.43, .34, .21) * (.85 + .3 * tNoise(vWP.xz * 4.));',
                    '  diffuseColor.rgb = mix(diffuseColor.rgb, earth, max(smoothstep(.06, .2, slope + nz * .1), smoothstep(-.1, -1.1, vWP.y)));',
                    '  diffuseColor.rgb = mix(diffuseColor.rgb, rock, smoothstep(.22, .42, slope + nz * .16)); }'
                ].join('\n'));
        };
        var terrain = new THREE.Mesh(tg, groundMat);
        terrain.receiveShadow = true;
        terrain.castShadow = true;
        terrain.frustumCulled = false;
        scene.add(terrain);

        // soil walls under the tile border (no top face, so carved ground stays visible)
        var soilColors = [0x5b4330, 0x4a3626, 0x3e2e22];
        [[0, 1], [0, -1], [1, 1], [1, -1]].forEach(function (side, si) {
            var pos = [], idx = [];
            for (var k = 0; k <= SEG; k++) {
                var t = -HALF + k * CELL, x = side[0] ? side[1] * HALF : t, z = side[0] ? t : side[1] * HALF;
                pos.push(x, heightAt(x, z), z, x, SOIL_BOTTOM, z);
                if (k < SEG) { var a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
            }
            var g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
            g.setIndex(idx);
            scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: soilColors[si % 3], side: THREE.DoubleSide })));
        });

        var grid = new THREE.GridHelper(240, 120, 0x2a2b30, 0x17181b);
        grid.position.y = -4.2;
        scene.add(grid);

        // ---------------- Pinus: Terra Paint pine (needle atlas + tree geometry) ----------------
        function needleTexture() {
            var Wa = 1024, Ha = 1024, cv = document.createElement('canvas'); cv.width = Wa; cv.height = Ha;
            var x = cv.getContext('2d');
            x.fillStyle = '#fff'; x.fillRect(0, Ha - 8, 8, 8); // opaque texel at uv(0,0) for the bark
            var R = function (a, b) { return a + Math.random() * (b - a); };
            x.lineCap = 'round';
            function shoot(x0, y0, x1, y1, len, n) {
                var bend = R(-25, 25), at = function (t) { return [x0 + (x1 - x0) * t + bend * Math.sin(Math.PI * t), y0 + (y1 - y0) * t]; };
                var ang = function (t) { var a = at(Math.max(0, t - 0.01)), b = at(Math.min(1, t + 0.01)); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
                x.strokeStyle = 'rgb(120,104,88)'; x.lineWidth = 6; x.beginPath();
                for (var i = 0; i <= 12; i++) { var q = at(i / 12 * 0.85); if (i) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); }
                x.stroke();
                for (i = 0; i < n; i++) {
                    var t = 0.06 + 0.94 * Math.pow(i / n, 0.8), p = at(t), sd = i % 2 ? 1 : -1, A = ang(t) + sd * R(0.22, 0.5) * (1 - t * 0.3);
                    var L = len * R(0.75, 1.1) * (0.75 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.1))), g = (R(130, 205) + t * 35) | 0;
                    var cx = p[0] + Math.cos(A) * L, cy = p[1] + Math.sin(A) * L, bw = sd * R(2, 6);
                    x.strokeStyle = 'rgb(' + (g - 8) + ',' + g + ',' + (g - 20) + ')'; x.lineWidth = R(3.4, 4.6);
                    x.beginPath(); x.moveTo(p[0], p[1]); x.quadraticCurveTo((p[0] + cx) / 2 + bw, (p[1] + cy) / 2, cx, cy); x.stroke();
                }
                var tip = at(1); x.fillStyle = 'rgb(205,190,150)'; x.beginPath(); x.ellipse(tip[0], tip[1] + 6, 7, 12, 0, 0, 6.283); x.fill();
            }
            [0, 512].forEach(function (ox) {
                var bx = ox + 256, by = Ha - 30;
                x.strokeStyle = 'rgb(118,100,84)'; x.lineWidth = 9; x.beginPath(); x.moveTo(bx, by); x.lineTo(bx, by - 170); x.stroke();
                shoot(bx, by - 150, bx - R(120, 170), R(170, 260), 150, 52);
                shoot(bx, by - 150, bx + R(120, 170), R(170, 260), 150, 52);
                shoot(bx, by - 40, bx + R(-30, 30), 50, 165, 80);
            });
            // half size, then colour the transparent pixels from their neighbours so mipmaps keep no dark fringe
            var S = 512, c2 = document.createElement('canvas'); c2.width = c2.height = S;
            var x2 = c2.getContext('2d'); x2.drawImage(cv, 0, 0, S, S);
            var d = x2.getImageData(0, 0, S, S).data, filled = new Uint8Array(S * S), mr = 0, mg = 0, mb = 0, mc = 0, j;
            for (j = 0; j < S * S; j++) if (d[j * 4 + 3] > 8) { filled[j] = 1; mr += d[j * 4]; mg += d[j * 4 + 1]; mb += d[j * 4 + 2]; mc++; }
            for (var pass = 0; pass < 6; pass++) {
                var next = filled.slice();
                for (var yy = 1; yy < S - 1; yy++) for (var xx = 1; xx < S - 1; xx++) {
                    var o = yy * S + xx; if (filled[o]) continue;
                    var from = filled[o - 1] ? o - 1 : filled[o + 1] ? o + 1 : filled[o - S] ? o - S : filled[o + S] ? o + S : -1;
                    if (from < 0) continue;
                    d[o * 4] = d[from * 4]; d[o * 4 + 1] = d[from * 4 + 1]; d[o * 4 + 2] = d[from * 4 + 2]; next[o] = 1;
                }
                filled = next;
            }
            for (j = 0; j < S * S; j++) if (!filled[j]) { d[j * 4] = mr / mc; d[j * 4 + 1] = mg / mc; d[j * 4 + 2] = mb / mc; }
            var out = new Uint8Array(S * S * 4);
            for (var row = 0; row < S; row++) out.set(d.subarray((S - 1 - row) * S * 4, (S - row) * S * 4), row * S * 4); // flipped for GL
            var tex = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
            tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
            return tex;
        }

        var V3 = THREE.Vector3, UP = new V3(0, 1, 0);
        function rnd(a, b) { return a + Math.random() * (b - a); }
        function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

        var PINES = [ // same three styles as TREE_STYLES (pine) in terra-paint.js
            { h: 11, r: 0.26, cb: 0.2, bl: 2.8, wh: 0.46, nb: 6, lean: 0.015, bend: 0.03, lsz: 1 },
            { h: 13, r: 0.32, cb: 0.22, bl: 3.2, wh: 0.48, nb: 7, lean: 0.02, bend: 0.04, lsz: 1.05 },
            { h: 15.5, r: 0.36, cb: 0.24, bl: 3.4, wh: 0.52, nb: 7, lean: 0.02, bend: 0.05, lsz: 1.1 }
        ];
        var LITE = coarse ? 1.6 : 1.3; // fewer whorls and twigs than the editor, so a whole forest stays smooth

        function buildPine(T) {
            var g = { p: [], c: [], n: [], u: [], i: [] }, UVX = 0.002, UVY = 0.002, bseed = Math.random() * 100;
            function vtx(x, y, z, col, nx, ny, nz) {
                g.p.push(x, y, z); g.c.push(col[0], col[1], col[2]); g.n.push(nx, ny, nz); g.u.push(UVX, UVY);
                return g.p.length / 3 - 1;
            }
            function barkCol(ang, y) {
                var ca = Math.cos(ang), sa = Math.sin(ang), n = noise2(ca * 1.1 + bseed, y * 2.4 + sa * 1.1) * 0.5 + 0.5, st = noise2(ca * 2.2 + bseed, sa * 2.2 + y * 0.5);
                var c = mixc([0.3, 0.25, 0.21], [0.52, 0.45, 0.38], clamp01(n * 0.85 + st * 0.3 + 0.08));
                var pl = noise2(ca * 2.6 + bseed, y * 3.2);
                if (pl > 0.3) c = mixc(c, [0.46, 0.34, 0.26], Math.min(1, (pl - 0.3) * 2.2) * 0.4);
                if (y > 2) c = mixc(c, [0.2, 0.18, 0.14], sstep(2, 5, y) * 0.55);
                return c;
            }
            function limb(pts, radsIn) {
                var rads = radsIn.map(function (r) { return Math.max(r, 0.011); }), n = pts.length, r0 = rads[0];
                var S = r0 > 0.12 ? 8 : r0 > 0.05 ? 5 : 3, base = g.p.length / 3, RW = S + 1, a = null, i, k;
                for (i = 0; i < n; i++) {
                    var d = (i < n - 1 ? pts[i + 1].clone().sub(pts[i]) : pts[i].clone().sub(pts[i - 1])).normalize();
                    if (!a) a = new V3().crossVectors(d, Math.abs(d.y) < 0.9 ? UP : new V3(1, 0, 0)).normalize(); else a.addScaledVector(d, -a.dot(d)).normalize();
                    var b = new V3().crossVectors(d, a).normalize(), o = pts[i], r = rads[i];
                    for (k = 0; k <= S; k++) {
                        var t = k / S * 6.283, ca = Math.cos(t), sa = Math.sin(t), nx = a.x * ca + b.x * sa, ny = a.y * ca + b.y * sa, nz = a.z * ca + b.z * sa;
                        vtx(o.x + nx * r, o.y + ny * r, o.z + nz * r, barkCol(t, o.y), nx, ny, nz);
                    }
                }
                for (i = 0; i < n - 1; i++) for (k = 0; k < S; k++) { var q = base + i * RW + k; g.i.push(q, q + 1, q + RW, q + 1, q + RW + 1, q + RW); }
            }
            var la = rnd(0, 6.283), H = T.h * rnd(0.9, 1.1), r0 = T.r * rnd(0.9, 1.1), bph = rnd(0, 6.283), ba = la + rnd(-1, 1);
            var leanX = Math.cos(la) * T.lean, leanZ = Math.sin(la) * T.lean;
            function at(y) {
                var t = Math.max(0, y) / H, b = T.bend * Math.sin(t * Math.PI * 1.25 + bph) * t * 1.6 + T.bend * 0.25 * Math.sin(t * 9 + bph) * t;
                return new V3(leanX * y + Math.cos(ba) * b, y, leanZ * y + Math.sin(ba) * b);
            }
            function rAt(y) { return r0 * Math.pow(1 - clamp01((y + 0.25) / (H + 0.25)), 0.8) + 0.014; }
            var i, k, pts = [], rads = [];
            for (i = 0; i <= 14; i++) {
                var yy = -0.25 + (H + 0.25) * i / 14, rr = rAt(yy);
                if (i < 3) rr *= 1 + 0.9 * Math.pow(1 - i / 3, 2);
                pts.push(at(yy)); rads.push(rr);
            }
            limb(pts, rads);

            function needleCol(edgeK, rel) {
                var b = Math.random() < 0.06 ? mixc([0.5, 0.48, 0.28], [0.62, 0.58, 0.34], Math.random()) : mixc([0.3, 0.35, 0.19], [0.6, 0.64, 0.4], Math.random() * (0.35 + 0.65 * edgeK));
                return b.map(function (v) { return Math.min(1, v * (0.78 + 0.32 * edgeK) * (0.9 + 0.2 * rel) * 1.15); });
            }
            // one needle shoot: crossed cards around the shoot axis
            function tuft(B, dir, L, col, Nn, planes) {
                var a0 = new V3().crossVectors(dir, Math.abs(dir.y) < 0.95 ? UP : new V3(1, 0, 0)).normalize(), b0 = new V3().crossVectors(dir, a0).normalize(), Wd = L * 0.5, rot = rnd(0, 1);
                for (var k = 0; k < planes; k++) {
                    var th = (k / planes + rot) * Math.PI, sd = a0.clone().multiplyScalar(Math.cos(th)).addScaledVector(b0, Math.sin(th)), u0 = Math.random() < 0.5 ? 0 : 0.5;
                    var c0 = B.clone().addScaledVector(sd, -Wd), c1 = B.clone().addScaledVector(sd, Wd), c2 = c1.clone().addScaledVector(dir, L), c3 = c0.clone().addScaledVector(dir, L);
                    var vv = [[c0, 0, 0], [c1, 0.5, 0], [c2, 0.5, 1], [c3, 0, 1]].map(function (q) {
                        UVX = u0 + q[1] * 0.998 + 0.001; UVY = q[2] * 0.97 + 0.02;
                        // soft crown volume: blend the card normal with the direction away from the trunk
                        var p = q[0], n = new V3(p.x, 0, p.z).normalize().multiplyScalar(0.6).addScaledVector(Nn, 0.6).normalize();
                        return vtx(p.x, p.y, p.z, col, n.x, n.y, n.z);
                    });
                    g.i.push(vv[0], vv[1], vv[2], vv[0], vv[2], vv[3]);
                }
                UVX = UVY = 0.002;
            }
            var cb = H * T.cb, topY = H * 0.97;
            function twig(B, dir, L, rel, edgeK, planes) {
                var Ls = L * T.lsz;
                if (B.y + Math.min(0, dir.y) * Ls < 0.2) { if (B.y < 0.25) return; dir = dir.clone(); dir.y = Math.max(dir.y, (0.2 - B.y) / Ls); dir.normalize(); }
                var Nn = dir.clone().setY(0).normalize().addScaledVector(UP, 0.8).normalize();
                tuft(B, dir, Ls * (LITE > 1.4 ? 1.25 : 1.12), needleCol(edgeK, rel), Nn, planes || 2);
            }
            var wi = 0;
            for (var y = cb; y < topY - 0.25; y += T.wh * LITE * rnd(0.8, 1.2), wi++) {
                var rel = (y - cb) / Math.max(0.5, topY - cb), nB = Math.max(4, Math.round(T.nb * (1 - rel * 0.35))), rot = wi * 2.4;
                for (var b = 0; b < nB; b++) {
                    var a = rot + b / nB * 6.283 + rnd(-0.3, 0.3), out = new V3(Math.cos(a), 0, Math.sin(a));
                    var Lb = (T.bl * Math.pow(1 - rel, 1.05) * (rel < 0.08 ? 0.85 + rel * 1.9 : 1) + 0.25) * rnd(0.82, 1.15);
                    var pitch = -0.32 + 0.55 * rel + rnd(-0.06, 0.06), sag = Lb * (0.16 + 0.12 * (1 - rel)), upTip = Lb * 0.22;
                    var P0 = at(y), bp = [], br = [], rb = Math.max(0.018, Math.min(0.075, rAt(y) * 0.32));
                    for (k = 0; k <= 4; k++) {
                        var t = k / 4;
                        bp.push(P0.clone().addScaledVector(out, Lb * t).add(new V3(0, Math.sin(pitch) * Lb * t - sag * t * t + upTip * Math.pow(t, 3), 0)));
                        br.push(rb * (1 - t * 0.8));
                    }
                    var minY = 1e9, floor = Math.min(0.45, P0.y * 0.6);
                    bp.forEach(function (q) { minY = Math.min(minY, q.y); });
                    if (minY < floor) {
                        var f = Math.max(0, (P0.y - floor) / Math.max(1e-3, P0.y - minY));
                        bp.forEach(function (q) { if (q.y < P0.y) q.y = P0.y + (q.y - P0.y) * f; });
                    }
                    bp[0].addScaledVector(out, -rAt(y) * 0.6); limb(bp, br);
                    var step = (0.32 + 0.08 * Lb / T.bl) * LITE;
                    for (t = Math.max(0.06, 0.3 / Lb); t < 0.97; t += step / Lb) {
                        k = Math.min(3, Math.floor(t * 4));
                        var q = bp[k].clone().lerp(bp[k + 1], t * 4 - k), tl = (0.55 + 0.5 * (1 - t)) * Math.min(1, 0.45 + Lb * 0.35), ek = 0.4 + 0.6 * t, d;
                        for (var sd = -1; sd <= 1; sd += 2) {
                            d = out.clone().applyAxisAngle(UP, sd * rnd(0.55, 1.0)); d.y = rnd(-0.45, -0.1) * (1 - rel * 0.5); d.normalize();
                            twig(q.clone().addScaledVector(d, -tl * 0.15), d, tl, rel, ek);
                        }
                        if (Math.random() < 0.55) { d = out.clone().applyAxisAngle(UP, rnd(-0.5, 0.5)); d.y = rnd(0.25, 0.7); d.normalize(); twig(q, d, tl * 0.75, rel, Math.min(1, ek + 0.2)); }
                        if (Math.random() < 0.4) { d = out.clone().applyAxisAngle(UP, rnd(-0.6, 0.6)); d.y = rnd(-1, -0.6); d.normalize(); twig(q, d, tl * 0.7, rel, ek * 0.7); }
                    }
                    var tip = bp[4], td = tip.clone().sub(bp[3]).normalize(); td.y += 0.15; td.normalize();
                    twig(tip.clone().addScaledVector(td, -0.2), td, 0.75, rel, 1);
                }
            }
            for (y = topY - 0.6; y < H + 0.1; y += 0.22) {
                var c = at(Math.min(H, y)), fk = (y - (topY - 0.6)) / (H + 0.1 - (topY - 0.6));
                for (var w = 0; w < 3; w++) {
                    var an = w / 3 * 6.283 + y * 3, dv = new V3(Math.cos(an) * (0.7 - fk * 0.5), 1, Math.sin(an) * (0.7 - fk * 0.5)).normalize();
                    twig(c, dv, 0.55 * (1 - fk * 0.5), 1, 1);
                }
            }
            twig(at(H).clone().addScaledVector(UP, -0.25), UP.clone(), 0.7, 1, 1);

            var geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3));
            geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
            geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.u, 2));
            geo.setIndex(g.i);
            return geo;
        }

        var needles = needleTexture();
        var windUniform = { value: 0 };
        function sway(shader) {
            shader.uniforms.uTime = windUniform;
            shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>',
                '#include <begin_vertex>\n' +
                '#ifdef USE_INSTANCING\n' +
                '{ float hh = max(position.y, 0.), ph = uTime * 1.4 + instanceMatrix[3][0] * .6 + instanceMatrix[3][2] * .4;\n' +
                '  transformed.x += (sin(ph) + .4 * sin(ph * 2.3)) * .0016 * hh * hh; transformed.z += cos(ph * .8) * .0008 * hh * hh; }\n' +
                '#endif');
        }
        var pineMat = new THREE.MeshLambertMaterial({ map: needles, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide, emissive: 0x070c05 });
        pineMat.onBeforeCompile = function (shader) {
            sway(shader);
            // needle cards keep the front-face lighting on both sides, so the crown never turns black
            shader.fragmentShader = shader.fragmentShader.replace(/gl_FrontFacing/g, 'true');
        };
        var pineDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: needles, alphaTest: 0.4, side: THREE.DoubleSide });
        pineDepth.onBeforeCompile = sway;

        var MAX_TREES = coarse ? 70 : 130;
        var variants = PINES.map(function (style) {
            var m = new THREE.InstancedMesh(buildPine(style), pineMat, MAX_TREES);
            m.castShadow = true;
            m.receiveShadow = !coarse;
            m.customDepthMaterial = pineDepth;
            // r128 sizes instanceColor from the current count: create it before count drops to 0
            m.setColorAt(0, new THREE.Color(1, 1, 1));
            m.instanceColor.setUsage(THREE.DynamicDrawUsage);
            m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            m.count = 0;
            m.frustumCulled = false;
            scene.add(m);
            return { mesh: m, list: [] };
        });

        var trees = []; // oldest first
        var mTmp = new THREE.Matrix4(), qTmp = new THREE.Quaternion(), vPos = new V3(), vScl = new V3(), cTmp = new THREE.Color();

        function writeTree(tr) {
            var s = tr.scale * tr.grow;
            vPos.set(tr.x, tr.y - 0.08, tr.z);
            qTmp.setFromAxisAngle(UP, tr.yaw);
            vScl.set(s, s, s);
            mTmp.compose(vPos, qTmp, vScl);
            tr.v.mesh.setMatrixAt(tr.index, mTmp);
            tr.v.mesh.instanceMatrix.needsUpdate = true;
        }
        function tintTree(tr) {
            cTmp.setRGB(tr.tint[0], tr.tint[1], tr.tint[2]);
            tr.v.mesh.setColorAt(tr.index, cTmp);
            tr.v.mesh.instanceColor.needsUpdate = true;
        }
        function removeTree(tr) {
            var v = tr.v, last = v.list.pop();
            if (last !== tr) { last.index = tr.index; v.list[tr.index] = last; tintTree(last); writeTree(last); }
            v.mesh.count = v.list.length;
            trees.splice(trees.indexOf(tr), 1);
            updateCounter();
        }
        function updateCounter() {
            if (counter) counter.textContent = trees.length + (trees.length === 1 ? ' pine' : ' pines');
        }
        function tooClose(x, z, minD) {
            for (var i = 0; i < trees.length; i++) {
                var dx = trees[i].x - x, dz = trees[i].z - z;
                if (dx * dx + dz * dz < minD * minD) return true;
            }
            return false;
        }
        var planted = 0;
        function plant(x, z) {
            if (Math.abs(x) > HALF - 1.2 || Math.abs(z) > HALF - 1.2 || slopeAt(x, z) > 0.75) return false;
            var scale = 0.3 + Math.random() * 0.14;
            if (tooClose(x, z, 0.9 + scale * 2.4)) return false;
            if (trees.length >= MAX_TREES) removeTree(trees[0]);
            var v = variants[(Math.random() * variants.length) | 0], warm = Math.random();
            var tr = {
                v: v, index: v.list.length, x: x, z: z, y: heightAt(x, z), yaw: Math.random() * Math.PI * 2, scale: scale,
                tint: [0.9 + warm * 0.14, 0.94 + Math.random() * 0.1, 0.9 + (1 - warm) * 0.08],
                grow: 0.001, born: clock
            };
            v.list.push(tr);
            v.mesh.count = v.list.length;
            trees.push(tr);
            tintTree(tr);
            writeTree(tr);
            planted++;
            updateCounter();
            if (planted >= 18 && cta && !cta.classList.contains('on')) cta.classList.add('on');
            return true;
        }

        // ---------------- Tebing: Terra Paint cliff sculpt ----------------
        var CLIFF_H = 5, flatH = 0, strokeSeed = 0, terrainDirty = false;
        function sculpt(cx, cz, dt, inv) {
            var R = BRUSH.cliff.r, rp = R * 1.35, sgn = inv ? -1 : 1;
            var x0 = Math.max(1, Math.floor((cx - rp + HALF) / CELL)), x1 = Math.min(SEG - 1, Math.ceil((cx + rp + HALF) / CELL));
            var z0 = Math.max(1, Math.floor((cz - rp + HALF) / CELL)), z1 = Math.min(SEG - 1, Math.ceil((cz + rp + HALF) / CELL));
            if (x0 > x1 || z0 > z1) return;
            var i, j, o;
            for (j = z0; j <= z1; j++) for (i = x0; i <= x1; i++) {
                var x = i * CELL - HALF, z = j * CELL - HALF;
                var dw = Math.hypot(x - cx, z - cz) / R + fbm2(x * 0.3 + strokeSeed, z * 0.3) * 0.34 + noise2(x * 0.9, z * 0.9) * 0.04;
                var prof = sstep(1, 0.74, dw);
                if (prof <= 0) continue;
                var st = 1.5 + 0.8 * (noise2(x * 0.09, z * 0.09) * 0.5 + 0.5);
                var rel0 = CLIFF_H * prof / st, rel = Math.floor(rel0) + sstep(0.3, 0.8, rel0 - Math.floor(rel0));
                rel = rel0 + (rel - rel0) * sstep(0.12, 0.4, prof);
                var tgt = flatH + sgn * (Math.min(rel * st, CLIFF_H) + fbm2(x * 0.8, z * 0.8) * 0.45 * prof * prof);
                tgt = Math.max(MIN_H, Math.min(MAX_H, tgt));
                o = (j * VN + i) * 3 + 1;
                var border = sstep(0.2, 1.6, HALF - Math.max(Math.abs(x), Math.abs(z)));
                if ((tgt - P[o]) * sgn > 0) P[o] += (tgt - P[o]) * Math.min(1, dt * 11) * border;
            }
            for (j = z0; j <= z1; j++) for (i = x0; i <= x1; i++) { // drop one-vertex spikes and holes
                o = j * VN + i;
                var a = P[(o - 1) * 3 + 1], b = P[(o + 1) * 3 + 1], c = P[(o - VN) * 3 + 1], d = P[(o + VN) * 3 + 1];
                if (P[o * 3 + 1] > Math.max(a, b, c, d) + 0.6 || P[o * 3 + 1] < Math.min(a, b, c, d) - 0.6) P[o * 3 + 1] = (a + b + c + d) / 4;
            }
            terrainDirty = true;
            // pines follow the new ground; the ones left on a wall are removed
            for (i = trees.length - 1; i >= 0; i--) {
                var tr = trees[i];
                if (Math.hypot(tr.x - cx, tr.z - cz) > rp + 0.6) continue;
                if (slopeAt(tr.x, tr.z) > 0.95) removeTree(tr);
                else { tr.y = heightAt(tr.x, tr.z); writeTree(tr); }
            }
        }

        // ---------------- brush cursor (draped over the ground) ----------------
        var BRUSH = {
            pine: { r: 3.2, color: 0xffffff, hint: coarse ? 'Tap to start, then drag to paint pines' : 'Click & drag to paint pines', tag: 'brush: pine · radius 4.0' },
            cliff: { r: 3.6, color: 0xffb454, hint: coarse ? 'Tap to start, then drag to raise cliffs' : 'Click & drag to raise cliffs', tag: coarse ? 'brush: cliff · radius 4.5' : 'brush: cliff · shift / right click: carve' }
        };
        var tool = 'pine';
        var RSEG = 72;
        var ringGeo = new THREE.BufferGeometry();
        ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RSEG + 1) * 2 * 3), 3));
        var ringIdx = [];
        for (i = 0; i < RSEG; i++) ringIdx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
        ringGeo.setIndex(ringIdx);
        var cursorMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
        var cursor = new THREE.Mesh(ringGeo, cursorMat);
        cursor.visible = false;
        cursor.frustumCulled = false;
        cursor.renderOrder = 5;
        scene.add(cursor);

        function drapeCursor() {
            if (!hit) return;
            var arr = ringGeo.attributes.position.array, R = BRUSH[tool].r;
            for (var s = 0; s <= RSEG; s++) {
                var a = s / RSEG * Math.PI * 2;
                for (var k = 0; k < 2; k++) {
                    var rr = R - k * 0.18, x = hit.x + Math.cos(a) * rr, z = hit.z + Math.sin(a) * rr, o = (s * 2 + k) * 3;
                    arr[o] = x; arr[o + 1] = heightAt(x, z) + 0.08; arr[o + 2] = z;
                }
            }
            ringGeo.attributes.position.needsUpdate = true;
        }

        var raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = null, hitV = new V3();
        var painting = false, carving = false, armed = !coarse, lastPaint = 0, everPainted = false, pointer = null;

        // march the pointer ray over the height grid
        function pick(ev) {
            var r = canvas.getBoundingClientRect();
            pointer = { clientX: ev.clientX, clientY: ev.clientY };
            ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
            raycaster.setFromCamera(ndc, camera);
            var o = raycaster.ray.origin, d = raycaster.ray.direction, prev = 0;
            hit = null;
            for (var t = 20; t < 120; t += 0.25) {
                var x = o.x + d.x * t, z = o.z + d.z * t;
                if (Math.abs(x) <= HALF && Math.abs(z) <= HALF && o.y + d.y * t <= heightAt(x, z)) {
                    var lo = prev, hi = t;
                    for (var k = 0; k < 6; k++) {
                        var m = (lo + hi) / 2;
                        if (o.y + d.y * m <= heightAt(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m;
                    }
                    hit = hitV.set(o.x + d.x * hi, o.y + d.y * hi, o.z + d.z * hi);
                    break;
                }
                prev = t;
            }
            cursor.visible = !!hit;
            drapeCursor();
        }

        function dab(count) {
            if (!hit) return;
            for (var k = 0; k < count; k++) {
                var a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * BRUSH.pine.r;
                plant(hit.x + Math.cos(a) * r, hit.z + Math.sin(a) * r);
            }
        }
        function erase() {
            if (!hit) return;
            for (var i = trees.length - 1; i >= 0; i--) if (Math.hypot(trees[i].x - hit.x, trees[i].z - hit.z) < BRUSH.pine.r) removeTree(trees[i]);
        }

        function arm() {
            armed = true;
            canvas.style.touchAction = 'none';
            root.classList.add('bd-armed');
        }
        function hideHint() {
            if (!everPainted) { everPainted = true; if (hint) hint.classList.add('off'); }
        }
        function setTool(name) {
            tool = name;
            var b = BRUSH[name];
            cursorMat.color.setHex(b.color);
            if (hintText) hintText.textContent = b.hint;
            if (tag) tag.textContent = b.tag;
            buttons.forEach(function (el) { el.setAttribute('aria-pressed', el.getAttribute('data-bd-tool') === name ? 'true' : 'false'); });
            everPainted = false;
            if (hint) hint.classList.remove('off');
            drapeCursor();
        }
        buttons.forEach(function (el) {
            el.addEventListener('click', function () { setTool(el.getAttribute('data-bd-tool')); idleT = 0; });
        });
        setTool('pine');

        canvas.style.touchAction = coarse ? 'pan-y' : 'none';
        canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
        canvas.addEventListener('pointerdown', function (ev) {
            if (!armed) { arm(); pick(ev); return; }
            ev.preventDefault();
            canvas.setPointerCapture && canvas.setPointerCapture(ev.pointerId);
            pick(ev);
            if (!hit) return;
            painting = true;
            carving = ev.shiftKey || ev.button === 2;
            lastDab = hit.clone();
            flatH = heightAt(hit.x, hit.z);
            strokeSeed = Math.random() * 40;
            if (tool === 'pine') { if (carving) erase(); else dab(4); }
            lastPaint = clock;
            hideHint();
            idleT = 0;
        });
        var lastDab = null;
        canvas.addEventListener('pointermove', function (ev) {
            if (!armed && ev.pointerType !== 'mouse') return;
            pick(ev);
            idleT = 0;
            // fast pine strokes: drop a dab every ~1.6 m along the path, not only once per frame
            if (painting && hit && tool === 'pine') {
                if (!lastDab) lastDab = hit.clone();
                var d = lastDab.distanceTo(hit);
                if (d > 1.6) {
                    var steps = Math.min(12, Math.floor(d / 1.6)), end = hit.clone();
                    for (var s = 1; s <= steps; s++) { hit.copy(lastDab).lerp(end, s / steps); if (carving) erase(); else dab(2); }
                    hit.copy(end);
                    lastDab.copy(end);
                    lastPaint = clock;
                }
            }
        });
        function stop() { painting = false; lastDab = null; }
        canvas.addEventListener('pointerup', stop);
        canvas.addEventListener('pointercancel', stop);
        canvas.addEventListener('pointerleave', function (ev) { if (ev.pointerType === 'mouse') cursor.visible = false; stop(); });

        // ---------------- camera, sizing, loop ----------------
        var orbit = 0.72, idleT = 10, clock = 0, visible = true, last = performance.now();
        function placeCamera() {
            var dist = 50;
            camera.position.set(Math.sin(orbit) * dist, 25, Math.cos(orbit) * dist);
            camera.lookAt(target);
        }
        function resize() {
            var w = stage.clientWidth, h = stage.clientHeight;
            if (!w || !h) return;
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            // keep the whole tile in frame on narrow screens
            camera.fov = w / h < 1.2 ? 50 : 30;
            camera.updateProjectionMatrix();
        }
        new ResizeObserver(resize).observe(stage);
        resize();
        placeCamera();

        window.__bdVisible = function (v) {
            visible = v;
            if (!v && coarse && armed) { armed = false; canvas.style.touchAction = 'pan-y'; root.classList.remove('bd-armed'); }
        };

        // a few seed trees so the map never looks empty on first sight
        clock = -10;
        [[-8, -5], [-6, -8], [-10.5, -2.5], [9, 7], [11, 4]].forEach(function (p) { plant(p[0], p[1]); });
        trees.forEach(function (t) { t.grow = 1; writeTree(t); });
        planted = 0;
        clock = 0;

        function easeOutBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

        function frame(now) {
            requestAnimationFrame(frame);
            var dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            if (!visible) return;
            clock += dt;
            idleT += dt;
            windUniform.value = clock;

            if (painting && hit) {
                if (tool === 'cliff') {
                    // a fast drag is filled in, so the wall stays continuous
                    var from = lastDab || hit, dist = Math.hypot(hit.x - from.x, hit.z - from.z), n = Math.max(1, Math.min(6, Math.ceil(dist / 1.2)));
                    for (var s = 1; s <= n; s++) sculpt(from.x + (hit.x - from.x) * s / n, from.z + (hit.z - from.z) * s / n, dt, carving);
                    if (lastDab) lastDab.copy(hit);
                } else if (clock - lastPaint > 0.08) {
                    if (carving) erase(); else dab(2);
                    lastPaint = clock;
                }
            }
            if (terrainDirty) {
                terrainDirty = false;
                tp.needsUpdate = true;
                tg.computeVertexNormals();
                if (pointer) pick(pointer);
            }

            for (var i = 0; i < trees.length; i++) {
                var tr = trees[i];
                if (tr.grow < 1) {
                    var k = Math.min(1, (clock - tr.born) / 0.55);
                    tr.grow = reduced ? 1 : Math.max(0.001, easeOutBack(k));
                    if (k >= 1) tr.grow = 1;
                    writeTree(tr);
                }
            }

            // slow turntable while nobody is painting
            if (!reduced && !painting && idleT > 2.5) { orbit += dt * 0.05; placeCamera(); }

            renderer.render(scene, camera);
        }
        requestAnimationFrame(frame);
        root.classList.add('bd-ready');
    }
})();
