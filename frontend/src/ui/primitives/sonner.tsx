import { useTheme } from "next-themes";
import { Toaster as Sonner, toast, type ToasterProps } from "sonner";

// Toast ต้องอยู่บนจอ ≥ 6 วินาที (specs/components.md) และสีกลับด้านจากธีม
export const TOAST_MIN_DURATION_MS = 6000;

function Toaster({ duration = TOAST_MIN_DURATION_MS, ...props }: ToasterProps) {
  const { theme = "light" } = useTheme();
  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      duration={Math.max(duration, TOAST_MIN_DURATION_MS)}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast: "!bg-foreground !text-background !shadow-toast !border-border",
          actionButton: "!bg-background !text-foreground",
        },
      }}
      {...props}
    />
  );
}

export { Toaster, toast };
