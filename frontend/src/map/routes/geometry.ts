import type { LonLat, PolicyCandidate } from "./types";
/** จุดกลางของเส้นตามจำนวนจุด ใช้วางป้ายบนเส้น */
export function labelPoint(coordinates: LonLat[]): LonLat | null {
  return coordinates[Math.floor(coordinates.length / 2)] ?? null;
}
/** กรอบ [[west, south], [east, north]] ของทุกเส้น หรือ null ถ้าไม่มีจุดเลย */
export function boundsOf(candidates: PolicyCandidate[]): [LonLat, LonLat] | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const c of candidates) {
    for (const [lon, lat] of c.geometry.coordinates) {
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      w = Math.min(w, lon);
      e = Math.max(e, lon);
      s = Math.min(s, lat);
      n = Math.max(n, lat);
    }
  }
  return Number.isFinite(w) ? [[w, s], [e, n]] : null;
}
/** ปรับมุมมองให้เห็นทุกเส้น */
export function fitToCandidates(
  map: { fitBounds: (b: [LonLat, LonLat], o: { padding: number; duration: number }) => void } | null,
  candidates: PolicyCandidate[],
  padding = 48,
): void {
  const box = boundsOf(candidates);
  if (map && box) map.fitBounds(box, { padding, duration: 0 });
}
