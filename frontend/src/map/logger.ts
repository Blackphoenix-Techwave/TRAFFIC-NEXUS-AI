// ตัวบันทึกของแผนที่: รับเฉพาะรหัสเหตุการณ์และรหัสข้อผิดพลาด ไม่มีพารามิเตอร์ข้อความอิสระ
// จึงใส่พิกัด URL หรือคำค้นลง console ไม่ได้ ไฟล์นี้เป็นจุดเดียวใน src/map ที่เรียก console
export type LogEvent = "map.error" | "map.blocked-request" | "map.load-failed" | "location.error";

const CODE = /^E-[A-Z0-9-]{1,48}$/;

export function safeCode(code: unknown): string {
  return typeof code === "string" && CODE.test(code) ? code : "E-UNKNOWN";
}

export const logger = {
  warn(event: LogEvent, code?: string): void {
    console.warn({ event, code: code === undefined ? undefined : safeCode(code) });
  },
};
