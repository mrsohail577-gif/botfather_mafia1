import streamlit as st
import json, os, urllib.request
from datetime import datetime
from openai import OpenAI
from google import genai

BASE = os.path.expanduser("~/botfather-mafia")
VAULT = os.path.join(BASE, "vault/keys.json")
SKILLS = os.path.join(BASE, "agents")
SECRET = os.path.join(BASE, "vault/secret_room.json")
st.set_page_config(page_title="Botfather Mafia HQ", layout="wide")

DEF_VAULT = {
    "DEEPSEEK_API_KEY": "", "GEMINI_API_KEY": "", "OPENAI_API_KEY": "", "CLAUDE_API_KEY": "",
    "CUSTOM_APIS": {"Jev (TypeSafe AI)": {"base_url": "https://api.typesafe.ai/v1", "model": "botfather-jev", "api_key": ""}}
}

def load_j(p, d):
    if os.path.exists(p):
        try:
            v = json.load(open(p))
            if isinstance(d, dict) and isinstance(v, dict):
                m = {**d, **v}
                if not isinstance(m.get("CUSTOM_APIS"), dict): m["CUSTOM_APIS"] = d["CUSTOM_APIS"]
                return m
            return v
        except Exception: pass
    return d

def save_j(p, d):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(d, open(p, "w"), indent=2)
    os.chmod(p, 0o600)

vault = load_j(VAULT, DEF_VAULT)
customs = vault["CUSTOM_APIS"]
MODELS = ["DeepSeek-Chat (V3)", "DeepSeek-Reasoner (R1)", "Gemini 2.5 Flash", "Gemini 2.5 Pro", "OpenAI GPT-4o", "Claude 3.7 Sonnet"] + [f"Custom: {k}" for k in customs]

def call_oai(url, key, mod, sys_p, usr_p):
    c = OpenAI(api_key=key, base_url=url)
    return c.chat.completions.create(model=mod, messages=[{"role": "system", "content": sys_p}, {"role": "user", "content": usr_p}]).choices[0].message.content

def call_worker(m, sys_p, usr_p):
    if m.startswith("Custom: "):
        cfg = customs.get(m[8:], {})
        if not cfg.get("api_key", "").strip(): return f"Missing API key for {m[8:]}"
        try: return call_oai(cfg["base_url"], cfg["api_key"].strip(), cfg["model"], sys_p, usr_p)
        except Exception as e: return f"{m[8:]} Error: {e}"
    if "DeepSeek" in m:
        k = vault.get("DEEPSEEK_API_KEY", "").strip()
        return call_oai("https://api.deepseek.com", k, "deepseek-reasoner" if "R1" in m else "deepseek-chat", sys_p, usr_p) if k else "Missing DeepSeek Key"
    if "Gemini" in m:
        k = vault.get("GEMINI_API_KEY", "").strip()
        if not k: return "Missing Gemini Key"
        return genai.Client(api_key=k).models.generate_content(model="gemini-2.5-pro" if "Pro" in m else "gemini-2.5-flash", contents=f"{sys_p}\n\n{usr_p}").text
    if "OpenAI" in m:
        k = vault.get("OPENAI_API_KEY", "").strip()
        return call_oai("https://api.openai.com/v1", k, "gpt-4o", sys_p, usr_p) if k else "Missing OpenAI Key"
    k = vault.get("CLAUDE_API_KEY", "").strip()
    if not k: return "Missing Claude Key"
    req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=json.dumps({"model": "claude-3-7-sonnet-latest", "max_tokens": 2048, "system": sys_p, "messages": [{"role": "user", "content": usr_p}]}).encode(), headers={"x-api-key": k, "anthropic-version": "2023-06-01", "content-type": "application/json"})
    return json.loads(urllib.request.urlopen(req).read().decode())["content"][0]["text"]

def run_jev(task, out):
    cfg = customs.get("Jev (TypeSafe AI)", {})
    k = cfg.get("api_key", "").strip()
    if not k: return "Missing Jev (TypeSafe AI) API key in Master Vault."
    try: return call_oai(cfg["base_url"], k, cfg["model"], "You are JEV, Supreme Judge of Botfather Mafia Ltd. Start with VERDICT: PASS or VERDICT: FAIL, score /10, and concise audit notes.", f"TASK:\n{task}\n\nOUTPUT:\n{out}")
    except Exception as e: return f"Jev Error: {e}"

with st.sidebar:
    st.title("Botfather Mafia HQ")
    nav = st.radio("Console", ["Executive Chat & Router", "Jev (Judge)", "Secret Room", "Library", "Master Vault"])
    st.divider()
    for e in ["DEEPSEEK", "GEMINI", "OPENAI", "CLAUDE"]:
        st.write(f"**{e}**: {'Online' if vault.get(f'{e}_API_KEY','').strip() else 'Offline'}")
    for n, c in customs.items():
        st.write(f"**{n}**: {'Online' if c.get('api_key','').strip() else 'Offline'}")

if nav == "Executive Chat & Router":
    st.header("Executive Command & Router")
    c1, c2 = st.columns([3, 1])
    wm = c1.selectbox("Worker", ["Auto-Route"] + MODELS)
    auto_j = c2.checkbox("Jev Auto-Audit", value=True)
    st.session_state.setdefault("msgs", [])
    for m in st.session_state.msgs:
        with st.chat_message(m["role"]):
            if m.get("meta"): st.caption(m["meta"])
            st.markdown(m["content"])
            if m.get("jev"):
                with st.expander("Jev Verdict"): st.markdown(m["jev"])
    if prompt := st.chat_input("Order..."):
        st.session_state.msgs.append({"role": "user", "content": prompt})
        with st.chat_message("user"): st.markdown(prompt)
        ch = ("DeepSeek-Chat (V3)" if any(w in prompt.lower() for w in ["code", "script", "python", "json", "api", "fix"]) else "Gemini 2.5 Flash") if wm == "Auto-Route" else wm
        with st.chat_message("assistant"):
            rep = call_worker(ch, "You are an elite Botfather Mafia specialist.", prompt)
            jn = run_jev(prompt, rep) if auto_j and not rep.startswith("Missing") else ""
            meta = f"Worker: **{ch}**" + (" | Audited by **Jev**" if jn else "")
            st.caption(meta); st.markdown(rep)
            if jn:
                with st.expander("Jev Verdict", expanded=True): st.markdown(jn)
            st.session_state.msgs.append({"role": "assistant", "content": rep, "meta": meta, "jev": jn})

elif nav == "Jev (Judge)":
    st.header("Jev — Independent TypeSafe AI Judge")
    ti, oi = st.text_input("Task"), st.text_area("Output to Audit", height=160)
    if st.button("Audit") and ti and oi: st.markdown(run_jev(ti, oi))

elif nav == "Secret Room":
    st.header("Secret Room — Isolated Executive Logs")
    secs = load_j(SECRET, [])
    with st.form("sf"):
        t, b = st.text_input("Title"), st.text_area("Classified Payload")
        if st.form_submit_button("Seal") and t and b:
            secs.insert(0, {"time": datetime.utcnow().isoformat() + "Z", "title": t, "body": b})
            save_j(SECRET, secs); st.rerun()
    for s in secs:
        with st.expander(f"{s['title']} ({s['time']})"): st.markdown(s["body"])

elif nav == "Library":
    st.header("Library & Skill Room")
    os.makedirs(SKILLS, exist_ok=True)
    with st.expander("Add / Update Skill"):
        sn, sc = st.text_input("Skill Name"), st.text_area("Prompt / SOP")
        if st.button("Save Skill") and sn and sc:
            d = os.path.join(SKILLS, sn.strip().lower().replace(" ", "_"))
            os.makedirs(d, exist_ok=True); open(os.path.join(d, "prompt.md"), "w").write(sc); st.rerun()
    for r in sorted(os.listdir(SKILLS)):
        p = os.path.join(SKILLS, r, "prompt.md")
        if os.path.exists(p):
            with st.expander(r.upper()): st.code(open(p).read(), language="markdown")

elif nav == "Master Vault":
    st.header("Master Vault — Custom & Standard APIs")
    t1, t2 = st.tabs(["Custom / Independent APIs (Jev, TypeSafe, etc.)", "Standard LLM Keys"])
    with t1:
        sel = st.selectbox("Endpoint", ["+ Add New Custom API"] + list(customs.keys()))
        pre = customs.get(sel, {"base_url": "https://api.typesafe.ai/v1", "model": "", "api_key": ""})
        with st.form("cf"):
            cn = st.text_input("Provider / Agent Name", value="" if sel == "+ Add New Custom API" else sel)
            cu = st.text_input("Base URL", value=pre.get("base_url", ""))
            cm = st.text_input("Model / Agent ID", value=pre.get("model", ""))
            ck = st.text_input("API Key", value=pre.get("api_key", ""), type="password")
            if st.form_submit_button("Save Custom API") and cn and cu and ck:
                customs[cn.strip()] = {"base_url": cu.strip(), "model": cm.strip(), "api_key": ck.strip()}
                vault["CUSTOM_APIS"] = customs; save_j(VAULT, vault); st.rerun()
    with t2:
        km = {"DeepSeek": "DEEPSEEK_API_KEY", "Gemini": "GEMINI_API_KEY", "OpenAI": "OPENAI_API_KEY", "Claude": "CLAUDE_API_KEY"}
        env = km[st.selectbox("Provider", list(km.keys()))]
        with st.form("vf"):
            val = st.text_input(f"Paste {env}", value=vault.get(env, ""), type="password")
            if st.form_submit_button("Save Key"):
                vault[env] = val.strip(); save_j(VAULT, vault); st.rerun()
