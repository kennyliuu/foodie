const CUISINES = ["台式", "日式", "西式", "韓式", "泰式", "粵式", "火鍋", "越式"];
const DRAG_THRESHOLD = 28;
const SHAKE_DELTA = 16;
const SHAKE_COOLDOWN_MS = 1400;
const IDLE_NOTE =
  "八面各寫一種料理：台式、日式、西式、韓式、泰式、粵式、火鍋、越式。按住骰子拖動後放開，或搖動手機，就會擲骰。";
const SETTLED_NOTE = "停下來朝向你的那一面就是這次的結果。可以就吃這個，或重骰。";

const screens = [
  "dice",
  "locating",
  "results",
  "empty",
  "denied",
  "failed",
  "need-key",
  "search-failed",
];

const IDLE_ROTATION = { x: -18, y: -22 };
const RIG_ROTATION = { x: -18, y: -24 };
const LIGHT = { x: -0.42, y: -0.74, z: 0.52 };
const FACE_SIGNS = [
  [1, -1, 1],
  [1, -1, -1],
  [-1, -1, 1],
  [-1, -1, -1],
  [1, 1, 1],
  [1, 1, -1],
  [-1, 1, 1],
  [-1, 1, -1],
];
const PERSPECTIVE = 900;

let EDGE = 220;
let cuisine = "";
let lastLocation = null;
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

const die = document.querySelector("#die");
const dieStage = document.querySelector("#die-stage");
const diceActions = document.querySelector("#dice-actions");
const labelLayer = document.querySelector("#die-labels");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const faceElements = [...die.querySelectorAll(".die-face")];
const faceLabels = faceElements.map((face) => {
  const label = document.createElement("span");
  label.className = "die-label";
  label.dataset.face = face.dataset.face;
  label.textContent = face.textContent.trim();
  labelLayer.append(label);
  return label;
});

document.querySelector("#reroll").addEventListener("click", showDiceHome);
document.querySelector("#accept-dice").addEventListener("click", () => startSearch(cuisine));
document.querySelector("#again").addEventListener("click", showDiceHome);
document.querySelector("#empty-again").addEventListener("click", showDiceHome);
document.querySelector("#key-again").addEventListener("click", showDiceHome);
document.querySelector("#denied-back").addEventListener("click", showDiceHome);
document.querySelector("#failed-back").addEventListener("click", showDiceHome);
document.querySelector("#search-back").addEventListener("click", showDiceHome);
document.querySelector("#retry-denied").addEventListener("click", () => locateAndSearch());
document.querySelector("#retry-failed").addEventListener("click", () => locateAndSearch());
document.querySelector("#retry-search").addEventListener("click", () => {
  if (lastLocation) search(lastLocation);
  else locateAndSearch();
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

function show(id) {
  for (const screen of screens) {
    document.querySelector(`#${screen}`).classList.toggle("hidden", screen !== id);
  }
}

function diceScreenVisible() {
  return !document.querySelector("#dice").classList.contains("hidden");
}

function showDiceHome() {
  cuisine = "";
  lastLocation = null;
  rolling = false;
  settled = false;
  drag = null;
  window.cancelAnimationFrame(rollFrame);
  die.classList.remove("is-rolling", "is-settled");
  dieStage.classList.remove("is-dragging", "is-locked");
  markResultFace(-1);
  diceActions.classList.add("hidden");
  document.querySelector("#dice-eyebrow").textContent = "拖動骰子";
  document.querySelector("#dice-result").textContent = "放開就擲";
  document.querySelector("#dice-note").textContent = IDLE_NOTE;
  setDieRotation({ ...IDLE_ROTATION });
  show("dice");
}

function faceRotation(face) {
  return settleRotations[face] || IDLE_ROTATION;
}

function spinForward(current, target, turns) {
  const base = current + turns * 360;
  const delta = ((target - base) % 360 + 360) % 360;
  return base + delta;
}

function readDieMetrics() {
  const styles = getComputedStyle(die);
  EDGE = Number.parseFloat(styles.getPropertyValue("--edge")) || EDGE;
}

function circumradius() {
  return EDGE / Math.SQRT2;
}

function faceVertices(face) {
  const radius = circumradius();
  const [sx, sy, sz] = FACE_SIGNS[face];
  return [
    { x: sx * radius, y: 0, z: 0 },
    { x: 0, y: sy * radius, z: 0 },
    { x: 0, y: 0, z: sz * radius },
  ];
}

function facePoint(face) {
  const verts = faceVertices(face);
  return {
    x: (verts[0].x + verts[1].x + verts[2].x) / 3,
    y: (verts[0].y + verts[1].y + verts[2].y) / 3,
    z: (verts[0].z + verts[1].z + verts[2].z) / 3,
  };
}

function faceNormal(face) {
  const [sx, sy, sz] = FACE_SIGNS[face];
  const length = Math.sqrt(3);
  return { x: sx / length, y: sy / length, z: sz / length };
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
  const length = Math.hypot(a.x, a.y, a.z) || 1;
  return scale(a, 1 / length);
}

function faceBasis(face) {
  const height = (EDGE * Math.sqrt(3)) / 2;
  const local = [
    { x: 0, y: -((2 * height) / 3), z: 0 },
    { x: -EDGE / 2, y: height / 3, z: 0 },
    { x: EDGE / 2, y: height / 3, z: 0 },
  ];
  const targets = faceVertices(face);
  const center = facePoint(face);
  const normal = faceNormal(face);
  const perms = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  let best = null;
  for (const perm of perms) {
    const mapped = perm.map((index) => targets[index]);
    const winding = norm(cross(sub(mapped[1], mapped[0]), sub(mapped[2], mapped[0])));
    if (dot(winding, center) < 0) continue;
    const xAxis = norm(sub(mapped[2], mapped[1]));
    let yAxis = norm(cross(normal, xAxis));
    const baseMid = scale(add(mapped[1], mapped[2]), 0.5);
    if (dot(sub(baseMid, center), yAxis) < 0) yAxis = scale(yAxis, -1);
    const xOrtho = norm(cross(yAxis, normal));
    const predicted = add(center, add(scale(xOrtho, local[0].x), scale(yAxis, local[0].y)));
    const err = Math.hypot(predicted.x - mapped[0].x, predicted.y - mapped[0].y, predicted.z - mapped[0].z);
    if (!best || err < best.err) {
      best = { err, xAxis: xOrtho, yAxis, zAxis: normal, center };
    }
  }
  return best;
}

function orientFaces() {
  faceElements.forEach((face) => {
    const basis = faceBasis(Number(face.dataset.face));
    const { xAxis, yAxis, zAxis, center } = basis;
    face.style.transform = `matrix3d(${xAxis.x}, ${xAxis.y}, ${xAxis.z}, 0, ${yAxis.x}, ${yAxis.y}, ${yAxis.z}, 0, ${zAxis.x}, ${zAxis.y}, ${zAxis.z}, 0, ${center.x}, ${center.y}, ${center.z}, 1)`;
  });
}

function computeSettleRotations() {
  settleRotations = FACE_SIGNS.map((_, face) => {
    const normal = faceNormal(face);
    let best = { x: 0, y: 0, z: -Infinity };
    for (let x = -180; x <= 180; x += 3) {
      for (let y = -180; y <= 180; y += 3) {
        const world = rotatePoint(rotatePoint(normal, { x, y }), RIG_ROTATION);
        if (world.z > best.z) best = { x, y, z: world.z };
      }
    }
    for (let x = best.x - 3; x <= best.x + 3; x += 0.5) {
      for (let y = best.y - 3; y <= best.y + 3; y += 0.5) {
        const world = rotatePoint(rotatePoint(normal, { x, y }), RIG_ROTATION);
        if (world.z > best.z) best = { x, y, z: world.z };
      }
    }
    return { x: best.x, y: best.y };
  });
}

function setDieRotation(rotation) {
  dieRotation = rotation;
  die.style.transform = `rotateX(${rotation.x}deg) rotateY(${rotation.y}deg)`;
  updateLighting();
  updateLabels();
}

function updateLighting() {
  faceElements.forEach((face) => {
    const normal = toWorld(faceNormal(Number(face.dataset.face)));
    const diffuse = normal.x * LIGHT.x + normal.y * LIGHT.y + normal.z * LIGHT.z;
    const lit = 0.62 + 0.38 * Math.max(0, diffuse);
    const spec = Math.max(0, diffuse) ** 2;
    face.style.setProperty("--lit", lit.toFixed(3));
    face.style.setProperty("--spec", spec.toFixed(3));
  });
}

function rotatePoint(point, rotation) {
  const yRad = (rotation.y * Math.PI) / 180;
  const xRad = (rotation.x * Math.PI) / 180;
  const cosY = Math.cos(yRad);
  const sinY = Math.sin(yRad);
  const cosX = Math.cos(xRad);
  const sinX = Math.sin(xRad);
  const x = point.x * cosY + point.z * sinY;
  const z = -point.x * sinY + point.z * cosY;
  return {
    x,
    y: point.y * cosX - z * sinX,
    z: point.y * sinX + z * cosX,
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
    const id = Number(face.dataset.face);
    const normal = toWorld(faceNormal(id));
    const center = toWorld(facePoint(id));
    const scale = PERSPECTIVE / (PERSPECTIVE - center.z);
    const rect = face.getBoundingClientRect();
    const x = originX + center.x * scale;
    const y = originY + center.y * scale;
    const pageX = stage.left + x;
    const pageY = stage.top + y;
    visible.push({
      index,
      facing: normal.z,
      roomy: rect.width >= 48 && rect.height >= 28,
      onFace:
        pageX >= rect.left - 2 &&
        pageX <= rect.right + 2 &&
        pageY >= rect.top - 2 &&
        pageY <= rect.bottom + 2,
      x,
      y,
    });
  });

  visible.sort((a, b) => b.facing - a.facing);
  const placed = [];
  for (const item of visible) {
    const label = faceLabels[item.index];
    const crowded = placed.some((other) => Math.hypot(other.x - item.x, other.y - item.y) < 36);
    const showLabel = item.facing > 0.18 && item.roomy && item.onFace && !crowded;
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

function finishRoll(face) {
  rolling = false;
  settled = true;
  die.classList.remove("is-rolling");
  die.classList.add("is-settled");
  dieStage.classList.remove("is-locked");
  markResultFace(face);
  document.querySelector("#dice-eyebrow").textContent = "擲骰結果";
  document.querySelector("#dice-result").textContent = cuisine;
  document.querySelector("#dice-note").textContent = SETTLED_NOTE;
  diceActions.classList.remove("hidden");
}

function rollDice() {
  if (rolling || !diceScreenVisible()) return;

  const face = Math.floor(Math.random() * CUISINES.length);
  cuisine = CUISINES[face];
  rolling = true;
  settled = false;
  drag = null;
  window.cancelAnimationFrame(rollFrame);
  show("dice");
  die.classList.remove("is-settled");
  dieStage.classList.remove("is-dragging");
  dieStage.classList.add("is-locked");
  markResultFace(-1);
  diceActions.classList.add("hidden");
  document.querySelector("#dice-eyebrow").textContent = "擲骰中";
  document.querySelector("#dice-result").textContent = "骰子轉動中";
  document.querySelector("#dice-note").textContent = "骰子正在轉動，停下後會顯示這次的料理。";

  const target = faceRotation(face);
  const animate = !reduceMotion.matches;
  const next = animate
    ? {
        x: spinForward(dieRotation.x, target.x, 2),
        y: spinForward(dieRotation.y, target.y, 3),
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
  const step = (now) => {
    const t = Math.min(1, (now - started) / duration);
    const eased = 1 - (1 - t) ** 3;
    setDieRotation({
      x: from.x + (next.x - from.x) * eased,
      y: from.y + (next.y - from.y) * eased,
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
  if (settled) {
    diceActions.classList.add("hidden");
    document.querySelector("#dice-eyebrow").textContent = "拖動骰子";
    document.querySelector("#dice-result").textContent = "放開就擲";
    document.querySelector("#dice-note").textContent = IDLE_NOTE;
  }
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
    const face = CUISINES.indexOf(cuisine);
    die.classList.add("is-settled");
    markResultFace(face);
    diceActions.classList.remove("hidden");
    document.querySelector("#dice-eyebrow").textContent = "擲骰結果";
    document.querySelector("#dice-result").textContent = cuisine;
    document.querySelector("#dice-note").textContent = SETTLED_NOTE;
    setDieRotation(faceRotation(face));
  }
}

function motionSample(event) {
  const source = event.accelerationIncludingGravity || event.acceleration;
  if (!source || source.x == null || source.y == null || source.z == null) return null;
  return { x: source.x, y: source.y, z: source.z };
}

function onDeviceMotion(event) {
  if (rolling || !diceScreenVisible()) return;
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

readDieMetrics();
orientFaces();
computeSettleRotations();
setDieRotation({ ...IDLE_ROTATION });
prepareMotion();
window.addEventListener("resize", () => {
  readDieMetrics();
  orientFaces();
  updateLabels();
});

function startSearch(name) {
  cuisine = name;
  locateAndSearch();
}

function locateAndSearch() {
  lastLocation = null;
  document.querySelector("#locating-cuisine").textContent = cuisine;
  show("locating");

  if (!navigator.geolocation) {
    show("failed");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (position) => {
      const location = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      lastLocation = location;
      search(location);
    },
    (error) => {
      show(error.code === error.PERMISSION_DENIED ? "denied" : "failed");
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
}

async function search(location) {
  document.querySelector("#locating-cuisine").textContent = cuisine;
  show("locating");
  try {
    const response = await fetch("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cuisine,
        latitude: location.latitude,
        longitude: location.longitude,
      }),
    });
    const data = await response.json();
    if (response.status === 503 && data.error === "missing_key") {
      show("need-key");
      return;
    }
    if (!response.ok) {
      document.querySelector("#search-failed-note").textContent =
        data.message || "請再試一次。";
      show("search-failed");
      return;
    }
    renderResults(data.restaurants || []);
  } catch {
    document.querySelector("#search-failed-note").textContent = "請再試一次。";
    show("search-failed");
  }
}

function renderResults(restaurants) {
  if (restaurants.length === 0) {
    document.querySelector("#empty-cuisine").textContent = cuisine;
    show("empty");
    return;
  }

  document.querySelector("#results-meta").textContent = `${cuisine} · 2 公里內 · 現在營業中`;
  document.querySelector("#results-title").textContent = `找到 ${restaurants.length} 家`;
  const list = document.querySelector("#restaurant-list");
  list.replaceChildren();
  for (const restaurant of restaurants) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = restaurant.mapsUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const name = document.createElement("strong");
    name.textContent = restaurant.name;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = `Google ${restaurant.rating.toFixed(1)} 星 · ${restaurant.reviewCount} 則評論 · ${formatDistance(restaurant.distanceMeters)} · 綜合分數 ${restaurant.score.toFixed(2)}`;
    link.append(name, meta);
    item.append(link);
    list.append(item);
  }
  show("results");
}

function formatDistance(meters) {
  if (meters < 1000) return `約 ${meters} 公尺`;
  return `約 ${(meters / 1000).toFixed(1)} 公里`;
}
