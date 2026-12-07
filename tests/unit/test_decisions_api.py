import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

import pytest

from migration.repositories.decisions import DecisionRepository, ValidationError, validate

GOOD = {"assetKey": "beastMode:3103", "assetName": "Share of Month Leads", "disposition": "REBUILD", "owner": "analytics.lead@meridiandealer.com",
        "targetDate": "2027-01-15", "justification": "Rebuild as a window over the month total in the metric view.", "reviewedFlags": True}


def test_validate_rejects_bad_input():
    with pytest.raises(ValidationError) as e:
        validate({**GOOD, "owner": "someone@gmail.com", "targetDate": "2026-01-01", "justification": "short", "reviewedFlags": False},
                 "2026-12-01", {"beastMode:3103"})
    assert set(e.value.errors) == {"owner", "targetDate", "justification", "reviewedFlags"}


def test_repository_upsert_and_delete(tmp_path):
    repo = DecisionRepository(tmp_path / "d.json")
    repo.upsert(validate(GOOD, "2026-12-01", set()))
    repo.upsert(validate({**GOOD, "disposition": "RETIRE"}, "2026-12-01", set()))
    assert [d["disposition"] for d in repo.list()] == ["RETIRE"]
    assert repo.delete("beastMode:3103") and repo.list() == []


@pytest.fixture
def server(sandbox):
    from migration.server import RunState, make_handler

    sandbox.workbench_data_dir.mkdir(parents=True)
    (sandbox.workbench_data_dir / "inventory.json").write_text(json.dumps({"reviewQueue": [{"kind": "beastMode", "id": 3103}]}))
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(sandbox, sandbox.repo_root / "nope", DecisionRepository(sandbox.reports_dir / "d.json"), RunState()))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_port}"
    httpd.shutdown()


def _req(url, method="GET", body=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_api_round_trip(server):
    status, body = _req(f"{server}/api/decisions", "POST", {**GOOD, "reviewedFlags": False})
    assert status == 422 and "reviewedFlags" in body["errors"]
    assert _req(f"{server}/api/decisions", "POST", GOOD)[0] == 201
    assert [d["assetKey"] for d in _req(f"{server}/api/decisions")[1]] == ["beastMode:3103"]
    assert _req(f"{server}/api/decisions/beastMode:3103", "DELETE")[0] == 200
    assert _req(f"{server}/api/decisions")[1] == []
    assert _req(f"{server}/data/../../etc/passwd")[0] == 404


def test_cross_origin_writes_are_rejected(server):
    for method in ("POST", "DELETE"):
        url = f"{server}/api/decisions" + ("/beastMode:3103" if method == "DELETE" else "")
        req = urllib.request.Request(url, method=method, data=json.dumps(GOOD).encode(),
                                     headers={"Content-Type": "application/json", "Origin": "https://evil.example"})
        with pytest.raises(urllib.error.HTTPError) as err:
            urllib.request.urlopen(req)
        assert err.value.code == 403
    req = urllib.request.Request(f"{server}/api/decisions", method="POST", data=b"x=1", headers={"Content-Type": "text/plain"})
    with pytest.raises(urllib.error.HTTPError) as err:
        urllib.request.urlopen(req)
    assert err.value.code == 415


def test_negative_content_length_is_rejected(server):
    import http.client
    from urllib.parse import urlparse

    u = urlparse(server)
    conn = http.client.HTTPConnection(u.hostname, u.port, timeout=5)
    conn.putrequest("POST", "/api/decisions")
    conn.putheader("Content-Type", "application/json")
    conn.putheader("Content-Length", "-1")
    conn.endheaders()
    assert conn.getresponse().status == 422


def test_responses_forbid_framing(server):
    with urllib.request.urlopen(f"{server}/api/decisions") as r:
        assert r.headers["X-Frame-Options"] == "DENY"
