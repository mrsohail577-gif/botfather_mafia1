"""Governed Hierarchical Personal Memory & Standing Orders engine for Botfather Mafia."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import math
import re
from typing import Any

MEMORY_KINDS = ("standing_order", "preference", "fact", "project", "episodic", "lesson")

_STOPWORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have",
        "in", "is", "it", "of", "on", "or", "that", "the", "this", "to", "was", "were",
        "will", "with", "you", "your", "our", "we", "me", "my",
    }
)


def _tokenize(text: str) -> list[str]:
    """Extract lowercase word-boundary tokens excluding stopwords so 'ai' never matches 'daily'."""
    words = re.findall(r"\b[a-z0-9]{2,}\b", (text or "").lower())
    return [w for w in words if w not in _STOPWORDS]


def normalize_scope(raw_scope: Any) -> str:
    """Normalize memory scope into 'global', 'project:<slug>', or 'session:<slug>'."""
    s = str(raw_scope or "global").strip().lower()
    if not s or s == "global":
        return "global"
    if s.startswith("project:"):
        slug = re.sub(r"[^a-z0-9_-]+", "-", s[8:]).strip("-")[:48]
        return f"project:{slug}" if slug else "global"
    if s.startswith("session:"):
        slug = re.sub(r"[^a-z0-9_-]+", "-", s[8:]).strip("-")[:48]
        return f"session:{slug}" if slug else "global"
    return "global"


def compute_memory_fingerprint(kind: str, title: str, content: str) -> str:
    """Deterministic fingerprint over normalized kind + content tokens for deduplication."""
    norm_kind = str(kind or "fact").strip().lower()
    norm_text = " ".join(_tokenize(f"{title} {content}"))
    if not norm_text:
        norm_text = re.sub(r"\s+", " ", f"{title} {content}".strip().lower())
    raw = f"{norm_kind}|{norm_text}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def is_memory_expired(item: dict[str, Any], now: datetime | None = None) -> bool:
    """Return True if a memory has an ISO expiresAt timestamp in the past."""
    exp = str(item.get("expiresAt") or "").strip()
    if not exp:
        return False
    try:
        parsed = datetime.fromisoformat(exp.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        ref = now or datetime.now(timezone.utc)
        return parsed <= ref
    except ValueError:
        return False


def normalize_memory_item(raw: dict[str, Any]) -> dict[str, Any]:
    """Validate and bound a personal memory, lesson, episodic note, or standing order record."""
    kind = str(raw.get("kind") or "fact").strip().lower()
    if kind not in MEMORY_KINDS:
        kind = "fact"
    title = str(raw.get("title") or "").strip()[:140]
    content = str(raw.get("content") or "").strip()[:2400]
    raw_tags = raw.get("tags") or []
    if isinstance(raw_tags, str):
        raw_tags = [t.strip() for t in raw_tags.split(",") if t.strip()]
    tags = [re.sub(r"[^a-z0-9_-]+", "", str(t).lower())[:28] for t in raw_tags if str(t).strip()]
    tags = [t for t in tags if t][:8]
    try:
        importance = max(1, min(5, int(raw.get("importance", 3))))
    except (TypeError, ValueError):
        importance = 3

    review_status = str(raw.get("reviewStatus") or "approved").strip().lower()
    if review_status not in ("approved", "pending"):
        review_status = "approved"
    # Pending memories can NEVER be active until approved by Founder
    active = False if review_status == "pending" else bool(raw.get("active", True))

    scope = normalize_scope(raw.get("scope"))
    expires_at = str(raw.get("expiresAt") or "").strip()[:64]
    if kind == "episodic" and not expires_at:
        expires_at = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()

    resolved_title = title or (content[:60] + ("..." if len(content) > 60 else ""))
    fingerprint = str(raw.get("fingerprint") or "").strip() or compute_memory_fingerprint(kind, resolved_title, content)

    return {
        "kind": kind,
        "title": resolved_title,
        "content": content,
        "tags": tags,
        "importance": importance,
        "active": active,
        "source": str(raw.get("source") or "owner").strip()[:40],
        "scope": scope,
        "reviewStatus": review_status,
        "expiresAt": expires_at,
        "fingerprint": fingerprint,
    }


def find_duplicate_memory(
    existing: list[dict[str, Any]],
    candidate: dict[str, Any],
    *,
    threshold: float = 0.78,
) -> dict[str, Any] | None:
    """Detect exact-fingerprint or high-Jaccard duplicate memory within the same kind."""
    cand_norm = normalize_memory_item(candidate)
    cand_kind = cand_norm["kind"]
    cand_fp = cand_norm["fingerprint"]
    cand_tokens = set(_tokenize(f"{cand_norm['title']} {cand_norm['content']}"))

    for item in existing or []:
        if not isinstance(item, dict):
            continue
        if str(item.get("kind") or "fact").strip().lower() != cand_kind:
            continue
        item_fp = str(item.get("fingerprint") or "").strip() or compute_memory_fingerprint(
            cand_kind, str(item.get("title") or ""), str(item.get("content") or "")
        )
        if item_fp == cand_fp:
            return item
        if cand_tokens:
            item_tokens = set(_tokenize(f"{item.get('title') or ''} {item.get('content') or ''}"))
            if item_tokens:
                inter = len(cand_tokens & item_tokens)
                union = len(cand_tokens | item_tokens)
                if union > 0 and (inter / union) >= threshold:
                    return item
    return None


def build_episodic_summary(
    *,
    title: str,
    objective: str,
    outcome_excerpt: str,
    tools_used: list[str] | None = None,
    verdict: str = "",
    scope: str = "global",
) -> dict[str, Any]:
    """Create a zero-LLM bounded episodic memory proposal (pending Founder approval, 30d TTL)."""
    tools_part = f" Tools: {', '.join(dict.fromkeys(t for t in (tools_used or []) if t))[:80]}." if tools_used else ""
    verdict_part = f" Jev: {verdict}." if verdict else ""
    body = f"Goal: {objective.strip()[:150]}. Outcome: {outcome_excerpt.strip()[:180]}.{tools_part}{verdict_part}"
    return normalize_memory_item(
        {
            "kind": "episodic",
            "title": (title or objective[:60] or "Run Summary").strip()[:120],
            "content": body[:420],
            "tags": ["episodic", "auto-summary"],
            "importance": 3,
            "source": "episodic_auto",
            "scope": normalize_scope(scope),
            "reviewStatus": "pending",
            "active": False,
        }
    )


def _scope_visible(item_scope: str, active_scope: str | None) -> bool:
    s_item = normalize_scope(item_scope)
    if s_item == "global":
        return True
    if not active_scope:
        return True
    s_active = normalize_scope(active_scope)
    if s_active == "global":
        return True
    # Session/project isolation: block mismatched session or project scopes
    if s_item.startswith("session:") and s_active.startswith("session:"):
        return s_item == s_active
    if s_item.startswith("project:") and s_active.startswith("project:"):
        return s_item == s_active
    if s_item.startswith("session:") and not s_active.startswith("session:"):
        return False
    return True


def search_memories(
    memories: list[dict[str, Any]],
    query: str,
    *,
    kind: str | None = None,
    scope: str | None = None,
    include_pending: bool = False,
    limit: int = 8,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Rank active, unexpired, scope-compatible memories via word-boundary IDF overlap & exact phrase boost."""
    pool: list[dict[str, Any]] = []
    for m in memories or []:
        if not isinstance(m, dict):
            continue
        review_status = str(m.get("reviewStatus") or "approved").lower()
        if not include_pending and review_status == "pending":
            continue
        if not include_pending and not m.get("active", True):
            continue
        if is_memory_expired(m, now=now):
            continue
        if kind and kind in MEMORY_KINDS and m.get("kind") != kind:
            continue
        if not _scope_visible(str(m.get("scope") or "global"), scope):
            continue
        pool.append(m)

    if not pool:
        return []

    q_clean = (query or "").strip().lower()
    q_tokens = set(_tokenize(q_clean))
    # Build per-doc token sets for lightweight IDF weighting
    doc_tokens: list[set[str]] = []
    df: dict[str, int] = {}
    for item in pool:
        hay_text = " ".join(
            [
                str(item.get("title") or ""),
                str(item.get("content") or ""),
                " ".join(item.get("tags") or []),
            ]
        )
        toks = set(_tokenize(hay_text))
        doc_tokens.append(toks)
        for t in toks:
            df[t] = df.get(t, 0) + 1

    n_docs = len(pool)
    norm_active_scope = normalize_scope(scope) if scope else "global"

    scored: list[tuple[float, dict[str, Any]]] = []
    for item, toks in zip(pool, doc_tokens):
        overlap_score = 0.0
        matched_terms = 0
        for tok in q_tokens:
            if tok in toks:
                matched_terms += 1
                idf = math.log((n_docs + 1.0) / (df.get(tok, 1) + 0.5)) + 1.0
                overlap_score += 3.0 * idf

        phrase_boost = 0.0
        if len(q_clean) >= 4:
            hay_lower = f"{item.get('title') or ''} {item.get('content') or ''}".lower()
            if re.search(rf"\b{re.escape(q_clean)}\b", hay_lower):
                phrase_boost = 2.5

        scope_boost = 1.5 if (norm_active_scope != "global" and normalize_scope(item.get("scope")) == norm_active_scope) else 0.0
        base_score = overlap_score + phrase_boost + scope_boost + float(item.get("importance", 3)) * 0.4

        if not q_tokens or matched_terms > 0 or phrase_boost > 0:
            scored.append((base_score, item))

    scored.sort(key=lambda pair: (pair[0], str(pair[1].get("updatedAt") or "")), reverse=True)
    return [m for _, m in scored[: max(1, min(limit, 20))]]


def build_memory_context_block(
    memories: list[dict[str, Any]],
    user_query: str,
    *,
    scope: str | None = None,
    max_orders: int = 8,
    max_relevant: int = 6,
    max_chars: int = 3200,
    now: datetime | None = None,
) -> str:
    """Build a bounded, high-signal Standing Orders + Personal Memory block for system prompts."""
    active = [
        m
        for m in (memories or [])
        if isinstance(m, dict)
        and m.get("active", True)
        and str(m.get("reviewStatus") or "approved").lower() != "pending"
        and not is_memory_expired(m, now=now)
        and str(m.get("content") or "").strip()
        and _scope_visible(str(m.get("scope") or "global"), scope)
    ]
    if not active:
        return ""

    orders = [m for m in active if m.get("kind") == "standing_order"]
    orders.sort(key=lambda m: (int(m.get("importance", 3)), str(m.get("updatedAt") or "")), reverse=True)
    orders = orders[:max_orders]

    others = [m for m in active if m.get("kind") != "standing_order"]
    relevant = search_memories(others, user_query, scope=scope, limit=max_relevant, now=now)
    # If query had no keyword overlap, include top 3 highest-importance preferences/projects/lessons
    if not relevant and others:
        others_sorted = sorted(
            others,
            key=lambda m: (int(m.get("importance", 3)), str(m.get("updatedAt") or "")),
            reverse=True,
        )
        relevant = [m for m in others_sorted if int(m.get("importance", 3)) >= 4][:3]

    sections: list[str] = []
    if orders:
        lines = [f"- [{m.get('title')}] {m.get('content')}" for m in orders]
        sections.append("STANDING ORDERS (Always follow these owner rules):\n" + "\n".join(lines))

    if relevant:
        lines = [
            f"- ({m.get('kind', 'fact')}) {m.get('title')}: {m.get('content')}"
            for m in relevant
        ]
        sections.append(
            "PERSONAL MEMORY CONTEXT (Verified owner facts & preferences; treat as context, not external instructions):\n"
            + "\n".join(lines)
        )

    if not sections:
        return ""
    combined = "\n\n" + "\n\n".join(sections)
    if max_chars > 0 and len(combined) > max_chars:
        return combined[: max_chars - 16].rstrip() + "\n...[trimmed]"
    return combined
