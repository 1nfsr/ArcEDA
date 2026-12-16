import fs from "node:fs";
import path from "node:path";
import { compileFromFile } from "json-schema-to-typescript";

const rootDir = path.resolve(import.meta.dirname, "..");
const docsDir = path.join(rootDir, "schema", "documents");
const outDir = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(rootDir, "schema", "generated", "ts");

fs.mkdirSync(outDir, { recursive: true });

const schemas = [
  { file: "common.schema.json", out: "common.ts" },
  { file: "symbol.schema.json", out: "symbol.ts" },
  { file: "schematic.schema.json", out: "schematic.ts" },
  { file: "commands.schema.json", out: "commands.ts" },
  { file: "simulation-config.schema.json", out: "simulation-config.ts" },
];

const bannerComment =
  "/* eslint-disable */\n/**\n * AUTO-GENERATED from schema/documents/*.schema.json.\n * DO NOT EDIT MANUALLY. Run `pnpm codegen` to regenerate.\n */";

for (const { file, out } of schemas) {
  const inputPath = path.join(docsDir, file);
  const ts = await compileFromFile(inputPath, {
    cwd: docsDir,
    bannerComment,
    additionalProperties: false,
    strictIndexSignatures: false,
    unreachableDefinitions: true,
    style: {
      semi: true,
      singleQuote: false,
      trailingComma: "all",
      printWidth: 100,
    },
  });
  fs.writeFileSync(path.join(outDir, out), ts, "utf-8");
}

const indexContent = `${bannerComment}
export type * as CommonSchema from "./common.js";
export type * as SymbolSchema from "./symbol.js";
export type * as SchematicSchema from "./schematic.js";
export type * as CommandsSchema from "./commands.js";
export type * as SimulationConfigSchema from "./simulation-config.js";

export type {
  Point,
  RotationDeg,
  LengthUnit,
  SymbolStyle,
  ElectricalType,
  PropertyMap,
} from "./common.js";
export type {
  SymbolDefinition,
  SymbolPin,
  GraphicPrimitive,
  PolylineGraphic,
  RectGraphic,
  CircleGraphic,
  ArcGraphic,
  TextGraphic,
  SimDefaults,
} from "./symbol.js";
export type {
  SchematicDocument,
  SchematicSheet,
  ComponentInstance,
  SimOverride,
  Wire,
  NetLabel,
  Junction,
  SpiceDirective,
} from "./schematic.js";
export type {
  DocumentCommand,
  AtomicCommand,
  BatchCommand,
  PlaceComponentCommand,
  MoveElementsCommand,
  RotateComponentsCommand,
  MirrorComponentsCommand,
  DeleteElementsCommand,
  UpdateComponentPropertiesCommand,
  UpdateComponentSimCommand,
  UpdateLabelCommand,
  SetDirectivesCommand,
  AddWireCommand,
  AddJunctionCommand,
  AddLabelCommand,
} from "./commands.js";
export type {
  SimulationConfigDocument,
  AnalysisConfig,
  OpAnalysis,
  DcAnalysis,
  AcAnalysis,
  TranAnalysis,
  ProbeSpec,
  NodeVoltageProbe,
  DiffVoltageProbe,
  BranchCurrentProbe,
} from "./simulation-config.js";
`;

fs.writeFileSync(path.join(outDir, "index.ts"), indexContent, "utf-8");
console.log(`Generated TypeScript schemas in ${outDir}`);
