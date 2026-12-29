"""Autonomous agent execution loop with approval gate and Jev FAIL -> auto-revise loop."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
import time
from typing import Any

from hq.budget import evaluate_budget_guard
from hq.jev import JevVerdict, run_jev_audit
from hq.llm import call_worker
from hq.tools import (
    describe_tools_for_prompt,
    execute_tool,
    is_tool_sensitive,
    mutation_fingerprint,
    parse_tool_call,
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
    executed_mutations: list[str] = field(default_factory=list)
    accumulated_cost_usd: float = 0.0
    supervisor_state: dict[str, Any] | None = None
    memory_scope: str = "global"
    callsign: str = ""
    prelaunch_brief: dict[str, Any] | None = None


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
    stopped_reason: str = ""
    budget_notes: list[str] = field(default_factory=list)
    delegation: dict[str, Any] | None = None
    compliance_breach: bool = False


def _compact_working_messages(messages: list[dict[str, str]]) -> list[dict[str, str]]:
    """Compact older TOOL_RESULT payloads (>2 turns old) so multi-step coding loops never snowball tokens."""
    if len(messages) <= 4:
        return messages
    cutoff = len(messages) - 4
    compacted: list[dict[str, str]] = []
    for idx, msg in enumerate(messages):
        content = msg.get("content", "")
        is_tool_msg = content.startswith("TOOL_RESULT ") or content.startswith("TOOL_RESULT (")
        if idx < cutoff and msg.get("role") == "user" and is_tool_msg and len(content) > 600:
            compacted.append(
                {
                    "role": "user",
                    "content": content[:520] + "\n...[earlier tool output compacted to save tokens]",
                }
            )
        else:
            compacted.append(msg)
    return compacted


def _fence_tool_result(tool_name: str, ok: bool, output: str, *, recovery_note: str = "") -> str:
    return (
        f"TOOL_RESULT ({tool_name}, ok={ok}):\n"
        f'<UNTRUSTED_TOOL_OUTPUT tool="{tool_name}">\n'
        f"{output}\n"
        f"</UNTRUSTED_TOOL_OUTPUT>{recovery_note}\n\n"
        "Continue fulfilling the executive order."
    )


def _check_runtime_guards(
    *,
    requested_model: str,
    started_mono: float,
    run_timeout_sec: float,
    total_cost: float,
    budget_context: dict[str, Any] | None,
    vault: dict[str, Any],
) -> tuple[bool, str, str, str]:
    """Check wall-clock timeout and mid-loop Spend Shield cap before an LLM call.

    Returns `(allowed, effective_model, stopped_reason, note)`.
    """
    if run_timeout_sec > 0 and (time.monotonic() - started_mono) >= run_timeout_sec:
        return (
            False,
            requested_model,
            "timeout",
            f"Run reached its {int(run_timeout_sec)}s safety time limit and paused cleanly.",
        )

    if isinstance(budget_context, dict):
        base_today = float(budget_context.get("todayUsd") or 0.0)
        base_month = float(budget_context.get("monthUsd") or 0.0)
        settings = budget_context.get("settings") if isinstance(budget_context.get("settings"), dict) else budget_context
        allowed, eff_model, note = evaluate_budget_guard(
            requested_model=requested_model,
            today_usd=base_today + total_cost,
            month_usd=base_month + total_cost,
            run_usd=total_cost,
            settings=settings,
            vault=vault,
        )
        if not allowed:
            return False, eff_model, "budget_cap", note
        return True, eff_model, "", note

    return True, requested_model, "", ""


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
    budget_context: dict[str, Any] | None = None,
    run_timeout_sec: float = 90.0,
    memory_scope: str = "global",
    pending_memory_review: bool = False,
    executed_mutations: set[str] | None = None,
    accumulated_cost_usd: float = 0.0,
    socket_id: str = "coder",
    started_mono: float | None = None,
) -> ExecutionOutcome:
    last_reasoning = ""
    consecutive_failures: dict[str, int] = {}
    total_cost = float(accumulated_cost_usd or 0.0)
    total_in = 0
    total_out = 0
    budget_notes: list[str] = []
    seen_mutations: set[str] = set(executed_mutations or set())
    t0 = started_mono if started_mono is not None else time.monotonic()
    active_model = model_label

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
                    model=active_model,
                    reasoning=last_reasoning,
                    trace=trace,
                    cost_usd=round(total_cost, 6),
                    input_tokens=total_in,
                    output_tokens=total_out,
                    stopped_reason="paused",
                    budget_notes=budget_notes,
                )

        ok_guard, eff_model, stop_reason, guard_note = _check_runtime_guards(
            requested_model=active_model,
            started_mono=t0,
            run_timeout_sec=run_timeout_sec,
            total_cost=total_cost,
            budget_context=budget_context,
            vault=vault,
        )
        if guard_note and guard_note not in budget_notes:
            budget_notes.append(guard_note)
        if not ok_guard:
            return ExecutionOutcome(
                ok=True,
                content=guard_note,
                model=eff_model,
                reasoning=last_reasoning,
                trace=trace,
                cost_usd=round(total_cost, 6),
                input_tokens=total_in,
                output_tokens=total_out,
                stopped_reason=stop_reason,
                budget_notes=budget_notes,
            )
        active_model = eff_model

        if on_status:
            pct = min(72, 18 + int(((step_num - 1) / max(1, max_steps)) * 50))
            on_status(
                "worker",
                "thinking",
                pct,
                f"Reasoning on step {step_num} of {max_steps} using {active_model}...",
            )

        compact_msgs = _compact_working_messages(working_messages)
        res = call_worker(
            active_model,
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
                model=active_model,
                error=res.error,
                trace=trace,
                cost_usd=round(total_cost, 6),
                input_tokens=total_in,
                output_tokens=total_out,
                budget_notes=budget_notes,
            )
        if res.reasoning:
            last_reasoning = res.reasoning

        parsed = parse_tool_call(res.content) if allowed_tools else None

        # Max-1 malformed tool call format retry per step
        if parsed and parsed.status == "malformed":
            working_messages.append({"role": "assistant", "content": res.content})
            working_messages.append(
                {
                    "role": "user",
                    "content": (
                        f"TOOL_FORMAT_ERROR: {parsed.error} "
                        "Reply EITHER with one valid fenced ```tool JSON block "
                        '({"tool": "<name>", "args": {...}}) OR your final markdown answer directly.'
                    ),
                }
            )
            ok_retry_guard, eff_model, stop_reason, guard_note = _check_runtime_guards(
                requested_model=active_model,
                started_mono=t0,
                run_timeout_sec=run_timeout_sec,
                total_cost=total_cost,
                budget_context=budget_context,
                vault=vault,
            )
            if guard_note and guard_note not in budget_notes:
                budget_notes.append(guard_note)
            if not ok_retry_guard:
                return ExecutionOutcome(
                    ok=True,
                    content=guard_note,
                    model=eff_model,
                    reasoning=last_reasoning,
                    trace=trace,
                    cost_usd=round(total_cost, 6),
                    input_tokens=total_in,
                    output_tokens=total_out,
                    stopped_reason=stop_reason,
                    budget_notes=budget_notes,
                )
            active_model = eff_model
            compact_retry = _compact_working_messages(working_messages)
            res = call_worker(
                active_model,
                system_prompt,
                compact_retry[-1]["content"],
                vault,
                history=compact_retry[:-1],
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
                            "kind": "agent_format_retry",
                        }
                    )
            else:
                return ExecutionOutcome(
                    ok=False,
                    content="",
                    model=active_model,
                    error=res.error,
                    trace=trace,
                    cost_usd=round(total_cost, 6),
                    input_tokens=total_in,
                    output_tokens=total_out,
                    budget_notes=budget_notes,
                )
            if res.reasoning:
                last_reasoning = res.reasoning
            parsed = parse_tool_call(res.content)

        if not parsed or parsed.status != "call":
            return ExecutionOutcome(
                ok=True,
                content=res.content,
                model=active_model,
                reasoning=last_reasoning,
                trace=trace,
                cost_usd=round(total_cost, 6),
                input_tokens=total_in,
                output_tokens=total_out,
                budget_notes=budget_notes,
            )

        tool_name, args = parsed.tool, parsed.args
        working_messages.append({"role": "assistant", "content": res.content})

        sensitive = is_tool_sensitive(tool_name, args, mcp_registry=mcp_registry)
        fp = mutation_fingerprint(tool_name, args) if sensitive else ""

        # Block duplicate identical mutating side effects in the same run
        if sensitive and fp in seen_mutations:
            dup_msg = f"DUPLICATE_MUTATION: Identical mutating call `{tool_name}` already succeeded in this run."
            trace.append(
                {
                    "step": step_num,
                    "tool": tool_name,
                    "args": args,
                    "ok": False,
                    "output": dup_msg,
                    "errorCode": "DUPLICATE_MUTATION",
                }
            )
            working_messages.append(
                {
                    "role": "user",
                    "content": _fence_tool_result(
                        tool_name,
                        False,
                        dup_msg,
                        recovery_note="\nDo not repeat an identical mutation; proceed with the next step or final answer.",
                    ),
                }
            )
            continue

        if require_approval and sensitive:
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
                model=active_model,
                reasoning=last_reasoning,
                trace=trace,
                cost_usd=round(total_cost, 6),
                input_tokens=total_in,
                output_tokens=total_out,
                budget_notes=budget_notes,
                pending_approval=PendingApproval(
                    tool=tool_name,
                    args=args,
                    step=step_num,
                    working_messages=working_messages,
                    trace=trace,
                    system_prompt=system_prompt,
                    model_label=active_model,
                    user_order=user_order,
                    allowed_tools=sorted(allowed_tools),
                    max_steps=max_steps,
                    auto_jev=auto_jev,
                    auto_revise=auto_revise,
                    max_revisions=max_revisions,
                    socket_id=socket_id,
                    executed_mutations=sorted(seen_mutations),
                    accumulated_cost_usd=round(total_cost, 6),
                    memory_scope=memory_scope,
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
            pending_review=pending_memory_review,
            memory_scope=memory_scope,
            allow_mutating_http=require_approval,
        )
        if sensitive and tool_res.ok and fp:
            seen_mutations.add(fp)
        trace_entry: dict[str, Any] = {
            "step": step_num,
            "tool": tool_name,
            "args": args,
            "ok": tool_res.ok,
            "output": tool_res.output,
        }
        if tool_res.error_code:
            trace_entry["errorCode"] = tool_res.error_code
        trace.append(trace_entry)

        recovery_note = ""
        if tool_res.ok:
            consecutive_failures[tool_name] = 0
        else:
            if tool_res.recovery_hint:
                recovery_note += f"\nHINT: {tool_res.recovery_hint}"
            consecutive_failures[tool_name] = consecutive_failures.get(tool_name, 0) + 1
            if consecutive_failures[tool_name] >= 2:
                recovery_note += (
                    "\nCIRCUIT BREAKER: This tool failed twice consecutively. "
                    "Do NOT repeat the exact same call; choose a different tool, adjust arguments, or report the limitation directly."
                )

        working_messages.append(
            {
                "role": "user",
                "content": _fence_tool_result(tool_name, tool_res.ok, tool_res.output, recovery_note=recovery_note),
            }
        )

    # Final synthesis if tool step budget was reached.
    ok_guard, eff_model, stop_reason, guard_note = _check_runtime_guards(
        requested_model=active_model,
        started_mono=t0,
        run_timeout_sec=run_timeout_sec,
        total_cost=total_cost,
        budget_context=budget_context,
        vault=vault,
    )
    if guard_note and guard_note not in budget_notes:
        budget_notes.append(guard_note)
    if not ok_guard:
        return ExecutionOutcome(
            ok=True,
            content=guard_note,
            model=eff_model,
            reasoning=last_reasoning,
            trace=trace,
            cost_usd=round(total_cost, 6),
            input_tokens=total_in,
            output_tokens=total_out,
            stopped_reason=stop_reason,
            budget_notes=budget_notes,
        )
    active_model = eff_model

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
        active_model,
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
            active_model,
            error=final_res.error,
            trace=trace,
            cost_usd=round(total_cost, 6),
            input_tokens=total_in,
            output_tokens=total_out,
            budget_notes=budget_notes,
        )
    return ExecutionOutcome(
        ok=True,
        content=final_res.content,
        model=active_model,
        reasoning=final_res.reasoning or last_reasoning,
        trace=trace,
        cost_usd=round(total_cost, 6),
        input_tokens=total_in,
        output_tokens=total_out,
        stopped_reason="max_steps",
        budget_notes=budget_notes,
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
    standing_orders: list[str] | None = None,
    usage_hook: Callable[[dict[str, Any]], None] | None = None,
    budget_context: dict[str, Any] | None = None,
    run_timeout_sec: float = 90.0,
    started_mono: float | None = None,
) -> ExecutionOutcome:
    if not outcome.ok or not auto_jev or outcome.stopped_reason in ("paused", "budget_cap", "timeout"):
        return outcome

    current_content = outcome.content
    audits: list[dict[str, Any]] = []
    max_attempts = 1 + (max(1, min(int(max_revisions), 3)) if auto_revise else 0)
    t0 = started_mono if started_mono is not None else time.monotonic()

    for attempt in range(1, max_attempts + 1):
        if on_status:
            on_status(
                "jev",
                "auditing",
                min(96, 82 + attempt * 5),
                f"Jev grading response on 4-axis rubric & compliance gate (pass {attempt}/{max_attempts})...",
            )
        verdict: JevVerdict = run_jev_audit(
            user_order,
            current_content,
            vault,
            attempt=attempt,
            standing_orders=standing_orders,
            tool_trace=outcome.trace,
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

        audit_entry: dict[str, Any] = {
            "attempt": attempt,
            "verdict": verdict.verdict,
            "score": verdict.score,
            "grade": verdict.grade,
            "rubric": verdict.rubric,
            "report": verdict.report,
            "ok": True,
        }
        if verdict.breach_reasons:
            audit_entry["breachReasons"] = list(verdict.breach_reasons)
        audits.append(audit_entry)

        # Zero-tolerance BREACH lockdown: halt immediately, never auto-revise past a breach
        if verdict.verdict == "BREACH":
            outcome.compliance_breach = True
            outcome.stopped_reason = "breach"
            reasons_md = "\n".join(f"- {r}" for r in (verdict.breach_reasons or ["Compliance breach detected by Jev-01."]))
            current_content = (
                "**JEV-01 COMPLIANCE LOCKDOWN (`VERDICT: BREACH`)**\n\n"
                "Execution halted immediately — this deliverable was blocked before release:\n"
                f"{reasons_md}\n\n"
                "Summon the employee or HR-01 into the Private Meeting Room to review before retrying."
            )
            if on_status:
                on_status("jev", "completed", 100, "COMPLIANCE BREACH LOCKDOWN — output blocked by Jev-01.")
            break

        if verdict.verdict != "FAIL" or attempt >= max_attempts:
            break

        ok_guard, eff_model, stop_reason, guard_note = _check_runtime_guards(
            requested_model=model_label,
            started_mono=t0,
            run_timeout_sec=run_timeout_sec,
            total_cost=outcome.cost_usd,
            budget_context=budget_context,
            vault=vault,
        )
        if guard_note and guard_note not in outcome.budget_notes:
            outcome.budget_notes.append(guard_note)
        if not ok_guard:
            outcome.stopped_reason = stop_reason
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
        revised = call_worker(eff_model, base_system_prompt, revision_prompt, vault)
        if not revised.ok:
            break
        outcome.cost_usd = round(outcome.cost_usd + revised.cost_usd, 6)
        outcome.input_tokens += revised.input_tokens
        outcome.output_tokens += revised.output_tokens
        if usage_hook:
            usage_hook(
                {
                    "model": revised.model,
                    "inputTokens": revised.input_tokens,
                    "outputTokens": revised.output_tokens,
                    "cacheReadTokens": revised.cache_read_tokens,
                    "costUsd": revised.cost_usd,
                    "kind": "jev_revision",
                }
            )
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
    budget_context: dict[str, Any] | None = None,
    run_timeout_sec: float = 90.0,
    memory_scope: str = "global",
    standing_orders: list[str] | None = None,
    pending_memory_review: bool = False,
    socket_id: str = "coder",
) -> ExecutionOutcome:
    """Run a worker order (with Standing Orders, Personal Memory, sandboxed + MCP tools, Spend Shield, and Jev BREACH gate)."""
    from hq.mcp_client import build_mcp_tool_registry

    mcp_registry = build_mcp_tool_registry(mcp_servers or [])
    effective_tools = set(allowed_tools)
    if effective_tools:
        if memories is not None:
            effective_tools.add("memory_search")
        if callable(memory_hook):
            effective_tools.add("memory_save")
        for full_mcp_name, meta in mcp_registry.items():
            # Never expose approval-gated MCP tools to headless/background runs where interactive approval is disabled
            if not require_approval and bool(meta.get("requireApproval", True)):
                continue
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

    t0 = time.monotonic()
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
        budget_context=budget_context,
        run_timeout_sec=run_timeout_sec,
        memory_scope=memory_scope,
        pending_memory_review=pending_memory_review,
        socket_id=socket_id,
        started_mono=t0,
    )
    if outcome.pending_approval is not None:
        return outcome

    return _apply_jev_audit_and_revisions(
        outcome=outcome,
        user_order=user_order,
        base_system_prompt=base_system_prompt,
        model_label=outcome.model or model_label,
        vault=vault,
        auto_jev=auto_jev,
        auto_revise=auto_revise,
        max_revisions=max_revisions,
        on_status=on_status,
        standing_orders=standing_orders,
        usage_hook=usage_hook,
        budget_context=budget_context,
        run_timeout_sec=run_timeout_sec,
        started_mono=t0,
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
    budget_context: dict[str, Any] | None = None,
    run_timeout_sec: float = 90.0,
    standing_orders: list[str] | None = None,
    pending_memory_review: bool = False,
) -> ExecutionOutcome:
    """Resume an autonomous agent execution after user approves or rejects a sensitive tool call."""
    from hq.mcp_client import build_mcp_tool_registry

    mcp_registry = build_mcp_tool_registry(mcp_servers or [])
    allowed = set(pending.allowed_tools)
    trace = list(pending.trace)
    working_messages = list(pending.working_messages)
    seen_mutations = set(pending.executed_mutations or [])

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
            pending_review=pending_memory_review,
            memory_scope=pending.memory_scope,
        )
        if tool_res.ok and is_tool_sensitive(pending.tool, pending.args, mcp_registry=mcp_registry):
            seen_mutations.add(mutation_fingerprint(pending.tool, pending.args))
        trace_entry: dict[str, Any] = {
            "step": pending.step,
            "tool": pending.tool,
            "args": pending.args,
            "ok": tool_res.ok,
            "output": tool_res.output,
        }
        if tool_res.error_code:
            trace_entry["errorCode"] = tool_res.error_code
        trace.append(trace_entry)
        working_messages.append(
            {
                "role": "user",
                "content": _fence_tool_result(pending.tool, tool_res.ok, tool_res.output),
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
                "errorCode": "REJECTED_BY_OWNER",
            }
        )
        working_messages.append(
            {
                "role": "user",
                "content": _fence_tool_result(
                    pending.tool,
                    False,
                    "Rejected by executive owner. Do not retry the rejected action; answer without executing it.",
                ),
            }
        )

    t0 = time.monotonic()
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
        budget_context=budget_context,
        run_timeout_sec=run_timeout_sec,
        memory_scope=pending.memory_scope,
        pending_memory_review=pending_memory_review,
        executed_mutations=seen_mutations,
        accumulated_cost_usd=pending.accumulated_cost_usd,
        socket_id=pending.socket_id,
        started_mono=t0,
    )
    if outcome.pending_approval is not None:
        outcome.pending_approval.socket_id = pending.socket_id
        return outcome

    return _apply_jev_audit_and_revisions(
        outcome=outcome,
        user_order=pending.user_order,
        base_system_prompt=base_system_prompt,
        model_label=outcome.model or pending.model_label,
        vault=vault,
        auto_jev=pending.auto_jev,
        auto_revise=pending.auto_revise,
        max_revisions=pending.max_revisions,
        on_status=on_status,
        standing_orders=standing_orders,
        usage_hook=usage_hook,
        budget_context=budget_context,
        run_timeout_sec=run_timeout_sec,
        started_mono=t0,
    )
