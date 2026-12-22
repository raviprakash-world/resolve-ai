import json
import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import get_settings
from app.core.logging import JsonFormatter
from app.main import create_app
from tests.conftest import KEY


def test_live_needs_no_key(client: TestClient) -> None:
    assert client.get("/health/live").json() == {"status": "ok"}


@pytest.mark.parametrize("headers", [{}, {"x-internal-key": "wrong"}, {"x-internal-key": b"\xff"}])
def test_internal_routes_reject_a_bad_key(
    client: TestClient, headers: dict[str, str | bytes]
) -> None:
    res = client.get("/internal/v1/ping", headers=headers)  # type: ignore[arg-type]
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHORIZED"


def test_internal_routes_accept_the_key(client: TestClient) -> None:
    assert client.get("/internal/v1/ping", headers={"x-internal-key": KEY}).status_code == 200


def test_request_id_is_echoed_only_when_safe(client: TestClient) -> None:
    kept = client.get("/nope", headers={"x-request-id": "request-123"})
    assert kept.json()["error"] == {
        "code": "NOT_FOUND",
        "message": "Not Found",
        "requestId": "request-123",
    }
    replaced = client.get("/nope", headers={"x-request-id": "<script>"})
    assert replaced.headers["x-request-id"] != "<script>"


def test_unexpected_errors_do_not_leak(app: FastAPI) -> None:
    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError("password=hunter2")

    res = TestClient(app).get("/boom")
    assert res.status_code == 500
    assert res.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
    assert "hunter2" not in res.text


def test_validation_errors_do_not_echo_the_input(app: FastAPI) -> None:
    @app.get("/typed")
    async def typed(n: int) -> int:
        return n

    res = TestClient(app).get("/typed", params={"n": "private-text"})
    assert res.status_code == 422
    assert res.json()["error"]["details"][0].startswith("query.n:")
    assert "private-text" not in res.text


def test_refuses_to_start_without_a_strong_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INTERNAL_API_KEY", "short-secret")
    get_settings.cache_clear()
    with pytest.raises(ValidationError) as error:
        create_app()
    assert "short-secret" not in str(error.value)
    get_settings.cache_clear()


@pytest.mark.parametrize("level", ["error", "warn", "info", "debug"])
def test_accepts_every_log_level_the_api_accepts(
    app: FastAPI, monkeypatch: pytest.MonkeyPatch, level: str
) -> None:
    monkeypatch.setenv("LOG_LEVEL", level)
    get_settings.cache_clear()
    create_app()


def test_successful_pings_are_not_logged(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    client.get("/internal/v1/ping", headers={"x-internal-key": KEY})
    client.get("/internal/v1/ping")
    logged = [r for r in caplog.records if r.name == "app.request"]
    assert [r.__dict__["fields"]["status"] for r in logged] == [401]


def test_logs_are_one_json_object_per_line() -> None:
    record = logging.LogRecord("x", logging.INFO, "f", 1, "a\nb", None, None)
    line = JsonFormatter().format(record)
    assert "\n" not in line
    assert json.loads(line)["msg"] == "a\nb"
