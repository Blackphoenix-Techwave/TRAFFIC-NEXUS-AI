import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";

/** ค่าคาดการณ์เป็นช่วงเสมอ (DS4 · Content) ตัวเลขใช้ mono + tabular เพื่อไม่ให้ขยับ */
export function EtaRange({
  min,
  max,
  unit = UI_STRINGS.commute.minutes,
  className,
}: {
  min: number;
  max: number;
  unit?: string;
  className?: string;
}) {
  return (
    <span className={cn("font-mono text-kpi font-semibold tabular", className)}>
      {min}–{max} <span className="font-sans">{unit}</span>
    </span>
  );
}
