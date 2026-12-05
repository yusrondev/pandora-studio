/* ===================================================================
   PANDORA CITY KIT
   Menjalankan generator asli Costa Vista (costa-vista-source.js), lalu
   memecah tiap elemen kota menjadi satu aset GLB berskala meter asli:
   - resep di city-kit-catalog.js memanggil fungsi pembangun artifact di titik (0,0,0)
   - semua yang dihasilkan (PG, SG, ACC fasad, LISTS prop, palem, pohon, mobil,
     orang, mesh yang langsung di-scene.add) dikumpulkan jadi satu Group
   - InstancedMesh dipanggang jadi mesh biasa (glTF r128 tidak punya instancing)
   - shader tambahan (onBeforeCompile: goyang angin, detail aspal) dibuang,
     karena glTF hanya membawa material PBR standar
   - diekspor GLTFExporter lalu diunggah ke assets/imported/ (Asset Library)
   Root aset diberi userData.pandoraRealScale supaya Pandora tidak mengecilkannya.
   =================================================================== */
(function () {
    'use strict';

    /* ---------------- helper geometri ---------------- */
    const _o = new THREE.Object3D();
    const _m4 = new THREE.Matrix4();
    const _col = new THREE.Color();

    function hashStr(s) {
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
        return (h >>> 0) || 1;
    }

    /* ---------------- tag shader untuk runtime Pandora ----------------
       glTF hanya membawa PBR standar. Shader tambahan artifact (kotoran dinding, detail aspal,
       goyangan angin, nyala malam, air mengalir) ditandai di material.userData.cv (-> extras glTF)
       lalu dipasang kembali oleh js/city-kit/city-kit-runtime.js saat aset dimuat di Pandora. */
    let TAGS = null;
    function tagFor(mat) {
        if (!TAGS) {
            TAGS = new Map();
            Object.values(FM).forEach(m => TAGS.set(m, { shader: 'walls', night: 'win' }));
            [roadMat, lotMat].forEach(m => TAGS.set(m, { shader: 'road' }));
            TAGS.set(paintMat, { shader: 'paint' });
            [propP, propMat].forEach(m => TAGS.set(m, { shader: 'surface' }));
            TAGS.set(propM, { shader: 'surface', metal: 1 });
            [[8.5], [12.5], [16]].forEach(([H], i) => {
                TAGS.set(PV[i].tm, { shader: 'sway', mode: 'trunk', H });
                TAGS.set(PV[i].fm, { shader: 'sway', mode: 'crown', H });
                TAGS.set(PV[i].nm, { shader: 'sway', mode: 'nut', H });
            });
            if (LEAFMAT) TAGS.set(LEAFMAT, { shader: 'leaf', amp: 1, flutter: 1 });
            if (WOODMAT) TAGS.set(WOODMAT, { shader: 'leaf', amp: .35, flutter: 0 });
            TAGS.set(grassMat2, { shader: 'lawn' });
            TAGS.set(signMat, { night: 'sign' });
            TAGS.set(fallMat, { scroll: 'falls' });
            TAGS.set(poolWater, { scroll: 'pool' });
        }
        return TAGS.get(mat) || (mat.userData && mat.userData.cvTag) || null;
    }

    // Relief bump (tidak ada di glTF) -> normal map
    const normalCache = new Map();
    function bumpToNormal(tex, strength) {
        const key = tex.uuid + ':' + strength;
        if (normalCache.has(key)) return normalCache.get(key);
        const img = tex.image, w = img.width, h = img.height;
        const src = document.createElement('canvas'); src.width = w; src.height = h;
        const sx = src.getContext('2d'); sx.drawImage(img, 0, 0);
        const d = sx.getImageData(0, 0, w, h).data;
        const out = sx.createImageData(w, h), o = out.data;
        const H = (x, y) => d[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
            const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
            o[i] = (-dx / l * .5 + .5) * 255; o[i + 1] = (dy / l * .5 + .5) * 255; o[i + 2] = (1 / l * .5 + .5) * 255; o[i + 3] = 255;
        }
        sx.putImageData(out, 0, 0);
        const t = new THREE.CanvasTexture(src);
        t.wrapS = tex.wrapS; t.wrapT = tex.wrapT; t.repeat.copy(tex.repeat); t.offset.copy(tex.offset); t.anisotropy = 4;
        normalCache.set(key, t);
        return t;
    }

    // alphaMap (tidak ada di glTF) dibakar ke kanal alfa map
    const alphaCache = new Map();
    function bakeAlpha(mapTex, alphaTex) {
        const key = (mapTex ? mapTex.uuid : 'white') + ':' + alphaTex.uuid;
        if (alphaCache.has(key)) return alphaCache.get(key);
        const a = alphaTex.image, w = mapTex ? mapTex.image.width : a.width, h = mapTex ? mapTex.image.height : a.height;
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d');
        if (mapTex) x.drawImage(mapTex.image, 0, 0, w, h); else { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); }
        const ac = document.createElement('canvas'); ac.width = w; ac.height = h;
        const ax = ac.getContext('2d'); ax.drawImage(a, 0, 0, w, h);
        const ad = ax.getImageData(0, 0, w, h).data, id = x.getImageData(0, 0, w, h);
        for (let i = 0; i < id.data.length; i += 4) id.data[i + 3] = ad[i];
        x.putImageData(id, 0, 0);
        const base = mapTex || alphaTex, t = new THREE.CanvasTexture(c);
        t.wrapS = base.wrapS; t.wrapT = base.wrapT; t.repeat.copy(base.repeat); t.offset.copy(base.offset);
        t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
        alphaCache.set(key, t);
        return t;
    }

    // Material bersih: clone() tidak membawa onBeforeCompile, jadi shader artifact
    // (yang memakai instanceMatrix) tidak ikut dan mesh biasa bisa dirender/diekspor.
    const cleanCache = new Map();
    function clean(mat, vertexColors) {
        if (Array.isArray(mat)) return mat.map(m => clean(m, vertexColors));
        const key = mat.uuid + (vertexColors ? ':vc' : '');
        if (cleanCache.has(key)) return cleanCache.get(key);
        let c;
        if (mat.isShaderMaterial) c = mat;
        else {
            c = mat.clone();
            if (vertexColors) c.vertexColors = true;
            const tag = tagFor(mat);
            if (tag) c.userData = { cv: { ...tag } };
            // Peta emisi tanpa intensitas hanya menambah ukuran file, kecuali jendela yang menyala malam
            if (c.emissiveMap && !(c.emissiveIntensity > 0) && !(tag && tag.night)) c.emissiveMap = null;
            if (c.bumpMap && c.bumpMap.image) {
                c.normalMap = bumpToNormal(c.bumpMap, 6);
                c.normalScale = new THREE.Vector2(1, 1).multiplyScalar(Math.min(2, c.bumpScale / 1.4));
                c.bumpMap = null;
            }
            if (c.alphaMap && c.alphaMap.image) {
                c.map = bakeAlpha(c.map, c.alphaMap);
                c.alphaMap = null;
                if (!c.alphaTest) c.transparent = true;
            }
        }
        cleanCache.set(key, c);
        return c;
    }

    function tagged(mat, tag) { mat.userData.cvTag = tag; return mat; }

    // Penanda untuk sistem runtime (rumput 3D, uap, lalu lintas, pejalan kaki, tol, burung)
    function marker(spawn, x = 0, y = 0, z = 0, ry = 0) {
        const o = new THREE.Object3D();
        o.name = 'cv_' + spawn.type;
        o.position.set(x, y, z);
        o.rotation.y = ry;
        o.userData = { cvSpawn: spawn };
        return o;
    }

    function tintGeo(g, color) {
        const n = g.attributes.position.count;
        let a = g.attributes.color;
        if (!a) {
            a = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3);
            g.setAttribute('color', a);
        }
        for (let i = 0; i < n; i++) a.setXYZ(i, a.getX(i) * color.r, a.getY(i) * color.g, a.getZ(i) * color.b);
    }

    // Gabung geometri non-indexed dengan atribut seragam (position, normal, uv, color)
    function mergeGeos(list) {
        list = list.filter(Boolean).map(g => {
            g = g.index ? g.toNonIndexed() : g;
            if (!g.attributes.normal) g.computeVertexNormals();
            return g;
        });
        if (!list.length) return null;
        let n = 0;
        list.forEach(g => { n += g.attributes.position.count; });
        const anyColor = list.some(g => g.attributes.color);
        const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2);
        const C = anyColor ? new Float32Array(n * 3).fill(1) : null;
        let o = 0;
        for (const g of list) {
            const c = g.attributes.position.count;
            P.set(g.attributes.position.array.subarray(0, c * 3), o * 3);
            N.set(g.attributes.normal.array.subarray(0, c * 3), o * 3);
            if (g.attributes.uv) U.set(g.attributes.uv.array.subarray(0, c * 2), o * 2);
            if (C && g.attributes.color) {
                const ca = g.attributes.color;
                if (ca.itemSize === 3) C.set(ca.array.subarray(0, c * 3), o * 3);
                else for (let i = 0; i < c; i++) { C[(o + i) * 3] = ca.getX(i); C[(o + i) * 3 + 1] = ca.getY(i); C[(o + i) * 3 + 2] = ca.getZ(i); }
            }
            o += c;
        }
        const m = new THREE.BufferGeometry();
        m.setAttribute('position', new THREE.BufferAttribute(P, 3));
        m.setAttribute('normal', new THREE.BufferAttribute(N, 3));
        m.setAttribute('uv', new THREE.BufferAttribute(U, 2));
        if (C) m.setAttribute('color', new THREE.BufferAttribute(C, 3));
        return m;
    }

    function meshOf(geo, mat, name) {
        if (!geo) return null;
        const vc = !!geo.attributes.color && !Array.isArray(mat) && !mat.isShaderMaterial;
        const m = new THREE.Mesh(geo, clean(mat, vc));
        if (name) m.name = name;
        return m;
    }

    // list: [{x,y,z,rx,ry,rz,s,sx,sy,sz,c}] seperti fungsi instanced() di artifact
    function bake(geo, mat, list, name) {
        if (!geo || !list || !list.length) return null;
        const base = geo.index ? geo.toNonIndexed() : geo;
        const parts = list.map(t => {
            _o.position.set(t.x || 0, t.y || 0, t.z || 0);
            _o.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
            const s = t.s || 1;
            _o.scale.set((t.sx || 1) * s, (t.sy || 1) * s, (t.sz || 1) * s);
            _o.updateMatrix();
            const g = base.clone();
            g.applyMatrix4(_o.matrix);
            if (t.c !== undefined && t.c !== null) tintGeo(g, _col.set(t.c));
            return g;
        });
        return meshOf(mergeGeos(parts), mat, name);
    }

    function bakeInstanced(im) {
        const parts = [];
        const base = im.geometry.index ? im.geometry.toNonIndexed() : im.geometry;
        for (let i = 0; i < im.count; i++) {
            im.getMatrixAt(i, _m4);
            const g = base.clone();
            g.applyMatrix4(_m4);
            if (im.instanceColor) { im.getColorAt(i, _col); tintGeo(g, _col); }
            parts.push(g);
        }
        const mesh = meshOf(mergeGeos(parts), im.material, im.name);
        if (mesh) { mesh.position.copy(im.position); mesh.quaternion.copy(im.quaternion); mesh.scale.copy(im.scale); }
        return mesh;
    }

    /* ---------------- akumulator global artifact ---------------- */
    function resetAccumulators() {
        [PG, SG, SGP, MK, MK2, FOOT, PARK, ROOFSURF, lampList, lampMeta, pedList, pedMeta, HALO,
            PALMS, BUSHES, TREES, GRASSAREAS, LAMPS, ROOFSTEAM, STATIC_PEDS, FOUNTAINS].forEach(a => { a.length = 0; });
        Object.values(LISTS).forEach(a => { a.length = 0; });
        Object.values(LISTR).forEach(a => { a.length = 0; });
        Object.values(ACC).forEach(A => { A.p.length = 0; A.n.length = 0; A.u.length = 0; A.c.length = 0; });
        SG2 = [];
    }

    // Geometri pohon dibuat sekali per tipe dengan seed tetap, supaya hasil tidak bergantung urutan ekspor
    const treeCache = {};
    function treeGeo(v) {
        if (!treeCache[v]) {
            const keep = seed;
            seed = hashStr('tree:' + v);
            treeCache[v] = makeTree(v, v * 977 + 13);
            seed = keep;
        }
        return treeCache[v];
    }

    const kitMats = {};
    function kitMat(key, make) { return kitMats[key] || (kitMats[key] = make()); }

    // Orang: badan, kepala, rambut, kaki, lengan sebagai node terpisah (bisa dianimasikan)
    function personGroup(id, colors) {
        const pmat = clean(pedMat, true);
        const tinted = (g, hex) => { g = g.clone(); tintGeo(g, _col.set(hex)); return g; };
        const g = new THREE.Group();
        g.name = id;
        const body = new THREE.Mesh(mergeGeos([tinted(PED.torso, colors.shirt), tinted(PED.head, colors.skin), tinted(PED.hair, colors.hair)]), pmat);
        body.name = id + '_body';
        g.add(body);
        const limb = (geo, hex, x, y, nm) => {
            const m = new THREE.Mesh(mergeGeos([tinted(geo, hex)]), pmat);
            m.position.set(x, y, 0);
            m.name = id + '_' + nm;
            g.add(m);
            return m;
        };
        g.userData.limbs = {
            legL: limb(PED.leg, colors.pant, -.1, .86, 'legL'),
            legR: limb(PED.leg, colors.pant, .1, .86, 'legR'),
            armL: limb(PED.arm, colors.shirt, -.27, 1.38, 'armL'),
            armR: limb(PED.arm, colors.shirt, .27, 1.38, 'armR')
        };
        return g;
    }

    // Kumpulkan semua hasil generator (meniru finalizeCity/buildVeg/buildRoof/buildTrees artifact)
    function collect(opts) {
        const out = [];
        for (const s in ACC) {
            const A = ACC[s];
            if (!A.p.length) continue;
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(A.p, 3));
            g.setAttribute('normal', new THREE.Float32BufferAttribute(A.n, 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute(A.u, 2));
            g.setAttribute('color', new THREE.Float32BufferAttribute(A.c, 3));
            const mat = s === 'roof'
                ? kitMat('roof', () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .95, vertexColors: true, map: roofTex }))
                : FM[s];
            out.push(meshOf(g, mat, 'facade_' + s));
        }
        if (PG.length) out.push(meshOf(merge(PG), propMat, 'props'));
        if (SG.length) out.push(meshOf(merge(SG), signMat, 'signs'));
        if (SG2.length) out.push(meshOf(merge(SG2), sign2Mat, 'road_signs'));
        if (MK.length || MK2.length) out.push(meshOf(merge([...MK, ...MK2]), paintMat, 'paint'));
        if (SGP.length) out.push(meshOf(merge(SGP), SGM, 'signal_poles'));

        // Bunga pot -> semak kecil di atasnya (seperti buildVeg)
        LISTS.plant.forEach(p => BUSHES.push({ x: p.x, y: (p.y || 0) + .5 * (p.s || 1), z: p.z, s: .4 * (p.s || 1), ry: p.ry }));
        for (const k in LISTS) {
            const L = LISTS[k], lib = LIB[k];
            if (!L.length || !lib) continue;
            if (lib.p) out.push(bake(lib.p, propP, L, k + '_paint'));
            if (lib.m) out.push(bake(lib.m, propM, L, k + '_metal'));
        }
        if (LAMPS.length) {
            out.push(bake(LIB.lamp.m, propM, LAMPS, 'lamp_pole'));
            const head = kitMat('lamphead', () => tagged(new THREE.MeshStandardMaterial({ color: 0x2a2a2a, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: .4 }), { night: 'lamphead' }));
            out.push(bake(new THREE.BoxGeometry(.42, .05, .85), head,
                LAMPS.map(l => ({ x: l.x + Math.sin(l.ry || 0) * 2.2, y: (l.y || 0) + 8.76, z: l.z + Math.cos(l.ry || 0) * 2.2, ry: l.ry || 0 })), 'lamp_head'));
            // Genangan cahaya di tanah (hanya terlihat malam, diatur runtime)
            const pool = new THREE.CircleGeometry(7, 20); pool.rotateX(-Math.PI / 2);
            const pmat = kitMat('lamppool', () => tagged(new THREE.MeshBasicMaterial({ map: radial('rgba(255,200,120,.65)', 'rgba(255,200,120,0)'), transparent: true, opacity: 0, depthWrite: false }), { night: 'pool' }));
            out.push(bake(pool, pmat, LAMPS.map(l => ({ x: l.x + Math.sin(l.ry || 0) * 2.2, y: (l.y || 0) + .03, z: l.z + Math.cos(l.ry || 0) * 2.2 })), 'lamp_pool'));
        }
        if (PALMS.length) {
            const byV = [[], [], []];
            PALMS.forEach(p => byV[p.v !== undefined ? p.v : (p.v = rnd() < .28 ? 0 : rnd() < .68 ? 1 : 2)].push(p));
            PV.forEach((pv, vi) => {
                const L = byV[vi];
                if (!L.length) return;
                out.push(bake(pv.trunk, pv.tm, L, 'palm_trunk'), bake(pv.crown, pv.fm, L, 'palm_fronds'), bake(pv.nuts, pv.nm, L, 'palm_nuts'));
            });
        }
        if (TREES.length) {
            const per = [[], [], []];
            TREES.forEach((t, i) => per[t.v !== undefined ? t.v : (t.v = (i * 7 + ri(0, 2)) % 3)].push(t));
            per.forEach((L, vi) => {
                if (!L.length) return;
                const geo = treeGeo(vi);
                out.push(bake(geo.wood, WOODMAT, L, 'tree_wood'), bake(geo.leaves, LEAFMAT, L, 'tree_leaves'));
            });
        }
        if (BUSHES.length) out.push(bake(shrubGeo, shrubMat, BUSHES.map(b => ({ ...b, c: b.c !== undefined ? b.c : pick([0xffffff, 0xe8f2d4, 0xd6e8b8, 0xf2ecd0]) })), 'shrubs'));
        for (const k in LISTR) {
            const L = LISTR[k];
            if (!L.length) continue;
            if (roofLib[k].p) out.push(bake(roofLib[k].p, propP, L, 'roof_' + k + '_paint'));
            if (roofLib[k].m) out.push(bake(roofLib[k].m, propM, L, 'roof_' + k + '_metal'));
        }
        if (PARK.length) out.push(...carMeshes(PARK.map(s => ({
            type: pick(['sedan', 'sedan', 'suv', 'coupe', 'pickup', 'van', 'sedan']),
            color: pick(CAR_COLORS), x: s.x + (s.jit ? rr(-.2, .2) : 0), y: s.y, z: s.z, ry: s.ry
        }))));
        STATIC_PEDS.forEach((s, i) => {
            const p = personGroup('ped' + i, { shirt: pick(SHIRT), pant: pick(PANT), skin: pick(SKIN), hair: pick(HAIR) });
            p.position.set(s.x, .19, s.z);
            p.rotation.y = rnd() * 6.28;
            p.scale.setScalar(rr(.93, 1.07));
            out.push(p);
        });
        // Penanda sistem hidup (dibangun runtime Pandora, persis seperti artifact)
        GRASSAREAS.forEach(g => out.push(marker({ type: 'grass', h: g.h, layout: 'park' }, g.cx, .2, g.cz)));
        FOUNTAINS.forEach(f => out.push(marker({ type: 'steam', n: 14, h: 2.4, w: .4, sp: .9, a: .28, spread: .5 }, f.x, f.y, f.z)));
        ROOFSTEAM.forEach(r => out.push(marker({ type: 'steam', n: Math.round(10 + r.k * 10), h: 4 + r.k * 5, w: .25 + r.k * .4, sp: .8 + r.k * .5, a: .5 + r.k * .3, spread: .4 + r.k * .3 }, r.x, r.y, r.z)));
        return out.filter(Boolean);
    }

    // cars: [{type,color,x,y,z,ry}]
    function carMeshes(cars) {
        const out = [];
        for (const type in CT) {
            const L = cars.filter(c => c.type === type);
            if (!L.length) continue;
            const pl = L.map(c => ({ x: c.x, y: c.y || 0, z: c.z, ry: c.ry || 0, c: c.color }));
            const dl = pl.map(p => ({ ...p, c: undefined }));
            out.push(bake(CT[type].paint, carMatP, pl, type + '_body'), bake(CT[type].det, carMatD, dl, type + '_detail'), bake(CT[type].lit, carMatL, dl, type + '_lights'));
        }
        return out;
    }

    function captureScene(fn) {
        const got = [];
        scene.add = function (...objs) { got.push(...objs); return this; };
        let ret;
        try { ret = fn(); } finally { delete scene.add; }
        return { got, ret };
    }

    function convertCaptured(obj) {
        if (obj.isInstancedMesh) return bakeInstanced(obj);
        if (obj.isSprite) return null;
        obj.traverse(o => {
            if (o.material === grassMat) o.material = grassMat2;
            if (o.isMesh || o.isLine || o.isPoints) o.material = clean(o.material, !!(o.geometry && o.geometry.attributes.color) && !Array.isArray(o.material));
        });
        return obj;
    }

    /* ---------------- membangun satu aset ---------------- */
    function build(item, opts) {
        seed = hashStr('cv:' + item.id);
        resetAccumulators();
        const { got, ret } = captureScene(() => item.build(opts));
        const res = ret || {};
        const group = new THREE.Group();
        group.name = item.id;
        got.map(convertCaptured).filter(Boolean).forEach(o => group.add(o));
        collect(opts).forEach(o => group.add(o));
        (res.objects || []).filter(Boolean).forEach(o => group.add(o));
        group.userData = {
            pandoraRealScale: true,
            pandoraNoCollision: !!item.flat,
            cityKit: item.id
        };
        group.animations = res.animations || [];
        resetAccumulators();
        return group;
    }

    function stats(group) {
        let tris = 0, meshes = 0;
        group.traverse(o => {
            if (!o.isMesh) return;
            meshes++;
            const g = o.geometry;
            tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
        });
        const box = new THREE.Box3().setFromObject(group), size = box.getSize(new THREE.Vector3());
        return { tris: Math.round(tris), meshes, size, box };
    }

    /* ---------------- optimasi sebelum ekspor ---------------- */
    const TEX_SLOTS = ['map', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'bumpMap', 'aoMap'];

    // Las vertex identik -> geometri ber-index (file 3-6x lebih kecil untuk bola/silinder)
    function weld(geo) {
        if (geo.index) return geo;
        const keys = Object.keys(geo.attributes);
        const prec = { position: 1e4, normal: 1e3, uv: 1e4, color: 1e3 };
        const n = geo.attributes.position.count, map = new Map(), index = new Uint32Array(n), firsts = [];
        for (let i = 0; i < n; i++) {
            let k = '';
            for (const key of keys) {
                const a = geo.attributes[key], p = prec[key] || 1e4;
                for (let c = 0; c < a.itemSize; c++) k += Math.round(a.array[i * a.itemSize + c] * p) + ',';
            }
            let id = map.get(k);
            if (id === undefined) { id = firsts.length; map.set(k, id); firsts.push(i); }
            index[i] = id;
        }
        if (firsts.length > n * .9) return geo;
        const out = new THREE.BufferGeometry();
        for (const key of keys) {
            const a = geo.attributes[key], s = a.itemSize, arr = new Float32Array(firsts.length * s);
            firsts.forEach((src, j) => { for (let c = 0; c < s; c++) arr[j * s + c] = a.array[src * s + c]; });
            out.setAttribute(key, new THREE.BufferAttribute(arr, s));
        }
        out.setIndex(new THREE.BufferAttribute(firsts.length > 65535 ? index : new Uint16Array(index), 1));
        return out;
    }

    function optimizeForExport(group) {
        const texFmt = new Map();
        group.traverse(o => {
            if (!o.isMesh) return;
            const mats = [].concat(o.material);
            let geo = o.geometry;
            if (!mats.some(m => TEX_SLOTS.some(s => m[s]))) { geo = geo.clone(); geo.deleteAttribute('uv'); }
            const col = geo.attributes.color;
            if (col) {
                let white = true;
                for (let i = 0; i < col.array.length && white; i++) if (Math.abs(col.array[i] - 1) > 1e-3) white = false;
                if (white) { if (geo === o.geometry) geo = geo.clone(); geo.deleteAttribute('color'); }
            }
            if (!geo.groups.length) geo = weld(geo);
            o.geometry = geo;
            // Tekstur tanpa alfa ditulis JPEG oleh GLTFExporter (RGBFormat)
            mats.forEach(m => TEX_SLOTS.forEach(s => {
                const t = m[s];
                if (!t || !t.image) return;
                const alpha = s === 'alphaMap' || (s === 'map' && (m.transparent || m.alphaTest > 0));
                if (!texFmt.has(t)) texFmt.set(t, t.format);
                if (!alpha) t.format = THREE.RGBFormat;
            }));
        });
        return () => texFmt.forEach((fmt, t) => { t.format = fmt; });
    }

    function exportGLB(group) {
        const restore = optimizeForExport(group);
        return new Promise((resolve, reject) => {
            const done = (res) => { restore(); resolve(res); };
            try {
                new THREE.GLTFExporter().parse(group, done, {
                    binary: true, onlyVisible: true, embedImages: true, maxTextureSize: 1024,
                    animations: group.animations || []
                });
            } catch (err) { restore(); reject(err); }
        });
    }

    /* ---------------- pratinjau ---------------- */
    const pv = {};
    function initPreview() {
        pv.scene = new THREE.Scene();
        pv.scene.background = new THREE.Color(0x15171c);
        pv.scene.environment = window._envRT ? window._envRT.texture : null;
        pv.scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x5a4a3a, .8));
        const d = new THREE.DirectionalLight(0xfff0dd, 2.4);
        d.position.set(60, 90, 40);
        pv.scene.add(d);
        pv.grid = new THREE.GridHelper(200, 200, 0x3a404c, 0x262a32);
        pv.scene.add(pv.grid);
        pv.camera = new THREE.PerspectiveCamera(45, 1, .05, 5000);
        pv.camera.position.set(8, 6, 10);
        pv.controls = new THREE.OrbitControls(pv.camera, renderer.domElement);
        pv.controls.enableDamping = true;
        pv.controls.autoRotate = true;
        pv.controls.autoRotateSpeed = .8;
        pv.mixer = null;
        pv.clock = new THREE.Clock();
        renderer.domElement.addEventListener('pointerdown', () => { pv.controls.autoRotate = false; });
        const resize = () => {
            const w = Math.max(1, innerWidth - 400), h = innerHeight;
            renderer.setSize(w, h);
            pv.camera.aspect = w / h;
            pv.camera.updateProjectionMatrix();
        };
        addEventListener('resize', resize);
        resize();
        renderer.toneMappingExposure = 1;
        const loop = () => {
            requestAnimationFrame(loop);
            const dt = pv.clock.getDelta();
            if (pv.mixer) pv.mixer.update(dt);
            if (window.PandoraCityRuntime) PandoraCityRuntime.update(dt);
            pv.controls.update();
            renderer.render(pv.scene, pv.camera);
        };
        loop();
    }

    function showPreview(item) {
        if (pv.current) { pv.scene.remove(pv.current); pv.current = null; }
        let group;
        try { group = build(item, readOpts()); }
        catch (err) { console.error(err); setInfo('Gagal membangun ' + item.name + ': ' + err.message); return null; }
        const st = stats(group);
        group.position.set(-(st.box.min.x + st.box.max.x) / 2, -st.box.min.y, -(st.box.min.z + st.box.max.z) / 2);
        if (window.PandoraCityRuntime) PandoraCityRuntime.prepare(group);
        const holder = new THREE.Group();
        holder.add(group);
        pv.scene.add(holder);
        pv.current = holder;
        pv.mixer = null;
        if (group.animations.length) {
            pv.mixer = new THREE.AnimationMixer(group);
            group.animations.forEach(c => pv.mixer.clipAction(c).play());
        }
        const r = Math.max(st.size.x, st.size.y, st.size.z, .3);
        pv.controls.target.set(0, st.size.y * .45, 0);
        pv.camera.position.set(r * 1.1, r * .75 + st.size.y * .3, r * 1.35);
        pv.camera.near = Math.max(.01, r / 500);
        pv.camera.far = r * 60 + 100;
        pv.camera.updateProjectionMatrix();
        pv.grid.scale.setScalar(Math.max(.05, r / 60));
        pv.controls.autoRotate = true;
        setInfo(`<b>${item.name}</b> · ${st.size.x.toFixed(1)} × ${st.size.y.toFixed(1)} × ${st.size.z.toFixed(1)} m · ${st.tris.toLocaleString('id-ID')} segitiga · ${st.meshes} mesh${group.animations.length ? ' · animasi' : ''}`);
        return group;
    }

    /* ---------------- library Pandora ---------------- */
    let existing = new Map(); // nama -> file
    async function loadExisting() {
        try {
            const res = await fetch('api/asset-library.php', { cache: 'no-store' });
            const json = await res.json();
            existing = new Map((json.assets || []).map(a => [a.name, a.file]));
        } catch (err) {
            console.warn('[CityKit] Gagal membaca Asset Library', err);
        }
    }

    async function deleteAsset(file) {
        const res = await fetch('api/asset-library.php', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'delete', file: file.replace(/^assets\/imported\//, '') })
        });
        return res.json().catch(() => ({ success: false }));
    }

    /* ---------------- UI ---------------- */
    const $ = id => document.getElementById(id);
    window.CityKit = { bake, mergeGeos, clean, tintGeo, personGroup, carMeshes, kitMat, hashStr, marker, tagged };
    const CATALOG = window.CityKitCatalog(window.CityKit);
    const selected = new Set();
    const state = {}; // id -> 'busy' | 'done' | 'err'
    let activeId = null, busy = false;

    function readOpts() { return {}; }
    function setInfo(html) { $('info').innerHTML = html; }
    function setStatus(text, frac) {
        $('status').textContent = text;
        if (frac !== undefined) $('prog').firstElementChild.style.width = Math.round(frac * 100) + '%';
    }
    // Nama sudah dalam bentuk yang diterima api/upload-model.php (huruf, angka, spasi, _ . -),
    // supaya cocok dengan library.json saat mengecek aset yang sudah ada.
    function assetName(item) {
        return ('CV ' + item.cat + ' - ' + item.name)
            .replace(/\s*\+\s*/g, ' dan ').replace(/\s*\(([^)]*)\)/g, ' - $1').replace(/,/g, '')
            .replace(/[^\p{L}\p{N} _.\-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
    }

    function renderList() {
        const q = $('kit-search').value.trim().toLowerCase();
        const cats = [];
        CATALOG.forEach(it => { if (!cats.includes(it.cat)) cats.push(it.cat); });
        let html = '';
        for (const cat of cats) {
            const items = CATALOG.filter(it => it.cat === cat && (!q || (it.name + ' ' + cat).toLowerCase().includes(q)));
            if (!items.length) continue;
            const nSel = items.filter(it => selected.has(it.id)).length;
            html += `<div class="cat"><div class="cat-h" data-cat="${cat}"><input type="checkbox" ${nSel === items.length ? 'checked' : ''}>${cat}<span class="n">${nSel}/${items.length}</span></div>`;
            for (const it of items) {
                const st = state[it.id];
                const have = existing.has(assetName(it));
                let badge = '';
                if (st === 'busy') badge = '<span class="badge busy">proses</span>';
                else if (st === 'err') badge = '<span class="badge err">gagal</span>';
                else if (have) badge = '<span class="badge have">di library</span>';
                if (it.anim) badge = '<span class="badge anim">animasi</span>' + badge;
                html += `<div class="item${it.id === activeId ? ' active' : ''}" data-id="${it.id}"><input type="checkbox" ${selected.has(it.id) ? 'checked' : ''}><span class="nm" title="${assetName(it)}">${it.name}</span>${badge}</div>`;
            }
            html += '</div>';
        }
        $('list').innerHTML = html;
        $('list').querySelectorAll('.item').forEach(el => {
            const id = el.dataset.id;
            el.querySelector('input').onclick = e => { e.stopPropagation(); e.target.checked ? selected.add(id) : selected.delete(id); renderList(); };
            el.onclick = () => { activeId = id; renderList(); showPreview(CATALOG.find(i => i.id === id)); };
        });
        $('list').querySelectorAll('.cat-h').forEach(el => {
            el.querySelector('input').onclick = e => {
                const on = e.target.checked;
                CATALOG.filter(it => it.cat === el.dataset.cat).forEach(it => on ? selected.add(it.id) : selected.delete(it.id));
                renderList();
            };
        });
        const total = CATALOG.length, have = CATALOG.filter(it => existing.has(assetName(it))).length;
        if (!busy) setStatus(`${total} elemen · ${have} sudah di library · ${selected.size} dipilih`);
    }

    async function exportSelected() {
        if (busy) return;
        const items = CATALOG.filter(it => selected.has(it.id));
        if (!items.length) { setStatus('Belum ada elemen yang dipilih'); return; }
        busy = true;
        $('btn-export').disabled = true;
        const opts = readOpts(), replace = $('opt-replace').checked;
        let ok = 0, skip = 0, fail = 0;
        for (let i = 0; i < items.length; i++) {
            const it = items[i], name = assetName(it), old = existing.get(name);
            if (old && !replace) { skip++; continue; }
            state[it.id] = 'busy';
            renderList();
            setStatus(`(${i + 1}/${items.length}) ${it.name}…`, i / items.length);
            await new Promise(r => setTimeout(r, 30));
            try {
                const group = build(it, opts);
                const glb = await exportGLB(group);
                const file = await window.PandoraModelUpload.upload(glb, null, name + '.glb');
                if (old && old !== file) {
                    const del = await deleteAsset(old);
                    if (!del.success) console.warn('[CityKit] Versi lama dipertahankan:', name, del.error);
                    // nama di library.json hanya ditulis saat file baru pertama kali masuk
                    await fetch('api/asset-library.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'rename', file: file.replace(/^assets\/imported\//, ''), name }) });
                }
                existing.set(name, file);
                state[it.id] = 'done';
                ok++;
            } catch (err) {
                console.error('[CityKit] Gagal ekspor', it.id, err);
                state[it.id] = 'err';
                fail++;
            }
        }
        busy = false;
        $('btn-export').disabled = false;
        renderList();
        setStatus(`Selesai: ${ok} diekspor, ${skip} dilewati (sudah ada), ${fail} gagal`, 1);
    }

    function initUI() {
        $('btn-export').onclick = exportSelected;
        $('btn-all').onclick = () => { CATALOG.forEach(it => selected.add(it.id)); renderList(); };
        $('btn-none').onclick = () => { selected.clear(); renderList(); };
        $('btn-new').onclick = () => { selected.clear(); CATALOG.forEach(it => { if (!existing.has(assetName(it))) selected.add(it.id); }); renderList(); };
        $('btn-back').onclick = () => { location.href = 'index.html'; };
        $('kit-search').oninput = renderList;
        renderList();
    }

    window.CityKit.build = build;
    window.CityKit.exportGLB = exportGLB;
    window.CityKit.catalog = CATALOG;

    initPreview();
    loadExisting().then(() => {
        initUI();
        const first = CATALOG.find(i => i.id === 'gv_setback_brick') || CATALOG[0];
        activeId = first.id;
        renderList();
        showPreview(first);
    });
})();
