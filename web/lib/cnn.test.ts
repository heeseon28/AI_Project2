import { describe, expect, it } from "vitest";
import { normalizeInto, topK } from "./cnn";
import { MODEL_INPUT } from "./tray";

const PLANE = MODEL_INPUT * MODEL_INPUT;

describe("CNN pre/post-processing", () => {
  it("normalizes RGBA pixels into CHW planes with ImageNet mean/std", () => {
    const rgba = new Uint8ClampedArray(PLANE * 4);
    rgba.set([255, 0, 124, 255]); // 첫 픽셀만 다르게
    const out = new Float32Array(2 * 3 * PLANE);
    normalizeInto(rgba, out, 3 * PLANE); // 두 번째 이미지 자리
    expect(out[0]).toBe(0); // 첫 이미지 자리는 그대로
    const at = (c: number, i: number) => out[3 * PLANE + c * PLANE + i];
    expect(at(0, 0)).toBeCloseTo((1 - 0.485) / 0.229, 5);
    expect(at(1, 0)).toBeCloseTo((0 - 0.456) / 0.224, 5);
    expect(at(2, 0)).toBeCloseTo((124 / 255 - 0.406) / 0.225, 5);
    expect(at(0, 1)).toBeCloseTo(-0.485 / 0.229, 5); // 두 번째 픽셀은 검정
  });

  it("returns softmax top-k in descending order", () => {
    const top = topK([1, 3, 2, 1000 - 1000], ["a", "b", "c", "d"], 3);
    expect(top.map((t) => t.name)).toEqual(["b", "c", "a"]);
    const z = Math.exp(1) + Math.exp(3) + Math.exp(2) + Math.exp(0);
    expect(top[0].prob).toBeCloseTo(Math.exp(3) / z, 6);
  });

  it("stays finite for large logits", () => {
    const top = topK([1000, 999], ["a", "b"], 2);
    expect(top[0].prob).toBeCloseTo(1 / (1 + Math.exp(-1)), 6);
  });
});
