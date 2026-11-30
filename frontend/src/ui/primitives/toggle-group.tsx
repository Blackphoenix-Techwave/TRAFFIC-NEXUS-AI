import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import * as React from "react";
import { cn } from "@/ui/lib/utils";

// ToggleGroup (Segmented): item h-11, on = bg-primary text-primary-foreground
function ToggleGroup({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root>) {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      className={cn(
        "inline-flex w-fit items-stretch overflow-hidden rounded-lg border border-input bg-card",
        className,
      )}
      {...props}
    />
  );
}

function ToggleGroupItem({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      className={cn(
        "inline-flex h-11 min-w-11 items-center justify-center gap-2 whitespace-nowrap px-4 text-body-sm font-medium text-foreground transition-colors hover:bg-surface-hover disabled:pointer-events-none disabled:text-muted-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground [&:not(:first-child)]:border-l [&:not(:first-child)]:border-input",
        className,
      )}
      {...props}
    />
  );
}

export { ToggleGroup, ToggleGroupItem };
