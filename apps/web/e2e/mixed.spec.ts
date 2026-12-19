import { test, expect } from "@playwright/test";
test("RC threshold drives inverted RC load", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^(Mixed|混合信号)$/ }).click();
  await page.locator('[data-example-id="mixed"]').click();
  const rows = page.getByTestId("mixed-wave").getByRole("row");
  await expect(rows).toHaveCount(301);
  await expect(rows.first()).toContainText("3.3000 V");
  await expect(rows.nth(11)).toContainText("0 → 1");
  await expect(rows.nth(12)).toContainText("1 → 0");
  await expect(rows.nth(211)).toContainText("1 → 0");
  await expect(rows.nth(212)).toContainText("0 → 1");
  expect(parseFloat(await rows.nth(28).locator("td").last().innerText())).toBeCloseTo(1.21, 1);
});
