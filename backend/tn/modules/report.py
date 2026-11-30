"""Report module: run result -> Markdown or self-contained HTML (Thai). Stdlib only.

Always prints the labels (SIMULATED / DEMO DATA), run id/config hash, seeds, formula, warnings and limits.
It states the ranking, it does not recommend executing anything: this system is advisory and controls nothing.
"""
from __future__ import annotations

import html

LIMITS_TH = [
    "ผลทั้งหมดเป็นผลจำลอง (SIMULATED) ไม่ใช่การพยากรณ์ที่สอบเทียบกับถนนจริง",
    "ไม่มีการควบคุมสัญญาณไฟและไม่ได้ส่งคำแนะนำไปยังผู้ขับขี่ ผลนี้เป็นข้อมูลประกอบการตัดสินใจของผู้ใช้เท่านั้น",
    "สัดส่วนผู้ทำตามคำแนะนำ (adoption rate) เป็นสมมติฐานที่ผู้ใช้ตั้ง ไม่ใช่ค่าที่วัดได้",
]


def _rows(run):
    return sorted(run["plans"], key=lambda r: (r["rank"] is None, r["rank"] or 0, r["planId"]))


def _f(v, d=0):
    return "-" if v is None else f"{v:,.{d}f}"


def to_markdown(run: dict, top: int | None = None) -> str:
    rows = _rows(run)
    shown = rows[:top] if top else rows
    ref = run["referenceMetrics"]
    L = [f"# รายงานผลจำลอง {run['id']}", "",
         f"**ป้าย:** {' · '.join(run['labels'])}  ",
         f"**scenario:** {run['scenarioId']} · **incident:** {run['incidentId']} · **network:** {run['networkVersion']}  ",
         f"**seeds:** {run['seeds']} · **model:** {run['modelMetadata']['version']} · **simulator:** {run['simulatorVersion']} · **config hash:** `{run['configHash'][:16]}`", "",
         "## ลำดับแผน (คะแนนต่ำ = ดี)", "",
         "| อันดับ | แผน | คะแนน | ดีเลย์รวม (วินาที) | คิวสูงสุด (คัน) | สัดส่วนเวลาบนถนนชุมชน |", "|---:|---|---:|---:|---:|---:|"]
    for r in shown:
        m = r["metrics"]
        L.append(f"| {r['rank'] or '-'} | {r['planId']} | {_f(r['score'], 3) if r['score'] is not None else 'INVALID'} | "
                 f"{_f(m['totalVehicleDelaySeconds'])} | {_f(m['maxQueueVehicles'], 1)} | {m['spilloverIndex'] * 100:.1f}% |")
    L += ["", f"อ้างอิง `{run['referencePlanId']}`: ดีเลย์รวม {_f(ref['totalVehicleDelaySeconds'])} วินาที · คิวสูงสุด {_f(ref['maxQueueVehicles'], 1)} คัน", ""]
    best = next((r for r in rows if r["rank"] == 1), None)
    if best:
        L += [f"## แผนอันดับ 1: {best['planId']}", ""] + [f"- {e['text_th']}" for e in best["explanation"]] + [""]
        if best["warnings"]:
            L += ["**คำเตือนของแผนนี้:**"] + [f"- {w}" for w in best["warnings"]] + [""]
    L += ["## สูตรคะแนน", "",
          "คะแนน = " + " + ".join(f"{w:g}×{k}" for k, w in run["objectiveWeights"].items()),
          f"(normalize ด้วยแผนอ้างอิง; พื้น {run['normalisationFloors']})", ""]
    if run["warnings"]:
        L += ["## คำเตือนระดับ run", ""] + [f"- {w}" for w in run["warnings"]] + [""]
    L += ["## ข้อจำกัด", ""] + [f"- {x}" for x in LIMITS_TH]
    return "\n".join(L) + "\n"


def to_html(run: dict, top: int | None = None) -> str:
    rows = _rows(run)
    shown = rows[:top] if top else rows
    mx = max((r["metrics"]["totalVehicleDelaySeconds"] for r in rows), default=1) or 1
    e = html.escape
    tr = []
    for r in shown:
        m = r["metrics"]
        w = 100 * m["totalVehicleDelaySeconds"] / mx
        tr.append(f"<tr><td>{r['rank'] or '-'}</td><td>{e(r['planId'])}</td><td>{_f(r['score'], 3) if r['score'] is not None else 'INVALID'}</td>"
                  f"<td><div class=bar style='width:{w:.0f}%'></div>{_f(m['totalVehicleDelaySeconds'])}</td>"
                  f"<td>{_f(m['maxQueueVehicles'], 1)}</td><td>{m['spilloverIndex'] * 100:.1f}%</td></tr>")
    best = next((r for r in rows if r["rank"] == 1), None)
    expl = "".join(f"<li>{e(x['text_th'])}</li>" for x in (best["explanation"] if best else []))
    warns = "".join(f"<li>{e(w)}</li>" for w in run["warnings"])
    lims = "".join(f"<li>{e(x)}</li>" for x in LIMITS_TH)
    labels = "".join(f"<span class=tag>{e(x)}</span>" for x in run["labels"])
    return f"""<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>รายงานผลจำลอง {e(run['id'])}</title>
<style>:root{{--bg:#fff;--fg:#1c2833;--mut:#5d6d7e;--line:#d5d8dc;--acc:#2471a3;--tag:#fdebd0}}
@media(prefers-color-scheme:dark){{:root{{--bg:#17202a;--fg:#eaecee;--mut:#aab7b8;--line:#34495e;--acc:#5dade2;--tag:#4d3b1f}}}}
body{{background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,sans-serif;max-width:860px;margin:0 auto;padding:16px}}
.tag{{background:var(--tag);border-radius:4px;padding:2px 8px;margin-right:6px;font-size:13px;font-weight:600}}
table{{border-collapse:collapse;width:100%;font-size:14px}}th,td{{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;position:relative}}
.bar{{position:absolute;left:0;top:0;bottom:0;background:var(--acc);opacity:.18}}.mut{{color:var(--mut);font-size:14px}}
@media(max-width:560px){{table{{font-size:12px}}}}</style></head><body>
<h1>รายงานผลจำลอง</h1><p>{labels}</p>
<p class=mut>run {e(run['id'])} · scenario {e(run['scenarioId'])} · incident {e(run['incidentId'])} · network {e(run['networkVersion'])}<br>
seeds {e(str(run['seeds']))} · model {e(run['modelMetadata']['version'])} · simulator {e(run['simulatorVersion'])} · hash {e(run['configHash'][:16])}</p>
<h2>ลำดับแผน (คะแนนต่ำ = ดี)</h2><div style="overflow-x:auto"><table><tr><th>อันดับ</th><th>แผน</th><th>คะแนน</th><th>ดีเลย์รวม (วินาที)</th><th>คิวสูงสุด</th><th>ถนนชุมชน</th></tr>{''.join(tr)}</table></div>
<h2>แผนอันดับ 1{': ' + e(best['planId']) if best else ''}</h2><ul>{expl}</ul>
<h2>คำเตือน</h2><ul>{warns}</ul><h2>ข้อจำกัด</h2><ul>{lims}</ul></body></html>
"""
