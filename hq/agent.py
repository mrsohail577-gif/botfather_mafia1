"""Autonomous agent execution loop with approval gate and Jev FAIL -> auto-revise loop."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from hq.jev import JevVerdict, run_jev_audit
from hq.llm import call_worker
from hq.tools import (
    describe_tools_for_prompt,
    execute_tool,
    extract_tool_call,
    is_tool_sensitive,
)


StatusHook = Callable[[str, str, int, str], None]
ControlHook = Callable[[], tuple[bool, str]]


@dataclass
class AgentStep:
    step: int
    tool: str
    args: dict[str, Any]
    ok: bool
    output: str


@dataclass
class PendingApproval:
    tool: str
    args: dict[str, Any]
    step: int
    working_messages: list[dict[str, str]]
    trace: list[dict[str, Any]]
    system_prompt: str
    model_label: str
    user_order: str
    allowed_tools: list[str]
    max_steps: int
    auto_jev: bool
    auto_revise: bool
    max_revisions: int
    socket_id: str = "coder"


@dataclass
class ExecutionOutcome:
    ok: bool
    content: str
    model: str
    reasoning: str = ""
    error: str = ""
    trace: list[dict[str, Any]] = field(default_factory=list)
    jev_audits: list[dict[str, Any]] = field(default_factory=list)
    pending_approval: PendingApproval | None = None
    cost_usd: float = 0.0
    input_tokens: int = 0
    output_tokens: int = 0


def _compact_working_messages(messages: list[dict[str, str]]) -> list[dict[str, str]]:
    """Compact older TOOL_RESULT payloads (>2 turns old) so multi-step coding loops never snowball tokens."""
    if len(messages) <= 4:
        return messages
    cutoff = len(messages) - 4
    compacted: list[dict[str, str]] = []
    for idx, msg in enumerate(messages):
        content = msg.get("content", "")
        if idx < cutoff and msg.get("role") == "user" and content.startswith("TOOL_RESULT ") and len(content) > 600:
            compacted.append(
                {
                    "role": "user",
                    "content": content[:520] + "\n...[earlier tool output compacted to save tokens]",
                }
            )
        else:
            compacted.append(msg)
    return compacted


def _run_tool_loop(
    *,
    owner_id: str,
    model_label: str,
    system_prompt: str,
    working_messages: list[dict[str, str]],
    vault: dict[str, Any],
    allowed_tools: set[str],
    max_steps: int,
    require_approval: bool,
    trace: list[dict[str, Any]],
    user_order: str,
    auto_jev: bool,
    auto_revise: bool,
    max_revisions: int,
    start_step: int = 1,
    on_status: StatusHook | None = None,
    check_control: ControlHook | None = None,
    memories: list[dict[str, Any]] | None = None,
    memory_hook: Any = None,
    mcp_registry: dict[str, dict[str, Any]] | None = None,
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
) -> ExecutionOutcome:
    last_reasoning = ""
    consecutive_failures: dict[str, int] = {}
    total_cost = 0.0
    total_in = 0
    total_out = 0

    for step_num in range(start_step, max_steps + 1):
        if check_control:
            paused, steer_note = check_control()
            if steer_note:
                working_messages.append(
                    {
                        "role": "user",
                        "content": f"LIVE EXECUTIVE STEERING NOTE:\n{steer_note}\nAdjust your plan accordingly.",
                    }
                )
            if paused:
                return ExecutionOutcome(
                    ok=True,
                    content="Paused on your command. Send a follow-up or click Resume whenever you want me to continue.",
                    model=model_label,
                    reasoning=last_reasoning,
                    trace=trace,
                    cost_usd=round(total_cost, 6),
                    input_tokens=total_in,
                    output_tokens=total_out,
                )

        if on_status:
            pct = min(72, 18 + int(((step_num - 1) / max(1, max_steps)) * 50))
            on_status(
                "worker",
                "thinking",
                pct,
                f"Reasoning on step {step_num} of {max_steps} using {model_label}...",
            )

        compact_msgs = _compact_working_messages(working_messages)
        res = call_worker(
            model_label,
            system_prompt,
            compact_msgs[-1]["content"],
            vault,
            history=compact_msgs[:-1],
        )
        if res.ok:
            total_cost += res.cost_usd
            total_in += res.input_tokens
            total_out += res.output_tokens
            if usage_hook:
                usage_hook(
                    {
                        "model": res.model,
                        "inputTokens": res.input_tokens,
                        "outputTokens": res.output_tokens,
                        "cacheReadTokens": res.cache_read_tokens,
                        "costUsd": res.cost_usd,
                        "kind": "agent_step",
                    }
                )
        if not res.ok:
            return ExecutionOutcome(
                ok=False,
                content="",
                model=model_label,
                error=res.error,
                trace=trace,
                cost_usd=round(total_cost, 6),
                input_tokens=total_in,
                output_tokens=total_out,
            )
        if res.reasoning:
            last_reasoning = res.reasoning

        tool_call = extract_tool_call(res.content) if allowed_tools else None
        if not tool_call:
            return ExecutionOutcome(
                ok=True,
                content=res.content,
                model=model_label,
                reasoning=last_reasoning,
                trace=trace,
                cost_usd=round(total_cost, 6),
                input_tokens=total_in,
                output_tokens=total_out,
            )

        tool_name, args = tool_call
        working_messages.append({"role": "assistant", "content": res.content})

        if require_approval and is_tool_sensitive(tool_name, args, mcp_registry=mcp_registry):
            if on_status:
                on_status(
                    "worker",
                    "awaiting_approval",
                    65,
                    f"Waiting for your approval to run {tool_name}.",
                )
            return ExecutionOutcome(
                ok=True,
                content="",
                model=model_label,
                reasoning=last_reasoning,
                trace=trace,
                cost_usd=round(total_cost, 6),
                input_tokens=total_in,
                output_tokens=total_out,
                pending_approval=PendingApproval(
                    tool=tool_name,
                    args=args,
                    step=step_num,
                    working_messages=working_messages,
                    trace=trace,
                    system_prompt=system_prompt,
                    model_label=model_label,
                    user_order=user_order,
                    allowed_tools=sorted(allowed_tools),
                    max_steps=max_steps,
                    auto_jev=auto_jev,
                    auto_revise=auto_revise,
                    max_revisions=max_revisions,
                ),
            )

        if on_status:
            on_status(
                "tools",
                "running",
                min(78, 30 + step_num * 10),
                f"Executing sandboxed tool `{tool_name}` (step {step_num})...",
            )

        tool_res = execute_tool(
            owner_id,
            tool_name,
            args,
            allowed_tools,
            memories=memories,
            memory_hook=memory_hook,
            mcp_registry=mcp_registry,
        )
        trace.append(
            {
                "step": step_num,
                "tool": tool_name,
                "args": args,
                "ok": tool_res.ok,
                "output": tool_res.output,
            }
        )
        recovery_note = ""
        if tool_res.ok:
            consecutive_failures[tool_name] = 0
        else:
            consecutive_failures[tool_name] = consecutive_failures.get(tool_name, 0) + 1
            if consecutive_failures[tool_name] >= 2:
                recovery_note = (
                    "\nCIRCUIT BREAKER: This tool failed twice consecutively. "
                    "Do NOT repeat the exact same call; choose a different tool, adjust arguments, or report the limitation directly."
                )

        working_messages.append(
            {
                "role": "user",
                "content": f"TOOL_RESULT ({tool_name}, ok={tool_res.ok}):\n{tool_res.output}{recovery_note}\n\nContinue fulfilling the executive order.",
            }
        )

    # Final synthesis if tool step budget was reached.
    if on_status:
        on_status("worker", "thinking", 80, "Synthesizing final executive response...")
    working_messages.append(
        {
            "role": "user",
            "content": "Tool step budget reached. Provide your complete final answer now without calling additional tools.",
        }
    )
    compact_msgs = _compact_working_messages(working_messages)
    final_res = call_worker(
        model_label,
        system_prompt,
        compact_msgs[-1]["content"],
        vault,
        history=compact_msgs[:-1],
    )
    if final_res.ok:
        total_cost += final_res.cost_usd
        total_in += final_res.input_tokens
        total_out += final_res.output_tokens
        if usage_hook:
            usage_hook(
                {
                    "model": final_res.model,
                    "inputTokens": final_res.input_tokens,
                    "outputTokens": final_res.output_tokens,
                    "cacheReadTokens": final_res.cache_read_tokens,
                    "costUsd": final_res.cost_usd,
                    "kind": "agent_final",
                }
            )
    if not final_res.ok:
        return ExecutionOutcome(
            False,
            "",
            model_label,
            error=final_res.error,
            trace=trace,
            cost_usd=round(total_cost, 6),
            input_tokens=total_in,
            output_tokens=total_out,
        )
    return ExecutionOutcome(
        ok=True,
        content=final_res.content,
        model=model_label,
        reasoning=final_res.reasoning or last_reasoning,
        trace=trace,
        cost_usd=round(total_cost, 6),
        input_tokens=total_in,
        output_tokens=total_out,
    )


def _apply_jev_audit_and_revisions(
    *,
    outcome: ExecutionOutcome,
    user_order: str,
    base_system_prompt: str,
    model_label: str,
    vault: dict[str, Any],
    auto_jev: bool,
    auto_revise: bool,
    max_revisions: int,
    on_status: StatusHook | None = None,
) -> ExecutionOutcome:
    if not outcome.ok or not auto_jev:
        return outcome

    current_content = outcome.content
    audits: list[dict[str, Any]] = []
    max_attempts = 1 + (max(1, min(int(max_revisions), 3)) if auto_revise else 0)

    for attempt in range(1, max_attempts + 1):
        if on_status:
            on_status(
                "jev",
                "auditing",
                min(96, 82 + attempt * 5),
                f"Jev grading response on 4-axis rubric (pass {attempt}/{max_attempts})...",
            )
        verdict: JevVerdict = run_jev_audit(user_order, current_content, vault, attempt=attempt)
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
            }
        )

        if verdict.verdict != "FAIL" or attempt >= max_attempts:
            break

        if on_status:
            on_status(
                "worker",
                "revising",
                88,
                f"Revising deliverable after Jev feedback (attempt {attempt + 1})...",
            )
        revision_prompt = (
            f"ORIGINAL EXECUTIVE ORDER:\n{user_order}\n\n"
            f"YOUR PREVIOUS OUTPUT (Attempt {attempt}):\n{current_content}\n\n"
            f"JEV SUPREME JUDGE AUDIT (VERDICT: FAIL):\n{verdict.report}\n\n"
            "Fix every issue identified by Jev and return a complete, improved final answer."
        )
        revised = call_worker(model_label, base_system_prompt, revision_prompt, vault)
        if not revised.ok:
            break
        current_content = revised.content
        if revised.reasoning:
            outcome.reasoning = revised.reasoning

    outcome.content = current_content
    outcome.jev_audits = audits
    return outcome


def execute_order(
    *,
    owner_id: str,
    model_label: str,
    base_system_prompt: str,
    user_order: str,
    history: list[dict[str, Any]],
    vault: dict[str, Any],
    allowed_tools: set[str],
    max_steps: int = 6,
    require_approval: bool = True,
    auto_jev: bool = True,
    auto_revise: bool = True,
    max_revisions: int = 2,
    on_status: StatusHook | None = None,
    check_control: ControlHook | None = None,
    memories: list[dict[str, Any]] | None = None,
    memory_hook: Any = None,
    mcp_servers: list[dict[str, Any]] | None = None,
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
) -> ExecutionOutcome:
    """Run a worker order (with Standing Orders, Personal Memory, sandboxed + MCP tools, and Jev auto-revise)."""
    from hq.mcp_client import build_mcp_tool_registry

    mcp_registry = build_mcp_tool_registry(mcp_servers or [])
    effective_tools = set(allowed_tools)
    if effective_tools:
        if memories is not None:
            effective_tools.add("memory_search")
        if callable(memory_hook):
            effective_tools.add("memory_save")
        for full_mcp_name in mcp_registry.keys():
            effective_tools.add(full_mcp_name)

    tool_prompt = describe_tools_for_prompt(effective_tools, mcp_registry=mcp_registry)
    full_system = base_system_prompt + tool_prompt

    working_messages: list[dict[str, str]] = []
    for msg in history[-18:]:
        role = msg.get("role")
        content = msg.get("content")
        if role in ("user", "assistant") and isinstance(content, str) and content.strip():
            working_messages.append({"role": role, "content": content})
    working_messages.append({"role": "user", "content": user_order})

    outcome = _run_tool_loop(
        owner_id=owner_id,
        model_label=model_label,
        system_prompt=full_system,
        working_messages=working_messages,
        vault=vault,
        allowed_tools=effective_tools,
        max_steps=max_steps,
        require_approval=require_approval,
        trace=[],
        user_order=user_order,
        auto_jev=auto_jev,
        auto_revise=auto_revise,
        max_revisions=max_revisions,
        start_step=1,
        on_status=on_status,
        check_control=check_control,
        memories=memories,
        memory_hook=memory_hook,
        mcp_registry=mcp_registry,
        usage_hook=usage_hook,
    )
    if outcome.pending_approval is not None:
        return outcome

    return _apply_jev_audit_and_revisions(
        outcome=outcome,
        user_order=user_order,
        base_system_prompt=base_system_prompt,
        model_label=model_label,
        vault=vault,
        auto_jev=auto_jev,
        auto_revise=auto_revise,
        max_revisions=max_revisions,
        on_status=on_status,
    )


def resume_pending_approval(
    *,
    owner_id: str,
    pending: PendingApproval,
    approved: bool,
    vault: dict[str, Any],
    base_system_prompt: str,
    require_approval: bool = True,
    on_status: StatusHook | None = None,
    check_control: ControlHook | None = None,
    memories: list[dict[str, Any]] | None = None,
    memory_hook: Any = None,
    mcp_servers: list[dict[str, Any]] | None = None,
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
) -> ExecutionOutcome:
    """Resume an autonomous agent execution after user approves or rejects a sensitive tool call."""
    from hq.mcp_client import build_mcp_tool_registry

    mcp_registry = build_mcp_tool_registry(mcp_servers or [])
    allowed = set(pending.allowed_tools)
    trace = list(pending.trace)
    working_messages = list(pending.working_messages)

    if approved:
        if on_status:
            on_status("tools", "running", 70, f"Running approved tool `{pending.tool}`...")
        tool_res = execute_tool(
            owner_id,
            pending.tool,
            pending.args,
            allowed,
            memories=memories,
            memory_hook=memory_hook,
            mcp_registry=mcp_registry,
        )
        trace.append(
            {
                "step": pending.step,
                "tool": pending.tool,
                "args": pending.args,
                "ok": tool_res.ok,
                "output": tool_res.output,
            }
        )
        working_messages.append(
            {
                "role": "user",
                "content": f"TOOL_RESULT ({pending.tool}, ok={tool_res.ok}):\n{tool_res.output}\n\nContinue fulfilling the executive order.",
            }
        )
    else:
        trace.append(
            {
                "step": pending.step,
                "tool": pending.tool,
                "args": pending.args,
                "ok": False,
                "output": "Execution rejected by executive owner.",
            }
        )
        working_messages.append(
            {
                "role": "user",
                "content": (
                    f"TOOL_RESULT ({pending.tool}, ok=False): Rejected by executive owner. "
                    "Do not retry the rejected action; answer without executing it."
                ),
            }
        )

    outcome = _run_tool_loop(
        owner_id=owner_id,
        model_label=pending.model_label,
        system_prompt=pending.system_prompt,
        working_messages=working_messages,
        vault=vault,
        allowed_tools=allowed,
        max_steps=pending.max_steps,
        require_approval=require_approval,
        trace=trace,
        user_order=pending.user_order,
        auto_jev=pending.auto_jev,
        auto_revise=pending.auto_revise,
        max_revisions=pending.max_revisions,
        start_step=pending.step + 1,
        on_status=on_status,
        check_control=check_control,
        memories=memories,
        memory_hook=memory_hook,
        mcp_registry=mcp_registry,
        usage_hook=usage_hook,
    )
    if outcome.pending_approval is not None:
        outcome.pending_approval.socket_id = pending.socket_id
        return outcome

    return _apply_jev_audit_and_revisions(
        outcome=outcome,
        user_order=pending.user_order,
        base_system_prompt=base_system_prompt,
        model_label=pending.model_label,
        vault=vault,
        auto_jev=pending.auto_jev,
        auto_revise=pending.auto_revise,
        max_revisions=pending.max_revisions,
        on_status=on_status,
    )
