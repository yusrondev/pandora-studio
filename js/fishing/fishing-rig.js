/* =========================================================
   POSE PROSEDURAL MEMANCING (pengganti file FBX)
   Lapisan di atas pose dari AnimationMixer, dijalankan setelah mixer tiap frame:
   - badan memutar / condong (ayunan lempar),
   - lengan kanan & kiri diarahkan dengan IK dua tulang ke gagang joran dan engkol reel,
   - telapak diputar menggenggam batang, jari ditekuk, sebagian puntiran pindah ke lengan bawah,
   - kepala menoleh ke pelampung / ikan.
   Kaki tetap dari animasi asli, jadi pemain tetap bisa berjalan sambil memegang joran.
   ========================================================= */
const FISH_RIG_FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];
const FISH_RIG_FINGER_CURL = [0.95, 1.15, 0.75];
const FISH_RIG_THUMB_CURL = [0.3, 0.35, 0.4];

const PandoraFishingRig = {
    character: null,
    bones: null,
    hands: null,
    base: new Map(),
    written: new Map(),
    touched: [],
    measure: null,

    _v1: new THREE.Vector3(), _v2: new THREE.Vector3(), _v3: new THREE.Vector3(), _v4: new THREE.Vector3(), _v5: new THREE.Vector3(),
    _q1: new THREE.Quaternion(), _q2: new THREE.Quaternion(), _q3: new THREE.Quaternion(),
    _m1: new THREE.Matrix4(),

    bone(name) {
        const resolver = window.PandoraHitboxSystem;
        return resolver && resolver.resolveBone ? resolver.resolveBone(this.character, name) : null;
    },

    bind(character) {
        if (!character || !character.isLoaded) return false;
        if (this.character === character && this.bones) return true;
        this.character = character;
        this.base.clear();
        this.written.clear();
        const b = (n) => this.bone(n);
        const bones = {
            hips: b('Hips'), spine: b('Spine'), spine1: b('Spine1'), spine2: b('Spine2'),
            neck: b('Neck'), head: b('Head'),
            rArm: b('RightArm'), rFore: b('RightForeArm'), rHand: b('RightHand'),
            lArm: b('LeftArm'), lFore: b('LeftForeArm'), lHand: b('LeftHand')
        };
        if (!bones.rArm || !bones.rFore || !bones.rHand || !bones.lArm || !bones.lFore || !bones.lHand) {
            this.bones = null;
            return false;
        }
        this.bones = bones;
        character.root.updateMatrixWorld(true);
        this.hands = {
            right: this.measureHand('Right', bones.rHand, true),
            left: this.measureHand('Left', bones.lHand, false)
        };
        const root = character.root.position;
        const rs = bones.rArm.getWorldPosition(new THREE.Vector3());
        const ls = bones.lArm.getWorldPosition(new THREE.Vector3());
        const hips = bones.hips ? bones.hips.getWorldPosition(new THREE.Vector3()) : root.clone();
        this.measure = {
            shoulderH: (rs.y + ls.y) / 2 - root.y,
            shoulderHalf: rs.distanceTo(ls) / 2,
            hipsH: hips.y - root.y,
            armLen: rs.distanceTo(bones.rFore.getWorldPosition(new THREE.Vector3())) +
                bones.rFore.getWorldPosition(new THREE.Vector3()).distanceTo(bones.rHand.getWorldPosition(new THREE.Vector3()))
        };
        this.touched = [bones.spine, bones.spine1, bones.spine2, bones.neck, bones.head,
            bones.rArm, bones.rFore, bones.rHand, bones.lArm, bones.lFore, bones.lHand].filter(Boolean);
        ['right', 'left'].forEach((s) => {
            this.hands[s].fingers.forEach((chain) => chain.forEach((bn) => this.touched.push(bn)));
            this.hands[s].thumb.forEach((bn) => this.touched.push(bn));
        });
        return true;
    },

    // Sumbu telapak dalam ruang lokal tulang tangan: F (ke buku jari), L (ke arah jempol), N (keluar dari telapak)
    measureHand(side, hand, isRight) {
        const index1 = this.bone(side + 'HandIndex1') || this.bone(side + 'HandMiddle1');
        const thumb1 = this.bone(side + 'HandThumb1');
        const F = index1 ? index1.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
        let L = thumb1 ? thumb1.position.clone() : new THREE.Vector3(isRight ? -1 : 1, 0, 0);
        L.addScaledVector(F, -L.dot(F));
        if (L.lengthSq() < 1e-10) L.set(isRight ? -1 : 1, 0, 0);
        L.normalize();
        // basis harus rotasi murni (F, L, F x L); arah telapak (N) dihitung terpisah sesuai tangan kanan/kiri
        const basis = new THREE.Matrix4().makeBasis(F, L, new THREE.Vector3().crossVectors(F, L));
        const qB = new THREE.Quaternion().setFromRotationMatrix(basis);
        // panjang telapak di dunia (meter) untuk menaruh gagang tepat di genggaman
        let palmLen = 0.09;
        if (index1) {
            palmLen = hand.getWorldPosition(new THREE.Vector3()).distanceTo(index1.getWorldPosition(new THREE.Vector3()));
            if (!(palmLen > 0.03 && palmLen < 0.25)) palmLen = 0.09;
        }
        const fingers = [];
        FISH_RIG_FINGERS.forEach((f) => {
            const chain = [1, 2, 3].map((n) => this.bone(side + 'Hand' + f + n)).filter(Boolean);
            if (chain.length) fingers.push(chain);
        });
        const thumb = [1, 2, 3].map((n) => this.bone(side + 'HandThumb' + n)).filter(Boolean);
        return { bone: hand, isRight, qB, qBInv: qB.clone().invert(), palmLen, fingers, thumb };
    },

    // ---------- Siklus per frame ----------
    // Pose dari mixer menjadi dasar. Bila mixer tidak berjalan (mis. jeda), pose yang kita tulis
    // frame lalu dikembalikan ke dasar dulu supaya koreksi tidak menumpuk.
    beginFrame() {
        if (!this.bones) return false;
        for (const bn of this.touched) {
            const w = this.written.get(bn);
            const base = this.base.get(bn);
            const q = bn.quaternion;
            const finite = Number.isFinite(q.x + q.y + q.z + q.w);
            if (!finite) {
                if (base && Number.isFinite(base.x + base.y + base.z + base.w)) q.copy(base);
                else q.identity();
            } else if (w && base && q.equals(w)) {
                q.copy(base);
            }
            if (base) base.copy(q); else this.base.set(bn, q.clone());
        }
        this.character.root.updateMatrixWorld(true);
        return true;
    },

    endFrame() {
        for (const bn of this.touched) {
            const w = this.written.get(bn);
            if (w) w.copy(bn.quaternion); else this.written.set(bn, bn.quaternion.clone());
        }
    },

    // Bobot nol: kembalikan pose yang pernah kita tulis bila mixer tidak menimpanya
    release() {
        if (!this.bones) return;
        for (const bn of this.touched) {
            const w = this.written.get(bn);
            const base = this.base.get(bn);
            if (w && base && bn.quaternion.equals(w)) bn.quaternion.copy(base);
        }
        this.written.clear();
    },

    // ---------- Utilitas rotasi dunia ----------
    setWorldQuat(bone, q) {
        if (!bone || !q || !Number.isFinite(q.x + q.y + q.z + q.w)) return;
        bone.parent.getWorldQuaternion(this._q1).invert();
        this._q1.multiply(q);
        if (!Number.isFinite(this._q1.x + this._q1.y + this._q1.z + this._q1.w)) return;
        bone.quaternion.copy(this._q1);
        bone.updateMatrixWorld(true);
    },

    rotateWorld(bone, q) {
        bone.getWorldQuaternion(this._q2);
        this._q3.copy(q).multiply(this._q2);
        this.setWorldQuat(bone, this._q3);
    },

    rotateToward(bone, from, to) {
        if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return;
        const q = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
        this.rotateWorld(bone, q);
    },

    // Simpan quaternion lokal sebelum satu tahap, lalu campur hasil tahap itu dengan bobot w
    snapshot(list) {
        return list.map((bn) => bn ? bn.quaternion.clone() : null);
    },

    blend(list, before, w) {
        if (w >= 0.999) return;
        list.forEach((bn, i) => {
            if (!bn) return;
            const ik = bn.quaternion.clone();
            bn.quaternion.copy(before[i]).slerp(ik, Math.max(0, w));
        });
        list[0] && list[0].updateMatrixWorld(true);
        if (list[0] && list[0].parent) list[0].parent.updateMatrixWorld(true);
    },

    // ---------- Badan: putar (twist, + = ke kiri), condong (lean, + = ke depan) ----------
    applySpine(twist, lean, side, w, right, up) {
        const { spine, spine1, spine2 } = this.bones;
        const list = [spine, spine1, spine2].filter(Boolean);
        if (!list.length || w <= 0.001) return;
        const before = this.snapshot(list);
        const shares = list.length === 3 ? [0.25, 0.35, 0.4] : list.map(() => 1 / list.length);
        const qT = new THREE.Quaternion(), qL = new THREE.Quaternion(), qS = new THREE.Quaternion();
        const fwd = new THREE.Vector3().crossVectors(up, right);
        list.forEach((bn, i) => {
            qT.setFromAxisAngle(up, twist * shares[i]);
            qL.setFromAxisAngle(right, -lean * shares[i]);
            qS.setFromAxisAngle(fwd, side * shares[i]);
            this.rotateWorld(bn, qT.multiply(qL).multiply(qS));
        });
        this.blend(list, before, w);
        list[0].updateMatrixWorld(true);
    },

    // ---------- IK dua tulang (bahu-siku-pergelangan) dengan penolak silinder badan/rompi ----------
    solveArm(upper, lower, hand, target, pole, torso) {
        const a = upper.getWorldPosition(this._v1);
        const b = lower.getWorldPosition(this._v2);
        const c = hand.getWorldPosition(this._v3);
        const la = a.distanceTo(b), lb = b.distanceTo(c);
        const toT = this._v4.copy(target).sub(a);
        let d = toT.length();
        if (d < 1e-5) return;
        const dir = toT.divideScalar(d);
        d = THREE.MathUtils.clamp(d, Math.abs(la - lb) + 1e-3, (la + lb) * 0.998);
        const pv = this._v5.copy(pole).sub(a);
        pv.addScaledVector(dir, -pv.dot(dir));
        if (pv.lengthSq() < 1e-10) pv.set(0, -1, 0).addScaledVector(dir, -dir.y);
        pv.normalize();
        const cosA = THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
        const sinA = Math.sqrt(1 - cosA * cosA);
        const elbow = a.clone().addScaledVector(dir, cosA * la).addScaledVector(pv, sinA * la);
        const wrist = a.clone().addScaledVector(dir, d);
        // Dorong siku & lengan bawah keluar dari silinder dada/rompi sambil mempertahankan panjang tulang persis
        if (torso && torso.hips && torso.chest && sinA > 0.02) {
            const segY = Math.max(0.25, torso.chest.y - torso.hips.y);
            const clearE = torso.radius + 0.13;
            const clearM = torso.radius + 0.11;
            for (let it = 0; it < 3; it++) {
                let pushed = false;
                // Cek siku & titik tengah lengan bawah terhadap sumbu badan (pinggul -> dada)
                for (let k = 0; k < 2; k++) {
                    const px = k === 0 ? elbow.x : (elbow.x * 0.52 + wrist.x * 0.48);
                    const py = k === 0 ? elbow.y : (elbow.y * 0.52 + wrist.y * 0.48);
                    const pz = k === 0 ? elbow.z : (elbow.z * 0.52 + wrist.z * 0.48);
                    const tH = THREE.MathUtils.clamp((py - torso.hips.y) / segY, -0.1, 1.05);
                    const cX = torso.hips.x + (torso.chest.x - torso.hips.x) * tH;
                    const cZ = torso.hips.z + (torso.chest.z - torso.hips.z) * tH;
                    const dx = px - cX, dz = pz - cZ;
                    const dXZ = Math.hypot(dx, dz);
                    const lim = k === 0 ? clearE : clearM;
                    if (dXZ < lim) {
                        const push = (lim - dXZ) * (k === 0 ? 1.05 : 1.45);
                        if (dXZ > 1e-4) {
                            elbow.x += (dx / dXZ) * push;
                            elbow.z += (dz / dXZ) * push;
                        } else if (torso.fwd) {
                            elbow.addScaledVector(torso.fwd, push);
                        }
                        if (torso.fwd) elbow.addScaledVector(torso.fwd, push * 0.35);
                        pushed = true;
                    }
                }
                if (!pushed) break;
                // Proyeksikan kembali ke lingkaran IK eksak (jarak la dari bahu, lb dari pergelangan)
                pv.copy(elbow).sub(a);
                pv.addScaledVector(dir, -pv.dot(dir));
                if (pv.lengthSq() > 1e-10) {
                    pv.normalize();
                    elbow.copy(a).addScaledVector(dir, cosA * la).addScaledVector(pv, sinA * la);
                }
            }
        }
        this.rotateToward(upper, b.clone().sub(a), elbow.sub(a));
        const b2 = lower.getWorldPosition(new THREE.Vector3());
        const c2 = hand.getWorldPosition(new THREE.Vector3());
        this.rotateToward(lower, c2.sub(b2), wrist.sub(b2));
    },

    // Orientasi tangan yang diinginkan dari sumbu telapak dunia: F (ke buku jari), L (ke arah jempol)
    handQuatFromBasis(hand, F, L, out) {
        this._m1.makeBasis(F, L, this._v5.crossVectors(F, L));
        return out.setFromRotationMatrix(this._m1).multiply(hand.qBInv);
    },

    // Setengah puntiran telapak dipindah ke lengan bawah supaya kulit pergelangan tidak terpilin
    setHandQuat(lower, handBone, qDesired) {
        const elbow = lower.getWorldPosition(new THREE.Vector3());
        const wrist = handBone.getWorldPosition(new THREE.Vector3());
        const axis = wrist.sub(elbow).normalize();
        const cur = handBone.getWorldQuaternion(new THREE.Quaternion());
        const delta = qDesired.clone().multiply(cur.invert());
        if (delta.w < 0) { delta.x *= -1; delta.y *= -1; delta.z *= -1; delta.w *= -1; }
        const proj = axis.dot(new THREE.Vector3(delta.x, delta.y, delta.z));
        const twist = new THREE.Quaternion(axis.x * proj, axis.y * proj, axis.z * proj, delta.w);
        if (twist.lengthSq() > 1e-8) {
            twist.normalize();
            this.rotateWorld(lower, new THREE.Quaternion().slerp(twist, 0.5));
        }
        this.setWorldQuat(handBone, qDesired);
    },

    /**
     * Target satu tangan dari titik genggam: orientasi telapak (F ke buku jari, L ke arah jempol,
     * N keluar dari telapak) dan posisi pergelangan. off: { f (x panjang telapak), n, l } meter.
     */
    handTarget(isRight, grip, basis, off) {
        const hand = isRight ? this.hands.right : this.hands.left;
        const qHand = this.handQuatFromBasis(hand, basis.F, basis.L, new THREE.Quaternion());
        const wristTarget = grip.clone()
            .addScaledVector(basis.F, -hand.palmLen * off.f)
            .addScaledVector(basis.N, -off.n)
            .addScaledVector(basis.L, -(off.l || 0));
        return { qHand, wristTarget };
    },

    // Lengan diarahkan ke target lalu dicampur dengan pose animasi sebesar w
    solveHand(isRight, target, pole, w, torso) {
        if (w <= 0.001) return;
        const B = this.bones;
        const upper = isRight ? B.rArm : B.lArm, lower = isRight ? B.rFore : B.lFore, hb = isRight ? B.rHand : B.lHand;
        const list = [upper, lower, hb];
        const before = this.snapshot(list);
        this.solveArm(upper, lower, hb, target.wristTarget, pole, torso);
        this.setHandQuat(lower, hb, target.qHand);
        this.blend(list, before, w);
        upper.updateMatrixWorld(true);
    },

    // Jari menekuk menggenggam: sumbu tekuk = arah jempol (kanan) / kebalikannya (kiri)
    curlFingers(isRight, amount) {
        if (amount <= 0.001) return;
        const hand = isRight ? this.hands.right : this.hands.left;
        const hq = hand.bone.getWorldQuaternion(new THREE.Quaternion());
        const basisQ = hq.clone().multiply(hand.qB);
        const F = new THREE.Vector3(1, 0, 0).applyQuaternion(basisQ);
        const L = new THREE.Vector3(0, 1, 0).applyQuaternion(basisQ);
        const axisF = isRight ? L.clone() : L.clone().negate();
        const q = new THREE.Quaternion();
        hand.fingers.forEach((chain) => {
            chain.forEach((bn, j) => {
                q.setFromAxisAngle(axisF, FISH_RIG_FINGER_CURL[j] * amount);
                this.rotateWorld(bn, q);
            });
        });
        const axisT = isRight ? F.clone().negate() : F.clone();
        hand.thumb.forEach((bn, j) => {
            q.setFromAxisAngle(axisT, FISH_RIG_THUMB_CURL[j] * amount);
            this.rotateWorld(bn, q);
        });
    },

    // Kepala & leher menoleh ke titik (dibatasi supaya tidak patah)
    lookAt(target, faceDir, w) {
        const { neck, head } = this.bones;
        if (!head || w <= 0.001 || !target || !faceDir) return;
        if (!Number.isFinite(target.x + target.y + target.z) || !Number.isFinite(faceDir.x + faceDir.y + faceDir.z)) return;
        const hp = head.getWorldPosition(new THREE.Vector3());
        if (!Number.isFinite(hp.x + hp.y + hp.z)) return;
        const want = target.clone().sub(hp);
        if (!(want.lengthSq() > 1e-6)) return;
        want.normalize();
        // batasi menunduk/mendongak dan menoleh
        const flat = new THREE.Vector3(want.x, 0, want.z);
        const faceFlat = new THREE.Vector3(faceDir.x, 0, faceDir.z);
        if (!(flat.lengthSq() > 1e-8) || !(faceFlat.lengthSq() > 1e-8)) return;
        flat.normalize();
        faceFlat.normalize();
        // sudut putar di sumbu +Y dari arah badan ke arah target
        const crossY = faceFlat.z * flat.x - faceFlat.x * flat.z;
        const yaw = THREE.MathUtils.clamp(Math.atan2(crossY, faceFlat.dot(flat)), -1.0, 1.0);
        const pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(want.y, -1, 1)), -0.6, 0.45);
        const up = new THREE.Vector3(0, 1, 0);
        const dir = faceFlat.clone().applyAxisAngle(up, yaw);
        const side = new THREE.Vector3().crossVectors(dir, up);
        if (!(side.lengthSq() > 1e-8)) return;
        side.normalize();
        dir.applyAxisAngle(side, pitch);
        const q = new THREE.Quaternion().setFromUnitVectors(faceFlat, dir);
        if (!Number.isFinite(q.x + q.y + q.z + q.w)) return;
        const qPart = new THREE.Quaternion();
        if (neck) {
            qPart.identity().slerp(q, 0.4 * w);
            this.rotateWorld(neck, qPart);
        }
        qPart.identity().slerp(q, (neck ? 0.6 : 1) * w);
        this.rotateWorld(head, qPart);
    }
};

window.PandoraFishingRig = PandoraFishingRig;
