"use client";

import { useState, useTransition, type FormEvent } from "react";
import { FoodSearch } from "@/app/log/new/FoodSearch";
import { NUTRIENT_KEYS, NUTRIENT_LABEL, NUTRIENT_UNIT } from "@/lib/nutrition";
import { MEAL_LABEL, type Food, type Meal } from "@/lib/types";
import { addMenu, addMenuFromFood, addWeeklyMenus, deleteWeeklyMenu } from "./actions";

export type Row = { id: number; date: string; meal: Meal; corner: string; menu: { name: string } };

const MEALS = Object.keys(MEAL_LABEL) as Meal[];
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
const dow = (d: string) => "일월화수목금토"[new Date(d + "T00:00:00Z").getUTCDay()];
const chip = (on: boolean) => `min-h-11 rounded-full border px-3 ${on ? "bg-black text-white" : ""}`;
const input = "min-h-11 rounded-lg border px-2 text-base"; // 16px 미만이면 iPhone이 입력할 때 화면을 확대한다
const button = "w-full rounded-xl bg-black p-3 text-center text-white disabled:opacity-40";

/** 날짜·끼니·코너를 한 번 고르고 그 칸의 메뉴 여러 개를 한꺼번에 넣는다. 아래 표는 고른 날짜가 있는 주를 보여 준다. */
export function WeeklyMenuEditor({ menus, rows, days, today }: { menus: string[]; rows: Row[]; days: string[]; today: string }) {
  // 처음에는 오늘부터 보아 처음 비어 있는 끼니를 고른다 (다음 주 식단을 넣으러 오면 바로 그 칸)
  const empty = days
    .filter((d) => d >= today)
    .flatMap((d) => MEALS.map((m) => [d, m] as const))
    .find(([d, m]) => !rows.some((r) => r.date === d && r.meal === m));
  const [date, setDate] = useState(empty?.[0] ?? today);
  const [meal, setMeal] = useState<Meal>(empty?.[1] ?? "breakfast");
  const [corner, setCorner] = useState("A");
  const [names, setNames] = useState([""]);
  const [asking, setAsking] = useState<number | null>(null); // 빼기 확인 중인 식단표 행
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();

  const known = new Set(menus);
  const inSlot = new Set(rows.filter((r) => r.date === date && r.meal === meal && r.corner === corner.trim()).map((r) => r.menu.name));
  const shown = names.at(-1) ? [...names, ""] : names; // 마지막 칸을 채우면 빈 칸이 하나 더 생긴다
  const filled = shown.map((n) => n.trim()).filter(Boolean);
  const unknown = filled.filter((n) => !known.has(n));
  const week = days.indexOf(date) >= 7 ? days.slice(7) : days.slice(0, 7);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await addWeeklyMenus({ date, meal, corner, names: filled });
      setMsg(r.msg);
      if (r.ok) setNames([""]);
    });
  }

  function remove(id: number) {
    start(async () => {
      setMsg((await deleteWeeklyMenu(id)).msg);
      setAsking(null);
    });
  }

  return (
    <>
      <form onSubmit={onSubmit} className="space-y-3 rounded-2xl border p-4 text-sm">
        <h2 className="font-semibold">식단 넣기</h2>
        <div className="space-y-1" role="group" aria-label="날짜 (이번 주, 다음 주)">
          {[days.slice(0, 7), days.slice(7)].map((w) => (
            <div key={w[0]} className="grid grid-cols-7 gap-1">
              {w.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDate(d)}
                  aria-pressed={d === date}
                  className={`min-h-11 rounded-lg border text-xs ${d === date ? "bg-black text-white" : ""}`}
                >
                  {dow(d)} {md(d)}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex gap-2" role="group" aria-label="끼니">
            {MEALS.map((m) => (
              <button key={m} type="button" onClick={() => setMeal(m)} aria-pressed={m === meal} className={chip(m === meal)}>
                {MEAL_LABEL[m]}
              </button>
            ))}
          </div>
          <label className="ml-auto flex items-center gap-1">
            코너
            <input value={corner} onChange={(e) => setCorner(e.target.value)} required maxLength={10} className={`${input} w-14`} />
          </label>
        </div>

        <div className="space-y-1">
          <p className="text-gray-500">
            {md(date)}({dow(date)}) {MEAL_LABEL[meal]} {corner}코너 메뉴예요. 이름 일부를 치면 목록에서 고를 수 있어요.
          </p>
          {shown.map((n, i) => {
            const v = n.trim();
            const missing = !!v && !known.has(v);
            const note = missing ? "없는 메뉴예요" : v && inSlot.has(v) ? "이미 들어 있어요" : "";
            return (
              <div key={i}>
                <input
                  value={n}
                  onChange={(e) => setNames(shown.map((x, k) => (k === i ? e.target.value : x)))}
                  list="admin-menu-names"
                  aria-label={`메뉴 ${i + 1}`}
                  aria-invalid={missing}
                  aria-describedby={note ? `menu-note-${i}` : undefined}
                  className={`${input} w-full`}
                />
                {note && (
                  <p id={`menu-note-${i}`} className={missing ? "text-red-700" : "text-gray-500"}>
                    {note}
                  </p>
                )}
              </div>
            );
          })}
          <datalist id="admin-menu-names">
            {menus.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </div>
        {unknown.length > 0 && <p className="text-red-700">없는 메뉴는 아래 &apos;메뉴 등록&apos;에서 먼저 등록해 주세요.</p>}
        <button disabled={pending || !filled.length || unknown.length > 0} className={button}>
          {pending ? "저장 중…" : filled.length ? `${filled.length}개 넣기` : "넣기"}
        </button>
        <p role="status">{msg}</p>
      </form>

      <section className="space-y-3 rounded-2xl border p-4 text-sm">
        <h2 className="font-semibold">{week[0] === days[0] ? "이번 주" : "다음 주"} 식단표</h2>
        {week.map((d) => (
          <div key={d} className="space-y-1">
            <h3 className="font-medium">
              {dow(d)} {md(d)}
              {d === today && <span className="text-gray-500"> · 오늘</span>}
            </h3>
            {MEALS.map((m) => {
              const list = rows.filter((r) => r.date === d && r.meal === m);
              return (
                <div key={m} className="flex gap-2">
                  <span className="w-8 shrink-0 py-1 text-gray-500">{MEAL_LABEL[m]}</span>
                  {list.length ? (
                    <ul className="flex flex-wrap items-center gap-1">
                      {list.map((r, k) => (
                        <li key={r.id} className="flex items-center gap-1">
                          {r.corner !== list[k - 1]?.corner && <span className="text-xs text-gray-500">{r.corner}코너</span>}
                          {asking === r.id ? (
                            <span className="inline-flex items-center gap-2 rounded-full border border-red-300 px-3 py-1">
                              {r.menu.name} 뺄까요?
                              <button type="button" onClick={() => remove(r.id)} disabled={pending} className="min-h-8 font-semibold text-red-700">
                                빼기
                              </button>
                              {/* 누른 ×가 사라지므로 포커스를 취소 버튼으로 옮긴다 */}
                              <button type="button" onClick={() => setAsking(null)} autoFocus className="min-h-8 text-gray-500">
                                취소
                              </button>
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full border pl-3">
                              {r.menu.name}
                              <button type="button" onClick={() => setAsking(r.id)} aria-label={`${r.menu.name} 빼기`} className="min-h-8 min-w-8 text-gray-500">
                                ×
                              </button>
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="py-1 text-gray-500">비었어요</span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </section>
    </>
  );
}

/** 식단표에 넣을 메뉴가 없을 때: 식약처 음식 DB에서 찾아 등록하거나, 없으면 영양값을 직접 넣는다. */
export function MenuRegister() {
  const [searching, setSearching] = useState(false);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();

  const pick = (f: Food) =>
    start(async () => {
      const r = await addMenuFromFood(f.code);
      setMsg(r.msg);
      if (r.ok) setSearching(false);
    });

  function onManual(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    start(async () => {
      const r = await addMenu(new FormData(form));
      setMsg(r.msg);
      if (r.ok) form.reset();
    });
  }

  return (
    <section className="space-y-3 rounded-2xl border p-4 text-sm">
      <h2 className="font-semibold">메뉴 등록</h2>
      <p className="text-gray-500">식단표에 넣을 메뉴가 목록에 없으면 먼저 등록해요. 식약처 음식 DB에서 고르면 1인분 영양값이 같이 들어가요.</p>
      {searching ? (
        <FoodSearch label="식약처 음식 DB에서 메뉴 찾기" onPick={pick} onClose={() => setSearching(false)} />
      ) : (
        <button type="button" onClick={() => setSearching(true)} className="w-full rounded-xl border p-3">
          식약처 음식 DB에서 찾기
        </button>
      )}
      <p role="status">{pending ? "저장 중…" : msg}</p>
      <details>
        <summary className="cursor-pointer text-gray-500">DB에 없으면 직접 입력 (1인분 기준)</summary>
        <form onSubmit={onManual} className="mt-2 grid grid-cols-2 gap-2">
          <label className="col-span-2 space-y-1">
            <span className="block">메뉴 이름</span>
            <input name="name" required maxLength={50} className={`${input} w-full`} />
          </label>
          {NUTRIENT_KEYS.map((k) => (
            <label key={k} className="space-y-1">
              <span className="block">
                {NUTRIENT_LABEL[k]} ({NUTRIENT_UNIT[k]})
              </span>
              <input name={k} type="number" inputMode="decimal" step="0.1" min="0" required className={`${input} w-full`} />
            </label>
          ))}
          <label className="space-y-1">
            <span className="block">가격 (원, 없어도 돼요)</span>
            <input name="price" type="number" inputMode="numeric" step="1" min="0" className={`${input} w-full`} />
          </label>
          <button disabled={pending} className={`col-span-2 ${button}`}>
            등록
          </button>
        </form>
      </details>
    </section>
  );
}
