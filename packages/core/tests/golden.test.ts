import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { DocumentCommand, SchematicDocument } from "@arceda/schema";
import { CommandError, applyCommand, resolveConnectivity, serializeDocument } from "../src/index.js";

const schemaTestsDir = path.resolve(import.meta.dirname, "../../../schema/tests");

interface ConnectivityGoldenFile {
  cases: Array<{
    name: string;
    document: SchematicDocument;
    expected: {
      nets: Array<{
        name: string;
        spiceNode: string;
        isGround: boolean;
        aliases: string[];
        nodes: Array<{ ref: string; pinNumber: string }>;
      }>;
      diagnostics: Array<{ severity: string; code: string }>;
    };
  }>;
}

interface CommandsGoldenFile {
  cases: Array<{
    name: string;
    initialDocument: SchematicDocument;
    command: DocumentCommand;
    expectError: boolean;
    expectedAssertions?: {
      hasLibSymbol?: string;
      component?: {
        id: string;
        ref: string;
        at: { x: number; y: number };
        rotation: number;
        mirrorX: boolean;
        mirrorY: boolean;
        value: string;
        excludeFromSim: boolean;
      };
      wireCount?: number;
      wireFirstPoint?: { x: number; y: number };
      junctionCount?: number;
      labelCount?: number;
      labelName?: string;
      labelAt?: { x: number; y: number };
    };
  }>;
}

describe("golden connectivity contract (TS)", () => {
  const golden: ConnectivityGoldenFile = JSON.parse(
    fs.readFileSync(path.join(schemaTestsDir, "connectivity.golden.json"), "utf-8"),
  );

  for (const tc of golden.cases) {
    it(tc.name, () => {
      const result = resolveConnectivity(tc.document);
      expect(result.nets).toEqual(tc.expected.nets);
      expect(result.diagnostics.map((d) => ({ severity: d.severity, code: d.code }))).toEqual(
        tc.expected.diagnostics,
      );
    });
  }
});

describe("golden commands contract (TS)", () => {
  const golden: CommandsGoldenFile = JSON.parse(
    fs.readFileSync(path.join(schemaTestsDir, "commands.golden.json"), "utf-8"),
  );

  for (const tc of golden.cases) {
    it(tc.name, () => {
      if (tc.expectError) {
        const before = serializeDocument(tc.initialDocument);
        expect(() => applyCommand(tc.initialDocument, tc.command)).toThrow(CommandError);
        expect(serializeDocument(tc.initialDocument)).toBe(before);
        return;
      }

      const next = applyCommand(tc.initialDocument, tc.command);
      const a = tc.expectedAssertions!;
      const sheet = next.sheets[0];

      if (a.hasLibSymbol) {
        expect(next.libSymbols[a.hasLibSymbol]).toBeDefined();
      }
      if (a.component) {
        const comp = sheet.components.find((c) => c.id === a.component!.id);
        expect(comp).toBeDefined();
        expect(comp!.ref).toBe(a.component.ref);
        expect(comp!.at).toEqual(a.component.at);
        expect(comp!.rotation).toBe(a.component.rotation);
        expect(comp!.mirrorX).toBe(a.component.mirrorX);
        expect(comp!.mirrorY).toBe(a.component.mirrorY);
        expect(comp!.properties["value"]).toBe(a.component.value);
        expect(comp!.excludeFromSim).toBe(a.component.excludeFromSim);
      }
      if (a.wireCount !== undefined) {
        expect(sheet.wires.length).toBe(a.wireCount);
      }
      if (a.wireFirstPoint) {
        expect(sheet.wires[0]?.points[0]).toEqual(a.wireFirstPoint);
      }
      if (a.junctionCount !== undefined) {
        expect(sheet.junctions.length).toBe(a.junctionCount);
      }
      if (a.labelCount !== undefined) {
        expect(sheet.labels.length).toBe(a.labelCount);
      }
      if (a.labelName !== undefined) {
        expect(sheet.labels[0]?.name).toBe(a.labelName);
      }
      if (a.labelAt) {
        expect(sheet.labels[0]?.at).toEqual(a.labelAt);
      }
    });
  }
});
