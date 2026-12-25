"""Botfather Mafia HQ — Private Single-User AI Command Center."""

from __future__ import annotations

import json
from typing import Any

import streamlit as st

from hq.agent import ExecutionOutcome, PendingApproval, execute_order, resume_pending_approval
from hq.auth import AuthUser, get_auth_component, verify_single_user_token
from hq.config import (
    DEFAULT_SYSTEM_PROMPT,
    JEV_DEFAULT_CONFIG,
    JEV_PROVIDER_NAME,
    STANDARD_KEY_MAP,
    get_all_models,
    load_firebase_config,
    mask_secret,
    validate_http_url,
)
from hq.crypto import VaultCryptoError
from hq.jev import run_jev_audit
from hq.llm import is_model_configured, select_auto_route_model, test_provider_connection
from hq.storage import HQStore
from hq.styles import (
    DESIGN_SYSTEM_CSS,
    render_jev_scorecard,
    render_kpi_strip,
    render_page_header,
    render_provider_table,
    render_sidebar_brand,
    render_telemetry_bar,
)

st.set_page_config(
    page_title="Botfather Mafia HQ",
    page_icon="/app/static/icon.svg",
    layout="wide",
    initial_sidebar_state="auto",
)

st.markdown(DESIGN_SYSTEM_CSS, unsafe_allow_html=True)

ALL_TOOLS = {
    "workspace_list": "List Sandbox Files",
    "workspace_read": "Read Sandbox Files",
    "workspace_write": "Write Sandbox Files",
    "web_search": "Live Web Search",
    "http_fetch": "HTTP API Requests",
    "python_exec": "Isolated Python Execution",
}


def _render_auth_gate() -> AuthUser:
    """Enforce strict single-user Google Sign-In before exposing any HQ console."""
    existing: AuthUser | None = st.session_state.get("auth_user")
    if existing is not None:
        return existing

    fb_cfg = load_firebase_config()
    st.markdown("<div style='height: 6vh;'></div>", unsafe_allow_html=True)

    if not fb_cfg:
        st.error(
            "Sign-in configuration is missing (`firebase-applet-config.json`). "
            "Complete authentication setup before launching the console."
        )
        st.stop()

    force_signout = bool(st.session_state.pop("force_signout", False))
    denied_msg = st.session_state.get("auth_denied_msg", "")
    if denied_msg:
        st.error(denied_msg)

    auth_comp = get_auth_component()
    event = auth_comp(
        firebaseConfig=fb_cfg,
        mode="signin",
        forceSignOut=force_signout,
        key="hq_google_signin",
    )

    if isinstance(event, dict) and event.get("action") == "signed_in" and event.get("idToken"):
        token = str(event["idToken"])
        if token != st.session_state.get("last_checked_token"):
            st.session_state["last_checked_token"] = token
            outcome = verify_single_user_token(token)
            if outcome.authenticated and outcome.user is not None:
                st.session_state["auth_user"] = outcome.user
                st.session_state.pop("auth_denied_msg", None)
                st.rerun()
            else:
                st.session_state["auth_denied_msg"] = outcome.error or "Authentication failed."
                if outcome.denied:
                    st.session_state["force_signout"] = True
                st.rerun()

    st.stop()


def _persist_audits(
    store: HQStore,
    task: str,
    model_label: str,
    output: str,
    audits: list[dict[str, Any]],
) -> None:
    for item in audits:
        if item.get("ok"):
            store.add_audit_log(
                task=task,
                worker_model=model_label,
                output=output,
                verdict=str(item.get("verdict", "UNKNOWN")),
                score=item.get("score"),
                grade=str(item.get("grade", "—")),
                rubric=item.get("rubric") if isinstance(item.get("rubric"), dict) else None,
                notes=str(item.get("report", "")),
                attempt=int(item.get("attempt", 1)),
            )


def _finalize_assistant_turn(
    *,
    store: HQStore,
    active_session: dict[str, Any],
    outcome: ExecutionOutcome,
    user_order: str,
    worker_choice: str,
    skill_id: str,
) -> None:
    if not outcome.ok:
        st.error(outcome.error or "Worker execution failed.")
        return

    meta_parts = [f"Worker: **{outcome.model}**"]
    if outcome.trace:
        meta_parts.append(f"Tools: **{len(outcome.trace)} step(s)**")
    if outcome.jev_audits:
        last_audit = outcome.jev_audits[-1]
        verdict = last_audit.get("verdict", "UNKNOWN")
        score = last_audit.get("score")
        score_str = f" ({score:g}/10)" if isinstance(score, (int, float)) else ""
        meta_parts.append(f"Jev: **{verdict}{score_str}**")

    assistant_msg = {
        "role": "assistant",
        "content": outcome.content,
        "meta": "  ·  ".join(meta_parts),
        "reasoning": outcome.reasoning,
        "trace": outcome.trace,
        "jev_audits": outcome.jev_audits,
    }
    messages = list(active_session.get("messages") or [])
    messages.append(assistant_msg)

    title = active_session.get("title") or "Executive Session"
    if title == "New Executive Session" and user_order.strip():
        title = user_order.strip().splitlines()[0][:60]

    updated = store.save_chat_session(
        active_session["id"],
        title=title,
        worker_model=worker_choice,
        skill_id=skill_id,
        messages=messages,
        created_at=active_session.get("createdAt"),
    )
    st.session_state["active_session_id"] = updated["id"]
    _persist_audits(store, user_order, outcome.model, outcome.content, outcome.jev_audits)


def _render_message_extras(msg: dict[str, Any], *, expanded_latest: bool = False) -> None:
    if msg.get("reasoning"):
        with st.expander("Reasoning Trace", expanded=False):
            st.markdown(msg["reasoning"])

    trace = msg.get("trace") or []
    if trace:
        with st.expander(f"Agent Tool Trace ({len(trace)} step(s))", expanded=False):
            for step in trace:
                status = "OK" if step.get("ok") else "FAILED"
                st.markdown(f"**Step {step.get('step')} — `{step.get('tool')}`** ({status})")
                st.code(json.dumps(step.get("args", {}), indent=2), language="json")
                st.text(str(step.get("output", ""))[:3000])

    audits = msg.get("jev_audits") or []
    if audits:
        last = audits[-1]
        st.markdown(
            render_jev_scorecard(last, first_audit=audits[0], total_attempts=len(audits)),
            unsafe_allow_html=True,
        )
        with st.expander(f"Full Jev Audit Notes ({len(audits)} attempt(s))", expanded=expanded_latest):
            for item in audits:
                verdict = item.get("verdict", "UNKNOWN")
                score = item.get("score")
                score_txt = f" · {score:g}/10" if isinstance(score, (int, float)) else ""
                st.markdown(f"**Attempt {item.get('attempt', 1)} — {verdict}{score_txt}**")
                st.markdown(item.get("report") or "")
                if item is not audits[-1]:
                    st.divider()


def _render_executive_chat(store: HQStore, user: AuthUser, vault: dict[str, Any]) -> None:
    skills = store.list_skills()
    skill_by_id = {s["id"]: s for s in skills}
    sessions = store.list_chat_sessions()

    if not sessions:
        created = store.create_chat_session()
        sessions = [created]

    active_id = st.session_state.get("active_session_id")
    if not active_id or not any(s["id"] == active_id for s in sessions):
        active_id = sessions[0]["id"]
        st.session_state["active_session_id"] = active_id

    active_session = next(s for s in sessions if s["id"] == active_id)

    st.markdown(
        render_page_header(
            "Command Terminal",
            "Executive Chat & Router",
            "Dispatch orders to specialist models with attached SOPs, sandboxed tools, and automatic Jev grading.",
            right_meta=f"{len(sessions)} session(s)",
        ),
        unsafe_allow_html=True,
    )

    # Session Bar
    s1, s2, s3, s4 = st.columns([3.5, 1, 1, 1])
    session_ids = [s["id"] for s in sessions]
    session_titles = {
        s["id"]: f"{s.get('title', 'Session')}  ({len(s.get('messages') or [])})" for s in sessions
    }
    picked_sid = s1.selectbox(
        "Session",
        options=session_ids,
        index=session_ids.index(active_id),
        format_func=lambda sid: session_titles[sid],
        label_visibility="collapsed",
    )
    if picked_sid != active_id:
        st.session_state["active_session_id"] = picked_sid
        st.session_state.pop("pending_approval", None)
        st.rerun()

    if s2.button("New Chat", use_container_width=True):
        new_sess = store.create_chat_session()
        st.session_state["active_session_id"] = new_sess["id"]
        st.session_state.pop("pending_approval", None)
        st.rerun()

    export_md = "\n\n".join(
        f"### {m['role'].upper()}\n{m.get('content', '')}"
        for m in (active_session.get("messages") or [])
    )
    s3.download_button(
        "Export",
        data=export_md or "# Empty Session\n",
        file_name=f"hq_session_{active_session['id'][:8]}.md",
        mime="text/markdown",
        use_container_width=True,
    )

    if s4.button("Delete", use_container_width=True):
        store.delete_chat_session(active_session["id"])
        st.session_state.pop("active_session_id", None)
        st.session_state.pop("pending_approval", None)
        st.rerun()

    # Skill & Worker Selectors
    all_models = ["Auto-Route"] + get_all_models(vault)
    pre_skill_id = st.session_state.pop("jump_skill_id", active_session.get("skillId", ""))
    skill_options = [""] + [s["id"] for s in skills]
    if pre_skill_id not in skill_options:
        pre_skill_id = ""

    c1, c2 = st.columns(2)
    selected_skill_id = c1.selectbox(
        "Active Skill / SOP",
        options=skill_options,
        index=skill_options.index(pre_skill_id),
        format_func=lambda sid: "Default Executive Specialist" if not sid else skill_by_id[sid]["name"],
    )

    preferred_model = active_session.get("workerModel") or "Auto-Route"
    if selected_skill_id and skill_by_id[selected_skill_id].get("defaultModel") in all_models:
        if selected_skill_id != active_session.get("skillId"):
            preferred_model = skill_by_id[selected_skill_id]["defaultModel"]
    if preferred_model not in all_models:
        preferred_model = "Auto-Route"

    worker_choice = c2.selectbox("Worker Model", options=all_models, index=all_models.index(preferred_model))

    # Autonomous Tools & Jev Grading Controls
    with st.expander("Autonomous Tools & Jev Grading Controls", expanded=False):
        a1, a2 = st.columns(2)
        with a1:
            agent_mode = st.toggle("Enable Autonomous Tools", value=True)
            require_approval = st.checkbox(
                "Require approval before file write, code execution, or HTTP POST",
                value=True,
                disabled=not agent_mode,
            )
            max_steps = st.slider("Max tool steps per order", min_value=2, max_value=10, value=6, disabled=not agent_mode)
            selected_tools: set[str] = set()
            if agent_mode:
                tool_cols = st.columns(2)
                for idx, (tool_key, tool_label) in enumerate(ALL_TOOLS.items()):
                    if tool_cols[idx % 2].checkbox(tool_label, value=True, key=f"tool_{tool_key}"):
                        selected_tools.add(tool_key)
        with a2:
            auto_jev = st.toggle("Jev Auto-Audit (TypeSafe AI)", value=True)
            auto_revise = st.checkbox(
                "Auto-revise output if Jev returns VERDICT: FAIL",
                value=True,
                disabled=not auto_jev,
            )
            max_revisions = st.slider(
                "Max auto-revision retries",
                min_value=1,
                max_value=3,
                value=2,
                disabled=not (auto_jev and auto_revise),
            )
            jev_online = is_model_configured(f"Custom: {JEV_PROVIDER_NAME}", vault)
            if auto_jev and not jev_online:
                st.warning(f"Add your `{JEV_PROVIDER_NAME}` key in **Master Vault** to activate Jev grading.")

    # Live Telemetry Strip
    active_skill_name = skill_by_id[selected_skill_id]["name"] if selected_skill_id else "Default Specialist"
    tools_state = f"{len(selected_tools)} active" if agent_mode else "Off"
    jev_state = (
        f"Auto-Revise (max {max_revisions})" if (auto_jev and auto_revise)
        else ("Audit Only" if auto_jev else "Off")
    )
    st.markdown(
        render_telemetry_bar(
            [
                ("Worker", worker_choice),
                ("Skill", active_skill_name),
                ("Tools", tools_state),
                ("Jev Judge", jev_state),
            ]
        ),
        unsafe_allow_html=True,
    )

    base_system_prompt = (
        skill_by_id[selected_skill_id]["prompt"] if selected_skill_id else DEFAULT_SYSTEM_PROMPT
    )

    # Chat Transcript
    messages = list(active_session.get("messages") or [])
    if not messages:
        st.caption("No orders in this session yet. Type an executive directive below to begin.")

    for idx, msg in enumerate(messages):
        with st.chat_message(msg["role"]):
            if msg.get("meta"):
                st.caption(msg["meta"])
            st.markdown(msg.get("content", ""))
            if msg["role"] == "assistant":
                _render_message_extras(msg, expanded_latest=(idx == len(messages) - 1))

    # Pending Sensitive Tool Approval Gate
    pending: PendingApproval | None = st.session_state.get("pending_approval")
    if pending is not None:
        st.markdown(
            "<div class='hq-approval-box'>"
            f"<div class='hq-approval-title'>Approval Required — Step {pending.step}: {pending.tool}</div>"
            "<div class='hq-approval-sub'>Review the exact parameters below before allowing execution.</div>"
            "</div>",
            unsafe_allow_html=True,
        )
        st.code(json.dumps(pending.args, indent=2), language="json")
        b1, b2 = st.columns(2)
        if b1.button("Approve & Run Tool", type="primary", use_container_width=True):
            with st.spinner(f"Executing {pending.tool} and continuing..."):
                outcome = resume_pending_approval(
                    owner_id=user.uid,
                    pending=pending,
                    approved=True,
                    vault=vault,
                    base_system_prompt=base_system_prompt,
                    require_approval=require_approval,
                )
            if outcome.pending_approval is not None:
                st.session_state["pending_approval"] = outcome.pending_approval
            else:
                st.session_state.pop("pending_approval", None)
                _finalize_assistant_turn(
                    store=store,
                    active_session=active_session,
                    outcome=outcome,
                    user_order=pending.user_order,
                    worker_choice=worker_choice,
                    skill_id=selected_skill_id,
                )
            st.rerun()

        if b2.button("Reject Tool", use_container_width=True):
            with st.spinner("Continuing without executing tool..."):
                outcome = resume_pending_approval(
                    owner_id=user.uid,
                    pending=pending,
                    approved=False,
                    vault=vault,
                    base_system_prompt=base_system_prompt,
                    require_approval=require_approval,
                )
            if outcome.pending_approval is not None:
                st.session_state["pending_approval"] = outcome.pending_approval
            else:
                st.session_state.pop("pending_approval", None)
                _finalize_assistant_turn(
                    store=store,
                    active_session=active_session,
                    outcome=outcome,
                    user_order=pending.user_order,
                    worker_choice=worker_choice,
                    skill_id=selected_skill_id,
                )
            st.rerun()
        return

    # Order Input
    if prompt := st.chat_input("Give an executive order..."):
        messages.append({"role": "user", "content": prompt})
        active_session = store.save_chat_session(
            active_session["id"],
            title=(
                prompt.strip().splitlines()[0][:60]
                if active_session.get("title") == "New Executive Session"
                else active_session.get("title", "Executive Session")
            ),
            worker_model=worker_choice,
            skill_id=selected_skill_id,
            messages=messages,
            created_at=active_session.get("createdAt"),
        )
        with st.chat_message("user"):
            st.markdown(prompt)

        chosen_model = (
            select_auto_route_model(prompt, vault) if worker_choice == "Auto-Route" else worker_choice
        )

        with st.chat_message("assistant"):
            with st.spinner(f"Executing order with {chosen_model}..."):
                outcome = execute_order(
                    owner_id=user.uid,
                    model_label=chosen_model,
                    base_system_prompt=base_system_prompt,
                    user_order=prompt,
                    history=messages[:-1],
                    vault=vault,
                    allowed_tools=selected_tools if agent_mode else set(),
                    max_steps=max_steps,
                    require_approval=require_approval,
                    auto_jev=auto_jev,
                    auto_revise=auto_revise,
                    max_revisions=max_revisions,
                )

            if outcome.pending_approval is not None:
                st.session_state["pending_approval"] = outcome.pending_approval
                st.rerun()
            else:
                _finalize_assistant_turn(
                    store=store,
                    active_session=active_session,
                    outcome=outcome,
                    user_order=prompt,
                    worker_choice=worker_choice,
                    skill_id=selected_skill_id,
                )
                st.rerun()


def _render_jev_judge(store: HQStore, vault: dict[str, Any]) -> None:
    audits = store.list_audit_logs()
    total = len(audits)
    passes = sum(1 for a in audits if a.get("verdict") == "PASS")
    fails = sum(1 for a in audits if a.get("verdict") == "FAIL")
    scored = [float(a["score"]) for a in audits if isinstance(a.get("score"), (int, float))]
    avg_score = f"{sum(scored) / len(scored):.1f} / 10" if scored else "—"
    pass_rate = f"{round((passes / total) * 100)}%" if total else "—"
    jev_online = is_model_configured(f"Custom: {JEV_PROVIDER_NAME}", vault)

    st.markdown(
        render_page_header(
            "Quality Assurance",
            "Jev — Supreme Judge",
            f"Independent four-axis rubric evaluation strictly bound to {JEV_PROVIDER_NAME}.",
            right_meta="Endpoint Online" if jev_online else "Endpoint Offline",
        ),
        unsafe_allow_html=True,
    )

    st.markdown(
        render_kpi_strip(
            [
                ("Total Audits", str(total), "Recorded verdicts"),
                ("Pass Rate", pass_rate, f"{passes} pass · {fails} fail"),
                ("Average Score", avg_score, "Across scored runs"),
                ("Judge Engine", "TypeSafe AI", "Strict binding"),
            ]
        ),
        unsafe_allow_html=True,
    )

    if not jev_online:
        st.warning(f"Add your `{JEV_PROVIDER_NAME}` API key in **Master Vault** before running audits.")

    with st.form("jev_manual_audit"):
        task_in = st.text_input("Task / Original Order", placeholder="Describe the task or requirement being graded...")
        output_in = st.text_area("Output to Audit", height=180, placeholder="Paste the model output or deliverable for Jev to grade...")
        submitted = st.form_submit_button("Run Jev Rubric Audit", type="primary")
        if submitted:
            if not task_in.strip() or not output_in.strip():
                st.error("Both Task and Output are required.")
            else:
                with st.spinner("Jev is grading across Accuracy, Completeness, Clarity, and Safety..."):
                    result = run_jev_audit(task_in.strip(), output_in.strip(), vault)
                if not result.ok:
                    st.error(result.error)
                else:
                    saved = store.add_audit_log(
                        task=task_in.strip(),
                        worker_model="Manual Audit",
                        output=output_in.strip(),
                        verdict=result.verdict,
                        score=result.score,
                        grade=result.grade,
                        rubric=result.rubric,
                        notes=result.report,
                        attempt=1,
                    )
                    st.markdown(render_jev_scorecard(saved), unsafe_allow_html=True)
                    st.markdown(result.report)

    st.subheader("Audit Ledger")
    if not audits:
        st.caption("No audits recorded yet. Audits from Executive Chat and manual evaluations appear here.")
    for item in audits:
        score = item.get("score")
        score_str = f" · {score:g}/10" if isinstance(score, (int, float)) else ""
        grade = item.get("grade", "")
        grade_str = f"Grade {grade} · " if grade and grade != "—" else ""
        header = (
            f"{grade_str}{item.get('verdict', 'UNKNOWN')}{score_str}  —  "
            f"{item.get('task', '')[:64]}  ({item.get('createdAt', '')[:16]})"
        )
        with st.expander(header):
            st.markdown(render_jev_scorecard(item), unsafe_allow_html=True)
            st.caption(f"Worker: {item.get('workerModel', 'Manual')}  ·  Attempt {item.get('attempt', 1)}")
            st.markdown(item.get("notes", ""))
            with st.popover("Inspect Audited Output"):
                st.markdown(item.get("output", ""))
            if st.button("Delete Audit Record", key=f"del_audit_{item['id']}"):
                store.delete_audit_log(item["id"])
                st.rerun()


def _render_secret_room(store: HQStore) -> None:
    logs = store.list_secret_logs()
    st.markdown(
        render_page_header(
            "Classified Dossier",
            "Secret Room",
            "Encrypted executive records isolated from chat history and accessible only to your verified identity.",
            right_meta=f"{len(logs)} sealed record(s)",
        ),
        unsafe_allow_html=True,
    )

    with st.expander("Seal New Classified Entry", expanded=False):
        with st.form("secret_new_form", clear_on_submit=True):
            title = st.text_input("Entry Title")
            body = st.text_area("Classified Payload", height=150)
            if st.form_submit_button("Seal Entry", type="primary"):
                if not title.strip() or not body.strip():
                    st.error("Both Title and Payload are required.")
                else:
                    store.save_secret_log(title=title, body=body)
                    st.success("Entry sealed and encrypted.")
                    st.rerun()

    search = st.text_input("Filter Dossiers", placeholder="Search by title or payload...")
    filtered = logs
    if search.strip():
        q = search.strip().lower()
        filtered = [s for s in logs if q in s["title"].lower() or q in s["body"].lower()]

    if not filtered:
        st.caption("No sealed entries match your filter.")
    for entry in filtered:
        with st.expander(f"{entry['title']}  ·  {entry['updatedAt'][:16]}"):
            with st.form(f"edit_secret_{entry['id']}"):
                new_title = st.text_input("Title", value=entry["title"])
                new_body = st.text_area("Payload", value=entry["body"], height=150)
                c1, c2 = st.columns(2)
                if c1.form_submit_button("Save Changes", type="primary"):
                    if new_title.strip() and new_body.strip():
                        store.save_secret_log(
                            title=new_title,
                            body=new_body,
                            log_id=entry["id"],
                            created_at=entry["createdAt"],
                        )
                        st.success("Entry updated.")
                        st.rerun()
                if c2.form_submit_button("Delete Entry"):
                    store.delete_secret_log(entry["id"])
                    st.rerun()


def _render_library(store: HQStore, vault: dict[str, Any]) -> None:
    skills = store.list_skills()
    st.markdown(
        render_page_header(
            "Specialist Playbooks",
            "Library & Skill Room",
            "Author reusable SOPs and specialist personas, then attach them directly in Executive Chat.",
            right_meta=f"{len(skills)} skill(s)",
        ),
        unsafe_allow_html=True,
    )

    all_models = ["Auto-Route"] + get_all_models(vault)
    _, top_action = st.columns([3.5, 1.3])
    if top_action.button("Load Starter SOPs", use_container_width=True):
        added = store.seed_starter_skills()
        st.success(f"Loaded {added} starter skill(s)." if added else "Starter SOPs are already present.")
        st.rerun()

    with st.expander("Create New Skill / SOP", expanded=False):
        with st.form("skill_create_form", clear_on_submit=True):
            sname = st.text_input("Skill Name")
            sdesc = st.text_input("Short Description")
            smodel = st.selectbox("Preferred Worker Model", options=all_models)
            sprompt = st.text_area("System Prompt / SOP", height=180)
            if st.form_submit_button("Save Skill", type="primary"):
                if not sname.strip() or not sprompt.strip():
                    st.error("Skill Name and System Prompt are required.")
                else:
                    store.save_skill(
                        name=sname,
                        description=sdesc,
                        prompt=sprompt,
                        default_model=smodel,
                    )
                    st.success(f"Saved skill '{sname.strip()}'.")
                    st.rerun()

    if not skills:
        st.caption("No skills saved yet. Create one above or click Load Starter SOPs.")
    for skill in skills:
        with st.expander(f"{skill['name']}  ·  {skill.get('defaultModel', 'Auto-Route')}"):
            if skill.get("description"):
                st.caption(skill["description"])
            use_col, _ = st.columns([1.2, 3])
            if use_col.button("Activate in Chat", key=f"use_skill_{skill['id']}", type="primary"):
                st.session_state["jump_skill_id"] = skill["id"]
                st.session_state["nav_target"] = "Executive Chat & Router"
                st.rerun()

            with st.form(f"edit_skill_{skill['id']}"):
                e_name = st.text_input("Name", value=skill["name"])
                e_desc = st.text_input("Description", value=skill.get("description", ""))
                cur_mod = skill.get("defaultModel", "Auto-Route")
                if cur_mod not in all_models:
                    cur_mod = "Auto-Route"
                e_mod = st.selectbox("Preferred Model", options=all_models, index=all_models.index(cur_mod))
                e_prompt = st.text_area("Prompt / SOP", value=skill["prompt"], height=180)
                b1, b2 = st.columns(2)
                if b1.form_submit_button("Save Changes", type="primary"):
                    if e_name.strip() and e_prompt.strip():
                        store.save_skill(
                            name=e_name,
                            description=e_desc,
                            prompt=e_prompt,
                            default_model=e_mod,
                            skill_id=skill["id"],
                            created_at=skill.get("createdAt"),
                        )
                        st.success("Skill updated.")
                        st.rerun()
                if b2.form_submit_button("Delete Skill"):
                    store.delete_skill(skill["id"])
                    st.rerun()


def _render_master_vault(store: HQStore, vault: dict[str, Any]) -> None:
    online_std = sum(1 for env_k in STANDARD_KEY_MAP.values() if vault.get(env_k, "").strip())
    online_custom = sum(1 for c in vault.get("CUSTOM_APIS", {}).values() if c.get("api_key", "").strip())

    st.markdown(
        render_page_header(
            "Credential Security",
            "Master Vault",
            "Encrypted API credentials and custom endpoints. Saved keys are masked and never echoed in plaintext.",
            right_meta=f"{online_std + online_custom} provider(s) online",
        ),
        unsafe_allow_html=True,
    )

    st.markdown(render_provider_table(vault), unsafe_allow_html=True)

    tab_custom, tab_standard = st.tabs(
        ["Custom & Independent APIs (Jev / TypeSafe)", "Standard LLM Keys"]
    )

    with tab_custom:
        customs = vault.get("CUSTOM_APIS", {})
        choices = list(customs.keys()) + ["+ Add New Custom API"]
        selected = st.selectbox("Select Endpoint", options=choices)
        is_new = selected == "+ Add New Custom API"
        existing = {} if is_new else customs.get(selected, {})

        if not is_new:
            st.caption(f"Stored credential: `{mask_secret(existing.get('api_key', ''))}`")

        with st.form("custom_api_form"):
            name_in = st.text_input(
                "Provider / Agent Name",
                value="" if is_new else selected,
                disabled=(selected == JEV_PROVIDER_NAME),
                help="Jev (TypeSafe AI) is reserved for the Supreme Judge endpoint.",
            )
            url_in = st.text_input(
                "Base URL",
                value=JEV_DEFAULT_CONFIG["base_url"] if is_new else existing.get("base_url", ""),
            )
            model_in = st.text_input(
                "Model / Agent ID",
                value="" if is_new else existing.get("model", ""),
            )
            key_in = st.text_input(
                "API Key (leave blank to retain current key)" if not is_new else "API Key",
                value="",
                type="password",
            )
            c1, c2 = st.columns(2)
            save_clicked = c1.form_submit_button("Save Endpoint", type="primary")
            delete_clicked = c2.form_submit_button(
                "Delete Endpoint",
                disabled=(is_new or selected == JEV_PROVIDER_NAME),
            )

            if save_clicked:
                final_name = JEV_PROVIDER_NAME if selected == JEV_PROVIDER_NAME else name_in.strip()
                final_key = key_in.strip() or existing.get("api_key", "")
                ok_url, url_msg = validate_http_url(url_in)
                if not final_name:
                    st.error("Provider name is required.")
                elif not ok_url:
                    st.error(url_msg)
                elif not model_in.strip():
                    st.error("Model / Agent ID is required.")
                elif not final_key:
                    st.error("API Key is required.")
                else:
                    if not is_new and final_name != selected and selected != JEV_PROVIDER_NAME:
                        customs.pop(selected, None)
                    customs[final_name] = {
                        "base_url": url_msg,
                        "model": model_in.strip(),
                        "api_key": final_key,
                    }
                    vault["CUSTOM_APIS"] = customs
                    store.save_vault(vault)
                    st.success(f"Saved '{final_name}'.")
                    st.rerun()

            if delete_clicked and not is_new and selected != JEV_PROVIDER_NAME:
                customs.pop(selected, None)
                vault["CUSTOM_APIS"] = customs
                store.save_vault(vault)
                st.success(f"Deleted '{selected}'.")
                st.rerun()

        if not is_new and st.button(f"Test Connection: {selected}"):
            with st.spinner(f"Pinging {selected}..."):
                ok, detail = test_provider_connection(selected, vault, is_custom=True)
            if ok:
                st.success(detail)
            else:
                st.error(detail)

    with tab_standard:
        provider = st.selectbox("Provider", options=list(STANDARD_KEY_MAP.keys()))
        env_key = STANDARD_KEY_MAP[provider]
        current_key = vault.get(env_key, "")
        st.caption(f"Stored credential: `{mask_secret(current_key)}`")

        with st.form("standard_key_form", clear_on_submit=True):
            new_val = st.text_input(f"New {provider} API Key", value="", type="password")
            b1, b2 = st.columns(2)
            if b1.form_submit_button("Save Key", type="primary"):
                if not new_val.strip():
                    st.error("Enter a non-empty API key, or click Clear Key.")
                else:
                    vault[env_key] = new_val.strip()
                    store.save_vault(vault)
                    st.success(f"Saved {provider} API key.")
                    st.rerun()
            if b2.form_submit_button("Clear Key"):
                vault[env_key] = ""
                store.save_vault(vault)
                st.info(f"Cleared {provider} API key.")
                st.rerun()

        if st.button(f"Test Connection: {provider}"):
            with st.spinner(f"Pinging {provider}..."):
                ok, detail = test_provider_connection(provider, vault, is_custom=False)
            if ok:
                st.success(detail)
            else:
                st.error(detail)


def main() -> None:
    user = _render_auth_gate()

    try:
        store = HQStore(user.uid)
        vault = store.load_vault()
    except VaultCryptoError as exc:
        st.error(f"Vault encryption error: {exc}")
        st.stop()
    except Exception as exc:
        st.error(f"Unable to initialize HQ storage: {exc}")
        st.stop()

    nav_options = [
        "Executive Chat & Router",
        "Jev (Judge)",
        "Secret Room",
        "Library",
        "Master Vault",
    ]
    if "nav_target" in st.session_state:
        st.session_state["nav_radio"] = st.session_state.pop("nav_target")

    with st.sidebar:
        st.markdown(render_sidebar_brand(user.email), unsafe_allow_html=True)

        nav = st.radio("Navigation", options=nav_options, key="nav_radio")
        st.divider()
        st.markdown("<div class='hq-section-label'>Providers</div>", unsafe_allow_html=True)
        for label, env_k in STANDARD_KEY_MAP.items():
            online = bool(vault.get(env_k, "").strip())
            dot = "<span class='hq-dot hq-dot-on'>Online</span>" if online else "<span class='hq-dot hq-dot-off'>Offline</span>"
            st.markdown(f"<div class='hq-status-row'><span>{label}</span>{dot}</div>", unsafe_allow_html=True)

        for cname, ccfg in vault.get("CUSTOM_APIS", {}).items():
            online = bool(ccfg.get("api_key", "").strip())
            dot = "<span class='hq-dot hq-dot-on'>Online</span>" if online else "<span class='hq-dot hq-dot-off'>Offline</span>"
            st.markdown(f"<div class='hq-status-row'><span>{cname}</span>{dot}</div>", unsafe_allow_html=True)

        st.divider()
        fb_cfg = load_firebase_config()
        if fb_cfg:
            auth_comp = get_auth_component()
            signout_evt = auth_comp(firebaseConfig=fb_cfg, mode="signout_button", key="hq_signout_btn")
            if isinstance(signout_evt, dict) and signout_evt.get("action") == "signed_out":
                st.session_state.pop("auth_user", None)
                st.session_state.pop("last_checked_token", None)
                st.session_state.pop("pending_approval", None)
                st.rerun()

    if nav == "Executive Chat & Router":
        _render_executive_chat(store, user, vault)
    elif nav == "Jev (Judge)":
        _render_jev_judge(store, vault)
    elif nav == "Secret Room":
        _render_secret_room(store)
    elif nav == "Library":
        _render_library(store, vault)
    elif nav == "Master Vault":
        _render_master_vault(store, vault)


if __name__ == "__main__":
    main()
