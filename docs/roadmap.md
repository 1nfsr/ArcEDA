# 路线图

> 不设时间承诺，以阶段交付物与退出标准推进。每个阶段完成后回顾并更新文档。

## 阶段总览

| 阶段 | 主题 | 核心产出 |
| --- | --- | --- |
| Phase 0 | 设计定稿与工程骨架 | Git 初始化、契约与 codegen PoC、仓库骨架、开发环境、CI、插件接口草案 |
| Phase 1a | 最小仿真闭环 | 基础原理图编辑 + 内置库 + ngspice 四种分析 + 基础波形/Bode + 单机 Compose |
| Phase 1b | 专业体验、MCP 与多机 | MCP 语义工具与 Live Watch、SVG 预览、KiCad 符号导入、橡胶筋/主题/预设/Pin 对比/双屏、多机 S3 Worker |
| Phase 2 | 专业深化与数字仿真 | ERC、元件库 UI、虚拟仪器、门级 + HDL 数字仿真、插件 SDK v1 |
| Phase 3 | PCB | KiCad 集成 → 自研 PCB 编辑器与布线器演进 |
| Phase 4 | 生态与高级能力 | 多用户/分享、插件分发、SI/PI 等高级分析 |

## Phase 0：设计定稿与工程骨架

**目标**：把架构与契约落成可运行的工程底座。

**交付物**：

- 设计文档评审并冻结 v0.1（需求、Phase 1 详细规格、架构、插件系统、约束、路线图），初始化 Git 仓库与 `.gitignore`
- `schema/` 与 **`codegen` PoC**：先用最小样板 Schema 验证 `json-schema-to-typescript` 与 `datamodel-code-generator` 对 Draft 2020-12 特性（`$defs`、判别联合 `oneOf`、`additionalProperties`）与严格类型检查的兼容性，再补全原理图、符号、原子命令、仿真配置 v0 Schema、`schema/tests/` 语言无关黄金契约测试集与 `scripts/codegen.sh`
- Monorepo 骨架（前端 `pnpm workspace` + 后端 `uv`）：`apps/web`、`apps/server`、`deploy/`、`plugins/`（所有内置插件统一入口）、`scripts/`
- 开发环境 Docker Compose（热重载）与 CI（lint、类型检查、测试、schema 检查）
- 后端领域骨架：项目、文档、修订持久化（含 `autosave` 时间窗合并策略）；健康检查与就绪探针
- 插件注册表骨架（`arceda_server/plugins/` 仅含宿主与端口契约）与接口草案
- 前端壳层、Canvas 编辑器核心原型（双层画布、网格、缩放平移、基本图元渲染）

**退出标准**：

- 一条命令启动完整开发环境
- Web 壳层可创建/读取项目与文档
- CI 全绿，TS/Python `codegen` PoC 与全量 schema 生成无差异
- 从顶层 `plugins/` 加载一个空示例插件并注册扩展成功

## Phase 1：MVP 核心闭环（拆分为 1a / 1b 渐进交付）

> 详细领域规则与配额见 [Phase 1 详细规格](phase1-spec.md)。从本阶段起即遵循“微内核 + 内置即插件（Plugin API v0.1）”，避免后期重构迁移。为控制单阶段交付风险，Phase 1 拆分为 **1a（最小仿真闭环）** 与 **1b（专业交互、MCP 协同与多机扩展）** 两个子里程碑推进。

### Phase 1a：最小仿真闭环（原理图 → ngspice → 波形）

**目标**：尽早打通单机端到端“画电路 → 跑 SPICE → 看波形”的真实硬件仿真闭环。

**交付物**：

- **基础原理图编辑器**：默认深色主题 + 四区工作台框架；mm 坐标与微米定点引擎（`rbush` 空间索引 + 双层 Canvas）、元件放置、纯移动（`M`）、旋转/镜像、文档内嵌符号快照（Schema 预留 `unit`）、`excludeFromSim`/`excludeFromBom` 标记、正交导线与自动 T 型结点、网络标签、电源/地符号、SPICE Directives 逃生舱、`m`/`Meg` 单位防呆、选择/框选、复制粘贴删除、撤销重做、缩放平移、网格捕捉、软删除、确定性 JSON 序列化、三层防丢机制（`IndexedDB` 本地草稿 + 2~3 秒防抖 `autosave` 5 分钟时间窗原地合并与 20 条上限 + `Ctrl+S` 永久命名检查点）
- **核心内置元件库（`library-builtin` 插件）**：原创基础模拟器件与开源默认 SPICE 模型、搜索与插入；首批内置 3~5 个一键可仿真经典示例电路（兼作黄金回归用例）
- **网表管线与仿真前校验**：TS/Python 一致的微米定点连接解析与精简原子命令内核（含 `schema/tests/` 黄金契约测试）、NetlistIR（引脚按 `pinNumber` 映射）、`spice-ngspice` 网表导出与仿真前拓扑校验（缺地、电源短路、模型/探针缺失、`excludeFromSim` 跳过）
- **仿真执行（`spice-ngspice` + `worker-spice`）**：轻量 `worker-spice` 非特权容器沙箱（`read_only` + `tmpfs` + 单机 `internal: true` 无外网网络 + 工具链子进程清空敏感环境变量 + `RLIMIT` + 进程组超时强杀，消费 `sim.analog` 队列）；支持 OP、DC、AC、TRAN 与 SPICE Directives；默认保存全节点电压并启用 `.option savecurrents`（受 200MB 上限保护）；任务队列、状态、原始网表与结构化错误日志；轻量列式二进制 + 预计算多级 Min-Max 极值金字塔结果格式与定时清理
- **基础波形查看器（`waveform-basic` 插件，Phase 1 随前端静态打包）**：多通道叠加/分窗、AC 原生 Bode 图、Min-Max 金字塔按需降采样、缩放平移、双游标与基础特征指标测量、原理图 ↔ 波形双向交叉探测（点击任意导线/引脚直出电压/电流波形）；仿真配置与原理图一对多关联（预设探针作为默认高亮曲线）
- **单机部署与基础鉴权**：本地与远程单机 Docker Compose（proxy 转发 `/api` `/ws`、web、api、`worker-spice`、postgres、redis）、TLS 与默认 `AUTH_MODE=single_user` 口令登录（WebSocket 复用会话 Cookie 并校验 `Origin`）、`/health` `/ready` 探针与本地开发热重载脚本

**1a 退出标准**：

- 能绘制 RC 滤波器与晶体管放大电路（含 SPICE Directives），运行 OP/DC/AC/TRAN，在波形查看器（含 AC Bode 图与点图交叉探测）查看并测量；内置示例电路一键跑通
- 文档内嵌符号快照、确定性 JSON 序列化、`autosave` 合并与 `Ctrl+S` 检查点、乐观并发校验正常工作
- 沙箱约束验证通过（单机无外网、子进程无 Redis/DB 环境变量、资源限制、超时强杀、`.include` 越权路径拦截）
- 单机本地与远程 2C2G/2C4G Linux VPS 均可一键部署运行

### Phase 1b：专业交互增强、MCP AI 闭环与多机扩展

**目标**：补齐专业工程师日常效率体验、外部 AI Agent 完整 MCP 闭环与多机分布式 Worker 能力。

**交付物**：

- **专业工作台与交互打磨**：橡胶筋正交拖动（`G` 键，前端交互编排展开为原子 `batch(...)`）、深/亮双主题切换、公制/英制（mm/mil）显示切换、ANSI/IEC 符号外观切换（引脚坐标不变）、`Ctrl+K` 命令面板、底部动态快捷键提示栏、多套快捷键预设（默认 / KiCad / Altium-EasyEDA / LTspice）与改键
- **波形查看器增强**：Pin 历史仿真曲线同图 A/B 对比、波形查看器独立窗口弹出（双屏 BroadcastChannel/WebSocket 交叉探测联动）
- **外部符号与模型导入（`library-kicad` 插件）**：导入 KiCad `.kicad_sym` 符号库（Y 轴归一化）并支持上传/关联自定义 `.model`/`.subckt` 与引脚映射
- **无头矢量渲染与导出**：纯 Python 原理图 SVG 渲染器（`<20ms`）与按需 `resvg` 转 PNG，支持高清矢量导出与 MCP 视觉自检
- **MCP Server 与实时协同（`mcp-core-tools` 插件）**：远程 Streamable HTTP（`/mcp` + 分级 Bearer Token）与本地 stdio；项目/文档读写、`get_circuit_summary` 拓扑摘要、`render_schematic_preview` 视觉自检、底层原子命令事务 + 语义连线排布工具（`place_and_connect_circuit` / `connect_pins_by_label`）、元件库搜索、拓扑校验与网表生成、仿真调度与服务端波形特征指标直算（`measure_waveform`）；Web 端 **MCP 实时活动流 + 画布实时跟随（Live Watch）+ 一键回退**；持久化审计日志
- **多机分布式 Worker 部署**：补齐 `minio`（`s3` profile）与 `StoragePort` S3/MinIO 驱动，支持将 `worker-spice` 拆分部署到独立物理机/云服务器经内网 VPN/TLS 与出口白名单接入同一 Web 控制面运行

**1b 退出标准**：

- 外部 Agent 通过远程 `/mcp` 完成「读拓扑摘要 → 语义/命令创建电路 → 视觉预览自检 → 运行仿真 → 读取特征指标调参」端到端闭环，Web 端 Live Watch 实时跟随并支持一键回退，审计日志可查
- 可通过 `library-kicad` 导入 `.kicad_sym` 并绑定自定义 SPICE 模型完成仿真
- 橡胶筋拖动、Pin 历史曲线 A/B 对比、双屏弹出联动、ANSI/IEC 切换与多套快捷键预设均通过端到端验证
- 支持独立算力节点运行 `worker-spice` 经 S3/MinIO + Redis 跨机接单，且多机沙箱隔离与子进程凭据剥离验证通过

## Phase 2：专业深化与数字仿真

**交付物**：

- **原理图增强**：多页/层次化与层次页跳转、多子单元器件 UI、总线、自动位号、网络类、一键从库更新符号
- **ERC 引擎（`erc-basic` 插件）**：可扩展规则机制与内置规则（未连接引脚、驱动冲突、电源短路等），报告面板与定位跳转；MCP 新增 `run_erc`
- **仿真增强**：虚拟仪器（探针、激励源、示波器视图）、高阶测量（相位裕度、谐波失真 THD、建立时间等）、参数扫描/温度扫描
- **数字仿真（插件化 + `worker-digital` profile）**：
  - `digital-gate`：门级/原理图级数字元件库与数字仿真引擎。已实现[浏览器端组合逻辑与 D 触发器步进](digital.md)，插件与队列待接入
  - `digital-verilator` / `digital-yosys`：Verilog/SystemVerilog 仿真、综合检查与测试平台支持（消费 `sim.digital` 队列）
  - VCD/FST 解析与数字波形查看
- **Web 内置 AI 侧栏插件（`ai-assistant-panel`）**：作为官方内置插件挂载，支持用户自带模型 API Key（BYOK），底层直接复用同一套 MCP 工具集与应用服务，可一键关闭以支持纯离线部署
- **Kubernetes 部署支持（Helm Chart）**：交付 `deploy/helm/arceda/`，支持多机高可用、按算力队列（`sim.analog` / `sim.digital` / `pcb.kicad`）独立弹性扩缩容与节点亲和调度
- **混合信号基础**：已实现[两次 TRAN 与数字反相的固定前馈示例](mixed.md)，通用编排与反馈待实现
- **格式兼容**：SPICE 网表、KiCad 网表/原理图的导入导出；Git 友好项目归档与 BOM 导出
- **插件 SDK v1.0**：将 Phase 1 的 Plugin API v0.1 接口打磨定稿为 v1.0，提供插件模板（`plugins/_template/`）、测试宿主、契约测试与前端外部插件动态加载
- **元件库管理 UI**：库项增删改查、版本管理、项目级覆盖、导入导出、模型校验

**退出标准**：

- 层次化原理图通过 ERC
- 门级计数器电路可仿真并查看波形
- 编写 Verilog 测试平台可运行并导出数字波形
- 新仿真引擎可作为独立插件接入且无需修改核心代码
- 模拟 + 数字混合信号演示用例可运行
- Web 内置 `ai-assistant-panel` 插件可通过 BYOK 完成画图仿真交互，且支持一键关闭
- 官方 Helm Chart 可在 Kubernetes 集群完成部署并验证按队列独立扩缩容 Worker

## Phase 3：PCB（KiCad 优先，自研演进）

### 3A：KiCad 集成（启用 `worker-pcb` profile，消费 `pcb.kicad` 队列）

- KiCad PCB 工程导入/导出
- 板级查看器：层切换、网络高亮、基础交叉探测
- 封装库与符号-封装映射
- 通过 `kicad-cli` 集成 DRC、Gerber、钻孔、BOM、坐标文件导出
- 原理图 → 网表 → PCB 交接流程

### 3B：自研 PCB 编辑器（基础）

已实现[单页 PCB 草图](p2-pcb.md)的自动矩形板框、六款阻容封装、占位布局、双层直线走线、同网过孔换层及分层短路、净距和板边预检，支持项目检查点保存、跨浏览器恢复与版本冲突保护。

- 板框、层叠管理、封装放置、走线、过孔、基础覆铜、网络类
- 交互式推挤布线（增量实现）、DRC 规则引擎
- 复用原理图 Canvas 编辑基础设施
- 3D 预览（STEP/glTF）后置

### 3C：布线器演进

- 自动布线实验、等长/阻抗等高阶规则后置

**退出标准**：

- 3A：导入 KiCad 板子查看、运行 DRC、导出可制造的 Gerber 文件；完成原理图到 PCB 交接
- 3B：在 Web 端创建简单双面板，完成布局布线、DRC 与导出

## Phase 4：生态与高级能力

- 多用户认证（本地账号 / OIDC）、项目分享链接（只读/可编辑）、协作能力
- 插件分发机制（签名、校验，本地优先）；插件管理界面（路径可配置且鉴权）
- 高级分析插件：信号/电源完整性、热分析、EMC、RF、ECAD-MCAD 协同
- 高级布线器与高速约束
- 更多格式转换（Altium、EasyEDA 等）
- 性能与规模加固、国际化、社区文档与模板
- 可选：实时协同编辑/命令同步（CRDT）

## 关键风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| 自研 PCB 编辑器范围失控 | 拖垮主线 | 先提供可用的 KiCad 集成路径；自研拆成最小里程碑，逐项验证 |
| ngspice/Verilator 输出解析边界情况多 | 结果错误或任务失败 | 黄金用例覆盖；引擎插件隔离；固定版本；保留原始日志 |
| 插件接口频繁变动 | 生态不稳定 | 只在有真实使用方时扩展接口；契约测试；严格 SemVer |
| 沙箱逃逸或恶意模型文件 | 安全风险 | 严格沙箱、默认禁网、路径白名单、资源限制；公开暴露前做安全审查 |
| 原理图性能不达标 | 专业用户流失 | 从第一版采用 Canvas 场景图 + 空间索引 + LOD；CI 加入性能基准数据集 |
| 单用户到多用户迁移困难 | 返工 | 从 Phase 0 起带 `owner_id` 与 `AuthProvider` 抽象，迁移脚本覆盖 |
| MCP 与前端并发编辑冲突 | 数据被覆盖 | 乐观锁 revision + 事件通知 + 服务端命令接口；后续命令同步 |

## 待定决策

- 开源许可证具体选型（待定）
- 混合信号反馈与通用网表的调度方案（Phase 2 细化）
- 插件分发与仓库机制（Phase 4 细化）
