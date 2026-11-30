// __TN_FIXTURE__ ข้อมูลปลอมของเทสต์เท่านั้น ห้าม import จากโค้ดจริง
import type { IticEvent, UserReport } from "../incidents/types";
export const NOW = Date.parse("2026-11-30T05:00:00Z");
export const ITIC: IticEvent = {
  id: "9",
  icon: "accident",
  kind_th: "อุบัติเหตุ",
  title: "__TN_FIXTURE__ รถชนบนถนนทดสอบ",
  lat: 13.75,
  lon: 100.5,
  startsAt: "2026-11-30T04:55:00Z",
};
export const REPORT: UserReport = {
  id: "7",
  lonlat: [100.52, 13.76],
  text: "__TN_FIXTURE__ น้ำท่วมขัง",
  createdAt: "2026-11-30T03:00:00Z",
};
type Handler = (e: unknown) => void;
/** แผนที่ปลอมที่มีเฉพาะ on/off และ emit ให้เทสต์ยิงเหตุการณ์ */
export function eventMap() {
  const handlers = new Map<string, Set<Handler>>();
  return {
    on: (name: string, fn: Handler) => {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name)?.add(fn);
    },
    off: (name: string, fn: Handler) => handlers.get(name)?.delete(fn),
    emit: (name: string, e: unknown = {}) => handlers.get(name)?.forEach((fn) => fn(e)),
    count: () => [...handlers.values()].reduce((n, s) => n + s.size, 0),
  };
}
