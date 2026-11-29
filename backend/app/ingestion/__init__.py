"""Ingestion package."""

from .chunking import DocumentChunk, DocumentChunker, segment_sentences_with_spans
from .jobs import IngestionJob, get_job, get_job_by_document, submit_ingestion_job
from .parser import DocumentParser, DocumentSection, PageSpan, ParsedDocument, UnsupportedDocumentError

__all__ = [
    "DocumentParser",
    "DocumentSection",
    "ParsedDocument",
    "PageSpan",
    "UnsupportedDocumentError",
    "DocumentChunk",
    "DocumentChunker",
    "segment_sentences_with_spans",
    "IngestionJob",
    "get_job",
    "get_job_by_document",
    "submit_ingestion_job",
]
