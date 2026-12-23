"""Reads the text of an uploaded file. Files are untrusted, so run() uses a separate process.

A crafted file can make a parser loop forever or use all memory. A process can be stopped and
limited; a thread cannot.
"""

import asyncio
import io
import json
import re
import resource
import sys
import unicodedata
from dataclasses import asdict, dataclass
from typing import Literal

import docx
from docx.table import Table
from pypdf import PdfReader

FileType = Literal["pdf", "docx", "md", "txt"]

MAX_CHARACTERS = 2_000_000
TIMEOUT_SECONDS = 60
MEMORY_BYTES = 1024**3


@dataclass
class Block:
    """A paragraph, with where it was found."""

    text: str
    heading: str | None = None
    page: int | None = None


class UnreadableDocument(Exception):
    """The message is shown to the person who uploaded the file."""


async def run(data: bytes, file_type: FileType) -> list[Block]:
    process = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        "app.documents.extract",
        file_type,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        env={},  # the parser needs no secrets
    )
    try:
        async with asyncio.timeout(TIMEOUT_SECONDS):
            out, _ = await process.communicate(data)
    except TimeoutError:
        raise UnreadableDocument("This file takes too long to read") from None
    finally:
        # Also when the caller went away.
        if process.returncode is None:
            process.kill()
            await process.wait()
    if process.returncode != 0:
        raise UnreadableDocument("This file is damaged, too large or not of the stated type")
    result = json.loads(out)
    if "error" in result:
        raise UnreadableDocument(result["error"])
    return [Block(**block) for block in result["blocks"]]


def extract(data: bytes, file_type: FileType) -> list[Block]:
    readers = {"pdf": read_pdf, "docx": read_docx, "md": read_markdown, "txt": read_text}
    blocks = [Block(clean(b.text), b.heading, b.page) for b in readers[file_type](data)]
    blocks = [b for b in blocks if b.text]
    if not blocks:
        raise UnreadableDocument("No text found. Scanned pages are pictures and cannot be read")
    if sum(len(b.text) for b in blocks) > MAX_CHARACTERS:
        raise UnreadableDocument("This document has too much text. Split it into smaller files")
    return blocks


def read_pdf(data: bytes) -> list[Block]:
    reader = PdfReader(io.BytesIO(data))
    # Many PDFs are encrypted with an empty password, only to restrict printing.
    if reader.is_encrypted and not reader.decrypt(""):
        raise UnreadableDocument("This PDF is protected with a password")
    return [
        Block(paragraph, page=number)
        for number, page in enumerate(reader.pages, start=1)
        # A word that is hyphenated at the end of a line is one word.
        for paragraph in paragraphs(re.sub(r"(\w)-\n(?=[a-z])", r"\1", page.extract_text()))
    ]


def read_docx(data: bytes) -> list[Block]:
    blocks: list[Block] = []
    heading = None
    for item in docx.Document(io.BytesIO(data)).iter_inner_content():
        if isinstance(item, Table):
            rows = [" | ".join(cell.text for cell in row.cells) for row in item.rows]
            blocks.append(Block("\n".join(rows), heading))
        elif item.style and (item.style.name or "").startswith(("Heading", "Title")):
            heading = clean(item.text) or heading
        else:
            blocks.append(Block(item.text, heading))
    return blocks


def read_markdown(data: bytes) -> list[Block]:
    blocks: list[Block] = []
    heading = None
    lines: list[str] = []
    in_code = False
    for line in [*decode(data).splitlines(), "# "]:  # the last one ends the last section
        if line.lstrip().startswith("```"):
            in_code = not in_code
        title = None if in_code else re.match(r"#{1,6}\s+(.*?)[#\s]*$", line)
        if title or line == "# ":
            blocks += [Block(p, heading) for p in paragraphs("\n".join(lines))]
            lines = []
            heading = clean(title[1]) if title else None
        else:
            lines.append(line)
    return blocks


def read_text(data: bytes) -> list[Block]:
    return [Block(p) for p in paragraphs(decode(data))]


def decode(data: bytes) -> str:
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16")
    if b"\0" in data:
        raise UnreadableDocument("This is not a text file")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")  # what old Windows programs write


def paragraphs(text: str) -> list[str]:
    return re.split(r"\n\s*\n", text.replace("\r\n", "\n"))


def clean(text: str) -> str:
    # Invisible characters could hide text from the person who checks a document.
    kept = "".join(c for c in text if c in "\n\t" or unicodedata.category(c) not in ("Cc", "Cf"))
    normal = unicodedata.normalize("NFC", kept)
    lines = (re.sub(r"\s+", " ", line).strip() for line in normal.splitlines())
    return "\n".join(line for line in lines if line)


if __name__ == "__main__":
    resource.setrlimit(resource.RLIMIT_AS, (MEMORY_BYTES, MEMORY_BYTES))
    try:
        found = extract(sys.stdin.buffer.read(), sys.argv[1])  # type: ignore[arg-type]
        json.dump({"blocks": [asdict(b) for b in found]}, sys.stdout)
    except UnreadableDocument as error:
        json.dump({"error": str(error)}, sys.stdout)
