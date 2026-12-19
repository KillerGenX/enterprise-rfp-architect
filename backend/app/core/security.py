"""Multi-User Supabase Auth Verification & AES-256 (Fernet) Encrypted BYOK Credential Vault."""

from __future__ import annotations

import base64
import hashlib
import json
import sqlite3
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

import httpx
import jwt
from cryptography.fernet import Fernet
from fastapi import Header, HTTPException

from app.core.config import Settings, get_settings


@dataclass(frozen=True)
class AuthenticatedUser:
    user_id: str
    email: str
    is_authenticated: bool


# Short-lived in-memory cache for validated Supabase access tokens (60s TTL)
_TOKEN_CACHE: dict[str, tuple[float, AuthenticatedUser]] = {}


def _get_fernet(settings: Settings) -> Fernet:
    raw_secret = settings.vault_master_key or "enterprise-rfp-local-dev-master-key-change-in-prod"
    digest = hashlib.sha256(raw_secret.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def mask_secret(secret: str) -> str:
    s = secret.strip()
    if not s:
        return ""
    if len(s) <= 8:
        return "••••" + s[-2:]
    return f"{s[:4]}••••{s[-4:]}"


async def resolve_user(
    authorization: str | None = Header(default=None),
    x_workspace_user: str | None = Header(default=None),
) -> AuthenticatedUser:
    """Verify Supabase Bearer JWT via Supabase Auth /auth/v1/user (supports ES256 & HS256)."""
    settings = get_settings()

    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        now = time.time()
        cached = _TOKEN_CACHE.get(token)
        if cached and cached[0] > now:
            return cached[1]

        # 1. Preferred: Live cryptographic verification against Supabase Auth API
        if settings.supabase_url and settings.supabase_publishable_key:
            auth_url = f"{settings.supabase_url.rstrip('/')}/auth/v1/user"
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.get(
                        auth_url,
                        headers={
                            "apikey": settings.supabase_publishable_key,
                            "Authorization": f"Bearer {token}",
                        },
                    )
                if resp.status_code == 200:
                    data = resp.json()
                    uid = str(data.get("id") or "")
                    email = str(data.get("email") or "supabase-user")
                    if uid:
                        user = AuthenticatedUser(user_id=uid, email=email, is_authenticated=True)
                        _TOKEN_CACHE[token] = (now + 60.0, user)
                        return user
                raise HTTPException(status_code=401, detail="Invalid or expired Supabase session token.")
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Supabase Auth verification unreachable: {exc}") from exc

        # 2. Fallback: Local HS256 JWT Secret verification
        if settings.supabase_jwt_secret:
            try:
                claims = jwt.decode(
                    token,
                    settings.supabase_jwt_secret,
                    algorithms=["HS256"],
                    options={"verify_aud": False},
                )
                sub = str(claims.get("sub") or "")
                if not sub:
                    raise HTTPException(status_code=401, detail="JWT missing subject.")
                return AuthenticatedUser(user_id=sub, email=str(claims.get("email") or "user"), is_authenticated=True)
            except jwt.PyJWTError as exc:
                raise HTTPException(status_code=401, detail=f"Invalid JWT: {exc}") from exc

        raise HTTPException(status_code=401, detail="Server Supabase Auth verification not configured.")

    # Local dev/CI multi-user testing header (used in pytest or local dev when not logged in via Supabase)
    if x_workspace_user and not settings.supabase_jwt_secret:
        clean_uid = "".join(ch for ch in x_workspace_user.strip() if ch.isalnum() or ch in "-_@.")[:64]
        if clean_uid:
            return AuthenticatedUser(user_id=clean_uid, email=clean_uid, is_authenticated=True)

    return AuthenticatedUser(user_id="demo-public", email="demo@public.sandbox", is_authenticated=False)


class CredentialVault:
    """Per-user AES-256 Fernet encrypted storage for BYOK LLM & Embedding keys."""

    def __init__(self, db_path: Path | None = None, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self.db_path = db_path or self.settings.storage_db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.fernet = _get_fernet(self.settings)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS user_credentials (
                    user_id TEXT PRIMARY KEY,
                    encrypted_blob TEXT NOT NULL,
                    default_provider TEXT NOT NULL DEFAULT 'gemini',
                    embedding_mode TEXT NOT NULL DEFAULT 'local_free',
                    updated_at TEXT NOT NULL
                )
                """
            )

    def save_credentials(
        self,
        user_id: str,
        default_provider: Literal["gemini", "openai"] = "gemini",
        embedding_mode: Literal["local_free", "byok_api"] = "local_free",
        gemini_api_key: str | None = None,
        openai_api_key: str | None = None,
        openai_base_url: str | None = None,
        gemini_model: str | None = None,
        openai_model: str | None = None,
    ) -> dict[str, str | bool]:
        existing = self.get_decrypted_credentials(user_id)
        payload = {
            "gemini_api_key": gemini_api_key.strip() if gemini_api_key is not None else existing.get("gemini_api_key", ""),
            "openai_api_key": openai_api_key.strip() if openai_api_key is not None else existing.get("openai_api_key", ""),
            "openai_base_url": (
                openai_base_url.strip()
                if openai_base_url is not None
                else existing.get("openai_base_url", "https://api.openai.com/v1")
            ),
            "gemini_model": gemini_model.strip() if gemini_model is not None else existing.get("gemini_model", "gemini-2.5-flash"),
            "openai_model": openai_model.strip() if openai_model is not None else existing.get("openai_model", "gpt-4o-mini"),
        }
        token = self.fernet.encrypt(json.dumps(payload).encode("utf-8")).decode("utf-8")
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO user_credentials (user_id, encrypted_blob, default_provider, embedding_mode, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    encrypted_blob = excluded.encrypted_blob,
                    default_provider = excluded.default_provider,
                    embedding_mode = excluded.embedding_mode,
                    updated_at = excluded.updated_at
                """,
                (user_id, token, default_provider, embedding_mode, now),
            )
        return self.get_masked_summary(user_id)

    def get_decrypted_credentials(self, user_id: str) -> dict[str, str]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT encrypted_blob, default_provider, embedding_mode FROM user_credentials WHERE user_id = ?",
                (user_id,),
            ).fetchone()
        if not row:
            return {
                "default_provider": "gemini",
                "embedding_mode": "local_free",
                "gemini_api_key": "",
                "openai_api_key": "",
                "openai_base_url": "https://api.openai.com/v1",
                "gemini_model": "gemini-2.5-flash",
                "openai_model": "gpt-4o-mini",
            }
        decrypted = json.loads(self.fernet.decrypt(row["encrypted_blob"].encode("utf-8")).decode("utf-8"))
        decrypted["default_provider"] = row["default_provider"]
        decrypted["embedding_mode"] = row["embedding_mode"]
        return decrypted

    def get_masked_summary(self, user_id: str) -> dict[str, str | bool]:
        creds = self.get_decrypted_credentials(user_id)
        return {
            "user_id": user_id,
            "default_provider": creds["default_provider"],
            "embedding_mode": creds["embedding_mode"],
            "has_gemini_key": bool(creds["gemini_api_key"]),
            "gemini_key_masked": mask_secret(creds["gemini_api_key"]),
            "gemini_model": creds["gemini_model"],
            "has_openai_key": bool(creds["openai_api_key"]),
            "openai_key_masked": mask_secret(creds["openai_api_key"]),
            "openai_base_url": creds["openai_base_url"],
            "openai_model": creds["openai_model"],
        }

    def delete_credentials(self, user_id: str) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM user_credentials WHERE user_id = ?", (user_id,))
