import { api, type CreateTripResult, type Trip } from "@/api/app";
import type { LonLat } from "../routes/types";
/** ปลายทางของทริป = จุดสุดท้ายของเส้นที่ได้ (สัญญาไม่ส่ง to แยก) */
export function destinationOf(trip: Trip): LonLat | null {
  const pts = trip.route.geometry?.coordinates;
  const last = pts?.[pts.length - 1];
  return last && Number.isFinite(last[0]) && Number.isFinite(last[1]) ? [last[0], last[1]] : null;
}
type Client = Pick<typeof api, "cancel" | "createTrip">;
/**
 * หลุดเส้น: ยกเลิกทริปเก่าแล้วขอทริปใหม่จากตำแหน่งปัจจุบันไปปลายทางเดิม (POST เท่านั้น พิกัดไม่อยู่ใน URL)
 * ยกเลิกไม่สำเร็จ (เช่น ทริปหมดอายุแล้ว) ยังขอใหม่ต่อ
 */
export async function rerouteTrip(trip: Trip, from: LonLat, client: Client = api): Promise<CreateTripResult> {
  const to = destinationOf(trip);
  if (!to) throw new Error("NO_DESTINATION");
  await client.cancel(trip.id).catch(() => undefined);
  return client.createTrip(from, to);
}
