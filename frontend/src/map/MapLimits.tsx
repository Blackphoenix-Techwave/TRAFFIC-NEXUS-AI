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
      // มือถือ: เว้นขอบล่างให้ปุ่มแจ้งเหตุตรงกลางของ TabBar ที่ยกขึ้นมา 16 px ไม่ทับข้อความ (desktop ไม่มี TabBar)
      className="border-t border-border bg-card px-4 pt-1 pb-5 text-micro font-medium text-foreground lg:pb-1"
    >
      {LIMITS_TEXT.items.map((text, i) => (
        <span key={text}>
          {i > 0 ? (
            <span aria-hidden="true" className="mx-1.5 text-subtle-foreground">
              ·
            </span>
          ) : null}
          {text}
        </span>
      ))}
    </div>
  );
}
