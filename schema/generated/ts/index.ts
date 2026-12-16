/* eslint-disable */
/**
 * AUTO-GENERATED from schema/documents/*.schema.json.
 * DO NOT EDIT MANUALLY. Run `pnpm codegen` to regenerate.
 */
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
