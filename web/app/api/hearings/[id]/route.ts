// GET /api/hearings/[id]: 본인 회차 (RLS로 남의 회차는 404)
import { loadMeal } from "@/lib/hearing/load";
import { HEARING_COLS, toView } from "@/lib/hearing/view";
import { getSession } from "@/lib/supabase/server";

export async function GET(_req: Request, ctx: RouteContext<"/api/hearings/[id]">) {
  const { id } = await ctx.params;
  const session = await getSession();
  if (!session) return Response.json({ error: "login_required" }, { status: 401 });
  const { data: row } = await session.supabase.from("menu_hearings").select(HEARING_COLS).eq("id", id).maybeSingle();
  if (!row) return Response.json({ error: "not_found" }, { status: 404 });
  const meal = await loadMeal(session.supabase, row.meal_log_id);
  return Response.json(toView(row, !meal || meal.hash !== row.snapshot_hash));
}
