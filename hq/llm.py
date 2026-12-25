"""Multi-provider LLM client, smart key-aware router, and live connection tester."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx
from google import genai
from google.genai import types as genai_types
from openai import OpenAI

from hq.config import STANDARD_KEY_MAP, validate_http_url

DEFAULT_TIMEOUT_SECONDS = 45.0
MAX_HISTORY_MESSAGES = 20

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
    if model_label.startswith("Custom: "):
        name = model_label[8:]
        cfg = vault.get("CUSTOM_APIS", {}).get(name, {})
        return bool(cfg.get("api_key", "").strip() and cfg.get("base_url", "").strip() and cfg.get("model", "").strip())
    if "DeepSeek" in model_label:
        return bool(vault.get("DEEPSEEK_API_KEY", "").strip())
    if "Gemini" in model_label:
        return bool(vault.get("GEMINI_API_KEY", "").strip())
    if "OpenAI" in model_label:
        return bool(vault.get("OPENAI_API_KEY", "").strip())
    if "Claude" in model_label:
        return bool(vault.get("CLAUDE_API_KEY", "").strip())
    return False


def select_auto_route_model(prompt: str, vault: dict[str, Any]) -> str:
    """Choose the best configured provider based on task intent and active vault keys."""
    lower = (prompt or "").lower()
    is_code = any(word in lower for word in CODE_KEYWORDS)
    is_reasoning = any(word in lower for word in REASONING_KEYWORDS)

    if is_code:
        preference = [
            "DeepSeek-Chat (V3)",
            "Claude Sonnet 4",
            "OpenAI GPT-4.1",
            "OpenAI GPT-4o",
            "Gemini 2.5 Pro",
            "Gemini 2.5 Flash",
        ]
    elif is_reasoning:
        preference = [
            "DeepSeek-Reasoner (R1)",
            "Gemini 2.5 Pro",
            "Claude Sonnet 4",
            "OpenAI GPT-4.1",
            "OpenAI GPT-4o",
            "DeepSeek-Chat (V3)",
            "Gemini 2.5 Flash",
        ]
    else:
        preference = [
            "Gemini 2.5 Flash",
            "OpenAI GPT-4o",
            "Claude Sonnet 4",
            "DeepSeek-Chat (V3)",
            "Gemini 2.5 Pro",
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
) -> tuple[str, str]:
    ok_url, valid_url = validate_http_url(base_url)
    if not ok_url:
        raise ValueError(valid_url)

    client = OpenAI(api_key=api_key, base_url=valid_url, timeout=timeout)
    payload_msgs = [{"role": "system", "content": system_prompt}] + messages
    kwargs: dict[str, Any] = {"model": model_id, "messages": payload_msgs}
    if max_tokens is not None:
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
    return content, reasoning


def _call_gemini(
    *,
    api_key: str,
    model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_tokens: int | None = None,
) -> str:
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
    return text


def _call_claude(
    *,
    api_key: str,
    model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_tokens: int = 4096,
) -> str:
    headers = {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    body = {
        "model": model_id,
        "max_tokens": max_tokens,
        "system": system_prompt,
        "messages": messages,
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
    return joined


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
    """Invoke a configured worker model safely with multi-turn context and timeouts."""
    msgs = _trim_history(history)
    if not msgs or msgs[-1]["role"] != "user" or msgs[-1]["content"] != user_prompt:
        msgs.append({"role": "user", "content": user_prompt})

    try:
        if model_label.startswith("Custom: "):
            name = model_label[8:]
            cfg = vault.get("CUSTOM_APIS", {}).get(name, {})
            key = cfg.get("api_key", "").strip()
            base_url = cfg.get("base_url", "").strip()
            model_id = cfg.get("model", "").strip()
            if not key:
                return WorkerResult(False, "", model_label, error=f"Missing API key for {name} in Master Vault.")
            if not base_url or not model_id:
                return WorkerResult(False, "", model_label, error=f"Incomplete Base URL or Model ID for {name}.")
            content, reasoning = _call_openai_compat(
                base_url=base_url,
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens,
            )
            return WorkerResult(True, content, model_label, reasoning=reasoning)

        if "DeepSeek" in model_label:
            key = vault.get("DEEPSEEK_API_KEY", "").strip()
            if not key:
                return WorkerResult(False, "", model_label, error="Missing DeepSeek API key in Master Vault.")
            model_id = "deepseek-reasoner" if "R1" in model_label else "deepseek-chat"
            content, reasoning = _call_openai_compat(
                base_url="https://api.deepseek.com",
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens,
            )
            return WorkerResult(True, content, model_label, reasoning=reasoning)

        if "Gemini" in model_label:
            key = vault.get("GEMINI_API_KEY", "").strip()
            if not key:
                return WorkerResult(False, "", model_label, error="Missing Gemini API key in Master Vault.")
            model_id = "gemini-2.5-pro" if "Pro" in model_label else "gemini-2.5-flash"
            content = _call_gemini(
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens,
            )
            return WorkerResult(True, content, model_label)

        if "OpenAI" in model_label:
            key = vault.get("OPENAI_API_KEY", "").strip()
            if not key:
                return WorkerResult(False, "", model_label, error="Missing OpenAI API key in Master Vault.")
            model_id = "gpt-4.1" if "4.1" in model_label else "gpt-4o"
            content, _ = _call_openai_compat(
                base_url="https://api.openai.com/v1",
                api_key=key,
                model_id=model_id,
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens,
            )
            return WorkerResult(True, content, model_label)

        if "Claude" in model_label:
            key = vault.get("CLAUDE_API_KEY", "").strip()
            if not key:
                return WorkerResult(False, "", model_label, error="Missing Claude API key in Master Vault.")
            content = _call_claude(
                api_key=key,
                model_id="claude-sonnet-4-20250514",
                system_prompt=system_prompt,
                messages=msgs,
                timeout=timeout,
                max_tokens=max_tokens or 4096,
            )
            return WorkerResult(True, content, model_label)

        return WorkerResult(False, "", model_label, error=f"Unsupported model selection: {model_label}")

    except Exception as exc:
        return WorkerResult(False, "", model_label, error=f"{model_label} error: {exc}")


def test_provider_connection(provider_name: str, vault: dict[str, Any], *, is_custom: bool = False) -> tuple[bool, str]:
    """Send a tiny live ping to verify credentials and endpoint reachability."""
    if is_custom:
        label = f"Custom: {provider_name}"
    else:
        mapping = {
            "DeepSeek": "DeepSeek-Chat (V3)",
            "Gemini": "Gemini 2.5 Flash",
            "OpenAI": "OpenAI GPT-4o",
            "Claude": "Claude Sonnet 4",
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
        max_tokens=12,
    )
    if res.ok:
        return True, f"Connected ({label}): {res.content[:60]}"
    return False, res.error
