import type { components } from "@/api/generated/schema";
import type { StatusLabel } from "@/api/types";
import { DataStatusBadge } from "@/ui/components/data-status-badge";
import { Button } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";

const N = UI_STRINGS.navHud;

/** ชนิดของสัญญา (NavUpdate.hud): next_turn, distance_m, eta_min ไม่แปลงชื่อฟิลด์ */
type NavHudData = components["schemas"]["NavHud"];

/**
 * props แบบปิด (NFR5.1): รับเฉพาะข้อความและระยะที่ U7 คำนวณแล้ว ไม่มีฟิลด์พิกัดและไม่มี spread ของ props ภายนอก
 * onEnd เป็นปุ่มเดียวของ HUD (เป้าแตะ ≥ 56px)
 */
export interface NavHudProps {
  hud: NavHudData;
  statusLabel: StatusLabel;
  asOf: string;
  onEnd?: () => void;
}

export function formatDistance(meters: number): string {
  return meters < 1000
    ? `${Math.round(meters)} ${N.meters}`
    : `${(meters / 1000).toFixed(1)} ${N.km}`;
}

/**
 * HUD นำทาง (W11): ข้อความคำสั่ง 28px (--text-hud) ปุ่มสูง ≥ 56px (--size-touch-drive)
 * ประกาศ aria-live="assertive" เฉพาะข้อความ next_turn: ระยะและเวลาถึงอยู่นอก live region
 * จึงไม่ถูกประกาศซ้ำเมื่อ distance_m เปลี่ยนอย่างเดียว
 */
export function NavHud({ hud, statusLabel, asOf, onEnd }: NavHudProps) {
  return (
    <section
      aria-label={N.label}
      data-testid="nav-hud"
      className="sticky top-0 z-10 flex flex-col gap-3 rounded-xl border bg-card p-4 sm:static"
    >
      <p
        aria-live="assertive"
        aria-atomic="true"
        data-testid="nav-next-turn"
        className="text-(length:--text-hud) leading-tight font-bold"
      >
        {hud.next_turn}
      </p>
      <p data-testid="nav-metrics" className="text-body">
        {N.distance} {formatDistance(hud.distance_m)} · {N.eta} {Math.round(hud.eta_min)}{" "}
        {N.minutes}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DataStatusBadge kind={statusLabel} asOf={asOf} badgeScope="owner" />
        {onEnd ? (
          <Button
            type="button"
            variant="destructive-outline"
            className="h-auto min-h-(--size-touch-drive) min-w-(--size-touch-drive) px-5"
            onClick={() => onEnd()}
          >
            {N.end}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
