# ArcEDA（在线电子设计与仿真平台）

面向专业硬件工程师的开源在线 EDA 平台。采用 Web 前端 + 可灵活部署的后端（支持本地、远程物理服务器、云服务器 VPS、多机分工部署与 Kubernetes），规划覆盖原理图设计、模拟/混合信号仿真、数字逻辑仿真与 PCB 设计，内置 MCP Server 供 AI Agent 调用，核心架构采用插件化设计以支持长期演进。

> 项目已完成 **Phase 0 工程底座**（契约与双端 codegen、TS/Python 黄金契约测试、微内核插件宿主、FastAPI 控制面骨架、React 双层 Canvas 原型与 Compose/CI），下一步进入 **Phase 1a（最小仿真闭环）**。

## 快速开始（本地开发）

```bash
# 1. 安装前后端工作区依赖（需 pnpm 与 uv）
pnpm install
uv sync --all-packages

# 2. 启动本地开发环境（API :8000 + Web :5173，默认 SQLite 零容器依赖）
./scripts/dev.sh

# 3. 契约生成与全量验证
./scripts/codegen.sh --check
uv run pytest -v
pnpm test
```

> 容器部署说明：`deploy/` 下为标准 OCI `Dockerfile` 与 `docker-compose*.yml`，Linux 物理机/云服务器可直接用 Docker Compose，macOS 本地可直接配合 **Kiri**（`runkiri.com`）、OrbStack 或 Colima 运行。

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [需求规格](docs/requirements.md) | 目标用户、功能需求（含阶段标注）、非功能需求、范围与非目标、验收标准 |
| [Phase 1 详细规格](docs/phase1-spec.md) | 坐标系与 KiCad 互通、符号快照与引脚映射、网络解析、MCP 语义工具、仿真与波形基线 |
| [系统架构](docs/architecture.md) | 总体架构、前后端模块、数据模型、API、仿真执行、MCP、单机/多机/K8s 部署 |
| [插件系统设计](docs/plugin-system.md) | 微内核边界、插件类型、清单规范、扩展点、生命周期、版本兼容 |
| [约束与设计原则](docs/constraints.md) | 技术栈约束、架构约束、安全与质量约束、反模式 |
| [路线图](docs/roadmap.md) | 分阶段里程碑、交付物、退出标准、风险与对策 |

## 核心决策速览

- **项目名称**：ArcEDA（包/协议前缀 `arceda`）
- **目标用户**：专业硬件工程师
- **项目性质**：开源项目 / 个人作品（具体开源许可证待定）
- **形态与部署**：浏览器 Web 前端 + 控制面与计算面解耦的后端；支持**本地**与**远程（物理服务器 / 云服务器 VPS / 多机按能力分工 / K8s）**部署；Phase 1 交付 Docker Compose 并保持天生 K8s 就绪，Phase 2 补齐官方 Helm Chart
- **核心能力**：原理图（mm 定点坐标 + 文档内嵌符号快照 + 橡胶筋拖动 + 点图看波形）、模拟/混合信号仿真、数字仿真（门级 + Verilog/HDL）、PCB（先复用 KiCad 生态，后演进自研布线器）
- **配套能力**：原创内置模拟库与模型管理、ERC/DRC、BOM/Gerber 导出、波形查看器（含 Bode 图、Pin 曲线对比与保极值降采样）与虚拟仪器、格式导入导出
- **AI 集成**：内置 MCP Server（Streamable HTTP `/mcp` + Bearer Token，兼容本地 stdio），提供拓扑摘要、视觉预览自检、语义连线与服务端电路指标直算
- **用户模型**：本地开发可无认证；远程 VPS 生产默认启用单用户口令登录，所有资源保留 `owner_id` 与 `AuthProvider` 抽象，便于后续平滑切换多用户
- **架构风格**：克制微内核的模块化单体 + Phase 1 起即“内置即插件”（Plugin API v0.1 → v1.0）+ 控制面与分布式 Worker 算力解耦
- **技术栈**：React + TypeScript + Canvas（`pnpm`）/ Python FastAPI + Celery + PostgreSQL（`uv`）/ ngspice、Verilator、Yosys、kicad-cli

## 规划中的仓库结构

```text
arceda/
├── README.md
├── docs/            # 设计与需求文档
├── schema/          # JSON Schema 数据契约（唯一事实源）
├── apps/
│   ├── web/         # React + TypeScript 前端
│   └── server/      # FastAPI 后端 + MCP Server + Workers
├── packages/        # 前端共享 TS 包（@arceda/*）
├── plugins/         # 内置插件与示例插件
├── deploy/          # Docker Compose、反代配置与 Helm Chart（P2）
└── scripts/         # 开发、代码生成与运维脚本
```

详细说明见 [系统架构](docs/architecture.md)。
