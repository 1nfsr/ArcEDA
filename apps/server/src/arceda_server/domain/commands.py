"""Pure atomic document command engine and deterministic JSON serializer."""

from __future__ import annotations

import copy
import json
from typing import Any

from .errors import CommandError
from .geometry import mm_to_um, um_to_mm


def _add_mm(base: float, delta: float) -> float:
    return um_to_mm(mm_to_um(base) + mm_to_um(delta))


def _find_sheet(doc: dict[str, Any], sheet_id: str) -> dict[str, Any]:
    for sheet in doc.get("sheets", []):
        if sheet.get("id") == sheet_id:
            return sheet  # type: ignore[no-any-return]
    raise CommandError(f"Sheet not found: {sheet_id}")


def _collect_sheet_ids(sheet: dict[str, Any]) -> set[str]:
    ids: set[str] = set()
    for bucket in ("components", "wires", "labels", "junctions", "directives"):
        for item in sheet.get(bucket, []):
            ids.add(str(item["id"]))
    return ids


def _apply_atomic_in_place(doc: dict[str, Any], cmd: dict[str, Any]) -> None:
    op = cmd["op"]
    sheet = _find_sheet(doc, cmd["sheetId"])

    if op == "place_component":
        comp = cmd["component"]
        if comp["id"] in _collect_sheet_ids(sheet):
            raise CommandError(f"Duplicate element id: {comp['id']}")
        lib_symbols = doc.setdefault("libSymbols", {})
        if cmd.get("symbolSnapshot") is not None:
            lib_symbols[comp["symbol"]] = copy.deepcopy(cmd["symbolSnapshot"])
        elif comp["symbol"] not in lib_symbols:
            raise CommandError(f"Missing symbol snapshot for: {comp['symbol']}")
        sheet["components"].append(copy.deepcopy(comp))
        return

    if op == "move_elements":
        target_ids = set(cmd["elementIds"])
        dx = float(cmd["dx"])
        dy = float(cmd["dy"])
        found: set[str] = set()

        for c in sheet["components"]:
            if c["id"] in target_ids:
                c["at"] = {"x": _add_mm(c["at"]["x"], dx), "y": _add_mm(c["at"]["y"], dy)}
                found.add(c["id"])
        for w in sheet["wires"]:
            if w["id"] in target_ids:
                w["points"] = [
                    {"x": _add_mm(p["x"], dx), "y": _add_mm(p["y"], dy)} for p in w["points"]
                ]
                found.add(w["id"])
        for bucket in ("labels", "junctions", "directives"):
            for item in sheet[bucket]:
                if item["id"] in target_ids:
                    item["at"] = {
                        "x": _add_mm(item["at"]["x"], dx),
                        "y": _add_mm(item["at"]["y"], dy),
                    }
                    found.add(item["id"])

        missing = target_ids - found
        if missing:
            raise CommandError(f"Element not found: {sorted(missing)[0]}")
        return

    if op == "rotate_components":
        delta = int(cmd["deltaDeg"])
        by_id = {c["id"]: c for c in sheet["components"]}
        for cid in cmd["componentIds"]:
            if cid not in by_id:
                raise CommandError(f"Component not found: {cid}")
            by_id[cid]["rotation"] = (int(by_id[cid]["rotation"]) + delta) % 360
        return

    if op == "mirror_components":
        axis = cmd["axis"]
        by_id = {c["id"]: c for c in sheet["components"]}
        for cid in cmd["componentIds"]:
            if cid not in by_id:
                raise CommandError(f"Component not found: {cid}")
            if axis == "x":
                by_id[cid]["mirrorX"] = not bool(by_id[cid]["mirrorX"])
            elif axis == "y":
                by_id[cid]["mirrorY"] = not bool(by_id[cid]["mirrorY"])
            else:
                raise CommandError(f"Invalid mirror axis: {axis}")
        return

    if op == "delete_elements":
        existing = _collect_sheet_ids(sheet)
        target_ids = set(cmd["elementIds"])
        missing = target_ids - existing
        if missing:
            raise CommandError(f"Element not found: {sorted(missing)[0]}")
        for bucket in ("components", "wires", "labels", "junctions", "directives"):
            sheet[bucket] = [item for item in sheet[bucket] if item["id"] not in target_ids]
        return

    if op == "update_component_properties":
        cid = cmd["componentId"]
        comp_target = next((c for c in sheet["components"] if c["id"] == cid), None)
        if comp_target is None:
            raise CommandError(f"Component not found: {cid}")
        if cmd.get("ref") is not None:
            comp_target["ref"] = cmd["ref"]
        if cmd.get("properties") is not None:
            comp_target["properties"] = {**comp_target.get("properties", {}), **cmd["properties"]}
        if cmd.get("excludeFromSim") is not None:
            comp_target["excludeFromSim"] = bool(cmd["excludeFromSim"])
        if cmd.get("excludeFromBom") is not None:
            comp_target["excludeFromBom"] = bool(cmd["excludeFromBom"])
        return

    if op == "update_component_sim":
        cid = cmd["componentId"]
        comp_target = next((c for c in sheet["components"] if c["id"] == cid), None)
        if comp_target is None:
            raise CommandError(f"Component not found: {cid}")
        comp_target["simOverride"] = copy.deepcopy(cmd.get("simOverride"))
        return

    if op == "update_label":
        lid = cmd["labelId"]
        label_target = next((lbl for lbl in sheet["labels"] if lbl["id"] == lid), None)
        if label_target is None:
            raise CommandError(f"Label not found: {lid}")
        if cmd.get("name") is not None:
            label_target["name"] = cmd["name"]
        if cmd.get("at") is not None:
            label_target["at"] = copy.deepcopy(cmd["at"])
        if cmd.get("rotation") is not None:
            label_target["rotation"] = int(cmd["rotation"])
        return

    if op == "set_directives":
        sheet["directives"] = copy.deepcopy(cmd["directives"])
        return

    if op == "add_wire":
        wire = cmd["wire"]
        if wire["id"] in _collect_sheet_ids(sheet):
            raise CommandError(f"Duplicate element id: {wire['id']}")
        sheet["wires"].append(copy.deepcopy(wire))
        return

    if op == "add_junction":
        junc = cmd["junction"]
        if junc["id"] in _collect_sheet_ids(sheet):
            raise CommandError(f"Duplicate element id: {junc['id']}")
        sheet["junctions"].append(copy.deepcopy(junc))
        return

    if op == "add_label":
        lbl = cmd["label"]
        if lbl["id"] in _collect_sheet_ids(sheet):
            raise CommandError(f"Duplicate element id: {lbl['id']}")
        sheet["labels"].append(copy.deepcopy(lbl))
        return

    raise CommandError(f"Unknown command op: {op}")


def canonicalize_document(doc: dict[str, Any]) -> dict[str, Any]:
    """Return a deterministically ordered deep copy of a schematic document."""
    nxt = copy.deepcopy(doc)
    lib_symbols = nxt.get("libSymbols", {})
    nxt["libSymbols"] = {k: lib_symbols[k] for k in sorted(lib_symbols.keys())}
    for sheet in nxt.get("sheets", []):
        for bucket in ("components", "wires", "labels", "junctions", "directives"):
            sheet[bucket] = sorted(sheet.get(bucket, []), key=lambda item: str(item["id"]))
    return nxt


def serialize_document(doc: dict[str, Any]) -> str:
    """Deterministic Git-friendly JSON serialization matching TS implementation."""
    canonical = canonicalize_document(doc)
    return json.dumps(canonical, indent=2, sort_keys=True) + "\n"


def apply_command(doc: dict[str, Any], command: dict[str, Any]) -> dict[str, Any]:
    """Execute a document command atomically without mutating the input document."""
    draft = copy.deepcopy(doc)
    if command["op"] == "batch":
        for sub in command["commands"]:
            _apply_atomic_in_place(draft, sub)
    else:
        _apply_atomic_in_place(draft, command)
    return canonicalize_document(draft)
