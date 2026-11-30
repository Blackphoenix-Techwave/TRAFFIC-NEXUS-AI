import { Switch as SwitchPrimitive } from "radix-ui";
import * as React from "react";
import { cn } from "@/ui/lib/utils";

/** คัดลอกจาก dev-kit: ขนาด 52x32 ตาม DS (ค่าตั้งต้นของ shadcn เล็กเกินไปสำหรับสัมผัส) */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer inline-flex h-8 w-13 shrink-0 items-center rounded-full border-2 border-input bg-background p-0.5 transition-colors hover:border-subtle-foreground disabled:cursor-not-allowed disabled:opacity-45 data-[state=checked]:border-primary data-[state=checked]:bg-primary",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-5.5 rounded-full bg-input transition-transform data-[state=checked]:translate-x-5 data-[state=checked]:bg-primary-foreground" />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
