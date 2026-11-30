#!/usr/bin/env bash
# Run inside the repository, after `git add -A` and before `git commit`.
# Fails when something that must never be committed is staged.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 2

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "ยังไม่ได้ git init: รัน git init -b main และ git add -A ก่อน"
  exit 2
fi

fail=0
files=$(git -c core.quotepath=off ls-files --cached)
[ -n "$files" ] || { echo "ไม่มีไฟล์ที่ staged"; exit 2; }

report() {
  if [ -n "$2" ]; then
    echo "ห้าม commit: $1"
    echo "$2" | sed 's/^/  /' | head -20
    fail=1
  fi
}

report "ไฟล์ค่าลับ (.env)" "$(echo "$files" | grep -E '(^|/)\.env($|\.)' | grep -vE '\.env\.example$')"
report "ข้อมูลเฉพาะเครื่อง (data/city, _local)" "$(echo "$files" | grep -E '^(data/city/|_local/)')"
report "dependency หรือผลลัพธ์ build" "$(echo "$files" | grep -E '(^|/)(node_modules|\.venv|dist|__pycache__)/')"
report "ข้อมูลตัวอย่างที่แต่งขึ้น" "$(echo "$files" | grep -E '(^|/)(mock\.tsx?|mock-data\.json|public-mock/|mocks/)|^frontend/src/ui/dev/')"
# .kiro/steering/ is shared project guidance (no secrets, still covered by the key scan below).
# Everything else under .kiro/ (settings with MCP tokens, hooks that run commands) and .claude/ stays personal.
report "การตั้งค่าเครื่องมือ AI ส่วนตัว" "$(echo "$files" | grep -E '(^|/)(\.claude|\.kiro)/|(^|/)CLAUDE\.md$' | grep -vE '^\.kiro/steering/[^/]+\.md$')"

big=""
while IFS= read -r f; do
  if [ -f "$f" ] && [ "$(wc -c <"$f")" -gt 50000000 ]; then big+="$f"$'\n'; fi
done <<<"$files"
report "ไฟล์ใหญ่เกิน 50 MB" "${big%$'\n'}"

secrets=$(git grep --cached -nIE '(CF_ACCESS_CLIENT_SECRET|CF_ACCESS_CLIENT_ID|TN_AI_KEY)[ \t]*=[ \t]*[A-Za-z0-9._-]{12,}' -- . ':!backend/tests' ':!scripts' 2>/dev/null | cut -d: -f1,2)
report "ดูเหมือนมีค่า key อยู่ในไฟล์" "$secrets"

echo "ตรวจ $(echo "$files" | wc -l | tr -d ' ') ไฟล์ · เวลาเครื่อง: $(date '+%Y-%m-%d %H:%M:%S %Z')"
if [ "$(date '+%H%M')" -lt 0945 ]; then
  echo "ห้าม commit: ยังไม่ถึง 09:45"
  fail=1
fi
[ "$fail" -eq 0 ] && echo "ผ่าน (ตรวจเวลาเฉพาะชั่วโมงและนาที ให้ดูว่าเป็นวันแข่งด้วย)"
exit "$fail"
