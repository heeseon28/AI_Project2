import { describe, expect, it } from "vitest";
import { normalize, rankFoods, spellings, substrings } from "./food-search";
import type { Food } from "./types";

const food = (name: string, code = name): Food => ({ code, name, origin: "", serving: "", kcal: 0, carb: 0, protein: 0, fat: 0, sodium: 0 });
const names = (fs: Food[]) => fs.map((f) => f.name);

describe("food search helpers", () => {
  it("ignores spaces, underscores and search wildcards", () => {
    expect(normalize(' 아욱 된장_국%*":')).toBe("아욱된장국");
  });

  it("adds the other spellings of the same dish", () => {
    expect(spellings("돈까스")).toEqual(["돈까스", "돈가스"]);
    expect(spellings("계란후라이")).toEqual(["계란후라이", "달걀후라이", "계란프라이", "달걀프라이"]);
    expect(spellings("된장국")).toEqual(["된장국"]);
  });

  it("lists every substring of a length once, across spellings", () => {
    expect(substrings(["유부장국"], 2)).toEqual(["유부", "부장", "장국"]);
    expect(substrings(["유부장국"], 4)).toEqual(["유부장국"]);
    expect(substrings(["김"], 2)).toEqual([]);
    expect(substrings(["돈까스", "돈가스"], 2)).toEqual(["돈까", "까스", "돈가", "가스"]);
  });

  it("puts the exact name first, then more overlap, then a matching dish type at the end", () => {
    const got = rankFoods([food("모듬회"), food("과일샐러드"), food("모듬과일")], ["모듬과일"], 2);
    expect(names(got)).toEqual(["모듬과일", "과일샐러드", "모듬회"]);
  });

  it("matches the other spelling exactly", () => {
    const got = rankFoods([food("피자_돈까스웨그 피자"), food("돈가스")], spellings("돈까스"), 3);
    expect(names(got)).toEqual(["돈가스", "피자_돈까스웨그 피자"]);
  });

  it("prefers dishes of the searched kind (김치 → 파김치 before 김치전)", () => {
    const got = rankFoods([food("김치전"), food("파김치"), food("된장국_무"), food("미소된장국")], ["김치"], 2);
    expect(names(got)).toEqual(["파김치", "김치전", "된장국_무", "미소된장국"]);
    expect(names(rankFoods([food("된장국_무"), food("된장국무침")], ["된장국"], 3))).toEqual(["된장국_무", "된장국무침"]);
  });

  it("shows each name once before the same name from other sources", () => {
    const got = rankFoods([food("쌀밥", "a"), food("쌀밥", "b"), food("흑미밥")], ["밥"], 1);
    expect(got.map((f) => f.code)).toEqual(["a", "흑미밥", "b"]);
  });
});
