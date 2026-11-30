import { Button } from "@/ui/primitives/button";
import { SCREEN_STRINGS } from "./strings";
export type View = "user" | "staff";
const S = SCREEN_STRINGS.viewSwitch;
/** สลับหน้าผู้ใช้และเจ้าหน้าที่ (ยังไม่มี router: สถานะอยู่ใน App) */
export function ViewSwitch({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <div role="group" aria-label={S.label} className="flex gap-2">
      {(["user", "staff"] as const).map((v) => (
        <Button
          key={v}
          type="button"
          size="sm"
          variant={view === v ? "default" : "outline"}
          aria-pressed={view === v}
          onClick={() => onChange(v)}
        >
          {S[v]}
        </Button>
      ))}
    </div>
  );
}
