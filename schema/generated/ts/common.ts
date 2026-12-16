/* eslint-disable */
/**
 * AUTO-GENERATED from schema/documents/*.schema.json.
 * DO NOT EDIT MANUALLY. Run `pnpm codegen` to regenerate.
 */

/**
 * Clockwise rotation in degrees.
 *
 * This interface was referenced by `CommonTypes`'s JSON-Schema
 * via the `definition` "RotationDeg".
 */
export type RotationDeg = 0 | 90 | 180 | 270;
/**
 * This interface was referenced by `CommonTypes`'s JSON-Schema
 * via the `definition` "LengthUnit".
 */
export type LengthUnit = "mm" | "mil";
/**
 * This interface was referenced by `CommonTypes`'s JSON-Schema
 * via the `definition` "SymbolStyle".
 */
export type SymbolStyle = "ansi" | "iec";
/**
 * This interface was referenced by `CommonTypes`'s JSON-Schema
 * via the `definition` "ElectricalType".
 */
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

export interface CommonTypes {}
/**
 * 2D coordinate in millimeters (mm), X right, Y down. Precision recommended to 0.001 mm (1 um).
 *
 * This interface was referenced by `CommonTypes`'s JSON-Schema
 * via the `definition` "Point".
 */
export interface Point {
  x: number;
  y: number;
}
/**
 * This interface was referenced by `CommonTypes`'s JSON-Schema
 * via the `definition` "PropertyMap".
 */
export interface PropertyMap {
  [k: string]: string;
}
