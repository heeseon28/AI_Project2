// 메뉴 청문회 사건 만들기 (PRD 4·5절). 증인·숫자·철회는 전부 여기 코드가 정한다. LLM은 말만 만든다.
import { add } from "@/lib/nutrition";
import { mainFill, scoreMenu } from "@/lib/recommend";
import { MEAL_LABEL, type Meal, type Nutrients } from "@/lib/types";
import { JUDGE, type ActionId, type Decision, type HearingCase, type MenuInfo, type OfferedStatus, type ReasonCode, type Witness } from "./schema";

export type CaseInput = {
  example?: boolean;
  date: string;
  meal: Meal;
  eaten: { menu: MenuInfo; portion: number }[]; // 사용자가 확정한 식사 (같은 메뉴가 여러 줄이면 합친다)
  offered: MenuInfo[]; // 같은 날짜·끼니 식단표
  statuses: Record<number, OfferedStatus>; // 식단표에 있지만 기록에 없는 메뉴의 확인 결과
  complete: boolean;
  daily: Nutrients; // 하루 목표
  todayIntake: Nutrients; // 오늘 기록 합계 (이 끼니 포함)
  hasNextMenu: boolean;
};

const ROLE_LABEL = { staple: "밥", main: "주찬", side: "반찬", soup: "국", drink: "음료", unknown: "" } as const;
const NUTRIENT_KO = { kcal: "열량", carb: "탄수화물", protein: "단백질", fat: "지방" } as const;
const r0 = (v: number) => Math.round(v);
const kcal = (v: number) => `${r0(v)} kcal`;
const portionText = (p: number) => `${p}인분`;
export const menuRef = (m: { id: number }) => `m${m.id}`;

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}

/** 같은 끼니에 실제로 나온, 역할이 같은 메뉴들 (역할 미지정이면 비교하지 않는다) */
function peers(m: MenuInfo, offered: MenuInfo[]) {
  if (m.role === "unknown") return null;
  const g = offered.filter((o) => o.role === m.role);
  return g.length >= 3 ? g : null; // 3개 미만이면 "높은 편/낮은 편"을 말하지 않는다
}

/** 같은 메뉴가 여러 줄이면 양을 합친다 */
function merge(eaten: CaseInput["eaten"]) {
  const by = new Map<number, { menu: MenuInfo; portion: number }>();
  for (const e of eaten) {
    const cur = by.get(e.menu.id);
    by.set(e.menu.id, { menu: e.menu, portion: (cur?.portion ?? 0) + e.portion });
  }
  return [...by.values()];
}

export function buildCase(input: CaseInput): HearingCase {
  const eaten = merge(input.eaten);
  const facts: Record<string, string> = {};
  const menus: Record<string, string> = {};
  const witnesses: Witness[] = [];
  const mealName = MEAL_LABEL[input.meal];
  const total = eaten.reduce((s, e) => s + e.menu.kcal * e.portion, 0);
  for (const e of eaten) menus[menuRef(e.menu)] = e.menu.name;
  facts.MEAL_TOTAL = `이번 ${mealName} 기록 합계 추정 ${kcal(total)}`;
  // 기록상 오늘 섭취가 하루 목표의 35% 미만이면, 적게 먹은 걸 칭찬하거나 저열량 메뉴로 몰아붙이지 않는다
  const lowIntake = input.todayIntake.kcal < input.daily.kcal * 0.35;

  // 1) 먹은 메뉴: 같은 역할 중앙값의 1.25배 이상이고 100 kcal 이상 높으면 "높은 편". 기록한 열량 기여가 큰 순서
  const byContribution = [...eaten].sort((a, b) => b.menu.kcal * b.portion - a.menu.kcal * a.portion);
  const high = byContribution.find((e) => {
    const g = peers(e.menu, input.offered);
    if (!g) return false;
    const med = median(g.map((x) => x.kcal));
    return e.menu.kcal >= med * 1.25 && e.menu.kcal - med >= 100;
  });
  const eatenPick = high ?? (eaten.length >= 2 ? byContribution[0] : eaten[0]);
  if (eatenPick) {
    const n = witnesses.length + 1;
    const ids = [`EATEN_${n}_PORTION`, `EATEN_${n}_KCAL`];
    facts[ids[0]] = `기록한 양 ${portionText(eatenPick.portion)}`;
    facts[ids[1]] = `추정 ${kcal(eatenPick.menu.kcal * eatenPick.portion)}`;
    if (high) {
      const g = peers(high.menu, input.offered)!;
      ids.push(`EATEN_${n}_HIGH`, `GROUP_${n}_MEDIAN`);
      facts[`EATEN_${n}_HIGH`] = `같은 ${mealName} ${ROLE_LABEL[high.menu.role]} 중 1인분 열량이 높은 편 (1인분 ${kcal(high.menu.kcal)})`;
      facts[`GROUP_${n}_MEDIAN`] = `오늘 ${ROLE_LABEL[high.menu.role]} ${g.length}개의 1인분 중앙값 ${kcal(median(g.map((x) => x.kcal)))}`;
    } else if (eaten.length >= 2) {
      ids.push(`EATEN_${n}_SHARE`);
      facts[`EATEN_${n}_SHARE`] = `이번 기록 열량의 ${r0((100 * eatenPick.menu.kcal * eatenPick.portion) / Math.max(total, 1))}%`;
    }
    // 하나만 기록했으면 "비중이 크다"로 시비 걸지 않고 고른 이유만 묻는다
    witnesses.push({ id: `witness_eaten_${n}`, kind: high || eaten.length >= 2 ? "challenge_eaten" : "ask_choice", menuRef: menuRef(eatenPick.menu), facts: ids });
  }

  // 2) 안 먹은 메뉴: 식단표에 있고 사용자가 "안 먹었어요"라고 확인한 것만
  const eatenIds = new Set(eaten.map((e) => e.menu.id));
  const absent = input.offered.filter((o) => !eatenIds.has(o.id) && input.statuses[o.id] === "not_eaten");
  const deficit = deficitOf(input.daily, input.todayIntake);
  const helpful = (m: MenuInfo) => scoreMenu(m, deficit, input.daily) > 0;
  const lowOf = (m: MenuInfo) => {
    const g = peers(m, input.offered);
    if (!g || lowIntake) return null;
    const med = median(g.map((x) => x.kcal));
    return m.kcal <= med * 0.75 && med - m.kcal >= 50 ? { g, med } : null;
  };
  // 낮은 열량만으로는 나오지 않는다: 오늘 부족분에 도움이 되거나 곁들이는 메뉴여야 한다
  // 적게 먹은 날엔 가장 가벼운 메뉴가 아니라 부족분을 가장 채우는 메뉴를 부른다 (저열량으로 몰아붙이지 않게)
  const absentPick = absent
    .filter((m) => helpful(m) || m.relation === "accompany")
    .sort((a, b) => (lowIntake ? scoreMenu(b, deficit, input.daily) - scoreMenu(a, deficit, input.daily) : Number(!!lowOf(b)) - Number(!!lowOf(a)) || a.kcal - b.kcal))[0];
  if (absentPick) {
    const n = witnesses.length + 1;
    const ids = [`CANDIDATE_${n}_KCAL`, `CANDIDATE_${n}_OFFERED`, `CANDIDATE_${n}_NOT_EATEN`];
    menus[menuRef(absentPick)] = absentPick.name;
    facts[ids[0]] = `1인분 추정 ${kcal(absentPick.kcal)}`;
    facts[ids[1]] = `오늘 ${mealName} 식단에 있었음`;
    facts[ids[2]] = "안 먹음 확인";
    const low = lowOf(absentPick);
    if (low) {
      ids.push(`CANDIDATE_${n}_LOW`);
      facts[`CANDIDATE_${n}_LOW`] = `같은 ${mealName} ${ROLE_LABEL[absentPick.role]} ${low.g.length}개 중 1인분 열량이 낮은 편 (중앙값 ${kcal(low.med)})`;
    }
    witnesses.push({ id: `witness_absent_${n}`, kind: "challenge_absent", menuRef: menuRef(absentPick), facts: ids });
  }

  // 3) 영양 보완 후보: 안 먹은 메뉴 중 오늘 부족분을 가장 많이 채우는 것 (나트륨은 채우지 않는다)
  const supp = absent
    .filter((m) => m.id !== absentPick?.id)
    .map((m) => ({ m, s: scoreMenu(m, deficit, input.daily), f: mainFill(m, deficit, input.daily) }))
    .filter((x) => x.s > 0 && x.f)
    .sort((a, b) => b.s - a.s)[0];
  if (supp && witnesses.length < 3) {
    const n = witnesses.length + 1;
    const ids = [`SUPP_${n}_FILL`, `SUPP_${n}_KCAL`];
    menus[menuRef(supp.m)] = supp.m.name;
    facts[ids[0]] = `오늘 기록 기준 ${NUTRIENT_KO[supp.f!.key]} 부족분의 ${r0(supp.f!.ratio * 100)}%`;
    facts[ids[1]] = `1인분 추정 ${kcal(supp.m.kcal)}`;
    witnesses.push({ id: `witness_supp_${n}`, kind: "supplement", menuRef: menuRef(supp.m), facts: ids });
  }

  const actions: ActionId[] = ["keep_choice"];
  if (!input.example) actions.push("edit_log");
  if (input.hasNextMenu) actions.push("next_menu");
  return { example: !!input.example, date: input.date, meal: input.meal, complete: input.complete, lowIntake, witnesses, facts, menus, actions };
}

/** 오늘 기록 기준 부족분 (나트륨은 상한이라 부족분으로 쓰지 않는다) */
function deficitOf(daily: Nutrients, intake: Nutrients): Nutrients {
  const d = add(daily, intake, -1);
  return { kcal: Math.max(0, d.kcal), carb: Math.max(0, d.carb), protein: Math.max(0, d.protein), fat: Math.max(0, d.fat), sodium: 0 };
}

export type Defense = { reason: ReasonCode; target: string | null; text?: string };

/**
 * 변론 반영: 품절·먹기 어려움이 안 먹은 증인에게 붙으면 그 항의는 철회된다.
 * 판결이 고를 수 있는 결정도 여기서 정한다.
 */
export function applyDefense(c: HearingCase, d: Defense): { case: HearingCase; decisions: Decision[] } {
  const withdraw = (d.reason === "sold_out" || d.reason === "hard_to_eat") && d.target;
  const witnesses = c.witnesses.map((w) =>
    withdraw && w.id === d.target && w.kind !== "challenge_eaten" && w.kind !== "ask_choice" ? { ...w, withdrawn: true } : w,
  );
  const next = { ...c, witnesses };
  const decisions: Decision[] = ["choice_respected"];
  if (witnesses.some((w) => w.withdrawn)) decisions.push("claim_withdrawn");
  // 아직 철회 안 된 안 먹은 메뉴가 있으면 "다른 선택도 있었다"고 말할 수 있다 (적게 먹은 날은 빼고)
  if (!c.lowIntake && witnesses.some((w) => !w.withdrawn && (w.kind === "challenge_absent" || w.kind === "supplement"))) decisions.push("alternative_available");
  if (!c.complete || c.lowIntake) decisions.push("insufficient_context");
  return { case: next, decisions };
}

export { JUDGE };
