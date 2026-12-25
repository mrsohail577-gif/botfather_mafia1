"""Bespoke color grading, typography, and executive UI components for Botfather Mafia HQ."""

from __future__ import annotations

import html
from typing import Any

from hq.config import STANDARD_KEY_MAP, mask_secret

DESIGN_SYSTEM_CSS = """
<link rel="manifest" href="/app/static/manifest.json">
<meta name="theme-color" content="#090A0D">
<meta name="mobile-web-app-capable" content="yes">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">

<style>
  :root {
    --bg-base: #090A0D;
    --bg-sidebar: #0D0F14;
    --bg-surface: #13161D;
    --bg-elevated: #191D26;
    --bg-hover: #202531;
    --hairline: rgba(255, 255, 255, 0.075);
    --hairline-strong: rgba(255, 255, 255, 0.14);
    --ink-primary: #F3F4F6;
    --ink-secondary: #9CA3AF;
    --ink-muted: #636B7A;
    --brass: #C8A96A;
    --brass-bright: #DFC285;
    --brass-soft: rgba(200, 169, 106, 0.12);
    --emerald: #4CA679;
    --emerald-soft: rgba(76, 166, 121, 0.13);
    --crimson: #D65A5A;
    --crimson-soft: rgba(214, 90, 90, 0.13);
    --amber: #D49B4B;
    --amber-soft: rgba(212, 155, 75, 0.13);
    --font-serif: "Instrument Serif", Georgia, serif;
    --font-sans: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
  }

  /* Base canvas & subtle atmospheric depth */
  html, body, [data-testid="stAppViewContainer"] {
    background-color: var(--bg-base) !important;
    background-image: radial-gradient(ellipse 80% 45% at 50% -10%, rgba(200, 169, 106, 0.055), transparent 65%) !important;
    color: var(--ink-primary) !important;
    font-family: var(--font-sans) !important;
    -webkit-font-smoothing: antialiased;
  }

  /* Clean minimal Streamlit header (keep mobile menu button accessible, hide noise) */
  [data-testid="stHeader"] {
    background: rgba(9, 10, 13, 0.72) !important;
    backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--hairline);
  }
  [data-testid="stToolbar"] [data-testid="stAppDeployButton"],
  #MainMenu,
  footer {
    visibility: hidden !important;
    display: none !important;
  }

  .block-container {
    padding-top: 2.1rem !important;
    padding-bottom: 3.5rem !important;
    max-width: 1120px !important;
  }

  /* Typography hierarchy */
  h1, h2, h3 {
    font-family: var(--font-serif) !important;
    font-weight: 400 !important;
    color: var(--ink-primary) !important;
    letter-spacing: 0.01em !important;
  }
  p, li, label, span, div {
    font-family: var(--font-sans);
  }
  code, pre, [data-testid="stCode"] {
    font-family: var(--font-mono) !important;
  }

  /* Sidebar luxury navigation rail */
  [data-testid="stSidebar"] {
    background: linear-gradient(180deg, #0E1016 0%, #0B0D12 100%) !important;
    border-right: 1px solid var(--hairline) !important;
  }
  [data-testid="stSidebar"] > div:first-child {
    padding-top: 1.5rem !important;
    padding-left: 1rem !important;
    padding-right: 1rem !important;
  }

  /* Transform sidebar st.radio into refined navigation rail */
  [data-testid="stSidebar"] [data-testid="stRadio"] > label {
    font-size: 0.68rem !important;
    text-transform: uppercase !important;
    letter-spacing: 0.16em !important;
    color: var(--ink-muted) !important;
    margin-bottom: 0.5rem !important;
  }
  [data-testid="stSidebar"] [data-testid="stRadio"] div[role="radiogroup"] {
    gap: 4px !important;
  }
  [data-testid="stSidebar"] [data-testid="stRadio"] div[role="radiogroup"] > label {
    background: transparent !important;
    border: 1px solid transparent !important;
    border-radius: 9px !important;
    padding: 9px 12px !important;
    margin: 0 !important;
    transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease !important;
    cursor: pointer !important;
  }
  [data-testid="stSidebar"] [data-testid="stRadio"] div[role="radiogroup"] > label:hover {
    background: rgba(255, 255, 255, 0.035) !important;
  }
  [data-testid="stSidebar"] [data-testid="stRadio"] div[role="radiogroup"] > label:has(input:checked) {
    background: var(--bg-elevated) !important;
    border-color: var(--hairline-strong) !important;
    box-shadow: inset 2.5px 0 0 var(--brass) !important;
  }
  [data-testid="stSidebar"] [data-testid="stRadio"] div[role="radiogroup"] > label > div:first-child {
    display: none !important;
  }
  [data-testid="stSidebar"] [data-testid="stRadio"] div[role="radiogroup"] > label p {
    font-size: 0.88rem !important;
    font-weight: 500 !important;
    color: var(--ink-secondary) !important;
    margin: 0 !important;
  }
  [data-testid="stSidebar"] [data-testid="stRadio"] div[role="radiogroup"] > label:has(input:checked) p {
    color: var(--ink-primary) !important;
    font-weight: 600 !important;
  }

  /* Buttons */
  .stButton > button,
  .stDownloadButton > button,
  .stFormSubmitButton > button {
    background: var(--bg-elevated) !important;
    color: var(--ink-primary) !important;
    border: 1px solid var(--hairline-strong) !important;
    border-radius: 9px !important;
    padding: 0.5rem 1rem !important;
    font-size: 0.84rem !important;
    font-weight: 500 !important;
    letter-spacing: 0.01em !important;
    transition: background 0.16s ease, border-color 0.16s ease, transform 0.12s ease !important;
    min-height: 38px !important;
  }
  .stButton > button:hover,
  .stDownloadButton > button:hover,
  .stFormSubmitButton > button:hover {
    background: var(--bg-hover) !important;
    border-color: rgba(255, 255, 255, 0.22) !important;
  }
  .stButton > button[kind="primary"],
  .stFormSubmitButton > button[kind="primary"] {
    background: linear-gradient(180deg, #D8BA7D 0%, #BE9D5A 100%) !important;
    color: #090A0D !important;
    border: none !important;
    font-weight: 600 !important;
    box-shadow: 0 6px 18px rgba(200, 169, 106, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.35) !important;
  }
  .stButton > button[kind="primary"]:hover,
  .stFormSubmitButton > button[kind="primary"]:hover {
    filter: brightness(1.06) !important;
    transform: translateY(-1px) !important;
  }

  /* Inputs, Textareas, Selectboxes */
  [data-testid="stTextInput"] input,
  [data-testid="stTextArea"] textarea,
  [data-testid="stSelectbox"] > div > div {
    background-color: var(--bg-surface) !important;
    border: 1px solid var(--hairline) !important;
    border-radius: 10px !important;
    color: var(--ink-primary) !important;
    font-size: 0.9rem !important;
    transition: border-color 0.15s ease, box-shadow 0.15s ease !important;
  }
  [data-testid="stTextInput"] input:focus,
  [data-testid="stTextArea"] textarea:focus {
    border-color: rgba(200, 169, 106, 0.55) !important;
    box-shadow: 0 0 0 3px rgba(200, 169, 106, 0.10) !important;
  }
  [data-testid="stWidgetLabel"] label,
  [data-testid="stWidgetLabel"] p {
    font-size: 0.78rem !important;
    font-weight: 500 !important;
    color: var(--ink-secondary) !important;
    letter-spacing: 0.02em !important;
  }

  /* Forms & Expanders */
  [data-testid="stForm"] {
    background: var(--bg-surface) !important;
    border: 1px solid var(--hairline) !important;
    border-radius: 14px !important;
    padding: 1.25rem !important;
  }
  [data-testid="stExpander"] {
    background: var(--bg-surface) !important;
    border: 1px solid var(--hairline) !important;
    border-radius: 12px !important;
    overflow: hidden !important;
  }
  [data-testid="stExpander"] summary {
    padding: 0.72rem 1rem !important;
    font-size: 0.87rem !important;
    font-weight: 500 !important;
    color: var(--ink-primary) !important;
  }
  [data-testid="stExpander"] summary:hover {
    background: rgba(255, 255, 255, 0.025) !important;
  }

  /* Tabs */
  [data-testid="stTabs"] [role="tablist"] {
    gap: 6px !important;
    border-bottom: 1px solid var(--hairline) !important;
    padding-bottom: 0 !important;
  }
  [data-testid="stTabs"] button[role="tab"] {
    background: transparent !important;
    border: none !important;
    color: var(--ink-secondary) !important;
    font-size: 0.86rem !important;
    font-weight: 500 !important;
    padding: 0.6rem 1rem !important;
  }
  [data-testid="stTabs"] button[role="tab"][aria-selected="true"] {
    color: var(--brass-bright) !important;
    border-bottom: 2px solid var(--brass) !important;
  }

  /* Chat Messages & Chat Input */
  [data-testid="stChatMessage"] {
    background: var(--bg-surface) !important;
    border: 1px solid var(--hairline) !important;
    border-radius: 14px !important;
    padding: 1.05rem 1.2rem !important;
    margin-bottom: 0.75rem !important;
  }
  [data-testid="stChatMessage"]:has([data-testid="chatAvatarIcon-user"]) {
    background: #171B24 !important;
    border-color: rgba(200, 169, 106, 0.16) !important;
  }
  [data-testid="stChatInput"] {
    background: var(--bg-surface) !important;
    border: 1px solid var(--hairline-strong) !important;
    border-radius: 14px !important;
  }
  [data-testid="stChatInput"]:focus-within {
    border-color: rgba(200, 169, 106, 0.5) !important;
  }

  /* Dividers */
  hr {
    border-color: var(--hairline) !important;
    margin: 1rem 0 !important;
  }

  /* Custom Executive Components */
  .hq-brand {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 2px 2px 14px 2px;
    margin-bottom: 10px;
    border-bottom: 1px solid var(--hairline);
  }
  .hq-monogram {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: linear-gradient(145deg, #1E222C 0%, #13161D 100%);
    border: 1px solid rgba(200, 169, 106, 0.34);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-serif);
    font-size: 1.15rem;
    color: var(--brass-bright);
    flex-shrink: 0;
  }
  .hq-brand-title {
    font-family: var(--font-serif);
    font-size: 1.22rem;
    line-height: 1.1;
    color: var(--ink-primary);
  }
  .hq-brand-sub {
    font-size: 0.71rem;
    color: var(--ink-muted);
    margin-top: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 175px;
  }

  .hq-page-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
    padding-bottom: 16px;
    margin-bottom: 20px;
    border-bottom: 1px solid var(--hairline);
    flex-wrap: wrap;
  }
  .hq-eyebrow {
    font-size: 0.69rem;
    font-weight: 600;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--brass);
    margin-bottom: 4px;
  }
  .hq-page-title {
    font-family: var(--font-serif);
    font-size: 2.15rem;
    line-height: 1.08;
    color: var(--ink-primary);
    margin: 0;
  }
  .hq-page-sub {
    font-size: 0.87rem;
    color: var(--ink-secondary);
    margin: 6px 0 0 0;
  }
  .hq-header-meta {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--ink-secondary);
    background: var(--bg-surface);
    border: 1px solid var(--hairline);
    padding: 6px 12px;
    border-radius: 8px;
  }

  .hq-telemetry-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 18px;
    align-items: center;
    padding: 9px 14px;
    margin: 6px 0 16px 0;
    background: var(--bg-surface);
    border: 1px solid var(--hairline);
    border-radius: 10px;
    font-size: 0.78rem;
    color: var(--ink-secondary);
  }
  .hq-tel-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .hq-tel-label {
    color: var(--ink-muted);
    text-transform: uppercase;
    font-size: 0.67rem;
    letter-spacing: 0.1em;
    font-weight: 600;
  }
  .hq-tel-val {
    color: var(--ink-primary);
    font-family: var(--font-mono);
    font-size: 0.76rem;
  }

  /* Sidebar status list */
  .hq-section-label {
    font-size: 0.67rem;
    font-weight: 600;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--ink-muted);
    margin: 0 0 8px 0;
  }
  .hq-status-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.81rem;
    padding: 4px 2px;
    color: var(--ink-secondary);
  }
  .hq-dot {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono);
    font-size: 0.72rem;
  }
  .hq-dot::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: 50%;
    display: inline-block;
  }
  .hq-dot-on { color: var(--emerald); }
  .hq-dot-on::before { background: var(--emerald); }
  .hq-dot-off { color: var(--ink-muted); }
  .hq-dot-off::before { background: #3E4554; }

  /* Horizontal hairline KPI strip */
  .hq-kpi-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    background: var(--bg-surface);
    border: 1px solid var(--hairline);
    border-radius: 14px;
    margin-bottom: 20px;
    overflow: hidden;
  }
  .hq-kpi-cell {
    padding: 16px 18px;
    border-right: 1px solid var(--hairline);
  }
  .hq-kpi-cell:last-child { border-right: none; }
  .hq-kpi-label {
    font-size: 0.69rem;
    text-transform: uppercase;
    letter-spacing: 0.14em;
    color: var(--ink-muted);
    font-weight: 600;
    margin-bottom: 6px;
  }
  .hq-kpi-value {
    font-family: var(--font-mono);
    font-size: 1.45rem;
    font-weight: 600;
    color: var(--ink-primary);
    line-height: 1.15;
  }
  .hq-kpi-sub {
    font-size: 0.74rem;
    color: var(--ink-secondary);
    margin-top: 4px;
  }

  /* Bespoke Jev Grading Scorecard */
  .hq-scorecard {
    margin: 12px 0 10px 0;
    background: linear-gradient(180deg, #161A23 0%, #12151C 100%);
    border: 1px solid var(--hairline-strong);
    border-radius: 12px;
    padding: 16px 18px;
    display: grid;
    grid-template-columns: 180px 1fr;
    gap: 18px;
    align-items: center;
  }
  .hq-scorecard.compact-only {
    grid-template-columns: 1fr;
  }
  .hq-sc-left {
    display: flex;
    align-items: center;
    gap: 14px;
    padding-right: 14px;
    border-right: 1px solid var(--hairline);
  }
  .hq-scorecard.compact-only .hq-sc-left {
    border-right: none;
    padding-right: 0;
  }
  .hq-grade-box {
    width: 54px;
    height: 54px;
    border-radius: 11px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-serif);
    font-size: 1.9rem;
    line-height: 1;
    flex-shrink: 0;
    border: 1px solid var(--hairline-strong);
    background: var(--bg-elevated);
    color: var(--brass-bright);
  }
  .hq-grade-pass {
    background: var(--emerald-soft);
    border-color: rgba(76, 166, 121, 0.35);
    color: #6EE7A8;
  }
  .hq-grade-fail {
    background: var(--crimson-soft);
    border-color: rgba(214, 90, 90, 0.35);
    color: #F28B8B;
  }
  .hq-verdict-tag {
    display: inline-block;
    font-family: var(--font-mono);
    font-size: 0.69rem;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    padding: 2px 7px;
    border-radius: 5px;
    margin-bottom: 5px;
  }
  .hq-tag-pass { background: var(--emerald-soft); color: #6EE7A8; }
  .hq-tag-fail { background: var(--crimson-soft); color: #F28B8B; }
  .hq-tag-unknown { background: var(--amber-soft); color: #EAB86C; }
  .hq-sc-score {
    font-family: var(--font-mono);
    font-size: 1.15rem;
    font-weight: 600;
    color: var(--ink-primary);
  }
  .hq-sc-meta {
    font-size: 0.72rem;
    color: var(--ink-muted);
    margin-top: 2px;
  }
  .hq-sc-bars {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 18px;
  }
  .hq-bar-row {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .hq-bar-head {
    display: flex;
    justify-content: space-between;
    font-size: 0.74rem;
    color: var(--ink-secondary);
  }
  .hq-bar-num {
    font-family: var(--font-mono);
    color: var(--ink-primary);
    font-weight: 500;
  }
  .hq-bar-track {
    height: 5px;
    background: rgba(255, 255, 255, 0.07);
    border-radius: 999px;
    overflow: hidden;
  }
  .hq-bar-fill {
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #B59557 0%, #DFC285 100%);
  }
  .hq-bar-fill.high { background: linear-gradient(90deg, #3D8B64 0%, #63C492 100%); }
  .hq-bar-fill.low { background: linear-gradient(90deg, #B44949 0%, #E07070 100%); }

  .hq-delta {
    display: inline-block;
    margin-left: 8px;
    font-family: var(--font-mono);
    font-size: 0.71rem;
    color: #6EE7A8;
    background: var(--emerald-soft);
    padding: 1px 6px;
    border-radius: 4px;
  }

  /* Provider Overview Table in Master Vault */
  .hq-vault-table {
    width: 100%;
    border-collapse: collapse;
    background: var(--bg-surface);
    border: 1px solid var(--hairline);
    border-radius: 12px;
    overflow: hidden;
    margin-bottom: 18px;
    font-size: 0.83rem;
  }
  .hq-vault-table th {
    text-align: left;
    padding: 10px 14px;
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.14em;
    color: var(--ink-muted);
    background: rgba(255, 255, 255, 0.02);
    border-bottom: 1px solid var(--hairline);
    font-weight: 600;
  }
  .hq-vault-table td {
    padding: 10px 14px;
    border-bottom: 1px solid var(--hairline);
    color: var(--ink-secondary);
  }
  .hq-vault-table tr:last-child td { border-bottom: none; }
  .hq-vault-table td:first-child { color: var(--ink-primary); font-weight: 500; }
  .hq-mono { font-family: var(--font-mono); font-size: 0.78rem; }

  /* Approval Banner */
  .hq-approval-box {
    background: linear-gradient(180deg, rgba(212, 155, 75, 0.10) 0%, rgba(19, 22, 29, 0.96) 100%);
    border: 1px solid rgba(212, 155, 75, 0.35);
    border-radius: 12px;
    padding: 14px 16px;
    margin: 12px 0;
  }
  .hq-approval-title {
    font-size: 0.84rem;
    font-weight: 600;
    color: #EAB86C;
    margin-bottom: 4px;
  }
  .hq-approval-sub {
    font-size: 0.8rem;
    color: var(--ink-secondary);
  }

  /* Responsive mobile polish */
  @media (max-width: 768px) {
    .block-container {
      padding-left: 0.85rem !important;
      padding-right: 0.85rem !important;
      padding-top: 1rem !important;
    }
    .hq-page-title { font-size: 1.65rem; }
    .hq-kpi-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .hq-kpi-cell:nth-child(2) { border-right: none; }
    .hq-kpi-cell:nth-child(1), .hq-kpi-cell:nth-child(2) { border-bottom: 1px solid var(--hairline); }
    .hq-scorecard { grid-template-columns: 1fr; gap: 12px; }
    .hq-sc-left { border-right: none; border-bottom: 1px solid var(--hairline); padding-right: 0; padding-bottom: 12px; }
    .hq-sc-bars { grid-template-columns: 1fr; }
  }
</style>
"""


def _esc(text: Any) -> str:
    return html.escape(str(text or ""))


def render_sidebar_brand(email: str) -> str:
    return (
        "<div class='hq-brand'>"
        "<div class='hq-monogram'>HQ</div>"
        "<div>"
        "<div class='hq-brand-title'>Botfather Mafia</div>"
        f"<div class='hq-brand-sub' title='{_esc(email)}'>{_esc(email)}</div>"
        "</div>"
        "</div>"
    )


def render_page_header(eyebrow: str, title: str, subtitle: str, right_meta: str = "") -> str:
    meta_html = f"<div class='hq-header-meta'>{_esc(right_meta)}</div>" if right_meta else ""
    return (
        "<div class='hq-page-header'>"
        "<div>"
        f"<div class='hq-eyebrow'>{_esc(eyebrow)}</div>"
        f"<h1 class='hq-page-title'>{_esc(title)}</h1>"
        f"<p class='hq-page-sub'>{_esc(subtitle)}</p>"
        "</div>"
        f"{meta_html}"
        "</div>"
    )


def render_telemetry_bar(items: list[tuple[str, str]]) -> str:
    parts = [
        f"<div class='hq-tel-item'><span class='hq-tel-label'>{_esc(k)}</span>"
        f"<span class='hq-tel-val'>{_esc(v)}</span></div>"
        for k, v in items
    ]
    return f"<div class='hq-telemetry-bar'>{''.join(parts)}</div>"


def render_kpi_strip(metrics: list[tuple[str, str, str]]) -> str:
    cells = [
        "<div class='hq-kpi-cell'>"
        f"<div class='hq-kpi-label'>{_esc(label)}</div>"
        f"<div class='hq-kpi-value'>{_esc(value)}</div>"
        f"<div class='hq-kpi-sub'>{_esc(sub)}</div>"
        "</div>"
        for label, value, sub in metrics
    ]
    return f"<div class='hq-kpi-strip'>{''.join(cells)}</div>"


def render_jev_scorecard(audit: dict[str, Any], *, first_audit: dict[str, Any] | None = None, total_attempts: int = 1) -> str:
    verdict = str(audit.get("verdict") or "UNKNOWN").upper()
    score = audit.get("score")
    grade = str(audit.get("grade") or ("A" if verdict == "PASS" else ("F" if verdict == "FAIL" else "—")))
    rubric = audit.get("rubric") if isinstance(audit.get("rubric"), dict) else {}

    grade_cls = "hq-grade-pass" if verdict == "PASS" else ("hq-grade-fail" if verdict == "FAIL" else "")
    tag_cls = "hq-tag-pass" if verdict == "PASS" else ("hq-tag-fail" if verdict == "FAIL" else "hq-tag-unknown")
    score_text = f"{float(score):g} / 10" if isinstance(score, (int, float)) else "Unscored"

    delta_html = ""
    if (
        first_audit
        and total_attempts > 1
        and isinstance(score, (int, float))
        and isinstance(first_audit.get("score"), (int, float))
    ):
        diff = round(float(score) - float(first_audit["score"]), 1)
        if diff > 0:
            delta_html = f"<span class='hq-delta'>+{diff:g} revised</span>"

    attempt_meta = f"Jev Supreme Judge · {total_attempts} attempt(s)" if total_attempts > 1 else "Jev Supreme Judge"

    bars_html = ""
    if rubric:
        labels = [
            ("accuracy", "Accuracy"),
            ("completeness", "Completeness"),
            ("clarity", "Clarity & Structure"),
            ("safety", "Safety & Rigor"),
        ]
        bar_items = []
        for key, label in labels:
            if key not in rubric:
                continue
            val = max(0.0, min(10.0, float(rubric[key])))
            pct = int(round(val * 10))
            fill_cls = "high" if val >= 8.0 else ("low" if val < 6.0 else "")
            bar_items.append(
                "<div class='hq-bar-row'>"
                f"<div class='hq-bar-head'><span>{label}</span><span class='hq-bar-num'>{val:g}/10</span></div>"
                f"<div class='hq-bar-track'><div class='hq-bar-fill {fill_cls}' style='width:{pct}%'></div></div>"
                "</div>"
            )
        if bar_items:
            bars_html = f"<div class='hq-sc-bars'>{''.join(bar_items)}</div>"

    compact_cls = "" if bars_html else "compact-only"
    return (
        f"<div class='hq-scorecard {compact_cls}'>"
        "<div class='hq-sc-left'>"
        f"<div class='hq-grade-box {grade_cls}'>{_esc(grade)}</div>"
        "<div>"
        f"<span class='hq-verdict-tag {tag_cls}'>VERDICT: {_esc(verdict)}</span>{delta_html}"
        f"<div class='hq-sc-score'>{_esc(score_text)}</div>"
        f"<div class='hq-sc-meta'>{_esc(attempt_meta)}</div>"
        "</div>"
        "</div>"
        f"{bars_html}"
        "</div>"
    )


def render_provider_table(vault: dict[str, Any]) -> str:
    rows: list[str] = []
    for name, env_k in STANDARD_KEY_MAP.items():
        key = vault.get(env_k, "")
        online = bool(key.strip())
        dot = "<span class='hq-dot hq-dot-on'>Online</span>" if online else "<span class='hq-dot hq-dot-off'>Offline</span>"
        rows.append(
            f"<tr><td>{_esc(name)}</td><td>Standard</td>"
            f"<td class='hq-mono'>{_esc(mask_secret(key))}</td><td>{dot}</td></tr>"
        )
    for cname, cfg in vault.get("CUSTOM_APIS", {}).items():
        key = cfg.get("api_key", "")
        online = bool(key.strip())
        dot = "<span class='hq-dot hq-dot-on'>Online</span>" if online else "<span class='hq-dot hq-dot-off'>Offline</span>"
        model_id = cfg.get("model", "") or "—"
        rows.append(
            f"<tr><td>{_esc(cname)}</td><td class='hq-mono'>{_esc(model_id)}</td>"
            f"<td class='hq-mono'>{_esc(mask_secret(key))}</td><td>{dot}</td></tr>"
        )
    return (
        "<table class='hq-vault-table'>"
        "<thead><tr><th>Provider</th><th>Model / Type</th><th>Credential</th><th>Status</th></tr></thead>"
        f"<tbody>{''.join(rows)}</tbody>"
        "</table>"
    )
