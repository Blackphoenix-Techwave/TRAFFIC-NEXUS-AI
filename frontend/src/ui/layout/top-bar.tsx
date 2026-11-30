import { AppLink, type LinkComponent } from "@/ui/lib/app-link";
import { cn } from "@/ui/lib/utils";
import { buttonVariants } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";
import { isCurrent } from "./is-current";
import { ThemeToggle } from "./theme-toggle";

const L = UI_STRINGS.layout;

// ลิงก์เมนูของเดสก์ท็อปตาม P1-PublicDesktop (ไม่มีแท็บ "แจ้งเหตุ" เพราะมีปุ่ม "+ แจ้งเหตุ" แยก)
const NAV = [
  { key: "map", href: "/" },
  { key: "route", href: "/route" },
  { key: "forecast", href: "/forecast" },
  { key: "nearby", href: "/nearby" },
] as const;

export interface TopBarProps {
  pathname: string;
  linkComponent?: LinkComponent;
  className?: string;
}

/** แถบบนของเดสก์ท็อป ≥ 1024px: ชื่อแอป, เมนูหลัก, ปุ่มแจ้งเหตุ, ปุ่มธีมพร้อมข้อความ */
export function TopBar({ pathname, linkComponent, className }: TopBarProps) {
  return (
    <header
      className={cn("flex min-h-16 shrink-0 items-center gap-6 border-b bg-card px-6", className)}
    >
      <p className="text-h2 font-semibold">{L.appName}</p>
      <nav aria-label={L.mainNav} className="flex flex-1 items-center gap-1">
        {NAV.map(({ key, href }) => (
          <AppLink
            key={key}
            href={href}
            linkComponent={linkComponent}
            aria-current={isCurrent(pathname, href) ? "page" : undefined}
            className="inline-flex min-h-11 items-center rounded-lg px-3 text-body-sm font-medium text-foreground hover:bg-surface-hover aria-[current=page]:bg-accent aria-[current=page]:text-primary"
          >
            {L.topNav[key]}
          </AppLink>
        ))}
      </nav>
      <AppLink
        href={L.reportHref}
        linkComponent={linkComponent}
        aria-current={isCurrent(pathname, L.reportHref) ? "page" : undefined}
        className={buttonVariants({ size: "sm" })}
      >
        {L.report}
      </AppLink>
      <ThemeToggle showText />
    </header>
  );
}
