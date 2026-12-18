import * as THREE from 'three';
import { buildRoom, SPOTS, HUB, ROOM } from './room.js';
import { Character } from './character.js';

// ---- Character config (swap the model here) --------------------------------------------
// Roommate.glb: MakeHuman/MPFB character (CC0) from the TalkingHead project, optimised for
// mobile. See THIRD_PARTY_NOTICES.md.
export const CHARACTER = {
  url: '../characters/Roommate.glb',
  height: 1.7,
  walkSpeed: 1.0,
  facingOffset: 0,
  armDown: -0.6,
  // Bone names of the rig (Mixamo-style names without prefix, as produced by MakeHuman/MPFB).
  rig: {
    hips: 'Hips', spine: ['Spine', 'Spine1', 'Spine2'], neck: 'Neck', head: 'Head',
    armL: 'LeftArm', armR: 'RightArm', foreArmL: 'LeftForeArm', foreArmR: 'RightForeArm',
    thighL: 'LeftUpLeg', thighR: 'RightUpLeg', kneeL: 'LeftLeg', kneeR: 'RightLeg',
    footL: 'LeftFoot', footR: 'RightFoot',
  },
};

const FPS_CAP = 30;
const canvas = document.getElementById('c');
const msg = document.getElementById('msg');
const post = (o) => { try { window.AndroidBridge && window.AndroidBridge.post(JSON.stringify(o)); } catch (e) {} };

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = false;           // no real-time shadows (perf); blob shadow instead

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14121a);
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);

const { applyTimeOfDay } = buildRoom(scene);

// ---- Camera: corner view, gentle drag-to-orbit, fitted to any aspect ratio -------------
const view = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0 };
const TARGET = new THREE.Vector3(0.1, 1.15, -0.2);
const BASE_DIR = new THREE.Vector3(0.62, 0.52, 0.78).normalize();
function layoutCamera() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Fit the room's width on narrow (portrait) screens by widening the FOV a bit and
  // backing off just enough; landscape keeps the tighter 32 degree view.
  camera.fov = camera.aspect < 1 ? 42 : 32;
  const roomW = 8.4;                                   // projected room width at this angle
  const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);
  const fitW = (roomW / 2) / Math.tan(hfov / 2);
  const fitH = 4.4 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);   // room height (~8.8m)
  camera.userData.dist = Math.max(Math.min(fitW, fitH * 1.15), 9);
  camera.updateProjectionMatrix();
}
function placeCamera() {
  if (window.Room && window.Room.focus) { const f = window.Room.focus; camera.position.set(f.px, f.py, f.pz); camera.lookAt(f.tx, f.ty, f.tz); return; }
  const d = camera.userData.dist;
  const dir = BASE_DIR.clone()
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), view.yaw)
    .applyAxisAngle(new THREE.Vector3(1, 0, 0), -view.pitch);
  camera.position.copy(TARGET).addScaledVector(dir, d);
  camera.lookAt(TARGET);
}
window.addEventListener('resize', layoutCamera);
layoutCamera();

let drag = null;
canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, yaw: view.targetYaw, pitch: view.targetPitch }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!drag) return;
  view.targetYaw = THREE.MathUtils.clamp(drag.yaw - (e.clientX - drag.x) * 0.004, -0.5, 0.35);
  view.targetPitch = THREE.MathUtils.clamp(drag.pitch + (e.clientY - drag.y) * 0.003, -0.15, 0.3);
});
const endDrag = () => { drag = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('dblclick', () => { view.targetYaw = 0; view.targetPitch = 0; });

// ---- Character -------------------------------------------------------------------------
const character = new Character(scene, CHARACTER);

// Phase 1 demo behaviour only: visit spots in the room, idle there, repeat.
// (The real activity state machine arrives in Phase 2.)
const spotOrder = ['center', 'desk', 'bookshelf', 'sofa', 'window', 'bed'];
let currentSpot = 'center';
function goTo(name) {
  const s = SPOTS[name];
  const pts = [];
  if (Math.hypot(character.x - HUB.x, character.z - HUB.z) > 0.15) pts.push({ x: HUB.x, z: HUB.z });
  if (name !== 'center') pts.push({ x: s.x, z: s.z });
  character.walkPath(pts, () => {
    currentSpot = name;
    character.faceTowards(s.look[0], s.look[2]);
    idleTimer = 7 + Math.random() * 8;
  });
}
let idleTimer = 3;
function demoTick(dt) {
  if (window.Room && window.Room.demo === false) return;
  if (character.state !== 'idle') return;
  idleTimer -= dt;
  if (idleTimer <= 0) {
    idleTimer = 999;
    let next; do { next = spotOrder[(Math.random() * spotOrder.length) | 0]; } while (next === currentSpot);
    goTo(next);
  }
}

// ---- Loop (capped at 30 fps, fully stopped when paused) --------------------------------
let running = false, rafId = 0, last = 0, acc = 0, frames = 0, fpsT = 0, todT = 0;
function frame(now) {
  rafId = requestAnimationFrame(frame);
  const dtMs = now - last; last = now;
  acc += dtMs;
  const step = 1000 / FPS_CAP;
  if (acc < step - 1) return;
  const dt = Math.min(acc, 100) / 1000; acc = 0;
  character.update(dt);
  demoTick(dt);
  view.yaw += (view.targetYaw - view.yaw) * Math.min(1, dt * 6);
  view.pitch += (view.targetPitch - view.pitch) * Math.min(1, dt * 6);
  placeCamera();
  renderer.render(scene, camera);
  frames++; fpsT += dt; todT += dt;
  if (todT > 60) { todT = 0; applyTimeOfDay(); }
  if (fpsT >= 10) { post({ type: 'fps', value: Math.round(frames / fpsT) }); frames = 0; fpsT = 0; }
}
function start() { if (running) return; running = true; last = performance.now(); acc = 0; rafId = requestAnimationFrame(frame); }
function stop() { running = false; cancelAnimationFrame(rafId); }

// Public API for Kotlin (lifecycle) and later phases.
window.Room = {
  pause: stop,
  resume() { applyTimeOfDay(); start(); },
  goTo,
  get state() { return { spot: currentSpot, x: character.x, z: character.z, mode: character.state }; },
  _debug: { character, camera, scene, renderer, view },
};

try {
  character.setPosition(SPOTS.center.x, SPOTS.center.z);
  character.heading = character.targetHeading = Math.atan2(0.3, 1);
  await character.load();
  start();
  post({ type: 'ready', character: CHARACTER.url, clips: character.clipNames });
} catch (e) {
  msg.textContent = 'Could not load character: ' + e.message;
  post({ type: 'error', message: String(e && e.stack || e) });
  start(); // still show the room
}
document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
