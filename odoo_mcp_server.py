#!/usr/bin/env python3
"""MCP server for Odoo 17 XML-RPC integration."""

import sys
import json
import xmlrpc.client
from typing import Any

# ── Odoo connection config ──────────────────────────────────────────────────
ODOO_URL      = "http://localhost:8069"
ODOO_DB       = "odoo"          # change if your DB name differs
ODOO_USER     = "admin"
ODOO_PASSWORD = "admin"         # change to your admin password

# ── XML-RPC proxies ─────────────────────────────────────────────────────────
_common = xmlrpc.client.ServerProxy(f"{ODOO_URL}/xmlrpc/2/common")
_models: xmlrpc.client.ServerProxy | None = None
_uid: int | None = None


def _connect() -> tuple[int, xmlrpc.client.ServerProxy]:
    global _uid, _models
    if _uid is None:
        _uid = _common.authenticate(ODOO_DB, ODOO_USER, ODOO_PASSWORD, {})
        if not _uid:
            raise RuntimeError("Odoo authentication failed — check DB/user/password.")
        _models = xmlrpc.client.ServerProxy(f"{ODOO_URL}/xmlrpc/2/object")
    return _uid, _models


def odoo_call(model: str, method: str, args: list, kwargs: dict = None) -> Any:
    uid, models = _connect()
    return models.execute_kw(
        ODOO_DB, uid, ODOO_PASSWORD,
        model, method, args, kwargs or {}
    )


# ── MCP helpers ─────────────────────────────────────────────────────────────

def send(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def error_response(req_id: Any, code: int, message: str) -> dict:
    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}}


def success_response(req_id: Any, result: Any) -> dict:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


# ── Tool definitions ─────────────────────────────────────────────────────────

TOOLS = [
    {
        "name": "odoo_search_read",
        "description": "Search and read records from any Odoo model.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "model":  {"type": "string", "description": "Odoo model name, e.g. 'res.partner'"},
                "domain": {"type": "array",  "description": "Search domain, e.g. [['active','=',true]]", "default": []},
                "fields": {"type": "array",  "description": "Fields to return. Empty = all.", "default": []},
                "limit":  {"type": "integer","description": "Max records to return.", "default": 20},
                "offset": {"type": "integer","description": "Records to skip.", "default": 0},
            },
            "required": ["model"],
        },
    },
    {
        "name": "odoo_create",
        "description": "Create a new record in an Odoo model.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "model":  {"type": "string", "description": "Odoo model name"},
                "values": {"type": "object", "description": "Field values for the new record"},
            },
            "required": ["model", "values"],
        },
    },
    {
        "name": "odoo_write",
        "description": "Update existing records in an Odoo model.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "model":  {"type": "string",  "description": "Odoo model name"},
                "ids":    {"type": "array",   "description": "List of record IDs to update"},
                "values": {"type": "object",  "description": "Field values to set"},
            },
            "required": ["model", "ids", "values"],
        },
    },
    {
        "name": "odoo_get_fields",
        "description": "Get field definitions for an Odoo model.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "model":      {"type": "string", "description": "Odoo model name"},
                "attributes": {"type": "array",  "description": "Field attributes to return (e.g. ['string','type','required'])", "default": ["string", "type", "required", "readonly"]},
            },
            "required": ["model"],
        },
    },
    {
        "name": "odoo_execute",
        "description": "Call any method on an Odoo model (advanced).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "model":   {"type": "string", "description": "Odoo model name"},
                "method":  {"type": "string", "description": "Method to call, e.g. 'action_confirm'"},
                "args":    {"type": "array",  "description": "Positional arguments", "default": []},
                "kwargs":  {"type": "object", "description": "Keyword arguments", "default": {}},
            },
            "required": ["model", "method"],
        },
    },
]


# ── Tool handlers ────────────────────────────────────────────────────────────

def handle_tool(name: str, args: dict) -> Any:
    if name == "odoo_search_read":
        return odoo_call(
            args["model"], "search_read",
            [args.get("domain", [])],
            {"fields": args.get("fields", []), "limit": args.get("limit", 20), "offset": args.get("offset", 0)},
        )

    if name == "odoo_create":
        rec_id = odoo_call(args["model"], "create", [args["values"]])
        return {"id": rec_id, "message": f"Record created with id={rec_id}"}

    if name == "odoo_write":
        ok = odoo_call(args["model"], "write", [args["ids"], args["values"]])
        return {"success": ok, "updated_ids": args["ids"]}

    if name == "odoo_get_fields":
        return odoo_call(
            args["model"], "fields_get", [],
            {"attributes": args.get("attributes", ["string", "type", "required", "readonly"])},
        )

    if name == "odoo_execute":
        return odoo_call(
            args["model"], args["method"],
            args.get("args", []),
            args.get("kwargs", {}),
        )

    raise ValueError(f"Unknown tool: {name}")


# ── MCP main loop ────────────────────────────────────────────────────────────

def main() -> None:
    for raw_line in sys.stdin:
        raw_line = raw_line.strip()
        if not raw_line:
            continue
        try:
            req = json.loads(raw_line)
        except json.JSONDecodeError as exc:
            send(error_response(None, -32700, f"Parse error: {exc}"))
            continue

        req_id = req.get("id")
        method = req.get("method", "")

        try:
            if method == "initialize":
                send(success_response(req_id, {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "odoo-mcp", "version": "1.0.0"},
                }))

            elif method == "tools/list":
                send(success_response(req_id, {"tools": TOOLS}))

            elif method == "tools/call":
                params   = req.get("params", {})
                tool_name = params.get("name")
                tool_args = params.get("arguments", {})
                result   = handle_tool(tool_name, tool_args)
                send(success_response(req_id, {
                    "content": [{"type": "text", "text": json.dumps(result, indent=2, default=str)}]
                }))

            elif method == "notifications/initialized":
                pass  # no response needed

            else:
                send(error_response(req_id, -32601, f"Method not found: {method}"))

        except Exception as exc:
            send(error_response(req_id, -32000, str(exc)))


if __name__ == "__main__":
    main()
