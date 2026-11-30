import type { PolicyCandidate } from "./types";
const toMin = (s: number) => Math.max(1, Math.round(s / 60));
/**
 * ช่วงเวลาเดินทาง (นาที): จากเวลาปกติถึงเวลาที่แบบจำลองประมาณ ไม่แต่งค่าเอง
 * ไม่มีค่าประมาณ (AI ใช้ไม่ได้) ใช้เวลาปกติทั้งสองด้าน
 */
export function etaMinutes(c: PolicyCandidate): { min: number; max: number } {
  const free = toMin(c.freeFlowS);
  const est = c.estimatedS === undefined ? free : toMin(c.estimatedS);
  return { min: Math.min(free, est), max: Math.max(free, est) };
}
export const distanceKm = (c: PolicyCandidate) => Math.round(c.distanceM / 100) / 10;
/** สัดส่วนที่แสดงบนป้าย: ใช้ค่าที่จัดจริงก่อน ไม่มีทั้งคู่คืน undefined */
export function shownShare(c: PolicyCandidate): number | undefined {
  return c.appliedShare ?? c.share;
}
