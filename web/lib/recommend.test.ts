import { describe, expect, it } from "vitest";
import { ZERO } from "@/lib/nutrition";
import { mainFill, recommend } from "@/lib/recommend";

describe("추천 이유 (mainFill)", () => {
  const daily = { kcal: 2000, carb: 250, protein: 100, fat: 60, sodium: 2000 };
  const menu = { kcal: 500, carb: 50, protein: 20, fat: 15, sodium: 500 };

  it("단백질이 부족하면 단백질을 이유로 든다", () => {
    expect(mainFill(menu, { ...ZERO, kcal: 1000, protein: 80 }, daily)).toEqual({ key: "protein", ratio: 0.25 });
  });
  it("단백질이 충분하면 다른 부족 영양소를 든다", () => {
    expect(mainFill(menu, { ...ZERO, kcal: 400 }, daily)).toEqual({ key: "kcal", ratio: 1 });
  });
  it("채울 부족분이 없으면 null", () => {
    expect(mainFill(menu, ZERO, daily)).toBeNull();
  });
  it("추천 결과에 이유가 붙는다", () => {
    const row = { date: "2026-11-19", meal: "dinner" as const, corner: "A", menu: { ...menu, id: 1, name: "m1", price: null, model_class_id: null } };
    expect(recommend([row], { ...ZERO, protein: 40 }, daily)[0].fill).toEqual({ key: "protein", ratio: 0.5 });
  });
});
