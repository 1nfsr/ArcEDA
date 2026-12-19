export type Locale = "zh" | "en";

const LOCALE_STORAGE_KEY = "arceda_locale_v1";

export function loadLocale(): Locale {
  if (typeof localStorage === "undefined") return "zh";
  const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
  return saved === "en" ? "en" : "zh";
}

export function saveLocale(locale: Locale): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore storage errors
  }
}

export const MESSAGES = {
  zh: {
    // Auth
    signInPrompt: "登录以访问当前工作区",
    password: "口令",
    signIn: "登录",
    signOut: "退出",

    // Toolbar
    toolSelect: "选择 (V)",
    toolDrag: "橡胶筋拖动 (G)",
    toolWire: "导线 (W)",
    toolLabel: "网络标签 (L)",
    toolProbe: "交叉探测 (P)",
    undo: "撤销",
    redo: "重做",
    save: "保存检查点",
    history: "修订历史",
    keys: "改键",
    runSim: "运行仿真 (F5)",
    simulating: "仿真中...",
    savedRev: (r: number) => `已保存 r${r}`,
    ready: "就绪",
    autosaving: "自动保存中...",
    localDraft: "本地草稿",
    syncError: "同步失败",

    // Left panel
    tabProject: "项目与示例",
    tabLibrary: (n: number) => `元件库 (${n})`,
    projects: "项目列表",
    newProjectPlaceholder: "新建项目名称...",
    schematics: "原理图文档",
    newSchematicPlaceholder: "新建原理图...",
    classicExamples: "经典示例电路（一键导入）",
    plugins: (n: number) => `已加载插件 (${n})`,
    importKicad: "+ 导入 KiCad 符号",
    importSpice: "+ 导入 SPICE 模型",
    searchSymbols: "搜索器件（R、C、NPN、OPAMP）...",

    // Right inspector
    componentTitle: (ref: string) => `元件属性：${ref}`,
    refDes: "位号 (RefDes)",
    valueExpr: "参数值 / 激励表达式",
    milliWarning: "SPICE 中 M 表示毫欧 (1e-3)，兆欧需写 Meg！",
    fixToMeg: "一键改为 Meg",
    excludeFromSim: "仿真时忽略此器件 (excludeFromSim)",
    simConfigTitle: "SPICE 仿真配置",
    saveConfig: "+ 保存配置",
    selectSavedConfig: (n: number) => `-- 选择已保存配置 (${n}) --`,
    spiceDirectives: "SPICE Directives 指令块（高级逃生舱）",
    resolvedNets: (n: number) => `实时解析网络 Net (${n})`,

    // Bottom tabs
    tabWaveform: "波形查看器 (waveform-basic)",
    tabValidation: "校验与 SPICE 网表",
    tabLog: "仿真日志",
    tabMcp: (n: number) => `MCP 实时活动流 (${n})`,
    noActiveRun: "尚未运行仿真",
    preSimIssues: "仿真前拓扑校验",
    noIssues: "拓扑校验通过，无错误或告警。",
    netlistPlaceholder: "* 运行仿真或导出以查看生成的 SPICE 网表。",
    logPlaceholder: "ngspice 仿真输出日志将显示在此处。",
    mcpWaiting: "等待外部 AI Agent 通过 /mcp（Streamable HTTP + Bearer Token）发起协同操作...",
    rollbackTo: (r: number) => `↩ 一键回退到 r${r}`,
    itemsCount: (n: number) => `${n} 个图元`,

    // Hints
    hintWire: "连线模式：点击起点与终点 · Space 切换 90° 拐角 · T 型交叉自动生成结点 · Esc 取消",
    hintDrag: "橡胶筋拖动 (G)：拖拽元件并保持相连导线正交拉伸 · Esc 取消",
    hintPlace: (name: string, rot: number) =>
      `放置 ${name}：左键点击放置 · R 旋转 (${rot}°) · Esc 取消`,
    hintProbe: "交叉探测模式：点击任意导线/标签查看 V(net)，点击元件查看 I(ref)",
    hintDefault:
      "Ctrl+K 命令面板 · V 选择 · G 橡胶筋拖动 · Shift+拖拽 框选 · W 导线 · R/X/Y 旋转镜像 · F5 仿真",
    hintPanZoom: "左键空白/右键/Space/中键/双指滑动: 平移 · 滚轮/双指捏合: 缩放 · 1.27 mm 栅格",

    // Waveform viewer
    waveEmpty: "运行仿真（OP / DC / AC / TRAN）后可在此查看波形，或直接点击原理图导线/元件交叉探测。",
    wavePopoutWaiting: "正在等待主原理图窗口同步仿真波形...",
    wavePopoutTitle: "ArcEDA — 双屏独立波形查看器",
    waveSyncedVia: "通过 BroadcastChannel 实时联动",
    overlayMode: "叠加视图",
    splitMode: "独立分窗",
    zoomFit: "适应全图",
    pinAb: "锁定 A/B",
    popOut: "↗ 独立弹窗",
    chipTip: "单击切换曲线 · 双击计算特征指标",
    pinnedTip: "已锁定的历史 A/B 对比曲线（点击移除）",

    // Command palette
    palettePlaceholder: "输入命令、工具或示例电路名称... (Esc 关闭)",
    paletteEmpty: "没有匹配的命令。",

    // Keybindings modal
    keysTitle: "自定义快捷键",
    resetPreset: "恢复当前预设",
    pressKey: "请按键...",
    done: "完成",

    // Revision history modal
    revTitle: (r: number) => `修订历史记录（当前：r${r}）`,
    close: "关闭",
    restore: "恢复此版本",
    noRevisions: "暂无修订记录。",
    noMessage: "（无备注）",

    // Prompts
    promptNetLabel: "输入网络标签名 (Net Label)：",
    promptSimConfigName: "输入仿真配置名称：",
  },
  en: {
    signInPrompt: "Sign in to access this workspace.",
    password: "Password",
    signIn: "Sign In",
    signOut: "Sign Out",

    toolSelect: "Select (V)",
    toolDrag: "Drag (G)",
    toolWire: "Wire (W)",
    toolLabel: "Label (L)",
    toolProbe: "Probe (P)",
    undo: "Undo",
    redo: "Redo",
    save: "Save",
    history: "History",
    keys: "Keys",
    runSim: "Run Sim (F5)",
    simulating: "Simulating...",
    savedRev: (r: number) => `Saved r${r}`,
    ready: "Ready",
    autosaving: "Autosaving...",
    localDraft: "Local Draft",
    syncError: "Sync Error",

    tabProject: "Project & Examples",
    tabLibrary: (n: number) => `Library (${n})`,
    projects: "Projects",
    newProjectPlaceholder: "New project...",
    schematics: "Schematics",
    newSchematicPlaceholder: "New schematic...",
    classicExamples: "Classic Examples (1-Click)",
    plugins: (n: number) => `Plugins (${n})`,
    importKicad: "+ KiCad .kicad_sym",
    importSpice: "+ SPICE Model",
    searchSymbols: "Search symbols (R, C, NPN, OPAMP)...",

    componentTitle: (ref: string) => `Component: ${ref}`,
    refDes: "RefDes",
    valueExpr: "Value / Expression",
    milliWarning: "In SPICE, M means milli (1e-3). Use Meg for mega-ohms!",
    fixToMeg: "Change to Meg",
    excludeFromSim: "Exclude from SPICE Simulation",
    simConfigTitle: "SPICE Simulation Config",
    saveConfig: "+ Save Config",
    selectSavedConfig: (n: number) => `-- Select saved config (${n}) --`,
    spiceDirectives: "SPICE Directives (Escape Hatch)",
    resolvedNets: (n: number) => `Resolved Nets (${n})`,

    tabWaveform: "Waveform (waveform-basic)",
    tabValidation: "Validation & Netlist",
    tabLog: "Simulation Log",
    tabMcp: (n: number) => `MCP Live Watch (${n})`,
    noActiveRun: "No active run",
    preSimIssues: "Pre-Sim Issues",
    noIssues: "No topology issues reported.",
    netlistPlaceholder: "* Run simulation to inspect SPICE netlist.",
    logPlaceholder: "ngspice output log will appear here.",
    mcpWaiting: "Waiting for external AI Agent edits via /mcp (Streamable HTTP + Bearer Token)...",
    rollbackTo: (r: number) => `↩ Rollback to r${r}`,
    itemsCount: (n: number) => `${n} items`,

    hintWire: "Wire Mode: Click start & end · Space: Flip 90° corner · Auto T-Junction · Esc: Cancel",
    hintDrag: "Rubber-Band Drag (G): Drag any component to stretch connected wires orthogonally · Esc: Cancel",
    hintPlace: (name: string, rot: number) =>
      `Place ${name}: Click to place · R: Rotate (${rot}°) · Esc: Cancel`,
    hintProbe: "Cross-Probe Mode: Click any wire/label for V(net) or component for I(ref)",
    hintDefault:
      "Ctrl+K: Command Palette · V: Select · G: Rubber-Band Drag · Shift+Drag: Box Select · W: Wire · R/X/Y · F5: Sim",
    hintPanZoom: "Left/Right/Space/Mid Drag or 2-Finger: Pan · Wheel/Pinch: Zoom · 1.27 mm Grid",

    waveEmpty: "Run a simulation (OP / DC / AC / TRAN) to inspect waveforms, or click wires on canvas to cross-probe.",
    wavePopoutWaiting: "Waiting for simulation waveforms from main ArcEDA window...",
    wavePopoutTitle: "ArcEDA — Dual-Screen Waveform Viewer",
    waveSyncedVia: "Synced via BroadcastChannel",
    overlayMode: "Overlay",
    splitMode: "Split",
    zoomFit: "Zoom Fit",
    pinAb: "Pin A/B",
    popOut: "↗ Pop Out",
    chipTip: "Click to toggle · Double-click to measure",
    pinnedTip: "Pinned historical A/B curve (click to remove)",

    palettePlaceholder: "Type a command, tool, or example circuit... (Esc to close)",
    paletteEmpty: "No matching commands.",

    keysTitle: "Customize Keybindings",
    resetPreset: "Reset to Preset",
    pressKey: "Press key...",
    done: "Done",

    revTitle: (r: number) => `Revision History (Current: r${r})`,
    close: "Close",
    restore: "Restore",
    noRevisions: "No revisions recorded yet.",
    noMessage: "(no message)",

    promptNetLabel: "Net Label Name:",
    promptSimConfigName: "Simulation Config Name:",
  },
} as const;

export type MessageBundle = (typeof MESSAGES)[Locale];

const CATEGORY_ZH: Record<string, string> = {
  Passive: "无源器件",
  Source: "激励源",
  Power: "电源与地",
  Semiconductor: "半导体",
  Amplifier: "运放 / IC",
  Utility: "测试 / 接插件",
  Imported: "外部导入",
};

const SYMBOL_ZH: Record<string, { name: string; desc: string }> = {
  "builtin:R": { name: "电阻", desc: "固定电阻（支持 ANSI/IEC 外观切换）" },
  "builtin:C": { name: "电容", desc: "无极性电容" },
  "builtin:CPOL": { name: "极性电容", desc: "电解 / 钽电容（支持 ANSI/IEC 外观）" },
  "builtin:L": { name: "电感", desc: "电感线圈" },
  "builtin:POT": { name: "电位器", desc: "三端可调分压电位器 (Rtotal / wiper)" },
  "builtin:VSW": { name: "压控开关", desc: "理想电压控制开关 (VT=2.5V)" },
  "builtin:SW_SPST": { name: "单刀单掷开关", desc: "通用按键 / 物理开关 (Rstate)" },
  "builtin:FUSE": { name: "保险丝", desc: "通用过流保护保险丝" },
  "builtin:RELAY_SPDT": { name: "SPDT 继电器", desc: "通用单刀双掷电磁继电器（线圈+常开/常闭）" },
  "builtin:VDC": { name: "直流电压源", desc: "直流电压激励源（支持复合表达式）" },
  "builtin:VAC": { name: "交流电压源", desc: "AC 小信号扫频电压源" },
  "builtin:VSIN": { name: "正弦电压源", desc: "瞬态正弦波激励源 SIN" },
  "builtin:VPULSE": { name: "脉冲电压源", desc: "瞬态方波 / 脉冲激励源 PULSE" },
  "builtin:VPWL": { name: "分段线性源", desc: "任意折线波形激励源 PWL" },
  "builtin:IDC": { name: "直流电流源", desc: "恒流激励源" },
  "builtin:VCVS": { name: "压控电压源 (E)", desc: "四端线性受控源 E" },
  "builtin:VCCS": { name: "压控电流源 (G)", desc: "四端跨导受控源 G" },
  "builtin:CCCS": { name: "流控电流源 (F)", desc: "电流增益受控源 F" },
  "builtin:CCVS": { name: "流控电压源 (H)", desc: "互阻受控源 H" },
  "builtin:GND": { name: "参考地 (GND)", desc: "SPICE 零电位参考节点 0" },
  "builtin:VCC": { name: "VCC 电源", desc: "全局 VCC 电源网络符号" },
  "builtin:VDD": { name: "VDD 电源", desc: "全局 VDD 数字/MOS 电源符号" },
  "builtin:VSS": { name: "VSS 电源", desc: "全局 VSS 负电源/回流符号" },
  "builtin:PWR_3V3": { name: "+3V3 电源", desc: "全局 +3.3V 电源网络符号" },
  "builtin:PWR_5V": { name: "+5V 电源", desc: "全局 +5V 电源网络符号" },
  "builtin:PWR_12V": { name: "+12V 电源", desc: "全局 +12V 电源网络符号" },
  "builtin:PWR_N12V": { name: "-12V 电源", desc: "全局 -12V 负电源网络符号" },
  "builtin:D": { name: "硅二极管 (1N4148)", desc: "通用硅开关二极管" },
  "builtin:DZ": { name: "稳压管 (5.1V)", desc: "BZX84C5V1 稳压二极管" },
  "builtin:DSCH": { name: "肖特基二极管", desc: "1N5819 低压降肖特基二极管" },
  "builtin:LED": { name: "发光二极管 (LED)", desc: "红光 LED (Vf ≈ 1.8V)" },
  "builtin:NPN": { name: "NPN 三极管", desc: "2N2222 通用 NPN 双极晶体管" },
  "builtin:PNP": { name: "PNP 三极管", desc: "2N2907 通用 PNP 双极晶体管" },
  "builtin:NMOS": { name: "NMOS 场效应管", desc: "N 沟道增强型 MOSFET" },
  "builtin:PMOS": { name: "PMOS 场效应管", desc: "P 沟道增强型 MOSFET" },
  "builtin:OPTOCOUPLER": { name: "通用光耦", desc: "四端光电耦合隔离器 (CTR ≈ 1.0)" },
  "builtin:OPAMP": { name: "理想运放 (3端)", desc: "三端运算放大器宏模型 (.subckt)" },
  "builtin:OPAMP5": { name: "限幅运放 (5端)", desc: "带 V+/V- 供电轨饱和限幅运放" },
  "builtin:COMPARATOR": { name: "通用比较器 (OC)", desc: "集电极开路比较器宏模型（需外接上拉）" },
  "builtin:LDO_3V3": { name: "3.3V LDO 稳压器", desc: "通用 3.3V 三端线性稳压器宏模型" },
  "builtin:REG7805": { name: "5V 稳压器 (7805)", desc: "通用 5V 三端线性稳压器宏模型" },
  "builtin:TP": { name: "测试点 (TP)", desc: "单引脚测试点（仿真时自动忽略）" },
  "builtin:CONN_2P": { name: "2P 排针接插件", desc: "两针通用接插件（仿真时自动忽略）" },
  "builtin:CONN_3P": { name: "3P 排针接插件", desc: "三针通用接插件（仿真时自动忽略）" },
  "builtin:CONN_4P": { name: "4P 排针接插件", desc: "四针通用接插件（仿真时自动忽略）" },
};

const EXAMPLE_ZH: Record<string, { name: string; desc: string; tag: string }> = {
  "example-rc-lowpass": {
    name: "一阶 RC 低通滤波器 (fc ≈ 1 kHz)",
    desc: "R=1k、C=159.15n，演示 AC Bode 图与阶跃响应",
    tag: "AC · TRAN",
  },
  "example-npn-ce-amp": {
    name: "NPN 共射极放大电路 (2N2222)",
    desc: "分压偏置单管放大级，演示 OP 工作点与交流放大",
    tag: "OP · TRAN",
  },
  "example-diode-rectifier": {
    name: "二极管半波整流与 RC 滤波",
    desc: "1N4148 非线性瞬态整流与输出纹波峰峰值测量",
    tag: "TRAN · 纹波",
  },
  "example-opamp-inverting": {
    name: "运放反相比例放大器 (增益 -10×)",
    desc: "理想运放 .subckt 引脚映射与精确反相放大验证",
    tag: "OP · Subckt",
  },
};

const EXAMPLE_TAGS_EN: Record<string, string> = {
  "example-rc-lowpass": "AC · TRAN",
  "example-npn-ce-amp": "OP · TRAN",
  "example-diode-rectifier": "TRAN · Ripple",
  "example-opamp-inverting": "OP · Subckt",
};

export function localizeCategory(category: string, locale: Locale): string {
  if (locale === "en") return category;
  return CATEGORY_ZH[category] ?? category;
}

export function localizeSymbolName(id: string, fallbackName: string, locale: Locale): string {
  if (locale === "en") return fallbackName;
  return SYMBOL_ZH[id]?.name ?? fallbackName;
}

export function localizeSymbolDesc(id: string, fallbackDesc: string, locale: Locale): string {
  if (locale === "en") return fallbackDesc;
  return SYMBOL_ZH[id]?.desc ?? fallbackDesc;
}

export function localizeExample(
  ex: { id: string; name: string; description: string },
  locale: Locale,
): { name: string; description: string; tag: string } {
  if (locale === "zh" && EXAMPLE_ZH[ex.id]) {
    const zh = EXAMPLE_ZH[ex.id]!;
    return { name: zh.name, description: zh.desc, tag: zh.tag };
  }
  return {
    name: ex.name,
    description: ex.description,
    tag: EXAMPLE_TAGS_EN[ex.id] ?? "SPICE",
  };
}

