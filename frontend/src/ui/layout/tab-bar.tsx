import { Map as MapIcon, Navigation, Plus, Route, TrendingUp, type LucideIcon } from "lucide-react";
import { AppLink, type LinkComponent } from "@/ui/lib/app-link";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";
import { isCurrent } from "./is-current";

const L = UI_STRINGS.layout;

interface Tab {
  key: keyof typeof L.tabs;
  href: string;
  icon: LucideIcon;
  center?: boolean;
}

// ลำดับและปลายทางตาม A1-PublicMap: แผนที่ · เส้นทาง · แจ้งเหตุ (ปุ่ม + กลาง) · คาดการณ์ · ใกล้ฉัน
const TABS: Tab[] = [
  { key: "map", href: "/", icon: MapIcon },
  { key: "route", href: "/route", icon: Route },
  { key: "report", href: "/report", icon: Plus, center: true },
  { key: "forecast", href: "/forecast", icon: TrendingUp },
  { key: "nearby", href: "/nearby", icon: Navigation },
];

export interface TabBarProps {
  /** path ปัจจุบันจาก router ของ U13 ใช้คำนวณ aria-current="page" */
  pathname: string;
  /** คอมโพเนนต์ลิงก์ของ router (ค่าเริ่มต้น "a") */
  linkComponent?: LinkComponent;
  className?: string;
}

/** แถบเมนูล่างของมือถือ: เปลี่ยนหน้า จึงเป็น nav + ลิงก์ ไม่ใช่ Tabs (AGENTS.md ของ DS) */
export function TabBar({ pathname, linkComponent, className }: TabBarProps) {
  return (
    <nav
      aria-label={L.mainNav}
      // relative z-10: ปุ่ม + กลางยกขึ้น (-mt-4) ทับขอบ main ที่เป็น relative จึงต้องวาดเหนือ main ไม่งั้นโดนตัด
      className={cn(
        "relative z-10 flex shrink-0 items-end justify-around border-t bg-card px-2 pb-[env(safe-area-inset-bottom)]",
        className,
      )}
    >
      {TABS.map(({ key, href, icon: Icon, center }) => {
        const current = isCurrent(pathname, href);
        return (
          <AppLink
            key={key}
            href={href}
            linkComponent={linkComponent}
            aria-current={current ? "page" : undefined}
            data-tab={key}
            className={cn(
              "flex min-h-14 min-w-14 flex-1 flex-col items-center justify-center gap-0.5 text-micro font-medium",
              current ? "text-primary" : "text-muted-foreground",
              center && "-mt-4",
            )}
          >
            {center ? (
              <span
                aria-hidden="true"
                data-testid="tab-fab"
                className="flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-fab"
              >
                <Icon className="size-6" />
              </span>
            ) : (
              <Icon aria-hidden="true" className="size-6" />
            )}
            <span>{L.tabs[key]}</span>
          </AppLink>
        );
      })}
    </nav>
  );
}
