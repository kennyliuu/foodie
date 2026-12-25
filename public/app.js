const CUISINES = ["台式", "日式", "西式", "韓式", "泰式", "粵式", "火鍋"];
const DRAG_THRESHOLD = 28;
const IDLE_NOTE = "七面各寫一種料理：台式、日式、西式、韓式、泰式、粵式、火鍋。按住骰子拖動，放開後開始轉動。";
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

let cuisine = "";
let lastLocation = null;
let rolling = false;
let settled = false;
let rollTimer = 0;
let dieRotation = { x: -32, y: -36 };
let drag = null;

const die = document.querySelector("#die");
const dieStage = document.querySelector("#die-stage");
const diceActions = document.querySelector("#dice-actions");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

document.querySelector("#reroll").addEventListener("click", () => rollDice());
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

function showDiceHome() {
  cuisine = "";
  lastLocation = null;
  rolling = false;
  settled = false;
  drag = null;
  window.clearTimeout(rollTimer);
  die.classList.remove("is-rolling", "is-settled");
  dieStage.classList.remove("is-dragging", "is-locked");
  markResultFace(-1);
  diceActions.classList.add("hidden");
  document.querySelector("#dice-eyebrow").textContent = "拖動骰子";
  document.querySelector("#dice-result").textContent = "放開就擲";
  document.querySelector("#dice-note").textContent = IDLE_NOTE;
  setDieRotation({ x: -32, y: -36 }, false);
  show("dice");
}

function faceRotation(face) {
  if (face < 5) return { x: -16, y: -face * 72 };
  if (face === 5) return { x: -78, y: 0 };
  return { x: 78, y: -36 };
}

function spinForward(current, target, turns) {
  const base = current + turns * 360;
  const delta = ((target - base) % 360 + 360) % 360;
  return base + delta;
}

function setDieRotation(rotation, animate) {
  dieRotation = rotation;
  die.classList.toggle("is-rolling", animate);
  die.style.transform = `rotateX(${rotation.x}deg) rotateY(${rotation.y}deg)`;
}

function markResultFace(face) {
  for (const element of die.querySelectorAll(".die-face")) {
    element.classList.toggle("is-result", Number(element.dataset.face) === face);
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
  if (rolling) return;

  const face = Math.floor(Math.random() * CUISINES.length);
  cuisine = CUISINES[face];
  rolling = true;
  settled = false;
  drag = null;
  window.clearTimeout(rollTimer);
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

  if (animate) {
    setDieRotation(
      {
        x: dieRotation.x + 28,
        y: dieRotation.y + 36,
      },
      false,
    );
    requestAnimationFrame(() => setDieRotation(next, true));
    rollTimer = window.setTimeout(() => finishRoll(face), 1750);
  } else {
    setDieRotation(next, false);
    finishRoll(face);
  }
}

function onPointerDown(event) {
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
  setDieRotation(
    {
      x: dieRotation.x - dy * 0.55,
      y: dieRotation.y + dx * 0.55,
    },
    false,
  );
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
    setDieRotation(faceRotation(face), false);
  }
}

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
