import type { Attribution } from "../api/types";

// ตอนนี้ยังไม่เรียกเครือข่าย คืน null เพื่อให้ AttributionBar ใช้ข้อความสำรองใน strings.ts (NFR6.3)
// จะต่อกับ GET /api/config ภายหลัง (ดู docs/contract/API.md)
export function useAttribution(): Attribution[] | null {
  return null;
}
