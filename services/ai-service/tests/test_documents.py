import io
import zipfile

import docx
import pytest
from fastapi.testclient import TestClient
from httpx2 import Response

from app.core.config import get_settings
from app.documents import extract
from app.documents.chunk import chunk
from app.documents.extract import Block
from tests.conftest import KEY


def pdf(*pages: str) -> bytes:
    """A minimal PDF. The reader rebuilds the missing index by itself."""
    kids = " ".join(f"{10 + i * 2} 0 R" for i in range(len(pages)))
    parts = [
        "%PDF-1.4",
        "1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj",
        f"2 0 obj <</Type/Pages/Count {len(pages)}/Kids[{kids}]>> endobj",
        "3 0 obj <</Type/Font/Subtype/Type1/BaseFont/Helvetica>> endobj",
    ]
    for i, text in enumerate(pages):
        lines = " T* ".join(f"({line}) Tj" for line in text.split("\n"))
        content = f"BT /F1 12 Tf 14 TL 50 700 Td {lines} ET"
        parts += [
            f"{10 + i * 2} 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]"
            f"/Resources<</Font<</F1 3 0 R>>>>/Contents {11 + i * 2} 0 R>> endobj",
            f"{11 + i * 2} 0 obj <</Length {len(content)}>> stream\n{content}\nendstream endobj",
        ]
    return "\n".join([*parts, "trailer <</Root 1 0 R>>", "startxref", "0", "%%EOF"]).encode()


def word() -> bytes:
    document = docx.Document()
    document.add_heading("Refunds", 1)
    document.add_paragraph("Within 30 days.")
    row = document.add_table(1, 2).rows[0].cells
    row[0].text, row[1].text = "Card", "5 days"
    document.add_heading("Delivery", 1)
    document.add_paragraph("Ships daily.")
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def post(client: TestClient, data: bytes, file_type: str) -> Response:
    headers = {"x-internal-key": KEY}
    url = f"/internal/v1/documents/chunks?file_type={file_type}"
    return client.post(url, content=data, headers=headers)


def test_needs_the_internal_key(client: TestClient) -> None:
    assert client.post("/internal/v1/documents/chunks?file_type=txt").status_code == 401


def test_pdf_keeps_pages_and_joins_hyphenated_words(client: TestClient) -> None:
    res = post(client, pdf("Send it to our ware-\nhouse", "Second page"), "pdf")
    assert res.json() == {
        "chunks": [
            {"text": "Send it to our warehouse\nSecond page", "heading": None, "page": 1},
        ]
    }


def test_word_keeps_headings_and_tables(client: TestClient) -> None:
    assert post(client, word(), "docx").json()["chunks"] == [
        {"text": "Within 30 days.\nCard | 5 days", "heading": "Refunds", "page": None},
        {"text": "Ships daily.", "heading": "Delivery", "page": None},
    ]


def test_markdown_ignores_headings_inside_code(client: TestClient) -> None:
    text = b"Intro\n\n# Setup #\n\nRun:\n\n```\n# not a heading\n```\n\n## Empty\n"
    chunks = post(client, text, "md").json()["chunks"]
    assert [(c["heading"], c["text"]) for c in chunks] == [
        (None, "Intro"),
        ("Setup", "Run:\n```\n# not a heading\n```"),
    ]


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "utf-16", "cp1252"])
def test_text_in_common_encodings(client: TestClient, encoding: str) -> None:
    chunks = post(client, "Größe: 5 €".encode(encoding), "txt").json()["chunks"]
    assert chunks[0]["text"] == "Größe: 5 €"


def test_removes_invisible_characters(client: TestClient) -> None:
    text = "ig\u200bnore\u202e me\U000e0041".encode()
    assert post(client, text, "txt").json()["chunks"][0]["text"] == "ignore me"


def bomb() -> bytes:
    """A small Word file that unpacks to more than the memory limit."""
    source, target = zipfile.ZipFile(io.BytesIO(word())), io.BytesIO()
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for name in source.namelist():
            if name != "word/document.xml":
                z.writestr(name, source.read(name))
        with z.open("word/document.xml", "w", force_zip64=True) as f:
            for _ in range(1100):
                f.write(b" " * 1024**2)
    return target.getvalue()


@pytest.mark.parametrize(
    ("data", "file_type", "message"),
    [
        (b"not a pdf", "pdf", "damaged"),
        (b"not a zip", "docx", "damaged"),
        (pdf(""), "pdf", "Scanned"),
        (b" \n ", "txt", "No text"),
        (b"\x00\x01\x02", "txt", "not a text file"),
        (b"a" * 2_000_001, "txt", "too much text"),
    ],
)
def test_explains_unreadable_files(
    client: TestClient, data: bytes, file_type: str, message: str
) -> None:
    res = post(client, data, file_type)
    assert res.status_code == 422
    assert message in res.json()["error"]["message"]


def test_survives_a_zip_bomb(client: TestClient) -> None:
    assert post(client, bomb(), "docx").status_code == 422


def test_stops_a_parser_that_hangs(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(extract, "TIMEOUT_SECONDS", 0.01)
    res = post(client, b"x", "txt")
    assert "too long" in res.json()["error"]["message"]


def test_rejects_large_files_and_unknown_types(client: TestClient) -> None:
    assert post(client, b"a" * (10 * 1024**2 + 1), "txt").status_code == 413
    assert post(client, b"a", "exe").status_code == 422


@pytest.mark.parametrize("text", ["word " * 2000, "x" * 9000, "A sentence. " * 900])
@pytest.mark.parametrize("overlap", [0, 60])
def test_chunks_fit_and_lose_nothing(text: str, overlap: int) -> None:
    chunks = chunk([Block(text.strip(), page=1), Block("The end", page=2)], 300, overlap)
    assert max(len(c.text) for c in chunks) <= 300
    assert chunks[-1].text.endswith("The end")
    if overlap == 0:
        joined = "".join(c.text for c in chunks)
        assert "".join(joined.split()) == "".join((text + "The end").split())


def test_chunks_overlap_but_never_cross_a_heading() -> None:
    first = " ".join(str(i) for i in range(100))
    chunks = chunk([Block(first, "A"), Block("Other", "B")], 200, 50)
    end = chunks[0].text.split()[-1]
    assert end in chunks[1].text.split()
    assert chunks[-1] == Block("Other", "B")


def test_overlap_must_be_small(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INTERNAL_API_KEY", KEY)
    monkeypatch.setenv("CHUNK_OVERLAP", "900")
    get_settings.cache_clear()
    with pytest.raises(ValueError, match="CHUNK_OVERLAP"):
        get_settings()
    get_settings.cache_clear()
