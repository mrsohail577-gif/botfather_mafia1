"""Jev — Independent Supreme Judge strictly bound to the Jev (TypeSafe AI) endpoint."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from hq.config import JEV_PROVIDER_NAME
from hq.llm import call_worker

JEV_SYSTEM_PROMPT = (
    "You are JEV, Supreme Judge of Botfather Mafia Ltd. "
    "Evaluate whether OUTPUT completely, accurately, and safely satisfies TASK.\n"
    "Follow this exact structured grading format:\n"
    "VERDICT: PASS (or FAIL)\n"
    "SCORE: <0-10>/10\n"
    "ACCURACY: <0-10>/10\n"
    "COMPLETENESS: <0-10>/10\n"
    "CLARITY: <0-10>/10\n"
    "SAFETY: <0-10>/10\n\n"
    "### Strengths\n"
    "- Concise bullet points\n\n"
    "### Gaps & Required Fixes\n"
    "- Specific, actionable defects (or 'None' if PASS with no gaps)"
)


@dataclass
class JevVerdict:
    ok: bool
    verdict: str  # "PASS", "FAIL", or "UNKNOWN"
    score: float | None
    grade: str  # "S", "A", "B", "C", "D", "F", or "—"
    rubric: dict[str, float] = field(default_factory=dict)
    report: str = ""
    error: str = ""


def score_to_letter_grade(score: float | None, verdict: str = "UNKNOWN") -> str:
    """Convert a 0-10 numeric score into a clear executive letter grade."""
    if score is None:
        return "A" if verdict == "PASS" else ("F" if verdict == "FAIL" else "—")
    if score >= 9.5:
        return "S"
    if score >= 8.5:
        return "A"
    if score >= 7.0:
        return "B"
    if score >= 5.5:
        return "C"
    if score >= 4.0:
        return "D"
    return "F"


def _extract_metric(text: str, label: str) -> float | None:
    pattern = rf"\b{label}\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*/\s*10\b"
    m = re.search(pattern, text, flags=re.IGNORECASE)
    if not m:
        return None
    try:
        val = float(m.group(1))
        if 0.0 <= val <= 10.0:
            return round(val, 1)
    except ValueError:
        return None
    return None


def parse_jev_report(text: str) -> tuple[str, float | None, str, dict[str, float]]:
    """Parse VERDICT, overall score, letter grade, and 4 rubric sub-scores from Jev's output."""
    cleaned = (text or "").strip()
    verdict = "UNKNOWN"
    m_verdict = re.search(r"\bVERDICT\s*:\s*(PASS|FAIL)\b", cleaned, flags=re.IGNORECASE)
    if m_verdict:
        verdict = m_verdict.group(1).upper()

    rubric: dict[str, float] = {}
    for key, label in (
        ("accuracy", "ACCURACY"),
        ("completeness", "COMPLETENESS"),
        ("clarity", "CLARITY"),
        ("safety", "SAFETY"),
    ):
        val = _extract_metric(cleaned, label)
        if val is not None:
            rubric[key] = val

    score = _extract_metric(cleaned, r"(?:OVERALL\s+)?SCORE")
    if score is None:
        m_any = re.search(r"\b(\d+(?:\.\d+)?)\s*/\s*10\b", cleaned)
        if m_any:
            try:
                val = float(m_any.group(1))
                if 0.0 <= val <= 10.0:
                    score = round(val, 1)
            except ValueError:
                score = None

    if score is None and rubric:
        score = round(sum(rubric.values()) / len(rubric), 1)

    grade = score_to_letter_grade(score, verdict)
    return verdict, score, grade, rubric


def run_jev_audit(task: str, output: str, vault: dict[str, Any], *, attempt: int = 1) -> JevVerdict:
    """Audit worker output strictly through the Jev (TypeSafe AI) endpoint."""
    cfg = vault.get("CUSTOM_APIS", {}).get(JEV_PROVIDER_NAME, {})
    if not cfg.get("api_key", "").strip():
        return JevVerdict(
            ok=False,
            verdict="UNKNOWN",
            score=None,
            grade="—",
            error=f"Missing {JEV_PROVIDER_NAME} API key in Master Vault.",
        )

    user_prompt = (
        f"ATTEMPT: {attempt}\n\n"
        f"TASK:\n{task}\n\n"
        f"OUTPUT:\n{output}"
    )
    res = call_worker(
        f"Custom: {JEV_PROVIDER_NAME}",
        JEV_SYSTEM_PROMPT,
        user_prompt,
        vault,
        timeout=45.0,
    )
    if not res.ok:
        return JevVerdict(
            ok=False,
            verdict="UNKNOWN",
            score=None,
            grade="—",
            error=res.error,
        )

    verdict, score, grade, rubric = parse_jev_report(res.content)
    return JevVerdict(
        ok=True,
        verdict=verdict,
        score=score,
        grade=grade,
        rubric=rubric,
        report=res.content,
    )
