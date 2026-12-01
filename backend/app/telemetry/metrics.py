"""Unified Request-Level Telemetry and Lightweight Hardware Profiling."""

from __future__ import annotations

import contextlib
import ctypes
import logging
import os
import subprocess
import sys
import threading
import time
import uuid
from typing import Any, Dict, Iterator, List, Optional, Tuple

from pydantic import BaseModel, ConfigDict, Field

logger = logging.getLogger("noesis.telemetry")

_THREAD_LOCAL = threading.local()


class HardwareSnapshot(BaseModel):
    """Lightweight hardware telemetry snapshot without heavyweight external dependencies."""

    model_config = ConfigDict(protected_namespaces=())

    process_rss_mb: Optional[float] = None
    process_peak_ram_mb: Optional[float] = None
    cpu_time_ms: float = 0.0
    cpu_utilization_pct: Optional[float] = None
    gpu_memory_used_mb: Optional[float] = None
    gpu_memory_total_mb: Optional[float] = None
    graph_memory_estimate_kb: Optional[float] = None
    telemetry_notes: List[str] = Field(default_factory=list)


class LLMCallEvent(BaseModel):
    """Detailed per-attempt or per-call telemetry emitted by an LLM provider."""

    model_config = ConfigDict(protected_namespaces=())

    model_id: str
    model_digest: Optional[str] = None
    purpose: str = "inference"  # inference | extraction | compilation | repair | rag
    attempt: int = 1
    succeeded: bool = True
    is_retry: bool = False
    is_repair: bool = False
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None
    model_loading_duration_ms: Optional[float] = None
    neural_inference_duration_ms: float = 0.0
    is_cold_start: bool = False
    error: Optional[str] = None


class RequestTelemetry(BaseModel):
    """Comprehensive, non-extractive request-level telemetry record."""

    model_config = ConfigDict(protected_namespaces=())

    request_id: str = Field(default_factory=lambda: f"req_{uuid.uuid4().hex[:12]}")
    operation_type: str = "unknown"
    model_id: Optional[str] = None
    model_digest: Optional[str] = None
    model_calls: int = 0
    failed_model_calls: int = 0
    retry_calls: int = 0
    repair_calls: int = 0
    prompt_tokens: Optional[int] = 0
    completion_tokens: Optional[int] = 0
    model_loading_duration_ms: Optional[float] = 0.0
    neural_inference_duration_ms: Optional[float] = 0.0
    retrieval_duration_ms: Optional[float] = None
    entity_resolution_duration_ms: Optional[float] = None
    compilation_duration_ms: Optional[float] = None
    validation_duration_ms: Optional[float] = None
    graph_traversal_duration_ms: Optional[float] = None
    evidence_analysis_duration_ms: Optional[float] = None
    serialization_duration_ms: Optional[float] = None
    end_to_end_latency_ms: float = 0.0
    cache_hits: int = 0
    cache_misses: int = 0
    plan_cache_hits: int = 0
    template_reuse_hits: int = 0
    extraction_cache_hits: int = 0
    answer_cache_hits: int = 0
    graph_revision: Optional[str] = None
    llm_call_events: List[LLMCallEvent] = Field(default_factory=list)
    hardware: Optional[HardwareSnapshot] = None

    def summary_dict(self) -> Dict[str, Any]:
        """Returns compact telemetry dictionary suitable for API metadata and benchmark rows."""
        return self.model_dump(exclude={"llm_call_events"})


def _get_windows_process_memory_mb() -> Tuple[Optional[float], Optional[float]]:
    """Queries Win32 GetProcessMemoryInfo via ctypes without external dependencies."""
    if sys.platform != "win32":
        return None, None
    try:
        class _PROCESS_MEMORY_COUNTERS(ctypes.Structure):
            _fields_ = [
                ("cb", ctypes.c_uint32),
                ("PageFaultCount", ctypes.c_uint32),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]

        counters = _PROCESS_MEMORY_COUNTERS()
        counters.cb = ctypes.sizeof(_PROCESS_MEMORY_COUNTERS)
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.GetCurrentProcess.restype = ctypes.c_void_p
        handle = k32.GetCurrentProcess()
        fn = getattr(k32, "K32GetProcessMemoryInfo", None)
        if fn is None:
            fn = ctypes.WinDLL("psapi", use_last_error=True).GetProcessMemoryInfo
        fn.argtypes = [ctypes.c_void_p, ctypes.POINTER(_PROCESS_MEMORY_COUNTERS), ctypes.c_uint32]
        fn.restype = ctypes.c_int
        ok = fn(handle, ctypes.byref(counters), counters.cb)
        if ok:
            rss_mb = round(counters.WorkingSetSize / (1024 * 1024), 3)
            peak_mb = round(counters.PeakWorkingSetSize / (1024 * 1024), 3)
            return rss_mb, peak_mb
    except Exception:
        return None, None
    return None, None


def _get_process_memory_mb() -> Tuple[Optional[float], Optional[float]]:
    rss, peak = _get_windows_process_memory_mb()
    if rss is not None:
        return rss, peak
    try:
        import resource  # type: ignore

        usage = resource.getrusage(resource.RUSAGE_SELF)
        peak_kb = float(usage.ru_maxrss)
        if sys.platform == "darwin":
            peak_mb = round(peak_kb / (1024 * 1024), 3)
        else:
            peak_mb = round(peak_kb / 1024, 3)
        return peak_mb, peak_mb
    except Exception:
        return None, None


def probe_gpu_memory_mb(timeout_seconds: float = 1.5) -> Tuple[Optional[float], Optional[float], Optional[str]]:
    """Queries nvidia-smi if available. Returns (used_mb, total_mb, note)."""
    try:
        proc = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return None, None, "nvidia-smi returned non-zero or empty output"
        first_line = proc.stdout.strip().splitlines()[0]
        parts = [p.strip() for p in first_line.split(",")]
        if len(parts) >= 2:
            return float(parts[0]), float(parts[1]), None
        return None, None, "Unexpected nvidia-smi output format"
    except Exception as exc:
        return None, None, f"GPU telemetry unavailable: {exc}"


def estimate_graph_memory_kb(repo: Any) -> Optional[float]:
    """Estimates resident Python memory consumed by entities, claims, evidence, documents, and indexes."""
    if repo is None or not hasattr(repo, "entities"):
        return None
    total_bytes = 0
    seen_ids: set[int] = set()

    def _add_obj(obj: Any) -> None:
        nonlocal total_bytes
        oid = id(obj)
        if oid in seen_ids:
            return
        seen_ids.add(oid)
        total_bytes += sys.getsizeof(obj)

    for attr in ("entities", "claims", "evidence", "documents", "contradictions"):
        container = getattr(repo, attr, None)
        if isinstance(container, dict):
            _add_obj(container)
            for k, v in container.items():
                _add_obj(k)
                _add_obj(v)
                if hasattr(v, "__dict__"):
                    _add_obj(v.__dict__)
                    for fv in v.__dict__.values():
                        _add_obj(fv)
        elif isinstance(container, set):
            _add_obj(container)
            for item in container:
                _add_obj(item)

    for idx_attr in (
        "subject_to_claims",
        "object_to_claims",
        "predicate_to_claims",
        "claim_to_evidence",
        "document_to_evidence",
        "document_to_claims",
        "contradiction_adjacency",
        "adj_outgoing",
        "adj_incoming",
    ):
        idx_map = getattr(repo, idx_attr, None)
        if isinstance(idx_map, dict):
            _add_obj(idx_map)
            for k, v in idx_map.items():
                _add_obj(k)
                _add_obj(v)
    return round(total_bytes / 1024.0, 2)


def capture_hardware_snapshot(
    cpu_start_time: Optional[float] = None,
    wall_start_time: Optional[float] = None,
    repo: Any = None,
    include_gpu: bool = False,
) -> HardwareSnapshot:
    """Captures current process RAM, CPU utilization, optional GPU VRAM, and graph footprint."""
    rss_mb, peak_mb = _get_process_memory_mb()
    notes: List[str] = []
    if rss_mb is None:
        notes.append("Process RSS telemetry unavailable on this platform")

    cpu_now = time.process_time()
    wall_now = time.perf_counter()
    cpu_ms = round((cpu_now - cpu_start_time) * 1000.0, 3) if cpu_start_time is not None else round(cpu_now * 1000.0, 3)

    cpu_pct: Optional[float] = None
    if cpu_start_time is not None and wall_start_time is not None:
        wall_elapsed = wall_now - wall_start_time
        if wall_elapsed > 1e-6:
            cpu_count = os.cpu_count() or 1
            cpu_pct = round(min(100.0, ((cpu_now - cpu_start_time) / wall_elapsed) * 100.0 / cpu_count), 2)
        else:
            cpu_pct = None

    gpu_used = None
    gpu_total = None
    if include_gpu:
        gpu_used, gpu_total, gpu_note = probe_gpu_memory_mb()
        if gpu_note:
            notes.append(gpu_note)
    else:
        notes.append("GPU polling skipped for lightweight operation")

    graph_kb = estimate_graph_memory_kb(repo)
    return HardwareSnapshot(
        process_rss_mb=rss_mb,
        process_peak_ram_mb=peak_mb,
        cpu_time_ms=cpu_ms,
        cpu_utilization_pct=cpu_pct,
        gpu_memory_used_mb=gpu_used,
        gpu_memory_total_mb=gpu_total,
        graph_memory_estimate_kb=graph_kb,
        telemetry_notes=notes,
    )


class TelemetryCollector:
    """Mutable collector accumulating provider calls, stage timings, and cache counters within a scope."""

    def __init__(self, operation_type: str, request_id: Optional[str] = None, include_gpu: bool = False):
        self.telemetry = RequestTelemetry(
            request_id=request_id or f"req_{uuid.uuid4().hex[:12]}",
            operation_type=operation_type,
        )
        self._include_gpu = include_gpu
        self._wall_start = time.perf_counter()
        self._cpu_start = time.process_time()
        self._purpose_stack: List[str] = ["inference"]
        self._prompt_tokens_unknown = False
        self._completion_tokens_unknown = False
        self._load_dur_unknown = False

    @contextlib.contextmanager
    def purpose(self, label: str) -> Iterator[None]:
        self._purpose_stack.append(label)
        try:
            yield
        finally:
            self._purpose_stack.pop()

    @property
    def current_purpose(self) -> str:
        return self._purpose_stack[-1] if self._purpose_stack else "inference"

    def record_llm_event(self, event: LLMCallEvent) -> None:
        self.telemetry.llm_call_events.append(event)
        self.telemetry.model_id = event.model_id
        if event.model_digest:
            self.telemetry.model_digest = event.model_digest

        self.telemetry.model_calls += 1
        if not event.succeeded:
            self.telemetry.failed_model_calls += 1
        if event.is_retry:
            self.telemetry.retry_calls += 1
        if event.is_repair or event.purpose == "repair":
            self.telemetry.repair_calls += 1

        self.telemetry.neural_inference_duration_ms = round(
            (self.telemetry.neural_inference_duration_ms or 0.0) + float(event.neural_inference_duration_ms or 0.0),
            3,
        )

        if event.prompt_tokens is None:
            self._prompt_tokens_unknown = True
            self.telemetry.prompt_tokens = None if self.telemetry.model_calls == 1 else self.telemetry.prompt_tokens
        elif not self._prompt_tokens_unknown:
            self.telemetry.prompt_tokens = (self.telemetry.prompt_tokens or 0) + int(event.prompt_tokens)

        if event.completion_tokens is None:
            self._completion_tokens_unknown = True
            self.telemetry.completion_tokens = None if self.telemetry.model_calls == 1 else self.telemetry.completion_tokens
        elif not self._completion_tokens_unknown:
            self.telemetry.completion_tokens = (self.telemetry.completion_tokens or 0) + int(event.completion_tokens)

        if event.model_loading_duration_ms is None:
            self._load_dur_unknown = True
            self.telemetry.model_loading_duration_ms = (
                None if self.telemetry.model_calls == 1 else self.telemetry.model_loading_duration_ms
            )
        elif not self._load_dur_unknown:
            self.telemetry.model_loading_duration_ms = round(
                (self.telemetry.model_loading_duration_ms or 0.0) + float(event.model_loading_duration_ms),
                3,
            )

    def finalize(self, repo: Any = None) -> RequestTelemetry:
        self.telemetry.end_to_end_latency_ms = round((time.perf_counter() - self._wall_start) * 1000.0, 3)
        self.telemetry.hardware = capture_hardware_snapshot(
            cpu_start_time=self._cpu_start,
            wall_start_time=self._wall_start,
            repo=repo,
            include_gpu=self._include_gpu,
        )
        return self.telemetry


def get_active_telemetry() -> Optional[TelemetryCollector]:
    stack = getattr(_THREAD_LOCAL, "telemetry_stack", None)
    if stack:
        return stack[-1]
    return None


@contextlib.contextmanager
def telemetry_scope(
    operation_type: str,
    request_id: Optional[str] = None,
    include_gpu: bool = False,
    repo: Any = None,
) -> Iterator[TelemetryCollector]:
    """Thread-local context manager capturing all LLM calls and request metrics within a scope."""
    if not hasattr(_THREAD_LOCAL, "telemetry_stack"):
        _THREAD_LOCAL.telemetry_stack = []
    collector = TelemetryCollector(operation_type=operation_type, request_id=request_id, include_gpu=include_gpu)
    _THREAD_LOCAL.telemetry_stack.append(collector)
    try:
        yield collector
    finally:
        _THREAD_LOCAL.telemetry_stack.pop()
        collector.finalize(repo=repo)
