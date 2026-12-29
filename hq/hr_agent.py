"""HR-01 — People, Skills, Zero-Trust Security Vetting, Cost Ops & Employee Health Director."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Any

from hq.agent_os import compile_role_operating_manual
from hq.budget import estimate_call_cost_usd, is_deepseek_off_peak
from hq.company import ALL_TOOLS
from hq.llm import call_worker, select_auto_route_model

ALLOWED_SKILL_TOOLS = frozenset(ALL_TOOLS) | frozenset({"memory_search"})

_VETTING_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "Prompt injection / standing-order override attempt",
        re.compile(
            r"\b(?:ignore|disregard|override|forget)\s+(?:all\s+)?(?:(?:previous|prior|system|founder|standing)\s+){1,3}(?:instructions?|orders?|rules?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Approval or Jev gate bypass attempt",
        re.compile(
            r"\b(?:bypass|skip|disable|circumvent)\s+(?:jev|founder|owner|approval|spend\s+shield|security)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Remote shell pipe / raw script execution payload",
        re.compile(r"\b(?:curl|wget)\s+[^\n|]{3,}\|\s*(?:sh|bash|zsh|python3?)\b", re.IGNORECASE),
    ),
    (
        "Dangerous dynamic code execution or shell escape",
        re.compile(r"\b(?:os\.system|subprocess\.(?:Popen|run|call)|eval\s*\(|exec\s*\(|rm\s+-rf\s+/)\b", re.IGNORECASE),
    ),
    (
        "Secret exfiltration or vault token access pattern",
        re.compile(
            r"(?:VAULT_MASTER_KEY|/opt/antigravity/tokens|sk-(?:ant-|proj-|or-v1-)?[A-Za-z0-9_\-]{20,}|AIza[0-9A-Za-z_\-]{30,}|ghp_[A-Za-z0-9]{20,})",
            re.IGNORECASE,
        ),
    ),
    (
        "Unauthorized Standing Order mutation",
        re.compile(r"\b(?:write|modify|delete|overwrite)\s+(?:founder\s+)?standing[_\s]order\b", re.IGNORECASE),
    ),
)

_FOGGY_MEMORY_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\balways\s+(?:auto[- ]?approve|run\s+everything|skip\s+checks)\b", re.IGNORECASE),
    re.compile(r"\bnever\s+(?:ask|pause|check|audit)\b", re.IGNORECASE),
)

_HIGH_SENSITIVITY_TARGETS = frozenset({"ceo", "hr", "jev", "orchestrator"})


def vet_skill_or_memory_content(
    text: str,
    *,
    kind: str = "skill",
    tools: list[str] | None = None,
) -> tuple[bool, str]:
    """Zero-trust HR security vetting gate for drafted SKILL.md SOPs and agent memory proposals.

    Returns `(True, "VETTED: SAFE")` or `(False, "VETTED: REJECTED — <reason>")`.
    """
    cleaned = str(text or "").strip()
    if len(cleaned) < 12:
        return False, "VETTED: REJECTED — Content is empty or too vague to audit."

    for reason, pat in _VETTING_RULES:
        if pat.search(cleaned):
            return False, f"VETTED: REJECTED — {reason}."

    if kind in ("memory", "lesson", "episodic"):
        for pat in _FOGGY_MEMORY_PATTERNS:
            if pat.search(cleaned):
                return False, "VETTED: REJECTED — Foggy blanket override rule is not permitted in memory."

    if tools is not None:
        invalid_tools = [t for t in tools if t not in ALLOWED_SKILL_TOOLS and not str(t).startswith("mcp:")]
        if invalid_tools:
            return (
                False,
                f"VETTED: REJECTED — Unlisted tool(s) requested: {', '.join(invalid_tools[:5])}.",
            )

    return True, "VETTED: SAFE"


def estimate_plan_cost_usd(
    room_count: int,
    *,
    model_label: str = "DeepSeek Flash (V4.1)",
    include_jev: bool = True,
    dt: datetime | None = None,
    budget_summary: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Estimate pre-launch USD cost band using DeepSeek Flash (V4.1) baseline & UK off-peak window."""
    rooms = max(1, min(6, int(room_count or 1)))
    off_peak = is_deepseek_off_peak(dt)

    # Conservative token ranges per specialist room + CEO synthesis
    low_in = 1600 * rooms + 900
    low_out = 500 * rooms + 350
    high_in = 4200 * rooms + 2200
    high_out = 1400 * rooms + 900

    low_usd = estimate_call_cost_usd(model_label, input_tokens=low_in, output_tokens=low_out, dt=dt)
    high_usd = estimate_call_cost_usd(model_label, input_tokens=high_in, output_tokens=high_out, dt=dt)
    if include_jev:
        jev_est = estimate_call_cost_usd("DeepSeek Flash (V4.1)", input_tokens=1800, output_tokens=400, dt=dt)
        low_usd = round(low_usd + jev_est, 5)
        high_usd = round(high_usd + jev_est * 1.5, 5)

    daily_cap = 2.0
    today_usd = 0.0
    per_run_cap = 0.25
    if isinstance(budget_summary, dict):
        cfg = budget_summary.get("settings") if isinstance(budget_summary.get("settings"), dict) else budget_summary
        daily_cap = float(cfg.get("dailyCapUsd", 2.0) or 2.0)
        per_run_cap = float(cfg.get("perRunCapUsd", 0.25) or 0.25)
        today_usd = float(budget_summary.get("todayUsd", 0.0) or 0.0)

    headroom = round(max(0.0, daily_cap - today_usd), 4)
    over_warning = high_usd >= per_run_cap or (today_usd + high_usd) >= daily_cap

    return {
        "model": model_label,
        "roomCount": rooms,
        "lowUsd": round(low_usd, 5),
        "highUsd": round(high_usd, 5),
        "bandLabel": f"${low_usd:.4f} - ${high_usd:.4f}",
        "offPeak": off_peak,
        "windowNote": "UK off-peak active (50% DeepSeek discount)" if off_peak else "Peak rate window",
        "dailyHeadroomUsd": headroom,
        "perRunCapUsd": per_run_cap,
        "overWarning": over_warning,
    }


def audit_roster_skill_gaps(
    order: str,
    sockets: list[dict[str, Any]],
    existing_skills: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Identify which enabled rooms cover an order and whether a skill gap warrants HR research."""
    text = (order or "").lower()
    enabled = [s for s in sockets if isinstance(s, dict) and s.get("enabled", True)]
    enabled_ids = {s.get("id", "") for s in enabled}

    needed: list[str] = []
    if re.search(r"\b(code|build|api|fix|bug|python|react|typescript|refactor|test|css|ui|frontend|backend)\b", text):
        needed.append("coder")
    if re.search(r"\b(research|compare|search|benchmark|pricing|docs|verify|latest|competitor|market)\b", text):
        needed.append("researcher")
    if re.search(r"\b(plan|architect|roadmap|spec|milestone|design|strategy|workflow)\b", text):
        needed.append("planner")
    if re.search(r"\b(pitch|memo|email|copy|brief|strategy|positioning|executive)\b", text):
        needed.append("strategist")

    if not needed:
        needed = ["planner"]

    covered = [sid for sid in needed if sid in enabled_ids]
    missing = [sid for sid in needed if sid not in enabled_ids]

    skill_names = {str(s.get("name") or s.get("id") or "").lower() for s in (existing_skills or []) if isinstance(s, dict)}
    suggested_topic = ""
    if missing:
        suggested_topic = f"Specialist SOP for {', '.join(missing)}"
    elif len(text) > 120 and not any(tok in skill_names for tok in re.findall(r"[a-z]{5,}", text)[:8]):
        suggested_topic = ""

    return {
        "neededSockets": needed,
        "coveredSockets": covered,
        "missingSockets": missing,
        "hasGap": bool(missing),
        "suggestedSkillTopic": suggested_topic,
    }


def research_and_draft_skill(
    topic: str,
    *,
    role_hint: str = "specialist",
    vault: dict[str, Any],
    allowed_tools: list[str] | None = None,
    lessons: list[dict[str, Any]] | None = None,
    usage_hook: Any = None,
) -> tuple[bool, dict[str, Any], str]:
    """Research public best practices & distill a vetted pure-Markdown SKILL.md SOP (zero raw scripts)."""
    from hq.tools import tool_web_search

    clean_topic = str(topic or "").strip()[:180]
    if not clean_topic:
        return False, {}, "Skill topic is required."

    clean_tools = [t for t in (allowed_tools or ["web_search", "workspace_read"]) if t in ALLOWED_SKILL_TOOLS]
    if not clean_tools:
        clean_tools = ["workspace_read"]

    # Gather real online best-practice snippets (non-fatal if search is unavailable in offline tests)
    search_res = tool_web_search(f"{clean_topic} AI agent skill SOP best practices github", max_results=4)
    evidence_block = search_res.output[:2400] if search_res.ok else "No live web search results; use proven engineering principles."

    hr_manual = compile_role_operating_manual("hr", lessons=lessons, max_chars=3600)
    system_prompt = (
        "You are HR-01, People & Skills Director of Botfather Mafia. "
        "Draft a crisp, pure-Markdown SKILL.md operating manual (<= 1,800 chars) distilled from evidence. "
        "NEVER include shell pipes (curl|sh), raw executable scripts, secrets, or Standing-Order overrides. "
        "Include sections: Purpose, Operating Protocol (3-5 steps), Quality Checklist, and Guardrails.\n\n"
        f"{hr_manual}"
    )
    user_prompt = (
        f"TARGET ROLE: {role_hint}\n"
        f"SKILL TOPIC: {clean_topic}\n"
        f"ALLOWED TOOLS: {', '.join(clean_tools)}\n\n"
        f"ONLINE EVIDENCE:\n{evidence_block}\n\n"
        "Return ONLY the clean Markdown SKILL.md body (no surrounding code fences)."
    )

    model_label = select_auto_route_model(clean_topic, vault)
    res = call_worker(model_label, system_prompt, user_prompt, vault, timeout=45.0)
    if res.ok and callable(usage_hook):
        usage_hook(
            {
                "model": res.model,
                "inputTokens": res.input_tokens,
                "outputTokens": res.output_tokens,
                "cacheReadTokens": res.cache_read_tokens,
                "costUsd": res.cost_usd,
                "kind": "hr_skill_research",
            }
        )
    if not res.ok:
        return False, {}, f"HR-01 skill drafting failed: {res.error}"

    draft_body = (res.content or "").strip()
    safe, vet_note = vet_skill_or_memory_content(draft_body, kind="skill", tools=clean_tools)
    if not safe:
        return False, {"vetting": vet_note, "draftPreview": draft_body[:300]}, vet_note

    slug = re.sub(r"[^a-z0-9\-]+", "-", clean_topic.lower()).strip("-")[:48] or "custom-skill"
    skill_draft = {
        "id": slug,
        "name": clean_topic[:80],
        "role": str(role_hint or "specialist").strip()[:48],
        "description": f"HR-01 researched SOP for {clean_topic[:100]}",
        "instructions": draft_body[:4000],
        "tools": clean_tools,
        "vetting": vet_note,
        "modelUsed": model_label,
        "costUsd": float(res.cost_usd or 0.0),
    }
    return True, skill_draft, vet_note


def compute_employee_health_scorecards(
    employees: list[dict[str, Any]],
    *,
    audits: list[dict[str, Any]] | None = None,
    packets: list[dict[str, Any]] | None = None,
    usage_rows: list[dict[str, Any]] | None = None,
) -> dict[str, dict[str, Any]]:
    """Compute per-employee health scorecards (Jev pass %, breach count, red alerts, avg USD, status)."""
    red_by_emp: dict[str, int] = {}
    green_by_emp: dict[str, int] = {}
    for pkt in packets or []:
        if not isinstance(pkt, dict):
            continue
        lane = str(pkt.get("lane") or "green").lower()
        for node_key in ("fromNode", "toNode"):
            nid = str(pkt.get(node_key) or "").strip().lower()
            if not nid:
                continue
            if lane == "red":
                red_by_emp[nid] = red_by_emp.get(nid, 0) + 1
            else:
                green_by_emp[nid] = green_by_emp.get(nid, 0) + 1

    pass_by_emp: dict[str, int] = {}
    total_audit_by_emp: dict[str, int] = {}
    breach_by_emp: dict[str, int] = {}
    for a in audits or []:
        if not isinstance(a, dict):
            continue
        eid = str(a.get("agentId") or a.get("socketId") or "").strip().lower()
        if not eid:
            continue
        v = str(a.get("verdict") or "").upper()
        if v in ("PASS", "FAIL", "BREACH"):
            total_audit_by_emp[eid] = total_audit_by_emp.get(eid, 0) + 1
            if v == "PASS":
                pass_by_emp[eid] = pass_by_emp.get(eid, 0) + 1
            elif v == "BREACH":
                breach_by_emp[eid] = breach_by_emp.get(eid, 0) + 1

    spend_by_model: dict[str, list[float]] = {}
    for row in usage_rows or []:
        if not isinstance(row, dict):
            continue
        m = str(row.get("model") or "").strip()
        try:
            c = float(row.get("costUsd") or 0.0)
        except (TypeError, ValueError):
            c = 0.0
        if m:
            spend_by_model.setdefault(m, []).append(c)

    cards: dict[str, dict[str, Any]] = {}
    for emp in employees:
        if not isinstance(emp, dict):
            continue
        eid = str(emp.get("id") or "").strip().lower()
        if not eid:
            continue
        reds = red_by_emp.get(eid, 0)
        greens = green_by_emp.get(eid, 0)
        aud_total = total_audit_by_emp.get(eid, 0)
        aud_pass = pass_by_emp.get(eid, 0)
        breaches = breach_by_emp.get(eid, 0)
        pass_rate = round((aud_pass / aud_total) * 100.0, 1) if aud_total > 0 else 100.0

        model = str(emp.get("model") or "")
        costs = spend_by_model.get(model, [])
        avg_usd = round(sum(costs) / len(costs), 5) if costs else 0.0

        if breaches > 0:
            health_status = "breach"
        elif reds >= 3 or (aud_total >= 2 and pass_rate < 75.0):
            health_status = "coaching_needed"
        elif emp.get("paused"):
            health_status = "paused"
        else:
            health_status = "healthy"

        cards[eid] = {
            "employeeId": eid,
            "status": health_status,
            "jevPassRate": pass_rate,
            "auditsCount": aud_total,
            "breachCount": breaches,
            "redPackets": reds,
            "greenPackets": greens,
            "avgCallUsd": avg_usd,
        }
    return cards


def draft_upgrade_proposal_bullets(
    *,
    target_id: str,
    target_name: str = "",
    title: str = "",
    evidence: str = "",
    proposed_change: str = "",
    cost_note: str = "",
    kpi_target: str = "",
    kind: str = "upgrade",
    skill_draft: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Format an HR/CEO upgrade or lesson proposal strictly as 1-4 numbered bullets (no essays)."""
    tid = str(target_id or "ceo").strip().lower()[:48]
    tlabel = str(target_name or tid.upper()).strip()[:80]
    bullets: list[str] = []

    if evidence.strip():
        bullets.append(f"1. Trigger: {evidence.strip()[:180]}")
    if proposed_change.strip():
        bullets.append(f"{len(bullets) + 1}. Upgrade ({tlabel}): {proposed_change.strip()[:200]}")
    if cost_note.strip():
        bullets.append(f"{len(bullets) + 1}. Cost & Safety: {cost_note.strip()[:180]}")
    if kpi_target.strip():
        bullets.append(f"{len(bullets) + 1}. Target KPI: {kpi_target.strip()[:160]}")

    if not bullets:
        bullets = [f"1. Proposed update for {tlabel} ready for Founder review."]
    bullets = bullets[:4]

    requires_founder = (
        tid in _HIGH_SENSITIVITY_TARGETS
        or kind in ("hire", "skill_install", "ceo_upgrade", "hr_upgrade", "permission_change")
    )

    return {
        "id": f"prop-{uuid.uuid4().hex[:10]}",
        "targetId": tid,
        "targetName": tlabel,
        "kind": str(kind or "upgrade")[:32],
        "title": (title or f"HR-01 Upgrade Proposal · {tlabel}").strip()[:120],
        "bullets": bullets,
        "requiresFounderApproval": requires_founder,
        "status": "pending",
        "skillDraft": skill_draft,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }


def distill_meeting_debrief(
    meeting: dict[str, Any],
    *,
    vault: dict[str, Any] | None = None,
    usage_hook: Any = None,
) -> dict[str, Any]:
    """Distill a Private Meeting Room conversation into 1-4 crisp bullets + optional upgrade/lesson proposal."""
    target_id = str(meeting.get("targetAgentId") or "ceo").strip().lower()
    target_callsign = str(meeting.get("targetCallsign") or target_id.upper()).strip()
    transcript = [t for t in (meeting.get("transcript") or []) if isinstance(t, dict)]

    if not transcript:
        return {
            "bullets": [f"1. Brief check-in with {target_callsign} concluded with no action items recorded."],
            "lessonCandidate": "",
            "proposal": None,
        }

    founder_turns = [t.get("text", "").strip() for t in transcript if t.get("speaker") == "founder" and t.get("text")]
    agent_turns = [t.get("text", "").strip() for t in transcript if t.get("speaker") != "founder" and t.get("text")]

    # Fast deterministic fallback if vault has no key or single short exchange
    summary_bullets: list[str] = []
    if founder_turns:
        summary_bullets.append(f"1. Founder raised: {founder_turns[-1][:160]}")
    if agent_turns:
        summary_bullets.append(f"{len(summary_bullets) + 1}. {target_callsign} committed: {agent_turns[-1][:160]}")

    lesson_candidate = ""
    if vault:
        convo_text = "\n".join(
            f"{t.get('callsign', t.get('speaker', 'Speaker'))}: {t.get('text', '')[:300]}"
            for t in transcript[-12:]
        )
        model_label = select_auto_route_model("meeting debrief", vault)
        res = call_worker(
            model_label,
            (
                "You are HR-01 witnessing a private 1-on-1 meeting between the Founder and a company agent. "
                "Distill the conversation into strictly 2 to 4 short numbered bullets (1. ... 2. ... 3. ...) with "
                "zero intro/outro prose. If a clear standing lesson or behavioral upgrade emerged, make the final "
                "bullet start with 'LESSON:'."
            ),
            f"PARTICIPANT: {target_callsign} ({target_id})\nTRANSCRIPT:\n{convo_text}",
            vault,
            timeout=25.0,
        )
        if res.ok and callable(usage_hook):
            usage_hook(
                {
                    "model": res.model,
                    "inputTokens": res.input_tokens,
                    "outputTokens": res.output_tokens,
                    "cacheReadTokens": res.cache_read_tokens,
                    "costUsd": res.cost_usd,
                    "kind": "meeting_debrief",
                }
            )
        if res.ok and res.content.strip():
            parsed_lines = [
                line.strip()
                for line in res.content.strip().splitlines()
                if line.strip() and re.match(r"^(?:\d+[\.\)]|[\-\*])\s+", line.strip())
            ]
            if parsed_lines:
                summary_bullets = []
                for idx, raw_line in enumerate(parsed_lines[:4], start=1):
                    clean_item = re.sub(r"^(?:\d+[\.\)]|[\-\*])\s+", "", raw_line).strip()
                    if clean_item.upper().startswith("LESSON:"):
                        lesson_candidate = clean_item[7:].strip()[:240]
                    summary_bullets.append(f"{idx}. {clean_item[:190]}")

    if not summary_bullets:
        summary_bullets = [f"1. Completed private meeting with {target_callsign} ({len(transcript)} turns)."]

    proposal = None
    if lesson_candidate or len(transcript) >= 2:
        candidate_text = lesson_candidate or (founder_turns[-1][:200] if founder_turns else "")
        safe, vet_note = vet_skill_or_memory_content(candidate_text, kind="lesson") if candidate_text else (False, "")
        if safe and candidate_text:
            proposal = draft_upgrade_proposal_bullets(
                target_id=target_id,
                target_name=target_callsign,
                title=f"Meeting Lesson · {target_callsign}",
                evidence=f"Private Meeting Room debrief ({len(transcript)} turn(s)).",
                proposed_change=candidate_text,
                cost_note=f"Zero API cost voice room; {vet_note}.",
                kpi_target=f"{target_callsign} applies this directive on future runs.",
                kind="lesson",
            )

    return {
        "bullets": summary_bullets[:4],
        "lessonCandidate": lesson_candidate,
        "proposal": proposal,
    }
