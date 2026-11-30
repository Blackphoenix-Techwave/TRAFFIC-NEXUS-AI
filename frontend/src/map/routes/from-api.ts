import type { Candidate, Policy, Route, Trip } from "@/api/app";
import type { PolicyCandidate } from "./types";
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
/** เส้นที่วาดได้: มีอย่างน้อย 2 จุดและทุกพิกัดเป็นตัวเลขจริง ไม่ปล่อยข้อมูลเสียเข้า MapLibre */
function drawable(c: { geometry?: { coordinates?: unknown } }): boolean {
  const pts = c.geometry?.coordinates;
  return (
    Array.isArray(pts) &&
    pts.length >= 2 &&
    pts.every((p) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]))
  );
}
function fromCandidate(c: Candidate): PolicyCandidate {
  const trips = c.activeTrips;
  return {
    ...c,
    evidenceIds: c.evidenceIds ?? [],
    // สัญญารุ่นใหม่แยกผู้ใช้กับจำลอง การ์ดนับรวม
    activeTrips: typeof trips === "number" ? trips : (trips?.user ?? 0) + (trips?.simulated ?? 0),
  };
}
function fromRoute(r: Route): PolicyCandidate {
  return { ...r, evidenceIds: [], activeTrips: 0 };
}
export interface TripRoutes {
  candidates: PolicyCandidate[];
  /** เส้นที่ระบบจัดให้ผู้ใช้ = `trip.route.id` */
  assignedId: string;
  /** false = AI ใช้ไม่ได้ ได้เส้นเร็วสุด ห้ามแสดงสัดส่วน */
  distributed: boolean;
}
/**
 * แปลง `{trip, policy}` จาก `GET /api/trips/{id}` เป็นข้อมูลสำหรับ `RouteLayers` และ `RouteOptionsPanel`
 * มี policy ใช้ผู้สมัครทั้งหมดของ policy ไม่มี (เช่น AI ใช้ไม่ได้) ใช้เส้นเดียวของทริป
 * ถ้าเส้นที่ระบบจัดไม่อยู่ในรายการของ policy ให้เติมเส้นของทริปเข้าไป เพื่อให้เส้นที่ผู้ใช้ได้เห็นเสมอ
 * ไม่แต่งสัดส่วนหรือเวลาให้เส้นใดทั้งสิ้น
 */
export function tripRoutes(trip: Trip, policy: Policy | null): TripRoutes {
  const fromPolicy = (policy?.candidates ?? []).filter(drawable).map(fromCandidate);
  const own = fromPolicy.some((c) => c.id === trip.route.id)
    ? []
    : drawable(trip.route)
      ? [fromRoute(trip.route)]
      : [];
  return {
    candidates: [...own, ...fromPolicy],
    assignedId: trip.route.id,
    distributed: trip.distributed,
  };
}
