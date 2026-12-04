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

DEFAULT_VAULT = {
    "DEEPSEEK_API_KEY": "",
    "GEMINI_API_KEY": "",
    "OPENAI_API_KEY": "",
    "CLAUDE_API_KEY": "",
    "CUSTOM_APIS": {
        "Jev (TypeSafe AI)": {
            "base_url": "https://api.typesafe.ai/v1",
            "model": "botfather-jev",
            "api_key": "",
            "role": "Judge"
        }
    }
}

def load_json(path, default):
    if os.path.exists(path):
        try:
            with open(path) as f:
                data = json.load(f)
                if isinstance(default, dict) and isinstance(data, dict):
                    merged = {**default, **data}
                    if "CUSTOM_APIS" not in merged or not isinstance(merged["CUSTOM_APIS"], dict):
                        merged["CUSTOM_APIS"] = default["CUSTOM_APIS"]
                    return merged
                return data
        except Exception:
            pass
    return default

def save_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=2)
    os.chmod(path, 0o600)

vault = load_json(VAULT_PATH, DEFAULT_VAULT)
custom_apis = vault.get("CUSTOM_APIS", {})

WORKER_MODELS = [
    "DeepSeek-Chat (V3)",
    "DeepSeek-Reasoner (R1)",
    "Gemini 2.5 Flash",
    "Gemini 2.5 Pro",
    "OpenAI GPT-4o",
    "Claude 3.7 Sonnet"
] + [f"Custom: {name}" for name in custom_apis.keys()]

def call_openai_compatible(base_url: str, api_key: str, model: str, sys_p: str, usr_p: str) -> str:
    client = OpenAI(api_key=api_key, base_url=base_url)
    res = client.chat.completions.create(
        model=model,
        messages=[{"role": "system", "content": sys_p}, {"role": "user", "content": usr_p}]
    )
    return res.choices[0].message.content

def call_worker(model_choice: str, system_prompt: str, user_prompt: str) -> str:
    if model_choice.startswith("Custom: "):
        cname = model_choice.replace("Custom: ", "", 1)
        cfg = custom_apis.get(cname, {})
        k = cfg.get("api_key", "").strip()
        if not k:
            return f"Missing API Key for {cname} in Master Vault."
        try:
            return call_openai_compatible(cfg["base_url"], k, cfg["model"], system_prompt, user_prompt)
        except Exception as e:
            return f"{cname} Error: {e}"

    if "DeepSeek" in model_choice:
        k = vault.get("DEEPSEEK_API_KEY", "").strip()
        if not k:
            return "Missing DeepSeek API Key in Master Vault."
        m_id = "deepseek-reasoner" if "R1" in model_choice else "deepseek-chat"
        return call_openai_compatible("https://api.deepseek.com", k, m_id, system_prompt, user_prompt)

    elif "Gemini" in model_choice:
        k = vault.get("GEMINI_API_KEY", "").strip()
        if not k:
            return "Missing Gemini API Key in Master Vault."
        client = genai.Client(api_key=k)
        m_id = "gemini-2.5-pro" if "Pro" in model_choice else "gemini-2.5-flash"
        res = client.models.generate_content(model=m_id, contents=f"{system_prompt}\n\n{user_prompt}")
        return res.text

    elif "OpenAI" in model_choice:
        k = vault.get("OPENAI_API_KEY", "").strip()
        if not k:
            return "Missing OpenAI API Key in Master Vault."
        return call_openai_compatible("https://api.openai.com/v1", k, "gpt-4o", system_prompt, user_prompt)

    elif "Claude" in model_choice:
        k = vault.get("CLAUDE_API_KEY", "").strip()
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
            headers={"x-api-key": k, "anthropic-version": "2023-06-01", "content-type": "application/json"}
        )
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read().decode())["content"][0]["text"]

def run_jev_judge(task: str, output: str) -> str:
    jev_cfg = custom_apis.get("Jev (TypeSafe AI)", {})
    k = jev_cfg.get("api_key", "").strip()
    if not k:
        return "Missing Jev (TypeSafe AI) API Key in Master Vault."
    sys_p = (
        "You are JEV, the independent Supreme Judge of Botfather Mafia Ltd. "
        "Audit the worker output against the task. Start with VERDICT: PASS or VERDICT: FAIL, "
        "give a score out of 10, and list exact flaws or approval notes concisely."
    )
    try:
        return call_openai_compatible(jev_cfg["base_url"], k, jev_cfg["model"], sys_p, f"TASK:\n{task}\n\nWORKER OUTPUT:\n{output}")
    except Exception as e:
        return f"Jev Error: {e}"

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
        online = "Online" if vault.get(f"{eng}_API_KEY", "").strip() else "Offline"
        st.write(f"**{eng}**: {online}")
    for cname, cfg in custom_apis.items():
        online = "Online" if cfg.get("api_key", "").strip() else "Offline"
        st.write(f"**{cname}**: {online}")

if nav == "Executive Chat & Router":
    st.header("Executive Command & Model Router")
    c1, c2 = st.columns([3, 1])
    with c1:
        worker_model = st.selectbox("Worker Model", ["Auto-Route (Smart)"] + WORKER_MODELS)
    with c2:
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
                reply = call_worker(chosen, "You are an elite specialist at Botfather Mafia Ltd. Deliver crisp, actionable output.", prompt)
            jev_note = ""
            if auto_jev and not reply.startswith("Missing"):
                with st.spinner("Jev auditing output..."):
                    jev_note = run_jev_judge(prompt, reply)
            meta = f"Worker: **{chosen}**" + (" | Audited by **Jev**" if jev_note else "")
            st.caption(meta)
            st.markdown(reply)
            if jev_note:
                with st.expander("Jev's Verdict", expanded=True):
                    st.markdown(jev_note)
            st.session_state.messages.append({"role": "assistant", "content": reply, "meta": meta, "jev": jev_note})

elif nav == "Jev (Independent Judge)":
    st.header("Jev — Independent Quality & Compliance Judge")
    jev_cfg = custom_apis.get("Jev (TypeSafe AI)", {})
    st.caption(f"Endpoint: `{jev_cfg.get('base_url', '')}` | Agent/Model: `{jev_cfg.get('model', '')}`")
    t_in = st.text_input("Task / Requirement Specification")
    o_in = st.text_area("Output to Audit", height=180)
    if st.button("Submit to Jev for Verdict"):
        if t_in.strip() and o_in.strip():
            with st.spinner("Jev is reviewing..."):
                verdict = run_jev_judge(t_in, o_in)
            st.markdown(verdict)
        else:
            st.warning("Provide both the task and the output for Jev to judge.")

elif nav == "Secret Room (Classified Ops)":
    st.header("Secret Room — Isolated Executive Vault & Logs")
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
    os.makedirs(SKILLS_DIR, exist_ok=True)
    with st.expander("Add / Update Skill or SOP in Library"):
        s_name = st.text_input("Skill / Department Folder Name")
        s_code = st.text_area("Prompt / SOP Markdown
