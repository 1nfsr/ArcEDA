"""MCP Server adapter (Streamable HTTP `/mcp` + local `stdio`) delegating to Application Services.

Enforces Bearer Token read/write scopes, global read-only mode, and persistent audit logging.
"""

from __future__ import annotations

import json
import sys
import time
from typing import Any

from ..domain.errors import DomainError, UnauthorizedError
from ..domain.ports import RequestContext


class McpJsonRpcDispatcher:
    """JSON-RPC 2.0 dispatcher implementing MCP Streamable HTTP & stdio protocol."""

    PROTOCOL_VERSION = "2025-03-26"

    def __init__(self, container: Any, read_only: bool = False) -> None:
        self._container = container
        self._read_only = read_only

    def _summarize_params(self, params: dict[str, Any]) -> dict[str, Any]:
        summary: dict[str, Any] = {}
        for k, v in params.items():
            if isinstance(v, (str, int, float, bool)) or v is None:
                summary[k] = v if not isinstance(v, str) or len(v) <= 120 else f"{v[:120]}..."
            elif isinstance(v, list):
                summary[k] = f"<list:{len(v)}>"
            elif isinstance(v, dict):
                summary[k] = f"<dict:{len(v)}>"
        return summary

    def handle_request(
        self, payload: dict[str, Any], ctx: RequestContext
    ) -> dict[str, Any] | None:
        req_id = payload.get("id")
        method = str(payload.get("method", ""))
        params = payload.get("params") or {}

        # JSON-RPC 2.0 notifications (e.g. notifications/initialized) expect no response body
        if method.startswith("notifications/") or ("id" not in payload and method != "initialize"):
            return None

        if method == "ping":
            return {"jsonrpc": "2.0", "id": req_id, "result": {}}

        mcp_ctx = RequestContext(
            actor_id=ctx.actor_id,
            owner_id=ctx.owner_id,
            source="mcp",
            scopes=ctx.scopes,
        )

        if method == "initialize":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": self.PROTOCOL_VERSION,
                    "serverInfo": {"name": "arceda-mcp", "version": "0.1.0"},
                    "capabilities": {"tools": {}, "resources": {}},
                },
            }

        if method == "tools/list":
            tools = [
                {
                    "name": spec.name,
                    "description": spec.description,
                    "inputSchema": spec.input_schema,
                    "annotations": {"scope": spec.scope},
                }
                for spec in sorted(
                    self._container.plugin_host.mcp_tools.values(), key=lambda s: s.name
                )
            ]
            return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": tools}}

        if method == "resources/list":
            resources: list[dict[str, str]] = []
            for prj in self._container.projects.list_projects(mcp_ctx, limit=50, offset=0):
                for doc in self._container.documents.list_documents(prj.id, mcp_ctx):
                    resources.append(
                        {
                            "uri": f"arceda://projects/{prj.id}/documents/{doc.id}",
                            "name": f"{prj.name}/{doc.name}",
                            "mimeType": "application/json",
                        }
                    )
            return {"jsonrpc": "2.0", "id": req_id, "result": {"resources": resources}}

        if method == "resources/read":
            uri = str(params.get("uri", ""))
            parts = uri.removeprefix("arceda://").split("/")
            if len(parts) == 4 and parts[0] == "projects" and parts[2] == "documents":
                doc = self._container.documents.get_document(parts[3], mcp_ctx)
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "contents": [
                            {
                                "uri": uri,
                                "mimeType": "application/json",
                                "text": json.dumps(doc.content, sort_keys=True),
                            }
                        ]
                    },
                }
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32602, "message": f"Unknown resource URI: {uri}"},
            }

        if method == "tools/call":
            tool_name = str(params.get("name", ""))
            arguments = dict(params.get("arguments") or {})
            spec = self._container.plugin_host.mcp_tools.get(tool_name)
            if spec is None:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": f"Unknown MCP tool: {tool_name}"},
                }

            t0 = time.perf_counter()
            resource_id = str(
                arguments.get("documentId")
                or arguments.get("projectId")
                or arguments.get("jobId")
                or "-"
            )
            try:
                if spec.scope == "write":
                    if self._read_only:
                        raise UnauthorizedError(
                            "MCP server is configured in global read-only mode."
                        )
                    if "write" not in mcp_ctx.scopes:
                        raise UnauthorizedError(
                            f"MCP tool '{tool_name}' requires a 'write' scope token."
                        )

                result_data = spec.handler(self._container, mcp_ctx, arguments)
                elapsed_ms = int((time.perf_counter() - t0) * 1000)
                self._container.audits.record(
                    actor_id=mcp_ctx.actor_id,
                    source="mcp",
                    action=f"mcp:{tool_name}",
                    resource_type="mcp_tool",
                    resource_id=resource_id,
                    params_summary=self._summarize_params(arguments),
                    status="ok",
                    duration_ms=elapsed_ms,
                )
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [
                            {"type": "text", "text": json.dumps(result_data, sort_keys=True)}
                        ],
                        "structuredContent": result_data,
                    },
                }
            except (UnauthorizedError, DomainError, Exception) as exc:
                elapsed_ms = int((time.perf_counter() - t0) * 1000)
                self._container.audits.record(
                    actor_id=mcp_ctx.actor_id,
                    source="mcp",
                    action=f"mcp:{tool_name}",
                    resource_type="mcp_tool",
                    resource_id=resource_id,
                    params_summary=self._summarize_params(arguments),
                    status="error",
                    duration_ms=elapsed_ms,
                )
                code = -32001 if isinstance(exc, UnauthorizedError) else -32000
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": code, "message": str(exc)},
                }

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32601, "message": f"Unsupported MCP method: {method}"},
        }


def run_stdio_server() -> None:
    """Run local stdio MCP JSON-RPC loop reading one JSON object per line."""
    from ..api.app import create_app
    from ..infra.config import Settings

    cfg = Settings()
    app = create_app(cfg)
    container = app.state.container
    container.plugin_host.discover_and_load(cfg.plugins_dirs)
    dispatcher = McpJsonRpcDispatcher(container, read_only=cfg.mcp_read_only)
    local_ctx = RequestContext(
        actor_id="stdio-local",
        owner_id=cfg.single_user_owner_id,
        source="mcp",
        scopes=frozenset({"read", "write"}),
    )

    for line in sys.stdin:
        stripped = line.strip()
        if not stripped:
            continue
        req = json.loads(stripped)
        resp = dispatcher.handle_request(req, local_ctx)
        if resp is not None:
            sys.stdout.write(json.dumps(resp) + "\n")
            sys.stdout.flush()
