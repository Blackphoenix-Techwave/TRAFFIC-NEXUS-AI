import type { MouseEvent, ReactNode } from "react";
import { isKnownPath, navigate } from "./router";
/** ลิงก์ภายในแอป: path ที่มีหน้าแล้วเปลี่ยนหน้าโดยไม่โหลดใหม่ (ข้อมูลในหน่วยความจำยังอยู่) ที่เหลือไม่พาไป */
export function NavLink({
  href,
  children,
  className,
  onClick,
  ...rest
}: {
  href: string;
  children?: ReactNode;
  className?: string;
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    e.preventDefault();
    if (isKnownPath(href)) navigate(href);
  };
  return (
    <a {...rest} href={href} className={className} onClick={handle}>
      {children}
    </a>
  );
}
