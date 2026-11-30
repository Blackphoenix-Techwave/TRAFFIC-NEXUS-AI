import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/ui/lib/utils";

/**
 * สถานะจราจรและการยืนยัน = สี + สัญลักษณ์ + ข้อความ (WCAG 1.4.1) สัญลักษณ์ aria-hidden ข้อความอ่านได้
 * ไม่ใช่ป้ายสถานะข้อมูล (นั่นคือ DataStatusBadge)
 */
const SYMBOL = {
  free: "●",
  heavy: "▲",
  jam: "■",
  pending: "◆",
  verified: "●",
  official: "●",
  resolved: "✓",
  maybe: "▲",
} as const;

const statusBadgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-caption font-semibold",
  {
    variants: {
      status: {
        free: "border-free-text bg-free-bg text-free-text",
        verified: "border-free-text bg-free-bg text-free-text",
        heavy: "border-heavy bg-heavy-bg text-heavy-ink",
        maybe: "border-heavy bg-heavy-bg text-heavy-ink",
        jam: "border-jam bg-card text-jam-text",
        pending: "border-sim bg-transparent text-sim",
        official: "border-primary bg-accent text-primary",
        resolved: "border-input bg-transparent text-subtle-foreground",
      },
    },
    defaultVariants: { status: "free" },
  },
);

type Status = NonNullable<VariantProps<typeof statusBadgeVariants>["status"]>;

function StatusBadge({
  status = "free",
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { status?: Status }) {
  return (
    <span
      data-slot="status-badge"
      data-status-kind={status}
      className={cn(statusBadgeVariants({ status }), className)}
      {...props}
    >
      <span aria-hidden="true">{SYMBOL[status]}</span>
      {children}
    </span>
  );
}

export { StatusBadge, statusBadgeVariants };
export type { Status };
