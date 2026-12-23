from fastapi import APIRouter, Depends

from app.api import assistant, documents
from app.core.security import require_internal_key

# Every AI endpoint is mounted under this router, so none can miss the key check.
router = APIRouter(
    prefix="/internal/v1", tags=["internal"], dependencies=[Depends(require_internal_key)]
)


@router.get("/ping")
async def ping() -> dict[str, str]:
    return {"status": "ok"}


router.include_router(documents.router)
router.include_router(assistant.router)
