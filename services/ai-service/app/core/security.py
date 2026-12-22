import secrets
from typing import Annotated

from fastapi import Depends, Header, HTTPException

from app.core.config import Settings, get_settings


def require_internal_key(
    settings: Annotated[Settings, Depends(get_settings)],
    x_internal_key: Annotated[str, Header()] = "",
) -> None:
    expected = settings.internal_api_key.get_secret_value()
    # Bytes: compare_digest raises on non-ASCII str.
    if not secrets.compare_digest(x_internal_key.encode(), expected.encode()):
        raise HTTPException(401, "Invalid internal key")
