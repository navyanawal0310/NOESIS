"""Adaptive Contextual Document Chunking with Exact Offset Preservation."""

import re
from typing import List, Optional, Tuple

from pydantic import BaseModel, Field

from backend.app.config import settings
from backend.app.ingestion.parser import DocumentSection, PageSpan, ParsedDocument

_ABBREV_WORDS = {
    "dr", "prof", "mr", "mrs", "ms", "inc", "ltd", "corp", "co",
    "st", "jr", "sr", "vs", "fig", "eq", "no", "vol", "al",
}

_UNRESOLVED_PRONOUN_RE = re.compile(
    r"^\s*(?:she|he|they|their|his|her|it|its|this company|this lab|this organization|this institute|the institute|the lab|the company)\b",
    re.IGNORECASE,
)


class DocumentChunk(BaseModel):
    """Discrete text chunk with exact provenance offsets mapped to the source document."""

    chunk_id: str = Field(..., description="Unique chunk identifier (e.g. chk_doc123_01)")
    document_id: str = Field(..., description="Origin document ID")
    chunk_index: int = Field(..., description="0-based sequence index")
    text: str = Field(..., description="Chunk text content")
    char_offset_start: int = Field(..., ge=0, description="Exact start index in raw_text")
    char_offset_end: int = Field(..., ge=0, description="Exact end index in raw_text")
    page_start: int = Field(default=1, description="Primary starting page number")
    page_end: int = Field(default=1, description="Primary ending page number")
    approx_tokens: int = Field(..., description="Estimated token count (~4 chars per token)")
    section_title: Optional[str] = Field(default=None, description="Enclosing section heading if detected")
    section_kind: str = Field(default="body", description="Dominant structural kind in chunk")
    leading_context: Optional[str] = Field(
        default=None,
        description="Optional section or antecedent context prior to chunk start for coreference disambiguation",
    )


def segment_sentences_with_spans(raw_text: str) -> List[Tuple[int, int]]:
    """Splits raw_text into exact (start, end) sentence/line spans without breaking on common abbreviations."""
    if not raw_text:
        return []

    spans: List[Tuple[int, int]] = []
    n = len(raw_text)
    seg_start = 0

    def _skip_ws(idx: int) -> int:
        while idx < n and raw_text[idx].isspace():
            idx += 1
        return idx

    seg_start = _skip_ws(0)
    i = seg_start

    while i < n:
        ch = raw_text[i]
        # Paragraph break or explicit line break before heading/list item
        if ch == "\n":
            # Look ahead for blank line or list/heading boundary
            j = i + 1
            while j < n and raw_text[j] in " \t":
                j += 1
            if j < n and raw_text[j] == "\n":
                end_pos = i
                while end_pos > seg_start and raw_text[end_pos - 1] in " \t":
                    end_pos -= 1
                if end_pos > seg_start:
                    spans.append((seg_start, end_pos))
                seg_start = _skip_ws(j + 1)
                i = seg_start
                continue
        elif ch in ".!?":
            next_ch = raw_text[i + 1] if i + 1 < n else ""
            if not next_ch or next_ch.isspace():
                # Check if period belongs to honorific/abbreviation or initial (e.g. "Dr.", "U.S.")
                is_abbrev = False
                if ch == ".":
                    k = i - 1
                    while k >= seg_start and raw_text[k].isalpha():
                        k -= 1
                    word = raw_text[k + 1 : i].lower()
                    if word in _ABBREV_WORDS or (len(word) == 1 and word.isalpha()):
                        is_abbrev = True
                if not is_abbrev:
                    end_pos = i + 1
                    if end_pos > seg_start:
                        spans.append((seg_start, end_pos))
                    seg_start = _skip_ws(end_pos)
                    i = seg_start
                    continue
        i += 1

    if seg_start < n:
        end_pos = n
        while end_pos > seg_start and raw_text[end_pos - 1].isspace():
            end_pos -= 1
        if end_pos > seg_start:
            spans.append((seg_start, end_pos))

    return spans


class DocumentChunker:
    """Splits document text into adaptive contextual chunks along sentence/section boundaries

    while strictly preserving exact character offsets into the source document.
    """

    def __init__(
        self,
        chunk_size_chars: Optional[int] = None,
        chunk_overlap_chars: Optional[int] = None,
        context_length_tokens: Optional[int] = None,
        max_output_tokens: Optional[int] = None,
    ):
        ctx_tokens = context_length_tokens or settings.OLLAMA_CONTEXT_LENGTH
        out_tokens = max_output_tokens or settings.OLLAMA_MAX_GENERATED_TOKENS
        # Reserve ~450 tokens for system prompt, schema, and candidate entities
        budget_chars = max(400, (ctx_tokens - out_tokens - 450) * 4)

        requested_size = chunk_size_chars or settings.CHUNK_SIZE_CHARS
        self.chunk_size = min(requested_size, budget_chars) if chunk_size_chars is None else requested_size
        self.chunk_overlap = (
            chunk_overlap_chars if chunk_overlap_chars is not None else min(settings.CHUNK_OVERLAP_CHARS, self.chunk_size // 2)
        )

        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("chunk_overlap must be strictly less than chunk_size")

    def _determine_pages(self, char_start: int, char_end: int, page_spans: List[PageSpan]) -> Tuple[int, int]:
        """Resolves the 1-based page numbers covering [char_start:char_end]."""
        if not page_spans:
            return 1, 1

        start_page = page_spans[0].page_number
        end_page = page_spans[-1].page_number

        for span in page_spans:
            if span.char_start <= char_start < span.char_end:
                start_page = span.page_number
            if span.char_start < char_end <= span.char_end:
                end_page = span.page_number

        return start_page, end_page

    def _section_for_span(
        self,
        char_start: int,
        char_end: int,
        sections: List[DocumentSection],
    ) -> Tuple[Optional[str], str]:
        if not sections:
            return None, "body"
        overlapping = [s for s in sections if s.char_start < char_end and s.char_end > char_start]
        if not overlapping:
            return None, "body"
        for s in overlapping:
            if s.title:
                return s.title, s.kind
        return overlapping[0].title, overlapping[0].kind

    def chunk_document(self, doc: ParsedDocument) -> List[DocumentChunk]:
        """Chunks a ParsedDocument along sentence/paragraph boundaries with pronoun-aware contextual overlap."""
        raw_text = doc.raw_text
        text_len = len(raw_text)

        if text_len == 0 or not raw_text.strip():
            return []

        if text_len <= self.chunk_size:
            p_start, p_end = self._determine_pages(0, text_len, doc.page_spans)
            sec_title, sec_kind = self._section_for_span(0, text_len, doc.sections)
            return [
                DocumentChunk(
                    chunk_id=f"chk_{doc.document_id}_01",
                    document_id=doc.document_id,
                    chunk_index=0,
                    text=raw_text,
                    char_offset_start=0,
                    char_offset_end=text_len,
                    page_start=p_start,
                    page_end=p_end,
                    approx_tokens=max(1, text_len // 4),
                    section_title=sec_title or doc.title,
                    section_kind=sec_kind,
                )
            ]

        sent_spans = segment_sentences_with_spans(raw_text)
        if not sent_spans:
            return []

        # Break any oversized single sentence spanning > self.chunk_size safely on whitespace
        bounded_spans: List[Tuple[int, int]] = []
        for s_start, s_end in sent_spans:
            if s_end - s_start <= self.chunk_size:
                bounded_spans.append((s_start, s_end))
            else:
                cur = s_start
                while cur < s_end:
                    nxt = min(cur + self.chunk_size, s_end)
                    if nxt < s_end:
                        ws = raw_text.rfind(" ", cur + self.chunk_size // 2, nxt)
                        if ws > cur:
                            nxt = ws + 1
                    bounded_spans.append((cur, nxt))
                    cur = nxt

        chunks: List[DocumentChunk] = []
        idx = 0
        chunk_idx = 0
        n_sents = len(bounded_spans)

        while idx < n_sents:
            # If the starting sentence has an unresolved pronoun, pull back one preceding sentence if fits
            start_idx = idx
            if start_idx > 0:
                first_sent = raw_text[bounded_spans[start_idx][0] : bounded_spans[start_idx][1]]
                if _UNRESOLVED_PRONOUN_RE.match(first_sent):
                    prev_span = bounded_spans[start_idx - 1]
                    if bounded_spans[start_idx][1] - prev_span[0] <= self.chunk_size:
                        start_idx -= 1

            c_start = bounded_spans[start_idx][0]
            end_idx = start_idx

            while end_idx + 1 < n_sents:
                cand_end = bounded_spans[end_idx + 1][1]
                if cand_end - c_start <= self.chunk_size:
                    end_idx += 1
                else:
                    break

            c_end = bounded_spans[end_idx][1]
            chunk_text = raw_text[c_start:c_end]
            p_start, p_end = self._determine_pages(c_start, c_end, doc.page_spans)
            sec_title, sec_kind = self._section_for_span(c_start, c_end, doc.sections)

            leading_ctx: Optional[str] = None
            if start_idx > 0:
                prev_s, prev_e = bounded_spans[start_idx - 1]
                leading_ctx = raw_text[prev_s:prev_e].strip()
                if sec_title:
                    leading_ctx = f"[Section: {sec_title}] {leading_ctx}"
            elif sec_title:
                leading_ctx = f"[Section: {sec_title}]"

            chunks.append(
                DocumentChunk(
                    chunk_id=f"chk_{doc.document_id}_{chunk_idx + 1:02d}",
                    document_id=doc.document_id,
                    chunk_index=chunk_idx,
                    text=chunk_text,
                    char_offset_start=c_start,
                    char_offset_end=c_end,
                    page_start=p_start,
                    page_end=p_end,
                    approx_tokens=max(1, len(chunk_text) // 4),
                    section_title=sec_title or doc.title,
                    section_kind=sec_kind,
                    leading_context=leading_ctx,
                )
            )
            chunk_idx += 1

            if end_idx >= n_sents - 1:
                break

            # Advance to next index keeping sentence-aligned overlap within chunk_overlap
            next_idx = end_idx + 1
            if self.chunk_overlap > 0:
                overlap_start_idx = end_idx
                while overlap_start_idx > start_idx + 1:
                    prev_candidate_start = bounded_spans[overlap_start_idx - 1][0]
                    if c_end - prev_candidate_start <= self.chunk_overlap:
                        overlap_start_idx -= 1
                    else:
                        break
                if overlap_start_idx <= end_idx and (c_end - bounded_spans[overlap_start_idx][0]) <= self.chunk_overlap:
                    next_idx = overlap_start_idx

            if next_idx <= idx:
                next_idx = end_idx + 1
            idx = next_idx

        return chunks
