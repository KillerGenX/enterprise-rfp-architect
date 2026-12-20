"""Multi-Format RFP / KAK / TOR / BoQ / Email Thread Ingestion Service (v6.0).

Full-document shredder supporting:
- PDF up to 300 pages via PyMuPDF (`pymupdf`/`fitz`) + `pdfplumber` Markdown tables
  + optional Vision OCR for scanned pages (< 60 chars) + `pypdf` fallback.
- DOCX preserving exact XML body order (Paragraph vs Table) with heading context.
- XLSX / XLSM up to 20 sheets & 2,500 rows per sheet (`read_only=True, data_only=True`).
- PPTX up to 120 slides including text shapes, tables, & speaker notes.
- EML parsed with stdlib `email.policy.default` (headers + clean body, skipping binary attachments).
- TXT / MD / CSV clean UTF-8 decoding.
"""

from __future__ import annotations

import csv
import email
import email.policy
import html
import io
import logging
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.core.llm_provider import LiveLLMClient
from app.schemas.rfp import PIIRedactionReport
from app.services.pii_guardrail import redact_pii

logger = logging.getLogger("rfp_architect.ingestor")


@dataclass
class IngestedSource:
    filename: str
    source_type: str
    page_count: int
    char_count: int
    extracted_text: str
    email_metadata: dict[str, list[str] | str] | None = None
    ocr_pages_count: int = 0
    structured_pages: list[dict[str, Any]] | None = None


@dataclass
class IngestionBundle:
    combined_raw_text: str
    combined_sanitized_text: str
    pii_report: PIIRedactionReport
    sources: list[IngestedSource]
    detected_input_mode: str


def detect_email_thread(text: str) -> bool:
    markers = [
        r"(?mi)^from:\s+.+",
        r"(?mi)^to:\s+.+",
        r"(?mi)^subject:\s+.+",
        r"(?mi)^cc:\s+.+",
        r"(?mi)^sent:\s+.+",
        r"(?mi)^date:\s+.+",
    ]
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


def _clean_cell(val: Any) -> str:
    if val is None:
        return ""
    s = re.sub(r"\s+", " ", str(val)).strip()
    return s.replace("|", "\\|")


def _rows_to_markdown_table(rows: list[list[Any]]) -> str:
    cleaned_rows: list[list[str]] = []
    for row in rows:
        if not row:
            continue
        vals = [_clean_cell(c) for c in row]
        if any(vals):
            cleaned_rows.append(vals)
    if not cleaned_rows:
        return ""
    width = max(len(r) for r in cleaned_rows)
    if width == 0:
        return ""
    padded = [r + [""] * (width - len(r)) for r in cleaned_rows]
    header = "| " + " | ".join(padded[0]) + " |"
    sep = "| " + " | ".join(["---"] * width) + " |"
    if len(padded) == 1:
        return "\n".join([header, sep])
    body = ["| " + " | ".join(r) + " |" for r in padded[1:]]
    return "\n".join([header, sep, *body])


def _guess_heading(text: str, current: str = "") -> str:
    for line in (text or "").splitlines():
        cand = line.strip()
        if not cand or len(cand) < 4 or len(cand) > 120:
            continue
        if cand.startswith("|"):
            continue
        if re.match(r"^(?:BAB|CHAPTER|SECTION|BAGIAN|LAMPIRAN|[0-9]+(?:\.[0-9]+){0,3}[\.)]?)\s+[A-Za-z]", cand, re.I):
            return cand[:120]
        if cand.isupper() and len(cand.split()) <= 10:
            return cand[:120]
        break
    return current


def _strip_html(raw_html: str) -> str:
    cleaned = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", raw_html or "")
    cleaned = re.sub(r"(?i)<br\s*/?>", "\n", cleaned)
    cleaned = re.sub(r"(?i)</(p|div|li|tr|h[1-6])>", "\n", cleaned)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = html.unescape(cleaned)
    cleaned = re.sub(r"[ \t]+\n", "\n", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def _parse_pdf_structured(
    raw_bytes: bytes,
    *,
    user_creds: dict[str, str] | None = None,
    enable_vision_ocr: bool = False,
    max_pdf_pages: int = 300,
    max_ocr_pages: int = 15,
) -> tuple[list[dict[str, Any]], int, int]:
    pages: list[dict[str, Any]] = []
    ocr_used = 0
    total_pages = 1
    current_section = ""

    try:
        try:
            import pymupdf as fitz  # type: ignore
        except ImportError:
            import fitz  # type: ignore

        try:
            import pdfplumber  # type: ignore
        except ImportError:
            pdfplumber = None

        doc = fitz.open(stream=raw_bytes, filetype="pdf")
        plumber_pdf = None
        try:
            total_pages = max(1, len(doc))
            page_limit = min(len(doc), max(1, max_pdf_pages))
            if pdfplumber is not None:
                try:
                    plumber_pdf = pdfplumber.open(io.BytesIO(raw_bytes))
                except Exception:
                    plumber_pdf = None

            llm_client: LiveLLMClient | None = None
            for idx in range(page_limit):
                pno = idx + 1
                fitz_page = doc[idx]
                raw_text = (fitz_page.get_text("text") or "").strip()
                current_section = _guess_heading(raw_text, current_section)

                md_tables: list[str] = []
                if plumber_pdf is not None and idx < len(plumber_pdf.pages):
                    try:
                        extracted_tables = plumber_pdf.pages[idx].extract_tables() or []
                        for tbl in extracted_tables:
                            md_tbl = _rows_to_markdown_table(tbl)
                            if md_tbl:
                                md_tables.append(md_tbl)
                    except Exception:
                        pass

                is_scanned = len(raw_text) < 60 and not md_tables
                if is_scanned:
                    if enable_vision_ocr and user_creds and ocr_used < max_ocr_pages:
                        try:
                            if llm_client is None:
                                llm_client = LiveLLMClient()
                            img_bytes = fitz_page.get_pixmap(dpi=150).tobytes("png")
                            ocr_text = llm_client.generate_vision_ocr(
                                img_bytes,
                                mime_type="image/png",
                                user_creds=user_creds,
                                page_hint=pno,
                            )
                        except Exception as exc:
                            logger.warning("Vision OCR render/call failed on page %s: %s", pno, exc.__class__.__name__)
                            ocr_text = ""

                        if ocr_text:
                            ocr_used += 1
                            current_section = _guess_heading(ocr_text, current_section)
                            pages.append(
                                {
                                    "page_number": pno,
                                    "section_title": current_section,
                                    "chunk_type": "ocr",
                                    "text": ocr_text,
                                }
                            )
                            continue

                    pages.append(
                        {
                            "page_number": pno,
                            "section_title": current_section,
                            "chunk_type": "ocr",
                            "text": f"[Scanned page {pno} — enable Live AI for Vision OCR]",
                        }
                    )
                    continue

                if raw_text:
                    pages.append(
                        {
                            "page_number": pno,
                            "section_title": current_section,
                            "chunk_type": "text",
                            "text": raw_text,
                        }
                    )
                for md_tbl in md_tables:
                    pages.append(
                        {
                            "page_number": pno,
                            "section_title": current_section,
                            "chunk_type": "table",
                            "text": md_tbl,
                        }
                    )
            return pages, total_pages, ocr_used
        finally:
            if plumber_pdf is not None:
                try:
                    plumber_pdf.close()
                except Exception:
                    pass
            try:
                doc.close()
            except Exception:
                pass
    except Exception as exc:
        logger.warning("PyMuPDF failed, falling back to pypdf: %s", exc.__class__.__name__)

    # Fallback cleanly to pypdf
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(raw_bytes))
    total_pages = max(1, len(reader.pages))
    fallback_pages: list[dict[str, Any]] = []
    current_section = ""
    for idx, page in enumerate(reader.pages, start=1):
        if idx > max(1, max_pdf_pages):
            break
        txt = (page.extract_text() or "").strip()
        current_section = _guess_heading(txt, current_section)
        if len(txt) < 60:
            fallback_pages.append(
                {
                    "page_number": idx,
                    "section_title": current_section,
                    "chunk_type": "ocr",
                    "text": f"[Scanned page {idx} — enable Live AI for Vision OCR]",
                }
            )
        else:
            fallback_pages.append(
                {
                    "page_number": idx,
                    "section_title": current_section,
                    "chunk_type": "text",
                    "text": txt,
                }
            )
    return fallback_pages, total_pages, 0


def _parse_docx_structured(raw_bytes: bytes) -> tuple[list[dict[str, Any]], int, int]:
    from docx import Document
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    doc = Document(io.BytesIO(raw_bytes))
    pages: list[dict[str, Any]] = []
    current_section = ""
    current_page = 1
    para_buffer: list[str] = []
    buf_len = 0

    def _flush_buffer() -> None:
        nonlocal para_buffer, buf_len
        if para_buffer:
            pages.append(
                {
                    "page_number": current_page,
                    "section_title": current_section,
                    "chunk_type": "text",
                    "text": "\n".join(para_buffer).strip(),
                }
            )
            para_buffer = []
            buf_len = 0

    body = doc.element.body
    for child in body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1] if "}" in child.tag else child.tag
        if tag == "p":
            para = Paragraph(child, doc)
            text = (para.text or "").strip()
            if not text:
                continue
            style_name = ""
            try:
                style_name = str(para.style.name or "").lower()
            except Exception:
                style_name = ""
            is_heading = (
                style_name.startswith("heading")
                or style_name.startswith("judul")
                or style_name == "title"
                or bool(para._p.xpath("./w:pPr/w:outlineLvl"))
            )
            if is_heading:
                _flush_buffer()
                if pages:
                    current_page += 1
                current_section = text[:160]
                para_buffer.append(text)
                buf_len += len(text)
            else:
                if buf_len + len(text) > 1800 and para_buffer:
                    _flush_buffer()
                    current_page += 1
                para_buffer.append(text)
                buf_len += len(text) + 1
        elif tag == "tbl":
            _flush_buffer()
            tbl = Table(child, doc)
            rows: list[list[str]] = []
            for row in tbl.rows:
                rows.append([c.text.strip().replace("\n", " ") for c in row.cells])
            md_tbl = _rows_to_markdown_table(rows)
            if md_tbl:
                pages.append(
                    {
                        "page_number": current_page,
                        "section_title": current_section,
                        "chunk_type": "table",
                        "text": md_tbl,
                    }
                )
    _flush_buffer()
    return pages, max(1, current_page), 0


def _parse_xlsx_structured(raw_bytes: bytes) -> tuple[list[dict[str, Any]], int, int]:
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
    pages: list[dict[str, Any]] = []
    try:
        total_sheets = max(1, len(wb.worksheets))
        for idx, ws in enumerate(wb.worksheets[:20], start=1):
            sheet_rows: list[list[Any]] = []
            for row in ws.iter_rows(max_row=2500, values_only=True):
                if row and any(v is not None and str(v).strip() for v in row):
                    sheet_rows.append(list(row))
            if not sheet_rows:
                continue
            md_tbl = _rows_to_markdown_table(sheet_rows)
            if md_tbl:
                pages.append(
                    {
                        "page_number": idx,
                        "section_title": str(ws.title or f"Sheet {idx}")[:160],
                        "chunk_type": "table",
                        "text": f"[Sheet: {ws.title}]\n{md_tbl}",
                    }
                )
        return pages, total_sheets, 0
    finally:
        try:
            wb.close()
        except Exception:
            pass


def _parse_pptx_structured(raw_bytes: bytes) -> tuple[list[dict[str, Any]], int, int]:
    from pptx import Presentation

    prs = Presentation(io.BytesIO(raw_bytes))
    total_slides = max(1, len(prs.slides))
    pages: list[dict[str, Any]] = []

    for idx, slide in enumerate(prs.slides, start=1):
        if idx > 120:
            break
        section_title = ""
        try:
            if slide.shapes.title and slide.shapes.title.text:
                section_title = slide.shapes.title.text.strip()[:160]
        except Exception:
            section_title = ""

        text_bits: list[str] = []
        tables_md: list[str] = []
        for shp in slide.shapes:
            if getattr(shp, "has_text_frame", False) and shp.text_frame:
                t = (shp.text_frame.text or "").strip()
                if t:
                    text_bits.append(t)
                    if not section_title:
                        section_title = t.splitlines()[0][:120]
            if getattr(shp, "has_table", False) and shp.table:
                rows = [[cell.text.strip().replace("\n", " ") for cell in row.cells] for row in shp.table.rows]
                md_tbl = _rows_to_markdown_table(rows)
                if md_tbl:
                    tables_md.append(md_tbl)

        try:
            if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
                notes_txt = (slide.notes_slide.notes_text_frame.text or "").strip()
                if notes_txt:
                    text_bits.append(f"[Speaker Notes]\n{notes_txt}")
        except Exception:
            pass

        if text_bits:
            pages.append(
                {
                    "page_number": idx,
                    "section_title": section_title,
                    "chunk_type": "text",
                    "text": "\n".join(text_bits),
                }
            )
        for md_tbl in tables_md:
            pages.append(
                {
                    "page_number": idx,
                    "section_title": section_title,
                    "chunk_type": "table",
                    "text": md_tbl,
                }
            )
    return pages, total_slides, 0


def _parse_eml_structured(raw_bytes: bytes) -> tuple[list[dict[str, Any]], int, int]:
    msg = email.message_from_bytes(raw_bytes, policy=email.policy.default)
    headers_lines: list[str] = []
    subject = ""
    for hdr in ("From", "To", "Cc", "Subject", "Date"):
        val = msg.get(hdr)
        if val:
            sval = str(val).strip()
            if hdr == "Subject":
                subject = sval
            headers_lines.append(f"{hdr}: {sval}")

    plain_parts: list[str] = []
    html_parts: list[str] = []
    if msg.is_multipart():
        for part in msg.walk():
            disposition = str(part.get_content_disposition() or "").lower()
            if disposition == "attachment":
                continue
            ctype = str(part.get_content_type() or "").lower()
            if ctype not in ("text/plain", "text/html"):
                continue
            try:
                content = part.get_content()
            except Exception:
                payload = part.get_payload(decode=True)
                charset = part.get_content_charset() or "utf-8"
                content = payload.decode(charset, errors="replace") if payload else ""
            txt = str(content or "").strip()
            if not txt:
                continue
            if ctype == "text/plain":
                plain_parts.append(txt)
            else:
                html_parts.append(_strip_html(txt))
    else:
        ctype = str(msg.get_content_type() or "").lower()
        try:
            content = msg.get_content()
        except Exception:
            payload = msg.get_payload(decode=True)
            charset = msg.get_content_charset() or "utf-8"
            content = payload.decode(charset, errors="replace") if payload else ""
        txt = str(content or "").strip()
        if ctype == "text/html":
            html_parts.append(_strip_html(txt))
        elif txt:
            plain_parts.append(txt)

    body_text = "\n\n".join(plain_parts) if plain_parts else "\n\n".join(html_parts)
    combined = "\n".join(headers_lines)
    if body_text:
        combined = f"{combined}\n\n{body_text}".strip()
    if not combined:
        combined = raw_bytes.decode("utf-8", errors="ignore").strip()

    return (
        [
            {
                "page_number": 1,
                "section_title": (subject or "Email Thread")[:160],
                "chunk_type": "text",
                "text": combined,
            }
        ],
        1,
        0,
    )


def _parse_text_structured(filename: str, raw_bytes: bytes) -> tuple[list[dict[str, Any]], int, int]:
    ext = Path(filename).suffix.lower()
    text = raw_bytes.decode("utf-8-sig", errors="replace").strip()
    if not text:
        return [], 1, 0

    if ext == ".csv":
        try:
            reader = csv.reader(io.StringIO(text))
            rows = [r for _, r in zip(range(2500), reader) if any(c.strip() for c in r)]
            md_tbl = _rows_to_markdown_table(rows)
            if md_tbl:
                return (
                    [{"page_number": 1, "section_title": Path(filename).stem[:120], "chunk_type": "table", "text": md_tbl}],
                    1,
                    0,
                )
        except Exception:
            pass

    pages: list[dict[str, Any]] = []
    current_section = ""
    chunk_size = 1800
    pno = 1
    buf: list[str] = []
    buf_len = 0
    for line in text.splitlines():
        stripped = line.strip()
        if ext == ".md" and stripped.startswith("#"):
            if buf:
                pages.append({"page_number": pno, "section_title": current_section, "chunk_type": "text", "text": "\n".join(buf).strip()})
                pno += 1
                buf = []
                buf_len = 0
            current_section = stripped.lstrip("#").strip()[:160]
        if buf_len + len(line) > chunk_size and buf:
            pages.append({"page_number": pno, "section_title": current_section, "chunk_type": "text", "text": "\n".join(buf).strip()})
            pno += 1
            buf = []
            buf_len = 0
        buf.append(line)
        buf_len += len(line) + 1
    if buf:
        pages.append({"page_number": pno, "section_title": current_section, "chunk_type": "text", "text": "\n".join(buf).strip()})
    return pages, max(1, len(pages)), 0


def extract_document_structured_pages(
    filename: str,
    raw_bytes: bytes,
    *,
    user_creds: dict[str, str] | None = None,
    enable_vision_ocr: bool = False,
    max_pdf_pages: int = 300,
    max_ocr_pages: int = 15,
) -> tuple[list[dict[str, Any]], int, int]:
    """Parse PDF/DOCX/XLSX/PPTX/EML/TXT/MD/CSV into structured page dicts.

    Each item: ``{"page_number": int, "section_title": str, "chunk_type": "text"|"table"|"ocr", "text": str}``.
    Returns ``(pages, total_page_count, ocr_pages_count)``.
    """
    ext = Path(filename).suffix.lower()
    if ext == ".pdf":
        return _parse_pdf_structured(
            raw_bytes,
            user_creds=user_creds,
            enable_vision_ocr=enable_vision_ocr,
            max_pdf_pages=max_pdf_pages,
            max_ocr_pages=max_ocr_pages,
        )
    if ext == ".docx":
        return _parse_docx_structured(raw_bytes)
    if ext in (".xlsx", ".xlsm"):
        return _parse_xlsx_structured(raw_bytes)
    if ext == ".pptx":
        return _parse_pptx_structured(raw_bytes)
    if ext == ".eml":
        return _parse_eml_structured(raw_bytes)
    return _parse_text_structured(filename, raw_bytes)


def extract_uploaded_file(
    filename: str,
    raw_bytes: bytes,
    *,
    user_creds: dict[str, str] | None = None,
    enable_vision_ocr: bool = False,
) -> IngestedSource:
    ext = Path(filename).suffix.lower()
    allowed = (".pdf", ".docx", ".pptx", ".xlsx", ".xlsm", ".csv", ".txt", ".md", ".eml")
    if ext not in allowed:
        raise ValueError(f"Format file tidak didukung: '{filename}'. Gunakan PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, atau EML.")

    structured_pages, page_count, ocr_pages_count = extract_document_structured_pages(
        filename,
        raw_bytes,
        user_creds=user_creds,
        enable_vision_ocr=enable_vision_ocr,
    )
    joined_parts: list[str] = []
    for p in structured_pages:
        pno = int(p.get("page_number") or 1)
        ctype = str(p.get("chunk_type") or "text")
        sec = str(p.get("section_title") or "").strip()
        txt = str(p.get("text") or "").strip()
        if not txt:
            continue
        header = f"[Halaman/Slide {pno}"
        if sec:
            header += f" · {sec[:80]}"
        if ctype in ("table", "ocr"):
            header += f" · {ctype.upper()}"
        header += "]"
        joined_parts.append(f"{header}\n{txt}")

    joined = "\n\n".join(joined_parts).strip()
    is_email = ext in (".txt", ".eml") and detect_email_thread(joined)
    src_type = "email_thread" if is_email else ext.lstrip(".")
    return IngestedSource(
        filename=filename,
        source_type=src_type,
        page_count=max(1, page_count),
        char_count=len(joined),
        extracted_text=joined,
        email_metadata=parse_email_thread_metadata(joined) if is_email else None,
        ocr_pages_count=ocr_pages_count,
        structured_pages=structured_pages,
    )


def ingest_inputs(
    pasted_text: str = "",
    uploaded_files: list[tuple[str, bytes]] | None = None,
    *,
    user_creds: dict[str, str] | None = None,
    enable_vision_ocr: bool = False,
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
                ocr_pages_count=0,
                structured_pages=[
                    {
                        "page_number": 1,
                        "section_title": "Email Thread" if is_email else "Direct Brief",
                        "chunk_type": "text",
                        "text": clean_pasted,
                    }
                ],
            )
        )

    for filename, raw_bytes in uploaded_files or []:
        sources.append(
            extract_uploaded_file(
                filename,
                raw_bytes,
                user_creds=user_creds,
                enable_vision_ocr=enable_vision_ocr,
            )
        )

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
