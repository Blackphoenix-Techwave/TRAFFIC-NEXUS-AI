import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import * as React from "react";
import { cn } from "@/ui/lib/utils";

// คัดลอกจาก dev-kit/components/ui/button.tsx: ปรับ import และไม่ใส่ class วงโฟกัสรายตัว (โฟกัสใช้ :focus-visible ส่วนกลาง)
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border font-semibold transition-[background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:pointer-events-none disabled:border-border disabled:bg-background disabled:text-muted-foreground aria-busy:cursor-progress [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        default:
          "border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover active:bg-primary-pressed",
        outline:
          "border-input bg-card text-foreground hover:border-subtle-foreground hover:bg-surface-hover active:bg-surface-pressed",
        ghost: "border-transparent bg-transparent text-foreground hover:bg-surface-hover",
        back: "-ml-2 h-11 border-transparent bg-transparent px-2 text-primary hover:bg-accent active:shadow-inset-pressed",
        destructive:
          "border-destructive bg-destructive text-destructive-foreground hover:border-jam-text hover:bg-jam-text",
        "destructive-outline": "border-jam bg-card text-jam-text hover:bg-jam-bg",
        "vote-yes": "border-free bg-card text-free-text hover:bg-free-bg",
        "vote-no": "border-jam bg-card text-jam-text hover:bg-jam-bg",
        link: "h-auto border-transparent px-0 text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-12 px-4 text-body",
        sm: "h-11 px-3.5 text-body-sm",
        icon: "size-11",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    loading?: boolean;
    loadingText?: string;
  };

// React 18 ไม่ส่ง ref ให้ function component จึงใช้ forwardRef: Radix asChild (Trigger, Tooltip) ต้องใช้ ref ของปุ่ม
const Button = React.forwardRef<HTMLButtonElement, Omit<ButtonProps, "ref">>(function Button(
  { className, variant, size, asChild = false, loading = false, loadingText, children, ...props },
  ref,
) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      ref={ref}
      data-slot="button"
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {loading ? (
        <>
          <span
            aria-hidden="true"
            className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
          />
          {loadingText ?? children}
        </>
      ) : (
        children
      )}
    </Comp>
  );
});

export { Button, buttonVariants };
export type { ButtonProps };
