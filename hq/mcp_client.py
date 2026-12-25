"""Remote MCP (Model Context Protocol) Streamable HTTP / JSON-RPC client for dynamic external tool discovery."""

from __future__ import annotations

import json
import uuid
from typing import Any

import httpx

from hq.config import sanitize_slug
from hq.tools import MAX_HTTP_BYTES, validate_external_url

MCP_TIMEOUT_SECONDS = 20.0
MCP_PROTOCOL_VERSION = "2025-03-26"


def _mcp_headers(server: dict[str, Any]) -> dict[str, str]:
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "User-Agent": "BotfatherMafiaHQ-MCP/2.0",
    }
    auth_header = str(server.get("authHeader") or "").strip()
    auth_token = str(server.get("authToken") or "").strip()
    if auth_token:
        header_name = auth_header or "Authorization"
        if header_name.lower() == "authorization" and " " not in auth_token:
            headers[header_name] = f"Bearer {auth_token}"
        else:
            headers[header_name] = auth_token
    return headers


def _parse_mcp_response(resp: httpx.Response) -> dict[str, Any]:
    """Handle both plain JSON-RPC and text/event-stream (SSE) MCP Streamable HTTP replies."""
    ctype = (resp.headers.get("content-type") or "").lower()
    if "text/event-stream" in ctype:
        last_json: dict[str, Any] | None = None
        for line in resp.text.splitlines():
            if line.startswith("data:"):
                payload = line[5:].strip()
                if not payload or payload == "[DONE]":
                    continue
                try:
                    parsed = json.loads(payload)
                    if isinstance(parsed, dict):
                        last_json = parsed
                except json.JSONDecodeError:
                    continue
        if last_json is not None:
            return last_json
        raise RuntimeError("MCP server returned an empty SSE stream.")
    data = resp.json()
    if not isinstance(data, dict):
        raise RuntimeError("MCP server returned a non-object JSON payload.")
    return data


def _rpc_call(
    server: dict[str, Any],
    method: str,
    params: dict[str, Any] | None = None,
    *,
    session_id: str | None = None,
) -> tuple[dict[str, Any], str | None]:
    url = str(server.get("url") or "").strip()
    ok_url, checked = validate_external_url(url)
    if not ok_url:
        raise ValueError(checked)

    headers = _mcp_headers(server)
    if session_id:
        headers["Mcp-Session-Id"] = session_id

    body = {
        "jsonrpc": "2.0",
        "id": uuid.uuid4().hex[:12],
        "method": method,
        "params": params or {},
    }
    with httpx.Client(timeout=MCP_TIMEOUT_SECONDS, follow_redirects=False) as client:
        resp = client.post(checked, headers=headers, json=body)
    if resp.status_code >= 400:
        raise RuntimeError(f"MCP HTTP {resp.status_code}: {resp.text[:300]}")
    new_sid = resp.headers.get("mcp-session-id") or session_id
    parsed = _parse_mcp_response(resp)
    if "error" in parsed and parsed["error"]:
        err = parsed["error"]
        msg = err.get("message") if isinstance(err, dict) else str(err)
        raise RuntimeError(f"MCP RPC error: {msg}")
    return parsed.get("result") or {}, new_sid


def discover_mcp_tools(server: dict[str, Any]) -> tuple[bool, list[dict[str, Any]], str]:
    """Initialize an MCP server connection and fetch its live tool list (`tools/list`)."""
    try:
        sid: str | None = None
        try:
            _, sid = _rpc_call(
                server,
                "initialize",
                {
                    "protocolVersion": MCP_PROTOCOL_VERSION,
                    "capabilities": {},
                    "clientInfo": {"name": "BotfatherMafiaHQ", "version": "2.0"},
                },
            )
        except Exception:
            # Some stateless JSON-RPC MCP gateways accept tools/list directly without initialize
            sid = None

        result, _ = _rpc_call(server, "tools/list", {}, session_id=sid)
        raw_tools = result.get("tools") if isinstance(result, dict) else []
        cleaned: list[dict[str, Any]] = []
        if isinstance(raw_tools, list):
            for entry in raw_tools[:60]:
                if not isinstance(entry, dict) or not entry.get("name"):
                    continue
                cleaned.append(
                    {
                        "name": str(entry["name"]).strip()[:80],
                        "description": str(entry.get("description") or "").strip()[:300],
                        "inputSchema": entry.get("inputSchema") if isinstance(entry.get("inputSchema"), dict) else {},
                    }
                )
        return True, cleaned, f"Discovered {len(cleaned)} MCP tool(s)."
    except Exception as exc:
        return False, [], str(exc)


def call_mcp_tool(server: dict[str, Any], tool_name: str, arguments: dict[str, Any]) -> tuple[bool, str]:
    """Invoke a remote MCP tool via JSON-RPC `tools/call` with bounded output."""
    try:
        sid: str | None = None
        try:
            _, sid = _rpc_call(
                server,
                "initialize",
                {
                    "protocolVersion": MCP_PROTOCOL_VERSION,
                    "capabilities": {},
                    "clientInfo": {"name": "BotfatherMafiaHQ", "version": "2.0"},
                },
            )
        except Exception:
            sid = None

        result, _ = _rpc_call(
            server,
            "tools/call",
            {"name": tool_name, "arguments": arguments or {}},
            session_id=sid,
        )
        is_error = bool(result.get("isError")) if isinstance(result, dict) else False
        content_blocks = result.get("content") if isinstance(result, dict) else None
        if isinstance(content_blocks, list):
            parts: list[str] = []
            for blk in content_blocks:
                if isinstance(blk, dict):
                    if blk.get("type") == "text" and blk.get("text"):
                        parts.append(str(blk["text"]))
                    else:
                        parts.append(json.dumps(blk, ensure_ascii=False))
                else:
                    parts.append(str(blk))
            out = "\n".join(parts).strip()
        else:
            out = json.dumps(result, ensure_ascii=False, indent=2)
        if not out:
            out = "(MCP tool returned empty output)"
        if len(out) > MAX_HTTP_BYTES:
            out = out[:MAX_HTTP_BYTES] + "\n...[truncated]"
        return (not is_error), out
    except Exception as exc:
        return False, f"MCP tool call failed: {exc}"


def build_mcp_tool_registry(servers: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Build a flat lookup map `mcp:<server_slug>:<tool_name>` -> tool + server metadata."""
    registry: dict[str, dict[str, Any]] = {}
    for srv in servers or []:
        if not srv.get("enabled", True):
            continue
        slug = sanitize_slug(str(srv.get("slug") or srv.get("name") or srv.get("id") or "mcp"))[:32]
        for tool in srv.get("tools") or []:
            tname = str(tool.get("name") or "").strip()
            if not tname:
                continue
            full_name = f"mcp:{slug}:{tname}"
            registry[full_name] = {
                "server": srv,
                "toolName": tname,
                "description": str(tool.get("description") or f"Remote MCP tool {tname} on {srv.get('name', slug)}"),
                "inputSchema": tool.get("inputSchema") or {},
                "requireApproval": bool(srv.get("requireApproval", True)),
            }
    return registry
