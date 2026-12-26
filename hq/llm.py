"""Multi-provider LLM client, smart key-aware router, and live connection tester."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx
from google import genai
from google.genai import types as genai_types
from openai import OpenAI

from hq.config import STANDARD_KEY_MAP, normalize_model_label, validate_http_url

DEFAULT_TIMEOUT_SECONDS = 45.0
MAX_HISTORY_MESSAGES = 20

DEEPSEEK_MODEL_IDS: dict[str, str] = {
    "DeepSeek Flash (V4.1)": "deepseek-flash",
    "DeepSeek V4 Pro": "deepseek-v4-pro",
}

GEMINI_MODEL_IDS: dict[str, str] = {
    "Gemini 3.5 Flash-Lite": "gemini-3.5-flash-lite",
    "Gemini 3.8 Flash": "gemini-3.8-flash",
    "Gemini Helium": "gemini-helium",
    "Gemini 4 Neon": "gemini-4-neon",
    "Gemini 4 Carbon": "gemini-4-carbon",
}

OPENAI_MODEL_IDS: dict[str, str] = {
    "OpenAI GPT-6 Luna": "gpt-6-luna",
    "OpenAI GPT-6.1 Terra": "gpt-6.1-terra",
    "OpenAI GPT-6.2 Sol": "gpt-6.2-sol",
    "OpenAI GPT-6.3 Astra": "gpt-6.3-astra",
}

CLAUDE_MODEL_IDS: dict[str, str] = {
    "Claude Haiku 5.5": "claude-haiku-5-5",
    "Claude Sonnet 5.6": "claude-sonnet-5-6",
    "Claude Opus 5.6": "claude-opus-5-6",
    "Claude Fable 5.2": "claude-fable-5-2",
}

OPENROUTER_MODEL_IDS: dict[str, str] = {
    "OpenRouter: Auto (Smart Router)": "openrouter/auto",
    "OpenRouter: Free Router ($0)": "openrouter/free",
    "OpenRouter: Gemma 4 31B (Free)": "google/gemma-4-31b-it:free",
    "OpenRouter: Nemotron 3.5 Super VL (Free)": "nvidia/nemotron-3.5-super-vl:free",
    "OpenRouter: DeepSeek V4.1 Flash": "deepseek/deepseek-v4.1-flash-1214",
    "OpenRouter: Kimi K3.2 Flash": "moonshotai/kimi-k3.2-flash",
    "OpenRouter: Kimi K3.1 Pro": "moonshotai/kimi-k3.1-pro",
    "OpenRouter: xAI Grok 4.7": "x-ai/grok-4.7",
    "OpenRouter: xAI Grok 4.20 Multi-Agent": "x-ai/grok-4.20-multi-agent",
    "OpenRouter: Qwen4 Max": "qwen/qwen4-max",
    "OpenRouter: Qwen4 35B A3B": "qwen/qwen4-35b-a3b",
    "OpenRouter: Mistral 5 Flash": "mistralai/mistral-5-flash",
    "OpenRouter: GLM 5.4": "z-ai/glm-5.4",
}

CODE_KEYWORDS = (
    "code",
    "script",
    "python",
    "javascript",
    "typescript",
    "json",
    "api",
    "fix",
    "bug",
    "debug",
    "refactor",
    "sql",
    "bash",
    "docker",
    "regex",
    "function",
    "class",
)

REASONING_KEYWORDS = (
    "analyze",
    "analyse",
    "compare",
    "strategy",
    "architecture",
    "plan",
    "prove",
    "audit",
    "math",
    "trade-off",
    "tradeoff",
)


@dataclass
class WorkerResult:
    ok: bool
    content: str
    model: str
    error: str = ""
    reasoning: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cost_usd: float = 0.0


def _trim_history(history: list[dict[str, Any]] | None) -> list[dict[str, str]]:
    """Extract clean user/assistant turns up to MAX_HISTORY_MESSAGES."""
    if not history:
        return []
    cleaned: list[dict[str, str]] = []
    for msg in history[-MAX_HISTORY_MESSAGES:]:
        role = msg.get("role")
        content = msg.get("content")
        if role in ("user", "assistant") and isinstance(content, str) and content.strip():
            cleaned.append({"role": role, "content": content})
    return cleaned


def is_model_configured(model_label: str, vault: dict[str, Any]) -> bool:
    """Return True if the selected model has a non-empty API key configured."""
    resolved = normalize_model_label(model_label, default="")
    if resolved.startswith("Custom: "):
        name = resolved[8:]
        cfg = vault.get("CUSTOM_APIS", {}).get(name, {})
        return bool(cfg.get("api_key", "").strip() and cfg.get("base_url", "").strip() and cfg.get("model", "").strip())
    if resolved.startswith("OpenRouter:"):
        return bool(vault.get("OPENROUTER_API_KEY", "").strip())
    if "DeepSeek" in resolved:
        return bool(vault.get("DEEPSEEK_API_KEY", "").strip())
    if "Gemini" in resolved:
        return bool(vault.get("GEMINI_API_KEY", "").strip())
    if "OpenAI" in resolved:
        return bool(vault.get("OPENAI_API_KEY", "").strip())
    if "Claude" in resolved:
        return bool(vault.get("CLAUDE_API_KEY", "").strip())
    return False


def select_auto_route_model(prompt: str, vault: dict[str, Any]) -> str:
    """Choose the best configured active model based on task intent and active vault keys."""
    lower = (prompt or "").lower()
    is_code = any(word in lower for word in CODE_KEYWORDS)
    is_reasoning = any(word in lower for word in REASONING_KEYWORDS)

    if is_code:
        preference = [
            "DeepSeek Flash (V4.1)",
            "Claude Sonnet 5.6",
            "OpenAI GPT-6.2 Sol",
            "OpenAI GPT-6 Luna",
            "Gemini 3.8 Flash",
            "Gemini 3.5 Flash-Lite",
            "OpenRouter: DeepSeek V4.1 Flash",
            "OpenRouter: Auto (Smart Router)",
        ]
    elif is_reasoning:
        preference = [
            "DeepSeek Flash (V4.1)",
            "Gemini 4 Neon",
            "Claude Sonnet 5.6",
            "OpenAI GPT-6.2 Sol",
            "Gemini 3.8 Flash",
            "OpenRouter: Kimi K3.2 Flash",
            "OpenRouter: Auto (Smart Router)",
        ]
    else:
        preference = [
            "Gemini 3.5 Flash-Lite",
            "OpenAI GPT-6 Luna",
            "Claude Haiku 5.5",
            "DeepSeek Flash (V4.1)",
            "Gemini 3.8 Flash",
            "OpenRouter: DeepSeek V4.1 Flash",
            "OpenRouter: Free Router ($0)",
        ]

    for candidate in preference:
        if is_model_configured(candidate, vault):
            return candidate

    # Fall back to any configured custom API if no standard provider is set.
    for name in vault.get("CUSTOM_APIS", {}).keys():
        label = f"Custom: {name}"
        if is_model_configured(label, vault):
            return label

    return preference[0]


def _call_openai_compat(
    *,
    base_url: str,
    api_key: str,
    model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_tokens: int | None = None,
    use_max_completion_tokens: bool = False,
) -> tuple[str, str, int, int, int]:
    ok_url, valid_url = validate_http_url(base_url)
    if not ok_url:
        raise ValueError(valid_url)

    client = OpenAI(api_key=api_key, base_url=valid_url, timeout=timeout)
    payload_msgs = [{"role": "system", "content": system_prompt}] + messages
    kwargs: dict[str, Any] = {"model": model_id, "messages": payload_msgs}
    if max_tokens is not None:
        if use_max_completion_tokens:
            kwargs["max_completion_tokens"] = max_tokens
        else:
            kwargs["max_tokens"] = max_tokens

    resp = client.chat.completions.create(**kwargs)
    if not resp.choices:
        raise RuntimeError("Provider returned no completion choices.")
    msg = resp.choices[0].message
    content = (msg.content or "").strip()
    reasoning = (getattr(msg, "reasoning_content", None) or "").strip()
    if not content and reasoning:
        content = reasoning
    if not content:
        raise RuntimeError("Provider returned an empty response.")

    usage = getattr(resp, "usage", None)
    in_tok = int(getattr(usage, "prompt_tokens", 0) or 0) if usage else 0
    out_tok = int(getattr(usage, "completion_tokens", 0) or 0) if usage else 0
    cache_tok = int(getattr(usage, "prompt_cache_hit_tokens", 0) or 0) if usage else 0
    if not cache_tok and usage is not None:
        details = getattr(usage, "prompt_tokens_details", None)
        cache_tok = int(getattr(details, "cached_tokens", 0) or 0) if details else 0
    return content, reasoning, in_tok, out_tok, cache_tok


def _call_gemini(
    *,
    api_key: str,
    model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_tokens: int | None = None,
) -> tuple[str, int, int, int]:
    client = genai.Client(
        api_key=api_key,
        http_options=genai_types.HttpOptions(timeout=int(timeout * 1000)),
    )
    contents: list[genai_types.Content] = []
    for msg in messages:
        g_role = "model" if msg["role"] == "assistant" else "user"
        contents.append(
            genai_types.Content(
                role=g_role,
                parts=[genai_types.Part.from_text(text=msg["content"])],
            )
        )
    cfg_kwargs: dict[str, Any] = {"system_instruction": system_prompt}
    if max_tokens is not None:
        cfg_kwargs["max_output_tokens"] = max_tokens

    resp = client.models.generate_content(
        model=model_id,
        contents=contents,
        config=genai_types.GenerateContentConfig(**cfg_kwargs),
    )
    text = (getattr(resp, "text", None) or "").strip()
    if not text:
        raise RuntimeError("Gemini returned an empty or safety-filtered response.")

    um = getattr(resp, "usage_metadata", None)
    in_tok = int(getattr(um, "prompt_token_count", 0) or 0) if um else 0
    out_tok = int(getattr(um, "candidates_token_count", 0) or 0) if um else 0
    cache_tok = int(getattr(um, "cached_content_token_count", 0) or 0) if um else 0
    return text, in_tok, out_tok, cache_tok


def _call_claude(
    *,
    api_key: str,
    model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_tokens: int = 4096,
) -> tuple[str, int, int, int]:
    """Call Anthropic Messages API with ephemeral Prompt Caching enabled (up to 90% input savings)."""
    headers = {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    # Apply ephemeral cache_control to system prompt & penultimate turn for multi-turn cost protection
    cached_messages: list[dict[str, Any]] = []
    for idx, m in enumerate(messages):
        if idx == len(messages) - 2 and len(messages) >= 3:
            cached_messages.append(
                {
                    "role": m["role"],
                    "content": [
                        {
                            "type": "text",
                            "text": m["content"],
                            "cache_control": {"type": "ephemeral"},
                        }
                    ],
                }
            )
        else:
            cached_messages.append({"role": m["role"], "content": m["content"]})

    body: dict[str, Any] = {
        "model": model_id,
        "max_tokens": max_tokens,
        "system": [
            {
                "type": "text",
                "text": system_prompt,
                "cache_control": {"type": "ephemeral"},
            }
        ],
        "messages": cached_messages,
    }
    with httpx.Client(timeout=timeout) as client:
        resp = client.post("https://api.anthropic.com/v1/messages", headers=headers, json=body)
    if resp.status_code >= 400:
        detail = resp.text[:400]
        raise RuntimeError(f"Anthropic HTTP {resp.status_code}: {detail}")
    data = resp.json()
    blocks = data.get("content") or []
    texts = [
        str(block.get("text", ""))
        for block in blocks
        if isinstance(block, dict) and block.get("type") == "text"
    ]
    joined = "\n".join(t for t in texts if t).strip()
    if not joined:
        raise RuntimeError("Claude returned no text blocks.")

    usage = data.get("usage") or {}
    in_tok = int(usage.get("input_tokens") or 0) + int(usage.get("cache_read_input_tokens") or 0)
    out_tok = int(usage.get("output_tokens") or 0)
    cache_tok = int(usage.get("cache_read_input_tokens") or 0)
    return joined, in_tok, out_tok, cache_tok


def call_worker(
    model_label: str,
    system_prompt: str,
    user_prompt: str,
    vault: dict[str, Any],
    *,
    history: list[dict[str, Any]] | None = None,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_tokens: int | None = None,
) -> WorkerResult:
    """Invoke a configured worker model safely with multi-turn context, timeouts, and exact token/cost accounting."""
    from hq.budget import estimate_call_cost_usd

    resolved_label = normalize_model_label(model_label, default=model_label)
    msgs = _trim_history(history)
    if not msgs or msgs[-1]["role"] != "user" or msgs[-1]["content"] != user_prompt:
        msgs.append({"role": "user", "content": user_prompt})

    try:
        if resolved_label.startswith("Custom: "):
            name = resolved_label[8:]
            cfg = vault.get("CUSTOM_APIS", {}).get(name, {})
            key = cfg.get("api_key", "").strip()
            base_url = cfg.get("base_url", "").strip()
            model_id = cfg.get("model", "").strip()
            if not key:
                return WorkerResult(False, "", resolved_label, error=f"Missing API key for {name} in Master Vault.")
            if not base_url or not model_id:
                return WorkerResult(False, "", resolved_label, error=f"Incomplete Base URL or Model ID for {name}.")
            content, reasoning, in_t, out_t, c_t = _call_openai_compat(
                base_url=base_url,
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens,
            )
            return WorkerResult(
                True,
                content,
                resolved_label,
                reasoning=reasoning,
                input_tokens=in_t,
                output_tokens=out_t,
                cache_read_tokens=c_t,
                cost_usd=0.0,
            )

        if resolved_label.startswith("OpenRouter:"):
            key = vault.get("OPENROUTER_API_KEY", "").strip()
            if not key:
                return WorkerResult(False, "", resolved_label, error="Missing OpenRouter API key in Master Vault.")
            model_id = OPENROUTER_MODEL_IDS.get(resolved_label) or resolved_label.split(":", 1)[1].strip()
            if not model_id:
                model_id = "openrouter/auto"
            content, reasoning, in_t, out_t, c_t = _call_openai_compat(
                base_url="https://openrouter.ai/api/v1",
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens,
            )
            cost = estimate_call_cost_usd(resolved_label, input_tokens=in_t, output_tokens=out_t, cache_read_tokens=c_t)
            return WorkerResult(
                True,
                content,
                resolved_label,
                reasoning=reasoning,
                input_tokens=in_t,
                output_tokens=out_t,
                cache_read_tokens=c_t,
                cost_usd=cost,
            )

        if "DeepSeek" in resolved_label:
            key = vault.get("DEEPSEEK_API_KEY", "").strip()
            if not key:
                return WorkerResult(False, "", resolved_label, error="Missing DeepSeek API key in Master Vault.")
            model_id = DEEPSEEK_MODEL_IDS.get(
                resolved_label,
                "deepseek-v4-pro" if "Pro" in resolved_label else "deepseek-flash",
            )
            content, reasoning, in_t, out_t, c_t = _call_openai_compat(
                base_url="https://api.deepseek.com",
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens,
            )
            cost = estimate_call_cost_usd(resolved_label, input_tokens=in_t, output_tokens=out_t, cache_read_tokens=c_t)
            return WorkerResult(
                True,
                content,
                resolved_label,
                reasoning=reasoning,
                input_tokens=in_t,
                output_tokens=out_t,
                cache_read_tokens=c_t,
                cost_usd=cost,
            )

        if "Gemini" in resolved_label:
            key = vault.get("GEMINI_API_KEY", "").strip()
            if not key:
                return WorkerResult(False, "", resolved_label, error="Missing Gemini API key in Master Vault.")
            model_id = GEMINI_MODEL_IDS.get(resolved_label, "gemini-3.5-flash-lite")
            content, in_t, out_t, c_t = _call_gemini(
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens,
            )
            cost = estimate_call_cost_usd(resolved_label, input_tokens=in_t, output_tokens=out_t, cache_read_tokens=c_t)
            return WorkerResult(
                True,
                content,
                resolved_label,
                input_tokens=in_t,
                output_tokens=out_t,
                cache_read_tokens=c_t,
                cost_usd=cost,
            )

        if "OpenAI" in resolved_label:
            key = vault.get("OPENAI_API_KEY", "").strip()
            if not key:
                return WorkerResult(False, "", resolved_label, error="Missing OpenAI API key in Master Vault.")
            model_id = OPENAI_MODEL_IDS.get(resolved_label, "gpt-6-luna")
            content, _, in_t, out_t, c_t = _call_openai_compat(
                base_url="https://api.openai.com/v1",
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens,
                use_max_completion_tokens=True,
            )
            cost = estimate_call_cost_usd(resolved_label, input_tokens=in_t, output_tokens=out_t, cache_read_tokens=c_t)
            return WorkerResult(
                True,
                content,
                resolved_label,
                input_tokens=in_t,
                output_tokens=out_t,
                cache_read_tokens=c_t,
                cost_usd=cost,
            )

        if "Claude" in resolved_label:
            key = vault.get("CLAUDE_API_KEY", "").strip()
            if not key:
                return WorkerResult(False, "", resolved_label, error="Missing Claude API key in Master Vault.")
            model_id = CLAUDE_MODEL_IDS.get(resolved_label, "claude-sonnet-5-6")
            content, in_t, out_t, c_t = _call_claude(
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens or 4096,
            )
            cost = estimate_call_cost_usd(resolved_label, input_tokens=in_t, output_tokens=out_t, cache_read_tokens=c_t)
            return WorkerResult(
                True,
                content,
                resolved_label,
                input_tokens=in_t,
                output_tokens=out_t,
                cache_read_tokens=c_t,
                cost_usd=cost,
            )

        return WorkerResult(False, "", resolved_label, error=f"Unsupported model selection: {resolved_label}")

    except Exception as exc:
        return WorkerResult(False, "", resolved_label, error=f"{resolved_label} error: {exc}")


def test_provider_connection(provider_name: str, vault: dict[str, Any], *, is_custom: bool = False) -> tuple[bool, str]:
    """Send a tiny live ping to verify credentials and endpoint reachability."""
    if is_custom:
        label = f"Custom: {provider_name}"
    else:
        mapping = {
            "DeepSeek": "DeepSeek Flash (V4.1)",
            "Gemini": "Gemini 3.5 Flash-Lite",
            "OpenAI": "OpenAI GPT-6 Luna",
            "Claude": "Claude Haiku 5.5",
            "OpenRouter": "OpenRouter: Free Router ($0)",
        }
        if provider_name not in STANDARD_KEY_MAP:
            return False, f"Unknown provider: {provider_name}"
        label = mapping[provider_name]

    res = call_worker(
        label,
        "Reply with the single word OK.",
        "Ping",
        vault,
        timeout=15.0,
        max_tokens=64,
    )
    if res.ok:
        return True, f"Connected ({label}): {res.content[:60]}"
    return False, res.error
