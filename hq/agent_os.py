"""Pure-stdlib loader & bounded compiler for versioned SKILL.md operating manuals and LESSONS.md."""

from __future__ import annotations

import functools
from pathlib import Path
from typing import Any

SKILLS_LIBRARY_DIR = Path(__file__).resolve().parent / "skills_library"
VALID_ROLES = ("ceo", "hr", "jev")


def parse_frontmatter(md_text: str) -> tuple[dict[str, str], str]:
    """Parse minimal single-line YAML frontmatter (`key: value`) without third-party dependencies."""
    text = (md_text or "").replace("\r\n", "\n")
    if not text.startswith("---\n"):
        return {}, text.strip()
    end_idx = text.find("\n---\n", 4)
    if end_idx == -1:
        return {}, text.strip()
    raw_meta = text[4:end_idx]
    body = text[end_idx + 5 :].strip()
    meta: dict[str, str] = {}
    for line in raw_meta.splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        key = k.strip().lower()
        if key:
            meta[key] = v.strip().strip('"').strip("'")
    return meta, body


@functools.lru_cache(maxsize=1)
def _load_all_cached() -> tuple[dict[str, Any], ...]:
    docs: list[dict[str, Any]] = []
    if not SKILLS_LIBRARY_DIR.exists():
        return ()
    for role in VALID_ROLES:
        role_dir = SKILLS_LIBRARY_DIR / role
        if not role_dir.is_dir():
            continue
        for md_path in sorted(role_dir.glob("*.md")):
            raw = md_path.read_text(encoding="utf-8")
            meta, body = parse_frontmatter(raw)
            skill_id = meta.get("name") or md_path.stem
            triggers = [t.strip().lower() for t in meta.get("triggers", "").split(",") if t.strip()]
            docs.append(
                {
                    "id": skill_id,
                    "name": skill_id,
                    "role": meta.get("role") or role,
                    "version": meta.get("version") or "1.0.0",
                    "purpose": meta.get("purpose") or "",
                    "triggers": triggers,
                    "body": body,
                    "path": str(md_path.relative_to(SKILLS_LIBRARY_DIR.parent.parent)),
                }
            )
    return tuple(docs)


def list_role_skills(role_id: str) -> list[dict[str, Any]]:
    """List parsed SKILL.md operating manuals for `ceo`, `hr`, `jev`, or `all`."""
    target = (role_id or "all").strip().lower()
    all_docs = _load_all_cached()
    if target == "all":
        return [dict(d) for d in all_docs]
    return [dict(d) for d in all_docs if d["role"] == target]


def get_skill_doc(skill_id: str) -> dict[str, Any] | None:
    """Return a single parsed SKILL.md operating manual by ID."""
    target = (skill_id or "").strip().lower()
    for doc in _load_all_cached():
        if doc["id"].lower() == target:
            return dict(doc)
    return None


def format_lessons_block(
    lessons: list[dict[str, Any]] | None,
    *,
    max_items: int = 8,
    max_chars: int = 1200,
) -> str:
    """Format living lessons concisely while strictly honoring `max_chars`."""
    if not lessons or max_chars <= 0:
        return ""
    header = "[LEARNED LESSONS]\n"
    if len(header) >= max_chars:
        return header[:max_chars]

    lines: list[str] = []
    used = len(header)
    for item in lessons[: max(1, max_items)]:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()[:80]
        content = str(item.get("content") or "").strip()[:240]
        if not content:
            continue
        src = str(item.get("source") or "approved").strip()[:20]
        line = f"- ({src}) {title}: {content}" if title else f"- ({src}) {content}"
        extra = len(line) + (1 if lines else 0)
        if used + extra > max_chars:
            remaining = max_chars - used - (1 if lines else 0)
            if remaining > 16:
                lines.append(line[: remaining - 3].rstrip() + "...")
            break
        lines.append(line)
        used += extra

    if not lines:
        return ""
    return header + "\n".join(lines)


def compile_role_operating_manual(
    role_id: str,
    *,
    lessons: list[dict[str, Any]] | None = None,
    selected_skill_ids: list[str] | None = None,
    max_chars: int = 6000,
) -> str:
    """Compile a bounded Markdown operating manual for `ceo`, `hr`, or `jev` including active lessons."""
    role_key = (role_id or "").strip().lower()
    if max_chars <= 0:
        return ""

    skills = list_role_skills(role_key)
    if selected_skill_ids:
        allow = {s.strip().lower() for s in selected_skill_ids if s and s.strip()}
        skills = [s for s in skills if s["id"].lower() in allow]

    header = f"[OPERATING MANUAL: {role_key.upper()}]\n"
    lessons_block = ""
    if lessons:
        # Reserve up to 30% of the budget (capped at 1200 chars) so learned lessons are never silently dropped.
        lesson_budget = min(1200, max(120, int(max_chars * 0.3)))
        lessons_block = format_lessons_block(lessons, max_chars=lesson_budget)

    reserved_tail = (len(lessons_block) + 2) if lessons_block else 0
    skill_budget = max(0, max_chars - len(header) - reserved_tail)

    chunks: list[str] = []
    used = 0
    for sk in skills:
        section = f"\n## Skill: {sk['id']} (v{sk['version']})\n{sk['body']}\n"
        if used + len(section) <= skill_budget:
            chunks.append(section)
            used += len(section)
        else:
            remaining = skill_budget - used
            if remaining > 60:
                chunks.append(section[: remaining - 14].rstrip() + "\n...[trimmed]\n")
            break

    parts = [header + "".join(chunks).strip()]
    if lessons_block:
        parts.append(lessons_block)
    combined = "\n\n".join(p for p in parts if p.strip())
    if len(combined) > max_chars:
        return combined[:max_chars]
    return combined


def get_os_summary() -> dict[str, Any]:
    """Return skill counts and metadata per executive role for UI/API inspection."""
    all_docs = _load_all_cached()
    by_role: dict[str, list[dict[str, Any]]] = {r: [] for r in VALID_ROLES}
    for doc in all_docs:
        if doc["role"] in by_role:
            by_role[doc["role"]].append(
                {
                    "id": doc["id"],
                    "version": doc["version"],
                    "purpose": doc["purpose"],
                    "triggers": doc["triggers"],
                    "path": doc["path"],
                }
            )
    counts = {r: len(by_role[r]) for r in VALID_ROLES}
    counts["total"] = len(all_docs)
    return {"counts": counts, "roles": by_role}
