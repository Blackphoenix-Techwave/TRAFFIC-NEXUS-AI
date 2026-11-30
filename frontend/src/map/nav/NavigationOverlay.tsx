import type { StatusLabel } from "@/api/types";
import { NavHud } from "@/ui/components/nav-hud";
import { Button } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";
import { NAV_TEXT } from "../strings";
import type { Navigation } from "./useNavigation";
export interface NavigationOverlayProps {
  nav: Navigation;
  /** ป้ายสถานะข้อมูลของทริป (เช่น statusLabelOf(trip.labels)) เวลาถึงมาจากแบบจำลอง จึงไม่ใช่ LIVE */
  statusLabel: StatusLabel;
  asOf: string;
}
/** HUD นำทาง สลับ 2D/3D ปุ่มกลับมาตาม และข้อความสถานะ แสดงเมื่อกำลังนำทาง หรือมีปัญหาที่ต้องบอก */
export function NavigationOverlay({ nav, statusLabel, asOf }: NavigationOverlayProps) {
  if (!nav.active && nav.notices.length === 0) return null;
  return (
    <section
      aria-label={UI_STRINGS.navHud.label}
      data-testid="nav-overlay"
      className="flex flex-col gap-1 rounded-xl bg-card/95 p-1 shadow-md"
    >
      {nav.notices.length > 0 ? (
        <div role="status" className="flex flex-col gap-1">
          {nav.notices.map((n) => (
            <p key={n} className="text-caption font-medium text-heavy-ink">
              {n}
            </p>
          ))}
        </div>
      ) : null}
      {nav.active ? (
        <>
          {nav.hud ? (
            <NavHud hud={nav.hud} statusLabel={statusLabel} asOf={asOf} onEnd={nav.stop} />
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-xl border bg-card p-3">
              <p className="text-body-sm">{nav.position ? NAV_TEXT.noEta : NAV_TEXT.starting}</p>
              <Button type="button" variant="outline" size="sm" onClick={nav.stop}>
                {UI_STRINGS.navHud.end}
              </Button>
            </div>
          )}
          {/* แถวเดียว: หมายเหตุเวลาถึง สลับ 2D/3D และกลับมาตาม ให้ HUD เตี้ยที่สุดบนจอมือถือ */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1">
            {nav.hud ? <p className="text-caption text-subtle-foreground">{NAV_TEXT.etaNote}</p> : <span />}
            <div className="flex items-center gap-1">
              {!nav.following ? (
                <Button type="button" size="sm" variant="outline" onClick={nav.resume}>
                  {NAV_TEXT.resume}
                </Button>
              ) : null}
              <div role="group" aria-label={NAV_TEXT.modeLabel} className="flex gap-1">
                {(["2d", "3d"] as const).map((m) => (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant={nav.mode === m ? "default" : "outline"}
                    aria-pressed={nav.mode === m}
                    onClick={() => nav.setMode(m)}
                  >
                    {m === "2d" ? NAV_TEXT.mode2d : NAV_TEXT.mode3d}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
