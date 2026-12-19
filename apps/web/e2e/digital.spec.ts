import { test, expect } from "@playwright/test";
test("digital XOR switches and floating input", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-example-id="digital-xor"]').click();
  const panel = page.getByTestId("digital");
  await expect(panel).toContainText("Q1 OUT = 0");
  await panel.getByText("D1 · 0").click();
  await expect(panel).toContainText("Q1 OUT = 1");
  await panel.getByText("D2 · 0").click();
  await page.getByTestId("run-sim-btn").click();
  await expect(panel).toContainText("Q1 OUT = 0");
  await expect(page.getByRole("button", { name: /ERC .*\(0\)/ })).toBeVisible();
  await panel.getByRole("button", { name: "NOT", exact: true }).click();
  await page
    .locator("canvas")
    .first()
    .click({ position: { x: 460, y: 155 } });
  await expect(panel).toContainText("Floating");
});

test("late project list cannot replace an imported XOR document", async ({ page, request }) => {
  const project = await (
    await request.post("/api/v1/projects", { data: { name: "Race " + Date.now() } })
  ).json();
  const path = `/api/v1/projects/${project.id}/documents`;
  const name = "Older " + Date.now();
  const older = await request.post(path, { data: { name, kind: "schematic" } });
  expect(older.ok()).toBeTruthy();
  await page.route("**/api/v1/projects", (route) => route.fulfill({ json: [project] }));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let captured!: () => void;
  const snapshot = new Promise<void>((resolve) => {
    captured = resolve;
  });
  await page.route("**" + path, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    captured();
    await gate;
    await route.fulfill({ response });
  });
  await page.goto("/");
  await snapshot;
  await page.locator('[data-example-id="digital-xor"]').click();
  const panel = page.getByTestId("digital");
  await expect(panel).toContainText("Q1 OUT = 0");
  release();
  await expect(page.getByRole("button", { name: name + " r1", exact: true })).toBeVisible();
  await expect(panel).toContainText("Q1 OUT = 0");
  await panel.getByText("D1 · 0").click();
  await expect(panel).toContainText("Q1 OUT = 1");
});

test("DFF samples on rising edges, holds and resets its trace", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-example-id="digital-dff"]').click();
  const panel = page.getByTestId("digital");
  const step = page.getByTestId("digital-step");
  await expect(panel).toContainText("Q1 OUT = 0");
  await panel.getByText("D1 · 0").click();
  await expect(panel).toContainText("Q1 OUT = 0");
  await step.click();
  await expect(panel).toContainText("Q1 OUT = 1");
  await panel.getByText("D1 · 1").click();
  await step.click();
  await expect(panel).toContainText("Q1 OUT = 1");
  await step.click();
  await expect(panel).toContainText("Q1 OUT = 0");
  await expect(page.getByTestId("digital-wave").locator("path")).toHaveCount(16);
  await page.getByTestId("digital-reset").click();
  await expect(panel).toContainText("t = 0 ns");
  await expect(page.getByTestId("digital-wave").locator("path")).toHaveCount(4);
});
