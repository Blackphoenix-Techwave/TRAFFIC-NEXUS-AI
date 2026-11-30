import * as React from "react";
import { cn } from "@/ui/lib/utils";

/** ทั้งแถวเป็น label ≥ 44px สำหรับ Checkbox และ RadioGroupItem (specs/components.md A11y) */
function FieldRow({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="field-row"
      className={cn("flex min-h-11 cursor-pointer items-center gap-3 text-body-sm", className)}
      {...props}
    />
  );
}

export { FieldRow };
