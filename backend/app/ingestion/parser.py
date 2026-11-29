"""Structure-Aware Document Parser for PDF, TXT, and Markdown Formats."""

import hashlib
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pydantic import BaseModel, Field

SUPPORTED_EXTENSIONS = {".pdf", ".txt", ".md", ".markdown"}

_MD_HEADING_RE = re.compile(r"^\s{0,3}(#{1,6})\s+(.+?)\s*$")
_NUM_HEADING_RE = re.compile(r"^\s*(\d+(?:\.\d+)*)\s+([A-Z][^\n]{2,80})\s*$")
_LIST_ITEM_RE = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s+.+")
_TABLE_ROW_RE = re.compile(r"^\s*(?:\|.*\|.*|[^\n\t]{2,}(?:\t|\s{3,})[^\n\t]{2,})\s*$")
_REF_HEADER_RE = re.compile(r"^\s*(?:#{1,6}\s*)?(references|bibliography|works cited|citations)\s*:?\s*$", re.I)


class PageSpan(BaseModel):
    """Character offsets corresponding to a physical or logical document page."""

    page_number: int
    char_start: int
    char_end: int


class DocumentSection(BaseModel):
    """Structural segment recognized within a parsed document."""

    section_id: str
    title: Optional[str] = None
    kind: str = Field(..., description="'title', 'heading', 'paragraph', 'list', 'table', or 'references'")
    level: int = 1
    char_start: int
    char_end: int
    page_number: int = 1


class ParsedDocument(BaseModel):
    """Normalized payload resulting from structure-aware document ingestion."""

    document_id: str
    filename: str
    source_type: str
    content_hash: str
    raw_text: str
    normalized_text: str = ""
    normalized_to_raw_offsets: List[int] = Field(default_factory=list)
    title: Optional[str] = None
    sections: List[DocumentSection] = Field(default_factory=list)
    page_spans: List[PageSpan] = Field(default_factory=list)
    total_pages: int = 1
    total_chars: int = 0
    ingestion_timestamp: str
    is_scanned_ocr_required: bool = False
    extraction_limitations: List[str] = Field(default_factory=list)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class UnsupportedDocumentError(Exception):
    """Raised when a file format is unsupported or contains no extractable text."""

    pass


class DocumentParser:
    """Extracts text, structural spans, normalized view with offset mapping, and page boundaries."""

    @staticmethod
    def compute_sha256(content_bytes: bytes) -> str:
        """Computes SHA-256 digest over binary content."""
        return hashlib.sha256(content_bytes).hexdigest()

    @staticmethod
    def build_normalized_mapping(raw_text: str) -> Tuple[str, List[int]]:
        """Builds whitespace-normalized processing text plus char index mapping back to raw_text."""
        if not raw_text:
            return "", []

        norm_chars: List[str] = []
        raw_offsets: List[int] = []
        in_space = False
        newline_run = 0

        for idx, ch in enumerate(raw_text):
            if ch == "\r":
                continue
            if ch == "\n":
                if not norm_chars:
                    continue
                # Preserve at most double newline paragraph boundaries
                if newline_run < 2:
                    if norm_chars[-1] == " ":
                        norm_chars.pop()
                        raw_offsets.pop()
                    norm_chars.append("\n")
                    raw_offsets.append(idx)
                    newline_run += 1
                in_space = False
                continue

            newline_run = 0
            if ch in (" ", "\t", "\u00a0"):
                if not norm_chars or norm_chars[-1] == "\n":
                    continue
                if not in_space:
                    norm_chars.append(" ")
                    raw_offsets.append(idx)
                    in_space = True
            else:
                norm_chars.append(ch)
                raw_offsets.append(idx)
                in_space = False

        while norm_chars and norm_chars[-1] in (" ", "\n"):
            norm_chars.pop()
            raw_offsets.pop()

        return "".join(norm_chars), raw_offsets

    @staticmethod
    def map_normalized_span_to_raw(
        raw_offsets: List[int],
        norm_start: int,
        norm_end: int,
        raw_len: int,
    ) -> Tuple[int, int]:
        """Maps a slice [norm_start:norm_end] in normalized_text back to inclusive raw_text bounds."""
        if not raw_offsets or norm_start < 0 or norm_end <= norm_start:
            return 0, 0
        clamped_start = min(norm_start, len(raw_offsets) - 1)
        clamped_end = min(norm_end - 1, len(raw_offsets) - 1)
        raw_start = raw_offsets[clamped_start]
        raw_end = min(raw_len, raw_offsets[clamped_end] + 1)
        return raw_start, raw_end

    @staticmethod
    def _page_for_offset(char_pos: int, page_spans: List[PageSpan]) -> int:
        for span in page_spans:
            if span.char_start <= char_pos < span.char_end:
                return span.page_number
        return page_spans[-1].page_number if page_spans else 1

    @classmethod
    def extract_structure(
        cls,
        raw_text: str,
        page_spans: List[PageSpan],
    ) -> Tuple[Optional[str], List[DocumentSection], List[str]]:
        """Identifies document title, headings, paragraphs, lists, tables, and reference sections."""
        if not raw_text:
            return None, [], []

        sections: List[DocumentSection] = []
        limitations: List[str] = []
        detected_title: Optional[str] = None
        in_references = False
        has_table = False

        lines = raw_text.splitlines(keepends=True)
        cursor = 0
        para_start: Optional[int] = None
        para_end: int = 0
        current_title: Optional[str] = None
        sec_idx = 0

        def _flush_paragraph() -> None:
            nonlocal para_start, para_end, sec_idx
            if para_start is not None and para_end > para_start:
                sec_idx += 1
                sections.append(
                    DocumentSection(
                        section_id=f"sec_{sec_idx:03d}",
                        title=current_title,
                        kind="references" if in_references else "paragraph",
                        level=2,
                        char_start=para_start,
                        char_end=para_end,
                        page_number=cls._page_for_offset(para_start, page_spans),
                    )
                )
            para_start = None

        for idx_line, line in enumerate(lines):
            line_len = len(line)
            stripped = line.strip()
            line_start = cursor
            line_end = cursor + line_len
            cursor = line_end

            if not stripped:
                _flush_paragraph()
                continue

            if _REF_HEADER_RE.match(stripped):
                _flush_paragraph()
                in_references = True
                current_title = stripped.lstrip("#").strip().rstrip(":")
                sec_idx += 1
                sections.append(
                    DocumentSection(
                        section_id=f"sec_{sec_idx:03d}",
                        title=current_title,
                        kind="references",
                        level=1,
                        char_start=line_start,
                        char_end=line_end,
                        page_number=cls._page_for_offset(line_start, page_spans),
                    )
                )
                continue

            md_m = _MD_HEADING_RE.match(stripped)
            num_m = _NUM_HEADING_RE.match(stripped) if not md_m and len(stripped) < 90 and not stripped.endswith(".") else None
            is_caps_heading = (
                not md_m
                and not num_m
                and 4 <= len(stripped) <= 70
                and stripped.isupper()
                and any(c.isalpha() for c in stripped)
            )

            if md_m or num_m or is_caps_heading:
                _flush_paragraph()
                in_references = False
                if md_m:
                    level = len(md_m.group(1))
                    heading_text = md_m.group(2).strip()
                elif num_m:
                    level = 2
                    heading_text = stripped
                else:
                    level = 1 if idx_line < 3 else 2
                    heading_text = stripped

                if detected_title is None and level == 1:
                    detected_title = heading_text
                current_title = heading_text
                sec_idx += 1
                sections.append(
                    DocumentSection(
                        section_id=f"sec_{sec_idx:03d}",
                        title=heading_text,
                        kind="title" if detected_title == heading_text and sec_idx == 1 else "heading",
                        level=level,
                        char_start=line_start,
                        char_end=line_end,
                        page_number=cls._page_for_offset(line_start, page_spans),
                    )
                )
                continue

            if _TABLE_ROW_RE.match(line.rstrip("\r\n")):
                _flush_paragraph()
                has_table = True
                sec_idx += 1
                sections.append(
                    DocumentSection(
                        section_id=f"sec_{sec_idx:03d}",
                        title=current_title,
                        kind="table",
                        level=2,
                        char_start=line_start,
                        char_end=line_end,
                        page_number=cls._page_for_offset(line_start, page_spans),
                    )
                )
                continue

            if _LIST_ITEM_RE.match(stripped):
                _flush_paragraph()
                sec_idx += 1
                sections.append(
                    DocumentSection(
                        section_id=f"sec_{sec_idx:03d}",
                        title=current_title,
                        kind="references" if in_references else "list",
                        level=2,
                        char_start=line_start,
                        char_end=line_end,
                        page_number=cls._page_for_offset(line_start, page_spans),
                    )
                )
                continue

            if para_start is None:
                para_start = line_start
            para_end = line_end

        _flush_paragraph()

        if detected_title is None and sections:
            first_text = raw_text[sections[0].char_start : sections[0].char_end].strip()
            if 0 < len(first_text) <= 90 and "\n" not in first_text:
                detected_title = first_text

        if has_table:
            limitations.append("tabular_content_flattened")

        return detected_title, sections, limitations

    @classmethod
    def parse_file(
        cls,
        filename: str,
        content_bytes: bytes,
        document_id: Optional[str] = None,
        corpus: str = "real",
    ) -> ParsedDocument:
        """Parses a file payload into a structure-aware ParsedDocument with page and offset metadata."""
        ext = Path(filename).suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            raise UnsupportedDocumentError(
                f"Unsupported file format '{ext}'. Supported formats: {', '.join(sorted(SUPPORTED_EXTENSIONS))}"
            )

        content_hash = cls.compute_sha256(content_bytes)
        doc_id = document_id or f"doc_{content_hash[:12]}"
        now_iso = datetime.now(timezone.utc).isoformat()

        if ext == ".pdf":
            return cls._parse_pdf(doc_id, filename, content_bytes, content_hash, now_iso, corpus)
        elif ext in {".txt", ".md", ".markdown"}:
            return cls._parse_text(doc_id, filename, content_bytes, content_hash, now_iso, ext[1:], corpus)
        else:
            raise UnsupportedDocumentError(f"Handler for extension '{ext}' not found.")

    @classmethod
    def _parse_pdf(
        cls,
        doc_id: str,
        filename: str,
        content_bytes: bytes,
        content_hash: str,
        timestamp: str,
        corpus: str,
    ) -> ParsedDocument:
        """Extracts text from PDF using PyMuPDF (fitz) with per-page character tracking and structure."""
        try:
            import fitz  # PyMuPDF
        except ImportError:
            raise UnsupportedDocumentError("PyMuPDF (fitz) is not installed in the runtime environment.")

        try:
            pdf_doc = fitz.open(stream=content_bytes, filetype="pdf")
        except Exception as e:
            raise UnsupportedDocumentError(f"Failed to open PDF document: {str(e)}")

        total_pages = len(pdf_doc)
        if total_pages == 0:
            raise UnsupportedDocumentError("PDF document contains 0 pages.")

        page_texts: List[str] = []
        page_spans: List[PageSpan] = []
        cumulative_len = 0

        for page_idx in range(total_pages):
            page = pdf_doc[page_idx]
            text = page.get_text() or ""
            norm_page_raw = text.replace("\r\n", "\n")

            start_char = cumulative_len
            end_char = start_char + len(norm_page_raw)
            page_spans.append(PageSpan(page_number=page_idx + 1, char_start=start_char, char_end=end_char))

            page_texts.append(norm_page_raw)
            cumulative_len = end_char

        pdf_doc.close()

        full_text = "".join(page_texts)

        if not full_text.strip():
            return ParsedDocument(
                document_id=doc_id,
                filename=filename,
                source_type="pdf",
                content_hash=content_hash,
                raw_text="",
                normalized_text="",
                normalized_to_raw_offsets=[],
                page_spans=page_spans,
                total_pages=total_pages,
                total_chars=0,
                ingestion_timestamp=timestamp,
                is_scanned_ocr_required=True,
                extraction_limitations=["scanned_pdf_no_extractable_text"],
                metadata={
                    "corpus": corpus,
                    "error": "Scanned document with no extractable text; OCR required but unavailable",
                },
            )

        normalized_text, norm_offsets = cls.build_normalized_mapping(full_text)
        title, sections, limitations = cls.extract_structure(full_text, page_spans)

        return ParsedDocument(
            document_id=doc_id,
            filename=filename,
            source_type="pdf",
            content_hash=content_hash,
            raw_text=full_text,
            normalized_text=normalized_text,
            normalized_to_raw_offsets=norm_offsets,
            title=title,
            sections=sections,
            page_spans=page_spans,
            total_pages=total_pages,
            total_chars=len(full_text),
            ingestion_timestamp=timestamp,
            is_scanned_ocr_required=False,
            extraction_limitations=limitations,
            metadata={"corpus": corpus, "format": "pdf", "section_count": len(sections)},
        )

    @classmethod
    def _parse_text(
        cls,
        doc_id: str,
        filename: str,
        content_bytes: bytes,
        content_hash: str,
        timestamp: str,
        source_type: str,
        corpus: str,
    ) -> ParsedDocument:
        """Parses plain text or Markdown files while preserving exact raw_text and structural sections."""
        try:
            raw_text = content_bytes.decode("utf-8")
        except UnicodeDecodeError:
            try:
                raw_text = content_bytes.decode("latin-1")
            except Exception as e:
                raise UnsupportedDocumentError(f"Text encoding not supported: {str(e)}")

        norm_raw = raw_text.replace("\r\n", "\n")
        if not norm_raw.strip():
            raise UnsupportedDocumentError("Document contains no readable text content.")

        page_spans = [PageSpan(page_number=1, char_start=0, char_end=len(norm_raw))]
        normalized_text, norm_offsets = cls.build_normalized_mapping(norm_raw)
        title, sections, limitations = cls.extract_structure(norm_raw, page_spans)

        return ParsedDocument(
            document_id=doc_id,
            filename=filename,
            source_type=source_type,
            content_hash=content_hash,
            raw_text=norm_raw,
            normalized_text=normalized_text,
            normalized_to_raw_offsets=norm_offsets,
            title=title,
            sections=sections,
            page_spans=page_spans,
            total_pages=1,
            total_chars=len(norm_raw),
            ingestion_timestamp=timestamp,
            is_scanned_ocr_required=False,
            extraction_limitations=limitations,
            metadata={"corpus": corpus, "format": source_type, "section_count": len(sections)},
        )
