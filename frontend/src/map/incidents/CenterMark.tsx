import { Crosshair } from "lucide-react";
import { INCIDENT_TEXT } from "../strings";
/** เครื่องหมายจุดกลางแผนที่ ใช้คู่กับ `pickCenter` ให้เห็นว่าจุดไหนจะถูกเลือก ไม่รับการแตะ */
export function CenterMark() {
  return (
    <span
      role="img"
      aria-label={INCIDENT_TEXT.centerMark}
      data-testid="center-mark"
      className="pointer-events-none absolute top-1/2 left-1/2 z-(--z-pin) -translate-x-1/2 -translate-y-1/2 text-foreground drop-shadow"
    >
      <Crosshair aria-hidden="true" className="size-7" strokeWidth={2.5} />
    </span>
  );
}
