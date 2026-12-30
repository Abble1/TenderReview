"""Bounded, page-aware PDF extraction. Page numbers are physical, 1-based."""
from dataclasses import dataclass
from pathlib import Path
import re
import pymupdf

MAX_FILES = 20
MAX_FILE_BYTES = 32 * 1024 * 1024
MAX_TOTAL_BYTES = 80 * 1024 * 1024
MAX_PAGES = 1000
MAX_PAGE_CHARS = 60_000

def normalize(text):
    return re.sub(r"\s+", " ", text).strip()

@dataclass
class Page:
    doc_id: str
    page: int
    text: str
    addendum: int

@dataclass
class Document:
    id: str
    filename: str
    pages: list[Page]
    addendum: int
    kind: str
    source_url: str | None = None

    def metadata(self):
        return {"id": self.id, "filename": self.filename, "page_count":len(self.pages),
                "addendum":self.addendum or None,"kind":self.kind,
                "source_url":self.source_url,
                "unreadable_pages":sum(not p.text for p in self.pages)}

def extract_pdf(content, filename, doc_id, source_url=None, page_limit=MAX_PAGES):
    if not content or len(content)>MAX_FILE_BYTES: raise ValueError("Empty PDF or exceeds 32 MB file limit.")
    if not content.startswith(b"%PDF-"): raise ValueError("Not a valid PDF header.")
    with pymupdf.open(stream=content, filetype="pdf") as pdf:
        if pdf.needs_pass: raise ValueError("Encrypted PDFs are not supported.")
        if not 1 <= len(pdf) <= page_limit: raise ValueError("PDF page limit exceeded or empty PDF.")
        cover=normalize(pdf[0].get_text()[:5000])
        match=re.search(r"\bADDENDUM\s*(?:NO\.?|#)?\s*(\d+)\b", cover[:250], re.I)
        order=int(match.group(1)) if match else 0
        kind="Addendum" if order else ("Drawings" if re.search(r"issued for tender", cover, re.I) and not re.search(r"request for proposal|request for tender",cover,re.I) else "Tender document")
        pages=[Page(doc_id,i+1,normalize(p.get_text()[:MAX_PAGE_CHARS]),order) for i,p in enumerate(pdf)]
    return Document(doc_id,Path(filename).name,pages,order,kind,source_url)
