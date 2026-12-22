"""Every error leaves this service in the same shape as the main API's errors."""

from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.core.logging import request_id


def error_response(status: int, message: str, details: list[str] | None = None) -> JSONResponse:
    error: dict[str, object] = {
        "code": HTTPStatus(status).name,
        "message": message,
        "requestId": request_id.get(),
    }
    if details:
        error["details"] = details
    return JSONResponse({"error": error}, status_code=status)


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException) -> JSONResponse:
        return error_response(exc.status_code, str(exc.detail))

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Field and reason only: the rejected input may be customer data.
        details = [f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()]
        return error_response(422, "Validation failed", details)
