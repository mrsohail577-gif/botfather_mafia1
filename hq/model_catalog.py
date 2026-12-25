"""Live multi-provider & OpenRouter model catalog with real-time sync and pricing metadata."""

from __future__ import annotations

import time
from typing import Any

import httpx

OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models"
CACHE_TTL_SECONDS = 900  # 15 minutes

_CATALOG_CACHE: dict[str, Any] = {"fetchedAt": 0.0, "models": []}

# Verified curated active December 2026 baseline (always available even offline)
CURATED_LIVE_MODELS: list[dict[str, Any]] = [
    {
        "label": "DeepSeek Flash (V4.1)",
        "provider": "DeepSeek",
        "apiId": "deepseek-flash",
        "context": 1_000_000,
        "inputPerM": 0.15,
        "outputPerM": 0.60,
        "tier": "ultra-budget",
        "bestFor": "Coding, fast daily agentic tasks (50% off off-peak)",
    },
    {
        "label": "DeepSeek V4 Pro",
        "provider": "DeepSeek",
        "apiId": "deepseek-v4-pro",
        "context": 1_000_000,
        "inputPerM": 0.66,
        "outputPerM": 1.98,
        "tier": "reasoning",
        "bestFor": "Deep architectural planning & multi-step reasoning",
    },
    {
        "label": "Gemini 3.5 Flash-Lite",
        "provider": "Gemini",
        "apiId": "gemini-3.5-flash-lite",
        "context": 1_000_000,
        "inputPerM": 0.10,
        "outputPerM": 0.40,
        "tier": "ultra-budget",
        "bestFor": "Sub-second voice, routing, high-volume extraction",
    },
    {
        "label": "Gemini 3.8 Flash",
        "provider": "Gemini",
        "apiId": "gemini-3.8-flash",
        "context": 1_000_000,
        "inputPerM": 0.30,
        "outputPerM": 1.50,
        "tier": "balanced",
        "bestFor": "Fast agentic workflows, research & tool calling",
    },
    {
        "label": "Gemini Helium",
        "provider": "Gemini",
        "apiId": "gemini-helium",
        "context": 1_000_000,
        "inputPerM": 1.50,
        "outputPerM": 7.50,
        "tier": "balanced",
        "bestFor": "Parallel subagents & high-throughput reasoning",
    },
    {
        "label": "Gemini 4 Neon",
        "provider": "Gemini",
        "apiId": "gemini-4-neon",
        "context": 1_000_000,
        "inputPerM": 3.00,
        "outputPerM": 15.00,
        "tier": "flagship",
        "bestFor": "Frontier interactive software engineering & analysis",
    },
    {
        "label": "Gemini 4 Carbon",
        "provider": "Gemini",
        "apiId": "gemini-4-carbon",
        "context": 1_000_000,
        "inputPerM": 4.00,
        "outputPerM": 20.00,
        "tier": "flagship",
        "bestFor": "Hardest long-horizon architecture, security & proofs",
    },
    {
        "label": "OpenAI GPT-6 Luna",
        "provider": "OpenAI",
        "apiId": "gpt-6-luna",
        "context": 1_050_000,
        "inputPerM": 0.10,
        "outputPerM": 0.50,
        "tier": "ultra-budget",
        "bestFor": "Fast low-cost chat, triage & high-QPS automations",
    },
    {
        "label": "OpenAI GPT-6.1 Terra",
        "provider": "OpenAI",
        "apiId": "gpt-6.1-terra",
        "context": 1_050_000,
        "inputPerM": 1.00,
        "outputPerM": 5.00,
        "tier": "balanced",
        "bestFor": "Natural writing, visual reasoning & daily work",
    },
    {
        "label": "OpenAI GPT-6.2 Sol",
        "provider": "OpenAI",
        "apiId": "gpt-6.2-sol",
        "context": 1_050_000,
        "inputPerM": 2.00,
        "outputPerM": 10.00,
        "tier": "balanced",
        "bestFor": "Everyday coding, agents & intelligence/cost balance",
    },
    {
        "label": "OpenAI GPT-6.3 Astra",
        "provider": "OpenAI",
        "apiId": "gpt-6.3-astra",
        "context": 1_050_000,
        "inputPerM": 8.00,
        "outputPerM": 40.00,
        "tier": "flagship",
        "bestFor": "Flagship complex reasoning, coding & visual design",
    },
    {
        "label": "Claude Haiku 5.5",
        "provider": "Claude",
        "apiId": "claude-haiku-5-5",
        "context": 1_000_000,
        "inputPerM": 0.10,
        "outputPerM": 0.50,
        "tier": "ultra-budget",
        "bestFor": "Fast routing, classification & low-latency subagents",
    },
    {
        "label": "Claude Sonnet 5.6",
        "provider": "Claude",
        "apiId": "claude-sonnet-5-6",
        "context": 1_000_000,
        "inputPerM": 2.00,
        "outputPerM": 10.00,
        "tier": "balanced",
        "bestFor": "Best speed + intelligence balance for coding & strategy",
    },
    {
        "label": "Claude Opus 5.6",
        "provider": "Claude",
        "apiId": "claude-opus-5-6",
        "context": 1_000_000,
        "inputPerM": 4.00,
        "outputPerM": 20.00,
        "tier": "flagship",
        "bestFor": "Long-running agentic coding & deep knowledge work",
    },
    {
        "label": "Claude Fable 5.2",
        "provider": "Claude",
        "apiId": "claude-fable-5-2",
        "context": 1_000_000,
        "inputPerM": 8.00,
        "outputPerM": 40.00,
        "tier": "flagship",
        "bestFor": "Hardest long-horizon research & multi-hour reasoning",
    },
    {
        "label": "OpenRouter: Free Router ($0)",
        "provider": "OpenRouter",
        "apiId": "openrouter/free",
        "context": 262_000,
        "inputPerM": 0.0,
        "outputPerM": 0.0,
        "tier": "free",
        "bestFor": "Zero-cost automatic routing across live free models",
    },
    {
        "label": "OpenRouter: Auto (Smart Router)",
        "provider": "OpenRouter",
        "apiId": "openrouter/auto",
        "context": 1_000_000,
        "inputPerM": None,
        "outputPerM": None,
        "tier": "balanced",
        "bestFor": "Dynamic task-aware routing across 100+ live models",
    },
    {
        "label": "OpenRouter: Gemma 4 31B (Free)",
        "provider": "OpenRouter",
        "apiId": "google/gemma-4-31b-it:free",
        "context": 262_000,
        "inputPerM": 0.0,
        "outputPerM": 0.0,
        "tier": "free",
        "bestFor": "Free open-weight dense daily driver & research",
    },
    {
        "label": "OpenRouter: Nemotron 3.5 Super VL (Free)",
        "provider": "OpenRouter",
        "apiId": "nvidia/nemotron-3.5-super-vl:free",
        "context": 1_050_000,
        "inputPerM": 0.0,
        "outputPerM": 0.0,
        "tier": "free",
        "bestFor": "Free 1M-context multimodal & long-doc analysis",
    },
    {
        "label": "OpenRouter: DeepSeek V4.1 Flash",
        "provider": "OpenRouter",
        "apiId": "deepseek/deepseek-v4.1-flash-1214",
        "context": 1_000_000,
        "inputPerM": 0.02,
        "outputPerM": 0.10,
        "tier": "ultra-budget",
        "bestFor": "Ultra-cheap 1M coding & automation via OpenRouter",
    },
    {
        "label": "OpenRouter: Kimi K3.2 Flash",
        "provider": "OpenRouter",
        "apiId": "moonshotai/kimi-k3.2-flash",
        "context": 1_050_000,
        "inputPerM": 0.30,
        "outputPerM": 1.20,
        "tier": "balanced",
        "bestFor": "Agentic workflows, web automation & reasoning",
    },
    {
        "label": "OpenRouter: Kimi K3.1 Pro",
        "provider": "OpenRouter",
        "apiId": "moonshotai/kimi-k3.1-pro",
        "context": 1_050_000,
        "inputPerM": 0.30,
        "outputPerM": 8.00,
        "tier": "reasoning",
        "bestFor": "Heavy coding & deep synthesis",
    },
    {
        "label": "OpenRouter: xAI Grok 4.7",
        "provider": "OpenRouter",
        "apiId": "x-ai/grok-4.7",
        "context": 500_000,
        "inputPerM": 2.00,
        "outputPerM": 6.00,
        "tier": "flagship",
        "bestFor": "Direct synthesis, current analysis & multimodal",
    },
    {
        "label": "OpenRouter: xAI Grok 4.20 Multi-Agent",
        "provider": "OpenRouter",
        "apiId": "x-ai/grok-4.20-multi-agent",
        "context": 2_000_000,
        "inputPerM": 1.25,
        "outputPerM": 2.50,
        "tier": "reasoning",
        "bestFor": "2M-context multi-agent research & coordination",
    },
    {
        "label": "OpenRouter: Qwen4 Max",
        "provider": "OpenRouter",
        "apiId": "qwen/qwen4-max",
        "context": 1_000_000,
        "inputPerM": 1.43,
        "outputPerM": 4.28,
        "tier": "flagship",
        "bestFor": "Multimodal flagship coding & multilingual tasks",
    },
    {
        "label": "OpenRouter: Qwen4 35B A3B",
        "provider": "OpenRouter",
        "apiId": "qwen/qwen4-35b-a3b",
        "context": 1_050_000,
        "inputPerM": 0.02,
        "outputPerM": 0.15,
        "tier": "ultra-budget",
        "bestFor": "Ultra-cheap fast MoE for background automations",
    },
    {
        "label": "OpenRouter: Mistral 5 Flash",
        "provider": "OpenRouter",
        "apiId": "mistralai/mistral-5-flash",
        "context": 1_050_000,
        "inputPerM": 0.08,
        "outputPerM": 0.24,
        "tier": "ultra-budget",
        "bestFor": "Fast structured JSON, European privacy & triage",
    },
    {
        "label": "OpenRouter: GLM 5.4",
        "provider": "OpenRouter",
        "apiId": "z-ai/glm-5.4",
        "context": 1_050_000,
        "inputPerM": 1.40,
        "outputPerM": 4.40,
        "tier": "balanced",
        "bestFor": "Strong coding & bilingual agent execution",
    },
]


def _to_per_million(val: Any) -> float | None:
    try:
        num = float(val)
        if num < 0:
            return None
        return round(num * 1_000_000, 4)
    except (TypeError, ValueError):
        return None


def fetch_openrouter_live_models(*, force_refresh: bool = False, limit: int = 120) -> dict[str, Any]:
    """Fetch live active models & $/1M pricing directly from OpenRouter's public catalog API."""
    now = time.time()
    cached_models = _CATALOG_CACHE.get("models") or []
    if not force_refresh and cached_models and (now - float(_CATALOG_CACHE.get("fetchedAt", 0.0)) < CACHE_TTL_SECONDS):
        return {
            "source": "openrouter-cache",
            "fetchedAt": int(_CATALOG_CACHE["fetchedAt"]),
            "total": len(cached_models),
            "curated": CURATED_LIVE_MODELS,
            "liveOpenRouter": cached_models[:limit],
        }

    try:
        with httpx.Client(timeout=12.0) as client:
            resp = client.get(
                OPENROUTER_MODELS_URL,
                headers={"User-Agent": "BotfatherMafiaHQ/2.0", "Accept": "application/json"},
            )
        if resp.status_code != 200:
            raise RuntimeError(f"OpenRouter catalog HTTP {resp.status_code}")
        raw_list = (resp.json() or {}).get("data") or []
        parsed: list[dict[str, Any]] = []
        for item in raw_list:
            if not isinstance(item, dict):
                continue
            mid = str(item.get("id") or "").strip()
            if not mid:
                continue
            pricing = item.get("pricing") or {}
            in_m = _to_per_million(pricing.get("prompt"))
            out_m = _to_per_million(pricing.get("completion"))
            ctx = int(item.get("context_length") or 0)
            name = str(item.get("name") or mid).strip()
            is_free = mid.endswith(":free") or mid == "openrouter/free" or (in_m == 0.0 and out_m == 0.0)
            tier = (
                "free"
                if is_free
                else "ultra-budget"
                if (in_m is not None and in_m <= 0.25)
                else "balanced"
                if (in_m is not None and in_m <= 2.5)
                else "flagship"
            )
            parsed.append(
                {
                    "label": f"OpenRouter: {mid}",
                    "name": name,
                    "provider": "OpenRouter",
                    "apiId": mid,
                    "context": ctx,
                    "inputPerM": in_m,
                    "outputPerM": out_m,
                    "tier": tier,
                    "created": int(item.get("created") or 0),
                }
            )
        # Put newest / most relevant active models first
        parsed.sort(key=lambda m: (m["tier"] == "free", m.get("created", 0)), reverse=True)
        _CATALOG_CACHE["fetchedAt"] = now
        _CATALOG_CACHE["models"] = parsed
        return {
            "source": "openrouter-live",
            "fetchedAt": int(now),
            "total": len(parsed),
            "curated": CURATED_LIVE_MODELS,
            "liveOpenRouter": parsed[:limit],
        }
    except Exception as exc:
        return {
            "source": "curated-fallback",
            "fetchedAt": int(now),
            "error": str(exc),
            "total": len(CURATED_LIVE_MODELS),
            "curated": CURATED_LIVE_MODELS,
            "liveOpenRouter": [],
        }
