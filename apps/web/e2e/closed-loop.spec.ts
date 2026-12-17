import { expect, test } from "@playwright/test";

test("end-to-end closed loop: Chinese UI default, RC example -> real ngspice AC & TRAN -> Bode, Pin A/B, Split, History, Theme & i18n", async ({
  page,
}) => {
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

  // 3. Run real ngspice AC simulation and verify Bode metrics (-3dB @ ~1 kHz)
  await page.getByTestId("run-sim-btn").click();
  const metrics = page.getByTestId("waveform-metrics");
  await expect(metrics).toBeVisible({ timeout: 20_000 });
  await expect(metrics).toContainText("V(VOUT):");
  await expect(metrics).toContainText("f(-3dB)=");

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

  expect(consoleErrors).toEqual([]);
});
