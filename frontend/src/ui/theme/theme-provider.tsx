import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ReactNode } from "react";

// FR5.6: โทนสว่างเป็นค่าเริ่มต้น; localStorage ถูกเขียนที่คีย์ tn-theme คีย์เดียว (NFR5.2)
export const THEME_STORAGE_KEY = "tn-theme";

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="light"
      storageKey={THEME_STORAGE_KEY}
      enableSystem={false}
    >
      {children}
    </NextThemesProvider>
  );
}
