# Botfather Mafia HQ

Private, single-user AI command center built with Streamlit—featuring multi-provider routing, a wired Skill/SOP Library, persistent multi-turn chat sessions, sandboxed autonomous tools with an approval gate, an encrypted Secret Room & Master Vault, and independent quality control via **Jev (`TypeSafe AI`)** with automatic revision loops.

## Features

- **Strict Single-User Access:** Google Sign-In verified server-side via Firebase Admin SDK, restricted strictly to the authorized owner email (`HQ_OWNER_EMAIL`).
- **Executive Chat & Smart Router:** Persistent multi-turn chat sessions (create, switch, export Markdown, delete), selectable Library Skills/SOPs, and key-aware Auto-Routing across DeepSeek (Flash V4.1 / V4 Pro), Gemini (3.5 Flash-Lite / 3.8 Flash / 4 Neon / 4 Carbon), OpenAI (GPT-6 Luna / 6.2 Sol / 6.3 Astra), Claude (Haiku 5.5 / Sonnet 5.6 / Opus 5.6), and custom OpenAI-compatible endpoints.
- **Jev — Independent Supreme Judge:** Strictly bound to `Jev (TypeSafe AI)` (`https://api.typesafe.ai/v1` / `botfather-jev`) with structured `VERDICT: PASS/FAIL` + `/10` parsing, persistent Audit History, and an automatic `FAIL -> revise -> re-audit` loop (1–3 retries).
- **Autonomous Agent Tools (Sandboxed):**
  - Jailed workspace file operations (`workspace_list`, `workspace_read`, `workspace_write`) with strict path-traversal prevention.
  - Live `web_search` and SSRF-protected `http_fetch` (blocks private/loopback/cloud metadata IPs).
  - Isolated `python_exec` subprocess (10s timeout, stripped environment with zero vault keys or cloud credentials).
  - Toggleable **Require Approval** gate for file writes, code execution, and non-GET HTTP requests.
- **Encrypted Master Vault & Secret Room:** Credentials and classified notes are encrypted at rest with Fernet (`VAULT_MASTER_KEY`) before saving, with live connection tests and full CRUD.

## Installing on Android (Mobile App Experience)

Once deployed to your HTTPS URL:
1. Open the live HTTPS URL in **Chrome** on your Android phone.
2. Sign in with your authorized Google account.
3. Tap the Chrome menu (**⋮**) -> **Add to Home screen** -> **Install** (or **Add**).
4. Launch **Mafia HQ** directly from your Android home screen like a standalone app.

## Local Development

```bash
pip install -r requirements.txt
python3 start.py
```

### Environment Variables
- `HQ_OWNER_EMAIL`: Authorized single-user Google email (defaults to `mr.sohail577@gmail.com`).
- `VAULT_MASTER_KEY`: Fernet encryption key (required on Cloud Run via Secret Manager; auto-generated locally at `~/.botfather-mafia/.vault.key` with `0600` permissions during local dev).
- `FIRESTORE_DATABASE_ID`: Named Firestore database ID (defaults to `botfather-mafia-db`).
- `PORT`: Server port (defaults to `8080`).

## Running Tests

```bash
python3 -m unittest discover -s tests -v
```