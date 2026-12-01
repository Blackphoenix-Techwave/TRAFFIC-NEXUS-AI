import type { Attribution, SourceId } from "@/api/types";
import { useAttribution } from "@/hooks/useAttribution";
import { safeUrl } from "@/ui/lib/safe-url";
import { UI_STRINGS } from "@/ui/strings.th";
import { ATTRIBUTION_TEXT } from "@/strings";

interface Shown {
  source: SourceId;
  text: string;
  url: string | null;
}

// ข้อความสำรองของแหล่งที่ U1 ใช้อยู่ (W4 ข้อ 2) U12 ตัดสินว่าแหล่งไหนใช้งานจริงผ่าน GET /attribution
const FALLBACK: Shown[] = [
  { source: "osm", text: ATTRIBUTION_TEXT.osm, url: "https://www.openstreetmap.org/copyright" },
  { source: "itic", text: ATTRIBUTION_TEXT.itic, url: "https://iticfoundation.org/" },
  { source: "tiles", text: ATTRIBUTION_TEXT.tiles, url: null },
];

function fromCatalogue(entries: Attribution[]): Shown[] {
  // แสดงทุกรายการที่ API ส่งมา ลิงก์เฉพาะ https:// (W4 ข้อ 3–4)
  return entries.map((e) => ({
    source: e.source,
    text: e.text,
    url: e.url ? safeUrl(e.url, "link") : null,
  }));
}

export interface AttributionBarProps {
  /** รายการจาก API ที่ผู้เรียกโหลดเอง (null = ยังไม่ได้) ไม่ส่ง = คอมโพเนนต์โหลดเองตามเดิม */
  entries?: Attribution[] | null;
  /** ข้อความของรายการ `tiles` ตามแหล่งไทล์ที่ใช้จริง แทนข้อความเดิมของรายการนั้น */
  tilesText?: string;
}

function withTiles(items: Shown[], tilesText?: string): Shown[] {
  if (tilesText === undefined) return items;
  return [
    ...items.filter((i) => i.source !== "tiles"),
    { source: "tiles", text: tilesText, url: null },
  ];
}

// แสดงตลอดเวลา ซ่อนหรือพับไม่ได้ (NFR6.3); ไม่มีสถานะ "ว่าง"
export function AttributionBar({ entries, tilesText }: AttributionBarProps = {}) {
  return entries === undefined ? (
    <LoadingBar tilesText={tilesText} />
  ) : (
    <Bar catalogue={entries} tilesText={tilesText} />
  );
}

// แยกคอมโพเนนต์เพื่อให้เรียก useAttribution เฉพาะเมื่อผู้เรียกไม่ได้ส่ง entries
function LoadingBar({ tilesText }: Pick<AttributionBarProps, "tilesText">) {
  const catalogue = useAttribution();
  return <Bar catalogue={catalogue} tilesText={tilesText} />;
}

function Bar({ catalogue, tilesText }: { catalogue: Attribution[] | null; tilesText?: string }) {
  const items = withTiles(
    catalogue && catalogue.length > 0 ? fromCatalogue(catalogue) : FALLBACK,
    tilesText,
  );
  return (
    <footer
      data-testid="attribution-bar"
      aria-label={UI_STRINGS.attribution.label}
      // ข้อความต่อกันเป็นย่อหน้าเดียวและตัดบรรทัดกลางรายการได้: บนมือถือเหลือ 2 บรรทัดแทน 4 แผนที่จึงไม่ถูกเบียด
      // ลิงก์เป็น inline ในข้อความ (ข้อยกเว้นขนาดเป้าแตะของ WCAG 2.5.8 สำหรับลิงก์ในประโยค)
      className="border-t border-border bg-card px-4 py-1 text-micro leading-5 text-foreground"
    >
      {items.map((item, index) => (
        <span key={item.source}>
          {index > 0 && (
            <span className="mx-1.5 text-subtle-foreground" aria-hidden="true">
              |
            </span>
          )}
          <span data-testid={`attr-${item.source}`}>
            {item.url ? (
              <a
                className="underline"
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {item.text}
              </a>
            ) : (
              item.text
            )}
          </span>
        </span>
      ))}
    </footer>
  );
}
