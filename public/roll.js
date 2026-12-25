import { ROLL_CUISINES, buildDodecahedron, localPentagon } from "/lib/roll-die.js";

const DRAG_THRESHOLD = 28;
const SHAKE_DELTA = 16;
const SHAKE_COOLDOWN_MS = 1400;
const IDLE_ROTATION = { x: -16, y: -24, z: 8 };
const RIG_ROTATION = { x: -22, y: -28, z: 0 };
const LIGHT = { x: -0.42, y: -0.74, z: 0.52 };
const PERSPECTIVE = 900;

let circumradius = 108;
let cuisine = "";
let rolling = false;
let settled = false;
let rollFrame = 0;
let sparkFrame = 0;
let dieRotation = { ...IDLE_ROTATION };
let drag = null;
let motionListening = false;
let motionBlocked = false;
let lastMotion = null;
let lastShakeAt = 0;
let settleRotations = [];
let geometry = buildDodecahedron(circumradius);
let sparks = [];
let sparkRunning = false;

const die = document.querySelector("#die");
const dieRig = document.querySelector("#die-rig");
const dieStage = document.querySelector("#die-stage");
const labelLayer = document.querySelector("#die-labels");
const live = document.querySelector("#live");
const canvas = document.querySelector("#sparks");
const context = canvas.getContext("2d");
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
  circumradius = window.innerHeight < 740 || window.innerWidth < 380 ? 92 : 108;
  geometry = buildDodecahedron(circumradius);
}

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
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
  const local = localPentagon(face.radius);
  const world = face.vertices;
  let yAxis = scale(norm(sub(world[0], face.center)), -1);
  let xAxis = norm(cross(yAxis, face.normal));
  const mapped = add(face.center, add(scale(xAxis, local[1].x), scale(yAxis, local[1].y)));
  if (Math.hypot(mapped.x - world[1].x, mapped.y - world[1].y, mapped.z - world[1].z) > 0.8) {
    xAxis = scale(xAxis, -1);
  }
  return {
    xAxis,
    yAxis,
    zAxis: face.normal,
    center: face.center,
    local,
  };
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
    for (let x = -180; x <= 180; x += 4) {
      for (let y = -180; y <= 180; y += 4) {
        const world = rotatePoint(rotatePoint(face.normal, { x, y, z: 0 }), RIG_ROTATION);
        if (world.z > best.z) best = { x, y, z: world.z };
      }
    }
    for (let x = best.x - 4; x <= best.x + 4; x += 0.5) {
      for (let y = best.y - 4; y <= best.y + 4; y += 0.5) {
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
    const lit = 0.62 + 0.38 * Math.max(0, diffuse);
    const spec = Math.max(0, diffuse) ** 2;
    face.style.setProperty("--lit", lit.toFixed(3));
    face.style.setProperty("--spec", spec.toFixed(3));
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
  const stage = dieStage.getBoundingClientRect();
  const originX = stage.width / 2;
  const originY = stage.height / 2;
  const visible = [];

  faceElements.forEach((face, index) => {
    const shape = geometry.faces[index];
    const normal = toWorld(shape.normal);
    const center = toWorld(shape.center);
    const scale = PERSPECTIVE / (PERSPECTIVE - center.z);
    const rect = face.getBoundingClientRect();
    const x = originX + center.x * scale;
    const y = originY + center.y * scale;
    const pageX = stage.left + x;
    const pageY = stage.top + y;
    visible.push({
      index,
      facing: normal.z,
      roomy: rect.width >= 42 && rect.height >= 28,
      onFace:
        pageX >= rect.left - 4 &&
        pageX <= rect.right + 4 &&
        pageY >= rect.top - 4 &&
        pageY <= rect.bottom + 4,
      x,
      y,
    });
  });

  visible.sort((a, b) => b.facing - a.facing);
  const placed = [];
  for (const item of visible) {
    const label = faceLabels[item.index];
    const crowded = placed.some((other) => Math.hypot(other.x - item.x, other.y - item.y) < 34);
    const showLabel = item.facing > 0.16 && item.roomy && item.onFace && !crowded;
    label.hidden = !showLabel;
    if (!showLabel) continue;
    label.style.left = `${item.x}px`;
    label.style.top = `${item.y}px`;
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
}

function dieScreenPoint() {
  const rect = dieStage.getBoundingClientRect();
  return { x: rect.width / 2, y: rect.height / 2 };
}

function resizeCanvas() {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * ratio);
  canvas.height = Math.floor(window.innerHeight * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function burstSparks(count, power) {
  if (reduceMotion.matches) return;
  const origin = dieScreenPoint();
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = power * (0.35 + Math.random());
    sparks.push({
      x: origin.x + (Math.random() - 0.5) * 36,
      y: origin.y + (Math.random() - 0.5) * 28,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - power * 0.35,
      life: 1,
      decay: 0.012 + Math.random() * 0.02,
      size: 1.1 + Math.random() * 2.2,
      spin: (Math.random() - 0.5) * 0.4,
      tone: Math.random() > 0.55 ? "gold" : "silver",
    });
  }
  startSparks();
}

function startSparks() {
  if (sparkRunning || reduceMotion.matches) return;
  sparkRunning = true;
  let last = performance.now();
  const step = (now) => {
    const dt = Math.min(32, now - last) / 16.67;
    last = now;
    context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    const floor = window.innerHeight * 0.78;
    sparks = sparks.filter((spark) => spark.life > 0);
    for (const spark of sparks) {
      spark.vy += 0.42 * dt;
      spark.vx *= 0.992;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      spark.life -= spark.decay * dt;
      if (spark.y > floor && spark.vy > 0) {
        spark.y = floor;
        spark.vy *= -0.38;
        spark.vx *= 0.72;
        spark.life -= 0.08;
      }
      const alpha = Math.max(0, spark.life);
      context.save();
      context.translate(spark.x, spark.y);
      context.rotate(spark.spin * (1 - spark.life) * 8);
      context.globalCompositeOperation = "lighter";
      context.fillStyle =
        spark.tone === "gold"
          ? `rgba(255, 214, 140, ${alpha})`
          : `rgba(236, 242, 248, ${alpha})`;
      context.shadowColor = spark.tone === "gold" ? "rgba(255, 196, 90, 0.9)" : "rgba(220, 230, 240, 0.9)";
      context.shadowBlur = 8;
      context.fillRect(-spark.size, -spark.size * 0.35, spark.size * 2.4, spark.size * 0.7);
      context.restore();
    }
    if (sparks.length) {
      sparkFrame = requestAnimationFrame(step);
      return;
    }
    sparkRunning = false;
    context.clearRect(0, 0, window.innerWidth, window.innerHeight);
  };
  sparkFrame = requestAnimationFrame(step);
}

function finishRoll(face) {
  rolling = false;
  settled = true;
  die.classList.remove("is-rolling");
  die.classList.add("is-settled");
  dieStage.classList.remove("is-locked");
  dieRig.style.transform = "rotateX(-22deg) rotateY(-28deg)";
  markResultFace(face);
  live.textContent = cuisine;
  burstSparks(18, 4.2);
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
  burstSparks(42, 7.5);

  const target = faceRotation(face);
  const animate = !reduceMotion.matches;
  const next = animate
    ? {
        x: spinForward(dieRotation.x, target.x, 2),
        y: spinForward(dieRotation.y, target.y, 3),
        z: spinForward(dieRotation.z, target.z, 2),
      }
    : target;

  if (!animate) {
    setDieRotation(next);
    finishRoll(face);
    return;
  }

  const from = { ...dieRotation };
  const started = performance.now();
  const duration = 1750;
  let lastSpark = 0;
  const step = (now) => {
    const t = Math.min(1, (now - started) / duration);
    const eased = 1 - (1 - t) ** 3;
    const hop = Math.sin(t * Math.PI * 3) * (1 - t) * 26;
    dieRig.style.transform = `rotateX(-22deg) rotateY(-28deg) translateY(${-hop}px)`;
    setDieRotation({
      x: from.x + (next.x - from.x) * eased,
      y: from.y + (next.y - from.y) * eased,
      z: from.z + (next.z - from.z) * eased,
    });
    if (now - lastSpark > 70 && t < 0.86) {
      lastSpark = now;
      burstSparks(4, 3.4 + (1 - t) * 3);
    }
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
      burstSparks(28, 8);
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
  computeSettleRotations();
  setDieRotation(settled ? faceRotation(ROLL_CUISINES.indexOf(cuisine)) : dieRotation);
}

resizeCanvas();
layoutDie();
prepareMotion();
window.addEventListener("resize", () => {
  resizeCanvas();
  layoutDie();
});
