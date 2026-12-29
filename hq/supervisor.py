"""CEO Botfather + HR-01 Supervised Orchestration Engine (0-LLM Fast Path + Validated Multi-Room DAG)."""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import re
from typing import Any

from hq.agent import (
    ControlHook,
    ExecutionOutcome,
    PendingApproval,
    StatusHook,
    _apply_jev_audit_and_revisions,
    execute_order,
    resume_pending_approval,
)
from hq.agent_os import compile_role_operating_manual
from hq.company import DEFAULT_SOCKETS
from hq.hr_agent import audit_roster_skill_gaps, estimate_plan_cost_usd
from hq.llm import call_worker, select_auto_route_model
from hq.memory import build_memory_context_block

PacketHook = Callable[[str, str, str, str, str, str], None]

_DISCIPLINE_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("coder", re.compile(r"\b(code|build|implement|fix|bug|python|react|typescript|refactor|api|css|html|test|script)\b", re.I)),
    ("researcher", re.compile(r"\b(research|compare|benchmark|pricing|verify|latest|docs|competitor|search|sources|market)\b", re.I)),
    ("planner", re.compile(r"\b(plan|architect|roadmap|spec|milestone|blueprint|system\s+design|workflow)\b", re.I)),
    ("strategist", re.compile(r"\b(strategy|pitch|memo|positioning|copy|executive\s+brief|proposal|email)\b", re.I)),
)


def _extract_standing_orders(memories: list[dict[str, Any]] | None) -> list[str]:
    out: list[str] = []
    for m in memories or []:
        if not isinstance(m, dict):
            continue
        if m.get("kind") == "standing_order" and m.get("active", True) and str(m.get("reviewStatus") or "approved") != "pending":
            c = str(m.get("content") or "").strip()
            if c:
                out.append(c)
    return out


def _extract_approved_lessons(memories: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    return [
        m
        for m in (memories or [])
        if isinstance(m, dict)
        and m.get("kind") == "lesson"
        and m.get("active", True)
        and str(m.get("reviewStatus") or "approved") != "pending"
    ]


def _resolve_socket_model(socket: dict[str, Any], prompt: str, vault: dict[str, Any]) -> str:
    chosen = str(socket.get("model") or "Auto-Route").strip()
    if not chosen or chosen == "Auto-Route":
        return select_auto_route_model(prompt, vault)
    return chosen


def _topological_waves(tasks: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Validate cycle-free task dependencies and partition into 1-2 topological waves (max 3 tasks)."""
    bounded = tasks[:3]
    by_tid = {t["id"]: t for t in bounded}
    # Sanitize unknown or self dependencies
    for t in bounded:
        t["dependsOn"] = [d for d in (t.get("dependsOn") or []) if d in by_tid and d != t["id"]]

    wave1 = [t for t in bounded if not t["dependsOn"]]
    if not wave1:
        # Cycle detected -> break all deps cleanly into a single safe parallel wave
        for t in bounded:
            t["dependsOn"] = []
        return [bounded]

    done_ids = {t["id"] for t in wave1}
    remaining = [t for t in bounded if t["id"] not in done_ids]
    if not remaining:
        return [wave1]

    # Anything whose deps are satisfied in wave1 goes into wave2; break any deeper cycle cleanly
    wave2: list[dict[str, Any]] = []
    for t in remaining:
        t["dependsOn"] = [d for d in t["dependsOn"] if d in done_ids]
        wave2.append(t)
    return [wave1, wave2]


def route_founder_order(
    order: str,
    sockets: list[dict[str, Any]],
    vault: dict[str, Any],
    *,
    memories: list[dict[str, Any]] | None = None,
    existing_skills: list[dict[str, Any]] | None = None,
    budget_summary: dict[str, Any] | None = None,
    force_delegate: bool = False,
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Route a Founder order: 0-LLM single-specialist fast path OR CEO+HR multi-room DAG with 1-4 bullet brief."""
    raw = (order or "").strip()
    explicit_team = force_delegate
    if raw.lower().startswith("/team "):
        explicit_team = True
        raw = raw[6:].strip()

    enabled_workers = [
        s
        for s in (sockets or DEFAULT_SOCKETS)
        if isinstance(s, dict) and s.get("enabled", True) and s.get("id") not in ("jev", "voice", "hr")
    ]
    if not enabled_workers:
        enabled_workers = [DEFAULT_SOCKETS[1]]
    by_id = {w["id"]: w for w in enabled_workers}

    matched_disciplines = [sid for sid, pat in _DISCIPLINE_RULES if pat.search(raw) and sid in by_id]

    # Zero-LLM single-specialist fast path for simple, focused orders
    if not explicit_team and len(matched_disciplines) <= 1 and len(raw) < 220:
        chosen_id = matched_disciplines[0] if matched_disciplines else (
            "coder" if "coder" in by_id else enabled_workers[0]["id"]
        )
        chosen = by_id[chosen_id]
        return {
            "mode": "single",
            "cleanOrder": raw,
            "socketId": chosen["id"],
            "callsign": chosen.get("callsign") or chosen["name"],
            "planSummary": f"Fast-routed directly to {chosen.get('callsign') or chosen['name']} ({chosen['roomId'].title()}).",
            "waves": [[{"id": "t1", "socketId": chosen["id"], "subtask": raw, "dependsOn": []}]],
            "prelaunchBrief": None,
            "costEstimate": None,
            "skillGap": None,
        }

    # Multi-room CEO + HR triage
    gap_report = audit_roster_skill_gaps(raw, sockets, existing_skills)
    candidate_ids = [sid for sid in (matched_disciplines or gap_report["coveredSockets"]) if sid in by_id]
    if len(candidate_ids) < 2:
        for fallback_id in ("planner", "researcher", "coder", "strategist"):
            if fallback_id in by_id and fallback_id not in candidate_ids:
                candidate_ids.append(fallback_id)
            if len(candidate_ids) >= 2:
                break

    roster_lines = "\n".join(
        f"- `{w['id']}` ({w.get('callsign', w['name'])}, room={w.get('roomId', 'engineering')}): {w.get('role', '')}"
        for w in enabled_workers
    )
    lessons = _extract_approved_lessons(memories)
    ceo_manual = compile_role_operating_manual("ceo", lessons=lessons, max_chars=2600)
    triage_model = select_auto_route_model("plan and delegate multi-agent order", vault)
    triage_prompt = (
        f"FOUNDER ORDER:\n{raw}\n\n"
        f"ENABLED SPECIALIST ROOMS:\n{roster_lines}\n\n"
        "Decompose this into 2 to 3 crisp, non-overlapping tasks across the best specialist rooms.\n"
        "Return STRICTLY a JSON object:\n"
        '{"planSummary": "1 concise sentence", "tasks": [{"id": "t1", "socketId": "<id>", "subtask": "<clear brief>", "dependsOn": []}]}\n'
        "Use dependsOn only when a later room truly needs an earlier room's output (max 2 waves)."
    )
    triage_res = call_worker(
        triage_model,
        f"You are CEO Botfather triaging a Founder order with HR-01.\n{ceo_manual}",
        triage_prompt,
        vault,
        timeout=30.0,
    )
    if triage_res.ok and usage_hook:
        usage_hook(
            {
                "model": triage_res.model,
                "inputTokens": triage_res.input_tokens,
                "outputTokens": triage_res.output_tokens,
                "cacheReadTokens": triage_res.cache_read_tokens,
                "costUsd": triage_res.cost_usd,
                "kind": "ceo_triage",
            }
        )

    plan_summary = ""
    parsed_tasks: list[dict[str, Any]] = []
    if triage_res.ok and triage_res.content:
        match = re.search(r"\{[\s\S]*\}", triage_res.content)
        if match:
            try:
                data = json.loads(match.group(0))
                plan_summary = str(data.get("planSummary") or "").strip()[:220]
                for idx, entry in enumerate((data.get("tasks") or [])[:3], 1):
                    if not isinstance(entry, dict):
                        continue
                    sid = str(entry.get("socketId") or "").strip()
                    sub = str(entry.get("subtask") or "").strip()
                    if sid in by_id and sub:
                        tid = str(entry.get("id") or f"t{idx}").strip()[:16]
                        deps = [str(d).strip() for d in (entry.get("dependsOn") or []) if str(d).strip()]
                        parsed_tasks.append({"id": tid, "socketId": sid, "subtask": sub[:1600], "dependsOn": deps})
            except json.JSONDecodeError:
                parsed_tasks = []

    if not parsed_tasks:
        # Clean deterministic multi-room fallback (Wave 1 research/plan -> Wave 2 build/deliver)
        if "researcher" in candidate_ids and "coder" in candidate_ids:
            parsed_tasks = [
                {"id": "t1", "socketId": "researcher", "subtask": f"Gather verified facts, docs, and constraints for: {raw}", "dependsOn": []},
                {"id": "t2", "socketId": "coder", "subtask": f"Implement the verified solution using Intel-01's findings for: {raw}", "dependsOn": ["t1"]},
            ]
        elif "planner" in candidate_ids and "coder" in candidate_ids:
            parsed_tasks = [
                {"id": "t1", "socketId": "planner", "subtask": f"Draft crisp architecture and edge-case checklist for: {raw}", "dependsOn": []},
                {"id": "t2", "socketId": "coder", "subtask": f"Build the deliverable strictly following Mr. Alpha-1's spec for: {raw}", "dependsOn": ["t1"]},
            ]
        else:
            parsed_tasks = [
                {"id": f"t{idx}", "socketId": sid, "subtask": f"Deliver your room's specialized slice for: {raw}", "dependsOn": []}
                for idx, sid in enumerate(candidate_ids[:3], 1)
            ]

    waves = _topological_waves(parsed_tasks)
    room_callsigns = [
        f"{by_id[t['socketId']].get('callsign') or by_id[t['socketId']]['name']} ({by_id[t['socketId']].get('roomId', '').title()})"
        for wave in waves
        for t in wave
    ]
    cost_est = estimate_plan_cost_usd(
        len(parsed_tasks),
        model_label=triage_model,
        include_jev=True,
        budget_summary=budget_summary,
    )

    if not plan_summary:
        plan_summary = f"CEO + HR-01 coordinated {len(parsed_tasks)} room(s) across {len(waves)} wave(s)."

    bullets = [
        f"1. Goal: {plan_summary[:175]}",
        f"2. Team ({len(waves)} wave{'s' if len(waves) > 1 else ''}): {', '.join(room_callsigns)[:175]}",
        f"3. HR-01 Cost & Window: {cost_est['bandLabel']} on {cost_est['model']} ({cost_est['windowNote']}).",
        (
            f"4. Guardrail: Jev-01 BREACH gate active; missing room gap flagged ({', '.join(gap_report['missingSockets'])})."
            if gap_report["hasGap"]
            else "4. Guardrail: Read-only steps auto-run; mutating writes/exec pause for your approval + Jev-01 compliance audit."
        ),
    ]

    return {
        "mode": "multi",
        "cleanOrder": raw,
        "socketId": "ceo",
        "callsign": "CEO · Botfather",
        "planSummary": plan_summary,
        "waves": waves,
        "costEstimate": cost_est,
        "skillGap": gap_report,
        "prelaunchBrief": {
            "title": "CEO + HR-01 Pre-Launch Brief",
            "bullets": bullets,
            "costBand": cost_est["bandLabel"],
            "model": cost_est["model"],
            "rooms": room_callsigns,
            "waveCount": len(waves),
            "overWarning": bool(cost_est.get("overWarning", False)),
        },
        "triageCostUsd": float(triage_res.cost_usd or 0.0) if triage_res.ok else 0.0,
    }


def _run_supervisor_waves(
    *,
    owner_id: str,
    clean_order: str,
    plan_summary: str,
    waves: list[list[dict[str, Any]]],
    sockets: list[dict[str, Any]],
    vault: dict[str, Any],
    memories: list[dict[str, Any]] | None,
    memory_hook: Any,
    mcp_servers: list[dict[str, Any]] | None,
    require_approval: bool,
    auto_jev: bool,
    auto_revise: bool,
    max_revisions: int,
    on_status: StatusHook | None,
    on_packet: PacketHook | None,
    check_control: ControlHook | None,
    usage_hook: Callable[[dict[str, Any]], None] | None,
    budget_context: dict[str, Any] | None,
    memory_scope: str,
    completed_tasks: dict[str, dict[str, Any]] | None = None,
    start_wave_idx: int = 0,
    accumulated_cost_usd: float = 0.0,
    initial_trace: list[dict[str, Any]] | None = None,
    check_agent_control: Callable[[str], tuple[bool, str]] | None = None,
) -> ExecutionOutcome:
    """Execute validated DAG waves with inter-room highway packets, Bounded-Autonomy pause, and CEO synthesis."""
    by_id = {s["id"]: s for s in sockets}
    done_map: dict[str, dict[str, Any]] = dict(completed_tasks or {})
    all_trace: list[dict[str, Any]] = list(initial_trace or [])
    total_cost = float(accumulated_cost_usd or 0.0)
    total_in = 0
    total_out = 0
    budget_notes: list[str] = []
    standing_orders = _extract_standing_orders(memories)
    lessons = _extract_approved_lessons(memories)

    def _combined_control(sid: str) -> tuple[bool, str]:
        if check_control:
            p_orch, n_orch = check_control()
            if p_orch or n_orch:
                return p_orch, n_orch
        if check_agent_control:
            return check_agent_control(sid)
        return False, ""

    try:
        for w_idx in range(start_wave_idx, len(waves)):
            wave = [t for t in waves[w_idx] if t["id"] not in done_map]
            if not wave:
                continue

            if on_status:
                on_status("orchestrator", "running", min(75, 25 + w_idx * 25), f"CEO dispatching Wave {w_idx + 1}/{len(waves)} ({len(wave)} room(s))...")

            # Emit inter-room handoff packets for dependent wave tasks
            for t in wave:
                sid = t["socketId"]
                if t.get("dependsOn") and on_packet:
                    for dep_id in t["dependsOn"]:
                        dep_rec = done_map.get(dep_id)
                        if dep_rec:
                            on_packet(dep_rec["socketId"], sid, "green", "handoff", f"Handoff -> {sid}", t["subtask"][:90])
                elif on_packet:
                    on_packet("ceo", sid, "green", "delegate", f"Wave {w_idx + 1} task", t["subtask"][:90])

            def _exec_task(task_spec: dict[str, Any]) -> tuple[dict[str, Any], ExecutionOutcome]:
                sid = task_spec["socketId"]
                sock = by_id.get(sid) or DEFAULT_SOCKETS[1]
                w_model = _resolve_socket_model(sock, task_spec["subtask"], vault)
                dep_blocks = [
                    f"PRIOR HANDOFF FROM {done_map[d]['callsign']}:\n{done_map[d]['output'][:1600]}"
                    for d in (task_spec.get("dependsOn") or [])
                    if d in done_map
                ]
                sub_order = (
                    (("\n\n".join(dep_blocks) + "\n\n") if dep_blocks else "")
                    + f"CEO DELEGATED TASK:\n{task_spec['subtask']}"
                )
                mem_block = build_memory_context_block(memories or [], sub_order, scope=memory_scope)
                sock_mindset = sock.get("mindset") or f"You are {sock['name']}."
                sys_prompt = f"{sock_mindset}{mem_block}"

                # In parallel multi-worker waves (>1), keep non-primary workers read-only unless wave size == 1
                raw_tools = set(sock.get("tools") or [])
                if len(wave) > 1:
                    task_tools = raw_tools - {"workspace_write", "python_exec"}
                    req_app = False
                else:
                    task_tools = raw_tools
                    req_app = require_approval and bool(sock.get("requireApproval", True))

                if on_status:
                    on_status(sid, "thinking", 35, f"{sock.get('callsign') or sock['name']} working: {task_spec['subtask'][:70]}")

                out = execute_order(
                    owner_id=owner_id,
                    model_label=w_model,
                    base_system_prompt=sys_prompt,
                    user_order=sub_order,
                    history=[],
                    vault=vault,
                    allowed_tools=task_tools,
                    max_steps=min(4, int(sock.get("maxSteps") or 4)),
                    require_approval=req_app,
                    auto_jev=False,
                    auto_revise=False,
                    on_status=(lambda k, ph, pct, msg, _sid=sid: on_status(_sid if k in ("worker", "tools") else k, ph, min(90, pct), msg)) if on_status else None,
                    check_control=(lambda _sid=sid: _combined_control(_sid)) if (check_control or check_agent_control) else None,
                    memories=memories,
                    memory_hook=memory_hook,
                    mcp_servers=mcp_servers,
                    usage_hook=usage_hook,
                    budget_context=budget_context,
                    memory_scope=memory_scope,
                    standing_orders=standing_orders,
                    pending_memory_review=(len(wave) > 1),
                    socket_id=sid,
                )
                if on_status and out.pending_approval is None:
                    on_status(sid, "ready" if out.ok else "idle", 100 if out.ok else 0, "Delivered wave slice." if out.ok else out.error[:70])
                return task_spec, out

            wave_outcomes: list[tuple[dict[str, Any], ExecutionOutcome]] = []
            if len(wave) == 1:
                wave_outcomes.append(_exec_task(wave[0]))
            else:
                with ThreadPoolExecutor(max_workers=min(3, len(wave))) as pool:
                    futs = [pool.submit(_exec_task, t) for t in wave]
                    for fut in as_completed(futs):
                        wave_outcomes.append(fut.result())

            for task_spec, out in wave_outcomes:
                total_cost += float(out.cost_usd or 0.0)
                total_in += int(out.input_tokens or 0)
                total_out += int(out.output_tokens or 0)
                for bn in out.budget_notes:
                    if bn not in budget_notes:
                        budget_notes.append(bn)
                all_trace.extend(out.trace)

                if out.pending_approval is not None:
                    sock = by_id.get(task_spec["socketId"]) or DEFAULT_SOCKETS[1]
                    out.pending_approval.socket_id = task_spec["socketId"]
                    out.pending_approval.callsign = str(sock.get("callsign") or sock["name"])
                    out.pending_approval.accumulated_cost_usd = round(total_cost, 6)
                    # Preserve outer Jev/BREACH settings and prior wave trace across mid-wave pause!
                    out.pending_approval.supervisor_state = {
                        "cleanOrder": clean_order,
                        "planSummary": plan_summary,
                        "waves": waves,
                        "waveIndex": w_idx,
                        "activeTaskId": task_spec["id"],
                        "completedTasks": done_map,
                        "memoryScope": memory_scope,
                        "autoJev": bool(auto_jev),
                        "autoRevise": bool(auto_revise),
                        "maxRevisions": int(max_revisions),
                        "priorTrace": list(all_trace),
                    }
                    if on_packet:
                        on_packet(task_spec["socketId"], "ceo", "red", "approval_needed", f"Approval: {out.pending_approval.tool}", "Paused for Founder approval")
                    return ExecutionOutcome(
                        ok=True,
                        content="",
                        model=out.model,
                        trace=all_trace,
                        pending_approval=out.pending_approval,
                        cost_usd=round(total_cost, 6),
                        input_tokens=total_in,
                        output_tokens=total_out,
                        budget_notes=budget_notes,
                    )

                sock = by_id.get(task_spec["socketId"]) or DEFAULT_SOCKETS[1]
                done_map[task_spec["id"]] = {
                    "id": task_spec["id"],
                    "socketId": task_spec["socketId"],
                    "callsign": str(sock.get("callsign") or sock["name"]),
                    "roomId": str(sock.get("roomId") or "engineering"),
                    "subtask": task_spec["subtask"],
                    "model": out.model,
                    "ok": out.ok,
                    "output": out.content if out.ok else f"[Specialist error: {out.error}]",
                }
                if on_packet:
                    on_packet(
                        task_spec["socketId"],
                        "ceo",
                        "green" if out.ok else "red",
                        "report" if out.ok else "alert",
                        f"{done_map[task_spec['id']]['callsign']} finished" if out.ok else f"{done_map[task_spec['id']]['callsign']} error",
                        (out.content or out.error)[:90],
                    )

        # CEO synthesis across completed rooms
        if on_status:
            on_status("orchestrator", "thinking", 82, "CEO synthesizing multi-room findings...")
        ordered_results = [done_map[t["id"]] for wave in waves for t in wave if t["id"] in done_map]
        sections = "\n\n".join(
            f"### {r['callsign']} ({r['roomId'].title()} · {r['model']})\nTask: {r['subtask']}\n\n{r['output']}"
            for r in ordered_results
        )
        ceo_manual = compile_role_operating_manual("ceo", lessons=lessons, max_chars=2600)
        mem_block = build_memory_context_block(memories or [], clean_order, scope=memory_scope)
        synth_model = select_auto_route_model(clean_order, vault)
        synth_res = call_worker(
            synth_model,
            f"You are CEO Botfather delivering a concise, decisive final answer synthesized from your specialist rooms.{mem_block}\n\n{ceo_manual}",
            f"FOUNDER ORDER:\n{clean_order}\n\nSPECIALIST OUTPUTS:\n{sections}\n\nDeliver the unified executive answer.",
            vault,
        )
        if synth_res.ok:
            total_cost += float(synth_res.cost_usd or 0.0)
            total_in += int(synth_res.input_tokens or 0)
            total_out += int(synth_res.output_tokens or 0)
            if usage_hook:
                usage_hook(
                    {
                        "model": synth_res.model,
                        "inputTokens": synth_res.input_tokens,
                        "outputTokens": synth_res.output_tokens,
                        "cacheReadTokens": synth_res.cache_read_tokens,
                        "costUsd": synth_res.cost_usd,
                        "kind": "ceo_synthesis",
                    }
                )
        final_content = synth_res.content if synth_res.ok and synth_res.content.strip() else sections

        delegation_summary = {
            "mode": "multi",
            "planSummary": plan_summary,
            "waveCount": len(waves),
            "rooms": [
                {
                    "id": r["socketId"],
                    "callsign": r["callsign"],
                    "roomId": r["roomId"],
                    "model": r["model"],
                    "ok": r["ok"],
                    "subtask": r["subtask"][:140],
                }
                for r in ordered_results
            ],
        }

        outcome = ExecutionOutcome(
            ok=True,
            content=final_content,
            model=synth_res.model if synth_res.ok else synth_model,
            trace=all_trace,
            cost_usd=round(total_cost, 6),
            input_tokens=total_in,
            output_tokens=total_out,
            budget_notes=budget_notes,
            delegation=delegation_summary,
        )

        outcome = _apply_jev_audit_and_revisions(
            outcome=outcome,
            user_order=clean_order,
            base_system_prompt=f"You are CEO Botfather revising a synthesized company deliverable.{mem_block}",
            model_label=outcome.model,
            vault=vault,
            auto_jev=auto_jev,
            auto_revise=auto_revise,
            max_revisions=max_revisions,
            on_status=on_status,
            standing_orders=standing_orders,
            usage_hook=usage_hook,
            budget_context=budget_context,
        )

        if on_packet:
            last_v = outcome.jev_audits[-1]["verdict"] if outcome.jev_audits else "PASS"
            if last_v == "BREACH":
                on_packet("jev", "ceo", "red", "jev_breach", "VERDICT: BREACH LOCKDOWN", "Compliance violation blocked")
            elif last_v == "PASS":
                on_packet("jev", "ceo", "green", "jev_pass", "VERDICT: PASS", "Verified by Jev-01")
                on_packet("ceo", "founder", "green", "report", "Multi-room deliverable ready", plan_summary[:90])

        return outcome
    finally:
        if on_status:
            on_status("orchestrator", "ready", 100, "Standing by for Founder directives.")


def execute_supervised_order(
    *,
    owner_id: str,
    user_order: str,
    history: list[dict[str, Any]],
    sockets: list[dict[str, Any]],
    vault: dict[str, Any],
    memories: list[dict[str, Any]] | None = None,
    memory_hook: Any = None,
    mcp_servers: list[dict[str, Any]] | None = None,
    existing_skills: list[dict[str, Any]] | None = None,
    require_approval: bool = True,
    require_prelaunch_approval: bool = False,
    auto_jev: bool = True,
    auto_revise: bool = True,
    max_revisions: int = 2,
    on_status: StatusHook | None = None,
    on_packet: PacketHook | None = None,
    check_control: ControlHook | None = None,
    check_agent_control: Callable[[str], tuple[bool, str]] | None = None,
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
    budget_context: dict[str, Any] | None = None,
    memory_scope: str = "global",
    force_delegate: bool = False,
) -> ExecutionOutcome:
    """CEO + HR-01 entry point for Command orders (0-LLM fast path OR validated multi-room waves)."""
    if on_packet:
        on_packet("founder", "ceo", "green", "order", "Founder directive received", user_order[:90])

    route = route_founder_order(
        user_order,
        sockets,
        vault,
        memories=memories,
        existing_skills=existing_skills,
        budget_summary=budget_context,
        force_delegate=force_delegate,
        usage_hook=usage_hook,
    )
    clean_order = route["cleanOrder"]
    by_id = {s["id"]: s for s in (sockets or DEFAULT_SOCKETS)}
    standing_orders = _extract_standing_orders(memories)

    # Single-specialist 0-LLM fast path
    if route["mode"] == "single":
        sid = route["socketId"]
        sock = by_id.get(sid) or DEFAULT_SOCKETS[1]
        w_model = _resolve_socket_model(sock, clean_order, vault)
        if on_packet:
            on_packet("ceo", sid, "green", "delegate", f"Fast-routed -> {sock.get('callsign') or sock['name']}", clean_order[:90])
        mem_block = build_memory_context_block(memories or [], clean_order, scope=memory_scope)
        sock_mindset = sock.get("mindset") or f"You are {sock['name']}."
        sys_prompt = f"{sock_mindset}{mem_block}"

        def _single_control() -> tuple[bool, str]:
            if check_control:
                p_orch, n_orch = check_control()
                if p_orch or n_orch:
                    return p_orch, n_orch
            if check_agent_control:
                return check_agent_control(sid)
            return False, ""

        paused_for_approval = False
        try:
            outcome = execute_order(
                owner_id=owner_id,
                model_label=w_model,
                base_system_prompt=sys_prompt,
                user_order=clean_order,
                history=history,
                vault=vault,
                allowed_tools=set(sock.get("tools") or []),
                max_steps=int(sock.get("maxSteps") or 5),
                require_approval=require_approval and bool(sock.get("requireApproval", True)),
                auto_jev=auto_jev,
                auto_revise=auto_revise,
                max_revisions=max_revisions,
                on_status=(lambda k, ph, pct, msg: on_status(sid if k in ("worker", "tools") else k, ph, pct, msg)) if on_status else None,
                check_control=_single_control if (check_control or check_agent_control) else None,
                memories=memories,
                memory_hook=memory_hook,
                mcp_servers=mcp_servers,
                usage_hook=usage_hook,
                budget_context=budget_context,
                memory_scope=memory_scope,
                standing_orders=standing_orders,
                socket_id=sid,
            )
            outcome.delegation = {
                "mode": "single",
                "planSummary": route["planSummary"],
                "waveCount": 1,
                "rooms": [
                    {
                        "id": sid,
                        "callsign": str(sock.get("callsign") or sock["name"]),
                        "roomId": str(sock.get("roomId") or "engineering"),
                        "model": outcome.model,
                        "ok": outcome.ok,
                        "subtask": clean_order[:140],
                    }
                ],
            }
            if outcome.pending_approval is not None:
                paused_for_approval = True
                outcome.pending_approval.socket_id = sid
                outcome.pending_approval.callsign = str(sock.get("callsign") or sock["name"])
            elif on_packet and outcome.ok:
                on_packet(sid, "founder", "green", "report", f"{sock.get('callsign') or sock['name']} delivered", clean_order[:90])
            return outcome
        finally:
            if on_status:
                if not paused_for_approval:
                    on_status(sid, "completed", 100, "Delivered fast-routed task.")
                on_status("orchestrator", "ready", 100, "Standing by for Founder directives.")

    # Multi-room CEO + HR-01 orchestrated run
    if on_packet:
        on_packet("ceo", "hr", "green", "delegate", "HR-01 cost & skill check", clean_order[:80])
        on_packet("hr", "ceo", "green", "report", f"Est. {route['costEstimate']['bandLabel']}", route["costEstimate"]["windowNote"])

    if require_prelaunch_approval and route.get("prelaunchBrief"):
        brief = route["prelaunchBrief"]
        return ExecutionOutcome(
            ok=True,
            content="",
            model=brief.get("model") or "DeepSeek Flash (V4.1)",
            cost_usd=float(route.get("triageCostUsd") or 0.0),
            pending_approval=PendingApproval(
                tool="ceo_dispatch_plan",
                args={
                    "rooms": brief["rooms"],
                    "costBand": brief["costBand"],
                    "bullets": brief["bullets"],
                },
                step=0,
                working_messages=[],
                trace=[],
                system_prompt="",
                model_label=brief.get("model") or "DeepSeek Flash (V4.1)",
                user_order=clean_order,
                allowed_tools=[],
                max_steps=6,
                auto_jev=auto_jev,
                auto_revise=auto_revise,
                max_revisions=max_revisions,
                socket_id="ceo",
                callsign="CEO · Botfather & HR-01",
                accumulated_cost_usd=float(route.get("triageCostUsd") or 0.0),
                prelaunch_brief=brief,
                memory_scope=memory_scope,
                supervisor_state={
                    "cleanOrder": clean_order,
                    "planSummary": route["planSummary"],
                    "waves": route["waves"],
                    "waveIndex": 0,
                    "activeTaskId": "",
                    "completedTasks": {},
                    "memoryScope": memory_scope,
                    "autoJev": bool(auto_jev),
                    "autoRevise": bool(auto_revise),
                    "maxRevisions": int(max_revisions),
                    "priorTrace": [],
                },
            ),
        )

    return _run_supervisor_waves(
        owner_id=owner_id,
        clean_order=clean_order,
        plan_summary=route["planSummary"],
        waves=route["waves"],
        sockets=sockets,
        vault=vault,
        memories=memories,
        memory_hook=memory_hook,
        mcp_servers=mcp_servers,
        require_approval=require_approval,
        auto_jev=auto_jev,
        auto_revise=auto_revise,
        max_revisions=max_revisions,
        on_status=on_status,
        on_packet=on_packet,
        check_control=check_control,
        check_agent_control=check_agent_control,
        usage_hook=usage_hook,
        budget_context=budget_context,
        memory_scope=memory_scope,
        accumulated_cost_usd=float(route.get("triageCostUsd") or 0.0),
    )


def resume_supervised_order(
    *,
    owner_id: str,
    pending: PendingApproval,
    approved: bool,
    sockets: list[dict[str, Any]],
    vault: dict[str, Any],
    memories: list[dict[str, Any]] | None = None,
    memory_hook: Any = None,
    mcp_servers: list[dict[str, Any]] | None = None,
    require_approval: bool = True,
    on_status: StatusHook | None = None,
    on_packet: PacketHook | None = None,
    check_control: ControlHook | None = None,
    check_agent_control: Callable[[str], tuple[bool, str]] | None = None,
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
    budget_context: dict[str, Any] | None = None,
) -> ExecutionOutcome:
    """Resume a paused CEO pre-launch brief OR a mid-wave specialist tool approval without repeating Wave 1."""
    sup = pending.supervisor_state or {}
    clean_order = str(sup.get("cleanOrder") or pending.user_order)
    plan_summary = str(sup.get("planSummary") or "CEO multi-room execution")
    waves = sup.get("waves") if isinstance(sup.get("waves"), list) else []
    memory_scope = str(sup.get("memoryScope") or pending.memory_scope or "global")
    outer_auto_jev = bool(sup.get("autoJev", pending.auto_jev))
    outer_auto_revise = bool(sup.get("autoRevise", pending.auto_revise))
    outer_max_revisions = int(sup.get("maxRevisions", pending.max_revisions))
    prior_trace = list(sup.get("priorTrace") or [])

    # Case 1: Pre-launch 1-4 bullet CEO + HR-01 plan approval
    if pending.tool == "ceo_dispatch_plan":
        if not approved:
            return ExecutionOutcome(
                ok=True,
                content="Dispatch held per your command. Tell me which point (1-4) you want CEO Botfather & HR-01 to adjust.",
                model=pending.model_label,
                cost_usd=float(pending.accumulated_cost_usd or 0.0),
                stopped_reason="paused",
            )
        return _run_supervisor_waves(
            owner_id=owner_id,
            clean_order=clean_order,
            plan_summary=plan_summary,
            waves=waves,
            sockets=sockets,
            vault=vault,
            memories=memories,
            memory_hook=memory_hook,
            mcp_servers=mcp_servers,
            require_approval=require_approval,
            auto_jev=outer_auto_jev,
            auto_revise=outer_auto_revise,
            max_revisions=outer_max_revisions,
            on_status=on_status,
            on_packet=on_packet,
            check_control=check_control,
            check_agent_control=check_agent_control,
            usage_hook=usage_hook,
            budget_context=budget_context,
            memory_scope=memory_scope,
            accumulated_cost_usd=float(pending.accumulated_cost_usd or 0.0),
            initial_trace=prior_trace,
        )

    # Case 2: Mid-wave specialist tool approval -> finish active specialist, preserve Wave 1 results, run remaining waves
    by_id = {s["id"]: s for s in sockets}
    active_sock = by_id.get(pending.socket_id) or DEFAULT_SOCKETS[1]
    standing_orders = _extract_standing_orders(memories)

    def _resume_sub_control() -> tuple[bool, str]:
        if check_control:
            p_orch, n_orch = check_control()
            if p_orch or n_orch:
                return p_orch, n_orch
        if check_agent_control:
            return check_agent_control(pending.socket_id)
        return False, ""

    resumed_sub = resume_pending_approval(
        owner_id=owner_id,
        pending=pending,
        approved=approved,
        vault=vault,
        base_system_prompt=pending.system_prompt,
        require_approval=require_approval,
        on_status=(lambda k, ph, pct, msg: on_status(pending.socket_id if k in ("worker", "tools") else k, ph, pct, msg)) if on_status else None,
        check_control=_resume_sub_control if (check_control or check_agent_control) else None,
        memories=memories,
        memory_hook=memory_hook,
        mcp_servers=mcp_servers,
        usage_hook=usage_hook,
        budget_context=budget_context,
        standing_orders=standing_orders,
    )

    if resumed_sub.pending_approval is not None:
        resumed_sub.pending_approval.supervisor_state = sup
        resumed_sub.pending_approval.socket_id = pending.socket_id
        resumed_sub.pending_approval.callsign = pending.callsign or str(active_sock.get("callsign") or active_sock["name"])
        return resumed_sub

    # Honor pause / budget_cap / timeout cleanly instead of continuing into remaining waves
    if resumed_sub.stopped_reason in ("paused", "budget_cap", "timeout"):
        if on_status:
            on_status(pending.socket_id, "ready", 100, f"Stopped ({resumed_sub.stopped_reason}).")
            on_status("orchestrator", "ready", 100, "Standing by for Founder directives.")
        return resumed_sub

    completed_tasks = dict(sup.get("completedTasks") or {})
    active_tid = str(sup.get("activeTaskId") or "")
    if active_tid:
        completed_tasks[active_tid] = {
            "id": active_tid,
            "socketId": pending.socket_id,
            "callsign": pending.callsign or str(active_sock.get("callsign") or active_sock["name"]),
            "roomId": str(active_sock.get("roomId") or "engineering"),
            "subtask": pending.user_order[:160],
            "model": resumed_sub.model,
            "ok": resumed_sub.ok,
            "output": resumed_sub.content if resumed_sub.ok else f"[Specialist error: {resumed_sub.error}]",
        }
    if on_status:
        on_status(pending.socket_id, "ready", 100, "Delivered resumed wave slice.")

    merged_trace = prior_trace + list(resumed_sub.trace or [])
    return _run_supervisor_waves(
        owner_id=owner_id,
        clean_order=clean_order,
        plan_summary=plan_summary,
        waves=waves,
        sockets=sockets,
        vault=vault,
        memories=memories,
        memory_hook=memory_hook,
        mcp_servers=mcp_servers,
        require_approval=require_approval,
        auto_jev=outer_auto_jev,
        auto_revise=outer_auto_revise,
        max_revisions=outer_max_revisions,
        on_status=on_status,
        on_packet=on_packet,
        check_control=check_control,
        check_agent_control=check_agent_control,
        usage_hook=usage_hook,
        budget_context=budget_context,
        memory_scope=memory_scope,
        completed_tasks=completed_tasks,
        start_wave_idx=int(sup.get("waveIndex") or 0),
        accumulated_cost_usd=float(resumed_sub.cost_usd or pending.accumulated_cost_usd or 0.0),
        initial_trace=merged_trace,
    )
