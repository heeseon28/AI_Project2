// POST /api/hearings: 본인 식사로 청문회 회차를 열고 증언(opening)을 만든다.
import { z } from "zod";
import { kstDate } from "@/lib/date";
import { caseInput, loadMeal } from "@/lib/hearing/load";
import { providerInfo } from "@/lib/hearing/provider";
import { buildCase } from "@/lib/hearing/rules";
import { runOpening } from "@/lib/hearing/run";
import { CONSENT_VERSION, OFFERED_STATUS, PROMPT_VERSION, SCHEMA_VERSION } from "@/lib/hearing/schema";
import { HEARING_COLS, toView, type HearingView } from "@/lib/hearing/view";
import { getSession } from "@/lib/supabase/server";

const DAILY_LIMIT = 5; // 사용자당 하루 회차 수 (운영하며 조정)

const Body = z.object({
  meal_log_id: z.number().int().positive(),
  statuses: z.record(z.string().regex(/^\d+$/), z.enum(OFFERED_STATUS)).default({}),
  complete: z.boolean(),
  consent_version: z.literal(CONSENT_VERSION),
  request_id: z.string().min(8).max(64),
});

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, "bad_request");
  const session = await getSession();
  if (!session?.profile) return fail(401, "login_required");
  const db = session.supabase;
  const b = parsed.data;

  // 서로 기다릴 필요 없는 조회는 한꺼번에 (DB 왕복이 응답 시간의 대부분)
  const [{ data: existing }, { count }, meal] = await Promise.all([
    db.from("menu_hearings").select(HEARING_COLS).eq("request_id", b.request_id).maybeSingle(),
    db.from("menu_hearings").select("id", { count: "exact", head: true }).gte("created_at", `${kstDate()}T00:00:00+09:00`),
    loadMeal(db, b.meal_log_id),
  ]);
  // 같은 버튼을 두 번 눌렀으면 이미 만든 회차를 돌려준다
  if (existing) return Response.json(toView(existing, existing.snapshot_hash !== meal?.hash));
  if ((count ?? 0) >= DAILY_LIMIT) return fail(429, "daily_limit");
  if (!meal) return fail(404, "not_found");
  if (!meal.eaten.length) return fail(400, "empty_meal");
  const statuses = Object.fromEntries(Object.entries(b.statuses).map(([k, v]) => [Number(k), v]));
  const c = buildCase(await caseInput(db, session.profile, meal, statuses, b.complete));
  const info = providerInfo();

  // 먼저 행을 만든다: 같은 요청이 동시에 와도 (user_id, request_id) 유일 제약으로 하나만 외부 API를 부른다
  const { data: row, error } = await db
    .from("menu_hearings")
    .insert({
      meal_log_id: meal.id,
      request_id: b.request_id,
      snapshot_hash: meal.hash,
      schema_version: SCHEMA_VERSION,
      prompt_version: PROMPT_VERSION,
      consent_version: b.consent_version,
      status: "opened",
      provider: info.host,
      model: info.model,
      snapshot: c,
      opening: { utterances: [] },
      opening_source: "fallback",
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return fail(409, "in_progress");
    // 0004 트리거가 동시 요청까지 막은 하루 한도
    if (error.message === "daily_limit") return fail(429, "daily_limit");
    console.error("menu_hearings insert", error.code);
    return fail(500, "save_failed");
  }

  const step = await runOpening(c);
  const { error: upError } = await db
    .from("menu_hearings")
    .update({ opening: step.value, opening_source: step.source, calls: step.called ? 1 : 0, latency_ms: { opening: step.ms }, error_code: step.error })
    .eq("id", row.id);
  if (upError) console.error("menu_hearings opening", upError.code);
  // 화면이 GET을 한 번 더 부르지 않게 회차를 바로 돌려준다
  const view: HearingView = { id: row.id, case: c, opening: step.value, openingSource: step.source, verdict: null, verdictSource: null, stale: false };
  return Response.json(view);
}
