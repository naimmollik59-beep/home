// Room environment: furniture, lighting, window sky. Everything is built from lightweight
// geometry (no real-time shadows, no large textures) to stay smooth on modest phones.
import * as THREE from 'three';

const M = (color, rough = 0.85, metal = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

// Rounded box: rounded-rect shape extruded with a small bevel. Centered on origin.
function rbox(w, h, d, r = 0.04, mat) {
  const bev = Math.min(r, d / 3);
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2, rr = Math.min(r * 2, w / 2, h / 2);
  s.moveTo(x + rr, y);
  s.lineTo(x + w - rr, y); s.quadraticCurveTo(x + w, y, x + w, y + rr);
  s.lineTo(x + w, y + h - rr); s.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  s.lineTo(x + rr, y + h); s.quadraticCurveTo(x, y + h, x, y + h - rr);
  s.lineTo(x, y + rr); s.quadraticCurveTo(x, y, x + rr, y);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(d - bev * 2, 0.001), bevelEnabled: true, bevelThickness: bev,
    bevelSize: bev * 0.8, bevelSegments: 2, curveSegments: 4,
  });
  g.translate(0, 0, -(d - bev * 2) / 2);
  return new THREE.Mesh(g, mat);
}

// Apply position/rotation (three.js meshes expose these as read-only properties).
function put(mesh, props) {
  if (props.position) mesh.position.copy(props.position);
  if (props.rotation) mesh.rotation.copy(props.rotation);
  return mesh;
}

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

// Fixed pseudo-random so the room looks the same on every launch.
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export const ROOM = { halfW: 3.5, backZ: -3, frontZ: 3.5 };

// Standing spots for the character (x, z) plus the point he faces there.
export const SPOTS = {
  center:   { x: 0.4,  z: 0.9,  look: [0.4, 1.0, -3] },
  desk:     { x: -1.55, z: -0.5, look: [-3.4, 1.1, -0.5] },
  sofa:     { x: -1.0, z: -1.6, look: [-1.0, 0.9, -2.6] },
  bookshelf:{ x: -2.1, z: -2.15, look: [-2.4, 1.2, -3] },
  window:   { x: -1.7, z: 1.7,  look: [-3.5, 1.5, 1.7] },
  bed:      { x: 1.5,  z: -0.5, look: [2.6, 0.6, -1.5] },
};
export const HUB = { x: 0.4, z: 0.9 };

export function buildRoom(scene) {
  const room = new THREE.Group();
  const { halfW, backZ, frontZ } = ROOM;
  const width = halfW * 2, depth = frontZ - backZ;

  // ---- Floor (procedural wood planks) ----
  const wood = canvasTex(512, 512, (g, w, h) => {
    const plank = h / 8;
    for (let i = 0; i < 8; i++) {
      const base = 150 + rnd() * 25;
      g.fillStyle = `rgb(${base + 40},${base - 5},${base - 55})`;
      g.fillRect(0, i * plank, w, plank);
      for (let k = 0; k < 40; k++) {
        g.strokeStyle = `rgba(60,30,10,${0.03 + rnd() * 0.05})`;
        g.beginPath();
        const y = i * plank + rnd() * plank;
        g.moveTo(0, y); g.lineTo(w, y + (rnd() - 0.5) * 4); g.stroke();
      }
      g.fillStyle = 'rgba(40,20,5,0.55)'; g.fillRect(0, i * plank, w, 2);
      const cut = rnd() * w; g.fillRect(cut, i * plank, 2, plank);
    }
  }, [3, 3]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.6 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, (frontZ + backZ) / 2);
  room.add(floor);

  // ---- Walls (back + left; the other two are cut away for the camera) ----
  const wallMat = M(0xd9d2c7, 0.95);
  const wallH = 3;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(width, wallH), wallMat);
  back.position.set(0, wallH / 2, backZ);
  room.add(back);
  const left = new THREE.Mesh(new THREE.PlaneGeometry(depth, wallH), M(0xcfc7bb, 0.95));
  left.rotation.y = Math.PI / 2;
  left.position.set(-halfW, wallH / 2, (frontZ + backZ) / 2);
  room.add(left);
  // baseboards + thickness edges
  room.add(box(width, 0.12, 0.04, M(0xf3efe8), 0, 0.06, backZ + 0.02));
  room.add(box(0.04, 0.12, depth, M(0xf3efe8), -halfW + 0.02, 0.06, (frontZ + backZ) / 2));
  room.add(box(width, 0.14, 0.18, M(0x8d867c), 0, 0.0, frontZ + 0.09)); // floor slab front lip
  room.add(box(0.18, 0.14, depth, M(0x8d867c), halfW + 0.09, 0.0, (frontZ + backZ) / 2));

  // ---- Rug ----
  const rugTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#3f5c73'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e8d8b0'; g.lineWidth = 6; g.strokeRect(14, 14, w - 28, h - 28);
    g.strokeStyle = '#c9785a'; g.lineWidth = 3; g.strokeRect(30, 30, w - 60, h - 60);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.06})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
  });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.4), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 1 }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(0.3, 0.012, -0.9);
  room.add(rug);

  // ---- Windows (emissive sky so the room gets a daylight glow) ----
  const sky = new THREE.MeshBasicMaterial({ color: 0x9fd0ff });
  const makeWindow = (w, h) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), sky));
    const fr = M(0xf4f1ea, 0.5);
    g.add(box(w + 0.16, 0.08, 0.1, fr, 0, h / 2 + 0.04, 0.03));
    g.add(box(w + 0.16, 0.08, 0.1, fr, 0, -h / 2 - 0.04, 0.03));
    g.add(box(0.08, h, 0.1, fr, -w / 2 - 0.04, 0, 0.03));
    g.add(box(0.08, h, 0.1, fr, w / 2 + 0.04, 0, 0.03));
    g.add(box(0.05, h, 0.06, fr, 0, 0, 0.03));
    g.add(box(w, 0.05, 0.06, fr, 0, 0, 0.03));
    g.add(box(w + 0.3, 0.06, 0.22, fr, 0, -h / 2 - 0.1, 0.1)); // sill
    // curtains
    const cur = M(0xb7a58b, 1);
    g.add(box(0.28, h + 0.3, 0.07, cur, -w / 2 - 0.2, 0, 0.1));
    g.add(box(0.28, h + 0.3, 0.07, cur, w / 2 + 0.2, 0, 0.1));
    return g;
  };
  const w1 = makeWindow(1.7, 1.4); w1.position.set(0.1, 1.75, backZ + 0.01); room.add(w1);
  const w2 = makeWindow(1.6, 1.4); w2.rotation.y = Math.PI / 2; w2.position.set(-halfW + 0.01, 1.75, 1.7); room.add(w2);

  // ---- Sofa (back wall) ----
  const sofa = new THREE.Group();
  const fab = M(0x5b6c8a, 0.95), fab2 = M(0x6a7ca0, 0.95);
  sofa.add(put(rbox(2.3, 0.35, 0.95, 0.06, fab), { position: new THREE.Vector3(0, 0.3, 0) }));
  sofa.add(put(rbox(2.3, 0.7, 0.28, 0.07, fab), { position: new THREE.Vector3(0, 0.72, -0.34) }));
  sofa.add(put(rbox(0.28, 0.55, 0.95, 0.07, fab), { position: new THREE.Vector3(-1.07, 0.55, 0) }));
  sofa.add(put(rbox(0.28, 0.55, 0.95, 0.07, fab), { position: new THREE.Vector3(1.07, 0.55, 0) }));
  for (const sx of [-0.45, 0.45]) sofa.add(put(rbox(0.82, 0.18, 0.7, 0.05, fab2), { position: new THREE.Vector3(sx, 0.54, 0.08) }));
  sofa.add(put(rbox(0.38, 0.38, 0.14, 0.05, M(0xe0a458)), { position: new THREE.Vector3(-0.8, 0.78, -0.05), rotation: new THREE.Euler(-0.2, 0.3, 0.1) }));
  sofa.add(put(rbox(0.38, 0.38, 0.14, 0.05, M(0xd9d2c7)), { position: new THREE.Vector3(0.8, 0.78, -0.05), rotation: new THREE.Euler(-0.2, -0.3, -0.1) }));
  for (const sx of [-1.0, 1.0]) for (const sz of [-0.38, 0.38]) sofa.add(box(0.07, 0.12, 0.07, M(0x2a2018), sx, 0.06, sz));
  sofa.position.set(0.4, 0, backZ + 0.55);
  room.add(sofa);

  // ---- Coffee table + objects ----
  const table = new THREE.Group();
  const oak = M(0x9a6b45, 0.55);
  table.add(put(rbox(0.95, 0.06, 0.55, 0.02, oak), { position: new THREE.Vector3(0, 0.4, 0) }));
  table.add(put(rbox(0.8, 0.04, 0.42, 0.015, oak), { position: new THREE.Vector3(0, 0.16, 0) }));
  for (const sx of [-0.4, 0.4]) for (const sz of [-0.22, 0.22]) table.add(box(0.05, 0.4, 0.05, M(0x2a2018), sx, 0.2, sz));
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.09, 14), M(0xf3efe8, 0.4));
  mug.position.set(-0.22, 0.48, 0.05); table.add(mug);
  const book1 = rbox(0.28, 0.035, 0.2, 0.008, M(0xb5443a)); book1.position.set(0.15, 0.452, -0.05); book1.rotation.y = 0.3; table.add(book1);
  const book2 = rbox(0.25, 0.03, 0.18, 0.008, M(0x35603f)); book2.position.set(0.15, 0.484, -0.05); book2.rotation.y = 0.1; table.add(book2);
  table.position.set(0.35, 0, -0.9);
  room.add(table);

  // ---- Desk, monitor, PC, chair (left wall) ----
  const desk = new THREE.Group();
  desk.add(put(rbox(0.8, 0.05, 1.9, 0.015, M(0x3a2f28, 0.5)), { position: new THREE.Vector3(0, 0.76, 0) }));
  for (const sz of [-0.85, 0.85]) { desk.add(box(0.7, 0.74, 0.04, M(0x3a2f28, 0.6), 0, 0.37, sz)); }
  desk.add(box(0.04, 0.5, 1.7, M(0x2a2420), -0.34, 0.45, 0));
  // monitor (faces +x, into the room)
  const scr = canvasTex(256, 160, (g, w, h) => {
    g.fillStyle = '#10161f'; g.fillRect(0, 0, w, h);
    const cols = ['#6cb6ff', '#9ece6a', '#e0af68', '#bb9af7', '#7dcfff'];
    for (let i = 0; i < 12; i++) { g.fillStyle = cols[i % 5]; g.globalAlpha = 0.85; g.fillRect(14 + (i % 3) * 14, 14 + i * 11, 30 + rnd() * 120, 5); }
    g.globalAlpha = 1;
  });
  const monitor = new THREE.Group();
  monitor.add(box(0.03, 0.4, 0.68, M(0x16181d, 0.4)));
  const scrMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.36), new THREE.MeshBasicMaterial({ map: scr }));
  scrMesh.rotation.y = Math.PI / 2; scrMesh.position.x = 0.017; monitor.add(scrMesh);
  monitor.position.set(-0.22, 1.1, 0); desk.add(monitor);
  desk.add(box(0.05, 0.2, 0.05, M(0x16181d), -0.22, 0.88, 0));
  desk.add(box(0.2, 0.015, 0.25, M(0x16181d), -0.22, 0.79, 0));
  desk.add(put(rbox(0.16, 0.012, 0.42, 0.004, M(0x23262c)), { position: new THREE.Vector3(0.1, 0.795, 0) }));
  desk.add(box(0.07, 0.025, 0.1, M(0x23262c), 0.1, 0.8, 0.45));
  desk.add(box(0.22, 0.45, 0.4, M(0x1b1d22, 0.4), -0.28, 0.99, 0.62)); // PC tower
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.01, 0.01), new THREE.MeshBasicMaterial({ color: 0x59f0c7 }));
  led.position.set(-0.17, 1.1, 0.62); desk.add(led);
  const lampArm = box(0.02, 0.3, 0.02, M(0xe0a458, 0.4, 0.3), -0.3, 0.93, -0.7); desk.add(lampArm);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.1, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xe0a458, side: THREE.DoubleSide, roughness: 0.5 }));
  shade.position.set(-0.3, 1.1, -0.7); desk.add(shade);
  desk.position.set(-halfW + 0.45, 0, -0.5);
  room.add(desk);

  const chair = new THREE.Group();
  const cm = M(0x2b2e36, 0.7);
  chair.add(put(rbox(0.5, 0.08, 0.5, 0.03, cm), { position: new THREE.Vector3(0, 0.5, 0) }));
  chair.add(put(rbox(0.46, 0.55, 0.08, 0.03, cm), { position: new THREE.Vector3(-0.0, 0.82, 0.24) }));
  chair.add(box(0.05, 0.4, 0.05, M(0x888888, 0.4, 0.6), 0, 0.26, 0));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; const leg = box(0.3, 0.03, 0.04, M(0x888888, 0.4, 0.6), Math.cos(a) * 0.15, 0.04, Math.sin(a) * 0.15); leg.rotation.y = -a; chair.add(leg); }
  chair.position.set(-2.2, 0, -0.5); chair.rotation.y = -Math.PI / 2 + 0.25;
  room.add(chair);

  // ---- Bookshelf (back wall, left) ----
  const shelf = new THREE.Group();
  const shMat = M(0x6e4b32, 0.7);
  shelf.add(box(1.4, 2.2, 0.04, M(0x4f3624), 0, 1.1, -0.18));
  shelf.add(box(0.05, 2.2, 0.38, shMat, -0.675, 1.1, 0));
  shelf.add(box(0.05, 2.2, 0.38, shMat, 0.675, 1.1, 0));
  const bookCols = [0xb5443a, 0x35603f, 0x2f4a73, 0xe0a458, 0x7d5a8a, 0xd9d2c7, 0x2a2a30, 0x4a8f8c];
  for (let r = 0; r < 5; r++) {
    const y = 0.05 + r * 0.5;
    shelf.add(box(1.4, 0.04, 0.38, shMat, 0, y, 0));
    if (r === 4) continue;
    let x = -0.62;
    while (x < 0.6) {
      const bw = 0.04 + rnd() * 0.05, bh = 0.26 + rnd() * 0.16;
      if (rnd() < 0.1) { x += 0.12; continue; }
      const b = box(bw, bh, 0.22 + rnd() * 0.06, M(bookCols[(rnd() * bookCols.length) | 0], 0.8), x + bw / 2, y + 0.02 + bh / 2, 0);
      b.rotation.z = rnd() < 0.06 ? 0.15 : 0;
      shelf.add(b); x += bw + 0.005;
    }
  }
  shelf.add(box(1.4, 0.04, 0.38, shMat, 0, 2.2, 0));
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), M(0x3d7ea6, 0.5)); globe.position.set(0.4, 2.33, 0); shelf.add(globe);
  shelf.position.set(-2.4, 0, backZ + 0.2);
  room.add(shelf);

  // ---- Bed (back wall, right) ----
  const bed = new THREE.Group();
  bed.add(put(rbox(1.7, 0.3, 2.2, 0.04, M(0x4a3a30, 0.6)), { position: new THREE.Vector3(0, 0.2, 0) }));
  bed.add(put(rbox(1.62, 0.2, 2.05, 0.08, M(0xe9e4da, 0.95)), { position: new THREE.Vector3(0, 0.45, 0.02) }));
  bed.add(put(rbox(1.64, 0.1, 1.2, 0.05, M(0x6f8f72, 0.95)), { position: new THREE.Vector3(0, 0.58, 0.45) }));
  bed.add(put(rbox(1.76, 1.0, 0.1, 0.04, M(0x4a3a30, 0.6)), { position: new THREE.Vector3(0, 0.7, -1.1) }));
  bed.add(put(rbox(0.6, 0.14, 0.38, 0.06, M(0xf5f2ec, 0.95)), { position: new THREE.Vector3(-0.38, 0.62, -0.78) }));
  bed.add(put(rbox(0.6, 0.14, 0.38, 0.06, M(0xf5f2ec, 0.95)), { position: new THREE.Vector3(0.38, 0.62, -0.78) }));
  bed.position.set(2.65, 0, backZ + 1.2);
  room.add(bed);
  const nightstand = box(0.4, 0.45, 0.4, M(0x6e4b32, 0.7), 1.55, 0.225, backZ + 0.25); room.add(nightstand);

  // ---- Floor lamp, plants, wall art, string lights ----
  const lamp = new THREE.Group();
  lamp.add(box(0.02, 1.5, 0.02, M(0x2a2a30, 0.4, 0.5), 0, 0.75, 0));
  lamp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 20), M(0x2a2a30, 0.4, 0.5)));
  const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.28, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffc27a, emissiveIntensity: 0.9, side: THREE.DoubleSide }));
  lampShade.position.y = 1.55; lamp.add(lampShade);
  lamp.position.set(-1.8, 0, backZ + 0.4); room.add(lamp);
  const lampLight = new THREE.PointLight(0xffc98a, 0.0, 6, 1.6); lampLight.position.set(-1.8, 1.5, backZ + 0.5); room.add(lampLight);

  const plant = (x, z, s = 1) => {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.17 * s, 0.12 * s, 0.28 * s, 14), M(0xc9785a, 0.8)); pot.position.y = 0.14 * s; g.add(pot);
    const leafMat = M(0x3f7d4e, 0.8);
    for (let i = 0; i < 9; i++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.15 * s, 8, 6), leafMat);
      leaf.scale.set(0.5, 1.5, 0.2);
      const a = (i / 9) * Math.PI * 2;
      leaf.position.set(Math.cos(a) * 0.1 * s, (0.5 + (i % 3) * 0.12) * s, Math.sin(a) * 0.1 * s);
      leaf.rotation.set(Math.sin(a) * 0.5, -a, -Math.cos(a) * 0.5);
      g.add(leaf);
    }
    g.position.set(x, 0, z); return g;
  };
  room.add(plant(-3.0, 2.6, 1.2));
  room.add(plant(3.0, 2.9, 1.0));
  room.add(plant(-0.9, backZ + 0.3, 0.8));

  const art = (x, y, z, w, h, color, ry = 0) => {
    const g = new THREE.Group();
    g.add(box(w + 0.08, h + 0.08, 0.04, M(0x2a2420), 0, 0, 0));
    const t = canvasTex(128, 128, (c, W, H) => {
      c.fillStyle = color; c.fillRect(0, 0, W, H);
      c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.arc(W * 0.65, H * 0.35, 20, 0, 7); c.fill();
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.moveTo(0, H); c.lineTo(W * 0.4, H * 0.5); c.lineTo(W * 0.8, H); c.fill();
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t })); p.position.z = 0.025; g.add(p);
    g.position.set(x, y, z); g.rotation.y = ry; return g;
  };
  room.add(art(2.6, 2.1, backZ + 0.03, 0.8, 0.55, '#e0a458'));
  room.add(art(-0.8, 2.25, backZ + 0.03, 0.5, 0.65, '#6a8caf'));
  room.add(art(-halfW + 0.03, 2.1, -1.8, 0.7, 0.5, '#8aa37b', Math.PI / 2));

  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe7b0 });
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), bulbMat);
    bulb.position.set(-3.2 + t * 6.2, 2.78 - Math.sin(t * Math.PI * 4) * 0.05 - Math.sin(t * Math.PI) * 0.1, backZ + 0.05);
    room.add(bulb);
  }
  room.add(box(0.6, 0.02, 0.4, M(0xe9e4da), 2.7, 1.0, backZ + 0.0)); // little shelf over bed
  scene.add(room);

  // ---- Lights ----
  const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x8a7a6a, 0.9);
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
  sun.position.set(-4, 7, 6);
  scene.add(hemi, sun);

  // Time of day: sky + light colour follow the phone's clock.
  function applyTimeOfDay(date = new Date()) {
    const h = date.getHours() + date.getMinutes() / 60;
    const day = Math.max(0, Math.min(1, Math.sin(((h - 6) / 12) * Math.PI)));
    const night = new THREE.Color(0x0e1530), noon = new THREE.Color(0x9fd0ff), dusk = new THREE.Color(0xf2a36b);
    const sunsetness = Math.max(0, 1 - Math.abs(day - 0.15) / 0.2) * (day > 0 ? 1 : 0);
    sky.color.copy(night).lerp(noon, day).lerp(dusk, sunsetness * 0.7);
    sun.intensity = 0.15 + day * 1.5;
    sun.color.set(0xfff1d6).lerp(new THREE.Color(0xffb27a), sunsetness);
    hemi.intensity = 0.55 + day * 0.45;
    hemi.color.set(0x7f8fc0).lerp(new THREE.Color(0xdfe8ff), day);
    lampLight.intensity = (1 - day) * 5.5 + 0.8;
    lampShade.material.emissiveIntensity = 0.5 + (1 - day) * 1.2;
    return { day };
  }
  applyTimeOfDay();

  return { group: room, applyTimeOfDay };
}
