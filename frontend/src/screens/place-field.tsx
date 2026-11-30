import { useState } from "react";
import { ErrorText } from "@/ui/components/display-parts";
import { SearchResultRow } from "@/ui/components/lists";
import { SearchField } from "@/ui/components/navigation-parts";
import { Button } from "@/ui/primitives/button";
import { SCREEN_STRINGS } from "./strings";
import type { Endpoint } from "./trip-types";
import { usePlaceSearch } from "./use-place-search";

const T = SCREEN_STRINGS.trip;

/** ช่องเลือกสถานที่จาก POST /search (ใช้ในฟอร์มคำขอทดสอบ) พิกัดอยู่ในหน่วยความจำเท่านั้น */
export function PlaceField({
  label,
  placeholder,
  value,
  onChange,
  changeText,
}: {
  label: string;
  placeholder?: string;
  value: Endpoint | null;
  onChange: (v: Endpoint | null) => void;
  changeText: string;
}) {
  const [text, setText] = useState("");
  const search = usePlaceSearch(value ? "" : text);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border bg-card p-3">
        <span className="flex min-w-0 flex-col">
          <span className="text-caption text-subtle-foreground">{label}</span>
          <span className="font-semibold">{value.label}</span>
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`${changeText}${label}`}
          onClick={() => {
            setText("");
            onChange(null);
          }}
        >
          {changeText}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <SearchField label={label} value={text} placeholder={placeholder} onChange={setText} />
      <div aria-live="polite">
        {search.status === "loading" ? (
          <p className="text-caption text-subtle-foreground">{T.searching}</p>
        ) : null}
        {search.status === "error" ? <ErrorText>{T.error.searchFailed}</ErrorText> : null}
        {search.status === "done" && search.places.length === 0 ? (
          <p className="text-caption text-subtle-foreground">{T.noResults}</p>
        ) : null}
      </div>
      {search.status === "done" && search.places.length > 0 ? (
        <ul aria-label={`${SCREEN_STRINGS.search.resultsLabel} ${label}`} className="flex flex-col gap-2">
          {search.places.map((p) => (
            <li key={p.id}>
              <SearchResultRow
                name={p.name}
                address={p.nameEn ?? undefined}
                onSelect={() => onChange({ label: p.name, lonlat: p.lonlat })}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
