import { ROLL_CUISINES, buildBipyramid } from "/lib/roll-die.js";

const DRAG_THRESHOLD = 28;
const SHAKE_DELTA = 16;
const SHAKE_COOLDOWN_MS = 1400;
const IDLE_ROTATION = { x: -18, y: -22, z: 0 };
const RIG_ROTATION = { x: -16, y: -24, z: 0 };
const LIGHT = { x: -0.42, y: -0.74, z: 0.52 };
const PERSPECTIVE = 900;
const DIE_SIDES = ROLL_CUISINES.length / 2;

let radius = 112;
let cuisine = "";
let rolling = false;
let settled = false;
let rollFrame = 0;
let dieRotation = { ...IDLE_ROTATION };
let drag = null;
let motionListening = false;
let motionBlocked = false;
let lastMotion = null;
let lastShakeAt = 0;
let settleRotations = [];
let geometry = buildBipyramid(DIE_SIDES, radius);
let stageWidth = 0;
let stageHeight = 0;

const die = document.querySelector("#die");
const dieRig = document.querySelector("#die-rig");
const dieStage = document.querySelector("#die-stage");
const labelLayer = document.querySelector("#die-labels");
const live = document.querySelector("#live");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const faceElements = ROLL_CUISINES.map((name, index) => {
  const face = document.createElement("div");
  face.className = "die-face";
  face.dataset.face = String(index);
  face.textContent = name;
  die.append(face);
  return face;
});

const faceLabels = faceElements.map((face) => {
  const label = document.createElement("span");
  label.className = "die-label";
  label.dataset.face = face.dataset.face;
  label.textContent = face.textContent.trim();
  labelLayer.append(label);
  return label;
});

document.addEventListener("pointerdown", () => {
  enableMotion();
});
dieStage.addEventListener("pointerdown", onPointerDown);
dieStage.addEventListener("pointermove", onPointerMove);
dieStage.addEventListener("pointerup", onPointerUp);
dieStage.addEventListener("pointercancel", onPointerUp);
dieStage.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    if (!rolling) rollDice();
  }
});

function faceRotation(face) {
  return settleRotations[face] || IDLE_ROTATION;
}

function spinForward(current, target, turns) {
  const base = current + turns * 360;
  const delta = ((target - base) % 360 + 360) % 360;
  return base + delta;
}

function readDieMetrics() {
  radius = window.innerHeight < 740 || window.innerWidth < 380 ? 96 : 112;
  geometry = buildBipyramid(DIE_SIDES, radius);
  stageWidth = dieStage.clientWidth;
  stageHeight = dieStage.clientHeight;
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm(a) {
  const size = Math.hypot(a.x, a.y, a.z) || 1;
  return scale(a, 1 / size);
}

function faceBasis(faceIndex) {
  const face = geometry.faces[faceIndex];
  let yAxis = scale(norm(sub(face.vertices[0], face.center)), -1);
  let xAxis = norm(cross(yAxis, face.normal));
  const localOf = (vertex) => {
    const offset = sub(vertex, face.center);
    return { x: dot(offset, xAxis), y: dot(offset, yAxis) };
  };
  let local = face.vertices.map(localOf);
  const second = face.vertices[1];
  const mapped = {
    x: face.center.x + xAxis.x * local[1].x + yAxis.x * local[1].y,
    y: face.center.y + xAxis.y * local[1].x + yAxis.y * local[1].y,
    z: face.center.z + xAxis.z * local[1].x + yAxis.z * local[1].y,
  };
  if (Math.hypot(mapped.x - second.x, mapped.y - second.y, mapped.z - second.z) > 0.8) {
    xAxis = scale(xAxis, -1);
    local = face.vertices.map(localOf);
  }
  return { xAxis, yAxis, zAxis: face.normal, center: face.center, local };
}

function orientFaces() {
  faceElements.forEach((face) => {
    const basis = faceBasis(Number(face.dataset.face));
    const xs = basis.local.map((point) => point.x);
    const ys = basis.local.map((point) => point.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const width = Math.max(...xs) - minX;
    const height = Math.max(...ys) - minY;
    face.style.width = `${width}px`;
    face.style.height = `${height}px`;
    face.style.left = `${minX}px`;
    face.style.top = `${minY}px`;
    face.style.transformOrigin = `${-minX}px ${-minY}px`;
    face.style.clipPath = `polygon(${basis.local
      .map((point) => `${((point.x - minX) / width) * 100}% ${((point.y - minY) / height) * 100}%`)
      .join(", ")})`;
    const { xAxis, yAxis, zAxis, center } = basis;
    face.style.transform = `matrix3d(${xAxis.x}, ${xAxis.y}, ${xAxis.z}, 0, ${yAxis.x}, ${yAxis.y}, ${yAxis.z}, 0, ${zAxis.x}, ${zAxis.y}, ${zAxis.z}, 0, ${center.x}, ${center.y}, ${center.z}, 1)`;
  });
}

function computeSettleRotations() {
  settleRotations = geometry.faces.map((face) => {
    let best = { x: 0, y: 0, z: -Infinity };
    for (let x = -180; x <= 180; x += 6) {
      for (let y = -180; y <= 180; y += 6) {
        const world = rotatePoint(rotatePoint(face.normal, { x, y, z: 0 }), RIG_ROTATION);
        if (world.z > best.z) best = { x, y, z: world.z };
      }
    }
    for (let x = best.x - 6; x <= best.x + 6; x += 1) {
      for (let y = best.y - 6; y <= best.y + 6; y += 1) {
        const world = rotatePoint(rotatePoint(face.normal, { x, y, z: 0 }), RIG_ROTATION);
        if (world.z > best.z) best = { x, y, z: world.z };
      }
    }
    return { x: best.x, y: best.y, z: 0 };
  });
}

function setDieRotation(rotation) {
  dieRotation = rotation;
  die.style.transform = `rotateX(${rotation.x}deg) rotateY(${rotation.y}deg) rotateZ(${rotation.z}deg)`;
  updateLighting();
  updateLabels();
}

function updateLighting() {
  faceElements.forEach((face) => {
    const normal = toWorld(geometry.faces[Number(face.dataset.face)].normal);
    const diffuse = normal.x * LIGHT.x + normal.y * LIGHT.y + normal.z * LIGHT.z;
    const facing = Math.max(0, diffuse);
    face.style.setProperty("--lit", (0.28 + 0.72 * facing).toFixed(3));
    face.style.setProperty("--spec", (facing ** 3).toFixed(3));
  });
}

function rotatePoint(point, rotation) {
  const zRad = ((rotation.z || 0) * Math.PI) / 180;
  const yRad = (rotation.y * Math.PI) / 180;
  const xRad = (rotation.x * Math.PI) / 180;
  const cosZ = Math.cos(zRad);
  const sinZ = Math.sin(zRad);
  const x1 = point.x * cosZ - point.y * sinZ;
  const y1 = point.x * sinZ + point.y * cosZ;
  const cosY = Math.cos(yRad);
  const sinY = Math.sin(yRad);
  const x2 = x1 * cosY + point.z * sinY;
  const z2 = -x1 * sinY + point.z * cosY;
  const cosX = Math.cos(xRad);
  const sinX = Math.sin(xRad);
  return {
    x: x2,
    y: y1 * cosX - z2 * sinX,
    z: y1 * sinX + z2 * cosX,
  };
}

function toWorld(point) {
  return rotatePoint(rotatePoint(point, dieRotation), RIG_ROTATION);
}

function updateLabels() {
  const originX = stageWidth / 2;
  const originY = stageHeight / 2;
  const visible = [];

  faceElements.forEach((face, index) => {
    const shape = geometry.faces[index];
    const normal = toWorld(shape.normal);
    const center = toWorld(shape.center);
    const depth = PERSPECTIVE / (PERSPECTIVE - center.z);
    const lit = normal.x * LIGHT.x + normal.y * LIGHT.y + normal.z * LIGHT.z;
    visible.push({
      index,
      facing: normal.z,
      lit,
      x: originX + center.x * depth,
      y: originY + center.y * depth,
    });
  });

  visible.sort((a, b) => b.facing - a.facing);
  const placed = [];
  for (const item of visible) {
    const label = faceLabels[item.index];
    const crowded = placed.some((other) => Math.hypot(other.x - item.x, other.y - item.y) < 28);
    const showLabel = item.facing > 0.22 && !crowded;
    label.hidden = !showLabel;
    if (!showLabel) continue;
    label.style.transform = `translate(${item.x}px, ${item.y}px) translate(-50%, -50%)`;
    label.style.color = label.classList.contains("is-result")
      ? "#1c1408"
      : item.lit > 0.42
        ? "#1a1f27"
        : "#f4f7fb";
    placed.push(item);
  }
}

function markResultFace(face) {
  for (const element of faceElements) {
    element.classList.toggle("is-result", Number(element.dataset.face) === face);
  }
  for (const label of faceLabels) {
    label.classList.toggle("is-result", Number(label.dataset.face) === face);
  }
  updateLabels();
}

function finishRoll(face) {
  rolling = false;
  settled = true;
  die.classList.remove("is-rolling");
  die.classList.add("is-settled");
  dieStage.classList.remove("is-locked");
  dieRig.style.transform = "rotateX(-16deg) rotateY(-24deg)";
  markResultFace(face);
  live.textContent = cuisine;
}

function rollDice() {
  if (rolling) return;

  const face = Math.floor(Math.random() * ROLL_CUISINES.length);
  cuisine = ROLL_CUISINES[face];
  rolling = true;
  settled = false;
  drag = null;
  window.cancelAnimationFrame(rollFrame);
  die.classList.remove("is-settled");
  die.classList.add("is-rolling");
  dieStage.classList.remove("is-dragging");
  dieStage.classList.add("is-locked");
  markResultFace(-1);
  live.textContent = "";

  const target = faceRotation(face);
  const animate = !reduceMotion.matches;
  const next = animate
    ? {
        x: spinForward(dieRotation.x, target.x, 2),
        y: spinForward(dieRotation.y, target.y, 2),
        z: 0,
      }
    : target;

  if (!animate) {
    setDieRotation(next);
    finishRoll(face);
    return;
  }

  const from = { ...dieRotation };
  const started = performance.now();
  const duration = 1200;
  const step = (now) => {
    const t = Math.min(1, (now - started) / duration);
    const eased = 1 - (1 - t) ** 3;
    setDieRotation({
      x: from.x + (next.x - from.x) * eased,
      y: from.y + (next.y - from.y) * eased,
      z: 0,
    });
    if (t < 1) {
      rollFrame = requestAnimationFrame(step);
      return;
    }
    finishRoll(face);
  };
  rollFrame = requestAnimationFrame(step);
}

function onPointerDown(event) {
  enableMotion();
  if (rolling || event.button) return;
  dieStage.setPointerCapture(event.pointerId);
  drag = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    moved: 0,
  };
  die.classList.remove("is-rolling", "is-settled");
  dieStage.classList.add("is-dragging");
  markResultFace(-1);
}

function onPointerMove(event) {
  if (!drag || event.pointerId !== drag.id || rolling) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  drag.x = event.clientX;
  drag.y = event.clientY;
  drag.moved += Math.hypot(dx, dy);
  setDieRotation({
    x: dieRotation.x - dy * 0.55,
    y: dieRotation.y + dx * 0.55,
    z: dieRotation.z,
  });
}

function onPointerUp(event) {
  if (!drag || event.pointerId !== drag.id) return;
  const moved = drag.moved;
  drag = null;
  dieStage.classList.remove("is-dragging");
  if (moved >= DRAG_THRESHOLD) {
    rollDice();
    return;
  }
  if (settled) {
    const face = ROLL_CUISINES.indexOf(cuisine);
    die.classList.add("is-settled");
    markResultFace(face);
    setDieRotation(faceRotation(face));
  }
}

function motionSample(event) {
  const source = event.accelerationIncludingGravity || event.acceleration;
  if (!source || source.x == null || source.y == null || source.z == null) return null;
  return { x: source.x, y: source.y, z: source.z };
}

function onDeviceMotion(event) {
  if (rolling) return;
  const sample = motionSample(event);
  if (!sample) return;
  if (lastMotion) {
    const delta = Math.hypot(sample.x - lastMotion.x, sample.y - lastMotion.y, sample.z - lastMotion.z);
    const now = Date.now();
    if (delta >= SHAKE_DELTA && now - lastShakeAt >= SHAKE_COOLDOWN_MS) {
      lastShakeAt = now;
      rollDice();
    }
  }
  lastMotion = sample;
}

function startMotionListener() {
  if (motionListening || motionBlocked) return;
  window.addEventListener("devicemotion", onDeviceMotion);
  motionListening = true;
}

async function enableMotion() {
  if (motionListening || motionBlocked) return;
  if (typeof DeviceMotionEvent === "undefined") {
    motionBlocked = true;
    return;
  }
  if (typeof DeviceMotionEvent.requestPermission === "function") {
    try {
      const state = await DeviceMotionEvent.requestPermission();
      if (state !== "granted") {
        motionBlocked = true;
        return;
      }
    } catch {
      motionBlocked = true;
      return;
    }
  }
  startMotionListener();
}

function prepareMotion() {
  if (typeof DeviceMotionEvent === "undefined") {
    motionBlocked = true;
    return;
  }
  if (typeof DeviceMotionEvent.requestPermission === "function") return;
  startMotionListener();
}

function layoutDie() {
  readDieMetrics();
  orientFaces();
  if (!settleRotations.length) computeSettleRotations();
  setDieRotation(settled ? faceRotation(ROLL_CUISINES.indexOf(cuisine)) : dieRotation);
}

layoutDie();
prepareMotion();
window.addEventListener("resize", layoutDie);
