"""SPICE3 binary & ASCII raw output parser and structured ngspice error diagnostics."""

from __future__ import annotations

import re
import struct
from pathlib import Path
from typing import Any

from arceda_server.domain.waveform import WaveformColumn, WaveformDataset
from arceda_server.plugins.contracts import StructuredErrorHint

SAVE_CURRENTS_RE = re.compile(r"^@([a-zA-Z0-9_]+)\[([a-zA-Z0-9_]+)\]$")


def _normalize_vector_name(raw_name: str, var_type: str) -> tuple[str, str, str]:
    """Map ngspice vector names to clean canonical labels + (unit, kind)."""
    lower = raw_name.strip().lower()
    vtype = var_type.strip().lower()

    if lower in ("time", "frequency", "v-sweep", "i-sweep"):
        unit = "s" if lower == "time" else ("Hz" if lower == "frequency" else "V")
        kind = "time" if lower == "time" else ("frequency" if lower == "frequency" else "sweep")
        return raw_name.strip(), unit, kind

    if lower.startswith("v(") and lower.endswith(")"):
        node = raw_name.strip()[2:-1].upper()
        return f"V({node})", "V", "voltage"

    if lower.startswith("i(") and lower.endswith(")"):
        inner = raw_name.strip()[2:-1]
        m_inner = SAVE_CURRENTS_RE.match(inner)
        if m_inner:
            dev = m_inner.group(1).upper()
            prop = m_inner.group(2).lower()
            if prop == "i":
                return f"I({dev})", "A", "current"
            return f"I({dev}.{prop})", "A", "current"
        return f"I({inner.upper()})", "A", "current"

    m = SAVE_CURRENTS_RE.match(raw_name.strip())
    if m:
        dev = m.group(1).upper()
        prop = m.group(2).lower()
        if prop == "i":
            return f"I({dev})", "A", "current"
        return f"I({dev}.{prop})", "A", "current"

    if "voltage" in vtype:
        return f"V({raw_name.strip().upper()})", "V", "voltage"
    if "current" in vtype:
        return f"I({raw_name.strip().upper()})", "A", "current"
    return raw_name.strip(), "", "other"


def parse_spice_raw_file(
    raw_path: Path,
    analysis_type: str,
    engine_id: str,
    engine_version: str,
) -> WaveformDataset:
    """Parse an ngspice SPICE3 binary or ASCII .raw file into a unified WaveformDataset."""
    data = raw_path.read_bytes()

    binary_marker = b"\nBinary:\n"
    ascii_marker = b"\nValues:\n"
    is_binary = True
    marker_idx = data.find(binary_marker)
    if marker_idx != -1:
        header_bytes = data[:marker_idx]
        body_bytes = data[marker_idx + len(binary_marker) :]
    else:
        is_binary = False
        marker_idx = data.find(ascii_marker)
        if marker_idx == -1:
            raise ValueError("Invalid SPICE raw file: missing Binary:/Values: section.")
        header_bytes = data[:marker_idx]
        body_bytes = data[marker_idx + len(ascii_marker) :]

    header_lines = header_bytes.decode("utf-8", errors="replace").splitlines()
    flags = ""
    num_vars = 0
    num_points = 0
    variables: list[tuple[str, str]] = []
    in_vars = False

    for line in header_lines:
        if in_vars:
            parts = line.strip().split()
            if len(parts) >= 3 and parts[0].isdigit():
                variables.append((parts[1], parts[2]))
            continue
        if line.startswith("Flags:"):
            flags = line.split(":", 1)[1].strip().lower()
        elif line.startswith("No. Variables:"):
            num_vars = int(line.split(":", 1)[1].strip())
        elif line.startswith("No. Points:"):
            num_points = int(line.split(":", 1)[1].strip())
        elif line.startswith("Variables:"):
            in_vars = True

    is_complex = "complex" in flags
    if len(variables) != num_vars:
        raise ValueError(f"Header variable count mismatch: {len(variables)} != {num_vars}")

    reals: list[list[float]] = [[] for _ in range(num_vars)]
    imags: list[list[float]] | None = [[] for _ in range(num_vars)] if is_complex else None

    if is_binary:
        if is_complex:
            stride = num_vars * 16
            fmt = f"<{num_vars * 2}d"
            for pt in range(num_points):
                chunk = body_bytes[pt * stride : (pt + 1) * stride]
                vals = struct.unpack(fmt, chunk)
                for v_idx in range(num_vars):
                    reals[v_idx].append(vals[2 * v_idx])
                    assert imags is not None
                    imags[v_idx].append(vals[2 * v_idx + 1])
        else:
            stride = num_vars * 8
            fmt = f"<{num_vars}d"
            for pt in range(num_points):
                chunk = body_bytes[pt * stride : (pt + 1) * stride]
                vals = struct.unpack(fmt, chunk)
                for v_idx in range(num_vars):
                    reals[v_idx].append(vals[v_idx])
    else:
        tokens = body_bytes.decode("utf-8", errors="replace").split()
        cursor = 0
        for _ in range(num_points):
            cursor += 1  # point index
            for v_idx in range(num_vars):
                tok = tokens[cursor]
                cursor += 1
                if is_complex and "," in tok:
                    r_s, i_s = tok.split(",", 1)
                    reals[v_idx].append(float(r_s))
                    assert imags is not None
                    imags[v_idx].append(float(i_s))
                else:
                    reals[v_idx].append(float(tok))

    a_type = analysis_type.lower()
    if a_type == "op":
        x_name, x_unit, x_vals = "point", "", [0.0]
        start_col = 0
    else:
        x_raw_name, x_raw_type = variables[0]
        x_name, x_unit, _ = _normalize_vector_name(x_raw_name, x_raw_type)
        x_vals = reals[0]
        start_col = 1

    columns: list[WaveformColumn] = []
    op_summary: dict[str, float] = {}
    seen_names: set[str] = set()

    for idx in range(start_col, num_vars):
        raw_name, raw_type = variables[idx]
        norm_name, unit, kind = _normalize_vector_name(raw_name, raw_type)
        if norm_name in seen_names:
            continue
        seen_names.add(norm_name)
        col_imag = imags[idx] if (imags is not None and a_type == "ac") else None
        columns.append(
            WaveformColumn(
                name=norm_name,
                unit=unit,
                kind=kind,
                real=reals[idx],
                imag=col_imag,
            )
        )
        if a_type == "op" and reals[idx]:
            op_summary[norm_name] = reals[idx][0]

    return WaveformDataset(
        analysis_type=a_type,
        engine=engine_id,
        engine_version=engine_version,
        x_name=x_name,
        x_unit=x_unit,
        x_values=x_vals,
        columns=columns,
        op_summary=op_summary,
    )


def parse_ngspice_error_hints(stdout: str, stderr: str) -> list[StructuredErrorHint]:
    """Extract actionable engineer-facing error hints from ngspice logs."""
    combined = f"{stdout}\n{stderr}".lower()
    hints: list[StructuredErrorHint] = []

    if "singular matrix" in combined:
        hints.append(
            StructuredErrorHint(
                code="singular_matrix",
                message="Singular circuit matrix detected by ngspice.",
                suggestion=(
                    "Check for floating nodes (e.g., capacitors in series without DC path to GND), "
                    "parallel ideal voltage sources, or inductor loops."
                ),
            )
        )
    if "timestep too small" in combined:
        hints.append(
            StructuredErrorHint(
                code="timestep_too_small",
                message="Transient convergence failed (timestep too small).",
                suggestion=(
                    "Try adding a SPICE Directive like `.options method=gear reltol=1e-3` "
                    "or specifying initial conditions / smaller rise times."
                ),
            )
        )
    if "unable to find definition of model" in combined or "unknown subckt" in combined:
        hints.append(
            StructuredErrorHint(
                code="undefined_model",
                message="Referenced SPICE .model or .subckt was not found.",
                suggestion=(
                    "Verify the component's model name or include the .model/.subckt "
                    "definition via SPICE Directives."
                ),
            )
        )
    if "no such node" in combined or "check node" in combined:
        hints.append(
            StructuredErrorHint(
                code="floating_node",
                message="ngspice reported an unconnected or invalid circuit node.",
                suggestion="Ensure all pins are properly wired and every circuit has a GND symbol.",
            )
        )
    return hints


def parse_engine_result(
    workdir: Path,
    config: dict[str, Any],
    engine_id: str,
    engine_version: str,
) -> WaveformDataset:
    raw_path = workdir / "output.raw"
    if not raw_path.is_file():
        raise FileNotFoundError("ngspice did not produce output.raw.")
    analysis_type = str(config["analysis"]["type"]).lower()
    return parse_spice_raw_file(
        raw_path=raw_path,
        analysis_type=analysis_type,
        engine_id=engine_id,
        engine_version=engine_version,
    )
