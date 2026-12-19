"""Core MCP tool implementations delegating strictly to ArcEDA Application Services."""

from __future__ import annotations

import base64
import copy
import time
from typing import Any, Literal

from arceda_server.domain.connectivity import resolve_connectivity
from arceda_server.domain.errors import ValidationError
from arceda_server.domain.geometry import transform_pin_to_um, um_to_mm
from arceda_server.domain.netlist import validate_and_build_netlist
from arceda_server.domain.ports import RequestContext
from arceda_server.domain.svg_renderer import render_schematic_png, render_schematic_svg
from arceda_server.plugins.contracts import McpToolSpec


def _resolve_symbol(app: Any, symbol_id: str, owner_id: str) -> dict[str, Any]:
    for item in app.libraries.search_items(owner_id=owner_id):
        if item.id == symbol_id and item.kind == "symbol":
            return copy.deepcopy(item.data)
    raise ValidationError(f"Symbol not found in libraries: {symbol_id}")


def _build_circuit_summary(doc_content: dict[str, Any], models: dict[str, str]) -> dict[str, Any]:
    conn = resolve_connectivity(doc_content)
    validation = validate_and_build_netlist(doc_content, models=models)

    pin_to_net: dict[tuple[str, str], str] = {}
    net_pin_counts: dict[str, int] = {}
    for net in conn.nets:
        net_pin_counts[net.name] = len(net.nodes)
        for node in net.nodes:
            pin_to_net[(node.ref, node.pin_number)] = net.name

    sheet = doc_content["sheets"][0]
    lib_symbols = doc_content.get("libSymbols", {})
    comp_summaries: list[dict[str, Any]] = []
    floating_pins: list[dict[str, Any]] = []

    for comp in sheet.get("components", []):
        sym = lib_symbols.get(comp["symbol"])
        pins_info: list[dict[str, Any]] = []
        if sym:
            for pin in sym.get("pins", []):
                abs_um = transform_pin_to_um(
                    comp["at"],
                    int(comp["rotation"]),
                    bool(comp["mirrorX"]),
                    bool(comp["mirrorY"]),
                    pin["at"],
                )
                net_name = pin_to_net.get((str(comp["ref"]), str(pin["number"])))
                pin_entry = {
                    "number": str(pin["number"]),
                    "name": str(pin["name"]),
                    "at": {"x": um_to_mm(abs_um.x), "y": um_to_mm(abs_um.y)},
                    "net": net_name,
                }
                pins_info.append(pin_entry)
                if not sym.get("isPowerSymbol") and (
                    net_name is None or net_pin_counts.get(net_name, 0) < 2
                ):
                    floating_pins.append(
                        {"ref": str(comp["ref"]), "pinNumber": str(pin["number"]), "net": net_name}
                    )

        comp_summaries.append(
            {
                "id": comp["id"],
                "ref": comp["ref"],
                "symbol": comp["symbol"],
                "at": comp["at"],
                "rotation": comp["rotation"],
                "value": comp.get("properties", {}).get("value"),
                "excludeFromSim": bool(comp.get("excludeFromSim", False)),
                "pins": pins_info,
            }
        )

    return {
        "components": comp_summaries,
        "nets": [n.to_dict() for n in conn.nets],
        "floatingPins": floating_pins,
        "issues": [i.to_dict() for i in validation.issues],
    }


def _find_next_grid_slot(doc_content: dict[str, Any], index: int) -> tuple[float, float]:
    occupied = {
        (round(float(c["at"]["x"]), 1), round(float(c["at"]["y"]), 1))
        for c in doc_content["sheets"][0].get("components", [])
    }
    slot = index
    while True:
        col = slot % 4
        row = slot // 4
        x = round(25.4 + col * 25.4, 2)
        y = round(25.4 + row * 25.4, 2)
        if (x, y) not in occupied:
            occupied.add((x, y))
            return x, y
        slot += 1


def _tool_place_and_connect_circuit(
    app: Any, ctx: RequestContext, args: dict[str, Any]
) -> dict[str, Any]:
    doc_id = str(args["documentId"])
    doc = app.documents.get_document(doc_id, ctx)
    base_rev = int(args.get("baseRevision", doc.revision))
    sheet_id = doc.content["sheets"][0]["id"]
    specs: list[dict[str, Any]] = list(args.get("components", []))
    if not specs:
        raise ValidationError("components list must not be empty.")

    gnd_sym = _resolve_symbol(app, "builtin:GND", ctx.owner_id)
    commands: list[dict[str, Any]] = []
    affected_ids: list[str] = []
    stamp = int(time.time() * 1000)
    seq = 0
    gnd_idx = 1

    # Track already-used positions cleanly
    work_doc = copy.deepcopy(doc.content)

    for idx, spec in enumerate(specs):
        sym_id = str(spec["symbol"])
        sym_def = _resolve_symbol(app, sym_id, ctx.owner_id)
        ref = str(spec["ref"])
        rotation = int(spec.get("rotation", 0))
        if "at" in spec and spec["at"]:
            cx, cy = float(spec["at"]["x"]), float(spec["at"]["y"])
        else:
            cx, cy = _find_next_grid_slot(work_doc, idx)

        seq += 1
        comp_id = f"mcp-c-{stamp}-{seq}"
        props = dict(spec.get("properties") or {})
        if spec.get("value") is not None:
            props["value"] = str(spec["value"])
        comp_obj = {
            "id": comp_id,
            "symbol": sym_id,
            "unit": 1,
            "ref": ref,
            "at": {"x": cx, "y": cy},
            "rotation": rotation,
            "mirrorX": False,
            "mirrorY": False,
            "properties": props,
            "excludeFromSim": bool(spec.get("excludeFromSim", False)),
            "excludeFromBom": bool(spec.get("excludeFromBom", False)),
            "simOverride": spec.get("simOverride"),
        }
        work_doc["sheets"][0]["components"].append(comp_obj)
        commands.append(
            {
                "op": "place_component",
                "sheetId": sheet_id,
                "component": comp_obj,
                "symbolSnapshot": sym_def,
            }
        )
        affected_ids.append(comp_id)

        pin_map: dict[str, str] = {str(k): str(v) for k, v in (spec.get("pins") or {}).items()}
        for pin in sym_def.get("pins", []):
            pnum = str(pin["number"])
            net_name = pin_map.get(pnum) or pin_map.get(str(pin["name"]))
            if not net_name:
                continue
            abs_um = transform_pin_to_um({"x": cx, "y": cy}, rotation, False, False, pin["at"])
            px, py = um_to_mm(abs_um.x), um_to_mm(abs_um.y)

            # Determine short stub direction outward from component center
            dx = 0.0 if abs(px - cx) < 1e-4 else (2.54 if px > cx else -2.54)
            dy = 0.0 if abs(py - cy) < 1e-4 else (2.54 if py > cy else -2.54)
            if dx == 0.0 and dy == 0.0:
                dy = 2.54
            sx, sy = round(px + dx, 3), round(py + dy, 3)

            seq += 1
            wid = f"mcp-w-{stamp}-{seq}"
            commands.append(
                {
                    "op": "add_wire",
                    "sheetId": sheet_id,
                    "wire": {"id": wid, "points": [{"x": px, "y": py}, {"x": sx, "y": sy}]},
                }
            )
            affected_ids.append(wid)

            if net_name.strip().upper() in ("GND", "0"):
                seq += 1
                gid = f"mcp-gnd-{stamp}-{seq}"
                gnd_comp = {
                    "id": gid,
                    "symbol": "builtin:GND",
                    "unit": 1,
                    "ref": f"#PWR_MCP{gnd_idx}",
                    "at": {"x": sx, "y": sy},
                    "rotation": 0,
                    "mirrorX": False,
                    "mirrorY": False,
                    "properties": {},
                    "excludeFromSim": False,
                    "excludeFromBom": True,
                    "simOverride": None,
                }
                gnd_idx += 1
                commands.append(
                    {
                        "op": "place_component",
                        "sheetId": sheet_id,
                        "component": gnd_comp,
                        "symbolSnapshot": gnd_sym,
                    }
                )
                affected_ids.append(gid)
            else:
                seq += 1
                lid = f"mcp-l-{stamp}-{seq}"
                commands.append(
                    {
                        "op": "add_label",
                        "sheetId": sheet_id,
                        "label": {
                            "id": lid,
                            "name": net_name.strip(),
                            "at": {"x": sx, "y": sy},
                            "rotation": 0,
                        },
                    }
                )
                affected_ids.append(lid)

    if args.get("directives"):
        dir_objs = [
            {
                "id": f"mcp-d-{stamp}-{i}",
                "text": str(txt),
                "at": {"x": 10.16, "y": round(10.16 + i * 3.81, 2)},
                "enabled": True,
            }
            for i, txt in enumerate(args["directives"], 1)
        ]
        commands.append({"op": "set_directives", "sheetId": sheet_id, "directives": dir_objs})

    batch_cmd = {"op": "batch", "commands": commands}
    prev_rev = doc.revision
    updated = app.documents.apply_document_command(
        document_id=doc_id,
        base_revision=base_rev,
        command=batch_cmd,
        ctx=ctx,
        revision_kind="checkpoint",
        message=str(args.get("message", "MCP semantic circuit placement")),
    )
    app.event_bus.publish_sync(
        updated.project_id,
        {
            "event": "document.updated",
            "documentId": updated.id,
            "revision": updated.revision,
            "previousRevision": prev_rev,
            "source": "mcp",
            "affectedIds": affected_ids,
            "message": str(args.get("message", "MCP semantic circuit placement")),
        },
    )
    return {
        "documentId": updated.id,
        "revision": updated.revision,
        "previousRevision": prev_rev,
        "affectedIds": affected_ids,
        "summary": _build_circuit_summary(
            updated.content, app.libraries.collect_spice_models(ctx.owner_id)
        ),
    }


def _tool_connect_pins_by_label(
    app: Any, ctx: RequestContext, args: dict[str, Any]
) -> dict[str, Any]:
    doc_id = str(args["documentId"])
    doc = app.documents.get_document(doc_id, ctx)
    base_rev = int(args.get("baseRevision", doc.revision))
    sheet = doc.content["sheets"][0]
    sheet_id = sheet["id"]
    lib_symbols = doc.content.get("libSymbols", {})
    conns: list[dict[str, Any]] = list(args.get("connections", []))
    if not conns:
        raise ValidationError("connections list must not be empty.")

    commands: list[dict[str, Any]] = []
    affected_ids: list[str] = []
    stamp = int(time.time() * 1000)

    for idx, conn in enumerate(conns, 1):
        ref = str(conn["ref"])
        pin_num = str(conn["pinNumber"])
        net_name = str(conn["net"]).strip()
        comp = next((c for c in sheet["components"] if c["ref"] == ref), None)
        if comp is None:
            raise ValidationError(f"Component not found: {ref}")
        sym = lib_symbols.get(comp["symbol"])
        if sym is None:
            raise ValidationError(f"Missing symbol snapshot for {ref}")
        pin = next((p for p in sym["pins"] if str(p["number"]) == pin_num), None)
        if pin is None:
            raise ValidationError(f"Pin {pin_num} not found on {ref}")

        abs_um = transform_pin_to_um(
            comp["at"],
            int(comp["rotation"]),
            bool(comp["mirrorX"]),
            bool(comp["mirrorY"]),
            pin["at"],
        )
        px, py = um_to_mm(abs_um.x), um_to_mm(abs_um.y)
        lid = f"mcp-lbl-{stamp}-{idx}"
        commands.append(
            {
                "op": "add_label",
                "sheetId": sheet_id,
                "label": {"id": lid, "name": net_name, "at": {"x": px, "y": py}, "rotation": 0},
            }
        )
        affected_ids.append(lid)

    prev_rev = doc.revision
    updated = app.documents.apply_document_command(
        document_id=doc_id,
        base_revision=base_rev,
        command={"op": "batch", "commands": commands},
        ctx=ctx,
        revision_kind="checkpoint",
        message="MCP connect pins by label",
    )
    app.event_bus.publish_sync(
        updated.project_id,
        {
            "event": "document.updated",
            "documentId": updated.id,
            "revision": updated.revision,
            "previousRevision": prev_rev,
            "source": "mcp",
            "affectedIds": affected_ids,
            "message": "MCP connect pins by label",
        },
    )
    return {
        "documentId": updated.id,
        "revision": updated.revision,
        "previousRevision": prev_rev,
        "affectedIds": affected_ids,
    }


def register(ctx: Any) -> None:
    """Register all core ArcEDA MCP tools via Plugin API v0.1."""
    tools: list[McpToolSpec] = [
        McpToolSpec(
            name="list_projects",
            description="List all active projects owned by the authenticated user.",
            scope="read",
            handler=lambda app, rctx, args: [
                {"id": p.id, "name": p.name, "description": p.description}
                for p in app.projects.list_projects(
                    rctx, limit=int(args.get("limit", 50)), offset=int(args.get("offset", 0))
                )
            ],
        ),
        McpToolSpec(
            name="get_project",
            description="Get project metadata and its documents.",
            scope="read",
            handler=lambda app, rctx, args: (
                lambda p, docs: {
                    "id": p.id,
                    "name": p.name,
                    "description": p.description,
                    "documents": [
                        {"id": d.id, "kind": d.kind, "name": d.name, "revision": d.revision}
                        for d in docs
                    ],
                }
            )(
                app.projects.get_project(str(args["projectId"]), rctx),
                app.documents.list_documents(str(args["projectId"]), rctx),
            ),
        ),
        McpToolSpec(
            name="create_project",
            description="Create a new ArcEDA project (optionally with an initial schematic).",
            scope="write",
            input_schema={
                "type": "object",
                "required": ["name"],
                "properties": {
                    "name": {"type": "string"},
                    "description": {"type": "string"},
                    "createSchematic": {"type": "boolean", "default": True},
                    "schematicName": {"type": "string", "default": "main"},
                },
            },
            handler=_handle_create_project,
        ),
        McpToolSpec(
            name="get_document",
            description="Read a document's metadata and full JSON content.",
            scope="read",
            handler=lambda app, rctx, args: (
                lambda d: {
                    "id": d.id,
                    "projectId": d.project_id,
                    "kind": d.kind,
                    "name": d.name,
                    "revision": d.revision,
                    "content": d.content,
                }
            )(app.documents.get_document(str(args["documentId"]), rctx)),
        ),
        McpToolSpec(
            name="get_circuit_summary",
            description=(
                "Return agent-friendly schematic topology: components with absolute pin coords, "
                "resolved nets, floating pins, and pre-simulation validation issues."
            ),
            scope="read",
            input_schema={
                "type": "object",
                "required": ["documentId"],
                "properties": {"documentId": {"type": "string"}},
            },
            handler=lambda app, rctx, args: (
                lambda d: {
                    "documentId": d.id,
                    "revision": d.revision,
                    **_build_circuit_summary(
                        d.content, app.libraries.collect_spice_models(rctx.owner_id)
                    ),
                }
            )(app.documents.get_document(str(args["documentId"]), rctx)),
        ),
        McpToolSpec(
            name="render_schematic_preview",
            description=(
                "Render schematic headlessly into crisp vector SVG or base64 PNG "
                "for multimodal visual self-check."
            ),
            scope="read",
            input_schema={
                "type": "object",
                "required": ["documentId"],
                "properties": {
                    "documentId": {"type": "string"},
                    "format": {"type": "string", "enum": ["svg", "png"], "default": "svg"},
                    "theme": {"type": "string", "enum": ["light", "dark"], "default": "light"},
                    "style": {"type": "string", "enum": ["ansi", "iec"], "default": "ansi"},
                },
            },
            handler=_handle_render_preview,
        ),
        McpToolSpec(
            name="apply_document_commands",
            description="Apply atomic document commands (or batch) with revision locking.",
            scope="write",
            input_schema={
                "type": "object",
                "required": ["documentId", "command"],
                "properties": {
                    "documentId": {"type": "string"},
                    "baseRevision": {"type": "integer"},
                    "command": {"type": "object"},
                    "message": {"type": "string"},
                },
            },
            handler=lambda app, rctx, args: _handle_apply_commands(app, rctx, args),
        ),
        McpToolSpec(
            name="place_and_connect_circuit",
            description=(
                "Semantically place components on an auto-spaced grid and wire pins to net labels "
                "or GND symbols via atomic batch commands."
            ),
            scope="write",
            input_schema={
                "type": "object",
                "required": ["documentId", "components"],
                "properties": {
                    "documentId": {"type": "string"},
                    "baseRevision": {"type": "integer"},
                    "components": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["symbol", "ref"],
                            "properties": {
                                "symbol": {"type": "string"},
                                "ref": {"type": "string"},
                                "value": {"type": "string"},
                                "pins": {"type": "object"},
                            },
                        },
                    },
                    "directives": {"type": "array", "items": {"type": "string"}},
                },
            },
            handler=_tool_place_and_connect_circuit,
        ),
        McpToolSpec(
            name="connect_pins_by_label",
            description="Attach net labels to existing component pins by ref and pinNumber.",
            scope="write",
            handler=_tool_connect_pins_by_label,
        ),
        McpToolSpec(
            name="library_search",
            description="Search built-in and imported KiCad symbol libraries.",
            scope="read",
            handler=lambda app, rctx, args: [
                {
                    "id": item.id,
                    "name": item.name,
                    "category": item.category,
                    "description": item.description,
                    "pins": [
                        {"number": p["number"], "name": p["name"]}
                        for p in item.data.get("pins", [])
                    ],
                }
                for item in app.libraries.search_items(
                    query=str(args.get("query", "")),
                    category=args.get("category"),
                    owner_id=rctx.owner_id,
                )
            ],
        ),
        McpToolSpec(
            name="validate_circuit",
            description="Validate schematic topology and preview generated SPICE netlist.",
            scope="read",
            handler=lambda app, rctx, args: app.simulations.validate_document(
                str(args["documentId"]), rctx, sim_config=args.get("config")
            ),
        ),
        McpToolSpec(
            name="generate_netlist",
            description="Generate a SPICE .cir netlist from a schematic document.",
            scope="read",
            handler=lambda app, rctx, args: {
                "netlist": app.simulations.validate_document(
                    str(args["documentId"]), rctx, sim_config=args.get("config")
                )["netlist"]
            },
        ),
        McpToolSpec(
            name="run_simulation",
            description="Run sandboxed ngspice simulation (op, dc, ac, or tran) on a schematic.",
            scope="write",
            input_schema={
                "type": "object",
                "required": ["documentId", "config"],
                "properties": {
                    "documentId": {"type": "string"},
                    "config": {"type": "object"},
                },
            },
            handler=_handle_run_simulation,
        ),
        McpToolSpec(
            name="get_simulation",
            description="Get simulation job status and waveform metadata.",
            scope="read",
            handler=lambda app, rctx, args: (
                lambda j: {
                    "jobId": j.id,
                    "status": j.status,
                    "engineVersion": j.engine_version,
                    "error": j.error,
                    "waveformMetadata": app.simulations.get_job_metadata(j),
                }
            )(app.simulations.get_job(str(args["jobId"]), rctx)),
        ),
        McpToolSpec(
            name="get_simulation_result",
            description="Get simulation artifacts: generated netlist, ngspice log, and hints.",
            scope="read",
            handler=lambda app, rctx, args: app.simulations.get_job_artifacts(
                str(args["jobId"]), rctx
            ),
        ),
        McpToolSpec(
            name="get_waveform",
            description="Sample waveform channels with Min-Max extrema-preserving downsampling.",
            scope="read",
            handler=lambda app, rctx, args: app.simulations.get_waves(
                job_id=str(args["jobId"]),
                ctx=rctx,
                channels=args.get("channels"),
                x_min=args.get("xMin"),
                x_max=args.get("xMax"),
                max_points=int(args.get("maxPoints", 500)),
            ),
        ),
        McpToolSpec(
            name="measure_waveform",
            description=(
                "Compute exact electrical metrics server-side (min, max, pkPk, rms, riseTime, "
                "overshootPct, frequencyHz, dcGainDb, peakGainDb, bandwidth3dbHz)."
            ),
            scope="read",
            input_schema={
                "type": "object",
                "required": ["jobId", "channel"],
                "properties": {
                    "jobId": {"type": "string"},
                    "channel": {"type": "string"},
                    "xMin": {"type": "number"},
                    "xMax": {"type": "number"},
                },
            },
            handler=lambda app, rctx, args: app.simulations.measure_channel(
                job_id=str(args["jobId"]),
                channel=str(args["channel"]),
                ctx=rctx,
                x_min=args.get("xMin"),
                x_max=args.get("xMax"),
            ),
        ),
        McpToolSpec(
            name="export_artifact",
            description="Export SPICE netlist (.cir) or schematic vector SVG.",
            scope="read",
            handler=lambda app, rctx, args: _handle_export_artifact(app, rctx, args),
        ),
    ]

    for spec in tools:
        ctx.register_mcp_tool(spec)


def _handle_create_project(app: Any, rctx: RequestContext, args: dict[str, Any]) -> dict[str, Any]:
    p = app.projects.create_project(str(args["name"]), str(args.get("description", "")), rctx)
    sch_id: str | None = None
    if args.get("createSchematic", True):
        sch = app.documents.create_document(
            p.id, "schematic", str(args.get("schematicName", "main")), None, rctx
        )
        sch_id = sch.id
    app.event_bus.publish_sync(
        p.id,
        {
            "event": "project.created",
            "projectId": p.id,
            "name": p.name,
            "schematicId": sch_id,
            "source": "mcp",
        },
    )
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "schematicId": sch_id,
    }


def _handle_run_simulation(app: Any, rctx: RequestContext, args: dict[str, Any]) -> dict[str, Any]:
    doc_id = str(args["documentId"])
    j = app.simulations.submit_simulation(
        document_id=doc_id,
        config=dict(args["config"]),
        ctx=rctx,
    )
    meta = app.simulations.get_job_metadata(j)
    app.event_bus.publish_sync(
        j.project_id,
        {
            "event": "simulation.finished",
            "jobId": j.id,
            "projectId": j.project_id,
            "documentId": doc_id,
            "status": j.status,
            "source": "mcp",
        },
    )
    return {
        "jobId": j.id,
        "status": j.status,
        "engineVersion": j.engine_version,
        "error": j.error,
        "waveformMetadata": meta,
    }


def _handle_render_preview(app: Any, rctx: RequestContext, args: dict[str, Any]) -> dict[str, Any]:
    d = app.documents.get_document(str(args["documentId"]), rctx)
    fmt = str(args.get("format", "svg")).lower()
    theme: Literal["light", "dark"] = "dark" if args.get("theme") == "dark" else "light"
    style: Literal["ansi", "iec"] = "iec" if args.get("style") == "iec" else "ansi"
    if fmt == "png":
        png_bytes = render_schematic_png(d.content, theme=theme, style=style)
        return {
            "documentId": d.id,
            "revision": d.revision,
            "format": "png",
            "mimeType": "image/png",
            "theme": theme,
            "pngBase64": base64.b64encode(png_bytes).decode("ascii"),
        }
    return {
        "documentId": d.id,
        "revision": d.revision,
        "format": "svg",
        "mimeType": "image/svg+xml",
        "theme": theme,
        "svg": render_schematic_svg(d.content, theme=theme, style=style),
    }


def _handle_apply_commands(app: Any, rctx: RequestContext, args: dict[str, Any]) -> dict[str, Any]:
    doc_id = str(args["documentId"])
    existing = app.documents.get_document(doc_id, rctx)
    base_rev = int(args.get("baseRevision", existing.revision))
    prev_rev = existing.revision
    updated = app.documents.apply_document_command(
        document_id=doc_id,
        base_revision=base_rev,
        command=dict(args["command"]),
        ctx=rctx,
        revision_kind="checkpoint",
        message=str(args.get("message", "MCP apply_document_commands")),
    )
    app.event_bus.publish_sync(
        updated.project_id,
        {
            "event": "document.updated",
            "documentId": updated.id,
            "revision": updated.revision,
            "previousRevision": prev_rev,
            "source": "mcp",
            "affectedIds": [],
            "message": str(args.get("message", "MCP apply_document_commands")),
        },
    )
    return {
        "documentId": updated.id,
        "revision": updated.revision,
        "previousRevision": prev_rev,
    }


def _handle_export_artifact(app: Any, rctx: RequestContext, args: dict[str, Any]) -> dict[str, Any]:
    doc_id = str(args["documentId"])
    fmt = str(args.get("format", "spice")).lower()
    if fmt in ("spice", "cir", "netlist"):
        res = app.simulations.validate_document(doc_id, rctx, sim_config=args.get("config"))
        return {"format": "spice", "filename": f"{doc_id}.cir", "content": res["netlist"]}
    if fmt == "svg":
        doc = app.documents.get_document(doc_id, rctx)
        svg = render_schematic_svg(
            doc.content,
            theme="dark" if args.get("theme") == "dark" else "light",
            style="iec" if args.get("style") == "iec" else "ansi",
        )
        return {"format": "svg", "filename": f"{doc_id}.svg", "content": svg}
    raise ValidationError(f"Unsupported export format: {fmt}")
