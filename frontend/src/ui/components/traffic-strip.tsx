import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";

export type Level = "free" | "heavy" | "jam";

// สี free/jam จาก token; heavy ใช้ลวดลายเส้นประของ token ระดับคิว (ไม่ใช้สีอย่างเดียว)
const BG: Record<Level, string> = {
  free: "bg-free",
  heavy: "bg-heavy text-foreground",
  jam: "bg-jam",
};
const SYMBOL: Record<Level, string> = { free: "●", heavy: "▲", jam: "■" };
const TEXT: Record<Level, string> = {
  free: "text-free-text",
  heavy: "text-heavy-ink",
  jam: "text-jam-text",
};

export function levelLabel(level: Level): string {
  return `${SYMBOL[level]} ${UI_STRINGS.level[level]}`;
}

/** แถบสภาพถนนรายช่วง ใช้ตกแต่งเท่านั้น จึงต้องคู่กับข้อความสรุปเสมอ */
export function TrafficStrip({
  segments,
  summary,
  className,
}: {
  segments: { level: Level; weight: number }[];
  summary: Level;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div aria-hidden="true" className="flex h-2 gap-0.5 overflow-hidden rounded">
        {segments.map((s, i) => (
          <span
            key={i}
            className={BG[s.level]}
            style={{
              flex: s.weight,
              ...(s.level === "heavy" ? { backgroundImage: "var(--tn-queue-pattern-2)" } : null),
            }}
          />
        ))}
      </div>
      <span className={cn("text-caption font-semibold", TEXT[summary])}>{levelLabel(summary)}</span>
    </div>
  );
}
