/* =========================================================
   PREVIEW MAP (lobby multiplayer)
   Menggambar peta top-down dari data map: warna & relief terrain, air, jalan,
   pohon, batu, objek 3D, musuh/boss, pickup, portal, dan titik spawn pemain.
   Tidak butuh thumbnail tersimpan, jadi jalan untuk semua map di Studio maupun build.
   Hasil disimpan per map (data URL) supaya lobby yang sering digambar ulang tetap ringan.
   ========================================================= */
(function () {
    const SIZE = 360;              // Resolusi gambar (px); ditampilkan lebih kecil di lobby
    const cache = new Map();       // id -> Promise<{ url, stats }>

    const num = (v, d = 0) => {
        const n = parseFloat(v);
        return Number.isFinite(n) ? n : d;
    };

    function hexToRgb(hex, fallback) {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
        if (!m) return fallback;
        const v = parseInt(m[1], 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }

    // Warna + relief terrain dari grid vertex (index = baris z * (seg+1) + kolom x)
    function drawTerrain(ctx, map, mapSize, waterLevel) {
        const env = map.environment || {};
        const base = hexToRgb(env.planeColor, [160, 152, 140]);
        const terrain = map.terrain || {};
        const colors = Array.isArray(terrain.colors) ? terrain.colors : null;
        const heights = Array.isArray(terrain.heights) ? terrain.heights : null;
        const count = colors ? colors.length / 3 : (heights ? heights.length : 0);
        const side = Math.round(Math.sqrt(count));
        if (!side || side * side !== count) {
            ctx.fillStyle = 'rgb(' + base.join(',') + ')';
            ctx.fillRect(0, 0, SIZE, SIZE);
            return;
        }
        const img = new ImageData(side, side);
        const cell = mapSize / Math.max(1, side - 1);
        const h = (ix, iz) => {
            if (!heights) return 0;
            ix = Math.max(0, Math.min(side - 1, ix));
            iz = Math.max(0, Math.min(side - 1, iz));
            return heights[iz * side + ix] || 0;
        };
        for (let iz = 0; iz < side; iz++) {
            for (let ix = 0; ix < side; ix++) {
                const i = iz * side + ix;
                let r = colors ? colors[i * 3] * 255 : base[0];
                let g = colors ? colors[i * 3 + 1] * 255 : base[1];
                let b = colors ? colors[i * 3 + 2] * 255 : base[2];
                if (heights) {
                    // Cahaya dari barat laut: lereng yang menghadap terang, sisi lain gelap
                    const dx = (h(ix + 1, iz) - h(ix - 1, iz)) / (2 * cell);
                    const dz = (h(ix, iz + 1) - h(ix, iz - 1)) / (2 * cell);
                    const shade = Math.max(0.55, Math.min(1.35, 1 + (-dx - dz) * 0.9));
                    const lift = Math.max(-0.12, Math.min(0.18, h(ix, iz) * 0.025));
                    r = r * shade + 255 * lift;
                    g = g * shade + 255 * lift;
                    b = b * shade + 255 * lift;
                    if (waterLevel != null && h(ix, iz) < waterLevel) {
                        const depth = Math.min(1, (waterLevel - h(ix, iz)) / 1.5);
                        const k = 0.55 + depth * 0.35;
                        r = r * (1 - k) + 38 * k;
                        g = g * (1 - k) + 104 * k;
                        b = b * (1 - k) + 138 * k;
                    }
                }
                const o = i * 4;
                img.data[o] = r;
                img.data[o + 1] = g;
                img.data[o + 2] = b;
                img.data[o + 3] = 255;
            }
        }
        const tmp = document.createElement('canvas');
        tmp.width = side;
        tmp.height = side;
        tmp.getContext('2d').putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(tmp, 0, 0, SIZE, SIZE);
    }

    function render(map) {
        const env = map.environment || {};
        const mapSize = Math.max(10, num(env.canvasSize, 80));
        const half = mapSize / 2;
        const scale = SIZE / mapSize;
        const px = x => (num(x) + half) * scale;
        const pz = z => (num(z) + half) * scale;
        const inside = (x, z) => Math.abs(num(x)) <= half && Math.abs(num(z)) <= half;
        // Ukuran ikon minimal 2px supaya tetap terlihat di map raksasa
        const r = (meters, min = 1.6) => Math.max(min, meters * scale);
        const water = map.water || {};
        const waterLevel = water.level != null ? num(water.level, null) : null;

        const canvas = document.createElement('canvas');
        canvas.width = SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext('2d');
        drawTerrain(ctx, map, mapSize, waterLevel);

        // Jalan
        const roads = map.roads;
        if (roads && Array.isArray(roads.nodes) && Array.isArray(roads.segs)) {
            ctx.lineCap = 'round';
            ctx.strokeStyle = 'rgba(58, 56, 54, 0.9)';
            roads.segs.forEach(seg => {
                const a = roads.nodes[seg[0]];
                const b = roads.nodes[seg[1]];
                if (!a || !b) return;
                ctx.lineWidth = r(num(seg[3], 3), 1.2);
                ctx.beginPath();
                ctx.moveTo(px(a[0]), pz(a[1]));
                ctx.lineTo(px(b[0]), pz(b[1]));
                ctx.stroke();
            });
        }

        // Tanah / jejak
        if (Array.isArray(map.dirt)) {
            ctx.fillStyle = 'rgba(120, 92, 60, 0.45)';
            map.dirt.forEach(d => {
                if (!Array.isArray(d)) return;
                ctx.beginPath();
                ctx.arc(px(d[0]), pz(d[1]), r(num(d[2], 0.6) * 1.5, 1), 0, Math.PI * 2);
                ctx.fill();
            });
        }

        // Objek 3D impor (bangunan, pagar, jembatan…)
        if (Array.isArray(map.importedObjects)) {
            ctx.fillStyle = 'rgba(70, 66, 74, 0.75)';
            map.importedObjects.forEach(o => {
                if (!inside(o.posX, o.posZ)) return;
                const s = r(1.6 * num(o.scale, 1), 1.2);
                ctx.fillRect(px(o.posX) - s / 2, pz(o.posZ) - s / 2, s, s);
            });
        }

        // Batu
        if (Array.isArray(map.rocks)) {
            ctx.fillStyle = 'rgba(128, 126, 120, 0.95)';
            map.rocks.forEach(o => {
                ctx.beginPath();
                ctx.arc(px(o.posX), pz(o.posZ), r(0.6 * Math.max(num(o.scaleX, 1), num(o.scaleZ, 1)), 1.2), 0, Math.PI * 2);
                ctx.fill();
            });
        }

        // Pohon: tajuk gelap dengan sorotan kecil
        if (Array.isArray(map.trees)) {
            map.trees.forEach(t => {
                const x = px(t.posX), z = pz(t.posZ), rad = r(1.9, 2.2);
                ctx.fillStyle = 'rgba(24, 52, 26, 0.88)';
                ctx.beginPath();
                ctx.arc(x, z, rad, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = 'rgba(96, 140, 70, 0.75)';
                ctx.beginPath();
                ctx.arc(x - rad * 0.3, z - rad * 0.3, rad * 0.45, 0, Math.PI * 2);
                ctx.fill();
            });
        }

        // Laut di luar batas map
        if (String(water.outerOcean) === 'true' || water.outerOcean === true) {
            ctx.strokeStyle = 'rgba(38, 104, 138, 0.9)';
            ctx.lineWidth = 6;
            ctx.strokeRect(3, 3, SIZE - 6, SIZE - 6);
        }

        // Pickup
        if (Array.isArray(map.itemBoxes)) {
            map.itemBoxes.forEach(b => {
                ctx.fillStyle = b.type === 'stamina' ? '#58b8ff' : '#7fe07a';
                ctx.fillRect(px(b.x) - 2.5, pz(b.z) - 2.5, 5, 5);
            });
        }

        // Portal
        if (Array.isArray(map.portals)) {
            map.portals.forEach(p => {
                ctx.strokeStyle = '#c58bff';
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(px(p.x), pz(p.z), 6, 0, Math.PI * 2);
                ctx.stroke();
                ctx.fillStyle = 'rgba(197, 139, 255, 0.35)';
                ctx.fill();
            });
        }

        // Musuh (boss lebih besar dengan cincin)
        let enemies = 0;
        let bosses = 0;
        if (Array.isArray(map.foxes)) {
            map.foxes.forEach(f => {
                const x = px(f.posX), z = pz(f.posZ);
                if (f.isBoss) {
                    bosses++;
                    ctx.strokeStyle = '#ffcf6b';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(x, z, 8, 0, Math.PI * 2);
                    ctx.stroke();
                } else {
                    enemies++;
                }
                ctx.fillStyle = '#e2453a';
                ctx.strokeStyle = 'rgba(0,0,0,0.7)';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(x, z, f.isBoss ? 5 : 3.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            });
        }

        // Spawn pemain: panah emas sesuai arah hadap
        const spawn = map.playerSpawn;
        if (spawn) {
            const x = px(spawn.x), z = pz(spawn.z);
            const rot = num(spawn.rotY, 0);
            ctx.save();
            ctx.translate(x, z);
            // Hadap +Z di dunia = ke bawah di gambar
            ctx.rotate(-rot);
            ctx.fillStyle = 'rgba(216, 162, 74, 0.28)';
            ctx.beginPath();
            ctx.arc(0, 0, 13, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#f0c879';
            ctx.strokeStyle = 'rgba(0,0,0,0.75)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(0, 9);
            ctx.lineTo(-6, -6);
            ctx.lineTo(0, -2);
            ctx.lineTo(6, -6);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }

        // Bingkai halus
        const vignette = ctx.createRadialGradient(SIZE / 2, SIZE / 2, SIZE * 0.35, SIZE / 2, SIZE / 2, SIZE * 0.75);
        vignette.addColorStop(0, 'rgba(0,0,0,0)');
        vignette.addColorStop(1, 'rgba(0,0,0,0.35)');
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, SIZE, SIZE);

        const weather = env.weather && env.weather.type && env.weather.type !== 'clear' ? env.weather.type : null;
        return {
            url: canvas.toDataURL('image/png'),
            stats: {
                name: map.name || map.id,
                size: mapSize,
                trees: Array.isArray(map.trees) ? map.trees.length : 0,
                enemies,
                bosses,
                portals: Array.isArray(map.portals) ? map.portals.length : 0,
                items: Array.isArray(map.itemBoxes) ? map.itemBoxes.length : 0,
                sky: env.skyPreset || 'day',
                weather,
                character: map.character || null
            }
        };
    }

    const PandoraMapPreview = {
        // Mengembalikan Promise<{ url, stats }> atau null bila map tidak bisa dibaca di perangkat ini
        get(stageId) {
            if (!stageId) return Promise.resolve(null);
            if (!cache.has(stageId)) {
                const job = (async () => {
                    const flow = window.PandoraStageFlow;
                    const map = flow && flow.fetchStage ? await flow.fetchStage(stageId) : null;
                    return map ? render(map) : null;
                })().catch(err => {
                    console.warn('[MapPreview] Gagal membuat preview', stageId, err);
                    cache.delete(stageId);
                    return null;
                });
                // Ditandai selesai supaya peek() bisa membacanya tanpa await
                job.then(value => { job.done = true; job.value = value; });
                cache.set(stageId, job);
            }
            return cache.get(stageId);
        },

        // Hasil yang sudah selesai (tanpa menunggu), untuk render sinkron
        peek(stageId) {
            const job = cache.get(stageId);
            return job && job.done ? job.value : undefined;
        },

        invalidate(stageId) {
            if (stageId) cache.delete(stageId);
            else cache.clear();
        },

        render
    };

    window.PandoraMapPreview = PandoraMapPreview;
})();
