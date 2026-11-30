import type { ReactNode } from "react";
import { cn } from "@/ui/lib/utils";
import { SKIP_TARGET_ID, SkipLink } from "./side-panel";

// AGENTS.md ของ DS ข้อ 3: โค้ดจริงใช้ w-full h-dvh และ main เลื่อนในตัว ส่วน header กับ tab bar คงที่
const ROOT = "flex h-dvh w-full flex-col bg-background text-foreground";

export interface MapLayoutProps {
  header: ReactNode;
  /** ช่องค้นหาใต้ header (A1) */
  search?: ReactNode;
  tabBar: ReactNode;
  /** แผนที่และแผงล่าง (MapBottomSheet) อยู่ใน main */
  children: ReactNode;
  className?: string;
}

/** ผังหน้าแผนที่มือถือ: Header + SearchField + Map + MapBottomSheet + TabBar */
export function MapLayout({ header, search, tabBar, children, className }: MapLayoutProps) {
  return (
    <div className={cn(ROOT, className)} data-layout="map">
      {header}
      {search ? <div className="shrink-0 px-4 py-2">{search}</div> : null}
      <main
        id={SKIP_TARGET_ID}
        tabIndex={-1}
        className="relative isolate min-h-0 flex-1 overflow-hidden outline-none"
      >
        {children}
      </main>
      {tabBar}
    </div>
  );
}

export interface PageLayoutProps {
  header: ReactNode;
  /** ไม่ส่ง = หน้าที่ไม่มีแถบเมนูล่าง (เช่น ขั้นตอนแจ้งเหตุ) */
  tabBar?: ReactNode;
  /** เช่น AttributionBar */
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** ผังหน้าทั่วไปมือถือ: header คงที่, main เลื่อนในตัว, tab bar คงที่ */
export function PageLayout({ header, tabBar, footer, children, className }: PageLayoutProps) {
  return (
    <div className={cn(ROOT, className)} data-layout="page">
      {header}
      <main
        id={SKIP_TARGET_ID}
        tabIndex={-1}
        className="min-h-0 flex-1 overflow-y-auto outline-none"
      >
        {children}
      </main>
      {footer}
      {tabBar}
    </div>
  );
}

export interface DesktopLayoutProps {
  topBar: ReactNode;
  /** SidePanel (กว้าง 400px) */
  sidePanel: ReactNode;
  /** แผนที่ ใช้พื้นที่ที่เหลือ */
  children: ReactNode;
  className?: string;
}

/** ผังเดสก์ท็อป ≥ 1024px: SkipLink → TopBar → main (SidePanel + แผนที่) ตามลำดับใน P1 */
export function DesktopLayout({ topBar, sidePanel, children, className }: DesktopLayoutProps) {
  return (
    <div className={cn(ROOT, "relative", className)} data-layout="desktop">
      <SkipLink />
      {topBar}
      <main id={SKIP_TARGET_ID} tabIndex={-1} className="flex min-h-0 flex-1 outline-none">
        {sidePanel}
        <div className="relative min-w-0 flex-1">{children}</div>
      </main>
    </div>
  );
}
