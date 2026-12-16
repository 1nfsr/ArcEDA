/* eslint-disable */
/**
 * AUTO-GENERATED from schema/documents/*.schema.json.
 * DO NOT EDIT MANUALLY. Run `pnpm codegen` to regenerate.
 */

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
 * 2D coordinate in millimeters (mm), X right, Y down. Precision recommended to 0.001 mm (1 um).
 */
export interface Point {
  x: number;
  y: number;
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
export interface PropertyMap {
  [k: string]: string;
}
