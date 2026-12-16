"""Deterministic micrometer-precision schematic connectivity resolver."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

from .geometry import (
    PointUm,
    point_key,
    point_on_segment_um,
    point_strictly_on_segment_um,
    point_to_um,
    transform_pin_to_um,
)


@dataclass(frozen=True, slots=True)
class NetNode:
    ref: str
    pin_number: str

    def to_dict(self) -> dict[str, str]:
        return {"ref": self.ref, "pinNumber": self.pin_number}


@dataclass(frozen=True, slots=True)
class ResolvedNet:
    name: str
    spice_node: str
    is_ground: bool
    aliases: list[str]
    nodes: list[NetNode]

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "spiceNode": self.spice_node,
            "isGround": self.is_ground,
            "aliases": list(self.aliases),
            "nodes": [n.to_dict() for n in self.nodes],
        }


@dataclass(frozen=True, slots=True)
class ConnectivityDiagnostic:
    severity: Literal["error", "warning"]
    code: Literal["power_short", "multi_label_conflict", "implicit_t_without_junction"]
    message: str

    def to_dict(self) -> dict[str, str]:
        return {"severity": self.severity, "code": self.code, "message": self.message}


@dataclass(frozen=True, slots=True)
class ConnectivityResult:
    nets: list[ResolvedNet]
    diagnostics: list[ConnectivityDiagnostic]


class _UnionFind:
    def __init__(self) -> None:
        self._parent: dict[str, str] = {}

    def add(self, key: str) -> None:
        if key not in self._parent:
            self._parent[key] = key

    def find(self, key: str) -> str:
        self.add(key)
        root = key
        while self._parent[root] != root:
            root = self._parent[root]
        cur = key
        while cur != root:
            nxt = self._parent[cur]
            self._parent[cur] = root
            cur = nxt
        return root

    def union(self, a: str, b: str) -> None:
        ra = self.find(a)
        rb = self.find(b)
        if ra != rb:
            if ra < rb:
                self._parent[rb] = ra
            else:
                self._parent[ra] = rb


@dataclass
class _Group:
    nodes: list[NetNode] = field(default_factory=list)
    power_by_lower: dict[str, str] = field(default_factory=dict)
    label_by_lower: dict[str, str] = field(default_factory=dict)


def _is_ground_name(name: str) -> bool:
    upper = name.strip().upper()
    return upper in ("GND", "0")


def resolve_connectivity(doc: dict[str, Any]) -> ConnectivityResult:
    """Resolve electrical nets on the primary sheet deterministically."""
    sheet = doc["sheets"][0]
    lib_symbols: dict[str, Any] = doc.get("libSymbols", {})
    dsu = _UnionFind()

    segments: list[tuple[PointUm, PointUm, str]] = []
    wire_endpoints: list[PointUm] = []

    for wire in sheet.get("wires", []):
        pts = [point_to_um(p) for p in wire["points"]]
        for i, pt in enumerate(pts):
            k = point_key(pt)
            dsu.add(k)
            if i == 0 or i == len(pts) - 1:
                wire_endpoints.append(pt)
            if i > 0:
                prev = pts[i - 1]
                prev_k = point_key(prev)
                dsu.union(prev_k, k)
                segments.append((prev, pt, prev_k))

    junction_keys: set[str] = set()
    for junc in sheet.get("junctions", []):
        pt = point_to_um(junc["at"])
        jk = point_key(pt)
        junction_keys.add(jk)
        dsu.add(jk)
        for seg_a, seg_b, key_a in segments:
            if point_on_segment_um(pt, seg_a, seg_b):
                dsu.union(jk, key_a)

    pin_entries: list[tuple[str, PointUm, str, str]] = []
    power_attachments: list[tuple[str, str]] = []
    power_first_key_by_lower: dict[str, str] = {}

    for comp in sheet.get("components", []):
        sym = lib_symbols.get(comp["symbol"])
        if not sym:
            continue
        comp_unit = int(comp.get("unit", 1))
        for pin in sym.get("pins", []):
            if int(pin.get("unit", 1)) != comp_unit:
                continue
            pt = transform_pin_to_um(
                comp["at"],
                int(comp["rotation"]),
                bool(comp["mirrorX"]),
                bool(comp["mirrorY"]),
                pin["at"],
            )
            pk = point_key(pt)
            dsu.add(pk)
            pin_entries.append((pk, pt, str(comp["ref"]), str(pin["number"])))

            if sym.get("isPowerSymbol") and sym.get("powerNetName"):
                p_name = str(sym["powerNetName"]).strip()
                power_attachments.append((pk, p_name))
                lower = p_name.lower()
                if lower in power_first_key_by_lower:
                    dsu.union(power_first_key_by_lower[lower], pk)
                else:
                    power_first_key_by_lower[lower] = pk

    label_attachments: list[tuple[str, str]] = []
    label_first_key_by_lower: dict[str, str] = {}
    for label in sheet.get("labels", []):
        pt = point_to_um(label["at"])
        lk = point_key(pt)
        dsu.add(lk)
        clean_name = str(label["name"]).strip()
        label_attachments.append((lk, clean_name))
        lower = clean_name.lower()
        if lower in label_first_key_by_lower:
            dsu.union(label_first_key_by_lower[lower], lk)
        else:
            label_first_key_by_lower[lower] = lk

    diagnostics: list[ConnectivityDiagnostic] = []
    warned_t_keys: set[str] = set()
    touch_candidates = [*wire_endpoints, *(entry[1] for entry in pin_entries)]
    for pt in touch_candidates:
        k = point_key(pt)
        if k in junction_keys or k in warned_t_keys:
            continue
        for seg_a, seg_b, _ in segments:
            if point_strictly_on_segment_um(pt, seg_a, seg_b):
                warned_t_keys.add(k)
                diagnostics.append(
                    ConnectivityDiagnostic(
                        severity="warning",
                        code="implicit_t_without_junction",
                        message=(
                            f"Point ({pt.x / 1000}, {pt.y / 1000}) "
                            "touches a wire interior without a junction."
                        ),
                    )
                )
                break

    groups: dict[str, _Group] = {}
    for pk, _pt, ref, pin_num in pin_entries:
        root = dsu.find(pk)
        groups.setdefault(root, _Group()).nodes.append(NetNode(ref=ref, pin_number=pin_num))

    for pk, p_name in power_attachments:
        root = dsu.find(pk)
        g = groups.setdefault(root, _Group())
        lower = p_name.lower()
        prev_power = g.power_by_lower.get(lower)
        if prev_power is None or p_name < prev_power:
            g.power_by_lower[lower] = p_name

    for lk, l_name in label_attachments:
        root = dsu.find(lk)
        g = groups.setdefault(root, _Group())
        lower = l_name.lower()
        prev_label = g.label_by_lower.get(lower)
        if prev_label is None or l_name < prev_label:
            g.label_by_lower[lower] = l_name

    named_nets: list[ResolvedNet] = []
    anonymous_groups: list[tuple[str, list[NetNode]]] = []

    for g in groups.values():
        if not g.nodes:
            continue
        sorted_nodes = sorted(g.nodes, key=lambda n: (n.ref, n.pin_number))
        power_names = sorted(g.power_by_lower.values())
        label_names = sorted(g.label_by_lower.values())

        if power_names:
            if len(power_names) > 1:
                diagnostics.append(
                    ConnectivityDiagnostic(
                        severity="error",
                        code="power_short",
                        message=f"Power symbols shorted together: {', '.join(power_names)}.",
                    )
                )
            canonical = power_names[0]
            aliases = power_names[1:]
            ground = any(_is_ground_name(n) for n in power_names)
            named_nets.append(
                ResolvedNet(
                    name=canonical,
                    spice_node="0" if ground else canonical,
                    is_ground=ground,
                    aliases=aliases,
                    nodes=sorted_nodes,
                )
            )
        elif label_names:
            if len(label_names) > 1:
                diagnostics.append(
                    ConnectivityDiagnostic(
                        severity="warning",
                        code="multi_label_conflict",
                        message=(
                            f"Multiple net labels attached to the same net: "
                            f"{', '.join(label_names)}."
                        ),
                    )
                )
            canonical = label_names[0]
            aliases = label_names[1:]
            ground = any(_is_ground_name(n) for n in label_names)
            named_nets.append(
                ResolvedNet(
                    name=canonical,
                    spice_node="0" if ground else canonical,
                    is_ground=ground,
                    aliases=aliases,
                    nodes=sorted_nodes,
                )
            )
        else:
            sort_key = "|".join(f"{n.ref}:{n.pin_number}" for n in sorted_nodes)
            anonymous_groups.append((sort_key, sorted_nodes))

    anonymous_groups.sort(key=lambda item: item[0])
    anonymous_nets = [
        ResolvedNet(
            name=f"N${idx + 1}",
            spice_node=f"N${idx + 1}",
            is_ground=False,
            aliases=[],
            nodes=nodes,
        )
        for idx, (_key, nodes) in enumerate(anonymous_groups)
    ]

    nets = sorted([*named_nets, *anonymous_nets], key=lambda n: n.name)
    diagnostics.sort(key=lambda d: (d.severity, d.code, d.message))
    return ConnectivityResult(nets=nets, diagnostics=diagnostics)
