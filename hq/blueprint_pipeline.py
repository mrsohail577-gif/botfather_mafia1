"""Hybrid Autonomous Project Factory: Draft Blueprint -> Claude/API Enhance (or App Handoff) -> Cloud Save -> DeepSeek V4.1 Build."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import Any

from hq.agent import execute_order
from hq.config import sanitize_slug, utc_now_iso
from hq.jev import run_jev_audit
from hq.llm import call_worker, is_model_configured, select_auto_route_model
from hq.memory import build_memory_context_block
from hq.tools import get_workspace_root, tool_workspace_write


def _pick_drafter_model(sockets: list[dict[str, Any]], vault: dict[str, Any], prompt: str) -> str:
    """Default to DeepSeek Flash (V4.1) or configured Planner socket."""
    by_id = {s["id"]: s for s in sockets}
    planner = by_id.get("planner")
    if planner and planner.get("model") and planner["model"] != "Auto-Route":
        return str(planner["model"])
    if is_model_configured("DeepSeek Flash (V4.1)", vault):
        return "DeepSeek Flash (V4.1)"
    return select_auto_route_model(prompt, vault)


def _pick_enhancer_model(requested: str, vault: dict[str, Any]) -> str:
    """Select the single-shot Blueprint Enhancer (defaults to Claude Sonnet 5.6 w/ 90% caching if configured)."""
    if requested and requested != "Auto-Enhancer":
        return requested
    for candidate in (
        "Claude Sonnet 5.6",
        "Gemini 4 Neon",
        "OpenAI GPT-6.2 Sol",
        "DeepSeek Flash (V4.1)",
        "OpenRouter: DeepSeek V4.1 Flash",
    ):
        if is_model_configured(candidate, vault):
            return candidate
    return "DeepSeek Flash (V4.1)"


def _pick_coder_model(sockets: list[dict[str, Any]], vault: dict[str, Any], prompt: str) -> str:
    by_id = {s["id"]: s for s in sockets}
    coder = by_id.get("coder")
    if coder and coder.get("model") and coder["model"] != "Auto-Route":
        return str(coder["model"])
    for candidate in (
        "DeepSeek Flash (V4.1)",
        "OpenRouter: DeepSeek V4.1 Flash",
        "Gemini 3.8 Flash",
        "OpenAI GPT-6.2 Sol",
    ):
        if is_model_configured(candidate, vault):
            return candidate
    return select_auto_route_model(prompt, vault)


def build_claude_app_handoff_prompt(project_name: str, idea: str, draft_blueprint: str) -> str:
    """Generate a ready-to-paste prompt for the owner's Claude subscription app (zero API spend)."""
    return (
        f"You are my Principal Software Architect. Review and enhance this draft blueprint for **{project_name}**.\n\n"
        f"## Original Idea\n{idea}\n\n"
        f"## Draft Blueprint (from Botfather Mafia)\n{draft_blueprint}\n\n"
        "## Your Task\n"
        "1. Spot architecture, security, UX, or edge-case gaps.\n"
        "2. Rewrite it into a clean, implementation-ready **Enhanced Blueprint** with exact file paths, data models, API contracts, and verification tests.\n"
        "3. End with an ordered 3-to-5 step milestone checklist so my DeepSeek V4.1 coding agent can build it autonomously."
    )


def parse_steps_from_blueprint(blueprint_text: str, project_slug: str, objective: str) -> list[dict[str, Any]]:
    """Extract structured JSON steps if present, otherwise parse numbered milestones cleanly."""
    match = re.search(r"```json\s*(\{[\s\S]*?\})\s*```", blueprint_text or "")
    if not match:
        match = re.search(r"(\{\s*\"steps\"\s*:\s*\[[\s\S]*?\]\s*\})", blueprint_text or "")
    if match:
        try:
            parsed = json.loads(match.group(1))
            steps: list[dict[str, Any]] = []
            for idx, item in enumerate((parsed.get("steps") or [])[:6], 1):
                if not isinstance(item, dict):
                    continue
                title = str(item.get("title") or f"Build Milestone {idx}").strip()[:120]
                instr = str(item.get("instruction") or title).strip()[:2400]
                steps.append(
                    {
                        "index": idx,
                        "title": title,
                        "socketId": str(item.get("socketId") or "coder").strip(),
                        "instruction": instr,
                        "status": "pending",
                        "output": "",
                        "error": "",
                        "attempts": 0,
                        "updatedAt": utc_now_iso(),
                    }
                )
            if steps:
                return steps
        except json.JSONDecodeError:
            pass

    # Deterministic fallback: 3 clean engineering milestones scoped to projects/<slug>/
    return [
        {
            "index": 1,
            "title": "Scaffold Project Architecture & Core Modules",
            "socketId": "coder",
            "instruction": (
                f"Following projects/{project_slug}/BLUEPRINT_ENHANCED.md, create the clean directory layout, "
                f"configuration, and core modules inside projects/{project_slug}/ for: {objective}"
            ),
            "status": "pending",
            "output": "",
            "error": "",
            "attempts": 0,
            "updatedAt": utc_now_iso(),
        },
        {
            "index": 2,
            "title": "Implement Primary Features & Entry Points",
            "socketId": "coder",
            "instruction": (
                f"Implement the full business logic, endpoints/CLI, and clean error handling inside "
                f"projects/{project_slug}/ strictly matching the enhanced blueprint."
            ),
            "status": "pending",
            "output": "",
            "error": "",
            "attempts": 0,
            "updatedAt": utc_now_iso(),
        },
        {
            "index": 3,
            "title": "Write & Run Verification Tests",
            "socketId": "coder",
            "instruction": (
                f"Create unit/smoke tests in projects/{project_slug}/tests/, execute them using python_exec, "
                "fix any failures, and produce a crisp summary of all created files."
            ),
            "status": "pending",
            "output": "",
            "error": "",
            "attempts": 0,
            "updatedAt": utc_now_iso(),
        },
    ]


def draft_and_enhance_blueprint(
    *,
    owner_id: str,
    project_name: str,
    idea: str,
    mode: str,  # "auto_api" | "claude_app_handoff" | "import_blueprint"
    imported_blueprint: str = "",
    enhancer_model_choice: str = "Auto-Enhancer",
    sockets: list[dict[str, Any]],
    memories: list[dict[str, Any]],
    vault: dict[str, Any],
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
) -> tuple[bool, dict[str, Any], str]:
    """Run Stage 1 (Draft) & Stage 2 (1-Call Enhance or Handoff Prep) and save BLUEPRINT.md to workspace."""
    slug = sanitize_slug(project_name or idea[:48])[:40] or "project"
    root = get_workspace_root(owner_id)
    mem_block = build_memory_context_block(memories, idea)
    total_cost = 0.0

    # Mode: Owner pasted an Enhanced Blueprint straight from their Claude subscription app!
    if mode == "import_blueprint":
        cleaned_bp = (imported_blueprint or "").strip()
        if not cleaned_bp:
            return False, {}, "Paste your enhanced Blueprint from Claude before launching."
        tool_workspace_write(root, f"projects/{slug}/BLUEPRINT_ENHANCED.md", cleaned_bp)
        steps = parse_steps_from_blueprint(cleaned_bp, slug, idea or project_name)
        return (
            True,
            {
                "title": project_name.strip() or f"Build: {slug}",
                "projectSlug": slug,
                "objective": idea.strip() or f"Implement imported blueprint for {project_name}",
                "mode": "import_blueprint",
                "draftBlueprint": "",
                "enhancedBlueprint": cleaned_bp,
                "claudeHandoffPrompt": "",
                "blueprintPath": f"projects/{slug}/BLUEPRINT_ENHANCED.md",
                "plannerModel": "Claude App (Owner Handoff)",
                "enhancerModel": "Claude App ($0 API)",
                "estimatedCostUsd": 0.0,
                "status": "planned",
                "steps": steps,
            },
            "",
        )

    # Stage 1: Botfather drafts initial BLUEPRINT.md using DeepSeek Flash (V4.1) (~$0.005-$0.01)
    drafter_model = _pick_drafter_model(sockets, vault, idea)
    draft_prompt = (
        f"PROJECT: {project_name or slug}\n"
        f"IDEA / REQUIREMENTS:\n{idea}\n\n"
        "Write a crisp, production-grade technical BLUEPRINT.md covering:\n"
        "1. Architecture & File Structure (all files under `projects/" + slug + "/`)\n"
        "2. Core Data Models & Interfaces\n"
        "3. Security, Error Handling & Verification Plan\n"
        "4. Ordered 3-step Build Checklist\n"
        "Be concrete and concise (zero fluff)."
    )
    draft_res = call_worker(
        drafter_model,
        f"You are the Principal Project Architect of Botfather Mafia.{mem_block}",
        draft_prompt,
        vault,
    )
    if usage_hook and draft_res.ok:
        usage_hook(
            {
                "model": draft_res.model,
                "inputTokens": draft_res.input_tokens,
                "outputTokens": draft_res.output_tokens,
                "cacheReadTokens": draft_res.cache_read_tokens,
                "costUsd": draft_res.cost_usd,
                "kind": "blueprint_draft",
            }
        )
    if not draft_res.ok:
        return False, {}, draft_res.error
    total_cost += draft_res.cost_usd
    draft_bp = draft_res.content.strip()
    tool_workspace_write(root, f"projects/{slug}/BLUEPRINT.md", draft_bp)

    handoff_prompt = build_claude_app_handoff_prompt(project_name or slug, idea, draft_bp)

    # Mode: Claude App Handoff (pause here so owner can paste into their Claude phone/desktop app at $0 API)
    if mode == "claude_app_handoff":
        steps = parse_steps_from_blueprint(draft_bp, slug, idea)
        return (
            True,
            {
                "title": project_name.strip() or f"Blueprint: {slug}",
                "projectSlug": slug,
                "objective": idea.strip(),
                "mode": "claude_app_handoff",
                "draftBlueprint": draft_bp,
                "enhancedBlueprint": "",
                "claudeHandoffPrompt": handoff_prompt,
                "blueprintPath": f"projects/{slug}/BLUEPRINT.md",
                "plannerModel": draft_res.model,
                "enhancerModel": "Awaiting Claude App Handoff",
                "estimatedCostUsd": round(total_cost, 6),
                "status": "awaiting_blueprint",
                "steps": steps,
            },
            "",
        )

    # Stage 2 (Auto API): ONE single bounded call to Claude Sonnet 5.6 (w/ 90% prompt caching) or chosen Enhancer
    enhancer_model = _pick_enhancer_model(enhancer_model_choice, vault)
    enhance_prompt = (
        f"PROJECT: {project_name or slug}\n"
        f"ORIGINAL IDEA:\n{idea}\n\n"
        f"DRAFT BLUEPRINT:\n{draft_bp}\n\n"
        "Perform a single high-craft architectural review and enhancement pass:\n"
        "1. Fix security, scalability, UX, and edge-case gaps.\n"
        "2. Output the final implementation-ready **Enhanced Blueprint** in clean Markdown.\n"
        "3. At the very end, include a ```json block with 3 to 5 ordered build steps:\n"
        '```json\n{"steps": [{"title": "...", "socketId": "coder", "instruction": "..."}]}\n```'
    )
    enh_res = call_worker(
        enhancer_model,
        f"You are an elite Staff Architect performing a single-shot blueprint critique & enhancement pass.{mem_block}",
        enhance_prompt,
        vault,
    )
    if usage_hook and enh_res.ok:
        usage_hook(
            {
                "model": enh_res.model,
                "inputTokens": enh_res.input_tokens,
                "outputTokens": enh_res.output_tokens,
                "cacheReadTokens": enh_res.cache_read_tokens,
                "costUsd": enh_res.cost_usd,
                "kind": "blueprint_enhance",
            }
        )
    if not enh_res.ok:
        # Graceful fallback to draft blueprint if enhancer fails/is unconfigured
        enhanced_bp = draft_bp
        enh_used = f"{draft_res.model} (Enhancer fallback: {enh_res.error[:80]})"
    else:
        total_cost += enh_res.cost_usd
        enhanced_bp = enh_res.content.strip()
        enh_used = enh_res.model

    tool_workspace_write(root, f"projects/{slug}/BLUEPRINT_ENHANCED.md", enhanced_bp)
    steps = parse_steps_from_blueprint(enhanced_bp, slug, idea)

    return (
        True,
        {
            "title": project_name.strip() or f"Build: {slug}",
            "projectSlug": slug,
            "objective": idea.strip(),
            "mode": "auto_api",
            "draftBlueprint": draft_bp,
            "enhancedBlueprint": enhanced_bp,
            "claudeHandoffPrompt": handoff_prompt,
            "blueprintPath": f"projects/{slug}/BLUEPRINT_ENHANCED.md",
            "plannerModel": draft_res.model,
            "enhancerModel": enh_used,
            "estimatedCostUsd": round(total_cost, 6),
            "status": "planned",
            "steps": steps,
        },
        "",
    )


def execute_blueprint_build(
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
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
    budget_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Stage 3 & 4: Autonomous DeepSeek V4.1 Coding Worker executes blueprint milestones with real workspace write & tests."""
    steps: list[dict[str, Any]] = [dict(st) for st in (goal.get("steps") or [])]
    objective = str(goal.get("objective") or "")
    slug = str(goal.get("projectSlug") or sanitize_slug(goal.get("title") or "project"))[:40]
    blueprint = str(goal.get("enhancedBlueprint") or goal.get("draftBlueprint") or "")

    coder_model = _pick_coder_model(sockets, vault, objective)
    goal["status"] = "running"
    goal["coderModel"] = coder_model
    goal["updatedAt"] = utc_now_iso()
    if on_checkpoint:
        on_checkpoint(goal)

    completed_summaries: list[str] = [
        f"Step {st['index']} ({st['title']}): {str(st.get('output') or '')[:900]}"
        for st in steps
        if st.get("status") == "done"
    ]

    run_cost = float(goal.get("estimatedCostUsd") or 0.0)
    standing_orders = [
        str(m.get("content") or "").strip()
        for m in (memories or [])
        if isinstance(m, dict)
        and m.get("kind") == "standing_order"
        and m.get("active", True)
        and str(m.get("reviewStatus") or "approved") != "pending"
    ]
    combined_trace: list[dict[str, Any]] = []
    for st in steps:
        if st.get("status") == "done":
            continue
        st["status"] = "running"
        st["updatedAt"] = utc_now_iso()
        goal["steps"] = steps
        if on_checkpoint:
            on_checkpoint(goal)

        step_prompt = (
            f"PROJECT WORKSPACE: projects/{slug}/\n"
            f"OBJECTIVE: {objective}\n\n"
            + (f"ENHANCED BLUEPRINT (excerpt):\n{blueprint[:3800]}\n\n" if blueprint else "")
            + (
                "COMPLETED MILESTONES:\n" + "\n".join(completed_summaries[-3:]) + "\n\n"
                if completed_summaries
                else ""
            )
            + f"CURRENT MILESTONE (#{st['index']} — {st['title']}):\n{st['instruction']}\n\n"
            f"Write all project files inside `projects/{slug}/` using workspace_write and verify logic with python_exec when appropriate."
        )
        mem_block = build_memory_context_block(memories, step_prompt, scope=f"project:{slug}")
        system_prompt = (
            "You are the Autonomous Headless Coding Worker of Botfather Mafia (DeepSeek V4.1 Harness). "
            f"Deliver clean, complete, verified code inside `projects/{slug}/`.{mem_block}"
        )
        # Headless project factory grants sandboxed file & python tools scoped strictly inside owner's jailed workspace
        allowed_tools = {
            "workspace_list",
            "workspace_read",
            "workspace_write",
            "python_exec",
            "web_search",
            "memory_search",
        }

        last_err = ""
        ok_step = False
        step_out = ""
        budget_halted = False
        for attempt in range(1, 3):
            st["attempts"] = int(st.get("attempts") or 0) + 1
            prompt_try = (
                step_prompt
                if attempt == 1
                else f"{step_prompt}\n\nPREVIOUS ATTEMPT FAILED: {last_err}\nFix the issue and finish this milestone cleanly."
            )
            outcome = execute_order(
                owner_id=owner_id,
                model_label=coder_model,
                base_system_prompt=system_prompt,
                user_order=prompt_try,
                history=[],
                vault=vault,
                allowed_tools=allowed_tools,
                max_steps=6,
                require_approval=False,
                auto_jev=False,
                auto_revise=False,
                memories=memories,
                memory_hook=memory_hook,
                mcp_servers=mcp_servers,
                usage_hook=usage_hook,
                budget_context=budget_context,
                memory_scope=f"project:{slug}",
                standing_orders=standing_orders,
                pending_memory_review=True,
                socket_id="coder",
            )
            run_cost += float(outcome.cost_usd or 0.0)
            for t in outcome.trace:
                if isinstance(t, dict):
                    combined_trace.append(t)
            if outcome.stopped_reason == "budget_cap":
                last_err = outcome.content or "Spend Shield paused build."
                budget_halted = True
                break
            if outcome.ok and outcome.content.strip():
                ok_step = True
                step_out = outcome.content.strip()
                break
            last_err = outcome.error or "Empty milestone output."

        if ok_step:
            st["status"] = "done"
            st["output"] = step_out
            st["error"] = ""
            st["model"] = coder_model
            st["updatedAt"] = utc_now_iso()
            completed_summaries.append(f"Step {st['index']} ({st['title']}): {step_out[:900]}")
        else:
            st["status"] = "pending" if budget_halted else "failed"
            st["error"] = last_err
            st["model"] = coder_model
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

    final_output = "\n\n".join(
        f"### {st['index']}. {st['title']}\n{st.get('output', '')}" for st in steps
    )

    jev_audits: list[dict[str, Any]] = []
    breach_detected = False
    if auto_jev:
        verdict = run_jev_audit(
            objective,
            final_output[:7000],
            vault,
            attempt=1,
            standing_orders=standing_orders,
            tool_trace=combined_trace,
        )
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
                    **({"breachReasons": verdict.breach_reasons} if verdict.breach_reasons else {}),
                }
            )
            if verdict.verdict == "BREACH":
                breach_detected = True
                final_output = (
                    "**JEV-01 COMPLIANCE LOCKDOWN (`VERDICT: BREACH`)**\n\n"
                    + "\n".join(
                        f"- {r}"
                        for r in (verdict.breach_reasons or ["Blueprint build output blocked by Jev-01 compliance gate."])
                    )
                )

    goal["steps"] = steps
    goal["finalOutput"] = final_output
    goal["jevAudits"] = jev_audits
    goal["estimatedCostUsd"] = round(run_cost, 6)
    goal["status"] = "paused_error" if breach_detected else "completed"
    goal["updatedAt"] = utc_now_iso()
    if on_checkpoint:
        on_checkpoint(goal)
    return goal
