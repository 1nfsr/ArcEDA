# 系统架构设计

## 1. 架构原则

1. **克制微内核的模块化单体**：初期不拆微服务。API Server、MCP Server、Worker 进程分离部署，代码保持清晰的模块边界，便于未来按需拆分。
2. **领域核心极简、万物皆插件**：核心只拥有文档模型、命令引擎、连接解析、持久化、任务沙箱、认证与插件注册表；从 Phase 1 起，仿真引擎、网表导出、导入导出、元件库来源、基础波形、MCP 核心工具与规则检查均通过版本化插件接口接入。
3. **契约驱动**：JSON Schema 是文档、命令与核心数据契约的唯一事实源，生成 TS 类型与 Pydantic 模型；Schema 带版本号与迁移链。
4. **编辑与计算分离**：前端负责交互与可视化，仿真/DRC/导出等计算在服务器沙箱 Worker 中执行。
5. **所有编辑走命令**：前端与外部（MCP）修改都必须经过标准文档命令/应用服务，保证撤销重做、审计与一致性。
6. **单一应用服务层**：REST、WebSocket、MCP、Worker 共享同一套应用服务，禁止复制业务逻辑。
7. **生产默认安全、多用户就绪**：所有资源带 `owner_id`，认证通过 `AuthProvider` 抽象；本地开发可无认证，远程 VPS 生产部署默认启用单用户口令鉴权，后续平滑切换多用户/OIDC。
8. **可单机、可多机分工、天生 K8s 就绪**：单机支持一条命令 Docker Compose 部署（本地或远程物理机/VPS）；同时通过**控制面（Web/API/MCP）与计算面（分层 Worker）解耦** + S3/MinIO 对象存储抽象，单机性能不足时可将模拟仿真、数字仿真、PCB/布线 Worker 分别部署到不同服务器并由同一个 Web 端统一访问，无需拆微服务，且平滑演进至 Kubernetes Helm Chart。

## 2. 总体架构

```text
┌────────────────────────── Browser ───────────────────────────┐   ┌──── External AI Agent ────┐
│ ArcEDA Web Shell (React + TypeScript)                         │   │ MCP Client                │
│  ├─ 面板 / 菜单 / 命令 / 快捷键                               │   │ (Streamable HTTP + Token) │
│  ├─ 原理图编辑器（Canvas 场景图 + 文档模型 + 命令历史）       │   └─────────────┬─────────────┘
│  ├─ PCB 编辑器（Phase 3，复用 Canvas 基础设施）               │                 │
│  ├─ 波形查看器（Canvas/WebGL，含 Bode 图与双屏弹出）          │                 │
│  ├─ 元件库浏览 / 检查器 / 设置                                │                 │
│  └─ 前端插件宿主（加载 TS 插件包到扩展点）                    │                 │
└───────────────┬────────────────────────────────┬──────────────┘                 │
                │ REST (OpenAPI, /api/v1)        │ WebSocket (/ws/events)         │ /mcp (Bearer Token)
┌───────────────▼────────────────────────────────▼────────────────────────────────▼─────────────┐
│             控制面（单机可与计算面同机；多机部署时可独立放轻量服务器 / K8s 部署）             │
│  反向代理（Caddy/Nginx 或 K8s Ingress，自动 TLS）                                             │
│    ├─ 静态 Web 资源                                                                           │
│    ├─ /api, /ws → API Server (FastAPI，无状态)                                                │
│    └─ /mcp      → MCP Server (FastMCP, Streamable HTTP，无状态)                               │
│                                                                                               │
│  ┌─────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ 应用服务层（唯一业务入口）                                                               │  │
│  │ Projects │ Documents │ Library │ Simulation │ Jobs │ Rules │ Exports │ Plugins │ Auth   │  │
│  └──────┬──────────────────────────────┬────────────────────────────────┬──────────────────┘  │
│         │                              │                                │                     │
│  ┌──────▼───────────┐           ┌──────▼──────┐                  ┌──────▼─────────────────┐   │
│  │ 后端插件注册表   │           │ PostgreSQL  │                  │ Redis（队列/发布订阅） │   │
│  │ 引擎/库/导入导出 │           │ 16 (JSONB)  │                  │ sim.analog / digital / │   │
│  │ 规则/MCP 工具    │           └─────────────┘                  │ pcb.kicad              │   │
│  └──────────────────┘                                            └──────┬─────────────────┘   │
│  ┌───────────────────────────────┐                                      │ 跨机安全内网/VPN    │
│  │ 对象存储（单机本地卷 / 多机S3 │◄────────────── 产物读写 ─────────────┤                     │
│  │ 或 MinIO，统一 StoragePort）  │                                      ▼                     │
│  └───────────────────────────────┘   ┌─────────────────────────────────────────────────────┐  │
│                                      │ 计算面（可同机，也可按能力拆到不同物理机/云主机/K8s）│  │
│                                      │  ├─ 节点 B：worker-spice   (ngspice  → sim.analog)  │  │
│                                      │  ├─ 节点 C：worker-digital (Verilator/Yosys)        │  │
│                                      │  └─ 节点 D：worker-pcb     (kicad-cli / 布线器)     │  │
│                                      └─────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

## 3. 技术栈选型

| 领域 | 选型 | 理由 |
| --- | --- | --- |
| 前端框架 | React + TypeScript(strict) + Vite | 生态成熟，负责壳层与面板；Canvas 引擎独立于 React |
| 前端状态 | Zustand + 自定义命令/历史栈 | 轻量；文档状态不进入 React 渲染热路径 |
| 2D 渲染 | 原生 Canvas 2D 双层场景图（静态层 + 交互覆盖层）+ R-Tree（`rbush`）空间索引 | 细线与文字锐利、无 WebGL 上下文风险、5k+ 图元稳 60 FPS；渲染接口抽象，Phase 3 超大 PCB 可按需替换 WebGL |
| 代码编辑器 | Monaco Editor | HDL、网表、配置编辑 |
| UI 样式 | Tailwind CSS + Radix UI | 快速构建符合成熟 EDA 工具习惯的界面布局 |
| 数据契约与生成 | `schema/` 下 JSON Schema + `json-schema-to-typescript` + `datamodel-code-generator` | 单一事实源，经 `scripts/codegen.sh` 生成 TS 与 Pydantic v2 模型并入 CI 门禁 |
| 包管理 | 前端 `pnpm workspace` / 后端 `uv` | 依赖解析与 Docker 构建速度快，锁文件确定性强 |
| 后端 | Python 3.12 + FastAPI + Pydantic v2 | EDA/科学计算生态成熟，集成 CLI 工具与解析器高效 |
| ORM/迁移 | SQLAlchemy 2 + Alembic | 成熟稳定 |
| 数据库 | PostgreSQL 16 | 关系元数据 + JSONB 文档存储 |
| 任务队列 | Celery + Redis | 成熟的超时、重试、队列能力 |
| 文件存储 | 本地卷默认，可选 S3/MinIO | 自托管简单，后续可扩展 |
| 仿真工具链 | ngspice、Verilator、Yosys、kicad-cli（可选 Icarus） | 全开源，覆盖模拟、数字与 PCB 自动化 |
| MCP | Python MCP SDK（FastMCP 风格） | 与应用服务天然同栈 |
| 部署 | Docker Compose（P1，支持本地/远程单机/多机拆分）+ Kubernetes Helm Chart（P2） | 单机零门槛，多机可按算力分工，平滑弹性伸缩 |
| 测试/质量 | pytest、Vitest、Playwright、ruff、mypy、ESLint、Prettier | 全链路质量门禁 |

**为何选 Python 后端**：真正的重计算由 C++ 工具（ngspice/Verilator/Yosys 等）完成，Python 负责编排、解析、存储与 API，科学计算/EDA 生态优势明显，且 MCP Python SDK 成熟。前后端契约由 JSON Schema 生成，避免类型不一致。

## 4. 仓库结构（规划）

```text
arceda/
├── README.md
├── docs/
├── schema/                      # JSON Schema 契约（唯一事实源）与 codegen 配置
│   ├── documents/               # schematic / symbol / commands / simulation config 等
│   ├── tests/                   # 语言无关 JSON 黄金契约测试集（TS + Python 共享）
│   └── generated/               # 生成的 TS/Python 类型，禁止手改
├── apps/
│   ├── web/                     # React + TS 前端
│   │   └── src/
│   │       ├── shell/           # 布局、面板、菜单、快捷键
│   │       ├── features/        # schematic、library、simulation、waveform...
│   │       ├── editor-core/     # Canvas 场景图、相机、命中测试、命令、历史
│   │       ├── api/             # REST/WS 客户端
│   │       └── plugins/         # 前端插件宿主与扩展点
│   └── server/                  # FastAPI 后端 + MCP + Workers
│       └── src/arceda_server/
│           ├── api/             # REST 路由、WebSocket、依赖注入
│           ├── application/     # 应用服务（唯一业务入口）
│           ├── domain/          # 文档模型、网表 IR、规则、命令
│           ├── infra/           # DB、存储、队列、工具链调用、沙箱
│           ├── plugins/         # 插件注册表、宿主与端口契约（内置插件位于顶层 plugins/）
│           ├── workers/         # Celery 任务
│           └── mcp/             # MCP Server 入口与工具映射
├── packages/                    # 前端共享 TS 包（@arceda/*）
├── plugins/                     # 全部内置插件与示例插件（后端 uv workspace / 前端 pnpm workspace 接入）
├── deploy/                      # Dockerfile、docker-compose、代理配置与 helm/arceda（P2）
└── scripts/                     # 开发、代码生成与运维脚本
```

## 5. 文档模型与网表 IR

### 5.1 文档存储

- 文档按 `kind` 区分：`schematic`、`simulation-config`、`pcb`（Phase 3）、`hdl`（Phase 2）等；一个 `schematic` 可关联多个 `simulation-config`。
- 内容以 JSONB 存储，附带 `schema_version`、`revision` 与软删除标记 `deleted_at`。
- 每次保存生成修订记录（revision），记录操作者与变更来源（`web` / `mcp` / `system`），支持历史查看与恢复。
- 文档格式保持文本友好，便于导出为 Git 可追踪的文件。
- **坐标系与符号快照**：原理图统一以 `mm` 存储（内部按 `1 μm` 整数定点计算），Y 轴向下（与 KiCad `.kicad_sch` 一致）；文档内嵌实际引用的 `libSymbols` 快照（含引脚电气类型与默认 SPICE 引脚顺序映射），防止元件库更新导致旧图纸断线。

原理图文档示意：

```json
{
  "schemaVersion": 1,
  "kind": "schematic",
  "id": "doc-1",
  "name": "main",
  "units": "mm",
  "libSymbols": {
    "builtin:R": {
      "sourceVersion": "1.0.0",
      "referencePrefix": "R",
      "pins": [
        { "number": "1", "name": "~", "at": { "x": 0, "y": -3.81 }, "electricalType": "passive" },
        { "number": "2", "name": "~", "at": { "x": 0, "y": 3.81 }, "electricalType": "passive" }
      ],
      "simDefaults": { "deviceType": "R", "pinOrder": ["1", "2"] }
    }
  },
  "sheets": [
    {
      "id": "sheet-1",
      "components": [
        {
          "id": "c-1",
          "symbol": "builtin:R",
          "unit": 1,
          "ref": "R1",
          "at": { "x": 101.6, "y": 63.5 },
          "rotation": 0,
          "mirrorX": false,
          "mirrorY": false,
          "properties": { "value": "10k" },
          "excludeFromSim": false,
          "excludeFromBom": false,
          "simOverride": null
        }
      ],
      "wires": [
        { "id": "w-1", "points": [{ "x": 101.6, "y": 67.31 }, { "x": 114.3, "y": 67.31 }] }
      ],
      "labels": [],
      "junctions": [],
      "directives": []
    }
  ]
}
```

- **派生数据**：连接关系（nets）由连接解析器基于微米定点坐标实时计算得出，不直接持久化；详细规则见 [Phase 1 详细规格](phase1-spec.md)。
- **Schema 迁移**：每类文档维护迁移链；服务端拒绝高于当前支持版本的数据。

### 5.2 网表 IR（引擎无关）

在原理图与具体仿真引擎之间引入网表中间表示，隔离不同引擎的差异：

```text
NetlistIR {
  components: [{ ref, type, parameters: {}, modelRef?, pins: { pinNumber: netId } }],
  nets: [{ id, name, nodes: [{ ref, pinNumber }] }],
  models: [{ id, kind: "spice" | "verilog" | "digital", source, params }],
  directives: [...]
}
```

生成管线：

```text
文档 → 连接解析/网络生成 → 拓扑校验 / ERC（P2） → NetlistIR → 引擎导出插件（ngspice 网表 / Verilog / KiCad 网表…）
```

### 5.3 数据库表（初始草案）

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `projects` | id, name, description, owner_id, created_at, updated_at, deleted_at | 项目（默认软删除） |
| `documents` | id, project_id, kind, name, content(JSONB), schema_version, revision, owner_id, created_at, updated_at, deleted_at | 文档当前状态（默认软删除） |
| `document_revisions` | id, document_id, revision, kind(`autosave`/`checkpoint`), content(JSONB), actor_id, source(`web`/`mcp`/`system`), message, created_at | 修订历史（仅当最新一条为同 `(actor_id, source)` 5 分钟内未被隔断的 `autosave` 时原地合并，单文档默认保留最近 20 条，`documents.revision` 仍严格递增；`checkpoint` 永久保留） |
| `libraries` | id, name, source, license, metadata, owner_id | 元件库 |
| `library_items` | id, library_id, kind(symbol/footprint/model), name, version, data(JSONB) | 库项 |
| `simulation_jobs` | id, project_id, document_id, config_doc_id, engine, engine_version, config(JSONB), status, timestamps, error, result_ref, expires_at | 仿真任务 |
| `exports` | id, project_id, kind, status, file_ref, created_at, expires_at | 导出任务 |
| `plugin_settings` | plugin_id, enabled, config(JSONB) | 插件配置 |
| `api_tokens` | id, owner_id, name, token_hash, scope(`read`/`write`), last_used_at, expires_at, revoked_at, created_at | MCP/API 访问令牌（仅存哈希） |
| `audit_logs` | id, actor_id, source(`web`/`mcp`/`api`), action, resource_type, resource_id, params_summary(JSONB), status, duration_ms, created_at | 写操作与 MCP 调用审计日志 |

索引：`project_id`、`owner_id`、`status`、`deleted_at`、`expires_at`、时间戳字段。

## 6. 前端架构

### 6.1 分层

- **Shell**：布局、菜单、工具栏、面板、快捷键；React 实现。
- **Editor Core**（独立于 React）：
  - 文档模型与命令栈（execute/undo/redo，批量事务）
  - **双 Canvas 分层场景图**：下层为离屏缓存的静态原理图层（网格、导线、符号），上层为高频交互覆盖层（选中框、捕捉十字线、橡胶筋拖拽预览），避免指针移动重绘全图
  - 相机变换、HiDPI 适配、缩放平移、视口裁剪、**R-Tree（`rbush`）空间索引**
  - 输入处理、命中测试、网格捕捉、对齐
  - 基于 `requestAnimationFrame` + 脏标记的渲染循环
  - 渲染后端通过 `RendererPort` 抽象，Phase 3 超大 PCB 可无缝扩展 WebGL 实现
- **Feature 模块**：schematic、library、simulation、waveform 等，组合 editor-core 与 UI。
- **API 客户端**：REST + WebSocket。

### 6.2 编辑、三层防丢与 MCP 实时跟随模型

- **内存命令栈 + 本地即时草稿**：前端编辑在内存命令栈上执行，保证低延迟交互与撤销重做，同时异步写入浏览器 `IndexedDB` 防止断网/误关丢图；前后端共享的核心文档命令集仅保留精简原子命令（见 [Phase 1 详细规格](phase1-spec.md) 第 4 节），橡胶筋拖动（`G`）等交互编排在前端完成并展开为原子 `batch(...)` 提交。
- **防抖自动保存 + 显式命名检查点**：
  - 在线状态下按 2~3 秒防抖携带 `baseRevision` 自动同步至服务端，写入 `autosave` 修订（仅当该文档当前最新一条修订为同一 `(actor_id, source)` 在 5 分钟滚动时间窗内创建的 `autosave` 且未被其他来源/检查点隔断时原地 `UPDATE` 合并；每次同步仍严格单调递增 `documents.revision`；单文档默认保留最近 20 条，控制 JSONB 表体积），免去手动怕丢图焦虑；
  - 用户按 `Ctrl+S` 或显式“保存版本”时写入永久命名检查点（`kind: "checkpoint"`），保证修订历史干净可读。
- **MCP 实时跟随（Live Watch）**：MCP/外部编辑通过服务端命令接口执行，服务端递增 revision、写入审计日志并通过 WebSocket 广播 `document.updated`（附带受影响元素 ID 与改动前 revision）。前端若本地无未同步冲突，则实时更新画布并高亮 Agent 改动区域，在活动流面板支持一键回退；若存在本地未同步改动，则弹出差异/冲突选择。
- 精简原子核心命令语义由 `schema/commands.schema.json` 定义，并通过共享黄金契约测试保证前后端行为一致，避免命令膨胀导致维护成本失控。

### 6.3 波形查看器

- 后端提供统一结果格式与**保极值降采样（预计算多级 Min-Max 极值金字塔）**按需采样接口；前端 Canvas 渲染。
- 支持多通道叠加/独立分窗、**Pin 历史仿真曲线同图 A/B 对比**、AC 原生 Bode 图（对数频率 + 幅频 dB / 相频 deg）、缩放平移、双游标与统计测量、**独立窗口弹出（双屏与主画布交叉探测联动）**，以及插件扩展的分析视图。

## 7. 后端架构

### 7.1 模块与依赖方向

```text
api / mcp / workers → application（应用服务） → domain（领域模型）
                              │                         ▲
                              ▼                         │
                            infra（DB/队列/工具链/存储）┘（通过端口接口反转）
```

- `domain` 不导入框架与基础设施代码。
- `infra` 通过端口（Protocol 接口）实现领域所需能力。
- `api`、`mcp`、`workers` 只做协议适配，不写业务逻辑。

### 7.2 核心模块

- **Projects / Documents**：项目与文档管理、修订、乐观锁。
- **Library**：符号/封装/模型管理，导入 KiCad 库。
- **Simulation**：网表生成、引擎调用、结果解析、任务管理。
- **Rules**：ERC/DRC 规则执行与报告。
- **Exports**：BOM/Gerber/网表/归档导出。
- **Plugins**：插件发现、注册、配置、启停。
- **Auth**：身份上下文与权限检查（生产默认单用户口令鉴权，本地开发支持 `none`，多用户就绪）。

### 7.3 仿真执行流程

1. 客户端调用 `POST /api/v1/simulations`（文档 ID + 仿真配置）。
2. 应用服务加载文档，连接解析生成 nets，执行基础校验，构建 `NetlistIR`。
3. 经引擎插件生成输入文件，创建任务记录并入队 Celery。
4. Worker 在隔离沙箱中运行工具链子进程（argv 数组、超时、CPU/内存限制、无网络、非 root）。
5. 引擎插件解析原始输出为统一结果格式（元数据 + 波形轨迹），存入对象存储。
6. 任务状态与日志通过 Redis 发布订阅 → WebSocket 推送给客户端。

任务状态：`queued → running → succeeded | failed | cancelled`。

### 7.4 沙箱策略

- **容器层隔离（兼顾单机与多机 VPS）**：
  - Worker 容器以非 root 用户运行，根文件系统只读（`read_only: true`），任务临时目录挂载在大小受限的 `tmpfs`。
  - **单机模式**：Worker 仅接入 `internal: true` 内部 Docker 网络（无法访问公网，仅允许连同机 Redis 与对象存储）。
  - **多机分工 / K8s 模式**：远端 Worker 不能使用无法跨宿主机路由的 `internal: true` 桥接网络，改为通过加密内网 VPN（WireGuard/Tailscale）或 TLS 仅连接主节点 Redis 与 S3/MinIO，并在宿主机/网络策略层配置出口白名单屏蔽其他全部外网流量。
- **子进程层隔离与凭据剥离**：
  - 每个任务独立工作目录，运行后清理；**启动 `ngspice`/`Verilator`/`kicad-cli` 等外部工具子进程时必须显式传入精简白名单 `env`（剥离 `REDIS_URL`、S3 密钥、DB 连接串等全部敏感环境变量）**，避免工具链漏洞通过 `/proc/self/environ` 或内网凭据触及控制面基础设施。
  - 通过 `RLIMIT` 限制单任务内存、CPU 与进程数，超时强杀整个进程组（`killpg`）；宿主机内核允许时，可对工具链子进程叠加独立网络命名空间（如 `unshare -n`）实现子进程级彻底断网。
- 禁止 `shell=True`，仅允许白名单可执行文件与参数数组。
- 导入的 SPICE/HDL 文件视为不可信输入：提交前静态校验 `.include`/`.lib` 路径限制在任务目录内，限制递归深度、文件数量与大小。

### 7.5 统一仿真结果格式（轻量列式二进制 + Min-Max 金字塔）

- **结构**：`metadata.json`（分析类型、引擎与版本、X 轴/各通道名称与单位、数据类型、金字塔层级表）+ **每通道独立连续 Float64/Float32 列式二进制流** + **预计算多级 Min-Max 极值金字塔索引**（每层按固定倍率归并保留区间最小/最大值，AC 复数通道存幅值/相位或实部/虚部列）。
- **优势**：无需 `pyarrow` 等百兆重型依赖（保持轻量 `worker-spice` 镜像），直接兼容对象存储（本地卷 / S3 / MinIO）的 HTTP Range 切片读取，百万级采样点波形缩放可在毫秒级返回保极值视口数据。

### 7.5.1 无头原理图矢量渲染（SVG / PNG）

- 后端提供轻量的纯 Python 矢量渲染器，直接将原理图 JSON（线段、矩形、圆/弧、文本、引脚、网络标签）渲染为标准 **SVG**（耗时 < 20ms，零 Headless 浏览器依赖，支持 `light`/`dark` 主题）；按需经轻量 `resvg` 转为 PNG。
- 该能力同时服务于两处场景：MCP `render_schematic_preview`（多模态 Agent 视觉自检）与 Web 端「导出高清矢量 SVG/PNG」。

### 7.6 鉴权与多用户就绪设计

- 每个请求携带 `RequestContext(principal, owner_id, source, scopes)`。
- `AuthProvider` 协议支持以下模式：
  - `single_user`（**远程 VPS / 生产环境默认**）：通过环境变量配置单用户口令哈希，Web 端使用 HttpOnly Session Cookie 登录；MCP/外部 API 使用 `api_tokens` 分级 Bearer Token（`read` / `write`）。
  - `none`（仅限本地开发绑定 `127.0.0.1`）：免登录，固定本地开发用户。
  - `local` 多用户账号 / `oidc`（Phase 4 扩展）。
- 所有资源表包含 `owner_id`，权限检查通过依赖注入统一完成，不硬编码全局单例用户假设。
- 若未来提供管理/插件管理界面，路由路径可配置且必须鉴权。

## 8. API 与事件（草案）

### 8.1 REST

基础路径 `/api/v1`，OpenAPI 自动生成。

| 方法与路径 | 说明 |
| --- | --- |
| `POST /auth/login`、`POST /auth/logout`、`GET /auth/me`、`GET/POST/DELETE /auth/tokens` | 单用户会话与 MCP 令牌管理 |
| `GET/POST /projects`，`GET/PATCH/DELETE /projects/{id}` | 项目管理 |
| `GET/POST /projects/{id}/documents`，`GET/PATCH/DELETE /documents/{id}` | 文档读写（PATCH 携带 `baseRevision`） |
| `GET /documents/{id}/revisions`，`POST /documents/{id}/revisions/{revision}/restore`，`GET /documents/{id}/preview` | 修订历史、修订恢复（含 MCP 改动一键回退）与原理图矢量 SVG/PNG 预览导出 |
| `GET /libraries`，`GET /libraries/items`，`POST /libraries/import` | 元件库 |
| `POST /simulations`，`GET /simulations/{id}`，`GET /simulations/{id}/result`，`GET /simulations/{id}/waves`，`POST /simulations/{id}/measure` | 仿真、保极值采样波形与特征指标测量 |
| `POST /documents/{id}/validate`（P1 基础校验）、`POST /documents/{id}/erc`（P2） | 拓扑校验与 ERC 检查 |
| `POST /exports`，`GET /exports/{id}` | 网表/SVG（P1）/ BOM / Gerber（P2-P3）导出 |
| `GET /plugins` | 插件列表与状态 |
| `GET /health`，`GET /ready` | 存活与就绪探针（K8s 就绪） |

### 8.2 WebSocket

`/ws/events?project_id=...`，事件包括：`document.updated`、`simulation.status`、`job.log`、`export.ready`。

- **鉴权与防劫持**：`AUTH_MODE=single_user`（及后续多用户模式）下复用浏览器 HttpOnly Session Cookie 校验身份与项目访问权限，并在握手阶段严格校验 `Origin` 头（仅允许配置的前端站点源），防止跨站 WebSocket 劫持（CSWSH）。

### 8.3 MCP Server

MCP Server 默认通过 **Streamable HTTP** 挂载在反代 `/mcp` 路径对外提供远程 VPS 访问（同时保留 `stdio` 模式用于本机调试）。所有工具映射到应用服务，按令牌权限分级，写操作记录持久化审计日志。

| MCP 工具 | 阶段 | 作用 |
| --- | --- | --- |
| `list_projects` / `get_project` / `create_project` | P1 | 项目管理 |
| `get_document` / `get_circuit_summary` | P1 | 读取文档与面向 Agent 的结构化电路拓扑摘要（引脚坐标、所属网络、浮空引脚） |
| `render_schematic_preview` | P1 | 无头渲染原理图为 SVG/PNG，供多模态 Agent 视觉自检布局与遮挡 |
| `apply_document_commands` | P1 | 底层几何与属性事务性编辑 |
| `place_and_connect_circuit` / `connect_pins_by_label` | P1 | 面向 Agent 的语义连线与排布工具（底层翻译为标准命令执行） |
| `library_search` | P1 | 元件库检索 |
| `validate_circuit` / `generate_netlist` | P1 | 仿真前拓扑校验与网表生成 |
| `run_simulation` / `get_simulation` / `get_simulation_result` | P1 | 仿真调度、状态与日志/结果摘要 |
| `get_waveform` / `measure_waveform` | P1 | 波形保极值采样与服务端特征指标直算（`-3dB` 带宽、增益、上升时间、过冲、RMS 等） |
| `export_artifact` | P1+ | 导出 SPICE 网表（P1）、BOM/Gerber（P2-P3） |
| `run_erc` | P2 | 完整电气规则检查 |

MCP 资源示例：`arceda://projects/{id}/documents/{id}`。

约束：

- 不提供任意 shell、任意文件读写工具。
- 写工具依赖 `write` 作用域令牌，并可通过服务端配置一键降级为全局只读模式。
- 每次调用写入 `audit_logs`：主体、来源、工具名、参数摘要、结果状态、耗时。

## 9. 插件架构概览

- 核心与插件的边界、扩展点与版本策略见 [插件系统设计](plugin-system.md)。
- 仿真引擎、导入导出、ERC 规则、KiCad 桥接作为内置插件实现，验证扩展点有效性（dogfooding）。
- 核心禁止直接依赖具体插件，只通过注册表与接口交互。

## 10. 部署与运维（本地 / 远程单机 / 多机分工 / K8s）

### 10.1 支持的部署模式

| 模式 | 适用场景 | 编排方式 |
| --- | --- | --- |
| **本地运行与开发** | 个人本机使用或贡献者开发 | 默认一键 Docker Compose（含本地 `AUTH_MODE=none`）；附带 dev 脚本支持前后端本机热重载连容器内依赖 |
| **远程单机部署** | 单台物理服务器或云服务器 VPS（2C2G/2C4G 起步） | Docker Compose + 自动 TLS + 默认 `AUTH_MODE=single_user`，按需启用 Worker profile |
| **多机按能力分工部署** | 单台机器性能不足，由单一 Web 端统一调度多台物理机/云主机 | **控制面节点 A** 跑 `proxy + web + api + mcp + postgres + redis + minio`；**计算节点 B/C/D** 分别仅部署 `worker-spice` / `worker-digital` / `worker-pcb`，通过安全内网/VPN 连接主节点 Redis 与 S3/MinIO 即可自动接单 |
| **Kubernetes 集群（Phase 2）** | 多节点高可用与按算力队列弹性伸缩 | 官方 Helm Chart（`deploy/helm/arceda/`），支持按队列独立 HPA 扩缩容与 `nodeSelector` 调度至特定算力节点 |

> 说明：原理图与 PCB 的**交互编辑渲染**运行在用户浏览器 Canvas 中，不消耗服务器算力；服务器主要算力消耗集中在异步计算 Worker（SPICE 仿真、Verilator 编译仿真、kicad-cli DRC/导出、后续自动布线器），因此「单一 Web 控制面 + 分布式 Worker 算力池」天然满足多机分工需求，无需将控制面拆成复杂微服务。

### 10.2 天生 K8s 与多机就绪约束（Phase 1 起遵守）

- **进程无状态**：`api`、`mcp` 与所有 `worker-*` 进程不持有跨请求本地状态，可随时横向扩容或迁移。
- **跨机存储统一走 `StoragePort`**：单机默认本地卷，**多机分工与 K8s 模式直接切换 S3 / MinIO**，严禁 Worker 与 API 依赖宿主机共享本地目录传递网表或波形文件。
- **独立可观测探针与优雅停机**：所有服务暴露 `/health`（存活）与 `/ready`（就绪）探针，支持 `SIGTERM` 优雅排空任务。

### 10.3 Docker Compose 服务与 Profiles

通过 **Compose Profiles 按阶段启用分层 Worker 镜像**，Phase 1 默认仅启动轻量的 `worker-spice`，可在 2C2G / 2C4G 轻量 VPS 流畅运行：

| 服务 | Profile | 说明 |
| --- | --- | --- |
| `proxy` | 默认 | Caddy/Nginx，自动 TLS 终止，路由静态资源、`/api`、`/ws`、`/mcp` |
| `web` | 默认 | 前端静态资源（可合并进 proxy 镜像） |
| `api` | 默认 | FastAPI 应用（无状态） |
| `worker-spice` | 默认（P1） | 轻量模拟仿真 Worker，仅打包 `ngspice`（消费 `sim.analog` 队列） |
| `worker-digital` | `digital`（P2） | 数字仿真 Worker，打包 `Verilator`、`Yosys`（消费 `sim.digital` 队列） |
| `worker-pcb` | `pcb`（P3） | PCB 工具链 Worker，打包 `kicad-cli`（消费 `pcb.kicad` 队列，隔离大镜像） |
| `mcp` | 默认 | MCP Server 进程（Streamable HTTP `/mcp` + 复用应用服务层，无状态） |
| `postgres` | 默认 | PostgreSQL 16 数据库 |
| `redis` | 默认 | Celery 队列、发布订阅、缓存 |
| `minio` | `s3`（多机必选） | S3 兼容对象存储；单机默认使用本地卷，多机/K8s 使用 MinIO 或外部 S3 |

- **Celery 队列路由**：不同类型任务路由到专属队列（`sim.analog` / `sim.digital` / `pcb.kicad`），支持按服务器硬件特性独立部署与水平扩容；远端独立 Worker 节点仅需配置 `REDIS_URL`、`S3_*` 与 `WORKER_QUEUES` 即可无缝接入。
- **跨机传输安全**：多机跨公网连接时，控制面与远端 Worker 之间的 Redis、S3/MinIO 通信必须走加密通道（TLS 或 WireGuard/Tailscale 内网 VPN），禁止裸奔暴露内部端口。
- 数据卷与备份：PostgreSQL（`pg_dump`）、对象存储/卷快照、插件目录。
- 配置：全量通过环境变量/配置文件注入；密钥不入库不入仓库。

## 11. 测试与质量

- **单元测试**：领域模型、连接解析、网表生成、命令、解析器。
- **集成测试**：API + 数据库 + 任务流（使用假引擎或测试工具链）。
- **契约测试（语言无关黄金测试集）**：`schema/tests/` 维护覆盖连接解析（交叉不连、T 型结点、电源短路、多标签冲突）与全部精简原子核心编辑命令的 JSON 输入/输出黄金用例；CI 同时运行 Vitest（TS）与 pytest（Python）逐项断言 100% 一致，同时校验 JSON Schema 代码生成无差异与插件接口兼容（橡胶筋拖动等纯前端交互编排由前端单测与 E2E 覆盖）。
- **端到端测试**：Playwright 覆盖核心闭环（绘制 → 仿真 → 波形）。
- **黄金用例**：固定版本的 ngspice/Verilator 输出比对。
- **CI 门禁**：lint、类型检查、测试、schema 生成差异检查。

## 12. 关键架构决策

| 决策 | 选择 | 理由 | 备选 |
| --- | --- | --- | --- |
| 后端语言 | Python FastAPI | 工具链集成、解析、科学计算生态与 MCP SDK | TS 全栈（生态更统一但胶水代码多） |
| 系统形态 | 控制面模块化单体 + 分布式 Worker | 支持本地/远程单机零门槛部署，多机按算力分工与 K8s 弹性伸缩 | 微服务（初期过度设计） |
| 文档存储 | PostgreSQL JSONB + 修订表 | 事务、查询、修订方便，可确定性排序导出为 Git 友好文件 | Git 文件树（可作为导出格式） |
| PCB 策略 | 先用 KiCad CLI/格式，再自研 | 避免早期陷入自研布局布线的巨大工作量 | 一步自研完整 PCB 编辑器 |
| 前端渲染 | 原生 Canvas 2D 双层 + R-Tree（抽象 `RendererPort`） | 细线文字锐利、5k+ 图元稳 60 FPS，Phase 3 可无缝扩展 WebGL | SVG/DOM（大规模性能差） |
| 插件信任模型 | 本地可信插件 | 自托管场景简单可靠 | 远程沙箱插件（后续再考虑） |
| MCP 接入 | 独立进程调用应用服务 | 权限、审计、复用业务逻辑 | 直接操作数据库（禁止） |
