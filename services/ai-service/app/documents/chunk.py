import re

from app.documents.extract import Block


def chunk(blocks: list[Block], size: int, overlap: int) -> list[Block]:
    """Joins paragraphs into chunks of at most `size` characters that never cross a heading."""
    chunks: list[Block] = []
    current: Block | None = None
    for block in blocks:
        for piece in split(block.text, size - overlap - 1):
            if current and current.heading != block.heading:
                chunks.append(current)
                current = None
            if current is None:
                current = Block(piece, block.heading, block.page)
            elif len(current.text) + 1 + len(piece) <= size:
                current.text += "\n" + piece
            else:
                chunks.append(current)
                repeated = tail(current.text, overlap)
                text = f"{repeated}\n{piece}" if repeated else piece
                current = Block(text, block.heading, block.page)
    if current:
        chunks.append(current)
    return chunks


def split(text: str, size: int) -> list[str]:
    """Cuts at the end of a line or sentence, else between words, else anywhere."""
    pieces = []
    while len(text) > size:
        window = text[: size + 1]
        ends = [m.end() for m in re.finditer(r"\n|[.!?]\s", window)]
        # An early sentence end would leave a tiny piece.
        cut = ends[-1] if ends and ends[-1] > size // 2 else window.rfind(" ")
        cut = min(cut, size) if cut > 0 else size
        pieces.append(text[:cut].strip())
        text = text[cut:].strip()
    return [p for p in [*pieces, text] if p]


def tail(text: str, length: int) -> str:
    """The last words of a text."""
    if length == 0 or len(text) <= length:
        return ""
    return text[-length:].partition(" ")[2].strip()
