// POST /api/hearings/[id]/defense: 변론을 받아 재반박 + 판결. 변론 원문은 저장하지 않는다.
import { z } from "zod";
import { fallbackVerdict } from "@/lib/hearing/fallback";
import { loadMeal } from "@/lib/hearing/load";
import { applyDefense } from "@/lib/hearing/rules";
import { runVerdict } from "@/lib/hearing/run";
import { REASONS } from "@/lib/hearing/schema";
import { HEARING_COLS, toView } from "@/lib/hearing/view";
import { getSession } from "@/lib/supabase/server";

const Body = z.object({
  reason: z.enum(REASONS).nullable(), // null = 변론 없이 바로 판결
  target: z.string().max(40).nullable(),
  text: z.string().trim().max(80).optional(),
});
const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request, ctx: RouteContext<"/api/hearings/[id]/defense">) {
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, "bad_request");
  const session = await getSession();
  if (!session) return fail(401, "login_required");
  const db = session.supabase;

  const { data: row } = await db.from("menu_hearings").select(HEARING_COLS).eq("id", id).maybeSingle();
  if (!row) return fail(404, "not_found");
  if (row.verdict) return Response.json(toView(row, false)); // 이미 판결: 다시 부르지 않는다
  const b = parsed.data;
  const defense = b.reason ? { reason: b.reason, target: b.target, text: b.reason === "other" ? b.text : undefined } : null;
  const { case: c, decisions } = applyDefense(row.snapshot, defense ?? { reason: "tasty", target: null });
  // 회차당 외부 호출은 4번까지: 넘으면 기본 대사
  const willCall = !!defense && row.calls < 4;
  const calls = row.calls + (willCall ? 1 : 0);
  if (willCall) {
    // 부르기 전에 호출 한 번을 먼저 잡는다: 동시에 여러 번 보내도 calls가 그대로인 요청 하나만 외부 API를 부른다
    const { data: claimed, error: claimError } = await db
      .from("menu_hearings")
      .update({ calls })
      .eq("id", id)
      .eq("status", "opened")
      .eq("calls", row.calls)
      .select("id")
      .maybeSingle();
    if (claimError) {
      console.error("menu_hearings claim", claimError.code);
      return fail(500, "save_failed");
    }
    if (!claimed) return fail(409, "in_progress");
  }
  // 기록 변경 확인(DB)과 판결(AI)을 동시에: 기록이 바뀐 드문 경우엔 판결을 버린다
  const [meal, step] = await Promise.all([
    loadMeal(db, row.meal_log_id),
    defense && !willCall
      ? { value: fallbackVerdict(c, defense, decisions), source: "fallback" as const, error: "call_limit", ms: 0, called: false }
      : runVerdict(c, defense, decisions),
  ]);
  if (!meal || meal.hash !== row.snapshot_hash) return fail(409, "stale");

  // status='opened' 조건: 동시에 두 번 눌러도 판결은 한 번만 저장된다
  const { data: saved, error } = await db
    .from("menu_hearings")
    .update({
      snapshot: c,
      verdict: step.value,
      verdict_source: step.source,
      status: "judged",
      reason_code: b.reason,
      action_id: step.value.action_id,
      calls,
      latency_ms: { ...row.latency_ms, verdict: step.ms },
      error_code: step.error,
    })
    .eq("id", id)
    .eq("status", "opened")
    .select(HEARING_COLS)
    .maybeSingle();
  if (error) {
    console.error("menu_hearings verdict", error.code);
    return fail(500, "save_failed");
  }
  if (!saved) {
    const { data: again } = await db.from("menu_hearings").select(HEARING_COLS).eq("id", id).maybeSingle();
    return again ? Response.json(toView(again, false)) : fail(404, "not_found");
  }
  return Response.json(toView(saved, false));
}
