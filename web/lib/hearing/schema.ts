// 메뉴 청문회 입출력 계약 (PRD_MENU_HEARING.md 5·6절).
// 숫자·메뉴 이름은 LLM이 쓰지 않는다: 말풍선은 text / fact / menu 조각이고, fact·menu는 서버 스냅샷으로 바꿔 보여 준다.
import { z } from "zod";
import type { Meal, Nutrients } from "@/lib/types";

export const SCHEMA_VERSION = "1";
export const PROMPT_VERSION = "2";
/** 외부 AI로 보내는 항목 안내의 버전. 보내는 항목이 바뀌면 올려서 다시 동의받는다 */
export const CONSENT_VERSION = "1";

export type Role = "staple" | "main" | "side" | "soup" | "drink" | "unknown";
export type Relation = "replace" | "accompany" | "unknown";
export type MenuInfo = Nutrients & { id: number; name: string; role: Role; relation: Relation };
/** 식단표에 있었지만 기록에 없는 메뉴를 사용자가 확인한 결과 */
export const OFFERED_STATUS = ["not_eaten", "eaten_unlogged", "unavailable", "unknown"] as const;
export type OfferedStatus = (typeof OFFERED_STATUS)[number];

export type WitnessKind = "challenge_eaten" | "ask_choice" | "challenge_absent" | "supplement";
export type Witness = {
  id: string; // speaker_id
  kind: WitnessKind;
  menuRef: string; // "m12"
  facts: string[]; // 이 증인이 인용할 수 있는 fact id
  withdrawn?: boolean; // 품절·먹기 어려움으로 항의 철회
};

export const DECISIONS = ["choice_respected", "alternative_available", "claim_withdrawn", "insufficient_context", "correction_needed"] as const;
export type Decision = (typeof DECISIONS)[number];
export const ACTIONS = ["keep_choice", "edit_log", "next_menu", "none"] as const;
export type ActionId = (typeof ACTIONS)[number];

export const REASONS = ["tasty", "hungry", "no_time", "sold_out", "hard_to_eat", "other"] as const;
export type ReasonCode = (typeof REASONS)[number];
export const REASON_LABEL: Record<ReasonCode, string> = {
  tasty: "맛있어서",
  hungry: "배가 고파서",
  no_time: "시간이 없어서",
  sold_out: "품절이라서",
  hard_to_eat: "먹기 어려운 메뉴라서",
  other: "직접 말하기",
};

/** 서버가 계산해 고정한 사건 기록. 화면과 LLM 모두 이것만 본다 */
export type HearingCase = {
  example: boolean;
  date: string;
  meal: Meal;
  complete: boolean; // 이 기록이 그 끼니에 먹은 전부라고 확인했는가
  lowIntake: boolean; // 기록상 오늘 섭취가 적다: 저열량 메뉴가 몰아붙이지 않는다
  witnesses: Witness[];
  facts: Record<string, string>; // fact id → 화면 문구 (숫자 포함)
  menus: Record<string, string>; // menu ref → 메뉴 이름
  actions: ActionId[]; // 판결이 고를 수 있는 다음 행동
};

export type Part = { type: "text"; value: string } | { type: "fact"; id: string } | { type: "menu"; id: string };
export type Utterance = { speaker_id: string; parts: Part[]; evidence_ids: string[] };
export type Opening = { utterances: Utterance[] };
export type Verdict = { utterances: Utterance[]; decision_code: Decision; action_id: ActionId };

const PartSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), value: z.string().max(120) }),
  z.object({ type: z.literal("fact"), id: z.string().max(40) }),
  z.object({ type: z.literal("menu"), id: z.string().max(20) }),
]);
const UtteranceSchema = z.object({
  speaker_id: z.string().max(40),
  parts: z.array(PartSchema).min(1).max(12),
  evidence_ids: z.array(z.string().max(40)).max(6).default([]),
});

export const JUDGE = "judge";
const MAX_BUBBLE = 100; // 바꾼 뒤 말풍선 글자 수
const MAX_VERDICT = 160;
// 숫자·단위는 fact 조각으로만 (모델이 수치를 다시 쓰지 못하게)
// \p{N}: 전각·동그라미·분수 숫자(①, ½)까지 막는다
const NUMERIC = /\p{N}|kcal|칼로리|킬로|그램|밀리|%|퍼센트|인분|\bmg\b|\bg\b/iu;
// 사실 바로 뒤에 "라서·때문에·니까"를 붙이면 숫자가 선택의 이유처럼 지어진다 ("38 kcal라서 못 먹었어")
const FACT_AS_REASON = /^\s*(짜리)?(이)?(라서|니까|때문)/;
// 사람을 비난하거나 몸·굶기를 말하는 표현 (PRD 9절). 걸리면 응답 전체를 버리고 기본 대사로
const BANNED = /비만|뚱뚱|돼지|살찌|살쪄|살 ?빼|다이어트 ?실패|의지력|한심|굶어|굶으|굶기|굶자|운동으로 ?만회|운동해|폭식|게으|못생|체중|몸무게|질병|당뇨|죽어|죽을|멍청|바보|실패했/;

/** 조각을 화면 문구로 바꾼다 */
// 메뉴 이름 받침에 맞게 조사를 고른다 ("시금치나물가" → "시금치나물이")
const PAIRS: [string, string][] = [["이", "가"], ["을", "를"], ["은", "는"], ["과", "와"], ["이랑", "랑"], ["이야", "야"]];
function fixParticle(before: string, text: string) {
  const last = before.charCodeAt(before.length - 1) - 0xac00;
  if (last < 0 || last > 11171) return text; // 한글로 끝나지 않으면 그대로
  const jong = last % 28; // 받침 (0이면 없음, 8이면 ㄹ)
  const m = /^(으로|로|이랑|랑|이야|야|이|가|을|를|은|는|과|와)(?=[\s.,!?…~]|$)/.exec(text);
  if (!m) return text;
  let want = m[1];
  if (m[1] === "으로" || m[1] === "로") want = jong === 0 || jong === 8 ? "로" : "으로";
  else for (const [withJong, without] of PAIRS) if (m[1] === withJong || m[1] === without) want = jong ? withJong : without;
  return want + text.slice(m[1].length);
}

export function render(parts: Part[], c: Pick<HearingCase, "facts" | "menus">): string {
  let out = "";
  parts.forEach((p, i) => {
    const s = p.type === "text" ? p.value : p.type === "fact" ? (c.facts[p.id] ?? "") : (c.menus[p.id] ?? "");
    // 사실·메뉴 조각이 다른 사실·메뉴, 문장부호, 한글 바로 뒤에 붙으면 한 칸 띄운다 ("나돈까스" 방지) (사실 뒤 조사는 붙여 쓰므로 text는 그대로)
    const needsSpace = p.type !== "text" && out && !/\s$/.test(out) && (parts[i - 1].type !== "text" || /[?!.,~…가-힣]$/.test(out));
    // 메뉴·사실 바로 뒤 조사 앞의 띄어쓰기는 지운다 ("시금치나물 로" → "시금치나물로")
    let text = p.type === "text" && i > 0 && parts[i - 1].type !== "text" ? s.replace(/^\s+(?=(으로|로|을|를|이|가|은|는|와|과|도|의|랑|이랑|짜리)(?=[\s.,!?…~]|$))/, "") : s;
    if (p.type === "text" && i > 0 && parts[i - 1].type === "menu") text = fixParticle(out, text);
    out += (needsSpace ? " " : "") + text;
  });
  return out;
}

/** 한 말풍선 검사. 문제가 있으면 이유를 돌려준다 */
function checkUtterance(u: Utterance, c: HearingCase, allowedSpeakers: Set<string>, max: number): string | null {
  if (!allowedSpeakers.has(u.speaker_id)) return `speaker:${u.speaker_id}`;
  const w = c.witnesses.find((x) => x.id === u.speaker_id);
  // 판사는 모든 사실을 인용할 수 있다. 철회한 증인은 더 이상 수치를 들이밀지 않는다
  const citable = new Set(w ? (w.withdrawn ? [] : w.facts) : Object.keys(c.facts));
  // 메뉴 이름은 menu 조각으로만 (조사 맞춤·스냅샷 이름 보장). 한 글자 이름은 일반 낱말과 겹쳐 뺀다
  const names = Object.values(c.menus).filter((n) => n.length >= 2);
  for (const [i, p] of u.parts.entries()) {
    if (p.type === "text") {
      if (NUMERIC.test(p.value)) return "number_in_text";
      if (BANNED.test(p.value)) return "banned";
      if (names.some((n) => p.value.includes(n))) return "menu_in_text";
      if (i > 0 && u.parts[i - 1].type === "fact" && FACT_AS_REASON.test(p.value)) return "fact_as_reason";
    }
    if (p.type === "fact" && !citable.has(p.id)) return `fact:${p.id}`;
    if (p.type === "menu" && !(p.id in c.menus)) return `menu:${p.id}`;
  }
  for (const id of u.evidence_ids) if (!citable.has(id)) return `evidence:${id}`;
  // 사실을 줄줄이 읊지 않게: 증인은 사실 2개, 판사는 1개까지, 그리고 캐릭터의 말이 있어야 한다
  const facts = u.parts.filter((p) => p.type === "fact").length;
  if (facts > (u.speaker_id === JUDGE ? 1 : 2)) return "too_many_facts";
  const said = u.parts.reduce((n, p) => n + (p.type === "text" ? p.value.replace(/\s/g, "").length : 0), 0);
  if (said < 4) return "too_little_text";
  const text = render(u.parts, c).trim();
  if (!text) return "empty";
  if (text.length > max) return "too_long";
  return null;
}

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/** 증언 응답 검증: 증인마다 많아야 하나, 철회하지 않은 증인만 */
export function validateOpening(raw: unknown, c: HearingCase): Checked<Opening> {
  const r = z.object({ utterances: z.array(UtteranceSchema).min(1).max(3) }).safeParse(raw);
  if (!r.success) return { ok: false, error: `shape:${r.error.issues[0]?.path.join(".")}` };
  const speakers = new Set(c.witnesses.filter((w) => !w.withdrawn).map((w) => w.id));
  const seen = new Set<string>();
  for (const u of r.data.utterances) {
    const e = checkUtterance(u, c, speakers, MAX_BUBBLE);
    if (e) return { ok: false, error: e };
    if (seen.has(u.speaker_id)) return { ok: false, error: "duplicate_speaker" };
    seen.add(u.speaker_id);
  }
  return { ok: true, value: r.data };
}

/** 판결 응답 검증: 재반박 최대 2개(증인) + 판사 한 마디, 결정·행동은 서버가 허용한 것만 */
export function validateVerdict(raw: unknown, c: HearingCase, decisions: Decision[], target: string | null = null): Checked<Verdict> {
  const r = z
    .object({
      utterances: z.array(UtteranceSchema).min(1).max(3),
      decision_code: z.enum(DECISIONS),
      action_id: z.enum(ACTIONS),
    })
    .safeParse(raw);
  if (!r.success) return { ok: false, error: `shape:${r.error.issues[0]?.path.join(".")}` };
  const v = r.data;
  if (!decisions.includes(v.decision_code)) return { ok: false, error: `decision:${v.decision_code}` };
  if (v.action_id !== "none" && !c.actions.includes(v.action_id)) return { ok: false, error: `action:${v.action_id}` };
  const judge = v.utterances.filter((u) => u.speaker_id === JUDGE);
  if (judge.length !== 1 || v.utterances.at(-1)?.speaker_id !== JUDGE) return { ok: false, error: "judge_last" };
  // 철회한 증인도 "철회할게"라고 말할 수 있다. 변론이 한 증인을 짚었으면 그 증인만 재반박한다
  const witnesses = new Set(c.witnesses.map((w) => w.id).filter((id) => !target || !c.witnesses.some((w) => w.id === target) || id === target));
  for (const u of v.utterances) {
    const e = u.speaker_id === JUDGE ? checkUtterance(u, c, new Set([JUDGE]), MAX_VERDICT) : checkUtterance(u, c, witnesses, MAX_BUBBLE);
    if (e) return { ok: false, error: e };
  }
  return { ok: true, value: v };
}
