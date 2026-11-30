import type { ReactNode } from "react";
/** UX1 ยังไม่มี router: ลิงก์เมนูไม่พาไปหน้าอื่น (จะเปลี่ยนเป็น router ใน UX2) */
export function NoNavLink({
  href,
  children,
  className,
  ...rest
}: {
  href: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <a {...rest} href={href} className={className} onClick={(e) => e.preventDefault()}>
      {children}
    </a>
  );
}
