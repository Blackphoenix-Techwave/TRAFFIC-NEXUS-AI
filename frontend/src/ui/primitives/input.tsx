import * as React from "react";
import { cn } from "@/ui/lib/utils";

// h-12 text-body ตาม DS; invalid ผ่าน aria-invalid
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-12 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-body text-foreground transition-colors placeholder:text-muted-foreground hover:border-subtle-foreground disabled:cursor-not-allowed disabled:border-border disabled:bg-background disabled:text-muted-foreground aria-invalid:border-jam",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
