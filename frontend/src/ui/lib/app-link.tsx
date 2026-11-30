import type { ComponentPropsWithoutRef, ElementType, ReactNode } from "react";
import { resolveHref } from "./resolve-href";

export type LinkComponent = ElementType<{ href: string; children?: ReactNode; className?: string }>;

export interface AppLinkProps extends Omit<ComponentPropsWithoutRef<"a">, "href"> {
  href: string | undefined;
  /** คอมโพเนนต์ลิงก์ของ router ที่ U13 ส่งมา ค่าเริ่มต้นคือ "a" */
  linkComponent?: LinkComponent;
}

/**
 * ลิงก์เดียวที่คอมโพเนนต์ UI ใช้: path ภายในผ่าน linkComponent, URL ภายนอกต้องผ่าน safeUrl
 * และเปิดแท็บใหม่ด้วย rel="noopener noreferrer" ถ้า href ไม่ปลอดภัย แสดงเป็นข้อความธรรมดา (ไม่เป็นลิงก์)
 */
export function AppLink({ href, linkComponent, children, className, ...rest }: AppLinkProps) {
  const resolved = resolveHref(href);
  if (!resolved) {
    return (
      <span data-unsafe-link="true" className={className}>
        {children}
      </span>
    );
  }
  if (resolved.external) {
    return (
      <a
        {...rest}
        href={resolved.href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        {children}
      </a>
    );
  }
  const Comp = (linkComponent ?? "a") as ElementType;
  return (
    <Comp {...rest} href={resolved.href} className={className}>
      {children}
    </Comp>
  );
}
