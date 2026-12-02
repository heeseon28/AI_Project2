import type { Food } from "@/lib/types";

/** 띄어쓰기·밑줄과 검색 특수문자(PostgREST or 필터 예약 문자 포함)를 뺀 검색어. foods.search 열(0002)도 이름에서 띄어쓰기·밑줄을 뺀 값이다. */
export function normalize(q: string): string {
  return q.replace(/[\s_%*\\,.:()"]/g, "").slice(0, 30);
}

// 같은 음식의 다른 표기. DB에도 두 표기가 섞여 있어서(생선까스·돈가스, 달걀후라이·달걀프라이) 양쪽을 다 찾는다. 쌍은 길이가 같다.
const SPELLINGS = [
  ["계란", "달걀"],
  ["까스", "가스"],
  ["후라이", "프라이"],
  ["소세지", "소시지"],
  ["쏘세지", "소시지"],
  ["쭈꾸미", "주꾸미"],
  ["짜장", "자장"],
  ["오뎅", "어묵"],
  ["쇠고기", "소고기"],
  ["닭도리탕", "닭볶음탕"],
];

/** 검색어와 그 다른 표기들 (검색어가 맨 앞). "돈까스" → ["돈까스", "돈가스"] */
export function spellings(term: string): string[] {
  const out = new Set([term]);
  for (const [a, b] of SPELLINGS)
    for (const t of [...out]) {
      if (t.includes(a)) out.add(t.replaceAll(a, b));
      if (t.includes(b)) out.add(t.replaceAll(b, a));
    }
  return [...out];
}

/**
 * 검색어(여러 표기)의 길이 L 부분 문자열. 검색은 L = 전체 길이부터 2까지 줄여 가며 넓힌다.
 * DB에 없는 "브로콜리야채볶음"도 "브로콜리…", "유부장국"도 "유부…"까지 넓혀 비슷한 음식을 찾는다.
 */
export function substrings(terms: string[], L: number): string[] {
  return [...new Set(terms.flatMap((t) => Array.from({ length: Math.max(0, t.length - L + 1) }, (_, i) => t.slice(i, i + L))))];
}

/**
 * 이름이 검색어와 같은 것 → 겹치는 부분 문자열이 많은 것 → 끝부분(한식 이름에서 음식 종류)이 겹치는 것.
 * 같은 점수 안에서는 들어온 순서(짧은 이름, 학식과 가까운 출처)를 지키고, 출처만 다른 같은 이름은 뒤로 보낸다.
 */
export function rankFoods(foods: Food[], terms: string[], L: number): Food[] {
  const subs = substrings(terms, L);
  const tails = terms.map((t) => t.slice(-L));
  const score = (f: Food) => {
    const n = normalize(f.name);
    const kind = normalize(f.name.split("_")[0]); // "된장국_무"는 된장국, "김치전"은 김치가 아니라 전
    return (
      (terms.includes(n) ? 100 : 0) +
      2 * subs.filter((s) => n.includes(s)).length +
      (tails.some((t) => n.includes(t)) ? 1 : 0) +
      (terms.some((t) => kind.endsWith(t)) ? 1 : 0)
    );
  };
  const seen = new Set<string>();
  const firsts: Food[] = [];
  const repeats: Food[] = [];
  for (const f of [...foods].sort((a, b) => score(b) - score(a))) {
    const n = normalize(f.name);
    (seen.has(n) ? repeats : firsts).push(f);
    seen.add(n);
  }
  return [...firsts, ...repeats];
}
