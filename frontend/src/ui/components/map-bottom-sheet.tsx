import { ChevronUp } from "lucide-react";
import * as React from "react";
import { Drawer } from "vaul";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";

/**
 * แผงล่างของแผนที่ (DS2): 3 ระดับ 104 / 330 / 610 px ลากที่ handle ได้ และมีปุ่มเดียวสลับระดับ
 * เป็นทางเลือกแทนการลาก (WCAG 2.5.7) ใช้ vaul แบบ modal={false} เพื่อให้แผนที่ยังใช้ได้
 */
const SNAPS = ["104px", "330px", "610px"] as const;

export function MapBottomSheet({ title, children }: { title: string; children: React.ReactNode }) {
  const [snap, setSnap] = React.useState<number | string | null>(SNAPS[1]);
  const idx = SNAPS.indexOf(snap as (typeof SNAPS)[number]);
  const expanded = idx === SNAPS.length - 1;
  const toggle = () => setSnap(expanded ? SNAPS[0] : SNAPS[Math.min(idx + 1, SNAPS.length - 1)]);
  return (
    <Drawer.Root
      open
      modal={false}
      dismissible={false}
      snapPoints={[...SNAPS]}
      activeSnapPoint={snap}
      setActiveSnapPoint={setSnap}
    >
      <Drawer.Portal>
        <Drawer.Content
          aria-describedby={undefined}
          data-testid="map-bottom-sheet"
          className="fixed inset-x-0 bottom-0 z-(--z-sheet) flex h-full max-h-[610px] flex-col rounded-t-2xl bg-card shadow-sheet outline-none"
        >
          <div className="relative flex h-10 items-center justify-center">
            <Drawer.Handle className="!h-1.5 !w-11 !bg-input" />
            <button
              type="button"
              onClick={toggle}
              aria-expanded={expanded}
              aria-label={
                expanded ? UI_STRINGS.bottomSheet.collapse : UI_STRINGS.bottomSheet.expand
              }
              className="absolute right-3 top-0 flex size-11 items-center justify-center rounded-md border text-subtle-foreground hover:bg-surface-hover"
            >
              <ChevronUp
                aria-hidden="true"
                className={cn("size-5 transition-transform", expanded && "rotate-180")}
              />
            </button>
          </div>
          <Drawer.Title className="px-4 text-h2 font-bold">{title}</Drawer.Title>
          <div
            className={cn(
              "flex-1 overscroll-contain px-4 pb-5",
              expanded ? "overflow-y-auto" : "overflow-hidden",
            )}
          >
            {children}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
