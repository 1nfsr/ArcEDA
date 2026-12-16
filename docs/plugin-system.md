# 插件系统设计

## 1. 目标与原则

长期项目的可维护性依赖清晰、稳定的扩展边界。平台采用**“克制微内核 + 万物皆插件”**理念，遵循以下原则：

1. **核心极简**：微内核只拥有文档 Schema 与迁移、命令执行引擎、连接解析、持久化、任务沙箱编排、认证/审计、插件注册表与协议基础设施（REST/WS/MCP/Canvas 底座）。
2. **从 Phase 1 起即内置即插件（Dogfooding）**：不在 Phase 1 硬编码业务再在 Phase 2 返工迁移。从 Phase 1 起，仿真引擎、网表导出、基础元件库、KiCad 符号导入、基础波形视图与核心 MCP 工具均作为 `plugins/` 下的内置插件通过 **Plugin API v0.1** 注册；Phase 2 将接口打磨稳定并升级为 **Plugin SDK v1.0**。
3. **稳定扩展点**：扩展点必须有版本号（`apiVersion`），并只在有真实使用场景时新增，避免提前过度抽象。
4. **不绕过核心**：插件不能绕过应用服务直接改数据库，不能绕过命令直接改文档。
5. **可信插件模型**：自托管场景下先加载本地可信插件，不做远程代码安装；不可信的是仿真输入文件，由 Worker 沙箱处理。
6. **故障隔离**：单个插件加载失败或运行失败不得拖垮核心服务。

## 2. 插件类型

| 类型 | 运行位置 | 扩展点接口 | 示例 |
| --- | --- | --- | --- |
| 仿真引擎 | 后端/Worker | `SimulationEnginePlugin` | ngspice、Verilator、Yosys、门级数字仿真器 |
| 网表导出 | 后端 | `NetlistExporterPlugin` | ngspice 网表、Verilog、KiCad 网表 |
| 导入导出 | 后端 | `ImporterPlugin` / `ExporterPlugin` | KiCad 工程、SPICE 网表、BOM/Gerber |
| 规则检查 | 后端 | `ErcRulePlugin` / `DrcRulePlugin` | 未连接引脚、电源冲突、间距规则 |
| 元件库来源 | 后端 | `LibraryProviderPlugin` | KiCad 库、本地库 |
| MCP 工具 | 后端/MCP | `McpToolPlugin` | 扩展测量、导出、第三方工具 |
| 生命周期钩子 | 后端 | `HookHandler` | 文档保存后索引、仿真完成通知 |
| 编辑器工具 | 前端 | `EditorToolPlugin` | 选择/连线/放置工具、自定义覆盖层 |
| 界面扩展 | 前端 | `UiExtension` | 面板、命令、工具栏、检查器、波形视图、设置页 |

一个插件可以同时包含后端与前端部件，共用同一 `id` 与版本。

## 3. 清单规范

### 3.1 后端插件目录

```text
plugins/arceda-example-engine/
├── plugin.toml
├── arceda_example_engine/
│   ├── __init__.py
│   └── engine.py
└── README.md
```

`plugin.toml` 示例：

```toml
id = "org.example.spice-engine"
name = "Example SPICE Engine"
version = "0.1.0"
api_version = "0.1"   # Phase 1 为 0.1，Phase 2 稳定为 1.0
kind = ["simulation-engine", "netlist-exporter"]
entry = "arceda_example_engine:plugin"
description = "示例仿真引擎插件"
capabilities = ["simulation", "netlist"]

[config_schema]
# JSON Schema，用于设置页渲染与配置校验
```

### 3.2 前端插件清单

前端插件通过 `package.json` 中的 `arceda` 字段或独立的 `arceda-plugin.json` 声明：

```json
{
  "id": "org.example.waveform-fft",
  "name": "FFT Waveform View",
  "version": "0.1.0",
  "apiVersion": "0.1",
  "kind": ["ui"],
  "entry": "./dist/index.js",
  "permissions": ["documents:read", "waveforms:read"]
}
```

约束：

- `id` 全局唯一：外部插件使用反向域名格式（如 `org.example.spice-engine`），官方内置插件统一使用保留命名空间 `arceda.<name>`（如 `arceda.spice-ngspice`，目录名与文档简称写作 `spice-ngspice`）。
- 版本遵循 SemVer；`apiVersion` 声明依赖的宿主插件 API 版本。
- `permissions` 为声明式权限元数据，用于审计与后续细化授权。

## 4. 后端扩展接口（Python 草案）

```python
class PluginContext(Protocol):
    def register_simulation_engine(self, engine: SimulationEnginePlugin) -> None: ...
    def register_netlist_exporter(self, exporter: NetlistExporterPlugin) -> None: ...
    def register_importer(self, importer: ImporterPlugin) -> None: ...
    def register_exporter(self, exporter: ExporterPlugin) -> None: ...
    def register_erc_rule(self, rule: ErcRulePlugin) -> None: ...
    def register_drc_rule(self, rule: DrcRulePlugin) -> None: ...
    def register_library_provider(self, provider: LibraryProviderPlugin) -> None: ...
    def register_mcp_tool(self, tool: McpToolSpec) -> None: ...
    def on(self, event: str, handler: HookHandler) -> None: ...
    # 受限的应用服务门面，不允许直接访问 DB/内部模块
    @property
    def services(self) -> AppServicesPort: ...
```

仿真引擎接口草案：

```python
class SimulationEnginePlugin(Protocol):
    id: str
    queue: str                    # 任务队列路由，如 "sim.analog" / "sim.digital"
    supported_analyses: set[str]  # {"op", "dc", "ac", "tran", ...}

    def validate(self, netlist: NetlistIR, config: SimulationConfig) -> list[ValidationIssue]: ...
    def build_input(self, netlist: NetlistIR, config: SimulationConfig) -> list[EngineInputFile]: ...
    def run_spec(self, workdir: Path) -> EngineRunSpec: ...
    def parse_result(self, workdir: Path) -> SimulationResult: ...
```

- `EngineRunSpec` 返回可执行文件与参数数组、超时和所需文件映射；沙箱执行，禁止 shell 字符串。
- `parse_result` 将原始输出（ngspice raw、VCD/FST 等）解析为统一结果格式（列式二进制 + Min-Max 金字塔）。
- 插件通过 `ctx.services` 门面只使用公开端口方法。

钩子事件：

- `project.created`
- `document.saved`
- `simulation.queued` / `simulation.started` / `simulation.finished` / `simulation.failed`
- `export.created`

钩子异步执行、尽力而为，失败只记录日志，不阻塞主流程。

## 5. 前端扩展点（TypeScript 草案）

```ts
export interface ArcEdaPlugin {
  activate(ctx: PluginContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}

export interface PluginContext {
  commands: CommandRegistry;      // 注册命令、快捷键、启用条件
  panels: PanelRegistry;          // 左/右/底部面板
  toolbars: ToolbarRegistry;
  editor: EditorRegistry;         // 工具、渲染图层、符号渲染器、右键菜单
  waveform: WaveformRegistry;     // 分析视图、测量工具
  settings: SettingsRegistry;
  events: EventBus;               // 订阅文档/仿真事件
  documents: DocumentAccessPort;  // 只读快照访问；修改必须通过命令
}
```

约束：

- 所有修改通过命令派发（`ctx.commands.execute(...)`），保证撤销重做一致性。
- 每个扩展点贡献带命名空间 ID：`pluginId:contributionId`。
- UI 扩展组件包裹错误边界，单个插件渲染失败不影响编辑器。
- 前端插件加载：内置插件随应用打包；第三方插件由服务端下发清单与 ESM 模块地址，动态加载。
- 插件可见状态通过只读端口获取，避免共享可变状态。

## 6. 核心与内置插件边界

**核心拥有**：

- 文档 Schema 与迁移、连接解析（nets）
- 命令模型与执行、项目/文档/修订
- 持久化、存储、任务队列与沙箱
- 认证/身份上下文、插件注册表
- REST / WebSocket / MCP 基础设施
- 前端 Canvas 编辑引擎基础设施

**内置插件（统一位于顶层 `plugins/`；`apps/server/src/arceda_server/plugins/` 仅存放注册表、宿主与端口契约；下述名称为目录名与简称，清单 `id` 统一为 `arceda.<name>`）**：

- **Phase 1 起通过 Plugin API v0.1 接入**：
  - `spice-ngspice`：ngspice 仿真引擎、SPICE 网表导出、原始结果解析与收敛错误解析
  - `library-builtin`：内置基础模拟器件库与开源默认 SPICE 模型
  - `library-kicad`：KiCad `.kicad_sym` 符号库导入与坐标归一化
  - `waveform-basic`（前端）：时域/DC 波形视图、AC Bode 图视图、双游标与基础测量
  - `mcp-core-tools`：核心 MCP 工具集（含电路摘要、语义连线、仿真与测量）
- **Phase 2 / Phase 3 增量接入（SDK v1.0）**：
  - `ai-assistant-panel`：Web 内置 AI 对话侧栏插件（支持用户自带 API Key / 兼容主流 LLM 与本地模型，底层直接复用同一套 MCP 工具与应用服务，可按需关闭以支持纯离线部署）
  - `digital-verilator` / `digital-yosys`：Verilog/SystemVerilog 仿真与检查
  - `digital-gate`：门级/原理图级数字仿真
  - `erc-basic`：基础 ERC 规则
  - `kicad-bridge`：KiCad 原理图/PCB 导入导出、DRC、Gerber/BOM 导出
  - 其余 MCP 扩展工具、快捷键预设扩展、前端分析视图等

## 7. 加载、生命周期与配置

### 后端

1. 启动时扫描内置 `plugins/` 目录与配置的外部插件目录。
2. 读取 `plugin.toml`，校验必填字段与 `apiVersion` 兼容性。
3. 按依赖关系排序，调用入口 `register(ctx)` 注册扩展。
4. 失败时记录错误并将插件标记为 `failed`，核心继续启动。
5. 根据配置（`plugin_settings` 表或环境变量）决定是否启用。
6. 多数配置变更需重启生效，初期不做热重载。

### 前端

1. **Phase 1**：内置前端插件（如 `waveform-basic`）随前端静态打包并注册至本地模块映射表；应用启动时请求 `/api/v1/plugins` 获取已启用清单与插件配置，按依赖顺序调用 `activate(ctx)`。
2. **Phase 2+**：扩展支持由服务端下发第三方插件清单与 ESM 模块地址，动态加载外部前端插件。
3. 通过错误边界与 try/catch 隔离失败插件。

### 配置

- 插件在清单中提供 `config_schema`（JSON Schema）。
- 设置页根据 Schema 渲染表单，保存至 `plugin_settings`。
- 插件读取配置需经过宿主的配置端口校验。

## 8. 版本兼容与演进

- `apiVersion` 采用 `major.minor`：插件 `major` 必须与宿主一致，`minor` 不得高于宿主。
- 弃用策略：旧接口至少保留一个主版本并发出弃用警告。
- 为代表插件维护契约测试，防止接口无意破坏。
- 新增扩展点必须附带真实使用方（内置插件或已规划功能）。
- 插件分发：初期仅本地目录与随应用内置；后续可增加带签名与校验和的插件仓库，远程安装默认关闭；若增加插件管理界面，入口路径需可配置且鉴权。

## 9. 测试与示例

- 提供插件模板（`plugins/_template/`）与测试工具（假 `PluginContext`）。
- 引擎插件需提供输入生成与结果解析的黄金用例。
- 前端插件使用 Vitest + 测试宿主验证命令注册与扩展点行为。

## 10. 反模式（禁止）

- 插件直接导入 `infra` 内部模块或直接操作数据库。
- 插件绕过命令直接修改文档状态。
- 核心代码按插件 ID 写特殊分支。
- 未版本化的跨边界接口。
- 默认加载/安装来源不明的远程插件代码。
