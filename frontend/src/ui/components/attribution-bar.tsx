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

// แสดงตลอดเวลา ซ่อนหรือพับไม่ได้ (NFR6.3); ไม่มีสถานะ "ว่าง"
export function AttributionBar() {
  const catalogue = useAttribution();
  const items = catalogue && catalogue.length > 0 ? fromCatalogue(catalogue) : FALLBACK;
  return (
    <footer
      data-testid="attribution-bar"
      aria-label={UI_STRINGS.attribution.label}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border bg-card px-4 py-1 text-micro text-foreground"
    >
      {items.map((item, index) => (
        <span key={item.source}>
          {index > 0 && (
            <span className="mr-2 text-subtle-foreground" aria-hidden="true">
              |
            </span>
          )}
          <span data-testid={`attr-${item.source}`}>
            {item.url ? (
              <a
                className="inline-flex min-h-6 items-center underline"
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
