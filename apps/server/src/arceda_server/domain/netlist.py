"""Engine-agnostic NetlistIR and pre-simulation circuit topology validation."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Literal

from .connectivity import ConnectivityResult, resolve_connectivity

RESISTOR_MILLI_RE = re.compile(r"^\s*\d+(?:\.\d+)?\s*[mM]\s*(?:ohm|Ω)?\s*$")


@dataclass(frozen=True, slots=True)
class ValidationIssue:
    severity: Literal["error", "warning"]
    code: str
    message: str
    ref: str | None = None
    net: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "severity": self.severity,
            "code": self.code,
            "message": self.message,
            "ref": self.ref,
            "net": self.net,
        }


@dataclass(frozen=True, slots=True)
class NetlistComponent:
    ref: str
    device_type: str
    pins: dict[str, str]  # keyed by pinNumber -> spiceNode
    pin_order: list[str]
    parameters: dict[str, str] = field(default_factory=dict)
    model_ref: str | None = None


@dataclass(frozen=True, slots=True)
class NetlistIR:
    title: str
    components: list[NetlistComponent]
    connectivity: ConnectivityResult
    directives: list[str]


@dataclass(frozen=True, slots=True)
class NetlistBuildResult:
    netlist: NetlistIR
    issues: list[ValidationIssue]

    @property
    def has_errors(self) -> bool:
        return any(i.severity == "error" for i in self.issues)


def validate_and_build_netlist(
    doc: dict[str, Any],
    sim_config: dict[str, Any] | None = None,
) -> NetlistBuildResult:
    """Resolve connectivity, run Phase 1 pre-sim topology checks, and build NetlistIR."""
    connectivity = resolve_connectivity(doc)
    issues: list[ValidationIssue] = [
        ValidationIssue(severity=d.severity, code=d.code, message=d.message)
        for d in connectivity.diagnostics
    ]

    # Map (ref, pinNumber) -> spiceNode
    pin_to_spice_node: dict[tuple[str, str], str] = {}
    net_names_lower: set[str] = set()
    has_ground = False
    for net in connectivity.nets:
        net_names_lower.add(net.name.lower())
        for alias in net.aliases:
            net_names_lower.add(alias.lower())
        if net.is_ground:
            has_ground = True
        for node in net.nodes:
            pin_to_spice_node[(node.ref, node.pin_number)] = net.spice_node

    if not has_ground:
        issues.append(
            ValidationIssue(
                severity="error",
                code="missing_ground",
                message="Circuit has no reference ground (GND / 0) node.",
            )
        )

    sheet = doc["sheets"][0]
    lib_symbols: dict[str, Any] = doc.get("libSymbols", {})
    seen_refs: set[str] = set()
    ir_components: list[NetlistComponent] = []
    active_refs_upper: set[str] = set()

    for comp in sheet.get("components", []):
        if comp.get("excludeFromSim"):
            continue
        sym = lib_symbols.get(comp["symbol"])
        if sym is None:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="missing_symbol",
                    message=(
                        f"Component {comp['ref']} references missing symbol '{comp['symbol']}'."
                    ),
                    ref=str(comp["ref"]),
                )
            )
            continue
        if sym.get("isPowerSymbol"):
            continue

        ref = str(comp["ref"]).strip()
        ref_upper = ref.upper()
        if ref_upper in seen_refs:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="duplicate_refdes",
                    message=f"Duplicate reference designator: {ref}",
                    ref=ref,
                )
            )
        seen_refs.add(ref_upper)
        active_refs_upper.add(ref_upper)

        sim_defaults = sym.get("simDefaults")
        sim_override = comp.get("simOverride") or {}
        if not sim_defaults:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="missing_sim_binding",
                    message=f"Component {ref} has no SPICE simDefaults binding.",
                    ref=ref,
                )
            )
            continue

        device_type = str(sim_defaults["deviceType"]).upper()
        pin_order = list(sim_override.get("pinOrder") or sim_defaults.get("pinOrder") or [])
        if not pin_order:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="missing_pin_order",
                    message=f"Component {ref} has empty SPICE pinOrder mapping.",
                    ref=ref,
                )
            )
            continue

        pins_map: dict[str, str] = {}
        for pin_num in pin_order:
            spice_node = pin_to_spice_node.get((ref, str(pin_num)))
            if spice_node is None:
                issues.append(
                    ValidationIssue(
                        severity="error",
                        code="unconnected_pin",
                        message=f"Pin {pin_num} of {ref} is not mapped to any net.",
                        ref=ref,
                    )
                )
                spice_node = f"NC_{ref}_{pin_num}"
            pins_map[str(pin_num)] = spice_node

        params: dict[str, str] = {}
        if sim_defaults.get("defaultParams"):
            params.update({str(k): str(v) for k, v in sim_defaults["defaultParams"].items()})
        for k, v in (comp.get("properties") or {}).items():
            if v is not None and str(v).strip() != "":
                params[str(k)] = str(v).strip()
        if sim_override.get("params"):
            params.update({str(k): str(v) for k, v in sim_override["params"].items()})

        # SPICE m vs Meg trap warning for resistors
        if device_type == "R":
            val = params.get("value", "")
            if RESISTOR_MILLI_RE.match(val):
                issues.append(
                    ValidationIssue(
                        severity="warning",
                        code="resistor_milli_warning",
                        message=(
                            f"Resistor {ref} value '{val}' means milli-ohms (1e-3) in SPICE. "
                            "Use 'Meg' for mega-ohms (e.g. 10Meg)."
                        ),
                        ref=ref,
                    )
                )

        model_ref = sim_override.get("modelRef") or sim_defaults.get("defaultModelRef")
        ir_components.append(
            NetlistComponent(
                ref=ref,
                device_type=device_type,
                pins=pins_map,
                pin_order=[str(p) for p in pin_order],
                parameters=params,
                model_ref=str(model_ref) if model_ref else None,
            )
        )

    # Validate probes if simulation config provided
    if sim_config:
        for probe in sim_config.get("probes", []):
            kind = probe.get("kind")
            if kind == "node_voltage":
                net_name = str(probe.get("net", ""))
                if net_name.lower() not in net_names_lower and net_name != "0":
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            code="invalid_probe",
                            message=f"Voltage probe targets unknown net '{net_name}'.",
                            net=net_name,
                        )
                    )
            elif kind == "diff_voltage":
                for field_key in ("netPos", "netNeg"):
                    net_name = str(probe.get(field_key, ""))
                    if net_name.lower() not in net_names_lower and net_name != "0":
                        issues.append(
                            ValidationIssue(
                                severity="error",
                                code="invalid_probe",
                                message=f"Differential probe targets unknown net '{net_name}'.",
                                net=net_name,
                            )
                        )
            elif kind == "branch_current":
                ref_name = str(probe.get("ref", ""))
                if ref_name.upper() not in active_refs_upper:
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            code="invalid_probe",
                            message=(
                                f"Current probe targets unknown or excluded component '{ref_name}'."
                            ),
                            ref=ref_name,
                        )
                    )

    directives: list[str] = [
        str(d["text"]).strip()
        for d in sheet.get("directives", [])
        if d.get("enabled", True) and str(d.get("text", "")).strip()
    ]
    if sim_config:
        for line in sim_config.get("directives", []):
            if str(line).strip():
                directives.append(str(line).strip())

    ir = NetlistIR(
        title=str(doc.get("name", "ArcEDA Circuit")),
        components=sorted(ir_components, key=lambda c: c.ref),
        connectivity=connectivity,
        directives=directives,
    )
    return NetlistBuildResult(netlist=ir, issues=issues)
