"""Multi-Format Document Ingestion Service (PDF RFP/KAK/TOR, DOCX, TXT/MD, Email Threads).

Extracts structured text with page/section attribution, identifies email thread
metadata (participants, subject, hidden urgency/action items), and enforces
pre-LLM PII redaction before returning clean content to downstream RAG & analysis.
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass

from docx import Document as DocxDocument
from pypdf import PdfReader

from app.schemas.rfp import PIIRedactionReport
from app.services.pii_guardrail import redact_pii


@dataclass
class IngestedSource:
    filename: str
    source_type: str  # "pdf" | "docx" | "email_thread" | "text"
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
    """Heuristically detect whether pasted text is an email thread."""
    markers = [
        r"(?mi)^from:\s+.+",
        r"(?mi)^to:\s+.+",
        r"(?mi)^subject:\s+.+",
        r"(?mi)^cc:\s+.+",
        r"(?mi)^sent:\s+.+",
        r"(?mi)^date:\s+.+",
    ]
    hits = sum(1 for pattern in markers if re.search(pattern, text))
    return hits >= 2


def parse_email_thread_metadata(text: str) -> dict[str, list[str] | str]:
    """Extract sanitized structural cues (subjects, message count, key asks) from email threads."""
    subjects = list(dict.fromkeys(re.findall(r"(?mi)^subject:\s*(.+)$", text)))
    from_lines = re.findall(r"(?mi)^from:\s*(.+)$", text)
    # Strip raw email addresses from sender names for safe metadata display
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


def extract_pdf_bytes(filename: str, raw_bytes: bytes) -> IngestedSource:
    """Extract text page-by-page from a PDF (RFP / KAK / TOR) with page markers."""
    reader = PdfReader(io.BytesIO(raw_bytes))
    pages_out: list[str] = []
    for idx, page in enumerate(reader.pages, start=1):
        txt = (page.extract_text() or "").strip()
        if txt:
            pages_out.append(f"[Halaman {idx}]\n{txt}")
    full_text = "\n\n".join(pages_out).strip()
    return IngestedSource(
        filename=filename,
        source_type="pdf",
        page_count=len(reader.pages),
        char_count=len(full_text),
        extracted_text=full_text,
    )


def extract_docx_bytes(filename: str, raw_bytes: bytes) -> IngestedSource:
    """Extract paragraphs and tables from a Word .docx RFP/KAK/TOR file."""
    doc = DocxDocument(io.BytesIO(raw_bytes))
    parts: list[str] = []
    for para in doc.paragraphs:
        if para.text.strip():
            parts.append(para.text.strip())
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip().replace("\n", " ") for c in row.cells if c.text.strip()]
            if cells:
                parts.append(" | ".join(cells))
    full_text = "\n".join(parts).strip()
    return IngestedSource(
        filename=filename,
        source_type="docx",
        page_count=max(1, len(parts) // 35 + 1),
        char_count=len(full_text),
        extracted_text=full_text,
    )


def extract_text_bytes(filename: str, raw_bytes: bytes) -> IngestedSource:
    """Decode TXT/MD/EML files and detect if content is an email thread."""
    decoded = raw_bytes.decode("utf-8", errors="replace").strip()
    is_email = detect_email_thread(decoded)
    return IngestedSource(
        filename=filename,
        source_type="email_thread" if is_email else "text",
        page_count=1,
        char_count=len(decoded),
        extracted_text=decoded,
        email_metadata=parse_email_thread_metadata(decoded) if is_email else None,
    )


def ingest_inputs(
    pasted_text: str = "",
    uploaded_files: list[tuple[str, bytes]] | None = None,
) -> IngestionBundle:
    """Combine pasted text/email thread and uploaded PDF/DOCX/TXT files with PII redaction."""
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
        lower = filename.lower()
        if lower.endswith(".pdf"):
            sources.append(extract_pdf_bytes(filename, raw_bytes))
        elif lower.endswith(".docx"):
            sources.append(extract_docx_bytes(filename, raw_bytes))
        elif lower.endswith((".txt", ".md", ".eml", ".csv")):
            sources.append(extract_text_bytes(filename, raw_bytes))
        else:
            raise ValueError(
                f"Format file tidak didukung: '{filename}'. Gunakan PDF, DOCX, TXT, MD, atau EML."
            )

    if not sources:
        raise ValueError("Minimal masukkan teks/email brief atau unggah 1 dokumen (PDF/DOCX/TXT).")

    sections: list[str] = []
    for src in sources:
        if not src.extracted_text:
            continue
        sections.append(f"=== SUMBER: {src.filename} ({src.source_type.upper()}) ===\n{src.extracted_text}")

    combined_raw = "\n\n".join(sections).strip()
    if len(combined_raw) < 20:
        raise ValueError("Konten dokumen terlalu singkat untuk dianalisis (minimal 20 karakter).")

    sanitization = redact_pii(combined_raw)
    source_types = {s.source_type for s in sources}
    if len(source_types) > 1:
        detected_mode = "multi_source"
    else:
        detected_mode = next(iter(source_types))

    return IngestionBundle(
        combined_raw_text=combined_raw,
        combined_sanitized_text=sanitization.sanitized_text,
        pii_report=sanitization.report,
        sources=sources,
        detected_input_mode=detected_mode,
    )
