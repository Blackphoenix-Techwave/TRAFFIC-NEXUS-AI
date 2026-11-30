// ทิศของลูกศรและกล้อง (FE5) แบบ pure เก็บแค่จุดอ้างอิงจุดเดียว ไม่เก็บตำแหน่งย้อนหลัง
import type { LonLat } from "../routes/types";
import { bearingDeg, distanceM } from "./geo";
/** นอกเส้นทาง: ต้องขยับเกินระยะนี้ก่อนจึงเปลี่ยนทิศ (กัน GPS สั่น) */
export const MOVE_THRESHOLD_M = 5;
export interface HeadingState {
  /** จุดที่ใช้วัดการขยับครั้งถัดไป */
  anchor: LonLat | null;
  heading: number | null;
}
export const INITIAL_HEADING: HeadingState = { anchor: null, heading: null };
/**
 * บนเส้นทาง (roadBearing ไม่เป็น null): ใช้ทิศของถนน
 * นอกเส้น: ใช้ทิศการเคลื่อนที่เมื่อขยับจากจุดอ้างอิงเกิน 5 ม. ไม่ถึงคงทิศเดิม
 */
export function nextHeading(state: HeadingState, pos: LonLat, roadBearing: number | null): HeadingState {
  if (roadBearing !== null) return { anchor: pos, heading: roadBearing };
  if (!state.anchor) return { anchor: pos, heading: state.heading };
  if (distanceM(state.anchor, pos) <= MOVE_THRESHOLD_M) return state;
  return { anchor: pos, heading: bearingDeg(state.anchor, pos) };
}
