"""KiCad `.kicad_sym` and custom SPICE model importer plugin (`arceda.library-kicad`)."""

from __future__ import annotations

from typing import Any

from .importer import parse_kicad_sym_library, parse_spice_models


class KicadAndSpiceImporter:
    id = "arceda.library-kicad"
    supported_formats = {"kicad_sym", "spice_model"}

    def parse(self, content: str, format_name: str, **options: Any) -> list[dict[str, Any]]:
        fmt = format_name.strip().lower()
        if fmt == "kicad_sym":
            return parse_kicad_sym_library(
                content=content,
                library_name=str(options.get("library_name", "KiCad")),
                source=str(options.get("source", "KiCad .kicad_sym import")),
                license_name=str(options.get("license", "CC-BY-SA-4.0")),
                default_sim_binding=options.get("sim_defaults"),
            )
        if fmt == "spice_model":
            return parse_spice_models(content)
        raise ValueError(f"Unsupported import format: {format_name}")


def register(ctx: Any) -> None:
    ctx.register_importer(KicadAndSpiceImporter())
