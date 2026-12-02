import { describe, expect, it } from "vitest";
import { normalize, rankFoods, substrings } from "./food-search";
import type { Food } from "./types";

const food = (name: string): Food => ({ code: name, name, origin: "", serving: "", kcal: 0, carb: 0, protein: 0, fat: 0, sodium: 0 });

describe("food search helpers", () => {
  it("ignores spaces, underscores and search wildcards", () => {
    expect(normalize(" 아욱 된장_국%*")).toBe("아욱된장국");
  });

  it("lists every substring of a length once", () => {
    expect(substrings("유부장국", 2)).toEqual(["유부", "부장", "장국"]);
    expect(substrings("유부장국", 4)).toEqual(["유부장국"]);
    expect(substrings("김", 2)).toEqual([]);
  });

  it("puts the exact name first, then more overlap, then a matching dish type at the end", () => {
    const subs = substrings("모듬과일", 2);
    const got = rankFoods([food("모듬회"), food("과일샐러드"), food("모듬과일")], "모듬과일", subs);
    expect(got.map((f) => f.name)).toEqual(["모듬과일", "과일샐러드", "모듬회"]);
  });
});
