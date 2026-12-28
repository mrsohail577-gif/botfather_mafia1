# Botfather Mafia — Live Company HQ Floorplan & Two-Lane Agent Highway Design Spec

**Date:** 2026-12-28  
**Owner:** Founder (`mr.sohail577@gmail.com`)  
**Interactive Prototype:** `hq_company_floorplan_mockup.html` (in session artifacts)

---

## 1. Intent & Why

Botfather Mafia is an agentic personal company, not a generic single-thread chatbot. When the Founder speaks or types an order, they are directing a **CEO (`Botfather`)** who runs a structured organization of rooms, teams, and named specialist employees (`Mr. Alpha-1`, `Eng-01`, `Ops-01`, `Intel-01`, `Jev-01`, plus custom hires).

Right now, live telemetry only exposes three flat status rows (`orchestrator`, `worker`, `jev`) without showing **room hierarchy, chain of command, peer collaboration, or directional packet flow**. The Founder needs an on-demand, live architectural map of their company where:
1. Every department sits in a clear **room** wired into the command hierarchy (**who controls whom** and **who reports to whom**).
2. Wires between rooms and agents act like **two-lane live highways** carrying **green dots** (orders, successful tool/task handoffs, Jev `PASS` sign-offs) and **red dots** (errors, Spend Shield blocks, approval gates, Jev `FAIL` revision loops) in both directions.
3. Clicking any room or named employee opens their **Employee Dossier** showing their callsign, team, reporting line, collaborating peers, assigned model socket, equipped skills/tools, core responsibility, live active task, and target KPI — plus direct **Hire / Rename / Steer / Pause / Model-Swap** controls.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Compact Live Highway Strip in `Command` Chat:** One quiet, high-signal 44px strip directly inside `Command` chat showing live room activity (`Founder → CEO ⇄ Active Rooms`), green/red packet counters, and a 1-click **Expand HQ Map** trigger.
- **Full-Screen Blueprint Floorplan Modal:** Architectural 6-room company layout wired with bidirectional two-lane SVG highways and GPU-composited packet animations (`offset-path` + `opacity`, zero layout thrashing).
- **Named Team Roster & In-Room Hiring:** Every built-in socket and virtual operator gets a human callsign (`Mr. Alpha-1`, `Eng-01`, `Ops-01`, `MCP-01`, `Intel-01`, `Strat-01`, `Voice-01`, `Jev-01`), and any room supports **`+ Hire Agent`** to spawn/persist additional named employees (`Eng-02`, `Mr. Alpha-2`, etc.) backed by Firestore `sockets`.
- **Real Backend Packet Bus + Rehearsal Mode:** Bounded thread-safe ring buffer (`60` recent directional packets per owner) fed by actual chat orders, multi-agent company missions, Blueprint Factory steps, routine runs, and Jev audits — plus a zero-API-cost **Rehearse Traffic** trigger so the Founder can test green/red highway flows anytime.
- **Click-to-Inspect Employee Dossier:** Complete per-agent inspector with reporting line, active collaborators, equipped skills/tools, responsibility mandate, current task, editable target KPI, filtered in/out packet log, inline model swap, and Pause/Resume/Steer controls.

### Non-Goals
- Rewriting the underlying 4-area top navigation (`Command` · `Missions` · `Brain` · `Vault`) — the 4-area calm shell stays intact.
- Introducing heavy graph/3D dependencies (`three.js`, `cytoscape`, `reactflow`) that bloat the bundle or degrade Android WebView FPS.

### Anti-Goals (Failure Even If Technically Working)
- **Fake random noise:** Dots moving randomly when the company is completely idle (outside explicit user-triggered Rehearsal mode). Idle state must look calm and honest; active and rehearsal states animate real packet lanes.
- **Color-only status encoding:** Relying solely on red vs. green circles without dashed vs. solid lane styling and text badges (`PASS`, `TASK`, `REV`, `HOLD`).
- **Dark/Light contrast regressions or mobile clipping:** Every surface must honor existing Pure White (`light`) and Pure Carbon (`dark`) CSS variables (`var(--canvas)`, `var(--surface)`, `var(--ink-strong)`, `var(--hairline-strong)`) and provide a clean stacked Room & Roster view on `< 768px` phones.

---

## 3. Selected Approaches (Confirmed by Founder)

| Decision | Options Considered | Chosen Approach & Rationale |
| :--- | :--- | :--- |
| **Visual Topology** | 1. **Blueprint Floorplan Rooms + Two-Lane SVG Highway** *(Picked)*<br>2. Freeform n8n infinite draggable node canvas<br>3. 2.5D Isometric 3D office floor | **Option 1:** Preserves true "room-by-room company headquarters" hierarchy (`Founder → CEO → Department Rooms → Employees`), stays razor-sharp in light/dark themes, uses zero external libraries, and runs at 60fps on desktop and Android. |
| **Workspace Placement & Roster** | 1. **Compact Live Highway Strip in Command Chat + 1-Click Full-Screen HQ Map with `+ Hire Agent`** *(Picked)*<br>2. Split-screen dual pane (40% chat / 60% map)<br>3. Separate 5th top-bar tab | **Option 1:** Keeps everyday CEO conversation clean and distraction-free while keeping live company traffic 1 click away (both from the Command strip and the top-bar `Live` pill). |

---

## 4. Company Room & Hierarchy Topology

```mermaid
flowchart TD
    F["FOUNDER · You (Owner)"] <-->|"Orders (Green) / Final Reports"| CEO["EXECUTIVE SUITE<br/>CEO · Botfather"]

    CEO <-->|"Blueprints & Specs"| PLAN["PLANNING ROOM · Team Architecture<br/>Mr. Alpha-1 (Architect) · Arch-02 (Enhancer)"]
    CEO <-->|"Build Tasks & Tool Runs"| ENG["ENGINEERING FLOOR · Team Engineering<br/>Eng-01 (Lead Coder) + Custom Hires"]
    CEO <-->|"Schedules & Webhooks"| OPS["PRODUCTION WORKSHOP · Team Operations<br/>Ops-01 (Cron Line) · MCP-01 (Connectors) · Voice-01"]
    CEO <-->|"Live Web & Strategy"| RES["INTELLIGENCE LAB · Team Research<br/>Intel-01 (Web Scout) · Strat-01 (Strategist)"]

    PLAN -->|"Milestone Handoff (Green)"| ENG
    RES -->|"Verified Evidence (Green)"| ENG
    ENG -->|"Deliverables for Audit (Green)"| JEV["AUDIT CHAMBER · Team Quality<br/>Jev-01 (4-Axis Judge)"]
    JEV -.->|"VERDICT: FAIL / Auto-Revise (RED)"| ENG
    JEV -->|"VERDICT: PASS / Rubric Score (Green)"| CEO
```

---

## 5. Constraints & Craft Rules (From Workspace Skills)

- **Single-User Security Lock:** Every new or updated endpoint (`/api/agents/live`, `/api/agents/rehearse`, `/api/sockets`) remains strictly protected by `Depends(get_current_user)` (`mr.sohail577@gmail.com` only).
- **Motion Performance (`fixing-motion-performance`):**
  - Moving packet dots MUST use GPU-composited CSS `offset-path` + `opacity` (or SVG `transform`), never `top`/`left`/`width` layout mutations.
  - Respect `@media (prefers-reduced-motion: reduce)` and provide an explicit **Pause / Resume Traffic** button.
  - Poll `/api/agents/live` (2.5s interval) **only** while an execution is in flight or the Full-Screen HQ Map is open, and pause polling when `document.visibilityState === 'hidden'`.
- **Accessibility & Responsive Floor (`ui-ux-pro-max` & `impeccable`):**
  - Every employee desk node is a native `<button>` with keyboard focus ring, status label, and `aria-pressed` selection state.
  - Below `820px` (mobile/Android), offer a seamless toggle between **Pan Floorplan** and **Room-by-Room Roster List** so every employee dossier and `+ Hire Agent` action meets `>= 44px` touch target guidelines with zero horizontal page overflow.
