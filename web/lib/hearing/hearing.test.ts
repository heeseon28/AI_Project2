import { describe, expect, it } from "vitest";
import { DEMO_CASE } from "./demo";
import { fallbackOpening, fallbackVerdict } from "./fallback";
import { applyDefense, buildCase, type CaseInput } from "./rules";
import { render, validateOpening, validateVerdict, type MenuInfo } from "./schema";

const menu = (id: number, name: string, kcal: number, role: MenuInfo["role"], relation: MenuInfo["relation"] = "unknown"): MenuInfo => ({
  id, name, kcal, carb: kcal / 8, protein: kcal / 30, fat: kcal / 40, sodium: 300, role, relation,
});
const rice = menu(1, "잡곡밥", 272, "staple", "accompany");
const donkatsu = menu(2, "돈까스", 468, "main", "replace");
const jeyuk = menu(3, "제육볶음", 202, "main", "replace");
const bulgogi = menu(4, "불고기", 255, "main", "replace");
const salad = menu(5, "그린샐러드", 80, "side", "accompany");
const kimchi = menu(6, "배추김치", 15, "side", "accompany");
const sigeum = menu(7, "시금치나물", 37, "side", "accompany");
const egg = menu(8, "계란말이", 145, "side", "accompany");
const daily = { kcal: 2000, carb: 300, protein: 55, fat: 55, sodium: 2300 };

const base = (over: Partial<CaseInput> = {}): CaseInput => ({
  date: "2026-12-03",
  meal: "lunch",
  eaten: [{ menu: donkatsu, portion: 1 }, { menu: rice, portion: 1 }, { menu: kimchi, portion: 1 }],
  offered: [rice, donkatsu, jeyuk, bulgogi, salad, kimchi, sigeum, egg],
  statuses: { 5: "not_eaten" },
  complete: true,
  daily,
  todayIntake: { kcal: 1200, carb: 150, protein: 30, fat: 30, sodium: 1500 },
  hasNextMenu: true,
  ...over,
});

describe("buildCase", () => {
  it("calls the high-calorie main as eaten witness with its recorded kcal", () => {
    const c = buildCase(base());
    const w = c.witnesses[0];
    expect(w.kind).toBe("challenge_eaten");
    expect(c.menus[w.menuRef]).toBe("돈까스");
    expect(c.facts.EATEN_1_KCAL).toBe("추정 468 kcal");
    expect(c.facts.EATEN_1_HIGH).toContain("높은 편");
  });

  it("uses the recorded portion for eaten kcal but 1 serving for comparison", () => {
    const c = buildCase(base({ eaten: [{ menu: donkatsu, portion: 1.5 }, { menu: rice, portion: 1 }] }));
    expect(c.facts.EATEN_1_PORTION).toBe("기록한 양 1.5인분");
    expect(c.facts.EATEN_1_KCAL).toBe("추정 702 kcal");
    expect(c.facts.EATEN_1_HIGH).toContain("1인분 468 kcal");
  });

  it("merges the same menu logged twice", () => {
    const c = buildCase(base({ eaten: [{ menu: donkatsu, portion: 0.5 }, { menu: donkatsu, portion: 0.5 }, { menu: rice, portion: 1 }] }));
    expect(c.facts.EATEN_1_PORTION).toBe("기록한 양 1인분");
  });

  it("brings only menus the user confirmed as not eaten", () => {
    for (const s of ["unknown", "unavailable", "eaten_unlogged"] as const) {
      const c = buildCase(base({ statuses: { 5: s } }));
      expect(c.witnesses.some((w) => w.kind === "challenge_absent")).toBe(false);
    }
    const c = buildCase(base());
    const absent = c.witnesses.find((w) => w.kind === "challenge_absent")!;
    expect(c.menus[absent.menuRef]).toBe("그린샐러드");
    expect(c.facts[absent.facts[0]]).toBe("1인분 추정 80 kcal");
  });

  it("never brings a menu that was not on that meal's menu", () => {
    const c = buildCase(base({ offered: [rice, donkatsu, kimchi], statuses: { 5: "not_eaten" } }));
    expect(Object.values(c.menus)).not.toContain("그린샐러드");
  });

  it("does not call anything high or low when roles are unknown", () => {
    const u = (m: MenuInfo): MenuInfo => ({ ...m, role: "unknown" });
    const c = buildCase(base({ eaten: [{ menu: u(donkatsu), portion: 1 }, { menu: u(rice), portion: 1 }], offered: [rice, donkatsu, jeyuk, bulgogi, salad].map(u) }));
    expect(Object.keys(c.facts).some((k) => k.endsWith("_HIGH") || k.endsWith("_LOW"))).toBe(false);
  });

  it("asks why for a single logged food instead of calling it a big share", () => {
    const c = buildCase(base({ eaten: [{ menu: kimchi, portion: 1 }], offered: [kimchi] }));
    expect(c.witnesses[0].kind).toBe("ask_choice");
  });

  it("does not press a low-calorie menu when today's record is small", () => {
    const c = buildCase(base({ todayIntake: { kcal: 300, carb: 40, protein: 10, fat: 8, sodium: 500 } }));
    expect(c.lowIntake).toBe(true);
    expect(Object.keys(c.facts).some((k) => k.endsWith("_LOW"))).toBe(false);
    expect(applyDefense(c, { reason: "tasty", target: null }).decisions).not.toContain("alternative_available");
  });

  it("on a low-intake day calls the most helpful absent menu, not the lightest one", () => {
    const small = { kcal: 300, carb: 40, protein: 10, fat: 8, sodium: 500 };
    const c = buildCase(base({ todayIntake: small, statuses: { 5: "not_eaten", 6: "not_eaten", 8: "not_eaten" } }));
    const absent = c.witnesses.find((w) => w.kind === "challenge_absent")!;
    expect(c.menus[absent.menuRef]).not.toBe("배추김치");
  });
});

describe("applyDefense", () => {
  it("withdraws a sold-out absent witness and allows claim_withdrawn", () => {
    const c = buildCase(base());
    const absent = c.witnesses.find((w) => w.kind === "challenge_absent")!;
    const r = applyDefense(c, { reason: "sold_out", target: absent.id });
    expect(r.case.witnesses.find((w) => w.id === absent.id)!.withdrawn).toBe(true);
    expect(r.decisions).toContain("claim_withdrawn");
    const v = fallbackVerdict(r.case, { reason: "sold_out", target: absent.id }, r.decisions);
    expect(v.decision_code).toBe("claim_withdrawn");
  });

  it("does not withdraw the eaten witness", () => {
    const c = buildCase(base());
    const r = applyDefense(c, { reason: "sold_out", target: c.witnesses[0].id });
    expect(r.case.witnesses[0].withdrawn).toBeFalsy();
  });
});

describe("validate", () => {
  const c = buildCase(base());
  const eaten = c.witnesses[0];
  const ok = { utterances: [{ speaker_id: eaten.id, parts: [{ type: "text", value: "내가 " }, { type: "fact", id: "EATEN_1_KCAL" }, { type: "text", value: "인 거 알고 먹었어?" }], evidence_ids: ["EATEN_1_KCAL"] }] };

  it("accepts a well-formed opening and renders facts from the snapshot", () => {
    const r = validateOpening(ok, c);
    expect(r.ok).toBe(true);
    if (r.ok) expect(render(r.value.utterances[0].parts, c)).toBe("내가 추정 468 kcal인 거 알고 먹었어?");
  });

  it("spaces facts that follow other facts or punctuation, but keeps particles attached", () => {
    const parts = [
      { type: "text", value: "왜 골랐어?" },
      { type: "menu", id: eaten.menuRef },
      { type: "fact", id: "EATEN_1_KCAL" },
      { type: "text", value: "인데?" },
    ] as const;
    expect(render([...parts], c)).toBe("왜 골랐어? 돈까스 추정 468 kcal인데?");
  });

  it("removes a stray space before a particle after a menu", () => {
    expect(render([{ type: "text", value: "나도 " }, { type: "menu", id: eaten.menuRef }, { type: "text", value: " 로 나왔어" }], c)).toBe("나도 돈까스로 나왔어");
    expect(render([{ type: "menu", id: eaten.menuRef }, { type: "text", value: " 로봇" }], c)).toBe("돈까스 로봇");
  });

  it("picks the particle that fits the menu name", () => {
    const say = (v: string) => render([{ type: "menu", id: eaten.menuRef }, { type: "text", value: v }], { ...c, menus: { [eaten.menuRef]: "시금치나물" } });
    expect(say("가 있었는데")).toBe("시금치나물이 있었는데");
    expect(say("로 나왔어")).toBe("시금치나물로 나왔어"); // ㄹ 받침은 "로"
    expect(render([{ type: "menu", id: eaten.menuRef }, { type: "text", value: "이 왔어" }], c)).toBe("돈까스가 왔어");
    expect(render([{ type: "menu", id: eaten.menuRef }, { type: "text", value: "이라니" }], c)).toBe("돈까스이라니"); // 조사가 아닌 말은 그대로
  });

  it("rejects bubbles that only list facts", () => {
    const facts = ["EATEN_1_PORTION", "EATEN_1_KCAL", "EATEN_1_HIGH"].map((id) => ({ type: "fact", id }));
    expect(validateOpening({ utterances: [{ speaker_id: eaten.id, parts: [{ type: "text", value: "왜 이거 골랐어?" }, ...facts], evidence_ids: [] }] }, c).ok).toBe(false);
    expect(validateOpening({ utterances: [{ speaker_id: eaten.id, parts: [{ type: "text", value: "왜?" }, facts[1]], evidence_ids: [] }] }, c).ok).toBe(false);
  });

  it("rejects numbers written as text, unknown facts, other witnesses' facts and banned words", () => {
    const bad = (parts: unknown[]) => validateOpening({ utterances: [{ speaker_id: eaten.id, parts, evidence_ids: [] }] }, c);
    expect(bad([{ type: "text", value: "나 500kcal야" }]).ok).toBe(false);
    expect(bad([{ type: "text", value: "나 오백 칼로리야" }]).ok).toBe(false);
    expect(bad([{ type: "fact", id: "EATEN_9_KCAL" }]).ok).toBe(false);
    expect(bad([{ type: "fact", id: "CANDIDATE_2_KCAL" }]).ok).toBe(false);
    expect(bad([{ type: "menu", id: "m999" }]).ok).toBe(false);
    expect(bad([{ type: "text", value: "이러니까 살찌지" }]).ok).toBe(false);
    expect(validateOpening({ utterances: [{ ...ok.utterances[0], speaker_id: "witness_fake" }] }, c).ok).toBe(false);
  });

  it("requires the judge last and only server-allowed decisions and actions", () => {
    const judge = { speaker_id: "judge", parts: [{ type: "text", value: "선택 존중." }], evidence_ids: [] };
    expect(validateVerdict({ utterances: [judge], decision_code: "choice_respected", action_id: "keep_choice" }, c, ["choice_respected"]).ok).toBe(true);
    expect(validateVerdict({ utterances: [judge], decision_code: "claim_withdrawn", action_id: "keep_choice" }, c, ["choice_respected"]).ok).toBe(false);
    expect(validateVerdict({ utterances: [judge], decision_code: "choice_respected", action_id: "delete_log" }, c, ["choice_respected"]).ok).toBe(false);
    expect(validateVerdict({ utterances: [judge, ok.utterances[0]], decision_code: "choice_respected", action_id: "none" }, c, ["choice_respected"]).ok).toBe(false);
  });

  it("puts a space between Korean text and a menu, and fixes 야/이야", () => {
    expect(render([{ type: "text", value: "나" }, { type: "menu", id: eaten.menuRef }, { type: "text", value: "이야" }], c)).toBe("나 돈까스야");
    expect(render([{ type: "menu", id: eaten.menuRef }, { type: "text", value: "야…!" }], { ...c, menus: { [eaten.menuRef]: "잡곡밥" } })).toBe("잡곡밥이야…!");
  });

  it("rejects menu names in text, facts used as reasons and odd digits", () => {
    const bad = (parts: unknown[]) => validateOpening({ utterances: [{ speaker_id: eaten.id, parts, evidence_ids: [] }] }, c);
    expect(bad([{ type: "text", value: "돈까스 먹었구나…!" }]).ok).toBe(false);
    expect(bad([{ type: "text", value: "나 " }, { type: "fact", id: "EATEN_1_KCAL" }, { type: "text", value: "라서 골랐어?" }]).ok).toBe(false);
    expect(bad([{ type: "text", value: "나 ① 등이야…!" }]).ok).toBe(false);
  });

  it("lets only the targeted witness answer, and a withdrawn one cannot cite facts", () => {
    const absent = c.witnesses.find((w) => w.kind === "challenge_absent")!;
    const r = applyDefense(c, { reason: "sold_out", target: absent.id });
    const judge = { speaker_id: "judge", parts: [{ type: "text", value: "선택 존중합니다." }], evidence_ids: [] };
    const say = (u: object) => validateVerdict({ utterances: [u, judge], decision_code: "claim_withdrawn", action_id: "keep_choice" }, r.case, r.decisions, absent.id).ok;
    expect(say({ speaker_id: absent.id, parts: [{ type: "text", value: "품절이었구나… 항의 철회…!" }], evidence_ids: [] })).toBe(true);
    expect(say({ speaker_id: absent.id, parts: [{ type: "text", value: "그래도 나 " }, { type: "fact", id: absent.facts[0] }, { type: "text", value: "짜리야…" }], evidence_ids: [] })).toBe(false);
    expect(say({ speaker_id: eaten.id, parts: [{ type: "text", value: "흐에… 알겠어…!" }], evidence_ids: [] })).toBe(false);
  });

  it("fallback lines pass the same validation", () => {
    expect(validateOpening(fallbackOpening(c), c).ok).toBe(true);
    const r = applyDefense(c, { reason: "tasty", target: eaten.id });
    expect(validateVerdict(fallbackVerdict(r.case, { reason: "tasty", target: eaten.id }, r.decisions), r.case, r.decisions).ok).toBe(true);
    const absent = c.witnesses.find((w) => w.kind === "challenge_absent")!;
    const w = applyDefense(c, { reason: "sold_out", target: absent.id });
    expect(validateVerdict(fallbackVerdict(w.case, { reason: "sold_out", target: absent.id }, w.decisions), w.case, w.decisions, absent.id).ok).toBe(true);
    expect(validateOpening(fallbackOpening(DEMO_CASE), DEMO_CASE).ok).toBe(true);
  });
});
