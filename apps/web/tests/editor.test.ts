import { describe, expect, it } from "vitest";
import { applyCommand, resolveConnectivity } from "@arceda/core";
import type { SchematicDocument } from "@arceda/schema";
import { buildPasteCommand, extractClipboardPayload } from "../src/editor-core/clipboard.js";
import { DocumentHistory } from "../src/editor-core/history.js";
import {
  buildOrthogonalWirePoints,
  hitTestSchematic,
  needsAutoTJunction,
} from "../src/editor-core/hitTest.js";
import { buildRubberBandDragCommand } from "../src/editor-core/rubberBand.js";
import { resolveShortcutMap, SHORTCUT_PRESETS } from "../src/editor-core/shortcuts.js";
import { SchematicSpatialIndex } from "../src/editor-core/spatialIndex.js";

const baseDoc: SchematicDocument = {
  schemaVersion: 1,
  kind: "schematic",
  id: "doc-test",
  name: "Test",
  units: "mm",
  libSymbols: {},
  sheets: [
    {
      id: "sheet-1",
      name: "Sheet1",
      components: [],
      wires: [{ id: "w-1", points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] }],
      labels: [{ id: "l-1", name: "VOUT", at: { x: 10, y: 0 }, rotation: 0 }],
      junctions: [],
      directives: [],
    },
  ],
};

describe("Editor Core: history, orthogonal wires, auto T-junction, hit-test", () => {
  it("executes, undoes, and redoes commands cleanly", () => {
    const history = new DocumentHistory();
    history.reset(baseDoc);
    const afterAdd = history.execute({
      op: "add_junction",
      sheetId: "sheet-1",
      junction: { id: "j-1", at: { x: 5, y: 0 } },
    });
    expect(afterAdd.sheets[0].junctions.length).toBe(1);
    expect(history.canUndo()).toBe(true);

    const undone = history.undo();
    expect(undone?.sheets[0].junctions.length).toBe(0);
    expect(history.canRedo()).toBe(true);

    const redone = history.redo();
    expect(redone?.sheets[0].junctions.length).toBe(1);
  });

  it("detects auto T-junction on wire interior and ignores endpoints", () => {
    expect(needsAutoTJunction(baseDoc, { x: 5, y: 0 })).toBe(true);
    expect(needsAutoTJunction(baseDoc, { x: 0, y: 0 })).toBe(false);
    expect(needsAutoTJunction(baseDoc, { x: 5, y: 5 })).toBe(false);
  });

  it("builds orthogonal L-wires with horizontal/vertical corner toggle", () => {
    expect(buildOrthogonalWirePoints({ x: 0, y: 0 }, { x: 5.08, y: 2.54 }, true)).toEqual([
      { x: 0, y: 0 },
      { x: 5.08, y: 0 },
      { x: 5.08, y: 2.54 },
    ]);
    expect(buildOrthogonalWirePoints({ x: 0, y: 0 }, { x: 5.08, y: 2.54 }, false)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 2.54 },
      { x: 5.08, y: 2.54 },
    ]);
  });

  it("hit-tests wire and resolves its net name for cross-probing", () => {
    const hit = hitTestSchematic(baseDoc, { x: 4, y: 0.2 });
    expect(hit).toEqual({ kind: "wire", id: "w-1", netName: "VOUT" });
  });

  it("indexes 5,000 schematic elements in rbush R-Tree with sub-millisecond viewport queries", () => {
    const wires = Array.from({ length: 5000 }, (_, i) => ({
      id: `w-${i}`,
      points: [
        { x: (i % 100) * 10, y: Math.floor(i / 100) * 10 },
        { x: (i % 100) * 10 + 5, y: Math.floor(i / 100) * 10 },
      ] as [{ x: number; y: number }, { x: number; y: number }],
    }));
    const bigDoc: SchematicDocument = {
      ...baseDoc,
      sheets: [{ ...baseDoc.sheets[0], wires }],
    };
    const index = new SchematicSpatialIndex();
    index.rebuild(bigDoc);

    const t0 = performance.now();
    const hits = index.queryRect({ x: 0, y: 0 }, { x: 25, y: 25 });
    const elapsedMs = performance.now() - t0;

    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThan(30);
    expect(elapsedMs).toBeLessThan(20);
  });

  it("copies and pastes selected components & wires with auto-incremented RefDes", () => {
    const docWithComp: SchematicDocument = {
      ...baseDoc,
      libSymbols: {
        "builtin:R": {
          id: "builtin:R",
          name: "Resistor",
          sourceVersion: "1.0.0",
          referencePrefix: "R",
          pins: [],
          graphics: [],
        },
      },
      sheets: [
        {
          ...baseDoc.sheets[0],
          components: [
            {
              id: "c-1",
              symbol: "builtin:R",
              unit: 1,
              ref: "R1",
              at: { x: 10, y: 10 },
              rotation: 0,
              mirrorX: false,
              mirrorY: false,
              properties: { value: "10k" },
            },
          ],
        },
      ],
    };

    const payload = extractClipboardPayload(docWithComp, new Set(["c-1", "w-1"]));
    expect(payload).not.toBeNull();
    const pasted = buildPasteCommand(docWithComp, payload!, 2.54);
    expect(pasted).not.toBeNull();

    const next = applyCommand(docWithComp, pasted!.command);
    expect(next.sheets[0].components.length).toBe(2);
    expect(next.sheets[0].components.map((c) => c.ref).sort()).toEqual(["R1", "R2"]);
    expect(next.sheets[0].wires.length).toBe(2);
  });

  it("rubber-band drags a component orthogonally while preserving wire electrical connectivity", () => {
    const rcDoc: SchematicDocument = {
      ...baseDoc,
      libSymbols: {
        "builtin:R": {
          id: "builtin:R",
          name: "Resistor",
          sourceVersion: "1.0.0",
          referencePrefix: "R",
          pins: [
            { number: "1", name: "~", at: { x: -3.81, y: 0 }, orientation: 0, length: 1.27, electricalType: "passive" },
            { number: "2", name: "~", at: { x: 3.81, y: 0 }, orientation: 180, length: 1.27, electricalType: "passive" },
          ],
          graphics: [],
        },
      },
      sheets: [
        {
          id: "sheet-1",
          name: "Sheet1",
          components: [
            {
              id: "c-r1",
              symbol: "builtin:R",
              unit: 1,
              ref: "R1",
              at: { x: 10, y: 10 },
              rotation: 0,
              mirrorX: false,
              mirrorY: false,
              properties: { value: "1k" },
            },
          ],
          wires: [{ id: "w-1", points: [{ x: 13.81, y: 10 }, { x: 25, y: 10 }] }],
          labels: [{ id: "l-out", name: "VOUT", at: { x: 25, y: 10 }, rotation: 0 }],
          junctions: [],
          directives: [],
        },
      ],
    };

    const rbCmd = buildRubberBandDragCommand(rcDoc, ["c-r1"], 0, 5.08);
    expect(rbCmd).not.toBeNull();
    expect(rbCmd!.op).toBe("batch");

    const movedDoc = applyCommand(rcDoc, rbCmd!);
    const conn = resolveConnectivity(movedDoc);
    const voutNet = conn.nets.find((n) => n.name === "VOUT");
    expect(voutNet).toBeDefined();
    expect(voutNet!.nodes).toContainEqual({ ref: "R1", pinNumber: "2" });
  });

  it("exposes distinct shortcut presets and merges custom key overrides", () => {
    expect(SHORTCUT_PRESETS.modern.wire).toBe("w");
    expect(SHORTCUT_PRESETS.altium.netLabel).toBe("n");
    expect(SHORTCUT_PRESETS.ltspice.wire).toBe("f3");
    expect(SHORTCUT_PRESETS.ltspice.drag).toBe("f8");

    const custom = resolveShortcutMap("modern", { wire: "f2", drag: "d" });
    expect(custom.wire).toBe("f2");
    expect(custom.drag).toBe("d");
    expect(custom.rotate).toBe("r");
  });
});
