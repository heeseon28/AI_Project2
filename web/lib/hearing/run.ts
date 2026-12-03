// 증언·판결 한 단계: 외부 AI → 검증 → 실패하면 기본 대사. 기존 기록 기능에는 영향을 주지 않는다.
import { fallbackOpening, fallbackVerdict } from "./fallback";
import { callProvider, openingMessages, ProviderError, verdictMessages } from "./provider";
import type { Defense } from "./rules";
import { validateOpening, validateVerdict, type Decision, type HearingCase, type Opening, type Verdict } from "./schema";

export type Source = "ai" | "fallback";
type Step<T> = { value: T; source: Source; error: string | null; ms: number; called: boolean };

async function attempt<T>(call: () => Promise<unknown>, check: (raw: unknown) => { ok: true; value: T } | { ok: false; error: string }, fallback: () => T): Promise<Step<T>> {
  const t0 = Date.now();
  let step: Step<T>;
  try {
    const checked = check(await call());
    step = checked.ok
      ? { value: checked.value, source: "ai", error: null, ms: Date.now() - t0, called: true }
      : { value: fallback(), source: "fallback", error: `invalid:${checked.error}`, ms: Date.now() - t0, called: true };
  } catch (e) {
    const code = e instanceof ProviderError ? e.code : "error";
    step = { value: fallback(), source: "fallback", error: code, ms: Date.now() - t0, called: code !== "not_configured" };
  }
  // 기본 대사로 넘어간 이유를 Vercel 로그에 남긴다 (키·대사 원문은 남기지 않는다)
  if (step.error) console.warn("hearing fallback", step.error, `${step.ms}ms`);
  return step;
}

export function runOpening(c: HearingCase): Promise<Step<Opening>> {
  if (!c.witnesses.length) return Promise.resolve({ value: { utterances: [] }, source: "fallback", error: "no_witness", ms: 0, called: false });
  return attempt(
    () => callProvider(openingMessages(c)),
    (raw) => validateOpening(raw, c),
    () => fallbackOpening(c),
  );
}

/** d가 null이면 "바로 판결": 외부 호출 없이 코드가 준비한 판결 */
export function runVerdict(c: HearingCase, d: Defense | null, decisions: Decision[]): Promise<Step<Verdict>> {
  if (!d) return Promise.resolve({ value: fallbackVerdict(c, null, decisions), source: "fallback", error: null, ms: 0, called: false });
  return attempt(
    () => callProvider(verdictMessages(c, d, decisions)),
    (raw) => validateVerdict(raw, c, decisions, d.target),
    () => fallbackVerdict(c, d, decisions),
  );
}
