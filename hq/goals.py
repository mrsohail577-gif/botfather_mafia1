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
) -> dict[str, Any]:
    """Run all remaining pending/failed steps of a Goal with self-healing retries & per-step Firestore checkpoints."""
    by_id = {s["id"]: s for s in sockets}
    steps: list[dict[str, Any]] = [dict(st) for st in (goal.get("steps") or [])]
    objective = str(goal.get("objective") or "")
    goal["status"] = "running"
    goal["updatedAt"] = utc_now_iso()
    if on_checkpoint:
        on_checkpoint(goal)

    completed_context: list[str] = [
        f"Step {st['index']} ({st['title']}):\n{st.get('output', '')[:1800]}"
        for st in steps
        if st.get("status") == "done" and st.get("output")
    ]

    for st in steps:
        if st.get("status") == "done":
            continue

        st["status"] = "running"
        st["updatedAt"] = utc_now_iso()
        goal["steps"] = steps
        if on_checkpoint:
            on_checkpoint(goal)

        sock = by_id.get(str(st.get("socketId") or "coder")) or (sockets[0] if sockets else {})
        raw_model = str(sock.get("model") or "Auto-Route")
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
        model_label = select_auto_route_model(step_prompt, vault) if raw_model == "Auto-Route" else raw_model
        mem_block = build_memory_context_block(memories, step_prompt)
        system_prompt = f"{sock.get('mindset') or 'You are an autonomous specialist.'}{mem_block}"

        # Safe non-blocking toolset for autonomous step execution + memory + MCP
        allowed_tools = (set(sock.get("tools") or []) - {"workspace_write", "python_exec"}) | {
            "memory_search",
            "memory_save",
        }

        last_err = ""
        step_ok = False
        step_out = ""
        # Self-healing retry (max 2 attempts per step)
        for attempt in range(1, 3):
            st["attempts"] = int(st.get("attempts") or 0) + 1
            retry_prompt = (
                step_prompt
                if attempt == 1
                else f"{step_prompt}\n\nPREVIOUS ATTEMPT FAILED WITH: {last_err}\nAdjust your approach and recover cleanly."
            )
            outcome = execute_order(
                owner_id=owner_id,
                model_label=model_label,
                base_system_prompt=system_prompt,
                user_order=retry_prompt,
                history=[],
                vault=vault,
                allowed_tools=allowed_tools,
                max_steps=4,
                require_approval=False,
                auto_jev=False,
                auto_revise=False,
                memories=memories,
                memory_hook=memory_hook,
                mcp_servers=mcp_servers,
            )
            if outcome.ok and outcome.content.strip():
                step_ok = True
                step_out = outcome.content.strip()
                break
            last_err = outcome.error or "Empty step output."

        if step_ok:
            st["status"] = "done"
            st["output"] = step_out
            st["error"] = ""
            st["model"] = model_label
            st["updatedAt"] = utc_now_iso()
            completed_context.append(f"Step {st['index']} ({st['title']}):\n{step_out[:1800]}")
        else:
            st["status"] = "failed"
            st["error"] = last_err
            st["model"] = model_label
            st["updatedAt"] = utc_now_iso()
            goal["steps"] = steps
            goal["status"] = "paused_error"
            goal["updatedAt"] = utc_now_iso()
            if on_checkpoint:
                on_checkpoint(goal)
            return goal

        goal["steps"] = steps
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
    final_output = synth.content.strip() if synth.ok and synth.content.strip() else "\n\n".join(completed_context)

    jev_audits: list[dict[str, Any]] = []
    if auto_jev:
        verdict = run_jev_audit(objective, final_output, vault, attempt=1)
        if verdict.ok:
            jev_audits.append(
                {
                    "attempt": 1,
                    "verdict": verdict.verdict,
                    "score": verdict.score,
                    "grade": verdict.grade,
                    "rubric": verdict.rubric,
                    "report": verdict.report,
                    "ok": True,
                }
            )

    goal["steps"] = steps
    goal["finalOutput"] = final_output
    goal["jevAudits"] = jev_audits
    goal["status"] = "completed"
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
