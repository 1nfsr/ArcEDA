import { describe, expect, it } from "vitest";
import { Camera, snapToGridMm } from "../src/editor-core/camera.js";

describe("Camera and grid snapping", () => {
  it("maps world mm to screen px and back losslessly", () => {
    const cam = new Camera(100, 50, 10);
    const screen = cam.worldToScreen({ x: 12.7, y: 25.4 });
    expect(screen).toEqual({ x: 227, y: 304 });
    const world = cam.screenToWorld(screen);
    expect(world.x).toBeCloseTo(12.7, 6);
    expect(world.y).toBeCloseTo(25.4, 6);
  });

  it("keeps cursor world point stationary during zoomAtScreen", () => {
    const cam = new Camera(120, 120, 12);
    const cursor = { x: 320, y: 240 };
    const before = cam.screenToWorld(cursor);
    cam.zoomAtScreen(cursor, 1.5);
    const after = cam.screenToWorld(cursor);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it("snaps coordinates to 1.27mm grid using micrometer fixed-point math", () => {
    expect(snapToGridMm({ x: 2.5, y: 3.9 }, 1.27)).toEqual({ x: 2.54, y: 3.81 });
  });
});
