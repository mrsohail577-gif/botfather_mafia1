# Live Company HQ Floorplan & Two-Lane Agent Highway Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an expandable room-by-room Company HQ Floorplan & Two-Lane Live Highway interface (paired with a compact live strip inside Command chat) so the Founder can watch bidirectional green/red communication between CEO Botfather, 5 department rooms, and named team employees (`Mr. Alpha-1`, `Eng-01`, `Ops-01`, `Intel-01`, `Jev-01`, plus custom hires), and click any employee to inspect or edit their skills, reporting hierarchy, live task, and target KPI.

**Architecture:** We extend `ModelSocket` normalization in `hq/company.py` with backward-compatible organization metadata (`callsign`, `roomId`, `reportsTo`, `targetGoal`) and add `hq/org_map.py` to manage the 6 canonical HQ rooms, two-lane wire topology, and a thread-safe per-owner ring buffer of directional `HighwayPacket` events (`green` vs `red`). `api.py` emits real packets across chat execution, multi-agent missions, Blueprint Factory builds, routines, and Jev audits, exposing the enriched `companyMap` via `/api/bootstrap` and `/api/agents/live` (plus `/api/agents/rehearse` for zero-cost traffic rehearsal). On the frontend, `ChatView` renders a 44px `CompactHighwayStrip` that expands into `CompanyFloorplanModal` (two-lane GPU `offset-path` SVG wires + semantic room/desk buttons + `EmployeeDossierPanel` + per-room `+ Hire Agent`).

**Architecture Diagram:**

```mermaid
graph TD
    subgraph "Backend Telemetry & Org Engine"
        SOC["hq/company.py<br/>normalize_socket_item()"] --> ORG["hq/org_map.py<br/>COMPANY_ROOMS + Packet Ring Buffer"]
        API["api.py<br/>chat / missions / blueprints / routines / jev"] -->|"record_highway_packet(green/red)"| ORG
        ORG --> LIVE["GET /api/agents/live & /api/bootstrap<br/>POST /api/agents/rehearse"]
    end

    subgraph "Frontend 4-Area Shell (React + TypeScript)"
        LIVE --> APP["web/src/App.tsx<br/>Visibility-aware 2.5s live sync"]
        APP --> STRIP["CompactHighwayStrip.tsx<br/>Inside Command Chat"]
        APP --> MODAL["CompanyFloorplanModal.tsx<br/>6 Rooms + Two-Lane SVG Highway"]
        STRIP -->|"1-Click Expand"| MODAL
        MODAL --> DOSSIER["EmployeeDossierPanel.tsx<br/>Skills · Task · Target · Model · Steer"]
        MODAL -->|"+ Hire Agent (POST /api/sockets)"| API
    end
```

**Tech Stack:** Python 3.12+, FastAPI, Firestore (`HQStore`), React 18, TypeScript, Vite, Lucide Icons, Pure CSS GPU `offset-path` + SVG vector highways (zero new npm runtime dependencies).

**Spec:** [2026-12-28-live-company-hq-floorplan-design.md](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/docs/superpowers/specs/2026-12-28-live-company-hq-floorplan-design.md)

## Global Constraints

- Strict single-user auth (`mr.sohail577@gmail.com` via `Depends(get_current_user)`) on every `/api/agents/*` and `/api/sockets*` route; unauthenticated calls MUST return HTTP `401`.
- Zero new third-party npm graph or 3D packages; bundle must compile cleanly with `npm --prefix web run build` (`tsc --noEmit && vite build`).
- Backward compatibility with existing Firestore `sockets` documents that lack `callsign`, `roomId`, `reportsTo`, or `targetGoal` fields.
- Packet buffer bounded to `MAX_HIGHWAY_PACKETS = 60` per `owner_id` (thread-safe `deque(maxlen=60)`) so memory never grows unbounded on Cloud Run (`1Gi` limit).
- Moving highway dots MUST animate exclusively via GPU-composited `offset-path` / `offset-distance` and `opacity` (never `top`/`left`/`width`), honor `@media (prefers-reduced-motion: reduce)`, and never encode red vs. green by color alone (pair with solid vs. dashed lanes + text badges `OK`/`PASS` vs `REV`/`ALERT`).
- Keep the 4 top-level navigation tabs (`Command` · `Missions` · `Brain` · `Vault`) intact.

## Review Focus

1. **Legacy Firestore sockets missing new org fields:** Existing saved sockets in `botfather-mafia-db` have no `callsign`, `roomId`, `reportsTo`, or `targetGoal`; `normalize_socket_item()` must synthesize deterministic defaults (`Mr. Alpha-1` for `planner`, `Eng-01` for `coder`, `Intel-01` for `researcher`, `Strat-01` for `strategist`, `Voice-01` for `voice`, `Jev-01` for `jev`, and `Custom-01` / room inferred from `category` for custom hires) without erroring. *(Pinned in Task 1 test)*
2. **Invalid or unknown `roomId` / self-reporting cycles on custom agent hire:** Submitting an unknown `roomId` or `reportsTo == id` when hiring/editing an employee must fall back cleanly to `"engineering"` (or category-matched room) and `"ceo"` instead of creating orphaned invisible nodes on the floorplan. *(Pinned in Task 1 test)*
3. **Packet ring-buffer overflow & cross-owner isolation:** Emitting >60 rapid tool/mission packets must evict oldest entries cleanly (`maxlen=60`) and never leak packets across distinct `owner_id` keys. *(Pinned in Task 1 test)*
4. **Unauthenticated access to live floorplan & rehearsal endpoints:** `GET /api/agents/live` and `POST /api/agents/rehearse` must reject unauthenticated callers with HTTP `401`. *(Pinned in Task 2 test)*
5. **Idle company showing misleading perpetual traffic or background tab polling drain:** Highway packet dots must only actively stream along edges that have recent packets (within active run / rehearsal window, e.g., last 45s or active phase), and `App.tsx` polling must pause when `document.visibilityState === 'hidden'` and when neither an agent is active nor the HQ Map modal is open. *(Pinned in Task 3 & Task 4)*

---

### Task 1: Company Rooms, Employee Callsigns & Highway Packet Bus

**Files:**
- Create: [hq/org_map.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/hq/org_map.py)
- Modify: [hq/company.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/hq/company.py)
- Test: [tests/test_hq.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/tests/test_hq.py)

**Interfaces:**
- Consumes: `DEFAULT_SOCKETS`, `normalize_socket_item`, `normalize_sockets` in [hq/company.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/hq/company.py)
- Produces:
  - Extended socket dict keys in `normalize_socket_item()`: `callsign: str`, `roomId: str` (`"executive" | "planning" | "engineering" | "workshop" | "research" | "audit"`), `reportsTo: str`, `targetGoal: str`
  - In `hq/org_map.py`:
    - `VALID_ROOM_IDS: tuple[str, ...]`
    - `COMPANY_ROOMS: list[dict[str, Any]]`
    - `HIGHWAY_EDGES: list[dict[str, Any]]`
    - `record_highway_packet(owner_id: str, *, from_node: str, to_node: str, lane: str, kind: str, label: str, detail: str = "") -> dict[str, Any]`
    - `list_highway_packets(owner_id: str, limit: int = 36) -> list[dict[str, Any]]`
    - `clear_highway_packets(owner_id: str) -> None`
    - `emit_rehearsal_traffic(owner_id: str, scenario: str = "full_cycle") -> list[dict[str, Any]]`
    - `build_company_map_snapshot(owner_id: str, *, sockets: list[dict[str, Any]], live_agents: list[dict[str, Any]], automations: list[dict[str, Any]] | None = None, mcp_servers: list[dict[str, Any]] | None = None) -> dict[str, Any]`

- [ ] **Step 1: Write the failing unit tests in [tests/test_hq.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/tests/test_hq.py)**

Add `test_company_org_map_callsigns_and_packet_bus` to `HQCoreTests`:
```python
    def test_company_org_map_callsigns_and_packet_bus(self) -> None:
        from hq.company import normalize_sockets
        from hq.org_map import (
            MAX_HIGHWAY_PACKETS,
            build_company_map_snapshot,
            clear_highway_packets,
            emit_rehearsal_traffic,
            list_highway_packets,
            record_highway_packet,
        )

        # Legacy sockets without callsign/roomId/reportsTo/targetGoal get deterministic defaults
        sockets = normalize_sockets([
            {"id": "planner", "name": "Planner Socket"},
            {"id": "eng_2", "name": "Frontend Specialist", "category": "coding", "roomId": "invalid_room", "reportsTo": "eng_2"},
        ])
        by_id = {s["id"]: s for s in sockets}
        self.assertEqual(by_id["planner"]["callsign"], "Mr. Alpha-1")
        self.assertEqual(by_id["planner"]["roomId"], "planning")
        self.assertEqual(by_id["coder"]["callsign"], "Eng-01")
        self.assertEqual(by_id["jev"]["callsign"], "Jev-01")
        self.assertEqual(by_id["jev"]["roomId"], "audit")
        # Invalid roomId falls back via category ('coding' -> 'engineering'); self-reporting cycle resets to 'ceo'
        self.assertEqual(by_id["eng_2"]["roomId"], "engineering")
        self.assertEqual(by_id["eng_2"]["reportsTo"], "ceo")
        self.assertTrue(len(by_id["eng_2"]["targetGoal"]) > 0)

        # Bounded packet bus + strict per-owner isolation
        clear_highway_packets("owner-a")
        clear_highway_packets("owner-b")
        for idx in range(MAX_HIGHWAY_PACKETS + 15):
            record_highway_packet(
                "owner-a",
                from_node="ceo",
                to_node="coder",
                lane="green" if idx % 2 == 0 else "red",
                kind="delegate",
                label=f"Packet {idx}",
            )
        packets_a = list_highway_packets("owner-a", limit=100)
        self.assertEqual(len(packets_a), MAX_HIGHWAY_PACKETS)
        self.assertEqual(list_highway_packets("owner-b"), [])

        # Rehearsal scenarios + snapshot assembly
        clear_highway_packets("owner-a")
        emit_rehearsal_traffic("owner-a", scenario="jev_revision")
        snap = build_company_map_snapshot(
            "owner-a",
            sockets=sockets,
            live_agents=[{"id": "orchestrator", "phase": "running", "progress": 60, "summary": "Coordinating build", "model": "DeepSeek Flash (V4.1)", "paused": False, "updatedAt": "12:00:00"}],
            automations=[{"id": "a1", "name": "Morning Brief", "enabled": True}],
            mcp_servers=[{"id": "m1", "name": "n8n MCP", "enabled": True, "tools": [{"name": "ping"}]}],
        )
        self.assertEqual(len(snap["rooms"]), 6)
        self.assertGreater(snap["redCount"], 0)
        self.assertGreater(snap["greenCount"], 0)
        emp_ids = {e["id"] for e in snap["employees"]}
        for expected_id in ("ceo", "planner", "coder", "eng_2", "ops_cron", "ops_mcp", "jev"):
            self.assertIn(expected_id, emp_ids)
```

- [ ] **Step 2: Run unit tests to verify the new test fails**

Run: `python3 -m unittest tests.test_hq.HQCoreTests.test_company_org_map_callsigns_and_packet_bus -v`  
Expected: `FAIL` / `ModuleNotFoundError: No module named 'hq.org_map'`.

- [ ] **Step 3: Implement org metadata in [hq/company.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/hq/company.py) and create [hq/org_map.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/hq/org_map.py)**

In [hq/company.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/hq/company.py):
- Add default `callsign`, `roomId`, `reportsTo`, and `targetGoal` to each entry in `DEFAULT_SOCKETS`:
  - `planner` → `callsign="Mr. Alpha-1"`, `roomId="planning"`, `reportsTo="ceo"`, `targetGoal="Deliver unambiguous architecture & milestone contracts with zero circular dependencies."`
  - `coder` → `callsign="Eng-01"`, `roomId="engineering"`, `reportsTo="ceo"`, `targetGoal="Ship clean, sandbox-tested production code passing Jev >= 9.0/10."`
  - `researcher` → `callsign="Intel-01"`, `roomId="research"`, `reportsTo="ceo"`, `targetGoal="Back every technical or market claim with verified primary sources."`
  - `strategist` → `callsign="Strat-01"`, `roomId="research"`, `reportsTo="ceo"`, `targetGoal="Produce decisive executive briefs with concrete next actions."`
  - `voice` → `callsign="Voice-01"`, `roomId="workshop"`, `reportsTo="ceo"`, `targetGoal="Respond naturally in 2-5 crisp spoken sentences with zero markdown noise."`
  - `jev` → `callsign="Jev-01"`, `roomId="audit"`, `reportsTo="founder"`, `targetGoal="Audit every deliverable on 4 axes and return red revision packets below 8.0/10."`
- Update `normalize_socket_item()` to validate `roomId` against `("planning", "engineering", "workshop", "research", "audit")` (inferring from `category` when missing/invalid: `planning -> planning`, `coding -> engineering`, `research|strategy -> research`, `voice -> workshop`, `judge -> audit`, `custom -> engineering`), sanitize `callsign` (max 40 chars, defaulting to `base["callsign"]` or title-cased `sid`), reset `reportsTo` to `"ceo"` if empty or equal to `sid`, and preserve `targetGoal` (max 300 chars, with role-appropriate fallback).

In [hq/org_map.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/hq/org_map.py):
- Define the 6 `COMPANY_ROOMS` (`executive`, `planning`, `engineering`, `workshop`, `research`, `audit`) with `id`, `name`, `teamName`, `subtitle`, and `order`.
- Define `HIGHWAY_EDGES` connecting `founder <-> ceo`, `ceo <-> planning`, `ceo <-> engineering`, `ceo <-> workshop`, `ceo <-> research`, `planning -> engineering`, `research -> engineering`, `engineering <-> audit`, and `audit -> ceo`.
- Implement thread-safe `_PACKET_LOCK`, `_PACKETS: dict[str, deque[dict[str, Any]]]` (`MAX_HIGHWAY_PACKETS = 60`), `record_highway_packet` (storing monotonic `epochSec` + formatted `timestamp` so `activeEdges` filters packets within the last `45s`), `list_highway_packets`, `clear_highway_packets`, `emit_rehearsal_traffic` (supporting `"full_cycle"` and `"jev_revision"`), and `build_company_map_snapshot` (combining `ceo`, normalized `sockets`, and virtual workshop operators `ops_cron` (`Ops-01`) + `ops_mcp` (`MCP-01`) hydrated with live phase/task/progress, `collaborators`, `recentPackets`, `activeEdges`, `greenCount`, and `redCount`).

- [ ] **Step 4: Run unit tests to verify Task 1 passes**

Run: `python3 -m unittest discover -s tests -v`  
Expected: `OK` (all 15 tests pass).

- [ ] **Step 5: Commit Task 1**

```bash
git add hq/org_map.py hq/company.py tests/test_hq.py
git commit -m "feat(hq): add room-by-room company org map, employee callsigns, and highway packet bus"
```

---

### Task 2: Live Packet Telemetry Wiring & Rehearsal API in `api.py`

**Files:**
- Modify: [api.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/api.py)
- Test: [tests/test_hq.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/tests/test_hq.py)

**Interfaces:**
- Consumes: `record_highway_packet`, `emit_rehearsal_traffic`, `build_company_map_snapshot` from [hq/org_map.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/hq/org_map.py)
- Produces:
  - Extended `SocketUpsertBody` in [api.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/api.py#L277-L288): `callsign: str = ""`, `roomId: str = ""`, `reportsTo: str = "ceo"`, `targetGoal: str = ""`
  - Extended `_build_live_summary(owner_id: str, store: HQStore | None = None) -> dict[str, Any]` including `"companyMap": dict[str, Any]`
  - `class RehearseTrafficBody(BaseModel): scenario: str = Field(default="full_cycle", pattern="^(full_cycle|jev_revision)$")`
  - `POST /api/agents/rehearse` returning updated `_build_live_summary(user.uid, store)`
  - Automatic `record_highway_packet(...)` emissions across `/api/chat/execute`, `/api/chat/approve`, `/api/missions/launch`, `/api/blueprints/factory`, `/api/blueprints/{goal_id}/build`, and `/api/automations/{auto_id}/run`

- [ ] **Step 1: Write failing API auth & live-summary contract test in [tests/test_hq.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/tests/test_hq.py)**

Extend `test_api_health_and_auth_enforcement` (or add `test_live_company_map_api_and_rehearsal_auth`) in [tests/test_hq.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/tests/test_hq.py):
```python
    def test_live_company_map_api_and_rehearsal_auth(self) -> None:
        from fastapi.testclient import TestClient
        import api
        from hq.org_map import clear_highway_packets, record_highway_packet

        client = TestClient(api.app)
        self.assertEqual(client.post("/api/agents/rehearse", json={"scenario": "full_cycle"}).status_code, 401)

        clear_highway_packets("test-owner-map")
        record_highway_packet(
            "test-owner-map",
            from_node="jev",
            to_node="coder",
            lane="red",
            kind="jev_fail",
            label="Contrast fix needed",
        )
        snap = api._build_live_summary("test-owner-map")
        self.assertIn("companyMap", snap)
        self.assertEqual(len(snap["companyMap"]["rooms"]), 6)
        self.assertGreaterEqual(snap["companyMap"]["redCount"], 1)
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `python3 -m unittest tests.test_hq.HQCoreTests.test_live_company_map_api_and_rehearsal_auth -v`  
Expected: `FAIL` (`404` on `/api/agents/rehearse` and `companyMap` missing from `_build_live_summary`).

- [ ] **Step 3: Wire `companyMap`, `POST /api/agents/rehearse`, and execution packet hooks in [api.py](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/api.py)**

- Extend `SocketUpsertBody` with `callsign`, `roomId`, `reportsTo`, `targetGoal`.
- Cache the owner's last loaded `sockets`, `automations`, and `mcp_servers` lightweight metadata in memory per `owner_id` whenever `/api/bootstrap`, `/api/sockets*`, `/api/automations*`, or `/api/mcp*` runs so `GET /api/agents/live` builds `companyMap` in `< 2ms` without hitting Firestore on every 2.5s poll!
- Emit `record_highway_packet`:
  - On chat execute start: `founder -> ceo` (`green`, `"order"`), `ceo -> <target_socket_or_coder>` (`green`, `"delegate"`).
  - On Spend Shield block (`402`) or pending approval: `<worker> -> ceo` (`red`, `"budget_block"` or `"approval"`).
  - On each Jev audit in `outcome.jev_audits`: `<worker> -> jev` (`green`, `"handoff"`), and either `jev -> <worker>` (`red`, `"jev_fail"`) on `FAIL` or `jev -> ceo` (`green`, `"jev_pass"`) on `PASS`.
  - On completion: `ceo -> founder` (`green`, `"report"`).
  - Mirror packet emission inside `/api/missions/launch` (`on_socket_status` hook), `/api/blueprints/factory`, `/api/blueprints/{goal_id}/build`, and `/api/automations/{auto_id}/run`.
  - Update `/api/agents/{agent_id}/control` so `agent_id` accepts both core IDs (`orchestrator`, `worker`, `jev`) and any socket/employee ID (`planner`, `coder`, `eng_2`, etc.), recording a `founder -> <agent_id>` steering packet on `steer` / `pause` / `resume`.
- Add `@app.post("/api/agents/rehearse")` calling `emit_rehearsal_traffic(user.uid, body.scenario)` and returning `_build_live_summary(user.uid)`.

- [ ] **Step 4: Run unit tests to verify Task 2 passes**

Run: `python3 -m unittest discover -s tests -v`  
Expected: `OK` (all 16 tests pass).

- [ ] **Step 5: Commit Task 2**

```bash
git add api.py tests/test_hq.py
git commit -m "feat(api): wire real-time highway packets across executions and add traffic rehearsal endpoint"
```

---

### Task 3: Frontend Types, GPU Highway Styles & Compact Live Highway Strip

**Files:**
- Modify: [web/src/types.ts](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/types.ts)
- Modify: [web/src/styles/command-center.css](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/styles/command-center.css)
- Create: [web/src/components/CompactHighwayStrip.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/CompactHighwayStrip.tsx)
- Modify: [web/src/components/ChatView.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/ChatView.tsx)

**Interfaces:**
- Consumes: `companyMap` inside `LiveAgentSnapshot` from Task 2
- Produces:
  - In [web/src/types.ts](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/types.ts):
    - Optional `callsign?: string`, `roomId?: string`, `reportsTo?: string`, `targetGoal?: string` on `ModelSocket`
    - `CompanyRoom`, `CompanyEmployee`, `HighwayEdge`, `HighwayPacket`, `ActiveHighwayEdge`, `CompanyMapSnapshot` interfaces
    - `companyMap?: CompanyMapSnapshot` on `LiveAgentSnapshot`
  - `CompactHighwayStrip` component (`props: { liveAgents: LiveAgentSnapshot; onExpandMap: (focusEmployeeId?: string) => void }`) rendered inside `ChatView` right beneath `.bm-chat-meta-row`
  - New optional `liveAgents?: LiveAgentSnapshot` and `onExpandCompanyMap?: (focusEmployeeId?: string) => void` props on `ChatView`

- [ ] **Step 1: Add TypeScript types in [web/src/types.ts](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/types.ts) and GPU highway CSS in [web/src/styles/command-center.css](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/styles/command-center.css)**

- Define `CompanyRoom`, `CompanyEmployee`, `HighwayEdge`, `HighwayPacket`, `ActiveHighwayEdge`, and `CompanyMapSnapshot` in [web/src/types.ts](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/types.ts).
- Add CSS rules in [web/src/styles/command-center.css](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/styles/command-center.css) for:
  - `.cc-highway-strip` (single-elevation hairline strip with inline mini lane badges, green/red packet counters, clickable active employee chips, and `Expand HQ Map` button).
  - `.cc-hq-backdrop`, `.cc-hq-modal`, `.cc-hq-grid`, `.cc-hq-stage`, `.cc-room-box`, `.cc-employee-desk`, `.cc-dossier-card`.
  - `.cc-highway-dot` keyframes (`ccPacketForward`, `ccPacketReverse`) animating `offset-distance` + `opacity` only (`will-change: offset-distance, opacity`), `.cc-paused .cc-highway-dot { animation-play-state: paused !important; }`, and `@media (prefers-reduced-motion: reduce)` static midpoint indicators.

- [ ] **Step 2: Create [web/src/components/CompactHighwayStrip.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/CompactHighwayStrip.tsx) and mount in [web/src/components/ChatView.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/ChatView.tsx)**

- `CompactHighwayStrip` displays:
  - Chain summary: `Founder → CEO Botfather` + active employee callsign pills (e.g., `Mr. Alpha-1`, `Eng-01`, `Jev-01`); clicking a pill opens the HQ Map pre-focused on that employee's dossier.
  - Packet counters: Green pill (`N OK`) and, whenever `redCount > 0`, high-contrast Red alert pill (`N REV/ALERT` with dashed border).
  - Right-aligned **`Expand HQ Map`** button (`min-height: 36px` desktop / `44px` mobile).
- Pass `liveAgents` and `onExpandCompanyMap` into `ChatView` (keeping defaults backward-compatible so existing callers compile cleanly).

- [ ] **Step 3: Run TypeScript typecheck to verify Task 3 compiles with zero errors**

Run: `npm --prefix web exec tsc -- --noEmit`  
Expected: Exit code `0` with zero diagnostics.

- [ ] **Step 4: Commit Task 3**

```bash
git add web/src/types.ts web/src/styles/command-center.css web/src/components/CompactHighwayStrip.tsx web/src/components/ChatView.tsx
git commit -m "feat(web): add CompactHighwayStrip in Command chat and GPU-composited highway CSS"
```

---

### Task 4: Full-Screen Blueprint HQ Floorplan, Employee Dossier & In-Room Hiring

**Files:**
- Create: [web/src/components/EmployeeDossierPanel.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/EmployeeDossierPanel.tsx)
- Create: [web/src/components/CompanyFloorplanModal.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/CompanyFloorplanModal.tsx)
- Modify: [web/src/components/LiveInspectorDrawer.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/LiveInspectorDrawer.tsx)
- Modify: [web/src/App.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/App.tsx)

**Interfaces:**
- Consumes: `CompanyMapSnapshot`, `CompanyEmployee`, `ModelSocket` from `web/src/types.ts`; `POST /api/sockets`, `PUT /api/sockets/{id}`, `DELETE /api/sockets/{id}`, `POST /api/agents/{id}/control`, `POST /api/agents/rehearse`, `GET /api/agents/live`
- Produces:
  - `EmployeeDossierPanel` (`props: { token: string; employee: CompanyEmployee; allEmployees: CompanyEmployee[]; models: string[]; skills: Skill[]; packets: HighwayPacket[]; onSocketsChange: (s: ModelSocket[]) => void; onLiveUpdate: (snap: LiveAgentSnapshot) => void; onUseInChat: (socketId: string) => void }`)
  - `CompanyFloorplanModal` (`props: { open: boolean; token: string; liveAgents: LiveAgentSnapshot; sockets: ModelSocket[]; models: string[]; skills: Skill[]; initialEmployeeId?: string; onClose: () => void; onSocketsChange: (s: ModelSocket[]) => void; onLiveUpdate: (snap: LiveAgentSnapshot) => void; onUseInChat: (socketId: string) => void }`)

- [ ] **Step 1: Build [web/src/components/EmployeeDossierPanel.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/EmployeeDossierPanel.tsx)**

Render the selected employee's full operational dossier:
1. **Header & Status Badge:** Callsign (`Mr. Alpha-1`), role title, team/room label, and semantic phase badge (`WORKING`, `REVISING`, `PAUSED`, `READY`).
2. **Hierarchy & Peer Wiring:** **Reports To** (clickable to jump to supervisor), **Collaborating With** (clickable peer chips), and **Brain Socket** selector (inline `<select>` for `models`, saving immediately via `PUT /api/sockets/{socketId}` when editable).
3. **Responsibility, Live Task & Target KPI:**
   - Core responsibility summary (`mindset` excerpt, editable inline with `Save Profile`).
   - Highlighted **Current Live Task** card with progress bar (`0–100%`).
   - Editable **Target Goal / KPI** field saved back to the socket.
4. **Equipped Skills & Sandboxed Tools:** Visual chips for allowed tools (`workspace_write`, `python_exec`, `web_search`, `http_fetch`, `mcp:*`) and quick **`Talk Directly in Command`** button.
5. **Agent Highway Feed & Controls:** Filtered list of recent incoming/outgoing **Green** (`OK`/`PASS`) and **Red** (`REV`/`ALERT`) packets involving this agent, plus **Pause / Resume**, **Steer Note** input, and **Dismiss Employee** (for custom non-builtin hires via `DELETE /api/sockets/{id}`).

- [ ] **Step 2: Build [web/src/components/CompanyFloorplanModal.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/CompanyFloorplanModal.tsx)**

Implement the full-screen interactive HQ Map:
- **Top Control Bar:** Company headcount (`N Rooms · M Employees · K Working`), Green vs. Red packet legend + live counters, **`Rehearse Green Flow`** & **`Rehearse Red Jev Loop`** buttons (`POST /api/agents/rehearse`), **`Pause / Resume Motion`** toggle, Zoom (`85% / 100% / 115%`), mobile **`Floorplan | Room Roster`** view switcher, and `Esc` / Close button.
- **Architectural 6-Room SVG + DOM Stage:**
  - Top tier: `FOUNDER · You` wired down to `EXECUTIVE SUITE (CEO · Botfather)`.
  - Middle department tier: `PLANNING ROOM (Team Architecture)`, `ENGINEERING FLOOR (Team Engineering)`, `PRODUCTION WORKSHOP (Team Operations)`.
  - Lower support & quality tier: `INTELLIGENCE LAB (Team Research)` and `AUDIT CHAMBER (Team Quality · Jev-01)`.
  - **Two-Lane Bidirectional SVG Wires:** Solid paths for green outbound/approval lanes and dashed paths for red revision/alert return lanes. Active edges (from `companyMap.activeEdges`) render GPU `offset-path` moving green (`#10B981`) or red (`#F43F5E`) dots + concise mid-wire pill tags (`TASK`, `PASS`, `REV`) — remaining calm with zero fake dots when idle.
  - **Per-Room `+ Hire` Button:** Opens a compact inline form inside that room (`Callsign` e.g. `Eng-02`, `Role Title`, `Brain Model`, `Target Goal`, `Tools`) calling `POST /api/sockets` with `roomId` pre-filled and immediately placing the new employee desk in the room.
- **Responsive Mobile Roster View (`< 820px` default or toggled anytime):** Clean room-by-room cards with `>= 44px` employee buttons, live green/red lane indicators, and slide-up `EmployeeDossierPanel` so Android phones have zero horizontal page overflow.

- [ ] **Step 3: Wire `CompanyFloorplanModal` and visibility-aware live polling into [web/src/App.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/App.tsx) and [web/src/components/LiveInspectorDrawer.tsx](file:///home/antigravity/mrsohail577-gif/botfather_mafia1/web/src/components/LiveInspectorDrawer.tsx)**

- Add `hqMapOpen` and `focusedEmployeeId` state in `App.tsx`.
- Add a **`Open Full HQ Floorplan`** button inside `LiveInspectorDrawer.tsx` and wire `ChatView`'s `onExpandCompanyMap` directly to open `CompanyFloorplanModal`.
- Add a clean `useEffect` in `App.tsx` that polls `GET /api/agents/live` every `2500ms` **only** when `(hqMapOpen || liveAgents.activeCount > 0)` and `document.visibilityState === 'visible'`.

- [ ] **Step 4: Build production frontend bundle & run backend tests**

Run: `npm --prefix web run build && python3 -m unittest discover -s tests -v`  
Expected: `vite build` succeeds with `0` TypeScript errors and all Python unit tests return `OK`.

- [ ] **Step 5: Commit Task 4**

```bash
git add web/src/components/EmployeeDossierPanel.tsx web/src/components/CompanyFloorplanModal.tsx web/src/components/LiveInspectorDrawer.tsx web/src/App.tsx
git commit -m "feat(web): build interactive Company HQ Floorplan, two-lane packet highway, and Employee Dossier"
```

---

### Task 5: Live Browser Responsive & Light/Dark Verification + Cloud Run Deploy

**Files:**
- Verify: `web/dist/` (production Vite assets served by FastAPI `api.py`)

**Interfaces:**
- Consumes: Completed Tasks 1–4
- Produces: Verified desktop (`1440×900`) + mobile (`390×844`) UI in Light & Dark modes, pushed `main` branch, and live Cloud Run revision

- [ ] **Step 1: Launch local FastAPI preview server and verify via `browser` subagent**

Start daemon server: `PORT=8089 python3 -m uvicorn api:app --host 127.0.0.1 --port 8089`  
Verify in headless Chromium:
- Desktop `1440×900` Light & Dark modes: zero console/page errors, `scrollWidth <= innerWidth`, crisp readable contrast (`>= 4.5:1`).
- Mobile `390×844` Dark mode: zero horizontal overflow and accessible tap targets.
Stop daemon server cleanly after verification.

- [ ] **Step 2: Push to GitHub `main` and deploy to Google Cloud Run**

Run:
```bash
git push origin main
gcloud alpha run deploy botfather-mafia-hq --source=. --no-build --base-image=python313 --region=us-east1 --project="botfather-mafia-hq-2026" --billing-project="botfather-mafia-hq-2026" --allow-unauthenticated --max-instances=1 --memory=1Gi --set-env-vars="PYTHONPATH=./vendor:.,HQ_OWNER_EMAIL=mr.sohail577@gmail.com,FIRESTORE_DATABASE_ID=botfather-mafia-db" --update-secrets="VAULT_MASTER_KEY=botfather-vault-master-key:latest" --quiet
curl -sS https://botfather-mafia-hq-64113279694.us-east1.run.app/api/health
```
Expected: `{"status":"ok"}` and `401` on unauthenticated `/api/agents/rehearse`.
