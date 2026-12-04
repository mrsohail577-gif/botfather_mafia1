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
            "api_key": ""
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
                    if not isinstance(merged.get("CUSTOM_APIS"), dict):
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
        st
