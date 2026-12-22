import logging
import re
import time
from collections.abc import Awaitable, Callable
from uuid import uuid4

from fastapi import FastAPI, Request, Response

from app.api import health, internal
from app.core.config import get_settings
from app.core.errors import error_response, register_error_handlers
from app.core.logging import configure_logging, request_id

logger = logging.getLogger("app.request")
SAFE_REQUEST_ID = re.compile(r"[\w-]{8,64}", re.ASCII)


def create_app() -> FastAPI:
    configure_logging(get_settings().log_level)  # also fails fast on bad configuration
    # No public docs: this service is internal.
    app = FastAPI(title="ResolveAI AI service", openapi_url=None)
    register_error_handlers(app)

    @app.middleware("http")
    async def request_context(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        incoming = request.headers.get("x-request-id", "")
        rid = incoming if SAFE_REQUEST_ID.fullmatch(incoming) else str(uuid4())
        request_id.set(rid)
        started = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            logger.exception("Unhandled error")
            response = error_response(500, "Internal error")
        response.headers["x-request-id"] = rid
        # The API polls ping for its health check and logs failures itself.
        path = request.url.path
        if response.status_code >= 400 or path not in ("/health/live", "/internal/v1/ping"):
            fields = {
                "method": request.method,
                "path": path,
                "status": response.status_code,
                "ms": round((time.perf_counter() - started) * 1000, 1),
            }
            logger.info("request", extra={"fields": fields})
        return response

    app.include_router(health.router)
    app.include_router(internal.router)
    return app
