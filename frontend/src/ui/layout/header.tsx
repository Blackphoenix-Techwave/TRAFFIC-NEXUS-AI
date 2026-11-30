import { Bell, User } from "lucide-react";
import { BackLink } from "@/ui/components/navigation-parts";
import { AppLink, type LinkComponent } from "@/ui/lib/app-link";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";
import { isCurrent } from "./is-current";
import { ThemeToggle } from "./theme-toggle";

const L = UI_STRINGS.layout;

export interface HeaderProps {
  /** ชื่อหน้า (h1) ค่าเริ่มต้นคือชื่อแอป */
  title?: string;
  /** มี = แสดงลิงก์ย้อนกลับก่อนชื่อหน้า */
  backHref?: string;
  /** จำนวนการแจ้งเตือนใหม่ (0 = ไม่มีจุดและชื่อลิงก์ไม่บอกจำนวน) */
  unreadCount?: number;
  notificationsHref?: string;
  profileHref?: string;
  pathname: string;
  linkComponent?: LinkComponent;
  className?: string;
}

const iconLink =
  "relative inline-flex size-11 items-center justify-center rounded-lg text-foreground hover:bg-surface-hover aria-[current=page]:text-primary";

/** หัวหน้าจอมือถือ: ชื่อหน้า, กระดิ่ง, โปรไฟล์, ปุ่มธีม (A1-PublicMap) */
export function Header({
  title = L.appName,
  backHref,
  unreadCount = 0,
  notificationsHref = "/notifications",
  profileHref = "/me",
  pathname,
  linkComponent,
  className,
}: HeaderProps) {
  const unread = Number.isFinite(unreadCount) ? Math.max(0, Math.floor(unreadCount)) : 0;
  const bellName =
    unread > 0
      ? `${L.notifications} ${L.notificationsNewPrefix} ${unread} ${L.notificationsNewSuffix}`
      : L.notifications;
  return (
    <header
      className={cn("flex min-h-14 shrink-0 items-center gap-1 border-b bg-card px-3", className)}
    >
      {backHref ? (
        <BackLink href={backHref} label={L.back} linkComponent={linkComponent}>
          {L.back}
        </BackLink>
      ) : null}
      <h1 className="min-w-0 flex-1 truncate text-h2 font-semibold">{title}</h1>
      <AppLink
        href={notificationsHref}
        linkComponent={linkComponent}
        aria-label={bellName}
        aria-current={isCurrent(pathname, notificationsHref) ? "page" : undefined}
        className={iconLink}
      >
        <Bell aria-hidden="true" className="size-6" />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            data-testid="unread-dot"
            className="absolute top-2 right-2 size-2.5 rounded-full bg-destructive"
          />
        ) : null}
      </AppLink>
      <AppLink
        href={profileHref}
        linkComponent={linkComponent}
        aria-label={L.profile}
        aria-current={isCurrent(pathname, profileHref) ? "page" : undefined}
        className={iconLink}
      >
        <User aria-hidden="true" className="size-6" />
      </AppLink>
      <ThemeToggle />
    </header>
  );
}
