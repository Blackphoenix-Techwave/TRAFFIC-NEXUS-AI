"""Check the model endpoint: uv run python check_llm.py

Prints only: configured or not, host, model, time, status. Never prints keys or secrets.
"""
from __future__ import annotations

import sys

from tn import config
from tn.llm import LLMError, MESSAGES, model_from_env, ping, settings_from_env


def main() -> int:
    config.load()
    s = settings_from_env()
    print("ตั้งค่าแล้ว:", "ใช่" if s["base_url"] and s["model"] else "ยัง (ตั้ง TN_AI_BASE_URL และ TN_AI_MODEL)")
    print("key:", "มี" if s["key"] else "ไม่มี", "| Cloudflare Access:", "มี" if s["cf_id"] or s["cf_secret"] else "ไม่มี")
    try:
        model = model_from_env()
    except LLMError as e:
        print("สถานะ:", e.code, "-", e.message, f"({e.detail})" if e.detail else "")
        return 1
    if model is None:
        return 1
    print("host:", model.host)
    print("model:", model.model)
    ok, seconds, status = ping(model)
    print(f"เวลา: {seconds:.1f} วินาที")
    print("สถานะ:", "ok" if ok else f"{status} - {MESSAGES.get(status, '')}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
