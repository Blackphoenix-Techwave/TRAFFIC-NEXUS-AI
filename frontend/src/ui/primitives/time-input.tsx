import * as React from "react";
import { cn } from "@/ui/lib/utils";
import { Input } from "./input";

// TimeInput ห่อ Input (type=time) ตาม DS: ตัวเลขกว้างคงที่
function TimeInput({ className, ...props }: Omit<React.ComponentProps<typeof Input>, "type">) {
  return (
    <Input
      type="time"
      data-slot="time-input"
      className={cn("tabular font-mono", className)}
      {...props}
    />
  );
}

export { TimeInput };
