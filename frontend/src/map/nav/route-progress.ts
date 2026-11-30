// ความคืบหน้าบนเส้นทาง คำสั่งเลี้ยวถัดไป และการหลุดเส้น (FE5) แบบ pure
import type { LonLat } from "../routes/types";
import { cumulative, nearestOnLine, roadBearingAhead } from "./geo";
/** ห่างเส้นเกินระยะนี้นับว่าอยู่นอกเส้น (เมตร) */
export const OFF_ROUTE_M = 50;
/** นอกเส้นติดกันกี่จุดจึงนับว่าหลุดเส้น */
export const OFF_ROUTE_POINTS = 3;
/** ขอทริปใหม่ห่างกันอย่างน้อยเท่านี้ (ms) */
export const REROUTE_MIN_INTERVAL_MS = 60_000;
/** ความคลาดเคลื่อนของ GPS เกินนี้ถือว่าไม่แม่นยำ ไม่ใช้ตัดสินว่าหลุดเส้น (เมตร) */
export const ACCURACY_LIMIT_M = 50;
/** step จาก BE4 (backend/tn/city/routing.py: build_steps) */
export interface NavStep {
  maneuver: string;
  instructionTh: string;
  location: LonLat;
}
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
/** ตรวจรูปแบบ `route.steps` (ใน app.ts เป็น unknown[]) ทิ้งรายการที่ผิดรูป */
export function parseSteps(raw: unknown): NavStep[] {
  if (!Array.isArray(raw)) return [];
  const out: NavStep[] = [];
  for (const s of raw) {
    if (!isObj(s)) continue;
    const loc = s.location;
    if (typeof s.instructionTh !== "string" || s.instructionTh.trim() === "") continue;
    if (!Array.isArray(loc) || loc.length !== 2 || !finite(loc[0]) || !finite(loc[1])) continue;
    out.push({
      maneuver: typeof s.maneuver === "string" ? s.maneuver : "",
      instructionTh: s.instructionTh.trim(),
      location: [loc[0], loc[1]],
    });
  }
  return out;
}
export interface PreparedRoute {
  coords: LonLat[];
  cum: number[];
  totalM: number;
  /** เวลาเดินทางทั้งเส้นจากแบบจำลอง (วินาที) */
  totalS: number;
  /** step พร้อมระยะตามเส้นของจุดเริ่ม step (ไม่รวม depart) */
  steps: (NavStep & { alongM: number })[];
}
export function prepareRoute(coords: LonLat[], totalS: number, rawSteps: unknown): PreparedRoute | null {
  if (coords.length < 2) return null;
  const cum = cumulative(coords);
  const totalM = cum[cum.length - 1];
  if (!(totalM > 0)) return null;
  const steps = parseSteps(rawSteps)
    .filter((s) => s.maneuver !== "depart")
    .map((s) => ({ ...s, alongM: nearestOnLine(coords, s.location, cum)?.alongM ?? 0 }))
    .sort((a, b) => a.alongM - b.alongM);
  return { coords, cum, totalM, totalS: finite(totalS) && totalS > 0 ? totalS : 0, steps };
}
export interface Progress {
  distanceFromRouteM: number;
  alongM: number;
  onRoute: boolean;
  /** ทิศถนนข้างหน้า เมื่ออยู่บนเส้น */
  roadBearing: number | null;
}
export function progressOn(route: PreparedRoute, pos: LonLat): Progress | null {
  const n = nearestOnLine(route.coords, pos, route.cum);
  if (!n) return null;
  const onRoute = n.distanceM <= OFF_ROUTE_M;
  return {
    distanceFromRouteM: n.distanceM,
    alongM: n.alongM,
    onRoute,
    roadBearing: onRoute ? roadBearingAhead(route.coords, n.alongM, undefined, route.cum) : null,
  };
}
/** ข้อมูลของ NavHud (ชื่อฟิลด์ตามสัญญาเดิมของคลัง) */
export interface HudData {
  next_turn: string;
  distance_m: number;
  eta_min: number;
}
/** step ที่ผ่านไปแล้วถ้าเลยมาไม่เกินนี้ยังไม่ข้าม (เมตร) */
const PASSED_M = 5;
/**
 * คำสั่งถัดไปและระยะถึงจุดนั้น ไม่มี step ใช้ข้อความ fallback และระยะถึงปลายทาง
 * เวลาถึง = สัดส่วนระยะที่เหลือ × เวลาของแบบจำลองทั้งเส้น ไม่มีเวลาแบบจำลองคืน null
 */
export function hudFor(route: PreparedRoute, alongM: number, fallbackText: string): HudData | null {
  if (route.totalS <= 0) return null;
  const remainingM = Math.max(0, route.totalM - alongM);
  const next = route.steps.find((s) => s.alongM > alongM + PASSED_M);
  return {
    next_turn: next?.instructionTh ?? fallbackText,
    distance_m: Math.max(0, (next?.alongM ?? route.totalM) - alongM),
    eta_min: (remainingM / route.totalM) * route.totalS / 60,
  };
}
export interface OffRouteState {
  count: number;
  lastRerouteAt: number | null;
}
export const INITIAL_OFF_ROUTE: OffRouteState = { count: 0, lastRerouteAt: null };
/**
 * นับจุดนอกเส้นติดกัน จุดที่ไม่แม่นยำไม่นับ (ไม่รีเซ็ตด้วย) ครบ 3 จุดและพ้นช่วงจำกัดความถี่ = ขอทริปใหม่
 * ขอแล้วรีเซ็ตตัวนับและบันทึกเวลา
 */
export function stepOffRoute(
  state: OffRouteState,
  onRoute: boolean,
  accurate: boolean,
  now: number,
): { state: OffRouteState; reroute: boolean } {
  if (!accurate) return { state, reroute: false };
  if (onRoute) return { state: { ...state, count: 0 }, reroute: false };
  const count = state.count + 1;
  const allowed = state.lastRerouteAt === null || now - state.lastRerouteAt >= REROUTE_MIN_INTERVAL_MS;
  if (count >= OFF_ROUTE_POINTS && allowed) return { state: { count: 0, lastRerouteAt: now }, reroute: true };
  return { state: { ...state, count }, reroute: false };
}
