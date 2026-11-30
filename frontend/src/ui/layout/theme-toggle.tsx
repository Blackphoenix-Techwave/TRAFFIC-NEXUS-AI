import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";

const L = UI_STRINGS.layout;

/** ปุ่มสลับธีมสว่าง/มืด: ชื่อปุ่มบอกธีมที่จะเปลี่ยนไป (ตาม accessibility tree ของ A1 และ P1) */
export function ThemeToggle({ showText = false }: { showText?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  return (
    <Button
      type="button"
      variant="ghost"
      size={showText ? "sm" : "icon"}
      aria-label={dark ? L.themeToLight : L.themeToDark}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
      {showText ? <span>{dark ? L.themeLightText : L.themeDarkText}</span> : null}
    </Button>
  );
}
