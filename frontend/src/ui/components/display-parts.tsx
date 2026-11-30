import type { ReactNode } from "react";
import { Progress } from "@/ui/primitives/progress";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";

/** คำอธิบายสัญลักษณ์ระดับจราจร 3 ระดับ (DS) ข้อความเสมอ ไม่พึ่งสี */
export function TrafficLegend({ className }: { className?: string }) {
  return (
    <p className={cn("text-caption text-subtle-foreground", className)}>
      {UI_STRINGS.trafficLegend}
    </p>
  );
}

/** ป้ายเวลาบนแผนที่คาดการณ์ เช่น "อีก 10 นาที" (0 = ตอนนี้) */
export function TimeBadge({ minutes, className }: { minutes: number; className?: string }) {
  const S = UI_STRINGS.forecast;
  const text = minutes <= 0 ? S.now : `${S.inPrefix} ${minutes} ${S.minutes}`;
  return (
    <p
      data-testid="time-badge"
      className={cn(
        "inline-flex rounded-full bg-foreground px-3 py-1 text-caption font-semibold text-background",
        className,
      )}
    >
      {text}
    </p>
  );
}

/** บอกว่าเป็นภาพสด ไม่ใช่ป้ายสถานะข้อมูล (ป้ายอยู่ที่ CameraTile) */
export function LiveBadge({ className }: { className?: string }) {
  return (
    <span
      data-testid="live-badge"
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-jam-text px-2 py-0.5 text-micro font-bold text-destructive-foreground",
        className,
      )}
    >
      <span aria-hidden="true">●</span>
      {UI_STRINGS.layoutText.liveBadge}
    </span>
  );
}

/** ข้อความผิดพลาดของฟิลด์ ผูกกับช่องด้วย aria-describedby (id) */
export function ErrorText({
  id,
  children,
  className,
}: {
  id?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <p id={id} role="alert" className={cn("text-caption font-medium text-jam-text", className)}>
      {children}
    </p>
  );
}

export interface InfoItem {
  label: string;
  value: ReactNode;
}

/** รายการหัวข้อ-ค่า ใช้ <dl> ตามความหมาย */
export function InfoList({ items, className }: { items: InfoItem[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-body-sm", className)}>
      {items.map((it) => (
        <div key={it.label} className="contents">
          <dt className="text-subtle-foreground">{it.label}</dt>
          <dd className="font-medium">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** จุดบอกขั้น: จุด 8px แต่พื้นที่กด 32×32 (DS) */
export function PageDots({
  count,
  index,
  onSelect,
  label = UI_STRINGS.onboarding.group,
}: {
  count: number;
  index: number;
  onSelect?: (i: number) => void;
  label?: string;
}) {
  const S = UI_STRINGS.onboarding;
  return (
    <div role="tablist" aria-label={label} className="flex justify-center gap-1">
      {Array.from({ length: count }, (_, i) => (
        <button
          key={i}
          type="button"
          role="tab"
          aria-selected={i === index}
          aria-label={`${S.step} ${i + 1} ${S.of} ${count}`}
          onClick={() => onSelect?.(i)}
          className="flex size-8 items-center justify-center rounded-full"
        >
          <span
            aria-hidden="true"
            className={cn("block size-2 rounded-full", i === index ? "bg-primary" : "bg-input")}
          />
        </button>
      ))}
    </div>
  );
}

/** ขั้นตอนของฟอร์มรายงาน: "ขั้นที่ 2 จาก 3 · ตำแหน่ง" พร้อมแถบความคืบหน้า */
export function Stepper({ step, total, title }: { step: number; total: number; title?: string }) {
  const S = UI_STRINGS.report;
  const safeTotal = Math.max(1, total);
  const clamped = Math.min(Math.max(step, 1), safeTotal);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-caption text-subtle-foreground">
        {S.stepPrefix} {clamped} {S.stepOf} {safeTotal}
        {title ? ` · ${title}` : ""}
      </p>
      <Progress aria-label={S.progress} value={Math.round((clamped / safeTotal) * 100)} />
    </div>
  );
}
