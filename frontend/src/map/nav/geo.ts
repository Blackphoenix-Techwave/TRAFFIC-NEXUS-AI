// เรขาคณิตบนพื้นโลกแบบ pure สำหรับการนำทาง ทุกพิกัดเป็น [lon, lat] ไม่เก็บและไม่ log
import type { LonLat } from "../routes/types";
const R = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
/** มุมให้อยู่ใน [0, 360) */
export const normalizeDeg = (d: number) => ((d % 360) + 360) % 360;
/** ระยะ (เมตร) ระหว่างสองจุด แบบ haversine */
export function distanceM([lon1, lat1]: LonLat, [lon2, lat2]: LonLat): number {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** ทิศจาก a ไป b (องศา ทิศเหนือ = 0 ตามเข็มนาฬิกา) */
export function bearingDeg([lon1, lat1]: LonLat, [lon2, lat2]: LonLat): number {
  const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2));
  const x =
    Math.cos(rad(lat1)) * Math.sin(rad(lat2)) -
    Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
  return normalizeDeg(deg(Math.atan2(y, x)));
}
/** ระยะสะสมของแต่ละจุดบนเส้น (เมตร) ตัวแรกเป็น 0 */
export function cumulative(coords: LonLat[]): number[] {
  const out = [0];
  for (let i = 1; i < coords.length; i++) out.push(out[i - 1] + distanceM(coords[i - 1], coords[i]));
  return out;
}
export interface Nearest {
  /** ระยะจากจุดถึงเส้น (เมตร) */
  distanceM: number;
  /** ระยะตามเส้นจากต้นทางถึงจุดที่ใกล้สุด (เมตร) */
  alongM: number;
  point: LonLat;
}
/**
 * จุดบนเส้นที่ใกล้ p ที่สุด ใช้ระนาบโดยประมาณรอบ p (แม่นพอในระยะหลักกิโลเมตร)
 * เส้นที่มีจุดน้อยกว่า 2 จุดคืน null
 */
export function nearestOnLine(coords: LonLat[], p: LonLat, cum = cumulative(coords)): Nearest | null {
  if (coords.length < 2) return null;
  const kx = rad(1) * R * Math.cos(rad(p[1]));
  const ky = rad(1) * R;
  const toXY = ([lon, lat]: LonLat) => [(lon - p[0]) * kx, (lat - p[1]) * ky] as const;
  let best: Nearest | null = null;
  for (let i = 0; i < coords.length - 1; i++) {
    const [ax, ay] = toXY(coords[i]);
    const [bx, by] = toXY(coords[i + 1]);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const px = ax + t * dx;
    const py = ay + t * dy;
    const d = Math.hypot(px, py);
    if (!best || d < best.distanceM) {
      const a = coords[i];
      const b = coords[i + 1];
      best = {
        distanceM: d,
        alongM: cum[i] + t * (cum[i + 1] - cum[i]),
        point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])],
      };
    }
  }
  return best;
}
/** จุดบนเส้นที่ระยะ alongM จากต้นทาง (ตัดให้อยู่ในช่วงความยาวของเส้น) */
export function pointAlong(coords: LonLat[], alongM: number, cum = cumulative(coords)): LonLat {
  if (coords.length === 0) throw new Error("empty line");
  const total = cum[cum.length - 1];
  const s = Math.max(0, Math.min(total, alongM));
  for (let i = 0; i < coords.length - 1; i++) {
    if (s <= cum[i + 1]) {
      const seg = cum[i + 1] - cum[i];
      const t = seg === 0 ? 0 : (s - cum[i]) / seg;
      const a = coords[i];
      const b = coords[i + 1];
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    }
  }
  return coords[coords.length - 1];
}
/** ระยะมองไปข้างหน้าบนถนนเพื่อหาทิศ (เมตร) */
export const LOOK_AHEAD_M = 25;
/**
 * ทิศของถนนข้างหน้า: จากจุดบนเส้นไปยังจุดที่อยู่ถัดไป aheadM ตามเส้น
 * ใกล้ปลายทางจนมองไปข้างหน้าไม่ได้ ใช้ทิศจากจุดก่อนหน้าแทน GPS สั่นจึงไม่ทำให้ทิศสะบัด
 */
export function roadBearingAhead(
  coords: LonLat[],
  alongM: number,
  aheadM = LOOK_AHEAD_M,
  cum = cumulative(coords),
): number | null {
  if (coords.length < 2) return null;
  const total = cum[cum.length - 1];
  if (total === 0) return null;
  const from = Math.min(alongM, Math.max(0, total - aheadM));
  const a = pointAlong(coords, from, cum);
  const b = pointAlong(coords, Math.min(total, from + aheadM), cum);
  return distanceM(a, b) < 0.5 ? null : bearingDeg(a, b);
}
