/* eslint-disable */
/**
 * AUTO-GENERATED from schema/documents/*.schema.json.
 * DO NOT EDIT MANUALLY. Run `pnpm codegen` to regenerate.
 */

/**
 * Shared atomic document command contract executed identically in TypeScript and Python.
 */
export type DocumentCommand = AtomicCommand | BatchCommand;
export type AtomicCommand =
  | PlaceComponentCommand
  | MoveElementsCommand
  | RotateComponentsCommand
  | MirrorComponentsCommand
  | DeleteElementsCommand
  | UpdateComponentPropertiesCommand
  | UpdateComponentSimCommand
  | UpdateLabelCommand
  | SetDirectivesCommand
  | AddWireCommand
  | AddJunctionCommand
  | AddLabelCommand;
/**
 * Clockwise rotation in degrees.
 */
export type RotationDeg = 0 | 90 | 180 | 270;
export type ElectricalType =
  | "input"
  | "output"
  | "bidirectional"
  | "tri_state"
  | "passive"
  | "power_in"
  | "power_out"
  | "open_collector"
  | "open_emitter"
  | "unspecified"
  | "no_connect";
/**
 * This interface was referenced by `SymbolDefinition`'s JSON-Schema
 * via the `definition` "GraphicPrimitive".
 */
export type GraphicPrimitive =
  PolylineGraphic | RectGraphic | CircleGraphic | ArcGraphic | TextGraphic;
/**
 * Clockwise rotation in degrees.
 */
export type RotationDeg1 = 0 | 90 | 180 | 270;

export interface PlaceComponentCommand {
  op: "place_component";
  sheetId: string;
  component: ComponentInstance;
  symbolSnapshot?: SymbolDefinition | null;
}
export interface ComponentInstance {
  id: string;
  symbol: string;
  unit: number;
  ref: string;
  at: Point;
  rotation: RotationDeg;
  mirrorX: boolean;
  mirrorY: boolean;
  properties: PropertyMap;
  excludeFromSim?: boolean;
  excludeFromBom?: boolean;
  simOverride?: SimOverride | null;
}
/**
 * 2D coordinate in millimeters (mm), X right, Y down. Precision recommended to 0.001 mm (1 um).
 */
export interface Point {
  x: number;
  y: number;
}
export interface PropertyMap {
  [k: string]: string;
}
export interface SimOverride {
  modelRef?: string | null;
  pinOrder?: string[] | null;
  params?: PropertyMap | null;
}
/**
 * Schematic symbol definition stored in libraries and embedded as snapshots in schematic documents.
 */
export interface SymbolDefinition {
  id: string;
  name: string;
  sourceLibraryId?: string | null;
  sourceVersion: string;
  source?: string | null;
  license?: string | null;
  referencePrefix: string;
  isPowerSymbol?: boolean;
  powerNetName?: string | null;
  unitCount?: number;
  pins: SymbolPin[];
  /**
   * Default ANSI symbol graphics primitives.
   */
  graphics: GraphicPrimitive[];
  /**
   * Optional IEC symbol graphics variant. Must share identical pin coordinates with ANSI.
   */
  graphicsIec?: GraphicPrimitive[] | null;
  simDefaults?: SimDefaults | null;
}
/**
 * This interface was referenced by `SymbolDefinition`'s JSON-Schema
 * via the `definition` "SymbolPin".
 */
export interface SymbolPin {
  number: string;
  name: string;
  at: Point;
  orientation: RotationDeg;
  length: number;
  electricalType: ElectricalType;
  unit?: number;
}
/**
 * This interface was referenced by `SymbolDefinition`'s JSON-Schema
 * via the `definition` "PolylineGraphic".
 */
export interface PolylineGraphic {
  kind: "polyline";
  /**
   * @minItems 2
   */
  points: [Point, Point, ...Point[]];
  strokeWidth?: number;
  fill?: boolean;
}
/**
 * This interface was referenced by `SymbolDefinition`'s JSON-Schema
 * via the `definition` "RectGraphic".
 */
export interface RectGraphic {
  kind: "rect";
  x: number;
  y: number;
  width: number;
  height: number;
  strokeWidth?: number;
  fill?: boolean;
}
/**
 * This interface was referenced by `SymbolDefinition`'s JSON-Schema
 * via the `definition` "CircleGraphic".
 */
export interface CircleGraphic {
  kind: "circle";
  center: Point;
  radius: number;
  strokeWidth?: number;
  fill?: boolean;
}
/**
 * This interface was referenced by `SymbolDefinition`'s JSON-Schema
 * via the `definition` "ArcGraphic".
 */
export interface ArcGraphic {
  kind: "arc";
  center: Point;
  radius: number;
  startAngle: number;
  endAngle: number;
  strokeWidth?: number;
}
/**
 * This interface was referenced by `SymbolDefinition`'s JSON-Schema
 * via the `definition` "TextGraphic".
 */
export interface TextGraphic {
  kind: "text";
  at: Point;
  text: string;
  size?: number;
}
/**
 * This interface was referenced by `SymbolDefinition`'s JSON-Schema
 * via the `definition` "SimDefaults".
 */
export interface SimDefaults {
  deviceType: string;
  pinOrder: string[];
  defaultModelRef?: string | null;
  defaultParams?: PropertyMap;
}
export interface MoveElementsCommand {
  op: "move_elements";
  sheetId: string;
  /**
   * @minItems 1
   */
  elementIds: [string, ...string[]];
  dx: number;
  dy: number;
}
export interface RotateComponentsCommand {
  op: "rotate_components";
  sheetId: string;
  /**
   * @minItems 1
   */
  componentIds: [string, ...string[]];
  deltaDeg: RotationDeg;
}
export interface MirrorComponentsCommand {
  op: "mirror_components";
  sheetId: string;
  /**
   * @minItems 1
   */
  componentIds: [string, ...string[]];
  axis: "x" | "y";
}
export interface DeleteElementsCommand {
  op: "delete_elements";
  sheetId: string;
  /**
   * @minItems 1
   */
  elementIds: [string, ...string[]];
}
export interface UpdateComponentPropertiesCommand {
  op: "update_component_properties";
  sheetId: string;
  componentId: string;
  ref?: string | null;
  properties?: PropertyMap | null;
  excludeFromSim?: boolean | null;
  excludeFromBom?: boolean | null;
}
export interface UpdateComponentSimCommand {
  op: "update_component_sim";
  sheetId: string;
  componentId: string;
  simOverride: SimOverride | null;
}
export interface UpdateLabelCommand {
  op: "update_label";
  sheetId: string;
  labelId: string;
  name?: string | null;
  at?: Point | null;
  rotation?: RotationDeg | null;
}
export interface SetDirectivesCommand {
  op: "set_directives";
  sheetId: string;
  directives: SpiceDirective[];
}
export interface SpiceDirective {
  id: string;
  text: string;
  at: Point;
  enabled?: boolean;
}
export interface AddWireCommand {
  op: "add_wire";
  sheetId: string;
  wire: Wire;
}
export interface Wire {
  id: string;
  /**
   * @minItems 2
   */
  points: [Point, Point, ...Point[]];
}
export interface AddJunctionCommand {
  op: "add_junction";
  sheetId: string;
  junction: Junction;
}
export interface Junction {
  id: string;
  at: Point;
}
export interface AddLabelCommand {
  op: "add_label";
  sheetId: string;
  label: NetLabel;
}
export interface NetLabel {
  id: string;
  name: string;
  at: Point;
  rotation?: RotationDeg1;
}
export interface BatchCommand {
  op: "batch";
  /**
   * @minItems 1
   */
  commands: [AtomicCommand, ...AtomicCommand[]];
}
