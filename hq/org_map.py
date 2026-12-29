"""Room-by-Room Company HQ Floorplan, Employee Roster Hydration & Two-Lane Highway Packet Bus."""

from __future__ import annotations

import threading
import time
from collections import deque
from typing import Any

from hq.company import DEFAULT_SOCKETS, normalize_sockets

MAX_HIGHWAY_PACKETS = 60
ACTIVE_PACKET_WINDOW_SEC = 45.0

VALID_ROOM_IDS: tuple[str, ...] = (
    "executive",
    "planning",
    "engineering",
    "workshop",
    "research",
    "audit",
)

COMPANY_ROOMS: list[dict[str, Any]] = [
    {
        "id": "executive",
        "name": "Executive Suite",
        "teamName": "Team Command",
        "subtitle": "CEO Botfather & HR-01 — directs rooms, vets skills, enforces Spend Shield",
        "order": 1,
    },
    {
        "id": "planning",
        "name": "Planning Room",
        "teamName": "Team Architecture",
        "subtitle": "Blueprints, milestone breakdown, spec hardening",
        "order": 2,
    },
    {
        "id": "engineering",
        "name": "Engineering Floor",
        "teamName": "Team Engineering",
        "subtitle": "Code execution, workspace builders, sandbox test runners",
        "order": 3,
    },
    {
        "id": "workshop",
        "name": "Production Workshop",
        "teamName": "Team Operations",
        "subtitle": "Scheduled cron lines, webhooks, remote MCP rigs & voice",
        "order": 4,
    },
    {
        "id": "research",
        "name": "Intelligence Lab",
        "teamName": "Team Research & Strategy",
        "subtitle": "Live web verification, API evidence & executive strategy",
        "order": 5,
    },
    {
        "id": "audit",
        "name": "Audit Chamber",
        "teamName": "Team Quality",
        "subtitle": "4-axis Jev grading, green approvals & zero-tolerance BREACH gate",
        "order": 6,
    },
]

HIGHWAY_EDGES: list[dict[str, Any]] = [
    {"id": "founder-ceo", "fromRoom": "founder", "toRoom": "executive", "bidirectional": True},
    {"id": "ceo-planning", "fromRoom": "executive", "toRoom": "planning", "bidirectional": True},
    {"id": "ceo-engineering", "fromRoom": "executive", "toRoom": "engineering", "bidirectional": True},
    {"id": "ceo-workshop", "fromRoom": "executive", "toRoom": "workshop", "bidirectional": True},
    {"id": "ceo-research", "fromRoom": "executive", "toRoom": "research", "bidirectional": True},
    {"id": "planning-engineering", "fromRoom": "planning", "toRoom": "engineering", "bidirectional": False},
    {"id": "research-engineering", "fromRoom": "research", "toRoom": "engineering", "bidirectional": True},
    {"id": "engineering-audit", "fromRoom": "engineering", "toRoom": "audit", "bidirectional": True},
    {"id": "audit-ceo", "fromRoom": "audit", "toRoom": "executive", "bidirectional": False},
]

_PACKET_LOCK = threading.Lock()
_PACKET_SEQ: dict[str, int] = {}
_PACKETS: dict[str, deque[dict[str, Any]]] = {}

_MEETING_LOCK = threading.Lock()
_MEETINGS: dict[str, dict[str, Any]] = {}


def summon_to_meeting(
    owner_id: str,
    *,
    target_agent_id: str,
    target_callsign: str,
    target_name: str,
    target_role: str = "",
    include_hr: bool = True,
    include_ceo: bool = False,
    reason: str = "",
) -> dict[str, Any]:
    """Seat an employee in the Private Meeting Room (1-on-1 with Founder, optionally witnessed by HR-01/CEO)."""
    tid = str(target_agent_id or "ceo").strip()[:48]
    now_str = time.strftime("%H:%M:%S")
    session = {
        "active": True,
        "id": f"mtg-{int(time.time() * 1000)}",
        "targetAgentId": tid,
        "targetCallsign": str(target_callsign or tid).strip()[:48],
        "targetName": str(target_name or tid).strip()[:80],
        "targetRole": str(target_role or "").strip()[:120],
        "includeHr": bool(include_hr) if tid != "hr" else True,
        "includeCeo": bool(include_ceo) if tid != "ceo" else True,
        "reason": str(reason or "").strip()[:240],
        "startedAt": now_str,
        "transcript": [],
    }
    with _MEETING_LOCK:
        _MEETINGS[owner_id] = session
        return {**session, "transcript": list(session["transcript"])}


def append_meeting_turn(
    owner_id: str,
    *,
    speaker: str,
    callsign: str,
    text: str,
    hr_note: str = "",
) -> dict[str, Any] | None:
    """Append a spoken turn to the owner's active Private Meeting Room transcript (bounded to 40 turns)."""
    with _MEETING_LOCK:
        session = _MEETINGS.get(owner_id)
        if not session or not session.get("active"):
            return None
        turn = {
            "speaker": str(speaker or "founder").strip()[:32],
            "callsign": str(callsign or speaker).strip()[:48],
            "text": str(text or "").strip()[:2400],
            "hrNote": str(hr_note or "").strip()[:400],
            "timestamp": time.strftime("%H:%M:%S"),
        }
        transcript = session.setdefault("transcript", [])
        transcript.append(turn)
        if len(transcript) > 40:
            del transcript[:-40]
        return {**session, "transcript": [dict(t) for t in transcript]}


def get_meeting_state(owner_id: str) -> dict[str, Any] | None:
    """Return the active Private Meeting Room session for this owner, or None."""
    with _MEETING_LOCK:
        session = _MEETINGS.get(owner_id)
        if not session or not session.get("active"):
            return None
        return {**session, "transcript": [dict(t) for t in session.get("transcript") or []]}


def close_meeting(owner_id: str) -> dict[str, Any] | None:
    """Close and return the owner's active Private Meeting Room session."""
    with _MEETING_LOCK:
        session = _MEETINGS.pop(owner_id, None)
        if not session:
            return None
        closed = {**session, "active": False, "closedAt": time.strftime("%H:%M:%S")}
        closed["transcript"] = [dict(t) for t in session.get("transcript") or []]
        return closed


def clear_meeting_state(owner_id: str) -> None:
    """Reset any active meeting room state for an owner."""
    with _MEETING_LOCK:
        _MEETINGS.pop(owner_id, None)


def _infer_node_room(node_id: str, room_lookup: dict[str, str]) -> str:
    nid = str(node_id or "").strip().lower()
    if nid == "founder":
        return "founder"
    if nid in ("ceo", "orchestrator", "hr"):
        return "executive"
    if nid in room_lookup:
        return room_lookup[nid]
    if nid in ("planner", "planning"):
        return "planning"
    if nid in ("coder", "worker", "engineering"):
        return "engineering"
    if nid in ("ops_cron", "ops_mcp", "voice", "workshop"):
        return "workshop"
    if nid in ("researcher", "strategist", "research"):
        return "research"
    if nid in ("jev", "audit"):
        return "audit"
    return "engineering"


def record_highway_packet(
    owner_id: str,
    *,
    from_node: str,
    to_node: str,
    lane: str = "green",
    kind: str = "delegate",
    label: str,
    detail: str = "",
) -> dict[str, Any]:
    """Append a bounded directional highway telemetry packet for an owner."""
    clean_lane = "red" if str(lane).lower() == "red" else "green"
    now_mono = time.monotonic()
    ts_str = time.strftime("%H:%M:%S")
    with _PACKET_LOCK:
        seq = _PACKET_SEQ.get(owner_id, 0) + 1
        _PACKET_SEQ[owner_id] = seq
        buf = _PACKETS.get(owner_id)
        if buf is None:
            buf = deque(maxlen=MAX_HIGHWAY_PACKETS)
            _PACKETS[owner_id] = buf
        pkt = {
            "id": f"pkt-{seq}",
            "seq": seq,
            "fromNode": str(from_node or "ceo").strip()[:48],
            "toNode": str(to_node or "coder").strip()[:48],
            "lane": clean_lane,
            "kind": str(kind or "delegate").strip()[:32],
            "label": str(label or "Signal").strip()[:140],
            "detail": str(detail or "").strip()[:320],
            "timestamp": ts_str,
            "epochSec": round(now_mono, 3),
        }
        buf.append(pkt)
        return dict(pkt)


def list_highway_packets(owner_id: str, limit: int = 36) -> list[dict[str, Any]]:
    """Return newest-first highway packets for an owner without exposing across owners."""
    cap = max(1, min(MAX_HIGHWAY_PACKETS, int(limit)))
    with _PACKET_LOCK:
        buf = _PACKETS.get(owner_id)
        if not buf:
            return []
        items = list(buf)[-cap:]
    items.reverse()
    return [dict(p) for p in items]


def clear_highway_packets(owner_id: str) -> None:
    """Clear stored packets for a single owner (used by tests or reset)."""
    with _PACKET_LOCK:
        _PACKETS.pop(owner_id, None)
        _PACKET_SEQ.pop(owner_id, None)


def emit_rehearsal_traffic(owner_id: str, scenario: str = "full_cycle") -> list[dict[str, Any]]:
    """Emit a zero-API-cost realistic company traffic sequence so the Founder can inspect highway lanes."""
    emitted: list[dict[str, Any]] = []
    emitted.append(
        record_highway_packet(
            owner_id,
            from_node="founder",
            to_node="ceo",
            lane="green",
            kind="order",
            label="Founder directive received",
            detail="CEO Botfather decomposing mission across rooms.",
        )
    )
    emitted.append(
        record_highway_packet(
            owner_id,
            from_node="ceo",
            to_node="planner",
            lane="green",
            kind="delegate",
            label="Draft architecture & milestones",
            detail="Dispatched to Mr. Alpha-1 in Planning Room.",
        )
    )
    emitted.append(
        record_highway_packet(
            owner_id,
            from_node="planner",
            to_node="coder",
            lane="green",
            kind="handoff",
            label="Milestone spec -> Eng-01",
            detail="3 implementation steps handed to Engineering Floor.",
        )
    )
    emitted.append(
        record_highway_packet(
            owner_id,
            from_node="researcher",
            to_node="coder",
            lane="green",
            kind="handoff",
            label="Verified docs -> Eng-01",
            detail="Intel-01 supplied live API verification.",
        )
    )
    emitted.append(
        record_highway_packet(
            owner_id,
            from_node="coder",
            to_node="jev",
            lane="green",
            kind="handoff",
            label="Deliverable submitted for audit",
            detail="Engineering output sent to Jev-01 4-axis rubric check.",
        )
    )
    if scenario == "jev_revision":
        emitted.append(
            record_highway_packet(
                owner_id,
                from_node="jev",
                to_node="coder",
                lane="red",
                kind="jev_fail",
                label="VERDICT: FAIL -> Auto-Revise #1",
                detail="Jev-01 flagged edge-case validation; returning red revision packet to Eng-01.",
            )
        )
        emitted.append(
            record_highway_packet(
                owner_id,
                from_node="coder",
                to_node="ceo",
                lane="red",
                kind="alert",
                label="Revising flagged step",
                detail="Eng-01 applying Jev-01 revision fix before re-audit.",
            )
        )
    else:
        emitted.append(
            record_highway_packet(
                owner_id,
                from_node="jev",
                to_node="ceo",
                lane="green",
                kind="jev_pass",
                label="VERDICT: PASS (9.4/10 · Grade S)",
                detail="Jev-01 approved deliverable across Accuracy, Completeness, Clarity & Safety.",
            )
        )
        emitted.append(
            record_highway_packet(
                owner_id,
                from_node="ceo",
                to_node="ops_cron",
                lane="green",
                kind="delegate",
                label="Workshop routine synced",
                detail="Ops-01 schedule & quiet-hours guard armed.",
            )
        )
        emitted.append(
            record_highway_packet(
                owner_id,
                from_node="ceo",
                to_node="founder",
                lane="green",
                kind="report",
                label="Verified outcome delivered to Founder",
                detail="All rooms green; Spend Shield within daily cap.",
            )
        )
    return emitted


def _canonical_edge_id(from_room: str, to_room: str) -> tuple[str, str]:
    """Match (from_room, to_room) to a defined HIGHWAY_EDGES id and direction ('forward' | 'reverse')."""
    for edge in HIGHWAY_EDGES:
        if edge["fromRoom"] == from_room and edge["toRoom"] == to_room:
            return edge["id"], "forward"
        if edge["fromRoom"] == to_room and edge["toRoom"] == from_room:
            return edge["id"], "reverse"
    return f"{from_room}-{to_room}", "forward"


def build_company_map_snapshot(
    owner_id: str,
    *,
    sockets: list[dict[str, Any]] | None = None,
    live_agents: list[dict[str, Any]] | None = None,
    automations: list[dict[str, Any]] | None = None,
    mcp_servers: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Assemble the complete 6-room company hierarchy, named employees, and active two-lane traffic."""
    norm_sockets = normalize_sockets(sockets if sockets is not None else DEFAULT_SOCKETS)
    live_by_id = {str(a.get("id")): a for a in (live_agents or []) if isinstance(a, dict)}
    orch = live_by_id.get("orchestrator", {})
    generic_worker = live_by_id.get("worker", {})
    jev_live = live_by_id.get("jev", {})

    enabled_autos = [a for a in (automations or []) if isinstance(a, dict) and a.get("enabled", True)]
    enabled_mcps = [m for m in (mcp_servers or []) if isinstance(m, dict) and m.get("enabled", True)]
    mcp_tool_names = [
        f"mcp:{m.get('slug', 'srv')}:{t.get('name', 'tool')}"
        for m in enabled_mcps
        for t in (m.get("tools") or [])[:4]
        if isinstance(t, dict)
    ]

    employees: list[dict[str, Any]] = [
        {
            "id": "ceo",
            "socketId": "",
            "callsign": "CEO · Botfather",
            "name": "Botfather CEO",
            "role": "Chief Executive Orchestrator",
            "roomId": "executive",
            "reportsTo": "founder",
            "model": str(orch.get("model") or "DeepSeek Flash (V4.1)"),
            "phase": str(orch.get("phase") or "ready"),
            "progress": int(orch.get("progress") if orch.get("progress") is not None else 100),
            "currentTask": str(orch.get("summary") or "Standing by for Founder directives and cross-room routing."),
            "responsibility": (
                "Receive Founder orders, decompose work across department rooms, enforce Spend Shield caps, "
                "and deliver Jev-verified outcomes."
            ),
            "targetGoal": "Coordinate all rooms within daily Spend Shield cap with zero unverified outputs.",
            "tools": ["mission_router", "spend_shield", "memory_search", "memory_save"],
            "paused": bool(orch.get("paused", False)),
            "builtin": True,
            "editableSocket": False,
            "updatedAt": str(orch.get("updatedAt") or ""),
        }
    ]

    for sock in norm_sockets:
        sid = sock["id"]
        live_entry = live_by_id.get(sid)
        if live_entry is None and sid == "jev":
            live_entry = jev_live
        elif live_entry is None and sid == "coder" and generic_worker.get("phase") not in (None, "idle"):
            live_entry = generic_worker

        phase = str((live_entry or {}).get("phase") or ("ready" if sock.get("enabled", True) else "paused"))
        active_phases_local = {"running", "thinking", "revising", "auditing", "awaiting_approval"}
        live_model = str((live_entry or {}).get("model") or "").strip()
        resolved_model = live_model if (phase in active_phases_local and live_model) else sock["model"]
        progress = int((live_entry or {}).get("progress") or 0)
        summary = str(
            (live_entry or {}).get("summary")
            or ("Standing by in " + sock["roomId"].title() + " room." if sock.get("enabled", True) else "Socket disabled.")
        )
        employees.append(
            {
                "id": sid,
                "socketId": sid,
                "callsign": sock["callsign"],
                "name": sock["name"],
                "role": sock["role"],
                "roomId": sock["roomId"],
                "reportsTo": sock["reportsTo"],
                "model": resolved_model,
                "phase": phase,
                "progress": progress,
                "currentTask": summary,
                "responsibility": sock["mindset"],
                "targetGoal": sock["targetGoal"],
                "tools": list(sock.get("tools") or (["4_axis_rubric", "auto_revise_gate"] if sid == "jev" else [])),
                "paused": bool((live_entry or {}).get("paused", not sock.get("enabled", True))),
                "builtin": bool(sock.get("builtin", False)),
                "editableSocket": True,
                "protectedModel": bool(sock.get("protectedModel", False)),
                "updatedAt": str((live_entry or {}).get("updatedAt") or ""),
            }
        )

    # Virtual Workshop Production Line Operators reflecting real Routines & MCP Servers
    ops_live = live_by_id.get("ops_cron", {})
    employees.append(
        {
            "id": "ops_cron",
            "socketId": "",
            "callsign": "Ops-01",
            "name": "Cron & Routine Line",
            "role": "Scheduled Automation Operator",
            "roomId": "workshop",
            "reportsTo": "ceo",
            "model": str(ops_live.get("model") or "DeepSeek Flash (V4.1)"),
            "phase": str(ops_live.get("phase") or ("ready" if enabled_autos else "idle")),
            "progress": int(ops_live.get("progress") or (100 if enabled_autos else 0)),
            "currentTask": str(
                ops_live.get("summary")
                or (
                    f"Monitoring {len(enabled_autos)} active routine(s): "
                    + ", ".join(str(a.get("name", "Routine")) for a in enabled_autos[:2])
                    if enabled_autos
                    else "No active cron routines scheduled yet."
                )
            ),
            "responsibility": "Execute scheduled cron jobs, enforce quiet hours, and suppress NO_REPLY noise.",
            "targetGoal": "100% on-time routine execution with zero quiet-hour interruptions.",
            "tools": ["cron_scheduler", "quiet_hours_guard", "webhook_notify"],
            "paused": bool(ops_live.get("paused", False)),
            "builtin": True,
            "editableSocket": False,
            "updatedAt": str(ops_live.get("updatedAt") or ""),
        }
    )

    mcp_live = live_by_id.get("ops_mcp", {})
    employees.append(
        {
            "id": "ops_mcp",
            "socketId": "",
            "callsign": "MCP-01",
            "name": "Remote MCP & Webhook Rig",
            "role": "External Tool Bridge Specialist",
            "roomId": "workshop",
            "reportsTo": "ceo",
            "model": "Streamable HTTP Bridge",
            "phase": str(mcp_live.get("phase") or ("ready" if enabled_mcps else "idle")),
            "progress": int(mcp_live.get("progress") or (100 if enabled_mcps else 0)),
            "currentTask": str(
                mcp_live.get("summary")
                or (
                    f"{len(enabled_mcps)} connector(s) online ({len(mcp_tool_names)} tool(s) mapped)."
                    if enabled_mcps
                    else "Standing by — connect remote MCP servers in Missions -> Connectors."
                )
            ),
            "responsibility": "Bridge external MCP servers and incoming/outbound webhooks with owner approval gates.",
            "targetGoal": "Zero SSRF leaks and 100% verified external tool execution.",
            "tools": mcp_tool_names or ["mcp_tools_list", "mcp_tools_call", "hmac_webhook"],
            "paused": bool(mcp_live.get("paused", False)),
            "builtin": True,
            "editableSocket": False,
            "updatedAt": str(mcp_live.get("updatedAt") or ""),
        }
    )

    room_lookup = {e["id"]: e["roomId"] for e in employees}
    packets = list_highway_packets(owner_id, limit=36)
    now_mono = time.monotonic()

    # Compute peer collaborators & active directional highway edges from recent packets
    collab_map: dict[str, list[str]] = {e["id"]: [] for e in employees}
    active_edges_map: dict[tuple[str, str, str], dict[str, Any]] = {}
    green_count = 0
    red_count = 0

    for pkt in packets:
        if pkt["lane"] == "red":
            red_count += 1
        else:
            green_count += 1

        fn = pkt["fromNode"]
        tn = pkt["toNode"]
        if fn in collab_map and tn != fn and tn not in collab_map[fn]:
            collab_map[fn].append(tn)
        if tn in collab_map and fn != tn and fn not in collab_map[tn]:
            collab_map[tn].append(fn)

        age = max(0.0, now_mono - float(pkt.get("epochSec") or 0.0))
        if age <= ACTIVE_PACKET_WINDOW_SEC:
            from_room = _infer_node_room(fn, room_lookup)
            to_room = _infer_node_room(tn, room_lookup)
            if from_room != to_room:
                edge_id, direction = _canonical_edge_id(from_room, to_room)
                key = (edge_id, direction, pkt["lane"])
                if key not in active_edges_map:
                    active_edges_map[key] = {
                        "edgeId": edge_id,
                        "direction": direction,
                        "lane": pkt["lane"],
                        "kind": pkt["kind"],
                        "label": pkt["label"],
                        "fromNode": fn,
                        "toNode": tn,
                        "count": 1,
                    }
                else:
                    active_edges_map[key]["count"] += 1

    # Also light up edges for any employee currently in an active execution phase
    active_phases = ("thinking", "running", "auditing", "revising", "awaiting_approval")
    for emp in employees:
        emp["collaborators"] = collab_map.get(emp["id"], [])[:6]
        if emp["phase"] in active_phases and emp["id"] != "ceo":
            lane = "red" if emp["phase"] in ("revising", "awaiting_approval") else "green"
            edge_id, direction = _canonical_edge_id("executive", emp["roomId"])
            key = (edge_id, direction, lane)
            if key not in active_edges_map:
                active_edges_map[key] = {
                    "edgeId": edge_id,
                    "direction": direction,
                    "lane": lane,
                    "kind": emp["phase"],
                    "label": emp["currentTask"][:80],
                    "fromNode": "ceo",
                    "toNode": emp["id"],
                    "count": 1,
                }

    rooms_out: list[dict[str, Any]] = []
    for room in COMPANY_ROOMS:
        rid = room["id"]
        members = [e for e in employees if e["roomId"] == rid]
        working = sum(1 for m in members if m["phase"] in active_phases)
        rooms_out.append(
            {
                **room,
                "headcount": len(members),
                "workingCount": working,
            }
        )

    return {
        "rooms": rooms_out,
        "employees": employees,
        "edges": HIGHWAY_EDGES,
        "activeEdges": list(active_edges_map.values()),
        "packets": [
            {k: v for k, v in p.items() if k != "epochSec"}
            for p in packets
        ],
        "greenCount": green_count,
        "redCount": red_count,
        "meetingRoom": get_meeting_state(owner_id),
    }
