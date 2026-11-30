// __TN_FIXTURE__ ข้อมูลปลอมของเทสต์เท่านั้น ห้าม import จากโค้ดจริง
import { vi } from "vitest";
import type { Trip } from "@/api/app";
import type { LonLat } from "../routes/types";
/** เส้นตรงไปทางทิศตะวันออก ~1.08 กม. แล้วเลี้ยวขึ้นเหนือ ~1.1 กม. (ในพื้นที่บริการ) */
export const LINE: LonLat[] = [
  [100.5, 13.75],
  [100.51, 13.75],
  [100.51, 13.76],
];
export const STEPS = [
  { maneuver: "depart", instructionTh: "__TN_FIXTURE__ ออกเดินทางไปตามถนน ก", roadName: "ก", distanceM: 1080, location: [100.5, 13.75] },
  { maneuver: "left", instructionTh: "__TN_FIXTURE__ เลี้ยวซ้ายเข้าถนน ข", roadName: "ข", distanceM: 1110, location: [100.51, 13.75] },
  { maneuver: "arrive", instructionTh: "__TN_FIXTURE__ ถึงปลายทาง", roadName: null, distanceM: 0, location: [100.51, 13.76] },
];
export function navTrip(extra: Partial<Trip> = {}): Trip {
  return {
    id: "t-nav", source: "user", status: "active", distributed: true, policyId: null,
    route: { id: "r1", geometry: { type: "LineString", coordinates: LINE }, distanceM: 2190, freeFlowS: 600, roadNames: ["ก", "ข"], overlapPct: 0, steps: STEPS },
    reasonTh: "", labels: ["SIMULATED"], createdAt: "2026-11-30T05:00:00Z", expiresAt: "2026-11-30T06:00:00Z", suggestion: null,
    ...extra,
  };
}
type Ok = PositionCallback;
type Err = PositionErrorCallback;
/** geolocation ปลอม: เทสต์สั่งส่งตำแหน่งหรือ error เอง */
export function fakeGeo() {
  let ok: Ok | null = null;
  let err: Err | null = null;
  const geo = {
    watchPosition: vi.fn((s: Ok, e?: Err | null) => {
      ok = s;
      err = e ?? null;
      return 7;
    }),
    clearWatch: vi.fn(() => {
      ok = null;
      err = null;
    }),
  };
  return {
    geo,
    send: (lonlat: LonLat, accuracy = 10) =>
      ok?.({ coords: { longitude: lonlat[0], latitude: lonlat[1], accuracy }, timestamp: 0 } as unknown as GeolocationPosition),
    fail: (code: number) => err?.({ code, message: "__TN_FIXTURE__" } as GeolocationPositionError),
    active: () => ok !== null,
  };
}
type Handler = (e: unknown) => void;
/** แผนที่ปลอมสำหรับ useNavigation */
export function fakeNavMap(heightPx = 600) {
  const handlers = new Map<string, Set<Handler>>();
  const container = document.createElement("div");
  Object.defineProperty(container, "clientHeight", { value: heightPx });
  container.getBoundingClientRect = () => ({ top: 0, bottom: heightPx, height: heightPx, left: 0, right: 390, width: 390, x: 0, y: 0, toJSON: () => ({}) });
  return {
    on: vi.fn((n: string, f: Handler) => {
      if (!handlers.has(n)) handlers.set(n, new Set());
      handlers.get(n)?.add(f);
    }),
    off: vi.fn((n: string, f: Handler) => handlers.get(n)?.delete(f)),
    emit: (n: string, e: unknown = {}) => handlers.get(n)?.forEach((f) => f(e)),
    easeTo: vi.fn(),
    getZoom: () => 14,
    getContainer: () => container,
    count: () => [...handlers.values()].reduce((a, s) => a + s.size, 0),
  };
}
