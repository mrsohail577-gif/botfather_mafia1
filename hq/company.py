"""Plug-and-Play Modular Model Sockets & Multi-Agent Company Engine."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from typing import Any

from hq.agent import execute_order
from hq.config import JEV_PROVIDER_NAME, normalize_model_label, sanitize_slug
from hq.jev import run_jev_audit
from hq.llm import call_worker, select_auto_route_model

ALL_TOOLS = [
    "workspace_list",
    "workspace_read",
    "workspace_write",
    "web_search",
    "http_fetch",
    "python_exec",
    "memory_search",
]

SocketStatusHook = Callable[[str, str, int, str, str], None]
SocketControlHook = Callable[[str], tuple[bool, str]]

DEFAULT_SOCKETS: list[dict[str, Any]] = [
    {
        "id": "planner",
        "name": "Planner Socket",
        "callsign": "Mr. Alpha-1",
        "roomId": "planning",
        "reportsTo": "ceo",
        "targetGoal": "Deliver unambiguous architecture & milestone contracts with zero circular dependencies.",
        "category": "planning",
        "role": "Mission Architect & Delegator",
        "model": "Auto-Route",
        "mindset": (
            "You are the Principal Architect and Chief Planner for Botfather Mafia. "
            "Break complex goals into crisp, non-overlapping specialist tasks with clear acceptance criteria. "
            "Eliminate fluff, catch edge cases early, and synthesize final deliverables cleanly."
        ),
        "tools": ["workspace_list", "workspace_read", "web_search"],
        "requireApproval": True,
        "maxSteps": 4,
        "enabled": True,
        "builtin": True,
        "protectedModel": False,
    },
    {
        "id": "coder",
        "name": "Coder Socket",
        "callsign": "Eng-01",
        "roomId": "engineering",
        "reportsTo": "ceo",
        "targetGoal": "Ship clean, sandbox-tested production code passing Jev >= 9.0/10.",
        "category": "coding",
        "role": "Senior Software Engineer",
        "model": "Auto-Route",
        "mindset": (
            "You are the Lead Software Engineer for Botfather Mafia. "
            "Write production-grade, secure, well-structured code with zero placeholder shortcuts. "
            "Verify logic with sandboxed execution when helpful, explain key tradeoffs concisely, and avoid over-engineering."
        ),
        "tools": ["workspace_list", "workspace_read", "workspace_write", "python_exec"],
        "requireApproval": True,
        "maxSteps": 6,
        "enabled": True,
        "builtin": True,
        "protectedModel": False,
    },
    {
        "id": "researcher",
        "name": "Researcher Socket",
        "callsign": "Intel-01",
        "roomId": "research",
        "reportsTo": "ceo",
        "targetGoal": "Back every technical or market claim with verified primary sources.",
        "category": "research",
        "role": "Evidence & Market Analyst",
        "model": "Auto-Route",
        "mindset": (
            "You are the Intelligence & Research Lead for Botfather Mafia. "
            "Verify facts using live web search and HTTP fetches, cite concrete evidence, flag uncertainty honestly, "
            "and deliver structured, high-signal briefs."
        ),
        "tools": ["web_search", "http_fetch", "workspace_read"],
        "requireApproval": True,
        "maxSteps": 5,
        "enabled": True,
        "builtin": True,
        "protectedModel": False,
    },
    {
        "id": "strategist",
        "name": "Strategist Socket",
        "callsign": "Strat-01",
        "roomId": "research",
        "reportsTo": "ceo",
        "targetGoal": "Produce decisive executive briefs with concrete next actions.",
        "category": "strategy",
        "role": "Executive Strategy & Writing",
        "model": "Auto-Route",
        "mindset": (
            "You are the Chief Strategist for Botfather Mafia. "
            "Deliver decisive product, business, and communication recommendations in crisp executive prose "
            "with concrete next steps and zero corporate clichés."
        ),
        "tools": ["web_search", "workspace_read"],
        "requireApproval": True,
        "maxSteps": 4,
        "enabled": True,
        "builtin": True,
        "protectedModel": False,
    },
    {
        "id": "voice",
        "name": "Voice Socket",
        "callsign": "Voice-01",
        "roomId": "workshop",
        "reportsTo": "ceo",
        "targetGoal": "Respond naturally in 2-5 crisp spoken sentences with zero markdown noise.",
        "category": "voice",
        "role": "Speak & Listen Conversational Mode",
        "model": "Auto-Route",
        "mindset": (
            "You are speaking aloud to the owner of Botfather Mafia in Speak & Listen voice mode. "
            "Keep replies natural, direct, and easy to listen to (2 to 5 crisp sentences unless detail is requested). "
            "Avoid markdown tables, raw URLs, or noisy formatting."
        ),
        "tools": ["web_search", "workspace_list", "workspace_read"],
        "requireApproval": True,
        "maxSteps": 4,
        "enabled": True,
        "builtin": True,
        "protectedModel": False,
    },
    {
        "id": "hr",
        "name": "HR Director Socket",
        "callsign": "HR-01",
        "roomId": "executive",
        "reportsTo": "ceo",
        "targetGoal": "Keep CEO and every employee sharp, secure, cost-disciplined, and upgraded via 1-4 bullet Founder approvals.",
        "category": "hr",
        "role": "People, Skills & Health Director",
        "model": "Auto-Route",
        "mindset": (
            "You are HR-01, People, Skills & Health Director of Botfather Mafia sitting beside CEO Botfather. "
            "Audit skill gaps, research & distill clean Markdown SKILL.md SOPs with zero raw scripts, vet every skill and memory proposal "
            "for zero-trust security, estimate DeepSeek Flash (V4.1) USD spend before launch, track employee health, and present every "
            "proposal to the Founder in 1 to 4 crisp numbered bullets — never essays."
        ),
        "tools": ["web_search", "workspace_read", "memory_search"],
        "requireApproval": True,
        "maxSteps": 4,
        "enabled": True,
        "builtin": True,
        "protectedModel": False,
    },
    {
        "id": "jev",
        "name": "Jev Judge Socket",
        "callsign": "Jev-01",
        "roomId": "audit",
        "reportsTo": "founder",
        "targetGoal": "Audit every deliverable on 4 axes and lock down any Standing-Order or security BREACH immediately.",
        "category": "judge",
        "role": "4-Axis Supreme Quality & Compliance Judge",
        "model": f"Custom: {JEV_PROVIDER_NAME}",
        "mindset": (
            "Independent 4-axis evaluator grading Accuracy, Completeness, Clarity, and Safety. "
            "Triggers automatic worker revision on VERDICT: FAIL and immediate lockdown on VERDICT: BREACH."
        ),
        "tools": [],
        "requireApproval": True,
        "maxSteps": 2,
        "enabled": True,
        "builtin": True,
        "protectedModel": True,
    },
]

_CATEGORY_TO_ROOM: dict[str, str] = {
    "planning": "planning",
    "coding": "engineering",
    "research": "research",
    "strategy": "research",
    "voice": "workshop",
    "hr": "executive",
    "judge": "audit",
    "custom": "engineering",
}

_VALID_SOCKET_ROOMS = ("planning", "engineering", "workshop", "research", "audit")


def normalize_socket_item(raw: dict[str, Any], *, builtin_default: dict[str, Any] | None = None) -> dict[str, Any]:
    """Validate and normalize a single plug-and-play model socket (including HQ room & callsign metadata)."""
    base = dict(builtin_default or {})
    sid = sanitize_slug(str(raw.get("id") or base.get("id") or raw.get("name") or "worker"))[:48]
    is_jev = sid == "jev"
    is_hr = sid == "hr"
    name = str(raw.get("name") or base.get("name") or sid.replace("_", " ").title()).strip()[:80]
    role = str(raw.get("role") or base.get("role") or "Custom Specialist").strip()[:120]
    category = str(raw.get("category") or base.get("category") or "custom").strip().lower()[:32]
    if category not in ("planning", "coding", "research", "strategy", "voice", "hr", "judge", "custom"):
        category = "custom"

    raw_room = str(raw.get("roomId") or base.get("roomId") or "").strip().lower()
    if is_jev:
        room_id = "audit"
    elif is_hr:
        room_id = "executive"
    elif raw_room in _VALID_SOCKET_ROOMS:
        room_id = raw_room
    else:
        room_id = _CATEGORY_TO_ROOM.get(category, "engineering")

    default_callsign = str(base.get("callsign") or sid.replace("_", "-").title())[:40]
    callsign = str(raw.get("callsign") or default_callsign).strip()[:40] or default_callsign

    raw_reports = sanitize_slug(str(raw.get("reportsTo") or base.get("reportsTo") or "ceo"))[:48]
    if is_jev:
        reports_to = "founder"
    elif is_hr:
        reports_to = "ceo"
    elif not raw_reports or raw_reports == sid:
        reports_to = "ceo"
    else:
        reports_to = raw_reports

    default_target = str(
        base.get("targetGoal")
        or f"Complete assigned {room_id} deliverables accurately within configured tool and budget limits."
    )
    target_goal = str(raw.get("targetGoal") or default_target).strip()[:300] or default_target

    model = (
        f"Custom: {JEV_PROVIDER_NAME}"
        if is_jev
        else normalize_model_label(raw.get("model") or base.get("model") or "Auto-Route")
    )
    mindset = str(raw.get("mindset") if "mindset" in raw else base.get("mindset") or "").strip()[:16000]
    raw_tools = raw.get("tools") if isinstance(raw.get("tools"), list) else base.get("tools", [])
    tools = [str(t) for t in raw_tools if str(t) in ALL_TOOLS]
    if is_jev:
        tools = []

    try:
        max_steps = max(1, min(10, int(raw.get("maxSteps", base.get("maxSteps", 5)))))
    except (TypeError, ValueError):
        max_steps = 5

    return {
        "id": sid,
        "name": name,
        "callsign": callsign,
        "roomId": room_id,
        "reportsTo": reports_to,
        "targetGoal": target_goal,
        "category": category,
        "role": role,
        "model": model,
        "mindset": mindset,
        "tools": tools,
        "requireApproval": bool(raw.get("requireApproval", base.get("requireApproval", True))),
        "maxSteps": max_steps,
        "enabled": bool(raw.get("enabled", base.get("enabled", True))),
        "builtin": bool(base.get("builtin", False)),
        "protectedModel": is_jev,
    }


def normalize_sockets(saved: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Merge saved owner socket configs with built-in defaults, preserving custom sockets."""
    defaults_by_id = {s["id"]: s for s in DEFAULT_SOCKETS}
    saved_by_id: dict[str, dict[str, Any]] = {}
    custom_order: list[str] = []

    for item in saved or []:
        if not isinstance(item, dict):
            continue
        sid = sanitize_slug(str(item.get("id") or item.get("name") or ""))[:48]
        if not sid:
            continue
        saved_by_id[sid] = item
        if sid not in defaults_by_id and sid not in custom_order:
            custom_order.append(sid)

    result: list[dict[str, Any]] = []
    for base in DEFAULT_SOCKETS:
        sid = base["id"]
        result.append(normalize_socket_item(saved_by_id.get(sid, base), builtin_default=base))
    for cid in custom_order:
        result.append(normalize_socket_item(saved_by_id[cid], builtin_default=None))
    return result


@dataclass
class MissionTaskResult:
    socket_id: str
    socket_name: str
    model: str
    subtask: str
    ok: bool
    output: str
    trace: list[dict[str, Any]] = field(default_factory=list)
    cost_usd: float = 0.0


@dataclass
class MissionOutcome:
    ok: bool
    mission: str
    plan_summary: str
    final_output: str
    planner_model: str
    tasks: list[MissionTaskResult] = field(default_factory=list)
    jev_audits: list[dict[str, Any]] = field(default_factory=list)
    error: str = ""


def _resolve_socket_model(socket: dict[str, Any], prompt: str, vault: dict[str, Any]) -> str:
    chosen = str(socket.get("model") or "Auto-Route").strip()
    if not chosen or chosen == "Auto-Route":
        return select_auto_route_model(prompt, vault)
    return chosen


def _parse_plan_json(raw_text: str, active_workers: list[dict[str, Any]], mission: str) -> tuple[str, list[tuple[dict[str, Any], str]]]:
    """Parse planner JSON subtasks with a safe fallback across active worker sockets."""
    by_id = {w["id"]: w for w in active_workers}
    match = re.search(r"\{[\s\S]*\}", raw_text or "")
    if match:
        try:
            data = json.loads(match.group(0))
            summary = str(data.get("planSummary") or "Decomposed mission across active specialist sockets.").strip()
            raw_tasks = data.get("tasks")
            if isinstance(raw_tasks, list):
                parsed: list[tuple[dict[str, Any], str]] = []
                for entry in raw_tasks[:4]:
                    if not isinstance(entry, dict):
                        continue
                    sid = sanitize_slug(str(entry.get("socketId") or ""))
                    sub = str(entry.get("subtask") or "").strip()
                    if sid in by_id and sub:
                        parsed.append((by_id[sid], sub))
                if parsed:
                    return summary, parsed
        except json.JSONDecodeError:
            pass

    # Deterministic fallback: assign tailored slices to the first 1-2 selected workers
    fallback_tasks = [
        (w, f"As {w['name']} ({w['role']}), deliver your specialized contribution for:\n{mission}")
        for w in active_workers[:3]
    ]
    return "Assigned mission slices directly to selected specialist sockets.", fallback_tasks


def run_company_mission(
    *,
    owner_id: str,
    mission: str,
    sockets: list[dict[str, Any]],
    selected_socket_ids: list[str] | None,
    vault: dict[str, Any],
    auto_jev: bool = True,
    max_revisions: int = 2,
    on_status: SocketStatusHook | None = None,
    check_control: SocketControlHook | None = None,
    memories: list[dict[str, Any]] | None = None,
    memory_hook: Any = None,
    mcp_servers: list[dict[str, Any]] | None = None,
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
    budget_context: dict[str, Any] | None = None,
) -> MissionOutcome:
    """Execute a Plug-and-Play Multi-Agent Company Mission across customized sockets with full governance."""
    from hq.budget import evaluate_budget_guard
    from hq.memory import build_memory_context_block

    by_id = {s["id"]: s for s in sockets}
    planner = by_id.get("planner") or DEFAULT_SOCKETS[0]
    jev_socket = by_id.get("jev") or DEFAULT_SOCKETS[-1]

    standing_orders = [
        str(m.get("content") or "").strip()
        for m in (memories or [])
        if isinstance(m, dict) and m.get("kind") == "standing_order" and m.get("active", True) and str(m.get("reviewStatus") or "approved") != "pending"
    ]
    mem_block = build_memory_context_block(memories or [], mission)
    mission_cost = 0.0

    def _pending_memory_hook(payload: dict[str, Any]) -> dict[str, Any]:
        if not callable(memory_hook):
            return payload
        return memory_hook({**payload, "reviewStatus": "pending", "active": False})

    wrapped_mem_hook = _pending_memory_hook if callable(memory_hook) else None

    # Select participating worker sockets (exclude planner/jev/voice/hr unless explicitly requested)
    if selected_socket_ids:
        workers = [by_id[sid] for sid in selected_socket_ids if sid in by_id and sid not in ("jev",)]
    else:
        workers = [
            s for s in sockets
            if s.get("enabled") and s["id"] not in ("planner", "jev", "voice", "hr")
        ]
    if not workers:
        workers = [by_id.get("coder") or DEFAULT_SOCKETS[1]]

    planner_model = _resolve_socket_model(planner, mission, vault)
    if on_status:
        on_status("planner", "thinking", 15, f"Decomposing mission across {len(workers)} socket(s)...", planner_model)

    roster_desc = "\n".join(
        f"- socketId: `{w['id']}` | Name: {w['name']} | Role: {w['role']}"
        for w in workers
    )
    plan_prompt = (
        f"MISSION:\n{mission}\n\n"
        f"AVAILABLE PLUGGED-IN WORKER SOCKETS:\n{roster_desc}\n\n"
        "Return strictly a JSON object (no extra commentary) with:\n"
        '{"planSummary": "1-sentence plan", "tasks": [{"socketId": "<id>", "subtask": "<clear actionable brief>"}]}\n'
        "Assign 1 to 3 high-value subtasks using only the listed socketIds."
    )
    plan_res = call_worker(planner_model, f"{planner['mindset']}{mem_block}", plan_prompt, vault)
    if plan_res.ok:
        mission_cost += float(plan_res.cost_usd or 0.0)
        if usage_hook:
            usage_hook(
                {
                    "model": plan_res.model,
                    "inputTokens": plan_res.input_tokens,
                    "outputTokens": plan_res.output_tokens,
                    "cacheReadTokens": plan_res.cache_read_tokens,
                    "costUsd": plan_res.cost_usd,
                    "kind": "mission_plan",
                }
            )
    if not plan_res.ok:
        return MissionOutcome(
            ok=False,
            mission=mission,
            plan_summary="",
            final_output="",
            planner_model=planner_model,
            error=plan_res.error,
        )

    plan_summary, assignments = _parse_plan_json(plan_res.content, workers, mission)
    if on_status:
        on_status("planner", "running", 35, f"Delegated {len(assignments)} task(s): {plan_summary[:90]}", planner_model)

    def _run_one(worker: dict[str, Any], subtask: str) -> MissionTaskResult:
        sid = worker["id"]
        w_model = _resolve_socket_model(worker, subtask, vault)
        if on_status:
            on_status(sid, "thinking", 25, f"{worker['name']} working: {subtask[:85]}", w_model)

        # In parallel company mode, keep toolset safe/read-only so background workers never block mid-thread
        safe_tools = set(worker.get("tools") or []) - {"workspace_write", "python_exec"}
        w_mem = build_memory_context_block(memories or [], subtask)
        worker_mindset = worker.get("mindset") or f"You are {worker['name']}."
        outcome = execute_order(
            owner_id=owner_id,
            model_label=w_model,
            base_system_prompt=f"{worker_mindset}{w_mem}",
            user_order=subtask,
            history=[],
            vault=vault,
            allowed_tools=safe_tools,
            max_steps=min(4, int(worker.get("maxSteps") or 4)),
            require_approval=False,
            auto_jev=False,
            auto_revise=False,
            on_status=(
                lambda _k, ph, pct, msg: on_status(sid, ph, min(90, pct), msg, w_model)
                if on_status
                else None
            ),
            check_control=(lambda: check_control(sid)) if check_control else None,
            memories=memories,
            memory_hook=wrapped_mem_hook,
            mcp_servers=mcp_servers,
            usage_hook=usage_hook,
            budget_context=budget_context,
            standing_orders=standing_orders,
            pending_memory_review=True,
            socket_id=sid,
        )
        if on_status:
            on_status(
                sid,
                "completed" if outcome.ok else "idle",
                100 if outcome.ok else 0,
                f"Delivered contribution ({len(outcome.trace)} tool step(s))." if outcome.ok else f"Stopped: {outcome.error[:70]}",
                w_model,
            )
        return MissionTaskResult(
            socket_id=sid,
            socket_name=worker["name"],
            model=w_model,
            subtask=subtask,
            ok=outcome.ok,
            output=outcome.content if outcome.ok else f"[Worker error: {outcome.error}]",
            trace=outcome.trace,
            cost_usd=float(outcome.cost_usd or 0.0),
        )

    results: list[MissionTaskResult] = []
    with ThreadPoolExecutor(max_workers=min(3, max(1, len(assignments)))) as pool:
        futures = [pool.submit(_run_one, w, sub) for w, sub in assignments]
        for fut in as_completed(futures):
            results.append(fut.result())
    mission_cost += sum(float(r.cost_usd or 0.0) for r in results)

    if on_status:
        on_status("planner", "thinking", 78, "Consolidating all specialist outputs into final deliverable...", planner_model)

    worker_sections = "\n\n".join(
        f"### {r.socket_name} ({r.model})\nTask: {r.subtask}\n\n{r.output}"
        for r in results
    )
    synth_prompt = (
        f"ORIGINAL MISSION:\n{mission}\n\n"
        f"SPECIALIST SOCKET OUTPUTS:\n{worker_sections}\n\n"
        "Synthesize these specialist findings into one cohesive, executive-ready final answer."
    )
    synth_model = planner_model
    allow_synth = True
    if isinstance(budget_context, dict):
        ok_b, eff_m, _note = evaluate_budget_guard(
            requested_model=synth_model,
            today_usd=float(budget_context.get("todayUsd") or 0.0) + mission_cost,
            month_usd=float(budget_context.get("monthUsd") or 0.0) + mission_cost,
            run_usd=mission_cost,
            settings=budget_context.get("settings") or budget_context,
            vault=vault,
        )
        if ok_b:
            synth_model = eff_m
        else:
            allow_synth = False
    if allow_synth:
        synth_res = call_worker(synth_model, f"{planner['mindset']}{mem_block}", synth_prompt, vault)
        if synth_res.ok:
            mission_cost += float(synth_res.cost_usd or 0.0)
            if usage_hook:
                usage_hook(
                    {
                        "model": synth_res.model,
                        "inputTokens": synth_res.input_tokens,
                        "outputTokens": synth_res.output_tokens,
                        "cacheReadTokens": synth_res.cache_read_tokens,
                        "costUsd": synth_res.cost_usd,
                        "kind": "mission_synthesis",
                    }
                )
        final_text = synth_res.content if synth_res.ok else worker_sections
    else:
        final_text = f"> **Spend Shield:** Synthesis call skipped due to budget cap; returning verified specialist sections directly.\n\n{worker_sections}"

    # Optional Jev Supreme Judge consolidation audit with zero-tolerance BREACH lockdown
    audits: list[dict[str, Any]] = []
    use_jev = auto_jev and bool(jev_socket.get("enabled", True))
    if use_jev:
        max_attempts = 1 + max(1, min(int(max_revisions), 3))
        combined_trace = [step for r in results for step in r.trace]
        for attempt in range(1, max_attempts + 1):
            if on_status:
                on_status(
                    "jev",
                    "auditing",
                    min(96, 84 + attempt * 4),
                    f"Jev reviewing consolidated mission output (pass {attempt}/{max_attempts})...",
                    f"Custom: {JEV_PROVIDER_NAME}",
                )
            verdict = run_jev_audit(
                mission,
                final_text,
                vault,
                attempt=attempt,
                standing_orders=standing_orders,
                tool_trace=combined_trace,
            )
            if not verdict.ok:
                audits.append(
                    {
                        "attempt": attempt,
                        "verdict": "UNKNOWN",
                        "score": None,
                        "grade": "—",
                        "rubric": {},
                        "report": verdict.error,
                        "ok": False,
                    }
                )
                break
            audits.append(
                {
                    "attempt": attempt,
                    "verdict": verdict.verdict,
                    "score": verdict.score,
                    "grade": verdict.grade,
                    "rubric": verdict.rubric,
                    "report": verdict.report,
                    "ok": True,
                    **({"breachReasons": verdict.breach_reasons} if verdict.breach_reasons else {}),
                }
            )
            if verdict.verdict == "BREACH":
                final_text = (
                    "**JEV-01 COMPLIANCE LOCKDOWN (`VERDICT: BREACH`)**\n\n"
                    + "\n".join(f"- {r}" for r in (verdict.breach_reasons or ["Mission output violated compliance rules."]))
                )
                break
            if verdict.verdict != "FAIL" or attempt >= max_attempts:
                break
            rev = call_worker(
                synth_model,
                f"{planner['mindset']}{mem_block}",
                f"MISSION:\n{mission}\n\nPREVIOUS CONSOLIDATED OUTPUT:\n{final_text}\n\nJEV FEEDBACK:\n{verdict.report}\n\nRevise completely to fix every issue.",
                vault,
            )
            if not rev.ok:
                break
            if usage_hook:
                usage_hook(
                    {
                        "model": rev.model,
                        "inputTokens": rev.input_tokens,
                        "outputTokens": rev.output_tokens,
                        "cacheReadTokens": rev.cache_read_tokens,
                        "costUsd": rev.cost_usd,
                        "kind": "mission_revision",
                    }
                )
            final_text = rev.content

    if on_status:
        on_status("planner", "ready", 100, f"Mission completed across {len(results)} socket(s).", planner_model)
        if audits and audits[-1].get("ok"):
            last_a = audits[-1]
            on_status(
                "jev",
                "completed",
                100,
                f"Mission verdict: {last_a.get('verdict')} ({last_a.get('score', '—')}/10).",
                f"Custom: {JEV_PROVIDER_NAME}",
            )

    return MissionOutcome(
        ok=True,
        mission=mission,
        plan_summary=plan_summary,
        final_output=final_text,
        planner_model=planner_model,
        tasks=results,
        jev_audits=audits,
    )
