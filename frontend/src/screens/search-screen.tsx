import { MapPin } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/ui/components/display-parts";
import { SearchResultRow } from "@/ui/components/lists";
import { SearchField } from "@/ui/components/navigation-parts";
import { Header } from "@/ui/layout/header";
import { PageLayout } from "@/ui/layout/layouts";
import { TabBar } from "@/ui/layout/tab-bar";
import { AppLink } from "@/ui/lib/app-link";
import { NavLink } from "./nav-link";
import { SCREEN_STRINGS } from "./strings";
import type { Place } from "./trip-types";
import { SEARCH_MIN_CHARS, usePlaceSearch } from "./use-place-search";
const S = SCREEN_STRINGS.search;
export const SEARCH_PATH = "/search";
export interface SearchScreenProps {
  /** แตะผลลัพธ์: ผู้เรียกพาไป /route (ตาม navigation.md) พร้อมสถานที่ที่เลือก */
  onSelect: (place: Place) => void;
}
/**
 * D2 · ค้นหาปลายทาง (`/search`) ตาม specs/screens/D2-Search.md
 * ผลค้นหามาจาก POST /search เท่านั้น
 * ยังไม่มี: ที่ประจำ (บ้าน/ที่ทำงาน) ค้นหาล่าสุด และสถานะจราจรของปลายทางในแต่ละผล เพราะสัญญา API ไม่มีข้อมูลเหล่านี้
 * และกติกาห้ามเก็บพิกัดในเครื่อง
 */
export function SearchScreen({ onSelect }: SearchScreenProps) {
  const [query, setQuery] = useState("");
  const search = usePlaceSearch(query);
  const typed = query.trim().length >= SEARCH_MIN_CHARS;
  return (
    <PageLayout
      header={<Header title={S.title} backHref="/route" pathname={SEARCH_PATH} linkComponent={NavLink} />}
      tabBar={<TabBar pathname={SEARCH_PATH} linkComponent={NavLink} />}
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
        <SearchField
          label={S.fieldLabel}
          value={query}
          placeholder={S.placeholder}
          onChange={setQuery}
        />
        <AppLink
          href="/"
          linkComponent={NavLink}
          className="flex min-h-12 items-center gap-3 rounded-lg border bg-card px-3 text-body hover:bg-surface-hover"
        >
          <MapPin aria-hidden="true" className="size-5 text-subtle-foreground" />
          {S.pickOnMap}
        </AppLink>
        <div aria-live="polite">
          {!typed ? <p className="text-body-sm text-muted-foreground">{S.hint}</p> : null}
          {typed && search.status === "loading" ? (
            <p className="text-body-sm text-muted-foreground">{S.searching}</p>
          ) : null}
          {typed && search.status === "error" ? <ErrorText>{S.failed}</ErrorText> : null}
          {typed && search.status === "done" && search.places.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">{S.noResults}</p>
          ) : null}
        </div>
        {typed && search.status === "done" && search.places.length > 0 ? (
          <section aria-label={S.resultsLabel}>
            <ul className="flex flex-col gap-2">
              {search.places.map((p) => (
                <li key={p.id}>
                  <SearchResultRow name={p.name} address={p.nameEn ?? undefined} onSelect={() => onSelect(p)} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </PageLayout>
  );
}
