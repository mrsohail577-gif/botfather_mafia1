# Botfather Mafia — 16-Slice Master Upgrade Roadmap (v2)

**Branch:** `2026-12-28-botfather-v2-sliced-upgrade`
**Design System:** [DESIGN.md](../../../DESIGN.md)
**Execution Posture:** Bounded Autonomy · `DeepSeek Flash (V4.1)` Primary · Zero-Tolerance Compliance Gate · 1–4 Bullet Founder Cards (No Essays)

Each slice is independently scoped, testable, and committed atomically.

---

## Milestone 1 — Architectural Design Reset & Non-Boxy UI (Wave 1: Slices 1–4)

- **Slice 1 (`style(web)`):** Master 16-slice roadmap, root `DESIGN.md` (Outfit + Inter + JetBrains Mono, WCAG AA Light/Dark palette, zero nested cards, hairline dividers), Google Fonts update in `web/index.html`, non-boxy CSS refactor in `web/src/styles/theme.css` and `web/src/styles/command-center.css`, and interactive HTML visual preview artifact.
- **Slice 2 (`refactor(web)`):** De-box top bar navigation (underline active bar, borderless mono telemetry controls), Command chat meta row, and `CompactHighwayStrip` ribbon (`cc-action-compact` ≥44px mobile touch targets, `CEO Botfather (Auto-Delegate)` selector label).
- **Slice 3 (`refactor(web)`):** Open architectural HQ Floorplan zones (`CompanyFloorplanModal.tsx`) with widened **Executive Suite** (`left: 250, width: 320`) ready for side-by-side **CEO Botfather + HR-01**, adjusted flush SVG wire anchors, reverse-lane invariant preserved, `engineering` `minHeight: 212` preserved, `padStart(2, '0')` 10th-hire callsign fix, and ≥44px mobile buttons.
- **Slice 4 (`refactor(web)`):** Editorial `EmployeeDossierPanel.tsx` with hairline-separated sections and 3-tab inline underline bar (`Overview` | `SKILL.md` | `Lessons`), plus full Vite build and local headless browser verification (`1440×900` Light/Dark, `390×844` Dark).

---

## Milestone 2 — Real `SKILL.md` Operating System & Living `LESSONS.md` (Slices 5–8)

- **Slice 5 (`feat(hq)` — Wave 1):** Versioned Markdown operating manuals under `hq/skills_library/` (`ceo/` 4 skills, `hr/` 5 skills, `jev/` 1 compliance gate) plus pure-stdlib loader/compiler `hq/agent_os.py` with bounded `max_chars` manual compilation and TDD tests in `tests/test_hq.py`.
- **Slice 6 (`feat(hq)`):** Seat **`HR-01`** beside **CEO Botfather** inside the Executive Suite; build `hq/hr_agent.py` with skill-gap audit, web/GitHub skill researcher (pure Markdown SOP synthesis, allowlisted tools only), zero-trust skill vetting, and pre-launch USD/token cost estimator (`DeepSeek Flash (V4.1)` + UK off-peak 50% discount awareness).
- **Slice 7 (`feat(hq)`):** Employee Health Scorecard (Jev pass/fail/breach rate, tool errors, replans, USD per task) and the **CEO + HR Feedback-to-Upgrade Loop** generating 1–4 numbered bullet approval cards (Founder approval mandatory for CEO/HR self-upgrades, hires, and sensitive permissions).
- **Slice 8 (`feat(hq)`):** Upgrade **`Jev-01`** with the zero-tolerance **Standing-Order & Security Compliance Gate** (`BREACH` verdict on rule violations, secret leaks, unapproved side effects, or foggy/risky memory/skill proposals → immediate red alert lock).

---

## Milestone 3 — Hardened Runtime Guardrails & Governed Hierarchical Memory (Slices 9–12)

- **Slice 9 (`feat(hq)`):** Harden `hq/tools.py` with declarative `TOOL_SPECS`, strict `validate_tool_args(...)` (including MCP `inputSchema.required`), `redact_secrets()`, `parse_tool_call()` malformed-JSON detection, `mutation_fingerprint()`, and `memory_save` added to `SENSITIVE_TOOLS`.
- **Slice 10 (`feat(hq)`):** Harden `hq/agent.py` with max-1 malformed-tool format-retry, duplicate-mutation blocking (`DUPLICATE_MUTATION`), `<UNTRUSTED_TOOL_OUTPUT>` XML fencing, mid-loop Spend Shield circuit breaker, wall-clock timeout (`run_timeout_sec=90.0`), and metered Jev auto-revisions.
- **Slice 11 (`feat(hq)`):** Upgrade `hq/memory.py` and `hq/storage.py` with scoped (`global` | `project:<slug>` | `session:<id>`), review-gated (`approved` | `pending`), expiring (`episodic` +30d) memories; fingerprint + Jaccard deduplication; word-boundary IDF-weighted recall; `3200`-char context budget; and zero-LLM episodic summary proposals.
- **Slice 12 (`feat(web)`):** Add **Pending Agent Memory Proposals** 1-click Approve/Dismiss review banner in `BrainHubView.tsx`, hydrate live `SKILL.md` & `LESSONS.md` content into `EmployeeDossierPanel.tsx`, and surface `HR-01` health scorecards + 1–4 bullet upgrade cards inside the Executive Suite dossier.

---

## Milestone 4 — CEO + HR Supervisor Orchestration, Dynamic Replanning & Evals/Deploy (Slices 13–16)

- **Slice 13 (`feat(hq)`):** Build `hq/supervisor.py` (deterministic 0-LLM single-specialist fast path + CEO/HR 1–4 bullet pre-launch brief + cycle-free 1–2 wave DAG delegation + Bounded-Autonomy pause/resume without repeating completed waves + inter-room highway packets) and wire into `api.py` and `ChatView.tsx`.
- **Slice 14 (`feat(hq)`):** Upgrade `hq/goals.py`, `hq/company.py`, and `hq/blueprint_pipeline.py` with dynamic `replan_failed_step` (`Mr. Alpha-1`), full Standing Orders/Memory/MCP/budget/usage injection across all rooms, live HQ Floorplan sync, and guaranteed `activeCount == 0` cleanup.
- **Slice 15 (`test(evals)`):** Build automated `agent-evaluation` & red-team regression suite (`tests/test_agent_evals.py`) covering prompt-injection fencing, Standing-Order breach rejection, secret redaction, unauthorized tool rejection, duplicate mutation prevention, budget cap halts, and skill-vetting rejections.
- **Slice 16 (`chore(release)`):** Full responsive desktop/mobile visual audit (`1440×900` Light/Dark, `390×844` Dark), final whole-branch code review, merge to `main`, push to GitHub, and deploy to Google Cloud Run with live endpoint verification.
