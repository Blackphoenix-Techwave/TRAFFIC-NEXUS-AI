// ข้อความที่ผู้ใช้เห็น (ภาษาไทยเป็นหลัก)
import type { IncidentKind, JobState, Severity, StatusLabel } from "./api/types";

export const STATUS_TEXT: Record<StatusLabel, string> = {
  SIMULATED: "ผลจำลอง",
  DEMO_DATA: "ข้อมูลตัวอย่าง",
  GENERIC_ASSUMPTION: "ค่าสมมติ",
  LIVE: "ข้อมูลสด",
  VERIFIED: "ยืนยันแล้ว",
};

export const KIND_TEXT: Record<IncidentKind, string> = {
  accident: "อุบัติเหตุ",
  breakdown: "รถเสีย",
  roadwork: "ก่อสร้าง",
  flood: "น้ำท่วม",
  closure: "ปิดถนน",
  other: "อื่น ๆ",
};

// kind ของเหตุมาจากภายนอก (iTIC) จึงเป็น string ในสัญญา: ค่าที่ไม่รู้จักแสดงตามที่ได้รับ (เป็นข้อความธรรมดา)
export function kindText(kind: string): string {
  return (KIND_TEXT as Record<string, string | undefined>)[kind] ?? kind;
}
export const SEVERITY_TEXT: Record<Severity, string> = {
  low: "เล็กน้อย",
  medium: "ปานกลาง",
  high: "รุนแรง",
  closure: "ปิดถนน",
};

export const JOB_TEXT: Record<JobState, string> = {
  queued: "รอคิว",
  running: "กำลังจำลอง",
  succeeded: "จำลองเสร็จแล้ว",
  failed: "จำลองไม่สำเร็จ",
  cancelled: "ยกเลิกแล้ว",
  timed_out: "ใช้เวลานานเกินกำหนด",
};

export const RESTART_NOTICE = "ข้อมูลที่ปักและผลจำลองจะหายเมื่อรีสตาร์ตระบบ";
export const GEO_UNAVAILABLE = "ค้นหาสถานที่ไม่ได้ในขณะนี้ กรุณาปักหมุดบนแผนที่เอง";
export const ATTRIBUTION_TEXT = {
  // ข้อความสั้นให้แถบ attribution บนมือถือไม่กินพื้นที่แผนที่ ยังบอกเจ้าของและสัญญาอนุญาตครบ (ลิงก์อยู่ที่ข้อความ)
  osm: "© OpenStreetMap contributors (ODbL)",
  itic: "เหตุ: iTIC / Longdo Traffic (CC-BY 4.0)",
  tiles: "ไทล์แผนที่: OpenStreetMap",
};

// ระดับคิว 0–4 ตาม BR1.12: สีต้องแสดงคู่กับตัวเลขเสมอ (NFR8.1)
export const QUEUE_LEVELS = [
  { level: 0, label: "คล่องตัว", range: "0–5 คัน" },
  { level: 1, label: "เริ่มหนาแน่น", range: "6–15 คัน" },
  { level: 2, label: "หนาแน่น", range: "16–30 คัน" },
  { level: 3, label: "ติดขัด", range: "31–60 คัน" },
  { level: 4, label: "ติดขัดมาก", range: "มากกว่า 60 คัน" },
] as const;
