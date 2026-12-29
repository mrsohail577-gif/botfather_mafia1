"""FastAPI backend bridge for Botfather Mafia HQ — strict single-user auth + SPA hosting."""

from __future__ import annotations

import asyncio
import threading
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from hq.agent import PendingApproval, execute_order, resume_pending_approval
from hq.agent_os import compile_role_operating_manual, get_os_summary, list_role_skills
from hq.auth import AuthUser, verify_single_user_token
from hq.company import run_company_mission
from hq.config import (
    APP_ROOT,
    DEFAULT_SYSTEM_PROMPT,
    JEV_PROVIDER_NAME,
    STANDARD_KEY_MAP,
    get_all_models,
    load_firebase_config,
    mask_secret,
    validate_http_url,
)
from hq.crypto import VaultCryptoError
from hq.hr_agent import (
    compute_employee_health_scorecards,
    distill_meeting_debrief,
    draft_upgrade_proposal_bullets,
    research_and_draft_skill,
)
from hq.jev import run_jev_audit
from hq.llm import call_worker, is_model_configured, select_auto_route_model, test_provider_connection
from hq.org_map import (
    append_meeting_turn,
    build_company_map_snapshot,
    close_meeting,
    emit_rehearsal_traffic,
    get_meeting_state,
    record_highway_packet,
    summon_to_meeting,
)
from hq.storage import HQStore
from hq.supervisor import execute_supervised_order, resume_supervised_order

WEB_DIST = APP_ROOT / "web" / "dist"
STATIC_DIR = APP_ROOT / "static"

app = FastAPI(title="Botfather Mafia API", docs_url=None, redoc_url=None)

_LIVE_LOCK = threading.Lock()
_LIVE_AGENTS: dict[str, dict[str, dict[str, Any]]] = {}
_LIVE_CONTROLS: dict[str, dict[str, dict[str, Any]]] = {}
_LATEST_MISSIONS: dict[str, dict[str, Any]] = {}
_OWNER_ORG_CACHE: dict[str, dict[str, Any]] = {}


def _update_org_cache(
    owner_id: str,
    *,
    sockets: list[dict[str, Any]] | None = None,
    automations: list[dict[str, Any]] | None = None,
    mcp_servers: list[dict[str, Any]] | None = None,
) -> None:
    with _LIVE_LOCK:
        entry = _OWNER_ORG_CACHE.setdefault(owner_id, {})
        if sockets is not None:
            entry["sockets"] = list(sockets)
            roster = _LIVE_AGENTS.get(owner_id)
            if roster:
                active_phases = {"running", "thinking", "revising", "auditing", "awaiting_approval"}
                for sock in sockets:
                    if not isinstance(sock, dict):
                        continue
                    sid = str(sock.get("id") or "")
                    if sid in roster and roster[sid].get("phase") not in active_phases:
                        next_model = str(sock.get("model") or "").strip()
                        if next_model:
                            roster[sid]["model"] = next_model
        if automations is not None:
            entry["automations"] = list(automations)
        if mcp_servers is not None:
            entry["mcp_servers"] = list(mcp_servers)


def _ensure_owner_agents(owner_id: str) -> dict[str, dict[str, Any]]:
    roster = _LIVE_AGENTS.get(owner_id)
    if roster is None:
        now = time.strftime("%H:%M:%S")
        roster = {
            "orchestrator": {
                "id": "orchestrator",
                "name": "Orchestrator",
                "role": "Primary Router & Director",
                "phase": "ready",
                "progress": 100,
                "summary": "Standing by for your next command or voice prompt.",
                "model": "Auto-Route",
                "paused": False,
                "updatedAt": now,
            },
            "worker": {
                "id": "worker",
                "name": "Specialist Agent",
                "role": "Deep Reasoning & Tools",
                "phase": "idle",
                "progress": 0,
                "summary": "Ready to research, draft, run code, or inspect files.",
                "model": "Auto-Route",
                "paused": False,
                "updatedAt": now,
            },
            "jev": {
                "id": "jev",
                "name": "Jev Judge",
                "role": "4-Axis Quality Reviewer",
                "phase": "idle",
                "progress": 0,
                "summary": "Standing by to audit deliverables on Accuracy, Completeness, Clarity & Safety.",
                "model": JEV_PROVIDER_NAME,
                "paused": False,
                "updatedAt": now,
            },
        }
        _LIVE_AGENTS[owner_id] = roster
    return roster


def _set_agent_state(
    owner_id: str,
    agent_id: str,
    *,
    phase: str,
    progress: int,
    summary: str,
    model: str | None = None,
) -> None:
    with _LIVE_LOCK:
        roster = _ensure_owner_agents(owner_id)
        entry = roster.get(agent_id)
        if entry is None:
            entry = {
                "id": agent_id,
                "name": agent_id.replace("_", " ").title(),
                "role": "Active Agent",
                "paused": False,
            }
            roster[agent_id] = entry
        entry["phase"] = phase
        entry["progress"] = max(0, min(100, int(progress)))
        entry["summary"] = summary
        if model:
            entry["model"] = model
        entry["updatedAt"] = time.strftime("%H:%M:%S")


def _pop_control(owner_id: str, agent_id: str = "worker") -> tuple[bool, str]:
    with _LIVE_LOCK:
        owner_ctrl = _LIVE_CONTROLS.get(owner_id, {})
        ctrl = owner_ctrl.get(agent_id, {})
        paused = bool(ctrl.get("paused", False))
        note = str(ctrl.pop("steerNote", "") or "")
        return paused, note


def _build_live_summary(owner_id: str) -> dict[str, Any]:
    with _LIVE_LOCK:
        roster = _ensure_owner_agents(owner_id)
        agents = [dict(v) for v in roster.values()]
        cached = dict(_OWNER_ORG_CACHE.get(owner_id, {}))
    active_count = sum(
        1 for a in agents if a["phase"] in ("thinking", "running", "auditing", "revising", "awaiting_approval")
    )
    lines = [
        f"- **{a['name']}** ({a['phase'].replace('_', ' ').title()}, {a['progress']}%): {a['summary']}"
        for a in agents
    ]
    company_map = build_company_map_snapshot(
        owner_id,
        sockets=cached.get("sockets"),
        live_agents=agents,
        automations=cached.get("automations"),
        mcp_servers=cached.get("mcp_servers"),
    )
    return {
        "activeCount": active_count,
        "agents": agents,
        "summaryMarkdown": "\n".join(lines),
        "companyMap": company_map,
    }


# ---------- Security Headers & Auth Dependency ----------

@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


def get_current_user(authorization: str | None = Header(default=None)) -> AuthUser:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing bearer authentication token.")
    token = authorization[7:].strip()
    outcome = verify_single_user_token(token)
    if not outcome.authenticated or outcome.user is None:
        status = 403 if outcome.denied else 401
        raise HTTPException(status_code=status, detail=outcome.error or "Authentication failed.")
    return outcome.user


def _get_store(user: AuthUser) -> HQStore:
    try:
        return HQStore(user.uid)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Storage initialization failed: {exc}") from exc


def _provider_status_list(vault: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for name, env_k in STANDARD_KEY_MAP.items():
        key = vault.get(env_k, "")
        rows.append(
            {
                "name": name,
                "kind": "standard",
                "envKey": env_k,
                "model": "Standard",
                "baseUrl": "",
                "maskedKey": mask_secret(key),
                "online": bool(key.strip()),
            }
        )
    for cname, cfg in vault.get("CUSTOM_APIS", {}).items():
        key = cfg.get("api_key", "")
        rows.append(
            {
                "name": cname,
                "kind": "custom",
                "envKey": "",
                "model": cfg.get("model", ""),
                "baseUrl": cfg.get("base_url", ""),
                "maskedKey": mask_secret(key),
                "online": bool(key.strip()),
                "protected": cname == JEV_PROVIDER_NAME,
            }
        )
    return rows


# ---------- Request Models ----------

class CreateSessionBody(BaseModel):
    title: str = "New Session"
    workerModel: str = "Auto-Route"
    skillId: str = ""


class ChatExecuteBody(BaseModel):
    sessionId: str
    prompt: str = Field(..., min_length=1, max_length=24000)
    workerChoice: str = "Auto-Route"
    skillId: str = ""
    socketId: str = ""
    agentMode: bool = True
    allowedTools: list[str] = Field(default_factory=list)
    maxSteps: int = Field(default=6, ge=1, le=10)
    requireApproval: bool = True
    requirePrelaunchApproval: bool = True
    voiceMode: bool = False
    autoJev: bool = True
    autoRevise: bool = True
    maxRevisions: int = Field(default=2, ge=1, le=3)


class MeetingSummonBody(BaseModel):
    targetAgentId: str = Field(default="ceo", min_length=1, max_length=48)
    includeHr: bool = True
    includeCeo: bool = False
    reason: str = Field(default="", max_length=240)
    resumeExisting: bool = False


class MeetingSpeakBody(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=6000)
    includeHr: bool = True


class MeetingCloseBody(BaseModel):
    saveProposal: bool = True


class HrResearchSkillBody(BaseModel):
    topic: str = Field(..., min_length=3, max_length=180)
    roleHint: str = Field(default="specialist", max_length=48)
    allowedTools: list[str] = Field(default_factory=list)


class HrProposalDecideBody(BaseModel):
    approved: bool


class ApprovalActionBody(BaseModel):
    approvalId: str
    sessionId: str
    approved: bool
    workerChoice: str = "Auto-Route"
    skillId: str = ""
    requireApproval: bool = True


class ManualJevBody(BaseModel):
    task: str = Field(..., min_length=1, max_length=16000)
    output: str = Field(..., min_length=1, max_length=32000)


class SkillBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=400)
    prompt: str = Field(..., min_length=1, max_length=32000)
    defaultModel: str = "Auto-Route"


class SecretLogBody(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    body: str = Field(..., min_length=1, max_length=30000)


class StandardKeyBody(BaseModel):
    provider: str
    apiKey: str = ""


class CustomApiBody(BaseModel):
    originalName: str = ""
    name: str = Field(..., min_length=1, max_length=100)
    baseUrl: str
    model: str = Field(..., min_length=1, max_length=120)
    apiKey: str = ""


class TestProviderBody(BaseModel):
    provider: str
    isCustom: bool = False


class AgentControlBody(BaseModel):
    action: str = Field(..., pattern="^(pause|resume|steer)$")
    note: str = Field(default="", max_length=2000)


class RehearseTrafficBody(BaseModel):
    scenario: str = Field(default="full_cycle", pattern="^(full_cycle|jev_revision)$")


class SocketUpsertBody(BaseModel):
    id: str = ""
    name: str = Field(..., min_length=1, max_length=80)
    callsign: str = Field(default="", max_length=40)
    roomId: str = Field(default="", max_length=32)
    reportsTo: str = Field(default="ceo", max_length=48)
    targetGoal: str = Field(default="", max_length=300)
    category: str = "custom"
    role: str = Field(default="Custom Specialist", max_length=120)
    model: str = Field(default="Auto-Route", max_length=120)
    mindset: str = Field(default="", max_length=16000)
    tools: list[str] = Field(default_factory=list)
    requireApproval: bool = True
    maxSteps: int = Field(default=5, ge=1, le=10)
    enabled: bool = True


class MissionLaunchBody(BaseModel):
    sessionId: str
    mission: str = Field(..., min_length=1, max_length=16000)
    socketIds: list[str] = Field(default_factory=list)
    autoJev: bool = True
    maxRevisions: int = Field(default=2, ge=1, le=3)


# ---------- Public Config & Auth Proxy ----------

@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/firebase-config")
def firebase_config() -> JSONResponse:
    cfg = load_firebase_config()
    if not cfg:
        raise HTTPException(status_code=503, detail="Firebase client configuration missing.")
    return JSONResponse(cfg)


@app.api_route("/__/auth/{path:path}", methods=["GET", "POST"])
async def firebase_auth_proxy(path: str, request: Request) -> Response:
    cfg = load_firebase_config() or {}
    auth_domain = cfg.get("authDomain") or "botfather-mafia-hq-2026.firebaseapp.com"
    qs = f"?{request.url.query}" if request.url.query else ""
    target = f"https://{auth_domain}/__/auth/{path}{qs}"
    body = await request.body()
    headers = {
        k: v
        for k, v in request.headers.items()
        if k.lower() not in ("host", "content-length", "connection")
    }
    async with httpx.AsyncClient(timeout=20.0, follow_redirects=False) as client:
        upstream = await client.request(request.method, target, content=body, headers=headers)
    out_headers = {
        k: v
        for k, v in upstream.headers.items()
        if k.lower() not in ("content-encoding", "transfer-encoding", "connection")
    }
    return Response(content=upstream.content, status_code=upstream.status_code, headers=out_headers)


# ---------- Bootstrap & Live Agents ----------

@app.get("/api/agents/live")
async def get_live_agents(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return _build_live_summary(user.uid)


@app.post("/api/agents/rehearse")
async def rehearse_company_traffic(
    body: RehearseTrafficBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    emit_rehearsal_traffic(user.uid, scenario=body.scenario)
    return _build_live_summary(user.uid)


@app.post("/api/agents/{agent_id}/control")
async def control_live_agent(
    agent_id: str, body: AgentControlBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    resolved_id = "orchestrator" if agent_id == "ceo" else agent_id
    with _LIVE_LOCK:
        roster = _ensure_owner_agents(user.uid)
        cached_sockets = (_OWNER_ORG_CACHE.get(user.uid) or {}).get("sockets") or []
        known_ids = {"orchestrator", "worker", "jev", "hr", "planner", "coder", "researcher", "strategist", "voice", "ops_cron", "ops_mcp"} | {
            str(s.get("id")) for s in cached_sockets if isinstance(s, dict)
        }
        target = roster.get(resolved_id)
        if target is None:
            if resolved_id not in known_ids:
                raise HTTPException(status_code=404, detail=f"Unknown agent: {agent_id}")
            matched_sock = next(
                (s for s in cached_sockets if isinstance(s, dict) and str(s.get("id") or "") == resolved_id),
                None,
            )
            target = {
                "id": resolved_id,
                "name": str((matched_sock or {}).get("name") or resolved_id.replace("_", " ").title()),
                "role": str((matched_sock or {}).get("role") or "Company Specialist"),
                "phase": "ready",
                "progress": 0,
                "summary": "Standing by.",
                "model": str((matched_sock or {}).get("model") or "Auto-Route"),
                "paused": False,
                "updatedAt": time.strftime("%H:%M:%S"),
            }
            roster[resolved_id] = target
        owner_ctrl = _LIVE_CONTROLS.setdefault(user.uid, {})
        ctrl = owner_ctrl.setdefault(resolved_id, {})
        if body.action == "pause":
            ctrl["paused"] = True
            target["paused"] = True
            target["phase"] = "paused"
            target["summary"] = "Paused by owner. Click Resume when ready."
        elif body.action == "resume":
            ctrl["paused"] = False
            target["paused"] = False
            if target["phase"] == "paused":
                target["phase"] = "ready"
            target["summary"] = "Resumed and standing by for active work."
        elif body.action == "steer":
            note = body.note.strip()
            if not note:
                raise HTTPException(status_code=400, detail="Steering note cannot be empty.")
            ctrl["steerNote"] = note
            ctrl["paused"] = False
            target["paused"] = False
            target["summary"] = f"Steered by owner: {note[:140]}"
        target["updatedAt"] = time.strftime("%H:%M:%S")
    record_highway_packet(
        user.uid,
        from_node="founder",
        to_node="ceo" if resolved_id == "orchestrator" else resolved_id,
        lane="red" if body.action == "pause" else "green",
        kind="control",
        label=f"Founder {body.action}: {agent_id}",
        detail=body.note.strip()[:180],
    )
    return _build_live_summary(user.uid)


@app.get("/api/bootstrap")
async def bootstrap(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _load():
        store = _get_store(user)
        vault = store.load_vault()
        sessions = store.list_chat_sessions(limit=50)
        if not sessions:
            sessions = [store.create_chat_session()]
        skills = store.list_skills()
        audits = store.list_audit_logs(limit=40)
        secrets = store.list_secret_logs()
        clone_stats = store.get_clone_readiness()
        sockets = store.load_sockets()
        memories = store.list_memories(limit=120)
        automations = store.list_automations(limit=50)
        automation_runs = store.list_automation_runs(limit=30)
        mcp_servers = store.list_mcp_servers(include_secrets=False)
        goals = store.list_goals(limit=30)
        skill_drafts = store.list_skill_drafts(limit=30)
        upgrade_proposals = store.list_upgrade_proposals(limit=30)
        budget = store.get_usage_summary()
        _update_org_cache(user.uid, sockets=sockets, automations=automations, mcp_servers=mcp_servers)
        return {
            "user": {"uid": user.uid, "email": user.email, "name": user.name, "picture": user.picture},
            "models": ["Auto-Route"] + get_all_models(vault),
            "providers": _provider_status_list(vault),
            "jevOnline": is_model_configured(f"Custom: {JEV_PROVIDER_NAME}", vault),
            "jevProviderName": JEV_PROVIDER_NAME,
            "sessions": sessions,
            "skills": skills,
            "audits": audits,
            "secrets": secrets,
            "cloneStats": clone_stats,
            "sockets": sockets,
            "memories": memories,
            "automations": automations,
            "automationRuns": automation_runs,
            "mcpServers": mcp_servers,
            "goals": goals,
            "skillDrafts": skill_drafts,
            "upgradeProposals": upgrade_proposals,
            "agentOs": get_os_summary(),
            "meetingRoom": get_meeting_state(user.uid),
            "budget": budget,
            "liveAgents": _build_live_summary(user.uid),
            "latestMission": _LATEST_MISSIONS.get(user.uid),
        }

    try:
        return await asyncio.to_thread(_load)
    except VaultCryptoError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# ---------- Plug-and-Play Model Sockets & Multi-Agent Company Missions ----------

@app.get("/api/sockets")
async def list_sockets(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    sockets = await asyncio.to_thread(lambda: _get_store(user).load_sockets())
    _update_org_cache(user.uid, sockets=sockets)
    return {"sockets": sockets, "liveAgents": _build_live_summary(user.uid)}


@app.post("/api/sockets")
async def create_socket(body: SocketUpsertBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    sockets = await asyncio.to_thread(lambda: _get_store(user).upsert_socket(body.model_dump()))
    _update_org_cache(user.uid, sockets=sockets)
    return {"sockets": sockets, "liveAgents": _build_live_summary(user.uid)}


class SocketBulkAssignBody(BaseModel):
    assignments: dict[str, str] = Field(default_factory=dict)


@app.put("/api/sockets/bulk")
async def bulk_assign_sockets(
    body: SocketBulkAssignBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    def _run():
        store = _get_store(user)
        current = store.load_sockets()
        updated = []
        for sock in current:
            sid = sock["id"]
            if sid in body.assignments and not sock.get("protectedModel"):
                next_model = str(body.assignments[sid] or "").strip()[:120]
                if next_model:
                    sock = {**sock, "model": next_model}
            updated.append(sock)
        saved = store.save_sockets(updated)
        _update_org_cache(user.uid, sockets=saved)
        return {"sockets": saved, "liveAgents": _build_live_summary(user.uid)}

    return await asyncio.to_thread(_run)


@app.put("/api/sockets/{socket_id}")
async def update_socket(
    socket_id: str, body: SocketUpsertBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    payload = body.model_dump()
    payload["id"] = socket_id
    sockets = await asyncio.to_thread(lambda: _get_store(user).upsert_socket(payload))
    _update_org_cache(user.uid, sockets=sockets)
    return {"sockets": sockets, "liveAgents": _build_live_summary(user.uid)}


@app.delete("/api/sockets/{socket_id}")
async def delete_socket(socket_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    sockets = await asyncio.to_thread(lambda: _get_store(user).delete_socket(socket_id))
    _update_org_cache(user.uid, sockets=sockets)
    return {"sockets": sockets, "liveAgents": _build_live_summary(user.uid)}


@app.post("/api/sockets/reset")
async def reset_sockets(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    sockets = await asyncio.to_thread(lambda: _get_store(user).reset_sockets())
    _update_org_cache(user.uid, sockets=sockets)
    return {"sockets": sockets, "liveAgents": _build_live_summary(user.uid)}


@app.get("/api/missions/current")
async def current_mission(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return {
        "mission": _LATEST_MISSIONS.get(user.uid),
        "liveAgents": _build_live_summary(user.uid),
    }


@app.post("/api/missions/launch")
async def launch_mission(body: MissionLaunchBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _run():
        store = _get_store(user)
        vault = store.load_vault()
        sockets = store.load_sockets()
        _update_org_cache(user.uid, sockets=sockets)
        sessions = store.list_chat_sessions(limit=50)
        session = next((s for s in sessions if s["id"] == body.sessionId), None)
        if session is None:
            raise HTTPException(status_code=404, detail="Chat session not found.")

        messages = list(session.get("messages") or [])
        messages.append({"role": "user", "content": f"[Team Mission]\n{body.mission.strip()}"})
        title = session.get("title") or "Team Mission"
        if title in ("New Session", "New Executive Session"):
            title = f"Mission: {body.mission.strip().splitlines()[0][:50]}"
        session = store.save_chat_session(
            session["id"],
            title=title,
            worker_model="Team Mission",
            skill_id="",
            messages=messages,
            created_at=session.get("createdAt"),
        )

        record_highway_packet(
            user.uid,
            from_node="founder",
            to_node="ceo",
            lane="green",
            kind="order",
            label=f"Team Mission: {body.mission.strip()[:80]}",
        )

        touched_sids: set[str] = {"planner"}

        def _on_socket_status(sid: str, phase: str, progress: int, summary: str, model_name: str) -> None:
            touched_sids.add(sid)
            _set_agent_state(
                user.uid,
                sid,
                phase=phase,
                progress=progress,
                summary=summary,
                model=model_name,
            )
            record_highway_packet(
                user.uid,
                from_node="jev" if sid == "jev" else "ceo",
                to_node="ceo" if sid == "jev" else sid,
                lane="red" if phase in ("revising", "failed", "paused") else "green",
                kind=phase,
                label=summary[:120],
            )

        def _reset_failed_mission_agents(reason: str) -> None:
            for sid in touched_sids:
                _set_agent_state(
                    user.uid,
                    sid,
                    phase="idle",
                    progress=0,
                    summary=f"Mission stopped: {reason[:90]}",
                )
            _set_agent_state(
                user.uid,
                "orchestrator",
                phase="ready",
                progress=100,
                summary="Ready for next mission.",
            )

        owner_memories = store.list_memories(limit=120)
        owner_mcp_servers = store.list_mcp_servers(include_secrets=True)
        budget_snap = store.get_usage_summary()

        try:
            outcome = run_company_mission(
                owner_id=user.uid,
                mission=body.mission.strip(),
                sockets=sockets,
                selected_socket_ids=body.socketIds or None,
                vault=vault,
                auto_jev=body.autoJev,
                max_revisions=body.maxRevisions,
                on_status=_on_socket_status,
                check_control=lambda sid: _pop_control(user.uid, sid),
                memories=owner_memories,
                memory_hook=store.save_memory,
                mcp_servers=owner_mcp_servers,
                usage_hook=store.record_usage,
                budget_context=budget_snap,
            )
        except Exception as exc:
            _reset_failed_mission_agents(str(exc) or "Mission execution error.")
            raise
        if not outcome.ok:
            _reset_failed_mission_agents(outcome.error or "Team mission failed.")
            record_highway_packet(
                user.uid,
                from_node="ceo",
                to_node="founder",
                lane="red",
                kind="alert",
                label=(outcome.error or "Team mission failed.")[:120],
            )
            raise HTTPException(status_code=400, detail=outcome.error or "Team mission failed.")

        for ja in outcome.jev_audits:
            verdict = str(ja.get("verdict") or "").upper()
            record_highway_packet(
                user.uid,
                from_node="jev",
                to_node="ceo" if verdict == "PASS" else "planner",
                lane="green" if verdict == "PASS" else "red",
                kind="jev_pass" if verdict == "PASS" else ("jev_breach" if verdict == "BREACH" else "jev_fail"),
                label=f"Jev {verdict or 'AUDIT'} ({ja.get('score', '—')}/10)",
            )
        record_highway_packet(
            user.uid,
            from_node="ceo",
            to_node="founder",
            lane="green",
            kind="report",
            label=f"Mission complete ({len(outcome.tasks)} room tasks)",
        )

        mission_record = {
            "mission": outcome.mission,
            "planSummary": outcome.plan_summary,
            "plannerModel": outcome.planner_model,
            "completedAt": time.strftime("%H:%M:%S"),
            "tasks": [
                {
                    "socketId": t.socket_id,
                    "socketName": t.socket_name,
                    "model": t.model,
                    "subtask": t.subtask,
                    "ok": t.ok,
                    "output": t.output[:2000],
                }
                for t in outcome.tasks
            ],
            "jevAudits": outcome.jev_audits,
        }
        _LATEST_MISSIONS[user.uid] = mission_record

        worker_labels = ", ".join(f"{t.socket_name} ({t.model})" for t in outcome.tasks)
        assistant_msg = {
            "role": "assistant",
            "content": outcome.final_output,
            "meta": f"Team Mission · Planner: {outcome.planner_model} · {worker_labels}",
            "model": f"Team ({len(outcome.tasks)} sockets)",
            "reasoning": f"Plan: {outcome.plan_summary}\n\n" + "\n\n".join(
                f"[{t.socket_name} · {t.model}]\nTask: {t.subtask}\nResult: {t.output[:900]}"
                for t in outcome.tasks
            ),
            "trace": [],
            "jev_audits": outcome.jev_audits,
        }
        messages.append(assistant_msg)
        updated_session = store.save_chat_session(
            session["id"],
            title=title,
            worker_model="Team Mission",
            skill_id="",
            messages=messages,
            created_at=session.get("createdAt"),
        )

        saved_audits = []
        for item in outcome.jev_audits:
            if item.get("ok"):
                saved_audits.append(
                    store.add_audit_log(
                        task=outcome.mission,
                        worker_model=f"Team ({outcome.planner_model})",
                        output=outcome.final_output,
                        verdict=str(item.get("verdict", "UNKNOWN")),
                        score=item.get("score"),
                        grade=str(item.get("grade", "—")),
                        rubric=item.get("rubric") if isinstance(item.get("rubric"), dict) else None,
                        notes=str(item.get("report", "")),
                        attempt=int(item.get("attempt", 1)),
                        agent_id="planner",
                    )
                )

        return {
            "status": "completed",
            "session": updated_session,
            "mission": mission_record,
            "auditsAdded": saved_audits,
            "cloneStats": store.get_clone_readiness(),
            "liveAgents": _build_live_summary(user.uid),
            "budget": store.get_usage_summary(),
        }

    return await asyncio.to_thread(_run)


# ---------- Sessions & Chat ----------

@app.post("/api/sessions")
async def create_session(body: CreateSessionBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return await asyncio.to_thread(
        lambda: _get_store(user).create_chat_session(
            title=body.title, worker_model=body.workerModel, skill_id=body.skillId
        )
    )


@app.delete("/api/sessions/{session_id}")
async def delete_session(session_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, bool]:
    await asyncio.to_thread(lambda: _get_store(user).delete_chat_session(session_id))
    return {"deleted": True}


def _save_outcome_turn(
    *,
    store: HQStore,
    session: dict[str, Any],
    outcome: Any,
    user_order: str,
    worker_choice: str,
    skill_id: str,
    agent_id: str = "",
) -> dict[str, Any]:
    meta_parts = [f"Worker: {outcome.model}"]
    if outcome.trace:
        meta_parts.append(f"Tools: {len(outcome.trace)} step(s)")
    if outcome.jev_audits:
        last_a = outcome.jev_audits[-1]
        score = last_a.get("score")
        score_txt = f" ({score:g}/10)" if isinstance(score, (int, float)) else ""
        meta_parts.append(f"Jev: {last_a.get('verdict', 'UNKNOWN')}{score_txt}")

    assistant_msg: dict[str, Any] = {
        "role": "assistant",
        "content": outcome.content,
        "meta": " · ".join(meta_parts),
        "model": outcome.model,
        "reasoning": outcome.reasoning,
        "trace": outcome.trace,
        "jev_audits": outcome.jev_audits,
    }
    if getattr(outcome, "delegation", None):
        assistant_msg["delegation"] = outcome.delegation
    if getattr(outcome, "stopped_reason", ""):
        assistant_msg["stoppedReason"] = outcome.stopped_reason
    if getattr(outcome, "compliance_breach", False):
        assistant_msg["complianceBreach"] = True
    if getattr(outcome, "budget_notes", None):
        assistant_msg["budgetNotes"] = list(outcome.budget_notes)

    messages = list(session.get("messages") or [])
    messages.append(assistant_msg)

    title = session.get("title") or "Executive Session"
    if title in ("New Session", "New Executive Session") and user_order.strip():
        title = user_order.strip().splitlines()[0][:60]

    updated_session = store.save_chat_session(
        session["id"],
        title=title,
        worker_model=worker_choice,
        skill_id=skill_id,
        messages=messages,
        created_at=session.get("createdAt"),
    )

    saved_audits = []
    for item in outcome.jev_audits:
        if item.get("ok"):
            saved_audits.append(
                store.add_audit_log(
                    task=user_order,
                    worker_model=outcome.model,
                    output=outcome.content,
                    verdict=str(item.get("verdict", "UNKNOWN")),
                    score=item.get("score"),
                    grade=str(item.get("grade", "—")),
                    rubric=item.get("rubric") if isinstance(item.get("rubric"), dict) else None,
                    notes=str(item.get("report", "")),
                    attempt=int(item.get("attempt", 1)),
                    agent_id=agent_id,
                )
            )

    return {
        "status": "completed",
        "session": updated_session,
        "auditsAdded": saved_audits,
        "cloneStats": store.get_clone_readiness(),
    }


@app.post("/api/chat/execute")
async def chat_execute(body: ChatExecuteBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _run():
        store = _get_store(user)
        vault = store.load_vault()
        sessions = store.list_chat_sessions(limit=50)
        session = next((s for s in sessions if s["id"] == body.sessionId), None)
        if session is None:
            raise HTTPException(status_code=404, detail="Chat session not found.")

        skills_list = store.list_skills()
        skills = {s["id"]: s for s in skills_list}
        sockets_list = store.load_sockets()
        sockets_by_id = {s["id"]: s for s in sockets_list}
        active_socket = sockets_by_id.get(body.socketId) if body.socketId else None

        voice_note = (
            "\n\n[VOICE MODE: Reply naturally in 2 to 4 crisp spoken English sentences with zero markdown tables, raw URLs, or code fences.]"
            if body.voiceMode
            else ""
        )

        if active_socket and active_socket.get("mindset"):
            base_system_prompt = str(active_socket["mindset"])
            if body.skillId in skills:
                base_system_prompt += "\n\n" + skills[body.skillId]["prompt"]
            if active_socket["id"] in ("hr", "jev"):
                role_manual = compile_role_operating_manual(active_socket["id"], max_chars=2800)
                if role_manual:
                    base_system_prompt += "\n\n" + role_manual
        else:
            base_system_prompt = skills[body.skillId]["prompt"] if body.skillId in skills else DEFAULT_SYSTEM_PROMPT
        base_system_prompt += voice_note

        effective_worker_choice = (
            str(active_socket["model"])
            if active_socket and body.workerChoice == "Auto-Route" and active_socket.get("model")
            else body.workerChoice
        )
        effective_tools = (
            set(active_socket.get("tools") or [])
            if active_socket and not body.allowedTools
            else set(body.allowedTools)
        )
        effective_steps = int(active_socket["maxSteps"]) if active_socket else body.maxSteps
        effective_approval = bool(active_socket["requireApproval"]) if active_socket else body.requireApproval

        messages = list(session.get("messages") or [])
        messages.append({"role": "user", "content": body.prompt})
        title = session.get("title") or "New Session"
        if title in ("New Session", "New Executive Session"):
            title = body.prompt.strip().splitlines()[0][:60]

        session = store.save_chat_session(
            session["id"],
            title=title,
            worker_model=effective_worker_choice,
            skill_id=body.skillId,
            messages=messages,
            created_at=session.get("createdAt"),
        )

        # Fast-path instant live agent report when user types /status
        if body.prompt.strip().lower() in ("/status", "status", "agent status"):
            live = _build_live_summary(user.uid)
            assistant_msg = {
                "role": "assistant",
                "content": f"**Live Agent Overview** ({live['activeCount']} running right now)\n\n{live['summaryMarkdown']}",
                "meta": "Orchestrator · Live Telemetry",
                "model": "Orchestrator",
            }
            messages.append(assistant_msg)
            updated_session = store.save_chat_session(
                session["id"],
                title=title,
                worker_model=effective_worker_choice,
                skill_id=body.skillId,
                messages=messages,
                created_at=session.get("createdAt"),
            )
            return {
                "status": "completed",
                "session": updated_session,
                "auditsAdded": [],
                "cloneStats": store.get_clone_readiness(),
                "liveAgents": live,
            }

        chosen_model = (
            select_auto_route_model(body.prompt, vault)
            if effective_worker_choice == "Auto-Route"
            else effective_worker_choice
        )

        live_snapshot = _build_live_summary(user.uid)
        live_context = (
            "\n\n[LIVE AGENT TELEMETRY]\n"
            f"{live_snapshot['summaryMarkdown']}\n"
            "If the user asks what the agents are doing or requests a status summary, use this live state directly."
        )

        target_agent_key = active_socket["id"] if active_socket else "coder"
        record_highway_packet(
            user.uid,
            from_node="founder",
            to_node="ceo",
            lane="green",
            kind="order",
            label=body.prompt.strip()[:100],
        )

        from hq.budget import evaluate_budget_guard
        from hq.memory import build_memory_context_block

        budget_snap = store.get_usage_summary()
        allowed_budget, guarded_model, budget_note = evaluate_budget_guard(
            requested_model=chosen_model,
            today_usd=budget_snap["todayUsd"],
            month_usd=budget_snap["monthUsd"],
            run_usd=0.0,
            settings=budget_snap["settings"],
            vault=vault,
        )
        if not allowed_budget:
            record_highway_packet(
                user.uid,
                from_node="ceo",
                to_node="founder",
                lane="red",
                kind="budget_block",
                label="Spend Shield paused order",
                detail=budget_note[:180],
            )
            raise HTTPException(status_code=402, detail=budget_note)
        chosen_model = guarded_model

        _set_agent_state(
            user.uid,
            "orchestrator",
            phase="running",
            progress=35,
            summary=f"Coordinating order via {chosen_model}: {body.prompt.strip()[:90]}",
            model=chosen_model,
        )
        touched_agents: set[str] = set()
        if active_socket is not None:
            touched_agents.add(target_agent_key)
            _set_agent_state(
                user.uid,
                target_agent_key,
                phase="thinking",
                progress=20,
                summary=f"Analyzing task: {body.prompt.strip()[:90]}",
                model=chosen_model,
            )

        def _on_status(agent_key: str, phase: str, progress: int, summary: str) -> None:
            target_id = target_agent_key if agent_key in ("tools", "worker") else agent_key
            if target_id != "orchestrator":
                touched_agents.add(target_id)
            _set_agent_state(
                user.uid,
                target_id,
                phase=phase,
                progress=progress,
                summary=summary,
                model=JEV_PROVIDER_NAME if target_id == "jev" else chosen_model,
            )

        def _on_packet(fn: str, tn: str, lane: str, kind: str, label: str, detail: str = "") -> None:
            record_highway_packet(user.uid, from_node=fn, to_node=tn, lane=lane, kind=kind, label=label, detail=detail)

        owner_memories = store.list_memories(limit=120)
        owner_mcp_servers = store.list_mcp_servers(include_secrets=True)
        session_scope = f"session:{session['id'][:32]}"
        standing_orders = [
            str(m.get("content") or "").strip()
            for m in owner_memories
            if isinstance(m, dict) and m.get("kind") == "standing_order" and m.get("active", True) and str(m.get("reviewStatus") or "approved") != "pending"
        ]
        memory_context = build_memory_context_block(owner_memories, body.prompt, scope=session_scope)

        # CEO Botfather (Auto-Delegate) when no specific room socket is pinned & agentMode is active
        use_ceo_supervisor = (active_socket is None) and bool(body.agentMode) and not body.skillId and not body.voiceMode

        try:
            if use_ceo_supervisor:
                outcome = execute_supervised_order(
                    owner_id=user.uid,
                    user_order=body.prompt,
                    history=messages[:-1],
                    sockets=sockets_list,
                    vault=vault,
                    memories=owner_memories,
                    memory_hook=store.save_memory,
                    mcp_servers=owner_mcp_servers,
                    existing_skills=skills_list,
                    require_approval=effective_approval,
                    require_prelaunch_approval=body.requirePrelaunchApproval,
                    auto_jev=body.autoJev,
                    auto_revise=body.autoRevise,
                    max_revisions=body.maxRevisions,
                    on_status=_on_status,
                    on_packet=_on_packet,
                    check_control=lambda: _pop_control(user.uid, "orchestrator"),
                    check_agent_control=lambda sid: _pop_control(user.uid, "orchestrator" if sid == "ceo" else sid),
                    usage_hook=store.record_usage,
                    budget_context=budget_snap,
                    memory_scope=session_scope,
                )
            else:
                record_highway_packet(
                    user.uid,
                    from_node="ceo",
                    to_node=target_agent_key,
                    lane="green",
                    kind="delegate",
                    label=f"Assigned to {target_agent_key} ({chosen_model})",
                    detail=body.prompt.strip()[:160],
                )
                outcome = execute_order(
                    owner_id=user.uid,
                    model_label=chosen_model,
                    base_system_prompt=base_system_prompt + memory_context + live_context,
                    user_order=body.prompt,
                    history=messages[:-1],
                    vault=vault,
                    allowed_tools=effective_tools if body.agentMode else set(),
                    max_steps=effective_steps,
                    require_approval=effective_approval,
                    auto_jev=body.autoJev,
                    auto_revise=body.autoRevise,
                    max_revisions=body.maxRevisions,
                    on_status=_on_status,
                    check_control=lambda: _pop_control(user.uid, "orchestrator" if target_agent_key == "ceo" else target_agent_key),
                    memories=owner_memories,
                    memory_hook=store.save_memory,
                    mcp_servers=owner_mcp_servers,
                    usage_hook=store.record_usage,
                    budget_context=budget_snap,
                    memory_scope=session_scope,
                    standing_orders=standing_orders,
                    socket_id=target_agent_key,
                )
        except Exception:
            _set_agent_state(user.uid, "orchestrator", phase="ready", progress=100, summary="Ready for next order.")
            for aid in touched_agents | {target_agent_key}:
                if aid != "ceo":
                    _set_agent_state(user.uid, aid, phase="idle", progress=0, summary="Stopped after execution error.")
            raise

        if outcome.pending_approval is not None:
            pa = outcome.pending_approval
            if not use_ceo_supervisor or not pa.socket_id:
                pa.socket_id = target_agent_key
            if not pa.callsign:
                sock_meta = sockets_by_id.get(pa.socket_id)
                pa.callsign = str((sock_meta or {}).get("callsign") or pa.socket_id)
            approval_id = store.save_pending_approval(asdict(pa))
            record_highway_packet(
                user.uid,
                from_node=pa.socket_id,
                to_node="ceo",
                lane="red" if pa.tool != "ceo_dispatch_plan" else "green",
                kind="approval",
                label=f"Awaiting approval: {pa.tool}",
            )
            _set_agent_state(
                user.uid,
                "orchestrator",
                phase="awaiting_approval",
                progress=70,
                summary=f"Paused for Founder approval on `{pa.tool}`.",
                model=pa.model_label or chosen_model,
            )
            return {
                "status": "approval_required",
                "session": session,
                "pendingApproval": {
                    "approvalId": approval_id,
                    "tool": pa.tool,
                    "args": pa.args,
                    "step": pa.step,
                    "model": pa.model_label,
                    "socketId": pa.socket_id,
                    "callsign": pa.callsign,
                    "prelaunchBrief": pa.prelaunch_brief,
                },
                "liveAgents": _build_live_summary(user.uid),
            }

        if not outcome.ok:
            record_highway_packet(
                user.uid,
                from_node=target_agent_key,
                to_node="ceo",
                lane="red",
                kind="tool_err",
                label=(outcome.error or "Worker execution failed.")[:110],
            )
            _set_agent_state(user.uid, "orchestrator", phase="ready", progress=100, summary="Ready for next order.")
            for aid in touched_agents | {target_agent_key}:
                if aid != "ceo":
                    _set_agent_state(
                        user.uid,
                        aid,
                        phase="idle",
                        progress=0,
                        summary=f"Last run failed: {(outcome.error or '')[:90]}",
                        model=chosen_model,
                    )
            raise HTTPException(status_code=400, detail=outcome.error or "Worker execution failed.")

        _set_agent_state(
            user.uid,
            "orchestrator",
            phase="ready",
            progress=100,
            summary=f"Completed order via {outcome.model}. Ready for your next prompt.",
            model=outcome.model,
        )
        if active_socket is not None:
            _set_agent_state(
                user.uid,
                target_agent_key,
                phase="completed",
                progress=100,
                summary=f"Finished with {len(outcome.trace)} tool step(s).",
                model=outcome.model,
            )
        if outcome.jev_audits:
            if not use_ceo_supervisor:
                record_highway_packet(
                    user.uid,
                    from_node=target_agent_key,
                    to_node="jev",
                    lane="green",
                    kind="handoff",
                    label="Deliverable sent for 4-axis Jev audit",
                )
                for ja in outcome.jev_audits:
                    verdict = str(ja.get("verdict", "UNKNOWN")).upper()
                    if verdict == "BREACH":
                        record_highway_packet(
                            user.uid,
                            from_node="jev",
                            to_node="ceo",
                            lane="red",
                            kind="jev_breach",
                            label="VERDICT: BREACH LOCKDOWN",
                        )
                    elif verdict == "FAIL":
                        record_highway_packet(
                            user.uid,
                            from_node="jev",
                            to_node=target_agent_key,
                            lane="red",
                            kind="jev_fail",
                            label=f"Jev FAIL ({ja.get('score', '—')}/10) -> Auto-Revise",
                        )
                    elif verdict == "PASS":
                        record_highway_packet(
                            user.uid,
                            from_node="jev",
                            to_node="ceo",
                            lane="green",
                            kind="jev_pass",
                            label=f"Jev PASS ({ja.get('score', '—')}/10 · Grade {ja.get('grade', 'A')})",
                        )
            last_a = outcome.jev_audits[-1]
            _set_agent_state(
                user.uid,
                "jev",
                phase="completed",
                progress=100,
                summary=f"Last verdict: {last_a.get('verdict', 'UNKNOWN')} ({last_a.get('score', '—')}/10).",
                model=JEV_PROVIDER_NAME,
            )

        record_highway_packet(
            user.uid,
            from_node="ceo",
            to_node="founder",
            lane="red" if outcome.compliance_breach else "green",
            kind="alert" if outcome.compliance_breach else "report",
            label="Compliance lockdown reported" if outcome.compliance_breach else f"Delivered outcome ({len(outcome.trace)} step(s))",
        )

        audit_agent_id = target_agent_key
        if use_ceo_supervisor:
            rooms = (getattr(outcome, "delegation", None) or {}).get("rooms") or []
            if len(rooms) == 1 and rooms[0].get("id"):
                audit_agent_id = str(rooms[0]["id"])
            else:
                audit_agent_id = "ceo"

        res = _save_outcome_turn(
            store=store,
            session=session,
            outcome=outcome,
            user_order=body.prompt,
            worker_choice=body.workerChoice,
            skill_id=body.skillId,
            agent_id=audit_agent_id,
        )
        res["liveAgents"] = _build_live_summary(user.uid)
        res["budget"] = store.get_usage_summary()
        return res

    return await asyncio.to_thread(_run)


@app.post("/api/chat/approve")
async def chat_approve(body: ApprovalActionBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _run():
        from hq.memory import build_memory_context_block

        store = _get_store(user)
        vault = store.load_vault()
        payload = store.consume_pending_approval(
            body.approvalId, "approved" if body.approved else "rejected"
        )
        if not payload:
            raise HTTPException(status_code=404, detail="Pending approval not found or already processed.")

        sessions = store.list_chat_sessions(limit=50)
        session = next((s for s in sessions if s["id"] == body.sessionId), None)
        if session is None:
            raise HTTPException(status_code=404, detail="Chat session not found.")

        skills = {s["id"]: s for s in store.list_skills()}
        sockets_list = store.load_sockets()
        sockets_by_id = {s["id"]: s for s in sockets_list}

        from dataclasses import fields as _dc_fields

        allowed_fields = {f.name for f in _dc_fields(PendingApproval)}
        pending = PendingApproval(**{k: v for k, v in payload.items() if k in allowed_fields})
        target_agent_key = (pending.socket_id or "").strip() or "coder"

        owner_memories = store.list_memories(limit=120)
        owner_mcp_servers = store.list_mcp_servers(include_secrets=True)
        budget_snap = store.get_usage_summary()
        standing_orders = [
            str(m.get("content") or "").strip()
            for m in owner_memories
            if isinstance(m, dict) and m.get("kind") == "standing_order" and m.get("active", True) and str(m.get("reviewStatus") or "approved") != "pending"
        ]

        # Reconstruct full base_system_prompt (socket mindset + skill + role manual + scoped memory) for Jev revisions
        target_socket = sockets_by_id.get(target_agent_key)
        if target_socket and target_socket.get("mindset"):
            base_system_prompt = str(target_socket["mindset"])
            if body.skillId in skills:
                base_system_prompt += "\n\n" + skills[body.skillId]["prompt"]
            if target_socket["id"] in ("hr", "jev"):
                role_manual = compile_role_operating_manual(target_socket["id"], max_chars=2800)
                if role_manual:
                    base_system_prompt += "\n\n" + role_manual
        else:
            base_system_prompt = skills[body.skillId]["prompt"] if body.skillId in skills else DEFAULT_SYSTEM_PROMPT
        resume_scope = pending.memory_scope or f"session:{session['id'][:32]}"
        base_system_prompt += build_memory_context_block(owner_memories, pending.user_order, scope=resume_scope)

        record_highway_packet(
            user.uid,
            from_node="founder",
            to_node="ceo",
            lane="green" if body.approved else "red",
            kind="approval_decision",
            label=f"{'Approved' if body.approved else 'Rejected'} `{pending.tool}`",
        )
        if target_agent_key != "ceo":
            record_highway_packet(
                user.uid,
                from_node="ceo",
                to_node=target_agent_key,
                lane="green" if body.approved else "red",
                kind="resume" if body.approved else "rejected",
                label=f"Resuming {target_agent_key} ({pending.tool})",
            )

        touched_agents: set[str] = set()

        def _on_status(agent_key: str, phase: str, progress: int, summary: str) -> None:
            target_id = target_agent_key if agent_key in ("tools", "worker") else agent_key
            if target_id != "orchestrator":
                touched_agents.add(target_id)
            _set_agent_state(
                user.uid,
                target_id,
                phase=phase,
                progress=progress,
                summary=summary,
                model=JEV_PROVIDER_NAME if target_id == "jev" else pending.model_label,
            )

        def _on_packet(fn: str, tn: str, lane: str, kind: str, label: str, detail: str = "") -> None:
            record_highway_packet(user.uid, from_node=fn, to_node=tn, lane=lane, kind=kind, label=label, detail=detail)

        use_supervisor_resume = (pending.tool == "ceo_dispatch_plan") or bool(pending.supervisor_state)
        ctrl_key = "orchestrator" if target_agent_key == "ceo" else target_agent_key

        try:
            if use_supervisor_resume:
                outcome = resume_supervised_order(
                    owner_id=user.uid,
                    pending=pending,
                    approved=body.approved,
                    sockets=sockets_list,
                    vault=vault,
                    memories=owner_memories,
                    memory_hook=store.save_memory,
                    mcp_servers=owner_mcp_servers,
                    require_approval=body.requireApproval,
                    on_status=_on_status,
                    on_packet=_on_packet,
                    check_control=lambda: _pop_control(user.uid, "orchestrator"),
                    check_agent_control=lambda sid: _pop_control(user.uid, "orchestrator" if sid == "ceo" else sid),
                    usage_hook=store.record_usage,
                    budget_context=budget_snap,
                )
            else:
                outcome = resume_pending_approval(
                    owner_id=user.uid,
                    pending=pending,
                    approved=body.approved,
                    vault=vault,
                    base_system_prompt=base_system_prompt,
                    require_approval=body.requireApproval,
                    on_status=_on_status,
                    check_control=lambda: _pop_control(user.uid, ctrl_key),
                    memories=owner_memories,
                    memory_hook=store.save_memory,
                    mcp_servers=owner_mcp_servers,
                    usage_hook=store.record_usage,
                    budget_context=budget_snap,
                    standing_orders=standing_orders,
                )
        except Exception:
            _set_agent_state(user.uid, "orchestrator", phase="ready", progress=100, summary="Ready for next order.")
            for aid in touched_agents | {target_agent_key}:
                if aid != "ceo":
                    _set_agent_state(user.uid, aid, phase="idle", progress=0, summary="Stopped after approval error.")
            raise

        if outcome.pending_approval is not None:
            pa = outcome.pending_approval
            if not use_supervisor_resume or not pa.socket_id:
                pa.socket_id = target_agent_key
            if not pa.callsign:
                pa.callsign = str((sockets_by_id.get(pa.socket_id) or {}).get("callsign") or pa.socket_id)
            next_id = store.save_pending_approval(asdict(pa))
            record_highway_packet(
                user.uid,
                from_node=pa.socket_id,
                to_node="ceo",
                lane="red",
                kind="approval",
                label=f"Awaiting approval: {pa.tool}",
            )
            _set_agent_state(
                user.uid,
                "orchestrator",
                phase="awaiting_approval",
                progress=70,
                summary=f"Paused for your approval on `{pa.tool}`.",
                model=pa.model_label,
            )
            return {
                "status": "approval_required",
                "session": session,
                "pendingApproval": {
                    "approvalId": next_id,
                    "tool": pa.tool,
                    "args": pa.args,
                    "step": pa.step,
                    "model": pa.model_label,
                    "socketId": pa.socket_id,
                    "callsign": pa.callsign,
                    "prelaunchBrief": pa.prelaunch_brief,
                },
                "liveAgents": _build_live_summary(user.uid),
            }

        if not outcome.ok:
            record_highway_packet(
                user.uid,
                from_node=target_agent_key,
                to_node="ceo",
                lane="red",
                kind="tool_err",
                label=(outcome.error or "Worker execution failed.")[:110],
            )
            _set_agent_state(user.uid, "orchestrator", phase="ready", progress=100, summary="Ready for next order.")
            for aid in touched_agents | {target_agent_key}:
                if aid != "ceo":
                    _set_agent_state(
                        user.uid,
                        aid,
                        phase="idle",
                        progress=0,
                        summary=f"Last run failed: {(outcome.error or '')[:90]}",
                        model=outcome.model or pending.model_label,
                    )
            raise HTTPException(status_code=400, detail=outcome.error or "Worker execution failed.")

        if outcome.jev_audits:
            if not use_supervisor_resume:
                for ja in outcome.jev_audits:
                    verdict = str(ja.get("verdict") or "").upper()
                    record_highway_packet(
                        user.uid,
                        from_node=target_agent_key,
                        to_node="jev",
                        lane="green",
                        kind="handoff",
                        label="Submitted output to Jev audit",
                    )
                    if verdict in ("FAIL", "BREACH"):
                        record_highway_packet(
                            user.uid,
                            from_node="jev",
                            to_node="ceo" if verdict == "BREACH" else target_agent_key,
                            lane="red",
                            kind="jev_breach" if verdict == "BREACH" else "jev_fail",
                            label=f"Jev {verdict} ({ja.get('score', '—')}/10)",
                        )
                    else:
                        record_highway_packet(
                            user.uid,
                            from_node="jev",
                            to_node="ceo",
                            lane="green",
                            kind="jev_pass",
                            label=f"Jev PASS ({ja.get('score', '—')}/10)",
                        )
            last_a = outcome.jev_audits[-1]
            _set_agent_state(
                user.uid,
                "jev",
                phase="completed",
                progress=100,
                summary=f"Last verdict: {last_a.get('verdict', 'UNKNOWN')} ({last_a.get('score', '—')}/10).",
                model=JEV_PROVIDER_NAME,
            )

        if target_agent_key != "ceo":
            record_highway_packet(
                user.uid,
                from_node=target_agent_key,
                to_node="ceo",
                lane="green",
                kind="deliver",
                label=f"Completed resumed order ({len(outcome.trace)} tool step(s))",
            )
        record_highway_packet(
            user.uid,
            from_node="ceo",
            to_node="founder",
            lane="red" if outcome.compliance_breach else "green",
            kind="alert" if outcome.compliance_breach else "report",
            label="Compliance lockdown reported" if outcome.compliance_breach else "Approved order delivered to Founder",
        )

        _set_agent_state(
            user.uid,
            "orchestrator",
            phase="ready",
            progress=100,
            summary=f"Completed resumed order via {outcome.model}.",
            model=outcome.model,
        )
        if target_agent_key != "ceo":
            _set_agent_state(
                user.uid,
                target_agent_key,
                phase="completed",
                progress=100,
                summary=f"Finished with {len(outcome.trace)} tool step(s).",
                model=outcome.model,
            )

        res = _save_outcome_turn(
            store=store,
            session=session,
            outcome=outcome,
            user_order=pending.user_order,
            worker_choice=body.workerChoice,
            skill_id=body.skillId,
            agent_id="ceo" if use_supervisor_resume else target_agent_key,
        )
        res["liveAgents"] = _build_live_summary(user.uid)
        res["budget"] = store.get_usage_summary()
        return res

    return await asyncio.to_thread(_run)


# ---------- Jev Supreme Judge ----------

@app.post("/api/jev/audit")
async def jev_manual_audit(body: ManualJevBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _run():
        store = _get_store(user)
        vault = store.load_vault()
        res = run_jev_audit(body.task.strip(), body.output.strip(), vault)
        if not res.ok:
            raise HTTPException(status_code=400, detail=res.error)
        saved = store.add_audit_log(
            task=body.task.strip(),
            worker_model="Manual Audit",
            output=body.output.strip(),
            verdict=res.verdict,
            score=res.score,
            grade=res.grade,
            rubric=res.rubric,
            notes=res.report,
            attempt=1,
        )
        return {"audit": saved, "cloneStats": store.get_clone_readiness()}

    return await asyncio.to_thread(_run)


@app.delete("/api/audits/{audit_id}")
async def delete_audit(audit_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, bool]:
    await asyncio.to_thread(lambda: _get_store(user).delete_audit_log(audit_id))
    return {"deleted": True}


# ---------- Skills / Library ----------

@app.post("/api/skills")
async def create_skill(body: SkillBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return await asyncio.to_thread(
        lambda: _get_store(user).save_skill(
            name=body.name,
            description=body.description,
            prompt=body.prompt,
            default_model=body.defaultModel,
        )
    )


@app.put("/api/skills/{skill_id}")
async def update_skill(skill_id: str, body: SkillBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return await asyncio.to_thread(
        lambda: _get_store(user).save_skill(
            name=body.name,
            description=body.description,
            prompt=body.prompt,
            default_model=body.defaultModel,
            skill_id=skill_id,
        )
    )


@app.delete("/api/skills/{skill_id}")
async def delete_skill(skill_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, bool]:
    await asyncio.to_thread(lambda: _get_store(user).delete_skill(skill_id))
    return {"deleted": True}


@app.post("/api/skills/seed")
async def seed_skills(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _run():
        store = _get_store(user)
        added = store.seed_starter_skills()
        return {"added": added, "skills": store.list_skills()}

    return await asyncio.to_thread(_run)


# ---------- Secret Room (Encrypted) ----------

@app.post("/api/secrets")
async def create_secret(body: SecretLogBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return await asyncio.to_thread(
        lambda: _get_store(user).save_secret_log(title=body.title, body=body.body)
    )


@app.put("/api/secrets/{log_id}")
async def update_secret(log_id: str, body: SecretLogBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return await asyncio.to_thread(
        lambda: _get_store(user).save_secret_log(title=body.title, body=body.body, log_id=log_id)
    )


@app.delete("/api/secrets/{log_id}")
async def delete_secret(log_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, bool]:
    await asyncio.to_thread(lambda: _get_store(user).delete_secret_log(log_id))
    return {"deleted": True}


# ---------- Master Vault (Encrypted) ----------

@app.put("/api/vault/standard")
async def save_standard_key(body: StandardKeyBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    if body.provider not in STANDARD_KEY_MAP:
        raise HTTPException(status_code=400, detail=f"Unknown provider: {body.provider}")

    def _run():
        store = _get_store(user)
        vault = store.load_vault()
        vault[STANDARD_KEY_MAP[body.provider]] = body.apiKey.strip()
        saved = store.save_vault(vault)
        return {
            "providers": _provider_status_list(saved),
            "models": ["Auto-Route"] + get_all_models(saved),
            "jevOnline": is_model_configured(f"Custom: {JEV_PROVIDER_NAME}", saved),
        }

    return await asyncio.to_thread(_run)


@app.put("/api/vault/custom")
async def save_custom_api(body: CustomApiBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    ok_url, url_msg = validate_http_url(body.baseUrl)
    if not ok_url:
        raise HTTPException(status_code=400, detail=url_msg)

    def _run():
        store = _get_store(user)
        vault = store.load_vault()
        customs = vault.get("CUSTOM_APIS", {})
        is_jev = body.originalName == JEV_PROVIDER_NAME or body.name.strip() == JEV_PROVIDER_NAME
        final_name = JEV_PROVIDER_NAME if is_jev else body.name.strip()
        existing = customs.get(body.originalName or final_name, {})
        final_key = body.apiKey.strip() or existing.get("api_key", "")
        if not final_key:
            raise HTTPException(status_code=400, detail="API key is required.")
        if body.originalName and body.originalName != final_name and body.originalName != JEV_PROVIDER_NAME:
            customs.pop(body.originalName, None)
        customs[final_name] = {
            "base_url": url_msg,
            "model": body.model.strip(),
            "api_key": final_key,
        }
        vault["CUSTOM_APIS"] = customs
        saved = store.save_vault(vault)
        return {
            "providers": _provider_status_list(saved),
            "models": ["Auto-Route"] + get_all_models(saved),
            "jevOnline": is_model_configured(f"Custom: {JEV_PROVIDER_NAME}", saved),
        }

    return await asyncio.to_thread(_run)


@app.delete("/api/vault/custom/{name}")
async def delete_custom_api(name: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    if name == JEV_PROVIDER_NAME:
        raise HTTPException(status_code=400, detail=f"{JEV_PROVIDER_NAME} cannot be deleted.")

    def _run():
        store = _get_store(user)
        vault = store.load_vault()
        vault.get("CUSTOM_APIS", {}).pop(name, None)
        saved = store.save_vault(vault)
        return {
            "providers": _provider_status_list(saved),
            "models": ["Auto-Route"] + get_all_models(saved),
            "jevOnline": is_model_configured(f"Custom: {JEV_PROVIDER_NAME}", saved),
        }

    return await asyncio.to_thread(_run)


@app.post("/api/vault/test")
async def test_provider(body: TestProviderBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _run():
        store = _get_store(user)
        vault = store.load_vault()
        ok, detail = test_provider_connection(body.provider, vault, is_custom=body.isCustom)
        return {"ok": ok, "detail": detail}

    return await asyncio.to_thread(_run)


# ---------- Personal Clone Dataset Export & Phase 2 Starter Kit ----------

@app.get("/api/clone/export")
async def export_clone_dataset(
    min_score: float = 0.0, user: AuthUser = Depends(get_current_user)
) -> PlainTextResponse:
    clamped = max(0.0, min(10.0, float(min_score)))
    content = await asyncio.to_thread(lambda: _get_store(user).export_clone_jsonl(min_score=clamped))
    return PlainTextResponse(
        content=content,
        media_type="application/x-ndjson",
        headers={"Content-Disposition": 'attachment; filename="botfather_clone_training.jsonl"'},
    )


@app.get("/api/clone/train-script")
async def download_clone_train_script(
    model_key: str = "qwen3b", user: AuthUser = Depends(get_current_user)
) -> PlainTextResponse:
    from hq.clone_kit import build_unsloth_training_script

    _ = user
    return PlainTextResponse(
        content=build_unsloth_training_script(model_key),
        media_type="text/x-python",
        headers={"Content-Disposition": 'attachment; filename="train_personal_clone.py"'},
    )


@app.get("/api/clone/mesh-script")
async def download_local_mesh_script(user: AuthUser = Depends(get_current_user)) -> PlainTextResponse:
    from hq.clone_kit import build_local_mesh_agent_script

    _ = user
    return PlainTextResponse(
        content=build_local_mesh_agent_script(),
        media_type="text/x-python",
        headers={"Content-Disposition": 'attachment; filename="local_mesh_agent.py"'},
    )


# ---------- Live Multi-Provider & OpenRouter Model Catalog ----------

@app.get("/api/models/live-catalog")
async def get_live_model_catalog(
    refresh: bool = False, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    from hq.model_catalog import fetch_openrouter_live_models

    _ = user
    return await asyncio.to_thread(lambda: fetch_openrouter_live_models(force_refresh=refresh))


# ---------- Personal Memory & Standing Orders ----------

class MemoryUpsertBody(BaseModel):
    kind: str = "fact"
    title: str = ""
    content: str = Field(..., min_length=1, max_length=2400)
    tags: list[str] = Field(default_factory=list)
    importance: int = Field(default=3, ge=1, le=5)
    active: bool = True
    scope: str = "global"
    reviewStatus: str = "approved"


@app.get("/api/memories")
async def list_memories_api(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    items = await asyncio.to_thread(lambda: _get_store(user).list_memories())
    return {"memories": items}


@app.post("/api/memories")
async def create_memory_api(body: MemoryUpsertBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _save():
        store = _get_store(user)
        item = store.save_memory(body.model_dump())
        return {"memory": item, "memories": store.list_memories()}

    return await asyncio.to_thread(_save)


@app.put("/api/memories/{memory_id}")
async def update_memory_api(
    memory_id: str, body: MemoryUpsertBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    def _save():
        store = _get_store(user)
        item = store.save_memory(body.model_dump(), memory_id=memory_id)
        return {"memory": item, "memories": store.list_memories()}

    return await asyncio.to_thread(_save)


@app.delete("/api/memories/{memory_id}")
async def delete_memory_api(memory_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _del():
        store = _get_store(user)
        store.delete_memory(memory_id)
        return {"memories": store.list_memories()}

    return await asyncio.to_thread(_del)


# ---------- Autonomous Personal Automations, Cron & Webhooks ----------

class AutomationUpsertBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = ""
    prompt: str = Field(..., min_length=1, max_length=8000)
    triggerType: str = "schedule"
    cron: str = "0 8 * * *"
    socketId: str = "researcher"
    model: str = "Auto-Route"
    tools: list[str] = Field(default_factory=lambda: ["web_search", "memory_search", "memory_save"])
    activeHoursStart: int | None = None
    activeHoursEnd: int | None = None
    allowNoReply: bool = True
    notifyWebhookUrl: str = ""
    enabled: bool = True


@app.get("/api/automations")
async def list_automations_api(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _load():
        store = _get_store(user)
        items = store.list_automations()
        _update_org_cache(user.uid, automations=items)
        return {
            "automations": items,
            "runs": store.list_automation_runs(limit=30),
        }

    return await asyncio.to_thread(_load)


@app.post("/api/automations")
async def create_automation_api(
    body: AutomationUpsertBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    def _save():
        store = _get_store(user)
        item = store.save_automation(body.model_dump())
        items = store.list_automations()
        _update_org_cache(user.uid, automations=items)
        return {"automation": item, "automations": items, "liveAgents": _build_live_summary(user.uid)}

    return await asyncio.to_thread(_save)


@app.put("/api/automations/{auto_id}")
async def update_automation_api(
    auto_id: str, body: AutomationUpsertBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    def _save():
        store = _get_store(user)
        item = store.save_automation(body.model_dump(), automation_id=auto_id)
        items = store.list_automations()
        _update_org_cache(user.uid, automations=items)
        return {"automation": item, "automations": items, "liveAgents": _build_live_summary(user.uid)}

    return await asyncio.to_thread(_save)


@app.delete("/api/automations/{auto_id}")
async def delete_automation_api(auto_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _del():
        store = _get_store(user)
        store.delete_automation(auto_id)
        items = store.list_automations()
        _update_org_cache(user.uid, automations=items)
        return {"automations": items, "liveAgents": _build_live_summary(user.uid)}

    return await asyncio.to_thread(_del)


@app.post("/api/automations/{auto_id}/run")
async def run_automation_now_api(auto_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    from hq.automations import execute_automation_run

    def _run():
        store = _get_store(user)
        auto = store.get_automation(auto_id)
        if not auto:
            raise HTTPException(status_code=404, detail="Automation not found.")
        vault = store.load_vault()
        sockets = store.load_sockets()
        memories = store.list_memories(limit=120)
        mcp_servers = store.list_mcp_servers(include_secrets=True)
        target_sid = str(auto.get("socketId") or "researcher").strip() or "researcher"
        auto_name = str(auto.get("name") or "Routine")[:80]
        record_highway_packet(
            user.uid,
            from_node="ceo",
            to_node="ops_cron",
            lane="green",
            kind="routine_start",
            label=f"Run routine: {auto_name}",
        )
        run_rec = execute_automation_run(
            owner_id=user.uid,
            automation=auto,
            sockets=sockets,
            memories=memories,
            mcp_servers=mcp_servers,
            vault=vault,
            trigger_source="manual",
            respect_quiet_hours=False,
            memory_hook=store.save_memory,
        )
        saved_run = store.log_automation_run(run_rec)
        run_status = str(saved_run.get("status") or "completed").lower()
        is_err = run_status in ("error", "failed")
        record_highway_packet(
            user.uid,
            from_node="ops_cron",
            to_node="ceo" if is_err else target_sid,
            lane="red" if is_err else "green",
            kind="routine_err" if is_err else "routine_done",
            label=f"{auto_name}: {run_status}",
        )
        items = store.list_automations()
        _update_org_cache(user.uid, sockets=sockets, automations=items)
        return {
            "run": saved_run,
            "automations": items,
            "runs": store.list_automation_runs(limit=30),
            "liveAgents": _build_live_summary(user.uid),
        }

    return await asyncio.to_thread(_run)


@app.post("/api/webhooks/{automation_id}")
async def incoming_automation_webhook(
    automation_id: str,
    request: Request,
    x_webhook_secret: str | None = Header(default=None),
) -> dict[str, Any]:
    """Authenticated external webhook trigger for n8n, Telegram, Zapier, GitHub, or Apple Shortcuts."""
    import secrets as _secrets
    from hq.automations import execute_automation_run
    from hq.storage import lookup_automation_doc_unscoped

    provided = (x_webhook_secret or request.query_params.get("secret") or "").strip()
    if not provided:
        raise HTTPException(status_code=401, detail="Missing webhook secret.")

    try:
        raw_body = await request.json()
        event_payload = raw_body if isinstance(raw_body, dict) else {"data": raw_body}
    except Exception:
        event_payload = {}

    def _run():
        auto = lookup_automation_doc_unscoped(automation_id)
        if not auto or not auto.get("enabled", True):
            raise HTTPException(status_code=404, detail="Automation webhook not found or disabled.")
        expected = str(auto.get("webhookSecret") or "")
        if not expected or not _secrets.compare_digest(expected, provided):
            raise HTTPException(status_code=403, detail="Invalid webhook secret.")

        owner_id = str(auto.get("ownerId") or "")
        if not owner_id:
            raise HTTPException(status_code=500, detail="Automation missing owner scope.")
        store = HQStore(owner_id)
        run_rec = execute_automation_run(
            owner_id=owner_id,
            automation=auto,
            sockets=store.load_sockets(),
            memories=store.list_memories(limit=120),
            mcp_servers=store.list_mcp_servers(include_secrets=True),
            vault=store.load_vault(),
            trigger_source="webhook",
            event_payload=event_payload,
            respect_quiet_hours=True,
            memory_hook=store.save_memory,
        )
        saved_run = store.log_automation_run(run_rec)
        return {"ok": True, "status": saved_run.get("status"), "runId": saved_run.get("id")}

    return await asyncio.to_thread(_run)


@app.post("/api/automations/tick")
async def scheduler_automations_tick(
    x_scheduler_token: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    """Authenticated cron tick endpoint (accepts owner Bearer token or derived Cloud Scheduler token)."""
    import hashlib
    import os
    import secrets as _secrets
    from hq.automations import cron_matches_now, execute_automation_run
    from hq.storage import list_due_scheduled_automations

    authed = False
    if authorization and authorization.startswith("Bearer "):
        out = verify_single_user_token(authorization[7:].strip())
        authed = bool(out.authenticated)
    elif x_scheduler_token:
        master = os.environ.get("VAULT_MASTER_KEY", "").strip()
        if master:
            expected_tok = hashlib.sha256(f"botfather-scheduler:{master}".encode("utf-8")).hexdigest()[:40]
            authed = _secrets.compare_digest(expected_tok, x_scheduler_token.strip())

    if not authed:
        raise HTTPException(status_code=401, detail="Unauthorized scheduler tick.")

    def _tick():
        due = list_due_scheduled_automations()
        executed = 0
        results: list[dict[str, Any]] = []
        for auto in due:
            if not cron_matches_now(str(auto.get("cron") or "")):
                continue
            owner_id = str(auto.get("ownerId") or "")
            if not owner_id:
                continue
            store = HQStore(owner_id)
            run_rec = execute_automation_run(
                owner_id=owner_id,
                automation=auto,
                sockets=store.load_sockets(),
                memories=store.list_memories(limit=120),
                mcp_servers=store.list_mcp_servers(include_secrets=True),
                vault=store.load_vault(),
                trigger_source="schedule",
                respect_quiet_hours=True,
                memory_hook=store.save_memory,
            )
            saved = store.log_automation_run(run_rec)
            executed += 1
            results.append({"automationId": auto["id"], "status": saved.get("status")})
        return {"checked": len(due), "executed": executed, "results": results}

    return await asyncio.to_thread(_tick)


# ---------- Remote MCP ("USB-C for Agents") Connectors ----------

class McpServerUpsertBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    url: str = Field(..., min_length=8, max_length=500)
    authHeader: str = "Authorization"
    authToken: str = ""
    clearAuth: bool = False
    enabled: bool = True
    requireApproval: bool = True


@app.get("/api/mcp")
async def list_mcp_api(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    items = await asyncio.to_thread(lambda: _get_store(user).list_mcp_servers(include_secrets=False))
    _update_org_cache(user.uid, mcp_servers=items)
    return {"mcpServers": items}


@app.post("/api/mcp")
async def create_mcp_api(body: McpServerUpsertBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    ok_url, msg = validate_http_url(body.url)
    if not ok_url:
        raise HTTPException(status_code=400, detail=msg)

    def _save():
        store = _get_store(user)
        item = store.save_mcp_server(body.model_dump())
        items = store.list_mcp_servers(include_secrets=False)
        _update_org_cache(user.uid, mcp_servers=items)
        return {"mcpServer": item, "mcpServers": items, "liveAgents": _build_live_summary(user.uid)}

    return await asyncio.to_thread(_save)


@app.put("/api/mcp/{server_id}")
async def update_mcp_api(
    server_id: str, body: McpServerUpsertBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    ok_url, msg = validate_http_url(body.url)
    if not ok_url:
        raise HTTPException(status_code=400, detail=msg)

    def _save():
        store = _get_store(user)
        item = store.save_mcp_server(body.model_dump(), server_id=server_id)
        items = store.list_mcp_servers(include_secrets=False)
        _update_org_cache(user.uid, mcp_servers=items)
        return {"mcpServer": item, "mcpServers": items, "liveAgents": _build_live_summary(user.uid)}

    return await asyncio.to_thread(_save)


@app.delete("/api/mcp/{server_id}")
async def delete_mcp_api(server_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _del():
        store = _get_store(user)
        store.delete_mcp_server(server_id)
        items = store.list_mcp_servers(include_secrets=False)
        _update_org_cache(user.uid, mcp_servers=items)
        return {"mcpServers": items, "liveAgents": _build_live_summary(user.uid)}

    return await asyncio.to_thread(_del)


@app.post("/api/mcp/{server_id}/discover")
async def discover_mcp_api(server_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    from hq.mcp_client import discover_mcp_tools

    def _discover():
        store = _get_store(user)
        servers = store.list_mcp_servers(include_secrets=True)
        srv = next((s for s in servers if s["id"] == server_id), None)
        if not srv:
            raise HTTPException(status_code=404, detail="MCP server not found.")
        ok, tools, status_msg = discover_mcp_tools(srv)
        updated = store.save_mcp_server(
            {
                "name": srv["name"],
                "url": srv["url"],
                "authHeader": srv["authHeader"],
                "enabled": srv["enabled"],
                "requireApproval": srv["requireApproval"],
                "tools": tools if ok else srv.get("tools", []),
                "lastStatus": status_msg,
            },
            server_id=server_id,
        )
        items = store.list_mcp_servers(include_secrets=False)
        _update_org_cache(user.uid, mcp_servers=items)
        record_highway_packet(
            user.uid,
            from_node="ops_mcp",
            to_node="ceo",
            lane="green" if ok else "red",
            kind="mcp_discover" if ok else "mcp_err",
            label=f"MCP {srv['name']}: {len(tools) if ok else 0} tools"[:100],
        )
        return {
            "ok": ok,
            "message": status_msg,
            "mcpServer": updated,
            "mcpServers": items,
            "liveAgents": _build_live_summary(user.uid),
        }

    return await asyncio.to_thread(_discover)


# ---------- Persistent Multi-Step Goals (Plan-Execute-Checkpoint) ----------

class GoalCreateBody(BaseModel):
    title: str = ""
    objective: str = Field(..., min_length=3, max_length=8000)
    runImmediately: bool = False
    autoJev: bool = True


@app.get("/api/goals")
async def list_goals_api(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    items = await asyncio.to_thread(lambda: _get_store(user).list_goals())
    return {"goals": items}


@app.post("/api/goals")
async def create_goal_api(body: GoalCreateBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    from hq.goals import execute_goal_with_checkpoints, plan_goal_steps

    def _create():
        store = _get_store(user)
        vault = store.load_vault()
        sockets = store.load_sockets()
        _update_org_cache(user.uid, sockets=sockets)
        memories = store.list_memories(limit=120)
        ok, steps, planner_model, err = plan_goal_steps(
            objective=body.objective,
            sockets=sockets,
            memories=memories,
            vault=vault,
        )
        if not ok:
            raise HTTPException(status_code=400, detail=err or "Goal planning failed.")
        goal = store.save_goal(
            {
                "title": body.title.strip() or body.objective.strip().splitlines()[0][:80],
                "objective": body.objective.strip(),
                "plannerModel": planner_model,
                "status": "planned",
                "steps": steps,
            }
        )
        if body.runImmediately:
            mcp_servers = store.list_mcp_servers(include_secrets=True)
            budget_snap = store.get_usage_summary()
            touched: set[str] = set()

            def _on_goal_status(sid: str, phase: str, progress: int, summary: str, model_name: str) -> None:
                touched.add(sid)
                _set_agent_state(user.uid, sid, phase=phase, progress=progress, summary=summary, model=model_name)

            def _on_goal_packet(fn: str, tn: str, lane: str, kind: str, label: str, detail: str = "") -> None:
                record_highway_packet(user.uid, from_node=fn, to_node=tn, lane=lane, kind=kind, label=label, detail=detail)

            try:
                goal = execute_goal_with_checkpoints(
                    owner_id=user.uid,
                    goal=goal,
                    sockets=sockets,
                    memories=memories,
                    mcp_servers=mcp_servers,
                    vault=vault,
                    auto_jev=body.autoJev,
                    on_checkpoint=lambda g: store.save_goal(g, goal_id=g["id"]),
                    memory_hook=store.save_memory,
                    on_status=_on_goal_status,
                    on_packet=_on_goal_packet,
                    usage_hook=store.record_usage,
                    budget_context=budget_snap,
                )
            finally:
                for sid in touched:
                    _set_agent_state(user.uid, sid, phase="ready", progress=100, summary="Goal step cycle finished.")
                _set_agent_state(user.uid, "orchestrator", phase="ready", progress=100, summary="Ready for next directive.")
        return {
            "goal": goal,
            "goals": store.list_goals(),
            "liveAgents": _build_live_summary(user.uid),
            "budget": store.get_usage_summary(),
        }

    return await asyncio.to_thread(_create)


@app.post("/api/goals/{goal_id}/execute")
async def execute_or_resume_goal_api(goal_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    from hq.goals import execute_goal_with_checkpoints

    def _exec():
        store = _get_store(user)
        goal = store.get_goal(goal_id)
        if not goal:
            raise HTTPException(status_code=404, detail="Goal not found.")
        sockets = store.load_sockets()
        _update_org_cache(user.uid, sockets=sockets)
        budget_snap = store.get_usage_summary()
        touched: set[str] = set()

        def _on_goal_status(sid: str, phase: str, progress: int, summary: str, model_name: str) -> None:
            touched.add(sid)
            _set_agent_state(user.uid, sid, phase=phase, progress=progress, summary=summary, model=model_name)

        def _on_goal_packet(fn: str, tn: str, lane: str, kind: str, label: str, detail: str = "") -> None:
            record_highway_packet(user.uid, from_node=fn, to_node=tn, lane=lane, kind=kind, label=label, detail=detail)

        try:
            updated = execute_goal_with_checkpoints(
                owner_id=user.uid,
                goal=goal,
                sockets=sockets,
                memories=store.list_memories(limit=120),
                mcp_servers=store.list_mcp_servers(include_secrets=True),
                vault=store.load_vault(),
                auto_jev=True,
                on_checkpoint=lambda g: store.save_goal(g, goal_id=g["id"]),
                memory_hook=store.save_memory,
                on_status=_on_goal_status,
                on_packet=_on_goal_packet,
                usage_hook=store.record_usage,
                budget_context=budget_snap,
            )
        finally:
            for sid in touched:
                _set_agent_state(user.uid, sid, phase="ready", progress=100, summary="Goal step cycle finished.")
            _set_agent_state(user.uid, "orchestrator", phase="ready", progress=100, summary="Ready for next directive.")
        return {
            "goal": updated,
            "goals": store.list_goals(),
            "liveAgents": _build_live_summary(user.uid),
            "budget": store.get_usage_summary(),
        }

    return await asyncio.to_thread(_exec)


@app.delete("/api/goals/{goal_id}")
async def delete_goal_api(goal_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _del():
        store = _get_store(user)
        store.delete_goal(goal_id)
        return {"goals": store.list_goals()}

    return await asyncio.to_thread(_del)


# ---------- Self-Learning Skill Drafts Workshop ----------

class SkillDistillBody(BaseModel):
    topic: str = Field(..., min_length=2, max_length=160)
    notes: str = Field(..., min_length=5, max_length=8000)


@app.get("/api/skill-drafts")
async def list_skill_drafts_api(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    items = await asyncio.to_thread(lambda: _get_store(user).list_skill_drafts())
    return {"skillDrafts": items}


@app.post("/api/skill-drafts/distill")
async def distill_skill_draft_api(
    body: SkillDistillBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    from hq.goals import distill_skill_draft

    def _distill():
        store = _get_store(user)
        ok, draft_data, err = distill_skill_draft(
            topic=body.topic,
            transcript_or_notes=body.notes,
            vault=store.load_vault(),
        )
        if not ok:
            raise HTTPException(status_code=400, detail=err or "Could not distill skill draft.")
        saved = store.save_skill_draft(draft_data)
        return {"draft": saved, "skillDrafts": store.list_skill_drafts()}

    return await asyncio.to_thread(_distill)


@app.post("/api/skill-drafts/{draft_id}/approve")
async def approve_skill_draft_api(draft_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _approve():
        store = _get_store(user)
        drafts = store.list_skill_drafts()
        draft = next((d for d in drafts if d["id"] == draft_id), None)
        if not draft:
            raise HTTPException(status_code=404, detail="Skill draft not found.")
        skill = store.save_skill(
            name=draft["name"],
            description=draft.get("description", ""),
            prompt=draft["prompt"],
            default_model=draft.get("defaultModel", "Auto-Route"),
        )
        store.delete_skill_draft(draft_id)
        return {
            "skill": skill,
            "skills": store.list_skills(),
            "skillDrafts": store.list_skill_drafts(),
        }

    return await asyncio.to_thread(_approve)


@app.delete("/api/skill-drafts/{draft_id}")
async def delete_skill_draft_api(draft_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _del():
        store = _get_store(user)
        store.delete_skill_draft(draft_id)
        return {"skillDrafts": store.list_skill_drafts()}

    return await asyncio.to_thread(_del)


# ---------- Budget Spend Shield & Usage Ledger ----------

class BudgetUpdateBody(BaseModel):
    dailyCapUsd: float = Field(default=2.0, ge=0.1, le=500.0)
    perRunCapUsd: float = Field(default=0.25, ge=0.02, le=50.0)
    monthlyCapUsd: float = Field(default=15.0, ge=0.5, le=2000.0)
    autoDowngrade: bool = True
    blockOverDailyCap: bool = True


@app.get("/api/budget")
async def get_budget_api(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    return await asyncio.to_thread(lambda: _get_store(user).get_usage_summary())


@app.put("/api/budget")
async def update_budget_api(body: BudgetUpdateBody, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _save():
        store = _get_store(user)
        store.save_budget_settings(body.model_dump())
        return store.get_usage_summary()

    return await asyncio.to_thread(_save)


# ---------- Hybrid Self-Enhancing Blueprint Project Factory ----------

class BlueprintFactoryBody(BaseModel):
    projectName: str = ""
    idea: str = Field(..., min_length=3, max_length=12000)
    mode: str = "auto_api"  # "auto_api" | "claude_app_handoff" | "import_blueprint"
    importedBlueprint: str = ""
    enhancerModel: str = "Auto-Enhancer"
    startBuildImmediately: bool = True
    autoJev: bool = True


class BlueprintImportEnhancedBody(BaseModel):
    enhancedBlueprint: str = Field(..., min_length=10, max_length=32000)
    startBuildImmediately: bool = True
    autoJev: bool = True


@app.post("/api/blueprints/factory")
async def launch_blueprint_factory_api(
    body: BlueprintFactoryBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    from hq.blueprint_pipeline import draft_and_enhance_blueprint, execute_blueprint_build
    from hq.budget import evaluate_budget_guard

    def _run():
        store = _get_store(user)
        vault = store.load_vault()
        budget_snap = store.get_usage_summary()
        allowed, _, note = evaluate_budget_guard(
            requested_model="DeepSeek Flash (V4.1)",
            today_usd=budget_snap["todayUsd"],
            month_usd=budget_snap["monthUsd"],
            run_usd=0.0,
            settings=budget_snap["settings"],
            vault=vault,
        )
        if not allowed:
            raise HTTPException(status_code=402, detail=note)

        sockets = store.load_sockets()
        _update_org_cache(user.uid, sockets=sockets)
        memories = store.list_memories(limit=120)
        record_highway_packet(
            user.uid,
            from_node="founder",
            to_node="ceo",
            lane="green",
            kind="order",
            label=f"Blueprint Factory: {(body.projectName or body.idea)[:80]}",
        )
        record_highway_packet(
            user.uid,
            from_node="ceo",
            to_node="planner",
            lane="green",
            kind="delegate",
            label="Drafting & hardening BLUEPRINT.md",
        )
        ok, goal_payload, err = draft_and_enhance_blueprint(
            owner_id=user.uid,
            project_name=body.projectName,
            idea=body.idea,
            mode=body.mode,
            imported_blueprint=body.importedBlueprint,
            enhancer_model_choice=body.enhancerModel,
            sockets=sockets,
            memories=memories,
            vault=vault,
            usage_hook=store.record_usage,
        )
        if not ok:
            record_highway_packet(
                user.uid,
                from_node="planner",
                to_node="ceo",
                lane="red",
                kind="alert",
                label=(err or "Blueprint factory failed.")[:110],
            )
            raise HTTPException(status_code=400, detail=err or "Blueprint factory failed.")

        saved_goal = store.save_goal(goal_payload)

        if body.startBuildImmediately and body.mode != "claude_app_handoff":
            record_highway_packet(
                user.uid,
                from_node="planner",
                to_node="coder",
                lane="green",
                kind="handoff",
                label=f"Blueprint ready -> building {saved_goal.get('title', 'project')}",
            )
            mcp_servers = store.list_mcp_servers(include_secrets=True)
            saved_goal = execute_blueprint_build(
                owner_id=user.uid,
                goal=saved_goal,
                sockets=sockets,
                memories=memories,
                mcp_servers=mcp_servers,
                vault=vault,
                auto_jev=body.autoJev,
                on_checkpoint=lambda g: store.save_goal(g, goal_id=g["id"]),
                memory_hook=store.save_memory,
                usage_hook=store.record_usage,
                budget_context=budget_snap,
            )

        return {
            "goal": saved_goal,
            "goals": store.list_goals(),
            "budget": store.get_usage_summary(),
            "liveAgents": _build_live_summary(user.uid),
        }

    return await asyncio.to_thread(_run)


@app.post("/api/blueprints/{goal_id}/import-enhanced")
async def import_enhanced_blueprint_api(
    goal_id: str, body: BlueprintImportEnhancedBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    from hq.blueprint_pipeline import execute_blueprint_build, parse_steps_from_blueprint
    from hq.config import sanitize_slug
    from hq.tools import get_workspace_root, tool_workspace_write

    def _run():
        store = _get_store(user)
        goal = store.get_goal(goal_id)
        if not goal:
            raise HTTPException(status_code=404, detail="Blueprint mission not found.")
        slug = str(goal.get("projectSlug") or sanitize_slug(goal.get("title") or "project"))[:40]
        root = get_workspace_root(user.uid)
        tool_workspace_write(root, f"projects/{slug}/BLUEPRINT_ENHANCED.md", body.enhancedBlueprint.strip())
        steps = parse_steps_from_blueprint(body.enhancedBlueprint.strip(), slug, str(goal.get("objective") or ""))
        goal["enhancedBlueprint"] = body.enhancedBlueprint.strip()
        goal["blueprintPath"] = f"projects/{slug}/BLUEPRINT_ENHANCED.md"
        goal["enhancerModel"] = "Claude App (Owner Handoff)"
        goal["steps"] = steps
        goal["status"] = "planned"
        saved_goal = store.save_goal(goal, goal_id=goal_id)
        record_highway_packet(
            user.uid,
            from_node="planner",
            to_node="coder",
            lane="green",
            kind="handoff",
            label=f"Enhanced Blueprint imported ({len(steps)} steps)",
        )

        if body.startBuildImmediately:
            saved_goal = execute_blueprint_build(
                owner_id=user.uid,
                goal=saved_goal,
                sockets=store.load_sockets(),
                memories=store.list_memories(limit=120),
                mcp_servers=store.list_mcp_servers(include_secrets=True),
                vault=store.load_vault(),
                auto_jev=body.autoJev,
                on_checkpoint=lambda g: store.save_goal(g, goal_id=g["id"]),
                memory_hook=store.save_memory,
                usage_hook=store.record_usage,
                budget_context=store.get_usage_summary(),
            )

        return {
            "goal": saved_goal,
            "goals": store.list_goals(),
            "budget": store.get_usage_summary(),
            "liveAgents": _build_live_summary(user.uid),
        }

    return await asyncio.to_thread(_run)


@app.post("/api/blueprints/{goal_id}/build")
async def execute_blueprint_build_api(goal_id: str, user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    from hq.blueprint_pipeline import execute_blueprint_build

    def _run():
        store = _get_store(user)
        goal = store.get_goal(goal_id)
        if not goal:
            raise HTTPException(status_code=404, detail="Blueprint mission not found.")
        record_highway_packet(
            user.uid,
            from_node="ceo",
            to_node="coder",
            lane="green",
            kind="delegate",
            label=f"Executing blueprint build: {goal.get('title', 'project')[:70]}",
        )
        updated = execute_blueprint_build(
            owner_id=user.uid,
            goal=goal,
            sockets=store.load_sockets(),
            memories=store.list_memories(limit=120),
            mcp_servers=store.list_mcp_servers(include_secrets=True),
            vault=store.load_vault(),
            auto_jev=True,
            on_checkpoint=lambda g: store.save_goal(g, goal_id=g["id"]),
            memory_hook=store.save_memory,
            usage_hook=store.record_usage,
            budget_context=store.get_usage_summary(),
        )
        lane = "green" if updated.get("status") == "completed" else "red"
        record_highway_packet(
            user.uid,
            from_node="coder",
            to_node="jev" if lane == "green" else "ceo",
            lane=lane,
            kind="handoff" if lane == "green" else "alert",
            label=f"Blueprint build {updated.get('status', 'done')}",
        )
        return {
            "goal": updated,
            "goals": store.list_goals(),
            "budget": store.get_usage_summary(),
            "liveAgents": _build_live_summary(user.uid),
        }

    return await asyncio.to_thread(_run)


# ---------- Agent OS, HR-01 Skill Research & Upgrade Proposals ----------

@app.get("/api/agent-os")
async def get_agent_os_api(user: AuthUser = Depends(get_current_user)) -> dict[str, Any]:
    def _load():
        store = _get_store(user)
        live = _build_live_summary(user.uid)
        company_map = live.get("companyMap") or {}
        employees = company_map.get("employees") or []
        packets = company_map.get("packets") or []
        audits = store.list_audit_logs(limit=60)
        usage_summary = store.get_usage_summary()
        scorecards = compute_employee_health_scorecards(
            employees,
            audits=audits,
            packets=packets,
            usage_rows=usage_summary.get("recent") or [],
        )
        return {
            "summary": get_os_summary(),
            "skills": list_role_skills("all"),
            "healthScorecards": scorecards,
            "upgradeProposals": store.list_upgrade_proposals(limit=30),
            "meetingRoom": get_meeting_state(user.uid),
        }

    return await asyncio.to_thread(_load)


@app.post("/api/hr/research-skill")
async def hr_research_skill_api(
    body: HrResearchSkillBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    def _run():
        from hq.budget import evaluate_budget_guard

        store = _get_store(user)
        vault = store.load_vault()
        budget_snap = store.get_usage_summary()
        req_model = select_auto_route_model(body.topic, vault)
        allowed_budget, _guarded_model, budget_note = evaluate_budget_guard(
            requested_model=req_model,
            today_usd=budget_snap["todayUsd"],
            month_usd=budget_snap["monthUsd"],
            run_usd=0.0,
            settings=budget_snap["settings"],
            vault=vault,
        )
        if not allowed_budget:
            record_highway_packet(
                user.uid,
                from_node="hr",
                to_node="founder",
                lane="red",
                kind="budget_block",
                label="Spend Shield paused HR skill research",
                detail=budget_note[:160],
            )
            raise HTTPException(status_code=402, detail=budget_note)

        memories = store.list_memories(limit=120)
        lessons = [
            m for m in memories
            if m.get("kind") == "lesson" and m.get("active", True) and str(m.get("reviewStatus") or "approved") != "pending"
        ]
        _set_agent_state(user.uid, "hr", phase="thinking", progress=35, summary=f"Researching SKILL.md for: {body.topic[:70]}")
        record_highway_packet(
            user.uid,
            from_node="founder",
            to_node="hr",
            lane="green",
            kind="order",
            label=f"HR skill research: {body.topic[:70]}",
        )
        try:
            ok, skill_draft, note = research_and_draft_skill(
                body.topic,
                role_hint=body.roleHint,
                vault=vault,
                allowed_tools=body.allowedTools or None,
                lessons=lessons,
                usage_hook=store.record_usage,
            )
        finally:
            _set_agent_state(user.uid, "hr", phase="ready", progress=100, summary="Skill research & security vetting complete.")

        if not ok:
            record_highway_packet(
                user.uid,
                from_node="hr",
                to_node="ceo",
                lane="red",
                kind="alert",
                label=f"HR vetting blocked skill: {note[:80]}",
            )
            raise HTTPException(status_code=400, detail=note)

        prop = draft_upgrade_proposal_bullets(
            target_id=body.roleHint if body.roleHint in ("ceo", "hr", "jev", "coder", "planner", "researcher", "strategist") else "ceo",
            target_name=body.roleHint.upper(),
            title=f"Install Vetted Skill · {skill_draft['name']}",
            evidence=f"HR-01 researched public best practices for '{body.topic[:90]}'.",
            proposed_change=f"Install pure-Markdown SKILL.md '{skill_draft['name']}' (tools: {', '.join(skill_draft.get('tools') or [])}).",
            cost_note=f"Draft cost ${skill_draft.get('costUsd', 0.0):.4f}; security vetting: {note}.",
            kpi_target="Improves specialist first-pass Jev score without adding raw scripts.",
            kind="skill_install",
            skill_draft=skill_draft,
        )
        saved_prop = store.save_upgrade_proposal(prop)
        record_highway_packet(
            user.uid,
            from_node="hr",
            to_node="founder",
            lane="green",
            kind="report",
            label=f"Vetted skill ready: {skill_draft['name'][:70]}",
        )
        return {
            "ok": True,
            "vetting": note,
            "skillDraft": skill_draft,
            "proposal": saved_prop,
            "upgradeProposals": store.list_upgrade_proposals(limit=30),
            "liveAgents": _build_live_summary(user.uid),
            "budget": store.get_usage_summary(),
        }

    return await asyncio.to_thread(_run)


@app.post("/api/hr/proposals/{proposal_id}/decide")
async def decide_hr_proposal_api(
    proposal_id: str, body: HrProposalDecideBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    def _run():
        store = _get_store(user)
        proposals = store.list_upgrade_proposals(limit=50)
        prop = next((p for p in proposals if p["id"] == proposal_id), None)
        if not prop:
            raise HTTPException(status_code=404, detail="Upgrade proposal not found.")

        # Idempotency guard: never apply a previously decided proposal twice
        if str(prop.get("status") or "pending").lower() != "pending":
            return {
                "proposal": prop,
                "alreadyDecided": True,
                "upgradeProposals": store.list_upgrade_proposals(limit=30),
                "skills": store.list_skills(),
                "memories": store.list_memories(limit=120),
                "liveAgents": _build_live_summary(user.uid),
            }

        status = "approved" if body.approved else "dismissed"
        if body.approved:
            skill_draft = prop.get("skillDraft")
            if isinstance(skill_draft, dict) and skill_draft.get("instructions"):
                store.save_skill(
                    name=str(skill_draft.get("name") or prop.get("title") or "HR Vetted Skill"),
                    description=str(skill_draft.get("description") or "HR-01 vetted SOP skill."),
                    prompt=str(skill_draft["instructions"]),
                    default_model="Auto-Route",
                )
            else:
                bullets_text = " ".join(str(b) for b in (prop.get("bullets") or []))[:1200]
                store.save_memory(
                    {
                        "kind": "lesson",
                        "title": str(prop.get("title") or "Approved Upgrade Lesson")[:120],
                        "content": bullets_text or "Founder-approved behavioral upgrade.",
                        "tags": [str(prop.get("targetId") or "ceo"), "hr-approved"],
                        "importance": 4,
                        "active": True,
                        "source": "owner",
                        "reviewStatus": "approved",
                        "scope": "global",
                    }
                )

        updated = store.save_upgrade_proposal({**prop, "status": status}, proposal_id=proposal_id)
        record_highway_packet(
            user.uid,
            from_node="founder",
            to_node="hr",
            lane="green" if body.approved else "red",
            kind="control",
            label=f"Proposal {status}: {str(prop.get('title') or '')[:70]}",
        )
        return {
            "proposal": updated,
            "upgradeProposals": store.list_upgrade_proposals(limit=30),
            "skills": store.list_skills(),
            "memories": store.list_memories(limit=120),
            "liveAgents": _build_live_summary(user.uid),
        }

    return await asyncio.to_thread(_run)


# ---------- Private Meeting Room (Room-Owned 100% Free Two-Way Voice Studio) ----------

@app.post("/api/meeting/summon")
async def meeting_summon_api(
    body: MeetingSummonBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    def _run():
        store = _get_store(user)
        sockets = store.load_sockets()
        _update_org_cache(user.uid, sockets=sockets)
        live = _build_live_summary(user.uid)
        employees = (live.get("companyMap") or {}).get("employees") or []
        tid = body.targetAgentId.strip().lower()
        emp = next((e for e in employees if str(e.get("id") or "").lower() == tid), None)
        if emp is None:
            raise HTTPException(status_code=404, detail=f"Employee '{body.targetAgentId}' not found.")

        if body.resumeExisting:
            existing = get_meeting_state(user.uid)
            if existing and existing.get("active") and str(existing.get("targetAgentId") or "").lower() == tid:
                return {"meeting": existing, "liveAgents": live}

        session = summon_to_meeting(
            user.uid,
            target_agent_id=emp["id"],
            target_callsign=str(emp.get("callsign") or emp["name"]),
            target_name=str(emp.get("name") or emp["id"]),
            target_role=str(emp.get("role") or ""),
            include_hr=body.includeHr,
            include_ceo=body.includeCeo,
            reason=body.reason,
        )
        record_highway_packet(
            user.uid,
            from_node="founder",
            to_node="hr",
            lane="green",
            kind="meeting",
            label=f"Summon {session['targetCallsign']} to Meeting Room",
            detail=body.reason[:140],
        )
        if emp["id"] != "hr":
            record_highway_packet(
                user.uid,
                from_node="hr",
                to_node=emp["id"],
                lane="green",
                kind="meeting",
                label=f"HR-01 called {session['targetCallsign']} into Private Meeting Room",
            )
        return {"meeting": session, "liveAgents": _build_live_summary(user.uid)}

    return await asyncio.to_thread(_run)


@app.post("/api/meeting/speak")
async def meeting_speak_api(
    body: MeetingSpeakBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    def _run():
        from hq.budget import evaluate_budget_guard
        from hq.memory import build_memory_context_block

        meeting = get_meeting_state(user.uid)
        if not meeting:
            raise HTTPException(status_code=400, detail="No active Private Meeting Room session. Summon an employee first.")

        store = _get_store(user)
        vault = store.load_vault()
        sockets = store.load_sockets()
        by_id = {s["id"]: s for s in sockets}

        tid = str(meeting["targetAgentId"])
        tcall = str(meeting["targetCallsign"])
        tname = str(meeting["targetName"])
        trole = str(meeting.get("targetRole") or "")

        sock_cfg = by_id.get(tid) or {}
        raw_model = str(sock_cfg.get("model") or "Auto-Route")
        chosen_model = select_auto_route_model(body.prompt, vault) if (raw_model == "Auto-Route" or tid == "ceo") else raw_model

        budget_snap = store.get_usage_summary()
        allowed_budget, guarded_model, budget_note = evaluate_budget_guard(
            requested_model=chosen_model,
            today_usd=budget_snap["todayUsd"],
            month_usd=budget_snap["monthUsd"],
            run_usd=0.0,
            settings=budget_snap["settings"],
            vault=vault,
        )
        if not allowed_budget:
            record_highway_packet(
                user.uid,
                from_node="ceo",
                to_node="founder",
                lane="red",
                kind="budget_block",
                label="Spend Shield paused Meeting Room turn",
                detail=budget_note[:160],
            )
            raise HTTPException(status_code=402, detail=budget_note)
        chosen_model = guarded_model

        memories = store.list_memories(limit=120)
        lessons = [
            m for m in memories
            if m.get("kind") == "lesson" and m.get("active", True) and str(m.get("reviewStatus") or "approved") != "pending"
        ]

        append_meeting_turn(user.uid, speaker="founder", callsign="Founder", text=body.prompt.strip())

        # Build natural spoken persona for whoever is seated in the Meeting Room
        if tid in ("ceo", "hr", "jev"):
            role_manual = compile_role_operating_manual(tid, lessons=lessons, max_chars=2600)
            persona = f"You are {tcall} ({tname} — {trole}) of Botfather Mafia.\n{role_manual}"
        else:
            sock = by_id.get(tid) or {}
            persona = (
                f"You are {tcall} ({tname} — {trole}) of Botfather Mafia.\n"
                f"{sock.get('mindset') or 'You are a dedicated specialist employee.'}"
            )

        mem_block = build_memory_context_block(memories, body.prompt)
        room_rules = (
            "\n\n[PRIVATE MEETING ROOM VOICE PROTOCOL]\n"
            "You were summoned into the Private Meeting Room for a confidential 1-on-1 voice conversation with the Founder"
            + (" (HR-01 is quietly witnessing for notes)." if body.includeHr and tid != "hr" else ".")
            + "\nRespond directly in natural, respectful spoken English (2 to 4 crisp sentences — NO markdown tables, NO code fences, NO walls of text). "
            "If the Founder points out a mistake or gives a new rule, own it clearly and state the exact adjustment you will make."
        )

        # Build conversational history from meeting transcript
        updated_meeting = get_meeting_state(user.uid) or meeting
        history_msgs: list[dict[str, str]] = []
        for turn in (updated_meeting.get("transcript") or [])[:-1][-10:]:
            history_msgs.append(
                {
                    "role": "user" if turn.get("speaker") == "founder" else "assistant",
                    "content": str(turn.get("text") or ""),
                }
            )

        _set_agent_state(user.uid, "orchestrator" if tid == "ceo" else tid, phase="thinking", progress=55, summary="Speaking in Private Meeting Room...", model=chosen_model)
        try:
            res = call_worker(
                chosen_model,
                f"{persona}{mem_block}{room_rules}",
                body.prompt.strip(),
                vault,
                history=history_msgs,
                timeout=35.0,
            )
        finally:
            _set_agent_state(user.uid, "orchestrator" if tid == "ceo" else tid, phase="ready", progress=100, summary="In Private Meeting Room.", model=chosen_model)

        if not res.ok:
            raise HTTPException(status_code=400, detail=res.error or "Meeting room response failed.")

        store.record_usage(
            {
                "model": res.model,
                "inputTokens": res.input_tokens,
                "outputTokens": res.output_tokens,
                "cacheReadTokens": res.cache_read_tokens,
                "costUsd": res.cost_usd,
                "kind": "meeting_voice",
            }
        )

        reply_text = (res.content or "").strip()
        hr_note = ""
        if body.includeHr and tid != "hr":
            hr_note = f"HR-01 logged this exchange with {tcall}; click End & Debrief to distill a 1-4 bullet lesson."

        meeting_after = append_meeting_turn(
            user.uid,
            speaker=tid,
            callsign=tcall,
            text=reply_text,
            hr_note=hr_note,
        )
        record_highway_packet(
            user.uid,
            from_node=tid,
            to_node="founder",
            lane="green",
            kind="meeting",
            label=f"Meeting Room: {tcall} replied",
            detail=reply_text[:120],
        )
        return {
            "reply": reply_text,
            "speakerId": tid,
            "speakerCallsign": tcall,
            "model": res.model,
            "hrNote": hr_note,
            "meeting": meeting_after,
            "liveAgents": _build_live_summary(user.uid),
            "budget": store.get_usage_summary(),
        }

    return await asyncio.to_thread(_run)


@app.post("/api/meeting/close")
async def meeting_close_api(
    body: MeetingCloseBody, user: AuthUser = Depends(get_current_user)
) -> dict[str, Any]:
    def _run():
        from hq.budget import evaluate_budget_guard

        closed = close_meeting(user.uid)
        store = _get_store(user)
        if not closed:
            return {
                "summaryBullets": ["1. No active Private Meeting Room session was open."],
                "proposal": None,
                "upgradeProposals": store.list_upgrade_proposals(limit=30),
                "liveAgents": _build_live_summary(user.uid),
                "budget": store.get_usage_summary(),
            }

        vault = store.load_vault()
        budget_snap = store.get_usage_summary()
        req_model = select_auto_route_model("meeting debrief", vault)
        allowed_budget, _guarded_model, _budget_note = evaluate_budget_guard(
            requested_model=req_model,
            today_usd=budget_snap["todayUsd"],
            month_usd=budget_snap["monthUsd"],
            run_usd=0.0,
            settings=budget_snap["settings"],
            vault=vault,
        )
        debrief = distill_meeting_debrief(
            closed,
            vault=vault if allowed_budget else None,
            usage_hook=store.record_usage,
        )
        saved_prop = None
        if body.saveProposal and debrief.get("proposal"):
            saved_prop = store.save_upgrade_proposal(debrief["proposal"])

        record_highway_packet(
            user.uid,
            from_node="hr",
            to_node="founder",
            lane="green",
            kind="report",
            label=f"Meeting debrief ready ({closed.get('targetCallsign', 'Agent')})",
            detail=" ".join(debrief.get("bullets") or [])[:140],
        )
        return {
            "closedMeeting": closed,
            "summaryBullets": debrief.get("bullets") or [],
            "proposal": saved_prop,
            "upgradeProposals": store.list_upgrade_proposals(limit=30),
            "liveAgents": _build_live_summary(user.uid),
            "budget": store.get_usage_summary(),
        }

    return await asyncio.to_thread(_run)


# ---------- Static Assets & SPA Fallback ----------

if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

if (WEB_DIST / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(WEB_DIST / "assets")), name="web_assets")


@app.get("/manifest.json")
def pwa_manifest():
    path = STATIC_DIR / "manifest.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="manifest.json missing")
    return FileResponse(path, media_type="application/manifest+json")


@app.get("/sw.js")
def pwa_service_worker():
    path = STATIC_DIR / "sw.js"
    if not path.exists():
        raise HTTPException(status_code=404, detail="sw.js missing")
    return FileResponse(path, media_type="application/javascript")


@app.get("/.well-known/assetlinks.json")
def android_assetlinks():
    path = STATIC_DIR / ".well-known" / "assetlinks.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="assetlinks.json missing")
    return FileResponse(path, media_type="application/json")


@app.get("/download/botfather-mafia.apk")
def download_android_apk():
    path = STATIC_DIR / "botfather-mafia-release.apk"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Android APK not built yet.")
    return FileResponse(
        path,
        media_type="application/vnd.android.package-archive",
        filename="botfather-mafia-release.apk",
    )


@app.get("/{full_path:path}")
def spa_fallback(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found.")
    index_file = WEB_DIST / "index.html"
    if index_file.exists():
        return FileResponse(index_file)
    return JSONResponse(
        {"status": "Frontend bundle not built yet. Run `cd web && npm install && npm run build`."},
        status_code=503,
    )
