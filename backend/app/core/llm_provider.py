"""Dual-Mode LLM Provider Adapter (Demo Mock + Live Gemini / OpenAI).

Guarantees zero API cost in Demo Mode while providing a clean, swappable
interface for Live LLM synthesis in Sprint 2+.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Literal

import httpx

from app.core.config import Settings, get_settings


class BaseLLMProvider(ABC):
    """Abstract interface for text/JSON generation."""

    provider_name: str = "base"

    @abstractmethod
    async def generate(self, system_prompt: str, user_prompt: str) -> str:
        """Return a model completion string."""


class DemoLLMProvider(BaseLLMProvider):
    """Deterministic zero-cost provider for public portfolio demos & CI tests."""

    provider_name = "demo-mock"

    async def generate(self, system_prompt: str, user_prompt: str) -> str:
        preview = user_prompt.strip().splitlines()[0][:120] if user_prompt.strip() else "Enterprise RFP"
        return (
            f"[DEMO MODE] Synthesized enterprise solution blueprint for: '{preview}'. "
            "All recommendations are grounded in the synthetic service catalog with zero external API calls."
        )


class GeminiLLMProvider(BaseLLMProvider):
    """Live Google Gemini REST API provider (no heavy SDK lock-in)."""

    provider_name = "gemini"

    def __init__(self, api_key: str, model: str = "gemini-2.5-flash") -> None:
        if not api_key:
            raise ValueError("GEMINI_API_KEY is required for Live Gemini mode.")
        self.api_key = api_key
        self.model = model

    async def generate(self, system_prompt: str, user_prompt: str) -> str:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model}:generateContent?key={self.api_key}"
        )
        payload = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {"temperature": 0.2},
        }
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(url, json=payload)
            resp.raise_for_status()
            data = resp.json()
        return data["candidates"][0]["content"]["parts"][0]["text"]


class OpenAICompatibleProvider(BaseLLMProvider):
    """Live OpenAI / OpenAI-compatible (e.g. Ollama, vLLM) REST provider."""

    provider_name = "openai"

    def __init__(
        self,
        api_key: str,
        model: str = "gpt-4o-mini",
        base_url: str = "https://api.openai.com/v1",
    ) -> None:
        if not api_key:
            raise ValueError("OPENAI_API_KEY is required for Live OpenAI mode.")
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")

    async def generate(self, system_prompt: str, user_prompt: str) -> str:
        url = f"{self.base_url}/chat/completions"
        headers = {"Authorization": f"Bearer {self.api_key}"}
        payload = {
            "model": self.model,
            "temperature": 0.2,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
        return data["choices"][0]["message"]["content"]


def get_llm_provider(
    mode: Literal["demo", "live"] | None = None,
    api_key_override: str | None = None,
    provider_override: Literal["gemini", "openai"] | None = None,
    settings: Settings | None = None,
) -> BaseLLMProvider:
    """Factory that returns either the zero-cost Demo provider or a Live LLM provider."""
    cfg = settings or get_settings()
    selected_mode = mode or cfg.app_default_mode

    if selected_mode == "demo":
        return DemoLLMProvider()

    selected_provider = provider_override or cfg.llm_provider
    if selected_provider == "gemini":
        return GeminiLLMProvider(
            api_key=api_key_override or cfg.gemini_api_key,
            model=cfg.gemini_model,
        )
    return OpenAICompatibleProvider(
        api_key=api_key_override or cfg.openai_api_key,
        model=cfg.openai_model,
        base_url=cfg.openai_base_url,
    )
