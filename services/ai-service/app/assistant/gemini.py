"""The only place that talks to Gemini. Texts are customer data: never log them."""

import asyncio
import logging
from typing import Any, Literal

import httpx2
from fastapi import HTTPException
from pydantic import BaseModel, ValidationError

from app.core.config import get_settings

logger = logging.getLogger("app.gemini")

URL = "https://generativelanguage.googleapis.com/v1beta/models"
DIMENSIONS = 768
TRANSIENT = {429, 500, 502, 503, 504}
WAITS = (0.5, 2.0)  # seconds before the second and the third try

# This model takes the purpose as a prefix of the text.
PREFIX = {"document": "title: none | text: ", "query": "task: question answering | query: "}


async def embed(texts: list[str], kind: Literal["document", "query"]) -> list[list[float]]:
    model = get_settings().gemini_embedding_model
    requests = [
        {
            "model": f"models/{model}",
            "content": {"parts": [{"text": PREFIX[kind] + text}]},
            "outputDimensionality": DIMENSIONS,
        }
        for text in texts
    ]
    result = await call(model, "batchEmbedContents", {"requests": requests})
    vectors = [e.get("values", []) for e in result.get("embeddings", [])]
    if len(vectors) != len(texts) or any(len(v) != DIMENSIONS for v in vectors):
        raise unavailable("incomplete embeddings")
    return vectors


async def generate[T: BaseModel](
    system: str, contents: list[dict[str, Any]], reply: type[T], schema: dict[str, Any]
) -> T:
    """Asks for JSON in the shape of `schema`, and checks that the reply fits `reply`."""
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": contents,
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseJsonSchema": schema,
            "maxOutputTokens": 4096,
        },
    }
    result = await call(get_settings().gemini_chat_model, "generateContent", body)
    try:
        parts = result["candidates"][0]["content"]["parts"]
        return reply.model_validate_json("".join(p.get("text", "") for p in parts))
    except (KeyError, IndexError, ValidationError):
        # Blocked by a safety filter, cut off, or not the agreed shape.
        raise unavailable("unusable reply") from None


async def call(model: str, method: str, body: dict[str, Any]) -> dict[str, Any]:
    key = get_settings().gemini_api_key.get_secret_value()
    if not key:
        # 501, unlike 503: trying again does not help.
        raise HTTPException(501, "AI is not set up: GEMINI_API_KEY is missing")
    async with new_client() as client:
        for wait in (*WAITS, None):
            try:
                response = await client.post(
                    f"{URL}/{model}:{method}", json=body, headers={"x-goog-api-key": key}
                )
                if response.status_code == 200:
                    result: dict[str, Any] = response.json()
                    return result
                problem, transient = str(response.status_code), response.status_code in TRANSIENT
            except httpx2.TransportError as error:
                problem, transient = type(error).__name__, True
            if wait is None or not transient:
                break
            await asyncio.sleep(wait)
    raise unavailable(problem)


def new_client() -> httpx2.AsyncClient:
    return httpx2.AsyncClient(timeout=15)


def unavailable(reason: str) -> HTTPException:
    logger.warning("Gemini failed", extra={"fields": {"reason": reason}})
    return HTTPException(503, "The AI is not available right now")
