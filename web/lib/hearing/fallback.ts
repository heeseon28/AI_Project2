// 기본 대사: API 키가 없거나, 실패·지연·검증 탈락이면 이것을 쓴다. 같은 사실 조각만 쓰므로 수치는 AI 대사와 같다.
// 화면에는 "기본 대사"로 표시한다 (발표에서 AI 응답으로 소개하지 않는다).
import { JUDGE, type Decision, type HearingCase, type Opening, type Part, type Utterance, type Verdict } from "./schema";
import type { Defense } from "./rules";

const t = (value: string): Part => ({ type: "text", value });
const f = (id: string): Part => ({ type: "fact", id });
const m = (id: string): Part => ({ type: "menu", id });

export function fallbackOpening(c: HearingCase): Opening {
  const utterances: Utterance[] = c.witnesses
    .filter((w) => !w.withdrawn)
    .map((w) => {
      const kcal = w.facts.find((x) => x.endsWith("_KCAL"))!;
      const parts: Part[] =
        w.kind === "challenge_eaten"
          ? [t("야…! 나 "), f(kcal), t("짜리인데…?! 왜 나야…? 맛있어서라면… 인정…!")]
          : w.kind === "ask_choice"
            ? [t("우와… 오늘 "), m(w.menuRef), t(" 골랐구나…! 왜 골랐는지 궁금해…")]
            : w.kind === "challenge_absent"
              ? [t("나도… 오늘 나왔는데… 나 "), f(kcal), t("짜리야… 왜 안 골랐어… 엉엉")]
              : [t("저기… 나 먹었으면 "), f(w.facts[0]), t(" 채웠을 텐데… 그냥 그렇다구…")];
      return { speaker_id: w.id, parts, evidence_ids: w.facts };
    });
  return { utterances };
}

const JUDGE_LINE: Record<Decision, string> = {
  choice_respected: "변론 인정. 이번 선택은 그대로 존중합니다.",
  claim_withdrawn: "고를 수 없던 메뉴는 이번 비교에서 뺍니다. 사건 종결.",
  alternative_available: "선택은 존중합니다. 다른 메뉴도 있었다는 기록만 남겨 둡니다.",
  insufficient_context: "이번 기록만으로는 끼니 전체를 판단할 수 없어요. 판결은 여기까지.",
  correction_needed: "기록이 실제와 다르면 먼저 고쳐 주세요. 그다음 다시 열어요.",
};

export function fallbackVerdict(c: HearingCase, d: Defense | null, decisions: Decision[]): Verdict {
  const utterances: Utterance[] = [];
  const target = d?.target ? c.witnesses.find((w) => w.id === d.target) : undefined;
  if (target?.withdrawn) {
    const line = d!.reason === "sold_out" ? "품절이었구나… 그럼 어쩔 수 없지… 항의 철회…!" : "먹기 어려웠구나… 그럼 괜찮아…! 항의 철회…";
    utterances.push({ speaker_id: target.id, parts: [t(line)], evidence_ids: [] });
  } else if (target && d) {
    utterances.push({ speaker_id: target.id, parts: [t("흐에… 그런 이유였구나… 알겠어…!")], evidence_ids: [] });
  }
  const decision: Decision = decisions.includes("claim_withdrawn")
    ? "claim_withdrawn"
    : decisions.includes("insufficient_context")
      ? "insufficient_context"
      : "choice_respected";
  utterances.push({ speaker_id: JUDGE, parts: [t(JUDGE_LINE[decision])], evidence_ids: [] });
  return { utterances, decision_code: decision, action_id: "keep_choice" };
}
