import { test, expect } from "@playwright/test";
test("RC board rejects cross-net routes and restores project edits across contexts", async ({
  page,
  browser,
  request,
}) => {
  const project = await (
    await request.post("/api/v1/projects", { data: { name: "PCB " + Date.now() } })
  ).json();
  await page.route("**/api/v1/projects", (route) => route.fulfill({ json: [project] }));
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
  await expect(dialog.getByTestId("outline")).toBeVisible();
  const warning = dialog.getByTestId("drc-issue").filter({ hasText: "R1" });
  await warning.click();
  await expect(dialog.getByTestId("drc-marker")).toHaveCount(2);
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
  const resistor = dialog.getByTestId("footprint").filter({ hasText: "R1" });
  await resistor.locator("text").first().click();
  await dialog.getByTestId("package").selectOption("R0603");
  await expect(resistor).toContainText("R0603");
  await expect(warning).toHaveCount(0);
  await expect(dialog.getByTestId("drc-marker")).toHaveCount(0);
  await dialog.getByTestId("package").selectOption("R-DIN0207");
  await expect(count).toContainText("走线 1");
  const part = dialog.getByTestId("footprint").first();
  const before = await part.getAttribute("transform");
  await part.locator("text").first().click();
  const outline = dialog.getByTestId("outline");
  const box = (await outline.boundingBox())!;
  await outline.click({ position: { x: box.width * 0.3, y: box.height * 0.8 } });
  await expect(part).not.toHaveAttribute("transform", before!);
  const after = await part.getAttribute("transform");
  await dialog.getByText("关闭", { exact: true }).click();
  await open.click();
  await expect(part).toHaveAttribute("transform", after!);
  await expect(count).toContainText("走线 1");
  await pair.first().click();
  await outline.click({ position: { x: box.width * 0.55, y: box.height * 0.65 } });
  await expect(dialog.getByText("B.Cu", { exact: true })).toHaveAttribute("aria-pressed", "true");
  await outline.click({ position: { x: box.width * 0.7, y: box.height * 0.65 } });
  const solo = dialog.getByLabel("仅当前铜层");
  await solo.check();
  await expect(dialog.locator('[data-layer="B.Cu"]')).toHaveCount(0);
  await dialog.getByText("B.Cu", { exact: true }).click();
  await expect(dialog.locator('[data-layer="B.Cu"]')).toHaveCount(1);
  await solo.uncheck();
  await dialog.getByText("F.Cu", { exact: true }).click();
  const save = dialog.getByText("保存 PCB 到项目");
  await page.route("**/projects/*/documents", (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await save.click();
  await expect(dialog).toContainText("保存失败");
  await save.click();
  await expect(dialog).toContainText("项目已保存");
  const other = await browser.newContext();
  const peer = await other.newPage();
  await peer.route("**/api/v1/projects", (route) => route.fulfill({ json: [project] }));
  await peer.goto("/");
  const id = await open.getAttribute("data-pcb-document");
  await peer.locator(`[data-schematic="${id}"]`).click();
  await peer
    .locator('[data-pcb-document="' + (await open.getAttribute("data-pcb-document")) + '"]')
    .click();
  const second = peer.locator("dialog[open]");
  await expect(second.getByTestId("footprint").first()).toHaveAttribute("transform", after!);
  await expect(second.getByTestId("footprint").filter({ hasText: "R1" })).toContainText(
    "R-DIN0207",
  );
  await expect(second.getByTestId("pcb-count")).toContainText("走线 3");
  await expect(second.locator('[data-layer="B.Cu"]')).toHaveCount(1);
  await expect(second.locator('[aria-label="V2"]')).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await dialog.getByText("撤回末条走线").click();
    await dialog.getByText("删除末个孤立过孔").click();
  }
  await dialog.getByText("撤回末条走线").click();
  await save.click();
  await expect(dialog).toContainText("PCB r2");
  await second.getByTestId("footprint").filter({ hasText: "R1" }).locator("text").first().click();
  await second.getByTestId("package").selectOption("R0805");
  await second.getByText("撤回末条走线").click();
  await expect(second).toContainText("本地草稿未上传");
  await second.getByText("保存 PCB 到项目").click();
  await expect(second).toContainText("版本冲突");
  await second.getByText("关闭", { exact: true }).click();
  await peer.locator("[data-pcb-document]").click();
  await expect(second.getByText("下载旧草稿")).toBeVisible();
  await other.close();

  const path = "/api/v1/documents/" + id;
  const board = (await (await request.get("/api/v1/documents/pcb_" + id)).json()).content;
  expect(board.traces).toEqual([]);
  expect(board.positions.some((p: { footprint?: string }) => p.footprint === "R-DIN0207")).toBe(
    true,
  );
  board.positions = board.positions.map(({ x, y }: { x: number; y: number }) => ({ x, y }));
  const key = "arceda:pcb:1:" + JSON.stringify([id, board.signature]);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    key,
    JSON.stringify(board),
  ] as const);
  await dialog.getByText("关闭", { exact: true }).click();
  await open.click();
  await dialog.getByText(/导入旧本地草图/).click();
  await expect(resistor).toContainText("占位");
  await expect(dialog).toContainText("本地草稿未上传");
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toEqual(
    JSON.stringify(board),
  );
  // Route from R1.1 to the right, straight through the other resistor pad.
  const [, parts, pins] = JSON.parse(board.signature) as [
    string,
    { ref: string }[],
    { part: number; pin: string; group: number }[],
  ];
  const r = parts.findIndex((p) => p.ref === "R1");
  const a = pins.findIndex((p) => p.part === r && p.pin === "1");
  const b = pins.findIndex((p) => p.part !== r && p.group === pins[a]!.group);
  expect(b).toBeGreaterThanOrEqual(0);
  board.positions = parts.map((_, i) =>
    i === r
      ? { x: 12, y: 20, footprint: "R0603" }
      : i === pins[b]!.part
        ? { x: 50, y: 18 }
        : { x: 12 + i * 16, y: 42 },
  );
  board.traces = [[a, b]];
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    key,
    JSON.stringify(board),
  ] as const);
  await dialog.getByText("关闭", { exact: true }).click();
  await open.click();
  page.once("dialog", (prompt) => prompt.accept());
  await dialog.getByText(/导入旧本地草图/).click();
  const short = dialog.getByTestId("drc-issue").filter({ hasText: "异网短路" });
  await short.click();
  await expect(dialog.getByTestId("drc-marker")).toHaveCount(3);
  await dialog.getByText("撤回末条走线").click();
  await expect(short).toHaveCount(0);
  const sch = await (await request.get(path)).json();
  sch.content.sheets[0].components.forEach((c: { ref: string }) => (c.ref += "9"));
  expect(
    (
      await request.patch(path, { data: { baseRevision: sch.revision, content: sch.content } })
    ).ok(),
  ).toBeTruthy();
  await save.click();
  await expect(dialog).toContainText("原理图版本已变化");
  await page.reload();
  await page.locator(`[data-schematic="${id}"]`).click();
  await expect(open).toHaveAttribute("data-pcb-document", id!);
  await open.click();
  await expect(dialog).toContainText("网络或封装已变化");
  await expect(dialog).toContainText("新板未保存");
});

test("downloads mapped resistor CAM previews and BOM", async ({ page, request }) => {
  const project = await (
    await request.post("/api/v1/projects", { data: { name: "CAM " + Date.now() } })
  ).json();
  await page.route("**/api/v1/projects", (route) => route.fulfill({ json: [project] }));
  await page.route("**/examples/example-rc-lowpass", async (route) => {
    const example = await (await route.fetch()).json();
    const { id, revision, content } = example.schematic;
    const sheet = content.sheets[0];
    sheet.components = sheet.components.filter((c: { ref: string }) => c.ref === "R1");
    sheet.wires = [];
    sheet.labels = [];
    sheet.junctions = [];
    example.schematic = await (
      await request.patch("/api/v1/documents/" + id, {
        data: { baseRevision: revision, content, kind: "checkpoint" },
      })
    ).json();
    await route.fulfill({ json: example });
  });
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
  await dialog.locator("summary").filter({ hasText: "Gerber" }).click();
  await expect(dialog).toContainText("不支持占位");
  await dialog.getByTestId("footprint").locator("text").first().click();
  await dialog.getByTestId("package").selectOption("R-DIN0207");
  for (const [file, needle] of Object.entries({
    "F_Cu.gtl": "X6920000Y50000000D03",
    "B_Cu.gbl": "X17080000Y50000000D03",
    "Edge_Cuts.gko": "X72000000Y60000000D01",
    "PTH.drl": "T01C0.800000",
    "BOM.csv": '"R1","1k","builtin:R","R-DIN0207","1"',
  })) {
    const event = page.waitForEvent("download");
    await dialog.getByText("preview-" + file, { exact: true }).click();
    const download = await event;
    expect(download.suggestedFilename()).toBe("preview-" + file);
    const stream = await download.createReadStream();
    let data = "";
    for await (const chunk of stream) data += chunk;
    expect(data).toContain(needle);
  }
});
