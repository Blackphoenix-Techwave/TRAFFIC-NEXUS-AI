import { UI_STRINGS } from "@/ui/strings.th";

export interface AIDetectionsProps {
  /** ผลที่ AI ตรวจพบ เป็นข้อความที่ผู้เรียกเรียบเรียงแล้ว (แสดงเป็นข้อความธรรมดาเท่านั้น) */
  items: string[];
  /** เวลาของผล เช่น "14:32" */
  time?: string;
}

/** รายการผล AI ในวิดีโอ ประกาศแบบ polite เมื่อรายการเปลี่ยน (ไม่มีรายการ = ไม่แสดง) */
export function AIDetections({ items, time }: AIDetectionsProps) {
  if (items.length === 0) return null;
  const title = time
    ? `${UI_STRINGS.camera.detectionsTitle} · ${time}`
    : UI_STRINGS.camera.detectionsTitle;
  return (
    <section aria-label={title} className="flex flex-col gap-2" data-testid="ai-detections">
      <h3 className="text-h3 font-bold">{title}</h3>
      <ul aria-live="polite" className="flex flex-col gap-1 text-body-sm">
        {items.map((text, i) => (
          <li key={`${i}-${text}`}>{text}</li>
        ))}
      </ul>
    </section>
  );
}
