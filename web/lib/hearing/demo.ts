// 로그인 없이 보는 "예시 식사" (저장하지 않는다). 영양값은 menus_seed.csv와 같다.
import { buildCase } from "./rules";
import type { MenuInfo } from "./schema";

const m = (id: number, name: string, kcal: number, carb: number, protein: number, fat: number, sodium: number, role: MenuInfo["role"], relation: MenuInfo["relation"]): MenuInfo => ({
  id, name, kcal, carb, protein, fat, sodium, role, relation,
});
const rice = m(1, "잡곡밥", 272.5, 58.4, 5.5, 1.0, 2.5, "staple", "accompany");
const soup = m(2, "미역국", 20, 1.8, 1.6, 1.2, 762, "soup", "accompany");
const donkatsu = m(3, "돈까스", 468, 28.9, 24.8, 28.2, 430.5, "main", "replace");
const jeyuk = m(4, "제육볶음", 201.9, 18.7, 21, 5, 649.3, "main", "replace");
const bulgogi = m(5, "불고기", 255, 12.9, 26.2, 10.5, 654, "main", "replace");
const kimchi = m(6, "배추김치", 15.2, 2.6, 0.8, 0.2, 220.4, "side", "accompany");
const salad = m(7, "그린샐러드", 101.5, 3.6, 0.8, 9.3, 51.8, "side", "accompany");
const egg = m(8, "계란말이", 145, 1.5, 9.2, 10.8, 770.4, "side", "accompany");
const spinach = m(9, "시금치나물", 37.5, 4.8, 2.4, 1.5, 330, "side", "accompany");

export const DEMO_CASE = buildCase({
  example: true,
  date: "예시",
  meal: "lunch",
  eaten: [{ menu: donkatsu, portion: 1 }, { menu: rice, portion: 1 }, { menu: soup, portion: 1 }, { menu: kimchi, portion: 1 }],
  offered: [rice, soup, donkatsu, jeyuk, bulgogi, kimchi, salad, egg, spinach],
  statuses: { 7: "not_eaten", 8: "not_eaten", 9: "not_eaten" },
  complete: true,
  daily: { kcal: 2200, carb: 300, protein: 60, fat: 60, sodium: 2300 },
  todayIntake: { kcal: 1300, carb: 170, protein: 40, fat: 40, sodium: 1600 },
  hasNextMenu: true,
});
