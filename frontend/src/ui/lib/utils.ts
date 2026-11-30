import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge must know the custom type-scale names from globals.css,
 * otherwise `text-body` (size) and `text-free-text` (colour) are treated as the same group
 * and one of them gets dropped.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        { text: ["micro", "caption", "body-sm", "body", "h3", "h2", "h1", "display", "kpi"] },
      ],
      shadow: [
        {
          shadow: ["xs", "sm", "md", "fab", "sheet", "toast", "dialog", "inset-pressed", "halo-me"],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
