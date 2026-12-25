const CUISINES = ["台式", "日式", "西式", "韓式", "泰式", "粵式", "火鍋"];

const screens = [
  "choose",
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

const cuisineList = document.querySelector("#cuisine-list");
for (const name of CUISINES) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = name;
  button.addEventListener("click", () => startSearch(name));
  cuisineList.append(button);
}

document.querySelector("#roll").addEventListener("click", () => rollDice());
document.querySelector("#reroll").addEventListener("click", () => rollDice());
document.querySelector("#accept-dice").addEventListener("click", () => startSearch(cuisine));
document.querySelector("#back-from-dice").addEventListener("click", showChoose);
document.querySelector("#again").addEventListener("click", showChoose);
document.querySelector("#empty-again").addEventListener("click", showChoose);
document.querySelector("#key-again").addEventListener("click", showChoose);
document.querySelector("#denied-back").addEventListener("click", showChoose);
document.querySelector("#failed-back").addEventListener("click", showChoose);
document.querySelector("#search-back").addEventListener("click", showChoose);
document.querySelector("#retry-denied").addEventListener("click", () => locateAndSearch());
document.querySelector("#retry-failed").addEventListener("click", () => locateAndSearch());
document.querySelector("#retry-search").addEventListener("click", () => {
  if (lastLocation) search(lastLocation);
  else locateAndSearch();
});

function show(id) {
  for (const screen of screens) {
    document.querySelector(`#${screen}`).classList.toggle("hidden", screen !== id);
  }
}

function showChoose() {
  cuisine = "";
  lastLocation = null;
  show("choose");
}

function rollDice() {
  const next = CUISINES[Math.floor(Math.random() * CUISINES.length)];
  cuisine = next;
  document.querySelector("#dice-result").textContent = next;
  show("dice");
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
