import { ApiError, api } from "@/api/app";
import { SCREEN_STRINGS } from "./strings";
import type { LonLat, Place, TripRequestResult } from "./trip-types";

// ใช้ client ของ HD2 (src/api/app.ts) ไฟล์นี้แปลงผลให้หน้าจอ และแปลงข้อผิดพลาดเป็นข้อความไทย
const E = SCREEN_STRINGS.trip.error;

/**
 * ข้อความภาษาไทยที่แสดงให้ผู้ใช้ (UX2 ข้อ 5: นอกพื้นที่ ถี่เกินไป server ล่ม)
 * ไม่แสดงข้อความจาก server ตรงๆ เพื่อไม่ให้รายละเอียดภายในขึ้นจอ
 */
export function tripErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return E.server;
  if (error.code === "OUT_OF_AREA") return E.outOfArea;
  if (error.code === "RATE_LIMITED" || error.status === 429) return E.rateLimited;
  if (error.code === "NO_ROUTE") return E.noRoute;
  if (error.code === "BAD_REQUEST") return E.badRequest;
  return E.server;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("aborted", "AbortError");
}

function isLonLat(v: unknown): v is LonLat {
  return (
    Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

/** POST /search: ส่งเฉพาะข้อความที่พิมพ์ ไม่ส่งพิกัด ผลที่รูปแบบผิดถูกตัดทิ้ง */
export async function searchPlaces(q: string, signal?: AbortSignal): Promise<Place[]> {
  const data = await api.search(q);
  throwIfAborted(signal);
  if (!Array.isArray(data?.places)) throw new ApiError("INTERNAL", "", 200);
  return data.places.filter(
    (p): p is Place =>
      typeof p?.id === "string" && typeof p?.name === "string" && isLonLat(p?.lonlat),
  );
}

/** POST /trips: คืน tripId (จัดเส้นทันที) หรือ jobId (AI กำลังตัดสิน) พิกัดอยู่ใน body เท่านั้น */
export async function requestTrip(
  from: LonLat,
  to: LonLat,
  signal?: AbortSignal,
): Promise<TripRequestResult> {
  const data: unknown = await api.createTrip(from, to);
  throwIfAborted(signal);
  if (typeof data === "object" && data !== null) {
    const d = data as { jobId?: unknown; trip?: { id?: unknown } };
    if (typeof d.trip?.id === "string") return { kind: "trip", tripId: d.trip.id };
    if (typeof d.jobId === "string") return { kind: "job", jobId: d.jobId };
  }
  throw new ApiError("INTERNAL", "", 200);
}
