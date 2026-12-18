// Character: loads a rigged GLB and animates it.
//
// Animation strategy (works with any humanoid rig, with or without baked clips):
//  * If the GLB contains a clip mapped in CLIP_ALIASES (e.g. "walk"), that clip is played.
//  * Otherwise the character is posed procedurally. Poses are authored in CHARACTER SPACE
//    (x = right/left, y = up, z = forward), so they do not depend on each rig's local bone
//    axes. That is what makes this work on Blender/MakeHuman rigs with odd bone rolls.
//  * Face: blinking via ARKit-style morph targets (eyeBlinkLeft/Right) when present.
//
// To use another model: drop a GLB in assets/characters/ and edit CHARACTER in main.js.
import * as THREE from 'three';
import { GLTFLoader } from './../vendor/addons/loaders/GLTFLoader.js';

const CLIP_ALIASES = {
  walk: ['walk', 'walking', 'Walk', 'Walking'],
  idle: ['idle', 'Idle'],
};

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _e = new THREE.Euler();

export class Character {
  constructor(scene, config) {
    this.config = config;
    this.root = new THREE.Group();          // world position + heading
    this.root.rotation.order = 'YXZ';
    scene.add(this.root);
    this.model = null;
    this.mixer = null;
    this.actions = {};
    this.bones = {};
    this.bind = new Map();                  // bone -> {p,q,s} captured before any animation
    this.morphMeshes = [];
    this.t = Math.random() * 10;
    this.phase = 0;
    this.heading = 0;                       // radians, 0 = facing +Z
    this.targetHeading = 0;
    this.path = [];
    this.onArrive = null;
    this.state = 'idle';                    // 'idle' | 'walking'
    this.headLook = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0, next: 2 };
    this.blink = { next: 2.5, t: -1 };
    this.blobShadow = this._makeBlobShadow(scene);
  }

  _makeBlobShadow(scene) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(0,0,0,0.5)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.02;
    scene.add(m);
    return m;
  }

  async load() {
    const gltf = await new GLTFLoader().loadAsync(this.config.url);
    const model = gltf.scene;
    model.traverse(o => {
      if (o.isMesh) {
        o.frustumCulled = false;
        if (o.morphTargetDictionary) this.morphMeshes.push(o);
        for (const m of [].concat(o.material)) { if (m && m.map) m.map.anisotropy = 2; }
      }
      if (o.isBone) this.bones[o.name] = o;
    });
    const hide = this.config.hideMeshes || [];
    model.traverse(o => { if (o.isMesh && hide.includes(o.name)) o.visible = false; });

    // Normalise height so any model fits the room.
    const box = new THREE.Box3().setFromObject(model);
    const s = this.config.height / (box.max.y - box.min.y);
    model.scale.multiplyScalar(s);
    model.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(model);
    model.position.y -= box2.min.y;          // feet on the floor
    model.rotation.y = this.config.facingOffset || 0;
    const holder = new THREE.Group(); holder.add(model);
    this.root.add(holder);
    this.model = model;

    if (this.config.outfit) this._applyOutfit(model, this.config.outfit);
    for (const b of Object.values(this.bones)) this.bind.set(b, { p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() });

    this.mixer = new THREE.AnimationMixer(model);
    for (const [role, names] of Object.entries(CLIP_ALIASES)) {
      const clip = gltf.animations.find(a => names.includes(a.name));
      if (clip) this.actions[role] = this.mixer.clipAction(clip);
    }
    this.clipNames = gltf.animations.map(a => a.name);
    this.resetToBind();
    return this;
  }

  // Optional: re-colour a texture-less mesh by body region (kept for simple placeholder rigs).
  _applyOutfit(model, o) {
    model.updateMatrixWorld(true);
    model.traverse(m => {
      if (!m.isSkinnedMesh) return;
      const pos = m.geometry.attributes.position, n = pos.count, v = new THREE.Vector3();
      const verts = []; let minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(pos, i);
        if (m.applyBoneTransform) m.applyBoneTransform(i, v);
        v.applyMatrix4(m.matrixWorld); verts.push(v.clone());
        minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
      }
      const H = maxY - minY, cols = new Float32Array(n * 3), c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        const t = (verts[i].y - minY) / H, ax = Math.abs(verts[i].x) / H;
        let col;
        if (t < 0.06) col = o.shoes; else if (t < 0.47) col = o.legs; else if (t > 0.935) col = o.hair;
        else if (t > 0.845) col = o.skin; else if (ax > 0.13 && t < 0.52) col = o.skin; else col = o.shirt;
        c.set(col).convertSRGBToLinear(); cols.set([c.r, c.g, c.b], i * 3);
      }
      m.geometry.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    });
  }

  resetToBind() {
    for (const [b, v] of this.bind) { b.position.copy(v.p); b.quaternion.copy(v.q); b.scale.copy(v.s); }
  }

  /**
   * Rotate a bone by a CHARACTER-SPACE euler (x,y,z radians) about its own joint, on top of its
   * bind rotation and its (already posed) parent. Call parents before children.
   */
  rot(name, x, y, z) {
    const b = this.bones[name]; if (!b || !b.parent) return;
    b.parent.updateWorldMatrix(true, false);
    b.parent.getWorldQuaternion(_q);                       // parent world
    this.root.getWorldQuaternion(_q2);                     // character-space -> world
    _q3.setFromEuler(_e.set(x, y, z));                     // delta in character space
    const dW = _q2.clone().multiply(_q3).multiply(_q2.clone().invert());   // delta in world space
    // local' = inv(P) * dW * P * bindLocal
    const loc = _q.clone().invert().multiply(dW).multiply(_q).multiply(b.quaternion);   // accumulates on whatever is already applied this frame
    b.quaternion.copy(loc);
    b.updateMatrixWorld(true);
  }

  setPosition(x, z) { this.root.position.set(x, 0, z); this.blobShadow.position.set(x, 0.02, z); }
  get x() { return this.root.position.x; }
  get z() { return this.root.position.z; }

  faceTowards(x, z) { this.targetHeading = Math.atan2(x - this.x, z - this.z); }

  /** Walk along a list of {x,z} points, then call cb. */
  walkPath(points, cb) {
    this.path = points.slice();
    this.onArrive = cb || null;
    if (this.path.length) this._startWalk(); else if (cb) cb();
  }

  _startWalk() {
    this.state = 'walking';
    const a = this.actions.walk;
    if (a) { a.reset(); a.setEffectiveWeight(1); a.fadeIn(0.25).play(); }
  }

  _stopWalk() {
    this.state = 'idle';
    const a = this.actions.walk; if (a) a.stop();
    this.resetToBind();
  }

  update(dt) {
    this.t += dt;
    if (this.state === 'walking') {
      const speed = this.config.walkSpeed;
      const p = this.path[0];
      const dx = p.x - this.x, dz = p.z - this.z, dist = Math.hypot(dx, dz);
      this.targetHeading = Math.atan2(dx, dz);
      const step = speed * dt;
      if (dist <= step) {
        this.setPosition(p.x, p.z); this.path.shift();
        if (!this.path.length) {
          this._stopWalk();
          const cb = this.onArrive; this.onArrive = null; if (cb) cb();
        }
      } else {
        this.setPosition(this.x + (dx / dist) * step, this.z + (dz / dist) * step);
      }
    }

    // Smooth turning (shortest way round).
    let d = this.targetHeading - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const turn = (this.state === 'walking' ? 7 : 3.5) * dt;
    this.heading += Math.abs(d) < turn ? d : Math.sign(d) * turn;
    this.root.rotation.y = this.heading;

    if (!this.model) return;
    if (this.state === 'walking' && this.actions.walk) {
      this.actions.walk.timeScale = this.config.walkSpeed / (this.config.clipSpeed || 1.2);
      this.mixer.update(dt);
    } else {
      this.resetToBind();
      this.root.updateMatrixWorld(true);
      if (this.state === 'walking') this._walkPose(dt); else this._idlePose(dt);
      this._facePose(dt);
    }
  }

  _armsDown() {
    const R = this.config.rig, a = this.config.armDown ?? 1.0;
    if (R.armL) this.rot(R.armL, 0, 0, a);     // left arm: lower about the forward axis
    if (R.armR) this.rot(R.armR, 0, 0, -a);
  }

  _walkPose(dt) {
    const R = this.config.rig;
    this.phase += dt * this.config.walkSpeed * 5.2;
    const f = this.phase, A = 0.5;
    const hips = this.bones[R.hips];
    if (hips) { const b = this.bind.get(hips); hips.position.copy(b.p); hips.position.y += Math.abs(Math.sin(f)) * 0.018; hips.updateMatrixWorld(true); }
    this.rot(R.hips, 0, Math.sin(f) * 0.06, 0);
    this.rot(R.thighL, -Math.sin(f) * A, 0, 0);
    this.rot(R.thighR, Math.sin(f) * A, 0, 0);
    this.rot(R.kneeL, 0.7 * Math.max(0, Math.cos(f)), 0, 0);
    this.rot(R.kneeR, 0.7 * Math.max(0, -Math.cos(f)), 0, 0);
    this.rot(R.footL, -0.15 * Math.max(0, Math.cos(f)), 0, 0);
    this.rot(R.footR, -0.15 * Math.max(0, -Math.cos(f)), 0, 0);
    for (const s of R.spine || []) this.rot(s, 0.02, -Math.sin(f) * 0.05, 0);
    this._armsDown();
    this.rot(R.armL, Math.sin(f) * 0.35, 0, 0);
    this.rot(R.armR, -Math.sin(f) * 0.35, 0, 0);
    this.rot(R.foreArmL, -0.25, 0, 0);
    this.rot(R.foreArmR, -0.25, 0, 0);
    this._head(dt, 0.4);
  }

  _idlePose(dt) {
    const R = this.config.rig, t = this.t;
    const breathe = Math.sin(t * 1.7) * 0.012, sway = Math.sin(t * 0.55) * 0.025;
    this.rot(R.hips, 0, 0, sway * 0.6);
    for (const s of R.spine || []) this.rot(s, breathe, 0, -sway * 0.3);
    this._armsDown();
    this.rot(R.armL, Math.sin(t * 0.8) * 0.02, 0, 0);
    this.rot(R.armR, Math.sin(t * 0.8 + 1) * 0.02, 0, 0);
    this.rot(R.foreArmL, -0.12, 0, 0);
    this.rot(R.foreArmR, -0.12, 0, 0);
    this._head(dt, 1.0);
  }

  _head(dt, amount) {
    const R = this.config.rig, hl = this.headLook;
    hl.next -= dt;
    if (hl.next <= 0) {
      hl.next = 2 + Math.random() * 4;
      hl.targetYaw = (Math.random() - 0.5) * 1.1;
      hl.targetPitch = (Math.random() - 0.4) * 0.3;
    }
    const k = 1 - Math.exp(-3 * dt);
    hl.yaw += (hl.targetYaw - hl.yaw) * k;
    hl.pitch += (hl.targetPitch - hl.pitch) * k;
    this.rot(R.neck, hl.pitch * 0.4 * amount, hl.yaw * 0.45 * amount, 0);
    this.rot(R.head, hl.pitch * 0.6 * amount, hl.yaw * 0.55 * amount, 0);
  }

  // Blinking through ARKit-named morph targets.
  _facePose(dt) {
    const bl = this.blink;
    bl.next -= dt;
    if (bl.next <= 0 && bl.t < 0) { bl.t = 0; bl.next = 2.5 + Math.random() * 4; }
    let v = 0;
    if (bl.t >= 0) { bl.t += dt; const x = bl.t / 0.16; v = x < 1 ? Math.sin(x * Math.PI) : 0; if (x >= 1) bl.t = -1; }
    for (const m of this.morphMeshes) {
      const dict = m.morphTargetDictionary, inf = m.morphTargetInfluences;
      for (const n of ['eyeBlinkLeft', 'eyeBlinkRight']) if (dict[n] !== undefined) inf[dict[n]] = v;
      if (dict.mouthSmileLeft !== undefined) { inf[dict.mouthSmileLeft] = 0.12; inf[dict.mouthSmileRight] = 0.12; }
    }
  }
}
