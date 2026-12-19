"""Multi-Format RFP / KAK / TOR / BoQ / Email Thread Ingestion Service (v5.0).

Supports PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, EML, and pasted Email/WhatsApp threads
with page/slide attribution and pre-LLM PII redaction.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from app.schemas.rfp import PIIRedactionReport
from app.services.pii_guardrail import redact_pii
from app.services.seller_context_store import extract_document_pages


@dataclass
class IngestedSource:
    filename: str
    source_type: str
    page_count: int
    char_count: int
    extracted_text: str
    email_metadata: dict[str, list[str] | str] | None = None


@dataclass
class IngestionBundle:
    combined_raw_text: str
    combined_sanitized_text: str
    pii_report: PIIRedactionReport
    sources: list[IngestedSource]
    detected_input_mode: str


def detect_email_thread(text: str) -> bool:
    markers = [r"(?mi)^from:\s+.+", r"(?mi)^to:\s+.+", r"(?mi)^subject:\s+.+", r"(?mi)^cc:\s+.+", r"(?mi)^sent:\s+.+", r"(?mi)^date:\s+.+"]
    return sum(1 for p in markers if re.search(p, text)) >= 2


def parse_email_thread_metadata(text: str) -> dict[str, list[str] | str]:
    subjects = list(dict.fromkeys(re.findall(r"(?mi)^subject:\s*(.+)$", text)))
    from_lines = re.findall(r"(?mi)^from:\s*(.+)$", text)
    sender_names: list[str] = []
    for line in from_lines:
        name = re.sub(r"<[^>]+>", "", line).strip().strip('"')
        if name and name not in sender_names:
            sender_names.append(name)
    dates = re.findall(r"(?mi)^(?:date|sent):\s*(.+)$", text)
    return {
        "subject": subjects[0].strip() if subjects else "Email Thread Brief",
        "message_count": str(max(1, len(from_lines))),
        "participants": sender_names[:8],
        "dates": [d.strip() for d in dates[:6]],
    }


def extract_uploaded_file(filename: str, raw_bytes: bytes) -> IngestedSource:
    ext = Path(filename).suffix.lower()
    allowed = (".pdf", ".docx", ".pptx", ".xlsx", ".xlsm", ".csv", ".txt", ".md", ".eml")
    if ext not in allowed:
        raise ValueError(f"Format file tidak didukung: '{filename}'. Gunakan PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, atau EML.")

    pages, page_count = extract_document_pages(filename, raw_bytes)
    joined = "\n\n".join(f"[Halaman/Slide {p}]\n{txt}" for p, txt in pages).strip()
    is_email = ext in (".txt", ".eml") and detect_email_thread(joined)
    src_type = "email_thread" if is_email else ext.lstrip(".")
    return IngestedSource(
        filename=filename,
        source_type=src_type,
        page_count=max(1, page_count),
        char_count=len(joined),
        extracted_text=joined,
        email_metadata=parse_email_thread_metadata(joined) if is_email else None,
    )


def ingest_inputs(
    pasted_text: str = "",
    uploaded_files: list[tuple[str, bytes]] | None = None,
) -> IngestionBundle:
    sources: list[IngestedSource] = []

    if pasted_text and pasted_text.strip():
        clean_pasted = pasted_text.strip()
        is_email = detect_email_thread(clean_pasted)
        sources.append(
            IngestedSource(
                filename="pasted-email-thread.eml" if is_email else "direct-brief.txt",
                source_type="email_thread" if is_email else "text",
                page_count=1,
                char_count=len(clean_pasted),
                extracted_text=clean_pasted,
                email_metadata=parse_email_thread_metadata(clean_pasted) if is_email else None,
            )
        )

    for filename, raw_bytes in uploaded_files or []:
        sources.append(extract_uploaded_file(filename, raw_bytes))

    if not sources:
        raise ValueError("Minimal masukkan teks/email brief atau unggah 1 dokumen (PDF/DOCX/PPTX/XLSX/TXT).")

    sections = [
        f"=== SUMBER: {src.filename} ({src.source_type.upper()}) ===\n{src.extracted_text}"
        for src in sources
        if src.extracted_text
    ]
    combined_raw = "\n\n".join(sections).strip()
    if len(combined_raw) < 15:
        raise ValueError("Konten dokumen terlalu singkat untuk dianalisis (minimal 15 karakter).")

    sanitization = redact_pii(combined_raw)
    source_types = {s.source_type for s in sources}
    detected_mode = "multi_source" if len(source_types) > 1 else next(iter(source_types))

    return IngestionBundle(
        combined_raw_text=combined_raw,
        combined_sanitized_text=sanitization.sanitized_text,
        pii_report=sanitization.report,
        sources=sources,
        detected_input_mode=detected_mode,
    )
