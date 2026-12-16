/* eslint-disable */
/**
 * AUTO-GENERATED from schema/documents/*.schema.json.
 * DO NOT EDIT MANUALLY. Run `pnpm codegen` to regenerate.
 */

/**
 * This interface was referenced by `SimulationConfigDocument`'s JSON-Schema
 * via the `definition` "AnalysisConfig".
 */
export type AnalysisConfig = OpAnalysis | DcAnalysis | AcAnalysis | TranAnalysis;
/**
 * This interface was referenced by `SimulationConfigDocument`'s JSON-Schema
 * via the `definition` "ProbeSpec".
 */
export type ProbeSpec = NodeVoltageProbe | DiffVoltageProbe | BranchCurrentProbe;

/**
 * ArcEDA simulation configuration document schema v1.
 */
export interface SimulationConfigDocument {
  schemaVersion: 1;
  kind: "simulation-config";
  id: string;
  name: string;
  targetDocumentId: string;
  engine: string;
  saveAll?: boolean;
  analysis: AnalysisConfig;
  probes: ProbeSpec[];
  directives?: string[];
}
/**
 * This interface was referenced by `SimulationConfigDocument`'s JSON-Schema
 * via the `definition` "OpAnalysis".
 */
export interface OpAnalysis {
  type: "op";
}
/**
 * This interface was referenced by `SimulationConfigDocument`'s JSON-Schema
 * via the `definition` "DcAnalysis".
 */
export interface DcAnalysis {
  type: "dc";
  source: string;
  start: number;
  stop: number;
  step: number;
}
/**
 * This interface was referenced by `SimulationConfigDocument`'s JSON-Schema
 * via the `definition` "AcAnalysis".
 */
export interface AcAnalysis {
  type: "ac";
  variation: "dec" | "oct" | "lin";
  points: number;
  fstart: number;
  fstop: number;
}
/**
 * This interface was referenced by `SimulationConfigDocument`'s JSON-Schema
 * via the `definition` "TranAnalysis".
 */
export interface TranAnalysis {
  type: "tran";
  tstep: number;
  tstop: number;
  tstart?: number | null;
  tmax?: number | null;
  uic?: boolean;
}
/**
 * This interface was referenced by `SimulationConfigDocument`'s JSON-Schema
 * via the `definition` "NodeVoltageProbe".
 */
export interface NodeVoltageProbe {
  kind: "node_voltage";
  net: string;
  label?: string | null;
}
/**
 * This interface was referenced by `SimulationConfigDocument`'s JSON-Schema
 * via the `definition` "DiffVoltageProbe".
 */
export interface DiffVoltageProbe {
  kind: "diff_voltage";
  netPos: string;
  netNeg: string;
  label?: string | null;
}
/**
 * This interface was referenced by `SimulationConfigDocument`'s JSON-Schema
 * via the `definition` "BranchCurrentProbe".
 */
export interface BranchCurrentProbe {
  kind: "branch_current";
  ref: string;
  pinNumber?: string | null;
  label?: string | null;
}
