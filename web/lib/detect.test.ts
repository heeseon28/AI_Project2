import { describe, expect, it } from "vitest";
import { decode, type DetMeta } from "./detect";

// 앵커 3개 (320 픽셀 좌표). 0·1은 거의 겹치고, 2는 따로 떨어져 있다
const meta: DetMeta = {
  model_version: "t", size: 320, score: 0.5, nms: 0.55, weights: [10, 10, 5, 5], max: 30,
  anchors: [0, 0, 160, 160, 8, 8, 168, 168, 200, 200, 300, 300],
};
const zero = new Array(12).fill(0);

describe("decode", () => {
  it("returns the anchor as a ratio box when deltas are zero", () => {
    expect(decode(zero, [0.9, 0, 0], meta)).toEqual([{ x: 0, y: 0, w: 0.5, h: 0.5 }]);
  });

  it("drops low scores and keeps only the best of overlapping boxes", () => {
    const b = decode(zero, [0.7, 0.9, 0.6], meta);
    expect(b).toHaveLength(2);
    expect(b[0].x).toBeCloseTo(8 / 320); // 점수가 더 높은 1번이 남는다
    expect(b[1].x).toBeCloseTo(200 / 320);
  });

  it("applies box deltas like torchvision (centre shift, log size) and clips to the photo", () => {
    const d = [...zero];
    d[0] = 10 * 0.25; // 가로 중심을 앵커 폭의 1/4만큼 오른쪽으로
    d[2] = 5 * Math.log(2); // 폭 두 배
    const [b] = decode(d, [0.9, 0, 0], meta);
    expect(b.x).toBeCloseTo(0); // 중심 120, 폭 320 → 왼쪽은 −40에서 0으로 잘린다
    expect(b.x + b.w).toBeCloseTo(280 / 320);
  });
});
