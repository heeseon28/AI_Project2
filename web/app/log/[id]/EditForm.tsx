"use client";

import { useActionState, useState } from "react";
import { MEAL_LABEL, PORTIONS, type Food, type Meal } from "@/lib/types";
import { FoodSearch } from "../new/FoodSearch";
import { deleteLog, updateLog } from "./actions";

export type Log = { id: number; meal: Meal; meal_items: { id: number; portion: number; menu_id: number }[] };
type Item = { menuId: number; food?: Food; portion: number; removed?: boolean };

// 입력값은 모두 state로 둔다: React는 폼 action이 끝나면 폼을 초기화하는데, 저장이 실패해도 고친 값이 남아야 한다
export function EditForm({ log, menus }: { log: Log; menus: { id: number; name: string }[] }) {
  const [saveError, save, saving] = useActionState(updateLog, null);
  const [deleteError, remove, deleting] = useActionState(deleteLog, null);
  const [meal, setMeal] = useState(log.meal);
  const [items, setItems] = useState<Record<number, Item>>(() =>
    Object.fromEntries(log.meal_items.map((it) => [it.id, { menuId: it.menu_id, portion: Number(it.portion) }])),
  );
  const [searchFor, setSearchFor] = useState<number | null>(null); // 음식 검색창을 연 칸
  const [confirming, setConfirming] = useState(false);
  const update = (id: number, patch: Partial<Item>) => setItems((s) => ({ ...s, [id]: { ...s[id], ...patch } }));
  const nameOf = new Map(menus.map((m) => [m.id, m.name]));
  const allRemoved = log.meal_items.every((it) => items[it.id].removed);
  const busy = saving || deleting;

  return (
    <form action={save} className="space-y-4">
      <input type="hidden" name="id" value={log.id} />
      {/* 인식 화면(LogForm)과 같은 모양: 끼니·양은 한 번 누르는 버튼, 값은 숨긴 입력으로 보낸다 */}
      <input type="hidden" name="meal" value={meal} />
      <div className="flex gap-2" role="group" aria-label="끼니">
        {(Object.keys(MEAL_LABEL) as Meal[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMeal(m)}
            aria-pressed={m === meal}
            className={`min-h-11 rounded-full border px-4 text-sm ${m === meal ? "bg-brand text-white" : ""}`}
          >
            {MEAL_LABEL[m]}
          </button>
        ))}
      </div>

      <ul className="space-y-2">
        {log.meal_items.map((it, i) => {
          const p = items[it.id];
          const name = p.food ? p.food.name.replaceAll("_", " ") : (nameOf.get(p.menuId) ?? "메뉴");
          return (
            <li key={it.id} className="space-y-2 card p-3">
              <input type="hidden" name="item" value={it.id} />
              <input type="hidden" name={`portion_${it.id}`} value={p.portion} />
              {p.food && <input type="hidden" name={`food_${it.id}`} value={p.food.code} />}
              {p.removed && (
                <div className="flex items-center gap-2 text-sm text-gray-500">
                  <input type="hidden" name={`remove_${it.id}`} value="on" />
                  <span className="min-w-0 flex-1">
                    <s>{name}</s> · 저장하면 빠져요
                  </span>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => update(it.id, { removed: false })}
                    className="min-h-11 shrink-0 rounded-lg border px-3 text-gray-900"
                  >
                    되돌리기
                  </button>
                </div>
              )}
              {/* 뺀 칸도 값은 그대로 보낸다 (숨긴 입력도 제출된다) */}
              <div hidden={p.removed} className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-xs text-gray-500">{i + 1}번 칸</span>
                  <select
                    name={`menu_${it.id}`}
                    value={p.food ? "food" : p.menuId}
                    onChange={(e) =>
                      e.target.value === "food" ? setSearchFor(it.id) : update(it.id, { menuId: Number(e.target.value), food: undefined })
                    }
                    aria-label={`${i + 1}번 칸 메뉴`}
                    className="min-h-11 min-w-0 flex-1 rounded-lg border px-2 text-sm"
                  >
                    {menus.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                    <option value="food">{p.food ? `${name} (직접 입력)` : "기타 · 직접 입력…"}</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <div role="group" aria-label={`${i + 1}번 칸 양`} className="flex divide-x overflow-hidden rounded-lg border">
                    {/* 목록에 없는 양으로 저장된 기록도 그 값을 보여 줘서, 저장할 때 몰래 바뀌지 않게 */}
                    {[...new Set([...PORTIONS, Number(it.portion)])]
                      .sort((a, b) => a - b)
                      .map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => update(it.id, { portion: v })}
                          aria-pressed={p.portion === v}
                          aria-label={`${v}인분`}
                          className={`min-h-11 min-w-11 px-2 text-sm ${p.portion === v ? "bg-brand text-white" : ""}`}
                        >
                          {v}
                        </button>
                      ))}
                  </div>
                  <span className="text-sm text-gray-500">인분</span>
                  <button
                    type="button"
                    onClick={() => {
                      update(it.id, { removed: true });
                      if (searchFor === it.id) setSearchFor(null);
                    }}
                    aria-label={`${i + 1}번 칸 빼기`}
                    className="ml-auto min-h-11 px-2 text-sm text-gray-500 underline"
                  >
                    칸 빼기
                  </button>
                </div>
                {p.food && searchFor !== it.id && (
                  <p className="text-xs text-gray-500">
                    직접 입력: {Math.round(p.food.kcal)}kcal(추정치) · 1인분 {p.food.serving}{" "}
                    <button type="button" onClick={() => setSearchFor(it.id)} className="min-h-11 px-1 underline">
                      바꾸기
                    </button>
                  </p>
                )}
                {searchFor === it.id && (
                  <FoodSearch
                    label={`${i + 1}번 칸 음식 검색`}
                    onPick={(f) => {
                      update(it.id, { food: f });
                      setSearchFor(null);
                    }}
                    onClose={() => setSearchFor(null)}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {allRemoved && <p className="text-sm text-gray-600">칸을 다 빼면 저장할 수 없어요. 기록을 지우려면 아래 &apos;이 기록 삭제&apos;를 눌러 주세요.</p>}
      {saveError && !allRemoved && (
        <p role="alert" className="text-sm text-red-700">
          {saveError}
        </p>
      )}
      <button disabled={busy || allRemoved} className="w-full rounded-2xl btn-primary p-3 font-semibold text-center text-white disabled:opacity-40">
        {saving ? "저장 중…" : "저장"}
      </button>

      {/* 실수로 지우지 않게 두 번 누른다. 확인 버튼은 첫 버튼보다 아래에 나와서 연타해도 바로 지워지지 않는다 */}
      {confirming ? (
        <div className="space-y-2 rounded-2xl border border-red-200 p-4">
          <p className="text-sm">이 기록을 지울까요? 되돌릴 수 없어요.</p>
          <div className="flex gap-2">
            <button type="button" autoFocus onClick={() => setConfirming(false)} className="flex-1 rounded-xl border p-3">
              취소
            </button>
            <button formAction={remove} disabled={busy} className="flex-1 rounded-xl bg-red-600 p-3 text-white disabled:opacity-40">
              {deleting ? "지우는 중…" : "지우기"}
            </button>
          </div>
          {deleteError && (
            <p role="alert" className="text-sm text-red-700">
              {deleteError}
            </p>
          )}
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="w-full rounded-xl border border-red-300 p-3 text-sm text-red-700">
          이 기록 삭제
        </button>
      )}
    </form>
  );
}
