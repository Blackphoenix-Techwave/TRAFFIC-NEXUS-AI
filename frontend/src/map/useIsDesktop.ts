import { useSyncExternalStore } from "react";

/** ตรงกับ breakpoint `lg` ของ Tailwind */
const DESKTOP_QUERY = "(min-width: 1024px)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(DESKTOP_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const isDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;

export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, isDesktop);
}
