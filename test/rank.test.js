import assert from "node:assert/strict";
import test from "node:test";
import { combinedScore, rankPlaces } from "../lib/rank.js";

const origin = { latitude: 25.033, longitude: 121.5654 };

function place(overrides) {
  return {
    id: "a",
    displayName: { text: "測試店" },
    rating: 4.6,
    userRatingCount: 200,
    location: { latitude: 25.033, longitude: 121.5654 },
    currentOpeningHours: { openNow: true },
    googleMapsUri: "https://maps.google.com/?cid=1",
    ...overrides,
  };
}

test("formula matches the spec examples", () => {
  assert.equal(combinedScore(5, 20), 4.5);
  assert.equal(combinedScore(4.6, 200), 4.55);
});

test("drops closed, unrated, and low-review shops, then sorts", () => {
  const ranked = rankPlaces(
    [
      place({ id: "low", displayName: { text: "少評論" }, rating: 5, userRatingCount: 19 }),
      place({ id: "closed", displayName: { text: "休息中" }, currentOpeningHours: { openNow: false } }),
      place({ id: "no-hours", displayName: { text: "沒營業時間" }, currentOpeningHours: undefined }),
      place({ id: "few", displayName: { text: "剛滿二十則" }, rating: 5, userRatingCount: 20 }),
      place({ id: "many", displayName: { text: "評論較多" }, rating: 4.6, userRatingCount: 200 }),
      place({
        id: "far",
        displayName: { text: "太遠" },
        location: { latitude: 25.08, longitude: 121.5654 },
      }),
      place({ id: "many", displayName: { text: "重複" } }),
    ],
    origin,
  );

  assert.deepEqual(
    ranked.map((item) => item.id),
    ["many", "few"],
  );
  assert.equal(ranked[0].score, 4.55);
  assert.equal(ranked[1].score, 4.5);
});
