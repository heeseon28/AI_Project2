// 화면에 내려주는 회차 모양. 서버가 검증한 출력과 스냅샷만 담는다 (키·자유 입력 원문은 없다).
import type { HearingCase, Opening, Verdict } from "./schema";
import type { Source } from "./run";

export type HearingView = {
  id: string | null; // 예시 식사는 저장하지 않아 null
  case: HearingCase;
  opening: Opening;
  openingSource: Source;
  verdict: Verdict | null;
  verdictSource: Source | null;
  stale: boolean; // 기록이 바뀌어 이 회차는 끝났다
  fallbackReason?: string | null; // 예시 식사만: 기본 대사로 넘어간 이유 코드 (not_configured, http_401, invalid:… 등)
};

type Row = {
  id: string;
  snapshot: HearingCase;
  opening: Opening;
  opening_source: Source;
  verdict: Verdict | null;
  verdict_source: Source | null;
};

export const HEARING_COLS = "id, meal_log_id, snapshot_hash, status, calls, latency_ms, snapshot, opening, opening_source, verdict, verdict_source";

export function toView(r: Row, stale: boolean): HearingView {
  return { id: r.id, case: r.snapshot, opening: r.opening, openingSource: r.opening_source, verdict: r.verdict, verdictSource: r.verdict_source, stale };
}
