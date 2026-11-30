import { Button } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";

const M = UI_STRINGS.map;

export type MapPanDirection = "up" | "down" | "left" | "right";

export interface MapControlsProps {
  onZoom: (direction: 1 | -1) => void;
  onPan: (direction: MapPanDirection) => void;
  onLocate: () => void;
  /** แผนที่เตี้ย (จอแคบที่มีแผงล่าง): วางกลุ่มซูมและกลุ่มเลื่อนเคียงกันแทนการเรียงลง */
  compact?: boolean;
}

const PAN: Array<{ dir: MapPanDirection; glyph: string; label: string; cell: string }> = [
  { dir: "up", glyph: "▲", label: M.panUp, cell: "col-start-2 row-start-1" },
  { dir: "left", glyph: "◀", label: M.panLeft, cell: "col-start-1 row-start-2" },
  { dir: "down", glyph: "▼", label: M.panDown, cell: "col-start-2 row-start-3" },
  { dir: "right", glyph: "▶", label: M.panRight, cell: "col-start-3 row-start-2" },
];

/**
 * ปุ่มซูมและเลื่อนแผนที่ (+ − ◎ และ ▲▼◀▶): เป็นทางเลือกแทนการลาก (WCAG 2.5.7)
 * ไม่รับและไม่เก็บพิกัด: onLocate แจ้งเพียงว่าผู้ใช้ขอกลับตำแหน่งตนเอง ผู้เรียกเป็นคนตัดสินใจเอง
 */
export function MapControls({ onZoom, onPan, onLocate, compact = false }: MapControlsProps) {
  return (
    <div className={compact ? "flex items-end gap-3" : "flex flex-col items-end gap-3"}>
      <div role="group" aria-label={M.controlsGroup} className="flex flex-col gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={M.zoomIn}
          className="shadow-sm"
          onClick={() => onZoom(1)}
        >
          <span aria-hidden="true">+</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={M.zoomOut}
          className="shadow-sm"
          onClick={() => onZoom(-1)}
        >
          <span aria-hidden="true">−</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={M.locate}
          className="shadow-sm"
          onClick={() => onLocate()}
        >
          <span aria-hidden="true">◎</span>
        </Button>
      </div>
      <div role="group" aria-label={M.panGroup} className="grid grid-cols-3 grid-rows-3 gap-1">
        {PAN.map((p) => (
          <Button
            key={p.dir}
            type="button"
            variant="outline"
            size="icon"
            aria-label={p.label}
            className={`shadow-sm ${p.cell}`}
            onClick={() => onPan(p.dir)}
          >
            <span aria-hidden="true">{p.glyph}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}
