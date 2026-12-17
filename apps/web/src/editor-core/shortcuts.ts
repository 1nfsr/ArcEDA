export type ShortcutPresetId = "modern" | "kicad" | "altium" | "ltspice";

export type ShortcutAction =
  | "select"
  | "drag"
  | "wire"
  | "netLabel"
  | "probe"
  | "rotate"
  | "mirrorX"
  | "mirrorY";

export interface ShortcutMap {
  readonly label: string;
  readonly select: string;
  readonly drag: string;
  readonly wire: string;
  readonly netLabel: string;
  readonly probe: string;
  readonly rotate: string;
  readonly mirrorX: string;
  readonly mirrorY: string;
}

export type ShortcutOverrides = Partial<Record<ShortcutAction, string>>;

const STORAGE_KEY = "arceda_custom_shortcuts_v1";

export const SHORTCUT_ACTION_LABELS: Record<ShortcutAction, string> = {
  select: "Select / Move",
  drag: "Rubber-Band Drag",
  wire: "Draw Orthogonal Wire",
  netLabel: "Place Net Label",
  probe: "Cross-Probe",
  rotate: "Rotate 90°",
  mirrorX: "Mirror Horizontal (X)",
  mirrorY: "Mirror Vertical (Y)",
};

export const SHORTCUT_PRESETS: Record<ShortcutPresetId, ShortcutMap> = {
  modern: {
    label: "ArcEDA Default",
    select: "v",
    wire: "w",
    netLabel: "l",
    probe: "p",
    rotate: "r",
    drag: "g",
    mirrorX: "x",
    mirrorY: "y",
  },
  kicad: {
    label: "KiCad",
    select: "v",
    wire: "w",
    netLabel: "l",
    probe: "p",
    rotate: "r",
    drag: "g",
    mirrorX: "x",
    mirrorY: "y",
  },
  altium: {
    label: "Altium / EasyEDA",
    select: "v",
    wire: "w",
    netLabel: "n",
    probe: "p",
    rotate: "r",
    drag: "g",
    mirrorX: "x",
    mirrorY: "y",
  },
  ltspice: {
    label: "LTspice",
    select: "v",
    wire: "f3",
    netLabel: "f4",
    probe: "p",
    rotate: "r",
    drag: "f8",
    mirrorX: "x",
    mirrorY: "y",
  },
};

export function resolveShortcutMap(
  presetId: ShortcutPresetId,
  overrides: ShortcutOverrides,
): ShortcutMap {
  const base = SHORTCUT_PRESETS[presetId];
  return {
    label: base.label,
    select: (overrides.select || base.select).toLowerCase(),
    drag: (overrides.drag || base.drag).toLowerCase(),
    wire: (overrides.wire || base.wire).toLowerCase(),
    netLabel: (overrides.netLabel || base.netLabel).toLowerCase(),
    probe: (overrides.probe || base.probe).toLowerCase(),
    rotate: (overrides.rotate || base.rotate).toLowerCase(),
    mirrorX: (overrides.mirrorX || base.mirrorX).toLowerCase(),
    mirrorY: (overrides.mirrorY || base.mirrorY).toLowerCase(),
  };
}

export function loadShortcutOverrides(): ShortcutOverrides {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ShortcutOverrides) : {};
  } catch {
    return {};
  }
}

export function saveShortcutOverrides(overrides: ShortcutOverrides): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // ignore storage quota errors
  }
}
