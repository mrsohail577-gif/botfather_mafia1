"""Unit tests for Botfather Mafia HQ core modules (crypto, routing, Jev parsing, sandboxed tools)."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from cryptography.fernet import Fernet

from hq.config import JEV_PROVIDER_NAME, normalize_vault, sanitize_slug, validate_http_url
from hq.crypto import decrypt_json, encrypt_json
from hq.jev import parse_jev_report
from hq.llm import select_auto_route_model
from hq.tools import (
    extract_tool_call,
    resolve_jailed_path,
    tool_python_exec,
    tool_workspace_list,
    tool_workspace_read,
    tool_workspace_write,
    validate_external_url,
)


class HQCoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self._old_key = os.environ.get("VAULT_MASTER_KEY")
        os.environ["VAULT_MASTER_KEY"] = Fernet.generate_key().decode("utf-8")

    def tearDown(self) -> None:
        if self._old_key is None:
            os.environ.pop("VAULT_MASTER_KEY", None)
        else:
            os.environ["VAULT_MASTER_KEY"] = self._old_key

    def test_slug_sanitization_prevents_traversal(self) -> None:
        self.assertEqual(sanitize_slug("../../etc/passwd"), "etc_passwd")
        self.assertEqual(sanitize_slug("  Senior Architect! "), "senior_architect")
        self.assertEqual(sanitize_slug("///"), "skill")

    def test_vault_normalization_preserves_jev(self) -> None:
        vault = normalize_vault({"OPENAI_API_KEY": " sk-test ", "CUSTOM_APIS": {}})
        self.assertEqual(vault["OPENAI_API_KEY"], "sk-test")
        self.assertIn(JEV_PROVIDER_NAME, vault["CUSTOM_APIS"])

    def test_fernet_roundtrip(self) -> None:
        payload = {"DEEPSEEK_API_KEY": "secret-123", "nested": [1, 2, 3]}
        token = encrypt_json(payload)
        self.assertNotIn("secret-123", token)
        self.assertEqual(decrypt_json(token, {}), payload)

    def test_key_aware_auto_router(self) -> None:
        only_openai = normalize_vault({"OPENAI_API_KEY": "sk-123"})
        self.assertEqual(select_auto_route_model("Fix this python bug", only_openai), "OpenAI GPT-6.2 Sol")
        self.assertEqual(select_auto_route_model("Write a launch email", only_openai), "OpenAI GPT-6 Luna")

        with_deepseek = normalize_vault({"DEEPSEEK_API_KEY": "ds-123", "GEMINI_API_KEY": "gm-123"})
        self.assertEqual(select_auto_route_model("Fix this python script", with_deepseek), "DeepSeek Flash (V4.1)")
        self.assertEqual(select_auto_route_model("Analyze the architecture strategy", with_deepseek), "DeepSeek Flash (V4.1)")
        self.assertEqual(select_auto_route_model("Summarize meeting notes", with_deepseek), "Gemini 3.5 Flash-Lite")

    def test_jev_verdict_parser(self) -> None:
        report = (
            "VERDICT: PASS\n"
            "SCORE: 9.5/10\n"
            "ACCURACY: 10/10\n"
            "COMPLETENESS: 9/10\n"
            "CLARITY: 9.5/10\n"
            "SAFETY: 9.5/10\n"
            "Solid work."
        )
        v, s, g, rubric = parse_jev_report(report)
        self.assertEqual(v, "PASS")
        self.assertEqual(s, 9.5)
        self.assertEqual(g, "S")
        self.assertEqual(rubric["accuracy"], 10.0)
        self.assertEqual(rubric["completeness"], 9.0)

        v2, s2, g2, rubric2 = parse_jev_report("VERDICT: FAIL\nScore 4/10\nMissing edge cases.")
        self.assertEqual(v2, "FAIL")
        self.assertEqual(s2, 4.0)
        self.assertEqual(g2, "D")
        self.assertEqual(rubric2, {})

    def test_tool_call_extraction(self) -> None:
        text = 'Let me check.\n```tool\n{"tool": "web_search", "args": {"query": "test"}}\n```'
        parsed = extract_tool_call(text)
        self.assertEqual(parsed, ("web_search", {"query": "test"}))
        self.assertIsNone(extract_tool_call("Final answer without tools."))

    def test_jailed_workspace_and_python_isolation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            with self.assertRaises(ValueError):
                resolve_jailed_path(root, "../escape.txt")
            with self.assertRaises(ValueError):
                resolve_jailed_path(root, "/etc/passwd")

            w = tool_workspace_write(root, "sub/hello.txt", "hello world")
            self.assertTrue(w.ok)
            r = tool_workspace_read(root, "sub/hello.txt")
            self.assertTrue(r.ok)
            self.assertEqual(r.output, "hello world")
            lst = tool_workspace_list(root)
            self.assertTrue(lst.ok)
            self.assertIn("sub", lst.output)

            # Verify VAULT_MASTER_KEY is stripped inside python_exec subprocess!
            ex = tool_python_exec(root, "import os; print('KEY=' + str(os.environ.get('VAULT_MASTER_KEY')))")
            self.assertTrue(ex.ok)
            self.assertIn("KEY=None", ex.output)

    def test_ssrf_and_url_validation(self) -> None:
        ok1, _ = validate_http_url("https://api.typesafe.ai/v1")
        self.assertTrue(ok1)
        ok2, _ = validate_http_url("ftp://example.com")
        self.assertFalse(ok2)

        ok3, _ = validate_external_url("http://169.254.169.254/latest/meta-data/")
        self.assertFalse(ok3)
        ok4, _ = validate_external_url("http://localhost:8080/admin")
        self.assertFalse(ok4)

    def test_api_health_and_auth_enforcement(self) -> None:
        from fastapi.testclient import TestClient
        import api

        client = TestClient(api.app)
        h = client.get("/api/health")
        self.assertEqual(h.status_code, 200)
        self.assertEqual(h.json(), {"status": "ok"})

        unauth = client.get("/api/bootstrap")
        self.assertEqual(unauth.status_code, 401)

        unauth_agents = client.get("/api/agents/live")
        self.assertEqual(unauth_agents.status_code, 401)

        unauth_ctrl = client.post("/api/agents/worker/control", json={"action": "pause"})
        self.assertEqual(unauth_ctrl.status_code, 401)

        # Verify live agent state registry transitions
        api._set_agent_state("test-owner", "worker", phase="thinking", progress=45, summary="Testing live state")
        snap = api._build_live_summary("test-owner")
        self.assertEqual(snap["activeCount"], 1)
        worker = next(a for a in snap["agents"] if a["id"] == "worker")
        self.assertEqual(worker["progress"], 45)
        self.assertEqual(worker["phase"], "thinking")

        # Verify socket & mission endpoints enforce single-user auth
        self.assertEqual(client.get("/api/sockets").status_code, 401)
        self.assertEqual(client.put("/api/sockets/bulk", json={"assignments": {"coder": "DeepSeek Flash (V4.1)"}}).status_code, 401)
        self.assertEqual(client.post("/api/missions/launch", json={"sessionId": "s1", "mission": "hi"}).status_code, 401)

        # Verify Android TWA Digital Asset Links, Service Worker & signed APK download
        al = client.get("/.well-known/assetlinks.json")
        self.assertEqual(al.status_code, 200)
        self.assertEqual(al.json()[0]["target"]["package_name"], "com.botfather.mafia")
        self.assertEqual(client.get("/sw.js").status_code, 200)
        self.assertEqual(client.get("/download/botfather-mafia.apk").status_code, 200)

    def test_plug_and_play_sockets_normalization(self) -> None:
        from hq.company import DEFAULT_SOCKETS, normalize_sockets
        from hq.config import LEGACY_MODEL_MIGRATIONS, STANDARD_MODELS
        from hq.llm import (
            CLAUDE_MODEL_IDS,
            DEEPSEEK_MODEL_IDS,
            GEMINI_MODEL_IDS,
            OPENAI_MODEL_IDS,
            OPENROUTER_MODEL_IDS,
        )

        defaults = normalize_sockets([])
        self.assertEqual(len(defaults), len(DEFAULT_SOCKETS))

        # Every standard model must have an explicit verified API ID mapping
        all_mapped = {
            **DEEPSEEK_MODEL_IDS,
            **GEMINI_MODEL_IDS,
            **OPENAI_MODEL_IDS,
            **CLAUDE_MODEL_IDS,
            **OPENROUTER_MODEL_IDS,
        }
        for model_label in STANDARD_MODELS:
            self.assertIn(model_label, all_mapped)

        custom_list = normalize_sockets([
            {"id": "coder", "name": "Coder Socket", "model": "OpenAI GPT-6.2 Sol", "mindset": "Rust & Python focus", "tools": ["python_exec", "invalid_tool"]},
            {"id": "jev", "name": "Jev Judge Socket", "model": "OpenAI GPT-6 Luna"},  # Jev model remains protected
            {"id": "security_lead", "name": "Security Lead", "role": "AppSec", "model": "Claude Sonnet 5.6", "mindset": "Audit everything", "tools": ["workspace_read"]},
            # Retired legacy model names saved in Firestore should auto-migrate silently
            {"id": "planner", "name": "Planner Socket", "model": "Gemini 2.5 Pro"},
            {"id": "voice", "name": "Voice Socket", "model": "OpenAI GPT-4o"},
        ])
        by_id = {s["id"]: s for s in custom_list}
        self.assertEqual(by_id["coder"]["model"], "OpenAI GPT-6.2 Sol")
        self.assertEqual(by_id["coder"]["tools"], ["python_exec"])
        self.assertEqual(by_id["jev"]["model"], f"Custom: {JEV_PROVIDER_NAME}")
        self.assertTrue(by_id["jev"]["protectedModel"])
        self.assertIn("security_lead", by_id)
        self.assertFalse(by_id["security_lead"]["builtin"])
        self.assertEqual(by_id["security_lead"]["model"], "Claude Sonnet 5.6")
        self.assertEqual(by_id["planner"]["model"], LEGACY_MODEL_MIGRATIONS["Gemini 2.5 Pro"])
        self.assertEqual(by_id["voice"]["model"], LEGACY_MODEL_MIGRATIONS["OpenAI GPT-4o"])

    def test_personal_memory_standing_orders_and_tools(self) -> None:
        from hq.memory import build_memory_context_block, search_memories
        from hq.tools import execute_tool

        memories = [
            {"kind": "standing_order", "title": "UK Style", "content": "Always answer concisely in GBP/UK style.", "importance": 5, "active": True},
            {"kind": "project", "title": "Botfather HQ", "content": "Private single-user personal automation agent.", "importance": 4, "active": True},
            {"kind": "fact", "title": "Old Note", "content": "Disabled entry", "importance": 2, "active": False},
        ]
        block = build_memory_context_block(memories, "Check Botfather HQ progress")
        self.assertIn("STANDING ORDERS", block)
        self.assertIn("UK Style", block)
        self.assertIn("Botfather HQ", block)
        self.assertNotIn("Disabled entry", block)

        hits = search_memories(memories, "Botfather")
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0]["title"], "Botfather HQ")

        saved_items: list[dict] = []
        res_search = execute_tool("owner", "memory_search", {"query": "Botfather"}, {"memory_search"}, memories=memories)
        self.assertTrue(res_search.ok)
        self.assertIn("Botfather HQ", res_search.output)

        res_save = execute_tool(
            "owner",
            "memory_save",
            {"kind": "preference", "title": "Timezone", "content": "Europe/London"},
            {"memory_save"},
            memory_hook=lambda item: (saved_items.append(item), item)[1],
        )
        self.assertTrue(res_save.ok)
        self.assertEqual(len(saved_items), 1)
        self.assertEqual(saved_items[0]["title"], "Timezone")

    def test_automations_cron_quiet_hours_and_mcp_registry(self) -> None:
        from datetime import datetime, timezone
        from fastapi.testclient import TestClient
        import api
        from hq.automations import cron_matches_now, is_no_reply, is_within_active_hours
        from hq.mcp_client import build_mcp_tool_registry
        from hq.tools import is_tool_sensitive

        dt = datetime(2026, 12, 25, 8, 0, tzinfo=timezone.utc)  # Friday 08:00 UTC
        self.assertTrue(cron_matches_now("0 8 * * *", dt))
        self.assertTrue(cron_matches_now("0 8 * * 1-5", dt))
        self.assertFalse(cron_matches_now("0 9 * * *", dt))
        self.assertTrue(is_within_active_hours(7, 22, dt))
        self.assertFalse(is_within_active_hours(10, 22, dt))
        self.assertTrue(is_no_reply("NO_REPLY"))
        self.assertFalse(is_no_reply("Here is your morning briefing."))

        reg = build_mcp_tool_registry([
            {
                "id": "s1",
                "name": "My n8n",
                "slug": "my_n8n",
                "url": "https://n8n.example.com/mcp",
                "enabled": True,
                "requireApproval": True,
                "tools": [{"name": "send_email", "description": "Send email"}],
            }
        ])
        self.assertIn("mcp:my_n8n:send_email", reg)
        self.assertTrue(is_tool_sensitive("mcp:my_n8n:send_email", {}, mcp_registry=reg))

        # OpenRouter auto-route fallback when only OpenRouter key is configured
        only_or = normalize_vault({"OPENROUTER_API_KEY": "sk-or-test"})
        self.assertTrue(select_auto_route_model("Fix this python bug", only_or).startswith("OpenRouter:"))

        # Strict single-user / secret auth on all new endpoints
        client = TestClient(api.app)
        self.assertEqual(client.get("/api/models/live-catalog").status_code, 401)
        self.assertEqual(client.get("/api/memories").status_code, 401)
        self.assertEqual(client.get("/api/automations").status_code, 401)
        self.assertEqual(client.get("/api/mcp").status_code, 401)
        self.assertEqual(client.get("/api/goals").status_code, 401)
        self.assertEqual(client.get("/api/skill-drafts").status_code, 401)
        self.assertEqual(client.post("/api/webhooks/nonexistent").status_code, 401)
        self.assertEqual(client.post("/api/automations/tick").status_code, 401)

    def test_clone_and_mesh_starter_scripts(self) -> None:
        from fastapi.testclient import TestClient
        import api
        from hq.clone_kit import build_local_mesh_agent_script, build_unsloth_training_script

        train_src = build_unsloth_training_script("gemma4b")
        mesh_src = build_local_mesh_agent_script()
        compile(train_src, "train_personal_clone.py", "exec")
        compile(mesh_src, "local_mesh_agent.py", "exec")
        self.assertIn("gemma-3-4b", train_src)
        self.assertIn("Refusing to bind 0.0.0.0", mesh_src)

        client = TestClient(api.app)
        self.assertEqual(client.get("/api/clone/train-script").status_code, 401)
        self.assertEqual(client.get("/api/clone/mesh-script").status_code, 401)

    def test_budget_shield_blueprint_pipeline_and_compaction(self) -> None:
        from datetime import datetime, timezone
        from fastapi.testclient import TestClient
        import api
        from hq.agent import _compact_working_messages
        from hq.blueprint_pipeline import build_claude_app_handoff_prompt, parse_steps_from_blueprint
        from hq.budget import (
            DEFAULT_BUDGET_SETTINGS,
            estimate_call_cost_usd,
            evaluate_budget_guard,
            is_deepseek_off_peak,
        )

        # UK DeepSeek off-peak windows: weekday 07:00 UTC is peak; 14:00 UTC & Saturday are off-peak (50% off)
        peak_dt = datetime(2026, 12, 23, 7, 30, tzinfo=timezone.utc)  # Wednesday 07:30 UTC
        offpeak_dt = datetime(2026, 12, 23, 14, 0, tzinfo=timezone.utc)  # Wednesday 14:00 UTC
        weekend_dt = datetime(2026, 12, 26, 8, 0, tzinfo=timezone.utc)  # Saturday 08:00 UTC
        self.assertFalse(is_deepseek_off_peak(peak_dt))
        self.assertTrue(is_deepseek_off_peak(offpeak_dt))
        self.assertTrue(is_deepseek_off_peak(weekend_dt))

        cost_peak = estimate_call_cost_usd(
            "DeepSeek Flash (V4.1)", input_tokens=1_000_000, output_tokens=0, dt=peak_dt
        )
        cost_offpeak = estimate_call_cost_usd(
            "DeepSeek Flash (V4.1)", input_tokens=1_000_000, output_tokens=0, dt=offpeak_dt
        )
        self.assertAlmostEqual(cost_peak, 0.30, places=4)
        self.assertAlmostEqual(cost_offpeak, 0.15, places=4)

        # Anthropic 90% cached input discount
        cost_claude_uncached = estimate_call_cost_usd(
            "Claude Sonnet 5.6", input_tokens=1_000_000, output_tokens=0, cache_read_tokens=0
        )
        cost_claude_cached = estimate_call_cost_usd(
            "Claude Sonnet 5.6", input_tokens=1_000_000, output_tokens=0, cache_read_tokens=1_000_000
        )
        self.assertAlmostEqual(cost_claude_uncached, 2.00, places=4)
        self.assertAlmostEqual(cost_claude_cached, 0.20, places=4)

        # Spend Shield hard block when daily cap exceeded (no OpenRouter Free fallback configured)
        ds_vault = normalize_vault({"DEEPSEEK_API_KEY": "ds-123", "ANTHROPIC_API_KEY": "sk-ant-123"})
        allowed, eff_model, note = evaluate_budget_guard(
            requested_model="Claude Sonnet 5.6",
            today_usd=2.05,
            month_usd=2.05,
            run_usd=0.0,
            settings=DEFAULT_BUDGET_SETTINGS,
            vault=ds_vault,
        )
        self.assertFalse(allowed)
        self.assertIn("Spend Shield", note)

        # Free Router bypasses paid spend cap
        or_vault = normalize_vault({"OPENROUTER_API_KEY": "sk-or-123"})
        ok_free, m_free, _ = evaluate_budget_guard(
            requested_model="OpenRouter: Free Router ($0)",
            today_usd=9.99,
            month_usd=9.99,
            run_usd=0.0,
            settings=DEFAULT_BUDGET_SETTINGS,
            vault=or_vault,
        )
        self.assertTrue(ok_free)
        self.assertEqual(m_free, "OpenRouter: Free Router ($0)")

        # Blueprint step parser & Claude App handoff prompt
        handoff = build_claude_app_handoff_prompt("Habit Coach", "Track daily habits", "# Draft")
        self.assertIn("Habit Coach", handoff)
        self.assertIn("DeepSeek V4.1", handoff)

        bp_json = '```json\n{"steps":[{"title":"Setup DB","socketId":"coder","instruction":"Create schema"}]}\n```'
        parsed_steps = parse_steps_from_blueprint(bp_json, "habit_coach", "Track habits")
        self.assertEqual(len(parsed_steps), 1)
        self.assertEqual(parsed_steps[0]["title"], "Setup DB")

        fallback_steps = parse_steps_from_blueprint("Plain prose without json", "habit_coach", "Track habits")
        self.assertEqual(len(fallback_steps), 3)
        self.assertIn("projects/habit_coach/", fallback_steps[0]["instruction"])

        # Rolling tool-output compaction trims older TOOL_RESULT payloads while keeping recent ones full
        long_payload = "TOOL_RESULT workspace_read\n" + ("X" * 1200)
        recent_payload = "TOOL_RESULT workspace_read\n" + ("Y" * 1200)
        msgs = [
            {"role": "user", "content": long_payload},
            {"role": "assistant", "content": "step 1"},
            {"role": "user", "content": "keep going"},
            {"role": "assistant", "content": "step 2"},
            {"role": "user", "content": recent_payload},
            {"role": "assistant", "content": "step 3"},
        ]
        compacted = _compact_working_messages(msgs)
        self.assertIn("earlier tool output compacted", compacted[0]["content"])
        self.assertEqual(compacted[4]["content"], recent_payload)

        # Single-user auth enforced on new Budget & Blueprint Factory endpoints
        client = TestClient(api.app)
        self.assertEqual(client.get("/api/budget").status_code, 401)
        self.assertEqual(client.put("/api/budget", json={"dailyCapUsd": 3.0}).status_code, 401)
        self.assertEqual(
            client.post("/api/blueprints/factory", json={"projectName": "Demo", "idea": "Build demo"}).status_code,
            401,
        )
        self.assertEqual(
            client.post("/api/blueprints/g1/import-enhanced", json={"enhancedBlueprint": "# Plan"}).status_code,
            401,
        )
        self.assertEqual(client.post("/api/blueprints/g1/build").status_code, 401)

    def test_company_org_map_callsigns_and_packet_bus(self) -> None:
        from hq.company import normalize_sockets
        from hq.org_map import (
            MAX_HIGHWAY_PACKETS,
            build_company_map_snapshot,
            clear_highway_packets,
            emit_rehearsal_traffic,
            list_highway_packets,
            record_highway_packet,
        )

        # Legacy sockets without callsign/roomId/reportsTo/targetGoal get deterministic defaults
        sockets = normalize_sockets([
            {"id": "planner", "name": "Planner Socket"},
            {"id": "eng_2", "name": "Frontend Specialist", "category": "coding", "roomId": "invalid_room", "reportsTo": "eng_2"},
        ])
        by_id = {s["id"]: s for s in sockets}
        self.assertEqual(by_id["planner"]["callsign"], "Mr. Alpha-1")
        self.assertEqual(by_id["planner"]["roomId"], "planning")
        self.assertEqual(by_id["coder"]["callsign"], "Eng-01")
        self.assertEqual(by_id["jev"]["callsign"], "Jev-01")
        self.assertEqual(by_id["jev"]["roomId"], "audit")
        # Invalid roomId falls back via category ('coding' -> 'engineering'); self-reporting cycle resets to 'ceo'
        self.assertEqual(by_id["eng_2"]["roomId"], "engineering")
        self.assertEqual(by_id["eng_2"]["reportsTo"], "ceo")
        self.assertTrue(len(by_id["eng_2"]["targetGoal"]) > 0)

        # Bounded packet bus + strict per-owner isolation
        clear_highway_packets("owner-a")
        clear_highway_packets("owner-b")
        for idx in range(MAX_HIGHWAY_PACKETS + 15):
            record_highway_packet(
                "owner-a",
                from_node="ceo",
                to_node="coder",
                lane="green" if idx % 2 == 0 else "red",
                kind="delegate",
                label=f"Packet {idx}",
            )
        packets_a = list_highway_packets("owner-a", limit=100)
        self.assertEqual(len(packets_a), MAX_HIGHWAY_PACKETS)
        self.assertEqual(list_highway_packets("owner-b"), [])

        # Rehearsal scenarios + snapshot assembly
        clear_highway_packets("owner-a")
        emit_rehearsal_traffic("owner-a", scenario="jev_revision")
        snap = build_company_map_snapshot(
            "owner-a",
            sockets=sockets,
            live_agents=[{"id": "orchestrator", "phase": "running", "progress": 60, "summary": "Coordinating build", "model": "DeepSeek Flash (V4.1)", "paused": False, "updatedAt": "12:00:00"}],
            automations=[{"id": "a1", "name": "Morning Brief", "enabled": True}],
            mcp_servers=[{"id": "m1", "name": "n8n MCP", "enabled": True, "tools": [{"name": "ping"}]}],
        )
        self.assertEqual(len(snap["rooms"]), 6)
        self.assertGreater(snap["redCount"], 0)
        self.assertGreater(snap["greenCount"], 0)
        emp_ids = {e["id"] for e in snap["employees"]}
        for expected_id in ("ceo", "planner", "coder", "eng_2", "ops_cron", "ops_mcp", "jev"):
            self.assertIn(expected_id, emp_ids)

    def test_live_company_map_api_and_rehearsal_auth(self) -> None:
        from fastapi.testclient import TestClient
        import api
        from hq.org_map import clear_highway_packets, record_highway_packet

        client = TestClient(api.app)
        self.assertEqual(client.post("/api/agents/rehearse", json={"scenario": "full_cycle"}).status_code, 401)

        clear_highway_packets("test-owner-map")
        record_highway_packet(
            "test-owner-map",
            from_node="jev",
            to_node="coder",
            lane="red",
            kind="jev_fail",
            label="Contrast fix needed",
        )
        snap = api._build_live_summary("test-owner-map")
        self.assertIn("companyMap", snap)
        self.assertEqual(len(snap["companyMap"]["rooms"]), 6)
        self.assertGreaterEqual(snap["companyMap"]["redCount"], 1)

    def test_final_fix_stuck_phases_reset_on_spend_shield_approval_and_mission_failure(self) -> None:
        from dataclasses import asdict
        from unittest.mock import patch
        from fastapi.testclient import TestClient
        import api
        from hq.agent import ExecutionOutcome, PendingApproval
        from hq.auth import AuthUser
        from hq.company import DEFAULT_SOCKETS
        from hq.org_map import clear_highway_packets, list_highway_packets

        owner = "test-owner-stuck-phases"
        clear_highway_packets(owner)
        with api._LIVE_LOCK:
            api._LIVE_AGENTS.pop(owner, None)
            api._LIVE_CONTROLS.pop(owner, None)
            api._OWNER_ORG_CACHE.pop(owner, None)

        fake_user = AuthUser(uid=owner, email="mr.sohail577@gmail.com", name="Founder", picture="")
        saved_pending: dict[str, dict] = {}

        class _FakeStore:
            def load_vault(self):
                return {}

            def list_chat_sessions(self, limit=50):
                return [{"id": "sess-1", "title": "HQ", "messages": [], "createdAt": "2026-12-28T00:00:00Z"}]

            def list_skills(self):
                return []

            def load_sockets(self):
                return [dict(s) for s in DEFAULT_SOCKETS]

            def save_chat_session(self, *args, **kwargs):
                return {"id": "sess-1", "title": "HQ", "messages": kwargs.get("messages", [])}

            def get_usage_summary(self):
                return {"todayUsd": 99.0, "monthUsd": 99.0, "settings": {"dailyCapUsd": 1.0, "monthlyCapUsd": 5.0}}

            def list_memories(self, limit=120):
                return []

            def list_mcp_servers(self, include_secrets=False):
                return []

            def save_memory(self, *args, **kwargs):
                return {}

            def record_usage(self, *args, **kwargs):
                return {}

            def save_pending_approval(self, payload):
                saved_pending["apr-1"] = dict(payload)
                return "apr-1"

            def consume_pending_approval(self, approval_id, status):
                return saved_pending.pop(approval_id, None)

            def add_audit_log(self, *args, **kwargs):
                return {}

            def get_clone_readiness(self):
                return {}

        fake_store = _FakeStore()
        api.app.dependency_overrides[api.get_current_user] = lambda: fake_user
        try:
            client = TestClient(api.app)
            with patch.object(api, "_get_store", return_value=fake_store):
                # 1) Spend Shield 402 must not leave orchestrator or target socket active
                with patch("hq.budget.evaluate_budget_guard", return_value=(False, "Auto-Route", "Daily cap hit")):
                    r402 = client.post(
                        "/api/chat/execute",
                        json={"sessionId": "sess-1", "prompt": "Build feature", "socketId": "planner"},
                    )
                self.assertEqual(r402.status_code, 402)
                snap_after_402 = api._build_live_summary(owner)
                self.assertEqual(snap_after_402["activeCount"], 0)

                # 2) Approval pause + resume must track and reset target socket (`planner`), not leave it stuck
                pending_obj = PendingApproval(
                    tool="workspace_write",
                    args={"path": "a.txt", "content": "hi"},
                    step=1,
                    working_messages=[],
                    trace=[],
                    system_prompt="sys",
                    model_label="DeepSeek Flash (V4.1)",
                    user_order="Write file",
                    allowed_tools=["workspace_write"],
                    max_steps=4,
                    auto_jev=False,
                    auto_revise=False,
                    max_revisions=1,
                )

                def _fake_execute_pause(**kwargs):
                    kwargs["on_status"]("worker", "awaiting_approval", 65, "Waiting for approval")
                    return ExecutionOutcome(ok=True, content="", model="DeepSeek Flash (V4.1)", pending_approval=pending_obj)

                with patch("hq.budget.evaluate_budget_guard", return_value=(True, "DeepSeek Flash (V4.1)", "")), patch.object(
                    api, "execute_order", side_effect=_fake_execute_pause
                ):
                    r_pause = client.post(
                        "/api/chat/execute",
                        json={"sessionId": "sess-1", "prompt": "Write file", "socketId": "planner"},
                    )
                self.assertEqual(r_pause.status_code, 200)
                self.assertEqual(r_pause.json()["status"], "approval_required")
                self.assertEqual(saved_pending["apr-1"].get("socket_id"), "planner")

                clear_highway_packets(owner)
                with patch.object(
                    api,
                    "resume_pending_approval",
                    return_value=ExecutionOutcome(ok=True, content="Done!", model="DeepSeek Flash (V4.1)"),
                ):
                    r_approve = client.post(
                        "/api/chat/approve",
                        json={"sessionId": "sess-1", "approvalId": "apr-1", "approved": True},
                    )
                self.assertEqual(r_approve.status_code, 200)
                snap_after_approve = r_approve.json()["liveAgents"]
                self.assertEqual(snap_after_approve["activeCount"], 0)
                planner_emp = next(e for e in snap_after_approve["companyMap"]["employees"] if e["id"] == "planner")
                self.assertEqual(planner_emp["phase"], "completed")
                self.assertGreaterEqual(len(list_highway_packets(owner)), 1)

                # 3) Failed approval resume must also reset orchestrator & socket (activeCount == 0)
                saved_pending["apr-1"] = {**asdict(pending_obj), "socket_id": "planner"}
                api._set_agent_state(owner, "orchestrator", phase="awaiting_approval", progress=70, summary="Paused")
                api._set_agent_state(owner, "planner", phase="awaiting_approval", progress=65, summary="Paused")
                with patch.object(
                    api,
                    "resume_pending_approval",
                    return_value=ExecutionOutcome(ok=False, content="", model="DeepSeek Flash (V4.1)", error="Boom"),
                ):
                    r_fail_approve = client.post(
                        "/api/chat/approve",
                        json={"sessionId": "sess-1", "approvalId": "apr-1", "approved": True},
                    )
                self.assertEqual(r_fail_approve.status_code, 400)
                self.assertEqual(api._build_live_summary(owner)["activeCount"], 0)

                # 4) Failed mission launch must reset planner/workers so activeCount == 0
                def _fake_mission_fail(**kwargs):
                    kwargs["on_status"]("planner", "thinking", 25, "Planning...", "DeepSeek Flash (V4.1)")
                    return type("MissionFail", (), {"ok": False, "error": "Planner failed"})()

                with patch.object(api, "run_company_mission", side_effect=_fake_mission_fail):
                    r_mfail = client.post(
                        "/api/missions/launch",
                        json={"sessionId": "sess-1", "mission": "Audit pipeline"},
                    )
                self.assertEqual(r_mfail.status_code, 400)
                self.assertEqual(api._build_live_summary(owner)["activeCount"], 0)
        finally:
            api.app.dependency_overrides.pop(api.get_current_user, None)

    def test_final_fix_model_swap_not_shadowed_by_stale_live_model(self) -> None:
        from unittest.mock import patch
        from fastapi.testclient import TestClient
        import api
        from hq.auth import AuthUser
        from hq.company import DEFAULT_SOCKETS, normalize_sockets
        from hq.org_map import build_company_map_snapshot

        owner = "test-owner-model-swap"
        with api._LIVE_LOCK:
            api._LIVE_AGENTS.pop(owner, None)
            api._LIVE_CONTROLS.pop(owner, None)
            api._OWNER_ORG_CACHE.pop(owner, None)

        sockets = normalize_sockets([dict(s) for s in DEFAULT_SOCKETS])
        # Simulate completed run with an older runtime model
        live_agents = [
            {"id": "coder", "phase": "completed", "progress": 100, "summary": "Done", "model": "Old Model X"},
        ]
        # Swap socket model to a new model
        swapped = [{**s, "model": "Gemini 3.8 Flash"} if s["id"] == "coder" else s for s in sockets]
        snap = build_company_map_snapshot(owner, sockets=swapped, live_agents=live_agents)
        coder_emp = next(e for e in snap["employees"] if e["id"] == "coder")
        self.assertEqual(coder_emp["model"], "Gemini 3.8 Flash")

        # While actively running, runtime model is still preferred
        running_live = [
            {"id": "coder", "phase": "running", "progress": 50, "summary": "Running", "model": "Runtime Model Y"},
        ]
        snap_running = build_company_map_snapshot(owner, sockets=swapped, live_agents=running_live)
        coder_running = next(e for e in snap_running["employees"] if e["id"] == "coder")
        self.assertEqual(coder_running["model"], "Runtime Model Y")

        # Pausing a socket via /api/agents/{id}/control before first run must preserve its configured model
        api._update_org_cache(owner, sockets=swapped)
        fake_user = AuthUser(uid=owner, email="mr.sohail577@gmail.com", name="Founder", picture="")
        api.app.dependency_overrides[api.get_current_user] = lambda: fake_user
        try:
            client = TestClient(api.app)
            r_pause = client.post("/api/agents/coder/control", json={"action": "pause"})
            self.assertEqual(r_pause.status_code, 200)
            paused_coder = next(
                e for e in r_pause.json()["companyMap"]["employees"] if e["id"] == "coder"
            )
            self.assertEqual(paused_coder["model"], "Gemini 3.8 Flash")
        finally:
            api.app.dependency_overrides.pop(api.get_current_user, None)

    def test_final_fix_automations_and_mcp_sync_org_cache_and_emit_packets(self) -> None:
        from unittest.mock import patch
        from fastapi.testclient import TestClient
        import api
        from hq.auth import AuthUser
        from hq.company import DEFAULT_SOCKETS
        from hq.org_map import clear_highway_packets, list_highway_packets

        owner = "test-owner-ops-sync"
        clear_highway_packets(owner)
        with api._LIVE_LOCK:
            api._LIVE_AGENTS.pop(owner, None)
            api._OWNER_ORG_CACHE.pop(owner, None)

        autos = [
            {"id": "auto-1", "name": "Daily Digest", "enabled": True, "socketId": "researcher", "prompt": "Summarize"}
        ]
        mcps = [
            {"id": "mcp-1", "name": "GitHub", "url": "https://example.com/mcp", "authHeader": "Authorization", "enabled": True, "requireApproval": True, "tools": [{"name": "list_prs"}]}
        ]

        class _OpsStore:
            def list_automations(self, limit=50):
                return list(autos)

            def save_automation(self, payload, automation_id=None):
                return autos[0]

            def delete_automation(self, auto_id):
                autos.clear()

            def get_automation(self, auto_id):
                return autos[0] if autos else None

            def load_vault(self):
                return {}

            def load_sockets(self):
                return [dict(s) for s in DEFAULT_SOCKETS]

            def list_memories(self, limit=120):
                return []

            def list_mcp_servers(self, include_secrets=False):
                return list(mcps)

            def save_mcp_server(self, payload, server_id=None):
                return mcps[0]

            def delete_mcp_server(self, server_id):
                mcps.clear()

            def save_memory(self, *args, **kwargs):
                return {}

            def log_automation_run(self, rec):
                return {"id": "run-1", **rec}

            def list_automation_runs(self, limit=30):
                return [{"id": "run-1", "status": "completed"}]

        fake_user = AuthUser(uid=owner, email="mr.sohail577@gmail.com", name="Founder", picture="")
        api.app.dependency_overrides[api.get_current_user] = lambda: fake_user
        try:
            client = TestClient(api.app)
            with patch.object(api, "_get_store", return_value=_OpsStore()):
                r_auto = client.post(
                    "/api/automations",
                    json={"name": "Daily Digest", "prompt": "Summarize news", "socketId": "researcher"},
                )
                self.assertEqual(r_auto.status_code, 200)
                self.assertEqual(len((api._OWNER_ORG_CACHE.get(owner) or {}).get("automations") or []), 1)

                with patch("hq.automations.execute_automation_run", return_value={"status": "completed", "output": "OK"}):
                    r_run = client.post("/api/automations/auto-1/run")
                self.assertEqual(r_run.status_code, 200)
                self.assertIn("liveAgents", r_run.json())
                pkts = list_highway_packets(owner)
                self.assertTrue(any(p["fromNode"] == "ops_cron" or p["toNode"] == "ops_cron" for p in pkts))

                with patch.object(api, "validate_http_url", return_value=(True, "")):
                    r_mcp = client.post(
                        "/api/mcp",
                        json={"name": "GitHub", "url": "https://example.com/mcp"},
                    )
                self.assertEqual(r_mcp.status_code, 200)
                self.assertEqual(len((api._OWNER_ORG_CACHE.get(owner) or {}).get("mcp_servers") or []), 1)
        finally:
            api.app.dependency_overrides.pop(api.get_current_user, None)

    def test_final_fix_floorplan_reverse_lane_and_room_anchor_geometry(self) -> None:
        from pathlib import Path

        src = Path(__file__).resolve().parents[1] / "web" / "src" / "components" / "CompanyFloorplanModal.tsx"
        text = src.read_text(encoding="utf-8")
        # Finding 1: reverse dots must animate with cc-dot-rev even when cfg.rev exists (no !useRevPath inversion)
        self.assertNotIn("!useRevPath", text)
        self.assertIn("isReverse ? 'cc-dot-rev' : 'cc-dot-fwd'", text)
        # Finding 4: middle-tier rooms must have minHeight: 212 so bottom wires at y=416 (204+212) stay connected
        self.assertIn("engineering: { left: 287, top: 204, width: 246, minHeight: 212, maxHeight: 212", text)

    def test_slice5_agent_os_skill_manuals_and_budget(self) -> None:
        from hq.agent_os import (
            compile_role_operating_manual,
            format_lessons_block,
            get_os_summary,
            get_skill_doc,
            list_role_skills,
        )

        ceo_skills = list_role_skills("ceo")
        hr_skills = list_role_skills("hr")
        jev_skills = list_role_skills("jev")
        self.assertEqual(len(ceo_skills), 4)
        self.assertEqual(len(hr_skills), 5)
        self.assertEqual(len(jev_skills), 1)
        self.assertEqual(len(list_role_skills("all")), 10)

        summary = get_os_summary()
        self.assertEqual(summary["counts"], {"ceo": 4, "hr": 5, "jev": 1, "total": 10})

        research_eyes = get_skill_doc("ceo-research-eyes")
        self.assertIsNotNone(research_eyes)
        assert research_eyes is not None
        self.assertIn("Tier 1", research_eyes["body"])
        self.assertIn("[UNVERIFIED]", research_eyes["body"])
        self.assertIn("cross-check", research_eyes["body"].lower())

        crit = get_skill_doc("ceo-critical-thinking")
        self.assertIsNotNone(crit)
        assert crit is not None
        for kw in ("MECE", "pre-mortem", "1–4", "compare"):
            self.assertIn(kw.lower(), crit["body"].lower())

        vet = get_skill_doc("hr-security-vetting")
        self.assertIsNotNone(vet)
        assert vet is not None
        for kw in ("prompt injection", "exfiltration", "standing_order"):
            self.assertIn(kw.lower(), vet["body"].lower())

        jev_gate = get_skill_doc("jev-compliance-gate")
        self.assertIsNotNone(jev_gate)
        assert jev_gate is not None
        self.assertIn("BREACH", jev_gate["body"])
        self.assertIn("Standing Order", jev_gate["body"])

        lessons = [
            {"title": "Bullet format", "content": "Always reply in 1-4 numbered bullets.", "source": "owner"},
            {"title": "Vague", "content": "Never install unvetted shell scripts.", "source": "hr"},
        ]
        lessons_txt = format_lessons_block(lessons, max_items=8, max_chars=240)
        self.assertIn("Bullet format", lessons_txt)
        self.assertLessEqual(len(lessons_txt), 240)

        compiled = compile_role_operating_manual("ceo", lessons=lessons, max_chars=900)
        self.assertIn("[OPERATING MANUAL: CEO]", compiled)
        self.assertIn("[LEARNED LESSONS]", compiled)
        self.assertLessEqual(len(compiled), 900)

        full_hr = compile_role_operating_manual("hr", max_chars=6000)
        self.assertIn("hr-talent-architect", full_hr)
        self.assertIn("hr-cost-ops", full_hr)
        self.assertLessEqual(len(full_hr), 6000)


if __name__ == "__main__":
    unittest.main()

