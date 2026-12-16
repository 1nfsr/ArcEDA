"""ArcEDA Built-in Analog Library plugin (arceda.library-builtin)."""

from __future__ import annotations

import copy
from typing import Any

from arceda_server.plugins.contracts import ExampleCircuitSpec, LibraryItemSpec

from .examples import build_example_circuits
from .models import BUILTIN_SPICE_MODELS
from .symbols import BUILTIN_SYMBOLS


class BuiltinLibraryProvider:
    id = "arceda.library-builtin"
    name = "ArcEDA Built-in Analog Library"

    def list_items(self) -> list[LibraryItemSpec]:
        items: list[LibraryItemSpec] = []
        for sym_id, (category, desc, sym_def) in BUILTIN_SYMBOLS.items():
            items.append(
                LibraryItemSpec(
                    id=sym_id,
                    library_id=self.id,
                    kind="symbol",
                    category=category,
                    name=str(sym_def["name"]),
                    description=desc,
                    data=copy.deepcopy(sym_def),
                )
            )
        return items

    def get_spice_models(self) -> dict[str, str]:
        return dict(BUILTIN_SPICE_MODELS)

    def list_examples(self) -> list[ExampleCircuitSpec]:
        return [
            ExampleCircuitSpec(
                id=ex["id"],
                name=ex["name"],
                description=ex["description"],
                schematic=ex["schematic"],
                simulation_configs=ex["simulationConfigs"],
            )
            for ex in build_example_circuits()
        ]


def register(ctx: Any) -> None:
    ctx.register_library_provider(BuiltinLibraryProvider())
