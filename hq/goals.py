"""Goal-Driven Plan-Execute-Checkpoint Engine & Self-Learning Skill Draft Workshop."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import Any

from hq.agent import execute_order
from hq.config import utc_now_iso
from hq.jev import run_jev_audit
from hq.llm import call_worker, select_auto_route_model
from hq.memory import build_memory_context_block


def plan_goal_steps(
    *,
    objective: str,
    sockets: list[dict[str, Any]],
    memories: list[dict[str, Any]],
    vault: dict[str, Any],
) -> tuple[bool, list[dict[str, Any]], str, str]:
    """Use the Planner Socket to decompose an objective into checkpointed executable steps."""
    by_id = {s["id"]: s for s in sockets}
    planner = by_id.get("planner") or (sockets[0] if sockets else {"model": "Auto-Route", "mindset": ""})
    workers = [s for s in sockets if s.get("enabled", True) and s["id"] not in ("jev", "voice")]
    if not workers:
        workers = sockets[:1]

    raw_model = str(planner.get("model") or "Auto-Route")
    planner_model = select_auto_route_model(objective, vault) if raw_model == "Auto-Route" else raw_model
    roster = "\n".join(f"- `{w['id']}` ({w['name']}): {w['role']}" for w in workers)
    mem_block = build_memory_context_block(memories, objective)

    plan_prompt = (
        f"OBJECTIVE:\n{objective}\n\n"
        f"AVAILABLE SPECIALIST SOCKETS:\n{roster}\n\n"
        "Decompose this objective into 2 to 5 concrete, sequential executable steps.\n"
        "Return STRICTLY a JSON object with no extra text:\n"
        '{"steps": [{"title": "Short step title", "socketId": "<id>", "instruction": "Clear actionable instruction"}]}'
    )
    res = call_worker(
        planner_model,
        f"{planner.get('mindset') or 'You are an expert AI mission planner.'}{mem_block}",
        plan_prompt,
        vault,
    )
    if not res.ok:
        return False, [], planner_model, res.error

    valid_ids = {w["id"] for w in workers}
    default_sid = "coder" if "coder" in valid_ids else workers[0]["id"]
    steps: list[dict[str, Any]] = []
    match = re.search(r"\{[\s\S]*\}", res.content or "")
    if match:
        try:
            parsed = json.loads(match.group(0))
            for idx, item in enumerate((parsed.get("steps") or [])[:6], 1):
                if not isinstance(item, dict):
                    continue
                sid = str(item.get("socketId") or default_sid).strip()
                if sid not in valid_ids:
                    sid = default_sid
                title = str(item.get("title") or f"Step {idx}").strip()[:120]
                instr = str(item.get("instruction") or title).strip()[:2000]
                steps.append(
                    {
                        "index": idx,
                        "title": title,
                        "socketId": sid,
                        "instruction": instr,
                        "status": "pending",
                        "output": "",
                        "error": "",
                        "attempts": 0,
                        "updatedAt": utc_now_iso(),
                    }
                )
        except json.JSONDecodeError:
            steps = []

    if not steps:
        steps = [
            {
                "index": 1,
                "title": "Research & Gather Context",
                "socketId": "researcher" if "researcher" in valid_ids else default_sid,
                "instruction": f"Gather verified facts and key constraints for: {objective}",
                "status": "pending",
                "output": "",
                "error": "",
                "attempts": 0,
                "updatedAt": utc_now_iso(),
            },
            {
                "index": 2,
                "title": "Execute & Deliver Final Solution",
                "socketId": default_sid,
                "instruction": f"Using prior findings, produce the complete deliverable for: {objective}",
                "status": "pending",
                "output": "",
                "error": "",
                "attempts": 0,
                "updatedAt": utc_now_iso(),
            },
        ]
    return True, steps, planner_model, ""


def replan_failed_step(
    *,
    objective: str,
    failed_step: dict[str, Any],
    error_text: str,
    completed_context: list[str],
    sockets: list[dict[str, Any]],
    vault: dict[str, Any],
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any] | None:
    """Use Planner Socket (Mr. Alpha-1) to dynamically replan a failed step with a cleaner fallback."""
    by_id = {s["id"]: s for s in sockets}
    planner = by_id.get("planner") or (sockets[0] if sockets else {})
    workers = [s for s in sockets if s.get("enabled", True) and s["id"] not in ("jev", "voice", "hr")]
    valid_ids = {w["id"] for w in workers} or {str(failed_step.get("socketId") or "coder")}
    raw_model = str(planner.get("model") or "Auto-Route")
    p_model = select_auto_route_model(objective, vault) if raw_model == "Auto-Route" else raw_model

    roster = "\n".join(f"- `{w['id']}` ({w.get('callsign', w['name'])}): {w.get('role', '')}" for w in workers)
    prompt = (
        f"OBJECTIVE:\n{objective}\n\n"
        f"FAILED STEP #{failed_step.get('index')} ({failed_step.get('title')}):\n"
        f"Original Socket: {failed_step.get('socketId')}\n"
        f"Original Instruction: {failed_step.get('instruction')}\n"
        f"Failure Reason: {error_text[:600]}\n\n"
        + ("PRIOR COMPLETED CONTEXT:\n" + "\n".join(completed_context[-3:]) + "\n\n" if completed_context else "")
        + f"AVAILABLE SOCKETS:\n{roster}\n\n"
        "Rewrite this single failed step so it succeeds cleanly using a better approach or specialist socket.\n"
        'Return STRICTLY JSON: {"title": "...", "socketId": "<id>", "instruction": "...", "replanNote": "1-line why"}'
    )
    res = call_worker(
        p_model,
        str(planner.get("mindset") or "You are Mr. Alpha-1, Principal Planner replanning a failed goal step."),
        prompt,
        vault,
        timeout=30.0,
    )
    if res.ok and usage_hook:
        usage_hook(
            {
                "model": res.model,
                "inputTokens": res.input_tokens,
                "outputTokens": res.output_tokens,
                "cacheReadTokens": res.cache_read_tokens,
                "costUsd": res.cost_usd,
                "kind": "goal_replan",
            }
        )
    if not res.ok:
        return None

    match = re.search(r"\{[\s\S]*\}", res.content or "")
    if not match:
        return None
    try:
        parsed = json.loads(match.group(0))
        if not isinstance(parsed, dict) or not str(parsed.get("instruction") or "").strip():
            return None
        sid = str(parsed.get("socketId") or failed_step.get("socketId") or "coder").strip()
        if sid not in valid_ids:
            sid = str(failed_step.get("socketId") or next(iter(valid_ids)))
        return {
            **failed_step,
            "title": str(parsed.get("title") or failed_step.get("title") or "Replanned Step").strip()[:120],
            "socketId": sid,
            "instruction": str(parsed["instruction"]).strip()[:2000],
            "replanned": True,
            "replanNote": str(parsed.get("replanNote") or "Replanned by Mr. Alpha-1 after step failure.").strip()[:240],
        }
    except json.JSONDecodeError:
        return None


def execute_goal_with_checkpoints(
    *,
    owner_id: str,
    goal: dict[str, Any],
    sockets: list[dict[str, Any]],
    memories: list[dict[str, Any]],
    mcp_servers: list[dict[str, Any]],
    vault: dict[str, Any],
    auto_jev: bool = True,
    on_checkpoint: Callable[[dict[str, Any]], None] | None = None,
    memory_hook: Any = None,
    on_status: Callable[[str, str, int, str, str], None] | None = None,
    on_packet: Callable[[str, str, str, str, str, str], None] | None = None,
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
    budget_context: dict[str, Any] | None = None,
    max_jev_revisions: int = 1,
) -> dict[str, Any]:
    """Run remaining pending/failed Goal steps with Spend Shield, Mr. Alpha-1 dynamic replanning, HQ packets & Jev gate."""
    from hq.budget import evaluate_budget_guard
    from hq.memory import build_episodic_summary

    by_id = {s["id"]: s for s in sockets}
    steps: list[dict[str, Any]] = [dict(st) for st in (goal.get("steps") or [])]
    objective = str(goal.get("objective") or "")
    slug = str(goal.get("projectSlug") or goal.get("id") or "goal")[:40]
    scope = f"project:{slug}"
    standing_orders = [
        str(m.get("content") or "").strip()
        for m in (memories or [])
        if isinstance(m, dict) and m.get("kind") == "standing_order" and m.get("active", True) and str(m.get("reviewStatus") or "approved") != "pending"
    ]

    goal["status"] = "running"
    goal["updatedAt"] = utc_now_iso()
    if on_checkpoint:
        on_checkpoint(goal)

    completed_context: list[str] = [
        f"Step {st['index']} ({st['title']}):\n{st.get('output', '')[:1800]}"
        for st in steps
        if st.get("status") == "done" and st.get("output")
    ]
    run_cost = float(goal.get("estimatedCostUsd") or 0.0)
    tools_used: list[str] = []
    combined_trace: list[dict[str, Any]] = []

    def _run_step_attempt(st_obj: dict[str, Any], prompt_text: str, model_lbl: str, sock_obj: dict[str, Any]) -> Any:
        sid = str(sock_obj.get("id") or "coder")
        mem_block = build_memory_context_block(memories, prompt_text, scope=scope)
        system_prompt = f"{sock_obj.get('mindset') or 'You are an autonomous specialist.'}{mem_block}"
        allowed_tools = (set(sock_obj.get("tools") or []) - {"workspace_write", "python_exec"}) | {
            "memory_search",
            "memory_save",
        }
        return execute_order(
            owner_id=owner_id,
            model_label=model_lbl,
            base_system_prompt=system_prompt,
            user_order=prompt_text,
            history=[],
            vault=vault,
            allowed_tools=allowed_tools,
            max_steps=4,
            require_approval=False,
            auto_jev=False,
            auto_revise=False,
            on_status=(lambda _k, ph, pct, msg: on_status(sid, ph, min(90, pct), msg, model_lbl)) if on_status else None,
            memories=memories,
            memory_hook=memory_hook,
            mcp_servers=mcp_servers,
            usage_hook=usage_hook,
            budget_context=budget_context,
            memory_scope=scope,
            standing_orders=standing_orders,
            pending_memory_review=True,
            socket_id=sid,
        )

    for idx_pos, st in enumerate(steps):
        if st.get("status") == "done":
            continue

        # Pre-step Spend Shield check
        sock = by_id.get(str(st.get("socketId") or "coder")) or (sockets[0] if sockets else {})
        raw_model = str(sock.get("model") or "Auto-Route")
        model_label = select_auto_route_model(str(st.get("instruction") or objective), vault) if raw_model == "Auto-Route" else raw_model
        if isinstance(budget_context, dict):
            ok_b, eff_m, b_note = evaluate_budget_guard(
                requested_model=model_label,
                today_usd=float(budget_context.get("todayUsd") or 0.0) + run_cost,
                month_usd=float(budget_context.get("monthUsd") or 0.0) + run_cost,
                run_usd=run_cost,
                settings=budget_context.get("settings") or budget_context,
                vault=vault,
            )
            if not ok_b:
                st["status"] = "pending"
                st["error"] = b_note
                goal["steps"] = steps
                goal["estimatedCostUsd"] = round(run_cost, 6)
                goal["status"] = "paused_budget"
                goal["updatedAt"] = utc_now_iso()
                if on_packet:
                    on_packet("ceo", str(sock.get("id") or "coder"), "red", "alert", "Spend Shield paused goal", b_note[:90])
                if on_checkpoint:
                    on_checkpoint(goal)
                return goal
            model_label = eff_m

        st["status"] = "running"
        st["updatedAt"] = utc_now_iso()
        goal["steps"] = steps
        if on_checkpoint:
            on_checkpoint(goal)
        if on_packet:
            on_packet("ceo", str(sock.get("id") or "coder"), "green", "delegate", f"Step #{st['index']}: {st['title'][:60]}", st["instruction"][:90])

        step_prompt = (
            f"OVERALL GOAL:\n{objective}\n\n"
            + (
                "COMPLETED PRIOR STEPS:\n" + "\n\n".join(completed_context[-4:]) + "\n\n"
                if completed_context
                else ""
            )
            + f"YOUR CURRENT STEP (#{st['index']} — {st['title']}):\n{st['instruction']}\n\n"
            "Complete this step thoroughly and concisely."
        )

        last_err = ""
        step_ok = False
        step_out = ""
        budget_halted = False
        # Self-healing retry (max 2 attempts per step)
        for attempt in range(1, 3):
            st["attempts"] = int(st.get("attempts") or 0) + 1
            retry_prompt = (
                step_prompt
                if attempt == 1
                else f"{step_prompt}\n\nPREVIOUS ATTEMPT FAILED WITH: {last_err}\nAdjust your approach and recover cleanly."
            )
            outcome = _run_step_attempt(st, retry_prompt, model_label, sock)
            run_cost += float(outcome.cost_usd or 0.0)
            for t in outcome.trace:
                if isinstance(t, dict):
                    combined_trace.append(t)
                    tools_used.append(str(t.get("tool") or ""))
            if outcome.stopped_reason == "budget_cap":
                last_err = outcome.content or "Spend Shield paused step."
                budget_halted = True
                break
            if outcome.ok and outcome.content.strip():
                step_ok = True
                step_out = outcome.content.strip()
                break
            last_err = outcome.error or "Empty step output."

        # Dynamic Mr. Alpha-1 replanning if initial attempts failed (and not budget-capped)
        if not step_ok and not budget_halted and not st.get("replanned"):
            if on_packet:
                on_packet(str(sock.get("id") or "coder"), "planner", "red", "alert", f"Step #{st['index']} failed -> replan", last_err[:90])
            revised_step = replan_failed_step(
                objective=objective,
                failed_step=st,
                error_text=last_err,
                completed_context=completed_context,
                sockets=sockets,
                vault=vault,
                usage_hook=usage_hook,
            )
            if revised_step is not None:
                st = revised_step
                steps[idx_pos] = st
                sock = by_id.get(str(st.get("socketId") or "coder")) or sock
                raw_m2 = str(sock.get("model") or "Auto-Route")
                model_label = select_auto_route_model(st["instruction"], vault) if raw_m2 == "Auto-Route" else raw_m2
                if on_packet:
                    on_packet("planner", str(sock.get("id") or "coder"), "green", "handoff", f"Replanned Step #{st['index']}", st.get("replanNote", "")[:90])
                st["attempts"] = int(st.get("attempts") or 0) + 1
                replan_prompt = (
                    f"OVERALL GOAL:\n{objective}\n\n"
                    + (
                        "COMPLETED PRIOR STEPS:\n" + "\n\n".join(completed_context[-4:]) + "\n\n"
                        if completed_context
                        else ""
                    )
                    + f"REPLANNED STEP (#{st['index']} — {st['title']}):\n{st['instruction']}\n"
                    f"REPLAN NOTE: {st.get('replanNote', '')}\n\nComplete this step cleanly."
                )
                outcome = _run_step_attempt(st, replan_prompt, model_label, sock)
                run_cost += float(outcome.cost_usd or 0.0)
                for t in outcome.trace:
                    if isinstance(t, dict):
                        combined_trace.append(t)
                        tools_used.append(str(t.get("tool") or ""))
                if outcome.stopped_reason == "budget_cap":
                    last_err = outcome.content or "Spend Shield paused step."
                    budget_halted = True
                elif outcome.ok and outcome.content.strip():
                    step_ok = True
                    step_out = outcome.content.strip()
                else:
                    last_err = outcome.error or last_err

        if step_ok:
            st["status"] = "done"
            st["output"] = step_out
            st["error"] = ""
            st["model"] = model_label
            st["updatedAt"] = utc_now_iso()
            completed_context.append(f"Step {st['index']} ({st['title']}):\n{step_out[:1800]}")
            if on_status:
                on_status(str(sock.get("id") or "coder"), "ready", 100, f"Completed Step #{st['index']}.", model_label)
        else:
            st["status"] = "pending" if budget_halted else "failed"
            st["error"] = last_err
            st["model"] = model_label
            st["updatedAt"] = utc_now_iso()
            goal["steps"] = steps
            goal["estimatedCostUsd"] = round(run_cost, 6)
            goal["status"] = "paused_budget" if budget_halted else "paused_error"
            goal["updatedAt"] = utc_now_iso()
            if on_checkpoint:
                on_checkpoint(goal)
            return goal

        goal["steps"] = steps
        goal["estimatedCostUsd"] = round(run_cost, 6)
        goal["updatedAt"] = utc_now_iso()
        if on_checkpoint:
            on_checkpoint(goal)

    # Synthesize final goal deliverable via Planner Socket
    planner = by_id.get("planner") or (sockets[0] if sockets else {})
    p_raw = str(planner.get("model") or "Auto-Route")
    p_model = select_auto_route_model(objective, vault) if p_raw == "Auto-Route" else p_raw
    synth = call_worker(
        p_model,
        str(planner.get("mindset") or "Synthesize completed goal steps into a crisp final deliverable."),
        f"OBJECTIVE:\n{objective}\n\nCOMPLETED STEPS:\n" + "\n\n".join(completed_context) + "\n\nDeliver the final cohesive outcome.",
        vault,
    )
    if synth.ok:
        run_cost += float(synth.cost_usd or 0.0)
        if usage_hook:
            usage_hook(
                {
                    "model": synth.model,
                    "inputTokens": synth.input_tokens,
                    "outputTokens": synth.output_tokens,
                    "cacheReadTokens": synth.cache_read_tokens,
                    "costUsd": synth.cost_usd,
                    "kind": "goal_synthesis",
                }
            )
    final_output = synth.content.strip() if synth.ok and synth.content.strip() else "\n\n".join(completed_context)

    jev_audits: list[dict[str, Any]] = []
    breach_detected = False
    if auto_jev:
        max_att = 1 + max(0, min(int(max_jev_revisions), 2))
        for att in range(1, max_att + 1):
            verdict = run_jev_audit(
                objective,
                final_output,
                vault,
                attempt=att,
                standing_orders=standing_orders,
                tool_trace=combined_trace,
            )
            if not verdict.ok:
                break
            jev_audits.append(
                {
                    "attempt": att,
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
                breach_detected = True
                final_output = (
                    "**JEV-01 COMPLIANCE LOCKDOWN (`VERDICT: BREACH`)**\n\n"
                    + "\n".join(f"- {r}" for r in (verdict.breach_reasons or ["Goal output blocked by compliance gate."]))
                )
                if on_packet:
                    on_packet("jev", "ceo", "red", "alert", "Goal Compliance BREACH", "Jev-01 locked down deliverable.")
                break
            if verdict.verdict != "FAIL" or att >= max_att:
                break
            rev = call_worker(
                p_model,
                str(planner.get("mindset") or "Revise goal deliverable cleanly."),
                f"OBJECTIVE:\n{objective}\n\nPREVIOUS OUTPUT:\n{final_output}\n\nJEV FEEDBACK:\n{verdict.report}\n\nFix every defect.",
                vault,
            )
            if rev.ok and rev.content.strip():
                run_cost += float(rev.cost_usd or 0.0)
                final_output = rev.content.strip()

    # Record a zero-LLM pending episodic summary for Founder review in Brain -> Memory
    if callable(memory_hook):
        try:
            last_verdict = jev_audits[-1]["verdict"] if jev_audits else ""
            ep = build_episodic_summary(
                title=f"Goal: {goal.get('title') or objective[:50]}",
                objective=objective,
                outcome_excerpt=final_output[:200],
                tools_used=tools_used,
                verdict=last_verdict,
                scope=scope,
            )
            memory_hook(ep)
        except Exception:
            pass

    goal["steps"] = steps
    goal["finalOutput"] = final_output
    goal["jevAudits"] = jev_audits
    goal["estimatedCostUsd"] = round(run_cost, 6)
    goal["status"] = "paused_error" if breach_detected else "completed"
    goal["updatedAt"] = utc_now_iso()
    if on_checkpoint:
        on_checkpoint(goal)
    return goal


def distill_skill_draft(
    *,
    topic: str,
    transcript_or_notes: str,
    vault: dict[str, Any],
) -> tuple[bool, dict[str, Any], str]:
    """Self-Learning Workshop: distill corrections, workflows, or audit lessons into a reviewable SKILL.md draft."""
    model_label = select_auto_route_model("analyze workflow and write concise SOP skill", vault)
    prompt = (
        f"TOPIC / TRIGGER:\n{topic}\n\n"
        f"EXPERIENCE / NOTES / FEEDBACK:\n{transcript_or_notes[:6000]}\n\n"
        "Distill a reusable, high-craft personal agent Skill/Playbook that avoids past mistakes and automates this workflow cleanly.\n"
        "Return STRICTLY a JSON object with:\n"
        '{"name": "Short Skill Name", "description": "1-sentence trigger & purpose", "prompt": "Clear numbered procedural rules", "rationale": "Why this lesson was learned"}'
    )
    res = call_worker(
        model_label,
        "You are the Self-Learning Workshop curator for Botfather Mafia. Produce crisp, non-generic procedural skills.",
        prompt,
        vault,
    )
    if not res.ok:
        return False, {}, res.error

    match = re.search(r"\{[\s\S]*\}", res.content or "")
    if match:
        try:
            parsed = json.loads(match.group(0))
            if isinstance(parsed, dict) and parsed.get("name") and parsed.get("prompt"):
                return True, {
                    "name": str(parsed["name"]).strip()[:120],
                    "description": str(parsed.get("description") or "").strip()[:300],
                    "prompt": str(parsed["prompt"]).strip()[:16000],
                    "rationale": str(parsed.get("rationale") or f"Distilled from {topic}").strip()[:500],
                    "defaultModel": "Auto-Route",
                    "status": "pending",
                }, ""
        except json.JSONDecodeError:
            pass

    return True, {
        "name": f"Learned: {topic[:60]}",
        "description": f"Distilled personal workflow lesson for {topic[:120]}.",
        "prompt": res.content.strip()[:16000],
        "rationale": "Auto-distilled from owner feedback.",
        "defaultModel": "Auto-Route",
        "status": "pending",
    }, ""
