import { ChevronLeft, Search } from "lucide-react";
import type { ReactNode } from "react";
import { AppLink, type LinkComponent } from "@/ui/lib/app-link";
import { cn } from "@/ui/lib/utils";
import { Button, type ButtonProps } from "@/ui/primitives/button";
import { Input } from "@/ui/primitives/input";
import { UI_STRINGS } from "@/ui/strings.th";

/** ลิงก์ย้อนกลับ: ข้อความที่เห็น (children) และชื่อสำหรับ screen reader (label) */
export function BackLink({
  href,
  label,
  children,
  linkComponent,
}: {
  href: string;
  label: string;
  children: ReactNode;
  linkComponent?: LinkComponent;
}) {
  return (
    <AppLink
      href={href}
      linkComponent={linkComponent}
      aria-label={label}
      className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-body font-semibold text-primary hover:bg-accent"
    >
      <ChevronLeft aria-hidden="true" className="size-5" />
      {children}
    </AppLink>
  );
}

/** ปุ่มข้อความ (variant link) พื้นที่กด ≥ 44px */
export function TextButton({ className, ...props }: Omit<ButtonProps, "variant" | "size">) {
  return <Button type="button" variant="link" className={cn("min-h-11", className)} {...props} />;
}

/** ช่องค้นหา: มี href = ลิงก์หน้าตาเหมือนช่อง (A1) ไม่มี href = ช่องกรอก (D2) */
export function SearchField({
  label = UI_STRINGS.search.label,
  value,
  onChange,
  placeholder,
  href,
  linkComponent,
}: {
  label?: string;
  value?: string;
  onChange?: (v: string) => void;
  placeholder?: string;
  href?: string;
  linkComponent?: LinkComponent;
}) {
  if (href !== undefined) {
    return (
      <AppLink
        href={href}
        linkComponent={linkComponent}
        className="flex h-12 items-center gap-2 rounded-lg border border-input bg-card px-3 text-body text-subtle-foreground shadow-sm"
      >
        <Search aria-hidden="true" className="size-5" />
        {label}
      </AppLink>
    );
  }
  return (
    <label className="flex flex-col gap-1 text-body-sm font-medium">
      {label}
      <Input
        type="search"
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) => onChange?.(e.target.value)}
      />
    </label>
  );
}

/** ปุ่มหลักท้ายหน้า (D9): ลิงก์ถ้ามี href ไม่เช่นนั้นเป็นปุ่ม */
export function FooterCTA({
  children,
  href,
  onClick,
  linkComponent,
}: {
  children: ReactNode;
  href?: string;
  onClick?: () => void;
  linkComponent?: LinkComponent;
}) {
  return (
    <div className="sticky bottom-0 border-t bg-card p-4">
      {href !== undefined ? (
        <AppLink
          href={href}
          linkComponent={linkComponent}
          className="flex h-12 w-full items-center justify-center rounded-lg bg-primary text-body font-semibold text-primary-foreground"
        >
          {children}
        </AppLink>
      ) : (
        <Button className="w-full" onClick={onClick}>
          {children}
        </Button>
      )}
    </div>
  );
}
