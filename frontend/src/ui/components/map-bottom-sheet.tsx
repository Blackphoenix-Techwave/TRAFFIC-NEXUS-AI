import { ChevronUp } from "lucide-react";
import * as React from "react";
import { Drawer } from "vaul";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";

/**
 * แผงล่างของแผนที่ (DS2): 3 ระดับ 104 / 330 / 610 px ลากที่ handle ได้ และมีปุ่มเดียวสลับระดับ
 * เป็นทางเลือกแทนการลาก (WCAG 2.5.7) ใช้ vaul แบบ modal={false} เพื่อให้แผนที่ยังใช้ได้
 * แผงต้องยึดที่ `top-0`: vaul เลื่อนแผงลงเป็นระยะ (ความสูงหน้าต่าง − ระดับ) ถ้ายึดที่ขอบล่างจะตกต่ำกว่าระดับจริง
 * ระดับที่สูงกว่าหน้าต่างถูกจำกัดเท่าความสูงหน้าต่าง ไม่เช่นนั้น handle และปุ่มจะหลุดขอบบน
 */
const LEVELS_PX = [104, 330, 610];

function subscribeResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}
const windowHeight = () => window.innerHeight;

export function MapBottomSheet({ title, children }: { title: string; children: React.ReactNode }) {
  const height = React.useSyncExternalStore(subscribeResize, windowHeight);
  // จอเตี้ยมากหลายระดับอาจเหลือค่าเดียวกัน จึงตัดตัวซ้ำ (vaul หาระดับจากค่า)
  const snaps = React.useMemo(
    () => [...new Set(LEVELS_PX.map((px) => `${Math.min(px, height)}px`))],
    [height],
  );
  // เก็บเป็นลำดับระดับ ไม่ใช่ค่า px: หมุนจอแล้วยังอยู่ระดับเดิม
  const [level, setLevel] = React.useState(1);
  const idx = Math.min(level, snaps.length - 1);
  const expanded = idx === snaps.length - 1;
  const toggle = () => setLevel(expanded ? 0 : idx + 1);
  const onSnapChange = (next: number | string | null) => {
    const found = snaps.indexOf(next as string);
    if (found >= 0) setLevel(found);
  };
  return (
    <Drawer.Root
      open
      modal={false}
      dismissible={false}
      snapPoints={snaps}
      activeSnapPoint={snaps[idx]}
      setActiveSnapPoint={onSnapChange}
    >
      <Drawer.Portal>
        <Drawer.Content
          aria-describedby={undefined}
          data-testid="map-bottom-sheet"
          className="fixed inset-x-0 top-0 z-(--z-sheet) flex h-full max-h-[610px] flex-col rounded-t-2xl bg-card shadow-sheet outline-none"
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
