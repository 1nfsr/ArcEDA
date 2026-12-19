import { test, expect } from "@playwright/test";
test("RC board rejects cross-net routes and restores local edits", async ({ page }) => {
  await page.goto("/");
  const imported = page.waitForResponse("**/examples/example-rc-lowpass");
  await page.locator('[data-example-id="example-rc-lowpass"]').click();
  const open = page.getByRole("button", { name: "PCB", exact: true });
  await expect(open).toHaveAttribute(
    "data-pcb-document",
    (await (await imported).json()).schematic.id,
  );
  await open.click();
  const dialog = page.locator("dialog[open]");
  const count = dialog.getByTestId("pcb-count");
  const initial = await count.innerText();
  const groups = await dialog
    .locator("[data-net]")
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-net")));
  const group = groups.find((g) => groups.indexOf(g) !== groups.lastIndexOf(g));
  const pair = dialog.locator(`[data-net="${group}"]`);
  await pair.first().click();
  await dialog.locator(`[data-net]:not([data-net="${group}"])`).first().click();
  await expect(count).toHaveText(initial);
  await pair.first().click();
  await pair.nth(1).click();
  await expect(count).toContainText("走线 1");
  const part = dialog.getByTestId("footprint").first();
  const before = await part.getAttribute("transform");
  await part.locator("text").click();
  const outline = dialog.getByTestId("outline");
  const box = (await outline.boundingBox())!;
  await outline.click({ position: { x: box.width * 0.3, y: box.height * 0.8 } });
  await expect(part).not.toHaveAttribute("transform", before!);
  const after = await part.getAttribute("transform");
  await dialog.getByText("关闭").click();
  await open.click();
  await expect(part).toHaveAttribute("transform", after!);
  await expect(count).toContainText("走线 1");
  await dialog.getByText("撤回末条走线").click();
  await expect(count).toHaveText(initial);
});
