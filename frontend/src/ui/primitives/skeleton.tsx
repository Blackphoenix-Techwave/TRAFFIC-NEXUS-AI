import * as React from "react";
import { cn } from "@/ui/lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-md bg-surface-hover motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
