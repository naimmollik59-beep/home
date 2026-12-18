// Character: loads a rigged GLB, plays its real animation clips, and layers a light
// procedural idle (breathing, weight shift, head look-around) on the model's skeleton.
//
// The model path is the only thing that ties this to a specific character. To use a better
// rigged model later, drop the .glb into assets/characters/ and change CHARACTER in main.js.
// Clip names are mapped in CLIP_ALIASES so differently-named clips (e.g. "Walking",
// "mixamo.com") can be wired up without touching the rest of the app.
import * as THREE from 'three';
import { GLTFLoader } from './../vendor/addons/loaders/GLTFLoader.js';

const CLIP_ALIASES = {
  walk: ['walk', 'walking', 'Walk', 'Walking'],
  idle: ['idle', 'Idle'],
};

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
    this.t = Math.random() * 10;
    this.heading = 0;                       // radians, 0 = facing +Z
    this.targetHeading = 0;
    this.path = [];
    this.onArrive = null;
    this.state = 'idle';                    // 'idle' | 'walking'
    this.headLook = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0, next: 2 };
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
      if (o.isMesh) { o.frustumCulled = false; if (o.material) o.material.side = THREE.FrontSide; }
      if (o.isBone) this.bones[o.name] = o;
    });
    // Normalise height so any model fits the room.
    const box = new THREE.Box3().setFromObject(model);
    const h = box.max.y - box.min.y;
    const s = this.config.height / h;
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
    this.clips = {};
    for (const [role, names] of Object.entries(CLIP_ALIASES)) {
      const clip = gltf.animations.find(a => names.includes(a.name));
      if (clip) { this.actions[role] = this.mixer.clipAction(clip); this.clips[role] = clip; }
    }
    // Models with a single unnamed clip: treat it as "walk".
    if (!this.actions.walk && gltf.animations.length === 1) {
      this.actions.walk = this.mixer.clipAction(gltf.animations[0]);
    }
    this.clipNames = gltf.animations.map(a => a.name);
    this.resetToBind();
    return this;
  }

  // Re-colours a texture-less / logo-textured body by region using bind-pose heights, so a
  // generic rigged mesh reads as a person in clothes. Replace with real textures when a
  // better model is dropped in (just remove `outfit` from the config).
  _applyOutfit(model, o) {
    model.updateMatrixWorld(true);
    model.traverse(m => {
      if (!m.isSkinnedMesh) return;
      const pos = m.geometry.attributes.position, n = pos.count, v = new THREE.Vector3();
      const verts = [];
      let minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < n; i++) {
        m.getVertexPosition ? m.getVertexPosition(i, v) : v.fromBufferAttribute(pos, i);
        if (m.applyBoneTransform) m.applyBoneTransform(i, v);
        v.applyMatrix4(m.matrixWorld);
        verts.push(v.clone());
        minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
      }
      const H = maxY - minY, cols = new Float32Array(n * 3), c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        const t = (verts[i].y - minY) / H, ax = Math.abs(verts[i].x) / H;
        let col;
        if (t < 0.06) col = o.shoes;
        else if (t < 0.47) col = o.legs;
        else if (t > 0.935) col = o.hair;
        else if (t > 0.845) col = o.skin;
        else if (ax > 0.13 && t < 0.52) col = o.skin;      // hands
        else col = o.shirt;
        c.set(col).convertSRGBToLinear();
        cols.set([c.r, c.g, c.b], i * 3);
      }
      m.geometry.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
    });
  }

  resetToBind() {
    for (const [b, v] of this.bind) { b.position.copy(v.p); b.quaternion.copy(v.q); b.scale.copy(v.s); }
  }

  setPosition(x, z) { this.root.position.set(x, 0, z); this.blobShadow.position.set(x, 0.02, z); }
  get x() { return this.root.position.x; }
  get z() { return this.root.position.z; }

  faceTowards(x, z) { this.targetHeading = Math.atan2(x - this.x, z - this.z); }

  /** Walk along a list of {x,z} points, then call cb. */
  walkPath(points, cb) {
    this.path = points.slice();
    this.onArrive = cb || null;
    if (this.path.length) this._startWalk();
    else if (cb) cb();
  }

  _startWalk() {
    this.state = 'walking';
    const a = this.actions.walk;
    if (a) { a.reset(); a.setEffectiveWeight(1); a.fadeIn(0.25).play(); }
  }

  _stopWalk() {
    this.state = 'idle';
    const a = this.actions.walk;
    if (a) { a.stop(); }
    this.resetToBind();
  }

  update(dt) {
    this.t += dt;
    if (this.state === 'walking') {
      const speed = this.config.walkSpeed;
      const p = this.path[0];
      const dx = p.x - this.x, dz = p.z - this.z;
      const dist = Math.hypot(dx, dz);
      this.targetHeading = Math.atan2(dx, dz);
      const step = speed * dt;
      if (dist <= step) {
        this.setPosition(p.x, p.z);
        this.path.shift();
        if (!this.path.length) {
          this._stopWalk();
          const cb = this.onArrive; this.onArrive = null;
          if (cb) cb();
        }
      } else {
        this.setPosition(this.x + (dx / dist) * step, this.z + (dz / dist) * step);
      }
      if (this.actions.walk) this.actions.walk.timeScale = speed / (this.config.clipSpeed || 1.2);
    }

    // Smooth turning (shortest way round).
    let d = this.targetHeading - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const turn = (this.state === 'walking' ? 7 : 3.5) * dt;
    this.heading += Math.abs(d) < turn ? d : Math.sign(d) * turn;
    this.root.rotation.y = this.heading;

    if (this.mixer && this.state === 'walking') this.mixer.update(dt);
    else if (this.model) this._proceduralIdle(dt);
  }

  // Subtle living-person motion on top of the bind pose.
  _proceduralIdle(dt) {
    const t = this.t, B = this.bones, S = this.config.bones || {};
    this.resetToBind();
    const rot = (name, x, y, z) => {
      const b = B[name]; if (!b) return;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
      b.quaternion.multiply(q);
    };
    const breathe = Math.sin(t * 1.7) * 0.012;
    const sway = Math.sin(t * 0.55) * 0.02;
    if (S.torso) { rot(S.torso[0], breathe, 0, sway * 0.5); }
    if (S.torso && S.torso[1]) rot(S.torso[1], breathe * 0.6, sway * 0.4, 0);

    // Head: look around every few seconds, glance at camera now and then.
    const hl = this.headLook;
    hl.next -= dt;
    if (hl.next <= 0) {
      hl.next = 2 + Math.random() * 4;
      hl.targetYaw = (Math.random() - 0.5) * 1.0;
      hl.targetPitch = (Math.random() - 0.5) * 0.25;
    }
    const k = 1 - Math.exp(-3 * dt);
    hl.yaw += (hl.targetYaw - hl.yaw) * k;
    hl.pitch += (hl.targetPitch - hl.pitch) * k;
    if (S.neck) {
      const ax = S.headAxes || { yaw: [0, 1, 0], pitch: [1, 0, 0] };
      const e = (a, v) => [a[0] * v, a[1] * v, a[2] * v];
      const y = e(ax.yaw, hl.yaw * 0.5), p = e(ax.pitch, hl.pitch * 0.5);
      for (const n of S.neck) rot(n, y[0] + p[0], y[1] + p[1], y[2] + p[2]);
    }
    // Idle arm hang drift
    if (S.armL) rot(S.armL, 0, 0, Math.sin(t * 0.8) * 0.02);
    if (S.armR) rot(S.armR, 0, 0, -Math.sin(t * 0.8 + 1) * 0.02);
  }
}
