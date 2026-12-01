import { Info } from "lucide-react";
import { useId, useState } from "react";
import type { Attribution } from "@/api/types";
import { AttributionBar } from "@/ui";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";
import { MapLimits } from "./MapLimits";
import { COMPACT_ATTR_TEXT } from "./strings";
export interface CompactAttributionProps {
  entries: Attribution[];
  /** ข้อความไทล์ตามแหล่งที่ใช้จริง (null = ไม่มีไทล์) */
  tilesText?: string;
  /** แหล่งไทล์ที่ใช้อยู่: primary = OpenFreeMap, fallback = OSM (ซ้ำกับ OSM จึงไม่ต้องเพิ่ม), อื่นๆ = ไม่มี */
  tilesSource: "openfreemap" | "osm" | "none";
  className?: string;
}
/** ชื่อสั้นของแต่ละแหล่ง ไม่รู้จักใช้ข้อความเต็มจาก API */
function shortName(e: Attribution): string {
  return (COMPACT_ATTR_TEXT.short as Record<string, string | undefined>)[e.source] ?? e.text;
}
/**
 * attribution บนมือถือ: บรรทัดเดียวในกรอบแผนที่ (แบบปุ่ม ⓘ ของ MapLibre) แทนแถบใต้แผนที่
 * เห็นชื่อทุกแหล่งและข้อจำกัดหลักตลอด ไม่ซ่อนจนหมด กด ⓘ เปิดข้อความเต็ม สัญญาอนุญาต ลิงก์ และข้อจำกัดครบ 3 ข้อ
 */
export function CompactAttribution({ entries, tilesText, tilesSource, className }: CompactAttributionProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const names = entries.filter((e) => e.source !== "tiles").map(shortName);
  if (tilesSource === "openfreemap") names.push(COMPACT_ATTR_TEXT.openFreeMap);
  return (
    <div
      data-testid="compact-attribution"
      className={cn("pointer-events-auto w-full max-w-md rounded-lg bg-card/90 text-micro text-foreground shadow-sm", className)}
    >
      <div className="flex items-center gap-1 py-0.5 pr-0.5 pl-2">
        {/* ไม่ตัดท้าย (truncate): ทุกแหล่งและข้อจำกัดต้องอ่านได้ครบ บรรทัดแรกเป็นแหล่ง บรรทัดสองเป็นข้อจำกัด */}
        <p className="min-w-0 flex-1 leading-4" aria-label={UI_STRINGS.attribution.label}>
          <span className="block">{names.join(" · ")}</span>
          <span className="block font-medium">{COMPACT_ATTR_TEXT.limitShort}</span>
        </p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          aria-label={open ? COMPACT_ATTR_TEXT.close : COMPACT_ATTR_TEXT.open}
          onClick={() => setOpen((v) => !v)}
          className="flex size-8 shrink-0 items-center justify-center rounded-md text-subtle-foreground hover:bg-surface-hover"
        >
          <Info aria-hidden="true" className="size-4" />
        </button>
      </div>
      {open ? (
        <div id={id} className="overflow-hidden rounded-b-lg">
          <AttributionBar entries={entries} tilesText={tilesText} />
          <MapLimits />
        </div>
      ) : null}
    </div>
  );
}
