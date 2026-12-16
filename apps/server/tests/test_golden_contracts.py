"""Golden contract tests verifying parity with TypeScript @arceda/core and generated schemas."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import pytest

from arceda_server.domain.commands import apply_command, serialize_document
from arceda_server.domain.connectivity import resolve_connectivity
from arceda_server.domain.errors import CommandError

REPO_ROOT = Path(__file__).resolve().parents[3]
SCHEMA_TESTS_DIR = REPO_ROOT / "schema" / "tests"

if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from schema.generated.python.commands_schema import DocumentCommand  # noqa: E402
from schema.generated.python.schematic_schema import SchematicDocument  # noqa: E402


def _load_json(filename: str) -> dict[str, Any]:
    return json.loads((SCHEMA_TESTS_DIR / filename).read_text(encoding="utf-8"))  # type: ignore[no-any-return]


CONNECTIVITY_CASES = _load_json("connectivity.golden.json")["cases"]
COMMAND_CASES = _load_json("commands.golden.json")["cases"]


@pytest.mark.parametrize("case", CONNECTIVITY_CASES, ids=lambda c: str(c["name"]))
def test_golden_connectivity(case: dict[str, Any]) -> None:
    # Validate document against generated Pydantic v2 schema contract
    SchematicDocument.model_validate(case["document"])

    result = resolve_connectivity(case["document"])
    actual_nets = [n.to_dict() for n in result.nets]
    actual_diags = [{"severity": d.severity, "code": d.code} for d in result.diagnostics]

    assert actual_nets == case["expected"]["nets"]
    assert actual_diags == case["expected"]["diagnostics"]


@pytest.mark.parametrize("case", COMMAND_CASES, ids=lambda c: str(c["name"]))
def test_golden_commands(case: dict[str, Any]) -> None:
    SchematicDocument.model_validate(case["initialDocument"])
    DocumentCommand.model_validate(case["command"])

    if case["expectError"]:
        before = serialize_document(case["initialDocument"])
        with pytest.raises(CommandError):
            apply_command(case["initialDocument"], case["command"])
        assert serialize_document(case["initialDocument"]) == before
        return

    nxt = apply_command(case["initialDocument"], case["command"])
    SchematicDocument.model_validate(nxt)

    a = case["expectedAssertions"]
    sheet = nxt["sheets"][0]

    if "hasLibSymbol" in a:
        assert a["hasLibSymbol"] in nxt["libSymbols"]
    if "component" in a:
        exp_c = a["component"]
        comp = next(c for c in sheet["components"] if c["id"] == exp_c["id"])
        assert comp["ref"] == exp_c["ref"]
        assert comp["at"] == exp_c["at"]
        assert comp["rotation"] == exp_c["rotation"]
        assert comp["mirrorX"] == exp_c["mirrorX"]
        assert comp["mirrorY"] == exp_c["mirrorY"]
        assert comp["properties"]["value"] == exp_c["value"]
        assert comp["excludeFromSim"] == exp_c["excludeFromSim"]
    if "wireCount" in a:
        assert len(sheet["wires"]) == a["wireCount"]
    if "wireFirstPoint" in a:
        assert sheet["wires"][0]["points"][0] == a["wireFirstPoint"]
    if "junctionCount" in a:
        assert len(sheet["junctions"]) == a["junctionCount"]
    if "labelCount" in a:
        assert len(sheet["labels"]) == a["labelCount"]
    if "labelName" in a:
        assert sheet["labels"][0]["name"] == a["labelName"]
    if "labelAt" in a:
        assert sheet["labels"][0]["at"] == a["labelAt"]
