import { PREFECTURE_MAP } from "./prefectures.js";

export async function fetchWind(lat, lon) {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat}&longitude=${lon}` +
    `&current=wind_speed_10m,wind_direction_10m`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo: HTTP ${res.status}`);

  const data = await res.json();
  const current = data.current;
  return {
    speed: current.wind_speed_10m / 3.6, // km/h → m/s
    direction: current.wind_direction_10m, // degrees, true north
    // Service Worker がキャッシュから返した場合は、元の取得時刻が入る
    fetchedAt: Number(res.headers.get("x-dwm-fetched-at")) || Date.now(),
  };
}

export async function fetchLocationName(lat, lon) {
  const url =
    `https://nominatim.openstreetmap.org/reverse` +
    `?lat=${lat}&lon=${lon}&format=json&zoom=10&accept-language=en`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nominatim: HTTP ${res.status}`);

  const data = await res.json();
  const addr = data.address || {};
  const city =
    addr.city ||
    addr.town ||
    addr.village ||
    addr.county ||
    addr.suburb ||
    "Unknown";

  const prefCode = addr["ISO3166-2-lvl4"] || "";
  const prefecture = PREFECTURE_MAP[prefCode] || "";

  return prefecture ? `${city}, ${prefecture}` : city;
}

const R_EARTH_M = 6371000;

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH_M * Math.asin(Math.sqrt(a));
}
