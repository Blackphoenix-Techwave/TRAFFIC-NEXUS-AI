"""Load backend/.env into the process environment.

- KEY=VALUE lines only; blank lines and # comments are skipped; optional quotes are stripped.
- Values already in the shell win over the file.
- Never prints or logs values.
- Does nothing under pytest, so tests never pick up a developer's real keys.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"


def _under_pytest() -> bool:
    return "pytest" in sys.modules or "PYTEST_CURRENT_TEST" in os.environ


def parse(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if not key.replace("_", "").isalnum():
            continue
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        out[key] = value
    return out


def load(path: Path | str = ENV_FILE, *, force: bool = False) -> list[str]:
    """Apply the file to os.environ. Returns the keys that were set (names only, never values)."""
    if _under_pytest() and not force:
        return []
    try:
        text = Path(path).read_text(encoding="utf-8")
    except OSError:
        return []
    applied = []
    for key, value in parse(text).items():
        if key not in os.environ:
            os.environ[key] = value
            applied.append(key)
    return applied
