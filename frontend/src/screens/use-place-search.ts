import { useEffect, useState } from "react";
import { searchPlaces } from "./trip-api";
import type { Place } from "./trip-types";
export const SEARCH_DEBOUNCE_MS = 300;
export const SEARCH_MIN_CHARS = 2;
export type SearchState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; places: Place[] }
  | { status: "error" };
/** ค้นหาสถานที่แบบหน่วงเวลา: ยกเลิกคำขอเก่าเมื่อพิมพ์ใหม่ query ว่างหรือสั้นไปคือ idle */
export function usePlaceSearch(query: string, search: typeof searchPlaces = searchPlaces): SearchState {
  const [state, setState] = useState<SearchState>({ status: "idle" });
  useEffect(() => {
    const q = query.trim();
    if (q.length < SEARCH_MIN_CHARS) {
      setState({ status: "idle" });
      return;
    }
    setState({ status: "loading" });
    const controller = new AbortController();
    const timer = setTimeout(() => {
      search(q, controller.signal)
        .then((places) => setState({ status: "done", places }))
        .catch((e: unknown) => {
          if (e instanceof DOMException && e.name === "AbortError") return;
          setState({ status: "error" });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, search]);
  return state;
}
