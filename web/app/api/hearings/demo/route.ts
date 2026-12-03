// POST /api/hearings/demo: 로그인 없이 예시 식사로 청문회. 저장하지 않고, IP마다 하루 횟수를 제한한다.
import { z } from "zod";
import { fallbackOpening, fallbackVerdict } from "@/lib/hearing/fallback";
import { DEMO_CASE } from "@/lib/hearing/demo";
import { applyDefense } from "@/lib/hearing/rules";
import { runOpening, runVerdict } from "@/lib/hearing/run";
import { REASONS } from "@/lib/hearing/schema";
import type { HearingView } from "@/lib/hearing/view";

const DAILY_LIMIT = 10; // IP당 하루 외부 호출 수
// shortcut: 서버 인스턴스 메모리라 인스턴스가 여러 개면 한도가 느슨해진다. 공개 운영 전에 DB/KV로 옮긴다.
const used = new Map<string, { day: string; n: number }>();
function take(ip: string) {
  const day = new Date().toISOString().slice(0, 10);
  const cur = used.get(ip);
  const n = cur?.day === day ? cur.n : 0;
  if (n >= DAILY_LIMIT) return false;
  used.set(ip, { day, n: n + 1 });
  return true;
}

const Body = z.discriminatedUnion("stage", [
  z.object({ stage: z.literal("opening") }),
  z.object({ stage: z.literal("verdict"), reason: z.enum(REASONS).nullable(), target: z.string().max(40).nullable(), text: z.string().trim().max(80).optional() }),
]);

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const b = parsed.data;
  const view = (v: Partial<HearingView>): HearingView => ({
    id: null, case: DEMO_CASE, opening: { utterances: [] }, openingSource: "fallback", verdict: null, verdictSource: null, stale: false, ...v,
  });
  // 한도를 넘으면 외부 호출 없이 기본 대사로 (화면은 계속 동작)
  const allowed = take(ip);

  if (b.stage === "opening") {
    const step = allowed ? await runOpening(DEMO_CASE) : null;
    return Response.json(
      view(step ? { opening: step.value, openingSource: step.source, fallbackReason: step.error } : { opening: fallbackOpening(DEMO_CASE), fallbackReason: "demo_limit" }),
    );
  }
  const defense = b.reason ? { reason: b.reason, target: b.target, text: b.reason === "other" ? b.text : undefined } : null;
  const { case: c, decisions } = applyDefense(DEMO_CASE, defense ?? { reason: "tasty", target: null });
  const verdict = allowed ? await runVerdict(c, defense, decisions) : { value: fallbackVerdict(c, defense, decisions), source: "fallback" as const, error: "demo_limit" };
  return Response.json(view({ case: c, verdict: verdict.value, verdictSource: verdict.source, fallbackReason: verdict.error }));
}
