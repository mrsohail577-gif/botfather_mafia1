import streamlit as st
import json, os, urllib.request
from datetime import datetime
from openai import OpenAI
from google import genai

BASE_DIR = os.path.expanduser("~/botfather-mafia")
VAULT_PATH = os.path.join(BASE_DIR, "vault/keys.json")
SKILLS_DIR = os.path.join(BASE_DIR, "agents")
SECRET_LOG = os.path.join(BASE_DIR, "vault/secret_room.json")

st.set_page_config(page_title="Botfather Mafia HQ", layout="wide")

MODELS = [
    "DeepSeek-Chat (V3)",
    "DeepSeek-Reasoner (R1)",
    "Gemini 2.5 Flash",
    "Gemini 2.5 Pro",
    "OpenAI GPT-4o",
    "Claude 3.7 Sonnet"
]

def load_json(path, default):
    if os.path.exists(path):
        try:
            with open(path) as f:
                return json.load(f)
        except Exception:
            pass
    return default

def save_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=2)
    os.chmod(path, 0o600)

keys = load_json(VAULT_PATH, {
    "DEEPSEEK_API_KEY": "",
    "GEMINI_API_KEY": "",
    "OPENAI_API_KEY": "",
    "CLAUDE_API_KEY": ""
})

def call_engine(model_choice: str, system_prompt: str, user_prompt: str) -> str:
    if "DeepSeek" in model_choice:
        k = keys.get("DEEPSEEK_API_KEY", "").strip()
        if not k:
            return "Missing DeepSeek API Key in Master Vault."
        client = OpenAI(api_key=k, base_url="https://api.deepseek.com")
        m_id = "deepseek-reasoner" if "R1" in model_choice else "deepseek-chat"
        res = client.chat.completions.create(
            model=m_id,
            messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}]
        )
        return res.choices[0].message.content

    elif "Gemini" in model_choice:
        k = keys.get("GEMINI_API_KEY", "").strip()
        if not k:
            return "Missing Gemini API Key in Master Vault."
        client = genai.Client(api_key=k)
        m_id = "gemini-2.5-pro" if "Pro" in model_choice else "gemini-2.5-flash"
        res = client.models.generate_content(model=m_id, contents=f"{system_prompt}\n\n{user_prompt}")
        return res.text

    elif "OpenAI" in model_choice:
        k = keys.get("OPENAI_API_KEY", "").strip()
        if not k:
            return "Missing OpenAI API Key in Master Vault."
        client = OpenAI(api_key=k)
        res = client.chat.completions.create(
            model="gpt-4o",
            messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}]
        )
        return res.choices[0].message.content

    elif "Claude" in model_choice:
        k = keys.get("CLAUDE_API_KEY", "").strip()
        if not k:
            return "Missing Claude API Key in Master Vault."
        req = urllib.request.Request(
            "https://api.anthropic.com/v1/messages",
            data=json.dumps({
                "model": "claude-3-7-sonnet-latest",
                "max_tokens": 2048,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}]
            }).encode(),
            headers={
                "x-api-key": k,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json"
            }
        )
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read().decode())["content"][0]["text"]

def run_jev_judge(task: str, output: str, judge_model: str) -> str:
    sys_p = (
        "You are JEV, the independent, strict Supreme Judge of Botfather Mafia Ltd. "
        "Grade the worker output against the user's task. Start with VERDICT: PASS or VERDICT: FAIL, "
        "give a score out of 10, and list exact flaws or approval notes concisely."
    )
    return call_engine(judge_model, sys_p, f"TASK:\n{task}\n\nWORKER OUTPUT:\n{output}")

with st.sidebar:
    st.title("Botfather Mafia HQ")
    st.caption("Omnigent | ARQ | Jev | Secret Room | Library")
    nav = st.radio("Command Console", [
        "Executive Chat & Router",
        "Jev (Independent Judge)",
        "Secret Room (Classified Ops)",
        "Library & Skill Room",
        "Master Vault"
    ])
    st.divider()
    st.subheader("Active Engines")
    for eng in ["DEEPSEEK", "GEMINI", "OPENAI", "CLAUDE"]:
        online = "Online" if keys.get(f"{eng}_API_KEY", "").strip() else "Offline"
        st.write(f"**{eng}**: {online}")

if nav == "Executive Chat & Router":
    st.header("Executive Command & Model Router")
    c1, c2, c3 = st.columns([2, 2, 1])
    with c1:
        worker_model = st.selectbox("Worker Model", ["Auto-Route (Smart)"] + MODELS)
    with c2:
        judge_model = st.selectbox("Jev Judge Engine", MODELS, index=2)
    with c3:
        auto_jev = st.checkbox("Auto-Audit by Jev", value=True)

    if "messages" not in st.session_state:
        st.session_state.messages = []

    for m in st.session_state.messages:
        with st.chat_message(m["role"]):
            if m.get("meta"):
                st.caption(m["meta"])
            st.markdown(m["content"])
            if m.get("jev"):
                with st.expander("Jev's Verdict"):
                    st.markdown(m["jev"])

    if prompt := st.chat_input("Issue an order to Botfather Mafia..."):
        st.session_state.messages.append({"role": "user", "content": prompt})
        with st.chat_message("user"):
            st.markdown(prompt)

        chosen = worker_model
        if worker_model == "Auto-Route (Smart)":
            p = prompt.lower()
            if any(w in p for w in ["code", "script", "python", "json", "fix", "build", "api"]):
                chosen = "DeepSeek-Chat (V3)"
            elif any(w in p for w in ["strategy", "research", "plan", "architecture", "analyze"]):
                chosen = "Gemini 2.5 Pro"
            else:
                chosen = "Gemini 2.5 Flash"

        with st.chat_message("assistant"):
            with st.spinner(f"Executing on {chosen}..."):
                reply = call_engine(chosen, "You are an elite specialist at Botfather Mafia Ltd. Deliver crisp, actionable output.", prompt)
            jev_note = ""
            if auto_jev and not reply.startswith("Missing"):
                with st.spinner(f"Jev auditing via {judge_model}..."):
                    jev_note = run_jev_judge(prompt, reply, judge_model)
            meta = f"Worker: **{chosen}**" + (f" | Audited by **Jev** ({judge_model})" if jev_note else "")
            st.caption(meta)
            st.markdown(reply)
            if jev_note:
                with st.expander("Jev's Verdict", expanded=True):
                    st.markdown(jev_note)
            st.session_state.messages.append({"role": "assistant", "content": reply, "meta": meta, "jev": jev_note})

elif nav == "Jev (Independent Judge)":
    st.header("Jev — Independent Quality & Compliance Judge")
    st.caption("Frozen independent evaluation gate. Audits outputs before anything enters the permanent Library.")
    j_model = st.selectbox("Select Jev's Backing Model", MODELS, index=2)
    t_in = st.text_input("Task / Requirement Specification")
    o_in = st.text_area("Output to Audit", height=180)
    if st.button("Submit to Jev for Verdict"):
        if t_in.strip() and o_in.strip():
            with st.spinner("Jev is reviewing..."):
                verdict = run_jev_judge(t_in, o_in, j_model)
            st.markdown(verdict)
        else:
            st.warning("Provide both the task and the output for Jev to judge.")

elif nav == "Secret Room (Classified Ops)":
    st.header("Secret Room — Isolated Executive Vault & Logs")
    st.caption("Private strategy sandbox and isolated logs separate from standard agent memory.")
    secrets = load_json(SECRET_LOG, [])
    with st.form("secret_entry"):
        title = st.text_input("Classified Directive / Note Title")
        body = st.text_area("Encrypted Payload / Strategy", height=120)
        if st.form_submit_button("Seal in Secret Room"):
            if title.strip() and body.strip():
                secrets.insert(0, {"time": datetime.utcnow().isoformat() + "Z", "title": title, "body": body})
                save_json(SECRET_LOG, secrets)
                st.success("Sealed inside Secret Room (chmod 600).")
                st.rerun()
    for item in secrets:
        with st.expander(f"{item['title']}  ({item['time']})"):
            st.markdown(item["body"])

elif nav == "Library & Skill Room":
    st.header("Library & Self-Improving Skill Room")
    st.caption("Central knowledge base, SOPs, and versioned agent prompts approved by Jev.")
    os.makedirs(SKILLS_DIR, exist_ok=True)
    with st.expander("Add / Update Skill or SOP in Library"):
        s_name = st.text_input("Skill / Department Folder Name (e.g., director, researcher, jev_rubric)")
        s_code = st.text_area("Prompt / SOP Markdown", height=150)
        if st.button("Commit to Library"):
            if s_name.strip() and s_code.strip():
                target_dir = os.path.join(SKILLS_DIR, s_name.strip().lower().replace(" ", "_"))
                os.makedirs(target_dir, exist_ok=True)
                with open(os.path.join(target_dir, "prompt.md"), "w") as f:
                    f.write(s_code)
                st.success(f"Committed '{s_name}' to Library!")
                st.rerun()
    roles = sorted(os.listdir(SKILLS_DIR))
    if not roles:
        st.info("Library is empty. Add your first SOP or agent prompt above.")
    for r in roles:
        p = os.path.join(SKILLS_DIR, r, "prompt.md")
        if os.path.exists(p):
            with st.expander(f"{r.upper()} — prompt.md"):
                st.code(open(p).read(), language="markdown")

elif nav == "Master Vault":
    st.header("Master Vault — Multi-Model API Key Manager")
    st.caption("Select any provider, paste its API key, and lock it into vault/keys.json (600 permissions).")
    provider = st.selectbox("Select Model Provider to Configure", [
        "DeepSeek (DEEPSEEK_API_KEY)",
        "Gemini (GEMINI_API_KEY)",
        "OpenAI (OPENAI_API_KEY)",
        "Claude / Anthropic (CLAUDE_API_KEY)"
    ])
    key_map = {
        "DeepSeek (DEEPSEEK_API_KEY)": "DEEPSEEK_API_KEY",
        "Gemini (GEMINI_API_KEY)": "GEMINI_API_KEY",
        "OpenAI (OPENAI_API_KEY)": "OPENAI_API_KEY",
        "Claude / Anthropic (CLAUDE_API_KEY)": "CLAUDE_API_KEY"
    }
    selected_env = key_map[provider]
    with st.form("single_provider_vault"):
        new_val = st.text_input(f"Paste {selected_env}", value=keys.get(selected_env, ""), type="password")
        if st.form_submit_button(f"Save {selected_env} to Vault"):
            keys[selected_env] = new_val.strip()
            save_json(VAULT_PATH, keys)
            st.success(f"Locked {selected_env} into Master Vault!")
            st.rerun()
