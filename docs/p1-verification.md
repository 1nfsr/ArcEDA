# ArcEDA P1 本地验证

保留既有工作区改动和 P0。测试使用本机临时库或 Playwright 的 e2e_test.db、回环地址和本地 ngspice，未发布或操作生产环境。

## 模型绑定

在元件库导入 KiCad 符号与 SPICE 文件后，选中原理图元件，在属性栏选择模型并逐端子指定符号引脚，点击「应用绑定」。选择符号默认值并应用可清除覆盖。模型按当前用户的库名称解析，避免重名。支持 .subckt 及 D、NPN、PNP、NMOS、PMOS、SW 常见 .model 端序。依赖用户模型库，单独迁移文档时需一并迁移模型。

- 浏览器用例把 RC 示例 R1 绑定为 REV，重复引脚不能提交。自动保存返回 [2,1]，校验网表含 XR1 VOUT VIN REV，真实 AC 仿真显示截止频率。
- 后端 test_kicad_reverse_binding 导入无默认仿真配置的 KiCad U1 和二倍增益缓冲器 BUF。缺针、重复、未知引脚均报 invalid_pin_order。反序生成 XU1 VOUT VIN BUF，ngspice 测量通过 6.02 ± 0.05 dB 和 950–1050 Hz 断言。

## 联动与回退

- Playwright 在 Chromium 主窗口打开独立波形窗口，两边依次切换 V(VOUT)，对侧按钮状态随之变化。窗口按主页面隔离 BroadcastChannel。
- 两个独立浏览器上下文连接同一个本地 API。经 HTTP /mcp 创建项目并布置 R1，两端均可回退 r2。一个客户端恢复 r1，双方显示已保存 r3，读取服务端确认元件为空。未保存时暂停自动跟随，过期事件禁用回退。
- 未验证物理双显示器、跨机器、多个 API 进程或远程 Worker。波形弹窗依赖同源浏览器，MCP 验证使用进程内事件总线。

## 回归结果

- uv run pytest -q 通过 25 项，有 Starlette TestClient 弃用警告。
- pnpm test 通过 core 7 项、web 11 项。
- apps/web 下 pnpm test:e2e 通过 3 项。一次用例切换时 Vite 记录 WebSocket ECONNRESET，后续连接和断言通过。
- pnpm build、pnpm lint、修改范围内的 Ruff 检查及 git diff --check 通过。uv build --package arceda-server 在临时目录生成 wheel 和源码包。
