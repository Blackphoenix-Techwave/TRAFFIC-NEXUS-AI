import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// สแกนซอร์ส src/ui/** (ไม่รวมเทสต์) หารูปแบบที่ DS, NFR4.1, NFR5.2 และ NFR12.1 ห้ามไว้
const UI_ROOT = path.resolve(__dirname, "..");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "__tests__" || name === "fonts" || name === "source") continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

interface Rule {
  id: string;
  test: (line: string, file: string) => boolean;
}

const inTheme = (file: string) => file.split(path.sep).join("/").includes("/ui/theme/");

export const RULES: Rule[] = [
  { id: "hex-color", test: (l) => /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/.test(l) },
  { id: "rgb()", test: (l) => /\brgba?\(/.test(l) },
  { id: "focus-visible:ring-", test: (l) => /focus-visible:ring-/.test(l) },
  { id: "hover:bg-primary/90", test: (l) => /hover:bg-primary\/90/.test(l) },
  { id: "leading-none", test: (l) => /leading-none/.test(l) },
  { id: "navigator.geolocation", test: (l) => /navigator\.geolocation/.test(l) },
  { id: "innerHTML", test: (l) => /innerHTML|insertAdjacentHTML|outerHTML/.test(l) },
  {
    id: "storage",
    test: (l, f) =>
      !inTheme(f) && /\b(localStorage|sessionStorage|indexedDB)\b|document\.cookie/.test(l),
  },
  {
    id: "import.meta.env",
    test: (l) => {
      for (const m of l.matchAll(/import\.meta\.env\.(\w+)/g)) {
        if (m[1] !== "DEV" && !m[1].startsWith("VITE_PUBLIC_")) return true;
      }
      return false;
    },
  },
  { id: "secret-key", test: (l) => /\b(?:key|token)\s*=\s*["'`][^"'`]{8,}["'`]/i.test(l) },
  { id: "sk-/AKIA", test: (l) => /\bsk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{12,}/.test(l) },
  {
    id: "long-secret-near-key",
    test: (l) => /\b(key|token)\b/i.test(l) && /["'`][A-Fa-f0-9+/=]{32,}["'`]/.test(l),
  },
];

export function scan(text: string, file: string): string[] {
  const hits: string[] = [];
  text.split("\n").forEach((line, i) => {
    for (const r of RULES)
      if (r.test(line, file)) hits.push(`${r.id} @ ${path.relative(UI_ROOT, file)}:${i + 1}`);
  });
  return hits;
}

describe("ui-guards: สแกน src/ui/**", () => {
  const files = walk(UI_ROOT);

  it("พบไฟล์ให้สแกน", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it("ไม่พบรูปแบบต้องห้ามในซอร์ส", () => {
    const hits = files.flatMap((f) => scan(readFileSync(f, "utf8"), f));
    expect(hits).toEqual([]);
  });
});

describe("ui-guards: ตัวสแกนจับของจริง", () => {
  const f = path.join(UI_ROOT, "components", "x.tsx");
  it.each([
    ['const c = "#0E7490"', "hex-color"],
    ["color: rgb(1,2,3)", "rgb()"],
    ['className="focus-visible:ring-2"', "focus-visible:ring-"],
    ['className="hover:bg-primary/90"', "hover:bg-primary/90"],
    ['className="leading-none"', "leading-none"],
    ["navigator.geolocation.getCurrentPosition()", "navigator.geolocation"],
    ["el.innerHTML = x", "innerHTML"],
    ['localStorage.setItem("a","b")', "storage"],
    ["const a = import.meta.env.VITE_SECRET", "import.meta.env"],
    ['const url = "x"; const key="abcdefghijkl"', "secret-key"],
  ])("จับ %s", (line, id) => {
    expect(scan(line, f).some((h) => h.startsWith(id))).toBe(true);
  });

  it("ยอม import.meta.env.DEV และ localStorage ใน ui/theme/", () => {
    expect(scan("if (import.meta.env.DEV) {}", f)).toEqual([]);
    expect(scan('localStorage.getItem("tn-theme")', path.join(UI_ROOT, "theme", "t.tsx"))).toEqual(
      [],
    );
  });
});
