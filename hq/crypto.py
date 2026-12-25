"""Fernet encryption helpers for Vault credentials and Secret Room payloads."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from hq.config import is_cloud_run


class VaultCryptoError(RuntimeError):
    """Raised when vault encryption/decryption keys are missing or invalid."""


def _local_key_path() -> Path:
    base = Path(os.environ.get("HQ_LOCAL_DIR", Path.home() / ".botfather-mafia"))
    return base / ".vault.key"


def _load_or_create_local_key() -> bytes:
    path = _local_key_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        raw = path.read_bytes().strip()
        if raw:
            return raw

    key = Fernet.generate_key()
    fd = os.open(str(path), os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600)
    try:
        os.write(fd, key)
    finally:
        os.close(fd)
    return key


def get_fernet() -> Fernet:
    """Return a configured Fernet instance from VAULT_MASTER_KEY or local dev key."""
    env_key = os.environ.get("VAULT_MASTER_KEY", "").strip()
    if env_key:
        try:
            return Fernet(env_key.encode("utf-8"))
        except Exception as exc:
            raise VaultCryptoError("VAULT_MASTER_KEY is not a valid Fernet key.") from exc

    if is_cloud_run():
        raise VaultCryptoError(
            "VAULT_MASTER_KEY secret is not mounted on Cloud Run. "
            "Configure it in Secret Manager before accessing encrypted data."
        )

    return Fernet(_load_or_create_local_key())


def encrypt_text(plaintext: str) -> str:
    """Encrypt UTF-8 text into a URL-safe Fernet token string."""
    token = get_fernet().encrypt((plaintext or "").encode("utf-8"))
    return token.decode("utf-8")


def decrypt_text(token: str) -> str:
    """Decrypt a Fernet token string back to UTF-8 text."""
    if not token:
        return ""
    try:
        return get_fernet().decrypt(token.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise VaultCryptoError(
            "Unable to decrypt stored payload with current VAULT_MASTER_KEY."
        ) from exc


def encrypt_json(data: Any) -> str:
    """Serialize and encrypt a JSON-compatible object."""
    return encrypt_text(json.dumps(data, separators=(",", ":")))


def decrypt_json(token: str, default: Any) -> Any:
    """Decrypt and parse a JSON payload, returning default only when token is empty."""
    if not token:
        return default
    raw = decrypt_text(token)
    return json.loads(raw)
