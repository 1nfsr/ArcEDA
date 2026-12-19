import { expect, test } from "@playwright/test";

test("ERC updates after adding a resistor and locates the floating pin", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-example-id="example-rc-lowpass"]').click();
  await expect(page.getByLabel("Saved simulation config")).toBeVisible();
  await page.getByRole("button", { name: /ERC · 电气检查 \(0\)/ }).click();
  const report = page.getByTestId("erc-report");
  await expect(report).toBeVisible();
  await page.getByRole("button", { name: /元件库/ }).click();
  await page.getByText("电阻", { exact: true }).click();
  await page
    .locator("canvas")
    .first()
    .click({ position: { x: 460, y: 155 } });
  await page.keyboard.press("Escape");
  await report.getByRole("button", { name: /引脚未连接.*R2\.1/ }).click();
  await expect(page.locator('input[value="R2"]')).toBeVisible();
});

for (const id of ["npn-ce-amp", "diode-rectifier", "opamp-inverting"]) {
  test(`ERC accepts ${id}`, async ({ page }) => {
    await page.goto("/");
    await page.locator(`[data-example-id="example-${id}"]`).click();
    await expect(page.getByLabel("Saved simulation config")).toBeVisible();
    await expect(page.getByRole("button", { name: /ERC · 电气检查/ })).toContainText("(0)");
  });
}
