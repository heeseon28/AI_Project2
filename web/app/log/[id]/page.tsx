import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { kstDate } from "@/lib/date";
import { getSession } from "@/lib/supabase/server";
import { MEAL_LABEL, PORTIONS, type Meal } from "@/lib/types";
import { deleteLog, updateLog } from "./actions";

type Log = { id: number; eaten_at: string; meal: Meal; meal_items: { id: number; portion: number; menu_id: number }[] };

/** 저장한 기록 고치기: 끼니, 칸별 메뉴·양, 칸 빼기, 기록 삭제. */
export default function EditLogPage({ params }: PageProps<"/log/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">불러오는 중…</p>}>
      <EditLog params={params} />
    </Suspense>
  );
}

async function EditLog({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const session = await getSession();
  if (!session) redirect("/login");
  const [logRes, menuRes] = await Promise.all([
    session.supabase.from("meal_logs").select("id, eaten_at, meal, meal_items(id, portion, menu_id)").eq("id", id).maybeSingle<Log>(),
    session.supabase.from("menus").select("id, name").order("name").returns<{ id: number; name: string }[]>(),
  ]);
  const log = logRes.data;
  if (!log) notFound(); // 없거나 남의 기록(RLS)
  const menus = menuRes.data ?? [];

  return (
    <form action={updateLog} className="space-y-4">
      <h1 className="text-xl font-bold">기록 고치기 · {kstDate(new Date(log.eaten_at))}</h1>
      <input type="hidden" name="id" value={log.id} />
      <select name="meal" defaultValue={log.meal} aria-label="끼니" className="rounded border p-1 text-sm">
        {(Object.keys(MEAL_LABEL) as Meal[]).map((m) => (
          <option key={m} value={m}>
            {MEAL_LABEL[m]}
          </option>
        ))}
      </select>
      <ul className="space-y-2">
        {log.meal_items.map((it, i) => (
          <li key={it.id} className="flex items-center gap-2">
            <input type="hidden" name="item" value={it.id} />
            <select name={`menu_${it.id}`} defaultValue={it.menu_id} aria-label={`${i + 1}번 메뉴`} className="min-w-0 flex-1 rounded border p-1 text-sm">
              {menus.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <select name={`portion_${it.id}`} defaultValue={String(it.portion)} aria-label={`${i + 1}번 양`} className="rounded border p-1 text-sm">
              {PORTIONS.map((v) => (
                <option key={v} value={v}>
                  {v}인분
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" name={`remove_${it.id}`} /> 빼기
            </label>
          </li>
        ))}
      </ul>
      <button className="w-full rounded-lg bg-black p-2 text-white">저장</button>
      <button formAction={deleteLog} className="w-full rounded-lg border border-red-300 p-2 text-sm text-red-700">
        이 기록 삭제
      </button>
    </form>
  );
}
