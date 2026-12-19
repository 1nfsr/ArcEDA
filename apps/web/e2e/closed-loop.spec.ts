import { expect, test } from "@playwright/test";

test("end-to-end closed loop: Chinese UI default, RC example -> real ngspice AC & TRAN -> Bode, Pin A/B, Split, History, Theme & i18n", async ({
  page,
}) => {
  const navigations: string[] = [];
  page.on("framenavigated", frame => {
    if (frame === page.mainFrame()) navigations.push(frame.url());
  });
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.goto("/");
  await expect(page.getByText("ArcEDA", { exact: true })).toBeVisible();
  // Default Chinese locale check
  await expect(page.getByText("项目与示例")).toBeVisible();

  // 1. Import built-in RC Low-Pass Filter classic example in 1 click (localized Chinese label)
  const rcExampleBtn = page.locator('[data-example-id="example-rc-lowpass"]');
  await expect(rcExampleBtn).toBeVisible({ timeout: 15_000 });
  await expect(rcExampleBtn).toContainText("一阶 RC 低通滤波器");
  await rcExampleBtn.click();

  // Verify library tab renders localized Chinese symbol names & switches to English cleanly
  await page.getByRole("button", { name: /元件库/ }).click();
  await expect(page.getByText("电阻", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "项目与示例" }).click();

  // 2. Verify saved simulation configs dropdown appears (1-to-many schematic <-> sim-config)
  const configSelect = page.getByLabel("Saved simulation config");
  await expect(configSelect).toBeVisible({ timeout: 10_000 });

  // Extend VIN on the real canvas using the default 12 px/mm view.
  const canvas = page.locator("canvas").first();
  const clickAt = (x: number, y: number) =>
    canvas.click({ position: { x: 100 + 12 * x, y: 80 + 12 * y } });
  await canvas.click({ position: { x: 120, y: 120 } });
  await page.keyboard.press("w");
  await clickAt(10.16, 15.24);
  await clickAt(10.16, 10.16);
  await page.keyboard.press("Escape");

  // 3. Run real ngspice AC simulation and verify Bode metrics (-3dB @ ~1 kHz)
  await page.getByTestId("run-sim-btn").click();
  const metrics = page.getByTestId("waveform-metrics");
  await expect(metrics).toBeVisible({ timeout: 20_000 });
  await expect(metrics).toContainText("V(VOUT):");
  await expect(metrics).toContainText("f(-3dB)=");

  const probe = page.getByTestId("probe-info");
  await clickAt(19.05, 15.24);
  await expect(probe).toContainText("电流不可用");

  // 4. Pin historical curve for A/B comparison
  await page.getByTestId("waveform-pin-btn").click();
  await expect(page.getByText(/📌 V\(VOUT\)/)).toBeVisible();

  // 5. Switch to TRAN saved simulation config and run transient simulation + Split Pane
  const options = await configSelect.locator("option").allTextContents();
  const tranLabel = options.find((t) => /Transient/i.test(t));
  expect(tranLabel).toBeTruthy();
  await configSelect.selectOption({ label: tranLabel! });
  await page.getByTestId("run-sim-btn").click();
  await expect(metrics).toContainText("RMS=", { timeout: 20_000 });
  await page.getByTestId("waveform-split-toggle").click();
  await expect(page.getByTestId("waveform-split-toggle")).toContainText("独立分窗");

  await clickAt(26.67, 15.24);
  await expect(probe).toContainText("I(R1) [A] · 1 → 2");
  const branch = page.getByRole("button", { name: "I(R1)", exact: true });
  await expect(branch).toHaveAttribute("aria-pressed", "true");
  const vin = page.getByRole("button", { name: "V(VIN)", exact: true });
  await expect(vin).toHaveAttribute("aria-pressed", "true");
  await clickAt(10.16, 12.7);
  await expect(vin).toHaveAttribute("aria-pressed", "false");
  await branch.click();
  await expect(probe).toContainText("I(R1)");
  await page.getByRole("button", { name: "V(VOUT)", exact: true }).click();
  await expect(probe).toContainText("V(VOUT)");

  // 6. Verify Revision History modal, Command Palette, Light Theme, and EN/ZH toggle
  await page.getByTestId("history-btn").click();
  await expect(page.getByTestId("revision-history-modal")).toBeVisible();
  await page.getByTestId("revision-history-close").click();

  await page.getByTestId("palette-btn").click();
  await expect(page.getByPlaceholder(/输入命令/i)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByTestId("theme-toggle").click();
  await expect(page.getByTestId("theme-toggle")).toContainText("☀");

  await page.getByTestId("locale-toggle").click();
  await expect(page.getByText("Project & Examples")).toBeVisible();

  expect(navigations).toEqual([page.url()]);
  expect(consoleErrors).toEqual([]);
});

test("custom model with reversed terminals and dual-screen probing", async ({ page }) => {
  const response = await page.request.post("/api/v1/libraries/import", {
    data: {
      format: "spice_model",
      libraryName: "Reverse",
      content: ".subckt REV OUT IN\nRseries IN OUT 1k\n.ends REV",
    },
  });
  expect(response.ok()).toBeTruthy();
  await page.goto("/");
  await page.locator('[data-example-id="example-rc-lowpass"]').click();
  await expect(page.getByLabel("Saved simulation config")).toBeVisible();
  const selectR = () =>
    page
      .locator("canvas")
      .first()
      .click({ position: { x: 420, y: 263 } });
  await selectR();
  await page.getByLabel("SPICE model").selectOption("REV");
  await page.getByLabel("SPICE pin 1").selectOption("2");
  await page.getByLabel("SPICE pin 2").selectOption("2");
  const apply = page.getByText("应用绑定");
  await expect(apply).toBeDisabled();
  await page.getByLabel("SPICE pin 2").selectOption("1");
  const saved = page.waitForResponse(
    (r) => r.url().includes("/documents/") && r.request().method() !== "GET",
  );
  await apply.click();
  const doc = await (await saved).json();
  expect(
    doc.content.sheets[0].components.find((c: { ref: string }) => c.ref === "R1").simOverride
      .pinOrder,
  ).toEqual(["2", "1"]);
  const result = await (
    await page.request.post(`/api/v1/documents/${doc.id}/validate`, { data: {} })
  ).json();
  expect(result.netlist).toMatch(/X\S*R1 VOUT VIN REV/i);
  await page.getByTestId("run-sim-btn").click();
  await expect(page.getByTestId("waveform-metrics")).toContainText("f(-3dB)=");
  const popup = page.waitForEvent("popup");
  await page.getByText(/独立弹窗/).click();
  const other = await popup;
  const channel = { name: "V(VOUT)", exact: true };
  await other.getByRole("button", channel).click();
  await expect(page.getByRole("button", channel)).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", channel).click();
  await expect(other.getByRole("button", channel)).toHaveAttribute("aria-pressed", "true");
});

test("MCP live watch and rollback in independent clients", async ({ page, browser, request }) => {
  const origin = "http://127.0.0.1:5175";
  const peer = await browser.newPage();
  const clients = [page, peer];
  await peer.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        if (String(url).includes("/ws/events"))
          window.addEventListener("disconnect-live", () => this.close(), { once: true });
      }
    };
  });
  await Promise.all(
    clients.map(async (p) => {
      const ready = p.waitForEvent("websocket", (ws) => ws.url().includes("/ws/events"));
      await p.goto(origin);
      await ready;
      await expect(p.getByText(/MCP 实时活动流/)).toBeVisible();
    }),
  );
  const reconnected = peer.waitForEvent("websocket", ws => ws.url().includes("/ws/events"))
    .then(ws => ws.waitForEvent("framereceived", frame => String(frame.payload).includes("connected")));
  await peer.evaluate(() => window.dispatchEvent(new Event("disconnect-live")));
  await reconnected;
  async function call(name: string, args: object) {
    const res = await request.post("http://127.0.0.1:8002/mcp", {
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
    const data = await res.json();
    expect(data.result?.structuredContent, JSON.stringify(data)).toBeTruthy();
    return data.result.structuredContent;
  }
  const { schematicId: documentId } = await call("create_project", { name: "Live" + Date.now() });
  await call("place_and_connect_circuit", {
    documentId,
    components: [{ symbol: "builtin:R", ref: "R1", value: "1k", pins: { "1": "IN", "2": "GND" } }],
  });
  for (const p of clients) {
    await p.getByText(/MCP 实时活动流/).click();
    await expect(p.getByText(/一键回退到 r1/)).toBeEnabled();
  }
  await page.getByText(/一键回退到 r1/).click();
  for (const p of clients) await expect(p.getByText("已保存 r3")).toBeVisible();
  const restored = await (await request.get(`${origin}/api/v1/documents/${documentId}`)).json();
  expect(restored.content.sheets[0].components).toHaveLength(0);
  await peer.close();
});
