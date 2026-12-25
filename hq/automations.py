"""Autonomous Personal Automation Engine: Cron Schedules, Quiet Hours, NO_REPLY Suppression & Webhooks."""

from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Any

import httpx

from hq.agent import execute_order
from hq.config import normalize_model_label, utc_now_iso
from hq.llm import select_auto_route_model
from hq.memory import build_memory_context_block
from hq.tools import validate_external_url

SAFE_AUTOMATION_TOOLS = {"web_search", "http_fetch", "workspace_list", "workspace_read", "memory_search", "memory_save"}


def _cron_field_matches(field: str, value: int, minimum: int, maximum: int) -> bool:
    """Evaluate one standard 5-field cron component (*, */n, a, a-b, a-b/n, comma lists)."""
    raw = (field or "*").strip()
    if raw == "*":
        return True
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        step = 1
        if "/" in part:
            base, step_str = part.split("/", 1)
            try:
                step = max(1, int(step_str))
            except ValueError:
                return False
        else:
            base = part

        if base == "*":
            if (value - minimum) % step == 0:
                return True
        elif "-" in base:
            lo_s, hi_s = base.split("-", 1)
            try:
                lo, hi = int(lo_s), int(hi_s)
            except ValueError:
                return False
            if lo <= value <= hi and (value - lo) % step == 0:
                return True
        else:
            try:
                target = int(base)
            except ValueError:
                return False
            # Allow 7 as Sunday alias for weekday field (0-6)
            if maximum == 6 and target == 7:
                target = 0
            if value == target:
                return True
    return False


def cron_matches_now(cron_expr: str, dt: datetime | None = None) -> bool:
    """Return True if a 5-field crontab expression matches the given UTC datetime."""
    parts = (cron_expr or "").strip().split()
    if len(parts) != 5:
        return False
    now = (dt or datetime.now(timezone.utc)).astimezone(timezone.utc)
    # Python weekday(): Monday=0..Sunday=6 -> standard cron Sunday=0..Saturday=6
    cron_dow = (now.weekday() + 1) % 7
    return (
        _cron_field_matches(parts[0], now.minute, 0, 59)
        and _cron_field_matches(parts[1], now.hour, 0, 23)
        and _cron_field_matches(parts[2], now.day, 1, 31)
        and _cron_field_matches(parts[3], now.month, 1, 12)
        and _cron_field_matches(parts[4], cron_dow, 0, 6)
    )


def is_within_active_hours(start_hour: int | None, end_hour: int | None, dt: datetime | None = None) -> bool:
    """Return True if the current UTC hour falls within configured active hours (supports wrap-around)."""
    if start_hour is None or end_hour is None:
        return True
    s = max(0, min(23, int(start_hour)))
    e = max(0, min(23, int(end_hour)))
    if s == e:
        return True
    hour = (dt or datetime.now(timezone.utc)).astimezone(timezone.utc).hour
    if s < e:
        return s <= hour < e
    return hour >= s or hour < e


def is_no_reply(text: str) -> bool:
    """Detect OpenClaw-style NO_REPLY silent suppression token."""
    cleaned = (text or "").strip().strip("`").strip()
    return cleaned.upper() in ("NO_REPLY", "NO-REPLY", "NO_ACTION", "[NO_REPLY]")


def normalize_automation(raw: dict[str, Any], *, existing: dict[str, Any] | None = None) -> dict[str, Any]:
    """Validate and normalize a personal automation / routine configuration."""
    base = dict(existing or {})
    trigger_type = str(raw.get("triggerType") or base.get("triggerType") or "schedule").strip().lower()
    if trigger_type not in ("schedule", "webhook", "manual"):
        trigger_type = "schedule"

    raw_tools = raw.get("tools") if isinstance(raw.get("tools"), list) else base.get("tools")
    if not isinstance(raw_tools, list):
        raw_tools = ["web_search", "memory_search", "memory_save"]
    tools = [str(t) for t in raw_tools if str(t) in SAFE_AUTOMATION_TOOLS or str(t).startswith("mcp:")]

    webhook_secret = str(raw.get("webhookSecret") or base.get("webhookSecret") or "").strip()
    if not webhook_secret:
        webhook_secret = f"bmh_{secrets.token_urlsafe(24)}"

    def _opt_hour(val: Any, fallback: int | None) -> int | None:
        if val is None or val == "":
            return fallback
        try:
            return max(0, min(23, int(val)))
        except (TypeError, ValueError):
            return fallback

    return {
        "name": str(raw.get("name") or base.get("name") or "Personal Automation").strip()[:120],
        "description": str(raw.get("description") or base.get("description") or "").strip()[:300],
        "prompt": str(raw.get("prompt") or base.get("prompt") or "").strip()[:8000],
        "triggerType": trigger_type,
        "cron": str(raw.get("cron") if "cron" in raw else base.get("cron") or "0 8 * * *").strip()[:60],
        "socketId": str(raw.get("socketId") or base.get("socketId") or "researcher").strip()[:48],
        "model": normalize_model_label(raw.get("model") or base.get("model") or "Auto-Route"),
        "tools": tools,
        "activeHoursStart": _opt_hour(raw.get("activeHoursStart"), base.get("activeHoursStart")),
        "activeHoursEnd": _opt_hour(raw.get("activeHoursEnd"), base.get("activeHoursEnd")),
        "allowNoReply": bool(raw.get("allowNoReply", base.get("allowNoReply", True))),
        "notifyWebhookUrl": str(
            raw.get("notifyWebhookUrl") if "notifyWebhookUrl" in raw else base.get("notifyWebhookUrl") or ""
        ).strip()[:500],
        "webhookSecret": webhook_secret,
        "enabled": bool(raw.get("enabled", base.get("enabled", True))),
        "lastRunAt": str(base.get("lastRunAt") or ""),
        "lastStatus": str(base.get("lastStatus") or "never"),
    }


def dispatch_outbound_webhook(url: str, title: str, content: str, *, automation_id: str) -> tuple[bool, str]:
    """Push an actionable automation result to Discord, Slack, Telegram, n8n, or a custom webhook (SSRF-safe)."""
    cleaned = (url or "").strip()
    if not cleaned:
        return True, ""
    ok_url, checked = validate_external_url(cleaned)
    if not ok_url:
        return False, checked

    summary = f"Botfather Mafia · {title}\n\n{content[:3200]}"
    payload: dict[str, Any] = {
        "source": "botfather-mafia",
        "automationId": automation_id,
        "title": title,
        "text": summary,       # Slack / n8n / generic
        "content": summary,    # Discord webhook compatible
        "timestamp": utc_now_iso(),
    }
    try:
        with httpx.Client(timeout=12.0, follow_redirects=False) as client:
            resp = client.post(checked, json=payload, headers={"User-Agent": "BotfatherMafiaHQ/2.0"})
        if resp.status_code >= 400:
            return False, f"Outbound webhook HTTP {resp.status_code}: {resp.text[:200]}"
        return True, f"Delivered (HTTP {resp.status_code})"
    except Exception as exc:
        return False, f"Outbound webhook error: {exc}"


def execute_automation_run(
    *,
    owner_id: str,
    automation: dict[str, Any],
    sockets: list[dict[str, Any]],
    memories: list[dict[str, Any]],
    mcp_servers: list[dict[str, Any]],
    vault: dict[str, Any],
    trigger_source: str = "manual",
    event_payload: dict[str, Any] | None = None,
    respect_quiet_hours: bool = False,
    memory_hook: Any = None,
) -> dict[str, Any]:
    """Execute one autonomous personal automation run with Standing Orders, Memory, Tools, and NO_REPLY check."""
    now_iso = utc_now_iso()
    auto_id = str(automation.get("id") or "")
    name = str(automation.get("name") or "Automation")

    if respect_quiet_hours and not is_within_active_hours(
        automation.get("activeHoursStart"),
        automation.get("activeHoursEnd"),
    ):
        return {
            "automationId": auto_id,
            "automationName": name,
            "triggerSource": trigger_source,
            "status": "quiet_hours_skipped",
            "model": "",
            "output": "Skipped outside configured active hours.",
            "trace": [],
            "delivered": False,
            "deliveryNote": "",
            "createdAt": now_iso,
        }

    by_id = {s["id"]: s for s in sockets}
    sock = by_id.get(str(automation.get("socketId") or "researcher"))
    raw_model = str(automation.get("model") or "Auto-Route")
    if raw_model == "Auto-Route" and sock and sock.get("model") and sock["model"] != "Auto-Route":
        raw_model = str(sock["model"])

    prompt = str(automation.get("prompt") or "").strip()
    if event_payload:
        prompt = f"{prompt}\n\nINCOMING TRIGGER EVENT PAYLOAD:\n{event_payload}"

    model_label = select_auto_route_model(prompt, vault) if raw_model == "Auto-Route" else raw_model

    base_mindset = (
        sock.get("mindset")
        if sock and sock.get("mindset")
        else "You are an autonomous Botfather Mafia personal automation agent."
    )
    if automation.get("allowNoReply", True):
        base_mindset += (
            "\n\nAUTONOMOUS SILENCE RULE: If you checked the task and there is nothing actionable, urgent, "
            "or new to report to the owner, reply with the exact single token `NO_REPLY` and nothing else."
        )
    mem_block = build_memory_context_block(memories, prompt)
    system_prompt = f"{base_mindset}{mem_block}"

    allowed_tools = set(automation.get("tools") or []) & (
        SAFE_AUTOMATION_TOOLS | {f"mcp:{t}" for t in ()}
    )
    # Also permit explicitly selected MCP tools (`mcp:...`)
    for t in automation.get("tools") or []:
        if str(t).startswith("mcp:"):
            allowed_tools.add(str(t))

    outcome = execute_order(
        owner_id=owner_id,
        model_label=model_label,
        base_system_prompt=system_prompt,
        user_order=prompt,
        history=[],
        vault=vault,
        allowed_tools=allowed_tools,
        max_steps=5,
        require_approval=False,  # Autonomous runs only use safe read/memory/explicitly allowed tools
        auto_jev=False,
        auto_revise=False,
        memories=memories,
        memory_hook=memory_hook,
        mcp_servers=mcp_servers,
    )

    if not outcome.ok:
        return {
            "automationId": auto_id,
            "automationName": name,
            "triggerSource": trigger_source,
            "status": "error",
            "model": model_label,
            "output": outcome.error or "Automation failed.",
            "trace": outcome.trace,
            "delivered": False,
            "deliveryNote": "",
            "createdAt": now_iso,
        }

    if automation.get("allowNoReply", True) and is_no_reply(outcome.content):
        return {
            "automationId": auto_id,
            "automationName": name,
            "triggerSource": trigger_source,
            "status": "silent_no_reply",
            "model": model_label,
            "output": "NO_REPLY — Checked cleanly; no alert needed.",
            "trace": outcome.trace,
            "delivered": False,
            "deliveryNote": "Suppressed via NO_REPLY",
            "createdAt": now_iso,
        }

    delivered = False
    delivery_note = ""
    notify_url = str(automation.get("notifyWebhookUrl") or "").strip()
    if notify_url:
        delivered, delivery_note = dispatch_outbound_webhook(
            notify_url,
            name,
            outcome.content,
            automation_id=auto_id,
        )

    return {
        "automationId": auto_id,
        "automationName": name,
        "triggerSource": trigger_source,
        "status": "completed",
        "model": model_label,
        "output": outcome.content,
        "trace": outcome.trace,
        "delivered": delivered,
        "deliveryNote": delivery_note,
        "createdAt": now_iso,
    }
