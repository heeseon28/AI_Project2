import { describe, expect, it } from "vitest";
import { DEFAULT_PROPOSE, components, findFoodBoxes, iou, matchCount, proposeBoxes, TEMPLATE, type Box } from "./propose";

type RGB = [number, number, number];

/** W×H 회색 식판에 사각형들을 칠한 RGBA. fill이 함수면 픽셀마다 색을 정한다 */
function tray(W: number, H: number, rects: { x: number; y: number; w: number; h: number; fill: RGB | ((x: number, y: number) => RGB) }[]) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let c: RGB = [150, 152, 155];
      for (const r of rects)
        if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) c = typeof r.fill === "function" ? r.fill(x, y) : r.fill;
      data.set([...c, 255], (y * W + x) * 4);
    }
  return { data, width: W, height: H };
}

const near = (b: Box, want: Box) => expect(iou(b, want)).toBeGreaterThan(0.85);

describe("findFoodBoxes", () => {
  it("finds coloured food on a plain tray", () => {
    const px = tray(160, 120, [
      { x: 10, y: 10, w: 40, h: 30, fill: [200, 60, 40] }, // 김치
      { x: 90, y: 60, w: 50, h: 40, fill: [90, 140, 50] }, // 나물
    ]);
    const boxes = findFoodBoxes(px);
    expect(boxes).toHaveLength(2);
    near(boxes[0], { x: 90 / 160, y: 60 / 120, w: 50 / 160, h: 40 / 120 }); // 큰 것부터
    near(boxes[1], { x: 10 / 160, y: 10 / 120, w: 40 / 160, h: 30 / 120 });
  });

  it("finds textured food that has the tray's colour (rice)", () => {
    const grain = (x: number, y: number): RGB => ((x * 7 + y * 13) % 5 < 2 ? [235, 235, 230] : [120, 120, 118]);
    const boxes = findFoodBoxes(tray(160, 120, [{ x: 20, y: 30, w: 60, h: 50, fill: grain }]));
    expect(boxes).toHaveLength(1);
    near(boxes[0], { x: 20 / 160, y: 30 / 120, w: 60 / 160, h: 50 / 120 });
  });

  it("ignores specks smaller than a food", () => {
    const px = tray(160, 120, [
      { x: 30, y: 30, w: 2, h: 2, fill: [250, 250, 250] },
      { x: 100, y: 80, w: 3, h: 1, fill: [30, 30, 30] },
    ]);
    expect(findFoodBoxes(px)).toEqual([]);
  });

  it("keeps a single dish that fills the photo", () => {
    const px = tray(100, 100, [{ x: 2, y: 2, w: 96, h: 96, fill: (x, y) => ((x + y) % 3 ? [180, 90, 40] : [120, 50, 20]) }]);
    expect(findFoodBoxes(px)).toHaveLength(1);
  });
});

describe("proposeBoxes", () => {
  it("falls back to the layout template on an empty tray", () => {
    const p = proposeBoxes(tray(160, 120, []));
    expect(p.source).toBe("template");
    expect(p.boxes).toEqual(TEMPLATE);
    expect(p.boxes).not.toBe(TEMPLATE);
  });

  it("template boxes stay inside the photo", () => {
    for (const b of TEMPLATE) {
      expect(b.x + b.w).toBeLessThanOrEqual(1);
      expect(b.y + b.h).toBeLessThanOrEqual(1);
    }
  });
});

describe("helpers", () => {
  it("labels 8-connected blobs separately", () => {
    // 1 1 0 0
    // 0 1 0 1
    const m = Uint8Array.from([1, 1, 0, 0, 0, 1, 0, 1]);
    const c = components(m, 4, 2);
    expect(c.map((x) => x.area).sort()).toEqual([1, 3]);
  });

  it("matches boxes one to one by IoU", () => {
    const g = [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
    expect(matchCount([{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.01, y: 0, w: 0.5, h: 0.5 }], g, 0.5)).toBe(1);
    expect(matchCount(g, g, 0.5)).toBe(2);
  });
});

describe("touching foods", () => {
  it("splits side dishes joined by a thin bright line (tray wall reflection)", () => {
    const px = tray(160, 120, [
      { x: 10, y: 20, w: 40, h: 40, fill: [200, 60, 40] }, // 김치
      { x: 50, y: 38, w: 30, h: 3, fill: [250, 250, 250] }, // 칸 벽 반사
      { x: 80, y: 20, w: 40, h: 40, fill: [90, 140, 50] }, // 나물
    ]);
    const boxes = findFoodBoxes(px);
    expect(boxes).toHaveLength(2);
    const byX = [...boxes].sort((a, b) => a.x - b.x);
    near(byX[0], { x: 10 / 160, y: 20 / 120, w: 40 / 160, h: 40 / 120 });
    near(byX[1], { x: 80 / 160, y: 20 / 120, w: 40 / 160, h: 40 / 120 });
  });

  it("splits foods that touch through a narrow neck at the box edge", () => {
    const px = tray(160, 120, [
      { x: 10, y: 10, w: 40, h: 40, fill: [200, 60, 40] },
      { x: 50, y: 10, w: 20, h: 4, fill: [200, 60, 40] }, // 위쪽 가장자리를 따라 붙은 좁은 목
      { x: 70, y: 10, w: 40, h: 40, fill: [200, 60, 40] },
    ]);
    // 떼기는 기본으로 꺼져 있다(실제 식판은 칸 사이 식판 윗면이 경계가 된다). 켜면 좁은 목으로 붙은 같은 색 음식을 뗀다
    expect(findFoodBoxes(px, { ...DEFAULT_PROPOSE, split: 4 })).toHaveLength(2);
  });

  it("does not split one round food", () => {
    const disc = tray(160, 120, [{ x: 0, y: 0, w: 160, h: 120, fill: (x, y) => ((x - 80) ** 2 + (y - 60) ** 2 < 30 ** 2 ? [200, 150, 60] : [150, 152, 155]) }]);
    expect(findFoodBoxes(disc)).toHaveLength(1);
  });
});

describe("colour split", () => {
  it("separates differently coloured foods that touch with no gap", () => {
    const px = tray(160, 120, [
      { x: 20, y: 20, w: 50, h: 60, fill: [200, 60, 40] }, // 김치
      { x: 70, y: 20, w: 50, h: 60, fill: [90, 140, 50] }, // 나물, 바로 옆에 붙음
    ]);
    const boxes = [...findFoodBoxes(px)].sort((a, b) => a.x - b.x);
    expect(boxes).toHaveLength(2);
    near(boxes[0], { x: 20 / 160, y: 20 / 120, w: 50 / 160, h: 60 / 120 });
    near(boxes[1], { x: 70 / 160, y: 20 / 120, w: 50 / 160, h: 60 / 120 });
  });

  it("keeps one food with a shadow on it as one box", () => {
    const shade = (x: number): RGB => {
      const k = 0.6 + (0.4 * (x - 20)) / 80; // 왼쪽이 그늘
      return [Math.round(210 * k), Math.round(120 * k), Math.round(50 * k)];
    };
    expect(findFoodBoxes(tray(160, 120, [{ x: 20, y: 20, w: 80, h: 70, fill: shade }]))).toHaveLength(1);
  });

  it("keeps a mixed-colour food (salad) as one box", () => {
    const salad = (x: number, y: number): RGB =>
      (Math.floor(x / 6) + Math.floor(y / 6)) % 3 === 0 ? [210, 40, 40] : (Math.floor(x / 6) * 7 + Math.floor(y / 6)) % 4 === 0 ? [240, 220, 120] : [80, 160, 60];
    expect(findFoodBoxes(tray(160, 120, [{ x: 30, y: 20, w: 70, h: 70, fill: salad }]))).toHaveLength(1);
  });
});

describe("tray is not food", () => {
  it("does not box a tray that brightens across the photo", () => {
    // 왼쪽 어둡고 오른쪽 밝은 스테인리스 (조명). 192×144 = 실제 작업 크기
    const steel = (x: number): RGB => {
      const v = Math.round(60 + (160 * x) / 191);
      return [v, v + 2, v + 5];
    };
    const px = tray(192, 144, [
      { x: 0, y: 0, w: 192, h: 144, fill: (x) => steel(x) },
      { x: 60, y: 40, w: 40, h: 40, fill: [200, 60, 40] },
    ]);
    const boxes = findFoodBoxes(px);
    expect(boxes).toHaveLength(1);
    near(boxes[0], { x: 60 / 192, y: 40 / 144, w: 40 / 192, h: 40 / 144 });
  });

  it("does not box a long compartment wall", () => {
    const px = tray(160, 120, [
      { x: 10, y: 58, w: 140, h: 5, fill: [235, 236, 238] }, // 밝은 칸 벽
      { x: 30, y: 10, w: 40, h: 35, fill: [90, 140, 50] },
    ]);
    const boxes = findFoodBoxes(px);
    expect(boxes).toHaveLength(1);
    near(boxes[0], { x: 30 / 160, y: 10 / 120, w: 40 / 160, h: 35 / 120 });
  });

  it("does not box a small smooth grey patch of tray (shadow in one compartment)", () => {
    const px = tray(160, 120, [
      { x: 100, y: 70, w: 30, h: 25, fill: [85, 86, 89] }, // 그늘진 칸 (바닥색으로 뽑히기엔 작다)
      { x: 20, y: 20, w: 40, h: 35, fill: [200, 60, 40] },
    ]);
    expect(findFoodBoxes(px)).toHaveLength(1);
  });
});

describe("rice", () => {
  /** 2×2픽셀 밥알: 밝은 낱알과 그 사이 그늘이 섞인 흰 밥 (작업 크기의 2배 해상도 사진 기준) */
  const rice = (x: number, y: number): RGB => {
    const h = (((x >> 1) * 73856093) ^ ((y >> 1) * 19349663)) >>> 0;
    return h % 5 < 2 ? [252, 251, 247] : [214, 212, 203];
  };

  it("finds white rice on a white tray", () => {
    const px = tray(384, 288, [
      { x: 0, y: 0, w: 384, h: 288, fill: [238, 238, 235] }, // 흰 식판
      { x: 30, y: 150, w: 130, h: 100, fill: rice },
      { x: 220, y: 40, w: 100, h: 80, fill: [200, 60, 40] },
    ]);
    const boxes = findFoodBoxes(px);
    expect(boxes).toHaveLength(2);
    const r = boxes.find((b) => b.y > 0.4)!;
    near(r, { x: 30 / 384, y: 150 / 288, w: 130 / 384, h: 100 / 288 });
  });

  it("boxes all of the rice even where it looks smooth", () => {
    const px = tray(384, 288, [
      { x: 30, y: 60, w: 160, h: 140, fill: rice },
      { x: 80, y: 100, w: 50, h: 50, fill: [236, 235, 230] }, // 밥 가운데 매끈하게 뭉친 곳
    ]);
    const boxes = findFoodBoxes(px);
    expect(boxes).toHaveLength(1);
    near(boxes[0], { x: 30 / 384, y: 60 / 288, w: 160 / 384, h: 140 / 288 });
  });
});

describe.each([
  // 노란 조명 사진: 식판 윗면·금속·밥이 크림색 같은 색조
  { name: "cream tray", bgColor: [250, 250, 250] as RGB, top: [236, 228, 200] as RGB, rim: [190, 182, 155] as RGB, rice: [242, 236, 210] as RGB },
  // 흰 배경 위 밝은 스테인리스: 식판 윗면이 배경만큼 밝고, 밥 칸은 테두리 때문에 식판보다 어둡게 보인다
  { name: "white background, bright steel tray", bgColor: [252, 252, 252] as RGB, top: [244, 245, 246] as RGB, rim: [175, 177, 180] as RGB, rice: [238, 238, 234] as RGB },
])("real tray layout: $name", ({ bgColor, top, rim, rice }) => {
  const compartment = (x: number, y: number, w: number, h: number, food: RGB) => [
    { x, y, w, h, fill: rim },
    { x: x + 6, y: y + 6, w: w - 12, h: h - 12, fill: food },
  ];
  const px = () =>
    tray(384, 288, [
      { x: 0, y: 0, w: 384, h: 288, fill: bgColor }, // 사진 배경
      { x: 8, y: 8, w: 368, h: 272, fill: rim }, // 식판 바깥 테두리
      { x: 14, y: 14, w: 356, h: 260, fill: top },
      ...compartment(24, 24, 70, 90, [200, 60, 40]), // 김치
      ...compartment(102, 24, 70, 90, [90, 140, 50]), // 나물
      ...compartment(180, 24, 70, 90, [210, 190, 90]), // 콩나물
      ...compartment(24, 126, 150, 136, rice), // 밥: 식판 윗면과 거의 같은 색, 매끈함
      ...compartment(190, 126, 120, 136, [70, 80, 30]), // 국
      ...compartment(322, 70, 40, 190, top), // 빈 수저 칸 (길쭉)
    ]);

  it("boxes every food compartment, including rice that matches the tray, and not the utensil slot", () => {
    const boxes = findFoodBoxes(px());
    expect(boxes).toHaveLength(5);
    const rice = boxes.find((b) => b.y > 0.4 && b.x < 0.2)!;
    expect(iou(rice, { x: 30 / 384, y: 132 / 288, w: 138 / 384, h: 124 / 288 })).toBeGreaterThan(0.7);
    expect(boxes.some((b) => b.x > 0.8)).toBe(false);
  });
});
