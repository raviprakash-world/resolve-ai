import json
from collections.abc import Callable
from typing import Any

import httpx2
import pytest
from fastapi.testclient import TestClient

from app.assistant import gemini
from app.core.config import get_settings
from tests.conftest import KEY

Handler = Callable[[httpx2.Request], httpx2.Response]
HEADERS = {"x-internal-key": KEY}
SECRET = "gemini-secret"
TICKET = {
    "subject": "Broken",
    "description": "It broke",
    "categories": ["billing", "other"],
    "priorities": ["low", "high"],
}
REPLY = {
    "language": "English",
    "intent": "question",
    "answered": True,
    "answer": "Yes",
    "sources": [0],
    "follow_ups": [],
    "summary": "",
}
QUESTION = {"company": "Acme", "question": "Refund?", "passages": ["30 days", "Free delivery"]}


@pytest.fixture
def google(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> Callable[[Handler], None]:
    monkeypatch.setenv("GEMINI_API_KEY", SECRET)
    get_settings.cache_clear()
    monkeypatch.setattr(gemini, "WAITS", (0, 0))

    def answer_with(handler: Handler) -> None:
        transport = httpx2.MockTransport(handler)
        monkeypatch.setattr(gemini, "new_client", lambda: httpx2.AsyncClient(transport=transport))

    return answer_with


def says(reply: dict[str, Any]) -> httpx2.Response:
    parts = [{"text": json.dumps(reply)}]
    return httpx2.Response(200, json={"candidates": [{"content": {"parts": parts}}]})


def test_without_a_key_the_ai_is_off(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    res = client.post("/internal/v1/answers", json=QUESTION, headers=HEADERS)
    assert res.status_code == 501
    assert "not set up" in res.json()["error"]["message"]


@pytest.mark.parametrize("path", ["embeddings", "answers", "classifications", "suggestions"])
def test_needs_the_internal_key(client: TestClient, path: str) -> None:
    assert client.post(f"/internal/v1/{path}", json={}).status_code == 401


def test_embeds_every_text(client: TestClient, google: Callable[[Handler], None]) -> None:
    seen: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(200, json={"embeddings": [{"values": [0.1] * 768}] * 2})

    google(handler)
    body = {"texts": ["a", "b"], "kind": "query"}
    res = client.post("/internal/v1/embeddings", json=body, headers=HEADERS)
    assert [len(v) for v in res.json()["vectors"]] == [768, 768]
    assert seen[0].headers["x-goog-api-key"] == SECRET
    assert SECRET not in str(seen[0].url)
    # One vector too few would shift every text after it.
    body["texts"] = ["a", "b", "c"]
    assert client.post("/internal/v1/embeddings", json=body, headers=HEADERS).status_code == 503


@pytest.mark.parametrize(
    ("sources", "answered", "kept"),
    [([1, 0, 1], True, [0, 1]), ([7, -1], False, []), ([], False, [])],
)
def test_an_answer_needs_a_real_source(
    client: TestClient,
    google: Callable[[Handler], None],
    sources: list[int],
    answered: bool,
    kept: list[int],
) -> None:
    more = {"sources": sources, "follow_ups": ["a?", "b" * 151, "c?"], "summary": "s" * 9_000}
    google(lambda _: says({**REPLY, **more}))
    res = client.post("/internal/v1/answers", json=QUESTION, headers=HEADERS).json()
    assert (res["answered"], res["sources"]) == (answered, kept)
    assert res["follow_ups"] == (["a?", "c?"] if answered else [])
    assert len(res["summary"]) == 2_000


def test_a_suggestion_names_only_real_sources(
    client: TestClient, google: Callable[[Handler], None]
) -> None:
    reply = {
        "language": "English",
        "summary": "s",
        "reply": "Hi {name}" + "r" * 10_001,
        "next_action": "n",
    }
    seen: list[str] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(request.content.decode())
        return says({**reply, "sources": [1, 1, 5, -1]})

    google(handler)
    ticket = {"company": "Acme", "customer": "Cleo", "subject": "Help", "description": "Broken"}
    messages = [{"from": "agent", "text": "Hello there"}]
    body = {**ticket, "messages": messages, "passages": ["a", "b"]}
    res = client.post("/internal/v1/suggestions", json=body, headers=HEADERS).json()
    assert (res["sources"], len(res["reply"])) == ([1], 10_000)
    assert res["reply"].startswith("Hi Cleor")
    assert "Hello there" in seen[0]
    assert "Cleo" not in seen[0]  # the name misled the model about the language


def test_drops_values_that_are_not_allowed(
    client: TestClient, google: Callable[[Handler], None]
) -> None:
    reply = {
        "category": "billing",
        "subcategory": "s" * 99,
        "priority": "urgent!!",
        "team": "Hackers",
    }
    google(lambda _: says({**reply, "intent": "i" * 999, "sentiment": "negative"}))
    res = client.post("/internal/v1/classifications", json=TICKET, headers=HEADERS).json()
    assert (res["category"], res["priority"], res["team"]) == ("billing", None, None)
    assert (len(res["subcategory"]), len(res["intent"])) == (60, 300)


@pytest.mark.parametrize(
    ("statuses", "result", "calls"),
    [([503, 429, 200], 200, 3), ([503] * 9, 503, 3), ([400] * 9, 503, 1)],
)
def test_retries_only_what_can_pass(
    client: TestClient,
    google: Callable[[Handler], None],
    caplog: pytest.LogCaptureFixture,
    statuses: list[int],
    result: int,
    calls: int,
) -> None:
    left = list(statuses)

    def handler(_: httpx2.Request) -> httpx2.Response:
        status = left.pop(0)
        if status == 200:
            return says(REPLY)
        return httpx2.Response(status, json={"error": {"message": f"bad key {SECRET}"}})

    google(handler)
    res = client.post("/internal/v1/answers", json=QUESTION, headers=HEADERS)
    assert (res.status_code, len(statuses) - len(left)) == (result, calls)
    assert SECRET not in res.text + caplog.text
    assert "Refund?" not in caplog.text


def test_a_blocked_or_broken_reply_is_an_error(
    client: TestClient, google: Callable[[Handler], None]
) -> None:
    for reply in (httpx2.Response(200, json={"promptFeedback": {}}), says({"answer": "x"})):
        google(lambda _, r=reply: r)  # type: ignore[misc]
        res = client.post("/internal/v1/answers", json=QUESTION, headers=HEADERS)
        assert res.status_code == 503
