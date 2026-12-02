import type { Food } from "@/lib/types";

/** 띄어쓰기·밑줄과 검색 특수문자를 뺀 검색어. foods.search 열(0002)도 이름에서 띄어쓰기·밑줄을 뺀 값이다. */
export function normalize(q: string): string {
  return q.replace(/[\s_%*\\,.()]/g, "").slice(0, 30);
}

/**
 * 검색어의 길이 L 부분 문자열. 검색은 L = 전체 길이부터 2까지 줄여 가며 넓힌다.
 * DB에 없는 "브로콜리야채볶음"도 "브로콜리…", "유부장국"도 "유부…"까지 넓혀 비슷한 음식을 찾는다.
 */
export function substrings(term: string, L: number): string[] {
  return [...new Set(Array.from({ length: Math.max(0, term.length - L + 1) }, (_, i) => term.slice(i, i + L)))];
}

/**
 * 이름이 검색어와 같은 것 → 겹치는 부분 문자열이 많은 것 → 끝부분(한식 이름에서 음식 종류)이 겹치는 것.
 * 같은 점수 안에서는 들어온 순서(짧은 이름, 학식과 가까운 출처)를 지킨다.
 */
export function rankFoods(foods: Food[], term: string, subs: string[]): Food[] {
  const tail = subs[subs.length - 1];
  const score = (f: Food) => {
    const n = normalize(f.name);
    return (n === term ? 100 : 0) + 2 * subs.filter((s) => n.includes(s)).length + (n.includes(tail) ? 1 : 0);
  };
  return [...foods].sort((a, b) => score(b) - score(a));
}
