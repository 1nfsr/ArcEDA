import type { SchematicDocument } from "@arceda/schema";
import {
  type PointUm,
  pointKey,
  pointOnSegmentUm,
  pointStrictlyOnSegmentUm,
  pointToUm,
  transformPinToUm,
} from "./geometry.js";

export interface NetNode {
  readonly ref: string;
  readonly pinNumber: string;
}

export interface ResolvedNet {
  readonly name: string;
  readonly spiceNode: string;
  readonly isGround: boolean;
  readonly aliases: readonly string[];
  readonly nodes: readonly NetNode[];
}

export interface ConnectivityDiagnostic {
  readonly severity: "error" | "warning";
  readonly code: "power_short" | "multi_label_conflict" | "implicit_t_without_junction";
  readonly message: string;
}

export interface ConnectivityResult {
  readonly nets: readonly ResolvedNet[];
  readonly diagnostics: readonly ConnectivityDiagnostic[];
}

class UnionFind {
  private readonly parent = new Map<string, string>();

  add(key: string): void {
    if (!this.parent.has(key)) {
      this.parent.set(key, key);
    }
  }

  find(key: string): string {
    this.add(key);
    let root = key;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let cur = key;
    while (cur !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      if (ra < rb) {
        this.parent.set(rb, ra);
      } else {
        this.parent.set(ra, rb);
      }
    }
  }
}

interface SegmentUm {
  readonly a: PointUm;
  readonly b: PointUm;
  readonly keyA: string;
}

function isGroundName(name: string): boolean {
  const upper = name.trim().toUpperCase();
  return upper === "GND" || upper === "0";
}

export function resolveConnectivity(doc: SchematicDocument): ConnectivityResult {
  const { nets, diagnostics } = resolveSheet(doc);
  return { nets, diagnostics };
}

export interface PinOwner {
    component: SchematicDocument["sheets"][0]["components"][number];
    pin: SchematicDocument["libSymbols"][string]["pins"][number];
    pt: PointUm;
}

export function resolveSheet(doc: SchematicDocument) {
  const sheet = doc.sheets[0];
  const owners = new Map<NetNode, PinOwner>();
  const dsu = new UnionFind();
  const segments: SegmentUm[] = [];
  const wireEndpointPoints: PointUm[] = [];

  for (const wire of sheet.wires) {
    const pts = wire.points.map(pointToUm);
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i]!;
      const k = pointKey(pt);
      dsu.add(k);
      if (i === 0 || i === pts.length - 1) {
        wireEndpointPoints.push(pt);
      }
      if (i > 0) {
        const prev = pts[i - 1]!;
        const prevKey = pointKey(prev);
        dsu.union(prevKey, k);
        segments.push({ a: prev, b: pt, keyA: prevKey });
      }
    }
  }

  const junctionKeys = new Set<string>();
  for (const junc of sheet.junctions) {
    const pt = pointToUm(junc.at);
    const jk = pointKey(pt);
    junctionKeys.add(jk);
    dsu.add(jk);
    for (const seg of segments) {
      if (pointOnSegmentUm(pt, seg.a, seg.b)) {
        dsu.union(jk, seg.keyA);
      }
    }
  }

  const pinEntries: Array<{ key: string; pt: PointUm; node: NetNode }> = [];
  const powerAttachments: Array<{ key: string; name: string }> = [];
  const powerFirstKeyByLower = new Map<string, string>();

  for (const comp of sheet.components) {
    const sym = doc.libSymbols[comp.symbol];
    if (!sym) continue;
    for (const pin of sym.pins) {
      if ((pin.unit ?? 1) !== comp.unit) continue;
      const pt = transformPinToUm(comp.at, comp.rotation, comp.mirrorX, comp.mirrorY, pin.at);
      const pk = pointKey(pt);
      dsu.add(pk);
      const node = { ref: comp.ref, pinNumber: pin.number };
      owners.set(node, { component: comp, pin, pt });
      pinEntries.push({ key: pk, pt, node });

      if (sym.isPowerSymbol && sym.powerNetName) {
        const pName = sym.powerNetName.trim();
        powerAttachments.push({ key: pk, name: pName });
        const lower = pName.toLowerCase();
        const existing = powerFirstKeyByLower.get(lower);
        if (existing) {
          dsu.union(existing, pk);
        } else {
          powerFirstKeyByLower.set(lower, pk);
        }
      }
    }
  }

  const labelAttachments: Array<{ key: string; name: string }> = [];
  const labelFirstKeyByLower = new Map<string, string>();
  for (const label of sheet.labels) {
    const pt = pointToUm(label.at);
    const lk = pointKey(pt);
    dsu.add(lk);
    const cleanName = label.name.trim();
    labelAttachments.push({ key: lk, name: cleanName });
    const lower = cleanName.toLowerCase();
    const existing = labelFirstKeyByLower.get(lower);
    if (existing) {
      dsu.union(existing, lk);
    } else {
      labelFirstKeyByLower.set(lower, lk);
    }
  }

  const diagnostics: ConnectivityDiagnostic[] = [];
  const warnedTKeys = new Set<string>();
  const touchCandidates: PointUm[] = [...wireEndpointPoints, ...pinEntries.map((p) => p.pt)];
  for (const pt of touchCandidates) {
    const k = pointKey(pt);
    if (junctionKeys.has(k) || warnedTKeys.has(k)) continue;
    for (const seg of segments) {
      if (pointStrictlyOnSegmentUm(pt, seg.a, seg.b)) {
        warnedTKeys.add(k);
        diagnostics.push({
          severity: "warning",
          code: "implicit_t_without_junction",
          message: `Point (${pt.x / 1000}, ${pt.y / 1000}) touches a wire interior without a junction.`,
        });
        break;
      }
    }
  }

  interface ComponentGroup {
    readonly nodes: NetNode[];
    readonly powerByLower: Map<string, string>;
    readonly labelByLower: Map<string, string>;
  }

  const groups = new Map<string, ComponentGroup>();
  const ensureGroup = (root: string): ComponentGroup => {
    let g = groups.get(root);
    if (!g) {
      g = { nodes: [], powerByLower: new Map(), labelByLower: new Map() };
      groups.set(root, g);
    }
    return g;
  };

  for (const p of pinEntries) {
    const g = ensureGroup(dsu.find(p.key));
    g.nodes.push(p.node);
  }
  for (const pwr of powerAttachments) {
    const g = ensureGroup(dsu.find(pwr.key));
    const lower = pwr.name.toLowerCase();
    const prev = g.powerByLower.get(lower);
    if (!prev || pwr.name < prev) {
      g.powerByLower.set(lower, pwr.name);
    }
  }
  for (const lbl of labelAttachments) {
    const g = ensureGroup(dsu.find(lbl.key));
    const lower = lbl.name.toLowerCase();
    const prev = g.labelByLower.get(lower);
    // Prefer uppercase/lexicographically smaller display name deterministically (e.g. "VOUT" < "vout")
    if (!prev || lbl.name < prev) {
      g.labelByLower.set(lower, lbl.name);
    }
  }

  const namedNets: ResolvedNet[] = [];
  const anonymousGroups: Array<{ nodes: NetNode[]; sortKey: string }> = [];

  for (const g of groups.values()) {
    if (g.nodes.length === 0) continue;
    const sortedNodes = [...g.nodes].sort((a, b) =>
      a.ref !== b.ref ? (a.ref < b.ref ? -1 : 1) : a.pinNumber < b.pinNumber ? -1 : a.pinNumber > b.pinNumber ? 1 : 0,
    );

    const powerNames = [...g.powerByLower.values()].sort();
    const labelNames = [...g.labelByLower.values()].sort();

    if (powerNames.length > 0) {
      if (powerNames.length > 1) {
        diagnostics.push({
          severity: "error",
          code: "power_short",
          message: `Power symbols shorted together: ${powerNames.join(", ")}.`,
        });
      }
      const canonical = powerNames[0]!;
      const aliases = powerNames.slice(1);
      const ground = powerNames.some(isGroundName);
      namedNets.push({
        name: canonical,
        spiceNode: ground ? "0" : canonical,
        isGround: ground,
        aliases,
        nodes: sortedNodes,
      });
    } else if (labelNames.length > 0) {
      if (labelNames.length > 1) {
        diagnostics.push({
          severity: "warning",
          code: "multi_label_conflict",
          message: `Multiple net labels attached to the same net: ${labelNames.join(", ")}.`,
        });
      }
      const canonical = labelNames[0]!;
      const aliases = labelNames.slice(1);
      const ground = labelNames.some(isGroundName);
      namedNets.push({
        name: canonical,
        spiceNode: ground ? "0" : canonical,
        isGround: ground,
        aliases,
        nodes: sortedNodes,
      });
    } else {
      const sortKey = sortedNodes.map((n) => `${n.ref}:${n.pinNumber}`).join("|");
      anonymousGroups.push({ nodes: sortedNodes, sortKey });
    }
  }

  anonymousGroups.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
  const anonymousNets: ResolvedNet[] = anonymousGroups.map((g, idx) => {
    const name = `N$${idx + 1}`;
    return {
      name,
      spiceNode: name,
      isGround: false,
      aliases: [],
      nodes: g.nodes,
    };
  });

  const nets = [...namedNets, ...anonymousNets].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  diagnostics.sort((a, b) =>
    a.severity !== b.severity
      ? a.severity < b.severity
        ? -1
        : 1
      : a.code !== b.code
        ? a.code < b.code
          ? -1
          : 1
        : a.message < b.message
          ? -1
          : a.message > b.message
            ? 1
            : 0,
  );

  return { nets, diagnostics, owners, anonymous: new Set(anonymousNets) };
}
