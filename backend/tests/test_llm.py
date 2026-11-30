import io
import json
import threading
import time
from contextlib import redirect_stdout
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from tn import config
from tn.llm import LLMError, Model, model_from_env

KEY = "sk-test-SECRET-key-1234567890"
CF_ID = "cf-id-SECRET-abcdef123456"
CF_SECRET = "cf-secret-SECRET-abcdef123456"


class Stub:
    """Local test server. `script` is a list of (status, content_type, body) replies, used in order."""

    def __init__(self):
        self.script: list = []
        self.requests: list[dict] = []
        self.delay = 0.0
        stub = self

        class H(BaseHTTPRequestHandler):
            def do_POST(self):
                n = int(self.headers.get("Content-Length", 0))
                stub.requests.append({"path": self.path,
                                      "headers": {k.lower(): v for k, v in self.headers.items()},
                                      "body": json.loads(self.rfile.read(n) or b"{}")})
                if stub.delay:
                    time.sleep(stub.delay)
                status, ctype, body = stub.script.pop(0) if stub.script else (200, "application/json", ok("{}"))
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                if 300 <= status < 400:
                    self.send_header("Location", "https://login.example.com/")
                data = body.encode() if isinstance(body, str) else body
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *a):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.server.server_port}/v1"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()


def ok(content: str) -> str:
    return json.dumps({"choices": [{"message": {"role": "assistant", "content": content}}]})


@pytest.fixture
def stub():
    s = Stub()
    yield s
    s.close()


MSG = [{"role": "user", "content": "hi"}]


def model(stub, **kw):
    return Model(stub.url, "test-model", key=KEY, **kw)


def assert_no_secret(text: str):
    for s in (KEY, CF_ID, CF_SECRET):
        assert s not in text


def test_ok_and_request_shape(stub):
    stub.script = [(200, "application/json", ok('{"a":1}'))]
    assert model(stub)(MSG) == '{"a":1}'
    req = stub.requests[0]
    assert req["path"] == "/v1/chat/completions"
    assert set(req["body"]) == {"model", "messages", "stream", "response_format"}
    assert req["body"]["stream"] is False
    assert req["headers"]["authorization"] == f"Bearer {KEY}"
    assert req["headers"]["user-agent"].startswith("TrafficNexusAI")
    assert "cf-access-client-id" not in req["headers"]


@pytest.mark.parametrize("status", [400, 422, 500, 502])
def test_retry_without_response_format(stub, status):
    stub.script = [(status, "application/json", "{}"), (200, "application/json", ok("x"))]
    assert model(stub)(MSG) == "x"
    assert "response_format" in stub.requests[0]["body"]
    assert "response_format" not in stub.requests[1]["body"]


def test_redirect_not_followed(stub):
    stub.script = [(302, "text/html", "<html>login</html>")]
    with pytest.raises(LLMError) as e:
        model(stub)(MSG)
    assert e.value.code == "AI_ACCESS"
    assert len(stub.requests) == 1


def test_html_page_is_access_error(stub):
    stub.script = [(200, "text/html", "<!doctype html><title>Sign in</title>")]
    with pytest.raises(LLMError) as e:
        model(stub)(MSG)
    assert e.value.code == "AI_ACCESS"


def test_401_json_is_auth(stub):
    stub.script = [(401, "application/json", '{"error":"bad key"}')]
    with pytest.raises(LLMError) as e:
        model(stub)(MSG)
    assert e.value.code == "AI_AUTH"
    assert_no_secret(str(e.value) + repr(e.value))


def test_403_html_is_access(stub):
    stub.script = [(403, "text/html", "<html>Cloudflare</html>")]
    with pytest.raises(LLMError) as e:
        model(stub)(MSG)
    assert e.value.code == "AI_ACCESS"


def test_404(stub):
    stub.script = [(404, "application/json", "{}")]
    with pytest.raises(LLMError) as e:
        model(stub)(MSG)
    assert e.value.code == "AI_NOT_FOUND"


def test_502_twice_is_server_error(stub):
    stub.script = [(502, "text/plain", "bad gateway"), (502, "text/plain", "bad gateway")]
    with pytest.raises(LLMError) as e:
        model(stub)(MSG)
    assert e.value.code == "AI_SERVER"
    assert "tunnel" in e.value.message


def test_timeout(stub):
    stub.delay = 1.0
    with pytest.raises(LLMError) as e:
        model(stub)(MSG, timeout_s=0.2)
    assert e.value.code == "AI_TIMEOUT"


def test_network_error():
    with pytest.raises(LLMError) as e:
        Model("http://127.0.0.1:9/v1", "m")(MSG, timeout_s=2)
    assert e.value.code in ("AI_NETWORK", "AI_TIMEOUT")


def test_bad_json_response(stub):
    stub.script = [(200, "application/json", '{"nope": 1}')]
    with pytest.raises(LLMError) as e:
        model(stub)(MSG)
    assert e.value.code == "AI_BAD_RESPONSE"


def test_cloudflare_headers_when_both(stub):
    model(stub, cf_id=CF_ID, cf_secret=CF_SECRET)(MSG)
    h = stub.requests[0]["headers"]
    assert h["cf-access-client-id"] == CF_ID and h["cf-access-client-secret"] == CF_SECRET


def test_cloudflare_half_config_is_error(stub):
    with pytest.raises(LLMError) as e:
        model(stub, cf_id=CF_ID)
    assert e.value.code == "AI_CONFIG"
    assert_no_secret(str(e.value))


def test_https_required_except_localhost():
    with pytest.raises(LLMError) as e:
        Model("http://models.example.com/v1", "m")
    assert e.value.code == "AI_CONFIG"
    Model("http://localhost:11434/v1", "m")
    Model("https://models.example.com/v1", "m")


def test_repr_hides_key(stub):
    assert_no_secret(repr(model(stub, cf_id=CF_ID, cf_secret=CF_SECRET)))


def test_model_from_env(monkeypatch):
    for k in ("TN_AI_BASE_URL", "TN_AI_MODEL", "TN_AI_KEY", "CF_ACCESS_CLIENT_ID", "CF_ACCESS_CLIENT_SECRET"):
        monkeypatch.delenv(k, raising=False)
    assert model_from_env() is None
    monkeypatch.setenv("TN_AI_BASE_URL", "https://models.example.com/v1")
    monkeypatch.setenv("TN_AI_MODEL", "m")
    assert model_from_env().host == "models.example.com"


def test_config_parse_and_shell_wins(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    env.write_text('# c\nTN_X_A=1\nexport TN_X_B="two"\nTN_X_C=shell-loses\nbad line\n', encoding="utf-8")
    monkeypatch.setenv("TN_X_C", "shell")
    for k in ("TN_X_A", "TN_X_B"):
        monkeypatch.delenv(k, raising=False)
    assert config.load(env) == []  # does nothing under pytest
    out = io.StringIO()
    with redirect_stdout(out):
        applied = config.load(env, force=True)
    assert sorted(applied) == ["TN_X_A", "TN_X_B"]
    import os
    assert os.environ["TN_X_B"] == "two" and os.environ["TN_X_C"] == "shell"
    assert out.getvalue() == ""
    for k in applied:
        monkeypatch.delenv(k)


def test_check_llm_output_has_no_secrets(stub, monkeypatch):
    import check_llm

    monkeypatch.setenv("TN_AI_BASE_URL", stub.url)
    monkeypatch.setenv("TN_AI_MODEL", "test-model")
    monkeypatch.setenv("TN_AI_KEY", KEY)
    monkeypatch.setenv("CF_ACCESS_CLIENT_ID", CF_ID)
    monkeypatch.setenv("CF_ACCESS_CLIENT_SECRET", CF_SECRET)
    out = io.StringIO()
    with redirect_stdout(out):
        code = check_llm.main()
    assert code == 0
    text = out.getvalue()
    assert "ok" in text and "127.0.0.1" in text and "test-model" in text
    assert_no_secret(text)
