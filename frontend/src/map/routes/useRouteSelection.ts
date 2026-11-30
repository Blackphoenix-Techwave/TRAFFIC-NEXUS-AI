import { useState } from "react";
import type { PolicyCandidate } from "./types";
/**
 * เส้นที่ผู้ใช้เลือกดู แยกจากเส้นที่ระบบจัดให้ (assignedId ไม่ถูกแตะ)
 * ค่าเริ่มต้นคือเส้นที่ระบบจัด ถ้าเส้นที่เลือกหายจากรายการ (ข้อมูลใหม่) ย้อนกลับไปเส้นที่ระบบจัด
 */
export function useRouteSelection(candidates: PolicyCandidate[], assignedId?: string) {
  const [picked, setPicked] = useState<string | undefined>();
  const has = (id?: string) => id !== undefined && candidates.some((c) => c.id === id);
  const selectedId = has(picked) ? picked : has(assignedId) ? assignedId : candidates[0]?.id;
  return { selectedId, select: setPicked };
}
