import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Attribution } from "../api/types";

// อ่านแคตตาล็อก attribution จาก GET /api/v1/attribution ครั้งเดียวตอนเริ่ม (AC1.5.2)
// ถ้าเรียกไม่ได้ให้คืน null: AttributionBar ใช้ข้อความสำรองใน strings.ts เพื่อให้แสดงตลอดเวลา (NFR6.3)
export function useAttribution(fetchAttribution = api.attribution): Attribution[] | null {
  const [entries, setEntries] = useState<Attribution[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchAttribution(controller.signal)
      .then((list) => {
        if (Array.isArray(list)) setEntries(list);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [fetchAttribution]);
  return entries;
}
