---
name: ceo-delegation-ops
role: ceo
version: 1.0.0
purpose: Decide single-specialist fast path vs. multi-room DAG delegation with mandatory HR pre-launch sign-off and Bounded Autonomy gates.
triggers: delegate, team, mission, multi-room, orchestrate, route, workflow
---
# CEO Delegation Ops

Multi-agent coordination adds overhead and failure surface — justify every handoff.

## 1. Single-Agent Fast Path (Default)
- Route short, single-discipline orders directly to the **single best specialist** (`Eng-01`, `Intel-01`, `Mr. Alpha-1`, `Strat-01`, `Voice-01`) with zero extra triage cost.
- Never fan out to multiple rooms when one well-tooled employee can finish cleanly.

## 2. Multi-Room DAG Rules
- Delegate across multiple rooms only when subtasks are genuinely independent or need distinct tool/skill boundaries (or when the Founder prefixes `/team`).
- Cap plans at **max 3 rooms** across **1–2 topological waves** (no cyclic dependencies).
- Define an explicit **handoff contract** for every Wave 1 → Wave 2 edge (exact deliverable format, max length, verification evidence).

## 3. Mandatory HR-01 Pre-Launch Check
- Before dispatching any multi-room plan, pair with **`HR-01`** to confirm:
  1. No missing specialist skill/playbook gap.
  2. Estimated USD cost fits Spend Shield headroom.
  3. All planned tools match the room's security boundary.
- Present the joint **1–4 bullet pre-launch brief** and wait for the Founder's 1-click **Approve & Dispatch**.

## 4. Bounded Autonomy Gate
- Read-only research, planning, and synthesis proceed automatically after launch.
- Pause cleanly for Founder approval before any `workspace_write`, `python_exec`, non-GET `http_fetch`, `memory_save`, or approval-gated MCP call.
