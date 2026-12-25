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
    ) -> dict[str, Any]:
        doc_id = uuid.uuid4().hex
        now = utc_now_iso()
        doc_data: dict[str, Any] = {
            "ownerId": self.owner_id,
            "task": (task or "")[:16000],
            "workerModel": (worker_model or "Manual")[:120],
            "output": (output or "")[:32000],
            "verdict": verdict if verdict in ("PASS", "FAIL", "UNKNOWN") else "UNKNOWN",
            "grade": (grade or "—")[:4],
            "notes": (notes or "")[:16000],
            "attempt": int(attempt),
            "createdAt": now,
        }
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
