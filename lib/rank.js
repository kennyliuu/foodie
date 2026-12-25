const MIN_REVIEWS = 20;
const PRIOR = 4;
const RADIUS_METERS = 2000;

export function combinedScore(rating, reviewCount) {
  const score =
    (reviewCount / (reviewCount + MIN_REVIEWS)) * rating +
    (MIN_REVIEWS / (reviewCount + MIN_REVIEWS)) * PRIOR;
  return Math.round(score * 100) / 100;
}

export function distanceMeters(from, to) {
  const toRad = (degrees) => (degrees * Math.PI) / 180;
  const earth = 6371000;
  const dLat = toRad(to.latitude - from.latitude);
  const dLng = toRad(to.longitude - from.longitude);
  const lat1 = toRad(from.latitude);
  const lat2 = toRad(to.latitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function isOpenNow(place) {
  return place?.currentOpeningHours?.openNow === true;
}

export function rankPlaces(places, origin) {
  const unique = new Map();
  for (const place of places) {
    if (!place?.id || unique.has(place.id)) continue;
    unique.set(place.id, place);
  }

  const ranked = [];
  for (const place of unique.values()) {
    const rating = place.rating;
    const reviewCount = place.userRatingCount;
    const location = place.location;
    if (typeof rating !== "number" || typeof reviewCount !== "number") continue;
    if (reviewCount < MIN_REVIEWS) continue;
    if (!isOpenNow(place)) continue;
    if (
      !location ||
      typeof location.latitude !== "number" ||
      typeof location.longitude !== "number"
    ) {
      continue;
    }
    const meters = distanceMeters(origin, location);
    if (meters > RADIUS_METERS) continue;
    ranked.push({
      id: place.id,
      name: place.displayName?.text || "未命名餐廳",
      rating,
      reviewCount,
      distanceMeters: Math.round(meters),
      score: combinedScore(rating, reviewCount),
      mapsUrl: mapsUrl(place),
    });
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.reviewCount !== a.reviewCount) return b.reviewCount - a.reviewCount;
    return a.distanceMeters - b.distanceMeters;
  });
  return ranked;
}

function mapsUrl(place) {
  if (typeof place.googleMapsUri === "string" && place.googleMapsUri.startsWith("https://")) {
    return place.googleMapsUri;
  }
  const query = encodeURIComponent(place.displayName?.text || place.id);
  return `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${encodeURIComponent(place.id)}`;
}
