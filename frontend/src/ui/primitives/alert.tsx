import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/ui/lib/utils";

// shadcn/ui Alert (new-york) ปรับเป็น 4 variant ตาม specs/components.md: info, success, warning, error
const alertVariants = cva(
  "relative flex w-full items-start gap-3 rounded-lg border p-4 text-body-sm [&>svg]:mt-0.5 [&>svg]:size-5 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        info: "border-primary bg-accent text-accent-foreground",
        success: "border-free bg-free-bg text-free-text",
        warning: "border-heavy bg-heavy-bg text-heavy-ink",
        error: "border-jam bg-jam-bg text-jam-text",
      },
    },
    defaultVariants: { variant: "info" },
  },
);

export type AlertVariant = NonNullable<VariantProps<typeof alertVariants>["variant"]>;

function Alert({
  className,
  variant = "info",
  role,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  // error ใช้ role=alert (ประกาศทันที) ที่เหลือ role=status
  const resolvedRole = role ?? (variant === "error" ? "alert" : "status");
  return (
    <div
      data-slot="alert"
      data-variant={variant}
      role={resolvedRole}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-title" className={cn("font-semibold", className)} {...props} />;
}

function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-description" className={cn("text-body-sm", className)} {...props} />;
}

export { Alert, AlertDescription, AlertTitle, alertVariants };
