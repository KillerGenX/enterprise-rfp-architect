"""Unit tests for Pre-LLM PII Redaction Guardrail."""

from app.services.pii_guardrail import redact_pii


def test_redacts_email_phone_ip_and_id():
    raw = (
        "Contact Budi at budi.santoso@banknusantara.example.com or +62-812-3456-7890. "
        "Core server IP 192.168.10.25 and Tax ID 01.234.567.8-901.000."
    )
    res = redact_pii(raw)

    assert res.report.pii_detected is True
    assert res.report.total_redactions == 4
    assert res.report.redactions_by_type["EMAIL"] == 1
    assert res.report.redactions_by_type["PHONE"] == 1
    assert res.report.redactions_by_type["IPV4"] == 1
    assert res.report.redactions_by_type["TAX_OR_NATIONAL_ID"] == 1
    assert "budi.santoso@banknusantara.example.com" not in res.sanitized_text
    assert "+62-812-3456-7890" not in res.sanitized_text
    assert "192.168.10.25" not in res.sanitized_text
    assert "[REDACTED_EMAIL]" in res.sanitized_text
    assert "[REDACTED_PHONE]" in res.sanitized_text


def test_clean_text_triggers_zero_redactions():
    raw = "Enterprise requires Managed SD-WAN across 25 branches with ISO 27001 compliance."
    res = redact_pii(raw)

    assert res.report.pii_detected is False
    assert res.report.total_redactions == 0
    assert res.sanitized_text == raw
