"""Hierarchical Personal Memory & Standing Orders engine for Botfather Mafia."""

from __future__ import annotations

import re
from typing import Any

MEMORY_KINDS = ("standing_order", "preference", "fact", "project", "episodic")


def normalize_memory_item(raw: dict[str, Any]) -> dict[str, Any]:
    """Validate and bound a personal memory or standing order record."""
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
    return {
        "kind": kind,
        "title": title or (content[:60] + ("..." if len(content) > 60 else "")),
        "content": content,
        "tags": tags,
        "importance": importance,
        "active": bool(raw.get("active", True)),
        "source": str(raw.get("source") or "owner").strip()[:40],
    }


def search_memories(
    memories: list[dict[str, Any]],
    query: str,
    *,
    kind: str | None = None,
    limit: int = 8,
) -> list[dict[str, Any]]:
    """Rank active memories by keyword overlap, tag match, and importance."""
    active = [m for m in memories if m.get("active", True)]
    if kind and kind in MEMORY_KINDS:
        active = [m for m in active if m.get("kind") == kind]
    tokens = {w for w in re.findall(r"[a-z0-9]{2,}", (query or "").lower())}
    scored: list[tuple[float, dict[str, Any]]] = []
    for item in active:
        haystack = " ".join(
            [
                str(item.get("title") or ""),
                str(item.get("content") or ""),
                " ".join(item.get("tags") or []),
            ]
        ).lower()
        overlap = sum(1 for tok in tokens if tok in haystack) if tokens else 0
        # Standing orders and high-importance preferences always remain discoverable
        base_score = overlap * 3.0 + float(item.get("importance", 3)) * 0.4
        if not tokens or overlap > 0:
            scored.append((base_score, item))
    scored.sort(key=lambda pair: (pair[0], str(pair[1].get("updatedAt") or "")), reverse=True)
    return [m for _, m in scored[: max(1, min(limit, 20))]]


def build_memory_context_block(
    memories: list[dict[str, Any]],
    user_query: str,
    *,
    max_orders: int = 8,
    max_relevant: int = 6,
) -> str:
    """Build a bounded, high-signal Standing Orders + Personal Memory block for system prompts."""
    active = [m for m in memories if m.get("active", True) and str(m.get("content") or "").strip()]
    if not active:
        return ""

    orders = [m for m in active if m.get("kind") == "standing_order"]
    orders.sort(key=lambda m: (int(m.get("importance", 3)), str(m.get("updatedAt") or "")), reverse=True)
    orders = orders[:max_orders]

    others = [m for m in active if m.get("kind") != "standing_order"]
    relevant = search_memories(others, user_query, limit=max_relevant)
    # If query had no keyword overlap, include top 3 highest-importance preferences/projects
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
    return "\n\n" + "\n\n".join(sections)
