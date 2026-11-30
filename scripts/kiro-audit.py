#!/usr/bin/env python3
"""Hook ของ Kiro: เพิ่มบรรทัดลง _local/kiro-audit/<git user>.jsonl ทุกครั้งที่ AI ใช้เครื่องมือ

อ่าน JSON จาก stdin เขียนเฉพาะ เวลา, session, ชื่อเครื่องมือ, path หรือคำสั่ง (ตัดที่ 200 ตัวอักษร)
ไม่บันทึกเนื้อไฟล์หรือผลลัพธ์ และข้ามทั้งบรรทัดถ้าแตะ .env
ล้มเหลวเงียบ ๆ เสมอ เพื่อไม่ขวางงาน _local/ ถูก gitignore ไว้แล้ว
"""
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

try:
    ev = json.load(sys.stdin)
    tool = str(ev.get("tool_name") or ev.get("toolName") or "")
    args = ev.get("tool_input") or ev.get("toolInput") or {}
    if not isinstance(args, dict):
        args = {}
    target = str(args.get("path") or args.get("command") or args.get("url") or "")[:200]
    if re.search(r"(^|[/\s])\.env(\.|\b)", target):
        sys.exit(0)
    root = Path(__file__).resolve().parent.parent
    who = subprocess.run(
        ["git", "config", "user.name"], cwd=root, capture_output=True, text=True
    ).stdout.strip() or "unknown"
    who = re.sub(r"[^A-Za-z0-9_.-]", "_", who)
    out = root / "_local" / "kiro-audit"
    out.mkdir(parents=True, exist_ok=True)
    row = {
        "ts": datetime.now().astimezone().isoformat(timespec="seconds"),
        "session": ev.get("session_id") or ev.get("sessionId"),
        "tool": tool,
        "target": target,
    }
    with open(out / f"{who}.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")
except Exception:
    pass
