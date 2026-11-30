"""OpenAI-compatible chat client: model(messages, timeout_s) -> str.

Rules (plan HD3):
- POST {TN_AI_BASE_URL}/chat/completions with model, messages, stream:false and response_format.
  On 400/422/5xx retry once without response_format (not every provider supports it).
- No native tool calling: callers ask for one JSON object in the text.
- Cloudflare Access headers only when both id and secret are set; one without the other is an error.
- Never follow redirects. https only, except localhost.
- Errors carry a code and a Thai message and never contain the key, secrets or the response body.
"""
from __future__ import annotations

import json
import os
import socket
import ssl
import time
import urllib.error
import urllib.request
from typing import Any
from urllib.parse import urlsplit

USER_AGENT = "TrafficNexusAI/0.1 (+hackathon; python-urllib)"
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
DEFAULT_TIMEOUT_S = 60.0

MESSAGES = {
    "AI_CONFIG": "ยังไม่ได้ตั้งค่าโมเดล หรือค่าตั้งไม่ครบ",
    "AI_NETWORK": "เชื่อมต่อเซิร์ฟเวอร์โมเดลไม่ได้",
    "AI_AUTH": "key ของโมเดลไม่ถูกต้อง หรือไม่มีสิทธิ์ใช้โมเดลนี้",
    "AI_ACCESS": "ถูกกั้นก่อนถึงโมเดล (เช่น Cloudflare Access) ตรวจค่า CF_ACCESS_*",
    "AI_NOT_FOUND": "ไม่พบปลายทางหรือชื่อโมเดล ตรวจ TN_AI_BASE_URL และ TN_AI_MODEL",
    "AI_TIMEOUT": "โมเดลตอบช้าเกินกำหนด",
    "AI_SERVER": "เซิร์ฟเวอร์โมเดลขัดข้อง (502 หลัง Cloudflare มักแปลว่าเซิร์ฟเวอร์โมเดลหรือ tunnel ไม่ตอบ)",
    "AI_BAD_RESPONSE": "โมเดลตอบในรูปแบบที่อ่านไม่ได้",
    "AI_BAD_REQUEST": "โมเดลไม่รับคำขอนี้",
}


class LLMError(Exception):
    def __init__(self, code: str, detail: str = ""):
        self.code = code
        self.message = MESSAGES.get(code, "เรียกโมเดลไม่สำเร็จ")
        self.detail = detail  # safe, short, no secrets (e.g. "HTTP 502")
        super().__init__(f"{code}: {self.message}" + (f" ({detail})" if detail else ""))


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # urllib then raises HTTPError with the 3xx code


def _ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    # python.org installer on macOS ships without CA certs; use the system bundle, never disable checks
    if not ctx.cert_store_stats().get("x509_ca") and os.path.exists("/etc/ssl/cert.pem"):
        ctx.load_verify_locations("/etc/ssl/cert.pem")
    return ctx


class Model:
    def __init__(self, base_url: str, model: str, key: str = "", cf_id: str = "", cf_secret: str = "",
                 timeout_s: float = DEFAULT_TIMEOUT_S):
        if not base_url or not model:
            raise LLMError("AI_CONFIG", "TN_AI_BASE_URL / TN_AI_MODEL")
        parts = urlsplit(base_url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise LLMError("AI_CONFIG", "TN_AI_BASE_URL")
        if parts.scheme != "https" and parts.hostname not in LOCAL_HOSTS:
            raise LLMError("AI_CONFIG", "ต้องใช้ https ยกเว้น localhost")
        if bool(cf_id) != bool(cf_secret):
            raise LLMError("AI_CONFIG", "CF_ACCESS_CLIENT_ID และ CF_ACCESS_CLIENT_SECRET ต้องมีครบทั้งคู่")
        self.url = base_url.rstrip("/") + "/chat/completions"
        self.host = parts.hostname
        self.model = model
        self.timeout_s = timeout_s
        self._key = key
        self._cf = (cf_id, cf_secret) if cf_id else None
        handlers: list[Any] = [_NoRedirect()]
        if parts.scheme == "https":
            handlers.append(urllib.request.HTTPSHandler(context=_ssl_context()))
        self._opener = urllib.request.build_opener(*handlers)

    def __repr__(self) -> str:  # never show the key
        return f"Model(host={self.host!r}, model={self.model!r})"

    def __call__(self, messages: list[dict], timeout_s: float | None = None) -> str:
        timeout = timeout_s or self.timeout_s
        body = {"model": self.model, "messages": messages, "stream": False,
                "response_format": {"type": "json_object"}}
        try:
            return self._post(body, timeout)
        except LLMError as e:
            if e.code in ("AI_SERVER", "AI_BAD_REQUEST"):
                body.pop("response_format")
                return self._post(body, timeout)
            raise

    def _headers(self) -> dict[str, str]:
        h = {"Content-Type": "application/json", "Accept": "application/json", "User-Agent": USER_AGENT}
        if self._key:
            h["Authorization"] = f"Bearer {self._key}"
        if self._cf:
            h["CF-Access-Client-Id"], h["CF-Access-Client-Secret"] = self._cf
        return h

    def _post(self, body: dict, timeout: float) -> str:
        req = urllib.request.Request(self.url, data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
                                     headers=self._headers(), method="POST")
        try:
            with self._opener.open(req, timeout=timeout) as resp:
                ctype = resp.headers.get("Content-Type", "")
                raw = resp.read()
        except urllib.error.HTTPError as e:
            ctype = e.headers.get("Content-Type", "") if e.headers else ""
            raise _http_error(e.code, ctype) from None
        except (socket.timeout, TimeoutError):
            raise LLMError("AI_TIMEOUT") from None
        except urllib.error.URLError as e:
            if isinstance(e.reason, (socket.timeout, TimeoutError)):
                raise LLMError("AI_TIMEOUT") from None
            raise LLMError("AI_NETWORK", type(e.reason).__name__) from None
        except (ConnectionError, OSError) as e:
            raise LLMError("AI_NETWORK", type(e).__name__) from None
        if "html" in ctype.lower() or raw.lstrip()[:1] == b"<":
            raise LLMError("AI_ACCESS", "ได้หน้า HTML แทนคำตอบ")
        try:
            data = json.loads(raw)
            content = data["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError):
            raise LLMError("AI_BAD_RESPONSE") from None
        if not isinstance(content, str):
            raise LLMError("AI_BAD_RESPONSE")
        return content


def _http_error(status: int, ctype: str) -> LLMError:
    html = "html" in ctype.lower()
    if 300 <= status < 400:
        return LLMError("AI_ACCESS", f"HTTP {status} redirect")
    if status in (401, 403):
        return LLMError("AI_ACCESS" if html else "AI_AUTH", f"HTTP {status}")
    if status == 404:
        return LLMError("AI_NOT_FOUND", "HTTP 404")
    if status in (400, 422):
        return LLMError("AI_BAD_REQUEST", f"HTTP {status}")
    if status == 408:
        return LLMError("AI_TIMEOUT", "HTTP 408")
    if status >= 500:
        return LLMError("AI_SERVER", f"HTTP {status}")
    return LLMError("AI_SERVER", f"HTTP {status}")


def settings_from_env() -> dict[str, str]:
    e = os.environ
    return {"base_url": e.get("TN_AI_BASE_URL", "").strip(), "model": e.get("TN_AI_MODEL", "").strip(),
            "key": e.get("TN_AI_KEY", "").strip(), "cf_id": e.get("CF_ACCESS_CLIENT_ID", "").strip(),
            "cf_secret": e.get("CF_ACCESS_CLIENT_SECRET", "").strip()}


def model_from_env(timeout_s: float = DEFAULT_TIMEOUT_S) -> Model | None:
    """Model from the environment, or None when not configured. Bad config raises LLMError("AI_CONFIG")."""
    s = settings_from_env()
    if not s["base_url"] or not s["model"]:
        return None
    return Model(timeout_s=timeout_s, **s)


def ping(model: Model, timeout_s: float = 30.0) -> tuple[bool, float, str]:
    """One tiny request. Returns (ok, seconds, status code or 'ok')."""
    start = time.monotonic()
    try:
        model([{"role": "system", "content": "ตอบเป็น JSON หนึ่งก้อนเท่านั้น"},
               {"role": "user", "content": 'ตอบ {"ok": true}'}], timeout_s)
        return True, time.monotonic() - start, "ok"
    except LLMError as e:
        return False, time.monotonic() - start, e.code
