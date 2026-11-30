import { LIMITS_TEXT } from "./strings";
/**
 * ข้อจำกัดของข้อมูลใต้แผนที่ แสดงตลอด พับหรือซ่อนไม่ได้ (อยู่คู่กับแถบ attribution ใน `MapPanel`)
 * ขึ้นบรรทัดใหม่ได้ ไม่ทำให้จอ 390 px ล้นแนวนอน
 */
export function MapLimits() {
  return (
    <div
      role="note"
      aria-label={LIMITS_TEXT.label}
      data-testid="map-limits"
      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-border bg-card px-4 py-1 text-micro font-medium text-foreground"
    >
      {LIMITS_TEXT.items.map((text) => (
        <span key={text}>{text}</span>
      ))}
    </div>
  );
}
