import type { ReactNode } from "react";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";

const L = UI_STRINGS.layout;

export const SKIP_TARGET_ID = "main";

/** ลิงก์ข้ามไปเนื้อหาหลัก: ซ่อนจนกว่าจะได้โฟกัส ต้องเป็นองค์ประกอบแรกของหน้า (P1) */
export function SkipLink({ targetId = SKIP_TARGET_ID }: { targetId?: string }) {
  return (
    <a
      href={`#${targetId}`}
      className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-3 focus:text-body-sm focus:font-semibold focus:text-primary focus:shadow-md"
    >
      {L.skipToMain}
    </a>
  );
}

export interface SidePanelProps {
  /** ชื่อ landmark (complementary) */
  label?: string;
  /** มี = แสดงลิงก์ข้ามไปเนื้อหาหลักเป็นรายการโฟกัสแรกในแผง */
  skipLink?: boolean;
  children: ReactNode;
  className?: string;
}

/** แผงข้างของเดสก์ท็อป กว้าง 400px (P1) เลื่อนในตัว */
export function SidePanel({
  label = L.sidePanel,
  skipLink = false,
  children,
  className,
}: SidePanelProps) {
  return (
    <aside
      aria-label={label}
      className={cn(
        "flex w-[400px] shrink-0 flex-col gap-4 overflow-y-auto border-r bg-card p-4",
        className,
      )}
    >
      {skipLink ? <SkipLink /> : null}
      {children}
    </aside>
  );
}
