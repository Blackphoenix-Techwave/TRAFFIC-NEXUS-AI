import * as React from "react";
import { cn } from "@/ui/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "min-h-24 w-full rounded-lg border border-input bg-card px-3 py-2 text-body text-foreground transition-colors placeholder:text-muted-foreground hover:border-subtle-foreground disabled:cursor-not-allowed disabled:border-border disabled:bg-background disabled:text-muted-foreground aria-invalid:border-jam",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
