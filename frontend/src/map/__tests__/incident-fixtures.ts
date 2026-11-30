// __TN_FIXTURE__ ข้อมูลปลอมของเทสต์เท่านั้น ห้าม import จากโค้ดจริง
export const NOW = Date.parse("2026-11-30T05:00:00Z");
/** รูปแบบตาม GET /api/incidents ของ BE5 */
export const API_ITIC = {
  id: "itic-9",
  source: "itic",
  status: "pending_triage",
  kind: "accident",
  lonlat: [100.5, 13.75],
  textTh: "__TN_FIXTURE__ รถชนบนถนนทดสอบ",
  observedAt: "2026-11-30T11:55:00+07:00",
  ageS: 300,
  roadName: null,
  unconfirmed: false,
  labels: ["iTIC"],
  triage: null,
};
export const API_USER = {
  id: "u-ab12cd34",
  source: "user",
  status: "triaged",
  kind: "flood",
  lonlat: [100.52, 13.76],
  textTh: "__TN_FIXTURE__ น้ำท่วมขัง",
  observedAt: "2026-11-30T10:00:00+07:00",
  ageS: 7200,
  roadName: null,
  unconfirmed: true,
  labels: ["รายงานผู้ใช้ ยังไม่ยืนยัน"],
  triage: { relevant: true, type: "flood" },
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
