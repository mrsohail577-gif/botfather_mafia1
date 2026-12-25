"""Configuration, constants, and sanitization helpers for Botfather Mafia HQ."""

from __future__ import annotations

import copy
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

APP_ROOT = Path(__file__).resolve().parent.parent
FIREBASE_CONFIG_PATH = APP_ROOT / "firebase-applet-config.json"

ALLOWED_OWNER_EMAIL = os.environ.get("HQ_OWNER_EMAIL", "mr.sohail577@gmail.com").strip().lower()
DEFAULT_DATABASE_ID = os.environ.get("FIRESTORE_DATABASE_ID", "botfather-mafia-db").strip()

JEV_PROVIDER_NAME = "Jev (TypeSafe AI)"
JEV_DEFAULT_CONFIG = {
    "base_url": "https://api.typesafe.ai/v1",
    "model": "botfather-jev",
    "api_key": "",
}

DEFAULT_SYSTEM_PROMPT = (
    "You are an elite Botfather Mafia specialist. Deliver accurate, structured, "
    "high-signal work directly addressing the executive's order."
)

STANDARD_KEY_MAP = {
    "DeepSeek": "DEEPSEEK_API_KEY",
    "Gemini": "GEMINI_API_KEY",
    "OpenAI": "OPENAI_API_KEY",
    "Claude": "CLAUDE_API_KEY",
    "OpenRouter": "OPENROUTER_API_KEY",
}

STANDARD_MODELS = [
    # Direct Providers (Verified Active Dec 2026)
    "DeepSeek Flash (V4.1)",
    "DeepSeek V4 Pro",
    "Gemini 3.5 Flash-Lite",
    "Gemini 3.8 Flash",
    "Gemini Helium",
    "Gemini 4 Neon",
    "Gemini 4 Carbon",
    "OpenAI GPT-6 Luna",
    "OpenAI GPT-6.1 Terra",
    "OpenAI GPT-6.2 Sol",
    "OpenAI GPT-6.3 Astra",
    "Claude Haiku 5.5",
    "Claude Sonnet 5.6",
    "Claude Opus 5.6",
    "Claude Fable 5.2",
    # OpenRouter Multi-Provider (1 key unlocks 100+ live models)
    "OpenRouter: Auto (Smart Router)",
    "OpenRouter: Free Router ($0)",
    "OpenRouter: Gemma 4 31B (Free)",
    "OpenRouter: Nemotron 3.5 Super VL (Free)",
    "OpenRouter: DeepSeek V4.1 Flash",
    "OpenRouter: Kimi K3.2 Flash",
    "OpenRouter: Kimi K3.1 Pro",
    "OpenRouter: xAI Grok 4.7",
    "OpenRouter: xAI Grok 4.20 Multi-Agent",
    "OpenRouter: Qwen4 Max",
    "OpenRouter: Qwen4 35B A3B",
    "OpenRouter: Mistral 5 Flash",
    "OpenRouter: GLM 5.4",
]

# Automatic silent migration for any previously saved Firestore sockets, sessions, or skills
LEGACY_MODEL_MIGRATIONS: dict[str, str] = {
    "DeepSeek-Chat (V3)": "DeepSeek Flash (V4.1)",
    "DeepSeek-Reasoner (R1)": "DeepSeek V4 Pro",
    "Gemini 2.5 Flash": "Gemini 3.5 Flash-Lite",
    "Gemini 2.5 Pro": "Gemini 3.8 Flash",
    "OpenAI GPT-4o": "OpenAI GPT-6 Luna",
    "OpenAI GPT-4.1": "OpenAI GPT-6.2 Sol",
    "Claude Sonnet 4": "Claude Sonnet 5.6",
}


def normalize_model_label(label: str | None, *, default: str = "Auto-Route") -> str:
    """Trim and auto-upgrade retired legacy model labels to their verified active replacements."""
    cleaned = str(label or "").strip()[:120]
    if not cleaned:
        return default
    return LEGACY_MODEL_MIGRATIONS.get(cleaned, cleaned)


DEFAULT_VAULT: dict[str, Any] = {
    "DEEPSEEK_API_KEY": "",
    "GEMINI_API_KEY": "",
    "OPENAI_API_KEY": "",
    "CLAUDE_API_KEY": "",
    "OPENROUTER_API_KEY": "",
    "CUSTOM_APIS": {
        JEV_PROVIDER_NAME: dict(JEV_DEFAULT_CONFIG),
    },
}

STARTER_SKILLS = [
    {
        "slug": "senior_architect",
        "name": "Senior Code Architect",
        "description": "Designs clean, secure, production-ready code and reviews diffs thoroughly.",
        "defaultModel": "DeepSeek Flash (V4.1)",
        "prompt": (
            "You are a Principal Software Architect in Botfather Mafia HQ.\n"
            "Rules:\n"
            "1. Prioritize correctness, security, edge cases, and clean modularity.\n"
            "2. Always provide runnable code with clear error handling.\n"
            "3. Highlight trade-offs and assumptions concisely before finalizing."
        ),
    },
    {
        "slug": "research_analyst",
        "name": "Executive Research Analyst",
        "description": "Researches topics deeply using live web tools and produces executive briefs.",
        "defaultModel": "Gemini 3.8 Flash",
        "prompt": (
            "You are an Executive Research Analyst in Botfather Mafia HQ.\n"
            "Rules:\n"
            "1. Verify claims using available search tools when factual or time-sensitive.\n"
            "2. Present an Executive Summary first, followed by structured findings and sources.\n"
            "3. Separate verified facts from assumptions."
        ),
    },
    {
        "slug": "operations_strategist",
        "name": "Operations & SOP Strategist",
        "description": "Turns messy goals into clear checklists, SOPs, and execution plans.",
        "defaultModel": "OpenAI GPT-6.2 Sol",
        "prompt": (
            "You are an Operations Strategist in Botfather Mafia HQ.\n"
            "Rules:\n"
            "1. Break complex orders into numbered phases with clear deliverables.\n"
            "2. Identify blockers, risks, and quick wins.\n"
            "3. Keep language direct, crisp, and actionable."
        ),
    },
]


def utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp with Z suffix."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def normalize_vault(raw: Any) -> dict[str, Any]:
    """Merge raw vault data safely with DEFAULT_VAULT, always preserving Jev entry structure."""
    merged = copy.deepcopy(DEFAULT_VAULT)
    if not isinstance(raw, dict):
        return merged

    for key in (
        "DEEPSEEK_API_KEY",
        "GEMINI_API_KEY",
        "OPENAI_API_KEY",
        "CLAUDE_API_KEY",
        "OPENROUTER_API_KEY",
    ):
        val = raw.get(key)
        if isinstance(val, str):
            merged[key] = val.strip()

    raw_customs = raw.get("CUSTOM_APIS")
    if isinstance(raw_customs, dict):
        cleaned: dict[str, dict[str, str]] = {}
        for name, cfg in raw_customs.items():
            if not isinstance(name, str) or not name.strip() or not isinstance(cfg, dict):
                continue
            cleaned[name.strip()] = {
                "base_url": str(cfg.get("base_url", "")).strip(),
                "model": str(cfg.get("model", "")).strip(),
                "api_key": str(cfg.get("api_key", "")).strip(),
            }
        if JEV_PROVIDER_NAME not in cleaned:
            cleaned[JEV_PROVIDER_NAME] = dict(JEV_DEFAULT_CONFIG)
        merged["CUSTOM_APIS"] = cleaned

    return merged


def get_all_models(vault: dict[str, Any]) -> list[str]:
    """Return standard models plus configured custom endpoints."""
    customs = vault.get("CUSTOM_APIS", {})
    custom_labels = [f"Custom: {name}" for name in customs.keys()]
    return list(STANDARD_MODELS) + custom_labels


def mask_secret(value: str) -> str:
    """Return a masked display string for an API key without exposing raw material."""
    cleaned = (value or "").strip()
    if not cleaned:
        return "Not set"
    if len(cleaned) <= 8:
        return "••••"
    return f"{cleaned[:3]}••••{cleaned[-4:]}"


def sanitize_slug(name: str) -> str:
    """Convert arbitrary text into a strict safe slug matching ^[a-z0-9][a-z0-9_-]{0,79}$."""
    slug = re.sub(r"[^a-z0-9_-]+", "_", (name or "").strip().lower())
    slug = re.sub(r"_+", "_", slug).strip("_-")
    if not slug or not slug[0].isalnum():
        slug = f"skill_{slug}" if slug else "skill"
    return slug[:80]


def validate_http_url(url: str) -> tuple[bool, str]:
    """Validate that a user-provided endpoint URL uses http(s) and includes a hostname."""
    cleaned = (url or "").strip()
    if not cleaned:
        return False, "Base URL is required."
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False, "Base URL must start with https:// or http:// and include a valid host."
    return True, cleaned


def load_firebase_config() -> dict[str, Any] | None:
    """Load firebase-applet-config.json if present and valid."""
    if not FIREBASE_CONFIG_PATH.exists():
        return None
    try:
        with FIREBASE_CONFIG_PATH.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
        if isinstance(data, dict) and data.get("apiKey") and data.get("projectId"):
            return data
    except (OSError, json.JSONDecodeError):
        return None
    return None


def get_firestore_database_id() -> str:
    """Resolve the named Firestore Enterprise database ID."""
    cfg = load_firebase_config()
    if cfg and cfg.get("firestoreDatabaseId"):
        return str(cfg["firestoreDatabaseId"])
    return DEFAULT_DATABASE_ID


def is_cloud_run() -> bool:
    """Return True when running inside Google Cloud Run."""
    return bool(os.environ.get("K_SERVICE"))
