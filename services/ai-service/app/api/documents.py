from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.core.config import Settings, get_settings
from app.documents import extract
from app.documents.chunk import chunk

router = APIRouter(prefix="/documents")

MAX_BYTES = 10 * 1024 * 1024


class Chunk(BaseModel):
    text: str
    heading: str | None
    page: int | None


class Chunks(BaseModel):
    chunks: list[Chunk]


@router.post("/chunks")
async def chunks(
    file_type: extract.FileType,
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
) -> Chunks:
    """Takes the raw file as the body and returns its text in pieces that fit a search index."""
    data = bytearray()
    async for part in request.stream():
        data += part
        if len(data) > MAX_BYTES:
            raise HTTPException(413, "The file is larger than 10 MB")
    try:
        blocks = await extract.run(bytes(data), file_type)
    except extract.UnreadableDocument as error:
        raise HTTPException(422, str(error)) from None
    found = chunk(blocks, settings.chunk_size, settings.chunk_overlap)
    return Chunks(chunks=[Chunk(text=c.text, heading=c.heading, page=c.page) for c in found])
