"""Persistent storage layer backed by Firestore Enterprise (named database)."""

from __future__ import annotations

import json
import os
import tempfile
import uuid
from pathlib import Path
from typing import Any

from firebase_admin import firestore as fb_firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from hq.auth import ensure_firebase_admin
from hq.config import (
    DEFAULT_VAULT,
    STARTER_SKILLS,
    get_firestore_database_id,
    normalize_model_label,
    normalize_vault,
    sanitize_slug,
    utc_now_iso,
)
from hq.crypto import decrypt_json, decrypt_text, encrypt_json, encrypt_text


class HQStore:
    """Owner-scoped storage backed by Firestore Enterprise (`botfather-mafia-db`)."""

    def __init__(self, owner_id: str, database_id: str | None = None) -> None:
        self.owner_id = owner_id
        ensure_firebase_admin()
        db_id = database_id or get_firestore_database_id()
        self.db = fb_firestore.client(database_id=db_id)

    # ---------- Vault (Encrypted) ----------

    def load_vault(self) -> dict[str, Any]:
        doc = self.db.collection("vault").document(self.owner_id).get()
        if not doc.exists:
            return normalize_vault(DEFAULT_VAULT)
        data = doc.to_dict() or {}
        if data.get("ownerId") != self.owner_id:
            return normalize_vault(DEFAULT_VAULT)
        token = str(data.get("encryptedPayload") or "")
        if not token:
            return normalize_vault(DEFAULT_VAULT)
        raw = decrypt_json(token, DEFAULT_VAULT)
        return normalize_vault(raw)

    def save_vault(self, vault_data: dict[str, Any]) -> dict[str, Any]:
        normalized = normalize_vault(vault_data)
        payload = {
            "ownerId": self.owner_id,
            "encryptedPayload": encrypt_json(normalized),
            "updatedAt": utc_now_iso(),
        }
        self.db.collection("vault").document(self.owner_id).set(payload)
        return normalized

    # ---------- Chat Sessions ----------

    def list_chat_sessions(self, limit: int = 50) -> list[dict[str, Any]]:
        query = self.db.collection("chat_sessions").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            row["workerModel"] = normalize_model_label(row.get("workerModel"))
            items.append(row)
        items.sort(key=lambda x: str(x.get("updatedAt") or ""), reverse=True)
        return items[:limit]

    def create_chat_session(
        self,
        title: str = "New Executive Session",
        worker_model: str = "Auto-Route",
        skill_id: str = "",
    ) -> dict[str, Any]:
        now = utc_now_iso()
        session_id = uuid.uuid4().hex
        doc_data = {
            "ownerId": self.owner_id,
            "title": (title or "New Executive Session")[:200],
            "workerModel": normalize_model_label(worker_model),
            "skillId": (skill_id or "")[:128],
            "messages": [],
            "createdAt": now,
            "updatedAt": now,
        }
        self.db.collection("chat_sessions").document(session_id).set(doc_data)
        return {**doc_data, "id": session_id}

    def save_chat_session(
        self,
        session_id: str,
        *,
        title: str,
        worker_model: str,
        skill_id: str,
        messages: list[dict[str, Any]],
        created_at: str | None = None,
    ) -> dict[str, Any]:
        now = utc_now_iso()
        doc_data = {
            "ownerId": self.owner_id,
            "title": (title or "Executive Session")[:200],
            "workerModel": normalize_model_label(worker_model),
            "skillId": (skill_id or "")[:128],
            "messages": messages[-100:],
            "createdAt": created_at or now,
            "updatedAt": now,
        }
        self.db.collection("chat_sessions").document(session_id).set(doc_data)
        return {**doc_data, "id": session_id}

    def delete_chat_session(self, session_id: str) -> None:
        ref = self.db.collection("chat_sessions").document(session_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()

    # ---------- Skills / Library ----------

    def list_skills(self) -> list[dict[str, Any]]:
        query = self.db.collection("skills").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            row["defaultModel"] = normalize_model_label(row.get("defaultModel"))
            items.append(row)
        items.sort(key=lambda x: str(x.get("name") or "").lower())
        return items

    def save_skill(
        self,
        *,
        name: str,
        prompt: str,
        description: str = "",
        default_model: str = "Auto-Route",
        skill_id: str | None = None,
        created_at: str | None = None,
    ) -> dict[str, Any]:
        now = utc_now_iso()
        slug = sanitize_slug(name)
        doc_id = skill_id or f"{self.owner_id[:12]}_{slug}"
        doc_data = {
            "ownerId": self.owner_id,
            "slug": slug,
            "name": name.strip()[:120],
            "description": description.strip()[:400],
            "prompt": prompt.strip()[:32000],
            "defaultModel": normalize_model_label(default_model),
            "createdAt": created_at or now,
            "updatedAt": now,
        }
        self.db.collection("skills").document(doc_id).set(doc_data)
        return {**doc_data, "id": doc_id}

    def delete_skill(self, skill_id: str) -> None:
        ref = self.db.collection("skills").document(skill_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()

    def seed_starter_skills(self) -> int:
        existing_slugs = {s.get("slug") for s in self.list_skills()}
        added = 0
        for tpl in STARTER_SKILLS:
            if tpl["slug"] not in existing_slugs:
                self.save_skill(
                    name=tpl["name"],
                    prompt=tpl["prompt"],
                    description=tpl["description"],
                    default_model=tpl["defaultModel"],
                )
                added += 1
        return added

    # ---------- Secret Room (Encrypted) ----------

    def list_secret_logs(self) -> list[dict[str, Any]]:
        query = self.db.collection("secret_logs").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            enc = str(row.get("encryptedBody") or "")
            body = decrypt_text(enc) if enc else ""
            items.append(
                {
                    "id": snap.id,
                    "ownerId": row.get("ownerId", self.owner_id),
                    "title": str(row.get("title") or "Untitled"),
                    "body": body,
                    "createdAt": str(row.get("createdAt") or ""),
                    "updatedAt": str(row.get("updatedAt") or ""),
                }
            )
        items.sort(key=lambda x: x["updatedAt"] or x["createdAt"], reverse=True)
        return items

    def save_secret_log(
        self,
        *,
        title: str,
        body: str,
        log_id: str | None = None,
        created_at: str | None = None,
    ) -> dict[str, Any]:
        now = utc_now_iso()
        doc_id = log_id or uuid.uuid4().hex
        doc_data = {
            "ownerId": self.owner_id,
            "title": title.strip()[:200],
            "encryptedBody": encrypt_text(body.strip()[:30000]),
            "createdAt": created_at or now,
            "updatedAt": now,
        }
        self.db.collection("secret_logs").document(doc_id).set(doc_data)
        return {
            "id": doc_id,
            "ownerId": self.owner_id,
            "title": doc_data["title"],
            "body": body.strip()[:30000],
            "createdAt": doc_data["createdAt"],
            "updatedAt": doc_data["updatedAt"],
        }

    def delete_secret_log(self, log_id: str) -> None:
        ref = self.db.collection("secret_logs").document(log_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()

    # ---------- Jev Audit Logs ----------

    def add_audit_log(
        self,
        *,
        task: str,
        worker_model: str,
        output: str,
        verdict: str,
        score: float | None,
        notes: str,
        attempt: int = 1,
        grade: str = "—",
        rubric: dict[str, float] | None = None,
        agent_id: str = "",
    ) -> dict[str, Any]:
        doc_id = uuid.uuid4().hex
        now = utc_now_iso()
        doc_data: dict[str, Any] = {
            "ownerId": self.owner_id,
            "task": (task or "")[:16000],
            "workerModel": (worker_model or "Manual")[:120],
            "output": (output or "")[:32000],
            "verdict": verdict if verdict in ("PASS", "FAIL", "BREACH", "UNKNOWN") else "UNKNOWN",
            "grade": (grade or "—")[:4],
            "notes": (notes or "")[:16000],
            "attempt": int(attempt),
            "createdAt": now,
        }
        clean_agent_id = str(agent_id or "").strip().lower()[:48]
        if clean_agent_id:
            doc_data["agentId"] = clean_agent_id
        if score is not None:
            doc_data["score"] = float(score)
        if isinstance(rubric, dict) and rubric:
            doc_data["rubric"] = {k: float(v) for k, v in rubric.items() if isinstance(v, (int, float))}
        self.db.collection("audit_logs").document(doc_id).set(doc_data)
        return {**doc_data, "id": doc_id}

    def list_audit_logs(self, limit: int = 50) -> list[dict[str, Any]]:
        query = self.db.collection("audit_logs").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            items.append(row)
        items.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)
        return items[:limit]

    def delete_audit_log(self, audit_id: str) -> None:
        ref = self.db.collection("audit_logs").document(audit_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()

    # ---------- Pending Tool Approvals (Atomic Single-Use) ----------

    def save_pending_approval(self, payload: dict[str, Any]) -> str:
        approval_id = uuid.uuid4().hex
        doc_data = {
            "ownerId": self.owner_id,
            "status": "pending",
            "payload": payload,
            "createdAt": utc_now_iso(),
        }
        self.db.collection("pending_approvals").document(approval_id).set(doc_data)
        return approval_id

    def consume_pending_approval(self, approval_id: str, decision: str) -> dict[str, Any] | None:
        ref = self.db.collection("pending_approvals").document(approval_id)
        transaction = self.db.transaction()

        @fb_firestore.transactional
        def _txn(txn):
            snap = ref.get(transaction=txn)
            if not snap.exists:
                return None
            data = snap.to_dict() or {}
            if data.get("ownerId") != self.owner_id or data.get("status") != "pending":
                return None
            txn.update(ref, {"status": decision, "resolvedAt": utc_now_iso()})
            return data.get("payload")

        return _txn(transaction)

    # ---------- Plug-and-Play Model Sockets ----------

    def load_sockets(self) -> list[dict[str, Any]]:
        from hq.company import normalize_sockets

        doc = self.db.collection("sockets").document(self.owner_id).get()
        if not doc.exists:
            return normalize_sockets([])
        data = doc.to_dict() or {}
        if data.get("ownerId") != self.owner_id:
            return normalize_sockets([])
        items = data.get("items")
        return normalize_sockets(items if isinstance(items, list) else [])

    def save_sockets(self, sockets: list[dict[str, Any]]) -> list[dict[str, Any]]:
        from hq.company import normalize_sockets

        normalized = normalize_sockets(sockets)
        self.db.collection("sockets").document(self.owner_id).set(
            {
                "ownerId": self.owner_id,
                "items": normalized,
                "updatedAt": utc_now_iso(),
            }
        )
        return normalized

    def upsert_socket(self, socket_data: dict[str, Any]) -> list[dict[str, Any]]:
        from hq.company import normalize_socket_item

        current = self.load_sockets()
        builtin_map = {s["id"]: s for s in current if s.get("builtin")}
        sid = sanitize_slug(str(socket_data.get("id") or socket_data.get("name") or "worker"))[:48]
        item = normalize_socket_item({**socket_data, "id": sid}, builtin_default=builtin_map.get(sid))
        updated = [item if s["id"] == item["id"] else s for s in current]
        if not any(s["id"] == item["id"] for s in current):
            updated.append(item)
        return self.save_sockets(updated)

    def delete_socket(self, socket_id: str) -> list[dict[str, Any]]:
        current = self.load_sockets()
        remaining = [s for s in current if s["id"] != socket_id or s.get("builtin")]
        return self.save_sockets(remaining)

    def reset_sockets(self) -> list[dict[str, Any]]:
        return self.save_sockets([])

    # ---------- Personal 2B-4B Clone Readiness & Export ----------

    def get_clone_readiness(self) -> dict[str, Any]:
        audits = self.list_audit_logs(limit=200)
        sessions = self.list_chat_sessions(limit=100)
        skills = self.list_skills()
        verified_pairs = [
            a for a in audits
            if a.get("verdict") == "PASS" and (a.get("score") is None or float(a.get("score", 0)) >= 8.0)
        ]
        total_turns = sum(len(s.get("messages") or []) for s in sessions)
        return {
            "verifiedTrainingPairs": len(verified_pairs),
            "targetPairs": 300,
            "totalSessions": len(sessions),
            "totalTurns": total_turns,
            "totalSkills": len(skills),
        }

    def export_clone_jsonl(self, min_score: float = 0.0) -> str:
        audits = self.list_audit_logs(limit=500)
        lines: list[str] = []
        for a in audits:
            if a.get("verdict") != "PASS":
                continue
            sc = a.get("score")
            if min_score > 0 and isinstance(sc, (int, float)) and float(sc) < min_score:
                continue
            record = {
                "messages": [
                    {"role": "system", "content": "You are the personalized executive AI clone for Botfather Mafia."},
                    {"role": "user", "content": str(a.get("task") or "")},
                    {"role": "assistant", "content": str(a.get("output") or "")},
                ],
                "meta": {
                    "score": sc,
                    "grade": a.get("grade"),
                    "workerModel": a.get("workerModel"),
                    "createdAt": a.get("createdAt"),
                },
            }
            lines.append(json.dumps(record, ensure_ascii=False))
        return "\n".join(lines) + ("\n" if lines else "")

    # ---------- Personal Memory & Standing Orders ----------

    def list_memories(self, limit: int = 120) -> list[dict[str, Any]]:
        query = self.db.collection("memories").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            items.append(row)
        items.sort(
            key=lambda x: (
                x.get("kind") == "standing_order",
                int(x.get("importance", 3)),
                str(x.get("updatedAt") or ""),
            ),
            reverse=True,
        )
        return items[:limit]

    def save_memory(self, memory_data: dict[str, Any], *, memory_id: str | None = None) -> dict[str, Any]:
        from hq.memory import find_duplicate_memory, normalize_memory_item

        now = utc_now_iso()
        merged = dict(memory_data or {})
        existing_created = now
        if memory_id:
            snap = self.db.collection("memories").document(memory_id).get()
            if snap.exists:
                old = snap.to_dict() or {}
                if old.get("ownerId") != self.owner_id:
                    raise PermissionError("Cannot overwrite another owner's memory.")
                existing_created = str(old.get("createdAt") or now)
                for preserve_key in ("scope", "reviewStatus", "expiresAt", "source"):
                    if preserve_key not in merged and old.get(preserve_key) is not None:
                        merged[preserve_key] = old[preserve_key]

        norm = normalize_memory_item(merged)

        # Deduplicate new agent/auto writes against existing memories of the same kind
        if not memory_id and norm.get("source") in ("agent", "episodic_auto", "hr_meeting"):
            existing_all = self.list_memories(limit=120)
            dup = find_duplicate_memory(existing_all, norm)
            if dup is not None:
                return dup

        doc_id = memory_id or uuid.uuid4().hex
        doc_data = {
            **norm,
            "ownerId": self.owner_id,
            "createdAt": existing_created,
            "updatedAt": now,
        }
        self.db.collection("memories").document(doc_id).set(doc_data)

        # Keep episodic memories bounded to 20 newest items per owner
        if norm.get("kind") == "episodic":
            try:
                all_mems = self.list_memories(limit=120)
                episodics = [m for m in all_mems if m.get("kind") == "episodic"]
                episodics.sort(key=lambda x: str(x.get("updatedAt") or x.get("createdAt") or ""), reverse=True)
                for stale in episodics[20:]:
                    sid = str(stale.get("id") or "")
                    if sid and sid != doc_id:
                        self.delete_memory(sid)
            except Exception:
                pass

        return {**doc_data, "id": doc_id}

    def delete_memory(self, memory_id: str) -> None:
        ref = self.db.collection("memories").document(memory_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()

    # ---------- Autonomous Personal Automations & Run Logs ----------

    def list_automations(self, limit: int = 50) -> list[dict[str, Any]]:
        query = self.db.collection("automations").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            row["model"] = normalize_model_label(row.get("model"))
            items.append(row)
        items.sort(key=lambda x: str(x.get("updatedAt") or ""), reverse=True)
        return items[:limit]

    def get_automation(self, automation_id: str) -> dict[str, Any] | None:
        snap = self.db.collection("automations").document(automation_id).get()
        if not snap.exists:
            return None
        row = snap.to_dict() or {}
        if row.get("ownerId") != self.owner_id:
            return None
        row["id"] = snap.id
        row["model"] = normalize_model_label(row.get("model"))
        return row

    def save_automation(self, data: dict[str, Any], *, automation_id: str | None = None) -> dict[str, Any]:
        from hq.automations import normalize_automation

        now = utc_now_iso()
        doc_id = automation_id or uuid.uuid4().hex
        existing = self.get_automation(doc_id) if automation_id else None
        norm = normalize_automation(data, existing=existing)
        doc_data = {
            **norm,
            "ownerId": self.owner_id,
            "createdAt": str((existing or {}).get("createdAt") or now),
            "updatedAt": now,
        }
        self.db.collection("automations").document(doc_id).set(doc_data)
        return {**doc_data, "id": doc_id}

    def delete_automation(self, automation_id: str) -> None:
        ref = self.db.collection("automations").document(automation_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()

    def log_automation_run(self, run_record: dict[str, Any]) -> dict[str, Any]:
        doc_id = uuid.uuid4().hex
        doc_data = {
            **run_record,
            "ownerId": self.owner_id,
            "createdAt": str(run_record.get("createdAt") or utc_now_iso()),
        }
        self.db.collection("automation_runs").document(doc_id).set(doc_data)
        auto_id = str(run_record.get("automationId") or "")
        if auto_id:
            existing = self.get_automation(auto_id)
            if existing:
                self.db.collection("automations").document(auto_id).update(
                    {
                        "lastRunAt": doc_data["createdAt"],
                        "lastStatus": str(run_record.get("status") or "completed"),
                        "updatedAt": utc_now_iso(),
                    }
                )
        return {**doc_data, "id": doc_id}

    def list_automation_runs(self, limit: int = 40) -> list[dict[str, Any]]:
        query = self.db.collection("automation_runs").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            items.append(row)
        items.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)
        return items[:limit]

    # ---------- Remote MCP Connectors (Encrypted Auth) ----------

    def list_mcp_servers(self, *, include_secrets: bool = False) -> list[dict[str, Any]]:
        query = self.db.collection("mcp_servers").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            enc = str(row.get("encryptedAuthToken") or "")
            raw_tok = decrypt_text(enc) if enc else ""
            entry = {
                "id": snap.id,
                "ownerId": row.get("ownerId", self.owner_id),
                "name": str(row.get("name") or "MCP Server"),
                "slug": str(row.get("slug") or sanitize_slug(str(row.get("name") or "mcp"))),
                "url": str(row.get("url") or ""),
                "authHeader": str(row.get("authHeader") or "Authorization"),
                "hasAuth": bool(raw_tok),
                "enabled": bool(row.get("enabled", True)),
                "requireApproval": bool(row.get("requireApproval", True)),
                "tools": row.get("tools") if isinstance(row.get("tools"), list) else [],
                "lastStatus": str(row.get("lastStatus") or "not_tested"),
                "createdAt": str(row.get("createdAt") or ""),
                "updatedAt": str(row.get("updatedAt") or ""),
            }
            if include_secrets:
                entry["authToken"] = raw_tok
            items.append(entry)
        items.sort(key=lambda x: str(x.get("name") or "").lower())
        return items

    def save_mcp_server(self, data: dict[str, Any], *, server_id: str | None = None) -> dict[str, Any]:
        now = utc_now_iso()
        doc_id = server_id or uuid.uuid4().hex
        existing_enc = ""
        existing_created = now
        existing_tools: list[dict[str, Any]] = []
        existing_status = "not_tested"
        if server_id:
            snap = self.db.collection("mcp_servers").document(server_id).get()
            if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
                old = snap.to_dict() or {}
                existing_enc = str(old.get("encryptedAuthToken") or "")
                existing_created = str(old.get("createdAt") or now)
                existing_tools = old.get("tools") if isinstance(old.get("tools"), list) else []
                existing_status = str(old.get("lastStatus") or "not_tested")

        new_tok = data.get("authToken")
        if isinstance(new_tok, str) and new_tok.strip():
            enc_tok = encrypt_text(new_tok.strip())
        elif data.get("clearAuth"):
            enc_tok = ""
        else:
            enc_tok = existing_enc

        name = str(data.get("name") or "MCP Server").strip()[:100]
        doc_data = {
            "ownerId": self.owner_id,
            "name": name,
            "slug": sanitize_slug(name)[:32],
            "url": str(data.get("url") or "").strip()[:500],
            "authHeader": str(data.get("authHeader") or "Authorization").strip()[:80],
            "encryptedAuthToken": enc_tok,
            "enabled": bool(data.get("enabled", True)),
            "requireApproval": bool(data.get("requireApproval", True)),
            "tools": data["tools"] if isinstance(data.get("tools"), list) else existing_tools,
            "lastStatus": str(data.get("lastStatus") or existing_status)[:200],
            "createdAt": existing_created,
            "updatedAt": now,
        }
        self.db.collection("mcp_servers").document(doc_id).set(doc_data)
        return {
            **{k: v for k, v in doc_data.items() if k != "encryptedAuthToken"},
            "id": doc_id,
            "hasAuth": bool(enc_tok),
        }

    def delete_mcp_server(self, server_id: str) -> None:
        ref = self.db.collection("mcp_servers").document(server_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()

    # ---------- Persistent Multi-Step Goals (Checkpointed) ----------

    def list_goals(self, limit: int = 30) -> list[dict[str, Any]]:
        query = self.db.collection("goals").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            items.append(row)
        items.sort(key=lambda x: str(x.get("updatedAt") or ""), reverse=True)
        return items[:limit]

    def get_goal(self, goal_id: str) -> dict[str, Any] | None:
        snap = self.db.collection("goals").document(goal_id).get()
        if not snap.exists:
            return None
        row = snap.to_dict() or {}
        if row.get("ownerId") != self.owner_id:
            return None
        row["id"] = snap.id
        return row

    def save_goal(self, goal_data: dict[str, Any], *, goal_id: str | None = None) -> dict[str, Any]:
        now = utc_now_iso()
        doc_id = goal_id or str(goal_data.get("id") or uuid.uuid4().hex)
        doc_data = {
            "ownerId": self.owner_id,
            "title": str(goal_data.get("title") or goal_data.get("objective") or "Goal").strip()[:140],
            "projectSlug": str(goal_data.get("projectSlug") or "")[:48],
            "objective": str(goal_data.get("objective") or "").strip()[:8000],
            "mode": str(goal_data.get("mode") or "goal")[:32],
            "draftBlueprint": str(goal_data.get("draftBlueprint") or "")[:32000],
            "enhancedBlueprint": str(goal_data.get("enhancedBlueprint") or "")[:32000],
            "claudeHandoffPrompt": str(goal_data.get("claudeHandoffPrompt") or "")[:16000],
            "blueprintPath": str(goal_data.get("blueprintPath") or "")[:200],
            "plannerModel": str(goal_data.get("plannerModel") or ""),
            "enhancerModel": str(goal_data.get("enhancerModel") or ""),
            "coderModel": str(goal_data.get("coderModel") or ""),
            "estimatedCostUsd": round(float(goal_data.get("estimatedCostUsd") or 0.0), 6),
            "status": str(goal_data.get("status") or "planned"),
            "steps": goal_data.get("steps") if isinstance(goal_data.get("steps"), list) else [],
            "finalOutput": str(goal_data.get("finalOutput") or ""),
            "jevAudits": goal_data.get("jevAudits") if isinstance(goal_data.get("jevAudits"), list) else [],
            "createdAt": str(goal_data.get("createdAt") or now),
            "updatedAt": now,
        }
        self.db.collection("goals").document(doc_id).set(doc_data)
        return {**doc_data, "id": doc_id}

    def delete_goal(self, goal_id: str) -> None:
        ref = self.db.collection("goals").document(goal_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()

    # ---------- Budget Spend Shield & Usage Ledger ----------

    def load_budget_settings(self) -> dict[str, Any]:
        from hq.budget import normalize_budget_settings

        doc = self.db.collection("budget_settings").document(self.owner_id).get()
        if not doc.exists:
            return normalize_budget_settings(None)
        data = doc.to_dict() or {}
        if data.get("ownerId") != self.owner_id:
            return normalize_budget_settings(None)
        return normalize_budget_settings(data)

    def save_budget_settings(self, raw: dict[str, Any]) -> dict[str, Any]:
        from hq.budget import normalize_budget_settings

        norm = normalize_budget_settings(raw)
        self.db.collection("budget_settings").document(self.owner_id).set(
            {**norm, "ownerId": self.owner_id, "updatedAt": utc_now_iso()}
        )
        return norm

    def record_usage(self, entry: dict[str, Any]) -> dict[str, Any]:
        now = utc_now_iso()
        doc_id = uuid.uuid4().hex
        doc_data = {
            "ownerId": self.owner_id,
            "model": str(entry.get("model") or "")[:120],
            "kind": str(entry.get("kind") or "chat")[:40],
            "inputTokens": int(entry.get("inputTokens") or 0),
            "outputTokens": int(entry.get("outputTokens") or 0),
            "cacheReadTokens": int(entry.get("cacheReadTokens") or 0),
            "costUsd": round(float(entry.get("costUsd") or 0.0), 6),
            "day": now[:10],
            "month": now[:7],
            "createdAt": now,
        }
        self.db.collection("usage_ledger").document(doc_id).set(doc_data)
        return {**doc_data, "id": doc_id}

    def get_usage_summary(self) -> dict[str, Any]:
        from hq.budget import is_deepseek_off_peak

        now = utc_now_iso()
        today = now[:10]
        month = now[:7]
        settings = self.load_budget_settings()
        query = self.db.collection("usage_ledger").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        today_usd = 0.0
        month_usd = 0.0
        today_calls = 0
        month_calls = 0
        cache_saved_tokens = 0
        recent: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            if row.get("month") == month:
                cost = float(row.get("costUsd") or 0.0)
                month_usd += cost
                month_calls += 1
                cache_saved_tokens += int(row.get("cacheReadTokens") or 0)
                if row.get("day") == today:
                    today_usd += cost
                    today_calls += 1
                recent.append(row)
        recent.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)
        return {
            "settings": settings,
            "todayUsd": round(today_usd, 5),
            "monthUsd": round(month_usd, 5),
            "todayCalls": today_calls,
            "monthCalls": month_calls,
            "cacheReadTokensMonth": cache_saved_tokens,
            "deepseekOffPeak": is_deepseek_off_peak(),
            "recent": recent[:20],
        }

    # ---------- Self-Learning Skill Drafts ----------

    def list_skill_drafts(self, limit: int = 30) -> list[dict[str, Any]]:
        query = self.db.collection("skill_drafts").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            items.append(row)
        items.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)
        return items[:limit]

    def save_skill_draft(self, draft: dict[str, Any], *, draft_id: str | None = None) -> dict[str, Any]:
        now = utc_now_iso()
        doc_id = draft_id or uuid.uuid4().hex
        doc_data = {
            "ownerId": self.owner_id,
            "name": str(draft.get("name") or "Learned Skill").strip()[:120],
            "description": str(draft.get("description") or "").strip()[:300],
            "prompt": str(draft.get("prompt") or "").strip()[:16000],
            "rationale": str(draft.get("rationale") or "").strip()[:500],
            "defaultModel": normalize_model_label(draft.get("defaultModel") or "Auto-Route"),
            "status": str(draft.get("status") or "pending"),
            "createdAt": str(draft.get("createdAt") or now),
            "updatedAt": now,
        }
        self.db.collection("skill_drafts").document(doc_id).set(doc_data)
        return {**doc_data, "id": doc_id}

    def delete_skill_draft(self, draft_id: str) -> None:
        ref = self.db.collection("skill_drafts").document(draft_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()

    # ---------- HR-01 & CEO 1-4 Bullet Upgrade Proposals ----------

    def list_upgrade_proposals(self, limit: int = 30) -> list[dict[str, Any]]:
        query = self.db.collection("upgrade_proposals").where(
            filter=FieldFilter("ownerId", "==", self.owner_id)
        )
        items: list[dict[str, Any]] = []
        for snap in query.stream():
            row = snap.to_dict() or {}
            row["id"] = snap.id
            items.append(row)
        items.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)
        return items[:limit]

    def save_upgrade_proposal(self, proposal: dict[str, Any], *, proposal_id: str | None = None) -> dict[str, Any]:
        now = utc_now_iso()
        doc_id = proposal_id or str(proposal.get("id") or uuid.uuid4().hex)
        existing_created = str(proposal.get("createdAt") or now)
        snap = self.db.collection("upgrade_proposals").document(doc_id).get()
        if snap.exists:
            old = snap.to_dict() or {}
            if old.get("ownerId") != self.owner_id:
                raise PermissionError("Cannot overwrite another owner's upgrade proposal.")
            existing_created = str(old.get("createdAt") or existing_created)
        raw_bullets = proposal.get("bullets") if isinstance(proposal.get("bullets"), list) else []
        bullets = [str(b).strip()[:240] for b in raw_bullets if str(b).strip()][:4]
        doc_data = {
            "ownerId": self.owner_id,
            "targetId": str(proposal.get("targetId") or "ceo").strip().lower()[:48],
            "targetName": str(proposal.get("targetName") or "CEO").strip()[:80],
            "kind": str(proposal.get("kind") or "upgrade").strip()[:32],
            "title": str(proposal.get("title") or "HR-01 Proposal").strip()[:120],
            "bullets": bullets,
            "requiresFounderApproval": bool(proposal.get("requiresFounderApproval", True)),
            "status": str(proposal.get("status") or "pending")[:24],
            "skillDraft": proposal.get("skillDraft") if isinstance(proposal.get("skillDraft"), dict) else None,
            "createdAt": existing_created,
            "updatedAt": now,
        }
        self.db.collection("upgrade_proposals").document(doc_id).set(doc_data)
        return {**doc_data, "id": doc_id}

    def delete_upgrade_proposal(self, proposal_id: str) -> None:
        ref = self.db.collection("upgrade_proposals").document(proposal_id)
        snap = ref.get()
        if snap.exists and (snap.to_dict() or {}).get("ownerId") == self.owner_id:
            ref.delete()


def lookup_automation_doc_unscoped(automation_id: str) -> dict[str, Any] | None:
    """Fetch a single automation doc by ID for constant-time webhook secret verification."""
    ensure_firebase_admin()
    db = fb_firestore.client(database_id=get_firestore_database_id())
    snap = db.collection("automations").document(automation_id).get()
    if not snap.exists:
        return None
    row = snap.to_dict() or {}
    row["id"] = snap.id
    row["model"] = normalize_model_label(row.get("model"))
    return row


def list_due_scheduled_automations() -> list[dict[str, Any]]:
    """Fetch all enabled scheduled automations across owners (used by authenticated scheduler tick)."""
    ensure_firebase_admin()
    db = fb_firestore.client(database_id=get_firestore_database_id())
    query = db.collection("automations").where(filter=FieldFilter("enabled", "==", True))
    items: list[dict[str, Any]] = []
    for snap in query.stream():
        row = snap.to_dict() or {}
        if row.get("triggerType") == "schedule":
            row["id"] = snap.id
            row["model"] = normalize_model_label(row.get("model"))
            items.append(row)
    return items


def atomic_write_json(path: Path, payload: Any) -> None:
    """Atomically write JSON with 0o600 permissions (used for local test utilities)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=".tmp_", suffix=".json")
    try:
        os.chmod(tmp_name, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise
