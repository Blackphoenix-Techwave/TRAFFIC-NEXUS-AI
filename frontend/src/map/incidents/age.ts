/** อายุเหตุเป็นนาทีเต็ม คืน null ถ้าเวลาอ่านไม่ได้ เวลาในอนาคตนับเป็น 0 */
export function ageMinutes(observedAt: string, now: number): number | null {
  const t = new Date(observedAt).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now - t) / 60_000));
}
/** ข้อความอายุสั้นบนหมุด เช่น "5 น." "2 ชม." "3 วัน" */
export function ageShort(min: number | null): string {
  if (min === null) return "—";
  if (min < 60) return `${min} น.`;
  if (min < 1440) return `${Math.floor(min / 60)} ชม.`;
  return `${Math.floor(min / 1440)} วัน`;
}
/** ข้อความอายุเต็มสำหรับ screen reader */
export function ageLong(min: number | null): string {
  if (min === null) return "ไม่ทราบเวลา";
  if (min < 1) return "เมื่อสักครู่";
  if (min < 60) return `${min} นาทีที่แล้ว`;
  if (min < 1440) return `${Math.floor(min / 60)} ชั่วโมงที่แล้ว`;
  return `${Math.floor(min / 1440)} วันที่แล้ว`;
}
