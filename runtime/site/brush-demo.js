/* PandoraStudio landing: "Pine brush" mini editor.
   A small blank map where visitors paint pine trees with one brush. Same conifer construction as the
   engine (js/trees/reference-conifer.js): tiered, drooping boughs with a jagged frond texture.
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

    if (coarse && hintText) hintText.textContent = 'Tap to start, then drag to paint pines';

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

        // ---------------- terrain: one blank map tile ----------------
        var SIZE = 34, HALF = SIZE / 2;
        function edge(v) { var t = Math.min(1, (HALF - Math.abs(v)) / 5); return t * t * (3 - 2 * t); }
        function heightAt(x, z) {
            var h = 0.55 * Math.sin(x * 0.16) * Math.cos(z * 0.13) + 0.35 * Math.sin((x + z) * 0.085 + 1.2) + 0.2 * Math.cos(x * 0.31 - z * 0.27);
            return 0.12 + (h + 0.9) * 0.55 * edge(x) * edge(z);
        }

        var tg = new THREE.PlaneGeometry(SIZE, SIZE, 80, 80);
        tg.rotateX(-Math.PI / 2);
        var tp = tg.attributes.position;
        var colors = new Float32Array(tp.count * 3);
        var cA = new THREE.Color(0x3b6127), cB = new THREE.Color(0x5f8a35), cC = new THREE.Color(0x7d6c44), tmp = new THREE.Color();
        for (var i = 0; i < tp.count; i++) {
            var x = tp.getX(i), z = tp.getZ(i);
            tp.setY(i, heightAt(x, z));
            var n = 0.5 + 0.5 * Math.sin(x * 0.23 + Math.cos(z * 0.19) * 1.7) * Math.cos(z * 0.21 - x * 0.11);
            tmp.copy(cA).lerp(cB, n * 0.75 + Math.random() * 0.25);
            var e = 1 - edge(x) * edge(z);
            tmp.lerp(cC, e * 0.55);
            colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
        }
        tg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        tg.computeVertexNormals();
        var terrain = new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ vertexColors: true }));
        terrain.receiveShadow = true;
        scene.add(terrain);

        // soil block under the tile, so it reads as a map chunk floating in the editor void
        var soil = new THREE.Mesh(new THREE.BoxGeometry(SIZE, 3, SIZE), [
            new THREE.MeshLambertMaterial({ color: 0x5b4330 }), new THREE.MeshLambertMaterial({ color: 0x5b4330 }),
            new THREE.MeshLambertMaterial({ color: 0x3e2e22 }), new THREE.MeshLambertMaterial({ color: 0x2a2019 }),
            new THREE.MeshLambertMaterial({ color: 0x4a3626 }), new THREE.MeshLambertMaterial({ color: 0x4a3626 })
        ]);
        soil.position.y = 0.12 - 1.5;
        soil.receiveShadow = true;
        scene.add(soil);

        var grid = new THREE.GridHelper(240, 120, 0x2a2b30, 0x17181b);
        grid.position.y = -4.2;
        scene.add(grid);

        // ---------------- pine assets (ported from the engine conifer) ----------------
        function frondTexture() {
            var S = 256, c = document.createElement('canvas');
            c.width = c.height = S;
            var ctx = c.getContext('2d'), center = S / 2;
            var dark = [31, 61, 36], mid = [76, 122, 44], light = [170, 196, 76];
            function shade(v) {
                var a = v < 0.6 ? dark : mid, b = v < 0.6 ? mid : light, t = v < 0.6 ? v / 0.6 : (v - 0.6) / 0.4;
                return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')';
            }
            function branchlet(sx, sy, angle, length, width, value) {
                var dx = Math.sin(angle), dy = Math.cos(angle), px = dy, py = -dx, teeth = 6, pts = [];
                for (var side = 1; side >= -1; side -= 2) {
                    for (var k = 0; k <= teeth; k++) {
                        var a = side > 0 ? k / teeth : 1 - k / teeth;
                        var prof = Math.pow(Math.sin(Math.PI * Math.min(1, a * 0.92 + 0.08)), 0.7) * width;
                        var tooth = k % 2 === 0 ? 1 : 0.42, along = length * a + (k % 2 === 0 ? length * 0.035 : 0);
                        pts.push([sx + dx * along + px * side * prof * tooth, sy + dy * along + py * side * prof * tooth]);
                    }
                }
                ctx.fillStyle = shade(value);
                ctx.beginPath();
                pts.forEach(function (p, j) { if (j) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
                ctx.closePath();
                ctx.fill();
            }
            var pairs = 18;
            for (var i = 0; i < pairs; i++) {
                var t = i / (pairs - 1), y = 4 + t * 225;
                var reach = Math.sin(Math.PI * Math.pow(0.1 + t * 0.9, 0.62)) * 120 + 8, w = 8 + (1 - t) * 5;
                [1, -1].forEach(function (side) {
                    var ang = side * (0.98 - t * 0.3);
                    branchlet(center, y, ang, reach, w, 0.3 + Math.random() * 0.2);
                    branchlet(center, y + 2, ang, reach * 0.8, w * 0.6, 0.7 + Math.random() * 0.3);
                });
            }
            branchlet(center, 220, 0, 33, 8, 0.85);
            ctx.fillStyle = 'rgb(40,52,30)';
            ctx.fillRect(center - 1.5, 0, 3, 235);
            var tex = new THREE.CanvasTexture(c);
            tex.anisotropy = 4;
            return tex;
        }
        function barkTexture() {
            var c = document.createElement('canvas');
            c.width = 64; c.height = 128;
            var ctx = c.getContext('2d');
            ctx.fillStyle = '#5a3524';
            ctx.fillRect(0, 0, 64, 128);
            for (var i = 0; i < 40; i++) {
                ctx.fillStyle = Math.random() > 0.5 ? 'rgba(170,92,52,0.42)' : 'rgba(58,24,14,0.5)';
                ctx.fillRect(Math.random() * 64, Math.random() * 128, 1 + Math.random() * 3, 20 + Math.random() * 70);
            }
            var tex = new THREE.CanvasTexture(c);
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(2, 3);
            return tex;
        }

        var boughGeo = new THREE.PlaneGeometry(1, 1, 2, 3);
        boughGeo.rotateX(-Math.PI / 2);
        boughGeo.translate(0, 0, 0.5);
        var bp = boughGeo.attributes.position;
        for (i = 0; i < bp.count; i++) {
            var bx = bp.getX(i), bz = bp.getZ(i);
            bp.setY(i, 0.06 * Math.sin(Math.PI * bz) - 0.3 * bz * bz - 0.2 * Math.abs(bx));
        }
        boughGeo.computeVertexNormals();

        var frond = frondTexture();
        var windUniform = { value: 0 };
        var leafMat = new THREE.MeshLambertMaterial({ map: frond, alphaTest: 0.5, side: THREE.DoubleSide });
        leafMat.onBeforeCompile = function (shader) {
            shader.uniforms.uTime = windUniform;
            shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
                '#include <begin_vertex>',
                '#include <begin_vertex>\n' +
                '#ifdef USE_INSTANCING\n' +
                'float sway = sin(uTime * 1.3 + instanceMatrix[3][0] * 0.6 + instanceMatrix[3][2] * 0.4 + position.z * 2.0);\n' +
                'transformed.y += sway * 0.05 * position.z;\n' +
                '#endif'
            );
        };
        var leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: frond, alphaTest: 0.5, side: THREE.DoubleSide });
        var barkMat = new THREE.MeshLambertMaterial({ map: barkTexture() });
        var trunkGeo = new THREE.CylinderGeometry(0.035, 0.3, 1, 6, 1);
        trunkGeo.translate(0, 0.5, 0);

        // A few pine "templates" (bough layouts in tree space, unit height 15 like the engine)
        var TREE_H = 15, TIERS = 21;
        function makeTemplate() {
            var height = TREE_H * (0.86 + Math.random() * 0.28), list = [], d = new THREE.Object3D();
            function add(y, yaw, pitch, len, tint) {
                d.position.set(0, y, 0);
                d.rotation.set(pitch, yaw, 0, 'YXZ');
                d.scale.set(len * 1.05, len, len);
                d.updateMatrix();
                list.push({ m: d.matrix.clone(), tint: tint });
            }
            for (var t = 0; t < TIERS; t++) {
                var k = t / (TIERS - 1);
                var y = height * (0.24 + 0.74 * Math.pow(k, 0.85));
                var len = THREE.MathUtils.lerp(4.4, 0.6, Math.pow(k, 0.82)) * (0.9 + Math.random() * 0.22);
                var count = Math.round(THREE.MathUtils.lerp(8, 3, k));
                var yaw0 = Math.random() * Math.PI * 2;
                var pitch = THREE.MathUtils.lerp(0.18, -0.55, k * k);
                var tierTint = THREE.MathUtils.lerp(0.74, 1.06, k);
                for (var j = 0; j < count; j++) {
                    add(y + (Math.random() - 0.5) * 0.3, yaw0 + (j + (Math.random() - 0.5) * 0.5) / count * Math.PI * 2,
                        pitch + (Math.random() - 0.5) * 0.14, len, tierTint * (0.9 + Math.random() * 0.2));
                }
            }
            for (var q = 0; q < 4; q++) add(height * 0.985, q / 4 * Math.PI * 2, -1.05, 0.8, 1.06);
            return { boughs: list, height: height };
        }
        var templates = [makeTemplate(), makeTemplate(), makeTemplate(), makeTemplate()];
        var PER_TREE = 0;
        templates.forEach(function (t) { PER_TREE = Math.max(PER_TREE, t.boughs.length); });

        var MAX_TREES = coarse ? 180 : 320;
        var leaves = new THREE.InstancedMesh(boughGeo, leafMat, MAX_TREES * PER_TREE);
        leaves.castShadow = true;
        leaves.receiveShadow = true;
        leaves.customDepthMaterial = leafDepth;
        // r128 sizes instanceColor from the current count: create it before count drops to 0
        leaves.setColorAt(0, new THREE.Color(1, 1, 1));
        leaves.instanceColor.setUsage(THREE.DynamicDrawUsage);
        leaves.count = 0;
        leaves.frustumCulled = false;
        leaves.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(leaves);

        var trunks = new THREE.InstancedMesh(trunkGeo, barkMat, MAX_TREES);
        trunks.castShadow = true;
        trunks.receiveShadow = true;
        trunks.count = 0;
        trunks.frustumCulled = false;
        trunks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(trunks);

        // Trees live in fixed slots; when full, the oldest slot is replanted
        var trees = [];
        var nextSlot = 0, planted = 0;
        var ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
        var mTree = new THREE.Matrix4(), mTmp = new THREE.Matrix4(), qTmp = new THREE.Quaternion(), vPos = new THREE.Vector3(), vScl = new THREE.Vector3(), cTmp = new THREE.Color();
        var UP = new THREE.Vector3(0, 1, 0);

        function writeTree(tr) {
            var g = tr.grow;
            var s = tr.scale * g;
            vPos.set(tr.x, tr.y - 0.15, tr.z);
            qTmp.setFromAxisAngle(UP, tr.yaw);
            vScl.set(s, s, s);
            mTree.compose(vPos, qTmp, vScl);
            var tpl = tr.tpl, base = tr.slot * PER_TREE;
            for (var b = 0; b < PER_TREE; b++) {
                if (b < tpl.boughs.length) {
                    mTmp.multiplyMatrices(mTree, tpl.boughs[b].m);
                    leaves.setMatrixAt(base + b, mTmp);
                } else {
                    leaves.setMatrixAt(base + b, ZERO);
                }
            }
            vScl.set(s * 1.1, s * tpl.height, s * 1.1);
            mTmp.compose(vPos, qTmp, vScl);
            trunks.setMatrixAt(tr.slot, mTmp);
        }
        function tintTree(tr) {
            var base = tr.slot * PER_TREE, tpl = tr.tpl;
            for (var b = 0; b < PER_TREE; b++) {
                var t = b < tpl.boughs.length ? tpl.boughs[b].tint : 1;
                cTmp.setRGB(t * tr.tint[0], t * tr.tint[1], t * tr.tint[2]);
                leaves.setColorAt(base + b, cTmp);
            }
            leaves.instanceColor.needsUpdate = true;
        }

        function tooClose(x, z, minD) {
            for (var i = 0; i < trees.length; i++) {
                var t = trees[i];
                var dx = t.x - x, dz = t.z - z;
                if (dx * dx + dz * dz < minD * minD) return true;
            }
            return false;
        }

        function plant(x, z) {
            if (Math.abs(x) > HALF - 1.2 || Math.abs(z) > HALF - 1.2) return false;
            var scale = 0.3 + Math.random() * 0.2;
            if (tooClose(x, z, 1.1 + scale * 2.6)) return false;
            var slot = nextSlot;
            nextSlot = (nextSlot + 1) % MAX_TREES;
            for (var i = 0; i < trees.length; i++) if (trees[i].slot === slot) { trees.splice(i, 1); break; }
            var warm = Math.random();
            var tr = {
                slot: slot, x: x, z: z, y: heightAt(x, z), yaw: Math.random() * Math.PI * 2,
                scale: scale, tpl: templates[(Math.random() * templates.length) | 0],
                tint: [0.8 + warm * 0.12, 0.84 + Math.random() * 0.08, 0.78 + (1 - warm) * 0.07],
                grow: 0, born: clock
            };
            trees.push(tr);
            tintTree(tr);
            writeTree(tr);
            leaves.count = Math.max(leaves.count, (slot + 1) * PER_TREE);
            trunks.count = Math.max(trunks.count, slot + 1);
            planted++;
            if (counter) counter.textContent = planted + (planted === 1 ? ' pine' : ' pines');
            if (planted >= 24 && cta && !cta.classList.contains('on')) cta.classList.add('on');
            return true;
        }

        // ---------------- brush cursor ----------------
        var BRUSH_R = 3.2;
        var ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 72), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2;
        var disc = new THREE.Mesh(new THREE.CircleGeometry(0.94, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false }));
        disc.rotation.x = -Math.PI / 2;
        var cursor = new THREE.Group();
        cursor.add(ring, disc);
        cursor.scale.setScalar(BRUSH_R);
        cursor.visible = false;
        cursor.renderOrder = 5;
        scene.add(cursor);

        var raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = null;
        var painting = false, armed = !coarse, lastPaint = 0, everPainted = false;

        function pick(ev) {
            var r = canvas.getBoundingClientRect();
            ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
            raycaster.setFromCamera(ndc, camera);
            var h = raycaster.intersectObject(terrain, false)[0];
            hit = h ? h.point : null;
            if (hit) {
                cursor.position.set(hit.x, heightAt(hit.x, hit.z) + 0.06, hit.z);
                cursor.visible = true;
            } else {
                cursor.visible = false;
            }
        }

        function dab(count) {
            if (!hit) return;
            for (var k = 0; k < count; k++) {
                var a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * BRUSH_R;
                plant(hit.x + Math.cos(a) * r, hit.z + Math.sin(a) * r);
            }
        }

        function arm() {
            armed = true;
            canvas.style.touchAction = 'none';
            root.classList.add('bd-armed');
        }
        function hideHint() {
            if (!everPainted) { everPainted = true; if (hint) hint.classList.add('off'); }
        }

        canvas.style.touchAction = coarse ? 'pan-y' : 'none';
        canvas.addEventListener('pointerdown', function (ev) {
            if (!armed) { arm(); pick(ev); return; }
            ev.preventDefault();
            painting = true;
            canvas.setPointerCapture && canvas.setPointerCapture(ev.pointerId);
            pick(ev);
            dab(4);
            lastDab = hit ? hit.clone() : null;
            lastPaint = clock;
            hideHint();
            idleT = 0;
        });
        var lastDab = null;
        canvas.addEventListener('pointermove', function (ev) {
            if (!armed && ev.pointerType !== 'mouse') return;
            pick(ev);
            idleT = 0;
            // fast strokes: drop a dab every ~1.6 m along the path, not only once per frame
            if (painting && hit) {
                if (!lastDab) lastDab = hit.clone();
                var d = lastDab.distanceTo(hit);
                if (d > 1.6) {
                    var steps = Math.min(12, Math.floor(d / 1.6)), end = hit.clone();
                    for (var s = 1; s <= steps; s++) { hit.copy(lastDab).lerp(end, s / steps); dab(2); }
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
        if (counter) counter.textContent = '0 pines';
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

            if (painting && hit && clock - lastPaint > 0.08) { dab(2); lastPaint = clock; }

            var dirty = false;
            for (var i = 0; i < trees.length; i++) {
                var tr = trees[i];
                if (tr.grow < 1) {
                    var k = Math.min(1, (clock - tr.born) / 0.55);
                    tr.grow = reduced ? 1 : Math.max(0.001, easeOutBack(k));
                    if (k >= 1) tr.grow = 1;
                    writeTree(tr);
                    dirty = true;
                }
            }
            if (dirty) { leaves.instanceMatrix.needsUpdate = true; trunks.instanceMatrix.needsUpdate = true; }

            // slow turntable while nobody is painting
            if (!reduced && !painting && idleT > 2.5) { orbit += dt * 0.05; placeCamera(); }

            renderer.render(scene, camera);
        }
        requestAnimationFrame(frame);
        root.classList.add('bd-ready');
    }
})();
