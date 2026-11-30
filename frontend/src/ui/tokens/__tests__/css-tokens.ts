// ตัวช่วยของเทสต์: อ่าน CSS token จริงของแต่ละธีมและคำนวณ contrast (ไม่ใช่โค้ดที่ส่งขึ้น production)
import { readFileSync } from "node:fs";
import path from "node:path";

const TOKENS_DIR = path.resolve(__dirname, "..");

export type Theme = "light" | "dark";
export type TokenMap = Record<string, string>;

function declarations(block: string): TokenMap {
  const out: TokenMap = {};
  // ตัดคอมเมนต์ก่อน แล้วอ่านทีละ `--name: value;`
  const clean = block.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of clean.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

function blockAfter(css: string, selector: RegExp): string {
  const match = selector.exec(css);
  if (!match) return "";
  let i = css.indexOf("{", match.index);
  const start = i + 1;
  let depth = 1;
  i++;
  while (i < css.length && depth > 0) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") depth--;
    i++;
  }
  return css.slice(start, i - 1);
}

export function readCss(file: "globals.css" | "extensions.css"): string {
  return readFileSync(path.join(TOKENS_DIR, file), "utf8");
}

export function loadTokens(theme: Theme): TokenMap {
  const globals = readCss("globals.css");
  const extensions = readCss("extensions.css");
  const map: TokenMap = {
    ...declarations(blockAfter(globals, /^:root\s*\{/m)),
    ...declarations(blockAfter(extensions, /^:root\s*\{/m)),
    // ค่าสถานะ hover/pressed ที่คำนวณใน @theme inline
    ...declarations(blockAfter(globals, /@theme inline\s*\{/)),
  };
  if (theme === "dark") Object.assign(map, declarations(blockAfter(globals, /^\.dark\s*\{/m)));
  return map;
}

export type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

/** แปลงค่า token เป็น RGB: รองรับ #hex, var(--x) และ color-mix(in srgb, A p%, B) */
export function resolveColor(value: string, map: TokenMap, depth = 0): Rgb | null {
  if (depth > 10) return null;
  const v = value.trim();
  if (/^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/i.test(v)) return hexToRgb(v);
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  if (ref) return map[ref[1]] ? resolveColor(map[ref[1]], map, depth + 1) : null;
  const mix = /^color-mix\(in srgb,\s*(.+?)\s+(\d+(?:\.\d+)?)%,\s*(.+)\)$/.exec(v);
  if (mix) {
    const a = resolveColor(mix[1], map, depth + 1);
    const b = resolveColor(mix[3], map, depth + 1);
    if (!a || !b) return null;
    const p = Number(mix[2]) / 100;
    return a.map((c, i) => c * p + b[i] * (1 - p)) as Rgb;
  }
  return null;
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** ชื่อ token สีทั้งหมดที่ประกาศใน globals.css และ extensions.css (ค่าที่แปลงเป็นสีได้) */
export function colorTokenNames(theme: Theme): string[] {
  const map = loadTokens(theme);
  const globals = readCss("globals.css");
  const extensions = readCss("extensions.css");
  const declared = new Set<string>([
    ...Object.keys(declarations(blockAfter(globals, /^:root\s*\{/m))),
    ...Object.keys(declarations(blockAfter(extensions, /^:root\s*\{/m))),
  ]);
  // สีที่คำนวณใน @theme inline (color-mix) เช่น --color-primary-hover
  for (const [name, value] of Object.entries(
    declarations(blockAfter(globals, /@theme inline\s*\{/)),
  )) {
    if (name.startsWith("--color-") && value.startsWith("color-mix(")) declared.add(name);
  }
  return [...declared].filter((n) => resolveColor(map[n], map) !== null).sort();
}
