"""Real-time USD Token Cost Calculator, DeepSeek UK Off-Peak Detector & Hard Spend Circuit Breaker."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

# Verified December 2026 USD rates per 1M tokens: (input, output, cache_read_multiplier)
MODEL_RATES_PER_M: dict[str, tuple[float, float, float]] = {
    # Direct DeepSeek (off-peak is 50% of peak; table holds peak rates, adjusted automatically)
    "DeepSeek Flash (V4.1)": (0.30, 1.20, 0.02),
    "DeepSeek V4 Pro": (1.32, 3.96, 0.10),
    # Direct Google Gemini
    "Gemini 3.5 Flash-Lite": (0.10, 0.40, 0.10),
    "Gemini 3.8 Flash": (0.30, 1.50, 0.10),
    "Gemini Helium": (1.50, 7.50, 0.10),
    "Gemini 4 Neon": (3.00, 15.00, 0.10),
    "Gemini 4 Carbon": (4.00, 20.00, 0.05),
    # Direct OpenAI
    "OpenAI GPT-6 Luna": (0.10, 0.50, 0.10),
    "OpenAI GPT-6.1 Terra": (1.00, 5.00, 0.10),
    "OpenAI GPT-6.2 Sol": (2.00, 10.00, 0.10),
    "OpenAI GPT-6.3 Astra": (8.00, 40.00, 0.10),
    # Direct Anthropic Claude (90% discount on cached reads!)
    "Claude Haiku 5.5": (0.10, 0.50, 0.10),
    "Claude Sonnet 5.6": (2.00, 10.00, 0.10),
    "Claude Opus 5.6": (4.00, 20.00, 0.10),
    "Claude Fable 5.2": (8.00, 40.00, 0.10),
    # OpenRouter Multi-Provider
    "OpenRouter: Free Router ($0)": (0.0, 0.0, 1.0),
    "OpenRouter: Gemma 4 31B (Free)": (0.0, 0.0, 1.0),
    "OpenRouter: Nemotron 3.5 Super VL (Free)": (0.0, 0.0, 1.0),
    "OpenRouter: DeepSeek V4.1 Flash": (0.02, 0.10, 0.10),
    "OpenRouter: Qwen4 35B A3B": (0.02, 0.15, 0.25),
    "OpenRouter: Mistral 5 Flash": (0.084, 0.24, 0.25),
    "OpenRouter: Kimi K3.2 Flash": (0.30, 1.20, 0.25),
    "OpenRouter: Kimi K3.1 Pro": (0.30, 8.00, 0.25),
    "OpenRouter: xAI Grok 4.20 Multi-Agent": (1.25, 2.50, 0.25),
    "OpenRouter: GLM 5.4": (1.40, 4.40, 0.25),
    "OpenRouter: Qwen4 Max": (1.425, 4.275, 0.25),
    "OpenRouter: xAI Grok 4.7": (2.00, 6.00, 0.25),
    "OpenRouter: Auto (Smart Router)": (0.50, 2.00, 0.25),
}

EXPENSIVE_MODEL_THRESHOLD_OUT_PER_M = 5.0

DEFAULT_BUDGET_SETTINGS: dict[str, Any] = {
    "dailyCapUsd": 2.00,
    "perRunCapUsd": 0.25,
    "monthlyCapUsd": 15.00,
    "autoDowngrade": True,
    "blockOverDailyCap": True,
}


def is_deepseek_off_peak(dt: datetime | None = None) -> bool:
    """Return True during DeepSeek's 50%-off off-peak window (all weekends + UTC outside 01-04 & 06-10 Mon-Fri)."""
    now = (dt or datetime.now(timezone.utc)).astimezone(timezone.utc)
    # Saturday=5, Sunday=6 -> always off-peak!
    if now.weekday() >= 5:
        return True
    hour = now.hour
    in_peak = (1 <= hour < 4) or (6 <= hour < 10)
    return not in_peak


def normalize_budget_settings(raw: dict[str, Any] | None) -> dict[str, Any]:
    """Validate and bound owner budget shield settings."""
    src = raw if isinstance(raw, dict) else {}

    def _f(key: str, default: float, lo: float, hi: float) -> float:
        try:
            val = float(src.get(key, default))
            return round(max(lo, min(hi, val)), 4)
        except (TypeError, ValueError):
            return default

    return {
        "dailyCapUsd": _f("dailyCapUsd", DEFAULT_BUDGET_SETTINGS["dailyCapUsd"], 0.10, 500.0),
        "perRunCapUsd": _f("perRunCapUsd", DEFAULT_BUDGET_SETTINGS["perRunCapUsd"], 0.02, 50.0),
        "monthlyCapUsd": _f("monthlyCapUsd", DEFAULT_BUDGET_SETTINGS["monthlyCapUsd"], 0.50, 2000.0),
        "autoDowngrade": bool(src.get("autoDowngrade", DEFAULT_BUDGET_SETTINGS["autoDowngrade"])),
        "blockOverDailyCap": bool(src.get("blockOverDailyCap", DEFAULT_BUDGET_SETTINGS["blockOverDailyCap"])),
    }


def estimate_call_cost_usd(
    model_label: str,
    *,
    input_tokens: int = 0,
    output_tokens: int = 0,
    cache_read_tokens: int = 0,
    dt: datetime | None = None,
) -> float:
    """Calculate exact USD cost for a single LLM call using verified Dec 2026 pricing."""
    in_rate, out_rate, cache_mult = MODEL_RATES_PER_M.get(model_label, (0.30, 1.20, 0.25))
    if model_label.startswith("OpenRouter:") and ":free" in model_label.lower():
        return 0.0
    if model_label.startswith("DeepSeek") and is_deepseek_off_peak(dt):
        in_rate *= 0.5
        out_rate *= 0.5

    cached = max(0, min(int(cache_read_tokens or 0), int(input_tokens or 0)))
    uncached = max(0, int(input_tokens or 0) - cached)
    out_tok = max(0, int(output_tokens or 0))
    cost = (
        (uncached / 1_000_000.0) * in_rate
        + (cached / 1_000_000.0) * (in_rate * cache_mult)
        + (out_tok / 1_000_000.0) * out_rate
    )
    return round(cost, 6)


def is_expensive_model(model_label: str) -> bool:
    """Return True if a model has high output token pricing (>=$5/1M out)."""
    _, out_rate, _ = MODEL_RATES_PER_M.get(model_label, (0.30, 1.20, 0.25))
    return out_rate >= EXPENSIVE_MODEL_THRESHOLD_OUT_PER_M


def pick_budget_fallback_model(vault: dict[str, Any]) -> str:
    """Pick the cheapest configured active model when the Spend Shield auto-downgrades."""
    from hq.llm import is_model_configured

    for candidate in (
        "DeepSeek Flash (V4.1)",
        "OpenRouter: DeepSeek V4.1 Flash",
        "OpenRouter: Free Router ($0)",
        "Gemini 3.5 Flash-Lite",
        "OpenAI GPT-6 Luna",
        "Claude Haiku 5.5",
    ):
        if is_model_configured(candidate, vault):
            return candidate
    return "DeepSeek Flash (V4.1)"


def evaluate_budget_guard(
    *,
    requested_model: str,
    today_usd: float,
    month_usd: float,
    run_usd: float,
    settings: dict[str, Any],
    vault: dict[str, Any],
) -> tuple[bool, str, str]:
    """Enforce Hard Spend Shield before calling an LLM.

    Returns (allowed, effective_model, note).
    """
    cfg = normalize_budget_settings(settings)
    daily_cap = cfg["dailyCapUsd"]
    per_run_cap = cfg["perRunCapUsd"]
    monthly_cap = cfg["monthlyCapUsd"]

    # Zero-cost free models are always permitted
    if requested_model.startswith("OpenRouter:") and (
        "Free" in requested_model or ":free" in requested_model.lower()
    ):
        return True, requested_model, ""

    if cfg["blockOverDailyCap"] and today_usd >= daily_cap:
        if cfg["autoDowngrade"]:
            fb = pick_budget_fallback_model(vault)
            if fb == "OpenRouter: Free Router ($0)":
                return True, fb, f"Daily cap (${daily_cap:.2f}) reached — auto-switched to $0 Free Router."
        return (
            False,
            requested_model,
            f"Spend Shield paused execution: today's spend (${today_usd:.3f}) reached your ${daily_cap:.2f} daily cap. Raise the cap in Vault → Budget to continue.",
        )

    if cfg["blockOverDailyCap"] and month_usd >= monthly_cap:
        return (
            False,
            requested_model,
            f"Spend Shield paused execution: monthly spend (${month_usd:.2f}) reached your ${monthly_cap:.2f} monthly cap.",
        )

    if run_usd >= per_run_cap:
        if cfg["autoDowngrade"] and is_expensive_model(requested_model):
            fb = pick_budget_fallback_model(vault)
            return (
                True,
                fb,
                f"Per-task cap (${per_run_cap:.2f}) reached — auto-downgraded {requested_model} → {fb}.",
            )
        return (
            False,
            requested_model,
            f"Spend Shield stopped this task at ${run_usd:.3f} (per-task cap ${per_run_cap:.2f}).",
        )

    # Proactive protection: if >75% of daily cap is spent and model is expensive, auto-downgrade!
    if cfg["autoDowngrade"] and is_expensive_model(requested_model) and today_usd >= daily_cap * 0.75:
        fb = pick_budget_fallback_model(vault)
        return (
            True,
            fb,
            f"Spend Shield protected your daily cap (${today_usd:.2f}/${daily_cap:.2f}): downgraded {requested_model} → {fb}.",
        )

    return True, requested_model, ""
